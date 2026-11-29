import './activity-refinement.css'
import { DetailView } from '../DetailView'
import { ChoiceSelect } from '../ChoiceSelect'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useScopedConfirm } from '../AppDialog'
import type { Workout, WorkoutExercise } from './WorkoutSession'
import { ExerciseLibrary, type Exercise, type ExerciseLibraryTarget } from './ExerciseLibrary'
import { WorkoutReview } from './WorkoutReview'
import { WorkoutDraftEditor } from './WorkoutDraftEditor'
import { ResultTable } from './ResultTable'
import type { CycleEvent } from './backup'
import { Insights } from './Insights'
import { ExerciseProgress } from './ExerciseProgress'
import { ExerciseCycleCoverage, type ExerciseCycleRoutine, type ExerciseCycleSelection } from './ExerciseCycleCoverage'
import { formatWorkoutDate, parseWorkoutDate } from './workoutDates'
import { workoutHistory, type OccurrenceRef, type WorkoutRef, type HistoryOrigin, type HistoryTarget } from './historySelectors'
import { useInsightNow } from './insightPeriods'
import { resultExerciseKey, routineKey } from './occurrenceLedger'
import { workoutDatabaseRows } from './activityDatabase'
import { Sheet } from './Sheet'
import { InfoTip } from '../InfoTip'

const PAGE_SIZE = 10
const notePreview = (workout: Workout) => { const note = workout.exercises.find(exercise => exercise.note)?.note; return note ? note.length > 140 ? `${note.slice(0, 140)}…` : note : '—' }
type View = 'workouts' | 'exercises' | 'cycles'
type Route = 'root' | 'workout' | 'result' | 'library'
type RoutineHistoryItem = { routine: string; routineId?: string; event: CycleEvent }
type Position = { scroll: number; focus: HTMLElement | SVGElement | null; focusKey?: string }
type SourceWorkout = { ref: WorkoutRef | null; detailIndex: number | null; highlight: OccurrenceRef | null }
type Props = { workouts: Workout[]; library: Exercise[]; cycleHistory: RoutineHistoryItem[]; cycleRoutines?: ExerciseCycleRoutine[]; cycleSelections?: ExerciseCycleSelection[]; openWorkoutId?: string; rootRequest?: number; historyTarget?: HistoryTarget; target?: HistoryTarget & { key: string }; onHistoryReturn?: (origin: HistoryOrigin) => void; onReturn?: (origin: HistoryOrigin) => void; onSaveLibrary?: (library: Exercise[]) => void; onDeleteExercise?: (exercise: Exercise) => void; onSave: (workoutIndex: number, exerciseIndex: number, exercise: WorkoutExercise) => void; onSaveWorkout: (workoutIndex: number, workout: Workout, baseline?: Workout) => boolean | void; onDirty?: (dirty: boolean) => void; revision?: string | number; saveBlockedReason?: string }

export function Activity({ workouts, library, cycleHistory, cycleRoutines, cycleSelections, openWorkoutId, rootRequest, historyTarget: suppliedTarget, target: requestedTarget, onHistoryReturn, onReturn, onSaveLibrary, onDeleteExercise, onSaveWorkout, onDirty, revision, saveBlockedReason }: Props) {
  const history = workoutHistory
  const confirmAction = useScopedConfirm()
  const historyTarget = suppliedTarget || requestedTarget
  const [route, setRoute] = useState<Route>('root')
  const [view, setView] = useState<View>('workouts')
  const [notice, setNotice] = useState('')
  const [selectedRef, setSelectedRef] = useState<WorkoutRef | null>(null)
  const [highlight, setHighlight] = useState<OccurrenceRef | null>(null)
  const [detailIndex, setDetailIndex] = useState<number | null>(null)
  const [canonicalTarget, setCanonicalTarget] = useState<ExerciseLibraryTarget>()
  const canonicalSource = useRef<Route>('root')
  const canonicalWorkout = useRef<SourceWorkout>({ ref: null, detailIndex: null, highlight: null })
  const canonicalPosition = useRef<Position>()
  const workoutSource = useRef<'root' | 'library'>('root')
  const externalOrigin = useRef<HistoryOrigin | null>(null)
  const [externalExerciseId, setExternalExerciseId] = useState<string>()
  const [editingWorkout, setEditingWorkout] = useState(false)
  const [editingBaseline, setEditingBaseline] = useState<Workout | null>(null)
  const workoutDirty = useRef(false), libraryDirty = useRef(false)
  const dirtyListener = useRef(onDirty)
  dirtyListener.current = onDirty
  const publishDirty = () => dirtyListener.current?.(workoutDirty.current || libraryDirty.current)
  const handleLibraryDirty = useCallback((dirty: boolean) => { libraryDirty.current = dirty; dirtyListener.current?.(workoutDirty.current || dirty) }, [])
  const handleLibrarySelection = useCallback((exercise: Exercise) => setCanonicalTarget(current => current && current.exerciseId !== exercise.id ? { ...current, exerciseId: exercise.id } : current), [])
  useEffect(() => () => dirtyListener.current?.(false), [])
  const positions = useRef<Partial<Record<Route, Position>>>({})
  const refs = useMemo(() => history.workoutRefs(workouts), [workouts, history])
  const selectedIndex = selectedRef ? refs.findIndex(ref => ref.workoutKey === selectedRef.workoutKey) : -1
  const workout = selectedIndex < 0 ? editingBaseline : workouts[selectedIndex]
  const selectedRecords = useMemo(() => workout ? history.raw([workout]) : [], [history, workout])
  const [search, setSearch] = useState(''), [exerciseFilter, setExerciseFilter] = useState(''), [routineFilter, setRoutineFilter] = useState('')
  const [from, setFrom] = useState(''), [to, setTo] = useState(''), [period, setPeriod] = useState('28')
  const [page, setPage] = useState(0), [filterSheet, setFilterSheet] = useState(false)
  const [cycleTab, setCycleTab] = useState('coverage'), [cyclePage, setCyclePage] = useState(0), [cycleRoutine, setCycleRoutine] = useState('')
  const now = useInsightNow()
  const days = period === 'all' ? Infinity : Number(period.split(':')[0]), offset = period.endsWith(':previous') ? days : 0
  const rows = useMemo(() => workoutDatabaseRows(workouts, { search, exercise: exerciseFilter, routine: routineFilter, from, to, days, offset }, now), [workouts, search, exerciseFilter, routineFilter, from, to, days, offset, now])
  const summaryRows = useMemo(() => workoutDatabaseRows(workouts, { search, exercise: exerciseFilter, routine: routineFilter, from, to, days: Infinity, offset: 0 }, now).map(row => row.workout), [workouts, search, exerciseFilter, routineFilter, from, to, now])
  const visibleWorkouts = useMemo(() => rows.map(row => row.workout), [rows])
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE)), currentPage = Math.min(page, pages - 1)
  const activeFilters = [exerciseFilter, routineFilter, from, to].filter(Boolean).length
  const options = useMemo(() => {
    const found = new Map<string, string>()
    library.forEach(item => { if (item.id) found.set(`id:${item.id}`, item.name) })
    workouts.forEach(item => item.exercises.forEach(exercise => { if (!found.has(resultExerciseKey(exercise))) found.set(resultExerciseKey(exercise), `${exercise.name}${exercise.exerciseId ? ' (not in library)' : ' (older name-only record)'}`) }))
    return [...found].sort((a, b) => a[1].localeCompare(b[1]))
  }, [library, workouts])
  const routineOptions = useMemo(() => [...new Map(workouts.filter(item => routineKey(item)).map(item => [routineKey(item), item.routineName || 'Recorded routine'])).entries()], [workouts])
  const capture = () => {
    const focus = document.activeElement instanceof HTMLElement || document.activeElement instanceof SVGElement ? document.activeElement : null
    positions.current[route] = { scroll: window.scrollY, focus, focusKey: focus?.getAttribute('data-history-focus') || undefined }
  }
  const focusDestination = (next: Route, restore: boolean) => requestAnimationFrame(() => requestAnimationFrame(() => {
    const previous = restore ? positions.current[next] : undefined
    const visible = Array.from(document.querySelectorAll<HTMLElement | SVGElement>('[data-history-focus]')).filter(item => item.getClientRects().length)
    const exact = previous?.focus?.isConnected && previous.focus.getClientRects().length ? previous.focus : previous?.focusKey ? visible.find(item => item.getAttribute('data-history-focus') === previous.focusKey) : undefined
    const heading = document.getElementById(next === 'root' ? 'activity-heading' : next === 'library' ? 'activity-library-heading' : next === 'result' ? 'activity-result-heading' : 'workout-review-heading')
    window.scrollTo(0, previous?.scroll || 0)
    ;(exact || heading || visible[0])?.focus({ preventScroll: true })
  }))
  const guard = async (includeLibrary = true) => !(workoutDirty.current || includeLibrary && libraryDirty.current) || await confirmAction('Discard unsaved workout or exercise corrections?', 'Discard corrections', 'Keep editing')
  const clearDraft = (includeLibrary = false) => { workoutDirty.current = false; if (includeLibrary) libraryDirty.current = false; setEditingWorkout(false); setEditingBaseline(null); publishDirty() }
  const restoreCanonicalWorkout = () => { setSelectedRef(canonicalWorkout.current.ref); setDetailIndex(canonicalWorkout.current.detailIndex); setHighlight(canonicalWorkout.current.highlight) }
  const navigate = (next: Route, restore = false) => { capture(); setRoute(next); focusDestination(next, restore) }
  const root = async () => {
    if (!await guard()) return
    clearDraft(true); setCanonicalTarget(undefined); setSelectedRef(null); setDetailIndex(null); setHighlight(null); externalOrigin.current = null; workoutSource.current = 'root'
    navigate('root', true)
  }
  const openCanonical = (exerciseId: string) => {
    if (library.filter(item => item.id === exerciseId).length !== 1) { setNotice('The exact library entry is unavailable or ambiguous. The recorded snapshot is retained.'); return }
    // A direct visit replaces the canonical origin, including from a supporting workout.
    // Returning from that workout with Back still uses the retained library instead.
    if (route !== 'library') { canonicalSource.current = route; canonicalWorkout.current = { ref: selectedRef, detailIndex, highlight }; capture(); canonicalPosition.current = positions.current[route] }
    setCanonicalTarget({ key: crypto.randomUUID(), exerciseId }); navigate('library')
  }
  const openWorkout = (index: number, ref?: OccurrenceRef) => {
    workoutSource.current = route === 'library' ? 'library' : 'root'
    setSelectedRef(refs[index]); setHighlight(ref || null); setDetailIndex(null); setNotice(''); navigate('workout')
    if (ref) requestAnimationFrame(() => requestAnimationFrame(() => { const row = document.querySelector<HTMLElement>(`[data-review-index="${ref.resultIndex}"]`); row?.focus({ preventScroll: true }); row?.scrollIntoView({ block: 'center' }) }))
  }
  const openOccurrence = (ref: OccurrenceRef) => {
    const record = history.resolve(workouts, ref)
    if (record) openWorkout(record.ref.workoutIndex, record.ref)
    else setNotice('This exact occurrence is no longer available. No other result was selected.')
  }
  const back = async () => {
    if ((route === 'workout' || route === 'result') && workoutSource.current === 'library' && canonicalTarget && route !== 'result') {
      if (!await guard(false)) return
      clearDraft(); restoreCanonicalWorkout(); navigate('library', true); return
    }
    if (!await guard(route === 'library' || workoutSource.current !== 'library')) return
    clearDraft(route === 'library')
    if (route === 'library') { const destination = canonicalSource.current; restoreCanonicalWorkout(); if (canonicalPosition.current) positions.current[destination] = canonicalPosition.current; setCanonicalTarget(undefined); workoutSource.current = 'root'; navigate(destination, true) }
    else if (route === 'result') { setDetailIndex(null); navigate('workout', true) }
    else if (workoutSource.current === 'library' && canonicalTarget) navigate('library', true)
    else if (externalOrigin.current && (onHistoryReturn || onReturn)) { const previous = externalOrigin.current; externalOrigin.current = null; (onHistoryReturn || onReturn)?.({ ...previous, notice: notice || undefined }) }
    else navigate('root', true)
  }
  const visitWorkoutAncestor = async () => {
    if (!await guard(route === 'library')) return
    clearDraft(route === 'library')
    if (route === 'library') { restoreCanonicalWorkout(); setCanonicalTarget(undefined); workoutSource.current = 'root'; if (canonicalPosition.current) positions.current.workout = canonicalPosition.current }
    setDetailIndex(null); navigate('workout', true)
  }
  // Main Activity tab is a root request, including when Activity is already selected.
  const observedRootRequest = useRef(rootRequest)
  useEffect(() => { if (rootRequest !== observedRootRequest.current) { observedRootRequest.current = rootRequest; void root() } }, [rootRequest])
  useEffect(() => {
    if (!historyTarget && !openWorkoutId) return
    let active = true
    void (async () => {
      if (!await guard() || !active) return
      clearDraft(true); setCanonicalTarget(undefined); externalOrigin.current = historyTarget?.origin || null
      if (historyTarget?.kind === 'exercise') { setExternalExerciseId(historyTarget.exerciseId); setView('exercises'); setRoute('root'); focusDestination('root', false); return }
      const record = historyTarget?.kind === 'occurrence' ? history.resolve(workouts, historyTarget.ref) : undefined
      const id = historyTarget?.kind === 'workout' ? historyTarget.workoutId : openWorkoutId
      const indices = id ? workouts.flatMap((item, index) => item.id === id ? [index] : []) : []
      const index = record?.ref.workoutIndex ?? (indices.length === 1 ? indices[0] : -1)
      if (index >= 0) openWorkout(index, record?.ref)
      else setNotice('The requested exact history record is unavailable or ambiguous. No other result was selected.')
    })()
    return () => { active = false }
  }, [historyTarget && ('key' in historyTarget ? historyTarget.key : historyTarget), openWorkoutId])
  // Browser Back uses the same discard guard. Entries contain only finite destinations.
  const browserId = useRef<string>(), browserRoute = useRef(route)
  const popAction = useRef<(event: PopStateEvent) => void>()
  useEffect(() => {
    browserId.current = crypto.randomUUID()
    window.history.replaceState({ ...window.history.state, activity: browserId.current, route: 'root', selectedRef: null }, '')
    const listener = (event: PopStateEvent) => popAction.current?.(event)
    window.addEventListener('popstate', listener)
    return () => window.removeEventListener('popstate', listener)
  }, [])
  popAction.current = event => {
    const entry = event.state?.activity === browserId.current ? event.state : { route: 'root' }
    const next = entry.route as Route
    void (async () => {
      if (!await guard(next !== 'library')) { window.history.pushState(browserSnapshot(), ''); return }
      clearDraft(next !== 'library')
      const available = entry.selectedRef && refs.some(ref => ref.workoutKey === entry.selectedRef.workoutKey)
      const valid = next === 'library' && !entry.canonicalTarget || (next === 'workout' || next === 'result') && !available ? 'root' : next
      setSelectedRef(entry.selectedRef || null); setHighlight(entry.highlight || null); setDetailIndex(entry.detailIndex ?? null); setCanonicalTarget(entry.canonicalTarget); if (entry.view) setView(entry.view)
      canonicalSource.current = entry.canonicalSource || 'root'; canonicalWorkout.current = entry.canonicalWorkout || { ref: null, detailIndex: null, highlight: null }; workoutSource.current = entry.workoutSource || 'root'
      browserRoute.current = valid; setRoute(valid); focusDestination(valid, true)
    })()
  }
  const browserSnapshot = () => ({ activity: browserId.current, route, view, selectedRef, highlight, detailIndex, canonicalTarget, canonicalSource: canonicalSource.current, canonicalWorkout: canonicalWorkout.current, workoutSource: workoutSource.current })
  useEffect(() => {
    if (browserRoute.current === route) return
    browserRoute.current = route
    window.history.pushState(browserSnapshot(), '')
  }, [route])
  useEffect(() => { if (route === 'root') window.history.replaceState(browserSnapshot(), '') }, [view, route])
  const sortedCycle = useMemo(() => cycleHistory.filter(item => !cycleRoutine || (item.routineId || item.routine) === cycleRoutine).sort((a, b) => {
    const first = parseWorkoutDate(a.event.at), second = parseWorkoutDate(b.event.at)
    return first.precision === 'invalid' ? 1 : second.precision === 'invalid' ? -1 : second.order - first.order
  }), [cycleHistory, cycleRoutine])
  const cyclePages = Math.max(1, Math.ceil(sortedCycle.length / PAGE_SIZE)), currentCyclePage = Math.min(cyclePage, cyclePages - 1)
  const filters = <div className="activity-secondary-filters"><label>Exercise<ChoiceSelect label="Filter exercise" value={exerciseFilter} onChange={value => { setExerciseFilter(value); setPage(0) }}><option value="">All exercises</option>{options.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</ChoiceSelect></label><label>Routine<ChoiceSelect label="Filter routine" value={routineFilter} onChange={value => { setRoutineFilter(value); setPage(0) }}><option value="">All routines</option>{routineOptions.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</ChoiceSelect></label><label>From<input type="date" value={from} onChange={event => { setFrom(event.target.value); setPage(0) }}/></label><label>To<input type="date" value={to} onChange={event => { setTo(event.target.value); setPage(0) }}/></label></div>
  return <div className="activity-app" data-activity-route={route}>
    {route !== 'root' && <>
      <nav className="activity-path" aria-label="Activity path">
        <a href="#activity" onClick={event => { event.preventDefault(); void root() }}>Activity</a><span aria-hidden="true">›</span>
        <a href={`#activity-${view}`} onClick={event => { event.preventDefault(); void root() }}>{view[0].toUpperCase() + view.slice(1)}</a>
        {workout && (route !== 'library' || canonicalSource.current === 'workout' || canonicalSource.current === 'result') && <><span aria-hidden="true">›</span>{route === 'workout' ? <span aria-current="page">{workout.day} · {formatWorkoutDate(workout.date)}</span> : <a href="#workout" onClick={event => { event.preventDefault(); void visitWorkoutAncestor() }}>{workout.day} · {formatWorkoutDate(workout.date)}</a>}</>}
        {route === 'result' && <><span aria-hidden="true">›</span><span aria-current="page">Recorded: {workout?.exercises[detailIndex ?? -1]?.name}</span></>}
        {route === 'library' && canonicalSource.current === 'result' && workout && canonicalWorkout.current.detailIndex !== null && <><span aria-hidden="true">›</span><a href="#recorded-result" onClick={event => { event.preventDefault(); void back() }}>Recorded: {workout.exercises[canonicalWorkout.current.detailIndex]?.name}</a></>}
        {route === 'library' && <><span aria-hidden="true">›</span><span aria-current="page">Library: {library.find(item => item.id === canonicalTarget?.exerciseId)?.name}</span></>}
      </nav>
      <button className="back-link activity-back" onClick={() => void back()}>← {route === 'result' ? 'Back to workout' : route === 'library' ? canonicalSource.current === 'root' ? `Back to ${view}` : canonicalSource.current === 'result' ? 'Back to recorded result' : 'Back to workout' : workoutSource.current === 'library' ? 'Back to library exercise' : externalOrigin.current ? `Back to ${externalOrigin.current.view}` : `Back to ${view}`}</button>
    </>}
    {notice && <p role="status">{notice}</p>}
    <div hidden={route !== 'root'}><div className="page-heading"><h1 id="activity-heading" tabIndex={-1}>Activity<span className="accent">.</span></h1></div>
      <div className="progress-tabs activity-views" aria-label="Activity views">{(['workouts', 'exercises', 'cycles'] as const).map(item => <button key={item} data-activity-view={item} className={view === item ? 'active' : ''} aria-pressed={view === item} onClick={() => setView(item)}>{item[0].toUpperCase() + item.slice(1)}</button>)}</div>
      {externalOrigin.current && <button className="back-link" onClick={() => { const previous = externalOrigin.current!; externalOrigin.current = null; (onHistoryReturn || onReturn)?.(previous) }}>← Back to {externalOrigin.current.view}</button>}
      <div hidden={view === 'cycles'} className="activity-toolbar"><label>Search<input type="search" placeholder="Workouts, exercises or notes" value={search} onChange={event => { setSearch(event.target.value); setPage(0) }}/></label><label>Period<ChoiceSelect label="Activity period" value={period} onChange={value => { setPeriod(value); setPage(0) }}><option value="all">All time</option>{[28, 90, 365].flatMap(count => [<option key={count} value={String(count)}>Last {count} days</option>, <option key={`${count}:previous`} value={`${count}:previous`}>Previous {count} days</option>])}</ChoiceSelect></label><button className="outline-button activity-filter-trigger" onClick={() => setFilterSheet(true)}>Filters{activeFilters ? ` (${activeFilters})` : ''}</button>{(activeFilters > 0 || search || period !== 'all') && <button className="text-button" onClick={() => { setSearch(''); setExerciseFilter(''); setRoutineFilter(''); setFrom(''); setTo(''); setPeriod('all'); setPage(0) }}>Clear filters</button>}</div>
      {filterSheet && <Sheet title="Activity filters" onClose={() => setFilterSheet(false)}>{filters}<button className="primary" onClick={() => setFilterSheet(false)}>Show results</button></Sheet>}
      {activeFilters > 0 && view !== 'cycles' && <p className="history-count">{[options.find(([key]) => key === exerciseFilter)?.[1], routineOptions.find(([key]) => key === routineFilter)?.[1], from && `From ${from}`, to && `To ${to}`].filter(Boolean).join(' · ')}</p>}
      {from && to && from > to && view !== 'cycles' ? <p role="alert">The start date must be on or before the end date.</p> : <>
      <section hidden={view !== 'workouts'} aria-label="Workouts database">
        <Insights workouts={summaryRows} days={days} offset={offset}/>
        <p className="history-count">{rows.length} workouts · showing {rows.length ? currentPage * PAGE_SIZE + 1 : 0}–{Math.min(rows.length, (currentPage + 1) * PAGE_SIZE)}{period.endsWith(':previous') ? ` · Previous ${days} days` : period === 'all' ? ' · All time' : ` · Last ${days} days`}</p>
        {rows.length ? <div className="ledger-scroll"><table className="workout-ledger activity-workout-table"><thead><tr><th>Date / day</th><th>Routine</th><th>Recorded results</th><th>Note</th></tr></thead><tbody>{rows.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE).map(({ workout: item, index }) => <tr key={refs[index].workoutKey}>
          <td><a href={`#workout-${refs[index].workoutKey}`} data-history-focus={refs[index].workoutKey} onClick={event => { event.preventDefault(); openWorkout(index) }}>{formatWorkoutDate(item.date)}<strong>{item.day}</strong></a></td>
          <td>{item.routineName || '—'}</td><td>{item.exercises.filter(exercise => !exercise.skipped && (exercise.sets.length || exercise.cardio?.done)).length} / {item.exercises.length} exercises · {item.exercises.reduce((count, exercise) => count + (exercise.skipped ? 0 : exercise.sets.length), 0)} sets</td><td className="activity-note-preview">{notePreview(item)}</td>
        </tr>)}</tbody></table></div> : <p>No workouts match these filters.</p>}
        <div className="history-more"><button className="outline-button" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous</button><span>Page {currentPage + 1} of {pages}</span><button className="outline-button" disabled={currentPage === pages - 1} onClick={() => setPage(currentPage + 1)}>Next</button></div>
      </section>
      <div hidden={view !== 'exercises'}><ExerciseProgress workouts={workouts} visibleWorkouts={visibleWorkouts} resultFilter={exerciseFilter} library={library} history={history} openExerciseId={externalExerciseId} paused={route !== 'root' || view !== 'exercises'} onOpenWorkout={openOccurrence} onOpenExercise={onSaveLibrary ? openCanonical : undefined}/></div></>}
      <div hidden={view !== 'cycles'}><div className="progress-tabs" aria-label="Cycle views"><button className={cycleTab === 'coverage' ? 'active' : ''} aria-pressed={cycleTab === 'coverage'} onClick={() => setCycleTab('coverage')}>Exercise coverage</button><button className={cycleTab === 'routine' ? 'active' : ''} aria-pressed={cycleTab === 'routine'} onClick={() => setCycleTab('routine')}>Routine day history</button></div><div hidden={cycleTab !== 'coverage'}><ExerciseCycleCoverage routines={cycleRoutines} selections={cycleSelections} library={library} paused={route !== 'root' || view !== 'cycles'} onOpenWorkout={(id, selection) => { const matches = workouts.flatMap((item, index) => item.id === id ? [index] : []); if (matches.length !== 1) { setNotice('The linked workout is unavailable or ambiguous.'); return } const exact = selection?.resultId ? history.raw(workouts).filter(record => record.ref.workoutIndex === matches[0] && record.exercise.id === selection.resultId) : []; openWorkout(matches[0], exact.length === 1 ? exact[0].ref : undefined) }}/></div><section hidden={cycleTab !== 'routine'} aria-label="Routine day history"><h2>Routine day history <InfoTip label="About routine day history">Completed and skipped routine days, resets and rollovers. Exercise selection coverage is tracked separately.</InfoTip></h2><label>Routine<ChoiceSelect label="Routine history filter" value={cycleRoutine} onChange={value => { setCycleRoutine(value); setCyclePage(0) }}><option value="">All routines</option>{[...new Map(cycleHistory.map(item => [item.routineId || item.routine, item.routine])).entries()].map(([key, name]) => <option key={key} value={key}>{name}</option>)}</ChoiceSelect></label><div className="cycle-ledger">{sortedCycle.slice(currentCyclePage * PAGE_SIZE, (currentCyclePage + 1) * PAGE_SIZE).map(({ routine, event }, index) => <div className="cycle-ledger-row" key={`${event.id}-${index}`}><time>{formatWorkoutDate(event.at)}</time><span>{event.routineName || routine} · {event.type === 'rollover' ? 'Routine cycle completed' : event.type === 'reset' ? 'Routine cycle reset' : `${event.day || 'Day'} ${event.type}`}</span>{event.workoutId && <a href={`#workout-${event.workoutId}`} data-history-focus={`cycle-${event.id}`} onClick={click => { click.preventDefault(); const matches = workouts.flatMap((item, i) => item.id === event.workoutId ? [i] : []); if (matches.length === 1) openWorkout(matches[0]); else setNotice('The linked workout is unavailable or ambiguous.') }}>Workout</a>}</div>)}</div>{!sortedCycle.length && <p>No recorded routine events.</p>}<div className="history-more"><button className="outline-button" disabled={!currentCyclePage} onClick={() => setCyclePage(currentCyclePage - 1)}>Previous</button><span>Page {currentCyclePage + 1} of {cyclePages}</span><button className="outline-button" disabled={currentCyclePage === cyclePages - 1} onClick={() => setCyclePage(currentCyclePage + 1)}>Next</button></div></section></div>
    </div>
    {(route === 'workout' || route === 'result') && workout && <section className="latest-review">
      {route === 'workout' && <><header className="activity-day-heading"><div><h1 id="workout-review-heading" tabIndex={-1}>{workout.day}</h1><p>{formatWorkoutDate(workout.date)}{workout.routineName ? ` · ${workout.routineName}` : ''}</p></div>{!editingWorkout && <button id="workout-edit-button" className="primary" onClick={() => { setEditingBaseline(workout); setEditingWorkout(true) }}>Edit workout</button>}</header>{parseWorkoutDate(workout.date).precision === 'invalid' && <p>Stored date is invalid: {workout.date}. Correct the date to include this workout in training summaries.</p>}
      {editingWorkout ? <WorkoutDraftEditor workout={workout} library={library} revision={revision} unavailable={selectedIndex < 0} saveBlockedReason={saveBlockedReason} onDirty={dirty => { workoutDirty.current = dirty; publishDirty() }} onCancel={() => { clearDraft(); requestAnimationFrame(() => document.getElementById('workout-edit-button')?.focus()) }} onSave={(next, baseline) => {
        if (selectedIndex < 0 || saveBlockedReason || JSON.stringify(workout) !== JSON.stringify(baseline) || onSaveWorkout(selectedIndex, next, baseline) === false) return false
        workout.exercises.forEach((item, index) => history.rebind(item, next.exercises[index])); history.rebind(workout, next); clearDraft(); requestAnimationFrame(() => document.getElementById('workout-review-heading')?.focus())
      }}/ > : <><div className="ledger-scroll"><table className="workout-ledger activity-results-table"><thead><tr><th>Exercise</th><th>Result</th><th>Note</th></tr></thead><tbody>{workout.exercises.map((exercise, index) => <tr key={selectedRecords[index]?.ref.resultKey || index} data-review-index={index} tabIndex={-1} className={highlight?.resultIndex === index ? 'is-highlighted' : ''}>
        <td><a href={`#result-${index}`} data-history-focus={`result-${index}`} onClick={event => { event.preventDefault(); setDetailIndex(index); navigate('result') }}>{exercise.name}</a>{highlight?.resultIndex === index && <small className="selected-result-marker">Selected result</small>}{exercise.exerciseId && onSaveLibrary && <a className="activity-library-link" data-history-focus={`library-result-${index}`} aria-label={`Library: ${exercise.name}`} href={`#library-${exercise.exerciseId}`} onClick={event => { event.preventDefault(); openCanonical(exercise.exerciseId!) }}>Library entry</a>}</td>
        <td>{exercise.skipped ? 'Skipped' : exercise.sets.length || exercise.cardio?.done ? <ResultTable sets={exercise.sets} cardio={exercise.cardio}/> : 'Not completed'}</td><td>{exercise.note || '—'}</td>
      </tr>)}</tbody></table></div>{!workout.exercises.length && <p>No exercises were recorded.</p>}
      {(workout.plan?.length || workout.startedAt || workout.finishedAt) ? <DetailView title="Workout details">{workout.startedAt && <p>Started {formatWorkoutDate(workout.startedAt)}</p>}{workout.finishedAt && <p>Finished {formatWorkoutDate(workout.finishedAt)}</p>}{workout.plan?.length ? <><h3>Original plan</h3><ol>{workout.plan.map((item, index) => <li key={`${item.slotId}-${index}`}>{item.cycleName ? `${item.cycleName}: ` : ''}{item.name}{item.equipment ? ` · ${item.equipment}` : ''}</li>)}</ol></> : null}</DetailView> : null}</>}
      </>}
      {route === 'result' && detailIndex !== null && workout.exercises[detailIndex] && <><h1 id="activity-result-heading" tabIndex={-1}>Recorded: {workout.exercises[detailIndex].name}</h1><WorkoutReview readOnly exercise={workout.exercises[detailIndex]} library={library} workouts={workouts} onOpenExercise={onSaveLibrary ? openCanonical : undefined} onSave={() => {}}/></>}
    </section>}
    {(route === 'workout' || route === 'result') && !workout && <section><h1 id="workout-review-heading" tabIndex={-1}>Workout unavailable</h1><p>The exact workout is no longer available. Return to Activity to review the current records.</p></section>}
    {canonicalTarget && onSaveLibrary && <div hidden={route !== 'library'}><ExerciseLibrary detailOnly hideDetailReturn detailHeadingId="activity-library-heading" active={route === 'library'} exercises={library} workouts={workouts} target={canonicalTarget} onSave={onSaveLibrary} onDelete={onDeleteExercise} onSelectExercise={handleLibrarySelection} onDirty={handleLibraryDirty} onOpenWorkout={openOccurrence}/></div>}
  </div>
}
