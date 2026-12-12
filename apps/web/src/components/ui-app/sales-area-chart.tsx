import { useId, useMemo, useState } from 'react'
import { DEFAULT_USD_IDR_RATE, formatMoney, type DisplayCurrency } from '@/lib/currency'

export interface SalesAreaChartPoint {
  id: string
  shortLabel: string
  fullLabel: string
  value: number
  units: number
  partnerCount?: number
  isCurrent?: boolean
  isFuture?: boolean
}

function formatCompactMoney(
  value: number,
  currency: DisplayCurrency = 'IDR',
  usdRate: number = DEFAULT_USD_IDR_RATE,
): string {
  if (currency === 'USD') {
    const safeRate = usdRate > 0 ? usdRate : DEFAULT_USD_IDR_RATE
    const usd = value / safeRate
    if (usd <= 0) return '$0'
    if (usd >= 1_000_000) {
      const num = usd / 1_000_000
      return `$${num % 1 === 0 ? num.toFixed(0) : num.toFixed(1)}M`
    }
    if (usd >= 1_000) {
      const num = usd / 1_000
      return `$${num % 1 === 0 ? num.toFixed(0) : num.toFixed(1)}K`
    }
    return `$${Math.round(usd).toLocaleString('en-US')}`
  }
  if (value <= 0) return 'Rp 0'
  if (value >= 1_000_000_000) {
    const num = value / 1_000_000_000
    return `Rp ${num % 1 === 0 ? num.toFixed(0) : num.toFixed(1).replace('.', ',')} M`
  }
  if (value >= 1_000_000) {
    const num = value / 1_000_000
    return `Rp ${num % 1 === 0 ? num.toFixed(0) : num.toFixed(1).replace('.', ',')} jt`
  }
  if (value >= 1_000) {
    return `Rp ${Math.round(value / 1_000).toLocaleString('id-ID')} rb`
  }
  return `Rp ${value.toLocaleString('id-ID')}`
}

/**
 * Membangun path kurva mulus (monotone cubic-like) agar garis tidak overshoot di bawah baseline 0.
 */
function buildSmoothLinePath(coords: Array<{ x: number; y: number }>): string {
  if (coords.length === 0) return ''
  if (coords.length === 1) return `M ${coords[0].x} ${coords[0].y}`
  let d = `M ${coords[0].x.toFixed(2)} ${coords[0].y.toFixed(2)}`
  for (let i = 0; i < coords.length - 1; i += 1) {
    const curr = coords[i]
    const next = coords[i + 1]
    const midX = (curr.x + next.x) / 2
    d += ` C ${midX.toFixed(2)} ${curr.y.toFixed(2)}, ${midX.toFixed(2)} ${next.y.toFixed(2)}, ${next.x.toFixed(2)} ${next.y.toFixed(2)}`
  }
  return d
}

/**
 * Grafik Area Chart interaktif untuk rincian penjualan harian, mingguan, dan bulanan.
 * Mendukung hover desktop dan tap mobile tanpa library eksternal.
 */
export function SalesAreaChart({
  points,
  ariaLabel,
  currency = 'IDR',
  usdRate = DEFAULT_USD_IDR_RATE,
}: {
  points: SalesAreaChartPoint[]
  ariaLabel: string
  currency?: DisplayCurrency
  usdRate?: number
}) {
  const gradientId = useId()

  const defaultIndex = useMemo(() => {
    if (points.length === 0) return 0
    const currentIdx = points.findIndex((p) => p.isCurrent)
    if (currentIdx >= 0) return currentIdx
    for (let i = points.length - 1; i >= 0; i -= 1) {
      if (!points[i].isFuture && points[i].value > 0) return i
    }
    return points.length - 1
  }, [points])

  const [selectedIndex, setSelectedIndex] = useState<number | null>(null)
  const activeIndex =
    selectedIndex !== null && selectedIndex < points.length
      ? selectedIndex
      : defaultIndex
  const activePoint = points[activeIndex]

  if (points.length === 0) return null

  // Dimensi viewBox responsif
  const width = 520
  const height = 188
  const padLeft = 56
  const padRight = 16
  const padTop = 16
  const padBottom = 30
  const plotW = width - padLeft - padRight
  const plotH = height - padTop - padBottom
  const baselineY = padTop + plotH

  const maxRaw = Math.max(...points.map((p) => p.value), 0)
  const maxValue = maxRaw > 0 ? maxRaw * 1.12 : 100_000

  const coords = points.map((p, idx) => {
    const x =
      points.length === 1
        ? padLeft + plotW / 2
        : padLeft + (idx / (points.length - 1)) * plotW
    const ratio = Math.max(0, Math.min(1, p.value / maxValue))
    const y = baselineY - ratio * plotH
    return { x, y, point: p }
  })

  const linePath = buildSmoothLinePath(coords)
  const areaPath =
    coords.length > 0
      ? `${linePath} L ${coords[coords.length - 1].x.toFixed(2)} ${baselineY.toFixed(2)} L ${coords[0].x.toFixed(2)} ${baselineY.toFixed(2)} Z`
      : ''

  const yTicks = [0, 0.5, 1].map((fraction) => ({
    y: baselineY - fraction * plotH,
    label: formatCompactMoney(maxValue * fraction, currency, usdRate),
  }))

  const activeCoord = coords[activeIndex]

  return (
    <div className="rounded-[var(--r-card)] border border-[var(--border)] bg-[var(--surface)] p-3.5 sm:p-4">
      {/* Info titik aktif (hover / tap) */}
      <div className="mb-2.5 flex flex-wrap items-baseline justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-xs font-medium text-[var(--ink-muted)]">
            {activePoint.fullLabel}
          </p>
          <p className="mt-0.5 text-lg leading-6 font-bold tabular-nums text-[var(--ink)]">
            {formatMoney(activePoint.value, currency, usdRate)}
          </p>
        </div>
        <div className="shrink-0 text-right text-xs font-medium tabular-nums text-[var(--ink-muted)]">
          <span>{activePoint.units.toLocaleString('id-ID')} pcs</span>
          {activePoint.partnerCount !== undefined ? (
            <span> · {activePoint.partnerCount} mitra</span>
          ) : null}
        </div>
      </div>

      {/* SVG Area Chart */}
      <div className="w-full overflow-hidden" onMouseLeave={() => setSelectedIndex(null)}>
        <svg
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={ariaLabel}
          className="h-auto w-full select-none overflow-visible"
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--brand)" stopOpacity="0.24" />
              <stop offset="100%" stopColor="var(--brand)" stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {/* Grid horizontal & label sumbu Y */}
          {yTicks.map((tick, idx) => (
            <g key={idx}>
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={tick.y}
                y2={tick.y}
                stroke="var(--border)"
                strokeDasharray={idx === 0 ? undefined : '3 3'}
                strokeWidth="1"
              />
              <text
                x={padLeft - 8}
                y={tick.y + 4}
                textAnchor="end"
                fill="var(--ink-muted)"
                fontSize="10"
                className="tabular-nums"
              >
                {tick.label}
              </text>
            </g>
          ))}

          {/* Area fill */}
          {areaPath ? <path d={areaPath} fill={`url(#${gradientId})`} /> : null}

          {/* Garis kurva utama */}
          {linePath ? (
            <path
              d={linePath}
              fill="none"
              stroke="var(--brand)"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ) : null}

          {/* Garis panduan vertikal titik aktif */}
          <line
            x1={activeCoord.x}
            x2={activeCoord.x}
            y1={padTop}
            y2={baselineY}
            stroke="var(--brand)"
            strokeOpacity="0.35"
            strokeDasharray="3 3"
            strokeWidth="1"
          />

          {/* Titik data & area interaksi tap/hover */}
          {coords.map(({ x, y, point }, idx) => {
            const isActive = idx === activeIndex
            const sliceWidth =
              points.length === 1 ? plotW : plotW / Math.max(1, points.length - 1)
            const hitX = Math.max(padLeft, x - sliceWidth / 2)
            const hitW = Math.min(width - padRight - hitX, sliceWidth)

            return (
              <g key={point.id}>
                {/* Label sumbu X */}
                <text
                  x={x}
                  y={height - 8}
                  textAnchor="middle"
                  fill={isActive ? 'var(--ink)' : 'var(--ink-muted)'}
                  fontWeight={isActive ? '700' : '500'}
                  fontSize="10.5"
                >
                  {point.shortLabel}
                </text>

                {/* Titik data */}
                <circle
                  cx={x}
                  cy={y}
                  r={isActive ? 5 : 3}
                  fill={isActive ? 'var(--brand)' : 'var(--surface)'}
                  stroke="var(--brand)"
                  strokeWidth={isActive ? 2.5 : 2}
                  opacity={point.isFuture ? 0.35 : 1}
                />

                {/* Area hit transparan untuk hover & klik/tap */}
                <rect
                  x={hitX}
                  y={padTop}
                  width={Math.max(hitW, 18)}
                  height={plotH + padBottom}
                  fill="transparent"
                  className="cursor-pointer"
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => setSelectedIndex(idx)}
                />
              </g>
            )
          })}
        </svg>
      </div>
    </div>
  )
}

/**
 * Mini Area Sparkline untuk ditampilkan di samping nominal KPI pada kartu ringkasan.
 */
export function SalesSparkline({
  values,
  highlightIndex,
  ariaLabel,
}: {
  values: number[]
  highlightIndex?: number
  ariaLabel: string
}) {
  const gradientId = useId()
  const width = 108
  const height = 40
  const padX = 4
  const padTop = 5
  const padBottom = 4
  const plotW = width - padX * 2
  const plotH = height - padTop - padBottom
  const baselineY = padTop + plotH

  if (values.length === 0) {
    return (
      <svg
        viewBox={`0 0 ${width} ${height}`}
        aria-hidden="true"
        className="aspect-[108/40] h-auto w-[clamp(54px,26cqw,96px)] shrink-0"
      >
        <line
          x1={padX}
          x2={width - padX}
          y1={baselineY - 4}
          y2={baselineY - 4}
          stroke="var(--border)"
          strokeWidth="2"
          strokeDasharray="3 3"
          strokeLinecap="round"
        />
      </svg>
    )
  }

  const maxRaw = Math.max(...values, 0)
  const maxValue = maxRaw > 0 ? maxRaw * 1.15 : 1

  const coords = values.map((val, idx) => {
    const x =
      values.length === 1
        ? padX + plotW / 2
        : padX + (idx / (values.length - 1)) * plotW
    const ratio = Math.max(0, Math.min(1, val / maxValue))
    const y = baselineY - ratio * plotH
    return { x, y }
  })

  const linePath = buildSmoothLinePath(coords)
  const areaPath =
    coords.length > 1
      ? `${linePath} L ${coords[coords.length - 1].x.toFixed(2)} ${baselineY.toFixed(2)} L ${coords[0].x.toFixed(2)} ${baselineY.toFixed(2)} Z`
      : ''

  const dotIdx =
    highlightIndex !== undefined &&
    highlightIndex >= 0 &&
    highlightIndex < coords.length
      ? highlightIndex
      : coords.length - 1
  const dot = coords[dotIdx]

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={ariaLabel}
      className="aspect-[108/40] h-auto w-[clamp(54px,26cqw,96px)] shrink-0 overflow-visible"
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--brand)" stopOpacity="0.26" />
          <stop offset="100%" stopColor="var(--brand)" stopOpacity="0.01" />
        </linearGradient>
      </defs>
      {areaPath ? <path d={areaPath} fill={`url(#${gradientId})`} /> : null}
      {linePath ? (
        <path
          d={linePath}
          fill="none"
          stroke="var(--brand)"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : null}
      <circle
        cx={dot.x}
        cy={dot.y}
        r={3.25}
        fill="var(--brand)"
        stroke="var(--surface)"
        strokeWidth="1.75"
      />
    </svg>
  )
}
