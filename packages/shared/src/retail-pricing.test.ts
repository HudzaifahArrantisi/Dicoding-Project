import { describe, expect, test } from "bun:test";
import { calculateRecallLoss } from "./retail-pricing";

describe("calculateRecallLoss", () => {
  test("calculates total qty and total loss per recalled item using official retail prices", () => {
    const result = calculateRecallLoss([
      { product_name: "Seblak Jadul Instan", quantity: 10 },
      { product_name: "Basreng Daun Jeruk", quantity: 33 },
      { product_name: "Makaroni Daun Jeruk", quantity: 0 },
    ]);

    expect(result.total_qty).toBe(43);
    expect(result.total_loss_rp).toBe(10 * 27_500 + 33 * 25_000);
    expect(result.items).toHaveLength(2);
    expect(result.items[0]?.loss_rp).toBe(275_000);
    expect(result.items[1]?.loss_rp).toBe(825_000);
  });
});
