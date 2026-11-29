import type { Exercise } from './ExerciseLibrary'
import type { CardioEntry, Session, SetEntry, Workout, WorkoutExercise } from './WorkoutSession'
import type { Rotation } from './rotations'
import { workoutHistory, type OccurrenceRef } from './historySelectors'
import { legacyResultEligible, resultConfirmed } from './resultRules'
import { isAsOf } from './workoutDates'

type RecentResult = { date: string; exercise: WorkoutExercise; identity: 'exact-id' | 'legacy-name'; ref: OccurrenceRef }
const recentCache = new WeakMap<Workout[], Map<string, { from: number; until: number; results: RecentResult[] }>>()

export function adjacentExercise(session: Session, name: string, offset: number): string | null {
  const index = session.exercises.findIndex(exercise => exercise.name === name)
  if (index < 0 || !session.exercises.length) return null
  return session.exercises[((index + offset) % session.exercises.length + session.exercises.length) % session.exercises.length].name
}

/** These operations affect only the session snapshot, never the saved routine. */
export function addSessionExercise(session: Session, exercise: Exercise, sets: SetEntry[], cardio: CardioEntry): Session {
  return { ...session, exercises: [...session.exercises, { ...exercise, rotationGroupId: undefined, rotationMode: undefined, sessionSlotId: undefined, sessionItemId: crypto.randomUUID(), sessionSource: 'extra' }], entries: { ...session.entries, [exercise.name]: sets }, cardio: { ...session.cardio, [exercise.name]: cardio } }
}

export function replaceSessionExercise(session: Session, exercise: Exercise, replacement: Exercise, sets: SetEntry[], previousCardio: CardioEntry, cycle?: Rotation): Session {
  if (cycle && (exercise.rotationGroupId !== cycle.id || !replacement.id || !cycle.options.includes(replacement.id))) throw new Error('The selected exercise is not a variant of this cycle.')
  const entries = { ...session.entries }; delete entries[exercise.name]; entries[replacement.name] = sets
  const notes = { ...session.notes }; delete notes[exercise.name]
  const cardio = { ...session.cardio }; delete cardio[exercise.name]; cardio[replacement.name] = previousCardio
  return { ...session, exercises: session.exercises.map(item => item.name === exercise.name ? { ...replacement, plannedName: exercise.plannedName || exercise.name, plannedId: exercise.plannedId || exercise.id, sessionSlotId: exercise.sessionSlotId, sessionItemId: exercise.sessionItemId, sessionSource: exercise.sessionSource === 'extra' ? 'extra' : cycle ? 'cycle' : 'substitution', cycleSelectionId: cycle && exercise.sessionSource !== 'extra' ? cycle.id : undefined, rotationGroupId: cycle?.id, rotationMode: cycle ? exercise.rotationMode : undefined, alternatives: [exercise.name, ...(exercise.alternatives || []).filter(item => item !== replacement.name)] } : item), entries, notes, cardio, skipped: session.skipped.filter(item => item !== exercise.name) }
}

export function toggleSessionSkip(session: Session, exercise: Exercise, sets: SetEntry[], cardio: CardioEntry): { session: Session; next: string | null } {
  const wasSkipped = session.skipped.includes(exercise.name)
  return {
    session: { ...session, skipped: wasSkipped ? session.skipped.filter(item => item !== exercise.name) : [...session.skipped, exercise.name], entries: { ...session.entries, [exercise.name]: sets.map(set => ({ ...set, done: false })) }, cardio: { ...session.cardio, [exercise.name]: { ...cardio, done: false } } },
    next: wasSkipped ? null : adjacentExercise(session, exercise.name, 1),
  }
}

export function exerciseComplete(session: Session, exercise: Exercise): boolean {
  if (exercise.kind === 'cardio' || (!exercise.kind && /treadmill/i.test(exercise.name))) return Boolean(session.cardio?.[exercise.name]?.done)
  return resultConfirmed(session.entries[exercise.name] || [])
}

export function sessionAccountedFor(session: Session): boolean {
  return session.exercises.length > 0 && session.exercises.every(exercise => session.skipped.includes(exercise.name) || exerciseComplete(session, exercise))
}

export function recentPerformances(workouts: Workout[], target: Exercise, limit = Infinity, exact = false, now = new Date()): RecentResult[] {
  if (limit <= 0) return []
  const time = now.getTime()
  if (!Number.isFinite(time)) throw new RangeError('Invalid observation date')
  let entries = recentCache.get(workouts)
  if (!entries) { entries = new Map(); recentCache.set(workouts, entries) }
  const key = JSON.stringify([target.id || null, target.name, exact])
  let cached = entries.get(key)
  if (!cached || time < cached.from || time >= cached.until) {
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime()
    let until = midnight
    const results: RecentResult[] = []
    for (const record of workoutHistory.raw(workouts)) {
      const result = record.exercise
      if (result.skipped || !legacyResultEligible(result)) continue
      const identity = result.exerciseId && target.id ? (result.exerciseId === target.id ? 'exact-id' : null) : !exact && result.name === target.name ? 'legacy-name' : null
      if (!identity) continue
      if (isAsOf(record.date, now)) results.push({ date: record.workout.date, exercise: result, identity, ref: record.ref })
      else if (record.date.precision === 'instant' && record.date.order > time) until = Math.min(until, record.date.order)
    }
    cached = { from: time, until, results }
    entries.set(key, cached)
  }
  return cached.results.slice(0, limit)
}

/** Limit by workouts, not occurrences: repeated results remain independently addressable. */
export function recentWorkoutPerformances(workouts: Workout[], target: Exercise, limit = 3, now = new Date()): RecentResult[] {
  const selected = new Set<string>()
  return recentPerformances(workouts, target, Infinity, false, now).filter(result => {
    if (selected.has(result.ref.workoutKey)) return true
    if (selected.size >= limit) return false
    selected.add(result.ref.workoutKey)
    return true
  })
}
