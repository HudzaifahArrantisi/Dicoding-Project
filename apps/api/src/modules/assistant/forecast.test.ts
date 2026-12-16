import { describe, expect, it } from "bun:test";
import {
  buildAdminForecast,
  buildForecastChartBlock,
  buildMitraForecast,
  extractForecastHorizonDays,
  formatForecastPromptBlock,
} from "./forecast";
import type { MitraContext } from "./context";
import type { AdminContext } from "./admin-context";

describe("Jev Future Forecast Engine + Line Chart", () => {
  it("mengekstrak horizon waktu dari prompt dengan benar", () => {
    expect(extractForecastHorizonDays("gimana keadaan cabang mitra 1 dalam 2 minggu kedepan??")).toBe(14);
    expect(extractForecastHorizonDays("coba analisis perkembangan kemungkinan dalam 2 minggu ke depan")).toBe(14);
    expect(extractForecastHorizonDays("prediksi penjualan 1 bulan kedepan")).toBe(30);
    expect(extractForecastHorizonDays("proyeksi stok 10 hari mendatang")).toBe(10);
    expect(extractForecastHorizonDays("prediksi omset minggu depan")).toBe(7);
  });

  it("menghitung proyeksi 14 hari Mitra dan menghasilkan payload Line Chart Aktual -> Proyeksi", () => {
    const mockContext = {
      partner: {
        id: "p1",
        name: "Hotel Aruna Jakarta",
        type: "hotel",
        type_other: null,
        regency_name: "Jakarta Selatan",
        province_name: "DKI Jakarta",
        pic_name: "Budi",
      },
      stocks: [
        {
          product_id: "pr1",
          product_name: "Basreng Daun Jeruk",
          current_qty: 20,
          par_level: 10,
          central_stock: 500,
          sold_7d: 28,
          sold_prev_7d: 20,
          sold_30d: 100,
          report_count: 7,
          updated_at: new Date(),
        },
        {
          product_id: "pr2",
          product_name: "Seblak Jadul Instan",
          current_qty: 80,
          par_level: 10,
          central_stock: 400,
          sold_7d: 14,
          sold_prev_7d: 14,
          sold_30d: 60,
          report_count: 7,
          updated_at: new Date(),
        },
      ],
      orders: [],
      logs: [],
      weeklyFacts: null,
      dailySales30d: [],
    } as unknown as MitraContext;

    const report = buildMitraForecast(mockContext, 14, Date.parse("2026-12-16T10:00:00Z"));
    expect(report.scope).toBe("mitra");
    expect(report.horizon_days).toBe(14);
    expect(report.trend_direction).toBe("naik");
    expect(report.projected_total_units).toBeGreaterThan(0);
    expect(report.projected_total_revenue_rp).toBeGreaterThan(0);
    expect(report.stockout_risk_products).toContain("Basreng Daun Jeruk");

    expect(report.chart.type).toBe("line");
    expect(report.chart.data.some((pt) => pt.is_forecast === false)).toBe(true);
    expect(report.chart.data.some((pt) => pt.is_forecast === true)).toBe(true);

    const chartBlock = buildForecastChartBlock(report);
    expect(chartBlock).toContain("```tool:chart");
    expect(chartBlock).toContain('"type":"line"');

    const promptBlock = formatForecastPromptBlock(report);
    expect(promptBlock).toContain("<proyeksi_masa_depan>");
  });

  it("menghitung proyeksi cabang spesifik maupun seluruh jaringan untuk Admin", () => {
    const mockAdmin = {
      warehouse: [
        { id: "pr1", name: "Basreng Daun Jeruk", sku: "BSR", central_stock: 700, unit: "pcs" },
      ],
      partners_overview: [
        {
          partner_id: "p1",
          partner_name: "Mitra 1 Jakarta",
          partner_type: "cafe",
          city: "Jakarta",
          province: "DKI Jakarta",
          sold_today: 5,
          stocks: [
            {
              product_name: "Basreng Daun Jeruk",
              current_qty: 15,
              par_level: 10,
              status: "waspada",
              sold_7d: 21,
            },
          ],
        },
      ],
      live_sales: {
        today_date_wib: "2026-12-16",
        rolling_7d_revenue: 1_750_000,
        products: [
          {
            product_name: "Basreng Daun Jeruk",
            unit_price: 25_000,
            central_stock: 700,
            sold_today: 10,
            revenue_today: 250_000,
            sold_7d: 70,
            revenue_7d: 1_750_000,
            sold_current_week: 40,
            revenue_current_week: 1_000_000,
          },
        ],
      },
    } as unknown as AdminContext;

    const branchReport = buildAdminForecast(mockAdmin, "p1", 14, Date.parse("2026-12-16T10:00:00Z"));
    expect(branchReport.scope).toBe("admin_branch");
    expect(branchReport.subject_name).toBe("Mitra 1 Jakarta");
    expect(branchReport.chart.type).toBe("line");

    const networkReport = buildAdminForecast(mockAdmin, null, 14, Date.parse("2026-12-16T10:00:00Z"));
    expect(networkReport.scope).toBe("admin_network");
    expect(networkReport.projected_total_units).toBe(140);
  });
});
