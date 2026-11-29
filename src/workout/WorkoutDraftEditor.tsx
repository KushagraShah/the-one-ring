import { useEffect, useId, useRef, useState } from 'react'
import { useScopedConfirm } from '../AppDialog'
import { useDraftCapture } from '../app/DraftCapture'
import type { Exercise } from './ExerciseLibrary'
import { ExercisePicker } from './ExercisePicker'
import { isCardio, type Workout } from './WorkoutSession'
import { legacyResultEligible } from './resultRules'
import { parseWorkoutDate } from './workoutDates'
import { ResultEditor } from './ResultEditor'
import { ResultTable } from './ResultTable'
import { Sheet } from './Sheet'
import { resultCorrectionDirty } from './WorkoutReview'
import { InfoTip } from '../InfoTip'
import { applyWorkoutCorrection, correctionDate, correctExerciseIdentity, createWorkoutCorrection, stageCorrectionResult, workoutCorrectionDirty, workoutCorrectionIssues, type CorrectionResult } from './workoutCorrections'

type Props = {
  workout: Workout
  library: Exercise[]
  onSave: (next: Workout, baseline: Workout) => boolean | void
  onCancel: () => void
  onDirty: (dirty: boolean) => void
  saveBlockedReason?: string
  unavailable?: boolean
  revision?: string | number
}

/** Uses the same result fields and row-baseline handling as active logging. */
function DraftResultEditor({ result, onApply, onClose, onDirty }: { result: CorrectionResult; onApply: (result: CorrectionResult) => void; onClose: () => void; onDirty: (dirty: boolean) => void }) {
  const confirm = useScopedConfirm()
  const initial = useRef({ ...result.exercise, sets: result.rows.map(row => row.value) }).current
  const [resultDraft, setResultDraft] = useState(result)
  const sets = resultDraft.rows.map(row => row.value)
  const cardio = resultDraft.exercise.cardio
  const note = resultDraft.exercise.note || ''
  const dirty = resultCorrectionDirty(initial, sets, cardio, note)
  const listener = useRef(onDirty)
  listener.current = onDirty
  useEffect(() => { listener.current(dirty); return () => listener.current(false) }, [dirty])
  useDraftCapture('workout-correction-result', { result, sets, cardio, note }, dirty)
  const close = async () => { if (dirty && !await confirm('Discard these unsaved result edits? Other workout draft changes will be kept.', 'Discard result edits', 'Keep editing')) return; onClose() }
  return <Sheet title={`Edit ${initial.name} in workout draft`} onClose={close}><p>Changes stay in this workout draft until you save the whole workout.</p><ResultEditor sets={sets} cardio={initial.cardio?.done ? cardio : undefined} note={note} baseline={{ sets: result.rows.map(row => row.original), cardio: initial.cardio?.done ? initial.cardio : undefined }} onSets={next => setResultDraft(current => stageCorrectionResult(current, next, current.exercise.cardio, current.exercise.note || ''))} onCardio={next => setResultDraft(current => ({ ...current, exercise: { ...current.exercise, cardio: { ...next, done: Boolean(initial.cardio?.done) } } }))} onNote={next => setResultDraft(current => ({ ...current, exercise: { ...current.exercise, note: next === (initial.note || '') ? initial.note : next } }))} onConfirm={() => onApply(resultDraft)} onCancel={close} confirmLabel="Keep in workout draft"/></Sheet>
}

export function WorkoutDraftEditor({ workout, library, onSave, onCancel, onDirty, saveBlockedReason, unavailable, revision }: Props) {
  const confirm = useScopedConfirm()
  const baseline = useRef(workout).current
  const baselineRevision = useRef(revision).current
  const [draft, setDraft] = useState(() => createWorkoutCorrection(baseline))
  const [picker, setPicker] = useState<number | null>(null)
  const [editingResult, setEditingResult] = useState<number | null>(null)
  const [resultDirty, setResultDirty] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [saveError, setSaveError] = useState('')
  const opener = useRef<HTMLButtonElement | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const id = useId()
  const stale = unavailable || JSON.stringify(workout) !== JSON.stringify(baseline) || revision !== baselineRevision
  const dirty = workoutCorrectionDirty(baseline, draft) || resultDirty
  const listener = useRef(onDirty)
  listener.current = onDirty
  useDraftCapture('workout-correction', { baseline, ...draft }, dirty)
  useEffect(() => { listener.current(dirty); return () => listener.current(false) }, [dirty])
  useEffect(() => { heading.current?.focus({ preventScroll: true }) }, [])
  useEffect(() => { const warn = (event: BeforeUnloadEvent) => { if (dirty) event.preventDefault() }; window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn) }, [dirty])
  const update = (index: number, value: CorrectionResult) => setDraft(current => ({ ...current, results: current.results.map((row, i) => i === index ? value : row) }))
  const restoreFocus = () => requestAnimationFrame(() => opener.current?.focus({ preventScroll: true }))
  const issues = workoutCorrectionIssues(baseline, draft)
  const dateInvalid = draft.date !== correctionDate(baseline) && parseWorkoutDate(draft.date).precision !== 'day'
  const save = () => {
    setSubmitted(true); setSaveError('')
    if (stale || saveBlockedReason || editingResult !== null) return
    const next = applyWorkoutCorrection(baseline, draft)
    if (!next) { requestAnimationFrame(() => document.getElementById(`${id}-errors`)?.focus()); return }
    try {
      if (onSave(next, baseline) === false) setSaveError('Changes could not be applied. Your whole workout draft is retained. Resolve the workspace saving state before retrying.')
    } catch {
      setSaveError('Changes could not be applied. Your whole workout draft is retained. Check the workspace saving state before retrying.')
    }
  }
  const cancel = async () => { if (dirty && !await confirm('Discard all unsaved workout corrections?', 'Discard changes', 'Keep editing')) return; onCancel() }
  const closePicker = () => { setPicker(null); restoreFocus() }
  const errors = submitted ? [...(dateInvalid ? ['Enter a valid workout date.'] : []), ...issues.flatMap((row, index) => row.map(issue => `${draft.results[index].exercise.name}: ${issue.message}`))] : []
  return <section className="workout-correction" aria-labelledby={`${id}-heading`}>
    <h2 ref={heading} id={`${id}-heading`} tabIndex={-1}>Edit workout</h2>
    <p id={`${id}-date-help`}>Save applies the date, results and notes together. <InfoTip label="About workout corrections">The date applies to every result. Exercise identity corrections retain the original identity. Original plan, start time and cycle progress remain unchanged.</InfoTip></p>
    {stale && <p role="alert">The saved workout or workspace changed while you were editing. Your draft is retained; preserve it before cancelling and reopening the latest workout.</p>}
    {saveBlockedReason && <p role="alert">{saveBlockedReason} Your workout draft is retained.</p>}
    {saveError && <p role="alert">{saveError}</p>}
    {errors.length > 0 && <div id={`${id}-errors`} role="alert" tabIndex={-1}><p>Review these changes before saving:</p><ul>{errors.map((error, index) => <li key={index}>{error}</li>)}</ul></div>}
    <label>Workout date <input type="date" value={draft.date} aria-describedby={`${id}-date-help`} aria-invalid={submitted && dateInvalid} onChange={event => setDraft(current => ({ ...current, date: event.target.value }))}/></label>
    {parseWorkoutDate(baseline.date).precision === 'invalid' && <p>Original date: {baseline.date}. Leave the date unchanged to retain this recorded value.</p>}
    <div className="workout-correction-results" role="region" tabIndex={0} aria-label="Workout results to correct">
      {draft.results.map((result, index) => {
        const { exercise, rows } = result
        const editable = legacyResultEligible(baseline.exercises[index])
        return <section key={index} className="review-exercise" aria-labelledby={`${id}-exercise-${index}`}>
          <h3 id={`${id}-exercise-${index}`}>{index + 1}. {exercise.name}</h3>
          {!editable ? <p>{exercise.skipped ? 'Skipped' : 'Not completed'} · view only</p> : <>
            <ResultTable sets={rows.map(row => row.value)} cardio={exercise.cardio}/>
            {exercise.note && <p>{exercise.note}</p>}
            <div><button className="text-button" aria-label={`Edit result ${index + 1}, ${exercise.name}`} onClick={event => { opener.current = event.currentTarget; setEditingResult(index) }}>Edit result and note</button><button className="text-button" aria-label={`Change recorded exercise for result ${index + 1}, ${exercise.name}`} onClick={event => { opener.current = event.currentTarget; setPicker(index) }}>Change recorded exercise</button></div>
            {exercise.correctedFrom && <p>Originally recorded as {exercise.correctedFrom.name}{exercise.correctedFrom.equipment ? ` · ${exercise.correctedFrom.equipment}` : ''}</p>}
          </>}
        </section>
      })}
    </div>
    {editingResult !== null && <DraftResultEditor result={draft.results[editingResult]} onDirty={setResultDirty} onClose={() => { setEditingResult(null); restoreFocus() }} onApply={next => { update(editingResult, next); setEditingResult(null); restoreFocus() }}/>}
    {picker !== null && <ExercisePicker exercises={library.filter(item => item.id && library.filter(other => other.id === item.id).length === 1 && item.id !== draft.results[picker].exercise.exerciseId && isCardio(item) === Boolean(baseline.exercises[picker].cardio?.done))} onClose={closePicker} onChoose={async exerciseId => {
      const matches = library.filter(item => item.id === exerciseId)
      if (matches.length !== 1) return
      const current = draft.results[picker]
      const next = correctExerciseIdentity(current.exercise, matches[0], Boolean(baseline.exercises[picker].cardio?.done))
      if (!next || !await confirm(`Record this result as ${next.name}? This stages an identity correction until Save changes. The original recorded identity, plan and cycle progress will be preserved.`, 'Change in draft', 'Keep identity')) return
      update(picker, { ...current, exercise: next }); closePicker()
    }}/>}
    <div className="workout-correction-actions"><button className="primary" disabled={Boolean(stale || saveBlockedReason || editingResult !== null)} onClick={save}>Save changes</button><button className="outline-button" onClick={() => void cancel()}>Cancel</button></div>
  </section>
}
