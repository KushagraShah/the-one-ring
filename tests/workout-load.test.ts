import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createWorkoutClient, OnlineWorkoutStore } from '../src/workout/online'
import { parseBackup, type Backup } from '../src/workout/backup'
import { workspaceDocuments, workspaceFromRecords, serializeWorkspace, WORKOUT_HISTORY_FORMAT } from '../src/workout/workspace'
import type { Document, StoredDocument } from '../src/workout/documents'
import { WORKSPACE_LIMIT, utf8Bytes } from '../src/backupLimits'

const owner = '10000000-0000-4000-8000-000000000001'
function fixture(): Backup {
  const exercise = { id: owner, name: 'Press é 漢 😀', equipment: 'Custom', sets: '03 × unknown', classification: { muscle: 'Chest', form: 'Press', equipment: 'Machine' } }
  const days = [{ name: 'Push', subtitle: '', exercises: [exercise] }]
  return { version: 3, data: { completed: [], workouts: [{ id: '20000000-0000-4000-8000-000000000001', day: 'Push', date: '2025-12-31', exercises: [{ name: 'Legacy unresolved', skipped: false, sets: [{ weight: 'bodyweight', reps: 'unknown', done: false }], cardio: { duration: 'raw legacy', speed: '', incline: '', done: false } }] }], session: { day: 'Push', exercises: [exercise], entries: { [exercise.name]: [{ weight: '', reps: '00', done: false }] }, skipped: [], warmups: [] } }, warmupItems: [], days, library: [exercise], routines: { active: 'initial', routines: [{ id: 'initial', name: 'Main', days, completed: [] }] } }
}
function records(documents: Document[]): Record<string, StoredDocument> {
  return Object.fromEntries(documents.map(document => [`${document.kind}/${document.id}`, { ...document, revision: 7, generation: 0, dirty: false }]))
}
async function settled(store: OnlineWorkoutStore) {
  for (let attempts = 0; attempts < 100 && store.getStatus() === 'saving'; attempts++) await new Promise<void>(resolve => setImmediate(resolve))
  assert.notEqual(store.getStatus(), 'saving')
}
async function withRpc(run: (client: SupabaseClient, writes: Record<string, any>[], setRead: (text: string) => void, fail: (value: boolean) => void) => Promise<void>) {
  const original = globalThis.fetch, writes: Record<string, any>[] = []
  let read = JSON.stringify({ revision: 7, documents: workspaceDocuments(fixture()) }), failure = false
  globalThis.fetch = async (input, init) => {
    const path = new URL(String(input)).pathname
    assert.equal(new Headers(init?.headers).get('apikey'), 'sb_publishable_owned_test')
    if (path.endsWith('/tor_online_workout_read')) return new Response(read)
    assert(path.endsWith('/tor_online_workout_write'), path)
    const text = init?.body instanceof Blob ? await init.body.text() : String(init?.body)
    const body = JSON.parse(text); assert.equal(body.p_owner, owner); writes.push(body)
    return failure ? new Response('{"message":"offline"}', { status: 400 }) : Response.json({ status: 'ok', revision: body.p_revision + 1 })
  }
  const client = createWorkoutClient('https://mock.invalid', 'sb_publishable_owned_test')
  try { await run(client, writes, text => { read = text }, value => { failure = value }) }
  finally { await client.auth.stopAutoRefresh(); globalThis.fetch = original }
}

test('public load detaches and JSON-normalizes caller-owned responses, including a replaced configured rpc', async () => {
  await withRpc(async configured => {
    for (const client of [{ rpc: undefined } as unknown as SupabaseClient, configured]) {
      const documents = workspaceDocuments(fixture())
      Object.assign(documents.find(doc => doc.kind === 'workout')!.body!, { unknown: { absent: undefined, infinity: Infinity, negativeZero: -0, sparse: [undefined, NaN], date: new Date('2025-01-01T00:00:00Z'), custom: { toJSON(key: string) { return { key, retained: 'raw' } } } } })
      const expected = workspaceFromRecords(records(documents))
      client.rpc = (async () => ({ data: { revision: 7, documents }, error: null })) as typeof client.rpc
      const loaded = (await new OnlineWorkoutStore(client, owner).load())!
      assert.deepEqual(loaded, expected)
      const before = JSON.stringify(loaded)
      documents.find(doc => doc.kind === 'workout')!.body!.day = 'Changed source'
      documents.find(doc => doc.kind === 'exercise')!.body!.classification = { muscle: 'Changed source' }
      assert.equal(JSON.stringify(loaded), before)
      const source = JSON.stringify(documents)
      loaded.library![0].name = 'Changed result'
      loaded.data.session!.entries['Press é 漢 😀'][0].reps = '99'
      assert.equal(JSON.stringify(documents), source)
    }
  })
})

test('configured loads detach and normalize responses from substituted REST methods and instances', async () => {
  for (const replaceInstance of [false, true]) {
    await withRpc(async client => {
      const documents = workspaceDocuments(fixture())
      const date = new Date('2025-01-01T00:00:00Z')
      const toJSON = (key: string) => ({ key, retained: 'raw' })
      const unknown = { absent: undefined, infinity: Infinity, negativeZero: -0, sparse: [undefined, NaN], date, custom: { toJSON }, nested: [{ raw: 'original' }] }
      const workout = documents.find(doc => doc.kind === 'workout')!
      workout.body!.unknown = unknown
      const expected = workspaceFromRecords(records(documents))
      const outerRpc = client.rpc
      const delegated = client as unknown as { rest: { rpc: SupabaseClient['rpc'] } }
      const originalRest = delegated.rest
      const mockRpc = (async () => ({ data: { revision: 7, documents }, error: null })) as typeof client.rpc
      if (replaceInstance) delegated.rest = { rpc: mockRpc }
      else delegated.rest.rpc = mockRpc
      assert.equal(client.rpc, outerRpc, 'outer SDK method remains unchanged')
      assert.equal(delegated.rest === originalRest, !replaceInstance)

      const loaded = (await new OnlineWorkoutStore(client, owner).load())!
      assert.deepEqual(loaded, expected)
      assert.equal(workout.body!.unknown, unknown)
      assert.deepEqual(unknown, { absent: undefined, infinity: Infinity, negativeZero: -0, sparse: [undefined, NaN], date: new Date('2025-01-01T00:00:00Z'), custom: { toJSON }, nested: [{ raw: 'original' }] }, 'load leaves caller-owned values unchanged')
      assert.equal(unknown.date, date)
      assert.equal(unknown.custom.toJSON, toJSON)
      const normalized = (loaded.data.workouts[0] as any).unknown
      assert.deepEqual(normalized, { infinity: null, negativeZero: 0, sparse: [null, null], date: '2025-01-01T00:00:00.000Z', custom: { key: 'custom', retained: 'raw' }, nested: [{ raw: 'original' }] })
      const sourceObjects = new Set<object>()
      const collect = (value: unknown) => {
        if (!value || typeof value !== 'object' || sourceObjects.has(value)) return
        sourceObjects.add(value)
        for (const child of Object.values(value)) collect(child)
      }
      collect(documents)
      const checked = new Set<object>()
      const assertDetached = (value: unknown) => {
        if (!value || typeof value !== 'object' || checked.has(value)) return
        assert.equal(sourceObjects.has(value), false, 'no returned object or array aliases caller data')
        checked.add(value)
        for (const child of Object.values(value)) assertDetached(child)
      }
      assertDetached(loaded)
      const before = JSON.stringify(loaded)
      unknown.nested[0].raw = 'source mutation'
      documents.find(doc => doc.kind === 'exercise')!.body!.name = 'source exercise mutation'
      assert.equal(JSON.stringify(loaded), before)
      const source = JSON.stringify(documents)
      normalized.nested[0].raw = 'result mutation'
      loaded.library![0].name = 'result exercise mutation'
      loaded.data.session!.entries['Press é 漢 😀'][0].reps = '99'
      assert.equal(JSON.stringify(documents), source)
    })
  }
})

test('owned SDK decoding matches public JSON normalization for unknown fields, raw values, markers and first saves', async () => {
  await withRpc(async (client, writes, setRead) => {
    for (const marker of [WORKOUT_HISTORY_FORMAT, String(WORKOUT_HISTORY_FORMAT)]) {
      const documents = workspaceDocuments(fixture()), settings = documents.find(doc => doc.kind === 'settings')!
      settings.body!.historyFormat = marker
      Object.assign(documents.find(doc => doc.kind === 'workout')!.body!, { unknown: JSON.parse('{"negativeZero":-0,"overflow":1e400,"__proto__":{"retained":true},"nested":[{"raw":"000 / unknown"}]}') })
      // Keep overflow and -0 in the actual SDK response rather than normalizing in this test's serializer.
      let text = JSON.stringify({ revision: 7, documents })
      text = text.replace('"negativeZero":0,"overflow":null', '"negativeZero":-0,"overflow":1e400')
      const expected = workspaceFromRecords(records(JSON.parse(text).documents)), store = new OnlineWorkoutStore(client, owner)
      setRead(text)
      const loaded = (await store.load())!
      assert.deepEqual(loaded, expected)
      const unknown = (loaded.data.workouts[0] as any).unknown
      assert.equal(Object.is(unknown.negativeZero, -0), false)
      assert.equal(unknown.overflow, null)
      assert(Object.hasOwn(unknown, '__proto__'))
      assert.deepEqual(loaded.warmupItems, [])
      assert.equal(serializeWorkspace(loaded), serializeWorkspace(expected))
      const before = writes.length
      store.update(loaded); await settled(store)
      assert.equal(writes.length, before, 'unchanged initial snapshot does not write')
      loaded.warmupItems = ['Confirmed change']
      store.update(loaded); await settled(store)
      assert.equal(store.getStatus(), 'saved')
      assert.deepEqual(writes.at(-1)!.p_documents, JSON.parse(serializeWorkspace({ ...expected, warmupItems: ['Confirmed change'] })))
      assert.equal(writes.at(-1)!.p_revision, 7)
    }
  })
})

test('public and owned SDK loads reject older, future and invalid markers without writing', async () => {
  await withRpc(async (client, writes, setRead) => {
    for (const [marker, message] of [
      [undefined, /incompatible cloud workout format.*older format/i],
      [1, /incompatible cloud workout format.*older format/i],
      ['2', /incompatible cloud workout format.*older format/i],
      [3, /incompatible cloud workout format.*older format/i],
      [WORKOUT_HISTORY_FORMAT + 1, /app update required/i],
      ['unknown', /cloud workout format is invalid/i],
    ] as const) {
      const documents = workspaceDocuments(fixture()), settings = documents.find(doc => doc.kind === 'settings')!
      if (marker === undefined) delete settings.body!.historyFormat
      else settings.body!.historyFormat = marker
      assert.throws(() => workspaceFromRecords(records(documents)), message)
      setRead(JSON.stringify({ revision: 7, documents }))
      await assert.rejects(new OnlineWorkoutStore(client, owner).load(), message)
    }
    assert.equal(writes.length, 0)
  })
})

test('owned SDK loads reject malformed data, duplicates and invalid responses', async () => {
  await withRpc(async (client, _writes, setRead) => {
    for (const corrupt of [
      (docs: Document[]) => { docs.find(doc => doc.kind === 'workout')!.body!.date = 'invalid' },
      (docs: Document[]) => { (docs.find(doc => doc.kind === 'workout')!.body!.exercises as any[])[0].sets[0].reps = 8 },
      (docs: Document[]) => { docs.find(doc => doc.kind === 'exercise')!.body!.classification = { muscle: 42 } },
      (docs: Document[]) => { docs.find(doc => doc.kind === 'settings')!.body!.active = 'missing' },
      (docs: Document[]) => { docs.push(docs[0]) },
      (docs: Document[]) => { docs.find(doc => doc.kind === 'exercise')!.body!.id = 'invalid-uuid' },
    ]) {
      const documents = workspaceDocuments(fixture()); corrupt(documents)
      setRead(JSON.stringify({ revision: 7, documents }))
      await assert.rejects(new OnlineWorkoutStore(client, owner).load())
    }
    for (const text of ['{malformed', '{"revision":-1,"documents":[]}', '{"revision":0,"documents":[{}]}']) {
      setRead(text); await assert.rejects(new OnlineWorkoutStore(client, owner).load())
    }
    setRead('{"revision":0,"documents":[]}')
    assert.equal(await new OnlineWorkoutStore(client, owner).load(), null)
  })
})

test('owned SDK hydration enforces the assembled 50 MB UTF-8 limit including duplicated active days', async () => {
  await withRpc(async (client, _writes, setRead) => {
    const documents = workspaceDocuments(fixture()), routine = documents.find(doc => doc.kind === 'routine')!.body as any
    const base = workspaceFromRecords(records(documents))
    const overhead = utf8Bytes(JSON.stringify(base)), remaining = WORKSPACE_LIMIT - overhead
    // An unknown day field occurs in both backup.days and backup.routines, so its size counts twice.
    const emptyFieldOverhead = utf8Bytes(',"unknown":""') * 2
    const available = remaining - emptyFieldOverhead
    routine.days[0].unknown = '漢'.repeat(Math.floor(available / 6)) + 'x'.repeat(Math.floor((available % 6) / 2))
    const expected = workspaceFromRecords(records(documents))
    assert(utf8Bytes(JSON.stringify(expected)) <= WORKSPACE_LIMIT)
    assert(WORKSPACE_LIMIT - utf8Bytes(JSON.stringify(expected)) < 2)
    setRead(JSON.stringify({ revision: 7, documents }))
    assert.deepEqual(await new OnlineWorkoutStore(client, owner).load(), expected)
    routine.days[0].unknown += '😀'
    assert.throws(() => workspaceFromRecords(records(documents)), /too large/i)
    setRead(JSON.stringify({ revision: 7, documents }))
    await assert.rejects(new OnlineWorkoutStore(client, owner).load(), /too large/i)
  })
})

test('owned hydration keeps immutable pending retries and later queued snapshots', async () => {
  await withRpc(async (client, writes, _setRead, fail) => {
    const store = new OnlineWorkoutStore(client, owner), loaded = (await store.load())!
    loaded.warmupItems = ['First change']; const first = serializeWorkspace(loaded)
    fail(true); store.update(loaded); await settled(store)
    assert.equal(store.getStatus(), 'error')
    loaded.warmupItems.push('Mutation after capture')
    loaded.data.workouts[0].exercises[0].sets[0].reps = '99'
    const queued = fixture(); queued.warmupItems = ['Queued change']; const next = serializeWorkspace(queued)
    store.update(queued); queued.warmupItems.push('Mutation after queue')
    fail(false); store.retry(); await settled(store)
    assert.equal(store.getStatus(), 'saved')
    assert.equal(writes.length, 3)
    assert.deepEqual(writes[1], writes[0])
    assert.equal(JSON.stringify(writes[0].p_documents), first)
    assert.equal(JSON.stringify(writes[2].p_documents), next)
    assert.equal(writes[0].p_revision, 7)
    assert.equal(writes[2].p_revision, 8)
    assert.notEqual(writes[2].p_operation, writes[0].p_operation)
    parseBackup(JSON.stringify(loaded))
  })
})
