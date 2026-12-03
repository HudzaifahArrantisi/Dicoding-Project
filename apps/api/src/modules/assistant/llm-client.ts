import { currentWorkersAi, type WorkersAiBinding } from "../../db/client";

type LlmRequest = { systemPrompt: string; userMessage: string; timeoutMs?: number };
export type LlmCallStatus = "ok" | "timeout" | "error" | "disabled";
export type LlmProviderId = "tunnel" | "openrouter" | "cloudflare_ai";

export interface LlmTokenUsage {
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  source: "provider" | "estimated";
}

export interface AssistantAiStatus {
  active: boolean;
  llm_status: LlmCallStatus;
  model_name: string;
  latency_ms: number | null;
  endpoint_host: string | null;
  checked_at: string;
  message: string;
  provider_name?: LlmProviderId;
  active_providers?: LlmProviderId[];
}

export interface LlmProviderSummary {
  provider: LlmProviderId;
  model: string;
  endpointHost: string | null;
}

type TunnelProviderConfig = {
  id: "tunnel";
  endpoints: string[];
  model: string;
  apiKey: string;
};

type OpenRouterProviderConfig = {
  id: "openrouter";
  endpoint: string;
  models: string[];
  apiKey: string;
};

type CloudflareAiProviderConfig = {
  id: "cloudflare_ai";
  models: string[];
  binding?: WorkersAiBinding;
  endpoint?: string;
  apiToken?: string;
};

type LlmProviderConfig = TunnelProviderConfig | OpenRouterProviderConfig | CloudflareAiProviderConfig;

export const AI_UNAVAILABLE_REPLY =
  "Maaf, layanan AI sedang mengalami gangguan koneksi. Silakan tunggu hingga status model kembali aktif lalu kirim ulang pertanyaan Anda.";

const DEFAULT_OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";
const DEFAULT_OPENROUTER_MODEL = "openrouter/free";
const DEFAULT_CF_AI_MODELS = [
  "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
  "@cf/meta/llama-4-scout-17b-16e-instruct",
  "@cf/aisingapore/gemma-sea-lion-v4-27b-it",
];
const DEFAULT_COOLDOWN_MS = 60_000;

let lastLlmStatus: LlmCallStatus = "disabled";
let lastLlmUsage: LlmTokenUsage | null = null;
let lastLlmProvider: LlmProviderSummary | null = null;
let lastHealthSnapshot: { status: AssistantAiStatus; expiresAt: number } | null = null;
let rrCursor = 0;
const providerModelCursor = new Map<LlmProviderId, number>();
const providerCooldownUntil = new Map<LlmProviderId, number>();

export function resetLlmRouterState(): void {
  rrCursor = 0;
  providerModelCursor.clear();
  providerCooldownUntil.clear();
  lastLlmStatus = "disabled";
  lastLlmUsage = null;
  lastLlmProvider = null;
  lastHealthSnapshot = null;
}

export function getLastLlmStatus(): LlmCallStatus {
  return lastLlmStatus;
}

export function getLastLlmUsage(): LlmTokenUsage | null {
  return lastLlmUsage;
}

export function getLastLlmProvider(): LlmProviderSummary | null {
  return lastLlmProvider;
}

export function getConfiguredLlmModelName(): string {
  return (process.env.LLM_MODEL || "opn").trim() || "opn";
}

function extractEndpointHost(endpoint?: string | null): string | null {
  if (!endpoint) return null;
  try {
    return new URL(endpoint).host;
  } catch {
    return null;
  }
}

function configuredEndpoints(): string[] {
  return [process.env.LLM_BASE_URL, process.env.LLM_TUNNEL_URL]
    .filter((value): value is string => Boolean(value?.trim()))
    .map((value) => value.trim().replace(/\/+$/, ""))
    .filter((value, index, all) => all.indexOf(value) === index && /^https?:\/\//i.test(value));
}

function parseModelList(raw: string | undefined, fallback: string[]): string[] {
  const parsed = (raw || "")
    .split(/[,\n]/)
    .map((item) => item.trim())
    .filter((item, index, all) => Boolean(item) && all.indexOf(item) === index);
  return parsed.length > 0 ? parsed : fallback;
}

function rotateModelsForProvider(providerId: LlmProviderId, models: string[]): string[] {
  if (models.length <= 1) return models;
  const cursor = providerModelCursor.get(providerId) ?? 0;
  providerModelCursor.set(providerId, (cursor + 1) % 1_000_000);
  const start = cursor % models.length;
  return [...models.slice(start), ...models.slice(0, start)];
}

function configuredProviders(): LlmProviderConfig[] {
  if (process.env.LLM_ENABLED !== "true") return [];
  const providers: LlmProviderConfig[] = [];

  const tunnelEndpoints = configuredEndpoints();
  const tunnelApiKey = process.env.LLM_API_KEY?.trim();
  if (tunnelApiKey && tunnelEndpoints.length > 0) {
    providers.push({
      id: "tunnel",
      endpoints: tunnelEndpoints,
      model: getConfiguredLlmModelName(),
      apiKey: tunnelApiKey,
    });
  }

  const openRouterKey = process.env.OPENROUTER_API_KEY?.trim();
  if (openRouterKey) {
    const baseUrl = (process.env.OPENROUTER_BASE_URL?.trim() || DEFAULT_OPENROUTER_BASE_URL).replace(/\/+$/, "");
    if (/^https?:\/\//i.test(baseUrl)) {
      providers.push({
        id: "openrouter",
        endpoint: baseUrl,
        models: parseModelList(process.env.OPENROUTER_MODELS ?? process.env.OPENROUTER_MODEL, [DEFAULT_OPENROUTER_MODEL]),
        apiKey: openRouterKey,
      });
    }
  }

  if (process.env.CF_AI_ENABLED !== "false") {
    const cfModels = parseModelList(process.env.CF_AI_MODELS ?? process.env.CF_AI_MODEL, DEFAULT_CF_AI_MODELS);
    const workersAi = currentWorkersAi();
    const accountId = process.env.CF_AI_ACCOUNT_ID?.trim();
    const apiToken = process.env.CF_AI_API_TOKEN?.trim();
    if (workersAi) {
      providers.push({
        id: "cloudflare_ai",
        models: cfModels,
        binding: workersAi,
      });
    } else if (accountId && apiToken) {
      providers.push({
        id: "cloudflare_ai",
        models: cfModels,
        endpoint: `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1`,
        apiToken,
      });
    }
  }

  return providers;
}

function primaryModelOf(provider: LlmProviderConfig): string {
  return provider.id === "tunnel" ? provider.model : provider.models[0];
}

export function getLlmPoolSnapshot() {
  const now = Date.now();
  const providers = configuredProviders();
  return {
    strategy: providers.length > 1 ? "round_robin_failover" : "single_provider",
    cursor: rrCursor,
    providers: providers.map((p) => {
      const cooldownUntil = providerCooldownUntil.get(p.id) ?? 0;
      const models = p.id === "tunnel" ? [p.model] : p.models;
      return {
        id: p.id,
        model: models[0],
        models,
        endpoint_host:
          p.id === "tunnel"
            ? extractEndpointHost(p.endpoints[0])
            : p.id === "openrouter"
              ? extractEndpointHost(p.endpoint)
              : p.binding
                ? "workers-ai.cloudflare.internal"
                : extractEndpointHost(p.endpoint),
        in_cooldown: cooldownUntil > now,
        cooldown_remaining_ms: Math.max(0, cooldownUntil - now),
      };
    }),
    last_provider: lastLlmProvider,
  };
}

function providerHost(provider: LlmProviderConfig): string | null {
  if (provider.id === "tunnel") return extractEndpointHost(provider.endpoints[0]);
  if (provider.id === "openrouter") return extractEndpointHost(provider.endpoint);
  return provider.binding ? "workers-ai.cloudflare.internal" : extractEndpointHost(provider.endpoint);
}

function buildAiStatus(
  status: LlmCallStatus,
  options?: {
    latencyMs?: number | null;
    endpointHost?: string | null;
    detail?: string;
    modelName?: string;
    providerName?: LlmProviderId;
    activeProviders?: LlmProviderId[];
  },
): AssistantAiStatus {
  const modelName = options?.modelName ?? getConfiguredLlmModelName();
  const active = status === "ok";
  const latencyMs = options?.latencyMs ?? null;
  const endpointHost = options?.endpointHost ?? extractEndpointHost(configuredEndpoints()[0]);
  const message = options?.detail ?? (active
    ? `Model ${modelName} aktif${latencyMs !== null ? ` (${latencyMs} ms)` : ""}.`
    : status === "timeout"
      ? `Koneksi tunnel model ${modelName} timeout.`
      : status === "disabled"
        ? `Model ${modelName} belum diaktifkan pada server.`
        : `Koneksi tunnel model ${modelName} sedang terganggu.`);
  return {
    active,
    llm_status: status,
    model_name: modelName,
    latency_ms: latencyMs,
    endpoint_host: endpointHost,
    checked_at: new Date().toISOString(),
    message,
    ...(options?.providerName ? { provider_name: options.providerName } : {}),
    ...(options?.activeProviders ? { active_providers: options.activeProviders } : {}),
  };
}

function recordLlmStatus(
  status: LlmCallStatus,
  options?: {
    latencyMs?: number | null;
    endpointHost?: string | null;
    detail?: string;
    modelName?: string;
    providerName?: LlmProviderId;
    activeProviders?: LlmProviderId[];
  },
): void {
  lastLlmStatus = status;
  lastHealthSnapshot = {
    status: buildAiStatus(status, options),
    expiresAt: Date.now() + (status === "ok" ? 30_000 : 12_000),
  };
}

export function getCurrentAiStatusSnapshot(): AssistantAiStatus {
  if (lastHealthSnapshot) return lastHealthSnapshot.status;
  return buildAiStatus(lastLlmStatus);
}

function cooldownDurationMs(): number {
  const parsed = Number(process.env.LLM_PROVIDER_COOLDOWN_MS);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : DEFAULT_COOLDOWN_MS;
}

function markProviderFailure(id: LlmProviderId, multiProvider: boolean): void {
  if (!multiProvider) return;
  const ms = cooldownDurationMs();
  if (ms > 0) providerCooldownUntil.set(id, Date.now() + ms);
}

function clearProviderCooldown(id: LlmProviderId): void {
  providerCooldownUntil.delete(id);
}

function orderProvidersForTurn(providers: LlmProviderConfig[]): LlmProviderConfig[] {
  if (providers.length <= 1) return providers;
  const routingMode = (process.env.LLM_ROUTING_MODE || "round_robin").trim().toLowerCase();
  const rotated = routingMode === "priority"
    ? [...providers]
    : (() => {
        const start = rrCursor % providers.length;
        rrCursor = (rrCursor + 1) % 1_000_000;
        return [...providers.slice(start), ...providers.slice(0, start)];
      })();

  const now = Date.now();
  const ready: LlmProviderConfig[] = [];
  const cooling: LlmProviderConfig[] = [];
  for (const provider of rotated) {
    if ((providerCooldownUntil.get(provider.id) ?? 0) > now) cooling.push(provider);
    else ready.push(provider);
  }
  return [...ready, ...cooling];
}

async function probeChatCompletion(
  endpoint: string,
  modelName: string,
  apiKey: string,
  extraHeaders?: Record<string, string>,
): Promise<{
  ok: boolean;
  status: LlmCallStatus;
  latencyMs: number;
  detail?: string;
}> {
  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(`${endpoint}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
        ...extraHeaders,
      },
      body: JSON.stringify({
        model: modelName,
        messages: [{ role: "user", content: "ping" }],
        max_tokens: 1,
        temperature: 0,
        stream: false,
      }),
      signal: controller.signal,
    });
    const latencyMs = Date.now() - startedAt;
    if (response.ok) {
      return { ok: true, status: "ok", latencyMs };
    }
    return {
      ok: false,
      status: "error",
      latencyMs,
      detail: `Model ${modelName} merespons HTTP ${response.status}.`,
    };
  } catch (error) {
    const latencyMs = Date.now() - startedAt;
    const isTimeout = error instanceof Error && error.name === "AbortError";
    return {
      ok: false,
      status: isTimeout ? "timeout" : "error",
      latencyMs,
      detail: isTimeout ? "Tes koneksi model 9Router timeout." : "Tes koneksi model 9Router gagal terhubung.",
    };
  } finally {
    clearTimeout(timer);
  }
}

async function probeEndpoint(
  endpoint: string,
  modelName: string,
  apiKey: string,
  testModel = false,
  extraHeaders?: Record<string, string>,
): Promise<{
  ok: boolean;
  status: LlmCallStatus;
  latencyMs: number;
  detail?: string;
}> {
  if (testModel) {
    return probeChatCompletion(endpoint, modelName, apiKey, extraHeaders);
  }

  const startedAt = Date.now();
  const tryModels = async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const response = await fetch(`${endpoint}/models`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          Accept: "application/json",
          ...extraHeaders,
        },
        signal: controller.signal,
      });
      return { response, error: null as Error | null };
    } catch (error) {
      return { response: null as Response | null, error: error instanceof Error ? error : new Error("Error") };
    } finally {
      clearTimeout(timer);
    }
  };

  const modelsProbe = await tryModels();
  if (modelsProbe.response?.ok) {
    const latencyMs = Date.now() - startedAt;
    return { ok: true, status: "ok", latencyMs };
  }

  const shouldTestCompletion =
    modelsProbe.response && [404, 405, 501].includes(modelsProbe.response.status);

  if (shouldTestCompletion) {
    return probeChatCompletion(endpoint, modelName, apiKey, extraHeaders);
  }

  const latencyMs = Date.now() - startedAt;
  if (modelsProbe.response) {
    return {
      ok: false,
      status: "error",
      latencyMs,
      detail: `Tunnel 9Router merespons HTTP ${modelsProbe.response.status}.`,
    };
  }
  const isTimeout = modelsProbe.error?.name === "AbortError";
  return {
    ok: false,
    status: isTimeout ? "timeout" : "error",
    latencyMs,
    detail: isTimeout ? "Koneksi tunnel 9Router timeout." : "Gagal terhubung ke tunnel 9Router.",
  };
}

export async function checkLlmHealth(force = false, testModel = false): Promise<AssistantAiStatus> {
  if (!force && lastHealthSnapshot && Date.now() < lastHealthSnapshot.expiresAt) {
    return lastHealthSnapshot.status;
  }
  const providers = configuredProviders();
  if (!providers.length) {
    recordLlmStatus("disabled");
    return lastHealthSnapshot!.status;
  }

  const activeProviders = providers.map((p) => p.id);
  let latestFailure: {
    status: LlmCallStatus;
    latencyMs: number;
    endpointHost: string | null;
    modelName: string;
    providerName: LlmProviderId;
    detail?: string;
  } = {
    status: "error",
    latencyMs: 0,
    endpointHost: providerHost(providers[0]),
    modelName: primaryModelOf(providers[0]),
    providerName: providers[0].id,
  };

  for (const provider of providers) {
    if (provider.id === "tunnel") {
      for (const endpoint of provider.endpoints) {
        const endpointHost = extractEndpointHost(endpoint);
        const probe = await probeEndpoint(endpoint, provider.model, provider.apiKey, testModel);
        if (probe.ok) {
          recordLlmStatus("ok", {
            latencyMs: probe.latencyMs,
            endpointHost,
            modelName: provider.model,
            providerName: provider.id,
            activeProviders,
          });
          return lastHealthSnapshot!.status;
        }
        latestFailure = {
          status: probe.status,
          latencyMs: probe.latencyMs,
          endpointHost,
          modelName: provider.model,
          providerName: provider.id,
          detail: probe.detail,
        };
      }
      continue;
    }

    if (provider.id === "openrouter") {
      const endpointHost = extractEndpointHost(provider.endpoint);
      const modelName = provider.models[0];
      const probe = await probeEndpoint(provider.endpoint, modelName, provider.apiKey, testModel, {
        "HTTP-Referer": "https://daisuki.my.id",
        "X-Title": "Daisuki Inventory",
      });
      if (probe.ok) {
        recordLlmStatus("ok", {
          latencyMs: probe.latencyMs,
          endpointHost,
          modelName,
          providerName: provider.id,
          activeProviders,
        });
        return lastHealthSnapshot!.status;
      }
      latestFailure = {
        status: probe.status,
        latencyMs: probe.latencyMs,
        endpointHost,
        modelName,
        providerName: provider.id,
        detail: probe.detail,
      };
      continue;
    }

    // Cloudflare Workers AI
    const cfPrimaryModel = provider.models[0];
    if (provider.binding) {
      if (!testModel) {
        recordLlmStatus("ok", {
          latencyMs: 0,
          endpointHost: "workers-ai.cloudflare.internal",
          modelName: cfPrimaryModel,
          providerName: provider.id,
          activeProviders,
        });
        return lastHealthSnapshot!.status;
      }
      for (const cfModel of provider.models) {
        const startedAt = Date.now();
        try {
          const raw = await provider.binding.run(cfModel, {
            messages: [{ role: "user", content: "ping" }],
            max_tokens: 1,
            temperature: 0,
          });
          const parsed = parseWorkersAiResult(raw);
          if (parsed.content) {
            recordLlmStatus("ok", {
              latencyMs: Date.now() - startedAt,
              endpointHost: "workers-ai.cloudflare.internal",
              modelName: cfModel,
              providerName: provider.id,
              activeProviders,
            });
            return lastHealthSnapshot!.status;
          }
        } catch (error) {
          latestFailure = {
            status: "error",
            latencyMs: Date.now() - startedAt,
            endpointHost: "workers-ai.cloudflare.internal",
            modelName: cfModel,
            providerName: provider.id,
            detail: error instanceof Error ? error.message : "Cloudflare AI gagal dihubungi.",
          };
        }
      }
      continue;
    }

    if (provider.endpoint && provider.apiToken) {
      const endpointHost = extractEndpointHost(provider.endpoint);
      const probe = await probeChatCompletion(provider.endpoint, cfPrimaryModel, provider.apiToken);
      if (probe.ok) {
        recordLlmStatus("ok", {
          latencyMs: probe.latencyMs,
          endpointHost,
          modelName: cfPrimaryModel,
          providerName: provider.id,
          activeProviders,
        });
        return lastHealthSnapshot!.status;
      }
      latestFailure = {
        status: probe.status,
        latencyMs: probe.latencyMs,
        endpointHost,
        modelName: cfPrimaryModel,
        providerName: provider.id,
        detail: probe.detail,
      };
    }
  }

  recordLlmStatus(latestFailure.status, {
    latencyMs: latestFailure.latencyMs,
    endpointHost: latestFailure.endpointHost,
    modelName: latestFailure.modelName,
    providerName: latestFailure.providerName,
    activeProviders,
    detail: latestFailure.detail,
  });
  return lastHealthSnapshot!.status;
}

function parseUsage(raw: unknown): LlmTokenUsage | null {
  if (!raw || typeof raw !== "object") return null;
  const u = raw as Record<string, unknown>;
  const prompt = Number(u.prompt_tokens ?? u.input_tokens ?? 0);
  const completion = Number(u.completion_tokens ?? u.output_tokens ?? 0);
  const total = Number(u.total_tokens ?? prompt + completion);
  if (!Number.isFinite(total) || total <= 0) return null;
  return {
    prompt_tokens: Number.isFinite(prompt) && prompt > 0 ? Math.trunc(prompt) : 0,
    completion_tokens: Number.isFinite(completion) && completion > 0 ? Math.trunc(completion) : 0,
    total_tokens: Math.trunc(total),
    source: "provider",
  };
}

function parseWorkersAiResult(raw: unknown): { content: string | null; usage: LlmTokenUsage | null } {
  if (typeof raw === "string") {
    return readReply(raw);
  }
  if (!raw || typeof raw !== "object") return { content: null, usage: null };
  const obj = raw as {
    response?: unknown;
    choices?: Array<{ message?: { content?: unknown; reasoning_content?: unknown } }>;
    usage?: unknown;
  };
  if (typeof obj.response === "string" && obj.response.trim()) {
    return { content: obj.response.trim(), usage: parseUsage(obj.usage) };
  }
  const msg = obj.choices?.[0]?.message;
  const content = typeof msg?.content === "string" && msg.content.trim()
    ? msg.content.trim()
    : typeof msg?.reasoning_content === "string"
      ? msg.reasoning_content.trim()
      : "";
  return { content: content || null, usage: parseUsage(obj.usage) };
}

function readReply(raw: string): { content: string | null; usage: LlmTokenUsage | null } {
  if (raw.trimStart().startsWith("{")) {
    const payload = JSON.parse(raw) as {
      response?: unknown;
      choices?: Array<{ message?: { content?: unknown; reasoning_content?: unknown } }>;
      usage?: unknown;
    };
    if (typeof payload.response === "string" && payload.response.trim()) {
      return { content: payload.response.trim(), usage: parseUsage(payload.usage) };
    }
    const msg = payload.choices?.[0]?.message;
    const content = typeof msg?.content === "string" && msg.content.trim()
      ? msg.content.trim()
      : typeof msg?.reasoning_content === "string"
        ? msg.reasoning_content.trim()
        : "";
    return { content: content || null, usage: parseUsage(payload.usage) };
  }
  let content = "";
  let usage: LlmTokenUsage | null = null;
  for (const line of raw.split(/\r?\n/)) {
    if (!line.startsWith("data: ") || line === "data: [DONE]") continue;
    try {
      const chunk = JSON.parse(line.slice(6)) as {
        choices?: Array<{ delta?: { content?: unknown }; message?: { content?: unknown } }>;
        usage?: unknown;
      };
      const part = chunk.choices?.[0]?.delta?.content ?? chunk.choices?.[0]?.message?.content;
      if (typeof part === "string") content += part;
      const chunkUsage = parseUsage(chunk.usage);
      if (chunkUsage) usage = chunkUsage;
    } catch {
      // Abaikan baris komentar SSE atau chunk parsial non-JSON
    }
  }
  return { content: content.trim() || null, usage };
}

async function callOpenAiCompatibleEndpoint(params: {
  endpoint: string;
  apiKey: string;
  model: string;
  systemPrompt: string;
  userMessage: string;
  optionalMaxTokens: { max_tokens?: number };
  attemptTimeout: number;
  stream: boolean;
  extraHeaders?: Record<string, string>;
}): Promise<{ content: string; usage: LlmTokenUsage | null }> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const request = (async () => {
      const response = await fetch(`${params.endpoint}/chat/completions`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${params.apiKey}`,
          "Content-Type": "application/json",
          Accept: params.stream ? "text/event-stream, application/json" : "application/json",
          ...params.extraHeaders,
        },
        body: JSON.stringify({
          model: params.model,
          messages: [
            { role: "system", content: params.systemPrompt },
            { role: "user", content: params.userMessage },
          ],
          temperature: 0.2,
          ...params.optionalMaxTokens,
          stream: params.stream,
        }),
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`LLM HTTP ${response.status}`);
      const parsed = readReply(await response.text());
      if (!parsed.content) throw new Error("LLM response kosong");
      return { content: parsed.content, usage: parsed.usage };
    })();
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error("LLM timeout"));
      }, params.attemptTimeout);
    });
    return await Promise.race([request, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function callWorkersAiBinding(params: {
  binding: WorkersAiBinding;
  model: string;
  systemPrompt: string;
  userMessage: string;
  optionalMaxTokens: { max_tokens?: number };
  attemptTimeout: number;
}): Promise<{ content: string; usage: LlmTokenUsage | null }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const request = (async () => {
      const raw = await params.binding.run(params.model, {
        messages: [
          { role: "system", content: params.systemPrompt },
          { role: "user", content: params.userMessage },
        ],
        temperature: 0.2,
        ...params.optionalMaxTokens,
      });
      const parsed = parseWorkersAiResult(raw);
      if (!parsed.content) throw new Error("Cloudflare AI response kosong");
      return { content: parsed.content, usage: parsed.usage };
    })();
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("LLM timeout")), params.attemptTimeout);
    });
    return await Promise.race([request, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function generateLlmReply({ systemPrompt, userMessage, timeoutMs }: LlmRequest): Promise<string | null> {
  lastLlmUsage = null;
  lastLlmProvider = null;

  const providers = configuredProviders();
  if (!providers.length) {
    recordLlmStatus("disabled");
    return null;
  }

  const configuredTimeout = Math.min(120_000, Math.max(1, Number(process.env.LLM_TIMEOUT_MS) || 90_000));
  const timeout = timeoutMs === undefined ? configuredTimeout : Math.min(configuredTimeout, Math.max(1, timeoutMs));
  const configuredMaxTokens = Number(process.env.LLM_MAX_TOKENS);
  const optionalMaxTokens = Number.isFinite(configuredMaxTokens) && configuredMaxTokens > 0
    ? { max_tokens: Math.trunc(configuredMaxTokens) }
    : {};
  const deadline = Date.now() + timeout;
  const multiProvider = providers.length > 1;
  const activeProviders = providers.map((p) => p.id);
  const ordered = orderProvidersForTurn(providers);
  const providerTimeoutDefault = Math.max(1, Number(process.env.LLM_PROVIDER_TIMEOUT_MS) || 35_000);

  for (const provider of ordered) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      recordLlmStatus("timeout", { activeProviders });
      break;
    }

    if (provider.id === "tunnel") {
      let tunnelSucceeded = false;
      for (const [index, endpoint] of provider.endpoints.entries()) {
        const innerRemaining = deadline - Date.now();
        if (innerRemaining <= 0) {
          recordLlmStatus("timeout", { activeProviders });
          break;
        }
        const localTimeout = Math.max(1, Number(process.env.LLM_LOCAL_TIMEOUT_MS) || 60_000);
        const tunnelTimeout = Math.max(1, Number(process.env.LLM_TUNNEL_TIMEOUT_MS) || 45_000);
        const attemptTimeout = Math.min(
          innerRemaining,
          index === 0 && provider.endpoints.length > 1
            ? localTimeout
            : index > 0
              ? tunnelTimeout
              : multiProvider
                ? providerTimeoutDefault
                : innerRemaining,
        );
        const attemptStartedAt = Date.now();
        try {
          const parsed = await callOpenAiCompatibleEndpoint({
            endpoint,
            apiKey: provider.apiKey,
            model: provider.model,
            systemPrompt,
            userMessage,
            optionalMaxTokens,
            attemptTimeout,
            stream: true,
          });
          clearProviderCooldown(provider.id);
          lastLlmUsage = parsed.usage;
          const endpointHost = extractEndpointHost(endpoint);
          lastLlmProvider = { provider: provider.id, model: provider.model, endpointHost };
          recordLlmStatus("ok", {
            latencyMs: Date.now() - attemptStartedAt,
            endpointHost,
            modelName: provider.model,
            providerName: provider.id,
            activeProviders,
          });
          tunnelSucceeded = true;
          return parsed.content;
        } catch (error) {
          console.warn(
            `[ASSISTANT] LLM tunnel endpoint ${index + 1} gagal:`,
            error instanceof Error ? error.message : "Error",
          );
          if (error instanceof Error && error.message === "LLM timeout") {
            recordLlmStatus("timeout", {
              endpointHost: extractEndpointHost(endpoint),
              modelName: provider.model,
              providerName: provider.id,
              activeProviders,
            });
            continue;
          }
          recordLlmStatus("error", {
            endpointHost: extractEndpointHost(endpoint),
            modelName: provider.model,
            providerName: provider.id,
            activeProviders,
          });
        }
      }
      if (!tunnelSucceeded) {
        markProviderFailure(provider.id, multiProvider);
      }
      continue;
    }

    if (provider.id === "openrouter") {
      const endpointHost = extractEndpointHost(provider.endpoint);
      const candidateModels = rotateModelsForProvider(provider.id, provider.models);
      let openRouterSucceeded = false;
      for (const modelName of candidateModels) {
        const innerRemaining = deadline - Date.now();
        if (innerRemaining <= 0) {
          recordLlmStatus("timeout", { activeProviders });
          break;
        }
        const attemptTimeout = Math.min(innerRemaining, multiProvider ? providerTimeoutDefault : innerRemaining);
        const attemptStartedAt = Date.now();
        try {
          const parsed = await callOpenAiCompatibleEndpoint({
            endpoint: provider.endpoint,
            apiKey: provider.apiKey,
            model: modelName,
            systemPrompt,
            userMessage,
            optionalMaxTokens,
            attemptTimeout,
            stream: false,
            extraHeaders: {
              "HTTP-Referer": "https://daisuki.my.id",
              "X-Title": "Daisuki Inventory",
            },
          });
          clearProviderCooldown(provider.id);
          lastLlmUsage = parsed.usage;
          lastLlmProvider = { provider: provider.id, model: modelName, endpointHost };
          recordLlmStatus("ok", {
            latencyMs: Date.now() - attemptStartedAt,
            endpointHost,
            modelName,
            providerName: provider.id,
            activeProviders,
          });
          openRouterSucceeded = true;
          return parsed.content;
        } catch (error) {
          console.warn(
            `[ASSISTANT] LLM OpenRouter (${modelName}) gagal:`,
            error instanceof Error ? error.message : "Error",
          );
          recordLlmStatus(error instanceof Error && error.message === "LLM timeout" ? "timeout" : "error", {
            endpointHost,
            modelName,
            providerName: provider.id,
            activeProviders,
          });
        }
      }
      if (!openRouterSucceeded) {
        markProviderFailure(provider.id, multiProvider);
      }
      continue;
    }

    // Cloudflare Workers AI (rotasi multi-model + failover antar model CF)
    const endpointHost = providerHost(provider);
    const cfCandidateModels = rotateModelsForProvider(provider.id, provider.models);
    let cfSucceeded = false;
    for (const modelName of cfCandidateModels) {
      const innerRemaining = deadline - Date.now();
      if (innerRemaining <= 0) {
        recordLlmStatus("timeout", { activeProviders });
        break;
      }
      const attemptTimeout = Math.min(innerRemaining, multiProvider ? providerTimeoutDefault : innerRemaining);
      const attemptStartedAt = Date.now();
      try {
        const parsed = provider.binding
          ? await callWorkersAiBinding({
              binding: provider.binding,
              model: modelName,
              systemPrompt,
              userMessage,
              optionalMaxTokens,
              attemptTimeout,
            })
          : await callOpenAiCompatibleEndpoint({
              endpoint: provider.endpoint!,
              apiKey: provider.apiToken!,
              model: modelName,
              systemPrompt,
              userMessage,
              optionalMaxTokens,
              attemptTimeout,
              stream: false,
            });
        clearProviderCooldown(provider.id);
        lastLlmUsage = parsed.usage;
        lastLlmProvider = { provider: provider.id, model: modelName, endpointHost };
        recordLlmStatus("ok", {
          latencyMs: Date.now() - attemptStartedAt,
          endpointHost,
          modelName,
          providerName: provider.id,
          activeProviders,
        });
        cfSucceeded = true;
        return parsed.content;
      } catch (error) {
        console.warn(
          `[ASSISTANT] LLM Cloudflare AI (${modelName}) gagal:`,
          error instanceof Error ? error.message : "Error",
        );
        recordLlmStatus(error instanceof Error && error.message === "LLM timeout" ? "timeout" : "error", {
          endpointHost,
          modelName,
          providerName: provider.id,
          activeProviders,
        });
      }
    }
    if (!cfSucceeded) {
      markProviderFailure(provider.id, multiProvider);
    }
  }

  return null;
}
