export interface PartnerStockRow {
  product_id: string
  current_qty: number
}

export interface ExpectedRecallItem {
  product_id: string
  current_qty: number
}

export interface PendingRecallItem {
  product_id: string
  quantity: number
}

export type RecallSelectionResult =
  | { ok: true; targets: PartnerStockRow[]; total: number }
  | { ok: false; status: 409 | 422; error: string }

export function resolveRecallTargets(params: {
  stocks: ReadonlyArray<PartnerStockRow>
  expectedItems: ReadonlyArray<ExpectedRecallItem>
  selectedProductIds?: ReadonlyArray<string>
  pendingRecallItems: ReadonlyArray<PendingRecallItem>
}): RecallSelectionResult {
  const { stocks, expectedItems, selectedProductIds, pendingRecallItems } = params

  const stockByProductId = new Map(stocks.map((s) => [s.product_id, s]))
  const pendingProductIds = new Set(
    pendingRecallItems
      .filter((item) => item.quantity > 0)
      .map((item) => item.product_id),
  )

  let targets: PartnerStockRow[]

  if (selectedProductIds && selectedProductIds.length > 0) {
    const uniqueSelected = Array.from(new Set(selectedProductIds))
    const missing = uniqueSelected.find((id) => !stockByProductId.has(id))
    if (missing) {
      return {
        ok: false,
        status: 422,
        error: "Produk yang dipilih untuk ditarik tidak ditemukan pada stok mitra",
      }
    }
    const alreadyPending = uniqueSelected.some((id) => pendingProductIds.has(id))
    if (alreadyPending) {
      return {
        ok: false,
        status: 409,
        error: "Sebagian kategori yang dipilih masih menunggu penjemputan dari penarikan sebelumnya",
      }
    }
    targets = uniqueSelected.map((id) => stockByProductId.get(id)!)
  } else {
    if (pendingProductIds.size > 0) {
      return {
        ok: false,
        status: 409,
        error: "Penarikan sebelumnya masih menunggu penjemputan",
      }
    }
    targets = [...stocks]
  }

  const expectedByProductId = new Map(
    expectedItems.map((item) => [item.product_id, item.current_qty]),
  )

  const stale = targets.some(
    (stock) => expectedByProductId.get(stock.product_id) !== stock.current_qty,
  )
  if (stale) {
    return {
      ok: false,
      status: 409,
      error: "Stok berubah sejak dialog dibuka. Periksa jumlah terbaru sebelum mengulangi penarikan",
    }
  }

  const nonZeroTargets = targets.filter((stock) => stock.current_qty > 0)
  const total = nonZeroTargets.reduce((sum, stock) => sum + stock.current_qty, 0)
  if (total === 0) {
    return {
      ok: false,
      status: 422,
      error: "Stok pada kategori yang dipilih sudah 0",
    }
  }

  return { ok: true, targets: nonZeroTargets, total }
}
