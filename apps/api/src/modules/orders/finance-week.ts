export interface WibCalendarWeekWindow {
  month: string;
  monthLabel: string;
  week: 1 | 2 | 3 | 4;
  startDay: number;
  endDay: number;
  startDate: string;
  endDate: string;
  startIso: string;
  endExclusiveIso: string;
  todayDay: number;
}

export function getWibCalendarWeekWindow(nowMs: number = Date.now()): WibCalendarWeekWindow {
  const nowWib = new Date(nowMs + 7 * 60 * 60 * 1000);
  const year = nowWib.getUTCFullYear();
  const monthNumber = nowWib.getUTCMonth() + 1;
  const todayDay = nowWib.getUTCDate();
  const month = `${year}-${String(monthNumber).padStart(2, "0")}`;

  const nextYear = monthNumber === 12 ? year + 1 : year;
  const nextMonthNumber = monthNumber === 12 ? 1 : monthNumber + 1;
  const lastDay = new Date(Date.UTC(nextYear, nextMonthNumber - 1, 0)).getUTCDate();

  const week: 1 | 2 | 3 | 4 =
    todayDay <= 7 ? 1 : todayDay <= 14 ? 2 : todayDay <= 21 ? 3 : 4;
  const startDay = week === 1 ? 1 : week === 2 ? 8 : week === 3 ? 15 : 22;
  const endDay = week === 1 ? 7 : week === 2 ? 14 : week === 3 ? 21 : lastDay;

  const startDate = `${month}-${String(startDay).padStart(2, "0")}`;
  const endDate = `${month}-${String(endDay).padStart(2, "0")}`;
  const startIso = `${startDate}T00:00:00+07:00`;
  const endExclusiveIso =
    week === 4
      ? `${nextYear}-${String(nextMonthNumber).padStart(2, "0")}-01T00:00:00+07:00`
      : `${month}-${String(endDay + 1).padStart(2, "0")}T00:00:00+07:00`;

  const monthLabel = new Intl.DateTimeFormat("id-ID", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, monthNumber - 1, 1)));

  return {
    month,
    monthLabel,
    week,
    startDay,
    endDay,
    startDate,
    endDate,
    startIso,
    endExclusiveIso,
    todayDay,
  };
}
