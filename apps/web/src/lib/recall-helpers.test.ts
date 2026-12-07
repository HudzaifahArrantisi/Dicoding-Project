import { describe, expect, test } from 'bun:test'
import {
  extractPartnerRegion,
  formatRecallDateTimeLabel,
  formatRecallPeriodLabel,
  formatRecallScheduleLabel,
  getUniquePartnerRegions,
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
})
