import { RETAIL_PRICE_OTHER, RETAIL_PRICE_SEBLAK } from "@daisuki/shared";
import { sql } from "../../db/client";
import { partnerNameSimilarity, type MonthlyArchiveEntry, type MonthlyRegionEntry, type MonthlyWeekEntry } from "./worker-classifier";
import { extractMentionedRegions, hasAnyRegionMention, normalizeRegionGroup } from "./region-analytics";
import { normalizeAssistantQuery } from "./query-rewrite";

const months = ["januari", "februari", "maret", "april", "mei", "juni", "juli", "agustus", "september", "oktober", "november", "desember"];
const monthPattern = "januari|jan|februari|feb|maret|mar|april|apr|mei|juni|jun|juli|jul|agustus|agu|september|sep|oktober|okt|november|nov|desember|des";
const wibYmdFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Jakarta",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function requestedHistoricalDays(message: string, now = new Date()): string[] {
  const normalized = normalizeAssistantQuery(message);
  const found = new Set<string>();
  for (const match of normalized.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) found.add(match[0]);
  const wibYear = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Jakarta", year: "numeric" }).format(now));
  const sharedMonth = new RegExp(`\\b(\\d{1,2})\\s*(?:dan|sama|sm|&|,|\\+|serta)\\s*(\\d{1,2})\\s+(${monthPattern})(?:\\s+(\\d{4}))?\\b`, "g");
  for (const match of normalized.toLowerCase().matchAll(sharedMonth)) {
    const monthIndex = months.findIndex((month) => month.startsWith(match[3]));
    const prefix = `${match[4] ?? wibYear}-${String(monthIndex + 1).padStart(2, "0")}-`;
    found.add(`${prefix}${match[1].padStart(2, "0")}`);
    found.add(`${prefix}${match[2].padStart(2, "0")}`);
  }
  for (const match of normalized.toLowerCase().matchAll(new RegExp(`\\b(\\d{1,2})\\s+(${monthPattern})(?:\\s+(\\d{4}))?\\b`, "g"))) {
    const monthIndex = months.findIndex((month) => month.startsWith(match[2]));
    found.add(`${match[3] ?? wibYear}-${String(monthIndex + 1).padStart(2, "0")}-${match[1].padStart(2, "0")}`);
  }
  const wibMonthPrefix = wibYmdFormatter.format(now).slice(0, 7);
  const bareDayPair = /\b(?:tanggal|tgl)\s+(\d{1,2})\b\s*(?:dan|sama|sm|&|,|\+|serta)\s*(?:(?:tanggal|tgl)\s+)?(\d{1,2})\b(?!\s*(?:jan|feb|mar|apr|mei|jun|jul|agu|sep|okt|nov|des))/gi;
  for (const match of normalized.matchAll(bareDayPair)) {
    const d1 = Number(match[1]);
    const d2 = Number(match[2]);
    if (d1 >= 1 && d1 <= 31) found.add(`${wibMonthPrefix}-${String(d1).padStart(2, "0")}`);
    if (d2 >= 1 && d2 <= 31) found.add(`${wibMonthPrefix}-${String(d2).padStart(2, "0")}`);
  }
  const bareDaySingle = /\b(?:tanggal|tgl)\s+(\d{1,2})\b(?!\s*(?:jan|feb|mar|apr|mei|jun|jul|agu|sep|okt|nov|des))/gi;
  for (const match of normalized.matchAll(bareDaySingle)) {
    const d = Number(match[1]);
    if (d >= 1 && d <= 31) found.add(`${wibMonthPrefix}-${String(d).padStart(2, "0")}`);
  }
  if (/\b(?:hari\s+ini|hr\s+ini|today)\b/i.test(normalized) || (/\bsekarang\b/i.test(normalized) && /\b(?:log|logs|omset|omzet|penjualan|keluar|masuk|mutasi)\b/i.test(normalized))) {
    found.add(wibYmdFormatter.format(now));
  }
  if (/\b(?:kemarin|kemaren|yesterday)\b/i.test(normalized)) {
    found.add(wibYmdFormatter.format(new Date(now.getTime() - 86_400_000)));
  }
  return [...found].filter((day) => !Number.isNaN(Date.parse(`${day}T00:00:00Z`))).slice(0, 7);
}

function normalizeHourWithMeridiem(rawHour: number, meridiem?: string): number {
  const period = (meridiem ?? "").toLowerCase();
  if (period === "malam" || period === "malem") {
    if (rawHour === 12) return 0;
    if (rawHour >= 6 && rawHour <= 11) return rawHour + 12;
  } else if (period === "siang" || period === "sore") {
    if (rawHour >= 1 && rawHour <= 11) return rawHour + 12;
  } else if (period === "pagi" && rawHour === 12) {
    return 0;
  }
  return rawHour;
}

export interface ExactLogRequest {
  partnerName: string;
  day: string;
  hour: number;
  minute: number;
  wholeHour?: boolean;
  endHour?: number;
  meridiemSpecified?: boolean;
}

const partnerTypePattern = "minimarket|supermarket|restoran|resto|hotel|resort|kafe|cafe|kedai|warung|toko|bistro|bakery|wisma";

const partnerTypePrefixRegex = new RegExp(`^(?:${partnerTypePattern})\\s+`, "i");

export function matchKnownPartnerInMessage(message: string, knownPartners?: string[]): string | null {
  if (!knownPartners?.length || !message.trim()) return null;
  let bestName: string | null = null;
  let bestScore = 0;
  for (const name of knownPartners) {
    const fullScore = partnerNameSimilarity(message, name);
    const stripped = name.replace(partnerTypePrefixRegex, "").trim();
    const strippedScore = stripped && stripped !== name ? partnerNameSimilarity(message, stripped) * 0.95 : 0;
    const score = Math.max(fullScore, strippedScore);
    if (score > bestScore || (score === bestScore && bestName && name.length > bestName.length)) {
      bestScore = score;
      bestName = name;
    }
  }
  return bestScore >= 0.75 ? bestName : null;
}

export function extractPartnerFromMessage(message: string, knownPartners?: string[]): string | null {
  const knownMatch = matchKnownPartnerInMessage(message, knownPartners);
  if (knownMatch) return knownMatch;

  const stopBoundary = `(?:(?:inin|ini|itu)\\s+)?(?:(?:pada|di|dari|ada)\\s+)?(?:t+a+n*g+a+[lh]+|tgl|jam|pukul|periode|\\d{1,2}\\s+(?:${monthPattern})|\\d{4}-\\d{2}-\\d{2})`;
  const partnerMatch =
    message.match(new RegExp(`\\b(?:mitra|cabang)\\s+(.+?)\\s+${stopBoundary}\\b`, "i")) ??
    message.match(new RegExp(`\\b((?:${partnerTypePattern})\\s+.+?)\\s+${stopBoundary}\\b`, "i")) ??
    message.match(/\b(?:mitra|cabang)\s+([a-zA-Z0-9 ._-]{3,60})[?!.,"\s]*$/i) ??
    message.match(new RegExp(`\\b((?:${partnerTypePattern})\\s+[a-zA-Z0-9 ._-]{2,60})[?!.,"\s]*$`, "i"));
  return partnerMatch?.[1]
    ?.replace(/\s+(?:inin|ini|itu|ada|pada|di|dari|periode)$/i, "")
    .replace(/^['"]|['"]$/g, "")
    .trim() || null;
}

const explicitPreviousTimeRef = /\b(?:tanggal\s+yang\s+sama|hari\s+yang\s+sama|jam\s+yang\s+sama|waktu\s+yang\s+sama|di\s+jam\s+itu|pada\s+jam\s+itu|di\s+tanggal\s+itu|pada\s+tanggal\s+itu|tadi|tersebut|yang\s+sama)\b/i;

export function resolveAdminFollowUpMessage(message: string, recentMessages: string[], knownPartners?: string[]): string {
  // Jangan warisi mitra/tanggal/jam stok ketika pertanyaan beralih ke dokumen eksternal (CV/PDF/riset) atau harga pasar bahan.
  if (
    /\b(?:cv|resume|portofolio|portfolio|karya\s+ilmiah|jurnal|penelitian|siapa\s+itu|lulusan|pendidikan)\b/i.test(message) ||
    /\b(?:harga\s+(?:pasar|cabai|bawang|telur|beras|minyak|gula|tepung|pisang|ayam|daging|bahan|komoditas|pangan))\b/i.test(message)
  ) {
    return message;
  }
  const hasDate = requestedHistoricalDays(message).length > 0;
  const extractedPartner = extractPartnerFromMessage(message, knownPartners);
  const hasPartner = Boolean(extractedPartner) || /\b(?:mitra|cabang)\s+\S+/i.test(message);
  const hasTime = /\b(?:jam|pukul)\s+\d{1,2}/i.test(message);
  if (hasDate && hasPartner) return message;
  if (!hasTime && !hasDate && !hasPartner) return message;

  // Jika Admin menyebut mitra baru tanpa tanggal & tanpa jam, dan tidak merujuk waktu percakapan sebelumnya,
  // anggap sebagai pergantian topik penuh ke mitra baru (jangan tempelkan tanggal/jam dari mitra sebelumnya).
  if (hasPartner && !hasDate && !hasTime && !explicitPreviousTimeRef.test(message)) {
    return message;
  }

  let inheritedPartner: string | null = extractedPartner;
  let inheritedDate: string | null = hasDate ? requestedHistoricalDays(message)[0] : null;
  let inheritedTime: string | null = hasTime ? (message.match(/\b(?:dari\s+)?(?:jam|pukul)\s+[^?!.,]+/i)?.[0] ?? null) : null;

  for (let i = recentMessages.length - 1; i >= 0; i--) {
    const prev = recentMessages[i];
    if (!inheritedPartner) inheritedPartner = extractPartnerFromMessage(prev, knownPartners);
    if (!inheritedDate) {
      const prevDays = requestedHistoricalDays(prev);
      if (prevDays.length === 1) inheritedDate = prevDays[0];
    }
    if (!inheritedTime) {
      inheritedTime = prev.match(/\b(?:dari\s+)?(?:jam|pukul)\s+\d{1,2}(?:[.:]\d{2})?(?:\s*wib)?(?:\s*(?:pagi|siang|sore|malam|malem))?/i)?.[0] ?? null;
    }
  }

  if (!inheritedPartner || !inheritedDate) return message;
  const parts = [message.trim()];
  if (!hasPartner) parts.push(`pada mitra ${inheritedPartner}`);
  if (!hasDate) parts.push(`pada tanggal ${inheritedDate}`);
  if (!hasTime && inheritedTime && explicitPreviousTimeRef.test(message)) parts.push(inheritedTime);
  return parts.join(" ");
}

export function parseExactLogRequest(message: string, now = new Date(), knownPartners?: string[]): ExactLogRequest | null {
  const days = requestedHistoricalDays(message, now);
  if (days.length !== 1) return null;
  const day = days[0];

  const partner = extractPartnerFromMessage(message, knownPartners);
  if (!partner) return null;

  const rangeMatch = message.match(
    /\b(?:dari\s+)?(?:jam|pukul)\s+(\d{1,2})(?:[.:](\d{2}))?\s*(pagi|siang|sore|malam|malem)?\s*(?:ke|sampai|s\/d|sd|-)\s*(?:jam|pukul)?\s*(\d{1,2})(?:[.:](\d{2}))?\s*(pagi|siang|sore|malam|malem)?\b/i,
  );
  if (rangeMatch) {
    const startHour = normalizeHourWithMeridiem(Number(rangeMatch[1]), rangeMatch[3]);
    const endHour = normalizeHourWithMeridiem(Number(rangeMatch[4]), rangeMatch[6]);
    if (startHour > 23 || endHour > 23) return null;
    return {
      partnerName: partner,
      day,
      hour: Math.min(startHour, endHour),
      minute: 0,
      wholeHour: true,
      endHour: Math.max(startHour, endHour),
      meridiemSpecified: Boolean(rangeMatch[3] || rangeMatch[6]),
    };
  }

  const exactMinute = message.match(/\b(?:jam|pukul)\s+(\d{1,2})[.:](\d{2})(?:\s*WIB)?(?:\s*(pagi|siang|sore|malam|malem))?\b/i);
  if (exactMinute) {
    const hour = normalizeHourWithMeridiem(Number(exactMinute[1]), exactMinute[3]);
    const minute = Number(exactMinute[2]);
    if (hour > 23 || minute > 59) return null;
    return {
      partnerName: partner,
      day,
      hour,
      minute,
       ...(exactMinute[3] ? { meridiemSpecified: true } : {}),
    };
  }

  const wholeHourMatch = message.match(/\b(?:jam|pukul)\s+(\d{1,2})(?:\s*WIB)?(?:\s*(pagi|siang|sore|malam|malem))?\b/i);
  if (wholeHourMatch) {
    const hour = normalizeHourWithMeridiem(Number(wholeHourMatch[1]), wholeHourMatch[2]);
    if (hour > 23) return null;
    return {
      partnerName: partner,
      day,
      hour,
      minute: 0,
      wholeHour: true,
      ...(wholeHourMatch[2] ? { meridiemSpecified: true } : {}),
    };
  }

  return null;
}

export interface ExactLogResult extends ExactLogRequest {
  partnerFound: boolean;
  partnerType?: string;
  partnerCity?: string;
  partnerProvince?: string;
  logs: Array<{ product_name: string; qty_before: number; qty_after: number; source: string; time_wib: string }>;
  dayLogs?: Array<{ product_name: string; qty_before: number; qty_after: number; source: string; time_wib: string }>;
}

export async function loadExactStockLogs(request: ExactLogRequest): Promise<ExactLogResult> {
  type PartnerRow = { id: string; name: string; partner_type: string; regency_name: string; province_name: string };
  let [partner] = await sql<PartnerRow[]>`
    SELECT id::text, name, type::text AS partner_type, COALESCE(regency_name, '') AS regency_name, COALESCE(province_name, '') AS province_name
    FROM partners WHERE lower(name) = lower(${request.partnerName}) LIMIT 1
  `;
  if (!partner) {
    const allPartners = await sql<PartnerRow[]>`
      SELECT id::text, name, type::text AS partner_type, COALESCE(regency_name, '') AS regency_name, COALESCE(province_name, '') AS province_name
      FROM partners WHERE is_active = true
    `;
    const best = [...allPartners]
      .map((row) => ({ row, sim: partnerNameSimilarity(request.partnerName, row.name) }))
      .sort((a, b) => b.sim - a.sim)[0];
    if (best && best.sim >= 0.72) {
      partner = best.row;
    }
  }
  if (!partner) return { ...request, partnerFound: false, logs: [] };

  const queryWindow = async (hourNum: number) => {
    const hour = String(hourNum).padStart(2, "0");
    const minute = String(request.minute).padStart(2, "0");
    const start = new Date(`${request.day}T${hour}:${minute}:00+07:00`);
    const startIso = start.toISOString();
    const durationMs = request.endHour !== undefined
      ? ((request.endHour - request.hour + 1) * 3_600_000)
      : request.wholeHour
        ? 3_600_000
        : 60_000;
    const endIso = new Date(start.getTime() + durationMs).toISOString();
    return sql<ExactLogResult["logs"]>`
      SELECT pr.name AS product_name, sl.qty_before::int, sl.qty_after::int, sl.source::text,
        to_char(sl.created_at AT TIME ZONE 'Asia/Jakarta', 'HH24:MI:SS') AS time_wib
      FROM stock_logs sl JOIN products pr ON pr.id = sl.product_id
      WHERE sl.partner_id = ${partner.id}::uuid AND sl.created_at >= ${startIso}::timestamptz
        AND sl.created_at < ${endIso}::timestamptz AND sl.qty_before > sl.qty_after
        AND pr.name IN ('Seblak Jadul Instan', 'Basreng Daun Jeruk', 'Makaroni Daun Jeruk', 'Keripik Pisang Rasa Coklat')
      ORDER BY sl.created_at, pr.name
    `;
  };

  let resolvedHour = request.hour;
  let rows = await queryWindow(resolvedHour);
  if (!rows.length && !request.meridiemSpecified && request.endHour === undefined && request.hour >= 1 && request.hour <= 6) {
    const afternoonRows = await queryWindow(request.hour + 12);
    if (afternoonRows.length) {
      resolvedHour = request.hour + 12;
      rows = afternoonRows;
    }
  }

  const dayStart = new Date(`${request.day}T00:00:00+07:00`);
  const dayEnd = new Date(dayStart.getTime() + 86_400_000);
  const allDayRows = !rows.length ? await sql<ExactLogResult["logs"]>`
    SELECT pr.name AS product_name, sl.qty_before::int, sl.qty_after::int, sl.source::text,
      to_char(sl.created_at AT TIME ZONE 'Asia/Jakarta', 'HH24:MI:SS') AS time_wib
    FROM stock_logs sl JOIN products pr ON pr.id = sl.product_id
    WHERE sl.partner_id = ${partner.id}::uuid AND sl.created_at >= ${dayStart.toISOString()}::timestamptz
      AND sl.created_at < ${dayEnd.toISOString()}::timestamptz AND sl.qty_before > sl.qty_after
      AND pr.name IN ('Seblak Jadul Instan', 'Basreng Daun Jeruk', 'Makaroni Daun Jeruk', 'Keripik Pisang Rasa Coklat')
    ORDER BY sl.created_at, pr.name
  ` : [];

  return {
    ...request,
    hour: resolvedHour,
    partnerName: partner.name,
    partnerFound: true,
    partnerType: partner.partner_type,
    partnerCity: partner.regency_name,
    partnerProvince: partner.province_name,
    logs: [...rows],
    dayLogs: [...allDayRows],
  };
}

export function exactStockLogReply(result: ExactLogResult): string {
  const startHour = String(result.hour).padStart(2, "0");
  const startMinute = String(result.minute).padStart(2, "0");
  const timeLabel = result.endHour !== undefined
    ? `rentang pukul ${startHour}:00–${String(result.endHour).padStart(2, "0")}:59 WIB`
    : result.wholeHour
      ? `rentang pukul ${startHour}:00–${startHour}:59 WIB`
      : `pukul ${startHour}:${startMinute} WIB`;
  const label = `${result.day} ${timeLabel}`;
  if (!result.partnerFound) return `Mitra ${result.partnerName} tidak ditemukan di database.`;
  const profileParts = [result.partnerType, result.partnerCity, result.partnerProvince].filter(Boolean);
  const profileText = profileParts.length ? ` (${profileParts.join(", ")})` : "";
  if (!result.logs.length) {
    const scopeWord = result.endHour !== undefined || result.wholeHour ? "rentang jam tersebut" : "menit tersebut";
    const base = `Tidak ada log penurunan stok yang tercatat untuk ${result.partnerName}${profileText} pada ${label}. Ini tidak membuktikan bahwa tidak ada penjualan; hanya tidak ada catatan pada ${scopeWord}.`;
    if (result.dayLogs?.length) {
      const otherLines = result.dayLogs.map((row) => `- ${row.product_name}: ${row.qty_before} → ${row.qty_after} pcs (keluar ${row.qty_before - row.qty_after} pcs; ${row.time_wib} WIB; ${row.source})`);
      return `${base}\n\nNamun pada tanggal **${result.day}**, tercatat **${result.dayLogs.length} log minus** untuk **${result.partnerName}** pada jam lain:\n${otherLines.join("\n")}`;
    }
    return base;
  }
  const total = result.logs.reduce((sum, row) => sum + row.qty_before - row.qty_after, 0);
  const lines = result.logs.map((row) => `- ${row.product_name}: ${row.qty_before} → ${row.qty_after} pcs (keluar ${row.qty_before - row.qty_after} pcs; ${row.time_wib} WIB; ${row.source})`);
  return `Pada ${label}, tercatat **${result.logs.length} log minus** (total stok keluar **${total.toLocaleString("id-ID")} pcs**) untuk **${result.partnerName}**${profileText}:\n${lines.join("\n")}`;
}

export function historicalPartnerDayReply(message: string, days: HistoricalDay[]): string | null {
  if (
    days.length !== 1 ||
    !(/\b(?:mitra|cabang)\b/i.test(message) || extractPartnerFromMessage(message)) ||
    /paling|tertinggi|terbanyak|terbesar/i.test(message) ||
    /\b(?:omzet|omset|pendapatan|revenue|rupiah|uang|sekarang|hari\s+ini|hr\s+ini|masuk|restock)\b/i.test(message) ||
    /\b(?:periode|rentang|\d{1,2}\s*(?:sampai|s\/d|sd|hingga|-)\s*\d{1,2})\b/i.test(message)
  ) {
    return null;
  }
  const day = days[0];
  if (!day.partners.length) return null;
  const best = day.partners
    .map((row) => ({ row, sim: partnerNameSimilarity(message, row.name) }))
    .sort((a, b) => b.sim - a.sim)[0];
  if (!best || best.sim < 0.72) return null;
  return `Pada ${day.day} WIB, **${best.row.name}** mencatat **${best.row.log_count} log minus** dengan total stok keluar **${best.row.units.toLocaleString("id-ID")} pcs**.`;
}

export interface HistoricalDay {
  day: string;
  total_units: number;
  total_omzet_rp?: number;
  log_count: number;
  partners: Array<{
    name: string;
    units: number;
    log_count: number;
    omzet_rp?: number;
    restock_units?: number;
    restock_log_count?: number;
    total_log_count?: number;
  }>;
}

export async function loadHistoricalConsumption(message: string): Promise<HistoricalDay[]> {
  const dates = requestedHistoricalDays(message);
  return Promise.all(dates.map(async (day) => {
    const start = new Date(`${day}T00:00:00+07:00`);
    const startIso = start.toISOString();
    const endIso = new Date(start.getTime() + 86_400_000).toISOString();
    const rows = await sql<{
      name: string;
      units: number;
      log_count: number;
      omzet_rp: string;
      restock_units: number;
      restock_log_count: number;
      total_log_count: number;
    }[]>`
      SELECT pa.name,
        COALESCE(SUM(GREATEST(sl.qty_before - sl.qty_after, 0)) FILTER (WHERE sl.source = 'manual_update'), 0)::int AS units,
        COUNT(*) FILTER (WHERE sl.source = 'manual_update')::int AS log_count,
        COALESCE(SUM(GREATEST(sl.qty_before - sl.qty_after, 0) *
          CASE WHEN pr.sku = 'DSK-SB-001' THEN ${RETAIL_PRICE_SEBLAK}::bigint ELSE ${RETAIL_PRICE_OTHER}::bigint END)
          FILTER (WHERE sl.source = 'manual_update' AND sl.qty_before > sl.qty_after), 0)::text AS omzet_rp,
        COALESCE(SUM(GREATEST(sl.qty_after - sl.qty_before, 0)) FILTER (WHERE sl.source = 'order_received'), 0)::int AS restock_units,
        COUNT(*) FILTER (WHERE sl.source = 'order_received')::int AS restock_log_count,
        COUNT(*)::int AS total_log_count
      FROM stock_logs sl
      JOIN partners pa ON pa.id = sl.partner_id
      JOIN products pr ON pr.id = sl.product_id
      WHERE sl.created_at >= ${startIso}::timestamptz AND sl.created_at < ${endIso}::timestamptz
        AND pr.name IN ('Seblak Jadul Instan', 'Basreng Daun Jeruk', 'Makaroni Daun Jeruk', 'Keripik Pisang Rasa Coklat')
      GROUP BY pa.id, pa.name
      ORDER BY units DESC, total_log_count DESC, pa.name
    `;
    const partners = [...rows].map((r) => ({
      name: String(r.name),
      units: Number(r.units),
      log_count: Number(r.log_count),
      omzet_rp: Number(r.omzet_rp),
      restock_units: Number(r.restock_units),
      restock_log_count: Number(r.restock_log_count),
      total_log_count: Number(r.total_log_count),
    }));
    return {
      day,
      total_units: partners.reduce((sum, row) => sum + row.units, 0),
      total_omzet_rp: partners.reduce((sum, row) => sum + row.omzet_rp, 0),
      log_count: partners.reduce((sum, row) => sum + row.log_count, 0),
      partners,
    };
  }));
}

export function historicalTopReply(message: string, days: HistoricalDay[]): string | null {
  if (days.length !== 1 || !/mitra|cabang/i.test(message) || !/paling|tertinggi|terbanyak|terbesar/i.test(message)
    || !/konsumsi|stok|stock|terjual/i.test(message)) return null;
  const day = days[0];
  if (!day.partners.length) return null;
  const top = day.partners[0];
  const tied = day.partners.filter((row) => row.units === top.units);
  const label = tied.length === 1 ? `**${top.name}**` : tied.map((row) => `**${row.name}**`).join(", ");
  return `Pada ${day.day} WIB, mitra dengan konsumsi stok tertinggi adalah ${label}: **${top.units.toLocaleString("id-ID")} pcs**. Angka ini dihitung dari ${top.log_count} log stok fisik; total jaringan hari itu ${day.total_units.toLocaleString("id-ID")} pcs.`;
}

export function historicalComparisonReply(message: string, days: HistoricalDay[]): string | null {
  if (!/banding|perbandingan|selisih|perubahan|\bvs\b/i.test(message)
    || !/konsumsi|stok|stock|terjual|keluar|penjualan|log/i.test(message)) return null;
  if (days.length === 1) {
    const day = days[0];
    const matched = day.partners
      .map((row) => ({ row, sim: partnerNameSimilarity(message, row.name) }))
      .filter((item) => item.sim >= 0.72)
      .sort((a, b) => b.sim - a.sim)
      .slice(0, 2);
    if (matched.length === 2) {
      const [firstPartner, secondPartner] = matched.map((item) => item.row);
      const diff = firstPartner.units - secondPartner.units;
      const leader = diff > 0
        ? `**${firstPartner.name}** lebih tinggi **${Math.abs(diff).toLocaleString("id-ID")} pcs**.`
        : diff < 0
          ? `**${secondPartner.name}** lebih tinggi **${Math.abs(diff).toLocaleString("id-ID")} pcs**.`
          : "Keduanya mencatat jumlah stok keluar yang sama.";
      return `Perbandingan stok keluar pada ${day.day} WIB:\n- **${firstPartner.name}**: **${firstPartner.units.toLocaleString("id-ID")} pcs** (${firstPartner.log_count} log)\n- **${secondPartner.name}**: **${secondPartner.units.toLocaleString("id-ID")} pcs** (${secondPartner.log_count} log)\n${leader}`;
    }
    return null;
  }
  if (days.length !== 2) return null;
  const [first, second] = [...days].sort((a, b) => a.day.localeCompare(b.day));
  const normalizedMessage = message.toLocaleLowerCase("id-ID");
  const partner = [...new Set([...first.partners, ...second.partners].map((row) => row.name))]
    .sort((a, b) => b.length - a.length)
    .find((name) => {
      const escaped = name.toLocaleLowerCase("id-ID").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}(?=$|[^\\p{L}\\p{N}])`, "u").test(normalizedMessage);
    });
  if (partner) {
    const firstRow = first.partners.find((row) => row.name.toLocaleLowerCase("id-ID") === partner.toLocaleLowerCase("id-ID"));
    const secondRow = second.partners.find((row) => row.name.toLocaleLowerCase("id-ID") === partner.toLocaleLowerCase("id-ID"));
    if (!firstRow || !secondRow) {
      const available = firstRow ?? secondRow;
      const availableDay = firstRow ? first.day : second.day;
      const missingDay = firstRow ? second.day : first.day;
      return `Untuk **${partner}**, ${availableDay} tercatat **${available?.units.toLocaleString("id-ID")} pcs** keluar dari ${available?.log_count} log. Pada ${missingDay} tidak ada log penurunan stok; selisih kedua tanggal belum dapat dihitung dari catatan yang tersedia.`;
    }
    const difference = secondRow.units - firstRow.units;
    const higher = difference > 0 ? second.day : difference < 0 ? first.day : "sama";
    return `Stok keluar **${partner}**: ${first.day} **${firstRow.units.toLocaleString("id-ID")} pcs** (${firstRow.log_count} log), ${second.day} **${secondRow.units.toLocaleString("id-ID")} pcs** (${secondRow.log_count} log). ${higher === "sama" ? "Keduanya sama." : `${higher} lebih tinggi **${Math.abs(difference).toLocaleString("id-ID")} pcs**.`}`;
  }
  if (/\bmitra\b|\bcabang\b/i.test(message) && !/semua|seluruh|jaringan/i.test(message)) return null;
  if (!first.partners.length || !second.partners.length) return null;
  const difference = second.total_units - first.total_units;
  const direction = difference > 0 ? "naik" : difference < 0 ? "turun" : "tetap";
  return `Konsumsi stok seluruh mitra pada ${first.day} adalah **${first.total_units.toLocaleString("id-ID")} pcs**, sedangkan ${second.day} **${second.total_units.toLocaleString("id-ID")} pcs**. Perubahannya ${direction} **${Math.abs(difference).toLocaleString("id-ID")} pcs** berdasarkan log stok fisik.`;
}

const MONTH_LABELS_ID = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
];

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const temp = prev[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + cost);
      diag = temp;
    }
  }
  return prev[b.length];
}

function matchMonthIndex(token: string): number {
  const clean = token.toLowerCase().replace(/^bulan/, "");
  if (!clean) return -1;
  const exactIdx = months.findIndex((m) => m === clean || (clean.length === 3 && m.startsWith(clean)) || (clean === "ags" && m === "agustus") || (clean === "sept" && m === "september"));
  if (exactIdx !== -1) return exactIdx;
  if (clean.length < 5) return -1;
  let bestIdx = -1;
  let bestDist = 3;
  for (let i = 0; i < months.length; i++) {
    const dist = levenshteinDistance(clean, months[i]);
    const maxAllowed = months[i].length >= 7 ? 2 : 1;
    if (dist <= maxAllowed && dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export function requestedHistoricalMonths(message: string, now = new Date()): string[] {
  const found = new Set<string>();
  const lower = normalizeAssistantQuery(message).toLowerCase();
  const [wibYearStr, wibMonthStr] = wibYmdFormatter.format(now).split("-");
  const wibYear = Number(wibYearStr);
  const wibMonth = Number(wibMonthStr);

  // 1. Format eksplisit YYYY-MM
  for (const match of lower.matchAll(/\b(20\d{2})-(0[1-9]|1[0-2])\b/g)) {
    found.add(`${match[1]}-${match[2]}`);
  }

  // 2. Relatif: "bulan lalu" / "bulan kemarin", "bulan ini", & "tahun ini" / "setahun"
  if (/\bbulan\s+(?:lalu|kemarin|kemaren|sebelumnya)\b/i.test(lower)) {
    const prevDate = new Date(Date.UTC(wibYear, wibMonth - 2, 1));
    found.add(`${prevDate.getUTCFullYear()}-${String(prevDate.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  if (/\bbulan\s+ini\b/i.test(lower)) {
    found.add(`${wibYear}-${String(wibMonth).padStart(2, "0")}`);
  }
  if (/\b(?:tahun\s+ini|setahun\s+(?:ini|penuh)|sepanjang\s+tahun)\b/i.test(lower)) {
    for (let m = 1; m <= wibMonth; m += 1) {
      found.add(`${wibYear}-${String(m).padStart(2, "0")}`);
    }
  }

  // 3. Nama bulan Indonesia (termasuk alias & typo seperti "novemvber", "oktber", "bulanoktber")
  const tokens = lower.match(/[a-z0-9]+/g) ?? [];
  const detectedIndices: Array<{ year: number; month: number }> = [];
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (/^\d+$/.test(tok)) continue;
    const mIdx = matchMonthIndex(tok);
    if (mIdx === -1) continue;
    // Cek apakah diikuti tahun eksplisit (mis. "oktober 2025")
    const nextTok = tokens[i + 1];
    const explicitYear = nextTok && /^20\d{2}$/.test(nextTok) ? Number(nextTok) : wibYear;
    const ym = `${explicitYear}-${String(mIdx + 1).padStart(2, "0")}`;
    found.add(ym);
    detectedIndices.push({ year: explicitYear, month: mIdx + 1 });
  }

  // 4. Ekspansi rentang bulan tanpa batas 6 bulan (mis. "oktober sampai desember" atau "januari sampai desember")
  if (detectedIndices.length >= 2 && /\b(?:sampai|hingga|s\/d|sd)\b|-/i.test(lower)) {
    const sorted = [...detectedIndices].sort((a, b) => a.year - b.year || a.month - b.month);
    const start = sorted[0];
    const end = sorted[sorted.length - 1];
    let y = start.year;
    let m = start.month;
    let guard = 0;
    while ((y < end.year || (y === end.year && m <= end.month)) && guard < 36) {
      found.add(`${y}-${String(m).padStart(2, "0")}`);
      m += 1;
      if (m > 12) {
        m = 1;
        y += 1;
      }
      guard += 1;
    }
  }

  return [...found].sort();
}

function monthRangeUtc(ym: string): { startIso: string; endIso: string; label: string } {
  const [yStr, mStr] = ym.split("-");
  const year = Number(yStr);
  const month = Number(mStr);
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  const startIso = `${year}-${String(month).padStart(2, "0")}-01T00:00:00+07:00`;
  const endIso = `${nextYear}-${String(nextMonth).padStart(2, "0")}-01T00:00:00+07:00`;
  const label = `${MONTH_LABELS_ID[month - 1] ?? ym} ${year}`;
  return { startIso, endIso, label };
}

async function loadMonthlySummaryFromDb(ym: string, message = ""): Promise<MonthlyArchiveEntry> {
  const { startIso, endIso, label } = monthRangeUtc(ym);
  const [yStr, mStr] = ym.split("-");
  const daysInMonth = new Date(Date.UTC(Number(yStr), Number(mStr), 0)).getUTCDate();
  const shortMonth = (MONTH_LABELS_ID[Number(mStr) - 1] ?? ym).slice(0, 3);
  const [productRows, partnerRows, probRows, weeklyRows] = await Promise.all([
    sql<Array<{
      product_name: string;
      units_sold: number;
      manual_logs: number;
      restock_units: number;
      restock_logs: number;
      total_logs: number;
    }>>`
      SELECT
        pr.name AS product_name,
        COALESCE(SUM(GREATEST(sl.qty_before - sl.qty_after, 0))
          FILTER (WHERE sl.source = 'manual_update' AND sl.qty_before > sl.qty_after), 0)::int AS units_sold,
        COUNT(*) FILTER (WHERE sl.source = 'manual_update')::int AS manual_logs,
        COALESCE(SUM(GREATEST(sl.qty_after - sl.qty_before, 0))
          FILTER (WHERE sl.source = 'order_received' AND sl.qty_after > sl.qty_before), 0)::int AS restock_units,
        COUNT(*) FILTER (WHERE sl.source = 'order_received')::int AS restock_logs,
        COUNT(*)::int AS total_logs
      FROM stock_logs sl
      JOIN products pr ON pr.id = sl.product_id
      WHERE sl.created_at >= ${startIso}::timestamptz AND sl.created_at < ${endIso}::timestamptz
        AND pr.name IN ('Seblak Jadul Instan', 'Basreng Daun Jeruk', 'Makaroni Daun Jeruk', 'Keripik Pisang Rasa Coklat')
      GROUP BY pr.name
      ORDER BY units_sold DESC, pr.name
    `,
    sql<Array<{
      partner_name: string;
      city: string | null;
      province: string | null;
      units_sold: number;
      omzet_rp: string;
      log_count: number;
    }>>`
      SELECT
        pa.name AS partner_name,
        pa.regency_name AS city,
        pa.province_name AS province,
        COALESCE(SUM(GREATEST(sl.qty_before - sl.qty_after, 0))
          FILTER (WHERE sl.source = 'manual_update' AND sl.qty_before > sl.qty_after), 0)::int AS units_sold,
        COALESCE(SUM(GREATEST(sl.qty_before - sl.qty_after, 0) *
          CASE WHEN pr.sku = 'DSK-SB-001' THEN ${RETAIL_PRICE_SEBLAK}::bigint ELSE ${RETAIL_PRICE_OTHER}::bigint END)
          FILTER (WHERE sl.source = 'manual_update' AND sl.qty_before > sl.qty_after), 0)::text AS omzet_rp,
        COUNT(*)::int AS log_count
      FROM stock_logs sl
      JOIN partners pa ON pa.id = sl.partner_id
      JOIN products pr ON pr.id = sl.product_id
      WHERE sl.created_at >= ${startIso}::timestamptz AND sl.created_at < ${endIso}::timestamptz
        AND pr.name IN ('Seblak Jadul Instan', 'Basreng Daun Jeruk', 'Makaroni Daun Jeruk', 'Keripik Pisang Rasa Coklat')
      GROUP BY pa.id, pa.name, pa.regency_name, pa.province_name
      ORDER BY units_sold DESC, log_count DESC, pa.name
    `,
    sql<Array<{
      start_date: string;
      end_date: string;
      published_at: string;
      payload: Record<string, unknown> | null;
    }>>`
      SELECT ar.start_date::text AS start_date, ar.end_date::text AS end_date,
             ar.published_at::text AS published_at, ara.payload
      FROM analysis_runs ar
      JOIN analysis_run_artifacts ara ON ara.run_id = ar.id
      WHERE ar.status = 'published'
        AND ara.file_name = 'regional_stockout_insights.json'
        AND ara.payload IS NOT NULL
        AND ar.start_date < ${endIso.slice(0, 10)}::date
        AND ar.end_date >= ${startIso.slice(0, 10)}::date
      ORDER BY ar.published_at DESC
    `,
    sql<Array<{
      week_number: number;
      units_sold: number;
      omzet_rp: string;
    }>>`
      SELECT
        LEAST(4, GREATEST(1, CEIL(EXTRACT(DAY FROM sl.created_at AT TIME ZONE 'Asia/Jakarta') / 7.0)))::int AS week_number,
        COALESCE(SUM(GREATEST(sl.qty_before - sl.qty_after, 0))
          FILTER (WHERE sl.source = 'manual_update' AND sl.qty_before > sl.qty_after), 0)::int AS units_sold,
        COALESCE(SUM(GREATEST(sl.qty_before - sl.qty_after, 0) *
          CASE WHEN pr.sku = 'DSK-SB-001' THEN ${RETAIL_PRICE_SEBLAK}::bigint ELSE ${RETAIL_PRICE_OTHER}::bigint END)
          FILTER (WHERE sl.source = 'manual_update' AND sl.qty_before > sl.qty_after), 0)::text AS omzet_rp
      FROM stock_logs sl
      JOIN products pr ON pr.id = sl.product_id
      WHERE sl.created_at >= ${startIso}::timestamptz AND sl.created_at < ${endIso}::timestamptz
        AND pr.name IN ('Seblak Jadul Instan', 'Basreng Daun Jeruk', 'Makaroni Daun Jeruk', 'Keripik Pisang Rasa Coklat')
      GROUP BY 1
      ORDER BY 1 ASC
    `,
  ]);

  const weeklyMap = new Map<number, { units_sold: number; omzet_rp: number }>();
  for (const row of weeklyRows) {
    weeklyMap.set(Number(row.week_number), {
      units_sold: Number(row.units_sold ?? 0),
      omzet_rp: Number(row.omzet_rp ?? 0),
    });
  }
  const weekRanges: Array<[number, number, number]> = [
    [1, 1, 7],
    [2, 8, 14],
    [3, 15, 21],
    [4, 22, daysInMonth],
  ];
  const weekly_breakdown: MonthlyWeekEntry[] = weekRanges.map(([wk, dStart, dEnd]) => {
    const agg = weeklyMap.get(wk) ?? { units_sold: 0, omzet_rp: 0 };
    return {
      week_number: wk,
      week_label: `Minggu ${wk}`,
      date_range: `${dStart}–${dEnd} ${shortMonth}`,
      units_sold: agg.units_sold,
      omzet_rp: agg.omzet_rp,
    };
  });
  const highest_week = weekly_breakdown.some((w) => w.units_sold > 0 || w.omzet_rp > 0)
    ? [...weekly_breakdown].sort((a, b) => b.omzet_rp - a.omzet_rp || b.units_sold - a.units_sold)[0]
    : null;

  const products = [...productRows].map((row) => {
    const units = Number(row.units_sold);
    const price = row.product_name.toLowerCase().includes("seblak") ? RETAIL_PRICE_SEBLAK : RETAIL_PRICE_OTHER;
    return {
      product_name: String(row.product_name),
      units_sold: units,
      omzet_rp: units * price,
    };
  });
  const total_units_sold = products.reduce((s, p) => s + p.units_sold, 0);
  const total_omzet_rp = products.reduce((s, p) => s + p.omzet_rp, 0);
  const manual_log_count = [...productRows].reduce((s, r) => s + Number(r.manual_logs), 0);
  const restock_units = [...productRows].reduce((s, r) => s + Number(r.restock_units), 0);
  const restock_log_count = [...productRows].reduce((s, r) => s + Number(r.restock_logs), 0);
  const total_log_count = [...productRows].reduce((s, r) => s + Number(r.total_logs), 0);

  const partnersList = [...partnerRows].map((row) => ({
    partner_name: String(row.partner_name),
    units_sold: Number(row.units_sold),
    omzet_rp: Number(row.omzet_rp),
    log_count: Number(row.log_count),
  }));

  const regionAccMap = new Map<
    string,
    {
      region: string;
      sold_units: number;
      omzet_rp: number;
      partners: Array<{ partner_name: string; city: string; sold_units: number; omzet_rp: number }>;
    }
  >();
  for (const row of partnerRows) {
    const partnerName = String(row.partner_name);
    const region = normalizeRegionGroup(row.city, row.province, partnerName);
    const cityLabel = row.city && row.city !== "-" ? String(row.city) : region;
    const units = Number(row.units_sold ?? 0);
    const omzet = Number(row.omzet_rp ?? 0);
    const reg = regionAccMap.get(region) ?? {
      region,
      sold_units: 0,
      omzet_rp: 0,
      partners: [],
    };
    reg.sold_units += units;
    reg.omzet_rp += omzet;
    reg.partners.push({
      partner_name: partnerName,
      city: cityLabel,
      sold_units: units,
      omzet_rp: omzet,
    });
    regionAccMap.set(region, reg);
  }
  const allRegions: MonthlyRegionEntry[] = Array.from(regionAccMap.values())
    .map((reg) => ({
      region: reg.region,
      partner_count: reg.partners.length,
      sold_units: reg.sold_units,
      omzet_rp: reg.omzet_rp,
      top_partners: [...reg.partners]
        .sort((a, b) => b.omzet_rp - a.omzet_rp || b.sold_units - a.sold_units)
        .slice(0, 5),
    }))
    .sort((a, b) => b.omzet_rp - a.omzet_rp || b.sold_units - a.sold_units);

  const mentionedRegions = message
    ? extractMentionedRegions(message, allRegions.map((r) => r.region))
    : [];
  const matchedRegions = mentionedRegions
    .map((name) => allRegions.find((r) => r.region === name))
    .filter((entry): entry is MonthlyRegionEntry => Boolean(entry));

  let probability_summary: MonthlyArchiveEntry["probability_summary"] = {
    available: false,
    note: `Belum ada run analisis probabilitas stockout Naive Bayes yang diterbitkan pada ${label}.`,
  };
  if (probRows.length > 0 && probRows[0].payload) {
    const latest = probRows[0];
    const payload = latest.payload!;
    const summary = (payload.summary ?? {}) as Record<string, unknown>;
    const rankings = Array.isArray(payload.regional_rankings) ? payload.regional_rankings as Array<Record<string, unknown>> : [];
    const avgProbs = rankings.map((r) => Number(r.average_stockout_probability ?? 0));
    const peakProbs = rankings.map((r) => Number(r.peak_stockout_probability ?? 0));
    probability_summary = {
      available: true,
      runs_count: probRows.length,
      latest_period: `${latest.start_date} sampai ${latest.end_date}`,
      covered_periods: [...new Set(probRows.map((r) => `${r.start_date} sampai ${r.end_date}`))],
      red_zone_regions_count: Number(summary.red_zone_regions_count ?? 0),
      yellow_zone_regions_count: Number(summary.yellow_zone_regions_count ?? 0),
      green_zone_regions_count: Number(summary.green_zone_regions_count ?? 0),
      high_risk_items_count: Number(summary.high_risk_items_count ?? 0),
      total_items_analyzed: Number(summary.total_items_analyzed ?? 0),
      average_stockout_probability: avgProbs.length ? Math.round((avgProbs.reduce((a, b) => a + b, 0) / avgProbs.length) * 10) / 10 : 0,
      peak_stockout_probability: peakProbs.length ? Math.round(Math.max(...peakProbs) * 10) / 10 : 0,
      top_risk_regions: rankings.slice(0, 5).map((r) => ({
        region: String(r.regency_name ?? ""),
        province: String(r.province_name ?? ""),
        zone: String(r.regional_zone ?? ""),
        peak_stockout_probability: Math.round(Number(r.peak_stockout_probability ?? 0) * 10) / 10,
        average_stockout_probability: Math.round(Number(r.average_stockout_probability ?? 0) * 10) / 10,
      })),
    };
  }

  return {
    month: ym,
    month_label: label,
    source: "neon:stock_logs+analysis_runs",
    total_units_sold,
    total_omzet_rp,
    manual_log_count,
    restock_units,
    restock_log_count,
    total_log_count,
    active_partners_count: partnersList.length,
    products,
    top_partners: partnersList.slice(0, 10),
    weekly_breakdown,
    highest_week,
    regions: allRegions.slice(0, 12).map((r) => ({ ...r, top_partners: r.top_partners.slice(0, 3) })),
    ...(matchedRegions.length > 0 ? { matched_regions: matchedRegions } : {}),
    probability_summary,
  };
}

const OFFICIAL_PRODUCT_ORDER = [
  "Seblak Jadul Instan",
  "Basreng Daun Jeruk",
  "Makaroni Daun Jeruk",
  "Keripik Pisang Rasa Coklat",
] as const;

export function enrichAdminMonthlyPdfReply(
  reply: string,
  monthlySummaries: MonthlyArchiveEntry[],
  warehouseStocks: Array<{ name: string; central_stock: number }> = [],
): string {
  if (!reply || !monthlySummaries.length) return reply;
  const pdfBlockRegex = /```tool:pdf_export\s*([\s\S]*?)```/i;
  const match = reply.match(pdfBlockRegex);
  if (!match) return reply;

  let parsed: Record<string, unknown>;
  try {
    const raw = JSON.parse(match[1].trim());
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return reply;
    parsed = raw as Record<string, unknown>;
  } catch {
    return reply;
  }

  const centralMap = new Map(warehouseStocks.map((w) => [w.name.toLowerCase(), w.central_stock]));
  const productTotals = new Map<string, { units_sold: number; omzet_rp: number }>();
  for (const name of OFFICIAL_PRODUCT_ORDER) {
    productTotals.set(name, { units_sold: 0, omzet_rp: 0 });
  }
  for (const month of monthlySummaries) {
    for (const p of month.products ?? []) {
      const key = OFFICIAL_PRODUCT_ORDER.find((name) => name.toLowerCase() === String(p.product_name).toLowerCase()) ?? p.product_name;
      const prev = productTotals.get(key) ?? { units_sold: 0, omzet_rp: 0 };
      const units = Number(p.units_sold ?? 0);
      const unitPrice = key.toLowerCase().includes("seblak") ? RETAIL_PRICE_SEBLAK : RETAIL_PRICE_OTHER;
      const omzet = Number(p.omzet_rp ?? units * unitPrice);
      productTotals.set(key, {
        units_sold: prev.units_sold + units,
        omzet_rp: prev.omzet_rp + omzet,
      });
    }
  }

  const items = Array.from(productTotals.entries())
    .map(([product_name, agg]) => {
      const unit_price = product_name.toLowerCase().includes("seblak") ? RETAIL_PRICE_SEBLAK : RETAIL_PRICE_OTHER;
      const current_stock = centralMap.get(product_name.toLowerCase());
      const stock_status =
        typeof current_stock !== "number"
          ? "tersedia"
          : current_stock <= 0
            ? "habis"
            : current_stock < 100
              ? "menipis"
              : "tersedia";
      return {
        product_name,
        sold_qty: agg.units_sold,
        unit_price,
        subtotal: agg.omzet_rp,
        ...(typeof current_stock === "number" ? { current_stock } : {}),
        stock_status,
      };
    })
    .sort((a, b) => b.subtotal - a.subtotal || b.sold_qty - a.sold_qty);

  const total_units_sold = items.reduce((sum, item) => sum + item.sold_qty, 0);
  const total_revenue = items.reduce((sum, item) => sum + item.subtotal, 0);
  const top_product = items[0]?.product_name ?? "-";

  const monthly_breakdowns = monthlySummaries.map((m) => ({
    month: m.month,
    month_label: m.month_label,
    total_units_sold: m.total_units_sold,
    total_omzet_rp: m.total_omzet_rp,
    weekly_breakdown: m.weekly_breakdown ?? [],
    highest_week: m.highest_week ?? null,
  }));

  const peakSummaryLines = monthly_breakdowns
    .filter((m) => m.highest_week)
    .map(
      (m) =>
        `${m.month_label}: puncak di ${m.highest_week!.week_label} (${m.highest_week!.date_range}) sebesar ${m.highest_week!.units_sold.toLocaleString("id-ID")} pcs (Rp ${m.highest_week!.omzet_rp.toLocaleString("id-ID")})`,
    );

  const periodLabel =
    monthlySummaries.length === 1
      ? monthlySummaries[0].month_label
      : `${monthlySummaries[0].month_label} – ${monthlySummaries[monthlySummaries.length - 1].month_label}`;

  const enriched = {
    ...parsed,
    period: periodLabel,
    partner_name: "Admin Daisuki Pusat",
    city: "Pusat",
    summary_metrics: {
      total_units_sold,
      total_revenue,
      formatted_revenue: `Rp ${total_revenue.toLocaleString("id-ID")}`,
      top_product,
    },
    items,
    monthly_breakdowns,
    recommendation:
      peakSummaryLines.length > 0
        ? `Rincian mencakup seluruh 4 produk resmi Daisuki. ${peakSummaryLines.join(". ")}.`
        : typeof parsed.recommendation === "string" && parsed.recommendation.trim()
          ? parsed.recommendation
          : "Rincian mencakup seluruh 4 produk resmi Daisuki berdasarkan data penjualan tercatat.",
  };

  return reply.replace(
    pdfBlockRegex,
    `\`\`\`tool:pdf_export\n${JSON.stringify(enriched, null, 2)}\n\`\`\``,
  );
}

export async function loadMonthlyHistoricalSummaries(
  message: string,
  modelArchive?: MonthlyArchiveEntry[],
  now = new Date(),
): Promise<MonthlyArchiveEntry[]> {
  let requested = requestedHistoricalMonths(message, now);
  const asksAllPeriods =
    requested.length === 0 &&
    /\b(?:semua\s+bulan|seluruh\s+bulan|semua\s+periode|sepanjang\s+waktu|keseluruhan|total\s+semua)\b/i.test(message) &&
    /\b(?:omset|omzet|pendapatan|pemasukan|penjualan|konsumsi|terjual|rekap|laporan|analisis)\b/i.test(message);
  if (asksAllPeriods) {
    const activeMonths = await sql<Array<{ ym: string }>>`
      SELECT DISTINCT to_char(sl.created_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM') AS ym
      FROM stock_logs sl
      JOIN products pr ON pr.id = sl.product_id
      WHERE pr.name IN ('Seblak Jadul Instan', 'Basreng Daun Jeruk', 'Makaroni Daun Jeruk', 'Keripik Pisang Rasa Coklat')
      ORDER BY 1 ASC
    `;
    requested = activeMonths.map((row) => String(row.ym)).filter(Boolean);
  }
  if (!requested.length) return [];
  const currentYm = wibYmdFormatter.format(now).slice(0, 7);
  const archiveMap = new Map<string, MonthlyArchiveEntry>();
  for (const entry of modelArchive ?? []) {
    if (entry?.month) archiveMap.set(entry.month, entry);
  }
  const needsRegionDetail = hasAnyRegionMention(message);
  const needsWeeklyBreakdown = /\b(?:pdf|cetak|unduh|ekspor|export|laporan|minggu|mingguan|pekan|tertinggi|puncak|rincian)\b/i.test(message);

  return Promise.all(requested.map(async (ym) => {
    const cached = archiveMap.get(ym);
    // Bulan lampau yang sudah tersimpan di otak model (daisuki.pkl / Cloudflare KV) langsung dipakai tanpa scan ulang,
    // kecuali jika pertanyaan meminta agregat wilayah spesifik atau rincian Minggu 1-4 / PDF yang belum ada di cache lama.
    if (
      cached &&
      ym < currentYm &&
      (!needsRegionDetail || (cached.regions?.length ?? 0) > 0) &&
      (!needsWeeklyBreakdown || (cached.weekly_breakdown?.length ?? 0) > 0)
    ) {
      const cachedRegions = cached.regions ?? [];
      const matched = needsRegionDetail && cachedRegions.length > 0
        ? extractMentionedRegions(message, cachedRegions.map((r) => r.region))
            .map((name) => cachedRegions.find((r) => r.region === name))
            .filter((entry): entry is MonthlyRegionEntry => Boolean(entry))
        : [];
      return {
        ...cached,
        ...(matched.length > 0 ? { matched_regions: matched } : {}),
        source: "daisuki.pkl/cloudflare-kv",
      };
    }
    // Bulan berjalan atau bulan/wilayah yang belum ada di arsip model diambil langsung dari PostgreSQL.
    return loadMonthlySummaryFromDb(ym, message);
  }));
}

export interface HistoricalDateRange {
  startDate: string;
  endDate: string;
  totalDays: number;
}

export interface DateRangeRegionSummary {
  region: string;
  partner_count: number;
  sold_units: number;
  omzet_rp: number;
  top_partners: Array<{
    partner_name: string;
    city: string;
    sold_units: number;
    omzet_rp: number;
  }>;
}

export interface HistoricalDateRangeSummary {
  source: "live_postgres_date_range";
  start_date: string;
  end_date: string;
  total_days: number;
  combined_total_units_sold: number;
  combined_total_omzet_rp: number;
  manual_log_count: number;
  restock_units: number;
  active_partners_count: number;
  products: Array<{ product_name: string; sold_units: number; omzet_rp: number }>;
  top_partners: Array<{
    partner_name: string;
    city: string;
    region: string;
    sold_units: number;
    omzet_rp: number;
    logs_count: number;
  }>;
  regions: DateRangeRegionSummary[];
  matched_regions?: DateRangeRegionSummary[];
  matched_regions_combined?: {
    regions: string[];
    combined_partner_count: number;
    combined_units: number;
    combined_omzet_rp: number;
    highest_revenue_region: string | null;
    revenue_gap_rp: number | null;
  };
}

function buildValidYmd(year: number, month1To12: number, day: number): string | null {
  if (month1To12 < 1 || month1To12 > 12 || day < 1 || day > 31) return null;
  const dt = new Date(Date.UTC(year, month1To12 - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month1To12 - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return `${year}-${String(month1To12).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function requestedHistoricalDateRange(
  message: string,
  now = new Date(),
): HistoricalDateRange | null {
  const lower = message.toLowerCase();
  const wibYear = Number(
    new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Jakarta", year: "numeric" }).format(now),
  );
  const sep = "(?:sampai(?:\\s+dengan)?|s\\/d|sd|hingga|ke|-)";

  let startDate: string | null = null;
  let endDate: string | null = null;

  // 1. ISO date range: 2026-11-01 sampai 2026-12-02
  const isoMatch = lower.match(new RegExp(`\\b(\\d{4}-\\d{2}-\\d{2})\\s*${sep}\\s*(\\d{4}-\\d{2}-\\d{2})\\b`, "i"));
  if (isoMatch) {
    startDate = isoMatch[1] ?? null;
    endDate = isoMatch[2] ?? null;
  }

  // 2. Same-month range: "10 sampai 25 november 2026" or "tanggal 10 - 25 nov"
  if (!startDate || !endDate) {
    const sameMonthMatch = lower.match(
      new RegExp(`\\b(\\d{1,2})\\s*${sep}\\s*(\\d{1,2})\\s+([a-z]{3,12})(?:\\s+(20\\d{2}))?\\b`, "i"),
    );
    if (sameMonthMatch) {
      const mIdx = matchMonthIndex(sameMonthMatch[3] ?? "");
      if (mIdx >= 0) {
        const yr = Number(sameMonthMatch[4] ?? wibYear);
        startDate = buildValidYmd(yr, mIdx + 1, Number(sameMonthMatch[1]));
        endDate = buildValidYmd(yr, mIdx + 1, Number(sameMonthMatch[2]));
      }
    }
  }

  // 3. Cross-month range: "1 nov sampai 2 desember" / "1 novemvber s/d 2 desebr 2026"
  if (!startDate || !endDate) {
    const crossMonthMatch = lower.match(
      new RegExp(
        `\\b(\\d{1,2})\\s+([a-z]{3,12})(?:\\s+(20\\d{2}))?\\s*${sep}\\s*(?:tanggal\\s+|tgl\\s+)?(\\d{1,2})\\s+([a-z]{3,12})(?:\\s+(20\\d{2}))?\\b`,
        "i",
      ),
    );
    if (crossMonthMatch) {
      const m1 = matchMonthIndex(crossMonthMatch[2] ?? "");
      const m2 = matchMonthIndex(crossMonthMatch[5] ?? "");
      if (m1 >= 0 && m2 >= 0) {
        const y2 = Number(crossMonthMatch[6] ?? crossMonthMatch[3] ?? wibYear);
        const y1 = crossMonthMatch[3]
          ? Number(crossMonthMatch[3])
          : m1 > m2
            ? y2 - 1
            : y2;
        startDate = buildValidYmd(y1, m1 + 1, Number(crossMonthMatch[1]));
        endDate = buildValidYmd(y2, m2 + 1, Number(crossMonthMatch[4]));
      }
    }
  }

  if (!startDate || !endDate) return null;
  const startMs = Date.parse(`${startDate}T00:00:00Z`);
  const endMs = Date.parse(`${endDate}T00:00:00Z`);
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs < startMs) return null;
  const totalDays = Math.floor((endMs - startMs) / 86_400_000) + 1;
  if (totalDays < 2 || totalDays > 366) return null;
  return { startDate, endDate, totalDays };
}

export async function loadDateRangeConsumption(
  message: string,
  now = new Date(),
): Promise<HistoricalDateRangeSummary | null> {
  const range = requestedHistoricalDateRange(message, now);
  if (!range) return null;

  const endNextDate = new Date(Date.parse(`${range.endDate}T00:00:00Z`) + 86_400_000)
    .toISOString()
    .slice(0, 10);
  const startIso = `${range.startDate}T00:00:00+07:00`;
  const endExclusiveIso = `${endNextDate}T00:00:00+07:00`;

  const rows = await sql<Array<{
    partner_id: string;
    partner_name: string;
    city: string | null;
    province: string | null;
    product_name: string;
    sku: string;
    sold_units: number;
    omzet_rp: string;
    manual_logs: number;
    restock_units: number;
  }>>`
    SELECT
      p.id::text AS partner_id,
      p.name AS partner_name,
      p.regency_name AS city,
      p.province_name AS province,
      pr.name AS product_name,
      pr.sku AS sku,
      COALESCE(SUM(CASE WHEN sl.source = 'manual_update' AND sl.qty_before > sl.qty_after THEN sl.qty_before - sl.qty_after ELSE 0 END), 0)::int AS sold_units,
      COALESCE(SUM(CASE WHEN sl.source = 'manual_update' AND sl.qty_before > sl.qty_after
        THEN (sl.qty_before - sl.qty_after) * CASE WHEN pr.sku = 'DSK-SB-001' THEN ${RETAIL_PRICE_SEBLAK}::bigint ELSE ${RETAIL_PRICE_OTHER}::bigint END
        ELSE 0 END), 0)::text AS omzet_rp,
      COUNT(*) FILTER (WHERE sl.source = 'manual_update' AND sl.qty_before > sl.qty_after)::int AS manual_logs,
      COALESCE(SUM(CASE WHEN sl.source = 'order_received' AND sl.qty_after > sl.qty_before THEN sl.qty_after - sl.qty_before ELSE 0 END), 0)::int AS restock_units
    FROM stock_logs sl
    JOIN partners p ON p.id = sl.partner_id
    JOIN products pr ON pr.id = sl.product_id
    WHERE sl.created_at >= ${startIso}::timestamptz
      AND sl.created_at < ${endExclusiveIso}::timestamptz
      AND pr.sku IN ('DSK-SB-001', 'DSK-BR-002', 'DSK-MK-003', 'DSK-KP-004')
    GROUP BY p.id, p.name, p.regency_name, p.province_name, pr.name, pr.sku
  `;

  let combinedUnits = 0;
  let combinedOmzet = 0;
  let manualLogCount = 0;
  let restockUnits = 0;

  const productMap = new Map<string, { product_name: string; sold_units: number; omzet_rp: number }>();
  const partnerMap = new Map<
    string,
    { partner_name: string; city: string; region: string; sold_units: number; omzet_rp: number; logs_count: number }
  >();
  const regionMap = new Map<
    string,
    {
      region: string;
      sold_units: number;
      omzet_rp: number;
      partners: Map<string, { partner_name: string; city: string; sold_units: number; omzet_rp: number }>;
    }
  >();

  for (const row of rows) {
    const sold = Number(row.sold_units ?? 0);
    const omzet = Number(row.omzet_rp ?? 0);
    const logs = Number(row.manual_logs ?? 0);
    const restock = Number(row.restock_units ?? 0);
    combinedUnits += sold;
    combinedOmzet += omzet;
    manualLogCount += logs;
    restockUnits += restock;

    const prod = productMap.get(row.product_name) ?? {
      product_name: row.product_name,
      sold_units: 0,
      omzet_rp: 0,
    };
    prod.sold_units += sold;
    prod.omzet_rp += omzet;
    productMap.set(row.product_name, prod);

    const region = normalizeRegionGroup(row.city, row.province, row.partner_name);
    const cityLabel = row.city && row.city !== "-" ? row.city : region;

    const part = partnerMap.get(row.partner_id) ?? {
      partner_name: row.partner_name,
      city: cityLabel,
      region,
      sold_units: 0,
      omzet_rp: 0,
      logs_count: 0,
    };
    part.sold_units += sold;
    part.omzet_rp += omzet;
    part.logs_count += logs;
    partnerMap.set(row.partner_id, part);

    const reg = regionMap.get(region) ?? {
      region,
      sold_units: 0,
      omzet_rp: 0,
      partners: new Map(),
    };
    reg.sold_units += sold;
    reg.omzet_rp += omzet;
    const regPart = reg.partners.get(row.partner_id) ?? {
      partner_name: row.partner_name,
      city: cityLabel,
      sold_units: 0,
      omzet_rp: 0,
    };
    regPart.sold_units += sold;
    regPart.omzet_rp += omzet;
    reg.partners.set(row.partner_id, regPart);
    regionMap.set(region, reg);
  }

  const products = Array.from(productMap.values()).sort((a, b) => b.omzet_rp - a.omzet_rp);
  const allPartners = Array.from(partnerMap.values())
    .filter((p) => p.sold_units > 0 || p.logs_count > 0)
    .sort((a, b) => b.omzet_rp - a.omzet_rp || b.sold_units - a.sold_units);

  const allRegions: DateRangeRegionSummary[] = Array.from(regionMap.values())
    .map((reg) => ({
      region: reg.region,
      partner_count: reg.partners.size,
      sold_units: reg.sold_units,
      omzet_rp: reg.omzet_rp,
      top_partners: Array.from(reg.partners.values())
        .sort((a, b) => b.omzet_rp - a.omzet_rp || b.sold_units - a.sold_units)
        .slice(0, 5),
    }))
    .sort((a, b) => b.omzet_rp - a.omzet_rp || b.sold_units - a.sold_units);

  const mentionedRegions = extractMentionedRegions(
    message,
    allRegions.map((r) => r.region),
  );
  const matchedRegions = mentionedRegions
    .map((name) => allRegions.find((r) => r.region === name))
    .filter((item): item is DateRangeRegionSummary => Boolean(item));

  let matchedRegionsCombined: HistoricalDateRangeSummary["matched_regions_combined"];
  if (matchedRegions.length > 0) {
    const byRev = [...matchedRegions].sort((a, b) => b.omzet_rp - a.omzet_rp);
    matchedRegionsCombined = {
      regions: matchedRegions.map((r) => r.region),
      combined_partner_count: matchedRegions.reduce((s, r) => s + r.partner_count, 0),
      combined_units: matchedRegions.reduce((s, r) => s + r.sold_units, 0),
      combined_omzet_rp: matchedRegions.reduce((s, r) => s + r.omzet_rp, 0),
      highest_revenue_region: byRev[0]?.region ?? null,
      revenue_gap_rp:
        matchedRegions.length >= 2 && byRev[0] && byRev[byRev.length - 1]
          ? byRev[0].omzet_rp - byRev[byRev.length - 1]!.omzet_rp
          : null,
    };
  }

  return {
    source: "live_postgres_date_range",
    start_date: range.startDate,
    end_date: range.endDate,
    total_days: range.totalDays,
    combined_total_units_sold: combinedUnits,
    combined_total_omzet_rp: combinedOmzet,
    manual_log_count: manualLogCount,
    restock_units: restockUnits,
    active_partners_count: allPartners.length,
    products,
    top_partners: allPartners.slice(0, 10),
    regions: allRegions.slice(0, 12).map((r) => ({ ...r, top_partners: r.top_partners.slice(0, 3) })),
    ...(matchedRegions.length > 0
      ? { matched_regions: matchedRegions, matched_regions_combined: matchedRegionsCombined }
      : {}),
  };
}
