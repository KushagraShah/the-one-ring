import { test } from 'node:test'
import assert from 'node:assert/strict'
import { recentPerformances, recentWorkoutPerformances } from '../src/workout/sessionLogic'
import type { Workout } from '../src/workout/WorkoutSession'
import { workoutHistory } from '../src/workout/historySelectors'

test('recent history invalidates for cutoff, exact identity and immutable corrections', () => {
  const target = { id: 'a', name: 'Press', equipment: '', sets: '' }
  const result = { name: 'Press', exerciseId: 'a', skipped: false, sets: [{ weight: '5', reps: '8', done: true }] }
  const workouts: Workout[] = [
    { day: 'Day', date: '2026-02-04T12:00:00Z', exercises: [result] },
    { day: 'Day', date: '2026-02-03', exercises: [{ ...result, exerciseId: undefined }] },
    { day: 'Day', date: '2026-02-02', exercises: [{ ...result, exerciseId: 'b' }] },
  ]
  const query = (date: string, exact = false, source = workouts) => recentPerformances(source, target, Infinity, exact, new Date(date))
  assert.equal(query('2026-02-04T11:59:59Z').length, 1)
  assert.equal(query('2026-02-04T12:00:00Z').length, 2)
  assert.equal(query('2026-02-04T12:00:01Z', true).length, 1)
  assert.equal(query('2026-02-04T11:59:59Z').length, 1, 'clock moving backward invalidates')
  const corrected = [{ ...workouts[0], exercises: [{ ...result, skipped: true }] }, ...workouts.slice(1)]
  assert.equal(query('2026-02-04T12:00:01Z', true, corrected).length, 0)
})

test('date-only records become eligible at the next local midnight', () => {
  const target = { id: 'a', name: 'Press', equipment: '', sets: '' }
  const tomorrow = new Date(2026, 1, 5)
  const day = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`
  const workouts: Workout[] = [{ day: 'Day', date: day, exercises: [{ name: target.name, exerciseId: target.id, skipped: false, sets: [{ weight: '', reps: '8', done: true }] }] }]
  assert.equal(recentPerformances(workouts, target, 1, true, new Date(tomorrow.getTime() - 1)).length, 0)
  assert.equal(recentPerformances(workouts, target, 1, true, tomorrow).length, 1)
})

test('cached quick history exposes distinct singleton refs for repeated legacy occurrences', () => {
  const target = { id: 'a', name: 'Press', equipment: '', sets: '' }
  const first = { name: 'Press', exerciseId: 'a', skipped: false, sets: [{ weight: '5', reps: '8', done: true }] }
  const second = { ...first, sets: [{ weight: '6', reps: '9', done: true }] }
  const workouts: Workout[] = [{ day: 'Day', date: '2026-02-03', exercises: [first, second] }]
  const results = recentPerformances(workouts, target, Infinity, true, new Date('2026-02-04T12:00:00Z'))
  assert.equal(results.length, 2)
  assert.notEqual(results[0].ref.resultKey, results[1].ref.resultKey)
  assert.equal(workoutHistory.resolve(workouts, results[0].ref)?.exercise, first)
  assert.equal(workoutHistory.resolve(workouts, results[1].ref)?.exercise, second)
})

test('quick history includes all occurrences in three distinct eligible workouts', () => {
  const target = { id: 'a', name: 'Press', equipment: '', sets: '' }
  const result = { name: 'Press', exerciseId: 'a', skipped: false, sets: [{ weight: '0', reps: '8', done: true }] }
  const workouts: Workout[] = [
    { day: 'Day', date: '2026-02-05', exercises: [result] },
    { day: 'Day', date: '2026-02-04', exercises: [result, { ...result }] },
    { day: 'Day', date: '2026-02-03', exercises: [{ ...result, exerciseId: undefined }] },
    { day: 'Day', date: '2026-02-02', exercises: [result] },
    { day: 'Day', date: '2026-02-01', exercises: [result] },
  ]
  const records = recentWorkoutPerformances(workouts, target, 3, new Date('2026-02-04T12:00:00'))
  assert.equal(records.length, 4)
  assert.equal(new Set(records.map(item => item.ref.workoutKey)).size, 3)
  assert.equal(records[2].identity, 'legacy-name')
  assert.notEqual(records[0].ref.resultKey, records[1].ref.resultKey)
})

test('increasing the workout limit retains every occurrence in each newly included workout', () => {
  const target = { id: 'a', name: 'Press', equipment: '', sets: '' }
  const result = { name: 'Press', exerciseId: 'a', skipped: false, sets: [{ weight: '', reps: '8', done: true }] }
  const workouts: Workout[] = Array.from({ length: 7 }, (_, index) => ({
    id: String(index), day: 'Day', date: `2026-02-${String(10 - index).padStart(2, '0')}`,
    exercises: index === 4 ? [result, { ...result }] : [result],
  }))
  const now = new Date('2026-02-11T12:00:00Z')
  assert.equal(recentWorkoutPerformances(workouts, target, 3, now).length, 3)
  assert.equal(recentWorkoutPerformances(workouts, target, 6, now).length, 7)
  assert.equal(recentWorkoutPerformances(workouts, target, Infinity, now).length, 8)
})
