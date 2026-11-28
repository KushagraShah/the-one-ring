import { formatWorkoutDate } from './workoutDates'
import { useMemo, useRef, useState } from 'react'
import { ExternalLink, History } from 'lucide-react'
import { DetailView } from '../DetailView'
import type { Exercise } from './ExerciseLibrary'
import type { Workout } from './WorkoutSession'
import { recentPerformances } from './sessionLogic'
import { formatResult } from './ResultTable'
import { WorkoutStats } from './WorkoutStats'
import { CardioInsights } from './CardioInsights'
import { InfoTip } from '../InfoTip'
import { Sheet } from './Sheet'
import { SetupText } from './SetupText'
import { compareReps, occurrenceKey, strengthComparisonCandidates, type OccurrenceRef, type RepComparison } from './historySelectors'
import { legacyResultEligible } from './resultRules'
import { useInsightNow } from './insightPeriods'
import { RecordedEvidence } from './WorkoutReview'

const comparisonReasons = { ineligible: 'One result is not eligible for comparison.', identity: 'Exact variant identity is unavailable.', 'set-count': 'The two latest results have different set counts.', 'missing-or-invalid': 'A load or rep value is missing or not numeric.', 'load-mismatch': 'Corresponding set weights differ.' }

export function RepComparisonSummary({ comparison }: { comparison: RepComparison | null }) {
  if (!comparison) return <p>Two eligible strength results are needed for a rep comparison.</p>
  if (!comparison.comparable) return <p>Rep comparison unavailable: {comparisonReasons[comparison.reason]}</p>
  const difference = comparison.difference
  return <p>At the same set weights, the latest result had {difference === 0 ? 'the same total reps' : `${Math.abs(difference)} ${difference > 0 ? 'more' : 'fewer'} total reps`} than the previous result.</p>
}

export function ExerciseDetails({ exercise, workouts, onOpenWorkout, inline = false }: { exercise: Exercise; workouts: Workout[]; onOpenWorkout?: (ref: OccurrenceRef) => void; inline?: boolean }) {
  const [page, setPage] = useState(0)
  const [open, setOpen] = useState(false)
  const heading = useRef<HTMLDivElement>(null)
  const observedAt = useInsightNow()
  const changePage = (next: number) => { setPage(next); requestAnimationFrame(() => heading.current?.focus()) }
  const results = useMemo(() => open || inline ? recentPerformances(workouts, exercise, Infinity, true, observedAt) : [], [workouts, exercise, open, inline, observedAt])
  const currentPage = Math.min(page, Math.max(0, Math.ceil(results.length / 10) - 1))
  const records = results.map(record => ({ ...record, open: onOpenWorkout ? () => onOpenWorkout(record.ref) : undefined }))
  const cardioResults = results.filter(result => result.exercise.cardio?.done)
  const cardioType = exercise.kind === 'cardio' || (!exercise.kind && /treadmill/i.test(exercise.name))
  const comparisonCandidates = strengthComparisonCandidates(results, legacyResultEligible)
  const comparison = comparisonCandidates.length === 2 ? compareReps(comparisonCandidates[0].exercise, comparisonCandidates[1].exercise, legacyResultEligible) : null
  const content = <div className="exercise-context-body">
       <div ref={heading} tabIndex={-1} className="exercise-context-heading"><strong>{exercise.name}</strong>{exercise.equipment && <span>{exercise.equipment}</span>}</div>
      <div className="exercise-context-setup"><span className="context-label">MY SETUP</span>{exercise.note ? <SetupText text={exercise.note}/> : <p>No setup notes yet.</p>}</div>
      {exercise.instructions && <div className="exercise-context-setup"><span className="context-label">INSTRUCTIONS</span><p>{exercise.instructions}</p></div>}
      {exercise.video && <a className="context-reference" href={exercise.video} target="_blank" rel="noreferrer">Watch reference <ExternalLink size={13}/></a>}
       <div className="context-section-heading"><div><span className="context-label">YOUR PROGRESS</span><h3>Performance history</h3></div><span>{results.length} {results.length === 1 ? 'result' : 'results'}</span></div>
       <DetailView title="Exercise insights"><div className="context-insights"><div className="context-insights-heading"><strong>Exercise insights</strong><InfoTip label="About exercise insights">Results are for this exact exercise. Compare reps and notes as well as weight; a heavier set alone does not describe overall progress.</InfoTip></div>
           {(!cardioType || comparisonCandidates.length > 0) && <><p>Rep comparisons use the latest two eligible strength results for this exact variant.</p><RepComparisonSummary comparison={comparison}/>{comparison && <DetailView title="Rep comparison evidence"><p>The latest two eligible strength results for this exact variant. Rep comparisons require equal nonzero set counts, finite numeric reps and numerically matching corresponding weights. Blank loads are not zero.</p>{comparisonCandidates.map((record, index) => <section key={occurrenceKey(record.ref)}><h3>{index ? 'Previous strength result' : 'Latest strength result'}</h3><p>{formatWorkoutDate(record.date)}</p><RecordedEvidence exercise={record.exercise}/>{onOpenWorkout && <button className="text-button" data-history-focus={`comparison-${occurrenceKey(record.ref)}`} onClick={() => onOpenWorkout(record.ref)}>Open workout</button>}</section>)}</DetailView>}<WorkoutStats records={records.filter(result => result.exercise.sets.some(set => set.weight !== ''))}/></>}
          {(cardioType || cardioResults.length > 0) && <CardioInsights records={records.filter(result => result.exercise.cardio?.done)}/>}
        </div></DetailView>
       {results.length ? <div className="context-history">{results.slice(currentPage * 10, (currentPage + 1) * 10).map(({ date, exercise: result, ref }, index) => <div className="context-history-row" key={occurrenceKey(ref)}><div><time>{formatWorkoutDate(date)}</time><strong>{formatResult(result.sets, result.cardio)}</strong>{result.note && <p>{result.note}</p>}</div>{onOpenWorkout && <button className="text-button" data-history-focus={occurrenceKey(ref)} data-detail-result={currentPage * 10 + index} onClick={() => onOpenWorkout(ref)}>Open workout</button>}</div>)}</div> : <p className="context-empty">No exact-variant results yet. Older name-only records remain available in Activity.</p>}
        {results.length > 10 && <div className="library-actions"><button className="outline-button" disabled={currentPage === 0} onClick={() => changePage(currentPage - 1)}>Previous results</button><span>Page {currentPage + 1} of {Math.ceil(results.length / 10)}</span><button className="outline-button" disabled={(currentPage + 1) * 10 >= results.length} onClick={() => changePage(currentPage + 1)}>Next results</button></div>}
    </div>
  return inline ? content : <div className="exercise-context"><button className="exercise-context-toggle" type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}><History size={16}/><span>Exercise details and history</span><span aria-hidden="true">›</span></button>{open && <Sheet title={exercise.name} onClose={() => setOpen(false)}>{content}</Sheet>}</div>
}
