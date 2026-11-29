import { ChoiceSelect } from '../ChoiceSelect'
import { DetailView } from '../DetailView'
import { useScopedConfirm } from '../AppDialog'
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { MoreHorizontal, Plus } from 'lucide-react'
import type { Workout } from './WorkoutSession'
import { ExerciseDetails } from './ExerciseDetails'
import { Sheet } from './Sheet'
import { useDraftCapture } from '../app/DraftCapture'
import { classificationLabel, duplicateCandidates, exerciseMatches, labelKey, uniqueLabels, type ExerciseClassification } from './classification'
import { libraryBrowseView } from './libraryBrowseView'
import './activity-refinement.css'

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
  onSelectExercise?: (exercise: Exercise) => void
  detailHeadingId?: string
  active?: boolean
  detailOnly?: boolean
  hideDetailReturn?: boolean
  notice?: string
  onDelete?: (exercise: Exercise) => void
}

const empty: Exercise = { name: '', equipment: '', sets: '', note: '', instructions: '', video: '' }
const tagColor = (tag: string) => [...tag.toLowerCase()].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 5
const equipmentLabel = (exercise: Exercise) => uniqueLabels([exercise.classification?.equipment || '', exercise.equipment].filter(Boolean)).join(' · ')
const organizationLabel = (exercise: Exercise) => uniqueLabels([exercise.classification?.muscle || '', exercise.classification?.familyName || ''].filter(Boolean)).join(' · ')
const useCommitEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

export function ExerciseLibrary({ exercises, workouts, onSave, onDirty, target, onReturn, onOpenWorkout, onSelectExercise, detailHeadingId, onDelete, active = true, detailOnly = false, hideDetailReturn = false, notice }: Props) {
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
  const [status, setStatus] = useState('active')
  const [filters, setFilters] = useState<Record<string, string>>({})
  const [browse, setBrowse] = useState('flat')
  const [browseMuscle, setBrowseMuscle] = useState<string | null>(null)
  const [browseFamily, setBrowseFamily] = useState<string | null>(null)
  const [secondaryText, setSecondaryText] = useState('')
  const [sessionText, setSessionText] = useState('')
  const [roleText, setRoleText] = useState('')
  const [familyName, setFamilyName] = useState('')
  const [tagText, setTagText] = useState('')
  const [selected, setSelected] = useState<string | null>(() => target?.exerciseId || null)
  const [sort, setSort] = useState('name')
  const [page, setPage] = useState(0)
  const [reviewing, setReviewing] = useState(false)
  const [candidatePage, setCandidatePage] = useState(0)
  const candidateHeading = useRef<HTMLHeadingElement>(null)
  const original = baseline || empty
  const dirty = Boolean(editing && (JSON.stringify(editing) !== JSON.stringify(original) || tagText !== (original?.tags || []).join(',') || secondaryText !== (original.classification?.secondaryMuscles || []).join(',') || sessionText !== (original.classification?.sessions || []).join(',') || roleText !== (original.classification?.roles || []).join(',') || familyName !== (original.classification?.familyName || '')))
  useDraftCapture('workout-exercise', { originalName, exercise: editing, tagText, secondaryText, sessionText, roleText, familyName }, dirty)
  function initializeFields(exercise: Exercise) {
    setTagText((exercise.tags || []).join(',')); setSecondaryText((exercise.classification?.secondaryMuscles || []).join(',')); setSessionText((exercise.classification?.sessions || []).join(',')); setRoleText((exercise.classification?.roles || []).join(',')); setFamilyName(exercise.classification?.familyName || '')
  }
  const selectedExercise = exercises.find(item => (item.id || item.name) === selected)
  useEffect(() => { if (selectedExercise) onSelectExercise?.(selectedExercise) }, [selectedExercise, onSelectExercise])
  const candidates = useMemo(() => selectedExercise && reviewing ? duplicateCandidates(selectedExercise, exercises) : [], [selectedExercise, exercises, reviewing])
  const candidatePages = Math.max(1, Math.ceil(candidates.length / 40))
  const currentCandidatePage = Math.min(candidatePage, candidatePages - 1)
  useEffect(() => { setCandidatePage(0) }, [selected])
  useEffect(() => { onDirty(dirty); return () => onDirty(false) }, [dirty, onDirty])
  useEffect(() => {
    if (!target) return
    if (target.create) { setOriginalName(null); setBaseline(empty); setEditing({ ...empty }); initializeFields(empty); setError('') }
    else if (target.exerciseId) setSelected(target.exerciseId)
  }, [target?.key, target?.exerciseId])
  const facetValues = (exercise: Exercise, field: string): string[] => {
    const c = exercise.classification
    if (field === 'kind') return c?.kind ? [c.kind] : []
    if (field === 'muscle') return [c?.muscle || '', ...(c?.secondaryMuscles || [])].filter(Boolean)
    if (field === 'family') return c?.familyName ? [c.familyName] : []
    if (field === 'equipment') return c?.equipment ? [c.equipment] : []
    if (field === 'session') return c?.sessions || []
    if (field === 'role') return c?.roles || []
    return exercise.tags || []
  }
  const filterFields = ['kind', 'muscle', 'family', 'equipment', 'session', 'role', 'tag']
  const visible = exercises.filter(exercise => (status === 'all' || (status === 'archived' ? exercise.archived : !exercise.archived)) && Object.entries(filters).every(([field, value]) => !value || (value === '__unclassified' ? !facetValues(exercise, field).length : facetValues(exercise, field).some(item => labelKey(item) === value))) && exerciseMatches(exercise, search)).sort((a, b) => (sort === 'equipment' ? classificationLabel(a, 'equipment').localeCompare(classificationLabel(b, 'equipment')) || a.equipment.localeCompare(b.equipment) : sort === 'muscle' ? classificationLabel(a, 'muscle').localeCompare(classificationLabel(b, 'muscle')) : 0) || a.name.localeCompare(b.name))
  useEffect(() => { setPage(0) }, [search, filters, sort, status, browse, browseMuscle, browseFamily])
  const browseView = libraryBrowseView(visible, browseMuscle, browseFamily)
  const { selectedMuscle, selectedFamily, families } = browseView
  const variants = browse === 'flat' ? visible : browseView.variants
  const groups = browse === 'grouped' ? browseView.groups : null
  useEffect(() => {
    if (browse === 'flat' || !selectedMuscle) { setBrowseMuscle(null); setBrowseFamily(null) }
    else if (!selectedFamily) setBrowseFamily(null)
  }, [browse, selectedMuscle?.key, selectedFamily?.key])
  const total = groups ? groups.length : variants.length
  const currentPage = Math.min(page, Math.max(0, Math.ceil(total / 40) - 1))
  const groupMuscleName = selectedMuscle?.label || 'Unclassified'
  const groupFamilyName = selectedFamily?.label || 'Unclassified'
  const browseTo = (muscle: string | null, family: string | null = null) => {
    setBrowseMuscle(muscle); setBrowseFamily(family); setPage(0)
    requestAnimationFrame(() => count.current?.focus())
  }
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
    const trimmedFamily = familyName.trim()
    const familyId = trimmedFamily ? editing.classification?.familyId || crypto.randomUUID() : undefined
    const saved = { ...editing, id: originalName ? editing.id : crypto.randomUUID(), name, tags: parsedTags, classification: { ...editing.classification, familyId, familyName: trimmedFamily || undefined, secondaryMuscles: uniqueLabels(secondaryText.split(',')), sessions: uniqueLabels(sessionText.split(',')), roles: uniqueLabels(roleText.split(',')) } }
    const updated = originalName ? exercises.map(e => e === baseline ? saved : e) : [...exercises, saved]
    onSave(familyId ? updated.map(e => e !== saved && e.classification?.familyId === familyId ? { ...e, classification: { ...e.classification, familyName: trimmedFamily } } : e) : updated)
    if (!selected) setSelected(saved.id || saved.name)
    setEditing(null); setError('')
  }
  if (detailOnly && target?.exerciseId && selected && !selectedExercise) return <section hidden={!active}><h1>Library entry unavailable</h1><p>The exact entry was removed or is unavailable. Recorded workout snapshots are retained.</p></section>
  return <div id={scopeId} data-library-scope ref={container} hidden={!active} className={detailOnly ? 'contextual-library' : undefined}>
    <div hidden={Boolean(selectedExercise)} className="library-heading"><h1>Exercise library<span className="accent">.</span></h1><button className="primary" onClick={() => { setOriginalName(null); setBaseline(empty); setEditing({ ...empty }); initializeFields(empty); setError('') }}><Plus size={16}/> New exercise</button>{onReturn && <button className="outline-button" onClick={onReturn}>Return to task</button>}</div>
    {editing && <Sheet title={originalName ? 'Edit exercise' : 'New exercise'} onClose={closeEditor}><form noValidate className="library-form" onSubmit={submit}>
      <h2>{originalName ? 'Edit exercise' : 'New exercise'}</h2>
      <p>Give similar machines distinct names so their records stay separate.</p>
       <label>Exercise / variant name<input ref={nameInput} required maxLength={100} aria-invalid={Boolean(error && errorField === 'name') || undefined} aria-describedby={error && errorField === 'name' ? errorId : undefined} placeholder="e.g. HammerStrength chest press" value={editing.name} onChange={e => setEditing({ ...editing, name: e.target.value })}/></label>
      <label>Machine or equipment<input placeholder="e.g. HammerStrength chest press machine" value={editing.equipment} onChange={e => setEditing({ ...editing, equipment: e.target.value })}/></label>
      <label>Kind<ChoiceSelect label="Kind" value={editing.classification?.kind || ''} onChange={value => setEditing({ ...editing, classification: { ...editing.classification, kind: (value || undefined) as ExerciseClassification['kind'] } })}><option value="">Unclassified</option><option value="strength">Strength</option><option value="cardio">Cardio</option><option value="mobility">Mobility / stretch</option></ChoiceSelect></label>
      <label>Primary muscle<input value={editing.classification?.muscle || ''} onChange={event => setEditing({ ...editing, classification: { ...editing.classification, muscle: event.target.value } })}/></label>
      <label>Secondary muscles <span>Comma separated</span><input value={secondaryText} onChange={event => setSecondaryText(event.target.value)}/></label>
      <label>Movement family <span>Leave blank for Unclassified. Renaming a family updates its variants.</span><input value={familyName} onChange={event => setFamilyName(event.target.value)}/></label>
      <label>Use an existing family<ChoiceSelect label="Use an existing family" value={editing.classification?.familyId || ''} onChange={value => { const family = exercises.find(item => item.classification?.familyId === value)?.classification; setEditing({ ...editing, classification: { ...editing.classification, familyId: value || undefined } }); setFamilyName(family?.familyName || '') }}><option value="">New or unclassified</option>{exercises.filter((item, index, all) => item.classification?.familyId && all.findIndex(other => other.classification?.familyId === item.classification?.familyId) === index).map(item => <option key={item.classification!.familyId} value={item.classification!.familyId}>{item.classification!.familyName} · {item.name}</option>)}</ChoiceSelect></label>
      <label>Equipment label <span>e.g. Basic machine, Fancy machine, Cable machine, Dumbbells</span><input value={editing.classification?.equipment || ''} onChange={event => setEditing({ ...editing, classification: { ...editing.classification, equipment: event.target.value } })}/></label>
      <label>Session labels <span>Comma separated, e.g. Push, Accessories</span><input value={sessionText} onChange={event => setSessionText(event.target.value)}/></label>
      <label>Role labels <span>Comma separated, e.g. Anchor, Accessory</span><input value={roleText} onChange={event => setRoleText(event.target.value)}/></label>
      <label>Tags <span>Optional, separated by commas. For browsing your library.</span><input placeholder="e.g. Chest, Machine, Anchor" value={tagText} onChange={e => setTagText(e.target.value)}/></label>
      <label>Tracking type<ChoiceSelect label="Tracking type" value={editing.kind || 'strength'} onChange={value => setEditing({ ...editing, kind: value as 'strength' | 'cardio' })}><option value="strength">Strength: weight and reps</option><option value="cardio">Cardio: duration, speed and incline</option></ChoiceSelect></label>
      <label>My setup<textarea placeholder="e.g. Seat 4, side grip" value={editing.note || ''} onChange={e => setEditing({ ...editing, note: e.target.value })}/></label>
      <label>Instructions<textarea placeholder="Quick reminders for this exercise" value={editing.instructions || ''} onChange={e => setEditing({ ...editing, instructions: e.target.value })}/></label>
       <label>Video link <span>(optional)</span><input ref={videoInput} type="url" aria-invalid={Boolean(error && errorField === 'video') || undefined} aria-describedby={error && errorField === 'video' ? errorId : undefined} placeholder="https://…" value={editing.video || ''} onChange={e => setEditing({ ...editing, video: e.target.value })}/></label>
      {originalName && <p>Changing the name updates future routine workouts. Past workouts keep their original name.</p>}
       {error && <p id={errorId} role="alert" className="auth-message">{error}</p>}
      <div className="library-actions"><button className="primary">Save exercise</button><button className="outline-button" type="button" onClick={closeEditor}><span aria-hidden="true">×</span> Cancel</button></div>
    </form></Sheet>}
    <div hidden={Boolean(selectedExercise)}><div className="progress-tabs library-status-tabs" aria-label="Library status"><button className={status === 'active' ? 'active' : ''} aria-pressed={status === 'active'} onClick={() => setStatus('active')}>Active</button><button className={status === 'archived' ? 'active' : ''} aria-pressed={status === 'archived'} onClick={() => setStatus('archived')}>Archived</button></div><div className="library-filters"><label>Search<input type="search" placeholder="Search exercise facets" value={search} onChange={event => setSearch(event.target.value)}/></label>{filterFields.map(field => <label key={field}>{field[0].toUpperCase() + field.slice(1)}<ChoiceSelect label={field} value={filters[field] || ''} onChange={value => setFilters({ ...filters, [field]: value })}><option value="">All</option><option value="__unclassified">Unclassified</option>{uniqueLabels(exercises.flatMap(exercise => facetValues(exercise, field))).sort((a, b) => a.localeCompare(b)).map(value => <option key={labelKey(value)} value={labelKey(value)}>{value}</option>)}</ChoiceSelect></label>)}<label>Browse<ChoiceSelect label="Browse" value={browse} onChange={setBrowse}><option value="flat">Flat list</option><option value="grouped">Muscle → family → variant</option></ChoiceSelect></label><label>Sort<ChoiceSelect label="Sort exercises" value={sort} onChange={setSort}><option value="name">Name</option><option value="muscle">Muscle group</option><option value="equipment">Equipment</option></ChoiceSelect></label>{(search || Object.values(filters).some(Boolean) || sort !== 'name') && <button className="text-button" onClick={() => { setSearch(''); setFilters({}); setSort('name') }}>Clear filters</button>}</div>
    {browse === 'grouped' && <nav className="library-actions" aria-label="Browse path">
      {selectedMuscle ? <button type="button" className="back-link" onClick={() => browseTo(null)}>Muscles</button> : <span aria-current="page">Muscles</span>}
      {selectedMuscle && <><span aria-hidden="true">›</span>{selectedFamily ? <button type="button" className="back-link" onClick={() => browseTo(selectedMuscle.key)}>{groupMuscleName}</button> : <span aria-current="page">{groupMuscleName}</span>}</>}
      {selectedFamily && <><span aria-hidden="true">›</span><span aria-current="page">{groupFamilyName}</span></>}
    </nav>}
    <p className="library-count" ref={count} tabIndex={-1} role="status">{groups ? `${total} ${selectedMuscle ? 'families' : 'muscle groups'}` : `${total} ${total === 1 ? 'variant' : 'variants'}`}{browse === 'grouped' ? ` · ${visible.length} matching exercises` : ''}</p>
    {groups && <div className="library-list" aria-label={selectedMuscle ? `Families for ${groupMuscleName}` : 'Muscle groups'}>
      {groups.slice(currentPage * 40, (currentPage + 1) * 40).map(group => <button key={group.key} type="button" className="sheet-row" onClick={() => browseTo(selectedMuscle ? selectedMuscle.key : group.key, selectedMuscle ? group.key : null)}><span><strong>{group.label}</strong><small>{group.count} {group.count === 1 ? 'variant' : 'variants'}{selectedMuscle && families.filter(item => labelKey(item.label) === labelKey(group.label)).length > 1 ? ` · Includes ${browseView.muscleExercises.find(exercise => (exercise.classification?.familyId || '') === group.key)?.name || 'unclassified variants'}` : ''}</small></span><span aria-hidden="true">›</span></button>)}
      {!groups.length && <p>No groups match the current filters.</p>}
    </div>}
    {!groups && <div className="library-list">
      <div className="library-column-headings" aria-hidden="true"><span>Exercise / variant</span><span>Equipment</span><span>Muscle / family</span><span>Tags</span></div>
      {variants.length === 0 && <p>{exercises.length === 0 ? 'Your library is empty. Create an exercise to get started.' : 'No exercises match. Clear filters or show archived exercises.'}</p>}
      {variants.slice(currentPage * 40, (currentPage + 1) * 40).map(exercise => <button className="library-row" key={exercise.id || exercise.name} onClick={event => { rowOrigin.current = { focus: event.currentTarget, scroll: window.scrollY }; setSelected(exercise.id || exercise.name); setReviewing(false); window.scrollTo(0, 0) }}>
        <span><strong>{exercise.name}</strong></span>
        <span className="library-desktop-meta"><small>{equipmentLabel(exercise)}</small></span>
        <span className="library-desktop-meta"><small>{organizationLabel(exercise)}</small></span>
        <span className="library-desktop-meta"><small>{exercise.tags?.map(tag => <span key={tag} className={`category-chip category-${tagColor(tag)}`}>{tag}</span>)}</small></span>
        <span className="library-phone-meta"><small>{[equipmentLabel(exercise), organizationLabel(exercise), exercise.tags?.join(', ')].filter(Boolean).join(' · ')}</small></span>
        <span aria-hidden="true">›</span>
      </button>)}
    </div>}
    {total > 40 && <div className="library-actions"><button className="outline-button" disabled={currentPage === 0} onClick={() => { setPage(currentPage - 1); requestAnimationFrame(() => count.current?.focus()) }}>Previous page</button><span>Page {currentPage + 1} of {Math.ceil(total / 40)}</span><button className="outline-button" disabled={(currentPage + 1) * 40 >= total} onClick={() => { setPage(currentPage + 1); requestAnimationFrame(() => count.current?.focus()) }}>Next page</button></div>}
    </div>
    {selectedExercise && <div className="library-detail">
      {!hideDetailReturn && <button className="back-link" onClick={() => { if (detailOnly && onReturn) onReturn(); else { setSelected(null); requestAnimationFrame(() => { window.scrollTo(0, rowOrigin.current?.scroll || 0); rowOrigin.current?.focus.focus({ preventScroll: true }) }) } }}>{detailOnly ? '← Return to previous view' : '← Return to exercises'}</button>}
      <header className="library-detail-heading"><h1 id={detailHeadingId} tabIndex={-1}>{selectedExercise.name}</h1><DetailView title="Manage exercise" trigger={<MoreHorizontal size={20}/>} triggerLabel={`Manage ${selectedExercise.name}`} closeOnAction><div className="management-actions">
        <button className="outline-button" onClick={() => { setBaseline(selectedExercise); setOriginalName(selectedExercise.name); setEditing({ ...selectedExercise }); initializeFields(selectedExercise); setError('') }}>Edit exercise</button>
        <button className="outline-button" onClick={() => { const { id: _id, archived: _archived, ...copy } = selectedExercise; setBaseline(empty); setOriginalName(null); setEditing({ ...copy, name: `${copy.name} variant` }); initializeFields(copy); setError('') }}>Create variant</button>
        <button className="outline-button" onClick={() => setReviewing(true)}>Review similar exercises</button>
        <button className="outline-button" onClick={() => onSave(exercises.map(item => item === selectedExercise ? { ...item, archived: !item.archived } : item))}>{selectedExercise.archived ? 'Unarchive' : 'Archive'}</button>
        {onDelete && <button className="outline-button danger-action" onClick={() => onDelete(selectedExercise)}>Delete exercise permanently</button>}</div></DetailView></header>
      {notice && <p role="status">{notice}</p>}
      <p className="library-detail-metadata">{uniqueLabels([selectedExercise.classification?.kind || '', organizationLabel(selectedExercise), equipmentLabel(selectedExercise), ...(selectedExercise.classification?.secondaryMuscles || []), ...(selectedExercise.classification?.sessions || []), ...(selectedExercise.classification?.roles || [])].filter(Boolean)).join(' · ')}{selectedExercise.archived ? ' · Archived' : ''}</p>
      <div className="library-tags">{selectedExercise.tags?.map(tag => <span key={tag}>{tag}</span>)}</div>
      <ExerciseDetails key={selectedExercise.id || selectedExercise.name} inline paused={!active} exercise={selectedExercise} workouts={workouts} onOpenWorkout={onOpenWorkout}/>
      {reviewing && <Sheet title="Related variants" onClose={() => setReviewing(false)}><div className="candidate-review">
        <h3 ref={candidateHeading} tabIndex={-1}>Possible duplicates or related variants</h3>
        <p>{candidates.length} candidates · Page {currentCandidatePage + 1} of {candidatePages}</p>
        {candidates.slice(currentCandidatePage * 40, (currentCandidatePage + 1) * 40).map(item => <button type="button" className="sheet-row" key={item.id || item.name} onClick={() => { setSelected(item.id || item.name); setReviewing(false) }}><span><strong>{item.name}</strong><small>{item.equipment || 'No equipment specified'} · {classificationLabel(item, 'form')}</small></span><span aria-hidden="true">›</span></button>)}
        {!candidates.length && <p>No candidates found.</p>}
        {candidatePages > 1 && <div className="library-actions">
          <button className="outline-button" disabled={currentCandidatePage === 0} onClick={() => { setCandidatePage(currentCandidatePage - 1); requestAnimationFrame(() => candidateHeading.current?.focus()) }}>Previous candidates</button>
          <button className="outline-button" disabled={currentCandidatePage === candidatePages - 1} onClick={() => { setCandidatePage(currentCandidatePage + 1); requestAnimationFrame(() => candidateHeading.current?.focus()) }}>Next candidates</button>
        </div>}
      </div></Sheet>}
    </div>}
  </div>
}
