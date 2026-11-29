import { useRef, useState } from 'react'
import type { Exercise } from './ExerciseLibrary'
import { Sheet } from './Sheet'
import { classificationLabel, exerciseMatches } from './classification'

export function ExercisePicker({ exercises, onChoose, onClose }: { exercises: Exercise[]; onChoose: (id: string) => void; onClose: () => void }) {
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const heading = useRef<HTMLParagraphElement>(null)
  const matches = exercises.filter(item => item.id && exerciseMatches(item, query)).sort((a, b) => a.name.localeCompare(b.name))
  const pages = Math.max(1, Math.ceil(matches.length / 40))
  const currentPage = Math.min(page, pages - 1)
  const changePage = (next: number) => { setPage(next); requestAnimationFrame(() => heading.current?.focus()) }
  return <Sheet title="Choose an exercise" onClose={onClose}><label className="picker-search">Search<input autoFocus type="search" value={query} onChange={event => { setQuery(event.target.value); setPage(0) }} placeholder="Search all exercise facets"/></label><p ref={heading} tabIndex={-1} className="picker-count">{matches.length} exercises · Page {currentPage + 1} of {pages}</p><div className="picker-list">{matches.slice(currentPage * 40, (currentPage + 1) * 40).map(item => <button className="sheet-row" key={item.id} onClick={() => onChoose(item.id!)}><span>{item.name}<small>Equipment: {item.classification?.equipment || 'Unclassified'} · Muscle: {classificationLabel(item, 'muscle')} · Family: {item.classification?.familyName || 'Unclassified'}{item.archived ? ' · Archived' : ''}</small></span><span aria-hidden="true">›</span></button>)}{!matches.length && <p>{exercises.length ? 'No exercises match. Try another search.' : 'No exercises available yet.'}</p>}</div>{pages > 1 && <div className="library-actions"><button className="outline-button" disabled={currentPage === 0} onClick={() => changePage(currentPage - 1)}>Previous page</button><button className="outline-button" disabled={currentPage === pages - 1} onClick={() => changePage(currentPage + 1)}>Next page</button></div>}</Sheet>
}
