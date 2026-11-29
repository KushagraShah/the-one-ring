import { expect, test, type Locator } from '@playwright/test'
import { customizeSets, openFinish, openWorkoutHarness, selectActivityPeriod, workoutTestBackup, workoutTestId } from './workout-test-backend'

async function textContrast(element: Locator) {
  return element.evaluate(node => {
    const context = document.createElement('canvas').getContext('2d')!
    const channels = (color: string) => {
      context.clearRect(0, 0, 1, 1)
      context.fillStyle = color
      context.fillRect(0, 0, 1, 1)
      const data = context.getImageData(0, 0, 1, 1).data
      return [data[0], data[1], data[2], data[3] / 255]
    }
    const over = (front: number[], back: number[]) => front.slice(0, 3).map((value, index) => value * front[3] + back[index] * (1 - front[3]))
    const layers: number[][] = []
    for (let ancestor: Element | null = node; ancestor; ancestor = ancestor.parentElement) layers.push(channels(getComputedStyle(ancestor).backgroundColor))
    const background = layers.reverse().reduce((back, front) => over(front, back), [255, 255, 255])
    const foreground = over(channels(getComputedStyle(node).color), background)
    const luminance = (color: number[]) => color.map(value => value / 255).map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4).reduce((sum, value, index) => sum + value * [.2126, .7152, .0722][index], 0)
    const light = luminance(foreground), dark = luminance(background)
    return (Math.max(light, dark) + .05) / (Math.min(light, dark) + .05)
  })
}

test('result errors meet text contrast and cancelling finish returns keyboard focus to the workout action', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 500 })
  await openWorkoutHarness(page)
  await page.getByRole('button', { name: 'Start workout', exact: true }).click()
  await customizeSets(page)
  await page.getByRole('textbox', { name: 'Reps', exact: true }).first().fill('0')
  await page.getByRole('button', { name: 'Save log', exact: true }).click()
  const error = page.locator('.result-editor-error').first()
  await expect(error).toBeVisible()
  expect(await textContrast(error)).toBeGreaterThanOrEqual(4.5)
  expect(await textContrast(page.locator('.result-editor-summary'))).toBeGreaterThanOrEqual(4.5)
  const finish = page.getByRole('button', { name: 'End workout', exact: true })
  await openFinish(page)
  const confirmation = page.getByRole('dialog', { name: 'Finish workout?', exact: true })
  await confirmation.getByRole('button', { name: 'Return to workout', exact: true }).click()
  await expect(confirmation).toHaveCount(0)
  await expect(finish).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('menuitem', { name: 'Finish early', exact: true })).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('menuitem', { name: 'Cancel workout', exact: true })).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Enter')
  await expect(confirmation).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(confirmation).toHaveCount(0)
  await expect(finish).toBeFocused()
  await openFinish(page)
  await confirmation.getByRole('button', { name: 'Finish workout', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Workout closed', exact: true })).toBeVisible()
  await expect(finish).toHaveCount(0)
})

test('phone workout navigation keeps four touch-sized controls in one row after shared CSS loads', async ({ page }) => {
  await openWorkoutHarness(page)
  const nav = page.getByRole('navigation', { name: 'Workout Tracker', exact: true })
  for (const viewport of [{ width: 320, height: 844 }, { width: 360, height: 800 }, { width: 390, height: 500 }]) {
    await page.setViewportSize(viewport)
    const controls = nav.getByRole('button')
    await expect(controls).toHaveCount(4)
    expect(await nav.evaluate(element => getComputedStyle(element).display)).toBe('grid')
    const positions = await controls.evaluateAll(elements => elements.map(element => {
      const rect = element.getBoundingClientRect()
      return { top: rect.top, bottom: rect.bottom, right: rect.right, height: rect.height }
    }))
    const commonHeight = Math.min(...positions.map(position => position.bottom)) - Math.max(...positions.map(position => position.top))
    expect(commonHeight).toBeGreaterThanOrEqual(40)
    for (const position of positions) { expect(position.height).toBeGreaterThanOrEqual(44); expect(position.right).toBeLessThanOrEqual(viewport.width) }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await expect(nav.getByRole('button', { name: 'Workout', exact: true })).toHaveAttribute('aria-current', 'page')
  }
})

test('workout contributors use wrapping touch-sized links with a visible keyboard focus at phone and desktop sizes', async ({ page }) => {
  const backup = workoutTestBackup()
  const exercise = backup.library![0]
  backup.data.workouts = [{ id: workoutTestId(3000), day: 'A long saved workout day label that wraps naturally', date: '2026-01-01', exercises: [{ name: exercise.name, exerciseId: exercise.id, skipped: false, sets: [{ weight: '5', reps: '8', done: true }] }] }]
  await openWorkoutHarness(page, backup)
  await page.getByRole('button', { name: 'Activity', exact: true }).click()
  await selectActivityPeriod(page)
  for (const viewport of [{ width: 320, height: 844 }, { width: 360, height: 800 }, { width: 390, height: 500 }, { width: 1440, height: 900 }]) {
    await page.setViewportSize(viewport)
    const contributor = page.locator('.activity-workout-table').getByRole('link')
    await expect(contributor).toHaveCount(1)
    const style = await contributor.evaluate(element => {
      const computed = getComputedStyle(element)
      return { height: element.getBoundingClientRect().height, whiteSpace: computed.whiteSpace, fits: element.scrollWidth <= element.clientWidth }
    })
    expect(style.height).toBeGreaterThanOrEqual(44)
    expect(style.whiteSpace).toMatch(/^(normal|pre-wrap)$/)
    expect(style.fits).toBe(true)
    await contributor.focus()
    await page.keyboard.press('Tab')
    await page.keyboard.press('Shift+Tab')
    await expect(contributor).toBeFocused()
    expect(await contributor.evaluate(element => Number.parseFloat(getComputedStyle(element).outlineWidth))).toBeGreaterThanOrEqual(2)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await contributor.click()
    await expect(page.locator('#workout-review-heading')).toHaveText(backup.data.workouts[0].day)
    await expect(page.locator('.activity-results-table')).toContainText(exercise.name)
    await expect(page.locator('.activity-results-table')).toContainText('5 kg')
    await page.getByRole('button', { name: '← Back to workouts', exact: true }).click()
    await expect(contributor).toBeFocused()
  }
})
