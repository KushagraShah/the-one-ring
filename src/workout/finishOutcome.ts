import type { Session } from './WorkoutSession'
import type { RoutineDay } from './RoutineBuilder'
import { exerciseComplete } from './sessionLogic'
import { advanceRotations, remainingRotationOptions, type Rotation } from './rotations'

/** The same result drives the preview, transaction and receipt. */
export function finishOutcome(session: Session, days: RoutineDay[], completed: string[], skippedDays: string[], rotations: Rotation[], unconfirmed: string[] = []) {
  const completedNames = session.exercises.filter(item => !session.skipped.includes(item.name) && exerciseComplete(session, item)).map(item => item.name)
  const skipped = session.exercises.filter(item => session.skipped.includes(item.name)).length
  const unfinished = session.exercises.length - completedNames.length - skipped
  const allSkipped = session.exercises.length > 0 && skipped === session.exercises.length
  // Modern free sessions have neither day nor routine identity and use this label.
  // Legacy sessions lack IDs, so retain name matching except for the ambiguous free label.
  const isRoutineDay = session.dayId
    ? days.some(day => day.id === session.dayId)
    : Boolean(session.routineId || session.day !== 'Free workout') && days.some(day => day.name === session.day)
  const dayEvent = isRoutineDay && (completedNames.length > 0 || allSkipped) ? (allSkipped ? 'skipped' as const : 'completed' as const) : null
  const alreadyAccounted = completed.includes(session.day)
  let nextCompleted = [...completed]
  if (dayEvent && !alreadyAccounted) nextCompleted.push(session.day)
  let nextSkipped = [...skippedDays]
  if (dayEvent) {
    nextSkipped = nextSkipped.filter(name => name !== session.day)
    if (allSkipped) nextSkipped.push(session.day)
  }
  const rollover = Boolean(dayEvent && days.length && nextCompleted.length === days.length)
  if (rollover) { nextCompleted = []; nextSkipped = [] }
  const nextRotations = isRoutineDay ? advanceRotations(rotations, session.exercises, completedNames) : rotations
  const advanced = rotations.flatMap((group, index) => {
    const next = nextRotations[index]
    return next !== group ? [{ name: group.name, remaining: remainingRotationOptions(next) }] : []
  })
  const describe = (past: boolean) => {
    const dayText = dayEvent ? alreadyAccounted ? `Routine day ${session.day} was already accounted for; its status ${past ? 'is' : 'will be'} ${dayEvent}.` : `Routine day ${session.day} ${past ? 'was' : 'will be'} marked ${dayEvent}.` : `No routine day ${past ? 'was' : 'will be'} accounted for.`
    const cycleText = advanced.length ? `Exercise cycles ${past ? 'advanced' : 'will advance'}: ${advanced.map(item => item.name).join(', ')}.` : `No exercise cycle ${past ? 'advanced' : 'will advance'}.`
    const skippedNames = session.exercises.filter(item => session.skipped.includes(item.name)).map(item => item.name)
    const unfinishedNames = session.exercises.filter(item => !session.skipped.includes(item.name) && !completedNames.includes(item.name)).map(item => item.name)
    const list = (names: string[]) => names.length ? `: ${names.join(', ')}` : ''
    return `${completedNames.length} recorded${list(completedNames)}. ${skipped} skipped${list(skippedNames)}. ${unfinished} unfinished${list(unfinishedNames)}. ${unconfirmed.length ? `Unconfirmed edits ${past ? 'were' : 'will be'} discarded: ${unconfirmed.join(', ')}. ` : ''}${dayText} ${rollover ? `The routine cycle ${past ? 'rolled' : 'will roll'} over to a fresh cycle.` : `The routine cycle ${past ? 'did' : 'will'} not roll over.`} ${cycleText}${session.exercises.length ? '' : ` An empty workout record ${past ? 'was' : 'will be'} retained; it does not count as training.`}`
  }
  return { completedNames, skipped, unfinished, dayEvent, rollover, nextCompleted, nextSkipped, nextRotations, advanced, summary: describe(false), receipt: describe(true) }
}
