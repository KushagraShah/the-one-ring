import { ChoiceSelect } from '../ChoiceSelect'
import { useMemo, useState } from 'react'
import type { Workout } from './WorkoutSession'
import { InfoTip } from '../InfoTip'
import { formatWorkoutDate } from './workoutDates'
import { inInsightPeriod, useInsightNow } from './insightPeriods'
import { legacyResultEligible } from './resultRules'
import { workoutHistory, occurrenceKey, type HistoryRecord, type OccurrenceRef, type createHistorySelectors } from './historySelectors'
import { EvidenceView } from './InsightRecords'
import { formatResult } from './ResultTable'

export type ActivityMetric = 'sessions' | 'days' | 'weeks' | 'results' | 'exercises'
const metricLabels: Record<ActivityMetric, string> = { sessions: 'workouts', days: 'training dates', weeks: 'active weeks', results: 'recorded results', exercises: 'distinct variants and older names' }
const metrics = Object.keys(metricLabels) as ActivityMetric[]
function weekKey(record: HistoryRecord) {
  const parsed = record.date
  if (parsed.precision === 'invalid') return ''
  const [year, month, day] = parsed.day.split('-').map(Number)
  const date = new Date(year, month - 1, day, 12)
  date.setDate(date.getDate() - (date.getDay() + 6) % 7)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function activityGroupKey(record: HistoryRecord, metric: ActivityMetric) {
  const { exercise, date, ref } = record
  return metric === 'sessions' ? ref.workoutKey : metric === 'days' ? date.precision === 'invalid' ? '' : date.day : metric === 'weeks' ? weekKey(record) : metric === 'exercises' ? exercise.exerciseId ? `id:${exercise.exerciseId}` : `legacy:${exercise.name}` : occurrenceKey(ref)
}

/** Group the exact eligible records by the unit counted by each aggregate. */
export function activityGroups(records: HistoryRecord[], metric: ActivityMetric) {
  const groups = new Map<string, { key: string; label: string; records: HistoryRecord[] }>()
  for (const record of records) {
    const { workout, exercise, date } = record
    const key = activityGroupKey(record, metric)
    const day = date.precision === 'invalid' ? workout.date : date.day
    const group = groups.get(key) || { key, label: metric === 'sessions' ? `${day} · ${workout.day}` : metric === 'days' ? day : metric === 'weeks' ? `Week beginning ${key}` : metric === 'exercises' ? `${exercise.name}${exercise.equipmentSnapshot ? ` · ${exercise.equipmentSnapshot}` : ''} · ${exercise.exerciseId ? 'exact variant' : 'older name-only records; exact variant unknown'}` : `${day} · ${exercise.name}`, records: [] }
    group.records.push(record)
    groups.set(key, group)
  }
  return [...groups.values()]
}

function summarize(records: HistoryRecord[]) {
  const dayCounts = new Map<string, number>()
  const sessions = new Set<string>(), days = new Set<string>(), weeks = new Set<string>(), exercises = new Set<string>()
  for (const record of records) {
    const session = activityGroupKey(record, 'sessions')
    if (!sessions.has(session)) dayCounts.set(record.workout.day, (dayCounts.get(record.workout.day) || 0) + 1)
    sessions.add(session); days.add(activityGroupKey(record, 'days')); weeks.add(activityGroupKey(record, 'weeks')); exercises.add(activityGroupKey(record, 'exercises'))
  }
  return { sessions: sessions.size, days: days.size, weeks: weeks.size, exercises: exercises.size, results: records.length, dayCounts: [...dayCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])) }
}

export function workoutInsights(workouts: Workout[], days: number, now = new Date(), offset = 0) {
  return summarize(workoutHistory.derived(workouts, now, legacyResultEligible).filter(record => inInsightPeriod(record.workout.date, days, now, offset)))
}

function Contributors({ records, onOpen }: { records: HistoryRecord[]; onOpen: (ref: OccurrenceRef) => void }) {
  const [page, setPage] = useState(0)
  const pages = Math.max(1, Math.ceil(records.length / 10))
  const current = Math.min(page, pages - 1)
  return <><p>{records.length} contributing {records.length === 1 ? 'result' : 'results'}</p>{records.slice(current * 10, (current + 1) * 10).map(record => <button className="evidence-row" key={occurrenceKey(record.ref)} data-occurrence={occurrenceKey(record.ref)} data-history-focus={occurrenceKey(record.ref)} onClick={() => onOpen(record.ref)}><time>{formatWorkoutDate(record.workout.date)}</time><span>{record.exercise.name} · {formatResult(record.exercise.sets, record.exercise.cardio) || 'Not completed'}{record.exercise.note && <small>{record.exercise.note}</small>}</span><span aria-hidden="true">›</span></button>)}{pages > 1 && <div><button disabled={current === 0} onClick={() => setPage(current - 1)}>Previous results</button> Page {current + 1} of {pages} <button disabled={current === pages - 1} onClick={() => setPage(current + 1)}>Next results</button></div>}</>
}

function Evidence({ title, records, metric, onOpen, paused }: { title: string; paused?: boolean; records: HistoryRecord[]; metric: ActivityMetric; onOpen: (ref: OccurrenceRef) => void }) {
  const [page, setPage] = useState(0)
  const groups = useMemo(() => activityGroups(records, metric), [records, metric])
  const pages = Math.max(1, Math.ceil(groups.length / 10))
  const current = Math.min(page, pages - 1)
  return <EvidenceView title={title} paused={paused}><p>{groups.length} {metricLabels[metric]} · {records.length} contributing results</p>{!groups.length && <p>No contributing records in this period.</p>}{groups.slice(current * 10, (current + 1) * 10).map(group => <section key={group.key}><h3>{group.label}</h3><Contributors records={group.records} onOpen={onOpen}/></section>)}{pages > 1 && <div><button disabled={current === 0} onClick={() => setPage(current - 1)}>Previous groups</button> Page {current + 1} of {pages} <button disabled={current === pages - 1} onClick={() => setPage(current + 1)}>Next groups</button></div>}</EvidenceView>
}

export function Insights({ workouts, history = workoutHistory, onOpen, paused }: { workouts: Workout[]; paused?: boolean; history?: ReturnType<typeof createHistorySelectors>; onOpen?: (ref: OccurrenceRef, days: number, offset?: number) => void }) {
  const [days, setDays] = useState(Infinity)
  const [labelPage, setLabelPage] = useState(0)
  const [evidenceChoice, setEvidenceChoice] = useState('current:sessions')
  const now = useInsightNow()
  const eligible = useMemo(() => history.derived(workouts, now, legacyResultEligible), [history, workouts, now])
  const evidence = useMemo(() => eligible.filter(record => inInsightPeriod(record.workout.date, days, now)), [eligible, days, now])
  const priorEvidence = useMemo(() => days === Infinity ? [] : eligible.filter(record => inInsightPeriod(record.workout.date, days, now, days)), [eligible, days, now])
  const result = useMemo(() => summarize(evidence), [evidence])
  const previous = useMemo(() => days === Infinity ? null : summarize(priorEvidence), [days, priorEvidence])
  const labelPages = Math.max(1, Math.ceil(result.dayCounts.length / 20))
  const currentLabelPage = Math.min(labelPage, labelPages - 1)
  return <section className="workout-insights"><div className="workout-insights-header"><div><div className="context-label">YOUR ACTIVITY</div><h2>Activity insights <InfoTip label="About activity insights">Counts use local calendar days, including today. Workouts need at least one recorded result, including older two-set records. Active weeks run Monday–Sunday. Skips, unfinished results, invalid dates and future workouts are excluded. Day names are saved labels. Older names do not establish exact variant identity.</InfoTip></h2></div></div>
    <div className="insight-summary">{metrics.map(metric => <div key={metric}><strong>{result[metric]}</strong><span>{metricLabels[metric]}</span></div>)}</div>
    {result.sessions ? <div className="insights-days"><strong>Saved day labels</strong>{result.dayCounts.slice(currentLabelPage * 20, (currentLabelPage + 1) * 20).map(([name, count]) => <div key={name}>{name || 'Unnamed'}: {count}</div>)}{labelPages > 1 && <div><button type="button" disabled={currentLabelPage === 0} onClick={() => setLabelPage(currentLabelPage - 1)}>Previous labels</button> <span>Page {currentLabelPage + 1} of {labelPages}</span> <button type="button" disabled={currentLabelPage === labelPages - 1} onClick={() => setLabelPage(currentLabelPage + 1)}>Next labels</button></div>}</div> : <p className="context-empty">No recorded results in this period.</p>}
    {previous && <div className="insights-comparison"><h3>Previous {days} days</h3>{metrics.map(metric => <div key={metric}>{previous[metric]} {metricLabels[metric]}</div>)}</div>}
    {onOpen && (() => {
      const separator = evidenceChoice.indexOf(':')
      const period = evidenceChoice.slice(0, separator), value = evidenceChoice.slice(separator + 1)
      const isPrevious = period === 'previous' && Boolean(previous)
      const isDay = period === 'day'
      const dayName = isDay ? decodeURIComponent(value) : undefined
      const metric: ActivityMetric = isDay ? 'sessions' : metrics.includes(value as ActivityMetric) ? value as ActivityMetric : 'sessions'
      const records = isDay ? evidence.filter(record => record.workout.day === dayName) : isPrevious ? priorEvidence : evidence
      const title = isDay ? `${dayName || 'Unnamed'} workouts` : isPrevious ? `Previous ${days} days: ${metricLabels[metric]}` : `Current period: ${metricLabels[metric]}`
      return <div className="insights-evidence-picker"><label>Evidence<ChoiceSelect label="Activity evidence" value={evidenceChoice} onChange={setEvidenceChoice}><optgroup label="Current period">{metrics.map(item => <option key={item} value={`current:${item}`}>{metricLabels[item]}</option>)}</optgroup>{previous && <optgroup label={`Previous ${days} days`}>{metrics.map(item => <option key={item} value={`previous:${item}`}>{metricLabels[item]}</option>)}</optgroup>}{result.dayCounts.length > 0 && <optgroup label="Saved day labels">{result.dayCounts.map(([name]) => <option key={name} value={`day:${encodeURIComponent(name)}`}>{name || 'Unnamed'}</option>)}</optgroup>}</ChoiceSelect></label><Evidence key={`${evidenceChoice}:${days}`} title={title} metric={metric} paused={paused} records={records} onOpen={ref => onOpen(ref, days, isPrevious ? days : undefined)}/></div>
    })()}
    <label className="insights-period insights-period-bottom"><span>Period</span><ChoiceSelect label="Period" value={String(days)} onChange={value => { setDays(Number(value)); setLabelPage(0); setEvidenceChoice('current:sessions') }}><option value="Infinity">All time</option><option value="28">Last 28 days</option><option value="90">Last 90 days</option><option value="365">Last 365 days</option></ChoiceSelect></label>
  </section>
}
