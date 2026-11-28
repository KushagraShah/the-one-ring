import { useEffect, useState } from 'react'
import { isAsOf, localDay, parseWorkoutDate } from './workoutDates'

/** Inclusive local-calendar range, with an exact as-of cutoff for timestamps. */
export function inInsightPeriod(source: string, days: number, now: Date, offset = 0): boolean {
  const date = parseWorkoutDate(source)
  if (date.precision === 'invalid' || !isAsOf(date, now)) return false
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1 - offset)
  const start = days === Infinity ? null : new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1 - offset - days)
  return date.day < localDay(end) && (!start || date.day >= localDay(start))
}

/** Refresh the observation instant at local midnight and when the page returns. */
export function useInsightNow(): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const refresh = () => {
      const current = new Date()
      setNow(current)
      clearTimeout(timer)
      const midnight = new Date(current.getFullYear(), current.getMonth(), current.getDate() + 1)
      timer = setTimeout(refresh, midnight.getTime() - current.getTime() + 50)
    }
    const onVisibility = () => { if (document.visibilityState === 'visible') refresh() }
    refresh()
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('focus', refresh)
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', onVisibility); window.removeEventListener('focus', refresh) }
  }, [])
  return now
}

export function insightDateLabel(source: string): string {
  const date = parseWorkoutDate(source)
  return date.precision === 'invalid' ? source : new Date(date.order).toLocaleDateString()
}

/** Bound interactive geometry, retaining both endpoints; complete evidence is paged separately. */
export function chartSample<T>(points: readonly T[], max = 25): T[] {
  if (points.length <= max) return [...points]
  return Array.from({ length: max }, (_, i) => points[Math.round(i * (points.length - 1) / (max - 1))])
}

export function chartY(value: number, min: number, max: number): number {
  const scale = Math.max(Math.abs(min), Math.abs(max), 1)
  const low = min / scale, high = max / scale
  return high === low ? 72 : 122 - ((value / scale - low) / (high - low)) * 100
}
