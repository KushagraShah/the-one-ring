import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { CloseButton } from '../CloseButton'
import { insightDateLabel } from './insightPeriods'
import { occurrenceKey, type OccurrenceRef } from './historySelectors'
import type { WorkoutExercise } from './WorkoutSession'
import { RecordedEvidence } from './WorkoutReview'

export const HistoryNoticeContext = createContext('')

/** Keep modal contents mounted while a contributing workout is being reviewed. */
export function HistoryDialog({ title, paused = false, onClose, children }: { title: string; paused?: boolean; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  const scroll = useRef(0)
  const id = useId()
  const notice = useContext(HistoryNoticeContext)
  useEffect(() => {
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
  }, [paused])
  return <dialog id={id} ref={ref} hidden={paused} data-history-dialog className="detail-dialog" aria-labelledby={`${id}-title`} onCancel={event => { event.preventDefault(); onClose() }}>
    <header><h2 id={`${id}-title`} tabIndex={-1}>{title}</h2><CloseButton onClick={onClose}/></header><div className="detail-dialog-body" onScroll={event => { scroll.current = event.currentTarget.scrollTop }}>{notice && <p role="status">{notice}</p>}{children}</div>
  </dialog>
}

export function EvidenceView({ title, trigger, paused, children }: { title: string; trigger?: ReactNode; paused?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return <div className="chart-results"><button type="button" className="detail-trigger" aria-haspopup="dialog" onClick={() => setOpen(true)}>{trigger || `View evidence for ${title}`}<span aria-hidden="true">›</span></button>{open && <HistoryDialog title={title} paused={paused} onClose={() => setOpen(false)}>{children}</HistoryDialog>}</div>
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
  const pages = Math.max(1, Math.ceil(points.length / pageSize))
  const current = Math.min(page, pages - 1)
  const start = current * pageSize
  const rows = points.slice().reverse().slice(start, start + pageSize)
  return <EvidenceView title={`${heading}: recorded values`} trigger={`View ${points.length} recorded values`} paused={paused}>
    <table className="result-table"><thead><tr><th scope="col">Date</th><th scope="col">{heading}</th><th scope="col">Result and evidence</th></tr></thead><tbody>{rows.map((point, index) => {
      const key = pointKey(point)
      return <tr key={key}><td>{onSelect ? <button className="chart-point" aria-pressed={selected === points.length - start - index - 1} onClick={() => onSelect(points.length - start - index - 1)}>{insightDateLabel(point.date)}</button> : insightDateLabel(point.date)}</td><td>{point.value} {unit}{point.detail && <small>{point.detail}</small>}</td><td>{point.exercise && <RecordedEvidence exercise={point.exercise}/>} {point.open ? <button type="button" data-occurrence={point.ref && occurrenceKey(point.ref)} data-history-focus={`${heading}-${key}`} onClick={point.open}>Open result</button> : <span>Workout link unavailable</span>}</td></tr>
    })}</tbody></table>
    {pages > 1 && <div><button className="outline-button" type="button" disabled={current === 0} onClick={() => setPage(current - 1)}>Previous page</button> <span>Page {current + 1} of {pages}</span> <button className="outline-button" type="button" disabled={current === pages - 1} onClick={() => setPage(current + 1)}>Next page</button></div>}
  </EvidenceView>
}
