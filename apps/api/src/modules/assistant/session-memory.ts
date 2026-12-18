import { isCourtesyPhrase } from "./word-loader";

export type SessionTopic =
  | "inventory"
  | "orders"
  | "revenue"
  | "historical"
  | "external_doc"
  | "market_price"
  | "forecast"
  | "recall"
  | "dormant_partners"
  | "general";

export type SessionTurn = {
  id: string;
  message: string;
  reply: string;
  intent: string | null;
  source: "llm" | "fallback";
  feedback: -1 | 1 | null;
  created_at: Date;
};
type Session = { turns: SessionTurn[]; touchedAt: number };

const TOPIC_FOLLOW_UP_PRONOUN = /\b(?:itu|tadi|tersebut|nya|dia|beliau|yang\s+sama|yang\s+kedua|yang\s+pertama|bandingkan|perbandingan|sebelumnya)\b/i;

export function inferSessionTopic(message: string, intent?: string | null): SessionTopic {
  const text = (message || "").toLowerCase();
  const normalizedIntent = (intent || "").toLowerCase();
  const hasOperationalSignal = /\b(?:omset|omzet|pendapatan|pemasukan|penjualan|terjual|revenue|stok|stock|sisa|gudang|restock|pesanan|order|po-[a-z0-9-]+|laporan|rekap|cabang|mitra|penarikan|recall)\b/i.test(text);
  if (
    /\b(?:cv|resume|portofolio|portfolio|karya\s+ilmiah|jurnal|penelitian|siapa\s+itu|siapa\s+nama|pengalaman\s+kerja|lulusan|pendidikan)\b/i.test(text) ||
    (!hasOperationalSignal && /\b(?:dokumen|pdf|lampiran)\b/i.test(text))
  ) {
    return "external_doc";
  }
  if (/\b(?:harga\s+(?:pasar|cabai|bawang|telur|beras|minyak|gula|tepung|pisang|ayam|daging|bahan|komoditas|pangan)|kurs|inflasi|cuaca|berita\s+terkini)\b/i.test(text)) {
    return "market_price";
  }
  if (/\b(?:proyeksi|prediksi|forecast|ramalan|estimasi\s+bulan\s+depan|tren\s+ke\s+depan)\b/i.test(text)) {
    return "forecast";
  }
  if (/\b(?:penarikan|recall|ditarik|retur|kadaluarsa|kedaluwarsa|kerugian\s+tarik)\b/i.test(text) || normalizedIntent === "recall") {
    return "recall";
  }
  if (/\b(?:tidak\s+terjual|dormant|vakum|lama\s+tidak\s+lapor|tidak\s+ada\s+penjualan|cutoff|cut\s*off)\b/i.test(text)) {
    return "dormant_partners";
  }
  if (/\b(?:po-[a-z0-9-]+|pesanan|order|restock|pengiriman|ekspedisi|kurir|resi|packing|diproses|disetujui|ditolak)\b/i.test(text) || normalizedIntent === "restock" || normalizedIntent === "delivery") {
    return "orders";
  }
  if (/\b(?:omset|omzet|pendapatan|pemasukan|penjualan|terjual|revenue|laku|terlaris)\b/i.test(text) || normalizedIntent === "revenue") {
    return "revenue";
  }
  if (/\b(?:tanggal\s+\d{1,2}|\d{1,2}\s+(?:jan|feb|mar|apr|mei|jun|jul|agu|sep|okt|nov|des)|bulan\s+lalu|kemarin|oktober|november|desember|riwayat|log\s+stok|mutasi)\b/i.test(text)) {
    return "historical";
  }
  if (/\b(?:stok|stock|sisa|gudang|buffer|kritis|waspada|aman|seblak|basreng|makaroni|keripik|pisang|cabang|mitra)\b/i.test(text) || normalizedIntent === "stock_report") {
    return "inventory";
  }
  return "general";
}

export function isShortFollowUp(message: string): boolean {
  const trimmed = message.trim();
  if (!trimmed) return false;
  return trimmed.split(/\s+/).length <= 8 && TOPIC_FOLLOW_UP_PRONOUN.test(trimmed);
}

export function detectTopicShift(
  currentMessage: string,
  turns: SessionTurn[],
  intent?: string | null,
): { currentTopic: SessionTopic; previousTopic: SessionTopic | null; isTopicShift: boolean } {
  const detected = inferSessionTopic(currentMessage, intent);
  const lastTurn = turns[turns.length - 1];
  const previousTopic = lastTurn ? inferSessionTopic(lastTurn.message, lastTurn.intent) : null;

  if (!previousTopic) {
    return { currentTopic: detected, previousTopic: null, isTopicShift: false };
  }
  // Jika pesan pendek merujuk kata ganti ("dia", "yang tadi", "bandingkan"), pertahankan topik sebelumnya
  if (detected === "general" && isShortFollowUp(currentMessage)) {
    return { currentTopic: previousTopic, previousTopic, isTopicShift: false };
  }
  // Topik yang saling dekat dianggap masih satu klaster (bukan pergantian domain tajam)
  const operationalCluster = new Set<SessionTopic>(["inventory", "revenue", "historical", "orders", "forecast"]);
  const bothOperational = operationalCluster.has(detected) && operationalCluster.has(previousTopic);
  const isTopicShift =
    detected !== previousTopic &&
    detected !== "general" &&
    previousTopic !== "general" &&
    !bothOperational;
  return { currentTopic: detected, previousTopic, isTopicShift };
}

const sessions = new Map<string, Session>();
const ttlMs = 24 * 60 * 60 * 1000;
const maxTurns = 4;
const maxSessions = 1_000;

export function sessionKey(partnerId: string, userId: string, sessionId = userId): string {
  return `${partnerId}:${userId}:${sessionId}`;
}

export function getSession(key: string): SessionTurn[] {
  const session = sessions.get(key);
  if (!session) return [];
  if (Date.now() - session.touchedAt > ttlMs) {
    sessions.delete(key);
    return [];
  }
  session.touchedAt = Date.now();
  return [...session.turns];
}

export function addSessionTurn(key: string, turn: SessionTurn): SessionTurn[] {
  const current = getSession(key);
  if (!sessions.has(key) && sessions.size >= maxSessions) {
    const now = Date.now();
    for (const [candidate, session] of sessions) {
      if (now - session.touchedAt > ttlMs) sessions.delete(candidate);
    }
    if (sessions.size >= maxSessions) sessions.delete(sessions.keys().next().value!);
  }
  const next = [...current, turn];
  const evicted = next.length > maxTurns ? next.splice(0, 2) : [];
  sessions.set(key, { turns: next, touchedAt: Date.now() });
  return evicted;
}

export function rateSessionTurn(key: string, id: string, feedback: -1 | 1): void {
  const session = sessions.get(key);
  if (session) session.turns = session.turns.map((turn) => turn.id === id ? { ...turn, feedback } : turn);
}

export function endSession(key: string): SessionTurn[] {
  const turns = getSession(key);
  sessions.delete(key);
  return turns;
}

export function clearUserSessions(partnerId: string, userId: string): void {
  for (const key of sessions.keys()) if (key.startsWith(`${partnerId}:${userId}:`)) sessions.delete(key);
}

export function buildConversationContext(
  turns: SessionTurn[],
  options?: { speakerLabel?: "Admin" | "Mitra"; activeTopic?: SessionTopic; pruneOnShift?: boolean },
): string {
  const speaker = options?.speakerLabel ?? "Mitra";
  const activeTopic = options?.activeTopic;
  const pruneOnShift = options?.pruneOnShift ?? false;
  let selected = turns.slice(-maxTurns);

  if (pruneOnShift && activeTopic && activeTopic !== "general") {
    const operationalCluster = new Set<SessionTopic>(["inventory", "revenue", "historical", "orders", "forecast"]);
    const matching = selected.filter((turn) => {
      const turnTopic = inferSessionTopic(turn.message, turn.intent);
      if (turnTopic === activeTopic || turnTopic === "general") return true;
      return operationalCluster.has(activeTopic) && operationalCluster.has(turnTopic);
    });
    selected = matching;
  }

  return selected
    .map((turn) => `${speaker}: ${turn.message}\nAsisten: ${turn.reply}`)
    .join("\n")
    .slice(-3000);
}

export function extractUserGoals(turns: SessionTurn[]): string {
  return turns
    .map((turn) => turn.message.trim())
    .filter((message) => message.length >= 12 && !isCourtesyPhrase(message))
    .slice(-5)
    .map((message) => `- ${message.slice(0, 280)}`)
    .join("\n")
    .slice(0, 1500);
}
function truncateClean(text: string, maxLen: number): string {
  const compact = text.replace(/\s+/g, " ").trim();
  if (compact.length <= maxLen) return compact;
  const slice = compact.slice(0, maxLen);
  const lastSpace = slice.lastIndexOf(" ");
  const cut = lastSpace >= Math.floor(maxLen * 0.6) ? slice.slice(0, lastSpace) : slice;
  return `${cut.replace(/[,:;.\-–—]+$/, "").trim()}…`;
}

function cleanReplyForSummary(reply: string): string {
  const withoutTools = reply
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/```[\s\S]*$/g, " ");
  const lines = withoutTools
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !/^\|?[\s:-]+\|[\s|:-]*$/.test(line) && !line.startsWith("|"));
  const joined = lines
    .join(" ")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^#+\s*/gm, "")
    .replace(/\s+/g, " ")
    .trim();
  return truncateClean(joined, 220);
}

function isErrorFallbackReply(reply: string): boolean {
  return /\b(?:layanan\s+ai\b.*\bgangguan|gangguan\s+(?:sistem|koneksi)|coba\s+lagi\s+nanti)\b/i.test(reply);
}

export async function summarizeSession(turns: SessionTurn[], previousSummary: string): Promise<string> {
  const seenQuestions = new Set<string>();
  const bullets: string[] = [];

  for (const turn of turns) {
    const q = turn.message.replace(/\s+/g, " ").trim();
    if (!q || isCourtesyPhrase(q)) continue;
    if (isErrorFallbackReply(turn.reply)) continue;
    const key = q.toLowerCase();
    if (seenQuestions.has(key)) continue;
    seenQuestions.add(key);

    const cleanQ = truncateClean(q, 140);
    const cleanA = cleanReplyForSummary(turn.reply);
    if (!cleanA) continue;
    const topic = inferSessionTopic(q, turn.intent);
    bullets.push(`- [topik: ${topic}] ${cleanQ}\n  ${cleanA}`);
  }

  const condensed = bullets.join("\n");
  if (!condensed) return previousSummary;
  const combined = [previousSummary.trim(), condensed].filter(Boolean).join("\n");
  if (combined.length <= 2400) return combined;
  const parts = combined.split("\n- ");
  const kept: string[] = [];
  let total = 0;
  for (let i = parts.length - 1; i >= 0; i--) {
    const piece = i === 0 ? parts[i] : `- ${parts[i]}`;
    if (total + piece.length + 1 > 2400 && kept.length > 0) break;
    kept.unshift(piece);
    total += piece.length + 1;
  }
  return kept.join("\n");
}
