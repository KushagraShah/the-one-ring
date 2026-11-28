import { test } from 'node:test'
import assert from 'node:assert/strict'
import { workoutHistory } from '../src/workout/historySelectors'
import { filterOccurrences } from '../src/workout/occurrenceLedger'
import type { Workout } from '../src/workout/WorkoutSession'

test('ledger filters individual raw occurrences without merging or dropping invalid evidence', () => {
  const result = { name: 'Press', exerciseId: 'a', sets: [{ weight: '0', reps: '8', done: true }], skipped: false }
  const workouts: Workout[] = [
    { id: 'one', day: 'A', routineId: 'r', routineName: 'Routine', date: '2026-03-01', exercises: [result, { ...result, skipped: true }, { ...result, exerciseId: 'b' }] },
    { id: 'two', day: 'B', date: 'invalid', exercises: [{ ...result, exerciseId: undefined }] },
  ]
  const records = workoutHistory.raw(workouts)
  const blank = { from: '', to: '', exercise: '', routine: '' }
  assert.equal(filterOccurrences(records, blank).length, 4)
  const selected = filterOccurrences(records, { ...blank, exercise: 'id:a', routine: 'id:r', from: '2026-03-01', to: '2026-03-01' })
  assert.equal(selected.length, 2)
  assert.notEqual(selected[0].ref.resultKey, selected[1].ref.resultKey)
  assert.equal(selected[1].exercise.skipped, true)
  assert.equal(filterOccurrences(records, { ...blank, from: '2026-01-01' }).length, 3)
  assert.equal(filterOccurrences(records, { ...blank, exercise: 'legacy:Press' }).length, 1)
})
