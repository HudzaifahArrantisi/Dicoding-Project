import { expect, test } from "bun:test";
import { createLoadBalancerHandler, type BackendNode } from "./router";

function makeNode(
  name: string,
  role: "primary" | "replica",
  handler: (req: Request) => Promise<Response>,
): BackendNode {
  return { name, role, service: { fetch: handler } };
}

test("round-robin membagi request secara bergilir ke 3 node dengan header X-Served-By", async () => {
  const lb = createLoadBalancerHandler();
  const hits: string[] = [];
  const nodes: BackendNode[] = [
    makeNode("daisuki-api", "primary", async () => {
      hits.push("node-1");
      return new Response("ok-1", { status: 200 });
    }),
    makeNode("daisuki-api-2", "replica", async () => {
      hits.push("node-2");
      return new Response("ok-2", { status: 200 });
    }),
    makeNode("daisuki-api-3", "replica", async () => {
      hits.push("node-3");
      return new Response("ok-3", { status: 200 });
    }),
  ];

  const servedBy: Array<string | null> = [];
  for (let i = 0; i < 4; i++) {
    const res = await lb.handle(new Request("https://api.daisuki.my.id/v1/health"), nodes);
    expect(res.status).toBe(200);
    expect(res.headers.get("X-Load-Balancer")).toBe("daisuki-api-lb");
    expect(res.headers.get("X-LB-Strategy")).toBe("round-robin");
    servedBy.push(res.headers.get("X-Served-By"));
  }

  expect(servedBy).toEqual(["daisuki-api", "daisuki-api-2", "daisuki-api-3", "daisuki-api"]);
  expect(hits).toEqual(["node-1", "node-2", "node-3", "node-1"]);
});

test("failover otomatis pada GET saat Node 1 merespons 503 dan menandai Node 1 cooldown", async () => {
  let fakeNow = 1_000_000;
  const lb = createLoadBalancerHandler({ cooldownMs: 15_000, now: () => fakeNow });
  const hits: string[] = [];
  const nodes: BackendNode[] = [
    makeNode("daisuki-api", "primary", async () => {
      hits.push("node-1");
      return new Response("Service Unavailable", { status: 503 });
    }),
    makeNode("daisuki-api-2", "replica", async () => {
      hits.push("node-2");
      return new Response("ok-2", { status: 200 });
    }),
    makeNode("daisuki-api-3", "replica", async () => {
      hits.push("node-3");
      return new Response("ok-3", { status: 200 });
    }),
  ];

  // Request 1: Node 1 -> 503 -> failover otomatis ke Node 2
  const res1 = await lb.handle(new Request("https://api.daisuki.my.id/v1/orders"), nodes);
  expect(res1.status).toBe(200);
  expect(res1.headers.get("X-Served-By")).toBe("daisuki-api-2");
  expect(res1.headers.get("X-LB-Attempts")).toBe("2");

  // Status LB melaporkan Node 1 sedang cooldown
  const statusRes = await lb.handle(new Request("https://api.daisuki.my.id/v1/lb/status"), nodes);
  const statusBody = (await statusRes.json()) as {
    pool_size: number;
    nodes: Array<{ name: string; healthy: boolean; served_requests: number; failed_requests: number }>;
  };
  expect(statusBody.pool_size).toBe(3);
  expect(statusBody.nodes[0]).toMatchObject({ name: "daisuki-api", healthy: false, failed_requests: 1 });
  expect(statusBody.nodes[1]).toMatchObject({ name: "daisuki-api-2", healthy: true, served_requests: 1 });

  // Request 2 & 3 selama cooldown hanya mengenai Node 2 dan Node 3 (skip Node 1)
  const res2 = await lb.handle(new Request("https://api.daisuki.my.id/v1/orders"), nodes);
  const res3 = await lb.handle(new Request("https://api.daisuki.my.id/v1/orders"), nodes);
  expect(res2.headers.get("X-Served-By")).toBe("daisuki-api-2");
  expect(res3.headers.get("X-Served-By")).toBe("daisuki-api-3");
  expect(hits).toEqual(["node-1", "node-2", "node-2", "node-3"]);

  // Setelah cooldown lewat, Node 1 bisa dicoba kembali
  fakeNow += 20_000;
  const statusAfter = (await (
    await lb.handle(new Request("https://api.daisuki.my.id/v1/lb/status"), nodes)
  ).json()) as { nodes: Array<{ name: string; healthy: boolean }> };
  expect(statusAfter.nodes[0]?.healthy).toBe(true);
});

test("mutasi POST tidak di-retry otomatis agar transaksi stok/pesanan tidak dobel", async () => {
  const lb = createLoadBalancerHandler();
  const hits: string[] = [];
  const nodes: BackendNode[] = [
    makeNode("daisuki-api", "primary", async () => {
      hits.push("node-1");
      return new Response("Bad Gateway", { status: 502 });
    }),
    makeNode("daisuki-api-2", "replica", async () => {
      hits.push("node-2");
      return new Response("ok-2", { status: 200 });
    }),
  ];

  const res = await lb.handle(
    new Request("https://api.daisuki.my.id/v1/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: [] }),
    }),
    nodes,
  );
  expect(res.status).toBe(502);
  expect(res.headers.get("X-Served-By")).toBe("daisuki-api");
  expect(res.headers.get("X-LB-Attempts")).toBe("1");
  expect(hits).toEqual(["node-1"]);
});

test("SSE /v1/events diteruskan langsung tanpa retry", async () => {
  const lb = createLoadBalancerHandler();
  const nodes: BackendNode[] = [
    makeNode("daisuki-api", "primary", async () => {
      return new Response("data: {\"type\":\"connected\"}\n\n", {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      });
    }),
  ];

  const res = await lb.handle(
    new Request("https://api.daisuki.my.id/v1/events", {
      headers: { Accept: "text/event-stream" },
    }),
    nodes,
  );
  expect(res.status).toBe(200);
  expect(res.headers.get("Content-Type")).toBe("text/event-stream");
  expect(res.headers.get("X-Served-By")).toBe("daisuki-api");
  expect(await res.text()).toContain("connected");
});
