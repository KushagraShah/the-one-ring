import { ChoiceSelect } from '../ChoiceSelect'
import { useState } from 'react'
import { chartSample, chartY, inInsightPeriod, insightDateLabel, useInsightNow } from './insightPeriods'
import { parseWorkoutDate } from './workoutDates'
import { legacyResultEligible } from './resultRules'
import { InsightRecords, pointKey, type MetricRecord } from './InsightRecords'
import { InfoTip } from '../InfoTip'

const fields = { duration: 'Duration (min)', speed: 'Speed (km/h)', incline: 'Incline (degrees)' } as const
export function selectCardioPoints(records: MetricRecord[], metric: keyof typeof fields, range: string, now: Date) {
  const ids = new Set(records.map(record => record.exercise.exerciseId))
  if (ids.size !== 1 || ids.has(undefined)) return []
  return records.flatMap(record => {
    const { date, exercise } = record
    const value = exercise.cardio?.[metric]
    if (!exercise.cardio?.done || !legacyResultEligible(exercise) || value === undefined || !value.trim() || !Number.isFinite(Number(value)) || !inInsightPeriod(date, range === 'all' ? Infinity : Number(range), now)) return []
    const parsed = parseWorkoutDate(date)
    return parsed.precision === 'invalid' ? [] : [{ ...record, time: parsed.order, value: Number(value) }]
  }).sort((a, b) => a.time - b.time)
}

export function CardioInsights({ records, selectedRange, onRangeChange, paused }: { records: MetricRecord[]; selectedRange?: string; onRangeChange?: (range: string) => void; paused?: boolean }) {
  const [metric, setMetric] = useState<keyof typeof fields>('duration')
  const [localRange, setLocalRange] = useState('all')
  const [selectedKey, setSelected] = useState<string | null>(null)
  const range = selectedRange ?? localRange
  const now = useInsightNow()
  const points = selectCardioPoints(records, metric, range, now)
  const selected = points.findIndex(point => pointKey(point) === selectedKey)
  const active = points[selected < 0 ? points.length - 1 : selected]
  let min = Infinity, max = -Infinity
  for (const point of points) { min = Math.min(min, point.value); max = Math.max(max, point.value) }
  const minTime = points[0]?.time ?? 0, maxTime = points[points.length - 1]?.time ?? 0
  const x = (time: number) => 16 + (time - minTime) / Math.max(1, maxTime - minTime) * 288
  const sample = chartSample(points)
  return <div className="cardio-insights"><div className="chart-heading"><label>Cardio metric <ChoiceSelect label="Cardio metric" value={metric} onChange={value => { setMetric(value as keyof typeof fields); setSelected(null) }}>{Object.entries(fields).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</ChoiceSelect></label><label>Range <ChoiceSelect label="Range" value={range} onChange={value => { setLocalRange(value); onRangeChange?.(value); setSelected(null) }}><option value="all">All time</option><option value="90">Last 90 days</option><option value="365">Last 365 days</option></ChoiceSelect></label><InfoTip label="About cardio trends">Finite recorded values for this exact variant. Blank values, unfinished cardio, skipped results and future records are excluded. No distance is inferred.</InfoTip></div>
    {active && <p>{insightDateLabel(active.date)}: {active.value} · {fields[metric]}{active.open && <a className="chart-workout-link" href="#workout" data-occurrence={active.ref && pointKey(active)} data-history-focus={`${metric}-selected-${pointKey(active)}`} onClick={event => { event.preventDefault(); active.open?.() }}>Workout</a>}</p>}
    {points.length >= 2 ? <><svg viewBox="0 0 320 145" role="group" aria-label={`${fields[metric]} over time; complete evidence is available in the values list`}><polyline fill="none" stroke="var(--accent)" strokeWidth="2" points={sample.map(point => `${x(point.time)},${chartY(point.value, min, max)}`).join(' ')}/>{sample.map(point => <g key={pointKey(point)} role="button" tabIndex={0} aria-pressed={pointKey(point) === pointKey(active)} data-occurrence={point.ref && pointKey(point)} data-history-focus={`${metric}-point-${pointKey(point)}`} aria-label={`${insightDateLabel(point.date)}: ${point.value} ${fields[metric]}, select result`} onClick={() => setSelected(pointKey(point))} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setSelected(pointKey(point)) } }}><circle cx={x(point.time)} cy={chartY(point.value, min, max)} r={pointKey(point) === selectedKey ? 6 : 4} fill="var(--accent)"/><circle cx={x(point.time)} cy={chartY(point.value, min, max)} r="12" fill="transparent"/></g>)}</svg><div className="chart-axis"><span>{insightDateLabel(points[0].date)}</span><span>{insightDateLabel(points[points.length - 1].date)}</span></div>{points.length > sample.length && <p>Chart samples {sample.length} of {points.length} values; the list contains all values.</p>}</> : <p>{points.length ? 'One recorded value; more are needed for a trend.' : 'No values recorded for this metric in this period for a single known variant.'}</p>}
    <InsightRecords key={metric} points={points} heading={fields[metric]} unit="" paused={paused} onSelect={index => setSelected(pointKey(points[index]))} selected={selected < 0 ? points.length - 1 : selected}/>
  </div>
}
