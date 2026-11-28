import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { SupabaseClient } from '@supabase/supabase-js'
import { parseBackup, type Backup } from '../src/workout/backup'
import { OnlineWorkoutStore } from '../src/workout/online'
import { serializeWorkspace, workspaceDocuments, workspaceFromRecords, WORKOUT_HISTORY_FORMAT } from '../src/workout/workspace'
import type { Document, StoredDocument } from '../src/workout/documents'

const exerciseId = '10000000-0000-4000-8000-000000000001'
function fixture(): Backup {
  const exercise = { id: exerciseId, name: 'Press "é"', equipment: 'Machine\nA', sets: '3 × 8', note: undefined }
  const days = [{ name: 'Push', subtitle: '', exercises: [exercise] }]
  return { version: 2, data: { completed: [], skippedDays: [],
    workouts: [{ id: '20000000-0000-4000-8000-000000000001', day: 'Push', date: '2025-12-31T12:00:00Z', exercises: [
      { id: '30000000-0000-4000-8000-000000000001', name: exercise.name, exerciseId, skipped: false,
        sets: Array.from({ length: 3 }, () => ({ weight: '20', reps: '8', done: true })) },
    ] }], session: { day: 'Push', exercises: [exercise], entries: { [exercise.name]: [{ weight: '', reps: '', done: false }] }, skipped: [], warmups: [] } },
    warmupItems: ['Warm up'], days, library: [exercise], routines: { active: 'initial', routines: [{ id: 'initial', name: 'Main', days, completed: [] }] } }
}
const settle = () => new Promise<void>(resolve => setImmediate(resolve))

test('serialized projection exactly equals detached public records, including JSON normalization and sessions', () => {
  for (const version of [1, 2] as const) for (const session of [true, false]) {
    const snapshot = fixture()
    snapshot.version = version
    if (!session) snapshot.data.session = null
    parseBackup(JSON.stringify(snapshot))
    const detached = workspaceDocuments(snapshot)
    const serialized = serializeWorkspace(snapshot)
    assert.equal(serialized, JSON.stringify(detached))
    assert.deepEqual(JSON.parse(serialized), detached)
    assert.equal(Object.hasOwn(detached.find(doc => doc.kind === 'exercise')!.body!, 'note'), false)
    const before = JSON.stringify(detached)
    snapshot.library![0].name = 'Mutated library'
    snapshot.warmupItems.push('Mutated settings')
    snapshot.data.workouts[0].exercises[0].sets[0].reps = '99'
    if (snapshot.data.session) snapshot.data.session.entries['Press "é"'][0].reps = '37'
    assert.equal(JSON.stringify(detached), before, 'public records remain deeply detached')
    assert.equal(serialized, before, 'serialized snapshot is immutable')
    detached.find(doc => doc.kind === 'settings')!.body!.warmupItems = []
    assert.equal(snapshot.warmupItems.length, 2, 'mutating returned records cannot mutate the input')
  }
})

test('both projection APIs retain UUID, missing-section and duplicate-ID failures', () => {
  const invalid: Backup[] = []
  const missing = fixture(); delete missing.library; invalid.push(missing)
  const noRoutines = fixture(); delete noRoutines.routines; invalid.push(noRoutines)
  const badExercise = fixture(); badExercise.library![0].id = 'not-a-uuid'; invalid.push(badExercise)
  const badWorkout = fixture(); delete badWorkout.data.workouts[0].id; invalid.push(badWorkout)
  const badRoutine = fixture(); badRoutine.routines!.routines[0].id = 'bad'; invalid.push(badRoutine)
  const duplicate = fixture(); duplicate.data.workouts.push(duplicate.data.workouts[0]); invalid.push(duplicate)
  for (const snapshot of invalid) {
    let expected: unknown
    try { workspaceDocuments(snapshot) } catch (error) { expected = error }
    assert(expected instanceof Error)
    assert.throws(() => serializeWorkspace(snapshot), { message: expected.message })
  }
})

test('serialization preserves normalization of JSON edge values and body-level toJSON keys', () => {
  const snapshot = fixture()
  Object.assign(snapshot.library![0], { absent: undefined, nonfinite: NaN, negativeZero: -0, array: [undefined, Infinity], at: new Date('2025-01-01T00:00:00Z') })
  assert.equal(serializeWorkspace(snapshot), JSON.stringify(workspaceDocuments(snapshot)))
  Object.assign(snapshot.library![0], { toJSON(key: string) { return { id: exerciseId, name: 'Custom body', key } } })
  assert.equal(serializeWorkspace(snapshot), JSON.stringify(workspaceDocuments(snapshot)))
})

test('history format stays in the wire output and future-format loads still reject', async () => {
  const documents = JSON.parse(serializeWorkspace(fixture())) as Document[]
  const settings = documents.find(doc => doc.kind === 'settings')!
  assert.equal(settings.body!.historyFormat, WORKOUT_HISTORY_FORMAT)
  settings.body!.historyFormat = WORKOUT_HISTORY_FORMAT + 1
  const records: Record<string, StoredDocument> = Object.fromEntries(documents.map(doc => [`${doc.kind}/${doc.id}`, { ...doc, revision: 7, generation: 0, dirty: false }]))
  assert.throws(() => workspaceFromRecords(records), /App update required/)
  const client = { rpc: async () => ({ data: { revision: 7, documents }, error: null }) } as unknown as SupabaseClient
  await assert.rejects(new OnlineWorkoutStore(client, 'owner').load(), /App update required/)
})

test('load/update equality skips redundant writes and pending retries retain captured bodies and revisions after mutation', async () => {
  const initial = fixture(), requests: Record<string, unknown>[] = []
  let resolveFirst!: (value: unknown) => void
  const client = { rpc: async (name: string, args: Record<string, unknown>) => {
    if (name === 'tor_online_workout_read') return { data: { revision: 7, documents: workspaceDocuments(initial) }, error: null }
    requests.push(args)
    if (requests.length === 1) return new Promise(resolve => { resolveFirst = resolve })
    return { data: { status: 'ok', revision: Number(args.p_revision) + 1 }, error: null }
  } } as unknown as SupabaseClient
  const store = new OnlineWorkoutStore(client, 'owner')
  const loaded = (await store.load())!
  store.update(loaded)
  await settle()
  assert.equal(requests.length, 0, 'unchanged loaded workspace does not write')
  loaded.warmupItems = ['First update']
  const first = serializeWorkspace(loaded)
  store.update(loaded)
  assert.equal(requests.length, 1, 'snapshot is captured synchronously')
  loaded.warmupItems.push('Mutation after update')
  loaded.data.workouts[0].exercises[0].sets[0].reps = '99'
  const queued = fixture(); queued.warmupItems = ['Queued update']
  const queuedText = serializeWorkspace(queued)
  store.update(queued)
  queued.warmupItems.push('Mutation while queued')
  queued.library![0].name = 'Mutation while queued'
  assert.equal(JSON.stringify(requests[0].p_documents), first)
  resolveFirst({ data: null, error: new Error('uncertain response') })
  await settle()
  assert.equal(store.getStatus(), 'error')
  store.retry()
  await settle()
  assert.equal(store.getStatus(), 'saved')
  assert.equal(requests.length, 3)
  assert.deepEqual(requests[1], requests[0], 'retry keeps owner, revision, operation and exact body')
  assert.strictEqual(requests[1].p_documents, requests[0].p_documents, 'pending body is retained across retry')
  assert.equal(requests[1].p_revision, 7)
  assert.equal(requests[2].p_revision, 8)
  assert.notEqual(requests[2].p_operation, requests[0].p_operation)
  assert.equal(JSON.stringify(requests[2].p_documents), queuedText, 'queued update uses its captured snapshot')
})
