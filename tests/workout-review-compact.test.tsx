import { test } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Activity } from '../src/workout/Activity'
import { RoutineBuilder } from '../src/workout/RoutineBuilder'
import { planExercises } from '../src/workout/rotations'
import type { Workout } from '../src/workout/WorkoutSession'

test('workout review leads with compact occurrence rows and leaves provenance in detail', () => {
  const workouts: Workout[] = [{ id: 'w', day: 'Upper', date: '2026-01-01', exercises: [
    { name: 'Press', exerciseId: 'a', sets: [{ weight: '20', reps: '8', done: true }], skipped: false, note: 'Working note', equipmentSnapshot: 'Private machine snapshot', source: 'substitution' },
    { name: 'Row', sets: [], skipped: true },
  ] }]
  const html = renderToStaticMarkup(<Activity workouts={workouts} library={[]} cycleHistory={[]} openWorkoutId="w" onSave={() => {}} onSaveWorkout={() => {}}/>)
  assert.match(html, /review-ledger-row/)
  assert.match(html, /Working note/)
  assert.match(html, /Skipped/)
  assert.doesNotMatch(html, /Private machine snapshot|Change recorded exercise/)
})

test('routine next suggestion matches Start when the next cycle member is unavailable', () => {
  const slot = { id: 'a', name: 'Routine slot', equipment: 'Machine A', sets: '3' }
  const days = [{ name: 'Upper', subtitle: '', exercises: [slot] }]
  const rotations = [{ id: 'cycle', name: 'Cycle', primaryDay: 'Upper', complementDay: '', options: ['a', 'missing'], remainingIds: ['missing'] }]
  assert.equal(planExercises('Upper', [slot], [slot], rotations)[0].name, 'Routine slot')
  const html = renderToStaticMarkup(<RoutineBuilder days={days} library={[slot]} rotations={rotations} routines={[{ id: 'r', name: 'Routine' }]} activeRoutine="r" hasSession={false} persistenceLabel="Saved" onDirty={() => {}} onSave={() => true} onLibrary={() => {}} onResume={() => {}} onCancelSession={() => {}} onNew={() => {}} onSwitch={() => {}}/>)
  assert.match(html, /Next: Routine slot \(cycle variant unavailable; using routine slot\)/)
})
