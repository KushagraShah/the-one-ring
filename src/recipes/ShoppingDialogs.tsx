import { useEffect, useRef, useState } from 'react'
import { recipeView, type Recipe } from './model'

function ShoppingWindow({ title, close, children }: { title: string; close: () => void; children: React.ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { const element = dialog.current; if (!element) return; element.showModal(); heading.current?.focus(); return () => { if (element.open) element.close() } }, [])
  return <dialog ref={dialog} className="recipe-detail-dialog shopping-dialog" aria-labelledby="shopping-window-title" onCancel={event => { event.preventDefault(); close() }}>
    <div className="recipe-detail-shell"><header className="recipe-detail-top"><span>SHOPPING</span><button type="button" className="recipe-detail-close" aria-label="Close shopping window" onClick={close}>×</button></header>
      <div className="recipe-detail-body"><section className="recipe-panel"><h2 ref={heading} id="shopping-window-title" tabIndex={-1}>{title}</h2>{children}</section></div>
    </div>
  </dialog>
}

export function ShoppingChoices({ recipes, planned, current, chosen, setChosen, add, initial = false }: { recipes: Recipe[]; planned: string[]; current: string[]; chosen: string[]; setChosen: (ids: string[]) => void; add: (ids: string[]) => void; initial?: boolean }) {
  const [view, setView] = useState<'plan' | 'other'>('plan')
  const visible = recipes.filter(recipe => chosen.includes(recipe.id) || (view === 'plan' ? planned.includes(recipe.id) : !planned.includes(recipe.id)))
  return <><div className="recipe-library-views" role="group" aria-label="Recipe choices"><button aria-pressed={view === 'plan'} onClick={() => setView('plan')}>Plan</button><button aria-pressed={view === 'other'} onClick={() => setView('other')}>Other ready recipes</button></div>{visible.map(recipe => <label className="recipe-select" key={recipe.id}><input type="checkbox" disabled={current.includes(recipe.id)} checked={current.includes(recipe.id) || chosen.includes(recipe.id)} onChange={event => setChosen(event.target.checked ? [...chosen, recipe.id] : chosen.filter(id => id !== recipe.id))}/><span>{recipeView(recipe).title}{current.includes(recipe.id) ? ' · Already added' : ''}{chosen.includes(recipe.id) && (view === 'other' ? planned.includes(recipe.id) : !planned.includes(recipe.id)) && <small className="recipe-select-origin">{planned.includes(recipe.id) ? 'In plan' : 'Outside plan'}</small>}</span></label>)}{view === 'plan' && !planned.length && recipes.some(recipe => !planned.includes(recipe.id)) && <p>No planned recipes. Choose the Other ready recipes tab.</p>}{!visible.length && !(view === 'plan' && recipes.length) && <p>No {view === 'plan' ? 'planned' : 'other ready'} recipes.</p>}<div className="recipe-actions"><button className="recipe-primary" disabled={!chosen.length} onClick={() => add(chosen)}>{initial ? 'Start shopping' : 'Add selected recipes'}{chosen.length ? ` (${chosen.length})` : ''}</button></div></>
}
export function ShoppingRecipePicker({ recipes, planned, current, chosen, setChosen, close, add }: { recipes: Recipe[]; planned: string[]; current: string[]; chosen: string[]; setChosen: (ids: string[]) => void; close: () => void; add: (ids: string[]) => void }) {
  return <ShoppingWindow title="Add recipes to shopping" close={close}><ShoppingChoices recipes={recipes} planned={planned} current={current} chosen={chosen} setChosen={setChosen} add={add}/></ShoppingWindow>
}

export function ShoppingItemEditor({ text, change, save, close }: { text: string; change: (text: string) => void; save: () => void; close: () => void }) {
  return <ShoppingWindow title="Edit shopping item" close={close}><p>Changes apply only to this shopping list, not the saved recipe.</p><label>Shopping item<input value={text} onChange={event => change(event.target.value)}/></label><div className="recipe-actions"><button className="recipe-primary" disabled={!text.trim()} onClick={save}>Save item</button><button onClick={close}>Cancel</button></div></ShoppingWindow>
}
