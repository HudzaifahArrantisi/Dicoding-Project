import { describe, expect, it } from "bun:test";
import { resolveRecallTargets } from "./recall-helpers";

const stocks = [
  { product_id: "p1", current_qty: 50 },
  { product_id: "p2", current_qty: 30 },
  { product_id: "p3", current_qty: 0 },
  { product_id: "p4", current_qty: 20 },
];

describe("resolveRecallTargets", () => {
  it("recalls all non-zero products when selectedProductIds is omitted", () => {
    const result = resolveRecallTargets({
      stocks,
      expectedItems: stocks,
      pendingRecallItems: [],
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.targets.map((t) => t.product_id)).toEqual(["p1", "p2", "p4"]);
      expect(result.total).toBe(100);
    }
  });

  it("recalls only selected products while leaving unselected ones untouched", () => {
    const result = resolveRecallTargets({
      stocks,
      expectedItems: [
        { product_id: "p1", current_qty: 50 },
        { product_id: "p4", current_qty: 20 },
      ],
      selectedProductIds: ["p1", "p4"],
      pendingRecallItems: [],
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.targets.map((t) => t.product_id)).toEqual(["p1", "p4"]);
      expect(result.total).toBe(70);
    }
  });

  it("allows recalling another category even when a different category is already pending pickup", () => {
    const result = resolveRecallTargets({
      stocks,
      expectedItems: [{ product_id: "p2", current_qty: 30 }],
      selectedProductIds: ["p2"],
      pendingRecallItems: [{ product_id: "p1", quantity: 50 }],
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.targets).toEqual([{ product_id: "p2", current_qty: 30 }]);
      expect(result.total).toBe(30);
    }
  });

  it("blocks recall when selected category is already pending pickup", () => {
    const result = resolveRecallTargets({
      stocks,
      expectedItems: [{ product_id: "p1", current_qty: 50 }],
      selectedProductIds: ["p1"],
      pendingRecallItems: [{ product_id: "p1", quantity: 50 }],
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(409);
    }
  });

  it("returns 409 when stock changed since modal opened", () => {
    const result = resolveRecallTargets({
      stocks,
      expectedItems: [{ product_id: "p1", current_qty: 45 }],
      selectedProductIds: ["p1"],
      pendingRecallItems: [],
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(409);
    }
  });

  it("returns 422 when all selected products already have zero stock", () => {
    const result = resolveRecallTargets({
      stocks,
      expectedItems: [{ product_id: "p3", current_qty: 0 }],
      selectedProductIds: ["p3"],
      pendingRecallItems: [],
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(422);
    }
  });
});
