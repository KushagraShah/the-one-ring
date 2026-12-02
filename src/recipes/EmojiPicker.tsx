import { useEffect, useRef, useState } from 'react'
import { isRecipeEmoji } from './emoji'

const foods = [['🍝', 'Spaghetti'], ['🍜', 'Noodles'], ['🍛', 'Curry'], ['🍲', 'Stew'], ['🥗', 'Salad'], ['🍕', 'Pizza'], ['🌮', 'Taco'], ['🥪', 'Sandwich'], ['🍚', 'Rice'], ['🍄', 'Mushroom'], ['🥘', 'Paella'], ['🧀', 'Cheese']]

export function EmojiPicker({ value, change }: { value: string; change: (value: string) => void }) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(value)
  const [error, setError] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  useEffect(() => { const el = dialog.current; if (open && el) { el.showModal(); return () => { if (el.open) el.close() } } }, [open])
  const close = () => { setOpen(false); requestAnimationFrame(() => trigger.current?.focus()) }
  return <><button type="button" ref={trigger} className="recipe-emoji-trigger" aria-label="Choose recipe emoji" onClick={() => { setDraft(value); setError(false); setOpen(true) }}>{value || '＋'}</button>
    {open && <dialog ref={dialog} className="recipe-emoji-dialog" aria-labelledby="recipe-emoji-title" onCancel={e => { e.preventDefault(); e.stopPropagation(); close() }}>
      <h2 id="recipe-emoji-title">Recipe emoji</h2>
      <div className="recipe-emoji-grid">{foods.map(([emoji, name]) => <button type="button" key={emoji} aria-label={name} aria-pressed={draft === emoji} onClick={() => { setDraft(emoji); setError(false) }}>{emoji}</button>)}</div>
      <label>Or enter an emoji<input autoFocus value={draft} aria-invalid={error} aria-describedby={error ? 'recipe-emoji-error' : undefined} onChange={e => { setDraft(e.target.value); setError(false) }}/></label>
      {error && <p id="recipe-emoji-error" role="alert">Enter one emoji, or clear the field.</p>}
      <div className="recipe-actions"><button type="button" onClick={() => { setDraft(''); setError(false) }}>Clear</button><button type="button" onClick={close}>Cancel</button><button type="button" className="recipe-primary" onClick={() => { if (draft && !isRecipeEmoji(draft)) { setError(true); return } change(draft); close() }}>Apply</button></div>
    </dialog>}</>
}
