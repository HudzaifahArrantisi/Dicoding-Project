import { describe, expect, it } from 'bun:test'
import {
  applyOrderStatusEvent,
  parseInventoryEvent,
  RECONNECT_RESYNC_THRESHOLD_MS,
  shouldResyncOnReconnect,
} from './inventory-events'
import type { Order } from './inventory-types'

describe('inventory-events SSE helpers', () => {
  it('parses topics and valid orderUpdate payload', () => {
    const parsed = parseInventoryEvent(
      JSON.stringify({
        topics: ['orders', 'notifications', 'unknown_topic'],
        orderUpdate: {
          orderId: 'ord-1',
          orderNo: 'PO-2026-001',
          partnerId: 'p-1',
          partnerName: 'Kafe Senja',
          status: 'selesai',
          completedAt: '2026-12-02T10:00:00.000Z',
          deliveryCodeClaimedAt: '2026-12-02T10:00:00.000Z',
        },
      }),
    )

    expect(parsed.topics).toEqual(['orders', 'notifications'])
    expect(parsed.orderUpdate).toEqual({
      orderId: 'ord-1',
      orderNo: 'PO-2026-001',
      partnerId: 'p-1',
      partnerName: 'Kafe Senja',
      status: 'selesai',
      completedAt: '2026-12-02T10:00:00.000Z',
      deliveryCodeClaimedAt: '2026-12-02T10:00:00.000Z',
    })
  })

  it('optimistically updates matching order status to selesai in cache', () => {
    const orders: Order[] = [
      {
        id: 'ord-1',
        order_no: 'PO-2026-001',
        partner_id: 'p-1',
        partner_name: 'Kafe Senja',
        partner_type: 'kafe',
        status: 'dalam_pengiriman',
        status_label: 'Dalam Pengiriman',
        note: null,
        admin_note: null,
        rejected_reason: null,
        created_at: '2026-12-01T08:00:00.000Z',
        approved_at: '2026-12-01T09:00:00.000Z',
        shipped_at: '2026-12-01T10:00:00.000Z',
        completed_at: null,
        delivery_code_claimed_at: null,
        receipt_photo_present: false,
        receipt_proof_requested_at: null,
        items: [],
      },
      {
        id: 'ord-2',
        order_no: 'PO-2026-002',
        partner_id: 'p-2',
        partner_name: 'Hotel Mawar',
        partner_type: 'hotel',
        status: 'diproses',
        status_label: 'Menunggu Persetujuan',
        note: null,
        admin_note: null,
        rejected_reason: null,
        created_at: '2026-12-02T08:00:00.000Z',
        approved_at: null,
        shipped_at: null,
        completed_at: null,
        delivery_code_claimed_at: null,
        receipt_photo_present: false,
        receipt_proof_requested_at: null,
        items: [],
      },
    ]

    const updated = applyOrderStatusEvent(orders, {
      orderId: 'ord-1',
      orderNo: 'PO-2026-001',
      partnerId: 'p-1',
      partnerName: 'Kafe Senja',
      status: 'selesai',
      completedAt: '2026-12-02T10:15:00.000Z',
      deliveryCodeClaimedAt: '2026-12-02T10:15:00.000Z',
    })

    expect(updated?.[0]?.status).toBe('selesai')
    expect(updated?.[0]?.completed_at).toBe('2026-12-02T10:15:00.000Z')
    expect(updated?.[0]?.delivery_code_claimed_at).toBe('2026-12-02T10:15:00.000Z')
    expect(updated?.[1]?.status).toBe('diproses')
  })

  it('skips full topic resync after brief disconnects and resyncs only after long outages', () => {
    const t0 = 1_700_000_000_000
    expect(shouldResyncOnReconnect(null, t0)).toBe(false)
    expect(shouldResyncOnReconnect(t0, t0 + 15_000)).toBe(false)
    expect(shouldResyncOnReconnect(t0, t0 + RECONNECT_RESYNC_THRESHOLD_MS - 1)).toBe(false)
    expect(shouldResyncOnReconnect(t0, t0 + RECONNECT_RESYNC_THRESHOLD_MS)).toBe(true)
    expect(shouldResyncOnReconnect(t0, t0 + RECONNECT_RESYNC_THRESHOLD_MS + 30_000)).toBe(true)
  })
})
