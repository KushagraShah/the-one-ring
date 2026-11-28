import { test } from 'node:test'
import assert from 'node:assert/strict'
import { restoreHistoricalCardio, restoreHistoricalSet } from '../src/workout/ResultEditor'
import { correctedResult, resultCorrectionDirty } from '../src/workout/WorkoutReview'
import { cycleDraftEqual } from '../src/workout/CycleEditor'
import { calculateCycleImpact, type CycleEditorDraft } from '../src/workout/cycleEditorImpact'
import { evaluateResult, resultConfirmed } from '../src/workout/resultRules'
import { plannedRotation, rotationDays, type Rotation } from '../src/workout/rotations'
import type { CardioEntry, SetEntry, WorkoutExercise } from '../src/workout/WorkoutSession'

const row = (weight: string, reps: string, done = true): SetEntry => ({ weight, reps, done })
const cardio: CardioEntry = { duration: '10', speed: '0', incline: '', done: true }
const result = (): WorkoutExercise => ({ name: 'Imported press', skipped: false, sets: [row('20', '8', false), row('bodyweight', 'unknown')], cardio: { ...cardio, duration: 'raw unfinished value', done: false } })

test('historical strength dirty baseline ignores transient flags but distinguishes every authored field and row order', () => {
  const exercise = result()
  const reverted = exercise.sets.map(set => ({ ...set, done: false }))
  assert.equal(resultCorrectionDirty(exercise, reverted, exercise.cardio, ''), false)
  assert.equal(resultCorrectionDirty(exercise, [{ ...reverted[0], reps: '9' }, reverted[1]], exercise.cardio, ''), true)
  assert.equal(resultCorrectionDirty(exercise, [{ ...reverted[0], weight: '20.0' }, reverted[1]], exercise.cardio, ''), true, 'numeric equivalence does not erase authored text changes')
  assert.equal(resultCorrectionDirty(exercise, reverted, exercise.cardio, 'note'), true)
  assert.equal(resultCorrectionDirty(exercise, reverted.slice(1), exercise.cardio, ''), true)
  assert.equal(resultCorrectionDirty(exercise, [...reverted, row('', '', false)], exercise.cardio, ''), true)
  assert.equal(resultCorrectionDirty(exercise, [...reverted].reverse(), exercise.cardio, ''), true)
})

test('fully reverted strength save preserves original raw objects, legacy flags and absent note', () => {
  const exercise = result()
  const before = JSON.stringify(exercise)
  const reverted = exercise.sets.map(set => ({ ...set, done: false }))
  const saved = correctedResult(exercise, reverted, { ...exercise.cardio!, done: true }, '')
  assert.equal(saved, exercise)
  assert.equal(saved.sets[0].done, false)
  assert.equal(saved.cardio?.done, false)
  assert.equal(Object.hasOwn(saved, 'note'), false)
  assert.equal(JSON.stringify(exercise), before)
})

test('row edits restore only their own historical reference once both values revert', () => {
  for (const original of [row('20', '8', false), row('bodyweight', 'unknown')]) {
    const changed = restoreHistoricalSet({ ...original, reps: '9', done: false }, original)
    assert.notEqual(changed, original)
    const partlyReverted = restoreHistoricalSet({ ...changed, weight: '30', reps: original.reps }, original)
    assert.notEqual(partlyReverted, original)
    const restored = restoreHistoricalSet({ ...partlyReverted, weight: original.weight }, original)
    assert.equal(restored, original)
    assert.equal(restored.done, original.done)
  }
})

test('reverted row retains unfinished flags when another field is genuinely corrected and confirmed', () => {
  const exercise = result()
  const original = exercise.sets[0]
  const restored = restoreHistoricalSet({ ...original, done: false }, original)
  const changed = { ...exercise.sets[1], reps: '9', done: false }
  const saved = correctedResult(exercise, [restored, changed], exercise.cardio, 'Corrected note')
  assert.equal(saved.sets[0], original)
  assert.equal(saved.sets[0].done, false)
  assert.equal(saved.sets[1].done, true)
  assert.equal(saved.cardio, exercise.cardio)
  assert.equal(saved.note, 'Corrected note')
  assert.equal(resultConfirmed([changed]), false, 'edited values stay unconfirmed before Save')
  assert.equal(resultConfirmed([saved.sets[1]]), true)
})

test('removed rows do not transfer grandfathered numeric values to newly added rows or surviving positions', () => {
  const removed = row('10', '8'), retained = row('bodyweight', 'unknown', false)
  const restored = restoreHistoricalSet({ ...retained, done: true }, retained)
  assert.equal(restored, retained)
  assert.deepEqual(evaluateResult([restored], undefined, { sets: [retained] }), [])
  const added = restoreHistoricalSet({ ...removed, weight: 'bad', reps: 'unknown', done: false })
  assert.deepEqual(evaluateResult([restored, added], undefined, { sets: [retained, undefined] }).map(issue => [issue.index, issue.field]), [[1, 'weight'], [1, 'reps']])
  assert.deepEqual(evaluateResult([{ ...restored, reps: 'new invalid' }], undefined, { sets: [retained] }).map(issue => issue.field), ['reps'])
})

test('cardio reversion clears authored dirt and restores the original confirmed object only after all fields revert', () => {
  const exercise: WorkoutExercise = { name: 'Bike', skipped: false, sets: [], cardio }
  for (const field of ['duration', 'speed', 'incline'] as const) {
    const changed = restoreHistoricalCardio({ ...cardio, [field]: '15', done: false }, cardio)
    assert.equal(resultCorrectionDirty(exercise, [], changed, ''), true)
    assert.equal(resultConfirmed([], changed), false)
    const reverted = restoreHistoricalCardio({ ...changed, [field]: cardio[field] }, cardio)
    assert.equal(reverted, cardio)
    assert.equal(resultCorrectionDirty(exercise, [], reverted, ''), false)
    assert.equal(correctedResult(exercise, [], reverted, ''), exercise)
  }
  const changed = restoreHistoricalCardio({ ...cardio, duration: '12', speed: '5', done: false }, cardio)
  assert.notEqual(restoreHistoricalCardio({ ...changed, duration: '10' }, cardio), cardio)
  const saved = correctedResult(exercise, [], changed, '')
  assert.equal(saved.cardio?.done, true)
  assert.equal(saved.cardio?.duration, '12')
})

test('new logs cannot restore confirmation or inherit legacy validation without a historical baseline', () => {
  const set = row('-1', '0', false)
  assert.equal(restoreHistoricalSet(set), set)
  assert.deepEqual(evaluateResult([set]).map(issue => issue.field), ['weight', 'reps'])
  const entry = { ...cardio, duration: '0', done: false }
  assert.equal(restoreHistoricalCardio(entry), entry)
  assert.deepEqual(evaluateResult([], entry).map(issue => issue.field), ['duration'])
})

const baseline: CycleEditorDraft = { name: 'Press cycle', options: ['a', 'b', 'c'], days: ['Upper', 'Lower'] }
test('cycle dirty baseline includes exact name, ordered members, linked anchors and membership', () => {
  assert.equal(cycleDraftEqual(structuredClone(baseline), baseline), true)
  for (const changes of [
    { name: 'Changed' }, { name: 'Press cycle ' }, { options: ['b', 'a', 'c'] }, { options: ['a', 'b'] },
    { options: ['a', 'b', 'c', ''] }, { options: ['a', 'b', 'd'] }, { days: ['Lower', 'Upper'] },
    { days: ['Upper'] }, { days: ['Upper', 'Lower', 'Legs'] },
  ]) assert.equal(cycleDraftEqual({ ...baseline, ...changes }, baseline), false, JSON.stringify(changes))
  const reverted = { name: 'Temporary', options: ['b', 'a', 'c', ''], days: ['Lower'] }
  reverted.name = baseline.name; reverted.options = [...baseline.options]; reverted.days = [...baseline.days]
  assert.equal(cycleDraftEqual(reverted, baseline), true)
})

test('untouched create baselines are clean despite incomplete validation and become clean again on full reversion', () => {
  for (const initial of [{ name: '', options: ['', ''], days: [] }, { name: '', options: ['a', ''], days: ['Upper'] }]) {
    assert.equal(cycleDraftEqual(structuredClone(initial), initial), true)
    assert.equal(cycleDraftEqual({ ...initial, name: 'New cycle' }, initial), false)
    assert.equal(cycleDraftEqual({ ...initial, options: ['a', 'b'] }, initial), false)
    assert.equal(cycleDraftEqual({ ...initial, days: [] }, initial), initial.days.length === 0)
  }
})

test('reverted cycle authored state remains clean without changing legacy effective progress on Apply', () => {
  const library = ['a', 'b', 'c'].map(id => ({ id, name: id, equipment: '', sets: '' }))
  const days = ['Upper', 'Lower'].map(name => ({ name, subtitle: '', exercises: [{ ...library[0], routineSlotId: name }] }))
  const original: Rotation = { id: 'cycle', name: baseline.name, primaryDay: 'Upper', complementDay: 'Lower', options: [...baseline.options], lastPrimaryId: 'a' }
  const before = JSON.stringify(original)
  const opening = { name: original.name, options: [...original.options], days: [...rotationDays(original)] }
  const reverted = structuredClone(opening)
  assert.equal(cycleDraftEqual(reverted, opening), true)
  const impact = calculateCycleImpact({ days, library, original, rotations: [original], cycleId: original.id, newSlotIds: {}, draft: reverted })
  assert.deepEqual(impact.errors, [])
  assert.equal(plannedRotation(impact.result!.rotations[0]), 'b')
  assert.deepEqual(impact.remaining, ['b', 'c', 'a'])
  assert.equal(JSON.stringify(original), before)
})
