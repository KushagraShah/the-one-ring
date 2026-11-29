import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { CloseButton } from '../CloseButton'
import { insightDateLabel } from './insightPeriods'
import { occurrenceKey, type OccurrenceRef } from './historySelectors'
import type { WorkoutExercise } from './WorkoutSession'
import { formatResult } from './ResultTable'
import { createPortal } from 'react-dom'
import { Sheet } from './Sheet'

export const HistoryNoticeContext = createContext('')
type Surface = { host: HTMLElement | null; active: string | null; setEntry: (id: string, paused: boolean | null) => void }
const HistorySurfaceContext = createContext<Surface | null>(null)

/** Informational history views replace workout content while preserving their mounted origins. */
export function HistorySurfaceProvider({ children }: { children: ReactNode }) {
  const [host, setHost] = useState<HTMLDivElement | null>(null)
  const [entries, setEntries] = useState<{ id: string; paused: boolean }[]>([])
  const setEntry = useRef((id: string, paused: boolean | null) => {
    setEntries(current => {
      const existing = current.find(entry => entry.id === id)
      if (paused === null) return current.filter(entry => entry.id !== id)
      if (existing) return existing.paused === paused ? current : current.map(entry => entry.id === id ? { ...entry, paused } : entry)
      return [...current, { id, paused }]
    })
  }).current
  const active = [...entries].reverse().find(entry => !entry.paused)?.id || null
  return <HistorySurfaceContext.Provider value={{ host, active, setEntry }}><div hidden={Boolean(active)}>{children}</div><div ref={setHost}/></HistorySurfaceContext.Provider>
}

/** Keep modal contents mounted while a contributing workout is being reviewed. */
export function HistoryDialog({ title, paused = false, onClose, children }: { title: string; paused?: boolean; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  const scroll = useRef(0)
  const id = useId()
  const notice = useContext(HistoryNoticeContext)
  const surface = useContext(HistorySurfaceContext)
  const opener = useRef(typeof document !== 'undefined' && document.activeElement instanceof HTMLElement ? document.activeElement : null)
  const initialScroll = useRef(typeof window !== 'undefined' ? window.scrollY : 0)
  const activated = useRef(false)
  useEffect(() => {
    if (!surface) return
    surface.setEntry(id, paused)
    return () => { surface.setEntry(id, null) }
  }, [surface?.setEntry, id])
  useEffect(() => { surface?.setEntry(id, paused) }, [surface?.setEntry, id, paused])
  useEffect(() => {
    if (surface) return
    const dialog = ref.current
    if (!dialog) return
    if (paused) { if (dialog.open) dialog.close(); return }
    // Restore outer dialogs first even though React runs child effects first.
    const show = (element: HTMLDialogElement) => {
      const parent = element.parentElement?.closest<HTMLDialogElement>('dialog[data-history-dialog]')
      if (parent && !parent.hidden) show(parent)
      if (!element.open && !element.hidden) element.showModal()
    }
    show(dialog)
    const body = dialog.querySelector('.detail-dialog-body')
    if (body) body.scrollTop = scroll.current
    return () => { if (dialog.open) dialog.close() }
  }, [paused, Boolean(surface)])
  useEffect(() => {
    if (!surface || surface.active !== id || paused || activated.current) return
    activated.current = true
    requestAnimationFrame(() => document.getElementById(`${id}-title`)?.focus({ preventScroll: true }))
  }, [surface?.active, id, paused])
  const closeSurface = () => {
    onClose()
    requestAnimationFrame(() => requestAnimationFrame(() => {
      window.scrollTo(0, initialScroll.current)
      if (opener.current?.isConnected && opener.current.getClientRects().length) opener.current.focus({ preventScroll: true })
    }))
  }
  if (surface) return surface.host ? createPortal(<section id={id} hidden={surface.active !== id || paused} className="history-surface" aria-labelledby={`${id}-title`}>
    <button className="back-link" onClick={closeSurface}>← Back</button><h2 id={`${id}-title`} tabIndex={-1}>{title}</h2>{notice && <p role="status">{notice}</p>}{children}
  </section>, surface.host) : null
  return <dialog id={id} ref={ref} hidden={paused} data-history-dialog className="detail-dialog" aria-labelledby={`${id}-title`} onCancel={event => { event.preventDefault(); onClose() }}>
    <header><h2 id={`${id}-title`} tabIndex={-1}>{title}</h2><CloseButton onClick={onClose}/></header><div className="detail-dialog-body" onScroll={event => { scroll.current = event.currentTarget.scrollTop }}>{notice && <p role="status">{notice}</p>}{children}</div>
  </dialog>
}

export function EvidenceView({ title, trigger, paused, children }: { title: string; trigger?: ReactNode; paused?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return <div className="chart-results"><button type="button" className="detail-trigger" onClick={() => setOpen(true)}>{trigger || `View records for ${title}`}<span aria-hidden="true">›</span></button>{open && <HistoryDialog title={title} paused={paused} onClose={() => setOpen(false)}>{children}</HistoryDialog>}</div>
}

export type InsightPoint = { date: string; value: number; detail?: string; exercise?: WorkoutExercise; ref?: OccurrenceRef; open?: () => void }
export type MetricRecord = { date: string; exercise: WorkoutExercise; ref?: OccurrenceRef; open?: () => void }
const legacyPointKeys = new WeakMap<WorkoutExercise, string>()
let nextPointKey = 0
export const pointKey = (point: InsightPoint) => {
  if (point.ref) return occurrenceKey(point.ref)
  if (!point.exercise) return point.date
  let key = legacyPointKeys.get(point.exercise)
  if (!key) { key = `point-${++nextPointKey}`; legacyPointKeys.set(point.exercise, key) }
  return key
}
// Leave room for the mounted chart and history while showing complete per-result evidence.
const pageSize = 10

/** The selector's complete point set remains accessible through bounded pages. */
export function InsightRecords({ points, heading, unit, onSelect, selected, paused }: { points: InsightPoint[]; heading: string; unit: string; onSelect?: (index: number) => void; selected?: number | null; paused?: boolean }) {
  const [page, setPage] = useState(0)
  const [open, setOpen] = useState(false)
  const scroll = useRef(0)
  const pages = Math.max(1, Math.ceil(points.length / pageSize))
  const current = Math.min(page, pages - 1)
  const start = current * pageSize
  const rows = points.slice().reverse().slice(start, start + pageSize)
  if (!points.length) return null
  return <div className="chart-results"><button className="text-button" onClick={() => setOpen(true)}>View {points.length} recorded values</button>{open && !paused && <Sheet title={`${heading}: recorded values`} onClose={() => setOpen(false)} scrollPosition={scroll}>
    <table className="result-table"><thead><tr><th scope="col">Date</th><th scope="col">{heading}</th><th scope="col">Result and workout</th></tr></thead><tbody>{rows.map((point, index) => {
      const key = pointKey(point)
      return <tr key={key}><td>{onSelect ? <button className="chart-point" aria-pressed={selected === points.length - start - index - 1} onClick={() => { onSelect(points.length - start - index - 1); setOpen(false) }}>{insightDateLabel(point.date)}</button> : insightDateLabel(point.date)}</td><td>{point.value} {unit}{point.detail && <small>{point.detail}</small>}</td><td>{point.exercise && <span>{point.exercise.skipped ? 'Skipped' : formatResult(point.exercise.sets, point.exercise.cardio) || 'Not completed'}</span>} {point.open ? <a href="#workout" data-occurrence={point.ref && occurrenceKey(point.ref)} data-history-focus={`${heading}-${key}`} onClick={event => { event.preventDefault(); point.open?.() }}>Workout</a> : <span>Workout link unavailable</span>}</td></tr>
    })}</tbody></table>
    {pages > 1 && <div><button className="outline-button" type="button" disabled={current === 0} onClick={() => setPage(current - 1)}>Previous page</button> <span>Page {current + 1} of {pages}</span> <button className="outline-button" type="button" disabled={current === pages - 1} onClick={() => setPage(current + 1)}>Next page</button></div>}
  </Sheet>}</div>
}
