import { afterEach, expect, test } from "bun:test";
import { withRequestDatabase } from "../../db/client";
import {
  checkLlmHealth,
  generateLlmReply,
  getAvailableModelCatalog,
  getConfiguredModelOptions,
  getLastLlmProvider,
  getLlmPoolSnapshot,
  resetLlmRouterState,
} from "./llm-client";

const originalFetch = globalThis.fetch;
const trackedEnvKeys = [
  "LLM_ENABLED",
  "LLM_API_KEY",
  "LLM_BASE_URL",
  "LLM_TUNNEL_URL",
  "LLM_MODEL",
  "LLM_TIMEOUT_MS",
  "LLM_LOCAL_TIMEOUT_MS",
  "LLM_TUNNEL_TIMEOUT_MS",
  "LLM_ROUTING_MODE",
  "LLM_PROVIDER_TIMEOUT_MS",
  "LLM_PROVIDER_COOLDOWN_MS",
  "OPENROUTER_API_KEY",
  "OPENROUTER_BASE_URL",
  "OPENROUTER_MODEL",
  "CF_AI_ENABLED",
  "CF_AI_MODEL",
  "CF_AI_MODELS",
  "CF_AI_ACCOUNT_ID",
  "CF_AI_API_TOKEN",
  "CF_AI_GATEWAY_ID",
  "CF_AI_GATEWAY_URL",
  "CF_AIG_TOKEN",
  "LLM_TUNNEL_MAX_CONCURRENCY",
  "OPENROUTER_MODELS",
];
const original = Object.fromEntries(trackedEnvKeys.map((key) => [key, process.env[key]]));

afterEach(() => {
  globalThis.fetch = originalFetch;
  resetLlmRouterState();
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


test("round-robin membagi giliran ke Tunnel, OpenRouter, dan Cloudflare Workers AI", async () => {
  process.env.LLM_ENABLED = "true";
  process.env.LLM_API_KEY = "tunnel-key";
  process.env.LLM_BASE_URL = "https://tunnel-rr.test/v1";
  process.env.LLM_TUNNEL_URL = "";
  process.env.LLM_MODEL = "tunnel-model";
  process.env.OPENROUTER_API_KEY = "or-key";
  process.env.OPENROUTER_BASE_URL = "https://openrouter.test/api/v1";
  process.env.OPENROUTER_MODEL = "openrouter/free";
  process.env.CF_AI_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
  process.env.LLM_ROUTING_MODE = "round_robin";

  const seen: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    seen.push(url);
    if (url.startsWith("https://tunnel-rr.test")) {
      return new Response(JSON.stringify({ choices: [{ message: { content: "Dari Tunnel" } }] }), { status: 200 });
    }
    return new Response(JSON.stringify({ choices: [{ message: { content: "Dari OpenRouter" } }] }), { status: 200 });
  }) as typeof fetch;

  const mockAi = {
    async run(model: string) {
      seen.push(`workers-ai:${model}`);
      return { response: "Dari Cloudflare AI", usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } };
    },
  };

  await withRequestDatabase(
    async () => {
      expect(await generateLlmReply({ systemPrompt: "sys", userMessage: "q1" })).toBe("Dari Tunnel");
      expect(getLastLlmProvider()?.provider).toBe("tunnel");

      expect(await generateLlmReply({ systemPrompt: "sys", userMessage: "q2" })).toBe("Dari OpenRouter");
      expect(getLastLlmProvider()?.provider).toBe("openrouter");

      expect(await generateLlmReply({ systemPrompt: "sys", userMessage: "q3" })).toBe("Dari Cloudflare AI");
      expect(getLastLlmProvider()?.provider).toBe("cloudflare_ai");

      expect(await generateLlmReply({ systemPrompt: "sys", userMessage: "q4" })).toBe("Dari Tunnel");
      expect(getLastLlmProvider()?.provider).toBe("tunnel");
    },
    { workersAi: mockAi },
  );

  expect(seen).toEqual([
    "https://tunnel-rr.test/v1/chat/completions",
    "https://openrouter.test/api/v1/chat/completions",
    "workers-ai:@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    "https://tunnel-rr.test/v1/chat/completions",
  ]);
});

test("failover otomatis + cooldown saat Tunnel kena 429 berpindah ke OpenRouter", async () => {
  process.env.LLM_ENABLED = "true";
  process.env.LLM_API_KEY = "tunnel-key";
  process.env.LLM_BASE_URL = "https://tunnel-429.test/v1";
  process.env.LLM_TUNNEL_URL = "";
  process.env.OPENROUTER_API_KEY = "or-key";
  process.env.OPENROUTER_BASE_URL = "https://openrouter.test/api/v1";
  process.env.LLM_PROVIDER_COOLDOWN_MS = "60000";

  const called: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    called.push(url);
    if (url.startsWith("https://tunnel-429.test")) {
      return new Response("Too Many Requests", { status: 429 });
    }
    return new Response(JSON.stringify({ choices: [{ message: { content: "Fallback OpenRouter OK" } }] }), { status: 200 });
  }) as typeof fetch;

  // Request 1: giliran Tunnel -> 429 -> otomatis fallback ke OpenRouter & Tunnel masuk cooldown
  expect(await generateLlmReply({ systemPrompt: "sys", userMessage: "p1" })).toBe("Fallback OpenRouter OK");
  expect(getLastLlmProvider()?.provider).toBe("openrouter");

  const snapshot = getLlmPoolSnapshot();
  expect(snapshot.strategy).toBe("round_robin_failover");
  expect(snapshot.providers.find((p) => p.id === "tunnel")?.in_cooldown).toBe(true);

  // Request 2: OpenRouter langsung dipanggil (Tunnel di-skip karena sedang cooldown)
  expect(await generateLlmReply({ systemPrompt: "sys", userMessage: "p2" })).toBe("Fallback OpenRouter OK");
  expect(called).toEqual([
    "https://tunnel-429.test/v1/chat/completions",
    "https://openrouter.test/api/v1/chat/completions",
    "https://openrouter.test/api/v1/chat/completions",
  ]);
});

test("checkLlmHealth tetap aktif selama salah satu provider di pool sehat", async () => {
  process.env.LLM_ENABLED = "true";
  process.env.LLM_API_KEY = "tunnel-key";
  process.env.LLM_BASE_URL = "https://tunnel-down.test/v1";
  process.env.LLM_TUNNEL_URL = "";
  process.env.OPENROUTER_API_KEY = "or-key";
  process.env.OPENROUTER_BASE_URL = "https://openrouter-ok.test/api/v1";

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.startsWith("https://tunnel-down.test")) {
      throw new Error("ECONNREFUSED");
    }
    return new Response(JSON.stringify({ data: [] }), { status: 200 });
  }) as typeof fetch;

  const status = await checkLlmHealth(true);
  expect(status.active).toBe(true);
  expect(status.provider_name).toBe("openrouter");
  expect(status.active_providers).toEqual(["tunnel", "openrouter"]);
});


test("Cloudflare AI merotasi 3 model dan auto-failover ke model berikutnya saat satu model gagal", async () => {
  process.env.LLM_ENABLED = "true";
  process.env.LLM_API_KEY = "";
  process.env.LLM_BASE_URL = "";
  process.env.OPENROUTER_API_KEY = "";
  process.env.CF_AI_MODEL =
    "@cf/meta/llama-3.3-70b-instruct-fp8-fast,@cf/meta/llama-4-scout-17b-16e-instruct,@cf/aisingapore/gemma-sea-lion-v4-27b-it";

  const calledModels: string[] = [];
  let failFirstScout = true;
  const mockAi = {
    async run(model: string) {
      calledModels.push(model);
      if (model === "@cf/meta/llama-4-scout-17b-16e-instruct" && failFirstScout) {
        failFirstScout = false;
        throw new Error("model busy");
      }
      return { response: `OK:${model}` };
    },
  };

  await withRequestDatabase(
    async () => {
      // Giliran 1 -> model #1 (llama-3.3)
      expect(await generateLlmReply({ systemPrompt: "sys", userMessage: "m1" })).toBe(
        "OK:@cf/meta/llama-3.3-70b-instruct-fp8-fast",
      );
      expect(getLastLlmProvider()?.model).toBe("@cf/meta/llama-3.3-70b-instruct-fp8-fast");

      // Giliran 2 -> model #2 (llama-4-scout) gagal -> otomatis fallback ke model #3 (gemma-sea-lion)
      expect(await generateLlmReply({ systemPrompt: "sys", userMessage: "m2" })).toBe(
        "OK:@cf/aisingapore/gemma-sea-lion-v4-27b-it",
      );
      expect(getLastLlmProvider()?.model).toBe("@cf/aisingapore/gemma-sea-lion-v4-27b-it");

      // Giliran 3 -> model #3 (gemma-sea-lion)
      expect(await generateLlmReply({ systemPrompt: "sys", userMessage: "m3" })).toBe(
        "OK:@cf/aisingapore/gemma-sea-lion-v4-27b-it",
      );

      const snapshot = getLlmPoolSnapshot();
      expect(snapshot.providers[0]?.models).toEqual([
        "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
        "@cf/meta/llama-4-scout-17b-16e-instruct",
        "@cf/aisingapore/gemma-sea-lion-v4-27b-it",
      ]);
    },
    { workersAi: mockAi },
  );

  expect(calledModels).toEqual([
    "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    "@cf/meta/llama-4-scout-17b-16e-instruct",
    "@cf/aisingapore/gemma-sea-lion-v4-27b-it",
    "@cf/aisingapore/gemma-sea-lion-v4-27b-it",
  ]);
});


test("pilihan model spesifik (modelChoice) memprioritaskan provider & model yang dipilih user", async () => {
  process.env.LLM_ENABLED = "true";
  process.env.LLM_API_KEY = "tunnel-key";
  process.env.LLM_BASE_URL = "https://tunnel.test/v1";
  process.env.LLM_TUNNEL_URL = "";
  process.env.OPENROUTER_API_KEY = "or-key";
  process.env.OPENROUTER_BASE_URL = "https://openrouter.test/api/v1";
  process.env.OPENROUTER_MODEL = "~recursive/flint-latest:free,openrouter/free";

  const seen: Array<{ url: string; model: string }> = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { model: string };
    seen.push({ url: String(input), model: body.model });
    return new Response(JSON.stringify({ choices: [{ message: { content: `OK:${body.model}` } }] }), { status: 200 });
  }) as typeof fetch;

  const reply = await generateLlmReply({
    systemPrompt: "sys",
    userMessage: "tes",
    modelChoice: "model:openrouter:~recursive/flint-latest:free",
  });
  expect(reply).toBe("OK:~recursive/flint-latest:free");
  expect(getLastLlmProvider()).toMatchObject({
    provider: "openrouter",
    model: "~recursive/flint-latest:free",
    mode: "direct",
  });
  expect(seen).toEqual([
    { url: "https://openrouter.test/api/v1/chat/completions", model: "~recursive/flint-latest:free" },
  ]);
});

test("mode Orchestrator menjalankan 2 tahap: AI Planner lalu AI Executor", async () => {
  process.env.LLM_ENABLED = "true";
  process.env.LLM_API_KEY = "tunnel-key";
  process.env.LLM_BASE_URL = "https://tunnel-orch.test/v1";
  process.env.LLM_TUNNEL_URL = "";
  process.env.LLM_MODEL = "glyph-cluster:free";
  process.env.OPENROUTER_API_KEY = "or-key";
  process.env.OPENROUTER_BASE_URL = "https://openrouter-orch.test/api/v1";
  process.env.OPENROUTER_MODEL = "~recursive/flint-latest:free";
  process.env.CF_AI_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

  let executorSawPlan = false;
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { messages: Array<{ role: string; content: string }> };
    if (body.messages.some((m) => m.content.includes("RENCANA_JAWABAN_PLANNER"))) {
      executorSawPlan = true;
      return new Response(
        JSON.stringify({ choices: [{ message: { content: "Jawaban Final Executor" } }], usage: { total_tokens: 40 } }),
        { status: 200 },
      );
    }
    return new Response(JSON.stringify({ choices: [{ message: { content: "Fallback" } }] }), { status: 200 });
  }) as typeof fetch;

  const mockAi = {
    async run() {
      return { response: "1. Cek stok\n2. Tampilkan tabel", usage: { total_tokens: 20 } };
    },
  };

  await withRequestDatabase(
    async () => {
      const options = getConfiguredModelOptions();
      expect(options.some((o) => o.id === "auto:default")).toBe(true);
      expect(options.some((o) => o.id === "auto:round_robin")).toBe(true);
      expect(options.some((o) => o.id === "auto:orchestrator")).toBe(true);

      const reply = await generateLlmReply({
        systemPrompt: "konteks",
        userMessage: "bandingkan stok",
        modelChoice: "auto:orchestrator",
      });
      expect(reply).toBe("Jawaban Final Executor");
      expect(executorSawPlan).toBe(true);
      const meta = getLastLlmProvider();
      expect(meta?.mode).toBe("orchestrator");
      expect(meta?.contributors).toEqual([
        { provider: "cloudflare_ai", model: "@cf/meta/llama-3.3-70b-instruct-fp8-fast", role: "planner" },
        { provider: "tunnel", model: "glyph-cluster:free", role: "executor" },
      ]);
    },
    { workersAi: mockAi },
  );
});

test("mode Default Model selalu memakai provider utama dan getAvailableModelCatalog menemukan model free", async () => {
  process.env.LLM_ENABLED = "true";
  process.env.LLM_API_KEY = "tunnel-key";
  process.env.LLM_BASE_URL = "https://tunnel-cat.test/v1";
  process.env.LLM_TUNNEL_URL = "";
  process.env.LLM_MODEL = "glyph-cluster:free";
  process.env.OPENROUTER_API_KEY = "or-key";
  process.env.OPENROUTER_BASE_URL = "https://openrouter-cat.test/api/v1";
  process.env.OPENROUTER_MODEL = "openrouter/free";
  process.env.CF_AI_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === "https://tunnel-cat.test/v1/models") {
      return new Response(JSON.stringify({ data: [{ id: "glyph-cluster:free" }, { id: "local-extra" }] }), { status: 200 });
    }
    if (url === "https://openrouter-cat.test/api/v1/models") {
      return new Response(
        JSON.stringify({
          data: [
            { id: "meta-llama/llama-3.3-70b-instruct:free", name: "Llama 3.3 70B (free)", pricing: { prompt: "0", completion: "0" } },
            { id: "openai/gpt-4o", name: "GPT-4o (paid)", pricing: { prompt: "0.005", completion: "0.015" } },
          ],
        }),
        { status: 200 },
      );
    }
    return new Response(JSON.stringify({ choices: [{ message: { content: "Default Tunnel OK" } }] }), { status: 200 });
  }) as typeof fetch;

  const mockAi = { async run() { return { response: "CF" }; } };

  await withRequestDatabase(
    async () => {
      const catalog = await getAvailableModelCatalog(true);
      expect(catalog.modes.map((m) => m.id)).toEqual(["auto:default", "auto:round_robin", "auto:orchestrator"]);

      const tunnelGroup = catalog.providers.find((p) => p.id === "tunnel");
      expect(tunnelGroup?.models.map((m) => m.model)).toEqual(["glyph-cluster:free", "local-extra"]);

      const orGroup = catalog.providers.find((p) => p.id === "openrouter");
      expect(orGroup?.models.map((m) => m.model)).toEqual(["openrouter/free", "meta-llama/llama-3.3-70b-instruct:free"]);

      const cfGroup = catalog.providers.find((p) => p.id === "cloudflare_ai");
      expect(cfGroup?.models.length).toBeGreaterThanOrEqual(6);

      // Mode default selalu memilih Tunnel dua kali berturut-turut (tidak rotasi)
      expect(await generateLlmReply({ systemPrompt: "sys", userMessage: "1", modelChoice: "auto:default" })).toBe("Default Tunnel OK");
      expect(getLastLlmProvider()?.provider).toBe("tunnel");
      expect(await generateLlmReply({ systemPrompt: "sys", userMessage: "2", modelChoice: "auto:default" })).toBe("Default Tunnel OK");
      expect(getLastLlmProvider()?.provider).toBe("tunnel");
    },
    { workersAi: mockAi },
  );
});

test("mode orchestrator dengan pilihan model Plan dan Eksekusi spesifik memanggil kedua model sesuai pilihan", async () => {
  process.env.LLM_ENABLED = "true";
  process.env.LLM_API_KEY = "tunnel-key";
  process.env.LLM_BASE_URL = "https://tunnel-orch.test/v1";
  process.env.LLM_TUNNEL_URL = "";
  process.env.LLM_MODEL = "glyph-cluster:free";
  process.env.OPENROUTER_API_KEY = "or-key";
  process.env.OPENROUTER_BASE_URL = "https://openrouter-orch.test/api/v1";
  process.env.OPENROUTER_MODEL = "openrouter/free";
  process.env.CF_AI_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

  const calls: Array<{ provider: string; model: string }> = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = JSON.parse(String(init?.body)) as { model: string };
    const provider = url.includes("openrouter-orch.test") ? "openrouter" : "tunnel";
    calls.push({ provider, model: body.model });
    return new Response(
      JSON.stringify({ choices: [{ message: { content: `${provider}:${body.model}` } }] }),
      { status: 200 },
    );
  }) as typeof fetch;

  const mockAi = {
    async run(model: string) {
      calls.push({ provider: "cloudflare_ai", model });
      return { response: `cf:${model}` };
    },
  };

  await withRequestDatabase(
    async () => {
      const reply = await generateLlmReply({
        systemPrompt: "KONTEKS_SISTEM",
        userMessage: "Buat ringkasan stok cabang",
        modelChoice:
          "orchestrator:model:openrouter:meta-llama/llama-3.3-70b-instruct:free|model:cloudflare_ai:@cf/aisingapore/gemma-sea-lion-v4-27b-it",
      });
      expect(reply).toBe("cf:@cf/aisingapore/gemma-sea-lion-v4-27b-it");
      expect(calls).toEqual([
        { provider: "openrouter", model: "meta-llama/llama-3.3-70b-instruct:free" },
        { provider: "cloudflare_ai", model: "@cf/aisingapore/gemma-sea-lion-v4-27b-it" },
      ]);
      expect(getLastLlmProvider()?.contributors).toEqual([
        { provider: "openrouter", model: "meta-llama/llama-3.3-70b-instruct:free", role: "planner" },
        { provider: "cloudflare_ai", model: "@cf/aisingapore/gemma-sea-lion-v4-27b-it", role: "executor" },
      ]);
    },
    { workersAi: mockAi },
  );
});


test("Tunnel Concurrency Guard mengalihkan request ke provider lain saat tunnel mencapai batas paralel", async () => {
  process.env.LLM_ENABLED = "true";
  process.env.LLM_API_KEY = "tunnel-key";
  process.env.LLM_BASE_URL = "https://tunnel-guard.test/v1";
  process.env.LLM_TUNNEL_URL = "";
  process.env.LLM_TUNNEL_MAX_CONCURRENCY = "1";
  process.env.LLM_ROUTING_MODE = "priority";
  process.env.OPENROUTER_API_KEY = "or-key";
  process.env.OPENROUTER_BASE_URL = "https://openrouter-guard.test/api/v1";
  process.env.OPENROUTER_MODEL = "openrouter/free";

  let releaseFirstTunnel!: () => void;
  const firstTunnelReady = new Promise<void>((resolve) => {
    releaseFirstTunnel = resolve;
  });
  let tunnelHits = 0;
  let openRouterHits = 0;

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.startsWith("https://tunnel-guard.test")) {
      tunnelHits += 1;
      await firstTunnelReady;
      return new Response(JSON.stringify({ choices: [{ message: { content: "Tunnel 1" } }] }), { status: 200 });
    }
    openRouterHits += 1;
    return new Response(JSON.stringify({ choices: [{ message: { content: "OpenRouter Spillover" } }] }), { status: 200 });
  }) as typeof fetch;

  const p1 = generateLlmReply({ systemPrompt: "sys", userMessage: "q1", modelChoice: "auto:default" });
  await new Promise((r) => setTimeout(r, 15));
  expect(getLlmPoolSnapshot().tunnel_concurrency).toBe(1);

  // Request ke-2 saat Tunnel penuh langsung dialihkan ke OpenRouter tanpa menunggu Tunnel
  const r2 = await generateLlmReply({ systemPrompt: "sys", userMessage: "q2", modelChoice: "auto:default" });
  expect(r2).toBe("OpenRouter Spillover");
  expect(tunnelHits).toBe(1);
  expect(openRouterHits).toBe(1);

  releaseFirstTunnel();
  expect(await p1).toBe("Tunnel 1");
  expect(getLlmPoolSnapshot().tunnel_concurrency).toBe(0);
});

test("Shared KV Cooldown membagikan status kegagalan provider lintas node/isolate", async () => {
  process.env.LLM_ENABLED = "true";
  process.env.LLM_API_KEY = "tunnel-key";
  process.env.LLM_BASE_URL = "https://tunnel-kv.test/v1";
  process.env.LLM_TUNNEL_URL = "";
  process.env.OPENROUTER_API_KEY = "or-key";
  process.env.OPENROUTER_BASE_URL = "https://openrouter-kv.test/api/v1";
  process.env.OPENROUTER_MODEL = "openrouter/free";
  process.env.LLM_PROVIDER_COOLDOWN_MS = "60000";

  const kvStore = new Map<string, string>();
  const mockKv = {
    async get(key: string) {
      const val = kvStore.get(key);
      return val ? JSON.parse(val) : null;
    },
    async put(key: string, value: string) {
      kvStore.set(key, value);
    },
    async delete(key: string) {
      kvStore.delete(key);
    },
  };

  let tunnelCalls = 0;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.startsWith("https://tunnel-kv.test")) {
      tunnelCalls += 1;
      return new Response("Rate Limited", { status: 429 });
    }
    return new Response(JSON.stringify({ choices: [{ message: { content: "OR OK" } }] }), { status: 200 });
  }) as typeof fetch;

  await withRequestDatabase(
    async () => {
      // Node 1 mengalami 429 pada Tunnel -> tulis cooldown ke KV
      expect(await generateLlmReply({ systemPrompt: "sys", userMessage: "p1", modelChoice: "auto:default" })).toBe("OR OK");
      expect(tunnelCalls).toBe(1);
      expect(kvStore.has("llm_cooldown:tunnel")).toBe(true);

      // Simulasikan Node/Isolate baru (reset memori lokal, KV masih menyimpan cooldown)
      resetLlmRouterState();
      expect(await generateLlmReply({ systemPrompt: "sys", userMessage: "p2", modelChoice: "auto:default" })).toBe("OR OK");
      // Tunnel langsung dilewati karena cooldown terbaca dari KV bersama!
      expect(tunnelCalls).toBe(1);
    },
    { modelKv: mockKv },
  );
});

test("Smart Bypass Orchestrator melewati tahap Planner untuk sapaan singkat dan AI Gateway URL dipakai", async () => {
  process.env.LLM_ENABLED = "true";
  process.env.LLM_API_KEY = "";
  process.env.LLM_BASE_URL = "";
  process.env.OPENROUTER_API_KEY = "or-key";
  process.env.OPENROUTER_BASE_URL = "";
  process.env.CF_AI_GATEWAY_URL = "https://gateway.ai.cloudflare.com/v1/acc123/daisuki-gw";
  process.env.CF_AIG_TOKEN = "aig-secret";
  process.env.CF_AI_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

  let plannerCalled = false;
  let gatewayCalled = false;
  let sawAigHeader = false;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith("https://gateway.ai.cloudflare.com/v1/acc123/daisuki-gw/openrouter")) {
      gatewayCalled = true;
      const headers = init?.headers as Record<string, string>;
      if (headers["cf-aig-authorization"] === "Bearer aig-secret") sawAigHeader = true;
    }
    return new Response(JSON.stringify({ choices: [{ message: { content: "Halo juga!" } }] }), { status: 200 });
  }) as typeof fetch;

  const mockAi = {
    async run() {
      plannerCalled = true;
      return { response: "Plan" };
    },
  };

  await withRequestDatabase(
    async () => {
      const reply = await generateLlmReply({
        systemPrompt: "konteks",
        userMessage: "halo pagi",
        modelChoice: "auto:orchestrator",
      });
      expect(reply).toBe("Halo juga!");
      expect(plannerCalled).toBe(false);
      expect(gatewayCalled).toBe(true);
      expect(sawAigHeader).toBe(true);
      expect(getLlmPoolSnapshot().ai_gateway_enabled).toBe(true);
    },
    { workersAi: mockAi },
  );
});
