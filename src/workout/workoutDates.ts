/** A date-only value is a local calendar day, not an invented UTC instant. */
export type WorkoutDate =
  | { precision: 'day'; source: string; day: string; order: number }
  | { precision: 'instant'; source: string; day: string; order: number }
  | { precision: 'invalid'; source: string }

export function localDay(date: Date): string {
  if (!Number.isFinite(date.getTime())) throw new RangeError('Invalid observation date')
  return `${String(date.getFullYear()).padStart(4, '0')}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

/** Capture the training day before a later timezone change can reinterpret the start. */
export function sessionStartDates(now: Date): { startedAt: string; trainingDate: string } {
  return { startedAt: now.toISOString(), trainingDate: localDay(now) }
}

/** Legacy starts use the current local calendar; malformed starts are never copied to history. */
export function sessionFinishDates(session: { trainingDate?: string; startedAt?: string }, now: Date): { date: string; startedAt?: string; finishedAt: string } {
  const captured = typeof session.trainingDate === 'string' ? parseWorkoutDate(session.trainingDate) : undefined
  const started = typeof session.startedAt === 'string' ? parseWorkoutDate(session.startedAt) : undefined
  return {
    date: captured?.precision === 'day' ? captured.day : started?.precision === 'instant' ? started.day : localDay(now),
    ...(started?.precision === 'instant' ? { startedAt: session.startedAt } : {}),
    finishedAt: now.toISOString(),
  }
}

function validCalendarDate(year: number, month: number, day: number): boolean {
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  return month >= 1 && month <= 12 && day >= 1 && day <= days[month - 1]
}

export function parseWorkoutDate(source: string): WorkoutDate {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(source)
  if (match) {
    const year = Number(match[1]), month = Number(match[2]), day = Number(match[3])
    if (!validCalendarDate(year, month, day)) return { precision: 'invalid', source }
    // setFullYear avoids Date's special handling of years 0–99.
    const date = new Date(0)
    date.setFullYear(year, month - 1, day)
    date.setHours(0, 0, 0, 0)
    // Local start of day is only a sorting anchor; precision remains 'day'.
    return { precision: 'day', source, day: source, order: date.getTime() }
  }
  // Date.parse normalizes invalid days, so validate the source before converting its offset.
  const timestamp = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?(Z|[+-]\d{2}(?::?\d{2})?)?$/.exec(source)
  if (!timestamp) return { precision: 'invalid', source }
  const [, y, m, d, h, min, sec = '0', fraction = '', zone] = timestamp
  const hour = Number(h), minute = Number(min), second = Number(sec)
  const offset = zone && zone !== 'Z' ? /^([+-])(\d{2})(?::?(\d{2}))?$/.exec(zone) : null
  if (!validCalendarDate(Number(y), Number(m), Number(d)) || minute > 59 || second > 59 ||
      hour > 24 || (hour === 24 && (minute !== 0 || second !== 0 || /[1-9]/.test(fraction))) ||
      (offset && (Number(offset[2]) > 23 || Number(offset[3] || '0') > 59))) return { precision: 'invalid', source }
  const parseable = offset ? source.slice(0, -zone!.length) + `${offset[1]}${offset[2]}:${offset[3] || '00'}` : source
  const order = Date.parse(parseable)
  if (!Number.isFinite(order)) return { precision: 'invalid', source }
  return { precision: 'instant', source, day: localDay(new Date(order)), order }
}

/** Instants use the precise cutoff; day-only values use its inclusive local day. */
export function isAsOf(date: WorkoutDate, cutoff: Date): boolean {
  const day = localDay(cutoff)
  return date.precision === 'day' ? date.day <= day : date.precision === 'instant' && date.order <= cutoff.getTime()
}

/** Format date-only records as local calendar dates, without inventing a time. */
export function formatWorkoutDate(source: string, includeTime = false): string {
  const date = parseWorkoutDate(source)
  if (date.precision === 'invalid') return source
  return new Date(date.order).toLocaleString(undefined, {
    dateStyle: 'medium',
    ...(includeTime && date.precision === 'instant' ? { timeStyle: 'short' } : {}),
  })
}
