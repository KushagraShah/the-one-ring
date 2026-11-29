import { formatWorkoutDate } from './workoutDates'
import { useEffect, useMemo, useState } from 'react'
import type { Exercise } from './ExerciseLibrary'
import type { Workout } from './WorkoutSession'
import { WorkoutStats } from './WorkoutStats'
import { CardioInsights } from './CardioInsights'
import { ExercisePicker } from './ExercisePicker'
import { EvidenceView, HistoryDialog } from './InsightRecords'
import { formatResult } from './ResultTable'
import { compareReps, occurrenceKey, strengthComparisonCandidates, type OccurrenceRef, type createHistorySelectors } from './historySelectors'
import { legacyResultEligible } from './resultRules'
import { useInsightNow } from './insightPeriods'

const reasons = { ineligible: 'One result is not eligible for comparison.', identity: 'Exact variant identity is unavailable.', 'set-count': 'The two latest results have different set counts.', 'missing-or-invalid': 'A load or rep value is missing or not numeric.', 'load-mismatch': 'Corresponding set weights differ.' }

export function ExerciseProgress({ workouts, library, history, onOpenWorkout, onOpenExercise, paused = false, openExerciseId, onCloseExternal }: { workouts: Workout[]; library: Exercise[]; history: ReturnType<typeof createHistorySelectors>; onOpenWorkout: (ref: OccurrenceRef) => void; onOpenExercise?: (exerciseId: string) => void; paused?: boolean; openExerciseId?: string; onCloseExternal?: () => void }) {
  const [id, setId] = useState('')
  const [page, setPage] = useState(0)
  const [showChart, setShowChart] = useState(false)
  const [chartRange, setChartRange] = useState('all')
  const [picker, setPicker] = useState(false)
  const [open, setOpen] = useState(false)
  const observedAt = useInsightNow()
  useEffect(() => { if (openExerciseId) { setId(openExerciseId); setPage(0); setShowChart(false); setChartRange('all'); setOpen(true) } }, [openExerciseId])
  const raw = useMemo(() => id ? history.raw(workouts).filter(record => record.exercise.exerciseId === id) : [], [workouts, id, history])
  const exercise = library.find(item => item.id === id)
  const title = exercise?.name || raw[0]?.exercise.name || 'Exercise history'
  const records = raw.map(record => ({ date: record.workout.date, exercise: record.exercise, ref: record.ref, open: () => onOpenWorkout(record.ref) }))
  const eligible = useMemo(() => id ? history.forExercise(workouts, { id, name: '' }, 'exact', observedAt, legacyResultEligible) : [], [workouts, id, observedAt, history])
  const comparisonCandidates = strengthComparisonCandidates(eligible, legacyResultEligible)
  const comparison = comparisonCandidates.length === 2 ? compareReps(comparisonCandidates[0].exercise, comparisonCandidates[1].exercise, legacyResultEligible) : null
  const pages = Math.max(1, Math.ceil(records.length / 10))
  const currentPage = Math.min(page, pages - 1)
  const close = () => { setOpen(false); if (openExerciseId) onCloseExternal?.() }
  return <section className="exercise-progress"><div className="context-section-heading"><div><span className="context-label">YOUR PROGRESS</span><h2>Exercise progress</h2></div></div><button className="outline-button progress-picker" onClick={() => { if (id) setOpen(true); else setPicker(true) }}>{id ? title : 'Choose an exercise'} <span aria-hidden="true">⌕</span></button>{id && <button className="text-button" onClick={() => setPicker(true)}>Choose another exercise</button>}
    {picker && !paused && <ExercisePicker exercises={library} onClose={() => setPicker(false)} onChoose={value => {
      setId(value); setPage(0); setShowChart(false); setChartRange('all'); setPicker(false); setOpen(true)
    }}/>}
    {open && id && <HistoryDialog title={title} paused={paused} onClose={close}><div className="exercise-progress-detail"><p>{exercise?.equipment || 'Equipment not available'} · {records.length} stored occurrences · {eligible.length} eligible results</p><p>History for this exact variant. Older name-only records are available in Workout history and are not assigned to this variant.</p><p>Rep comparisons use the latest two eligible strength results for this exact variant.</p>{comparison?.comparable ? <p>At matching weights: {comparison.difference > 0 ? '+' : ''}{comparison.difference} reps since the previous strength result.</p> : <p>{comparison ? `Rep comparison unavailable: ${reasons[comparison.reason]}` : 'Two eligible strength results are needed for a rep comparison.'}</p>}
      {exercise && onOpenExercise && <button className="outline-button" onClick={() => onOpenExercise(id)}>Exercise library</button>}
       {comparison && <EvidenceView title="Workouts in rep comparison" trigger="View compared workouts" paused={paused}><p>The latest two eligible strength results for this exact variant.</p>{comparisonCandidates.map((record, index) => <button className="evidence-row" key={occurrenceKey(record.ref)} data-occurrence={occurrenceKey(record.ref)} data-history-focus={`comparison-${occurrenceKey(record.ref)}`} onClick={() => onOpenWorkout(record.ref)}><time>{formatWorkoutDate(record.workout.date)}</time><span>{index ? 'Previous' : 'Latest'} · {formatResult(record.exercise.sets, record.exercise.cardio) || 'Not completed'}</span><span aria-hidden="true">›</span></button>)}</EvidenceView>}
      <div className="progress-tabs"><button aria-pressed={!showChart} className={!showChart ? 'active' : ''} onClick={() => setShowChart(false)}>History</button><button aria-pressed={showChart} className={showChart ? 'active' : ''} onClick={() => setShowChart(true)}>Trends</button></div>
      <div hidden={!showChart} className="exercise-progress-trends"><WorkoutStats records={records} selectedRange={chartRange} onRangeChange={setChartRange} paused={paused}/><CardioInsights records={records} selectedRange={chartRange} onRangeChange={setChartRange} paused={paused}/></div>
      <div hidden={showChart}>{records.length ? <><div className="context-history">{records.slice(currentPage * 10, (currentPage + 1) * 10).map(record => <button className="evidence-row" key={occurrenceKey(record.ref)} data-occurrence={occurrenceKey(record.ref)} data-history-focus={occurrenceKey(record.ref)} onClick={record.open}><time>{formatWorkoutDate(record.date)}</time><span>{record.exercise.skipped ? 'Skipped' : formatResult(record.exercise.sets, record.exercise.cardio) || 'Not completed'}{record.exercise.note && <small>{record.exercise.note}</small>}</span><span aria-hidden="true">›</span></button>)}</div>{pages > 1 && <div className="history-more"><button className="outline-button" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous results</button> <span>Page {currentPage + 1} of {pages}</span> <button className="outline-button" disabled={currentPage === pages - 1} onClick={() => setPage(currentPage + 1)}>Next results</button></div>}</> : <p>No stored occurrences for this exact variant.</p>}</div>
    </div></HistoryDialog>}
  </section>
}
