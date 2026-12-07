// Small display helpers. They only format; none of them decides anything.

// "18:30": a clock time in the user's own time zone (the optional arguments exist so
// the tests do not depend on the machine they run on).
export function formatClock(iso: string, locale?: string, timeZone?: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hour12: false, timeZone }).format(date)
}

// "2026-10-07": a calendar day, always year-month-day so it sorts and reads the same everywhere.
export function formatDay(iso: string, timeZone?: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone }).format(date)
}

// "BR" for "Ben Reyes": the first letter of the first two words, for the avatar circle.
// Only letters and digits count, so a name with markup or symbols cannot put odd
// characters in the circle.
export function initials(name: string): string {
  const letters = name
    .split(/\s+/)
    .map((word) => word.match(/[\p{L}\p{N}]/u)?.[0] ?? '')
    .filter(Boolean)
    .slice(0, 2)
    .join('')
  return letters ? letters.toUpperCase() : '?'
}
