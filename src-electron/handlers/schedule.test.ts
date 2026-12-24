import { describe, it, expect } from 'vitest'
import { isIntervalActive, parseTime } from './schedule'
import type { ScheduleInterval } from './settings'

function interval (overrides: Partial<ScheduleInterval> = {}): ScheduleInterval {
  return {
    startTime: '07:30',
    endTime: '17:30',
    days: [1, 2, 3, 4, 5],
    module: 'DISTRESS',
    ...overrides
  }
}

function at (dayOfWeek: number, hour: number, minute = 0): Date {
  // 2024-01-07 is a Sunday (getDay() === 0); add days from there.
  const date = new Date(2024, 0, 7 + dayOfWeek, hour, minute, 0, 0)
  expect(date.getDay()).toBe(dayOfWeek)
  return date
}

describe('parseTime', () => {
  it('parses HH:MM into minutes', () => {
    expect(parseTime('07:30')).toBe(450)
    expect(parseTime('23:59')).toBe(1439)
    expect(parseTime('00:00')).toBe(0)
  })

  it('rejects malformed times', () => {
    expect(parseTime('24:00')).toBeNull()
    expect(parseTime('07:60')).toBeNull()
    expect(parseTime('7')).toBeNull()
    expect(parseTime('abc:def')).toBeNull()
  })
})

describe('isIntervalActive', () => {
  it('is active inside a same-day window on a listed day', () => {
    expect(isIntervalActive(at(1, 8), interval())).toBe(true)
    expect(isIntervalActive(at(1, 17, 29), interval())).toBe(true)
    expect(isIntervalActive(at(1, 17, 30), interval())).toBe(false)
    expect(isIntervalActive(at(1, 7, 29), interval())).toBe(false)
  })

  it('is inactive on unlisted days', () => {
    expect(isIntervalActive(at(0, 10), interval())).toBe(false)
    expect(isIntervalActive(at(6, 10), interval())).toBe(false)
  })

  it('handles overnight windows across midnight', () => {
    const night = interval({ startTime: '22:00', endTime: '06:00', days: [5] })
    expect(isIntervalActive(at(5, 23), night)).toBe(true)
    expect(isIntervalActive(at(6, 2), night)).toBe(true)
    expect(isIntervalActive(at(6, 7), night)).toBe(false)
    expect(isIntervalActive(at(4, 23), night)).toBe(false)
    expect(isIntervalActive(at(5, 2), night)).toBe(false)
  })

  it('treats start === end as active all day on listed days', () => {
    const allDay = interval({ startTime: '08:00', endTime: '08:00', days: [2] })
    expect(isIntervalActive(at(2, 0), allDay)).toBe(true)
    expect(isIntervalActive(at(2, 23), allDay)).toBe(true)
    expect(isIntervalActive(at(3, 12), allDay)).toBe(false)
  })

  it('is inactive for invalid times or empty days', () => {
    expect(isIntervalActive(at(1, 10), interval({ startTime: 'bad' }))).toBe(false)
    expect(isIntervalActive(at(1, 10), interval({ days: [] }))).toBe(false)
  })
})
