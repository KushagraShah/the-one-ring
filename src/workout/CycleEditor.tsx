import { useEffect, useRef, useState } from 'react'
import { ChoiceSelect } from '../ChoiceSelect'
import type { Exercise } from './ExerciseLibrary'
import type { RoutineDay } from './RoutineBuilder'
import { plannedRotation, rotationDays, type Rotation } from './rotations'
import { calculateCycleImpact, type CycleEditorDraft } from './cycleEditorImpact'
import { useDraftCapture } from '../app/DraftCapture'

export type CycleEditorProps<D extends RoutineDay> = {
  days: D[]
  rotations: Rotation[]
  library: Exercise[]
  /** Existing cycle, or undefined when creating one. Mount a fresh editor per opening. */
  original?: Rotation
  /** Initial members and days for a new cycle. */
  initial?: CycleEditorDraft
  onApply: (result: { days: D[]; rotations: Rotation[] }) => void
  onCancel: () => void
  onDirty?: (dirty: boolean) => void
}

/** Linked-day order includes the primary/complement anchors; member order is authored too. */
export function cycleDraftEqual(draft: CycleEditorDraft, baseline: CycleEditorDraft): boolean {
  return draft.name === baseline.name && draft.options.length === baseline.options.length && draft.options.every((id, index) => id === baseline.options[index])
    && draft.days.length === baseline.days.length && draft.days.every((day, index) => day === baseline.days[index])
}

/** An isolated draft editor. The host owns navigation, discard confirmation and saving. */
export function CycleEditor<D extends RoutineDay>({ days, rotations, library, original, initial, onApply, onCancel, onDirty }: CycleEditorProps<D>) {
  const [baseline] = useState<CycleEditorDraft>(() => original
    ? { name: original.name, options: [...original.options], days: [...rotationDays(original)] }
    : initial ? { name: initial.name, options: [...initial.options], days: [...initial.days] } : { name: '', options: ['', ''], days: [] })
  const [draft, setDraft] = useState(baseline)
  const dirty = !cycleDraftEqual(draft, baseline)
  const dirtyListener = useRef(onDirty)
  dirtyListener.current = onDirty
  useEffect(() => { dirtyListener.current?.(dirty); return () => dirtyListener.current?.(false) }, [dirty])
  const [cycleId] = useState(() => original?.id || crypto.randomUUID())
  const [memberKeys, setMemberKeys] = useState(() => draft.options.map(() => crypto.randomUUID()))
  const [announcement, setAnnouncement] = useState('')
  const [newSlotIds] = useState(() => Object.fromEntries(days.map(day => [day.name, crypto.randomUUID()])))
  useDraftCapture('workout-cycle-editor', { draft, cycleId, newSlotIds, original, days, rotations }, dirty)
  const impact = calculateCycleImpact({ days, rotations, library, original, cycleId, newSlotIds, draft })
  const label = (id: string) => {
    const exercise = library.find(item => item.id === id)
    return exercise ? `${exercise.name}${exercise.equipment ? ` · ${exercise.equipment}` : ''}${exercise.archived ? ' (archived)' : ''}` : `Unavailable variant (${id || 'not selected'})`
  }
  const updateOption = (index: number, value: string) => setDraft(current => ({ ...current, options: current.options.map((item, i) => i === index ? value : item) }))
  const move = (index: number, direction: -1 | 1) => {
    const key = memberKeys[index]
    setDraft(current => {
      const options = [...current.options]
      ;[options[index], options[index + direction]] = [options[index + direction], options[index]]
      return { ...current, options }
    })
    setMemberKeys(current => {
      const keys = [...current]
      ;[keys[index], keys[index + direction]] = [keys[index + direction], keys[index]]
      return keys
    })
    setAnnouncement(`${label(draft.options[index])} moved to position ${index + direction + 1} of ${draft.options.length}.`)
    requestAnimationFrame(() => {
      const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-cycle-member]')).filter(button => button.dataset.cycleMember === key)
      ;(buttons.find(button => Number(button.dataset.direction) === direction && !button.disabled) || buttons.find(button => !button.disabled))?.focus()
    })
  }
  return <div className="cycle-edit">
    <p>Changes apply to this routine draft only. Save the routine separately.</p>
    <label className="cycle-edit-name">Cycle name<input value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })}/></label>
    <section aria-labelledby="cycle-members-heading">
      <h2 id="cycle-members-heading">Ordered variants</h2>
      <p>Reordering changes the order of remaining variants. Reviewing without reordering keeps current progress.</p>
      <p className="cycle-edit-sr-only" role="status" aria-live="polite">{announcement}</p>
      <ol className="cycle-edit-members">{draft.options.map((id, index) => <li key={memberKeys[index]}>
        <span>Position {index + 1} of {draft.options.length}</span>
        <ChoiceSelect label={`Variant ${index + 1}`} value={id} onChange={value => updateOption(index, value)}>
          <option value="">Choose variant</option>
          {id && !library.some(item => item.id === id) && <option value={id}>{label(id)}</option>}
          {library.filter(item => item.id).map(item => <option key={item.id} value={item.id}>{label(item.id!)}</option>)}
        </ChoiceSelect>
        <div className="cycle-edit-actions">
          <button type="button" className="outline-button" data-cycle-member={memberKeys[index]} data-direction={-1} disabled={index === 0} aria-label={`Move ${label(id)} up`} onClick={() => move(index, -1)}>Move up</button>
          <button type="button" className="outline-button" data-cycle-member={memberKeys[index]} data-direction={1} disabled={index === draft.options.length - 1} aria-label={`Move ${label(id)} down`} onClick={() => move(index, 1)}>Move down</button>
          <button type="button" className="text-button" aria-label={`Remove ${label(id)}`} onClick={() => { setMemberKeys(memberKeys.filter((_, i) => i !== index)); setDraft({ ...draft, options: draft.options.filter((_, i) => i !== index) }) }}>Remove</button>
        </div>
      </li>)}</ol>
      <button type="button" className="outline-button" onClick={() => { setMemberKeys([...memberKeys, crypto.randomUUID()]); setDraft({ ...draft, options: [...draft.options, ''] }) }}>Add variant</button>
    </section>
    <fieldset className="cycle-edit-days"><legend>Linked days</legend>
      {days.map(day => <label key={day.id || day.name}><input type="checkbox" checked={draft.days.includes(day.name)} onChange={event => setDraft({ ...draft, days: event.target.checked ? [...draft.days, day.name] : draft.days.filter(name => name !== day.name) })}/><span>{day.name || 'Unnamed day'}</span></label>)}
      {draft.days.filter(name => !days.some(day => day.name === name)).map(name => <p key={name}>Unavailable day: {name}</p>)}
    </fieldset>
    <section aria-labelledby="cycle-impact-heading"><h2 id="cycle-impact-heading">Routine draft preview</h2>
      <p>Next variant: {impact.remaining[0] ? label(impact.remaining[0]) : 'None selected'}</p>
      <p>Remaining in this pass: {impact.remaining.length ? impact.remaining.map(label).join(' → ') : 'None'}</p>
      {impact.resetProgress && <p>All remaining variants were removed. A new pass will start with all selected variants.</p>}
      <div className="cycle-impact-list" tabIndex={0} aria-label="Impact by routine day"><table><thead><tr><th scope="col">Day</th><th scope="col">Action</th><th scope="col">Next variant</th></tr></thead><tbody>{impact.effects.map(effect => {
        const linked = draft.days.includes(effect.day)
        const wasLinked = Boolean(original && rotationDays(original).includes(effect.day))
        const nextDay = impact.result?.days.find(day => day.name === effect.day)
        const oldDay = days.find(day => day.name === effect.day)
        const unchanged = effect.kind === 'unchanged' || (effect.kind === 'reuse' && wasLinked && nextDay === oldDay && original && impact.remaining[0] === plannedRotation(original))
        return <tr key={effect.day} className={unchanged ? 'cycle-impact-unchanged' : 'cycle-impact-changed'}><th scope="row">{effect.day || 'Unnamed day'}</th><td><strong>{unchanged ? 'Unchanged' : effect.kind === 'conflict' ? 'Needs attention' : effect.kind === 'add' ? 'Add cycle' : effect.kind === 'remove' ? 'Remove cycle' : wasLinked ? 'Update cycle' : 'Link existing slot'}</strong><small>{effect.detail}</small></td><td>{linked && impact.remaining[0] ? label(impact.remaining[0]) : '—'}</td></tr>
      })}</tbody></table></div>
      {impact.errors.length > 0 && <div role="status"><p>Resolve before applying:</p><ul>{impact.errors.map((error, index) => <li key={index}>{error}</li>)}</ul></div>}
    </section>
    <div className="cycle-edit-actions"><button type="button" className="primary" disabled={!impact.result} onClick={() => {
      // A pristine existing cycle has no authored changes to apply. Keep its raw
      // legacy representation instead of materializing the preview's normalization.
      if (original && !dirty) { onCancel(); return }
      if (impact.result) onApply(impact.result)
    }}>Apply to routine draft</button><button type="button" className="outline-button" onClick={onCancel}>Cancel</button></div>
  </div>
}
