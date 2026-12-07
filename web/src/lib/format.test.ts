import { describe, expect, it } from 'vitest'
import { formatClock, formatDay, initials } from './format.ts'

describe('formatClock', () => {
  it('shows the time of day in 24-hour form in the given time zone', () => {
    expect(formatClock('2026-10-09T10:30:00Z', 'en-GB', 'UTC')).toBe('10:30')
    expect(formatClock('2026-10-09T10:30:00Z', 'en-GB', 'Asia/Tokyo')).toBe('19:30')
  })
  it('returns an empty string for a value that is not a date', () => {
    expect(formatClock('not a date')).toBe('')
  })
})

describe('formatDay', () => {
  it('shows year-month-day', () => {
    expect(formatDay('2026-10-07T01:00:00Z', 'UTC')).toBe('2026-10-07')
  })
  it('follows the time zone, so a late evening in UTC can already be tomorrow', () => {
    expect(formatDay('2026-10-07T23:30:00Z', 'UTC')).toBe('2026-10-07')
    expect(formatDay('2026-10-07T23:30:00Z', 'Asia/Tokyo')).toBe('2026-10-08')
  })
  it('returns an empty string for a value that is not a date', () => {
    expect(formatDay('')).toBe('')
  })
})

describe('initials', () => {
  it.each([
    ['Ben Reyes', 'BR'],
    ['aiko tanaka', 'AT'],
    ['Carla', 'C'],
    ['  Diego   Mendoza  ', 'DM'],
    ['Anna Maria Lopez', 'AM'],
    ['Łukasz Żak', 'ŁŻ'],
    ['田中 太郎', '田太'],
  ])('%j becomes %j', (name, want) => {
    expect(initials(name)).toBe(want)
  })

  it('ignores symbols and markup, so odd characters never reach the avatar', () => {
    expect(initials('<b>Ana</b> <i>Cruz')).toBe('BI')
    expect(initials('--- !!!')).toBe('?')
  })

  it('falls back to a question mark for an empty name', () => {
    expect(initials('')).toBe('?')
    expect(initials('   ')).toBe('?')
  })
})
