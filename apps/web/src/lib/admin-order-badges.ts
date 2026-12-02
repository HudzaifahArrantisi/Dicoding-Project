import type { OrderStatus } from '@daisuki/shared'

export type AdminOrderStatusBadgeId =
  | 'menunggu'
  | 'disetujui'
  | 'dalam_pengiriman'

export interface AdminOrderStatusBadge {
  id: AdminOrderStatusBadgeId
  label: string
  count: number
  activeClass: string
  idleClass: string
  dotClass: string
}

export interface AdminOrderStatusBadgeInput {
  orders?: ReadonlyArray<{ status: OrderStatus }>
  fallbackPendingCount?: number
}

const BADGE_CONFIG: ReadonlyArray<
  Omit<AdminOrderStatusBadge, 'count'> & {
    matches: (status: OrderStatus) => boolean
  }
> = [
  {
    id: 'menunggu',
    label: 'Menunggu Persetujuan',
    matches: (status) => status === 'diproses' || status === 'ditunda',
    activeClass: 'bg-amber-400 text-amber-950 ring-1 ring-amber-200/70',
    idleClass: 'bg-amber-400 text-amber-950 ring-1 ring-amber-500/35',
    dotClass: 'bg-amber-400',
  },
  {
    id: 'disetujui',
    label: 'Disetujui',
    matches: (status) => status === 'disetujui' || status === 'dipacking',
    activeClass: 'bg-[#128a95] text-white ring-1 ring-white/30',
    idleClass: 'bg-order-disetujui text-white ring-1 ring-order-disetujui/30',
    dotClass: 'bg-order-disetujui',
  },
  {
    id: 'dalam_pengiriman',
    label: 'Dalam Pengiriman',
    matches: (status) => status === 'dalam_pengiriman',
    activeClass: 'bg-blue-500 text-white ring-1 ring-white/30',
    idleClass: 'bg-blue-600 text-white ring-1 ring-blue-700/25',
    dotClass: 'bg-blue-500',
  },
]

export function buildAdminOrderStatusBadges({
  orders,
  fallbackPendingCount = 0,
}: AdminOrderStatusBadgeInput): AdminOrderStatusBadge[] {
  if (!orders) {
    if (fallbackPendingCount <= 0) return []
    const pendingConfig = BADGE_CONFIG[0]
    return [
      {
        id: pendingConfig.id,
        label: pendingConfig.label,
        count: fallbackPendingCount,
        activeClass: pendingConfig.activeClass,
        idleClass: pendingConfig.idleClass,
        dotClass: pendingConfig.dotClass,
      },
    ]
  }

  const badges: AdminOrderStatusBadge[] = []
  for (const config of BADGE_CONFIG) {
    const count = orders.reduce(
      (total, order) => total + Number(config.matches(order.status)),
      0,
    )
    if (count > 0) {
      badges.push({
        id: config.id,
        label: config.label,
        count,
        activeClass: config.activeClass,
        idleClass: config.idleClass,
        dotClass: config.dotClass,
      })
    }
  }
  return badges
}

export function formatOrderBadgesSummary(
  badges: ReadonlyArray<Pick<AdminOrderStatusBadge, 'label' | 'count'>>,
): string {
  return badges
    .map((badge) => `${badge.count} ${badge.label.toLowerCase()}`)
    .join(', ')
}
