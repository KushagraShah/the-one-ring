import { DetailView } from '../DetailView'
import { ChoiceSelect } from '../ChoiceSelect'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useDraftCapture } from '../app/DraftCapture'
import { useScopedConfirm } from '../AppDialog'
import type { Workout, WorkoutExercise } from './WorkoutSession'
import type { Exercise } from './ExerciseLibrary'
import { WorkoutReview } from './WorkoutReview'
import { ResultTable } from './ResultTable'
import type { CycleEvent } from './backup'
import { Insights } from './Insights'
import { ExerciseProgress } from './ExerciseProgress'
import { formatWorkoutDate, localDay as dayOf, parseWorkoutDate } from './workoutDates'
import { workoutHistory, occurrenceKey, type OccurrenceRef, type WorkoutRef, type HistoryOrigin, type HistoryTarget } from './historySelectors'
import { legacyResultEligible } from './resultRules'
import { inInsightPeriod, useInsightNow } from './insightPeriods'
import { EvidenceView, HistoryDialog, HistoryNoticeContext } from './InsightRecords'
import { ExerciseLibrary, type ExerciseLibraryTarget } from './ExerciseLibrary'
import { filterOccurrences, resultExerciseKey, routineKey } from './occurrenceLedger'

const PAGE_SIZE = 10
const keyFor = resultExerciseKey
const localDay = (date: string) => { const value = parseWorkoutDate(date); return value.precision === 'invalid' ? '' : value.day }
type Props = { workouts: Workout[]; library: Exercise[]; cycleHistory: { routine: string; event: CycleEvent }[]; openWorkoutId?: string; historyTarget?: HistoryTarget; target?: HistoryTarget & { key: string }; onHistoryReturn?: (origin: HistoryOrigin) => void; onReturn?: (origin: HistoryOrigin) => void; onSaveLibrary?: (library: Exercise[]) => void; onDeleteExercise?: (exercise: Exercise) => void; onSave: (workoutIndex: number, exerciseIndex: number, exercise: WorkoutExercise) => void; onSaveWorkout: (workoutIndex: number, workout: Workout) => void }

export function Activity({ workouts, library, cycleHistory, openWorkoutId, historyTarget: suppliedTarget, target: requestedTarget, onHistoryReturn, onReturn, onSaveLibrary, onDeleteExercise, onSave, onSaveWorkout }: Props) {
  const historyTarget = suppliedTarget || requestedTarget
  const confirmAction = useScopedConfirm()
  const history = workoutHistory
  const origin = useRef<HistoryOrigin | null>(null)
  const externalOrigin = useRef<HistoryOrigin | null>(null)
  const externalDirect = useRef(false)
  const target = useRef<OccurrenceRef | null>(null)
  const [notice, setNotice] = useState('')
  const [highlight, setHighlight] = useState<OccurrenceRef | null>(null)
  const [detailIndex, setDetailIndex] = useState<number | null>(null)
  const detailOrigin = useRef<{ scroll: number; focus: HTMLElement | null } | null>(null)
  const [selectedRef, setSelectedRef] = useState<WorkoutRef | null>(() => {
    const indices = openWorkoutId && !historyTarget ? workouts.flatMap((item, index) => item.id === openWorkoutId ? [index] : []) : []
    return indices.length === 1 ? history.workoutRefs(workouts)[indices[0]] : null
  })
  const [exerciseKey, setExerciseKey] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [routineFilter, setRoutineFilter] = useState('')
  const [page, setPage] = useState(0)
  const [cyclePage, setCyclePage] = useState(0)
  const [cycleDetail, setCycleDetail] = useState<{ routine: string; event: CycleEvent } | null>(null)
  const [editingDate, setEditingDate] = useState(false)
  const [dateDraft, setDateDraft] = useState('')
  const [externalExerciseId, setExternalExerciseId] = useState<string>()
  const [canonicalTarget, setCanonicalTarget] = useState<ExerciseLibraryTarget>()
  const [nestedTarget, setNestedTarget] = useState<(HistoryTarget & { key: string })>()
  const canonicalOrigin = useRef<HistoryOrigin | null>(null)
  const resultDrafts = useRef(new Map<string, boolean>())
  const refs = useMemo(() => history.workoutRefs(workouts), [history, workouts])
  const selectedWorkout = selectedRef ? refs.findIndex(ref => ref.workoutKey === selectedRef.workoutKey) : -1
  const workout = selectedWorkout < 0 ? null : workouts[selectedWorkout]
  const selectedRecords = useMemo(() => workout ? history.raw([workout]) : [], [workout, history])
  const now = useInsightNow()

  const captureOrigin = (view: HistoryOrigin['view'], range?: number, offset?: number): HistoryOrigin => {
    const focus = document.activeElement instanceof HTMLElement || document.activeElement instanceof SVGElement ? document.activeElement : null
    const scope = focus?.closest('dialog, .history-surface')
    const candidates = Array.from((scope || document).querySelectorAll('[data-history-focus]')).filter(element => element.getClientRects().length > 0)
    return { view, exerciseKey, from, to, page, range, offset, scroll: window.scrollY, focus, focusKey: focus?.getAttribute('data-history-focus') || undefined, focusScope: scope?.id || focus?.closest('[data-library-scope]')?.id, focusIndex: focus ? candidates.indexOf(focus) : -1 }
  }
  const restoreSupportingFocus = (previous: HistoryOrigin | null) => requestAnimationFrame(() => requestAnimationFrame(() => {
    window.scrollTo(0, previous?.scroll || 0)
    const scope = previous?.focusScope ? document.getElementById(previous.focusScope) : null
    const root = scope || document
    const candidates = Array.from(root.querySelectorAll<HTMLElement | SVGElement>('[data-history-focus]')).filter(element => element.getClientRects().length > 0)
    const exact = previous?.focusKey ? candidates.find(element => element.getAttribute('data-history-focus') === previous.focusKey) : previous?.focus?.isConnected && previous.focus.getClientRects().length ? previous.focus : undefined
    const fallback = candidates[Math.min(Math.max(previous?.focusIndex || 0, 0), candidates.length - 1)] || scope?.querySelector<HTMLElement>('.exercise-context-heading, h2') || document.getElementById('workout-review-heading') || document.getElementById('activity-heading')
    ;(exact || fallback)?.focus({ preventScroll: true })
    if (!exact && previous?.focus) setNotice('The originating control is no longer available. Focus moved to its heading.')
  }))
  const openCanonical = (exerciseId: string) => {
    if (library.filter(item => item.id === exerciseId).length !== 1) { setNotice('The exact library entry is unavailable or ambiguous. The recorded snapshot is retained.'); return }
    canonicalOrigin.current = captureOrigin(review ? 'history' : 'exercise')
    setCanonicalTarget({ key: crypto.randomUUID(), exerciseId })
  }
  const closeCanonical = () => { setCanonicalTarget(undefined); restoreSupportingFocus(canonicalOrigin.current) }
  const openCanonicalHistory = (next: { kind: 'occurrence'; ref: OccurrenceRef } | { kind: 'exercise'; exerciseId: string }) => setNestedTarget({ ...next, key: crypto.randomUUID(), origin: captureOrigin('library') })
  const returnToCanonical = (previous: HistoryOrigin) => { setNestedTarget(undefined); if (previous.notice) setNotice(previous.notice); restoreSupportingFocus(previous) }
  const openWorkout = (index: number, ref?: OccurrenceRef, view: HistoryOrigin['view'] = 'history', range?: number, offset?: number) => {
    origin.current = captureOrigin(view, range, offset)
    detailOrigin.current = null
    target.current = ref || null
    setNotice(''); setHighlight(ref || null); setSelectedRef(refs[index]); setDetailIndex(ref?.resultIndex ?? null); setEditingDate(false)
    window.scrollTo(0, 0)
    requestAnimationFrame(() => requestAnimationFrame(() => { if (!ref) document.getElementById('workout-review-heading')?.focus() }))
  }
  const openOccurrence = (ref: OccurrenceRef, view: 'exercise' | 'insights' = 'exercise', range?: number, offset?: number) => {
    const record = history.resolve(workouts, ref)
    if (record) openWorkout(record.ref.workoutIndex, record.ref, view, range, offset)
    else setNotice('This exact occurrence is no longer available. No other result was selected.')
  }
  useEffect(() => {
    if (!historyTarget) return
    setSelectedRef(null); setHighlight(null); setExternalExerciseId(undefined)
    externalOrigin.current = historyTarget.origin
    externalDirect.current = historyTarget.kind !== 'exercise'
    if (historyTarget.kind === 'exercise') { setSelectedRef(null); setExternalExerciseId(historyTarget.exerciseId); return }
    const record = historyTarget.kind === 'occurrence' ? history.resolve(workouts, historyTarget.ref) : undefined
    const indices = historyTarget.kind === 'workout' ? workouts.flatMap((item, index) => item.id === historyTarget.workoutId ? [index] : []) : []
    const index = record?.ref.workoutIndex ?? (indices.length === 1 ? indices[0] : -1)
    if (index >= 0) { openWorkout(index, record?.ref); origin.current = historyTarget.origin }
    else setNotice('The requested exact history record is unavailable or ambiguous. No other result was selected.')
    // A target is a navigation request; subsequent corrections must not reopen it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [historyTarget?.key ?? historyTarget])
  useEffect(() => {
    if (!openWorkoutId || historyTarget) return
    const indices = workouts.flatMap((item, index) => item.id === openWorkoutId ? [index] : [])
    if (indices.length === 1) openWorkout(indices[0])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openWorkoutId])

  useDraftCapture('workout-date-correction', { workout, date: dateDraft }, Boolean(editingDate && workout && dateDraft !== localDay(workout.date)))
  const returnExternal = () => {
    const previous = externalOrigin.current
    externalOrigin.current = null; externalDirect.current = false; setExternalExerciseId(undefined)
    if (previous) (onHistoryReturn || onReturn)?.({ ...previous, notice: notice || undefined })
  }
  const closeReview = async () => {
    if (((editingDate && workout && dateDraft !== localDay(workout.date)) || [...resultDrafts.current.values()].some(Boolean)) && !await confirmAction('Discard unsaved workout date or result corrections?', 'Discard corrections')) return
    const previous = origin.current
    setSelectedRef(null); setEditingDate(false); setHighlight(null); setDetailIndex(null)
    if (externalDirect.current && externalOrigin.current && (onHistoryReturn || onReturn)) { returnExternal(); return }
    requestAnimationFrame(() => requestAnimationFrame(() => {
      window.scrollTo(0, previous?.scroll || 0)
      const scope = previous?.focusScope ? document.getElementById(previous.focusScope) : null
      const root = scope || document
      const focusable = Array.from(root.querySelectorAll<HTMLElement | SVGElement>('[data-history-focus]')).filter(element => element.getClientRects().length > 0)
      const exact = previous?.focusKey ? focusable.find(element => element.getAttribute('data-history-focus') === previous.focusKey) : undefined
      const occurrence = target.current && Array.from(root.querySelectorAll<HTMLElement | SVGElement>('[data-occurrence]')).find(element => element.getAttribute('data-occurrence') === occurrenceKey(target.current!))
      const original = previous?.focus?.isConnected ? previous.focus : undefined
      const result = previous?.focusKey ? exact : occurrence || original
      const nearest = focusable.length ? focusable[Math.min(Math.max(previous?.focusIndex || 0, 0), focusable.length - 1)] : undefined
      const fallback = scope?.querySelector<HTMLElement>('h2') || document.getElementById('activity-heading')
      if (!result && (previous?.focusKey || target.current)) setNotice('The result no longer appears in the originating evidence after this correction. Your filters and selection are retained; focus moved to the nearest available result or heading.')
      ;(result || nearest || fallback)?.focus({ preventScroll: true })
    }))
  }
  const closeDetail = async () => {
    if ([...resultDrafts.current.values()].some(Boolean) && !await confirmAction('Discard unsaved result corrections?', 'Discard corrections', 'Keep editing')) return
    setDetailIndex(null)
    requestAnimationFrame(() => {
      window.scrollTo(0, detailOrigin.current?.scroll || 0)
      const focus = detailOrigin.current?.focus
      if (focus?.isConnected) focus.focus({ preventScroll: true })
      else document.getElementById('workout-review-heading')?.focus({ preventScroll: true })
    })
  }
  const cancelDate = async () => { if (workout && dateDraft !== localDay(workout.date) && !await confirmAction('Discard the unsaved workout date correction?', 'Discard correction')) return; setEditingDate(false) }
  const saveDate = () => {
    if (!workout || parseWorkoutDate(dateDraft).precision !== 'day') return
    const [year, month, day] = dateDraft.split('-').map(Number)
    const parsed = parseWorkoutDate(workout.date)
    const date = new Date(parsed.precision === 'invalid' ? new Date(year, month - 1, day, 12) : parsed.order)
    date.setFullYear(year, month - 1, day)
    const next = { ...workout, date: parsed.precision === 'day' ? dateDraft : date.toISOString() }
    history.rebind(workout, next); onSaveWorkout(selectedWorkout, next); setEditingDate(false)
    requestAnimationFrame(() => document.getElementById('workout-review-heading')?.focus({ preventScroll: true }))
  }
  const options = useMemo(() => {
    const found = new Map<string, string>()
    for (const item of library) if (item.id) found.set(`id:${item.id}`, `${item.name}${item.equipment ? ` · ${item.equipment}` : ''}${item.archived ? ' (archived)' : ''}`)
    for (const session of workouts) for (const exercise of session.exercises) if (!found.has(keyFor(exercise))) found.set(keyFor(exercise), `${exercise.name}${exercise.exerciseId ? ' (not in library)' : ' (older name-only record)'}`)
    return [...found.entries()].sort((a, b) => a[1].localeCompare(b[1]))
  }, [workouts, library])
  const raw = useMemo(() => history.raw(workouts), [history, workouts])
  const routineOptions = useMemo(() => [...new Map(workouts.filter(item => routineKey(item)).map(item => [routineKey(item), item.routineName || 'Recorded routine'])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [workouts])
  const filtered = useMemo(() => filterOccurrences(raw, { exercise: exerciseKey, from, to, routine: routineFilter }), [raw, exerciseKey, from, to, routineFilter])
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const currentPage = Math.min(page, pages - 1)
  const shown = filtered.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE)
  const sortedCycle = useMemo(() => [...cycleHistory].sort((a, b) => b.event.at.localeCompare(a.event.at)), [cycleHistory])
  const cyclePages = Math.max(1, Math.ceil(sortedCycle.length / PAGE_SIZE))
  const currentCyclePage = Math.min(cyclePage, cyclePages - 1)
  const recent = useMemo(() => new Set(history.derived(workouts, now, legacyResultEligible).filter(record => inInsightPeriod(record.workout.date, 28, now)).map(record => record.ref.workoutKey)).size, [history, workouts, now])
  const review = workout && selectedWorkout >= 0 ? <section className="latest-review">
    <div hidden={detailIndex !== null}>
    <button className="back-link" onClick={() => void closeReview()}>← Back</button><h1 id="workout-review-heading" tabIndex={-1}>{workout.day}</h1><p>{formatWorkoutDate(workout.date, true)}{workout.routineName ? ` · ${workout.routineName}` : ''}</p>
    {notice && <p role="status">{notice}</p>}
    {parseWorkoutDate(workout.date).precision === 'invalid' && <p>Stored date is invalid: {workout.date}. This workout is excluded from training summaries.</p>}
    {workout.startedAt && <p>Recorded start: {formatWorkoutDate(workout.startedAt, true)}</p>}
    {editingDate ? <div className="workout-date-editor"><label>Workout date <input type="date" value={dateDraft} onChange={event => setDateDraft(event.target.value)}/></label> <button className="outline-button" disabled={parseWorkoutDate(dateDraft).precision !== 'day'} onClick={saveDate}>Save date</button> <button className="text-button" onClick={() => void cancelDate()}>× Cancel</button><p>Changes the date for this workout and all its results. Original start and cycle history stay unchanged.</p>{dateDraft > dayOf(new Date()) && <p>Future-dated workouts remain visible in history but are excluded from training summaries until their date.</p>}</div> : <button className="text-button" onClick={() => { setDateDraft(localDay(workout.date)); setEditingDate(true) }}>Edit workout date</button>}
    <h2>Results</h2>
    {workout.exercises.length ? <div className="review-ledger">{workout.exercises.map((exercise, index) => <button key={selectedRecords[index]?.ref.resultKey || index} className="review-ledger-row" onClick={event => { detailOrigin.current = { scroll: window.scrollY, focus: event.currentTarget }; setHighlight(selectedRecords[index]?.ref || null); setDetailIndex(index); window.scrollTo(0, 0) }}><strong>{exercise.name}</strong><span>{exercise.skipped ? 'Skipped' : exercise.sets.length || exercise.cardio?.done ? <ResultTable sets={exercise.sets} cardio={exercise.cardio}/> : 'Not completed'}</span><span>{exercise.note || '—'}</span><span aria-hidden="true">›</span></button>)}</div> : <p>No exercises were recorded in this workout.</p>}
    {workout.plan?.length ? <DetailView className="workout-plan" title="Original plan"><ol>{workout.plan.map((item, index) => <li key={`${item.slotId}-${index}`}>{item.cycleName ? `${item.cycleName}: ` : ''}{item.name}{item.equipment ? ` · ${item.equipment}` : ''}{item.exerciseId ? ' (exact variant)' : ' (exact variant not recorded)'}</li>)}</ol></DetailView> : <p>Original plan snapshot not recorded.</p>}
    </div>
    {detailIndex !== null && workout.exercises[detailIndex] && (() => { const index = detailIndex; const exercise = workout.exercises[index]; return <div className="review-result-detail"><button className="back-link" onClick={() => void closeDetail()}>← Back to workout results</button><WorkoutReview key={selectedRecords[index]?.ref.resultKey || index} highlighted={highlight?.resultKey === selectedRecords[index]?.ref.resultKey} exercise={exercise} library={library} workouts={workouts} onOpenExercise={onSaveLibrary ? openCanonical : undefined} onDirty={dirty => { resultDrafts.current.set(selectedRecords[index]?.ref.resultKey || String(index), dirty) }} onSave={next => {
      const updated = { ...workout, exercises: workout.exercises.map((item, i) => i === index ? next : item) }
      history.rebind(exercise, next); history.rebind(workout, updated); onSaveWorkout(selectedWorkout, updated)
    }}/><button className="back-link" onClick={() => void closeReview()}>← Back to previous view</button></div> })()}
  </section> : null

  return <HistoryNoticeContext.Provider value={notice}><div hidden={Boolean(nestedTarget || canonicalTarget)}>{review}<div hidden={Boolean(review)}><div className="page-heading"><div><div className="eyebrow">YOUR JOURNEY</div><h1 id="activity-heading" tabIndex={-1}>Activity<span className="accent">.</span></h1><p>Browse your workouts and exercise progress.</p></div></div>
    {notice && <p role="status">{notice}</p>}{externalOrigin.current && !review && (onHistoryReturn || onReturn) && <button className="back-link" onClick={returnExternal}>Return to {externalOrigin.current.view}</button>}
    <Insights workouts={workouts} history={history} paused={Boolean(review || canonicalTarget)} onOpen={(ref, range, offset) => openOccurrence(ref, 'insights', range, offset)}/>
    <ExerciseProgress workouts={workouts} library={library} history={history} onOpenWorkout={openOccurrence} onOpenExercise={onSaveLibrary ? openCanonical : undefined} paused={Boolean(review || canonicalTarget)} openExerciseId={externalExerciseId} onCloseExternal={returnExternal}/>
    <section className="history-section"><h2>Workout logs</h2><p className="history-count">{recent} workouts with results in the last 28 days</p><div className="history-filters"><label>Exercise<ChoiceSelect label="Exercise" value={exerciseKey} onChange={value => { setExerciseKey(value); setPage(0) }}><option value="">All exercises</option>{options.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</ChoiceSelect></label><label>Routine<ChoiceSelect label="Routine" value={routineFilter} onChange={value => { setRoutineFilter(value); setPage(0) }}><option value="">All routines</option>{routineOptions.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</ChoiceSelect></label><label>From<input type="date" value={from} onChange={event => { setFrom(event.target.value); setPage(0) }}/></label><label>To<input type="date" value={to} onChange={event => { setTo(event.target.value); setPage(0) }}/></label><button className="outline-button" onClick={() => { setExerciseKey(''); setRoutineFilter(''); setFrom(''); setTo(''); setPage(0) }}>Clear filters</button></div>
      {from && to && from > to ? <p role="alert">The start date must be on or before the end date.</p> : <><p className="history-count">{filtered.length} {filtered.length === 1 ? 'occurrence' : 'occurrences'} · showing {shown.length}</p>
        {!shown.length ? <p className="stats-empty">{workouts.length ? 'No results match these filters. Clear filters to see more.' : 'No workouts recorded yet. Finish a workout to see it here.'}</p> : <div className="ledger-scroll"><table className="workout-ledger"><thead><tr><th>Date</th><th>Exercise</th><th>Result</th><th>Note</th><th>Routine / day</th></tr></thead><tbody>{shown.map(({ workout: item, exercise, ref }) => <tr key={occurrenceKey(ref)}><td><button className="text-button" data-history-focus={occurrenceKey(ref)} data-occurrence={occurrenceKey(ref)} onClick={() => openWorkout(ref.workoutIndex, ref)}>{formatWorkoutDate(item.date)}</button></td><td>{exercise.name}{!exercise.exerciseId && <small>Older name-only record</small>}</td><td>{exercise.skipped ? 'Skipped' : exercise.sets.length || exercise.cardio?.done ? <ResultTable sets={exercise.sets} cardio={exercise.cardio}/> : 'Not completed'}</td><td>{exercise.note || '—'}</td><td>{item.routineName || 'Routine not recorded'} · {item.day}</td></tr>)}</tbody></table></div>}{pages > 1 && <div className="history-more"><button className="outline-button" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous results</button> <span>Page {currentPage + 1} of {pages}</span> <button className="outline-button" disabled={currentPage === pages - 1} onClick={() => setPage(currentPage + 1)}>Next results</button></div>}</>}
      {!exerciseKey && !routineFilter && !from && !to && workouts.some(item => !item.exercises.length) && <div><h3>Workouts without exercise records</h3>{workouts.map((item, index) => !item.exercises.length && <button className="text-button" key={refs[index].workoutKey} data-history-focus={refs[index].workoutKey} onClick={() => openWorkout(index)}>{formatWorkoutDate(item.date)} · {item.day}</button>)}</div>}
    </section>
    {sortedCycle.length > 0 && <EvidenceView title="Routine cycle history" trigger="Routine cycle history" paused={Boolean(review || canonicalTarget)}><div className="cycle-ledger">{sortedCycle.slice(currentCyclePage * PAGE_SIZE, (currentCyclePage + 1) * PAGE_SIZE).map(({ routine, event }, index) => <button className="cycle-ledger-row" key={`${event.id}-${index}`} data-history-focus={`cycle-${event.id}-${currentCyclePage * PAGE_SIZE + index}`} onClick={() => setCycleDetail({ routine, event })}><time>{formatWorkoutDate(event.at, true)}</time><span>{event.routineName || routine} · {event.type === 'rollover' ? 'Cycle completed' : event.type === 'reset' ? 'Cycle reset' : `${event.day || 'Day'} ${event.type}`}</span><span aria-hidden="true">›</span></button>)}</div>{cyclePages > 1 && <div><button disabled={currentCyclePage === 0} onClick={() => setCyclePage(currentCyclePage - 1)}>Previous events</button> <span>Page {currentCyclePage + 1} of {cyclePages}</span> <button disabled={currentCyclePage === cyclePages - 1} onClick={() => setCyclePage(currentCyclePage + 1)}>Next events</button></div>}
      {cycleDetail && (() => { const { routine, event } = cycleDetail; const linked = event.workoutId ? workouts.flatMap((item, i) => item.id === event.workoutId ? [i] : []) : []; return <HistoryDialog title="Cycle event" paused={Boolean(review || canonicalTarget)} onClose={() => setCycleDetail(null)}><p>{formatWorkoutDate(event.at, true)} · {event.routineName || routine}</p><h3>{event.type === 'rollover' ? 'Cycle completed' : event.type === 'reset' ? 'Cycle reset' : `${event.day || 'Day'} ${event.type}`}</h3><p>{event.daysSnapshot ? `Days at the time: ${event.daysSnapshot.map(day => day.name).join(' · ') || 'None'}` : 'Day snapshot not recorded'}</p><p>{event.completedBefore ? `Previously completed: ${event.completedBefore.join(', ') || 'None'}` : 'Prior completed context not recorded'}</p><p>{event.skippedBefore ? `Previously skipped: ${event.skippedBefore.join(', ') || 'None'}` : 'Prior skipped context not recorded'}</p>{linked.length === 1 ? <button className="outline-button" data-history-focus={`cycle-workout-${event.id}`} onClick={() => openWorkout(linked[0], undefined, 'cycle')}>Open linked workout</button> : <p>{event.workoutId ? 'Linked workout unavailable or ambiguous' : 'Workout link not recorded'}</p>}</HistoryDialog> })()}
    </EvidenceView>}
  </div></div>
    {canonicalTarget && onSaveLibrary && <ExerciseLibrary detailOnly active={!nestedTarget} exercises={library} workouts={workouts} target={canonicalTarget} notice={notice} onSave={onSaveLibrary} onDelete={onDeleteExercise} onDirty={() => {}} onReturn={closeCanonical} onOpenWorkout={ref => openCanonicalHistory({ kind: 'occurrence', ref })} onOpenHistory={exerciseId => openCanonicalHistory({ kind: 'exercise', exerciseId })}/>}
    {nestedTarget && <Activity workouts={workouts} library={library} cycleHistory={cycleHistory} target={nestedTarget} onReturn={returnToCanonical} onSaveLibrary={onSaveLibrary} onDeleteExercise={onDeleteExercise} onSave={onSave} onSaveWorkout={onSaveWorkout}/>}
  </HistoryNoticeContext.Provider>
}
