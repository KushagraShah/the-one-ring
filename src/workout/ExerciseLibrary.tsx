import { ChoiceSelect } from '../ChoiceSelect'
import { DetailView } from '../DetailView'
import { useScopedConfirm } from '../AppDialog'
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Plus } from 'lucide-react'
import type { Workout } from './WorkoutSession'
import { ExerciseDetails } from './ExerciseDetails'
import { Sheet } from './Sheet'
import { useDraftCapture } from '../app/DraftCapture'
import { classificationFields, classificationLabel, duplicateCandidates, exerciseMatches, labelKey, uniqueLabels, type ExerciseClassification } from './classification'

export type Exercise = { id?: string; name: string; equipment: string; sets: string; kind?: 'strength' | 'cardio'; note?: string; instructions?: string; video?: string; tags?: string[]; classification?: ExerciseClassification; archived?: boolean; alternatives?: string[]; rotationGroupId?: string; rotationMode?: 'primary' | 'complement'; plannedName?: string; plannedId?: string; routineSlotId?: string; sessionSlotId?: string; sessionItemId?: string; sessionSource?: 'planned' | 'cycle' | 'substitution' | 'extra' }

export type ExerciseLibraryTarget = { key: string; exerciseId?: string; create?: boolean }

type Props = {
  exercises: Exercise[]
  workouts: Workout[]
  onSave: (exercises: Exercise[]) => void
  onDirty: (dirty: boolean) => void
  target?: ExerciseLibraryTarget
  onReturn?: () => void
  onOpenWorkout?: React.ComponentProps<typeof ExerciseDetails>['onOpenWorkout']
  onOpenHistory?: (exerciseId: string) => void
  active?: boolean
  detailOnly?: boolean
  hideDetailReturn?: boolean
  notice?: string
  onDelete?: (exercise: Exercise) => void
}

const empty: Exercise = { name: '', equipment: '', sets: '', note: '', instructions: '', video: '' }
const tagColor = (tag: string) => [...tag.toLowerCase()].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 5
const useCommitEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

export function ExerciseLibrary({ exercises, workouts, onSave, onDirty, target, onReturn, onOpenWorkout, onOpenHistory, onDelete, active = true, detailOnly = false, hideDetailReturn = false, notice }: Props) {
  const confirmAction = useScopedConfirm()
  const container = useRef<HTMLDivElement>(null)
  const scopeId = useId()
  const suspendedDialogs = useRef<{ dialog: HTMLDialogElement; bodies: { element: HTMLElement; scroll: number }[] }[]>([])
  const count = useRef<HTMLParagraphElement>(null)
  const rowOrigin = useRef<{ focus: HTMLElement; scroll: number } | null>(null)
  useCommitEffect(() => {
    if (!active) {
      suspendedDialogs.current = Array.from(container.current?.querySelectorAll<HTMLDialogElement>('dialog[open]') || []).map(dialog => ({ dialog, bodies: Array.from(dialog.querySelectorAll<HTMLElement>('.sheet-body, .detail-dialog-body')).map(element => ({ element, scroll: element.scrollTop })) }))
      suspendedDialogs.current.slice().reverse().forEach(({ dialog }) => dialog.close())
    } else {
      suspendedDialogs.current.forEach(({ dialog, bodies }) => { if (dialog.isConnected && !dialog.open) dialog.showModal(); bodies.forEach(({ element, scroll }) => { element.scrollTop = scroll }) })
      suspendedDialogs.current = []
    }
  }, [active])
  const [editing, setEditing] = useState<Exercise | null>(null)
  const [originalName, setOriginalName] = useState<string | null>(null)
  const [baseline, setBaseline] = useState<Exercise | null>(null)
  const [error, setError] = useState('')
  const [errorField, setErrorField] = useState<'name' | 'video' | null>(null)
  const errorId = useId()
  const nameInput = useRef<HTMLInputElement>(null)
  const videoInput = useRef<HTMLInputElement>(null)
  const [search, setSearch] = useState('')
  const [tagFilter, setTagFilter] = useState('')
  const [showArchived, setShowArchived] = useState(false)
  const [tagText, setTagText] = useState('')
  const [selected, setSelected] = useState<string | null>(null)
  const [facet, setFacet] = useState('')
  const [sort, setSort] = useState('name')
  const [page, setPage] = useState(0)
  const [reviewing, setReviewing] = useState(false)
  const [candidatePage, setCandidatePage] = useState(0)
  const candidateHeading = useRef<HTMLHeadingElement>(null)
  const original = baseline || empty
  const dirty = Boolean(editing && (JSON.stringify(editing) !== JSON.stringify(original) || tagText !== (original?.tags || []).join(',')))
  useDraftCapture('workout-exercise', { originalName, exercise: editing, tagText }, dirty)
  const selectedExercise = exercises.find(item => (item.id || item.name) === selected)
  const candidates = useMemo(() => selectedExercise && reviewing ? duplicateCandidates(selectedExercise, exercises) : [], [selectedExercise, exercises, reviewing])
  const candidatePages = Math.max(1, Math.ceil(candidates.length / 40))
  const currentCandidatePage = Math.min(candidatePage, candidatePages - 1)
  useEffect(() => { setCandidatePage(0) }, [selected])
  useEffect(() => { onDirty(dirty); return () => onDirty(false) }, [dirty, onDirty])
  useEffect(() => {
    if (!target) return
    if (target.create) { setOriginalName(null); setBaseline(empty); setEditing({ ...empty }); setTagText(''); setError('') }
    else if (target.exerciseId) setSelected(target.exerciseId)
  }, [target?.key])
  const tags = uniqueLabels(exercises.flatMap(exercise => exercise.tags || [])).sort((a, b) => a.localeCompare(b))
  const facets = uniqueLabels(exercises.flatMap(exercise => classificationFields.map(field => exercise.classification?.[field] || ''))).sort((a, b) => a.localeCompare(b))
  const visible = exercises.filter(exercise => (showArchived || !exercise.archived) && (!tagFilter || exercise.tags?.some(tag => labelKey(tag) === tagFilter)) && (!facet || (facet === '__unclassified' ? classificationFields.every(field => !exercise.classification?.[field]?.trim()) : classificationFields.some(field => labelKey(exercise.classification?.[field] || '') === facet))) && exerciseMatches(exercise, search)).sort((a, b) => (sort === 'equipment' ? a.equipment.localeCompare(b.equipment) : sort === 'muscle' ? classificationLabel(a, 'muscle').localeCompare(classificationLabel(b, 'muscle')) : 0) || a.name.localeCompare(b.name))
  useEffect(() => { setPage(0) }, [search, tagFilter, facet, sort, showArchived])
  const currentPage = Math.min(page, Math.max(0, Math.ceil(visible.length / 40) - 1))
  const closeEditor = async () => { if (!dirty || await confirmAction('Discard exercise edits?', 'Discard edits', 'Keep editing')) setEditing(null) }
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editing) return
    const invalid = (field: 'name' | 'video', message: string) => { setErrorField(field); setError(message); requestAnimationFrame(() => (field === 'name' ? nameInput : videoInput).current?.focus()) }
    const name = editing.name.trim()
    if (!name || name.length > 100) { invalid('name', 'Enter an exercise name of up to 100 characters.'); return }
    if (exercises.some(e => labelKey(e.name) === labelKey(name) && e !== baseline)) { invalid('name', 'Use a unique name for each equipment-specific variant.'); return }
    if (editing.video) {
      try { const url = new URL(editing.video); if (!['http:', 'https:'].includes(url.protocol)) throw new Error() } catch { invalid('video', 'Enter a complete http or https video URL.'); return }
    }
    const parsedTags = uniqueLabels(tagText.split(','))
    const saved = { ...editing, id: originalName ? editing.id : crypto.randomUUID(), name, tags: parsedTags }
    onSave(originalName ? exercises.map(e => e === baseline ? saved : e) : [...exercises, saved])
    if (!selected) setSelected(saved.id || saved.name)
    setEditing(null); setError('')
  }
  return <div id={scopeId} data-library-scope ref={container} hidden={!active} className={detailOnly ? 'contextual-library' : undefined}>
    <div hidden={Boolean(selectedExercise)} className="library-heading"><h1>Exercise library<span className="accent">.</span></h1><button className="primary" onClick={() => { setOriginalName(null); setBaseline(empty); setEditing({ ...empty }); setTagText(''); setError('') }}><Plus size={16}/> New exercise</button>{onReturn && <button className="outline-button" onClick={onReturn}>Return to task</button>}</div>
    {editing && <Sheet title={originalName ? 'Edit exercise' : 'New exercise'} onClose={closeEditor}><form noValidate className="library-form" onSubmit={submit}>
      <h2>{originalName ? 'Edit exercise' : 'New exercise'}</h2>
      <p>Give similar machines distinct names so their records stay separate.</p>
       <label>Exercise / variant name<input ref={nameInput} required maxLength={100} aria-invalid={Boolean(error && errorField === 'name') || undefined} aria-describedby={error && errorField === 'name' ? errorId : undefined} placeholder="e.g. HammerStrength chest press" value={editing.name} onChange={e => setEditing({ ...editing, name: e.target.value })}/></label>
      <label>Machine or equipment<input placeholder="e.g. HammerStrength chest press machine" value={editing.equipment} onChange={e => setEditing({ ...editing, equipment: e.target.value })}/></label>
      {classificationFields.map(field => <label key={field}>{field === 'form' ? 'Form / family' : field === 'muscle' ? 'Muscle group' : 'Equipment category'} <span>Optional; leave blank for Unclassified.</span><input value={editing.classification?.[field] || ''} onChange={event => setEditing({ ...editing, classification: { ...editing.classification, [field]: event.target.value } })}/></label>)}
      <label>Tags <span>Optional, separated by commas. For browsing your library.</span><input placeholder="e.g. Chest, Machine, Anchor" value={tagText} onChange={e => setTagText(e.target.value)}/></label>
      <label>Tracking type<ChoiceSelect label="Tracking type" value={editing.kind || (/treadmill/i.test(editing.name) ? 'cardio' : 'strength')} onChange={value => setEditing({ ...editing, kind: value as 'strength' | 'cardio' })}><option value="strength">Strength: weight and reps</option><option value="cardio">Cardio: duration, speed and incline</option></ChoiceSelect></label>
      <label>My setup<textarea placeholder="e.g. Seat 4, side grip" value={editing.note || ''} onChange={e => setEditing({ ...editing, note: e.target.value })}/></label>
      <label>Instructions<textarea placeholder="Quick reminders for this exercise" value={editing.instructions || ''} onChange={e => setEditing({ ...editing, instructions: e.target.value })}/></label>
       <label>Video link <span>(optional)</span><input ref={videoInput} type="url" aria-invalid={Boolean(error && errorField === 'video') || undefined} aria-describedby={error && errorField === 'video' ? errorId : undefined} placeholder="https://…" value={editing.video || ''} onChange={e => setEditing({ ...editing, video: e.target.value })}/></label>
      {originalName && <p>Changing the name updates future routine workouts. Past workouts keep their original name.</p>}
       {error && <p id={errorId} role="alert" className="auth-message">{error}</p>}
      <div className="library-actions"><button className="primary">Save exercise</button><button className="outline-button" type="button" onClick={closeEditor}><span aria-hidden="true">×</span> Cancel</button></div>
    </form></Sheet>}
    <div hidden={Boolean(selectedExercise)}><div className="library-filters"><label>Search<input type="search" placeholder="Exercise, equipment or tag" value={search} onChange={event => setSearch(event.target.value)}/></label><label>Tag<ChoiceSelect label="Tag" value={tagFilter} onChange={value => setTagFilter(value)}><option value="">All tags</option>{tags.map(tag => <option key={labelKey(tag)} value={labelKey(tag)}>{tag}</option>)}</ChoiceSelect></label><label>Classification<ChoiceSelect label="Classification" value={facet} onChange={setFacet}><option value="">All classifications</option><option value="__unclassified">Unclassified</option>{facets.map(value => <option key={labelKey(value)} value={labelKey(value)}>{value}</option>)}</ChoiceSelect></label><label>Sort<ChoiceSelect label="Sort exercises" value={sort} onChange={setSort}><option value="name">Name</option><option value="muscle">Muscle group</option><option value="equipment">Equipment</option></ChoiceSelect></label><label className="library-archive-filter"><input type="checkbox" checked={showArchived} onChange={event => setShowArchived(event.target.checked)}/> Show archived</label></div>
    <p className="library-count" ref={count} tabIndex={-1}>{visible.length} {visible.length === 1 ? 'exercise' : 'exercises'} · Archiving hides an exercise here without changing routines or history.</p>
    <div className="library-list"><div className="library-column-headings" aria-hidden="true"><span>Exercise / variant</span><span>Equipment</span><span>Muscle / form</span><span>Tags / status</span></div>{visible.length === 0 && <p>{exercises.length === 0 ? 'Your library is empty. Create an exercise to get started.' : 'No exercises match. Clear filters or show archived exercises.'}</p>}{visible.slice(currentPage * 40, (currentPage + 1) * 40).map(exercise => <button className="library-row" key={exercise.id || exercise.name} onClick={event => { rowOrigin.current = { focus: event.currentTarget, scroll: window.scrollY }; setSelected(exercise.id || exercise.name); setReviewing(false); window.scrollTo(0, 0) }}><span><strong>{exercise.name}</strong></span><span className="library-desktop-meta"><small>{exercise.equipment || 'Unclassified'}</small></span><span className="library-desktop-meta"><small>{classificationLabel(exercise, 'muscle')} · {classificationLabel(exercise, 'form')}</small></span><span className="library-desktop-meta"><small>{exercise.archived ? 'Archived' : 'Active'} {exercise.tags?.map(tag => <span key={tag} className={`category-chip category-${tagColor(tag)}`}>{tag}</span>)}</small></span><span className="library-phone-meta"><small>{exercise.equipment || 'Unclassified'} · {classificationLabel(exercise, 'muscle')}{exercise.archived ? ' · Archived' : ''}{exercise.tags?.length ? ` · ${exercise.tags.join(', ')}` : ''}</small></span><span aria-hidden="true">›</span></button>)}</div>
    {visible.length > 40 && <div className="library-actions"><button className="outline-button" disabled={currentPage === 0} onClick={() => { setPage(currentPage - 1); requestAnimationFrame(() => count.current?.focus()) }}>Previous page</button><span>Page {currentPage + 1} of {Math.ceil(visible.length / 40)}</span><button className="outline-button" disabled={(currentPage + 1) * 40 >= visible.length} onClick={() => { setPage(currentPage + 1); requestAnimationFrame(() => count.current?.focus()) }}>Next page</button></div>}
    </div>
    {selectedExercise && <div className="library-detail">
      {!hideDetailReturn && <button className="back-link" onClick={() => { if (detailOnly && onReturn) onReturn(); else { setSelected(null); requestAnimationFrame(() => { window.scrollTo(0, rowOrigin.current?.scroll || 0); rowOrigin.current?.focus.focus({ preventScroll: true }) }) } }}>{detailOnly ? '← Return to previous view' : '← Return to exercises'}</button>}
      <h1>{selectedExercise.name}</h1>
      {notice && <p role="status">{notice}</p>}
      <p>{classificationFields.map(field => `${field === 'form' ? 'Form / family' : field === 'muscle' ? 'Muscle' : 'Equipment category'}: ${classificationLabel(selectedExercise, field)}`).join(' · ')}</p>
      <div className="library-tags">{selectedExercise.tags?.map(tag => <span key={tag}>{tag}</span>)}</div>
      <ExerciseDetails key={selectedExercise.id || selectedExercise.name} inline paused={!active} exercise={selectedExercise} workouts={workouts} onOpenWorkout={onOpenWorkout}/>
      {selectedExercise.id && onOpenHistory && <button className="outline-button" onClick={() => onOpenHistory(selectedExercise.id!)}>All recorded history</button>}
      <div className="library-actions">
        <button className="outline-button" onClick={() => { setBaseline(selectedExercise); setOriginalName(selectedExercise.name); setEditing({ ...selectedExercise }); setTagText((selectedExercise.tags || []).join(',')); setError('') }}>Edit exercise</button>
        <DetailView title="Manage exercise" trigger="More actions" closeOnAction><div className="management-actions"><button className="outline-button" onClick={() => { const { id: _id, archived: _archived, ...copy } = selectedExercise; setBaseline(empty); setOriginalName(null); setEditing({ ...copy, name: `${copy.name} variant` }); setTagText((copy.tags || []).join(',')); setError('') }}>Create variant</button>
        <button className="outline-button" onClick={() => setReviewing(true)}>Review similar exercises</button>
         <button className="outline-button" onClick={() => onSave(exercises.map(item => item === selectedExercise ? { ...item, archived: !item.archived } : item))}>{selectedExercise.archived ? 'Unarchive' : 'Archive'}</button>
         {onDelete && <button className="outline-button danger-action" onClick={() => onDelete(selectedExercise)}>Delete exercise permanently</button>}</div></DetailView>
      </div>
      {reviewing && <div className="candidate-review">
        <h3 ref={candidateHeading} tabIndex={-1}>Possible duplicates or related variants</h3>
        <p>Review only: these entries keep separate identities and histories. Correct a recorded identity from its workout when needed.</p>
        <p>{candidates.length} candidates · Page {currentCandidatePage + 1} of {candidatePages}</p>
        {candidates.slice(currentCandidatePage * 40, (currentCandidatePage + 1) * 40).map(item => <button type="button" className="sheet-row" key={item.id || item.name} onClick={() => { setSelected(item.id || item.name); setReviewing(false) }}><span><strong>{item.name}</strong><small>{item.equipment || 'No equipment specified'} · {classificationLabel(item, 'form')}</small></span><span aria-hidden="true">›</span></button>)}
        {!candidates.length && <p>No candidates found.</p>}
        {candidatePages > 1 && <div className="library-actions">
          <button className="outline-button" disabled={currentCandidatePage === 0} onClick={() => { setCandidatePage(currentCandidatePage - 1); requestAnimationFrame(() => candidateHeading.current?.focus()) }}>Previous candidates</button>
          <button className="outline-button" disabled={currentCandidatePage === candidatePages - 1} onClick={() => { setCandidatePage(currentCandidatePage + 1); requestAnimationFrame(() => candidateHeading.current?.focus()) }}>Next candidates</button>
        </div>}
        <button className="outline-button" onClick={() => setReviewing(false)}>Keep separate</button>
      </div>}
    </div>}
  </div>
}
