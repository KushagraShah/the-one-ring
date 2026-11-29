import type { Workout } from './WorkoutSession'
import { resultExerciseKey, routineKey } from './occurrenceLedger'
import { inInsightPeriod } from './insightPeriods'
import { parseWorkoutDate } from './workoutDates'

export type ActivityFilters = { search: string; exercise: string; routine: string; from: string; to: string; days: number; offset: number }

/** One entry per workout, including empty and non-training records in the all-time view. */
export function workoutDatabaseRows(workouts: Workout[], filters: ActivityFilters, now: Date) {
  const query = filters.search.trim().toLocaleLowerCase()
  return workouts.flatMap((workout, index) => {
    const date = parseWorkoutDate(workout.date)
    if ((filters.days !== Infinity && !inInsightPeriod(workout.date, filters.days, now, filters.offset))
      || (filters.from && (date.precision === 'invalid' || date.day < filters.from))
      || (filters.to && (date.precision === 'invalid' || date.day > filters.to))
      || (filters.routine && routineKey(workout) !== filters.routine)
      || (filters.exercise && !workout.exercises.some(exercise => resultExerciseKey(exercise) === filters.exercise))
      || (query && ![workout.day, workout.routineName, workout.date, ...workout.exercises.flatMap(exercise => [exercise.name, exercise.note])].filter(Boolean).join(' ').toLocaleLowerCase().includes(query))) return []
    return [{ workout, index, date }]
  }).sort((a, b) => a.date.precision === 'invalid' ? b.date.precision === 'invalid' ? a.index - b.index : 1 : b.date.precision === 'invalid' ? -1 : b.date.order - a.date.order || a.index - b.index)
}
