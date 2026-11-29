import { useMemo, useState } from 'react'
import { ChoiceSelect } from '../ChoiceSelect'
import type { Exercise } from './ExerciseLibrary'
import type { Rotation } from './rotations'
import { remainingRotationOptions } from './rotations'
import { formatWorkoutDate, parseWorkoutDate } from './workoutDates'
import { EvidenceView } from './InsightRecords'

/** Explicit completed selector events only; never synthesize from plans or replacements. */
export type ExerciseCycleSelection = { id: string; routineId: string; cycleId: string; exerciseId: string; workoutId: string; at: string; resultId?: string; exerciseName?: string; cycleName?: string }
export type ExerciseCycleRoutine = { id: string; name: string; rotations?: Rotation[] }

export function cycleSelectionHistory(selections: readonly ExerciseCycleSelection[] | undefined, routineId?: string, cycleId?: string) {
  return (selections || []).filter(item => item.routineId === routineId && item.cycleId === cycleId).sort((a, b) => {
    const first = parseWorkoutDate(a.at), second = parseWorkoutDate(b.at)
    return first.precision === 'invalid' ? second.precision === 'invalid' ? 0 : 1 : second.precision === 'invalid' ? -1 : second.order - first.order
  })
}

export function ExerciseCycleCoverage({ routines, selections, library, onOpenWorkout, paused }: { routines?: ExerciseCycleRoutine[]; selections?: ExerciseCycleSelection[]; library: Exercise[]; onOpenWorkout: (id: string, selection?: ExerciseCycleSelection) => void; paused?: boolean }) {
  const [routineId, setRoutineId] = useState('')
  const [cycleId, setCycleId] = useState('')
  const [page, setPage] = useState(0)
  const routine = routines?.find(item => item.id === routineId) || routines?.[0]
  const cycles = useMemo(() => {
    const options = new Map((routine?.rotations || []).map(item => [item.id, item.name]))
    for (const event of selections || []) if (event.routineId === routine?.id && !options.has(event.cycleId)) options.set(event.cycleId, `${event.cycleName || 'Recorded exercise cycle'} (no longer in routine)`)
    return [...options.entries()]
  }, [routine, selections])
  const selectedCycleId = cycles.some(([id]) => id === cycleId) ? cycleId : cycles[0]?.[0]
  const cycle = routine?.rotations?.find(item => item.id === selectedCycleId)
  const due = cycle ? remainingRotationOptions(cycle) : []
  const hasCurrentPass = Boolean(cycle?.remainingIds?.length)
  const events = useMemo(() => cycleSelectionHistory(selections, routine?.id, selectedCycleId), [selections, routine?.id, selectedCycleId])
  const pages = Math.max(1, Math.ceil(events.length / 10)), current = Math.min(page, pages - 1)
  const name = (id: string) => {
    const matches = library.filter(item => item.id === id)
    return matches.length === 1 ? `${matches[0].name}${matches[0].equipment ? ` · ${matches[0].equipment}` : ''}` : `Variant ${id} (library entry unavailable or ambiguous)`
  }
  return <section className="history-section"><h2>Exercise cycle coverage</h2><p>See variants completed and still due in the current pass. Only completed choices made through the exercise cycle selector count.</p>
    {!routines ? <p>Cycle coverage is not recorded here.</p> : !routines.length ? <p>No routines available.</p> : <>
      <label>Routine <ChoiceSelect label="Coverage routine" value={routine?.id || ''} onChange={value => { setRoutineId(value); setCycleId(''); setPage(0) }}>{routines.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</ChoiceSelect></label>
      {!selectedCycleId ? <p>No exercise cycles in this routine.</p> : <>
        <label>Exercise cycle <ChoiceSelect label="Exercise cycle" value={selectedCycleId} onChange={value => { setCycleId(value); setPage(0) }}>{cycles.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</ChoiceSelect></label>
        {cycle ? <><p>Current pass follows the saved rotation state. When every variant is completed, a fresh pass starts.</p>{!hasCurrentPass && <p>Completed variants in this older pass were not recorded. The saved rotation still determines which variant is next.</p>}<ul className="cycle-coverage-list">{cycle.options.map(id => <li key={id}>{name(id)} · {hasCurrentPass ? due.includes(id) ? 'Due in current pass' : 'Completed in current pass' : 'Completion in current pass not recorded'}</li>)}</ul></> : <p>This cycle is no longer in the routine. Current coverage is unavailable; recorded selections are retained.</p>}
        {!selections && <p>Selection history not recorded.</p>}
        <EvidenceView title="Recorded exercise cycle selections" trigger="View cycle selections" paused={paused}><p>History records selector choices, without inferring older choices or pass boundaries. Other substitutions and extra exercises do not count.</p>{!selections ? <p>Selection history not recorded.</p> : !events.length ? <p>No recorded selections for this cycle. Older selection history may not have been recorded.</p> : <><div>{events.slice(current * 10, (current + 1) * 10).map(event => <div className="cycle-selection-row" key={event.id}><span>{formatWorkoutDate(event.at)} · {event.exerciseName || name(event.exerciseId)}</span><button className="text-button" data-history-focus={`cycle-selection-${event.id}`} aria-label={`View workout for ${event.exerciseName || name(event.exerciseId)}, ${formatWorkoutDate(event.at)}`} onClick={() => onOpenWorkout(event.workoutId, event)}>View workout ›</button></div>)}</div>{pages > 1 && <div className="history-more"><button className="outline-button" disabled={current === 0} onClick={() => setPage(current - 1)}>Previous selections</button> <span>Page {current + 1} of {pages}</span> <button className="outline-button" disabled={current === pages - 1} onClick={() => setPage(current + 1)}>Next selections</button></div>}</>}</EvidenceView>
      </>}
    </>}
  </section>
}
