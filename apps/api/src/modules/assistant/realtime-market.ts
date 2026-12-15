/**
 * Realtime Market & Food Commodity Lookup Tool (Cloudflare Workers & Bun compatible).
 *
 * Mendukung 2 jalur sumber data eksternal secara paralel:
 * 1. Food Commodity Price API (Panel Harga Pangan Bapanas / Agregator REST API)
 *    via FOOD_PRICE_API_URL (+ opsional FOOD_PRICE_API_KEY).
 * 2. Web Search API (Tavily API via TAVILY_API_KEY atau Serper.dev Google Search via SERPER_API_KEY).
 *
 * Menggunakan pure fetch() + AbortController timeout + cache singkat in-memory (5 menit)
 * agar aman di Cloudflare Workers maupun Bun lokal.
 */

export interface RealtimeMarketSnippet {
  source_type: "food_commodity_api" | "tavily" | "serper";
  title: string;
  snippet: string;
  url?: string;
  published_date?: string;
  price_rp?: number;
  unit?: string;
  region?: string;
}

export interface RealtimeMarketResult {
  query: string;
  fetched_at_wib: string;
  configured_providers: string[];
  used_providers: string[];
  cached: boolean;
  latency_ms: number;
  items: RealtimeMarketSnippet[];
}

const DEFAULT_TIMEOUT_MS = 3_500;
const CACHE_TTL_MS = 5 * 60 * 1_000;
const MAX_CACHE_ENTRIES = 60;

interface CacheEntry {
  expiresAt: number;
  result: RealtimeMarketResult;
}

const marketCache = new Map<string, CacheEntry>();

const FOOD_COMMODITY_EXTRACTORS: Array<{ pattern: RegExp; canonical: string }> = [
  { pattern: /\bcab[ae]i?\s*rawit(?:\s*merah|\s*hijau)?s?\b/i, canonical: "cabai rawit" },
  { pattern: /\bcab[ae]i?\s*merah(?:\s*keriting|\s*besar)?s?\b/i, canonical: "cabai merah" },
  { pattern: /\bcab[ae]i?s?\b/i, canonical: "cabai rawit" },
  { pattern: /\bberas(?:\s*premium|\s*medium)?\b/i, canonical: "beras" },
  { pattern: /\bminyak\s*goreng\b/i, canonical: "minyak goreng" },
  { pattern: /\bbawang\s*merah\b/i, canonical: "bawang merah" },
  { pattern: /\bbawang\s*putih\b/i, canonical: "bawang putih" },
  { pattern: /\bgula(?:\s*pasir|\s*konsumsi)?\b/i, canonical: "gula konsumsi" },
  { pattern: /\btelur(?:\s*ayam)?\b/i, canonical: "telur ayam ras" },
  { pattern: /\bdaging\s*ayam\b/i, canonical: "daging ayam ras" },
  { pattern: /\bdaging\s*sapi\b/i, canonical: "daging sapi murni" },
  { pattern: /\btepung(?:\s*terigu)?\b/i, canonical: "tepung terigu" },
  { pattern: /\bkedelai\b/i, canonical: "kedelai" },
];

export function extractFoodCommodityName(query: string): string | null {
  for (const item of FOOD_COMMODITY_EXTRACTORS) {
    if (item.pattern.test(query)) return item.canonical;
  }
  return null;
}

function formatWibNow(): string {
  const now = new Date(Date.now() + 7 * 60 * 60 * 1000);
  const yyyy = now.getUTCFullYear();
  const mm = String(now.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(now.getUTCDate()).padStart(2, "0");
  const hh = String(now.getUTCHours()).padStart(2, "0");
  const mi = String(now.getUTCMinutes()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd} ${hh}:${mi} WIB`;
}

function getTimeoutMs(): number {
  const parsed = Number(process.env.REALTIME_MARKET_TIMEOUT_MS);
  return Number.isFinite(parsed) && parsed >= 500 ? parsed : DEFAULT_TIMEOUT_MS;
}

export function getConfiguredRealtimeProviders(): string[] {
  const providers: string[] = [];
  if ((process.env.FOOD_PRICE_API_URL ?? "").trim()) providers.push("food_commodity_api");
  if ((process.env.TAVILY_API_KEY ?? "").trim()) providers.push("tavily");
  if ((process.env.SERPER_API_KEY ?? "").trim()) providers.push("serper");
  return providers;
}

export function clearRealtimeMarketCache(): void {
  marketCache.clear();
}

async function fetchJsonWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  fetchImpl: typeof fetch = fetch,
): Promise<unknown | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, { ...init, signal: controller.signal });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Jalur 1: API Harga Pangan / Komoditas Indonesia (Bapanas / Agregator REST API).
 * Mengambil SELURUH kategori komoditas pangan (tidak dikunci ke 1 kategori saja),
 * lalu melakukan deduplikasi per komoditas dengan mengambil tanggal terbaru.
 */
async function fetchFoodCommodityApi(
  query: string,
  provinceHint: string | undefined,
  timeoutMs: number,
  fetchImpl: typeof fetch,
): Promise<RealtimeMarketSnippet[]> {
  const baseUrl = (process.env.FOOD_PRICE_API_URL ?? "").trim();
  if (!baseUrl) return [];

  const commodity = extractFoodCommodityName(query);
  const url = new URL(baseUrl);
  if (!url.searchParams.has("tingkat")) {
    url.searchParams.set("tingkat", "konsumen");
  }
  if (!url.searchParams.has("limit")) {
    url.searchParams.set("limit", "100");
  }
  if (provinceHint && !url.searchParams.has("provinsi")) {
    url.searchParams.set("provinsi", provinceHint);
  }

  const apiKey = (process.env.FOOD_PRICE_API_KEY ?? "").trim();
  const headers: Record<string, string> = { Accept: "application/json" };
  if (apiKey) {
    headers["x-api-key"] = apiKey;
    headers.Authorization = `Bearer ${apiKey}`;
  }

  const raw = await fetchJsonWithTimeout(url.toString(), { method: "GET", headers }, timeoutMs, fetchImpl);
  if (!raw || typeof raw !== "object") return [];

  const list = Array.isArray(raw)
    ? raw
    : Array.isArray((raw as { data?: unknown }).data)
      ? ((raw as { data: unknown[] }).data)
      : Array.isArray((raw as { results?: unknown }).results)
        ? ((raw as { results: unknown[] }).results)
        : [];

  // Deduplikasi per komoditas + wilayah, simpan data tanggal terbaru untuk setiap komoditas
  const latestByKey = new Map<string, { dateKey: string; item: RealtimeMarketSnippet }>();
  for (const entry of list) {
    if (!entry || typeof entry !== "object") continue;
    const row = entry as Record<string, unknown>;
    const name = String(row.komoditas ?? row.name ?? row.nama_komoditas ?? "").trim();
    if (!name) continue;

    const rawPrice = Number(row.harga ?? row.price ?? row.today ?? row.rata_rata ?? row.nilai);
    if (!Number.isFinite(rawPrice) || rawPrice <= 0) continue;

    const unit = String(row.satuan ?? row.unit ?? "kg").trim();
    const region = String(row.provinsi ?? row.wilayah ?? row.region ?? provinceHint ?? "Nasional").trim();
    const date = String(row.tanggal ?? row.date ?? row.updated_at ?? "").trim() || undefined;
    const dateKey = date ?? "";
    const dedupKey = `${name.toLowerCase()}|${region.toLowerCase()}`;

    const existing = latestByKey.get(dedupKey);
    if (existing && existing.dateKey >= dateKey) continue;

    latestByKey.set(dedupKey, {
      dateKey,
      item: {
        source_type: "food_commodity_api",
        title: `Panel Harga Pangan — ${name} (${region})`,
        snippet: `Harga rata-rata ${name} di ${region}: Rp ${Math.round(rawPrice).toLocaleString("id-ID")}/${unit}${date ? ` (data ${date})` : ""}.`,
        price_rp: Math.round(rawPrice),
        unit,
        region,
        published_date: date,
      },
    });
  }

  const items = Array.from(latestByKey.values()).map((entry) => entry.item);
  // Jika user menyebut komoditas tertentu, taruh yang paling cocok di urutan teratas
  // TANPA membuang komoditas lainnya agar semua kategori tetap masuk.
  if (commodity) {
    const keyword = commodity.split(" ")[0].toLowerCase();
    items.sort((a, b) => {
      const aMatch = a.title.toLowerCase().includes(keyword) ? 0 : 1;
      const bMatch = b.title.toLowerCase().includes(keyword) ? 0 : 1;
      return aMatch - bMatch || a.title.localeCompare(b.title);
    });
  } else {
    items.sort((a, b) => a.title.localeCompare(b.title));
  }

  return items.slice(0, 35);
}

/** Jalur 2A: Tavily Web Search API */
async function fetchTavilySearch(
  searchQuery: string,
  timeoutMs: number,
  fetchImpl: typeof fetch,
): Promise<RealtimeMarketSnippet[]> {
  const apiKey = (process.env.TAVILY_API_KEY ?? "").trim();
  if (!apiKey) return [];

  const raw = await fetchJsonWithTimeout(
    "https://api.tavily.com/search",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: apiKey,
        query: searchQuery,
        search_depth: "basic",
        include_answer: true,
        max_results: 4,
      }),
    },
    timeoutMs,
    fetchImpl,
  );
  if (!raw || typeof raw !== "object") return [];

  const payload = raw as {
    answer?: string;
    results?: Array<{ title?: string; url?: string; content?: string; published_date?: string }>;
  };
  const items: RealtimeMarketSnippet[] = [];

  if (typeof payload.answer === "string" && payload.answer.trim()) {
    items.push({
      source_type: "tavily",
      title: "Ringkasan Web Search (Tavily)",
      snippet: payload.answer.trim().slice(0, 600),
    });
  }

  for (const res of payload.results ?? []) {
    const content = String(res.content ?? "").trim();
    if (!content) continue;
    items.push({
      source_type: "tavily",
      title: String(res.title ?? "Hasil Pencarian").trim(),
      snippet: content.slice(0, 420),
      url: typeof res.url === "string" ? res.url : undefined,
      published_date: typeof res.published_date === "string" ? res.published_date : undefined,
    });
    if (items.length >= 5) break;
  }

  return items;
}

/** Jalur 2B: Serper.dev Google Search API */
async function fetchSerperSearch(
  searchQuery: string,
  timeoutMs: number,
  fetchImpl: typeof fetch,
): Promise<RealtimeMarketSnippet[]> {
  const apiKey = (process.env.SERPER_API_KEY ?? "").trim();
  if (!apiKey) return [];

  const raw = await fetchJsonWithTimeout(
    "https://google.serper.dev/search",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-API-KEY": apiKey,
      },
      body: JSON.stringify({
        q: searchQuery,
        gl: "id",
        hl: "id",
        num: 4,
      }),
    },
    timeoutMs,
    fetchImpl,
  );
  if (!raw || typeof raw !== "object") return [];

  const payload = raw as {
    answerBox?: { title?: string; answer?: string; snippet?: string; link?: string };
    organic?: Array<{ title?: string; link?: string; snippet?: string; date?: string }>;
  };
  const items: RealtimeMarketSnippet[] = [];

  if (payload.answerBox && (payload.answerBox.answer || payload.answerBox.snippet)) {
    items.push({
      source_type: "serper",
      title: String(payload.answerBox.title ?? "Ringkasan Google Search").trim(),
      snippet: String(payload.answerBox.answer ?? payload.answerBox.snippet ?? "").trim().slice(0, 500),
      url: payload.answerBox.link,
    });
  }

  for (const res of payload.organic ?? []) {
    const snippet = String(res.snippet ?? "").trim();
    if (!snippet) continue;
    items.push({
      source_type: "serper",
      title: String(res.title ?? "Hasil Google").trim(),
      snippet: snippet.slice(0, 420),
      url: typeof res.link === "string" ? res.link : undefined,
      published_date: typeof res.date === "string" ? res.date : undefined,
    });
    if (items.length >= 5) break;
  }

  return items;
}

export async function lookupRealtimeMarketData(input: {
  query: string;
  isFoodCommodity?: boolean;
  provinceHint?: string;
  fetchImpl?: typeof fetch;
}): Promise<RealtimeMarketResult> {
  const startedAt = Date.now();
  const cleanQuery = input.query.trim();
  const configured = getConfiguredRealtimeProviders();
  const cacheKey = `${cleanQuery.toLowerCase()}|${(input.provinceHint ?? "").toLowerCase()}|${input.isFoodCommodity ? "food" : "web"}`;

  const cachedEntry = marketCache.get(cacheKey);
  if (cachedEntry && cachedEntry.expiresAt > Date.now()) {
    return { ...cachedEntry.result, cached: true, latency_ms: 0 };
  }

  if (!cleanQuery || configured.length === 0) {
    return {
      query: cleanQuery,
      fetched_at_wib: formatWibNow(),
      configured_providers: configured,
      used_providers: [],
      cached: false,
      latency_ms: Math.max(0, Date.now() - startedAt),
      items: [],
    };
  }

  const timeoutMs = getTimeoutMs();
  const fetchImpl = input.fetchImpl ?? fetch;
  const commodity = extractFoodCommodityName(cleanQuery);
  const webQuery =
    input.isFoodCommodity || commodity
      ? `${cleanQuery} harga pangan hari ini Bapanas PIHPS Indonesia${input.provinceHint ? ` ${input.provinceHint}` : ""}`
      : cleanQuery;

  const tasks: Array<Promise<{ provider: string; items: RealtimeMarketSnippet[] }>> = [];

  if ((input.isFoodCommodity || commodity) && configured.includes("food_commodity_api")) {
    tasks.push(
      fetchFoodCommodityApi(cleanQuery, input.provinceHint, timeoutMs, fetchImpl).then((items) => ({
        provider: "food_commodity_api",
        items,
      })),
    );
  }
  if (configured.includes("tavily")) {
    tasks.push(
      fetchTavilySearch(webQuery, timeoutMs, fetchImpl).then(async (items) => {
        if (items.length > 0 || !configured.includes("serper")) {
          return { provider: "tavily", items };
        }
        const fallbackItems = await fetchSerperSearch(webQuery, timeoutMs, fetchImpl);
        return { provider: "serper", items: fallbackItems };
      }),
    );
  } else if (configured.includes("serper")) {
    tasks.push(
      fetchSerperSearch(webQuery, timeoutMs, fetchImpl).then((items) => ({
        provider: "serper",
        items,
      })),
    );
  }

  const settled = await Promise.allSettled(tasks);
  const items: RealtimeMarketSnippet[] = [];
  const usedProviders: string[] = [];

  for (const entry of settled) {
    if (entry.status === "fulfilled" && entry.value.items.length > 0) {
      usedProviders.push(entry.value.provider);
      items.push(...entry.value.items);
    }
  }

  const result: RealtimeMarketResult = {
    query: cleanQuery,
    fetched_at_wib: formatWibNow(),
    configured_providers: configured,
    used_providers: usedProviders,
    cached: false,
    latency_ms: Math.max(0, Date.now() - startedAt),
    items: items.slice(0, 40),
  };

  if (result.items.length > 0) {
    if (marketCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = marketCache.keys().next().value;
      if (oldestKey) marketCache.delete(oldestKey);
    }
    marketCache.set(cacheKey, {
      expiresAt: Date.now() + CACHE_TTL_MS,
      result,
    });
  }

  return result;
}

function humanSourceLabel(sourceType: RealtimeMarketSnippet["source_type"]): string {
  if (sourceType === "food_commodity_api") return "Panel Harga Pangan";
  return "Referensi Web";
}

export function formatRealtimeMarketPromptBlock(result: RealtimeMarketResult | null | undefined): string {
  if (!result || result.items.length === 0) return "";
  const compactItems = result.items.map((item) => ({
    sumber: humanSourceLabel(item.source_type),
    title: item.title,
    snippet: item.snippet,
    ...(item.price_rp ? { price_rp: item.price_rp, unit: item.unit, region: item.region } : {}),
    ...(item.published_date ? { date: item.published_date } : {}),
  }));
  return `\n\n<data_pasar_realtime>
DATA_PASAR_REALTIME (diambil ${result.fetched_at_wib}):
${JSON.stringify(compactItems)}
ATURAN PENYAJIAN DATA PASAR REALTIME:
- Gunakan angka & informasi dari DATA_PASAR_REALTIME di atas secara akurat, dan JANGAN mencampurkannya dengan harga resmi produk Daisuki.
- JANGAN menggabungkan semua angka harga ke dalam 1 paragraf padat. Sajikan secara terpisah dan rapi:
  1. Kalimat pembuka singkat berisi kesimpulan/rentang harga utama yang ditebalkan (contoh: **Rp 56.924/kg – Rp 106.250/kg**).
  2. Jika ada 2 atau lebih data harga/tanggal/wilayah, sajikan dalam **Tabel Markdown** (kolom seperti Komoditas/Keterangan, Harga, Tanggal/Wilayah, Sumber) atau **daftar poin (-)** yang rapi.
  3. Pisahkan catatan fluktuasi & waktu pengambilan data (${result.fetched_at_wib}) di baris paling bawah.
- Sebutkan nama sumber yang ramah pembaca (mis. "Panel Harga Pangan" atau nama media/situs dari judul sumber); JANGAN pernah menulis nama internal seperti food_commodity_api, tavily, atau serper.
</data_pasar_realtime>`;
}

export function summarizeRealtimeMarket(result: RealtimeMarketResult | null | undefined) {
  if (!result) return null;
  return {
    configured_providers: result.configured_providers,
    used_providers: result.used_providers,
    item_count: result.items.length,
    cached: result.cached,
    latency_ms: result.latency_ms,
  };
}
