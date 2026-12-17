/**
 * Timezone math for sending windows and daily caps, with no dependencies: Intl does the zone
 * conversion. Every function takes `now` explicitly so the engine can run on an injected clock.
 */

export type ZonedParts = {
  year: number
  month: number
  day: number
  /** 0 = Sunday */
  weekday: number
  /** Minutes after local midnight. */
  minute: number
}

const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }
const formatters = new Map<string, Intl.DateTimeFormat>()

function formatter(timeZone: string) {
  let f = formatters.get(timeZone)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      weekday: 'short',
      hour: 'numeric',
      minute: 'numeric',
    })
    formatters.set(timeZone, f)
  }
  return f
}

export function isValidTimeZone(tz: string) {
  try {
    formatter(tz)
    return true
  } catch {
    return false
  }
}

export function zonedParts(date: Date, timeZone: string): ZonedParts {
  const parts = Object.fromEntries(
    formatter(timeZone)
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  )
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    weekday: WEEKDAYS[parts.weekday!]!,
    minute: Number(parts.hour) * 60 + Number(parts.minute),
  }
}

/** Offset of `timeZone` from UTC at `date`, in minutes (e.g. +60 for Europe/Paris in winter). */
function offsetMinutes(date: Date, timeZone: string) {
  const p = zonedParts(date, timeZone)
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, Math.floor(p.minute / 60), p.minute % 60)
  const truncated = Math.floor(date.getTime() / 60_000) * 60_000
  return Math.round((asUtc - truncated) / 60_000)
}

/** The UTC instant of local wall-clock time `minute` on the local day containing `date`. */
export function zonedTime(date: Date, timeZone: string, minute: number): Date {
  const p = zonedParts(date, timeZone)
  const guess = Date.UTC(p.year, p.month - 1, p.day) + minute * 60_000
  // Two passes settle DST transitions.
  let t = guess - offsetMinutes(new Date(guess), timeZone) * 60_000
  t = guess - offsetMinutes(new Date(t), timeZone) * 60_000
  return new Date(t)
}

/** Start of the local day (midnight) containing `date`, as a UTC instant. */
export function startOfZonedDay(date: Date, timeZone: string): Date {
  return zonedTime(date, timeZone, 0)
}

export type SendWindow = {
  timezone: string
  sendDays: number[]
  windowStartMinute: number
  windowEndMinute: number
}

/** Whether `now` falls on a sending day, inside [start, end) in the window's timezone. */
export function isInWindow(w: SendWindow, now: Date): boolean {
  const p = zonedParts(now, w.timezone)
  return (
    w.sendDays.includes(p.weekday) &&
    p.minute >= w.windowStartMinute &&
    p.minute < w.windowEndMinute
  )
}

/** The next instant at or after `from` when the window is open. */
export function nextWindowOpen(w: SendWindow, from: Date): Date {
  if (isInWindow(w, from)) return from
  for (let d = 0; d < 8; d++) {
    const day = new Date(from.getTime() + d * 86_400_000)
    const open = zonedTime(day, w.timezone, w.windowStartMinute)
    if (open.getTime() >= from.getTime() && isInWindow(w, open)) return open
  }
  throw new Error('Sending window has no open days')
}

/** A uniformly random gap in [min, max] seconds, as milliseconds. */
export function randomGapMs(minSeconds: number, maxSeconds: number, random = Math.random) {
  const lo = Math.min(minSeconds, maxSeconds)
  const hi = Math.max(minSeconds, maxSeconds)
  return Math.round((lo + random() * (hi - lo)) * 1000)
}
