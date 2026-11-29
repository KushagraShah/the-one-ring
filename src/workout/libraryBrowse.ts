import type { Exercise } from './ExerciseLibrary'
import { labelKey, uniqueLabels } from './classification'

export type BrowseGroup = { key: string; label: string; count: number }

/** A variant appears under every explicitly assigned muscle; no labels are inferred. */
export function muscleKeys(exercise: Exercise): string[] {
  return uniqueLabels([exercise.classification?.muscle || '', ...(exercise.classification?.secondaryMuscles || [])]).map(labelKey)
}

export function muscleGroups(exercises: Exercise[]): BrowseGroup[] {
  const groups = new Map<string, BrowseGroup>()
  for (const exercise of exercises) {
    const labels = uniqueLabels([exercise.classification?.muscle || '', ...(exercise.classification?.secondaryMuscles || [])])
    for (const label of labels.length ? labels : ['']) {
      const key = labelKey(label)
      const group = groups.get(key)
      if (group) group.count++
      else groups.set(key, { key, label: label || 'Unclassified', count: 1 })
    }
  }
  return [...groups.values()].sort((a, b) => a.label.localeCompare(b.label))
}

export function inMuscle(exercise: Exercise, key: string): boolean {
  const keys = muscleKeys(exercise)
  return key === '' ? keys.length === 0 : keys.includes(key)
}

/** Family IDs, not names, define groups, including when names collide. */
export function familyGroups(exercises: Exercise[]): BrowseGroup[] {
  const groups = new Map<string, BrowseGroup>()
  for (const exercise of exercises) {
    const key = exercise.classification?.familyId || ''
    const group = groups.get(key)
    if (group) group.count++
    else groups.set(key, { key, label: exercise.classification?.familyName || 'Unclassified', count: 1 })
  }
  return [...groups.values()].sort((a, b) => a.label.localeCompare(b.label) || a.key.localeCompare(b.key))
}
