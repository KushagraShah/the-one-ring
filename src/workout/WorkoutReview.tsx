import { useScopedConfirm } from '../AppDialog'
import { useEffect, useRef, useState } from 'react'
import type { Workout, WorkoutExercise } from './WorkoutSession'
import { isCardio } from './WorkoutSession'
import { ResultTable } from './ResultTable'
import type { Exercise } from './ExerciseLibrary'
import { ExercisePicker } from './ExercisePicker'
import { Sheet } from './Sheet'
import { useDraftCapture } from '../app/DraftCapture'
import { ResultEditor } from './ResultEditor'
import type { CardioEntry, SetEntry } from './WorkoutSession'

/** Dirty state tracks authored fields, not the editor's transient confirmation flags. */
export function resultCorrectionDirty(exercise: WorkoutExercise, sets: SetEntry[], cardio: CardioEntry | undefined, note: string): boolean {
  return sets.length !== exercise.sets.length || sets.some((set, index) => set.weight !== exercise.sets[index].weight || set.reps !== exercise.sets[index].reps)
    || note !== (exercise.note || '') || cardio?.duration !== exercise.cardio?.duration || cardio?.speed !== exercise.cardio?.speed || cardio?.incline !== exercise.cardio?.incline
}

export function correctedResult(exercise: WorkoutExercise, sets: SetEntry[], cardio: CardioEntry | undefined, note: string): WorkoutExercise {
  if (!resultCorrectionDirty(exercise, sets, cardio, note)) return exercise
  return { ...exercise, sets: sets.map(set => exercise.sets.includes(set) ? set : { ...set, done: true }), cardio: exercise.cardio?.done && cardio ? { ...cardio, done: true } : exercise.cardio, note }
}

/** Display stored evidence without silently repairing imported contradictions. */
export function RecordedEvidence({ exercise }: { exercise: WorkoutExercise }) {
  return <>
    {exercise.sets.length > 0 && <><ResultTable sets={exercise.sets}/><small>{exercise.sets.filter(set => set.done).length} of {exercise.sets.length} sets marked done in the saved record</small></>}
    {exercise.cardio && <p>Duration: {exercise.cardio.duration || '—'} min · Speed: {exercise.cardio.speed || '—'} km/h · Incline: {exercise.cardio.incline || '—'}° · {exercise.cardio.done ? 'Marked done' : 'Not marked done'}</p>}
    {exercise.note && <p>Note: {exercise.note}</p>}
    <small>{exercise.source ? `Source: ${exercise.source}` : 'Source not recorded'}</small>
    {exercise.equipmentSnapshot && <small>Recorded equipment: {exercise.equipmentSnapshot}</small>}
    <small>{exercise.exerciseId ? 'Exact recorded variant' : 'Older name-only record; exact variant unknown'}</small>
  </>
}

export function WorkoutReview({ exercise, library, workouts, onSave, onOpenExercise, onDirty, highlighted = false, readOnly = false }: { exercise: WorkoutExercise; library: Exercise[]; workouts: Workout[]; onSave: (next: WorkoutExercise) => void; onOpenExercise?: (exerciseId: string) => void; onDirty?: (dirty: boolean) => void; highlighted?: boolean; readOnly?: boolean }) {
  const confirmAction = useScopedConfirm()
  const root = useRef<HTMLDivElement>(null)
  const editButton = useRef<HTMLButtonElement>(null)
  const [editing, setEditing] = useState(false)
  const [sets, setSets] = useState(exercise.sets)
  const [note, setNote] = useState(exercise.note || '')
  const [cardio, setCardio] = useState(exercise.cardio)
  const [correcting, setCorrecting] = useState(false)
  const dirty = editing && resultCorrectionDirty(exercise, sets, cardio, note)
  const dirtyListener = useRef(onDirty)
  dirtyListener.current = onDirty
  useEffect(() => { dirtyListener.current?.(dirty); return () => dirtyListener.current?.(false) }, [dirty])
  useDraftCapture('workout-result-correction', { workout: workouts.find(item => item.exercises.includes(exercise)), exercise, sets, note, cardio }, dirty)
  useEffect(() => { const warn = (event: BeforeUnloadEvent) => { if (dirty) event.preventDefault() }; window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn) }, [dirty])
  useEffect(() => { if (!highlighted) return; const frame = requestAnimationFrame(() => { root.current?.focus({ preventScroll: true }); root.current?.scrollIntoView({ block: 'center' }) }); return () => cancelAnimationFrame(frame) }, [highlighted])
  const focusResult = () => requestAnimationFrame(() => (editButton.current || root.current)?.focus({ preventScroll: true }))
  const close = async () => { if (dirty && !await confirmAction('Discard unsaved result changes?', 'Discard changes', 'Keep editing')) return; setSets(exercise.sets); setCardio(exercise.cardio); setNote(exercise.note || ''); setEditing(false); focusResult() }
  const completed = !exercise.skipped && (exercise.sets.length > 0 || Boolean(exercise.cardio?.done))
  const status = exercise.skipped ? 'Skipped' : completed ? 'Recorded result' : 'Not completed'
  return <div ref={root} tabIndex={-1} aria-label={`${exercise.name}: ${status}${highlighted ? ', selected result' : ''}`} className={`review-exercise ${highlighted ? 'is-highlighted' : ''}`}>
    <div className="review-heading"><strong>{exercise.name}</strong>{completed && !readOnly && <button ref={editButton} className="text-button" onClick={() => { setSets(exercise.sets); setCardio(exercise.cardio); setNote(exercise.note || ''); setEditing(true) }}>Edit</button>}</div>
    <span>{status}{highlighted ? ' · Selected result' : ''}</span>
    {exercise.skipped && (exercise.sets.length > 0 || exercise.cardio) && <small>Retained recorded values (excluded from training summaries)</small>}
    <RecordedEvidence exercise={exercise}/>
    {exercise.exerciseId && onOpenExercise && <a href={`#library-${exercise.exerciseId}`} data-history-focus={`library-${exercise.exerciseId}`} onClick={event => { event.preventDefault(); onOpenExercise(exercise.exerciseId!) }}>Library: {library.find(item => item.id === exercise.exerciseId)?.name || exercise.name}</a>}
    {exercise.correctedFrom && <small>Originally recorded as: {exercise.correctedFrom.name}{exercise.correctedFrom.equipment ? ` · ${exercise.correctedFrom.equipment}` : ''}{exercise.correctedFrom.exerciseId ? ' (exact variant)' : ' (exact variant unknown)'}</small>}
    {exercise.plannedName && <small>Originally planned: {exercise.plannedName}{exercise.plannedId ? ' (exact variant)' : ' (exact variant not recorded)'}</small>}
    {completed && !readOnly && <button className="text-button review-correct" onClick={() => setCorrecting(true)}>Change recorded exercise</button>}
    {correcting && <ExercisePicker exercises={library.filter(item => item.id !== exercise.exerciseId && isCardio(item) === Boolean(exercise.cardio?.done))} onClose={() => { setCorrecting(false); focusResult() }} onChoose={async id => {
      const target = library.find(item => item.id === id)
      if (!target || !await confirmAction(`Move this result to ${target.name}? The original plan and cycle progress stay unchanged.`, 'Move result', 'Keep identity')) return
      onSave({ ...exercise, name: target.name, exerciseId: target.id, equipmentSnapshot: target.equipment, correctedFrom: exercise.correctedFrom || { name: exercise.name, exerciseId: exercise.exerciseId, equipment: exercise.equipmentSnapshot } })
      setCorrecting(false); focusResult()
    }}/>}
    {editing && <Sheet title={`Edit ${exercise.name}`} onClose={close}><ResultEditor sets={sets} cardio={exercise.cardio?.done ? cardio : undefined} note={note} baseline={{ sets: exercise.sets, cardio: exercise.cardio?.done ? exercise.cardio : undefined }} onSets={setSets} onCardio={setCardio} onNote={setNote} onConfirm={() => { onSave(correctedResult(exercise, sets, cardio, note)); setEditing(false); focusResult() }} onCancel={close} confirmLabel="Save changes"/></Sheet>}
  </div>
}
