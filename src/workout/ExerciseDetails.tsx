import { formatWorkoutDate } from './workoutDates'
import { useMemo, useRef, useState } from 'react'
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
  const [insights, setInsights] = useState(false)
  const heading = useRef<HTMLDivElement>(null)
  const insightsButton = useRef<HTMLButtonElement>(null)
  const insightsHeading = useRef<HTMLHeadingElement>(null)
  const observedAt = useInsightNow()
  const changePage = (next: number) => { setPage(next); requestAnimationFrame(() => heading.current?.focus()) }
  const results = useMemo(() => (open || inline) && exercise.id ? workoutHistory.raw(workouts).filter(record => record.exercise.exerciseId === exercise.id).map(record => ({ ...record, date: record.workout.date })) : [], [workouts, exercise.id, open, inline])
  const eligible = useMemo(() => open || inline ? recentPerformances(workouts, exercise, Infinity, true, observedAt) : [], [workouts, exercise, open, inline, observedAt])
  const currentPage = Math.min(page, Math.max(0, Math.ceil(results.length / 10) - 1))
  const records = results.map(record => ({ ...record, open: onOpenWorkout ? () => onOpenWorkout(record.ref) : undefined }))
  const cardioResults = results.filter(result => result.exercise.cardio?.done)
  const cardioType = exercise.kind === 'cardio' || (!exercise.kind && /treadmill/i.test(exercise.name))
  const comparisonCandidates = strengthComparisonCandidates(eligible, legacyResultEligible)
  const comparison = comparisonCandidates.length === 2 ? compareReps(comparisonCandidates[0].exercise, comparisonCandidates[1].exercise, legacyResultEligible) : null
  const content = <div className="exercise-context-body">
       <div hidden={insights}>
       <div ref={heading} tabIndex={-1} className="exercise-context-heading"><strong>{exercise.name}</strong>{exercise.equipment && <span>{exercise.equipment}</span>}</div>
      <div className="exercise-context-setup"><span className="context-label">MY SETUP</span>{exercise.note ? <SetupText text={exercise.note}/> : <p>No setup notes yet.</p>}</div>
      {exercise.instructions && <div className="exercise-context-setup"><span className="context-label">INSTRUCTIONS</span><p>{exercise.instructions}</p></div>}
      {exercise.video && <a className="context-reference" href={exercise.video} target="_blank" rel="noreferrer">Watch reference <ExternalLink size={13}/></a>}
       <div className="context-section-heading"><div><span className="context-label">YOUR PROGRESS</span><h3>Performance history</h3></div><span>{results.length} {results.length === 1 ? 'result' : 'results'}</span></div>
       <button ref={insightsButton} className="outline-button" onClick={() => { setInsights(true); requestAnimationFrame(() => insightsHeading.current?.focus()) }}>Exercise insights</button>
       {results.length ? <div className="context-history"><div className="history-column-headings" aria-hidden="true"><span>Date</span><span>Result</span><span>Note</span><span /></div>{results.slice(currentPage * 10, (currentPage + 1) * 10).map(({ date, exercise: result, ref }, index) => {
         const content = <><time>{formatWorkoutDate(date)}</time><strong>{result.skipped ? 'Skipped' : formatResult(result.sets, result.cardio) || 'Not completed'}</strong><span>{result.note || '—'}</span><span aria-hidden="true">›</span></>
         return onOpenWorkout ? <button className="context-history-row" key={occurrenceKey(ref)} data-history-focus={occurrenceKey(ref)} data-detail-result={currentPage * 10 + index} onClick={() => onOpenWorkout(ref)}>{content}</button> : <div className="context-history-row" key={occurrenceKey(ref)}>{content}</div>
       })}</div> : <p className="context-empty">No exact-variant results yet. Older name-only records remain available in Activity.</p>}
        {results.length > 10 && <div className="library-actions"><button className="outline-button" disabled={currentPage === 0} onClick={() => changePage(currentPage - 1)}>Previous results</button><span>Page {currentPage + 1} of {Math.ceil(results.length / 10)}</span><button className="outline-button" disabled={(currentPage + 1) * 10 >= results.length} onClick={() => changePage(currentPage + 1)}>Next results</button></div>}
       </div>
       <div hidden={!insights} className="context-insights"><button className="back-link" onClick={() => { setInsights(false); requestAnimationFrame(() => insightsButton.current?.focus()) }}>← Return to exercise</button><div className="context-insights-heading"><h2 ref={insightsHeading} tabIndex={-1}>Exercise insights</h2><InfoTip label="About exercise insights">Results are for this exact exercise. Compare reps and notes as well as weight; a heavier set alone does not describe overall progress.</InfoTip></div>
           {(!cardioType || comparisonCandidates.length > 0) && <><p>Rep comparisons use the latest two eligible strength results for this exact variant.</p><RepComparisonSummary comparison={comparison}/>{comparison && <div><p>Equal set counts, numeric reps and matching weights are required. Blank loads are not zero.</p>{comparisonCandidates.map((record, index) => { const content = <><time>{formatWorkoutDate(record.date)}</time><span>{index ? 'Previous' : 'Latest'} · {formatResult(record.exercise.sets, record.exercise.cardio) || 'Not completed'}</span><span aria-hidden="true">›</span></>; return onOpenWorkout ? <button className="evidence-row" key={occurrenceKey(record.ref)} data-history-focus={`comparison-${occurrenceKey(record.ref)}`} onClick={() => onOpenWorkout(record.ref)}>{content}</button> : <div className="evidence-row" key={occurrenceKey(record.ref)}>{content}</div> })}</div>}<WorkoutStats paused={paused} records={records.filter(result => result.exercise.sets.some(set => set.weight !== ''))}/></>}
          {(cardioType || cardioResults.length > 0) && <CardioInsights paused={paused} records={records.filter(result => result.exercise.cardio?.done)}/>}
        </div>
    </div>
  return inline ? content : <div className="exercise-context"><button className="exercise-context-toggle" type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}><History size={16}/><span>Exercise details and history</span><span aria-hidden="true">›</span></button>{open && <Sheet title={exercise.name} onClose={() => setOpen(false)}>{content}</Sheet>}</div>
}
