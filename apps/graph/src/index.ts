interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  GRAPH_LOCAL_API?: string;
}

function logGraphHttp(method: string, pathname: string, status: number, started: number) {
  const isAsset = pathname !== "/" && pathname !== "/health" && /\.[a-z0-9]+$/i.test(pathname);
  if (isAsset && status < 400) return;
  const duration = (performance.now() - started).toFixed(1);
  console.log(`[HTTP] ${method.padEnd(6)} ${pathname} ${status} (${duration}ms)`);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const started = performance.now();
    const url = new URL(request.url);
    if (url.pathname === "/health") {
      const res = Response.json(
        {
          ok: true,
          service: "daisuki-graph",
          time: new Date().toISOString(),
        },
        {
          headers: {
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
          },
        },
      );
      if (env.GRAPH_LOCAL_API === "true") logGraphHttp(request.method, url.pathname, res.status, started);
      return res;
    }
    const response = await env.ASSETS.fetch(request);
    if (env.GRAPH_LOCAL_API !== "true") return response;

    const headers = new Headers(response.headers);
    const policy = headers.get("Content-Security-Policy");
    if (policy) {
      headers.set(
        "Content-Security-Policy",
        policy.replace(
          /connect-src\s+([^;]*)/,
          (_directive, sources: string) =>
            `connect-src ${sources} http://localhost:3000 http://127.0.0.1:3000 http://localhost:3001 http://127.0.0.1:3001`,
        ),
      );
    }
    const out = new Response(response.body, { status: response.status, headers });
    logGraphHttp(request.method, url.pathname, out.status, started);
    return out;
  },
};
