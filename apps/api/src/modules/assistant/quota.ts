import { and, asc, eq, gte } from "drizzle-orm";
import { db } from "../../db/client";
import { assistantChatEvents } from "../../db/schema";
import type { LlmTokenUsage } from "./llm-client";

export const QUOTA_WINDOW_HOURS = 5;
export const QUOTA_WINDOW_MS = QUOTA_WINDOW_HOURS * 60 * 60 * 1000;
export const BURST_COOLDOWN_MS = 3_000;
export const IN_FLIGHT_MAX_AGE_MS = 90_000;

export const DEFAULT_ADMIN_TOKEN_QUOTA_5H = 250_000;
export const DEFAULT_MITRA_TOKEN_QUOTA_5H = 100_000;

export type AssistantRole = "admin" | "mitra";

export interface StoredTurnTokenUsage {
  prompt_tokens: number;
  completion_tokens: number;
  context_tokens: number;
  total_tokens: number;
  weighted_tokens: number;
  source: "provider" | "estimated" | "fallback";
}

export interface TurnTokenUsageInput {
  systemPromptChars: number;
  historyChars: number;
  userMessageChars: number;
  replyChars: number;
  providerUsage?: LlmTokenUsage | null;
  usedLlm: boolean;
  sessionTurnCount?: number;
}

export interface AssistantQuotaStatus {
  used: number;
  limit: number;
  remaining: number;
  used_percent: number;
  remaining_percent: number;
  context_tokens: number;
  message_count: number;
  window_hours: number;
  reset_at: string | null;
  retry_after_seconds: number;
  burst_cooldown_seconds: number;
  in_flight: boolean;
}

export interface QuotaUsageEvent {
  timestampMs: number;
  tokens: number;
  contextTokens?: number;
}

export interface QuotaEventsInput {
  events: QuotaUsageEvent[];
  limit: number;
  nowMs?: number;
  inFlightStartedAtMs?: number | null;
}

export interface QuotaComputationInput {
  timestampsMs: number[];
  limit: number;
  nowMs?: number;
  inFlightStartedAtMs?: number | null;
}

const inFlightRequests = new Map<string, number>();

export function estimateTokenCount(chars: number): number {
  if (!Number.isFinite(chars) || chars <= 0) return 0;
  return Math.ceil(chars / 4);
}

export function resolveQuotaLimit(role: AssistantRole): number {
  const tokenEnv = role === "admin"
    ? process.env.ASSISTANT_ADMIN_TOKEN_QUOTA_5H
    : process.env.ASSISTANT_MITRA_TOKEN_QUOTA_5H;
  const parsedTokens = tokenEnv ? Number.parseInt(tokenEnv, 10) : Number.NaN;
  if (Number.isFinite(parsedTokens) && parsedTokens > 0) return parsedTokens;
  return role === "admin" ? DEFAULT_ADMIN_TOKEN_QUOTA_5H : DEFAULT_MITRA_TOKEN_QUOTA_5H;
}

export function computeTurnTokenUsage(input: TurnTokenUsageInput): StoredTurnTokenUsage {
  const contextTokens = estimateTokenCount(input.historyChars);
  const replyTokens = estimateTokenCount(input.replyChars);
  const userTokens = estimateTokenCount(input.userMessageChars);

  if (!input.usedLlm) {
    const fallbackTotal = Math.max(400, userTokens + replyTokens * 2);
    return {
      prompt_tokens: userTokens,
      completion_tokens: replyTokens,
      context_tokens: contextTokens,
      total_tokens: userTokens + replyTokens,
      weighted_tokens: fallbackTotal,
      source: "fallback",
    };
  }

  const appPromptTokens = estimateTokenCount(
    input.systemPromptChars + input.historyChars + input.userMessageChars,
  );
  const provider = input.providerUsage;
  const promptTokens = provider && provider.prompt_tokens > 0
    ? Math.min(provider.prompt_tokens, appPromptTokens + 1_500)
    : appPromptTokens;
  const completionTokens = provider && provider.completion_tokens > 0
    ? Math.max(provider.completion_tokens, replyTokens)
    : replyTokens;

  // Akumulasi context window: makin panjang riwayat sesi yang ikut dikirim, makin besar bobot konteksnya.
  const turns = Math.max(0, input.sessionTurnCount ?? 0);
  const contextAccumulationFactor = turns >= 2 ? Math.min(0.5, turns * 0.1) : 0;
  const contextAccumulationOverhead = Math.round(contextTokens * contextAccumulationFactor);

  // Output/reasoning diberi bobot 2x karena biaya generasi lebih tinggi daripada pembacaan input.
  const weightedTokens = Math.max(
    600,
    promptTokens + completionTokens * 2 + contextAccumulationOverhead,
  );

  return {
    prompt_tokens: promptTokens,
    completion_tokens: completionTokens,
    context_tokens: contextTokens,
    total_tokens: promptTokens + completionTokens,
    weighted_tokens: weightedTokens,
    source: provider ? "provider" : "estimated",
  };
}

export function computeQuotaFromEvents({
  events,
  limit,
  nowMs = Date.now(),
  inFlightStartedAtMs = null,
}: QuotaEventsInput): AssistantQuotaStatus {
  const safeLimit = Math.max(1, limit);
  const windowStartMs = nowMs - QUOTA_WINDOW_MS;
  const activeEvents = events
    .filter((ev) => Number.isFinite(ev.timestampMs) && ev.timestampMs >= windowStartMs)
    .sort((a, b) => a.timestampMs - b.timestampMs);

  const used = activeEvents.reduce((sum, ev) => sum + Math.max(0, Math.round(ev.tokens)), 0);
  const contextTokens = activeEvents.reduce((sum, ev) => sum + Math.max(0, Math.round(ev.contextTokens ?? 0)), 0);
  const remaining = Math.max(0, safeLimit - used);

  const rawPercent = (used / safeLimit) * 100;
  const usedPercent = used <= 0
    ? 0
    : remaining <= 0
      ? 100
      : Math.min(99, Math.max(1, Math.round(rawPercent)));
  const remainingPercent = Math.max(0, 100 - usedPercent);

  const oldestMs = activeEvents[0]?.timestampMs ?? null;
  const newestMs = activeEvents[activeEvents.length - 1]?.timestampMs ?? null;

  // Rolling window 5 jam: kuota mulai pulih saat interaksi tertua di jendela 5 jam kedaluwarsa.
  const resetAtMs = oldestMs !== null ? oldestMs + QUOTA_WINDOW_MS : null;
  const windowRetrySeconds = resetAtMs !== null
    ? Math.max(0, Math.ceil((resetAtMs - nowMs) / 1000))
    : 0;

  const burstRemainingMs = newestMs !== null
    ? Math.max(0, newestMs + BURST_COOLDOWN_MS - nowMs)
    : 0;
  const burstCooldownSeconds = Math.ceil(burstRemainingMs / 1000);

  const inFlight = Boolean(
    inFlightStartedAtMs !== null &&
      nowMs - inFlightStartedAtMs < IN_FLIGHT_MAX_AGE_MS,
  );

  const retryAfterSeconds = remaining <= 0
    ? Math.max(1, windowRetrySeconds)
    : burstCooldownSeconds > 0
      ? burstCooldownSeconds
      : inFlight
        ? 3
        : 0;

  return {
    used,
    limit: safeLimit,
    remaining,
    used_percent: usedPercent,
    remaining_percent: remainingPercent,
    context_tokens: contextTokens,
    message_count: activeEvents.length,
    window_hours: QUOTA_WINDOW_HOURS,
    reset_at: resetAtMs !== null ? new Date(resetAtMs).toISOString() : null,
    retry_after_seconds: retryAfterSeconds,
    burst_cooldown_seconds: burstCooldownSeconds,
    in_flight: inFlight,
  };
}

export function computeQuotaFromTimestamps({
  timestampsMs,
  limit,
  nowMs = Date.now(),
  inFlightStartedAtMs = null,
}: QuotaComputationInput): AssistantQuotaStatus {
  return computeQuotaFromEvents({
    events: timestampsMs.map((timestampMs) => ({ timestampMs, tokens: 1 })),
    limit,
    nowMs,
    inFlightStartedAtMs,
  });
}

export function acquireInFlightChatLock(userId: string, nowMs = Date.now()): boolean {
  const existing = inFlightRequests.get(userId);
  if (existing !== undefined && nowMs - existing < IN_FLIGHT_MAX_AGE_MS) {
    return false;
  }
  inFlightRequests.set(userId, nowMs);
  return true;
}

export function releaseInFlightChatLock(userId: string): void {
  inFlightRequests.delete(userId);
}

export function getInFlightStartedAt(userId: string, nowMs = Date.now()): number | null {
  const existing = inFlightRequests.get(userId);
  if (existing === undefined) return null;
  if (nowMs - existing >= IN_FLIGHT_MAX_AGE_MS) {
    inFlightRequests.delete(userId);
    return null;
  }
  return existing;
}

function extractEventTokens(
  row: { message: string; reply: string; model_results: unknown },
  role: AssistantRole,
): { tokens: number; contextTokens: number } {
  const results = row.model_results as { token_usage?: Partial<StoredTurnTokenUsage> } | null | undefined;
  const stored = results?.token_usage;
  if (stored && typeof stored.weighted_tokens === "number" && Number.isFinite(stored.weighted_tokens) && stored.weighted_tokens > 0) {
    return {
      tokens: stored.weighted_tokens,
      contextTokens: typeof stored.context_tokens === "number" && Number.isFinite(stored.context_tokens)
        ? stored.context_tokens
        : 0,
    };
  }
  // Estimasi kompatibel untuk baris riwayat lama sebelum token_usage tersimpan.
  const basePrompt = role === "admin" ? 3_500 : 1_500;
  const textTokens = estimateTokenCount(row.message.length + row.reply.length * 2);
  return {
    tokens: Math.max(600, basePrompt + textTokens),
    contextTokens: 0,
  };
}

export async function getUserChatQuota(
  userId: string,
  role: AssistantRole,
  nowMs = Date.now(),
): Promise<AssistantQuotaStatus> {
  const limit = resolveQuotaLimit(role);
  const windowStart = new Date(nowMs - QUOTA_WINDOW_MS);
  const rows = await db
    .select({
      created_at: assistantChatEvents.created_at,
      message: assistantChatEvents.message,
      reply: assistantChatEvents.reply,
      model_results: assistantChatEvents.model_results,
    })
    .from(assistantChatEvents)
    .where(
      and(
        eq(assistantChatEvents.user_id, userId),
        gte(assistantChatEvents.created_at, windowStart),
      ),
    )
    .orderBy(asc(assistantChatEvents.created_at));

  const events: QuotaUsageEvent[] = rows.map((row) => {
    const { tokens, contextTokens } = extractEventTokens(row, role);
    return {
      timestampMs: new Date(row.created_at).getTime(),
      tokens,
      contextTokens,
    };
  });

  return computeQuotaFromEvents({
    events,
    limit,
    nowMs,
    inFlightStartedAtMs: getInFlightStartedAt(userId, nowMs),
  });
}

export function formatCooldownDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.ceil(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  if (hours > 0) {
    return `${hours} jam ${minutes} menit`;
  }
  if (minutes > 0) {
    return `${minutes} menit ${seconds} detik`;
  }
  return `${seconds} detik`;
}

export function checkQuotaGate(quota: AssistantQuotaStatus): {
  allowed: boolean;
  reason?: "quota_exceeded" | "burst_cooldown" | "in_flight";
  message?: string;
} {
  if (quota.remaining <= 0 || quota.used_percent >= 100) {
    const waitLabel = formatCooldownDuration(quota.retry_after_seconds);
    return {
      allowed: false,
      reason: "quota_exceeded",
      message: `Kuota pemakaian AI akun Anda sudah mencapai 100% dalam jendela ${quota.window_hours} jam. Kuota akan pulih bertahap dalam ${waitLabel}.`,
    };
  }
  if (quota.in_flight) {
    return {
      allowed: false,
      reason: "in_flight",
      message: "Masih ada pertanyaan yang sedang diproses pada akun ini. Tunggu jawaban selesai sebelum mengirim pesan baru.",
    };
  }
  if (quota.burst_cooldown_seconds > 0) {
    return {
      allowed: false,
      reason: "burst_cooldown",
      message: `Pengiriman terlalu cepat. Tunggu ${quota.burst_cooldown_seconds} detik sebelum mengirim pesan berikutnya.`,
    };
  }
  return { allowed: true };
}
