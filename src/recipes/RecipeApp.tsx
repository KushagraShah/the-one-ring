import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import { Archive, ArrowDownToLine, Check, Lightbulb, RotateCcw } from 'lucide-react'
import { ChoiceSelect } from '../ChoiceSelect'
import { InfoTip } from '../InfoTip'
import { useScopedConfirm, showMessage } from '../AppDialog'
import { supabase } from '../auth'
import { contentMarkdown, emptyContent, parseMarkdown, parseRecipeData, recipeView, type Recipe, type RecipeData, type ShoppingItem, type Side } from './model'
import { OnlineRecipeStore, type SaveStatus } from './online'
import { CookingPhase, CookingPicker, ShoppingList } from './RecipePhases'
import { RecipeDetail } from './RecipeDetail'
import { RecipeEditor } from './RecipeEditor'
import { BACKUP_FILE_LIMIT } from '../backupLimits'
import { ShoppingChoices, ShoppingItemEditor, ShoppingRecipePicker } from './ShoppingDialogs'
import { GuidedEditor, type GuidedDraft } from './GuidedEditor'
import { importRecipe } from './importRecipe'
import { titleEmojiPrefixLength } from './emoji'
import { demoRecipes } from './demo'
import { shoppingSelectionStillEligible } from './shoppingEligibility'
import './recipes.css'

type Props = { identity: { id: string; demo: boolean }; view: string; onStatus: (status: SaveStatus) => void }
export type RecipeHandle = { canLeave: () => boolean; isRecoveryBlocked: () => boolean; leave: (done: () => void) => void; exportData: () => void; snapshot: () => RecipeData | null; replace: (data: RecipeData) => void; retry: () => void; hasDrafts: () => boolean; exportDrafts: () => void }
const parseCuisines = (value: string) => value.split(',').map(s => s.trim()).filter((s, i, all) => !!s && all.findIndex(t => t.toLowerCase() === s.toLowerCase()) === i)
function download(data: RecipeData) {
  const blob = new Blob([JSON.stringify({ scope: 'recipes', format: 1, data })], { type: 'application/json' })
  const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = `one-ring-recipes-${new Date().toISOString().replace(/[:.]/g, '-')}.json`; a.click(); URL.revokeObjectURL(url)
}
function downloadDrafts(drafts: { recipeMarkdown?: string; guidedRecipe?: unknown; cuisines?: string; emoji?: string; shoppingItem?: string; editedShoppingItem?: string }) {
  const url = URL.createObjectURL(new Blob([JSON.stringify({ scope: 'recipe-text-drafts', format: 1, ...drafts }, null, 2)], { type: 'application/json' }))
  const a = document.createElement('a'); a.href = url; a.download = `one-ring-recipe-drafts-${new Date().toISOString().replace(/[:.]/g, '-')}.json`; a.click(); URL.revokeObjectURL(url)
}

export const RecipeApp = forwardRef<RecipeHandle, Props>(function RecipeApp({ identity, view, onStatus }, ref) {
  const confirmAction = useScopedConfirm()
  const restoreInput = useRef<HTMLInputElement>(null)
  const [data, setData] = useState<RecipeData | null>(() => {
    if (!identity.demo) return null
    return demoRecipes()
  })
  const [store, setStore] = useState<OnlineRecipeStore | null>(null)
  const [status, setStatus] = useState<SaveStatus>('saved')
  const [loadError, setLoadError] = useState(false); const [attempt, setAttempt] = useState(0)
  const [tab, setTab] = useState<'plan' | 'recipes' | 'shopping' | 'cooking'>('plan')
  const [libraryView, setLibraryView] = useState<'all' | 'ideas' | 'archived'>('all')
  const [libraryOrigin, setLibraryOrigin] = useState<'plan' | 'recipes'>('recipes')
  const libraryEntry = useRef<{ view: 'ideas' | 'archived'; scrollY: number } | null>(null)
  const libraryButtons = useRef<Partial<Record<'ideas' | 'archived', HTMLButtonElement | null>>>({})
  const [filters, setFilters] = useState<Record<string, { search: string; cuisine: string }>>({})
  const filterKey = tab === 'plan' ? 'plan' : libraryView
  const { search = '', cuisine = '' } = filters[filterKey] || {}
  const setSearch = (search: string) => setFilters(f => ({ ...f, [filterKey]: { ...f[filterKey], cuisine: f[filterKey]?.cuisine || '', search } }))
  const setCuisine = (cuisine: string) => setFilters(f => ({ ...f, [filterKey]: { ...f[filterKey], search: f[filterKey]?.search || '', cuisine } }))
  const [startEditor, setStartEditor] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const [editor, setEditor] = useState<{ id: string | null; markdown: string; original: string } | null>(null)
  const [guided, setGuided] = useState<GuidedDraft | null>(null)
  const [planDirty, setPlanDirty] = useState(false)
  const [cuisineDraft, setCuisineDraft] = useState('')
  const [emojiDraft, setEmojiDraft] = useState('')
  const [review, setReview] = useState(false)
  const [shoppingSelection, setShoppingSelection] = useState<string[]>([])
  const [manualItem, setManualItem] = useState('')
  const [shoppingPicker, setShoppingPicker] = useState(false)
  const [appendSelection, setAppendSelection] = useState<string[]>([])
  const shoppingTrigger = useRef<HTMLButtonElement | null>(null)
  const closeShoppingPicker = () => { setShoppingPicker(false); requestAnimationFrame(() => shoppingTrigger.current?.focus()) }
  const [itemEdit, setItemEdit] = useState<{ id: string; text: string; original: string } | null>(null)
  const dataRef = useRef(data); dataRef.current = data
  const recipeTrigger = useRef<HTMLButtonElement | null>(null)
  const listFocus = useRef<HTMLInputElement | null>(null)
  const [savedRecipe, setSavedRecipe] = useState<{ id: string; view: 'all' | 'ideas' } | null>(null)
  const editorTrigger = useRef<HTMLButtonElement | null>(null)
  const dirty = !!editor && (editor.markdown !== editor.original || planDirty || emojiDraft !== (data?.meta[editor.id || '']?.emoji || ''))
  const guidedDirty = !!guided && JSON.stringify({ content: guided.content, source: guided.source, importText: guided.importText, importWarnings: guided.importWarnings, cuisines: guided.cuisines, emoji: guided.emoji }) !== guided.initial
  const itemDirty = !!itemEdit && itemEdit.text !== itemEdit.original
  const hasPendingItem = !!manualItem.trim()
  useEffect(() => {
    if (identity.demo) return
    if (!supabase) { setLoadError(true); return }
    let active = true; const next = new OnlineRecipeStore(supabase, identity.id); setLoadError(false)
    next.load().then(result => { if (active) { setData(result); setStore(next) } }).catch(() => { if (active) setLoadError(true) })
    return () => { active = false }
  }, [identity.id, identity.demo, attempt])
  useLayoutEffect(() => { if (!store) return; store.onStatus = setStatus; return () => { store.onStatus = () => {} } }, [store])
  useLayoutEffect(() => { onStatus(status) }, [status, onStatus])
  useEffect(() => { const warn = (event: BeforeUnloadEvent) => { if (dirty || guidedDirty || planDirty || itemDirty || hasPendingItem || status !== 'saved') event.preventDefault() }; window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn) }, [dirty, guidedDirty, planDirty, itemDirty, hasPendingItem, status])
  const closeEditor = async (restoreFocus = false) => { if (dirty && !await confirmAction('Discard unsaved recipe edits?', 'Discard changes')) return false; setEditor(null); setPlanDirty(false); setReview(false); if (restoreFocus && !selected) requestAnimationFrame(() => editorTrigger.current?.focus()); return true }
  const closeItemEditor = async () => { if (itemDirty && !await confirmAction('Discard unsaved shopping item changes?', 'Discard changes')) return false; setItemEdit(null); return true }
  const closeGuided = async () => { if (guidedDirty && !await confirmAction('Discard unsaved recipe changes?', 'Discard changes')) return false; setGuided(null); if (!selected) requestAnimationFrame(() => editorTrigger.current?.focus()); return true }
  const readyRef = useRef<() => boolean>(() => false)
  readyRef.current = () => !!dataRef.current && !dirty && !guidedDirty && !planDirty && !itemDirty && !hasPendingItem && status === 'saved' && (!store || store.getStatus() === 'saved')
  const recoveryBlocked = () => status === 'error' || status === 'conflict' || store?.getStatus() === 'error' || store?.getStatus() === 'conflict'
  useImperativeHandle(ref, () => ({ canLeave: () => readyRef.current(), isRecoveryBlocked: recoveryBlocked, leave: async done => { if (recoveryBlocked()) { done(); return } if (await closeEditor() && await closeGuided() && await closeItemEditor()) done() }, exportData: () => { if (dataRef.current) download(dataRef.current) }, snapshot: () => dataRef.current, replace: next => update(next), retry: () => store?.retry(), hasDrafts: () => dirty || guidedDirty || planDirty || itemDirty || hasPendingItem, exportDrafts: () => downloadDrafts({ ...(dirty ? { recipeMarkdown: editor!.markdown } : {}), ...(guidedDirty ? { guidedRecipe: guided } : {}), ...(planDirty ? { cuisines: cuisineDraft } : {}), ...(dirty ? { emoji: emojiDraft } : {}), ...(hasPendingItem ? { shoppingItem: manualItem } : {}), ...(itemDirty ? { editedShoppingItem: itemEdit!.text } : {}) }) }))
  const update = (next: RecipeData) => {
    const validated = parseRecipeData(JSON.stringify(next))
    dataRef.current = validated
    setData(validated)
    const eligible = (id: string) => validated.recipes.some(recipe => recipe.id === id && !validated.meta[id]?.idea && !validated.meta[id]?.archived) && !validated.shopping?.sources?.some(source => source.id === id)
    setShoppingSelection(ids => ids.filter(eligible))
    setAppendSelection(ids => ids.filter(eligible))
    store?.update(validated)
  }
  const switchTab = async (next: typeof tab, target: typeof libraryView = 'all') => { if (editor && !await closeEditor()) return false; if (guided && !await closeGuided()) return false; setSelected(null); if (next === 'recipes') { setLibraryView(target); if (target === 'all') { setLibraryOrigin('recipes'); libraryEntry.current = null } } setTab(next); return true }
  const openLibrary = async (target: 'ideas' | 'archived') => {
    const origin = tab === 'plan' ? 'plan' : 'recipes'
    const scrollY = window.scrollY
    if (!await switchTab('recipes', target)) return
    setLibraryOrigin(origin)
    libraryEntry.current = { view: target, scrollY }
  }
  const returnFromLibrary = () => {
    const entry = libraryEntry.current
    setLibraryView('all')
    setTab(libraryOrigin)
    libraryEntry.current = null
    if (entry) requestAnimationFrame(() => { libraryButtons.current[entry.view]?.focus({ preventScroll: true }); window.scrollTo({ top: entry.scrollY, behavior: 'instant' }) })
  }
  const openGuided = (recipe?: Recipe, startImport?: 'both') => {
    const content = recipe?.content ? structuredClone(recipe.content) : emptyContent()
    const source = recipe?.source || ''
    const importText = ''
    const cuisines = (recipe ? dataRef.current?.meta[recipe.id]?.cuisines || [] : []).join(', ')
    const emoji = recipe ? dataRef.current?.meta[recipe.id]?.emoji || '' : ''
    setGuided({ id: recipe?.id || null, content, source, importText, cuisines, emoji, startImport, initial: JSON.stringify({ content, source, importText, importWarnings: recipe?.importWarnings, cuisines, emoji }), importWarnings: recipe?.importWarnings })
  }
  const convertGuided = async (recipe: Recipe) => {
    if (!await confirmAction('Create a guided draft from this Markdown? Review the extracted fields before saving. The original Markdown will be retained.', 'Create guided draft')) return
    const imported = importRecipe(recipe.markdown)
    const cuisines = (dataRef.current?.meta[recipe.id]?.cuisines || []).join(', ')
    const emoji = dataRef.current?.meta[recipe.id]?.emoji || ''
    const initial = JSON.stringify({ content: emptyContent(), source: '', importText: '', cuisines, emoji })
    setGuided({ id: recipe.id, content: imported.content, source: recipe.source || recipe.markdown, importText: '', cuisines, emoji, initial, importWarnings: imported.warnings })
  }
  const saveGuided = (asIdea = false) => {
    if (!guided || !guided.content.title.trim()) return
    const content = { ...guided.content, title: guided.content.title.trim(), fresh: guided.content.fresh.filter(s => s.trim()), pantry: guided.content.pantry.filter(s => s.trim()), steps: guided.content.steps.filter(s => s.trim()) }
    const recipe: Recipe = { id: guided.id || crypto.randomUUID(), content, markdown: contentMarkdown(content), ...(guided.source ? { source: guided.source } : {}), ...(guided.importWarnings?.length ? { importWarnings: guided.importWarnings } : {}) }
    const current = dataRef.current
    if (!current) return
    const meta = current.meta[recipe.id] || { archived: false, rotation: false }
    update({ ...current, recipes: guided.id ? current.recipes.map(r => r.id === guided.id ? recipe : r) : [...current.recipes, recipe], meta: { ...current.meta, [recipe.id]: { ...meta, idea: asIdea, rotation: asIdea ? false : meta.rotation, cuisines: parseCuisines(guided.cuisines), emoji: guided.emoji || undefined } } })
    if (!guided.id) { setTab('recipes'); recipeTrigger.current = null; setSavedRecipe({ id: recipe.id, view: asIdea ? 'ideas' : 'all' }) }
    if (asIdea && libraryView === 'all') { setLibraryOrigin('recipes'); libraryEntry.current = null }
    setLibraryView(asIdea ? 'ideas' : 'all')
    setGuided(null); setSelected(recipe.id)
  }
  const saveRecipe = () => {
    if (!editor || !data) return
    const parsed = parseMarkdown(editor.markdown)
    if (!parsed.title) { void showMessage('Add a title using # Recipe name before saving.'); return }
    const recipe = { ...data.recipes.find(r => r.id === editor.id), id: editor.id || crypto.randomUUID(), markdown: editor.markdown }
    update({ ...data, recipes: editor.id ? data.recipes.map(r => r.id === editor.id ? recipe : r) : [...data.recipes, recipe], meta: { ...data.meta, [recipe.id]: { ...(data.meta[recipe.id] || { idea: false, archived: false, rotation: false }), cuisines: parseCuisines(cuisineDraft), emoji: emojiDraft || undefined } } }); setPlanDirty(false)
    setEditor(null); setReview(false); setSelected(recipe.id); setLibraryView('all')
  }
  const beginCooking = async (recipe: Recipe, fromPlan = false, side?: Side) => {
    if (!dataRef.current) return
    if (dataRef.current.cooking && !await confirmAction('Replace the current cooking phase and discard its progress? The new phase starts at the first step.', 'Restart cooking')) return
    const current = dataRef.current
    if (!current || (!fromPlan && !current.recipes.some(item => item.id === recipe.id && JSON.stringify(item) === JSON.stringify(recipe)))) { void showMessage('The saved recipe changed. Open it again before starting cooking.'); return }
    update({ ...current, cooking: { recipe, step: 0, ...(side ? { side } : {}) } }); setTab('cooking'); setSelected(null)
  }
  const addShoppingRecipes = async (ids: string[]) => {
    const initial = dataRef.current
    if (!initial || !ids.length) return
    const eligible = (data: RecipeData, id: string) => !data.meta[id]?.archived && !data.meta[id]?.idea
    const selectedRecipes = initial.recipes.filter(r => ids.includes(r.id) && eligible(initial, r.id) && !initial.shopping?.sources?.some(source => source.id === r.id))
    if (selectedRecipes.length !== ids.length) { void showMessage('A selected recipe is no longer available. Review your selection and try again.'); return }
    const needsReview = selectedRecipes.filter(recipe => { const parsed = recipeView(recipe); return !parsed.ingredients.length || parsed.warnings.some(w => /ingredient|pantry/i.test(w)) })
    if (needsReview.length && !await confirmAction(`Some ingredients may not be extracted for: ${needsReview.map(r => parseMarkdown(r.markdown).title).join(', ')}. Compare with the full recipes. Add only recognized items?`, 'Add recognized items')) return
    const current = dataRef.current
    if (!current) return
    const latest = selectedRecipes
    if (!shoppingSelectionStillEligible(initial, current, selectedRecipes)) { void showMessage('A selected recipe or shopping list changed. Review your selection and try again.'); return }
    const items = latest.flatMap(r => { const parsed = recipeView(r); return parsed.ingredients.map(i => ({ ...i, id: crypto.randomUUID(), recipe: parsed.title, state: 'needed' as const })) })
    if (!items.length) { void showMessage('No ingredient bullets were recognized. Edit the recipes and review the Ingredients and Pantry sections first.'); return }
    const sources = current.shopping ? current.shopping.sources && [...current.shopping.sources, ...latest] : latest
    update({ ...current, shopping: { ...current.shopping, items: [...(current.shopping?.items || []), ...items], ...(sources ? { sources } : {}) } }); setShoppingSelection([]); setAppendSelection([]); closeShoppingPicker()
  }
  const changeItem = (id: string, state: ShoppingItem['state']) => { const current = dataRef.current; if (current?.shopping) update({ ...current, shopping: { ...current.shopping, items: current.shopping.items.map(item => item.id === id ? { ...item, state } : item) } }) }
  const restore = async (file?: File) => {
    if (!file || !data) return
    if (!readyRef.current()) { void showMessage('Finish recipe edits and wait for saving before restoring.'); return }
    const baseline = JSON.stringify(dataRef.current)
    const unchanged = () => readyRef.current() && JSON.stringify(dataRef.current) === baseline
    try {
      if (file.size > BACKUP_FILE_LIMIT) throw Error('Too large')
      const value = JSON.parse(await file.text()); if (value.scope !== 'recipes' || value.format !== 1) throw Error('Wrong scope')
      const next = parseRecipeData(JSON.stringify(value.data))
      if (!unchanged()) { void showMessage('Recipe data or edits changed while reading. Finish saving and try again.'); return }
      if (await confirmAction('Replace all recipe data and active recipe phases with this backup? Workouts and habits will not change.', 'Restore recipes')) {
        if (!unchanged()) { void showMessage('Recipe data or edits changed while confirming. Finish saving and try again.'); return }
        update(next); setEditor(null); setSelected(null)
      }
    } catch { void showMessage('Invalid recipe backup or backup exceeds the 200 MB file or 50 MB workspace limit. No recipe data was replaced.') }
  }
  const active = data?.recipes.find(r => r.id === selected)
  const metadata = (id: string) => data?.meta[id] || { idea: false, archived: false, rotation: false }
  const readyRecipes = data?.recipes.filter(r => !metadata(r.id).archived && !metadata(r.id).idea) || []
  const planned = readyRecipes.filter(r => metadata(r.id).rotation).map(r => r.id)
  const viewRecipes = data?.recipes.filter(r => {
    const meta = metadata(r.id)
    return tab === 'plan' ? !meta.archived && !meta.idea && meta.rotation : libraryView === 'archived' ? meta.archived : !meta.archived && (libraryView === 'ideas' ? meta.idea : !meta.idea)
  }) || []
  const cuisines = Array.from(new Set(viewRecipes.flatMap(r => metadata(r.id).cuisines || []))).sort((a, b) => a.localeCompare(b))
  const visibleRecipes = viewRecipes.filter(r => r.markdown.toLowerCase().includes(search.toLowerCase()) && (!cuisine || metadata(r.id).cuisines?.includes(cuisine)))

  const changeMeta = async (id: string, next: ReturnType<typeof metadata>) => {
    if (next.archived && !metadata(id).archived && !await confirmAction('Archive this recipe? It will leave your plan but remain available in Archived.', 'Archive recipe')) return
    const current = dataRef.current
    if (current) update({ ...current, meta: { ...current.meta, [id]: next } })
  }
  const cookingSource = data?.cooking && data.recipes.find(recipe => recipe.id === data.cooking?.recipe.id)
  const cookingNotice = !data?.cooking ? '' : !cookingSource ? 'The saved recipe was deleted. This cooking phase keeps the original copy.' : JSON.stringify(cookingSource) !== JSON.stringify(data.cooking.recipe) ? 'The saved recipe changed. This cooking phase still uses the original copy.' : ''
  const shoppingNotice = !data?.shopping ? '' : !data.shopping.sources ? 'This older shopping list does not contain source snapshots; check the saved recipes for changes.' : data.shopping.sources.some(source => { const current = data.recipes.find(recipe => recipe.id === source.id); return !current || JSON.stringify(current) !== JSON.stringify(source) }) ? 'A saved recipe changed or was deleted. This list keeps its original items and states; review the saved recipe before shopping.' : ''
  const restoreRecipeFocus = () => requestAnimationFrame(() => { const trigger = recipeTrigger.current; if (trigger?.isConnected && trigger.getClientRects().length) trigger.focus(); else listFocus.current?.focus() })
  const closeRecipe = async () => { if (planDirty && !await confirmAction('Discard unsaved cuisine changes?', 'Discard changes')) return; setPlanDirty(false); setSelected(null); restoreRecipeFocus() }
  return <>
    {status === 'saving' && <div role="status" className="habit-saving">Saving recipes…</div>}
    <div hidden={view !== 'recipes'} className="recipe-app">
      <header className="recipe-heading"><span>THE KITCHEN BOOK</span><h1>Recipe Book<span>✳</span></h1><p>Plan your shop. Cook at your pace.</p></header>
      {identity.demo && <p className="recipe-notice">Demo · Fictional example. Changes reset on refresh.</p>}
      {!data ? <div className="recipe-panel">{loadError ? <><h2>Recipes unavailable</h2><p>Could not load your recipes. Check your connection and retry. If this continues, the account service may need attention.</p><button onClick={() => setAttempt(n => n + 1)}>Retry</button></> : <p>Loading recipes…</p>}</div> : <>
        <nav className="recipe-tabs" aria-label="Recipe Book"><button aria-current={tab === 'plan' ? 'page' : undefined} onClick={() => void switchTab('plan')}>Plan</button><button aria-current={tab === 'recipes' ? 'page' : undefined} onClick={() => void switchTab('recipes')}>Recipes</button><button aria-current={tab === 'shopping' ? 'page' : undefined} onClick={() => void switchTab('shopping')}>Shopping{data.shopping ? ' •' : ''}</button><button aria-current={tab === 'cooking' ? 'page' : undefined} onClick={() => void switchTab('cooking')}>Cooking{data.cooking ? ' •' : ''}</button></nav>
          {(tab === 'plan' || tab === 'recipes') && <>
            <div className="recipe-toolbar"><label>Search recipes<input ref={listFocus} value={search} onChange={e => setSearch(e.target.value)} placeholder="Name or ingredient"/></label><button className="recipe-primary" onClick={event => { editorTrigger.current = event.currentTarget; setStartEditor(true) }}>+ Add recipe</button><div className="recipe-toolbar-filters"><ChoiceSelect label="Filter by cuisine" value={cuisine} onChange={setCuisine}><option value="">All cuisines</option>{cuisine && !cuisines.includes(cuisine) && <option value={cuisine}>{cuisine} (unavailable)</option>}{cuisines.map(tag => <option key={tag} value={tag}>{tag}</option>)}</ChoiceSelect></div>
            <div className="recipe-library-slot"><div className="recipe-library-views" role="group" aria-label="Recipe library views">{tab === 'recipes' && libraryView !== 'all' ? <button onClick={returnFromLibrary}>← {libraryOrigin === 'plan' ? 'Plan' : 'Recipes'}</button> : <><button ref={el => { libraryButtons.current.ideas = el }} className="recipe-library-secondary" onClick={() => void openLibrary('ideas')}><Lightbulb size={16} aria-hidden="true"/> Ideas</button><button ref={el => { libraryButtons.current.archived = el }} className="recipe-library-secondary" onClick={() => void openLibrary('archived')}><Archive size={16} aria-hidden="true"/> Archived</button></>}{tab === 'recipes' && libraryView !== 'all' && <h2>{libraryView === 'ideas' ? 'Ideas' : 'Archived'}</h2>}</div></div></div>
            {savedRecipe && tab === 'recipes' && libraryView === savedRecipe.view && data.recipes.some(r => r.id === savedRecipe.id) && <div className="recipe-notice"><span role="status">Recipe saved. {visibleRecipes.some(r => r.id === savedRecipe.id) ? 'Find it in this list.' : 'Current filters hide it.'}</span> {!visibleRecipes.some(r => r.id === savedRecipe.id) && <button onClick={event => { recipeTrigger.current = event.currentTarget; setSelected(savedRecipe.id) }}>Open saved recipe</button>}</div>}
            <div className="recipe-list">{visibleRecipes.map(r => {
              const p = recipeView(r)
              const meta = metadata(r.id)
              const status = meta.archived ? 'Archived' : meta.idea ? 'Idea' : meta.rotation ? 'In plan' : p.portions ? `Yield: ${p.portions}` : 'Ready'
              const emojiPrefixLength = meta.emoji ? titleEmojiPrefixLength(p.title, meta.emoji) : 0
              const displayTitle = emojiPrefixLength ? p.title.slice(emojiPrefixLength).trimStart() : p.title
              return <button className={`recipe-card ${meta.rotation ? 'is-planned' : ''}`} key={r.id} aria-label={[p.title, status, meta.cuisines?.join(' · ')].filter(Boolean).join(' ')} onClick={event => { recipeTrigger.current = event.currentTarget; setSelected(r.id) }}><span className="recipe-card-icon" aria-hidden="true">{meta.emoji || (meta.rotation ? <Check size={18}/> : '✳')}</span><span><strong>{displayTitle}</strong><small>{status}</small>{!!meta.cuisines?.length && <small>{meta.cuisines.join(' · ')}</small>}</span><span aria-hidden="true">→</span></button>
            })}{!visibleRecipes.length && (search || cuisine ? <div className="recipe-empty-filters"><p>No recipes match your filters.</p><button type="button" onClick={() => { setFilters(f => ({ ...f, [filterKey]: { search: '', cuisine: '' } })); listFocus.current?.focus() }}>Clear filters</button></div> : <p>{tab === 'plan' ? 'Your plan is empty. Open Recipes to add recipes to it.' : libraryView === 'ideas' ? 'Save an unfinished recipe as an idea to keep it here.' : libraryView === 'archived' ? 'No archived recipes.' : 'Your recipe book is empty. Add your first recipe to get started.'}</p>)}</div>
            {tab === 'plan' && (data.plan.length > 0 || data.sides.length > 0) && <p className="recipe-notice">Your earlier meal-prep snapshots and side presets are preserved in backups, but are no longer available for editing or new handoffs here. Active shopping and cooking copies remain available.</p>}
            {active && !editor && !guided && <RecipeDetail recipe={active} guidedEdit={() => void convertGuided(active)} meta={metadata(active.id)} changeMeta={meta => void changeMeta(active.id, meta)} close={() => void closeRecipe()} edit={() => { if (active.content) openGuided(active); else { setCuisineDraft((metadata(active.id).cuisines || []).join(', ')); setEmojiDraft(metadata(active.id).emoji || ''); setEditor({ id: active.id, markdown: active.markdown, original: active.markdown }) } }} start={() => void beginCooking(active)} remove={() => { void (async () => { if (await confirmAction('Delete this recipe? Plan, shopping and cooking copies will remain.', 'Delete recipe')) { update({ ...data, recipes: data.recipes.filter(r => r.id !== active.id) }); setSelected(null); restoreRecipeFocus() } })() }}/>}
          </>}
          {tab === 'shopping' && (data.shopping ? <ShoppingList items={data.shopping.items} changeItem={changeItem} manualItem={manualItem} setManualItem={setManualItem} sourceNotice={shoppingNotice} addRecipes={event => { shoppingTrigger.current = event.currentTarget; setShoppingPicker(true) }} editItem={item => setItemEdit({ id: item.id, text: item.text, original: item.text })} removeItem={item => { void (async () => { if (!await confirmAction(`Remove ${item.text} from this shopping list? The saved recipe will not change.`, 'Remove item')) return; const current = dataRef.current; if (current?.shopping) update({ ...current, shopping: { ...current.shopping, items: current.shopping.items.filter(i => i.id !== item.id) } }) })() }} addItem={() => { if (!manualItem.trim() || !data.shopping) return; update({ ...data, shopping: { ...data.shopping, items: [...data.shopping.items, { id: crypto.randomUUID(), text: manualItem.trim(), recipe: 'Added item', pantry: false, state: 'needed' }] } }); setManualItem('') }} end={() => { void (async () => { const current = dataRef.current; if (!current?.shopping) return; const remaining = current.shopping.items.filter(item => item.state === 'needed').length; const draftNotice = manualItem.trim() ? ' The unadded item text will also be discarded.' : ''; if (await confirmAction(`End shopping and clear this checklist? ${remaining} items are still marked Need.${draftNotice}`, 'End shopping')) { const latest = dataRef.current; if (latest?.shopping) update({ ...latest, shopping: null }); setManualItem(''); setShoppingSelection([]); setAppendSelection([]) } })() }}/> : <section className="recipe-panel recipe-picker"><h2>Choose a recipe</h2><ShoppingChoices recipes={readyRecipes} planned={planned} current={[]} chosen={shoppingSelection} setChosen={setShoppingSelection} add={ids => void addShoppingRecipes(ids)} initial/></section>)}
          {tab === 'cooking' && (data.cooking ? <CookingPhase side={data.cooking.side} cancel={() => { void (async () => { if (await confirmAction('Cancel cooking and discard this progress without recording a preparation?', 'Cancel cooking')) { const current = dataRef.current; if (current) update({ ...current, cooking: null }) } })() }} recipe={data.cooking.recipe} step={data.cooking.step} sourceNotice={cookingNotice} restart={cookingNotice && cookingSource ? () => void beginCooking(cookingSource, false, data.cooking?.side) : undefined} move={step => { if (data.cooking) update({ ...data, cooking: { ...data.cooking, step } }) }} finish={() => { void (async () => { if (await confirmAction('Finish this cooking phase and record this recipe as prepared today? The saved recipe will not change.', 'Finish and record')) { const current = dataRef.current; if (current?.cooking) { const id = current.cooking.recipe.id; const d = new Date(); const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; update({ ...current, cooking: null, meta: { ...current.meta, [id]: { ...(current.meta[id] || { idea: false, archived: false, rotation: false }), lastPrepared: date } } }) } } })() }}/> : <CookingPicker recipes={readyRecipes} planned={planned} start={recipe => void beginCooking(recipe)}/>)}
          {shoppingPicker && data.shopping && <ShoppingRecipePicker recipes={readyRecipes} planned={planned} current={data.shopping.sources?.map(source => source.id) || []} chosen={appendSelection} setChosen={setAppendSelection} close={closeShoppingPicker} add={ids => void addShoppingRecipes(ids)}/>}
          {itemEdit && <ShoppingItemEditor text={itemEdit.text} change={text => setItemEdit({ ...itemEdit, text })} save={() => { const current = dataRef.current; if (!current?.shopping || !itemEdit.text.trim()) return; update({ ...current, shopping: { ...current.shopping, items: current.shopping.items.map(item => item.id === itemEdit.id ? { ...item, text: itemEdit.text.trim() } : item) } }); setItemEdit(null) }} close={() => void closeItemEditor()}/>}
          {startEditor && <StartRecipe close={() => { setStartEditor(false); requestAnimationFrame(() => editorTrigger.current?.focus()) }} choose={mode => { setStartEditor(false); openGuided(undefined, mode === 'manual' ? undefined : mode) }}/>}
          {guided && <GuidedEditor draft={guided} change={setGuided} close={() => void closeGuided()} save={saveGuided}/>}
          {editor && <RecipeEditor emoji={emojiDraft} changeEmoji={setEmojiDraft} cuisines={cuisineDraft} changeCuisines={value => { setCuisineDraft(value); setPlanDirty(value !== (metadata(editor.id || '').cuisines || []).join(', ')) }} editor={editor} review={review} change={markdown => setEditor({ ...editor, markdown })} setReview={setReview} close={() => void closeEditor(true)} save={saveRecipe}/>}
      </>}
    </div>
    <div hidden={view !== 'settings'}>{data && <div className="settings-card backup-card"><h3>Recipe backup <InfoTip label="About recipe backups">Includes saved recipes, plans, side presets and active shopping and cooking phases.</InfoTip></h3><p>Unsaved recipe editor text is excluded.</p><div className="settings-actions"><button className="outline-button" onClick={() => download(data)}><ArrowDownToLine size={16} aria-hidden="true"/> Export recipes</button><button type="button" className="outline-button file-button" onClick={() => restoreInput.current?.click()}><RotateCcw size={16} aria-hidden="true"/> Restore recipes</button><input ref={restoreInput} hidden aria-label="Restore recipes" type="file" accept="application/json,.json" onChange={e => { void restore(e.target.files?.[0]); e.target.value = '' }}/></div></div>}</div>
  </>
})

function StartRecipe({ close, choose }: { close: () => void; choose: (mode: 'manual' | 'both') => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { const el = ref.current; el?.showModal(); return () => { if (el?.open) el.close() } }, [])
  return <dialog ref={ref} className="recipe-detail-dialog recipe-start-dialog" aria-labelledby="start-recipe-title" onCancel={e => { e.preventDefault(); close() }}><div className="recipe-start-heading"><h2 id="start-recipe-title">Add recipe</h2><button className="recipe-detail-close" aria-label="Close" onClick={close}>×</button></div><div className="recipe-start-options"><button aria-label="Create manually" onClick={() => choose('manual')}><strong>Create manually</strong><small>Build a recipe step by step</small></button><button aria-label="Import recipe" onClick={() => choose('both')}><strong>Import recipe</strong><small>Paste Markdown or JSON</small></button></div></dialog>
}
