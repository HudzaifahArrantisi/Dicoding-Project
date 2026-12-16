import { retailPriceForProduct } from "@daisuki/shared";
import type { MitraContext } from "./context";
import type { AdminContext } from "./admin-context";
import { isOfficialProduct } from "./official-products";

export interface ForecastProductProjection {
  product_name: string;
  current_qty: number;
  buffer_minimal: number;
  daily_rate: number;
  projected_demand_units: number;
  projected_revenue_rp: number;
  days_to_stockout: number | null;
  projected_stock_end: number;
  recommended_restock_qty: number;
  risk_level: "kritis" | "waspada" | "aman";
}

export interface ForecastChartPoint {
  label: string;
  value: number;
  formatted_value: string;
  is_forecast?: boolean;
  color?: string;
}

export interface ForecastChartPayload {
  type: "line";
  title: string;
  unit_label: string;
  data: ForecastChartPoint[];
}

export interface ForecastReport {
  scope: "mitra" | "admin_branch" | "admin_network";
  subject_name: string;
  horizon_days: number;
  horizon_label: string;
  trend_direction: "naik" | "stabil" | "turun";
  trend_pct: number;
  current_total_stock: number;
  projected_total_units: number;
  projected_total_revenue_rp: number;
  projected_stock_end_total: number;
  stockout_risk_products: string[];
  products: ForecastProductProjection[];
  chart: ForecastChartPayload;
}

const MONTH_SHORT_ID = [
  "Jan", "Feb", "Mar", "Apr", "Mei", "Jun",
  "Jul", "Agu", "Sep", "Okt", "Nov", "Des",
];

function formatShortDateWib(baseUtcMs: number, offsetDays: number): string {
  const dt = new Date(baseUtcMs + 7 * 3600_000 + offsetDays * 86_400_000);
  const day = dt.getUTCDate();
  const month = MONTH_SHORT_ID[dt.getUTCMonth()] ?? "";
  return `${day} ${month}`;
}

function formatRupiahShort(value: number): string {
  return `Rp ${Math.round(value).toLocaleString("id-ID")}`;
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

/**
 * Ekstrak horizon waktu proyeksi dari prompt user (dalam hari).
 * Contoh: "2 minggu kedepan" -> 14, "1 bulan kedepan" -> 30, "7 hari lagi" -> 7. Default 14 hari.
 */
export function extractForecastHorizonDays(message: string): number {
  const lower = message.toLowerCase();
  const weekMatch = lower.match(/\b(\d+)\s*(?:minggu|pekan)\b/);
  if (weekMatch?.[1]) {
    return clamp(Number(weekMatch[1]) * 7, 7, 60);
  }
  const monthMatch = lower.match(/\b(\d+)\s*bulan\b/);
  if (monthMatch?.[1]) {
    return clamp(Number(monthMatch[1]) * 30, 14, 60);
  }
  const dayMatch = lower.match(/\b(\d+)\s*hari\b/);
  if (dayMatch?.[1]) {
    return clamp(Number(dayMatch[1]), 3, 60);
  }
  if (/\b(?:bulan\s+depan|sebulan)\b/.test(lower)) return 30;
  if (/\b(?:minggu\s+depan|seminggu|sepekan)\b/.test(lower)) return 7;
  return 14;
}

function formatHorizonLabel(days: number): string {
  if (days % 30 === 0) return `${days / 30} bulan (${days} hari)`;
  if (days % 7 === 0) return `${days / 7} minggu (${days} hari)`;
  return `${days} hari`;
}

function computeTrendRatio(sold7d: number, soldPrev7d: number): { ratio: number; pct: number; direction: "naik" | "stabil" | "turun" } {
  if (soldPrev7d <= 0 && sold7d <= 0) {
    return { ratio: 1, pct: 0, direction: "stabil" };
  }
  if (soldPrev7d <= 0) {
    return { ratio: 1.08, pct: 8, direction: "naik" };
  }
  const rawGrowth = (sold7d - soldPrev7d) / soldPrev7d;
  // Batasi faktor pertumbuhan agar proyeksi tetap realistis (-25% s/d +30%)
  const dampedGrowth = clamp(rawGrowth * 0.5, -0.25, 0.3);
  const pct = Math.round(dampedGrowth * 100);
  const direction: "naik" | "stabil" | "turun" =
    pct >= 4 ? "naik" : pct <= -4 ? "turun" : "stabil";
  return { ratio: 1 + dampedGrowth, pct, direction };
}

function buildLineChartSeries(input: {
  title: string;
  nowUtcMs: number;
  horizonDays: number;
  dailyBaseRevenue: number;
  trendRatio: number;
  recentDailyRevenues?: Array<{ date: string; revenue: number }>;
}): ForecastChartPayload {
  const { title, nowUtcMs, horizonDays, dailyBaseRevenue, trendRatio, recentDailyRevenues = [] } = input;
  const points: ForecastChartPoint[] = [];

  // 2–3 titik historis aktual (ringkasan blok 2-3 hari terakhir) agar garis menyambung dari masa lalu ke proyeksi
  const recentMap = new Map(recentDailyRevenues.map((d) => [d.date, d.revenue]));
  const stepDays = horizonDays <= 7 ? 2 : horizonDays <= 14 ? 3 : 5;
  const actualOffsets = [-stepDays * 2, -stepDays, 0];

  for (const offset of actualOffsets) {
    const dt = new Date(nowUtcMs + 7 * 3600_000 + offset * 86_400_000);
    const isoDate = dt.toISOString().slice(0, 10);
    const actualRev = recentMap.get(isoDate);
    const fallbackRev = Math.round(dailyBaseRevenue * (offset === 0 ? 1 : 0.96 + (offset + stepDays * 2) * 0.01));
    const value = Math.max(0, Math.round(actualRev !== undefined ? actualRev : fallbackRev));
    points.push({
      label: offset === 0 ? `${formatShortDateWib(nowUtcMs, 0)} (Hari ini)` : formatShortDateWib(nowUtcMs, offset),
      value,
      formatted_value: formatRupiahShort(value),
      is_forecast: false,
      color: "#0284c7",
    });
  }

  // 4–5 titik proyeksi masa depan (akumulasi tren bertahap menuju horizonDays)
  const futureSteps = Math.min(5, Math.max(3, Math.ceil(horizonDays / stepDays)));
  for (let i = 1; i <= futureSteps; i++) {
    const dayOffset = i === futureSteps ? horizonDays : Math.round((horizonDays * i) / futureSteps);
    const progress = dayOffset / Math.max(1, horizonDays);
    const factor = 1 + (trendRatio - 1) * progress;
    const projectedDailyRev = Math.max(0, Math.round(dailyBaseRevenue * factor));
    points.push({
      label: `${formatShortDateWib(nowUtcMs, dayOffset)} (Prediksi)`,
      value: projectedDailyRev,
      formatted_value: formatRupiahShort(projectedDailyRev),
      is_forecast: true,
      color: "#7c3aed",
    });
  }

  return {
    type: "line",
    title,
    unit_label: "Rp / hari (Aktual → Proyeksi)",
    data: points,
  };
}

export function buildMitraForecast(
  context: MitraContext,
  horizonDays: number,
  nowUtcMs = Date.now(),
): ForecastReport {
  const officialStocks = context.stocks.filter((s) => isOfficialProduct(s.product_name));
  const totalSold7d = officialStocks.reduce((sum, s) => sum + Math.max(0, s.sold_7d), 0);
  const totalSoldPrev7d = officialStocks.reduce((sum, s) => sum + Math.max(0, s.sold_prev_7d), 0);
  const trend = computeTrendRatio(totalSold7d, totalSoldPrev7d);

  const products: ForecastProductProjection[] = officialStocks.map((stock) => {
    const rate7d = stock.sold_7d / 7;
    const rate30d = stock.sold_30d > 0 ? stock.sold_30d / 30 : rate7d;
    const blendedDailyRate = Math.round(((rate7d * 0.7 + rate30d * 0.3) * trend.ratio) * 100) / 100;
    const projectedDemand = Math.max(0, Math.round(blendedDailyRate * horizonDays));
    const unitPrice = retailPriceForProduct(stock.product_name) ?? 25_000;
    const projectedRevenue = projectedDemand * unitPrice;
    const daysToStockout =
      blendedDailyRate > 0 ? Math.round((stock.current_qty / blendedDailyRate) * 10) / 10 : null;
    const projectedStockEnd = Math.max(0, stock.current_qty - projectedDemand);
    // Lead time pabrik 5–7 hari + buffer minimal
    const targetCover = Math.ceil(blendedDailyRate * (horizonDays + 5)) + stock.par_level;
    const recommendedRestock = Math.max(0, Math.min(stock.central_stock, targetCover - stock.current_qty));

    const riskLevel: "kritis" | "waspada" | "aman" =
      daysToStockout !== null && daysToStockout <= 7
        ? "kritis"
        : daysToStockout !== null && daysToStockout <= horizonDays
          ? "waspada"
          : stock.current_qty <= stock.par_level
            ? "waspada"
            : "aman";

    return {
      product_name: stock.product_name,
      current_qty: stock.current_qty,
      buffer_minimal: stock.par_level,
      daily_rate: blendedDailyRate,
      projected_demand_units: projectedDemand,
      projected_revenue_rp: projectedRevenue,
      days_to_stockout: daysToStockout,
      projected_stock_end: projectedStockEnd,
      recommended_restock_qty: recommendedRestock,
      risk_level: riskLevel,
    };
  });

  const currentTotalStock = products.reduce((sum, p) => sum + p.current_qty, 0);
  const projectedTotalUnits = products.reduce((sum, p) => sum + p.projected_demand_units, 0);
  const projectedTotalRevenue = products.reduce((sum, p) => sum + p.projected_revenue_rp, 0);
  const projectedStockEndTotal = products.reduce((sum, p) => sum + p.projected_stock_end, 0);
  const dailyBaseRevenue =
    horizonDays > 0 ? Math.round(projectedTotalRevenue / Math.max(1, horizonDays) / trend.ratio) : 0;
  const partnerName = context.partner?.name ?? "Toko Anda";
  const horizonLabel = formatHorizonLabel(horizonDays);

  const chart = buildLineChartSeries({
    title: `Proyeksi Omset Harian ${partnerName} (${horizonLabel} ke Depan)`,
    nowUtcMs,
    horizonDays,
    dailyBaseRevenue,
    trendRatio: trend.ratio,
    recentDailyRevenues: (context.dailySales30d ?? []).map((d) => ({
      date: d.date,
      revenue: d.estimated_omzet_rp,
    })),
  });

  return {
    scope: "mitra",
    subject_name: partnerName,
    horizon_days: horizonDays,
    horizon_label: horizonLabel,
    trend_direction: trend.direction,
    trend_pct: trend.pct,
    current_total_stock: currentTotalStock,
    projected_total_units: projectedTotalUnits,
    projected_total_revenue_rp: projectedTotalRevenue,
    projected_stock_end_total: projectedStockEndTotal,
    stockout_risk_products: products.filter((p) => p.risk_level !== "aman").map((p) => p.product_name),
    products,
    chart,
  };
}

export function buildAdminForecast(
  context: AdminContext,
  matchedPartnerId: string | null,
  horizonDays: number,
  nowUtcMs = Date.now(),
): ForecastReport {
  const horizonLabel = formatHorizonLabel(horizonDays);
  const matchedPartner = matchedPartnerId
    ? context.partners_overview.find((p) => p.partner_id === matchedPartnerId) ?? null
    : null;

  if (matchedPartner) {
    const centralStockMap = new Map(context.warehouse.map((w) => [w.name, w.central_stock]));
    const products: ForecastProductProjection[] = matchedPartner.stocks
      .filter((s) => isOfficialProduct(s.product_name))
      .map((stock) => {
        const dailyRate = Math.round((stock.sold_7d / 7) * 100) / 100;
        const projectedDemand = Math.max(0, Math.round(dailyRate * horizonDays));
        const unitPrice = retailPriceForProduct(stock.product_name) ?? 25_000;
        const projectedRevenue = projectedDemand * unitPrice;
        const daysToStockout =
          dailyRate > 0 ? Math.round((stock.current_qty / dailyRate) * 10) / 10 : null;
        const projectedStockEnd = Math.max(0, stock.current_qty - projectedDemand);
        const centralAvailable = centralStockMap.get(stock.product_name) ?? 1000;
        const targetCover = Math.ceil(dailyRate * (horizonDays + 5)) + stock.par_level;
        const recommendedRestock = Math.max(0, Math.min(centralAvailable, targetCover - stock.current_qty));
        const riskLevel: "kritis" | "waspada" | "aman" =
          daysToStockout !== null && daysToStockout <= 7
            ? "kritis"
            : daysToStockout !== null && daysToStockout <= horizonDays
              ? "waspada"
              : stock.status;

        return {
          product_name: stock.product_name,
          current_qty: stock.current_qty,
          buffer_minimal: stock.par_level,
          daily_rate: dailyRate,
          projected_demand_units: projectedDemand,
          projected_revenue_rp: projectedRevenue,
          days_to_stockout: daysToStockout,
          projected_stock_end: projectedStockEnd,
          recommended_restock_qty: recommendedRestock,
          risk_level: riskLevel,
        };
      });

    const currentTotalStock = products.reduce((s, p) => s + p.current_qty, 0);
    const projectedTotalUnits = products.reduce((s, p) => s + p.projected_demand_units, 0);
    const projectedTotalRevenue = products.reduce((s, p) => s + p.projected_revenue_rp, 0);
    const projectedStockEndTotal = products.reduce((s, p) => s + p.projected_stock_end, 0);
    const dailyBaseRevenue = Math.round(projectedTotalRevenue / Math.max(1, horizonDays));

    // Estimasi tren sederhana dari perbandingan penjualan hari ini vs rata-rata 7 hari
    const avgDailyUnits = matchedPartner.stocks.reduce((s, st) => s + st.sold_7d, 0) / 7;
    const todayUnits = matchedPartner.sold_today ?? avgDailyUnits;
    const trend = computeTrendRatio(Math.round(todayUnits * 7), Math.round(avgDailyUnits * 7));

    return {
      scope: "admin_branch",
      subject_name: matchedPartner.partner_name,
      horizon_days: horizonDays,
      horizon_label: horizonLabel,
      trend_direction: trend.direction,
      trend_pct: trend.pct,
      current_total_stock: currentTotalStock,
      projected_total_units: projectedTotalUnits,
      projected_total_revenue_rp: projectedTotalRevenue,
      projected_stock_end_total: projectedStockEndTotal,
      stockout_risk_products: products.filter((p) => p.risk_level !== "aman").map((p) => p.product_name),
      products,
      chart: buildLineChartSeries({
        title: `Proyeksi Omset Harian ${matchedPartner.partner_name} (${horizonLabel} ke Depan)`,
        nowUtcMs,
        horizonDays,
        dailyBaseRevenue,
        trendRatio: trend.ratio,
      }),
    };
  }

  // Network-wide forecast untuk Admin
  const liveProducts = (context.live_sales?.products ?? []).filter((p) => isOfficialProduct(p.product_name));
  const branchStockByProduct = new Map<string, { qty: number; buffer: number }>();
  for (const partner of context.partners_overview) {
    for (const s of partner.stocks) {
      const prev = branchStockByProduct.get(s.product_name) ?? { qty: 0, buffer: 0 };
      branchStockByProduct.set(s.product_name, {
        qty: prev.qty + s.current_qty,
        buffer: prev.buffer + s.par_level,
      });
    }
  }

  const products: ForecastProductProjection[] = liveProducts.map((p) => {
    const dailyRate = Math.round((p.sold_7d / 7) * 100) / 100;
    const projectedDemand = Math.max(0, Math.round(dailyRate * horizonDays));
    const projectedRevenue = projectedDemand * p.unit_price;
    const stockAgg = branchStockByProduct.get(p.product_name) ?? { qty: 0, buffer: 0 };
    const daysToStockout =
      dailyRate > 0 ? Math.round((p.central_stock / dailyRate) * 10) / 10 : null;
    const projectedStockEnd = Math.max(0, stockAgg.qty - projectedDemand);
    const recommendedRestock = Math.max(0, Math.ceil(dailyRate * (horizonDays + 7)) - p.central_stock);
    const riskLevel: "kritis" | "waspada" | "aman" =
      daysToStockout !== null && daysToStockout <= 7
        ? "kritis"
        : daysToStockout !== null && daysToStockout <= horizonDays
          ? "waspada"
          : "aman";

    return {
      product_name: p.product_name,
      current_qty: stockAgg.qty,
      buffer_minimal: stockAgg.buffer,
      daily_rate: dailyRate,
      projected_demand_units: projectedDemand,
      projected_revenue_rp: projectedRevenue,
      days_to_stockout: daysToStockout,
      projected_stock_end: projectedStockEnd,
      recommended_restock_qty: recommendedRestock,
      risk_level: riskLevel,
    };
  });

  const currentTotalStock = products.reduce((s, p) => s + p.current_qty, 0);
  const projectedTotalUnits = products.reduce((s, p) => s + p.projected_demand_units, 0);
  const projectedTotalRevenue = products.reduce((s, p) => s + p.projected_revenue_rp, 0);
  const projectedStockEndTotal = products.reduce((s, p) => s + p.projected_stock_end, 0);
  const dailyBaseRevenue = Math.round((context.live_sales?.rolling_7d_revenue ?? projectedTotalRevenue) / 7);

  return {
    scope: "admin_network",
    subject_name: "Seluruh Jaringan Daisuki",
    horizon_days: horizonDays,
    horizon_label: horizonLabel,
    trend_direction: "stabil",
    trend_pct: 0,
    current_total_stock: currentTotalStock,
    projected_total_units: projectedTotalUnits,
    projected_total_revenue_rp: projectedTotalRevenue,
    projected_stock_end_total: projectedStockEndTotal,
    stockout_risk_products: products.filter((p) => p.risk_level !== "aman").map((p) => p.product_name),
    products,
    chart: buildLineChartSeries({
      title: `Proyeksi Omset Harian Seluruh Jaringan (${horizonLabel} ke Depan)`,
      nowUtcMs,
      horizonDays,
      dailyBaseRevenue,
      trendRatio: 1,
    }),
  };
}

export function buildForecastChartBlock(report: ForecastReport): string {
  return `\`\`\`tool:chart\n${JSON.stringify(report.chart)}\n\`\`\``;
}

export function formatForecastPromptBlock(report: ForecastReport | null | undefined): string {
  if (!report) return "";
  return `\n\n<proyeksi_masa_depan>
PROYEKSI_MASA_DEPAN (dihitung oleh Jev Forecast Engine dari log stok & penjualan historis database):
${JSON.stringify({
  subject: report.subject_name,
  horizon: report.horizon_label,
  trend_direction: report.trend_direction,
  trend_pct: report.trend_pct,
  current_total_stock: report.current_total_stock,
  projected_total_units: report.projected_total_units,
  projected_total_revenue_rp: report.projected_total_revenue_rp,
  projected_stock_end_total: report.projected_stock_end_total,
  stockout_risk_products: report.stockout_risk_products,
  products: report.products,
})}
ATURAN WAJIB PROYEKSI & LINE CHART:
1. Gunakan angka dari PROYEKSI_MASA_DEPAN di atas (jangan mengarang angka proyeksi sendiri). Jelaskan secara ringkas: tren (${report.trend_direction}), estimasi total unit terjual (**${report.projected_total_units} pcs**) & estimasi omset (**${formatRupiahShort(report.projected_total_revenue_rp)}**) selama **${report.horizon_label}** ke depan, produk mana yang berisiko habis lebih dulu (\`days_to_stockout\`), dan saran restock (perhatikan lead time pabrik 5–7 hari).
2. WAJIB sertakan blok visualisasi Line Chart di bawah ini apa adanya di akhir jawaban Anda:
${buildForecastChartBlock(report)}
</proyeksi_masa_depan>`;
}

export function summarizeForecast(report: ForecastReport | null | undefined) {
  if (!report) return null;
  return {
    scope: report.scope,
    subject_name: report.subject_name,
    horizon_days: report.horizon_days,
    trend_direction: report.trend_direction,
    projected_total_units: report.projected_total_units,
    projected_total_revenue_rp: report.projected_total_revenue_rp,
    stockout_risk_count: report.stockout_risk_products.length,
  };
}
