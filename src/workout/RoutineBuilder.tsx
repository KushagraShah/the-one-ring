import { DetailView } from '../DetailView'
import { ChoiceSelect } from '../ChoiceSelect'
import { useScopedConfirm } from '../AppDialog'
import { useEffect, useRef, useState } from 'react'
import { ConfirmDialog } from '../ConfirmDialog'
import type { Exercise } from './ExerciseLibrary'
import { planExercises, plannedRotation, remainingRotationOptions, resolveExerciseId, rotationDays, type Rotation } from './rotations'
import { moveItem, rebaseRoutine, replaceRoutineSlot, routineEqual } from './routineDraft'
import { CycleEditor } from './CycleEditor'
import { ExercisePicker } from './ExercisePicker'
import { InfoTip } from '../InfoTip'
import { Sheet } from './Sheet'
import { useDraftCapture } from '../app/DraftCapture'
import { WorkoutActionMenu } from './WorkoutActionMenu'

export type RoutineDay = { id?: string; name: string; subtitle: string; exercises: Exercise[] }
type DraftDay = RoutineDay & { originalName: string | null }
type Props = {
  days: RoutineDay[]; library: Exercise[]; rotations: Rotation[]
  routines: { id: string; name: string }[]; activeRoutine: string; hasSession: boolean
  persistenceLabel: string
  onDirty: (dirty: boolean) => void
  onSave: (days: RoutineDay[], rotations: Rotation[], names: Record<string, string | null>, baseline: string) => boolean
  active?: boolean; onResetCycle: () => void; onLibrary: () => void; onCreateExercise?: () => void; onResume: () => void; onCancelSession: () => void; onNew: (name: string) => void; onSwitch: (id: string) => void
}

export function RoutineBuilder({ days, library, rotations, routines, activeRoutine, hasSession, persistenceLabel, onDirty, onSave, onCreateExercise, active = true, onResetCycle, onResume, onCancelSession, onNew, onSwitch }: Props) {
  const confirmAction = useScopedConfirm()
  const [baseline, setBaseline] = useState(() => JSON.stringify({ days, rotations }))
  const [draft, setDraft] = useState<DraftDay[]>(() => days.map(day => ({ ...day, originalName: day.name })))
  const [groups, setGroups] = useState(rotations)
  const previousLibrary = useRef(library)
  const [conflict, setConflict] = useState(false)
  const [openDay, setOpenDay] = useState<number | null>(0)
  const [selected, setSelected] = useState('')
  const [addDayIndex, setAddDayIndex] = useState<number | null>(null)
  const [cycleSlot, setCycleSlot] = useState('')
  const [cycleDirty, setCycleDirty] = useState(false)
  const [builderView, setBuilderView] = useState<'days' | 'cycles'>('days')
  const [replaceSlot, setReplaceSlot] = useState('')
  const [newName, setNewName] = useState('')
  const [error, setError] = useState('')
  const [reordering, setReordering] = useState(false)
  const [announcement, setAnnouncement] = useState('')
  const slotKeys = useRef(new WeakMap<Exercise, string>())
  const slotKey = (item: Exercise) => {
    if (item.routineSlotId) return item.routineSlotId
    let key = slotKeys.current.get(item)
    if (!key) { key = crypto.randomUUID(); slotKeys.current.set(item, key) }
    return key
  }
  const [confirm, setConfirm] = useState<{ title: string; message: string; label: string; action: () => void } | null>(null)
  const cleanDraft = draft.map(({ originalName: _original, ...day }) => day)
  const dirty = !routineEqual({ days: cleanDraft, rotations: groups }, JSON.parse(baseline))
  const unsaved = dirty || cycleDirty || Boolean(newName) || Boolean(selected)
  useDraftCapture('workout-routine', { activeRoutine, baseline, days: draft, rotations: groups, openDay, selected, addDayIndex, cycleSlot, newName, builderView }, unsaved)
  const ask = (title: string, message: string, label: string, action: () => void) => setConfirm({ title, message, label, action })
  useEffect(() => { onDirty(unsaved); return () => onDirty(false) }, [unsaved, onDirty])
  useEffect(() => {
    const current = { days, rotations }
    if (routineEqual(JSON.parse(baseline), current) && previousLibrary.current === library) return
    const result = rebaseRoutine(JSON.parse(baseline), current, draft, previousLibrary.current, library)
    if (!result) { setConflict(true); return }
    previousLibrary.current = library
    setConflict(false)
    if (result.baseline !== baseline) setBaseline(result.baseline)
    if (!routineEqual(result.draft, draft)) {
      result.draft.forEach((day, i) => day.exercises.forEach((slot, j) => { const old = draft[i]?.exercises[j]; if (old) slotKeys.current.set(slot, slotKey(old)) }))
      setDraft(result.draft)
    }
  }, [days, rotations, library])
  useEffect(() => { const warn = (event: BeforeUnloadEvent) => { if (unsaved) event.preventDefault() }; window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn) }, [unsaved])
  const closeCycle = async () => {
    if (cycleDirty && !await confirmAction('Discard unapplied cycle edits?', 'Discard cycle edits', 'Keep editing')) return
    setCycleSlot(''); setCycleDirty(false)
  }
  const updateDay = (index: number, day: DraftDay) => { setDraft(draft.map((item, i) => i === index ? day : item)) }
  const save = () => {
    if (hasSession) { setError('Finish or cancel your active workout before saving routine changes. Your draft is unchanged.'); return }
    if (draft.some(day => !day.name.trim()) || new Set(draft.map(day => day.name.trim().toLowerCase())).size !== draft.length) { setError('Each day needs a unique name.'); return }
    const names: Record<string, string | null> = Object.fromEntries(days.map(day => [day.name, draft.find(item => item.originalName === day.name)?.name || null]))
    const clean = draft.map(({ originalName: _original, ...day }) => ({ ...day, id: day.id || crypto.randomUUID(), exercises: day.exercises.map(exercise => ({ ...exercise, routineSlotId: exercise.routineSlotId || crypto.randomUUID() })) }))
    if (onSave(clean, groups, names, baseline)) { setBaseline(JSON.stringify({ days: clean, rotations: groups })); setDraft(clean.map(day => ({ ...day, originalName: day.name }))); setError('') }
  }
  const switchTo = (id: string) => {
    if (id === activeRoutine) return
    if (hasSession) { setError('Cancel or finish the active workout before switching routines.'); return }
    if (unsaved) { ask('Discard draft?', 'Your unsaved routine changes will be lost.', 'Discard and switch', () => { onDirty(false); onSwitch(id) }); return }
    onSwitch(id)
  }
  return <>
    <div className="builder-title"><div><h1>Build routine<span className="accent">.</span></h1><p>Edit a routine without changing today’s workout. <InfoTip label="About routines and exercise cycles">Routine edits are drafts until saved. Exercise cycles suggest the first remaining variant and can share progress across days. A cycle selection counts when the workout finishes; skips, ordinary replacements and extras do not.</InfoTip></p></div></div>
    {hasSession && <p>Saving is unavailable during an active workout. <button className="text-button" onClick={onResume}>Resume workout</button> <button className="text-button" onClick={onCancelSession}>Cancel workout</button></p>}
    <div className="builder-toolbar"><label>Routine<ChoiceSelect label="Routine" value={activeRoutine} onChange={value => switchTo(value)}>{routines.map(routine => <option key={routine.id} value={routine.id}>{routine.name}</option>)}</ChoiceSelect></label><DetailView className="new-routine" title="New routine" trigger="+ New routine"><div>{error && <p role="alert" className="form-error">{error}</p>}<input aria-label="New routine name" placeholder="Routine name" value={newName} onChange={event => setNewName(event.target.value)}/><button className="outline-button" disabled={!newName.trim()} onClick={() => { const name = newName.trim(); if (!name) return; if (hasSession) { setError('Finish or cancel your active workout before creating a routine.'); return } if (dirty || cycleDirty) { ask('Discard draft?', 'Your unsaved changes will be lost before creating the new routine.', 'Discard and create', () => { onDirty(false); onNew(name) }); return } onNew(name) }}>Create routine</button></div></DetailView><button className="primary" disabled={!dirty || Boolean(cycleSlot) || conflict} onClick={save}>Save changes</button><small>{cycleSlot ? 'Apply or close the cycle editor first' : dirty ? 'Unsaved changes' : persistenceLabel}</small></div>
    {error && <p role="alert" className="form-error">{error}</p>}
    {conflict && <div role="alert"><p>The saved routine or cycle progress changed while this draft was open. Your edits are retained. Compare the saved plan below with this draft, or export the draft before replacing it.</p><strong>Current saved plan</strong><ul>{days.map(day => <li key={day.id || day.name}>{day.name}: {day.exercises.map(item => item.name).join(' → ') || 'No exercises'}</li>)}</ul><strong>Current saved cycles</strong>{rotations.length ? <ul>{rotations.map(group => <li key={group.id}>{group.name}: {group.options.map(id => library.find(item => item.id === id)?.name || id).join(' → ')} · Remaining: {remainingRotationOptions(group).map(id => library.find(item => item.id === id)?.name || id).join(', ')}</li>)}</ul> : <p>No exercise cycles.</p>}<button className="outline-button" onClick={() => ask('Replace routine draft?', 'This discards your current routine and cycle edits and loads the saved routine.', 'Discard draft and load saved', () => { setDraft(days.map(day => ({ ...day, originalName: day.name }))); setGroups(rotations); setBaseline(JSON.stringify({ days, rotations })); previousLibrary.current = library; setCycleSlot(''); setConflict(false); setError('') })}>Load saved routine instead</button></div>}
    <div className="routine-cycle-management"><strong>Routine cycle</strong><button className="text-button" disabled={unsaved || hasSession} onClick={onResetCycle}>Reset routine cycle</button>{(unsaved || hasSession) && <small>Save or discard routine edits and finish the active workout before resetting.</small>}</div>
    <nav className="builder-day-tabs" aria-label="Routine builder views"><button type="button" aria-pressed={builderView === 'days'} onClick={() => setBuilderView('days')}>Routine days</button><button type="button" aria-pressed={builderView === 'cycles'} onClick={() => setBuilderView('cycles')}>Exercise cycles</button></nav>
    {builderView === 'cycles' && <section className="cycle-manager"><h2>Exercise cycles</h2><p>Changes are part of this routine draft. Progress advances through workouts.</p>{groups.length ? groups.map(group => <article className="cycle-manager-row" key={group.id}><div><h3>{group.name}</h3><p>Days: {rotationDays(group).join(', ') || 'None'}</p><p>Variants: {group.options.map(id => library.find(item => item.id === id)?.name || 'Unavailable variant').join(' → ')}</p><p>Next: {library.find(item => item.id === plannedRotation(group))?.name || 'Unavailable variant'}</p></div><WorkoutActionMenu label={`Actions for ${group.name}`}><button role="menuitem" onClick={() => { setCycleSlot(`manager:${group.id}`); setCycleDirty(false) }}>Edit cycle</button></WorkoutActionMenu></article>) : <p>No exercise cycles in this routine.</p>}<button type="button" className="outline-button" onClick={() => { setCycleSlot('manager:new'); setCycleDirty(false) }}>Create exercise cycle</button></section>}
    {active && cycleSlot.startsWith('manager:') && <Sheet title={cycleSlot === 'manager:new' ? 'Create exercise cycle' : 'Edit exercise cycle'} onClose={closeCycle}><CycleEditor days={draft} rotations={groups} library={library} original={cycleSlot === 'manager:new' ? undefined : groups.find(group => group.id === cycleSlot.slice(8))} onDirty={setCycleDirty} onApply={result => { setDraft(result.days); setGroups(result.rotations); setCycleSlot(''); setCycleDirty(false); setError('') }} onCancel={closeCycle}/></Sheet>}
    <div hidden={builderView !== 'days'}>
    <nav className="builder-day-tabs" aria-label="Routine days">{draft.map((day, index) => <button key={day.id || day.originalName || index} type="button" aria-pressed={openDay === index} onClick={() => { const change = () => { setOpenDay(index); setSelected(''); setCycleSlot(''); setCycleDirty(false) }; if (cycleDirty && openDay !== index) ask('Close cycle editor?', 'Unapplied cycle edits will be discarded.', 'Close editor', change); else if (openDay !== index) change() }}>{day.name || 'Unnamed day'}</button>)}</nav>
    <div className="builder-list">{draft.map((day, index) => openDay === index && <section className="builder-day" key={day.id || day.originalName || index}>
      <div className="builder-day-content"><div className="builder-heading"><label>Day name<input value={day.name} onChange={event => { const name = event.target.value; const old = day.name; if (draft.some((item, i) => i !== index && item.name.toLowerCase() === name.toLowerCase())) { setError('Each day needs a unique name.'); return } setError(''); updateDay(index, { ...day, name }); setGroups(groups.map(group => ({ ...group, primaryDay: group.primaryDay === old ? name : group.primaryDay, complementDay: group.complementDay === old ? name : group.complementDay, days: group.days?.map(item => item === old ? name : item) }))) }}/></label><button className="text-button" disabled={draft.length === 1} onClick={() => ask('Remove day?', `${day.name} will be removed from this routine draft.`, 'Remove day', () => { setDraft(draft.filter((_, i) => i !== index)); setGroups(groups.map(group => ({ ...group, days: rotationDays(group).filter(item => item !== day.name) })).filter(group => group.days.length)); setOpenDay(Math.max(0, index - 1)) })}>Remove day</button></div>
        <button type="button" className="outline-button" aria-pressed={reordering} disabled={Boolean(cycleSlot) || day.exercises.length < 2} onClick={() => setReordering(!reordering)}>{reordering ? 'Done reordering' : 'Reorder exercises'}</button>
        <p className="cycle-edit-sr-only" role="status" aria-live="polite">{announcement}</p>
        {day.exercises.map((exercise, exerciseIndex) => {
          const id = resolveExerciseId(exercise, library)
          const group = groups.find(item => rotationDays(item).includes(day.name) && id && item.options.includes(id))
          const suggestion = group ? planExercises(day.name, [exercise], library, groups)[0] : exercise
          const missingSuggestion = group && !library.some(item => item.id === plannedRotation(group))
          const key = slotKey(exercise)
          return <div className="builder-slot" key={key}><div className="builder-exercise"><div><strong>{group ? group.name : exercise.name}</strong><small>{group ? `Cycle · Next: ${suggestion.name}${missingSuggestion ? ' (cycle variant unavailable; using routine slot)' : ''} · ${group.options.length} variants` : exercise.equipment || 'Exercise'} · Position {exerciseIndex + 1} of {day.exercises.length}</small>{!id && library.filter(item => item.name === exercise.name).length > 1 && <small>Ambiguous legacy name — replace with the intended variant to identify it.</small>}</div>{!reordering && <WorkoutActionMenu label={`Actions for ${group?.name || exercise.name}`}><button role="menuitem" disabled={Boolean(group)} onClick={() => setReplaceSlot(key)}>Replace</button>{group && <p>Replace is available for individual exercises; edit the cycle instead.</p>}<button role="menuitem" disabled={Boolean(cycleSlot)} onClick={() => ask('Remove from day?', `${group?.name || exercise.name} will be removed from ${day.name} in this draft.`, 'Remove', () => { updateDay(index, { ...day, exercises: day.exercises.filter((_, i) => i !== exerciseIndex) }); if (group) setGroups(groups.map(item => item.id === group.id ? { ...item, days: rotationDays(item).filter(name => name !== day.name) } : item).filter(item => rotationDays(item).length)) })}>Remove</button><button role="menuitem" onClick={() => { const open = () => { const closing = cycleSlot === key; setCycleSlot(closing ? '' : key); setCycleDirty(false); setError('') }; if (cycleDirty) ask('Close cycle editor?', 'Unapplied cycle edits will be discarded.', 'Close editor', open); else open() }}>{cycleSlot === key ? 'Close cycle editor' : group ? 'Edit cycle' : 'Make exercise cycle'}</button></WorkoutActionMenu>}</div>
            {reordering && <div className="cycle-edit-actions">{([-1, 1] as const).map(direction => <button key={direction} type="button" className="outline-button" data-move-key={key} data-move-direction={direction} aria-label={`Move ${group?.name || exercise.name} ${direction < 0 ? 'up' : 'down'}`} disabled={direction < 0 ? exerciseIndex === 0 : exerciseIndex === day.exercises.length - 1} onClick={() => { const position = exerciseIndex + direction; updateDay(index, { ...day, exercises: moveItem(day.exercises, exerciseIndex, direction) }); setAnnouncement(`${group?.name || exercise.name} moved to position ${position + 1} of ${day.exercises.length}.`); requestAnimationFrame(() => { const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-move-key]')).filter(button => button.dataset.moveKey === key); (buttons.find(button => Number(button.dataset.moveDirection) === direction && !button.disabled) || buttons.find(button => !button.disabled))?.focus() }) }}><span aria-hidden="true">{direction < 0 ? '↑' : '↓'}</span></button>)}</div>}
            {replaceSlot === key && <ExercisePicker exercises={library.filter(item => item.id !== exercise.id && !day.exercises.some(other => other !== exercise && (other.id ? other.id === item.id : other.name === item.name)))} onClose={() => setReplaceSlot('')} onChoose={id => { const replacement = library.find(item => item.id === id); if (replacement) updateDay(index, { ...day, exercises: day.exercises.map((item, i) => i === exerciseIndex ? (() => { const next = replaceRoutineSlot(item, replacement); slotKeys.current.set(next, key); return next })() : item) }); setReplaceSlot('') }}/>}
            {cycleSlot === key && <Sheet title={group ? 'Edit exercise cycle' : 'Create exercise cycle'} onClose={closeCycle}><CycleEditor days={draft} rotations={groups} library={library} original={group} initial={{ name: '', options: [id || '', ''], days: [day.name] }} onDirty={setCycleDirty} onApply={result => { setDraft(result.days); setGroups(result.rotations); setCycleSlot(''); setCycleDirty(false); setError('') }} onCancel={closeCycle}/></Sheet>}
          </div>
        })}
        <button className="outline-button add-day-exercise" onClick={() => { setSelected(''); setError(''); setAddDayIndex(index) }}>+ Add exercise or cycle</button>{active && addDayIndex === index && <Sheet title={`Add to ${day.name}`} onClose={() => { setSelected(''); setAddDayIndex(null) }}>{error && <p role="alert" className="form-error">{error}</p>}{onCreateExercise && <button type="button" className="outline-button" onClick={onCreateExercise}>Create exercise</button>}<label className="builder-select">Choose<ChoiceSelect label="Choose" value={selected} onChange={value => setSelected(value)}><option value="">Choose exercise or cycle</option><optgroup label="Exercises">{library.filter(exercise => !day.exercises.some(item => exercise.id ? resolveExerciseId(item, library) === exercise.id : item.name === exercise.name)).map((exercise, optionIndex) => <option key={exercise.id || `${exercise.name}:${optionIndex}`} value={exercise.id ? `exercise:${exercise.id}` : `legacy:${exercise.name}`}>{exercise.name}{exercise.equipment ? ` · ${exercise.equipment}` : ''}</option>)}</optgroup><optgroup label="Existing cycles">{groups.filter(group => !rotationDays(group).includes(day.name)).map(group => <option key={group.id} value={`cycle:${group.id}`}>{group.name}</option>)}</optgroup></ChoiceSelect></label><button className="outline-button" disabled={!selected} onClick={() => {
          if (selected.startsWith('exercise:') || selected.startsWith('legacy:')) { const exercise = selected.startsWith('exercise:') ? library.find(item => item.id === selected.slice(9)) : library.filter(item => item.name === selected.slice(7)).length === 1 ? library.find(item => item.name === selected.slice(7)) : undefined; if (exercise) updateDay(index, { ...day, exercises: [...day.exercises, { ...exercise, routineSlotId: crypto.randomUUID() }] }) }
          else { const group = groups.find(item => item.id === selected.slice(6)); const exercise = library.find(item => item.id === group?.options[0]); if (!group || !exercise || day.exercises.some(item => group.options.includes(resolveExerciseId(item, library) || '') || (!item.id && !resolveExerciseId(item, library) && library.some(candidate => candidate.name === item.name && group.options.includes(candidate.id || ''))))) { setError('This day already contains a variant of the cycle or a variant is missing.'); return } updateDay(index, { ...day, exercises: [...day.exercises, { ...exercise, routineSlotId: crypto.randomUUID() }] }); setGroups(groups.map(item => item.id === group.id ? { ...item, days: [...rotationDays(item), day.name] } : item)) }
          setSelected(''); setError(''); setAddDayIndex(null)
        }}>Add to draft</button></Sheet>}
      </div>
    </section>)}</div>
    <button className="outline-button" onClick={() => { let n = draft.length + 1; while (draft.some(day => day.name.toLowerCase() === `day ${n}`)) n++; setDraft([...draft, { name: `Day ${n}`, subtitle: '', exercises: [], originalName: null }]); setOpenDay(draft.length) }}>Add day</button>
    </div>
    {confirm && <ConfirmDialog title={confirm.title} message={confirm.message} confirmLabel={confirm.label} onCancel={() => setConfirm(null)} onConfirm={() => { const action = confirm.action; setConfirm(null); action() }}/>}
  </>
}
