import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { OnlineWorkoutStore, memoryStorage, seedStorage, workoutFetch } from '../src/workout/online'
import type { Backup } from '../src/workout/backup'
import { workspaceDocuments } from '../src/workout/workspace'
import { prepareUnloadedRestore } from '../src/workout/restore'

const exercise = { id: '10000000-0000-4000-8000-000000000001', name: 'Press', equipment: 'Machine', sets: '' }
const days = [{ name: 'Push', subtitle: '', exercises: [exercise] }]
const backup: Backup = { version: 1, data: { completed: [], workouts: [], session: null }, warmupItems: [], days, library: [exercise], routines: { active: 'initial', routines: [{ id: 'initial', name: 'Main', days, completed: [] }] } }
const wait = () => new Promise(resolve => setTimeout(resolve, 0))

test('memory workspaces are isolated and can be seeded without browser storage', () => {
  const first = memoryStorage(); const second = memoryStorage()
  seedStorage(first, 'a', backup)
  assert.equal(first.length, 5)
  assert.equal(second.length, 0)
  assert.deepEqual(JSON.parse(first.getItem('one-ring-user-a')!), backup.data)
})

test('network failure retains the exact operation for retry and conflict stops saves', async () => {
  const requests: Record<string, unknown>[] = []
  let mode = 'failure'
  const client = { rpc: async (name: string, args: Record<string, unknown>) => {
    if (name === 'tor_online_workout_read') return { data: { revision: 0, documents: [] }, error: null }
    requests.push(args)
    if (mode === 'failure') return { data: null, error: new Error('offline') }
    if (mode === 'conflict') return { data: { status: 'conflict' }, error: null }
    return { data: { status: 'ok', revision: Number(args.p_revision) + 1 }, error: null }
  } } as unknown as SupabaseClient
  const store = new OnlineWorkoutStore(client, 'owner')
  const statuses: string[] = []; store.onStatus = status => statuses.push(status)
  assert.equal(await store.load(), null)
  store.update(backup); await wait()
  assert.equal(statuses.at(-1), 'error')
  mode = 'ok'; store.retry(); await wait()
  assert.equal(statuses.at(-1), 'saved')
  assert.deepEqual(requests[0], requests[1])
  mode = 'conflict'
  store.update({ ...backup, warmupItems: ['Changed'] }); await wait()
  assert.equal(statuses.at(-1), 'conflict')
  store.update({ ...backup, warmupItems: ['Changed again'] }); await wait()
  assert.equal(requests.length, 3)
})

test('workout edits during a pending request are saved after its revision', async () => {
  const requests: Record<string, unknown>[] = []
  let resolveFirst!: (value: unknown) => void
  const client = { rpc: async (name: string, args: Record<string, unknown>) => {
    if (name === 'tor_online_workout_read') return { data: { revision: 0, documents: [] }, error: null }
    requests.push(args)
    if (requests.length === 1) return new Promise(resolve => { resolveFirst = resolve })
    return { data: { status: 'ok', revision: Number(args.p_revision) + 1 }, error: null }
  } } as unknown as SupabaseClient
  const store = new OnlineWorkoutStore(client, 'owner')
  await store.load()
  store.update(backup)
  store.update({ ...backup, warmupItems: ['newer'] })
  assert.equal(requests.length, 1)
  resolveFirst({ data: { status: 'ok', revision: 1 }, error: null })
  await wait()
  assert.equal(requests.length, 2)
  assert.equal(requests[1].p_revision, 1)
  const docs = requests[1].p_documents as { kind: string; body: { warmupItems?: string[] } }[]
  assert.deepEqual(docs.find(doc => doc.kind === 'settings')?.body.warmupItems, ['newer'])
  assert.notEqual(requests[0].p_operation, requests[1].p_operation)
})

test('workout fetch preserves exact JSON bytes, request options and rejection identity across retries', async () => {
  const nativeFetch = globalThis.fetch
  const requests: [RequestInfo | URL, RequestInit | undefined][] = []
  const offline = new Error('offline'), signal = new AbortController().signal
  const headers = { 'content-type': 'application/json', authorization: 'Bearer fake-test-token', apikey: 'sb_publishable_test' }
  const body = JSON.stringify({ p_owner: 'owner', p_revision: 7, p_operation: 'stable-operation', p_documents: [{ kind: 'settings', body: { historyFormat: 3, warmupItems: ['é 漢 😀 \ud800', 'line\nbreak'] } }] })
  const init: RequestInit = { method: 'POST', headers, body, signal, credentials: 'omit', cache: 'no-store' }
  const input = new URL('https://project.example.invalid/rest/v1/rpc/tor_online_workout_write')
  globalThis.fetch = async (input, init) => { requests.push([input, init]); throw offline }
  try {
    await assert.rejects(workoutFetch(input, init), error => error === offline)
    assert.equal(requests.length, 1, 'the fetch adapter adds no retry')
    await assert.rejects(workoutFetch(input, init), error => error === offline)
    for (const [actualInput, actual] of requests) {
      assert.equal(actualInput, input)
      assert.equal(actual!.headers, headers)
      assert.equal(actual!.signal, signal)
      assert.equal(actual!.credentials, init.credentials)
      assert.equal(actual!.cache, init.cache)
      assert.equal(actual!.method, init.method)
      assert(actual!.body instanceof Blob)
      assert.equal(await actual!.body.text(), body)
      assert.deepEqual(new Uint8Array(await actual!.body.arrayBuffer()), new TextEncoder().encode(body))
    }
    assert.equal(init.body, body, 'the SDK request options are not mutated')
  } finally { globalThis.fetch = nativeFetch }
})

test('workout fetch passes other endpoints and non-string bodies through unchanged', async () => {
  const nativeFetch = globalThis.fetch
  const response = new Response('{malformed', { status: 409, statusText: 'Conflict', headers: { 'x-test-response': 'retained' } })
  let actual: [RequestInfo | URL, RequestInit | undefined] | undefined
  globalThis.fetch = async (input, init) => { actual = [input, init]; return response }
  try {
    for (const [input, init] of [
      ['https://project.example.invalid/rest/v1/rpc/tor_online_workout_read', { method: 'POST', body: '{}' }],
      ['https://project.example.invalid/rest/v1/rpc/tor_online_habit_write', { method: 'POST', body: '{}' }],
      ['https://project.example.invalid/auth/v1/token', { method: 'POST', body: '{}' }],
      ['/auth/v1/token', { method: 'POST', body: '{}' }],
      ['/rest/v1/rpc/tor_online_workout_write', { method: 'POST', body: '{}' }],
      ['https://[invalid-url', { method: 'POST', body: '{}' }],
      ['https://project.example.invalid/rest/v1/rpc/tor_online_workout_write', { method: 'GET' }],
      ['https://project.example.invalid/rest/v1/rpc/tor_online_workout_write', { method: 'POST', body: new Blob(['{}']) }],
      [new URL('https://project.example.invalid/rest/v1/rpc/tor_online_recipe_write'), { method: 'POST', body: '{}' }],
      [new Request('https://project.example.invalid/rest/v1/rpc/tor_online_workout_write', { method: 'POST', body: '{}' }), undefined],
    ] as [RequestInfo | URL, RequestInit | undefined][]) {
      assert.equal(await workoutFetch(input, init), response)
      assert.equal(actual![0], input)
      assert.equal(actual![1], init)
    }
    assert.equal(response.status, 409)
    assert.equal(response.headers.get('x-test-response'), 'retained')
    assert.equal(await response.text(), '{malformed', 'the adapter does not parse or consume responses')
  } finally { globalThis.fetch = nativeFetch }
})

test('configured Supabase transport retains Auth, Habit, Recipe and workout request and response semantics', async () => {
  const nativeFetch = globalThis.fetch
  const signal = new AbortController().signal
  const key = 'sb_publishable_transport_test', owner = '10000000-0000-4000-8000-000000000001'
  const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }
  const scenarios = [
    { status: 200, body: '{"status":"ok","revision":8}' },
    { status: 200, body: '{"status":"conflict"}' },
    { status: 403, body: '{"code":"42501","message":"owner mismatch","details":"RLS","hint":""}' },
    { status: 200, body: '{malformed' },
    { status: 400, body: '{malformed' },
  ]
  try {
    for (const scenario of scenarios) {
      const outcomes: unknown[] = [], requests: unknown[][] = []
      for (const adapt of [false, true]) {
        const captured: unknown[] = []
        const mockFetch: typeof fetch = async (input, init) => {
          assert.equal(init!.method, 'POST')
          assert.equal(init!.signal, signal)
          const path = new URL(String(input)).pathname
          assert.equal(init!.body instanceof Blob, adapt && path.endsWith('/tor_online_workout_write'))
          const body = init!.body instanceof Blob ? await init!.body.text() : init!.body
          const headers = new Headers(init!.headers)
          assert.equal(headers.get('authorization'), `Bearer ${key}`)
          assert.equal(headers.get('apikey'), key)
          assert.equal(headers.get('content-type'), 'application/json')
          captured.push({ url: String(input), method: init!.method, headers: [...headers], body })
          return new Response(scenario.body, { status: scenario.status, headers: { 'content-type': 'application/json' } })
        }
        globalThis.fetch = mockFetch
        const client = createClient('https://project.example.invalid', key, { ...options, global: { fetch: adapt ? workoutFetch : mockFetch } })
        const results = []
        for (const app of ['workout', 'habit', 'recipe']) {
          results.push(await client.rpc(`tor_online_${app}_read`, { p_owner: owner }).abortSignal(signal))
          results.push(await client.rpc(`tor_online_${app}_write`, { p_owner: owner, p_revision: 7, p_operation: 'stable-operation', [app === 'workout' ? 'p_documents' : 'p_data']: app === 'workout' ? [] : { version: 1 } }).abortSignal(signal))
        }
        requests.push(captured)
        outcomes.push(results)
      }
      assert.deepEqual(outcomes[1], outcomes[0], `SDK parsing retains HTTP ${scenario.status}: ${scenario.body}`)
      assert.deepEqual(requests[1], requests[0], 'owner, operation, revision, auth headers and wire JSON remain identical')
    }

    const authRequests: unknown[] = [], authResults: unknown[] = []
    for (const adapt of [false, true]) {
      const mockFetch: typeof fetch = async (input, init) => {
        const headers = new Headers(init!.headers)
        assert.equal(init!.method, 'GET')
        assert.equal(init!.body, undefined)
        assert.equal(headers.get('authorization'), 'Bearer fake-user-token')
        assert.equal(headers.get('apikey'), key)
        authRequests.push({ url: String(input), headers: [...headers] })
        return new Response(JSON.stringify({ id: owner, aud: 'authenticated', role: 'authenticated', email: 'test@example.invalid', user_metadata: {} }), { headers: { 'content-type': 'application/json' } })
      }
      globalThis.fetch = mockFetch
      const client = createClient('https://project.example.invalid', key, { ...options, global: { fetch: adapt ? workoutFetch : mockFetch } })
      authResults.push(await client.auth.getUser('fake-user-token'))
    }
    assert.deepEqual(authResults[1], authResults[0])
    assert.deepEqual(authRequests[1], authRequests[0])
  } finally { globalThis.fetch = nativeFetch }
})

test('workout fetch forwards Request inputs and preserves an already aborted signal', async () => {
  const input = new Request('https://project.example.invalid/rest/v1/rpc/tor_online_workout_write', { method: 'POST', body: '{"original":true}' })
  const controller = new AbortController(), reason = new Error('cancelled before upload')
  controller.abort(reason)
  await assert.rejects(workoutFetch(input, { method: 'POST', body: '{"override":"é 😀"}', signal: controller.signal }), error => error === reason)
  assert.equal(await input.text(), '{"original":true}', 'fetch options do not consume or replace the input Request body')
})

test('oldest-first recovery history retries the exact canonical request and hydrates without another write', async () => {
  const replacement = prepareUnloadedRestore({ ...backup, version: 3 })
  replacement.data.workouts = [
    { id: '20000000-0000-4000-8000-000000000001', day: 'Push', date: '2026-01-01', exercises: [] },
    { id: '20000000-0000-4000-8000-000000000002', day: 'Push', date: '2026-02-01', exercises: [] },
  ]
  const documents = workspaceDocuments(replacement)
  documents[0].body!.historyFormat = 3
  const requests: Record<string, any>[] = []
  let lost = true
  const client = { rpc: async (name: string, args: Record<string, any>) => {
    if (name.endsWith('_read')) return { data: { revision: 7, documents }, error: null }
    requests.push(structuredClone(args))
    return lost ? { error: new Error('committed but response lost') } : { data: { status: 'ok', revision: 8 }, error: null }
  } } as unknown as SupabaseClient
  const store = new OnlineWorkoutStore(client, 'owner')
  await assert.rejects(store.load(), /older format/)
  assert.equal(store.canReplaceUnloaded(), true)
  assert.throws(() => store.update(replacement), /not loaded/)
  await assert.rejects(store.replaceUnloaded(replacement), /acknowledgement/)
  assert.equal(store.canReplaceUnloaded(), false)
  assert.equal(requests[0].p_revision, 7)
  assert.equal(requests[0].p_owner, 'owner')
  lost = false
  const hydrated = await store.replaceUnloaded(replacement)
  assert.deepEqual(requests[1], requests[0])
  assert.deepEqual(hydrated.data.workouts.map(workout => workout.date), ['2026-02-01', '2026-01-01'])
  assert.deepEqual(replacement.data.workouts.map(workout => workout.date), ['2026-01-01', '2026-02-01'], 'capturing the request does not mutate its source')
  assert.deepEqual(requests[0].p_documents, workspaceDocuments(hydrated), 'the acknowledged request is the hydrated workspace')
  store.update(hydrated); await wait()
  assert.equal(requests.length, 2, 'ACK state matches the hydrated snapshot')
  assert.equal(store.getStatus(), 'saved')
})

test('every settings marker is checked before making an unloaded workspace replaceable', async () => {
  for (const markers of [[3, 5], [undefined, 'bad'], [5, 3], ['bad', undefined], [0], [4]]) {
    const documents = workspaceDocuments(prepareUnloadedRestore({ ...backup, version: 3 }))
    const setting = documents[0]
    const settings = markers.map((marker, index) => ({ ...setting, id: index ? `10000000-0000-4000-8000-00000000000${index}` : setting.id, body: { ...setting.body, historyFormat: marker } }))
    const writes: unknown[] = []
    const client = { rpc: async (name: string, args: unknown) => {
      if (name.endsWith('_read')) return { data: { revision: 7, documents: [...settings, ...documents.slice(1)].map(document => document.kind === 'routine' ? { ...document, body: { ...document.body, days: 'invalid' } } : document) } }
      writes.push(args); return { data: { status: 'ok', revision: 8 } }
    } } as unknown as SupabaseClient
    const store = new OnlineWorkoutStore(client, 'owner')
    await assert.rejects(store.load())
    assert.equal(store.canReplaceUnloaded(), false)
    await assert.rejects(store.replaceUnloaded(prepareUnloadedRestore({ ...backup, version: 3 })))
    assert.equal(writes.length, 0)
  }
})

test('missing older marker is explicitly replaceable, but a conflict stops retries', async () => {
  const replacement = prepareUnloadedRestore({ ...backup, version: 3 })
  const documents = workspaceDocuments(replacement); delete documents[0].body!.historyFormat
  let writes = 0
  const client = { rpc: async (name: string) => {
    if (name.endsWith('_read')) return { data: { revision: 7, documents } }
    writes++; return { data: { status: 'conflict' } }
  } } as unknown as SupabaseClient
  const store = new OnlineWorkoutStore(client, 'owner')
  await assert.rejects(store.load())
  assert.equal(store.canReplaceUnloaded(), true)
  await assert.rejects(store.replaceUnloaded(replacement), /changed online/)
  await assert.rejects(store.replaceUnloaded(replacement), /blocked/)
  store.retry(); await wait()
  assert.equal(writes, 1)
})

test('unloaded preparation requires backup routine days and never borrows default state', () => {
  assert.throws(() => prepareUnloadedRestore({ version: 3, data: backup.data, warmupItems: [] }), /routine days/)
  const prepared = prepareUnloadedRestore({ ...backup, version: 3 })
  assert(prepared.days![0].id)
  assert(prepared.days![0].exercises[0].routineSlotId)
  assert.deepEqual(prepared.days, prepared.routines!.routines[0].days)
})
