export interface WeekProgressInfo {
  startDay: number
  endDay: number
  todayDay: number
  dayInWeek: number
  totalDays: number
  dayProgressLabel: string
  elapsedRangeLabel: string
}

/** Return today's day-of-month (1–31) in WIB (UTC+7). */
export function getTodayDayWib(nowMs: number = Date.now()): number {
  return new Date(nowMs + 7 * 60 * 60 * 1000).getUTCDate()
}

/** Compute the elapsed day progress within a calendar week window (e.g. "Hari ke-4 dari 7"). */
export function getWeekProgressInfo(
  startDate: string,
  endDate: string,
  todayDay?: number,
): WeekProgressInfo {
  const startDay = Number(startDate.slice(8))
  const endDay = Number(endDate.slice(8))
  const resolvedToday = todayDay ?? getTodayDayWib()
  const totalDays = Math.max(endDay - startDay + 1, 1)
  const effectiveToday = Math.min(Math.max(resolvedToday, startDay), endDay)
  const dayInWeek = effectiveToday - startDay + 1

  return {
    startDay,
    endDay,
    todayDay: effectiveToday,
    dayInWeek,
    totalDays,
    dayProgressLabel: `Hari ke-${dayInWeek} dari ${totalDays}`,
    elapsedRangeLabel: effectiveToday === startDay ? `tgl ${startDay}` : `${startDay}–${effectiveToday}`,
  }
}
