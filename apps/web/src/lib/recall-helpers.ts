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
