import { test } from 'node:test'
import assert from 'node:assert/strict'
import { familyGroups, inMuscle, muscleGroups } from '../src/workout/libraryBrowse'

test('browse respects multiple muscles, explicit family identity, collisions and unclassified', () => {
  const items = [
    { name: 'A', equipment: '', sets: '', classification: { muscle: 'Arms', secondaryMuscles: ['arms', 'Back'], familyId: 'one', familyName: 'Curl' } },
    { name: 'B', equipment: '', sets: '', classification: { muscle: 'ARMS', familyId: 'two', familyName: 'curl' } },
    { name: 'C', equipment: '', sets: '' },
  ]
  assert.deepEqual(muscleGroups(items).map(({ key, count }) => [key, count]), [['arms', 2], ['back', 1], ['', 1]])
  assert.deepEqual(new Set(familyGroups(items.filter(item => inMuscle(item, 'arms'))).map(group => group.key)), new Set(['one', 'two']))
  assert.equal(inMuscle(items[0], 'back'), true)
  assert.equal(inMuscle(items[2], ''), true)
  assert.deepEqual(familyGroups([items[2]])[0], { key: '', label: 'Unclassified', count: 1 })
})
