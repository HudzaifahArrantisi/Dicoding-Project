import { expect, test } from "bun:test";
import { addSessionTurn, buildConversationContext, endSession, extractUserGoals, getSession, sessionKey, summarizeSession } from "./session-memory";

function turn(id: string, message: string, reply = "Jawaban") {
  return { id, message, reply, intent: null, source: "llm" as const, feedback: null, created_at: new Date() };
}

test("memori sesi terpisah per mitra dan berakhir tanpa menghapus sesi lain", () => {
  const first = sessionKey("mitra-a", "user-a");
  const second = sessionKey("mitra-b", "user-b");
  addSessionTurn(first, turn("1", "Saya ingin memantau stok setiap pagi"));
  addSessionTurn(second, turn("2", "Bagaimana status kiriman saya?"));
  expect(getSession(first).map((item) => item.id)).toEqual(["1"]);
  expect(endSession(first)).toHaveLength(1);
  expect(getSession(first)).toEqual([]);
  expect(getSession(second)).toHaveLength(1);
  endSession(second);
});

test("konteks aktif terbatas dan ringkasan tujuan mengabaikan sapaan", () => {
  const key = sessionKey("mitra-c", "user-c");
  addSessionTurn(key, turn("1", "halo"));
  addSessionTurn(key, turn("2", "Saya ingin cek restock Basreng Daun Jeruk", "Bisa saya bantu cek."));
  const turns = getSession(key);
  expect(buildConversationContext(turns)).toContain("Asisten: Bisa saya bantu cek.");
  expect(extractUserGoals(turns)).toContain("Saya ingin cek restock Basreng Daun Jeruk");
  expect(extractUserGoals(turns)).not.toContain("halo");
  endSession(key);
});

test("ringkasan sesi disimpan tanpa menunggu 9Router", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (() => { throw new Error("9Router tidak boleh dipanggil saat menutup sesi"); }) as unknown as typeof fetch;
  try {
    const summary = await summarizeSession([turn("1", "Saya ingin memantau stok Basreng Daun Jeruk")], "Preferensi sebelumnya");
    expect(summary).toContain("Saya ingin memantau stok Basreng Daun Jeruk");
    expect(summary).toContain("Preferensi sebelumnya");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("setelah lima pasangan, empat pesan tertua dipadatkan dan enam pesan tetap aktif", async () => {
  const key = sessionKey("mitra-memory", "user-memory", "session-one");
  let evicted = [] as ReturnType<typeof getSession>;
  for (let index = 1; index <= 5; index++) evicted = addSessionTurn(key, turn(String(index), `Topik ${index}`, `Jawaban ${index}`));
  expect(evicted.map((item) => item.id)).toEqual(["1", "2"]);
  expect(getSession(key).map((item) => item.id)).toEqual(["3", "4", "5"]);
  expect(await summarizeSession(evicted, "Ringkasan awal")).toContain("Topik 1");
  expect(await summarizeSession(evicted, "Ringkasan awal")).toContain("Jawaban 2");
  expect(getSession(sessionKey("mitra-memory", "user-memory", "session-two"))).toEqual([]);
  endSession(key);
});

test("summarizeSession membersihkan blok tool, tabel mentah, markdown, duplikat, dan balasan gangguan AI", async () => {
  const result = await summarizeSession(
    [
      turn("1", "berapa total stok saya pada tanggal 10?", "Maaf, layanan AI kami sedang mengalami gangguan sistem, coba lagi nanti"),
      turn(
        "2",
        "buatkan pdf laporan omset november dan desember",
        "Laporan PDF omset November–Desember 2026 siap: total **Rp 49.922.500** (**1.950 pcs**).\n\n| Bulan | Omset |\n|---|---|\n| Nov | Rp 38.980.000 |\n\n```tool:pdf_export\n{\"title\":\"Laporan\"}\n```",
      ),
      turn("3", "buatkan pdf laporan omset november dan desember", "Duplikat tidak boleh masuk"),
    ],
    "",
  );
  expect(result).not.toContain("gangguan sistem");
  expect(result).not.toContain("```tool:pdf_export");
  expect(result).not.toContain("|---|");
  expect(result).not.toContain("**");
  expect(result).not.toContain("Duplikat");
  expect(result).toContain("Rp 49.922.500");
});
