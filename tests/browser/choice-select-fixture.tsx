import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ChoiceSelect } from '../../src/ChoiceSelect'
import '../../src/style.css'

function Fixture() {
  const [value, setValue] = useState('299')
  const [changes, setChanges] = useState(0)
  return <main style={{ padding: 24 }}>
    <ChoiceSelect label="Grouped choices" value={value} onChange={next => { setValue(next); setChanges(count => count + 1) }}>
      <optgroup label="First group">{Array.from({ length: 45 }, (_, index) => <option key={index} value={index} disabled={index === 41}>Choice {index}</option>)}</optgroup>
      <optgroup label="Second group">{Array.from({ length: 255 }, (_, index) => <option key={index + 45} value={index + 45}>Choice {index + 45}</option>)}</optgroup>
      <optgroup label="Unavailable group" disabled><option value="disabled-group">Unavailable choice</option></optgroup>
    </ChoiceSelect>
    <output aria-label="Selected value">{value}</output>
    <output aria-label="Change count">{changes}</output>
    <ChoiceSelect label="Small choices" value="one" onChange={() => setChanges(count => count + 1)}><option value="one">One</option><option value="two" disabled>Two</option></ChoiceSelect>
  </main>
}

createRoot(document.getElementById('root')!).render(<Fixture />)
