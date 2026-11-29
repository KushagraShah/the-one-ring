import { useId, useRef, useState } from 'react'
import { ChevronDown, Minus, Plus } from 'lucide-react'
import { useScopedConfirm } from '../AppDialog'
import type { CardioEntry, SetEntry } from './WorkoutSession'
import { evaluateResult, type ResultBaseline, type ResultIssue } from './resultRules'
import { quickRepPattern, steppedWeight } from './quickEntry'

export type ResultEditorProps = {
  sets: SetEntry[]
  cardio?: CardioEntry
  note: string
  /** Additional host errors, such as a failed local commit. */
  issues?: string[]
  /** Supply only when correcting a historical result, never for a new log. */
  baseline?: ResultBaseline
  onSets: (sets: SetEntry[]) => void
  onCardio: (cardio: CardioEntry) => void
  onNote: (note: string) => void
  onConfirm: () => void
  /** Host restores its own baseline and dismisses the editor. */
  onCancel?: () => void
  confirmLabel?: string
}

/** Restore only this row's own historical baseline, never another row by position/value. */
export function restoreHistoricalSet(set: SetEntry, original?: SetEntry): SetEntry {
  return original && set.weight === original.weight && set.reps === original.reps ? original : set
}

export function restoreHistoricalCardio(cardio: CardioEntry, original?: CardioEntry): CardioEntry {
  return original && cardio.duration === original.duration && cardio.speed === original.speed && cardio.incline === original.incline ? original : cardio
}

export function ResultEditor({ sets, cardio, note, issues = [], baseline, onSets, onCardio, onNote, onConfirm, onCancel, confirmLabel = 'Save log' }: ResultEditorProps) {
  const confirm = useScopedConfirm()
  const id = useId()
  const root = useRef<HTMLDivElement>(null)
  const [submitted, setSubmitted] = useState(false)
  const [customize, setCustomize] = useState(false)
  const [sharedDraft, setSharedDraft] = useState('')
  const uniformWeight = sets.every(set => set.weight === sets[0]?.weight)
  const sharedWeight = uniformWeight ? sets[0]?.weight || '' : sharedDraft
  // These identities and original rows live only for this editor instance, never in saved data.
  const nextRowId = useRef(sets.length)
  const [rows, setRows] = useState(() => sets.map((_, index) => ({ id: index, original: baseline?.sets[index] })))
  const changeSets = (next: SetEntry[], nextRows = rows) => onSets(next.map((set, index) => restoreHistoricalSet(set, nextRows[index]?.original)))
  const validationBaseline = baseline ? { ...baseline, sets: rows.map(row => row.original) } : undefined
  const fieldIssues = submitted ? evaluateResult(sets, cardio, validationBaseline) : []
  const fieldIssue = (field: ResultIssue['field'], index?: number) => fieldIssues.find(issue => issue.field === field && issue.index === index)
  const fieldId = (field: string, index?: number) => `${id}-${field}${index === undefined ? '' : `-${index}`}`
  const issueProps = (field: ResultIssue['field'], index?: number) => fieldIssue(field, index) ? { 'aria-invalid': true as const, 'aria-describedby': `${fieldId(field, index)}-error` } : {}
  const error = (field: ResultIssue['field'], index?: number) => {
    const issue = fieldIssue(field, index)
    return issue ? <span className="result-editor-error" id={`${fieldId(field, index)}-error`}>{issue.message}</span> : null
  }
  const submit = () => {
    const found = evaluateResult(sets, cardio, validationBaseline)
    setSubmitted(true)
    if (found.length) {
      const first = found[0]
      if (first.field === 'weight' || first.field === 'reps' || first.field === 'sets') setCustomize(true)
      requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(`[data-result-field="${first.field}${first.index === undefined ? '' : `-${first.index}`}"]`)?.focus())
      return
    }
    onConfirm()
  }
  const applyWeight = async (weight: string) => {
    if (sets.some(set => set.weight !== sets[0]?.weight) && !await confirm('This replaces different set weights, including any blank values. Continue?', 'Replace weights', 'Keep weights')) return
    changeSets(sets.map(set => ({ ...set, weight, done: false })))
  }
  return <div className="result-editor" ref={root}>
    {baseline && evaluateResult(baseline.sets.filter((row): row is SetEntry => Boolean(row)), baseline.cardio).length > 0 && <p>Older values can be kept unchanged. Values that cannot be compared numerically are excluded from relevant metrics.</p>}
    {cardio ? <div className="result-editor-cardio">{([['duration', 'Duration (min)'], ['speed', 'Speed (km/h)'], ['incline', 'Incline (degrees)']] as const).map(([field, label]) => <label key={field} htmlFor={fieldId(field)}>{label}<input id={fieldId(field)} data-result-field={field} inputMode="decimal" value={cardio[field]} {...issueProps(field)} onChange={event => onCardio(restoreHistoricalCardio({ ...cardio, [field]: event.target.value, done: false }, baseline?.cardio))}/>{error(field)}</label>)}</div> : <>
      {!baseline && <><div className="result-editor-shared"><label htmlFor={`${id}-shared`}>Shared weight (kg)<input id={`${id}-shared`} inputMode="decimal" value={sharedWeight} placeholder={uniformWeight ? 'Blank weight' : 'Different weights'} onChange={event => { if (uniformWeight) void applyWeight(event.target.value); else setSharedDraft(event.target.value) }}/></label><button type="button" className="outline-button" disabled={steppedWeight(sharedWeight, -1) === null} aria-label="Decrease shared weight by 2.5 kg" onClick={() => { const next = steppedWeight(sharedWeight, -1); if (next !== null) { if (uniformWeight) void applyWeight(next); else setSharedDraft(next) } }}><Minus size={16} aria-hidden="true"/></button><button type="button" className="outline-button" disabled={steppedWeight(sharedWeight, 1) === null} aria-label="Increase shared weight by 2.5 kg" onClick={() => { const next = steppedWeight(sharedWeight, 1); if (next !== null) { if (uniformWeight) void applyWeight(next); else setSharedDraft(next) } }}><Plus size={16} aria-hidden="true"/></button>{!uniformWeight && <button type="button" className="outline-button result-apply-weight" onClick={() => void applyWeight(sharedDraft)}>Apply shared weight</button>}</div>
      <div className="result-editor-patterns" aria-label="Rep patterns"><span>Rep presets · first 3 sets</span>{[[12,10,8],[15,12,10]].map(pattern => <button type="button" className="outline-button" key={pattern.join('/')} onClick={async () => { if (sets.some((set, index) => index < pattern.length && set.reps !== '' && set.reps !== String(pattern[index])) && !await confirm('Replace the entered reps in the first three sets? Extra sets and weights are kept.', 'Replace reps', 'Keep reps')) return; const next = quickRepPattern(sets, pattern); const nextRows = [...rows, ...next.slice(rows.length).map(() => ({ id: nextRowId.current++, original: undefined }))]; setRows(nextRows); changeSets(next, nextRows) }}>{pattern.join(' / ')}</button>)}</div></>}
      {!customize && <div className="result-set-summary" aria-label="Set summary"><strong>{sets.length} {sets.length === 1 ? 'set' : 'sets'}</strong>{sets.length > 0 && <ol>{sets.map((set, index) => <li key={rows[index]?.id ?? index}><span>Set {index + 1}</span> {set.weight === '' ? 'Blank weight' : `${set.weight} kg`} · {set.reps === '' ? 'Blank reps' : `${set.reps} reps`}</li>)}</ol>}</div>}
      <button type="button" className="text-button result-customize-toggle" aria-expanded={customize} aria-controls={`${id}-custom-sets`} onClick={event => { const opening = !customize; setCustomize(opening); if (opening) requestAnimationFrame(() => root.current?.querySelector<HTMLElement>('.result-custom-sets input, [data-result-field="sets"]')?.focus()); else event.currentTarget.focus({ preventScroll: true }) }}>Customize sets<ChevronDown size={16} aria-hidden="true"/></button>
      <div id={`${id}-custom-sets`} className="result-custom-sets" hidden={!customize}>{customize && <>
      <div className="result-editor-columns" aria-hidden="true"><span>Set</span><span>Weight (kg)</span><span>Reps</span><span></span></div>
      {sets.map((set, index) => <div className="result-editor-set" role="group" aria-label={`Set ${index + 1}`} key={rows[index]?.id ?? index}>
        <span aria-hidden="true" className="result-set-number">{index + 1}</span>
        <label htmlFor={fieldId('weight', index)}><span className="result-field-label">Weight (kg)</span><input id={fieldId('weight', index)} data-result-field={`weight-${index}`} inputMode="decimal" value={set.weight} {...issueProps('weight', index)} onChange={event => changeSets(sets.map((item, i) => i === index ? { ...item, weight: event.target.value, done: false } : item))}/>{error('weight', index)}</label>
        <label htmlFor={fieldId('reps', index)}><span className="result-field-label">Reps</span><input id={fieldId('reps', index)} data-result-field={`reps-${index}`} inputMode="numeric" value={set.reps} {...issueProps('reps', index)} onChange={event => changeSets(sets.map((item, i) => i === index ? { ...item, reps: event.target.value, done: false } : item))}/>{error('reps', index)}</label>
        <button type="button" className="text-button" aria-label={`Remove set ${index + 1}`} disabled={sets.length <= 1} onClick={async () => { if ((set.weight !== '' || set.reps !== '') && !await confirm(`Remove set ${index + 1} and its entered values?`, 'Remove set', 'Keep set')) return; const nextRows = rows.filter((_, i) => i !== index); setRows(nextRows); changeSets(sets.filter((_, i) => i !== index), nextRows) }}>×</button>
      </div>)}
      <button type="button" className="outline-button" data-result-field="sets" onClick={() => { const nextRows = [...rows, { id: nextRowId.current++, original: undefined }]; setRows(nextRows); changeSets([...sets, { weight: '', reps: '', done: false }], nextRows) }}>Add set</button>{error('sets')}</>}</div>
    </>}
    <label className="session-note" htmlFor={fieldId('note')}>Note (optional)<textarea id={fieldId('note')} rows={2} value={note} onChange={event => onNote(event.target.value)}/></label>
    {(fieldIssues.length > 0 || issues.length > 0) && <div role="alert" className="result-editor-summary">{fieldIssues.length > 0 && <p>Check the highlighted fields before saving.</p>}{!cardio && !customize && fieldIssues.map((issue, index) => <p key={`field-${index}`}>{issue.message}</p>)}{issues.map((issue, index) => <p key={`${issue}-${index}`}>{issue}</p>)}</div>}
    <div className="result-editor-actions"><button type="button" className="primary confirm-result" onClick={submit}>{confirmLabel}</button>{onCancel && <button type="button" className="text-button" onClick={onCancel}>Cancel edit</button>}</div>
  </div>
}
