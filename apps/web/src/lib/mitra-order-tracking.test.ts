import { describe, expect, test } from 'bun:test'
import {
  detectOrderStatusTransition,
  pickDefaultOrderStatusFilter,
  statusFilterButtonClass,
  type TrackableOrderSummary,
} from './mitra-order-tracking'

describe('pickDefaultOrderStatusFilter', () => {
  test('returns semua when there are no orders', () => {
    expect(pickDefaultOrderStatusFilter([])).toBe('semua')
  })

  test('focuses active order stage instead of staying on semua', () => {
    const orders: TrackableOrderSummary[] = [
      { id: '1', order_no: 'PO-001', status: 'selesai' },
      { id: '2', order_no: 'PO-002', status: 'dipacking' },
      { id: '3', order_no: 'PO-003', status: 'diproses' },
    ]
    expect(pickDefaultOrderStatusFilter(orders)).toBe('dipacking')
  })

  test('prioritizes dalam_pengiriman over dipacking and disetujui', () => {
    const orders: TrackableOrderSummary[] = [
      { id: '1', order_no: 'PO-001', status: 'disetujui' },
      { id: '2', order_no: 'PO-002', status: 'dipacking' },
      { id: '3', order_no: 'PO-003', status: 'dalam_pengiriman' },
    ]
    expect(pickDefaultOrderStatusFilter(orders)).toBe('dalam_pengiriman')
  })

  test('returns semua when all orders are already selesai, or ditolak if latest is ditolak', () => {
    expect(
      pickDefaultOrderStatusFilter([
        { id: '1', order_no: 'PO-001', status: 'ditolak' },
        { id: '2', order_no: 'PO-002', status: 'selesai' },
      ]),
    ).toBe('ditolak')

    expect(
      pickDefaultOrderStatusFilter([
        { id: '1', order_no: 'PO-001', status: 'selesai' },
        { id: '2', order_no: 'PO-002', status: 'selesai' },
      ]),
    ).toBe('semua')
  })

  test('returns semua if latest order is dibatalkan', () => {
    expect(
      pickDefaultOrderStatusFilter([
        { id: '1', order_no: 'PO-001', status: 'dibatalkan' },
        { id: '2', order_no: 'PO-002', status: 'selesai' },
      ]),
    ).toBe('semua')
  })
})

describe('detectOrderStatusTransition', () => {
  test('detects newly submitted order and targets diproses or ditunda', () => {
    const prev = new Map([['1', 'selesai' as const]])
    const next: TrackableOrderSummary[] = [
      { id: '2', order_no: 'PO-002', status: 'diproses' },
      { id: '1', order_no: 'PO-001', status: 'selesai' },
    ]

    expect(detectOrderStatusTransition(prev, next)).toEqual({
      status: 'diproses',
      orderNo: 'PO-002',
      kind: 'created',
    })
  })

  test('detects admin approval and packing transitions', () => {
    const prev = new Map([
      ['1', 'selesai' as const],
      ['2', 'diproses' as const],
    ])
    const approved: TrackableOrderSummary[] = [
      { id: '2', order_no: 'PO-002', status: 'disetujui' },
      { id: '1', order_no: 'PO-001', status: 'selesai' },
    ]
    expect(detectOrderStatusTransition(prev, approved)).toEqual({
      status: 'disetujui',
      orderNo: 'PO-002',
      kind: 'updated',
    })

    const prevApproved = new Map([
      ['1', 'selesai' as const],
      ['2', 'disetujui' as const],
    ])
    const packing: TrackableOrderSummary[] = [
      { id: '2', order_no: 'PO-002', status: 'dipacking' },
      { id: '1', order_no: 'PO-001', status: 'selesai' },
    ]
    expect(detectOrderStatusTransition(prevApproved, packing)).toEqual({
      status: 'dipacking',
      orderNo: 'PO-002',
      kind: 'updated',
    })
  })

  test('returns null when nothing changed', () => {
    const prev = new Map([['1', 'dipacking' as const]])
    const next: TrackableOrderSummary[] = [
      { id: '1', order_no: 'PO-001', status: 'dipacking' },
    ]
    expect(detectOrderStatusTransition(prev, next)).toBeNull()
  })
})

describe('statusFilterButtonClass', () => {
  test('applies colored backgrounds for active and populated status tabs', () => {
    expect(statusFilterButtonClass('dipacking', true, 1)).toContain('bg-indigo-700')
    expect(statusFilterButtonClass('dipacking', false, 1)).toContain('bg-indigo-50')
    expect(statusFilterButtonClass('disetujui', true, 1)).toContain('bg-order-disetujui')
    expect(statusFilterButtonClass('disetujui', false, 1)).toContain('bg-order-disetujui-bg')
    expect(statusFilterButtonClass('dalam_pengiriman', true, 1)).toContain('bg-order-pengiriman')
    expect(statusFilterButtonClass('ditolak', true, 1)).toContain('bg-crit')
    expect(statusFilterButtonClass('dipacking', false, 0)).toContain('bg-surface')
  })
})
