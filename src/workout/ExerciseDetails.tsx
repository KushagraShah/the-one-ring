import { formatWorkoutDate } from './workoutDates'
import { useMemo, useState } from 'react'
import { ExternalLink, History } from 'lucide-react'
import type { Exercise } from './ExerciseLibrary'
import type { Workout } from './WorkoutSession'
import { recentPerformances } from './sessionLogic'
import { formatResult } from './ResultTable'
import { WorkoutStats } from './WorkoutStats'
import { CardioInsights } from './CardioInsights'
import { InfoTip } from '../InfoTip'
import { Sheet } from './Sheet'
import { SetupText } from './SetupText'
import { compareReps, occurrenceKey, strengthComparisonCandidates, workoutHistory, type OccurrenceRef, type RepComparison } from './historySelectors'
import { legacyResultEligible } from './resultRules'
import { useInsightNow } from './insightPeriods'
import { trackingEvidence } from './trackingEvidence'

const comparisonReasons = { ineligible: 'One result is not eligible for comparison.', identity: 'Exact variant identity is unavailable.', 'set-count': 'The two latest results have different set counts.', 'missing-or-invalid': 'A load or rep value is missing or not numeric.', 'load-mismatch': 'Corresponding set weights differ.' }

export function RepComparisonSummary({ comparison }: { comparison: RepComparison | null }) {
  if (!comparison) return <p>Two eligible strength results are needed for a rep comparison.</p>
  if (!comparison.comparable) return <p>Rep comparison unavailable: {comparisonReasons[comparison.reason]}</p>
  const difference = comparison.difference
  return <p>At the same set weights, the latest result had {difference === 0 ? 'the same total reps' : `${Math.abs(difference)} ${difference > 0 ? 'more' : 'fewer'} total reps`} than the previous result.</p>
}

export function ExerciseDetails({ exercise, workouts, onOpenWorkout, inline = false, paused = false }: { exercise: Exercise; workouts: Workout[]; onOpenWorkout?: (ref: OccurrenceRef) => void; inline?: boolean; paused?: boolean }) {
  const [page, setPage] = useState(0)
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState('setup')
  const observedAt = useInsightNow()
  const results = useMemo(() => (open || inline) && exercise.id ? workoutHistory.raw(workouts).filter(record => record.exercise.exerciseId === exercise.id).map(record => ({ ...record, date: record.workout.date })) : [], [workouts, exercise.id, open, inline])
  const eligible = useMemo(() => open || inline ? recentPerformances(workouts, exercise, Infinity, true, observedAt) : [], [workouts, exercise, open, inline, observedAt])
  const currentPage = Math.min(page, Math.max(0, Math.ceil(results.length / 10) - 1))
  const records = results.map(record => ({ ...record, open: onOpenWorkout ? () => onOpenWorkout(record.ref) : undefined }))
  const tracking = trackingEvidence(exercise, records, observedAt)
  const comparisonCandidates = strengthComparisonCandidates(eligible, legacyResultEligible)
  const comparison = comparisonCandidates.length === 2 ? compareReps(comparisonCandidates[0].exercise, comparisonCandidates[1].exercise, legacyResultEligible) : null
  let reference: string | undefined
  try { const url = new URL(exercise.video || ''); if (['https:', 'http:'].includes(url.protocol)) reference = url.href } catch { /* Invalid imported references are not actionable links. */ }
  const content = <div className="exercise-context-body">
      <div className="progress-tabs" aria-label="Library exercise views">{['setup', 'history', 'trends'].map(item => <button key={item} className={tab === item ? 'active' : ''} aria-pressed={tab === item} onClick={() => setTab(item)}>{item[0].toUpperCase() + item.slice(1)}</button>)}</div>
      <div hidden={tab !== 'setup'}><div className="exercise-context-setup"><h3>My setup</h3>{exercise.note ? <SetupText text={exercise.note}/> : <p>No setup notes yet.</p>}</div>
      {exercise.instructions && <div className="exercise-context-setup"><h3>Instructions</h3><p>{exercise.instructions}</p></div>}
      {reference && <a className="context-reference" href={reference} target="_blank" rel="noopener noreferrer">Watch reference <ExternalLink size={13}/></a>}</div>
      <div hidden={tab !== 'history'}><p className="history-count">{results.length} {results.length === 1 ? 'result' : 'results'}<InfoTip label="About exercise history">History uses this exact variant's ID. Older name-only records remain in Activity and are not assigned to a variant.</InfoTip></p>
       {results.length ? <div className="context-history"><div className="history-column-headings" aria-hidden="true"><span>Date / workout</span><span>Result</span><span>Note</span><span /></div>{results.slice(currentPage * 10, (currentPage + 1) * 10).map(({ date, workout, exercise: result, ref }, index) => {
          const content = <><time>{formatWorkoutDate(date)} · {workout.day}</time><strong>{result.skipped ? 'Skipped' : formatResult(result.sets, result.cardio) || 'Not completed'}</strong><span>{result.note || '—'}</span><span aria-hidden="true">›</span></>
          return onOpenWorkout ? <a href={`#workout-${ref.workoutKey}`} className="context-history-row" key={occurrenceKey(ref)} data-history-focus={occurrenceKey(ref)} data-detail-result={currentPage * 10 + index} onClick={event => { event.preventDefault(); onOpenWorkout(ref) }}>{content}</a> : <div className="context-history-row" key={occurrenceKey(ref)}>{content}</div>
       })}</div> : <p className="context-empty">No exact-variant results yet. Older name-only records remain available in Activity.</p>}
         {results.length > 10 && <div className="library-actions"><button className="outline-button" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous results</button><span>Page {currentPage + 1} of {Math.ceil(results.length / 10)}</span><button className="outline-button" disabled={(currentPage + 1) * 10 >= results.length} onClick={() => setPage(currentPage + 1)}>Next results</button></div>}
       </div>
        <div hidden={tab !== 'trends'} className="context-insights">{tracking.mixed && <p>Mixed tracking history: strength and cardio are shown separately.</p>}
            {tracking.strength && <><div className="comparison-summary"><RepComparisonSummary comparison={comparison}/><InfoTip label="About rep comparison">The latest two eligible strength results need equal set counts, numeric reps and matching weights. Blank loads are not zero. A heavier set alone does not describe overall progress.</InfoTip></div>{comparison && <div className="comparison-sources">{comparisonCandidates.map((record, index) => onOpenWorkout ? <a href={`#workout-${record.ref.workoutKey}`} key={occurrenceKey(record.ref)} data-history-focus={`comparison-${occurrenceKey(record.ref)}`} onClick={event => { event.preventDefault(); onOpenWorkout(record.ref) }}>{index ? 'Previous' : 'Latest'}: {formatWorkoutDate(record.date)}</a> : <span key={occurrenceKey(record.ref)}>{index ? 'Previous' : 'Latest'}: {formatWorkoutDate(record.date)}</span>)}</div>}<WorkoutStats paused={paused || tab !== 'trends'} records={records.filter(result => result.exercise.sets.length > 0)}/></>}
           {tracking.cardio && <CardioInsights paused={paused || tab !== 'trends'} records={records.filter(result => result.exercise.cardio?.done)}/>}{!tracking.strength && !tracking.cardio && <p>No eligible recorded data for trends yet.</p>}
        </div>
    </div>
  return inline ? content : <div className="exercise-context"><button className="exercise-context-toggle" type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}><History size={16}/><span>Exercise details and history</span><span aria-hidden="true">›</span></button>{open && <Sheet title={exercise.name} onClose={() => setOpen(false)}>{content}</Sheet>}</div>
}
