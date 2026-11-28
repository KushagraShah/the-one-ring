import { test } from 'node:test'
import assert from 'node:assert/strict'
import { compareReps, createHistorySelectors } from '../src/workout/historySelectors'
import { isAsOf, parseWorkoutDate } from '../src/workout/workoutDates'
import { legacyResultEligible } from '../src/workout/resultRules'
import type { Workout, WorkoutExercise } from '../src/workout/WorkoutSession'

const result = (overrides: Partial<WorkoutExercise> = {}): WorkoutExercise => ({
  name: 'Press', exerciseId: 'press', skipped: false,
  sets: [{ weight: '20', reps: '10', done: true }, { weight: '20', reps: '8', done: true }],
  ...overrides,
})
const workout = (date: string, exercises = [result()]): Workout => ({ day: 'Day', date, exercises })
// Stand-in for T05's legacy eligibility, not authoring validation.
const eligible = (item: WorkoutExercise) => item.sets.length > 0 || Boolean(item.cardio?.done)

test('date-only precision, local days and explicit cutoff survive midnight and DST', () => {
  const cutoff = new Date(2026, 2, 8, 0, 0, 0)
  const today = parseWorkoutDate('2026-03-08')
  assert.equal(today.precision, 'day')
  assert.equal(isAsOf(today, cutoff), true)
  assert.equal(isAsOf(parseWorkoutDate('2026-03-09'), cutoff), false)
  assert.equal(isAsOf(parseWorkoutDate(new Date(cutoff.getTime() + 1).toISOString()), cutoff), false)
  assert.equal(parseWorkoutDate('2026-02-30').precision, 'invalid')
  assert.throws(() => isAsOf(today, new Date(NaN)), RangeError)
})

test('raw history orders actual offsets with stable ties and keeps future and invalid data', () => {
  const selectors = createHistorySelectors()
  const a = workout('2026-01-02T01:00:00+03:00')
  const b = workout('2026-01-01T23:00:00Z')
  const same = workout('2026-01-02T00:00:00+01:00')
  const future = workout('2027-01-01')
  const invalid = workout('bad')
  const raw = selectors.raw([a, b, same, future, invalid])
  assert.deepEqual(raw.map(item => item.workout), [future, b, same, a, invalid])
  assert.deepEqual(selectors.derived([a, b, same, future, invalid], new Date('2026-06-01T00:00:00Z'), eligible).map(item => item.workout), [b, same, a])
  const corrected = { ...future, date: '2026-01-01' }
  assert.equal(selectors.derived([corrected], new Date('2026-06-01T00:00:00Z'), eligible).length, 1)
})

test('exact IDs, legacy provenance, skipped rows and occurrence targets stay distinct', () => {
  const selectors = createHistorySelectors()
  const first = result(), second = result(), legacy = result({ exerciseId: undefined })
  const skipped = result({ skipped: true })
  const w = workout('2026-01-01', [first, second, legacy, skipped, result({ exerciseId: 'other' })])
  const cutoff = new Date(2026, 1, 1)
  const exact = selectors.forExercise([w], { id: 'press', name: 'Press' }, 'exact', cutoff, eligible)
  assert.equal(exact.length, 2)
  assert.notEqual(exact[0].ref.resultKey, exact[1].ref.resultKey)
  assert.deepEqual(selectors.forExercise([w], { id: 'press', name: 'Press' }, 'best-effort', cutoff, eligible).map(row => row.identity), ['exact-id', 'exact-id', 'legacy-name'])
  assert.equal(selectors.raw([w]).length, 5)
  assert.equal(selectors.raw([w])[0].ref.resultKey, exact[0].ref.resultKey)
  assert.equal(selectors.forExercise([w], { name: 'Press' }, 'exact', cutoff, eligible).length, 0)
})

test('T05 legacy evaluator supplies derived evidence without requiring three sets', () => {
  const selectors = createHistorySelectors()
  const twoSets = result()
  const skipped = result({ skipped: true })
  const empty = result({ sets: [] })
  const records = selectors.derived([workout('2026-01-01', [twoSets, skipped, empty])], new Date(2026, 1, 1), legacyResultEligible)
  assert.deepEqual(records.map(record => record.exercise), [twoSets])
})

test('session occurrence references survive immutable legacy corrections and resolve repeated variants', () => {
  const selectors = createHistorySelectors()
  const first = result(), second = result()
  const original = workout('2026-01-01', [first, second])
  const ref = selectors.raw([original])[1].ref
  const corrected = { ...second, note: 'corrected' }
  const updated = { ...original, exercises: [first, corrected] }
  selectors.rebind(second, corrected)
  selectors.rebind(original, updated)
  assert.equal(selectors.resolve([updated], ref)?.exercise, corrected)
  assert.equal(selectors.resolve([updated], ref)?.ref.resultIndex, 1)
  assert.equal(selectors.resolve([updated], selectors.raw([original])[0].ref)?.exercise, first)
  assert.equal(selectors.workoutRefs([updated])[0].workoutKey, ref.workoutKey)
})

test('comparison explains exclusions, compares numeric equivalent loads and never returns NaN', () => {
  const a = result(), b = result({ sets: [{ weight: '20.0', reps: '9', done: true }, { weight: '20', reps: '7', done: true }] })
  assert.deepEqual(compareReps(a, b, eligible), { comparable: true, difference: 2 })
  assert.deepEqual(compareReps(a, result({ sets: b.sets.slice(0, 1) }), eligible), { comparable: false, reason: 'set-count' })
  assert.deepEqual(compareReps(a, result({ sets: [{ ...b.sets[0], weight: '' }, b.sets[1]] }), eligible), { comparable: false, reason: 'missing-or-invalid' })
  assert.deepEqual(compareReps(a, result({ sets: [{ ...b.sets[0], reps: 'oops' }, b.sets[1]] }), eligible), { comparable: false, reason: 'missing-or-invalid' })
  assert.deepEqual(compareReps(a, result({ skipped: true }), eligible), { comparable: false, reason: 'ineligible' })
  assert.deepEqual(compareReps(a, result({ exerciseId: undefined }), eligible), { comparable: false, reason: 'identity' })
  assert.deepEqual(compareReps(a, result({ sets: [{ ...b.sets[0], weight: '0' }, b.sets[1]] }), eligible), { comparable: false, reason: 'load-mismatch' })
})
