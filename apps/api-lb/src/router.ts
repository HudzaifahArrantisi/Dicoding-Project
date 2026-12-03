export type ServiceBindingLike = {
  fetch(request: Request): Promise<Response>;
};

export interface BackendNode {
  name: string;
  role: "primary" | "replica";
  service: ServiceBindingLike;
}

export interface LoadBalancerOptions {
  cooldownMs?: number;
  now?: () => number;
}

const DEFAULT_COOLDOWN_MS = 15_000;
const IDEMPOTENT_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const FAILOVER_STATUSES = new Set([502, 503, 504, 520, 521, 522, 523, 524]);

function isSseRequest(request: Request): boolean {
  const url = new URL(request.url);
  if (url.pathname.endsWith("/events")) return true;
  const accept = request.headers.get("accept") || "";
  return accept.includes("text/event-stream");
}

function withLoadBalancerHeaders(response: Response, nodeName: string, attempts: number): Response {
  const headers = new Headers(response.headers);
  headers.set("X-Served-By", nodeName);
  headers.set("X-Load-Balancer", "daisuki-api-lb");
  headers.set("X-LB-Strategy", "round-robin");
  headers.set("X-LB-Attempts", String(attempts));
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export function createLoadBalancerHandler(options: LoadBalancerOptions = {}) {
  let cursor = 0;
  const cooldownUntil = new Map<string, number>();
  const servedCount = new Map<string, number>();
  const errorCount = new Map<string, number>();
  const nowFn = options.now ?? (() => Date.now());
  const defaultCooldownMs = options.cooldownMs ?? DEFAULT_COOLDOWN_MS;

  function selectOrderedNodes(nodes: BackendNode[]): BackendNode[] {
    if (nodes.length <= 1) return nodes;
    const start = cursor % nodes.length;
    cursor = (cursor + 1) % 1_000_000;
    const rotated = [...nodes.slice(start), ...nodes.slice(0, start)];

    const now = nowFn();
    const healthy: BackendNode[] = [];
    const cooling: BackendNode[] = [];
    for (const node of rotated) {
      if ((cooldownUntil.get(node.name) ?? 0) > now) cooling.push(node);
      else healthy.push(node);
    }
    return [...healthy, ...cooling];
  }

  function buildStatusResponse(nodes: BackendNode[]): Response {
    const now = nowFn();
    const payload = {
      status: "ok",
      balancer: "daisuki-api-lb",
      strategy: "round-robin",
      failover_methods: ["GET", "HEAD", "OPTIONS"],
      pool_size: nodes.length,
      nodes: nodes.map((node) => {
        const until = cooldownUntil.get(node.name) ?? 0;
        return {
          name: node.name,
          role: node.role,
          healthy: until <= now,
          cooldown_remaining_ms: Math.max(0, until - now),
          served_requests: servedCount.get(node.name) ?? 0,
          failed_requests: errorCount.get(node.name) ?? 0,
        };
      }),
      checked_at: new Date(now).toISOString(),
    };
    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Load-Balancer": "daisuki-api-lb",
        "X-LB-Strategy": "round-robin",
      },
    });
  }

  async function handle(
    request: Request,
    nodes: BackendNode[],
    cooldownOverrideMs?: number,
  ): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "GET" && (url.pathname === "/v1/lb/status" || url.pathname === "/lb/status")) {
      return buildStatusResponse(nodes);
    }

    if (nodes.length === 0) {
      return new Response(JSON.stringify({ error: "Tidak ada backend node yang tersedia." }), {
        status: 503,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "X-Load-Balancer": "daisuki-api-lb",
        },
      });
    }

    const effectiveCooldownMs =
      cooldownOverrideMs !== undefined && Number.isFinite(cooldownOverrideMs) && cooldownOverrideMs >= 0
        ? cooldownOverrideMs
        : defaultCooldownMs;

    const ordered = selectOrderedNodes(nodes);
    const canRetryFailover = IDEMPOTENT_METHODS.has(request.method.toUpperCase()) && !isSseRequest(request);
    const maxAttempts = canRetryFailover ? ordered.length : 1;

    let lastResponse: Response | null = null;
    let lastNodeName = ordered[0].name;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const node = ordered[attempt];
      lastNodeName = node.name;
      try {
        const forwarded = attempt === 0 ? request : new Request(request.url, {
          method: request.method,
          headers: request.headers,
        });
        const response = await node.service.fetch(forwarded);
        if (canRetryFailover && FAILOVER_STATUSES.has(response.status) && attempt + 1 < maxAttempts) {
          errorCount.set(node.name, (errorCount.get(node.name) ?? 0) + 1);
          if (effectiveCooldownMs > 0) cooldownUntil.set(node.name, nowFn() + effectiveCooldownMs);
          lastResponse = response;
          continue;
        }
        cooldownUntil.delete(node.name);
        servedCount.set(node.name, (servedCount.get(node.name) ?? 0) + 1);
        return withLoadBalancerHeaders(response, node.name, attempt + 1);
      } catch (error) {
        errorCount.set(node.name, (errorCount.get(node.name) ?? 0) + 1);
        if (effectiveCooldownMs > 0) cooldownUntil.set(node.name, nowFn() + effectiveCooldownMs);
        console.warn(
          `[API-LB] Node ${node.name} gagal memproses ${request.method} ${url.pathname}:`,
          error instanceof Error ? error.message : "Error",
        );
        if (attempt + 1 >= maxAttempts) {
          return new Response(
            JSON.stringify({
              error: "Layanan backend sedang tidak tersedia. Silakan coba kembali beberapa saat lagi.",
              last_node: lastNodeName,
            }),
            {
              status: 503,
              headers: {
                "Content-Type": "application/json; charset=utf-8",
                "X-Served-By": lastNodeName,
                "X-Load-Balancer": "daisuki-api-lb",
                "X-LB-Strategy": "round-robin",
                "X-LB-Attempts": String(attempt + 1),
              },
            },
          );
        }
      }
    }

    if (lastResponse) {
      return withLoadBalancerHeaders(lastResponse, lastNodeName, maxAttempts);
    }

    return new Response(JSON.stringify({ error: "Gateway timeout." }), {
      status: 504,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "X-Load-Balancer": "daisuki-api-lb",
      },
    });
  }

  return { handle };
}
