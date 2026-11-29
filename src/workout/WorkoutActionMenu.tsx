import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { MoreHorizontal } from 'lucide-react'

/** Small action list positioned against its trigger, outside clipping ancestors. */
export function WorkoutActionMenu({ label, children, iconOnly = true }: { label: string; children: ReactNode; iconOnly?: boolean }) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const [position, setPosition] = useState({ top: 0, left: 0, width: 280, maxHeight: 250, sheet: false })
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const close = (restore = true) => { setOpen(false); if (restore) requestAnimationFrame(() => trigger.current?.focus()) }
  useLayoutEffect(() => {
    if (!open) return
    const place = () => {
      const rect = trigger.current?.getBoundingClientRect()
      if (!rect) return
      const viewport = window.visualViewport
      const left = viewport?.offsetLeft || 0, top = viewport?.offsetTop || 0
      const width = Math.min(280, (viewport?.width || window.innerWidth) - 16)
      const height = viewport?.height || window.innerHeight
      const below = Math.max(0, top + height - rect.bottom - 12)
      const above = Math.max(0, rect.top - top - 12)
      const contentHeight = menu.current?.scrollHeight || 250
      const sheet = Math.max(below, above) < Math.min(contentHeight, 132)
      const maxHeight = Math.min(contentHeight, sheet ? height - 16 : Math.max(below, above))
      const menuTop = sheet ? top + height - maxHeight - 8 : below >= Math.min(contentHeight, above) ? rect.bottom + 4 : rect.top - maxHeight - 4
      setPosition({ top: Math.max(top + 8, menuTop), left: sheet ? left + ((viewport?.width || window.innerWidth) - width) / 2 : Math.max(left + 8, Math.min(rect.right - width, left + (viewport?.width || window.innerWidth) - width - 8)), width, maxHeight, sheet })
    }
    place()
    const frame = requestAnimationFrame(() => { place(); menu.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus() })
    const outside = (event: PointerEvent) => { if (!menu.current?.contains(event.target as Node) && !trigger.current?.contains(event.target as Node)) close(false) }
    const focusOutside = (event: FocusEvent) => { if (!menu.current?.contains(event.target as Node) && event.target !== trigger.current) close(false) }
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); close(); return }
      if (event.key === 'Tab') {
        // Return to the trigger's document position before the browser advances focus.
        trigger.current?.focus(); setOpen(false); return
      }
      if (!menu.current?.contains(document.activeElement)) return
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
      const items = Array.from(menu.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') || [])
      if (!items.length) return
      event.preventDefault()
      const index = items.indexOf(document.activeElement as HTMLButtonElement)
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
      items[next].focus()
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', focusOutside)
    document.addEventListener('keydown', key)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    window.visualViewport?.addEventListener('resize', place)
    window.visualViewport?.addEventListener('scroll', place)
    return () => { cancelAnimationFrame(frame); document.removeEventListener('pointerdown', outside); document.removeEventListener('focusin', focusOutside); document.removeEventListener('keydown', key); window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); window.visualViewport?.removeEventListener('resize', place); window.visualViewport?.removeEventListener('scroll', place) }
  }, [open])
  return <><button ref={trigger} id={`${id}-trigger`} type="button" className={`outline-button workout-menu-trigger${iconOnly ? ' workout-menu-icon' : ''}`} aria-label={label} title={iconOnly ? label : undefined} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined} onKeyDown={event => { if (event.key === 'ArrowDown') { event.preventDefault(); setOpen(true) } }} onClick={() => setOpen(value => !value)}>{iconOnly ? <MoreHorizontal size={20} aria-hidden="true"/> : label}</button>{open && createPortal(<div ref={menu} id={id} role="menu" aria-labelledby={`${id}-trigger`} className={`workout-action-menu${position.sheet ? ' workout-action-menu-sheet' : ''}`} style={{ top: position.top, left: position.left, width: position.width, maxHeight: position.maxHeight }} onClick={event => { const button = (event.target as HTMLElement).closest('button'); if (button && !button.disabled) { setOpen(false); if (document.activeElement === button) trigger.current?.focus({ preventScroll: true }) } }}>{children}</div>, trigger.current?.closest('dialog[open]') || document.body)}</>
}
