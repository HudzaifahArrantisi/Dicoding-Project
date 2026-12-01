import { afterEach, expect, test } from "bun:test";
import { checkLlmHealth, generateLlmReply } from "./llm-client";

const originalFetch = globalThis.fetch;
const original = Object.fromEntries(
  ["LLM_ENABLED", "LLM_API_KEY", "LLM_BASE_URL", "LLM_TUNNEL_URL", "LLM_MODEL", "LLM_TIMEOUT_MS", "LLM_LOCAL_TIMEOUT_MS", "LLM_TUNNEL_TIMEOUT_MS"]
    .map((key) => [key, process.env[key]]),
);

afterEach(() => {
  globalThis.fetch = originalFetch;
  for (const [key, value] of Object.entries(original)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

test("9Router mencoba local lalu tunnel dan mengirim pesan terpisah", async () => {
  process.env.LLM_ENABLED = "true";
  process.env.LLM_API_KEY = "test-key";
  process.env.LLM_BASE_URL = "http://local-test/v1";
  process.env.LLM_TUNNEL_URL = "https://tunnel-test/v1";
  process.env.LLM_MODEL = "opn";
  const urls: string[] = [];
  globalThis.fetch = (async (input, init) => {
    urls.push(String(input));
    if (urls.length === 1) throw new Error("local offline");
    const body = JSON.parse(String(init?.body)) as { model: string; messages: Array<{ role: string; content: string }>; stream: boolean; max_tokens?: number };
    expect(body.model).toBe("opn");
    expect(body.stream).toBe(true);
    expect(body.max_tokens).toBeUndefined();
    expect((init?.headers as Record<string, string>).Accept).toContain("text/event-stream");
    expect(body.messages).toEqual([{ role: "system", content: "fakta" }, { role: "user", content: "pesan" }]);
    return new Response('data: {"choices":[{"delta":{"content":"Jawaban "}}]}\n\ndata: {"choices":[{"delta":{"content":"dari tunnel"}}]}\n\ndata: [DONE]\n\n', { headers: { "Content-Type": "text/event-stream" } });
  }) as typeof fetch;
  expect(await generateLlmReply({ systemPrompt: "fakta", userMessage: "pesan" })).toBe("Jawaban dari tunnel");
  expect(urls).toEqual(["http://local-test/v1/chat/completions", "https://tunnel-test/v1/chat/completions"]);
});

test("9Router gagal tanpa melempar error ke pemanggil", async () => {
  process.env.LLM_ENABLED = "true";
  process.env.LLM_API_KEY = "test-key";
  process.env.LLM_BASE_URL = "http://local-fail/v1";
  process.env.LLM_TUNNEL_URL = "https://tunnel-fail/v1";
  globalThis.fetch = (async () => { throw new Error("offline"); }) as unknown as typeof fetch;
  expect(await generateLlmReply({ systemPrompt: "fakta", userMessage: "pesan" })).toBeNull();
});

test("9Router yang menggantung dibatalkan pada batas waktu", async () => {
  process.env.LLM_ENABLED = "true";
  process.env.LLM_API_KEY = "test-key";
  process.env.LLM_BASE_URL = "http://local-timeout/v1";
  process.env.LLM_TUNNEL_URL = "";
  process.env.LLM_TIMEOUT_MS = "20";
  globalThis.fetch = ((_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
  })) as unknown as typeof fetch;
  expect(await generateLlmReply({ systemPrompt: "fakta", userMessage: "pesan" })).toBeNull();
});

test("timeout lokal mencoba tunnel sebelum batas waktu keseluruhan habis", async () => {
  process.env.LLM_ENABLED = "true";
  process.env.LLM_API_KEY = "test-key";
  process.env.LLM_BASE_URL = "http://local-slow/v1";
  process.env.LLM_TUNNEL_URL = "https://tunnel-ready/v1";
  process.env.LLM_TIMEOUT_MS = "1000";
  process.env.LLM_LOCAL_TIMEOUT_MS = "20";
  const urls: string[] = [];
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    urls.push(String(input));
    if (urls.length === 1) {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
      });
    }
    return Promise.resolve(new Response('data: {"choices":[{"delta":{"content":"Jawaban dari tunnel"}}]}\n\ndata: [DONE]\n\n'));
  }) as typeof fetch;
  expect(await generateLlmReply({ systemPrompt: "fakta", userMessage: "pesan" })).toBe("Jawaban dari tunnel");
  expect(urls).toEqual(["http://local-slow/v1/chat/completions", "https://tunnel-ready/v1/chat/completions"]);
});

test("tunnel yang menggantung berhenti pada batas waktu tunnel", async () => {
  process.env.LLM_ENABLED = "true";
  process.env.LLM_API_KEY = "test-key";
  process.env.LLM_BASE_URL = "http://local-slow/v1";
  process.env.LLM_TUNNEL_URL = "https://tunnel-slow/v1";
  process.env.LLM_TIMEOUT_MS = "1000";
  process.env.LLM_LOCAL_TIMEOUT_MS = "20";
  process.env.LLM_TUNNEL_TIMEOUT_MS = "20";
  const urls: string[] = [];
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    urls.push(String(input));
    return new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    });
  }) as typeof fetch;
  const startedAt = Date.now();
  expect(await generateLlmReply({ systemPrompt: "fakta", userMessage: "pesan" })).toBeNull();
  expect(urls).toEqual(["http://local-slow/v1/chat/completions", "https://tunnel-slow/v1/chat/completions"]);
  expect(Date.now() - startedAt).toBeLessThan(500);
});

test("timeout model tidak mengulang permintaan pada tunnel yang sama", async () => {
  process.env.LLM_ENABLED = "true";
  process.env.LLM_API_KEY = "test-key";
  process.env.LLM_BASE_URL = "http://local-model-timeout/v1";
  process.env.LLM_TUNNEL_URL = "https://same-model-tunnel/v1";
  process.env.LLM_TIMEOUT_MS = "20";
  const urls: string[] = [];
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    urls.push(String(input));
    return new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    });
  }) as typeof fetch;
  expect(await generateLlmReply({ systemPrompt: "fakta", userMessage: "pesan" })).toBeNull();
  expect(urls).toEqual(["http://local-model-timeout/v1/chat/completions"]);
});

test("batas waktu ringkasan dapat lebih pendek dari batas chat biasa", async () => {
  process.env.LLM_ENABLED = "true";
  process.env.LLM_API_KEY = "test-key";
  process.env.LLM_BASE_URL = "http://local-summary-timeout/v1";
  process.env.LLM_TUNNEL_URL = "";
  process.env.LLM_TIMEOUT_MS = "45000";
  let aborted = false;
  globalThis.fetch = ((_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () => { aborted = true; reject(new Error("aborted")); }, { once: true });
  })) as typeof fetch;
  const startedAt = Date.now();
  expect(await generateLlmReply({ systemPrompt: "ringkas", userMessage: "pesan", timeoutMs: 20 })).toBeNull();
  expect(aborted).toBe(true);
  expect(Date.now() - startedAt).toBeLessThan(1_000);
});

test("checkLlmHealth melaporkan status aktif saat endpoint /models merespons 200 dan gangguan saat gagal", async () => {
  process.env.LLM_ENABLED = "true";
  process.env.LLM_API_KEY = "test-key";
  process.env.LLM_MODEL = "opn";
  process.env.LLM_BASE_URL = "http://local-health/v1";
  process.env.LLM_TUNNEL_URL = "";

  globalThis.fetch = (async () => new Response(JSON.stringify({ data: [] }), { status: 200 })) as unknown as typeof fetch;
  const okStatus = await checkLlmHealth(true);
  expect(okStatus.active).toBe(true);
  expect(okStatus.llm_status).toBe("ok");
  expect(okStatus.model_name).toBe("opn");

  globalThis.fetch = (async () => { throw new Error("ECONNREFUSED"); }) as unknown as typeof fetch;
  const errStatus = await checkLlmHealth(true);
  expect(errStatus.active).toBe(false);
  expect(errStatus.llm_status).toBe("error");

  // Fallback test koneksi nyata ke /chat/completions saat /models mengembalikan 404
  const calledUrls: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    calledUrls.push(url);
    if (url.endsWith("/models")) return new Response("Not Found", { status: 404 });
    return new Response(JSON.stringify({ choices: [{ message: { content: "pong" } }] }), { status: 200 });
  }) as unknown as typeof fetch;
  const pingStatus = await checkLlmHealth(true);
  expect(pingStatus.active).toBe(true);
  expect(pingStatus.endpoint_host).toBe("local-health");
  expect(calledUrls).toEqual(["http://local-health/v1/models", "http://local-health/v1/chat/completions"]);
});

test("checkLlmHealth dengan testModel=true langsung menguji model lewat /chat/completions", async () => {
  process.env.LLM_ENABLED = "true";
  process.env.LLM_API_KEY = "test-key";
  process.env.LLM_MODEL = "cmd";
  process.env.LLM_BASE_URL = "http://localhost:20128/v1";
  process.env.LLM_TUNNEL_URL = "https://tunnel-test/v1";

  const calledUrls: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calledUrls.push(String(input));
    const body = JSON.parse(String(init?.body)) as { model: string; max_tokens: number; stream: boolean };
    expect(body.model).toBe("cmd");
    expect(body.max_tokens).toBe(1);
    expect(body.stream).toBe(false);
    return new Response(JSON.stringify({ choices: [{ message: { content: "pong" } }] }), { status: 200 });
  }) as typeof fetch;

  const status = await checkLlmHealth(true, true);
  expect(status.active).toBe(true);
  expect(status.model_name).toBe("cmd");
  expect(status.endpoint_host).toBe("localhost:20128");
  expect(calledUrls).toEqual(["http://localhost:20128/v1/chat/completions"]);
});
