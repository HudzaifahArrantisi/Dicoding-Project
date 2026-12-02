import { describe, expect, it } from "bun:test";
import { getWibCalendarWeekWindow } from "./finance-week";

describe("getWibCalendarWeekWindow", () => {
  it("computes Week 1 (1–7) in December 2026 WIB", () => {
    const win = getWibCalendarWeekWindow(Date.parse("2026-12-02T10:00:00+07:00"));
    expect(win.month).toBe("2026-12");
    expect(win.week).toBe(1);
    expect(win.startDay).toBe(1);
    expect(win.endDay).toBe(7);
    expect(win.startDate).toBe("2026-12-01");
    expect(win.endDate).toBe("2026-12-07");
    expect(win.startIso).toBe("2026-12-01T00:00:00+07:00");
    expect(win.endExclusiveIso).toBe("2026-12-08T00:00:00+07:00");
    expect(win.todayDay).toBe(2);
  });

  it("computes Week 2 (8–14) and Week 3 (15–21)", () => {
    const w2 = getWibCalendarWeekWindow(Date.parse("2026-12-10T15:30:00+07:00"));
    expect(w2.week).toBe(2);
    expect(w2.startDate).toBe("2026-12-08");
    expect(w2.endDate).toBe("2026-12-14");
    expect(w2.endExclusiveIso).toBe("2026-12-15T00:00:00+07:00");

    const w3 = getWibCalendarWeekWindow(Date.parse("2026-12-21T23:59:59+07:00"));
    expect(w3.week).toBe(3);
    expect(w3.startDate).toBe("2026-12-15");
    expect(w3.endDate).toBe("2026-12-21");
    expect(w3.endExclusiveIso).toBe("2026-12-22T00:00:00+07:00");
  });

  it("computes Week 4 (22–end of month) and handles December->January rollover", () => {
    const decW4 = getWibCalendarWeekWindow(Date.parse("2026-12-28T08:00:00+07:00"));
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
  });
});
