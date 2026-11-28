import { test } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { WorkoutReview } from '../src/workout/WorkoutReview'
import { evaluateResult, legacyResultEligible } from '../src/workout/resultRules'
import { isAsOf, parseWorkoutDate } from '../src/workout/workoutDates'

const row = (weight: string, reps: string) => ({ weight, reps, done: true })

test('correction baseline follows surviving original rows, not their new position', () => {
  const original = [row('10', '8'), row('bodyweight', 'unknown'), row('old', 'legacy')]
  for (const retained of [[1, 2], [0, 2]]) {
    const sets = retained.map(i => original[i])
    const baseline = { sets: retained.map(i => original[i]) }
    assert.deepEqual(evaluateResult(sets, undefined, baseline), [])
    assert.deepEqual(evaluateResult([{ ...sets[0], reps: 'invalid' }, ...sets.slice(1)], undefined, baseline).map(issue => issue.field), ['reps'])
    assert.deepEqual(evaluateResult([...sets, row('bad', 'bad')], undefined, { sets: [...baseline.sets, undefined] }).map(issue => issue.field), ['weight', 'reps'])
  }
})

test('skipped contradictory evidence remains visible without correction controls', () => {
  const exercise = { name: 'Imported', skipped: true, sets: [row('bodyweight', 'unknown')], cardio: { duration: 'old duration', speed: 'old speed', incline: '', done: false }, note: 'retained note' }
  const markup = renderToStaticMarkup(<WorkoutReview exercise={exercise} library={[]} workouts={[]} onSave={() => {}} />)
  for (const text of ['Skipped', 'bodyweight', 'unknown', 'old duration', 'old speed', 'retained note', 'excluded from training summaries']) assert.ok(markup.includes(text), text)
  assert.doesNotMatch(markup, /<button/)
  assert.equal(legacyResultEligible(exercise), false)
})

test('timestamp validation preserves raw invalid source and accepts valid calendar, offsets and DST instants', () => {
  for (const source of ['2026-02-30T12:00:00Z', '2025-02-29T00:00:00+01:00', '2026-04-31T12:00:00Z', '2026-01-01T12:00:00+24:00', '2026-01-01T12:00:00+01:60', '2026-01-01T25:00:00Z']) {
    const parsed = parseWorkoutDate(source)
    assert.deepEqual(parsed, { precision: 'invalid', source })
    assert.equal(isAsOf(parsed, new Date('2030-01-01T00:00:00Z')), false)
  }
  for (const source of ['2024-02-29T12:00:00Z', '2026-03-08T01:30:00-05:00', '2026-03-08T03:30:00-04:00', '2026-11-01T01:30:00-04:00', '2026-11-01T01:30:00-05:00', '2026-01-01T12:00:00+05:30', '2026-01-01T12:00:00+0530', '2026-01-01T12:00:00+05', '2026-01-01T12:00:00']) assert.equal(parseWorkoutDate(source).precision, 'instant', source)
  assert.equal(parseWorkoutDate('2024-02-29').precision, 'day')
  assert.equal(parseWorkoutDate('2025-02-29').precision, 'invalid')
})
