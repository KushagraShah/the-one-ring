import { test } from 'node:test'
import assert from 'node:assert/strict'
import { demoWorkoutBackup } from '../src/workout/demo'
import { sampleDays } from '../src/workout/sampleDays'
import { parseBackup } from '../src/workout/backup'
import { libraryBrowseView } from '../src/workout/libraryBrowseView'

test('authored demo taxonomy exposes related variants, independent labels and unclassified entries', () => {
  const backup = demoWorkoutBackup(sampleDays)
  assert.deepEqual(parseBackup(JSON.stringify(backup)), JSON.parse(JSON.stringify(backup)))
  const library = backup.library!
  for (const [muscle, family, names] of [
    ['chest', 'demo-chest-press', ['Chest press', 'Independent-arm chest press']],
    ['back', 'demo-row', ['Seated row', 'Seated cable row']],
    ['biceps', 'demo-biceps-curl', ['Bicep curls', 'Seated machine curl']],
  ] as const) {
    const leaf = libraryBrowseView(library, muscle, family)
    assert.equal(leaf.groups, null)
    assert.deepEqual(leaf.variants.map(exercise => exercise.name).sort(), [...names].sort())
    assert.equal(new Set(leaf.variants.map(exercise => exercise.id)).size, 2)
  }
  const equipment = new Set(library.map(exercise => exercise.classification?.equipment))
  for (const label of ['Basic machine', 'Fancy machine', 'Cable machine', 'Dumbbells']) assert.ok(equipment.has(label))
  const curl = library.find(exercise => exercise.name === 'Bicep curls')!
  assert.deepEqual(curl.classification?.sessions, ['Pull', 'Accessories'])
  assert.deepEqual(curl.classification?.roles, ['Accessory', 'Isolation'])
  assert.notEqual(curl.classification?.familyId, library.find(exercise => exercise.name === 'Hammer curls')?.classification?.familyId)
  assert.ok(library.some(exercise => !exercise.classification))
})

test('demo enrichment preserves supplied identities, tracking and authored metadata without mutating the source', () => {
  const source = structuredClone(sampleDays)
  const press = source[0].exercises[0]
  press.id = '10000000-0000-4000-8000-000000000001'
  press.kind = 'strength'
  press.classification = { muscle: 'Authored muscle', familyId: 'authored-family', familyName: 'Authored family' }
  source[0].exercises.push({ id: '10000000-0000-4000-8000-000000000002', name: 'Unknown demo exercise', equipment: 'Unknown', sets: '', kind: 'cardio' })
  const baseline = structuredClone(source)
  const backup = demoWorkoutBackup(source)
  for (const original of source.flatMap(day => day.exercises)) {
    const entry = backup.library!.find(exercise => exercise.name === original.name)!
    assert.equal(entry.kind, original.kind)
    assert.equal(entry.equipment, original.equipment)
    if (original.id) assert.equal(entry.id, original.id)
    assert.equal(backup.days!.flatMap(day => day.exercises).find(exercise => exercise.name === original.name)?.id, entry.id)
    for (const result of backup.data.workouts.flatMap(workout => workout.exercises).filter(exercise => exercise.name === original.name)) assert.equal(result.exerciseId, entry.id)
  }
  assert.deepEqual(backup.library!.find(exercise => exercise.id === press.id)?.classification, press.classification)
  assert.equal(backup.library!.find(exercise => exercise.name === 'Unknown demo exercise')?.classification, undefined)
  assert.deepEqual(source, baseline)
})
