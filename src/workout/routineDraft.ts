import type { Exercise } from './ExerciseLibrary'
import type { RoutineDay } from './RoutineBuilder'
import type { Rotation } from './rotations'

type Plan = { days: RoutineDay[]; rotations: Rotation[] }

export function routineEqual(left: unknown, right: unknown): boolean {
  const normalize = (value: unknown): unknown => Array.isArray(value) ? value.map(normalize) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, normalize(item)])) : value
  return JSON.stringify(normalize(left)) === JSON.stringify(normalize(right))
}

/** Metadata-only updates can be rebased; slot, day and cycle changes cannot. */
export function rebaseRoutine<D extends RoutineDay>(baseline: Plan, current: Plan, draft: D[], previousLibrary: Exercise[], library: Exercise[]): { baseline: string; draft: D[] } | null {
  const identity = (name: string, id: string | undefined, source: Exercise[]) => {
    if (id) return `id:${id}`
    const matches = source.filter(item => item.name === name && item.id)
    return matches.length === 1 ? `id:${matches[0].id}` : `name:${name}`
  }
  const shape = (plan: Plan, source: Exercise[]) => ({
    rotations: plan.rotations,
    days: plan.days.map(day => ({ id: day.id, name: day.name, subtitle: day.subtitle, exercises: day.exercises.map(slot => ({
      id: identity(slot.name, slot.id, source), routineSlotId: slot.routineSlotId, sets: slot.sets,
      alternatives: slot.alternatives?.map(name => identity(name, undefined, source)),
      rotationGroupId: slot.rotationGroupId, rotationMode: slot.rotationMode,
    })) })),
  })
  if (!routineEqual(shape(baseline, previousLibrary), shape(current, library))) return null
  const oldIds = new Map(previousLibrary.filter(item => item.id && previousLibrary.filter(candidate => candidate.name === item.name).length === 1).map(item => [item.name, item.id!]))
  const byId = new Map(library.filter(item => item.id).map(item => [item.id!, item]))
  const refreshed = draft.map(day => ({ ...day, exercises: day.exercises.map(slot => {
    const id = slot.id || oldIds.get(slot.name)
    const canonical = id && byId.get(id)
    const alternatives = slot.alternatives?.map(name => { const oldId = oldIds.get(name); return (oldId && byId.get(oldId)?.name) || name })
    return canonical ? { ...canonical, sets: slot.sets, routineSlotId: slot.routineSlotId, rotationGroupId: slot.rotationGroupId, rotationMode: slot.rotationMode, alternatives } : slot
  }) }))
  return { baseline: JSON.stringify(current), draft: refreshed }
}

/** Carry cycle progress across saved day renames and drop removed days. */
export function mapCycleDays(items: string[], names: Record<string, string | null>): string[] {
  return items.map(name => Object.prototype.hasOwnProperty.call(names, name) ? names[name] : name).filter((name): name is string => Boolean(name))
}

export function moveItem<T>(items: T[], index: number, offset: -1 | 1): T[] {
  const target = index + offset
  if (index < 0 || index >= items.length || target < 0 || target >= items.length) return items
  const next = [...items]
  ;[next[index], next[target]] = [next[target], next[index]]
  return next
}

/** Slot-owned settings stay with the slot, not with the selected library variant. */
export function replaceRoutineSlot(slot: Exercise, replacement: Exercise): Exercise {
  return { ...replacement, routineSlotId: slot.routineSlotId, sets: slot.sets, alternatives: slot.alternatives }
}

export function describeCycleDay(selected: boolean, linked: boolean, existingName?: string): string {
  if (linked) return selected ? 'Already uses this cycle' : 'Will remove this cycle slot'
  if (!selected) return 'Not included'
  return existingName ? `Will use existing ${existingName} slot` : 'Will add a new cycle slot'
}
