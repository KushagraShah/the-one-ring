import { expect, test } from '@playwright/test'
import { openWorkoutHarness, selectActivityPeriod, workoutTestBackup, workoutTestExercises, workoutTestId } from './workout-test-backend'

test('canonical exercise history refreshes at midnight and foreground without reopening', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-01-20T23:59:50') })
  const backup = workoutTestBackup()
  const exercise = workoutTestExercises[0]
  backup.data.workouts = ['2026-01-20', '2026-01-21', '2026-01-21T00:00:15'].map((date, index) => ({
    id: workoutTestId(200 + index), day: 'Clock fixture', date,
    exercises: [{ name: exercise.name, exerciseId: exercise.id, skipped: false, sets: [{ weight: '20', reps: String([8, 9, 12][index]), done: true }], note: `Clock evidence ${index + 1}` }],
  }))
  await openWorkoutHarness(page, backup)
  await page.getByRole('button', { name: 'Library', exact: true }).click()
  await page.locator('.library-row').filter({ hasText: exercise.name }).click()
  const detail = page.locator('.library-detail')
  await detail.getByRole('button', { name: 'History', exact: true }).click()
  // Raw history retains future records; trend eligibility advances with the clock.
  await expect(detail.locator('.context-history-row')).toHaveCount(3)
  await expect(detail).toContainText('Clock evidence 2')
  await expect(detail).toContainText('Clock evidence 3')
  await detail.getByRole('button', { name: 'Trends', exact: true }).click()
  const insights = detail.locator('.context-insights')
  await expect(insights).toContainText('Two eligible strength results are needed')
  await expect(insights).toContainText('One recorded weight')
  await page.clock.fastForward(20_000)
  await expect(detail.locator('.context-history-row')).toHaveCount(3)
  await expect(insights).toContainText('1 more total reps')
  await expect(insights.locator('.progress-chart svg [data-occurrence]')).toHaveCount(2)
  // A wall-clock jump leaves timers untouched, as when a suspended tab returns later.
  await page.clock.setSystemTime(new Date('2026-01-21T00:01:00'))
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(detail.locator('.context-history-row')).toHaveCount(3)
  await expect(detail).toContainText('Clock evidence 3')
  await expect(insights).toContainText('3 more total reps')
  await expect(insights.locator('.progress-chart svg [data-occurrence]')).toHaveCount(3)
})

test('canonical insights explain why unequal loads cannot produce a rep comparison', async ({ page }) => {
  const backup = workoutTestBackup()
  const exercise = workoutTestExercises[0]
  backup.data.workouts = [20, 25].map((weight, index) => ({
    id: workoutTestId(210 + index), day: 'Comparison fixture', date: `2026-01-${10 + index}`,
    exercises: [{ name: exercise.name, exerciseId: exercise.id, skipped: false, sets: [{ weight: String(weight), reps: '8', done: true }] }],
  }))
  await openWorkoutHarness(page, backup)
  await page.getByRole('button', { name: 'Library', exact: true }).click()
  await page.locator('.library-row').filter({ hasText: exercise.name }).click()
  const detail = page.locator('.library-detail')
  await detail.getByRole('button', { name: 'Trends', exact: true }).click()
  const insights = detail.locator('.context-insights')
  await expect(insights).toContainText('Rep comparison unavailable')
  await expect(insights).toContainText('Corresponding set weights differ')
})

test('canonical and Activity rep comparisons use the same two strength occurrences across tracking changes', async ({ page }) => {
  const backup = workoutTestBackup()
  const exercise = workoutTestExercises[0]
  backup.data.workouts = [8, 9].map((reps, index) => ({
    id: workoutTestId(220 + index), day: 'Mixed tracking fixture', date: `2026-01-${10 + index}`,
    exercises: [{ name: exercise.name, exerciseId: exercise.id, skipped: false, sets: [{ weight: '20', reps: String(reps), done: true }], note: `Strength comparison ${index + 1}` }],
  }))
  backup.data.workouts.push({ id: workoutTestId(222), day: 'Later cardio fixture', date: '2026-01-12', exercises: [{
    name: exercise.name, exerciseId: exercise.id, skipped: false, sets: [],
    cardio: { duration: '15', speed: '5', incline: '0', done: true }, note: 'Later cardio evidence',
  }] })
  await openWorkoutHarness(page, backup)
  await page.getByRole('button', { name: 'Library', exact: true }).click()
  await page.locator('.library-row').filter({ hasText: exercise.name }).click()
  const canonical = page.locator('.library-detail')
  await canonical.getByRole('button', { name: 'Trends', exact: true }).click()
  const insights = canonical.locator('.context-insights')
  await expect(insights).toContainText('1 more total reps')
  const sourceLinks = insights.locator('.comparison-sources a')
  await expect(sourceLinks).toHaveCount(2)
  for (const [index, label] of ['Latest', 'Previous'].entries()) {
    const link = sourceLinks.filter({ hasText: label })
    await link.click()
    await expect(page.locator('.activity-results-table .is-highlighted')).toContainText(`Strength comparison ${2 - index}`)
    await expect(page.locator('.activity-results-table')).not.toContainText('Later cardio evidence')
    await page.getByRole('button', { name: '← Back to library', exact: true }).click()
    await expect(link).toBeFocused()
  }
  await page.getByRole('button', { name: 'Activity', exact: true }).click()
  await selectActivityPeriod(page)
  await page.getByRole('button', { name: 'Exercises', exact: true }).click()
  await page.locator('.exercise-progress').getByRole('button', { name: 'Choose an exercise', exact: true }).click()
  await page.getByRole('dialog', { name: 'Choose an exercise', exact: true }).getByRole('button').filter({ hasText: exercise.name }).click()
  const progress = page.locator('.exercise-progress')
  await progress.getByRole('button', { name: 'Trends', exact: true }).click()
  await expect(progress).toContainText('1 more total reps')
  await expect(progress).not.toContainText('Rep comparison unavailable')
  for (const [index, label] of ['Latest', 'Previous'].entries()) {
    const link = progress.locator('.comparison-sources a').filter({ hasText: label })
    await link.click()
    await expect(page.locator('.activity-results-table .is-highlighted')).toContainText(`Strength comparison ${2 - index}`)
    await expect(page.locator('.activity-results-table')).not.toContainText('Later cardio evidence')
    await page.getByRole('button', { name: '← Back to exercises', exact: true }).click()
    await expect(link).toBeFocused()
  }
})

for (const origin of ['Activity', 'Library'] as const) for (const metric of [
  { name: 'strength', chart: '.progress-chart', heading: 'Weight' },
  { name: 'cardio', chart: '.cardio-insights', heading: 'Duration (min)' },
]) test(`${origin} ${metric.name} evidence pages expose every occurrence and retain page, selection, scroll and focus after review`, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 500 })
  await page.clock.install({ time: new Date('2026-02-01T12:00:00') })
  const backup = workoutTestBackup()
  const exercise = workoutTestExercises[0]
  backup.data.workouts = Array.from({ length: 31 }, (_, index) => ({
    id: workoutTestId(400 + index), day: `Paged evidence ${index + 1}`, date: `2026-01-${String(index + 1).padStart(2, '0')}`,
    exercises: [{ id: workoutTestId(500 + index), name: exercise.name, exerciseId: exercise.id, skipped: false,
      sets: [{ weight: String(20 + index), reps: '8', done: true }],
      cardio: { duration: String(10 + index), speed: '5', incline: '0', done: true }, note: `Unique paged note ${index + 1}.` }],
  }))
  await openWorkoutHarness(page, backup)
  if (origin === 'Activity') {
    await page.getByRole('button', { name: 'Activity', exact: true }).click()
    await selectActivityPeriod(page)
    await page.getByRole('button', { name: 'Exercises', exact: true }).click()
    await page.locator('.exercise-progress').getByRole('button', { name: 'Choose an exercise', exact: true }).click()
    await page.getByRole('dialog', { name: 'Choose an exercise', exact: true }).getByRole('button').filter({ hasText: exercise.name }).click()
  } else {
    await page.getByRole('button', { name: 'Library', exact: true }).click()
    await page.locator('.library-row').filter({ hasText: exercise.name }).click()
  }
  const progress = page.locator(origin === 'Activity' ? '.exercise-progress' : '.library-detail')
  await progress.getByRole('button', { name: 'Trends', exact: true }).click()
  const chart = progress.locator(metric.chart)
  await chart.getByRole('button', { name: 'Range', exact: true }).click()
  await page.getByRole('dialog', { name: 'Range', exact: true }).getByRole('button', { name: 'Last 90 days', exact: true }).click()
  const sampled = await chart.locator('svg g[data-occurrence]').evaluateAll(elements => elements.map(element => element.getAttribute('data-occurrence')!))
  expect(sampled).toHaveLength(25)
  await expect(chart).toContainText('Chart samples 25 of 31 values; the list contains all values.')
  await chart.getByRole('button', { name: 'View 31 recorded values', exact: true }).click()
  const evidence = page.getByRole('dialog', { name: `${metric.heading}: recorded values`, exact: true })
  const rows = evidence.locator('table.result-table > tbody > tr')
  const next = evidence.getByRole('button', { name: 'Next page', exact: true })
  const previous = evidence.getByRole('button', { name: 'Previous page', exact: true })
  const seen = new Map<string, { page: number; note: string; key: string }>()
  let currentPage = 1
  for (;;) {
    const count = await rows.count()
    expect(count).toBeGreaterThan(0)
    expect(count).toBeLessThanOrEqual(10)
    for (const row of await rows.all()) {
      const key = (await row.getByRole('link', { name: 'Workout', exact: true }).getAttribute('data-occurrence'))!
      const source = backup.data.workouts.find(workout => key.includes(workout.id!) && key.includes(workout.exercises[0].id!))
      expect(source, 'each row links to a known exact occurrence').toBeDefined()
      const note = source!.exercises[0].note!
      if (metric.name === 'strength') {
        await expect(row).toContainText(`${source!.exercises[0].sets[0].weight} kg`)
        await expect(row).toContainText(`${source!.exercises[0].sets[0].reps} reps`)
      } else await expect(row.locator('td').nth(1)).toHaveText(source!.exercises[0].cardio!.duration)
      await expect(row).toContainText(`${source!.exercises[0].cardio!.duration} min · 5 km/h · 0°`)
      expect(seen.has(key), 'no occurrence repeats across pages').toBe(false)
      seen.set(key, { page: currentPage, note, key })
    }
    if (await next.isDisabled()) break
    await next.click()
    currentPage++
    expect(currentPage).toBeLessThanOrEqual(31)
    await expect(evidence).toContainText(`Page ${currentPage} of`)
  }
  expect(seen.size).toBe(31)
  expect(currentPage).toBeGreaterThan(1)
  const middle = [...seen.values()].reverse().find(record => record.page > 1 && record.page < currentPage && !sampled.includes(record.key))
  expect(middle, 'a chart-omitted middle-page occurrence remains accessible').toBeDefined()
  const last = [...seen.values()].find(record => record.page === currentPage)!
  const latest = [...seen.values()][0]
  for (const target of [last, middle!, latest]) {
    while (currentPage > target.page) { await previous.click(); currentPage-- }
    const row = rows.filter({ has: page.locator(`a[data-occurrence=${JSON.stringify(target.key)}]`) })
    await row.locator('.chart-point').click()
    await expect(evidence).toHaveCount(0)
    await chart.getByRole('button', { name: 'View 31 recorded values', exact: true }).click()
    await expect(row.locator('.chart-point')).toHaveAttribute('aria-pressed', 'true')
    const open = row.getByRole('link', { name: 'Workout', exact: true })
    const focusKey = await open.getAttribute('data-history-focus')
    await open.scrollIntoViewIfNeeded()
    const scroll = await evidence.locator('.sheet-body').evaluate(element => element.scrollTop)
    if (target === middle) expect(scroll, 'a later-page source retains a nonzero sheet scroll').toBeGreaterThan(0)
    await open.click()
    await expect(page.locator('.activity-results-table .is-highlighted')).toContainText(target.note)
    await expect(page.locator('#workout-review-heading')).toHaveText(backup.data.workouts.find(workout => target.key.includes(workout.id!))!.day)
    await expect(evidence).toHaveCount(0)
    await page.getByRole('button', { name: origin === 'Activity' ? '← Back to exercises' : '← Back to library', exact: true }).click()
    await expect(evidence).toBeVisible()
    await expect(evidence).toContainText(`Page ${target.page} of`)
    await expect(row.locator('.chart-point')).toHaveAttribute('aria-pressed', 'true')
    await expect(open).toHaveAttribute('data-history-focus', focusKey!)
    await expect(open).toBeFocused()
    await expect.poll(() => evidence.locator('.sheet-body').evaluate(element => element.scrollTop)).toBeCloseTo(scroll, 0)
  }
  await evidence.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(chart.getByRole('button', { name: 'Range', exact: true })).toContainText('Last 90 days')
})
