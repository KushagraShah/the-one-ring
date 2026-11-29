import { expect, test } from '@playwright/test'
import { openWorkoutHarness, workoutTestBackup, workoutTestExercises, workoutTestId } from './workout-test-backend'

for (const origin of ['workout', 'result'] as const) {
  test(`a supporting workout replaces the library origin after an initial ${origin} visit`, async ({ page }) => {
    await page.clock.install({ time: new Date('2026-01-20T12:00:00') })
    const backup = workoutTestBackup()
    const exercise = workoutTestExercises[0]
    backup.data.workouts = ['Origin workout A', 'Supporting workout B'].map((day, index) => ({
      id: workoutTestId(800 + index), day, date: `2026-01-${19 - index}`,
      exercises: [{ id: workoutTestId(810 + index), name: exercise.name, exerciseId: exercise.id, skipped: false,
        sets: [{ weight: '20', reps: String(8 + index), done: true }], note: `Exact source ${day}` }],
    }))
    await openWorkoutHarness(page, backup)
    await page.getByRole('navigation', { name: 'Workout Tracker', exact: true }).getByRole('button', { name: 'Activity', exact: true }).click()
    const activity = page.locator('.activity-app')
    const path = activity.getByRole('navigation', { name: 'Activity path' })
    await activity.locator('.activity-workout-table').getByRole('link').filter({ hasText: 'Origin workout A' }).click()
    if (origin === 'result') {
      await activity.locator('.activity-results-table [data-history-focus="result-0"]').click()
      await activity.getByRole('link', { name: `Library: ${exercise.name}`, exact: true }).click()
    } else {
      await activity.locator('.activity-library-link').click()
    }
    const library = activity.locator('.contextual-library')
    await library.getByRole('button', { name: 'History', exact: true }).click()
    const supportingLink = library.locator('.context-history-row').filter({ hasText: 'Supporting workout B' })

    // Back preserves the singleton library's original origin, History tab and focused row.
    await supportingLink.click()
    await expect(activity.locator('#workout-review-heading')).toHaveText('Supporting workout B')
    await activity.getByRole('button', { name: '← Back to library exercise', exact: true }).click()
    await expect(activity).toHaveAttribute('data-activity-route', 'library')
    await expect(path).toContainText('Origin workout A')
    await expect(library.getByRole('button', { name: 'History', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(supportingLink).toBeFocused()

    // A direct library link from B replaces A as the source without adding nested libraries.
    await supportingLink.click()
    await activity.locator('.activity-library-link').click()
    await expect(activity).toHaveAttribute('data-activity-route', 'library')
    await expect(library).toHaveCount(1)
    await expect(path).toContainText('Supporting workout B')
    await expect(path).not.toContainText('Origin workout A')
    await expect(path).not.toContainText('Recorded:')
    await activity.getByRole('button', { name: '← Back to workout', exact: true }).click()
    await expect(activity).toHaveAttribute('data-activity-route', 'workout')
    await expect(activity.locator('#workout-review-heading')).toHaveText('Supporting workout B')
    await expect(activity.locator('.is-highlighted')).toContainText('Exact source Supporting workout B')
    await expect(activity.locator('.activity-library-link')).toBeFocused()
    await activity.getByRole('button', { name: '← Back to workouts', exact: true }).click()
    await expect(activity).toHaveAttribute('data-activity-route', 'root')
    await expect(library).toHaveCount(0)
  })
}
