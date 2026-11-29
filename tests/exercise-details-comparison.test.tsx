import { test } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { ExerciseDetails, RepComparisonSummary } from '../src/workout/ExerciseDetails'
import { compareReps, occurrenceKey, strengthComparisonCandidates, workoutHistory } from '../src/workout/historySelectors'
import { legacyResultEligible } from '../src/workout/resultRules'
import { recentPerformances } from '../src/workout/sessionLogic'
import type { Workout, WorkoutExercise } from '../src/workout/WorkoutSession'

const result = (overrides: Partial<WorkoutExercise> = {}): WorkoutExercise => ({ name: 'Press', exerciseId: 'press-a', skipped: false, sets: [{ weight: '20', reps: '8', done: true }], ...overrides })
const summary = (latest: WorkoutExercise, previous: WorkoutExercise) => renderToStaticMarkup(<RepComparisonSummary comparison={compareReps(latest, previous, legacyResultEligible)}/>)

test('canonical insight summary explains unequal corresponding weights', () => {
  const markup = summary(result(), result({ sets: [{ weight: '25', reps: '8', done: true }] }))
  assert.match(markup, /Rep comparison unavailable: Corresponding set weights differ\./)
  assert.doesNotMatch(markup, /more total reps|fewer total reps|same total reps/)
})

test('canonical insight summary explains count, missing numeric, identity and eligibility exclusions', () => {
  for (const [previous, reason] of [
    [result({ sets: [...result().sets, ...result().sets] }), 'The two latest results have different set counts.'],
    [result({ sets: [{ weight: '', reps: '8', done: true }] }), 'A load or rep value is missing or not numeric.'],
    [result({ sets: [{ weight: '20', reps: 'unknown', done: true }] }), 'A load or rep value is missing or not numeric.'],
    [result({ exerciseId: 'press-b' }), 'Exact variant identity is unavailable.'],
    [result({ skipped: true }), 'One result is not eligible for comparison.'],
  ] as const) {
    const markup = summary(result(), previous)
    assert.ok(markup.includes(`Rep comparison unavailable: ${reason}`), reason)
    assert.doesNotMatch(markup, /more total reps|fewer total reps|same total reps/)
  }
})

test('canonical insight summary retains equivalent numeric loads and signed rep differences', () => {
  for (const [reps, expected] of [['9', '1 more total reps'], ['7', '1 fewer total reps'], ['8', 'the same total reps']]) {
    assert.ok(summary(result({ sets: [{ weight: '20.0', reps, done: true }] }), result()).includes(expected), expected)
  }
  assert.ok(summary(result({ sets: [{ weight: '0', reps: '9', done: true }] }), result({ sets: [{ weight: '0.0', reps: '8', done: true }] })).includes('1 more total reps'))
})

test('canonical summary preserves finite legacy comparison policy and insufficient evidence context', () => {
  const legacy = (reps: string) => result({ sets: [{ weight: '-20', reps, done: true }] })
  assert.ok(summary(legacy('0.5'), legacy('-0.5')).includes('1 more total reps'), 'descriptive finite legacy values are not revalidated as authored fields')
  const markup = renderToStaticMarkup(<RepComparisonSummary comparison={null}/>)
  assert.ok(markup.includes('Two eligible strength results are needed for a rep comparison.'))
})

const observedAt = new Date(2026, 0, 6, 12)
const target = { id: 'press-a', name: 'Press', equipment: 'Machine A', sets: '', kind: 'cardio' as const }
const workout = (date: string, exercise: WorkoutExercise): Workout => ({ date, day: 'Day', exercises: [exercise] })
const strength = (reps: string, fields: Partial<WorkoutExercise> = {}) => result({ sets: [{ weight: '20', reps, done: true }], ...fields })
const cardio = () => result({ sets: [], cardio: { duration: '10', speed: '4', incline: '0', done: true } })

/** ExerciseDetails and Activity use different query adapters but must retain identical source refs. */
function candidatesForBoth(workouts: Workout[]) {
  const canonical = strengthComparisonCandidates(recentPerformances(workouts, target, Infinity, true, observedAt), legacyResultEligible)
  const activity = strengthComparisonCandidates(workoutHistory.forExercise(workouts, target, 'exact', observedAt, legacyResultEligible), legacyResultEligible)
  assert.deepEqual(canonical.map(record => occurrenceKey(record.ref)), activity.map(record => occurrenceKey(record.ref)))
  assert.deepEqual(canonical.map(record => record.exercise), activity.map(record => record.exercise))
  for (const record of [...canonical, ...activity]) assert.equal(workoutHistory.resolve(workouts, record.ref)?.exercise, record.exercise, 'comparison evidence resolves to its original source occurrence')
  return { canonical, activity }
}

test('both detail journeys compare the latest two strength occurrences when newer history is cardio', () => {
  const latestStrength = strength('9'), previousStrength = strength('8')
  const workouts = [workout('2026-01-03', cardio()), workout('2026-01-02', latestStrength), workout('2026-01-01', previousStrength)]
  const before = JSON.stringify(workouts)
  const { canonical, activity } = candidatesForBoth(workouts)
  for (const candidates of [canonical, activity]) {
    assert.deepEqual(candidates.map(record => record.exercise), [latestStrength, previousStrength])
    assert.deepEqual(compareReps(candidates[0].exercise, candidates[1].exercise, legacyResultEligible), { comparable: true, difference: 1 })
    assert.ok(summary(candidates[0].exercise, candidates[1].exercise).includes('1 more total reps'))
  }
  assert.equal(JSON.stringify(workouts), before, 'selecting comparison evidence leaves historical tracking types and snapshots unchanged')
})

test('interleaved cardio does not replace strength evidence or cause an older third strength result to be selected', () => {
  const latest = strength('10'), previous = strength('8'), oldest = strength('7')
  const workouts = [workout('2026-01-01', oldest), workout('2026-01-05', cardio()), workout('2026-01-03', cardio()), workout('2026-01-02', previous), workout('2026-01-04', latest)]
  const { canonical, activity } = candidatesForBoth(workouts)
  for (const candidates of [canonical, activity]) {
    assert.deepEqual(candidates.map(record => record.exercise), [latest, previous])
    assert.deepEqual(compareReps(candidates[0].exercise, candidates[1].exercise, legacyResultEligible), { comparable: true, difference: 2 })
  }
})

test('both queries exclude invalid dates, skipped, future, unfinished and other identities before choosing strength evidence', () => {
  const latest = strength('9', { name: 'Old recorded name' }), previous = strength('8')
  const workouts = [
    workout('2026-01-07', strength('70')),
    workout('2026-01-06', strength('60', { skipped: true })),
    workout('2026-01-06', strength('50', { exerciseId: 'other-machine' })),
    workout('2026-01-06', strength('40', { exerciseId: undefined })),
    workout('invalid date', strength('30')),
    workout('2026-01-06T13:00:00', strength('20')),
    workout('2026-01-06', result({ sets: [], cardio: { ...cardio().cardio!, done: false } })),
    workout('2026-01-05', cardio()), workout('2026-01-04', latest), workout('2026-01-03', previous),
  ]
  const { canonical, activity } = candidatesForBoth(workouts)
  for (const candidates of [canonical, activity]) {
    assert.deepEqual(candidates.map(record => record.exercise), [latest, previous])
    assert.deepEqual(compareReps(candidates[0].exercise, candidates[1].exercise, legacyResultEligible), { comparable: true, difference: 1 })
  }
})

test('nonnumeric strength evidence remains the latest candidate and explains exclusion instead of searching for a favorable pair', () => {
  const latest = strength('unknown'), previous = strength('8'), oldest = strength('7')
  const workouts = [workout('2026-01-05', cardio()), workout('2026-01-04', latest), workout('2026-01-03', cardio()), workout('2026-01-02', previous), workout('2026-01-01', oldest)]
  const { canonical, activity } = candidatesForBoth(workouts)
  for (const candidates of [canonical, activity]) {
    assert.deepEqual(candidates.map(record => record.exercise), [latest, previous])
    assert.deepEqual(compareReps(candidates[0].exercise, candidates[1].exercise, legacyResultEligible), { comparable: false, reason: 'missing-or-invalid' })
    assert.ok(summary(candidates[0].exercise, candidates[1].exercise).includes('A load or rep value is missing or not numeric.'))
  }
})

test('strength candidates retain mismatched counts and finite legacy values without new authoring restrictions', () => {
  const previous = strength('8')
  const mismatch = strength('9', { sets: [...strength('9').sets, ...strength('9').sets] })
  const counts = candidatesForBoth([workout('2026-01-04', cardio()), workout('2026-01-03', mismatch), workout('2026-01-02', previous), workout('2026-01-01', strength('7'))])
  for (const candidates of [counts.canonical, counts.activity]) assert.deepEqual(compareReps(candidates[0].exercise, candidates[1].exercise, legacyResultEligible), { comparable: false, reason: 'set-count' })
  const legacy = (reps: string) => result({ sets: [{ weight: '-20', reps, done: true }] })
  const finite = candidatesForBoth([workout('2026-01-03', cardio()), workout('2026-01-02', legacy('0.5')), workout('2026-01-01', legacy('-0.5'))])
  for (const candidates of [finite.canonical, finite.activity]) assert.deepEqual(compareReps(candidates[0].exercise, candidates[1].exercise, legacyResultEligible), { comparable: true, difference: 1 })
})

test('one eligible strength occurrence never borrows a cardio-only occurrence for rep comparison', () => {
  const onlyStrength = strength('9')
  const { canonical, activity } = candidatesForBoth([workout('2026-01-03', cardio()), workout('2026-01-02', onlyStrength), workout('2026-01-01', cardio())])
  for (const candidates of [canonical, activity]) assert.deepEqual(candidates.map(record => record.exercise), [onlyStrength])
})

test('canonical strength detail has stable setup/history/trends controls and no cardio controls', () => {
  const exercise = { id: 'press-a', name: 'Chest press', equipment: 'Machine A', sets: '', kind: 'strength' as const, video: 'https://example.com/reference' }
  const markup = renderToStaticMarkup(<ExerciseDetails inline exercise={exercise} workouts={[workout('2026-01-01', strength('8'))]} onOpenWorkout={() => {}}/>)
  assert.match(markup, /Library exercise views/)
  for (const tab of ['Setup', 'History', 'Trends']) assert.ok(markup.includes(`>${tab}</button>`))
  assert.doesNotMatch(markup, /Cardio metric|Duration \(min\)|View 0 recorded values|Exercise insights|Return to exercise/)
  assert.match(markup, /target="_blank" rel="noopener noreferrer"/)
  const invalid = renderToStaticMarkup(<ExerciseDetails inline exercise={{ ...exercise, video: 'javascript:alert(1)' }} workouts={[]}/>)
  assert.doesNotMatch(invalid, /href="javascript:|Watch reference/)
})
