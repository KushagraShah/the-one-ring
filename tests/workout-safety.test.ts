import { test } from 'node:test'
import assert from 'node:assert/strict'
import { formatWorkoutDate } from '../src/workout/workoutDates'
import { routineSaveLabel } from '../src/workout/savePresentation'

test('date-only display retains its local calendar date and never invents a time', () => {
  const expected = new Date(2026, 0, 2).toLocaleDateString(undefined, { dateStyle: 'medium' })
  assert.equal(formatWorkoutDate('2026-01-02'), expected)
  assert.equal(formatWorkoutDate('2026-01-02', true), expected)
  assert.equal(formatWorkoutDate('not a date', true), 'not a date')
  assert.notEqual(formatWorkoutDate('2026-01-02T12:00:00Z', true), formatWorkoutDate('2026-01-02T12:00:00Z'))
})

test('routine status describes demo, pending, workspace acknowledgement and recovery', () => {
  assert.match(routineSaveLabel(true, 'saved', undefined, false), /Demo/)
  assert.match(routineSaveLabel(false, 'saved', 'saved', true), /Confirmed locally/)
  assert.match(routineSaveLabel(false, 'saving', 'saving', false), /saving/)
  assert.equal(routineSaveLabel(false, 'saved', 'saved', false), 'Workout workspace saved')
  assert.match(routineSaveLabel(false, 'saved', 'error', true), /needs attention/)
  assert.match(routineSaveLabel(false, 'conflict', 'conflict', false), /needs attention/)
})
