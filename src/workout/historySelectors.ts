import type { Exercise } from './ExerciseLibrary'
import type { SetEntry, Workout, WorkoutExercise } from './WorkoutSession'
import { isAsOf, parseWorkoutDate, type WorkoutDate } from './workoutDates'

export type OccurrenceRef = {
  workoutId?: string
  resultId?: string
  /** Session-only fallback keys; retain the selector instance and source objects. */
  workoutKey: string
  resultKey: string
  workoutIndex: number
  resultIndex: number
}
export type WorkoutRef = Pick<OccurrenceRef, 'workoutId' | 'workoutKey' | 'workoutIndex'>
export type HistoryRecord = { workout: Workout; exercise: WorkoutExercise; date: WorkoutDate; ref: OccurrenceRef }
export type IdentityScope = 'exact' | 'best-effort'
export type IdentityMatch = 'exact-id' | 'legacy-name'
export type MatchedRecord = HistoryRecord & { identity: IdentityMatch }
export type HistoryOrigin = {
  view: 'history' | 'exercise' | 'insights' | 'cycle' | 'session' | 'library'
  exerciseKey?: string
  from?: string
  to?: string
  range?: number
  page?: number
  scroll?: number
  focus?: HTMLElement | SVGElement | null
  focusKey?: string
  focusScope?: string
  focusIndex?: number
  offset?: number
  notice?: string
}
/** In-memory navigation only; no persistent links or inferred legacy identities. */
export type HistoryTarget = (
  | { kind: 'occurrence'; ref: OccurrenceRef }
  | { kind: 'exercise'; exerciseId: string }
  | { kind: 'workout'; workoutId: string }
) & { origin: HistoryOrigin; key?: string }
export const occurrenceKey = (ref: OccurrenceRef) => JSON.stringify([ref.workoutKey, ref.resultKey])

let selectorSequence = 0

/**
 * Adapter for T05's legacy result evaluator. Return true only for results eligible
 * for derived training; selectors always exclude skipped results independently.
 * This is deliberately required: no authoring/legacy validity rules are duplicated.
 */
export type LegacyEligibility = (exercise: WorkoutExercise) => boolean

/** Keys without stored IDs remain stable only while the source object is retained. */
export function createHistorySelectors() {
  const namespace = ++selectorSequence
  const keys = new WeakMap<object, string>()
  let next = 0
  const key = (object: object) => {
    let value = keys.get(object)
    if (!value) { value = `legacy-${namespace}-${++next}`; keys.set(object, value) }
    return value
  }
  /** Transfer session-only identity when a correction replaces immutable objects. */
  function rebind(previous: object, nextObject: object) {
    const previousKey = keys.get(previous)
    if (previousKey) keys.set(nextObject, previousKey)
  }
  function workoutRefs(workouts: readonly Workout[]): WorkoutRef[] {
    const counts = new Map<string, number>()
    const occurrences = new Map<string, number>()
    for (const workout of workouts) if (workout.id) counts.set(workout.id, (counts.get(workout.id) || 0) + 1)
    return workouts.map((workout, workoutIndex) => {
      const base = workout.id && counts.get(workout.id) === 1 ? `id:${workout.id}` : key(workout)
      const occurrence = occurrences.get(base) || 0
      occurrences.set(base, occurrence + 1)
      return { workoutId: workout.id, workoutKey: JSON.stringify([base, occurrence]), workoutIndex }
    })
  }

  /** Raw includes future, invalid, skipped and unfinished records. */
  function raw(workouts: readonly Workout[]): HistoryRecord[] {
    const references = workoutRefs(workouts)
    const records = workouts.flatMap((workout, workoutIndex) => {
      const date = parseWorkoutDate(workout.date)
      const resultCounts = new Map<string, number>()
      const occurrences = new Map<string, number>()
      for (const result of workout.exercises) if (result.id) resultCounts.set(result.id, (resultCounts.get(result.id) || 0) + 1)
      return workout.exercises.map((exercise, resultIndex): HistoryRecord => ({
        workout, exercise, date,
        ref: (() => {
          const baseResultKey = exercise.id && resultCounts.get(exercise.id) === 1 ? `id:${exercise.id}` : key(exercise)
          const occurrence = occurrences.get(baseResultKey) || 0
          occurrences.set(baseResultKey, occurrence + 1)
          return { ...references[workoutIndex], resultId: exercise.id, resultKey: JSON.stringify([baseResultKey, occurrence]), resultIndex }
        })(),
      }))
    })
    // Invalid dates sort last; input order is the tie breaker, including within a workout.
    return records.sort((a, b) => {
      if (a.date.precision === 'invalid') return b.date.precision === 'invalid' ? 0 : 1
      if (b.date.precision === 'invalid') return -1
      return b.date.order - a.date.order
    })
  }

  function derived(workouts: readonly Workout[], cutoff: Date, eligible: LegacyEligibility): HistoryRecord[] {
    // Validate even for an empty input.
    isAsOf({ precision: 'invalid', source: '' }, cutoff)
    return raw(workouts).filter(record => isAsOf(record.date, cutoff) && !record.exercise.skipped && eligible(record.exercise))
  }

  function forExercise(workouts: readonly Workout[], target: Pick<Exercise, 'id' | 'name'>, scope: IdentityScope, cutoff: Date, eligible: LegacyEligibility): MatchedRecord[] {
    return derived(workouts, cutoff, eligible).flatMap<MatchedRecord>(record => {
      const id = record.exercise.exerciseId
      if (id && target.id) return id === target.id ? [{ ...record, identity: 'exact-id' as const }] : []
      if (scope === 'best-effort' && record.exercise.name === target.name) return [{ ...record, identity: 'legacy-name' as const }]
      return []
    })
  }
  function resolve(workouts: readonly Workout[], ref: OccurrenceRef): HistoryRecord | undefined {
    return raw(workouts).find(record => record.ref.workoutKey === ref.workoutKey && record.ref.resultKey === ref.resultKey)
  }
  return { raw, derived, forExercise, resolve, rebind, workoutRefs }
}

/** Shared by navigation producers and Activity for conservative session-only refs. */
export const workoutHistory = createHistorySelectors()

export type RepComparison =
  | { comparable: true; difference: number }
  | { comparable: false; reason: 'ineligible' | 'identity' | 'set-count' | 'missing-or-invalid' | 'load-mismatch' }

/** Select from exact-variant, newest-first, as-of history supplied by a history query.
 * Preserve the source occurrences, including legacy numeric text, for comparison evidence.
 */
export function strengthComparisonCandidates<T extends { exercise: WorkoutExercise }>(records: readonly T[], eligible: LegacyEligibility): T[] {
  const candidates: T[] = []
  for (const record of records) {
    if (!record.exercise.sets.length || record.exercise.skipped || !eligible(record.exercise)) continue
    candidates.push(record)
    if (candidates.length === 2) break
  }
  return candidates
}

function finiteText(value: string): number | null {
  if (!value.trim()) return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

/** Compare only the same known variant and equal nonzero set counts; blanks are not zero. */
export function compareReps(latest: WorkoutExercise, previous: WorkoutExercise, eligible: LegacyEligibility): RepComparison {
  if (latest.skipped || previous.skipped || !eligible(latest) || !eligible(previous)) return { comparable: false, reason: 'ineligible' }
  if (!latest.exerciseId || latest.exerciseId !== previous.exerciseId) return { comparable: false, reason: 'identity' }
  if (!latest.sets.length || latest.sets.length !== previous.sets.length) return { comparable: false, reason: 'set-count' }
  let difference = 0
  for (let index = 0; index < latest.sets.length; index++) {
    const a: SetEntry = latest.sets[index], b: SetEntry = previous.sets[index]
    const loadA = finiteText(a.weight), loadB = finiteText(b.weight)
    const repsA = finiteText(a.reps), repsB = finiteText(b.reps)
    if (loadA === null || loadB === null || repsA === null || repsB === null) return { comparable: false, reason: 'missing-or-invalid' }
    if (loadA !== loadB) return { comparable: false, reason: 'load-mismatch' }
    difference += repsA - repsB
    if (!Number.isFinite(difference)) return { comparable: false, reason: 'missing-or-invalid' }
  }
  return { comparable: true, difference }
}
