import { formatWorkoutDate } from './workoutDates'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Search } from 'lucide-react'
import type { Exercise } from './ExerciseLibrary'
import type { Workout } from './WorkoutSession'
import { WorkoutStats } from './WorkoutStats'
import { CardioInsights } from './CardioInsights'
import { ExercisePicker } from './ExercisePicker'
import { formatResult } from './ResultTable'
import { compareReps, occurrenceKey, strengthComparisonCandidates, type OccurrenceRef, type createHistorySelectors } from './historySelectors'
import { trackingEvidence } from './trackingEvidence'
import { RepComparisonSummary } from './ExerciseDetails'
import { inInsightPeriod, useInsightNow } from './insightPeriods'
import { legacyResultEligible } from './resultRules'
import { InfoTip } from '../InfoTip'
import { resultExerciseKey } from './occurrenceLedger'

export function ExerciseProgress({ workouts, visibleWorkouts = workouts, resultFilter = '', library, history, onOpenWorkout, onOpenExercise, paused = false, openExerciseId }: { workouts: Workout[]; visibleWorkouts?: Workout[]; resultFilter?: string; library: Exercise[]; history: ReturnType<typeof createHistorySelectors>; onOpenWorkout: (ref: OccurrenceRef) => void; onOpenExercise?: (exerciseId: string) => void; paused?: boolean; openExerciseId?: string; onCloseExternal?: () => void }) {
  const [id, setId] = useState('')
  const [page, setPage] = useState(0)
  const [tab, setTab] = useState('history')
  const [picker, setPicker] = useState(false)
  const chooser = useRef<HTMLButtonElement>(null)
  const now = useInsightNow()
  useEffect(() => { if (openExerciseId) { setId(openExerciseId); setPage(0); setTab('history') } }, [openExerciseId])
  const raw = useMemo(() => { const visible = new Set(visibleWorkouts); return history.raw(workouts).filter(record => visible.has(record.workout) && (!id || record.exercise.exerciseId === id) && (!resultFilter || resultExerciseKey(record.exercise) === resultFilter)) }, [workouts, visibleWorkouts, resultFilter, id, history])
  const exercise = library.find(item => item.id === id)
  const title = exercise?.name || raw.find(record => record.exercise.exerciseId === id)?.exercise.name || 'Choose an exercise'
  const records = raw.map(record => ({ date: record.workout.date, day: record.workout.day, exercise: record.exercise, ref: record.ref, open: () => onOpenWorkout(record.ref) }))
  const tracking = trackingEvidence(exercise, records, now)
  const candidates = strengthComparisonCandidates(records.filter(record => legacyResultEligible(record.exercise) && inInsightPeriod(record.date, Infinity, now)), legacyResultEligible)
  const comparison = candidates.length === 2 ? compareReps(candidates[0].exercise, candidates[1].exercise, legacyResultEligible) : null
  const pages = Math.max(1, Math.ceil(records.length / 10)), currentPage = Math.min(page, pages - 1)
  return <section className="exercise-progress activity-exercises">
    <div className="exercise-view-toolbar"><button ref={chooser} className="outline-button progress-picker" aria-haspopup="dialog" onClick={() => setPicker(true)}><Search size={17}/><span>{id ? title : 'Choose an exercise'}</span></button>{id && <><button className="text-button" onClick={() => { setId(''); setPage(0); setTab('history') }}>All results</button>{exercise && onOpenExercise && <a href={`#library-${id}`} onClick={event => { event.preventDefault(); onOpenExercise(id) }}>Library: {title}</a>}</>}</div>
    {picker && !paused && <ExercisePicker exercises={library} onClose={() => setPicker(false)} onChoose={value => { setId(value); setPage(0); setTab('history'); setPicker(false); requestAnimationFrame(() => chooser.current?.focus()) }}/ >}
    <div className="progress-tabs" aria-label="Exercise view"><button aria-pressed={tab === 'history'} className={tab === 'history' ? 'active' : ''} onClick={() => setTab('history')}>History</button><button disabled={!id} aria-pressed={tab === 'trends'} className={tab === 'trends' ? 'active' : ''} onClick={() => setTab('trends')}>Trends</button></div>
    <div hidden={tab !== 'trends'} className="exercise-progress-trends">{id && <>{tracking.mixed && <p className="history-count">History contains both strength and cardio records. Each trend uses its own recorded values.</p>}{tracking.strength && <><div className="comparison-summary"><RepComparisonSummary comparison={comparison}/><InfoTip label="About rep comparison">The latest two eligible strength results need equal set counts, numeric reps and matching weights. Blank loads are not zero.</InfoTip></div>{comparison && <div className="comparison-sources">{candidates.map((record, index) => <a href={`#workout-${record.ref.workoutKey}`} key={occurrenceKey(record.ref)} data-history-focus={`comparison-${occurrenceKey(record.ref)}`} onClick={event => { event.preventDefault(); record.open() }}>{index ? 'Previous' : 'Latest'}: {formatWorkoutDate(record.date)}</a>)}</div>}<WorkoutStats records={records.filter(record => record.exercise.sets.length > 0)} paused={paused || tab !== 'trends'}/ ></>}{tracking.cardio && <CardioInsights records={records.filter(record => record.exercise.cardio?.done)} paused={paused || tab !== 'trends'}/ >}{!tracking.strength && !tracking.cardio && <p>No eligible recorded data for trends yet.</p>}</>}</div>
    <div hidden={tab !== 'history'}><p className="history-count">{records.length} {id ? 'results for this variant' : 'recorded results · including skipped and unfinished'}</p>{records.length ? <><div className="ledger-scroll"><table className="workout-ledger"><thead><tr><th>Date / workout</th>{!id && <th>Exercise</th>}<th>Result</th><th>Note</th></tr></thead><tbody>{records.slice(currentPage * 10, (currentPage + 1) * 10).map(record => <tr key={occurrenceKey(record.ref)}><td><a href={`#workout-${record.ref.workoutKey}`} data-occurrence={occurrenceKey(record.ref)} data-history-focus={occurrenceKey(record.ref)} onClick={event => { event.preventDefault(); record.open() }}>{formatWorkoutDate(record.date)} · {record.day}</a></td>{!id && <td>{record.exercise.name}</td>}<td>{record.exercise.skipped ? 'Skipped' : formatResult(record.exercise.sets, record.exercise.cardio) || 'Not completed'}</td><td>{record.exercise.note || '—'}</td></tr>)}</tbody></table></div><div className="history-more"><button className="outline-button" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous</button><span>Page {currentPage + 1} of {pages}</span><button className="outline-button" disabled={currentPage === pages - 1} onClick={() => setPage(currentPage + 1)}>Next</button></div></> : <p>No stored results for this exact variant.</p>}</div>
  </section>
}
