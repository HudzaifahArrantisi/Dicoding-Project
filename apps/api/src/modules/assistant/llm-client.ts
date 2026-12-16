import { currentModelKv, currentWaitUntil, currentWorkersAi, type WorkersAiBinding } from "../../db/client";

type LlmRequest = {
  systemPrompt: string;
  userMessage: string;
  timeoutMs?: number;
  modelChoice?: string;
  onStatus?: (stage: string, label: string) => void;
};
export type LlmCallStatus = "ok" | "timeout" | "error" | "disabled";
export type LlmProviderId = "tunnel" | "openrouter" | "cloudflare_ai";
export type LlmRoutingChoiceMode = "default" | "round_robin" | "orchestrator" | "provider" | "model";

export interface LlmModelOption {
  id: string;
  label: string;
  description: string;
  mode: LlmRoutingChoiceMode;
  provider?: LlmProviderId;
  model?: string;
  group: "mode" | "daisuki" | "openrouter" | "cloudflare";
}

export interface LlmProviderCatalogGroup {
  id: LlmProviderId;
  group: "daisuki" | "openrouter" | "cloudflare";
  name: string;
  description: string;
  available: boolean;
  models: LlmModelOption[];
}

export interface LlmModelCatalog {
  modes: LlmModelOption[];
  providers: LlmProviderCatalogGroup[];
  fetched_at: string;
}

export interface LlmTokenUsage {
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  source: "provider" | "estimated";
}

export interface TunnelHealthStatus {
  active: boolean;
  llm_status: LlmCallStatus;
  latency_ms: number | null;
  endpoint_host: string | null;
  checked_at: string;
  message: string;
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
  routing_mode?: "default" | "round_robin" | "orchestrator" | "direct";
  orchestrator_providers?: LlmProviderId[];
  model_options?: LlmModelOption[];
  tunnel_status?: TunnelHealthStatus;
}

export interface LlmProviderSummary {
  provider: LlmProviderId;
  model: string;
  endpointHost: string | null;
  mode?: "default" | "round_robin" | "orchestrator" | "direct";
  contributors?: Array<{ provider: LlmProviderId; model: string; role?: "planner" | "executor" }>;
}

type TunnelProviderConfig = {
  id: "tunnel";
  endpoints: string[];
  model: string;
  models: string[];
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
  "Maaf, layanan AI kami sedang mengalami gangguan sistem, coba lagi nanti";

const DEFAULT_OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";
const DEFAULT_OPENROUTER_MODEL = "openrouter/free";
const DEFAULT_CF_AI_MODELS = [
  "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
  "@cf/meta/llama-4-scout-17b-16e-instruct",
  "@cf/aisingapore/gemma-sea-lion-v4-27b-it",
];
const CURATED_CF_AI_FREE_MODELS: Array<{ id: string; desc: string }> = [
  { id: "@cf/meta/llama-3.3-70b-instruct-fp8-fast", desc: "Meta Llama 3.3 70B FP8 cepat & akurat untuk analisis data." },
  { id: "@cf/meta/llama-4-scout-17b-16e-instruct", desc: "Meta Llama 4 Scout 17B MoE responsif & modern." },
  { id: "@cf/aisingapore/gemma-sea-lion-v4-27b-it", desc: "Gemma SEA-LION 27B khusus bahasa Asia Tenggara & Indonesia." },
  { id: "@cf/meta/llama-3.1-8b-instruct", desc: "Meta Llama 3.1 8B ringan & sangat hemat Neurons." },
  { id: "@cf/meta/llama-3.2-3b-instruct", desc: "Meta Llama 3.2 3B ultra-ringan untuk jawaban cepat." },
  { id: "@cf/qwen/qwen2.5-coder-32b-instruct", desc: "Qwen 2.5 32B kuat untuk logika terstruktur & tabel." },
];
const DEFAULT_COOLDOWN_MS = 60_000;
const CATALOG_CACHE_TTL_MS = 10 * 60_000;
const DEFAULT_TUNNEL_MAX_CONCURRENCY = 4;
const KV_COOLDOWN_PREFIX = "llm_cooldown:";

let lastLlmStatus: LlmCallStatus = "disabled";
let lastLlmUsage: LlmTokenUsage | null = null;
let lastLlmProvider: LlmProviderSummary | null = null;
let lastHealthSnapshot: { status: AssistantAiStatus; expiresAt: number } | null = null;
let lastTunnelHealthSnapshot: { status: TunnelHealthStatus; expiresAt: number } | null = null;
let cachedCatalog: { catalog: LlmModelCatalog; expiresAt: number } | null = null;
let rrCursor = 0;
let activeTunnelRequests = 0;
const providerModelCursor = new Map<LlmProviderId, number>();
const providerCooldownUntil = new Map<LlmProviderId, number>();

export function resetLlmRouterState(): void {
  rrCursor = 0;
  activeTunnelRequests = 0;
  providerModelCursor.clear();
  providerCooldownUntil.clear();
  lastLlmStatus = "disabled";
  lastLlmUsage = null;
  lastLlmProvider = null;
  lastHealthSnapshot = null;
  lastTunnelHealthSnapshot = null;
  cachedCatalog = null;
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

export function getConfiguredLlmModels(): string[] {
  return parseModelList(process.env.LLM_MODELS ?? process.env.LLM_MODEL, ["opn"]);
}

export function getConfiguredLlmModelName(): string {
  return getConfiguredLlmModels()[0] ?? "opn";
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

function configuredAiGatewayUrl(): string | null {
  const raw = process.env.CF_AI_GATEWAY_URL?.trim().replace(/\/+$/, "");
  return raw && /^https?:\/\//i.test(raw) ? raw : null;
}

function configuredProviders(): LlmProviderConfig[] {
  if (process.env.LLM_ENABLED !== "true") return [];
  const providers: LlmProviderConfig[] = [];
  const gatewayUrl = configuredAiGatewayUrl();

  const tunnelEndpoints = configuredEndpoints();
  const tunnelApiKey = process.env.LLM_API_KEY?.trim();
  if (tunnelApiKey && tunnelEndpoints.length > 0) {
    const tunnelModels = getConfiguredLlmModels();
    providers.push({
      id: "tunnel",
      endpoints: tunnelEndpoints,
      model: tunnelModels[0] ?? "opn",
      models: tunnelModels,
      apiKey: tunnelApiKey,
    });
  }

  const openRouterKey = process.env.OPENROUTER_API_KEY?.trim();
  if (openRouterKey) {
    const explicitOrUrl = process.env.OPENROUTER_BASE_URL?.trim();
    const baseUrl = (
      explicitOrUrl ||
      (gatewayUrl ? `${gatewayUrl}/openrouter` : DEFAULT_OPENROUTER_BASE_URL)
    ).replace(/\/+$/, "");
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
        endpoint: gatewayUrl
          ? `${gatewayUrl}/workers-ai/v1`
          : `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1`,
        apiToken,
      });
    }
  }

  return providers;
}

export function getRoutingModeOptions(hasMultipleProviders: boolean): LlmModelOption[] {
  const modes: LlmModelOption[] = [
    {
      id: "auto:default",
      label: "Default Model",
      description: "Menggunakan model utama Daisuki seperti biasa dengan failover otomatis.",
      mode: "default",
      group: "mode",
    },
    {
      id: "auto:round_robin",
      label: "Round-Robin (Bergantian)",
      description: "Memutar semua provider & model aktif secara bergantian dengan cooldown & failover.",
      mode: "round_robin",
      group: "mode",
    },
    {
      id: "auto:orchestrator",
      label: "Orchestrator (Plan + Eksekusi)",
      description: hasMultipleProviders
        ? "AI Planner menyusun rencana jawaban, lalu AI Executor mengeksekusi jawaban final terbaik."
        : "Menjalankan 2 tahap: AI Planner menyusun rencana lalu AI Executor menyusun jawaban final.",
      mode: "orchestrator",
      group: "mode",
    },
  ];
  return modes;
}

export function getConfiguredModelOptions(): LlmModelOption[] {
  const providers = configuredProviders();
  const options: LlmModelOption[] = [...getRoutingModeOptions(providers.length >= 2)];
  for (const provider of providers) {
    if (provider.id === "tunnel") {
      for (const model of provider.models) {
        options.push({
          id: `model:tunnel:${model}`,
          label: model,
          description: model === provider.model
            ? "Model utama server lokal Daisuki via Tunnel."
            : "Model server lokal Daisuki via Tunnel.",
          mode: "model",
          provider: "tunnel",
          model,
          group: "daisuki",
        });
      }
    } else if (provider.id === "openrouter") {
      for (const model of provider.models) {
        options.push({
          id: `model:openrouter:${model}`,
          label: model,
          description: "Model gratis via OpenRouter API.",
          mode: "model",
          provider: "openrouter",
          model,
          group: "openrouter",
        });
      }
    } else {
      const mergedCf = [...new Set([...provider.models, ...CURATED_CF_AI_FREE_MODELS.map((m) => m.id)])];
      for (const model of mergedCf) {
        const shortName = model.split("/").pop() ?? model;
        const curated = CURATED_CF_AI_FREE_MODELS.find((m) => m.id === model);
        options.push({
          id: `model:cloudflare_ai:${model}`,
          label: shortName,
          description: curated?.desc ?? "Inferensi edge cepat via Cloudflare Workers AI.",
          mode: "model",
          provider: "cloudflare_ai",
          model,
          group: "cloudflare",
        });
      }
    }
  }
  return options;
}

async function fetchJsonWithTimeout(url: string, headers: Record<string, string>, timeoutMs = 5_000): Promise<unknown | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { method: "GET", headers, signal: controller.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function discoverOpenRouterFreeModels(provider?: OpenRouterProviderConfig): Promise<LlmModelOption[]> {
  const configuredModels = provider?.models ?? parseModelList(
    process.env.OPENROUTER_MODELS ?? process.env.OPENROUTER_MODEL,
    ["~recursive/flint-latest:free", DEFAULT_OPENROUTER_MODEL],
  );
  const endpoint = provider?.endpoint ?? (process.env.OPENROUTER_BASE_URL?.trim() || DEFAULT_OPENROUTER_BASE_URL).replace(/\/+$/, "");

  const baseModels: LlmModelOption[] = configuredModels.map((model) => ({
    id: `model:openrouter:${model}`,
    label: model,
    description: model === "openrouter/free"
      ? "Router otomatis model gratis OpenRouter."
      : "Model gratis terkonfigurasi di OpenRouter.",
    mode: "model",
    provider: "openrouter",
    model,
    group: "openrouter",
  }));

  const headers: Record<string, string> = { Accept: "application/json" };
  if (provider?.apiKey) headers.Authorization = `Bearer ${provider.apiKey}`;

  const raw = await fetchJsonWithTimeout(`${endpoint}/models`, headers, 6_000);
  if (!raw || typeof raw !== "object" || !Array.isArray((raw as { data?: unknown }).data)) {
    return baseModels;
  }

  const seen = new Set(configuredModels);
  const discovered: LlmModelOption[] = [];
  for (const item of (raw as { data: Array<Record<string, unknown>> }).data) {
    const id = typeof item.id === "string" ? item.id.trim() : "";
    if (!id || seen.has(id)) continue;
    const pricing = item.pricing as { prompt?: string | number; completion?: string | number } | undefined;
    const isZeroCost =
      pricing !== undefined &&
      Number(pricing.prompt) === 0 &&
      Number(pricing.completion) === 0;
    const isFree = id.endsWith(":free") || id === "openrouter/free" || isZeroCost;
    if (!isFree) continue;
    seen.add(id);
    const displayName = typeof item.name === "string" && item.name.trim() ? item.name.trim() : id;
    discovered.push({
      id: `model:openrouter:${id}`,
      label: displayName.replace(/\s*\(free\)\s*$/i, ""),
      description: id,
      mode: "model",
      provider: "openrouter",
      model: id,
      group: "openrouter",
    });
    if (discovered.length >= 60) break;
  }

  return [...baseModels, ...discovered];
}

async function discoverTunnelModels(provider?: TunnelProviderConfig): Promise<LlmModelOption[]> {
  const configured = provider?.models ?? getConfiguredLlmModels();
  const primary = configured[0] ?? getConfiguredLlmModelName();
  const base: LlmModelOption[] = configured.map((model) => ({
    id: `model:tunnel:${model}`,
    label: model,
    description: model === primary
      ? "Model utama server lokal Daisuki via Tunnel."
      : "Model server lokal Daisuki via Tunnel.",
    mode: "model",
    provider: "tunnel",
    model,
    group: "daisuki",
  }));
  const endpoint = provider?.endpoints[0];
  if (!provider || !endpoint) return base;

  const raw = await fetchJsonWithTimeout(
    `${endpoint}/models`,
    {
      Authorization: `Bearer ${provider.apiKey}`,
      Accept: "application/json",
    },
    4_000,
  );
  if (!raw || typeof raw !== "object" || !Array.isArray((raw as { data?: unknown }).data)) {
    return base;
  }

  const seen = new Set(configured);
  const extra: LlmModelOption[] = [];
  for (const item of (raw as { data: Array<Record<string, unknown>> }).data) {
    const id = typeof item.id === "string" ? item.id.trim() : "";
    if (!id || seen.has(id)) continue;
    seen.add(id);
    extra.push({
      id: `model:tunnel:${id}`,
      label: id,
      description: "Model tersedia di server lokal Tunnel Daisuki.",
      mode: "model",
      provider: "tunnel",
      model: id,
      group: "daisuki",
    });
    if (extra.length >= 30) break;
  }
  return [...base, ...extra];
}

export async function getAvailableModelCatalog(forceRefresh = false): Promise<LlmModelCatalog> {
  if (!forceRefresh && cachedCatalog && Date.now() < cachedCatalog.expiresAt) {
    return cachedCatalog.catalog;
  }

  const providers = configuredProviders();
  const tunnelProvider = providers.find((p): p is TunnelProviderConfig => p.id === "tunnel");
  const openRouterProvider = providers.find((p): p is OpenRouterProviderConfig => p.id === "openrouter");
  const cfProvider = providers.find((p): p is CloudflareAiProviderConfig => p.id === "cloudflare_ai");

  const [tunnelModels, openRouterModels] = await Promise.all([
    discoverTunnelModels(tunnelProvider),
    discoverOpenRouterFreeModels(openRouterProvider),
  ]);

  const configuredCfModels = cfProvider?.models ?? parseModelList(
    process.env.CF_AI_MODELS ?? process.env.CF_AI_MODEL,
    DEFAULT_CF_AI_MODELS,
  );
  const cfModels: LlmModelOption[] = [...new Set([...configuredCfModels, ...CURATED_CF_AI_FREE_MODELS.map((m) => m.id)])].map((model) => {
    const shortName = model.split("/").pop() ?? model;
    const curated = CURATED_CF_AI_FREE_MODELS.find((m) => m.id === model);
    return {
      id: `model:cloudflare_ai:${model}`,
      label: shortName,
      description: curated?.desc ?? "Model gratis Cloudflare Workers AI.",
      mode: "model",
      provider: "cloudflare_ai",
      model,
      group: "cloudflare",
    };
  });

  const catalog: LlmModelCatalog = {
    modes: getRoutingModeOptions(providers.length >= 2),
    providers: [
      {
        id: "tunnel",
        group: "daisuki",
        name: "Daisuki AI (Tunnel)",
        description: "Server model lokal Daisuki via Tunnel",
        available: Boolean(tunnelProvider),
        models: tunnelModels,
      },
      {
        id: "cloudflare_ai",
        group: "cloudflare",
        name: "Cloudflare AI",
        description: "Model gratis Cloudflare Workers AI (Llama, Gemma, Qwen)",
        available: Boolean(cfProvider),
        models: cfModels,
      },
      {
        id: "openrouter",
        group: "openrouter",
        name: "OpenRouter (Free)",
        description: "Semua model :free aktif dari OpenRouter",
        available: Boolean(openRouterProvider),
        models: openRouterModels,
      },
    ],
    fetched_at: new Date().toISOString(),
  };

  cachedCatalog = { catalog, expiresAt: Date.now() + CATALOG_CACHE_TTL_MS };
  return catalog;
}

export function maxTunnelConcurrency(): number {
  const parsed = Number(process.env.LLM_TUNNEL_MAX_CONCURRENCY);
  return Number.isFinite(parsed) && parsed >= 1 ? Math.trunc(parsed) : DEFAULT_TUNNEL_MAX_CONCURRENCY;
}

export function getLlmPoolSnapshot() {
  const now = Date.now();
  const providers = configuredProviders();
  return {
    strategy: providers.length > 1 ? "round_robin_failover" : "single_provider",
    cursor: rrCursor,
    tunnel_concurrency: activeTunnelRequests,
    max_tunnel_concurrency: maxTunnelConcurrency(),
    ai_gateway_enabled: Boolean(configuredAiGatewayUrl() || process.env.CF_AI_GATEWAY_ID?.trim()),
    shared_kv_cooldown: Boolean(currentModelKv()?.put),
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

function primaryModelOf(provider: LlmProviderConfig): string {
  return provider.id === "tunnel" ? provider.model : provider.models[0];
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
    routingMode?: "default" | "round_robin" | "orchestrator" | "direct";
    orchestratorProviders?: LlmProviderId[];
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
    model_options: getConfiguredModelOptions(),
    ...(lastTunnelHealthSnapshot ? { tunnel_status: lastTunnelHealthSnapshot.status } : {}),
    ...(options?.providerName ? { provider_name: options.providerName } : {}),
    ...(options?.activeProviders ? { active_providers: options.activeProviders } : {}),
    ...(options?.routingMode ? { routing_mode: options.routingMode } : {}),
    ...(options?.orchestratorProviders ? { orchestrator_providers: options.orchestratorProviders } : {}),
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
    routingMode?: "default" | "round_robin" | "orchestrator" | "direct";
    orchestratorProviders?: LlmProviderId[];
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

function runNonBlockingKv(task: Promise<unknown> | undefined): void {
  if (!task) return;
  const safe = task.catch(() => undefined);
  const waitUntil = currentWaitUntil();
  if (waitUntil) waitUntil(safe);
}

function markProviderFailure(id: LlmProviderId, multiProvider: boolean): void {
  if (!multiProvider) return;
  const ms = cooldownDurationMs();
  if (ms <= 0) return;
  const until = Date.now() + ms;
  providerCooldownUntil.set(id, until);
  const kv = currentModelKv();
  if (kv?.put) {
    // Cloudflare KV mensyaratkan expirationTtl minimal 60 detik
    const ttlSeconds = Math.max(60, Math.ceil(ms / 1000));
    runNonBlockingKv(kv.put(`${KV_COOLDOWN_PREFIX}${id}`, JSON.stringify({ until }), { expirationTtl: ttlSeconds }));
  }
}

function clearProviderCooldown(id: LlmProviderId): void {
  const hadLocalCooldown = providerCooldownUntil.has(id);
  providerCooldownUntil.delete(id);
  if (hadLocalCooldown) {
    const kv = currentModelKv();
    if (kv?.delete) {
      runNonBlockingKv(kv.delete(`${KV_COOLDOWN_PREFIX}${id}`));
    }
  }
}

async function syncSharedCooldownFromKv(providers: LlmProviderConfig[]): Promise<void> {
  if (providers.length <= 1) return;
  const kv = currentModelKv();
  if (!kv) return;
  const now = Date.now();
  const pendingProviders = providers.filter((p) => (providerCooldownUntil.get(p.id) ?? 0) <= now);
  if (!pendingProviders.length) return;

  const syncTask = Promise.all(
    pendingProviders.map(async (p) => {
      try {
        const entry = (await kv.get(`${KV_COOLDOWN_PREFIX}${p.id}`, "json")) as { until?: unknown } | null;
        const until = typeof entry?.until === "number" ? entry.until : 0;
        if (until > Date.now()) {
          providerCooldownUntil.set(p.id, until);
        }
      } catch {
        // Abaikan kegagalan baca KV agar tidak memblokir chat
      }
    }),
  );
  const timeoutGuard = new Promise<void>((resolve) => setTimeout(resolve, 250));
  await Promise.race([syncTask, timeoutGuard]);
}

function sortCoolingLast(providers: LlmProviderConfig[]): LlmProviderConfig[] {
  if (providers.length <= 1) return providers;
  const now = Date.now();
  const ready: LlmProviderConfig[] = [];
  const cooling: LlmProviderConfig[] = [];
  for (const provider of providers) {
    if ((providerCooldownUntil.get(provider.id) ?? 0) > now) cooling.push(provider);
    else ready.push(provider);
  }
  return [...ready, ...cooling];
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

  return sortCoolingLast(rotated);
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

function recordTunnelHealth(status: TunnelHealthStatus): TunnelHealthStatus {
  lastTunnelHealthSnapshot = {
    status,
    expiresAt: Date.now() + (status.active ? 30_000 : 12_000),
  };
  return status;
}

export async function checkTunnelHealth(force = false, testModel = false): Promise<TunnelHealthStatus> {
  if (!force && lastTunnelHealthSnapshot && Date.now() < lastTunnelHealthSnapshot.expiresAt) {
    return lastTunnelHealthSnapshot.status;
  }
  const tunnelProvider = configuredProviders().find((p): p is TunnelProviderConfig => p.id === "tunnel");
  if (!tunnelProvider) {
    return recordTunnelHealth({
      active: false,
      llm_status: "disabled",
      latency_ms: null,
      endpoint_host: null,
      checked_at: new Date().toISOString(),
      message: "Tunnel Daisuki lokal belum dikonfigurasi.",
    });
  }

  let latestFailure: TunnelHealthStatus = {
    active: false,
    llm_status: "error",
    latency_ms: null,
    endpoint_host: extractEndpointHost(tunnelProvider.endpoints[0]),
    checked_at: new Date().toISOString(),
    message: "Tunnel Daisuki lokal sedang offline.",
  };

  for (const endpoint of tunnelProvider.endpoints) {
    const endpointHost = extractEndpointHost(endpoint);
    const probe = await probeEndpoint(endpoint, tunnelProvider.model, tunnelProvider.apiKey, testModel);
    if (probe.ok) {
      return recordTunnelHealth({
        active: true,
        llm_status: "ok",
        latency_ms: probe.latencyMs,
        endpoint_host: endpointHost,
        checked_at: new Date().toISOString(),
        message: `Tunnel Daisuki aktif (${probe.latencyMs} ms).`,
      });
    }
    latestFailure = {
      active: false,
      llm_status: probe.status,
      latency_ms: probe.latencyMs,
      endpoint_host: endpointHost,
      checked_at: new Date().toISOString(),
      message: probe.detail ?? "Tunnel Daisuki lokal tidak merespons.",
    };
  }

  return recordTunnelHealth(latestFailure);
}

export async function checkLlmHealth(
  force = false,
  testModel = false,
  modelChoice?: string,
): Promise<AssistantAiStatus> {
  const choice = parseModelChoice(modelChoice);
  const explicitTarget =
    choice.kind === "provider"
      ? choice
      : choice.kind === "orchestrator"
        ? (choice.executor ?? choice.planner)
        : undefined;
  const hasExplicitChoice = Boolean(explicitTarget);
  if (!force && !hasExplicitChoice && lastHealthSnapshot && Date.now() < lastHealthSnapshot.expiresAt) {
    return lastHealthSnapshot.status;
  }
  const providers = configuredProviders();
  if (!providers.length) {
    recordLlmStatus("disabled");
    return lastHealthSnapshot!.status;
  }

  const activeProviders = providers.map((p) => p.id);
  const targetProviders = explicitTarget
    ? prioritizeProviders(providers, explicitTarget.provider)
    : providers;

  // Jika user sedang menguji provider non-tunnel (mis. OpenRouter / CF AI), tetap cek status Tunnel lokal secara paralel
  const tunnelHealthPromise =
    explicitTarget && explicitTarget.provider !== "tunnel"
      ? checkTunnelHealth(force, false)
      : null;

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
    endpointHost: providerHost(targetProviders[0]),
    modelName: explicitTarget?.model || primaryModelOf(targetProviders[0]),
    providerName: targetProviders[0].id,
  };

  for (const [idx, provider] of targetProviders.entries()) {
    const preferredModel =
      explicitTarget && idx === 0 && provider.id === explicitTarget.provider
        ? explicitTarget.model
        : undefined;

    if (provider.id === "tunnel") {
      const modelName = preferredModel || provider.model;
      let tunnelLastErr: TunnelHealthStatus | null = null;
      for (const endpoint of provider.endpoints) {
        const endpointHost = extractEndpointHost(endpoint);
        const probe = await probeEndpoint(endpoint, modelName, provider.apiKey, testModel);
        if (probe.ok) {
          recordTunnelHealth({
            active: true,
            llm_status: "ok",
            latency_ms: probe.latencyMs,
            endpoint_host: endpointHost,
            checked_at: new Date().toISOString(),
            message: `Tunnel Daisuki aktif (${probe.latencyMs} ms).`,
          });
          recordLlmStatus("ok", {
            latencyMs: probe.latencyMs,
            endpointHost,
            modelName,
            providerName: provider.id,
            activeProviders,
          });
          return lastHealthSnapshot!.status;
        }
        tunnelLastErr = {
          active: false,
          llm_status: probe.status,
          latency_ms: probe.latencyMs,
          endpoint_host: endpointHost,
          checked_at: new Date().toISOString(),
          message: probe.detail ?? "Tunnel Daisuki lokal tidak merespons.",
        };
        latestFailure = {
          status: probe.status,
          latencyMs: probe.latencyMs,
          endpointHost,
          modelName,
          providerName: provider.id,
          detail: probe.detail,
        };
      }
      if (tunnelLastErr) recordTunnelHealth(tunnelLastErr);
      continue;
    }

    if (provider.id === "openrouter") {
      const endpointHost = extractEndpointHost(provider.endpoint);
      const modelName = preferredModel || provider.models[0];
      const probe = await probeEndpoint(provider.endpoint, modelName, provider.apiKey, testModel, {
        "HTTP-Referer": "https://daisuki.my.id",
        "X-Title": "Daisuki Inventory",
      });
      if (probe.ok) {
        if (tunnelHealthPromise) await tunnelHealthPromise;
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
    const cfModelsToProbe = preferredModel ? prioritizeModelList(provider.models, preferredModel) : provider.models;
    const cfPrimaryModel = cfModelsToProbe[0];
    if (provider.binding) {
      if (!testModel) {
        if (tunnelHealthPromise) await tunnelHealthPromise;
        recordLlmStatus("ok", {
          latencyMs: 0,
          endpointHost: "workers-ai.cloudflare.internal",
          modelName: cfPrimaryModel,
          providerName: provider.id,
          activeProviders,
        });
        return lastHealthSnapshot!.status;
      }
      for (const cfModel of cfModelsToProbe) {
        const startedAt = Date.now();
        try {
          const raw = await provider.binding.run(cfModel, {
            messages: [{ role: "user", content: "ping" }],
            max_tokens: 1,
            temperature: 0,
          });
          const parsed = parseWorkersAiResult(raw);
          if (parsed.content) {
            if (tunnelHealthPromise) await tunnelHealthPromise;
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
        if (tunnelHealthPromise) await tunnelHealthPromise;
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

  if (tunnelHealthPromise) await tunnelHealthPromise;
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
  const gatewayUrl = configuredAiGatewayUrl();
  const aigToken = process.env.CF_AIG_TOKEN?.trim();
  const gatewayHeaders: Record<string, string> =
    gatewayUrl && aigToken && params.endpoint.startsWith(gatewayUrl)
      ? { "cf-aig-authorization": `Bearer ${aigToken}` }
      : {};
  try {
    const request = (async () => {
      const response = await fetch(`${params.endpoint}/chat/completions`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${params.apiKey}`,
          "Content-Type": "application/json",
          Accept: params.stream ? "text/event-stream, application/json" : "application/json",
          ...gatewayHeaders,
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
  const gatewayId = process.env.CF_AI_GATEWAY_ID?.trim();
  try {
    const request = (async () => {
      const raw = await params.binding.run(
        params.model,
        {
          messages: [
            { role: "system", content: params.systemPrompt },
            { role: "user", content: params.userMessage },
          ],
          temperature: 0.2,
          ...params.optionalMaxTokens,
        },
        gatewayId ? { gateway: { id: gatewayId } } : undefined,
      );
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

type ProviderModelTarget = { provider: LlmProviderId; model?: string };

type ParsedModelChoice =
  | { kind: "default" }
  | { kind: "round_robin" }
  | { kind: "orchestrator"; planner?: ProviderModelTarget; executor?: ProviderModelTarget }
  | { kind: "provider"; provider: LlmProviderId; model?: string };

function parseProviderModelRef(raw: string): ProviderModelTarget | null {
  const trimmed = raw.trim();
  if (trimmed.startsWith("model:")) {
    const rest = trimmed.slice(6);
    const sep = rest.indexOf(":");
    if (sep > 0) {
      const provider = rest.slice(0, sep) as LlmProviderId;
      const model = rest.slice(sep + 1).trim();
      if (provider === "tunnel" || provider === "openrouter" || provider === "cloudflare_ai") {
        return { provider, model: model || undefined };
      }
    }
    return null;
  }
  if (trimmed.startsWith("provider:")) {
    const provider = trimmed.slice(9).trim() as LlmProviderId;
    if (provider === "tunnel" || provider === "openrouter" || provider === "cloudflare_ai") {
      return { provider };
    }
  }
  return null;
}

function parseModelChoice(choice?: string): ParsedModelChoice {
  const trimmed = choice?.trim();
  if (trimmed === "auto:default" || trimmed === "default") {
    return { kind: "default" };
  }
  if (!trimmed || trimmed === "auto:round_robin" || trimmed === "round_robin") {
    return { kind: "round_robin" };
  }
  if (trimmed === "auto:orchestrator" || trimmed === "orchestrator") {
    return { kind: "orchestrator" };
  }
  if (trimmed.startsWith("orchestrator:")) {
    const payload = trimmed.slice("orchestrator:".length);
    const [rawPlanner = "", rawExecutor = ""] = payload.split("|");
    const planner = rawPlanner ? parseProviderModelRef(rawPlanner) ?? undefined : undefined;
    const executor = rawExecutor ? parseProviderModelRef(rawExecutor) ?? undefined : undefined;
    return { kind: "orchestrator", planner, executor };
  }
  const direct = parseProviderModelRef(trimmed);
  if (direct) {
    return { kind: "provider", ...direct };
  }
  return { kind: "round_robin" };
}

function prioritizeProviders(
  providers: LlmProviderConfig[],
  preferred: LlmProviderId,
): LlmProviderConfig[] {
  const match = providers.find((p) => p.id === preferred);
  if (!match) return providers;
  return [match, ...providers.filter((p) => p.id !== preferred)];
}

function prioritizeModelList(models: string[], preferred?: string): string[] {
  if (!preferred) return models;
  if (models.includes(preferred)) {
    return [preferred, ...models.filter((m) => m !== preferred)];
  }
  return [preferred, ...models];
}

function sumUsage(usages: Array<LlmTokenUsage | null>): LlmTokenUsage | null {
  const valid = usages.filter((u): u is LlmTokenUsage => Boolean(u));
  if (!valid.length) return null;
  const prompt = valid.reduce((acc, u) => acc + u.prompt_tokens, 0);
  const completion = valid.reduce((acc, u) => acc + u.completion_tokens, 0);
  const total = valid.reduce((acc, u) => acc + u.total_tokens, 0);
  return {
    prompt_tokens: prompt,
    completion_tokens: completion,
    total_tokens: total,
    source: "provider",
  };
}

async function invokeProvider(params: {
  provider: LlmProviderConfig;
  systemPrompt: string;
  userMessage: string;
  optionalMaxTokens: { max_tokens?: number };
  deadline: number;
  multiProvider: boolean;
  activeProviders: LlmProviderId[];
  providerTimeoutDefault: number;
  preferredModel?: string;
  routingMode: "default" | "round_robin" | "orchestrator" | "direct";
  recordStatus?: boolean;
}): Promise<{
  provider: LlmProviderId;
  model: string;
  endpointHost: string | null;
  content: string;
  usage: LlmTokenUsage | null;
  latencyMs: number;
} | null> {
  const { provider, systemPrompt, userMessage, optionalMaxTokens, deadline, multiProvider, activeProviders, providerTimeoutDefault } = params;
  const shouldRecord = params.recordStatus !== false;
  const remaining = deadline - Date.now();
  if (remaining <= 0) {
    if (shouldRecord) recordLlmStatus("timeout", { activeProviders, routingMode: params.routingMode });
    return null;
  }

  if (provider.id === "tunnel") {
    // Tunnel Concurrency Guard: lindungi server lokal dari antrean berlebih saat banyak user bersamaan
    if (multiProvider && activeTunnelRequests >= maxTunnelConcurrency()) {
      console.warn(
        `[ASSISTANT] Tunnel concurrency limit (${activeTunnelRequests}/${maxTunnelConcurrency()}), failover ke provider lain.`,
      );
      return null;
    }
    const tunnelModelsToTry = params.preferredModel
      ? [params.preferredModel]
      : params.routingMode === "round_robin"
        ? rotateModelsForProvider("tunnel", provider.models)
        : provider.models;
    activeTunnelRequests += 1;
    try {
      for (const modelName of tunnelModelsToTry) {
        for (const [index, endpoint] of provider.endpoints.entries()) {
          const innerRemaining = deadline - Date.now();
          if (innerRemaining <= 0) {
            if (shouldRecord) recordLlmStatus("timeout", { activeProviders, routingMode: params.routingMode });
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
              model: modelName,
              systemPrompt,
              userMessage,
              optionalMaxTokens,
              attemptTimeout,
              stream: true,
            });
            clearProviderCooldown(provider.id);
            const latencyMs = Date.now() - attemptStartedAt;
            const endpointHost = extractEndpointHost(endpoint);
            if (shouldRecord) {
              lastLlmUsage = parsed.usage;
              lastLlmProvider = { provider: provider.id, model: modelName, endpointHost, mode: params.routingMode };
              recordLlmStatus("ok", {
                latencyMs,
                endpointHost,
                modelName,
                providerName: provider.id,
                activeProviders,
                routingMode: params.routingMode,
              });
            }
            return { provider: provider.id, model: modelName, endpointHost, content: parsed.content, usage: parsed.usage, latencyMs };
          } catch (error) {
            console.warn(
              `[ASSISTANT] LLM tunnel endpoint ${index + 1} (${modelName}) gagal:`,
              error instanceof Error ? error.message : "Error",
            );
            if (shouldRecord) {
              recordLlmStatus(error instanceof Error && error.message === "LLM timeout" ? "timeout" : "error", {
                endpointHost: extractEndpointHost(endpoint),
                modelName,
                providerName: provider.id,
                activeProviders,
                routingMode: params.routingMode,
              });
            }
            if (attemptTimeout >= innerRemaining) break;
          }
        }
        if (deadline - Date.now() <= 0) break;
      }
      markProviderFailure(provider.id, multiProvider);
      return null;
    } finally {
      activeTunnelRequests = Math.max(0, activeTunnelRequests - 1);
    }
  }

  if (provider.id === "openrouter") {
    const endpointHost = extractEndpointHost(provider.endpoint);
    const baseModels = params.preferredModel
      ? prioritizeModelList(provider.models, params.preferredModel)
      : rotateModelsForProvider(provider.id, provider.models);
    for (const modelName of baseModels) {
      const innerRemaining = deadline - Date.now();
      if (innerRemaining <= 0) {
        if (shouldRecord) recordLlmStatus("timeout", { activeProviders, routingMode: params.routingMode });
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
        const latencyMs = Date.now() - attemptStartedAt;
        if (shouldRecord) {
          lastLlmUsage = parsed.usage;
          lastLlmProvider = { provider: provider.id, model: modelName, endpointHost, mode: params.routingMode };
          recordLlmStatus("ok", {
            latencyMs,
            endpointHost,
            modelName,
            providerName: provider.id,
            activeProviders,
            routingMode: params.routingMode,
          });
        }
        return { provider: provider.id, model: modelName, endpointHost, content: parsed.content, usage: parsed.usage, latencyMs };
      } catch (error) {
        console.warn(
          `[ASSISTANT] LLM OpenRouter (${modelName}) gagal:`,
          error instanceof Error ? error.message : "Error",
        );
        if (shouldRecord) {
          recordLlmStatus(error instanceof Error && error.message === "LLM timeout" ? "timeout" : "error", {
            endpointHost,
            modelName,
            providerName: provider.id,
            activeProviders,
            routingMode: params.routingMode,
          });
        }
      }
    }
    markProviderFailure(provider.id, multiProvider);
    return null;
  }

  // Cloudflare Workers AI
  const endpointHost = providerHost(provider);
  const cfCandidateModels = params.preferredModel
    ? prioritizeModelList(provider.models, params.preferredModel)
    : rotateModelsForProvider(provider.id, provider.models);
  for (const modelName of cfCandidateModels) {
    const innerRemaining = deadline - Date.now();
    if (innerRemaining <= 0) {
      if (shouldRecord) recordLlmStatus("timeout", { activeProviders, routingMode: params.routingMode });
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
      const latencyMs = Date.now() - attemptStartedAt;
      if (shouldRecord) {
        lastLlmUsage = parsed.usage;
        lastLlmProvider = { provider: provider.id, model: modelName, endpointHost, mode: params.routingMode };
        recordLlmStatus("ok", {
          latencyMs,
          endpointHost,
          modelName,
          providerName: provider.id,
          activeProviders,
          routingMode: params.routingMode,
        });
      }
      return { provider: provider.id, model: modelName, endpointHost, content: parsed.content, usage: parsed.usage, latencyMs };
    } catch (error) {
      console.warn(
        `[ASSISTANT] LLM Cloudflare AI (${modelName}) gagal:`,
        error instanceof Error ? error.message : "Error",
      );
      if (shouldRecord) {
        recordLlmStatus(error instanceof Error && error.message === "LLM timeout" ? "timeout" : "error", {
          endpointHost,
          modelName,
          providerName: provider.id,
          activeProviders,
          routingMode: params.routingMode,
        });
      }
    }
  }
  markProviderFailure(provider.id, multiProvider);
  return null;
}

function isSimpleQueryForOrchestrator(userMessage: string): boolean {
  const clean = userMessage.trim();
  if (clean.length > 30) return false;
  return !/\b(banding|analis|rekap|grafik|prediksi|kenapa|mengapa|bagaimana|strategi|semua|wilayah|daerah|bulan|minggu|stok|restock|omzet|laporan)\b/i.test(clean);
}

export async function generateLlmReply({
  systemPrompt,
  userMessage,
  timeoutMs,
  modelChoice,
  onStatus,
}: LlmRequest): Promise<string | null> {
  lastLlmUsage = null;
  lastLlmProvider = null;

  const providers = configuredProviders();
  if (!providers.length) {
    recordLlmStatus("disabled");
    return null;
  }

  await syncSharedCooldownFromKv(providers);

  const configuredTimeout = Math.min(120_000, Math.max(1, Number(process.env.LLM_TIMEOUT_MS) || 90_000));
  const timeout = timeoutMs === undefined ? configuredTimeout : Math.min(configuredTimeout, Math.max(1, timeoutMs));
  const configuredMaxTokens = Number(process.env.LLM_MAX_TOKENS);
  const optionalMaxTokens = Number.isFinite(configuredMaxTokens) && configuredMaxTokens > 0
    ? { max_tokens: Math.trunc(configuredMaxTokens) }
    : {};
  const deadline = Date.now() + timeout;
  const multiProvider = providers.length > 1;
  const activeProviders = providers.map((p) => p.id);
  const providerTimeoutDefault = Math.max(1, Number(process.env.LLM_PROVIDER_TIMEOUT_MS) || 35_000);
  const choice = parseModelChoice(modelChoice);

  // Mode Orchestrator (Plan + Eksekusi):
  // Smart Bypass: pertanyaan ringan tanpa model kustom langsung dieksekusi 1 tahap agar hemat waktu & kuota.
  if (choice.kind === "orchestrator") {
    const orchestratorStartedAt = Date.now();
    const shouldBypassPlanner = !choice.planner && !choice.executor && isSimpleQueryForOrchestrator(userMessage);
    const plannerDeadline = Math.min(deadline, Date.now() + Math.min(8_000, Math.max(2_000, Math.floor(timeout * 0.35))));

    // Urutan prioritas Planner: gunakan pilihan spesifik user jika ada, selain itu Cloudflare AI -> OpenRouter -> Tunnel
    const plannerOrder: LlmProviderConfig[] = choice.planner
      ? prioritizeProviders(providers, choice.planner.provider)
      : [
          ...providers.filter((p) => p.id === "cloudflare_ai"),
          ...providers.filter((p) => p.id === "openrouter"),
          ...providers.filter((p) => p.id === "tunnel"),
        ];

    const plannerSystemPrompt = [
      "Anda adalah AI Planner untuk Daisuki Inventory.",
      "Tugas Anda HANYA menyusun rencana singkat (maksimal 5 poin) bagaimana menjawab pertanyaan pengguna secara akurat berdasarkan KONTEKS_SISTEM.",
      "Sebutkan: (1) inti pertanyaan, (2) fakta/angka kunci dari KONTEKS_SISTEM yang harus dikutip, (3) format penyajian terbaik (paragraf/poin/tabel).",
      "Jangan menulis jawaban akhir ke pengguna; cukup tulis rencana singkat dalam bahasa Indonesia.",
      "",
      `KONTEKS_SISTEM (ringkasan):\n${systemPrompt.slice(0, 5000)}`,
    ].join("\n");

    let planResult: Awaited<ReturnType<typeof invokeProvider>> = null;
    if (!shouldBypassPlanner) {
      onStatus?.("llm_planning", "Menyusun rencana analisis & struktur jawaban...");
      for (const [idx, plannerProvider] of plannerOrder.entries()) {
        if (idx > 0) {
          onStatus?.("llm_fallback", "Mengalihkan penyusunan rencana ke model cadangan...");
        }
        const preferredPlannerModel =
          choice.planner && idx === 0 && plannerProvider.id === choice.planner.provider
            ? choice.planner.model
            : undefined;
        planResult = await invokeProvider({
          provider: plannerProvider,
          systemPrompt: plannerSystemPrompt,
          userMessage: `Susun rencana jawaban untuk pertanyaan: ${userMessage}`,
          optionalMaxTokens: { max_tokens: Math.min(optionalMaxTokens.max_tokens ?? 220, 220) },
          deadline: plannerDeadline,
          multiProvider,
          activeProviders,
          providerTimeoutDefault: Math.min(providerTimeoutDefault, 8_000),
          preferredModel: preferredPlannerModel,
          routingMode: "orchestrator",
          recordStatus: false,
        });
        if (planResult) break;
      }
    }

    // Urutan prioritas Executor: gunakan pilihan spesifik user jika ada, selain itu usahakan provider berbeda dari Planner
    const executorOrder: LlmProviderConfig[] = choice.executor
      ? prioritizeProviders(providers, choice.executor.provider)
      : planResult && providers.length > 1
        ? [
            ...providers.filter((p) => p.id !== planResult!.provider),
            ...providers.filter((p) => p.id === planResult!.provider),
          ]
        : [...providers];

    const executorUserMessage = planResult
      ? [
          `Pertanyaan pengguna: ${userMessage}`,
          "",
          `RENCANA_JAWABAN_PLANNER:\n${planResult.content}`,
          "",
          "Eksekusi rencana di atas menjadi jawaban final yang akurat, rapi, dan alami dalam bahasa Indonesia (tanpa menyebut adanya planner/orchestrator).",
        ].join("\n")
      : userMessage;

    if (planResult) {
      onStatus?.("llm_executing", "Menulis jawaban lengkap sesuai rencana analisis...");
    }

    for (const [idx, executorProvider] of executorOrder.entries()) {
      if (idx > 0) {
        onStatus?.("llm_fallback", "Mengalihkan ke model AI cadangan...");
      }
      const preferredExecutorModel =
        choice.executor && idx === 0 && executorProvider.id === choice.executor.provider
          ? choice.executor.model
          : undefined;
      const execResult = await invokeProvider({
        provider: executorProvider,
        systemPrompt,
        userMessage: executorUserMessage,
        optionalMaxTokens,
        deadline,
        multiProvider,
        activeProviders,
        providerTimeoutDefault,
        preferredModel: preferredExecutorModel,
        routingMode: "orchestrator",
        recordStatus: false,
      });
      if (execResult) {
        const contributors: Array<{ provider: LlmProviderId; model: string; role: "planner" | "executor" }> = [
          ...(planResult ? [{ provider: planResult.provider, model: planResult.model, role: "planner" as const }] : []),
          { provider: execResult.provider, model: execResult.model, role: "executor" as const },
        ];
        lastLlmUsage = sumUsage([planResult?.usage ?? null, execResult.usage]);
        lastLlmProvider = {
          provider: execResult.provider,
          model: planResult ? `orchestrator(${planResult.provider}->${execResult.provider})` : execResult.model,
          endpointHost: execResult.endpointHost,
          mode: "orchestrator",
          contributors,
        };
        recordLlmStatus("ok", {
          latencyMs: Date.now() - orchestratorStartedAt,
          endpointHost: execResult.endpointHost,
          modelName: planResult ? "Orchestrator (Plan + Eksekusi)" : execResult.model,
          providerName: execResult.provider,
          activeProviders,
          routingMode: "orchestrator",
          orchestratorProviders: contributors.map((c) => c.provider),
        });
        return execResult.content;
      }
    }

    recordLlmStatus("error", { activeProviders, routingMode: "orchestrator" });
    return null;
  }

  // Mode Default Model (prioritas utama seperti sekarang: Tunnel -> OpenRouter -> Cloudflare AI),
  // Pilihan Model Spesifik, atau Round-Robin
  const ordered =
    choice.kind === "default"
      ? sortCoolingLast(providers)
      : choice.kind === "provider"
        ? prioritizeProviders(providers, choice.provider)
        : orderProvidersForTurn(providers);
  const routingMode: "default" | "round_robin" | "direct" =
    choice.kind === "default"
      ? "default"
      : choice.kind === "provider"
        ? "direct"
        : "round_robin";

  for (const [idx, provider] of ordered.entries()) {
    if (idx > 0) {
      onStatus?.("llm_fallback", "Mengalihkan ke model AI cadangan...");
    }
    const preferredModel =
      choice.kind === "provider" && idx === 0 && provider.id === choice.provider
        ? choice.model
        : undefined;
    const result = await invokeProvider({
      provider,
      systemPrompt,
      userMessage,
      optionalMaxTokens,
      deadline,
      multiProvider,
      activeProviders,
      providerTimeoutDefault,
      preferredModel,
      routingMode,
      recordStatus: true,
    });
    if (result) return result.content;
  }

  return null;
}
