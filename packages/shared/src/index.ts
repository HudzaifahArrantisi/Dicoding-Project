export type StockStatus = "aman" | "waspada" | "kritis";
export {
  OFFICIAL_RETAIL_PRICES,
  RETAIL_PRICE_SEBLAK,
  RETAIL_PRICE_OTHER,
  retailPriceForProduct,
  calculateRecallLoss,
  type RecallLossItemInput,
  type RecallLossSummary,
} from "./retail-pricing";

export const STOCK_THRESHOLDS = { aman: 50, kritis: 20 } as const;

export function stockPercent(qty: number, parLevel: number): number {
  return parLevel > 0 ? (qty / parLevel) * 100 : 0;
}

export function getStockStatus(qty: number, parLevel: number): StockStatus {
  const pct = stockPercent(qty, parLevel);
  if (pct > STOCK_THRESHOLDS.aman) return "aman";
  if (pct > STOCK_THRESHOLDS.kritis) return "waspada";
  return "kritis";
}

export const STALE_AFTER_HOURS = 24;

export function isStale(updatedAt: Date | string, now = new Date()): boolean {
  const t = typeof updatedAt === "string" ? new Date(updatedAt) : updatedAt;
  return now.getTime() - t.getTime() > STALE_AFTER_HOURS * 60 * 60 * 1000;
}

export const ORDER_STATUSES = [
  "diproses",
  "ditunda",
  "disetujui",
  "dipacking",
  "dalam_pengiriman",
  "selesai",
  "ditolak",
  "dibatalkan",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  diproses: "Menunggu persetujuan",
  ditunda: "Ditunda · menunggu stok pabrik",
  disetujui: "Disetujui",
  dipacking: "Dipacking",
  dalam_pengiriman: "Dalam pengiriman",
  selesai: "Selesai",
  ditolak: "Ditolak",
  dibatalkan: "Dibatalkan",
};

export const ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  diproses: ["disetujui", "ditolak", "dibatalkan"],
  ditunda: ["diproses", "dibatalkan"],
  disetujui: ["dipacking", "dibatalkan"],
  dipacking: ["dalam_pengiriman"],
  dalam_pengiriman: ["selesai"],
  selesai: [],
  ditolak: [],
  dibatalkan: [],
};

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return ORDER_TRANSITIONS[from].includes(to);
}

export function isOrderStatus(value: string): value is OrderStatus {
  return ORDER_STATUSES.includes(value as OrderStatus);
}

export type UserRole = "admin" | "mitra" | "data_science" | "ai_engineer";
export type PartnerType = "hotel" | "restoran" | "kafe" | "minimarket";
