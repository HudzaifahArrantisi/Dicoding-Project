const KNOWN_REGIONS = [
  'Jakarta',
  'Bekasi',
  'Bogor',
  'Depok',
  'Tangerang',
  'Bandung',
  'Semarang',
  'Surabaya',
  'Yogyakarta',
  'Solo',
  'Malang',
  'Denpasar',
  'Medan',
  'Palembang',
  'Sidoarjo',
  'Mataram',
  'Makassar',
  'Balikpapan',
  'Cijeruk',
] as const

/**
 * Mengekstrak nama daerah/kota utama dari nama mitra (mis. "Hotel Arunika Jakarta Selatan" -> "Jakarta").
 */
export function extractPartnerRegion(partnerName: string): string {
  const lower = partnerName.toLowerCase()
  for (const region of KNOWN_REGIONS) {
    if (lower.includes(region.toLowerCase())) {
      if (region === 'Cijeruk') return 'Bogor'
      return region
    }
  }
  const words = partnerName.trim().split(/\s+/)
  const lastWord = words[words.length - 1]
  return lastWord && lastWord.length >= 3 ? lastWord : 'Lainnya'
}

export function getUniquePartnerRegions(partnerNames: readonly string[]): string[] {
  const set = new Set<string>()
  for (const name of partnerNames) {
    set.add(extractPartnerRegion(name))
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'id-ID'))
}

const wibDateKeyFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Jakarta',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

const wibDateLabelFormatter = new Intl.DateTimeFormat('id-ID', {
  timeZone: 'Asia/Jakarta',
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})

const wibFullDateLabelFormatter = new Intl.DateTimeFormat('id-ID', {
  timeZone: 'Asia/Jakarta',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})

const wibDateTimeLabelFormatter = new Intl.DateTimeFormat('id-ID', {
  timeZone: 'Asia/Jakarta',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

export function toWibDateKey(isoDate: string): string {
  const date = new Date(isoDate)
  if (Number.isNaN(date.getTime())) return ''
  return wibDateKeyFormatter.format(date)
}

export function formatRecallPeriodLabel(isoDate: string, now = new Date()): string {
  const date = new Date(isoDate)
  if (Number.isNaN(date.getTime())) return isoDate

  const dateLabel = wibFullDateLabelFormatter.format(date)
  return toWibDateKey(isoDate) === toWibDateKey(now.toISOString())
    ? `Hari ini, ${dateLabel}`
    : dateLabel
}

export function formatRecallDateTimeLabel(isoDate: string): string {
  const date = new Date(isoDate)
  if (Number.isNaN(date.getTime())) return isoDate
  return `${wibDateTimeLabelFormatter.format(date)} WIB`
}

export function formatRecallScheduleLabel(isoOrDateKey: string): string {
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(isoOrDateKey)
    ? `${isoOrDateKey}T00:00:00+07:00`
    : isoOrDateKey
  const date = new Date(normalized)
  if (Number.isNaN(date.getTime())) return isoOrDateKey
  return wibDateLabelFormatter.format(date)
}

export interface RecallLikeItem {
  product_id: string
  product_name: string
  quantity: number
}

export interface RecallLike {
  id: string
  reason: string
  items: RecallLikeItem[]
  status: 'pending' | 'completed'
  created_at: string
  completed_at: string | null
}

export interface StockQtyLike {
  product_id: string
  current_qty: number
}

export interface FullWarehouseRecallAlert {
  key: string
  status: 'pending' | 'completed'
  isFullScope: boolean
  totalQty: number
  latestDateIso: string
  reasons: string[]
  items: RecallLikeItem[]
}

/**
 * Menentukan apakah mitra perlu menerima modal alert terpusat saat login:
 * - Selalu tampil bila ada penarikan aktif (status `pending`) agar mitra mengetahui produk yang ditarik
 *   dan menunggu penjemputan/pengiriman kembali ke Admin Pusat.
 * - Tetap tampil untuk penarikan `completed` terakhir apabila seluruh stok gudang mitra masih 0 pcs.
 */
export function selectFullWarehouseRecallAlert(
  recalls: readonly RecallLike[],
  stocks: readonly StockQtyLike[],
): FullWarehouseRecallAlert | null {
  if (recalls.length === 0 || stocks.length === 0) return null

  const totalProductCount = stocks.length
  const allStocksZero = stocks.every((stock) => stock.current_qty === 0)

  const pendingRecalls = recalls.filter((recall) => recall.status === 'pending')
  if (pendingRecalls.length > 0) {
    const mergedMap = new Map<string, RecallLikeItem>()
    for (const recall of pendingRecalls) {
      for (const item of recall.items) {
        if (item.quantity <= 0) continue
        const existing = mergedMap.get(item.product_id)
        if (!existing) {
          mergedMap.set(item.product_id, { ...item })
        } else {
          existing.quantity += item.quantity
        }
      }
    }
    const mergedItems = Array.from(mergedMap.values())
    if (mergedItems.length > 0) {
      const totalQty = mergedItems.reduce((sum, item) => sum + item.quantity, 0)
      const reasons = Array.from(
        new Set(pendingRecalls.map((r) => r.reason.trim()).filter(Boolean)),
      )
      const isFullScope = allStocksZero || mergedItems.length >= totalProductCount
      return {
        key: `pending:${pendingRecalls.map((r) => r.id).join(',')}`,
        status: 'pending',
        isFullScope,
        totalQty,
        latestDateIso: pendingRecalls[0].created_at,
        reasons,
        items: mergedItems,
      }
    }
  }

  if (allStocksZero) {
    const latestCompleted = recalls.find((recall) => recall.status === 'completed')
    if (latestCompleted) {
      const activeItems = latestCompleted.items.filter((item) => item.quantity > 0)
      if (activeItems.length > 0) {
        return {
          key: `completed:${latestCompleted.id}`,
          status: 'completed',
          isFullScope: true,
          totalQty: activeItems.reduce((sum, item) => sum + item.quantity, 0),
          latestDateIso: latestCompleted.completed_at ?? latestCompleted.created_at,
          reasons: latestCompleted.reason.trim() ? [latestCompleted.reason.trim()] : [],
          items: activeItems,
        }
      }
    }
  }

  return null
}
