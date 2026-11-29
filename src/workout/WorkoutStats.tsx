import { ChoiceSelect } from '../ChoiceSelect'
import { useState } from 'react'
import { chartSample, chartY, inInsightPeriod, insightDateLabel, useInsightNow } from './insightPeriods'
import { parseWorkoutDate } from './workoutDates'
import { legacyResultEligible } from './resultRules'
import { InsightRecords, pointKey, type MetricRecord } from './InsightRecords'
import { InfoTip } from '../InfoTip'

/** A weight series is meaningful only for one known variant. */
export function selectWeightPoints(records: MetricRecord[], range: string, now: Date) {
  const ids = new Set(records.map(record => record.exercise.exerciseId))
  if (ids.size !== 1 || ids.has(undefined)) return []
  return records.flatMap(record => {
    const { date, exercise } = record
    if (!legacyResultEligible(exercise) || !inInsightPeriod(date, range === 'all' ? Infinity : Number(range), now)) return []
    const parsed = parseWorkoutDate(date)
    if (parsed.precision === 'invalid') return []
    const sets = exercise.sets.filter(set => set.weight.trim() !== '' && Number.isFinite(Number(set.weight)))
    const best = sets.reduce<typeof sets[number] | undefined>((current, set) => !current || Number(set.weight) > Number(current.weight) ? set : current, undefined)
    return best ? [{ ...record, time: parsed.order, value: Number(best.weight), detail: best.reps ? `${best.reps} reps` : 'Reps not recorded' }] : []
  }).sort((a, b) => a.time - b.time)
}

export function WorkoutStats({ records, selectedRange, onRangeChange, paused }: { records: MetricRecord[]; selectedRange?: string; onRangeChange?: (range: string) => void; paused?: boolean }) {
  const [localRange, setLocalRange] = useState('all')
  const range = selectedRange ?? localRange
  const [selectedKey, setSelected] = useState<string | null>(null)
  const now = useInsightNow()
  const points = selectWeightPoints(records, range, now)
  const selected = points.findIndex(point => pointKey(point) === selectedKey)
  const active = points[selected < 0 ? points.length - 1 : selected]
  let min = Infinity, max = -Infinity
  for (const point of points) { min = Math.min(min, point.value); max = Math.max(max, point.value) }
  const minTime = points[0]?.time ?? 0, maxTime = points[points.length - 1]?.time ?? 0
  const sample = chartSample(points)
  const x = (time: number) => 16 + (time - minTime) / Math.max(1, maxTime - minTime) * 288
  return <div className="progress-chart"><div className="chart-heading"><h3>Top recorded weight <InfoTip label="About recorded weight">Heaviest finite numeric set weight per result for this exact variant. Blank weights, skipped results and future records are excluded. Stored numeric values are descriptive, including legacy values.</InfoTip></h3><label>Range <ChoiceSelect label="Range" value={range} onChange={value => { setLocalRange(value); onRangeChange?.(value); setSelected(null) }}><option value="all">All time</option><option value="90">Last 90 days</option><option value="365">Last 365 days</option></ChoiceSelect></label></div>
    {active && <p>{insightDateLabel(active.date)} · <strong>{active.value} kg × {active.detail}</strong>{active.open && <a className="chart-workout-link" href="#workout" data-occurrence={active.ref && pointKey(active)} data-history-focus={`weight-selected-${pointKey(active)}`} onClick={event => { event.preventDefault(); active.open?.() }}>Workout</a>}</p>}
    {points.length >= 2 ? <><p>Recorded range: {min}–{max} kg</p><svg viewBox="0 0 320 145" role="group" aria-label="Top recorded set weight over time; complete evidence is available in the values list"><line x1="16" y1="125" x2="304" y2="125" stroke="currentColor" opacity=".25"/><polyline fill="none" stroke="var(--accent)" strokeWidth="2" points={sample.map(point => `${x(point.time)},${chartY(point.value, min, max)}`).join(' ')}/>{sample.map(point => <g key={pointKey(point)} role="button" tabIndex={0} aria-pressed={pointKey(point) === pointKey(active)} data-occurrence={point.ref && pointKey(point)} data-history-focus={`weight-point-${pointKey(point)}`} aria-label={`${insightDateLabel(point.date)}: ${point.value} kg, ${point.detail}, select result`} onClick={() => setSelected(pointKey(point))} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setSelected(pointKey(point)) } }}><circle cx={x(point.time)} cy={chartY(point.value, min, max)} r={pointKey(point) === selectedKey ? 6 : 4} fill="var(--accent)"/><circle cx={x(point.time)} cy={chartY(point.value, min, max)} r="12" fill="transparent"/></g>)}</svg><div className="chart-axis"><span>{insightDateLabel(points[0].date)}</span><span>{insightDateLabel(points[points.length - 1].date)}</span></div>{points.length > sample.length && <p>Chart samples {sample.length} of {points.length} values; the list contains all values.</p>}</> : <p className="stats-empty">{points.length ? 'One recorded weight; more are needed for a trend.' : 'No recorded weights in this period for a single known variant.'}</p>}
    <InsightRecords points={points} heading="Weight" unit="kg" paused={paused} onSelect={index => setSelected(pointKey(points[index]))} selected={selected < 0 ? points.length - 1 : selected}/>
  </div>
}
