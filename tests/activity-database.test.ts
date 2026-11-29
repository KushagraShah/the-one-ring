import { test } from 'node:test'
import assert from 'node:assert/strict'
import { workoutDatabaseRows, type ActivityFilters } from '../src/workout/activityDatabase'
import { trackingEvidence } from '../src/workout/trackingEvidence'
import { workoutHistory } from '../src/workout/historySelectors'
import type { Workout, WorkoutExercise } from '../src/workout/WorkoutSession'

const now = new Date(2026, 10, 29, 12)
const filters: ActivityFilters = { search: '', exercise: '', routine: '', from: '', to: '', days: Infinity, offset: 0 }
const result = (overrides: Partial<WorkoutExercise> = {}): WorkoutExercise => ({ name: 'Press', exerciseId: 'press', sets: [{ weight: '20', reps: '8', done: true }], skipped: false, ...overrides })
const workout = (date: string, exercises = [result()], overrides: Partial<Workout> = {}): Workout => ({ date, day: 'Push', exercises, ...overrides })

test('workout database retains one row per source workout, including non-training and empty records', () => {
  const workouts = [workout('2026-11-29', [result(), result()]), workout('bad date'), workout('2027-01-01'), workout('2026-11-28', [result({ skipped: true })]), workout('2026-11-27', [result({ sets: [] })]), workout('2026-11-26', []), workout('2026-11-25')]
  const rows = workoutDatabaseRows(workouts, filters, now)
  assert.equal(rows.length, 7)
  assert.equal(new Set(rows.map(row => row.workout)).size, 7)
  for (const row of rows) assert.equal(workouts[row.index], row.workout, 'links retain the original workout index')
  assert.equal(rows.at(-1)?.workout.date, 'bad date')
  const period = workoutDatabaseRows(workouts, { ...filters, days: 28 }, now)
  assert.equal(period.length, 5)
  assert.ok(period.some(row => !row.workout.exercises.length), 'period filtering does not turn the raw database into a training-only list')
})

test('current and previous database periods are disjoint and match inclusive local date filters', () => {
  const workouts = [workout('2026-11-29'), workout('2026-11-02'), workout('2026-11-01'), workout('2026-10-05'), workout('2026-10-04')]
  assert.deepEqual(workoutDatabaseRows(workouts, { ...filters, days: 28 }, now).map(row => row.index), [0, 1])
  assert.deepEqual(workoutDatabaseRows(workouts, { ...filters, days: 28, offset: 28 }, now).map(row => row.index), [2, 3])
  assert.deepEqual(workoutDatabaseRows(workouts, { ...filters, from: '2026-11-02', to: '2026-11-29' }, now).map(row => row.index), [0, 1])
})

test('search and exact filters preserve source identity without merging repeated or ambiguous IDs', () => {
  const workouts = [workout('2026-11-29', [result({ note: 'Long pause' }), result()], { id: 'duplicate', routineId: 'one' }), workout('2026-11-28', [result({ name: 'Old press', exerciseId: undefined })], { id: 'duplicate', routineId: 'two' })]
  assert.deepEqual(workoutDatabaseRows(workouts, { ...filters, search: 'pause', exercise: 'id:press', routine: 'id:one' }, now).map(row => row.index), [0])
  assert.deepEqual(workoutDatabaseRows(workouts, { ...filters, exercise: 'legacy:Old press' }, now).map(row => row.index), [1])
  const ref = workoutHistory.raw(workouts)[1].ref
  assert.equal(workoutHistory.resolve(workouts, ref)?.exercise, workouts[0].exercises[1])
})

test('chart families follow tracking and eligible payloads without taxonomy or name inference', () => {
  const strength = { id: 'press', name: 'Cardio machine', equipment: '', sets: '', kind: 'strength' as const, classification: { kind: 'cardio' as const } }
  const records = [{ date: '2026-11-28', exercise: result() }]
  assert.deepEqual(trackingEvidence(strength, records, now), { strength: true, cardio: false, mixed: false })
  const cardio = { date: '2026-11-27', exercise: result({ sets: [], cardio: { duration: '10', speed: '', incline: '', done: true } }) }
  assert.deepEqual(trackingEvidence(strength, [...records, cardio], now), { strength: true, cardio: true, mixed: true })
  const unknown = { name: 'Treadmill', equipment: '', sets: '', classification: { kind: 'cardio' as const } }
  assert.deepEqual(trackingEvidence(unknown, [], now), { strength: false, cardio: false, mixed: false })
  assert.equal(trackingEvidence(unknown, [{ ...cardio, date: 'bad' }, { ...cardio, date: '2027-01-01' }, { ...cardio, exercise: { ...cardio.exercise, skipped: true } }], now).cardio, false)
})
