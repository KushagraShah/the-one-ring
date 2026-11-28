import { expect, test } from '@playwright/test'
import { openWorkoutHarness, workoutTestBackup, workoutTestExercises, workoutTestId } from './workout-test-backend'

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
  const detail = page.getByRole('dialog', { name: exercise.name, exact: true })
  await expect(detail.locator('.context-history-row')).toHaveCount(1)
  await expect(detail).not.toContainText('Clock evidence 2')
  await detail.getByRole('button', { name: 'Exercise insights', exact: true }).click()
  const insights = page.getByRole('dialog', { name: 'Exercise insights', exact: true })
  await expect(insights).toContainText('Two eligible strength results are needed')
  await expect(insights).toContainText('One recorded weight')
  await page.clock.fastForward(20_000)
  await expect(detail.locator('.context-history-row')).toHaveCount(2)
  await expect(detail).toContainText('Clock evidence 2')
  await expect(detail).not.toContainText('Clock evidence 3')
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
  const detail = page.getByRole('dialog', { name: exercise.name, exact: true })
  await detail.getByRole('button', { name: 'Exercise insights', exact: true }).click()
  const insights = page.getByRole('dialog', { name: 'Exercise insights', exact: true })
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
  const canonical = page.getByRole('dialog', { name: exercise.name, exact: true })
  await canonical.getByRole('button', { name: 'Exercise insights', exact: true }).click()
  const insights = page.getByRole('dialog', { name: 'Exercise insights', exact: true })
  await expect(insights).toContainText('1 more total reps')
  await insights.getByRole('button', { name: 'Rep comparison evidence', exact: true }).click()
  const evidence = page.getByRole('dialog', { name: 'Rep comparison evidence', exact: true })
  await expect(evidence).toContainText('Strength comparison 1')
  await expect(evidence).toContainText('Strength comparison 2')
  await expect(evidence).not.toContainText('Later cardio evidence')
  await evidence.locator('section').filter({ hasText: 'Latest strength result' }).getByRole('button', { name: 'Open workout', exact: true }).click()
  await expect(page.getByLabel(`${exercise.name}: Recorded result, selected result`, { exact: true })).toContainText('Strength comparison 2')
  await page.locator('.latest-review').getByRole('button', { name: /Back$/ }).click()
  await expect(evidence).toBeVisible()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Activity', exact: true }).click()
  await page.locator('.exercise-progress').getByRole('button', { name: 'Choose an exercise', exact: true }).click()
  await page.getByRole('dialog', { name: 'Choose an exercise', exact: true }).getByRole('button').filter({ hasText: exercise.name }).click()
  const progress = page.getByRole('dialog', { name: exercise.name, exact: true })
  await expect(progress).toContainText('+1 reps since the previous strength result')
  await expect(progress).not.toContainText('Rep comparison unavailable')
  await progress.getByRole('button', { name: 'View evidence for Rep comparison evidence', exact: true }).click()
  await expect(evidence).toContainText('Strength comparison 1')
  await expect(evidence).toContainText('Strength comparison 2')
  await expect(evidence).not.toContainText('Later cardio evidence')
  await evidence.locator('section').filter({ hasText: 'Latest strength result' }).getByRole('button', { name: /Open result/ }).click()
  await expect(page.getByLabel(`${exercise.name}: Recorded result, selected result`, { exact: true })).toContainText('Strength comparison 2')
  await page.locator('.latest-review').getByRole('button', { name: /Back$/ }).click()
  await expect(evidence).toBeVisible()
})

for (const metric of [
  { name: 'strength', chart: '.progress-chart', heading: 'Weight' },
  { name: 'cardio', chart: '.cardio-insights', heading: 'Duration (min)' },
]) test(`${metric.name} evidence pages expose every occurrence and retain selection and focus after review`, async ({ page }) => {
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
  await page.getByRole('button', { name: 'Activity', exact: true }).click()
  await page.locator('.exercise-progress').getByRole('button', { name: 'Choose an exercise', exact: true }).click()
  await page.getByRole('dialog', { name: 'Choose an exercise', exact: true }).getByRole('button').filter({ hasText: exercise.name }).click()
  const progress = page.getByRole('dialog', { name: exercise.name, exact: true })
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
    expect(count).toBeLessThanOrEqual(20)
    for (const row of await rows.all()) {
      const key = (await row.getByRole('button', { name: 'Open result', exact: true }).getAttribute('data-occurrence'))!
      const source = backup.data.workouts.find(workout => key.includes(workout.id!) && key.includes(workout.exercises[0].id!))
      expect(source, 'each row links to a known exact occurrence').toBeDefined()
      const note = source!.exercises[0].note!
      await expect(row).toContainText(note)
      await expect(row).toContainText(`${source!.exercises[0].sets[0].weight} kg`)
      await expect(row).toContainText(`Duration: ${source!.exercises[0].cardio!.duration} min`)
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
  const middle = [...seen.values()].find(record => record.page > 1 && record.page < currentPage && !sampled.includes(record.key))
  expect(middle, 'a chart-omitted middle-page occurrence remains accessible').toBeDefined()
  const last = [...seen.values()].find(record => record.page === currentPage)!
  const latest = [...seen.values()][0]
  for (const target of [last, middle!, latest]) {
    while (currentPage > target.page) { await previous.click(); currentPage-- }
    const row = rows.filter({ hasText: target.note })
    await row.locator('.chart-point').click()
    await expect(row.locator('.chart-point')).toHaveAttribute('aria-pressed', 'true')
    const open = row.getByRole('button', { name: 'Open result', exact: true })
    const focusKey = await open.getAttribute('data-history-focus')
    await open.click()
    await expect(page.getByLabel(`${exercise.name}: Recorded result, selected result`, { exact: true })).toContainText(target.note)
    await page.locator('.latest-review').getByRole('button', { name: /Back$/ }).click()
    await expect(evidence).toBeVisible()
    await expect(evidence).toContainText(`Page ${target.page} of`)
    await expect(row.locator('.chart-point')).toHaveAttribute('aria-pressed', 'true')
    await expect(open).toHaveAttribute('data-history-focus', focusKey!)
    await expect(open).toBeFocused()
  }
  await evidence.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(chart.getByRole('button', { name: 'Range', exact: true })).toContainText('Last 90 days')
})
