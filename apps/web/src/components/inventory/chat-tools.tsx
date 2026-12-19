import { useState } from 'react'
import { ArrowRight, BarChart3, Check, CheckCircle2, ClipboardList, Copy, Download, FileSpreadsheet, FileText, Loader2, Navigation, PackagePlus, PieChart, Save, TrendingUp } from 'lucide-react'
import { generateDaisukiPdf, type PdfExportData } from '@/lib/pdf/sales-report-pdf'
import { getStocks } from '@/lib/api/inventory'
import { reportDailyStock } from '@/lib/api/stock-reports'

export function CopyButton({
  text,
  label = 'Salin',
  className,
}: {
  text: string
  label?: string
  className?: string
}) {
  const [copied, setCopied] = useState(false)

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Fallback if clipboard API is not available
      const textarea = document.createElement('textarea')
      textarea.value = text
      textarea.style.position = 'fixed'
      textarea.style.opacity = '0'
      document.body.appendChild(textarea)
      textarea.select()
      try {
        document.execCommand('copy')
        setCopied(true)
        setTimeout(() => setCopied(false), 2000)
      } finally {
        document.body.removeChild(textarea)
      }
    }
  }

  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label={copied ? 'Teks berhasil disalin' : 'Salin teks ke papan klip'}
      title={copied ? 'Tersalin ke clipboard!' : 'Salin teks'}
      className={
        className ??
        'inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-line/80 bg-surface/90 px-2.5 py-1 text-[11px] font-medium text-ink-700 shadow-2xs backdrop-blur-xs transition-colors hover:border-ink-400 hover:bg-surface hover:text-ink-950 focus-visible:outline-2 focus-visible:outline-ink-900 active:scale-95'
      }
    >
      {copied ? (
        <>
          <Check className="size-3.5 text-emerald-600" aria-hidden="true" />
          <span className="font-semibold text-emerald-700">Tersalin</span>
        </>
      ) : (
        <>
          <Copy className="size-3.5 text-ink-500" aria-hidden="true" />
          <span>{label}</span>
        </>
      )}
    </button>
  )
}

export interface ChartToolData {
  type?: 'bar' | 'pie' | 'line'
  title?: string
  unit_label?: string
  data?: Array<{
    label: string
    value: number
    formatted_value?: string
    is_forecast?: boolean
    color?: string
  }>
}

const BRAND_SNACK_COLORS = ['#ea580c', '#e11d48', '#16a34a', '#78350f', '#0284c7']

export function ChatToolChart({ data }: { data: ChartToolData }) {
  const items = data.data || []
  if (items.length === 0) return null

  const isPie = data.type === 'pie'
  const isLine = data.type === 'line'
  const maxValue = Math.max(...items.map((i) => i.value), 1)
  const minValue = Math.min(...items.map((i) => i.value), 0)
  const totalValue = items.reduce((acc, i) => acc + i.value, 0) || 1

  return (
    <div className="my-3 overflow-hidden rounded-xl border border-line bg-surface/60 p-3.5 shadow-xs">
      <div className="mb-3 flex items-center justify-between border-b border-line/60 pb-2">
        <div className="flex items-center gap-2">
          {isPie ? (
            <PieChart className="size-4 text-ink-700" />
          ) : isLine ? (
            <TrendingUp className="size-4 text-ink-700" />
          ) : (
            <BarChart3 className="size-4 text-ink-700" />
          )}
          <span className="font-display text-xs font-bold text-ink-950">
            {data.title || 'Visualisasi Data'}
          </span>
        </div>
        {data.unit_label && (
          <span className="rounded-md border border-line bg-paper px-2 py-0.5 text-[11px] text-muted">
            {data.unit_label}
          </span>
        )}
      </div>

      {isPie ? (
        // Pie / Donut Chart Representation with SVG and Legend
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="flex justify-center py-1">
            <svg viewBox="0 0 100 100" className="size-24 -rotate-90">
              {(() => {
                let cumulativeAngle = 0
                return items.map((item, idx) => {
                  const sliceAngle = (item.value / totalValue) * 360
                  const startAngle = cumulativeAngle
                  cumulativeAngle += sliceAngle
                  const x1 = 50 + 40 * Math.cos((Math.PI * startAngle) / 180)
                  const y1 = 50 + 40 * Math.sin((Math.PI * startAngle) / 180)
                  const x2 = 50 + 40 * Math.cos((Math.PI * (startAngle + sliceAngle)) / 180)
                  const y2 = 50 + 40 * Math.sin((Math.PI * (startAngle + sliceAngle)) / 180)
                  const largeArc = sliceAngle > 180 ? 1 : 0
                  const path =
                    items.length === 1 || sliceAngle >= 359.9
                      ? 'M 50 10 A 40 40 0 1 0 50 90 A 40 40 0 1 0 50 10'
                      : `M 50 50 L ${x1} ${y1} A 40 40 0 ${largeArc} 1 ${x2} ${y2} Z`
                  const color = item.color || BRAND_SNACK_COLORS[idx % BRAND_SNACK_COLORS.length]
                  return (
                    <path
                      key={idx}
                      d={path}
                      fill={color}
                      className="transition-opacity hover:opacity-85"
                    />
                  )
                })
              })()}
              <circle cx="50" cy="50" r="22" className="fill-surface" />
            </svg>
          </div>
          <div className="flex-1 space-y-1.5">
            {items.map((item, idx) => {
              const pct = Math.round((item.value / totalValue) * 100)
              const color = item.color || BRAND_SNACK_COLORS[idx % BRAND_SNACK_COLORS.length]
              return (
                <div key={idx} className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <span className="size-2.5 rounded-full" style={{ backgroundColor: color }} />
                    <span className="font-medium text-ink-800">{item.label}</span>
                  </div>
                  <div className="flex items-center gap-2 tabular-nums">
                    <span className="font-semibold text-ink-950">
                      {item.formatted_value || item.value.toLocaleString('id-ID')}
                    </span>
                    <span className="text-[11px] text-muted">({pct}%)</span>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      ) : isLine ? (
        // Responsive SVG Line Chart (Aktual solid + Proyeksi dashed)
        (() => {
          const width = 520
          const height = 180
          const padLeft = 18
          const padRight = 18
          const padTop = 20
          const padBottom = 28
          const plotW = width - padLeft - padRight
          const plotH = height - padTop - padBottom
          const span = Math.max(1, maxValue - minValue)
          const coords = items.map((item, idx) => {
            const x = items.length === 1
              ? padLeft + plotW / 2
              : padLeft + (idx / (items.length - 1)) * plotW
            const y = padTop + plotH - ((item.value - minValue) / span) * plotH
            return { ...item, x, y }
          })
          const firstForecastIdx = coords.findIndex((c) => c.is_forecast)
          const hasForecast = firstForecastIdx !== -1
          const actualCoords = hasForecast ? coords.slice(0, firstForecastIdx) : coords
          const forecastCoords = hasForecast
            ? (firstForecastIdx > 0 ? coords.slice(firstForecastIdx - 1) : coords)
            : []
          const toPath = (pts: typeof coords) =>
            pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')
          const forecastAreaPath =
            forecastCoords.length >= 2
              ? `${toPath(forecastCoords)} L ${forecastCoords[forecastCoords.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${forecastCoords[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
              : ''

          return (
            <div className="space-y-2.5">
              {hasForecast && (
                <div className="flex flex-wrap items-center gap-4 text-[11px] text-muted">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-block h-0.5 w-4 rounded-full bg-[#0284c7]" />
                    Data Aktual
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-[#7c3aed]" />
                    Proyeksi Masa Depan (Jev Forecast)
                  </span>
                </div>
              )}

              <div className="w-full overflow-x-auto">
                <svg
                  viewBox={`0 0 ${width} ${height}`}
                  className="h-44 w-full min-w-[340px]"
                  role="img"
                  aria-label={data.title || 'Grafik Garis Proyeksi'}
                >
                  {[0, 0.5, 1].map((ratio) => {
                    const y = padTop + plotH * ratio
                    return (
                      <line
                        key={ratio}
                        x1={padLeft}
                        y1={y}
                        x2={width - padRight}
                        y2={y}
                        stroke="currentColor"
                        className="text-line"
                        strokeWidth="1"
                        strokeDasharray={ratio === 1 ? undefined : '3 3'}
                      />
                    )
                  })}

                  {forecastAreaPath && (
                    <path d={forecastAreaPath} fill="#7c3aed" fillOpacity="0.10" />
                  )}

                  {actualCoords.length >= 2 && (
                    <path
                      d={toPath(actualCoords)}
                      fill="none"
                      stroke="#0284c7"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}

                  {forecastCoords.length >= 2 && (
                    <path
                      d={toPath(forecastCoords)}
                      fill="none"
                      stroke="#7c3aed"
                      strokeWidth="2.5"
                      strokeDasharray="6 4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}

                  {coords.map((pt, idx) => {
                    const dotColor = pt.color || (pt.is_forecast ? '#7c3aed' : '#0284c7')
                    const shortLabel = pt.label.replace(/\s*\((?:Prediksi|Hari ini)\)/i, '')
                    return (
                      <g key={idx}>
                        <circle
                          cx={pt.x}
                          cy={pt.y}
                          r="4"
                          fill="#ffffff"
                          stroke={dotColor}
                          strokeWidth="2.5"
                        >
                          <title>{`${pt.label}: ${pt.formatted_value || pt.value.toLocaleString('id-ID')}`}</title>
                        </circle>
                        <text
                          x={pt.x}
                          y={height - 8}
                          textAnchor="middle"
                          className="fill-muted text-[10px]"
                        >
                          {shortLabel}
                        </text>
                      </g>
                    )
                  })}
                </svg>
              </div>

              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                {items.map((item, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between gap-2 rounded-lg border border-line/60 bg-paper/70 px-2.5 py-1.5 text-[11px]"
                  >
                    <span className="truncate font-medium text-ink-800">{item.label}</span>
                    <span className="shrink-0 font-semibold tabular-nums text-ink-950">
                      {item.formatted_value || item.value.toLocaleString('id-ID')}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )
        })()
      ) : (
        // Horizontal Bar Chart
        <div className="space-y-2.5 pt-1">
          {items.map((item, idx) => {
            const pct = Math.round((item.value / maxValue) * 100)
            const color = item.color || BRAND_SNACK_COLORS[idx % BRAND_SNACK_COLORS.length]
            return (
              <div key={idx} className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="font-medium text-ink-800">{item.label}</span>
                  <span className="font-semibold tabular-nums text-ink-950">
                    {item.formatted_value || item.value.toLocaleString('id-ID')}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-line/60">
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{ width: `${item.value > 0 ? Math.max(pct, 3) : 0}%`, backgroundColor: color }}
                  />
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

export interface FlowDiagramData {
  title: string
  direction: 'LR' | 'RL' | 'TB' | 'TD' | 'BT'
  edges: Array<{ from: string; to: string; label?: string }>
}

export function ChatToolFlowDiagram({ data }: { data: FlowDiagramData }) {
  const reverse = data.direction === 'RL' || data.direction === 'BT'
  const vertical = data.direction === 'TB' || data.direction === 'TD' || data.direction === 'BT'
  const arrowRotation = data.direction === 'RL' ? 'rotate-180' : data.direction === 'TB' || data.direction === 'TD' ? 'rotate-90' : data.direction === 'BT' ? '-rotate-90' : ''
  return (
    <figure aria-label={`Diagram alur: ${data.title}`} className="my-3 overflow-hidden rounded-xl border border-line bg-surface/60 p-3.5 shadow-xs">
      <figcaption className="mb-3 border-b border-line/60 pb-2 font-display text-xs font-bold text-ink-950">
        {data.title}
      </figcaption>
      <div className="space-y-2" role="list" aria-label="Hubungan antar langkah">
        {data.edges.map((edge, index) => (
          <div key={`${edge.from}-${edge.to}-${index}`} role="listitem" className={`flex flex-wrap ${vertical ? 'flex-col' : ''} items-center gap-2 rounded-lg bg-surface p-2.5 text-xs`}>
            <span className="rounded-lg border border-line bg-paper px-3 py-2 text-center font-semibold text-ink-900">{reverse ? edge.to : edge.from}</span>
            <span className="flex min-w-6 flex-col items-center text-accent-600" aria-label={`menuju ${edge.to}`}>
              {edge.label ? <span className="mb-0.5 text-[10px] text-muted">{edge.label}</span> : null}
              <ArrowRight className={`size-4 ${arrowRotation}`} aria-hidden="true" />
            </span>
            <span className="rounded-lg border border-line bg-paper px-3 py-2 text-center font-semibold text-ink-900">{reverse ? edge.from : edge.to}</span>
          </div>
        ))}
      </div>
      <p className="mt-2 text-[10px] text-muted">Diagram alur</p>
    </figure>
  )
}

export function ChatToolPdfExport({ data }: { data: PdfExportData }) {
  const [downloaded, setDownloaded] = useState(false)
  const [loading, setLoading] = useState(false)

  function handleDownload() {
    setLoading(true)
    setTimeout(() => {
      const ok = generateDaisukiPdf(data)
      setLoading(false)
      if (ok) {
        setDownloaded(true)
        setTimeout(() => setDownloaded(false), 4000)
      }
    }, 200)
  }

  const title = data.title || 'Laporan Rekapitulasi Penjualan & Omset'
  const partner = data.partner_name || 'Mitra Cabang'
  const period = data.period || '7 Hari Terakhir'
  const totalRev =
    data.summary_metrics?.formatted_revenue ||
    (data.summary_metrics?.total_revenue
      ? `Rp ${data.summary_metrics.total_revenue.toLocaleString('id-ID')}`
      : undefined)

  return (
    <div className="my-3.5 overflow-hidden rounded-xl border border-line bg-surface shadow-xs p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex size-9 items-center justify-center rounded-lg border border-line bg-surface shadow-xs text-ink-700">
            <FileText className="size-5" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <h4 className="font-display text-sm font-bold text-ink-950">{title}</h4>
            </div>
            <p className="text-[11px] text-muted">
              {partner} • Periode: <span className="font-medium text-ink-800">{period}</span>
            </p>
          </div>
        </div>
        <span className="inline-flex items-center rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800">
          Siap Cetak
        </span>
      </div>

      {/* Metrics pills if present */}
      {(data.summary_metrics?.total_units_sold != null || totalRev) && (
        <div className="mt-3.5 flex flex-wrap gap-2 pt-2 border-t border-line/60">
          {data.summary_metrics?.total_units_sold != null && (
            <div className="flex-1 min-w-[120px] rounded-lg bg-surface px-2.5 py-1.5 border border-line">
              <div className="text-[10px] text-muted">Total Terjual</div>
              <div className="font-display text-xs font-bold text-ink-950 tabular-nums">
                {data.summary_metrics.total_units_sold.toLocaleString('id-ID')} pcs
              </div>
            </div>
          )}
          {totalRev && (
            <div className="flex-1 min-w-[120px] rounded-lg bg-surface px-2.5 py-1.5 border border-line">
              <div className="text-[10px] text-muted">Estimasi Omset</div>
              <div className="font-display text-xs font-bold text-ink-950 tabular-nums">
                {totalRev}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Items Count Preview */}
      {data.items && data.items.length > 0 && (
        <div className="mt-2.5 space-y-1 text-[11px] text-muted">
          <div className="flex items-center justify-between gap-2">
            <span>Memuat rincian {data.items.length} produk resmi Daisuki</span>
            <span className="truncate tabular-nums text-muted">{data.file_name || 'Laporan.pdf'}</span>
          </div>
          {data.monthly_breakdowns && data.monthly_breakdowns.length > 0 ? (
            <div className="text-[11px] text-ink-700">
              {data.monthly_breakdowns
                .filter((m) => m.highest_week)
                .map((m) => `${m.month_label}: puncak ${m.highest_week!.week_label} (${m.highest_week!.date_range})`)
                .join(' • ')}
            </div>
          ) : null}
        </div>
      )}

      {/* Download Action Button (Min 44px height for mobile accessibility) */}
      <div className="mt-3.5 pt-1">
        <button
          type="button"
          onClick={handleDownload}
          disabled={loading}
          className={`flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold shadow-xs transition-colors duration-150 ${
            downloaded
              ? 'bg-emerald-600 text-white'
              : 'bg-ink-900 text-white hover:bg-ink-800 active:scale-[0.99]'
          }`}
        >
          {downloaded ? (
            <>
              <CheckCircle2 className="size-4" />
              <span>Dokumen PDF Berhasil Diunduh</span>
            </>
          ) : (
            <>
              <Download className="size-4" />
              <span>{loading ? 'Menyiapkan Berkas PDF...' : 'Unduh Laporan PDF'}</span>
            </>
          )}
        </button>
      </div>
    </div>
  )
}

export interface CsvExportData {
  title?: string
  file_name?: string
  headers: string[]
  rows: Array<Array<string | number>>
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value)
  if (/[",\n\r;]/.test(raw)) {
    return `"${raw.replace(/"/g, '""')}"`
  }
  return raw
}

function escapeHtmlCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value)
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function triggerBlobDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

export function ChatToolCsvExport({ data }: { data: CsvExportData }) {
  const [downloadedKind, setDownloadedKind] = useState<'csv' | 'xls' | null>(null)
  const headers = Array.isArray(data.headers) ? data.headers : []
  const rows = Array.isArray(data.rows) ? data.rows : []
  const title = data.title || 'Ekspor Tabel Data'
  const baseName = (data.file_name || 'daisuki_export').replace(/[^a-zA-Z0-9_-]/g, '_')
  const csvFileName = `${baseName}.csv`
  const xlsFileName = `${baseName}.xls`
  const previewRows = rows.slice(0, 5)

  function handleDownloadCsv() {
    // Pakai pemisah ';' agar Microsoft Excel locale Indonesia langsung memisahkan kolom A, B, C, dst.
    const csvLines = [
      headers.map(escapeCsvCell).join(';'),
      ...rows.map((row) => (Array.isArray(row) ? row.map(escapeCsvCell).join(';') : '')),
    ].join('\r\n')
    const blob = new Blob([`\uFEFF${csvLines}`], { type: 'text/csv;charset=utf-8;' })
    triggerBlobDownload(blob, csvFileName)
    setDownloadedKind('csv')
    setTimeout(() => setDownloadedKind(null), 4000)
  }

  function handleDownloadExcel() {
    const headerCells = headers
      .map(
        (h) =>
          `<th style="background:#18181b;color:#ffffff;font-weight:700;padding:8px 10px;border:1px solid #cbd5e1;text-align:left;white-space:nowrap;">${escapeHtmlCell(h)}</th>`,
      )
      .join('')
    const bodyRows = rows
      .map((row, rowIndex) => {
        const bg = rowIndex % 2 === 1 ? '#f8fafc' : '#ffffff'
        const cells = (Array.isArray(row) ? row : [])
          .map((cell) => {
            const isNum = typeof cell === 'number' && Number.isFinite(cell)
            const align = isNum ? 'right' : 'left'
            return `<td style="background:${bg};color:#0f172a;padding:6px 10px;border:1px solid #cbd5e1;text-align:${align};">${escapeHtmlCell(cell)}</td>`
          })
          .join('')
        return `<tr>${cells}</tr>`
      })
      .join('')

    const html = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel">
<head><meta charset="UTF-8" /></head>
<body style="font-family:Calibri,Arial,sans-serif;font-size:11pt;">
  <h3 style="margin:0 0 8px 0;">${escapeHtmlCell(title)}</h3>
  <table style="border-collapse:collapse;">
    <thead><tr>${headerCells}</tr></thead>
    <tbody>${bodyRows}</tbody>
  </table>
</body>
</html>`
    const blob = new Blob([`\uFEFF${html}`], { type: 'application/vnd.ms-excel;charset=utf-8;' })
    triggerBlobDownload(blob, xlsFileName)
    setDownloadedKind('xls')
    setTimeout(() => setDownloadedKind(null), 4000)
  }

  return (
    <div className="my-3 overflow-hidden rounded-xl border border-line bg-paper p-3.5 shadow-xs">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-700 border border-emerald-500/20">
            <FileSpreadsheet className="size-4.5" />
          </div>
          <div>
            <h4 className="font-display text-xs font-bold text-ink-950">{title}</h4>
            <p className="text-[11px] text-muted tabular-nums">
              {rows.length} baris · {headers.length} kolom
            </p>
          </div>
        </div>
        <span className="inline-flex items-center rounded-full bg-surface px-2 py-0.5 text-[10px] font-medium text-ink-700 border border-line">
          Excel / CSV
        </span>
      </div>

      {headers.length > 0 ? (
        <div className="mt-3 max-w-full overflow-x-auto rounded-lg border border-line bg-surface/50">
          <table className="w-full border-collapse text-left text-[11px] tabular-nums">
            <thead>
              <tr className="border-b border-line bg-surface text-ink-950">
                {headers.map((header, idx) => (
                  <th key={`${header}-${idx}`} className="whitespace-nowrap px-2.5 py-2 font-bold">
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line/60">
              {previewRows.map((row, rowIdx) => (
                <tr key={rowIdx} className="bg-paper/70">
                  {(Array.isArray(row) ? row : []).map((cell, cellIdx) => (
                    <td key={cellIdx} className="whitespace-nowrap px-2.5 py-1.5 text-ink-800">
                      {typeof cell === 'number' ? cell.toLocaleString('id-ID') : String(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length > previewRows.length ? (
            <div className="border-t border-line/60 bg-surface/70 px-2.5 py-1 text-[10px] text-muted">
              Menampilkan {previewRows.length} dari {rows.length} baris. Unduh untuk lihat semua.
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
        <button
          type="button"
          onClick={handleDownloadExcel}
          className={`flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold shadow-xs transition-colors ${
            downloadedKind === 'xls'
              ? 'bg-emerald-600 text-white'
              : 'bg-ink-900 text-white hover:bg-ink-800 active:scale-[0.99]'
          }`}
        >
          {downloadedKind === 'xls' ? (
            <>
              <CheckCircle2 className="size-4" />
              <span>Excel (.xls) Diunduh</span>
            </>
          ) : (
            <>
              <Download className="size-4" />
              <span>Unduh Excel (.xls)</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={handleDownloadCsv}
          className={`flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors ${
            downloadedKind === 'csv'
              ? 'border-emerald-600 bg-emerald-600 text-white'
              : 'border-line bg-paper text-ink-900 hover:bg-ink-100 active:scale-[0.99]'
          }`}
        >
          {downloadedKind === 'csv' ? (
            <>
              <CheckCircle2 className="size-4" />
              <span>File CSV Diunduh</span>
            </>
          ) : (
            <>
              <FileSpreadsheet className="size-4" />
              <span>Unduh File CSV</span>
            </>
          )}
        </button>
      </div>
    </div>
  )
}

export interface QuickNavAction {
  label: string
  target: 'restock' | 'delivery' | 'stock_report' | 'logs' | 'profile' | 'orders' | 'branches' | 'warehouse' | 'insights'
  po_number?: string
  partner_name?: string
}

export interface QuickNavData {
  title?: string
  actions: QuickNavAction[]
}

export function ChatToolQuickNav({
  data,
  onQuickNav,
}: {
  data: QuickNavData
  onQuickNav?: (action: QuickNavAction) => void
}) {
  const actions = Array.isArray(data.actions) ? data.actions.filter((a) => Boolean(a.label && a.target)) : []
  if (actions.length === 0) return null

  return (
    <div className="my-3 rounded-xl border border-line bg-surface/70 p-3 shadow-xs">
      <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold text-ink-700">
        <Navigation className="size-3.5 text-ink-600" aria-hidden="true" />
        <span>{data.title || 'Akses Cepat'}</span>
      </div>
      <div className="flex flex-wrap gap-2">
        {actions.map((action, index) => (
          <button
            key={`${action.target}-${action.po_number ?? index}`}
            type="button"
            onClick={() => onQuickNav?.(action)}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-line bg-paper px-3.5 py-2 text-xs font-semibold text-ink-900 transition-colors hover:border-ink-300 hover:bg-ink-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900"
          >
            <span>{action.label}</span>
            <ArrowRight className="size-3.5 text-muted" aria-hidden="true" />
          </button>
        ))}
      </div>
    </div>
  )
}

export interface RestockDraftItem {
  product_name: string
  qty: number
  reason?: string
}

export interface RestockDraftData {
  title?: string
  note?: string
  items: RestockDraftItem[]
}

export function ChatToolRestockDraft({
  data,
  onApplyRestockDraft,
}: {
  data: RestockDraftData
  onApplyRestockDraft?: (draft: RestockDraftData) => void
}) {
  const [applied, setApplied] = useState(false)
  const items = Array.isArray(data.items)
    ? data.items.filter((item) => Boolean(item.product_name) && Number(item.qty) > 0)
    : []
  if (items.length === 0) return null

  function handleApply() {
    onApplyRestockDraft?.({ ...data, items })
    setApplied(true)
  }

  return (
    <div className="my-3 overflow-hidden rounded-xl border border-line bg-paper p-3.5 shadow-xs">
      <div className="flex items-start justify-between gap-2 border-b border-line/60 pb-2.5">
        <div className="flex items-center gap-2">
          <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-ink-900/5 text-ink-900 border border-line">
            <PackagePlus className="size-4" />
          </div>
          <div>
            <h4 className="font-display text-xs font-bold text-ink-950">
              {data.title || 'Draft Pengajuan Restock'}
            </h4>
            {data.note ? <p className="text-[11px] text-muted">{data.note}</p> : null}
          </div>
        </div>
        <span className="rounded-full bg-surface px-2 py-0.5 text-[10px] font-medium text-ink-700 border border-line">
          {items.length} item
        </span>
      </div>

      <ul className="mt-2.5 divide-y divide-line/60 text-xs">
        {items.map((item, idx) => (
          <li key={`${item.product_name}-${idx}`} className="flex items-center justify-between gap-2 py-1.5">
            <div className="min-w-0">
              <span className="font-medium text-ink-900">{item.product_name}</span>
              {item.reason ? <p className="text-[11px] text-muted">{item.reason}</p> : null}
            </div>
            <span className="shrink-0 font-display font-bold text-ink-950 tabular-nums">
              {Number(item.qty).toLocaleString('id-ID')} pcs
            </span>
          </li>
        ))}
      </ul>

      {onApplyRestockDraft ? (
        <button
          type="button"
          onClick={handleApply}
          className={`mt-3 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold shadow-xs transition-colors ${
            applied
              ? 'bg-emerald-600 text-white'
              : 'bg-ink-900 text-white hover:bg-ink-800 active:scale-[0.99]'
          }`}
        >
          {applied ? (
            <>
              <CheckCircle2 className="size-4" />
              <span>Draft Dimasukkan ke Form Pesan</span>
            </>
          ) : (
            <>
              <PackagePlus className="size-4" />
              <span>Masukkan ke Form Pesan</span>
            </>
          )}
        </button>
      ) : null}
    </div>
  )
}

export interface StockReportDraftItem {
  product_name: string
  qty: number
}

export interface StockReportDraftData {
  title?: string
  items: StockReportDraftItem[]
}

export function ChatToolStockReportDraft({
  data,
  onSaved,
}: {
  data: StockReportDraftData
  onSaved?: () => void
}) {
  const [submitting, setSubmitting] = useState(false)
  const [saved, setSaved] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')

  const items = Array.isArray(data.items)
    ? data.items.filter((item) => Boolean(item.product_name) && Number.isFinite(Number(item.qty)) && Number(item.qty) >= 0)
    : []
  if (items.length === 0) return null

  async function handleConfirmSave() {
    if (submitting || saved) return
    setSubmitting(true)
    setErrorMsg('')
    try {
      const stocks = await getStocks()
      const payloadItems = items.flatMap((draftItem) => {
        const needle = draftItem.product_name.trim().toLowerCase()
        const matched = stocks.find(
          (stock) =>
            stock.product_name.toLowerCase() === needle ||
            stock.product_name.toLowerCase().includes(needle) ||
            needle.includes(stock.product_name.toLowerCase().split(' ')[0] ?? ''),
        )
        return matched
          ? [{ product_id: matched.product_id, current_qty: Math.max(0, Math.round(Number(draftItem.qty))) }]
          : []
      })

      if (payloadItems.length === 0) {
        setErrorMsg('Produk tidak cocok dengan daftar stok cabang.')
        return
      }

      await reportDailyStock({ items: payloadItems })
      setSaved(true)
      onSaved?.()
    } catch (reason) {
      setErrorMsg(reason instanceof Error ? reason.message : 'Gagal menyimpan laporan stok.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="my-3 overflow-hidden rounded-xl border border-line bg-paper p-3.5 shadow-xs">
      <div className="flex items-center justify-between border-b border-line/60 pb-2.5">
        <div className="flex items-center gap-2">
          <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-ink-900/5 text-ink-900 border border-line">
            <Save className="size-4" />
          </div>
          <div>
            <h4 className="font-display text-xs font-bold text-ink-950">
              {data.title || 'Konfirmasi Laporan Stok Fisik'}
            </h4>
            <p className="text-[11px] text-muted">Periksa angka sebelum menyimpan ke database</p>
          </div>
        </div>
      </div>

      <ul className="mt-2.5 divide-y divide-line/60 text-xs">
        {items.map((item, idx) => (
          <li key={`${item.product_name}-${idx}`} className="flex items-center justify-between gap-2 py-1.5">
            <span className="font-medium text-ink-900">{item.product_name}</span>
            <span className="font-display font-bold text-ink-950 tabular-nums">
              {Math.max(0, Math.round(Number(item.qty))).toLocaleString('id-ID')} pcs
            </span>
          </li>
        ))}
      </ul>

      {errorMsg ? (
        <p className="mt-2 text-[11px] font-medium text-red-600">{errorMsg}</p>
      ) : null}

      <button
        type="button"
        onClick={() => void handleConfirmSave()}
        disabled={submitting || saved}
        className={`mt-3 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold shadow-xs transition-colors ${
          saved
            ? 'bg-emerald-600 text-white'
            : 'bg-ink-900 text-white hover:bg-ink-800 active:scale-[0.99] disabled:opacity-60'
        }`}
      >
        {saved ? (
          <>
            <CheckCircle2 className="size-4" />
            <span>Laporan Stok Berhasil Disimpan</span>
          </>
        ) : submitting ? (
          <>
            <Loader2 className="size-4 animate-spin" />
            <span>Menyimpan Stok...</span>
          </>
        ) : (
          <>
            <Check className="size-4" />
            <span>Konfirmasi & Simpan Stok</span>
          </>
        )}
      </button>
    </div>
  )
}

export interface KpiCardItem {
  label: string
  value: string
  hint?: string
  tone?: 'neutral' | 'ok' | 'warn' | 'crit'
}

export interface KpiCardsData {
  title?: string
  items: KpiCardItem[]
}

export function ChatToolKpiCards({ data }: { data: KpiCardsData }) {
  const items = Array.isArray(data.items)
    ? data.items.filter((item) => Boolean(item.label && item.value)).slice(0, 6)
    : []
  if (items.length === 0) return null

  const toneClass: Record<NonNullable<KpiCardItem['tone']>, string> = {
    neutral: 'border-line bg-surface/70 text-ink-950',
    ok: 'border-emerald-500/30 bg-emerald-500/5 text-emerald-900',
    warn: 'border-amber-500/30 bg-amber-500/5 text-amber-900',
    crit: 'border-red-500/30 bg-red-500/5 text-red-900',
  }

  return (
    <div className="my-3">
      {data.title ? (
        <div className="mb-2 font-display text-xs font-bold text-ink-950">{data.title}</div>
      ) : null}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {items.map((item, idx) => (
          <div
            key={`${item.label}-${idx}`}
            className={`rounded-xl border px-3 py-2.5 shadow-2xs ${toneClass[item.tone ?? 'neutral']}`}
          >
            <div className="text-[11px] font-medium text-muted">{item.label}</div>
            <div className="mt-0.5 font-display text-sm font-bold tabular-nums">{item.value}</div>
            {item.hint ? <div className="mt-0.5 text-[10px] text-muted">{item.hint}</div> : null}
          </div>
        ))}
      </div>
    </div>
  )
}

export interface OrderCardItem {
  product_name: string
  qty_requested: number
  qty_approved?: number | null
}

export interface OrderCardData {
  order_no: string
  status: string
  partner_name?: string
  partner_city?: string
  created_at?: string
  note?: string | null
  admin_note?: string | null
  rejected_reason?: string | null
  items: OrderCardItem[]
}

const ORDER_STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  ditunda: { label: 'Ditunda', cls: 'border-amber-500/30 bg-amber-500/10 text-amber-800' },
  diproses: { label: 'Diproses', cls: 'border-sky-500/30 bg-sky-500/10 text-sky-800' },
  disetujui: { label: 'Disetujui', cls: 'border-indigo-500/30 bg-indigo-500/10 text-indigo-800' },
  dipacking: { label: 'Dipacking', cls: 'border-violet-500/30 bg-violet-500/10 text-violet-800' },
  dalam_pengiriman: { label: 'Dalam Pengiriman', cls: 'border-blue-500/30 bg-blue-500/10 text-blue-800' },
  selesai: { label: 'Selesai', cls: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-800' },
  ditolak: { label: 'Ditolak', cls: 'border-red-500/30 bg-red-500/10 text-red-800' },
  dibatalkan: { label: 'Dibatalkan', cls: 'border-line bg-surface text-muted' },
}

export function ChatToolOrderCard({ data }: { data: OrderCardData }) {
  if (!data.order_no) return null
  const items = Array.isArray(data.items) ? data.items : []
  const statusInfo = ORDER_STATUS_BADGE[data.status] ?? {
    label: data.status || 'Diproses',
    cls: 'border-line bg-surface text-ink-800',
  }

  return (
    <div className="my-3 overflow-hidden rounded-xl border border-line bg-paper p-3.5 shadow-xs">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-line/60 pb-2.5">
        <div className="flex items-center gap-2">
          <div className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-line bg-surface text-ink-900">
            <ClipboardList className="size-4" />
          </div>
          <div>
            <h4 className="font-display text-xs font-bold text-ink-950 tabular-nums">
              {data.order_no}
            </h4>
            {(data.partner_name || data.partner_city) ? (
              <p className="text-[11px] text-muted">
                {[data.partner_name, data.partner_city].filter(Boolean).join(' · ')}
              </p>
            ) : null}
          </div>
        </div>
        <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${statusInfo.cls}`}>
          {statusInfo.label}
        </span>
      </div>

      {items.length > 0 ? (
        <ul className="mt-2.5 divide-y divide-line/60 text-xs">
          {items.map((item, idx) => (
            <li key={`${item.product_name}-${idx}`} className="flex items-center justify-between gap-2 py-1.5">
              <span className="font-medium text-ink-900">{item.product_name}</span>
              <span className="shrink-0 text-right font-display font-bold text-ink-950 tabular-nums">
                {Number(item.qty_requested).toLocaleString('id-ID')} pcs
                {item.qty_approved != null && item.qty_approved !== item.qty_requested ? (
                  <span className="ml-1.5 text-[11px] font-medium text-muted">
                    (Disetujui {Number(item.qty_approved).toLocaleString('id-ID')})
                  </span>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      {(data.admin_note || data.rejected_reason || data.note) ? (
        <div className="mt-2.5 rounded-lg border border-line/60 bg-surface/70 px-2.5 py-2 text-[11px] text-ink-700">
          {data.rejected_reason ? (
            <p><strong className="text-red-700">Alasan ditolak:</strong> {data.rejected_reason}</p>
          ) : null}
          {data.admin_note ? (
            <p><strong>Catatan admin:</strong> {data.admin_note}</p>
          ) : null}
          {data.note && !data.admin_note && !data.rejected_reason ? (
            <p><strong>Catatan:</strong> {data.note}</p>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
