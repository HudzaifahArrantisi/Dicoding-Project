import { createPortal } from 'react-dom'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import '@/styles/admin-tokens.css'
import {
  AdminDesktopSidebar,
  AdminMobileBottomNav,
} from '@/components/admin/navigation'
import {
  AdminButton,
  CountUpCurrency,
  AdminEmptyState,
  AdminErrorState,
  AdminModal,
  AdminSkeleton,
  DataTable,
  FilterChipGroup,
  ListRow,
  NumberStepper,
  PageHeader,
  PageShell,
  SalesAreaChart,
  SalesSparkline,
  SectionHeader,
  SkeletonAdminShell,
  SkeletonKpiGrid,
  SkeletonPill,
  StatCard,
  StatusBadge,
  SurfaceCard,
  type SalesAreaChartPoint,
  adminInputClass as uiAdminInputClass,
  adminSelectClass as uiAdminSelectClass,
} from '@/components/ui-admin'
import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type UseQueryResult,
} from '@tanstack/react-query'
import { calculateRecallLoss, getStockStatus, retailPriceForProduct, type OrderStatus, type StockStatus } from '@daisuki/shared'
import {
  formatRecallDateTimeLabel,
  formatRecallPeriodLabel,
  extractPartnerRegion,
  formatRecallScheduleLabel,
  getUniquePartnerRegions,
  toWibDateKey,
} from '@/lib/recall-helpers'
import { compressPhotoToJpegDataUrl } from '@/lib/image-compress'
import {
  DEFAULT_USD_IDR_RATE,
  fetchUsdIdrRate,
  formatMoney,
  type DisplayCurrency,
} from '@/lib/currency'
import { Dialog } from 'radix-ui'
import {
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Bell,
  Building2,
  Calendar,
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Database,
  Download,
  ExternalLink,
  History,
  ImagePlus,
  Loader2,
  MapPin,
  MessageSquare,
  Minus,
  Package,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Store,
  Trash2,
  TrendingUp,
  Truck,
  Upload,
  X,
  XCircle,
  type LucideIcon,
} from 'lucide-react'
import { toast } from 'sonner'
import { getFinanceDailyHistory, getFinanceMonthlyHistory, getFinanceSummary, getFinanceWeeklyHistory, type FinanceDailyHistory, type FinanceMonthlyHistory, type FinanceSummary, type FinanceWeeklyHistory } from '@/lib/api/orders'
import { formatWeekCalendarRange, getWeekProgressInfo } from '@/lib/week-progress'
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from '@/components/inventory/query-state'
import {
  BatchDetailModal,
  type StockLogBatch,
} from '@/components/inventory/batch-detail-modal'
import {
  PartnerStockDetailModal,
  type PartnerStockGroup,
} from '@/components/inventory/partner-stock-detail-modal'
import {
  type PartnerFastMovingGroup,
} from '@/components/inventory/partner-fast-moving-modal'
import { PartnerDetailModal } from '@/components/inventory/partner-detail-modal'
import { AnalysisRunPreviewModal } from '@/components/inventory/analysis-run-preview-modal'
import {
  ProductSalesDetailModal,
  TopPartnersDetailModal,
  TopRegionsDetailModal,
  ActiveReportingPartnersModal,
  type ProductSalesItem,
  type TopPartnerItem,
  type RegionRestockItem,
  type PartnerActivityItem,
} from '@/components/inventory/ai-insights-modals'
import { AdminChatRoom } from '@/components/inventory/admin-chat-room'
import {
  LogDataCalendarFilter,
  formatLogDataRangeLabel,
  formatLogDataShortBadge,
  getDefaultLogDataWeekRange,
  type LogDataRange,
} from '@/components/ui-app/log-data-calendar-filter'
import { buildAdminOrderStatusBadges } from '@/lib/admin-order-badges'
import {
  getAdminMetrics,
  getStocks,
  getStockRecalls,
  createStockRecall,
  completeStockRecall,
  type StockRecall,
  getProducts,
  getOrders,
  getAdminNotifications,
  markNotificationRead,
  markAllNotificationsRead,
  updateOrderStatus,
  approveOrder,
  getOrderReceiptProof,
  requestReceiptProof as apiRequestReceiptProof,
  getWeeklySummary,
  getLiveWeeklySummary,
  getLiveWeeklyDetails,
  getPartnerStockLogs,
  getPartnerStockLogsById,
  exportStockLogs,
  getAiInsights,
  getAiRunStatus,
  getPartners,
  createPartner as apiCreatePartner,
  updatePartner as apiUpdatePartner,
  deletePartner as apiDeletePartner,
  bulkDeletePartners,
  updateCentralStock,
  checkDatabaseHealth,
  resolveImageUrl,
  type AlertOrder,
  type NotificationFeed,
  type WeeklySummary,
  type LiveWeeklyDetail,
  type AIInsights,
  type AiRunStatus,
  getAnalysisRuns,
  getRawReferences,
  uploadRawReference,
  deleteRawReference,
  getAnalysisArtifacts,
  createAnalysisRun,
  actionAnalysisRun,
  type AnalysisRun,
  type AnalysisArtifacts,
  type RawReference,
  type ReceiptProofData,
  type StockLogPartner,
  EMPTY_ALERT_ORDERS,
} from '@/lib/api'
import { useInventoryEvents } from '@/lib/inventory-events'
import { RegionPicker, emptyRegion } from '@/components/inventory/region-picker'
import { DeliveryReceiptModal } from '@/components/inventory/delivery-receipt-modal'
import { useAuth } from '@/lib/auth'
import { CACHE_POLICIES, pruneStaleInactiveCache } from '@/lib/cache/query-cache-policy'
import type {
  ManagedPartner,
  NotificationItem,
  Order,
  PartnerType,
  Product,
  StockItem,
  StockLog,
} from '@/lib/inventory-types'

export const Route = createFileRoute('/admin')({
  validateSearch: (search: Record<string, unknown>): { chat?: string } => ({
    chat:
      typeof search.chat === 'string' && /^[0-9a-f-]{36}$/i.test(search.chat)
        ? search.chat
        : undefined,
  }),
  component: AdminDashboard,
})

interface Metrics {
  totalBranches: number
  criticalBranches: number
  pendingOrders: number
  criticalItemsCount: number
}

type AdminTab =
  | 'stocks'
  | 'recalls'
  | 'orders'
  | 'partners'
  | 'data-science'
  | 'ai-insights'
  | 'chat'
type OrderCategoryTab =
  | 'menunggu'
  | 'disetujui'
  | 'dalam_pengiriman'
  | 'selesai'
  | 'ditolak'

function pickDefaultAdminOrderCategory(orderList: readonly Order[]): OrderCategoryTab {
  if (orderList.some((o) => o.status === 'diproses' || o.status === 'ditunda')) {
    return 'menunggu'
  }
  if (orderList.some((o) => o.status === 'disetujui' || o.status === 'dipacking')) {
    return 'disetujui'
  }
  if (orderList.some((o) => o.status === 'dalam_pengiriman')) {
    return 'dalam_pengiriman'
  }
  return 'selesai'
}


function CurrencyToggle({
  currency,
  onChange,
  usdRate,
}: {
  currency: DisplayCurrency
  onChange: (next: DisplayCurrency) => void
  usdRate: number
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {currency === 'USD' ? (
        <span className="text-[12px] font-medium tabular-nums text-[var(--ink-muted)]">
          1 USD ≈ Rp {Math.round(usdRate).toLocaleString('id-ID')}
        </span>
      ) : null}
      <div
        role="group"
        aria-label="Pilih mata uang"
        className="inline-flex items-center rounded-full border border-[var(--border)] bg-[var(--surface)] p-0.5 shadow-[var(--shadow-card)]"
      >
        <button
          type="button"
          onClick={() => onChange('IDR')}
          aria-pressed={currency === 'IDR'}
          className={`inline-flex h-8 min-w-[54px] cursor-pointer items-center justify-center rounded-full px-3 text-[12px] font-semibold transition-colors ${
            currency === 'IDR'
              ? 'bg-[var(--ink)] text-white'
              : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
          }`}
        >
          Rp
        </button>
        <button
          type="button"
          onClick={() => onChange('USD')}
          aria-pressed={currency === 'USD'}
          className={`inline-flex h-8 min-w-[64px] cursor-pointer items-center justify-center rounded-full px-3 text-[12px] font-semibold transition-colors ${
            currency === 'USD'
              ? 'bg-[var(--ink)] text-white'
              : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
          }`}
        >
          $ USD
        </button>
      </div>
    </div>
  )
}

const getErrorMessage = (error: unknown) => {
  if (error instanceof Error) {
    const msg = error.message.trim()
    if (msg && msg !== '[object Object]') return msg
  }
  return 'Periksa koneksi Jaringan anda!.'
}

function formatDetailedDateTime(dateInput: string | Date | null | undefined): string {
  if (!dateInput) return '—'
  const date = typeof dateInput === 'string' ? new Date(dateInput) : dateInput
  if (Number.isNaN(date.getTime())) return String(dateInput)

  const rawDate = new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date)

  const datePart = rawDate
    .split(' ')
    .map((word) => (word ? word.charAt(0).toUpperCase() + word.slice(1) : ''))
    .join(' ')

  const hours = String(date.getHours()).padStart(2, '0')
  const minutes = String(date.getMinutes()).padStart(2, '0')

  return `${datePart} jam ${hours}.${minutes}`
}

const COMPACT_MONTHS_ID = [
  'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
  'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des',
] as const

function formatCompactDateRange(
  startIso: string | null | undefined,
  endIso: string | null | undefined,
): string {
  if (!startIso || !endIso) return ''
  const parseParts = (iso: string) => {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim())
    if (!match) return null
    const year = Number(match[1])
    const month = Number(match[2])
    const day = Number(match[3])
    if (month < 1 || month > 12 || day < 1 || day > 31) return null
    return { year, month, day, monthLabel: COMPACT_MONTHS_ID[month - 1] }
  }
  const start = parseParts(startIso)
  const end = parseParts(endIso)
  if (!start || !end) return `${startIso} - ${endIso}`
  if (start.year === end.year && start.month === end.month) {
    if (start.day === end.day) return `${start.day} ${start.monthLabel} ${start.year}`
    return `${start.day} - ${end.day} ${end.monthLabel} ${end.year}`
  }
  if (start.year === end.year) {
    return `${start.day} ${start.monthLabel} - ${end.day} ${end.monthLabel} ${end.year}`
  }
  return `${start.day} ${start.monthLabel} ${start.year} - ${end.day} ${end.monthLabel} ${end.year}`
}

function formatCompactDateTime(dateInput: string | Date | null | undefined): string {
  if (!dateInput) return ''
  const date = typeof dateInput === 'string' ? new Date(dateInput) : dateInput
  if (Number.isNaN(date.getTime())) return String(dateInput)
  const day = date.getDate()
  const monthLabel = COMPACT_MONTHS_ID[date.getMonth()]
  const year = date.getFullYear()
  const hours = String(date.getHours()).padStart(2, '0')
  const minutes = String(date.getMinutes()).padStart(2, '0')
  return `${day} ${monthLabel} ${year}, ${hours}.${minutes}`
}

function LiveWeeklyAnalysis({
  rows,
  loading,
  error,
  rangeLabel,
  shortRangeLabel,
  onRetry,
}: {
  rows: LiveWeeklyDetail[]
  loading: boolean
  error: Error | null
  rangeLabel: string
  shortRangeLabel: string
  onRetry: () => void
}) {
  const [groupMode, setGroupMode] = useState<'detail' | 'branches'>('detail')
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null)
  const [sortBy, setSortBy] = useState<'stock_asc' | 'consumed_desc' | 'name_asc'>('stock_asc')
  const [searchQuery, setSearchQuery] = useState('')
  const deferredSearch = useDeferredValue(searchQuery.trim().toLowerCase())

  const productSummaries = useMemo(() => {
    const map = new Map<
      string,
      { product_id: string; product_name: string; consumed: number; stock: number; zeroCount: number }
    >()
    for (const row of rows) {
      const current = map.get(row.product_id) ?? {
        product_id: row.product_id,
        product_name: row.product_name,
        consumed: 0,
        stock: 0,
        zeroCount: 0,
      }
      current.consumed += row.consumed
      current.stock += row.current_qty
      if (row.current_qty <= 0) current.zeroCount += 1
      map.set(row.product_id, current)
    }
    return [...map.values()].sort(
      (a, b) => b.consumed - a.consumed || a.product_name.localeCompare(b.product_name, 'id-ID'),
    )
  }, [rows])

  const maxProductConsumed = useMemo(
    () => Math.max(1, ...productSummaries.map((item) => item.consumed)),
    [productSummaries],
  )

  const tableRows = useMemo(() => {
    const scopedRows = selectedProductId
      ? rows.filter((row) => row.product_id === selectedProductId)
      : rows

    if (groupMode === 'branches') {
      const byBranch = new Map<
        string,
        {
          id: string
          partner_name: string
          city: string
          product_label: string
          consumed: number
          stock: number
          zero_items: number
          products: Array<{ name: string; consumed: number; stock: number }>
        }
      >()
      for (const row of scopedRows) {
        const current = byBranch.get(row.partner_id) ?? {
          id: row.partner_id,
          partner_name: row.partner_name,
          city: row.city,
          product_label: '',
          consumed: 0,
          stock: 0,
          zero_items: 0,
          products: [],
        }
        current.consumed += row.consumed
        current.stock += row.current_qty
        if (row.current_qty <= 0) current.zero_items += 1
        current.products.push({
          name: row.product_name,
          consumed: row.consumed,
          stock: row.current_qty,
        })
        byBranch.set(row.partner_id, current)
      }

      const branchList = [...byBranch.values()].map((item) => ({
        ...item,
        product_label:
          item.products.length === 1
            ? item.products[0].name
            : item.zero_items > 0
              ? `${item.products.length} produk (${item.zero_items} kosong)`
              : `${item.products.length} produk`,
      }))

      const filtered = deferredSearch
        ? branchList.filter(
            (item) =>
              item.partner_name.toLowerCase().includes(deferredSearch) ||
              item.city.toLowerCase().includes(deferredSearch) ||
              item.products.some((p) => p.name.toLowerCase().includes(deferredSearch)),
          )
        : branchList

      return filtered.sort((a, b) => {
        if (sortBy === 'stock_asc') {
          return a.stock - b.stock || b.consumed - a.consumed || a.partner_name.localeCompare(b.partner_name, 'id-ID')
        }
        if (sortBy === 'name_asc') {
          return a.partner_name.localeCompare(b.partner_name, 'id-ID')
        }
        return b.consumed - a.consumed || a.stock - b.stock || a.partner_name.localeCompare(b.partner_name, 'id-ID')
      })
    }

    const byPair = new Map<
      string,
      {
        id: string
        partner_name: string
        city: string
        product_label: string
        consumed: number
        stock: number
        zero_items: number
      }
    >()
    for (const row of scopedRows) {
      const key = `${row.partner_id}:${row.product_id}`
      const current = byPair.get(key) ?? {
        id: key,
        partner_name: row.partner_name,
        city: row.city,
        product_label: row.product_name,
        consumed: 0,
        stock: 0,
        zero_items: 0,
      }
      current.consumed += row.consumed
      current.stock += row.current_qty
      if (current.stock <= 0) current.zero_items = 1
      byPair.set(key, current)
    }

    const detailList = [...byPair.values()]
    const filtered = deferredSearch
      ? detailList.filter(
          (item) =>
            item.partner_name.toLowerCase().includes(deferredSearch) ||
            item.city.toLowerCase().includes(deferredSearch) ||
            item.product_label.toLowerCase().includes(deferredSearch),
        )
      : detailList

    return filtered.sort((a, b) => {
      if (sortBy === 'stock_asc') {
        return a.stock - b.stock || b.consumed - a.consumed || a.partner_name.localeCompare(b.partner_name, 'id-ID')
      }
      if (sortBy === 'name_asc') {
        return a.partner_name.localeCompare(b.partner_name, 'id-ID') || a.product_label.localeCompare(b.product_label, 'id-ID')
      }
      return b.consumed - a.consumed || a.stock - b.stock || a.partner_name.localeCompare(b.partner_name, 'id-ID')
    })
  }, [rows, selectedProductId, groupMode, deferredSearch, sortBy])

  const selectedProductName = useMemo(
    () => productSummaries.find((item) => item.product_id === selectedProductId)?.product_name ?? null,
    [productSummaries, selectedProductId],
  )

  const hasFilters = Boolean(selectedProductId || searchQuery.trim())

  const handleModeChange = (nextMode: 'detail' | 'branches') => {
    setGroupMode(nextMode)
    setSortBy(nextMode === 'branches' ? 'consumed_desc' : 'stock_asc')
  }

  const handleResetFilters = () => {
    setSelectedProductId(null)
    setSearchQuery('')
  }

  if (loading) return <LoadingState label="Memuat data penjualan, pasokan, dan cabang..." />
  if (error) return <ErrorState message={getErrorMessage(error)} onRetry={onRetry} />
  if (rows.length === 0) {
    return (
      <EmptyState
        title="Belum ada data mitra"
        description="Data penjualan dan stok akan muncul setelah mitra melaporkan stok pada periode ini."
      />
    )
  }

  return (
    <div className="min-w-0 space-y-4">
      <p className="text-[13px] leading-[18px] text-[var(--ink-muted)]">
        Data langsung dari log mitra untuk periode {rangeLabel}. Klik salah satu produk untuk memfilter tabel.
      </p>

      {/* Ringkasan perbandingan 4 produk (pengganti kartu Perbandingan penjualan) */}
      <div
        className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4"
        aria-label="Perbandingan penjualan per produk"
      >
        {productSummaries.map((product) => {
          const isActive = selectedProductId === product.product_id
          const barPct = Math.max(6, Math.round((product.consumed / maxProductConsumed) * 100))
          return (
            <button
              key={product.product_id}
              type="button"
              aria-pressed={isActive}
              onClick={() =>
                setSelectedProductId((prev) => (prev === product.product_id ? null : product.product_id))
              }
              className={`min-h-[44px] min-w-0 cursor-pointer rounded-[var(--r-control)] border p-3 text-left transition-colors ${
                isActive
                  ? 'border-[var(--brand)] bg-[var(--brand-soft)]/55'
                  : 'border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)]/60'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="line-clamp-1 text-[13px] font-semibold text-[var(--ink)]">
                  {product.product_name}
                </span>
                {isActive ? (
                  <span className="shrink-0 text-[11px] font-semibold text-[var(--brand)]">Aktif</span>
                ) : null}
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-2">
                <span className="text-[16px] font-bold tabular-nums text-[var(--ink)]">
                  {product.consumed.toLocaleString('id-ID')} pcs
                </span>
                <span className="text-[12px] tabular-nums text-[var(--ink-muted)]">
                  Sisa {product.stock.toLocaleString('id-ID')} pcs
                </span>
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-muted)]">
                <div
                  className={`h-full rounded-full ${isActive ? 'bg-[var(--brand)]' : 'bg-[var(--ink)]/75'}`}
                  style={{ width: `${barPct}%` }}
                />
              </div>
            </button>
          )
        })}
      </div>

      {/* Kontrol pencarian, mode tabel (Per produk / Per cabang), dan urutan */}
      <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative min-w-0 flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--ink-muted)]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="Cari mitra, wilayah, atau produk..."
            aria-label="Cari mitra, wilayah, atau produk"
            className={`${uiAdminInputClass} min-h-11 w-full pl-9 pr-11 text-sm`}
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Hapus pencarian"
              className="absolute right-0 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-md text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)]"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex rounded-[var(--r-control)] border border-[var(--border)] bg-[var(--surface)] p-0.5"
            role="group"
            aria-label="Mode ringkasan tabel"
          >
            <button
              type="button"
              aria-pressed={groupMode === 'detail'}
              onClick={() => handleModeChange('detail')}
              className={`min-h-11 cursor-pointer rounded-[8px] px-3.5 text-[13px] font-semibold transition-colors ${
                groupMode === 'detail'
                  ? 'bg-[var(--ink)] text-white'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              Per produk
            </button>
            <button
              type="button"
              aria-pressed={groupMode === 'branches'}
              onClick={() => handleModeChange('branches')}
              className={`min-h-11 cursor-pointer rounded-[8px] px-3.5 text-[13px] font-semibold transition-colors ${
                groupMode === 'branches'
                  ? 'bg-[var(--ink)] text-white'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              Per cabang
            </button>
          </div>

          <select
            aria-label="Urutkan tabel"
            value={sortBy}
            onChange={(event) =>
              setSortBy(event.target.value as 'stock_asc' | 'consumed_desc' | 'name_asc')
            }
            className={`${uiAdminSelectClass} min-h-11 text-[13px]`}
          >
            <option value="stock_asc">Sisa stok terendah</option>
            <option value="consumed_desc">Penjualan tertinggi</option>
            <option value="name_asc">Nama mitra (A-Z)</option>
          </select>
        </div>
      </div>

      {/* Informasi jumlah baris & reset filter */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--ink-muted)]">
        <span>
          Menampilkan <strong className="tabular-nums text-[var(--ink)]">{tableRows.length.toLocaleString('id-ID')}</strong>{' '}
          {groupMode === 'branches' ? 'cabang' : 'pasangan mitra-produk'}
          {selectedProductName ? ` untuk ${selectedProductName}` : ''}
        </span>
        {hasFilters ? (
          <button
            type="button"
            onClick={handleResetFilters}
            className="min-h-11 cursor-pointer rounded-md px-3 text-[12px] font-semibold text-[var(--brand)] hover:bg-[var(--brand-soft)]"
          >
            Reset filter
          </button>
        ) : null}
      </div>

      {tableRows.length === 0 ? (
        <div className="rounded-[var(--r-card)] border border-[var(--border)] bg-[var(--surface)] px-4 py-8 text-center">
          <p className="text-sm font-semibold text-[var(--ink)]">Tidak ada data yang cocok dengan filter</p>
          <p className="mt-1 text-[13px] text-[var(--ink-muted)]">
            Ubah kata kunci pencarian atau tampilkan semua produk untuk melihat seluruh cabang.
          </p>
          <button
            type="button"
            onClick={handleResetFilters}
            className="mt-3 inline-flex min-h-11 cursor-pointer items-center justify-center rounded-[var(--r-control)] border border-[var(--border)] bg-[var(--surface-muted)] px-4 text-[13px] font-semibold text-[var(--ink)] hover:bg-[var(--border)]/60"
          >
            Reset filter
          </button>
        </div>
      ) : (
        <>
          {/* Tampilan mobile: daftar kartu bertumpuk tanpa scroll horizontal */}
          <ul
            className="divide-y divide-[var(--border)] overflow-hidden rounded-[var(--r-control)] border border-[var(--border)] bg-[var(--surface)] sm:hidden"
            aria-label="Daftar penjualan, pasokan, dan cabang"
          >
            {tableRows.map((row) => (
              <li key={row.id} className="space-y-1.5 px-3.5 py-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-[14px] font-semibold text-[var(--ink)]">{row.partner_name}</p>
                    <p className="truncate text-[12px] text-[var(--ink-muted)]">
                      {row.city} · {row.product_label}
                    </p>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-3 pt-1 text-[12px]">
                  <span className="text-[var(--ink-muted)]">
                    Berkurang ({shortRangeLabel}):{' '}
                    <strong className="tabular-nums text-[var(--ink)]">
                      {row.consumed.toLocaleString('id-ID')} pcs
                    </strong>
                  </span>
                  <span
                    className={`tabular-nums font-semibold ${
                      row.stock <= 0 ? 'text-[var(--danger)]' : 'text-[var(--ink)]'
                    }`}
                  >
                    Sisa {row.stock.toLocaleString('id-ID')} pcs
                  </span>
                </div>
              </li>
            ))}
          </ul>

          {/* Tampilan desktop & tablet: satu tabel terpusat */}
          <div className="admin-scroll-thin hidden max-h-[54vh] overflow-auto rounded-[var(--r-control)] border border-[var(--border)] bg-[var(--surface)] sm:block">
            <table className="w-full min-w-[600px] border-collapse text-left text-sm">
              <thead className="sticky top-0 z-10 border-b border-[var(--border)] bg-[var(--surface-muted)] text-xs font-semibold text-[var(--ink-muted)]">
                <tr>
                  <th scope="col" className="px-3.5 py-3">Mitra</th>
                  <th scope="col" className="px-3.5 py-3">Wilayah</th>
                  <th scope="col" className="px-3.5 py-3">
                    {groupMode === 'branches' ? 'Cakupan produk' : 'Produk'}
                  </th>
                  <th scope="col" className="px-3.5 py-3 text-right">
                    Berkurang ({shortRangeLabel})
                  </th>
                  <th scope="col" className="px-3.5 py-3 text-right">Sisa stok</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {tableRows.map((row) => (
                  <tr key={row.id} className="bg-[var(--surface)] transition-colors hover:bg-[var(--surface-muted)]/55">
                    <th scope="row" className="px-3.5 py-3 font-semibold text-[var(--ink)]">
                      {row.partner_name}
                    </th>
                    <td className="px-3.5 py-3 text-[var(--ink-muted)]">{row.city}</td>
                    <td className="px-3.5 py-3 text-[var(--ink)]">{row.product_label}</td>
                    <td className="px-3.5 py-3 text-right tabular-nums text-[var(--ink)]">
                      {row.consumed.toLocaleString('id-ID')} pcs
                    </td>
                    <td
                      className={`px-3.5 py-3 text-right tabular-nums ${
                        row.stock <= 0 ? 'font-semibold text-[var(--danger)]' : 'text-[var(--ink)]'
                      }`}
                    >
                      {row.stock.toLocaleString('id-ID')} pcs
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  )
}

function DataSciencePanel({
  summary,
  summaryLoading,
  summaryError,
  logPartners,
  logPartnersLoading,
  logPartnersError,
  totalPartners,
  logDataRange,
  onChangeLogDataRange,
  onRetry,
  onExport,
  onAnalysisCreated,
}: {
  summary?: WeeklySummary
  summaryLoading: boolean
  summaryError: Error | null
  logPartners: StockLogPartner[]
  logPartnersLoading: boolean
  logPartnersError: Error | null
  totalPartners: number
  logDataRange: LogDataRange
  onChangeLogDataRange: (next: LogDataRange) => void
  onRetry: () => void
  onExport: () => void
  onAnalysisCreated: (runId: string) => void
}) {
  const queryClient = useQueryClient()
  const [startingAi, setStartingAi] = useState(false)
  const [trackingRunId, setTrackingRunId] = useState<string | null>(null)
  const handledRunIdRef = useRef<string | null>(null)
  const sawTrackedRunRef = useRef(false)
  const [periodModalOpen, setPeriodModalOpen] = useState(false)
  const todayWib = useMemo(() => new Date(Date.now() + 7 * 60 * 60_000).toISOString().slice(0, 10), [])
  const defaultWeekRange = useMemo(() => {
    const todayDate = new Date(`${todayWib}T00:00:00Z`)
    const daysSinceMonday = (todayDate.getUTCDay() + 6) % 7
    const monday = new Date(todayDate.getTime() - daysSinceMonday * 86_400_000).toISOString().slice(0, 10)
    return { start: monday, end: todayWib }
  }, [todayWib])
  const [periodStart, setPeriodStart] = useState(defaultWeekRange.start)
  const [periodEnd, setPeriodEnd] = useState(defaultWeekRange.end)
  const [lastCreatedRange, setLastCreatedRange] = useState<{ start: string; end: string } | null>(null)
  const [analysisRun, setAnalysisRun] = useState<string | null>(null)
  const [selectedPartner, setSelectedPartner] = useState<StockLogPartner | null>(null)
  const [selectedReference, setSelectedReference] = useState<File | null>(null)
  const [uploadingReference, setUploadingReference] = useState(false)
  const [deleteReferenceTarget, setDeleteReferenceTarget] = useState<RawReference | null>(null)
  const [deletingReference, setDeletingReference] = useState(false)
  const [showAllReferences, setShowAllReferences] = useState(false)
  const [activeSection, setActiveSection] = useState<'reference' | 'weekly' | 'supply' | 'logs' | null>(null)
  const referenceInputRef = useRef<HTMLInputElement>(null)
  const rawReferences = useQuery<{ files: RawReference[] }>({
    queryKey: ['admin-raw-references'],
    queryFn: getRawReferences,
  })
  const analysisRunsQuery = useQuery<{ runs: AnalysisRun[]; active_run_id: string | null }>({
    queryKey: ['analysis-runs'],
    queryFn: getAnalysisRuns,
    refetchInterval: (query) => {
      const runs = query.state.data?.runs ?? []
      const hasCreating = runs.some((r) => r.status === 'creating')
      return trackingRunId || startingAi || hasCreating ? 1000 : false
    },
  })
  const trackedRun = useMemo(() => {
    const runs = analysisRunsQuery.data?.runs ?? []
    if (trackingRunId) {
      return runs.find((r) => r.id === trackingRunId) ?? null
    }
    return runs.find((r) => r.status === 'creating') ?? null
  }, [analysisRunsQuery.data?.runs, trackingRunId])

  const isAnalysisRunning = startingAi || trackedRun?.status === 'creating'

  const analysisProgress = useMemo(() => {
    const TOTAL_STEPS = 5
    const steps = trackedRun?.steps ?? []
    const succeededCount = steps.filter((s) => s.status === 'succeeded').length
    const hasRunning = steps.some((s) => s.status === 'running')
    const currentIndex = Math.min(
      TOTAL_STEPS,
      succeededCount + (hasRunning ? 1 : steps.length === 0 ? 1 : 0),
    )
    const rawPct =
      trackedRun?.status === 'draft'
        ? 100
        : Math.round(((succeededCount + (hasRunning ? 0.45 : 0.12)) / TOTAL_STEPS) * 100)
    const pct = Math.max(8, Math.min(99, rawPct))
    const label =
      trackedRun?.current_step?.trim() ||
      (startingAi
        ? 'Memulai pipeline analisis...'
        : steps.find((s) => s.status === 'running')?.label || 'Memproses analisis data...')
    return {
      totalSteps: TOTAL_STEPS,
      succeededCount,
      currentIndex,
      pct,
      label,
      steps,
    }
  }, [trackedRun, startingAi])

  useEffect(() => {
    sawTrackedRunRef.current = false
  }, [trackingRunId])

  useEffect(() => {
    if (!trackingRunId) return
    if (handledRunIdRef.current === trackingRunId) return
    if (!trackedRun) {
      if (sawTrackedRunRef.current && analysisRunsQuery.data && !analysisRunsQuery.isFetching && !startingAi) {
        handledRunIdRef.current = trackingRunId
        setTrackingRunId(null)
        void queryClient.invalidateQueries({ queryKey: ['analysis-runs'] })
        toast.error('Analisis data gagal. Data sementara telah dibersihkan — silakan jalankan Perbarui analisis lagi.')
      }
      return
    }
    if (trackedRun.id !== trackingRunId) return
    sawTrackedRunRef.current = true

    if (trackedRun.status === 'draft') {
      handledRunIdRef.current = trackedRun.id
      setTrackingRunId(null)
      setAnalysisRun(trackedRun.id)
      const rangeText = `${trackedRun.start_date} s/d ${trackedRun.end_date}`
      setLastCreatedRange({ start: trackedRun.start_date, end: trackedRun.end_date })
      void queryClient.invalidateQueries({ queryKey: ['analysis-runs'] })
      toast.success(`Run analisis (${rangeText}) selesai. Lanjutkan Training model di AI Insights.`)
      onAnalysisCreated(trackedRun.id)
    } else if (trackedRun.status === 'failed') {
      handledRunIdRef.current = trackedRun.id
      setTrackingRunId(null)
      toast.error(trackedRun.error || 'Analisis data gagal. Silakan jalankan Perbarui analisis lagi.')
    }
  }, [trackingRunId, trackedRun, analysisRunsQuery.data, analysisRunsQuery.isFetching, startingAi, queryClient, onAnalysisCreated])
  const visibleReferences = rawReferences.data?.files.filter((file) => showAllReferences || file.origin === 'admin') ?? []
  const adminReferenceCount = rawReferences.data?.files.filter((file) => file.origin === 'admin').length ?? 0
  const partnerLogs = useQuery<StockLog[]>({
    queryKey: ['admin-stock-logs-partner', selectedPartner?.partner_id],
    queryFn: () => getPartnerStockLogsById(selectedPartner!.partner_id),
    enabled: selectedPartner !== null,
  })
  const liveDetails = useQuery<LiveWeeklyDetail[]>({
    queryKey: ['admin-live-weekly-details', logDataRange.start, logDataRange.end],
    queryFn: () =>
      getLiveWeeklyDetails({
        start_date: logDataRange.start,
        end_date: logDataRange.end,
      }),
    enabled: activeSection === 'supply',
    refetchInterval: 30_000,
  })

  const currentWeekDays = useMemo(() => {
    const labels = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min']
    const mondayMs = Date.parse(`${defaultWeekRange.start}T00:00:00Z`)
    return labels.map((label, idx) => {
      const date = new Date(mondayMs + idx * 86_400_000).toISOString().slice(0, 10)
      return {
        label,
        date,
        dayNum: date.slice(8, 10),
        isFuture: date > todayWib,
      }
    })
  }, [defaultWeekRange.start, todayWib])

  const lastWeekRange = useMemo(() => {
    const mondayMs = Date.parse(`${defaultWeekRange.start}T00:00:00Z`)
    return {
      start: new Date(mondayMs - 7 * 86_400_000).toISOString().slice(0, 10),
      end: new Date(mondayMs - 1 * 86_400_000).toISOString().slice(0, 10),
    }
  }, [defaultWeekRange.start])

  const rolling7DaysRange = useMemo(() => {
    const todayMs = Date.parse(`${todayWib}T00:00:00Z`)
    return {
      start: new Date(todayMs - 6 * 86_400_000).toISOString().slice(0, 10),
      end: todayWib,
    }
  }, [todayWib])

  const periodValidationError = useMemo(() => {
    if (!periodStart || !periodEnd) return 'Pilih tanggal mulai dan tanggal selesai.'
    if (periodStart > periodEnd) return 'Tanggal mulai tidak boleh setelah tanggal selesai.'
    if (periodEnd > todayWib) return 'Tanggal selesai tidak boleh di masa depan.'
    const days = Math.round((Date.parse(`${periodEnd}T00:00:00Z`) - Date.parse(`${periodStart}T00:00:00Z`)) / 86_400_000) + 1
    if (days > 31) return 'Maksimal rentang analisis adalah 31 hari.'
    return null
  }, [periodStart, periodEnd, todayWib])

  const selectedPeriodDays = useMemo(() => {
    if (periodValidationError) return 0
    return Math.round((Date.parse(`${periodEnd}T00:00:00Z`) - Date.parse(`${periodStart}T00:00:00Z`)) / 86_400_000) + 1
  }, [periodStart, periodEnd, periodValidationError])

  const handleRunAnalysis = async () => {
    if (periodValidationError) {
      toast.error(periodValidationError)
      return
    }
    const start = periodStart
    const end = periodEnd
    setPeriodModalOpen(false)
    setStartingAi(true)
    setLastCreatedRange({ start, end })
    try {
      const created = await createAnalysisRun(start, end)
      handledRunIdRef.current = null
      if (created.status === 'draft') {
        setAnalysisRun(created.id)
        await queryClient.invalidateQueries({ queryKey: ['analysis-runs'] })
        toast.success(`Run analisis (${start} s/d ${end}) selesai. Lanjutkan Training model di AI Insights.`)
        onAnalysisCreated(created.id)
      } else {
        setTrackingRunId(created.id)
        await queryClient.invalidateQueries({ queryKey: ['analysis-runs'] })
      }
    } catch (error) {
      toast.error(getErrorMessage(error))
    } finally {
      setStartingAi(false)
    }
  }

  const handleUploadReference = async () => {
    if (!selectedReference) return
    setUploadingReference(true)
    try {
      await uploadRawReference(selectedReference)
      setSelectedReference(null)
      if (referenceInputRef.current) referenceInputRef.current.value = ''
      await queryClient.invalidateQueries({ queryKey: ['admin-raw-references'] })
      toast.success('File referensi tersimpan di database')
    } catch (error) {
      toast.error(getErrorMessage(error))
    } finally {
      setUploadingReference(false)
    }
  }

  const handleDeleteReference = async () => {
    if (!deleteReferenceTarget || deletingReference) return
    setDeletingReference(true)
    try {
      const deletedId = deleteReferenceTarget.id
      await deleteRawReference(deletedId)
      queryClient.setQueryData<{ files: RawReference[] }>(['admin-raw-references'], (current) =>
        current ? { files: current.files.filter((file) => file.id !== deletedId) } : current)
      setDeleteReferenceTarget(null)
      void queryClient.invalidateQueries({ queryKey: ['admin-raw-references'] })
      toast.success('File referensi dihapus dari database')
    } catch (error) {
      toast.error(getErrorMessage(error))
    } finally {
      setDeletingReference(false)
    }
  }

  return (
    <section className="space-y-6" aria-labelledby="data-science-title">
      <PageHeader
        title="Log & Data"
        titleId="data-science-title"
        description="Kelola data referensi, ringkasan konsumsi mingguan, dan riwayat perubahan stok mitra."
        actions={
          isAnalysisRunning ? (
            <div
              role="status"
              aria-live="polite"
              className="w-full sm:w-[340px] rounded-[var(--r-control)] border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 shadow-[var(--shadow-card)]"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <Loader2
                    className="size-3.5 shrink-0 animate-spin text-[var(--brand)]"
                    aria-hidden="true"
                  />
                  <span
                    className="truncate text-[12px] leading-[16px] font-semibold text-[var(--ink)]"
                    title={analysisProgress.label}
                  >
                    {analysisProgress.label}
                  </span>
                </div>
                <span className="shrink-0 text-[12px] leading-[16px] font-semibold tabular-nums text-[var(--brand)]">
                  {analysisProgress.currentIndex}/{analysisProgress.totalSteps} · {analysisProgress.pct}%
                </span>
              </div>

              <div
                role="progressbar"
                aria-label="Progres analisis data"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={analysisProgress.pct}
                className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-muted)]"
              >
                <div
                  className="h-full rounded-full bg-[var(--brand)] transition-[width] duration-300 ease-out"
                  style={{ width: `${analysisProgress.pct}%` }}
                />
              </div>

              <div className="mt-1.5 flex items-center justify-between gap-2 text-[12px] leading-[16px] text-[var(--ink-muted)]">
                <span className="truncate tabular-nums">
                  {trackedRun
                    ? `${trackedRun.start_date} s/d ${trackedRun.end_date}`
                    : lastCreatedRange
                      ? `${lastCreatedRange.start} s/d ${lastCreatedRange.end}`
                      : 'Menyiapkan periode'}
                </span>
                <div className="flex shrink-0 items-center gap-1" aria-hidden="true">
                  {Array.from({ length: analysisProgress.totalSteps }).map((_, idx) => {
                    const step = analysisProgress.steps.at(idx)
                    const dotClass =
                      !step
                        ? 'bg-[var(--border)]'
                        : step.status === 'succeeded'
                          ? 'bg-[var(--success)]'
                          : step.status === 'running'
                            ? 'bg-[var(--brand)] animate-pulse'
                            : 'bg-[var(--danger)]'
                    return (
                      <span
                        key={idx}
                        className={`size-1.5 rounded-full transition-colors ${dotClass}`}
                      />
                    )
                  })}
                </div>
              </div>
            </div>
          ) : (
            <AdminButton
              variant="primary"
              size="md"
              onClick={() => setPeriodModalOpen(true)}
            >
              <RefreshCw className="size-4" aria-hidden="true" />
              <span>Perbarui analisis</span>
            </AdminButton>
          )
        }
      />

      {analysisRun ? (
        <output className="block rounded-[var(--r-control)] border border-[var(--success)]/30 bg-[var(--success-soft)] px-4 py-3 text-[13px] font-medium text-[var(--success)]">
          Laporan periode {lastCreatedRange ? `${lastCreatedRange.start} s/d ${lastCreatedRange.end}` : 'terpilih'} tersimpan. Tinjau dan jalankan Training model di AI Insights.
        </output>
      ) : null}

      <LogDataCalendarFilter
        value={logDataRange}
        onChange={onChangeLogDataRange}
      />

      <div
        className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4"
        aria-label="Kategori Log & Data"
      >
        {([
          {
            id: 'reference',
            title: 'Referensi & analisis (upload data untuk training model)',
            description: 'Unggah dokumen referensi dan ekspor data CSV',
            metric: rawReferences.isLoading ? (
              <SkeletonPill className="h-5 w-24" />
            ) : (
              `${adminReferenceCount} file admin`
            ),
            Icon: Database,
          },
          {
            id: 'weekly',
            title: 'Analisis perubahan stok mingguan per mitra',
            description: 'Ringkasan log dan rata-rata konsumsi sesuai periode',
            metric: summaryLoading ? (
              <SkeletonPill className="h-5 w-28" />
            ) : (
              `${summary?.total_logs_this_week ?? 0} log · ${formatLogDataShortBadge(logDataRange)}`
            ),
            Icon: TrendingUp,
          },
          {
            id: 'supply',
            title: 'Penjualan, pasokan & cabang',
            description: 'Perbandingan produk, rincian stok mitra, dan ringkasan cabang',
            metric: summaryLoading ? (
              <SkeletonPill className="h-5 w-36" />
            ) : (
              `${(summary?.total_units_consumed ?? 0).toLocaleString('id-ID')} pcs · ${summary?.active_partners_count ?? 0}/${totalPartners} cabang`
            ),
            Icon: Truck,
          },
          {
            id: 'logs',
            title: 'Log perkembangan per mitra',
            description: 'Riwayat lengkap perubahan stok harian mitra',
            metric: logPartnersLoading ? (
              <SkeletonPill className="h-5 w-24" />
            ) : (
              `${logPartners.length} mitra · ${formatLogDataShortBadge(logDataRange)}`
            ),
            Icon: History,
          },
        ] as const).map(({ id, title, description, metric, Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveSection(id)}
            className="group flex h-full min-h-[156px] min-w-0 cursor-pointer flex-col justify-between rounded-[var(--r-card)] border border-[var(--border)] bg-[var(--surface)] p-4 text-left shadow-[var(--shadow-card)] transition-colors duration-150 hover:bg-[var(--surface-muted)]/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)] sm:p-5"
            aria-label={`Buka ${title}`}
          >
            <div className="flex w-full items-start gap-3.5">
              <span
                className="grid size-10 shrink-0 place-items-center rounded-[var(--r-control)] bg-[var(--brand-soft)] text-[var(--brand)]"
                aria-hidden="true"
              >
                <Icon className="size-5" />
              </span>
              <div className="min-w-0 flex-1">
                <span className="line-clamp-2 text-[15px] leading-[22px] font-semibold text-[var(--ink)]">
                  {title}
                </span>
                <span className="mt-1 block truncate text-[13px] leading-[18px] text-[var(--ink-muted)]">
                  {description}
                </span>
              </div>
            </div>
            <div className="mt-4 flex w-full items-center justify-between gap-2 border-t border-[var(--border)] pt-3">
              <StatusBadge tone="neutral" hideDot>
                {metric}
              </StatusBadge>
              <ChevronRight
                className="size-4 shrink-0 text-[var(--ink-muted)] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-[var(--ink)]"
                aria-hidden="true"
              />
            </div>
          </button>
        ))}
      </div>

      <Dialog.Root open={activeSection !== null} onOpenChange={(open) => { if (!open) setActiveSection(null) }}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-ink-900/60" />
          <Dialog.Content className="admin-modal fixed inset-x-2 top-1/2 z-50 mx-auto flex max-h-[calc(100dvh-1rem)] w-auto max-w-6xl -translate-y-1/2 flex-col overflow-hidden rounded-xl bg-paper shadow-2xl focus:outline-none sm:inset-x-6 sm:max-h-[calc(100dvh-3rem)]">
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-line bg-surface px-4 py-3 sm:px-6">
              <div className="min-w-0">
                <Dialog.Title className="min-w-0 font-display text-base font-semibold text-ink-900 sm:text-lg">
                  {{ reference: 'Referensi & analisis', weekly: 'Analisis Perubahan Stok Mingguan per Mitra', supply: 'Penjualan, pasokan & cabang', logs: 'Log perkembangan per mitra' }[activeSection ?? 'reference']}
                </Dialog.Title>
                {activeSection && activeSection !== 'reference' ? (
                  <p className="mt-0.5 truncate text-xs text-muted">
                    Periode aktif: {formatLogDataRangeLabel(logDataRange)}
                  </p>
                ) : null}
              </div>
              <Dialog.Description className="sr-only">Detail fitur Log & Data</Dialog.Description>
              <Dialog.Close className="grid size-11 shrink-0 place-items-center rounded-md text-ink-700 hover:bg-ink-100 focus-visible:outline-2 focus-visible:outline-ink-900" aria-label="Tutup modal">
                <X className="size-5" aria-hidden="true" />
              </Dialog.Close>
            </div>
            <div className="min-h-0 min-w-0 overflow-y-auto p-3 sm:p-5">
              {activeSection === 'weekly' && <div className="mb-4">

      <dl className="dashboard-surface grid divide-y divide-line px-4 sm:grid-cols-3 sm:divide-x sm:divide-y-0 sm:px-0">
        <div className="py-3 sm:px-4">
          <dt className="text-xs font-semibold uppercase tracking-wider text-muted">
            Log ({formatLogDataShortBadge(logDataRange)})
          </dt>
          <dd className="mt-1 font-display text-2xl font-bold tabular-nums text-ink-900">{summaryError ? '—' : summaryLoading ? '…' : summary?.total_logs_this_week ?? 0}</dd>
        </div>
        <div className="py-3 sm:px-4">
          <dt className="text-xs font-semibold uppercase tracking-wider text-muted">Mitra aktif melapor</dt>
          <dd className="mt-1 font-display text-2xl font-bold tabular-nums text-ink-900">{summaryError ? '—' : summaryLoading ? '…' : `${summary?.active_partners_count ?? 0} / ${totalPartners}`}</dd>
        </div>
        <div className="py-3 sm:px-4">
          <dt className="text-xs font-semibold uppercase tracking-wider text-muted">Rata-rata konsumsi harian</dt>
          <dd className="mt-1 font-display text-2xl font-bold tabular-nums text-ink-900">{summaryError ? '—' : summaryLoading ? '…' : `${Math.round((summary?.total_units_consumed ?? 0) / Math.max(1, summary?.daily_update_breakdown.length ?? 0)).toLocaleString('id-ID')} pcs`}</dd>
        </div>
      </dl></div>}

      {activeSection === 'reference' && <section className="dashboard-surface min-w-0 overflow-hidden" aria-labelledby="raw-reference-title">
        <div className="p-4 sm:p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 id="raw-reference-title" className="font-display text-base font-semibold text-ink-900">Referensi & analisis</h2>
            <span className="text-xs text-muted">PDF, CSV, JSON, MD, TXT, DOCX · maks. 10 MB</span>
          </div>
          <div className="mt-4 grid min-w-0 gap-2 lg:grid-cols-[minmax(0,1fr)_auto_auto]">
            <input ref={referenceInputRef} type="file" accept=".pdf,.csv,.json,.md,.txt,.docx"
              onChange={(event) => setSelectedReference(event.target.files?.[0] ?? null)}
              aria-label="Pilih file referensi mentah"
              className="block min-h-11 w-full min-w-0 overflow-hidden rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink-900 file:mr-3 file:rounded file:border-0 file:bg-ink-100 file:px-2 file:py-1 file:text-ink-900" />
            <button type="button" onClick={() => void handleUploadReference()}
              disabled={!selectedReference || uploadingReference}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-ink-900 px-3 text-sm font-semibold text-white hover:bg-ink-700 disabled:cursor-not-allowed disabled:opacity-50">
              <Upload className="size-4" aria-hidden="true" />{uploadingReference ? 'Mengunggah...' : 'Unggah file'}
            </button>
            <button type="button" onClick={onExport}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-line bg-surface px-3 text-sm font-semibold text-ink-900 hover:bg-ink-50">
              <Download className="size-4" aria-hidden="true" />Ekspor CSV
            </button>
          </div>
        </div>
        <div className="border-t border-line px-4 py-3 sm:px-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-ink-900">File di database</h3>
            {rawReferences.data ? <select aria-label="Tampilkan referensi" value={showAllReferences ? 'all' : 'admin'}
              onChange={(event) => setShowAllReferences(event.target.value === 'all')}
              className="min-h-11 max-w-full rounded-md border border-line bg-surface px-3 text-sm text-ink-900 focus-visible:outline-2 focus-visible:outline-ink-900">
              <option value="admin">Unggahan Admin ({adminReferenceCount})</option>
              <option value="all">Semua file ({rawReferences.data.files.length})</option>
            </select> : null}
          </div>
          {rawReferences.isError ? <span className="mt-3 block text-sm text-crit-fg" role="alert">Daftar referensi gagal dimuat.</span> : null}
          {visibleReferences.length ? <ul className="mt-2 max-h-52 divide-y divide-line overflow-y-auto" aria-label="Referensi tersimpan di database">
            {visibleReferences.map((file) => <li key={file.id} className="flex min-w-0 items-center justify-between gap-3 py-2 text-sm">
              <span className="min-w-0 truncate text-ink-900" title={file.file_name}>{file.file_name}</span>
              <span className="flex shrink-0 items-center gap-1">
                <span className="text-xs uppercase text-muted">{showAllReferences && file.origin === 'migration' ? 'Impor · ' : ''}{file.category} · <span className="tabular-nums">{(file.size_bytes / 1024).toFixed(0)} KB</span></span>
                {file.origin === 'admin' ? <button type="button" onClick={() => setDeleteReferenceTarget(file)}
                  aria-label={`Hapus ${file.file_name}`} title="Hapus file"
                  className="grid size-11 shrink-0 place-items-center rounded-md text-crit-fg hover:bg-crit-bg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-crit">
                  <Trash2 className="size-4" aria-hidden="true" />
                </button> : null}
              </span>
            </li>)}
          </ul> : rawReferences.data ? <span className="mt-2 block text-sm text-muted">Belum ada file pada tampilan ini.</span> : null}
        </div>
      </section>}

      {activeSection === 'weekly' && <PartnerDailyLogChart
        summary={summary}
        loading={summaryLoading}
        error={summaryError}
        onRetry={onRetry}
      />}

      {activeSection === 'supply' && (
        <LiveWeeklyAnalysis
          rows={liveDetails.data ?? []}
          loading={liveDetails.isLoading}
          error={liveDetails.error}
          rangeLabel={formatLogDataRangeLabel(logDataRange)}
          shortRangeLabel={formatLogDataShortBadge(logDataRange)}
          onRetry={() => void liveDetails.refetch()}
        />
      )}

      {activeSection === 'logs' && <div className="dashboard-surface overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <h3 className="font-semibold text-ink-900">Log perkembangan per mitra</h3>
          <span className="text-xs font-medium text-muted">
            {formatLogDataRangeLabel(logDataRange)}
          </span>
        </div>
        {logPartnersError ? <div className="p-4"><ErrorState message={getErrorMessage(logPartnersError)} onRetry={onRetry} /></div> : null}
        {logPartnersLoading ? <LoadingState label="Memuat daftar mitra..." /> : null}
        {!logPartnersLoading && !logPartnersError && logPartners.length === 0 ? <EmptyState title="Belum ada log stok pada periode ini" description={`Tidak ada mitra yang mengirim laporan stok pada ${formatLogDataRangeLabel(logDataRange)}.`} /> : null}
        <div className="divide-y divide-line">
          {logPartners.map((partner) => (
            <button
              key={partner.partner_id}
              type="button"
              onClick={() => { setActiveSection(null); setSelectedPartner(partner) }}
              className="group flex min-h-16 w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-ink-50 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink-700"
            >
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold text-ink-900 group-hover:text-ink-700">
                  {partner.partner_name}
                </span>
                <span className="mt-0.5 block text-xs text-muted">
                  {partner.log_count} log tercatat · Terakhir: {formatDetailedDateTime(partner.latest_update)}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-2">
                <span className="hidden text-xs font-medium text-muted group-hover:text-ink-900 sm:inline">
                  Lihat detail
                </span>
                <ChevronRight className="size-4 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-ink-900" aria-hidden="true" />
              </span>
            </button>
          ))}
        </div>
      </div>}
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <PartnerStockLogDialog
        partner={selectedPartner}
        open={selectedPartner !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedPartner(null)
        }}
        query={partnerLogs}
      />
      <AdminModal
        open={periodModalOpen}
        onOpenChange={(open) => {
          if (!open && !startingAi) setPeriodModalOpen(false)
        }}
        title="Pilih periode analisis data"
        description="Tentukan rentang tanggal pengambilan data untuk analisis dan pembaruan model."
        maxWidthClass="sm:max-w-lg"
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AdminButton
              type="button"
              variant="outline"
              disabled={startingAi}
              onClick={() => setPeriodModalOpen(false)}
              className="w-full sm:w-auto"
            >
              Batal
            </AdminButton>
            <AdminButton
              type="button"
              variant="primary"
              disabled={startingAi || Boolean(periodValidationError)}
              onClick={() => void handleRunAnalysis()}
              className="w-full sm:w-auto"
            >
              {startingAi ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
              <span>{startingAi ? 'Mengambil & menganalisis...' : 'Mulai analisis'}</span>
            </AdminButton>
          </div>
        }
      >
        <div className="space-y-5">
          {/* Pilihan cepat periode */}
          <div>
            <p className="text-[13px] leading-[18px] font-semibold text-[var(--ink)]">
              Pilihan cepat
            </p>
            <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {[
                { label: 'Minggu ini (Default)', start: defaultWeekRange.start, end: defaultWeekRange.end },
                { label: 'Minggu kemarin', start: lastWeekRange.start, end: lastWeekRange.end },
                { label: 'Hari ini saja', start: todayWib, end: todayWib },
                { label: '7 hari terakhir', start: rolling7DaysRange.start, end: rolling7DaysRange.end },
              ].map((preset) => {
                const active = periodStart === preset.start && periodEnd === preset.end
                return (
                  <button
                    key={preset.label}
                    type="button"
                    disabled={startingAi}
                    onClick={() => {
                      setPeriodStart(preset.start)
                      setPeriodEnd(preset.end)
                    }}
                    className={`min-h-11 cursor-pointer rounded-[12px] border px-3.5 py-2.5 text-left transition-colors ${
                      active
                        ? 'border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--ink)]'
                        : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-muted)]'
                    }`}
                  >
                    <span
                      className={`block text-[13px] leading-[18px] font-semibold ${
                        active ? 'text-[var(--brand)]' : 'text-[var(--ink)]'
                      }`}
                    >
                      {preset.label}
                    </span>
                    <span className="mt-0.5 block text-[12px] leading-[16px] tabular-nums text-[var(--ink-muted)]">
                      {preset.start === preset.end ? preset.start : `${preset.start} s/d ${preset.end}`}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>

          {/* Pilih satu hari di minggu ini */}
          <div>
            <p className="text-[13px] leading-[18px] font-semibold text-[var(--ink)]">
              Pilih hari di minggu ini (1 hari)
            </p>
            <div className="mt-2.5 grid grid-cols-7 gap-1.5">
              {currentWeekDays.map((day) => {
                const selectedSingle = periodStart === day.date && periodEnd === day.date
                return (
                  <button
                    key={day.date}
                    type="button"
                    disabled={startingAi || day.isFuture}
                    onClick={() => {
                      setPeriodStart(day.date)
                      setPeriodEnd(day.date)
                    }}
                    className={`flex min-h-12 cursor-pointer flex-col items-center justify-center rounded-[12px] border px-1 py-1.5 text-center transition-colors disabled:cursor-not-allowed disabled:opacity-35 ${
                      selectedSingle
                        ? 'border-[var(--ink)] bg-[var(--ink)] text-white'
                        : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-muted)]'
                    }`}
                  >
                    <span
                      className={`text-[12px] leading-[16px] font-medium ${
                        selectedSingle ? 'text-white/80' : 'text-[var(--ink-muted)]'
                      }`}
                    >
                      {day.label}
                    </span>
                    <span className="text-[13px] leading-[18px] font-bold tabular-nums">
                      {day.dayNum}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>

          {/* Rentang tanggal kustom */}
          <div>
            <p className="text-[13px] leading-[18px] font-semibold text-[var(--ink)]">
              Rentang tanggal kustom (maksimal 31 hari)
            </p>
            <div className="mt-2.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block space-y-1.5">
                <span className="block text-[12px] leading-[16px] font-medium text-[var(--ink-muted)]">
                  Dari tanggal
                </span>
                <input
                  type="date"
                  max={todayWib}
                  value={periodStart}
                  disabled={startingAi}
                  onChange={(e) => setPeriodStart(e.target.value)}
                  className={`${uiAdminInputClass} tabular-nums`}
                />
              </label>
              <label className="block space-y-1.5">
                <span className="block text-[12px] leading-[16px] font-medium text-[var(--ink-muted)]">
                  Sampai tanggal
                </span>
                <input
                  type="date"
                  max={todayWib}
                  value={periodEnd}
                  disabled={startingAi}
                  onChange={(e) => setPeriodEnd(e.target.value)}
                  className={`${uiAdminInputClass} tabular-nums`}
                />
              </label>
            </div>
          </div>

          {/* Ringkasan & Validasi */}
          {periodValidationError ? (
            <p
              role="alert"
              className="rounded-[12px] border border-[var(--danger)]/25 bg-[var(--danger-soft)] px-3.5 py-2.5 text-[13px] font-medium text-[var(--danger)]"
            >
              {periodValidationError}
            </p>
          ) : (
            <div className="rounded-[12px] border border-[var(--border)] bg-[var(--surface-muted)] px-4 py-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] leading-[18px] font-semibold text-[var(--ink)]">
                  Periode yang akan diambil
                </span>
                <StatusBadge tone="neutral" hideDot>
                  {selectedPeriodDays} hari
                </StatusBadge>
              </div>
              <p className="mt-1 text-[13px] leading-[18px] font-medium tabular-nums text-[var(--ink)]">
                {periodStart} s/d {periodEnd} WIB
              </p>
              <p className="mt-1 text-[12px] leading-[16px] text-[var(--ink-muted)]">
                Mengambil seluruh profil mitra, alamat/domisili, perubahan stok, log jam &amp; menit WIB, serta pesanan hanya pada rentang ini.
              </p>
            </div>
          )}
        </div>
      </AdminModal>
      <Dialog.Root open={deleteReferenceTarget !== null} onOpenChange={(open) => {
        if (!open && !deletingReference) setDeleteReferenceTarget(null)
      }}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-ink-900/60" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl bg-surface p-5 shadow-2xl focus:outline-none sm:p-6">
            <Dialog.Title className="font-display text-lg font-semibold text-ink-900">Hapus file referensi?</Dialog.Title>
            <Dialog.Description className="mt-2 break-words text-sm leading-6 text-ink-700">
              {deleteReferenceTarget?.file_name} akan dihapus dari database. Model yang sudah diterbitkan tetap memakai hasil sebelumnya sampai analisis diperbarui.
            </Dialog.Description>
            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button type="button" disabled={deletingReference} onClick={() => setDeleteReferenceTarget(null)}
                className="min-h-11 rounded-md border border-line px-4 text-sm font-semibold text-ink-900 disabled:opacity-50">Batal</button>
              <button type="button" disabled={deletingReference} onClick={() => void handleDeleteReference()}
                className="min-h-11 rounded-md bg-crit px-4 text-sm font-semibold text-white hover:bg-crit-fg disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-crit">
                {deletingReference ? 'Menghapus...' : 'Hapus file'}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </section>
  )
}

function PartnerDailyLogChart({
  summary,
  loading,
  error,
  onRetry,
}: {
  summary?: WeeklySummary
  loading: boolean
  error: Error | null
  onRetry: () => void
}) {
  const [viewMode, setViewMode] = useState<'both' | 'bar' | 'line'>('both')
  const [hoveredPartnerId, setHoveredPartnerId] = useState<string | null>(null)
  const [hoveredDayIndex, setHoveredDayIndex] = useState<number | null>(null)

  const days = summary?.daily_update_breakdown ?? []

  // Agregasi mutasi stok per mitra selama 1 minggu penuh
  const partnerWeeklyStats = useMemo(() => {
    if (!summary) return []

    const map = new Map<
      string,
      {
        partner_id: string
        partner_name: string
        total_logs: number
        active_days: number
        peak_day: string
        peak_day_logs: number
        daily_breakdown: Record<string, number>
      }
    >()

    for (const entry of summary.partner_daily_log_breakdown) {
      if (!map.has(entry.partner_id)) {
        map.set(entry.partner_id, {
          partner_id: entry.partner_id,
          partner_name: entry.partner_name,
          total_logs: 0,
          active_days: 0,
          peak_day: entry.day,
          peak_day_logs: 0,
          daily_breakdown: {},
        })
      }
      const stat = map.get(entry.partner_id)!
      stat.daily_breakdown[entry.day] = (stat.daily_breakdown[entry.day] ?? 0) + entry.log_count
      stat.total_logs += entry.log_count
      if (entry.log_count > 0) {
        stat.active_days += 1
      }
      if (entry.log_count > stat.peak_day_logs) {
        stat.peak_day_logs = entry.log_count
        stat.peak_day = entry.day
      }
    }

    const totalLogsNetwork = summary.total_logs_this_week || 1
    return Array.from(map.values())
      .filter((p) => p.total_logs > 0)
      .map((p) => ({
        ...p,
        percentage_of_total: Math.round((p.total_logs / totalLogsNetwork) * 1000) / 10,
      }))
      .sort(
        (a, b) =>
          b.total_logs - a.total_logs || a.partner_name.localeCompare(b.partner_name, 'id-ID'),
      )
  }, [summary])

  const topPartner = partnerWeeklyStats.length > 0 ? partnerWeeklyStats[0] : undefined
  const maxWeeklyLogs = partnerWeeklyStats.reduce((max, p) => Math.max(max, p.total_logs), 0)

  // Hari terpadat dalam 7 hari
  const peakDayEntry = useMemo(() => {
    if (days.length === 0) return null
    return [...days].sort((a, b) => b.log_count - a.log_count)[0]
  }, [days])

  const peakDayLabel = peakDayEntry
    ? new Date(`${peakDayEntry.day}T12:00:00`).toLocaleDateString('id-ID', {
        weekday: 'long',
        day: 'numeric',
        month: 'short',
      })
    : '-'

  // Konfigurasi Geometri SVG Line Chart
  const lineW = 680
  const lineH = 240
  const linePadding = { top: 25, right: 30, bottom: 42, left: 45 }
  const linePlotW = lineW - linePadding.left - linePadding.right
  const linePlotH = lineH - linePadding.top - linePadding.bottom

  const maxDailyLog = Math.max(...days.map((d) => d.log_count), 5)
  const lineYMax = Math.max(10, Math.ceil(maxDailyLog / 5) * 5)

  const getLineX = (i: number) => {
    if (days.length <= 1) return linePadding.left + linePlotW / 2
    return linePadding.left + (i / (days.length - 1)) * linePlotW
  }

  const getLineY = (val: number) => {
    return linePadding.top + linePlotH - (Math.min(val, lineYMax) / lineYMax) * linePlotH
  }

  const totalPoints = days.map((d, i) => ({
    x: getLineX(i),
    y: getLineY(d.log_count),
    log_count: d.log_count,
    active_partners: d.active_partners,
    day: d.day,
  }))

  const totalLinePath = totalPoints
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ')

  const totalAreaPath =
    totalPoints.length > 0
      ? `${totalLinePath} L ${totalPoints[totalPoints.length - 1].x.toFixed(1)} ${(linePadding.top + linePlotH).toFixed(1)} L ${totalPoints[0].x.toFixed(1)} ${(linePadding.top + linePlotH).toFixed(1)} Z`
      : ''

  // Trend line untuk top 1 & top 2 partner
  const top1 = partnerWeeklyStats.length > 0 ? partnerWeeklyStats[0] : undefined
  const top1Points = top1
    ? days.map((d, i) => ({
        x: getLineX(i),
        y: getLineY(top1.daily_breakdown[d.day] ?? 0),
        val: top1.daily_breakdown[d.day] ?? 0,
      }))
    : []
  const top1LinePath = top1Points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ')

  const top2 = partnerWeeklyStats.length > 1 ? partnerWeeklyStats[1] : undefined
  const top2Points = top2
    ? days.map((d, i) => ({
        x: getLineX(i),
        y: getLineY(top2.daily_breakdown[d.day] ?? 0),
        val: top2.daily_breakdown[d.day] ?? 0,
      }))
    : []
  const top2LinePath = top2Points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ')

  // Konfigurasi Geometri SVG Bar Chart (Top 7 Mitra)
  const topPartnersForBar = partnerWeeklyStats.slice(0, 7)
  const barSvgW = 640
  const barSvgH = 240
  const barPadding = { top: 32, right: 25, bottom: 56, left: 45 }
  const barPlotW = barSvgW - barPadding.left - barPadding.right
  const barPlotH = barSvgH - barPadding.top - barPadding.bottom

  const barYMax = Math.max(10, Math.ceil(maxWeeklyLogs / 5) * 5)
  const barCount = topPartnersForBar.length
  const barSlotW = barCount > 0 ? barPlotW / barCount : barPlotW
  const barWidth = Math.min(48, Math.max(26, barSlotW * 0.58))

  return (
    <section className="dashboard-surface overflow-hidden" aria-labelledby="partner-weekly-log-title">
      {/* Header dengan Title dan View Switcher */}
      <div className="flex flex-col gap-3 border-b border-line p-3.5 sm:p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-ink-900 text-white">
              <BarChart3 className="size-3.5" aria-hidden="true" />
            </span>
            <h2 id="partner-weekly-log-title" className="font-semibold text-ink-900 truncate">
              Analisis Perubahan Stok Mingguan per Mitra
            </h2>
          </div>
        </div>

        {/* View Switcher Toggle - Touch-Friendly 44px on Mobile */}
        <div
          className="grid grid-cols-3 gap-1 rounded-lg border border-line bg-ink-50/70 p-1 text-xs w-full sm:w-auto shrink-0"
          role="tablist"
          aria-label="Tampilan diagram log mingguan"
        >
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'both'}
            onClick={() => setViewMode('both')}
            className={`inline-flex min-h-11 sm:min-h-8 items-center justify-center rounded-md px-3 py-1.5 text-center font-medium transition-all active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-ink-900 ${
              viewMode === 'both'
                ? 'bg-surface font-semibold text-ink-900 shadow-xs'
                : 'text-muted hover:text-ink-900'
            }`}
          >
            Semua
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'bar'}
            onClick={() => setViewMode('bar')}
            className={`inline-flex min-h-11 sm:min-h-8 items-center justify-center rounded-md px-3 py-1.5 text-center font-medium transition-all active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-ink-900 ${
              viewMode === 'bar'
                ? 'bg-surface font-semibold text-ink-900 shadow-xs'
                : 'text-muted hover:text-ink-900'
            }`}
          >
            Peringkat
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'line'}
            onClick={() => setViewMode('line')}
            className={`inline-flex min-h-11 sm:min-h-8 items-center justify-center rounded-md px-3 py-1.5 text-center font-medium transition-all active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-ink-900 ${
              viewMode === 'line'
                ? 'bg-surface font-semibold text-ink-900 shadow-xs'
                : 'text-muted hover:text-ink-900'
            }`}
          >
            Tren 7 Hari
          </button>
        </div>
      </div>

      {loading ? (
        <div className="p-6 sm:p-8">
          <LoadingState label="Memuat rekap analisis log mingguan..." />
        </div>
      ) : error ? (
        <div className="p-4 sm:p-5">
          <ErrorState message={getErrorMessage(error)} onRetry={onRetry} />
        </div>
      ) : partnerWeeklyStats.length === 0 ? (
        <div className="p-4 sm:p-5">
          <EmptyState
            title="Belum ada aktivitas log minggu ini"
            description="Diagram akan otomatis terisi setelah mitra mencatat perubahan atau mutasi stok."
          />
        </div>
      ) : (
        <div className="p-3.5 sm:p-5 space-y-4 sm:space-y-5">
          <div className="flex flex-wrap gap-x-5 gap-y-1 border-b border-line pb-3 text-xs text-muted">
            <span>Mitra teraktif: <strong className="font-semibold text-ink-900">{topPartner?.partner_name ?? '—'}</strong></span>
            <span>Hari puncak: <strong className="font-semibold text-ink-900">{peakDayLabel}</strong> <span className="tabular-nums">({peakDayEntry?.log_count ?? 0} log)</span></span>
          </div>

          {/* Container Charts (Bisa Both, Hanya Bar, atau Hanya Line) */}
          <div className={`grid gap-4 sm:gap-5 ${viewMode === 'both' ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'}`}>
            {/* 1. BAR CHART: Peringkat Volume Perubahan Stok per Mitra */}
            {(viewMode === 'both' || viewMode === 'bar') && (
              <div className="min-w-0 p-1">
                <div className="flex items-center justify-between pb-3 border-b border-line">
                  <div>
                    <h3 className="text-sm font-semibold text-ink-900">
                      Peringkat Perubahan Stok
                    </h3>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-full bg-ink-100 px-2 py-0.5 text-[11px] font-semibold text-ink-900 tabular-nums">
                    {partnerWeeklyStats.length} Mitra
                  </span>
                </div>

                {/* SVG Bar Chart Visualization */}
                <div className="relative mt-3 w-full overflow-hidden">
                  <svg
                    viewBox={`0 0 ${barSvgW} ${barSvgH}`}
                    preserveAspectRatio="xMidYMid meet"
                    className="w-full h-auto max-w-full overflow-visible"
                    aria-label="Diagram batang peringkat perubahan stok mitra"
                  >
                    {/* Grid horizontal */}
                    {[0, 0.25, 0.5, 0.75, 1].map((pct, idx) => {
                      const y = barPadding.top + barPlotH * (1 - pct)
                      const val = Math.round(barYMax * pct)
                      return (
                        <g key={idx}>
                          <line
                            x1={barPadding.left}
                            y1={y}
                            x2={barPadding.left + barPlotW}
                            y2={y}
                            stroke="#e2e8f0"
                            strokeDasharray={pct === 0 ? 'none' : '3 3'}
                            strokeWidth="1"
                          />
                          <text
                            x={barPadding.left - 6}
                            y={y + 3.5}
                            textAnchor="end"
                            className="text-[10px] fill-slate-400 font-sans tabular-nums"
                          >
                            {val}
                          </text>
                        </g>
                      )
                    })}

                    {/* Bars */}
                    {topPartnersForBar.map((entry, idx) => {
                      const slotX = barPadding.left + idx * barSlotW
                      const barX = slotX + (barSlotW - barWidth) / 2
                      const barH = (entry.total_logs / barYMax) * barPlotH
                      const barY = barPadding.top + barPlotH - barH
                      const isTop = idx === 0
                      const isHovered = hoveredPartnerId === entry.partner_id

                      const shortName =
                        entry.partner_name.length > 9
                          ? `${entry.partner_name.slice(0, 8)}…`
                          : entry.partner_name

                      return (
                        <g
                          key={entry.partner_id}
                          role="button"
                          tabIndex={0}
                          aria-label={`${entry.partner_name}: ${entry.total_logs} log`}
                          className="cursor-pointer transition-opacity outline-hidden focus:outline-hidden"
                          onClick={() =>
                            setHoveredPartnerId((prev) =>
                              prev === entry.partner_id ? null : entry.partner_id,
                            )
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault()
                              setHoveredPartnerId((prev) =>
                                prev === entry.partner_id ? null : entry.partner_id,
                              )
                            }
                          }}
                          onMouseEnter={() => setHoveredPartnerId(entry.partner_id)}
                          onMouseLeave={() => setHoveredPartnerId(null)}
                        >
                          {/* Hit area lebih besar untuk sentuhan tap mobile */}
                          <rect
                            x={slotX}
                            y={barPadding.top}
                            width={barSlotW}
                            height={barPlotH + barPadding.bottom}
                            fill="transparent"
                          />

                          {/* Highlight background saat hover/tap */}
                          {isHovered && (
                            <rect
                              x={slotX + 2}
                              y={barPadding.top}
                              width={barSlotW - 4}
                              height={barPlotH}
                              fill="#f1f5f9"
                              rx="4"
                              opacity="0.8"
                            />
                          )}

                          {/* Batang Bar */}
                          <rect
                            x={barX}
                            y={barY}
                            width={barWidth}
                            height={Math.max(barH, 3)}
                            rx="4"
                            fill={
                              isTop
                                ? '#b83a6a'
                                : idx === 1
                                ? '#334155'
                                : idx === 2
                                ? '#0d9488'
                                : '#64748b'
                            }
                            className={`transition-all duration-150 ${
                              isHovered ? 'brightness-110 filter' : ''
                            }`}
                          />

                          {/* Angka nilai di atas bar */}
                          <text
                            x={barX + barWidth / 2}
                            y={Math.max(barY - 6, barPadding.top - 2)}
                            textAnchor="middle"
                            className={`text-[11px] font-semibold tabular-nums ${
                              isTop ? 'fill-rose-700' : 'fill-slate-700'
                            }`}
                          >
                            {entry.total_logs}
                          </text>

                          {/* Label nama mitra di sumbu X */}
                          <text
                            x={barX + barWidth / 2}
                            y={barPadding.top + barPlotH + 16}
                            textAnchor="middle"
                            className={`text-[10px] font-medium transition-colors ${
                              isHovered ? 'fill-slate-900 font-semibold' : 'fill-slate-600'
                            }`}
                          >
                            {shortName}
                          </text>

                          {/* Label persentase di bawah nama */}
                          <text
                            x={barX + barWidth / 2}
                            y={barPadding.top + barPlotH + 28}
                            textAnchor="middle"
                            className="text-[9px] fill-slate-400 tabular-nums"
                          >
                            {entry.percentage_of_total}%
                          </text>
                        </g>
                      )
                    })}
                  </svg>
                </div>

                {/* Companion Ranked List - Touch-Friendly Buttons */}
                <div className="mt-3 border-t border-line pt-3">
                  <div className="flex items-center justify-between text-[11px] font-medium text-muted mb-2 px-1">
                    <span>Daftar Peringkat Aktivitas</span>
                    <span>Total 1 Minggu</span>
                  </div>
                  <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                    {partnerWeeklyStats.map((p, idx) => {
                      const isHovered = hoveredPartnerId === p.partner_id
                      const barPercent = maxWeeklyLogs > 0 ? (p.total_logs / maxWeeklyLogs) * 100 : 0
                      return (
                        <button
                          key={p.partner_id}
                          type="button"
                          onClick={() =>
                            setHoveredPartnerId((prev) =>
                              prev === p.partner_id ? null : p.partner_id,
                            )
                          }
                          onMouseEnter={() => setHoveredPartnerId(p.partner_id)}
                          onMouseLeave={() => setHoveredPartnerId(null)}
                          className={`w-full text-left rounded-lg p-2.5 min-h-[44px] transition-all active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-ink-900 ${
                            isHovered
                              ? 'bg-ink-100 ring-1 ring-ink-300'
                              : idx === 0
                              ? 'bg-rose-50/60'
                              : 'bg-ink-50/40 hover:bg-ink-50'
                          }`}
                        >
                          <div className="flex items-center justify-between text-xs">
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className={`inline-flex size-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold tabular-nums ${
                                  idx === 0
                                    ? 'bg-ume text-white'
                                    : idx === 1
                                    ? 'bg-slate-800 text-white'
                                    : idx === 2
                                    ? 'bg-teal-700 text-white'
                                    : 'bg-slate-200 text-slate-700'
                                }`}
                              >
                                {idx + 1}
                              </span>
                              <span className="font-semibold text-ink-900 truncate">
                                {p.partner_name}
                              </span>
                              {idx === 0 && (
                                <span className="shrink-0 rounded-xs bg-rose-100 px-1.5 py-0.2 text-[9px] font-bold text-rose-700 uppercase tracking-wider">
                                  Terbanyak
                                </span>
                              )}
                            </div>
                            <div className="text-right shrink-0 ml-2">
                              <span className="font-semibold tabular-nums text-ink-900">
                                {p.total_logs} log
                              </span>
                              <span className="ml-1 text-[11px] text-muted tabular-nums">
                                ({p.percentage_of_total}%)
                              </span>
                            </div>
                          </div>

                          {/* Progress bar visualizer */}
                          <div className="mt-1.5 flex items-center gap-2">
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                              <div
                                className={`h-full rounded-full ${
                                  idx === 0 ? 'bg-ume' : 'bg-slate-500'
                                }`}
                                style={{ width: `${barPercent}%` }}
                              />
                            </div>
                            <span className="shrink-0 text-[10px] text-muted tabular-nums">
                              Aktif {p.active_days}/{days.length} hari
                            </span>
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* 2. LINE CHART: Tren Waktu Perubahan Stok 7 Hari */}
            {(viewMode === 'both' || viewMode === 'line') && (
              <div className="min-w-0 p-1">
                <div className="flex items-center justify-between pb-3 border-b border-line">
                  <div>
                    <h3 className="text-sm font-semibold text-ink-900">
                      Tren Perubahan Stok 7 Hari
                    </h3>
                  </div>
                </div>

                {/* SVG Line Chart */}
                <div className="relative mt-3 w-full overflow-hidden">
                  <svg
                    viewBox={`0 0 ${lineW} ${lineH}`}
                    preserveAspectRatio="xMidYMid meet"
                    className="w-full h-auto max-w-full overflow-visible"
                    aria-label="Grafik garis tren perubahan stok mingguan"
                  >
                    <defs>
                      <linearGradient id="totalLogsAreaGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#0f172a" stopOpacity="0.08" />
                        <stop offset="100%" stopColor="#0f172a" stopOpacity="0.0" />
                      </linearGradient>
                    </defs>

                    {/* Grid horizontal */}
                    {[0, 0.25, 0.5, 0.75, 1].map((pct, idx) => {
                      const y = linePadding.top + linePlotH * (1 - pct)
                      const val = Math.round(lineYMax * pct)
                      return (
                        <g key={idx}>
                          <line
                            x1={linePadding.left}
                            y1={y}
                            x2={linePadding.left + linePlotW}
                            y2={y}
                            stroke="#e2e8f0"
                            strokeDasharray={pct === 0 ? 'none' : '3 3'}
                            strokeWidth="1"
                          />
                          <text
                            x={linePadding.left - 6}
                            y={y + 3.5}
                            textAnchor="end"
                            className="text-[10px] fill-slate-400 font-sans tabular-nums"
                          >
                            {val}
                          </text>
                        </g>
                      )
                    })}

                    {/* Area fill di bawah garis total */}
                    {totalAreaPath && (
                      <path d={totalAreaPath} fill="url(#totalLogsAreaGrad)" />
                    )}

                    {/* Polyline Top 2 Partner (Teal) */}
                    {top2LinePath && (
                      <path
                        d={top2LinePath}
                        fill="none"
                        stroke="#0d9488"
                        strokeWidth="1.75"
                        strokeDasharray="4 3"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}

                    {/* Polyline Top 1 Partner (Rose Ume) */}
                    {top1LinePath && (
                      <path
                        d={top1LinePath}
                        fill="none"
                        stroke="#b83a6a"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}

                    {/* Polyline Total Seluruh Jaringan (Slate Ink Utama) */}
                    {totalLinePath && (
                      <path
                        d={totalLinePath}
                        fill="none"
                        stroke="#0f172a"
                        strokeWidth="2.75"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}

                    {/* Vertical guideline saat hover/tap hari tertentu */}
                    {hoveredDayIndex !== null && totalPoints[hoveredDayIndex] && (
                      <line
                        x1={totalPoints[hoveredDayIndex].x}
                        y1={linePadding.top}
                        x2={totalPoints[hoveredDayIndex].x}
                        y2={linePadding.top + linePlotH}
                        stroke="#0f172a"
                        strokeWidth="1.5"
                        strokeDasharray="3 3"
                      />
                    )}

                    {/* Data Points lingkaran untuk Total Network */}
                    {totalPoints.map((pt, idx) => {
                      const isHovered = hoveredDayIndex === idx
                      const dayLabel = new Date(`${pt.day}T12:00:00`).toLocaleDateString('id-ID', {
                        weekday: 'short',
                        day: 'numeric',
                      })

                      return (
                        <g
                          key={pt.day}
                          role="button"
                          tabIndex={0}
                          aria-label={`${dayLabel}: ${pt.log_count} log dari ${pt.active_partners} mitra`}
                          className="cursor-pointer outline-hidden focus:outline-hidden"
                          onClick={() =>
                            setHoveredDayIndex((prev) => (prev === idx ? null : idx))
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault()
                              setHoveredDayIndex((prev) => (prev === idx ? null : idx))
                            }
                          }}
                          onMouseEnter={() => setHoveredDayIndex(idx)}
                          onMouseLeave={() => setHoveredDayIndex(null)}
                        >
                          {/* Hit area transparan luas untuk mobile touch (min 44px lebar) */}
                          <rect
                            x={pt.x - 22}
                            y={linePadding.top}
                            width={44}
                            height={linePlotH + linePadding.bottom}
                            fill="transparent"
                          />

                          {/* Node lingkaran */}
                          <circle
                            cx={pt.x}
                            cy={pt.y}
                            r={isHovered ? 6 : 4}
                            fill="#ffffff"
                            stroke="#0f172a"
                            strokeWidth={isHovered ? 3 : 2}
                            className="transition-all"
                          />

                          {/* Titik kecil Top 1 partner */}
                          {top1Points[idx] && (
                            <circle
                              cx={top1Points[idx].x}
                              cy={top1Points[idx].y}
                              r={3}
                              fill="#b83a6a"
                            />
                          )}

                          {/* Label Hari di Sumbu X */}
                          <text
                            x={pt.x}
                            y={linePadding.top + linePlotH + 18}
                            textAnchor="middle"
                            className={`text-[10px] font-medium transition-colors ${
                              isHovered ? 'fill-slate-900 font-bold' : 'fill-slate-600'
                            }`}
                          >
                            {dayLabel}
                          </text>

                          {/* Angka nilai saat hover atau tap */}
                          {isHovered && (
                            <text
                              x={pt.x}
                              y={Math.max(pt.y - 10, linePadding.top - 2)}
                              textAnchor="middle"
                              className="text-[11px] font-bold fill-slate-900 tabular-nums"
                            >
                              {pt.log_count}
                            </text>
                          )}
                        </g>
                      )
                    })}
                  </svg>
                </div>

                {/* Legend & Detail Box Line Chart */}
                <div className="mt-3 border-t border-line pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-3">
                      <div className="flex items-center gap-1.5">
                        <span className="size-2.5 rounded-full bg-[#0f172a]" />
                        <span className="font-medium text-slate-700">Total Semua Mitra</span>
                      </div>
                      {top1 && (
                        <div className="flex items-center gap-1.5">
                          <span className="size-2.5 rounded-full bg-[#b83a6a]" />
                          <span className="font-medium text-slate-700 truncate max-w-[130px]">
                            {top1.partner_name} (#1)
                          </span>
                        </div>
                      )}
                      {top2 && (
                        <div className="flex items-center gap-1.5">
                          <span className="size-2.5 rounded-full bg-[#0d9488]" />
                          <span className="font-medium text-slate-700 truncate max-w-[130px]">
                            {top2.partner_name} (#2)
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Summary interaktif saat titik hari dihover/tap */}
                    {hoveredDayIndex !== null && days[hoveredDayIndex] ? (
                      <div className="rounded-md bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-900 tabular-nums">
                        {new Date(`${days[hoveredDayIndex].day}T12:00:00`).toLocaleDateString('id-ID', {
                          weekday: 'long',
                          day: 'numeric',
                          month: 'short',
                        })}
                        : <span className="font-bold">{days[hoveredDayIndex].log_count} log</span> dari {days[hoveredDayIndex].active_partners} mitra
                      </div>
                    ) : (
                      <span className="text-[11px] text-muted">
                        Sentuh atau arahkan kursor ke titik grafik untuk detail
                      </span>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  )
}

function toLocalDateStr(dateInput: string | Date): string {
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput
  const year = d.getFullYear()
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function getWeekDays(weekOffset: number): Date[] {
  const now = new Date()
  const dayOfWeek = (now.getDay() + 6) % 7 // Monday is 0, Sunday is 6
  const monday = new Date(now)
  monday.setDate(now.getDate() - dayOfWeek + weekOffset * 7)
  monday.setHours(0, 0, 0, 0)

  const days: Date[] = []
  for (let i = 0; i < 7; i++) {
    const day = new Date(monday)
    day.setDate(monday.getDate() + i)
    days.push(day)
  }
  return days
}

function formatWeekRange(weekDays: Date[], weekOffset: number): string {
  if (weekDays.length < 7) return 'Rentang Minggu'
  const first = weekDays[0]
  const last = weekDays[6]
  const firstDay = first.getDate()
  const lastDay = last.getDate()
  const firstMonth = first.toLocaleDateString('id-ID', { month: 'short' })
  const lastMonth = last.toLocaleDateString('id-ID', { month: 'short' })
  const year = last.getFullYear()

  const rangeStr =
    firstMonth === lastMonth
      ? `${firstDay} – ${lastDay} ${lastMonth} ${year}`
      : `${firstDay} ${firstMonth} – ${lastDay} ${lastMonth} ${year}`

  if (weekOffset === 0) return `Minggu Ini (${rangeStr})`
  if (weekOffset === -1) return `Minggu Kemarin (${rangeStr})`
  return `${Math.abs(weekOffset)} Minggu Lalu (${rangeStr})`
}

function formatDayDate(dateInput: Date | string): string {
  const date = typeof dateInput === 'string' ? new Date(dateInput + 'T12:00:00') : dateInput
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date)
}


function groupLogsByBatch(logs: StockLog[]): StockLogBatch[] {
  const map = new Map<string, StockLog[]>()

  for (const log of logs) {
    const d = new Date(log.created_at)
    const dateStr = toLocalDateStr(d)
    const hour = String(d.getHours()).padStart(2, '0')
    const minute = String(d.getMinutes()).padStart(2, '0')
    const key = `${dateStr}_${hour}:${minute}_${log.source}`
    const existing = map.get(key)
    if (existing) {
      existing.push(log)
    } else {
      map.set(key, [log])
    }
  }

  const batches: StockLogBatch[] = []
  for (const [key, batchLogs] of map.entries()) {
    const firstLog = batchLogs[0]
    const d = new Date(firstLog.created_at)
    const hour = String(d.getHours()).padStart(2, '0')
    const minute = String(d.getMinutes()).padStart(2, '0')
    const timeFormatted = `${hour}.${minute} WIB`
    const dateStr = toLocalDateStr(d)
    const sourceLabel =
      firstLog.source === 'manual_update'
        ? 'Laporan Mitra'
        : firstLog.source === 'order_received'
          ? 'Restock Masuk'
          : 'Penyesuaian'

    const totalConsumed = batchLogs.reduce(
      (sum, item) => (item.delta > 0 ? sum + item.delta : sum),
      0,
    )
    const totalRestocked = batchLogs.reduce(
      (sum, item) => (item.delta < 0 ? sum + Math.abs(item.delta) : sum),
      0,
    )

    batches.push({
      key,
      timeFormatted,
      timeRaw: `${hour}:${minute}`,
      dateStr,
      source: firstLog.source,
      sourceLabel,
      totalItems: batchLogs.length,
      totalConsumed,
      totalRestocked,
      logs: batchLogs,
    })
  }

  batches.sort(
    (a, b) =>
      new Date(b.logs[0].created_at).getTime() -
      new Date(a.logs[0].created_at).getTime(),
  )

  return batches
}

function PartnerStockLogDialog({
  partner,
  open,
  onOpenChange,
  query,
}: {
  partner: StockLogPartner | null
  open: boolean
  onOpenChange: (open: boolean) => void
  query: UseQueryResult<StockLog[]>
}) {
  const dbHealthQuery = useQuery({
    queryKey: ['health-db'],
    queryFn: async () => {
      try {
        const response = await checkDatabaseHealth()
        return response.status === 'ok'
      } catch {
        return false
      }
    },
    enabled: open,
  })

  const isDbConnected = Boolean(dbHealthQuery.data)

  const [weekOffset, setWeekOffset] = useState(0)
  const [selectedDateStr, setSelectedDateStr] = useState<string | null>(null)
  const [selectedBatch, setSelectedBatch] = useState<StockLogBatch | null>(null)
  const [viewMode, setViewMode] = useState<'calendar' | 'list'>('calendar')

  // Reset to current week and reset selections when opening for a new partner
  useEffect(() => {
    if (open) {
      setWeekOffset(0)
      setSelectedDateStr(null)
      setSelectedBatch(null)
    }
  }, [open, partner?.partner_id])

  const allLogs = useMemo(() => query.data ?? [], [query.data])

  const weekDays = useMemo(() => getWeekDays(weekOffset), [weekOffset])

  const logsByDate = useMemo(() => {
    const map = new Map<string, StockLog[]>()
    for (const log of allLogs) {
      const key = toLocalDateStr(log.created_at)
      const list = map.get(key)
      if (list) list.push(log)
      else map.set(key, [log])
    }
    return map
  }, [allLogs])

  const todayStr = useMemo(() => toLocalDateStr(new Date()), [])

  // Auto-determine active date if not chosen or not in the visible week
  const activeDateStr = useMemo(() => {
    const currentWeekDates = weekDays.map((d) => toLocalDateStr(d))
    if (selectedDateStr && currentWeekDates.includes(selectedDateStr)) {
      return selectedDateStr
    }
    // If today is in current week, prefer today
    if (currentWeekDates.includes(todayStr)) {
      return todayStr
    }
    // Prefer the latest day with logs in this week
    for (let i = currentWeekDates.length - 1; i >= 0; i--) {
      const dStr = currentWeekDates[i]
      if ((logsByDate.get(dStr)?.length ?? 0) > 0) {
        return dStr
      }
    }
    // Default to Monday
    return currentWeekDates[0]
  }, [selectedDateStr, weekDays, todayStr, logsByDate])

  const activeDateLogs = useMemo(() => {
    return logsByDate.get(activeDateStr) ?? []
  }, [logsByDate, activeDateStr])

  const dayBatches = useMemo(() => {
    return groupLogsByBatch(activeDateLogs)
  }, [activeDateLogs])

  const activeDateObj = useMemo(() => {
    return new Date(activeDateStr + 'T12:00:00')
  }, [activeDateStr])


  if (!partner) return null

  const totalDayConsumed = activeDateLogs.reduce(
    (sum, l) => (l.delta > 0 ? sum + l.delta : sum),
    0,
  )
  const totalDayRestocked = activeDateLogs.reduce(
    (sum, l) => (l.delta < 0 ? sum + Math.abs(l.delta) : sum),
    0,
  )

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-ink-900/50 backdrop-blur-xs animate-in fade-in duration-200" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 flex max-h-[94vh] sm:max-h-[90vh] w-[calc(100%-1rem)] sm:w-[calc(100%-2rem)] max-w-4xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-xs shadow-2xl focus:outline-none animate-in fade-in zoom-in-95 duration-200">
          <div className="flex shrink-0 items-start justify-between gap-3 border-b border-line bg-surface px-4 py-3 sm:px-6 sm:py-4">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <Dialog.Title className="truncate font-display text-base font-bold text-ink-900 sm:text-xl">
                  {partner.partner_name}
                </Dialog.Title>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                    dbHealthQuery.isLoading
                      ? 'bg-ink-100 text-muted'
                      : isDbConnected
                        ? 'bg-ok-bg text-ok-fg'
                        : 'bg-crit-bg text-crit-fg'
                  }`}
                  title={
                    isDbConnected
                      ? 'Koneksi database Neon aktif (/health/db)'
                      : 'Koneksi database Neon terputus (/health/db)'
                  }
                >
                  <span
                    className={`size-1.5 rounded-full ${
                      dbHealthQuery.isLoading
                        ? 'animate-pulse bg-ink-400'
                        : isDbConnected
                          ? 'animate-pulse bg-ok'
                          : 'bg-crit'
                    }`}
                    aria-hidden="true"
                  />
                  <span>
                    {dbHealthQuery.isLoading
                      ? 'Memeriksa DB...'
                      : isDbConnected
                        ? 'Live Sync'
                        : 'DB Terputus'}
                  </span>
                </span>
              </div>
              <Dialog.Description className="mt-0.5 text-xs text-muted sm:text-sm">
                Riwayat perubahan stok cabang · <strong className="font-semibold tabular-nums text-ink-900">{partner.log_count}</strong> log tercatat
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Tutup log perubahan"
                className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg border border-line text-muted transition-colors hover:bg-ink-50 hover:text-ink-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-700 cursor-pointer"
              >
                <X className="size-5" aria-hidden="true" />
              </button>
            </Dialog.Close>
          </div>

          <div className="flex-1 overflow-y-auto space-y-3.5 p-3 sm:p-5">
            {!isDbConnected && !dbHealthQuery.isLoading ? (
              <div className="flex items-center gap-2 rounded-md border border-crit-fg/20 bg-crit-bg p-3 text-xs text-crit-fg animate-in fade-in duration-200">
                <AlertOctagon className="size-4 shrink-0" aria-hidden="true" />
                <span>
                  Koneksi database terputus (/health/db). Log perubahan stok mungkin tidak sinkron secara real-time.
                </span>
              </div>
            ) : null}

            <div className="flex flex-col gap-2.5 rounded-lg border border-line bg-ink-50/70 p-2.5 sm:flex-row sm:items-center sm:justify-between sm:p-3 text-xs text-muted">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                <span>
                  Terakhir:{' '}
                  <strong className="font-semibold text-ink-900">
                    {formatDetailedDateTime(partner.latest_update)}
                  </strong>
                </span>
                <span className="hidden sm:inline text-line">•</span>
                <span>
                  Total:{' '}
                  <strong className="font-semibold tabular-nums text-ink-900">
                    {partner.log_count} log
                  </strong>
                </span>
              </div>

              {/* View Mode Toggle */}
              <div className="grid grid-cols-2 w-full sm:flex sm:w-auto items-center rounded-md border border-line bg-surface p-0.5 font-semibold shadow-2xs">
                <button
                  type="button"
                  onClick={() => setViewMode('calendar')}
                  className={`inline-flex items-center justify-center gap-1.5 rounded px-3 py-1.5 text-xs transition-colors cursor-pointer ${
                    viewMode === 'calendar'
                      ? 'bg-ink-900 text-white shadow-2xs'
                      : 'text-muted hover:text-ink-900'
                  }`}
                >
                  <Calendar className="size-3.5" aria-hidden="true" />
                  <span>Kalender</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('list')}
                  className={`inline-flex items-center justify-center gap-1.5 rounded px-3 py-1.5 text-xs transition-colors cursor-pointer ${
                    viewMode === 'list'
                      ? 'bg-ink-900 text-white shadow-2xs'
                      : 'text-muted hover:text-ink-900'
                  }`}
                >
                  <Clock className="size-3.5" aria-hidden="true" />
                  <span>Semua Log</span>
                </button>
              </div>
            </div>

            {query.isLoading ? (
              <div className="flex items-center justify-center py-12">
                <LoadingState label="Memuat riwayat log perubahan..." />
              </div>
            ) : query.isError ? (
              <ErrorState
                message={getErrorMessage(query.error)}
                onRetry={() => void query.refetch()}
              />
            ) : !allLogs.length ? (
              <EmptyState
                title="Belum ada riwayat perubahan"
                description="Cabang ini belum mencatat perubahan stok fisik."
              />
            ) : viewMode === 'list' ? (
              /* Flat list of all logs */
              <div className="overflow-hidden rounded-lg border border-line bg-surface shadow-xs">
                <div className="divide-y divide-line">
                  {allLogs.map((log) => {
                    const isConsumption = log.delta > 0
                    const isRestock = log.delta < 0
                    const sourceLabel =
                      log.source === 'manual_update'
                        ? 'Laporan Mitra'
                        : log.source === 'order_received'
                          ? 'Restock Masuk'
                          : 'Penyesuaian'

                    return (
                      <article
                        key={log.id}
                        className="flex flex-col gap-2 p-3 transition-colors hover:bg-ink-50/50 sm:flex-row sm:items-center sm:justify-between sm:p-3.5"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-ink-900 truncate">
                            {log.product_name}
                          </p>
                          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                            <span className="font-medium text-ink-700">
                              {formatDetailedDateTime(log.created_at)}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center rounded bg-ink-100 px-1.5 py-0.5 text-[11px] font-medium text-ink-700">
                              {sourceLabel}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center justify-between sm:justify-end gap-3 pt-1 sm:pt-0 border-t border-line/40 sm:border-t-0">
                          <div className="flex items-center gap-1.5 rounded-md border border-line bg-surface px-2 py-0.5 sm:px-2.5 sm:py-1 text-xs sm:text-sm tabular-nums">
                            <span className="text-muted">{log.qty_before}</span>
                            <span className="text-xs text-muted" aria-hidden="true">
                              →
                            </span>
                            <span className="font-semibold text-ink-900">
                              {log.qty_after}
                            </span>
                          </div>
                          <span
                            className={`min-w-14 sm:min-w-16 rounded px-2 py-0.5 sm:py-1 text-center text-xs font-bold tabular-nums ${
                              isConsumption
                                ? 'bg-crit-bg text-crit-fg'
                                : isRestock
                                  ? 'bg-ok-bg text-ok-fg'
                                  : 'bg-ink-100 text-muted'
                            }`}
                          >
                            {isConsumption
                              ? `−${log.delta}`
                              : isRestock
                                ? `+${Math.abs(log.delta)}`
                                : '0'}
                          </span>
                        </div>
                      </article>
                    )
                  })}
                </div>
              </div>
            ) : (
              /* ALUR UTAMA: Navigasi Minggu + 7 Hari (Senin - Minggu) + Jam Perubahan */
              <div className="space-y-3.5">
                {/* 1. Bar Navigasi Minggu (< dan >) */}
                <div className="relative flex flex-col gap-2 rounded-lg border border-line bg-surface shadow-xs p-2.5 sm:flex-row sm:items-center sm:justify-between sm:p-3 shadow-2xs">
                  <div className="flex items-center justify-between sm:justify-center gap-2 w-full sm:w-auto sm:mx-auto">
                    <button
                      type="button"
                      onClick={() => {
                        setWeekOffset((w) => w - 1)
                        setSelectedBatch(null)
                      }}
                      className="inline-flex size-9 items-center justify-center rounded-md border border-line bg-surface text-ink-900 shadow-xs hover:border-ink-400 hover:bg-ink-50 focus-visible:outline-2 focus-visible:outline-ink-700 cursor-pointer"
                      title="Lihat minggu kemarin (<)"
                      aria-label="Minggu kemarin"
                    >
                      <ChevronLeft className="size-4" aria-hidden="true" />
                    </button>

                    <div className="flex items-center gap-1.5 px-1 text-center">
                      <Calendar className="size-4 text-ink-700 shrink-0" aria-hidden="true" />
                      <span className="font-display text-xs sm:text-sm font-bold text-ink-900">
                        {formatWeekRange(weekDays, weekOffset)}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setWeekOffset((w) => Math.min(0, w + 1))
                        setSelectedBatch(null)
                      }}
                      disabled={weekOffset >= 0}
                      className="inline-flex size-9 items-center justify-center rounded-md border border-line bg-surface text-ink-900 shadow-xs hover:border-ink-400 hover:bg-ink-50 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-ink-700 cursor-pointer"
                      title="Lihat minggu berikutnya (>)"
                      aria-label="Minggu berikutnya"
                    >
                      <ChevronRight className="size-4" aria-hidden="true" />
                    </button>
                  </div>

                  {weekOffset !== 0 ? (
                    <button
                      type="button"
                      onClick={() => {
                        setWeekOffset(0)
                        setSelectedBatch(null)
                      }}
                      className="w-full sm:w-auto inline-flex items-center justify-center rounded-md border border-line bg-ink-50 px-3 py-1.5 text-xs font-semibold text-ink-700 hover:bg-ink-100 hover:text-ink-900 sm:absolute sm:right-3 cursor-pointer"
                    >
                      Kembali ke Minggu Ini
                    </button>
                  ) : null}
                </div>

                {/* 2. Grid 7 Hari (Senin sampai Minggu) */}
                <div className="grid grid-cols-7 gap-1 sm:gap-2">
                  {weekDays.map((d, index) => {
                    const dStr = toLocalDateStr(d)
                    const isSelected = dStr === activeDateStr
                    const isToday = dStr === todayStr
                    const count = logsByDate.get(dStr)?.length ?? 0
                    const dayNameShort = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'][index]
                    const dayNameFull = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'][index]
                    const dayNumber = d.getDate()

                    return (
                      <button
                        key={dStr}
                        type="button"
                        onClick={() => {
                          setSelectedDateStr(dStr)
                          setSelectedBatch(null)
                        }}
                        className={`group relative flex flex-col items-center justify-between rounded-lg border p-1 sm:p-2 sm:p-2.5 text-center transition-all focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ink-700 cursor-pointer min-h-[62px] sm:min-h-[74px] ${
                          isSelected
                            ? 'border-ink-900 bg-ink-900 text-white shadow-sm ring-2 ring-ink-900/20'
                            : count > 0
                              ? 'border-line bg-surface text-ink-900 hover:border-ink-400 hover:bg-ink-50/80 active:bg-ink-100'
                              : 'border-line/70 bg-ink-50/40 text-muted hover:border-line hover:bg-ink-50'
                        }`}
                      >
                        <span
                          className={`text-[10px] font-semibold sm:text-xs ${
                            isSelected ? 'text-white/90' : 'text-muted'
                          }`}
                        >
                          <span className="sm:hidden">{dayNameShort}</span>
                          <span className="hidden sm:inline">{dayNameFull}</span>
                        </span>

                        <span
                          className={`my-0.5 font-display text-sm font-bold tabular-nums sm:text-lg ${
                            isSelected ? 'text-white' : 'text-ink-900'
                          }`}
                        >
                          {dayNumber}
                        </span>

                        <div className="flex items-center justify-center w-full">
                          {count > 0 ? (
                            <span
                              className={`inline-flex items-center justify-center gap-0.5 sm:gap-1 rounded-full px-1 py-0.2 sm:px-1.5 sm:py-0.5 text-[9px] sm:text-[10px] font-bold tabular-nums leading-none ${
                                isSelected
                                  ? 'bg-surface/20 text-white'
                                  : 'bg-ok-bg text-ok-fg'
                              }`}
                            >
                              <span
                                className={`size-1 sm:size-1.5 rounded-full shrink-0 ${
                                  isSelected ? 'bg-surface' : 'bg-ok'
                                }`}
                              />
                              <span>{count}</span>
                              <span className="hidden sm:inline"> log</span>
                            </span>
                          ) : (
                            <span
                              className={`text-[9px] sm:text-[10px] leading-none ${
                                isSelected ? 'text-white/60' : 'text-muted/60'
                              }`}
                            >
                              —
                            </span>
                          )}
                        </div>

                        {isToday ? (
                          <span
                            className={`absolute -top-1.5 left-1/2 -translate-x-1/2 rounded-full px-1 text-[7px] sm:text-[8px] font-bold uppercase tracking-wider whitespace-nowrap shadow-2xs ${
                              isSelected
                                ? 'bg-surface text-ink-900'
                                : 'bg-ink-900 text-white'
                            }`}
                          >
                            <span className="hidden sm:inline">Hari Ini</span>
                            <span className="sm:hidden">Kini</span>
                          </span>
                        ) : null}
                      </button>
                    )
                  })}
                </div>

                {/* 3. Panel Detail Hari Terpilih & Jam-Jam Perubahan */}
                <div className="rounded-lg border border-line bg-surface shadow-xs p-3.5 sm:p-5">
                  <div className="flex flex-col gap-2 border-b border-line pb-3 sm:flex-row sm:items-center sm:justify-between sm:pb-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <Calendar className="size-4 text-ink-700 shrink-0" aria-hidden="true" />
                        <h4 className="font-display text-sm sm:text-base font-bold text-ink-900">
                          {formatDayDate(activeDateObj)}
                        </h4>
                      </div>
                      <p className="mt-0.5 text-xs text-muted">
                        {dayBatches.length > 0
                          ? `${dayBatches.length} sesi · ${activeDateLogs.length} produk tercatat`
                          : 'Tidak ada laporan stok tercatat pada tanggal ini'}
                      </p>
                    </div>

                    {activeDateLogs.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        {totalDayConsumed > 0 ? (
                          <span className="inline-flex items-center gap-1 rounded-md bg-crit-bg px-2 py-0.5 font-bold text-crit-fg tabular-nums">
                            <span className="text-[10px] uppercase font-semibold text-crit-fg/70">Keluar:</span>
                            <span>−{totalDayConsumed} pcs</span>
                          </span>
                        ) : null}
                        {totalDayRestocked > 0 ? (
                          <span className="inline-flex items-center gap-1 rounded-md bg-ok-bg px-2 py-0.5 font-bold text-ok-fg tabular-nums">
                            <span className="text-[10px] uppercase font-semibold text-ok-fg/70">Masuk:</span>
                            <span>+{totalDayRestocked} pcs</span>
                          </span>
                        ) : null}
                      </div>
                    ) : null}
                  </div>

                  <div className="pt-3.5 sm:pt-4">
                    {dayBatches.length === 0 ? (
                      <EmptyState
                        title="Tidak ada aktivitas stok hari ini"
                        description={`Cabang ${partner.partner_name} tidak mencatat perubahan stok fisik pada ${formatDayDate(activeDateObj)}.`}
                      />
                    ) : (
                      <div className="space-y-2.5 sm:space-y-3">
                        <div className="flex items-center justify-between text-xs text-muted">
                          <span className="font-semibold text-ink-900">
                            Sesi Waktu
                          </span>
                          <span className="tabular-nums">
                            {dayBatches.length} sesi tercatat
                          </span>
                        </div>

                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                          {dayBatches.map((batch) => (
                            <button
                              key={batch.key}
                              type="button"
                              onClick={() => setSelectedBatch(batch)}
                              className="group flex flex-col justify-between rounded-lg border border-line bg-surface shadow-xs p-3 sm:p-3.5 text-left shadow-2xs transition-all hover:border-ink-500 hover:bg-ink-50/40 hover:shadow-xs active:scale-[0.99] active:bg-ink-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-700 cursor-pointer"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-ink-100 text-ink-700 transition-colors group-hover:bg-ink-700 group-hover:text-white">
                                    <Clock className="size-3.5" aria-hidden="true" />
                                  </span>
                                  <div>
                                    <span className="font-display text-sm font-bold text-ink-900">
                                      {batch.timeFormatted}
                                    </span>
                                    <p className="text-[11px] text-muted">
                                      {batch.totalItems} item
                                    </p>
                                  </div>
                                </div>

                                <span
                                  className={`inline-flex shrink-0 items-center rounded px-2 py-0.5 text-[11px] font-semibold ${
                                    batch.source === 'order_received'
                                      ? 'bg-ok-bg text-ok-fg'
                                      : 'bg-ink-100 text-ink-700'
                                  }`}
                                >
                                  {batch.sourceLabel}
                                </span>
                              </div>

                              <div className="mt-2.5 flex items-center justify-between border-t border-line/60 pt-2 text-xs">
                                <div className="flex items-center gap-1.5 font-bold tabular-nums">
                                  {batch.totalConsumed > 0 ? (
                                    <span className="rounded bg-crit-bg px-1.5 py-0.5 text-crit-fg">
                                      −{batch.totalConsumed} pcs
                                    </span>
                                  ) : null}
                                  {batch.totalRestocked > 0 ? (
                                    <span className="rounded bg-ok-bg px-1.5 py-0.5 text-ok-fg">
                                      +{batch.totalRestocked} pcs
                                    </span>
                                  ) : null}
                                </div>

                                <span className="inline-flex items-center gap-1 font-semibold text-ink-700 transition-transform group-hover:translate-x-0.5">
                                  <span>Lihat detail</span>
                                  <span aria-hidden="true">→</span>
                                </span>
                              </div>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="flex shrink-0 items-center justify-end border-t border-line bg-paper/90 px-4 py-3 sm:px-6">
            <Dialog.Close asChild>
              <button
                type="button"
                className="min-h-11 rounded-md border border-line bg-surface px-5 text-sm font-semibold text-ink-900 hover:bg-ink-50 active:bg-ink-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-700 cursor-pointer shadow-2xs"
              >
                Tutup
              </button>
            </Dialog.Close>
          </div>
        </Dialog.Content>

        <BatchDetailModal
          batch={selectedBatch}
          partnerName={partner.partner_name}
          dateLabel={formatDayDate(activeDateObj)}
          open={Boolean(selectedBatch)}
          onOpenChange={(isOpen) => {
            if (!isOpen) setSelectedBatch(null)
          }}
        />
      </Dialog.Portal>
    </Dialog.Root>
  )
}


function AiOverviewCard({
  title,
  eyebrow,
  value,
  metric,
  detail,
  Icon,
  onClick,
  visual,
}: {
  title: string
  eyebrow: string
  value: string
  metric: string
  detail: string
  Icon: LucideIcon
  onClick: () => void
  visual?: ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`${title}: ${value}. ${metric}. Lihat rincian`}
      className="group flex min-w-0 cursor-pointer flex-col rounded-[var(--r-card)] border border-[var(--border)] bg-[var(--surface)] p-4 text-left shadow-[var(--shadow-card)] transition-colors duration-150 hover:bg-[var(--surface-muted)]/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)] sm:p-5"
    >
      <div className="flex w-full items-start justify-between gap-3">
        <div className="min-w-0">
          <span className="block text-[13px] leading-[18px] font-medium text-[var(--ink-muted)]">
            {eyebrow}
          </span>
          <h2 className="mt-0.5 text-[15px] leading-[22px] font-semibold text-[var(--ink)]">
            {title}
          </h2>
        </div>
        <span
          className="grid size-8 shrink-0 place-items-center rounded-[var(--r-control)] bg-[var(--surface-muted)] text-[var(--ink)]"
          aria-hidden="true"
        >
          <Icon className="size-4" />
        </span>
      </div>
      <div className="mt-4 min-w-0 flex-1">
        <p className="break-words text-2xl font-bold leading-8 tracking-tight text-[var(--ink)] sm:text-[28px] sm:leading-9">
          {value}
        </p>
        <p className="mt-1.5 text-[13px] leading-[18px] font-semibold tabular-nums text-[var(--ink-muted)]">
          {metric}
        </p>
        {visual ? <div className="mt-3.5">{visual}</div> : null}
      </div>
      <div className="mt-4 flex w-full items-center justify-between gap-3 border-t border-[var(--border)] pt-3 text-xs">
        <span className="min-w-0 truncate text-[var(--ink-muted)]">{detail}</span>
        <span className="inline-flex shrink-0 items-center gap-1 font-semibold text-[var(--brand)] group-hover:underline">
          <span>Rincian</span>
          <ArrowRight
            className="size-3.5 transition-transform duration-150 group-hover:translate-x-0.5 motion-reduce:transform-none"
            aria-hidden="true"
          />
        </span>
      </div>
    </button>
  )
}

function AIInsightsPanel({
  data,
  loading,
  error,
  onRetry,
  requestedRunId,
  selectedRunId,
  onSelectRunId,
}: {
  data?: AIInsights
  loading: boolean
  error: Error | null
  onRetry: () => void
  requestedRunId: string | null
  selectedRunId: string | null
  onSelectRunId: (runId: string | null) => void
}) {
  const queryClient = useQueryClient()
  const [startingAi, setStartingAi] = useState(false)
  const activeRun = useRef<string | null>(null)
  const processingRunId = useRef<string | null>(null)
  const [previewOpen, setPreviewOpen] = useState(false)
  const analysisRuns = useQuery<{ runs: AnalysisRun[]; active_run_id: string | null }>({
    queryKey: ['analysis-runs'],
    queryFn: getAnalysisRuns,
    staleTime: CACHE_POLICIES.ANALYTICS.staleTime,
    gcTime: CACHE_POLICIES.ANALYTICS.gcTime,
    refetchInterval: (query) => {
      const runs = (query.state.data?.runs ?? []).filter((run) => !(run.status === 'failed' && !run.manifest))
      const trackedRun = requestedRunId
        ? runs.find((run) => run.id === requestedRunId)
        : runs[0]
      return trackedRun && ['processing', 'creating'].includes(trackedRun.status) ? 5000 : false
    },
  })
  const visibleAnalysisRuns = (analysisRuns.data?.runs ?? []).filter(
    (run) => !(run.status === 'failed' && !run.manifest),
  )
  const publishedAnalysisRuns = useMemo(
    () =>
      visibleAnalysisRuns
        .filter((run) => run.status === 'published')
        .sort((a, b) => {
          const aTime = Date.parse(a.published_at ?? a.created_at) || 0
          const bTime = Date.parse(b.published_at ?? b.created_at) || 0
          return bTime - aTime
        }),
    [visibleAnalysisRuns],
  )
  const activeRunIdFromList = analysisRuns.data?.active_run_id ?? null
  const viewedRunId = selectedRunId ?? activeRunIdFromList ?? publishedAnalysisRuns.at(0)?.id ?? null
  const viewedRun = publishedAnalysisRuns.find((run) => run.id === viewedRunId) ?? null
  const isViewingHistoricalRun = Boolean(
    selectedRunId && activeRunIdFromList && selectedRunId !== activeRunIdFromList,
  )
  const selectedAnalysisRun = requestedRunId
    ? visibleAnalysisRuns.find((run) => run.id === requestedRunId) ?? null
    : visibleAnalysisRuns[0] ?? null
  const artifacts = useQuery<AnalysisArtifacts>({
    queryKey: ['analysis-artifacts', selectedAnalysisRun?.id],
    queryFn: () => getAnalysisArtifacts(selectedAnalysisRun!.id),
    enabled: previewOpen && selectedAnalysisRun !== null,
  })
  useEffect(() => {
    const runId = processingRunId.current
    const completedRun = analysisRuns.data?.runs.find((run) => run.id === runId)
    if (!runId || !completedRun || !['published', 'failed'].includes(completedRun.status)) return
    processingRunId.current = null
    if (completedRun.status === 'published') {
      onSelectRunId(null)
      void queryClient.invalidateQueries({ queryKey: ['admin-ai-insights'] })
      void queryClient.invalidateQueries({ queryKey: ['admin-weekly-summary'] })
      void queryClient.invalidateQueries({ queryKey: ['admin-stock-log-partners'] })
      void queryClient.invalidateQueries({ queryKey: ['analysis-artifacts', runId] })
      onRetry()
      toast.success('Hasil terbaru sudah diterbitkan dan grafik diperbarui.')
    } else {
      toast.error(completedRun.error ?? 'Training gagal. Hasil aktif sebelumnya tetap digunakan.')
    }
  }, [analysisRuns.data, onRetry, onSelectRunId, queryClient])
  const runStatus = useQuery<AiRunStatus>({
    queryKey: ['admin-ai-run'],
    queryFn: getAiRunStatus,
    refetchInterval: (query) => query.state.data?.status === 'running' ? 1000 : false,
  })

  const weeklySummaryQuery = useQuery<WeeklySummary>({
    queryKey: ['admin-weekly-summary', selectedRunId ?? 'active'],
    queryFn: () => getWeeklySummary(selectedRunId ?? undefined),
  })

  const rawReferencesQuery = useQuery<{ files: RawReference[] }>({
    queryKey: ['admin-raw-references'],
    queryFn: getRawReferences,
    enabled: previewOpen,
  })
  const adminExternalReferences = useMemo(
    () => (rawReferencesQuery.data?.files ?? []).filter((file) => file.origin === 'admin'),
    [rawReferencesQuery.data?.files],
  )

  const [activeModal, setActiveModal] = useState<
    'products' | 'partners' | 'regions' | 'reporting' | null
  >(null)

  // 1. Data 4 Produk Paling Laku
  const officialProducts = useMemo(
    () => [
      'Seblak Jadul Instan',
      'Keripik Pisang Rasa Coklat',
      'Basreng Daun Jeruk',
      'Makaroni Daun Jeruk',
    ],
    [],
  )

  const productSalesList = useMemo<ProductSalesItem[]>(() => {
    const weeklyFacts = data?.weekly_facts
    const centralProducts = weeklyFacts?.central_warehouse.products ?? []
    const fastMoving = data?.fast_moving_products ?? []
    const totalFastMovingUnits = fastMoving.reduce((sum, item) => sum + item.weekly_consumption, 0)

    const list: ProductSalesItem[] = officialProducts.map((name, index) => {
      const fact = weeklyFacts?.top_selling_products.find((p) => p.product_name === name)
      const central = centralProducts.find((p) => p.name === name)
      const fallbackUnits = fastMoving
        .filter((item) => item.product_name === name)
        .reduce((sum, item) => sum + item.weekly_consumption, 0)

      const weekly_units = fact?.weekly_units ?? fallbackUnits
      const category = fact?.category ?? central?.category ?? (name.includes('Seblak') ? 'Makanan Instan' : 'Camilan')
      const share_pct = fact?.share_pct ?? (totalFastMovingUnits > 0 ? Math.round((weekly_units / totalFastMovingUnits) * 100) : 0)

      return {
        rank: index + 1,
        product_name: name,
        category,
        weekly_units,
        share_pct,
        central_stock: central?.central_stock,
      }
    })

    list.sort((a, b) => b.weekly_units - a.weekly_units)
    return list.map((item, idx) => ({ ...item, rank: idx + 1 }))
  }, [data, officialProducts])

  const topProduct = productSalesList[0]
  const totalSoldUnits = productSalesList.reduce((sum, p) => sum + p.weekly_units, 0)
  const analyzedDays = data?.weekly_facts?.metadata.period_days ?? data?.partner_analysis?.metadata.period_days ?? 7
  const periodLabel = analyzedDays === 1 ? '1 hari' : `${analyzedDays} hari`

  // 2. Data Mitra Paling Laku
  const partnerFastMovingGroups = useMemo<PartnerFastMovingGroup[]>(() => {
    const fastMoving = data?.fast_moving_products ?? []
    const map = new Map<string, PartnerFastMovingGroup>()
    for (const item of fastMoving) {
      const existing = map.get(item.partner_id)
      if (!existing) {
        map.set(item.partner_id, {
          partner_id: item.partner_id,
          partner_name: item.partner_name,
          partner_type: item.partner_type,
          total_weekly_units: item.weekly_consumption,
          total_daily_velocity: item.daily_velocity,
          avg_turnover_rate: item.turnover_rate,
          total_critical_frequency: item.critical_frequency,
          top_product: item,
          products: [item],
        })
      } else {
        existing.products.push(item)
        existing.total_weekly_units += item.weekly_consumption
        existing.total_daily_velocity = Number(
          (existing.total_daily_velocity + item.daily_velocity).toFixed(2),
        )
        existing.total_critical_frequency += item.critical_frequency
      }
    }

    const groups = Array.from(map.values())
    for (const group of groups) {
      group.products.sort((a, b) => b.weekly_consumption - a.weekly_consumption)
      group.top_product = group.products[0]
      const totalTurnover = group.products.reduce((acc, p) => acc + p.turnover_rate, 0)
      group.avg_turnover_rate = Number(
        (totalTurnover / group.products.length).toFixed(1),
      )
    }

    groups.sort((a, b) => b.total_weekly_units - a.total_weekly_units)
    return groups
  }, [data?.fast_moving_products])

  const topPartnersList = useMemo<TopPartnerItem[]>(() => {
    const weeklyPerformers = data?.weekly_facts?.top_performers_partners ?? []
    if (weeklyPerformers.length > 0) {
      return weeklyPerformers
        .filter((p) => p.weekly_units > 0)
        .map((p) => {
          const groupMatch = partnerFastMovingGroups.find((g) => g.partner_name === p.partner_name)
          return {
            partner_id: groupMatch?.partner_id ?? p.partner_name,
            partner_name: p.partner_name,
            region: p.region,
            partner_type: groupMatch?.partner_type,
            weekly_consumption: p.weekly_units,
            daily_velocity: groupMatch?.total_daily_velocity ?? Math.round(p.weekly_units / Math.max(1, analyzedDays)),
            turnover_rate: groupMatch?.avg_turnover_rate,
            top_product: groupMatch?.top_product.product_name,
            percentage: p.percentage,
          }
        })
    }

    return partnerFastMovingGroups
      .filter((group) => group.total_weekly_units > 0)
      .map((group) => ({
        partner_id: group.partner_id,
        partner_name: group.partner_name,
        partner_type: group.partner_type,
        weekly_consumption: group.total_weekly_units,
        daily_velocity: group.total_daily_velocity,
        turnover_rate: group.avg_turnover_rate,
        top_product: group.top_product.product_name,
      }))
  }, [data?.weekly_facts?.top_performers_partners, partnerFastMovingGroups, analyzedDays])

  const topPartner = topPartnersList.length > 0 ? topPartnersList[0] : undefined

  // 3. Data Wilayah Paling Laku
  const topRegionsList = useMemo<RegionRestockItem[]>(() => {
    const regActivity = data?.regional_activity?.regions ?? []
    const weeklyHotspots = data?.weekly_facts?.regional_hotspots ?? []
    const hasLocation = (value: string) => value.trim() !== '' && !/^(tidak diketahui|unknown)$/i.test(value.trim())
    const locatedRegions = regActivity.filter((region) => hasLocation(region.regency_name) || hasLocation(region.province_name))

    if (locatedRegions.length > 0) {
      const totalUnits = locatedRegions.reduce((sum, region) =>
        sum + region.partners.reduce((partnerSum, partner) => partnerSum + partner.weekly_units, 0), 0)
      if (totalUnits <= 0) return []
      return locatedRegions.map((region) => {
        const regionUnits = region.partners.reduce((sum, partner) => sum + partner.weekly_units, 0)
        return {
          region: [region.regency_name, region.province_name].filter(hasLocation).join(', '),
          province: region.province_name,
          restock_units: regionUnits,
          partner_count: region.partners.length,
          percentage: Math.round(regionUnits / totalUnits * 100),
          metric_label: 'Konsumsi produk',
          unit_label: 'pcs',
        }
      }).filter((item) => item.restock_units > 0)
        .sort((a, b) => b.restock_units - a.restock_units)
    }

    const locatedWeeklyHotspots = weeklyHotspots.filter((hotspot) => hasLocation(hotspot.region) || hasLocation(hotspot.province))
    if (locatedWeeklyHotspots.some((hotspot) => hotspot.weekly_units > 0)) {
      return locatedWeeklyHotspots
        .filter((wh) => wh.weekly_units > 0)
        .map((wh) => ({
          region: [wh.region, wh.province].filter(hasLocation).join(', '),
          province: wh.province,
          restock_units: wh.weekly_units,
          partner_count: wh.active_partners,
          metric_label: 'Konsumsi periode',
          unit_label: 'pcs',
        }))
        .sort((a, b) => b.restock_units - a.restock_units)
    }

    return []
  }, [data])

  const topRegion = topRegionsList.length > 0 ? topRegionsList[0] : undefined

  // 4. Data Mitra Paling Aktif Update Stok
  const partnerActivityList = useMemo<PartnerActivityItem[]>(() => {
    const breakdown = weeklySummaryQuery.data?.partner_daily_log_breakdown ?? []
    const map = new Map<string, { partner_id: string; partner_name: string; total_logs: number; days: Set<string>; last_day?: string }>()

    for (const item of breakdown) {
      if (item.log_count <= 0) continue
      const existing = map.get(item.partner_id)
      if (!existing) {
        map.set(item.partner_id, {
          partner_id: item.partner_id,
          partner_name: item.partner_name,
          total_logs: item.log_count,
          days: new Set([item.day]),
          last_day: item.day,
        })
      } else {
        existing.total_logs += item.log_count
        existing.days.add(item.day)
        existing.last_day = item.day
      }
    }

    const disciplinedThreshold = Math.min(5, Math.max(1, analyzedDays))
    const activeThreshold = Math.min(3, Math.max(1, analyzedDays))
    const items: PartnerActivityItem[] = Array.from(map.values())
      .filter((p) => p.total_logs > 0)
      .map((p) => {
        const active_days = p.days.size
        const compliance_status: PartnerActivityItem['compliance_status'] =
          active_days >= disciplinedThreshold
            ? 'Sangat Disiplin'
            : active_days >= activeThreshold
              ? 'Cukup Aktif'
              : 'Perlu Perhatian'
        return {
          partner_id: p.partner_id,
          partner_name: p.partner_name,
          total_logs: p.total_logs,
          active_days,
          last_report_day: p.last_day,
          compliance_status,
        }
      })

    items.sort((a, b) => b.total_logs - a.total_logs || b.active_days - a.active_days)
    return items
  }, [weeklySummaryQuery.data, analyzedDays])

  const topActivePartner = partnerActivityList.length > 0 ? partnerActivityList[0] : undefined

  const lastAnalysis =
    data?.recommendations[0]?.generated_at ?? data?.regional_activity?.model_generated_at

  useEffect(() => {
    const result = runStatus.data
    if (!result) return
    if (result.status === 'running') {
      activeRun.current = result.started_at
      return
    }
    if (!activeRun.current || result.started_at !== activeRun.current) return
    activeRun.current = null
    if (result.status === 'succeeded') {
      toast.success('Saran AI sudah diperbarui.')
      onRetry()
    } else if (result.status === 'failed') {
      toast.error('Analisis AI gagal. Periksa log server dan konfigurasi Python.')
    } else {
      toast.error('Analisis AI terhenti. Jalankan kembali bila diperlukan.')
    }
  }, [runStatus.data, onRetry])

  const handleRunAiAnalysis = async () => {
    const canRetryFailed =
      selectedAnalysisRun?.status === 'failed' && Boolean(selectedAnalysisRun.manifest)
    if (
      !selectedAnalysisRun ||
      (!['draft', 'approved'].includes(selectedAnalysisRun.status) && !canRetryFailed)
    ) {
      toast.info(selectedAnalysisRun?.status === 'creating'
        ? 'Laporan terbaru masih dibuat. Tunggu sampai statusnya siap ditinjau.'
        : selectedAnalysisRun?.status === 'processing'
          ? 'Laporan ini sedang diproses.'
          : 'Belum ada laporan baru yang siap diproses. Klik Perbarui analisis di Log & Data.')
      return
    }
    setStartingAi(true)
    try {
      await analysisRuns.refetch()
      setPreviewOpen(true)
    } catch (err) {
      toast.error(getErrorMessage(err))
    } finally {
      setStartingAi(false)
    }
  }

  const handleContinueWithArtifacts = async () => {
    if (!selectedAnalysisRun || !['draft', 'approved', 'failed'].includes(selectedAnalysisRun.status)) return
    setStartingAi(true)
    processingRunId.current = selectedAnalysisRun.id
    try {
      await actionAnalysisRun(selectedAnalysisRun.id, 'process', undefined, 'analysis')
      await analysisRuns.refetch()
      await artifacts.refetch()
      toast.success(`Training run ${selectedAnalysisRun.id.slice(0, 8)} dimulai. Hasil aktif tidak berubah sampai proses berhasil.`)
    } catch (err) {
      processingRunId.current = null
      void analysisRuns.refetch()
      toast.error(getErrorMessage(err))
    } finally {
      setStartingAi(false)
    }
  }

  const activePeriodLabel =
    data?.weekly_facts?.metadata.start_date && data.weekly_facts.metadata.end_date
      ? formatCompactDateRange(
          data.weekly_facts.metadata.start_date,
          data.weekly_facts.metadata.end_date,
        )
      : data?.partner_analysis?.metadata.start_date && data.partner_analysis.metadata.end_date
        ? formatCompactDateRange(
            data.partner_analysis.metadata.start_date,
            data.partner_analysis.metadata.end_date,
          )
        : viewedRun
          ? formatCompactDateRange(viewedRun.start_date, viewedRun.end_date)
          : null
  const updatedAtLabel =
    isViewingHistoricalRun && viewedRun
      ? formatCompactDateTime(viewedRun.published_at ?? viewedRun.created_at)
      : lastAnalysis
        ? formatCompactDateTime(lastAnalysis)
        : null

  const isPendingRun = Boolean(
    selectedAnalysisRun && selectedAnalysisRun.id !== activeRunIdFromList,
  )
  const pendingPeriodLabel = selectedAnalysisRun
    ? formatCompactDateRange(selectedAnalysisRun.start_date, selectedAnalysisRun.end_date)
    : ''
  const isTrainingBusy =
    startingAi ||
    runStatus.data?.status === 'running' ||
    (isPendingRun &&
      (selectedAnalysisRun?.status === 'creating' ||
        selectedAnalysisRun?.status === 'processing'))
  const isTrainingFailed =
    (isPendingRun && selectedAnalysisRun?.status === 'failed') ||
    runStatus.data?.status === 'failed'
  const isPendingTraining =
    isPendingRun &&
    (selectedAnalysisRun?.status === 'draft' || selectedAnalysisRun?.status === 'approved')

  const headerStatus: { tone: 'success' | 'warning' | 'danger' | 'neutral'; label: string } | null =
    loading
      ? null
      : isViewingHistoricalRun
        ? { tone: 'neutral', label: 'Arsip periode' }
        : isTrainingBusy
          ? { tone: 'neutral', label: 'Sedang diproses' }
          : isTrainingFailed
            ? { tone: 'danger', label: 'Training gagal' }
            : isPendingTraining
              ? { tone: 'warning', label: 'Belum di-training' }
              : isPendingRun
                ? { tone: 'warning', label: 'Belum diterbitkan' }
                : activePeriodLabel
                  ? { tone: 'success', label: 'Aktif' }
                  : { tone: 'neutral', label: 'Belum ada data' }

  const pendingNotice: {
    tone: 'warning' | 'danger' | 'neutral'
    text: string
  } | null = isTrainingBusy
    ? {
        tone: 'neutral',
        text:
          selectedAnalysisRun?.status === 'creating' && pendingPeriodLabel
            ? `Menyiapkan data ${pendingPeriodLabel}.`
            : pendingPeriodLabel
              ? `Training model ${pendingPeriodLabel} sedang berjalan. Data aktif tetap tampil sampai selesai.`
              : 'Training model sedang berjalan di server. Data akan diperbarui saat selesai.',
      }
    : isTrainingFailed
      ? {
          tone: 'danger',
          text: pendingPeriodLabel
            ? `Training data ${pendingPeriodLabel} gagal. Jalankan ulang atau periksa log server.`
            : 'Training terakhir gagal. Periksa log server.',
        }
      : isPendingTraining
        ? {
            tone: 'warning',
            text: `Data baru ${pendingPeriodLabel} menunggu training model.`,
          }
        : isPendingRun && pendingPeriodLabel
          ? {
              tone: 'warning',
              text: `Data ${pendingPeriodLabel} belum diterbitkan.`,
            }
          : null

  const canRunTraining =
    !startingAi &&
    runStatus.data?.status !== 'running' &&
    !loading &&
    Boolean(selectedAnalysisRun) &&
    (['draft', 'approved'].includes(selectedAnalysisRun!.status) ||
      (selectedAnalysisRun!.status === 'failed' && Boolean(selectedAnalysisRun!.manifest)))

  return (
    <section className="min-w-0 space-y-6" aria-labelledby="ai-insights-title">
      <div className="space-y-3">
        <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1
                id="ai-insights-title"
                className="text-[22px] leading-[30px] font-bold tracking-[-0.02em] text-[var(--ink)] sm:text-[24px] sm:leading-[32px]"
              >
                AI Insights
              </h1>
              {headerStatus ? (
                <StatusBadge tone={headerStatus.tone}>{headerStatus.label}</StatusBadge>
              ) : null}
            </div>

            <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] leading-[18px] tabular-nums text-[var(--ink-muted)]">
              {loading ? (
                <span>Memuat status analisis...</span>
              ) : activePeriodLabel ? (
                <>
                  <span>
                    {isViewingHistoricalRun ? 'Menampilkan arsip' : 'Periode aktif'} {activePeriodLabel}
                  </span>
                  {updatedAtLabel ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>
                        {isViewingHistoricalRun ? 'Diterbitkan' : 'Diperbarui'} {updatedAtLabel}
                      </span>
                    </>
                  ) : null}
                  {data?.model_evaluation?.calibrated ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>Model AI ({data.model_evaluation.evaluation_samples} sampel)</span>
                    </>
                  ) : null}
                </>
              ) : (
                <span>Buat laporan di Log &amp; Data untuk memulai analisis.</span>
              )}
            </p>
          </div>

          <div className="flex w-full shrink-0 flex-wrap items-center gap-2 sm:w-auto sm:justify-end">
            {publishedAnalysisRuns.length > 0 ? (
              <select
                aria-label="Pilih riwayat periode analisis"
                value={viewedRunId ?? ''}
                onChange={(event) => {
                  const nextId = event.target.value
                  onSelectRunId(nextId && nextId !== activeRunIdFromList ? nextId : null)
                }}
                className={`${uiAdminSelectClass} min-h-11 w-full min-w-0 max-w-full text-[13px] font-medium tabular-nums sm:w-auto sm:min-w-[230px]`}
              >
                {publishedAnalysisRuns.map((run) => {
                  const isActive = run.id === activeRunIdFromList
                  const rangeLabel = formatCompactDateRange(run.start_date, run.end_date)
                  const processedLabel = formatCompactDateTime(run.published_at ?? run.created_at)
                  return (
                    <option key={run.id} value={run.id}>
                      {rangeLabel} ({processedLabel}){isActive ? ' · Aktif' : ''}
                    </option>
                  )
                })}
              </select>
            ) : null}
            {isViewingHistoricalRun ? (
              <AdminButton
                variant="outline"
                size="md"
                onClick={() => onSelectRunId(null)}
              >
                <span>Kembali ke aktif</span>
              </AdminButton>
            ) : null}
            <AdminButton
              variant="primary"
              size="md"
              onClick={() => void handleRunAiAnalysis()}
              disabled={!canRunTraining}
              title={
                canRunTraining
                  ? 'Jalankan training model untuk menerapkan data terbaru'
                  : 'Tidak ada data baru yang menunggu training'
              }
            >
              {isTrainingBusy ? (
                <>
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  <span>Memproses...</span>
                </>
              ) : (
                <>
                  <RotateCcw className="size-4" aria-hidden="true" />
                  <span>Training model</span>
                </>
              )}
            </AdminButton>
          </div>
        </header>

        {pendingNotice ? (
          <div
            role="status"
            className={`flex items-center gap-2 rounded-[var(--r-control)] border px-3 py-2 text-[13px] leading-[18px] font-medium tabular-nums ${
              pendingNotice.tone === 'warning'
                ? 'border-[var(--warning)]/25 bg-[var(--warning-soft)]/70 text-[#7c3f05]'
                : pendingNotice.tone === 'danger'
                  ? 'border-[var(--danger)]/25 bg-[var(--danger-soft)] text-[var(--danger)]'
                  : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)]'
            }`}
          >
            {isTrainingBusy ? (
              <Loader2 className="size-3.5 shrink-0 animate-spin text-[var(--ink-muted)]" aria-hidden="true" />
            ) : (
              <span
                className={`size-1.5 shrink-0 rounded-full ${
                  pendingNotice.tone === 'warning'
                    ? 'bg-[var(--warning)]'
                    : pendingNotice.tone === 'danger'
                      ? 'bg-[var(--danger)]'
                      : 'bg-[var(--ink-muted)]'
                }`}
                aria-hidden="true"
              />
            )}
            <span>{pendingNotice.text}</span>
          </div>
        ) : null}
      </div>

      {error ? <AdminErrorState message={getErrorMessage(error)} onRetry={onRetry} /> : null}

      {loading ? (
        <AdminSkeleton label="Memuat 4 kategori analisis AI..." rows={4} />
      ) : error ? null : (
        <>
          <div className="grid min-w-0 grid-cols-1 gap-3 sm:gap-4 md:grid-cols-2" aria-label="Ringkasan analisis AI">
            <AiOverviewCard
              eyebrow="Konsumsi produk"
              title="Konsumsi produk tertinggi"
              value={totalSoldUnits > 0 ? topProduct.product_name : 'Belum ada konsumsi produk'}
              metric={totalSoldUnits > 0 ? topProduct.weekly_units.toLocaleString('id-ID') + ' pcs berkurang · ' + topProduct.share_pct + '% pangsa' : 'Tidak ada stok berkurang pada periode ini'}
              detail={'4 produk resmi · ' + totalSoldUnits.toLocaleString('id-ID') + ' pcs dalam ' + periodLabel}
              Icon={Package}
              onClick={() => setActiveModal('products')}
              visual={totalSoldUnits > 0 ? (
                <div
                  className="flex h-1.5 w-full gap-0.5 overflow-hidden rounded-full bg-[var(--surface-muted)]"
                  role="img"
                  aria-label={productSalesList.map((product) => product.product_name + ' ' + product.share_pct + '%').join(', ')}
                >
                  {productSalesList.map((product, index) => (
                    <span
                      key={product.product_name}
                      className={
                        index === 0
                          ? 'bg-[var(--brand)]'
                          : index === 1
                            ? 'bg-[var(--ink-muted)]/60'
                            : index === 2
                              ? 'bg-[var(--ink-muted)]/35'
                              : 'bg-[var(--ink-muted)]/20'
                      }
                      style={{ width: product.share_pct + '%' }}
                      title={product.product_name + ': ' + product.share_pct + '%'}
                    />
                  ))}
                </div>
              ) : undefined}
            />
            <AiOverviewCard
              eyebrow="Performa cabang"
              title="Mitra konsumsi tertinggi"
              value={topPartner?.partner_name ?? 'Belum ada konsumsi mitra'}
              metric={topPartner ? topPartner.weekly_consumption.toLocaleString('id-ID') + ' pcs dalam ' + periodLabel : 'Tidak ada penjualan pada periode ini'}
              detail={topPartner ? (topPartner.region || 'Lihat peringkat seluruh mitra') : '0 mitra mencatat konsumsi'}
              Icon={Store}
              onClick={() => setActiveModal('partners')}
            />
            <AiOverviewCard
              eyebrow="Sebaran wilayah"
              title="Aktivitas wilayah"
              value={topRegion?.region ?? 'Belum ada aktivitas wilayah'}
              metric={topRegion ? topRegion.restock_units.toLocaleString('id-ID') + ' ' + (topRegion.unit_label ?? 'pcs') : 'Tidak ada konsumsi pada periode ini'}
              detail={topRegionsList.length > 0 ? topRegionsList.length.toLocaleString('id-ID') + ' wilayah · ' + (topRegion?.metric_label ?? 'Konsumsi produk') : '0 wilayah mencatat konsumsi'}
              Icon={MapPin}
              onClick={() => setActiveModal('regions')}
            />
            <AiOverviewCard
              eyebrow="Laporan stok"
              title="Mitra paling aktif melapor"
              value={topActivePartner?.partner_name ?? 'Belum ada laporan stok'}
              metric={topActivePartner ? topActivePartner.total_logs.toLocaleString('id-ID') + ' laporan · ' + topActivePartner.active_days + ' dari ' + periodLabel : 'Tidak ada laporan pada periode ini'}
              detail={
                partnerActivityList.length > 0
                  ? partnerActivityList.filter((partner) => partner.active_days >= Math.min(5, Math.max(1, analyzedDays))).length.toLocaleString('id-ID') + ' mitra aktif minimal ' + Math.min(5, Math.max(1, analyzedDays)) + ' hari'
                  : '0 mitra aktif melapor'
              }
              Icon={History}
              onClick={() => setActiveModal('reporting')}
            />
          </div>
          <PartnerAnalysisTable analysis={data?.partner_analysis} />
          {/* Rincian tiap kategori analisis */}
          <ProductSalesDetailModal
            open={activeModal === 'products'}
            onOpenChange={(open) => {
              if (!open) setActiveModal(null)
            }}
            products={productSalesList}
            totalUnits={totalSoldUnits}
            periodDays={analyzedDays}
          />

          <TopPartnersDetailModal
            open={activeModal === 'partners'}
            onOpenChange={(open) => {
              if (!open) setActiveModal(null)
            }}
            partners={topPartnersList}
            periodDays={analyzedDays}
          />

          <TopRegionsDetailModal
            open={activeModal === 'regions'}
            onOpenChange={(open) => {
              if (!open) setActiveModal(null)
            }}
            regions={topRegionsList}
          />

          <ActiveReportingPartnersModal
            open={activeModal === 'reporting'}
            onOpenChange={(open) => {
              if (!open) setActiveModal(null)
            }}
            partners={partnerActivityList}
            periodDays={analyzedDays}
          />
          <AnalysisRunPreviewModal
            open={previewOpen}
            onOpenChange={setPreviewOpen}
            run={selectedAnalysisRun}
            artifacts={artifacts.data}
            loading={artifacts.isLoading || analysisRuns.isLoading}
            continuing={startingAi || selectedAnalysisRun?.status === 'processing'}
            onContinue={() => void handleContinueWithArtifacts()}
            externalReferences={adminExternalReferences}
          />
        </>
      )}
    </section>
  )
}

const PARTNER_COLUMNS = [
  { key: 'weekly_units', label: 'Konsumsi (pcs)' },
  { key: 'active_days', label: 'Hari lapor' },
  { key: 'log_count', label: 'Log stok' },
  { key: 'critical_frequency', label: 'Kritis' },
  { key: 'stockout_events', label: 'Stok habis' },
  { key: 'restock_requests', label: 'Restock' },
] as const

const ALERT_COLUMNS = new Set(['critical_frequency', 'stockout_events'])

function PartnerAnalysisTable({ analysis }: { analysis?: AIInsights['partner_analysis'] }) {
  const [search, setSearch] = useState('')
  const keyword = search.trim().toLocaleLowerCase('id-ID')
  const rows = useMemo(() =>
    [...(analysis?.rows ?? [])]
      .filter((row) => !keyword || [row.partner_name, row.regency_name, row.province_name]
        .some((value) => value.toLocaleLowerCase('id-ID').includes(keyword)))
      .sort((a, b) => b.weekly_units - a.weekly_units || a.partner_name.localeCompare(b.partner_name, 'id-ID')),
  [analysis?.rows, keyword])

  const totals = useMemo(() => rows.reduce(
    (acc, row) => ({
      weekly_units: acc.weekly_units + row.weekly_units,
      active_days: acc.active_days + row.active_days,
      log_count: acc.log_count + row.log_count,
      critical_frequency: acc.critical_frequency + row.critical_frequency,
      stockout_events: acc.stockout_events + row.stockout_events,
      restock_requests: acc.restock_requests + row.restock_requests,
    }),
    { weekly_units: 0, active_days: 0, log_count: 0, critical_frequency: 0, stockout_events: 0, restock_requests: 0 },
  ), [rows])
  const number = (value: number) => Number.isFinite(value) ? value.toLocaleString('id-ID') : '—'

  return (
    <SurfaceCard className="min-w-0 overflow-hidden !p-0" aria-labelledby="partner-analysis-title">
      <div className="flex flex-col gap-3 border-b border-[var(--border)] p-4 sm:flex-row sm:items-end sm:justify-between sm:p-5">
        <div className="min-w-0">
          <h2
            id="partner-analysis-title"
            className="text-[18px] leading-7 font-semibold text-[var(--ink)]"
          >
            Analisis seluruh mitra
          </h2>
          <p className="mt-1 text-[13px] leading-[18px] text-[var(--ink-muted)] tabular-nums">
            {analysis
              ? `${(keyword ? rows.length : analysis.rows.length).toLocaleString('id-ID')} mitra · ${analysis.metadata.start_date}–${analysis.metadata.end_date}`
              : 'Laporan Data Science belum tersedia'}
          </p>
        </div>
        <label className="relative block sm:w-72">
          <span className="sr-only">Cari mitra atau wilayah</span>
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--ink-muted)]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Cari mitra atau wilayah"
            className={`${uiAdminInputClass} pl-9`}
          />
        </label>
      </div>

      {!analysis || analysis.rows.length === 0 ? (
        <div className="p-5">
          <AdminEmptyState
            icon={<BarChart3 className="size-5" />}
            title="Belum ada hasil analisis mitra"
            description="Jalankan pembaruan analisis di halaman Log & Data untuk melihat tabel performa seluruh mitra."
          />
        </div>
      ) : rows.length === 0 ? (
        <div className="p-5">
          <AdminEmptyState
            icon={<Search className="size-5" />}
            title="Mitra tidak ditemukan"
            description="Tidak ada mitra yang cocok dengan kata kunci pencarian Anda."
            action={
              <AdminButton variant="outline" size="sm" onClick={() => setSearch('')}>
                Reset pencarian
              </AdminButton>
            }
          />
        </div>
      ) : (
        <>
          {/* Mobile (<768px): Daftar kartu metrik bertumpuk */}
          <div className="divide-y divide-[var(--border)] md:hidden">
            {rows.map((row) => {
              const regionText =
                [row.regency_name, row.province_name]
                  .filter((value) => value && !/^(unknown|tidak diketahui)$/i.test(value))
                  .join(', ') || '—'
              return (
                <article key={row.partner_id} className="space-y-3 p-4">
                  <div>
                    <h3 className="text-[15px] leading-[22px] font-semibold text-[var(--ink)]">
                      {row.partner_name}
                    </h3>
                    <p className="mt-0.5 text-[13px] leading-[18px] text-[var(--ink-muted)]">{regionText}</p>
                  </div>
                  <dl className="grid grid-cols-2 gap-2.5 rounded-[var(--r-control)] bg-[var(--surface-muted)] p-3 sm:grid-cols-3">
                    {PARTNER_COLUMNS.map((column) => {
                      const value = row[column.key]
                      const alert = ALERT_COLUMNS.has(column.key) && value > 0
                      return (
                        <div key={column.key} className="min-w-0">
                          <dt className="truncate text-xs font-medium text-[var(--ink-muted)]">
                            {column.label}
                          </dt>
                          <dd
                            className={`mt-0.5 text-sm tabular-nums ${
                              alert
                                ? 'font-bold text-[var(--danger)]'
                                : value === 0
                                  ? 'font-normal text-[var(--ink-muted)]'
                                  : 'font-semibold text-[var(--ink)]'
                            }`}
                          >
                            {number(value)}
                          </dd>
                        </div>
                      )
                    })}
                  </dl>
                </article>
              )
            })}
            <div className="bg-[var(--surface-muted)] p-4">
              <p className="text-[13px] font-semibold text-[var(--ink)] tabular-nums">
                Total {rows.length.toLocaleString('id-ID')} mitra
              </p>
              <dl className="mt-2.5 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                {PARTNER_COLUMNS.map((column) => (
                  <div key={column.key} className="min-w-0">
                    <dt className="truncate text-xs font-medium text-[var(--ink-muted)]">
                      {column.label}
                    </dt>
                    <dd className="mt-0.5 text-sm font-bold tabular-nums text-[var(--ink)]">
                      {number(totals[column.key])}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>

          {/* Desktop (>=768px): Tabel bersih sesuai DataTable */}
          <div className="admin-scroll-thin hidden overflow-x-auto md:block" role="region" aria-label="Tabel analisis mitra" tabIndex={0}>
            <table className="w-full min-w-[780px] border-collapse bg-[var(--surface)] text-left text-sm">
              <caption className="sr-only">
                Analisis mingguan setiap mitra: konsumsi, hari pelaporan, log stok, kejadian kritis, stok habis, dan permintaan restock.
              </caption>
              <thead>
                <tr className="border-b border-[var(--border)] bg-[var(--surface-muted)]">
                  <th scope="col" className="sticky top-0 z-20 bg-[var(--surface-muted)] px-5 py-3 text-xs font-semibold whitespace-nowrap text-[var(--ink-muted)]">
                    Mitra
                  </th>
                  <th scope="col" className="sticky top-0 z-20 bg-[var(--surface-muted)] px-4 py-3 text-xs font-semibold whitespace-nowrap text-[var(--ink-muted)]">
                    Wilayah
                  </th>
                  {PARTNER_COLUMNS.map((column) => (
                    <th
                      key={column.key}
                      scope="col"
                      className="sticky top-0 z-20 bg-[var(--surface-muted)] px-4 py-3 text-right text-xs font-semibold whitespace-nowrap text-[var(--ink-muted)]"
                    >
                      {column.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {rows.map((row) => (
                  <tr
                    key={row.partner_id}
                    className="h-14 transition-colors duration-150 hover:bg-[var(--surface-muted)]/60"
                  >
                    <th scope="row" className="px-5 py-3 text-sm font-semibold text-[var(--ink)]">
                      {row.partner_name}
                    </th>
                    <td className="px-4 py-3 text-[13px] text-[var(--ink-muted)]">
                      {[row.regency_name, row.province_name]
                        .filter((value) => value && !/^(unknown|tidak diketahui)$/i.test(value))
                        .join(', ') || '—'}
                    </td>
                    {PARTNER_COLUMNS.map((column) => {
                      const value = row[column.key]
                      const alert = ALERT_COLUMNS.has(column.key) && value > 0
                      return (
                        <td
                          key={column.key}
                          className={`px-4 py-3 text-right text-sm tabular-nums ${
                            alert
                              ? 'font-bold text-[var(--danger)]'
                              : value === 0
                                ? 'font-normal text-[var(--ink-muted)]'
                                : 'font-semibold text-[var(--ink)]'
                          }`}
                        >
                          {number(value)}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-[var(--border)] bg-[var(--surface-muted)]">
                  <th
                    scope="row"
                    className="sticky bottom-0 z-20 bg-[var(--surface-muted)] px-5 py-3.5 text-xs font-semibold whitespace-nowrap text-[var(--ink)]"
                  >
                    Total {rows.length.toLocaleString('id-ID')} mitra
                  </th>
                  <td className="sticky bottom-0 z-20 bg-[var(--surface-muted)] px-4 py-3.5 text-xs text-[var(--ink-muted)]">
                    —
                  </td>
                  {PARTNER_COLUMNS.map((column) => (
                    <td
                      key={column.key}
                      className="sticky bottom-0 z-20 bg-[var(--surface-muted)] px-4 py-3.5 text-right text-xs font-bold tabular-nums text-[var(--ink)]"
                    >
                      {number(totals[column.key])}
                    </td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>
        </>
      )}
    </SurfaceCard>
  )
}

function AdminDashboard() {
  const { user, logout, isLoading: authLoading } = useAuth()
  const navigate = useNavigate()
  const { chat } = Route.useSearch()
  const queryClient = useQueryClient()
  const [tab, setTabState] = useState<AdminTab>(chat ? 'chat' : 'stocks')
  const [requestedAnalysisRunId, setRequestedAnalysisRunId] = useState<string | null>(null)
  const [selectedInsightsRunId, setSelectedInsightsRunId] = useState<string | null>(null)
  const [lastChatId, setLastChatId] = useState<string | null>(chat ?? null)
  const [dailyHistoryOpen, setDailyHistoryOpen] = useState(false)
  const [weeklyHistoryOpen, setWeeklyHistoryOpen] = useState(false)
  const [weeklyHistoryMonth, setWeeklyHistoryMonth] = useState<string | null>(null)
  const [monthlyHistoryOpen, setMonthlyHistoryOpen] = useState(false)
  const [monthlyHistoryYear, setMonthlyHistoryYear] = useState<number | null>(null)
  const [displayCurrency, setDisplayCurrency] = useState<DisplayCurrency>('IDR')
  const exchangeRateQuery = useQuery({
    queryKey: ['usd-idr-rate'],
    queryFn: fetchUsdIdrRate,
    staleTime: 60 * 60 * 1000,
    retry: 1,
  })
  const usdRate = exchangeRateQuery.data?.rate ?? DEFAULT_USD_IDR_RATE

  useEffect(() => {
    if (chat) {
      setTabState('chat')
      setLastChatId(chat)
    }
  }, [chat])

  const setTab = useCallback(
    (nextTab: AdminTab) => {
      setTabState(nextTab)
      pruneStaleInactiveCache(queryClient)
      if (nextTab === 'chat') {
        const existingChatId = chat ?? lastChatId
        if (existingChatId) {
          void navigate({
            to: '/admin',
            search: { chat: existingChatId },
          })
        }
      } else if (chat) {
        void navigate({ to: '/admin', search: { chat: undefined } })
      }
    },
    [chat, lastChatId, navigate],
  )
  const [search, setSearch] = useState('')
  const deferredSearch = useDeferredValue(search)
  const [partner, setPartner] = useState('semua')
  const [status, setStatus] = useState<StockStatus | 'semua' | 'belum_update'>(
    'semua',
  )
  const [approved, setApproved] = useState<
    Partial<Record<string, Partial<Record<string, number>>>>
  >({})
  const [adminNotes, setAdminNotes] = useState<Partial<Record<string, string>>>(
    {},
  )
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null)
  const [notificationModalOpen, setNotificationModalOpen] = useState(false)
  const [activeOrderCategory, setActiveOrderCategory] =
    useState<OrderCategoryTab>('selesai')
  const userPickedOrderCategoryRef = useRef(false)
  const dirtyApprovalOrderIds = useRef(new Set<string>())
  const seenPendingOrderIdsRef = useRef<Set<string> | null>(null)
  const restockAlertTimersRef = useRef<Map<string, number>>(new Map())
  const [restockAlerts, setRestockAlerts] = useState<
    Array<{
      id: string
      orderId: string
      orderNo: string
      partnerName: string
      status: string
    }>
  >([])

  useEffect(() => {
    const timers = restockAlertTimersRef.current
    return () => {
      timers.forEach((timerId) => window.clearTimeout(timerId))
      timers.clear()
    }
  }, [])

  const readSessionSeenRestockIds = useCallback((): Set<string> => {
    try {
      const raw = window.sessionStorage.getItem('daisuki_admin_seen_restock_alerts')
      if (!raw) return new Set()
      const parsed: unknown = JSON.parse(raw)
      return Array.isArray(parsed)
        ? new Set(parsed.filter((v): v is string => typeof v === 'string'))
        : new Set()
    } catch {
      return new Set()
    }
  }, [])

  const markSessionSeenRestockId = useCallback((orderId: string) => {
    try {
      const next = readSessionSeenRestockIds()
      next.add(orderId)
      const trimmed = Array.from(next).slice(-80)
      window.sessionStorage.setItem('daisuki_admin_seen_restock_alerts', JSON.stringify(trimmed))
    } catch {
      // ignore storage errors
    }
  }, [readSessionSeenRestockIds])

  const dismissRestockAlert = useCallback((alertId: string) => {
    const timerId = restockAlertTimersRef.current.get(alertId)
    if (timerId !== undefined) {
      window.clearTimeout(timerId)
      restockAlertTimersRef.current.delete(alertId)
    }
    setRestockAlerts((prev) => prev.filter((item) => item.id !== alertId))
  }, [])

  const pushRestockAlert = useCallback(
    (payload: { orderId: string; orderNo: string; partnerName: string; status: string }) => {
      if (!seenPendingOrderIdsRef.current) {
        seenPendingOrderIdsRef.current = readSessionSeenRestockIds()
      }
      if (seenPendingOrderIdsRef.current.has(payload.orderId)) return
      seenPendingOrderIdsRef.current.add(payload.orderId)
      markSessionSeenRestockId(payload.orderId)
      const alertId = `${payload.orderId}-${Date.now()}`
      setRestockAlerts((prev) =>
        [
          { id: alertId, ...payload },
          ...prev.filter((item) => item.orderId !== payload.orderId),
        ].slice(0, 3),
      )
      const timerId = window.setTimeout(() => {
        restockAlertTimersRef.current.delete(alertId)
        setRestockAlerts((prev) => prev.filter((item) => item.id !== alertId))
      }, 12_000)
      restockAlertTimersRef.current.set(alertId, timerId)
    },
    [markSessionSeenRestockId, readSessionSeenRestockIds],
  )

  const handleSelectOrderCategory = useCallback((category: OrderCategoryTab) => {
    userPickedOrderCategoryRef.current = true
    setActiveOrderCategory(category)
  }, [])

  const handleViewOrderDetail = (
    orderId: string,
    category: OrderCategoryTab = 'menunggu',
  ) => {
    userPickedOrderCategoryRef.current = true
    setActiveOrderCategory(category)
    setSelectedOrderId(orderId)
    setTab('orders')
  }

  useInventoryEvents(user?.role === 'admin', 'admin', {
    onOrderUpdate: (event) => {
      if (event.status === 'diproses' || event.status === 'ditunda') {
        pushRestockAlert({
          orderId: event.orderId,
          orderNo: event.orderNo,
          partnerName: event.partnerName || 'Mitra Cabang',
          status: event.status,
        })
        return
      }
      if (event.status !== 'selesai') return
      const partnerLabel = event.partnerName ? ` oleh ${event.partnerName}` : ''
      toast.success(`Pesanan ${event.orderNo} telah diterima${partnerLabel}`, {
        description: 'Status diperbarui realtime ke tab Selesai.',
        action: {
          label: 'Lihat',
          onClick: () => handleViewOrderDetail(event.orderId, 'selesai'),
        },
      })
      if (selectedOrderId === event.orderId) {
        setActiveOrderCategory('selesai')
      }
    },
  })

  const handleNavigateToStock = (partnerName?: string) => {
    if (partnerName) {
      setPartner(partnerName)
    }
    setTab('stocks')
  }

  useEffect(() => {
    if (!authLoading && (!user || user.role !== 'admin')) {
      void navigate({ to: '/login' })
    }
  }, [authLoading, navigate, user])

  const metrics = useQuery<Metrics>({
    queryKey: ['admin-metrics'],
    queryFn: () => getAdminMetrics(),
    enabled: user?.role === 'admin',
    staleTime: Infinity,
  })
  const finance = useQuery<FinanceSummary>({
    queryKey: ['admin-finance-summary'],
    queryFn: getFinanceSummary,
    enabled: user?.role === 'admin' && tab === 'stocks',
    staleTime: CACHE_POLICIES.ANALYTICS.staleTime,
    gcTime: CACHE_POLICIES.ANALYTICS.gcTime,
  })
  const dailyHistory = useQuery<FinanceDailyHistory>({
    queryKey: ['admin-finance-daily-history'],
    queryFn: getFinanceDailyHistory,
    enabled: user?.role === 'admin' && (tab === 'stocks' || dailyHistoryOpen),
    staleTime: CACHE_POLICIES.ANALYTICS.staleTime,
    gcTime: CACHE_POLICIES.ANALYTICS.gcTime,
  })
  const weeklyHistory = useQuery<FinanceWeeklyHistory>({
    queryKey: ['admin-finance-weekly-history', weeklyHistoryMonth],
    queryFn: () => getFinanceWeeklyHistory(weeklyHistoryMonth ?? undefined),
    enabled: user?.role === 'admin' && (tab === 'stocks' || weeklyHistoryOpen),
    staleTime: CACHE_POLICIES.ANALYTICS.staleTime,
    gcTime: CACHE_POLICIES.ANALYTICS.gcTime,
    placeholderData: keepPreviousData,
  })
  const monthlyHistory = useQuery<FinanceMonthlyHistory>({
    queryKey: ['admin-finance-monthly-history', monthlyHistoryYear],
    queryFn: () => getFinanceMonthlyHistory(monthlyHistoryYear ?? undefined),
    enabled: user?.role === 'admin' && (tab === 'stocks' || monthlyHistoryOpen),
    staleTime: CACHE_POLICIES.ANALYTICS.staleTime,
    gcTime: CACHE_POLICIES.ANALYTICS.gcTime,
    placeholderData: keepPreviousData,
  })
  const stocks = useQuery<StockItem[]>({
    queryKey: ['admin-stocks'],
    queryFn: () => getStocks(),
    enabled: user?.role === 'admin' && (tab === 'stocks' || tab === 'orders' || tab === 'recalls'),
    staleTime: Infinity,
  })
  const centralProducts = useQuery<Product[]>({
    queryKey: ['admin-central-products'],
    queryFn: () => getProducts(),
    enabled: user?.role === 'admin' && tab === 'stocks',
    staleTime: Infinity,
  })
  const orders = useQuery<Order[]>({
    queryKey: ['admin-orders'],
    queryFn: () => getOrders(),
    enabled: user?.role === 'admin',
    staleTime: Infinity,
    refetchOnWindowFocus: true,
  })

  useEffect(() => {
    const list = orders.data
    if (!list) return
    const pendingList = list.filter(
      (order) => order.status === 'diproses' || order.status === 'ditunda',
    )
    if (seenPendingOrderIdsRef.current === null) {
      const sessionSeen = readSessionSeenRestockIds()
      const recentThresholdMs = Date.now() - 5 * 60_000
      seenPendingOrderIdsRef.current = new Set(sessionSeen)
      for (const order of pendingList) {
        const createdMs = Date.parse(order.created_at)
        const isFreshRecent = Number.isFinite(createdMs) && createdMs >= recentThresholdMs
        if (isFreshRecent && !sessionSeen.has(order.id)) {
          pushRestockAlert({
            orderId: order.id,
            orderNo: order.order_no,
            partnerName: order.partner_name || 'Mitra Cabang',
            status: order.status,
          })
        } else {
          seenPendingOrderIdsRef.current.add(order.id)
        }
      }
      return
    }
    for (const order of pendingList) {
      if (!seenPendingOrderIdsRef.current.has(order.id)) {
        pushRestockAlert({
          orderId: order.id,
          orderNo: order.order_no,
          partnerName: order.partner_name || 'Mitra Cabang',
          status: order.status,
        })
      }
    }
  }, [orders.data, pushRestockAlert, readSessionSeenRestockIds])
  useEffect(() => {
    if (!orders.data || userPickedOrderCategoryRef.current) return
    setActiveOrderCategory(pickDefaultAdminOrderCategory(orders.data))
  }, [orders.data])
  const notifications = useQuery<NotificationFeed>({
    queryKey: ['admin-notifications'],
    queryFn: () => getAdminNotifications(),
    enabled: user?.role === 'admin',
    staleTime: Infinity,
  })

  const [logDataRange, setLogDataRange] = useState<LogDataRange>(() =>
    getDefaultLogDataWeekRange(),
  )
  const weeklySummary = useQuery<WeeklySummary>({
    queryKey: ['admin-live-weekly-summary', logDataRange.start, logDataRange.end],
    queryFn: () =>
      getLiveWeeklySummary({
        start_date: logDataRange.start,
        end_date: logDataRange.end,
      }),
    enabled: user?.role === 'admin' && tab === 'data-science',
    staleTime: CACHE_POLICIES.PARAMETERIZED.staleTime,
    gcTime: CACHE_POLICIES.PARAMETERIZED.gcTime,
    placeholderData: keepPreviousData,
  })
  const logPartners = useQuery<StockLogPartner[]>({
    queryKey: ['admin-stock-log-partners', logDataRange.start, logDataRange.end],
    queryFn: () =>
      getPartnerStockLogs({
        start_date: logDataRange.start,
        end_date: logDataRange.end,
      }),
    enabled: user?.role === 'admin' && tab === 'data-science',
    staleTime: CACHE_POLICIES.PARAMETERIZED.staleTime,
    gcTime: CACHE_POLICIES.PARAMETERIZED.gcTime,
    placeholderData: keepPreviousData,
  })
  const aiInsights = useQuery<AIInsights>({
    queryKey: ['admin-ai-insights', selectedInsightsRunId ?? 'active'],
    queryFn: () => getAiInsights(selectedInsightsRunId ?? undefined),
    enabled: user?.role === 'admin' && tab === 'ai-insights',
    staleTime: Infinity,
  })

  const exportRawLogs = async () => {
    try {
      const blob = await exportStockLogs()
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = 'raw_stock_logs.csv'
      link.click()
      URL.revokeObjectURL(url)
    } catch (error) {
      toast.error(getErrorMessage(error))
    }
  }

  useEffect(() => {
    if (!orders.data) return
    setApproved((current) =>
      Object.fromEntries(
        orders.data.map((order) => [
          order.id,
          dirtyApprovalOrderIds.current.has(order.id)
            ? current[order.id]
            : Object.fromEntries(
              order.items.map((item) => [
                item.product_id,
                item.qty_approved ?? item.qty_requested,
              ]),
            ),
        ]),
      ),
    )
    setAdminNotes((current) =>
      Object.fromEntries(
        orders.data.map((order) => [
          order.id,
          dirtyApprovalOrderIds.current.has(order.id)
            ? (current[order.id] ?? '')
            : (order.admin_note ?? ''),
        ]),
      ),
    )

    // Sinkronkan cache admin-metrics secara instan ketika orders.data berubah
    const actualPending = orders.data.filter((item) => item.status === 'diproses').length
    queryClient.setQueryData<Metrics>(['admin-metrics'], (current) => {
      if (!current || current.pendingOrders === actualPending) return current
      return { ...current, pendingOrders: actualPending }
    })
  }, [orders.data, queryClient])

  const updateOrder = useMutation({
    mutationFn: async (input: {
      id: string
      status: OrderStatus
      rejected_reason?: string
    }) => {
      return updateOrderStatus(input.id, {
        status: input.status,
        rejected_reason: input.rejected_reason,
      })
    },
    onSuccess: async () => {
      toast.success('Status pesanan diperbarui')
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin-orders'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-metrics'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-notifications'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-central-products'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-shipment-logs'] }),
      ])
    },
    onError: (error: unknown) => toast.error(getErrorMessage(error)),
  })

  const saveApproval = useMutation({
    mutationFn: async (input: {
      id: string
      admin_note?: string
      items: Array<{ product_id: string; qty_approved: number }>
    }) => {
      return approveOrder(input.id, {
        admin_note: input.admin_note,
        items: input.items,
      })
    },
    onSuccess: async (_data, variables) => {
      dirtyApprovalOrderIds.current.delete(variables.id)
      toast.success('Permintaan disetujui, beralih ke tab Disetujui')
      setActiveOrderCategory('disetujui')
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin-orders'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-metrics'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-notifications'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-central-products'] }),
      ])
    },
    onError: (error: unknown) => toast.error(getErrorMessage(error)),
  })

  const markRead = useMutation({
    mutationFn: (id: string) => markNotificationRead(id),
    onSuccess: (result, id) => {
      const readAt = result.read_at
      queryClient.setQueryData<NotificationFeed>(['admin-notifications'], (current) => current && ({
        ...current,
        data: current.data.map((item) => item.id === id ? { ...item, read_at: readAt } : item),
      }))
    },
    onError: (error: unknown) => toast.error(getErrorMessage(error)),
  })

  const markAllRead = useMutation({
    mutationFn: () => markAllNotificationsRead(),
    onSuccess: (result) => {
      const readAt = result.read_at
      queryClient.setQueryData<NotificationFeed>(['admin-notifications'], (current) => current && ({
        ...current,
        data: current.data.map((item) => item.read_at ? item : { ...item, read_at: readAt }),
      }))
      toast.success('Semua alert berhasil ditandai sudah dibaca')
    },
    onError: (error: unknown) => toast.error(getErrorMessage(error)),
  })

  const partnerNames = useMemo(
    () =>
      Array.from(new Set((stocks.data ?? []).map((item) => item.partner_name))),
    [stocks.data],
  )
  const filteredStocks = useMemo(() => {
    const keyword = deferredSearch.trim().toLowerCase()
    return (stocks.data ?? []).filter((item) => {
      if (partner !== 'semua' && item.partner_name !== partner) return false
      if (status === 'belum_update' && !item.is_stale) return false
      if (
        status !== 'semua' &&
        status !== 'belum_update' &&
        item.status !== status
      )
        return false
      return (
        !keyword ||
        [item.partner_name, item.product_name, item.product_sku].some((value) =>
          value.toLowerCase().includes(keyword),
        )
      )
    })
  }, [partner, deferredSearch, status, stocks.data])
  const unread = useMemo(
    () => (notifications.data?.data ?? []).reduce((count, item) => count + Number(!item.read_at), 0),
    [notifications.data],
  )
  const pendingOrdersCount = useMemo(() => {
    if (orders.data) {
      return orders.data.filter(
        (item) => item.status === 'diproses' || item.status === 'ditunda',
      ).length
    }
    return metrics.data?.pendingOrders ?? 0
  }, [orders.data, metrics.data?.pendingOrders])
  const orderStatusBadges = useMemo(
    () =>
      buildAdminOrderStatusBadges({
        orders: orders.data,
        fallbackPendingCount: metrics.data?.pendingOrders ?? 0,
      }),
    [orders.data, metrics.data?.pendingOrders],
  )

  if (authLoading || !user || user.role !== 'admin') {
    return <SkeletonAdminShell label="Memeriksa akses admin..." />
  }

  const handleOpenNotifications = () => {
    void notifications.refetch()
    setNotificationModalOpen(true)
  }

  const handleLogout = () => {
    void logout()
      .then(() => navigate({ to: '/login' }))
      .catch((error) => toast.error(getErrorMessage(error)))
  }

  return (
    <div
      className={`admin-shell overflow-x-clip text-[var(--ink)] ${
        tab === 'chat'
          ? 'flex h-dvh flex-col overflow-hidden sm:flex-row'
          : 'min-h-screen sm:flex'
      }`}
    >
      {restockAlerts.length > 0 && typeof document !== 'undefined'
        ? createPortal(
            <div
              aria-live="polite"
              aria-relevant="additions"
              aria-label="Notifikasi restock mitra"
              className="admin-modal pointer-events-none fixed top-[max(0.75rem,env(safe-area-inset-top))] right-3 z-[110] flex w-[min(calc(100vw-1.5rem),380px)] flex-col gap-2.5 sm:top-5 sm:right-5"
            >
              {restockAlerts.map((alert) => (
                <div
                  key={alert.id}
                  className="pointer-events-auto flex items-start gap-3 rounded-[var(--r-card)] border border-[var(--border)] bg-[var(--surface)] p-3.5 text-[var(--ink)] shadow-[var(--shadow-modal)] animate-in fade-in slide-in-from-right-4 duration-200"
                >
                  <span className="grid size-10 shrink-0 place-items-center rounded-[var(--r-control)] bg-[var(--warning-soft)] text-[var(--warning)]">
                    <Package className="size-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-[13px] leading-[18px] font-semibold text-[var(--ink)]">
                      {alert.partnerName} mengajukan restock
                    </p>
                    <p className="mt-0.5 text-[12px] leading-[17px] text-[var(--ink-muted)]">
                      <span className="font-medium tabular-nums">{alert.orderNo}</span>
                      <span className="block">
                        {alert.status === 'ditunda' ? 'Pre-order (Ditunda)' : 'Menunggu persetujuan'}
                      </span>
                    </p>
                    <div className="mt-2.5 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          dismissRestockAlert(alert.id)
                          handleViewOrderDetail(alert.orderId, 'menunggu')
                        }}
                        className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-[var(--r-control)] bg-[var(--ink)] px-3.5 text-[12px] font-semibold text-[var(--surface)] transition-opacity hover:opacity-90 sm:min-h-9"
                      >
                        Lihat pesanan
                      </button>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => dismissRestockAlert(alert.id)}
                    aria-label="Tutup notifikasi restock"
                    className="-mr-1.5 -mt-1.5 grid size-11 shrink-0 cursor-pointer place-items-center rounded-full text-[var(--ink-muted)] transition-colors hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] sm:size-9"
                  >
                    <X className="size-4" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>,
            document.body,
          )
        : null}
      <AdminDesktopSidebar
        tab={tab}
        onSelectTab={setTab}
        orderStatusBadges={orderStatusBadges}
        unreadNotifications={unread}
        notificationModalOpen={notificationModalOpen}
        onOpenNotifications={handleOpenNotifications}
        onLogout={handleLogout}
      />

      <div
        className={
          tab === 'chat'
            ? 'flex min-h-0 min-w-0 flex-1 flex-col'
            : 'admin-scroll-main flex min-h-screen min-w-0 flex-1 flex-col overflow-y-auto'
        }
      >
        <main
          className={
            tab === 'chat'
              ? 'flex min-h-0 w-full flex-1 flex-col overflow-hidden p-0 pb-[calc(5.25rem+env(safe-area-inset-bottom))] sm:pb-0'
              : 'min-w-0 flex-1'
          }
        >
          {tab === 'chat' ? (
            <div key="admin-tab-chat" className="page-tab-enter flex min-h-0 flex-1 flex-col">
              <AdminChatRoom
                sessionId={chat ?? null}
                onSelectSession={(id) => {
                  setLastChatId(id)
                  void navigate({ to: '/admin', search: { chat: id } })
                }}
                onSessionStarted={(id) => {
                  setLastChatId(id)
                  void navigate({ to: '/admin', search: { chat: id }, replace: true })
                }}
                onNewSession={() => {
                  setLastChatId(null)
                  void navigate({ to: '/admin', search: { chat: undefined }, replace: true })
                }}
                onQuickNav={(action) => {
                  if (action.target === 'orders') {
                    setTab('orders')
                  } else if (action.target === 'delivery') {
                    setActiveOrderCategory('dalam_pengiriman')
                    setTab('orders')
                  } else if (action.target === 'branches') {
                    handleNavigateToStock(action.partner_name)
                  } else if (action.target === 'warehouse') {
                    setTab('stocks')
                  } else if (action.target === 'logs') {
                    setTab('data-science')
                  } else if (action.target === 'insights') {
                    setTab('ai-insights')
                  }
                }}
              />
            </div>
          ) : (
            <PageShell key={tab} className="page-tab-enter">
          {tab === 'stocks' ? (
            <PageHeader
              title="Stok cabang"
              actions={
                <CurrencyToggle
                  currency={displayCurrency}
                  onChange={setDisplayCurrency}
                  usdRate={usdRate}
                />
              }
            />
          ) : null}

          {tab === 'stocks' && finance.isLoading ? (
            <section aria-label="Memuat ringkasan penjualan">
              <SkeletonKpiGrid count={3} label="Memuat ringkasan penjualan..." />
            </section>
          ) : null}

          {tab === 'stocks' && finance.data ? (
            <section aria-label="Estimasi penjualan titip jual">
              <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-3 sm:gap-4">
                <StatCard
                  label="Penjualan hari ini"
                  onClick={() => setDailyHistoryOpen(true)}
                  cornerAction={
                    <span className="inline-flex items-center gap-1 text-[12px] leading-[16px] font-semibold text-[var(--brand)]">
                      Detail harian <ArrowRight className="size-3.5" aria-hidden="true" />
                    </span>
                  }
                  value={
                    <CountUpCurrency
                      value={Number(finance.data.sales_estimate_today)}
                      currency={displayCurrency}
                      usdRate={usdRate}
                    />
                  }
                  trailingVisual={(() => {
                    const daysChrono = dailyHistory.data ? [...dailyHistory.data.days].reverse() : []
                    const values = daysChrono.map((d) => Number(d.gross))
                    const todayIdx = daysChrono.findIndex((d) => d.is_today)
                    return (
                      <SalesSparkline
                        values={values}
                        highlightIndex={todayIdx >= 0 ? todayIdx : undefined}
                        ariaLabel="Tren penjualan harian minggu ini"
                      />
                    )
                  })()}
                  helper={
                    <>
                      <span className="tabular-nums">
                        {finance.data.stock_outflow_units_today.toLocaleString('id-ID')} pcs keluar
                      </span>
                      <span>WIB</span>
                    </>
                  }
                />

                {(() => {
                  const weekProgress = getWeekProgressInfo(
                    finance.data.current_week_start_date,
                    finance.data.current_week_end_date,
                    finance.data.today_day,
                  )
                  const weeklyValues = weeklyHistory.data
                    ? weeklyHistory.data.weeks.map((w) => Number(w.gross))
                    : []
                  const currentWeekIdx = weeklyHistory.data
                    ? weeklyHistory.data.weeks.findIndex((w) => w.is_current)
                    : -1
                  return (
                    <StatCard
                      label={`Minggu ${finance.data.current_week}`}
                      onClick={() => setWeeklyHistoryOpen(true)}
                      cornerAction={
                        <span className="inline-flex items-center gap-1 text-[12px] leading-[16px] font-semibold text-[var(--brand)]">
                          Riwayat <ArrowRight className="size-3.5" aria-hidden="true" />
                        </span>
                      }
                      value={
                        <CountUpCurrency
                          value={Number(finance.data.sales_estimate_current_week)}
                          currency={displayCurrency}
                          usdRate={usdRate}
                        />
                      }
                      trailingVisual={
                        <SalesSparkline
                          values={weeklyValues}
                          highlightIndex={currentWeekIdx >= 0 ? currentWeekIdx : undefined}
                          ariaLabel="Tren penjualan mingguan bulan ini"
                        />
                      }
                      helper={
                        <>
                          <span className="truncate tabular-nums">
                            {finance.data.stock_outflow_units_current_week.toLocaleString('id-ID')} pcs · Tgl {weekProgress.elapsedRangeLabel}
                          </span>
                          <span className="shrink-0 tabular-nums">
                            Hari {weekProgress.dayInWeek}/{weekProgress.totalDays}
                          </span>
                        </>
                      }
                    />
                  )
                })()}

                <StatCard
                  label="Estimasi 30 hari"
                  onClick={() => setMonthlyHistoryOpen(true)}
                  cornerAction={
                    <span className="inline-flex items-center gap-1 text-[12px] leading-[16px] font-semibold text-[var(--brand)]">
                      Detail bulanan <ArrowRight className="size-3.5" aria-hidden="true" />
                    </span>
                  }
                  value={
                    <CountUpCurrency
                      value={Number(finance.data.sales_estimate_30d)}
                      currency={displayCurrency}
                      usdRate={usdRate}
                    />
                  }
                  trailingVisual={(() => {
                    const monthlyValues = monthlyHistory.data
                      ? monthlyHistory.data.months.map((m) => Number(m.gross))
                      : []
                    const currentMonthIdx = monthlyHistory.data
                      ? monthlyHistory.data.months.findIndex((m) => m.is_current)
                      : -1
                    return (
                      <SalesSparkline
                        values={monthlyValues}
                        highlightIndex={currentMonthIdx >= 0 ? currentMonthIdx : undefined}
                        ariaLabel="Tren penjualan bulanan 12 bulan"
                      />
                    )
                  })()}
                  helper="Estimasi dalam 30 hari terakhir"
                />
              </div>
            </section>
          ) : null}
          <DailySalesHistoryModal
            open={dailyHistoryOpen}
            onOpenChange={setDailyHistoryOpen}
            data={dailyHistory.data}
            loading={dailyHistory.isLoading}
            error={dailyHistory.error}
            onRetry={() => void dailyHistory.refetch()}
            displayCurrency={displayCurrency}
            usdRate={usdRate}
          />
          <WeeklySalesHistoryModal
            open={weeklyHistoryOpen}
            onOpenChange={(open) => { setWeeklyHistoryOpen(open); if (!open) setWeeklyHistoryMonth(null) }}
            data={weeklyHistory.data}
            loading={weeklyHistory.isLoading}
            error={weeklyHistory.error}
            month={weeklyHistoryMonth}
            onMonthChange={setWeeklyHistoryMonth}
            onRetry={() => void weeklyHistory.refetch()}
            displayCurrency={displayCurrency}
            usdRate={usdRate}
          />
          <MonthlySalesHistoryModal
            open={monthlyHistoryOpen}
            onOpenChange={(open) => { setMonthlyHistoryOpen(open); if (!open) setMonthlyHistoryYear(null) }}
            data={monthlyHistory.data}
            loading={monthlyHistory.isLoading}
            error={monthlyHistory.error}
            year={monthlyHistoryYear}
            onYearChange={setMonthlyHistoryYear}
            onRetry={() => void monthlyHistory.refetch()}
            displayCurrency={displayCurrency}
            usdRate={usdRate}
          />
          {tab === 'stocks' && finance.isError ? (
            <AdminErrorState message={getErrorMessage(finance.error)} onRetry={() => void finance.refetch()} />
          ) : null}
          {tab === 'stocks' ? (
            <section
              aria-labelledby="summary-title"
              className="rounded-[var(--r-card)] border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-card)] sm:p-6"
            >
              <SectionHeader
                title="Kondisi Operasional Seluruh Cabang"
                titleId="summary-title"
              />
              {metrics.isError ? (
                <AdminErrorState message={getErrorMessage(metrics.error)} onRetry={() => void metrics.refetch()} />
              ) : (
                <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-3 sm:gap-4">
                  <StatCard
                    label="Cabang mitra"
                    value={metrics.data ? metrics.data.totalBranches.toLocaleString('id-ID') : '–'}
                    helper="Cabang terdaftar"
                    icon={<Building2 className="size-4" />}
                  />
                  <StatCard
                    label="Cabang kritis"
                    value={metrics.data ? metrics.data.criticalBranches.toLocaleString('id-ID') : '–'}
                    helper={`${metrics.data?.criticalItemsCount ?? 0} produk perlu perhatian`}
                    icon={<AlertOctagon className="size-4" />}
                    tone={metrics.data?.criticalBranches ? 'danger' : 'default'}
                  />
                  <StatCard
                    label="Perlu persetujuan"
                    value={pendingOrdersCount.toLocaleString('id-ID')}
                    helper="Pesanan menunggu keputusan"
                    icon={<ClipboardCheck className="size-4" />}
                  />
                </div>
              )}
            </section>
          ) : null}

          {tab === 'stocks' || tab === 'recalls' ? (
            <StockPanel
              mode={tab === 'recalls' ? 'recalls' : 'stocks'}
              query={stocks}
              centralProductsQuery={centralProducts}
              rows={filteredStocks}
              financeQuery={finance}
              search={search}
              partner={partner}
              status={status}
              partnerNames={partnerNames}
              onSearch={setSearch}
              onPartner={setPartner}
              onStatus={setStatus}
              displayCurrency={displayCurrency}
              onCurrencyChange={setDisplayCurrency}
              usdRate={usdRate}
            />
          ) : null}
          {tab === 'orders' ? (
            <OrderPanel
              query={orders}
              stocks={stocks.data}
              approved={approved}
              adminNotes={adminNotes}
              onAdminNoteChange={(orderId, note) => {
                dirtyApprovalOrderIds.current.add(orderId)
                setAdminNotes((current) => ({
                  ...current,
                  [orderId]: note,
                }))
              }}
              pending={updateOrder.isPending || saveApproval.isPending}
              onApprovedChange={(orderId, productId, qty) => {
                dirtyApprovalOrderIds.current.add(orderId)
                setApproved((current) => ({
                  ...current,
                  [orderId]: {
                    ...current[orderId],
                    [productId]: Math.max(0, qty),
                  },
                }))
              }}
              onApprove={(order) =>
                saveApproval.mutateAsync({
                  id: order.id,
                  admin_note: adminNotes[order.id]?.trim() || undefined,
                  items: order.items.map((item) => ({
                    product_id: item.product_id,
                    qty_approved:
                      approved[order.id]?.[item.product_id] ??
                      item.qty_approved ??
                      item.qty_requested,
                  })),
                })
              }
              onReject={(id, reason) =>
                updateOrder.mutateAsync({
                  id,
                  status: 'ditolak',
                  rejected_reason: reason,
                })
              }
              onShip={(id) =>
                updateOrder.mutateAsync({ id, status: 'dalam_pengiriman' })
              }
              onPack={(id) =>
                updateOrder.mutateAsync({ id, status: 'dipacking' })
              }
              selectedOrderId={selectedOrderId}
              onSelectOrder={setSelectedOrderId}
              activeCategory={activeOrderCategory}
              onActiveCategoryChange={handleSelectOrderCategory}
            />
          ) : null}
          {tab === 'partners' ? <PartnerManagementPanel /> : null}
          {tab === 'data-science' ? (
            <DataSciencePanel
              summary={weeklySummary.data}
              summaryLoading={weeklySummary.isLoading}
              summaryError={weeklySummary.error}
              logPartners={logPartners.data ?? []}
              logPartnersLoading={logPartners.isLoading}
              logPartnersError={logPartners.error}
              totalPartners={metrics.data?.totalBranches ?? 0}
              logDataRange={logDataRange}
              onChangeLogDataRange={setLogDataRange}
              onRetry={() => {
                void weeklySummary.refetch()
                void logPartners.refetch()
              }}
              onExport={() => void exportRawLogs()}
              onAnalysisCreated={(runId) => {
                setRequestedAnalysisRunId(runId)
                setTab('ai-insights')
              }}
            />
          ) : null}
          {tab === 'ai-insights' ? (
            <AIInsightsPanel
              data={aiInsights.data}
              loading={aiInsights.isLoading}
              error={aiInsights.error}
              requestedRunId={requestedAnalysisRunId}
              selectedRunId={selectedInsightsRunId}
              onSelectRunId={setSelectedInsightsRunId}
              onRetry={() => {
                void aiInsights.refetch()
                void queryClient.invalidateQueries({ queryKey: ['admin-weekly-summary', selectedInsightsRunId ?? 'active'] })
              }}
            />
          ) : null}
            </PageShell>
          )}
        </main>
      </div>

      <AdminMobileBottomNav
        tab={tab}
        onSelectTab={setTab}
        orderStatusBadges={orderStatusBadges}
        unreadNotifications={unread}
        notificationModalOpen={notificationModalOpen}
        onOpenNotifications={handleOpenNotifications}
        onLogout={handleLogout}
      />

      <NotificationModal
        open={notificationModalOpen}
        onOpenChange={setNotificationModalOpen}
        query={notifications}
        marking={markRead.isPending}
        isMarkingAll={markAllRead.isPending}
        onRead={(id) => markRead.mutate(id)}
        onReadAll={() => markAllRead.mutate()}
        onViewOrderDetail={handleViewOrderDetail}
        onNavigateToStock={handleNavigateToStock}
      />
    </div>
  )
}

function wibMonthKey(): string {
  const now = new Date(Date.now() + 7 * 60 * 60 * 1000)
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`
}

function shiftMonthKey(key: string, delta: number): string {
  const [year, month] = key.split('-').map(Number)
  const shifted = new Date(Date.UTC(year, month - 1 + delta, 1))
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}`
}

function DailySalesHistoryModal({
  open,
  onOpenChange,
  data,
  loading,
  error,
  onRetry,
  displayCurrency = 'IDR',
  usdRate = DEFAULT_USD_IDR_RATE,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  data?: FinanceDailyHistory
  loading: boolean
  error: Error | null
  onRetry: () => void
  displayCurrency?: DisplayCurrency
  usdRate?: number
}) {
  const currency = (value: string | number) =>
    formatMoney(Number(value), displayCurrency, usdRate)

  const startDay = data ? Number(data.start_date.slice(8)) : null
  const endDay = data ? Number(data.end_date.slice(8)) : null

  const chartPoints = useMemo<SalesAreaChartPoint[]>(() => {
    if (!data) return []
    const [year, monthNumber] = data.month.split('-').map(Number)
    const sDay = Number(data.start_date.slice(8))
    const eDay = Number(data.end_date.slice(8))
    const byDate = new Map(data.days.map((d) => [d.date, d]))
    const shortWeekdayFmt = new Intl.DateTimeFormat('id-ID', { weekday: 'short', timeZone: 'UTC' })
    const fullDayFmt = new Intl.DateTimeFormat('id-ID', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' })

    const list: SalesAreaChartPoint[] = []
    for (let day = sDay; day <= eDay; day += 1) {
      const dateStr = `${data.month}-${String(day).padStart(2, '0')}`
      const entry = byDate.get(dateStr)
      const refDate = new Date(Date.UTC(year, monthNumber - 1, day))
      const shortWeekday = shortWeekdayFmt.format(refDate).replace(/\.$/, '')
      list.push({
        id: dateStr,
        shortLabel: shortWeekday,
        fullLabel: entry?.day_label ?? fullDayFmt.format(refDate),
        value: Number(entry?.gross ?? 0),
        units: entry?.units ?? 0,
        partnerCount: entry?.partner_count ?? 0,
        isCurrent: entry?.is_today ?? false,
        isFuture: day > data.today_day,
      })
    }
    return list
  }, [data])

  return (
    <AdminModal
      open={open}
      onOpenChange={onOpenChange}
      maxWidthClass="sm:max-w-xl"
      closeLabel="Tutup rincian harian"
      title="Penjualan harian"
      description={
        data
          ? `Minggu ke-${data.week} (${startDay}–${endDay} ${data.month_label}) · Hari ${data.day_in_week} dari ${data.total_days_in_week}`
          : 'Rincian estimasi penjualan harian pada minggu berjalan.'
      }
    >
      <div className="space-y-4">
        {loading ? (
          <AdminSkeleton label="Memuat rincian harian..." rows={3} />
        ) : error ? (
          <AdminErrorState message={getErrorMessage(error)} onRetry={onRetry} />
        ) : data ? (
          <>
            <div className="flex items-baseline justify-between gap-3 rounded-[var(--r-control)] border border-[var(--border)] bg-[var(--surface-muted)] px-4 py-3">
              <div>
                <p className="text-xs font-medium text-[var(--ink-muted)]">
                  Total Minggu {data.week} (Hari 1–{data.day_in_week})
                </p>
                <strong className="mt-0.5 block text-xl font-bold tabular-nums text-[var(--ink)]">
                  {currency(data.total_gross)}
                </strong>
              </div>
              <span className="shrink-0 text-xs font-semibold tabular-nums text-[var(--ink-muted)]">
                {data.total_units.toLocaleString('id-ID')} pcs
              </span>
            </div>

            <SalesAreaChart
              points={chartPoints}
              ariaLabel={`Grafik penjualan harian Minggu ${data.week} ${data.month_label}`}
              currency={displayCurrency}
              usdRate={usdRate}
            />

            <ul className="divide-y divide-[var(--border)] overflow-hidden rounded-[var(--r-card)] border border-[var(--border)] bg-[var(--surface)]">
              {data.days.map((day) => (
                <li
                  key={day.date}
                  className={`px-4 py-3 ${day.is_today ? 'bg-[var(--surface-muted)]/70' : ''}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="text-xs font-semibold text-[var(--ink)]">
                        Hari {day.day_in_week}
                      </span>
                      <span className="truncate text-xs text-[var(--ink-muted)]">
                        {day.day_label}
                      </span>
                    </div>
                    {day.is_today ? (
                      <StatusBadge tone="neutral" hideDot>
                        Hari ini
                      </StatusBadge>
                    ) : null}
                  </div>
                  <div className="mt-1 flex items-baseline justify-between gap-3">
                    <strong className="text-base font-bold tabular-nums text-[var(--ink)]">
                      {currency(day.gross)}
                    </strong>
                    <span className="shrink-0 text-xs tabular-nums text-[var(--ink-muted)]">
                      {day.units.toLocaleString('id-ID')} pcs · {day.partner_count} mitra
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </div>
    </AdminModal>
  )
}

function WeeklySalesHistoryModal({
  open,
  onOpenChange,
  data,
  loading,
  error,
  month,
  onMonthChange,
  onRetry,
  displayCurrency = 'IDR',
  usdRate = DEFAULT_USD_IDR_RATE,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  data?: FinanceWeeklyHistory
  loading: boolean
  error: Error | null
  month: string | null
  onMonthChange: (month: string | null) => void
  onRetry: () => void
  displayCurrency?: DisplayCurrency
  usdRate?: number
}) {
  const baseMonth = data?.month ?? month ?? wibMonthKey()
  const currency = (value: string | number) =>
    formatMoney(Number(value), displayCurrency, usdRate)

  const chartPoints = useMemo<SalesAreaChartPoint[]>(() => {
    if (!data) return []
    return data.weeks.map((week) => ({
      id: `week-${week.week}`,
      shortLabel: `M${week.week}`,
      fullLabel: `Minggu ${week.week} (${formatWeekCalendarRange(week.start_date, week.end_date)})`,
      value: Number(week.gross),
      units: week.units,
      partnerCount: week.partner_count,
      isCurrent: week.is_current,
      isFuture: week.is_future,
    }))
  }, [data])

  return (
    <AdminModal
      open={open}
      onOpenChange={onOpenChange}
      maxWidthClass="sm:max-w-xl"
      closeLabel="Tutup riwayat mingguan"
      title="Penjualan Mingguan"
      description="Estimasi Penjualan Per Minggu."
    >
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <AdminButton
            variant="outline"
            size="sm"
            onClick={() => onMonthChange(shiftMonthKey(baseMonth, -1))}
            aria-label="Bulan sebelumnya"
          >
            <ChevronLeft className="size-4" aria-hidden="true" />
            <span className="hidden sm:inline">Sebelumnya</span>
          </AdminButton>
          <span className="text-sm font-semibold text-[var(--ink)]">
            {data?.month_label ?? baseMonth}
          </span>
          <AdminButton
            variant="outline"
            size="sm"
            onClick={() => onMonthChange(shiftMonthKey(baseMonth, 1))}
            aria-label="Bulan berikutnya"
          >
            <span className="hidden sm:inline">Berikutnya</span>
            <ChevronRight className="size-4" aria-hidden="true" />
          </AdminButton>
        </div>

        {loading ? (
          <AdminSkeleton label="Memuat riwayat mingguan..." rows={3} />
        ) : error ? (
          <AdminErrorState message={getErrorMessage(error)} onRetry={onRetry} />
        ) : data ? (
          <>
            <div className="flex items-baseline justify-between gap-3 rounded-[var(--r-control)] border border-[var(--border)] bg-[var(--surface-muted)] px-4 py-3">
              <div>
                <p className="text-xs font-medium text-[var(--ink-muted)]">
                  {data.is_current_month ? 'Total bulan berjalan' : 'Total bulan'}
                </p>
                <strong className="mt-0.5 block text-xl font-bold tabular-nums text-[var(--ink)]">
                  {currency(data.total_gross)}
                </strong>
              </div>
              <span className="shrink-0 text-xs font-semibold tabular-nums text-[var(--ink-muted)]">
                {data.total_units.toLocaleString('id-ID')} pcs
              </span>
            </div>

            <SalesAreaChart
              points={chartPoints}
              ariaLabel={`Grafik penjualan mingguan ${data.month_label}`}
              currency={displayCurrency}
              usdRate={usdRate}
            />

            <ul className="divide-y divide-[var(--border)] overflow-hidden rounded-[var(--r-card)] border border-[var(--border)] bg-[var(--surface)]">
              {data.weeks.map((week) => {
                const weekProgress = week.is_current
                  ? getWeekProgressInfo(week.start_date, week.end_date, data.today_day)
                  : null
                return (
                  <li
                    key={week.week}
                    className={`px-4 py-3 ${week.is_current ? 'bg-[var(--surface-muted)]/70' : ''} ${week.is_future ? 'opacity-50' : ''}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="text-xs font-semibold text-[var(--ink)]">
                          Minggu {week.week}
                        </span>
                        <span className="text-xs tabular-nums text-[var(--ink-muted)]">
                          {formatWeekCalendarRange(week.start_date, week.end_date)}
                        </span>
                      </div>
                      {weekProgress ? (
                        <StatusBadge tone="neutral" hideDot>
                          Hari {weekProgress.dayInWeek}/{weekProgress.totalDays}
                        </StatusBadge>
                      ) : null}
                    </div>
                    <div className="mt-1 flex items-baseline justify-between gap-3">
                      <strong className="text-base font-bold tabular-nums text-[var(--ink)]">
                        {currency(week.gross)}
                      </strong>
                      <span className="shrink-0 text-xs tabular-nums text-[var(--ink-muted)]">
                        {week.units.toLocaleString('id-ID')} pcs · {week.partner_count} mitra
                      </span>
                    </div>
                  </li>
                )
              })}
            </ul>
          </>
        ) : null}
      </div>
    </AdminModal>
  )
}

function MonthlySalesHistoryModal({
  open,
  onOpenChange,
  data,
  loading,
  error,
  year,
  onYearChange,
  onRetry,
  displayCurrency = 'IDR',
  usdRate = DEFAULT_USD_IDR_RATE,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  data?: FinanceMonthlyHistory
  loading: boolean
  error: Error | null
  year: number | null
  onYearChange: (year: number | null) => void
  onRetry: () => void
  displayCurrency?: DisplayCurrency
  usdRate?: number
}) {
  const currentWibYear = new Date(Date.now() + 7 * 60 * 60 * 1000).getUTCFullYear()
  const baseYear = data?.year ?? year ?? currentWibYear
  const currency = (value: string | number) =>
    formatMoney(Number(value), displayCurrency, usdRate)

  const chartPoints = useMemo<SalesAreaChartPoint[]>(() => {
    if (!data) return []
    return data.months.map((m) => ({
      id: m.month,
      shortLabel: m.short_label,
      fullLabel: `${m.month_label} ${data.year}`,
      value: Number(m.gross),
      units: m.units,
      partnerCount: m.partner_count,
      isCurrent: m.is_current,
      isFuture: m.is_future,
    }))
  }, [data])

  return (
    <AdminModal
      open={open}
      onOpenChange={onOpenChange}
      maxWidthClass="sm:max-w-xl"
      closeLabel="Tutup riwayat bulanan"
      title="Penjualan bulanan"
      description="Total omzet estimasi penjualan 12 Bulan."
    >
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <AdminButton
            variant="outline"
            size="sm"
            onClick={() => onYearChange(baseYear - 1)}
            aria-label="Tahun sebelumnya"
          >
            <ChevronLeft className="size-4" aria-hidden="true" />
            <span className="hidden sm:inline">Sebelumnya</span>
          </AdminButton>
          <span className="text-sm font-semibold tabular-nums text-[var(--ink)]">
            Tahun {baseYear}
          </span>
          <AdminButton
            variant="outline"
            size="sm"
            onClick={() => onYearChange(baseYear + 1)}
            aria-label="Tahun berikutnya"
          >
            <span className="hidden sm:inline">Berikutnya</span>
            <ChevronRight className="size-4" aria-hidden="true" />
          </AdminButton>
        </div>

        {loading ? (
          <AdminSkeleton label="Memuat riwayat bulanan..." rows={4} />
        ) : error ? (
          <AdminErrorState message={getErrorMessage(error)} onRetry={onRetry} />
        ) : data ? (
          <>
            <div className="flex items-baseline justify-between gap-3 rounded-[var(--r-control)] border border-[var(--border)] bg-[var(--surface-muted)] px-4 py-3">
              <div>
                <p className="text-xs font-medium text-[var(--ink-muted)]">
                  Total tahun {data.year}
                </p>
                <strong className="mt-0.5 block text-xl font-bold tabular-nums text-[var(--ink)]">
                  {currency(data.total_gross)}
                </strong>
              </div>
              <span className="shrink-0 text-xs font-semibold tabular-nums text-[var(--ink-muted)]">
                {data.total_units.toLocaleString('id-ID')} pcs
              </span>
            </div>

            <SalesAreaChart
              points={chartPoints}
              ariaLabel={`Grafik penjualan bulanan tahun ${data.year}`}
              currency={displayCurrency}
              usdRate={usdRate}
            />

            <ul className="divide-y divide-[var(--border)] overflow-hidden rounded-[var(--r-card)] border border-[var(--border)] bg-[var(--surface)]">
              {data.months.map((m) => (
                <li
                  key={m.month}
                  className={`px-4 py-3 ${m.is_current ? 'bg-[var(--surface-muted)]/70' : ''} ${m.is_future ? 'opacity-50' : ''}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--ink)]">
                      {m.month_label}
                    </span>
                    {m.is_current ? (
                      <StatusBadge tone="neutral" hideDot>
                        Bulan ini
                      </StatusBadge>
                    ) : null}
                  </div>
                  <div className="mt-1 flex items-baseline justify-between gap-3">
                    <strong className="text-base font-bold tabular-nums text-[var(--ink)]">
                      {currency(m.gross)}
                    </strong>
                    <span className="shrink-0 text-xs tabular-nums text-[var(--ink-muted)]">
                      {m.units.toLocaleString('id-ID')} pcs · {m.partner_count} mitra
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </div>
    </AdminModal>
  )
}

const emptyPartnerForm = {
  name: '',
  type: 'hotel' as PartnerType,
  type_other: '',
  address: '',
  pic_name: '',
  phone: '',
  username: '',
  password: '',
  ...emptyRegion,
}

function PartnerManagementPanel() {
  const queryClient = useQueryClient()
  const [formOpen, setFormOpen] = useState(false)
  const [editingPartner, setEditingPartner] = useState<ManagedPartner | null>(null)
  const [selectedDetailPartner, setSelectedDetailPartner] = useState<ManagedPartner | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const deferredPartnerSearch = useDeferredValue(searchQuery)
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState<string>('all')
  const [visiblePartners, setVisiblePartners] = useState(30)
  const [form, setForm] = useState(emptyPartnerForm)
  const [partnerToDelete, setPartnerToDelete] = useState<ManagedPartner | null>(null)

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery)
    }, 300)
    return () => clearTimeout(timer)
  }, [searchQuery])

  useEffect(() => {
    setVisiblePartners(30)
  }, [searchQuery, typeFilter])

  const partnersQuery = useQuery<{
    data: ManagedPartner[]
    pagination?: { page: number; limit: number; total: number; totalPages: number }
  }>({
    queryKey: ['admin-partners', debouncedSearch, typeFilter],
    queryFn: () => {
      return getPartners({
        search: debouncedSearch.trim() || undefined,
        type: typeFilter && typeFilter !== 'all' ? typeFilter : undefined,
        limit: 200,
      })
    },
    placeholderData: keepPreviousData,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  })
  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['admin-partners'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-metrics'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-stocks'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-orders'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-notifications'] }),
    ])
  }
  const savePartner = useMutation({
    mutationFn: () => editingPartner
      ? apiUpdatePartner(editingPartner.id, {
          name: form.name,
          type: form.type,
          type_other: form.type === 'lainnya' ? form.type_other.trim() : '',
          address: form.address,
          pic_name: form.pic_name,
          phone: form.phone,
          province_code: form.province_code,
          regency_code: form.regency_code,
          district_code: form.district_code,
          village_code: form.village_code,
        })
      : apiCreatePartner(form),
    onSuccess: async () => {
      setFormOpen(false)
      setForm(emptyPartnerForm)
      toast.success(editingPartner ? 'Profil mitra diperbarui' : 'Mitra baru dan akun login berhasil dibuat')
      setEditingPartner(null)
      await refresh()
    },
    onError: (error: unknown) => toast.error(getErrorMessage(error)),
  })

  const [selectedPartnerIds, setSelectedPartnerIds] = useState<Set<string>>(new Set())
  const [bulkDeleteDialogOpen, setBulkDeleteDialogOpen] = useState(false)

  const deletePartner = useMutation({
    mutationFn: (id: string) => apiDeletePartner(id),
    onSuccess: async (_, id) => {
      setPartnerToDelete(null)
      setSelectedPartnerIds((prev) => {
        const next = new Set(prev)
        next.delete(id)
        return next
      })
      toast.success('Mitra dinonaktifkan; riwayat transaksi tetap tersimpan')
      await refresh()
    },
    onError: (error: unknown) => toast.error(getErrorMessage(error)),
  })

  const deleteBulkPartners = useMutation({
    mutationFn: (ids: string[]) => bulkDeletePartners(ids),
    onSuccess: async (_, ids) => {
      setBulkDeleteDialogOpen(false)
      setSelectedPartnerIds(new Set())
      toast.success(`${ids.length} mitra dinonaktifkan`)
      await refresh()
    },
    onError: (error: unknown) => toast.error(getErrorMessage(error)),
  })

  const fieldClass = 'min-h-11 w-full rounded-md border border-line bg-surface px-3 text-sm text-ink-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-700'
  const labelClass = 'mb-1.5 block text-sm font-semibold text-ink-900'
  const openCreate = () => { setEditingPartner(null); setForm(emptyPartnerForm); setFormOpen(true) }
  const openEdit = (partner: ManagedPartner) => {
    setEditingPartner(partner)
    setForm({
      name: partner.name, type: partner.type, type_other: partner.type_other ?? '', address: partner.address ?? '',
      pic_name: partner.pic_name ?? '', phone: partner.pic_phone ?? '',
      username: partner.username ?? '', password: '',
      province_code: partner.province_code ?? '', regency_code: partner.regency_code ?? '',
      district_code: partner.district_code ?? '', village_code: partner.village_code ?? '',
    })
    setFormOpen(true)
  }

  const allPartners = partnersQuery.data?.data ?? []
  const filteredPartners = useMemo(() => {
    const q = deferredPartnerSearch.trim().toLowerCase()
    return allPartners.filter((p) => {
      const matchesSearch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        (p.pic_name && p.pic_name.toLowerCase().includes(q)) ||
        (p.pic_phone && p.pic_phone.includes(q)) ||
        (p.username && p.username.toLowerCase().includes(q)) ||
        (p.address && p.address.toLowerCase().includes(q)) ||
        (p.type_other && p.type_other.toLowerCase().includes(q)) ||
        (p.village_name && p.village_name.toLowerCase().includes(q)) ||
        (p.district_name && p.district_name.toLowerCase().includes(q)) ||
        (p.regency_name && p.regency_name.toLowerCase().includes(q)) ||
        (p.province_name && p.province_name.toLowerCase().includes(q))

      const matchesType = typeFilter === 'all' || p.type === typeFilter
      return matchesSearch && matchesType
    })
  }, [allPartners, deferredPartnerSearch, typeFilter])

  const toggleSelectPartner = (id: string) => {
    setSelectedPartnerIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }
      return next
    })
  }

  const isAllFilteredSelected =
    filteredPartners.length > 0 &&
    filteredPartners.every((p) => selectedPartnerIds.has(p.id))

  const isSomeFilteredSelected =
    filteredPartners.some((p) => selectedPartnerIds.has(p.id)) &&
    !isAllFilteredSelected

  const toggleSelectAllFiltered = () => {
    if (isAllFilteredSelected) {
      setSelectedPartnerIds((prev) => {
        const next = new Set(prev)
        for (const p of filteredPartners) {
          next.delete(p.id)
        }
        return next
      })
    } else {
      setSelectedPartnerIds((prev) => {
        const next = new Set(prev)
        for (const p of filteredPartners) {
          next.add(p.id)
        }
        return next
      })
    }
  }

  const selectedPartnersList = useMemo(() => {
    return allPartners.filter((p) => selectedPartnerIds.has(p.id))
  }, [allPartners, selectedPartnerIds])

  return (
    <section aria-labelledby="partner-management-title" className="space-y-5">
      <PageHeader
        title="Mitra"
        titleId="partner-management-title"
        description="Kelola cabang dan akun masuk portal mitra."
        count={allPartners.length ? `${allPartners.length} cabang` : undefined}
        actions={
          <AdminButton variant="primary" size="md" onClick={openCreate}>
            <Plus className="size-4" aria-hidden="true" />
            <span>Tambah mitra</span>
          </AdminButton>
        }
      />

      {/* Filter & Pencarian dalam satu kartu */}
      <SurfaceCard className="flex flex-col gap-3 !p-3.5 sm:flex-row sm:items-center sm:justify-between sm:!p-4">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--ink-muted)]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari nama mitra, PIC, telepon, wilayah..."
            className={`${uiAdminInputClass} pl-9 pr-10`}
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-1 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-[var(--r-control)] text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] cursor-pointer"
              aria-label="Hapus pencarian"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className={`${uiAdminSelectClass} w-full sm:w-auto`}
            aria-label="Filter jenis mitra"
          >
            <option value="all">Semua jenis ({allPartners.length})</option>
            <option value="hotel">Hotel</option>
            <option value="restoran">Restoran</option>
            <option value="kafe">Kafe</option>
            <option value="minimarket">Minimarket</option>
            <option value="lainnya">Lainnya</option>
          </select>
        </div>
      </SurfaceCard>

      {partnersQuery.isLoading ? <AdminSkeleton label="Memuat daftar mitra..." rows={5} /> : null}
      {partnersQuery.isError ? <AdminErrorState message={getErrorMessage(partnersQuery.error)} onRetry={() => void partnersQuery.refetch()} /> : null}
      {allPartners.length === 0 && !partnersQuery.isLoading ? (
        <AdminEmptyState
          icon={<Building2 className="size-5" />}
          title="Belum ada mitra"
          description="Tambahkan mitra pertama untuk membuat akun portal cabang."
          action={
            <AdminButton variant="primary" size="md" onClick={openCreate}>
              <Plus className="size-4" aria-hidden="true" />
              <span>Tambah mitra</span>
            </AdminButton>
          }
        />
      ) : null}

      {filteredPartners.length === 0 && allPartners.length > 0 ? (
        <AdminEmptyState
          icon={<Search className="size-5" />}
          title="Tidak ada mitra yang cocok dengan filter"
          description="Coba ubah kata kunci pencarian atau jenis usaha."
          action={
            <AdminButton
              variant="outline"
              size="md"
              onClick={() => {
                setSearchQuery('')
                setTypeFilter('all')
              }}
            >
              Reset filter
            </AdminButton>
          }
        />
      ) : null}

      {/* Bar Pilih Semua */}
      {filteredPartners.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--r-control)] border border-[var(--border)] bg-[var(--surface-muted)] px-4 py-2.5">
          <label className="inline-flex cursor-pointer items-center gap-2.5 text-[13px] font-semibold text-[var(--ink)] select-none">
            <input
              type="checkbox"
              ref={(el) => {
                if (el) el.indeterminate = isSomeFilteredSelected
              }}
              checked={isAllFilteredSelected}
              onChange={toggleSelectAllFiltered}
              className="admin-checkbox"
            />
            <span>
              {isAllFilteredSelected
                ? `Semua ${filteredPartners.length} mitra terpilih`
                : selectedPartnerIds.size > 0
                  ? `${selectedPartnerIds.size} dari ${filteredPartners.length} mitra terpilih`
                  : `Pilih semua (${filteredPartners.length})`}
            </span>
          </label>
          {selectedPartnerIds.size > 0 ? (
            <button
              type="button"
              onClick={() => setSelectedPartnerIds(new Set())}
              className="text-xs font-semibold text-[var(--brand)] hover:underline cursor-pointer"
            >
              Batalkan pilihan
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Daftar Mitra (ringkas: hanya informasi inti, klik baris untuk detail & aksi) */}
      <div className="space-y-2">
        {filteredPartners.slice(0, visiblePartners).map((partner) => {
          const isSelected = selectedPartnerIds.has(partner.id)
          const locationShort =
            partner.regency_name ||
            partner.district_name ||
            partner.province_name ||
            ''
          const partnerTypeDisplay =
            partner.type === 'lainnya'
              ? partner.type_other || 'Lainnya'
              : partner.type.charAt(0).toUpperCase() + partner.type.slice(1)
          const subLine = [partnerTypeDisplay, locationShort || partner.pic_name]
            .filter(Boolean)
            .join(' · ')

          return (
            <article
              key={partner.id}
              className={`flex items-center gap-3 rounded-[var(--r-card)] border bg-[var(--surface)] px-3.5 py-3 shadow-[var(--shadow-card)] transition-colors duration-150 sm:px-4 ${
                isSelected
                  ? 'border-[var(--brand)] bg-[var(--brand-soft)]/25'
                  : 'border-[var(--border)] hover:bg-[var(--surface-muted)]/45'
              }`}
            >
              <input
                type="checkbox"
                id={`select-partner-${partner.id}`}
                checked={isSelected}
                onChange={() => toggleSelectPartner(partner.id)}
                aria-label={`Pilih mitra ${partner.name}`}
                className="admin-checkbox shrink-0"
              />

              <button
                type="button"
                onClick={() => setSelectedDetailPartner(partner)}
                className="flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-3 text-left"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[14.5px] leading-[20px] font-semibold text-[var(--ink)]">
                    {partner.name}
                  </p>
                  {subLine ? (
                    <p className="mt-0.5 truncate text-[12.5px] leading-[18px] text-[var(--ink-muted)]">
                      {subLine}
                    </p>
                  ) : null}
                </div>
                <ChevronRight className="size-4 shrink-0 text-[var(--ink-muted)]" aria-hidden="true" />
              </button>
            </article>
          )
        })}
        {filteredPartners.length > visiblePartners ? (
          <AdminButton
            variant="outline"
            size="md"
            onClick={() => setVisiblePartners((current) => current + 30)}
            className="w-full"
          >
            Tampilkan mitra lainnya
          </AdminButton>
        ) : null}
      </div>

      {/* Bar Aksi Massal Sticky Bawah */}
      {selectedPartnerIds.size > 0 ? (
        <div className="sticky bottom-24 z-20 mx-auto flex max-w-2xl flex-wrap items-center justify-between gap-2.5 rounded-[var(--r-card)] border border-[var(--border)] bg-[var(--surface)] px-4 py-3 shadow-lg lg:bottom-4">
          <span className="text-[13px] font-semibold text-[var(--ink)] tabular-nums">
            {selectedPartnerIds.size} mitra terpilih
          </span>
          <div className="flex items-center gap-2">
            <AdminButton
              variant="ghost"
              size="sm"
              onClick={() => setSelectedPartnerIds(new Set())}
            >
              Batal
            </AdminButton>
            <AdminButton
              variant="danger-soft"
              size="sm"
              onClick={() => setBulkDeleteDialogOpen(true)}
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
              <span>Nonaktifkan {selectedPartnerIds.size} mitra terpilih</span>
            </AdminButton>
          </div>
        </div>
      ) : null}

      {/* Popup Modal Detail Mitra */}
      <PartnerDetailModal
        partner={selectedDetailPartner}
        open={selectedDetailPartner !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedDetailPartner(null)
        }}
        onEdit={(partner) => {
          setSelectedDetailPartner(null)
          openEdit(partner)
        }}
        onDelete={(partner) => {
          setSelectedDetailPartner(null)
          setPartnerToDelete(partner)
        }}
      />

      {/* Popup Modal Tambah / Ubah Profil Mitra */}
      <AdminModal
        open={formOpen}
        onOpenChange={(open) => {
          setFormOpen(open)
          if (!open && !savePartner.isPending) {
            setForm(emptyPartnerForm)
            setEditingPartner(null)
          }
        }}
        title={editingPartner ? `Ubah profil ${editingPartner.name}` : 'Tambah mitra baru'}
        description={
          editingPartner
            ? 'Perbarui data cabang dan wilayah mitra.'
            : 'Isi data cabang dan buat akun untuk PIC mitra.'
        }
        maxWidthClass="sm:max-w-xl"
        closeLabel="Tutup form"
      >
        <form
          className="grid gap-4 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault()
            savePartner.mutate()
          }}
        >
          <div className="sm:col-span-2">
            <label className={labelClass} htmlFor="partner-name">Nama mitra</label>
            <input id="partner-name" className={fieldClass} required minLength={2} maxLength={120} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
          </div>
          <div>
            <label className={labelClass} htmlFor="partner-type">Jenis perusahaan</label>
            <select id="partner-type" className={fieldClass} value={form.type} onChange={(event) => setForm({ ...form, type: event.target.value as PartnerType, type_other: event.target.value === 'lainnya' ? form.type_other : '' })}>
              <option value="hotel">Hotel</option>
              <option value="restoran">Rumah makan / restoran</option>
              <option value="kafe">Kafe</option>
              <option value="minimarket">Minimarket</option>
              <option value="lainnya">Lainnya</option>
            </select>
          </div>
          {form.type === 'lainnya' ? (
            <div className="sm:col-span-2">
              <label className={labelClass} htmlFor="partner-type-other">Jenis perusahaan lainnya</label>
              <input id="partner-type-other" className={fieldClass} required maxLength={80} value={form.type_other} onChange={(event) => setForm({ ...form, type_other: event.target.value })} placeholder="Tulis jenis perusahaan" />
            </div>
          ) : null}
          <div>
            <label className={labelClass} htmlFor="partner-phone">Nomor telepon</label>
            <input id="partner-phone" className={fieldClass} type="tel" required minLength={8} maxLength={24} value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} />
          </div>
          <div className="sm:col-span-2">
            <label className={labelClass} htmlFor="partner-address">Alamat</label>
            <textarea id="partner-address" className={`${fieldClass} min-h-24 py-3`} required minLength={5} maxLength={500} value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} />
          </div>
          <div className="sm:col-span-2">
            <label className={labelClass} htmlFor="partner-pic">Nama PIC mitra</label>
            <input id="partner-pic" className={fieldClass} required minLength={2} maxLength={120} value={form.pic_name} onChange={(event) => setForm({ ...form, pic_name: event.target.value })} />
          </div>
          <div className="sm:col-span-2">
            <RegionPicker idPrefix="admin-partner-region" value={{ province_code: form.province_code, regency_code: form.regency_code, district_code: form.district_code, village_code: form.village_code }} onChange={(region) => setForm({ ...form, ...region })} required={!editingPartner} />
          </div>
          {!editingPartner ? (
            <>
              <div>
                <label className={labelClass} htmlFor="partner-username">Username</label>
                <input id="partner-username" className={fieldClass} required minLength={3} maxLength={40} pattern="[a-z0-9._-]+" autoComplete="off" value={form.username} onChange={(event) => setForm({ ...form, username: event.target.value.toLowerCase().trim() })} />
                <p className="mt-1 text-xs text-[var(--ink-muted)]">Huruf kecil, angka, titik, _ atau -</p>
              </div>
              <div>
                <label className={labelClass} htmlFor="partner-password">Kata sandi</label>
                <input id="partner-password" className={fieldClass} type="password" required minLength={8} maxLength={128} autoComplete="new-password" value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} />
                <p className="mt-1 text-xs text-[var(--ink-muted)]">Minimal 8 karakter.</p>
              </div>
            </>
          ) : null}
          <div className="flex flex-col-reverse gap-2 border-t border-[var(--border)] pt-4 sm:col-span-2 sm:flex-row sm:justify-end">
            <Dialog.Close asChild>
              <AdminButton variant="outline" size="md">Batal</AdminButton>
            </Dialog.Close>
            <AdminButton type="submit" variant="primary" size="md" disabled={savePartner.isPending}>
              {savePartner.isPending ? 'Menyimpan...' : 'Simpan mitra'}
            </AdminButton>
          </div>
        </form>
      </AdminModal>

      <AdminModal
        open={partnerToDelete !== null}
        onOpenChange={(open) => {
          if (!open && !deletePartner.isPending) setPartnerToDelete(null)
        }}
        title={`Nonaktifkan ${partnerToDelete?.name ?? ''}?`}
        description="Akun mitra akan kehilangan akses. Riwayat laporan, pesanan, dan stok tetap tersimpan untuk audit."
        maxWidthClass="sm:max-w-md"
        footer={
          <>
            <AdminButton variant="outline" size="md" onClick={() => setPartnerToDelete(null)} disabled={deletePartner.isPending}>
              Batal
            </AdminButton>
            <AdminButton variant="danger-soft" size="md" onClick={() => { if (partnerToDelete) deletePartner.mutate(partnerToDelete.id) }} disabled={deletePartner.isPending}>
              {deletePartner.isPending ? 'Menonaktifkan...' : 'Nonaktifkan mitra'}
            </AdminButton>
          </>
        }
      >
        <p className="text-sm text-[var(--ink-muted)]">
          Pastikan cabang ini tidak lagi memerlukan akses portal mitra sebelum dinonaktifkan.
        </p>
      </AdminModal>

      {/* Dialog Konfirmasi Hapus Massal */}
      <AdminModal
        open={bulkDeleteDialogOpen}
        onOpenChange={(open) => {
          if (!open && !deleteBulkPartners.isPending) setBulkDeleteDialogOpen(false)
        }}
        title={`Nonaktifkan ${selectedPartnerIds.size} mitra terpilih?`}
        description="Tindakan ini menonaktifkan akun login portal mitra. Riwayat transaksi tetap tersimpan."
        maxWidthClass="sm:max-w-lg"
        footer={
          <>
            <AdminButton
              variant="outline"
              size="md"
              onClick={() => setBulkDeleteDialogOpen(false)}
              disabled={deleteBulkPartners.isPending}
            >
              Batal
            </AdminButton>
            <AdminButton
              variant="danger-soft"
              size="md"
              onClick={() => deleteBulkPartners.mutate(Array.from(selectedPartnerIds))}
              disabled={deleteBulkPartners.isPending}
            >
              {deleteBulkPartners.isPending ? (
                <>
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  <span>Menonaktifkan {selectedPartnerIds.size} mitra...</span>
                </>
              ) : (
                <span>Nonaktifkan {selectedPartnerIds.size} mitra</span>
              )}
            </AdminButton>
          </>
        }
      >
        <div className="space-y-4">
          <p className="text-sm leading-5 text-[var(--ink-muted)]">
            Semua akun login portal mitra untuk{' '}
            <strong className="font-semibold text-[var(--ink)]">{selectedPartnerIds.size} mitra</strong>{' '}
            ini akan kehilangan akses. Riwayat transaksi tetap tersimpan.
          </p>

          <div className="admin-scroll-thin max-h-44 overflow-y-auto rounded-[var(--r-control)] border border-[var(--border)] bg-[var(--surface-muted)] p-3.5 text-xs">
            <p className="mb-2 font-semibold text-[var(--ink)]">Mitra yang akan dinonaktifkan:</p>
            <ul className="space-y-1.5">
              {selectedPartnersList.slice(0, 10).map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-2 text-[var(--ink)]">
                  <span className="truncate font-medium">{p.name}</span>
                  <StatusBadge tone="neutral" hideDot>
                    {p.type.charAt(0).toUpperCase() + p.type.slice(1)}
                  </StatusBadge>
                </li>
              ))}
              {selectedPartnersList.length > 10 ? (
                <li className="pt-1 text-xs font-medium text-[var(--ink-muted)]">
                  ... dan {selectedPartnersList.length - 10} mitra lainnya
                </li>
              ) : null}
            </ul>
          </div>
        </div>
      </AdminModal>
    </section>
  )
}

function StockPanel({
  mode = 'stocks',
  query,
  centralProductsQuery,
  rows,
  financeQuery,
  search,
  partner,
  status,
  partnerNames,
  onSearch,
  onPartner,
  onStatus,
  displayCurrency = 'IDR',
  onCurrencyChange,
  usdRate = DEFAULT_USD_IDR_RATE,
}: {
  mode?: 'stocks' | 'recalls'
  query: UseQueryResult<StockItem[]>
  centralProductsQuery: UseQueryResult<Product[]>
  rows: StockItem[]
  financeQuery: UseQueryResult<FinanceSummary>
  search: string
  partner: string
  status: StockStatus | 'semua' | 'belum_update'
  partnerNames: string[]
  onSearch: (value: string) => void
  onPartner: (value: string) => void
  onStatus: (value: StockStatus | 'semua' | 'belum_update') => void
  displayCurrency?: DisplayCurrency
  onCurrencyChange?: (next: DisplayCurrency) => void
  usdRate?: number
}) {
  const formatRecallMoney = (amount: number) =>
    formatMoney(amount, displayCurrency, usdRate)
  const finance = financeQuery.data
  const queryClient = useQueryClient()
  const [selectedPartnerId, setSelectedPartnerId] = useState<string | null>(null)
  const [selectedRecall, setSelectedRecall] = useState<StockRecall | null>(null)
  const [recallConfirmOpen, setRecallConfirmOpen] = useState(false)
  const [recallModalOpen, setRecallModalOpen] = useState(false)
  const [recallSelectedPartnerIds, setRecallSelectedPartnerIds] = useState<string[]>([])
  const [recallModalRegion, setRecallModalRegion] = useState<string>('semua')
  const [recallModalSearch, setRecallModalSearch] = useState<string>('')
  const [selectedRecallProductIds, setSelectedRecallProductIds] = useState<string[]>([])
  const [recallReason, setRecallReason] = useState('')
  const [confirmPartnerName, setConfirmPartnerName] = useState('')
  const [recallStatusFilter, setRecallStatusFilter] = useState<'semua' | 'pending' | 'completed'>('semua')
  const [recallRegionFilter, setRecallRegionFilter] = useState<string>('semua')
  const [recallScheduleFilter, setRecallScheduleFilter] = useState<string>('semua')
  const recalls = useQuery<StockRecall[]>({ queryKey: ['admin-stock-recalls'], queryFn: getStockRecalls })
  const allRecalls = recalls.data ?? []
  const pendingRecalls = allRecalls.filter((recall) => recall.status === 'pending')
  const completedRecalls = allRecalls.filter((recall) => recall.status === 'completed')

  const allPartnerStockGroups = useMemo<PartnerStockGroup[]>(() => {
    const map = new Map<string, PartnerStockGroup>()
    for (const item of query.data ?? []) {
      if (!map.has(item.partner_id)) {
        map.set(item.partner_id, {
          partner_id: item.partner_id,
          partner_name: item.partner_name,
          partner_type: item.partner_type,
          overall_status: 'aman',
          is_stale: false,
          items: [],
        })
      }
      const group = map.get(item.partner_id)!
      group.items.push(item)
      if (item.is_stale) group.is_stale = true
    }
    return Array.from(map.values()).sort((a, b) =>
      a.partner_name.localeCompare(b.partner_name, 'id-ID'),
    )
  }, [query.data])

  const pendingProductIdsByPartner = useMemo(() => {
    const map = new Map<string, Set<string>>()
    for (const recall of pendingRecalls) {
      let set = map.get(recall.partner_id)
      if (!set) {
        set = new Set<string>()
        map.set(recall.partner_id, set)
      }
      for (const item of recall.items) {
        if (item.quantity > 0) set.add(item.product_id)
      }
    }
    return map
  }, [pendingRecalls])

  const recallablePartners = useMemo(
    () =>
      allPartnerStockGroups.filter((group) => {
        const pendingIds = pendingProductIdsByPartner.get(group.partner_id)
        return group.items.some(
          (item) => item.current_qty > 0 && !pendingIds?.has(item.product_id),
        )
      }),
    [allPartnerStockGroups, pendingProductIdsByPartner],
  )

  const recallModalRegions = useMemo(
    () => getUniquePartnerRegions(recallablePartners.map((group) => group.partner_name)),
    [recallablePartners],
  )

  const filteredModalPartners = useMemo(() => {
    const q = recallModalSearch.trim().toLowerCase()
    return recallablePartners.filter((group) => {
      const regionMatch =
        recallModalRegion === 'semua' ||
        extractPartnerRegion(group.partner_name) === recallModalRegion
      const searchMatch =
        !q || group.partner_name.toLowerCase().includes(q)
      return regionMatch && searchMatch
    })
  }, [recallablePartners, recallModalRegion, recallModalSearch])

  const recallSelectedPartners = useMemo(
    () =>
      recallablePartners.filter((group) =>
        recallSelectedPartnerIds.includes(group.partner_id),
      ),
    [recallablePartners, recallSelectedPartnerIds],
  )

  const recallTarget = recallSelectedPartners.length === 1 ? recallSelectedPartners[0] : null

  const recallModalProductCatalog = useMemo(() => {
    const map = new Map<
      string,
      { product_id: string; product_name: string; total_qty: number; is_pending_some: boolean }
    >()
    for (const group of recallSelectedPartners) {
      const pendingIds = pendingProductIdsByPartner.get(group.partner_id)
      for (const item of group.items) {
        const isPending = Boolean(pendingIds?.has(item.product_id))
        const eligibleQty = item.current_qty > 0 && !isPending ? item.current_qty : 0
        const existing = map.get(item.product_id)
        if (!existing) {
          map.set(item.product_id, {
            product_id: item.product_id,
            product_name: item.product_name,
            total_qty: eligibleQty,
            is_pending_some: isPending,
          })
        } else {
          existing.total_qty += eligibleQty
          if (isPending) existing.is_pending_some = true
        }
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      a.product_name.localeCompare(b.product_name, 'id-ID'),
    )
  }, [pendingProductIdsByPartner, recallSelectedPartners])

  const recallTargetPendingIds = useMemo(
    () =>
      recallTarget
        ? (pendingProductIdsByPartner.get(recallTarget.partner_id) ?? new Set<string>())
        : new Set<string>(),
    [pendingProductIdsByPartner, recallTarget],
  )

  const recallModalEligibleProductIds = useMemo(
    () =>
      recallModalProductCatalog
        .filter((item) => item.total_qty > 0)
        .map((item) => item.product_id),
    [recallModalProductCatalog],
  )

  const recallConfirmPhrase = useMemo(() => {
    if (recallSelectedPartners.length === 0) return ''
    if (recallSelectedPartners.length === 1) {
      return recallSelectedPartners[0].partner_name
    }
    return `TARIK ${recallSelectedPartners.length} MITRA`
  }, [recallSelectedPartners])

  const openRecallModal = (targetPartnerId?: string) => {
    const initialIds = targetPartnerId ? [targetPartnerId] : []
    const group = targetPartnerId
      ? (allPartnerStockGroups.find((g) => g.partner_id === targetPartnerId) ?? null)
      : null
    const pendingIds = group
      ? pendingProductIdsByPartner.get(group.partner_id)
      : undefined
    const defaultSelected = (group?.items ?? [])
      .filter((item) => item.current_qty > 0 && !pendingIds?.has(item.product_id))
      .map((item) => item.product_id)
    setRecallModalRegion('semua')
    setRecallModalSearch('')
    setRecallSelectedPartnerIds(initialIds)
    setSelectedRecallProductIds(defaultSelected)
    setRecallReason('')
    setConfirmPartnerName('')
    setRecallModalOpen(true)
    void query.refetch()
    void recalls.refetch()
  }

  const recallPartnerSelectionKey = useMemo(
    () => [...recallSelectedPartnerIds].sort().join(','),
    [recallSelectedPartnerIds],
  )
  const prevRecallPartnerSelectionKeyRef = useRef<string>('')

  useEffect(() => {
    if (!recallModalOpen) {
      prevRecallPartnerSelectionKeyRef.current = ''
      return
    }
    const partnerSelectionChanged =
      prevRecallPartnerSelectionKeyRef.current !== recallPartnerSelectionKey
    prevRecallPartnerSelectionKeyRef.current = recallPartnerSelectionKey

    if (recallSelectedPartnerIds.length === 0) {
      setSelectedRecallProductIds([])
      return
    }

    if (partnerSelectionChanged) {
      setSelectedRecallProductIds(recallModalEligibleProductIds)
      return
    }

    const eligibleSet = new Set(recallModalEligibleProductIds)
    setSelectedRecallProductIds((prev) => prev.filter((id) => eligibleSet.has(id)))
  }, [
    recallModalOpen,
    recallPartnerSelectionKey,
    recallSelectedPartnerIds.length,
    recallModalEligibleProductIds,
  ])

  const createRecall = useMutation({
    mutationFn: async () => {
      let partnerCount = 0
      let totalQty = 0
      let totalCategories = 0
      for (const group of recallSelectedPartners) {
        const pendingIds = pendingProductIdsByPartner.get(group.partner_id)
        const selectedItems = group.items.filter(
          (item) =>
            item.current_qty > 0 &&
            !pendingIds?.has(item.product_id) &&
            selectedRecallProductIds.includes(item.product_id),
        )
        if (selectedItems.length === 0) continue
        const res = await createStockRecall(
          group.partner_id,
          recallReason.trim(),
          selectedItems.map((item) => ({
            product_id: item.product_id,
            current_qty: item.current_qty,
          })),
          selectedItems.map((item) => item.product_id),
        )
        partnerCount += 1
        totalQty += res.total
        totalCategories += res.count ?? selectedItems.length
      }
      return { partnerCount, totalQty, totalCategories }
    },
    onSuccess: async (result) => {
      setRecallModalOpen(false)
      setRecallSelectedPartnerIds([])
      setSelectedRecallProductIds([])
      setRecallReason('')
      setConfirmPartnerName('')
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin-stocks'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-stock-recalls'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-metrics'] }),
      ])
      toast.success(
        `${result.totalQty.toLocaleString('id-ID')} pcs dari ${result.partnerCount} mitra (${result.totalCategories} item) ditarik ke 0 pcs. Jadwal penjemputan telah dikirim.`,
      )
    },
    onError: (error) => {
      void queryClient.invalidateQueries({ queryKey: ['admin-stocks'] })
      void queryClient.invalidateQueries({ queryKey: ['admin-stock-recalls'] })
      toast.error(getErrorMessage(error))
    },
  })
  const [pickupNote, setPickupNote] = useState('')
  const [pickupPhotoDataUrl, setPickupPhotoDataUrl] = useState<string | null>(null)
  const [pickupPhotoError, setPickupPhotoError] = useState<string | null>(null)
  const [isCompressingPickupPhoto, setIsCompressingPickupPhoto] = useState(false)
  const pickupPhotoInputRef = useRef<HTMLInputElement | null>(null)

  const resetPickupProofDraft = useCallback(() => {
    setPickupNote('')
    setPickupPhotoDataUrl(null)
    setPickupPhotoError(null)
    setIsCompressingPickupPhoto(false)
  }, [])

  const completeRecall = useMutation({
    mutationFn: ({
      id,
      pickup_note,
      pickup_photo_data_url,
    }: {
      id: string
      pickup_note?: string
      pickup_photo_data_url?: string
    }) => completeStockRecall(id, { pickup_note, pickup_photo_data_url }),
    onSuccess: async () => {
      setRecallConfirmOpen(false)
      setSelectedRecall(null)
      resetPickupProofDraft()
      await queryClient.invalidateQueries({ queryKey: ['admin-stock-recalls'] })
      toast.success('Penjemputan barang telah dicatat selesai')
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  })
  const [visibleBranches, setVisibleBranches] = useState(100)
  const [centralStockDrafts, setCentralStockDrafts] = useState<
    Record<string, string>
  >({})
  const dirtyCentralStockIds = useRef(new Set<string>())
  const [isBatchSaving, setIsBatchSaving] = useState(false)

  useEffect(() => {
    setVisibleBranches(100)
  }, [search, partner, status])

  useEffect(() => {
    if (!centralProductsQuery.data) return
    setCentralStockDrafts((current) =>
      Object.fromEntries(
        centralProductsQuery.data.map((product) => [
          product.id,
          dirtyCentralStockIds.current.has(product.id)
            ? (current[product.id] ?? String(product.central_stock))
            : String(product.central_stock),
        ]),
      ),
    )
  }, [centralProductsQuery.data])

  const changedProducts = useMemo(() => {
    if (!centralProductsQuery.data) return []
    return centralProductsQuery.data.filter((prod) => {
      const draft =
        centralStockDrafts[prod.id] ?? String(prod.central_stock)
      const parsedDraft = Number(draft)
      return (
        Number.isInteger(parsedDraft) &&
        parsedDraft >= 0 &&
        parsedDraft !== prod.central_stock
      )
    })
  }, [centralProductsQuery.data, centralStockDrafts])

  const hasInvalidDraft = useMemo(() => {
    if (!centralProductsQuery.data) return false
    return centralProductsQuery.data.some((prod) => {
      const draft =
        centralStockDrafts[prod.id] ?? String(prod.central_stock)
      const parsedDraft = Number(draft)
      return !Number.isInteger(parsedDraft) || parsedDraft < 0
    })
  }, [centralProductsQuery.data, centralStockDrafts])

  const saveCentralStock = async (productId?: string) => {
    const productsToSave = productId
      ? changedProducts.filter((product) => product.id === productId)
      : changedProducts

    if (productsToSave.length === 0) {
      toast.info('Tidak ada perubahan stok pusat yang perlu disimpan')
      return
    }

    const hasInvalidSelectedDraft = productsToSave.some((product) => {
      const value = Number(centralStockDrafts[product.id])
      return !Number.isInteger(value) || value < 0
    })
    if (hasInvalidSelectedDraft) {
      toast.error('Pastikan semua jumlah stok berupa bilangan bulat, minimal 0')
      return
    }

    setIsBatchSaving(true)
    try {
      const itemsToSave = productsToSave.map((prod) => {
        const value = Number(centralStockDrafts[prod.id])
        return {
          productId: prod.id,
          name: prod.name,
          centralStock: value,
        }
      })

      const results = await Promise.all(
        itemsToSave.map(async (item) => {
          await updateCentralStock(item.productId, item.centralStock)
          return item
        }),
      )

      for (const item of results) {
        dirtyCentralStockIds.current.delete(item.productId)
      }

      setCentralStockDrafts((current) => {
        const next = { ...current }
        for (const item of results) {
          next[item.productId] = String(item.centralStock)
        }
        return next
      })

      await queryClient.invalidateQueries({
        queryKey: ['admin-central-products'],
      })

      toast.success(
        results.length === 1
          ? `Stok ${results[0].name} berhasil diperbarui`
          : `${results.length} stok produk berhasil diperbarui`,
      )
    } catch (error: unknown) {
      toast.error(getErrorMessage(error))
    } finally {
      setIsBatchSaving(false)
    }
  }

  const resetAllDrafts = () => {
    if (!centralProductsQuery.data) return
    dirtyCentralStockIds.current.clear()
    setCentralStockDrafts(
      Object.fromEntries(
        centralProductsQuery.data.map((prod) => [
          prod.id,
          String(prod.central_stock),
        ]),
      ),
    )
    toast.info('Perubahan dibatalkan')
  }

  const adjustStock = (productId: string, delta: number, originalStock: number) => {
    dirtyCentralStockIds.current.add(productId)
    setCentralStockDrafts((current) => {
      const currentVal = Number(current[productId] ?? originalStock)
      const base = Number.isNaN(currentVal) ? originalStock : currentVal
      const nextVal = Math.max(0, base + delta)
      return {
        ...current,
        [productId]: String(nextVal),
      }
    })
  }

  const resetSingleDraft = (productId: string, originalStock: number) => {
    dirtyCentralStockIds.current.delete(productId)
    setCentralStockDrafts((current) => ({
      ...current,
      [productId]: String(originalStock),
    }))
  }

  const branchGross = useMemo(
    () => new Map((finance?.stock_outflow_by_partner_current_week ?? []).map((item) => [item.partner_id, item])),
    [finance?.stock_outflow_by_partner_current_week],
  )

  const branchGroups = useMemo<PartnerStockGroup[]>(() => {
    const map = new Map<string, PartnerStockGroup>()
    for (const item of rows) {
      if (!map.has(item.partner_id)) {
        map.set(item.partner_id, {
          partner_id: item.partner_id,
          partner_name: item.partner_name,
          partner_type: item.partner_type,
          overall_status: 'aman',
          is_stale: false,
          items: [],
        })
      }
      const group = map.get(item.partner_id)!
      group.items.push(item)
      if (item.is_stale) group.is_stale = true
    }

    return Array.from(map.values()).map((group) => {
      const hasCritical = group.items.some((i) => i.status === 'kritis')
      const hasWarning = group.items.some((i) => i.status === 'waspada')
      const overall_status: StockStatus = hasCritical
        ? 'kritis'
        : hasWarning
          ? 'waspada'
          : 'aman'

      return {
        ...group,
        overall_status,
      }
    }).sort((a, b) =>
      Number(branchGross.get(b.partner_id)?.gross ?? 0) - Number(branchGross.get(a.partner_id)?.gross ?? 0)
      || a.partner_name.localeCompare(b.partner_name, 'id-ID'),
    )
  }, [rows, branchGross])

  const selectedGroup = useMemo(() => {
    if (!selectedPartnerId) return null
    const group = branchGroups.find((item) => item.partner_id === selectedPartnerId)
    if (!group) return null
    const items = (query.data ?? []).filter((item) => item.partner_id === selectedPartnerId)
    return {
      ...group,
      items,
      is_stale: items.some((item) => item.is_stale),
      overall_status: items.some((item) => item.status === 'kritis')
        ? 'kritis' as const
        : items.some((item) => item.status === 'waspada') ? 'waspada' as const : 'aman' as const,
    }
  }, [branchGroups, query.data, selectedPartnerId])

  return (
    <div className="flex flex-col gap-6 lg:gap-8">
      {mode === 'stocks' ? (
      <section
        aria-labelledby="central-stock-admin-title"
        className="rounded-[var(--r-card)] border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-card)] sm:p-6"
      >
        <SectionHeader
          title="Stok gudang pusat Daisuki Inventory"
          titleId="central-stock-admin-title"
          action={
            changedProducts.length > 0 ? (
              <>
                <StatusBadge tone="warning">
                  {changedProducts.length} kategori diubah
                </StatusBadge>
                <AdminButton
                  variant="outline"
                  size="sm"
                  onClick={resetAllDrafts}
                  disabled={isBatchSaving}
                >
                  Batal
                </AdminButton>
                <AdminButton
                  variant="primary"
                  size="md"
                  id="btn-selesai-stok-pusat"
                  onClick={() => void saveCentralStock()}
                  disabled={
                    changedProducts.length === 0 ||
                    isBatchSaving ||
                    hasInvalidDraft
                  }
                  aria-label="Selesai dan simpan semua perubahan stok pusat"
                >
                  {isBatchSaving ? (
                    <>
                      <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                      <span>Menyimpan...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="size-4" aria-hidden="true" />
                      <span>Simpan perubahan ({changedProducts.length})</span>
                    </>
                  )}
                </AdminButton>
              </>
            ) : null
          }
        />

        {centralProductsQuery.isLoading ? (
          <AdminSkeleton label="Memuat stok gudang pusat..." rows={2} />
        ) : null}
        {centralProductsQuery.isError ? (
          <AdminErrorState
            message={getErrorMessage(centralProductsQuery.error)}
            onRetry={() => void centralProductsQuery.refetch()}
          />
        ) : null}
        {centralProductsQuery.data?.length === 0 ? (
          <AdminEmptyState
            title="Belum ada produk aktif"
            description="Aktifkan produk agar stok gudang pusat dapat dikelola."
          />
        ) : null}

        <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3 sm:gap-4">
          {centralProductsQuery.data?.map((prod) => {
            const draft =
              centralStockDrafts[prod.id] ?? String(prod.central_stock)
            const parsedDraft = Number(draft)
            const isValid = Number.isInteger(parsedDraft) && parsedDraft >= 0
            const hasChanged = isValid && parsedDraft !== prod.central_stock
            const delta = isValid ? parsedDraft - prod.central_stock : 0

            return (
              <SurfaceCard
                key={prod.id}
                className={`flex flex-col justify-between p-4 sm:p-5 ${
                  hasChanged ? 'border-[var(--warning)]/40' : ''
                }`}
              >
                <div>
                  {hasChanged ? (
                    <div className="mb-2 flex justify-end">
                      <button
                        type="button"
                        onClick={() => resetSingleDraft(prod.id, prod.central_stock)}
                        className="inline-flex items-center gap-1 text-[12px] leading-[16px] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)] cursor-pointer"
                        title="Kembalikan ke stok awal"
                      >
                        <RotateCcw className="size-3.5" aria-hidden="true" />
                        <span>Reset</span>
                      </button>
                    </div>
                  ) : null}

                  {/* Nama produk line-clamp-2 agar tinggi kartu seragam */}
                  <h3
                    className="mt-3 line-clamp-2 min-h-[44px] text-[15px] leading-[22px] font-semibold text-[var(--ink)]"
                    title={prod.name}
                  >
                    {prod.name}
                  </h3>

                  {/* Angka stok 28 bold + pcs 13 muted */}
                  <div className="mt-3 flex flex-wrap items-baseline gap-1.5">
                    <span className="text-[28px] leading-[36px] font-bold tabular-nums text-[var(--ink)]">
                      {isValid ? parsedDraft.toLocaleString('id-ID') : '—'}
                    </span>
                    <span className="text-[13px] leading-[18px] font-medium text-[var(--ink-muted)]">
                      {prod.unit}
                    </span>
                    {hasChanged ? (
                      <StatusBadge
                        tone={delta > 0 ? 'success' : 'danger'}
                        hideDot
                        className="ml-auto"
                      >
                        {delta > 0 ? `+${delta}` : delta} {prod.unit}
                      </StatusBadge>
                    ) : null}
                  </div>

                  {hasChanged ? (
                    <p className="mt-1.5 text-[12px] leading-[16px] text-[var(--ink-muted)] tabular-nums">
                      Stok awal: {prod.central_stock.toLocaleString('id-ID')} {prod.unit}
                    </p>
                  ) : null}
                </div>

                {/* Divider 1px + label "Atur jumlah stok" + Stepper */}
                <div className="mt-4 border-t border-[var(--border)] pt-4">
                  <NumberStepper
                    id={`central-stock-${prod.id}`}
                    label="Atur jumlah stok"
                    value={draft}
                    disabled={isBatchSaving}
                    decrementDisabled={parsedDraft <= 0}
                    invalid={!isValid}
                    decrementLabel={`Kurangi 1 ${prod.name}`}
                    incrementLabel={`Tambah 1 ${prod.name}`}
                    onDecrement={() => adjustStock(prod.id, -1, prod.central_stock)}
                    onIncrement={() => adjustStock(prod.id, 1, prod.central_stock)}
                    onChange={(val) => {
                      dirtyCentralStockIds.current.add(prod.id)
                      setCentralStockDrafts((current) => ({
                        ...current,
                        [prod.id]: val,
                      }))
                    }}
                    onEnter={() => void saveCentralStock(prod.id)}
                  />

                  {!isValid ? (
                    <p className="mt-1.5 text-[12px] leading-[16px] font-medium text-[var(--danger)]" role="alert">
                      Masukkan angka bulat minimal 0.
                    </p>
                  ) : null}
                </div>
              </SurfaceCard>
            )
          })}
        </div>
      </section>
      ) : null}

      {mode === 'recalls' ? (() => {
        const recallRegions = getUniquePartnerRegions(allRecalls.map((r) => r.partner_name))
        const scheduleBuckets = new Map<
          string,
          { dateKey: string; label: string; partners: string[]; totalQty: number; totalLossRp: number }
        >()
        const periodBuckets = new Map<
          string,
          { monthKey: string; label: string; partners: Set<string>; recallCount: number; totalQty: number; totalLossRp: number; pendingLossRp: number; completedLossRp: number }
        >()
        let totalAllQty = 0
        let totalAllLossRp = 0
        let pendingLossRp = 0
        let completedLossRp = 0

        for (const recall of allRecalls) {
          const loss = calculateRecallLoss(recall.items)
          totalAllQty += loss.total_qty
          totalAllLossRp += loss.total_loss_rp
          if (recall.status === 'pending') pendingLossRp += loss.total_loss_rp
          else completedLossRp += loss.total_loss_rp

          const dateKey = toWibDateKey(recall.created_at)
          if (dateKey) {
            const existing = scheduleBuckets.get(dateKey)
            if (!existing) {
              scheduleBuckets.set(dateKey, {
                dateKey,
                label: formatRecallScheduleLabel(dateKey),
                partners: [recall.partner_name],
                totalQty: loss.total_qty,
                totalLossRp: loss.total_loss_rp,
              })
            } else {
              if (!existing.partners.includes(recall.partner_name)) {
                existing.partners.push(recall.partner_name)
              }
              existing.totalQty += loss.total_qty
              existing.totalLossRp += loss.total_loss_rp
            }

            const monthKey = dateKey.slice(0, 7)
            const monthLabel = new Intl.DateTimeFormat('id-ID', {
              month: 'long',
              year: 'numeric',
              timeZone: 'Asia/Jakarta',
            }).format(new Date(`${monthKey}-01T00:00:00+07:00`))
            const periodExisting = periodBuckets.get(monthKey)
            if (!periodExisting) {
              periodBuckets.set(monthKey, {
                monthKey,
                label: monthLabel,
                partners: new Set([recall.partner_name]),
                recallCount: 1,
                totalQty: loss.total_qty,
                totalLossRp: loss.total_loss_rp,
                pendingLossRp: recall.status === 'pending' ? loss.total_loss_rp : 0,
                completedLossRp: recall.status === 'completed' ? loss.total_loss_rp : 0,
              })
            } else {
              periodExisting.partners.add(recall.partner_name)
              periodExisting.recallCount += 1
              periodExisting.totalQty += loss.total_qty
              periodExisting.totalLossRp += loss.total_loss_rp
              if (recall.status === 'pending') periodExisting.pendingLossRp += loss.total_loss_rp
              else periodExisting.completedLossRp += loss.total_loss_rp
            }
          }
        }

        const scheduleList = Array.from(scheduleBuckets.values()).sort((a, b) =>
          b.dateKey.localeCompare(a.dateKey),
        )
        const periodList = Array.from(periodBuckets.values()).sort((a, b) =>
          b.monthKey.localeCompare(a.monthKey),
        )

        const filteredRecalls = allRecalls.filter((recall) => {
          if (recallStatusFilter !== 'semua' && recall.status !== recallStatusFilter) return false
          if (
            recallRegionFilter !== 'semua' &&
            extractPartnerRegion(recall.partner_name) !== recallRegionFilter
          ) {
            return false
          }
          if (recallScheduleFilter !== 'semua' && toWibDateKey(recall.created_at) !== recallScheduleFilter) {
            return false
          }
          return true
        })

        const hasRecallFilter =
          recallStatusFilter !== 'semua' ||
          recallRegionFilter !== 'semua' ||
          recallScheduleFilter !== 'semua'

        return (
          <div className="flex flex-col gap-6 lg:gap-8">
            <PageHeader
              title="Penarikan"
              titleId="pending-recalls-title"
              description="Pantau nilai kerugian, unit ditarik, dan status penjemputan per mitra dan periode."
              actions={
                <div className="flex flex-wrap items-center gap-2.5">
                  {onCurrencyChange ? (
                    <CurrencyToggle
                      currency={displayCurrency}
                      onChange={onCurrencyChange}
                      usdRate={usdRate}
                    />
                  ) : null}
                  <AdminButton
                    variant="outline"
                    size="md"
                    onClick={() => openRecallModal()}
                    disabled={recallablePartners.length === 0}
                    className="hover:border-[var(--danger)]/40 hover:bg-[var(--danger-soft)]/50"
                  >
                    <AlertTriangle className="size-4 shrink-0 text-[var(--danger)]" aria-hidden="true" />
                    <span>Tarik stok mitra</span>
                  </AdminButton>
                </div>
              }
            />

            {/* 4 Ringkasan KPI: Tenang, seragam putih, 2x2 kompak di mobile & 4 kolom di desktop */}
            <section
              aria-label="Ringkasan kerugian penarikan"
              className="grid grid-cols-2 gap-2.5 sm:gap-4 lg:grid-cols-4"
            >
              {[
                {
                  label: 'Total kerugian',
                  value: (
                    <CountUpCurrency
                      value={totalAllLossRp}
                      currency={displayCurrency}
                      usdRate={usdRate}
                    />
                  ),
                  helper: `${allRecalls.length} penarikan tercatat`,
                  dotClass: 'bg-[var(--danger)]',
                },
                {
                  label: 'Total unit ditarik',
                  value: `${totalAllQty.toLocaleString('id-ID')} pcs`,
                  helper: `${recallRegions.length} daerah terdampak`,
                  dotClass: 'bg-[var(--ink-muted)]/60',
                },
                {
                  label: 'Menunggu jemput',
                  value: (
                    <CountUpCurrency
                      value={pendingLossRp}
                      currency={displayCurrency}
                      usdRate={usdRate}
                    />
                  ),
                  helper: `${pendingRecalls.length} penarikan aktif`,
                  dotClass: 'bg-[var(--warning)]',
                },
                {
                  label: 'Sudah dijemput',
                  value: (
                    <CountUpCurrency
                      value={completedLossRp}
                      currency={displayCurrency}
                      usdRate={usdRate}
                    />
                  ),
                  helper: `${completedRecalls.length} penarikan selesai`,
                  dotClass: 'bg-[var(--success)]',
                },
              ].map((item) => (
                <article
                  key={item.label}
                  className="flex min-w-0 flex-col justify-between rounded-[14px] border border-[var(--border)] bg-[var(--surface)] p-3.5 shadow-[var(--shadow-card)] sm:p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[12px] leading-[16px] font-medium text-[var(--ink-muted)] sm:text-[13px] sm:leading-[18px]">
                      {item.label}
                    </span>
                    <span
                      aria-hidden="true"
                      className={`size-2 shrink-0 rounded-full ${item.dotClass}`}
                    />
                  </div>
                  <p className="mt-2.5 truncate text-[18px] leading-[24px] font-semibold tracking-[-0.02em] tabular-nums text-[var(--ink)] sm:text-[22px] sm:leading-[28px]">
                    {item.value}
                  </p>
                  <p className="mt-1 truncate text-[12px] leading-[16px] text-[var(--ink-muted)]">
                    {item.helper}
                  </p>
                </article>
              ))}
            </section>

            {/* Ringkasan per periode sebagai DataTable */}
            {periodList.length > 0 ? (
              <section
                aria-label="Detail kerugian per periode penarikan"
                className="rounded-[var(--r-card)] border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-card)] sm:p-6"
              >
                <SectionHeader
                  title="Ringkasan per periode"
                  description="Akumulasi kerugian dan unit ditarik tiap bulan."
                />
                <DataTable
                  rows={periodList}
                  rowKey={(period) => period.monthKey}
                  caption="Ringkasan kerugian penarikan per periode"
                  mobileCardTitle={(period) => period.label}
                  columns={[
                    {
                      key: 'label',
                      header: 'Periode',
                      render: (period) => (
                        <span className="font-semibold text-[var(--ink)]">{period.label}</span>
                      ),
                    },
                    {
                      key: 'activity',
                      header: 'Aktivitas',
                      render: (period) => (
                        <span className="text-[var(--ink-muted)]">
                          {period.recallCount} kali · {period.partners.size} cabang
                        </span>
                      ),
                    },
                    {
                      key: 'qty',
                      header: 'Total unit',
                      align: 'right',
                      render: (period) => (
                        <span className="font-medium tabular-nums text-[var(--ink)]">
                          {period.totalQty.toLocaleString('id-ID')} pcs
                        </span>
                      ),
                    },
                    {
                      key: 'pending',
                      header: 'Menunggu',
                      align: 'right',
                      render: (period) => (
                        <span className="tabular-nums text-[var(--ink-muted)]">
                          {formatRecallMoney(period.pendingLossRp)}
                        </span>
                      ),
                    },
                    {
                      key: 'completed',
                      header: 'Sudah dijemput',
                      align: 'right',
                      render: (period) => (
                        <span className="font-medium tabular-nums text-[var(--ink)]">
                          {formatRecallMoney(period.completedLossRp)}
                        </span>
                      ),
                    },
                    {
                      key: 'loss',
                      header: 'Total kerugian',
                      align: 'right',
                      render: (period) => (
                        <span className="font-semibold tabular-nums text-[var(--ink)]">
                          {formatRecallMoney(period.totalLossRp)}
                        </span>
                      ),
                    },
                  ]}
                />
              </section>
            ) : null}

            {/* Riwayat penarikan */}
            <section
              aria-label="Daftar dan jadwal penarikan"
              className="rounded-[var(--r-card)] border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-card)] sm:p-6"
            >
              <SectionHeader
                title="Riwayat penarikan"
                description={`${filteredRecalls.length} data penarikan ditampilkan.`}
                action={
                  hasRecallFilter ? (
                    <AdminButton
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setRecallStatusFilter('semua')
                        setRecallRegionFilter('semua')
                        setRecallScheduleFilter('semua')
                      }}
                    >
                      Reset filter
                    </AdminButton>
                  ) : null
                }
              />

              <div className="mb-4 flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
                <FilterChipGroup
                  ariaLabel="Filter status penarikan"
                  value={recallStatusFilter}
                  onChange={setRecallStatusFilter}
                  items={[
                    { id: 'semua', label: 'Semua', count: allRecalls.length },
                    { id: 'pending', label: 'Menunggu', count: pendingRecalls.length },
                    { id: 'completed', label: 'Dijemput', count: completedRecalls.length },
                  ]}
                />

                <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
                  <select
                    aria-label="Filter daerah penarikan"
                    value={recallRegionFilter}
                    onChange={(event) => setRecallRegionFilter(event.target.value)}
                    className={`${uiAdminSelectClass} w-full sm:w-auto`}
                  >
                    <option value="semua">Semua daerah ({recallRegions.length})</option>
                    {recallRegions.map((region) => (
                      <option key={region} value={region}>
                        Daerah {region}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Filter jadwal tanggal penarikan"
                    value={recallScheduleFilter}
                    onChange={(event) => setRecallScheduleFilter(event.target.value)}
                    className={`${uiAdminSelectClass} w-full sm:w-auto`}
                  >
                    <option value="semua">Semua tanggal ({scheduleList.length} hari)</option>
                    {scheduleList.map((sch) => (
                      <option key={sch.dateKey} value={sch.dateKey}>
                        {sch.label} · {sch.partners.length} mitra
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {recalls.isLoading ? (
                <AdminSkeleton label="Memuat riwayat penarikan..." rows={3} />
              ) : recalls.isError ? (
                <AdminErrorState message={getErrorMessage(recalls.error)} onRetry={() => void recalls.refetch()} />
              ) : allRecalls.length === 0 ? (
                <AdminEmptyState
                  title="Belum ada riwayat penarikan barang"
                  description="Klik tombol Tarik stok mitra di kanan atas untuk menjadwalkan penarikan."
                />
              ) : filteredRecalls.length === 0 ? (
                <AdminEmptyState
                  title="Data penarikan tidak ditemukan"
                  description="Ubah filter status, daerah, atau tanggal untuk melihat riwayat lainnya."
                />
              ) : (
                <div
                  key={`${recallStatusFilter}-${recallRegionFilter}-${recallScheduleFilter}`}
                  className="mitra-tab-fade space-y-2.5"
                >
                  {filteredRecalls.map((recall) => {
                    const rowLoss = calculateRecallLoss(recall.items)
                    const isPending = recall.status === 'pending'
                    const regionLabel = extractPartnerRegion(recall.partner_name)

                    return (
                      <ListRow
                        key={recall.id}
                        title={recall.partner_name}
                        className="transition-all duration-200 ease-out hover:-translate-y-0.5 hover:shadow-[0_10px_24px_-12px_rgba(28,26,36,0.12)] active:scale-[0.985]"
                        badge={
                          <span
                            role="img"
                            aria-label={
                              isPending
                                ? 'Menunggu penjemputan'
                                : 'Sudah ditarik ke gudang'
                            }
                            title={
                              isPending
                                ? 'Menunggu penjemputan'
                                : 'Sudah ditarik ke gudang'
                            }
                            className={`inline-grid size-6 shrink-0 place-items-center rounded-full ${
                              isPending
                                ? 'bg-[var(--warning-soft)] text-[var(--warning)]'
                                : 'bg-[var(--success-soft)] text-[var(--success)]'
                            }`}
                          >
                            {isPending ? (
                              <RefreshCw
                                className="size-3.5 animate-spin [animation-duration:3s]"
                                aria-hidden="true"
                              />
                            ) : (
                              <Check
                                className="size-3.5"
                                strokeWidth={2.75}
                                aria-hidden="true"
                              />
                            )}
                          </span>
                        }
                        meta={
                          <>
                            <span>{formatRecallPeriodLabel(recall.created_at)}</span>
                            <span aria-hidden="true">·</span>
                            <span>{regionLabel}</span>
                            <span aria-hidden="true">·</span>
                            <span>{recall.items.length} produk</span>
                          </>
                        }
                        rightPrimary={formatRecallMoney(rowLoss.total_loss_rp)}
                        rightSecondary={
                          <span className="tabular-nums">
                            {rowLoss.total_qty.toLocaleString('id-ID')} pcs
                          </span>
                        }
                        ariaLabel={`Buka detail penarikan ${recall.partner_name}, ${formatRecallPeriodLabel(recall.created_at)}`}
                        onClick={() => {
                          resetPickupProofDraft()
                          setSelectedRecall(recall)
                        }}
                      />
                    )
                  })}
                </div>
              )}
            </section>

            <Dialog.Root
              open={selectedRecall !== null}
              onOpenChange={(open) => {
                if (!open && !completeRecall.isPending) {
                  setRecallConfirmOpen(false)
                  setSelectedRecall(null)
                  resetPickupProofDraft()
                }
              }}
            >
              <Dialog.Portal>
                <Dialog.Overlay className="fixed inset-0 z-50 bg-[var(--mitra-ink)]/40 backdrop-blur-xs" />
                <Dialog.Content className="admin-modal fixed inset-x-3 top-1/2 z-50 mx-auto flex max-h-[calc(100dvh-2rem)] w-auto max-w-xl -translate-y-1/2 flex-col overflow-hidden rounded-[var(--mitra-radius-modal)] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] shadow-[var(--mitra-shadow-float)] focus:outline-none sm:inset-x-6">
                  {selectedRecall ? (() => {
                    const lossSummary = calculateRecallLoss(selectedRecall.items)
                    const isPending = selectedRecall.status === 'pending'

                    return (
                      <>
                        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[var(--mitra-line)] bg-[var(--mitra-surface)] px-5 py-4">
                          <div className="min-w-0">
                            <Dialog.Title className="font-display text-lg font-bold text-[var(--mitra-ink)]">
                              Detail penarikan barang
                            </Dialog.Title>
                            <Dialog.Description className="mt-0.5 truncate text-xs text-[var(--mitra-ink-muted)] sm:text-sm">
                              {selectedRecall.partner_name} · {extractPartnerRegion(selectedRecall.partner_name)}
                            </Dialog.Description>
                          </div>
                          <Dialog.Close asChild>
                            <button
                              type="button"
                              aria-label="Tutup detail penarikan"
                              className="mitra-press grid size-11 shrink-0 place-items-center rounded-full border border-[var(--mitra-line)] bg-[var(--mitra-surface)] text-[var(--mitra-ink-muted)] hover:bg-[var(--mitra-surface-2)] hover:text-[var(--mitra-ink)] cursor-pointer"
                            >
                              <X className="size-4" aria-hidden="true" />
                            </button>
                          </Dialog.Close>
                        </div>

                        <div className="mitra-scroll-thin min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-5">
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div className="rounded-lg border border-line bg-paper/50 p-3">
                              <p className="text-xs font-medium text-muted">Diajukan pada</p>
                              <p className="mt-1 text-sm font-semibold text-ink-950">
                                {formatRecallDateTimeLabel(selectedRecall.created_at)}
                              </p>
                            </div>
                            <div className="rounded-lg border border-line bg-paper/50 p-3">
                              <p className="text-xs font-medium text-muted">Status penjemputan</p>
                              <p className={`mt-1 text-sm font-semibold ${isPending ? 'text-warn-fg' : 'text-ok-fg'}`}>
                                {isPending ? 'Menunggu dijemput' : 'Sudah dijemput'}
                              </p>
                              <p className="mt-0.5 text-xs text-muted">
                                {selectedRecall.completed_at
                                  ? `Dijemput ${formatRecallDateTimeLabel(selectedRecall.completed_at)}`
                                  : 'Tanggal penjemputan belum tercatat'}
                              </p>
                            </div>
                          </div>

                          <section>
                            <h3 className="text-xs font-semibold text-ink-900">Alasan penarikan</h3>
                            <p className="mt-1 rounded-lg bg-paper/50 px-3 py-2.5 text-sm leading-6 text-ink-700">
                              {selectedRecall.reason}
                            </p>
                          </section>

                          <section>
                            <div className="mb-2 flex items-center justify-between gap-3">
                              <h3 className="text-xs font-semibold text-ink-900">Rincian barang</h3>
                              <span className="text-xs font-semibold tabular-nums text-ink-700">
                                {lossSummary.total_qty.toLocaleString('id-ID')} pcs
                              </span>
                            </div>
                            <div className="divide-y divide-line rounded-lg border border-line">
                              {lossSummary.items.map((item) => {
                                const unitPrice = retailPriceForProduct(item.product_name) ?? 0
                                return (
                                  <div
                                    key={item.product_name}
                                    className="flex items-start justify-between gap-3 px-3 py-3"
                                  >
                                    <div className="min-w-0">
                                      <p className="text-sm font-medium text-ink-950">
                                        {item.product_name}
                                      </p>
                                      <p className="mt-0.5 text-xs text-muted tabular-nums">
                                        {item.quantity.toLocaleString('id-ID')} pcs × {formatRecallMoney(unitPrice)}/pcs
                                      </p>
                                    </div>
                                    <p className="shrink-0 text-sm font-semibold tabular-nums text-ink-900">
                                      {formatRecallMoney(item.loss_rp)}
                                    </p>
                                  </div>
                                )
                              })}
                            </div>
                          </section>

                          <div className="flex items-center justify-between gap-3 rounded-lg bg-crit-bg px-3.5 py-3">
                            <span className="text-sm font-semibold text-crit-fg">Estimasi kerugian</span>
                            <span className="text-base font-bold tabular-nums text-crit-fg">
                              {formatRecallMoney(lossSummary.total_loss_rp)}
                            </span>
                          </div>

                          {isPending ? (
                            <section className="space-y-3 rounded-lg border border-line bg-surface p-3.5">
                              <div>
                                <h3 className="text-xs font-semibold text-ink-900">
                                  Bukti penerimaan fisik di gudang (opsional)
                                </h3>
                                <p className="mt-0.5 text-xs text-muted">
                                  Lampirkan catatan fisik atau foto serah terima saat barang sudah kembali ke gudang Daisuki Pusat.
                                </p>
                              </div>
                              <div>
                                <label
                                  htmlFor="admin-recall-pickup-note"
                                  className="block text-xs font-medium text-ink-800"
                                >
                                  Catatan penjemputan / selisih fisik
                                </label>
                                <textarea
                                  id="admin-recall-pickup-note"
                                  rows={2}
                                  maxLength={300}
                                  value={pickupNote}
                                  onChange={(event) => setPickupNote(event.target.value)}
                                  placeholder="Contoh: Semua barang diterima lengkap oleh kurir Andi, 2 pcs kemasan penyok"
                                  className="mt-1 w-full rounded-md border border-line bg-paper/40 px-3 py-2 text-xs text-ink-950 placeholder:text-muted focus:border-ink-900 focus:outline-none"
                                />
                              </div>
                              <div className="space-y-1.5">
                                <input
                                  ref={pickupPhotoInputRef}
                                  type="file"
                                  accept="image/jpeg,image/png,image/webp"
                                  className="hidden"
                                  onChange={async (event) => {
                                    const file = event.target.files?.[0]
                                    event.target.value = ''
                                    if (!file) return
                                    setPickupPhotoError(null)
                                    setIsCompressingPickupPhoto(true)
                                    try {
                                      const compressed = await compressPhotoToJpegDataUrl(file)
                                      setPickupPhotoDataUrl(compressed)
                                    } catch (err) {
                                      setPickupPhotoError(
                                        err instanceof Error ? err.message : 'Gagal memproses foto.',
                                      )
                                    } finally {
                                      setIsCompressingPickupPhoto(false)
                                    }
                                  }}
                                />
                                <div className="flex flex-wrap items-center gap-2.5">
                                  <button
                                    type="button"
                                    disabled={isCompressingPickupPhoto || completeRecall.isPending}
                                    onClick={() => pickupPhotoInputRef.current?.click()}
                                    className="inline-flex min-h-10 items-center gap-2 rounded-md border border-dashed border-line bg-paper/60 px-3 text-xs font-semibold text-ink-900 hover:border-ink-900 disabled:opacity-50 cursor-pointer"
                                  >
                                    {isCompressingPickupPhoto ? (
                                      <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                                    ) : (
                                      <ImagePlus className="size-4" aria-hidden="true" />
                                    )}
                                    {pickupPhotoDataUrl ? 'Ganti foto serah terima' : 'Unggah foto serah terima'}
                                  </button>
                                  {pickupPhotoDataUrl ? (
                                    <div className="inline-flex items-center gap-2 rounded-md border border-line bg-paper/40 p-1.5 pr-2.5">
                                      <img
                                        src={pickupPhotoDataUrl}
                                        alt="Pratinjau foto serah terima"
                                        className="size-10 rounded object-cover"
                                      />
                                      <span className="text-xs font-medium text-ink-900">Foto siap disimpan</span>
                                      <button
                                        type="button"
                                        aria-label="Hapus foto serah terima"
                                        onClick={() => setPickupPhotoDataUrl(null)}
                                        className="grid size-6 place-items-center rounded-full border border-line bg-surface text-muted hover:text-ink-950 cursor-pointer"
                                      >
                                        <X className="size-3.5" aria-hidden="true" />
                                      </button>
                                    </div>
                                  ) : null}
                                </div>
                                {pickupPhotoError ? (
                                  <p className="text-xs font-medium text-crit-fg">{pickupPhotoError}</p>
                                ) : null}
                              </div>
                            </section>
                          ) : selectedRecall.pickup_note || selectedRecall.pickup_photo_url ? (
                            <section className="space-y-2 rounded-lg border border-line bg-paper/40 p-3.5">
                              <h3 className="text-xs font-semibold text-ink-900">
                                Bukti serah terima penjemputan
                              </h3>
                              {selectedRecall.pickup_note ? (
                                <p className="rounded-md border border-line bg-surface px-3 py-2 text-xs text-ink-800">
                                  {selectedRecall.pickup_note}
                                </p>
                              ) : null}
                              {selectedRecall.pickup_photo_url ? (
                                <a
                                  href={resolveImageUrl(selectedRecall.pickup_photo_url) ?? '#'}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-2.5 rounded-lg border border-line bg-surface p-2 pr-3 text-xs font-medium text-ink-900 hover:bg-paper"
                                >
                                  <img
                                    src={resolveImageUrl(selectedRecall.pickup_photo_url) ?? ''}
                                    alt="Foto bukti serah terima penjemputan"
                                    className="size-12 rounded-md object-cover"
                                  />
                                  <span>Lihat foto bukti serah terima</span>
                                </a>
                              ) : null}
                            </section>
                          ) : null}
                        </div>

                        <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-[var(--border)] bg-[var(--surface)] px-5 py-3.5 sm:flex-row sm:justify-end">
                          <Dialog.Close asChild>
                            <AdminButton variant="outline" size="md">
                              Tutup
                            </AdminButton>
                          </Dialog.Close>
                          {isPending ? (
                            <AdminButton
                              variant="primary"
                              size="md"
                              onClick={() => setRecallConfirmOpen(true)}
                              disabled={completeRecall.isPending || isCompressingPickupPhoto}
                            >
                              <CheckCircle2 className="size-4" aria-hidden="true" />
                              {completeRecall.isPending ? 'Menyimpan...' : 'Konfirmasi sudah ditarik ke gudang'}
                            </AdminButton>
                          ) : null}
                        </div>
                      </>
                    )
                  })() : null}
                </Dialog.Content>
              </Dialog.Portal>
            </Dialog.Root>

            <AdminModal
              open={recallConfirmOpen && selectedRecall !== null}
              onOpenChange={(nextOpen) => {
                if (!nextOpen && !completeRecall.isPending) {
                  setRecallConfirmOpen(false)
                }
              }}
              maxWidthClass="sm:max-w-md"
              closeLabel="Tutup konfirmasi penerimaan barang"
              title="Barang sudah diterima di gudang?"
              description={
                selectedRecall
                  ? `${selectedRecall.partner_name} · ${calculateRecallLoss(selectedRecall.items).total_qty.toLocaleString('id-ID')} pcs`
                  : undefined
              }
              footer={
                <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:items-center sm:justify-end">
                  <AdminButton
                    type="button"
                    variant="outline"
                    size="md"
                    disabled={completeRecall.isPending}
                    onClick={() => setRecallConfirmOpen(false)}
                    className="w-full sm:w-auto"
                  >
                    Belum diterima
                  </AdminButton>
                  <AdminButton
                    type="button"
                    variant="primary"
                    size="md"
                    disabled={completeRecall.isPending || !selectedRecall}
                    onClick={() => {
                      if (!selectedRecall) return
                      completeRecall.mutate({
                        id: selectedRecall.id,
                        pickup_note: pickupNote.trim() || undefined,
                        pickup_photo_data_url: pickupPhotoDataUrl ?? undefined,
                      })
                    }}
                    className="w-full sm:w-auto"
                  >
                    {completeRecall.isPending ? (
                      <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <CheckCircle2 className="size-4" aria-hidden="true" />
                    )}
                    <span>{completeRecall.isPending ? 'Menyimpan...' : 'Ya, sudah diterima'}</span>
                  </AdminButton>
                </div>
              }
            >
              <p className="text-[13.5px] leading-[20px] text-[var(--ink-muted)]">
                Pastikan seluruh barang penarikan sudah diterima fisik di gudang pusat sebelum mengonfirmasi. Status penarikan akan berubah menjadi selesai dan restock cabang dibuka kembali.
              </p>
            </AdminModal>
          </div>
        )
      })() : null}

      {mode === 'stocks' ? (
      <section
        aria-labelledby="stocks-title"
        className="rounded-[var(--r-card)] border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-card)] sm:p-6"
      >
        <SectionHeader
          title="Stok cabang mitra"
          titleId="stocks-title"
          description={`${branchGroups.length} cabang · ${
            finance
              ? `Urut omzet kotor minggu ini (Minggu ${finance.current_week})`
              : 'Data omzet sedang dimuat'
          }`}
        />

        <SurfaceCard className="mb-4 p-3">
          <div className="grid gap-2.5 md:grid-cols-[1fr_220px_180px]">
            <label className="relative block">
              <span className="sr-only">Cari stok</span>
              <Search
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--ink-muted)]"
                aria-hidden="true"
              />
              <input
                value={search}
                onChange={(event) => onSearch(event.target.value)}
                placeholder="Cari cabang atau nama produk"
                className={`${uiAdminInputClass} pl-9`}
              />
            </label>
            <select
              aria-label="Filter cabang"
              value={partner}
              onChange={(event) => onPartner(event.target.value)}
              className={uiAdminSelectClass}
            >
              <option value="semua">Semua cabang</option>
              {partnerNames.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
            <select
              aria-label="Filter status"
              value={status}
              onChange={(event) =>
                onStatus(event.target.value as typeof status)
              }
              className={uiAdminSelectClass}
            >
              <option value="semua">Semua status</option>
              <option value="kritis">Kritis</option>
              <option value="waspada">Waspada</option>
              <option value="aman">Aman</option>
              <option value="belum_update">Belum update</option>
            </select>
          </div>
        </SurfaceCard>

        {query.isLoading ? (
          <AdminSkeleton label="Memuat stok cabang..." rows={4} />
        ) : null}
        {query.isError ? (
          <AdminErrorState
            message={getErrorMessage(query.error)}
            onRetry={() => void query.refetch()}
          />
        ) : null}
        {!query.isLoading && !query.isError && branchGroups.length === 0 ? (
          <AdminEmptyState
            title="Stok tidak ditemukan"
            description="Ubah pencarian atau filter untuk melihat data lain."
          />
        ) : null}

        <div className="space-y-2">
          {branchGroups.slice(0, visibleBranches).map((group) => {
            const revenueLabel = finance
              ? Number(branchGross.get(group.partner_id)?.gross ?? 0).toLocaleString('id-ID', {
                  style: 'currency',
                  currency: 'IDR',
                  maximumFractionDigits: 0,
                })
              : financeQuery.isError
                ? 'Belum tersedia'
                : 'Memuat...'

            return (
              <button
                key={group.partner_id}
                type="button"
                onClick={() => setSelectedPartnerId(group.partner_id)}
                className="flex min-h-[56px] w-full cursor-pointer items-center justify-between gap-3 rounded-[var(--r-card)] border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-left shadow-[var(--shadow-card)] transition-colors duration-150 ease-out hover:bg-[var(--surface-muted)]/60 sm:px-5"
              >
                <span className="min-w-0 flex-1 truncate text-[15px] leading-[22px] font-semibold text-[var(--ink)]">
                  {group.partner_name}
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="text-[15px] leading-[22px] font-bold tabular-nums text-[var(--ink)]">
                    {revenueLabel}
                  </span>
                  <ChevronRight
                    className="size-4 shrink-0 text-[var(--ink-muted)]"
                    aria-hidden="true"
                  />
                </span>
              </button>
            )
          })}

          {branchGroups.length > visibleBranches ? (
            <AdminButton
              variant="outline"
              size="md"
              onClick={() => setVisibleBranches((current) => current + 100)}
              className="w-full"
            >
              Tampilkan cabang lainnya
            </AdminButton>
          ) : null}
        </div>
      </section>
      ) : null}

      <PartnerStockDetailModal
        group={selectedGroup}
        open={selectedPartnerId !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedPartnerId(null)
        }}
        onRecall={
          selectedGroup &&
          selectedGroup.items.some(
            (item) =>
              item.current_qty > 0 &&
              !pendingProductIdsByPartner
                .get(selectedGroup.partner_id)
                ?.has(item.product_id),
          )
            ? () => {
                openRecallModal(selectedGroup.partner_id)
                setSelectedPartnerId(null)
              }
            : undefined
        }
      />
      <Dialog.Root
        open={recallModalOpen}
        onOpenChange={(open) => {
          if (!open && !createRecall.isPending) {
            setRecallModalOpen(false)
            setRecallSelectedPartnerIds([])
            setSelectedRecallProductIds([])
            setRecallReason('')
            setConfirmPartnerName('')
          }
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-ink-900/55 backdrop-blur-xs" />
          <Dialog.Content className="fixed inset-x-3 top-1/2 z-50 mx-auto flex max-h-[90dvh] w-auto max-w-lg -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-2xl focus:outline-none sm:inset-x-6">
            {/* Sticky Header */}
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-line px-5 py-4">
              <div>
                <Dialog.Title className="font-display text-base font-semibold text-ink-950 sm:text-lg">
                  Tarik stok mitra
                </Dialog.Title>
                <Dialog.Description className="mt-0.5 text-xs text-muted">
                  Stok produk terpilih akan dinolkan dan mitra menerima jadwal penjemputan.
                </Dialog.Description>
              </div>
              <Dialog.Close asChild>
                <button
                  type="button"
                  disabled={createRecall.isPending}
                  aria-label="Tutup modal penarikan stok"
                  className="grid size-9 shrink-0 place-items-center rounded-lg text-muted transition-colors hover:bg-paper hover:text-ink-950 focus-visible:outline-2 focus-visible:outline-ink-900 cursor-pointer"
                >
                  <X className="size-4.5" aria-hidden="true" />
                </button>
              </Dialog.Close>
            </div>

            {/* Scrollable Body */}
            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
              {/* 1. Pilih Mitra Cabang */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-ink-950">
                    Mitra cabang
                    {recallSelectedPartnerIds.length > 0 ? (
                      <span className="ml-1.5 font-normal text-muted tabular-nums">
                        ({recallSelectedPartnerIds.length} dipilih)
                      </span>
                    ) : null}
                  </span>
                  <div className="flex items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setRecallSelectedPartnerIds((prev) =>
                          Array.from(
                            new Set([
                              ...prev,
                              ...filteredModalPartners.map((g) => g.partner_id),
                            ]),
                          ),
                        )
                        setConfirmPartnerName('')
                      }}
                      disabled={filteredModalPartners.length === 0 || createRecall.isPending}
                      className="font-medium text-ink-700 hover:text-ink-950 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                    >
                      Pilih semua ({filteredModalPartners.length})
                    </button>
                    {recallSelectedPartnerIds.length > 0 ? (
                      <>
                        <span className="text-line" aria-hidden="true">·</span>
                        <button
                          type="button"
                          onClick={() => {
                            setRecallSelectedPartnerIds([])
                            setSelectedRecallProductIds([])
                            setConfirmPartnerName('')
                          }}
                          disabled={createRecall.isPending}
                          className="font-medium text-crit-fg hover:underline cursor-pointer"
                        >
                          Hapus pilihan
                        </button>
                      </>
                    ) : null}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <select
                    aria-label="Filter daerah mitra"
                    value={recallModalRegion}
                    onChange={(event) => setRecallModalRegion(event.target.value)}
                    disabled={createRecall.isPending}
                    className="h-10 rounded-lg border border-line bg-surface px-3 text-sm text-ink-900 focus:border-ink-900 focus:outline-none"
                  >
                    <option value="semua">Semua daerah ({recallablePartners.length})</option>
                    {recallModalRegions.map((region) => (
                      <option key={region} value={region}>
                        {region} (
                        {
                          recallablePartners.filter(
                            (g) => extractPartnerRegion(g.partner_name) === region,
                          ).length
                        }
                        )
                      </option>
                    ))}
                  </select>

                  <div className="relative">
                    <Search
                      className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      aria-label="Cari nama mitra atau kota"
                      value={recallModalSearch}
                      onChange={(event) => setRecallModalSearch(event.target.value)}
                      placeholder="Cari mitra atau kota..."
                      className="h-10 w-full rounded-lg border border-line bg-surface pl-9 pr-3 text-sm text-ink-900 placeholder:text-muted focus:border-ink-900 focus:outline-none"
                    />
                  </div>
                </div>

                {recallSelectedPartners.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {recallSelectedPartners.slice(0, 6).map((group) => {
                      const pendingIds = pendingProductIdsByPartner.get(group.partner_id)
                      const totalAvail = group.items
                        .filter((item) => item.current_qty > 0 && !pendingIds?.has(item.product_id))
                        .reduce((sum, item) => sum + item.current_qty, 0)
                      return (
                        <span
                          key={group.partner_id}
                          className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-crit/30 bg-crit-bg/45 py-1 pl-2.5 pr-1.5 text-xs text-ink-900"
                        >
                          <span className="truncate max-w-[180px] font-medium">{group.partner_name}</span>
                          <span className="shrink-0 tabular-nums text-muted">
                            {totalAvail.toLocaleString('id-ID')} pcs
                          </span>
                          <button
                            type="button"
                            disabled={createRecall.isPending}
                            aria-label={`Batalkan pilihan ${group.partner_name}`}
                            onClick={() => {
                              setRecallSelectedPartnerIds((prev) =>
                                prev.filter((id) => id !== group.partner_id),
                              )
                              setConfirmPartnerName('')
                            }}
                            className="grid size-5 shrink-0 place-items-center rounded-full text-crit-fg hover:bg-crit/15 cursor-pointer"
                          >
                            <X className="size-3" aria-hidden="true" />
                          </button>
                        </span>
                      )
                    })}
                    {recallSelectedPartners.length > 6 ? (
                      <span className="text-xs text-muted tabular-nums">
                        +{recallSelectedPartners.length - 6} mitra lainnya
                      </span>
                    ) : null}
                  </div>
                ) : null}

                <div className="max-h-44 divide-y divide-line overflow-y-auto rounded-lg border border-line">
                  {filteredModalPartners.length === 0 ? (
                    <p className="p-4 text-center text-xs text-muted">
                      Tidak ada mitra yang cocok dengan filter ini.
                    </p>
                  ) : (
                    filteredModalPartners.map((group) => {
                      const pendingIds = pendingProductIdsByPartner.get(group.partner_id)
                      const availItems = group.items.filter(
                        (item) => item.current_qty > 0 && !pendingIds?.has(item.product_id),
                      )
                      const totalAvail = availItems.reduce((sum, item) => sum + item.current_qty, 0)
                      const checked = recallSelectedPartnerIds.includes(group.partner_id)
                      return (
                        <label
                          key={group.partner_id}
                          className={`flex cursor-pointer items-center justify-between gap-3 px-3 py-2.5 text-sm transition-colors ${
                            checked ? 'bg-crit-bg/35' : 'hover:bg-paper/60'
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-2.5">
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={createRecall.isPending}
                              onChange={(event) => {
                                const isChecked = event.target.checked
                                setRecallSelectedPartnerIds((prev) =>
                                  isChecked
                                    ? Array.from(new Set([...prev, group.partner_id]))
                                    : prev.filter((id) => id !== group.partner_id),
                                )
                                setConfirmPartnerName('')
                              }}
                              className="size-4 shrink-0 rounded border-line accent-crit"
                            />
                            <span className="truncate font-medium text-ink-950">{group.partner_name}</span>
                          </span>
                          <span className="shrink-0 text-xs text-muted tabular-nums">
                            {extractPartnerRegion(group.partner_name)} ·{' '}
                            <strong className="font-semibold text-ink-900">
                              {totalAvail.toLocaleString('id-ID')} pcs
                            </strong>
                          </span>
                        </label>
                      )
                    })
                  )}
                </div>
              </div>

              {/* 2. Produk yang Ditarik */}
              {recallSelectedPartners.length > 0 ? (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-sm font-semibold text-ink-950">
                        Produk yang ditarik
                      </span>
                      <span className="ml-1.5 text-xs text-muted">
                        · {recallTarget ? recallTarget.partner_name : `Gabungan ${recallSelectedPartners.length} mitra`}
                      </span>
                      {query.isFetching ? (
                        <span className="ml-2 text-[11px] text-muted">Menyinkronkan stok...</span>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => setSelectedRecallProductIds(recallModalEligibleProductIds)}
                        disabled={
                          recallModalEligibleProductIds.length === 0 ||
                          selectedRecallProductIds.length === recallModalEligibleProductIds.length
                        }
                        className="font-medium text-ink-700 hover:text-ink-950 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                      >
                        Semua ({recallModalEligibleProductIds.length})
                      </button>
                      <span className="text-line" aria-hidden="true">·</span>
                      <button
                        type="button"
                        onClick={() => setSelectedRecallProductIds([])}
                        disabled={selectedRecallProductIds.length === 0}
                        className="font-medium text-muted hover:text-ink-950 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                      >
                        Kosongkan
                      </button>
                    </div>
                  </div>

                  <div className="divide-y divide-line rounded-lg border border-line">
                    {recallModalProductCatalog.map((item) => {
                      const isDisabled = item.total_qty <= 0
                      const isChecked = selectedRecallProductIds.includes(item.product_id)
                      const itemLossRp = (retailPriceForProduct(item.product_name) ?? 0) * item.total_qty
                      return (
                        <label
                          key={item.product_id}
                          className={`flex items-center justify-between gap-3 px-3 py-2.5 text-sm ${
                            isDisabled
                              ? 'cursor-not-allowed bg-paper/50 opacity-50'
                              : isChecked
                                ? 'cursor-pointer bg-crit-bg/25'
                                : 'cursor-pointer hover:bg-paper/60'
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-2.5">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              disabled={isDisabled || createRecall.isPending}
                              onChange={(event) => {
                                const checked = event.target.checked
                                setSelectedRecallProductIds((current) =>
                                  checked
                                    ? Array.from(new Set([...current, item.product_id]))
                                    : current.filter((id) => id !== item.product_id),
                                )
                              }}
                              className="size-4 shrink-0 rounded border-line accent-crit"
                            />
                            <span className="truncate font-medium text-ink-950">
                              {item.product_name}
                            </span>
                            {recallTarget && recallTargetPendingIds.has(item.product_id) ? (
                              <span className="shrink-0 rounded-full bg-warn-bg px-2 py-0.5 text-[10px] font-semibold text-warn-fg">
                                Menunggu jemput
                              </span>
                            ) : null}
                          </span>
                          <span className="shrink-0 text-right text-xs tabular-nums">
                            <strong className="font-semibold text-ink-950">
                              {item.total_qty.toLocaleString('id-ID')} pcs
                            </strong>
                            <span className="ml-1.5 text-muted">
                              ({formatRecallMoney(itemLossRp)})
                            </span>
                          </span>
                        </label>
                      )
                    })}
                  </div>

                  {(() => {
                    const selectedLoss = calculateRecallLoss(
                      recallSelectedPartners.flatMap((group) => {
                        const pendingIds = pendingProductIdsByPartner.get(group.partner_id)
                        return group.items
                          .filter(
                            (item) =>
                              item.current_qty > 0 &&
                              !pendingIds?.has(item.product_id) &&
                              selectedRecallProductIds.includes(item.product_id),
                          )
                          .map((item) => ({ product_name: item.product_name, quantity: item.current_qty }))
                      }),
                    )
                    return (
                      <div className="flex items-center justify-between gap-3 rounded-lg bg-crit-bg/50 px-3.5 py-2.5 text-xs text-crit-fg">
                        <span>
                          {recallSelectedPartners.length} mitra · {selectedRecallProductIds.length} produk ·{' '}
                          <strong className="tabular-nums">{selectedLoss.total_qty.toLocaleString('id-ID')} pcs</strong>
                        </span>
                        <span className="font-display text-sm font-bold tabular-nums">
                          {formatRecallMoney(selectedLoss.total_loss_rp)}
                        </span>
                      </div>
                    )
                  })()}
                </div>
              ) : (
                <div className="rounded-lg border border-dashed border-line bg-paper/50 px-4 py-3 text-center text-xs text-muted">
                  Pilih minimal 1 mitra cabang di atas untuk melihat rincian stok produk yang bisa ditarik.
                </div>
              )}

              {/* 3. Alasan Penarikan */}
              <div className="space-y-2">
                <label
                  className="block text-sm font-semibold text-ink-950"
                  htmlFor="stock-recall-reason"
                >
                  Alasan penarikan
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    'Barang agak lama tidak terjual di cabang',
                    'Rotasi stok dan evaluasi display cabang',
                  ].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setRecallReason(preset)}
                      className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                        recallReason === preset
                          ? 'border-ink-900 bg-ink-900 text-white'
                          : 'border-line bg-paper text-ink-700 hover:border-ink-400 hover:text-ink-950'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                <textarea
                  id="stock-recall-reason"
                  value={recallReason}
                  onChange={(event) => setRecallReason(event.target.value)}
                  maxLength={500}
                  rows={2}
                  placeholder="Tulis alasan penarikan (min. 10 karakter)..."
                  className="w-full rounded-lg border border-line bg-surface p-3 text-sm text-ink-950 placeholder:text-muted focus:border-ink-900 focus:outline-none"
                />
              </div>

              {/* 4. Konfirmasi */}
              <div className="space-y-1.5">
                <label
                  className="block text-sm font-semibold text-ink-950"
                  htmlFor="stock-recall-confirm"
                >
                  Konfirmasi penarikan
                </label>
                <p className="text-xs text-muted">
                  Ketik <strong className="font-semibold text-crit-fg">{recallConfirmPhrase || 'nama mitra'}</strong> untuk melanjutkan.
                </p>
                <input
                  id="stock-recall-confirm"
                  value={confirmPartnerName}
                  onChange={(event) => setConfirmPartnerName(event.target.value)}
                  placeholder={recallConfirmPhrase || 'Ketik nama mitra...'}
                  className="h-10 w-full rounded-lg border border-line bg-surface px-3 text-sm text-ink-950 placeholder:text-muted focus:border-ink-900 focus:outline-none"
                />
              </div>
            </div>

            {/* Sticky Footer */}
            <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-line bg-surface px-5 py-3.5 sm:flex-row sm:justify-end">
              <Dialog.Close asChild>
                <button
                  type="button"
                  disabled={createRecall.isPending}
                  className="min-h-10 rounded-lg border border-line px-4 text-sm font-semibold text-ink-800 hover:bg-paper cursor-pointer"
                >
                  Batal
                </button>
              </Dialog.Close>
              <button
                type="button"
                onClick={() => createRecall.mutate()}
                disabled={
                  createRecall.isPending ||
                  recallSelectedPartners.length === 0 ||
                  selectedRecallProductIds.length === 0 ||
                  recallReason.trim().length < 10 ||
                  confirmPartnerName.trim() !== recallConfirmPhrase
                }
                className="min-h-10 rounded-lg bg-crit px-4 text-sm font-semibold text-white hover:bg-crit-fg disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-crit cursor-pointer"
              >
                {createRecall.isPending
                  ? 'Memproses...'
                  : recallSelectedPartners.length > 1
                    ? `Tarik stok ${recallSelectedPartners.length} mitra`
                    : 'Tarik stok & jadwalkan'}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  )
}

function OrderPanel({
  query,
  stocks,
  approved,
  adminNotes,
  onAdminNoteChange,
  pending,
  onApprovedChange,
  onApprove,
  onReject,
  onShip,
  onPack,
  selectedOrderId: controlledSelectedOrderId,
  onSelectOrder,
  activeCategory: controlledCategory,
  onActiveCategoryChange,
}: {
  query: UseQueryResult<Order[]>
  stocks?: StockItem[]
  approved: Partial<Record<string, Partial<Record<string, number>>>>
  adminNotes: Partial<Record<string, string>>
  onAdminNoteChange: (orderId: string, note: string) => void
  pending: boolean
  onApprovedChange: (orderId: string, productId: string, qty: number) => void
  onApprove: (order: Order) => Promise<unknown>
  onReject: (id: string, reason: string) => Promise<unknown>
  onShip: (id: string) => Promise<unknown>
  onPack: (id: string) => Promise<unknown>
  selectedOrderId?: string | null
  onSelectOrder?: (orderId: string | null) => void
  activeCategory?: OrderCategoryTab
  onActiveCategoryChange?: (category: OrderCategoryTab) => void
}) {
  const [internalCategory, setInternalCategory] =
    useState<OrderCategoryTab>('menunggu')
  const [internalSelectedOrderId, setInternalSelectedOrderId] =
    useState<string | null>(null)
  const [receiptOrderId, setReceiptOrderId] = useState<string | null>(null)
  const [visibleOrders, setVisibleOrders] = useState(30)

  const activeCategory = controlledCategory ?? internalCategory
  const setActiveCategory = onActiveCategoryChange ?? setInternalCategory
  useEffect(() => {
    setVisibleOrders(30)
  }, [activeCategory])
  const selectedOrderId =
    controlledSelectedOrderId !== undefined
      ? controlledSelectedOrderId
      : internalSelectedOrderId
  const setSelectedOrderId = onSelectOrder ?? setInternalSelectedOrderId

  const orderTriggerRefs = useRef<
    Partial<Record<string, HTMLElement | null>>
  >({})

  const allOrders = query.data ?? []

  const pendingCount = useMemo(
    () => allOrders.filter((order) => order.status === 'diproses' || order.status === 'ditunda').length,
    [allOrders],
  )
  const approvedCount = useMemo(
    () => allOrders.filter((order) => order.status === 'disetujui' || order.status === 'dipacking').length,
    [allOrders],
  )
  const shippingCount = useMemo(
    () => allOrders.filter((order) => order.status === 'dalam_pengiriman').length,
    [allOrders],
  )
  const completedCount = useMemo(
    () => allOrders.filter((order) => order.status === 'selesai').length,
    [allOrders],
  )
  const rejectedCount = useMemo(
    () =>
      allOrders.filter((order) =>
        ['ditolak', 'dibatalkan'].includes(order.status),
      ).length,
    [allOrders],
  )

  const filteredOrders = useMemo(() => {
    if (activeCategory === 'menunggu') {
      return allOrders.filter((order) => order.status === 'diproses' || order.status === 'ditunda')
    }
    if (activeCategory === 'disetujui') {
      return allOrders.filter((order) => order.status === 'disetujui' || order.status === 'dipacking')
    }
    if (activeCategory === 'dalam_pengiriman') {
      return allOrders.filter((order) => order.status === 'dalam_pengiriman')
    }
    if (activeCategory === 'selesai') {
      return allOrders.filter((order) => order.status === 'selesai')
    }
    return allOrders.filter((order) =>
      ['ditolak', 'dibatalkan'].includes(order.status),
    )
  }, [activeCategory, allOrders])
  const selectedOrder = allOrders.find((order) => order.id === selectedOrderId)
  const receiptOrder = allOrders.find((order) => order.id === receiptOrderId)

  const categoryTabs: Array<{
    id: OrderCategoryTab
    label: string
    count: number
    icon: ReactNode
  }> = [
    {
      id: 'menunggu',
      label: 'Menunggu persetujuan',
      count: pendingCount,
      icon: <Clock className="size-4" />,
    },
    {
      id: 'disetujui',
      label: 'Disetujui',
      count: approvedCount,
      icon: <Package className="size-4" />,
    },
    {
      id: 'dalam_pengiriman',
      label: 'Dalam pengiriman',
      count: shippingCount,
      icon: <Truck className="size-4" />,
    },
    {
      id: 'selesai',
      label: 'Selesai',
      count: completedCount,
      icon: <CheckCircle2 className="size-4" />,
    },
    {
      id: 'ditolak',
      label: 'Ditolak',
      count: rejectedCount,
      icon: <XCircle className="size-4" />,
    },
  ]

  return (
    <section aria-labelledby="orders-title" className="space-y-6">
      <PageHeader
        title="Persetujuan pesanan"
        titleId="orders-title"
        count={allOrders.length ? `${allOrders.length} pesanan` : undefined}
      />

      <FilterChipGroup
        ariaLabel="Kategori status pesanan"
        value={activeCategory}
        onChange={setActiveCategory}
        items={categoryTabs}
      />

      {query.isLoading ? <AdminSkeleton label="Memuat pesanan..." rows={5} /> : null}
      {query.isError ? (
        <AdminErrorState
          message={getErrorMessage(query.error)}
          onRetry={() => void query.refetch()}
        />
      ) : null}
      {!query.isLoading && !query.isError && filteredOrders.length === 0 ? (
        <AdminEmptyState
          icon={<ClipboardCheck className="size-5" />}
          title={
            activeCategory === 'menunggu'
              ? 'Tidak ada pesanan menunggu persetujuan'
              : activeCategory === 'disetujui'
                ? 'Belum ada pesanan disetujui'
                : activeCategory === 'dalam_pengiriman'
                  ? 'Tidak ada pesanan dalam pengiriman'
                  : activeCategory === 'selesai'
                    ? 'Belum ada pesanan selesai'
                    : 'Tidak ada pesanan yang ditolak'
          }
          description={
            activeCategory === 'menunggu'
              ? 'Semua permintaan restock dari mitra cabang telah diproses.'
              : activeCategory === 'disetujui'
                ? 'Pesanan yang telah disetujui dan siap dikemas atau dikirim akan tampil di sini.'
                : activeCategory === 'dalam_pengiriman'
                  ? 'Saat ini belum ada armada logistik atau pengiriman barang yang sedang menuju cabang.'
                  : activeCategory === 'selesai'
                    ? 'Pesanan yang telah diterima dan dikonfirmasi oleh mitra cabang akan tampil di sini.'
                    : 'Ubah kategori tab di atas untuk memeriksa daftar pesanan lainnya.'
          }
        />
      ) : null}

      {filteredOrders.length > 0 ? (
        <div className="space-y-2">
          {filteredOrders.slice(0, visibleOrders).map((order) => {
            const createdDate = new Date(order.created_at)
            const isValidDate = !Number.isNaN(createdDate.getTime())
            const dayDateMonth = isValidDate
              ? createdDate.toLocaleDateString('id-ID', {
                  weekday: 'long',
                  day: 'numeric',
                  month: 'long',
                })
              : ''
            const timeLabel = isValidDate
              ? createdDate.toLocaleTimeString('id-ID', {
                  hour: '2-digit',
                  minute: '2-digit',
                })
              : ''
            const dateTimeLabel =
              dayDateMonth && timeLabel
                ? `${dayDateMonth} · ${timeLabel}`
                : dayDateMonth || timeLabel

            const statusBadge =
              order.status === 'selesai' ? (
                <StatusBadge tone="success">Selesai</StatusBadge>
              ) : order.status === 'dipacking' ? (
                <StatusBadge tone="neutral">Dipacking</StatusBadge>
              ) : order.status === 'disetujui' ? (
                <StatusBadge tone="success">Disetujui</StatusBadge>
              ) : order.status === 'dalam_pengiriman' ? (
                <StatusBadge tone="warning">Dalam pengiriman</StatusBadge>
              ) : order.status === 'ditunda' ? (
                <StatusBadge tone="warning">Menunggu stok</StatusBadge>
              ) : order.status === 'ditolak' ? (
                <StatusBadge tone="danger">Ditolak</StatusBadge>
              ) : order.status === 'dibatalkan' ? (
                <StatusBadge tone="neutral">Dibatalkan</StatusBadge>
              ) : (
                <StatusBadge tone="neutral">Menunggu persetujuan</StatusBadge>
              )

            return (
              <button
                key={order.id}
                ref={(element) => {
                  orderTriggerRefs.current[order.id] = element
                }}
                type="button"
                onClick={() => setSelectedOrderId(order.id)}
                className="flex min-h-[64px] w-full cursor-pointer items-center justify-between gap-3 rounded-[var(--r-card)] border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-left shadow-[var(--shadow-card)] transition-colors duration-150 ease-out hover:bg-[var(--surface-muted)]/60 sm:px-5"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[15px] leading-[22px] font-semibold text-[var(--ink)]">
                    {order.partner_name}
                  </div>
                  {dateTimeLabel ? (
                    <div className="mt-0.5 truncate text-[13px] leading-[18px] font-medium tabular-nums text-[var(--ink-muted)]">
                      {dateTimeLabel}
                    </div>
                  ) : null}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {statusBadge}
                  <ChevronRight
                    className="size-4 shrink-0 text-[var(--ink-muted)]"
                    aria-hidden="true"
                  />
                </div>
              </button>
            )
          })}
          {filteredOrders.length > visibleOrders ? (
            <AdminButton
              variant="outline"
              size="md"
              onClick={() => setVisibleOrders((current) => current + 30)}
              className="w-full"
            >
              Tampilkan pesanan lainnya
            </AdminButton>
          ) : null}
        </div>
      ) : null}

      <ApprovalDialog
        order={selectedOrder ?? null}
        open={selectedOrderId !== null}
        stocks={stocks}
        approved={approved}
        adminNotes={adminNotes}
        pending={pending}
        onOpenChange={(open) => {
          if (!open) {
            const trigger = selectedOrderId
              ? orderTriggerRefs.current[selectedOrderId]
              : null
            setSelectedOrderId(null)
            window.requestAnimationFrame(() => trigger?.focus())
          }
        }}
        onApprovedChange={onApprovedChange}
        onAdminNoteChange={onAdminNoteChange}
        onApprove={async (order) => {
          await onApprove(order)
          setActiveCategory('selesai')
        }}
        onReject={onReject}
        onPack={onPack}
        onShip={onShip}
      />
      {receiptOrder?.status === 'dalam_pengiriman' &&
      receiptOrder.delivery_code &&
      receiptOrder.delivery_qr_token ? (
        <DeliveryReceiptModal
          order={receiptOrder}
          open={receiptOrderId !== null}
          onOpenChange={(open) => {
            if (!open) setReceiptOrderId(null)
          }}
          afterShipment
        />
      ) : null}
    </section>
  )
}

function ApprovalDialog({
  order,
  open,
  stocks,
  approved,
  adminNotes,
  pending,
  onOpenChange,
  onApprovedChange,
  onAdminNoteChange,
  onApprove,
  onReject,
  onShip,
  onPack,
}: {
  order: Order | null
  open: boolean
  stocks?: StockItem[]
  approved: Partial<Record<string, Partial<Record<string, number>>>>
  adminNotes: Partial<Record<string, string>>
  pending: boolean
  onOpenChange: (open: boolean) => void
  onApprovedChange: (orderId: string, productId: string, qty: number) => void
  onAdminNoteChange: (orderId: string, note: string) => void
  onApprove: (order: Order) => Promise<unknown>
  onReject: (id: string, reason: string) => Promise<unknown>
  onShip: (id: string) => Promise<unknown>
  onPack: (id: string) => Promise<unknown>
}) {
  const [rejectionMode, setRejectionMode] = useState(false)
  const [rejectionReason, setRejectionReason] = useState('')
  const [actionError, setActionError] = useState('')
  const [shippingConfirmMode, setShippingConfirmMode] = useState(false)
  const [editingApproved, setEditingApproved] = useState(false)
  const [printOpen, setPrintOpen] = useState(false)
  const rejectionFormRef = useRef<HTMLDivElement>(null)
  const queryClient = useQueryClient()
  const receiptProof = useQuery<ReceiptProofData>({
    queryKey: ['admin-receipt-proof', order?.id],
    queryFn: () => getOrderReceiptProof(order!.id),
    enabled: open && Boolean(order?.receipt_photo_present),
    staleTime: Infinity,
  })
  const requestReceiptProof = useMutation({
    mutationFn: (orderId: string) => apiRequestReceiptProof(orderId),
    onSuccess: async () => {
      toast.success('Permintaan foto bukti dikirim ke mitra')
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin-orders'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-notifications'] }),
      ])
    },
    onError: (error: unknown) => toast.error(getErrorMessage(error)),
  })

  useEffect(() => {
    setRejectionMode(false)
    setRejectionReason('')
    setActionError('')
    setShippingConfirmMode(false)
    setEditingApproved(false)
  }, [order?.id, order?.status])

  useEffect(() => {
    if (rejectionMode) {
      window.requestAnimationFrame(() => {
        rejectionFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
      })
    }
  }, [rejectionMode])

  if (!order) return null

  const editable = order.status === 'diproses' || order.status === 'disetujui'
  const showQuantityEditor =
    order.status === 'diproses' || (order.status === 'disetujui' && editingApproved)
  const values = order.items.map((item) => {
    const matchingStock = stocks?.find(
      (s) => s.partner_id === order.partner_id && s.product_id === item.product_id,
    )
    const currentQty = item.partner_current_stock ?? matchingStock?.current_qty ?? 0
    const parLevel = item.partner_par_level ?? matchingStock?.par_level
    const stockStatus: StockStatus | null = parLevel
      ? getStockStatus(currentQty, parLevel)
      : matchingStock?.status ?? null

    const qty =
      approved[order.id]?.[item.product_id] ??
      item.qty_approved ??
      item.qty_requested
    const availableForOrder = item.central_stock + item.qty_reserved
    const max = Math.min(item.qty_requested, availableForOrder)

    const projectedQty = currentQty + qty

    return {
      item,
      qty,
      max,
      availableForOrder,
      currentQty,
      stockStatus,
      projectedQty,
    }
  })

  const totalRequested = order.items.reduce(
    (total, item) => total + item.qty_requested,
    0,
  )
  const totalApproved = values.reduce((total, entry) => total + entry.qty, 0)
  const hasInvalidQuantity = values.some(
    ({ qty, max }) => !Number.isInteger(qty) || qty < 0 || qty > max,
  )
  const hasAdjustment = values.some(
    ({ item, qty }) => qty !== item.qty_requested,
  )
  const currentNote = adminNotes[order.id] ?? order.admin_note ?? ''
  const noteRequired = hasAdjustment && !currentNote.trim()
  const hasChanges =
    values.some(
      ({ item, qty }) => qty !== (item.qty_approved ?? item.qty_requested),
    ) || currentNote !== (order.admin_note ?? '')
  const approvalDisabled =
    pending || hasInvalidQuantity || totalApproved < 1 || noteRequired

  const partnerTypeLabel =
    order.partner_type === 'kafe'
      ? 'Kafe'
      : order.partner_type === 'hotel'
        ? 'Hotel'
        : order.partner_type === 'restoran'
          ? 'Restoran'
          : order.partner_type === 'minimarket'
            ? 'Minimarket'
            : order.partner_type

  const quickNoteTemplates = [
    'Stok gudang pusat dialokasikan sebagian',
    'Jumlah disesuaikan dengan kebutuhan cabang',
    'Pengiriman batch berikutnya dalam 3 hari',
  ]

  const quickRejectionTemplates = [
    'Stok gudang pusat sedang tidak mencukupi',
    'Sisa stok cabang masih mencukupi',
    'Jumlah pesanan melebihi kuota alokasi',
    'Perlu penyesuaian jadwal atau koordinasi ulang',
  ]

  const runAction = async (action: () => Promise<unknown>, close = true) => {
    setActionError('')
    try {
      await action()
      if (close) onOpenChange(false)
    } catch (error) {
      setActionError(getErrorMessage(error))
    }
  }

  const orderStatusBadge = (() => {
    switch (order.status) {
      case 'selesai':
        return <StatusBadge tone="success">Selesai</StatusBadge>
      case 'disetujui':
        return <StatusBadge tone="success">Disetujui</StatusBadge>
      case 'dipacking':
        return <StatusBadge tone="neutral">Dipacking</StatusBadge>
      case 'dalam_pengiriman':
        return <StatusBadge tone="warning">Dalam pengiriman</StatusBadge>
      case 'ditunda':
        return <StatusBadge tone="warning">Menunggu pasokan</StatusBadge>
      case 'ditolak':
        return <StatusBadge tone="danger">Ditolak</StatusBadge>
      case 'dibatalkan':
        return <StatusBadge tone="neutral">Dibatalkan</StatusBadge>
      default:
        return <StatusBadge tone="neutral">Menunggu persetujuan</StatusBadge>
    }
  })()

  const hasFooterActions =
    (order.status === 'dalam_pengiriman' &&
      Boolean(order.delivery_code && order.delivery_qr_token)) ||
    order.status === 'diproses' ||
    order.status === 'disetujui' ||
    order.status === 'dipacking'

  const footerContent = hasFooterActions ? (
    <>
      {order.status === 'dalam_pengiriman' && order.delivery_code && order.delivery_qr_token ? (
        <AdminButton variant="outline" size="md" onClick={() => setPrintOpen(true)}>
          Cetak resi / surat jalan
        </AdminButton>
      ) : null}
      {order.status === 'diproses' && rejectionMode ? (
        <>
          <AdminButton variant="outline" size="md" onClick={() => setRejectionMode(false)}>
            Batal penolakan
          </AdminButton>
          <AdminButton
            variant="danger"
            size="md"
            disabled={pending || !rejectionReason.trim()}
            onClick={() =>
              void runAction(() =>
                onReject(order.id, rejectionReason.trim()),
              )
            }
          >
            {pending ? <Loader2 className="size-4 animate-spin" /> : <XCircle className="size-4" />}
            <span>Konfirmasi tolak permintaan</span>
          </AdminButton>
        </>
      ) : null}
      {order.status === 'diproses' && !rejectionMode ? (
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:items-center sm:justify-end">
          <AdminButton
            variant="danger-soft"
            size="md"
            disabled={pending}
            onClick={() => setRejectionMode(true)}
            className="w-full sm:w-auto"
          >
            Tolak
          </AdminButton>
          <AdminButton
            variant="primary"
            size="md"
            disabled={approvalDisabled}
            onClick={() => void runAction(() => onApprove(order), false)}
            className="w-full sm:w-auto"
          >
            {pending ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />}
            <span>Setujui</span>
          </AdminButton>
        </div>
      ) : null}
      {order.status === 'disetujui' ? (
        editingApproved ? (
          <div className="grid w-full grid-cols-[auto_1fr] gap-2 sm:flex sm:w-auto sm:items-center sm:justify-end">
            <AdminButton
              variant="outline"
              size="md"
              disabled={pending}
              onClick={() => setEditingApproved(false)}
            >
              Batal
            </AdminButton>
            <AdminButton
              variant="primary"
              size="md"
              disabled={approvalDisabled || !hasChanges}
              onClick={() =>
                void runAction(async () => {
                  await onApprove(order)
                  setEditingApproved(false)
                }, false)
              }
              className="w-full sm:w-auto"
            >
              {pending ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />}
              <span>Simpan revisi</span>
            </AdminButton>
          </div>
        ) : (
          <div className="grid w-full grid-cols-[auto_1fr] gap-2 sm:flex sm:w-auto sm:items-center sm:justify-end">
            <Dialog.Close asChild>
              <AdminButton variant="outline" size="md">
                Nanti
              </AdminButton>
            </Dialog.Close>
            <AdminButton
              variant="primary"
              size="md"
              disabled={pending}
              onClick={() => void runAction(() => onPack(order.id), false)}
              className="w-full sm:w-auto"
            >
              {pending ? <Loader2 className="size-4 animate-spin" /> : <Truck className="size-4" aria-hidden="true" />}
              <span>Mulai packing</span>
            </AdminButton>
          </div>
        )
      ) : null}
      {order.status === 'dipacking' ? (
        <div className="grid w-full grid-cols-[auto_1fr] gap-2 sm:flex sm:w-auto sm:items-center sm:justify-end">
          <Dialog.Close asChild>
            <AdminButton variant="outline" size="md">
              Tutup
            </AdminButton>
          </Dialog.Close>
          <AdminButton
            variant="primary"
            size="md"
            disabled={pending}
            onClick={() => setShippingConfirmMode(true)}
            className="w-full sm:w-auto"
          >
            <Truck className="size-4" aria-hidden="true" />
            <span>Selesai packing &amp; kirim</span>
          </AdminButton>
        </div>
      ) : null}
    </>
  ) : undefined

  return (
    <>
    <AdminModal
      open={open}
      onOpenChange={onOpenChange}
      maxWidthClass="sm:max-w-4xl xl:max-w-5xl"
      closeLabel="Tutup detail permintaan"
      title={
        <span className="flex flex-wrap items-center gap-2">
          <span className="truncate">{order.partner_name}</span>
          {partnerTypeLabel ? (
            <StatusBadge tone="neutral" hideDot>
              {partnerTypeLabel}
            </StatusBadge>
          ) : null}
        </span>
      }
      description={
        <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
          <span className="font-mono font-semibold text-[var(--ink)]">{order.order_no}</span>
          <span>·</span>
          <span>
            {new Date(order.created_at).toLocaleString('id-ID', {
              dateStyle: 'medium',
              timeStyle: 'short',
            })}
          </span>
          <span>·</span>
          <span>{order.items.length} jenis produk</span>
        </span>
      }
      footer={footerContent}
    >
      <div key={order.status} className="sk-reveal space-y-4">
        {/* Progress Stepper Terpadu (Persetujuan -> Packing -> Kirim -> Selesai) dalam 1 modal yang sama */}
        {['diproses', 'disetujui', 'dipacking', 'dalam_pengiriman', 'selesai'].includes(order.status) ? (() => {
          const stepIndex =
            order.status === 'diproses'
              ? 0
              : order.status === 'disetujui' || order.status === 'dipacking'
                ? 1
                : order.status === 'dalam_pengiriman'
                  ? 2
                  : 3
          const stepHint =
            order.status === 'diproses'
              ? `Diminta ${totalRequested.toLocaleString('id-ID')} pcs · Disetujui ${totalApproved.toLocaleString('id-ID')} pcs`
              : order.status === 'disetujui'
                ? `Siapkan ${totalApproved.toLocaleString('id-ID')} pcs (${order.items.length} produk), lalu klik Mulai packing.`
                : order.status === 'dipacking'
                  ? `Sedang dikemas (${totalApproved.toLocaleString('id-ID')} pcs). Klik Selesai packing & kirim jika siap berangkat.`
                  : order.status === 'dalam_pengiriman'
                    ? `Dalam perjalanan ke ${order.partner_name} (${totalApproved.toLocaleString('id-ID')} pcs).`
                    : `Pesanan selesai diterima mitra (${totalApproved.toLocaleString('id-ID')} pcs).`

          const renderStep = (idx: number, label: string) => {
            const done = stepIndex > idx || (idx === 3 && order.status === 'selesai')
            const active = stepIndex === idx && !(idx === 3 && order.status === 'selesai')
            return (
              <div
                className={`flex shrink-0 items-center gap-1.5 text-[12px] ${
                  done
                    ? 'font-medium text-[var(--success)]'
                    : active
                      ? 'font-semibold text-[var(--ink)]'
                      : 'text-[var(--ink-muted)]'
                }`}
              >
                {done ? (
                  <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
                ) : active ? (
                  <span className="inline-block size-2 shrink-0 rounded-full bg-[var(--brand)]" aria-hidden="true" />
                ) : (
                  <span className="inline-block size-1.5 shrink-0 rounded-full bg-[var(--border)]" aria-hidden="true" />
                )}
                <span>{label}</span>
              </div>
            )
          }

          return (
            <div className="rounded-2xl bg-[var(--surface-muted)]/80 px-4 py-3.5">
              <div className="flex items-center justify-between gap-1.5 sm:gap-2">
                {renderStep(0, stepIndex > 0 ? 'Disetujui' : 'Persetujuan')}
                <div
                  className={`h-px flex-1 ${stepIndex > 0 ? 'bg-[var(--success)]/45' : 'bg-[var(--border)]'}`}
                  aria-hidden="true"
                />
                {renderStep(1, order.status === 'dipacking' ? 'Dipacking' : 'Packing')}
                <div
                  className={`h-px flex-1 ${stepIndex > 1 ? 'bg-[var(--success)]/45' : 'bg-[var(--border)]'}`}
                  aria-hidden="true"
                />
                {renderStep(2, order.status === 'dalam_pengiriman' ? 'Dikirim' : 'Kirim')}
                <div
                  className={`h-px flex-1 ${stepIndex > 2 ? 'bg-[var(--success)]/45' : 'bg-[var(--border)]'}`}
                  aria-hidden="true"
                />
                {renderStep(3, 'Selesai')}
              </div>
              <p className="mt-2.5 text-[12.5px] leading-[18px] tabular-nums text-[var(--ink-muted)]">
                {stepHint}
              </p>
            </div>
          )
        })() : (
          /* Ringkasan status untuk ditunda / ditolak / dibatalkan */
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--r-control)] bg-[var(--surface-muted)] px-3.5 py-2.5">
            {orderStatusBadge}
            <span className="text-[13px] tabular-nums text-[var(--ink-muted)]">
              Diminta <strong className="font-semibold text-[var(--ink)]">{totalRequested.toLocaleString('id-ID')} pcs</strong>
            </span>
          </div>
        )}

        {order.status === 'ditunda' ? (
          <div className="rounded-[var(--r-control)] border border-[var(--warning)]/30 bg-[var(--warning-soft)] p-4 text-sm text-[var(--ink)]">
            <div className="flex items-center gap-2 font-semibold text-[var(--warning)]">
              <Clock className="size-4 shrink-0" aria-hidden="true" />
              <span>Menunggu pasokan pabrik</span>
            </div>
            <p className="mt-1 text-[13px] leading-[18px] text-[var(--ink-muted)]">
              Pesanan diproses otomatis sesuai urutan pengajuan ketika stok pusat ditambah. Estimasi pre-order hingga dua minggu perlu dikonfirmasi ke pabrik.
            </p>
            {order.items.map((item) => (
              <p key={item.id} className="mt-1.5 text-[13px] font-medium tabular-nums text-[var(--ink)]">
                {item.product_name}: {item.qty_reserved} dari {item.qty_requested} pcs sudah direservasi
              </p>
            ))}
          </div>
        ) : null}

        {order.status === 'dalam_pengiriman' ? (
          <div className="rounded-[var(--r-control)] border border-[var(--border)] bg-[var(--surface-muted)] p-4 text-sm text-[var(--ink)]">
            <p className="flex items-center gap-2 font-semibold text-[var(--ink)]">
              <Truck className="size-4 text-[var(--warning)]" aria-hidden="true" />
              <span>Dalam pengiriman</span>
            </p>
            <p className="mt-1 text-[13px] leading-[18px] text-[var(--ink-muted)]">
              Barang kiriman sedang dalam perjalanan. Menunggu konfirmasi penerimaan fisik dari PIC cabang mitra.
            </p>
          </div>
        ) : null}

        {order.status === 'selesai' ? (
          <section
            className={`rounded-[var(--r-control)] border p-4 ${
              order.receipt_photo_present
                ? 'border-[var(--border)] bg-[var(--surface-muted)]'
                : 'border-[var(--warning)]/35 bg-[var(--warning-soft)]'
            }`}
            aria-label="Bukti penerimaan barang"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {!order.receipt_photo_present ? (
                  <AlertTriangle
                    className="size-4 shrink-0 text-[var(--warning)]"
                    aria-hidden="true"
                  />
                ) : null}
                <h3 className="text-[15px] font-semibold text-[var(--ink)]">
                  Bukti penerimaan barang
                </h3>
              </div>
              {order.receipt_photo_present ? (
                <StatusBadge tone="success">Foto terlampir</StatusBadge>
              ) : null}
            </div>
            {order.receipt_photo_present ? (
              <div className="mt-3 space-y-3">
                {receiptProof.isLoading ? <AdminSkeleton label="Memuat foto bukti..." rows={1} /> : null}
                {receiptProof.isError ? (
                  <AdminErrorState
                    message={getErrorMessage(receiptProof.error)}
                    onRetry={() => void receiptProof.refetch()}
                  />
                ) : null}
                {(() => {
                  const proofUrl = receiptProof.data?.photo_data_url
                  if (!proofUrl) return null
                  const resolved = resolveImageUrl(proofUrl) ?? ''
                  return (
                    <div className="space-y-2">
                      <div className="flex items-center justify-center overflow-hidden rounded-[var(--r-control)] border border-[var(--border)] bg-[var(--surface)] p-2">
                        <img
                          src={resolved}
                          alt={`Foto bukti penerimaan pesanan ${order.order_no}`}
                          className="max-h-[380px] w-auto max-w-full rounded-[var(--r-control)] bg-[var(--surface)] object-contain"
                          loading="lazy"
                        />
                      </div>
                      <div className="flex items-center justify-between text-xs text-[var(--ink-muted)]">
                        <span>Disimpan aman di server</span>
                        <a
                          href={resolved}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand)] hover:underline"
                        >
                          <ExternalLink className="size-3.5" aria-hidden="true" />
                          <span>Lihat foto penuh</span>
                        </a>
                      </div>
                    </div>
                  )
                })()}
              </div>
            ) : (
              <div className="mt-2">
                <p className="text-[13px] leading-[18px] text-[var(--ink-muted)]">
                  Barang ditandai diterima, tetapi Mitra belum mengunggah foto bukti.
                </p>
                {order.receipt_proof_requested_at ? (
                  <p className="mt-2 text-xs font-semibold text-[var(--warning)]">
                    Permintaan foto bukti sudah dikirim ke Mitra.
                  </p>
                ) : (
                  <AdminButton
                    variant="outline"
                    size="md"
                    onClick={() => requestReceiptProof.mutate(order.id)}
                    disabled={requestReceiptProof.isPending}
                    className="mt-3"
                  >
                    {requestReceiptProof.isPending ? 'Mengirim permintaan...' : 'Minta foto bukti ke Mitra'}
                  </AdminButton>
                )}
              </div>
            )}
          </section>
        ) : null}

        {order.note ? (
          <div className="flex items-start gap-2.5 rounded-[var(--r-control)] border border-[var(--border)] bg-[var(--surface-muted)] px-4 py-3 text-[13px] text-[var(--ink)]">
            <MessageSquare className="mt-0.5 size-4 shrink-0 text-[var(--ink-muted)]" aria-hidden="true" />
            <div>
              <span className="font-semibold text-[var(--ink)]">Catatan dari Mitra:</span>{' '}
              <span className="text-[var(--ink-muted)]">"{order.note}"</span>
            </div>
          </div>
        ) : null}

        {/* Daftar produk: tampilan manifest bersih tanpa border berlebih untuk semua tahap pasca-persetujuan */}
        {!showQuantityEditor ? (
          <div className="space-y-1">
            <div className="flex items-center justify-between px-1 pb-1">
              <span className="text-[12px] font-semibold tracking-[0.01em] text-[var(--ink-muted)]">
                {order.status === 'disetujui' || order.status === 'dipacking'
                  ? 'Barang untuk dikemas'
                  : 'Rincian barang'}
              </span>
              {order.status === 'disetujui' ? (
                <button
                  type="button"
                  onClick={() => setEditingApproved(true)}
                  className="cursor-pointer text-[12px] font-semibold text-[var(--brand)] transition-opacity hover:opacity-80"
                >
                  Ubah jumlah
                </button>
              ) : null}
            </div>
            <div className="divide-y divide-[var(--border)]/70">
              {values.map(({ item, qty }) => {
                const displayQty = order.status === 'disetujui' ? qty : (item.qty_approved ?? item.qty_requested)
                const isAdjusted = displayQty !== item.qty_requested
                return (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 px-1 py-3"
                  >
                    <span className="min-w-0 truncate text-[14px] font-medium text-[var(--ink)]">
                      {item.product_name}
                    </span>
                    <div className="flex shrink-0 items-baseline gap-2 tabular-nums">
                      {isAdjusted ? (
                        <span className="text-[12px] text-[var(--ink-muted)] line-through">
                          {item.qty_requested}
                        </span>
                      ) : null}
                      <span className="text-[15px] font-bold text-[var(--ink)]">
                        {displayQty}{' '}
                        <span className="text-[12px] font-medium text-[var(--ink-muted)]">
                          {item.product_unit}
                        </span>
                      </span>
                    </div>
                  </div>
                )
              })}
            </div>
            {order.admin_note ? (
              <p className="pt-2 text-[12.5px] leading-[18px] text-[var(--ink-muted)]">
                Catatan: <span className="text-[var(--ink)]">{order.admin_note}</span>
              </p>
            ) : null}
          </div>
        ) : (
        <div className="space-y-2">
          {values.map(
            ({
              item,
              qty,
              max,
              availableForOrder,
              currentQty,
              stockStatus,
            }) => {
              const invalid =
                !Number.isInteger(qty) || qty < 0 || qty > max
              const isFull = qty === item.qty_requested
              const isZero = qty === 0

              const stockDot = stockStatus ? (
                <span
                  role="img"
                  aria-label={`Status stok: ${
                    stockStatus === 'aman'
                      ? 'Aman'
                      : stockStatus === 'waspada'
                        ? 'Waspada'
                        : 'Kritis'
                  }`}
                  title={`Status stok: ${
                    stockStatus === 'aman'
                      ? 'Aman'
                      : stockStatus === 'waspada'
                        ? 'Waspada'
                        : 'Kritis'
                  }`}
                  className={`inline-block size-2 shrink-0 rounded-full ${
                    stockStatus === 'aman'
                      ? 'bg-[var(--success)]'
                      : stockStatus === 'waspada'
                        ? 'bg-[var(--warning)]'
                        : 'bg-[var(--danger)]'
                  }`}
                />
              ) : null

              return (
                <div
                  key={item.id}
                  className="rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-3 sm:p-3.5"
                >
                  <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2 sm:justify-start">
                        <div className="flex min-w-0 items-center gap-2">
                          <h4 className="truncate text-[14px] font-semibold leading-[20px] text-[var(--ink)]">
                            {item.product_name}
                          </h4>
                          {stockDot}
                        </div>
                        <span className="shrink-0 rounded-full bg-[var(--surface-muted)] px-2 py-0.5 text-[12px] font-bold tabular-nums text-[var(--ink)]">
                          +{item.qty_requested} {item.product_unit}
                        </span>
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[12px] tabular-nums text-[var(--ink-muted)]">
                        <span>
                          Cabang <strong className="font-semibold text-[var(--ink)]">{currentQty}</strong>
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          Pusat <strong className="font-semibold text-[var(--ink)]">{item.central_stock.toLocaleString('id-ID')}</strong>
                        </span>
                        {availableForOrder < item.qty_requested ? (
                          <span className="font-semibold text-[var(--danger)]">
                            · Sisa {availableForOrder}
                          </span>
                        ) : null}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 sm:shrink-0 sm:justify-end">
                        <div className="inline-flex items-center rounded-[var(--r-control)] border border-[var(--border)] bg-[var(--surface-muted)]/60">
                          <button
                            type="button"
                            aria-label={`Kurangi kuantitas ${item.product_name}`}
                            disabled={qty <= 0}
                            onClick={() =>
                              onApprovedChange(
                                order.id,
                                item.product_id,
                                Math.max(0, qty - 1),
                              )
                            }
                            className="inline-flex h-10 w-9 shrink-0 cursor-pointer items-center justify-center text-[var(--ink)] transition-colors hover:bg-[var(--surface-muted)] disabled:cursor-not-allowed disabled:opacity-35 sm:h-9"
                          >
                            <Minus className="size-3.5" aria-hidden="true" />
                          </button>
                          <input
                            id={`approval-${order.id}-${item.product_id}`}
                            type="number"
                            min={0}
                            max={max}
                            step={1}
                            value={qty}
                            aria-invalid={invalid}
                            onChange={(event) =>
                              onApprovedChange(
                                order.id,
                                item.product_id,
                                Number.parseInt(event.target.value, 10) || 0,
                              )
                            }
                            className="h-10 w-12 shrink-0 border-x border-[var(--border)] bg-[var(--surface)] px-1 text-center text-[13px] font-bold tabular-nums text-[var(--ink)] focus:outline-none sm:h-9"
                          />
                          <button
                            type="button"
                            aria-label={`Tambah kuantitas ${item.product_name}`}
                            disabled={qty >= max}
                            onClick={() =>
                              onApprovedChange(
                                order.id,
                                item.product_id,
                                Math.min(max, qty + 1),
                              )
                            }
                            className="inline-flex h-10 w-9 shrink-0 cursor-pointer items-center justify-center text-[var(--ink)] transition-colors hover:bg-[var(--surface-muted)] disabled:cursor-not-allowed disabled:opacity-35 sm:h-9"
                          >
                            <Plus className="size-3.5" aria-hidden="true" />
                          </button>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              onApprovedChange(order.id, item.product_id, max)
                            }
                            title={`Setujui penuh (${max} ${item.product_unit})`}
                            className={`min-h-10 rounded-[var(--r-control)] px-2.5 text-xs font-semibold transition-colors cursor-pointer sm:min-h-9 ${
                              isFull
                                ? 'bg-[var(--ink)] text-white'
                                : 'border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-muted)]'
                            }`}
                          >
                            Penuh
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onApprovedChange(order.id, item.product_id, 0)
                            }
                            title="Tolak item ini (0)"
                            className={`min-h-10 min-w-9 rounded-[var(--r-control)] px-2 text-xs font-semibold transition-colors cursor-pointer sm:min-h-9 ${
                              isZero
                                ? 'bg-[var(--danger)] text-white'
                                : 'border border-[var(--danger)]/25 bg-[var(--danger-soft)] text-[var(--danger)] hover:bg-[var(--danger)]/15'
                            }`}
                          >
                            0
                          </button>
                        </div>
                    </div>
                  </div>

                  {invalid ? (
                    <p className="mt-1.5 text-xs font-semibold text-[var(--danger)]" role="alert">
                      Maksimal {max} {item.product_unit} (sesuai stok pusat).
                    </p>
                  ) : null}
                </div>
              )
            },
          )}
        </div>
        )}

        {/* Input Catatan Admin (hanya tampil saat menyetujui atau mengubah jumlah) */}
        {showQuantityEditor && !rejectionMode ? (
          <div className="space-y-2">
            <label
              htmlFor={`approval-note-${order.id}`}
              className="block text-[13px] font-semibold text-[var(--ink)]"
            >
              Catatan admin{' '}
              {hasAdjustment ? (
                <span className="text-[var(--danger)]">(wajib)</span>
              ) : (
                <span className="font-normal text-[var(--ink-muted)]">(opsional)</span>
              )}
            </label>

            {hasAdjustment ? (
              <div className="flex flex-wrap items-center gap-1.5">
                {quickNoteTemplates.map((template) => (
                  <button
                    key={template}
                    type="button"
                    onClick={() => onAdminNoteChange(order.id, template)}
                    className="rounded-full border border-[var(--border)] bg-[var(--surface-muted)] px-2.5 py-1 text-xs font-medium text-[var(--ink)] transition-colors hover:bg-[var(--surface)] cursor-pointer"
                  >
                    {template}
                  </button>
                ))}
              </div>
            ) : null}

            <textarea
              id={`approval-note-${order.id}`}
              rows={2}
              maxLength={1000}
              value={currentNote}
              aria-invalid={noteRequired}
              onChange={(event) =>
                onAdminNoteChange(order.id, event.target.value)
              }
              className={`w-full rounded-[var(--r-control)] border bg-[var(--surface)] px-3 py-2 text-[13px] text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none ${
                noteRequired
                  ? 'border-[var(--danger)] focus:ring-2 focus:ring-[var(--danger-soft)]'
                  : 'border-[var(--border)] focus:border-[var(--brand)] focus:ring-2 focus:ring-[var(--brand-soft)]'
              }`}
              placeholder="Tulis catatan jika perlu..."
            />
          </div>
        ) : null}

        {order.status === 'ditolak' && order.rejected_reason ? (
          <div className="rounded-[var(--r-control)] border border-[var(--danger)]/25 bg-[var(--danger-soft)] p-4 text-sm">
            <p className="text-xs font-semibold text-[var(--danger)]">
              Alasan penolakan
            </p>
            <p className="mt-1 font-medium text-[var(--ink)]">{order.rejected_reason}</p>
          </div>
        ) : null}

        {/* Form Penolakan Pesanan */}
        {rejectionMode && order.status === 'diproses' ? (
          <div
            ref={rejectionFormRef}
            className="rounded-[var(--r-card)] border border-[var(--danger)]/30 bg-[var(--danger-soft)] p-4 sm:p-5"
          >
            <div className="flex items-start gap-3">
              <div className="grid size-9 shrink-0 place-items-center rounded-[var(--r-control)] bg-[var(--danger)]/15 text-[var(--danger)]">
                <XCircle className="size-5" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <h4 className="text-[15px] font-semibold text-[var(--ink)]">
                  Formulir penolakan permintaan restock
                </h4>
                <p className="mt-1 text-[13px] leading-[18px] text-[var(--ink-muted)]">
                  Permintaan restock akan ditolak dan alokasi stok pusat yang sempat direservasi akan dikembalikan ke stok tersedia. Mitra cabang akan menerima notifikasi beserta alasan penolakan ini.
                </p>
              </div>
            </div>

            <div className="mt-4 space-y-1.5">
              <span className="text-xs font-semibold text-[var(--ink)]">
                Template alasan cepat:
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {quickRejectionTemplates.map((template) => (
                  <button
                    key={template}
                    type="button"
                    onClick={() => setRejectionReason(template)}
                    className="rounded-[var(--r-control)] border border-[var(--danger)]/25 bg-[var(--surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--ink)] transition-colors hover:border-[var(--danger)] hover:text-[var(--danger)] cursor-pointer"
                  >
                    {template}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-3.5 space-y-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor={`rejection-reason-${order.id}`}
                  className="text-xs font-semibold text-[var(--ink)]"
                >
                  Alasan penolakan <span className="text-[var(--danger)]">* (wajib diisi)</span>
                </label>
                <span className="text-xs tabular-nums text-[var(--ink-muted)]">
                  {rejectionReason.length}/1000
                </span>
              </div>
              <textarea
                id={`rejection-reason-${order.id}`}
                rows={3}
                maxLength={1000}
                value={rejectionReason}
                onChange={(event) => setRejectionReason(event.target.value)}
                className="w-full rounded-[var(--r-control)] border border-[var(--border)] bg-[var(--surface)] p-3 text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:border-[var(--danger)] focus:outline-none focus:ring-2 focus:ring-[var(--danger-soft)]"
                placeholder="Tuliskan alasan penolakan pesanan ini yang dapat dipahami mitra..."
              />
              {!rejectionReason.trim() ? (
                <p className="text-xs text-[var(--danger)]">
                  * Alasan penolakan wajib diisi sebelum mengonfirmasi penolakan.
                </p>
              ) : null}
            </div>
          </div>
        ) : null}

        {totalApproved < 1 && editable && !rejectionMode ? (
          <p className="text-sm font-medium text-[var(--danger)]" role="alert">
            Minimal satu barang harus disetujui.
          </p>
        ) : null}
        {actionError ? (
          <p
            className="rounded-[var(--r-control)] border border-[var(--danger)]/30 bg-[var(--danger-soft)] p-3 text-sm text-[var(--danger)]"
            role="alert"
          >
            {actionError}
          </p>
        ) : null}

      </div>
    </AdminModal>
    <AdminModal
      open={order.status === 'dipacking' && shippingConfirmMode}
      onOpenChange={(nextOpen) => {
        if (!pending) setShippingConfirmMode(nextOpen)
      }}
      maxWidthClass="sm:max-w-md"
      closeLabel="Tutup konfirmasi pengiriman"
      title="Konfirmasi pengiriman"
      description={`${order.order_no} · ${totalApproved.toLocaleString('id-ID')} pcs (${order.items.length} jenis produk)`}
      footer={
        <div className="grid w-full grid-cols-1 gap-2 sm:flex sm:w-auto sm:items-center sm:justify-end">
          <AdminButton
            variant="outline"
            size="md"
            disabled={pending}
            onClick={() => setShippingConfirmMode(false)}
            className="w-full sm:w-auto"
          >
            Tahan dulu (belum siap)
          </AdminButton>
          <AdminButton
            variant="primary"
            size="md"
            disabled={pending}
            onClick={() =>
              void runAction(async () => {
                await onShip(order.id)
                setShippingConfirmMode(false)
              }, false)
            }
            className="w-full sm:w-auto"
          >
            {pending ? <Loader2 className="size-4 animate-spin" /> : <Truck className="size-4" aria-hidden="true" />}
            <span>Ya, kirim sekarang</span>
          </AdminButton>
        </div>
      }
    >
      <div className="space-y-3">
        <div className="flex items-start gap-3">
          <div className="grid size-10 shrink-0 place-items-center rounded-[var(--r-control)] bg-[var(--warning-soft)] text-[var(--warning)]">
            <Truck className="size-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 space-y-1">
            <p className="text-[15px] leading-[22px] font-semibold text-[var(--ink)]">
              Kirim sekarang ke {order.partner_name}?
            </p>
            <p className="text-[13px] leading-[18px] text-[var(--ink-muted)]">
              Pastikan seluruh barang sudah selesai dikemas dan siap diserahkan ke kurir. Status pesanan akan berubah menjadi <strong className="font-semibold text-[var(--ink)]">Dalam pengiriman</strong>.
            </p>
          </div>
        </div>
        {actionError ? (
          <p
            className="rounded-[var(--r-control)] border border-[var(--danger)]/30 bg-[var(--danger-soft)] p-3 text-sm text-[var(--danger)]"
            role="alert"
          >
            {actionError}
          </p>
        ) : null}
      </div>
    </AdminModal>
    {order.delivery_code && order.delivery_qr_token ? <DeliveryReceiptModal order={order} open={printOpen} onOpenChange={setPrintOpen} /> : null}
    </>
  )
}

interface ParsedAlertInfo {
  title: string
  body: string
  partnerName: string
  productName?: string
  type: 'new_order' | 'order_received' | 'low_stock' | 'receipt_missing_proof' | 'receipt_proof_uploaded' | 'other'
  typeLabel: string
  typeBadgeColor: string
  relatedOrderId: string | null
  matchedOrder: AlertOrder | null
}

interface AlertOrderLookup {
  byNumber: Map<string, AlertOrder>
  byPartner: Map<string, AlertOrder>
  byPartnerList: Map<string, AlertOrder[]>
}

function parseAndFormatAlert(
  item: NotificationItem,
  orderLookup: AlertOrderLookup,
): ParsedAlertInfo {
  const rawTitle = item.title || ''
  const rawBody = item.body || ''
  const partnerName = item.partner_name || 'Mitra'

  // Extract any PO code from title or body (e.g. PO-261019-1521E500)
  const poMatch = `${rawTitle} ${rawBody}`.match(/PO-[A-Za-z0-9-]+/i)
  const poCode = poMatch ? poMatch[0].toUpperCase() : null

  let matchedOrder: AlertOrder | null = null
  if (poCode) {
    matchedOrder = orderLookup.byNumber.get(poCode) ?? null
  }
  if (!matchedOrder && item.partner_id) {
    const partnerOrders = orderLookup.byPartnerList.get(item.partner_id)
    if (partnerOrders && partnerOrders.length > 0) {
      const itemTime = new Date(item.created_at).getTime()
      let closestOrder = partnerOrders[0]
      let minDiff = Math.abs(new Date(closestOrder.created_at).getTime() - itemTime)
      for (let i = 1; i < partnerOrders.length; i++) {
        const diff = Math.abs(new Date(partnerOrders[i].created_at).getTime() - itemTime)
        if (diff < minDiff) {
          minDiff = diff
          closestOrder = partnerOrders[i]
        }
      }
      matchedOrder = closestOrder
    } else {
      matchedOrder = orderLookup.byPartner.get(item.partner_id) ?? null
    }
  }

  if (item.type === 'receipt_missing_proof' || item.type === 'receipt_proof_uploaded') {
    const missing = item.type === 'receipt_missing_proof'
    return {
      title: missing ? `Foto bukti ${poCode ?? 'penerimaan'} belum ada` : `Foto bukti ${poCode ?? 'penerimaan'} telah diunggah`,
      body: rawBody,
      partnerName,
      type: item.type,
      typeLabel: missing ? 'Bukti belum ada' : 'Bukti diterima',
      typeBadgeColor: missing ? 'bg-warn-bg text-warn-fg border-warn/30' : 'bg-ok-bg text-ok-fg border-ok/30',
      relatedOrderId: matchedOrder?.id ?? null,
      matchedOrder,
    }
  }

  const isOrderReceived =
    item.type === 'order_received' ||
    rawTitle.toLowerCase().includes('barang diterima') ||
    rawTitle.toLowerCase().includes('sudah menerima barang') ||
    rawTitle.toLowerCase().includes('sudah menerima kiriman') ||
    rawTitle.toLowerCase().includes('terverifikasi') ||
    rawBody.toLowerCase().includes('penerimaan barang') ||
    rawBody.toLowerCase().includes('mengonfirmasi penerimaan') ||
    rawBody.toLowerCase().includes('memindai resi')

  const isNewOrder =
    item.type === 'new_order' ||
    rawTitle.toLowerCase().includes('pesanan restock') ||
    rawTitle.toLowerCase().includes('mau restok barang') ||
    rawBody.toLowerCase().includes('mengajukan restock')

  const isLowStock =
    item.type === 'low_stock' ||
    rawTitle.toLowerCase().includes('stok kritis') ||
    rawBody.toLowerCase().includes('stok kritis')

  if (isNewOrder) {
    let cleanBody = rawBody
      .replace(/:\s*PO-[A-Za-z0-9-]+/gi, '')
      .replace(/PO-[A-Za-z0-9-]+/gi, '')
      .trim()

    const itemSummaries =
      matchedOrder && matchedOrder.items.length > 0
        ? matchedOrder.items
            .map(
              (i) =>
                `${i.product_name} (${(i.qty_approved ?? i.qty_requested)} ${i.product_unit || 'pcs'})`,
            )
            .join(', ')
        : ''

    // Jika pesanan sudah diterima oleh mitra (selesai):
    if (matchedOrder?.status === 'selesai') {
      const bodyText = itemSummaries
        ? `Barang kiriman restock untuk ${matchedOrder.items.length} jenis item: ${itemSummaries} telah diterima oleh cabang. Stok cabang telah otomatis bertambah.`
        : cleanBody ||
          `Mitra telah mengonfirmasi bahwa kiriman paket barang restok telah tiba di cabang. Stok cabang telah otomatis bertambah.`

      return {
        title: `Mitra ${partnerName} sudah menerima kiriman barang`,
        body: bodyText,
        partnerName,
        type: 'order_received',
        typeLabel: 'Barang Diterima',
        typeBadgeColor: 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
        relatedOrderId: matchedOrder.id,
        matchedOrder,
      }
    }

    // Jika pesanan sedang dalam pengiriman:
    if (matchedOrder?.status === 'dalam_pengiriman') {
      const bodyText = itemSummaries
        ? `Barang pesanan restock untuk ${matchedOrder.items.length} jenis item: ${itemSummaries} sedang dalam pengiriman ekspedisi ke cabang.`
        : cleanBody ||
          `Barang pesanan restock sedang dalam pengiriman menuju cabang mitra.`

      return {
        title: `Pesanan Mitra ${partnerName} sedang dalam pengiriman`,
        body: bodyText,
        partnerName,
        type: 'new_order',
        typeLabel: 'Dalam Pengiriman',
        typeBadgeColor: 'bg-sky-50 text-sky-700 border-sky-200/80',
        relatedOrderId: matchedOrder.id,
        matchedOrder,
      }
    }

    // Jika pesanan disetujui pusat:
    if (matchedOrder?.status === 'disetujui') {
      const bodyText = itemSummaries
        ? `Pesanan restock untuk ${matchedOrder.items.length} jenis item: ${itemSummaries} telah disetujui admin dan siap dikirim.`
        : cleanBody ||
          `Pesanan restock telah disetujui admin pusat dan siap dikirim.`

      return {
        title: `Pesanan Mitra ${partnerName} telah disetujui`,
        body: bodyText,
        partnerName,
        type: 'new_order',
        typeLabel: 'Disetujui',
        typeBadgeColor: 'bg-indigo-50 text-indigo-700 border-indigo-200/80',
        relatedOrderId: matchedOrder.id,
        matchedOrder,
      }
    }

    // Jika pesanan ditolak:
    if (matchedOrder?.status === 'ditolak') {
      return {
        title: `Pesanan Mitra ${partnerName} ditolak`,
        body: `Permohonan restock untuk ${partnerName} telah ditolak oleh admin pusat.${matchedOrder.rejected_reason ? ` Alasan: ${matchedOrder.rejected_reason}` : ''}`,
        partnerName,
        type: 'new_order',
        typeLabel: 'Ditolak',
        typeBadgeColor: 'bg-rose-50 text-rose-700 border-rose-200/80',
        relatedOrderId: matchedOrder.id,
        matchedOrder,
      }
    }

    // Jika pesanan dibatalkan:
    if (matchedOrder?.status === 'dibatalkan') {
      return {
        title: `Pesanan Mitra ${partnerName} dibatalkan`,
        body: `Pesanan restock untuk ${partnerName} telah dibatalkan oleh mitra.`,
        partnerName,
        type: 'new_order',
        typeLabel: 'Dibatalkan',
        typeBadgeColor: 'bg-zinc-100 text-zinc-700 border-zinc-200',
        relatedOrderId: matchedOrder.id,
        matchedOrder,
      }
    }

    // Default status pesanan: diproses / menunggu persetujuan
    if (matchedOrder && matchedOrder.items.length > 0) {
      const reqSummaries = matchedOrder.items
        .map(
          (i) =>
            `${i.product_name} (${i.qty_requested} ${i.product_unit || 'pcs'})`,
        )
        .join(', ')
      cleanBody = `Mitra mengajukan restock untuk ${matchedOrder.items.length} jenis item: ${reqSummaries}. Pesanan sedang menunggu persetujuan admin pusat.`
    } else if (!cleanBody) {
      cleanBody = `Mitra ${partnerName} mengajukan permohonan restock barang untuk cabang. Pesanan menunggu persetujuan pusat.`
    }

    return {
      title: `Mitra ${partnerName} mau restok barang nih`,
      body: cleanBody,
      partnerName,
      type: 'new_order',
      typeLabel: 'Permohonan Restok',
      typeBadgeColor: 'bg-amber-50 text-amber-700 border-amber-200/80',
      relatedOrderId: matchedOrder?.id ?? null,
      matchedOrder,
    }
  }

  if (isOrderReceived) {
    let cleanBody = rawBody
      .replace(/:\s*PO-[A-Za-z0-9-]+/gi, '')
      .replace(/PO-[A-Za-z0-9-]+/gi, '')
      .trim()

    if (rawBody.toLowerCase().includes('memindai resi') || rawTitle.toLowerCase().includes('terverifikasi')) {
      cleanBody = `Mitra telah memindai resi. Kiriman paket barang restok telah tiba di cabang dan stok cabang otomatis bertambah.`
    } else if (!cleanBody) {
      cleanBody = `Mitra telah mengonfirmasi bahwa kiriman paket barang restok telah tiba di cabang. Stok cabang telah otomatis bertambah.`
    }

    return {
      title: `Mitra ${partnerName} sudah menerima kiriman barang`,
      body: cleanBody,
      partnerName,
      type: 'order_received',
      typeLabel: 'Barang Diterima',
      typeBadgeColor: 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
      relatedOrderId: matchedOrder?.id ?? null,
      matchedOrder,
    }
  }

  if (isLowStock) {
    const cleanBody = rawBody.replace(/PO-[A-Za-z0-9-]+/gi, '').trim()
    let productName = ''
    const titleMatch = rawTitle.match(/Stok Kritis:\s*(.+)/i)
    if (titleMatch) {
      productName = titleMatch[1].trim()
    } else {
      const bodyMatch = rawBody.match(/Stok\s+(.+?)\s+di\s+/i)
      if (bodyMatch) {
        productName = bodyMatch[1].trim()
      }
    }

    const title = productName
      ? `Stok ${productName} di ${partnerName} menipis`
      : `Stok barang di Mitra ${partnerName} menipis`

    return {
      title,
      body:
        cleanBody ||
        `Sisa stok ${productName || 'barang'} di cabang ${partnerName} berada di bawah batas aman (20% par level). Segera siapkan restok.`,
      partnerName,
      productName,
      type: 'low_stock',
      typeLabel: 'Stok Kritis',
      typeBadgeColor: 'bg-rose-50 text-rose-700 border-rose-200/80',
      relatedOrderId: null,
      matchedOrder: null,
    }
  }

  const cleanTitle = rawTitle
    .replace(/:\s*PO-[A-Za-z0-9-]+/gi, '')
    .replace(/PO-[A-Za-z0-9-]+/gi, '')
    .trim()
  const cleanBody = rawBody
    .replace(/untuk\s*PO-[A-Za-z0-9-]+/gi, 'cabang')
    .replace(/PO-[A-Za-z0-9-]+/gi, '')
    .trim()

  return {
    title: cleanTitle || `Alert dari Mitra ${partnerName}`,
    body: cleanBody,
    partnerName,
    type: 'other',
    typeLabel: 'Informasi',
    typeBadgeColor: 'bg-ink-50 text-ink-700 border-line',
    relatedOrderId: matchedOrder?.id ?? null,
    matchedOrder,
  }
}

const EMPTY_NOTIFICATIONS: NotificationItem[] = []

function NotificationModal({
  open,
  onOpenChange,
  query,
  marking,
  isMarkingAll,
  onRead,
  onReadAll,
  onViewOrderDetail,
  onNavigateToStock,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  query: UseQueryResult<NotificationFeed>
  marking: boolean
  isMarkingAll?: boolean
  onRead: (id: string) => void
  onReadAll?: () => void
  onViewOrderDetail: (orderId: string, category?: OrderCategoryTab) => void
  onNavigateToStock: (partnerName?: string) => void
}) {
  const allAlerts = query.data?.data ?? EMPTY_NOTIFICATIONS
  const orders = query.data?.orders ?? EMPTY_ALERT_ORDERS
  const orderLookup = useMemo<AlertOrderLookup>(() => {
    const byNumber = new Map<string, AlertOrder>()
    const byPartner = new Map<string, AlertOrder>()
    const byPartnerList = new Map<string, AlertOrder[]>()
    for (const order of orders) {
      byNumber.set(order.order_no.toUpperCase(), order)
      if (!byPartner.has(order.partner_id)) byPartner.set(order.partner_id, order)
      const list = byPartnerList.get(order.partner_id) ?? []
      list.push(order)
      byPartnerList.set(order.partner_id, list)
    }
    return { byNumber, byPartner, byPartnerList }
  }, [orders])
  const parsedAlerts = useMemo(
    () => allAlerts.map((item) => ({ item, parsed: parseAndFormatAlert(item, orderLookup) })),
    [allAlerts, orderLookup],
  )
  const unreadCount = useMemo(
    () => allAlerts.filter((item) => !item.read_at).length,
    [allAlerts],
  )
  const closeThen = (action: () => void) => {
    onOpenChange(false)
    action()
  }

  const formatCompactTime = (dateInput: string | Date | null | undefined) => {
    if (!dateInput) return ''
    const date = typeof dateInput === 'string' ? new Date(dateInput) : dateInput
    if (Number.isNaN(date.getTime())) return ''
    const dayMonth = new Intl.DateTimeFormat('id-ID', {
      day: 'numeric',
      month: 'short',
    }).format(date)
    const hours = String(date.getHours()).padStart(2, '0')
    const minutes = String(date.getMinutes()).padStart(2, '0')
    return `${dayMonth}, ${hours}.${minutes}`
  }

  return (
    <AdminModal
      open={open}
      onOpenChange={onOpenChange}
      maxWidthClass="sm:max-w-xl"
      closeLabel="Tutup notifikasi"
      title={
        <span className="flex flex-wrap items-center gap-2">
          <span>Notifikasi</span>
          {unreadCount > 0 ? (
            <StatusBadge tone="danger">{unreadCount} baru</StatusBadge>
          ) : null}
        </span>
      }
      description={
        unreadCount > 0 ? `${unreadCount} belum dibaca` : undefined
      }
      headerExtra={
        unreadCount > 0 && onReadAll ? (
          <AdminButton
            variant="ghost"
            size="sm"
            disabled={isMarkingAll || marking}
            onClick={() => onReadAll()}
            title="Tandai semua sudah dibaca"
          >
            {isMarkingAll ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <CheckCheck className="size-3.5 text-[var(--success)]" aria-hidden="true" />
            )}
            <span>Baca semua</span>
          </AdminButton>
        ) : undefined
      }
    >
      {query.isLoading ? <AdminSkeleton label="Memuat notifikasi..." rows={4} /> : null}
      {query.isError ? (
        <AdminErrorState
          message={getErrorMessage(query.error)}
          onRetry={() => void query.refetch()}
        />
      ) : null}
      {!query.isLoading && !query.isError && allAlerts.length === 0 ? (
        <AdminEmptyState
          icon={<Bell className="size-5" />}
          title="Belum ada notifikasi"
          description="Notifikasi terbaru akan muncul di sini."
        />
      ) : null}

      {parsedAlerts.length > 0 ? (
        <div className="-mx-4 -my-4 divide-y divide-[var(--border)]/70 sm:-mx-6 sm:-my-5">
          {parsedAlerts.map(({ item, parsed }) => {
            const isUnread = !item.read_at
            const iconToneClass =
              parsed.type === 'low_stock'
                ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
                : parsed.type === 'new_order' || parsed.type === 'receipt_missing_proof'
                  ? 'bg-[var(--warning-soft)] text-[var(--warning)]'
                  : parsed.type === 'order_received' || parsed.type === 'receipt_proof_uploaded'
                    ? 'bg-[var(--success-soft)] text-[var(--success)]'
                    : 'bg-[var(--surface-muted)] text-[var(--ink-muted)]'

            const handlePrimaryAction =
              parsed.type === 'new_order'
                ? () => {
                    const targetCategory: OrderCategoryTab =
                      parsed.matchedOrder?.status === 'dalam_pengiriman'
                        ? 'dalam_pengiriman'
                        : parsed.matchedOrder?.status === 'disetujui' ||
                            parsed.matchedOrder?.status === 'dipacking'
                          ? 'disetujui'
                          : parsed.matchedOrder?.status === 'selesai'
                            ? 'selesai'
                            : parsed.matchedOrder?.status === 'ditolak' ||
                                parsed.matchedOrder?.status === 'dibatalkan'
                              ? 'ditolak'
                              : 'menunggu'
                    closeThen(() =>
                      onViewOrderDetail(parsed.relatedOrderId ?? '', targetCategory),
                    )
                  }
                : parsed.type === 'order_received' ||
                    parsed.type === 'receipt_missing_proof' ||
                    parsed.type === 'receipt_proof_uploaded'
                  ? () =>
                      closeThen(() =>
                        onViewOrderDetail(parsed.relatedOrderId ?? '', 'selesai'),
                      )
                  : parsed.type === 'low_stock'
                    ? () =>
                        closeThen(() =>
                          onNavigateToStock(parsed.partnerName || undefined),
                        )
                    : null

            const headline = parsed.partnerName || parsed.title
            const subInfo = [
              parsed.typeLabel,
              parsed.matchedOrder?.order_no,
              parsed.productName,
            ]
              .filter(Boolean)
              .join(' · ')

            const handleRowClick = () => {
              if (isUnread && !marking) {
                onRead(item.id)
              }
              handlePrimaryAction?.()
            }

            return (
              <button
                key={item.id}
                type="button"
                onClick={handleRowClick}
                className={`flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left transition-colors duration-150 sm:px-6 ${
                  isUnread
                    ? 'bg-[var(--surface-muted)]/65 hover:bg-[var(--surface-muted)]'
                    : 'bg-[var(--surface)] hover:bg-[var(--surface-muted)]/45'
                }`}
              >
                <span
                  className={`grid size-8 shrink-0 place-items-center rounded-full ${iconToneClass}`}
                  aria-hidden="true"
                >
                  {parsed.type === 'new_order' ? (
                    <Clock className="size-4" />
                  ) : parsed.type === 'receipt_missing_proof' ? (
                    <AlertTriangle className="size-4" />
                  ) : parsed.type === 'order_received' || parsed.type === 'receipt_proof_uploaded' ? (
                    <CheckCircle2 className="size-4" />
                  ) : parsed.type === 'low_stock' ? (
                    <AlertOctagon className="size-4" />
                  ) : (
                    <Bell className="size-4" />
                  )}
                </span>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    {isUnread ? (
                      <span
                        className="size-1.5 shrink-0 rounded-full bg-[var(--brand)]"
                        aria-label="Belum dibaca"
                      />
                    ) : null}
                    <span className="truncate text-[13.5px] font-semibold leading-[18px] text-[var(--ink)]">
                      {headline}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-[12px] leading-[16px] text-[var(--ink-muted)]">
                    {subInfo || parsed.title}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <time
                    title={formatDetailedDateTime(item.created_at)}
                    className="text-[11.5px] font-medium tabular-nums text-[var(--ink-muted)]"
                  >
                    {formatCompactTime(item.created_at)}
                  </time>
                  {handlePrimaryAction ? (
                    <ChevronRight className="size-4 text-[var(--ink-muted)]/70" aria-hidden="true" />
                  ) : null}
                </div>
              </button>
            )
          })}
        </div>
      ) : null}
    </AdminModal>
  )
}
