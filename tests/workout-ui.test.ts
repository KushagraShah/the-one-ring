import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { localDay } from '../src/workout/workoutDates'

const cssHook = registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith('.css')) return { format: 'module', source: 'export {}', shortCircuit: true }
    return nextLoad(url, context)
  },
})
const [{ WorkoutSession }, { RoutineBuilder }, { ExerciseLibrary }, { Activity }] = await Promise.all([
  import('../src/workout/WorkoutSession'),
  import('../src/workout/RoutineBuilder'),
  import('../src/workout/ExerciseLibrary'),
  import('../src/workout/Activity'),
])
cssHook.deregister()

const exercise = { id: 'one', name: 'Press', equipment: 'Machine', sets: '', note: '- Seat 4\n- Grip' }
const other = { id: 'two', name: 'Row', equipment: '', sets: '' }
const noop = () => {}

test('focused session exposes navigation, contextual actions and today-only changes', () => {
  const html = renderToStaticMarkup(React.createElement(WorkoutSession, {
    session: { day: 'Push', exercises: [exercise, other], entries: {}, skipped: [], warmups: [] }, workouts: [], library: [exercise, other], rotations: [],
    onChange: noop, onFinish: noop, onBack: noop, onCancel: noop, onDirty: noop, onSetup: noop,
  }))
  assert.match(html, /Previous/)
  assert.match(html, /Next/)
  assert.doesNotMatch(html, /Move earlier|Move later/)
  assert.match(html, /results, notes and replacements belong to today/)
  assert.match(html, /Cycle progress saves when you finish/)
  assert.match(html, /aria-label="End workout" aria-haspopup="menu" aria-expanded="false"/)
  assert.match(html, /aria-label="Actions for Press"[^>]*aria-haspopup="menu" aria-expanded="false"/)
  assert.match(html, /Save log/)
  assert.match(html, /Add exercise/)
  assert.doesNotMatch(html, /focus-picker/)
})

test('last exercise offers a return to the first', () => {
  const html = renderToStaticMarkup(React.createElement(WorkoutSession, {
    session: { day: 'Push', exercises: [exercise, other], entries: {}, skipped: ['Press'], warmups: [] }, workouts: [], library: [exercise, other], rotations: [],
    onChange: noop, onFinish: noop, onBack: noop, onCancel: noop, onDirty: noop, onSetup: noop,
  }))
  assert.match(html, /Next exercise/)
})

test('cycle variants have a separate choice from ordinary replacements', () => {
  const group = { id: 'group', name: 'Arms', primaryDay: 'Push', complementDay: '', options: ['one', 'two'] }
  const html = renderToStaticMarkup(React.createElement(WorkoutSession, {
    session: { day: 'Push', exercises: [{ ...exercise, rotationGroupId: 'group' }], entries: {}, skipped: [], warmups: [] }, workouts: [], library: [exercise, other], rotations: [group],
    onChange: noop, onFinish: noop, onBack: noop, onCancel: noop, onDirty: noop, onSetup: noop,
  }))
  assert.match(html, /Exercise cycle · Arms/)
  assert.match(html, /A suggested variant counts only after selection/)
  assert.match(html, /Select suggested variant/)
  assert.doesNotMatch(html, /Selected for this cycle/)
  assert.match(html, /aria-label="Actions for Press"[^>]*aria-haspopup="menu"/)
  assert.match(html, /aria-haspopup="dialog"/)
})

test('explicitly selected cycle variant shows its accounted selection state', () => {
  const group = { id: 'group', name: 'Arms', primaryDay: 'Push', complementDay: '', options: ['one', 'two'] }
  const html = renderToStaticMarkup(React.createElement(WorkoutSession, {
    session: { day: 'Push', exercises: [{ ...exercise, rotationGroupId: 'group', cycleSelectionId: 'group' }], entries: {}, skipped: [], warmups: [] }, workouts: [], library: [exercise, other], rotations: [group],
    onChange: noop, onFinish: noop, onBack: noop, onCancel: noop, onDirty: noop, onSetup: noop,
  }))
  assert.match(html, /Selected for this cycle/)
  assert.doesNotMatch(html, /Select suggested variant/)
})

test('routine editor exposes a draft and explicit save', () => {
  const html = renderToStaticMarkup(React.createElement(RoutineBuilder, {
    days: [{ name: 'Push', subtitle: '', exercises: [exercise] }], library: [exercise, other], rotations: [], routines: [{ id: 'r', name: 'Routine' }], activeRoutine: 'r', hasSession: false, onDirty: noop, onSave: () => true, onLibrary: noop, onNew: noop, onSwitch: noop,
  }))
  assert.match(html, /Save changes/)
  assert.match(html, /Actions/)
  assert.match(html, /New routine/)
})

test('exercise library exposes facet search, tags and separate archive browsing', () => {
  const exercises = [{ ...exercise, tags: ['Chest'] }, { ...other, archived: true }]
  const html = renderToStaticMarkup(React.createElement(ExerciseLibrary, { exercises, workouts: [], onSave: noop, onDirty: noop }))
  assert.match(html, /type="search" placeholder="Search exercise facets"/)
  assert.match(html, /Chest/)
  assert.match(html, /aria-pressed="true">Active/)
  assert.match(html, /aria-pressed="false">Archived/)
  assert.doesNotMatch(html, /<strong>Row<\/strong>/)
  const archived = renderToStaticMarkup(React.createElement(ExerciseLibrary, { exercises, workouts: [], target: { key: 'archived', exerciseId: other.id }, onSave: noop, onDirty: noop }))
  assert.match(archived, /<h1\b[^>]*>Row<\/h1>/)
  assert.match(archived, /aria-label="Manage Row" aria-haspopup="dialog"/)
  assert.match(archived, /library-detail-metadata">[^<]*Archived/)
})

test('receipt request leaves initial Activity rendering unselected until client navigation', () => {
  const date = localDay(new Date())
  const workouts = [
    { id: 'newer', day: 'Newer workout', date, exercises: [] },
    { id: 'receipt', day: 'Receipt workout', date, exercises: [] },
  ]
  const html = renderToStaticMarkup(React.createElement(Activity, { workouts, library: [], cycleHistory: [], openWorkoutId: 'receipt', onSave: noop, onSaveWorkout: noop }))
  // The receipt target is opened by a guarded effect after mounting, not during SSR.
  assert.match(html, /data-activity-route="root"/)
  assert.match(html, /<h1\b[^>]*>Activity/)
  assert.match(html, /<strong>Receipt workout<\/strong>/)
  assert.match(html, /<strong>Newer workout<\/strong>/)
  assert.doesNotMatch(html, /id="workout-review-heading"/)
})

test('shared weight editor reflects the saved set in its input and summary', () => {
  const html = renderToStaticMarkup(React.createElement(WorkoutSession, {
    session: { day: 'Push', exercises: [exercise], entries: { Press: [{ weight: '42', reps: '8', done: false }] }, skipped: [], warmups: [] }, workouts: [], library: [exercise], rotations: [],
    onChange: noop, onFinish: noop, onBack: noop, onCancel: noop, onDirty: noop, onSetup: noop,
  }))
  assert.match(html, /Shared weight \(kg\)<input[^>]*value="42"/)
  assert.match(html, /42 kg · 8 reps/)
  assert.match(html, /Customize sets/)
  assert.doesNotMatch(html, /Weight for all sets \(kg\)/)
})
