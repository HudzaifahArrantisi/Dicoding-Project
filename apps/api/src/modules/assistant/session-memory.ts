import { isCourtesyPhrase } from "./word-loader";

export type SessionTurn = { id: string; message: string; reply: string; intent: string | null; source: "llm" | "fallback"; feedback: -1 | 1 | null; created_at: Date };
type Session = { turns: SessionTurn[]; touchedAt: number };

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

export function buildConversationContext(turns: SessionTurn[]): string {
  return turns.slice(-maxTurns).map((turn) => `Mitra: ${turn.message}\nAsisten: ${turn.reply}`).join("\n").slice(-3000);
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
    bullets.push(`- ${cleanQ}\n  ${cleanA}`);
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
