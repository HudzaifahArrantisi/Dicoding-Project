import { RETAIL_PRICE_OTHER, RETAIL_PRICE_SEBLAK } from "@daisuki/shared";
import type { AdminContext } from "./admin-context";

export interface RegionTopPartner {
  partner_name: string;
  city: string;
  sold_7d: number;
  estimated_revenue_7d: number;
  current_stock: number;
}

export interface RegionalSummaryEntry {
  region: string;
  cities: string[];
  partner_count: number;
  logs_7d: number;
  sold_7d: number;
  estimated_revenue_7d: number;
  current_stock: number;
  stockout_probability: number | null;
  risk_zone: string | null;
  top_partners: RegionTopPartner[];
}

export interface RegionalComparisonResult {
  all_regions: RegionalSummaryEntry[];
  matched_regions: RegionalSummaryEntry[];
  combined_summary: {
    source: "live_postgres_7d_and_naive_bayes";
    regions: string[];
    combined_partner_count: number;
    combined_sold_7d: number;
    combined_estimated_revenue_7d: number;
    highest_consumption_region: {
      region: string;
      sold_7d: number;
      top_partner: string | null;
      top_partner_sold_7d: number;
    } | null;
    highest_revenue_region: {
      region: string;
      estimated_revenue_7d: number;
      top_partner: string | null;
      top_partner_revenue_7d: number;
    } | null;
    revenue_gap_rp: number | null;
    consumption_gap_units: number | null;
  } | null;
}

function unitPriceForProduct(productName: string): number {
  return /seblak/i.test(productName) ? RETAIL_PRICE_SEBLAK : RETAIL_PRICE_OTHER;
}

export function normalizeRegionGroup(
  city?: string | null,
  province?: string | null,
  fallbackName?: string | null,
): string {
  const cleanCity = (city ?? "").trim();
  const cleanProvince = (province ?? "").trim();
  const combined = `${cleanCity} ${cleanProvince}`.toLowerCase();

  if (
    /\b(?:dki\s+jakarta|jakarta\s+(?:selatan|timur|barat|utara|pusat)|kepulauan\s+seribu)\b/.test(combined) ||
    cleanCity.toLowerCase() === "jakarta"
  ) {
    return "DKI Jakarta";
  }
  if (/\bbekasi\b/.test(cleanCity.toLowerCase())) return "Bekasi";
  if (/\btangerang\b/.test(cleanCity.toLowerCase())) return "Tangerang";
  if (/\bbogor\b/.test(cleanCity.toLowerCase())) return "Bogor";
  if (/\bbandung\b/.test(cleanCity.toLowerCase())) return "Bandung";
  if (/\byogyakarta|jogja\b/.test(combined)) return "Yogyakarta";
  if (/\b(?:denpasar|badung|gianyar|bali)\b/.test(combined)) return "Bali";

  if (cleanCity && cleanCity !== "-") {
    return cleanCity.replace(/^(?:Kota\s+Administrasi|Kota|Kabupaten|Kab\.?)\s+/i, "").trim();
  }
  if (cleanProvince && cleanProvince !== "-") {
    return cleanProvince;
  }
  return fallbackName?.split(" ").slice(-1)[0] ?? "Lainnya";
}

const REGION_ALIASES: Array<{ canonical: string; patterns: RegExp[] }> = [
  { canonical: "DKI Jakarta", patterns: [/\bdki\s+jakarta\b/i, /\bjakarta(?:\s+(?:selatan|timur|barat|utara|pusat))?\b/i, /\bjkt\b/i] },
  { canonical: "Bekasi", patterns: [/\b(?:kota\s+|kab(?:upaten)?\.?\s+)?bekasi\b/i, /\bbks\b/i] },
  { canonical: "Tangerang", patterns: [/\b(?:kota\s+|kab(?:upaten)?\.?\s+)?tangerang(?:\s+selatan)?\b/i, /\btangsel\b/i] },
  { canonical: "Bogor", patterns: [/\b(?:kota\s+|kab(?:upaten)?\.?\s+)?bogor\b/i] },
  { canonical: "Depok", patterns: [/\b(?:kota\s+)?depok\b/i] },
  { canonical: "Bandung", patterns: [/\b(?:kota\s+|kab(?:upaten)?\.?\s+)?bandung(?:\s+barat)?\b/i, /\bbdg\b/i] },
  { canonical: "Surabaya", patterns: [/\b(?:kota\s+)?surabaya\b/i, /\bsby\b/i] },
  { canonical: "Sidoarjo", patterns: [/\bsidoarjo\b/i] },
  { canonical: "Semarang", patterns: [/\bsemarang\b/i] },
  { canonical: "Yogyakarta", patterns: [/\byogyakarta\b/i, /\bjogja\b/i, /\bdiy\b/i] },
  { canonical: "Bali", patterns: [/\bbali\b/i, /\bdenpasar\b/i] },
  { canonical: "Malang", patterns: [/\bmalang\b/i] },
  { canonical: "Medan", patterns: [/\bmedan\b/i] },
  { canonical: "Makassar", patterns: [/\bmakassar\b/i] },
  { canonical: "Solo", patterns: [/\bsolo\b/i, /\bsurakarta\b/i] },
];

export function hasAnyRegionMention(message: string): boolean {
  const lower = message.toLowerCase();
  return REGION_ALIASES.some((alias) => alias.patterns.some((pattern) => pattern.test(lower)));
}

export function extractMentionedRegions(
  message: string,
  availableRegions: string[],
): string[] {
  const lower = message.toLowerCase();
  const availableMap = new Map(availableRegions.map((r) => [r.toLowerCase(), r]));
  const matched: string[] = [];

  const addIfPresent = (canonical: string) => {
    const exact = availableMap.get(canonical.toLowerCase());
    if (exact && !matched.includes(exact)) {
      matched.push(exact);
    }
  };

  for (const alias of REGION_ALIASES) {
    if (alias.patterns.some((pattern) => pattern.test(lower))) {
      addIfPresent(alias.canonical);
    }
  }

  for (const region of availableRegions) {
    const token = region.toLowerCase();
    if (token.length < 3 || matched.includes(region)) continue;
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`\\b${escaped}\\b`, "i").test(lower)) {
      matched.push(region);
    }
  }

  return matched;
}

export function buildRegionalAnalytics(
  partners: AdminContext["partners_overview"],
  hotspots: NonNullable<AdminContext["weekly_facts"]>["regional_hotspots"] | undefined,
  message?: string,
): RegionalComparisonResult {
  const hotspotByRegion = new Map<string, { probs: number[]; zones: string[] }>();
  for (const h of hotspots ?? []) {
    const group = normalizeRegionGroup(h.region, h.province || h.region);
    const cur = hotspotByRegion.get(group) ?? { probs: [], zones: [] };
    if (typeof h.stockout_probability === "number" && Number.isFinite(h.stockout_probability)) {
      cur.probs.push(h.stockout_probability);
    }
    if (h.status) cur.zones.push(h.status);
    hotspotByRegion.set(group, cur);
  }

  type Acc = {
    region: string;
    cities: Set<string>;
    partner_count: number;
    logs_7d: number;
    sold_7d: number;
    estimated_revenue_7d: number;
    current_stock: number;
    partners: RegionTopPartner[];
  };

  const map = new Map<string, Acc>();
  for (const p of partners) {
    const region = normalizeRegionGroup(p.city, p.province, p.partner_name);
    const acc = map.get(region) ?? {
      region,
      cities: new Set<string>(),
      partner_count: 0,
      logs_7d: 0,
      sold_7d: 0,
      estimated_revenue_7d: 0,
      current_stock: 0,
      partners: [],
    };
    if (p.city && p.city !== "-") acc.cities.add(p.city);
    const partnerLogs7d = p.stocks.reduce((s, item) => s + (item.logs_7d ?? 0), 0);
    const partnerSold7d = p.stocks.reduce((s, item) => s + item.sold_7d, 0);
    const partnerRevenue7d = p.stocks.reduce(
      (s, item) => s + item.sold_7d * unitPriceForProduct(item.product_name),
      0,
    );
    const partnerStock = p.stocks.reduce((s, item) => s + item.current_qty, 0);

    acc.partner_count += 1;
    acc.logs_7d += partnerLogs7d;
    acc.sold_7d += partnerSold7d;
    acc.estimated_revenue_7d += partnerRevenue7d;
    acc.current_stock += partnerStock;
    acc.partners.push({
      partner_name: p.partner_name,
      city: p.city && p.city !== "-" ? p.city : region,
      sold_7d: partnerSold7d,
      estimated_revenue_7d: partnerRevenue7d,
      current_stock: partnerStock,
    });
    map.set(region, acc);
  }

  const allRegions: RegionalSummaryEntry[] = Array.from(map.values())
    .map((acc) => {
      const hs = hotspotByRegion.get(acc.region);
      const stockoutProb = hs && hs.probs.length > 0
        ? Number((hs.probs.reduce((a, b) => a + b, 0) / hs.probs.length).toFixed(4))
        : null;
      const riskZone = hs && hs.zones.length > 0
        ? (hs.zones.find((z) => /merah|red/i.test(z)) ?? hs.zones.find((z) => /kuning|yellow/i.test(z)) ?? hs.zones[0] ?? null)
        : null;
      const sortedPartners = [...acc.partners].sort(
        (a, b) =>
          b.sold_7d - a.sold_7d ||
          b.estimated_revenue_7d - a.estimated_revenue_7d ||
          a.partner_name.localeCompare(b.partner_name, "id-ID"),
      );
      return {
        region: acc.region,
        cities: [...acc.cities].sort((a, b) => a.localeCompare(b, "id-ID")),
        partner_count: acc.partner_count,
        logs_7d: acc.logs_7d,
        sold_7d: acc.sold_7d,
        estimated_revenue_7d: acc.estimated_revenue_7d,
        current_stock: acc.current_stock,
        stockout_probability: stockoutProb,
        risk_zone: riskZone,
        top_partners: sortedPartners.slice(0, 5),
      };
    })
    .sort((a, b) => b.estimated_revenue_7d - a.estimated_revenue_7d || b.sold_7d - a.sold_7d);

  const mentionedKeys = message
    ? extractMentionedRegions(message, allRegions.map((r) => r.region))
    : [];

  const matchedRegions = mentionedKeys
    .map((key) => allRegions.find((r) => r.region === key))
    .filter((entry): entry is RegionalSummaryEntry => Boolean(entry));

  let combinedSummary: RegionalComparisonResult["combined_summary"] = null;
  if (matchedRegions.length > 0) {
    const byConsumption = [...matchedRegions].sort((a, b) => b.sold_7d - a.sold_7d);
    const byRevenue = [...matchedRegions].sort((a, b) => b.estimated_revenue_7d - a.estimated_revenue_7d);
    const topCons = byConsumption[0] ?? null;
    const topRev = byRevenue[0] ?? null;
    const lowRev = byRevenue[byRevenue.length - 1] ?? null;
    const lowCons = byConsumption[byConsumption.length - 1] ?? null;

    combinedSummary = {
      source: "live_postgres_7d_and_naive_bayes",
      regions: matchedRegions.map((r) => r.region),
      combined_partner_count: matchedRegions.reduce((s, r) => s + r.partner_count, 0),
      combined_sold_7d: matchedRegions.reduce((s, r) => s + r.sold_7d, 0),
      combined_estimated_revenue_7d: matchedRegions.reduce((s, r) => s + r.estimated_revenue_7d, 0),
      highest_consumption_region: topCons
        ? {
            region: topCons.region,
            sold_7d: topCons.sold_7d,
            top_partner: topCons.top_partners[0]?.partner_name ?? null,
            top_partner_sold_7d: topCons.top_partners[0]?.sold_7d ?? 0,
          }
        : null,
      highest_revenue_region: topRev
        ? {
            region: topRev.region,
            estimated_revenue_7d: topRev.estimated_revenue_7d,
            top_partner: topRev.top_partners[0]?.partner_name ?? null,
            top_partner_revenue_7d: topRev.top_partners[0]?.estimated_revenue_7d ?? 0,
          }
        : null,
      revenue_gap_rp:
        matchedRegions.length >= 2 && topRev && lowRev
          ? topRev.estimated_revenue_7d - lowRev.estimated_revenue_7d
          : null,
      consumption_gap_units:
        matchedRegions.length >= 2 && topCons && lowCons
          ? topCons.sold_7d - lowCons.sold_7d
          : null,
    };
  }

  return {
    all_regions: allRegions.map((r) => ({
      ...r,
      top_partners: r.top_partners.slice(0, 3),
    })),
    matched_regions: matchedRegions,
    combined_summary: combinedSummary,
  };
}
