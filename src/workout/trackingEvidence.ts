import type { Exercise } from './ExerciseLibrary'
import type { MetricRecord } from './InsightRecords'
import { legacyResultEligible } from './resultRules'
import { inInsightPeriod } from './insightPeriods'

/** Tracking comes from authored tracking type and saved payloads, never taxonomy or names. */
export function trackingEvidence(exercise: Exercise | undefined, records: MetricRecord[], now = new Date()) {
  const eligible = records.filter(record => legacyResultEligible(record.exercise) && inInsightPeriod(record.date, Infinity, now))
  const hasStrength = eligible.some(record => record.exercise.sets.length > 0)
  const hasCardio = eligible.some(record => record.exercise.cardio?.done)
  return { strength: hasStrength || exercise?.kind === 'strength', cardio: hasCardio || exercise?.kind === 'cardio', mixed: hasStrength && hasCardio }
}
