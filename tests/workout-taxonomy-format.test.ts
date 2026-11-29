import { test } from 'node:test'
import assert from 'node:assert/strict'
import { exerciseMatches } from '../src/workout/classification'
import { parseBackup, type Backup } from '../src/workout/backup'
import { workspaceDocuments, workspaceFromRecords } from '../src/workout/workspace'
import type { StoredDocument } from '../src/workout/documents'

const exercise = { id: '10000000-0000-4000-8000-000000000001', name: 'Seated curl', equipment: 'Seat 4', sets: '3', classification: { kind: 'strength' as const, muscle: 'Biceps', secondaryMuscles: ['Forearms'], familyId: 'family-1', familyName: 'Curl', equipment: 'Fancy machine', sessions: ['Pull', 'Accessories'], roles: ['Accessory', 'Isolation'] } }
const days = [{ name: 'Pull', subtitle: '', exercises: [exercise] }]
const snapshot: Backup = { version: 3, data: { completed: [], workouts: [], session: null }, warmupItems: [], days, library: [exercise], routines: { active: 'initial', routines: [{ id: 'initial', name: 'Main', days, completed: [] }] } }

test('structured facets survive backup and cloud round trips and search', () => {
  for (const term of ['FOREARMS', 'curl', 'fancy machine', 'accessories', 'isolation']) assert.equal(exerciseMatches(exercise, term), true)
  const backup = parseBackup(JSON.stringify(snapshot))
  const records: Record<string, StoredDocument> = Object.fromEntries(workspaceDocuments(backup).map(doc => [`${doc.kind}/${doc.id}`, { ...doc, revision: 1, generation: 0, dirty: false }]))
  assert.deepEqual(workspaceFromRecords(records).library, [exercise])
  const settings = Object.values(records).find(record => record.kind === 'settings')!
  assert.equal(settings.body?.historyFormat, 4)
  settings.body!.historyFormat = 3
  assert.throws(() => workspaceFromRecords(records), /incompatible/i)
  settings.body!.historyFormat = 5
  assert.throws(() => workspaceFromRecords(records), /update required/i)
})

test('older backups and malformed structured metadata are rejected', () => {
  assert.throws(() => parseBackup(JSON.stringify({ ...snapshot, version: 2 })), /incompatible/i)
  assert.throws(() => parseBackup(JSON.stringify({ ...snapshot, library: [{ ...exercise, classification: { ...exercise.classification, roles: [1] } }] })), /invalid/i)
  assert.throws(() => parseBackup(JSON.stringify({ ...snapshot, library: [{ ...exercise, classification: { familyId: 'orphan' } }] })), /invalid/i)
})
