import { and, desc, eq, inArray } from "drizzle-orm";
import { retailPriceForProduct } from "@daisuki/shared";
import { db } from "../../db/client";
import { orderItems, orders, partners, products } from "../../db/schema";
import { retryTransientRead } from "../../lib/db-retry";
import type { AdminPartnerSummary } from "./admin-context";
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
