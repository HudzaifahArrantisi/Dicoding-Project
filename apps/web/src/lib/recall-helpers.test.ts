import { describe, expect, test } from 'bun:test'
import {
  extractPartnerRegion,
  formatRecallDateTimeLabel,
  formatRecallPeriodLabel,
  formatRecallScheduleLabel,
  getUniquePartnerRegions,
  selectFullWarehouseRecallAlert,
  toWibDateKey,
} from './recall-helpers'

describe('recall-helpers', () => {
  test('extractPartnerRegion groups Jakarta sub-regions and known cities', () => {
    expect(extractPartnerRegion('Hotel Arunika Jakarta Selatan')).toBe('Jakarta')
    expect(extractPartnerRegion('Hotel Cendana Jakarta Barat')).toBe('Jakarta')
    expect(extractPartnerRegion('Hotel Kencana Bekasi')).toBe('Bekasi')
    expect(extractPartnerRegion('kopken cijeruk')).toBe('Bogor')
  })

  test('getUniquePartnerRegions returns sorted unique regions', () => {
    expect(
      getUniquePartnerRegions([
        'Hotel Aruna Jakarta',
        'Hotel Nirwana Jakarta Utara',
        'Hotel Kencana Bekasi',
        'Hotel Melati Bogor',
      ]),
    ).toEqual(['Bekasi', 'Bogor', 'Jakarta'])
  })

  test('toWibDateKey and formatRecallScheduleLabel format WIB schedule dates', () => {
    const dateKey = toWibDateKey('2026-12-07T10:00:00.000Z')
    expect(dateKey).toBe('2026-12-07')
    expect(formatRecallScheduleLabel(dateKey)).toContain('2026')
  })

  test('recall period and detail labels show the complete WIB date', () => {
    const now = new Date('2026-12-07T12:00:00+07:00')
    expect(formatRecallPeriodLabel('2026-12-07T10:00:00.000Z', now)).toBe(
      'Hari ini, Senin, 7 Desember 2026',
    )
    expect(formatRecallPeriodLabel('2026-12-06T10:00:00.000Z', now)).toBe(
      'Minggu, 6 Desember 2026',
    )
    expect(formatRecallDateTimeLabel('2026-12-07T10:00:00.000Z')).toContain(
      'WIB',
    )
  })

  test('selectFullWarehouseRecallAlert detects pending recalls (full or partial) and completed zero-stock recalls', () => {
    const stocksAllZero = [
      { product_id: 'p1', current_qty: 0 },
      { product_id: 'p2', current_qty: 0 },
    ]
    const stocksPartial = [
      { product_id: 'p1', current_qty: 0 },
      { product_id: 'p2', current_qty: 12 },
    ]

    const pendingFull = selectFullWarehouseRecallAlert(
      [
        {
          id: 'r1',
          reason: 'Evaluasi stok cabang',
          status: 'pending',
          created_at: '2026-12-07T08:00:00.000Z',
          completed_at: null,
          items: [
            { product_id: 'p1', product_name: 'Seblak Jadul Instan', quantity: 10 },
            { product_id: 'p2', product_name: 'Basreng Daun Jeruk', quantity: 15 },
          ],
        },
      ],
      stocksAllZero,
    )
    expect(pendingFull).not.toBeNull()
    expect(pendingFull?.status).toBe('pending')
    expect(pendingFull?.isFullScope).toBe(true)
    expect(pendingFull?.totalQty).toBe(25)
    expect(pendingFull?.key).toBe('pending:r1')

    const partialRecall = selectFullWarehouseRecallAlert(
      [
        {
          id: 'r2',
          reason: 'Tarik sebagian',
          status: 'pending',
          created_at: '2026-12-07T08:00:00.000Z',
          completed_at: null,
          items: [
            { product_id: 'p1', product_name: 'Seblak Jadul Instan', quantity: 10 },
          ],
        },
      ],
      stocksPartial,
    )
    expect(partialRecall).not.toBeNull()
    expect(partialRecall?.status).toBe('pending')
    expect(partialRecall?.isFullScope).toBe(false)
    expect(partialRecall?.totalQty).toBe(10)
    expect(partialRecall?.key).toBe('pending:r2')

    const completedStillZero = selectFullWarehouseRecallAlert(
      [
        {
          id: 'r3',
          reason: 'Barang agak lama tidak terjual',
          status: 'completed',
          created_at: '2026-12-06T08:00:00.000Z',
          completed_at: '2026-12-07T09:00:00.000Z',
          items: [
            { product_id: 'p1', product_name: 'Seblak Jadul Instan', quantity: 8 },
            { product_id: 'p2', product_name: 'Basreng Daun Jeruk', quantity: 12 },
          ],
        },
      ],
      stocksAllZero,
    )
    expect(completedStillZero).not.toBeNull()
    expect(completedStillZero?.status).toBe('completed')
    expect(completedStillZero?.totalQty).toBe(20)
    expect(completedStillZero?.key).toBe('completed:r3')

    const completedAfterRestock = selectFullWarehouseRecallAlert(
      [
        {
          id: 'r3',
          reason: 'Barang agak lama tidak terjual',
          status: 'completed',
          created_at: '2026-12-06T08:00:00.000Z',
          completed_at: '2026-12-07T09:00:00.000Z',
          items: [
            { product_id: 'p1', product_name: 'Seblak Jadul Instan', quantity: 8 },
            { product_id: 'p2', product_name: 'Basreng Daun Jeruk', quantity: 12 },
          ],
        },
      ],
      stocksPartial,
    )
    expect(completedAfterRestock).toBeNull()
  })
})
