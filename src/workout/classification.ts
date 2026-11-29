import type { Exercise } from './ExerciseLibrary'

/** Optional personal relationships. Absence means unclassified, never inferred. */
export type ExerciseClassification = { muscle?: string; form?: string; equipment?: string; kind?: 'strength' | 'cardio' | 'mobility'; secondaryMuscles?: string[]; familyId?: string; familyName?: string; sessions?: string[]; roles?: string[] }
export const classificationFields = ['muscle', 'form', 'equipment'] as const
export type ClassificationField = typeof classificationFields[number]
export const labelKey = (label: string) => label.trim().toLocaleLowerCase()
export function uniqueLabels(labels: string[]): string[] {
  const unique = new Map<string, string>()
  for (const raw of labels) {
    const label = raw.trim()
    if (label && !unique.has(labelKey(label))) unique.set(labelKey(label), label)
  }
  return [...unique.values()]
}
export function classificationLabel(exercise: Exercise, field: ClassificationField): string {
  return exercise.classification?.[field]?.trim() || 'Unclassified'
}
export function exerciseMatches(exercise: Exercise, query: string): boolean {
  const term = labelKey(query)
  const c = exercise.classification
  return [exercise.name, exercise.equipment, ...(exercise.tags || []), ...classificationFields.map(field => c?.[field] || ''), c?.kind || '', c?.familyName || '', ...(c?.secondaryMuscles || []), ...(c?.sessions || []), ...(c?.roles || [])].some(value => labelKey(value).includes(term))
}
export function duplicateCandidates(exercise: Exercise, exercises: Exercise[]): Exercise[] {
  const words = new Set(labelKey(exercise.name).split(/[^\p{L}\p{N}]+/u).filter(word => word.length > 2))
  return exercises.filter(other => other !== exercise && (!exercise.id || exercise.id !== other.id) && (
    (exercise.classification?.familyId && exercise.classification.familyId === other.classification?.familyId) ||
    labelKey(other.name).split(/[^\p{L}\p{N}]+/u).some(word => words.has(word))
  ))
}
