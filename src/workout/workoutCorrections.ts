import type { Exercise } from './ExerciseLibrary'
import { evaluateResult, legacyResultEligible } from './resultRules'
import type { ResultIssue } from './resultRules'
import { parseWorkoutDate } from './workoutDates'
import type { CardioEntry, SetEntry, Workout, WorkoutExercise } from './WorkoutSession'

export type CorrectionRow = { key: number; value: SetEntry; original?: SetEntry }
export type CorrectionResult = { exercise: WorkoutExercise; rows: CorrectionRow[] }
export type WorkoutCorrection = { date: string; results: CorrectionResult[] }

export function correctionDate(workout: Workout): string {
  const parsed = parseWorkoutDate(workout.date)
  return parsed.precision === 'invalid' ? '' : parsed.day
}

export function createWorkoutCorrection(workout: Workout): WorkoutCorrection {
  return { date: correctionDate(workout), results: workout.exercises.map(exercise => ({ exercise, rows: exercise.sets.map((value, key) => ({ key, value, original: value })) })) }
}

export function workoutCorrectionDirty(baseline: Workout, draft: WorkoutCorrection): boolean {
  return draft.date !== correctionDate(baseline) || draft.results.some(({ exercise, rows }, index) =>
    JSON.stringify({ ...exercise, sets: rows.map(row => row.value) }) !== JSON.stringify(baseline.exercises[index]))
}

/** Track the row's original value across removals; never shift legacy baselines. */
export function workoutCorrectionIssues(baseline: Workout, draft: WorkoutCorrection): ResultIssue[][] {
  return draft.results.map(({ exercise, rows }, index) => legacyResultEligible(baseline.exercises[index])
    ? evaluateResult(rows.map(row => row.value), baseline.exercises[index].cardio?.done ? exercise.cardio : undefined, {
      sets: rows.map(row => row.original), cardio: baseline.exercises[index].cardio?.done ? baseline.exercises[index].cardio : undefined,
    }) : [])
}

/** The shared editor returns existing row objects on removal and baseline restoration. */
export function stageCorrectionResult(result: CorrectionResult, sets: SetEntry[], cardio: CardioEntry | undefined, note: string): CorrectionResult {
  const rows = sets.map((value, index): CorrectionRow => {
    const previous = result.rows.find(row => row.value === value || row.original === value) || (sets.length === result.rows.length ? result.rows[index] : undefined)
    return { key: index, value, original: previous?.original }
  })
  return { exercise: { ...result.exercise, cardio, note: note === (result.exercise.note || '') ? result.exercise.note : note }, rows }
}

/** An identity correction changes the snapshot, never the original plan or selector event. */
export function correctExerciseIdentity(original: WorkoutExercise, target: Exercise, cardio: boolean): WorkoutExercise | undefined {
  const targetIsCardio = target.kind === 'cardio' || (!target.kind && /treadmill/i.test(target.name))
  if (!target.id || targetIsCardio !== cardio) return undefined
  return { ...original, name: target.name, exerciseId: target.id, equipmentSnapshot: target.equipment,
    correctedFrom: original.correctedFrom || { name: original.name, exerciseId: original.exerciseId, equipment: original.equipmentSnapshot } }
}

/** Produce one complete update only after every authored field has passed validation. */
export function applyWorkoutCorrection(baseline: Workout, draft: WorkoutCorrection): Workout | undefined {
  if (draft.results.length !== baseline.exercises.length || workoutCorrectionIssues(baseline, draft).some(issues => issues.length)) return undefined
  let date = baseline.date
  if (draft.date !== correctionDate(baseline)) {
    if (parseWorkoutDate(draft.date).precision !== 'day') return undefined
    const parsed = parseWorkoutDate(baseline.date)
    if (parsed.precision === 'instant') {
      const [year, month, day] = draft.date.split('-').map(Number)
      const instant = new Date(parsed.order)
      instant.setFullYear(year, month - 1, day)
      date = instant.toISOString()
    } else date = draft.date
  }
  return { ...baseline, date, exercises: draft.results.map(({ exercise, rows }, index) => {
    const original = baseline.exercises[index]
    if (!legacyResultEligible(original)) return original
    return { ...exercise, sets: rows.map(row => row.original && row.value.weight === row.original.weight && row.value.reps === row.original.reps
      ? row.original : { ...row.value, done: true }),
      cardio: original.cardio?.done && exercise.cardio ? { ...exercise.cardio, done: true } : original.cardio }
  }) }
}
