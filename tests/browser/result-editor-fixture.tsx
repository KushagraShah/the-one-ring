import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { AppDialogProvider } from '../../src/AppDialog'
import { ResultEditor } from '../../src/workout/ResultEditor'
import type { SetEntry } from '../../src/workout/WorkoutSession'

const legacy = new URLSearchParams(window.location.search).has('legacy')
const baseline: SetEntry[] = legacy
  ? [{ weight: '20', reps: '8', done: true }, { weight: 'bodyweight', reps: 'unknown', done: true }, { weight: '0', reps: '6', done: true }]
  : [{ weight: '', reps: '8', done: true }, { weight: '0', reps: '6', done: true }]
function Fixture() {
  const [sets, setSets] = useState(baseline)
  const [note, setNote] = useState('original')
  const [result, setResult] = useState('')
  return <AppDialogProvider><ResultEditor sets={sets} baseline={legacy ? { sets: baseline } : undefined} note={note} onSets={setSets} onCardio={() => {}} onNote={setNote} onConfirm={() => setResult(JSON.stringify({ sets, note }))} onCancel={() => { setSets(baseline); setNote('original'); setResult('cancelled') }}/><output>{result}</output></AppDialogProvider>
}
createRoot(document.getElementById('root')!).render(<Fixture />)
