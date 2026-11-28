import type { CardioEntry, SetEntry, WorkoutExercise } from './WorkoutSession'

export type ResultBaseline = { sets: readonly (SetEntry | undefined)[]; cardio?: CardioEntry }
export type ResultIssue = { field: 'sets' | 'weight' | 'reps' | 'duration' | 'speed' | 'incline'; index?: number; message: string }

const nonnegative = (value: string) => value.trim() !== '' && Number.isFinite(Number(value)) && Number(value) >= 0
const positive = (value: string) => nonnegative(value) && Number(value) > 0

/** Validate authored fields. A correction may preserve unchanged legacy numeric text. */
export function evaluateResult(sets: SetEntry[], cardio?: CardioEntry, baseline?: ResultBaseline): ResultIssue[] {
  const issues: ResultIssue[] = []
  if (cardio) {
    for (const field of ['duration', 'speed', 'incline'] as const) {
      const value = cardio[field]
      if (baseline?.cardio?.[field] === value) continue
      if (field === 'duration' ? !positive(value) : value !== '' && !nonnegative(value)) issues.push({ field, message: field === 'duration' ? 'Enter a positive duration.' : `Enter a nonnegative ${field} or leave it blank.` })
    }
  } else {
    if (!sets.length) issues.push({ field: 'sets', message: 'Add at least one set.' })
    sets.forEach((set, index) => {
      const old = baseline?.sets[index]
      if (old?.weight !== set.weight && set.weight !== '' && !nonnegative(set.weight)) issues.push({ field: 'weight', index, message: `Set ${index + 1}: enter a nonnegative weight or leave it blank.` })
      if (old?.reps !== set.reps && (!positive(set.reps) || !Number.isInteger(Number(set.reps)))) issues.push({ field: 'reps', index, message: `Set ${index + 1}: enter a positive whole number of reps.` })
    })
  }
  return issues
}

/** Compatibility for hosts that display a list of messages. */
export function resultIssues(sets: SetEntry[], cardio?: CardioEntry, baseline?: ResultBaseline): string[] {
  return evaluateResult(sets, cardio, baseline).map(issue => issue.message)
}

/** Completion is confirmation state, not numeric validity. */
export function resultConfirmed(sets: SetEntry[], cardio?: CardioEntry): boolean {
  return cardio ? cardio.done : sets.length > 0 && sets.every(set => set.done)
}

/** Historical training evidence is distinct from numeric comparability and authoring. */
export function legacyResultEligible(result: WorkoutExercise): boolean {
  return !result.skipped && (result.sets.length > 0 || Boolean(result.cardio?.done))
}

/** Preserve every prior row; three blanks are only the no-history convenience. */
export function prefillSets(previous?: readonly SetEntry[]): SetEntry[] {
  return previous?.length ? previous.map(set => ({ ...set, done: false })) : Array.from({ length: 3 }, () => ({ weight: '', reps: '', done: false }))
}

/** Only rows covered by the selected pattern change; extra rows are never rewritten. */
export function applyRepPattern(sets: readonly SetEntry[], pattern: readonly number[]): SetEntry[] {
  return sets.map((set, index) => index < pattern.length ? { ...set, reps: String(pattern[index]), done: false } : { ...set })
}
