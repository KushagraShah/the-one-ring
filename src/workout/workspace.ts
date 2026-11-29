import { backupFromOwnedJson, parseBackup, type Backup } from './backup'
import type { Document, StoredDocument } from './documents'

const settingsId = '00000000-0000-4000-8000-000000000001'
const sessionId = '00000000-0000-4000-8000-000000000002'
const legacyRoutineId = '00000000-0000-4000-8000-000000000003'
export const WORKOUT_HISTORY_FORMAT = 4
/** The workspace gate can distinguish a format mismatch from a connection error. */
export class WorkoutFormatError extends Error {
  constructor(message: string) { super(message); this.name = 'WorkoutFormatError' }
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const doc = (kind: Document['kind'], id: string, body: Record<string, unknown>, detach: boolean): Document => {
  if (!uuid.test(id)) throw new Error(`Cannot sync ${kind}: missing stable ID.`)
  // A body-level toJSON receives the root key in the public path; retain that behavior if supplied.
  return { kind, id, body: detach || typeof body.toJSON === 'function' ? JSON.parse(JSON.stringify(body)) : body, deleted: false }
}

function projectWorkspace(snapshot: Backup, detach: boolean): Document[] {
  if (!snapshot.routines || !snapshot.library) throw new Error('Workspace is missing routines or the exercise library.')
  const docs: Document[] = [doc('settings', settingsId, { active: snapshot.routines.active, warmupItems: snapshot.warmupItems, historyFormat: WORKOUT_HISTORY_FORMAT }, detach)]
  for (const exercise of snapshot.library) docs.push(doc('exercise', exercise.id || '', exercise, detach))
  for (const routine of snapshot.routines.routines) docs.push(doc('routine', routine.id === 'initial' ? legacyRoutineId : routine.id, routine, detach))
  for (const workout of snapshot.data.workouts) docs.push(doc('workout', workout.id || '', workout, detach))
  if (snapshot.data.session) docs.push(doc('session', sessionId, { session: snapshot.data.session }, detach))
  const keys = docs.map(item => `${item.kind}/${item.id}`)
  if (new Set(keys).size !== keys.length) throw new Error('Workspace contains duplicate IDs.')
  return docs
}

/** Split a local workspace into detached, JSON-normalized records for restore and legacy callers. */
export function workspaceDocuments(snapshot: Backup): Document[] {
  return projectWorkspace(snapshot, true)
}

/** Capture an immutable JSON snapshot synchronously without cloning each body before serialization. */
export function serializeWorkspace(snapshot: Backup): string {
  return JSON.stringify(projectWorkspace(snapshot, false))
}

function decodeWorkspace(records: Record<string, StoredDocument>, decode: (value: unknown) => Backup): Backup {
  const visible = Object.values(records).filter(record => !record.deleted)
  for (const record of visible.filter(item => item.kind === 'settings')) {
    const marker = record.body?.historyFormat
    if (marker === undefined) throw new WorkoutFormatError('Incompatible cloud workout format: this workspace uses an older format. No data was changed. Use the previous app to export a backup; conversion and import require a separate task.')
    const format = typeof marker === 'number' ? marker : typeof marker === 'string' && /^[0-9]{1,4}$/.test(marker) ? Number(marker) : NaN
    if (!Number.isSafeInteger(format) || format < 1) throw new Error('Cloud workout format is invalid.')
    if (format > WORKOUT_HISTORY_FORMAT) throw new WorkoutFormatError('App update required to read this workout workspace. No data was changed; update the app and try again.')
    if (format < WORKOUT_HISTORY_FORMAT) throw new WorkoutFormatError('Incompatible cloud workout format: this workspace uses an older format. No data was changed. Use the previous app to export a backup; conversion and import require a separate task.')
  }
  const settings = visible.find(record => record.kind === 'settings' && record.id === settingsId)?.body
  if (!settings || typeof settings.active !== 'string' || !Array.isArray(settings.warmupItems)) throw new Error('Cloud workspace has no valid settings record.')
  const routines = visible.filter(record => record.kind === 'routine').map(record => record.body)
  const active = routines.find(routine => routine?.id === settings.active)
  if (!active) throw new Error('Cloud workspace is missing its active routine.')
  const workouts = visible.filter(record => record.kind === 'workout').map(record => record.body).sort((a, b) => String(b?.date || '').localeCompare(String(a?.date || '')))
  const session = visible.find(record => record.kind === 'session' && record.id === sessionId)?.body?.session || null
  return decode({ version: 3, data: { completed: active.completed, skippedDays: active.skippedDays || [], workouts, session }, warmupItems: settings.warmupItems, days: active.days, library: visible.filter(record => record.kind === 'exercise').map(record => record.body), routines: { active: settings.active, routines } })
}

/** Decode a detached, JSON-normalized projection before replacing any local state. */
export function workspaceFromRecords(records: Record<string, StoredDocument>): Backup {
  return decodeWorkspace(records, value => parseBackup(JSON.stringify(value)))
}

/** Internal: consume exclusively owned, normalized records from the configured RPC client. */
export function workspaceFromOwnedRecords(records: Record<string, StoredDocument>): Backup {
  return decodeWorkspace(records, backupFromOwnedJson)
}
