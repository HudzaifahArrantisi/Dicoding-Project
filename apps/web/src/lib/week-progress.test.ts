import { describe, expect, it } from 'bun:test'
import { formatWeekCalendarRange, getWeekProgressInfo } from './week-progress'

describe('getWeekProgressInfo', () => {
  it('computes day 4 of 6 in Dec 2026 week 1 (1–6 Dec on Dec 4)', () => {
    const info = getWeekProgressInfo('2026-12-01', '2026-12-06', 4)
    expect(info.startDay).toBe(1)
    expect(info.endDay).toBe(6)
    expect(info.todayDay).toBe(4)
    expect(info.dayInWeek).toBe(4)
    expect(info.totalDays).toBe(6)
    expect(info.dayProgressLabel).toBe('Hari ke-4 dari 6')
    expect(info.elapsedRangeLabel).toBe('1–4')
  })

  it('computes day 2 of 7 in Dec 2026 week 2 (7–13 Dec on Dec 8)', () => {
    const info = getWeekProgressInfo('2026-12-07', '2026-12-13', 8)
    expect(info.dayInWeek).toBe(2)
    expect(info.totalDays).toBe(7)
    expect(info.dayProgressLabel).toBe('Hari ke-2 dari 7')
    expect(info.elapsedRangeLabel).toBe('7–8')
  })

  it('handles single-day week cleanly (Nov 1, 2026)', () => {
    const info = getWeekProgressInfo('2026-11-01', '2026-11-01', 1)
    expect(info.dayInWeek).toBe(1)
    expect(info.totalDays).toBe(1)
    expect(info.dayProgressLabel).toBe('Hari ke-1 dari 1')
    expect(info.elapsedRangeLabel).toBe('tgl 1')
  })

  it('formats calendar week ranges with Indonesian weekday names', () => {
    expect(formatWeekCalendarRange('2026-12-01', '2026-12-06')).toBe('1–6 (Sel–Min)')
    expect(formatWeekCalendarRange('2026-12-07', '2026-12-13')).toBe('7–13 (Sen–Min)')
    expect(formatWeekCalendarRange('2026-12-28', '2026-12-31')).toBe('28–31 (Sen–Kam)')
    expect(formatWeekCalendarRange('2026-11-01', '2026-11-01')).toBe('1 (Min)')
  })
})
