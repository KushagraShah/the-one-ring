import { expect, test, type Locator, type Page } from '@playwright/test'
import { customizeSets, openWorkoutHarness, selectActivityPeriod, workoutTestBackup, workoutTestExercises, workoutTestId } from './workout-test-backend'

const [a, b, c, d] = workoutTestExercises
type Dismiss = 'Cancel' | 'Close' | 'Escape'

async function dismiss(page: Page, editor: Locator, action: Dismiss, cancelLabel = 'Cancel') {
  if (action === 'Escape') await page.keyboard.press('Escape')
  else await editor.getByRole('button', { name: action === 'Cancel' ? cancelLabel : 'Close', exact: true }).click()
}

async function unloadGuarded(page: Page) {
  return page.evaluate(() => {
    const event = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(event)
    return event.defaultPrevented
  })
}

async function openCorrection(page: Page, cardio: boolean, absentNote = false) {
  const backup = workoutTestBackup()
  backup.data.workouts = [{ id: workoutTestId(501), day: 'Dirty baseline record', date: '2026-01-10', exercises: [{
    name: a.name, exerciseId: a.id, skipped: false,
    sets: cardio ? [] : [{ weight: '20', reps: '8', done: true }, { weight: 'bodyweight', reps: 'unknown', done: false }],
    cardio: cardio ? { duration: '10', speed: '0', incline: '', done: true } : { duration: 'Legacy unfinished duration', speed: '', incline: '', done: false },
    ...(absentNote ? {} : { note: 'Opening note' }),
  }] }]
  const backend = await openWorkoutHarness(page, backup)
  await page.getByRole('button', { name: 'Activity', exact: true }).click()
  await selectActivityPeriod(page)
  await page.locator('.activity-workout-table').getByRole('link').filter({ hasText: 'Dirty baseline record' }).click()
  await page.getByRole('button', { name: 'Edit workout', exact: true }).click()
  const review = page.locator('.workout-correction')
  await review.getByRole('button', { name: `Edit result 1, ${a.name}`, exact: true }).click()
  const editor = page.getByRole('dialog', { name: `Edit ${a.name} in workout draft`, exact: true })
  await expect(editor).toBeVisible()
  if (!cardio) await customizeSets(page)
  return { backend, review, editor, input: editor.getByRole('textbox', { name: cardio ? 'Duration (min)' : 'Reps', exact: true }).first(), initial: cardio ? '10' : '8' }
}

for (const cardio of [false, true]) {
  for (const action of ['Cancel', 'Close', 'Escape'] as const) {
    test(`${cardio ? 'cardio' : 'strength'} correction fully reverts before ${action} without a discard guard`, async ({ page }) => {
      const { backend, editor, input, initial } = await openCorrection(page, cardio)
      const saved = backend.workouts()
      await expect.poll(() => unloadGuarded(page)).toBe(false)
      await input.fill('19')
      await expect.poll(() => unloadGuarded(page)).toBe(true)
      await input.fill(initial)
      await expect.poll(() => unloadGuarded(page)).toBe(false)
      await dismiss(page, editor, action, 'Cancel edit')
      await expect(editor).toBeHidden()
      await expect(page.getByRole('dialog', { name: 'Please confirm', exact: true })).toBeHidden()
      await page.locator('.workout-correction').getByRole('button', { name: 'Cancel', exact: true }).click()
      await expect(page.locator('.workout-correction')).toHaveCount(0)
      // The host checks both dirty callbacks and registered recovery drafts on departure.
      await page.getByRole('button', { name: 'Workout', exact: true }).click()
      await expect(page.getByRole('heading', { name: 'Workout.', exact: true })).toBeVisible()
      await expect(page.getByRole('dialog', { name: 'Discard history corrections?', exact: true })).toBeHidden()
      expect(backend.workouts()).toEqual(saved)
    })
  }

  test(`${cardio ? 'cardio' : 'strength'} correction keeps genuine changes guarded and confirms only changed values`, async ({ page }) => {
    const { backend, editor, input, initial } = await openCorrection(page, cardio)
    const original = backend.workouts()[0]
    await input.fill('19')
    await editor.getByRole('button', { name: 'Cancel edit', exact: true }).click()
    const confirm = page.getByRole('dialog', { name: 'Please confirm', exact: true })
    await expect(confirm).toContainText('Discard these unsaved result edits?')
    await confirm.getByRole('button', { name: 'Keep editing', exact: true }).click()
    await expect(input).toHaveValue('19')
    expect(backend.workouts()[0]).toEqual(original)
    // Revert numeric input, change a separate visible field, then save.
    await input.fill(initial)
    await editor.getByRole('textbox', { name: 'Note (optional)', exact: true }).fill('Actual note correction')
    await expect.poll(() => unloadGuarded(page)).toBe(true)
    await editor.getByRole('button', { name: 'Keep in workout draft', exact: true }).click()
    expect(backend.workouts()[0]).toEqual(original)
    await expect.poll(() => unloadGuarded(page)).toBe(true)
    await page.locator('.workout-correction').getByRole('button', { name: 'Save changes', exact: true }).click()
    await expect.poll(() => backend.workouts()[0].exercises[0].note).toBe('Actual note correction')
    expect(backend.workouts()[0].exercises[0].sets).toEqual(original.exercises[0].sets)
    expect(backend.workouts()[0].exercises[0].cardio).toEqual(original.exercises[0].cardio)
  })

  test(`${cardio ? 'cardio' : 'strength'} fully reverted Save preserves raw flags and permits departure while still open`, async ({ page }) => {
    const { backend, review, editor, input, initial } = await openCorrection(page, cardio, true)
    const original = backend.workouts()[0]
    expect(original.exercises[0]).not.toHaveProperty('note')
    await input.fill('19')
    await input.fill(initial)
    await editor.getByRole('button', { name: 'Keep in workout draft', exact: true }).click()
    expect(backend.workouts()[0]).toEqual(original)
    await review.getByRole('button', { name: 'Save changes', exact: true }).click()
    await expect(editor).toBeHidden()
    expect(backend.workouts()[0]).toEqual(original)
    await page.getByRole('button', { name: 'Edit workout', exact: true }).click()
    await review.getByRole('button', { name: `Edit result 1, ${a.name}`, exact: true }).click()
    if (!cardio) await customizeSets(page)
    await input.fill('19')
    await input.fill(initial)
    await expect.poll(() => unloadGuarded(page)).toBe(false)
    // A shell departure can be requested while a native editor dialog is open.
    // Invoke its normal handler directly because modal inertness blocks pointer clicks.
    await page.locator('.app-strip:visible').getByRole('button', { name: 'Habits', exact: true }).evaluate(element => (element as HTMLButtonElement).click())
    await expect(editor).toBeHidden()
    await expect(page.getByRole('dialog', { name: 'Discard history corrections?', exact: true })).toBeHidden()
    expect(backend.workouts()[0]).toEqual(original)
  })
}

async function openCycle(page: Page, create = false) {
  const backup = workoutTestBackup()
  if (create) backup.routines!.routines[0].rotations = []
  const backend = await openWorkoutHarness(page, backup)
  await page.getByRole('button', { name: 'Build routine', exact: true }).click()
  const title = create ? a.name : 'Legacy press cycle'
  await page.getByRole('button', { name: `Actions for ${title}`, exact: true }).click()
  await page.getByRole('menu', { name: `Actions for ${title}`, exact: true }).getByRole('menuitem', { name: create ? 'Make exercise cycle' : 'Edit cycle', exact: true }).click()
  const editor = page.getByRole('dialog', { name: create ? 'Create exercise cycle' : 'Edit exercise cycle', exact: true })
  await expect(editor).toBeVisible()
  return { backend, editor }
}

async function chooseVariant(page: Page, editor: Locator, position: number, name: string, equipment: string) {
  await editor.getByRole('button', { name: `Variant ${position}`, exact: true }).click()
  await page.getByRole('dialog', { name: `Variant ${position}`, exact: true }).getByRole('button', { name: `${name} · ${equipment}`, exact: true }).click()
}

async function closeActions(page: Page) {
  await expect(page.getByRole('menu', { name: /^Actions for / })).toHaveCount(0)
}

for (const create of [false, true]) {
  for (const action of ['Cancel', 'Close', 'Escape'] as const) {
    test(`${create ? 'create' : 'existing'} cycle untouched baseline closes by ${action} without dirty state`, async ({ page }) => {
      const { backend, editor } = await openCycle(page, create)
      const saved = backend.routine()
      await expect.poll(() => unloadGuarded(page)).toBe(false)
      await dismiss(page, editor, action)
      await expect(editor).toBeHidden()
      await expect(page.getByRole('dialog', { name: 'Please confirm', exact: true })).toBeHidden()
      await closeActions(page)
      await expect(page.getByRole('button', { name: 'Save changes', exact: true })).toBeDisabled()
      await page.getByRole('button', { name: 'Workout', exact: true }).click()
      await expect(page.getByRole('heading', { name: 'Workout.', exact: true })).toBeVisible()
      expect(backend.routine()).toEqual(saved)
    })
  }

  test(`${create ? 'create' : 'existing'} cycle fully reverted name, member order, anchors and membership permits an external departure`, async ({ page }) => {
    const { backend, editor } = await openCycle(page, create)
    const saved = backend.routine()
    const name = editor.getByRole('textbox', { name: 'Cycle name', exact: true })
    const originalName = await name.inputValue()
    await name.fill('Temporary cycle')
    await expect.poll(() => unloadGuarded(page)).toBe(true)
    await name.fill(originalName)
    if (!create) {
      await chooseVariant(page, editor, 3, d.name, d.equipment)
      await chooseVariant(page, editor, 3, c.name, c.equipment)
      await editor.getByRole('button', { name: `Move ${b.name} · ${b.equipment} up`, exact: true }).click()
      await editor.getByRole('button', { name: `Move ${b.name} · ${b.equipment} down`, exact: true }).click()
    }
    await editor.getByRole('button', { name: 'Add variant', exact: true }).click()
    await editor.getByRole('button', { name: 'Remove Unavailable variant (not selected)', exact: true }).last().click()
    await editor.getByRole('checkbox', { name: 'Lower', exact: true }).check()
    await editor.getByRole('checkbox', { name: 'Upper', exact: true }).uncheck()
    await editor.getByRole('checkbox', { name: 'Upper', exact: true }).check()
    await editor.getByRole('checkbox', { name: 'Lower', exact: true }).uncheck()
    await expect.poll(() => unloadGuarded(page)).toBe(false)
    // No shell guard means neither the routine draft nor cycle recovery entry remains active.
    await page.locator('.app-strip:visible').getByRole('button', { name: 'Habits', exact: true }).evaluate(element => (element as HTMLButtonElement).click())
    await expect(editor).toBeHidden()
    await expect(page.getByRole('dialog', { name: 'Discard routine draft?', exact: true })).toBeHidden()
    expect(backend.routine()).toEqual(saved)
  })
}

for (const reverted of [false, true]) test(`${reverted ? 'fully reverted' : 'untouched'} legacy cycle Apply preserves raw data and leaves outer Save disabled`, async ({ page }) => {
  const { backend, editor } = await openCycle(page)
  const saved = backend.routine()
  expect(saved.rotations![0]).not.toHaveProperty('remainingIds')
  const writes = backend.writes().length
  if (reverted) {
    const name = editor.getByRole('textbox', { name: 'Cycle name', exact: true })
    await name.fill('Temporary cycle')
    await editor.getByRole('button', { name: `Move ${b.name} · ${b.equipment} up`, exact: true }).click()
    await editor.getByRole('checkbox', { name: 'Lower', exact: true }).check()
    await expect.poll(() => unloadGuarded(page)).toBe(true)
    await name.fill('Legacy press cycle')
    await editor.getByRole('button', { name: `Move ${b.name} · ${b.equipment} down`, exact: true }).click()
    await editor.getByRole('checkbox', { name: 'Lower', exact: true }).uncheck()
  }
  await expect.poll(() => unloadGuarded(page)).toBe(false)
  await expect(editor.getByText(`Remaining in this pass: ${b.name} · Machine B → ${c.name} · Machine C → ${a.name} · Machine A`, { exact: true })).toBeVisible()
  await editor.getByRole('button', { name: 'Apply to routine draft', exact: true }).click()
  await expect(editor).toBeHidden()
  await expect(page.getByRole('dialog', { name: 'Please confirm', exact: true })).toBeHidden()
  await closeActions(page)
  await expect(page.getByRole('button', { name: 'Save changes', exact: true })).toBeDisabled()
  await expect.poll(() => unloadGuarded(page)).toBe(false)
  expect(backend.routine()).toEqual(saved)
  expect(backend.writes()).toHaveLength(writes)
  await page.getByRole('button', { name: 'Workout', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Workout.', exact: true })).toBeVisible()
  await expect(page.getByText(`First: ${b.name}`, { exact: true })).toBeVisible()
  await expect(page.getByRole('dialog', { name: 'Discard routine draft?', exact: true })).toBeHidden()
})

test('real cycle edits keep discard guards and Apply separate from routine Save', async ({ page }) => {
  const { backend, editor } = await openCycle(page)
  const saved = backend.routine()
  await editor.getByRole('textbox', { name: 'Cycle name', exact: true }).fill('Actual cycle edit')
  await expect.poll(() => unloadGuarded(page)).toBe(true)
  await page.keyboard.press('Escape')
  const confirm = page.getByRole('dialog', { name: 'Please confirm', exact: true })
  await expect(confirm).toContainText('Discard unapplied cycle edits?')
  await confirm.getByRole('button', { name: 'Keep editing', exact: true }).click()
  await expect(editor).toBeVisible()
  await editor.getByRole('button', { name: 'Apply to routine draft', exact: true }).click()
  await closeActions(page)
  expect(backend.routine()).toEqual(saved)
  await expect(page.getByRole('button', { name: 'Save changes', exact: true })).toBeEnabled()
  await page.getByRole('button', { name: 'Workout', exact: true }).click()
  const guard = page.getByRole('dialog', { name: 'Discard routine draft?', exact: true })
  await expect(guard).toBeVisible()
  await guard.getByRole('button', { name: 'Go back', exact: true }).click()
  await page.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect.poll(() => backend.routine().rotations![0].name).toBe('Actual cycle edit')
  expect(backend.routine().rotations![0].remainingIds).toEqual([b.id, c.id, a.id])
})
