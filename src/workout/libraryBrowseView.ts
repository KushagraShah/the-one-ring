import type { Exercise } from './ExerciseLibrary'
import { familyGroups, inMuscle, muscleGroups } from './libraryBrowse'

/** Keep the browse path valid when filtering, archiving or editing removes a group. */
export function libraryBrowseView(exercises: Exercise[], muscle: string | null, family: string | null) {
  const muscles = muscleGroups(exercises)
  const selectedMuscle = muscles.find(group => group.key === muscle)
  const muscleExercises = selectedMuscle ? exercises.filter(exercise => inMuscle(exercise, selectedMuscle.key)) : []
  const families = familyGroups(muscleExercises)
  const selectedFamily = selectedMuscle ? families.find(group => group.key === family) : undefined
  const variants = selectedFamily ? muscleExercises.filter(exercise => (exercise.classification?.familyId || '') === selectedFamily.key) : []
  return { muscles, families, muscleExercises, selectedMuscle, selectedFamily, variants, groups: !selectedMuscle ? muscles : !selectedFamily ? families : null }
}
