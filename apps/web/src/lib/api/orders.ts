import { apiClient } from './client'
import type { Order, OrderStatus } from '@/lib/inventory-types'

export interface CreateOrderItemPayload {
  product_id: string
  qty_requested: number
}

export interface FinanceSummary {
  sales_estimate_today: string
  sales_estimate_current_week: string
  sales_estimate_7d: string
  sales_estimate_30d: string
  stock_outflow_units_today: number
  stock_outflow_units_current_week: number
  stock_outflow_units_7d: number
  current_week: number
  current_week_start_date: string
  current_week_end_date: string
  current_month_label: string
  today_day?: number
  stock_outflow_by_partner_current_week: Array<{ partner_id: string; gross: string; units: number }>
  stock_outflow_by_partner_7d: Array<{ partner_id: string; gross_7d: string; units_7d: number }>
}

export async function getFinanceSummary(): Promise<FinanceSummary> {
  const response = await apiClient.get<{ data: FinanceSummary }>('/orders/finance/summary')
  return response.data
}

export interface FinanceWeeklyHistoryWeek {
  week: number
  start_date: string
  end_date: string
  units: number
  gross: string
  partner_count: number
  is_current: boolean
  is_future: boolean
}

export interface FinanceWeeklyHistory {
  month: string
  month_label: string
  is_current_month: boolean
  current_week: number | null
  today_day: number
  weeks: FinanceWeeklyHistoryWeek[]
  total_units: number
  total_gross: string
}

export async function getFinanceWeeklyHistory(month?: string): Promise<FinanceWeeklyHistory> {
  const qs = month ? `?month=${encodeURIComponent(month)}` : ''
  const response = await apiClient.get<{ data: FinanceWeeklyHistory }>(`/orders/finance/weekly-history${qs}`)
  return response.data
}

export interface FinanceDailyHistoryDay {
  day_in_week: number
  day_of_month: number
  date: string
  day_label: string
  units: number
  gross: string
  partner_count: number
  is_today: boolean
}

export interface FinanceDailyHistory {
  month: string
  month_label: string
  week: number
  start_date: string
  end_date: string
  today_day: number
  day_in_week: number
  total_days_in_week: number
  days: FinanceDailyHistoryDay[]
  total_units: number
  total_gross: string
}

export async function getFinanceDailyHistory(): Promise<FinanceDailyHistory> {
  const response = await apiClient.get<{ data: FinanceDailyHistory }>('/orders/finance/daily-history')
  return response.data
}

export interface FinanceMonthlyHistoryMonth {
  month_number: number
  month: string
  month_label: string
  short_label: string
  units: number
  gross: string
  partner_count: number
  is_current: boolean
  is_future: boolean
}

export interface FinanceMonthlyHistory {
  year: number
  is_current_year: boolean
  current_month_number: number | null
  months: FinanceMonthlyHistoryMonth[]
  total_units: number
  total_gross: string
}

export async function getFinanceMonthlyHistory(year?: number): Promise<FinanceMonthlyHistory> {
  const qs = year !== undefined ? `?year=${encodeURIComponent(String(year))}` : ''
  const response = await apiClient.get<{ data: FinanceMonthlyHistory }>(`/orders/finance/monthly-history${qs}`)
  return response.data
}

export interface CreateOrderPayload {
  items: CreateOrderItemPayload[]
  note?: string
  allow_backorder?: boolean
}

export interface UpdateOrderPayload {
  items: CreateOrderItemPayload[]
  note?: string
}

export interface ApproveOrderItemPayload {
  product_id: string
  qty_approved: number
}

export interface ApproveOrderPayload {
  note?: string
  admin_note?: string
  items?: ApproveOrderItemPayload[]
}

export interface UpdateOrderStatusPayload {
  status: OrderStatus
  rejected_reason?: string
}

export interface ShipmentLogItem {
  id: string
  order_no: string
  partner_name: string
  status: OrderStatus
  shipped_at: string
  receipt_photo_data_url?: string | null
  receipt_photo_present?: boolean
  items: Array<{
    order_id: string
    product_name: string
    product_unit: string
    qty_approved: number | null
  }>
}

export type ShipmentLog = ShipmentLogItem

export interface ShipmentLogPage {
  total: number
  page: number
  page_size: number
  data: ShipmentLogItem[]
}

export interface ReceiptProofData {
  photo_data_url: string
  verified_at: string | null
}

/**
 * Mengambil daftar seluruh pesanan restock (opsional difilter berdasarkan partner_id).
 */
export async function getOrders(query?: { partner_id?: string }): Promise<Order[]> {
  const qs = query?.partner_id ? `?partner_id=${encodeURIComponent(query.partner_id)}` : ''
  const response = await apiClient.get<{ data: Order[] }>(`/orders${qs}`)
  return response.data
}

/**
 * Mengambil detail satu pesanan berdasarkan ID.
 */
export async function getOrderById(orderId: string): Promise<Order | null> {
  const orders = await getOrders()
  return orders.find((o) => o.id === orderId) ?? null
}

/**
 * Mengajukan pesanan restock multi-item baru dari mitra cabang ke gudang pusat.
 */
export async function createOrder(payload: CreateOrderPayload): Promise<{ status: string }> {
  return apiClient.post<{ status: string }>('/orders', payload)
}

/**
 * Mengubah rincian kuantitas atau catatan pesanan yang masih berstatus 'diproses'.
 */
export async function updateOrder(orderId: string, payload: UpdateOrderPayload): Promise<{ status: string }> {
  return apiClient.put<{ status: string }>(`/orders/${orderId}`, payload)
}

/**
 * Membatalkan pesanan restock (sebelum pengiriman).
 */
export async function cancelOrder(orderId: string): Promise<{ status: string }> {
  return apiClient.patch<{ status: string }>(`/orders/${orderId}/cancel`)
}

/**
 * Menyetujui kuantitas per item pesanan oleh Admin Daisuki Pusat.
 */
export async function approveOrder(orderId: string, payload: ApproveOrderPayload): Promise<{ status: string }> {
  return apiClient.patch<{ status: string }>(`/orders/${orderId}/approval`, payload)
}

/**
 * Mengubah status pesanan restock (misal: 'dalam_pengiriman' atau 'ditolak').
 */
export async function updateOrderStatus(orderId: string, payload: UpdateOrderStatusPayload): Promise<{ status: string }> {
  return apiClient.patch<{ status: string }>(`/orders/${orderId}/status`, payload)
}

/**
 * Mengubah status pesanan menjadi 'dalam_pengiriman' saat kurir ekspedisi berangkat.
 */
export async function shipOrder(orderId: string): Promise<{ status: string }> {
  return updateOrderStatus(orderId, { status: 'dalam_pengiriman' })
}

/**
 * Menolak pesanan dengan menyertakan alasan penolakan.
 */
export async function rejectOrder(orderId: string, reason: string): Promise<{ status: string }> {
  return updateOrderStatus(orderId, { status: 'ditolak', rejected_reason: reason })
}

/**
 * Memverifikasi penerimaan pengiriman oleh mitra cabang menggunakan kode resi (barcode/QR).
 */
export async function confirmOrderReceipt(orderId: string, code: string): Promise<{ status: string }> {
  return apiClient.post<{ status: string }>(`/orders/${orderId}/verify-delivery`, { code })
}

/**
 * Mengambil data foto bukti penerimaan pesanan.
 */
export async function getOrderReceiptProof(orderId: string): Promise<ReceiptProofData> {
  const response = await apiClient.get<{ data: ReceiptProofData } | ReceiptProofData>(`/orders/${orderId}/receipt-proof`)
  if ('data' in response) {
    return response.data
  }
  return response
}

/**
 * Mengunggah foto bukti fisik penerimaan resi oleh mitra cabang.
 */
export async function uploadReceiptProof(orderId: string, photoDataUrl: string): Promise<{ status: string }> {
  return apiClient.patch<{ status: string }>(`/orders/${orderId}/receipt-proof`, { photo_data_url: photoDataUrl })
}

/**
 * Meminta ulang foto bukti penerimaan pesanan oleh admin pusat jika belum jelas.
 */
export async function requestReceiptProof(orderId: string): Promise<{ status: string }> {
  return apiClient.patch<{ status: string }>(`/orders/${orderId}/request-receipt-proof`)
}

/**
 * Mengambil log pengiriman dengan pagination untuk admin pusat.
 */
export async function getShipmentLogs(page = 1, pageSize = 10): Promise<ShipmentLogPage> {
  return apiClient.get<ShipmentLogPage>(`/admin/shipment-logs?page=${page}&page_size=${pageSize}`)
}

