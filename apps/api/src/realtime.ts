import { Elysia } from "elysia";
import { getAuthUser, type AuthUser } from "./plugins/auth";
import { currentRealtimeHub, currentWaitUntil } from "./db/client";

export type InventoryTopic =
  | "orders"
  | "stocks"
  | "logs"
  | "products"
  | "notifications"
  | "metrics"
  | "partners"
  | "ai";

export type OrderStatusEvent = {
  orderId: string;
  orderNo: string;
  partnerId: string;
  partnerName?: string;
  status: string;
  completedAt?: string | null;
  deliveryCodeClaimedAt?: string | null;
};

export type InventoryEvent = {
  partnerId: string | null;
  topics: InventoryTopic[];
  orderUpdate?: OrderStatusEvent;
};

export type RealtimeTargetUser = {
  role: AuthUser["role"];
  partnerId: string | null;
};

type Subscriber = {
  user: RealtimeTargetUser;
  send: (payload: string) => void;
};

const subscribers = new Set<Subscriber>();
const encoder = new TextEncoder();

export function shouldDeliverInventoryEvent(
  subscriberUser: RealtimeTargetUser,
  event: Pick<InventoryEvent, "partnerId">,
): boolean {
  return (
    event.partnerId === null ||
    subscriberUser.role === "admin" ||
    subscriberUser.partnerId === event.partnerId
  );
}

export function formatInventorySseMessage(event: InventoryEvent): string {
  const data: { topics: InventoryTopic[]; orderUpdate?: OrderStatusEvent } = {
    topics: event.topics,
  };
  if (event.orderUpdate) {
    data.orderUpdate = event.orderUpdate;
  }
  return `event: inventory\ndata: ${JSON.stringify(data)}\n\n`;
}

function createSseResponse(
  targetSet: Set<Subscriber>,
  user: RealtimeTargetUser,
  validUntil: number,
  signal: AbortSignal,
): Response {
  let subscriber: Subscriber;
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let expires: ReturnType<typeof setTimeout> | undefined;

  const close = () => {
    if (heartbeat) clearInterval(heartbeat);
    if (expires) clearTimeout(expires);
    targetSet.delete(subscriber);
    signal.removeEventListener("abort", close);
  };

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      subscriber = {
        user,
        send(payload) {
          try {
            controller.enqueue(encoder.encode(payload));
          } catch {
            close();
          }
        },
      };
      targetSet.add(subscriber);
      controller.enqueue(encoder.encode("retry: 5000\nevent: ready\ndata: {}\n\n"));
      heartbeat = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(": heartbeat\n\n"));
        } catch {
          close();
        }
      }, 20_000);
      expires = setTimeout(() => {
        close();
        try {
          controller.close();
        } catch {
          // The browser may already have closed the connection.
        }
      }, Math.max(1, Math.min(60 * 60_000, validUntil - Date.now())));
      signal.addEventListener("abort", close, { once: true });
    },
    cancel: close,
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}

function broadcastToSet(targetSet: Set<Subscriber>, event: InventoryEvent): void {
  if (targetSet.size === 0) return;
  const payload = formatInventorySseMessage(event);
  for (const subscriber of targetSet) {
    if (shouldDeliverInventoryEvent(subscriber.user, event)) {
      subscriber.send(payload);
    }
  }
}

export function publishInventoryChange(event: InventoryEvent): void {
  // 1. Local in-memory subscribers (Bun single-process dev/server)
  broadcastToSet(subscribers, event);

  // 2. Cross-isolate Cloudflare Workers Durable Object hub
  const hub = currentRealtimeHub();
  if (hub) {
    const task = hub
      .fetch("https://realtime.internal/publish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(event),
      })
      .catch((error) => {
        console.error(
          "[SSE] Gagal mengirim event ke InventoryRealtimeHub:",
          error instanceof Error ? error.message : error,
        );
      });
    const waitUntil = currentWaitUntil();
    if (waitUntil) {
      waitUntil(task);
    } else {
      void task;
    }
  }
}

/**
 * Cloudflare Durable Object hub untuk menyalurkan Server-Sent Events (SSE)
 * lintas isolate Worker di produksi tanpa polling.
 */
export class InventoryRealtimeHub {
  private readonly hubSubscribers = new Set<Subscriber>();

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/publish" && request.method === "POST") {
      try {
        const event = (await request.json()) as InventoryEvent;
        if (event && Array.isArray(event.topics)) {
          broadcastToSet(this.hubSubscribers, event);
        }
        return new Response(JSON.stringify({ ok: true, subscribers: this.hubSubscribers.size }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      } catch {
        return new Response(JSON.stringify({ error: "Invalid event payload" }), {
          status: 400,
          headers: { "Content-Type": "application/json" },
        });
      }
    }

    if (url.pathname === "/subscribe" && request.method === "GET") {
      const role = url.searchParams.get("role") === "admin" ? "admin" : "mitra";
      const partnerId = url.searchParams.get("partnerId") || null;
      const validUntilParam = Number(url.searchParams.get("validUntil"));
      const validUntil = Number.isFinite(validUntilParam)
        ? validUntilParam
        : Date.now() + 60 * 60_000;

      return createSseResponse(
        this.hubSubscribers,
        { role, partnerId },
        validUntil,
        request.signal,
      );
    }

    return new Response("Not Found", { status: 404 });
  }
}

export const realtimeModule = new Elysia().get(
  "/events",
  async ({ headers, request, server }) => {
    const user = await getAuthUser(headers, false);
    if (!user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    }

    server?.timeout(request, 0);

    const hub = currentRealtimeHub();
    if (hub) {
      const subscribeUrl = new URL("https://realtime.internal/subscribe");
      subscribeUrl.searchParams.set("role", user.role);
      if (user.partnerId) {
        subscribeUrl.searchParams.set("partnerId", user.partnerId);
      }
      subscribeUrl.searchParams.set("validUntil", String(user.validUntil));
      return hub.fetch(new Request(subscribeUrl.toString(), { signal: request.signal }));
    }

    return createSseResponse(
      subscribers,
      { role: user.role, partnerId: user.partnerId },
      user.validUntil,
      request.signal,
    );
  },
);
