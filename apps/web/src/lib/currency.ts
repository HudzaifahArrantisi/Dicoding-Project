export type DisplayCurrency = 'IDR' | 'USD'

export const DEFAULT_USD_IDR_RATE = 16_300

const CACHE_KEY = 'daisuki_usd_idr_rate_v1'
const CACHE_TTL_MS = 60 * 60 * 1000 // 1 jam

export interface ExchangeRateInfo {
  rate: number
  source: 'live' | 'fallback'
  updatedAt: string | null
}

function readCachedRate(): ExchangeRateInfo | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(CACHE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as {
      rate?: number
      updatedAt?: string | null
      fetchedAt?: number
    }
    if (
      typeof parsed.rate === 'number' &&
      parsed.rate > 5_000 &&
      parsed.rate < 50_000 &&
      typeof parsed.fetchedAt === 'number' &&
      Date.now() - parsed.fetchedAt < CACHE_TTL_MS
    ) {
      return {
        rate: parsed.rate,
        source: 'live',
        updatedAt: parsed.updatedAt ?? null,
      }
    }
  } catch {
    // Abaikan jika localStorage tidak tersedia
  }
  return null
}

function writeCachedRate(rate: number, updatedAt: string | null) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(
      CACHE_KEY,
      JSON.stringify({ rate, updatedAt, fetchedAt: Date.now() }),
    )
  } catch {
    // Abaikan jika storage penuh/diblokir
  }
}

export async function fetchUsdIdrRate(): Promise<ExchangeRateInfo> {
  const cached = readCachedRate()
  if (cached) return cached

  const endpoints = [
    async () => {
      const res = await fetch('https://open.er-api.com/v6/latest/USD', {
        signal: AbortSignal.timeout(4000),
      })
      if (!res.ok) return null
      const data = (await res.json()) as {
        rates?: { IDR?: number }
        time_last_update_utc?: string
      }
      const idr = data.rates?.IDR
      if (typeof idr === 'number' && idr > 5_000 && idr < 50_000) {
        return {
          rate: Math.round(idr),
          updatedAt: data.time_last_update_utc ?? null,
        }
      }
      return null
    },
    async () => {
      const res = await fetch(
        'https://api.frankfurter.app/latest?from=USD&to=IDR',
        { signal: AbortSignal.timeout(4000) },
      )
      if (!res.ok) return null
      const data = (await res.json()) as {
        rates?: { IDR?: number }
        date?: string
      }
      const idr = data.rates?.IDR
      if (typeof idr === 'number' && idr > 5_000 && idr < 50_000) {
        return {
          rate: Math.round(idr),
          updatedAt: data.date ?? null,
        }
      }
      return null
    },
  ]

  for (const attempt of endpoints) {
    try {
      const result = await attempt()
      if (result) {
        writeCachedRate(result.rate, result.updatedAt)
        return { rate: result.rate, source: 'live', updatedAt: result.updatedAt }
      }
    } catch {
      // Lanjut ke sumber berikutnya
    }
  }

  return {
    rate: DEFAULT_USD_IDR_RATE,
    source: 'fallback',
    updatedAt: null,
  }
}

export function formatMoney(
  idrAmount: number,
  currency: DisplayCurrency = 'IDR',
  usdRate = DEFAULT_USD_IDR_RATE,
): string {
  const safeIdr = Number.isFinite(idrAmount) ? idrAmount : 0
  if (currency === 'USD') {
    const safeRate = usdRate > 0 ? usdRate : DEFAULT_USD_IDR_RATE
    const usd = safeIdr / safeRate
    return usd.toLocaleString('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: usd > 0 && usd < 1000 ? 2 : 0,
      maximumFractionDigits: usd > 0 && usd < 1000 ? 2 : 2,
    })
  }
  return Math.round(safeIdr).toLocaleString('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  })
}
