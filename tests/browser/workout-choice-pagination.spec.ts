import { expect, test, type Locator } from '@playwright/test'
import { openWorkoutHarness, selectActivityPeriod, workoutTestBackup, workoutTestId } from './workout-test-backend'

function largeLibrary() {
  const backup = workoutTestBackup()
  backup.library!.push(...Array.from({ length: 296 }, (_, index) => ({
    id: workoutTestId(1000 + index), name: `Paged exercise ${String(index + 5).padStart(3, '0')}`,
    equipment: `Machine ${index + 5}`, sets: '3', kind: 'strength' as const,
  })))
  return backup
}

async function finalPage(dialog: Locator) {
  await expect(dialog.locator('.choice-list button')).toHaveCount(40)
  while (await dialog.getByRole('button', { name: 'Next page', exact: true }).isEnabled()) {
    await dialog.getByRole('button', { name: 'Next page', exact: true }).click()
    await expect(dialog.getByRole('status')).toBeFocused()
    expect(await dialog.locator('.choice-list button').count()).toBeLessThanOrEqual(40)
  }
  await expect(dialog.getByRole('status')).toContainText('Page 8 of 8')
}

test('routine add pages all 300 library entries and saves the final-page exact ID on a short phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 500 })
  const backup = largeLibrary()
  const last = backup.library!.at(-1)!
  const backend = await openWorkoutHarness(page, backup)
  await page.getByRole('button', { name: 'Build routine', exact: true }).click()
  await page.getByRole('navigation', { name: 'Routine days' }).getByRole('button', { name: 'Lower', exact: true }).click()
  await page.getByRole('button', { name: '+ Add exercise or cycle', exact: true }).click()
  const add = page.getByRole('dialog', { name: 'Add to Lower', exact: true })
  const trigger = add.getByRole('button', { name: 'Choose', exact: true })
  await trigger.click()
  const choices = page.getByRole('dialog', { name: 'Choose', exact: true })
  await choices.getByRole('button', { name: 'Next page', exact: true }).click()
  await expect(choices.locator('.choice-group')).toHaveText(['Exercises'])
  await choices.getByRole('button', { name: 'Previous page', exact: true }).click()
  await finalPage(choices)
  await expect(choices.locator('.choice-group')).toHaveText(['Exercises', 'Existing cycles'])
  const footer = await choices.locator('.choice-pagination').boundingBox()
  const dialogBounds = await choices.boundingBox()
  expect(footer).not.toBeNull()
  expect(footer!.y + footer!.height).toBeLessThanOrEqual(dialogBounds!.y + dialogBounds!.height)
  expect(footer!.y + footer!.height).toBeLessThanOrEqual(500)
  await choices.getByRole('button', { name: `${last.name} · ${last.equipment}`, exact: true }).click()
  await expect(trigger).toBeFocused()
  await expect(trigger).toContainText(last.name)
  await add.getByRole('button', { name: 'Add to draft', exact: true }).click()
  await page.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect.poll(() => backend.routine().days[1].exercises.at(-1)?.id).toBe(last.id)
})

test('cycle member paging, selected-page reopening and filtered final choice preserve exact IDs', async ({ page }) => {
  const backup = largeLibrary()
  const last = backup.library!.at(-1)!
  const backend = await openWorkoutHarness(page, backup)
  await page.getByRole('button', { name: 'Build routine', exact: true }).click()
  await page.getByRole('button', { name: 'Actions for Legacy press cycle', exact: true }).click()
  await page.getByRole('menu', { name: 'Actions for Legacy press cycle', exact: true }).getByRole('menuitem', { name: 'Edit cycle', exact: true }).click()
  const editor = page.getByRole('dialog', { name: 'Edit exercise cycle', exact: true })
  const trigger = editor.getByRole('button', { name: 'Variant 1', exact: true })
  await trigger.click()
  const choices = page.getByRole('dialog', { name: 'Variant 1', exact: true })
  await finalPage(choices)
  await choices.getByRole('button', { name: `${last.name} · ${last.equipment}`, exact: true }).click()
  await expect(trigger).toBeFocused()
  await trigger.click()
  await expect(choices.getByRole('status')).toContainText('Page 8 of 8')
  await expect(choices.getByRole('button', { name: `${last.name} · ${last.equipment}`, exact: true })).toHaveAttribute('aria-pressed', 'true')
  await choices.getByLabel('Filter options', { exact: true }).fill(last.name)
  await expect(choices.getByRole('status')).toHaveText('1 option · Page 1 of 1')
  await expect(choices.locator('.choice-list button')).toHaveCount(1)
  await choices.getByRole('button', { name: `${last.name} · ${last.equipment}`, exact: true }).click()
  await editor.getByRole('button', { name: 'Apply to routine draft', exact: true }).click()
  await expect(editor).toHaveCount(0)
  await expect(page.getByRole('menu')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Actions for Legacy press cycle', exact: true })).toBeFocused()
  await page.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect.poll(() => backend.routine().rotations![0].options[0]).toBe(last.id)
})

test('Activity exercise filter bounds a library-sized list and reaches the filtered last variant', async ({ page }) => {
  const backup = largeLibrary()
  const last = backup.library!.at(-1)!
  backup.data.workouts = [{ id: workoutTestId(2000), day: 'Final variant evidence', date: '2026-01-01', exercises: [{ name: last.name, exerciseId: last.id, skipped: false, sets: [{ weight: '5', reps: '8', done: true }] }] }]
  await openWorkoutHarness(page, backup)
  await page.getByRole('button', { name: 'Activity', exact: true }).click()
  await selectActivityPeriod(page)
  await page.getByRole('button', { name: 'Filters', exact: true }).click()
  const trigger = page.getByRole('button', { name: 'Filter exercise', exact: true })
  await trigger.click()
  const choices = page.getByRole('dialog', { name: 'Filter exercise', exact: true })
  await expect(choices.locator('.choice-list button')).toHaveCount(40)
  await choices.getByRole('button', { name: 'Next page', exact: true }).click()
  await choices.getByLabel('Filter options', { exact: true }).fill(last.name)
  await expect(choices.getByRole('status')).toHaveText('1 option · Page 1 of 1')
  await choices.getByRole('button', { name: last.name, exact: true }).click()
  await expect(trigger).toBeFocused()
  await page.getByRole('dialog', { name: 'Activity filters', exact: true }).getByRole('button', { name: 'Show results', exact: true }).click()
  await expect(page.locator('.activity-workout-table tbody tr')).toHaveCount(1)
  await expect(page.locator('.activity-workout-table')).toContainText('Final variant evidence')
})

test('shared choice pagination keeps groups, disabled options, no-op selection and native dialog focus', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 500 })
  await page.goto('/tests/browser/choice-select-fixture.html')
  const trigger = page.getByRole('button', { name: 'Grouped choices', exact: true })
  await trigger.click()
  const choices = page.getByRole('dialog', { name: 'Grouped choices', exact: true })
  await expect(choices.getByRole('status')).toHaveText('301 options · Page 8 of 8')
  await expect(choices.getByRole('button', { name: 'Choice 299', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await choices.getByRole('button', { name: 'Choice 299', exact: true }).click()
  await expect(page.getByLabel('Change count')).toHaveText('0')
  await expect(trigger).toBeFocused()
  await trigger.click()
  await choices.getByLabel('Filter options', { exact: true }).fill('Choice 4')
  await expect(choices.getByRole('status')).toContainText('Page 1 of 1')
  await expect(choices.getByRole('button', { name: 'Choice 41', exact: true })).toBeDisabled()
  await choices.getByLabel('Filter options', { exact: true }).fill('Unavailable')
  await expect(choices.getByRole('button', { name: 'Unavailable choice', exact: true })).toBeDisabled()
  await choices.getByLabel('Filter options', { exact: true }).fill('nothing matches')
  await expect(choices.locator('.choice-list button')).toHaveCount(0)
  await expect(choices.getByRole('status')).toHaveText('0 options · Page 1 of 1')
  await choices.getByLabel('Filter options', { exact: true }).fill('')
  await expect(choices.locator('.choice-list button')).toHaveCount(40)
  await choices.getByRole('button', { name: 'Next page', exact: true }).click()
  await expect(choices.getByRole('status')).toBeFocused()
  await expect(choices.locator('.choice-group')).toHaveText(['First group', 'Second group'])
  await page.keyboard.press('Tab')
  await expect(choices.getByRole('button', { name: 'Previous page', exact: true })).toBeFocused()
  const focusSamples: { withinDialog: boolean; documentFocused: boolean; activeTag: string | undefined }[] = []
  for (let index = 0; index < 48; index++) {
    await page.keyboard.press('Tab')
    const focus = await choices.evaluate(dialog => ({
      modal: dialog.matches(':modal'), withinDialog: dialog.contains(document.activeElement),
      documentFocused: document.hasFocus(), activeTag: document.activeElement?.tagName,
    }))
    expect(focus.modal).toBe(true)
    // Native dialogs may yield Tab to browser chrome; background app controls must stay inert.
    if (!focus.withinDialog) {
      expect(focus.documentFocused).toBe(false)
      expect(focus.activeTag).toBe('BODY')
    }
    if (focusSamples.at(-1)?.withinDialog === false) expect(focus.withinDialog).toBe(true)
    focusSamples.push(focus)
    for (const outside of [trigger, page.getByRole('button', { name: 'Small choices', exact: true })]) {
      expect(await outside.evaluate(element => {
        const previous = document.activeElement
        element.focus()
        return document.activeElement === previous && document.activeElement !== element
      })).toBe(true)
    }
  }
  expect(focusSamples.filter(sample => sample.withinDialog).length).toBeGreaterThan(40)
  await test.info().attach('native-modal-focus', { body: JSON.stringify(focusSamples, null, 2), contentType: 'application/json' })
  await choices.getByRole('button', { name: 'Close', exact: true }).focus()
  await page.keyboard.press('Escape')
  await expect(choices).toHaveCount(0)
  await expect(trigger).toBeFocused()
  await trigger.click()
  await page.mouse.click(1, 1)
  await expect(choices).toHaveCount(0)
  await expect(trigger).toBeFocused()
  await page.getByRole('button', { name: 'Small choices', exact: true }).click()
  const small = page.getByRole('dialog', { name: 'Small choices', exact: true })
  await expect(small.locator('.choice-list button')).toHaveCount(2)
  await expect(small.getByLabel('Filter options', { exact: true })).toHaveCount(0)
  await expect(small.locator('.choice-pagination')).toHaveCount(0)
  await expect(small.getByRole('button', { name: 'Two', exact: true })).toBeDisabled()
  await small.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Small choices', exact: true })).toBeFocused()
})
