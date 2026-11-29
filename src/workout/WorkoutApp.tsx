import { ChoiceSelect } from '../ChoiceSelect'
import { useScopedConfirm, showMessage } from '../AppDialog'
import { forwardRef, useContext, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import { ArrowDownToLine, ArrowRight, Check, ChevronRight, RotateCcw, X } from 'lucide-react'
import { supabase } from '../auth'
import { ExerciseLibrary, type Exercise, type ExerciseLibraryTarget } from './ExerciseLibrary'
import { WorkoutSession, startingSets, previousFor, type Session, type Workout } from './WorkoutSession'
import { Activity } from './Activity'
import { parseBackup, type Backup, type CycleEvent } from './backup'
import { prepareRestore } from './restore'
import { memoryStorage, OnlineWorkoutStore, type SaveStatus } from './online'
import { WorkoutFormatError } from './workspace'
import type { WorkoutLoadState } from './loadSafety'
import { planExercises, type Rotation } from './rotations'
import { RoutineBuilder, type RoutineDay } from './RoutineBuilder'
import { mapCycleDays } from './routineDraft'
import { exerciseComplete } from './sessionLogic'
import { finishOutcome } from './finishOutcome'
import { routineSaveLabel } from './savePresentation'
import { workoutHistory, type HistoryTarget, type HistoryOrigin, type OccurrenceRef } from './historySelectors'
import { ConfirmDialog } from '../ConfirmDialog'
import { seedDemoWorkouts } from './demo'
import { sampleDays } from './sampleDays'
import { BACKUP_FILE_LIMIT } from '../backupLimits'
import { DraftContext } from '../app/DraftCapture'
import { deletionBlock, recheckDeletion } from './deleteExercise'
import { ExerciseDetails } from './ExerciseDetails'
import { HistorySurfaceProvider } from './InsightRecords'
import { WorkoutReceipt } from './WorkoutReceipt'
import { cycleCompletionMetadata, recordedCycleSelections } from './cycleSelections'
import { sessionStartDates, sessionFinishDates } from './workoutDates'
import './workout-redesign.css'
import './result-editor.css'
import './cycle-editor.css'

type Day = { id?: string; name: string; subtitle: string; exercises: Exercise[] }
const identifyDays = (days: Day[]): Day[] => days.map(day => ({ ...day, id: day.id || crypto.randomUUID(), exercises: day.exercises.map(exercise => ({ ...exercise, routineSlotId: exercise.routineSlotId || crypto.randomUUID() })) }))
type Data = { completed: string[]; skippedDays?: string[]; workouts: Workout[]; session: Session | null }
type RoutineBook = { active: string; routines: { id: string; name: string; days: Day[]; completed: string[]; skippedDays?: string[]; rotations?: Rotation[]; cycleHistory?: CycleEvent[] }[] }

const initial: Data = { completed: ['Push'], workouts: [], session: null }
const key = 'one-ring-demo-v1'
function load(storage: Storage, storageKey: string): Data { try { const data = JSON.parse(storage.getItem(storageKey) || 'null'); return data && Array.isArray(data.completed) && Array.isArray(data.workouts) ? data : initial } catch { return initial } }
type Identity = { id: string; email: string; demo: boolean }
type View = 'home' | 'workout' | 'habits' | 'recipes' | 'settings'
export type WorkoutHandle = { leave: (done: () => void) => void; open: () => void; canSignOut: () => boolean; canUpdate: () => boolean; isRecoveryBlocked: () => boolean; snapshot: () => Backup; exportData: () => void; validateBackup: (value: unknown) => Backup; replace: (value: Backup) => void; retry: () => void }
export type UnloadedWorkoutRestore = { canRestore: () => boolean; status: () => SaveStatus; replace: (backup: Backup) => Promise<void> }
export const WorkspaceGate = forwardRef<WorkoutHandle, { identity: Identity; view: View; onStatus: (status: SaveStatus) => void; onLoadState: (state: WorkoutLoadState) => void; onUnloadedRestore: (restore: UnloadedWorkoutRestore | null) => void }>(function WorkspaceGate({ identity, view, onStatus, onLoadState, onUnloadedRestore }, ref) {
  const [state, setState] = useState<{ storage: Storage; online: OnlineWorkoutStore | null; backup: Backup | null } | null>(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let active = true
    onLoadState('loading')
    onUnloadedRestore(null)
    const storage = memoryStorage()
    if (identity.demo) { seedDemoWorkouts(storage, sampleDays); onLoadState('ready'); setState({ storage, online: null, backup: null }); return () => { active = false } }
    if (!supabase) { setError('Check your connection and online workout configuration. No local workout data was loaded.'); onLoadState('failed'); return () => { active = false } }
    const online = new OnlineWorkoutStore(supabase, identity.id)
    setError('')
    online.load().then(backup => {
      if (!active) return
      // The cloud decoder already produced a detached, validated backup. Hydrate state
      // directly instead of stringifying and parsing the entire history through Storage.
      onLoadState('ready')
      setState({ storage, online, backup })
    }).catch(reason => { if (active) {
      setError(reason instanceof WorkoutFormatError
        ? reason.message
        : 'Check your connection and that the online workout database migration has been applied. No local workout data was loaded.')
      onLoadState('failed')
      if (online.canReplaceUnloaded()) onUnloadedRestore({
        canRestore: () => active && online.canReplaceUnloaded(),
        status: () => online.getStatus(),
        replace: async backup => {
          if (!active) throw new Error('The account or load attempt changed. Restore was stopped.')
          const replacement = await online.replaceUnloaded(backup)
          if (!active) throw new Error('The account or load attempt changed. Other apps were not restored.')
          onUnloadedRestore(null); onLoadState('ready'); setError(''); setState({ storage, online, backup: replacement })
        },
      })
    } })
    return () => { active = false }
  }, [identity.id, identity.demo, attempt, onLoadState, onUnloadedRestore])
  if (error) return <div hidden={view !== 'workout' && view !== 'settings'} className="auth-card"><h1>Could not load workouts</h1><p role="alert">{error}</p><button className="primary" onClick={() => { onUnloadedRestore(null); onLoadState('loading'); setAttempt(value => value + 1) }}>Retry</button></div>
  if (!state) return <p hidden={view !== 'workout' && view !== 'settings'}>Loading workouts…</p>
  return <WorkoutApp ref={ref} identity={identity} view={view} onStatus={onStatus} storage={state.storage} online={state.online} initialBackup={state.backup}/>
})
const WorkoutApp = forwardRef<WorkoutHandle, { identity: Identity; view: View; onStatus: (status: SaveStatus) => void; storage: Storage; online: OnlineWorkoutStore | null; initialBackup: Backup | null }>(function WorkoutApp({ identity, view, onStatus, storage: localStorage, online, initialBackup }, ref) {
  const confirmAction = useScopedConfirm()
  const drafts = useContext(DraftContext)
  const storageKey = identity.demo ? key : `one-ring-user-${identity.id}`
  const warmupKey = `${storageKey}-warmups`
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('saved')
  const [routinePending, setRoutinePending] = useState(false)
  const [data, setData] = useState<Data>(() => {
    const loaded = initialBackup?.data || (identity.demo ? load(localStorage, storageKey) : { completed: [], workouts: [], session: null })
    const normalized = { ...loaded, workouts: loaded.workouts.map((workout: Workout) => ({ ...workout, id: workout.id || crypto.randomUUID() })) }
    if (normalized.workouts.some((workout: Workout, index: number) => workout.id !== loaded.workouts[index].id)) localStorage.setItem(storageKey, JSON.stringify(normalized))
    return normalized
  })
  const routinesKey = `${storageKey}-routine`
  const [days, setDays] = useState<Day[]>(() => { try { const saved = initialBackup?.days || JSON.parse(localStorage.getItem(routinesKey) || 'null'); return identifyDays(Array.isArray(saved) && saved.length ? saved : sampleDays) } catch { return identifyDays(sampleDays) } })
  const saveDays = (next: Day[]) => { const identified = identifyDays(next); setDays(identified); localStorage.setItem(routinesKey, JSON.stringify(identified)) }
  const bookKey = `${storageKey}-routine-book`
  const [book, setBook] = useState<RoutineBook>(() => {
    try { const saved = initialBackup?.routines || JSON.parse(localStorage.getItem(bookKey) || 'null'); if (saved && Array.isArray(saved.routines) && saved.routines.some((r: { id: string }) => r.id === saved.active)) return saved } catch { /* keep legacy routine */ }
    return { active: 'initial', routines: [{ id: 'initial', name: 'My routine', days, completed: data.completed }] }
  })
  const currentBook = (): RoutineBook => ({ ...book, routines: book.routines.map(routine => routine.id === book.active ? { ...routine, days, completed: data.completed, skippedDays: data.skippedDays || [] } : routine) })
  const rotations = book.routines.find(routine => routine.id === book.active)?.rotations || []
  const recordCycle = (events: Omit<CycleEvent, 'id' | 'at'>[], nextRotations?: Rotation[], at = new Date().toISOString()) => { const updated = currentBook(); setBook({ ...updated, routines: updated.routines.map(routine => routine.id === updated.active ? { ...routine, rotations: nextRotations || routine.rotations, cycleHistory: [...(routine.cycleHistory || []), ...events.map(event => ({ ...event, routineName: routine.name, daysSnapshot: days.map(day => ({ id: day.id, name: day.name })), completedBefore: [...data.completed], skippedBefore: [...(data.skippedDays || [])], id: crypto.randomUUID(), at }))] } : routine) }) }
  useEffect(() => { localStorage.setItem(bookKey, JSON.stringify(currentBook())) }, [book, days, data.completed, data.skippedDays])
  const libraryKey = `${storageKey}-library`
  const [library, setLibrary] = useState<Exercise[]>(() => {
    let unique: Exercise[] | null = null
    try { const saved = initialBackup?.library || JSON.parse(localStorage.getItem(libraryKey) || 'null'); if (Array.isArray(saved)) unique = saved } catch { /* start with existing routine exercises */ }
    if (!unique) {
      const all = days.flatMap(day => day.exercises)
      unique = all.filter((exercise, index) => all.findIndex(other => other.name === exercise.name) === index)
      for (const name of all.flatMap(exercise => exercise.alternatives || [])) if (!unique.some(exercise => exercise.name === name)) unique.push({ name, equipment: '', sets: '' })
    }
    const withIds = unique.map(exercise => ({ ...exercise, id: exercise.id || crypto.randomUUID() }))
    localStorage.setItem(libraryKey, JSON.stringify(withIds))
    return withIds
  })
  const saveLibrary = (next: Exercise[]) => {
    const byId = new Map(next.filter(item => item.id).map(item => [item.id, item]))
    const renamed = new Map(library.flatMap(item => {
      const updated = item.id && byId.get(item.id)
      return updated && updated.name !== item.name && library.filter(candidate => candidate.name === item.name).length === 1 ? [[item.name, updated.name] as const] : []
    }))
    const updateDays = (source: Day[]) => source.map(day => ({ ...day, exercises: day.exercises.map(slot => {
      const legacy = !slot.id ? library.filter(item => item.name === slot.name) : []
      const updated = byId.get(slot.id || (legacy.length === 1 ? legacy[0].id : undefined))
      return updated ? { ...updated, sets: slot.sets, routineSlotId: slot.routineSlotId, rotationGroupId: slot.rotationGroupId, rotationMode: slot.rotationMode, alternatives: slot.alternatives?.map(name => renamed.get(name) || name) } : slot
    }) }))
    const updatedDays = updateDays(days)
    const updatedBook = currentBook()
    setBook({ ...updatedBook, routines: updatedBook.routines.map(routine => ({ ...routine, days: updateDays(routine.days) })) })
    saveDays(updatedDays); setLibrary(next); localStorage.setItem(libraryKey, JSON.stringify(next))
  }
  const [page, setPageState] = useState<'home' | 'routine' | 'builder' | 'library' | 'session' | 'activity' | 'receipt'>('routine')
  const [receiptId, setReceiptId] = useState('')
  const [suspended, setSuspended] = useState<'builder' | 'session' | null>(null)
  const [libraryTarget, setLibraryTarget] = useState<ExerciseLibraryTarget | undefined>()
  const [missingExercise, setMissingExercise] = useState<Exercise | null>(null)
  const [libraryHeld, setLibraryHeld] = useState(false)
  const [historyTarget, setHistoryTarget] = useState<(HistoryTarget & { key: string }) | undefined>()
  const [builderHeld, setBuilderHeld] = useState(false)
  const [sessionHeld, setSessionHeld] = useState(false)
  const [builderGeneration, setBuilderGeneration] = useState(0)
  const [sessionGeneration, setSessionGeneration] = useState(0)
  const [reviewWorkoutId, setReviewWorkoutId] = useState('')
  const [receiptOutcome, setReceiptOutcome] = useState('')
  const [builderDirty, setBuilderDirty] = useState(false)
  const [sessionDirty, setSessionDirty] = useState(false)
  const [sessionDraftNames, setSessionDraftNames] = useState<string[]>([])
  const [libraryDirty, setLibraryDirty] = useState(false)
  const [historyDirty, setHistoryDirty] = useState(false)
  const [activityRootRequest, setActivityRootRequest] = useState(0)
  const [confirmation, setConfirmation] = useState<{ title: string; message: string; label: string; cancelLabel?: string; action: () => void } | null>(null)
  const libraryOrigin = useRef<{ page: 'builder' | 'session'; scroll: number; focus: HTMLElement | null } | null>(null)
  const hasDraft = () => builderDirty || sessionDirty || libraryDirty || historyDirty || !!drafts?.has('workout-')
  const openLibrary = (origin: 'builder' | 'session', target: Omit<ExerciseLibraryTarget, 'key'> = {}) => {
    libraryOrigin.current = { page: origin, scroll: window.scrollY, focus: document.activeElement instanceof HTMLElement ? document.activeElement : null }
    if (origin === 'builder') setBuilderHeld(true)
    else setSessionHeld(true)
    setLibraryTarget({ ...target, key: crypto.randomUUID() })
    setSuspended(origin); setPageState('library')
  }
  const returnFromLibrary = () => {
    const origin = libraryOrigin.current
    if (!origin) return
    const apply = () => {
      setLibraryDirty(false); setLibraryHeld(false); setLibraryTarget(undefined); setMissingExercise(null); libraryOrigin.current = null; setPageState(origin.page); setSuspended(null)
      requestAnimationFrame(() => { window.scrollTo(0, origin.scroll); requestAnimationFrame(() => {
        const focus = origin.focus?.isConnected ? origin.focus : document.querySelector<HTMLElement>('.exercise-header, .builder-title h1')
        if (focus) { if (!focus.hasAttribute('tabindex') && !focus.matches('button,input,textarea,a')) focus.tabIndex = -1; focus.focus({ preventScroll: true }) }
      }) })
    }
    if (libraryDirty) setConfirmation({ title: 'Discard exercise edits?', message: 'Your unsaved exercise changes will be lost. The suspended task will be retained.', label: 'Discard and return', action: apply })
    else apply()
  }
  const openHistoryTarget = (target: { kind: 'occurrence'; ref: OccurrenceRef } | { kind: 'exercise'; exerciseId: string }) => {
    if (target.kind === 'occurrence' && !workoutHistory.resolve(data.workouts, target.ref)) { setNotice('This recorded occurrence is no longer available.'); return }
    const focus = document.activeElement instanceof HTMLElement || document.activeElement instanceof SVGElement ? document.activeElement : null
    const dialog = focus?.closest('dialog, .history-surface')
    const scopeId = dialog?.id || focus?.closest('[data-library-scope]')?.id
    const focusScope = scopeId ? `#${CSS.escape(scopeId)}` : page === 'session' ? '.session-layout' : '.library-detail'
    const focusable = Array.from(document.querySelector(focusScope)?.querySelectorAll('[data-history-focus]') || []).filter(element => element.getClientRects().length > 0)
    const origin: HistoryOrigin = { view: page === 'session' ? 'session' : 'library', scroll: window.scrollY, focus, focusScope, focusKey: focus?.getAttribute('data-history-focus') || undefined, focusIndex: focus ? focusable.indexOf(focus) : undefined }
    if (page === 'session') setSessionHeld(true)
    if (page === 'library') setLibraryHeld(true)
    setHistoryTarget({ ...target, origin, key: crypto.randomUUID() }); setPageState('activity')
  }
  const openHistory = (ref: OccurrenceRef) => openHistoryTarget({ kind: 'occurrence', ref })
  const returnFromHistory = (origin: HistoryOrigin) => {
    const destination = origin.view === 'session' ? 'session' : 'library'
    setHistoryTarget(undefined); setPageState(destination)
    if (origin.notice) setNotice(origin.notice)
    requestAnimationFrame(() => {
      window.scrollTo(0, origin.scroll || 0)
      requestAnimationFrame(() => {
        const scope = document.querySelector<HTMLElement>(origin.focusScope || '.library-detail')
        const rows = Array.from(scope?.querySelectorAll<HTMLElement | SVGElement>('[data-history-focus]') || []).filter(element => element.getClientRects().length > 0)
        const exact = origin.focusKey ? rows.find(element => element.getAttribute('data-history-focus') === origin.focusKey) : origin.focus?.isConnected ? origin.focus : undefined
        const fallback = exact || rows[Math.min(rows.length - 1, Math.max(0, origin.focusIndex || 0))] || scope?.querySelector<HTMLElement>('.exercise-header, .exercise-context-heading, h2')
        if (fallback) { if (fallback instanceof HTMLElement && !fallback.hasAttribute('tabindex') && fallback.tagName !== 'BUTTON') fallback.tabIndex = -1; fallback.focus({ preventScroll: true }) }
        if (!exact && origin.focusKey) setNotice('The corrected result no longer appears in the originating evidence. Your task and filters are retained; focus moved to the nearest result or heading.')
      })
    })
  }
  const recoveryBlocked = () => saveStatus === 'error' || saveStatus === 'conflict' || online?.getStatus() === 'error' || online?.getStatus() === 'conflict'
  const deletionState = useRef({ library, book: currentBook(), busy: true })
  deletionState.current = { library, book: currentBook(), busy: Boolean(data.session) || hasDraft() || saveStatus !== 'saved' || Boolean(online && online.getStatus() !== 'saved') }
  const deleteExercise = async (exercise: Exercise) => {
    const before = deletionState.current
    const blocked = deletionBlock(exercise, before.library, before.book, before.busy)
    if (blocked) { void showMessage(blocked); return }
    const baseline = JSON.stringify(before)
    if (!await confirmAction(`Delete ${exercise.name} permanently? Its library metadata, setup and reference will be removed. Historical workouts and results remain unchanged. A prior backup can restore the entry.`, 'Delete exercise permanently', 'Keep exercise')) return
    const current = deletionState.current
    const reason = recheckDeletion(baseline, exercise.id!, current)
    if (reason) { void showMessage(reason); return }
    const next = current.library.filter(item => item.id !== exercise.id)
    localStorage.setItem(libraryKey, JSON.stringify(next)); setLibrary(next)
    setNotice(identity.demo ? 'Exercise removed in this demo; changes reset on refresh.' : 'Exercise removed locally. Check workspace saving status before leaving.')
  }
  const setPage = (next: typeof page, after?: () => void) => {
    // Returning from a supporting library visit preserves suspended tasks.
    if (page === 'library' && suspended && next === suspended && !after) {
      returnFromLibrary(); return
    }
    if ((next !== page || after) && hasDraft()) {
      const title = page === 'builder' && !sessionDirty && !libraryDirty ? 'Discard routine draft?' : page === 'session' && !builderDirty && !libraryDirty ? 'Leave workout?' : page === 'activity' && !builderDirty && !sessionDirty ? 'Discard history corrections?' : 'Discard workout drafts?'
      setConfirmation({ title, message: 'Unconfirmed workout, routine, exercise and history edits will be discarded. Confirmed workout entries remain.', label: page === 'session' && !builderDirty && !libraryDirty ? 'Leave workout' : 'Discard and leave', action: () => {
        setBuilderHeld(false); setSessionHeld(false); setLibraryHeld(false); setHistoryTarget(undefined); setSuspended(null)
        setBuilderDirty(false); setSessionDirty(false); setLibraryDirty(false); setHistoryDirty(false)
        setBuilderGeneration(value => value + 1); setSessionGeneration(value => value + 1)
        if (next === 'activity') setReviewWorkoutId('')
        setPageState(next); after?.()
      } }); return
    }
    if (next === 'activity') setReviewWorkoutId('')
    if (next === 'library') setLibraryTarget(undefined)
    if (next !== page) { setBuilderHeld(false); setSessionHeld(false); setLibraryHeld(false); setHistoryTarget(undefined); setSuspended(null) }
    setPageState(next)
    after?.()
  }
  const readyRef = useRef<() => boolean>(() => false)
  const snapshotRef = useRef(() => snapshot())
  readyRef.current = () => saveStatus === 'saved' && (!online || online.getStatus() === 'saved') && !hasDraft()
  snapshotRef.current = () => snapshot()
  useImperativeHandle(ref, () => ({ leave: done => { if (recoveryBlocked()) done(); else setPage('home', done) }, open: () => { if (!recoveryBlocked() && !hasDraft()) setPage('routine') }, canSignOut: () => readyRef.current(), canUpdate: () => saveStatus === 'saved' && (!online || online.getStatus() === 'saved') && !hasDraft() && (page === 'home' || page === 'routine'), isRecoveryBlocked: recoveryBlocked, snapshot, exportData, validateBackup: value => prepareRestore(parseBackup(JSON.stringify(value)), days), replace: applyBackup, retry: () => online?.retry() }))
  const [selectedDay, setSelectedDay] = useState('')
  const [warmupItems, setWarmupItems] = useState<string[]>(() => { try { return initialBackup?.warmupItems || JSON.parse(localStorage.getItem(warmupKey) || (identity.demo ? localStorage.getItem('one-ring-warmups') : null) || 'null') || ['A little movement', 'Get the joints moving'] } catch { return ['A little movement', 'Get the joints moving'] } })
  // Acknowledgement/status renders do not change this local workspace revision.
  // A real workspace change invalidates a historical draft's captured baseline.
  const workspaceVersion = useRef({ data, days, book, library, warmupItems, revision: 0 })
  if (workspaceVersion.current.data !== data || workspaceVersion.current.days !== days || workspaceVersion.current.book !== book || workspaceVersion.current.library !== library || workspaceVersion.current.warmupItems !== warmupItems) {
    workspaceVersion.current = { data, days, book, library, warmupItems, revision: workspaceVersion.current.revision + 1 }
  }
  const [notice, setNotice] = useState('')
  const [cancellationNotice, setCancellationNotice] = useState(false)
  const cancellationShown = useRef(false)
  useEffect(() => {
    if (!cancellationNotice) { cancellationShown.current = false; return }
    if (view === 'workout' && page === 'routine') cancellationShown.current = true
    else if (cancellationShown.current) { cancellationShown.current = false; setCancellationNotice(false) }
  }, [cancellationNotice, page, view])
  const save = (next: Data) => { setData(next); localStorage.setItem(storageKey, JSON.stringify(next)) }
  const saveHistoricalWorkout = (workoutIndex: number, next: Workout, baseline?: Workout): boolean => {
    const current = data.workouts[workoutIndex]
    if (recoveryBlocked() || !current || next.id !== current.id || (baseline && JSON.stringify(current) !== JSON.stringify(baseline))) return false
    save({ ...data, workouts: data.workouts.map((workout, index) => index === workoutIndex ? next : workout) })
    return true
  }
  const remaining = days.filter(day => !data.completed.includes(day.name))
  const nextDay = remaining[0] || days[0]
  const currentDay = days.find(day => day.name === selectedDay) || nextDay
  const session = data.session
  const updateSession = (next: Session) => {
    save({ ...data, session: next })
  }
  const saveRoutineDraft = (nextDays: RoutineDay[], nextRotations: Rotation[], names: Record<string, string | null>, baseline: string) => {
    if (session) { setNotice('Finish or cancel the active workout before saving routine changes.'); return false }
    if (baseline !== JSON.stringify({ days, rotations })) { setNotice('The saved routine changed while editing. Your draft has not been applied; review it before retrying.'); return false }
    nextDays = identifyDays(nextDays)
    const nextData = { ...data, completed: mapCycleDays(data.completed, names), skippedDays: mapCycleDays(data.skippedDays || [], names) }
    const updated = currentBook()
    const nextBook = { ...updated, routines: updated.routines.map(routine => routine.id === updated.active ? { ...routine, days: nextDays, completed: nextData.completed, skippedDays: nextData.skippedDays, rotations: nextRotations } : routine) }
    const writes: [string, string][] = [[storageKey, JSON.stringify(nextData)], [routinesKey, JSON.stringify(nextDays)], [bookKey, JSON.stringify(nextBook)]]
    const original = writes.map(([key]) => [key, localStorage.getItem(key)] as const)
    try { writes.forEach(([key, value]) => localStorage.setItem(key, value)) } catch { original.forEach(([key, value]) => { try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value) } catch { /* best effort */ } }); setNotice('Could not save routine changes. Your draft is unchanged.'); return false }
    if (!identity.demo) setRoutinePending(true)
    setDays(nextDays); setData(nextData); setBook(nextBook); setSelectedDay(names[selectedDay] || ''); setNotice(identity.demo ? 'Routine changes applied in this demo; they reset on refresh.' : 'Routine changes confirmed locally. Check workspace status before leaving.'); return true
  }
  const switchRoutine = (id: string) => {
    if (data.session) { void showMessage('Finish your current workout before switching routines.'); return }
    const updated = currentBook()
    const target = updated.routines.find(routine => routine.id === id)
    if (!target) return
    setBook({ ...updated, active: id }); saveDays(target.days); save({ ...data, completed: target.completed, skippedDays: target.skippedDays || [] }); setSelectedDay('')
  }
  const createRoutine = (name: string) => {
    if (data.session) { void showMessage('Finish your current workout before switching routines.'); return }
    const routine = { id: crypto.randomUUID(), name, days: [{ name: 'Day 1', subtitle: '', exercises: [] }], completed: [] as string[] }
    const updated = currentBook(); setBook({ active: routine.id, routines: [...updated.routines, routine] }); saveDays(routine.days); save({ ...data, completed: [], skippedDays: [] }); setSelectedDay('')
  }
  const start = (day: Day | null) => {
    if (session) { setPage('session'); setNotice('Resume your workout in progress.'); return }
    const exercises = day ? planExercises(day.name, day.exercises, library, rotations).map((exercise, index) => ({ ...exercise, sessionSlotId: day.exercises[index].routineSlotId || crypto.randomUUID(), sessionItemId: crypto.randomUUID(), sessionSource: exercise.rotationGroupId ? 'cycle' as const : 'planned' as const })) : []
    if (new Set(exercises.map(exercise => exercise.name)).size !== exercises.length) { void showMessage('This rotation produces the same exercise twice on this day. Adjust the routine or rotation before starting.'); return }
    const plan = day ? exercises.map(exercise => ({ slotId: exercise.sessionSlotId, name: exercise.name, exerciseId: exercise.id, equipment: exercise.equipment, cycleId: exercise.rotationGroupId, cycleName: rotations.find(group => group.id === exercise.rotationGroupId)?.name })) : []
    const routine = book.routines.find(item => item.id === book.active)
    save({ ...data, session: { id: crypto.randomUUID(), day: day?.name || 'Free workout', dayId: day?.id, ...sessionStartDates(new Date()), routineId: day ? routine?.id : undefined, routineName: day ? routine?.name : undefined, plan, exercises, entries: Object.fromEntries(exercises.map(e => [e.name, startingSets(e, data.workouts)])), skipped: [], warmups: [], cardio: Object.fromEntries(exercises.map(e => { const prev = previousFor(data.workouts, e)?.cardio; return [e.name, prev ? { ...prev, done: false } : { duration: '', speed: '', incline: '', done: false }] })) } })
    setPage('session')
  }
  const finishSession = (finished: Session, outcome: ReturnType<typeof finishOutcome>) => {
    const dates = sessionFinishDates(finished, new Date())
    const workout: Workout = { id: finished.id || crypto.randomUUID(), day: finished.day, dayId: finished.dayId, ...dates, routineId: finished.routineId, routineName: finished.routineName, plan: finished.plan, exercises: finished.exercises.map(e => ({ id: e.sessionItemId, name: e.name, exerciseId: e.id, plannedName: e.plannedName, plannedId: e.plannedId, equipmentSnapshot: e.equipment, sessionSlotId: e.sessionSlotId, source: e.sessionSource, ...cycleCompletionMetadata(e, !finished.skipped.includes(e.name) && exerciseComplete(finished, e), dates.finishedAt), sets: !finished.skipped.includes(e.name) && exerciseComplete(finished, e) ? (finished.entries[e.name] || []).filter(s => s.done) : [], skipped: finished.skipped.includes(e.name), note: finished.notes?.[e.name], cardio: !finished.skipped.includes(e.name) && finished.cardio?.[e.name]?.done ? finished.cardio[e.name] : undefined })) }
    const cycleEvents: Omit<CycleEvent, 'id' | 'at'>[] = []
    if (outcome.dayEvent) cycleEvents.push({ type: outcome.dayEvent, day: finished.day, workoutId: workout.id })
    if (outcome.rollover) { cycleEvents.push({ type: 'rollover' }); setNotice('Cycle complete. A fresh cycle is ready for you.') } else setNotice(identity.demo ? 'Workout recorded in this demo; it resets on refresh.' : 'Workout recorded locally. Check saving status before leaving.')
    recordCycle(cycleEvents, outcome.nextRotations, dates.finishedAt)
    save({ completed: outcome.nextCompleted, skippedDays: outcome.nextSkipped, workouts: [workout, ...data.workouts], session: null }); setSessionHeld(false); setSessionDirty(false); setSessionDraftNames([]); setReceiptId(workout.id!); setReceiptOutcome(outcome.receipt); setReviewWorkoutId(''); setPageState('receipt')
  }
  const finish = () => {
    if (!session) return
    const outcome = finishOutcome(session, days, data.completed, data.skippedDays || [], rotations, sessionDraftNames)
    setConfirmation({ title: 'Finish workout?', message: `${outcome.summary}${sessionDraftNames.length ? ' Return to the workout to keep editing.' : ''}`, label: 'Finish workout', cancelLabel: 'Return to workout', action: () => finishSession(session, outcome) })
  }
  const cancelSession = () => {
    if (!session) return
    const returnToBuilder = page === 'builder' || builderHeld || suspended === 'builder'
    const outcome = finishOutcome(session, days, data.completed, data.skippedDays || [], rotations, sessionDraftNames)
    const skippedNames = session.exercises.filter(item => session.skipped.includes(item.name)).map(item => item.name)
    const unfinishedNames = session.exercises.filter(item => !session.skipped.includes(item.name) && !outcome.completedNames.includes(item.name)).map(item => item.name)
    const list = (names: string[]) => `${names.length}${names.length ? `: ${names.join(', ')}` : ''}`
    setConfirmation({ title: 'Cancel workout?', message: `Discard this in-progress workout, including confirmed logs and notes? Recorded ${list(outcome.completedNames)}. Skipped ${list(skippedNames)}. Unfinished ${list(unfinishedNames)}. Unconfirmed edits ${list(sessionDraftNames)}. Previously completed workouts are kept. No routine day is accounted for and no routine or exercise cycle progress changes. Setup already saved to the library is kept.`, label: 'Cancel workout', action: () => { save({ ...data, session: null }); setSessionHeld(false); setSessionDirty(false); setSessionDraftNames([]); setCancellationNotice(true); setPageState(returnToBuilder ? 'builder' : 'routine'); setBuilderHeld(returnToBuilder); setSuspended(null) } })
  }
  const updateSetup = (exercise: Exercise, note: string) => {
    const uniqueLegacy = library.filter(item => item.name === exercise.name)
    const resolvedId = exercise.id || (uniqueLegacy.length === 1 ? uniqueLegacy[0].id : undefined)
    const matches = (item: Exercise) => item.id ? Boolean(resolvedId && item.id === resolvedId) : Boolean(resolvedId && uniqueLegacy.length === 1 && item.name === exercise.name)
    const update = (item: Exercise) => matches(item) ? { ...item, note } : item
    const nextLibrary = library.map(update)
    const nextDays = days.map(day => ({ ...day, exercises: day.exercises.map(update) }))
    const updatedBook = currentBook()
    setLibrary(nextLibrary); localStorage.setItem(libraryKey, JSON.stringify(nextLibrary))
    saveDays(nextDays)
    setBook({ ...updatedBook, routines: updatedBook.routines.map(routine => ({ ...routine, days: routine.days.map(day => ({ ...day, exercises: day.exercises.map(update) })) })) })
    if (session) save({ ...data, session: { ...session, exercises: session.exercises.map(item => item.sessionItemId && item.sessionItemId === exercise.sessionItemId ? { ...item, note } : update(item)) } })
  }
  const skipDay = (day: string) => setConfirmation({ title: `Skip ${day}?`, message: 'This day will be skipped for the current routine cycle.', label: 'Skip day', action: () => { let completed = [...data.completed, day]; let skippedDays = [...(data.skippedDays || []), day]; const events: Omit<CycleEvent, 'id' | 'at'>[] = [{ type: 'skipped', day }]; if (completed.length >= days.length) { events.push({ type: 'rollover' }); completed = []; skippedDays = [] } recordCycle(events); save({ ...data, completed, skippedDays }); setNotice(`${day} skipped for this cycle.`) } })
  const snapshot = (): Backup => ({ version: 3, data, warmupItems, days, library, routines: currentBook() })
  const exportData = () => { const exportedAt = new Date().toISOString(); const blob = new Blob([JSON.stringify({ ...snapshot(), scope: 'workouts', exportedAt })], { type: 'application/json' }); const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = `one-ring-workouts-${exportedAt.replace(/[:.]/g, '-')}.json`; a.click(); URL.revokeObjectURL(url) }
  const applyBackup = (parsed: Backup) => {
    const prepared = prepareRestore(parsed, days)
    const restoredDays = identifyDays(prepared.days!)
    const restoredData = prepared.data
    const restoredBook = prepared.routines!
    const restoredLibrary = prepared.library!
    const writes: [string, string][] = [[storageKey, JSON.stringify(restoredData)], [routinesKey, JSON.stringify(restoredDays)], [libraryKey, JSON.stringify(restoredLibrary)], [warmupKey, JSON.stringify(parsed.warmupItems)], [bookKey, JSON.stringify(restoredBook)]]
    const original = writes.map(([key]) => [key, localStorage.getItem(key)] as const)
    try { writes.forEach(([key, value]) => localStorage.setItem(key, value)) }
    catch (error) { original.forEach(([key, value]) => { try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value) } catch { /* report failure below */ } }); throw error }
    setData(restoredData); setDays(restoredDays); setBook(restoredBook); setLibrary(restoredLibrary); setWarmupItems(parsed.warmupItems); setSelectedDay(''); setHistoryDirty(false)
    setBuilderHeld(false); setSessionHeld(false); setLibraryHeld(false); setHistoryTarget(undefined); setSuspended(null); setLibraryTarget(undefined); libraryOrigin.current = null
    setBuilderGeneration(value => value + 1); setSessionGeneration(value => value + 1)
  }
  const restore = async (file?: File) => {
    if (!file) return
    if (!readyRef.current()) { void showMessage('Finish workout edits and wait for saving before restoring.'); return }
    const baseline = JSON.stringify(snapshotRef.current())
    const unchanged = () => readyRef.current() && JSON.stringify(snapshotRef.current()) === baseline
    try {
      if (file.size > BACKUP_FILE_LIMIT) throw new Error('Backup is too large.')
      const value = JSON.parse(await file.text())
      if (value && typeof value === 'object') { delete value.scope; delete value.exportedAt }
      const parsed = parseBackup(JSON.stringify(value))
      const prepared = prepareRestore(parsed, days)
      if (!unchanged()) { void showMessage('Workout data or edits changed while reading. Finish saving and try again.'); return }
      if (!await confirmAction('Replace current workout data with this backup? Export your current data first.', 'Replace workout data', 'Keep current data')) return
      if (!unchanged()) { void showMessage('Workout data or edits changed while confirming. Finish saving and try again.'); return }
      applyBackup(prepared); setNotice(identity.demo ? 'Backup restored for this demo.' : 'Backup loaded. Wait for saving to finish before leaving.'); setPage('home')
    } catch (reason) { const message = reason instanceof Error && reason.message.startsWith('Incompatible workout backup format.') ? reason.message : 'Unable to restore this backup. The file may be invalid or exceed the permitted size.'; void showMessage(`${message} Your current workout data was not replaced.`) }
  }

  useLayoutEffect(() => {
    if (!online) return
    online.onStatus = status => { setSaveStatus(status); if (status === 'saved') setRoutinePending(false) }
    return () => { online.onStatus = () => {} }
  }, [online])
  useLayoutEffect(() => { onStatus(saveStatus) }, [saveStatus, onStatus])
  useLayoutEffect(() => {
    if (!online) return
    try { online.update(snapshot()) } catch { setSaveStatus('error') }
  }, [online, data, days, book, library, warmupItems])
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (saveStatus !== 'saved' || hasDraft()) event.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [saveStatus, builderDirty, sessionDirty, libraryDirty, historyDirty, drafts])

  return <>
    {online && saveStatus === 'saving' && <div role="status" style={{ position: 'fixed', top: 8, left: '50%', transform: 'translateX(-50%)', zIndex: 999, background: '#171717', color: '#fff', padding: '8px 16px', borderRadius: 8 }}>Saving workouts…</div>}
    {confirmation && <ConfirmDialog title={confirmation.title} message={confirmation.message} confirmLabel={confirmation.label} cancelLabel={confirmation.cancelLabel} onCancel={() => setConfirmation(null)} onConfirm={() => { const action = confirmation.action; setConfirmation(null); action() }}/> }
    <div hidden={view !== 'workout'}>
    {identity.demo && <p className="demo-example-note">Demo mode · Fictional sample workouts. Changes reset when you refresh.</p>}
    {notice && <div className="notice">{notice}<button onClick={() => setNotice('')} aria-label="Dismiss"><X size={16}/></button></div>}
    {cancellationNotice && page === 'routine' && <div className="notice" role="status">Workout cancelled.<button onClick={() => setCancellationNotice(false)} aria-label="Dismiss cancellation notice"><X size={16}/></button></div>}
    <nav className="workout-subnav" aria-label="Workout Tracker"><strong>Workout Tracker</strong><button aria-current={page === 'routine' || page === 'session' || page === 'receipt' ? 'page' : undefined} className={page === 'routine' || page === 'session' || page === 'receipt' ? 'active' : ''} onClick={() => setPage('routine')}>Workout</button><button aria-current={page === 'builder' ? 'page' : undefined} className={page === 'builder' ? 'active' : ''} onClick={() => setPage('builder')}>Build routine</button><button aria-current={page === 'library' ? 'page' : undefined} className={page === 'library' ? 'active' : ''} onClick={() => setPage('library')}>Library</button><button aria-current={page === 'activity' ? 'page' : undefined} className={page === 'activity' ? 'active' : ''} onClick={() => { if (page === 'activity') setActivityRootRequest(value => value + 1); else setPage('activity') }}>Activity</button></nav>
    <HistorySurfaceProvider>
    {page === 'routine' && <div className="workout-home">
      <div className="workout-home-heading"><h1>Workout<span className="accent">.</span></h1></div>
      {session ? <button className="resume active-session" onClick={() => setPage('session')}><span><strong>● Workout in progress</strong><small>{session.day} · {session.exercises.filter(item => !session.skipped.includes(item.name) && exerciseComplete(session, item)).length} recorded · {session.skipped.length} skipped · {session.exercises.filter(item => !session.skipped.includes(item.name) && !exerciseComplete(session, item)).length} to do</small></span><span>Resume <ArrowRight size={16}/></span></button> : <section className="up-next-card"><div><h2>{currentDay ? currentDay.name : 'Start a workout'}</h2><p>{currentDay ? `First: ${planExercises(currentDay.name, currentDay.exercises, library, rotations)[0]?.name || 'No exercises yet'}` : 'Choose your own exercises in a free workout.'}</p></div><div className="workout-start-actions">{currentDay && <button className="primary" onClick={() => start(currentDay)}>Start workout <ArrowRight size={16}/></button>}<button className="outline-button" onClick={() => start(null)}>Start free workout</button></div></section>}
      <div className="routine-picker"><label>Active routine<ChoiceSelect label="Active routine" value={book.active} onChange={value => switchRoutine(value)}>{book.routines.map(routine => <option key={routine.id} value={routine.id}>{routine.name}</option>)}</ChoiceSelect></label></div>
      <div className="routine-compact-heading"><h2>Routine days</h2><span>{data.completed.length} of {days.length} days accounted for</span></div>
      <div className="day-list">{days.map((day, i) => <button aria-pressed={currentDay?.name === day.name} className={`day-row ${currentDay?.name === day.name ? 'selected' : ''}`} key={day.id || day.name} onClick={() => setSelectedDay(day.name)}><span className={`day-number ${data.completed.includes(day.name) ? 'done' : ''}`}>{data.skippedDays?.includes(day.name) ? '–' : data.completed.includes(day.name) ? <Check size={16}/> : i + 1}</span><span className="day-info"><strong>{day.name} {day.name === nextDay?.name && <span className="up-next">UP NEXT</span>}</strong><small>{data.skippedDays?.includes(day.name) ? 'Skipped this cycle' : data.completed.includes(day.name) ? 'Completed this cycle' : `${day.exercises.length} exercises`}</small></span><ChevronRight size={17}/></button>)}</div>
      {!session && currentDay && <div className="day-preview"><div className="routine-compact-heading"><h2>{currentDay.name}</h2><span>{currentDay.exercises.length} exercises</span></div><div className="preview-exercises">{planExercises(currentDay.name, currentDay.exercises, library, rotations).map((exercise, index) => <div key={exercise.routineSlotId || index}><span>{index + 1}</span><strong>{exercise.name}</strong></div>)}</div><button className="primary wide" onClick={() => start(currentDay)}>Start {currentDay.name.toLowerCase()} day <ArrowRight size={17}/></button>{!data.completed.includes(currentDay.name) && <button className="text-button" onClick={() => skipDay(currentDay.name)}>Skip this day in the cycle</button>}</div>}
    </div>}
    {(page === 'builder' || suspended === 'builder' || builderHeld) && <div hidden={page !== 'builder'}><RoutineBuilder key={`${book.active}:${builderGeneration}`} days={days} library={library} rotations={rotations} routines={book.routines} activeRoutine={book.active} hasSession={Boolean(session)} persistenceLabel={routineSaveLabel(identity.demo, saveStatus, online?.getStatus(), routinePending)} onDirty={setBuilderDirty} onResetCycle={async () => { if (await confirmAction('Start a fresh routine cycle? Current day progress will be cleared.', 'Reset cycle', 'Keep progress')) { recordCycle([{ type: 'reset' }]); save({ ...data, completed: [], skippedDays: [] }) } }} onSave={saveRoutineDraft} active={page === 'builder'} onLibrary={() => openLibrary('builder')} onCreateExercise={() => openLibrary('builder', { create: true })} onResume={() => { setBuilderHeld(true); setSuspended('builder'); setPageState('session') }} onCancelSession={cancelSession} onNew={createRoutine} onSwitch={switchRoutine}/></div>}
    {page === 'library' && suspended && <button className="back-link" onClick={returnFromLibrary}>← Return to {suspended === 'builder' ? 'routine draft' : 'workout'}</button>}
    {page === 'library' && missingExercise && <section className="library-detail"><h1>{missingExercise.name}</h1><p>The exact exercise is unavailable in the library. This is the workout snapshot.</p><ExerciseDetails inline exercise={missingExercise} workouts={data.workouts} onOpenWorkout={openHistory}/></section>}
    {(page === 'library' || libraryHeld) && !missingExercise && <ExerciseLibrary hideDetailReturn={Boolean(suspended)} active={page === 'library'} detailOnly={suspended === 'session' && Boolean(libraryTarget?.exerciseId)} exercises={library} workouts={data.workouts} onSave={saveLibrary} onDelete={deleteExercise} onDirty={setLibraryDirty} target={libraryTarget} notice={notice} onReturn={suspended ? returnFromLibrary : undefined} onOpenWorkout={openHistory} onOpenHistory={exerciseId => openHistoryTarget({ kind: 'exercise', exerciseId })}/>}
    {(page === 'session' || suspended === 'session' || sessionHeld) && session && <div hidden={page !== 'session'}><WorkoutSession key={`${session.id || "legacy"}:${sessionGeneration}`} session={session} workouts={data.workouts} library={library} rotations={rotations} active={page === 'session'} onChange={updateSession} onFinish={finish} onCancel={cancelSession} onDirty={setSessionDirty} onDraftSummary={setSessionDraftNames} onBack={() => { if (builderHeld) { setSessionHeld(true); setSuspended('session'); setPageState('builder') } else setPage('routine') }} onLibrary={exercise => {
      const exact = exercise.id && library.filter(item => item.id === exercise.id).length === 1
      setMissingExercise(exercise.name && !exact ? exercise : null)
      openLibrary('session', exact ? { exerciseId: exercise.id } : exercise.name ? {} : { create: true })
    }} onOpenHistory={openHistory} onSetup={updateSetup}/></div>}
    {page === 'receipt' && (() => { const workout = data.workouts.find(item => item.id === receiptId); return workout ? <WorkoutReceipt workout={workout} workouts={data.workouts} outcome={receiptOutcome} workspaceLabel={identity.demo ? 'Demo only — changes reset on refresh.' : recoveryBlocked() ? 'Save needs attention. Your workspace remains available for recovery.' : saveStatus === 'saved' && online?.getStatus() === 'saved' ? (builderDirty || libraryDirty ? 'Workout recorded; unconfirmed routine or exercise edits remain.' : 'Workout workspace saved.') : 'Confirmed locally · saving workout workspace…'} onReview={() => { setReviewWorkoutId(receiptId); setPageState('activity') }} onReturn={() => setPageState(builderHeld ? 'builder' : 'routine')} returnLabel={builderHeld ? 'Return to routine draft' : 'Back to workout'}/> : null })()}
    {page === 'activity' && <Activity rootRequest={activityRootRequest} target={historyTarget} onReturn={returnFromHistory} openWorkoutId={reviewWorkoutId} workouts={data.workouts} library={library} onSaveLibrary={saveLibrary} onDeleteExercise={deleteExercise} onDirty={setHistoryDirty} revision={workspaceVersion.current.revision} saveBlockedReason={recoveryBlocked() ? saveStatus === 'conflict' || online?.getStatus() === 'conflict' ? 'The workspace changed online. Resolve the conflict before saving corrections.' : 'The workspace save failed. Resolve recovery before saving corrections.' : undefined} cycleRoutines={book.routines} cycleSelections={recordedCycleSelections(data.workouts)} cycleHistory={book.routines.flatMap(routine => (routine.cycleHistory || []).map(event => ({ routineId: routine.id, routine: event.routineName || routine.name, event })))} onSave={(workoutIndex, exerciseIndex, next) => { const workout = data.workouts[workoutIndex]; if (workout) saveHistoricalWorkout(workoutIndex, { ...workout, exercises: workout.exercises.map((item, i) => i === exerciseIndex ? next : item) }, workout) }} onSaveWorkout={saveHistoricalWorkout}/>}
    </HistorySurfaceProvider>
    </div>
    <div hidden={view !== 'settings'} className="settings-card backup-card"><h3>Workout backup</h3><p>Export or restore workout data only. Restoring replaces the current workout data.</p><div className="settings-actions"><button className="outline-button" onClick={exportData}><ArrowDownToLine size={16} aria-hidden="true"/> Export backup</button><label className="outline-button file-button" role="button" tabIndex={0} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.currentTarget.querySelector('input')?.click() } }}><RotateCcw size={16} aria-hidden="true"/> Restore backup<input type="file" accept="application/json,.json" onChange={e => { void restore(e.target.files?.[0]); e.target.value = '' }}/></label></div></div>
  </>
})
