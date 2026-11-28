import type { Exercise } from './ExerciseLibrary'
import type { Rotation } from './rotations'

type Book = { routines: { name: string; days: { name: string; exercises: Exercise[] }[]; rotations?: Rotation[] }[] }
export type DeletionState = { library: Exercise[]; book: Book; busy: boolean }

/** Fail closed when references cannot be inspected; history is deliberately not a reference. */
export function deletionBlock(target: Exercise, library: Exercise[], book: Book, busy: boolean): string | null {
  if (busy) return 'Finish or cancel the workout, save or discard drafts, and wait for workspace saving before deleting.'
  if (!target.id?.trim() || typeof target.name !== 'string' || !target.name.trim() || library.filter(item => item.id === target.id).length !== 1 || !library.some(item => item === target)) return 'The library identity cannot be verified safely.'
  if (!book || !Array.isArray(book.routines)) return 'Routine references cannot be verified safely.'
  const references: string[] = []
  const matchesName = (name: string) => name.trim().toLocaleLowerCase() === target.name.trim().toLocaleLowerCase()
  for (const routine of book.routines) {
    if (!routine || !Array.isArray(routine.days) || (routine.rotations !== undefined && !Array.isArray(routine.rotations))) return 'Routine references cannot be verified safely.'
    for (const day of routine.days) {
      if (!day || !Array.isArray(day.exercises)) return 'Routine references cannot be verified safely.'
      for (const slot of day.exercises) {
        if (!slot || typeof slot.name !== 'string' || (slot.id !== undefined && typeof slot.id !== 'string') || (slot.plannedId !== undefined && typeof slot.plannedId !== 'string') || (slot.plannedName !== undefined && typeof slot.plannedName !== 'string') || (slot.alternatives !== undefined && (!Array.isArray(slot.alternatives) || slot.alternatives.some(name => typeof name !== 'string')))) return 'Routine references cannot be verified safely.'
        if (slot.id === target.id || slot.plannedId === target.id || (!slot.id && matchesName(slot.name)) || (!slot.plannedId && slot.plannedName && matchesName(slot.plannedName)) || slot.alternatives?.some(matchesName)) references.push(`${routine.name} / ${day.name}`)
      }
    }
    for (const cycle of routine.rotations || []) {
      if (!cycle || !Array.isArray(cycle.options) || cycle.options.some(id => typeof id !== 'string') || (cycle.remainingIds !== undefined && (!Array.isArray(cycle.remainingIds) || cycle.remainingIds.some(id => typeof id !== 'string'))) || (cycle.lastPrimaryId !== undefined && typeof cycle.lastPrimaryId !== 'string')) return 'Cycle references cannot be verified safely.'
      if (cycle.options.includes(target.id) || cycle.remainingIds?.includes(target.id) || cycle.lastPrimaryId === target.id) references.push(`${routine.name} / cycle ${cycle.name}`)
    }
  }
  return references.length ? `Remove references before deleting: ${[...new Set(references)].join(', ')}.` : null
}

/** Confirmation is only valid for the exact workspace that was inspected beforehand. */
export function recheckDeletion(baseline: string, targetId: string, current: DeletionState): string | null {
  const target = current.library.find(item => item.id === targetId)
  const reason = target ? deletionBlock(target, current.library, current.book, current.busy) : 'The exercise is no longer available.'
  return reason || (JSON.stringify(current) !== baseline ? 'Workout data changed while confirming. Review it and try again.' : null)
}
