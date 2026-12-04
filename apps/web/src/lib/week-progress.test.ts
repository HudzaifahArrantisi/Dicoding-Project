import { describe, expect, it } from 'bun:test'
import { getWeekProgressInfo } from './week-progress'

describe('getWeekProgressInfo', () => {
  it('computes day 4 of 7 in week 1 (1–7 Dec on Dec 4)', () => {
    const info = getWeekProgressInfo('2026-12-01', '2026-12-07', 4)
    expect(info.startDay).toBe(1)
    expect(info.endDay).toBe(7)
    expect(info.todayDay).toBe(4)
    expect(info.dayInWeek).toBe(4)
    expect(info.totalDays).toBe(7)
    expect(info.dayProgressLabel).toBe('Hari ke-4 dari 7')
    expect(info.elapsedRangeLabel).toBe('1–4')
  })

  it('handles day 1 of a week cleanly', () => {
    const info = getWeekProgressInfo('2026-12-01', '2026-12-07', 1)
    expect(info.dayInWeek).toBe(1)
    expect(info.dayProgressLabel).toBe('Hari ke-1 dari 7')
    expect(info.elapsedRangeLabel).toBe('tgl 1')
  })

  it('handles week 4 with 10 days (22–31 Dec on Dec 25)', () => {
    const info = getWeekProgressInfo('2026-12-22', '2026-12-31', 25)
    expect(info.dayInWeek).toBe(4)
    expect(info.totalDays).toBe(10)
    expect(info.dayProgressLabel).toBe('Hari ke-4 dari 10')
    expect(info.elapsedRangeLabel).toBe('22–25')
  })
})
