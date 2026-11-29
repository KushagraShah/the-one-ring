import { useMemo } from 'react'
import type { Workout } from './WorkoutSession'
import { InfoTip } from '../InfoTip'
import { inInsightPeriod, useInsightNow } from './insightPeriods'
import { legacyResultEligible } from './resultRules'
import { workoutHistory, occurrenceKey, type HistoryRecord, type OccurrenceRef, type createHistorySelectors } from './historySelectors'

export type ActivityMetric = 'sessions' | 'days' | 'weeks' | 'results' | 'exercises'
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

export function Insights({ workouts, history = workoutHistory, days = 28, offset = 0 }: { workouts: Workout[]; days?: number; offset?: number; paused?: boolean; history?: ReturnType<typeof createHistorySelectors>; onOpen?: (ref: OccurrenceRef, days: number, offset?: number) => void }) {
  const now = useInsightNow()
  const eligible = useMemo(() => history.derived(workouts, now, legacyResultEligible), [history, workouts, now])
  const evidence = useMemo(() => eligible.filter(record => inInsightPeriod(record.workout.date, days, now, offset)), [eligible, days, now, offset])
  const priorEvidence = useMemo(() => days === Infinity ? [] : eligible.filter(record => inInsightPeriod(record.workout.date, days, now, offset + days)), [eligible, days, now, offset])
  const result = useMemo(() => summarize(evidence), [evidence])
  const previous = useMemo(() => days === Infinity ? null : summarize(priorEvidence), [days, priorEvidence])
  return <section className="activity-summary" aria-label="Training summary"><p><strong>{result.sessions} workouts with results</strong>{previous && <span> · {previous.sessions} in preceding {days} days</span>}<InfoTip label="About training summary">Counts require a completed result. Skips, unfinished results, invalid dates and future workouts remain in the database but do not count as training. Weeks run Monday–Sunday.</InfoTip></p><p className="history-count">{result.days} training dates · {result.weeks} active weeks</p></section>
}
