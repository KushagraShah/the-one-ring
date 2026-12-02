import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { contentMarkdown, emptyContent, emptyNutrition, emptyRecipes, type RecipeData } from '../../src/recipes/model'

const recipeId = '00000000-0000-4000-8000-000000000001'
const nav = (page: Page) => page.getByRole('navigation', { name: 'Recipe Book', exact: true })

async function account(page: Page, initial: RecipeData) {
  const owner = '10000000-0000-4000-8000-000000000001'
  const state = { data: initial, revision: 1 }
  await page.route('https://mock.invalid/**', async route => {
    const request = route.request(), path = new URL(request.url()).pathname
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
    if (request.method() === 'OPTIONS') { await route.fulfill({ status: 204, headers }); return }
    let body: unknown
    if (path.endsWith('tor_online_recipe_read')) body = { revision: state.revision, data: state.data }
    else if (path.endsWith('tor_online_recipe_write')) {
      const input = request.postDataJSON()
      if (input.p_revision !== state.revision) body = { status: 'conflict' }
      else { state.data = input.p_data; body = { status: 'ok', revision: ++state.revision } }
    } else if (path.endsWith('tor_online_habit_read')) body = { revision: 0, data: null }
    else if (path.endsWith('tor_online_workout_read')) body = { revision: 0, documents: [] }
    else if (path.endsWith('tor_online_workout_write')) body = { revision: 1, status: 'ok' }
    else if (path === '/auth/v1/user') body = { id: owner, email: 'test@example.invalid', aud: 'authenticated', role: 'authenticated', user_metadata: {} }
    else { await route.abort(); return }
    await route.fulfill({ status: 200, headers, contentType: 'application/json', body: JSON.stringify(body) })
  })
  await page.addInitScript(id => {
    const user = { id, email: 'test@example.invalid', aud: 'authenticated', role: 'authenticated', user_metadata: {} }
    localStorage.setItem('sb-mock-auth-token', JSON.stringify({ access_token: 'fake-test-token', refresh_token: 'fake-test-refresh', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user }))
  }, owner)
  await page.goto('/')
  await page.getByRole('button', { name: 'Go to recipes' }).click()
  return state
}

test('guided ideas keep drafts on cancel and stay out of cooking', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Explore the demo' }).click()
  await page.getByRole('button', { name: 'Go to recipes' }).click()
  await page.getByRole('button', { name: '+ Add recipe' }).click()
  await page.getByRole('button', { name: 'Create manually', exact: true }).click()
  await page.getByLabel('Recipe name').fill('Soup idea')
  await page.keyboard.press('Escape')
  await page.getByRole('dialog', { name: 'Please confirm' }).getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByLabel('Recipe name')).toHaveValue('Soup idea')
  await page.getByRole('button', { name: '6 Review' }).click()
  await page.getByRole('button', { name: 'Save as idea' }).click()
  await expect(page.getByRole('button', { name: 'Add to plan' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Close recipe' }).click()
  await nav(page).getByRole('button', { name: 'Cooking' }).click()
  await page.getByRole('button', { name: 'Other ready recipes' }).click()
  await expect(page.getByRole('button', { name: 'Start cooking Soup idea' })).toHaveCount(0)
})

test('stale recipe saves preserve a recoverable draft and reload the winning account copy', async ({ page }) => {
  const content = { ...emptyContent(), title: 'Original soup', steps: ['Cook.'] }
  const recipe = { id: recipeId, content, markdown: contentMarkdown(content) }
  const initial: RecipeData = { ...emptyRecipes(), recipes: [recipe], meta: { [recipeId]: { idea: false, archived: false, rotation: true } } }
  const state = await account(page, initial)
  await page.getByRole('button', { name: /Original soup/ }).click()
  await page.getByRole('button', { name: 'Edit recipe' }).click()
  await page.getByLabel('Recipe name (required)', { exact: true }).fill('Unsaved soup')
  const remoteContent = { ...content, title: 'Saved elsewhere' }
  state.data = { ...initial, recipes: [{ ...recipe, content: remoteContent, markdown: contentMarkdown(remoteContent) }] }
  state.revision++
  await page.getByRole('button', { name: '6 Review', exact: true }).click()
  await page.getByRole('button', { name: 'Save recipe', exact: true }).click()
  const recovery = page.getByRole('dialog', { name: 'Save recovery' })
  await expect(recovery).toBeVisible()
  await expect(recovery.getByRole('button', { name: 'Retry recipe save' })).toHaveCount(0)
  const download = page.waitForEvent('download')
  await recovery.getByRole('button', { name: 'Export unsaved recipes' }).click()
  expect(JSON.parse(readFileSync((await (await download).path())!, 'utf8')).data.recipes[0].content.title).toBe('Unsaved soup')
  expect(state.data.recipes[0].content?.title).toBe('Saved elsewhere')
  await recovery.getByRole('button', { name: 'Discard and reload' }).click()
  await page.getByRole('dialog', { name: 'Please confirm' }).getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(recovery).toBeVisible()
  await recovery.getByRole('button', { name: 'Discard and reload' }).click()
  await page.getByRole('dialog', { name: 'Please confirm' }).getByRole('button', { name: 'Discard and reload', exact: true }).click()
  await page.getByRole('button', { name: 'Go to recipes' }).click()
  await expect(page.getByRole('button', { name: /Saved elsewhere/ })).toBeVisible()
})

test('legacy meal and side snapshots survive edits and backup; active cooking retains its side', async ({ page }) => {
  const content = { ...emptyContent(), title: 'Stored curry', fresh: ['400 g lentils'], steps: ['Cook.'] }
  const recipe = { id: recipeId, content, markdown: contentMarkdown(content) }
  const side = { id: 'side', name: 'Rice', portion: '100 g', shopping: '200 g rice', nutrition: emptyNutrition() }
  const initial: RecipeData = { ...emptyRecipes(), recipes: [recipe], sides: [side], plan: [{ id: 'meal', recipe, side }], cooking: { recipe, side, step: 0 }, meta: { [recipeId]: { idea: false, archived: false, rotation: true } } }
  const state = await account(page, initial)
  await expect(page.getByText('Your earlier meal-prep snapshots', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: /Stored curry/ }).click()
  await page.getByRole('button', { name: 'Remove from plan' }).click()
  await page.getByRole('button', { name: 'Close recipe' }).click()
  await expect.poll(() => state.data.meta[recipeId].rotation).toBe(false)
  expect(state.data.plan).toEqual(initial.plan)
  expect(state.data.sides).toEqual(initial.sides)
  await nav(page).getByRole('button', { name: /Cooking/ }).click()
  await expect(page.getByText('Planned side: Rice')).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: 'Go to recipes' }).click()
  await nav(page).getByRole('button', { name: /Cooking/ }).click()
  await expect(page.getByText('Planned side: Rice')).toBeVisible()
  await page.getByRole('button', { name: 'Settings', exact: true }).last().click()
  await page.getByRole('button', { name: /Backups/ }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export recipes', exact: true }).click()
  expect(JSON.parse(readFileSync((await (await download).path())!, 'utf8')).data).toEqual(state.data)
})

test('demo recipes do not leak into a fresh mocked account', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Explore the demo' }).click()
  await page.getByRole('button', { name: 'Go to recipes' }).click()
  await expect(page.getByRole('button', { name: /Tofu rice bowl/ })).toBeVisible()
  const state = await account(page, emptyRecipes())
  await expect(page.getByText('Your plan is empty.', { exact: false })).toBeVisible()
  await expect(page.getByRole('button', { name: /Tofu rice bowl/ })).toHaveCount(0)
  expect(state.data.recipes).toEqual([])
})
