import { test } from 'node:test'
import assert from 'node:assert/strict'
import { finishOutcome } from '../src/workout/finishOutcome'
import type { Session } from '../src/workout/WorkoutSession'

const press = { id: 'a', name: 'Press', equipment: '', sets: '', rotationGroupId: 'c', cycleSelectionId: 'c' }
const day = { name: 'Push', subtitle: '', exercises: [press] }
const rotation = { id: 'c', name: 'Press cycle', primaryDay: 'Push', complementDay: '', options: ['a', 'b'], remainingIds: ['a', 'b'] }
const session: Session = { day: 'Push', exercises: [press], entries: { Press: [{ weight: '', reps: '8', done: true }, { weight: '0', reps: '7', done: true }] }, skipped: [], warmups: [] }

test('preview and receipt describe the same committed rollover and cycle progression', () => {
  const outcome = finishOutcome(session, [day], [], [], [rotation])
  assert.equal(outcome.dayEvent, 'completed')
  assert.equal(outcome.rollover, true)
  assert.deepEqual(outcome.nextCompleted, [])
  assert.deepEqual(outcome.nextRotations[0].remainingIds, ['b'])
  assert.match(outcome.summary, /will roll over/)
  assert.match(outcome.summary, /will advance: Press cycle/)
  assert.match(outcome.receipt, /rolled over/)
  assert.match(outcome.receipt, /advanced: Press cycle/)
})

test('skipped and empty workouts describe their actual distinct outcomes', () => {
  const skipped = finishOutcome({ ...session, skipped: ['Press'] }, [day], [], [], [rotation])
  assert.equal(skipped.dayEvent, 'skipped')
  assert.deepEqual(skipped.nextRotations, [rotation])
  assert.match(skipped.summary, /marked skipped/)
  const empty = finishOutcome({ ...session, day: 'Free workout', exercises: [], entries: {} }, [day], ['Push'], ['Push'], [rotation])
  assert.equal(empty.dayEvent, null)
  assert.equal(empty.rollover, false)
  assert.deepEqual(empty.nextSkipped, ['Push'])
  assert.match(empty.receipt, /empty workout record was retained/)
})

test('a free workout never matches a routine day by its display name', () => {
  const freeDay = { ...day, id: 'routine-day', name: 'Free workout' }
  const free = { ...session, day: 'Free workout', routineId: undefined, dayId: undefined, plan: [] }
  const outcome = finishOutcome(free, [freeDay], [], [], [rotation])
  assert.equal(outcome.dayEvent, null)
  assert.equal(outcome.rollover, false)
  assert.deepEqual(outcome.nextCompleted, [])
  assert.deepEqual(outcome.nextRotations, [rotation])
  const actualRoutine = finishOutcome({ ...free, dayId: 'routine-day', routineId: 'routine' }, [freeDay], [], [], [rotation])
  assert.equal(actualRoutine.dayEvent, 'completed')
})

test('finish identifies unconfirmed edits without treating them as recorded work', () => {
  const draft = { ...press, id: 'b', name: 'Row', rotationGroupId: undefined }
  const skipped = { ...press, id: 'c', name: 'Fly', rotationGroupId: undefined }
  const current: Session = { ...session, exercises: [press, draft, skipped], entries: { ...session.entries, Row: [{ weight: '20', reps: '4', done: false }] }, skipped: ['Fly'] }
  const outcome = finishOutcome(current, [day], [], [], [rotation], ['Press', 'Row'])
  assert.match(outcome.summary, /1 recorded: Press/)
  assert.match(outcome.summary, /1 skipped: Fly/)
  assert.match(outcome.summary, /1 unfinished: Row/)
  assert.match(outcome.summary, /Unconfirmed edits will be discarded: Press, Row/)
  assert.match(outcome.receipt, /Unconfirmed edits were discarded: Press, Row/)
  assert.deepEqual(outcome.completedNames, ['Press'])
})
