import { describe, expect, it } from "bun:test";
import {
  acquireInFlightChatLock,
  BURST_COOLDOWN_MS,
  checkQuotaGate,
  computeQuotaFromEvents,
  computeQuotaFromTimestamps,
  computeTurnTokenUsage,
  DEFAULT_ADMIN_TOKEN_QUOTA_5H,
  DEFAULT_MITRA_TOKEN_QUOTA_5H,
  QUOTA_WINDOW_MS,
  releaseInFlightChatLock,
  resolveQuotaLimit,
} from "./quota";

describe("assistant per-user 5-hour token-based quota & rate limit", () => {
  it("resolves default 5-hour token budgets per role", () => {
    expect(resolveQuotaLimit("admin")).toBe(DEFAULT_ADMIN_TOKEN_QUOTA_5H);
    expect(resolveQuotaLimit("mitra")).toBe(DEFAULT_MITRA_TOKEN_QUOTA_5H);
  });

  it("charges proportionally more tokens for long context, heavy summaries, and accumulated session history", () => {
    const shortTurn = computeTurnTokenUsage({
      systemPromptChars: 4_000,
      historyChars: 0,
      userMessageChars: 30,
      replyChars: 200,
      usedLlm: true,
      sessionTurnCount: 0,
    });

    const heavySummaryTurn = computeTurnTokenUsage({
      systemPromptChars: 28_000,
      historyChars: 6_000,
      userMessageChars: 120,
      replyChars: 4_000,
      usedLlm: true,
      sessionTurnCount: 4,
    });

    expect(heavySummaryTurn.weighted_tokens).toBeGreaterThan(shortTurn.weighted_tokens * 5);
    expect(heavySummaryTurn.context_tokens).toBeGreaterThan(0);

    // Provider-reported reasoning/completion tokens are also accounted for
    const reasoningTurn = computeTurnTokenUsage({
      systemPromptChars: 24_000,
      historyChars: 2_000,
      userMessageChars: 90,
      replyChars: 1_600,
      usedLlm: true,
      sessionTurnCount: 2,
      providerUsage: {
        prompt_tokens: 7_000,
        completion_tokens: 2_500,
        total_tokens: 9_500,
        source: "provider",
      },
    });
    expect(reasoningTurn.source).toBe("provider");
    expect(reasoningTurn.completion_tokens).toBe(2_500);
    expect(reasoningTurn.weighted_tokens).toBeGreaterThan(11_000);
  });

  it("computes rolling 5-hour token percentage (0%..100%) and ignores expired events", () => {
    const now = Date.UTC(2026, 11, 1, 15, 0, 0);
    const oldest = now - 2 * 60 * 60 * 1000;
    const second = now - 1 * 60 * 60 * 1000;
    const expired = now - QUOTA_WINDOW_MS - 10_000;

    const quota = computeQuotaFromEvents({
      events: [
        { timestampMs: expired, tokens: 90_000, contextTokens: 5_000 },
        { timestampMs: oldest, tokens: 25_000, contextTokens: 2_000 },
        { timestampMs: second, tokens: 50_000, contextTokens: 4_000 },
      ],
      limit: 250_000,
      nowMs: now,
    });

    expect(quota.used).toBe(75_000);
    expect(quota.remaining).toBe(175_000);
    expect(quota.used_percent).toBe(30);
    expect(quota.remaining_percent).toBe(70);
    expect(quota.context_tokens).toBe(6_000);
    expect(quota.message_count).toBe(2);
    expect(quota.window_hours).toBe(5);
    expect(quota.reset_at).toBe(new Date(oldest + QUOTA_WINDOW_MS).toISOString());
    expect(quota.burst_cooldown_seconds).toBe(0);
    expect(checkQuotaGate(quota).allowed).toBe(true);
  });

  it("blocks when 5-hour token quota reaches 100% and reports cooldown duration", () => {
    const now = Date.UTC(2026, 11, 1, 15, 0, 0);
    const quota = computeQuotaFromEvents({
      events: [
        { timestampMs: now - 30 * 60_000, tokens: 60_000 },
        { timestampMs: now - 10 * 60_000, tokens: 45_000 },
      ],
      limit: 100_000,
      nowMs: now,
    });

    expect(quota.used_percent).toBe(100);
    expect(quota.remaining_percent).toBe(0);
    expect(quota.remaining).toBe(0);
    expect(quota.retry_after_seconds).toBeGreaterThan(4 * 3600);

    const gate = checkQuotaGate(quota);
    expect(gate.allowed).toBe(false);
    expect(gate.reason).toBe("quota_exceeded");
    expect(gate.message).toContain("100%");
  });

  it("enforces short burst cooldown between consecutive messages", () => {
    const now = Date.UTC(2026, 11, 1, 15, 0, 0);
    const quota = computeQuotaFromTimestamps({
      timestampsMs: [now - 1_200],
      limit: 50,
      nowMs: now,
    });

    expect(quota.burst_cooldown_seconds).toBe(Math.ceil((BURST_COOLDOWN_MS - 1_200) / 1000));
    const gate = checkQuotaGate(quota);
    expect(gate.allowed).toBe(false);
    expect(gate.reason).toBe("burst_cooldown");
  });

  it("guards against concurrent in-flight requests for the same user", () => {
    const userId = "00000000-0000-4000-8000-000000000099";
    releaseInFlightChatLock(userId);
    expect(acquireInFlightChatLock(userId, 1000)).toBe(true);
    expect(acquireInFlightChatLock(userId, 2000)).toBe(false);
    releaseInFlightChatLock(userId);
    expect(acquireInFlightChatLock(userId, 3000)).toBe(true);
    releaseInFlightChatLock(userId);
  });
});
