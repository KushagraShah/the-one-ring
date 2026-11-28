import { test } from 'node:test'
import assert from 'node:assert/strict'
import { describeCycleDay, mapCycleDays, moveItem, rebaseRoutine, replaceRoutineSlot, routineEqual } from '../src/workout/routineDraft'

test('replacing a middle slot retains authored slot settings through serialization', () => {
  const slot = { id: 'old', name: 'Old', equipment: '', sets: '5', alternatives: ['Alternative'], routineSlotId: 'slot' }
  const replacement = { id: 'new', name: 'New', equipment: 'Machine', sets: '3', alternatives: ['Library default'] }
  const plan = [slot, replaceRoutineSlot(slot, replacement), slot]
  const restored = JSON.parse(JSON.stringify(plan))
  assert.deepEqual(restored[1], { ...replacement, sets: '5', alternatives: ['Alternative'], routineSlotId: 'slot' })
  assert.equal(restored[0].id, 'old')
  assert.equal(restored[2].id, 'old')
})

test('renaming and removing days preserves the remaining cycle progress', () => {
  const names = { Push: 'Upper', Pull: 'Pull', Legs: null }
  assert.deepEqual(mapCycleDays(['Push', 'Legs', 'Pull'], names), ['Upper', 'Pull'])
  assert.deepEqual(mapCycleDays(['Push'], names), ['Upper'])
  assert.deepEqual(mapCycleDays(['Legacy'], names), ['Legacy'])
})

test('cycle day explanations distinguish reuse, additions and removals', () => {
  assert.equal(describeCycleDay(true, false, 'Curls'), 'Will use existing Curls slot')
  assert.equal(describeCycleDay(true, false), 'Will add a new cycle slot')
  assert.equal(describeCycleDay(true, true), 'Already uses this cycle')
  assert.equal(describeCycleDay(false, true), 'Will remove this cycle slot')
  assert.equal(describeCycleDay(false, false), 'Not included')
})

test('reordering keeps slot identities without mutating the saved order', () => {
  const saved = [{ name: 'Press' }, { name: 'Cycle', rotationGroupId: 'cycle' }, { name: 'Row' }]
  const moved = moveItem(saved, 1, -1)
  assert.deepEqual(moved.map(item => item.name), ['Cycle', 'Press', 'Row'])
  assert.equal(moved[0].rotationGroupId, 'cycle')
  assert.deepEqual(saved.map(item => item.name), ['Press', 'Cycle', 'Row'])
  assert.equal(moveItem(saved, 0, -1), saved)
  assert.equal(moveItem(saved, 2, 1), saved)
})

test('metadata-only updates rebase drafts without losing authored order or slot settings', () => {
  const a = { id: 'a', name: 'Press', equipment: 'Old', sets: '3', note: 'old' }
  const b = { id: 'b', name: 'Row', equipment: '', sets: '3' }
  const baseline = { days: [{ id: 'day', name: 'Push', subtitle: '', exercises: [{ ...a, sets: '5', routineSlotId: 'one', alternatives: ['Row'] }, { ...b, routineSlotId: 'two' }] }], rotations: [] }
  const updatedA = { ...a, name: 'New press', equipment: 'New', note: 'updated' }
  const current = { days: [{ ...baseline.days[0], exercises: [{ ...updatedA, sets: '5', routineSlotId: 'one', alternatives: ['Row'] }, baseline.days[0].exercises[1]] }], rotations: [] }
  const draft = [{ ...baseline.days[0], name: 'Upper', originalName: 'Push', exercises: [...baseline.days[0].exercises].reverse() }]
  const result = rebaseRoutine(baseline, current, draft, [a, b], [updatedA, b])!
  assert.equal(result.draft[0].name, 'Upper')
  assert.deepEqual(result.draft[0].exercises.map(item => item.routineSlotId), ['two', 'one'])
  assert.equal(result.draft[0].exercises[1].name, 'New press')
  assert.equal(result.draft[0].exercises[1].note, 'updated')
  assert.equal(result.draft[0].exercises[1].sets, '5')
  assert.ok(routineEqual(JSON.parse(result.baseline), current))
  assert.ok(routineEqual({ x: 1, y: undefined }, { x: 1 }))
})

test('rebase refuses saved plan, slot and cycle changes', () => {
  const exercise = { id: 'a', name: 'Press', equipment: '', sets: '3', routineSlotId: 'slot' }
  const plan = { days: [{ id: 'day', name: 'Push', subtitle: '', exercises: [exercise] }], rotations: [] }
  assert.equal(rebaseRoutine(plan, { ...plan, days: [{ ...plan.days[0], name: 'Changed' }] }, plan.days, [exercise], [exercise]), null)
  assert.equal(rebaseRoutine(plan, { ...plan, days: [{ ...plan.days[0], exercises: [{ ...exercise, sets: '4' }] }] }, plan.days, [exercise], [exercise]), null)
  const rotations = [{ id: 'c', name: 'Cycle', primaryDay: 'Push', complementDay: '', options: ['a', 'b'], remainingIds: ['b'] }]
  assert.equal(rebaseRoutine(plan, { ...plan, rotations }, plan.days, [exercise], [exercise]), null)
})

test('routine dirty comparison clears when authored changes are reverted', () => {
  const original = { days: [{ id: 'day', name: 'Push', subtitle: '', exercises: [] }], rotations: [] }
  const edited = { ...original, days: [{ ...original.days[0], name: 'Upper' }] }
  const reverted = { rotations: [], days: [{ exercises: [], subtitle: '', name: 'Push', id: 'day' }] }
  assert.equal(routineEqual(edited, original), false)
  assert.equal(routineEqual(reverted, original), true)
})
