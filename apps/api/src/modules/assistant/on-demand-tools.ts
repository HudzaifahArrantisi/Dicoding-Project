import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { calculateRecallLoss, getStockStatus, retailPriceForProduct } from "@daisuki/shared";
import { db } from "../../db/client";
import { orderItems, orders, partners, products, stockRecalls } from "../../db/schema";
import { retryTransientRead } from "../../lib/db-retry";
import { formatWibDateLabels, type AdminPartnerSummary } from "./admin-context";
import { OFFICIAL_PRODUCTS } from "./official-products";

export interface PoLookupDetail {
  order_id: string;
  order_no: string;
  status: string;
  partner_name: string;
  partner_city: string;
  created_at: string;
  shipped_at: string | null;
  completed_at: string | null;
  note: string | null;
  admin_note: string | null;
  rejected_reason: string | null;
  items: Array<{
    product_name: string;
    qty_requested: number;
    qty_approved: number | null;
  }>;
}

export interface PartnerStockRecallFact {
  id: string;
  partner_id: string;
  partner_name: string;
  status: "pending" | "completed";
  reason: string;
  created_at: string;
  completed_at: string | null;
  total_qty: number;
  total_loss_rp: number;
  items: Array<{ product_name: string; quantity: number; loss_rp: number }>;
}

const PARTNER_RECALL_HISTORY_LIMIT = 20;
const PARTNER_RECALL_QUERY_PATTERN =
  /\b(?:penarik(?:an)?(?:nya)?|ditarik(?:nya)?|penjemput(?:an)?|tidak\s+terjual|tidak\s+laku|kerugian|analisis|evaluasi)\b/i;

export function shouldRetrievePartnerRecallFacts(query: string): boolean {
  return PARTNER_RECALL_QUERY_PATTERN.test(query);
}

export interface DormantPartnerStockItem {
  product_name: string;
  current_qty: number;
  par_level: number;
  status: "aman" | "waspada" | "kritis";
  last_updated_date_wib: string | null;
  last_updated_time_wib: string | null;
  last_updated_month_label: string | null;
  last_updated_day_label: string | null;
  days_since_update: number | null;
}

export interface DormantPartnerRecord {
  partner_id: string;
  partner_name: string;
  partner_type: string;
  city: string;
  province: string;
  pic_name: string | null;
  pic_phone: string | null;
  last_sale_date_wib: string | null;
  last_sale_time_wib: string | null;
  last_sale_month_label: string | null;
  last_sale_day_label: string | null;
  days_since_last_sale: number | null;
  last_log_date_wib: string | null;
  last_log_time_wib: string | null;
  last_log_month_label: string | null;
  days_since_last_log: number | null;
  total_current_stock: number;
  stocks: DormantPartnerStockItem[];
}

export interface DormantPartnersReport {
  threshold_days: number;
  threshold_label: string;
  checked_at_wib: string;
  total_active_partners: number;
  dormant_count: number;
  partners: DormantPartnerRecord[];
}

const DORMANT_PARTNER_QUERY_PATTERN =
  /\b(?:lama\s+tidak\s+(?:terjual|laku|jual|aktif|lapor|update)|tidak\s+(?:terjual|laku|ada\s+penjualan|ada\s+transaksi|ada\s+status|ada\s+aktivitas|ada\s+log|aktif|berjalan)|belum\s+(?:terjual|ada\s+penjualan|laku)|tanpa\s+(?:penjualan|transaksi|status)|stagnan|dormant|pasif|sepi|jarang\s+(?:terjual|laku|lapor)|mangkrak|tidak\s+bergerak)\b/i;

export function shouldRetrieveDormantPartners(query: string): boolean {
  return DORMANT_PARTNER_QUERY_PATTERN.test(query);
}

export function extractDormantDaysThreshold(query: string): number {
  const lower = query.toLowerCase();
  const monthMatch = lower.match(/\b(\d+)\s*bulan\b/);
  if (monthMatch?.[1]) {
    return Math.min(365, Math.max(7, Number(monthMatch[1]) * 30));
  }
  const weekMatch = lower.match(/\b(\d+)\s*(?:minggu|pekan)\b/);
  if (weekMatch?.[1]) {
    return Math.min(365, Math.max(7, Number(weekMatch[1]) * 7));
  }
  const dayMatch = lower.match(/\b(\d+)\s*hari\b/);
  if (dayMatch?.[1]) {
    return Math.min(365, Math.max(1, Number(dayMatch[1])));
  }
  if (/\b(?:sebulan|satu\s+bulan|bulan\s+terakhir)\b/.test(lower)) return 30;
  if (/\b(?:dua\s+minggu|2\s*minggu)\b/.test(lower)) return 14;
  if (/\b(?:seminggu|sepekan|minggu\s+terakhir)\b/.test(lower)) return 7;
  return 30;
}

function formatThresholdLabel(days: number): string {
  if (days % 30 === 0) return `${days / 30} bulan (${days} hari)`;
  if (days % 7 === 0) return `${days / 7} minggu (${days} hari)`;
  return `${days} hari`;
}

/**
 * Mengambil seluruh mitra aktif yang tidak memiliki penjualan (`manual_update` dengan `qty_before > qty_after`)
 * selama `thresholdDays` hari terakhir (termasuk yang belum pernah terjual sama sekali),
 * lengkap dengan rincian stok item dan label tanggal, waktu WIB, serta bulan pada setiap stoknya.
 */
export async function lookupDormantPartners(thresholdDays = 30): Promise<DormantPartnersReport> {
  const safeDays = Math.min(365, Math.max(1, Math.round(thresholdDays)));
  const cutoffIso = new Date(Date.now() - safeDays * 86_400_000).toISOString();
  const nowLabels = formatWibDateLabels(new Date());

  return retryTransientRead(async () => {
    const [partnerActivityRows, stockRows] = await Promise.all([
      db.execute(sql<{
        partner_id: string;
        partner_name: string;
        partner_type: string;
        city: string;
        province: string;
        pic_name: string | null;
        pic_phone: string | null;
        last_sale_at: Date | null;
        last_log_at: Date | null;
      }>`
        WITH activity AS (
          SELECT
            partner_id,
            MAX(created_at) FILTER (WHERE source = 'manual_update' AND qty_before > qty_after) AS last_sale_at,
            MAX(created_at) AS last_log_at
          FROM stock_logs
          GROUP BY partner_id
        )
        SELECT
          p.id::text AS partner_id,
          p.name AS partner_name,
          p.type::text AS partner_type,
          COALESCE(p.regency_name, '-')::text AS city,
          COALESCE(p.province_name, '-')::text AS province,
          p.pic_name,
          p.pic_phone,
          a.last_sale_at,
          a.last_log_at
        FROM partners p
        LEFT JOIN activity a ON a.partner_id = p.id
        WHERE p.is_active = true
        ORDER BY a.last_sale_at ASC NULLS FIRST, p.name ASC
      `),
      db.execute(sql<{
        partner_id: string;
        product_name: string;
        current_qty: number;
        par_level: number;
        updated_at: Date;
      }>`
        SELECT
          ps.partner_id::text AS partner_id,
          pr.name AS product_name,
          ps.current_qty::int AS current_qty,
          ps.par_level::int AS par_level,
          ps.updated_at
        FROM partner_stocks ps
        JOIN partners p ON p.id = ps.partner_id AND p.is_active = true
        JOIN products pr ON pr.id = ps.product_id AND pr.is_active = true
          AND pr.name IN ('Seblak Jadul Instan', 'Basreng Daun Jeruk', 'Makaroni Daun Jeruk', 'Keripik Pisang Rasa Coklat')
        ORDER BY ps.partner_id, pr.name
      `),
    ]);

    const allPartners = Array.from(partnerActivityRows) as Array<{
      partner_id: string;
      partner_name: string;
      partner_type: string;
      city: string;
      province: string;
      pic_name: string | null;
      pic_phone: string | null;
      last_sale_at: Date | string | null;
      last_log_at: Date | string | null;
    }>;
    const allStockRows = Array.from(stockRows) as Array<{
      partner_id: string;
      product_name: string;
      current_qty: number;
      par_level: number;
      updated_at: Date | string;
    }>;
    const stocksByPartner = new Map<string, DormantPartnerStockItem[]>();
    for (const row of allStockRows) {
      const labels = formatWibDateLabels(row.updated_at);
      const partnerId = String(row.partner_id);
      const list = stocksByPartner.get(partnerId) ?? [];
      list.push({
        product_name: String(row.product_name),
        current_qty: Number(row.current_qty),
        par_level: Number(row.par_level),
        status: getStockStatus(Number(row.current_qty), Number(row.par_level)),
        last_updated_date_wib: labels.date_wib,
        last_updated_time_wib: labels.time_wib,
        last_updated_month_label: labels.month_label,
        last_updated_day_label: labels.day_date_label,
        days_since_update: labels.days_ago,
      });
      stocksByPartner.set(partnerId, list);
    }

    const cutoffMs = Date.parse(cutoffIso);
    const dormant: DormantPartnerRecord[] = [];
    for (const row of allPartners) {
      const lastSaleMs = row.last_sale_at ? new Date(row.last_sale_at).getTime() : null;
      const isDormant = lastSaleMs === null || lastSaleMs < cutoffMs;
      if (!isDormant) continue;

      const saleLabels = formatWibDateLabels(row.last_sale_at);
      const logLabels = formatWibDateLabels(row.last_log_at);
      const partnerId = String(row.partner_id);
      const stocks = stocksByPartner.get(partnerId) ?? [];
      const totalCurrentStock = stocks.reduce((sum, s) => sum + s.current_qty, 0);

      dormant.push({
        partner_id: partnerId,
        partner_name: String(row.partner_name),
        partner_type: String(row.partner_type),
        city: String(row.city),
        province: String(row.province),
        pic_name: row.pic_name ? String(row.pic_name) : null,
        pic_phone: row.pic_phone ? String(row.pic_phone) : null,
        last_sale_date_wib: saleLabels.date_wib,
        last_sale_time_wib: saleLabels.time_wib,
        last_sale_month_label: saleLabels.month_label,
        last_sale_day_label: saleLabels.day_date_label,
        days_since_last_sale: saleLabels.days_ago,
        last_log_date_wib: logLabels.date_wib,
        last_log_time_wib: logLabels.time_wib,
        last_log_month_label: logLabels.month_label,
        days_since_last_log: logLabels.days_ago,
        total_current_stock: totalCurrentStock,
        stocks,
      });
    }

    return {
      threshold_days: safeDays,
      threshold_label: formatThresholdLabel(safeDays),
      checked_at_wib: `${nowLabels.date_wib ?? ""} ${nowLabels.time_wib ?? ""}`.trim(),
      total_active_partners: allPartners.length,
      dormant_count: dormant.length,
      partners: dormant,
    };
  });
}

export async function lookupPartnerStockRecalls(
  partnerIds: string[],
): Promise<PartnerStockRecallFact[]> {
  const uniquePartnerIds = Array.from(new Set(partnerIds)).slice(0, 6);
  const partnerRecallGroups = await Promise.all(
    uniquePartnerIds.map((partnerId) =>
      retryTransientRead(async () => {
        const rows = await db
          .select({
            id: stockRecalls.id,
            partner_id: stockRecalls.partner_id,
            partner_name: partners.name,
            status: stockRecalls.status,
            reason: stockRecalls.reason,
            items: stockRecalls.items,
            created_at: stockRecalls.created_at,
            completed_at: stockRecalls.completed_at,
          })
          .from(stockRecalls)
          .innerJoin(partners, eq(stockRecalls.partner_id, partners.id))
          .where(eq(stockRecalls.partner_id, partnerId))
          .orderBy(desc(stockRecalls.created_at))
          .limit(PARTNER_RECALL_HISTORY_LIMIT);

        return rows.map((row): PartnerStockRecallFact => {
          const loss = calculateRecallLoss(row.items);
          return {
            id: row.id,
            partner_id: row.partner_id,
            partner_name: row.partner_name,
            status: row.status,
            reason: row.reason,
            created_at: row.created_at.toISOString(),
            completed_at: row.completed_at?.toISOString() ?? null,
            total_qty: loss.total_qty,
            total_loss_rp: loss.total_loss_rp,
            items: loss.items.map(({ product_name, quantity, loss_rp }) => ({
              product_name,
              quantity,
              loss_rp,
            })),
          };
        });
      }),
    ),
  );

  return partnerRecallGroups.flat();
}

export interface BranchComparisonRow {
  partner_name: string;
  partner_type: string;
  city: string;
  province: string;
  total_stock_units: number;
  critical_products: number;
  waspada_products: number;
  sold_7d_units: number;
  estimated_omzet_7d_rp: number;
  sold_today_units: number;
  revenue_today_rp: number;
}

const PO_CODE_PATTERN = /\bPO-[A-Z0-9-]{3,32}\b/gi;
const COMPARE_INTENT_PATTERN = /\b(banding|bandingkan|perbandingan|komparasi|vs|versus|dibanding|selisih|beda(?:nya)?)\b/i;

export function extractPoNumbers(query: string): string[] {
  if (!query) return [];
  const matches = query.match(PO_CODE_PATTERN) ?? [];
  const unique: string[] = [];
  for (const raw of matches) {
    const normalized = raw.toUpperCase();
    if (!unique.includes(normalized)) {
      unique.push(normalized);
    }
    if (unique.length >= 5) break;
  }
  return unique;
}

export async function lookupOrdersByPoNumbers(
  poNumbers: string[],
  partnerId?: string,
): Promise<PoLookupDetail[]> {
  if (poNumbers.length === 0) return [];
  return retryTransientRead(async () => {
    const whereClause = partnerId
      ? and(inArray(orders.order_no, poNumbers), eq(orders.partner_id, partnerId))
      : inArray(orders.order_no, poNumbers);

    const matchedOrders = await db
      .select({
        id: orders.id,
        order_no: orders.order_no,
        status: orders.status,
        partner_name: partners.name,
        partner_city: partners.regency_name,
        created_at: orders.created_at,
        shipped_at: orders.shipped_at,
        completed_at: orders.completed_at,
        note: orders.note,
        admin_note: orders.admin_note,
        rejected_reason: orders.rejected_reason,
      })
      .from(orders)
      .innerJoin(partners, eq(orders.partner_id, partners.id))
      .where(whereClause)
      .orderBy(desc(orders.created_at))
      .limit(5);

    if (matchedOrders.length === 0) return [];

    const itemRows = await db
      .select({
        order_id: orderItems.order_id,
        product_name: products.name,
        qty_requested: orderItems.qty_requested,
        qty_approved: orderItems.qty_approved,
      })
      .from(orderItems)
      .innerJoin(products, eq(orderItems.product_id, products.id))
      .where(
        and(
          inArray(orderItems.order_id, matchedOrders.map((row) => row.id)),
          inArray(products.name, OFFICIAL_PRODUCTS),
        ),
      );

    return matchedOrders.map((order) => ({
      order_id: order.id,
      order_no: order.order_no,
      status: order.status,
      partner_name: order.partner_name,
      partner_city: order.partner_city ?? "",
      created_at: order.created_at.toISOString(),
      shipped_at: order.shipped_at ? order.shipped_at.toISOString() : null,
      completed_at: order.completed_at ? order.completed_at.toISOString() : null,
      note: order.note ?? null,
      admin_note: order.admin_note ?? null,
      rejected_reason: order.rejected_reason ?? null,
      items: itemRows
        .filter((item) => item.order_id === order.id)
        .map((item) => ({
          product_name: item.product_name,
          qty_requested: Number(item.qty_requested),
          qty_approved: item.qty_approved === null ? null : Number(item.qty_approved),
        })),
    }));
  });
}

function toComparisonRow(partner: AdminPartnerSummary): BranchComparisonRow {
  const totalStock = partner.stocks.reduce((sum, item) => sum + item.current_qty, 0);
  const critical = partner.stocks.filter((item) => item.status === "kritis").length;
  const waspada = partner.stocks.filter((item) => item.status === "waspada").length;
  const sold7d = partner.stocks.reduce((sum, item) => sum + item.sold_7d, 0);
  const omzet7d = partner.stocks.reduce(
    (sum, item) => sum + item.sold_7d * (retailPriceForProduct(item.product_name) ?? 0),
    0,
  );
  return {
    partner_name: partner.partner_name,
    partner_type: partner.partner_type,
    city: partner.city,
    province: partner.province,
    total_stock_units: totalStock,
    critical_products: critical,
    waspada_products: waspada,
    sold_7d_units: sold7d,
    estimated_omzet_7d_rp: omzet7d,
    sold_today_units: partner.sold_today ?? 0,
    revenue_today_rp: partner.revenue_today ?? 0,
  };
}

export function buildBranchComparisonFacts(
  query: string,
  partnerSummaries: AdminPartnerSummary[],
): BranchComparisonRow[] {
  if (!query || partnerSummaries.length === 0) return [];
  const lower = query.toLowerCase();
  const explicitMatches = partnerSummaries.filter((partner) => {
    const nameMatch = lower.includes(partner.partner_name.toLowerCase());
    const cityMatch = partner.city.length >= 4 && lower.includes(partner.city.toLowerCase());
    const provinceMatch =
      partner.province.length >= 4 && lower.includes(partner.province.toLowerCase());
    return nameMatch || cityMatch || provinceMatch;
  });

  const wantsCompare = COMPARE_INTENT_PATTERN.test(query) || explicitMatches.length >= 2;
  if (!wantsCompare) return [];

  const selected =
    explicitMatches.length >= 2
      ? explicitMatches.slice(0, 8)
      : [...partnerSummaries]
          .sort((a, b) => {
            const soldA = a.stocks.reduce((sum, s) => sum + s.sold_7d, 0);
            const soldB = b.stocks.reduce((sum, s) => sum + s.sold_7d, 0);
            return soldB - soldA;
          })
          .slice(0, 6);

  return selected.map(toComparisonRow);
}
