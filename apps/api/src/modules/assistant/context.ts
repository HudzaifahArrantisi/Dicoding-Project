import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { RETAIL_PRICE_OTHER, RETAIL_PRICE_SEBLAK } from "@daisuki/shared";
import { db } from "../../db/client";
import { orderItems, orders, partners, products, stockLogs } from "../../db/schema";
import { loadWeeklyFacts, type WeeklyFacts } from "./facts";
import { OFFICIAL_PRODUCTS, isOfficialProduct } from "./official-products";
import {
  getWibCalendarWeekWindow,
  getWibMonthCalendarWeeks,
  getWibRolling7DayWindow,
  type WibCalendarWeekWindow,
  type WibRolling7DayWindow,
} from "../orders/finance-week";
import { requestedHistoricalDays, requestedHistoricalMonths } from "./historical-consumption";

export interface ModelRecord {
  partner_id: string;
  partner_name: string;
  partner_type: string;
  product_id: string;
  product_name: string;
  current_qty: number;
  par_level: number;
  central_stock: number;
  sold_7d: number;
  sold_current_week?: number;
  sold_prev_7d: number;
  sold_30d: number;
  report_count: number;
  critical_count: number;
  requested_30d: number;
  approved_30d: number;
  has_active_order: boolean;
  updated_at: Date;
}

export interface PartnerDailySalesRecord {
  date: string;
  units_sold: number;
  estimated_omzet_rp: number;
  units_restocked: number;
}

export interface PartnerMonthlySalesRecord {
  month: string;
  units_sold: number;
  estimated_omzet_rp: number;
  units_restocked: number;
}

export interface PartnerDateLogRecord {
  date: string;
  time_wib: string;
  product_name: string;
  qty_before: number;
  qty_after: number;
  delta: number;
  source: string;
}

export interface PartnerDateProductSummary {
  product_name: string;
  units_sold: number;
  estimated_omzet_rp: number;
  units_restocked: number;
  log_count: number;
}

export interface PartnerRequestedDateBreakdown {
  date: string;
  total_units_sold: number;
  total_omzet_rp: number;
  total_units_restocked: number;
  log_count: number;
  items: PartnerDateProductSummary[];
}

export interface PartnerYearlySummary {
  year: number;
  empty_months: string[];
  active_months_range: string | null;
  total_units_sold: number;
  total_omzet_rp: number;
  total_units_restocked: number;
  active_days_count: number;
  monthly_breakdown: Array<{
    month: string;
    month_label: string;
    units_sold: number;
    estimated_omzet_rp: number;
    units_restocked: number;
    active_days: number;
  }>;
  highest_month: {
    month: string;
    month_label: string;
    units_sold: number;
    estimated_omzet_rp: number;
  } | null;
  highest_week: {
    month: string;
    month_label: string;
    week_number: number;
    start_date: string;
    end_date: string;
    label: string;
    units_sold: number;
    estimated_omzet_rp: number;
  } | null;
  highest_day: {
    date: string;
    day_name: string;
    full_date_label: string;
    units_sold: number;
    estimated_omzet_rp: number;
  } | null;
  daily_breakdown: Array<{
    date: string;
    day_name: string;
    units_sold: number;
    estimated_omzet_rp: number;
    units_restocked: number;
  }>;
}

const ID_MONTH_NAMES = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
] as const;

const idWeekdayFormatter = new Intl.DateTimeFormat("id-ID", {
  weekday: "long",
  timeZone: "UTC",
});

const idFullDateFormatter = new Intl.DateTimeFormat("id-ID", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

export function computePartnerYearlySummary(
  year: number,
  dailyRows: readonly PartnerDailySalesRecord[],
): PartnerYearlySummary {
  const yearPrefix = `${year}-`;
  const rowsInYear = dailyRows
    .filter((row) => row.date.startsWith(yearPrefix))
    .sort((a, b) => a.date.localeCompare(b.date));

  const byMonth = new Map<string, { units_sold: number; estimated_omzet_rp: number; units_restocked: number; active_days: number }>();
  const weekTotals = new Map<string, {
    month: string;
    month_label: string;
    week_number: number;
    start_date: string;
    end_date: string;
    label: string;
    units_sold: number;
    estimated_omzet_rp: number;
  }>();

  let highestDay: PartnerYearlySummary["highest_day"] = null;
  const dailyBreakdown: PartnerYearlySummary["daily_breakdown"] = [];

  for (const row of rowsInYear) {
    const dt = new Date(`${row.date}T00:00:00Z`);
    const dayName = Number.isNaN(dt.getTime()) ? "" : idWeekdayFormatter.format(dt);
    const fullDateLabel = Number.isNaN(dt.getTime()) ? row.date : idFullDateFormatter.format(dt);

    dailyBreakdown.push({
      date: row.date,
      day_name: dayName,
      units_sold: row.units_sold,
      estimated_omzet_rp: row.estimated_omzet_rp,
      units_restocked: row.units_restocked,
    });

    const monthKey = row.date.slice(0, 7);
    const monthAcc = byMonth.get(monthKey) ?? {
      units_sold: 0,
      estimated_omzet_rp: 0,
      units_restocked: 0,
      active_days: 0,
    };
    monthAcc.units_sold += row.units_sold;
    monthAcc.estimated_omzet_rp += row.estimated_omzet_rp;
    monthAcc.units_restocked += row.units_restocked;
    monthAcc.active_days += 1;
    byMonth.set(monthKey, monthAcc);

    if (row.estimated_omzet_rp > 0 || row.units_sold > 0) {
      if (
        !highestDay ||
        row.estimated_omzet_rp > highestDay.estimated_omzet_rp ||
        (row.estimated_omzet_rp === highestDay.estimated_omzet_rp && row.units_sold > highestDay.units_sold)
      ) {
        highestDay = {
          date: row.date,
          day_name: dayName,
          full_date_label: fullDateLabel,
          units_sold: row.units_sold,
          estimated_omzet_rp: row.estimated_omzet_rp,
        };
      }

      const monthNum = Number(row.date.slice(5, 7));
      const dayNum = Number(row.date.slice(8, 10));
      const monthName = ID_MONTH_NAMES[monthNum - 1] ?? monthKey;
      const monthLabel = `${monthName} ${year}`;
      const weeks = getWibMonthCalendarWeeks(year, monthNum);
      const matchedWeek = weeks.find((w) => dayNum >= w.startDay && dayNum <= w.endDay);
      if (matchedWeek) {
        const weekKey = `${monthKey}-W${matchedWeek.week}`;
        const acc = weekTotals.get(weekKey) ?? {
          month: monthKey,
          month_label: monthLabel,
          week_number: matchedWeek.week,
          start_date: matchedWeek.startDate,
          end_date: matchedWeek.endDate,
          label: `Minggu ke-${matchedWeek.week} ${monthLabel} (${matchedWeek.startDay}–${matchedWeek.endDay} ${monthName})`,
          units_sold: 0,
          estimated_omzet_rp: 0,
        };
        acc.units_sold += row.units_sold;
        acc.estimated_omzet_rp += row.estimated_omzet_rp;
        weekTotals.set(weekKey, acc);
      }
    }
  }

  const emptyMonths: string[] = [];
  const activeMonths: PartnerYearlySummary["monthly_breakdown"] = [];
  let highestMonth: PartnerYearlySummary["highest_month"] = null;

  for (let m = 1; m <= 12; m++) {
    const monthKey = `${year}-${String(m).padStart(2, "0")}`;
    const monthLabel = `${ID_MONTH_NAMES[m - 1]} ${year}`;
    const acc = byMonth.get(monthKey);
    if (!acc || (acc.units_sold === 0 && acc.units_restocked === 0)) {
      emptyMonths.push(monthLabel);
    } else {
      const entry = {
        month: monthKey,
        month_label: monthLabel,
        units_sold: acc.units_sold,
        estimated_omzet_rp: acc.estimated_omzet_rp,
        units_restocked: acc.units_restocked,
        active_days: acc.active_days,
      };
      activeMonths.push(entry);
      if (
        acc.estimated_omzet_rp > 0 &&
        (!highestMonth ||
          acc.estimated_omzet_rp > highestMonth.estimated_omzet_rp ||
          (acc.estimated_omzet_rp === highestMonth.estimated_omzet_rp && acc.units_sold > highestMonth.units_sold))
      ) {
        highestMonth = {
          month: monthKey,
          month_label: monthLabel,
          units_sold: acc.units_sold,
          estimated_omzet_rp: acc.estimated_omzet_rp,
        };
      }
    }
  }

  let highestWeek: PartnerYearlySummary["highest_week"] = null;
  for (const w of weekTotals.values()) {
    if (
      !highestWeek ||
      w.estimated_omzet_rp > highestWeek.estimated_omzet_rp ||
      (w.estimated_omzet_rp === highestWeek.estimated_omzet_rp && w.units_sold > highestWeek.units_sold)
    ) {
      highestWeek = w;
    }
  }

  const activeMonthsRange =
    activeMonths.length > 0
      ? activeMonths.length === 1
        ? activeMonths[0].month_label
        : `${activeMonths[0].month_label} – ${activeMonths[activeMonths.length - 1].month_label}`
      : null;

  return {
    year,
    empty_months: emptyMonths,
    active_months_range: activeMonthsRange,
    total_units_sold: activeMonths.reduce((s, m) => s + m.units_sold, 0),
    total_omzet_rp: activeMonths.reduce((s, m) => s + m.estimated_omzet_rp, 0),
    total_units_restocked: activeMonths.reduce((s, m) => s + m.units_restocked, 0),
    active_days_count: dailyBreakdown.length,
    monthly_breakdown: activeMonths,
    highest_month: highestMonth,
    highest_week: highestWeek,
    highest_day: highestDay,
    daily_breakdown: dailyBreakdown,
  };
}

export async function loadMitraContext(partnerId: string, queryMessage = "") {
  const weekWindow: WibCalendarWeekWindow = getWibCalendarWeekWindow();
  const last7dWindow: WibRolling7DayWindow = getWibRolling7DayWindow();
  const requestedMonths = queryMessage ? requestedHistoricalMonths(queryMessage) : [];
  const requestedDays = queryMessage ? requestedHistoricalDays(queryMessage) : [];
  const explicitYearMatch = queryMessage.match(/\b(202[3-9])\b/);
  const targetYear = explicitYearMatch ? Number(explicitYearMatch[1]) : Number(last7dWindow.todayDate.slice(0, 4));
  const wantsYearlySummary = Boolean(
    queryMessage &&
      /\b(?:tahun|tahunan|setahun|tertinggi|terbesar|terlaris|terbanyak|bulan\s+apa|minggu\s+(?:ke\s*)?berapa|pekan\s+(?:ke\s*)?berapa|hari\s+apa|rangkum|rangkuman|rekap|rincian\s+harian|rincikan\s+harian|semua\s+bulan|januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember)\b/i.test(
        queryMessage,
      ),
  );
  const earliestRequestedStart = (() => {
    const candidates: string[] = [];
    if (wantsYearlySummary) candidates.push(`${targetYear}-01-01T00:00:00+07:00`);
    if (requestedMonths.length > 0) candidates.push(`${requestedMonths[0]}-01T00:00:00+07:00`);
    if (requestedDays.length > 0) candidates.push(`${[...requestedDays].sort()[0]}T00:00:00+07:00`);
    return candidates.length > 0 ? candidates.sort()[0] : null;
  })();

  const [stockRows, [partner], latestOrders, activeOrders, latestLogs, requestedDayLogRows, dailySalesRows, monthlySalesRows, weeklyFacts] = await Promise.all([
    db.execute(sql<ModelRecord>`
      with sales as (
        select product_id,
          coalesce(sum(qty_before - qty_after) filter (where created_at >= ${last7dWindow.startIso}::timestamptz and created_at < ${last7dWindow.endExclusiveIso}::timestamptz), 0)::int as sold_7d,
          coalesce(sum(qty_before - qty_after) filter (where created_at >= ${weekWindow.startIso}::timestamptz and created_at < ${weekWindow.endExclusiveIso}::timestamptz), 0)::int as sold_current_week,
          coalesce(sum(qty_before - qty_after) filter (where created_at >= ${last7dWindow.prevStartIso}::timestamptz and created_at < ${last7dWindow.startIso}::timestamptz), 0)::int as sold_prev_7d,
          coalesce(sum(qty_before - qty_after), 0)::int as sold_30d,
          count(*)::int as report_count
        from stock_logs
        where partner_id = ${partnerId}::uuid and source = 'manual_update'
          and qty_before > qty_after and created_at >= least(now() - interval '30 days', ${weekWindow.startIso}::timestamptz)
        group by product_id
      ), critical as (
        select ps.product_id, count(sl.id)::int as critical_count
        from partner_stocks ps
        left join stock_logs sl on sl.partner_id = ps.partner_id and sl.product_id = ps.product_id
          and sl.created_at >= now() - interval '30 days'
          and sl.qty_after <= greatest(10, ps.par_level * 0.2)
        where ps.partner_id = ${partnerId}::uuid
        group by ps.product_id
      ), order_summary as (
        select oi.product_id,
          coalesce(sum(oi.qty_requested) filter (where o.created_at >= now() - interval '30 days'), 0)::int as requested_30d,
          coalesce(sum(oi.qty_approved) filter (where o.created_at >= now() - interval '30 days' and o.status::text in ('disetujui', 'dipacking', 'dalam_pengiriman', 'selesai')), 0)::int as approved_30d,
          bool_or(o.status::text in ('ditunda', 'diproses', 'disetujui', 'dipacking', 'dalam_pengiriman')) as has_active_order
        from orders o join order_items oi on oi.order_id = o.id
        where o.partner_id = ${partnerId}::uuid
          and (o.created_at >= now() - interval '30 days' or o.status::text in ('ditunda', 'diproses', 'disetujui', 'dipacking', 'dalam_pengiriman'))
        group by oi.product_id
      )
      select ps.partner_id::text, pa.name as partner_name, pa.type::text as partner_type,
        ps.product_id::text, pr.name as product_name, ps.current_qty, ps.par_level,
        pr.central_stock, ps.updated_at,
        coalesce(s.sold_7d, 0)::int as sold_7d,
        coalesce(s.sold_current_week, 0)::int as sold_current_week,
        coalesce(s.sold_prev_7d, 0)::int as sold_prev_7d,
        coalesce(s.sold_30d, 0)::int as sold_30d,
        coalesce(s.report_count, 0)::int as report_count,
        coalesce(c.critical_count, 0)::int as critical_count,
        coalesce(os.requested_30d, 0)::int as requested_30d,
        coalesce(os.approved_30d, 0)::int as approved_30d,
        coalesce(os.has_active_order, false) as has_active_order
      from partner_stocks ps
      join partners pa on pa.id = ps.partner_id and pa.is_active = true
      join products pr on pr.id = ps.product_id and pr.is_active = true
        and pr.name in ('Seblak Jadul Instan', 'Basreng Daun Jeruk', 'Makaroni Daun Jeruk', 'Keripik Pisang Rasa Coklat')
      left join sales s on s.product_id = ps.product_id
      left join critical c on c.product_id = ps.product_id
      left join order_summary os on os.product_id = ps.product_id
      where ps.partner_id = ${partnerId}::uuid
      order by pr.name
    `),
    db.select({ name: partners.name, type: partners.type, type_other: partners.type_other, pic_name: partners.pic_name, pic_phone: partners.pic_phone, address: partners.address, province_name: partners.province_name, regency_name: partners.regency_name, district_name: partners.district_name, village_name: partners.village_name }).from(partners).where(eq(partners.id, partnerId)).limit(1),
    db.select({ id: orders.id, order_no: orders.order_no, status: orders.status, created_at: orders.created_at, admin_note: orders.admin_note }).from(orders).where(eq(orders.partner_id, partnerId)).orderBy(desc(orders.created_at)).limit(3),
    db.select({ id: orders.id, order_no: orders.order_no, status: orders.status, created_at: orders.created_at, admin_note: orders.admin_note }).from(orders).where(and(eq(orders.partner_id, partnerId), sql`${orders.status}::text in ('ditunda', 'diproses', 'disetujui', 'dipacking', 'dalam_pengiriman')`)).orderBy(desc(orders.created_at)).limit(10),
    db.select({ product_name: products.name, qty_before: stockLogs.qty_before, qty_after: stockLogs.qty_after, source: stockLogs.source, created_at: stockLogs.created_at }).from(stockLogs).innerJoin(products, eq(stockLogs.product_id, products.id)).where(and(eq(stockLogs.partner_id, partnerId), eq(products.is_active, true), inArray(products.name, OFFICIAL_PRODUCTS))).orderBy(desc(stockLogs.created_at)).limit(40),
    requestedDays.length > 0
      ? db.execute<{
          date: string;
          time_wib: string;
          product_name: string;
          qty_before: number;
          qty_after: number;
          source: string;
        }>(sql`
          select
            (sl.created_at AT TIME ZONE 'Asia/Jakarta')::date::text as date,
            to_char(sl.created_at AT TIME ZONE 'Asia/Jakarta', 'HH24:MI') || ' WIB' as time_wib,
            pr.name as product_name,
            sl.qty_before::int as qty_before,
            sl.qty_after::int as qty_after,
            sl.source::text as source
          from stock_logs sl
          join products pr on pr.id = sl.product_id and pr.is_active = true
            and pr.name in ('Seblak Jadul Instan', 'Basreng Daun Jeruk', 'Makaroni Daun Jeruk', 'Keripik Pisang Rasa Coklat')
          where sl.partner_id = ${partnerId}::uuid
            and (sl.created_at AT TIME ZONE 'Asia/Jakarta')::date::text in (${sql.join(requestedDays.map((d) => sql`${d}`), sql`, `)})
          order by sl.created_at desc, pr.name asc
          limit 120
        `)
      : Promise.resolve([]),
    db.execute<{ date: string; units_sold: number; estimated_omzet_rp: string; units_restocked: number }>(sql`
      select
        (sl.created_at AT TIME ZONE 'Asia/Jakarta')::date::text as date,
        coalesce(sum(sl.qty_before - sl.qty_after) filter (where sl.source = 'manual_update' and sl.qty_before > sl.qty_after), 0)::int as units_sold,
        coalesce(sum((sl.qty_before - sl.qty_after) * case when pr.sku = 'DSK-SB-001' then ${RETAIL_PRICE_SEBLAK}::bigint else ${RETAIL_PRICE_OTHER}::bigint end) filter (where sl.source = 'manual_update' and sl.qty_before > sl.qty_after), 0)::text as estimated_omzet_rp,
        coalesce(sum(sl.qty_after - sl.qty_before) filter (where sl.qty_after > sl.qty_before), 0)::int as units_restocked
      from stock_logs sl
      join products pr on pr.id = sl.product_id and pr.is_active = true
        and pr.name in ('Seblak Jadul Instan', 'Basreng Daun Jeruk', 'Makaroni Daun Jeruk', 'Keripik Pisang Rasa Coklat')
      where sl.partner_id = ${partnerId}::uuid
        and sl.created_at >= least(now() - interval '30 days', coalesce(${earliestRequestedStart}::timestamptz, now() - interval '30 days'))
      group by 1
      order by 1 desc
    `),
    db.execute<{ month: string; units_sold: number; estimated_omzet_rp: string; units_restocked: number }>(sql`
      select
        to_char(sl.created_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM') as month,
        coalesce(sum(sl.qty_before - sl.qty_after) filter (where sl.source = 'manual_update' and sl.qty_before > sl.qty_after), 0)::int as units_sold,
        coalesce(sum((sl.qty_before - sl.qty_after) * case when pr.sku = 'DSK-SB-001' then ${RETAIL_PRICE_SEBLAK}::bigint else ${RETAIL_PRICE_OTHER}::bigint end) filter (where sl.source = 'manual_update' and sl.qty_before > sl.qty_after), 0)::text as estimated_omzet_rp,
        coalesce(sum(sl.qty_after - sl.qty_before) filter (where sl.qty_after > sl.qty_before), 0)::int as units_restocked
      from stock_logs sl
      join products pr on pr.id = sl.product_id and pr.is_active = true
        and pr.name in ('Seblak Jadul Instan', 'Basreng Daun Jeruk', 'Makaroni Daun Jeruk', 'Keripik Pisang Rasa Coklat')
      where sl.partner_id = ${partnerId}::uuid
      group by 1
      order by 1 desc
    `),
    loadWeeklyFacts(),
  ]);
  const stocks: ModelRecord[] = Array.from(stockRows, (row) => ({
    partner_id: String(row.partner_id),
    partner_name: String(row.partner_name),
    partner_type: String(row.partner_type),
    product_id: String(row.product_id),
    product_name: String(row.product_name),
    current_qty: Number(row.current_qty),
    par_level: Number(row.par_level),
    central_stock: Number(row.central_stock),
    sold_7d: Number(row.sold_7d),
    sold_current_week: Number(row.sold_current_week ?? 0),
    sold_prev_7d: Number(row.sold_prev_7d),
    sold_30d: Number(row.sold_30d),
    report_count: Number(row.report_count),
    critical_count: Number(row.critical_count),
    requested_30d: Number(row.requested_30d),
    approved_30d: Number(row.approved_30d),
    has_active_order: row.has_active_order === true,
    updated_at: row.updated_at instanceof Date ? row.updated_at : new Date(String(row.updated_at)),
  }));
  const relevantOrders = [...new Map([...latestOrders, ...activeOrders].map((order) => [order.id, order])).values()];
  const orderRows = relevantOrders.length ? await db.select({
    order_id: orderItems.order_id,
    product_name: products.name,
    qty_requested: orderItems.qty_requested,
    qty_approved: orderItems.qty_approved,
  }).from(orderItems)
    .innerJoin(products, eq(orderItems.product_id, products.id))
    .where(and(inArray(orderItems.order_id, relevantOrders.map((order) => order.id)), inArray(products.name, OFFICIAL_PRODUCTS))) : [];
  const ordersWithItems = relevantOrders.map((order) => ({
    ...order,
    items: orderRows.filter((item) => item.order_id === order.id).map(({ product_name, qty_requested, qty_approved }) => ({ product_name, qty_requested, qty_approved })),
  }));
  const filteredFacts: WeeklyFacts | null = weeklyFacts ? {
    ...weeklyFacts,
    central_warehouse: {
      ...weeklyFacts.central_warehouse,
      products: weeklyFacts.central_warehouse.products.filter((item) => isOfficialProduct(item.name)),
      total_stock_units: weeklyFacts.central_warehouse.products.filter((item) => isOfficialProduct(item.name)).reduce((total, item) => total + item.central_stock, 0),
    },
    top_selling_products: weeklyFacts.top_selling_products.filter((item) => isOfficialProduct(item.product_name)),
    top_performers_partners: [],
    top_log_partners: [],
    regional_hotspots: [],
  } : null;
  const dailySales30d: PartnerDailySalesRecord[] = Array.from(dailySalesRows, (row) => ({
    date: String(row.date),
    units_sold: Number(row.units_sold ?? 0),
    estimated_omzet_rp: Number(row.estimated_omzet_rp ?? 0),
    units_restocked: Number(row.units_restocked ?? 0),
  }));
  const monthlySales: PartnerMonthlySalesRecord[] = Array.from(monthlySalesRows, (row) => ({
    month: String(row.month),
    units_sold: Number(row.units_sold ?? 0),
    estimated_omzet_rp: Number(row.estimated_omzet_rp ?? 0),
    units_restocked: Number(row.units_restocked ?? 0),
  }));
  const requestedDateLogs: PartnerDateLogRecord[] = Array.from(requestedDayLogRows, (row) => {
    const qtyBefore = Number(row.qty_before ?? 0);
    const qtyAfter = Number(row.qty_after ?? 0);
    return {
      date: String(row.date),
      time_wib: String(row.time_wib),
      product_name: String(row.product_name),
      qty_before: qtyBefore,
      qty_after: qtyAfter,
      delta: qtyAfter - qtyBefore,
      source: String(row.source),
    };
  });
  const requestedDateBreakdown: PartnerRequestedDateBreakdown[] = requestedDays.map((day) => {
    const dayLogs = requestedDateLogs.filter((l) => l.date === day);
    const byProduct = new Map<string, PartnerDateProductSummary>();
    for (const log of dayLogs) {
      const entry = byProduct.get(log.product_name) ?? {
        product_name: log.product_name,
        units_sold: 0,
        estimated_omzet_rp: 0,
        units_restocked: 0,
        log_count: 0,
      };
      entry.log_count += 1;
      if (log.source === "manual_update" && log.qty_before > log.qty_after) {
        const sold = log.qty_before - log.qty_after;
        const price = log.product_name === "Seblak Jadul Instan" ? RETAIL_PRICE_SEBLAK : RETAIL_PRICE_OTHER;
        entry.units_sold += sold;
        entry.estimated_omzet_rp += sold * price;
      } else if (log.qty_after > log.qty_before) {
        entry.units_restocked += log.qty_after - log.qty_before;
      }
      byProduct.set(log.product_name, entry);
    }
    const items = Array.from(byProduct.values());
    return {
      date: day,
      total_units_sold: items.reduce((sum, i) => sum + i.units_sold, 0),
      total_omzet_rp: items.reduce((sum, i) => sum + i.estimated_omzet_rp, 0),
      total_units_restocked: items.reduce((sum, i) => sum + i.units_restocked, 0),
      log_count: dayLogs.length,
      items,
    };
  });
  const yearlySummary: PartnerYearlySummary | null = wantsYearlySummary
    ? computePartnerYearlySummary(targetYear, dailySales30d)
    : null;
  return {
    stocks,
    partner,
    orders: ordersWithItems,
    logs: latestLogs,
    requestedDateLogs,
    requestedDateBreakdown,
    yearlySummary,
    dailySales30d,
    monthlySales,
    weeklyFacts: filteredFacts,
    weekWindow,
    last7dWindow,
  };
}

export type MitraContext = Omit<
  Awaited<ReturnType<typeof loadMitraContext>>,
  "weekWindow" | "last7dWindow" | "dailySales30d" | "monthlySales" | "requestedDateLogs" | "requestedDateBreakdown" | "yearlySummary"
> & {
  weekWindow?: WibCalendarWeekWindow;
  last7dWindow?: WibRolling7DayWindow;
  dailySales30d?: PartnerDailySalesRecord[];
  monthlySales?: PartnerMonthlySalesRecord[];
  requestedDateLogs?: PartnerDateLogRecord[];
  requestedDateBreakdown?: PartnerRequestedDateBreakdown[];
  yearlySummary?: PartnerYearlySummary | null;
};
