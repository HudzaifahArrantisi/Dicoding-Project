import { describe, expect, it } from 'bun:test'
import {
  buildAdminOrderStatusBadges,
  formatOrderBadgesSummary,
} from './admin-order-badges'

describe('buildAdminOrderStatusBadges', () => {
  it('returns yellow, teal, and blue badges in workflow order for active statuses only', () => {
    const badges = buildAdminOrderStatusBadges({
      orders: [
        { status: 'selesai' },
        { status: 'ditolak' },
        { status: 'dibatalkan' },
        { status: 'dalam_pengiriman' },
        { status: 'dipacking' },
        { status: 'disetujui' },
        { status: 'diproses' },
        { status: 'ditunda' },
      ],
    })

    expect(badges.map((b) => ({ id: b.id, count: b.count }))).toEqual([
      { id: 'menunggu', count: 2 },
      { id: 'disetujui', count: 2 },
      { id: 'dalam_pengiriman', count: 1 },
    ])
  })

  it('omits statuses with zero orders and ignores completed or rejected orders', () => {
    const badges = buildAdminOrderStatusBadges({
      orders: [
        { status: 'dalam_pengiriman' },
        { status: 'selesai' },
        { status: 'ditolak' },
      ],
    })

    expect(badges).toHaveLength(1)
    expect(badges[0]?.id).toBe('dalam_pengiriman')
    expect(badges[0]?.count).toBe(1)
  })

  it('falls back to pending count before orders finish loading', () => {
    const badges = buildAdminOrderStatusBadges({
      orders: undefined,
      fallbackPendingCount: 3,
    })

    expect(badges).toHaveLength(1)
    expect(badges[0]?.id).toBe('menunggu')
    expect(badges[0]?.count).toBe(3)
  })

  it('returns empty array when orders are undefined and fallback is zero', () => {
    expect(buildAdminOrderStatusBadges({ orders: undefined })).toEqual([])
  })

  it('formats accessible summary text for tooltip and aria-label', () => {
    const summary = formatOrderBadgesSummary([
      { label: 'Menunggu Persetujuan', count: 1 },
      { label: 'Dalam Pengiriman', count: 2 },
    ])
    expect(summary).toBe('1 menunggu persetujuan, 2 dalam pengiriman')
  })
})
