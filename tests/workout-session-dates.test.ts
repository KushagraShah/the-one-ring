import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sessionStartDates, sessionFinishDates, parseWorkoutDate } from '../src/workout/workoutDates'
import { parseBackup, type Backup } from '../src/workout/backup'
import { workspaceDocuments, serializeWorkspace, workspaceFromRecords, workspaceFromOwnedRecords, WORKOUT_HISTORY_FORMAT } from '../src/workout/workspace'
import type { Document, StoredDocument } from '../src/workout/documents'
import { applyWorkoutCorrection, createWorkoutCorrection } from '../src/workout/workoutCorrections'

function inTimezone(zone: string, run: () => void) {
  const previous = process.env.TZ
  process.env.TZ = zone
  try { run() } finally { if (previous === undefined) delete process.env.TZ; else process.env.TZ = previous }
}

const startedAt = '2026-11-28T07:30:00.000Z'
const finishedAt = '2026-11-30T18:45:00.000Z'

test('start captures the local day and finish retains it on the same day, across midnight and days later', () => {
  inTimezone('America/Los_Angeles', () => {
    const session = sessionStartDates(new Date(startedAt))
    assert.deepEqual(session, { startedAt, trainingDate: '2026-11-27' })
    for (const finish of ['2026-11-28T07:45:00.000Z', '2026-11-28T08:15:00.000Z', finishedAt]) {
      assert.deepEqual(sessionFinishDates(session, new Date(finish)), { date: '2026-11-27', startedAt, finishedAt: finish })
    }
  })
})

test('captured training date survives timezone changes and DST while legacy starts use the local fallback', () => {
  let session: ReturnType<typeof sessionStartDates>
  inTimezone('America/Los_Angeles', () => { session = sessionStartDates(new Date(startedAt)) })
  inTimezone('Asia/Tokyo', () => {
    assert.equal(sessionFinishDates(session!, new Date(finishedAt)).date, '2026-11-27')
    assert.equal(sessionFinishDates({ startedAt }, new Date(finishedAt)).date, '2026-11-28')
  })
  inTimezone('America/New_York', () => {
    const start = sessionStartDates(new Date('2026-11-01T03:30:00Z'))
    assert.equal(start.trainingDate, '2026-10-31')
    assert.equal(sessionFinishDates(start, new Date('2026-11-01T08:30:00Z')).date, '2026-10-31')
  })
})

test('invalid or missing captured dates fall back to a valid start, then finish; malformed starts are omitted', () => {
  inTimezone('America/Los_Angeles', () => {
    for (const trainingDate of [undefined, '', 'bad', '2026-02-30', '2026-11-27T00:00:00Z']) {
      assert.deepEqual(sessionFinishDates({ trainingDate, startedAt }, new Date(finishedAt)), { date: '2026-11-27', startedAt, finishedAt })
      for (const invalidStart of [undefined, '', 'bad', '2026-02-30T12:00:00Z', '2026-11-27', '2026-01-01T25:00:00Z']) {
        assert.deepEqual(sessionFinishDates({ trainingDate, startedAt: invalidStart }, new Date(finishedAt)), { date: '2026-11-30', finishedAt })
      }
    }
    assert.deepEqual(sessionFinishDates({ trainingDate: '2026-11-27', startedAt: 'bad' }, new Date(finishedAt)), { date: '2026-11-27', finishedAt })
    assert.throws(() => sessionFinishDates({}, new Date('bad')), RangeError)
  })
})

function fixture(): Backup {
  const days = [{ name: 'Upper', subtitle: '', exercises: [] }]
  return { version: 3, warmupItems: [], days, library: [],
    data: { completed: ['Upper'], workouts: [{ id: '72000000-0000-4000-8000-000000000001', day: 'Upper', date: '2026-11-27', startedAt, finishedAt, exercises: [] }],
      session: { startedAt, trainingDate: '2026-11-27', day: 'Upper', exercises: [], entries: {}, skipped: [], warmups: [] } },
    routines: { active: 'initial', routines: [{ id: 'initial', name: 'Main', days, completed: ['Upper'], cycleHistory: [{ id: 'event', type: 'completed', at: finishedAt, day: 'Upper' }] }] } }
}

test('optional training date and finish instant round trip through backup and both workspace decoders without format changes', () => {
  const backup = fixture()
  assert.deepEqual(parseBackup(JSON.stringify(backup)), backup)
  const documents = workspaceDocuments(backup)
  assert.deepEqual(JSON.parse(serializeWorkspace(backup)), documents)
  assert.equal(WORKOUT_HISTORY_FORMAT, 4)
  assert.equal(documents.find(item => item.kind === 'settings')!.body!.historyFormat, 4)
  const records: Record<string, StoredDocument> = Object.fromEntries(documents.map((doc: Document) => [`${doc.kind}/${doc.id}`, { ...doc, revision: 1, generation: 0, dirty: false }]))
  for (const decode of [workspaceFromRecords, workspaceFromOwnedRecords]) {
    const restored = decode(structuredClone(records))
    assert.equal(restored.version, 3)
    assert.deepEqual(restored.data.workouts, backup.data.workouts)
    assert.deepEqual(restored.data.session, backup.data.session)
  }
})

test('new optional date fields validate their precision and real calendar values', () => {
  for (const value of [null, 123, '', 'bad', '2025-02-29', '2026-11-27T12:00:00Z']) {
    const backup = fixture()
    Object.assign(backup.data.session!, { trainingDate: value })
    assert.throws(() => parseBackup(JSON.stringify(backup)), /Invalid backup/)
  }
  for (const value of [null, 123, '', 'bad', '2026-11-27', '2026-02-30T12:00:00Z', '2026-01-01T12:00:00+24:00']) {
    const backup = fixture()
    Object.assign(backup.data.workouts[0], { finishedAt: value })
    assert.throws(() => parseBackup(JSON.stringify(backup)), /Invalid backup/)
  }
})

test('legacy version-3 records without new fields and historical timestamp dates remain accepted', () => {
  const backup = fixture()
  delete backup.data.session!.trainingDate
  delete backup.data.workouts[0].finishedAt
  backup.data.workouts[0].date = startedAt
  backup.data.session!.startedAt = 'malformed legacy start'
  assert.deepEqual(parseBackup(JSON.stringify(backup)), backup)
})

test('date corrections preserve real start, finish, cycle timestamps and workspace progress', () => {
  for (const date of ['2026-11-27', startedAt]) {
    const backup = fixture()
    const before = JSON.stringify(backup.routines)
    const workout = { ...backup.data.workouts[0], date, exercises: [{ id: 'result', name: 'Press', exerciseId: 'press', source: 'cycle' as const, cycleSelectionId: 'cycle', cycleSelectionAt: finishedAt, skipped: false, sets: [{ reps: '8', weight: '20', done: true }] }] }
    const draft = createWorkoutCorrection(workout)
    draft.date = '2026-11-25'
    const corrected = applyWorkoutCorrection(workout, draft)!
    const parsed = parseWorkoutDate(corrected.date)
    assert.equal(parsed.precision === 'invalid' ? '' : parsed.day, '2026-11-25')
    assert.equal(corrected.startedAt, startedAt)
    assert.equal(corrected.finishedAt, finishedAt)
    assert.equal(JSON.stringify(corrected.exercises), JSON.stringify(workout.exercises))
    assert.equal(JSON.stringify(backup.routines), before)
    assert.deepEqual(backup.data.completed, ['Upper'])
  }
})
