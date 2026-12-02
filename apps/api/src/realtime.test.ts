import { describe, expect, it } from "bun:test";
import {
  InventoryRealtimeHub,
  formatInventorySseMessage,
  shouldDeliverInventoryEvent,
} from "./realtime";

describe("realtime SSE hub", () => {
  it("filters event delivery by role and partnerId", () => {
    expect(
      shouldDeliverInventoryEvent({ role: "admin", partnerId: null }, { partnerId: "p-1" }),
    ).toBe(true);
    expect(
      shouldDeliverInventoryEvent({ role: "mitra", partnerId: "p-1" }, { partnerId: "p-1" }),
    ).toBe(true);
    expect(
      shouldDeliverInventoryEvent({ role: "mitra", partnerId: "p-2" }, { partnerId: "p-1" }),
    ).toBe(false);
    expect(
      shouldDeliverInventoryEvent({ role: "mitra", partnerId: "p-2" }, { partnerId: null }),
    ).toBe(true);
  });

  it("formats SSE payload with topics and orderUpdate", () => {
    const raw = formatInventorySseMessage({
      partnerId: "p-1",
      topics: ["orders", "notifications"],
      orderUpdate: {
        orderId: "ord-1",
        orderNo: "PO-2026-001",
        partnerId: "p-1",
        partnerName: "Kafe Mawar",
        status: "selesai",
        completedAt: "2026-12-02T10:00:00.000Z",
        deliveryCodeClaimedAt: "2026-12-02T10:00:00.000Z",
      },
    });
    expect(raw.startsWith("event: inventory\ndata: ")).toBe(true);
    expect(raw.endsWith("\n\n")).toBe(true);
    const json = JSON.parse(raw.replace("event: inventory\ndata: ", "").trim());
    expect(json.topics).toEqual(["orders", "notifications"]);
    expect(json.orderUpdate.status).toBe("selesai");
    expect(json.orderUpdate.orderNo).toBe("PO-2026-001");
  });

  it("delivers published order completion event immediately to admin SSE subscriber via InventoryRealtimeHub", async () => {
    const hub = new InventoryRealtimeHub();
    const adminAbort = new AbortController();
    const otherMitraAbort = new AbortController();

    const adminRes = await hub.fetch(
      new Request(
        `https://realtime.internal/subscribe?role=admin&validUntil=${Date.now() + 60_000}`,
        { signal: adminAbort.signal },
      ),
    );
    const otherMitraRes = await hub.fetch(
      new Request(
        `https://realtime.internal/subscribe?role=mitra&partnerId=p-2&validUntil=${Date.now() + 60_000}`,
        { signal: otherMitraAbort.signal },
      ),
    );

    const adminReader = adminRes.body!.getReader();
    const otherMitraReader = otherMitraRes.body!.getReader();
    const decoder = new TextDecoder();

    // First chunk is the initial ready handshake
    const readyChunk = decoder.decode((await adminReader.read()).value);
    expect(readyChunk).toContain("event: ready");
    await otherMitraReader.read();

    // Simulate Mitra p-1 scanning barcode and completing order
    const pubRes = await hub.fetch(
      new Request("https://realtime.internal/publish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          partnerId: "p-1",
          topics: ["orders", "stocks", "notifications"],
          orderUpdate: {
            orderId: "ord-99",
            orderNo: "PO-2026-099",
            partnerId: "p-1",
            partnerName: "Hotel Melati",
            status: "selesai",
            completedAt: "2026-12-02T10:30:00.000Z",
          },
        }),
      }),
    );
    expect(pubRes.status).toBe(200);

    const eventChunk = decoder.decode((await adminReader.read()).value);
    expect(eventChunk).toContain("event: inventory");
    expect(eventChunk).toContain("PO-2026-099");
    expect(eventChunk).toContain('"status":"selesai"');

    // Clean up both streams
    adminAbort.abort();
    otherMitraAbort.abort();
    await adminReader.cancel();
    await otherMitraReader.cancel();
  });
});
