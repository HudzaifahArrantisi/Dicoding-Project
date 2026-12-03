import { describe, expect, it } from "bun:test";
import {
  buildRegionalAnalytics,
  extractMentionedRegions,
  hasAnyRegionMention,
  normalizeRegionGroup,
} from "./region-analytics";
import { loadMonthlyHistoricalSummaries, requestedHistoricalDateRange } from "./historical-consumption";
import { buildAdminRagPrompt } from "./admin-prompt";
import type { AdminContext } from "./admin-context";

const samplePartners: AdminContext["partners_overview"] = [
  {
    partner_id: "p-jkt-1",
    partner_name: "Kopken Cijeruk Jakarta",
    partner_type: "kafe",
    city: "Kota Jakarta Selatan",
    province: "DKI Jakarta",
    stocks: [
      { product_name: "Seblak Jadul Instan", current_qty: 20, par_level: 30, status: "waspada", sold_7d: 100, logs_7d: 12 },
      { product_name: "Basreng Daun Jeruk", current_qty: 15, par_level: 30, status: "waspada", sold_7d: 40, logs_7d: 5 },
    ],
  },
  {
    partner_id: "p-jkt-2",
    partner_name: "Hotel Menteng",
    partner_type: "hotel",
    city: "Kota Jakarta Pusat",
    province: "DKI Jakarta",
    stocks: [
      { product_name: "Basreng Daun Jeruk", current_qty: 30, par_level: 30, status: "aman", sold_7d: 20, logs_7d: 3 },
    ],
  },
  {
    partner_id: "p-bks-1",
    partner_name: "Kafe Galaxy Bekasi",
    partner_type: "kafe",
    city: "Kota Bekasi",
    province: "Jawa Barat",
    stocks: [
      { product_name: "Seblak Jadul Instan", current_qty: 10, par_level: 30, status: "kritis", sold_7d: 80, logs_7d: 9 },
    ],
  },
  {
    partner_id: "p-bks-2",
    partner_name: "Resto Cikarang",
    partner_type: "restoran",
    city: "Kabupaten Bekasi",
    province: "Jawa Barat",
    stocks: [
      { product_name: "Makaroni Daun Jeruk", current_qty: 25, par_level: 30, status: "aman", sold_7d: 30, logs_7d: 4 },
    ],
  },
];

const sampleHotspots: NonNullable<AdminContext["weekly_facts"]>["regional_hotspots"] = [
  {
    region: "Kota Jakarta Selatan",
    province: "DKI Jakarta",
    status: "Zona Merah",
    active_partners: 2,
    weekly_units: 160,
    stockout_probability: 0.82,
    urgency: "tinggi",
    recommended_action: "Prioritas restock",
  },
  {
    region: "Kota Bekasi",
    province: "Jawa Barat",
    status: "Zona Kuning",
    active_partners: 2,
    weekly_units: 110,
    stockout_probability: 0.54,
    urgency: "sedang",
    recommended_action: "Pantau stok",
  },
];

describe("region-analytics", () => {
  it("normalizes Jakarta cities and Bekasi kota/kabupaten into canonical groups", () => {
    expect(normalizeRegionGroup("Kota Jakarta Selatan", "DKI Jakarta")).toBe("DKI Jakarta");
    expect(normalizeRegionGroup("Kota Jakarta Timur", "DKI Jakarta")).toBe("DKI Jakarta");
    expect(normalizeRegionGroup("Kota Bekasi", "Jawa Barat")).toBe("Bekasi");
    expect(normalizeRegionGroup("Kabupaten Bekasi", "Jawa Barat")).toBe("Bekasi");
  });

  it("extracts multiple regions from Indonesian comparison queries", () => {
    const matched = extractMentionedRegions(
      "berapa omset dan probabilitas mitra tertinggi antara Jakarta dan Bekasi?",
      ["DKI Jakarta", "Bekasi", "Bandung", "Surabaya"],
    );
    expect(matched).toEqual(["DKI Jakarta", "Bekasi"]);
  });

  it("builds side-by-side 2-region comparison with top partners per region and exact server totals", () => {
    const res = buildRegionalAnalytics(
      samplePartners,
      sampleHotspots,
      "bandingkan omset dan konsumsi tertinggi mitra antara Jakarta dan Bekasi",
    );

    expect(res.matched_regions.map((r) => r.region)).toEqual(["DKI Jakarta", "Bekasi"]);

    const jkt = res.matched_regions[0]!;
    // Kopken: 100*27500 + 40*25000 = 3.750.000; Hotel Menteng: 20*25000 = 500.000 => 4.250.000
    expect(jkt.sold_7d).toBe(160);
    expect(jkt.estimated_revenue_7d).toBe(4_250_000);
    expect(jkt.top_partners[0]?.partner_name).toBe("Kopken Cijeruk Jakarta");
    expect(jkt.stockout_probability).toBe(0.82);
    expect(jkt.risk_zone).toBe("Zona Merah");

    const bks = res.matched_regions[1]!;
    // Kafe Galaxy: 80*27500 = 2.200.000; Resto Cikarang: 30*25000 = 750.000 => 2.950.000
    expect(bks.sold_7d).toBe(110);
    expect(bks.estimated_revenue_7d).toBe(2_950_000);
    expect(bks.top_partners[0]?.partner_name).toBe("Kafe Galaxy Bekasi");
    expect(bks.stockout_probability).toBe(0.54);

    expect(res.combined_summary?.combined_sold_7d).toBe(270);
    expect(res.combined_summary?.combined_estimated_revenue_7d).toBe(7_200_000);
    expect(res.combined_summary?.revenue_gap_rp).toBe(1_300_000);
    expect(res.combined_summary?.highest_revenue_region?.top_partner).toBe("Kopken Cijeruk Jakarta");
  });

  it("detects region mentions and populates matched_regions in monthly archive when regions exist", async () => {
    expect(hasAnyRegionMention("berapa total omset daerah wilayah jakarta pada bulan nov??")).toBe(true);
    expect(hasAnyRegionMention("berapa total omset bulan nov??")).toBe(false);

    const summaries = await loadMonthlyHistoricalSummaries(
      "berapa total omset daerah wilayah jakarta pada bulan nov??",
      [
        {
          month: "2026-11",
          month_label: "November 2026",
          source: "daisuki.pkl",
          total_units_sold: 1000,
          total_omzet_rp: 25_000_000,
          manual_log_count: 50,
          restock_units: 400,
          restock_log_count: 10,
          total_log_count: 60,
          active_partners_count: 10,
          products: [],
          top_partners: [],
          regions: [
            {
              region: "DKI Jakarta",
              partner_count: 6,
              sold_units: 700,
              omzet_rp: 18_000_000,
              top_partners: [
                { partner_name: "Hotel Nirwana Jakarta Utara", city: "Kota Jakarta Utara", sold_units: 390, omzet_rp: 9_995_000 },
              ],
            },
            {
              region: "Bekasi",
              partner_count: 4,
              sold_units: 300,
              omzet_rp: 7_000_000,
              top_partners: [],
            },
          ],
          probability_summary: { available: false },
        },
      ],
      new Date("2026-12-03T18:50:00+07:00"),
    );

    expect(summaries).toHaveLength(1);
    expect(summaries[0]?.matched_regions).toHaveLength(1);
    expect(summaries[0]?.matched_regions?.[0]?.region).toBe("DKI Jakarta");
    expect(summaries[0]?.matched_regions?.[0]?.omzet_rp).toBe(18_000_000);
  });
});

describe("requestedHistoricalDateRange", () => {
  const now = new Date("2026-12-02T20:00:00+07:00");

  it("parses cross-month Indonesian date range (1 nov sampai 2 desember)", () => {
    const range = requestedHistoricalDateRange(
      "berapa total omset semua mitra dari tanggal 1 nov sampai 2 desember",
      now,
    );
    expect(range).toEqual({
      startDate: "2026-11-01",
      endDate: "2026-12-02",
      totalDays: 32,
    });
  });

  it("parses same-month partial range (10 sampai 25 november)", () => {
    const range = requestedHistoricalDateRange("total omset 10 sampai 25 november", now);
    expect(range).toEqual({
      startDate: "2026-11-10",
      endDate: "2026-11-25",
      totalDays: 16,
    });
  });

  it("parses typo-tolerant month names and ISO ranges", () => {
    expect(requestedHistoricalDateRange("1 novemvber s/d 2 desebr 2026", now)).toEqual({
      startDate: "2026-11-01",
      endDate: "2026-12-02",
      totalDays: 32,
    });
    expect(requestedHistoricalDateRange("omset 2026-10-15 - 2026-11-15", now)).toEqual({
      startDate: "2026-10-15",
      endDate: "2026-11-15",
      totalDays: 32,
    });
  });
});

describe("buildAdminRagPrompt regional & date-range integration", () => {
  it("injects perbandingan_wilayah_sesuai_pertanyaan and FAKTA_RENTANG_TANGGAL_EXACT", () => {
    const context: AdminContext = {
      warehouse: [],
      summary: {
        total_active_partners: 4,
        critical_branches_count: 1,
        warning_branches_count: 1,
        safe_branches_count: 2,
        stale_branches_count: 0,
        pending_orders_count: 0,
        active_shipments_count: 0,
        total_central_stock: 1000,
      },
      critical_branches: [],
      pending_orders: [],
      active_shipments: [],
      recent_logs: [],
      partners_overview: samplePartners,
      weekly_facts: {
        metadata: { generated_at: "2026-12-01T00:00:00Z", period_days: 7, model_version: "v2" },
        central_warehouse: { total_stock_units: 1000, products: [] },
        network_sales: {
          total_sold_7d: 270,
          total_sold_prev_7d: 200,
          sales_growth_percentage: 35,
          restock_fulfillment_rate: 100,
          central_stock_health_days: 20,
          requested_restock_units: 100,
          approved_restock_units: 100,
        },
        top_performers_partners: [],
        top_selling_products: [],
        top_selling_categories: [],
        regional_hotspots: sampleHotspots,
      },
    };

    const prompt = buildAdminRagPrompt({
      context,
      model: { available: true, predictions: [] },
      knowledgeExcerpts: [],
      userMessage: "bandingkan omset Jakarta dan Bekasi dari 1 nov sampai 2 desember",
      dateRangeSummary: {
        source: "live_postgres_date_range",
        start_date: "2026-11-01",
        end_date: "2026-12-02",
        total_days: 32,
        combined_total_units_sold: 1000,
        combined_total_omzet_rp: 26_000_000,
        manual_log_count: 120,
        restock_units: 500,
        active_partners_count: 4,
        products: [],
        top_partners: [],
        regions: [],
      },
    });

    expect(prompt).toContain("perbandingan_wilayah_sesuai_pertanyaan");
    expect(prompt).toContain("Kopken Cijeruk Jakarta");
    expect(prompt).toContain("Kafe Galaxy Bekasi");
    expect(prompt).toContain("FAKTA_RENTANG_TANGGAL_EXACT");
    expect(prompt).toContain('"combined_total_omzet_rp":26000000');
  });
});
