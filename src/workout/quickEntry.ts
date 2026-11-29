import type { SetEntry } from './WorkoutSession'

/** A three-set quick fill preserves extra rows and every entered weight. */
export function quickRepPattern(sets: readonly SetEntry[], pattern: readonly number[]): SetEntry[] {
  const count = Math.max(sets.length, pattern.length)
  const sharedWeight = sets.length && sets.every(set => set.weight === sets[0].weight) ? sets[0].weight : ''
  return Array.from({ length: count }, (_, index) => {
    const set = sets[index] || { weight: sharedWeight, reps: '', done: false }
    return index < pattern.length ? { ...set, reps: String(pattern[index]), done: false } : { ...set }
  })
}

/** Blank and invalid text never become a numeric zero through a step control. */
export function steppedWeight(weight: string, direction: -1 | 1): string | null {
  if (!weight.trim() || !Number.isFinite(Number(weight)) || Number(weight) < 0) return null
  return String(Math.max(0, Math.round((Number(weight) + direction * 2.5) * 1e8) / 1e8))
}
