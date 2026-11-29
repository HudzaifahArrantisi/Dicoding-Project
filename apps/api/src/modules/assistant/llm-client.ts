type LlmRequest = { systemPrompt: string; userMessage: string; timeoutMs?: number };
export type LlmCallStatus = "ok" | "timeout" | "error" | "disabled";

export interface AssistantAiStatus {
  active: boolean;
  llm_status: LlmCallStatus;
  model_name: string;
  checked_at: string;
  message: string;
}

export const AI_UNAVAILABLE_REPLY =
  "Maaf, layanan AI sedang mengalami gangguan koneksi. Silakan tunggu hingga status model kembali aktif lalu kirim ulang pertanyaan Anda.";

let lastLlmStatus: LlmCallStatus = "disabled";
let lastHealthSnapshot: { status: AssistantAiStatus; expiresAt: number } | null = null;

export function getLastLlmStatus(): LlmCallStatus {
  return lastLlmStatus;
}

export function getConfiguredLlmModelName(): string {
  return (process.env.LLM_MODEL || "opn").trim() || "opn";
}

function buildAiStatus(status: LlmCallStatus): AssistantAiStatus {
  const modelName = getConfiguredLlmModelName();
  const active = status === "ok";
  const message = active
    ? `Model ${modelName} aktif dan siap menjawab.`
    : status === "timeout"
      ? `Model ${modelName} sedang mengalami timeout koneksi.`
      : status === "disabled"
        ? `Model ${modelName} belum diaktifkan pada server.`
        : `Model ${modelName} sedang mengalami gangguan koneksi.`;
  return {
    active,
    llm_status: status,
    model_name: modelName,
    checked_at: new Date().toISOString(),
    message,
  };
}

function recordLlmStatus(status: LlmCallStatus): void {
  lastLlmStatus = status;
  lastHealthSnapshot = {
    status: buildAiStatus(status),
    expiresAt: Date.now() + (status === "ok" ? 30_000 : 12_000),
  };
}

export function getCurrentAiStatusSnapshot(): AssistantAiStatus {
  if (lastHealthSnapshot) return lastHealthSnapshot.status;
  return buildAiStatus(lastLlmStatus);
}

export async function checkLlmHealth(force = false): Promise<AssistantAiStatus> {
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

  let latestFailure: LlmCallStatus = "error";
  for (const endpoint of endpoints) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4_000);
    try {
      const response = await fetch(`${endpoint}/models`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${process.env.LLM_API_KEY}`,
          Accept: "application/json",
        },
        signal: controller.signal,
      });
      if (response.ok) {
        recordLlmStatus("ok");
        return lastHealthSnapshot!.status;
      }
      latestFailure = "error";
    } catch (error) {
      latestFailure = error instanceof Error && error.name === "AbortError" ? "timeout" : "error";
    } finally {
      clearTimeout(timer);
    }
  }

  recordLlmStatus(latestFailure);
  return lastHealthSnapshot!.status;
}

function readReply(raw: string): string | null {
  if (raw.trimStart().startsWith("{")) {
    const payload = JSON.parse(raw) as {
      choices?: Array<{ message?: { content?: unknown; reasoning_content?: unknown } }>;
    };
    const msg = payload.choices?.[0]?.message;
    const content = typeof msg?.content === "string" && msg.content.trim()
      ? msg.content.trim()
      : typeof msg?.reasoning_content === "string"
        ? msg.reasoning_content.trim()
        : "";
    return content || null;
  }
  let content = "";
  for (const line of raw.split(/\r?\n/)) {
    if (!line.startsWith("data: ") || line === "data: [DONE]") continue;
    try {
      const chunk = JSON.parse(line.slice(6)) as {
        choices?: Array<{ delta?: { content?: unknown }; message?: { content?: unknown } }>;
      };
      const part = chunk.choices?.[0]?.delta?.content ?? chunk.choices?.[0]?.message?.content;
      if (typeof part === "string") content += part;
    } catch {
      // Abaikan baris komentar SSE atau chunk parsial non-JSON
    }
  }
  return content.trim() || null;
}

function configuredEndpoints(): string[] {
  return [process.env.LLM_BASE_URL, process.env.LLM_TUNNEL_URL]
    .filter((value): value is string => Boolean(value?.trim()))
    .map((value) => value.trim().replace(/\/+$/, ""))
    .filter((value, index, all) => all.indexOf(value) === index && /^https?:\/\//i.test(value));
}

export async function generateLlmReply({ systemPrompt, userMessage, timeoutMs }: LlmRequest): Promise<string | null> {
  if (process.env.LLM_ENABLED !== "true" || !process.env.LLM_API_KEY) {
    recordLlmStatus("disabled");
    return null;
  }
  const configuredTimeout = Math.min(120_000, Math.max(1, Number(process.env.LLM_TIMEOUT_MS) || 35_000));
  const timeout = timeoutMs === undefined ? configuredTimeout : Math.min(configuredTimeout, Math.max(1, timeoutMs));
  const detailedRequest = /\b(?:rincian|rincikan|rinci|detail|lengkap|semua|daftar|tabel|grafik|diagram|pdf|uraikan|langkah demi langkah)\b/i.test(userMessage);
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
    const localTimeout = Math.max(1, Number(process.env.LLM_LOCAL_TIMEOUT_MS) || 15_000);
    const tunnelTimeout = Math.max(1, Number(process.env.LLM_TUNNEL_TIMEOUT_MS) || 10_000);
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
            max_tokens: detailedRequest ? 1800 : 700,
            stream: true,
          }),
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`LLM HTTP ${response.status}`);
        const content = readReply(await response.text());
        if (!content) throw new Error("LLM response kosong");
        return content;
      })();
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => { controller.abort(); reject(new Error("LLM timeout")); }, attemptTimeout);
      });
      const content = await Promise.race([request, timeoutPromise]);
      recordLlmStatus("ok");
      return content;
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
