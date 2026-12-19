import { describe, expect, it } from "bun:test";
import {
  enrichAdminMonthlyPdfReply,
  exactStockLogReply,
  extractPartnerFromMessage,
  historicalComparisonReply,
  historicalPartnerDayReply,
  historicalTopReply,
  loadMonthlyHistoricalSummaries,
  parseExactLogRequest,
  requestedHistoricalDays,
  requestedHistoricalMonths,
  resolveAdminFollowUpMessage,
} from "./historical-consumption";
import { searchWorkerAnalysisRetrieval, type MonthlyArchiveEntry, type WorkerRetrieval } from "./worker-classifier";
import { selectArchivedDocuments } from "./archived-analysis";

describe("historical consumption", () => {
  it("membaca tanggal Indonesia dan mempertahankan tahun eksplisit", () => {
    const now = new Date("2026-11-26T12:00:00Z");
    expect(requestedHistoricalDays("konsumsi 20 november", now)).toEqual(["2026-11-20"]);
    expect(requestedHistoricalDays("bandingkan 1 oktober 2025 dan 20 november 2026", now))
      .toEqual(["2025-10-01", "2026-11-20"]);
    expect(requestedHistoricalDays("Bandingkan stok Kafe Langit Tangerang pada 18 dan 20 November 2026", now))
      .toEqual(["2026-11-18", "2026-11-20"]);
  });

  it("menjawab mitra teratas dari fakta harian, bukan ringkasan mingguan", () => {
    const reply = historicalTopReply("mitra mana yang paling tinggi konsumsi di tanggal 20 november?", [{
      day: "2026-11-20", total_units: 1012, log_count: 300,
      partners: [{ name: "Cabang A", units: 20, log_count: 1 }, { name: "Cabang B", units: 17, log_count: 3 }],
    }]);
    expect(reply).toContain("Cabang A");
    expect(reply).toContain("20 pcs");
    expect(reply).not.toContain("Cabang B");
  });

  it("membandingkan konsumsi dua tanggal dari log", () => {
    const reply = historicalComparisonReply("bandingkan konsumsi 20 november dan 21 november", [
      { day: "2026-11-20", total_units: 100, log_count: 10, partners: [{ name: "A", units: 100, log_count: 10 }] },
      { day: "2026-11-21", total_units: 75, log_count: 8, partners: [{ name: "A", units: 75, log_count: 8 }] },
    ]);
    expect(reply).toContain("turun **25 pcs**");
  });

  it("membandingkan mitra yang disebut dan tidak menganggap tanggal tanpa log sebagai nol", () => {
    const first = { day: "2026-11-18", total_units: 100, log_count: 10,
      partners: [{ name: "Kafe Langit Tangerang", units: 15, log_count: 3 }, { name: "Kafe Lain", units: 85, log_count: 7 }] };
    const second = { day: "2026-11-20", total_units: 120, log_count: 12,
      partners: [{ name: "Kafe Langit Tangerang", units: 22, log_count: 4 }, { name: "Kafe Lain", units: 98, log_count: 8 }] };
    const question = "Bandingkan stok yang keluar di Kafe Langit Tangerang pada 18 dan 20 November 2026. Tanggal mana yang lebih tinggi, dan berapa selisihnya?";
    expect(historicalComparisonReply(question, [first, second])).toContain("2026-11-20 lebih tinggi **7 pcs**");
    expect(historicalComparisonReply(question, [first, { ...second, partners: [] }]))
      .toContain("Pada 2026-11-20 tidak ada log penurunan stok");
  });

  it("membaca shard tanggal dari KV dengan batas akses mitra", () => {
    const index: WorkerRetrieval = { documents: [
      { partner_id: "a", day: "2026-11-20", consumed_units: 12, source: "partner_daily_consumption" },
      { partner_id: "b", day: "2026-11-20", consumed_units: 20, source: "partner_daily_consumption" },
    ], vocabulary: { " mi": 0, " ko": 1 }, idf: [1, 1], vectors: [[[0, 1]], [[0, 1]]] };
    expect(searchWorkerAnalysisRetrieval(index, undefined, "mitra paling tinggi 20 november 2026", true)[0].partner_id).toBe("b");
    expect(searchWorkerAnalysisRetrieval(index, "a", "konsumsi 20 november 2026").map((row) => row.partner_id)).toEqual(["a"]);
    expect(searchWorkerAnalysisRetrieval(index, "a", "konsumsi 21 november 2026")).toEqual([]);
  });

  it("membaca nama mitra, tanggal singkat, dan menit WIB tanpa mengira-ngira stok", () => {
    const now = new Date("2026-11-26T12:00:00Z");
    const request = parseExactLogRequest("berapa stok barang yang keluar pada mitra Kafe Langit Tangerang pada tanggal 18 nov jam 12.32 WIB", now);
    expect(request).toEqual({ partnerName: "Kafe Langit Tangerang", day: "2026-11-18", hour: 12, minute: 32 });
    expect(exactStockLogReply({ ...request!, partnerFound: true, logs: [] })).toContain("Tidak ada log penurunan stok");
    expect(exactStockLogReply({ ...request!, partnerFound: true, logs: [
      { product_name: "Basreng Daun Jeruk", qty_before: 25, qty_after: 19, source: "manual_update", time_wib: "12:32:15" },
    ] })).toContain("**6 pcs**");
  });

  it("mengenali jam bulat pagi/siang/malam, rentang jam, serta typo kata tanggal", () => {
    const now = new Date("2026-11-27T12:00:00Z");
    const morning = parseExactLogRequest(
      "jika saya ingin tau berpa jumlah log - nya pada mitra Minimarket Akasia Balikpapan pada tagggal 17 november itu pada jam 9 pagi itu berapa",
      now,
    );
    expect(morning).toEqual({
      partnerName: "Minimarket Akasia Balikpapan",
      day: "2026-11-17",
      hour: 9,
      minute: 0,
      wholeHour: true,
      meridiemSpecified: true,
    });
    const typoMorning = parseExactLogRequest(
      "jika saya ingin tau jumal log - mines pada mitra minimarket akasia balikpapa pada tanggah 17 november it pada jam 9 berapa",
      now,
    );
    expect(typoMorning?.day).toBe("2026-11-17");
    expect(typoMorning?.hour).toBe(9);
    expect(typoMorning?.wholeHour).toBe(true);
    const range = parseExactLogRequest(
      "berapa jumlah log stok pada mitra Minimarket Akasia Balikpapan inin dari jam 12siang ke jam 3 sore pada tanggal 17 november??",
      now,
    );
    expect(range).toEqual({
      partnerName: "Minimarket Akasia Balikpapan",
      day: "2026-11-17",
      hour: 12,
      minute: 0,
      wholeHour: true,
      endHour: 15,
      meridiemSpecified: true,
    });
  });

  it("membaca arsip Neon per periode tanpa membocorkan mitra lain", () => {
    const artifacts = [
      { file_name: "weekly_analytics_summary.json", payload: { partner_daily_log_breakdown: [
        { day: "2026-11-20", partner_id: "a", partner_name: "A", consumed_units: 7, log_count: 1 },
        { day: "2026-11-20", partner_id: "b", partner_name: "B", consumed_units: 50, log_count: 4 },
      ] } },
      { file_name: "category_partners.json", payload: { items: [
        { partner_id: "a", partner_name: "A", weekly_units: 70, log_count: 8 },
        { partner_id: "b", partner_name: "B", weekly_units: 500, log_count: 20 },
      ] } },
    ];
    const own = selectArchivedDocuments(artifacts, "2026-11-20", "2026-11-16 sampai 2026-11-22", "a");
    expect(own.every((doc) => doc.partner_id === "a")).toBe(true);
    expect(own.map((doc) => doc.excerpt).join(" ")).not.toContain("B");
    const admin = selectArchivedDocuments(artifacts, "2026-11-20", "2026-11-16 sampai 2026-11-22");
    expect(admin[0].excerpt).toContain("50 pcs");
  });

  it("tidak mewarisi mitra sebelumnya saat admin beralih ke mitra lain tanpa kata 'mitra'", () => {
    const prev = "Berapa estimasi omzet mitra Restoran Cakrawala Sidoarjo pada periode 23 sampai 28 November 2026?";
    const next = "Berapa perubahan stok barang dengan minus pada Minimarket Cendana Jakarta Barat tanggal 28 November 2026 jam 16.59 WIB?";
    expect(extractPartnerFromMessage(prev)).toBe("Restoran Cakrawala Sidoarjo");
    expect(extractPartnerFromMessage(next)).toBe("Minimarket Cendana Jakarta Barat");

    const resolved = resolveAdminFollowUpMessage(next, [prev]);
    expect(resolved).toBe(next);
    expect(resolved).not.toContain("Restoran Cakrawala Sidoarjo");

    const parsed = parseExactLogRequest(resolved, new Date("2026-11-29T09:00:00Z"));
    expect(parsed).toEqual({
      partnerName: "Minimarket Cendana Jakarta Barat",
      day: "2026-11-28",
      hour: 16,
      minute: 59,
    });

    const followUp = resolveAdminFollowUpMessage("kalau jam 17.15 WIB gimana?", [prev, next]);
    expect(followUp).toContain("Minimarket Cendana Jakarta Barat");
    expect(followUp).toContain("2026-11-28");
  });

  it("tidak menempelkan tanggal atau jam mitra lama saat admin ganti topik ke mitra baru", () => {
    const knownPartners = [
      "Restoran Cakrawala Sidoarjo",
      "Minimarket Cendana Jakarta Barat",
      "Warung Maju Jaya Surabaya",
    ];
    const prev = "Berapa perubahan stok Restoran Cakrawala Sidoarjo tanggal 28 November 2026 jam 16.59 WIB?";
    const switchTopic = "Bagaimana status stok dan estimasi omzet Warung Maju Jaya Surabaya?";
    const resolved = resolveAdminFollowUpMessage(switchTopic, [prev], knownPartners);
    expect(resolved).toBe(switchTopic);
    expect(resolved).not.toContain("2026-11-28");
    expect(resolved).not.toContain("16.59");
    expect(resolved).not.toContain("Restoran Cakrawala Sidoarjo");

    const typoSwitch = "stok cendana jakarta barat sekarang berapa?";
    expect(extractPartnerFromMessage(typoSwitch, knownPartners)).toBe("Minimarket Cendana Jakarta Barat");
    expect(resolveAdminFollowUpMessage(typoSwitch, [prev], knownPartners)).toBe(typoSwitch);
  });

  it("tidak mencegat pertanyaan omzet atau rentang tanggal dengan balasan log harian tunggal", () => {
    const day = {
      day: "2026-11-28",
      total_units: 18,
      log_count: 4,
      partners: [{ name: "Restoran Cakrawala Sidoarjo", units: 18, log_count: 4 }],
    };
    expect(
      historicalPartnerDayReply(
        "Berapa estimasi omzet mitra Restoran Cakrawala Sidoarjo pada periode 23 sampai 28 November 2026?",
        [day],
      ),
    ).toBeNull();
  });

  it("mengenali kata hari ini, kemarin, dan sekarang untuk log/omset sesuai tanggal WIB", () => {
    const now = new Date("2026-12-01T13:40:00Z"); // 20:40 WIB
    expect(requestedHistoricalDays("berapa total omset kopken cijeru pada hari ini??", now)).toEqual(["2026-12-01"]);
    expect(requestedHistoricalDays("berapa log stok kopken cijeruk sekarang", now)).toEqual(["2026-12-01"]);
    expect(requestedHistoricalDays("log kopken cijeruk kemarin bagaimana?", now)).toEqual(["2026-11-30"]);
    expect(requestedHistoricalDays("stok kopken cijeruk sekarang berapa?", now)).toEqual([]);
  });

  it("mengenali nama bulan toleran typo, rentang bulan, dan bulan lalu untuk arsip bulanan", () => {
    const now = new Date("2026-12-01T16:15:00Z"); // 2026-12-01 23:15 WIB
    expect(
      requestedHistoricalMonths("rangkum dan totalkan perbadingan probabilitas pada bulan novemvber dan oktober", now),
    ).toEqual(["2026-10", "2026-11"]);
    expect(
      requestedHistoricalMonths("total omset probabilitas pada bulanoktber sampai november", now),
    ).toEqual(["2026-10", "2026-11"]);
    expect(requestedHistoricalMonths("bandingkan omzet bulan lalu dan bulan ini", now)).toEqual(["2026-11", "2026-12"]);
    expect(requestedHistoricalMonths("omzet oktober sampai desember", now)).toEqual(["2026-10", "2026-11", "2026-12"]);
    expect(requestedHistoricalMonths("laporan 2025-10 dan oktober 2026", now)).toEqual(["2025-10", "2026-10"]);
  });

  it("mengambil bulan lampau langsung dari arsip daisuki.pkl / Cloudflare KV tanpa halusinasi", async () => {
    const now = new Date("2026-12-01T16:15:00Z");
    const mockArchive: MonthlyArchiveEntry[] = [
      {
        month: "2026-10",
        month_label: "Oktober 2026",
        total_units_sold: 1529,
        total_omzet_rp: 39_182_500,
        manual_log_count: 58,
        restock_units: 950,
        restock_log_count: 38,
        total_log_count: 96,
        active_partners_count: 5,
        products: [{ product_name: "Seblak Jadul Instan", units_sold: 382, omzet_rp: 10_505_000 }],
        top_partners: [{ partner_name: "kopken cijeruk", units_sold: 410, omzet_rp: 10_500_000, log_count: 15 }],
        probability_summary: {
          available: false,
          note: "Belum ada run analisis probabilitas stockout Naive Bayes yang diterbitkan pada Oktober 2026.",
        },
        source: "daisuki.pkl/cloudflare-kv",
        generated_at: "2026-12-02T00:00:00Z",
        excerpt: "Arsip Bulanan Oktober 2026",
      },
      {
        month: "2026-11",
        month_label: "November 2026",
        total_units_sold: 23226,
        total_omzet_rp: 594_752_500,
        manual_log_count: 3749,
        restock_units: 4200,
        restock_log_count: 28,
        total_log_count: 3777,
        active_partners_count: 106,
        products: [{ product_name: "Seblak Jadul Instan", units_sold: 5800, omzet_rp: 159_500_000 }],
        top_partners: [{ partner_name: "Kafe Langit Tangerang", units_sold: 320, omzet_rp: 8_200_000, log_count: 42 }],
        probability_summary: {
          available: true,
          runs_count: 3,
          latest_period: "2026-11-23 s/d 2026-11-29",
          red_zone_regions_count: 19,
          yellow_zone_regions_count: 1,
          green_zone_regions_count: 6,
          average_stockout_probability: 32.4,
          peak_stockout_probability: 75.0,
          top_risk_regions: [{
            region: "Kota Tangerang Selatan",
            province: "Banten",
            zone: "ZONA_MERAH",
            peak_stockout_probability: 75.0,
            average_stockout_probability: 45.2,
          }],
        },
        source: "daisuki.pkl/cloudflare-kv",
        generated_at: "2026-12-02T00:00:00Z",
        excerpt: "Arsip Bulanan November 2026",
      },
    ];

    const summaries = await loadMonthlyHistoricalSummaries(
      "rangkum dan totalkan perbadingan probabilitas pada bulan novemvber dan oktober",
      mockArchive,
      now,
    );
    expect(summaries.map((m) => m.month)).toEqual(["2026-10", "2026-11"]);
    expect(summaries[0].source).toBe("daisuki.pkl/cloudflare-kv");
    expect(summaries[0].total_units_sold).toBe(1529);
    expect(summaries[0].probability_summary.available).toBe(false);
    expect(summaries[1].total_units_sold).toBe(23226);
    expect(summaries[1].probability_summary.available).toBe(true);
    expect(summaries[1].probability_summary.peak_stockout_probability).toBe(75.0);
  });

  it("enrichAdminMonthlyPdfReply melengkapi ke-4 produk resmi, total eksak, dan rincian Minggu 1-4 + minggu tertinggi", () => {
    const llmDraft = `Omset bulan November 2026: Rp 102.500.\n\n\`\`\`tool:pdf_export\n{\n  "title": "Laporan Omset Bulanan",\n  "file_name": "laporan_omset_nov_2026.pdf",\n  "doc_type": "sales_summary",\n  "items": [{ "product_name": "Basreng Daun Jeruk", "sold_qty": 1, "unit_price": 25000, "subtotal": 25000 }]\n}\n\`\`\``;
    const result = enrichAdminMonthlyPdfReply(
      llmDraft,
      [
        {
          month: "2026-11",
          month_label: "November 2026",
          source: "neon:stock_logs+analysis_runs",
          total_units_sold: 4,
          total_omzet_rp: 102500,
          manual_log_count: 4,
          restock_units: 0,
          restock_log_count: 0,
          total_log_count: 4,
          active_partners_count: 2,
          products: [
            { product_name: "Seblak Jadul Instan", units_sold: 1, omzet_rp: 27500 },
            { product_name: "Basreng Daun Jeruk", units_sold: 1, omzet_rp: 25000 },
            { product_name: "Makaroni Daun Jeruk", units_sold: 1, omzet_rp: 25000 },
            { product_name: "Keripik Pisang Rasa Coklat", units_sold: 1, omzet_rp: 25000 },
          ],
          top_partners: [],
          weekly_breakdown: [
            { week_number: 1, week_label: "Minggu 1", date_range: "1–7 Nov", units_sold: 0, omzet_rp: 0 },
            { week_number: 2, week_label: "Minggu 2", date_range: "8–14 Nov", units_sold: 2, omzet_rp: 52500 },
            { week_number: 3, week_label: "Minggu 3", date_range: "15–21 Nov", units_sold: 1, omzet_rp: 25000 },
            { week_number: 4, week_label: "Minggu 4", date_range: "22–30 Nov", units_sold: 1, omzet_rp: 25000 },
          ],
          highest_week: { week_number: 2, week_label: "Minggu 2", date_range: "8–14 Nov", units_sold: 2, omzet_rp: 52500 },
          probability_summary: { available: false },
        },
      ],
      [
        { name: "Seblak Jadul Instan", central_stock: 500 },
        { name: "Basreng Daun Jeruk", central_stock: 621 },
        { name: "Makaroni Daun Jeruk", central_stock: 400 },
        { name: "Keripik Pisang Rasa Coklat", central_stock: 350 },
      ],
    );
    const jsonMatch = result.match(/```tool:pdf_export\s*([\s\S]*?)```/);
    expect(jsonMatch).not.toBeNull();
    const parsed = JSON.parse(jsonMatch![1]);
    expect(parsed.items).toHaveLength(4);
    expect(parsed.summary_metrics.total_units_sold).toBe(4);
    expect(parsed.summary_metrics.total_revenue).toBe(102500);
    expect(parsed.summary_metrics.top_product).toBe("Seblak Jadul Instan");
    expect(parsed.monthly_breakdowns).toHaveLength(1);
    expect(parsed.monthly_breakdowns[0].weekly_breakdown).toHaveLength(4);
    expect(parsed.monthly_breakdowns[0].highest_week.week_label).toBe("Minggu 2");
  });
});
