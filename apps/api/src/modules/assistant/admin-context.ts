import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "../../db/client";
import { orderItems, orders, partners, products, stockLogs, stockRecalls } from "../../db/schema";
import { loadWeeklyFacts, type WeeklyFacts } from "./facts";
import { OFFICIAL_PRODUCTS } from "./official-products";
import { calculateRecallLoss, getStockStatus, isStale, RETAIL_PRICE_OTHER, RETAIL_PRICE_SEBLAK, retailPriceForProduct } from "@daisuki/shared";
import { retryTransientRead } from "../../lib/db-retry";
import { getWibCalendarWeekWindow } from "../orders/finance-week";

const MONTH_NAMES_ID = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
];
const DAY_NAMES_ID = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];

export function formatWibDateLabels(input: Date | string | null | undefined, nowMs = Date.now()) {
  if (!input) {
    return {
      date_wib: null as string | null,
      time_wib: null as string | null,
      month_label: null as string | null,
      day_date_label: null as string | null,
      days_ago: null as number | null,
    };
  }
  const dt = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(dt.getTime())) {
    return {
      date_wib: null as string | null,
      time_wib: null as string | null,
      month_label: null as string | null,
      day_date_label: null as string | null,
      days_ago: null as number | null,
    };
  }
  const wib = new Date(dt.getTime() + 7 * 3600_000);
  const year = wib.getUTCFullYear();
  const monthIdx = wib.getUTCMonth();
  const dayNum = wib.getUTCDate();
  const dayName = DAY_NAMES_ID[wib.getUTCDay()] ?? "";
  const monthName = MONTH_NAMES_ID[monthIdx] ?? "";
  const hh = String(wib.getUTCHours()).padStart(2, "0");
  const mm = String(wib.getUTCMinutes()).padStart(2, "0");
  const dateWib = `${year}-${String(monthIdx + 1).padStart(2, "0")}-${String(dayNum).padStart(2, "0")}`;
  const daysAgo = Math.max(0, Math.floor((nowMs - dt.getTime()) / 86_400_000));
  return {
    date_wib: dateWib,
    time_wib: `${hh}:${mm} WIB`,
    month_label: `${monthName} ${year}`,
    day_date_label: `${dayName}, ${dayNum} ${monthName} ${year}`,
    days_ago: daysAgo,
  };
}

export interface AdminWarehouseStock {
  id: string;
  name: string;
  sku: string;
  central_stock: number;
  unit: string;
}

export interface AdminCriticalBranchItem {
  partner_id: string;
  partner_name: string;
  partner_type: string;
  city: string;
  province: string;
  product_name: string;
  current_qty: number;
  par_level: number;
  status: "aman" | "waspada" | "kritis";
  is_stale: boolean;
  sold_7d: number;
}

export interface AdminPendingOrder {
  order_id: string;
  order_no: string;
  partner_name: string;
  partner_city: string;
  created_at: string;
  note: string | null;
  items: Array<{ product_name: string; qty_requested: number }>;
}

export interface AdminActiveShipment {
  order_id: string;
  order_no: string;
  partner_name: string;
  shipped_at: string | null;
  items: Array<{ product_name: string; qty_approved: number | null }>;
}

export interface AdminRecentLog {
  partner_name: string;
  product_name: string;
  qty_before: number;
  qty_after: number;
  source: string;
  created_at: string;
}

export interface AdminPartnerSummary {
  partner_id: string;
  partner_name: string;
  partner_type: string;
  city: string;
  province: string;
  district?: string;
  village?: string;
  address?: string;
  pic_name?: string;
  pic_phone?: string;
  today_date_wib?: string;
  sold_today?: number;
  revenue_today?: number;
  restock_today?: number;
  logs_today?: number;
  total_logs_all_time?: number;
  stocks: Array<{
    product_name: string;
    current_qty: number;
    par_level: number;
    status: "aman" | "waspada" | "kritis";
    sold_7d: number;
    logs_7d?: number;
    sold_today?: number;
    revenue_today?: number;
    restock_today?: number;
    logs_today?: number;
    last_updated_date_wib?: string | null;
    last_updated_time_wib?: string | null;
    last_updated_month_label?: string | null;
    last_updated_day_label?: string | null;
    days_since_update?: number | null;
  }>;
}

export interface PartnerDetailedLog {
  partner_id: string;
  partner_name: string;
  product_name: string;
  qty_before: number;
  qty_after: number;
  delta: number;
  source: string;
  day_wib: string;
  time_wib: string;
}

export interface AdminLiveProductSales {
  product_name: string;
  unit_price: number;
  central_stock: number;
  sold_today: number;
  revenue_today: number;
  sold_7d: number;
  revenue_7d: number;
  sold_current_week: number;
  revenue_current_week: number;
}

export interface AdminLiveSalesSummary {
  today_date_wib: string;
  current_week_number: number;
  current_week_label: string;
  current_week_start_date: string;
  current_week_end_date: string;
  today_units: number;
  today_revenue: number;
  rolling_7d_units: number;
  rolling_7d_revenue: number;
  current_week_units: number;
  current_week_revenue: number;
  current_week_partner_count: number;
  products: AdminLiveProductSales[];
}

export interface AdminRecallSummaryItem {
  partner_name: string;
  status: "pending" | "completed";
  reason: string;
  total_qty: number;
  total_loss_rp: number;
  created_at: string;
  items: Array<{ product_name: string; quantity: number; loss_rp: number }>;
}

export interface AdminContext {
  warehouse: AdminWarehouseStock[];
  summary: {
    total_active_partners: number;
    critical_branches_count: number;
    warning_branches_count: number;
    safe_branches_count: number;
    stale_branches_count: number;
    pending_orders_count: number;
    active_shipments_count: number;
    total_central_stock: number;
  };
  critical_branches: AdminCriticalBranchItem[];
  pending_orders: AdminPendingOrder[];
  active_shipments: AdminActiveShipment[];
  recent_logs: AdminRecentLog[];
  partners_overview: AdminPartnerSummary[];
  weekly_facts: WeeklyFacts | null;
  live_sales?: AdminLiveSalesSummary;
  stock_recalls_summary?: {
    pending_count: number;
    completed_count: number;
    total_recalled_units: number;
    total_loss_rp: number;
    recalls: AdminRecallSummaryItem[];
  };
}

const ADMIN_CONTEXT_CACHE_TTL_MS = 5_000;
let cachedAdminContext: { value: AdminContext; expiresAt: number } | null = null;
let inflightAdminContext: Promise<AdminContext> | null = null;

export function invalidateAdminContextCache(): void {
  cachedAdminContext = null;
}

export async function loadPartnerRecentLogs(partnerIds: string[], limit = 20): Promise<PartnerDetailedLog[]> {
  if (!partnerIds.length) return [];
  const rows = await retryTransientRead(() =>
    db.execute<{
      partner_id: string;
      partner_name: string;
      product_name: string;
      qty_before: number;
      qty_after: number;
      source: string;
      day_wib: string;
      time_wib: string;
    }>(sql`
      SELECT
        sl.partner_id::text,
        pa.name AS partner_name,
        pr.name AS product_name,
        sl.qty_before::int,
        sl.qty_after::int,
        sl.source::text,
        to_char(sl.created_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD') AS day_wib,
        to_char(sl.created_at AT TIME ZONE 'Asia/Jakarta', 'HH24:MI:SS') AS time_wib
      FROM stock_logs sl
      JOIN partners pa ON pa.id = sl.partner_id
      JOIN products pr ON pr.id = sl.product_id
      WHERE sl.partner_id = ANY(${sql.raw(`ARRAY[${partnerIds.map((id) => `'${id.replace(/[^0-9a-f-]/gi, "")}'::uuid`).join(",")}]`)})
        AND pr.name IN ('Seblak Jadul Instan', 'Basreng Daun Jeruk', 'Makaroni Daun Jeruk', 'Keripik Pisang Rasa Coklat')
      ORDER BY sl.created_at DESC, sl.id DESC
      LIMIT ${Math.max(1, Math.min(50, limit))}
    `),
  );
  return (rows as unknown as Array<{
    partner_id: string;
    partner_name: string;
    product_name: string;
    qty_before: number | string;
    qty_after: number | string;
    source: string;
    day_wib: string;
    time_wib: string;
  }>).map((r) => {
    const before = Number(r.qty_before);
    const after = Number(r.qty_after);
    return {
      partner_id: String(r.partner_id),
      partner_name: String(r.partner_name),
      product_name: String(r.product_name),
      qty_before: before,
      qty_after: after,
      delta: after - before,
      source: String(r.source),
      day_wib: String(r.day_wib),
      time_wib: String(r.time_wib),
    };
  });
}

export async function loadAdminContext(forceRefresh = false): Promise<AdminContext> {
  const now = Date.now();
  if (!forceRefresh && cachedAdminContext && now < cachedAdminContext.expiresAt) {
    return cachedAdminContext.value;
  }
  // Di Cloudflare Workers, jangan berbagi Promise in-flight lintas request.
  if (typeof Bun === "undefined") {
    const value = await fetchAdminContextFresh();
    cachedAdminContext = { value, expiresAt: Date.now() + ADMIN_CONTEXT_CACHE_TTL_MS };
    return value;
  }
  if (!forceRefresh && inflightAdminContext) {
    return inflightAdminContext;
  }

  const work = fetchAdminContextFresh()
    .then((value) => {
      cachedAdminContext = { value, expiresAt: Date.now() + ADMIN_CONTEXT_CACHE_TTL_MS };
      return value;
    })
    .finally(() => {
      if (inflightAdminContext === work) inflightAdminContext = null;
    });

  inflightAdminContext = work;
  return work;
}

async function fetchAdminContextFresh(): Promise<AdminContext> {
  return retryTransientRead(async () => {
    const weekWindow = getWibCalendarWeekWindow();
    const monthStr = weekWindow.month;
    const todayDay = weekWindow.todayDay;
    const todayDateWib = `${monthStr}-${String(todayDay).padStart(2, "0")}`;
    const currentWeekNumber = weekWindow.week;
    const weekStartDay = weekWindow.startDay;
    const weekEndDay = weekWindow.endDay;
    const weekStartDate = weekWindow.startDate;
    const weekEndDate = weekWindow.endDate;
    const todayStartIso = `${todayDateWib}T00:00:00+07:00`;
    const weekStartIso = weekWindow.startIso;
    const nextMonthStartIso = weekWindow.endExclusiveIso;
    const monthLabel = weekWindow.monthLabel;

    const [
      warehouseRows,
      partnerRows,
      stockRows,
      pendingOrderRows,
      shipmentOrderRows,
      logRows,
      weeklyFacts,
      liveProductSalesRows,
      liveWeekPartnerRows,
      partnerTotalLogsRows,
      recallRows,
    ] = await Promise.all([
      // 1. Gudang Pusat
      db.select({
        id: products.id,
        name: products.name,
        sku: products.sku,
        central_stock: products.central_stock,
        unit: products.unit,
      })
      .from(products)
      .where(and(eq(products.is_active, true), inArray(products.name, OFFICIAL_PRODUCTS)))
      .orderBy(products.name),

      // 2. Seluruh Mitra Aktif (termasuk profil PIC & alamat lengkap)
      db.select({
        id: partners.id,
        name: partners.name,
        type: partners.type,
        regency_name: partners.regency_name,
        province_name: partners.province_name,
        district_name: partners.district_name,
        village_name: partners.village_name,
        address: partners.address,
        pic_name: partners.pic_name,
        pic_phone: partners.pic_phone,
      })
      .from(partners)
      .where(eq(partners.is_active, true))
      .orderBy(partners.name),

      // 3. Stok Mitra Seluruh Cabang + Konsumsi 7 Hari & Hari Ini WIB
      db.execute(sql<{
        partner_id: string;
        partner_name: string;
        partner_type: string;
        city: string;
        province: string;
        product_id: string;
        product_name: string;
        current_qty: number;
        par_level: number;
        updated_at: Date;
        sold_7d: number;
        logs_7d: number;
        sold_today: number;
        restock_today: number;
        logs_today: number;
      }>`
        WITH sales AS (
          SELECT partner_id, product_id,
            COALESCE(SUM(qty_before - qty_after) FILTER (WHERE source = 'manual_update' AND qty_before > qty_after AND created_at >= NOW() - INTERVAL '7 days'), 0)::int AS sold_7d,
            COUNT(*) FILTER (WHERE source = 'manual_update' AND qty_before > qty_after AND created_at >= NOW() - INTERVAL '7 days')::int AS logs_7d,
            COALESCE(SUM(qty_before - qty_after) FILTER (WHERE source = 'manual_update' AND qty_before > qty_after AND created_at >= ${todayStartIso}::timestamptz), 0)::int AS sold_today,
            COALESCE(SUM(qty_after - qty_before) FILTER (WHERE source = 'order_received' AND qty_after > qty_before AND created_at >= ${todayStartIso}::timestamptz), 0)::int AS restock_today,
            COUNT(*) FILTER (WHERE created_at >= ${todayStartIso}::timestamptz)::int AS logs_today
          FROM stock_logs
          WHERE created_at >= NOW() - INTERVAL '7 days'
          GROUP BY partner_id, product_id
        )
        SELECT 
          ps.partner_id::text, pa.name AS partner_name, pa.type::text AS partner_type,
          COALESCE(pa.regency_name, '-')::text AS city, COALESCE(pa.province_name, '-')::text AS province,
          ps.product_id::text, pr.name AS product_name, ps.current_qty::int, ps.par_level::int,
          ps.updated_at, COALESCE(s.sold_7d, 0)::int AS sold_7d, COALESCE(s.logs_7d, 0)::int AS logs_7d,
          COALESCE(s.sold_today, 0)::int AS sold_today, COALESCE(s.restock_today, 0)::int AS restock_today,
          COALESCE(s.logs_today, 0)::int AS logs_today
        FROM partner_stocks ps
        JOIN partners pa ON pa.id = ps.partner_id AND pa.is_active = true
        JOIN products pr ON pr.id = ps.product_id AND pr.is_active = true
          AND pr.name IN ('Seblak Jadul Instan', 'Basreng Daun Jeruk', 'Makaroni Daun Jeruk', 'Keripik Pisang Rasa Coklat')
        LEFT JOIN sales s ON s.partner_id = ps.partner_id AND s.product_id = ps.product_id
        ORDER BY pa.name, pr.name
      `),

      // 4. Pesanan Menunggu Approval Admin
      db.select({
        id: orders.id,
        order_no: orders.order_no,
        partner_name: partners.name,
        partner_city: partners.regency_name,
        created_at: orders.created_at,
        note: orders.note,
      })
      .from(orders)
      .innerJoin(partners, eq(orders.partner_id, partners.id))
      .where(sql`${orders.status}::text in ('ditunda', 'diproses')`)
      .orderBy(desc(orders.created_at))
      .limit(20),

      // 5. Pesanan Dalam Pengiriman
      db.select({
        id: orders.id,
        order_no: orders.order_no,
        partner_name: partners.name,
        shipped_at: orders.shipped_at,
      })
      .from(orders)
      .innerJoin(partners, eq(orders.partner_id, partners.id))
      .where(eq(orders.status, "dalam_pengiriman"))
      .orderBy(desc(orders.shipped_at))
      .limit(15),

      // 6. Log Mutasi Stok Terbaru Seluruh Cabang
      db.select({
        partner_name: partners.name,
        product_name: products.name,
        qty_before: stockLogs.qty_before,
        qty_after: stockLogs.qty_after,
        source: stockLogs.source,
        created_at: stockLogs.created_at,
      })
      .from(stockLogs)
      .innerJoin(partners, eq(stockLogs.partner_id, partners.id))
      .innerJoin(products, eq(stockLogs.product_id, products.id))
      .where(inArray(products.name, OFFICIAL_PRODUCTS))
      .orderBy(desc(stockLogs.created_at))
      .limit(40),

      // 7. Fakta Analisis Mingguan (snapshot run terbit)
      loadWeeklyFacts(),

      // 8. Penjualan & Omzet Live Per Produk (sinkron dengan /orders/finance/summary & /orders/finance/weekly-history)
      db.execute<{
        product_name: string;
        central_stock: number;
        sold_today: number;
        revenue_today: string;
        sold_7d: number;
        revenue_7d: string;
        sold_current_week: number;
        revenue_current_week: string;
      }>(sql`
        SELECT
          pr.name AS product_name,
          pr.central_stock::int AS central_stock,
          COALESCE(SUM(sl.qty_before - sl.qty_after)
            FILTER (WHERE sl.created_at >= ((now() AT TIME ZONE 'Asia/Jakarta')::date::timestamp AT TIME ZONE 'Asia/Jakarta')), 0)::int AS sold_today,
          COALESCE(SUM((sl.qty_before - sl.qty_after) *
            CASE WHEN pr.sku = 'DSK-SB-001' THEN ${RETAIL_PRICE_SEBLAK}::bigint ELSE ${RETAIL_PRICE_OTHER}::bigint END)
            FILTER (WHERE sl.created_at >= ((now() AT TIME ZONE 'Asia/Jakarta')::date::timestamp AT TIME ZONE 'Asia/Jakarta')), 0)::text AS revenue_today,
          COALESCE(SUM(sl.qty_before - sl.qty_after)
            FILTER (WHERE sl.created_at >= now() - interval '7 days'), 0)::int AS sold_7d,
          COALESCE(SUM((sl.qty_before - sl.qty_after) *
            CASE WHEN pr.sku = 'DSK-SB-001' THEN ${RETAIL_PRICE_SEBLAK}::bigint ELSE ${RETAIL_PRICE_OTHER}::bigint END)
            FILTER (WHERE sl.created_at >= now() - interval '7 days'), 0)::text AS revenue_7d,
          COALESCE(SUM(sl.qty_before - sl.qty_after)
            FILTER (WHERE sl.created_at >= ${weekStartIso}::timestamptz AND sl.created_at < ${nextMonthStartIso}::timestamptz), 0)::int AS sold_current_week,
          COALESCE(SUM((sl.qty_before - sl.qty_after) *
            CASE WHEN pr.sku = 'DSK-SB-001' THEN ${RETAIL_PRICE_SEBLAK}::bigint ELSE ${RETAIL_PRICE_OTHER}::bigint END)
            FILTER (WHERE sl.created_at >= ${weekStartIso}::timestamptz AND sl.created_at < ${nextMonthStartIso}::timestamptz), 0)::text AS revenue_current_week
        FROM products pr
        LEFT JOIN stock_logs sl
          ON sl.product_id = pr.id
          AND sl.source = 'manual_update'
          AND sl.qty_before > sl.qty_after
          AND sl.created_at >= LEAST(now() - interval '7 days', ${weekStartIso}::timestamptz)
        WHERE pr.is_active = true
          AND pr.sku IN ('DSK-SB-001', 'DSK-BR-002', 'DSK-MK-003', 'DSK-KP-004')
        GROUP BY pr.id, pr.name, pr.central_stock
        ORDER BY sold_current_week DESC, sold_7d DESC, pr.name
      `),

      // 9. Jumlah Mitra Aktif Melapor Pada Pekan Berjalan
      db.execute<{ partner_count: number }>(sql`
        SELECT COUNT(DISTINCT sl.partner_id)::int AS partner_count
        FROM stock_logs sl
        JOIN products pr ON pr.id = sl.product_id
        WHERE sl.source = 'manual_update'
          AND sl.qty_before > sl.qty_after
          AND sl.created_at >= ${weekStartIso}::timestamptz
          AND sl.created_at < ${nextMonthStartIso}::timestamptz
          AND pr.sku IN ('DSK-SB-001', 'DSK-BR-002', 'DSK-MK-003', 'DSK-KP-004')
      `),

      // 10. Total Jumlah Log Sepanjang Waktu per Mitra
      db.execute<{ partner_id: string; total_logs: number }>(sql`
        SELECT sl.partner_id::text, COUNT(*)::int AS total_logs
        FROM stock_logs sl
        JOIN products pr ON pr.id = sl.product_id
        WHERE pr.sku IN ('DSK-SB-001', 'DSK-BR-002', 'DSK-MK-003', 'DSK-KP-004')
        GROUP BY sl.partner_id
      `),

      // 11. Daftar Penarikan Barang (Stock Recalls) untuk Hitung Kerugian
      db.select({
        partner_name: partners.name,
        reason: stockRecalls.reason,
        items: stockRecalls.items,
        status: stockRecalls.status,
        created_at: stockRecalls.created_at,
      })
      .from(stockRecalls)
      .innerJoin(partners, eq(stockRecalls.partner_id, partners.id))
      .orderBy(desc(stockRecalls.created_at))
      .limit(40),
    ]);

    // Ambil item pesanan untuk pending dan shipments
    const rawStockRows = (stockRows as unknown as Array<{
      partner_id: string;
      partner_name: string;
      partner_type: string;
      city: string;
      province: string;
      product_id: string;
      product_name: string;
      current_qty: number | string;
      par_level: number | string;
      updated_at: Date | string;
      sold_7d: number | string;
      logs_7d?: number | string;
      sold_today?: number | string;
      restock_today?: number | string;
      logs_today?: number | string;
    }>);

    const totalLogsByPartner = new Map<string, number>();
    for (const row of partnerTotalLogsRows as unknown as Array<{ partner_id: string; total_logs: number | string }>) {
      totalLogsByPartner.set(String(row.partner_id), Number(row.total_logs));
    }

    const orderIds = [...pendingOrderRows.map((o) => o.id), ...shipmentOrderRows.map((o) => o.id)];
    const items = orderIds.length ? await db.select({
      order_id: orderItems.order_id,
      product_name: products.name,
      qty_requested: orderItems.qty_requested,
      qty_approved: orderItems.qty_approved,
    })
    .from(orderItems)
    .innerJoin(products, eq(orderItems.product_id, products.id))
    .where(and(inArray(orderItems.order_id, orderIds), inArray(products.name, OFFICIAL_PRODUCTS))) : [];

    const itemsByOrder = new Map<string, typeof items>();
    for (const item of items) {
      const list = itemsByOrder.get(item.order_id) ?? [];
      list.push(item);
      itemsByOrder.set(item.order_id, list);
    }

    const pendingOrders: AdminPendingOrder[] = pendingOrderRows.map((o) => ({
      order_id: o.id,
      order_no: o.order_no,
      partner_name: o.partner_name,
      partner_city: o.partner_city || "-",
      created_at: o.created_at.toISOString(),
      note: o.note,
      items: (itemsByOrder.get(o.id) ?? []).map((i) => ({ product_name: i.product_name, qty_requested: i.qty_requested })),
    }));

    const activeShipments: AdminActiveShipment[] = shipmentOrderRows.map((o) => ({
      order_id: o.id,
      order_no: o.order_no,
      partner_name: o.partner_name,
      shipped_at: o.shipped_at ? o.shipped_at.toISOString() : null,
      items: (itemsByOrder.get(o.id) ?? []).map((i) => ({ product_name: i.product_name, qty_approved: i.qty_approved })),
    }));

    // Kelompokkan stok mitra (inisialisasi dari seluruh mitra aktif beserta profil PIC & alamat)
    const criticalBranches: AdminCriticalBranchItem[] = [];
    const partnerOverviewMap = new Map<string, AdminPartnerSummary>();
    for (const p of partnerRows) {
      partnerOverviewMap.set(p.id, {
        partner_id: p.id,
        partner_name: p.name,
        partner_type: p.type,
        city: p.regency_name || "-",
        province: p.province_name || "-",
        district: p.district_name || undefined,
        village: p.village_name || undefined,
        address: p.address || undefined,
        pic_name: p.pic_name || undefined,
        pic_phone: p.pic_phone || undefined,
        today_date_wib: todayDateWib,
        sold_today: 0,
        revenue_today: 0,
        restock_today: 0,
        logs_today: 0,
        total_logs_all_time: totalLogsByPartner.get(p.id) ?? 0,
        stocks: [],
      });
    }
    let criticalPartnersCount = 0;
    let warningPartnersCount = 0;
    let safePartnersCount = 0;
    let stalePartnersCount = 0;

    const partnerWorstStatus = new Map<string, "aman" | "waspada" | "kritis">();
    const partnerHasStale = new Map<string, boolean>();

    for (const row of rawStockRows) {
      const status = getStockStatus(Number(row.current_qty), Number(row.par_level));
      const stale = isStale(new Date(row.updated_at));

      if (status === "kritis") {
        criticalBranches.push({
          partner_id: String(row.partner_id),
          partner_name: String(row.partner_name),
          partner_type: String(row.partner_type),
          city: String(row.city),
          province: String(row.province),
          product_name: String(row.product_name),
          current_qty: Number(row.current_qty),
          par_level: Number(row.par_level),
          status,
          is_stale: stale,
          sold_7d: Number(row.sold_7d),
        });
      }

      // Track partner worst status
      const prevWorst = partnerWorstStatus.get(row.partner_id);
      if (!prevWorst || status === "kritis" || (status === "waspada" && prevWorst === "aman")) {
        partnerWorstStatus.set(row.partner_id, status);
      }
      if (stale) {
        partnerHasStale.set(row.partner_id, true);
      }

      // Group into partner summary
      let summary = partnerOverviewMap.get(row.partner_id);
      if (!summary) {
        summary = {
          partner_id: String(row.partner_id),
          partner_name: String(row.partner_name),
          partner_type: String(row.partner_type),
          city: String(row.city),
          province: String(row.province),
          today_date_wib: todayDateWib,
          sold_today: 0,
          revenue_today: 0,
          restock_today: 0,
          logs_today: 0,
          total_logs_all_time: totalLogsByPartner.get(String(row.partner_id)) ?? 0,
          stocks: [],
        };
        partnerOverviewMap.set(row.partner_id, summary);
      }
      const productName = String(row.product_name);
      const soldToday = Number(row.sold_today ?? 0);
      const restockToday = Number(row.restock_today ?? 0);
      const logsToday = Number(row.logs_today ?? 0);
      const revenueToday = soldToday * (retailPriceForProduct(productName) ?? RETAIL_PRICE_OTHER);
      summary.sold_today = (summary.sold_today ?? 0) + soldToday;
      summary.revenue_today = (summary.revenue_today ?? 0) + revenueToday;
      summary.restock_today = (summary.restock_today ?? 0) + restockToday;
      summary.logs_today = (summary.logs_today ?? 0) + logsToday;
      const updatedLabels = formatWibDateLabels(row.updated_at);
      summary.stocks.push({
        product_name: productName,
        current_qty: Number(row.current_qty),
        par_level: Number(row.par_level),
        status,
        sold_7d: Number(row.sold_7d),
        logs_7d: Number(row.logs_7d ?? 0),
        sold_today: soldToday,
        revenue_today: revenueToday,
        restock_today: restockToday,
        logs_today: logsToday,
        last_updated_date_wib: updatedLabels.date_wib,
        last_updated_time_wib: updatedLabels.time_wib,
        last_updated_month_label: updatedLabels.month_label,
        last_updated_day_label: updatedLabels.day_date_label,
        days_since_update: updatedLabels.days_ago,
      });
    }

    for (const [, status] of partnerWorstStatus) {
      if (status === "kritis") criticalPartnersCount++;
      else if (status === "waspada") warningPartnersCount++;
      else safePartnersCount++;
    }
    for (const [, hasStale] of partnerHasStale) {
      if (hasStale) stalePartnersCount++;
    }

    const warehouseStocks: AdminWarehouseStock[] = warehouseRows.map((p) => ({
      id: p.id,
      name: p.name,
      sku: p.sku,
      central_stock: p.central_stock,
      unit: p.unit,
    }));

    const totalCentralStock = warehouseStocks.reduce((sum, item) => sum + item.central_stock, 0);

    const liveProducts: AdminLiveProductSales[] = (
      liveProductSalesRows as unknown as Array<{
        product_name: string;
        central_stock: number | string;
        sold_today: number | string;
        revenue_today: string;
        sold_7d: number | string;
        revenue_7d: string;
        sold_current_week: number | string;
        revenue_current_week: string;
      }>
    ).map((row) => ({
      product_name: String(row.product_name),
      unit_price: retailPriceForProduct(String(row.product_name)) ?? RETAIL_PRICE_OTHER,
      central_stock: Number(row.central_stock),
      sold_today: Number(row.sold_today),
      revenue_today: Number(row.revenue_today),
      sold_7d: Number(row.sold_7d),
      revenue_7d: Number(row.revenue_7d),
      sold_current_week: Number(row.sold_current_week),
      revenue_current_week: Number(row.revenue_current_week),
    }));

    const livePartnerRow = (liveWeekPartnerRows as unknown as Array<{ partner_count: number | string }>)[0];
    const liveSales: AdminLiveSalesSummary = {
      today_date_wib: todayDateWib,
      current_week_number: currentWeekNumber,
      current_week_label: `Minggu ${currentWeekNumber} (${weekStartDay}–${weekEndDay} ${monthLabel})`,
      current_week_start_date: weekStartDate,
      current_week_end_date: weekEndDate,
      today_units: liveProducts.reduce((s, p) => s + p.sold_today, 0),
      today_revenue: liveProducts.reduce((s, p) => s + p.revenue_today, 0),
      rolling_7d_units: liveProducts.reduce((s, p) => s + p.sold_7d, 0),
      rolling_7d_revenue: liveProducts.reduce((s, p) => s + p.revenue_7d, 0),
      current_week_units: liveProducts.reduce((s, p) => s + p.sold_current_week, 0),
      current_week_revenue: liveProducts.reduce((s, p) => s + p.revenue_current_week, 0),
      current_week_partner_count: Number(livePartnerRow?.partner_count ?? 0),
      products: liveProducts,
    };

    return {
      warehouse: warehouseStocks,
      summary: {
        total_active_partners: partnerRows.length,
        critical_branches_count: criticalPartnersCount,
        warning_branches_count: warningPartnersCount,
        safe_branches_count: safePartnersCount,
        stale_branches_count: stalePartnersCount,
        pending_orders_count: pendingOrders.length,
        active_shipments_count: activeShipments.length,
        total_central_stock: totalCentralStock,
      },
      critical_branches: criticalBranches,
      pending_orders: pendingOrders,
      active_shipments: activeShipments,
      recent_logs: logRows.map((l) => ({
        partner_name: l.partner_name,
        product_name: l.product_name,
        qty_before: l.qty_before,
        qty_after: l.qty_after,
        source: l.source,
        created_at: l.created_at.toISOString(),
      })),
      partners_overview: Array.from(partnerOverviewMap.values()),
      weekly_facts: weeklyFacts,
      live_sales: liveSales,
      stock_recalls_summary: (() => {
        const recalls: AdminRecallSummaryItem[] = recallRows.map((row) => {
          const loss = calculateRecallLoss(row.items);
          return {
            partner_name: row.partner_name,
            status: row.status,
            reason: row.reason,
            total_qty: loss.total_qty,
            total_loss_rp: loss.total_loss_rp,
            created_at: row.created_at.toISOString(),
            items: loss.items.map(({ product_name, quantity, loss_rp }) => ({
              product_name,
              quantity,
              loss_rp,
            })),
          };
        });
        return {
          pending_count: recalls.filter((r) => r.status === "pending").length,
          completed_count: recalls.filter((r) => r.status === "completed").length,
          total_recalled_units: recalls.reduce((sum, r) => sum + r.total_qty, 0),
          total_loss_rp: recalls.reduce((sum, r) => sum + r.total_loss_rp, 0),
          recalls: recalls.slice(0, 20),
        };
      })(),
    };
  });
}
