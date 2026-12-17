import { describe, expect, test } from "bun:test";
import { formatWibDateLabels, type AdminPartnerSummary } from "./admin-context";
import {
  buildBranchComparisonFacts,
  extractDormantDaysThreshold,
  extractPoNumbers,
  shouldRetrieveDormantPartners,
  shouldRetrievePartnerRecallFacts,
} from "./on-demand-tools";

describe("on-demand assistant tools", () => {
  test("extractPoNumbers parses unique uppercase PO codes up to 5", () => {
    const pos = extractPoNumbers(
      "Tolong cek status po-20261201-001 dan PO-20261202-009 serta po-20261201-001",
    );
    expect(pos).toEqual(["PO-20261201-001", "PO-20261202-009"]);
  });

  test("shouldRetrievePartnerRecallFacts detects partner recall and analysis questions", () => {
    expect(shouldRetrievePartnerRecallFacts("Analisis penarikan Hotel Teratai")).toBe(true);
    expect(shouldRetrievePartnerRecallFacts("Barang tidak terjual di mitra")).toBe(true);
    expect(shouldRetrievePartnerRecallFacts("Berapa stok gudang pusat?")).toBe(false);
  });

  test("buildBranchComparisonFacts returns side-by-side rows when comparing branches or regions", () => {
    const partners: AdminPartnerSummary[] = [
      {
        partner_id: "p1",
        partner_name: "Kopken Cijeruk",
        partner_type: "kafe",
        city: "Bogor",
        province: "Jawa Barat",
        sold_today: 12,
        revenue_today: 240_000,
        stocks: [
          { product_name: "Seblak Jadul Instan", current_qty: 10, par_level: 20, status: "waspada", sold_7d: 40 },
          { product_name: "Basreng Daun Jeruk", current_qty: 5, par_level: 30, status: "kritis", sold_7d: 60 },
        ],
      },
      {
        partner_id: "p2",
        partner_name: "Hotel Kemang",
        partner_type: "hotel",
        city: "Jakarta Selatan",
        province: "DKI Jakarta",
        sold_today: 20,
        revenue_today: 420_000,
        stocks: [
          { product_name: "Seblak Jadul Instan", current_qty: 35, par_level: 25, status: "aman", sold_7d: 90 },
        ],
      },
    ];

    const rows = buildBranchComparisonFacts(
      "Bandingkan performa Kopken Cijeruk vs Hotel Kemang",
      partners,
    );

    expect(rows).toHaveLength(2);
    expect(rows[0]?.partner_name).toBe("Kopken Cijeruk");
    expect(rows[0]?.sold_7d_units).toBe(100);
    expect(rows[0]?.critical_products).toBe(1);
    expect(rows[1]?.partner_name).toBe("Hotel Kemang");
    expect(rows[1]?.sold_7d_units).toBe(90);
  });

  test("buildBranchComparisonFacts returns empty array when query is not comparing", () => {
    const rows = buildBranchComparisonFacts("Berapa ready stock gudang pusat?", []);
    expect(rows).toEqual([]);
  });

  test("shouldRetrieveDormantPartners dan extractDormantDaysThreshold membaca rentang 2 minggu / 1 bulan", () => {
    expect(shouldRetrieveDormantPartners("Mitra mana saja yang lama tidak terjual dalam 1 bulan terakhir?")).toBe(true);
    expect(shouldRetrieveDormantPartners("List mitra yang tidak ada status penjualan 2 minggu")).toBe(true);
    expect(shouldRetrieveDormantPartners("Berapa stok gudang pusat sekarang?")).toBe(false);

    expect(extractDormantDaysThreshold("mitra tidak terjual 2 minggu")).toBe(14);
    expect(extractDormantDaysThreshold("mitra tidak laku 1 bulan")).toBe(30);
    expect(extractDormantDaysThreshold("mitra stagnan 2 bulan")).toBe(60);
    expect(extractDormantDaysThreshold("mitra pasif 10 hari")).toBe(10);
  });

  test("formatWibDateLabels menghasilkan label tanggal, jam WIB, bulan, dan selisih hari", () => {
    const now = Date.parse("2026-12-17T11:30:00.000Z"); // 18:30 WIB
    const target = new Date("2026-12-03T02:15:00.000Z"); // 09:15 WIB (14 hari lalu)
    const labels = formatWibDateLabels(target, now);
    expect(labels.date_wib).toBe("2026-12-03");
    expect(labels.time_wib).toBe("09:15 WIB");
    expect(labels.month_label).toBe("Desember 2026");
    expect(labels.day_date_label).toContain("3 Desember 2026");
    expect(labels.days_ago).toBe(14);
  });
});
