import type { OrderStatus } from '@daisuki/shared'

export type MitraOrderStatusFilter =
  | 'semua'
  | 'ditunda'
  | 'diproses'
  | 'disetujui'
  | 'dipacking'
  | 'dalam_pengiriman'
  | 'selesai'
  | 'ditolak'

export interface TrackableOrderSummary {
  id: string
  order_no: string
  status: OrderStatus
  created_at?: string
}

export interface OrderTrackingRedirect {
  status: MitraOrderStatusFilter
  orderNo: string
  kind: 'created' | 'updated'
  nonce: number
}

const TRACKABLE_FILTERS = new Set<Exclude<MitraOrderStatusFilter, 'semua'>>([
  'ditunda',
  'diproses',
  'disetujui',
  'dipacking',
  'dalam_pengiriman',
  'selesai',
  'ditolak',
])

const ACTIVE_STAGE_PRIORITY: readonly Exclude<MitraOrderStatusFilter, 'semua'>[] = [
  'dalam_pengiriman',
  'dipacking',
  'disetujui',
  'diproses',
  'ditunda',
]

const TRANSITION_PRIORITY: readonly Exclude<MitraOrderStatusFilter, 'semua'>[] = [
  'dalam_pengiriman',
  'dipacking',
  'disetujui',
  'ditolak',
  'diproses',
  'ditunda',
  'selesai',
]

export function isTrackableOrderFilter(
  status: OrderStatus,
): status is Exclude<MitraOrderStatusFilter, 'semua'> {
  return TRACKABLE_FILTERS.has(status as Exclude<MitraOrderStatusFilter, 'semua'>)
}

/**
 * Memilih tab status awal di halaman Lacak Mitra agar langsung menyorot pesanan
 * aktif atau terbaru alih-alih selalu berhenti di tab "Semua".
 */
export function pickDefaultOrderStatusFilter(
  orders: readonly TrackableOrderSummary[],
): MitraOrderStatusFilter {
  if (orders.length === 0) return 'semua'

  for (const stage of ACTIVE_STAGE_PRIORITY) {
    if (orders.some((order) => order.status === stage)) {
      return stage
    }
  }

  if (orders.every((order) => order.status === 'selesai')) {
    return 'semua'
  }

  const latest = orders[0]
  if (isTrackableOrderFilter(latest.status)) {
    return latest.status
  }

  return 'semua'
}

/**
 * Mendeteksi pesanan baru atau perubahan status pesanan dari admin pusat
 * agar tab Lacak otomatis mengarahkan mitra ke tab status terbaru.
 */
export function detectOrderStatusTransition(
  previousStatuses: ReadonlyMap<string, OrderStatus>,
  nextOrders: readonly TrackableOrderSummary[],
): Omit<OrderTrackingRedirect, 'nonce'> | null {
  const updatedOrders = nextOrders.filter((order) => {
    const prev = previousStatuses.get(order.id)
    return prev !== undefined && prev !== order.status
  })

  if (updatedOrders.length > 0) {
    for (const stage of TRANSITION_PRIORITY) {
      const matched = updatedOrders.find((order) => order.status === stage)
      if (matched && isTrackableOrderFilter(matched.status)) {
        return {
          status: matched.status,
          orderNo: matched.order_no,
          kind: 'updated',
        }
      }
    }

    const firstUpdated = updatedOrders[0]
    return {
      status: pickDefaultOrderStatusFilter(nextOrders),
      orderNo: firstUpdated.order_no,
      kind: 'updated',
    }
  }

  const createdOrder = nextOrders.find(
    (order) => !previousStatuses.has(order.id) && isTrackableOrderFilter(order.status),
  )
  if (createdOrder && isTrackableOrderFilter(createdOrder.status)) {
    return {
      status: createdOrder.status,
      orderNo: createdOrder.order_no,
      kind: 'created',
    }
  }

  return null
}

const STATUS_TAB_TONES: Record<
  MitraOrderStatusFilter,
  { active: string; hasItems: string; empty: string }
> = {
  semua: {
    active: 'border-ink-900 bg-ink-900 text-white shadow-xs',
    hasItems: 'border-line bg-paper text-ink-900 hover:border-ink-700 hover:bg-ink-50',
    empty: 'border-line bg-surface text-muted hover:border-ink-700 hover:bg-paper',
  },
  ditunda: {
    active: 'border-amber-700 bg-amber-700 text-white shadow-xs ring-2 ring-amber-300/70',
    hasItems: 'border-amber-300 bg-warn-bg text-warn-fg hover:bg-amber-100',
    empty: 'border-line bg-surface text-muted hover:border-amber-300 hover:bg-warn-bg/50 hover:text-warn-fg',
  },
  diproses: {
    active: 'border-order-diproses bg-order-diproses text-white shadow-xs ring-2 ring-order-diproses/25',
    hasItems: 'border-order-diproses/35 bg-order-diproses-bg text-order-diproses hover:bg-order-diproses-bg/80',
    empty: 'border-line bg-surface text-muted hover:border-order-diproses/35 hover:bg-order-diproses-bg/50 hover:text-order-diproses',
  },
  disetujui: {
    active: 'border-order-disetujui bg-order-disetujui text-white shadow-xs ring-2 ring-order-disetujui/25',
    hasItems: 'border-order-disetujui/35 bg-order-disetujui-bg text-order-disetujui hover:bg-order-disetujui-bg/80',
    empty: 'border-line bg-surface text-muted hover:border-order-disetujui/35 hover:bg-order-disetujui-bg/50 hover:text-order-disetujui',
  },
  dipacking: {
    active: 'border-indigo-700 bg-indigo-700 text-white shadow-xs ring-2 ring-indigo-300/70',
    hasItems: 'border-indigo-300 bg-indigo-50 text-indigo-800 hover:bg-indigo-100',
    empty: 'border-line bg-surface text-muted hover:border-indigo-300 hover:bg-indigo-50/70 hover:text-indigo-800',
  },
  dalam_pengiriman: {
    active: 'border-order-pengiriman bg-order-pengiriman text-white shadow-xs ring-2 ring-order-pengiriman/25',
    hasItems: 'border-order-pengiriman/35 bg-order-pengiriman-bg text-order-pengiriman hover:bg-order-pengiriman-bg/80',
    empty: 'border-line bg-surface text-muted hover:border-order-pengiriman/35 hover:bg-order-pengiriman-bg/50 hover:text-order-pengiriman',
  },
  selesai: {
    active: 'border-order-selesai bg-order-selesai text-white shadow-xs ring-2 ring-order-selesai/25',
    hasItems: 'border-order-selesai/35 bg-order-selesai-bg text-order-selesai hover:bg-order-selesai-bg/80',
    empty: 'border-line bg-surface text-muted hover:border-order-selesai/35 hover:bg-order-selesai-bg/50 hover:text-order-selesai',
  },
  ditolak: {
    active: 'border-crit bg-crit text-white shadow-xs ring-2 ring-crit/25',
    hasItems: 'border-order-ditolak/35 bg-order-ditolak-bg text-order-ditolak hover:bg-order-ditolak-bg/80',
    empty: 'border-line bg-surface text-muted hover:border-order-ditolak/35 hover:bg-order-ditolak-bg/50 hover:text-order-ditolak',
  },
}

export function statusFilterButtonClass(
  status: MitraOrderStatusFilter,
  active: boolean,
  count: number,
): string {
  const tone = STATUS_TAB_TONES[status]
  const stateClass = active ? tone.active : count > 0 ? tone.hasItems : tone.empty
  return `min-h-11 shrink-0 whitespace-nowrap rounded-lg border px-3 text-xs font-semibold transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900 ${stateClass}`
}
