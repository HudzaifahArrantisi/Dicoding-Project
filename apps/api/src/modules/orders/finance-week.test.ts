import { describe, expect, it } from "bun:test";
import { getWibCalendarWeekWindow, getWibMonthCalendarWeeks } from "./finance-week";

describe("getWibMonthCalendarWeeks & getWibCalendarWeekWindow", () => {
  it("divides November 2026 (30 days) into 4 weeks: 1–7, 8–14, 15–21, 22–30 (9 days)", () => {
    const weeks = getWibMonthCalendarWeeks(2026, 11);
    expect(weeks.map((w) => [w.week, w.startDay, w.endDay])).toEqual([
      [1, 1, 7],   // Minggu–Sabtu (7 hari)
      [2, 8, 14],  // Minggu–Sabtu (7 hari)
      [3, 15, 21], // Minggu–Sabtu (7 hari)
      [4, 22, 30], // Minggu–Senin (9 hari)
    ]);
  });

  it("divides December 2026 (31 days) into 4 weeks: 1–7, 8–14, 15–21, 22–31 (10 days)", () => {
    const weeks = getWibMonthCalendarWeeks(2026, 12);
    expect(weeks.map((w) => [w.week, w.startDay, w.endDay])).toEqual([
      [1, 1, 7],   // Selasa–Senin (7 hari)
      [2, 8, 14],  // Selasa–Senin (7 hari)
      [3, 15, 21], // Selasa–Senin (7 hari)
      [4, 22, 31], // Selasa–Kamis (10 hari)
    ]);
  });

  it("handles February (28 days and leap year 29 days) in 4 weeks", () => {
    expect(getWibMonthCalendarWeeks(2026, 2).map((w) => [w.week, w.startDay, w.endDay])).toEqual([
      [1, 1, 7],
      [2, 8, 14],
      [3, 15, 21],
      [4, 22, 28],
    ]);
    expect(getWibMonthCalendarWeeks(2028, 2).map((w) => [w.week, w.startDay, w.endDay])).toEqual([
      [1, 1, 7],
      [2, 8, 14],
      [3, 15, 21],
      [4, 22, 29],
    ]);
  });

  it("computes Week 1 (1–7) and Week 2 (8–14) in December 2026 WIB", () => {
    const w1 = getWibCalendarWeekWindow(Date.parse("2026-12-07T10:00:00+07:00"));
    expect(w1.month).toBe("2026-12");
    expect(w1.week).toBe(1);
    expect(w1.startDay).toBe(1);
    expect(w1.endDay).toBe(7);
    expect(w1.startDate).toBe("2026-12-01");
    expect(w1.endDate).toBe("2026-12-07");
    expect(w1.startIso).toBe("2026-12-01T00:00:00+07:00");
    expect(w1.endExclusiveIso).toBe("2026-12-08T00:00:00+07:00");
    expect(w1.todayDay).toBe(7);

    const w2 = getWibCalendarWeekWindow(Date.parse("2026-12-08T08:00:00+07:00"));
    expect(w2.week).toBe(2);
    expect(w2.startDate).toBe("2026-12-08");
    expect(w2.endDate).toBe("2026-12-14");
    expect(w2.endExclusiveIso).toBe("2026-12-15T00:00:00+07:00");
  });

  it("handles end-of-month rollover (Dec 22–31 -> Jan 1 and Nov 22–30 -> Dec 1)", () => {
    const decW4 = getWibCalendarWeekWindow(Date.parse("2026-12-31T08:00:00+07:00"));
    expect(decW4.week).toBe(4);
    expect(decW4.startDate).toBe("2026-12-22");
    expect(decW4.endDate).toBe("2026-12-31");
    expect(decW4.endExclusiveIso).toBe("2027-01-01T00:00:00+07:00");

    const novW4 = getWibCalendarWeekWindow(Date.parse("2026-11-30T22:00:00+07:00"));
    expect(novW4.week).toBe(4);
    expect(novW4.startDate).toBe("2026-11-22");
    expect(novW4.endDate).toBe("2026-11-30");
    expect(novW4.endExclusiveIso).toBe("2026-12-01T00:00:00+07:00");
  });

  it("respects Asia/Jakarta (UTC+7) midnight boundary", () => {
    // 2026-11-30T17:00:00Z === 2026-12-01T00:00:00+07:00 -> already Week 1 of December WIB
    const win = getWibCalendarWeekWindow(Date.parse("2026-11-30T17:00:00Z"));
    expect(win.month).toBe("2026-12");
    expect(win.week).toBe(1);
    expect(win.startDate).toBe("2026-12-01");
    expect(win.endDate).toBe("2026-12-07");
  });
});
