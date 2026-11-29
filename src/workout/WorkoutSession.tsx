import { formatWorkoutDate } from './workoutDates'
import { ChoiceSelect } from '../ChoiceSelect'
import { useScopedConfirm } from '../AppDialog'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ChevronLeft, ChevronRight, List, X } from 'lucide-react'
import type { Exercise } from './ExerciseLibrary'
import type { Rotation } from './rotations'
import { addSessionExercise, adjacentExercise, exerciseComplete, recentPerformances, recentWorkoutPerformances, replaceSessionExercise, sessionAccountedFor, toggleSessionSkip } from './sessionLogic'
import { ResultTable, formatResult } from './ResultTable'
import { InfoTip } from '../InfoTip'
import { SetupText } from './SetupText'
import { Sheet } from './Sheet'
import { ExercisePicker } from './ExercisePicker'
import { useDraftCapture } from '../app/DraftCapture'
import { ResultEditor } from './ResultEditor'
import { evaluateResult, prefillSets } from './resultRules'
import { occurrenceKey, type OccurrenceRef } from './historySelectors'
import { WorkoutActionMenu } from './WorkoutActionMenu'

export type SetEntry = { weight: string; reps: string; done: boolean }
export type CardioEntry = { duration: string; speed: string; incline: string; done: boolean }
export type PlannedExercise = { slotId: string; name: string; exerciseId?: string; equipment: string; cycleId?: string; cycleName?: string }
export type WorkoutExercise = { id?: string; name: string; exerciseId?: string; plannedName?: string; plannedId?: string; equipmentSnapshot?: string; correctedFrom?: { name: string; exerciseId?: string; equipment?: string }; sessionSlotId?: string; source?: Exercise['sessionSource']; cycleSelectionId?: string; cycleSelectionAt?: string; sets: SetEntry[]; skipped: boolean; note?: string; cardio?: CardioEntry }
export type Workout = { id?: string; day: string; dayId?: string; date: string; exercises: WorkoutExercise[]; startedAt?: string; finishedAt?: string; routineId?: string; routineName?: string; plan?: PlannedExercise[] }
export type Session = { id?: string; day: string; dayId?: string; exercises: (Exercise & { cycleSelectionId?: string })[]; entries: Record<string, SetEntry[]>; skipped: string[]; warmups: string[]; notes?: Record<string, string>; cardio?: Record<string, CardioEntry>; startedAt?: string; trainingDate?: string; routineId?: string; routineName?: string; plan?: PlannedExercise[] }

const blankCardio = (): CardioEntry => ({ duration: '', speed: '', incline: '', done: false })
export const isCardio = (exercise: Exercise) => exercise.kind === 'cardio' || (!exercise.kind && /treadmill/i.test(exercise.name))
export function previousFor(workouts: Workout[], target: Exercise): WorkoutExercise | undefined {
  return recentPerformances(workouts, target, Infinity, true).find(({ exercise }) => Boolean(exercise.cardio) === isCardio(target) && evaluateResult(exercise.sets, exercise.cardio).length === 0)?.exercise
}
export function startingSets(exercise: Exercise, workouts: Workout[]): SetEntry[] {
  const previous = previousFor(workouts, exercise)
  return previous?.sets.length ? prefillSets(previous.sets) : [12, 10, 8].map(reps => ({ weight: '', reps: String(reps), done: false }))
}

type Props = {
  session: Session
  workouts: Workout[]
  library: Exercise[]
  rotations: Rotation[]
  onChange: (session: Session) => void
  onFinish: () => void
  onBack: () => void
  onCancel: () => void
  onDirty: (dirty: boolean) => void
  onDraftSummary: (names: string[]) => void
  onSetup: (exercise: Exercise, note: string) => void
  onLibrary: (exercise: Exercise) => void
  onOpenHistory?: (ref: OccurrenceRef) => void
  active: boolean
}

export function WorkoutSession({ session, workouts, library, rotations, onChange, onFinish, onBack, onCancel, onDirty, onDraftSummary, onSetup, onLibrary, onOpenHistory, active }: Props) {
  const confirmAction = useScopedConfirm()
  const [expanded, setExpanded] = useState<string | null>(() => session.exercises.find(exercise => !session.skipped.includes(exercise.name) && !exerciseComplete(session, exercise))?.name || session.exercises[0]?.name || null)
  const [drafts, setDrafts] = useState<Record<string, SetEntry[]>>({})
  const [cardioDrafts, setCardioDrafts] = useState<Record<string, CardioEntry>>({})
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({})
  const [editing, setEditing] = useState<string | null>(null)
  const [completedDetails, setCompletedDetails] = useState<Record<string, boolean>>({})
  const [picker, setPicker] = useState<'add' | 'replace' | null>(null)
  const [error, setError] = useState('')
  const [setupEdit, setSetupEdit] = useState<string | null>(null)
  const [setupDraft, setSetupDraft] = useState('')
  const [overviewOpen, setOverviewOpen] = useState(false)
  const [historyCounts, setHistoryCounts] = useState<Record<string, number>>({})
  const [, refreshHistory] = useState(0)
  useEffect(() => {
    const refresh = () => refreshHistory(value => value + 1)
    const schedule = () => {
      const now = new Date()
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
      return window.setTimeout(() => { refresh(); timer = schedule() }, midnight.getTime() - now.getTime() + 50)
    }
    let timer = schedule()
    document.addEventListener('visibilitychange', refresh)
    return () => { window.clearTimeout(timer); document.removeEventListener('visibilitychange', refresh) }
  }, [])
  const headingRef = useRef<HTMLDivElement>(null)
  const [canPin, setCanPin] = useState(true)
  useEffect(() => {
    if (!active || !headingRef.current) return
    const heading = headingRef.current
    const measure = () => {
      const height = heading.getBoundingClientRect().height
      const viewportHeight = window.visualViewport?.height || window.innerHeight
      setCanPin(viewportHeight >= 500 && height < viewportHeight / 3)
      heading.closest<HTMLElement>('.exercise-card')?.style.setProperty('--exercise-scroll-offset', `${height + 20}px`)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(heading)
    window.visualViewport?.addEventListener('resize', measure)
    window.addEventListener('resize', measure)
    return () => { observer.disconnect(); window.visualViewport?.removeEventListener('resize', measure); window.removeEventListener('resize', measure) }
  }, [expanded, active])
  const focusHeading = () => requestAnimationFrame(() => headingRef.current?.focus())
  const wasActive = useRef(active)
  useEffect(() => {
    if (active && !wasActive.current) focusHeading()
    wasActive.current = active
  }, [active])
  const setupDirty = Boolean(setupEdit && setupDraft !== (session.exercises.find(item => item.name === setupEdit)?.note || ''))
  const draftNames = session.exercises.filter(item =>
    (drafts[item.name] !== undefined && JSON.stringify(drafts[item.name].map(({ weight, reps }) => ({ weight, reps }))) !== JSON.stringify((session.entries[item.name] || []).map(({ weight, reps }) => ({ weight, reps }))))
    || (cardioDrafts[item.name] !== undefined && ['duration', 'speed', 'incline'].some(key => cardioDrafts[item.name][key as 'duration' | 'speed' | 'incline'] !== (session.cardio?.[item.name] || blankCardio())[key as 'duration' | 'speed' | 'incline']))
    || (noteDrafts[item.name] !== undefined && noteDrafts[item.name] !== (session.notes?.[item.name] || ''))
    || (setupDirty && setupEdit === item.name)
  ).map(item => item.name)
  const draftSummary = JSON.stringify(draftNames)
  useEffect(() => { onDraftSummary(JSON.parse(draftSummary) as string[]) }, [draftSummary, onDraftSummary])
  const currentExercise = session.exercises.find(item => item.name === expanded)
  const pastWorkouts = useMemo(() => session.id ? workouts.filter(workout => workout.id !== session.id) : workouts, [workouts, session.id])
  const historyCount = currentExercise ? historyCounts[currentExercise.sessionItemId || currentExercise.name] || 3 : 3
  const previous = currentExercise ? recentWorkoutPerformances(pastWorkouts, currentExercise, historyCount) : []
  const allPrevious = currentExercise ? recentWorkoutPerformances(pastWorkouts, currentExercise, Infinity) : []
  const remainingHistory = new Set(allPrevious.map(item => item.ref.workoutKey)).size - new Set(previous.map(item => item.ref.workoutKey)).size
  const dirty = Object.entries(drafts).some(([name, sets]) => JSON.stringify(sets.map(({ weight, reps }) => ({ weight, reps }))) !== JSON.stringify((session.entries[name] || []).map(({ weight, reps }) => ({ weight, reps }))))
    || Object.entries(cardioDrafts).some(([name, value]) => { const original = session.cardio?.[name] || blankCardio(); return value.duration !== original.duration || value.speed !== original.speed || value.incline !== original.incline })
    || Object.entries(noteDrafts).some(([name, value]) => value !== (session.notes?.[name] || ''))
    || setupDirty
  useDraftCapture('workout-session', { sessionId: session.id, day: session.day, expanded, sets: drafts, cardio: cardioDrafts, notes: noteDrafts, setupExercise: setupEdit, setup: setupDraft }, dirty)
  useEffect(() => { onDirty(dirty); return () => onDirty(false) }, [dirty, onDirty])
  const navigate = async (offset: number) => {
    if (setupDirty && !await confirmAction('Discard unsaved setup changes?', 'Discard setup edits', 'Keep editing')) return
    const next = expanded && adjacentExercise(session, expanded, offset)
    if (next) { setExpanded(next); focusHeading() }
    setSetupEdit(null); setError('')
  }
  const commit = (next: Session) => {
    onChange(next); return true
  }
  const add = async (id: string) => {
    const exercise = library.find(item => item.id === id)
    if (!exercise) return
    if (setupDirty && !await confirmAction('Discard unsaved setup changes and add this exercise?', 'Discard and add', 'Keep editing')) return
    if (session.exercises.some(item => item.name === exercise.name)) { setError('This exercise is already in the workout.'); return }
    const previousCardio = previousFor(workouts, exercise)?.cardio
    onChange(addSessionExercise(session, exercise, startingSets(exercise, workouts), previousCardio ? { ...previousCardio, done: false } : blankCardio()))
    setExpanded(exercise.name); setPicker(null); setSetupEdit(null); setError(''); focusHeading()
  }
  const swap = async (exercise: Exercise, replacement: Exercise | undefined, cycle?: Rotation, restoreCycle = false) => {
    if (!replacement) return
    if (cycle && replacement.id === exercise.id) {
      onChange({ ...session, exercises: session.exercises.map(item => item.sessionItemId === exercise.sessionItemId ? { ...item, sessionSource: 'cycle', cycleSelectionId: cycle.id } : item) })
      return
    }
    const name = replacement.name
    if (session.exercises.some(item => item.name === name)) { setError('This exercise is already in the workout.'); return }
    const entries = session.entries[exercise.name] || []
    if ((entries.some(set => set.done) || session.cardio?.[exercise.name]?.done || draftNames.includes(exercise.name) || session.notes?.[exercise.name]) && !await confirmAction('Replacing this exercise removes its result, notes and any unsaved setup edits from today’s workout.', 'Replace exercise', 'Keep exercise')) return
    const previousCardio = previousFor(workouts, replacement)?.cardio
    setDrafts(current => { const next = { ...current }; delete next[exercise.name]; return next })
    setCardioDrafts(current => { const next = { ...current }; delete next[exercise.name]; return next })
    setNoteDrafts(current => { const next = { ...current }; delete next[exercise.name]; return next })
    onChange(replaceSessionExercise(session, restoreCycle && cycle ? { ...exercise, rotationGroupId: cycle.id, rotationMode: 'primary' } : exercise, replacement, startingSets(replacement, workouts), previousCardio ? { ...previousCardio, done: false } : blankCardio(), cycle))
    setExpanded(name); setSetupEdit(null); setError(''); focusHeading()
  }
  return <>
    <div className="session-top"><button className="back-link" onClick={onBack}><ArrowLeft size={15}/> Leave</button><strong>{session.day} · In progress</strong><InfoTip label="About changes during a workout">Leaving retains confirmed work. Setup edits update your library; results, notes and replacements belong to today. Cycle progress saves when you finish.</InfoTip><button type="button" className="outline-button" onClick={() => setPicker('add')}>Add exercise</button><WorkoutActionMenu label="End workout" iconOnly={false}><button role="menuitem" className="menu-primary" onClick={onFinish}>{sessionAccountedFor(session) ? 'Finish' : 'Finish early'}</button><button role="menuitem" className="danger-action" onClick={onCancel}>Cancel workout</button></WorkoutActionMenu></div>
    <div className="session-layout"><section>
      {session.exercises.length > 0 && <div className="session-strip"><div className="session-strip-items" aria-label="Exercises in this workout">{session.exercises.map((item, index) => { const skipped = session.skipped.includes(item.name); const completed = exerciseComplete(session, item); return <button key={item.sessionItemId || item.name} className={`session-chip ${expanded === item.name ? 'current' : ''} ${completed ? 'done' : skipped ? 'skipped' : ''}`} aria-label={`${index + 1}. ${item.name}, ${completed ? 'completed' : skipped ? 'skipped' : 'not completed'}`} aria-current={expanded === item.name ? 'step' : undefined} onClick={async () => { if (setupDirty && !await confirmAction('Discard unsaved setup changes?', 'Discard setup edits', 'Keep editing')) return; setSetupEdit(null); setExpanded(item.name); setError(''); focusHeading() }}>{completed ? '✓' : skipped ? '–' : index + 1}</button> })}</div><button className="session-list-button" aria-label="Workout overview" onClick={() => setOverviewOpen(true)}><List size={18}/></button></div>}
      {overviewOpen && <Sheet title="Workout overview" onClose={() => setOverviewOpen(false)}>{session.exercises.map((item, index) => { const skipped = session.skipped.includes(item.name); const completed = exerciseComplete(session, item); return <button className="sheet-row" key={item.sessionItemId || item.name} onClick={async () => { if (setupDirty && !await confirmAction('Discard unsaved setup changes?', 'Discard setup edits', 'Keep editing')) return; setSetupEdit(null); setExpanded(item.name); setOverviewOpen(false); focusHeading() }}><span>{index + 1}. {item.name}</span><small>{completed ? '✓ Completed' : skipped ? '– Skipped' : 'To do'}</small></button> })}</Sheet>}
      {session.exercises.length === 0 && <p>Add an exercise to start this workout.</p>}
      {error && <p role="alert" className="form-error">{error}</p>}
      <div className="exercise-list">{session.exercises.map((exercise, index) => {
        if (exercise.name !== expanded) return null
        const stored = drafts[exercise.name] || session.entries[exercise.name] || []
        const entries = stored
        const cardio = cardioDrafts[exercise.name] || session.cardio?.[exercise.name] || blankCardio()
        const cardioType = isCardio(exercise)
        const completed = exerciseComplete(session, exercise)
        const skipped = session.skipped.includes(exercise.name)
        const cycle = rotations.find(group => group.id === exercise.rotationGroupId && exercise.id && group.options.includes(exercise.id))
        const planned = session.plan?.find(item => item.slotId === exercise.sessionSlotId)
        const plannedCycle = exercise.sessionSource === 'substitution' && planned?.cycleId ? rotations.find(group => group.id === planned.cycleId && planned.exerciseId && group.options.includes(planned.exerciseId)) : undefined
        const open = expanded === exercise.name
        return <div className={`exercise-card ${open ? 'open' : ''} ${completed ? 'exercise-done' : skipped ? 'exercise-skipped' : ''}`} key={`${exercise.name}-${index}`}>
          <div ref={headingRef} tabIndex={-1} className={`exercise-header sticky-exercise${canPin ? '' : ' exercise-header-unpinned'}`}><button className="exercise-nav-arrow" aria-label="Previous exercise" disabled={session.exercises.length < 2} onClick={() => navigate(-1)}><ChevronLeft size={20}/></button><div className="exercise-name"><h1>{exercise.name}</h1><small>{exercise.equipment && `${exercise.equipment} · `}{skipped ? 'Skipped · ' : completed ? 'Log confirmed · ' : ''}Exercise {index + 1} of {session.exercises.length}</small></div><button className="exercise-nav-arrow" aria-label="Next exercise" disabled={session.exercises.length < 2} onClick={() => navigate(1)}><ChevronRight size={20}/></button>
            <WorkoutActionMenu label={`Actions for ${exercise.name}`}>
              <button role="menuitem" onClick={() => setPicker('replace')}>Replace exercise</button>
              {plannedCycle && planned?.exerciseId && <button role="menuitem" onClick={() => { void swap(exercise, library.find(item => item.id === planned.exerciseId), plannedCycle, true) }}>Restore planned cycle · {planned.name}</button>}
              {!skipped && <button role="menuitem" onClick={async () => { if (completed && !await confirmAction('Skip this exercise and remove its confirmed result and note?', 'Skip and remove result', 'Keep result')) return; if (draftNames.includes(exercise.name) && !await confirmAction('Discard unconfirmed edits and skip this exercise?', 'Discard and skip', 'Keep editing')) return; const change = toggleSessionSkip(session, exercise, entries, cardio); if (completed) { const notes = { ...change.session.notes }; delete notes[exercise.name]; change.session.notes = notes } if (commit(change.session)) { setDrafts(current => { const next = { ...current }; delete next[exercise.name]; return next }); setCardioDrafts(current => { const next = { ...current }; delete next[exercise.name]; return next }); setNoteDrafts(current => { const next = { ...current }; delete next[exercise.name]; return next }); setEditing(null); if (change.next) { setSetupEdit(null); setExpanded(change.next); setError(''); focusHeading() } } }}>Skip exercise</button>}
            </WorkoutActionMenu>
          </div>
          {open && <div className="exercise-body">{skipped ? <div className="skipped-summary"><span>– Skipped for this workout</span><button className="outline-button" onClick={() => { const change = toggleSessionSkip(session, exercise, entries, cardio); commit(change.session) }}>Undo skip</button></div> : completed && editing !== exercise.name && !completedDetails[exercise.name] ? <div className="completed-summary"><div><strong>✓ Log confirmed</strong><small>Today · In progress</small><ResultTable sets={session.entries[exercise.name] || []} cardio={cardioType ? session.cardio?.[exercise.name] : undefined}/>{session.notes?.[exercise.name] && <p>{session.notes[exercise.name]}</p>}</div><div className="completed-actions"><button className="outline-button" onClick={() => setEditing(exercise.name)}>Edit log</button><button className="text-button" onClick={() => setCompletedDetails(current => ({ ...current, [exercise.name]: true }))}>Setup &amp; history</button></div></div> : <>
            {completed && editing !== exercise.name ? <div className="result-locked"><strong>✓ Log confirmed</strong><ResultTable sets={session.entries[exercise.name] || []} cardio={cardioType ? cardio : undefined}/>{session.notes?.[exercise.name] && <p>{session.notes[exercise.name]}</p>}<button className="outline-button" onClick={() => setEditing(exercise.name)}>Edit log</button><button className="text-button" onClick={() => setCompletedDetails(current => ({ ...current, [exercise.name]: false }))}>Hide details</button></div> : <>
            <ResultEditor key={exercise.sessionItemId || exercise.name} sets={entries} cardio={cardioType ? cardio : undefined} note={noteDrafts[exercise.name] ?? session.notes?.[exercise.name] ?? ''}
              onSets={sets => setDrafts(current => ({ ...current, [exercise.name]: sets }))}
              onCardio={value => setCardioDrafts(current => ({ ...current, [exercise.name]: value }))}
              onNote={note => setNoteDrafts(current => ({ ...current, [exercise.name]: note }))}
              onConfirm={() => {
                const notes = { ...session.notes, [exercise.name]: noteDrafts[exercise.name] ?? session.notes?.[exercise.name] ?? '' }
                if (cardioType) commit({ ...session, skipped: session.skipped.filter(item => item !== exercise.name), notes, cardio: { ...session.cardio, [exercise.name]: { ...cardio, done: true } } })
                else commit({ ...session, skipped: session.skipped.filter(item => item !== exercise.name), notes, entries: { ...session.entries, [exercise.name]: entries.map(set => ({ ...set, done: true })) } })
                setDrafts(current => { const next = { ...current }; delete next[exercise.name]; return next })
                setCardioDrafts(current => { const next = { ...current }; delete next[exercise.name]; return next })
                setNoteDrafts(current => { const next = { ...current }; delete next[exercise.name]; return next }); setEditing(null); setError(''); focusHeading()
              }}
               onCancel={editing === exercise.name ? async () => { if (draftNames.includes(exercise.name) && !await confirmAction('Discard the unconfirmed changes to this log?', 'Discard log edits', 'Keep editing')) return; setDrafts(current => { const next = { ...current }; delete next[exercise.name]; return next }); setCardioDrafts(current => { const next = { ...current }; delete next[exercise.name]; return next }); setNoteDrafts(current => { const next = { ...current }; delete next[exercise.name]; return next }); setEditing(null); focusHeading() } : undefined}/></>}

              <div className="setup-note setup-panel"><div className="setup-heading"><strong>Library setup</strong>{setupEdit !== exercise.name && <button className="text-button" onClick={() => { setSetupDraft(exercise.note || ''); setSetupEdit(exercise.name) }}>Edit setup</button>}<button className="text-button" onClick={() => onLibrary(exercise)}>Exercise details</button></div>{setupEdit === exercise.name ? <><p>Saving updates this exact exercise in your library, including future workouts.</p><label className="session-note">Machine setup<textarea rows={5} value={setupDraft} onChange={event => setSetupDraft(event.target.value)} placeholder={'- Seat height\n- Grip and precautions'}/></label><div className="setup-actions"><button className="outline-button" onClick={() => { onSetup(exercise, setupDraft); setSetupEdit(null); focusHeading() }}>Save setup to library</button><button className="text-button" onClick={async () => { if (setupDirty && !await confirmAction('Discard unsaved setup changes?', 'Discard setup edits', 'Keep editing')) return; setSetupEdit(null); focusHeading() }}><X size={15} aria-hidden="true"/> Cancel</button></div></> : exercise.note ? <SetupText text={exercise.note}/> : <p className="setup-text">No setup notes yet.</p>}</div>
              <div className="previous"><strong>Recent workouts</strong><div className="recent-workouts-scroll" tabIndex={0} aria-label="Recent workouts">{previous.length ? previous.map(({ date, exercise: result, identity, ref }, index) => {
                const repeated = previous.filter(item => item.ref.workoutKey === ref.workoutKey).length > 1
                const content = <><time>{formatWorkoutDate(date)}</time><span><strong>{formatResult(result.sets, result.cardio) || 'Not completed'}</strong>{identity === 'legacy-name' && <small>Older name match · exact variant unknown</small>}{repeated && <small>Occurrence {previous.slice(0, index + 1).filter(item => item.ref.workoutKey === ref.workoutKey).length}</small>}</span><span aria-hidden="true">›</span></>
                return onOpenHistory ? <button type="button" className="recent-result" key={occurrenceKey(ref)} data-history-focus={occurrenceKey(ref)} aria-label={`View workout for ${result.name}, ${formatWorkoutDate(date)}${repeated ? `, occurrence ${previous.slice(0, index + 1).filter(item => item.ref.workoutKey === ref.workoutKey).length}` : ''}`} onClick={() => onOpenHistory(ref)}>{content}</button> : <div className="recent-result" key={occurrenceKey(ref)}>{content}</div>
              }) : <p>No previous record</p>}</div><div className="recent-workouts-footer" aria-live="polite">{remainingHistory > 0 ? <button type="button" className="text-button" onClick={() => setHistoryCounts(counts => ({ ...counts, [exercise.sessionItemId || exercise.name]: historyCount + 3 }))}>Load more · {remainingHistory} workouts remaining</button> : previous.length > 0 && <small>All recent workouts shown</small>}</div></div>

            {cycle && <div className="cycle-choice"><div className="cycle-choice-heading"><strong>Exercise cycle</strong><InfoTip label="About cycle selection">Choose a variant to count it toward this cycle when you finish. A suggested variant counts only after selection.</InfoTip></div><label>{cycle.name}<ChoiceSelect label={`Exercise cycle · ${cycle.name}`} value={exercise.id} onChange={value => swap(exercise, library.find(item => item.id === value), cycle)}>{cycle.options.map(id => { const variant = library.find(item => item.id === id); return <option key={id} value={id} disabled={!variant || (id !== exercise.id && session.exercises.some(item => item.name === variant.name))}>{variant?.name || 'Unavailable variant'}</option> })}</ChoiceSelect></label>{exercise.cycleSelectionId === cycle.id ? <p className="cycle-selection-status">Selected for this cycle</p> : <button type="button" className="outline-button" onClick={() => void swap(exercise, exercise, cycle)}>Select suggested variant</button>}</div>}
            {exercise.instructions && <p className="exercise-instructions">{exercise.instructions}</p>}
            {exercise.video && <a className="exercise-video" href={exercise.video} target="_blank" rel="noreferrer">Watch reference video ↗</a>}

          </>}</div>}
        </div>
      })}</div>
      {picker === 'replace' && currentExercise && <ExercisePicker exercises={library.filter(item => item.name !== currentExercise.name)} onClose={() => setPicker(null)} onChoose={async id => { await swap(currentExercise, library.find(item => item.id === id)); setPicker(null) }}/>}
      {!library.length && <button className="text-button" onClick={() => onLibrary({ name: '', equipment: '', sets: '' })}>Create an exercise</button>}
      {picker === 'add' && <ExercisePicker exercises={library.filter(item => !session.exercises.some(existing => existing.name === item.name))} onClose={() => setPicker(null)} onChoose={add}/>}
    </section></div>
  </>
}
