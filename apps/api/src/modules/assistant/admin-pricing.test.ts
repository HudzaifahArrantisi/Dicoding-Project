import { expect, test } from "bun:test";
import type { AdminContext } from "./admin-context";
import { composeAdminFallbackReply } from "./admin-compose";
import { buildAdminRagPrompt } from "./admin-prompt";

const context: AdminContext = {
  warehouse: [{ id: "s1", name: "Seblak Jadul Instan", sku: "DSK-SB-001", central_stock: 10, unit: "pcs" }],
  summary: {
    total_active_partners: 0, critical_branches_count: 0, warning_branches_count: 0,
    safe_branches_count: 0, stale_branches_count: 0, pending_orders_count: 0,
    active_shipments_count: 0, total_central_stock: 10,
  },
  critical_branches: [], pending_orders: [], active_shipments: [], recent_logs: [],
  partners_overview: [], weekly_facts: null,
};

test("prompt admin memuat harga normal resmi untuk seluruh produk", () => {
  const prompt = buildAdminRagPrompt({ context, model: { available: false, predictions: [] }, knowledgeExcerpts: [] });
  expect(prompt).toContain('"Seblak Jadul Instan":27500');
  expect(prompt).toContain('"Keripik Pisang Rasa Coklat":25000');
  expect(prompt).toContain('"retail_unit_price":27500');
});

test("prompt admin memprioritaskan penjualan_dan_omzet_realtime_live di atas snapshot analisis", () => {
  const liveContext: AdminContext = {
    ...context,
    live_sales: {
      today_date_wib: "2026-11-28",
      current_week_number: 4,
      current_week_label: "Minggu 4 (22–30 November 2026)",
      current_week_start_date: "2026-11-22",
      current_week_end_date: "2026-11-30",
      today_units: 10,
      today_revenue: 250_000,
      rolling_7d_units: 7_000,
      rolling_7d_revenue: 179_000_000,
      current_week_units: 7_426,
      current_week_revenue: 190_277_500,
      current_week_partner_count: 102,
      products: [
        {
          product_name: "Seblak Jadul Instan",
          unit_price: 27_500,
          central_stock: 996,
          sold_today: 10,
          revenue_today: 275_000,
          sold_7d: 1_800,
          revenue_7d: 49_500_000,
          sold_current_week: 1_850,
          revenue_current_week: 50_875_000,
        },
      ],
    },
  };
  const prompt = buildAdminRagPrompt({ context: liveContext, model: { available: false, predictions: [] }, knowledgeExcerpts: [] });
  expect(prompt).toContain('"current_week_units":7426');
  expect(prompt).toContain('"current_week_revenue":190277500');
  expect(prompt).toContain('"penjualan_dan_omzet_realtime_live"');
  expect(prompt).toContain("Minggu 4 (22–30 November 2026)");
});

test("fallback admin menjawab harga normal dari aturan aplikasi", () => {
  const reply = composeAdminFallbackReply("Berapa harga seblak?", context, { available: false, predictions: [] }, []);
  expect(reply.reply).toContain("Seblak Jadul Instan: Rp27.500/pcs");
});

test("prompt dan fallback admin memuat nama PIC & alamat mitra dari database realtime (termasuk typo nama mitra)", () => {
  const withPartner: AdminContext = {
    ...context,
    partners_overview: [
      {
        partner_id: "p1",
        partner_name: "kopken cijeruk",
        partner_type: "kafe",
        city: "Kota Bogor",
        province: "Jawa Barat",
        district: "Cijeruk",
        village: "Cipelang",
        address: "Jl. Raya Cijeruk No. 12, Kec. Cijeruk, Kota Bogor",
        pic_name: "Budi Santoso",
        pic_phone: "081234567890",
        stocks: [],
      },
    ],
  };
  const prompt = buildAdminRagPrompt({
    context: withPartner,
    model: { available: false, predictions: [] },
    knowledgeExcerpts: [],
    userMessage: "siapa nama pic kopken jeruk",
  });
  expect(prompt).toContain('"pic_name":"Budi Santoso"');
  expect(prompt).toContain('"address":"Jl. Raya Cijeruk No. 12, Kec. Cijeruk, Kota Bogor"');

  const fallback = composeAdminFallbackReply(
    "siapa nama pic kopken jeruk",
    withPartner,
    { available: false, predictions: [] },
    [{ source: "cleaned_inventory_summary.csv", version: "2026-11-23 sampai 2026-11-27", title: "Analisis", excerpt: "Basreng Daun Jeruk" }],
  );
  expect(fallback.reply).toContain("Budi Santoso");
  expect(fallback.reply).toContain("081234567890");
  expect(fallback.reply).not.toContain("cleaned_inventory_summary.csv");
});

test("prompt admin menyertakan omset hari ini, jumlah log, dan log terbaru mitra cocok meski ada typo nama mitra", () => {
  const withTodayPartner: AdminContext = {
    ...context,
    partners_overview: [
      {
        partner_id: "p-kopken",
        partner_name: "kopken cijeruk",
        partner_type: "kafe",
        city: "Kota Bogor",
        province: "Jawa Barat",
        today_date_wib: "2026-12-01",
        sold_today: 149,
        revenue_today: 3_892_500,
        restock_today: 241,
        logs_today: 7,
        total_logs_all_time: 116,
        stocks: [
          {
            product_name: "Seblak Jadul Instan",
            current_qty: 100,
            par_level: 40,
            status: "aman",
            sold_7d: 69,
            logs_7d: 2,
            sold_today: 67,
            revenue_today: 1_842_500,
            restock_today: 50,
            logs_today: 2,
          },
        ],
      },
    ],
  };

  const prompt = buildAdminRagPrompt({
    context: withTodayPartner,
    model: { available: false, predictions: [] },
    knowledgeExcerpts: [],
    historicalDays: [
      {
        day: "2026-12-01",
        total_units: 149,
        log_count: 3,
        partners: [
          {
            name: "kopken cijeruk",
            units: 149,
            log_count: 3,
            omzet_rp: 3_892_500,
            restock_units: 241,
            restock_log_count: 4,
            total_log_count: 7,
          },
        ],
      },
    ],
    partnerRecentLogs: [
      {
        partner_id: "p-kopken",
        partner_name: "kopken cijeruk",
        product_name: "Seblak Jadul Instan",
        qty_before: 117,
        qty_after: 50,
        delta: -67,
        source: "manual_update",
        day_wib: "2026-12-01",
        time_wib: "19:49:38",
      },
    ],
    userMessage: "berapa total omset kopken cijeru pada hari ini??",
  });

  expect(prompt).toContain('"sold_today":149');
  expect(prompt).toContain('"estimated_revenue_today":3892500');
  expect(prompt).toContain('"restock_today":241');
  expect(prompt).toContain('"logs_today":7');
  expect(prompt).toContain('"total_logs_all_time":116');
  expect(prompt).toContain('"time_wib":"2026-12-01 19:49:38 WIB"');
  expect(prompt).toContain('"matched_partners":[{"name":"kopken cijeruk"');
});

test("prompt RAG mengambil riwayat penarikan hanya untuk mitra yang disebut", () => {
  const withPartner: AdminContext = {
    ...context,
    partners_overview: [
      {
        partner_id: "partner-teratai",
        partner_name: "Hotel Teratai Malang",
        partner_type: "hotel",
        city: "Malang",
        province: "Jawa Timur",
        stocks: [],
      },
    ],
  };
  const prompt = buildAdminRagPrompt({
    context: withPartner,
    model: { available: false, predictions: [] },
    knowledgeExcerpts: [],
    userMessage: "Analisis penarikan Hotel Teratai Malang",
    partnerRecallDetails: [
      {
        id: "recall-teratai",
        partner_id: "partner-teratai",
        partner_name: "Hotel Teratai Malang",
        status: "completed",
        reason: "Barang tidak terjual",
        created_at: "2026-12-07T10:00:00.000Z",
        completed_at: "2026-12-07T12:00:00.000Z",
        total_qty: 3,
        total_loss_rp: 82_500,
        items: [
          {
            product_name: "Seblak Jadul Instan",
            quantity: 3,
            loss_rp: 82_500,
          },
        ],
      },
      {
        id: "recall-other",
        partner_id: "partner-other",
        partner_name: "Hotel Lain",
        status: "pending",
        reason: "Catatan khusus mitra lain",
        created_at: "2026-12-06T10:00:00.000Z",
        completed_at: null,
        total_qty: 9,
        total_loss_rp: 225_000,
        items: [
          {
            product_name: "Basreng Daun Jeruk",
            quantity: 9,
            loss_rp: 225_000,
          },
        ],
      },
    ],
  });

  expect(prompt).toContain('"stock_recalls":{"history_scope":"Maksimal 20 penarikan terbaru untuk mitra ini"');
  expect(prompt).toContain('"created_at_wib":"2026-12-07 17:00:00 WIB"');
  expect(prompt).toContain('"total_loss_rp":82500');
  expect(prompt).not.toContain("Hotel Lain");
  expect(prompt).not.toContain("Catatan khusus mitra lain");
});

test("prompt admin menyertakan FAKTA_ARSIP_BULANAN dari daisuki.pkl/KV untuk perbandingan Oktober dan November", () => {
  const octNov = [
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
      top_partners: [],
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
      top_partners: [],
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
  const prompt = buildAdminRagPrompt({
    context,
    model: { available: true, predictions: [], monthly_archive: octNov },
    knowledgeExcerpts: [],
    monthlySummaries: octNov,
    userMessage: "rangkum dan totalkan perbadingan probabilitas pada bulan novemvber dan oktober",
  });
  expect(prompt).toContain("FAKTA_ARSIP_BULANAN:");
  expect(prompt).toContain('"available_archived_months":["2026-10","2026-11"]');
  expect(prompt).toContain('"total_units_sold":1529');
  expect(prompt).toContain('"total_units_sold":23226');
  expect(prompt).toContain('"peak_stockout_probability":75');
});
