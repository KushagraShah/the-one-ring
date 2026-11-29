import { test, expect } from '@playwright/test'
import { customizeSets, openFinish } from './workout-test-backend'

for (const count of [1, 2, 3, 5]) {
  test(`${count}-set result survives confirmation, resumption, finish and correction`, async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: 'Explore the demo' }).click()
    await page.locator('.app-strip:visible').getByRole('button', { name: 'Workouts', exact: true }).click()
    await page.getByRole('button', { name: 'Start workout', exact: true }).click()
    await customizeSets(page)
    const reps = page.getByLabel('Reps', { exact: true })
    while (await reps.count() > count) {
      const populated = Boolean(await reps.last().inputValue() || await page.getByLabel('Weight (kg)', { exact: true }).last().inputValue())
      await page.getByRole('button', { name: `Remove set ${await reps.count()}`, exact: true }).click()
      if (populated) await page.getByRole('dialog').getByRole('button', { name: 'Remove set', exact: true }).click()
    }
    while (await reps.count() < count) await page.getByRole('button', { name: 'Add set', exact: true }).click()
    for (let index = 0; index < count; index++) {
      await reps.nth(index).fill(String(index + 5))
      await page.getByLabel('Weight (kg)', { exact: true }).nth(index).fill(index % 2 ? '0' : '')
    }
    await page.getByRole('textbox', { name: 'Note (optional)', exact: true }).fill(`${count} original sets`)
    await page.getByRole('button', { name: 'Save log', exact: true }).click()
    await expect(page.getByText('✓ Log confirmed', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Leave', exact: true }).click()
    await page.getByRole('button', { name: /Workout in progress/ }).click()
    await page.getByRole('button', { name: /^1\..*, completed$/ }).click()
    await expect(page.locator('.completed-summary')).toContainText(`${count} original sets`)
    await openFinish(page)
    const finish = page.getByRole('dialog', { name: 'Finish workout?' })
    await expect(finish).toContainText('1 recorded')
    await finish.getByRole('button', { name: 'Finish workout', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Workout recorded', exact: true })).toBeVisible()
    await expect(page.locator('.latest-review')).toContainText(`${count} strength sets`)
    await page.getByRole('button', { name: 'Review workout', exact: true }).click()
    await page.getByRole('button', { name: 'Edit workout', exact: true }).click()
    await page.getByRole('button', { name: /^Edit result 1,/ }).click()
    const editor = page.getByRole('dialog', { name: /in workout draft$/ })
    await expect(editor.getByRole('button', { name: 'Customize sets', exact: true })).toHaveAttribute('aria-expanded', 'false')
    await customizeSets(page)
    await expect(editor.getByLabel('Reps', { exact: true })).toHaveCount(count)
    for (let index = 0; index < count; index++) {
      await expect(editor.getByLabel('Reps', { exact: true }).nth(index)).toHaveValue(String(index + 5))
      await expect(editor.getByLabel('Weight (kg)', { exact: true }).nth(index)).toHaveValue(index % 2 ? '0' : '')
    }
    await expect(editor.getByRole('textbox', { name: 'Note (optional)', exact: true })).toHaveValue(`${count} original sets`)
    await editor.getByRole('textbox', { name: 'Note (optional)', exact: true }).fill(`${count} corrected sets`)
    await editor.getByRole('button', { name: 'Keep in workout draft', exact: true }).click()
    await expect(editor).toHaveCount(0)
    await expect(page.locator('.workout-correction .review-exercise').first()).toContainText(`${count} corrected sets`)
    await page.locator('.workout-correction').getByRole('button', { name: 'Save changes', exact: true }).click()
    await expect(page.locator('.activity-results-table tbody tr').first()).toContainText(`${count} corrected sets`)
    await page.getByRole('button', { name: 'Edit workout', exact: true }).click()
    await page.getByRole('button', { name: /^Edit result 1,/ }).click()
    await customizeSets(page)
    await expect(editor.getByLabel('Reps', { exact: true })).toHaveCount(count)
    for (let index = 0; index < count; index++) {
      await expect(editor.getByLabel('Reps', { exact: true }).nth(index)).toHaveValue(String(index + 5))
      await expect(editor.getByLabel('Weight (kg)', { exact: true }).nth(index)).toHaveValue(index % 2 ? '0' : '')
    }
    await expect(editor.getByRole('textbox', { name: 'Note (optional)', exact: true })).toHaveValue(`${count} corrected sets`)
  })
}
