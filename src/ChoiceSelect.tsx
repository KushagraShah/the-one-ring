import { Children, isValidElement, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { CloseButton } from './CloseButton'

type Option = { value: string; label: string; disabled: boolean; group?: string }
type Props = { label: string; value?: string | number; onChange: (value: string) => void; children: ReactNode }
const PAGE_SIZE = 40

/** A touch- and keyboard-accessible, app-styled alternative to a native select. */
export function ChoiceSelect({ label, value, onChange, children }: Props) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const ref = useRef<HTMLDialogElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const status = useRef<HTMLParagraphElement>(null)
  const backdropPress = useRef(false)
  const titleId = useId()
  const valueId = useId()
  const options: Option[] = []
  const collect = (nodes: ReactNode, group?: string, disabled = false) => Children.forEach(nodes, node => {
    if (!isValidElement(node)) return
    const props = node.props as { value?: string | number; disabled?: boolean; label?: string; children?: ReactNode }
    if (node.type === 'optgroup') collect(props.children, props.label, disabled || Boolean(props.disabled))
    else if (node.type === 'option') {
      const text = Children.toArray(props.children).map(item => typeof item === 'string' || typeof item === 'number' ? String(item) : '').join('')
      options.push({ value: String(props.value ?? text), label: text, disabled: disabled || Boolean(props.disabled), group })
    }
  })
  collect(children)
  const visible = options.filter(option => option.label.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
  const selected = options.find(option => option.value === String(value ?? ''))
  const pages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE))
  const currentPage = Math.min(page, pages - 1)
  const start = currentPage * PAGE_SIZE
  const shown = visible.slice(start, start + PAGE_SIZE)
  useEffect(() => { const dialog = ref.current; if (!dialog || !open) return; dialog.showModal(); dialog.querySelector<HTMLInputElement>('.choice-search input')?.focus(); return () => { if (dialog.open) dialog.close() } }, [open])
  const close = () => { if (ref.current?.open) ref.current.close(); setOpen(false); trigger.current?.focus({ preventScroll: true }) }
  const changePage = (next: number) => {
    setPage(next)
    requestAnimationFrame(() => { ref.current?.querySelector('.choice-list')?.scrollTo(0, 0); status.current?.focus({ preventScroll: true }) })
  }
  const outside = (element: HTMLDialogElement, x: number, y: number) => { const rect = element.getBoundingClientRect(); return x < rect.left || x > rect.right || y < rect.top || y > rect.bottom }
  return <>
    <button ref={trigger} type="button" className="choice-trigger" aria-label={label} aria-describedby={valueId} aria-haspopup="dialog" onClick={() => {
      setQuery('')
      setPage(Math.floor((selected ? options.indexOf(selected) : 0) / PAGE_SIZE))
      setOpen(true)
    }}><span id={valueId}>{selected?.label || 'Choose'}</span><span aria-hidden="true">⌄</span></button>
    {open && <dialog ref={ref} className="choice-dialog" aria-labelledby={titleId}
      onCancel={event => { event.preventDefault(); close() }}
      onPointerDown={event => { backdropPress.current = event.target === event.currentTarget && outside(event.currentTarget, event.clientX, event.clientY) }}
      onPointerCancel={() => { backdropPress.current = false }}
      onClick={event => {
        const dismiss = backdropPress.current && event.target === event.currentTarget && outside(event.currentTarget, event.clientX, event.clientY)
        backdropPress.current = false
        if (dismiss) close()
      }}>
      <header><h2 id={titleId}>{label}</h2><CloseButton onClick={close}/></header>
      {options.length > 8 && <label className="choice-search">Filter options<input type="search" value={query} onChange={event => {
        setQuery(event.target.value); setPage(0)
        ref.current?.querySelector('.choice-list')?.scrollTo(0, 0)
      }} autoFocus/></label>}
      <div className="choice-list">
        {visible.length === 0 && <p className="choice-empty">No matching options.</p>}
        {shown.map((option, index) => <div key={`${option.value}-${start + index}`}>
          {option.group && (index === 0 || option.group !== shown[index - 1].group) && <p className="choice-group">{option.group}</p>}
          <button type="button" disabled={option.disabled} aria-pressed={option.value === String(value ?? '')} onClick={() => {
            close()
            if (option.value !== String(value ?? '')) onChange(option.value)
          }}><span>{option.label}</span>{option.value === String(value ?? '') && <span aria-hidden="true">✓</span>}</button>
        </div>)}
      </div>
      {options.length > PAGE_SIZE && <footer className="choice-pagination">
        <p ref={status} tabIndex={-1} role="status" aria-live="polite">{visible.length} {visible.length === 1 ? 'option' : 'options'} · Page {currentPage + 1} of {pages}</p>
        <div>
          <button type="button" className="outline-button" disabled={currentPage === 0} onClick={() => changePage(currentPage - 1)}>Previous page</button>
          <button type="button" className="outline-button" disabled={currentPage === pages - 1} onClick={() => changePage(currentPage + 1)}>Next page</button>
        </div>
      </footer>}
    </dialog>}
  </>
}
