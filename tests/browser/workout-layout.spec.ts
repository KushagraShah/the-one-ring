import { test, expect, type Locator, type Page } from '@playwright/test'
import { customizeSets, openFinish, openWorkoutHarness, selectActivityPeriod, workoutTestBackup } from './workout-test-backend'

for (const viewport of [{ width: 320, height: 844 }, { width: 360, height: 800 }, { width: 390, height: 500 }, { width: 1440, height: 900 }]) {
  test(`workout entry and routine actions remain reachable at ${viewport.width}×${viewport.height}`, async ({ page }, info) => {
    await page.setViewportSize(viewport)
    await page.goto('/')
    await page.getByRole('button', { name: 'Explore the demo' }).click()
    await page.locator('.app-strip:visible').getByRole('button', { name: 'Workouts', exact: true }).click()
    const nav = page.getByRole('navigation', { name: 'Workout Tracker', exact: true })
    for (const name of ['Workout', 'Build routine', 'Library', 'Activity']) {
      await expect(nav.getByRole('button', { name, exact: true })).toBeVisible()
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.getByRole('button', { name: 'Start workout', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Customize sets', exact: true })).toHaveAttribute('aria-expanded', 'false')
    await expectEditorToFit(page.locator('.result-editor'))
    await customizeSets(page)
    await expect(page.getByLabel('Reps', { exact: true })).toHaveCount(3)
    await expectEditorToFit(page.locator('.result-editor'))
    for (const input of await page.locator('.result-editor input').all()) {
      const bounds = await input.boundingBox()
      expect(bounds?.height).toBeGreaterThanOrEqual(44)
    }
    for (const control of await page.locator('.session-top .outline-button,.exercise-nav-arrow,.session-list-button,.session-chip').all()) {
      const bounds = await control.boundingBox()
      expect(bounds?.height).toBeGreaterThanOrEqual(44)
      expect(bounds?.width).toBeGreaterThanOrEqual(44)
    }
    const setup = page.locator('.setup-panel')
    const previous = page.locator('.previous')
    const editor = page.locator('.result-editor')
    expect(await setup.evaluate((element, next) => Boolean(element.compareDocumentPosition(next!) & Node.DOCUMENT_POSITION_FOLLOWING), await previous.elementHandle())).toBe(true)
    expect(await editor.evaluate((element, next) => Boolean(element.compareDocumentPosition(next!) & Node.DOCUMENT_POSITION_FOLLOWING), await setup.elementHandle())).toBe(true)
    const save = page.getByRole('button', { name: 'Save log', exact: true })
    await save.scrollIntoViewIfNeeded()
    await save.click({ trial: true })
    await page.screenshot({ path: info.outputPath('session.png'), animations: 'disabled' })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    const finish = page.getByRole('button', { name: 'End workout', exact: true })
    await openFinish(page)
    const dialog = page.getByRole('dialog', { name: 'Finish workout?', exact: true })
    await expectConfirmationActionsToFit(dialog)
    await dialog.getByRole('button', { name: 'Return to workout', exact: true }).click()
    await expect(finish).toBeFocused()
    await page.getByRole('button', { name: 'Leave', exact: true }).click()
    await nav.getByRole('button', { name: 'Build routine', exact: true }).click()
    const routineSave = page.getByRole('button', { name: 'Save changes', exact: true })
    // Exercise scrolling above the fixed navigation, which is inside the viewport.
    await routineSave.evaluate(element => element.scrollIntoView({ block: 'center' }))
    await page.screenshot({ path: info.outputPath('routine.png'), animations: 'disabled' })
    const bounds = await routineSave.boundingBox()
    const bottomNav = await page.locator('.mobile-nav:visible').count() ? await page.locator('.mobile-nav:visible').boundingBox() : null
    if (bounds && bottomNav) expect(bounds.y + bounds.height).toBeLessThanOrEqual(bottomNav.y + 1)
  })
}

test('workout controls remain usable with simulated 200 percent text enlargement', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await page.getByRole('button', { name: 'Explore the demo' }).click()
  await page.locator('.app-strip:visible').getByRole('button', { name: 'Workouts', exact: true }).click()
  await page.getByRole('button', { name: 'Start workout', exact: true }).click()
  await customizeSets(page)
  // Capture computed sizes first so nested elements grow once, without compounding inheritance.
  // This exercises text reflow; physical browser zoom and native keyboards are separate checks.
  await page.evaluate(() => {
    const elements = [...document.querySelectorAll<HTMLElement>('body, body *')]
    const sizes = elements.map(element => Number.parseFloat(getComputedStyle(element).fontSize))
    elements.forEach((element, index) => { if (Number.isFinite(sizes[index])) element.style.fontSize = `${sizes[index] * 2}px` })
  })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  const reps = page.getByLabel('Reps', { exact: true }).first()
  await reps.fill('8')
  const save = page.getByRole('button', { name: 'Save log', exact: true })
  await save.scrollIntoViewIfNeeded()
  await save.click({ trial: true })
  await openFinish(page)
  const dialog = page.getByRole('dialog', { name: 'Finish workout?' })
  await dialog.getByRole('button', { name: 'Return to workout', exact: true }).click()
  await expect(reps).toHaveValue('8')
})

async function expectEditorToFit(editor: Locator) {
  // Measure final control geometry after the Customize sets reveal finishes.
  await editor.evaluate(async element => {
    await Promise.all(element.getAnimations({ subtree: true }).map(animation => animation.finished))
  })
  const layout = await editor.evaluate(element => {
    const bounds = element.getBoundingClientRect()
    const parts = [...element.querySelectorAll<HTMLElement>('fieldset,legend,label,input,textarea,button,.result-editor-set,.result-set-summary,.result-set-summary li,.result-editor-shared,.result-editor-patterns,.result-editor-actions,.result-editor-summary,.result-editor-error')]
    return {
      viewport: innerWidth, left: bounds.left, right: bounds.right,
      parts: parts.map(part => {
        const rect = part.getBoundingClientRect()
        return {
          name: part.getAttribute('aria-label') || part.textContent?.trim().slice(0, 80) || part.tagName,
          left: rect.left, right: rect.right, height: rect.height,
          clipsText: !part.matches('input,textarea') && part.scrollWidth > part.clientWidth + 1,
          control: part.matches('input,textarea,button'),
        }
      }),
    }
  })
  expect(layout.left).toBeGreaterThanOrEqual(0)
  expect(layout.right).toBeLessThanOrEqual(layout.viewport)
  expect(layout.parts.filter(part => part.left < layout.left - 1 || part.right > layout.right + 1 || part.clipsText)).toEqual([])
  for (const part of layout.parts.filter(part => part.control)) expect(part.height, part.name).toBeGreaterThanOrEqual(44)
}

async function enlargeText(page: Page) {
  await page.evaluate(() => {
    const state = window as typeof window & { textBase?: Map<HTMLElement, string> }
    const prior = state.textBase ?? new Map<HTMLElement, string>()
    // Restore old nodes before measuring: new dialogs must grow once too,
    // without inheriting already doubled sizes or compounding existing text.
    for (const [element, size] of prior) if (element.isConnected) element.style.fontSize = size
    const elements = [...document.querySelectorAll('body,body *')].filter(element => element instanceof HTMLElement)
    const sizes = elements.map(element => Number.parseFloat(getComputedStyle(element).fontSize))
    elements.forEach((element, index) => {
      if (!prior.has(element)) prior.set(element, element.style.fontSize)
      element.style.fontSize = `${sizes[index] * 2}px`
    })
    state.textBase = prior
  })
}

async function expectConfirmationActionsToFit(dialog: Locator) {
  await expect(dialog.getByRole('button')).toHaveCount(2)
  await expect(dialog.getByRole('button', { name: 'Return to workout', exact: true })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Finish workout', exact: true })).toBeVisible()
  for (const button of await dialog.getByRole('button').all()) {
    await button.scrollIntoViewIfNeeded()
    await button.click({ trial: true })
    await expect(button).toBeInViewport({ ratio: 0.999 })
    const layout = await button.evaluate(element => {
      const bounds = element.getBoundingClientRect()
      const modal = element.closest('dialog')!.getBoundingClientRect()
      return { left: bounds.left, right: bounds.right, height: bounds.height, width: bounds.width,
        modalLeft: modal.left, modalRight: modal.right, viewport: innerWidth,
        clipsText: element.scrollWidth > element.clientWidth + 1 }
    })
    expect(layout.left).toBeGreaterThanOrEqual(Math.max(0, layout.modalLeft))
    expect(layout.right).toBeLessThanOrEqual(Math.min(layout.viewport, layout.modalRight))
    expect(layout.height).toBeGreaterThanOrEqual(44)
    expect(layout.width).toBeGreaterThanOrEqual(44)
    expect(layout.clipsText).toBe(false)
  }
}

for (const viewport of [{ width: 320, height: 844 }, { width: 390, height: 500 }]) {
  test(`result editor reflows all fields and actions with 200 percent text at ${viewport.width}×${viewport.height}`, async ({ page }, info) => {
    await page.setViewportSize(viewport)
    await openWorkoutHarness(page)
    await page.getByRole('button', { name: 'Start workout', exact: true }).click()
    const editor = page.locator('.result-editor')
    await enlargeText(page)
    await expect(editor.getByLabel('Set summary')).toBeVisible()
    await expectEditorToFit(editor)
    await customizeSets(page)
    await enlargeText(page)
    // Defaults are valid now; explicitly introduce an invalid value to retain error reflow coverage.
    await editor.getByLabel('Reps', { exact: true }).first().fill('0')
    await expectEditorToFit(editor)
    await page.screenshot({ path: info.outputPath('text200-session.png'), fullPage: true, animations: 'disabled' })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await editor.getByRole('button', { name: 'Save log', exact: true }).click()
    await enlargeText(page)
    await expect(editor.locator('.result-editor-summary')).toBeVisible()
    await expect(editor.locator('[data-result-field="reps-0"]')).toBeFocused()
    await expect(editor.locator('[data-result-field="reps-0"]')).toHaveAttribute('aria-invalid', 'true')
    await expectEditorToFit(editor)
    const weights = editor.getByLabel('Weight (kg)', { exact: true })
    await editor.getByLabel('Shared weight (kg)', { exact: true }).fill('20')
    for (const weight of await weights.all()) await expect(weight).toHaveValue('20')
    await editor.getByRole('button', { name: '12 / 10 / 8', exact: true }).click()
    await page.getByRole('dialog', { name: 'Please confirm', exact: true }).getByRole('button', { name: 'Replace reps', exact: true }).click()
    await expect(editor.getByLabel('Reps', { exact: true }).nth(2)).toHaveValue('8')
    await editor.getByRole('button', { name: 'Add set', exact: true }).click()
    await expect(editor.getByRole('group', { name: 'Set 4', exact: true })).toBeVisible()
    await enlargeText(page)
    await expectEditorToFit(editor)
    await editor.getByRole('button', { name: 'Remove set 4', exact: true }).click()
    await expect(editor.getByRole('group', { name: 'Set 4', exact: true })).toHaveCount(0)
    await editor.getByLabel('Note', { exact: false }).fill('Text enlargement retains the complete log')
    const finish = page.getByRole('button', { name: 'End workout', exact: true })
    for (const dismissal of ['Return', 'Escape']) {
      await openFinish(page)
      const dialog = page.getByRole('dialog', { name: 'Finish workout?', exact: true })
      await enlargeText(page)
      await expectConfirmationActionsToFit(dialog)
      const back = dialog.getByRole('button', { name: 'Return to workout', exact: true })
      await back.scrollIntoViewIfNeeded()
      await page.screenshot({ path: info.outputPath(`text200-finish-${dismissal}.png`), animations: 'disabled' })
      if (dismissal === 'Return') await back.click()
      else await page.keyboard.press('Escape')
      await expect(dialog).toHaveCount(0)
      await expect(finish).toBeFocused()
      await expect(weights.first()).toHaveValue('20')
      await expect(editor.getByLabel('Reps', { exact: true }).nth(2)).toHaveValue('8')
      await expect(editor.getByLabel('Note', { exact: false })).toHaveValue('Text enlargement retains the complete log')
    }
    await editor.getByRole('button', { name: 'Save log', exact: true }).click()
    await expect(editor).toHaveCount(0)
    await expect(page.locator('.completed-summary')).toContainText('Text enlargement retains the complete log')
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  })
}

test('long exercise names and setup keep entry and finish reachable on a short phone', async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 500 })
  const backup = workoutTestBackup()
  const routine = backup.routines!.routines[0]
  routine.rotations = []
  const name = 'A deliberately long exercise and machine variant name that wraps across several lines'
  const note = Array.from({ length: 12 }, (_, index) => `Setup reminder ${index + 1}: adjust the seat and check the handles.`).join('\n\n')
  backup.library![0] = { ...backup.library![0], name, note }
  routine.days[0].exercises[0] = { ...routine.days[0].exercises[0], name, note }
  await openWorkoutHarness(page, backup)
  await page.getByRole('button', { name: 'Start workout', exact: true }).click()
  await expect(page.locator('.exercise-name h1')).toHaveText(name)
  await expect(page.locator('.setup-panel')).toContainText('Setup reminder 12')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await customizeSets(page)
  await page.getByLabel('Reps', { exact: true }).first().fill('8')
  const save = page.getByRole('button', { name: 'Save log', exact: true })
  await save.scrollIntoViewIfNeeded()
  await save.click({ trial: true })
  await page.screenshot({ path: info.outputPath('long-session.png'), animations: 'disabled' })
  await openFinish(page)
  const finish = page.getByRole('dialog', { name: 'Finish workout?' })
  await finish.getByRole('button', { name: 'Return to workout', exact: true }).click()
  await expect(page.getByLabel('Reps', { exact: true }).first()).toHaveValue('8')
})

async function expectPickerDismissalToRestoreFocus(page: Page, picker: Locator, enlarged = false) {
  for (const dismissal of ['Escape', 'Close']) {
    await picker.click()
    const choices = page.getByRole('dialog', { name: 'Choose an exercise', exact: true })
    await expect(choices).toBeVisible()
    if (enlarged) await enlargeText(page)
    if (dismissal === 'Escape') await page.keyboard.press('Escape')
    else await choices.getByRole('button', { name: 'Close', exact: true }).click()
    await expect(choices).toHaveCount(0)
    await expect(picker).toBeFocused()
  }
}

test('Activity picker restores focus on Escape, Close and choosing an inline exercise', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 })
  await openWorkoutHarness(page)
  await page.getByRole('button', { name: 'Activity', exact: true }).click()
  await page.getByRole('button', { name: 'Exercises', exact: true }).click()
  const picker = page.getByRole('button', { name: 'Choose an exercise', exact: true })
  await expectPickerDismissalToRestoreFocus(page, picker)
  await picker.click()
  await page.getByRole('dialog', { name: 'Choose an exercise', exact: true }).getByRole('button', { name: /Harness press A/ }).click()
  const history = page.locator('.exercise-progress')
  await expect(history).toBeVisible()
  await expect(history.getByRole('button', { name: 'Harness press A', exact: true })).toBeFocused()
  await expect(history.getByRole('button', { name: 'History', exact: true })).toHaveAttribute('aria-pressed', 'true')
})

test('historical heading and Activity picker reflow after closing correction at 320px with 200 percent text', async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 844 })
  const backup = workoutTestBackup()
  const exercise = backup.library![0]
  const title = 'Historical correction fixture'
  backup.data.workouts = [{
    id: '72000000-0000-4000-8000-000000000901', day: title, date: '2026-11-20T12:00:00Z',
    exercises: [{ name: exercise.name, exerciseId: exercise.id,
      sets: Array.from({ length: 3 }, () => ({ weight: '20', reps: '8', done: true })),
      skipped: false, note: 'Retained synthetic result' }],
  }]
  await openWorkoutHarness(page, backup)
  await page.getByRole('button', { name: 'Activity', exact: true }).click()
  await selectActivityPeriod(page)
  await page.locator('.activity-workout-table').getByRole('link').filter({ hasText: title }).click()
  await page.getByRole('button', { name: 'Edit workout', exact: true }).click()
  const edit = page.getByRole('button', { name: `Edit result 1, ${exercise.name}`, exact: true })
  await edit.click()
  const dialog = page.getByRole('dialog', { name: `Edit ${exercise.name} in workout draft`, exact: true })
  await customizeSets(page)
  await enlargeText(page)
  await expectEditorToFit(dialog.locator('.result-editor'))
  await dialog.getByRole('button', { name: 'Cancel edit', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(edit).toBeFocused()
  await page.locator('.workout-correction').getByRole('button', { name: 'Cancel', exact: true }).click()
  const heading = page.getByRole('heading', { name: title, exact: true })
  expect(await heading.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await heading.scrollIntoViewIfNeeded()
  await page.screenshot({ path: info.outputPath('text200-review-after-correction.png'), animations: 'disabled' })
  await page.getByRole('button', { name: '← Back to workouts', exact: true }).click()
  await page.getByRole('button', { name: 'Exercises', exact: true }).click()
  await enlargeText(page)
  const picker = page.getByRole('button', { name: 'Choose an exercise', exact: true })
  await picker.scrollIntoViewIfNeeded()
  await expect(picker).toBeInViewport({ ratio: 0.999 })
  const layout = await picker.evaluate(element => {
    const bounds = element.getBoundingClientRect()
    const contents = document.createRange()
    contents.selectNodeContents(element)
    return { left: bounds.left, right: bounds.right, height: bounds.height,
      clipsText: element.scrollWidth > element.clientWidth + 1,
      textFits: [...contents.getClientRects()].every(rect => rect.left >= bounds.left && rect.right <= bounds.right) }
  })
  expect(layout.left).toBeGreaterThanOrEqual(0)
  expect(layout.right).toBeLessThanOrEqual(320)
  expect(layout.height).toBeGreaterThanOrEqual(44)
  expect(layout.clipsText).toBe(false)
  expect(layout.textFits).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await page.screenshot({ path: info.outputPath('text200-activity-picker.png'), animations: 'disabled' })
  await expectPickerDismissalToRestoreFocus(page, picker, true)
})
