import { createFileRoute, useNavigate } from '@tanstack/react-router'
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
import { Dialog } from 'radix-ui'
import {
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Bell,
  Boxes,
  BrainCircuit,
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
  LogOut,
  MapPin,
  MessageSquare,
  Minus,
  Package,
  PanelLeftClose,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Store,
  Trash2,
  Truck,
  Upload,
  X,
  XCircle,
  type LucideIcon,
} from 'lucide-react'
import { toast } from 'sonner'
import { getFinanceDailyHistory, getFinanceSummary, getFinanceWeeklyHistory, type FinanceDailyHistory, type FinanceSummary, type FinanceWeeklyHistory } from '@/lib/api/orders'
import { getWeekProgressInfo } from '@/lib/week-progress'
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
  OrderStatusBadge,
  StaleBadge,
  StockStatusBadge,
} from '@/components/inventory/status-badge'
import {
  buildAdminOrderStatusBadges,
  formatOrderBadgesSummary,
  type AdminOrderStatusBadge,
} from '@/lib/admin-order-badges'
import {
  getAdminMetrics,
  getStocks,
  getStockRecalls,
  createStockRecall,
  completeStockRecall,
  type StockRecall,
  getProducts,
  getOrders,
  getShipmentLogs,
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
  type ShipmentLogPage,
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
  | 'shipments'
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

const adminNavTabs: Array<{
  id: AdminTab
  label: string
  shortLabel: string
  Icon: typeof Boxes
}> = [
  { id: 'stocks', label: 'Stok cabang', shortLabel: 'Stok', Icon: Boxes },
  { id: 'recalls', label: 'Penarikan stok', shortLabel: 'Tarik', Icon: RotateCcw },
  { id: 'orders', label: 'Persetujuan pesanan', shortLabel: 'Pesanan', Icon: ClipboardCheck },
  { id: 'shipments', label: 'Log pengiriman', shortLabel: 'Kirim', Icon: Truck },
  { id: 'data-science', label: 'Log & Data', shortLabel: 'Log', Icon: Database },
  { id: 'ai-insights', label: 'AI Insights', shortLabel: 'AI', Icon: BrainCircuit },
  { id: 'chat', label: 'Chat AI', shortLabel: 'Chat', Icon: MessageSquare },
  { id: 'partners', label: 'Manajemen mitra', shortLabel: 'Mitra', Icon: Building2 },
]


function formatRupiah(amount: number): string {
  return `Rp ${Math.round(amount).toLocaleString('id-ID')}`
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

function ShipmentLogPanel({
  page,
  query,
  onPageChange,
  onViewOrder,
}: {
  page: number
  query: UseQueryResult<ShipmentLogPage>
  onPageChange: (page: number) => void
  onViewOrder: (id: string, category: OrderCategoryTab) => void
}) {
  const result = query.data
  const totalPages = Math.max(1, Math.ceil((result?.total ?? 0) / (result?.page_size ?? 20)))

  return (
    <section className="dashboard-panel-enter space-y-4" aria-labelledby="shipment-log-title">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex items-baseline gap-3">
          <h1 id="shipment-log-title" className="font-display text-2xl font-semibold text-ink-900 sm:text-3xl">Log pengiriman</h1>
          {result?.total ? <span className="text-sm tabular-nums text-muted">{result.total} kiriman</span> : null}
        </div>
        <button type="button" onClick={() => void query.refetch()} disabled={query.isFetching}
          className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-md border border-line bg-surface px-3 text-sm font-semibold text-ink-900 hover:bg-paper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900 disabled:opacity-50">
          <RotateCcw className={`size-4 ${query.isFetching ? 'animate-spin' : ''}`} aria-hidden="true" />
          Segarkan
        </button>
      </div>

      {query.isError ? <ErrorState message={getErrorMessage(query.error)} onRetry={() => void query.refetch()} /> : null}
      {query.isLoading ? <LoadingState label="Memuat log pengiriman..." /> : null}
      {!query.isLoading && !query.isError && result?.data.length === 0 ? (
        <EmptyState title="Belum ada pengiriman" description="Log muncul setelah pesanan ditandai dalam pengiriman." />
      ) : null}

      {result?.data.length ? (
        <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {result.data.map((entry) => {
            const sentAt = new Intl.DateTimeFormat('id-ID', {
              day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta',
            }).format(new Date(entry.shipped_at))
            const totalQty = entry.items.reduce((sum, item) => sum + (item.qty_approved ?? 0), 0)
            const received = entry.status === 'selesai'
            const proofUrl = received && entry.receipt_photo_data_url ? resolveImageUrl(entry.receipt_photo_data_url) : null

            return (
              <li key={entry.id} className="flex min-w-0 flex-col gap-3 rounded-lg border border-line bg-surface shadow-xs p-4">
                <div className="flex min-w-0 items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="truncate font-display text-base font-semibold text-ink-900">{entry.partner_name}</h2>
                    <p className="mt-0.5 text-xs tabular-nums text-muted">{sentAt} WIB · {entry.order_no}</p>
                  </div>
                  <span className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                    received ? 'border-ok/25 bg-ok-bg text-ok-fg' : 'border-order-pengiriman/30 bg-order-pengiriman-bg text-order-pengiriman'
                  }`}>
                    <Truck className="size-3 shrink-0" aria-hidden="true" />
                    {received ? 'Diterima' : 'Dikirim'}
                  </span>
                </div>

                <p className="text-sm text-ink-700">
                  <span className="font-semibold tabular-nums text-ink-900">{totalQty} pcs</span>
                  <span className="text-muted"> · {entry.items.length} produk</span>
                </p>

                <div className="mt-auto flex items-center gap-2 border-t border-line pt-3">
                  {proofUrl ? (
                    <a href={proofUrl} target="_blank" rel="noopener noreferrer"
                      onClick={(event) => {
                        if (!proofUrl.startsWith('data:')) return
                        event.preventDefault()
                        const win = window.open('')
                        if (!win) return
                        win.document.write(
                          `<!DOCTYPE html><html><head><title>Bukti ${entry.order_no}</title><meta name="viewport" content="width=device-width, initial-scale=1.0"><style>body{margin:0;background:#0f172a;display:flex;justify-content:center;align-items:center;min-height:100vh;}img{max-width:95vw;max-height:95vh;object-fit:contain;border-radius:8px;}</style></head><body><img src="${proofUrl}" alt="Bukti penerimaan" /></body></html>`
                        )
                        win.document.close()
                      }}
                      className="inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-md border border-line px-3 text-xs font-semibold text-ink-900 hover:bg-paper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900">
                      <ExternalLink className="size-3.5" aria-hidden="true" />Bukti foto
                    </a>
                  ) : null}
                  <button type="button" onClick={() => onViewOrder(entry.id, received ? 'selesai' : 'dalam_pengiriman')}
                    className="inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-md border border-line px-3 text-xs font-semibold text-ink-900 hover:bg-paper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900">
                    Lihat pesanan
                    <ChevronRight className="size-3.5" aria-hidden="true" />
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      ) : null}

      {(result?.total ?? 0) > (result?.page_size ?? 20) ? (
        <nav className="flex items-center justify-between gap-3" aria-label="Halaman log pengiriman">
          <button type="button" disabled={page <= 1} onClick={() => onPageChange(page - 1)} className="min-h-11 rounded-md border border-line bg-surface px-4 text-sm font-semibold text-ink-900 disabled:opacity-40">Sebelumnya</button>
          <span className="text-xs tabular-nums text-muted">Halaman {page} dari {totalPages}</span>
          <button type="button" disabled={page >= totalPages} onClick={() => onPageChange(page + 1)} className="min-h-11 rounded-md border border-line bg-surface px-4 text-sm font-semibold text-ink-900 disabled:opacity-40">Berikutnya</button>
        </nav>
      ) : null}
    </section>
  )
}

function LiveWeeklyAnalysis({
  view, rows, loading, error, onRetry,
}: {
  view: 'supply' | 'comparison' | 'branches'
  rows: LiveWeeklyDetail[]
  loading: boolean
  error: Error | null
  onRetry: () => void
}) {
  const entries = new Map<string, { name: string; detail: string; consumed: number; stock: number }>()
  for (const row of rows) {
    const key = view === 'comparison' ? row.product_id : view === 'branches' ? row.partner_id : `${row.partner_id}:${row.product_id}`
    const current = entries.get(key) ?? {
      name: view === 'comparison' ? row.product_name : row.partner_name,
      detail: view === 'comparison' ? 'Seluruh cabang' : view === 'branches' ? row.city : row.product_name,
      consumed: 0,
      stock: 0,
    }
    current.consumed += row.consumed
    current.stock += row.current_qty
    entries.set(key, current)
  }
  const ranked = [...entries.values()].sort((a, b) => view === 'supply'
    ? a.stock - b.stock || b.consumed - a.consumed
    : b.consumed - a.consumed || a.name.localeCompare(b.name, 'id-ID'))
  if (loading) return <LoadingState label="Memuat stok dan konsumsi minggu ini..." />
  if (error) return <ErrorState message={getErrorMessage(error)} onRetry={onRetry} />
  return (
    <div className="min-w-0">
      <p className="mb-3 text-sm text-muted">Data langsung dari log mitra sejak Senin minggu ini. Diperbarui saat ada perubahan stok.</p>
      {ranked.length === 0 ? <EmptyState title="Belum ada data mitra" description="Data akan muncul setelah mitra dan produk tersedia." /> : (
        <div className="max-h-[65vh] overflow-auto rounded-lg border border-line">
          <table className="w-full min-w-[460px] border-collapse text-left text-sm">
            <thead className="sticky top-0 bg-paper text-xs font-semibold text-ink-800">
              <tr><th scope="col" className="px-3 py-3">{view === 'comparison' ? 'Produk' : 'Mitra'}</th><th scope="col" className="px-3 py-3">{view === 'branches' ? 'Wilayah' : view === 'supply' ? 'Produk' : 'Cakupan'}</th><th scope="col" className="px-3 py-3 text-right">Berkurang minggu ini</th><th scope="col" className="px-3 py-3 text-right">Sisa stok</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {ranked.map((row, index) => (
                <tr key={`${row.name}:${row.detail}:${index}`} className="odd:bg-surface even:bg-paper/60">
                  <th scope="row" className="px-3 py-3 font-semibold text-ink-900">{row.name}</th>
                  <td className="px-3 py-3 text-muted">{row.detail}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{row.consumed.toLocaleString('id-ID')} pcs</td>
                  <td className="px-3 py-3 text-right tabular-nums">{row.stock.toLocaleString('id-ID')} pcs</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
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
  onRetry: () => void
  onExport: () => void
  onAnalysisCreated: (runId: string) => void
}) {
  const queryClient = useQueryClient()
  const [startingAi, setStartingAi] = useState(false)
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
  const [activeSection, setActiveSection] = useState<'reference' | 'weekly' | 'supply' | 'comparison' | 'branches' | 'logs' | null>(null)
  const referenceInputRef = useRef<HTMLInputElement>(null)
  const rawReferences = useQuery<{ files: RawReference[] }>({
    queryKey: ['admin-raw-references'],
    queryFn: getRawReferences,
  })
  const visibleReferences = rawReferences.data?.files.filter((file) => showAllReferences || file.origin === 'admin') ?? []
  const adminReferenceCount = rawReferences.data?.files.filter((file) => file.origin === 'admin').length ?? 0
  const partnerLogs = useQuery<StockLog[]>({
    queryKey: ['admin-stock-logs-partner', selectedPartner?.partner_id],
    queryFn: () => getPartnerStockLogsById(selectedPartner!.partner_id),
    enabled: selectedPartner !== null,
  })
  const liveDetails = useQuery<LiveWeeklyDetail[]>({
    queryKey: ['admin-live-weekly-details'],
    queryFn: getLiveWeeklyDetails,
    enabled: activeSection === 'supply' || activeSection === 'comparison' || activeSection === 'branches',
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
    setStartingAi(true)
    try {
      const created = await createAnalysisRun(periodStart, periodEnd)
      setAnalysisRun(created.id)
      setLastCreatedRange({ start: periodStart, end: periodEnd })
      setPeriodModalOpen(false)
      await queryClient.invalidateQueries({ queryKey: ['analysis-runs'] })
      toast.success(`Run analisis (${periodStart} s/d ${periodEnd}) dibuat. Lanjutkan Training model di AI Insights.`)
      onAnalysisCreated(created.id)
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
    <section className="dashboard-panel-enter space-y-4" aria-labelledby="data-science-title">
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          <h1 id="data-science-title" className="font-display text-2xl font-semibold text-ink-900 sm:text-3xl">Log & Data</h1>        </div>
        <button type="button" onClick={() => setPeriodModalOpen(true)} disabled={startingAi}
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-md bg-ink-900 px-4 text-sm font-semibold text-white hover:bg-ink-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900 disabled:cursor-not-allowed disabled:opacity-50">
          {startingAi ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="size-4" aria-hidden="true" />}
          {startingAi ? 'Memproses...' : 'Perbarui analisis'}
        </button>
      </header>
      {analysisRun ? (
        <output className="block text-xs text-ok-fg">
          Laporan periode {lastCreatedRange ? `${lastCreatedRange.start} s/d ${lastCreatedRange.end}` : 'terpilih'} tersimpan. Tinjau dan jalankan Training model di AI Insights.
        </output>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-label="Kategori Log & Data">
        {([
          { id: 'reference', title: 'Referensi & analisis(Upload data untuk training model)', metric: rawReferences.isLoading ? 'Memuat...' : `${adminReferenceCount} file Admin`, Icon: Database },
          { id: 'weekly', title: 'Analisis Perubahan Stok Mingguan per Mitra', metric: summaryLoading ? 'Memuat...' : `${summary?.total_logs_this_week ?? 0} log minggu ini`, Icon: BarChart3 },
          { id: 'supply', title: 'Penjualan & pasokan mitra', metric: 'Ringkasan pasokan', Icon: Truck },
          { id: 'comparison', title: 'Perbandingan penjualan', metric: 'Grafik cabang', Icon: BarChart3 },
          { id: 'branches', title: 'Cabang', metric: `${totalPartners} cabang`, Icon: Store },
          { id: 'logs', title: 'Log perkembangan per mitra', metric: logPartnersLoading ? 'Memuat...' : `${logPartners.length} mitra`, Icon: History },
        ] as const).map(({ id, title, metric, Icon }) => (
          <button key={id} type="button" onClick={() => setActiveSection(id)}
            className="group flex min-h-36 min-w-0 flex-col justify-between rounded-xl border border-line bg-surface shadow-xs p-4 text-left transition-colors hover:border-ink-500/50 hover:bg-ink-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900 sm:p-5"
            aria-label={`Buka ${title}`}>
            <span className="flex w-full items-start justify-between gap-3">
              <span className="font-display text-base font-semibold leading-snug text-ink-900 sm:text-lg">{title}</span>
              <Icon className="size-5 shrink-0 text-ink-700" aria-hidden="true" />
            </span>
            <span className="flex w-full items-end justify-between gap-2 border-t border-line pt-3 text-sm">
              <span className="tabular-nums text-ink-700">{metric}</span>
              <ChevronRight className="size-4 shrink-0 text-ink-700 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
            </span>
          </button>
        ))}
      </div>

      <Dialog.Root open={activeSection !== null} onOpenChange={(open) => { if (!open) setActiveSection(null) }}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-ink-900/60" />
          <Dialog.Content className="fixed inset-x-2 top-1/2 z-50 mx-auto flex max-h-[calc(100dvh-1rem)] w-auto max-w-6xl -translate-y-1/2 flex-col overflow-hidden rounded-xl bg-paper shadow-2xl focus:outline-none sm:inset-x-6 sm:max-h-[calc(100dvh-3rem)]">
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-line bg-surface px-4 py-3 sm:px-6">
              <Dialog.Title className="min-w-0 font-display text-base font-semibold text-ink-900 sm:text-lg">
                {{ reference: 'Referensi & analisis', weekly: 'Analisis Perubahan Stok Mingguan per Mitra', supply: 'Penjualan & pasokan mitra', comparison: 'Perbandingan penjualan', branches: 'Cabang', logs: 'Log perkembangan per mitra' }[activeSection ?? 'reference']}
              </Dialog.Title>
              <Dialog.Description className="sr-only">Detail fitur Log & Data</Dialog.Description>
              <Dialog.Close className="grid size-11 shrink-0 place-items-center rounded-md text-ink-700 hover:bg-ink-100 focus-visible:outline-2 focus-visible:outline-ink-900" aria-label="Tutup modal">
                <X className="size-5" aria-hidden="true" />
              </Dialog.Close>
            </div>
            <div className="min-h-0 min-w-0 overflow-y-auto p-3 sm:p-5">
              {activeSection === 'weekly' && <div className="mb-4">

      <dl className="dashboard-surface grid divide-y divide-line px-4 sm:grid-cols-3 sm:divide-x sm:divide-y-0 sm:px-0">
        <div className="py-3 sm:px-4">
          <dt className="text-xs font-semibold uppercase tracking-wider text-muted">Log minggu ini</dt>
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

      {(activeSection === 'supply' || activeSection === 'comparison' || activeSection === 'branches') && (
        <LiveWeeklyAnalysis view={activeSection} rows={liveDetails.data ?? []} loading={liveDetails.isLoading}
          error={liveDetails.error} onRetry={() => void liveDetails.refetch()} />
      )}

      {activeSection === 'logs' && <div className="dashboard-surface overflow-hidden">
        <div className="border-b border-line px-4 py-3">
          <h3 className="font-semibold text-ink-900">Log perkembangan per mitra</h3>
        </div>
        {logPartnersError ? <div className="p-4"><ErrorState message={getErrorMessage(logPartnersError)} onRetry={onRetry} /></div> : null}
        {logPartnersLoading ? <LoadingState label="Memuat daftar mitra..." /> : null}
        {!logPartnersLoading && !logPartnersError && logPartners.length === 0 ? <EmptyState title="Belum ada log stok" description="Mitra akan muncul setelah mengirim laporan perubahan stok." /> : null}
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
      <Dialog.Root open={periodModalOpen} onOpenChange={(open) => {
        if (!open && !startingAi) setPeriodModalOpen(false)
      }}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-ink-900/60" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-line bg-surface p-5 shadow-2xl focus:outline-none sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <Dialog.Title className="font-display text-lg font-semibold text-ink-900">
                  Pilih Periode Analisis Data
                </Dialog.Title>
              </div>
              <button
                type="button"
                disabled={startingAi}
                onClick={() => setPeriodModalOpen(false)}
                aria-label="Tutup dialog periode analisis"
                className="grid size-9 shrink-0 place-items-center rounded-lg text-ink-500 hover:bg-paper hover:text-ink-900 disabled:opacity-50"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              {/* Pilihan cepat periode */}
              <div>
                <p className="text-xs font-semibold text-ink-800">Pilihan Cepat</p>
                <div className="mt-2 grid grid-cols-2 gap-2">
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
                        className={`min-h-11 rounded-lg border px-3 py-2 text-left text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900 ${
                          active
                            ? 'border-ink-900 bg-ink-900 text-white'
                            : 'border-line bg-paper text-ink-800 hover:border-ink-400 hover:bg-surface'
                        }`}
                      >
                        <span className="block">{preset.label}</span>
                        <span className={`mt-0.5 block text-[11px] font-normal tabular-nums ${active ? 'text-white/80' : 'text-muted'}`}>
                          {preset.start === preset.end ? preset.start : `${preset.start} s/d ${preset.end}`}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Pilih satu hari di minggu ini */}
              <div>
                <p className="text-xs font-semibold text-ink-800">Pilih Hari di Minggu Ini (1 Hari)</p>
                <div className="mt-2 grid grid-cols-7 gap-1.5">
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
                        className={`flex min-h-11 flex-col items-center justify-center rounded-lg border px-1 py-1.5 text-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900 disabled:cursor-not-allowed disabled:opacity-35 ${
                          selectedSingle
                            ? 'border-ink-900 bg-ink-900 text-white'
                            : 'border-line bg-surface text-ink-800 hover:border-ink-400 hover:bg-paper'
                        }`}
                      >
                        <span className={`text-[10px] font-medium ${selectedSingle ? 'text-white/80' : 'text-muted'}`}>
                          {day.label}
                        </span>
                        <span className="font-display text-xs font-bold tabular-nums">{day.dayNum}</span>
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Rentang tanggal kustom */}
              <div>
                <p className="text-xs font-semibold text-ink-800">Rentang Tanggal Kustom (Maksimal 31 Hari)</p>
                <div className="mt-2 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <label className="block">
                    <span className="mb-1 block text-[11px] font-medium text-muted">Dari tanggal</span>
                    <input
                      type="date"
                      max={todayWib}
                      value={periodStart}
                      disabled={startingAi}
                      onChange={(e) => setPeriodStart(e.target.value)}
                      className="min-h-11 w-full rounded-lg border border-line bg-surface px-3 text-sm tabular-nums text-ink-900 focus:border-ink-700 focus:outline-none"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[11px] font-medium text-muted">Sampai tanggal</span>
                    <input
                      type="date"
                      max={todayWib}
                      value={periodEnd}
                      disabled={startingAi}
                      onChange={(e) => setPeriodEnd(e.target.value)}
                      className="min-h-11 w-full rounded-lg border border-line bg-surface px-3 text-sm tabular-nums text-ink-900 focus:border-ink-700 focus:outline-none"
                    />
                  </label>
                </div>
              </div>

              {/* Ringkasan & Validasi */}
              {periodValidationError ? (
                <p role="alert" className="rounded-lg border border-crit/30 bg-crit-bg px-3 py-2 text-xs font-medium text-crit-fg">
                  {periodValidationError}
                </p>
              ) : (
                <div className="rounded-lg border border-line bg-paper px-3 py-2.5 text-xs text-ink-800">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-ink-950">Periode yang akan diambil</span>
                    <span className="rounded-md bg-ink-900/8 px-2 py-0.5 font-display font-bold tabular-nums text-ink-900">
                      {selectedPeriodDays} hari
                    </span>
                  </div>
                  <p className="mt-1 tabular-nums text-ink-700">
                    {periodStart} s/d {periodEnd} WIB
                  </p>
                  <p className="mt-1 text-[11px] leading-relaxed text-muted">
                    Mengambil seluruh profil mitra, alamat/domisili, perubahan stok, log jam &amp; menit WIB, serta pesanan hanya pada rentang ini.
                  </p>
                </div>
              )}
            </div>

            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={startingAi}
                onClick={() => setPeriodModalOpen(false)}
                className="min-h-11 rounded-md border border-line px-4 text-sm font-semibold text-ink-900 hover:bg-paper disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={startingAi || Boolean(periodValidationError)}
                onClick={() => void handleRunAnalysis()}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-ink-900 px-4 text-sm font-semibold text-white hover:bg-ink-700 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900"
              >
                <span>{startingAi ? 'Mengambil & Menganalisis...' : 'Mulai Analisis'}</span>
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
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
      className="group flex min-w-0 flex-col rounded-xl border border-line bg-surface shadow-xs p-4 text-left shadow-2xs transition-[border-color,box-shadow,transform] duration-200 ease-out hover:-translate-y-0.5 hover:border-ink-500/40 hover:shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-700 motion-reduce:transform-none sm:p-5"
    >
      <div className="flex w-full items-start justify-between gap-3">
        <div className="min-w-0">
          <span className="text-[11px] font-semibold text-ink-700">{eyebrow}</span>
          <h2 className="mt-1 font-display text-base font-semibold text-ink-900 sm:text-lg">{title}</h2>
        </div>
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-ink-50 text-ink-700 ring-1 ring-line">
          <Icon className="size-4" aria-hidden="true" />
        </span>
      </div>
      <div className="mt-5 min-w-0 flex-1">
        <p className="font-display text-xl font-semibold leading-tight text-ink-900 break-words sm:text-2xl">{value}</p>
        <p className="num mt-2 text-sm font-semibold tabular-nums text-ink-700">{metric}</p>
        {visual ? <div className="mt-4">{visual}</div> : null}
      </div>
      <div className="mt-5 flex w-full items-center justify-between gap-3 border-t border-line pt-3 text-xs">
        <span className="min-w-0 text-muted">{detail}</span>
        <span className="inline-flex shrink-0 items-center gap-1.5 font-semibold text-ink-700 group-hover:text-ink-900">
          Rincian <ArrowRight className="size-3.5 transition-transform duration-200 group-hover:translate-x-0.5 motion-reduce:transform-none" aria-hidden="true" />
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
}: {
  data?: AIInsights
  loading: boolean
  error: Error | null
  onRetry: () => void
  requestedRunId: string | null
}) {
  const queryClient = useQueryClient()
  const [startingAi, setStartingAi] = useState(false)
  const activeRun = useRef<string | null>(null)
  const processingRunId = useRef<string | null>(null)
  const [previewOpen, setPreviewOpen] = useState(false)
  const analysisRuns = useQuery<{ runs: AnalysisRun[]; active_run_id: string | null }>({
    queryKey: ['analysis-runs'],
    queryFn: getAnalysisRuns,
    refetchOnMount: 'always',
    refetchInterval: (query) => {
      const runs = query.state.data?.runs ?? []
      const trackedRun = requestedRunId
        ? runs.find((run) => run.id === requestedRunId)
        : runs[0]
      return trackedRun && ['processing', 'creating'].includes(trackedRun.status) ? 5000 : false
    },
  })
  const selectedAnalysisRun = requestedRunId
    ? analysisRuns.data?.runs.find((run) => run.id === requestedRunId) ?? null
    : analysisRuns.data?.runs[0] ?? null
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
      void queryClient.invalidateQueries({ queryKey: ['admin-ai-insights'] })
      void queryClient.invalidateQueries({ queryKey: ['admin-weekly-summary'] })
      void queryClient.invalidateQueries({ queryKey: ['admin-stock-log-partners'] })
      void queryClient.invalidateQueries({ queryKey: ['analysis-artifacts', runId] })
      onRetry()
      toast.success('Hasil terbaru sudah diterbitkan dan grafik diperbarui.')
    } else {
      toast.error(completedRun.error ?? 'Training gagal. Hasil aktif sebelumnya tetap digunakan.')
    }
  }, [analysisRuns.data, onRetry, queryClient])
  const runStatus = useQuery<AiRunStatus>({
    queryKey: ['admin-ai-run'],
    queryFn: getAiRunStatus,
    refetchInterval: (query) => query.state.data?.status === 'running' ? 1000 : false,
  })

  const weeklySummaryQuery = useQuery<WeeklySummary>({
    queryKey: ['admin-weekly-summary'],
    queryFn: () => getWeeklySummary(),
  })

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
  const analyzedDays = data?.weekly_facts?.metadata.period_days ?? 7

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
      return weeklyPerformers.map((p) => {
        const groupMatch = partnerFastMovingGroups.find((g) => g.partner_name === p.partner_name)
        return {
          partner_id: groupMatch?.partner_id ?? p.partner_name,
          partner_name: p.partner_name,
          region: p.region,
          partner_type: groupMatch?.partner_type,
          weekly_consumption: p.weekly_units,
          daily_velocity: groupMatch?.total_daily_velocity ?? Math.round(p.weekly_units / analyzedDays),
          turnover_rate: groupMatch?.avg_turnover_rate,
          top_product: groupMatch?.top_product.product_name,
          percentage: p.percentage,
        }
      })
    }

    return partnerFastMovingGroups.map((group) => ({
      partner_id: group.partner_id,
      partner_name: group.partner_name,
      partner_type: group.partner_type,
      weekly_consumption: group.total_weekly_units,
      daily_velocity: group.total_daily_velocity,
      turnover_rate: group.avg_turnover_rate,
      top_product: group.top_product.product_name,
    }))
  }, [data?.weekly_facts?.top_performers_partners, partnerFastMovingGroups])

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
      return locatedRegions.map((region) => ({
        region: [region.regency_name, region.province_name].filter(hasLocation).join(', '),
        province: region.province_name,
        restock_units: region.partners.reduce((sum, partner) => sum + partner.weekly_units, 0),
        partner_count: region.partners.length,
        percentage: totalUnits > 0 ? Math.round(region.partners.reduce((sum, partner) => sum + partner.weekly_units, 0) / totalUnits * 100) : undefined,
        metric_label: 'Konsumsi produk',
        unit_label: 'pcs',
      })).sort((a, b) => b.restock_units - a.restock_units)
    }

    const locatedWeeklyHotspots = weeklyHotspots.filter((hotspot) => hasLocation(hotspot.region) || hasLocation(hotspot.province))
    if (locatedWeeklyHotspots.some((hotspot) => hotspot.weekly_units > 0)) {
      return locatedWeeklyHotspots.map((wh) => ({
        region: [wh.region, wh.province].filter(hasLocation).join(', '),
        province: wh.province,
        restock_units: wh.weekly_units,
        partner_count: wh.active_partners,
        metric_label: 'Konsumsi mingguan',
        unit_label: 'pcs',
      })).sort((a, b) => b.restock_units - a.restock_units)
    }

    return []
  }, [data])

  const topRegion = topRegionsList.length > 0 ? topRegionsList[0] : undefined

  // 4. Data Mitra Paling Aktif Update Stok
  const partnerActivityList = useMemo<PartnerActivityItem[]>(() => {
    const breakdown = weeklySummaryQuery.data?.partner_daily_log_breakdown ?? []
    const map = new Map<string, { partner_id: string; partner_name: string; total_logs: number; days: Set<string>; last_day?: string }>()

    for (const item of breakdown) {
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

    const items: PartnerActivityItem[] = Array.from(map.values()).map((p) => {
      const active_days = p.days.size
      const compliance_status: PartnerActivityItem['compliance_status'] =
        active_days >= 5 ? 'Sangat Disiplin' : active_days >= 3 ? 'Cukup Aktif' : 'Perlu Perhatian'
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
  }, [weeklySummaryQuery.data])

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
    if (!selectedAnalysisRun || !['draft', 'approved'].includes(selectedAnalysisRun.status)) {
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
    if (!selectedAnalysisRun || !['draft', 'approved'].includes(selectedAnalysisRun.status)) return
    setStartingAi(true)
    processingRunId.current = selectedAnalysisRun.id
    try {
      await actionAnalysisRun(selectedAnalysisRun.id, 'process', undefined, 'analysis')
      await analysisRuns.refetch()
      await artifacts.refetch()
      toast.success(`Training run ${selectedAnalysisRun.id.slice(0, 8)} dimulai. Hasil aktif tidak berubah sampai proses berhasil.`)
    } catch (err) {
      processingRunId.current = null
      toast.error(getErrorMessage(err))
    } finally {
      setStartingAi(false)
    }
  }

  return (
    <section className="dashboard-panel-enter min-w-0 space-y-6" aria-labelledby="ai-insights-title">
      <div className="flex flex-col gap-4 border-b border-line pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 id="ai-insights-title" className="font-display text-2xl font-semibold text-ink-900 sm:text-3xl">
            AI Insights
          </h1>
          <p className="mt-1 max-w-xl text-sm leading-5 text-muted">
            Ringkasan konsumsi produk, performa cabang, aktivitas wilayah, dan kepatuhan laporan stok.
          </p>
          <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted tabular-nums">
            <span>
              {data?.weekly_facts?.metadata.start_date
                ? `Data aktif: ${data.weekly_facts.metadata.start_date} s/d ${data.weekly_facts.metadata.end_date}`
                : 'Belum ada data terbit'}
            </span>
            {lastAnalysis ? (
              <>
                <span aria-hidden="true">·</span>
                <span>Diperbarui {formatDetailedDateTime(lastAnalysis)}</span>
              </>
            ) : null}
            {data?.model_evaluation ? (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  {data.model_evaluation.calibrated
                    ? `Model AI aktif (${data.model_evaluation.evaluation_samples} data uji)`
                    : 'Prioritas stok pakai aturan cabang'}
                </span>
              </>
            ) : null}
          </p>
          {selectedAnalysisRun && selectedAnalysisRun.id !== analysisRuns.data?.active_run_id ? (
            <p className="mt-2 inline-flex items-center rounded-md border border-line bg-paper px-2.5 py-1 text-xs font-medium text-ink-800 tabular-nums">
              {selectedAnalysisRun.status === 'creating'
                ? `Menyiapkan data ${selectedAnalysisRun.start_date} s/d ${selectedAnalysisRun.end_date}...`
                : selectedAnalysisRun.status === 'processing'
                  ? `Training model ${selectedAnalysisRun.start_date} s/d ${selectedAnalysisRun.end_date} sedang berjalan...`
                  : selectedAnalysisRun.status === 'draft' || selectedAnalysisRun.status === 'approved'
                    ? `Data baru (${selectedAnalysisRun.start_date} s/d ${selectedAnalysisRun.end_date}) siap ditinjau. Klik Training model untuk menerapkan.`
                    : `Laporan ${selectedAnalysisRun.start_date} s/d ${selectedAnalysisRun.end_date} belum diterbitkan.`}
            </p>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:shrink-0 sm:justify-end">
          <button
            type="button"
            onClick={() => void handleRunAiAnalysis()}
            disabled={startingAi || runStatus.data?.status === 'running' || loading || !selectedAnalysisRun || !['draft', 'approved'].includes(selectedAnalysisRun.status)}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-ink-900 px-4 text-sm font-semibold text-white transition-colors hover:bg-ink-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {startingAi || runStatus.data?.status === 'running' ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                <span>Menganalisis...</span>
              </>
            ) : (
              <>
                <RotateCcw className="size-4" aria-hidden="true" />
                <span>Training model</span>
              </>
            )}
          </button>
        </div>
      </div>
      {runStatus.data?.status === 'running' ? <p role="status" className="text-xs text-muted">Analisis berjalan di server. Data akan diperbarui saat selesai.</p> : null}
      {runStatus.data?.status === 'failed' ? <p role="status" className="text-xs text-crit-fg">Analisis terakhir gagal. Periksa log API.</p> : null}

      {error ? <ErrorState message={getErrorMessage(error)} onRetry={onRetry} /> : null}

      {loading ? (
        <LoadingState label="Memuat 4 kategori analisis AI..." />
      ) : error ? null : (
        <>
          <div className="grid min-w-0 gap-4 md:grid-cols-2" aria-label="Ringkasan analisis AI">
            <AiOverviewCard
              eyebrow="Konsumsi produk"
              title="Konsumsi produk tertinggi"
              value={totalSoldUnits > 0 ? topProduct.product_name : 'Belum ada data konsumsi'}
              metric={totalSoldUnits > 0 ? topProduct.weekly_units.toLocaleString('id-ID') + ' pcs berkurang · ' + topProduct.share_pct + '% pangsa' : 'Buat laporan untuk melihat hasil'}
              detail={'4 produk resmi · ' + totalSoldUnits.toLocaleString('id-ID') + ' pcs dalam ' + analyzedDays + ' hari'}
              Icon={Package}
              onClick={() => setActiveModal('products')}
              visual={totalSoldUnits > 0 ? (
                <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-ink-100" role="img" aria-label={productSalesList.map((product) => product.product_name + ' ' + product.share_pct + '%').join(', ')}>
                  {productSalesList.map((product, index) => (
                    <span
                      key={product.product_name}
                      className={['bg-ink-900', 'bg-ink-700', 'bg-ink-500', 'bg-ink-100'][index]}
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
              value={topPartner?.partner_name ?? 'Belum ada data mitra'}
              metric={topPartner ? topPartner.weekly_consumption.toLocaleString('id-ID') + ' pcs dalam ' + analyzedDays + ' hari' : 'Belum ada konsumsi tercatat'}
              detail={topPartner?.region || 'Lihat peringkat seluruh mitra'}
              Icon={Store}
              onClick={() => setActiveModal('partners')}
            />
            <AiOverviewCard
              eyebrow="Sebaran wilayah"
              title="Aktivitas wilayah"
              value={topRegion?.region ?? 'Belum ada data wilayah'}
          metric={topRegion ? topRegion.restock_units.toLocaleString('id-ID') + ' ' + (topRegion.unit_label ?? 'kejadian') : 'Belum ada aktivitas wilayah'}
          detail={topRegionsList.length.toLocaleString('id-ID') + ' wilayah · ' + (topRegion?.metric_label ?? 'aktivitas')}
              Icon={MapPin}
              onClick={() => setActiveModal('regions')}
            />
            <AiOverviewCard
              eyebrow="Laporan stok"
              title="Mitra paling aktif melapor"
              value={topActivePartner?.partner_name ?? 'Belum ada laporan stok'}
              metric={topActivePartner ? topActivePartner.total_logs.toLocaleString('id-ID') + ' laporan · ' + topActivePartner.active_days + ' dari ' + analyzedDays + ' hari' : 'Belum ada laporan minggu ini'}
              detail={partnerActivityList.filter((partner) => partner.active_days >= Math.min(5, analyzedDays)).length.toLocaleString('id-ID') + ' mitra aktif minimal ' + Math.min(5, analyzedDays) + ' hari'}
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
          />

          <TopPartnersDetailModal
            open={activeModal === 'partners'}
            onOpenChange={(open) => {
              if (!open) setActiveModal(null)
            }}
            partners={topPartnersList}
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
          />
          <AnalysisRunPreviewModal
            open={previewOpen}
            onOpenChange={setPreviewOpen}
            run={selectedAnalysisRun}
            artifacts={artifacts.data}
            loading={artifacts.isLoading || analysisRuns.isLoading}
            continuing={startingAi || selectedAnalysisRun?.status === 'processing'}
            onContinue={() => void handleContinueWithArtifacts()}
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
    <section className="dashboard-surface min-w-0 overflow-hidden" aria-labelledby="partner-analysis-title">
      <div className="flex flex-col gap-3 border-b border-line p-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h2 id="partner-analysis-title" className="font-display text-lg font-semibold text-ink-900">Analisis seluruh mitra</h2>
          <p className="mt-1 text-xs text-muted">
            {analysis
              ? `${(keyword ? rows.length : analysis.rows.length).toLocaleString('id-ID')} mitra · ${analysis.metadata.start_date}–${analysis.metadata.end_date}`
              : 'Laporan Data Science belum tersedia'}
          </p>
        </div>
        <label className="block sm:w-64">
          <span className="sr-only">Cari mitra atau wilayah</span>
          <input type="search" value={search} onChange={(event) => setSearch(event.target.value)}
            placeholder="Cari mitra atau wilayah" className="min-h-11 w-full rounded-md border border-line bg-surface px-3 text-base text-ink-900 sm:text-sm" />
        </label>
      </div>
      {!analysis || analysis.rows.length === 0 ? (
        <p className="p-4 text-sm text-muted">Belum ada hasil analisis mitra untuk ditampilkan.</p>
      ) : rows.length === 0 ? (
        <p className="p-4 text-sm text-muted">Tidak ada mitra yang cocok dengan pencarian.</p>
      ) : (
        <>
          <p id="partner-analysis-scroll-hint" className="border-b border-line bg-ink-50/60 px-4 py-2 text-xs text-muted lg:hidden">
            Geser tabel ke samping untuk melihat semua kolom.
          </p>
          <div className="max-h-[70vh] overflow-auto overscroll-x-contain" role="region"
            aria-label="Tabel analisis mitra" aria-describedby="partner-analysis-scroll-hint" tabIndex={0}>
            <table className="w-full min-w-[880px] border-separate border-spacing-0 bg-surface text-left text-sm">
              <caption className="sr-only">
                Analisis mingguan setiap mitra: konsumsi, hari pelaporan, log stok, kejadian kritis, stok habis, dan permintaan restock.
              </caption>
              <thead>
                <tr>
                  <th scope="col" className="sticky top-0 left-0 z-30 border-r border-b border-line bg-ink-50 px-3 py-2.5 text-xs font-semibold whitespace-nowrap text-ink-700 sm:px-4">Mitra</th>
                  <th scope="col" className="sticky top-0 z-20 border-r border-b border-line bg-ink-50 px-3 py-2.5 text-xs font-semibold whitespace-nowrap text-ink-700 sm:px-4">Wilayah</th>
                  {PARTNER_COLUMNS.map((column) => (
                    <th key={column.key} scope="col"
                      className="sticky top-0 z-20 border-r border-b border-line bg-ink-50 px-3 py-2.5 text-right text-xs font-semibold whitespace-nowrap text-ink-700 sm:px-4">
                      {column.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.partner_id} className="odd:bg-ink-50 hover:bg-ink-100">
                    <th scope="row" className="sticky left-0 z-10 border-r border-b border-line bg-inherit px-3 py-2.5 font-medium text-ink-900 sm:px-4">
                      {row.partner_name}
                    </th>
                    <td className="border-r border-b border-line px-3 py-2.5 text-ink-700 sm:px-4">
                      {[row.regency_name, row.province_name].filter((value) => value && !/^(unknown|tidak diketahui)$/i.test(value)).join(', ') || '—'}
                    </td>
                    {PARTNER_COLUMNS.map((column) => {
                      const value = row[column.key]
                      const alert = ALERT_COLUMNS.has(column.key) && value > 0
                      return (
                        <td key={column.key}
                          className={`border-r border-b border-line px-3 py-2.5 text-right tabular-nums sm:px-4 ${
                            alert ? 'font-semibold text-crit-fg' : value === 0 ? 'text-muted' : 'text-ink-900'
                          }`}>
                          {number(value)}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row" className="sticky bottom-0 left-0 z-30 border-r border-t-2 border-line bg-ink-100 px-3 py-2.5 text-xs font-semibold whitespace-nowrap text-ink-900 sm:px-4">
                    Total {rows.length.toLocaleString('id-ID')} mitra
                  </th>
                  <td className="sticky bottom-0 z-20 border-r border-t-2 border-line bg-ink-100 px-3 py-2.5 text-xs text-muted sm:px-4">—</td>
                  {PARTNER_COLUMNS.map((column) => (
                    <td key={column.key}
                      className="sticky bottom-0 z-20 border-r border-t-2 border-line bg-ink-100 px-3 py-2.5 text-right text-xs font-semibold tabular-nums text-ink-900 sm:px-4">
                      {number(totals[column.key])}
                    </td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>
        </>
      )}
    </section>
  )
}

function AdminDashboard() {
  const { user, logout, isLoading: authLoading } = useAuth()
  const navigate = useNavigate()
  const { chat } = Route.useSearch()
  const queryClient = useQueryClient()
  const [tab, setTabState] = useState<AdminTab>(chat ? 'chat' : 'stocks')
  const [requestedAnalysisRunId, setRequestedAnalysisRunId] = useState<string | null>(null)
  const [lastChatId, setLastChatId] = useState<string | null>(chat ?? null)
  const [dailyHistoryOpen, setDailyHistoryOpen] = useState(false)
  const [weeklyHistoryOpen, setWeeklyHistoryOpen] = useState(false)
  const [weeklyHistoryMonth, setWeeklyHistoryMonth] = useState<string | null>(null)

  useEffect(() => {
    if (chat) {
      setTabState('chat')
      setLastChatId(chat)
    }
  }, [chat])

  const setTab = useCallback(
    (nextTab: AdminTab) => {
      setTabState(nextTab)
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
  const [shipmentPage, setShipmentPage] = useState(1)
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
    useState<OrderCategoryTab>('menunggu')
  const dirtyApprovalOrderIds = useRef(new Set<string>())

  const handleViewOrderDetail = (
    orderId: string,
    category: OrderCategoryTab = 'menunggu',
  ) => {
    setActiveOrderCategory(category)
    setSelectedOrderId(orderId)
    setTab('orders')
  }

  useInventoryEvents(user?.role === 'admin', 'admin', {
    onOrderUpdate: (event) => {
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
    staleTime: 60_000,
  })
  const dailyHistory = useQuery<FinanceDailyHistory>({
    queryKey: ['admin-finance-daily-history'],
    queryFn: getFinanceDailyHistory,
    enabled: user?.role === 'admin' && dailyHistoryOpen,
    staleTime: 60_000,
  })
  const weeklyHistory = useQuery<FinanceWeeklyHistory>({
    queryKey: ['admin-finance-weekly-history', weeklyHistoryMonth],
    queryFn: () => getFinanceWeeklyHistory(weeklyHistoryMonth ?? undefined),
    enabled: user?.role === 'admin' && weeklyHistoryOpen,
    staleTime: 60_000,
  })
  const stocks = useQuery<StockItem[]>({
    queryKey: ['admin-stocks'],
    queryFn: () => getStocks(),
    enabled: user?.role === 'admin' && (tab === 'stocks' || tab === 'orders'),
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
  })
  const shipmentLogs = useQuery<ShipmentLogPage>({
    queryKey: ['admin-shipment-logs', shipmentPage],
    queryFn: () => getShipmentLogs(shipmentPage),
    enabled: user?.role === 'admin' && tab === 'shipments',
    staleTime: Infinity,
  })
  const notifications = useQuery<NotificationFeed>({
    queryKey: ['admin-notifications'],
    queryFn: () => getAdminNotifications(),
    enabled: user?.role === 'admin',
    staleTime: Infinity,
  })

  const weeklySummary = useQuery<WeeklySummary>({
    queryKey: ['admin-live-weekly-summary'],
    queryFn: () => getLiveWeeklySummary(),
    enabled: user?.role === 'admin' && tab === 'data-science',
  })
  const logPartners = useQuery<StockLogPartner[]>({
    queryKey: ['admin-stock-log-partners'],
    queryFn: () => getPartnerStockLogs(),
    enabled: user?.role === 'admin' && tab === 'data-science',
  })
  const aiInsights = useQuery<AIInsights>({
    queryKey: ['admin-ai-insights'],
    queryFn: () => getAiInsights(),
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
    return (
      <main className="grid min-h-screen place-items-center bg-paper">
        <p className="text-sm text-muted" role="status">
          Memeriksa akses admin...
        </p>
      </main>
    )
  }

  return (
    <div className={`dashboard-page admin-dashboard text-text ${tab === 'chat' ? 'flex h-dvh flex-col overflow-hidden lg:flex-row' : 'min-h-screen pb-24 lg:flex lg:pb-0'}`}>
      <AdminSidebar
        tab={tab}
        onSelectTab={setTab}
        orderStatusBadges={orderStatusBadges}
        unreadNotifications={unread}
        notificationModalOpen={notificationModalOpen}
        onOpenNotifications={() => {
          void notifications.refetch()
          setNotificationModalOpen(true)
        }}
        onLogout={() => { void logout().then(() => navigate({ to: '/login' })).catch((error) => toast.error(getErrorMessage(error))) }}
      />

      <div className={tab === 'chat' ? 'flex min-h-0 min-w-0 flex-1 flex-col' : 'min-w-0 flex-1'}>
        <main className={tab === 'chat' ? 'flex min-h-0 w-full flex-1 flex-col overflow-hidden p-0 pb-[calc(5rem+env(safe-area-inset-bottom))] lg:pb-0' : 'mx-auto min-w-0 max-w-7xl space-y-6 px-4 py-6 pb-28 sm:px-6 sm:py-8 lg:px-8 lg:pb-8'}>
          {tab === 'stocks' && finance.data ? (
            <section aria-label="Estimasi penjualan titip jual" className="space-y-3">
              <div className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setDailyHistoryOpen(true)}
                  className="group min-w-0 cursor-pointer rounded-xl border border-line bg-surface shadow-xs p-4 text-left transition-colors hover:border-[#E04F33]/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900 sm:p-5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted">Penjualan hari ini</p>
                    <span className="text-[11px] font-medium text-muted">WIB</span>
                  </div>
                  <strong className="num mt-2.5 block break-words font-display text-2xl font-bold leading-tight tabular-nums text-ink-900 sm:text-4xl">
                    {Number(finance.data.sales_estimate_today).toLocaleString('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 })}
                  </strong>
                  <div className="mt-2.5 flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium tabular-nums text-muted">
                      {finance.data.stock_outflow_units_today.toLocaleString('id-ID')} pcs keluar
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-[#E04F33]">
                      Detail harian <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                    </span>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setWeeklyHistoryOpen(true)}
                  className="group min-w-0 cursor-pointer rounded-xl border border-line bg-surface shadow-xs p-4 text-left transition-colors hover:border-[#E04F33]/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900 sm:p-5"
                >
                  {(() => {
                    const weekProgress = getWeekProgressInfo(
                      finance.data.current_week_start_date,
                      finance.data.current_week_end_date,
                      finance.data.today_day,
                    )
                    return (
                      <>
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate text-xs font-semibold uppercase tracking-wide text-muted">
                            Minggu {finance.data.current_week}
                          </p>
                          <span className="shrink-0 rounded-full bg-ink-900 px-2 py-0.5 text-[10px] font-semibold tabular-nums text-white">
                            Hari {weekProgress.dayInWeek}/{weekProgress.totalDays}
                          </span>
                        </div>
                        <strong className="num mt-2.5 block break-words font-display text-2xl font-bold leading-tight tabular-nums text-ink-900 sm:text-4xl">
                          {Number(finance.data.sales_estimate_current_week).toLocaleString('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 })}
                        </strong>
                        <div className="mt-2.5 flex items-center justify-between gap-2 text-xs">
                          <span className="truncate font-medium tabular-nums text-muted">
                            {finance.data.stock_outflow_units_current_week.toLocaleString('id-ID')} pcs · Tgl {weekProgress.elapsedRangeLabel}
                          </span>
                          <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-[#E04F33]">
                            Riwayat <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                          </span>
                        </div>
                      </>
                    )
                  })()}
                </button>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-xl border border-line bg-surface shadow-xs px-4 py-2.5 text-xs text-muted">
                <span>Estimasi Dalam 30 hari <strong className="num ml-1 font-semibold tabular-nums text-ink-900">{Number(finance.data.sales_estimate_30d).toLocaleString('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 })}</strong></span>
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
          />
          {tab === 'stocks' && finance.isError ? (
            <ErrorState message={getErrorMessage(finance.error)} onRetry={() => void finance.refetch()} />
          ) : null}
          {tab === 'stocks' ? (
            <section aria-labelledby="summary-title" className="dashboard-panel-enter">
              <div className="mb-4 flex items-end justify-between gap-3">
                <div>
                  <p className="dashboard-eyebrow">Ringkasan</p>
                  <h1 id="summary-title" className="mt-1 font-display text-2xl font-semibold text-ink-900 sm:text-3xl">Kondisi operasional</h1>
                </div>
                <span className="hidden text-xs text-muted sm:block">Data terkini dari seluruh cabang</span>
              </div>
              {metrics.isError ? (
                <ErrorState message={getErrorMessage(metrics.error)} onRetry={() => void metrics.refetch()} />
              ) : (
                <div className="admin-summary grid md:grid-cols-3">
                  <Metric label="Cabang mitra" value={metrics.data?.totalBranches} detail="Cabang terdaftar" Icon={Building2} />
                  <Metric label="Cabang kritis" value={metrics.data?.criticalBranches} detail={`${metrics.data?.criticalItemsCount ?? 0} produk perlu perhatian`} Icon={AlertOctagon} critical />
                  <Metric label="Perlu persetujuan" value={pendingOrdersCount} detail="Pesanan menunggu keputusan" Icon={ClipboardCheck} />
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
              onActiveCategoryChange={setActiveOrderCategory}
            />
          ) : null}
          {tab === 'shipments' ? (
            <ShipmentLogPanel
              page={shipmentPage}
              query={shipmentLogs}
              onPageChange={setShipmentPage}
              onViewOrder={(id, category) => handleViewOrderDetail(id, category)}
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
              onRetry={() => {
                void aiInsights.refetch()
                void weeklySummary.refetch()
              }}
            />
          ) : null}
          {tab === 'chat' ? (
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
                  setTab('shipments')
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
          ) : null}
        </main>
      </div>

      <AdminFloatingNavbar
        tab={tab}
        onSelectTab={setTab}
        orderStatusBadges={orderStatusBadges}
        unreadNotifications={unread}
        notificationModalOpen={notificationModalOpen}
        onOpenNotifications={() => {
          void notifications.refetch()
          setNotificationModalOpen(true)
        }}
        onLogout={() => {
          void logout()
            .then(() => navigate({ to: '/login' }))
            .catch((error) => toast.error(getErrorMessage(error)))
        }}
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
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  data?: FinanceDailyHistory
  loading: boolean
  error: Error | null
  onRetry: () => void
}) {
  const currency = (value: string | number) =>
    Number(value).toLocaleString('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 })

  const startDay = data ? Number(data.start_date.slice(8)) : null
  const endDay = data ? Number(data.end_date.slice(8)) : null

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-ink-900/45 backdrop-blur-xs" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 max-h-[88vh] w-[calc(100%-1.25rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-line bg-surface shadow-2xl focus:outline-none">
          <div className="sticky top-0 z-10 border-b border-line bg-surface/95 px-4 py-3.5 backdrop-blur-md sm:px-5">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <Dialog.Title className="font-display text-base font-bold text-ink-900 sm:text-lg">
                  Penjualan Harian
                </Dialog.Title>
                <Dialog.Description className="mt-0.5 text-xs text-muted">
                  {data
                    ? `Minggu ${data.week} (${startDay}–${endDay} ${data.month_label}) · Hari ${data.day_in_week}/${data.total_days_in_week}`
                    : 'Rincian estimasi penjualan harian pada minggu berjalan.'}
                </Dialog.Description>
              </div>
              <Dialog.Close asChild>
                <button
                  type="button"
                  aria-label="Tutup rincian harian"
                  className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-muted transition-colors hover:bg-ink-50 hover:text-ink-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-700"
                >
                  <X className="size-5" aria-hidden="true" />
                </button>
              </Dialog.Close>
            </div>
          </div>

          <div className="space-y-3 px-4 py-4 sm:px-5">
            {loading ? (
              <LoadingState label="Memuat rincian harian..." />
            ) : error ? (
              <ErrorState message={getErrorMessage(error)} onRetry={onRetry} />
            ) : data ? (
              <>
                <div className="flex items-baseline justify-between gap-3 rounded-xl border border-line bg-ink-50/60 px-3.5 py-3">
                  <div>
                    <p className="text-[11px] font-medium text-muted">
                      Total Minggu {data.week} (Hari 1–{data.day_in_week})
                    </p>
                    <strong className="num mt-0.5 block font-display text-xl font-bold tabular-nums text-ink-900">
                      {currency(data.total_gross)}
                    </strong>
                  </div>
                  <span className="num shrink-0 text-xs font-semibold tabular-nums text-ink-700">
                    {data.total_units.toLocaleString('id-ID')} pcs
                  </span>
                </div>

                <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
                  {data.days.map((day) => (
                    <li
                      key={day.date}
                      className={`px-3.5 py-3 ${day.is_today ? 'bg-ink-50/80' : ''}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="text-xs font-bold text-ink-900">
                            Hari {day.day_in_week}
                          </span>
                          <span className="truncate text-xs text-muted">
                            {day.day_label}
                          </span>
                        </div>
                        {day.is_today ? (
                          <span className="shrink-0 rounded-full bg-ink-900 px-2 py-0.5 text-[10px] font-semibold text-white">
                            Hari ini
                          </span>
                        ) : null}
                      </div>
                      <div className="mt-1 flex items-baseline justify-between gap-3">
                        <strong className="num font-display text-base font-bold tabular-nums text-ink-900 sm:text-lg">
                          {currency(day.gross)}
                        </strong>
                        <span className="num shrink-0 text-xs tabular-nums text-muted">
                          {day.units.toLocaleString('id-ID')} pcs · {day.partner_count} mitra
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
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
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  data?: FinanceWeeklyHistory
  loading: boolean
  error: Error | null
  month: string | null
  onMonthChange: (month: string | null) => void
  onRetry: () => void
}) {
  const baseMonth = data?.month ?? month ?? wibMonthKey()
  const currency = (value: string | number) =>
    Number(value).toLocaleString('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 })

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-ink-900/45 backdrop-blur-xs" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 max-h-[88vh] w-[calc(100%-1.25rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-line bg-surface shadow-2xl focus:outline-none">
          <div className="sticky top-0 z-10 border-b border-line bg-surface/95 px-4 py-3.5 backdrop-blur-md sm:px-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <Dialog.Title className="font-display text-base font-bold text-ink-900 sm:text-lg">
                  Penjualan Mingguan
                </Dialog.Title>
                <Dialog.Description className="sr-only">
                  Ringkasan estimasi penjualan mingguan dari log stok keluar mitra.
                </Dialog.Description>
              </div>
              <Dialog.Close asChild>
                <button
                  type="button"
                  aria-label="Tutup riwayat mingguan"
                  className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-muted transition-colors hover:bg-ink-50 hover:text-ink-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-700"
                >
                  <X className="size-5" aria-hidden="true" />
                </button>
              </Dialog.Close>
            </div>
            <div className="mt-2.5 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => onMonthChange(shiftMonthKey(baseMonth, -1))}
                aria-label="Bulan sebelumnya"
                className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg border border-line px-2.5 text-xs font-semibold text-ink-800 transition-colors hover:bg-ink-50 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900 sm:min-h-9"
              >
                <ChevronLeft className="size-4" aria-hidden="true" />
                <span className="hidden sm:inline">Sebelumnya</span>
              </button>
              <span className="font-display text-sm font-bold text-ink-900">{data?.month_label ?? baseMonth}</span>
              <button
                type="button"
                onClick={() => onMonthChange(shiftMonthKey(baseMonth, 1))}
                aria-label="Bulan berikutnya"
                className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg border border-line px-2.5 text-xs font-semibold text-ink-800 transition-colors hover:bg-ink-50 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900 sm:min-h-9"
              >
                <span className="hidden sm:inline">Berikutnya</span>
                <ChevronRight className="size-4" aria-hidden="true" />
              </button>
            </div>
          </div>
          <div className="space-y-3 px-4 py-4 sm:px-5">
            {loading ? (
              <LoadingState label="Memuat riwayat..." />
            ) : error ? (
              <ErrorState message={getErrorMessage(error)} onRetry={onRetry} />
            ) : data ? (
              <>
                <div className="flex items-baseline justify-between gap-3 rounded-xl border border-line bg-ink-50/60 px-3.5 py-3">
                  <div>
                    <p className="text-[11px] font-medium text-muted">
                      {data.is_current_month ? 'Total bulan berjalan' : 'Total bulan'}
                    </p>
                    <strong className="num mt-0.5 block font-display text-xl font-bold tabular-nums text-ink-900">
                      {currency(data.total_gross)}
                    </strong>
                  </div>
                  <span className="num shrink-0 text-xs font-semibold tabular-nums text-ink-700">
                    {data.total_units.toLocaleString('id-ID')} pcs
                  </span>
                </div>
                <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
                  {data.weeks.map((week) => {
                    const weekProgress = week.is_current
                      ? getWeekProgressInfo(week.start_date, week.end_date, data.today_day)
                      : null
                    return (
                      <li
                        key={week.week}
                        className={`px-3.5 py-3 ${week.is_current ? 'bg-ink-50/80' : ''} ${week.is_future ? 'opacity-50' : ''}`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="text-xs font-bold text-ink-900">Minggu {week.week}</span>
                            <span className="num text-xs text-muted">
                              {Number(week.start_date.slice(8))}–{Number(week.end_date.slice(8))}
                            </span>
                          </div>
                          {weekProgress ? (
                            <span className="shrink-0 rounded-full bg-ink-900 px-2 py-0.5 text-[10px] font-semibold tabular-nums text-white">
                              Hari {weekProgress.dayInWeek}/{weekProgress.totalDays}
                            </span>
                          ) : null}
                        </div>
                        <div className="mt-1 flex items-baseline justify-between gap-3">
                          <strong className="num font-display text-base font-bold tabular-nums text-ink-900 sm:text-lg">
                            {currency(week.gross)}
                          </strong>
                          <span className="num shrink-0 text-xs tabular-nums text-muted">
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
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function AdminFloatingNavbar({
  tab,
  onSelectTab,
  orderStatusBadges = [],
  unreadNotifications = 0,
  notificationModalOpen = false,
  onOpenNotifications,
  onLogout,
}: {
  tab: AdminTab
  onSelectTab: (tab: AdminTab) => void
  orderStatusBadges?: ReadonlyArray<AdminOrderStatusBadge>
  unreadNotifications?: number
  notificationModalOpen?: boolean
  onOpenNotifications: () => void
  onLogout: () => void
}) {
  const [hoveredNavIndex, setHoveredNavIndex] = useState<number | null>(null)
  const activeNavIndex = adminNavTabs.findIndex((item) => item.id === tab)

  return (
    <div className="fixed inset-x-0 bottom-0 z-30 pointer-events-none bg-gradient-to-t from-[#f7f8fa] via-[#f7f8fa]/80 to-transparent px-2.5 pt-6 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:hidden">
      <div className="pointer-events-auto mx-auto w-full max-w-[560px] overflow-x-auto rounded-full border border-white/80 bg-surface/70 shadow-[0_20px_50px_rgba(15,23,42,0.16),0_4px_16px_rgba(15,23,42,0.08),inset_0_1.5px_1px_rgba(255,255,255,0.9),inset_0_-1px_1px_rgba(0,0,0,0.04)] ring-1 ring-black/[0.04] backdrop-blur-2xl backdrop-saturate-150 sm:max-w-2xl [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <nav
          onMouseLeave={() => setHoveredNavIndex(null)}
          style={
            {
              '--active-index': activeNavIndex !== -1 ? activeNavIndex : 0,
              '--hover-index': hoveredNavIndex ?? (activeNavIndex !== -1 ? activeNavIndex : 0),
            } as React.CSSProperties
          }
          className="relative grid min-w-[500px] w-full grid-cols-10 items-center p-1.5"
          aria-label="Menu navigasi admin"
        >
          {/* Liquid Glass Gliding Hover Pill */}
          <div
            aria-hidden="true"
            className={`liquid-pill-hover-x pointer-events-none absolute inset-y-1.5 left-1.5 z-0 w-[calc((100%-12px)/10)] rounded-full border border-white/90 bg-surface/80 shadow-[0_4px_16px_rgba(15,23,42,0.08),inset_0_1px_1px_rgba(255,255,255,0.95)] backdrop-blur-md ${
              hoveredNavIndex !== null && hoveredNavIndex !== activeNavIndex
                ? 'opacity-100 scale-100'
                : 'pointer-events-none opacity-0 scale-95'
            }`}
          />

          {/* Liquid Glass Sliding Active Capsule */}
          {activeNavIndex !== -1 ? (
            <div
              aria-hidden="true"
              className="liquid-pill-active-x pointer-events-none absolute inset-y-1.5 left-1.5 z-0 w-[calc((100%-12px)/10)] rounded-full bg-gradient-to-b from-ink-900 via-ink-900 to-ink-950 shadow-[0_8px_20px_rgba(15,23,42,0.32),inset_0_1px_1px_rgba(255,255,255,0.35)]"
            >
              {/* Glossy Liquid Specular Sheen */}
              <div className="pointer-events-none absolute inset-x-1.5 top-0.5 h-2 rounded-t-full bg-gradient-to-b from-white/25 to-transparent" />
            </div>
          ) : null}

          {adminNavTabs.map(({ id, label, shortLabel, Icon }, index) => {
            const isActive = tab === id
            const statusBadges = id === 'orders' ? orderStatusBadges : []
            const badgeSummary = statusBadges.length > 0 ? formatOrderBadgesSummary(statusBadges) : ''

            return (
              <button
                key={id}
                type="button"
                onMouseEnter={() => setHoveredNavIndex(index)}
                onClick={() => {
                  setHoveredNavIndex(null)
                  onSelectTab(id)
                }}
                aria-current={isActive ? 'page' : undefined}
                aria-label={badgeSummary ? `${label} (${badgeSummary})` : label}
                className={`group relative z-10 flex h-[52px] min-w-0 w-full flex-col items-center justify-center gap-0.5 rounded-full px-0.5 py-1 text-[9.5px] font-semibold transition-colors duration-200 ease-out active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900 sm:text-[10.5px] ${
                  isActive
                    ? 'text-white'
                    : 'text-slate-600 hover:text-ink-950'
                }`}
              >
                <Icon
                  className={`size-4 shrink-0 transition-transform duration-200 ease-out sm:size-4.5 ${
                    isActive ? 'scale-110 drop-shadow-xs' : 'group-hover:scale-110 group-active:scale-95'
                  }`}
                  aria-hidden="true"
                />
                <span className="max-w-full truncate leading-none tracking-tight">
                  {shortLabel}
                </span>
                {statusBadges.length > 0 ? (
                  <span
                    className="absolute right-0 top-0.5 flex items-center gap-0.5 sm:right-0.5"
                    aria-label={badgeSummary}
                  >
                    {statusBadges.slice(0, 2).map((badge) => (
                      <span
                        key={badge.id}
                        className={`grid h-4 min-w-4 place-items-center rounded-full px-1 text-[9px] leading-none tabular-nums font-bold shadow-xs transition-colors sm:text-[10px] ${
                          isActive ? badge.activeClass : badge.idleClass
                        }`}
                      >
                        {badge.count > 99 ? '99+' : badge.count}
                      </span>
                    ))}
                    {statusBadges.length > 2 ? (
                      <span
                        className={`size-2 rounded-full ring-1 ring-white ${statusBadges[2].dotClass}`}
                        aria-hidden="true"
                      />
                    ) : null}
                  </span>
                ) : null}
              </button>
            )
          })}

          <button
            type="button"
            onMouseEnter={() => setHoveredNavIndex(adminNavTabs.length)}
            onClick={() => {
              setHoveredNavIndex(null)
              onOpenNotifications()
            }}
            aria-haspopup="dialog"
            aria-expanded={notificationModalOpen}
            aria-label={`${unreadNotifications} notifikasi belum dibaca`}
            className="group relative z-10 flex h-[52px] min-w-0 w-full flex-col items-center justify-center gap-0.5 rounded-full px-0.5 py-1 text-[9.5px] font-semibold text-slate-600 transition-colors duration-200 ease-out hover:text-ink-950 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900 sm:text-[10.5px]"
          >
            <Bell
              className="size-4 shrink-0 transition-transform duration-200 ease-out group-hover:scale-110 group-active:scale-95 sm:size-4.5"
              aria-hidden="true"
            />
            <span className="max-w-full truncate leading-none tracking-tight">Notif</span>
            {unreadNotifications > 0 ? (
              <span className="absolute right-0.5 top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-crit px-1 text-[9px] font-bold leading-none text-white tabular-nums shadow-xs sm:text-[10px]">
                {unreadNotifications > 99 ? '99+' : unreadNotifications}
              </span>
            ) : null}
          </button>

          <button
            type="button"
            onMouseEnter={() => setHoveredNavIndex(null)}
            onClick={onLogout}
            aria-label="Keluar dari akun"
            className="group relative z-10 flex h-[52px] min-w-0 w-full flex-col items-center justify-center gap-0.5 rounded-full px-0.5 py-1 text-[9.5px] font-semibold text-slate-600 transition-colors duration-200 ease-out hover:bg-crit-bg/70 hover:text-crit-fg active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-crit sm:text-[10.5px]"
          >
            <LogOut
              className="size-4 shrink-0 transition-transform duration-200 ease-out group-hover:scale-110 group-active:scale-95 sm:size-4.5"
              aria-hidden="true"
            />
            <span className="max-w-full truncate leading-none tracking-tight">Keluar</span>
          </button>
        </nav>
      </div>
    </div>
  )
}

function AdminSidebar({
  tab,
  onSelectTab,
  orderStatusBadges = [],
  unreadNotifications = 0,
  notificationModalOpen = false,
  onOpenNotifications,
  onLogout,
}: {
  tab: AdminTab
  onSelectTab: (tab: AdminTab) => void
  orderStatusBadges?: ReadonlyArray<AdminOrderStatusBadge>
  unreadNotifications?: number
  notificationModalOpen?: boolean
  onOpenNotifications: () => void
  onLogout: () => void
}) {
  const [collapsed, setCollapsed] = useState(false)
  const [hoveredOpIndex, setHoveredOpIndex] = useState<number | null>(null)
  const [hoveredAnalysisIndex, setHoveredAnalysisIndex] = useState<number | null>(null)

  const operationalNavItems: Array<{
    id: 'stocks' | 'recalls' | 'orders' | 'shipments'
    label: string
    Icon: LucideIcon
    badges?: ReadonlyArray<AdminOrderStatusBadge>
  }> = [
    { id: 'stocks', label: 'Stok cabang', Icon: Boxes },
    { id: 'recalls', label: 'Penarikan', Icon: RotateCcw },
    {
      id: 'orders',
      label: 'Persetujuan',
      Icon: ClipboardCheck,
      badges: orderStatusBadges,
    },
    { id: 'shipments', label: 'Log pengiriman', Icon: Truck },
  ]

  const analysisNavItems = [
    { id: 'data-science' as const, label: 'Log & Data', Icon: Database },
    { id: 'ai-insights' as const, label: 'AI Insights', Icon: BrainCircuit },
    { id: 'chat' as const, label: 'Chat AI', Icon: MessageSquare },
  ]

  const activeOpIndex = operationalNavItems.findIndex((item) => item.id === tab)
  const activeAnalysisIndex = analysisNavItems.findIndex((item) => item.id === tab)

  return (
    <aside
      id="admin-sidebar"
      className={`admin-sidebar sticky top-0 z-20 hidden h-screen shrink-0 overflow-hidden border-r border-white/80 bg-surface/75 shadow-[inset_-1px_0_1px_rgba(255,255,255,0.8),4px_0_24px_rgba(15,23,42,0.03)] backdrop-blur-2xl backdrop-saturate-150 lg:flex ${
        collapsed ? 'lg:w-[72px]' : 'lg:w-64'
      }`}
      data-collapsed={collapsed}
      aria-label="Navigasi admin pusat"
    >
      <div
        className={`admin-sidebar-content flex h-full w-full shrink-0 flex-col overflow-y-auto py-5 ${
          collapsed ? 'px-2.5' : 'px-3'
        }`}
      >
        <div className={`flex items-center ${collapsed ? 'justify-center' : 'justify-between gap-2'}`}>
          {!collapsed ? (
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-gradient-to-b from-ink-900 to-ink-950 text-white shadow-[0_4px_12px_rgba(15,23,42,0.2),inset_0_1px_1px_rgba(255,255,255,0.3)]">
                <Boxes className="size-5" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-display text-base font-semibold leading-tight text-ink-900">Daisuki</p>
                <p className="truncate text-xs text-muted">Admin Pusat</p>
              </div>
            </div>
          ) : null}
          <button
            type="button"
            onClick={() => setCollapsed((current) => !current)}
            className="grid size-11 shrink-0 place-items-center rounded-xl border border-white/70 bg-surface/65 text-ink-700 shadow-[0_2px_10px_rgba(15,23,42,0.05),inset_0_1px_1px_rgba(255,255,255,0.9)] backdrop-blur-md transition-all duration-200 hover:border-white hover:bg-surface/90 hover:shadow-xs active:scale-95 cursor-pointer"
            aria-label={collapsed ? 'Buka sidebar' : 'Tutup sidebar'}
            aria-controls="admin-sidebar"
            aria-expanded={!collapsed}
            title={collapsed ? 'Buka sidebar' : 'Tutup sidebar'}
          >
            <PanelLeftClose className={`size-5 transition-transform duration-200 ${collapsed ? 'rotate-180' : ''}`} aria-hidden="true" />
          </button>
        </div>

        <nav className="mt-6 flex-1 space-y-5" aria-label="Menu admin">
          <div>
            {collapsed ? (
              <div className="mx-auto mb-2.5 h-px w-6 bg-line/80" aria-hidden="true" />
            ) : (
              <p className="px-3 pb-2 text-[11px] font-bold uppercase tracking-wider text-muted/70">Operasional</p>
            )}
            <div
              onMouseLeave={() => setHoveredOpIndex(null)}
              style={
                {
                  '--active-index': activeOpIndex !== -1 ? activeOpIndex : 0,
                  '--hover-index': hoveredOpIndex ?? (activeOpIndex !== -1 ? activeOpIndex : 0),
                } as React.CSSProperties
              }
              className="relative flex flex-col gap-1"
            >
              {/* Liquid Glass Gliding Hover Pill */}
              <div
                aria-hidden="true"
                className={`liquid-pill-hover-y-48 pointer-events-none absolute inset-x-0 top-0 h-11 rounded-xl border border-white/90 bg-gradient-to-b from-white/85 via-white/60 to-white/45 shadow-[0_6px_20px_rgba(15,23,42,0.08),inset_0_1px_1.5px_rgba(255,255,255,0.98)] backdrop-blur-xl backdrop-saturate-150 ${
                  hoveredOpIndex !== null && hoveredOpIndex !== activeOpIndex
                    ? 'opacity-100 scale-100'
                    : 'pointer-events-none opacity-0 scale-95'
                }`}
              />

              {/* Liquid Glass Sliding Active Capsule */}
              {activeOpIndex !== -1 ? (
                <div
                  aria-hidden="true"
                  className="liquid-pill-active-y-48 pointer-events-none absolute inset-x-0 top-0 h-11 rounded-xl bg-gradient-to-r from-ink-900 via-ink-900 to-ink-950 shadow-[0_8px_20px_rgba(15,23,42,0.25),inset_0_1px_1px_rgba(255,255,255,0.35)]"
                >
                  <div className="pointer-events-none absolute inset-x-2 top-0.5 h-2 rounded-t-xl bg-gradient-to-b from-white/25 to-transparent" />
                </div>
              ) : null}

              {operationalNavItems.map(({ id, label, Icon, badges }, index) => {
                const isActive = tab === id
                const activeBadges = badges ?? []
                const badgeSummary =
                  activeBadges.length > 0
                    ? formatOrderBadgesSummary(activeBadges)
                    : ''
                const buttonTitle = badgeSummary
                  ? `${label} — ${badgeSummary}`
                  : label

                return (
                  <button
                    key={id}
                    type="button"
                    onMouseEnter={() => setHoveredOpIndex(index)}
                    onClick={() => onSelectTab(id)}
                    aria-current={isActive ? 'page' : undefined}
                    aria-label={badgeSummary ? `${label} (${badgeSummary})` : label}
                    title={buttonTitle}
                    className={`group relative z-10 flex h-11 w-full items-center rounded-xl text-sm font-semibold transition-colors duration-200 ease-out active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900 cursor-pointer ${
                      collapsed ? 'justify-center px-0' : 'gap-2.5 px-3 text-left'
                    } ${isActive ? 'text-white' : 'text-slate-600 hover:text-ink-950'}`}
                  >
                    <Icon
                      className={`size-4.5 shrink-0 transition-transform duration-200 ease-out ${
                        isActive ? 'scale-110 drop-shadow-xs' : 'group-hover:scale-110 group-active:scale-95'
                      }`}
                      aria-hidden="true"
                    />
                    {!collapsed ? <span className="min-w-0 flex-1 truncate">{label}</span> : null}
                    {!collapsed && activeBadges.length > 0 ? (
                      <span className="flex shrink-0 items-center gap-1">
                        {activeBadges.map((badge) => (
                          <span
                            key={badge.id}
                            title={`${badge.count} ${badge.label.toLowerCase()}`}
                            className={`grid h-5 min-w-5 place-items-center rounded-full px-1 text-[11px] font-bold leading-none tabular-nums shadow-2xs transition-colors ${
                              isActive ? badge.activeClass : badge.idleClass
                            }`}
                          >
                            {badge.count > 99 ? '99+' : badge.count}
                          </span>
                        ))}
                      </span>
                    ) : collapsed && activeBadges.length > 0 ? (
                      <span
                        className="absolute right-1.5 top-1.5 flex items-center gap-0.5"
                        aria-hidden="true"
                      >
                        {activeBadges.map((badge) => (
                          <span
                            key={badge.id}
                            className={`size-2 rounded-full ring-1 ring-surface ${badge.dotClass}`}
                          />
                        ))}
                      </span>
                    ) : null}
                  </button>
                )
              })}
            </div>
          </div>

          <div>
            {collapsed ? (
              <div className="mx-auto mb-2.5 h-px w-6 bg-line/80" aria-hidden="true" />
            ) : (
              <p className="px-3 pb-2 text-[11px] font-bold uppercase tracking-wider text-muted/70">Analisis</p>
            )}
            <div
              onMouseLeave={() => setHoveredAnalysisIndex(null)}
              style={
                {
                  '--active-index': activeAnalysisIndex !== -1 ? activeAnalysisIndex : 0,
                  '--hover-index': hoveredAnalysisIndex ?? (activeAnalysisIndex !== -1 ? activeAnalysisIndex : 0),
                } as React.CSSProperties
              }
              className="relative flex flex-col gap-1"
            >
              {/* Liquid Glass Gliding Hover Pill */}
              <div
                aria-hidden="true"
                className={`liquid-pill-hover-y-48 pointer-events-none absolute inset-x-0 top-0 h-11 rounded-xl border border-white/90 bg-gradient-to-b from-white/85 via-white/60 to-white/45 shadow-[0_6px_20px_rgba(15,23,42,0.08),inset_0_1px_1.5px_rgba(255,255,255,0.98)] backdrop-blur-xl backdrop-saturate-150 ${
                  hoveredAnalysisIndex !== null && hoveredAnalysisIndex !== activeAnalysisIndex
                    ? 'opacity-100 scale-100'
                    : 'pointer-events-none opacity-0 scale-95'
                }`}
              />

              {/* Liquid Glass Sliding Active Capsule */}
              {activeAnalysisIndex !== -1 ? (
                <div
                  aria-hidden="true"
                  className="liquid-pill-active-y-48 pointer-events-none absolute inset-x-0 top-0 h-11 rounded-xl bg-gradient-to-r from-ink-900 via-ink-900 to-ink-950 shadow-[0_8px_20px_rgba(15,23,42,0.25),inset_0_1px_1px_rgba(255,255,255,0.35)]"
                >
                  <div className="pointer-events-none absolute inset-x-2 top-0.5 h-2 rounded-t-xl bg-gradient-to-b from-white/25 to-transparent" />
                </div>
              ) : null}

              {analysisNavItems.map(({ id, label, Icon }, index) => {
                const isActive = tab === id
                return (
                  <button
                    key={id}
                    type="button"
                    onMouseEnter={() => setHoveredAnalysisIndex(index)}
                    onClick={() => onSelectTab(id)}
                    aria-current={isActive ? 'page' : undefined}
                    aria-label={label}
                    title={label}
                    className={`group relative z-10 flex h-11 w-full items-center rounded-xl text-sm font-semibold transition-colors duration-200 ease-out active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900 cursor-pointer ${
                      collapsed ? 'justify-center px-0' : 'gap-3 px-3 text-left'
                    } ${isActive ? 'text-white' : 'text-slate-600 hover:text-ink-950'}`}
                  >
                    <Icon
                      className={`size-4.5 shrink-0 transition-transform duration-200 ease-out ${
                        isActive ? 'scale-110 drop-shadow-xs' : 'group-hover:scale-110 group-active:scale-95'
                      }`}
                      aria-hidden="true"
                    />
                    {!collapsed ? <span className="min-w-0 flex-1 truncate">{label}</span> : null}
                  </button>
                )
              })}
            </div>
          </div>
        </nav>

        <div className="space-y-1 border-t border-line/60 pt-3">
          <button
            type="button"
            onClick={onOpenNotifications}
            aria-haspopup="dialog"
            aria-expanded={notificationModalOpen}
            aria-label={`${unreadNotifications} notifikasi belum dibaca`}
            title={unreadNotifications > 0 ? `Notifikasi (${unreadNotifications})` : 'Notifikasi'}
            className={`relative flex min-h-11 w-full items-center rounded-xl text-sm font-semibold text-slate-600 transition-colors hover:bg-ink-100/70 hover:text-ink-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900 cursor-pointer ${
              collapsed ? 'justify-center px-0' : 'gap-3 px-3 text-left'
            }`}
          >
            <Bell className="size-4.5 shrink-0" aria-hidden="true" />
            {!collapsed ? <span className="min-w-0 flex-1 truncate">Notifikasi</span> : null}
            {unreadNotifications > 0 ? (
              <span
                className={
                  collapsed
                    ? 'absolute right-2 top-2 size-2 rounded-full bg-crit ring-1 ring-surface'
                    : 'grid h-5 min-w-5 place-items-center rounded-full bg-crit px-1.5 text-[11px] font-bold text-white tabular-nums'
                }
              >
                {collapsed ? null : unreadNotifications > 99 ? '99+' : unreadNotifications}
              </span>
            ) : null}
          </button>

          <button
            type="button"
            onClick={() => onSelectTab('partners')}
            aria-current={tab === 'partners' ? 'page' : undefined}
            aria-label="Manajemen mitra"
            title="Mitra"
            className={`flex min-h-11 w-full items-center rounded-xl text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900 cursor-pointer ${
              collapsed ? 'justify-center px-0' : 'gap-3 px-3 text-left'
            } ${
              tab === 'partners'
                ? 'bg-ink-900 text-white shadow-xs'
                : 'text-slate-600 hover:bg-ink-100/70 hover:text-ink-950'
            }`}
          >
            <Building2 className="size-4.5 shrink-0" aria-hidden="true" />
            {!collapsed ? <span className="min-w-0 flex-1 truncate">Mitra</span> : null}
          </button>
        </div>

        <div className="mt-2 border-t border-line/60 pt-2">
          <button
            type="button"
            onClick={onLogout}
            className={`flex min-h-11 w-full items-center rounded-xl border border-transparent text-sm font-medium text-slate-600 transition-all duration-200 hover:border-white/90 hover:bg-gradient-to-b hover:from-white/85 hover:to-white/50 hover:text-crit-fg hover:shadow-[0_6px_18px_rgba(15,23,42,0.07),inset_0_1px_1px_rgba(255,255,255,0.95)] hover:backdrop-blur-lg active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-crit cursor-pointer ${
              collapsed ? 'justify-center px-0' : 'gap-2 px-3'
            }`}
            aria-label="Keluar"
            title="Keluar"
          >
            <LogOut className="size-4.5 shrink-0" aria-hidden="true" />
            {!collapsed ? <span>Keluar</span> : null}
          </button>
        </div>
      </div>
    </aside>
  )
}

function Metric({
  label,
  value,
  detail,
  Icon,
  critical = false,
}: {
  label: string
  value?: number
  detail?: string
  Icon: typeof Boxes
  critical?: boolean
}) {
  return (
    <article className="admin-metric min-w-0 px-5 py-5">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-semibold text-muted">{label}</p>
        <Icon className={`size-5 ${critical && value ? 'text-crit-fg' : 'text-ink-500'}`} aria-hidden="true" />
      </div>
      <p className={`mt-5 font-display text-4xl font-semibold tabular-nums leading-none ${critical && value ? 'text-crit-fg' : 'text-ink-900'}`}>
        {value ?? '–'}
      </p>
      {detail ? <p className="mt-2 text-xs text-muted">{detail}</p> : null}
    </article>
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
    <section aria-labelledby="partner-management-title" className="dashboard-panel-enter space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="dashboard-eyebrow">Jaringan mitra</p>
          <h1 id="partner-management-title" className="mt-1 font-display text-2xl font-semibold text-ink-900 sm:text-3xl">Manajemen mitra</h1>
          <p className="mt-1 text-sm text-muted">Kelola cabang dan akun masuk portal mitra.</p>
        </div>
        <button type="button" onClick={openCreate} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-ink-900 px-4 text-sm font-semibold text-white hover:bg-ink-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-700">
          <Plus className="size-4" aria-hidden="true" /> Tambah mitra
        </button>
      </div>

      {/* Filter & Pencarian */}
      <div className="dashboard-surface flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden="true" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari nama mitra, PIC, telepon, wilayah..."
            className="min-h-11 w-full rounded-md border border-line bg-surface pl-9 pr-10 text-sm text-ink-900 placeholder:text-muted"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-1 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-md text-muted hover:bg-ink-50 hover:text-ink-900"
              aria-label="Hapus pencarian"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="min-h-11 w-full rounded-md border border-line bg-surface px-3 text-sm text-ink-900 sm:w-auto"
            aria-label="Filter jenis mitra"
          >
            <option value="all">Semua Jenis ({allPartners.length})</option>
            <option value="hotel">Hotel</option>
            <option value="restoran">Restoran</option>
            <option value="kafe">Kafe</option>
            <option value="minimarket">Minimarket</option>
            <option value="lainnya">Lainnya</option>
          </select>
        </div>
      </div>

      {partnersQuery.isLoading ? <LoadingState label="Memuat daftar mitra..." /> : null}
      {partnersQuery.isError ? <ErrorState message={getErrorMessage(partnersQuery.error)} onRetry={() => void partnersQuery.refetch()} /> : null}
      {allPartners.length === 0 && !partnersQuery.isLoading ? (
        <EmptyState title="Belum ada mitra" description="Tambahkan mitra pertama untuk membuat akun portal cabang." />
      ) : null}

      {filteredPartners.length === 0 && allPartners.length > 0 ? (
        <div className="rounded-lg border border-line bg-surface shadow-xs p-8 text-center">
          <p className="text-sm font-medium text-ink-900">Tidak ada mitra yang cocok dengan filter</p>
          <p className="mt-1 text-xs text-muted">Coba ubah kata kunci pencarian atau jenis usaha.</p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('')
              setTypeFilter('all')
            }}
            className="mt-3 inline-flex min-h-11 items-center justify-center rounded-md border border-line bg-surface px-3.5 text-sm font-semibold text-ink-900 hover:bg-ink-50"
          >
            Reset filter
          </button>
        </div>
      ) : null}

      {/* Toolbar Pilihan Massal & Hapus Banyak Mitra */}
      {filteredPartners.length > 0 ? (
        <div className="dashboard-surface flex flex-wrap items-center justify-between gap-3 p-3 sm:px-4">
          <div className="flex items-center gap-3">
            <label className="inline-flex cursor-pointer items-center gap-2.5 text-sm font-semibold text-ink-900 select-none">
              <input
                type="checkbox"
                ref={(el) => {
                  if (el) el.indeterminate = isSomeFilteredSelected
                }}
                checked={isAllFilteredSelected}
                onChange={toggleSelectAllFiltered}
                className="size-4.5 cursor-pointer rounded border-line text-ink-900 accent-ink-900 focus:ring-ink-700"
              />
              <span>
                {isAllFilteredSelected
                  ? `Semua ${filteredPartners.length} mitra terpilih`
                  : selectedPartnerIds.size > 0
                    ? `${selectedPartnerIds.size} dari ${filteredPartners.length} mitra terpilih`
                    : `Pilih Semua (${filteredPartners.length})`}
              </span>
            </label>
            {selectedPartnerIds.size > 0 ? (
              <button
                type="button"
                onClick={() => setSelectedPartnerIds(new Set())}
                className="text-xs font-semibold text-muted hover:text-ink-900 hover:underline"
              >
                Batalkan pilihan
              </button>
            ) : null}
          </div>

          {selectedPartnerIds.size > 0 ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setBulkDeleteDialogOpen(true)}
                className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-md bg-crit px-3.5 text-xs font-bold text-white shadow-xs transition-colors hover:bg-crit-fg focus-visible:outline-2 focus-visible:outline-crit"
              >
                <Trash2 className="size-4" aria-hidden="true" />
                <span>Nonaktifkan {selectedPartnerIds.size} Mitra Terpilih</span>
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* List Mitra dengan Border terpisah & Nomor Urut */}
      <div className="space-y-2.5">
        {filteredPartners.slice(0, visiblePartners).map((partner, index) => {
          const isSelected = selectedPartnerIds.has(partner.id)
          const regionSummary = [
            partner.district_name,
            partner.regency_name,
            partner.province_name,
          ]
            .filter(Boolean)
            .join(', ')

          return (
            <article
              key={partner.id}
              className={`dashboard-surface flex flex-col justify-between gap-2.5 p-3.5 transition-all sm:flex-row sm:items-center sm:gap-4 sm:p-4.5 ${isSelected
                  ? 'border-ink-700 bg-ink-50/50 shadow-xs ring-1 ring-ink-700'
                  : 'hover:border-line'
                }`}
            >
              {/* Sisi Kiri: Checkbox, Nomor Urut, Ikon & Rincian Ringkas */}
              <div className="flex min-w-0 flex-1 items-start gap-2.5 sm:gap-3">
                {/* Checkbox Pilihan */}
                <div className="flex items-center pt-0.5">
                  <input
                    type="checkbox"
                    id={`select-partner-${partner.id}`}
                    checked={isSelected}
                    onChange={() => toggleSelectPartner(partner.id)}
                    aria-label={`Pilih mitra ${partner.name}`}
                    className="size-4 cursor-pointer rounded border-line text-ink-900 accent-ink-900 focus:ring-ink-700 sm:size-4.5"
                  />
                </div>

                {/* Badge Nomor Urut */}
                <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-ink-100 font-display text-xs font-bold tabular-nums text-ink-700 sm:size-8">
                  {index + 1}
                </span>

                {/* Informasi Mitra */}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedDetailPartner(partner)}
                      className="max-w-full truncate text-left font-display text-sm font-semibold text-ink-900 hover:underline sm:text-base"
                    >
                      {partner.name}
                    </button>
                    <span className="max-w-full break-words rounded-sm bg-ink-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-ink-700">
                      {partner.type === 'lainnya' ? partner.type_other || 'Lainnya' : partner.type}
                    </span>
                    {partner.username ? (
                      <span className="hidden text-xs text-muted md:inline">
                        @{partner.username}
                      </span>
                    ) : null}
                  </div>

                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted sm:gap-x-4">
                    <span>
                      PIC:{' '}
                      <strong className="font-medium text-ink-900">
                        {partner.pic_name || '—'}
                      </strong>
                    </span>
                    {partner.pic_phone ? (
                      <span>
                        Telp:{' '}
                        <strong className="font-medium tabular-nums text-ink-900">
                          {partner.pic_phone}
                        </strong>
                      </span>
                    ) : null}
                    {regionSummary ? (
                      <span className="truncate max-w-[200px] sm:max-w-xs">
                        Wilayah:{' '}
                        <span className="font-medium text-ink-900">
                          {regionSummary}
                        </span>
                      </span>
                    ) : null}
                  </div>
                </div>
              </div>

              {/* Sisi Kanan: Aksi (Detail popup, Ubah, Hapus) */}
              <div className="flex shrink-0 items-center justify-end gap-1.5 border-t border-line/60 pt-2.5 sm:border-t-0 sm:pt-0">
                <button
                  type="button"
                  onClick={() => setSelectedDetailPartner(partner)}
                  className="inline-flex min-h-9 sm:min-h-10 items-center justify-center rounded-md border border-line bg-surface px-3 text-xs sm:text-sm font-semibold text-ink-900 hover:bg-ink-50 shadow-2xs"
                >
                  Detail
                </button>
                <button
                  type="button"
                  onClick={() => openEdit(partner)}
                  className="inline-flex min-h-9 sm:min-h-10 items-center justify-center gap-1 rounded-md border border-line/60 bg-paper px-2.5 sm:px-3 text-xs sm:text-sm font-semibold text-ink-700 hover:bg-ink-100 hover:text-ink-900"
                  aria-label={`Ubah profil ${partner.name}`}
                >
                  <Pencil className="size-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Ubah</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPartnerToDelete(partner)}
                  className="inline-flex min-h-9 sm:min-h-10 items-center justify-center gap-1 rounded-md border border-crit/20 bg-crit-bg/40 px-2.5 sm:px-3 text-xs sm:text-sm font-semibold text-crit-fg hover:bg-crit-bg"
                  aria-label={`Nonaktifkan ${partner.name}`}
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Nonaktifkan</span>
                </button>
              </div>
            </article>
          )
        })}
        {filteredPartners.length > visiblePartners ? (
          <button
            type="button"
            onClick={() => setVisiblePartners((current) => current + 30)}
            className="min-h-11 w-full rounded-md border border-line bg-surface px-4 text-sm font-semibold text-ink-700 hover:bg-ink-50"
          >
            Tampilkan Mitra lainnya
          </button>
        ) : null}
      </div>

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
      <Dialog.Root open={formOpen} onOpenChange={(open) => { setFormOpen(open); if (!open && !savePartner.isPending) { setForm(emptyPartnerForm); setEditingPartner(null) } }}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-ink-900/50" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 max-h-[92vh] w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-lg border border-line bg-surface shadow-xs p-5 shadow-xl focus-visible:outline-none sm:p-6">
            <div className="flex items-start justify-between gap-3 border-b border-line pb-4">
              <div>
                <Dialog.Title className="font-display text-xl font-bold text-ink-900">{editingPartner ? `Ubah profil ${editingPartner.name}` : 'Tambah mitra baru'}</Dialog.Title>
                <Dialog.Description className="mt-1 text-sm text-muted">{editingPartner ? 'Perbarui data cabang dan wilayah mitra.' : 'Isi data cabang dan buat akun untuk PIC mitra.'}</Dialog.Description>
              </div>
              <Dialog.Close asChild>
                <button
                  type="button"
                  aria-label="Tutup form"
                  className="grid size-8 shrink-0 place-items-center rounded-md border border-line bg-surface text-muted transition hover:bg-ink-100 hover:text-ink-900 focus-visible:outline-2 focus-visible:outline-ink-700"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              </Dialog.Close>
            </div>
            <form className="mt-5 grid gap-4 sm:grid-cols-2" onSubmit={(event) => { event.preventDefault(); savePartner.mutate() }}>
              <div className="sm:col-span-2"><label className={labelClass} htmlFor="partner-name">Nama mitra</label><input id="partner-name" className={fieldClass} required minLength={2} maxLength={120} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></div>
              <div><label className={labelClass} htmlFor="partner-type">Jenis perusahaan</label><select id="partner-type" className={fieldClass} value={form.type} onChange={(event) => setForm({ ...form, type: event.target.value as PartnerType, type_other: event.target.value === 'lainnya' ? form.type_other : '' })}><option value="hotel">Hotel</option><option value="restoran">Rumah makan / restoran</option><option value="kafe">Kafe</option><option value="minimarket">Minimarket</option><option value="lainnya">Lainnya</option></select></div>
              {form.type === 'lainnya' ? <div className="sm:col-span-2"><label className={labelClass} htmlFor="partner-type-other">Jenis perusahaan lainnya</label><input id="partner-type-other" className={fieldClass} required maxLength={80} value={form.type_other} onChange={(event) => setForm({ ...form, type_other: event.target.value })} placeholder="Tulis jenis perusahaan" /></div> : null}
              <div><label className={labelClass} htmlFor="partner-phone">Nomor telepon</label><input id="partner-phone" className={fieldClass} type="tel" required minLength={8} maxLength={24} value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} /></div>
              <div className="sm:col-span-2"><label className={labelClass} htmlFor="partner-address">Alamat</label><textarea id="partner-address" className={`${fieldClass} min-h-24 py-3`} required minLength={5} maxLength={500} value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} /></div>
              <div className="sm:col-span-2"><label className={labelClass} htmlFor="partner-pic">Nama PIC mitra</label><input id="partner-pic" className={fieldClass} required minLength={2} maxLength={120} value={form.pic_name} onChange={(event) => setForm({ ...form, pic_name: event.target.value })} /></div>
              <div className="sm:col-span-2"><RegionPicker idPrefix="admin-partner-region" value={{ province_code: form.province_code, regency_code: form.regency_code, district_code: form.district_code, village_code: form.village_code }} onChange={(region) => setForm({ ...form, ...region })} required={!editingPartner} /></div>
              {!editingPartner ? <><div><label className={labelClass} htmlFor="partner-username">Username</label><input id="partner-username" className={fieldClass} required minLength={3} maxLength={40} pattern="[a-z0-9._-]+" autoComplete="off" value={form.username} onChange={(event) => setForm({ ...form, username: event.target.value.toLowerCase().trim() })} /><p className="mt-1 text-xs text-muted">Huruf kecil, angka, titik, _ atau -</p></div>
                <div><label className={labelClass} htmlFor="partner-password">Kata sandi</label><input id="partner-password" className={fieldClass} type="password" required minLength={8} maxLength={128} autoComplete="new-password" value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} /><p className="mt-1 text-xs text-muted">Minimal 8 karakter.</p></div></> : null}
              <div className="flex flex-col-reverse gap-2 border-t border-line pt-4 sm:col-span-2 sm:flex-row sm:justify-end"><Dialog.Close asChild><button type="button" className="min-h-11 rounded-md border border-line px-4 text-sm font-semibold text-ink-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-700">Batal</button></Dialog.Close><button type="submit" disabled={savePartner.isPending} className="min-h-11 rounded-md bg-ink-900 px-4 text-sm font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-700 disabled:opacity-60">{savePartner.isPending ? 'Menyimpan...' : 'Simpan mitra'}</button></div>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <Dialog.Root open={partnerToDelete !== null} onOpenChange={(open) => { if (!open && !deletePartner.isPending) setPartnerToDelete(null) }}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-ink-900/60 backdrop-blur-xs animate-in fade-in duration-200" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border border-line bg-surface shadow-xs p-5 shadow-2xl focus-visible:outline-none animate-in fade-in zoom-in-95 duration-200 sm:p-6">
            <Dialog.Title className="font-display text-xl font-bold text-ink-900">Nonaktifkan {partnerToDelete?.name}?</Dialog.Title>
            <Dialog.Description className="mt-2 text-sm leading-6 text-muted">Akun mitra akan kehilangan akses. Riwayat laporan, pesanan, dan stok tetap tersimpan untuk audit.</Dialog.Description>
            <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><button type="button" onClick={() => setPartnerToDelete(null)} disabled={deletePartner.isPending} className="min-h-11 rounded-md border border-line px-4 text-sm font-semibold text-ink-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-700">Batal</button><button type="button" onClick={() => { if (partnerToDelete) deletePartner.mutate(partnerToDelete.id) }} disabled={deletePartner.isPending} className="min-h-11 rounded-md bg-crit px-4 text-sm font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-crit disabled:opacity-60">{deletePartner.isPending ? 'Menonaktifkan...' : 'Nonaktifkan mitra'}</button></div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Dialog Konfirmasi Hapus Massal */}
      <Dialog.Root
        open={bulkDeleteDialogOpen}
        onOpenChange={(open) => {
          if (!open && !deleteBulkPartners.isPending) setBulkDeleteDialogOpen(false)
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-ink-900/60 backdrop-blur-xs animate-in fade-in duration-200" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-xl border border-line bg-surface shadow-xs p-5 shadow-2xl focus-visible:outline-none animate-in fade-in zoom-in-95 duration-200 sm:p-6">
            <div className="flex items-center gap-3">
              <div className="grid size-11 shrink-0 place-items-center rounded-full bg-crit-bg text-crit">
                <Trash2 className="size-5" aria-hidden="true" />
              </div>
              <div>
                <Dialog.Title className="font-display text-xl font-bold text-ink-900">
                  Nonaktifkan {selectedPartnerIds.size} Mitra Terpilih?
                </Dialog.Title>
                <p className="text-xs text-muted">Tindakan ini tidak dapat dibatalkan</p>
              </div>
            </div>

            <Dialog.Description className="mt-3 text-sm leading-6 text-muted">
              Semua akun login portal mitra, stok cabang, riwayat mutasi log, pesanan restock, dan notifikasi terkait untuk{' '}
              <strong className="font-bold text-ink-900">{selectedPartnerIds.size} mitra</strong>{' '}
              ini akan kehilangan akses. Riwayat transaksi tetap tersimpan.
            </Dialog.Description>

            {/* Ringkasan daftar mitra yang akan dihapus */}
            <div className="mt-4 max-h-40 overflow-y-auto rounded-lg border border-line bg-ink-50/50 p-3 text-xs">
              <p className="mb-2 font-semibold text-ink-900">Mitra yang akan dinonaktifkan:</p>
              <ul className="space-y-1.5">
                {selectedPartnersList.slice(0, 10).map((p) => (
                  <li key={p.id} className="flex items-center gap-2 text-ink-800">
                    <span className="size-1.5 shrink-0 rounded-full bg-crit" />
                    <span className="font-medium truncate">{p.name}</span>
                    <span className="rounded bg-ink-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-ink-700">
                      {p.type}
                    </span>
                  </li>
                ))}
                {selectedPartnersList.length > 10 ? (
                  <li className="pt-1 text-[11px] font-semibold text-muted pl-3.5">
                    ... dan {selectedPartnersList.length - 10} mitra lainnya
                  </li>
                ) : null}
              </ul>
            </div>

            <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setBulkDeleteDialogOpen(false)}
                disabled={deleteBulkPartners.isPending}
                className="min-h-11 rounded-md border border-line px-4 text-sm font-semibold text-ink-900 hover:bg-ink-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-700"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => deleteBulkPartners.mutate(Array.from(selectedPartnerIds))}
                disabled={deleteBulkPartners.isPending}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-crit px-4 text-sm font-semibold text-white hover:bg-crit-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-crit disabled:opacity-60"
              >
                {deleteBulkPartners.isPending ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    <span>Menonaktifkan {selectedPartnerIds.size} mitra...</span>
                  </>
                ) : (
                  <span>Nonaktifkan {selectedPartnerIds.size} Mitra</span>
                )}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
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
}) {
  const finance = financeQuery.data
  const queryClient = useQueryClient()
  const [selectedPartnerId, setSelectedPartnerId] = useState<string | null>(null)
  const [selectedRecall, setSelectedRecall] = useState<StockRecall | null>(null)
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
    return Array.from(map.values())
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
    const fallbackPartnerId =
      targetPartnerId ?? recallablePartners.at(0)?.partner_id ?? ''
    const initialIds = fallbackPartnerId ? [fallbackPartnerId] : []
    const group =
      allPartnerStockGroups.find((g) => g.partner_id === fallbackPartnerId) ?? null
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
  }

  const syncProductSelectionForPartners = (nextPartnerIds: string[]) => {
    const idSet = new Set<string>()
    for (const pid of nextPartnerIds) {
      const group = recallablePartners.find((g) => g.partner_id === pid)
      const pendingIds = pendingProductIdsByPartner.get(pid)
      for (const item of group?.items ?? []) {
        if (item.current_qty > 0 && !pendingIds?.has(item.product_id)) {
          idSet.add(item.product_id)
        }
      }
    }
    setSelectedRecallProductIds(Array.from(idSet))
  }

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
    <div className="dashboard-panel-enter space-y-6">
      {mode === 'stocks' ? (
      <section
        className="dashboard-surface p-4 sm:p-5"
        aria-labelledby="central-stock-admin-title"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-lg border border-line/80 bg-surface p-0.5 shadow-2xs">
                <img
                  src="/icons/Maskot%20Camilan%20Daisuki%20Ceria.png"
                  alt="Daisuki"
                  width={32}
                  height={32}
                  className="size-full object-contain"
                />
              </span>
              <h2
                id="central-stock-admin-title"
                className="text-lg font-semibold text-ink-900"
              >
                Stok gudang pusat
              </h2>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {changedProducts.length > 0 ? (
              <>
                <button
                  type="button"
                  onClick={resetAllDrafts}
                  disabled={isBatchSaving}
                  className="inline-flex min-h-11 items-center justify-center rounded-md border border-line bg-surface px-3 text-sm font-semibold text-muted hover:bg-paper hover:text-ink-900 disabled:opacity-40"
                >
                  Batal
                </button>
                <span className="inline-flex items-center gap-1.5 rounded-md bg-warn-bg px-2.5 py-1 text-xs font-semibold text-warn-fg">
                  {changedProducts.length} kategori diubah
                </span>
              </>
            ) : null}

            {changedProducts.length > 0 ? (
              <button
                type="button"
                id="btn-selesai-stok-pusat"
                onClick={() => void saveCentralStock()}
                disabled={
                  changedProducts.length === 0 ||
                  isBatchSaving ||
                  hasInvalidDraft
                }
                aria-label="Selesai dan simpan semua perubahan stok pusat"
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-ink-900 px-4 text-sm font-semibold text-white hover:bg-ink-700 disabled:opacity-40"
              >
                {isBatchSaving ? (
                  <>
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    <span>Menyimpan Semua...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2
                      className={`size-4 ${changedProducts.length > 0
                          ? 'text-emerald-400'
                          : 'text-white/60'
                        }`}
                      aria-hidden="true"
                    />
                    <span>Simpan perubahan ({changedProducts.length})</span>
                  </>
                )}
              </button>
            ) : null}
          </div>
        </div>

        {centralProductsQuery.isLoading ? (
          <div className="mt-4">
            <LoadingState label="Memuat stok gudang pusat..." />
          </div>
        ) : null}
        {centralProductsQuery.isError ? (
          <div className="mt-4">
            <ErrorState
              message={getErrorMessage(centralProductsQuery.error)}
              onRetry={() => void centralProductsQuery.refetch()}
            />
          </div>
        ) : null}
        {centralProductsQuery.data?.length === 0 ? (
          <div className="mt-4">
            <EmptyState
              title="Belum ada produk aktif"
              description="Aktifkan produk agar stok gudang pusat dapat dikelola."
            />
          </div>
        ) : null}
        <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {centralProductsQuery.data?.map((prod) => {
            const draft =
              centralStockDrafts[prod.id] ?? String(prod.central_stock)
            const parsedDraft = Number(draft)
            const isValid = Number.isInteger(parsedDraft) && parsedDraft >= 0
            const hasChanged = isValid && parsedDraft !== prod.central_stock
            const delta = isValid ? parsedDraft - prod.central_stock : 0

            return (
              <div
                key={prod.id}
                className={`flex flex-col justify-between rounded-md border p-4 ${hasChanged
                    ? 'border-warn bg-warn-bg/30'
                    : 'border-line bg-surface'
                  }`}
              >
                {/* Header Card: Nama Produk & Status */}
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-semibold leading-snug text-ink-900" title={prod.name}>
                      {prod.name}
                    </h3>
                    <span
                      className={`shrink-0 rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${prod.central_stock > 0
                          ? 'bg-ok-bg text-ok'
                          : 'bg-crit-bg text-crit-fg'
                        }`}
                    >
                      {prod.central_stock > 0 ? 'Siap Kirim' : 'Habis'}
                    </span>
                  </div>

                  {/* Real-time Stock Display */}
                  <div className="mt-3.5">
                    <div className="flex items-baseline justify-between">
                      <span className="text-[11px] font-medium text-muted">
                        Stok Sekarang:
                      </span>
                      {hasChanged ? (
                        <button
                          type="button"
                          onClick={() => resetSingleDraft(prod.id, prod.central_stock)}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-warn hover:underline"
                          title="Kembalikan ke stok awal"
                        >
                          <RotateCcw className="size-3" />
                          <span>Reset</span>
                        </button>
                      ) : null}
                    </div>

                    <div className="mt-1 flex items-baseline gap-2">
                      <span className="font-display text-3xl font-semibold tabular-nums text-ink-900">
                        {isValid ? parsedDraft.toLocaleString('id-ID') : '—'}
                      </span>
                      <span className="text-xs font-semibold text-muted">
                        {prod.unit}
                      </span>

                      {hasChanged ? (
                        <span
                          className={`ml-auto inline-flex items-center text-xs font-bold px-1.5 py-0.5 rounded ${delta > 0
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-rose-100 text-rose-800'
                            }`}
                        >
                          {delta > 0 ? `+${delta}` : delta} {prod.unit}
                        </span>
                      ) : null}
                    </div>

                    {hasChanged ? (
                      <p className="mt-1.5 text-[11px] text-muted border-t border-line/60 pt-1.5">
                        Awal: <span className="font-semibold text-ink-800">{prod.central_stock.toLocaleString('id-ID')}</span> {prod.unit}
                      </p>
                    ) : null}
                  </div>
                </div>

                {/* Input & Adjuster Section */}
                <div className="mt-4 border-t border-line pt-3">
                  <label
                    htmlFor={`central-stock-${prod.id}`}
                    className="block text-sm font-semibold text-ink-700"
                  >
                    Atur Jumlah Stok:
                  </label>

                  {/* Stepper Input Row */}
                  <div className="mt-1.5 flex items-stretch gap-1">
                    <button
                      type="button"
                      disabled={isBatchSaving || parsedDraft <= 0}
                      onClick={() => adjustStock(prod.id, -1, prod.central_stock)}
                      aria-label={`Kurangi 1 ${prod.name}`}
                      className="inline-flex size-11 shrink-0 items-center justify-center rounded-md border border-line bg-surface text-ink-700 hover:bg-ink-100 disabled:opacity-40"
                    >
                      <Minus className="size-3.5" />
                    </button>

                    <input
                      id={`central-stock-${prod.id}`}
                      type="number"
                      min={0}
                      step={1}
                      inputMode="numeric"
                      value={draft}
                      disabled={isBatchSaving}
                      onChange={(event) => {
                        dirtyCentralStockIds.current.add(prod.id)
                        setCentralStockDrafts((current) => ({
                          ...current,
                          [prod.id]: event.target.value,
                        }))
                      }}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault()
                          void saveCentralStock(prod.id)
                        }
                      }}
                      aria-invalid={!isValid}
                      className="min-h-11 w-full min-w-0 rounded-md border border-line bg-surface px-2 text-center text-base font-semibold tabular-nums text-ink-900 disabled:opacity-50"
                    />

                    <button
                      type="button"
                      disabled={isBatchSaving}
                      onClick={() => adjustStock(prod.id, 1, prod.central_stock)}
                      aria-label={`Tambah 1 ${prod.name}`}
                      className="inline-flex size-11 shrink-0 items-center justify-center rounded-md border border-line bg-surface text-ink-700 hover:bg-ink-100 disabled:opacity-40"
                    >
                      <Plus className="size-3.5" />
                    </button>
                  </div>

                  {!isValid ? (
                    <p className="mt-1 text-[11px] text-crit-fg" role="alert">
                      Masukkan angka bulat ≥ 0.
                    </p>
                  ) : null}
                </div>
              </div>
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
          <div className="space-y-5">
            {/* Header Halaman */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 id="pending-recalls-title" className="font-display text-xl font-semibold text-ink-950 sm:text-2xl">
                  Penarikan Barang
                </h2>
                <p className="mt-0.5 text-sm text-muted">
                  Pantau nilai kerugian, unit ditarik, dan status penjemputan per mitra dan periode.
                </p>
              </div>
              <button
                type="button"
                onClick={() => openRecallModal()}
                disabled={recallablePartners.length === 0}
                className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-lg bg-crit px-4 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-crit-fg disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-crit cursor-pointer"
              >
                <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
                <span>Tarik stok mitra</span>
              </button>
            </div>

            {/* 1 Bar Ringkasan 4 Metrik Seimbang */}
            <section aria-label="Ringkasan kerugian penarikan" className="dashboard-surface grid grid-cols-2 divide-y divide-line sm:grid-cols-4 sm:divide-x sm:divide-y-0">
              <div className="p-4">
                <p className="text-xs font-medium text-muted">Total Kerugian</p>
                <p className="mt-1 font-display text-xl font-bold text-crit-fg tabular-nums">
                  {formatRupiah(totalAllLossRp)}
                </p>
                <p className="mt-0.5 text-xs text-muted tabular-nums">
                  {allRecalls.length} penarikan tercatat
                </p>
              </div>
              <div className="p-4">
                <p className="text-xs font-medium text-muted">Total Unit Ditarik</p>
                <p className="mt-1 font-display text-xl font-bold text-ink-950 tabular-nums">
                  {totalAllQty.toLocaleString('id-ID')} pcs
                </p>
                <p className="mt-0.5 text-xs text-muted tabular-nums">
                  {recallRegions.length} daerah terdampak
                </p>
              </div>
              <div className="p-4">
                <p className="text-xs font-medium text-muted">Menunggu Penjemputan</p>
                <p className="mt-1 font-display text-xl font-bold text-ink-950 tabular-nums">
                  {formatRupiah(pendingLossRp)}
                </p>
                <p className="mt-0.5 text-xs text-muted tabular-nums">
                  {pendingRecalls.length} penarikan aktif
                </p>
              </div>
              <div className="p-4">
                <p className="text-xs font-medium text-muted">Sudah Dijemput</p>
                <p className="mt-1 font-display text-xl font-bold text-ok-fg tabular-nums">
                  {formatRupiah(completedLossRp)}
                </p>
                <p className="mt-0.5 text-xs text-muted tabular-nums">
                  {completedRecalls.length} penarikan selesai
                </p>
              </div>
            </section>

            {/* Detail Kerugian per Periode Penarikan */}
            {periodList.length > 0 ? (
              <section className="dashboard-surface overflow-hidden" aria-label="Detail kerugian per periode penarikan">
                <div className="flex items-center justify-between border-b border-line px-4 py-3.5 sm:px-5">
                  <div>
                    <h3 className="font-display text-sm font-semibold text-ink-950">
                      Ringkasan per Periode
                    </h3>
                    <p className="text-xs text-muted">Akumulasi kerugian dan unit ditarik tiap bulan</p>
                  </div>
                </div>

                {/* Mobile Cards */}
                <div className="divide-y divide-line sm:hidden">
                  {periodList.map((period) => (
                    <div key={period.monthKey} className="space-y-2 p-4 text-xs tabular-nums">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-display text-sm font-semibold text-ink-950">{period.label}</span>
                        <span className="font-display text-sm font-bold text-crit-fg">
                          {formatRupiah(period.totalLossRp)}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-muted">
                        <span>{period.recallCount} kali · {period.partners.size} mitra</span>
                        <span className="font-medium text-ink-900">{period.totalQty.toLocaleString('id-ID')} pcs</span>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[11px] text-muted">
                        <span>Menunggu: {formatRupiah(period.pendingLossRp)}</span>
                        <span>Dijemput: {formatRupiah(period.completedLossRp)}</span>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Tablet & Desktop Table */}
                <div className="hidden overflow-x-auto sm:block">
                  <table className="w-full border-collapse text-left text-xs tabular-nums">
                    <thead>
                      <tr className="border-b border-line bg-paper/60 text-muted">
                        <th className="px-5 py-2.5 font-medium">Periode</th>
                        <th className="px-4 py-2.5 font-medium">Aktivitas</th>
                        <th className="px-4 py-2.5 text-right font-medium">Total Unit</th>
                        <th className="px-4 py-2.5 text-right font-medium">Menunggu</th>
                        <th className="px-4 py-2.5 text-right font-medium">Sudah Dijemput</th>
                        <th className="px-5 py-2.5 text-right font-medium">Total Kerugian</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {periodList.map((period) => (
                        <tr key={period.monthKey} className="hover:bg-paper/50">
                          <td className="px-5 py-3 font-semibold text-ink-950">{period.label}</td>
                          <td className="px-4 py-3 text-muted">
                            {period.recallCount} kali · {period.partners.size} cabang
                          </td>
                          <td className="px-4 py-3 text-right font-medium text-ink-900">
                            {period.totalQty.toLocaleString('id-ID')} pcs
                          </td>
                          <td className="px-4 py-3 text-right text-muted">
                            {formatRupiah(period.pendingLossRp)}
                          </td>
                          <td className="px-4 py-3 text-right text-muted">
                            {formatRupiah(period.completedLossRp)}
                          </td>
                          <td className="px-5 py-3 text-right font-semibold text-crit-fg">
                            {formatRupiah(period.totalLossRp)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ) : null}

            {/* Riwayat & Status Penarikan */}
            <section className="dashboard-surface overflow-hidden" aria-label="Daftar dan jadwal penarikan">
              <div className="border-b border-line p-4 sm:px-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <h3 className="font-display text-sm font-semibold text-ink-950">
                      Riwayat Penarikan
                    </h3>
                    <span className="rounded-full bg-paper px-2 py-0.5 text-[11px] font-semibold text-muted tabular-nums">
                      {filteredRecalls.length} data
                    </span>
                  </div>
                  {hasRecallFilter ? (
                    <button
                      type="button"
                      onClick={() => {
                        setRecallStatusFilter('semua')
                        setRecallRegionFilter('semua')
                        setRecallScheduleFilter('semua')
                      }}
                      className="text-xs font-semibold text-ink-700 underline underline-offset-2 hover:text-ink-950 cursor-pointer"
                    >
                      Reset filter
                    </button>
                  ) : null}
                </div>

                <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
                  {/* Tab Status Pill */}
                  <div
                    role="group"
                    aria-label="Filter status penarikan"
                    className="inline-flex w-full rounded-lg border border-line bg-paper/60 p-1 lg:w-auto"
                  >
                    {(
                      [
                        { id: 'semua', label: 'Semua', count: allRecalls.length },
                        { id: 'pending', label: 'Menunggu', count: pendingRecalls.length },
                        { id: 'completed', label: 'Dijemput', count: completedRecalls.length },
                      ] as const
                    ).map((opt) => {
                      const active = recallStatusFilter === opt.id
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setRecallStatusFilter(opt.id)}
                          aria-pressed={active}
                          className={`flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors cursor-pointer lg:flex-initial ${
                            active
                              ? 'bg-ink-900 text-white'
                              : 'text-ink-700 hover:text-ink-950'
                          }`}
                        >
                          <span>{opt.label}</span>
                          <span className={`tabular-nums ${active ? 'text-white/75' : 'text-muted'}`}>
                            {opt.count}
                          </span>
                        </button>
                      )
                    })}
                  </div>

                  {/* Filter Daerah & Tanggal */}
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:flex lg:items-center">
                    <select
                      aria-label="Filter daerah penarikan"
                      value={recallRegionFilter}
                      onChange={(event) => setRecallRegionFilter(event.target.value)}
                      className="min-h-10 rounded-lg border border-line bg-surface px-3 text-xs font-medium text-ink-900"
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
                      className="min-h-10 rounded-lg border border-line bg-surface px-3 text-xs font-medium text-ink-900"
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
              </div>

              {recalls.isLoading ? (
                <div role="status" className="p-8 text-center text-sm text-muted">
                  Memuat riwayat penarikan...
                </div>
              ) : recalls.isError ? (
                <ErrorState message={getErrorMessage(recalls.error)} onRetry={() => void recalls.refetch()} />
              ) : allRecalls.length === 0 ? (
                <div className="p-8 text-center">
                  <p className="text-sm font-medium text-ink-900">Belum ada riwayat penarikan barang</p>
                  <p className="mt-1 text-xs text-muted">
                    Klik tombol Tarik stok mitra di kanan atas untuk menjadwalkan penarikan.
                  </p>
                </div>
              ) : filteredRecalls.length === 0 ? (
                <div className="p-6 text-center text-xs text-muted">
                  Tidak ada data penarikan barang yang cocok dengan filter terpilih.
                </div>
              ) : (
                <div className="divide-y divide-line">
                  {filteredRecalls.map((recall) => {
                    const rowLoss = calculateRecallLoss(recall.items)
                    const isPending = recall.status === 'pending'
                    const regionLabel = extractPartnerRegion(recall.partner_name)

                    return (
                      <button
                        key={recall.id}
                        type="button"
                        onClick={() => {
                          resetPickupProofDraft()
                          setSelectedRecall(recall)
                        }}
                        aria-label={`Buka detail penarikan ${recall.partner_name}, ${formatRecallPeriodLabel(recall.created_at)}`}
                        className="group flex min-h-[76px] w-full flex-col justify-between gap-2.5 px-4 py-3.5 text-left transition-colors hover:bg-paper/60 focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-ink-900 sm:flex-row sm:items-center sm:px-5 cursor-pointer"
                      >
                        <span className="min-w-0 space-y-1">
                          <span className="flex flex-wrap items-center gap-2">
                            <span className="truncate text-sm font-semibold text-ink-950">
                              {recall.partner_name}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                isPending
                                  ? 'bg-warn-bg text-warn-fg'
                                  : 'bg-ok-bg text-ok-fg'
                              }`}
                            >
                              {isPending ? 'Menunggu penjemputan' : 'Sudah dijemput'}
                            </span>
                            {isPending && recall.mitra_ready_at ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-ok-bg px-2 py-0.5 text-[11px] font-semibold text-ok-fg">
                                <CheckCircle2 className="size-3" aria-hidden="true" />
                                Siap dijemput
                              </span>
                            ) : null}
                          </span>
                          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted">
                            <span>{formatRecallPeriodLabel(recall.created_at)}</span>
                            <span aria-hidden="true">·</span>
                            <span>{regionLabel}</span>
                            <span aria-hidden="true">·</span>
                            <span>{recall.items.length} produk</span>
                          </span>
                        </span>

                        <span className="flex shrink-0 items-center justify-between gap-3 sm:justify-end">
                          <span className="text-left sm:text-right">
                            <span className="block font-display text-sm font-bold text-ink-950 tabular-nums">
                              {formatRupiah(rowLoss.total_loss_rp)}
                            </span>
                            <span className="block text-xs text-muted tabular-nums">
                              {rowLoss.total_qty.toLocaleString('id-ID')} pcs
                            </span>
                          </span>
                          <ChevronRight
                            className="size-4 shrink-0 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-ink-950"
                            aria-hidden="true"
                          />
                        </span>
                      </button>
                    )
                  })}
                </div>
              )}
            </section>

            <Dialog.Root
              open={selectedRecall !== null}
              onOpenChange={(open) => {
                if (!open && !completeRecall.isPending) {
                  setSelectedRecall(null)
                  resetPickupProofDraft()
                }
              }}
            >
              <Dialog.Portal>
                <Dialog.Overlay className="fixed inset-0 z-50 bg-ink-900/55" />
                <Dialog.Content className="fixed inset-x-3 top-1/2 z-50 mx-auto flex max-h-[calc(100dvh-2rem)] w-auto max-w-xl -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-2xl focus:outline-none sm:inset-x-6">
                  {selectedRecall ? (() => {
                    const lossSummary = calculateRecallLoss(selectedRecall.items)
                    const isPending = selectedRecall.status === 'pending'

                    return (
                      <>
                        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-line px-4 py-3.5 sm:px-5">
                          <div className="min-w-0">
                            <Dialog.Title className="font-display text-base font-semibold text-ink-950 sm:text-lg">
                              Detail penarikan barang
                            </Dialog.Title>
                            <Dialog.Description className="mt-1 truncate text-sm text-muted">
                              {selectedRecall.partner_name} · {extractPartnerRegion(selectedRecall.partner_name)}
                            </Dialog.Description>
                          </div>
                          <Dialog.Close asChild>
                            <button
                              type="button"
                              aria-label="Tutup detail penarikan"
                              className="grid size-11 shrink-0 place-items-center rounded-md border border-line text-ink-700 hover:bg-paper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900 cursor-pointer"
                            >
                              <X className="size-4" aria-hidden="true" />
                            </button>
                          </Dialog.Close>
                        </div>

                        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4 sm:p-5">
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
                                        {item.quantity.toLocaleString('id-ID')} pcs × {formatRupiah(unitPrice)}/pcs
                                      </p>
                                    </div>
                                    <p className="shrink-0 text-sm font-semibold tabular-nums text-ink-900">
                                      {formatRupiah(item.loss_rp)}
                                    </p>
                                  </div>
                                )
                              })}
                            </div>
                          </section>

                          <div className="flex items-center justify-between gap-3 rounded-lg bg-crit-bg px-3.5 py-3">
                            <span className="text-sm font-semibold text-crit-fg">Estimasi kerugian</span>
                            <span className="text-base font-bold tabular-nums text-crit-fg">
                              {formatRupiah(lossSummary.total_loss_rp)}
                            </span>
                          </div>

                          <section className="rounded-lg border border-line bg-paper/40 p-3.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <h3 className="text-xs font-semibold text-ink-900">Kesiapan mitra</h3>
                              <span
                                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                  selectedRecall.mitra_ready_at
                                    ? 'bg-ok-bg text-ok-fg'
                                    : 'bg-paper text-muted'
                                }`}
                              >
                                {selectedRecall.mitra_ready_at
                                  ? 'Barang siap dijemput'
                                  : 'Belum dikonfirmasi mitra'}
                              </span>
                            </div>
                            {selectedRecall.mitra_ready_at ? (
                              <div className="mt-2 space-y-2">
                                <p className="text-xs text-muted">
                                  Dikonfirmasi {formatRecallDateTimeLabel(selectedRecall.mitra_ready_at)}
                                </p>
                                {selectedRecall.mitra_ready_note ? (
                                  <p className="rounded-md bg-surface px-3 py-2 text-xs text-ink-800 border border-line">
                                    {selectedRecall.mitra_ready_note}
                                  </p>
                                ) : null}
                                {selectedRecall.mitra_ready_photo_url ? (
                                  <a
                                    href={resolveImageUrl(selectedRecall.mitra_ready_photo_url) ?? '#'}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-2.5 rounded-lg border border-line bg-surface p-2 pr-3 text-xs font-medium text-ink-900 hover:bg-paper"
                                  >
                                    <img
                                      src={resolveImageUrl(selectedRecall.mitra_ready_photo_url) ?? ''}
                                      alt="Foto kesiapan barang mitra"
                                      className="size-12 rounded-md object-cover"
                                    />
                                    <span>Lihat foto barang siap dijemput</span>
                                  </a>
                                ) : null}
                              </div>
                            ) : (
                              <p className="mt-1.5 text-xs text-muted">
                                Mitra belum menekan tombol konfirmasi barang siap dijemput.
                              </p>
                            )}
                          </section>

                          {isPending ? (
                            <section className="space-y-3 rounded-lg border border-line bg-surface p-3.5">
                              <div>
                                <h3 className="text-xs font-semibold text-ink-900">
                                  Bukti serah terima penjemputan (opsional)
                                </h3>
                                <p className="mt-0.5 text-xs text-muted">
                                  Lampirkan catatan fisik atau foto serah terima sebelum menandai sudah dijemput.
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

                        <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-line bg-surface px-4 py-3 sm:flex-row sm:justify-end sm:px-5">
                          <Dialog.Close asChild>
                            <button
                              type="button"
                              className="min-h-11 rounded-md border border-line px-4 text-sm font-semibold text-ink-900 hover:bg-paper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900 cursor-pointer"
                            >
                              Tutup
                            </button>
                          </Dialog.Close>
                          {isPending ? (
                            <button
                              type="button"
                              onClick={() => {
                                if (window.confirm(`Konfirmasi penjemputan ${lossSummary.total_qty.toLocaleString('id-ID')} pcs dari ${selectedRecall.partner_name}?`)) {
                                  completeRecall.mutate({
                                    id: selectedRecall.id,
                                    pickup_note: pickupNote.trim() || undefined,
                                    pickup_photo_data_url: pickupPhotoDataUrl ?? undefined,
                                  })
                                }
                              }}
                              disabled={completeRecall.isPending || isCompressingPickupPhoto}
                              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-ink-900 px-4 text-sm font-semibold text-white hover:bg-ink-800 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900 cursor-pointer"
                            >
                              <CheckCircle2 className="size-4" aria-hidden="true" />
                              {completeRecall.isPending ? 'Menyimpan...' : 'Tandai sudah dijemput'}
                            </button>
                          ) : null}
                        </div>
                      </>
                    )
                  })() : null}
                </Dialog.Content>
              </Dialog.Portal>
            </Dialog.Root>
          </div>
        )
      })() : null}

      {mode === 'stocks' ? (
      <section
        className="dashboard-surface overflow-hidden"
        aria-labelledby="stocks-title"
      >
        <div className="border-b border-line p-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2
                id="stocks-title"
                className="text-lg font-semibold text-ink-900"
              >
                Stok cabang mitra
              </h2>
              <span className="text-xs text-muted">
                {branchGroups.length} cabang · {finance ? `Urut omzet kotor minggu ini (Minggu ${finance.current_week})` : 'Data omzet sedang dimuat'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => openRecallModal()}
              disabled={recallablePartners.length === 0}
              className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-md border border-crit/35 bg-crit-bg/60 px-3.5 text-xs font-semibold text-crit-fg transition-colors hover:bg-crit-bg disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-crit cursor-pointer"
            >
              <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
              <span>Tarik stok mitra</span>
            </button>
          </div>
          <div className="mt-4 grid gap-3 md:grid-cols-[1fr_220px_180px]">
            <label className="relative">
              <span className="sr-only">Cari stok</span>
              <Search
                className="absolute left-3 top-3.5 size-4 text-muted"
                aria-hidden="true"
              />
              <input
                value={search}
                onChange={(event) => onSearch(event.target.value)}
                placeholder="Cari cabang atau nama produk"
                className="min-h-11 w-full rounded-sm border border-line pl-9 pr-3 text-base md:text-sm"
              />
            </label>
            <select
              aria-label="Filter cabang"
              value={partner}
              onChange={(event) => onPartner(event.target.value)}
              className="min-h-11 rounded-sm border border-line bg-surface px-3"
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
              className="min-h-11 rounded-sm border border-line bg-surface px-3"
            >
              <option value="semua">Semua status</option>
              <option value="kritis">Kritis</option>
              <option value="waspada">Waspada</option>
              <option value="aman">Aman</option>
              <option value="belum_update">Belum update</option>
            </select>
          </div>
        </div>
        {query.isLoading ? (
          <div className="p-4">
            <LoadingState label="Memuat stok cabang..." />
          </div>
        ) : null}
        {query.isError ? (
          <div className="p-4">
            <ErrorState
              message={getErrorMessage(query.error)}
              onRetry={() => void query.refetch()}
            />
          </div>
        ) : null}
        {!query.isLoading && !query.isError && branchGroups.length === 0 ? (
          <div className="p-4">
            <EmptyState
              title="Stok tidak ditemukan"
              description="Ubah pencarian atau filter untuk melihat data lain."
            />
          </div>
        ) : null}
        <div className="space-y-2.5 p-4">
          {branchGroups.slice(0, visibleBranches).map((group, index) => (
            <article
              key={group.partner_id}
              className="overflow-hidden rounded-md border border-line bg-surface"
            >
              <button
                type="button"
                onClick={() => setSelectedPartnerId(group.partner_id)}
                aria-haspopup="dialog"
                className="group flex min-h-16 w-full flex-col items-stretch justify-between gap-3 p-3.5 text-left hover:bg-ink-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900 sm:flex-row sm:items-center sm:p-4"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="grid size-8 shrink-0 place-items-center rounded-md bg-ink-100 font-display text-xs font-bold tabular-nums text-ink-700">
                    {index + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="font-semibold text-ink-900 group-hover:text-ink-700 truncate">
                      {group.partner_name}
                    </p>
                    <p className="text-xs capitalize text-muted">
                      {group.partner_type} · {group.items.length} produk
                    </p>
                  </div>
                </div>

                <div className="flex min-w-0 items-center justify-between gap-3 sm:shrink-0 sm:justify-end">
                  <div className="min-w-0 sm:text-right">
                    <p className="text-[11px] text-muted">Omzet kotor minggu ini</p>
                    {finance ? (
                      <>
                        <p className="num font-display text-sm font-semibold tabular-nums text-ink-900">
                          {Number(branchGross.get(group.partner_id)?.gross ?? 0).toLocaleString('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 })}
                        </p>
                        <p className="num text-[11px] tabular-nums text-muted">{Number(branchGross.get(group.partner_id)?.units ?? 0).toLocaleString('id-ID')} pcs keluar</p>
                      </>
                    ) : <p className="text-xs text-muted">{financeQuery.isError ? 'Belum tersedia' : 'Memuat...'}</p>}
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                    <StockStatusBadge status={group.overall_status} />
                    {group.is_stale ? <StaleBadge /> : null}
                  </div>
                  <span className="hidden items-center gap-1 text-xs font-medium text-muted sm:flex">
                    Detail <ChevronRight className="size-4" aria-hidden="true" />
                  </span>
                </div>
              </button>
            </article>
          ))}
          {branchGroups.length > visibleBranches ? (
            <button
              type="button"
              onClick={() => setVisibleBranches((current) => current + 100)}
              className="min-h-11 w-full rounded-md border border-line bg-surface px-4 text-sm font-semibold text-ink-700 hover:bg-ink-50"
            >
              Tampilkan cabang Lainnya
            </button>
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
                        const nextIds = Array.from(
                          new Set([
                            ...recallSelectedPartnerIds,
                            ...filteredModalPartners.map((g) => g.partner_id),
                          ]),
                        )
                        setRecallSelectedPartnerIds(nextIds)
                        syncProductSelectionForPartners(nextIds)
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
                                const nextIds = event.target.checked
                                  ? Array.from(new Set([...recallSelectedPartnerIds, group.partner_id]))
                                  : recallSelectedPartnerIds.filter((id) => id !== group.partner_id)
                                setRecallSelectedPartnerIds(nextIds)
                                syncProductSelectionForPartners(nextIds)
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
                    <span className="text-sm font-semibold text-ink-950">
                      Produk yang ditarik
                    </span>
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
                              ({formatRupiah(itemLossRp)})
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
                          {formatRupiah(selectedLoss.total_loss_rp)}
                        </span>
                      </div>
                    )
                  })()}
                </div>
              ) : null}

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
    Icon: LucideIcon
    activeButton: string
    activeIcon: string
    activeBadge: string
    idleBadge: string
  }> = [
    {
      id: 'menunggu',
      label: 'Menunggu Persetujuan',
      count: pendingCount,
      Icon: Clock,
      activeButton: 'border border-amber-300/90 bg-amber-50/95 text-amber-950 shadow-xs',
      activeIcon: 'text-amber-600',
      activeBadge: 'bg-amber-500 text-white shadow-2xs',
      idleBadge: 'bg-warn-bg text-warn border border-warn/30',
    },
    {
      id: 'disetujui',
      label: 'Disetujui',
      count: approvedCount,
      Icon: Package,
      activeButton: 'border border-order-disetujui/40 bg-order-disetujui-bg text-order-disetujui shadow-xs',
      activeIcon: 'text-order-disetujui',
      activeBadge: 'bg-order-disetujui text-white shadow-2xs',
      idleBadge: 'bg-order-disetujui-bg text-order-disetujui border border-order-disetujui/30',
    },
    {
      id: 'dalam_pengiriman',
      label: 'Dalam Pengiriman',
      count: shippingCount,
      Icon: Truck,
      activeButton: 'border border-blue-300/90 bg-blue-50/95 text-blue-950 shadow-xs',
      activeIcon: 'text-blue-600',
      activeBadge: 'bg-blue-600 text-white shadow-2xs',
      idleBadge: 'bg-order-pengiriman-bg text-order-pengiriman border border-order-pengiriman/30',
    },
    {
      id: 'selesai',
      label: 'Selesai',
      count: completedCount,
      Icon: CheckCircle2,
      activeButton: 'border border-emerald-300/90 bg-emerald-50/95 text-emerald-950 shadow-xs',
      activeIcon: 'text-emerald-600',
      activeBadge: 'bg-emerald-600 text-white shadow-2xs',
      idleBadge: 'bg-ok-bg text-ok border border-ok/30',
    },
    {
      id: 'ditolak',
      label: 'Ditolak',
      count: rejectedCount,
      Icon: XCircle,
      activeButton: 'border border-rose-300/90 bg-rose-50/95 text-rose-950 shadow-xs',
      activeIcon: 'text-rose-600',
      activeBadge: 'bg-rose-600 text-white shadow-2xs',
      idleBadge: 'bg-crit-bg text-crit border border-crit/30',
    },
  ]

  return (
    <section aria-labelledby="orders-title" className="dashboard-panel-enter space-y-5">
      <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="dashboard-eyebrow">Pesanan mitra</p>
          <h1 id="orders-title" className="mt-1 text-2xl font-semibold text-ink-900 sm:text-3xl">
            Approval dan pengiriman
          </h1>
        </div>
      </div>

      <nav
        className="flex max-w-full flex-wrap items-center gap-2 border-b border-line pb-2.5"
        aria-label="Kategori status pesanan"
      >
        {categoryTabs.map((item) => {
          const isActive = activeCategory === item.id
          const TabIcon = item.Icon
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveCategory(item.id)}
              className={`inline-flex min-h-10 shrink-0 items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs sm:text-sm font-semibold transition-all duration-200 cursor-pointer ${
                isActive
                  ? item.activeButton
                  : 'border border-line/60 bg-surface text-muted hover:border-line hover:bg-paper hover:text-ink-900'
              }`}
            >
              <TabIcon className={`size-4 ${isActive ? item.activeIcon : 'text-muted'}`} aria-hidden="true" />
              <span>{item.label}</span>
              {item.count > 0 ? (
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${
                    isActive ? item.activeBadge : item.idleBadge
                  }`}
                >
                  {item.count}
                </span>
              ) : null}
            </button>
          )
        })}
      </nav>

      {query.isLoading ? <LoadingState label="Memuat pesanan..." /> : null}
      {query.isError ? (
        <div className="mt-4">
          <ErrorState
            message={getErrorMessage(query.error)}
            onRetry={() => void query.refetch()}
          />
        </div>
      ) : null}
      {!query.isLoading && !query.isError && filteredOrders.length === 0 ? (
        <div className="mt-4">
          <EmptyState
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
        </div>
      ) : null}
      <div className="space-y-2">
        {filteredOrders.slice(0, visibleOrders).map((order) => {
          const totalRequested = order.items.reduce(
            (sum, item) => sum + item.qty_requested,
            0,
          )
          const totalApproved = order.items.reduce(
            (sum, item) => sum + (item.qty_approved ?? item.qty_requested),
            0,
          )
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

          const usesApprovedQty =
            order.status === 'disetujui' ||
            order.status === 'dipacking' ||
            order.status === 'dalam_pengiriman' ||
            order.status === 'selesai'
          const orderQty = usesApprovedQty ? totalApproved : totalRequested
          const orderQtyClass =
            order.status === 'ditolak'
              ? 'text-crit'
              : usesApprovedQty
                ? 'text-ok-fg'
                : 'text-ink-900'

          const statusCue =
            order.status === 'selesai'
              ? order.receipt_photo_present
                ? { label: 'Bukti ada', tone: 'ok' as const }
                : {
                    label: order.receipt_proof_requested_at
                      ? 'Bukti diminta'
                      : 'Tanpa foto',
                    tone: 'warn' as const,
                  }
              : order.status === 'dipacking'
                ? { label: 'Siap kirim', tone: 'ship' as const }
                : order.status === 'disetujui'
                  ? { label: 'Perlu packing', tone: 'approved' as const }
                  : order.status === 'dalam_pengiriman'
                    ? { label: 'Dikirim', tone: 'ship' as const }
                    : order.status === 'ditunda'
                      ? { label: 'Menunggu stok', tone: 'warn' as const }
                      : order.status === 'ditolak'
                        ? { label: 'Ditolak', tone: 'crit' as const }
                        : order.status === 'dibatalkan'
                          ? { label: 'Dibatalkan', tone: 'muted' as const }
                          : { label: 'Perlu tinjau', tone: 'muted' as const }

          return (
            <button
              key={order.id}
              ref={(element) => {
                orderTriggerRefs.current[order.id] = element
              }}
              type="button"
              onClick={() => setSelectedOrderId(order.id)}
              className="group flex w-full flex-col gap-1.5 rounded-xl border border-line bg-surface px-3.5 py-3 shadow-2xs transition-all hover:border-ink-400 hover:shadow-xs cursor-pointer text-left sm:px-4 sm:py-3.5 focus-visible:outline-2 focus-visible:outline-ink-700"
            >
              {/* Baris 1: Nama Mitra + Total Kuantitas & Panah Detail */}
              <div className="flex w-full items-center justify-between gap-3">
                <div className="flex min-w-0 items-baseline gap-2">
                  <h3 className="min-w-0 truncate font-display text-sm font-bold text-ink-900 group-hover:text-ink-700 sm:text-base">
                    {order.partner_name}
                  </h3>
                  {partnerTypeLabel ? (
                    <span className="hidden shrink-0 text-xs font-medium text-muted sm:inline">
                      · {partnerTypeLabel}
                    </span>
                  ) : null}
                </div>
                <span
                  className={`inline-flex shrink-0 items-center gap-1 font-display text-sm font-bold tabular-nums sm:text-base ${orderQtyClass}`}
                >
                  <span>{orderQty} pcs</span>
                  <ChevronRight
                    className="size-4 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-ink-900"
                    aria-hidden="true"
                  />
                </span>
              </div>

              {/* Baris 2: No PO, Ringkasan Produk, Tanggal (Desktop) & Status Ringkas */}
              <div className="flex w-full items-center justify-between gap-3 text-[11px] sm:text-xs">
                <span className="min-w-0 truncate text-muted tabular-nums">
                  <span className="font-mono">{order.order_no}</span>
                  <span> · {order.items.length} produk</span>
                  {usesApprovedQty && totalApproved !== totalRequested ? (
                    <span> · diminta {totalRequested}</span>
                  ) : null}
                  <span className="hidden sm:inline">
                    {' '}· {formatDetailedDateTime(order.created_at)}
                  </span>
                </span>

                {statusCue.tone === 'ok' ? (
                  <span className="inline-flex shrink-0 items-center gap-1 font-medium text-emerald-700">
                    <CheckCircle2 className="size-3.5 text-emerald-600" aria-hidden="true" />
                    <span>{statusCue.label}</span>
                  </span>
                ) : (
                  <span
                    className={`inline-flex shrink-0 items-center gap-1.5 font-medium ${
                      statusCue.tone === 'warn'
                        ? 'text-warn-fg'
                        : statusCue.tone === 'crit'
                          ? 'text-crit'
                          : statusCue.tone === 'ship'
                            ? 'text-order-pengiriman'
                            : statusCue.tone === 'approved'
                              ? 'text-order-disetujui'
                              : 'text-ink-700'
                    }`}
                  >
                    <span
                      className={`size-1.5 rounded-full ${
                        statusCue.tone === 'warn'
                          ? 'bg-warn-fg'
                          : statusCue.tone === 'crit'
                            ? 'bg-crit'
                            : statusCue.tone === 'ship'
                              ? 'bg-order-pengiriman'
                              : statusCue.tone === 'approved'
                                ? 'bg-order-disetujui'
                                : 'bg-muted'
                      }`}
                      aria-hidden="true"
                    />
                    <span>{statusCue.label}</span>
                  </span>
                )}
              </div>
            </button>
          )
        })}
        {filteredOrders.length > visibleOrders ? (
          <button
            type="button"
            onClick={() => setVisibleOrders((current) => current + 30)}
            className="min-h-11 w-full rounded-lg border border-line bg-surface shadow-xs px-4 text-sm font-semibold text-ink-700 hover:bg-ink-50 shadow-2xs"
          >
            Tampilkan  pesanan lainnya
          </button>
        ) : null}
      </div>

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
        onShip={async (id) => {
          await onShip(id)
          setReceiptOrderId(id)
        }}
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
  }, [order?.id])

  useEffect(() => {
    if (rejectionMode) {
      window.requestAnimationFrame(() => {
        rejectionFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
      })
    }
  }, [rejectionMode])

  if (!order) return null

  const editable = order.status === 'diproses' || order.status === 'disetujui'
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
    const projectedStatus: StockStatus | null = parLevel
      ? getStockStatus(projectedQty, parLevel)
      : null

    return {
      item,
      qty,
      max,
      availableForOrder,
      currentQty,
      stockStatus,
      projectedQty,
      projectedStatus,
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

  return (
    <>
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-ink-900/45 backdrop-blur-xs" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 flex max-h-[90dvh] w-[calc(100%-1rem)] max-w-4xl xl:max-w-5xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-2xl focus:outline-none sm:w-[calc(100%-2rem)]">
          {/* Header Dialog */}
          <div className="shrink-0 border-b border-line bg-surface px-4 py-3.5 sm:px-6 sm:py-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <Dialog.Title className="truncate font-display text-base font-bold text-ink-900 sm:text-2xl">
                    {order.partner_name}
                  </Dialog.Title>
                  {partnerTypeLabel ? (
                    <span className="hidden shrink-0 items-center rounded-full bg-ink-50 px-2.5 py-0.5 text-xs font-bold uppercase tracking-wider text-ink-700 sm:inline-flex">
                      {partnerTypeLabel}
                    </span>
                  ) : null}
                </div>
                <Dialog.Description className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted sm:mt-1 sm:text-sm">
                  <span className="font-mono font-semibold text-ink-700">{order.order_no}</span>
                  <span>·</span>
                  <span>
                    {new Date(order.created_at).toLocaleString('id-ID', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </span>
                  {partnerTypeLabel ? (
                    <span className="sm:hidden">· {partnerTypeLabel}</span>
                  ) : null}
                  <span className="hidden sm:inline">·</span>
                  <span className="hidden font-medium text-ink-800 sm:inline">
                    {order.items.length} Jenis Produk
                  </span>
                </Dialog.Description>
              </div>

              <Dialog.Close asChild>
                <button
                  type="button"
                  aria-label="Tutup detail permintaan"
                  className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-line text-muted transition-colors hover:bg-ink-50 hover:text-ink-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-700 sm:size-10"
                >
                  <X className="size-4.5 sm:size-5" aria-hidden="true" />
                </button>
              </Dialog.Close>
            </div>

            {/* Sub-bar Status & Ringkasan Alokasi */}
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-line/60 pt-2.5 sm:mt-3 sm:pt-3">
              <div className="flex flex-wrap items-center gap-2">
                <OrderStatusBadge status={order.status} />
                {order.status === 'dalam_pengiriman' ? (
                  <span className="hidden text-xs font-semibold text-order-pengiriman sm:inline">
                    Barang sedang dalam perjalanan ekspedisi ke cabang
                  </span>
                ) : null}
                {order.status === 'selesai' ? (
                  <span className="hidden text-xs font-semibold text-ok-fg sm:inline">
                    Pesanan selesai · Barang telah diterima mitra & stok cabang bertambah
                  </span>
                ) : null}
              </div>

              <div className="flex items-center gap-2.5 text-xs sm:gap-3 sm:text-sm">
                <span className="text-muted">
                  Diminta{' '}
                  <strong className="font-bold tabular-nums text-ink-900">
                    {totalRequested} pcs
                  </strong>
                </span>
                {editable || order.status === 'selesai' || order.status === 'dalam_pengiriman' || order.status === 'dipacking' ? (
                  <span className="text-muted">
                    · Disetujui{' '}
                    <strong
                      className={`font-bold tabular-nums ${
                        totalApproved > 0 ? 'text-ok-fg' : 'text-crit'
                      }`}
                    >
                      {totalApproved} pcs
                    </strong>
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto overscroll-contain p-4 sm:space-y-5 sm:p-6">
            {order.status === 'ditunda' ? (
              <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
                <p className="font-semibold">Menunggu pasokan pabrik</p>
                <p className="mt-1">Pesanan diproses otomatis sesuai urutan pengajuan ketika stok pusat ditambah. Estimasi pre-order hingga dua minggu perlu dikonfirmasi ke pabrik.</p>
                {order.items.map((item) => <p key={item.id} className="mt-2 tabular-nums">{item.product_name}: {item.qty_reserved} dari {item.qty_requested} pcs sudah direservasi</p>)}
              </div>
            ) : null}
            {/* Banner Status Persetujuan & Informasi Kesiapan Pengiriman */}
            {order.status === 'disetujui' ? (
              <div className="rounded-lg border border-order-disetujui/30 bg-order-disetujui-bg/50 p-3.5 text-sm text-ink-900 sm:p-4">
                <div className="flex items-center gap-2 font-bold text-order-disetujui">
                  <CheckCircle2 className="size-4 shrink-0" />
                  <span>Permintaan Restock Telah Disetujui</span>
                </div>
                <p className="mt-1 text-xs text-ink-800 leading-relaxed">
                  Stok pusat sudah direservasi saat pengajuan. Klik <strong>Mulai packing</strong> saat gudang menyiapkan barang, lalu kirim ke mitra setelah packing selesai.
                </p>
              </div>
            ) : null}

            {/* Banner Informasi Pengiriman */}
            {order.status === 'dalam_pengiriman' ? (
              <div className="rounded-lg border border-order-pengiriman-bg bg-order-pengiriman-bg/40 p-3.5 text-sm text-ink-900">
                <p className="font-semibold text-order-pengiriman">
                  <Truck className="mr-1.5 inline size-4" aria-hidden="true" /> Dalam Pengiriman
                </p>
                <p className="mt-0.5 text-xs text-muted">
                  Barang kiriman sedang dalam perjalanan. Menunggu konfirmasi penerimaan fisik dari PIC cabang mitra.
                </p>
              </div>
            ) : null}

            {order.status === 'selesai' ? (
              <section className={`rounded-lg border p-4 ${order.receipt_photo_present ? 'border-line bg-paper/40' : 'border-warn bg-warn-bg/30'}`} aria-label="Bukti penerimaan barang">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-ink-900">Bukti penerimaan barang</h3>
                  {order.receipt_photo_present ? (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                      <CheckCircle2 className="size-3.5 text-emerald-600" aria-hidden="true" />
                      <span>Foto Terlampir</span>
                    </span>
                  ) : null}
                </div>
                {order.receipt_photo_present ? (
                  <div className="mt-3 space-y-3">
                    {receiptProof.isLoading ? <LoadingState label="Memuat foto bukti..." /> : null}
                    {receiptProof.isError ? (
                      <ErrorState message={getErrorMessage(receiptProof.error)} onRetry={() => void receiptProof.refetch()} />
                    ) : null}
                    {(() => {
                      const proofUrl = receiptProof.data?.photo_data_url
                      if (!proofUrl) return null
                      const resolved = resolveImageUrl(proofUrl) ?? ''
                      return (
                        <div className="space-y-2">
                          <div className="relative group overflow-hidden rounded-lg border border-line bg-ink-950/5 p-1 flex justify-center items-center">
                            <img
                              src={resolved}
                              alt={`Foto bukti penerimaan pesanan ${order.order_no}`}
                              className="max-h-[380px] w-auto max-w-full rounded-md object-contain bg-surface shadow-xs"
                              loading="lazy"
                            />
                          </div>
                          <div className="flex items-center justify-between text-xs text-muted">
                            <span className="text-[11px] text-ink-600">Disimpan aman di server</span>
                            <a
                              href={resolved}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-xs font-semibold text-ume hover:underline"
                            >
                              <ExternalLink className="size-3" aria-hidden="true" />
                              <span>Lihat foto penuh</span>
                            </a>
                          </div>
                        </div>
                      )
                    })()}
                  </div>
                ) : (
                  <div className="mt-2">
                    <p className="text-sm text-warn-fg">Barang ditandai diterima, tetapi Mitra belum mengunggah foto bukti.</p>
                    {order.receipt_proof_requested_at ? (
                      <p className="mt-2 text-xs font-semibold text-warn-fg">Permintaan foto bukti sudah dikirim ke Mitra.</p>
                    ) : (
                      <button
                        type="button"
                        onClick={() => requestReceiptProof.mutate(order.id)}
                        disabled={requestReceiptProof.isPending}
                        className="mt-3 inline-flex min-h-11 items-center rounded-md bg-ink-900 px-4 text-sm font-semibold text-white disabled:opacity-50"
                      >
                        {requestReceiptProof.isPending ? 'Mengirim permintaan...' : 'Minta foto bukti ke Mitra'}
                      </button>
                    )}
                  </div>
                )}
              </section>
            ) : null}

            {/* Catatan dari Mitra */}
            {order.note ? (
              <div className="flex items-start gap-2.5 rounded-lg border border-line bg-paper/60 px-3.5 py-2.5 text-xs text-ink-900">
                <MessageSquare className="size-4 shrink-0 text-muted mt-0.5" aria-hidden="true" />
                <div>
                  <span className="font-semibold text-ink-900">Catatan dari Mitra:</span>{' '}
                  <span className="italic text-ink-700">"{order.note}"</span>
                </div>
              </div>
            ) : null}

            {/* Daftar Produk Permintaan Restock */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-sm font-bold text-ink-900 sm:text-base">
                  Rincian Produk ({order.items.length})
                </h3>
              </div>

              <div className="divide-y divide-line/70 overflow-hidden rounded-xl border border-line bg-surface">
                {values.map(
                  (
                    {
                      item,
                      qty,
                      max,
                      availableForOrder,
                      currentQty,
                      stockStatus,
                      projectedQty,
                      projectedStatus,
                    },
                    index,
                  ) => {
                    const invalid =
                      !Number.isInteger(qty) || qty < 0 || qty > max
                    const isFull = qty === item.qty_requested
                    const isZero = qty === 0

                    return (
                      <div
                        key={item.id}
                        className="p-3.5 sm:p-4"
                      >
                        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                          {/* Info Produk & Kondisi Stok */}
                          <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-2 sm:items-center sm:justify-start">
                              <div className="flex min-w-0 items-center gap-2">
                                <span className="hidden size-6 shrink-0 items-center justify-center rounded bg-ink-100 font-display text-xs font-bold tabular-nums text-ink-700 sm:flex">
                                  {index + 1}
                                </span>
                                <h4 className="font-display text-sm font-bold leading-snug text-ink-900 sm:truncate sm:text-base">
                                  {item.product_name}
                                </h4>
                              </div>
                              {stockStatus ? (
                                <span className="shrink-0">
                                  <StockStatusBadge status={stockStatus} />
                                </span>
                              ) : null}
                            </div>

                            {/* Ringkasan Fakta Stok */}
                            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted sm:text-xs">
                              <span>
                                Cabang:{' '}
                                <strong className="font-semibold tabular-nums text-ink-800">
                                  {currentQty} {item.product_unit}
                                </strong>
                              </span>
                              <span>
                                Pusat:{' '}
                                <strong className="font-semibold tabular-nums text-ink-800">
                                  {item.central_stock.toLocaleString('id-ID')} {item.product_unit}
                                </strong>
                                {availableForOrder >= item.qty_requested ? (
                                  <span className="ml-1 font-semibold text-ok-fg">
                                    (Cukup)
                                  </span>
                                ) : (
                                  <span className="ml-1 font-semibold text-crit">
                                    (Sisa {availableForOrder})
                                  </span>
                                )}
                              </span>
                              <span>
                                Estimasi tiba:{' '}
                                <strong className="font-semibold tabular-nums text-ink-800">
                                  {projectedQty} {item.product_unit}
                                </strong>
                                {projectedStatus ? (
                                  <span
                                    className={`ml-1 font-semibold ${
                                      projectedStatus === 'kritis'
                                        ? 'text-crit'
                                        : projectedStatus === 'waspada'
                                          ? 'text-warn-fg'
                                          : 'text-ok-fg'
                                    }`}
                                  >
                                    ({projectedStatus === 'aman'
                                      ? 'Aman'
                                      : projectedStatus === 'waspada'
                                        ? 'Waspada'
                                        : 'Kritis'})
                                  </span>
                                ) : null}
                              </span>
                            </div>
                          </div>

                          {/* Area Keputusan: Diminta Mitra & Kontrol Persetujuan Admin */}
                          {editable ? (
                            <div className="flex flex-col gap-2 border-t border-line/50 pt-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4 lg:border-t-0 lg:pt-0 shrink-0">
                              <div className="flex items-center justify-between gap-2 sm:block sm:text-right">
                                <span className="text-xs text-muted sm:block sm:text-[11px] sm:font-semibold sm:uppercase sm:tracking-wider">
                                  Diminta
                                </span>
                                <span className="font-display text-sm font-bold tabular-nums text-ink-900 sm:text-lg">
                                  +{item.qty_requested}{' '}
                                  <span className="text-xs font-normal text-muted">
                                    {item.product_unit}
                                  </span>
                                </span>
                              </div>

                              <div className="hidden text-muted/40 sm:block text-sm font-bold">→</div>

                              <div className="flex items-center justify-between gap-2">
                                <div className="inline-flex items-center rounded-lg border border-line bg-surface">
                                  <button
                                    type="button"
                                    aria-label="Kurangi kuantitas"
                                    disabled={qty <= 0}
                                    onClick={() =>
                                      onApprovedChange(
                                        order.id,
                                        item.product_id,
                                        Math.max(0, qty - 1),
                                      )
                                    }
                                    className="inline-flex size-9 shrink-0 items-center justify-center rounded-l-lg text-ink-700 hover:bg-ink-100 disabled:opacity-30 cursor-pointer sm:size-8"
                                  >
                                    <Minus className="size-3.5" />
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
                                    className="h-9 w-14 shrink-0 border-x border-line bg-surface px-1 text-center font-display text-sm font-bold tabular-nums text-ink-900 focus:outline-none sm:h-8"
                                  />
                                  <button
                                    type="button"
                                    aria-label="Tambah kuantitas"
                                    disabled={qty >= max}
                                    onClick={() =>
                                      onApprovedChange(
                                        order.id,
                                        item.product_id,
                                        Math.min(max, qty + 1),
                                      )
                                    }
                                    className="inline-flex size-9 shrink-0 items-center justify-center rounded-r-lg text-ink-700 hover:bg-ink-100 disabled:opacity-30 cursor-pointer sm:size-8"
                                  >
                                    <Plus className="size-3.5" />
                                  </button>
                                </div>

                                {/* Tombol Cepat: Penuh & 0 */}
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onApprovedChange(order.id, item.product_id, max)
                                    }
                                    title={`Setujui penuh (${max} ${item.product_unit})`}
                                    className={`min-h-9 rounded-lg px-3 text-xs font-semibold transition-colors cursor-pointer sm:min-h-8 sm:px-2.5 ${
                                      isFull
                                        ? 'bg-ink-900 text-white'
                                        : 'border border-line bg-paper text-ink-700 hover:bg-ink-100'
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
                                    className={`min-h-9 min-w-9 rounded-lg px-2.5 text-xs font-semibold transition-colors cursor-pointer sm:min-h-8 sm:min-w-8 sm:px-2 ${
                                      isZero
                                        ? 'bg-crit text-white'
                                        : 'border border-line bg-paper text-crit hover:bg-crit-bg/20'
                                    }`}
                                  >
                                    0
                                  </button>
                                </div>
                              </div>
                            </div>
                          ) : (
                            <div className="flex items-center justify-between gap-4 rounded-lg bg-paper/70 px-3 py-2 text-xs sm:bg-transparent sm:p-0 sm:gap-5 shrink-0">
                              <div className="flex items-baseline gap-1.5 sm:block sm:text-right">
                                <span className="text-muted sm:block sm:text-[11px] sm:font-semibold sm:uppercase sm:tracking-wider">
                                  Diminta
                                </span>
                                <span className="font-display text-sm font-bold tabular-nums text-ink-900 sm:text-lg">
                                  {item.qty_requested}{' '}
                                  <span className="text-xs font-normal text-muted">
                                    {item.product_unit}
                                  </span>
                                </span>
                              </div>
                              <div className="flex items-baseline gap-1.5 sm:block sm:text-right">
                                <span className="text-muted sm:block sm:text-[11px] sm:font-semibold sm:uppercase sm:tracking-wider">
                                  Disetujui
                                </span>
                                <span className="font-display text-sm font-bold tabular-nums text-ok-fg sm:text-lg">
                                  {item.qty_approved ?? 0}{' '}
                                  <span className="text-xs font-normal text-muted">
                                    {item.product_unit}
                                  </span>
                                </span>
                              </div>
                            </div>
                          )}
                        </div>

                        {/* Peringatan jika kuantitas di luar batas */}
                        {invalid ? (
                          <p className="mt-2 text-xs font-bold text-crit" role="alert">
                            Kuantitas harus antara 0 sampai {max} {item.product_unit} (stok pusat tersedia).
                          </p>
                        ) : null}
                      </div>
                    )
                  },
                )}
              </div>
            </div>

            {/* Input Catatan Admin & Template Cepat (Hanya tampil saat mode persetujuan, bukan mode penolakan) */}
            {editable && !rejectionMode ? (
              <div className="rounded-xl border border-line bg-surface shadow-xs p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor={`approval-note-${order.id}`}
                    className="text-sm font-bold text-ink-900"
                  >
                    Catatan Admin{' '}
                    {hasAdjustment ? (
                      <span className="text-crit">(Wajib Diisi Karena Kuantitas Disesuaikan)</span>
                    ) : (
                      <span className="font-normal text-muted">(Opsional)</span>
                    )}
                  </label>
                </div>

                {/* Template Cepat */}
                {hasAdjustment ? (
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-medium text-muted">
                      Template cepat:
                    </span>
                    {quickNoteTemplates.map((template) => (
                      <button
                        key={template}
                        type="button"
                        onClick={() => onAdminNoteChange(order.id, template)}
                        className="rounded-md border border-line bg-ink-50 px-2 py-1 text-xs font-medium text-ink-800 transition-colors hover:border-ink-700 hover:bg-surface cursor-pointer"
                      >
                        {template}
                      </button>
                    ))}
                  </div>
                ) : null}

                <textarea
                  id={`approval-note-${order.id}`}
                  rows={3}
                  maxLength={1000}
                  value={currentNote}
                  aria-invalid={noteRequired}
                  onChange={(event) =>
                    onAdminNoteChange(order.id, event.target.value)
                  }
                  className={`mt-2.5 w-full rounded-lg border p-3 text-sm text-ink-900 focus:outline-none focus:ring-1 ${noteRequired
                      ? 'border-crit focus:border-crit focus:ring-crit'
                      : 'border-line focus:border-ink-700 focus:ring-ink-700'
                    }`}
                  placeholder="Contoh: Stok gudang pusat dialokasikan sebagian, sisa akan dikirim batch berikutnya..."
                />
              </div>
            ) : order.admin_note && !rejectionMode ? (
              <div className="rounded-xl border border-line bg-ink-50 p-4 text-sm">
                <p className="text-xs font-bold uppercase tracking-wider text-muted">
                  Catatan Admin
                </p>
                <p className="mt-1.5 font-medium text-ink-900">{order.admin_note}</p>
              </div>
            ) : null}

            {order.status === 'ditolak' && order.rejected_reason ? (
              <div className="rounded-xl border border-crit/30 bg-crit-bg/30 p-4 text-sm">
                <p className="text-xs font-bold uppercase tracking-wider text-crit">
                  Alasan Penolakan
                </p>
                <p className="mt-1.5 font-medium text-ink-900">{order.rejected_reason}</p>
              </div>
            ) : null}

            {/* Form Penolakan Pesanan yang Rapi & Terfokus */}
            {rejectionMode && order.status === 'diproses' ? (
              <div
                ref={rejectionFormRef}
                className="rounded-xl border-2 border-crit/30 bg-crit-bg/25 p-4 sm:p-5 shadow-xs"
              >
                <div className="flex items-start gap-3">
                  <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-crit/15 text-crit">
                    <XCircle className="size-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h4 className="font-display text-base font-bold text-ink-900">
                      Formulir Penolakan Permintaan Restock
                    </h4>
                    <p className="mt-1 text-xs text-ink-700 leading-relaxed">
                      Permintaan restock akan ditolak dan alokasi stok pusat yang sempat direservasi akan dikembalikan ke stok tersedia. Mitra cabang akan menerima notifikasi beserta alasan penolakan ini.
                    </p>
                  </div>
                </div>

                {/* Template Cepat Alasan Penolakan */}
                <div className="mt-4 space-y-1.5">
                  <span className="text-xs font-semibold text-ink-800">
                    Template alasan cepat:
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {quickRejectionTemplates.map((template) => (
                      <button
                        key={template}
                        type="button"
                        onClick={() => setRejectionReason(template)}
                        className="rounded-md border border-crit/25 bg-surface px-2.5 py-1 text-xs font-medium text-ink-800 transition hover:border-crit hover:bg-crit-bg/40 hover:text-crit active:scale-95 cursor-pointer"
                      >
                        {template}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Input Textarea Alasan Penolakan */}
                <div className="mt-3.5 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor={`rejection-reason-${order.id}`}
                      className="text-xs font-bold text-ink-900"
                    >
                      Alasan Penolakan <span className="text-crit">* (Wajib diisi)</span>
                    </label>
                    <span className="text-[11px] tabular-nums text-muted">
                      {rejectionReason.length}/1000
                    </span>
                  </div>
                  <textarea
                    id={`rejection-reason-${order.id}`}
                    rows={3}
                    maxLength={1000}
                    value={rejectionReason}
                    onChange={(event) => setRejectionReason(event.target.value)}
                    className="w-full rounded-lg border border-line bg-surface shadow-xs p-3 text-sm text-ink-900 shadow-2xs placeholder:text-muted focus:border-crit focus:outline-none focus:ring-1 focus:ring-crit"
                    placeholder="Tuliskan alasan penolakan pesanan ini yang dapat dipahami mitra..."
                  />
                  {!rejectionReason.trim() ? (
                    <p className="text-[11px] text-crit">
                      * Alasan penolakan wajib diisi sebelum mengonfirmasi penolakan.
                    </p>
                  ) : null}
                </div>

                {/* Tombol Aksi di Dalam Form */}
                <div className="mt-4 flex flex-col gap-2 border-t border-crit/20 pt-3 sm:flex-row sm:justify-end">
                  <button
                    type="button"
                    onClick={() => setRejectionMode(false)}
                    className="min-h-10 rounded-md border border-line bg-surface px-4 text-xs font-semibold text-ink-700 hover:bg-paper cursor-pointer"
                  >
                    Batal Penolakan
                  </button>
                  <button
                    type="button"
                    disabled={pending || !rejectionReason.trim()}
                    onClick={() =>
                      void runAction(() =>
                        onReject(order.id, rejectionReason.trim()),
                      )
                    }
                    className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-md bg-crit px-4 text-xs font-bold text-white hover:bg-crit/90 shadow-2xs disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                  >
                    {pending ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <XCircle className="size-3.5" />
                    )}
                    <span>Konfirmasi Tolak Permintaan</span>
                  </button>
                </div>
              </div>
            ) : null}

            {totalApproved < 1 && editable && !rejectionMode ? (
              <p className="text-sm font-medium text-crit" role="alert">
                Minimal satu barang harus disetujui.
              </p>
            ) : null}
            {actionError ? (
              <p
                className="rounded-md border border-crit/30 bg-crit-bg/30 p-3 text-sm text-crit-fg"
                role="alert"
              >
                {actionError}
              </p>
            ) : null}

            {/* Box Konfirmasi Kesiapan Pengiriman ke Mitra */}
            {order.status === 'dipacking' && shippingConfirmMode ? (
              <div className="rounded-lg border-2 border-order-pengiriman bg-order-pengiriman-bg/40 p-4 space-y-3">
                <div className="flex items-start gap-3">
                  <div className="grid size-10 shrink-0 place-items-center rounded-lg bg-order-pengiriman text-white shadow-xs">
                    <Truck className="size-5" />
                  </div>
                  <div>
                    <h4 className="font-display font-bold text-ink-900 text-sm sm:text-base">
                      Kirim Sekarang ke {order.partner_name}?
                    </h4>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-line/60">
                  <button
                    type="button"
                    onClick={() => setShippingConfirmMode(false)}
                    className="min-h-10 rounded-md border border-line bg-surface px-4 text-xs font-semibold text-ink-700 hover:bg-paper cursor-pointer"
                  >
                    Tahan dulu (Belum siap)
                  </button>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => void runAction(() => onShip(order.id), true)}
                    className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-md bg-order-pengiriman px-4 text-xs font-bold text-white hover:bg-order-pengiriman/90 shadow-2xs disabled:opacity-50 cursor-pointer"
                  >
                    {pending ? <Loader2 className="size-3.5 animate-spin" /> : <Truck className="size-3.5" />}
                    <span>Ya, Sudah Siap & Kirim Sekarang</span>
                  </button>
                </div>
              </div>
            ) : null}
          </div>

          <div className="shrink-0 flex flex-col gap-2 border-t border-line bg-surface px-4 py-3 sm:flex-row sm:justify-end sm:px-6 sm:py-4">
            {order.status === 'dalam_pengiriman' && order.delivery_code && order.delivery_qr_token ? (
              <button type="button" onClick={() => setPrintOpen(true)} className="min-h-11 rounded-md border border-ume bg-surface px-4 text-sm font-semibold text-ume focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ume">Cetak Resi / Surat Jalan</button>
            ) : null}
            {order.status === 'diproses' && rejectionMode ? (
              <>
                <button
                  type="button"
                  onClick={() => setRejectionMode(false)}
                  className="min-h-11 rounded-md border border-line bg-surface px-4 text-sm font-semibold text-ink-700 hover:bg-paper cursor-pointer"
                >
                  Batal Penolakan
                </button>
                <button
                  type="button"
                  disabled={pending || !rejectionReason.trim()}
                  onClick={() =>
                    void runAction(() =>
                      onReject(order.id, rejectionReason.trim()),
                    )
                  }
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-crit px-5 text-sm font-semibold text-white hover:bg-crit/90 shadow-2xs disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                >
                  {pending ? <Loader2 className="size-4 animate-spin" /> : <XCircle className="size-4" />}
                  <span>Konfirmasi Tolak Permintaan</span>
                </button>
              </>
            ) : null}
            {order.status === 'diproses' && !rejectionMode ? (
              <button
                type="button"
                disabled={pending}
                onClick={() => setRejectionMode(true)}
                className="min-h-11 rounded-md border border-crit/50 px-4 text-sm font-semibold text-crit disabled:opacity-50 cursor-pointer"
              >
                Tolak permintaan
              </button>
            ) : null}
            {order.status === 'diproses' && !rejectionMode ? (
              <button
                type="button"
                disabled={approvalDisabled}
                onClick={() => void runAction(() => onApprove(order), false)}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-ink-700 px-5 text-sm font-semibold text-white hover:bg-ink-900 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer shadow-2xs"
              >
                {pending ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />}
                <span>Setujui Permintaan</span>
              </button>
            ) : null}
            {order.status === 'disetujui' ? (
              <>
                {hasChanges ? (
                  <button
                    type="button"
                    disabled={approvalDisabled}
                    onClick={() =>
                      void runAction(() => onApprove(order), false)
                    }
                    className="min-h-11 rounded-md bg-ink-700 px-4 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                  >
                    Simpan revisi
                  </button>
                ) : null}
                {!shippingConfirmMode ? (
                  <>
                    <Dialog.Close asChild>
                      <button
                        type="button"
                        className="min-h-11 rounded-md border border-line bg-surface px-4 text-sm font-semibold text-ink-700 hover:bg-paper hover:text-ink-900 cursor-pointer"
                      >
                        Siapkan nanti
                      </button>
                    </Dialog.Close>
                    <button
                      type="button"
                      disabled={pending || hasChanges}
                      onClick={() => void runAction(() => onPack(order.id), false)}
                      className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-order-pengiriman px-5 text-sm font-bold text-white hover:bg-order-pengiriman/90 shadow-xs disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                    >
                      <Truck className="size-4" aria-hidden="true" />
                      <span>Mulai packing</span>
                    </button>
                  </>
                ) : null}
              </>
            ) : null}
            {order.status === 'dipacking' && !shippingConfirmMode ? (
              <button type="button" disabled={pending} onClick={() => setShippingConfirmMode(true)} className="inline-flex min-h-11 items-center justify-center rounded-md bg-order-pengiriman px-5 text-sm font-bold text-white disabled:opacity-50">
                Kirim sekarang ke mitra
              </button>
            ) : null}
            {!editable ? (
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="min-h-11 rounded-md border border-line px-4 text-sm font-semibold text-ink-900 hover:bg-paper cursor-pointer"
                >
                  Tutup
                </button>
              </Dialog.Close>
            ) : null}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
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

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-ink-900/50 backdrop-blur-xs animate-in fade-in duration-200" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 flex max-h-[90vh] w-[calc(100%-1rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-xs shadow-2xl focus:outline-none animate-in fade-in zoom-in-95 duration-200 sm:w-[calc(100%-2rem)]">
          <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3.5 sm:px-5">
            <div className="min-w-0">
              <Dialog.Title className="font-display text-base font-bold text-ink-900 sm:text-lg">
                Notifikasi
              </Dialog.Title>
              <Dialog.Description className="mt-0.5 text-xs text-muted sm:text-sm">
                {allAlerts.length > 0
                  ? `${unreadCount} belum dibaca dari ${allAlerts.length} notifikasi terbaru`
                  : 'Permohonan restock, barang diterima, dan peringatan stok kritis.'}
              </Dialog.Description>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {unreadCount > 0 && onReadAll ? (
                <button
                  type="button"
                  disabled={isMarkingAll || marking}
                  onClick={() => onReadAll()}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-line bg-surface px-3 text-xs font-semibold text-ink-900 transition-colors hover:bg-ink-50 disabled:opacity-50 cursor-pointer"
                  title="Tandai semua notifikasi yang belum dibaca menjadi sudah dibaca"
                >
                  {isMarkingAll ? (
                    <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <CheckCheck className="size-3.5 text-ok" aria-hidden="true" />
                  )}
                  <span className="hidden sm:inline">Tandai semua dibaca</span>
                </button>
              ) : null}
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="grid size-11 shrink-0 place-items-center rounded-md text-muted transition-colors hover:bg-ink-100 hover:text-ink-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900 cursor-pointer"
                  aria-label="Tutup notifikasi"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              </Dialog.Close>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3 sm:px-4 sm:py-4">

            {query.isLoading ? <LoadingState label="Memuat notifikasi..." /> : null}
            {query.isError ? (
              <ErrorState
                message={getErrorMessage(query.error)}
                onRetry={() => void query.refetch()}
              />
            ) : null}
            {!query.isLoading && !query.isError && allAlerts.length === 0 ? (
              <EmptyState
                title="Belum ada alert"
                description="Alert dan permohonan baru dari mitra akan muncul di sini."
              />
            ) : null}

            {/* Daftar kartu alert */}
            <div className="space-y-2.5">
              {parsedAlerts.map(({ item, parsed }) => {
                const isUnread = !item.read_at

                return (
                  <article
                    key={item.id}
                    className={`group relative rounded-xl border p-3.5 transition-all duration-200 sm:p-4 ${isUnread
                        ? 'border-line/90 bg-surface shadow-2xs hover:border-ink-300 hover:shadow-xs'
                        : 'border-line/60 bg-surface/60 text-muted hover:border-line hover:bg-surface hover:shadow-2xs'
                      }`}
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      {/* Bagian Kiri: Ikon Visual + Teks Notifikasi */}
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <div className="mt-0.5 shrink-0">
                          {parsed.type === 'new_order' ? (
                            <span className="grid size-9 place-items-center rounded-lg border border-amber-200/80 bg-amber-50 text-amber-600 shadow-2xs">
                              <Clock className="size-4" aria-hidden="true" />
                            </span>
                          ) : parsed.type === 'receipt_missing_proof' ? (
                            <span className="grid size-9 place-items-center rounded-lg border border-warn/30 bg-warn-bg text-warn-fg">
                              <AlertTriangle className="size-4" aria-hidden="true" />
                            </span>
                          ) : parsed.type === 'order_received' || parsed.type === 'receipt_proof_uploaded' ? (
                            <span className="grid size-9 place-items-center rounded-lg border border-emerald-200/80 bg-emerald-50 text-emerald-600 shadow-2xs">
                              <CheckCircle2 className="size-4" aria-hidden="true" />
                            </span>
                          ) : parsed.type === 'low_stock' ? (
                            <span className="grid size-9 place-items-center rounded-lg border border-rose-200/80 bg-rose-50 text-rose-600 shadow-2xs">
                              <AlertOctagon className="size-4" aria-hidden="true" />
                            </span>
                          ) : (
                            <span className="grid size-9 place-items-center rounded-lg border border-line bg-ink-50 text-ink-600 shadow-2xs">
                              <Bell className="size-4" aria-hidden="true" />
                            </span>
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <h3 className="text-sm font-bold leading-snug text-ink-900 transition-colors group-hover:text-ink-950">
                              {parsed.title}
                            </h3>

                            <span
                              className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${parsed.typeBadgeColor}`}
                            >
                              {parsed.typeLabel}
                            </span>

                            {isUnread ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-ume/10 px-2 py-0.5 text-[10px] font-bold text-ume">
                                <span className="size-1.5 animate-pulse rounded-full bg-ume" />
                                Baru
                              </span>
                            ) : null}
                          </div>

                          <p className="mt-1 text-xs font-normal leading-relaxed text-ink-700">
                            {parsed.body}
                          </p>

                          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                            {parsed.partnerName ? (
                              <span className="inline-flex items-center gap-1 rounded-md border border-line/70 bg-paper px-2.5 py-0.5 text-[11px] font-semibold text-ink-800">
                                <Store className="size-3 text-muted" aria-hidden="true" />
                                <span>Cabang: {parsed.partnerName}</span>
                              </span>
                            ) : null}

                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted">
                              <Clock className="size-3 text-muted" aria-hidden="true" />
                              <span>{formatDetailedDateTime(item.created_at)}</span>
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Bagian Kanan: Tombol Aksi */}
                      <div className="flex w-full shrink-0 items-center justify-between gap-2 self-start border-t border-line/60 pt-2.5 sm:w-auto sm:self-center sm:justify-end sm:border-t-0 sm:pt-0">
                        {isUnread ? (
                          <button
                            type="button"
                            disabled={marking}
                            onClick={() => onRead(item.id)}
                            className="inline-flex min-h-11 items-center gap-1 rounded-md border border-line/80 bg-surface px-2.5 text-xs font-semibold text-muted transition-colors hover:bg-paper hover:text-ink-900 disabled:opacity-40 cursor-pointer"
                            title="Tandai sudah dibaca"
                          >
                            <Check className="size-3.5 text-ok" aria-hidden="true" />
                            <span>Tandai dibaca</span>
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-muted">
                            <Check className="size-3 text-ok/70" aria-hidden="true" />
                            <span>Sudah dibaca</span>
                          </span>
                        )}

                        {parsed.type === 'new_order' ? (
                          <button
                            type="button"
                            onClick={() => {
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
                            }}
                            className="inline-flex min-h-11 items-center gap-1.5 rounded-md bg-ink-900 px-3.5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-ink-700 focus-visible:outline-2 focus-visible:outline-ink-700 cursor-pointer"
                          >
                            <ClipboardCheck className="size-3.5 text-emerald-400" aria-hidden="true" />
                            <span>Detail Pesan</span>
                            <ChevronRight className="size-3.5 opacity-60" aria-hidden="true" />
                          </button>
                        ) : parsed.type === 'order_received' || parsed.type === 'receipt_missing_proof' || parsed.type === 'receipt_proof_uploaded' ? (
                          <button
                            type="button"
                            onClick={() =>
                              closeThen(() => onViewOrderDetail(parsed.relatedOrderId ?? '', 'selesai'))
                            }
                            className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-line bg-paper px-3 text-xs font-semibold text-ink-900 transition-colors hover:bg-ink-100 cursor-pointer"
                          >
                            <ClipboardCheck className="size-3.5 text-muted" aria-hidden="true" />
                            <span>{parsed.type === 'receipt_missing_proof' ? 'Minta Bukti' : 'Detail Pesan'}</span>
                            <ChevronRight className="size-3.5 opacity-60" aria-hidden="true" />
                          </button>
                        ) : parsed.type === 'low_stock' ? (
                          <button
                            type="button"
                            onClick={() =>
                              closeThen(() => onNavigateToStock(parsed.partnerName || undefined))
                            }
                            className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-line bg-paper px-3 text-xs font-semibold text-ink-900 transition-colors hover:bg-ink-100 cursor-pointer"
                          >
                            <Boxes className="size-3.5 text-muted" aria-hidden="true" />
                            <span>Periksa Stok</span>
                            <ChevronRight className="size-3.5 opacity-60" aria-hidden="true" />
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </article>
                )
              })}
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
