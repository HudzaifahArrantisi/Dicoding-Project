import { expect, test } from "bun:test";
import { computePartnerYearlySummary, type MitraContext } from "./context";
import type { ModelResult } from "./model";
import { buildMitraRagFacts, buildMitraRagPrompt, isGroundedLlmReply } from "./rag-prompt";
import { getWibRolling7DayWindow } from "../orders/finance-week";
import { requestedHistoricalDays } from "./historical-consumption";
import type { CompanyKnowledge } from "./company-knowledge";

const context = {
  partner: { name: "Toko A", type: "kafe", type_other: null, pic_name: "Sari", pic_phone: null, address: null, province_name: null, regency_name: "Bandung", district_name: null, village_name: null },
  stocks: [{
    partner_id: "p1", partner_name: "Toko A", partner_type: "kafe", product_id: "b1", product_name: "Basreng Daun Jeruk",
    current_qty: 8, par_level: 50, central_stock: 90, sold_7d: 35, sold_prev_7d: 0, sold_30d: 35,
    report_count: 7, critical_count: 1, requested_30d: 0, approved_30d: 0, has_active_order: true, updated_at: new Date(),
  }],
  orders: [{ id: "o1", order_no: "PO-TEST-123", status: "dalam_pengiriman", created_at: new Date(), admin_note: null, items: [{ product_name: "Basreng Daun Jeruk", qty_requested: 12, qty_approved: 10 }] }],
  logs: [], weeklyFacts: null,
} as MitraContext;
const model: ModelResult = { available: true, predictions: [{ product_id: "b1", label: "urgent_restock", confidence: 0.91 }] };

test("harga normal dan omzet chat mengikuti log keluar, bukan harga B2B", () => {
  const priced = { ...context, stocks: [
    { ...context.stocks[0], sold_7d: 1 },
    { ...context.stocks[0], product_id: "s1", product_name: "Seblak Jadul Instan", sold_7d: 1 },
  ] } as MitraContext;
  const facts = buildMitraRagFacts(priced, model);
  expect(facts.operational_facts.stocks.map((stock) => stock.unit_price)).toEqual([25_000, 27_500]);
  expect(facts.operational_facts.totals.total_omzet_7d).toBe(52_500);
  expect(isGroundedLlmReply("Harga Basreng Rp15.000/pcs.", priced, model, undefined, undefined, "berapa harga Basreng?")).toBe(false);
});

test("prompt memakai fakta mitra dan model tanpa batas stok tetap", () => {
  const prompt = buildMitraRagPrompt(context, model, "restock");
  expect(prompt).toContain('"current_stock":8');
  expect(prompt).toContain('"model_risk_prediction":"urgent_restock"');
  expect(prompt).toContain('"order_no":"PO-TEST-123"');
  expect(prompt).toContain("Stok toko tidak memiliki batas maksimum tetap");
  expect(prompt).not.toContain("40 pcs");
});

test("memori percakapan dipisah dari fakta operasional terbaru", () => {
  const prompt = buildMitraRagPrompt(context, model, "restock", { summary: "Mitra ingin memantau produk ini", recent: "Mitra: Bagaimana dengan itu?" });
  expect(prompt).toContain("MEMORI_PERCAKAPAN");
  expect(prompt).toContain("bukan bukti angka stok");
  expect(prompt).toContain("Mitra: Bagaimana dengan itu?");
});

test("jawaban LLM dengan angka atau PO di luar fakta ditolak", () => {
  expect(isGroundedLlmReply("Basreng Daun Jeruk tersisa 8 pcs. Pesanan PO-TEST-123 sedang dalam pengiriman.", context, model)).toBe(true);
  expect(isGroundedLlmReply("Basreng Daun Jeruk tersisa 99 pcs.", context, model)).toBe(false);
  expect(isGroundedLlmReply("Pesanan PO-KARANGAN-999 sedang dikirim.", context, model)).toBe(false);
  expect(isGroundedLlmReply("Basreng baru tersisa 8 pcs.", context, model)).toBe(true);
  expect(isGroundedLlmReply("Basreng tersisa 90 pcs di gudang saya.", context, model, undefined, undefined, "berapa stok gudang saya?")).toBe(false);
  expect(isGroundedLlmReply("Basreng Daun Jeruk: sisa stok 90 pcs di toko.", context, model)).toBe(false);
  expect(isGroundedLlmReply("PO-TEST-123 sudah selesai.", context, model)).toBe(false);
  expect(isGroundedLlmReply("Stok Basreng Daun Jeruk aman.", context, model)).toBe(false);
  expect(isGroundedLlmReply("Saya sudah membuat pesanan untuk toko Anda.", context, model)).toBe(false);
});

test("produk di luar empat nama resmi tidak masuk konteks RAG", () => {
  const mixed = { ...context, stocks: [...context.stocks, { ...context.stocks[0], product_id: "x", product_name: "Produk Lain" }] } as MitraContext;
  const prompt = buildMitraRagPrompt(mixed, model);
  expect(prompt).not.toContain("Produk Lain");
});

test("prompt memuat identitas resmi model daisuki.pkl", () => {
  const prompt = buildMitraRagPrompt(context, model);
  expect(prompt).toContain('"artifact":"daisuki.pkl"');
  expect(prompt).toContain('"algorithm":"Multinomial Naive Bayes"');
  expect(prompt).toContain("Daisuki AI Assistant");
});

test("prompt menjaga kewenangan dan akses mitra lain sambil menerima pertanyaan umum", () => {
  const prompt = buildMitraRagPrompt(context, model);
  expect(prompt).toContain("percakapan umum yang aman");
  expect(prompt).toContain("GUARDRAILS_POLICY");
  expect(prompt).toContain("central_stock_available");
  expect(prompt).toContain("Anda baca-saja");
  expect(prompt).toContain("jangan mengungkap identitas atau data cabang lain");
  expect(isGroundedLlmReply("FAKTA_JSON berisi data internal", context, model)).toBe(false);
});

test("fakta perusahaan boleh dikutip tanpa mengubah sumber stok", () => {
  const knowledge: CompanyKnowledge = { company: { legal_entity: "PT Daisuki Pangan Indonesia", founding_year: 2023 }, sop: null, documents: [] };
  const prompt = buildMitraRagPrompt(context, model, null, undefined, knowledge);
  expect(prompt).toContain('"founding_year":2023');
  expect(isGroundedLlmReply("Daisuki berdiri pada 2023.", context, model, knowledge)).toBe(true);
  expect(isGroundedLlmReply("Sisa stok Anda 2023 pcs.", context, model, knowledge)).toBe(false);
});

test("snapshot wilayah hanya menyertakan kelompok agregat yang cukup besar", () => {
  const mixed = { ...context, weeklyFacts: {
    metadata: { generated_at: new Date().toISOString(), period_days: 7, model_version: "test" },
    top_selling_products: [{ rank: 1, product_name: "Basreng Daun Jeruk", category: "Camilan", weekly_units: 70, share_pct: 50 }],
    regional_hotspots: [
      { region: "Wilayah A", province: "Jawa Barat", active_partners: 4, weekly_units: 80, status: "aman" },
      { region: "Wilayah Pribadi", province: "Jawa Barat", active_partners: 1, weekly_units: 12, status: "kritis" },
    ],
  } } as unknown as MitraContext;
  const prompt = buildMitraRagPrompt(mixed, model);
  expect(prompt).toContain("Wilayah A");
  expect(prompt).not.toContain("Wilayah Pribadi");
  expect(prompt).toContain('"weekly_units":70');
});

test("mode percobaan memakai prompt ringkas dan tidak menolak angka obrolan umum", () => {
  const previous = process.env.ASSISTANT_RELAXED_CHAT;
  process.env.ASSISTANT_RELAXED_CHAT = "true";
  try {
    const prompt = buildMitraRagPrompt(context, model);
    expect(prompt).toContain('"current_stock":8');
    expect(prompt).not.toContain("GUARDRAILS_POLICY:");
    expect(isGroundedLlmReply("Halo! Ada 3 hal yang bisa kita bahas.", context, model)).toBe(true);
    expect(isGroundedLlmReply("Sisa stok Anda 2023 pcs.", context, model)).toBe(false);
  } finally {
    if (previous === undefined) delete process.env.ASSISTANT_RELAXED_CHAT;
    else process.env.ASSISTANT_RELAXED_CHAT = previous;
  }
});

test("rentang 7 hari terakhir WIB memakai 7 hari kalender inklusif hari ini (mis. 3–9 Des pada 9 Des)", () => {
  const dec9Wib = new Date("2026-12-09T20:30:00+07:00").getTime();
  const win = getWibRolling7DayWindow(dec9Wib);
  expect(win.todayDate).toBe("2026-12-09");
  expect(win.nowTimeWib).toBe("20:30 WIB");
  expect(win.daysCount).toBe(7);
  expect(win.startDate).toBe("2026-12-03");
  expect(win.endDate).toBe("2026-12-09");
  expect(win.startIso).toBe("2026-12-03T00:00:00+07:00");
  expect(win.endExclusiveIso).toBe("2026-12-10T00:00:00+07:00");
  expect(win.label).toBe("3 Desember 2026 – 9 Desember 2026");
  expect(win.timeWindowLabel).toContain("00:00 WIB");
  expect(win.timeWindowLabel).toContain("23:59 WIB");

  const withWindow = { ...context, last7dWindow: win } as MitraContext;
  const facts = buildMitraRagFacts(withWindow, model);
  expect(facts.operational_facts.totals.current_time_wib).toBe("20:30 WIB");
  expect(facts.operational_facts.totals.last_7d_days_count).toBe(7);
  expect(facts.operational_facts.totals.last_7d_start_date).toBe("2026-12-03");
  expect(facts.operational_facts.totals.last_7d_end_date).toBe("2026-12-09");
  expect(facts.operational_facts.totals.last_7d_label).toBe("3 Desember 2026 – 9 Desember 2026");
  expect(facts.operational_facts.totals.last_7d_time_window).toContain("3 Desember 2026 pukul 00:00 WIB");

  const prompt = buildMitraRagPrompt(withWindow, model);
  expect(prompt).toContain("3 Desember 2026 – 9 Desember 2026");
  expect(prompt).toContain("JANGAN PERNAH menyebut periode snapshot historical_analysis_sources");

  const salesReply = [
    "Rangkuman penjualan 7 hari terakhir (3 Desember 2026 pukul 00:00 WIB s/d 9 Desember 2026 pukul 23:59 WIB):",
    "",
    "| Produk | Terjual 7 Hari | Estimasi Omset |",
    "| --- | --- | --- |",
    "| Basreng Daun Jeruk | 35 pcs | Rp 875.000 |",
    "",
    "```tool:kpi_cards",
    '{"title":"Ringkasan 7 Hari","items":[{"label":"Terjual","value":"35 pcs"}]}',
    "```",
    "```tool:pdf_export",
    '{"title":"Rangkuman Penjualan","file_name":"rekap.pdf","doc_type":"sales_summary","period":"3 Desember 2026 – 9 Desember 2026","partner_name":"Toko A","city":"Bandung","summary_metrics":{"total_units_sold":35,"total_revenue":875000,"formatted_revenue":"Rp 875.000","top_product":"Basreng Daun Jeruk"},"items":[],"recommendation":"Pantau stok."}',
    "```",
  ].join("\n");
  expect(
    isGroundedLlmReply(
      salesReply,
      withWindow,
      model,
      undefined,
      undefined,
      "Tolong buatkan rangkuman penjualan dan estimasi omset toko saya untuk 7 hari terakhir lengkap dengan laporan PDF.",
    ),
  ).toBe(true);
});

test("tanggal spesifik mitra (termasuk 'tanggal 10' tanpa bulan) mengirim seluruh 4 item restock tanpa terpotong di mode relaxed", () => {
  const dec11 = new Date("2026-12-11T10:00:00+07:00");
  expect(requestedHistoricalDays("didalam tanggal 10 apakah saya ada log?", dec11)).toEqual(["2026-12-10"]);
  expect(requestedHistoricalDays("laporan penjualan tanggal 9 desember dan 10 desember", dec11)).toEqual(["2026-12-09", "2026-12-10"]);

  const previous = process.env.ASSISTANT_RELAXED_CHAT;
  process.env.ASSISTANT_RELAXED_CHAT = "true";
  try {
    const with10DecLogs = {
      ...context,
      logs: [
        // 3 log lebih baru pada 11 Des
        { product_name: "Basreng Daun Jeruk", qty_before: 35, qty_after: 30, source: "manual_update", created_at: new Date("2026-12-11T09:00:00+07:00") },
        { product_name: "Seblak Jadul Instan", qty_before: 35, qty_after: 32, source: "manual_update", created_at: new Date("2026-12-11T09:00:00+07:00") },
        { product_name: "Makaroni Daun Jeruk", qty_before: 35, qty_after: 31, source: "manual_update", created_at: new Date("2026-12-11T09:00:00+07:00") },
        // 4 item restock pada 10 Des 17:55 WIB
        { product_name: "Basreng Daun Jeruk", qty_before: 15, qty_after: 35, source: "order_received", created_at: new Date("2026-12-10T17:55:00+07:00") },
        { product_name: "Seblak Jadul Instan", qty_before: 15, qty_after: 35, source: "order_received", created_at: new Date("2026-12-10T17:55:00+07:00") },
        { product_name: "Makaroni Daun Jeruk", qty_before: 15, qty_after: 35, source: "order_received", created_at: new Date("2026-12-10T17:55:00+07:00") },
        { product_name: "Keripik Pisang Rasa Coklat", qty_before: 15, qty_after: 35, source: "order_received", created_at: new Date("2026-12-10T17:55:00+07:00") },
      ],
      requestedDateLogs: [
        { date: "2026-12-10", time_wib: "17:55 WIB", product_name: "Basreng Daun Jeruk", qty_before: 15, qty_after: 35, delta: 20, source: "order_received" },
        { date: "2026-12-10", time_wib: "17:55 WIB", product_name: "Seblak Jadul Instan", qty_before: 15, qty_after: 35, delta: 20, source: "order_received" },
        { date: "2026-12-10", time_wib: "17:55 WIB", product_name: "Makaroni Daun Jeruk", qty_before: 15, qty_after: 35, delta: 20, source: "order_received" },
        { date: "2026-12-10", time_wib: "17:55 WIB", product_name: "Keripik Pisang Rasa Coklat", qty_before: 15, qty_after: 35, delta: 20, source: "order_received" },
      ],
      requestedDateBreakdown: [
        {
          date: "2026-12-10",
          total_units_sold: 0,
          total_omzet_rp: 0,
          total_units_restocked: 80,
          log_count: 4,
          items: [
            { product_name: "Basreng Daun Jeruk", units_sold: 0, estimated_omzet_rp: 0, units_restocked: 20, log_count: 1 },
            { product_name: "Seblak Jadul Instan", units_sold: 0, estimated_omzet_rp: 0, units_restocked: 20, log_count: 1 },
            { product_name: "Makaroni Daun Jeruk", units_sold: 0, estimated_omzet_rp: 0, units_restocked: 20, log_count: 1 },
            { product_name: "Keripik Pisang Rasa Coklat", units_sold: 0, estimated_omzet_rp: 0, units_restocked: 20, log_count: 1 },
          ],
        },
      ],
    } as MitraContext;

    const prompt = buildMitraRagPrompt(with10DecLogs, model);
    expect(prompt).toContain("Basreng Daun Jeruk");
    expect(prompt).toContain("Seblak Jadul Instan");
    expect(prompt).toContain("Makaroni Daun Jeruk");
    expect(prompt).toContain("Keripik Pisang Rasa Coklat");
    expect(prompt).toContain('"total_units_restocked":80');
    expect(prompt).toContain('"requested_date_logs"');
  } finally {
    if (previous === undefined) delete process.env.ASSISTANT_RELAXED_CHAT;
    else process.env.ASSISTANT_RELAXED_CHAT = previous;
  }
});

test("computePartnerYearlySummary menandai Jan–Sep kosong dan menghitung bulan, minggu, dan hari omset tertinggi pada Okt–Des", () => {
  const summary = computePartnerYearlySummary(2026, [
    { date: "2026-10-15", units_sold: 20, estimated_omzet_rp: 500_000, units_restocked: 40 },
    { date: "2026-11-10", units_sold: 30, estimated_omzet_rp: 750_000, units_restocked: 20 },
    { date: "2026-12-07", units_sold: 60, estimated_omzet_rp: 1_550_000, units_restocked: 0 },
    { date: "2026-12-08", units_sold: 40, estimated_omzet_rp: 1_000_000, units_restocked: 0 },
    { date: "2026-12-10", units_sold: 0, estimated_omzet_rp: 0, units_restocked: 80 },
  ]);

  expect(summary.year).toBe(2026);
  expect(summary.empty_months.length).toBe(9);
  expect(summary.empty_months[0]).toBe("Januari 2026");
  expect(summary.empty_months[8]).toBe("September 2026");
  expect(summary.active_months_range).toBe("Oktober 2026 – Desember 2026");
  expect(summary.highest_month?.month_label).toBe("Desember 2026");
  expect(summary.highest_month?.estimated_omzet_rp).toBe(2_550_000);
  expect(summary.highest_week?.week_number).toBe(2);
  expect(summary.highest_week?.start_date).toBe("2026-12-07");
  expect(summary.highest_week?.end_date).toBe("2026-12-13");
  expect(summary.highest_week?.estimated_omzet_rp).toBe(2_550_000);
  expect(summary.highest_day?.date).toBe("2026-12-07");
  expect(summary.highest_day?.day_name).toBe("Senin");
  expect(summary.highest_day?.estimated_omzet_rp).toBe(1_550_000);
  expect(summary.daily_breakdown.length).toBe(5);

  const previous = process.env.ASSISTANT_RELAXED_CHAT;
  process.env.ASSISTANT_RELAXED_CHAT = "true";
  try {
    const prompt = buildMitraRagPrompt({ ...context, yearlySummary: summary } as MitraContext, model);
    expect(prompt).toContain('"yearly_summary"');
    expect(prompt).toContain("Oktober 2026 – Desember 2026");
    expect(prompt).toContain("Minggu ke-2 Desember 2026");
  } finally {
    if (previous === undefined) delete process.env.ASSISTANT_RELAXED_CHAT;
    else process.env.ASSISTANT_RELAXED_CHAT = previous;
  }
});

