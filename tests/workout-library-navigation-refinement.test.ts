import { test } from 'node:test'
import assert from 'node:assert/strict'
import { libraryBrowseView } from '../src/workout/libraryBrowseView'
import type { Exercise } from '../src/workout/ExerciseLibrary'

const variant = (name: string, classification?: Exercise['classification']): Exercise => ({ name, equipment: '', sets: '', classification })
const items = [
  variant('Machine curl', { muscle: 'Biceps', secondaryMuscles: ['Forearms', 'BICEPS'], familyId: 'curl-a', familyName: 'Curl' }),
  variant('Dumbbell curl', { muscle: 'BICEPS', familyId: 'curl-a', familyName: 'Curl' }),
  variant('Separate curl family', { muscle: 'Biceps', familyId: 'curl-b', familyName: 'curl' }),
  variant('Unclassified family', { muscle: 'Biceps' }),
  variant('Unclassified variant'),
]

test('browse moves through muscles and durable families to exact variants without merging name collisions', () => {
  const root = libraryBrowseView(items, null, null)
  assert.deepEqual(root.groups?.map(group => [group.key, group.count]), [['biceps', 4], ['forearms', 1], ['', 1]])
  const muscle = libraryBrowseView(items, 'biceps', null)
  assert.equal(muscle.groups?.length, 3)
  const family = libraryBrowseView(items, 'biceps', 'curl-a')
  assert.equal(family.groups, null)
  assert.deepEqual(family.variants.map(exercise => exercise.name), ['Machine curl', 'Dumbbell curl'])
  assert.deepEqual(libraryBrowseView(items, 'forearms', 'curl-a').variants.map(exercise => exercise.name), ['Machine curl'])
  assert.deepEqual(libraryBrowseView(items, 'biceps', 'curl-b').variants.map(exercise => exercise.name), ['Separate curl family'])
})

test('unclassified groups are navigable and a filtered-out path returns to its nearest available parent', () => {
  assert.deepEqual(libraryBrowseView(items, '', '').variants.map(exercise => exercise.name), ['Unclassified variant'])
  assert.deepEqual(libraryBrowseView(items, 'biceps', '').variants.map(exercise => exercise.name), ['Unclassified family'])
  const withoutFamily = libraryBrowseView(items.slice(2), 'biceps', 'curl-a')
  assert.equal(withoutFamily.selectedMuscle?.key, 'biceps')
  assert.equal(withoutFamily.selectedFamily, undefined)
  assert.equal(withoutFamily.groups, withoutFamily.families)
  const withoutMuscle = libraryBrowseView([items[4]], 'biceps', 'curl-a')
  assert.equal(withoutMuscle.groups, withoutMuscle.muscles)
  assert.equal(withoutMuscle.selectedMuscle, undefined)
  assert.deepEqual(libraryBrowseView([], '', '').groups, [])
})

test('browse retains every matching group and variant for pagination beyond forty', () => {
  const many = Array.from({ length: 83 }, (_, index) => variant(`Variant ${index}`, { muscle: 'Back', familyId: 'row', familyName: 'Row' }))
  const leaf = libraryBrowseView(many, 'back', 'row')
  assert.equal(leaf.variants.length, 83)
  assert.deepEqual([0, 1, 2].flatMap(page => leaf.variants.slice(page * 40, (page + 1) * 40)), many)
  const manyFamilies = many.map((exercise, index) => ({ ...exercise, classification: { ...exercise.classification, familyId: `family-${index}` } }))
  assert.equal(libraryBrowseView(manyFamilies, 'back', null).groups?.length, 83)
})
