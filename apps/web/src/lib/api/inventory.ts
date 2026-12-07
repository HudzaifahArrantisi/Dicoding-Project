import { apiClient, apiRequest } from './client'
import type { StockItem } from '@/lib/inventory-types'

export interface RestockRecommendation {
  id: string
  partner_id: string
  partner_name: string
  product_id: string
  product_name: string
  product_sku: string
  forecast_qty: number
  suggested_qty: number
  days_of_cover: number
  model_version: string
  generated_at: string
}

/**
 * Mengambil data inventaris stok cabang (beserta status kesehatan stok, par level, dan kalkulasi persentase).
 * Mitra cabang otomatis hanya melihat stok tokonya sendiri; Admin dapat menyaring berdasarkan partner_id.
 */
export async function getStocks(query?: { partner_id?: string }): Promise<StockItem[]> {
  const qs = query?.partner_id ? `?partner_id=${encodeURIComponent(query.partner_id)}` : ''
  const response = await apiClient.get<{ data: StockItem[]; total: number }>(`/stocks${qs}`)
  return response.data
}

export interface StockRecall {
  id: string
  partner_id: string
  partner_name: string
  reason: string
  items: Array<{ product_id: string; product_name: string; quantity: number }>
  status: 'pending' | 'completed'
  mitra_ready_at: string | null
  mitra_ready_note: string | null
  mitra_ready_photo_url: string | null
  pickup_photo_url: string | null
  pickup_note: string | null
  created_at: string
  completed_at: string | null
}

export async function getStockRecalls(): Promise<StockRecall[]> {
  const response = await apiRequest<{ data: StockRecall[] }>('/stocks/recalls')
  return response.data
}

export async function createStockRecall(
  partnerId: string,
  reason: string,
  expectedItems: Array<{ product_id: string; current_qty: number }>,
  productIds?: string[],
): Promise<{ id: string; total: number; count?: number }> {
  const response = await apiRequest<{ data: { id: string; total: number; count?: number } }>(
    `/stocks/partners/${partnerId}/recalls`,
    {
      method: 'POST',
      body: JSON.stringify({
        reason,
        expected_items: expectedItems,
        ...(productIds && productIds.length > 0 ? { product_ids: productIds } : {}),
      }),
    },
  )
  return response.data
}

export async function markStockRecallReady(
  id: string,
  payload?: { note?: string; photo_data_url?: string },
): Promise<void> {
  await apiRequest(`/stocks/recalls/${id}/ready`, {
    method: 'PATCH',
    body: JSON.stringify(payload ?? {}),
  })
}

export async function completeStockRecall(
  id: string,
  payload?: { pickup_note?: string; pickup_photo_data_url?: string },
): Promise<void> {
  await apiRequest(`/stocks/recalls/${id}/complete`, {
    method: 'PATCH',
    body: JSON.stringify(payload ?? {}),
  })
}

/**
 * Mengambil rekomendasi restock otomatis dari model Data Science/AI.
 */
export async function getRestockRecommendations(query?: { partner_id?: string }): Promise<RestockRecommendation[]> {
  const qs = query?.partner_id ? `?partner_id=${encodeURIComponent(query.partner_id)}` : ''
  const response = await apiClient.get<{ data: RestockRecommendation[] }>(`/stocks/recommendations${qs}`)
  return response.data
}

