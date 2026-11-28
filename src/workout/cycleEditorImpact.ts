import type { Exercise } from './ExerciseLibrary'
import { remainingRotationOptions, resolveExerciseId, rotationDays, type Rotation } from './rotations'
import type { RoutineDay } from './RoutineBuilder'

export type CycleEditorDraft = { name: string; options: string[]; days: string[] }
export type CycleDayEffect = { day: string; kind: 'unchanged' | 'reuse' | 'add' | 'remove' | 'conflict'; detail: string }
export type CycleImpact<D extends RoutineDay> = {
  effects: CycleDayEffect[]
  errors: string[]
  remaining: string[]
  resetProgress: boolean
  result?: { days: D[]; rotations: Rotation[] }
}

/** One calculation supplies both the preview and the exact draft passed to Apply. */
export function calculateCycleImpact<D extends RoutineDay>(input: {
  days: D[]; rotations: Rotation[]; library: Exercise[]; original?: Rotation
  cycleId: string; newSlotIds: Record<string, string>; draft: CycleEditorDraft
}): CycleImpact<D> {
  const { days, rotations, library, original, draft, cycleId, newSlotIds } = input
  const errors: string[] = []
  const options = draft.options
  const oldOptions = original?.options || []
  const oldDays = original ? rotationDays(original) : []
  const validDays = new Set(days.map(day => day.name))
  if (!draft.name.trim()) errors.push('Enter a cycle name.')
  if (options.length < 2 || options.some(id => !id) || new Set(options).size !== options.length) errors.push('Choose at least two distinct variants.')
  if (options.some(id => !library.some(item => item.id === id))) errors.push('Replace unavailable variants before applying.')
  if (!draft.days.length || draft.days.some(name => !name.trim()) || new Set(draft.days).size !== draft.days.length) errors.push('Choose at least one distinct named day.')
  if ([...oldDays, ...draft.days].some(name => !validDays.has(name))) errors.push('A linked day is unavailable. Resolve the routine day before applying.')
  if (new Set(days.map(day => day.name)).size !== days.length) errors.push('Routine day names must be unique before editing a cycle.')
  if (rotations.some(group => group.id === cycleId && group.id !== original?.id)) errors.push('Cycle ID is already in use.')
  if (original && (!rotations.some(group => group.id === original.id) || cycleId !== original.id)) errors.push('The original cycle is no longer available.')

  // Legacy name-only slots can be identified only when the library name is unique.
  const slotId = (item: Exercise) => resolveExerciseId(item, library)
  const oldRemaining = original ? remainingRotationOptions(original) : []
  const due = new Set([...oldRemaining.filter(id => options.includes(id)), ...options.filter(id => !oldOptions.includes(id))])
  // Only an explicit member/order edit reorders the remaining pass. Merely
  // opening a legacy cycle must preserve its effective (rotated) progress.
  const orderChanged = options.length !== oldOptions.length || options.some((id, index) => id !== oldOptions[index])
  let remaining = original && !orderChanged ? oldRemaining : options.filter(id => due.has(id))
  const resetProgress = Boolean(original && options.length && !remaining.length)
  if (!original || resetProgress) remaining = [...options]
  const first = library.find(item => item.id === options[0])
  const effects: CycleDayEffect[] = []
  const nextDays = days.map(day => {
    const wasLinked = oldDays.includes(day.name)
    const selected = draft.days.includes(day.name)
    const oldMatches = day.exercises.map((item, index) => oldOptions.includes(slotId(item) || '') ? index : -1).filter(index => index >= 0)
    const newMatches = day.exercises.map((item, index) => options.includes(slotId(item) || '') ? index : -1).filter(index => index >= 0)
    const ambiguous = day.exercises.some(item => !item.id && !slotId(item) && library.some(candidate => candidate.name === item.name && [...oldOptions, ...options].includes(candidate.id || '')))
    const overlap = rotations.some(group => group.id !== original?.id && rotationDays(group).includes(day.name) && group.options.some(id => options.includes(id)))
    let problem = ''
    if ((wasLinked || selected) && ambiguous) problem = 'A name-only slot matches multiple library variants. Resolve it before linking this cycle.'
    else if (wasLinked && oldMatches.length !== 1) problem = 'The existing cycle slot is missing or ambiguous.'
    else if (selected && overlap) problem = 'Another cycle on this day uses a selected variant.'
    else if (selected && newMatches.some(index => !wasLinked || index !== oldMatches[0]) && (wasLinked || newMatches.length > 1)) problem = 'This day has another selected variant in a separate slot.'
    else if (selected && !wasLinked && !newMatches.length && !newSlotIds[day.name]) problem = 'A new slot ID is required for this day.'
    if (problem) {
      effects.push({ day: day.name, kind: 'conflict', detail: problem })
      errors.push(`${day.name}: ${problem}`)
      return day
    }
    if (wasLinked && !selected) {
      effects.push({ day: day.name, kind: 'remove', detail: 'Remove the cycle slot from this day.' })
      return { ...day, exercises: day.exercises.filter((_, index) => index !== oldMatches[0]) }
    }
    if (!selected) {
      effects.push({ day: day.name, kind: 'unchanged', detail: 'Not linked.' })
      return day
    }
    if (wasLinked) {
      const index = oldMatches[0]
      const existing = day.exercises[index]
      const retained = options.includes(slotId(existing) || '')
      effects.push({ day: day.name, kind: 'reuse', detail: retained ? `Keep the existing ${existing.name} slot.` : `Replace the existing ${existing.name} slot with the first variant.` })
      return retained || !first ? day : { ...day, exercises: day.exercises.map((item, i) => i === index ? { ...first, sets: item.sets, alternatives: item.alternatives, routineSlotId: item.routineSlotId } : item) }
    }
    if (newMatches.length) {
      effects.push({ day: day.name, kind: 'reuse', detail: `Use the existing ${day.exercises[newMatches[0]].name} slot.` })
      return day
    }
    effects.push({ day: day.name, kind: 'add', detail: 'Add a slot for the first variant.' })
    return first ? { ...day, exercises: [...day.exercises, { ...first, routineSlotId: newSlotIds[day.name] }] } : day
  })
  const nextGroup: Rotation = { ...original, id: cycleId, name: draft.name.trim(), primaryDay: draft.days[0] || '', complementDay: draft.days[1] || '', days: [...draft.days], options: [...options], remainingIds: remaining }
  return { effects, errors, remaining, resetProgress, ...(errors.length ? {} : { result: { days: nextDays, rotations: original ? rotations.map(group => group.id === original.id ? nextGroup : group) : [...rotations, nextGroup] } }) }
}
