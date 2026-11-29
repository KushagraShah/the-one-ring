import { expect, test, type Page } from '@playwright/test'
import { openWorkoutHarness, workoutTestBackup, workoutTestId, workoutTestOwner } from './workout-test-backend'

test.use({ timezoneId: 'America/Los_Angeles', locale: 'en-US' })
const startedAt = '2026-11-28T07:30:00.000Z' // Nov 27, 23:30 local

async function mockTokenRefresh(page: Page) {
  // Moving the wall clock forward also expires the synthetic account token.
  await page.route('https://mock.invalid/auth/v1/token**', route => route.fulfill({
    status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
    body: JSON.stringify({ access_token: 'synthetic-token', refresh_token: 'synthetic-refresh', token_type: 'bearer', expires_in: 3600,
      user: { id: workoutTestOwner, email: 'workout-harness@example.invalid', aud: 'authenticated', role: 'authenticated', user_metadata: {} } }),
  }))
}

async function finish(page: Page) {
  await page.getByRole('button', { name: 'End workout', exact: true }).click()
  await page.getByRole('menuitem', { name: /^Finish( early)?$/ }).click()
  const dialog = page.getByRole('dialog', { name: 'Finish workout?', exact: true })
  await expect(dialog.locator('input[type="date"]')).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Finish workout', exact: true }).click()
}

for (const [label, finishedAt] of [
  ['same day', '2026-11-28T07:45:00.000Z'],
  ['across midnight', '2026-11-28T08:15:00.000Z'],
  ['days later', '2026-11-30T18:45:00.000Z'],
] as const) test(`Finish ${label} keeps the captured start day, real timestamps, IDs and cycle progress`, async ({ page }) => {
  await page.clock.setFixedTime(new Date(startedAt))
  const backend = await openWorkoutHarness(page)
  await mockTokenRefresh(page)
  await page.getByRole('button', { name: 'Start workout', exact: true }).click()
  await expect.poll(() => backend.session()?.trainingDate).toBe('2026-11-27')
  const session = backend.session()!
  await page.getByRole('button', { name: 'Select suggested variant', exact: true }).click()
  await page.getByRole('button', { name: 'Save log', exact: true }).click()
  await page.clock.setFixedTime(new Date(finishedAt))
  await finish(page)
  await expect.poll(() => backend.workouts().length).toBe(1)
  const workout = backend.workouts()[0]
  expect(workout).toMatchObject({ id: session.id, date: '2026-11-27', startedAt, finishedAt })
  expect(workout.exercises.map(item => item.id)).toEqual(session.exercises.map(item => item.sessionItemId))
  expect(workout.exercises[0]).toMatchObject({ exerciseId: session.exercises[0].id, cycleSelectionAt: finishedAt })
  expect(backend.routine().completed).toEqual(['Upper'])
  expect(backend.routine().rotations![0].remainingIds).toEqual([workoutTestId(3), workoutTestId(1)])
  expect(backend.routine().cycleHistory!.map(event => [event.type, event.at])).toEqual([['completed', finishedAt]])
  await expect(page.locator('.workout-receipt')).toContainText('Nov 27, 2026')
  await page.getByRole('button', { name: 'Review workout', exact: true }).click()
  await expect(page.locator('.activity-day-heading')).toContainText('Nov 27, 2026')
  await expect(page.locator('.activity-day-heading')).not.toContainText(/\d+:\d+/)
  await page.getByRole('button', { name: 'Workout details', exact: true }).click()
  const details = page.getByRole('dialog', { name: 'Workout details', exact: true })
  await expect(details).toContainText('Started Nov 27, 2026')
  await expect(details).toContainText('Finished')
  await expect(details).not.toContainText(/\d+:\d+/)
  await details.getByRole('button', { name: 'Close', exact: true }).click()
  const progress = backend.routine()
  await page.getByRole('button', { name: 'Edit workout', exact: true }).click()
  await page.getByLabel('Workout date', { exact: true }).fill('2026-11-26')
  await page.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect.poll(() => backend.workouts()[0].date).toBe('2026-11-26')
  expect(backend.workouts()[0]).toMatchObject({ id: session.id, startedAt, finishedAt })
  expect(backend.workouts()[0].exercises).toEqual(workout.exercises)
  expect(backend.routine()).toEqual(progress)
})

test.describe('timezone changes', () => {
test.use({ timezoneId: undefined })
test('a resumed session keeps its captured day after a timezone change', async ({ page, context }) => {
  const cdp = await context.newCDPSession(page)
  await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'America/Los_Angeles' })
  await page.clock.setFixedTime(new Date(startedAt))
  const backend = await openWorkoutHarness(page)
  await mockTokenRefresh(page)
  await page.getByRole('button', { name: 'Start free workout', exact: true }).click()
  await expect.poll(() => backend.session()?.trainingDate).toBe('2026-11-27')
  const id = backend.session()!.id
  await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'Asia/Tokyo' })
  await page.reload()
  await page.locator('.app-strip:visible').getByRole('button', { name: 'Workouts', exact: true }).click()
  await page.getByRole('button', { name: /Workout in progress/ }).click()
  await page.clock.setFixedTime(new Date('2026-11-30T18:45:00Z'))
  await finish(page)
  await expect.poll(() => backend.workouts()[0]?.date).toBe('2026-11-27')
  expect(backend.workouts()[0]).toMatchObject({ id, startedAt, finishedAt: '2026-11-30T18:45:00.000Z' })
})
})

for (const validStart of [true, false]) test(`legacy resumed session uses ${validStart ? 'its valid start day' : 'finish day and omits a malformed start'}`, async ({ page }) => {
  const backup = workoutTestBackup()
  backup.data.session = { id: workoutTestId(91), day: 'Free workout', startedAt: validStart ? startedAt : '2026-02-30T12:00:00Z', exercises: [], entries: {}, skipped: [], warmups: [] }
  const finishedAt = '2026-11-30T18:45:00.000Z'
  await page.clock.setFixedTime(new Date(finishedAt))
  const backend = await openWorkoutHarness(page, backup)
  await page.getByRole('button', { name: /Workout in progress/ }).click()
  await finish(page)
  await expect.poll(() => backend.workouts().length).toBe(1)
  expect(backend.workouts()[0]).toMatchObject({ date: validStart ? '2026-11-27' : '2026-11-30', finishedAt })
  if (validStart) expect(backend.workouts()[0].startedAt).toBe(startedAt)
  else expect(backend.workouts()[0]).not.toHaveProperty('startedAt')
  expect(backend.routine().completed).toEqual([])
  expect(backend.routine().cycleHistory).toEqual([])
})
