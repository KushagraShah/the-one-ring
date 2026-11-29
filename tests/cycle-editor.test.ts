import { test } from 'node:test'
import assert from 'node:assert/strict'
import { calculateCycleImpact } from '../src/workout/cycleEditorImpact'
import { advanceRotations, plannedRotation, type Rotation } from '../src/workout/rotations'

const library = ['a', 'b', 'c', 'd'].map(id => ({ id, name: id.toUpperCase(), equipment: `Machine ${id}`, sets: '' }))
const days = [
  { name: 'Push', subtitle: '', exercises: [{ ...library[0], routineSlotId: 'slot-a' }], originalName: 'Push' },
  { name: 'Pull', subtitle: '', exercises: [library[1]], originalName: 'Pull' },
  { name: 'Legs', subtitle: '', exercises: [] },
]
const original: Rotation = { id: 'cycle', name: 'Cycle', primaryDay: 'Push', complementDay: '', days: ['Push'], options: ['a', 'b', 'c'], remainingIds: ['b'] }
const input = { days, rotations: [original], library, original, cycleId: 'cycle', newSlotIds: { Legs: 'slot-new' }, draft: { name: 'Cycle', options: ['c', 'b', 'a', 'd'], days: ['Pull', 'Legs'] } }

test('impact is the exact immutable draft update and preserves out-of-order progress', () => {
  const before = JSON.stringify(input)
  const impact = calculateCycleImpact(input)
  assert.deepEqual(impact.effects.map(effect => effect.kind), ['remove', 'reuse', 'add'])
  assert.deepEqual(impact.remaining, ['b', 'd'])
  assert.ok(impact.result)
  assert.equal(impact.result.days[0].exercises.length, 0)
  assert.equal(impact.result.days[1].exercises[0].id, 'b')
  assert.equal(impact.result.days[2].exercises[0].routineSlotId, 'slot-new')
  assert.equal(impact.result.days[0].originalName, 'Push')
  assert.equal(plannedRotation(impact.result.rotations[0]), 'b')
  assert.deepEqual(impact, calculateCycleImpact(input))
  assert.equal(JSON.stringify(input), before)
})

test('reorder changes next due member without making accounted variants due', () => {
  const group = { ...original, remainingIds: ['b', 'c'] }
  const impact = calculateCycleImpact({ ...input, original: group, rotations: [group], draft: { ...input.draft, days: ['Push'], options: ['c', 'a', 'b'] } })
  assert.deepEqual(impact.remaining, ['c', 'b'])
  assert.equal(plannedRotation(impact.result!.rotations[0]), 'c')
  assert.deepEqual(advanceRotations(impact.result!.rotations, [{ ...library[2], rotationGroupId: 'cycle' }], ['C']), impact.result!.rotations, 'a planned or ordinary replacement result does not count as an explicit cycle selection')
  const afterC = advanceRotations(impact.result!.rotations, [{ ...library[2], rotationGroupId: 'cycle', cycleSelectionId: 'cycle' }], ['C'])
  assert.deepEqual(afterC[0].remainingIds, ['b'])
  assert.equal(plannedRotation(afterC[0]), 'b')
  assert.deepEqual(advanceRotations(afterC, [{ ...library[0], rotationGroupId: 'cycle', cycleSelectionId: 'cycle' }], ['A']), afterC)
  assert.deepEqual(advanceRotations(afterC, [{ ...library[1], rotationGroupId: 'cycle', cycleSelectionId: 'cycle' }], []), afterC)
})

test('removed due members start a disclosed new pass if nothing remains', () => {
  const impact = calculateCycleImpact({ ...input, draft: { name: 'Cycle', days: ['Push'], options: ['a', 'c'] } })
  assert.equal(impact.resetProgress, true)
  assert.deepEqual(impact.remaining, ['a', 'c'])
})

test('conflicts, unavailable members and ambiguous old slots block apply', () => {
  const other: Rotation = { id: 'other', name: 'Other', primaryDay: 'Pull', complementDay: '', options: ['b', 'd'] }
  assert.equal(calculateCycleImpact({ ...input, rotations: [original, other] }).result, undefined)
  assert.equal(calculateCycleImpact({ ...input, draft: { ...input.draft, options: ['a', 'missing'] } }).result, undefined)
  assert.equal(calculateCycleImpact({ ...input, days: [{ ...days[0], exercises: [] }, ...days.slice(1)] }).result, undefined)
})

test('changing the anchor keeps its slot identity and a new cycle requires a slot ID', () => {
  const changed = calculateCycleImpact({ ...input, draft: { name: 'Cycle', options: ['b', 'c'], days: ['Push'] } })
  assert.equal(changed.result!.days[0].exercises[0].id, 'b')
  assert.equal(changed.result!.days[0].exercises[0].routineSlotId, 'slot-a')
  const newCycle = calculateCycleImpact({ ...input, original: undefined, rotations: [], cycleId: 'new', newSlotIds: {}, draft: { name: 'New', options: ['a', 'b'], days: ['Legs'] } })
  assert.equal(newCycle.result, undefined)
})

test('unchanged legacy cycle keeps its effective next member across linked days', () => {
  const legacy: Rotation = { id: 'cycle', name: 'Cycle', primaryDay: 'Push', complementDay: 'Pull', options: ['a', 'b', 'c'], lastPrimaryId: 'a' }
  const impact = calculateCycleImpact({ ...input, original: legacy, rotations: [legacy], draft: { name: 'Cycle', options: [...legacy.options], days: ['Push', 'Pull'] } })
  assert.deepEqual(impact.remaining, ['b', 'c', 'a'])
  assert.equal(plannedRotation(impact.result!.rotations[0]), 'b')
  const afterC = advanceRotations(impact.result!.rotations, [{ ...library[2], rotationGroupId: 'cycle', cycleSelectionId: 'cycle' }], ['C'])
  assert.deepEqual(afterC[0].remainingIds, ['b', 'a'])
  assert.equal(plannedRotation(afterC[0]), 'b')
  assert.equal(legacy.remainingIds, undefined)
})

test('ambiguous name-only slots cannot be silently linked to a cycle', () => {
  const duplicates = [...library, { ...library[0], id: 'other-a' }]
  const ambiguousDays = [{ ...days[0], exercises: [{ name: 'A', equipment: '', sets: '' }] }, ...days.slice(1)]
  const impact = calculateCycleImpact({ ...input, library: duplicates, days: ambiguousDays, draft: { name: 'Cycle', options: ['a', 'b'], days: ['Push'] } })
  assert.equal(impact.result, undefined)
  assert.match(impact.errors.join(' '), /ambiguous|multiple/i)
})
