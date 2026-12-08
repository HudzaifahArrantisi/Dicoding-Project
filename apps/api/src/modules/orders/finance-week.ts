export interface WibCalendarMonthWeek {
  week: number;
  startDay: number;
  endDay: number;
  startDate: string;
  endDate: string;
  startIso: string;
  endExclusiveIso: string;
}

export interface WibCalendarWeekWindow extends WibCalendarMonthWeek {
  month: string;
  monthLabel: string;
  todayDay: number;
}

/**
 * Membagi satu bulan kalender ke pekan Senin–Minggu sesuai kalender tahunan,
 * dipotong pada batas bulan (tanggal 1 s/d hari terakhir bulan).
 * Contoh Desember 2026 (1 Des = Selasa):
 * - Minggu 1: 1–6 (Selasa–Minggu)
 * - Minggu 2: 7–13 (Senin–Minggu)
 * - Minggu 3: 14–20 (Senin–Minggu)
 * - Minggu 4: 21–27 (Senin–Minggu)
 * - Minggu 5: 28–31 (Senin–Kamis)
 */
export function getWibMonthCalendarWeeks(
  year: number,
  monthNumber: number,
): WibCalendarMonthWeek[] {
  const month = `${year}-${String(monthNumber).padStart(2, "0")}`;
  const nextYear = monthNumber === 12 ? year + 1 : year;
  const nextMonthNumber = monthNumber === 12 ? 1 : monthNumber + 1;
  const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();

  // ISO day of week untuk tanggal 1: Senin = 1, Selasa = 2, ..., Minggu = 7
  const firstDayDow = new Date(Date.UTC(year, monthNumber - 1, 1)).getUTCDay();
  const firstDayIsoDow = firstDayDow === 0 ? 7 : firstDayDow;

  const weeks: WibCalendarMonthWeek[] = [];
  let week = 1;
  let startDay = 1;

  while (startDay <= lastDay) {
    const endDay =
      week === 1
        ? Math.min(lastDay, 1 + (7 - firstDayIsoDow))
        : Math.min(lastDay, startDay + 6);

    const startDate = `${month}-${String(startDay).padStart(2, "0")}`;
    const endDate = `${month}-${String(endDay).padStart(2, "0")}`;
    const startIso = `${startDate}T00:00:00+07:00`;
    const endExclusiveIso =
      endDay >= lastDay
        ? `${nextYear}-${String(nextMonthNumber).padStart(2, "0")}-01T00:00:00+07:00`
        : `${month}-${String(endDay + 1).padStart(2, "0")}T00:00:00+07:00`;

    weeks.push({
      week,
      startDay,
      endDay,
      startDate,
      endDate,
      startIso,
      endExclusiveIso,
    });

    startDay = endDay + 1;
    week += 1;
  }

  return weeks;
}

export function getWibCalendarWeekWindow(nowMs: number = Date.now()): WibCalendarWeekWindow {
  const nowWib = new Date(nowMs + 7 * 60 * 60 * 1000);
  const year = nowWib.getUTCFullYear();
  const monthNumber = nowWib.getUTCMonth() + 1;
  const todayDay = nowWib.getUTCDate();
  const month = `${year}-${String(monthNumber).padStart(2, "0")}`;

  const weeks = getWibMonthCalendarWeeks(year, monthNumber);
  const activeWeek =
    weeks.find((entry) => todayDay >= entry.startDay && todayDay <= entry.endDay) ??
    weeks[weeks.length - 1]!;

  const monthLabel = new Intl.DateTimeFormat("id-ID", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, monthNumber - 1, 1)));

  return {
    ...activeWeek,
    month,
    monthLabel,
    todayDay,
  };
}
