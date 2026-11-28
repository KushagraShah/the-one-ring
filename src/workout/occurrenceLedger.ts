import type { HistoryRecord } from './historySelectors'

export const routineKey = (workout: HistoryRecord['workout']) => workout.routineId ? `id:${workout.routineId}` : workout.routineName ? `name:${workout.routineName}` : ''
export const resultExerciseKey = (exercise: HistoryRecord['exercise']) => exercise.exerciseId ? `id:${exercise.exerciseId}` : `legacy:${exercise.name}`

/** Raw records retain invalid/future dates, unfinished results and repeated occurrences. */
export function filterOccurrences(records: HistoryRecord[], filters: { from: string; to: string; exercise: string; routine: string }): HistoryRecord[] {
  return records.filter(({ workout, exercise, date }) => {
    const day = date.precision === 'invalid' ? '' : date.day
    return (!filters.from || Boolean(day && day >= filters.from))
      && (!filters.to || Boolean(day && day <= filters.to))
      && (!filters.exercise || resultExerciseKey(exercise) === filters.exercise)
      && (!filters.routine || routineKey(workout) === filters.routine)
  })
}
