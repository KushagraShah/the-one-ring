import { expect, test, type Page } from '@playwright/test'
import { workspaceDocuments } from '../../src/workout/workspace'
import { emptyHabits } from '../../src/habits/model'
import { demoHabitData } from '../../src/habits/demo'
import { emptyRecipes } from '../../src/recipes/model'
import { workoutTestBackup, workoutTestOwner } from './workout-test-backend'

const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
const fullBackup = () => {
  const workouts = workoutTestBackup()
  for (const day of workouts.days!) { delete day.id; for (const exercise of day.exercises) delete exercise.routineSlotId }
  return { scope: 'full', format: 2, workouts: { ...workouts, warmupItems: ['Restored warmup'] }, habits: demoHabitData(new Date('2026-11-01T12:00:00Z')), recipes: { ...emptyRecipes(), recipes: [{ id: workoutTestOwner, markdown: '# Restored recipe' }] } }
}
const file = (value = fullBackup()) => ({ name: 'full.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(value)) })

async function backend(page: Page, mode: 'ok' | 'lost' | 'conflict' = 'ok', markers: unknown[] = [3]) {
  let documents = workspaceDocuments(workoutTestBackup()), revision = 7
  documents[0].body!.historyFormat = markers[0]
  for (let index = 1; index < markers.length; index++) documents.push({ ...documents[0], id: `73000000-0000-4000-8000-${String(index).padStart(12, '0')}`, body: { ...documents[0].body, historyFormat: markers[index] } })
  const attempts: Record<string, any>[] = [], otherWrites: string[] = []
  let release!: () => void
  const acknowledgement = new Promise<void>(resolve => { release = resolve })
  const operations = new Map<string, number>()
  await page.route('https://mock.invalid/**', async route => {
    const request = route.request(), path = new URL(request.url()).pathname
    if (request.method() === 'OPTIONS') { await route.fulfill({ status: 204, headers: cors }); return }
    let body: unknown
    if (path.endsWith('/tor_online_workout_read')) body = { revision, documents }
    else if (path.endsWith('/tor_online_workout_write')) {
      const input = request.postDataJSON(); attempts.push(input)
      if (mode === 'conflict') body = { status: 'conflict' }
      else if (operations.has(input.p_operation)) body = { status: 'ok', revision: operations.get(input.p_operation) }
      else {
        expect(input.p_revision).toBe(revision)
        documents = input.p_documents; revision++; operations.set(input.p_operation, revision)
        await acknowledgement
        if (mode === 'lost') { await route.abort('failed'); return }
        body = { status: 'ok', revision }
      }
    } else if (path.endsWith('/tor_online_habit_read')) body = { revision: 1, data: emptyHabits() }
    else if (path.endsWith('/tor_online_recipe_read')) body = { revision: 1, data: { ...emptyRecipes(), shopping: { items: [] } } }
    else if (/tor_online_(habit|recipe)_write$/.test(path)) { otherWrites.push(path); body = { status: 'ok', revision: request.postDataJSON().p_revision + 1 } }
    else if (path === '/auth/v1/user') body = { id: workoutTestOwner, email: 'restore@example.invalid', aud: 'authenticated', role: 'authenticated', user_metadata: {} }
    else if (path === '/auth/v1/logout') { await route.fulfill({ status: 204, headers: cors }); return }
    else throw new Error(`Unexpected mock endpoint ${path}`)
    await route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(body) })
  })
  await page.addInitScript(owner => {
    const user = { id: owner, email: 'restore@example.invalid', aud: 'authenticated', role: 'authenticated', user_metadata: {} }
    if (!localStorage.getItem('sb-mock-auth-token')) localStorage.setItem('sb-mock-auth-token', JSON.stringify({ access_token: 'synthetic-token', refresh_token: 'synthetic-refresh', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user }))
  }, workoutTestOwner)
  return { attempts, otherWrites, release, revision: () => revision }
}

async function openBackups(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Settings', exact: true }).last().click()
  await page.getByRole('button', { name: /Backups/ }).click()
  await expect(page.getByRole('heading', { name: 'Could not load workouts' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Habit backup', exact: true })).toBeVisible()
}
const restore = (page: Page, value = fullBackup()) => page.getByLabel('Restore full backup', { exact: true }).setInputFiles(file(value))
const confirm = (page: Page) => page.getByRole('dialog', { name: 'Please confirm' }).getByRole('button', { name: 'Restore full backup', exact: true }).click()

test('full backup validates every section, confirms overwrite and waits for workout ACK before other writes', async ({ page }) => {
  const server = await backend(page)
  await openBackups(page)
  const invalid = fullBackup(); (invalid.recipes as any).version = 99
  await restore(page, invalid)
  await expect(page.getByRole('dialog', { name: 'Notice' })).toContainText('No app data was changed')
  await page.getByRole('button', { name: 'OK', exact: true }).click()
  expect(server.attempts).toHaveLength(0); expect(server.otherWrites).toHaveLength(0)
  await restore(page)
  await page.getByRole('button', { name: 'Keep current data', exact: true }).click()
  expect(server.attempts).toHaveLength(0)
  const oldestFirst = fullBackup()
  oldestFirst.workouts.data.workouts = [
    { id: '74000000-0000-4000-8000-000000000001', day: 'Upper', date: '2026-01-01', exercises: [] },
    { id: '74000000-0000-4000-8000-000000000002', day: 'Upper', date: '2026-02-01', exercises: [] },
  ]
  await restore(page, oldestFirst); await confirm(page)
  await expect(page.getByRole('dialog', { name: 'Restoring backup…' })).toBeVisible()
  await expect.poll(() => server.attempts.length).toBe(1)
  expect(server.attempts[0].p_owner).toBe(workoutTestOwner)
  expect(server.attempts[0].p_revision).toBe(7)
  expect(server.attempts[0].p_documents.filter((document: any) => document.kind === 'workout').map((document: any) => document.body.date)).toEqual(['2026-02-01', '2026-01-01'])
  expect(server.otherWrites).toHaveLength(0)
  server.release()
  await expect(page.getByRole('dialog', { name: 'Notice' })).toContainText('Workout restore acknowledged')
  await expect.poll(() => server.otherWrites.length).toBe(2)
  expect(server.revision()).toBe(8)
  expect(server.attempts).toHaveLength(1)
  await page.reload()
  await page.locator('.app-strip:visible').getByRole('button', { name: 'Workouts', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Workout.', exact: true })).toBeVisible()
  expect(server.attempts).toHaveLength(1)
})

test('full restore retains the staged operation and remaining sections after a lost response', async ({ page }) => {
  const server = await backend(page, 'lost')
  await openBackups(page); await restore(page); await confirm(page)
  await expect.poll(() => server.attempts.length).toBe(1)
  server.release()
  await expect(page.getByRole('dialog', { name: 'Restore needs attention' })).toContainText('other apps have not been changed')
  expect(server.otherWrites).toHaveLength(0)
  await page.getByRole('button', { name: 'Retry restore', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Notice' })).toContainText('Workout restore acknowledged')
  await expect.poll(() => server.otherWrites.length).toBe(2)
  expect(server.attempts[1]).toEqual(server.attempts[0])
  expect(server.revision()).toBe(8)
  expect(server.attempts).toHaveLength(2)
})

test('full restore conflict stops without changing habits or recipes', async ({ page }) => {
  const server = await backend(page, 'conflict')
  await openBackups(page); await restore(page); await confirm(page)
  await expect(page.getByRole('dialog', { name: 'Restore needs attention' })).toContainText('changed online')
  await expect(page.getByRole('button', { name: 'Retry restore', exact: true })).toHaveCount(0)
  expect(server.attempts).toHaveLength(1); expect(server.otherWrites).toHaveLength(0)
})

test('existing paired restore overwrites an older workout workspace and leaves recipes unchanged', async ({ page }) => {
  const server = await backend(page)
  await openBackups(page)
  const value = fullBackup()
  await page.getByLabel('Restore workout and habit backup', { exact: true }).setInputFiles(file({ ...value, format: 1 }))
  await page.getByRole('dialog', { name: 'Please confirm' }).getByRole('button', { name: 'Restore workout and habit backup', exact: true }).click()
  await expect.poll(() => server.attempts.length).toBe(1)
  expect(server.otherWrites).toHaveLength(0)
  server.release()
  await expect(page.getByRole('dialog', { name: 'Notice' })).toContainText('Workout restore acknowledged')
  await expect.poll(() => server.otherWrites.length).toBe(1)
  expect(server.otherWrites[0]).toContain('habit_write')
})

for (const marker of [5, 'invalid']) test(`full restore blocks older workspace mixed with ${marker} format`, async ({ page }) => {
  const server = await backend(page, 'ok', [3, marker])
  await openBackups(page); await restore(page)
  await expect(page.getByRole('dialog', { name: 'Notice' })).toContainText('All three apps must be loaded and saved')
  expect(server.attempts).toHaveLength(0); expect(server.otherWrites).toHaveLength(0)
})

test('full restore rejects a stale load attempt after confirmation opens', async ({ page }) => {
  const server = await backend(page)
  await openBackups(page); await restore(page)
  await expect(page.getByRole('dialog', { name: 'Please confirm' })).toBeVisible()
  // Model a load-attempt change while the asynchronous confirmation is open.
  await page.locator('.auth-card button').evaluate((button: HTMLButtonElement) => button.click())
  await confirm(page)
  await expect(page.getByRole('dialog', { name: 'Notice' })).toContainText('changed while confirming')
  expect(server.attempts).toHaveLength(0); expect(server.otherWrites).toHaveLength(0)
})

test('full restore cannot write the previous owner after sign-out during file reading', async ({ page }) => {
  const server = await backend(page)
  await page.addInitScript(() => {
    const read = File.prototype.text
    File.prototype.text = function () { return new Promise<string>(resolve => { (window as any).resumeRestoreRead = () => { void read.call(this).then(resolve) } }) }
  })
  await openBackups(page); await restore(page)
  await page.getByRole('button', { name: '← Settings' }).click()
  await page.getByRole('button', { name: 'Sign out', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Welcome back.' })).toBeVisible()
  await page.evaluate(() => (window as any).resumeRestoreRead())
  await expect(page.getByRole('dialog', { name: 'Notice' })).toContainText('changed while reading')
  expect(server.attempts).toHaveLength(0); expect(server.otherWrites).toHaveLength(0)
})

test('full restore rechecks actual healthy-app drafts after file reading', async ({ page }) => {
  const server = await backend(page)
  await page.addInitScript(() => {
    const read = File.prototype.text
    File.prototype.text = function () { return new Promise<string>(resolve => { (window as any).resumeRestoreRead = () => { void read.call(this).then(resolve) } }) }
  })
  await openBackups(page); await restore(page)
  await page.locator('.app-strip:visible').getByRole('button', { name: 'Recipes', exact: true }).click()
  await page.getByRole('button', { name: /Shopping/ }).click()
  await page.getByLabel('Add an item').fill('Keep this healthy-app draft')
  await page.evaluate(() => (window as any).resumeRestoreRead())
  await expect(page.getByRole('dialog', { name: 'Notice' })).toContainText('changed while reading')
  await page.getByRole('button', { name: 'OK', exact: true }).click()
  await expect(page.getByLabel('Add an item')).toHaveValue('Keep this healthy-app draft')
  expect(server.attempts).toHaveLength(0); expect(server.otherWrites).toHaveLength(0)
})
