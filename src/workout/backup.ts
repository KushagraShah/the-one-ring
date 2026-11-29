import type { Exercise } from './ExerciseLibrary'
import type { Session, Workout } from './WorkoutSession'
import type { Rotation } from './rotations'
import { WORKSPACE_LIMIT, utf8Bytes } from '../backupLimits'
import { parseWorkoutDate } from './workoutDates'

type Day = { id?: string; name: string; subtitle: string; exercises: Exercise[] }
export type CycleEvent = { id: string; at: string; type: 'completed' | 'skipped' | 'reset' | 'rollover'; day?: string; workoutId?: string; routineName?: string; daysSnapshot?: { id?: string; name: string }[]; completedBefore?: string[]; skippedBefore?: string[] }
type Routine = { id: string; name: string; days: Day[]; completed: string[]; skippedDays?: string[]; rotations?: Rotation[]; cycleHistory?: CycleEvent[] }
export type Backup = { version: 1 | 2 | 3; data: { completed: string[]; skippedDays?: string[]; workouts: Workout[]; session: Session | null }; warmupItems: string[]; days?: Day[]; library?: Exercise[]; routines?: { active: string; routines: Routine[] } }

const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const text = (v: unknown): v is string => typeof v === 'string'
const optText = (v: unknown) => v === undefined || text(v)
const optionalDate = (v: unknown, precision: 'day' | 'instant') => v === undefined || (text(v) && parseWorkoutDate(v).precision === precision)
const selectionMetadata = (v: Record<string, unknown>) => optText(v.cycleSelectionId) && optText(v.cycleSelectionAt) && (v.cycleSelectionAt === undefined || (text(v.cycleSelectionId) && text(v.cycleSelectionAt) && Number.isFinite(Date.parse(v.cycleSelectionAt))))
const safeLink = (v: unknown) => { if (v === undefined || v === '') return true; if (!text(v)) return false; try { return ['http:', 'https:'].includes(new URL(v).protocol) } catch { return false } }
const strings = (v: unknown) => Array.isArray(v) && v.every(text)
const arrayOf = (v: unknown, fn: (x: unknown) => boolean) => Array.isArray(v) && v.every(fn)
const exercise = (v: unknown) => obj(v) && selectionMetadata(v) && text(v.name) && text(v.equipment) && text(v.sets) && optText(v.id) && optText(v.note) && optText(v.instructions) && safeLink(v.video) && optText(v.sessionSlotId) && (v.sessionSource === undefined || ['planned', 'cycle', 'substitution', 'extra'].includes(String(v.sessionSource))) && (v.tags === undefined || strings(v.tags)) && (v.classification === undefined || (obj(v.classification) && optText(v.classification.muscle) && optText(v.classification.form) && optText(v.classification.equipment) && (v.classification.kind === undefined || ['strength', 'cardio', 'mobility'].includes(String(v.classification.kind))) && optText(v.classification.familyId) && optText(v.classification.familyName) && Boolean(v.classification.familyId) === Boolean(v.classification.familyName) && (v.classification.secondaryMuscles === undefined || strings(v.classification.secondaryMuscles)) && (v.classification.sessions === undefined || strings(v.classification.sessions)) && (v.classification.roles === undefined || strings(v.classification.roles)))) && (v.archived === undefined || typeof v.archived === 'boolean') && (v.alternatives === undefined || strings(v.alternatives)) && (v.kind === undefined || v.kind === 'strength' || v.kind === 'cardio')
const day = (v: unknown) => obj(v) && optText(v.id) && text(v.name) && text(v.subtitle) && arrayOf(v.exercises, exercise)
const set = (v: unknown) => obj(v) && text(v.weight) && text(v.reps) && typeof v.done === 'boolean'
const cardio = (v: unknown) => obj(v) && text(v.duration) && text(v.speed) && text(v.incline) && typeof v.done === 'boolean'
const plannedExercise = (v: unknown) => obj(v) && text(v.slotId) && text(v.name) && text(v.equipment) && optText(v.exerciseId) && optText(v.cycleId) && optText(v.cycleName)
const snapshot = (v: Record<string, unknown>) => optText(v.startedAt) && optText(v.dayId) && optText(v.routineId) && optText(v.routineName) && (v.plan === undefined || arrayOf(v.plan, plannedExercise))
const workoutExercise = (v: unknown) => obj(v) && selectionMetadata(v) && text(v.name) && optText(v.id) && optText(v.exerciseId) && optText(v.plannedName) && optText(v.plannedId) && optText(v.equipmentSnapshot) && (v.correctedFrom === undefined || (obj(v.correctedFrom) && text(v.correctedFrom.name) && optText(v.correctedFrom.exerciseId) && optText(v.correctedFrom.equipment))) && optText(v.sessionSlotId) && (v.source === undefined || ['planned', 'cycle', 'substitution', 'extra'].includes(String(v.source))) && arrayOf(v.sets, set) && typeof v.skipped === 'boolean' && optText(v.note) && (v.cardio === undefined || cardio(v.cardio))
const workout = (v: unknown) => obj(v) && text(v.day) && text(v.date) && !Number.isNaN(Date.parse(v.date)) && snapshot(v) && optionalDate(v.finishedAt, 'instant') && arrayOf(v.exercises, workoutExercise)
const mapOf = (v: unknown, fn: (x: unknown) => boolean) => obj(v) && Object.values(v).every(fn)
const session = (v: unknown) => v === null || (obj(v) && optText(v.id) && text(v.day) && snapshot(v) && optionalDate(v.trainingDate, 'day') && arrayOf(v.exercises, exercise) && mapOf(v.entries, entries => arrayOf(entries, set)) && strings(v.skipped) && strings(v.warmups) && (v.notes === undefined || mapOf(v.notes, text)) && (v.cardio === undefined || mapOf(v.cardio, cardio)))
const rotation = (v: unknown) => obj(v) && text(v.id) && text(v.name) && text(v.primaryDay) && text(v.complementDay) && Array.isArray(v.options) && v.options.length >= 2 && v.options.every(text) && new Set(v.options).size === v.options.length && optText(v.lastPrimaryId) && (v.days === undefined || (strings(v.days) && (v.days as string[]).length > 0 && new Set(v.days as string[]).size === (v.days as string[]).length)) && (v.remainingIds === undefined || (strings(v.remainingIds) && (v.remainingIds as string[]).length > 0 && new Set(v.remainingIds as string[]).size === (v.remainingIds as string[]).length && (v.remainingIds as string[]).every(id => (v.options as string[]).includes(id))))
const cycleEvent = (v: unknown) => obj(v) && text(v.id) && text(v.at) && !Number.isNaN(Date.parse(v.at)) && ['completed', 'skipped', 'reset', 'rollover'].includes(String(v.type)) && optText(v.day) && optText(v.workoutId) && optText(v.routineName) && (v.daysSnapshot === undefined || arrayOf(v.daysSnapshot, item => obj(item) && optText(item.id) && text(item.name))) && (v.completedBefore === undefined || strings(v.completedBefore)) && (v.skippedBefore === undefined || strings(v.skippedBefore))
const routine = (v: unknown) => obj(v) && text(v.id) && text(v.name) && arrayOf(v.days, day) && Array.isArray(v.days) && v.days.length > 0 && strings(v.completed) && (v.skippedDays === undefined || strings(v.skippedDays)) && (v.rotations === undefined || arrayOf(v.rotations, rotation)) && (v.cycleHistory === undefined || arrayOf(v.cycleHistory, cycleEvent))

function checkBackupSize(input: string) {
  // UTF-8 needs at most three bytes per UTF-16 code unit, including surrogate pairs.
  // Allocate an encoded copy only when this upper bound can exceed the byte limit.
  if (input.length * 3 > WORKSPACE_LIMIT && utf8Bytes(input) > WORKSPACE_LIMIT) throw new Error('Backup is too large.')
}

function validateBackup(value: unknown): Backup {
  if (obj(value) && value.version !== 3) throw new Error('Incompatible workout backup format. This app requires version 3; older backups need conversion before import.')
  if (!obj(value) || !obj(value.data) || !strings(value.data.completed) || (value.data.skippedDays !== undefined && !strings(value.data.skippedDays)) || !arrayOf(value.data.workouts, workout) || !session(value.data.session) || !strings(value.warmupItems) || (value.days !== undefined && (!arrayOf(value.days, day) || (value.days as unknown[]).length === 0)) || (value.library !== undefined && !arrayOf(value.library, exercise))) throw new Error('Invalid backup data.')
  if (value.routines !== undefined) {
    const book = value.routines
    if (!obj(book) || !text(book.active) || !arrayOf(book.routines, routine) || !(book.routines as Routine[]).some(item => item.id === book.active)) throw new Error('Invalid routines in backup.')
  }
  return value as Backup
}

export function parseBackup(input: string): Backup {
  checkBackupSize(input)
  return validateBackup(JSON.parse(input))
}

/** Internal: the caller owns this JSON-normalized graph; retain the assembled byte limit. */
export function backupFromOwnedJson(value: unknown): Backup {
  checkBackupSize(JSON.stringify(value))
  return validateBackup(value)
}
