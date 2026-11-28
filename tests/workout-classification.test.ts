import { test } from 'node:test'
import assert from 'node:assert/strict'
import { classificationLabel, duplicateCandidates, exerciseMatches, uniqueLabels } from '../src/workout/classification'
import { parseBackup, type Backup } from '../src/workout/backup'
import { prepareRestore } from '../src/workout/restore'
import { workspaceDocuments, workspaceFromRecords } from '../src/workout/workspace'
import type { StoredDocument } from '../src/workout/documents'

const exercise = { id: '10000000-0000-4000-8000-000000000001', name: 'Press A', equipment: 'Custom machine', sets: '3', tags: ['Chest', 'chest'], classification: { muscle: 'Chest', form: 'Press', equipment: 'Machine' } }
const slot = { ...exercise, routineSlotId: 'slot', rotationGroupId: 'cycle' }
const days = [{ name: 'Push', subtitle: '', exercises: [slot] }]
const snapshot: Backup = { version: 1, data: { completed: [], workouts: [{ id: '20000000-0000-4000-8000-000000000001', day: 'Push', date: '2026-01-01', exercises: [{ name: 'Old unresolved', sets: [], skipped: true }] }], session: null }, warmupItems: [], days, library: [exercise], routines: { active: 'initial', routines: [{ id: 'initial', name: 'Main', days, completed: [], rotations: [{ id: 'cycle', name: 'Cycle', primaryDay: 'Push', complementDay: 'Push', options: ['a', 'b'], remainingIds: ['b'] }] }] } }

test('optional classification survives backup, restore and online projection without rewriting snapshots', () => {
  const parsed = parseBackup(JSON.stringify(snapshot))
  const restored = prepareRestore(parsed, days)
  const records: Record<string, StoredDocument> = Object.fromEntries(workspaceDocuments(restored).map(doc => [`${doc.kind}/${doc.id}`, { ...doc, revision: 1, generation: 0, dirty: false }]))
  const roundTrip = workspaceFromRecords(records)
  assert.deepEqual(roundTrip.library, snapshot.library)
  assert.deepEqual(roundTrip.days, days)
  assert.deepEqual(roundTrip.data.workouts, snapshot.data.workouts)
  assert.deepEqual(roundTrip.routines?.routines[0].rotations, snapshot.routines?.routines[0].rotations)
  assert.equal(classificationLabel({ name: 'Legacy', equipment: '', sets: '' }, 'muscle'), 'Unclassified')
  assert.throws(() => parseBackup(JSON.stringify({ ...snapshot, library: [{ ...exercise, classification: { muscle: 42 } }] })))
})

test('labels compare case-insensitively without changing raw source labels or identities', () => {
  assert.deepEqual(uniqueLabels([' Chest ', 'chest', 'Back']), ['Chest', 'Back'])
  assert.equal(exerciseMatches(exercise, 'machine'), true)
  assert.equal(exerciseMatches(exercise, 'PRESS'), true)
  const other = { ...exercise, id: 'other', name: 'Press B' }
  assert.deepEqual(duplicateCandidates(exercise, [exercise, other]), [other])
  assert.deepEqual(exercise.tags, ['Chest', 'chest'])
})

test('backup versions and cloud markers fail closed on unsupported future formats', () => {
  const v2 = { ...snapshot, version: 2 as const }
  assert.deepEqual(prepareRestore(parseBackup(JSON.stringify(v2)), days).library, snapshot.library)
  assert.equal(prepareRestore(parseBackup(JSON.stringify(snapshot)), days).version, 1)
  assert.throws(() => parseBackup(JSON.stringify({ ...snapshot, version: 3 })))
  const records: Record<string, StoredDocument> = Object.fromEntries(workspaceDocuments(v2).map(doc => [`${doc.kind}/${doc.id}`, { ...doc, revision: 1, generation: 0, dirty: false }]))
  const settings = Object.values(records).find(record => record.kind === 'settings')!
  assert.equal(settings.body?.historyFormat, 3)
  settings.body!.historyFormat = 4
  assert.throws(() => workspaceFromRecords(records), /update required/i)
  settings.body!.historyFormat = 'unknown'
  assert.throws(() => workspaceFromRecords(records), /invalid/i)
  settings.body!.historyFormat = 2
  assert.equal(workspaceFromRecords(records).version, 2)
})
