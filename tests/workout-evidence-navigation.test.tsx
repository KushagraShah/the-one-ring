import { test } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createHistorySelectors, occurrenceKey, workoutHistory, type HistoryTarget } from '../src/workout/historySelectors'
import { activityGroups, workoutInsights, type ActivityMetric } from '../src/workout/Insights'
import { selectWeightPoints, WorkoutStats } from '../src/workout/WorkoutStats'
import { selectCardioPoints, CardioInsights } from '../src/workout/CardioInsights'
import { correctedResult, WorkoutReview } from '../src/workout/WorkoutReview'
import { legacyResultEligible } from '../src/workout/resultRules'
import { inInsightPeriod } from '../src/workout/insightPeriods'
import type { Workout, WorkoutExercise } from '../src/workout/WorkoutSession'

const now = new Date(2026, 10, 28, 12)
const result = (overrides: Partial<WorkoutExercise> = {}): WorkoutExercise => ({ name: 'Press', exerciseId: 'press-a', skipped: false, sets: [{ weight: '20', reps: '8', done: true }], ...overrides })
const workout = (date: string, exercises: WorkoutExercise[], overrides: Partial<Workout> = {}): Workout => ({ day: 'Push', date, exercises, ...overrides })

test('shared external refs select the exact repeated occurrence and survive immutable correction', () => {
  const first = result(), second = result()
  const original = workout('2026-11-28', [first, second])
  const ref = workoutHistory.raw([original])[1].ref
  const target: HistoryTarget = { kind: 'occurrence', ref, origin: { view: 'session', exerciseKey: 'id:press-a', page: 2, range: 90, scroll: 140 } }
  assert.equal(workoutHistory.resolve([original], target.ref)?.exercise, second)
  const nextResult = { ...second, note: 'Correct occurrence' }
  const updated = { ...original, exercises: [first, nextResult] }
  workoutHistory.rebind(original, updated); workoutHistory.rebind(second, nextResult)
  assert.equal(workoutHistory.resolve([updated], target.ref)?.exercise, nextResult)
  assert.equal(workoutHistory.resolve([updated], target.ref)?.ref.resultIndex, 1)
  assert.equal(createHistorySelectors().resolve([updated], target.ref), undefined, 'unrelated legacy selector must not accidentally resolve the same counter')
})

test('duplicate stored IDs remain distinct across reordering, with no name fallback on replacement', () => {
  const history = createHistorySelectors()
  const a = result({ id: 'duplicate' }), b = result({ id: 'duplicate' })
  const first = workout('2026-11-28', [a, b], { id: 'duplicate' })
  const second = workout('2026-11-27', [result()], { id: 'duplicate' })
  const refs = history.raw([first, second]).map(record => record.ref)
  assert.equal(new Set(refs.map(occurrenceKey)).size, 3)
  assert.equal(history.resolve([second, first], refs[1])?.exercise, b)
  const reordered = { ...first, exercises: [b, a] }
  history.rebind(first, reordered)
  assert.equal(history.resolve([second, reordered], refs[1])?.ref.resultIndex, 0)
  assert.equal(history.resolve([workout('2026-11-28', [result(), result()])], refs[1]), undefined)
})

test('each activity aggregate groups exactly its selector contributors, including previous-period zero', () => {
  const history = createHistorySelectors()
  const workouts = [
    workout('2026-11-28', [result(), result(), result({ exerciseId: 'press-b' }), result({ exerciseId: undefined })]),
    workout('2026-11-27', [result({ name: 'Renamed press' })]),
    workout('2026-11-20', [result({ exerciseId: 'press-b' })]),
    workout('2026-11-28', [result({ skipped: true }), result({ sets: [] })]),
    workout('2027-01-01', [result()]), workout('bad date', [result()]),
  ]
  const evidence = history.derived(workouts, now, legacyResultEligible).filter(record => inInsightPeriod(record.workout.date, 7, now))
  const totals = workoutInsights(workouts, 7, now)
  for (const metric of ['sessions', 'days', 'weeks', 'results', 'exercises'] as ActivityMetric[]) {
    const groups = activityGroups(evidence, metric)
    assert.equal(groups.length, totals[metric], metric)
    assert.deepEqual(groups.flatMap(group => group.records.map(record => occurrenceKey(record.ref))).sort(), evidence.map(record => occurrenceKey(record.ref)).sort(), `${metric} partitions exact evidence once`)
  }
  assert.deepEqual({ ...totals, dayCounts: undefined }, { sessions: 2, days: 2, weeks: 1, results: 5, exercises: 3, dayCounts: undefined })
  const previous = history.derived(workouts, now, legacyResultEligible).filter(record => inInsightPeriod(record.workout.date, 7, now, 7))
  assert.equal(activityGroups(previous, 'sessions').length, workoutInsights(workouts, 7, now, 7).sessions)
  assert.equal(workoutInsights([], 7, now, 7).results, 0)
})

test('weight chart and table points retain exact occurrences and exclude only their metric exclusions', () => {
  const history = createHistorySelectors()
  const exercises = [result(), result({ sets: [{ weight: '', reps: '8', done: true }] }), result({ skipped: true }), result({ sets: [{ weight: 'Infinity', reps: '8', done: true }] }), result({ sets: [{ weight: '0', reps: '9', done: true }, { weight: '10', reps: '7', done: true }] })]
  const records = history.raw([workout('2026-11-28', exercises), workout('2027-01-01', [result()]), workout('bad', [result()])]).map(record => ({ date: record.workout.date, exercise: record.exercise, ref: record.ref }))
  const points = selectWeightPoints(records, '90', now)
  assert.deepEqual(points.map(point => point.value), [20, 10])
  assert.deepEqual(points.map(point => history.resolve([workout('unrelated', [])], point.ref)?.exercise), [undefined, undefined])
  assert.equal(points[1].exercise, exercises[4])
  assert.notEqual(occurrenceKey(points[0].ref), occurrenceKey(points[1].ref))
  assert.deepEqual(selectWeightPoints([...records, { date: '2026-11-28', exercise: result({ exerciseId: 'press-b' }) }], 'all', now), [], 'mixed machines never become a series')
  assert.deepEqual(selectWeightPoints([{ date: '2026-11-28', exercise: result({ exerciseId: undefined }) }], 'all', now), [])
})

test('cardio metric contributors distinguish blank, zero, unfinished, skipped and nonfinite evidence', () => {
  const cardio = { duration: '10', speed: '0', incline: '', done: true }
  const records = [
    { date: '2026-11-28', exercise: result({ sets: [], cardio }) },
    { date: '2026-11-27', exercise: result({ sets: [], cardio: { ...cardio, duration: '15', speed: 'bad', incline: '0' } }) },
    { date: '2026-11-26', exercise: result({ cardio: { ...cardio, done: false } }) },
    { date: '2026-11-25', exercise: result({ skipped: true, cardio }) },
  ]
  assert.deepEqual(selectCardioPoints(records, 'duration', 'all', now).map(point => point.value), [15, 10])
  assert.deepEqual(selectCardioPoints(records, 'speed', 'all', now).map(point => point.value), [0])
  assert.deepEqual(selectCardioPoints(records, 'incline', 'all', now).map(point => point.value), [0])
  assert.deepEqual(selectCardioPoints([...records, { ...records[0], exercise: { ...records[0].exercise, exerciseId: 'other-machine' } }], 'duration', 'all', now), [])
})

test('strength and cardio charts bound interactive samples while retaining and disclosing complete evidence', () => {
  const history = createHistorySelectors()
  const exercises = Array.from({ length: 1000 }, (_, index) => result({
    sets: [{ weight: String(index + 1), reps: '8', done: true }],
    cardio: { duration: String(index + 1), speed: '', incline: '', done: true },
  }))
  const records = history.raw([workout('2026-01-01', exercises)]).map(record => ({ date: record.workout.date, exercise: record.exercise, ref: record.ref, open: () => {} }))
  assert.equal(selectWeightPoints(records, 'all', now).length, 1000)
  assert.equal(selectCardioPoints(records, 'duration', 'all', now).length, 1000)
  for (const component of [<WorkoutStats records={records}/>, <CardioInsights records={records}/>]) {
    const html = renderToStaticMarkup(component)
    assert.equal((html.match(/<g\b[^>]*role="button"/g) || []).length, 25)
    assert.ok(html.includes('Chart samples 25 of 1000 values; the list contains all values.'))
    assert.ok(html.includes('View 1000 recorded values'))
    assert.ok(html.includes('complete evidence is available in the values list'))
  }
})

test('correction can remove metric evidence without deleting raw occurrence or replaying provenance', () => {
  const original = result({ note: 'old', plannedName: 'Original press', source: 'substitution', sets: [{ weight: '20', reps: '8', done: false }], cardio: { duration: 'legacy', speed: 'unknown', incline: '', done: false } })
  const noteOnly = correctedResult(original, original.sets, original.cardio, 'new note')
  assert.deepEqual(noteOnly.sets, original.sets)
  assert.deepEqual(noteOnly.cardio, original.cardio)
  const next = correctedResult(original, [{ ...original.sets[0], weight: '' }], original.cardio, 'new note')
  assert.equal(selectWeightPoints([{ date: '2026-11-28', exercise: next }], 'all', now).length, 0)
  assert.equal(legacyResultEligible(next), true)
  assert.equal(next.plannedName, original.plannedName)
  assert.equal(next.source, original.source)
  assert.deepEqual(next.cardio, original.cardio, 'an unfinished imported cardio payload is not marked completed by a strength correction')
})

test('skipped and unfinished review targets are focusable, visibly selected and preserve raw provenance', () => {
  for (const skipped of [true, false]) {
    const exercise = result({ skipped, sets: [], cardio: { duration: 'old duration', speed: 'old speed', incline: 'old incline', done: false }, note: 'Keep this note', source: 'extra', equipmentSnapshot: 'Machine A', plannedName: 'Planned press', correctedFrom: { name: 'Original name' } })
    const html = renderToStaticMarkup(<WorkoutReview exercise={exercise} highlighted library={[]} workouts={[]} onSave={() => {}}/>)
    for (const text of ['tabindex="-1"', 'is-highlighted', 'Selected result', skipped ? 'Skipped' : 'Not completed', 'old duration', 'old speed', 'old incline', 'Keep this note', 'Source: extra', 'Original name', 'Machine A', 'Planned press']) assert.ok(html.includes(text), text)
    assert.doesNotMatch(html, /<button/, 'unsupported historical skip/unfinished operations are absent')
  }
})
