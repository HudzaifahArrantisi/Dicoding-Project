export const RETAIL_PRICE_SEBLAK = 27_500;
export const RETAIL_PRICE_OTHER = 25_000;

export const OFFICIAL_RETAIL_PRICES = {
  "Seblak Jadul Instan": RETAIL_PRICE_SEBLAK,
  "Basreng Daun Jeruk": RETAIL_PRICE_OTHER,
  "Makaroni Daun Jeruk": RETAIL_PRICE_OTHER,
  "Keripik Pisang Rasa Coklat": RETAIL_PRICE_OTHER,
} as const;

export function retailPriceForProduct(name: string): number | null {
  return Object.prototype.hasOwnProperty.call(OFFICIAL_RETAIL_PRICES, name)
    ? OFFICIAL_RETAIL_PRICES[name as keyof typeof OFFICIAL_RETAIL_PRICES]
    : null;
}

export interface RecallLossItemInput {
  product_name: string;
  quantity: number;
}

export interface RecallLossSummary {
  total_qty: number;
  total_loss_rp: number;
  items: Array<{
    product_name: string;
    quantity: number;
    unit_price: number;
    loss_rp: number;
  }>;
}

/**
 * Menghitung estimasi total kerugian (Rp) dari daftar barang yang ditarik
 * berdasarkan harga normal resmi per produk.
 */
export function calculateRecallLoss(items: readonly RecallLossItemInput[]): RecallLossSummary {
  const normalized = items
    .filter((item) => Number(item.quantity) > 0)
    .map((item) => {
      const quantity = Math.max(0, Math.round(Number(item.quantity)));
      const unit_price = retailPriceForProduct(item.product_name) ?? 0;
      return {
        product_name: item.product_name,
        quantity,
        unit_price,
        loss_rp: quantity * unit_price,
      };
    });
  return {
    total_qty: normalized.reduce((sum, item) => sum + item.quantity, 0),
    total_loss_rp: normalized.reduce((sum, item) => sum + item.loss_rp, 0),
    items: normalized,
  };
}
