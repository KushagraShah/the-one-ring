import type { Exercise } from './ExerciseLibrary'
import type { ExerciseCycleSelection } from './ExerciseCycleCoverage'
import type { Workout } from './WorkoutSession'
import { parseWorkoutDate } from './workoutDates'

/** Persist explicit completed selections, never an unconfirmed cycle suggestion. */
export function cycleCompletionMetadata(exercise: Exercise & { cycleSelectionId?: string }, completed: boolean, at: string) {
  return completed && exercise.sessionSource === 'cycle' && exercise.cycleSelectionId && exercise.rotationGroupId === exercise.cycleSelectionId
    ? { cycleSelectionId: exercise.cycleSelectionId, cycleSelectionAt: at }
    : {}
}

/** Corrections keep the selection's original variant and completion timestamp. */
export function recordedCycleSelections(workouts: Workout[]): ExerciseCycleSelection[] {
  return workouts.flatMap(workout => {
    if (!workout.routineId || !workout.id) return []
    return workout.exercises.flatMap((exercise, index) => {
      const exerciseId = exercise.correctedFrom?.exerciseId || exercise.exerciseId
      if (exercise.source !== 'cycle' || !exercise.cycleSelectionId || !exercise.cycleSelectionAt || !exerciseId || exercise.skipped
        || parseWorkoutDate(exercise.cycleSelectionAt).precision !== 'instant'
        || !(exercise.cardio ? exercise.cardio.done : exercise.sets.length > 0 && exercise.sets.every(set => set.done))) return []
      return [{ id: `${workout.id}:${exercise.id || index}`, routineId: workout.routineId!, cycleId: exercise.cycleSelectionId, exerciseId, workoutId: workout.id!, at: exercise.cycleSelectionAt, resultId: exercise.id, exerciseName: exercise.correctedFrom?.name || exercise.name, cycleName: workout.plan?.find(item => item.slotId === exercise.sessionSlotId)?.cycleName }]
    })
  })
}
