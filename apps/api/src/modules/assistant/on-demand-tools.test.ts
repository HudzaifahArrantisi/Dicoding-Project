import { describe, expect, test } from "bun:test";
import type { AdminPartnerSummary } from "./admin-context";
import {
  buildBranchComparisonFacts,
  extractPoNumbers,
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
});
