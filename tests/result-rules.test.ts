import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyRepPattern, evaluateResult, legacyResultEligible, prefillSets, resultConfirmed, resultIssues } from '../src/workout/resultRules'

const set = (reps: string, weight = '', done = false) => ({ reps, weight, done })

test('variable counts prefill and patterns preserve all rows and source values', () => {
  assert.equal(prefillSets().length, 3)
  for (const count of [1, 2, 3, 5]) {
    const original = Array.from({ length: count }, (_, i) => set(String(i + 1), i ? '0' : '', true))
    const copy = prefillSets(original)
    assert.equal(copy.length, count)
    assert.ok(copy.every(row => !row.done))
    assert.equal(resultIssues(copy).length, 0)
    const patterned = applyRepPattern(copy, [12, 10, 8])
    assert.deepEqual(patterned.slice(3), copy.slice(3))
    assert.equal(original[0].done, true)
  }
})

test('authoring reports exact fields; zero load and incline differ from blank', () => {
  assert.equal(evaluateResult([])[0].field, 'sets')
  assert.deepEqual(evaluateResult([set('0', '-1'), set('1.5', 'bad')]).map(i => [i.field, i.index]), [['weight', 0], ['reps', 0], ['weight', 1], ['reps', 1]])
  assert.equal(evaluateResult([set('1', '0'), set('2', '')]).length, 0)
  assert.deepEqual(evaluateResult([], { duration: '0', speed: '-1', incline: '0', done: false }).map(i => i.field), ['duration', 'speed'])
  assert.equal(evaluateResult([], { duration: '1', speed: '', incline: '0', done: false }).length, 0)
})

test('legacy correction preserves untouched invalid text but validates changed fields', () => {
  const baseline = { sets: [set('unknown', 'bodyweight', true), set('0', '0', true)] }
  assert.equal(evaluateResult(baseline.sets, undefined, baseline).length, 0)
  assert.deepEqual(evaluateResult([set('bad', 'bodyweight'), baseline.sets[1]], undefined, baseline).map(i => i.field), ['reps'])
  const cardio = { duration: 'old', speed: '', incline: '0', done: true }
  assert.equal(evaluateResult([], cardio, { sets: [], cardio }).length, 0)
  assert.equal(evaluateResult([], { ...cardio, duration: '0' }, { sets: [], cardio })[0].field, 'duration')
})

test('confirmation and historical eligibility do not confuse authoring with stored evidence', () => {
  assert.equal(resultConfirmed([]), false)
  assert.equal(resultConfirmed([set('1', '', true)]), true)
  assert.equal(resultConfirmed([set('1', '', true), set('2')]), false)
  assert.equal(legacyResultEligible({ name: 'Old', sets: [set('unknown')], skipped: false }), true)
  assert.equal(legacyResultEligible({ name: 'Old', sets: [set('1')], skipped: true }), false)
})
