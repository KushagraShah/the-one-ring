import { compareReps } from './historySelectors'
import { evaluateResult, legacyResultEligible } from './resultRules'
import { parseWorkoutDate } from './workoutDates'
import type { Workout } from './WorkoutSession'

/** Comparison is intentionally all-or-nothing, and never guesses a variant or date. */
export function receiptComparison(current: Workout, history: Workout[], now = new Date()) {
  if (!current.id || !current.routineId || !current.dayId || !Number.isFinite(now.getTime())) return null
  const date = parseWorkoutDate(current.date)
  if (date.precision === 'invalid' || date.order > now.getTime()) return null
  const complete = (workout: Workout) => workout.exercises.length > 0 && workout.exercises.every(exercise =>
    !exercise.skipped && (exercise.cardio ? exercise.cardio.done : exercise.sets.length > 0 && exercise.sets.every(set => set.done))
    && evaluateResult(exercise.sets, exercise.cardio).length === 0)
  if (!complete(current) || current.exercises.some(exercise => exercise.cardio || !exercise.exerciseId)) return null
  const previous = history.flatMap(workout => {
    if (workout.id === current.id || workout.routineId !== current.routineId || workout.dayId !== current.dayId || !complete(workout)) return []
    const prior = parseWorkoutDate(workout.date)
    if (prior.precision === 'invalid' || prior.order >= date.order || prior.order > now.getTime()) return []
    // A date-only record on the same day has no defensible ordering.
    if ((date.precision === 'day' || prior.precision === 'day') && date.day === prior.day) return []
    return [{ workout, order: prior.order }]
  }).sort((a, b) => b.order - a.order)[0]?.workout
  if (!previous || previous.exercises.length !== current.exercises.length || previous.exercises.some(exercise => exercise.cardio)) return null
  const comparisons = current.exercises.map((exercise, index) => compareReps(exercise, previous.exercises[index], legacyResultEligible))
  if (comparisons.some(item => !item.comparable)) return null
  return comparisons.slice(0, 2).map((item, index) => ({
    name: current.exercises[index].name,
    difference: item.comparable ? item.difference : 0,
  }))
}
