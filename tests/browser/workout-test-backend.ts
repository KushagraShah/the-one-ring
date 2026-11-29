import { expect, type Page } from '@playwright/test'
import type { Backup } from '../../src/workout/backup'
import type { Exercise } from '../../src/workout/ExerciseLibrary'
import type { Session, Workout } from '../../src/workout/WorkoutSession'
import { workspaceDocuments } from '../../src/workout/workspace'

// Deliberately synthetic account and UUIDs; no account or exported user data.
export const workoutTestOwner = '71000000-0000-4000-8000-000000000001'
export const workoutTestId = (number: number) => `72000000-0000-4000-8000-${String(number).padStart(12, '0')}`
export const workoutTestExercises: Exercise[] = ['A', 'B', 'C', 'D'].map((variant, index) => ({
  id: workoutTestId(index + 1), name: `Harness press ${variant}`, equipment: `Machine ${variant}`,
  sets: '3', kind: 'strength', note: `Seat ${index + 1}`,
}))

export function workoutTestBackup(): Backup {
  const [a, b, c, d] = structuredClone(workoutTestExercises)
  const days = [
    { id: workoutTestId(11), name: 'Upper', subtitle: '', exercises: [{ ...a, routineSlotId: workoutTestId(21), alternatives: [b.name, c.name] }, { ...d, routineSlotId: workoutTestId(22) }] },
    { id: workoutTestId(12), name: 'Lower', subtitle: '', exercises: [{ ...d, routineSlotId: workoutTestId(23) }] },
  ]
  const routine = {
    id: workoutTestId(31), name: 'Synthetic routine', days, completed: [], skippedDays: [], cycleHistory: [],
    rotations: [{ id: workoutTestId(41), name: 'Legacy press cycle', primaryDay: 'Upper', complementDay: '', options: [a.id!, b.id!, c.id!], lastPrimaryId: a.id! }],
  }
  return { version: 3, data: { completed: [], skippedDays: [], workouts: [], session: null }, warmupItems: [], days, library: [a, b, c, d], routines: { active: routine.id, routines: [routine] } }
}

/** Whole-workspace mock matching the online store's revision and retry protocol. */
export async function mockWorkoutBackend(page: Page, backup: Backup) {
  let documents = structuredClone(workspaceDocuments(backup))
  let revision = 1
  const operations = new Map<string, number>()
  const writes: typeof documents[] = []
  const attempts: { operation: string; revision: number; documents: typeof documents }[] = []
  let lostFinish: { workoutId: string; committed: boolean; response: Promise<void> } | undefined
  const cors = { 'access-control-allow-origin': '*' }
  await page.route('https://mock.invalid/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: { ...cors, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } })
      return
    }
    let body: unknown
    if (path === '/auth/v1/user') body = { id: workoutTestOwner, email: 'workout-harness@example.invalid', aud: 'authenticated', role: 'authenticated', user_metadata: {} }
    else if (path === '/rest/v1/rpc/tor_online_habit_read' || path === '/rest/v1/rpc/tor_online_recipe_read') body = { revision: 0, data: null }
    else if (path === '/rest/v1/rpc/tor_online_workout_read') body = { revision, documents }
    else if (path === '/rest/v1/rpc/tor_online_workout_write') {
      const input = request.postDataJSON()
      expect(input.p_owner).toBe(workoutTestOwner)
      attempts.push({ operation: input.p_operation, revision: input.p_revision, documents: structuredClone(input.p_documents) })
      if (operations.has(input.p_operation)) body = { status: 'ok', revision: operations.get(input.p_operation) }
      else if (input.p_revision !== revision) body = { status: 'conflict' }
      else {
        documents = structuredClone(input.p_documents)
        revision++
        operations.set(input.p_operation, revision)
        writes.push(structuredClone(documents))
        body = { status: 'ok', revision }
        const loss = lostFinish
        if (loss && documents.some(item => item.kind === 'workout' && item.id === loss.workoutId) && !documents.some(item => item.kind === 'session')) {
          lostFinish = undefined
          loss.committed = true
          // Commit once, but leave acknowledgement under test control before losing it.
          await loss.response
          await route.abort('failed')
          return
        }
      }
    } else {
      await route.abort()
      throw new Error(`Unexpected synthetic workout API request: ${request.method()} ${path}`)
    }
    await route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(body) })
  })
  await page.addInitScript(owner => {
    const user = { id: owner, email: 'workout-harness@example.invalid', aud: 'authenticated', role: 'authenticated', user_metadata: {} }
    localStorage.setItem('sb-mock-auth-token', JSON.stringify({ access_token: 'synthetic-token', refresh_token: 'synthetic-refresh', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user }))
  }, workoutTestOwner)
  return {
    records: () => structuredClone(documents),
    writes: () => structuredClone(writes),
    attempts: () => structuredClone(attempts),
    loseFinishResponse: (workoutId: string) => {
      expect(lostFinish).toBeUndefined()
      let dropResponse!: () => void
      const loss = { workoutId, committed: false, response: new Promise<void>(resolve => { dropResponse = resolve }) }
      lostFinish = loss
      return { committed: () => loss.committed, dropResponse }
    },
    routine: () => structuredClone(documents.find(item => item.kind === 'routine')!.body) as unknown as NonNullable<Backup['routines']>['routines'][number],
    routines: () => documents.filter(item => item.kind === 'routine').map(item => structuredClone(item.body) as unknown as NonNullable<Backup['routines']>['routines'][number]),
    exercises: () => documents.filter(item => item.kind === 'exercise').map(item => structuredClone(item.body) as unknown as Exercise),
    workouts: () => documents.filter(item => item.kind === 'workout').map(item => structuredClone(item.body) as unknown as Workout),
    session: () => structuredClone(documents.find(item => item.kind === 'session')?.body?.session ?? null) as Session | null,
  }
}

export async function openWorkoutHarness(page: Page, backup = workoutTestBackup()) {
  const backend = await mockWorkoutBackend(page, backup)
  await page.goto('/')
  await page.locator('.app-strip:visible').getByRole('button', { name: 'Workouts', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Workout.', exact: true })).toBeVisible()
  return backend
}

export async function selectActivityPeriod(page: Page, period = 'All time') {
  await page.getByRole('button', { name: 'Activity period', exact: true }).click()
  await page.getByRole('dialog', { name: 'Activity period', exact: true }).getByRole('button', { name: period, exact: true }).click()
}

export async function customizeSets(page: Page) {
  const toggle = page.getByRole('button', { name: 'Customize sets', exact: true })
  if (await toggle.getAttribute('aria-expanded') === 'false') {
    await toggle.click()
    // The disclosure focuses its first field on the next animation frame.
    // Wait for that focus before an edit can select and type into another field.
    await expect(page.locator('.result-custom-sets:visible').locator('input, [data-result-field="sets"]').first()).toBeFocused()
  }
}

export async function openFinish(page: Page) {
  await page.getByRole('button', { name: 'End workout', exact: true }).click()
  await page.getByRole('menuitem', { name: /^Finish( early)?$/ }).click()
}
