import { test } from 'node:test'
import assert from 'node:assert/strict'
import { receiptComparison } from '../src/workout/receiptComparison'
import type { Workout } from '../src/workout/WorkoutSession'

const workout = (id: string, date: string, reps: number[]): Workout => ({
  id, day: 'Push', routineId: 'routine', dayId: 'push', date,
  exercises: [{ name: 'Chest press', exerciseId: 'machine-a', skipped: false,
    sets: reps.map(value => ({ reps: String(value), weight: '20', done: true })) }],
})
const previous = workout('previous', '2026-11-20T12:00:00Z', [12, 10, 8])
const current = workout('current', '2026-11-25T12:00:00Z', [15, 12, 10])
const now = new Date('2026-11-29T12:00:00Z')

test('receipt compares the exact previous routine day at equal weights and set counts', () => {
  assert.deepEqual(receiptComparison(current, [current, previous], now), [{ name: 'Chest press', difference: 7 }])
})

test('receipt stays neutral for changed weight, identity, or missing routine context', () => {
  const heavier = structuredClone(current)
  heavier.exercises[0].sets[0].weight = '22.5'
  assert.equal(receiptComparison(heavier, [previous], now), null)
  const otherMachine = structuredClone(current)
  otherMachine.exercises[0].exerciseId = 'machine-b'
  assert.equal(receiptComparison(otherMachine, [previous], now), null)
  assert.equal(receiptComparison({ ...current, routineId: undefined }, [previous], now), null)
})
