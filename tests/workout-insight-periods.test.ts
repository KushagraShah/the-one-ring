import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chartSample, chartY, inInsightPeriod, insightDateLabel } from '../src/workout/insightPeriods'
import { workoutInsights } from '../src/workout/Insights'
import type { Workout } from '../src/workout/WorkoutSession'
import { createHistorySelectors } from '../src/workout/historySelectors'
import { legacyResultEligible } from '../src/workout/resultRules'

test('periods use local days, precise as-of cutoff and adjacent windows', () => {
  const now = new Date(2026, 2, 10, 12)
  assert.equal(inInsightPeriod('2026-03-10', 2, now), true)
  assert.equal(inInsightPeriod('2026-03-09', 2, now), true)
  assert.equal(inInsightPeriod('2026-03-08', 2, now), false)
  assert.equal(inInsightPeriod('2026-03-08', 2, now, 2), true)
  assert.equal(inInsightPeriod(new Date(2026, 2, 10, 13).toISOString(), Infinity, now), false)
  assert.equal(inInsightPeriod('2026-03-11', Infinity, now), false)
  assert.equal(inInsightPeriod('invalid', Infinity, now), false)
  assert.equal(insightDateLabel('2026-03-09'), new Date(2026, 2, 9).toLocaleDateString())
})

test('summaries count eligible results and keep IDs separate from legacy names', () => {
  const result = (exerciseId: string | undefined, name: string, skipped = false) => ({ exerciseId, name, skipped, sets: [{ weight: '', reps: '8', done: true }] })
  const workouts = [
    { date: '2026-03-10', day: 'A', exercises: [result('legacy:X', 'Machine'), result(undefined, 'X'), result('two', 'Machine'), result('skip', 'Skipped', true)] },
    { date: '2026-03-11', day: 'B', exercises: [result('future', 'Future')] },
    { date: '2026-03-08', day: 'A', exercises: [result('two', 'Machine')] },
  ] as Workout[]
  const now = new Date(2026, 2, 10, 12)
  const current = workoutInsights(workouts, 2, now)
  assert.deepEqual([current.sessions, current.days, current.results, current.exercises], [1, 1, 3, 3])
  const evidence = createHistorySelectors().derived(workouts, now, legacyResultEligible).filter(record => inInsightPeriod(record.workout.date, 2, now))
  assert.equal(evidence.length, current.results)
  assert.equal(new Set(evidence.map(record => record.ref.workoutKey)).size, current.sessions)
  assert.deepEqual(evidence.map(record => record.ref.resultIndex), [0, 1, 2])
  assert.equal(workoutInsights(workouts, 2, now, 2).sessions, 1)
})

test('chart output stays bounded and finite even for extreme finite values', () => {
  const values = Array.from({ length: 1000 }, (_, i) => i)
  const sample = chartSample(values)
  assert.equal(sample.length, 25)
  assert.equal(sample[0], 0)
  assert.equal(sample.at(-1), 999)
  assert.ok(Number.isFinite(chartY(0, -Number.MAX_VALUE, Number.MAX_VALUE)))
  assert.ok(Number.isFinite(chartY(Number.MAX_VALUE, Number.MAX_VALUE, Number.MAX_VALUE)))
})

test('chart sampling preserves chronological endpoints and exact source identities without changing evidence', () => {
  for (const count of [0, 1, 4, 25, 26, 1000]) {
    const points = Array.from({ length: count }, (_, index) => ({ index, ref: { resultIndex: index } }))
    const original = [...points]
    const sample = chartSample(points)
    assert.equal(sample.length, Math.min(count, 25))
    assert.deepEqual(points, original, 'sampling leaves the complete evidence unchanged')
    assert.equal(new Set(sample).size, sample.length, 'a source occurrence appears at most once')
    for (let index = 0; index < sample.length; index++) {
      assert.equal(sample[index], points[sample[index].index], 'sample retains the exact source object')
      if (index) assert.ok(sample[index].index > sample[index - 1].index)
    }
    if (count) {
      assert.equal(sample[0], points[0])
      assert.equal(sample.at(-1), points.at(-1))
    }
  }
})
