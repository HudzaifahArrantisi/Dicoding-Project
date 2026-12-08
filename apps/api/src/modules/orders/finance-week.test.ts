import { describe, expect, it } from "bun:test";
import { getWibCalendarWeekWindow, getWibMonthCalendarWeeks } from "./finance-week";

describe("getWibMonthCalendarWeeks & getWibCalendarWeekWindow", () => {
  it("aligns December 2026 (Dec 1 = Tuesday) to true Monday–Sunday calendar weeks", () => {
    const weeks = getWibMonthCalendarWeeks(2026, 12);
    expect(weeks.map((w) => [w.week, w.startDay, w.endDay])).toEqual([
      [1, 1, 6],   // Selasa–Minggu
      [2, 7, 13],  // Senin–Minggu
      [3, 14, 20], // Senin–Minggu
      [4, 21, 27], // Senin–Minggu
      [5, 28, 31], // Senin–Kamis
    ]);
  });

  it("computes Week 1 (1–6) and Week 2 (7–13) in December 2026 WIB", () => {
    const w1 = getWibCalendarWeekWindow(Date.parse("2026-12-02T10:00:00+07:00"));
    expect(w1.month).toBe("2026-12");
    expect(w1.week).toBe(1);
    expect(w1.startDay).toBe(1);
    expect(w1.endDay).toBe(6);
    expect(w1.startDate).toBe("2026-12-01");
    expect(w1.endDate).toBe("2026-12-06");
    expect(w1.startIso).toBe("2026-12-01T00:00:00+07:00");
    expect(w1.endExclusiveIso).toBe("2026-12-07T00:00:00+07:00");
    expect(w1.todayDay).toBe(2);

    // Senin 7 Des & Selasa 8 Des berada di Minggu 2 (7–13)
    const w2Mon = getWibCalendarWeekWindow(Date.parse("2026-12-07T08:00:00+07:00"));
    expect(w2Mon.week).toBe(2);
    expect(w2Mon.startDate).toBe("2026-12-07");
    expect(w2Mon.endDate).toBe("2026-12-13");
    expect(w2Mon.endExclusiveIso).toBe("2026-12-14T00:00:00+07:00");

    const w2Tue = getWibCalendarWeekWindow(Date.parse("2026-12-08T15:30:00+07:00"));
    expect(w2Tue.week).toBe(2);
    expect(w2Tue.todayDay).toBe(8);
  });

  it("handles end-of-month rollover (Dec 28–31 -> Jan 1 and Nov 30 -> Dec 1)", () => {
    const decW5 = getWibCalendarWeekWindow(Date.parse("2026-12-28T08:00:00+07:00"));
    expect(decW5.week).toBe(5);
    expect(decW5.startDate).toBe("2026-12-28");
    expect(decW5.endDate).toBe("2026-12-31");
    expect(decW5.endExclusiveIso).toBe("2027-01-01T00:00:00+07:00");

    // November 2026: 1 Nov = Minggu -> Minggu 1 (1), Minggu 2 (2–8), ..., Minggu 6 (30)
    const novW6 = getWibCalendarWeekWindow(Date.parse("2026-11-30T22:00:00+07:00"));
    expect(novW6.week).toBe(6);
    expect(novW6.startDate).toBe("2026-11-30");
    expect(novW6.endDate).toBe("2026-11-30");
    expect(novW6.endExclusiveIso).toBe("2026-12-01T00:00:00+07:00");
  });

  it("respects Asia/Jakarta (UTC+7) midnight boundary", () => {
    // 2026-11-30T17:00:00Z === 2026-12-01T00:00:00+07:00 -> already Week 1 of December WIB
    const win = getWibCalendarWeekWindow(Date.parse("2026-11-30T17:00:00Z"));
    expect(win.month).toBe("2026-12");
    expect(win.week).toBe(1);
    expect(win.startDate).toBe("2026-12-01");
    expect(win.endDate).toBe("2026-12-06");
  });
});
