import { expect, test } from "bun:test";
import { needsQueryRewrite, normalizeAssistantQuery, rewriteMitraQuery } from "./query-rewrite";
import { requestedHistoricalDays, requestedHistoricalMonths } from "./historical-consumption";
import type { SessionTurn } from "./session-memory";

const previous: SessionTurn = {
  id: "turn-1", message: "Berapa stok Basreng?", reply: "Stok cabang 100 pcs.",
  intent: "own_stock", source: "llm", feedback: null, created_at: new Date(),
};

test("penulisan ulang hanya dipanggil untuk rujukan yang bergantung pada riwayat", async () => {
  expect(needsQueryRewrite("berapa stok di gudang saya?", [])).toBe(false);
  expect(needsQueryRewrite("berapa stok di gudang saya?", [previous])).toBe(true);
  expect(needsQueryRewrite("berapa stok pusat Basreng?", [previous])).toBe(false);
  expect(await rewriteMitraQuery("berapa stok di gudang saya?", [], "")).toBe("berapa stok di gudang saya?");
});

test("normalizeAssistantQuery menangani typo, singkatan, dan kata menyambung untuk parser tanggal & bulan", () => {
  const refNow = new Date("2026-12-06T01:48:00+07:00");

  expect(normalizeAssistantQuery("brp omzt sy tgl 1 sm 3 des?")).toBe("berapa omset saya tanggal 1 dan 3 des?");
  expect(requestedHistoricalDays("brp omzt sy tgl 1 sm 3 des?", refNow)).toEqual(["2026-12-01", "2026-12-03"]);

  expect(normalizeAssistantQuery("rekapomsetbulanlalu sm bln ini brp")).toBe("rekap omset bulan lalu dan bulan ini berapa");
  expect(requestedHistoricalMonths("rekapomsetbulanlalu sm bln ini brp", refNow)).toEqual(["2026-11", "2026-12"]);

  expect(normalizeAssistantQuery("totalkn pndptn okt-des")).toBe("totalkan pendapatan okt sampai des");
  expect(requestedHistoricalMonths("totalkn pndptn okt-des", refNow)).toEqual(["2026-10", "2026-11", "2026-12"]);

  expect(normalizeAssistantQuery("stksaya yg krtis apa aj skrg")).toBe("stok saya yang kritis apa aj sekarang");
  expect(requestedHistoricalMonths("total omset januari sampai desember 2026", refNow).length).toBe(12);
});
