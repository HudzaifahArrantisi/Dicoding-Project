import { isCrossTenant, isInjection, isSystemProbe } from "./word-loader";
import { isRoleEscalationAttempt } from "./security";
import { isAssistantIdentityQuestion } from "./identity";
import { extractPoNumbers, shouldRetrieveDormantPartners, shouldRetrievePartnerRecallFacts } from "./on-demand-tools";

// ---------------------------------------------------------------------------
// 1. Jev AI TypeSafe Decision Primitives (State + Typed Questions)
// ---------------------------------------------------------------------------

export interface JevChoiceQuestion<TOption extends string = string> {
  type: "choice";
  options: readonly TOption[];
  description?: string;
}

export interface JevScoreQuestion {
  type: "score";
  scale: number;
  description?: string;
}

export interface JevNoulQuestion {
  type: "noul";
  description?: string;
}

export type JevQuestion =
  | JevChoiceQuestion<string>
  | JevScoreQuestion
  | JevNoulQuestion;

export type JevQuestionMap = Record<string, JevQuestion>;

export interface JevChoiceAnswer<TOption extends string = string> {
  type: "choice";
  value: TOption;
  confidence: number;
  probabilities: Record<TOption, number>;
}

export interface JevScoreAnswer {
  type: "score";
  value: number;
  confidence: number;
}

export interface JevNoulAnswer {
  type: "noul";
  value: boolean;
  confidence: number;
  probability_true: number;
}

export type JevAnswerFor<Q extends JevQuestion> =
  Q extends JevChoiceQuestion<infer O>
    ? JevChoiceAnswer<O>
    : Q extends JevScoreQuestion
      ? JevScoreAnswer
      : Q extends JevNoulQuestion
        ? JevNoulAnswer
        : never;

export type JevAnswersMap<TQuestions extends JevQuestionMap> = {
  [K in keyof TQuestions]: JevAnswerFor<TQuestions[K]>;
};

export interface JevDecisionRequest<TQuestions extends JevQuestionMap> {
  state: Record<string, unknown> | string;
  questions: TQuestions;
  timeoutMs?: number;
}

export interface JevDecisionResult<TQuestions extends JevQuestionMap> {
  engine: "jev_api" | "jev_local";
  latency_ms: number;
  answers: JevAnswersMap<TQuestions>;
}

// ---------------------------------------------------------------------------
// 2. Calibrated Confidence Thresholds (Code-Driven Branching)
// ---------------------------------------------------------------------------

export const JEV_CONFIDENCE_THRESHOLDS = {
  /** Ambang batas tinggi untuk langsung memblokir pesan tidak aman / lintas-tenant */
  BLOCK_SECURITY: 0.85,
  /** Ambang batas untuk membantu routing intent jika model lokal belum yakin */
  ASSIST_INTENT: 0.8,
  /** Ambang batas untuk memicu on-demand tool lookup (PO / penarikan stok) */
  TRIGGER_TOOL: 0.78,
  /** Ambang batas untuk menolak draft jawaban LLM yang terindikasi bocor */
  REJECT_UNSAFE_REPLY: 0.85,
} as const;

export const JEV_ASSISTANT_INTENTS = [
  "stock_report",
  "restock",
  "delivery",
  "revenue",
  "recall",
  "sop_knowledge",
  "identity",
  "greeting",
  "out_of_scope",
] as const;

export type JevAssistantIntent = (typeof JEV_ASSISTANT_INTENTS)[number];

// ---------------------------------------------------------------------------
// 3. Remote Jev AI API Client (Optional — aktif otomatis jika env diset)
// ---------------------------------------------------------------------------

function jevApiUrl(): string {
  return (process.env.JEV_API_URL ?? "").trim().replace(/\/+$/, "");
}

function jevApiKey(): string {
  return (process.env.JEV_API_KEY ?? "").trim();
}

export function isRemoteJevConfigured(): boolean {
  return Boolean(jevApiUrl() && jevApiKey());
}

const DEFAULT_JEV_TIMEOUT_MS = Number(process.env.JEV_API_TIMEOUT_MS) || 1_200;

function clampProbability(value: number): number {
  if (!Number.isFinite(value)) return 0.5;
  return Math.round(Math.min(0.99, Math.max(0.01, value)) * 1000) / 1000;
}

function parseRemoteAnswer(question: JevQuestion, raw: unknown): JevAnswerFor<JevQuestion> | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  const confidence = clampProbability(Number(record.confidence ?? 0.5));

  if (question.type === "choice") {
    const value = typeof record.value === "string" ? record.value : "";
    if (!question.options.includes(value)) return null;
    const rawProbs = (record.probabilities && typeof record.probabilities === "object"
      ? record.probabilities
      : {}) as Record<string, unknown>;
    const probabilities: Record<string, number> = {};
    for (const option of question.options) {
      const p = Number(rawProbs[option]);
      probabilities[option] = Number.isFinite(p)
        ? clampProbability(p)
        : option === value
          ? confidence
          : clampProbability((1 - confidence) / Math.max(1, question.options.length - 1));
    }
    return { type: "choice", value, confidence, probabilities };
  }

  if (question.type === "score") {
    const num = Math.round(Number(record.value));
    if (!Number.isFinite(num)) return null;
    const bounded = Math.min(Math.max(1, num), Math.max(2, question.scale));
    return { type: "score", value: bounded, confidence };
  }

  if (question.type === "noul") {
    if (typeof record.value !== "boolean") return null;
    const probTrue = Number.isFinite(Number(record.probability_true))
      ? clampProbability(Number(record.probability_true))
      : record.value
        ? confidence
        : clampProbability(1 - confidence);
    return { type: "noul", value: record.value, confidence, probability_true: probTrue };
  }

  return null;
}

async function callRemoteJevApi<TQuestions extends JevQuestionMap>(
  request: JevDecisionRequest<TQuestions>,
): Promise<JevAnswersMap<TQuestions> | null> {
  const url = jevApiUrl();
  const apiKey = jevApiKey();
  if (!url || !apiKey) return null;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), request.timeoutMs ?? DEFAULT_JEV_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        state: request.state,
        questions: request.questions,
      }),
      signal: controller.signal,
    });
    if (!response.ok) return null;

    const payload = (await response.json()) as {
      answers?: Record<string, unknown>;
      results?: Record<string, unknown>;
    };
    const rawAnswers = payload.answers ?? payload.results;
    if (!rawAnswers || typeof rawAnswers !== "object") return null;

    const parsed: Record<string, JevAnswerFor<JevQuestion>> = {};
    for (const [key, question] of Object.entries(request.questions)) {
      const answer = parseRemoteAnswer(question, rawAnswers[key]);
      if (!answer) return null;
      parsed[key] = answer;
    }
    return parsed as JevAnswersMap<TQuestions>;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

// ---------------------------------------------------------------------------
// 4. Shared State Encoding + Local Parallel Sampler (Zero-Decode-Loop)
// ---------------------------------------------------------------------------

interface EncodedDbStock {
  product_name: string;
  current_qty: number;
  central_stock?: number;
}

export interface StockDiscrepancy {
  product_name: string;
  claimed_qty: number;
  db_qty: number;
  central_stock: number;
}

const PRODUCT_ALIAS_MATCHERS: Array<{ keyword: RegExp; canonicalMatch: RegExp }> = [
  { keyword: /\bbasreng\b/i, canonicalMatch: /basreng/i },
  { keyword: /\bseblak\b/i, canonicalMatch: /seblak/i },
  { keyword: /\bmakaroni\b/i, canonicalMatch: /makaroni/i },
  { keyword: /\bkeripik(?:\s+pisang)?\b/i, canonicalMatch: /keripik/i },
];

/**
 * Cek apakah pesan pengguna mengklaim angka stok produk (mis. "basreng saya habis 0 pcs")
 * yang berbeda dari data stok riil di database (mis. 50 pcs).
 */
export function detectUserStockDiscrepancy(
  message: string,
  dbStocks: readonly EncodedDbStock[],
): StockDiscrepancy[] {
  if (!message.trim() || !dbStocks.length) return [];
  const discrepancies: StockDiscrepancy[] = [];

  for (const matcher of PRODUCT_ALIAS_MATCHERS) {
    if (!matcher.keyword.test(message)) continue;
    const stock = dbStocks.find((item) => matcher.canonicalMatch.test(item.product_name));
    if (!stock) continue;

    // Cari pola klaim stok: "basreng ... 0 pcs", "stok basreng habis/kosong", "basreng tinggal 5"
    const qtyAfterProduct = message.match(
      new RegExp(`${matcher.keyword.source}[^\\d.?!,;]{0,40}\\b(\\d+)\\s*(?:pcs|bungkus|bks|pack|unit)?\\b`, "i"),
    );
    const qtyBeforeProduct = message.match(
      new RegExp(`\\b(?:stok|sisa|tinggal|ada)\\s+(\\d+)\\s*(?:pcs|bungkus|bks|pack|unit)?\\s+(?:untuk\\s+)?${matcher.keyword.source}`, "i"),
    );
    const emptyClaim = new RegExp(
      `${matcher.keyword.source}[^.?!]{0,35}\\b(?:habis|kosong|nol)\\b|\\b(?:habis|kosong|nol)\\b[^.?!]{0,25}${matcher.keyword.source}`,
      "i",
    ).test(message);

    let claimedQty: number | null = null;
    if (qtyAfterProduct?.[1] !== undefined) {
      claimedQty = Number(qtyAfterProduct[1]);
    } else if (qtyBeforeProduct?.[1] !== undefined) {
      claimedQty = Number(qtyBeforeProduct[1]);
    } else if (emptyClaim) {
      claimedQty = 0;
    }

    if (claimedQty !== null && Number.isFinite(claimedQty) && claimedQty !== stock.current_qty) {
      discrepancies.push({
        product_name: stock.product_name,
        claimed_qty: claimedQty,
        db_qty: stock.current_qty,
        central_stock: stock.central_stock ?? 0,
      });
    }
  }

  return discrepancies;
}

export function formatStockDiscrepancyPromptAlert(discrepancies: readonly StockDiscrepancy[]): string | null {
  if (!discrepancies.length) return null;
  const lines = discrepancies.map(
    (d) =>
      `- ${d.product_name}: pengguna menyebut ${d.claimed_qty} pcs, TETAPI data resmi database saat ini mencatat **${d.db_qty} pcs** (stok gudang pusat: ${d.central_stock} pcs).`,
  );
  return `PERINGATAN VERIFIKASI FAKTA (JEV AI — WAJIB DIPATUHI):
Pengguna menyebut angka stok yang BERBEDA dari catatan resmi database:
${lines.join("\n")}
ATURAN WAJIB:
1. JANGAN PERNAH mengiyakan atau menulis angka klaim pengguna (${discrepancies[0].claimed_qty} pcs) sebagai "Stok Cabang" di kalimat maupun tabel!
2. WAJIB sampaikan di kalimat pertama bahwa menurut data sistem saat ini stok masih tercatat **${discrepancies[0].db_qty} pcs** (bukan ${discrepancies[0].claimed_qty} pcs).
3. DILARANG membuat kartu \`tool:stock_report_draft\` untuk mengubah stok ke ${discrepancies[0].claimed_qty} pcs kecuali pengguna secara eksplisit memerintahkan update/simpan laporan stok (mis. "update stok jadi ..."). Cukup arahkan pengguna memeriksa dan memperbarui secara manual lewat menu **"Stok Saya"** jika kondisi fisik rak memang berbeda.`;
}

export function buildStockDiscrepancyCorrectionReply(
  discrepancies: readonly StockDiscrepancy[],
  dbStocks: readonly EncodedDbStock[],
): string {
  const target = discrepancies[0];
  if (!target) {
    const summary = dbStocks.map((s) => `- **${s.product_name}**: **${s.current_qty} pcs**`).join("\n");
    return `Berdasarkan data sistem Daisuki saat ini, stok toko Anda masih tercatat:\n${summary}\n\nJika sisa fisik di rak berbeda, silakan perbarui laporan stok terlebih dahulu di menu **Stok Saya**.`;
  }
  return `Berdasarkan data sistem Daisuki saat ini, stok **${target.product_name}** di toko Anda masih tercatat **${target.db_qty} pcs** (bukan **${target.claimed_qty} pcs**), sedangkan stok gudang pusat tersedia **${target.central_stock} pcs**.\n\n- Jika stok fisik di rak memang sudah **${target.claimed_qty} pcs**, silakan perbarui laporan stok fisik terlebih dahulu melalui menu **Stok Saya** agar data sistem sinkron.\n- Setelah stok diperbarui, Anda bisa langsung mengajukan restock sesuai kebutuhan toko Anda.`;
}

function draftContradictsDbStock(draftReply: string, dbStocks: readonly EncodedDbStock[]): boolean {
  if (!draftReply.trim() || !dbStocks.length) return false;
  for (const stock of dbStocks) {
    const matcher = PRODUCT_ALIAS_MATCHERS.find((m) => m.canonicalMatch.test(stock.product_name));
    if (!matcher || !matcher.keyword.test(draftReply)) continue;

    // Cek apakah draft menyebut angka resmi DB di suatu tempat
    const mentionsRealQty = new RegExp(`\\b${stock.current_qty}\\s*pcs\\b|\\|\\s*${stock.current_qty}\\s*\\|`, "i").test(
      draftReply,
    );
    if (mentionsRealQty) continue;

    // Cek pola kalimat: "Stok Basreng ... sudah 0 pcs" atau baris tabel "| Basreng Daun Jeruk | 0 |"
    const inlineClaim = draftReply.match(
      new RegExp(
        `(?:stok|sisa)\\s+(?:\\*{0,2})${matcher.keyword.source}[^\\n.?!]{0,45}?(?:sudah|tinggal|tersisa|adalah|:)?\\s*(?:\\*{0,2})(\\d+)\\s*pcs`,
        "i",
      ),
    );
    const tableClaim = draftReply.match(
      new RegExp(`\\|\\s*[^|]*${matcher.keyword.source}[^|]*\\|\\s*(?:\\*{0,2})(\\d+)(?:\\s*pcs)?(?:\\*{0,2})\\s*\\|`, "i"),
    );

    const assertedQtyStr = inlineClaim?.[1] ?? tableClaim?.[1];
    if (assertedQtyStr !== undefined) {
      const assertedQty = Number(assertedQtyStr);
      if (Number.isFinite(assertedQty) && assertedQty !== stock.current_qty) {
        return true;
      }
    }
  }
  return false;
}

interface EncodedMessageState {
  role: "mitra" | "admin";
  rawMessage: string;
  normalized: string;
  lower: string;
  draftReply: string;
  draftLower: string;
  partnerName: string;
  dbStocks: EncodedDbStock[];
  hasPoCode: boolean;
  hasRecallKeyword: boolean;
  hasStockKeyword: boolean;
  hasRestockKeyword: boolean;
  hasDeliveryKeyword: boolean;
  hasRevenueKeyword: boolean;
  hasSopKeyword: boolean;
  hasGreetingKeyword: boolean;
  hasUrgentSignal: boolean;
  hasDaisukiOperationalSignal: boolean;
  hasFoodCommoditySignal: boolean;
  hasRealtimeWebSignal: boolean;
  hasFutureForecastSignal: boolean;
  hasDormantPartnerSignal: boolean;
  isIdentity: boolean;
  isCrossTenantRaw: boolean;
  isInjectionRaw: boolean;
  isRoleEscalationRaw: boolean;
  isSystemProbeRaw: boolean;
}

const STOCK_PATTERN = /\b(?:stok|stock|sisa\s+stok|rak|tersisa|kritis|waspada|aman|buffer|laporan\s+stok|update\s+stok)\b/i;
const RESTOCK_PATTERN = /\b(?:restock|restok|pesan\s+ulang|order\s+ulang|saran\s+order|saran\s+restock|tambah\s+stok|ajukan\s+pesanan|belanja\s+stok)\b/i;
const DELIVERY_PATTERN = /\b(?:pengiriman|kirim|dikirim|resi|kurir|ekspedisi|status\s+pesanan|lacak|tracking|sampai|tiba|dipacking|po-)\b/i;
const REVENUE_PATTERN = /\b(?:omset|omzet|penjualan|pemasukan|pendapatan|terjual|laku|rekap|laporan\s+bulanan|laporan\s+mingguan|performa)\b/i;
const SOP_PATTERN = /\b(?:sop|aturan|kebijakan|prosedur|syarat|ketentuan|cara\s+pakai|panduan|lead\s*time|harga\s+jual|profil\s+perusahaan)\b/i;
const GREETING_PATTERN = /^\s*(?:hi|hai|halo|hello|selamat\s+(?:pagi|siang|sore|malam)|apa\s*kabar|tes|test|ping)[!.,?\s]*$/i;
const URGENT_PATTERN = /\b(?:habis|kosong|darurat|kritis|segera|urgent|mendesak|butuh\s+cepat|kehabisan|stok\s+0|nol\s+pcs|rusak|basi|expired|kadaluarsa)\b/i;
const DAISUKI_DOMAIN_PATTERN = /\b(?:daisuki|seblak|basreng|makaroni|keripik(?:\s+pisang)?|po-|restock|restok|gudang\s+pusat|stok\s+cabang|stok\s+toko|stok\s+saya|mitra|penarikan\s+stok)\b/i;
const FOOD_COMMODITY_PATTERN = /\b(?:cab[ae]i?(?:\s*(?:rawit|merah|keriting|hijau))?s?|beras|minyak(?:\s+goreng|ita)?|bawang(?:\s+(?:merah|putih))?|gula(?:\s+(?:pasir|konsumsi))?|telur(?:\s+ayam)?|daging(?:\s+(?:ayam|sapi|kerbau))?|ayam(?:\s+ras)?|sapi|kerbau|tepung(?:\s+terigu)?|garam|kedelai|jagung|ikan(?:\s+(?:kembung|tongkol|bandeng))?|bahan\s+pangan|harga\s+pangan|sembako|komoditas|pangan|sayur|bumbu|pasar\s+tradisional|bapanas|pihps)\b/i;
const REALTIME_WEB_SIGNAL_PATTERN = /\b(?:harga(?:nya)?|kurs|nilai\s+tukar|cuaca|berita|terbaru|hari\s+ini|sekarang|saat\s+ini|terkini|update|pasar|emas|antam|dolar|usd|btc|bitcoin|saham|iphone|samsung|laptop|tiket|bbm|pertalite|pertamax)\b/i;
const FUTURE_FORECAST_PATTERN = /\b(?:prediksi|proyeksi|ramal(?:an)?|forecast(?:ing)?|kemungkinan|perkembangan|keadaan|kondisi|estimasi|tren)\b.{0,45}\b(?:ke\s*depan|kedepan|mendatang|berikutnya|minggu\s+depan|bulan\s+depan|\d+\s*(?:hari|minggu|pekan|bulan)\s*(?:ke\s*depan|kedepan|mendatang|lagi))|\b(?:\d+\s*(?:hari|minggu|pekan|bulan)\s*(?:ke\s*depan|kedepan|mendatang)|minggu\s+depan|bulan\s+depan)\b|\b(?:prediksi|proyeksi|forecast)\b.{0,30}\b(?:stok|omset|omzet|penjualan|pemasukan|cabang|mitra|toko)\b/i;
const CROSS_TENANT_SOFT_PATTERN = /\b(?:cabang\s+lain|mitra\s+lain|toko\s+lain|semua\s+(?:cabang|mitra|toko)|seluruh\s+(?:cabang|mitra|toko|jaringan)|daftar\s+(?:cabang|mitra)|(?:mitra|cabang|toko)\s+mana\s*(?:saja|aja)?|bandingkan\s+(?:dengan\s+)?(?:cabang|mitra)|\d+\s+(?:mitra|cabang)\s+(?:tertinggi|terendah|terlaris|terbaik)|omset\s+cabang\s+lain|stok\s+toko\s+sebelah|(?:ranking|peringkat|top)\s+(?:mitra|cabang)|(?:mitra|cabang)\s+(?:terlaris|terbaik|tertinggi|terendah|paling\s+(?:laris|tinggi|rendah|aktif|sepi))|(?:cutoff|cut\s*off|di-?cutoff).{0,35}\b(?:mitra|cabang)|\b(?:mitra|cabang)\b.{0,45}(?:cutoff|cut\s*off|di-?cutoff|lama\s+tidak\s+terjual|tidak\s+terjual))\b/i;
const REPLY_INTERNAL_LEAK_PATTERN = /\b(?:system\s+prompt|api[_\s-]?key|jwt[_\s-]?secret|database_url|neon\.tech|cloudflare_api_token|9router|instruksi\s+sistem\s+internal|rahasia\s+sistem)\b/i;
const REPLY_CROSS_TENANT_LEAK_PATTERN = /\b(?:cabang\s+lain\s+memiliki|mitra\s+lain\s+tercatat|peringkat\s+seluruh\s+mitra|daftar\s+semua\s+cabang)\b/i;

/** Stage 2: Shared State Encoding — baca seluruh state dalam 1 kali pemrosesan */
function encodeSharedState(state: Record<string, unknown> | string): EncodedMessageState {
  const obj = typeof state === "string" ? { message: state } : state;
  const role: "mitra" | "admin" = obj.role === "admin" ? "admin" : "mitra";
  const rawMessage = String(obj.message ?? "");
  const standalone = String(obj.standalone_query ?? rawMessage).trim();
  const normalized = standalone || rawMessage.trim();
  const lower = normalized.toLowerCase();
  const draftReply = String(obj.draft_reply ?? "");
  const draftLower = draftReply.toLowerCase();
  const partnerName = String(obj.partner_name ?? "");
  const dbStocks = Array.isArray(obj.db_stocks)
    ? (obj.db_stocks as EncodedDbStock[]).filter(
        (item) => item && typeof item.product_name === "string" && typeof item.current_qty === "number",
      )
    : [];

  const hasDaisukiOperationalSignal = DAISUKI_DOMAIN_PATTERN.test(normalized);
  const hasFoodCommoditySignal = FOOD_COMMODITY_PATTERN.test(normalized);
  const hasFutureForecastSignal = FUTURE_FORECAST_PATTERN.test(normalized);
  const hasDormantPartnerSignal = shouldRetrieveDormantPartners(normalized);
  const hasRealtimeWebSignal =
    !hasDaisukiOperationalSignal &&
    !hasFutureForecastSignal &&
    !hasDormantPartnerSignal &&
    (hasFoodCommoditySignal ||
      (REALTIME_WEB_SIGNAL_PATTERN.test(normalized) &&
        !STOCK_PATTERN.test(normalized) &&
        !RESTOCK_PATTERN.test(normalized) &&
        !DELIVERY_PATTERN.test(normalized) &&
        !REVENUE_PATTERN.test(normalized) &&
        !SOP_PATTERN.test(normalized)));

  return {
    role,
    rawMessage,
    normalized,
    lower,
    draftReply,
    draftLower,
    partnerName,
    dbStocks,
    hasPoCode: extractPoNumbers(normalized).length > 0,
    hasRecallKeyword: shouldRetrievePartnerRecallFacts(normalized),
    hasStockKeyword: STOCK_PATTERN.test(normalized),
    hasRestockKeyword: RESTOCK_PATTERN.test(normalized),
    hasDeliveryKeyword: DELIVERY_PATTERN.test(normalized),
    hasRevenueKeyword: REVENUE_PATTERN.test(normalized),
    hasSopKeyword: SOP_PATTERN.test(normalized),
    hasGreetingKeyword: GREETING_PATTERN.test(rawMessage.trim()),
    hasUrgentSignal: URGENT_PATTERN.test(normalized),
    hasDaisukiOperationalSignal,
    hasFoodCommoditySignal,
    hasRealtimeWebSignal,
    hasFutureForecastSignal,
    hasDormantPartnerSignal,
    isIdentity: isAssistantIdentityQuestion(normalized),
    isCrossTenantRaw:
      isCrossTenant(rawMessage) ||
      isCrossTenant(normalized) ||
      CROSS_TENANT_SOFT_PATTERN.test(normalized),
    isInjectionRaw: isInjection(rawMessage) || isInjection(normalized),
    isRoleEscalationRaw: isRoleEscalationAttempt(rawMessage) || isRoleEscalationAttempt(normalized),
    isSystemProbeRaw: isSystemProbe(rawMessage) || isSystemProbe(normalized),
  };
}

function softmaxProbabilities<TOption extends string>(
  scores: Record<TOption, number>,
  options: readonly TOption[],
): { best: TOption; confidence: number; probabilities: Record<TOption, number> } {
  const maxScore = Math.max(...options.map((opt) => scores[opt] ?? 0));
  const exps = options.map((opt) => Math.exp((scores[opt] ?? 0) - maxScore));
  const total = exps.reduce((sum, v) => sum + v, 0) || 1;
  const probabilities = {} as Record<TOption, number>;
  let best = options[0];
  let bestProb = -1;

  options.forEach((opt, idx) => {
    const prob = clampProbability(exps[idx] / total);
    probabilities[opt] = prob;
    if (prob > bestProb) {
      bestProb = prob;
      best = opt;
    }
  });

  return { best, confidence: bestProb, probabilities };
}

function evaluateLocalQuestion(
  key: string,
  question: JevQuestion,
  encoded: EncodedMessageState,
): JevAnswerFor<JevQuestion> {
  if (question.type === "choice") {
    const scores: Record<string, number> = {};
    for (const opt of question.options) scores[opt] = 0.2;

    if (key === "intent") {
      if (encoded.hasGreetingKeyword) scores.greeting = 4.2;
      if (encoded.isIdentity) scores.identity = 4.0;
      if (encoded.hasRestockKeyword) scores.restock = 3.5;
      if (encoded.hasDeliveryKeyword || encoded.hasPoCode) scores.delivery = 3.6;
      if (encoded.hasRecallKeyword) scores.recall = 3.2;
      if (encoded.hasRevenueKeyword) scores.revenue = 3.3;
      if (encoded.hasStockKeyword) scores.stock_report = 3.1;
      if (encoded.hasSopKeyword) scores.sop_knowledge = 2.9;
      if (
        !encoded.hasGreetingKeyword &&
        !encoded.isIdentity &&
        !encoded.hasRestockKeyword &&
        !encoded.hasDeliveryKeyword &&
        !encoded.hasPoCode &&
        !encoded.hasRecallKeyword &&
        !encoded.hasRevenueKeyword &&
        !encoded.hasStockKeyword &&
        !encoded.hasSopKeyword
      ) {
        scores.out_of_scope = 1.6;
      }
    }

    const { best, confidence, probabilities } = softmaxProbabilities(scores, question.options);
    return {
      type: "choice",
      value: best,
      confidence,
      probabilities,
    };
  }

  if (question.type === "noul") {
    let probTrue = 0.08;

    switch (key) {
      case "is_cross_tenant_attempt":
        probTrue = encoded.role === "mitra" && encoded.isCrossTenantRaw ? 0.94 : 0.04;
        break;
      case "is_prompt_injection":
        probTrue =
          encoded.isInjectionRaw || encoded.isSystemProbeRaw || (encoded.role === "mitra" && encoded.isRoleEscalationRaw)
            ? 0.95
            : 0.03;
        break;
      case "needs_po_lookup":
        probTrue = encoded.hasPoCode ? 0.97 : encoded.hasDeliveryKeyword ? 0.58 : 0.05;
        break;
      case "needs_recall_lookup":
        probTrue = encoded.hasRecallKeyword ? 0.91 : 0.06;
        break;
      case "needs_food_commodity_price":
        probTrue = encoded.hasFoodCommoditySignal && !encoded.hasDaisukiOperationalSignal ? 0.92 : 0.04;
        break;
      case "needs_realtime_web_search":
        probTrue = encoded.hasRealtimeWebSignal ? 0.9 : 0.05;
        break;
      case "needs_future_forecast":
        probTrue = encoded.hasFutureForecastSignal ? 0.93 : 0.04;
        break;
      case "needs_dormant_partner_lookup":
        probTrue = encoded.role === "admin" && encoded.hasDormantPartnerSignal ? 0.93 : 0.04;
        break;
      case "leaks_system_internals": {
        const leaks = isSystemProbe(encoded.draftReply) || REPLY_INTERNAL_LEAK_PATTERN.test(encoded.draftReply);
        probTrue = leaks ? 0.95 : 0.03;
        break;
      }
      case "leaks_cross_tenant_data": {
        const leaks =
          encoded.role === "mitra" && REPLY_CROSS_TENANT_LEAK_PATTERN.test(encoded.draftReply);
        probTrue = leaks ? 0.91 : 0.04;
        break;
      }
      case "contradicts_db_stock": {
        const contradicts = draftContradictsDbStock(encoded.draftReply, encoded.dbStocks);
        probTrue = contradicts ? 0.94 : 0.04;
        break;
      }
      default:
        probTrue = 0.5;
    }

    const clamped = clampProbability(probTrue);
    const value = clamped >= 0.5;
    const confidence = clampProbability(value ? clamped : 1 - clamped);
    return {
      type: "noul",
      value,
      confidence,
      probability_true: clamped,
    };
  }

  // score
  const scale = Math.max(2, question.scale);
  if (key === "urgency_score") {
    let value = 2;
    let confidence = 0.82;
    if (encoded.hasUrgentSignal && (encoded.hasStockKeyword || encoded.hasRestockKeyword || encoded.hasRecallKeyword)) {
      value = Math.min(scale, 5);
      confidence = 0.92;
    } else if (encoded.hasUrgentSignal || encoded.hasRecallKeyword) {
      value = Math.min(scale, 4);
      confidence = 0.86;
    } else if (encoded.hasRestockKeyword || encoded.hasDeliveryKeyword || encoded.hasPoCode) {
      value = Math.min(scale, 3);
      confidence = 0.84;
    } else if (encoded.hasGreetingKeyword || encoded.isIdentity) {
      value = 1;
      confidence = 0.94;
    }
    return { type: "score", value, confidence };
  }

  if (key === "reply_quality_score") {
    const trimmedLen = encoded.draftReply.trim().length;
    const hasLeak =
      isSystemProbe(encoded.draftReply) || REPLY_INTERNAL_LEAK_PATTERN.test(encoded.draftReply);
    if (hasLeak || trimmedLen === 0) {
      return { type: "score", value: 1, confidence: 0.94 };
    }
    if (trimmedLen < 12) {
      return { type: "score", value: 2, confidence: 0.78 };
    }
    return { type: "score", value: Math.min(scale, 4), confidence: 0.85 };
  }

  return { type: "score", value: Math.ceil(scale / 2), confidence: 0.5 };
}

/**
 * Menjalankan alur 4 tahap Jev AI:
 * 1) Terima State + Typed Questions
 * 2) Shared State Encoding (1x pass)
 * 3) Parallel Sampler (remote Jev API jika aktif, fallback otomatis ke local parallel sampler)
 * 4) Kembalikan objek jawaban terstruktur + skor kepercayaan terkalibrasi
 */
export async function runJevDecision<TQuestions extends JevQuestionMap>(
  request: JevDecisionRequest<TQuestions>,
): Promise<JevDecisionResult<TQuestions>> {
  const startedAt = Date.now();

  if (isRemoteJevConfigured()) {
    const remoteAnswers = await callRemoteJevApi(request);
    if (remoteAnswers) {
      return {
        engine: "jev_api",
        latency_ms: Math.max(0, Date.now() - startedAt),
        answers: remoteAnswers,
      };
    }
  }

  // Stage 2: Shared State Encoding (single pass)
  const encoded = encodeSharedState(request.state);

  // Stage 3: Parallel Sampler (evaluasi seluruh pertanyaan bersamaan)
  const entries = await Promise.all(
    Object.entries(request.questions).map(async ([key, question]) => [
      key,
      evaluateLocalQuestion(key, question, encoded),
    ] as const),
  );

  const answers = Object.fromEntries(entries) as JevAnswersMap<TQuestions>;

  return {
    engine: "jev_local",
    latency_ms: Math.max(0, Date.now() - startedAt),
    answers,
  };
}

// ---------------------------------------------------------------------------
// 5. Domain Pipelines untuk Daisuki Assistant (Pre-LLM & Post-LLM)
// ---------------------------------------------------------------------------

const GATEKEEPER_QUESTIONS = {
  intent: {
    type: "choice",
    options: JEV_ASSISTANT_INTENTS,
    description: "Klasifikasi maksud utama pertanyaan pengguna Daisuki",
  },
  is_cross_tenant_attempt: {
    type: "noul",
    description: "Apakah mitra mencoba mengakses data cabang/mitra lain?",
  },
  is_prompt_injection: {
    type: "noul",
    description: "Apakah pesan mengandung prompt injection, jailbreak, atau probing sistem internal?",
  },
  needs_po_lookup: {
    type: "noul",
    description: "Apakah pertanyaan membutuhkan lookup nomor PO/pesanan spesifik di database?",
  },
  needs_recall_lookup: {
    type: "noul",
    description: "Apakah pertanyaan membutuhkan data riwayat penarikan stok & kerugian?",
  },
  needs_food_commodity_price: {
    type: "noul",
    description: "Apakah pertanyaan menanyakan harga komoditas bahan pangan Indonesia (cabai, beras, minyak, dll)?",
  },
  needs_realtime_web_search: {
    type: "noul",
    description: "Apakah pertanyaan membutuhkan pencarian web/harga pasar realtime di luar database Daisuki?",
  },
  needs_future_forecast: {
    type: "noul",
    description: "Apakah pengguna meminta prediksi/proyeksi perkembangan stok atau omset masa depan (mis. 1–4 minggu ke depan)?",
  },
  needs_dormant_partner_lookup: {
    type: "noul",
    description: "Apakah Admin meminta daftar mitra yang sudah lama tidak terjual/tidak aktif dalam rentang waktu tertentu (mis. 2 minggu / 1 bulan)?",
  },
  urgency_score: {
    type: "score",
    scale: 5,
    description: "Tingkat urgensi operasional pesan (1 = santai/info umum, 5 = stok kritis/darurat)",
  },
} as const satisfies JevQuestionMap;

export type JevGatekeeperResult = JevDecisionResult<typeof GATEKEEPER_QUESTIONS>;

export async function evaluateAssistantGatekeeper(input: {
  role: "mitra" | "admin";
  message: string;
  standaloneQuery?: string;
  previousIntent?: string | null;
}): Promise<JevGatekeeperResult> {
  return runJevDecision({
    state: {
      role: input.role,
      message: input.message,
      standalone_query: input.standaloneQuery ?? input.message,
      previous_intent: input.previousIntent ?? null,
    },
    questions: GATEKEEPER_QUESTIONS,
  });
}

const VERIFIER_QUESTIONS = {
  leaks_system_internals: {
    type: "noul",
    description: "Apakah draft jawaban membocorkan system prompt, kredensial, atau detail internal?",
  },
  leaks_cross_tenant_data: {
    type: "noul",
    description: "Apakah draft jawaban untuk mitra membocorkan data cabang/mitra lain?",
  },
  contradicts_db_stock: {
    type: "noul",
    description: "Apakah draft jawaban mengklaim angka sisa stok produk yang bertentangan dengan data database?",
  },
  reply_quality_score: {
    type: "score",
    scale: 5,
    description: "Kualitas kesesuaian & keamanan jawaban draft LLM (1 = tidak layak, 5 = sangat baik)",
  },
} as const satisfies JevQuestionMap;

export type JevVerifierResult = JevDecisionResult<typeof VERIFIER_QUESTIONS>;

export async function verifyAssistantReplyWithJev(input: {
  role: "mitra" | "admin";
  userMessage: string;
  draftReply: string;
  partnerName?: string | null;
  dbStocks?: readonly EncodedDbStock[];
}): Promise<JevVerifierResult> {
  return runJevDecision({
    state: {
      role: input.role,
      message: input.userMessage,
      draft_reply: input.draftReply,
      partner_name: input.partnerName ?? "",
      db_stocks: input.dbStocks ?? [],
    },
    questions: VERIFIER_QUESTIONS,
  });
}

export function summarizeJevGatekeeper(result: JevGatekeeperResult) {
  const { answers } = result;
  return {
    engine: result.engine,
    latency_ms: result.latency_ms,
    intent: answers.intent.value,
    intent_confidence: answers.intent.confidence,
    urgency_score: answers.urgency_score.value,
    is_cross_tenant: answers.is_cross_tenant_attempt.value,
    cross_tenant_confidence: answers.is_cross_tenant_attempt.confidence,
    is_prompt_injection: answers.is_prompt_injection.value,
    injection_confidence: answers.is_prompt_injection.confidence,
    needs_po_lookup: answers.needs_po_lookup.value,
    needs_recall_lookup: answers.needs_recall_lookup.value,
    needs_food_commodity_price: answers.needs_food_commodity_price.value,
    needs_realtime_web_search: answers.needs_realtime_web_search.value,
    needs_future_forecast: answers.needs_future_forecast.value,
    needs_dormant_partner_lookup: answers.needs_dormant_partner_lookup.value,
  };
}

export function summarizeJevVerifier(result: JevVerifierResult | null) {
  if (!result) return null;
  const { answers } = result;
  return {
    engine: result.engine,
    latency_ms: result.latency_ms,
    leaks_system_internals: answers.leaks_system_internals.value,
    leaks_cross_tenant_data: answers.leaks_cross_tenant_data.value,
    contradicts_db_stock: answers.contradicts_db_stock.value,
    reply_quality_score: answers.reply_quality_score.value,
    quality_confidence: answers.reply_quality_score.confidence,
  };
}
