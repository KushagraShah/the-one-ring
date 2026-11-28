import { test } from 'node:test'
import assert from 'node:assert/strict'
import { previousFor, startingSets, type Workout } from '../src/workout/WorkoutSession'
import { addSessionExercise, adjacentExercise, recentPerformances, replaceSessionExercise, sessionAccountedFor, toggleSessionSkip } from '../src/workout/sessionLogic'
import { formatResult } from '../src/workout/ResultTable'
import { workoutInsights } from '../src/workout/Insights'

const workouts: Workout[] = [{ day: 'Push', date: '2026-01-01', exercises: [{ name: 'Old name', exerciseId: 'machine-one', skipped: false, sets: [12, 10, 8].map(reps => ({ weight: '20', reps: String(reps), done: true })) }] }]

test('compact results preserve repeated, different, zero and missing weights', () => {
  const sets = [12, 10, 8].map(reps => ({ weight: '20', reps: String(reps), done: true }))
  assert.equal(formatResult(sets), '12 / 10 / 8 × 20 kg')
  assert.equal(formatResult(sets.map((set, index) => ({ ...set, weight: ['20', '', '0'][index] }))), '12 × 20 kg · 10 × — · 8 × 0 kg')
  assert.equal(formatResult(sets.map(set => ({ ...set, weight: '' }))), '12 / 10 / 8 × weight not recorded')
  assert.equal(formatResult([], { duration: '20', speed: '', incline: '8', done: true }), '20 min · — km/h · 8°')
})

test('history follows an exercise ID across a rename', () => {
  const renamed = { id: 'machine-one', name: 'New name', equipment: '', sets: '' }
  assert.equal(previousFor(workouts, renamed)?.name, 'Old name')
  assert.deepEqual(startingSets(renamed, workouts).map(set => [set.weight, set.reps, set.done]), [['20', '12', false], ['20', '10', false], ['20', '8', false]])
})

test('different equipment does not share history merely because names match', () => {
  assert.equal(previousFor(workouts, { id: 'machine-two', name: 'Old name', equipment: '', sets: '' }), undefined)
})

test('legacy names remain visible as best-effort history but are not used for exact prefill', () => {
  const legacy = [{ ...workouts[0], exercises: workouts[0].exercises.map(({ exerciseId: _id, ...item }) => item) }]
  const target = { id: 'machine-one', name: 'Old name', equipment: '', sets: '' }
  assert.equal(previousFor(legacy, target), undefined)
  assert.equal(recentPerformances(legacy, target)[0].identity, 'legacy-name')
})

test('exact exercise detail excludes ambiguous legacy records and uses corrected dates', () => {
  const target = { id: 'machine-one', name: 'Old name', equipment: '', sets: '' }
  const legacy = { ...workouts[0], date: '2026-01-03', exercises: workouts[0].exercises.map(({ exerciseId: _id, ...item }) => item) }
  const later = { ...workouts[0], date: '2026-01-02' }
  assert.deepEqual(recentPerformances([workouts[0], legacy, later], target, Infinity, true).map(item => item.date), ['2026-01-02', '2026-01-01'])
})

test('activity insights count completed sessions and local training days, not skips or future workouts', () => {
  const date = (day: number) => new Date(2026, 0, day, 12).toISOString()
  const completed = { ...workouts[0], date: date(8) }
  const skipped = { ...completed, date: date(7), exercises: completed.exercises.map(item => ({ ...item, sets: [], skipped: true })) }
  const future = { ...completed, date: date(11) }
  assert.deepEqual(workoutInsights([completed, completed, skipped, future], 7, new Date(2026, 0, 10, 12)), { sessions: 2, days: 1, weeks: 1, exercises: 1, results: 2, dayCounts: [['Push', 2]] })
})

test('activity periods include historical two-set results and compare disjoint local date ranges', () => {
  const at = (day: number) => new Date(2026, 0, day, 12).toISOString()
  const partial = { ...workouts[0], date: at(3), exercises: workouts[0].exercises.map(item => ({ ...item, sets: item.sets.slice(0, 2) })) }
  const now = new Date(2026, 0, 10, 12)
  assert.equal(workoutInsights([partial], 7, now).sessions, 0)
  assert.equal(workoutInsights([partial], 7, now, 7).sessions, 1)
})

test('a session is accounted for only when each exercise is completed or skipped', () => {
  const exercise = { id: 'machine-one', name: 'Press', equipment: '', sets: '' }
  const other = { name: 'Run', equipment: '', sets: '', kind: 'cardio' as const }
  const session = { day: 'Push', exercises: [exercise, other], entries: { Press: [12, 10, 8].map(reps => ({ weight: '20', reps: String(reps), done: true })) }, skipped: [] as string[], warmups: [] as string[] }
  assert.equal(sessionAccountedFor(session), false)
  assert.equal(sessionAccountedFor({ ...session, skipped: ['Run'] }), true)
  assert.equal(sessionAccountedFor({ ...session, cardio: { Run: { duration: '10', speed: '', incline: '', done: true } } }), true)
  assert.equal(sessionAccountedFor({ ...session, exercises: [] }), false)
  assert.equal(sessionAccountedFor({ ...session, entries: { Press: session.entries.Press.slice(0, 2) }, skipped: ['Run'] }), true)
  assert.equal(sessionAccountedFor({ ...session, entries: { Press: [] }, skipped: ['Run'] }), false)
  assert.equal(sessionAccountedFor({ ...session, entries: { Press: [...session.entries.Press, { weight: '20', reps: '8', done: true }, { weight: '20', reps: '8', done: false }] }, skipped: ['Run'] }), false)
})

test('recent performance keeps exact variant history and notes', () => {
  const target = { id: 'machine-one', name: 'Renamed', equipment: '', sets: '' }
  const older = { ...workouts[0], date: '2025-12-01', exercises: workouts[0].exercises.map(exercise => ({ ...exercise, note: 'Increase next time' })) }
  const results = recentPerformances([...workouts, older], target)
  assert.equal(results.length, 2)
  assert.equal(results[1].exercise.note, 'Increase next time')
  assert.equal(recentPerformances(workouts, { ...target, id: 'other-machine' }).length, 0)
})

test('recent performance excludes future and skipped results and orders actual instants', () => {
  const target = { id: 'machine-one', name: 'Press', equipment: '', sets: '' }
  const result = workouts[0].exercises[0]
  const history = [
    { ...workouts[0], date: '2999-01-01', exercises: [result] },
    { ...workouts[0], date: '2025-01-02T01:00:00+05:00', exercises: [result] },
    { ...workouts[0], date: '2025-01-01T23:00:00Z', exercises: [result] },
    { ...workouts[0], date: '2025-01-03', exercises: [{ ...result, skipped: true }] },
  ]
  assert.deepEqual(recentPerformances(history, target).map(item => item.date), ['2025-01-01T23:00:00Z', '2025-01-02T01:00:00+05:00'])
})

test('limited recent results keep the same order and legacy matching as full history', () => {
  const target = { id: 'machine-one', name: 'Old name', equipment: '', sets: '' }
  const legacy = { ...workouts[0].exercises[0], exerciseId: undefined }
  const history = Array.from({ length: 100 }, (_, i) => ({ ...workouts[0], date: String(i), exercises: [legacy, workouts[0].exercises[0]] }))
  const all = recentPerformances(history, target)
  assert.deepEqual(recentPerformances(history, target, 3), all.slice(0, 3))
  assert.deepEqual(recentPerformances(history, target, 0), [])
})

test('replacements and extras belong to the current session and navigation only', () => {
  const original = { id: 'one', name: 'Press', equipment: '', sets: '' }
  const second = { id: 'two', name: 'Row', equipment: '', sets: '' }
  const replacement = { id: 'three', name: 'Other press', equipment: '', sets: '' }
  const extra = { id: 'four', name: 'Curls', equipment: '', sets: '' }
  const routine = [original, second]
  const session = { day: 'Push', exercises: [...routine], entries: {}, skipped: [], warmups: [] }
  const cardio = { duration: '', speed: '', incline: '', done: false }
  const swapped = replaceSessionExercise(session, original, replacement, [], cardio)
  const updated = addSessionExercise(swapped, extra, [], cardio)
  assert.deepEqual(updated.exercises.map(item => item.name), ['Other press', 'Row', 'Curls'])
  assert.equal(updated.exercises[0].plannedName, 'Press')
  assert.equal(updated.exercises[0].plannedId, 'one')
  assert.equal(adjacentExercise(updated, 'Other press', 1), 'Row')
  assert.equal(adjacentExercise(updated, 'Row', 1), 'Curls')
  assert.equal(adjacentExercise(updated, 'Curls', 1), 'Other press')
  assert.equal(adjacentExercise(updated, 'Other press', -1), 'Curls')
  assert.deepEqual(routine.map(item => item.name), ['Press', 'Row'])
  assert.deepEqual(session.exercises.map(item => item.name), ['Press', 'Row'])
})

test('skipping advances in the session and undo stays on the current exercise', () => {
  const first = { name: 'Press', equipment: '', sets: '' }
  const second = { name: 'Row', equipment: '', sets: '' }
  const session = { day: 'Push', exercises: [first, second], entries: {}, skipped: [], warmups: [] }
  const cardio = { duration: '', speed: '', incline: '', done: false }
  const skipped = toggleSessionSkip(session, first, [], cardio)
  assert.deepEqual(skipped.session.skipped, ['Press'])
  assert.equal(skipped.next, 'Row')
  const undo = toggleSessionSkip(skipped.session, first, [], cardio)
  assert.deepEqual(undo.session.skipped, [])
  assert.equal(undo.next, null)
  const last = toggleSessionSkip(session, second, [], cardio)
  assert.equal(last.next, 'Press')
  assert.equal(sessionAccountedFor(toggleSessionSkip(skipped.session, second, [], cardio).session), true)
})

test('repeated replacements retain planned slot and original plan separately', () => {
  const original = { id: 'one', name: 'Press', equipment: 'Machine A', sets: '', sessionSlotId: 'slot', sessionSource: 'planned' as const }
  const first = { id: 'two', name: 'Press B', equipment: 'Machine B', sets: '' }
  const second = { id: 'three', name: 'Press C', equipment: 'Machine C', sets: '' }
  const session = { day: 'Push', exercises: [original], entries: {}, skipped: [], warmups: [], plan: [{ slotId: 'slot', name: 'Press', equipment: 'Machine A' }] }
  const cardio = { duration: '', speed: '', incline: '', done: false }
  const once = replaceSessionExercise(session, original, first, [], cardio)
  const twice = replaceSessionExercise(once, once.exercises[0], second, [], cardio)
  assert.equal(twice.exercises[0].plannedName, 'Press')
  assert.equal(twice.exercises[0].sessionSlotId, 'slot')
  assert.equal(twice.exercises[0].sessionSource, 'substitution')
  assert.deepEqual(twice.plan, session.plan)
})
