import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { ExerciseCycleCoverage } from '../src/workout/ExerciseCycleCoverage'
import { WorkoutDraftEditor } from '../src/workout/WorkoutDraftEditor'
import type { Workout } from '../src/workout/WorkoutSession'

test('cycle coverage uses current rotation state and does not invent selection history', () => {
  const html = renderToStaticMarkup(<ExerciseCycleCoverage routines={[{ id: 'r', name: 'Routine', rotations: [{ id: 'c', name: 'Cycle', primaryDay: 'A', complementDay: '', options: ['a', 'b'], remainingIds: ['b'] }] }]} library={[{ id: 'a', name: 'First', equipment: '', sets: '' }, { id: 'b', name: 'Second', equipment: '', sets: '' }]} onOpenWorkout={() => {}}/>)
  assert.match(html, /First · Completed in current pass/)
  assert.match(html, /Second · Due in current pass/)
  assert.match(html, /Selection history not recorded/)
})

test('workout draft leaves skipped and unfinished results view-only', () => {
  const workout: Workout = { day: 'A', date: '2026-01-02', exercises: [
    { name: 'Recorded', sets: [{ weight: '', reps: '10', done: true }], skipped: false },
    { name: 'Skipped', sets: [], skipped: true },
    { name: 'Unfinished', sets: [], skipped: false },
  ] }
  const html = renderToStaticMarkup(<WorkoutDraftEditor workout={workout} library={[]} onSave={() => {}} onCancel={() => {}} onDirty={() => {}}/>)
  assert.match(html, /Edit workout/)
  assert.match(html, /Skipped · view only/)
  assert.match(html, /Not completed · view only/)
  assert.equal((html.match(/>Change recorded exercise</g) || []).length, 1)
})
