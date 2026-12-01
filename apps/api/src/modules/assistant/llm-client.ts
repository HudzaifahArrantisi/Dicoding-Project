type LlmRequest = { systemPrompt: string; userMessage: string; timeoutMs?: number };
export type LlmCallStatus = "ok" | "timeout" | "error" | "disabled";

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
}

export const AI_UNAVAILABLE_REPLY =
  "Maaf, layanan AI sedang mengalami gangguan koneksi. Silakan tunggu hingga status model kembali aktif lalu kirim ulang pertanyaan Anda.";

let lastLlmStatus: LlmCallStatus = "disabled";
let lastLlmUsage: LlmTokenUsage | null = null;
let lastHealthSnapshot: { status: AssistantAiStatus; expiresAt: number } | null = null;

export function getLastLlmStatus(): LlmCallStatus {
  return lastLlmStatus;
}

export function getLastLlmUsage(): LlmTokenUsage | null {
  return lastLlmUsage;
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

function buildAiStatus(
  status: LlmCallStatus,
  options?: { latencyMs?: number | null; endpointHost?: string | null; detail?: string },
): AssistantAiStatus {
  const modelName = getConfiguredLlmModelName();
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
  };
}

function recordLlmStatus(
  status: LlmCallStatus,
  options?: { latencyMs?: number | null; endpointHost?: string | null; detail?: string },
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

async function probeChatCompletion(endpoint: string, modelName: string, apiKey: string): Promise<{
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

async function probeEndpoint(endpoint: string, modelName: string, apiKey: string, testModel = false): Promise<{
  ok: boolean;
  status: LlmCallStatus;
  latencyMs: number;
  detail?: string;
}> {
  if (testModel) {
    return probeChatCompletion(endpoint, modelName, apiKey);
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

  // Beberapa proxy 9Router/tunnel tidak mengekspos GET /models (404/405/501) atau perlu uji chat completion ringan.
  const shouldTestCompletion =
    modelsProbe.response && [404, 405, 501].includes(modelsProbe.response.status);

  if (shouldTestCompletion) {
    return probeChatCompletion(endpoint, modelName, apiKey);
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
  if (process.env.LLM_ENABLED !== "true" || !process.env.LLM_API_KEY) {
    recordLlmStatus("disabled");
    return lastHealthSnapshot!.status;
  }
  const endpoints = configuredEndpoints();
  if (!endpoints.length) {
    recordLlmStatus("disabled");
    return lastHealthSnapshot!.status;
  }

  const modelName = getConfiguredLlmModelName();
  let latestFailure: { status: LlmCallStatus; latencyMs: number; endpointHost: string | null; detail?: string } = {
    status: "error",
    latencyMs: 0,
    endpointHost: extractEndpointHost(endpoints[0]),
  };

  for (const endpoint of endpoints) {
    const endpointHost = extractEndpointHost(endpoint);
    const probe = await probeEndpoint(endpoint, modelName, process.env.LLM_API_KEY, testModel);
    if (probe.ok) {
      recordLlmStatus("ok", { latencyMs: probe.latencyMs, endpointHost });
      return lastHealthSnapshot!.status;
    }
    latestFailure = {
      status: probe.status,
      latencyMs: probe.latencyMs,
      endpointHost,
      detail: probe.detail,
    };
  }

  recordLlmStatus(latestFailure.status, {
    latencyMs: latestFailure.latencyMs,
    endpointHost: latestFailure.endpointHost,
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

function readReply(raw: string): { content: string | null; usage: LlmTokenUsage | null } {
  if (raw.trimStart().startsWith("{")) {
    const payload = JSON.parse(raw) as {
      choices?: Array<{ message?: { content?: unknown; reasoning_content?: unknown } }>;
      usage?: unknown;
    };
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

function configuredEndpoints(): string[] {
  return [process.env.LLM_BASE_URL, process.env.LLM_TUNNEL_URL]
    .filter((value): value is string => Boolean(value?.trim()))
    .map((value) => value.trim().replace(/\/+$/, ""))
    .filter((value, index, all) => all.indexOf(value) === index && /^https?:\/\//i.test(value));
}

export async function generateLlmReply({ systemPrompt, userMessage, timeoutMs }: LlmRequest): Promise<string | null> {
  lastLlmUsage = null;
  if (process.env.LLM_ENABLED !== "true" || !process.env.LLM_API_KEY) {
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
  const endpoints = configuredEndpoints();
  if (!endpoints.length) {
    recordLlmStatus("disabled");
    return null;
  }

  for (const [index, endpoint] of endpoints.entries()) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      recordLlmStatus("timeout");
      break;
    }
    const localTimeout = Math.max(1, Number(process.env.LLM_LOCAL_TIMEOUT_MS) || 60_000);
    const tunnelTimeout = Math.max(1, Number(process.env.LLM_TUNNEL_TIMEOUT_MS) || 45_000);
    const attemptTimeout = Math.min(remaining,
      index === 0 && endpoints.length > 1 ? localTimeout : index > 0 ? tunnelTimeout : remaining);
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const request = (async () => {
        const response = await fetch(`${endpoint}/chat/completions`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${process.env.LLM_API_KEY}`,
            "Content-Type": "application/json",
            Accept: "text/event-stream, application/json",
          },
          body: JSON.stringify({
            model: process.env.LLM_MODEL || "opn",
            messages: [{ role: "system", content: systemPrompt }, { role: "user", content: userMessage }],
            temperature: 0.2,
            ...optionalMaxTokens,
            stream: true,
          }),
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`LLM HTTP ${response.status}`);
        const parsed = readReply(await response.text());
        if (!parsed.content) throw new Error("LLM response kosong");
        return parsed;
      })();
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => { controller.abort(); reject(new Error("LLM timeout")); }, attemptTimeout);
      });
      const attemptStartedAt = Date.now();
      const parsed = await Promise.race([request, timeoutPromise]);
      lastLlmUsage = parsed.usage;
      recordLlmStatus("ok", {
        latencyMs: Date.now() - attemptStartedAt,
        endpointHost: extractEndpointHost(endpoint),
      });
      return parsed.content;
    } catch (error) {
      console.warn(`[ASSISTANT] LLM endpoint ${index + 1} gagal:`, error instanceof Error ? error.message : "Error");
      if (error instanceof Error && error.message === "LLM timeout") {
        recordLlmStatus("timeout");
        continue;
      }
      recordLlmStatus("error");
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  return null;
}
