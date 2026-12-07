import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Dialog } from 'radix-ui'
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  ImagePlus,
  History,
  Loader2,
  LogOut,
  MessageSquare,
  Minus,
  PackagePlus,
  Plus,
  Save,
  Search,
  Store,
  TrendingUp,
  Truck,
  UserRound,
  Wallet,
  X,
} from 'lucide-react'
import { ORDER_STATUS_LABEL, getStockStatus, type OrderStatus } from '@daisuki/shared'
import { toast } from 'sonner'
import {
  MitraButton,
  MitraSectionHeader,
  MitraStatusChip,
  MITRA_TINT_BG,
  getMitraProductTint,
  type MitraStatusTone,
} from '@/components/mitra/ui'
import {
  EmptyState, ErrorState,  LoadingState,
} from '@/components/inventory/query-state'
import { RegionPicker, emptyRegion } from '@/components/inventory/region-picker'
import { DeliveryScannerModal } from '@/components/inventory/delivery-scanner-modal'
import { MitraChatRoom } from '@/components/inventory/mitra-chat-room'
import {
  MitraProductTour,
  type MitraTab,
} from '@/components/inventory/mitra-product-tour'
import {
  BatchDetailModal,
  type StockLogBatch,
} from '@/components/inventory/batch-detail-modal'
import {
  StaleBadge,
} from '@/components/inventory/status-badge'
import {
  getStocks,
  getStockRecalls,
  markStockRecallReady,
  getOrders,
  getProducts,
  getStockLogs,
  reportDailyStock,
  createOrder as apiCreateOrder,
  confirmOrderReceipt,
  updateOrder as apiUpdateOrder,
  cancelOrder as apiCancelOrder,
  uploadReceiptProof as apiUploadReceiptProof,
  updateProfile,
  resolveImageUrl,
  type StockRecall,
} from '@/lib/api'
import { useInventoryEvents } from '@/lib/inventory-events'
import { useAuth, type User } from '@/lib/auth'
import type { MitraTour } from '@/lib/api/assistant'
import { getFinanceSummary, type FinanceSummary } from '@/lib/api/orders'
import type { Order, Product, StockItem, StockLog } from '@/lib/inventory-types'
import {
  detectOrderStatusTransition,
  pickDefaultOrderStatusFilter,
  type MitraOrderStatusFilter,
  type OrderTrackingRedirect,
} from '@/lib/mitra-order-tracking'
import {
  formatRecallDateTimeLabel,
  formatRecallScheduleLabel,
  selectFullWarehouseRecallAlert,
} from '@/lib/recall-helpers'
import { compressPhotoToJpegDataUrl } from '@/lib/image-compress'

export const Route = createFileRoute('/mitra')({
  validateSearch: (search: Record<string, unknown>) => ({ chat: typeof search.chat === 'string' && /^[0-9a-f-]{36}$/i.test(search.chat) ? search.chat : undefined }),
  component: MitraPortal,
})

type PortalTab = MitraTab | 'chat'

type DraftOrderItem = { product_id: string; qty: string }

const PRODUCT_IMAGE_BY_NAME: Record<string, string> = {
  'seblak jadul instan': '/seblak.jpeg',
  'makaroni daun jeruk': '/makaroni%20pedas.jpeg',
  'keripik pisang rasa coklat': '/keripik%20pisang%20coklat.jpeg',
  'basreng daun jeruk': '/basreng%20daun%20jeruk.jpeg',
}

/** Mengembalikan path foto resmi produk dari folder public berdasarkan nama produk. */
function getProductImageUrl(productName: string): string | null {
  return PRODUCT_IMAGE_BY_NAME[productName.trim().toLowerCase()] ?? null
}

/** Hook visual count-up halus untuk angka statistik (menghormati prefers-reduced-motion). */
function useCountUp(target: number, durationMs = 450): number {
  const [displayValue, setDisplayValue] = useState(target)
  const prevRef = useRef(target)

  useEffect(() => {
    if (typeof window === 'undefined') {
      setDisplayValue(target)
      prevRef.current = target
      return
    }
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduced || prevRef.current === target) {
      setDisplayValue(target)
      prevRef.current = target
      return
    }
    const startVal = prevRef.current
    const startTime = performance.now()
    let rafId = 0

    const step = (now: number) => {
      const progress = Math.min(1, (now - startTime) / durationMs)
      const eased = 1 - (1 - progress) ** 3
      setDisplayValue(Math.round(startVal + (target - startVal) * eased))
      if (progress < 1) {
        rafId = window.requestAnimationFrame(step)
      } else {
        prevRef.current = target
      }
    }
    rafId = window.requestAnimationFrame(step)
    return () => window.cancelAnimationFrame(rafId)
  }, [target, durationMs])

  return displayValue
}

function stockStatusToMitraTone(status: 'aman' | 'waspada' | 'kritis'): MitraStatusTone {
  if (status === 'kritis') return 'habis'
  if (status === 'waspada') return 'menipis'
  return 'aman'
}

function stockStatusLabel(status: 'aman' | 'waspada' | 'kritis'): string {
  if (status === 'kritis') return 'Kritis'
  if (status === 'waspada') return 'Waspada'
  return 'Aman'
}

function validOrderQuantity(qty: string): boolean {
  const value = Number(qty)
  return (
    /^\d+$/.test(qty) &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= 2_147_483_647
  )
}

const tabItems: Array<{
  id: PortalTab
  label: string
  Icon: typeof Store
}> = [
  { id: 'stocks', label: 'Stok saya', Icon: Store },
  { id: 'order', label: 'Pesan', Icon: PackagePlus },
  { id: 'history', label: 'Lacak', Icon: Truck },
  { id: 'logs', label: 'Log Stok', Icon: History },
  { id: 'profile', label: 'Profil', Icon: UserRound },
  { id: 'chat', label: 'Chat AI', Icon: MessageSquare },
]

function errorMessage(error: unknown) {
  if (error instanceof Error) {
    const msg = error.message.trim()
    if (msg && msg !== '[object Object]') return msg
  }
  return 'Periksa koneksi anda, lalu coba lagi'
}

function MitraPortal() {
  const {
    user,
    logout,
    refreshUser,
    isLoading: authLoading,
  } = useAuth()
  const refreshUserRef = useRef(refreshUser)
  refreshUserRef.current = refreshUser
  const navigate = useNavigate()
  const { chat } = Route.useSearch()
  const queryClient = useQueryClient()
  useInventoryEvents(user?.role === 'mitra', 'mitra')
  const [activeTab, setActiveTab] = useState<PortalTab>(chat ? 'chat' : 'stocks')
  const [lastChatId, setLastChatId] = useState<string | null>(chat ?? null)
  useEffect(() => { if (chat) { setActiveTab('chat'); setLastChatId(chat) } }, [chat])
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null)
  const activeIndex = Math.max(
    0,
    tabItems.findIndex((item) => item.id === activeTab),
  )
  const [activeTour, setActiveTour] = useState<MitraTour | null>(null)
  const [deliveryTourStep, setDeliveryTourStep] = useState(-1)
  const [editedStocks, setEditedStocks] = useState<Partial<Record<string, number>>>({})
  const previousStockQtyRef = useRef<Partial<Record<string, number>>>({})
  const [orderItems, setOrderItems] = useState<DraftOrderItem[]>([])
  const [skippedProductIds, setSkippedProductIds] = useState<Set<string>>(
    () => new Set(),
  )
  const [orderNote, setOrderNote] = useState('')

  const openTab = useCallback((nextTab: PortalTab) => {
    setActiveTab(nextTab)
    setHoveredIndex(null)
    if (nextTab === 'chat') {
      const existingChatId = chat ?? lastChatId
      if (existingChatId) {
        void navigate({ to: '/mitra', search: { chat: existingChatId } })
      }
    } else if (chat) {
      void navigate({ to: '/mitra', search: { chat: undefined } })
    }
    if (nextTab === 'profile') {
      void refreshUserRef
        .current()
        .catch(() => toast.error('Profil terbaru belum dapat dimuat'))
    }
  }, [chat, lastChatId, navigate])

  const closeTour = useCallback(() => {
    setActiveTour(null)
    setDeliveryTourStep(-1)
  }, [])

  useEffect(() => {
    if (!authLoading && (!user || user.role !== 'mitra')) {
      void navigate({ to: '/login' })
    }
  }, [authLoading, navigate, user])

  const stocksQuery = useQuery<StockItem[]>({
    queryKey: ['mitra-stocks'],
    queryFn: () => getStocks(),
    enabled: user?.role === 'mitra',
    refetchOnWindowFocus: true,
  })
  const financeQuery = useQuery<FinanceSummary>({
    queryKey: ['mitra-finance-summary'], queryFn: getFinanceSummary,
    enabled: user?.role === 'mitra' && activeTab === 'stocks', staleTime: 60_000,
  })

  const ordersQuery = useQuery<Order[]>({
    queryKey: ['mitra-orders'],
    queryFn: () => getOrders(),
    enabled: user?.role === 'mitra',
    staleTime: Infinity,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  })

  const centralProductsQuery = useQuery<Product[]>({
    queryKey: ['central-products'],
    queryFn: () => getProducts(),
    enabled: user?.role === 'mitra',
  })

  const logsQuery = useQuery<StockLog[]>({
    queryKey: ['mitra-stock-logs'],
    queryFn: () => getStockLogs(),
    enabled: user?.role === 'mitra',
  })

  const recallsQuery = useQuery<StockRecall[]>({
    queryKey: ['mitra-stock-recalls'],
    queryFn: () => getStockRecalls(),
    enabled: user?.role === 'mitra',
    refetchOnWindowFocus: true,
  })
  const pendingRecalls = useMemo(
    () => (recallsQuery.data ?? []).filter((recall) => recall.status === 'pending'),
    [recallsQuery.data],
  )
  const [dismissedFullRecallKey, setDismissedFullRecallKey] = useState<string | null>(null)
  const [manualRecallModalOpen, setManualRecallModalOpen] = useState(false)
  const fullRecallAlert = useMemo(
    () => selectFullWarehouseRecallAlert(recallsQuery.data ?? [], stocksQuery.data ?? []),
    [recallsQuery.data, stocksQuery.data],
  )
  const isFullRecallAutoOpen =
    Boolean(fullRecallAlert) && dismissedFullRecallKey !== fullRecallAlert?.key

  const pendingRecallSummary = useMemo(() => {
    const mergedMap = new Map<string, { product_id: string; product_name: string; quantity: number }>()
    for (const recall of pendingRecalls) {
      for (const item of recall.items) {
        if (item.quantity <= 0) continue
        const existing = mergedMap.get(item.product_id)
        if (!existing) mergedMap.set(item.product_id, { ...item })
        else existing.quantity += item.quantity
      }
    }
    const items = Array.from(mergedMap.values())
    const totalQty = items.reduce((sum, item) => sum + item.quantity, 0)
    const reasons = Array.from(
      new Set(pendingRecalls.map((recall) => recall.reason.trim()).filter(Boolean)),
    )
    const allReady =
      pendingRecalls.length > 0 && pendingRecalls.every((recall) => Boolean(recall.mitra_ready_at))
    const totalProductCount = stocksQuery.data?.length ?? 4
    const isFullScope = items.length >= totalProductCount && totalProductCount > 0
    return {
      items,
      totalQty,
      reasons,
      allReady,
      isFullScope,
      latestDateIso: pendingRecalls[0]?.created_at ?? '',
    }
  }, [pendingRecalls, stocksQuery.data?.length])

  const recallModalData = useMemo(() => {
    if (isFullRecallAutoOpen && fullRecallAlert) {
      return {
        ...fullRecallAlert,
        isFullScope: true,
      }
    }
    if (manualRecallModalOpen && pendingRecalls.length > 0) {
      return {
        key: `manual:${pendingRecalls.map((r) => r.id).join(',')}`,
        status: 'pending' as const,
        totalQty: pendingRecallSummary.totalQty,
        latestDateIso: pendingRecallSummary.latestDateIso,
        reasons: pendingRecallSummary.reasons,
        items: pendingRecallSummary.items,
        isFullScope: pendingRecallSummary.isFullScope,
      }
    }
    return null
  }, [
    fullRecallAlert,
    isFullRecallAutoOpen,
    manualRecallModalOpen,
    pendingRecallSummary,
    pendingRecalls,
  ])

  const isRecallModalOpen = Boolean(recallModalData)

  const markRecallReadyMutation = useMutation({
    mutationFn: ({
      recallId,
      note,
      photo_data_url,
    }: {
      recallId: string
      note?: string
      photo_data_url?: string
    }) => markStockRecallReady(recallId, { note, photo_data_url }),
    onSuccess: () => {
      toast.success('Konfirmasi barang siap dijemput dikirim ke Admin Pusat')
      void queryClient.invalidateQueries({ queryKey: ['mitra-stock-recalls'] })
    },
    onError: (err) => {
      toast.error(
        err instanceof Error
          ? err.message
          : 'Gagal mengirim konfirmasi siap dijemput.',
      )
    },
  })


  const previousOrderStatusesRef = useRef<Map<string, OrderStatus> | null>(null)
  const consumedRedirectNonceRef = useRef(0)
  const [orderTrackRedirect, setOrderTrackRedirect] =
    useState<OrderTrackingRedirect | null>(null)

  useEffect(() => {
    const orders = ordersQuery.data
    if (!orders) return

    const nextMap = new Map(orders.map((order) => [order.id, order.status]))
    const prevMap = previousOrderStatusesRef.current
    previousOrderStatusesRef.current = nextMap

    if (!prevMap) return

    const transition = detectOrderStatusTransition(prevMap, orders)
    if (!transition) return

    setOrderTrackRedirect((current) => ({
      ...transition,
      nonce: (current?.nonce ?? 0) + 1,
    }))

    if (transition.kind === 'updated' && transition.status !== 'semua') {
      toast.info(`Pesanan ${transition.orderNo}: ${ORDER_STATUS_LABEL[transition.status]}`)
    }
  }, [ordersQuery.data])

  const ackOrderTrackRedirect = useCallback((nonce: number) => {
    consumedRedirectNonceRef.current = nonce
  }, [])

  const trackingNotificationCount = useMemo(
    () =>
      (ordersQuery.data ?? []).filter(
        (order) =>
          order.status === 'diproses' ||
          order.status === 'ditunda' ||
          order.status === 'disetujui' ||
          order.status === 'dipacking' ||
          order.status === 'dalam_pengiriman' ||
          (order.status === 'selesai' &&
            Boolean(order.receipt_proof_requested_at) &&
            !order.receipt_photo_present),
      ).length,
    [ordersQuery.data],
  )

  useEffect(() => {
    if (!stocksQuery.data) return
    const previousStockQty = previousStockQtyRef.current
    setEditedStocks((current) =>
      Object.fromEntries(
        stocksQuery.data.map((stock) => {
          const editedQty = current[stock.product_id]
          const previousQty = previousStockQty[stock.product_id]
          return [
            stock.product_id,
            previousQty !== undefined &&
            editedQty !== undefined &&
            editedQty !== previousQty
              ? Math.min(editedQty, stock.current_qty)
              : stock.current_qty,
          ]
        }),
      ),
    )
    previousStockQtyRef.current = Object.fromEntries(
      stocksQuery.data.map((stock) => [stock.product_id, stock.current_qty]),
    )
  }, [stocksQuery.data])

  const changedStocks = useMemo(
    () =>
      (stocksQuery.data ?? []).filter(
        (stock) =>
          editedStocks[stock.product_id] !== undefined &&
          editedStocks[stock.product_id] !== stock.current_qty,
      ),
    [editedStocks, stocksQuery.data],
  )

  const updateStocks = useMutation({
    mutationFn: async () => {
      return reportDailyStock({
        items: changedStocks.map((stock) => ({
          product_id: stock.product_id,
          current_qty: editedStocks[stock.product_id] ?? stock.current_qty,
        })),
      })
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['mitra-stocks'] }),
        queryClient.invalidateQueries({ queryKey: ['mitra-stock-logs'] }),
        queryClient.invalidateQueries({ queryKey: ['mitra-finance-summary'] }),
      ])
      toast.success('Stok tersimpan')
    },
    onError: (error: unknown) => {
      toast.error(errorMessage(error))
      void queryClient.invalidateQueries({ queryKey: ['mitra-stocks'] })
    },
  })

  const createOrder = useMutation({
    mutationFn: async () => {
      return apiCreateOrder({
        note: orderNote.trim() || undefined,
        allow_backorder: true,
        items: orderItems.map((item) => ({
          product_id: item.product_id,
          qty_requested: Number(item.qty),
        })),
      })
    },
    onSuccess: async () => {
      toast.success('Restock diajukan')
      setOrderItems([])
      setSkippedProductIds(new Set())
      setOrderNote('')
      setActiveTab('history')
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['mitra-orders'] }),
        queryClient.invalidateQueries({ queryKey: ['central-products'] }),
      ])
    },
    onError: (error: unknown) => {
      toast.error(errorMessage(error))
      void queryClient.invalidateQueries({ queryKey: ['central-products'] })
    },
  })

  const verifyDelivery = useMutation({
    mutationFn: async ({
      orderId,
      code,
    }: {
      orderId: string
      code: string
    }) => {
      return confirmOrderReceipt(orderId, code)
    },
    onSuccess: async () => {
      toast.success('Barang diterima dan stok ditambahkan')
      setActiveTab('stocks')
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['mitra-orders'] }),
        queryClient.invalidateQueries({ queryKey: ['mitra-stocks'] }),
        queryClient.invalidateQueries({ queryKey: ['mitra-stock-logs'] }),
      ])
    },
    onError: (error: unknown) => toast.error(errorMessage(error)),
  })

  const editOrder = useMutation({
    mutationFn: async ({
      orderId,
      note,
      items,
    }: {
      orderId: string
      note: string
      items: Array<{ product_id: string; qty_requested: number }>
    }) => {
      return apiUpdateOrder(orderId, { note, items })
    },
    onSuccess: async () => {
      toast.success('Pesanan diperbarui')
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['mitra-orders'] }),
        queryClient.invalidateQueries({ queryKey: ['central-products'] }),
      ])
    },
    onError: (error: unknown) => toast.error(errorMessage(error)),
  })

  const cancelOrder = useMutation({
    mutationFn: async (orderId: string) => {
      return apiCancelOrder(orderId)
    },
    onSuccess: async () => {
      toast.success('Pesanan dibatalkan')
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['mitra-orders'] }),
        queryClient.invalidateQueries({ queryKey: ['central-products'] }),
      ])
    },
    onError: (error: unknown) => toast.error(errorMessage(error)),
  })

  const uploadReceiptProof = useMutation({
    mutationFn: async ({
      orderId,
      photo,
    }: {
      orderId: string
      photo: string
    }) => {
      return apiUploadReceiptProof(orderId, photo)
    },
    onSuccess: async () => {
      toast.success('Foto bukti berhasil dikirim ke admin pusat')
      await queryClient.invalidateQueries({ queryKey: ['mitra-orders'] })
    },
    onError: (error: unknown) => toast.error(errorMessage(error)),
  })

  function setStockQty(stock: StockItem, qty: number) {
    setEditedStocks((current) => ({
      ...current,
      [stock.product_id]: Math.min(stock.current_qty, Math.max(0, qty)),
    }))
  }

  function addOrderItem(stock: StockItem) {
    setOrderItems((current) => {
      const existing = current.find(
        (item) => item.product_id === stock.product_id,
      )
      if (existing) return current
      return [
        ...current,
        {
          product_id: stock.product_id,
          qty: '',
        },
      ]
    })
  }

  function setOrderQty(productId: string, qty: string) {
    if (!/^\d*$/.test(qty)) return
    setOrderItems((current) =>
      current.map((item) =>
        item.product_id === productId ? { ...item, qty } : item,
      ),
    )
  }

  function setOrderSkipped(productId: string, skipped: boolean) {
    setSkippedProductIds((current) => {
      const next = new Set(current)
      if (skipped) next.add(productId)
      else next.delete(productId)
      return next
    })
    if (skipped) {
      setOrderItems((current) =>
        current.filter((item) => item.product_id !== productId),
      )
    }
  }

  function handleLogout() {
    void logout()
      .then(() => navigate({ to: '/login' }))
      .catch((error) => toast.error(errorMessage(error)))
  }

  if (authLoading || !user || user.role !== 'mitra') {
    return (
      <main className="mitra-shell grid min-h-screen place-items-center">
        <div className="mitra-shell-blob-top" aria-hidden="true" />
        <div className="mitra-shell-blob-bottom" aria-hidden="true" />
        <p className="text-sm font-medium text-[var(--mitra-ink-muted)]" role="status">
          Memeriksa akses mitra...
        </p>
      </main>
    )
  }

  return (
    <div
      className={`dashboard-page mitra-shell ${
        activeTab === 'chat'
          ? 'flex h-dvh flex-col overflow-hidden'
          : activeTab === 'order'
            ? 'min-h-screen pb-[calc(5.75rem+env(safe-area-inset-bottom))] lg:pb-8'
            : 'min-h-screen pb-[calc(6rem+env(safe-area-inset-bottom))] lg:pb-8'
      }`}
    >
      <main
        className={
          activeTab === 'chat'
            ? 'flex min-h-0 w-full flex-1 flex-col overflow-hidden p-0 pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:pr-0 lg:pb-0'
            : activeTab === 'stocks'
              ? 'mx-auto max-w-[1080px] px-4 pb-6 sm:px-6 sm:pb-8 lg:pr-28'
              : activeTab === 'order'
                ? 'mx-auto max-w-[1080px] px-4 pt-4 pb-2 sm:px-6 sm:pt-6 sm:pb-4 lg:pr-28'
                : 'mx-auto max-w-[1080px] px-4 py-6 sm:px-6 sm:py-8 lg:pr-28'
        }
      >
        {activeTab === 'stocks' && financeQuery.data ? (
          <MitraIncomeHero
            salesToday={Number(financeQuery.data.sales_estimate_today)}
            outflowToday={financeQuery.data.stock_outflow_units_today}
            salesWeek={Number(financeQuery.data.sales_estimate_current_week)}
            outflowWeek={financeQuery.data.stock_outflow_units_current_week}
            currentWeek={financeQuery.data.current_week}
            weekStartDay={Number(financeQuery.data.current_week_start_date.slice(8))}
            weekEndDay={Number(financeQuery.data.current_week_end_date.slice(8))}
            monthLabel={financeQuery.data.current_month_label}
          />
        ) : null}

        <div key={activeTab === 'chat' ? 'chat' : activeTab} className={activeTab === 'chat' ? '' : 'mitra-fade-up'}>
        {activeTab !== 'chat' && pendingRecalls.length > 0 ? (
          <section
            role="alert"
            aria-labelledby="mitra-recall-alert-title"
            className={`${activeTab === 'stocks' && financeQuery.data ? 'relative z-20 -mt-7 mb-6' : 'mb-4'} overflow-hidden rounded-[22px] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] px-3.5 py-3 shadow-[var(--mitra-shadow-card)] sm:px-4 sm:py-3.5`}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-[var(--mitra-status-crit-bg)] text-[var(--mitra-status-crit-fg)]">
                  <AlertTriangle className="size-5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                    <h2
                      id="mitra-recall-alert-title"
                      className="truncate font-[family-name:var(--font-display)] text-sm font-bold tracking-tight text-[var(--mitra-ink)] sm:text-base"
                    >
                      Stok Ditarik Admin
                    </h2>
                    <span
                      className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        pendingRecallSummary.allReady
                          ? 'bg-[var(--mitra-status-ok-bg)] text-[var(--mitra-status-ok-fg)]'
                          : 'bg-[var(--mitra-status-warn-bg)] text-[var(--mitra-status-warn-fg)]'
                      }`}
                    >
                      {pendingRecallSummary.allReady ? (
                        <CheckCircle2 className="size-3" aria-hidden="true" />
                      ) : (
                        <Truck className="size-3" aria-hidden="true" />
                      )}
                      {pendingRecallSummary.allReady ? 'Siap dijemput' : 'Menunggu jemput'}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-xs text-[var(--mitra-ink-muted)]">
                    <strong className="num font-semibold text-[var(--mitra-status-crit-fg)]">
                      {pendingRecallSummary.totalQty.toLocaleString('id-ID')} pcs
                    </strong>{' '}
                    · {pendingRecallSummary.items.length} produk dinolkan ke 0
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setManualRecallModalOpen(true)}
                className="inline-flex min-h-10 shrink-0 items-center gap-1 rounded-full bg-[var(--mitra-ink)] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[var(--mitra-ink)]/90 cursor-pointer"
              >
                <span>Detail</span>
                <ChevronRight className="size-3.5" aria-hidden="true" />
              </button>
            </div>
          </section>
        ) : null}
        {activeTab === 'stocks' ? (
          <StocksPanel
            query={stocksQuery}
            centralProductsQuery={centralProductsQuery}
            editedStocks={editedStocks}
            changedIds={new Set(changedStocks.map((stock) => stock.product_id))}
            onQtyChange={setStockQty}
            onSave={() => updateStocks.mutate()}
            isSaving={updateStocks.isPending}
            onOpenLogs={() => setActiveTab('logs')}
            hasHero={Boolean(financeQuery.data) && pendingRecalls.length === 0}
          />
        ) : null}
        </div>

        {activeTab === 'order' ? (
          <OrderForm
            stocksQuery={stocksQuery}
            centralProducts={centralProductsQuery.data ?? []}
            orderItems={orderItems}
            skippedProductIds={skippedProductIds}
            note={orderNote}
            onNoteChange={setOrderNote}
            onAdd={addOrderItem}
            onRemove={(productId) =>
              setOrderItems((current) =>
                current.filter((item) => item.product_id !== productId),
              )
            }
            onQtyChange={setOrderQty}
            onSkipChange={setOrderSkipped}
            onSubmit={() => createOrder.mutate()}
            isSubmitting={createOrder.isPending}
          />
        ) : null}

        {activeTab === 'history' ? (
          <OrderHistory
            query={ordersQuery}
            availableProducts={centralProductsQuery.data ?? []}
            deliveryTourStep={deliveryTourStep}
            trackRedirect={orderTrackRedirect}
            hasPendingTrackRedirect={
              orderTrackRedirect !== null &&
              orderTrackRedirect.nonce !== consumedRedirectNonceRef.current
            }
            onAckTrackRedirect={ackOrderTrackRedirect}
            onOpenOrder={() => setActiveTab('order')}
            onVerify={(orderId, code) =>
              verifyDelivery.mutateAsync({ orderId, code })
            }
            confirming={verifyDelivery.isPending}
            onEdit={(orderId, note, items) =>
              editOrder.mutateAsync({ orderId, note, items })
            }
            onCancel={(orderId) => cancelOrder.mutateAsync(orderId)}
            editing={editOrder.isPending}
            cancelling={cancelOrder.isPending}
            onUploadProof={(orderId, photo) =>
              uploadReceiptProof.mutateAsync({ orderId, photo })
            }
            uploadingProof={uploadReceiptProof.isPending}
          />
        ) : null}

        {activeTab === 'logs' ? (
          <MitraLogsPanel
            query={logsQuery}
            partnerName={user.partner_name ?? 'Mitra Cabang'}
          />
        ) : null}

        {activeTab === 'profile' ? (
          <ProfilePanel
            user={user}
            onLogout={handleLogout}
          />
        ) : null}
        {activeTab === 'chat' ? (
          <MitraChatRoom
            sessionId={chat ?? null}
            partnerName={user.partner_name}
            onSelectSession={(id) => {
              setLastChatId(id)
              void navigate({ to: '/mitra', search: { chat: id } })
            }}
            onSessionStarted={(id) => {
              setLastChatId(id)
              void navigate({ to: '/mitra', search: { chat: id }, replace: true })
            }}
            onNewSession={() => {
              setLastChatId(null)
              void navigate({ to: '/mitra', search: { chat: undefined }, replace: true })
            }}
            onStartTour={setActiveTour}
            onQuickNav={(action) => {
              if (action.target === 'restock') setActiveTab('order')
              else if (action.target === 'delivery') setActiveTab('history')
              else if (action.target === 'stock_report') setActiveTab('stocks')
              else if (action.target === 'logs') setActiveTab('logs')
              else if (action.target === 'profile') setActiveTab('profile')
            }}
            onApplyRestockDraft={(draft) => {
              const available = stocksQuery.data ?? []
              const nextItems: DraftOrderItem[] = []
              for (const item of draft.items) {
                const needle = item.product_name.trim().toLowerCase()
                const matched = available.find(
                  (stock) =>
                    stock.product_name.toLowerCase() === needle ||
                    stock.product_name.toLowerCase().includes(needle) ||
                    needle.includes(stock.product_name.toLowerCase().split(' ')[0] ?? ''),
                )
                if (matched && Number(item.qty) > 0) {
                  nextItems.push({
                    product_id: matched.product_id,
                    qty: String(Math.round(Number(item.qty))),
                  })
                }
              }
              if (nextItems.length > 0) {
                setOrderItems(nextItems)
                if (draft.note) setOrderNote(draft.note)
                setActiveTab('order')
                toast.success('Draft restock dimasukkan ke form pesan')
              } else {
                setActiveTab('order')
              }
            }}
          />
        ) : null}
      </main>

      {activeTour ? (
        <MitraProductTour
          key={activeTour}
          tour={activeTour}
          onClose={closeTour}
          onTabChange={(tab) => openTab(tab)}
          onDeliveryStepChange={setDeliveryTourStep}
        />
      ) : null}

      <Dialog.Root
        open={isRecallModalOpen}
        onOpenChange={(open) => {
          if (!open) {
            setManualRecallModalOpen(false)
            if (isFullRecallAutoOpen && fullRecallAlert) {
              setDismissedFullRecallKey(fullRecallAlert.key)
            }
          }
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px]" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 flex max-h-[88dvh] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[28px] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] shadow-2xl focus:outline-none">
            {recallModalData ? (
              <>
                <div className="px-5 pt-5 pb-3.5 sm:px-6 sm:pt-6 sm:pb-4">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-[var(--mitra-status-crit-bg)] text-[var(--mitra-status-crit-fg)]">
                      <AlertTriangle className="size-5" aria-hidden="true" />
                    </div>
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
                        recallModalData.status === 'pending'
                          ? pendingRecallSummary.allReady
                            ? 'bg-[var(--mitra-status-ok-bg)] text-[var(--mitra-status-ok-fg)]'
                            : 'bg-[var(--mitra-status-warn-bg)] text-[var(--mitra-status-warn-fg)]'
                          : 'bg-[var(--mitra-status-crit-bg)] text-[var(--mitra-status-crit-fg)]'
                      }`}
                    >
                      {recallModalData.status === 'pending' && pendingRecallSummary.allReady ? (
                        <CheckCircle2 className="size-3.5" aria-hidden="true" />
                      ) : (
                        <Truck className="size-3.5" aria-hidden="true" />
                      )}
                      {recallModalData.status === 'pending'
                        ? pendingRecallSummary.allReady
                          ? 'Barang siap dijemput'
                          : 'Menunggu penjemputan'
                        : 'Sudah dijemput'}
                    </span>
                  </div>

                  <Dialog.Title className="mt-3.5 font-[family-name:var(--font-display)] text-lg font-bold tracking-tight text-[var(--mitra-ink)] sm:text-xl">
                    {recallModalData.status === 'pending'
                      ? recallModalData.isFullScope
                        ? 'Seluruh Stok Gudang Sedang Ditarik'
                        : 'Detail Penarikan Stok Cabang'
                      : 'Seluruh Stok Gudang Telah Ditarik'}
                  </Dialog.Title>
                  <Dialog.Description className="mt-1 text-xs leading-relaxed text-[var(--mitra-ink-muted)] sm:text-sm">
                    {recallModalData.status === 'pending'
                      ? 'Stok produk berikut telah dinolkan oleh Admin Pusat. Siapkan barang fisik untuk dijemput tim Daisuki.'
                      : `Seluruh stok gudang cabang Anda telah selesai ditarik pada ${formatRecallScheduleLabel(recallModalData.latestDateIso)}.`}
                  </Dialog.Description>
                </div>

                <div className="flex-1 space-y-3 overflow-y-auto px-5 pb-2 sm:px-6">
                  <div className="grid grid-cols-2 gap-2.5 rounded-2xl bg-[var(--mitra-surface-2)] p-3.5">
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--mitra-ink-muted)]">
                        Total Ditarik
                      </p>
                      <p className="num mt-0.5 text-sm font-bold text-[var(--mitra-status-crit-fg)]">
                        {recallModalData.totalQty.toLocaleString('id-ID')} pcs ➔ 0
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--mitra-ink-muted)]">
                        Tanggal
                      </p>
                      <p className="num mt-0.5 text-sm font-semibold text-[var(--mitra-ink)]">
                        {formatRecallScheduleLabel(recallModalData.latestDateIso)}
                      </p>
                    </div>
                  </div>

                  {recallModalData.reasons.length > 0 ? (
                    <div className="rounded-2xl border border-[var(--mitra-line)] bg-[var(--mitra-surface)] px-3.5 py-2.5">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--mitra-ink-muted)]">
                        Alasan Penarikan
                      </p>
                      <p className="mt-0.5 text-xs leading-relaxed text-[var(--mitra-ink)]">
                        {recallModalData.reasons.join(' · ')}
                      </p>
                    </div>
                  ) : null}

                  <div>
                    <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--mitra-ink-muted)]">
                      Rincian Produk ({recallModalData.items.length})
                    </p>
                    <div className="divide-y divide-[var(--mitra-line)] rounded-2xl border border-[var(--mitra-line)] bg-[var(--mitra-surface)]">
                      {recallModalData.items.map((item) => (
                        <div
                          key={item.product_id}
                          className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                        >
                          <span className="truncate font-medium text-[var(--mitra-ink)]">
                            {item.product_name}
                          </span>
                          <span className="num shrink-0 rounded-full bg-[var(--mitra-status-crit-bg)] px-2.5 py-0.5 font-semibold text-[var(--mitra-status-crit-fg)]">
                            {item.quantity.toLocaleString('id-ID')} pcs ➔ 0
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {recallModalData.status === 'pending' && pendingRecalls.length > 0 ? (
                    <div className="space-y-2 pt-0.5">
                      {pendingRecalls.map((recall) => (
                        <MitraRecallReadySection
                          key={recall.id}
                          recall={recall}
                          isSubmitting={markRecallReadyMutation.isPending}
                          onSubmit={async (payload) => {
                            await markRecallReadyMutation.mutateAsync({
                              recallId: recall.id,
                              ...payload,
                            })
                          }}
                        />
                      ))}
                    </div>
                  ) : null}
                </div>

                <div className="flex flex-col-reverse gap-2 px-5 pt-3.5 pb-5 sm:flex-row sm:justify-end sm:px-6 sm:pb-6">
                  {recallModalData.status === 'completed' ? (
                    <MitraButton
                      type="button"
                      variant="secondary"
                      className="min-h-11 w-full sm:w-auto"
                      onClick={() => {
                        setManualRecallModalOpen(false)
                        if (isFullRecallAutoOpen && fullRecallAlert) {
                          setDismissedFullRecallKey(fullRecallAlert.key)
                        }
                        openTab('order')
                      }}
                    >
                      Ajukan Restock
                    </MitraButton>
                  ) : null}
                  <MitraButton
                    type="button"
                    variant="primary"
                    className="min-h-11 w-full sm:w-auto"
                    onClick={() => {
                      setManualRecallModalOpen(false)
                      if (isFullRecallAutoOpen && fullRecallAlert) {
                        setDismissedFullRecallKey(fullRecallAlert.key)
                      }
                    }}
                  >
                    Saya Mengerti
                  </MitraButton>
                </div>
              </>
            ) : null}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <div className="fixed inset-x-0 bottom-0 z-30 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 lg:pointer-events-none lg:inset-x-auto lg:right-4 lg:bottom-auto lg:top-1/2 lg:-translate-y-1/2 lg:p-0">
        <div className="mx-auto flex max-w-[1080px] items-center justify-center gap-2 sm:px-3 lg:mx-0 lg:max-w-none lg:flex-col lg:gap-2.5 lg:p-0">
          <nav
            onMouseLeave={() => setHoveredIndex(null)}
            style={
              {
                '--active-index': activeIndex,
                '--hover-index': hoveredIndex ?? activeIndex,
              } as React.CSSProperties
            }
            className="pointer-events-auto relative grid min-w-0 flex-1 max-w-[460px] grid-cols-7 items-center rounded-[var(--mitra-radius-pill)] border border-[var(--mitra-line)] bg-[var(--mitra-surface)]/88 p-1.5 shadow-[var(--mitra-shadow-float)] backdrop-blur-2xl backdrop-saturate-150 sm:max-w-[520px] lg:flex lg:max-h-[calc(100dvh-6.5rem)] lg:w-[86px] lg:flex-none lg:flex-col lg:gap-2 lg:overflow-visible lg:rounded-[var(--mitra-radius-panel)] lg:p-2"
            aria-label="Menu mitra"
          >
            {/* Track Kliping Internal untuk Kapsul Geser (agar tooltip desktop tidak terpotong) */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]"
            >
              {/* Kapsul Hover Geser (Tint Brand-Soft) */}
              <div
                className={`liquid-pill-hover-mitra pointer-events-none absolute z-0 rounded-[var(--mitra-radius-pill)] lg:rounded-[20px] bg-[var(--mitra-brand-soft)]/85
                  top-1.5 bottom-1.5 left-1.5 w-[calc((100%-12px)/7)]
                  lg:top-2 lg:bottom-auto lg:left-2 lg:h-[62px] lg:w-[calc(100%-16px)]
                  ${
                    hoveredIndex !== null && hoveredIndex !== activeIndex
                      ? 'opacity-100 scale-100'
                      : 'pointer-events-none opacity-0 scale-95'
                  }`}
              />

              {/* Kapsul Aktif Geser (Merah Brand Solid tanpa gradasi/glow) */}
              <div
                className="liquid-pill-active-mitra pointer-events-none absolute z-0 rounded-[var(--mitra-radius-pill)] lg:rounded-[20px] bg-[var(--mitra-brand)]
                  top-1.5 bottom-1.5 left-1.5 w-[calc((100%-12px)/7)]
                  lg:top-2 lg:bottom-auto lg:left-2 lg:h-[62px] lg:w-[calc(100%-16px)]"
              />
            </div>

            {tabItems.map(({ id, label, Icon }, index) => {
              const isActive = activeTab === id
              return (
                <button
                  key={id}
                  data-tour={id === 'logs' ? 'logs-tab' : undefined}
                  type="button"
                  onMouseEnter={() => setHoveredIndex(index)}
                  onClick={() => openTab(id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`mitra-press group relative z-10 flex min-h-[52px] w-full flex-col items-center justify-center gap-1 rounded-[var(--mitra-radius-pill)] px-1 py-1 text-[10px] font-semibold cursor-pointer lg:h-[62px] lg:rounded-[20px] ${
                    isActive
                      ? 'scale-[1.02] text-white lg:scale-100'
                      : 'text-[var(--mitra-ink-muted)] hover:text-[var(--mitra-brand-deep)]'
                  }`}
                >
                  <Icon
                    className={`size-4.5 shrink-0 transition-transform duration-200 ease-[var(--mitra-ease)] sm:size-5 ${
                      isActive ? 'scale-105' : 'group-hover:-translate-y-0.5'
                    }`}
                    aria-hidden="true"
                  />
                  <span
                    className={`max-w-full truncate leading-none tracking-tight ${
                      isActive ? 'block' : 'hidden sm:block'
                    }`}
                  >
                    {label}
                  </span>

                  {/* Tooltip Desktop di sisi kiri pill */}
                  <span
                    role="tooltip"
                    className="pointer-events-none absolute right-[calc(100%+12px)] top-1/2 hidden -translate-y-1/2 translate-x-1 whitespace-nowrap rounded-[var(--mitra-radius-pill)] border border-[var(--mitra-line)] bg-[var(--mitra-ink)] px-3 py-1.5 text-xs font-semibold text-white opacity-0 shadow-[var(--mitra-shadow-card)] transition-all duration-200 ease-[var(--mitra-ease)] lg:block lg:group-hover:translate-x-0 lg:group-hover:opacity-100"
                  >
                    {label}
                  </span>

                  {id === 'history' && trackingNotificationCount > 0 ? (
                    <span
                      className={`absolute right-1 top-1 grid min-w-4 place-items-center rounded-[var(--mitra-radius-pill)] px-1 text-[9px] tabular-nums font-bold shadow-xs transition-colors sm:right-2 sm:text-[10px] ${
                        isActive
                          ? 'bg-white text-[var(--mitra-brand)]'
                          : 'bg-[var(--mitra-brand)] text-white ring-2 ring-[var(--mitra-surface)]'
                      }`}
                      aria-label={`${trackingNotificationCount} pesanan perlu dilacak atau ditindaklanjuti`}
                    >
                      {trackingNotificationCount}
                    </span>
                  ) : null}
                </button>
              )
            })}

            {/* Tombol Keluar menyatu di dalam pill nav saat mode mobile (< lg) */}
            <button
              type="button"
              onMouseEnter={() => setHoveredIndex(null)}
              onClick={handleLogout}
              aria-label="Keluar dari akun"
              title="Keluar"
              className="mitra-press group relative z-10 flex min-h-[52px] w-full flex-col items-center justify-center gap-1 rounded-[var(--mitra-radius-pill)] px-1 py-1 text-[10px] font-semibold text-[var(--mitra-ink-muted)] transition-colors hover:bg-[var(--mitra-brand-soft)]/80 hover:text-[var(--mitra-brand)] cursor-pointer lg:hidden"
            >
              <LogOut
                className="size-4.5 shrink-0 transition-transform duration-200 ease-[var(--mitra-ease)] group-hover:-translate-y-0.5 sm:size-5"
                aria-hidden="true"
              />
              <span className="hidden max-w-full truncate leading-none tracking-tight sm:block">
                Keluar
              </span>
            </button>
          </nav>

          {/* Tombol Keluar terpisah di bawah pill nav hanya pada mode desktop (>= lg) */}
          <button
            type="button"
            onClick={handleLogout}
            aria-label="Keluar dari akun"
            title="Keluar"
            className="mitra-press pointer-events-auto group relative hidden shrink-0 flex-col items-center justify-center gap-1 border border-[var(--mitra-line)] bg-[var(--mitra-surface)]/88 text-[10px] font-semibold text-[var(--mitra-ink-muted)] shadow-[var(--mitra-shadow-float)] backdrop-blur-2xl backdrop-saturate-150 transition-colors hover:border-[var(--mitra-brand-soft)] hover:bg-[var(--mitra-brand-soft)]/80 hover:text-[var(--mitra-brand)] cursor-pointer lg:flex lg:h-[74px] lg:w-[86px] lg:rounded-[var(--mitra-radius-panel)] lg:p-2"
          >
            <LogOut
              className="size-4.5 shrink-0 transition-transform duration-200 ease-[var(--mitra-ease)] group-hover:-translate-y-0.5 sm:size-5"
              aria-hidden="true"
            />
            <span className="hidden max-w-full truncate leading-none tracking-tight sm:block">
              Keluar
            </span>
            <span
              role="tooltip"
              className="pointer-events-none absolute right-[calc(100%+12px)] top-1/2 hidden -translate-y-1/2 translate-x-1 whitespace-nowrap rounded-[var(--mitra-radius-pill)] bg-[var(--mitra-brand-deep)] px-3 py-1.5 text-xs font-semibold text-white opacity-0 shadow-[var(--mitra-shadow-brand)] transition-all duration-200 ease-[var(--mitra-ease)] lg:block lg:group-hover:translate-x-0 lg:group-hover:opacity-100"
            >
              Keluar
            </span>
          </button>
        </div>
      </div>
    </div>
  )
}

interface NumericStockInputProps {
  id?: string
  value: number
  onChange: (val: number) => void
  min?: number
  max?: number
  className?: string
  'aria-label'?: string
}

function NumericStockInput({
  id,
  value,
  onChange,
  min = 0,
  max,
  className,
  'aria-label': ariaLabel,
}: NumericStockInputProps) {
  const [localVal, setLocalVal] = useState(String(value))
  const [isFocused, setIsFocused] = useState(false)

  useEffect(() => {
    if (!isFocused) {
      setLocalVal(String(value))
    }
  }, [value, isFocused])

  return (
    <input
      id={id}
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      aria-label={ariaLabel}
      value={isFocused ? localVal : String(value)}
      onFocus={(e) => {
        setIsFocused(true)
        setLocalVal(value === 0 ? '' : String(value))
        e.target.select()
      }}
      onBlur={() => {
        setIsFocused(false)
        const parsed = Number.parseInt(localVal, 10)
        let finalVal = Number.isNaN(parsed) ? min : parsed
        if (finalVal < min) finalVal = min
        if (max !== undefined && finalVal > max) finalVal = max
        setLocalVal(String(finalVal))
        onChange(finalVal)
      }}
      onChange={(e) => {
        const raw = e.target.value.replace(/\D/g, '')
        const stripped = raw.replace(/^0+(?=\d)/, '')
        if (stripped === '') {
          setLocalVal('')
          onChange(min)
        } else {
          let parsed = Number.parseInt(stripped, 10)
          if (parsed < min) parsed = min
          if (max !== undefined && parsed > max) parsed = max
          setLocalVal(String(parsed))
          onChange(parsed)
        }
      }}
      className={className}
    />
  )
}

function MitraIncomeHero({
  salesToday,
  outflowToday,
  salesWeek,
  outflowWeek,
  currentWeek,
  weekStartDay,
  weekEndDay,
  monthLabel,
}: {
  salesToday: number
  outflowToday: number
  salesWeek: number
  outflowWeek: number
  currentWeek: number
  weekStartDay: number
  weekEndDay: number
  monthLabel: string
}) {
  const animatedToday = useCountUp(salesToday)
  const animatedWeek = useCountUp(salesWeek)

  return (
    <section
      aria-label="Ringkasan estimasi penjualan"
      className="relative -mx-4 overflow-hidden rounded-b-[var(--mitra-radius-panel)] bg-gradient-to-br from-[var(--mitra-brand)] to-[var(--mitra-brand-deep)] px-4 pt-5 pb-12 shadow-[var(--mitra-shadow-brand)] sm:mx-0 sm:px-6 sm:pt-6 sm:pb-14"
    >
      {/* 3 Lingkaran dekoratif transparan */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-10 -top-12 size-44 rounded-[var(--mitra-radius-pill)] bg-white/12 blur-xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute right-24 top-10 size-24 rounded-[var(--mitra-radius-pill)] border border-white/15 bg-white/8"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-14 -left-10 size-40 rounded-[var(--mitra-radius-pill)] bg-black/15 blur-xl"
      />

      <div className="relative">
        <div className="mb-3.5 flex items-center justify-between gap-2 px-0.5">
          <div className="flex items-center gap-2 text-white">
            <span className="grid size-8 place-items-center rounded-[var(--mitra-radius-input)] border border-white/25 bg-white/15 backdrop-blur-md">
              <Wallet className="size-4 text-white" aria-hidden="true" />
            </span>
            <span className="font-display text-sm font-bold tracking-tight sm:text-base">
              Ringkasan Pemasukan
            </span>
          </div>
          <span className="inline-flex items-center gap-1 rounded-[var(--mitra-radius-pill)] border border-white/25 bg-white/15 px-3 py-1 text-[11px] font-semibold text-white/95 backdrop-blur-md">
            <TrendingUp className="size-3" aria-hidden="true" />
            <span>Estimasi WIB</span>
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2">
          <div className="mitra-fade-up mitra-stagger-1 min-w-0 rounded-[var(--mitra-radius-card)] border border-white/25 bg-white/15 p-4 backdrop-blur-md sm:p-5">
            <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-white/85">
              Estimasi penjualan hari ini (WIB)
            </p>
            <strong className="mitra-stat-value mt-1.5 block break-words text-white">
              {animatedToday.toLocaleString('id-ID', {
                style: 'currency',
                currency: 'IDR',
                maximumFractionDigits: 0,
              })}
            </strong>
            <span className="mt-1.5 block text-xs font-medium tabular-nums text-white/85">
              {outflowToday.toLocaleString('id-ID')} pcs keluar hari ini
            </span>
          </div>
          <div className="mitra-fade-up mitra-stagger-2 min-w-0 rounded-[var(--mitra-radius-card)] border border-white/25 bg-white/15 p-4 backdrop-blur-md sm:p-5">
            <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-white/85">
              Estimasi minggu ini (Minggu {currentWeek})
            </p>
            <strong className="mitra-stat-value mt-1.5 block break-words text-white">
              {animatedWeek.toLocaleString('id-ID', {
                style: 'currency',
                currency: 'IDR',
                maximumFractionDigits: 0,
              })}
            </strong>
            <span className="mt-1.5 block text-xs font-medium tabular-nums text-white/85">
              {outflowWeek.toLocaleString('id-ID')} pcs keluar · {weekStartDay}–{weekEndDay} {monthLabel}
            </span>
          </div>
        </div>
      </div>
    </section>
  )
}

interface StocksPanelProps {
  query: ReturnType<typeof useQuery<StockItem[]>>
  centralProductsQuery: ReturnType<typeof useQuery<Product[]>>
  editedStocks: Partial<Record<string, number>>
  changedIds: Set<string>
  onQtyChange: (stock: StockItem, qty: number) => void
  onSave: () => void
  isSaving: boolean
  onOpenLogs?: () => void
  hasHero?: boolean
}

function StocksPanel({
  query,
  centralProductsQuery,
  editedStocks,
  changedIds,
  onQtyChange,
  onSave,
  isSaving,
  onOpenLogs,
  hasHero = false,
}: StocksPanelProps) {
  const carouselRef = useRef<HTMLDivElement>(null)
  const [activeSlide, setActiveSlide] = useState(0)
  const [confirmSaveOpen, setConfirmSaveOpen] = useState(false)
  const stockList = query.data ?? []
  const changedStocks = stockList.filter((s) => changedIds.has(s.product_id))

  const scrollToSlide = useCallback((index: number) => {
    const container = carouselRef.current
    if (!container) return
    const clamped = Math.max(0, Math.min(index, container.children.length - 1))
    const target = container.children[clamped] as HTMLElement | undefined
    if (!target) return
    const padLeft = Number.parseFloat(window.getComputedStyle(container).paddingLeft) || 0
    container.scrollTo({
      left: Math.max(0, target.offsetLeft - padLeft),
      behavior: 'smooth',
    })
    setActiveSlide(clamped)
  }, [])

  const handleCarouselScroll = useCallback(() => {
    const container = carouselRef.current
    if (!container || container.children.length === 0) return
    const padLeft = Number.parseFloat(window.getComputedStyle(container).paddingLeft) || 0
    const currentLeft = container.scrollLeft + padLeft
    let closestIndex = 0
    let minDiff = Number.POSITIVE_INFINITY
    for (let i = 0; i < container.children.length; i++) {
      const child = container.children[i] as HTMLElement
      const diff = Math.abs(child.offsetLeft - currentLeft)
      if (diff < minDiff) {
        minDiff = diff
        closestIndex = i
      }
    }
    setActiveSlide(closestIndex)
  }, [])

  return (
    <section
      aria-labelledby="stock-heading"
      className={`mitra-fade-up relative z-10 rounded-[var(--mitra-radius-panel)] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] p-4 shadow-[var(--mitra-shadow-card)] sm:p-6 ${
        hasHero ? '-mt-6 sm:mx-2' : 'mt-5'
      }`}
    >
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="mitra-eyebrow">Manajemen persediaan</p>
          <h2 className="mitra-page-title mt-1">
            Laporan stok fisik & stok toko
          </h2>
        </div>
        {onOpenLogs ? (
          <MitraButton
            variant="secondary"
            size="sm"
            data-tour="logs-tab"
            onClick={onOpenLogs}
          >
            <History className="size-4" aria-hidden="true" />
            <span>Lihat log stok</span>
          </MitraButton>
        ) : null}
      </div>

      {/* 1. Strip Ringkas Stok Gudang Pusat Daisuki (4 Chip Pastel Berbeda) */}
      <div className="mt-5">
        <div
          data-tour="central-stock-card"
          className="mb-2.5 flex items-center justify-between gap-3 px-0.5"
        >
          <div className="flex items-center gap-2">
            <span
              className="grid size-7 shrink-0 place-items-center overflow-hidden rounded-[10px] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] p-0.5"
              aria-hidden="true"
            >
              <img
                src="/icons/Maskot%20Camilan%20Daisuki%20Ceria.png"
                alt=""
                width={28}
                height={28}
                className="size-full object-contain"
              />
            </span>
            <h2 className="font-display text-sm font-bold text-[var(--mitra-ink)]">
              Stok gudang pusat Daisuki
            </h2>
          </div>
          <span className="text-xs font-medium text-[var(--mitra-ink-muted)]">Siap kirim</span>
        </div>

        {centralProductsQuery.isLoading ? (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="mitra-shimmer h-20 rounded-[var(--mitra-radius-card)]" />
            ))}
          </div>
        ) : null}
        {centralProductsQuery.isError ? (
          <div className="p-4">
            <ErrorState
              message={errorMessage(centralProductsQuery.error)}
              onRetry={() => void centralProductsQuery.refetch()}
            />
          </div>
        ) : null}
        {centralProductsQuery.data?.length === 0 ? (
          <div className="p-4">
            <EmptyState
              title="Stok pusat daisuki belum tersedia"
              description="Admin belum mengaktifkan produk untuk gudang pusat."
            />
          </div>
        ) : null}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
          {centralProductsQuery.data?.map((product, idx) => {
            const tintKey = getMitraProductTint(product.name)
            return (
              <div
                key={product.id}
                className={`mitra-fade-up ${
                  idx === 0
                    ? 'mitra-stagger-1'
                    : idx === 1
                      ? 'mitra-stagger-2'
                      : idx === 2
                        ? 'mitra-stagger-3'
                        : 'mitra-stagger-4'
                } min-w-0 rounded-[var(--mitra-radius-card)] px-3.5 py-3 sm:px-4 ${MITRA_TINT_BG[tintKey]}`}
              >
                <p
                  className="truncate text-[11px] font-semibold text-[var(--mitra-ink)]/75"
                  title={product.name}
                >
                  {product.name}
                </p>
                <p className="mt-1 flex items-baseline gap-1 font-display text-2xl font-extrabold tabular-nums text-[var(--mitra-ink)]">
                  <span>{product.central_stock.toLocaleString('id-ID')}</span>
                  <span className="font-sans text-xs font-medium text-[var(--mitra-ink-muted)]">
                    {product.unit}
                  </span>
                  {product.central_stock <= 0 ? (
                    <span className="ml-1 font-sans text-[11px] font-bold text-[var(--mitra-brand-deep)]">
                      Habis
                    </span>
                  ) : null}
                </p>
              </div>
            )
          })}
        </div>
      </div>

      {/* 2. Bagian Stok Saya (Carousel Kartu Produk Tint Pastel) */}
      <div className="mt-6 border-t border-[var(--mitra-line)] pt-5">
        <MitraSectionHeader
          data-tour="daily-report-card"
          titleId="stock-heading"
          title="Stok Saya"
          subtitle="Sesuaikan angka dengan sisa fisik di rak toko, lalu simpan laporan harian."
          icon={<Store className="size-5 text-[var(--mitra-ink)]" />}
          iconTint="surface-2"
          action={
            <div className="flex flex-wrap items-center gap-2">
              {changedIds.size > 0 ? (
                <MitraStatusChip tone="aman" showDot>
                  {changedIds.size} produk diubah
                </MitraStatusChip>
              ) : null}
              {stockList.length > 1 ? (
                <div className="flex items-center gap-1.5">
                  <MitraButton
                    variant="secondary"
                    size="icon"
                    onClick={() => scrollToSlide(activeSlide - 1)}
                    disabled={activeSlide <= 0}
                    aria-label="Geser ke produk sebelumnya"
                  >
                    <ChevronLeft className="size-4" aria-hidden="true" />
                  </MitraButton>
                  <MitraButton
                    variant="secondary"
                    size="icon"
                    onClick={() => scrollToSlide(activeSlide + 1)}
                    disabled={activeSlide >= stockList.length - 1}
                    aria-label="Geser ke produk berikutnya"
                  >
                    <ChevronRight className="size-4" aria-hidden="true" />
                  </MitraButton>
                </div>
              ) : null}
            </div>
          }
        />

        {query.isLoading ? (
          <div className="mt-4 flex gap-3.5 overflow-hidden">
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="mitra-shimmer h-80 w-[84%] max-w-[300px] shrink-0 rounded-[var(--mitra-radius-card)]"
              />
            ))}
          </div>
        ) : null}
        {query.isError ? (
          <div className="py-6">
            <ErrorState
              message={errorMessage(query.error)}
              onRetry={() => void query.refetch()}
            />
          </div>
        ) : null}
        {query.data?.length === 0 ? (
          <div className="py-6">
            <EmptyState
              title="Belum ada stok cabang"
              description="Admin perlu menambahkan produk untuk cabang ini."
            />
          </div>
        ) : null}

        {/* Carousel Card Produk Horizontal */}
        {query.data && query.data.length > 0 ? (
          <div className="relative mt-4">
            <div
              ref={carouselRef}
              onScroll={handleCarouselScroll}
              role="region"
              aria-label="Daftar kartu produk stok cabang"
              style={{ touchAction: 'pan-x pan-y' }}
              className="-mx-1 flex gap-3.5 overflow-x-auto scroll-smooth snap-x snap-mandatory px-1 pt-2 pb-3 sm:gap-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              {query.data.map((stock, index) => {
                const qty = editedStocks[stock.product_id] ?? stock.current_qty
                const delta = stock.current_qty - qty
                const status = getStockStatus(qty, stock.par_level)
                const changed = changedIds.has(stock.product_id)
                const productImage = getProductImageUrl(stock.product_name)
                const tint = getMitraProductTint(stock.product_name)
                const staggerClass =
                  index === 0
                    ? 'mitra-stagger-1'
                    : index === 1
                      ? 'mitra-stagger-2'
                      : index === 2
                        ? 'mitra-stagger-3'
                        : 'mitra-stagger-4'
                return (
                  <article
                    key={stock.product_id}
                    className={`mitra-fade-up ${staggerClass} mitra-lift group flex w-[84%] max-w-[310px] shrink-0 snap-start flex-col justify-between overflow-hidden rounded-[var(--mitra-radius-card)] border p-4 sm:w-[290px] sm:p-5 ${MITRA_TINT_BG[tint]} ${
                      changed
                        ? 'border-2 border-[var(--mitra-brand)]'
                        : 'border-[var(--mitra-line)] shadow-[var(--mitra-shadow-card)]'
                    }`}
                  >
                    <div>
                      {/* Status Chip di atas kanan */}
                      <div
                        data-tour="stock-status-badge"
                        className="flex items-center justify-between gap-2"
                      >
                        <MitraStatusChip
                          tone={stockStatusToMitraTone(status)}
                          showDot
                          className="bg-[var(--mitra-surface)]/90 shadow-2xs"
                        >
                          {stockStatusLabel(status)}
                        </MitraStatusChip>
                        {stock.is_stale ? <StaleBadge /> : null}
                      </div>

                      {/* Foto Produk Besar dengan Drop Shadow & Rotate -3deg */}
                      <div className="my-3 flex h-36 items-center justify-center sm:h-40">
                        {productImage ? (
                          <img
                            src={productImage}
                            alt={stock.product_name}
                            loading="lazy"
                            decoding="async"
                            className="max-h-full max-w-[82%] -rotate-3 rounded-[var(--mitra-radius-input)] object-contain drop-shadow-[0_14px_20px_rgba(27,27,47,0.18)] transition-transform duration-300 ease-[var(--mitra-ease)] group-hover:scale-105 group-hover:-rotate-1"
                          />
                        ) : (
                          <div className="grid size-24 place-items-center rounded-[var(--mitra-radius-card)] bg-[var(--mitra-surface)]/70 text-[var(--mitra-ink-muted)]">
                            <Store className="size-8" aria-hidden="true" />
                          </div>
                        )}
                      </div>

                      {/* Nama Produk */}
                      <h2
                        className="truncate font-display text-lg font-bold text-[var(--mitra-ink)]"
                        title={stock.product_name}
                      >
                        {stock.product_name}
                      </h2>

                      {/* 2 Mini Stat: Tercatat & Buffer */}
                      <div className="mt-2.5 grid grid-cols-2 gap-2" aria-live="polite">
                        <div className="rounded-[var(--mitra-radius-input)] bg-[var(--mitra-surface)]/80 px-3 py-2 backdrop-blur-xs">
                          <span className="block text-[10px] font-bold uppercase tracking-wider text-[var(--mitra-ink-muted)]">
                            Tercatat
                          </span>
                          <strong className="num font-display text-base font-extrabold tabular-nums text-[var(--mitra-ink)]">
                            {stock.current_qty.toLocaleString('id-ID')}{' '}
                            <span className="font-sans text-[11px] font-medium text-[var(--mitra-ink-muted)]">
                              {stock.product_unit}
                            </span>
                          </strong>
                        </div>
                        <div className="rounded-[var(--mitra-radius-input)] bg-[var(--mitra-surface)]/80 px-3 py-2 backdrop-blur-xs">
                          <span className="block text-[10px] font-bold uppercase tracking-wider text-[var(--mitra-ink-muted)]">
                            Buffer
                          </span>
                          <strong className="num font-display text-base font-extrabold tabular-nums text-[var(--mitra-ink)]">
                            {stock.par_level.toLocaleString('id-ID')}{' '}
                            <span className="font-sans text-[11px] font-medium text-[var(--mitra-ink-muted)]">
                              {stock.product_unit}
                            </span>
                          </strong>
                        </div>
                      </div>
                    </div>

                    {/* Input Sisa Fisik + Stepper Bulat -5 / -10 / - / + */}
                    <div className="mt-3 space-y-2.5 rounded-[var(--mitra-radius-input)] bg-[var(--mitra-surface)]/92 p-3 backdrop-blur-xs">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor={`stock-${stock.product_id}`}
                          className="text-xs font-semibold text-[var(--mitra-ink-muted)]"
                        >
                          {delta > 0 ? (
                            <span className="font-bold tabular-nums text-[var(--mitra-status-ok-fg)]">
                              −{delta.toLocaleString('id-ID')} {stock.product_unit} keluar
                            </span>
                          ) : (
                            'Sisa fisik'
                          )}
                        </label>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onQtyChange(stock, Math.max(0, qty - 5))}
                            disabled={qty <= 0}
                            className="mitra-press grid size-10 place-items-center rounded-[var(--mitra-radius-pill)] border border-[var(--mitra-line)] bg-[var(--mitra-bg-app)] text-xs font-bold tabular-nums text-[var(--mitra-ink)] hover:bg-[var(--mitra-brand-soft)] disabled:cursor-not-allowed disabled:opacity-35 cursor-pointer"
                            aria-label={`Kurangi 5 ${stock.product_name}`}
                          >
                            −5
                          </button>
                          <button
                            type="button"
                            onClick={() => onQtyChange(stock, Math.max(0, qty - 10))}
                            disabled={qty <= 0}
                            className="mitra-press grid size-10 place-items-center rounded-[var(--mitra-radius-pill)] border border-[var(--mitra-line)] bg-[var(--mitra-bg-app)] text-xs font-bold tabular-nums text-[var(--mitra-ink)] hover:bg-[var(--mitra-brand-soft)] disabled:cursor-not-allowed disabled:opacity-35 cursor-pointer"
                            aria-label={`Kurangi 10 ${stock.product_name}`}
                          >
                            −10
                          </button>
                          {changed ? (
                            <button
                              type="button"
                              onClick={() => onQtyChange(stock, stock.current_qty)}
                              className="mitra-press inline-flex h-10 items-center rounded-[var(--mitra-radius-pill)] px-2 text-[11px] font-bold text-[var(--mitra-brand)] hover:bg-[var(--mitra-brand-soft)] cursor-pointer"
                              aria-label={`Reset ${stock.product_name}`}
                            >
                              Reset
                            </button>
                          ) : null}
                        </div>
                      </div>

                      <div
                        data-tour="daily-report-counter"
                        className="flex items-center justify-between gap-2"
                      >
                        <button
                          type="button"
                          onClick={() => onQtyChange(stock, qty - 1)}
                          disabled={qty <= 0}
                          className="mitra-press grid size-11 shrink-0 place-items-center rounded-[var(--mitra-radius-pill)] border border-[var(--mitra-line)] bg-[var(--mitra-bg-app)] text-[var(--mitra-ink)] hover:bg-[var(--mitra-brand-soft)] disabled:cursor-not-allowed disabled:opacity-35 cursor-pointer"
                          aria-label={`Kurangi ${stock.product_name}`}
                        >
                          <Minus className="size-4" aria-hidden="true" />
                        </button>
                        <NumericStockInput
                          id={`stock-${stock.product_id}`}
                          value={qty}
                          max={stock.current_qty}
                          onChange={(val) => onQtyChange(stock, val)}
                          className="h-11 min-w-0 flex-1 rounded-[var(--mitra-radius-input)] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] text-center font-display text-lg font-extrabold tabular-nums text-[var(--mitra-ink)]"
                          aria-label={`Jumlah stok ${stock.product_name}`}
                        />
                        <button
                          type="button"
                          onClick={() => onQtyChange(stock, qty + 1)}
                          disabled={qty >= stock.current_qty}
                          className="mitra-press grid size-11 shrink-0 place-items-center rounded-[var(--mitra-radius-pill)] border border-[var(--mitra-line)] bg-[var(--mitra-bg-app)] text-[var(--mitra-ink)] hover:bg-[var(--mitra-brand-soft)] disabled:cursor-not-allowed disabled:opacity-35 cursor-pointer"
                          aria-label={`Tambah ${stock.product_name}`}
                          title={`Maksimal ${stock.current_qty} pcs sesuai stok tercatat`}
                        >
                          <Plus className="size-4" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </article>
                )
              })}
            </div>

            {activeSlide < query.data.length - 1 ? (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 right-0 hidden w-10 bg-gradient-to-l from-[var(--mitra-surface)]/90 to-transparent sm:block"
              />
            ) : null}

            {/* Dots Indikator Slide */}
            {query.data.length > 1 ? (
              <div
                className="flex items-center justify-center gap-2 pt-2 pb-1"
                role="tablist"
                aria-label="Navigasi kategori produk"
              >
                {query.data.map((stock, index) => {
                  const isCurrent = activeSlide === index
                  return (
                    <button
                      key={stock.product_id}
                      type="button"
                      role="tab"
                      aria-selected={isCurrent}
                      aria-label={`Lihat ${stock.product_name}`}
                      onClick={() => scrollToSlide(index)}
                      className={`h-2.5 rounded-[var(--mitra-radius-pill)] transition-[width,background-color] duration-300 ease-[var(--mitra-ease)] cursor-pointer ${
                        isCurrent
                          ? 'w-7 bg-[var(--mitra-brand)]'
                          : 'w-2.5 bg-[var(--mitra-line)] hover:bg-[var(--mitra-brand-soft)]'
                      }`}
                    />
                  )
                })}
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Footer tombol simpan primary pill merah */}
        {query.data && query.data.length > 0 ? (
          <div className="mt-5 flex justify-center border-t border-[var(--mitra-line)] pt-4 sm:pt-5">
            <MitraButton
              data-tour="save-stock-button"
              variant="primary"
              size="lg"
              onClick={() => setConfirmSaveOpen(true)}
              disabled={changedIds.size === 0 || isSaving}
              className="w-full max-w-sm"
            >
              {isSaving ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <Save className="size-4" aria-hidden="true" />
              )}
              <span>
                {changedIds.size > 0
                  ? `Simpan Laporan Stok Fisik (${changedIds.size})`
                  : 'Belum ada perubahan stok'}
              </span>
            </MitraButton>
          </div>
        ) : null}
      </div>

      {/* Sticky Action Bar Mengambang Saat Ada Perubahan Stok */}
      {changedIds.size > 0 ? (
        <div className="fixed inset-x-4 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-30 mx-auto flex max-w-md items-center justify-between gap-3 rounded-[var(--mitra-radius-pill)] border border-white/15 bg-[var(--mitra-ink)]/95 py-2 pl-4 pr-2 text-white shadow-[var(--mitra-shadow-float)] backdrop-blur-md animate-in fade-in slide-in-from-bottom-3 duration-200 lg:bottom-5 lg:right-28 lg:left-auto lg:mx-0 lg:min-w-[320px]">
          <span className="flex items-center gap-2 text-xs font-semibold tabular-nums">
            <span className="size-2 rounded-full bg-[var(--mitra-status-ok-dot)]" aria-hidden="true" />
            <span>{changedIds.size} produk diubah</span>
          </span>
          <MitraButton
            variant="primary"
            size="sm"
            disabled={isSaving}
            onClick={() => setConfirmSaveOpen(true)}
          >
            {isSaving ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Save className="size-3.5" aria-hidden="true" />
            )}
            <span>Simpan Sekarang</span>
          </MitraButton>
        </div>
      ) : null}

      {/* Modal Konfirmasi Simpan Perubahan Stok */}
      <Dialog.Root open={confirmSaveOpen} onOpenChange={setConfirmSaveOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-ink-900/50 backdrop-blur-xs animate-in fade-in duration-150" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border border-line bg-surface p-5 shadow-2xl focus:outline-none animate-in fade-in zoom-in-95 duration-150 sm:p-6">
            <Dialog.Title className="font-display text-lg font-bold text-ink-900">
              Konfirmasi perubahan stok
            </Dialog.Title>
            <Dialog.Description className="mt-1.5 text-sm text-ink-700">
              Apakah Anda setuju dengan perubahan ini?
            </Dialog.Description>

            {changedStocks.length > 0 ? (
              <ul className="mt-4 divide-y divide-line/70 rounded-lg border border-line bg-paper/40 px-3.5 py-1 text-xs">
                {changedStocks.map((stock) => {
                  const nextQty = editedStocks[stock.product_id] ?? stock.current_qty
                  const delta = stock.current_qty - nextQty
                  return (
                    <li
                      key={stock.product_id}
                      className="flex items-center justify-between gap-3 py-2"
                    >
                      <span className="min-w-0 truncate font-medium text-ink-900">
                        {stock.product_name}
                      </span>
                      <span className="shrink-0 tabular-nums text-muted">
                        {stock.current_qty.toLocaleString('id-ID')} →{' '}
                        <strong className="font-bold text-ink-900">
                          {nextQty.toLocaleString('id-ID')} {stock.product_unit}
                        </strong>
                        {delta > 0 ? (
                          <span className="ml-1.5 font-semibold text-emerald-700">
                            (−{delta.toLocaleString('id-ID')})
                          </span>
                        ) : null}
                      </span>
                    </li>
                  )
                })}
              </ul>
            ) : null}

            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Dialog.Close asChild>
                <button
                  type="button"
                  disabled={isSaving}
                  className="inline-flex min-h-11 items-center justify-center rounded-lg border border-line bg-surface px-4 text-sm font-semibold text-ink-700 transition-colors hover:bg-paper cursor-pointer disabled:opacity-50"
                >
                  Batal
                </button>
              </Dialog.Close>
              <button
                type="button"
                disabled={isSaving}
                onClick={() => {
                  setConfirmSaveOpen(false)
                  onSave()
                }}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-ink-900 px-5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-ink-700 cursor-pointer disabled:opacity-50"
              >
                {isSaving ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
                <span>Oke</span>
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </section>
  )
}

interface OrderFormProps {
  stocksQuery: ReturnType<typeof useQuery<StockItem[]>>
  centralProducts: Product[]
  orderItems: DraftOrderItem[]
  skippedProductIds: Set<string>
  note: string
  onNoteChange: (value: string) => void
  onAdd: (stock: StockItem) => void
  onRemove: (productId: string) => void
  onQtyChange: (productId: string, qty: string) => void
  onSkipChange: (productId: string, skipped: boolean) => void
  onSubmit: () => void
  isSubmitting: boolean
}

function OrderForm({
  stocksQuery,
  centralProducts,
  orderItems,
  note,
  onNoteChange,
  onAdd,
  onRemove,
  onQtyChange,
  onSkipChange,
  onSubmit,
  isSubmitting,
}: OrderFormProps) {
  const statusPriority = { kritis: 0, waspada: 1, aman: 2 }
  const products = [...(stocksQuery.data ?? [])].sort(
    (a, b) =>
      statusPriority[getStockStatus(a.current_qty, a.par_level)] -
        statusPriority[getStockStatus(b.current_qty, b.par_level)] ||
      a.current_qty - b.current_qty,
  )

  const hasAnyExceeded = orderItems.some((item) => {
    const centralItem = centralProducts.find((p) => p.id === item.product_id)
    const stock = stocksQuery.data?.find(
      (s) => s.product_id === item.product_id,
    )
    const centralQty = centralItem?.central_stock ?? stock?.central_stock
    return centralQty !== undefined && Number(item.qty) > centralQty
  })
  const hasInvalidQty = orderItems.some((item) => !validOrderQuantity(item.qty))
  const totalOrderQty = orderItems.reduce(
    (sum, item) => sum + (validOrderQuantity(item.qty) ? Number(item.qty) : 0),
    0,
  )
  const needsRestock = products.filter(
    (stock) => getStockStatus(stock.current_qty, stock.par_level) === 'kritis',
  )

  const setDirectQty = (stock: StockItem, nextQty: number) => {
    const clamped = Math.max(0, Math.floor(nextQty))
    if (clamped <= 0) {
      onRemove(stock.product_id)
      return
    }
    const alreadySelected = orderItems.some(
      (item) => item.product_id === stock.product_id,
    )
    if (!alreadySelected) {
      onSkipChange(stock.product_id, false)
      onAdd(stock)
    }
    onQtyChange(stock.product_id, String(clamped))
  }

  return (
    <section aria-labelledby="order-heading" className="mitra-fade-up space-y-4">
      <div className="overflow-hidden rounded-[var(--mitra-radius-panel)] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] shadow-[var(--mitra-shadow-card)]">
        {/* Header Ajukan Restock */}
        <div className="border-b border-[var(--mitra-line)] p-4 sm:p-6">
          <MitraSectionHeader
            titleId="order-heading"
            title="Ajukan restock"
            subtitle="Isi jumlah pcs pada produk yang ingin dipesan, lalu kirim pengajuan."
            icon={<PackagePlus className="size-5 text-[var(--mitra-brand-deep)]" />}
            iconTint="peach"
            action={
              orderItems.length > 0 ? (
                <MitraStatusChip tone="aman" showDot>
                  <span className="tabular-nums">
                    {orderItems.length} produk • {totalOrderQty.toLocaleString('id-ID')} pcs
                  </span>
                </MitraStatusChip>
              ) : null
            }
          />
        </div>

        {stocksQuery.isLoading ? (
          <div className="grid grid-cols-1 gap-3.5 p-4 sm:grid-cols-2 sm:p-6">
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="mitra-shimmer h-56 rounded-[var(--mitra-radius-card)]" />
            ))}
          </div>
        ) : null}

        {stocksQuery.isError ? (
          <div className="p-6">
            <ErrorState
              message={errorMessage(stocksQuery.error)}
              onRetry={() => void stocksQuery.refetch()}
            />
          </div>
        ) : null}

        {stocksQuery.data?.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title="Belum ada produk untuk dipesan"
              description="Produk akan muncul setelah admin menambahkan stok untuk cabang Anda."
            />
          </div>
        ) : null}

        {/* Baris Ringkas Saran Stok Kritis (Bila Ada) */}
        {needsRestock.length > 0 ? (
          <div className="border-b border-[var(--mitra-line)] bg-[var(--mitra-surface-2)] px-4 py-3 sm:px-6">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--mitra-status-warn-fg)] sm:text-sm">
              <div className="flex items-center gap-2 font-bold">
                <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
                <span>Prioritas stok kritis:</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {needsRestock.map((stock) => {
                  const suggested = Math.max(1, stock.par_level - stock.current_qty)
                  return (
                    <button
                      key={stock.product_id}
                      type="button"
                      onClick={() => setDirectQty(stock, suggested)}
                      className="mitra-press inline-flex min-h-10 items-center gap-1.5 rounded-[var(--mitra-radius-pill)] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] px-3 py-1 text-xs font-semibold text-[var(--mitra-ink)] shadow-2xs cursor-pointer"
                    >
                      <span>{stock.product_name}</span>
                      <span className="tabular-nums font-bold text-[var(--mitra-brand)]">
                        +{suggested.toLocaleString('id-ID')} pcs
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
          </div>
        ) : null}

        {/* Grid 2x2 Daftar Produk (1 kolom mobile) */}
        {products.length > 0 ? (
          <div className="p-4 sm:p-6">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {products.map((stock, idx) => {
                const selected = orderItems.find(
                  (item) => item.product_id === stock.product_id,
                )
                const currentOrderQty = selected ? Number(selected.qty || 0) : 0
                const isSelected = currentOrderQty > 0
                const centralItem = centralProducts.find(
                  (p) => p.id === stock.product_id,
                )
                const centralQty = centralItem?.central_stock ?? stock.central_stock
                const status = getStockStatus(stock.current_qty, stock.par_level)
                const suggestedQty = Math.max(0, stock.par_level - stock.current_qty)
                const isExceeded = Boolean(
                  selected &&
                    centralQty !== undefined &&
                    currentOrderQty > centralQty,
                )
                const productImage = getProductImageUrl(stock.product_name)
                const tint = getMitraProductTint(stock.product_name)
                const staggerClass =
                  idx === 0
                    ? 'mitra-stagger-1'
                    : idx === 1
                      ? 'mitra-stagger-2'
                      : idx === 2
                        ? 'mitra-stagger-3'
                        : 'mitra-stagger-4'

                return (
                  <article
                    key={stock.product_id}
                    className={`mitra-fade-up ${staggerClass} mitra-lift relative flex flex-col justify-between rounded-[var(--mitra-radius-card)] p-4 sm:p-5 ${MITRA_TINT_BG[tint]} ${
                      isExceeded
                        ? 'border-2 border-[var(--mitra-status-warn-fg)]/45'
                        : isSelected
                          ? 'border-2 border-[var(--mitra-brand)]'
                          : 'border border-[var(--mitra-line)] shadow-[var(--mitra-shadow-card)]'
                    }`}
                  >
                    {/* Badge Jumlah Terpilih di Pojok */}
                    {isSelected ? (
                      <span className="absolute -right-2 -top-2 z-10 inline-flex items-center rounded-[var(--mitra-radius-pill)] bg-[var(--mitra-brand)] px-3 py-1 text-xs font-extrabold tabular-nums text-white">
                        +{currentOrderQty.toLocaleString('id-ID')} {stock.product_unit}
                      </span>
                    ) : null}

                    <div>
                      {/* Baris Atas: Thumbnail Lebih Besar + Nama + Status */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 flex-1 items-center gap-3.5">
                          {productImage ? (
                            <img
                              src={productImage}
                              alt={stock.product_name}
                              loading="lazy"
                              decoding="async"
                              className="size-16 shrink-0 rounded-[var(--mitra-radius-input)] bg-[var(--mitra-surface)]/80 object-cover shadow-[var(--mitra-shadow-card)] sm:size-20"
                            />
                          ) : null}
                          <div className="min-w-0 flex-1">
                            <MitraStatusChip
                              tone={stockStatusToMitraTone(status)}
                              showDot
                              className="mb-1.5 bg-[var(--mitra-surface)]/90"
                            >
                              {stockStatusLabel(status)}
                            </MitraStatusChip>
                            <h2
                              className="truncate font-display text-base font-bold text-[var(--mitra-ink)] sm:text-lg"
                              title={stock.product_name}
                            >
                              {stock.product_name}
                            </h2>
                          </div>
                        </div>
                      </div>

                      {/* 2 Mini Stat: Stok Toko & Stok Pusat */}
                      <div className="mt-3 grid grid-cols-2 gap-2">
                        <div className="rounded-[var(--mitra-radius-input)] bg-[var(--mitra-surface)]/80 px-3 py-2 backdrop-blur-xs">
                          <span className="block text-[10px] font-bold uppercase tracking-wider text-[var(--mitra-ink-muted)]">
                            Stok toko
                          </span>
                          <strong className="num font-display text-base font-extrabold tabular-nums text-[var(--mitra-ink)]">
                            {stock.current_qty.toLocaleString('id-ID')}{' '}
                            <span className="font-sans text-[11px] font-medium text-[var(--mitra-ink-muted)]">
                              {stock.product_unit}
                            </span>
                          </strong>
                        </div>
                        <div className="rounded-[var(--mitra-radius-input)] bg-[var(--mitra-surface)]/80 px-3 py-2 backdrop-blur-xs">
                          <span className="block text-[10px] font-bold uppercase tracking-wider text-[var(--mitra-ink-muted)]">
                            Stok pusat
                          </span>
                          <strong
                            className={`num font-display text-base font-extrabold tabular-nums ${
                              isExceeded
                                ? 'text-[var(--mitra-status-warn-fg)]'
                                : 'text-[var(--mitra-ink)]'
                            }`}
                          >
                            {centralQty === undefined
                              ? 'Belum tersedia'
                              : centralQty.toLocaleString('id-ID')}{' '}
                            {centralQty !== undefined ? (
                              <span className="font-sans text-[11px] font-medium text-[var(--mitra-ink-muted)]">
                                {stock.product_unit}
                              </span>
                            ) : null}
                          </strong>
                        </div>
                      </div>
                    </div>

                    {/* Baris Kontrol Jumlah: Chip Pill Kuning +10/+20 & Stepper Bulat */}
                    <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2.5 rounded-[var(--mitra-radius-input)] bg-[var(--mitra-surface)]/92 p-3 backdrop-blur-xs">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {suggestedQty > 0 && currentOrderQty === 0 ? (
                          <button
                            type="button"
                            onClick={() =>
                              setDirectQty(
                                stock,
                                centralQty !== undefined
                                  ? Math.min(suggestedQty, Math.max(1, centralQty))
                                  : suggestedQty,
                              )
                            }
                            className="mitra-press inline-flex min-h-10 items-center rounded-[var(--mitra-radius-pill)] bg-[var(--mitra-brand-soft)] px-3 text-xs font-bold text-[var(--mitra-brand-deep)] hover:bg-[var(--mitra-brand)] hover:text-white cursor-pointer"
                          >
                            Saran +{suggestedQty}
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => setDirectQty(stock, currentOrderQty + 10)}
                          className="mitra-press inline-flex min-h-10 items-center rounded-[var(--mitra-radius-pill)] border border-[var(--mitra-line)] bg-[var(--mitra-surface-2)] px-3 text-xs font-bold tabular-nums text-[var(--mitra-ink)] hover:border-[var(--mitra-brand-soft)] hover:bg-[var(--mitra-brand-soft)]/50 cursor-pointer"
                          aria-label={`Tambah 10 ${stock.product_unit} ${stock.product_name}`}
                        >
                          +10
                        </button>
                        <button
                          type="button"
                          onClick={() => setDirectQty(stock, currentOrderQty + 20)}
                          className="mitra-press inline-flex min-h-10 items-center rounded-[var(--mitra-radius-pill)] border border-[var(--mitra-line)] bg-[var(--mitra-surface-2)] px-3 text-xs font-bold tabular-nums text-[var(--mitra-ink)] hover:border-[var(--mitra-brand-soft)] hover:bg-[var(--mitra-brand-soft)]/50 cursor-pointer"
                          aria-label={`Tambah 20 ${stock.product_unit} ${stock.product_name}`}
                        >
                          +20
                        </button>
                        {selected ? (
                          <button
                            type="button"
                            onClick={() => onRemove(stock.product_id)}
                            className="mitra-press inline-flex min-h-10 items-center rounded-[var(--mitra-radius-pill)] px-2.5 text-xs font-bold text-[var(--mitra-brand)] hover:bg-[var(--mitra-brand-soft)] cursor-pointer"
                            aria-label={`Hapus ${stock.product_name} dari pengajuan`}
                          >
                            Reset
                          </button>
                        ) : null}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setDirectQty(stock, currentOrderQty - 1)}
                          disabled={currentOrderQty <= 0}
                          className="mitra-press grid size-10 place-items-center rounded-[var(--mitra-radius-pill)] border border-[var(--mitra-line)] bg-[var(--mitra-bg-app)] text-[var(--mitra-ink)] hover:bg-[var(--mitra-brand-soft)] disabled:cursor-not-allowed disabled:opacity-35 cursor-pointer"
                          aria-label={`Kurangi jumlah ${stock.product_name}`}
                        >
                          <Minus className="size-4" aria-hidden="true" />
                        </button>
                        <input
                          data-tour="restock-item-input"
                          id={`order-${stock.product_id}`}
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          aria-label={`Jumlah pesan ${stock.product_name} (${stock.product_unit})`}
                          placeholder="0"
                          value={selected ? selected.qty : '0'}
                          onFocus={(event) => {
                            if (event.target.value === '0') {
                              event.target.select()
                            }
                          }}
                          onChange={(event) => {
                            const digits = event.target.value.replace(/\D/g, '')
                            const parsed = digits ? Number(digits) : 0
                            setDirectQty(stock, parsed)
                          }}
                          className={`h-10 w-16 rounded-[var(--mitra-radius-input)] border text-center font-display text-base font-extrabold tabular-nums ${
                            isExceeded
                              ? 'border-[var(--mitra-status-warn-fg)]/45 bg-[var(--mitra-surface)] text-[var(--mitra-status-warn-fg)]'
                              : selected
                                ? 'border-[var(--mitra-brand)] bg-[var(--mitra-surface)] text-[var(--mitra-ink)]'
                                : 'border-[var(--mitra-line)] bg-[var(--mitra-surface)] text-[var(--mitra-ink-muted)]'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => setDirectQty(stock, currentOrderQty + 1)}
                          className="mitra-press grid size-10 place-items-center rounded-[var(--mitra-radius-pill)] border border-[var(--mitra-line)] bg-[var(--mitra-bg-app)] text-[var(--mitra-ink)] hover:bg-[var(--mitra-brand-soft)] cursor-pointer"
                          aria-label={`Tambah jumlah ${stock.product_name}`}
                        >
                          <Plus className="size-4" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    {selected && isExceeded && centralQty !== undefined ? (
                      <div className="mt-2.5 flex items-center gap-2 text-xs font-medium text-[var(--mitra-status-warn-fg)]">
                        <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
                        <span>
                          Stok pusat tersedia {centralQty.toLocaleString('id-ID')}{' '}
                          {stock.product_unit}. Sisanya menunggu pasokan pabrik.
                        </span>
                      </div>
                    ) : null}
                  </article>
                )
              })}
            </div>
          </div>
        ) : null}
      </div>

      {/* Ringkasan pesanan, catatan, dan kirim mengikuti alur halaman */}
      <div className="mt-4 rounded-[var(--mitra-radius-card)] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] p-4 sm:mt-5 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <span className="font-display text-sm font-bold tabular-nums text-[var(--mitra-ink)]">
            {orderItems.length} produk • {totalOrderQty.toLocaleString('id-ID')} pcs
          </span>
          {orderItems.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {orderItems.map((item) => {
                const stock = stocksQuery.data?.find(
                  (entry) => entry.product_id === item.product_id,
                )
                const centralItem = centralProducts.find(
                  (p) => p.id === item.product_id,
                )
                const centralQty =
                  centralItem?.central_stock ?? stock?.central_stock
                const itemExceeded =
                  centralQty !== undefined && Number(item.qty) > centralQty

                return (
                  <div
                    key={item.product_id}
                    className={`inline-flex items-center gap-1.5 rounded-[var(--mitra-radius-pill)] px-2.5 py-1 text-[11px] font-semibold ${
                      itemExceeded
                        ? 'bg-[var(--mitra-status-warn-bg)] text-[var(--mitra-status-warn-fg)]'
                        : 'bg-[var(--mitra-surface-2)] text-[var(--mitra-ink)] border border-[var(--mitra-line)]'
                    }`}
                  >
                    <span className="max-w-[110px] truncate">{stock?.product_name ?? 'Produk'}</span>
                    <strong className="tabular-nums font-bold">
                      {item.qty || '0'} {stock?.product_unit ?? 'pcs'}
                    </strong>
                    <button
                      type="button"
                      onClick={() => onRemove(item.product_id)}
                      className="ml-0.5 text-[var(--mitra-ink-muted)] hover:text-[var(--mitra-brand)] cursor-pointer"
                      aria-label={`Hapus ${stock?.product_name ?? 'produk'} dari ringkasan`}
                    >
                      ×
                    </button>
                  </div>
                )
              })}
            </div>
          ) : null}
        </div>

        {hasAnyExceeded ? (
          <div className="mb-3 flex items-start gap-2 text-xs text-[var(--mitra-status-warn-fg)]">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-semibold">Sebagian pesanan menjadi pre-order</p>
              <p className="mt-0.5 text-[var(--mitra-ink-muted)]">
                Stok yang tersedia langsung dipesan. Sisanya ditunda sampai pasokan pabrik masuk, lalu diproses sesuai urutan pengajuan.
              </p>
            </div>
          </div>
        ) : null}

        {hasInvalidQty ? (
          <p role="alert" className="mb-3 text-xs font-bold text-[var(--mitra-brand-deep)]">
            Isi jumlah minimal 1 pcs untuk setiap barang yang dipilih.
          </p>
        ) : null}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
          <div>
            <label
              htmlFor="order-note"
              className="mitra-eyebrow block"
            >
              Catatan untuk admin{' '}
              <span className="font-normal normal-case tracking-normal text-[var(--mitra-ink-muted)]">
                (opsional)
              </span>
            </label>
            <input
              data-tour="restock-note-input"
              id="order-note"
              type="text"
              value={note}
              onChange={(event) => onNoteChange(event.target.value)}
              placeholder="Contoh: dibutuhkan sebelum Jumat untuk akhir pekan"
              className="mt-1.5 min-h-12 w-full rounded-[var(--mitra-radius-input)] border border-[var(--mitra-line)] bg-[var(--mitra-bg-app)]/50 px-4 text-base text-[var(--mitra-ink)] placeholder:text-[var(--mitra-ink-muted)] sm:text-sm"
              maxLength={500}
            />
          </div>

          <MitraButton
            data-tour="submit-order-button"
            variant="primary"
            size="lg"
            onClick={onSubmit}
            disabled={
              orderItems.length === 0 ||
              hasInvalidQty ||
              isSubmitting
            }
            className="w-full sm:w-auto"
          >
            {isSubmitting ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : null}
            <span className="tabular-nums">
              {orderItems.length === 0
                ? 'Pilih produk dulu'
                : `Kirim Pengajuan · ${totalOrderQty.toLocaleString('id-ID')} pcs`}
            </span>
          </MitraButton>
        </div>
      </div>
    </section>
  )
}

function DeliveryTourSimulation({ step, onClose, onOpenScanner }: { step: number; onClose: () => void; onOpenScanner: () => void }) {
  const [detailsOpen, setDetailsOpen] = useState(false)
  const showDetails = step >= 2 || detailsOpen

  return (
    <div className="mt-5 space-y-3" aria-label="Simulasi penerimaan barang">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">
        <p><strong>Simulasi penerimaan.</strong> Contoh ini tidak mengubah stok atau riwayat pesanan.</p>
        {step < 0 ? (
          <button type="button" onClick={onClose} className="min-h-11 rounded-lg border border-amber-600 px-3 text-xs font-semibold hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900">
            Tutup simulasi
          </button>
        ) : null}
      </div>
      <article data-tour="delivery-order-card" className="rounded-lg border border-line bg-surface shadow-xs p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-display text-base font-bold text-ink-900">Contoh kiriman</h2>
          <span className="rounded-md bg-sky-50 px-2 py-1 text-xs font-semibold text-sky-950">Dalam Pengiriman</span>
        </div>
        <p className="mt-2 text-sm text-ink-700">Seblak Jadul Instan · jumlah yang disetujui admin</p>
        <p className="mt-1 text-xs text-muted">Pada pesanan asli, ketuk kartu ini untuk membuka detail kiriman.</p>
        {step < 0 ? (
          <button type="button" onClick={() => setDetailsOpen((open) => !open)} className="mt-3 inline-flex min-h-11 items-center rounded-lg border border-ink-700 px-3 text-sm font-semibold text-ink-900 hover:bg-paper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900">
            {showDetails ? 'Tutup detail contoh' : 'Buka detail contoh'}
          </button>
        ) : null}
      </article>
      {showDetails ? (
        <section className="rounded-lg border border-line bg-paper p-4 sm:p-5" aria-label="Contoh detail penerimaan">
          <div className="flex items-center gap-2 text-sm font-semibold text-ink-900">
            <Truck className="size-4" aria-hidden="true" />
            Detail penerimaan contoh
          </div>
          <p className="mt-2 text-sm text-ink-700">Cocokkan barang fisik dan jumlah yang disetujui sebelum memindai kode resi pada dus.</p>
          <button
            data-tour="delivery-confirm-button"
            type="button"
            onClick={onOpenScanner}
            className="mt-3 inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-ink-900 px-4 text-sm font-semibold text-white hover:bg-ink-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900"
          >
            Scan Barcode (contoh)
          </button>
        </section>
      ) : null}
    </div>
  )
}

function orderStatusToMitraTone(status: OrderStatus): MitraStatusTone {
  switch (status) {
    case 'selesai':
      return 'aman'
    case 'ditunda':
    case 'diproses':
      return 'menipis'
    case 'disetujui':
      return 'info'
    case 'dipacking':
      return 'packing'
    case 'dalam_pengiriman':
      return 'pengiriman'
    case 'ditolak':
    case 'dibatalkan':
      return 'habis'
    default:
      return 'neutral'
  }
}

function mitraOrderFilterChipClass(
  _status: MitraOrderStatusFilter,
  isSelected: boolean,
  count: number,
): string {
  const base =
    'min-h-11 shrink-0 cursor-pointer whitespace-nowrap rounded-[var(--mitra-radius-pill)] border px-3.5 text-xs font-semibold transition-colors duration-200 mitra-press focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--mitra-brand)]'
  if (isSelected) {
    return `${base} border-[var(--mitra-ink)] bg-[var(--mitra-ink)] text-white`
  }
  return `${base} border-[var(--mitra-line)] bg-[var(--mitra-surface)] ${
    count > 0 ? 'text-[var(--mitra-ink)]' : 'text-[var(--mitra-ink-muted)]'
  } hover:border-[var(--mitra-ink)]/25 hover:bg-[var(--mitra-surface-2)]`
}

function orderProgressPercent(status: OrderStatus): number | null {
  switch (status) {
    case 'ditunda':
    case 'diproses':
      return 25
    case 'disetujui':
      return 50
    case 'dipacking':
      return 70
    case 'dalam_pengiriman':
      return 88
    default:
      return null
  }
}

function OrderHistory({
  query,
  availableProducts = [],
  deliveryTourStep,
  trackRedirect,
  hasPendingTrackRedirect,
  onAckTrackRedirect,
  onOpenOrder,
  onVerify,
  confirming,
  onEdit,
  onCancel,
  editing,
  cancelling,
  onUploadProof,
  uploadingProof,
}: {
  query: ReturnType<typeof useQuery<Order[]>>
  availableProducts?: Product[]
  deliveryTourStep: number
  trackRedirect: OrderTrackingRedirect | null
  hasPendingTrackRedirect: boolean
  onAckTrackRedirect: (nonce: number) => void
  onOpenOrder: () => void
  onVerify: (orderId: string, code: string) => Promise<unknown>
  confirming: boolean
  onEdit: (
    orderId: string,
    note: string,
    items: Array<{ product_id: string; qty_requested: number }>,
  ) => Promise<unknown>
  onCancel: (orderId: string) => Promise<unknown>
  editing: boolean
  cancelling: boolean
  onUploadProof: (orderId: string, photo: string) => Promise<unknown>
  uploadingProof: boolean
}) {
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null)
  const [simulationOpen, setSimulationOpen] = useState(false)
  const [demoScannerOpen, setDemoScannerOpen] = useState(false)
  const tourOpenedOrderId = useRef<string | null>(null)
  const [editTarget, setEditTarget] = useState<Order | null>(null)
  const [scanOpen, setScanOpen] = useState(false)
  const [cancelMode, setCancelMode] = useState(false)
  const [receiptPhoto, setReceiptPhoto] = useState<string | null>(null)
  const [receiptPhotoError, setReceiptPhotoError] = useState('')
  const [preparingPhoto, setPreparingPhoto] = useState(false)
  const [statusFilter, setStatusFilter] = useState<MitraOrderStatusFilter>(() => {
    if (deliveryTourStep >= 0) return 'dalam_pengiriman'
    if (hasPendingTrackRedirect && trackRedirect) return trackRedirect.status
    return pickDefaultOrderStatusFilter(query.data ?? [])
  })
  const initializedFilterRef = useRef((query.data?.length ?? 0) > 0)
  const previousTourFilter = useRef<MitraOrderStatusFilter | null>(null)

  const allOrders = query.data ?? []
  const hasShipment = allOrders.some((order) => order.status === 'dalam_pengiriman')
  const showDeliverySimulation = (deliveryTourStep >= 0 || simulationOpen) && !hasShipment && !query.isLoading && !query.isError
  const selectedOrder =
    allOrders.find((order) => order.id === selectedOrderId) ?? null

  useEffect(() => {
    if (deliveryTourStep >= 0) return
    if (hasPendingTrackRedirect && trackRedirect) {
      initializedFilterRef.current = true
      setStatusFilter(trackRedirect.status)
      onAckTrackRedirect(trackRedirect.nonce)
      return
    }
    if (!initializedFilterRef.current && allOrders.length > 0) {
      initializedFilterRef.current = true
      setStatusFilter(pickDefaultOrderStatusFilter(allOrders))
    }
  }, [
    allOrders,
    deliveryTourStep,
    hasPendingTrackRedirect,
    onAckTrackRedirect,
    trackRedirect,
  ])

  useEffect(() => {
    if (deliveryTourStep < 0) {
      if (tourOpenedOrderId.current) setSelectedOrderId(null)
      tourOpenedOrderId.current = null
      if (previousTourFilter.current) {
        setStatusFilter(previousTourFilter.current)
        previousTourFilter.current = null
      }
      return
    }
    if (previousTourFilter.current === null) previousTourFilter.current = statusFilter
    setStatusFilter('dalam_pengiriman')
    const shipment = query.data?.find(
      (order) => order.status === 'dalam_pengiriman',
    )
    if (query.isSuccess && !shipment) setSimulationOpen(true)
    if (!shipment) return
    if (deliveryTourStep >= 2) {
      tourOpenedOrderId.current = shipment.id
      setSelectedOrderId(shipment.id)
    } else if (tourOpenedOrderId.current) {
      setSelectedOrderId(null)
      tourOpenedOrderId.current = null
    }
  }, [deliveryTourStep, query.data, query.isSuccess, statusFilter])

  const handleReceiptFile = async (file?: File) => {
    if (!file) return
    setPreparingPhoto(true)
    setReceiptPhotoError('')
    try {
      setReceiptPhoto(await prepareReceiptPhoto(file))
    } catch (error) {
      setReceiptPhoto(null)
      setReceiptPhotoError(errorMessage(error))
    } finally {
      setPreparingPhoto(false)
    }
  }

  const statusCounts = useMemo(() => {
    const counts: Record<MitraOrderStatusFilter, number> = {
      semua: allOrders.length,
      ditunda: 0,
      diproses: 0,
      disetujui: 0,
      dipacking: 0,
      dalam_pengiriman: 0,
      selesai: 0,
      ditolak: 0,
    }
    for (const order of allOrders) {
      if (order.status in counts) {
        counts[order.status as Exclude<MitraOrderStatusFilter, 'semua'>] += 1
      }
    }
    return counts
  }, [allOrders])

  const filteredOrders = useMemo(() => {
    if (statusFilter === 'semua') return allOrders
    return allOrders.filter((o) => o.status === statusFilter)
  }, [allOrders, statusFilter])

  const filterTabs: { status: MitraOrderStatusFilter; label: string; fullLabel: string }[] = [
    { status: 'semua', label: 'Semua', fullLabel: 'Semua' },
    { status: 'ditunda', label: 'Tunda', fullLabel: 'Menunggu stok' },
    { status: 'diproses', label: 'Diproses', fullLabel: 'Menunggu Persetujuan' },
    { status: 'disetujui', label: 'Disetujui', fullLabel: 'Disetujui' },
    { status: 'dipacking', label: 'Packing', fullLabel: 'Dipacking' },
    { status: 'dalam_pengiriman', label: 'Dikirim', fullLabel: 'Dalam Pengiriman' },
    { status: 'selesai', label: 'Selesai', fullLabel: 'Selesai' },
    { status: 'ditolak', label: 'Ditolak', fullLabel: 'Ditolak' },
  ]

  return (
    <section
      aria-labelledby="history-heading"
      className="mitra-fade-up"
    >
      <div data-tour="order-history-list">
        <MitraSectionHeader
          id="history-heading"
          title="Status pesanan"
          subtitle="Pantau progres dan riwayat restock cabang."
          icon={<Truck className="size-5 text-[var(--mitra-ink)]" aria-hidden="true" />}
          iconTint="surface-2"
          action={
            allOrders.length > 0 ? (
              <MitraButton
                type="button"
                variant="primary"
                onClick={onOpenOrder}
                className="w-full sm:w-auto"
              >
                <PackagePlus className="size-4" aria-hidden="true" />
                <span>Ajukan Restock Baru</span>
              </MitraButton>
            ) : undefined
          }
        />
      </div>

      {query.isLoading ? (
        <div className="mt-6">
          <LoadingState label="Memuat pesanan cabang..." />
        </div>
      ) : null}

      {query.isError ? (
        <div className="mt-6">
          <ErrorState
            message={errorMessage(query.error)}
            onRetry={() => void query.refetch()}
          />
        </div>
      ) : null}

      {!query.isLoading && allOrders.length === 0 && !showDeliverySimulation ? (
        <div className="mt-6 rounded-[var(--mitra-radius-card)] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] p-4 shadow-[var(--mitra-shadow-card)]">
          <EmptyState
            title="Belum ada pesanan"
            description="Ajukan restock pertama untuk produk yang mulai menipis."
            action={
              <div className="flex flex-wrap justify-center gap-2.5">
                <MitraButton type="button" variant="primary" onClick={onOpenOrder}>
                  Ajukan restock
                </MitraButton>
                <MitraButton
                  type="button"
                  variant="secondary"
                  onClick={() => setSimulationOpen(true)}
                >
                  Coba simulasi penerimaan
                </MitraButton>
              </div>
            }
          />
        </div>
      ) : null}

      {allOrders.length > 0 ? (
        <div className="mt-6 pb-2">
          <div
            role="group"
            aria-label="Filter status pesanan"
            className="-mx-4 flex snap-x snap-mandatory flex-nowrap items-center gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0"
          >
            {filterTabs.map(({ status, label, fullLabel }) => {
              const count = statusCounts[status]
              const isSelected = statusFilter === status
              return (
                <button
                  key={status}
                  type="button"
                  aria-pressed={isSelected}
                  title={fullLabel}
                  onClick={() => setStatusFilter(status)}
                  className={`${mitraOrderFilterChipClass(status, isSelected, count)} inline-flex snap-start items-center gap-1.5`}
                >
                  <span className="sm:hidden">{label}</span>
                  <span className="hidden sm:inline">{fullLabel}</span>
                  <span
                    className={`inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums leading-none ${
                      isSelected
                        ? 'bg-white/20 text-white'
                        : 'bg-[var(--mitra-surface-2)] text-[var(--mitra-ink-muted)]'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      ) : null}
      {showDeliverySimulation ? <DeliveryTourSimulation step={deliveryTourStep} onClose={() => { setSimulationOpen(false); setDemoScannerOpen(false) }} onOpenScanner={() => setDemoScannerOpen(true)} /> : null}

      {/* List Riwayat Pesanan */}
      {filteredOrders.length > 0 ? (
        <div className="mt-4 space-y-3">
          {filteredOrders.map((order, idx) => {
            const totalRequested = order.items.reduce(
              (acc, item) => acc + item.qty_requested,
              0,
            )
            const totalApproved = order.items.reduce(
              (acc, item) => acc + (item.qty_approved ?? 0),
              0,
            )
            const isApproved = [
              'disetujui',
              'dipacking',
              'dalam_pengiriman',
              'selesai',
            ].includes(order.status)
            const progressPct = orderProgressPercent(order.status)
            const staggerClass = idx < 6 ? `mitra-stagger-${idx + 1}` : ''

            return (
              <article
                key={order.id}
                data-tour={
                  order.status === 'dalam_pengiriman'
                    ? 'delivery-order-card'
                    : undefined
                }
                role="button"
                tabIndex={0}
                aria-label={`Lihat detail pesanan ${formatOrderDate(order.created_at)}`}
                onClick={() => {
                  setSelectedOrderId(order.id)
                  setReceiptPhoto(null)
                  setReceiptPhotoError('')
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    setSelectedOrderId(order.id)
                    setReceiptPhoto(null)
                    setReceiptPhotoError('')
                  }
                }}
                className={`mitra-fade-up ${staggerClass} mitra-lift group relative flex cursor-pointer flex-col gap-3 rounded-[var(--mitra-radius-card)] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] p-4 shadow-[var(--mitra-shadow-card)] hover:border-[var(--mitra-brand-soft)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--mitra-brand)] sm:p-5`}
              >
                {/* Baris 1: Hari & Tanggal + Chip Status (kiri), Total pcs ink (kanan) */}
                <div className="flex items-start justify-between gap-3 sm:items-center">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <h2 className="truncate font-[var(--mitra-font-display)] text-base font-bold tabular-nums tracking-tight text-[var(--mitra-ink)] sm:text-lg">
                      {formatOrderDate(order.created_at)}
                    </h2>
                    <MitraStatusChip
                      tone={orderStatusToMitraTone(order.status)}
                      showDot
                    >
                      {ORDER_STATUS_LABEL[order.status]}
                    </MitraStatusChip>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className="font-[var(--mitra-font-display)] text-base font-bold tabular-nums tracking-tight text-[var(--mitra-ink)] sm:text-lg">
                      {(isApproved ? totalApproved : totalRequested).toLocaleString('id-ID')}{' '}
                      <span className="font-sans text-xs font-medium text-[var(--mitra-ink-muted)]">
                        pcs
                      </span>
                    </span>
                    <ChevronRight
                      className="size-4 text-[var(--mitra-ink-muted)] transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-[var(--mitra-ink)]"
                      aria-hidden="true"
                    />
                  </div>
                </div>

                {/* Progress garis tipis 3px — hanya untuk pesanan berjalan */}
                {progressPct !== null ? (
                  <div
                    aria-hidden="true"
                    className="h-[3px] w-full overflow-hidden rounded-full bg-[var(--mitra-line)]"
                  >
                    <div
                      className={`h-full rounded-full transition-[width] duration-300 ${
                        order.status === 'dalam_pengiriman'
                          ? 'bg-[var(--mitra-brand)]'
                          : 'bg-[var(--mitra-ink-muted)]'
                      }`}
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                ) : null}

                {/* Baris 2: Metadata kiri + Info Bukti kanan */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--mitra-ink-muted)]">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-medium text-[var(--mitra-ink-muted)]">
                      {order.items.length} produk
                    </span>
                    {formatOrderTime(order.created_at) ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">
                          {formatOrderTime(order.created_at)} WIB
                        </span>
                      </>
                    ) : null}
                    {order.admin_note ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 text-[var(--mitra-ink-muted)]">
                          <MessageSquare className="size-3.5" aria-hidden="true" />
                          <span>Ada catatan</span>
                        </span>
                      </>
                    ) : null}
                  </div>

                  {order.status === 'selesai' && order.receipt_photo_present ? (
                    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-[var(--mitra-status-ok-fg)]">
                      <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
                      <span>Bukti diterima</span>
                    </span>
                  ) : order.status === 'selesai' && !order.receipt_photo_present ? (
                    <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-[var(--mitra-radius-pill)] bg-[var(--mitra-status-warn-bg)] px-2.5 py-1 text-xs font-semibold text-[var(--mitra-status-warn-fg)]">
                      <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        {order.receipt_proof_requested_at
                          ? 'Admin meminta foto bukti'
                          : 'Foto bukti belum diunggah'}
                      </span>
                    </span>
                  ) : null}
                </div>

                {order.status === 'dalam_pengiriman' ? (
                  <span className="mt-0.5 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-[var(--mitra-radius-pill)] bg-[var(--mitra-brand)] px-4 text-sm font-semibold text-white sm:w-auto sm:self-start">
                    <Truck className="size-4" aria-hidden="true" /> Pindai
                    Barcode Kardus &amp; Terima
                  </span>
                ) : null}
              </article>
            )
          })}
        </div>
      ) : allOrders.length > 0 && !showDeliverySimulation ? (
        <div className="mt-6 rounded-[var(--mitra-radius-card)] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] p-8 text-center">
          <p className="font-[var(--mitra-font-display)] text-base font-bold text-[var(--mitra-ink)]">
            Tidak ada pesanan dengan status ini
          </p>
          <MitraButton
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => setStatusFilter('semua')}
            className="mt-3"
          >
            Tampilkan Semua Pesanan
          </MitraButton>
        </div>
      ) : null}

      {/* Modal Popup Detail Pesanan (Sticky Header + Scroll Body + Sticky Footer) */}
      {selectedOrder ? (
        <Dialog.Root
          modal={deliveryTourStep < 2}
          open={Boolean(selectedOrder)}
          onOpenChange={(open) => {
            if (!open) {
              setSelectedOrderId(null)
              setReceiptPhoto(null)
              setReceiptPhotoError('')
            }
          }}
        >
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-50 bg-[var(--mitra-ink)]/40 backdrop-blur-xs animate-in fade-in duration-200" />
            <Dialog.Content
              onOpenAutoFocus={(event) => {
                if (deliveryTourStep >= 2) event.preventDefault()
              }}
              className="fixed inset-x-0 bottom-0 z-50 flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-[var(--mitra-radius-modal)] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] shadow-[var(--mitra-shadow-float)] animate-in fade-in slide-in-from-bottom-4 duration-200 focus:outline-hidden sm:inset-auto sm:left-1/2 sm:top-1/2 sm:max-w-lg sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[var(--mitra-radius-modal)]"
              aria-describedby="mitra-order-dialog-desc"
            >
              {/* Header STICKY */}
              <div className="shrink-0 border-b border-[var(--mitra-line)] bg-[var(--mitra-surface)] px-5 pt-3 pb-4 sm:px-6 sm:pt-5">
                <div
                  aria-hidden="true"
                  className="mx-auto mb-3 h-1 w-10 rounded-full bg-[var(--mitra-line)] sm:hidden"
                />
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Dialog.Title className="font-[var(--mitra-font-display)] text-lg font-bold tabular-nums text-[var(--mitra-ink)] sm:text-xl">
                        {selectedOrder.order_no}
                      </Dialog.Title>
                      <MitraStatusChip
                        tone={orderStatusToMitraTone(selectedOrder.status)}
                        showDot
                      >
                        {ORDER_STATUS_LABEL[selectedOrder.status]}
                      </MitraStatusChip>
                    </div>
                    <Dialog.Description
                      id="mitra-order-dialog-desc"
                      className="mt-1 text-xs text-[var(--mitra-ink-muted)]"
                    >
                      Diajukan pada{' '}
                      {formatDetailedDateTime(selectedOrder.created_at)}
                    </Dialog.Description>
                  </div>

                  <Dialog.Close asChild>
                    <button
                      type="button"
                      className="mitra-press grid size-11 shrink-0 cursor-pointer place-items-center rounded-full border border-[var(--mitra-line)] bg-[var(--mitra-surface)] text-[var(--mitra-ink-muted)] transition-colors hover:bg-[var(--mitra-surface-2)] hover:text-[var(--mitra-ink)] focus-visible:outline-2 focus-visible:outline-[var(--mitra-brand)]"
                      aria-label="Tutup detail pesanan"
                    >
                      <X className="size-5" />
                    </button>
                  </Dialog.Close>
                </div>
              </div>

              {/* Body Scrollable */}
              <div className="mitra-scroll-thin flex-1 space-y-5 overflow-y-auto px-5 py-5 sm:px-6">
                {selectedOrder.status === 'dalam_pengiriman' ? (
                  <div className="rounded-[20px] border border-[var(--mitra-line)] bg-[var(--mitra-surface-2)] p-4 text-sm text-[var(--mitra-ink)]">
                    <p className="font-[var(--mitra-font-display)] font-bold">
                      Manifest pengiriman
                    </p>
                    <p className="mt-1 text-[var(--mitra-ink-muted)]">
                      {selectedOrder.items.length} jenis produk ·{' '}
                      <span className="font-semibold tabular-nums text-[var(--mitra-ink)]">
                        {selectedOrder.items
                          .reduce(
                            (sum, item) => sum + (item.qty_approved ?? 0),
                            0,
                          )
                          .toLocaleString('id-ID')}{' '}
                        pcs
                      </span>{' '}
                      disetujui
                    </p>
                    <p className="mt-1.5 text-xs text-[var(--mitra-ink-muted)]">
                      Identitas pengemudi, kendaraan, dan estimasi tiba belum
                      tersedia dari sistem pengiriman.
                    </p>
                  </div>
                ) : null}

                {/* Rincian Barang: satu panel surface-2 radius 20px, thumbnail 40px kotak putih, teks biasa */}
                <div>
                  <h4 className="mb-2.5 text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--mitra-ink-muted)]">
                    Rincian Barang ({selectedOrder.items.length} Item)
                  </h4>
                  <div className="divide-y divide-[var(--mitra-line)] overflow-hidden rounded-[20px] bg-[var(--mitra-surface-2)]">
                    {selectedOrder.items.map((item) => {
                      const thumb = getProductImageUrl(item.product_name)
                      return (
                        <div
                          key={item.id}
                          className="flex items-center justify-between gap-3 px-4 py-3 text-sm"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-[var(--mitra-line)] bg-[var(--mitra-surface)] p-1">
                              {thumb ? (
                                <img
                                  src={thumb}
                                  alt={item.product_name}
                                  className="h-full w-full object-contain"
                                />
                              ) : (
                                <PackagePlus
                                  className="size-4 text-[var(--mitra-ink-muted)]"
                                  aria-hidden="true"
                                />
                              )}
                            </div>
                            <p className="truncate font-medium text-[var(--mitra-ink)]">
                              {item.product_name}
                            </p>
                          </div>

                          <div className="shrink-0 text-right">
                            {item.qty_approved !== null ? (
                              <div className="flex flex-col items-end">
                                {item.qty_approved !== item.qty_requested ? (
                                  <span className="text-[11px] text-[var(--mitra-ink-muted)] line-through tabular-nums">
                                    Diminta {item.qty_requested} {item.product_unit}
                                  </span>
                                ) : null}
                                <span className="text-sm font-semibold tabular-nums text-[var(--mitra-ink)]">
                                  Disetujui{' '}
                                  <strong className="font-bold">
                                    {item.qty_approved}
                                  </strong>{' '}
                                  <span className="font-normal text-[var(--mitra-ink-muted)]">
                                    {item.product_unit}
                                  </span>
                                </span>
                              </div>
                            ) : (
                              <span className="text-sm font-semibold tabular-nums text-[var(--mitra-ink)]">
                                Diminta{' '}
                                <strong className="font-bold">
                                  {item.qty_requested}
                                </strong>{' '}
                                <span className="font-normal text-[var(--mitra-ink-muted)]">
                                  {item.product_unit}
                                </span>
                              </span>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>

                {/* Info Tambahan: Ditunda, Catatan Admin, Alasan Tolak, Catatan Cabang */}
                {selectedOrder.status === 'ditunda' ? (
                  <div className="space-y-1.5 text-sm">
                    <div className="flex items-start gap-2 text-[var(--mitra-status-warn-fg)]">
                      <Clock className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                      <div>
                        <p className="font-semibold">Pesanan menunggu pasokan pabrik</p>
                        <p className="mt-0.5 text-xs leading-relaxed text-[var(--mitra-ink-muted)]">
                          Stok yang sudah ada telah dicadangkan. Sisanya akan dialokasikan sesuai urutan saat stok pusat ditambah.
                        </p>
                      </div>
                    </div>
                    {selectedOrder.items.map((item) => (
                      <p key={item.id} className="pl-6 text-xs font-medium tabular-nums text-[var(--mitra-ink)]">
                        {item.product_name}: {item.qty_reserved} dari {item.qty_requested} pcs dicadangkan
                      </p>
                    ))}
                  </div>
                ) : null}

                {selectedOrder.admin_note ? (
                  <div className="rounded-[20px] border border-[var(--mitra-line)] bg-[var(--mitra-surface-2)] p-4 text-sm">
                    <div className="flex items-center gap-2 font-semibold text-[var(--mitra-ink)]">
                      <MessageSquare
                        className="size-4 text-[var(--mitra-ink-muted)]"
                        aria-hidden="true"
                      />
                      <span>Penjelasan / Catatan Admin Pusat:</span>
                    </div>
                    <p className="mt-1.5 leading-relaxed text-[var(--mitra-ink)]">
                      "{selectedOrder.admin_note}"
                    </p>
                  </div>
                ) : null}

                {selectedOrder.status === 'ditolak' &&
                selectedOrder.rejected_reason ? (
                  <div className="flex items-start gap-2.5 text-sm">
                    <AlertTriangle
                      className="mt-0.5 size-4 shrink-0 text-[var(--mitra-status-crit-fg)]"
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <p className="font-semibold text-[var(--mitra-status-crit-fg)]">
                        Alasan penolakan admin:
                      </p>
                      <p className="mt-0.5 text-[var(--mitra-ink)]">
                        {selectedOrder.rejected_reason}
                      </p>
                    </div>
                  </div>
                ) : null}

                {selectedOrder.note ? (
                  <p className="text-xs text-[var(--mitra-ink-muted)]">
                    Catatan dari cabang:{' '}
                    <span className="font-semibold text-[var(--mitra-ink)]">
                      {selectedOrder.note}
                    </span>
                  </p>
                ) : null}

                {/* Aksi & Baris Status Inline */}
                {selectedOrder.status === 'ditunda' ||
                selectedOrder.status === 'diproses' ||
                selectedOrder.status === 'disetujui' ? (
                  <div className="flex flex-wrap gap-2 border-t border-[var(--mitra-line)] pt-4">
                    {selectedOrder.status === 'diproses' ? (
                      <MitraButton
                        type="button"
                        variant="secondary"
                        onClick={() => {
                          setEditTarget(selectedOrder)
                          setSelectedOrderId(null)
                        }}
                      >
                        Edit pengajuan
                      </MitraButton>
                    ) : null}
                    {!cancelMode ? (
                      <MitraButton
                        type="button"
                        variant="danger-ghost"
                        onClick={() => setCancelMode(true)}
                      >
                        Batalkan pesanan?
                      </MitraButton>
                    ) : (
                      <div className="w-full rounded-[20px] border border-[var(--mitra-line)] bg-[var(--mitra-surface-2)] p-4">
                        <p className="text-sm font-medium text-[var(--mitra-ink)]">
                          Batalkan  Pengajuan ini tidak akan dikirim.
                        </p>
                        <div className="mt-3 flex flex-wrap gap-2">
                          <MitraButton
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => setCancelMode(false)}
                          >
                            Kembali
                          </MitraButton>
                          <MitraButton
                            type="button"
                            variant="primary"
                            size="sm"
                            disabled={cancelling}
                            onClick={() =>
                              void onCancel(selectedOrder.id)
                                .then(() => {
                                  setSelectedOrderId(null)
                                  setCancelMode(false)
                                })
                                .catch(() => undefined)
                            }
                          >
                            Ya, batalkan
                          </MitraButton>
                        </div>
                      </div>
                    )}
                  </div>
                ) : null}

                {selectedOrder.status === 'disetujui' ? (
                  <div className="flex items-start gap-2.5 text-sm text-[var(--mitra-ink-muted)]">
                    <CheckCircle2
                      className="mt-0.5 size-4 shrink-0 text-[var(--mitra-status-ok-fg)]"
                      aria-hidden="true"
                    />
                    <span>
                      Jumlah barang disetujui admin pusat. Pesanan sedang
                      dipersiapkan untuk pengiriman.
                    </span>
                  </div>
                ) : null}

                {selectedOrder.status === 'dipacking' ? (
                  <div className="flex items-start gap-2.5 text-sm text-[var(--mitra-ink-muted)]">
                    <Clock
                      className="mt-0.5 size-4 shrink-0 text-[var(--mitra-ink-muted)]"
                      aria-hidden="true"
                    />
                    <span>
                      Pesanan sedang dipacking di gudang pusat dan segera
                      dikirim ke cabang.
                    </span>
                  </div>
                ) : null}

                {selectedOrder.status === 'dalam_pengiriman' ? (
                  <div className="rounded-[20px] border border-[var(--mitra-line)] bg-[var(--mitra-surface-2)] p-4">
                    <div className="flex items-center gap-2 text-sm font-semibold text-[var(--mitra-ink)]">
                      <Truck
                        className="size-4 text-[var(--mitra-ink-muted)]"
                        aria-hidden="true"
                      />
                      <span>Barang Dalam Pengiriman</span>
                    </div>
                    <MitraButton
                      data-tour="delivery-confirm-button"
                      type="button"
                      variant="primary"
                      onClick={() => setScanOpen(true)}
                      disabled={confirming}
                      className="mt-3 w-full"
                    >
                      Scan Barcode
                    </MitraButton>
                    <DeliveryScannerModal
                      open={scanOpen}
                      onOpenChange={setScanOpen}
                      pending={confirming}
                      onVerify={(code) =>
                        onVerify(selectedOrder.id, code).then(() => {
                          setSelectedOrderId(null)
                          setReceiptPhoto(null)
                        })
                      }
                    />
                  </div>
                ) : null}

                {selectedOrder.status === 'selesai' ? (
                  <div className="space-y-4">
                    {/* Baris status inline tanpa latar blok berwarna */}
                    <div className="flex items-start gap-2.5 text-sm text-[var(--mitra-ink-muted)]">
                      <CheckCircle2
                        className="mt-0.5 size-4 shrink-0 text-[var(--mitra-status-ok-fg)]"
                        aria-hidden="true"
                      />
                      <span>
                        Pesanan selesai. Barang diterima dan stok cabang sudah
                        bertambah.
                      </span>
                    </div>

                    {selectedOrder.receipt_photo_present ? (
                      <p className="pl-6 text-xs font-semibold text-[var(--mitra-status-ok-fg)]">
                        Foto bukti sudah dikirim ke admin pusat.
                      </p>
                    ) : (
                      /* SATU kartu putih border dashed line menggabungkan upload + peringatan */
                      <div className="rounded-[20px] border-2 border-dashed border-[var(--mitra-line)] bg-[var(--mitra-surface)] p-4 sm:p-5">
                        <p className="text-sm font-bold text-[var(--mitra-ink)]">
                          Foto bukti barang diterima
                        </p>
                        <p className="mt-1 text-xs leading-relaxed text-[var(--mitra-ink-muted)]">
                          Foto paket atau barang yang tiba di cabang. JPG, PNG,
                          atau WebP; maksimal 5 MB sebelum diproses.
                        </p>

                        {selectedOrder.receipt_proof_requested_at ? (
                          <p className="mt-2.5 flex items-center gap-1.5 text-xs font-semibold text-[var(--mitra-status-warn-fg)]">
                            <AlertTriangle
                              className="size-3.5 shrink-0"
                              aria-hidden="true"
                            />
                            <span>
                              Admin pusat meminta foto bukti untuk pesanan ini.
                            </span>
                          </p>
                        ) : null}

                        <div className="mt-2.5 flex items-start gap-1.5 text-xs text-[var(--mitra-status-warn-fg)]">
                          <AlertTriangle
                            className="mt-0.5 size-3.5 shrink-0"
                            aria-hidden="true"
                          />
                          <span>
                            <strong className="font-semibold">
                              Foto bukti belum ada.
                            </strong>{' '}
                            Unggah foto barang yang diterima agar Admin dapat
                            memeriksanya.
                          </span>
                        </div>

                        {receiptPhoto ? (
                          <img
                            src={receiptPhoto}
                            alt="Pratinjau foto bukti barang diterima"
                            className="mt-3 max-h-52 w-full rounded-[var(--mitra-radius-input)] border border-[var(--mitra-line)] bg-[var(--mitra-surface-2)] object-contain"
                          />
                        ) : null}

                        <input
                          id={`receipt-photo-${selectedOrder.id}`}
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          capture="environment"
                          className="sr-only"
                          onChange={(event) => {
                            void handleReceiptFile(
                              event.currentTarget.files?.[0],
                            )
                            event.currentTarget.value = ''
                          }}
                        />

                        {preparingPhoto ? (
                          <p className="mt-2 text-xs text-[var(--mitra-ink-muted)]">
                            Memproses foto...
                          </p>
                        ) : null}
                        {receiptPhotoError ? (
                          <p
                            className="mt-2 text-xs font-medium text-[var(--mitra-status-crit-fg)]"
                            role="alert"
                          >
                            {receiptPhotoError}
                          </p>
                        ) : null}

                        <div className="mt-4 flex flex-wrap items-center gap-2.5">
                          <label
                            htmlFor={`receipt-photo-${selectedOrder.id}`}
                            className="mitra-press inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-[var(--mitra-radius-pill)] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] px-4 text-sm font-semibold text-[var(--mitra-ink)] transition-colors hover:border-[var(--mitra-brand-soft)] hover:bg-[var(--mitra-surface-2)]"
                          >
                            <ImagePlus
                              className="size-4 text-[var(--mitra-ink-muted)]"
                              aria-hidden="true"
                            />
                            <span>
                              {receiptPhoto
                                ? 'Ganti foto'
                                : 'Ambil atau pilih foto'}
                            </span>
                          </label>

                          <MitraButton
                            type="button"
                            variant="primary"
                            disabled={
                              !receiptPhoto || uploadingProof || preparingPhoto
                            }
                            onClick={() => {
                              if (!receiptPhoto) return
                              void onUploadProof(selectedOrder.id, receiptPhoto)
                                .then(() => setReceiptPhoto(null))
                                .catch(() => undefined)
                            }}
                          >
                            {uploadingProof ? (
                              <Loader2
                                className="size-4 animate-spin"
                                aria-hidden="true"
                              />
                            ) : (
                              <ImagePlus className="size-4" aria-hidden="true" />
                            )}
                            <span>Kirim foto bukti</span>
                          </MitraButton>
                        </div>
                      </div>
                    )}
                  </div>
                ) : null}
              </div>

              {/* Footer STICKY */}
              <div className="flex shrink-0 items-center justify-end border-t border-[var(--mitra-line)] bg-[var(--mitra-surface)] px-5 py-3.5 sm:px-6">
                <Dialog.Close asChild>
                  <MitraButton type="button" variant="secondary" size="sm">
                    Tutup
                  </MitraButton>
                </Dialog.Close>
              </div>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      ) : null}
      <DeliveryScannerModal
        preview
        tourActive={deliveryTourStep >= 3}
        open={deliveryTourStep >= 3 || demoScannerOpen}
        onOpenChange={setDemoScannerOpen}
        onVerify={async () => undefined}
        pending={false}
      />
      <EditOrderModal
        order={editTarget}
        availableProducts={availableProducts}
        onClose={() => setEditTarget(null)}
        onSave={onEdit}
        pending={editing}
      />
    </section>
  )
}

interface EditOrderItem {
  product_id: string
  product_name: string
  product_unit?: string
  central_stock?: number
}

function EditOrderModal({
  order,
  availableProducts = [],
  onClose,
  onSave,
  pending,
}: {
  order: Order | null
  availableProducts?: Product[]
  onClose: () => void
  onSave: (
    orderId: string,
    note: string,
    items: Array<{ product_id: string; qty_requested: number }>,
  ) => Promise<unknown>
  pending: boolean
}) {
  const [note, setNote] = useState('')
  const [currentItems, setCurrentItems] = useState<EditOrderItem[]>([])
  const [quantities, setQuantities] = useState<Record<string, number>>({})

  useEffect(() => {
    if (!order) return
    setNote(order.note ?? '')
    setCurrentItems(
      order.items.map((item) => ({
        product_id: item.product_id,
        product_name: item.product_name,
        product_unit: item.product_unit,
        central_stock: item.central_stock,
      })),
    )
    setQuantities(
      Object.fromEntries(
        order.items.map((item) => [item.product_id, item.qty_requested]),
      ),
    )
  }, [order])

  if (!order) return null

  // Daftar produk / kategori Daisuki yang belum dimasukkan ke dalam pengajuan ini
  const currentProductIds = new Set(currentItems.map((item) => item.product_id))
  const unaddedProducts = availableProducts.filter(
    (product) => !currentProductIds.has(product.id),
  )

  const handleAddProduct = (product: Product) => {
    setCurrentItems((prev) => [
      ...prev,
      {
        product_id: product.id,
        product_name: product.name,
        product_unit: product.unit,
        central_stock: product.central_stock,
      },
    ])
    setQuantities((prev) => ({
      ...prev,
      [product.id]: prev[product.id] || 10,
    }))
  }

  const handleRemoveProduct = (productId: string) => {
    setCurrentItems((prev) =>
      prev.filter((item) => item.product_id !== productId),
    )
    setQuantities((prev) => {
      const next = { ...prev }
      delete next[productId]
      return next
    })
  }

  const items = currentItems
    .filter((item) => (quantities[item.product_id] ?? 0) > 0)
    .map((item) => ({
      product_id: item.product_id,
      qty_requested: quantities[item.product_id],
    }))

  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-ink-900/45" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 max-h-[92vh] w-[calc(100%-1rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto overflow-x-hidden rounded-lg border border-line bg-surface shadow-xs p-5 shadow-xl focus-visible:outline-2 focus-visible:outline-ume">
          <Dialog.Title className="font-display text-xl font-semibold text-ink-900">
            Edit pengajuan {order.order_no}
          </Dialog.Title>
          <Dialog.Description className="mt-1 text-sm text-muted">
            Atur jumlah barang sebelum admin menyetujui pesanan. Anda juga dapat
            menambahkan kategori produk lain di bawah.
          </Dialog.Description>
          <div className="mt-5 space-y-3">
            {currentItems.map((item) => {
              const qty = quantities[item.product_id] ?? 0
              return (
                <div
                  key={item.product_id}
                  className="flex items-center justify-between gap-3 rounded-md border border-line bg-paper/40 p-3 text-sm font-medium text-ink-900"
                >
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-ink-900">
                      {item.product_name}
                    </p>
                    <p className="text-xs text-muted">
                      {item.product_unit ?? 'pcs'}
                      {typeof item.central_stock === 'number'
                        ? ` · Stok pusat: ${item.central_stock.toLocaleString('id-ID')}`
                        : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setQuantities((prev) => ({
                          ...prev,
                          [item.product_id]: Math.max(0, qty - 1),
                        }))
                      }
                      className="grid size-8 place-items-center rounded border border-line bg-surface text-ink-900 hover:bg-paper active:scale-95"
                      aria-label={`Kurangi ${item.product_name}`}
                    >
                      <Minus className="size-3.5" />
                    </button>
                    <NumericStockInput
                      value={qty}
                      onChange={(val) =>
                        setQuantities((current) => ({
                          ...current,
                          [item.product_id]: val,
                        }))
                      }
                      className="h-8 w-16 rounded border border-line bg-surface px-1 text-center text-sm font-semibold tabular-nums focus-visible:outline-2 focus-visible:outline-ink-900"
                      aria-label={`Jumlah restock ${item.product_name}`}
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setQuantities((prev) => ({
                          ...prev,
                          [item.product_id]: qty + 1,
                        }))
                      }
                      className="grid size-8 place-items-center rounded border border-line bg-surface text-ink-900 hover:bg-paper active:scale-95"
                      aria-label={`Tambah ${item.product_name}`}
                    >
                      <Plus className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveProduct(item.product_id)}
                      className="grid size-8 place-items-center rounded border border-transparent text-muted hover:border-line hover:bg-surface hover:text-crit-fg transition-colors"
                      title="Hapus barang dari pengajuan"
                      aria-label={`Hapus ${item.product_name}`}
                    >
                      <X className="size-4" />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>

          {/* Section Tambah Kategori jika ada barang yang belum dimasukkan */}
          {unaddedProducts.length > 0 ? (
            <div className="mt-4 rounded-lg border border-dashed border-emerald-300 bg-emerald-50/50 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-emerald-950">
                    Kategori barang belum dimasukkan
                  </p>
                  <p className="mt-0.5 text-[11px] text-emerald-800/80">
                    Ada {unaddedProducts.length} barang lain di katalog yang bisa
                    ditambahkan ke pengajuan ini:
                  </p>
                </div>
                <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                  {unaddedProducts.length} tersedia
                </span>
              </div>

              <div className="mt-3 space-y-2">
                {unaddedProducts.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-3 rounded-md border border-emerald-200/80 bg-surface p-2.5 shadow-2xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-ink-900">
                        {p.name}
                      </p>
                      <p className="text-[11px] text-muted">
                        Stok pusat:{' '}
                        {p.central_stock.toLocaleString('id-ID')} {p.unit}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleAddProduct(p)}
                      className="inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-md bg-ink-900 px-3 py-1.5 text-xs font-semibold text-white shadow-2xs transition-all hover:bg-ink-700 active:scale-95"
                    >
                      <Plus className="size-3.5" aria-hidden="true" />
                      <span>+ Tambah Kategori</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          <label
            htmlFor="edit-order-note"
            className="mt-4 block text-sm font-semibold text-ink-900"
          >
            Catatan cabang
          </label>
          <textarea
            id="edit-order-note"
            value={note}
            maxLength={1000}
            onChange={(event) => setNote(event.target.value)}
            className="mt-2 min-h-20 w-full rounded-md border border-line bg-surface p-3 text-sm focus-visible:outline-2 focus-visible:outline-ume"
          />
          {items.length === 0 ? (
            <p role="alert" className="mt-2 text-sm text-crit-fg">
              Sisakan minimal satu barang.
            </p>
          ) : null}
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-11 rounded-md border border-line bg-surface px-4 text-sm font-semibold text-ink-900"
            >
              Kembali
            </button>
            <button
              type="button"
              disabled={pending || !items.length}
              onClick={() =>
                void onSave(order.id, note, items)
                  .then(onClose)
                  .catch(() => undefined)
              }
              className="min-h-11 rounded-md bg-ink-900 px-4 text-sm font-semibold text-white disabled:opacity-50"
            >
              {pending ? 'Menyimpan...' : 'Simpan perubahan'}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

async function prepareReceiptPhoto(file: File): Promise<string> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('Pilih foto JPG, PNG, atau WebP.')
  }
  if (file.size > 5_000_000) {
    throw new Error('Ukuran foto asli maksimal 5 MB.')
  }
  let image: ImageBitmap
  try {
    image = await createImageBitmap(file)
  } catch {
    throw new Error('Foto tidak dapat dibuka. Pilih foto lain.')
  }
  try {
    const scale = Math.min(1, 960 / Math.max(image.width, image.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.width * scale))
    canvas.height = Math.max(1, Math.round(image.height * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Foto belum dapat diproses di perangkat ini.')
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    for (const quality of [0.78, 0.65, 0.5]) {
      const dataUrl = canvas.toDataURL('image/jpeg', quality)
      if (dataUrl.length <= 680_000) return dataUrl
    }
    throw new Error('Foto masih terlalu besar. Pilih foto lain.')
  } finally {
    image.close()
  }
}

async function prepareProfilePhoto(file: File): Promise<string> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('Pilih foto JPG, PNG, atau WebP.')
  }
  if (file.size > 5_000_000) {
    throw new Error('Ukuran foto asli maksimal 5 MB.')
  }

  let image: ImageBitmap
  try {
    image = await createImageBitmap(file)
  } catch {
    throw new Error('Foto tidak dapat dibuka. Pilih file gambar lain.')
  }
  try {
    const canvas = document.createElement('canvas')
    canvas.width = 320
    canvas.height = 320
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Foto belum dapat diproses di perangkat ini.')

    const square = Math.min(image.width, image.height)
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, 320, 320)
    context.drawImage(
      image,
      (image.width - square) / 2,
      (image.height - square) / 2,
      square,
      square,
      0,
      0,
      320,
      320,
    )
    const dataUrl = canvas.toDataURL('image/jpeg', 0.82)
    if (dataUrl.length > 350_000) {
      throw new Error('Foto masih terlalu besar. Pilih foto lain.')
    }
    return dataUrl
  } finally {
    image.close()
  }
}

function ProfilePanel({
  user,
  onLogout,
}: {
  user: User
  onLogout: () => void
}) {
  const { refreshUser } = useAuth()
  const [name, setName] = useState(user.partner_name ?? '')
  const [picName, setPicName] = useState(
    user.partner_pic_name ?? user.full_name,
  )
  const [phone, setPhone] = useState(user.partner_phone ?? '')
  const [address, setAddress] = useState(user.partner_address ?? '')
  const [region, setRegion] = useState(user.partner_region ?? emptyRegion)
  const [photo, setPhoto] = useState<string | null>(user.partner_photo ?? null)
  const [photoError, setPhotoError] = useState('')
  const [isProcessingPhoto, setIsProcessingPhoto] = useState(false)

  useEffect(() => {
    setName(user.partner_name ?? '')
    setPicName(user.partner_pic_name ?? user.full_name)
    setPhone(user.partner_phone ?? '')
    setAddress(user.partner_address ?? '')
    setRegion(user.partner_region ?? emptyRegion)
    setPhoto(user.partner_photo ?? null)
  }, [user])

  const saveProfile = useMutation({
    mutationFn: async () => {
      await updateProfile({
        name: name.trim(),
        pic_name: picName.trim(),
        phone: phone.trim(),
        address: address.trim(),
        ...region,
        photo_data_url: photo,
      })
      await refreshUser()
    },
    onSuccess: () => toast.success('Profil mitra tersimpan'),
    onError: (error: unknown) => toast.error(errorMessage(error)),
  })

  async function handlePhotoChange(file: File | undefined) {
    if (!file) return
    setIsProcessingPhoto(true)
    setPhotoError('')
    try {
      setPhoto(await prepareProfilePhoto(file))
    } catch (error) {
      setPhotoError(errorMessage(error))
    } finally {
      setIsProcessingPhoto(false)
    }
  }

  return (
    <section
      aria-labelledby="profile-heading"
      className="mitra-fade-up"
    >
      <MitraSectionHeader
        id="profile-heading"
        eyebrow="Data mitra"
        title="Profil mitra"
        subtitle="Perbarui data cabang yang digunakan untuk pengiriman barang."
        icon={<UserRound className="size-6" aria-hidden="true" />}
        iconTint="peach"
      />

      <form
        className="mt-6 overflow-hidden rounded-[var(--mitra-radius-panel)] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] shadow-[var(--mitra-shadow-card)]"
        onSubmit={(event) => {
          event.preventDefault()
          saveProfile.mutate()
        }}
      >
        {/* Header Profil Netral (surface-2 solid, tanpa gradasi peach) */}
        <div className="flex flex-wrap items-center gap-5 border-b border-[var(--mitra-line)] bg-[var(--mitra-surface-2)] p-5 sm:p-7">
          {photo ? (
            <img
              src={resolveImageUrl(photo) ?? ''}
              alt="Foto profil mitra"
              className="size-24 shrink-0 rounded-full object-cover ring-4 ring-white shadow-[var(--mitra-shadow-card)]"
            />
          ) : (
            <span className="grid size-24 shrink-0 place-items-center rounded-full bg-[var(--mitra-surface)] text-[var(--mitra-brand)] ring-4 ring-white shadow-[var(--mitra-shadow-card)]">
              <Store className="size-9" aria-hidden="true" />
            </span>
          )}
          <div className="min-w-0 flex-1">
            <label
              htmlFor="profile-photo"
              className="block text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--mitra-ink-muted)]"
            >
              Foto profil
            </label>
            <input
              id="profile-photo"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              aria-describedby={
                photoError ? 'profile-photo-error' : 'profile-photo-help'
              }
              onChange={(event) => {
                void handlePhotoChange(event.target.files?.[0])
                event.target.value = ''
              }}
              className="mt-2 block max-w-full text-sm text-[var(--mitra-ink-muted)] file:mr-3 file:min-h-11 file:cursor-pointer file:rounded-[var(--mitra-radius-pill)] file:border file:border-[var(--mitra-line)] file:bg-[var(--mitra-surface)] file:px-4 file:text-sm file:font-semibold file:text-[var(--mitra-ink)] file:shadow-[var(--mitra-shadow-card)] file:transition-colors hover:file:border-[var(--mitra-brand)]/40 hover:file:bg-[var(--mitra-brand-soft)]/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--mitra-brand)]"
            />
            <p
              id="profile-photo-help"
              className="mt-2 text-xs text-[var(--mitra-ink-muted)]"
            >
              JPG, PNG, atau WebP. Foto akan dipotong persegi dan diperkecil
              otomatis.
            </p>
            {photoError ? (
              <p
                id="profile-photo-error"
                className="mt-2 text-sm font-medium text-[var(--mitra-status-crit-fg)]"
                role="alert"
              >
                {photoError}
              </p>
            ) : null}
            {photo ? (
              <MitraButton
                type="button"
                variant="danger-ghost"
                size="sm"
                onClick={() => {
                  setPhoto(null)
                  setPhotoError('')
                }}
                className="mt-2"
              >
                Hapus foto
              </MitraButton>
            ) : null}
          </div>
        </div>

        {/* Form Body */}
        <div className="space-y-6 p-5 sm:p-7">
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            <div data-tour="profile-section" className="group">
              <label
                htmlFor="profile-name"
                className="block text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--mitra-ink-muted)] transition-colors group-focus-within:text-[var(--mitra-brand)]"
              >
                Nama mitra
              </label>
              <input
                id="profile-name"
                required
                minLength={2}
                maxLength={120}
                value={name}
                onChange={(event) => setName(event.target.value)}
                className="mt-1.5 min-h-12 w-full rounded-[var(--mitra-radius-input)] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] px-3.5 text-base text-[var(--mitra-ink)] transition-colors focus:border-[var(--mitra-brand)] focus:outline-none focus:ring-2 focus:ring-[var(--mitra-brand)]/20"
              />
            </div>

            <div className="group">
              <label
                htmlFor="profile-pic"
                className="block text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--mitra-ink-muted)] transition-colors group-focus-within:text-[var(--mitra-brand)]"
              >
                Nama PIC
              </label>
              <input
                id="profile-pic"
                required
                minLength={2}
                maxLength={120}
                value={picName}
                onChange={(event) => setPicName(event.target.value)}
                className="mt-1.5 min-h-12 w-full rounded-[var(--mitra-radius-input)] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] px-3.5 text-base text-[var(--mitra-ink)] transition-colors focus:border-[var(--mitra-brand)] focus:outline-none focus:ring-2 focus:ring-[var(--mitra-brand)]/20"
              />
            </div>

            <div className="group">
              <label
                htmlFor="profile-phone"
                className="block text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--mitra-ink-muted)] transition-colors group-focus-within:text-[var(--mitra-brand)]"
              >
                Nomor telepon
              </label>
              <input
                id="profile-phone"
                type="tel"
                inputMode="tel"
                required
                minLength={8}
                maxLength={24}
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                placeholder="Contoh: 081234567890"
                className="mt-1.5 min-h-12 w-full rounded-[var(--mitra-radius-input)] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] px-3.5 text-base text-[var(--mitra-ink)] placeholder:text-[var(--mitra-ink-muted)]/70 transition-colors focus:border-[var(--mitra-brand)] focus:outline-none focus:ring-2 focus:ring-[var(--mitra-brand)]/20"
              />
            </div>

            <div className="group sm:col-span-2 lg:col-span-3">
              <label
                htmlFor="profile-address"
                className="block text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--mitra-ink-muted)] transition-colors group-focus-within:text-[var(--mitra-brand)]"
              >
                Alamat
              </label>
              <textarea
                id="profile-address"
                required
                minLength={5}
                maxLength={500}
                rows={4}
                value={address}
                onChange={(event) => setAddress(event.target.value)}
                className="mt-1.5 w-full resize-y rounded-[var(--mitra-radius-input)] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] p-3.5 text-base text-[var(--mitra-ink)] transition-colors focus:border-[var(--mitra-brand)] focus:outline-none focus:ring-2 focus:ring-[var(--mitra-brand)]/20"
              />
            </div>
          </div>

          <div>
            <RegionPicker
              idPrefix="profile-region"
              value={region}
              onChange={setRegion}
              theme="mitra"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--mitra-line)] pt-5">
            <MitraButton
              type="submit"
              variant="primary"
              disabled={saveProfile.isPending || isProcessingPhoto}
              className="w-full sm:w-auto"
            >
              {saveProfile.isPending || isProcessingPhoto ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <Save className="size-4" aria-hidden="true" />
              )}
              <span>Simpan profil</span>
            </MitraButton>

            <MitraButton
              type="button"
              variant="danger-ghost"
              onClick={onLogout}
              className="w-full border border-[var(--mitra-line)] sm:w-auto"
            >
              <LogOut className="size-4" aria-hidden="true" />
              <span>Keluar dari akun</span>
            </MitraButton>
          </div>
        </div>
      </form>
    </section>
  )
}

function formatOrderDate(dateInput: string | Date | null | undefined): string {
  if (!dateInput) return 'Tanggal pesanan tidak tersedia'
  const date = typeof dateInput === 'string' ? new Date(dateInput) : dateInput
  if (Number.isNaN(date.getTime())) return 'Tanggal pesanan tidak tersedia'

  const formatted = new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(date)

  return formatted.charAt(0).toUpperCase() + formatted.slice(1)
}

function formatOrderTime(dateInput: string | Date | null | undefined): string {
  if (!dateInput) return ''
  const date = typeof dateInput === 'string' ? new Date(dateInput) : dateInput
  if (Number.isNaN(date.getTime())) return ''

  return new Intl.DateTimeFormat('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date)
}

function formatDetailedDateTime(
  dateInput: string | Date | null | undefined,
): string {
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

function formatCompactDateTime(
  dateInput: string | Date | null | undefined,
): string {
  if (!dateInput) return 'Waktu tidak tersedia'
  const date = typeof dateInput === 'string' ? new Date(dateInput) : dateInput
  if (Number.isNaN(date.getTime())) return 'Waktu tidak tersedia'

  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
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

function formatWeekDateRange(weekDays: Date[]): string {
  if (weekDays.length < 7) return ''
  const first = weekDays[0]
  const last = weekDays[6]
  const firstDay = first.getDate()
  const lastDay = last.getDate()
  const firstMonth = first.toLocaleDateString('id-ID', { month: 'short' })
  const lastMonth = last.toLocaleDateString('id-ID', { month: 'short' })
  const year = last.getFullYear()

  return firstMonth === lastMonth
    ? `${firstDay} – ${lastDay} ${lastMonth} ${year}`
    : `${firstDay} ${firstMonth} – ${lastDay} ${lastMonth} ${year}`
}

function formatDayDate(dateInput: Date | string): string {
  const date =
    typeof dateInput === 'string'
      ? new Date(dateInput + 'T12:00:00')
      : dateInput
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
        ? 'Laporan Fisik'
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

interface MitraLogsPanelProps {
  query: ReturnType<typeof useQuery<StockLog[]>>
  partnerName: string
}

function MitraLogsPanel({ query, partnerName }: MitraLogsPanelProps) {
  const [weekOffset, setWeekOffset] = useState(0)
  const [selectedDateStr, setSelectedDateStr] = useState<string | null>(null)
  const [selectedBatch, setSelectedBatch] = useState<StockLogBatch | null>(null)
  const [viewMode, setViewMode] = useState<'calendar' | 'list'>('calendar')
  const [search, setSearch] = useState('')
  const [selectedProduct, setSelectedProduct] = useState('all')
  const [selectedSource, setSelectedSource] = useState('all')

  const logs = useMemo(() => query.data ?? [], [query.data])

  const latestUpdate = logs[0]?.created_at

  const weekDays = useMemo(() => getWeekDays(weekOffset), [weekOffset])

  const logsByDate = useMemo(() => {
    const map = new Map<string, StockLog[]>()
    for (const log of logs) {
      const key = toLocalDateStr(log.created_at)
      const list = map.get(key)
      if (list) list.push(log)
      else map.set(key, [log])
    }
    return map
  }, [logs])

  const activeWeekLogs = useMemo(() => {
    const result: StockLog[] = []
    for (const d of weekDays) {
      const list = logsByDate.get(toLocalDateStr(d))
      if (list) result.push(...list)
    }
    return result
  }, [weekDays, logsByDate])

  const todayStr = useMemo(() => toLocalDateStr(new Date()), [])

  const activeDateStr = useMemo(() => {
    const currentWeekDates = weekDays.map((d) => toLocalDateStr(d))
    if (selectedDateStr && currentWeekDates.includes(selectedDateStr)) {
      return selectedDateStr
    }
    if (currentWeekDates.includes(todayStr)) {
      return todayStr
    }
    for (let i = currentWeekDates.length - 1; i >= 0; i--) {
      const dStr = currentWeekDates[i]
      if ((logsByDate.get(dStr)?.length ?? 0) > 0) {
        return dStr
      }
    }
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

  const productOptions = useMemo(() => {
    const names = new Set(logs.map((log) => log.product_name))
    return Array.from(names).sort()
  }, [logs])

  const filteredLogs = useMemo(() => {
    return logs.filter((log) => {
      const matchesSearch =
        search.trim() === '' ||
        log.product_name.toLowerCase().includes(search.toLowerCase())

      const matchesProduct =
        selectedProduct === 'all' || log.product_name === selectedProduct

      const matchesSource =
        selectedSource === 'all' || log.source === selectedSource

      return matchesSearch && matchesProduct && matchesSource
    })
  }, [logs, search, selectedProduct, selectedSource])

  function handleExportCsv() {
    if (!filteredLogs.length) {
      toast.error('Tidak ada catatan log untuk diekspor')
      return
    }

    const headers = [
      'ID',
      'Waktu',
      'Produk',
      'Tipe Aktivitas',
      'Stok Sebelum',
      'Stok Sesudah',
      'Perubahan (Delta)',
    ]

    const rows = filteredLogs.map((log) => {
      const sourceLabel =
        log.source === 'manual_update'
          ? 'Laporan stok mitra'
          : log.source === 'order_received'
            ? 'Pesanan diterima'
            : 'Penyesuaian'
      const deltaText =
        log.delta > 0
          ? `-${log.delta}`
          : log.delta < 0
            ? `+${Math.abs(log.delta)}`
            : '0'

      return [
        log.id,
        `"${formatDetailedDateTime(log.created_at)}"`,
        `"${log.product_name.replace(/"/g, '""')}"`,
        `"${sourceLabel}"`,
        log.qty_before,
        log.qty_after,
        deltaText,
      ]
    })

    const csvContent =
      '\uFEFF' +
      [headers.join(','), ...rows.map((r) => r.join(','))].join('\r\n')

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    const fileName = `log_stok_${partnerName.replace(/\s+/g, '_').toLowerCase()}_${new Date().toISOString().slice(0, 10)}.csv`

    link.setAttribute('href', url)
    link.setAttribute('download', fileName)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
    toast.success('File CSV berhasil diunduh')
  }

  const totalDayConsumed = activeDateLogs.reduce(
    (sum, l) => (l.delta > 0 ? sum + l.delta : sum),
    0,
  )
  const totalDayRestocked = activeDateLogs.reduce(
    (sum, l) => (l.delta < 0 ? sum + Math.abs(l.delta) : sum),
    0,
  )

  const hasActiveListFilter =
    search.trim() !== '' || selectedProduct !== 'all' || selectedSource !== 'all'

  const summaryLogs = viewMode === 'calendar' ? activeWeekLogs : filteredLogs

  const totalConsumed = useMemo(
    () =>
      summaryLogs.reduce(
        (sum, log) => (log.delta > 0 ? sum + log.delta : sum),
        0,
      ),
    [summaryLogs],
  )

  const totalReceived = useMemo(
    () =>
      summaryLogs.reduce(
        (sum, log) => (log.delta < 0 ? sum + Math.abs(log.delta) : sum),
        0,
      ),
    [summaryLogs],
  )

  const summaryScopeLabel =
    viewMode === 'calendar'
      ? formatWeekDateRange(weekDays)
      : hasActiveListFilter
        ? 'Sesuai filter aktif'
        : 'Semua catatan'

  return (
    <section
      aria-labelledby="mitra-logs-title"
      className="mitra-fade-up space-y-5"
    >
      {/* Header & Controls */}
      <div data-tour="stock-log-panel">
        <MitraSectionHeader
          id="mitra-logs-title"
          title="Log stok"
          subtitle="Riwayat barang keluar dari laporan fisik dan barang masuk dari restock."
          icon={<History className="size-6" aria-hidden="true" />}
          iconTint="lavender"
          action={
            <div className="flex flex-wrap items-center justify-between gap-2.5 sm:justify-end">
              {/* Segmented control pill Kalender / Daftar dengan indikator geser halus */}
              <div
                role="group"
                aria-label="Mode tampilan log stok"
                className="relative grid grid-cols-2 rounded-[var(--mitra-radius-pill)] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] p-1 shadow-[var(--mitra-shadow-card)]"
              >
                <span
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-y-1 left-1 w-[calc(50%-0.25rem)] rounded-[var(--mitra-radius-pill)] bg-[var(--mitra-ink)] transition-transform duration-200 ease-[var(--mitra-ease)] ${
                    viewMode === 'list' ? 'translate-x-full' : 'translate-x-0'
                  }`}
                />
                <button
                  type="button"
                  onClick={() => setViewMode('calendar')}
                  aria-pressed={viewMode === 'calendar'}
                  className={`relative z-10 inline-flex min-h-10 cursor-pointer items-center justify-center gap-1.5 rounded-[var(--mitra-radius-pill)] px-3.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--mitra-brand)] ${
                    viewMode === 'calendar'
                      ? 'text-white'
                      : 'text-[var(--mitra-ink-muted)] hover:text-[var(--mitra-ink)]'
                  }`}
                >
                  <Calendar className="size-3.5" aria-hidden="true" />
                  <span>Kalender</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('list')}
                  aria-pressed={viewMode === 'list'}
                  className={`relative z-10 inline-flex min-h-10 cursor-pointer items-center justify-center gap-1.5 rounded-[var(--mitra-radius-pill)] px-3.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--mitra-brand)] ${
                    viewMode === 'list'
                      ? 'text-white'
                      : 'text-[var(--mitra-ink-muted)] hover:text-[var(--mitra-ink)]'
                  }`}
                >
                  <Clock className="size-3.5" aria-hidden="true" />
                  <span>Daftar</span>
                </button>
              </div>

              <MitraButton
                type="button"
                variant="secondary"
                size="sm"
                onClick={handleExportCsv}
                disabled={filteredLogs.length === 0}
              >
                <Download className="size-4" aria-hidden="true" />
                <span>Unduh CSV</span>
              </MitraButton>
            </div>
          }
        />
      </div>

      {query.isError ? (
        <ErrorState
          message={errorMessage(query.error)}
          onRetry={() => void query.refetch()}
        />
      ) : null}

      {/* 3 Stat Cards Bersih (putih + border line, tanpa 3 blok pastel berbeda) */}
      <div className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:mx-0 sm:grid sm:grid-cols-3 sm:overflow-visible sm:px-0 sm:pb-0">
        <div className="mitra-fade-up mitra-stagger-1 min-w-[220px] shrink-0 snap-start rounded-[var(--mitra-radius-card)] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] p-4 shadow-[var(--mitra-shadow-card)] sm:min-w-0 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--mitra-ink-muted)]">
              Stok keluar
            </p>
            <span
              aria-hidden="true"
              className="grid size-8 place-items-center rounded-full bg-[var(--mitra-surface-2)] text-[var(--mitra-status-crit-fg)]"
            >
              <ArrowUp className="size-4" />
            </span>
          </div>
          <p className="num mt-2 font-[var(--mitra-font-display)] text-2xl font-extrabold tabular-nums tracking-tight text-[var(--mitra-ink)] sm:text-3xl">
            {query.isLoading ? '…' : `${totalConsumed.toLocaleString('id-ID')} pcs`}
          </p>
          <p className="mt-1 text-xs font-medium tabular-nums text-[var(--mitra-ink-muted)]">
            {summaryScopeLabel}
          </p>
        </div>

        <div className="mitra-fade-up mitra-stagger-2 min-w-[220px] shrink-0 snap-start rounded-[var(--mitra-radius-card)] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] p-4 shadow-[var(--mitra-shadow-card)] sm:min-w-0 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--mitra-ink-muted)]">
              Stok masuk
            </p>
            <span
              aria-hidden="true"
              className="grid size-8 place-items-center rounded-full bg-[var(--mitra-surface-2)] text-[var(--mitra-status-ok-fg)]"
            >
              <ArrowDown className="size-4" />
            </span>
          </div>
          <p className="num mt-2 font-[var(--mitra-font-display)] text-2xl font-extrabold tabular-nums tracking-tight text-[var(--mitra-ink)] sm:text-3xl">
            {query.isLoading ? '…' : `${totalReceived.toLocaleString('id-ID')} pcs`}
          </p>
          <p className="mt-1 text-xs font-medium tabular-nums text-[var(--mitra-ink-muted)]">
            {summaryScopeLabel}
          </p>
        </div>

        <div className="mitra-fade-up mitra-stagger-3 min-w-[230px] shrink-0 snap-start rounded-[var(--mitra-radius-card)] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] p-4 shadow-[var(--mitra-shadow-card)] sm:min-w-0 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--mitra-ink-muted)]">
              Laporan terakhir
            </p>
            <span
              aria-hidden="true"
              className="grid size-8 place-items-center rounded-full bg-[var(--mitra-surface-2)] text-[var(--mitra-ink-muted)]"
            >
              <Clock className="size-4" />
            </span>
          </div>
          <p className="num mt-2 font-[var(--mitra-font-display)] text-xl font-extrabold tabular-nums tracking-tight text-[var(--mitra-ink)] sm:text-2xl">
            {query.isLoading
              ? '…'
              : latestUpdate
                ? new Date(latestUpdate).toLocaleDateString('id-ID', {
                    day: 'numeric',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                : '—'}
          </p>
          <p className="mt-1 text-xs font-medium tabular-nums text-[var(--mitra-ink-muted)]">
            {query.isLoading
              ? ''
              : viewMode === 'calendar'
                ? `${summaryLogs.length.toLocaleString('id-ID')} catatan pekan ini`
                : `${summaryLogs.length.toLocaleString('id-ID')} catatan`}
          </p>
        </div>
      </div>

      {query.isLoading ? (
        <div className="rounded-[var(--mitra-radius-card)] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] p-10 shadow-[var(--mitra-shadow-card)]">
          <LoadingState label="Memuat riwayat log perubahan..." />
        </div>
      ) : logs.length === 0 ? (
        <div className="rounded-[var(--mitra-radius-card)] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] p-8 shadow-[var(--mitra-shadow-card)]">
          <EmptyState
            title="Belum ada riwayat perubahan"
            description="Catatan perubahan stok fisik harian dan konfirmasi penerimaan pesanan restock akan otomatis tercatat di sini."
          />
        </div>
      ) : viewMode === 'calendar' ? (
        /* TAMPILAN KALENDER MINGGUAN + AKTIVITAS HARI TERPILIH */
        <div className="overflow-hidden rounded-[var(--mitra-radius-card)] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] shadow-[var(--mitra-shadow-card)]">
          {/* Bar Navigasi Minggu */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--mitra-line)] px-4 py-3.5 sm:px-5 sm:py-4">
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--mitra-ink-muted)]">
                {weekOffset === 0
                  ? 'Minggu ini'
                  : weekOffset === -1
                    ? 'Minggu kemarin'
                    : `${Math.abs(weekOffset)} minggu lalu`}
              </p>
              <p className="font-[var(--mitra-font-display)] text-base font-bold tabular-nums text-[var(--mitra-ink)] sm:text-lg">
                {formatWeekDateRange(weekDays)}
              </p>
            </div>

            <div className="flex items-center gap-2">
              {weekOffset !== 0 ? (
                <MitraButton
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setWeekOffset(0)
                    setSelectedDateStr(todayStr)
                    setSelectedBatch(null)
                  }}
                >
                  Hari ini
                </MitraButton>
              ) : null}

              <button
                type="button"
                onClick={() => {
                  setWeekOffset((w) => w - 1)
                  setSelectedBatch(null)
                }}
                className="mitra-press inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[var(--mitra-line)] bg-[var(--mitra-surface)] text-[var(--mitra-ink)] shadow-[var(--mitra-shadow-card)] transition-colors hover:border-[var(--mitra-brand)]/40 hover:bg-[var(--mitra-brand-soft)]/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--mitra-brand)] sm:size-10"
                title="Minggu sebelumnya"
                aria-label="Minggu sebelumnya"
              >
                <ChevronLeft className="size-4" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setWeekOffset((w) => Math.min(0, w + 1))
                  setSelectedBatch(null)
                }}
                disabled={weekOffset >= 0}
                className={`mitra-press inline-flex size-11 shrink-0 items-center justify-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--mitra-brand)] sm:size-10 ${
                  weekOffset >= 0
                    ? 'cursor-not-allowed border-[var(--mitra-line)]/60 bg-[var(--mitra-bg-app)]/60 text-[var(--mitra-ink-muted)]/40'
                    : 'cursor-pointer border-[var(--mitra-line)] bg-[var(--mitra-surface)] text-[var(--mitra-ink)] shadow-[var(--mitra-shadow-card)] hover:border-[var(--mitra-brand)]/40 hover:bg-[var(--mitra-brand-soft)]/40'
                }`}
                title={
                  weekOffset >= 0
                    ? 'Sudah berada di minggu ini'
                    : 'Minggu berikutnya'
                }
                aria-label="Minggu berikutnya"
              >
                <ChevronRight className="size-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Strip 7 Hari */}
          <div className="border-b border-[var(--mitra-line)] bg-[var(--mitra-bg-app)]/55 p-2.5 sm:px-5 sm:py-4">
            <div className="grid grid-cols-7 gap-1 sm:gap-2">
              {weekDays.map((d, index) => {
                const dStr = toLocalDateStr(d)
                const isSelected = dStr === activeDateStr
                const isToday = dStr === todayStr
                const count = logsByDate.get(dStr)?.length ?? 0
                const dayNameShort = [
                  'Sen',
                  'Sel',
                  'Rab',
                  'Kam',
                  'Jum',
                  'Sab',
                  'Min',
                ][index]
                const dayNameFull = [
                  'Senin',
                  'Selasa',
                  'Rabu',
                  'Kamis',
                  'Jumat',
                  'Sabtu',
                  'Minggu',
                ][index]
                const dayNumber = d.getDate()

                return (
                  <button
                    key={dStr}
                    type="button"
                    onClick={() => {
                      setSelectedDateStr(dStr)
                      setSelectedBatch(null)
                    }}
                    aria-label={`${dayNameFull}, ${d.toLocaleDateString('id-ID', { day: 'numeric', month: 'long' })}, ${count} catatan${isToday ? ', hari ini' : ''}`}
                    aria-pressed={isSelected}
                    className={`mitra-press flex min-h-16 min-w-0 cursor-pointer flex-col items-center justify-center rounded-[var(--mitra-radius-input)] border px-0.5 py-2 text-center transition-all focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--mitra-brand)] sm:min-h-[82px] sm:justify-between sm:px-2 sm:py-2.5 ${
                      isSelected
                        ? 'border-transparent bg-[var(--mitra-ink)] text-white shadow-[var(--mitra-shadow-card)]'
                        : isToday
                          ? 'border-[var(--mitra-brand)]/45 bg-[var(--mitra-surface)] text-[var(--mitra-ink)] hover:border-[var(--mitra-brand)]'
                          : count > 0
                            ? 'border-[var(--mitra-line)] bg-[var(--mitra-surface)] text-[var(--mitra-ink)] hover:border-[var(--mitra-ink)]/30'
                            : 'border-transparent bg-transparent text-[var(--mitra-ink-muted)]/70 hover:border-[var(--mitra-line)] hover:bg-[var(--mitra-surface)]/70'
                    }`}
                  >
                    <span
                      className={`text-[11px] font-semibold sm:text-xs ${
                        isSelected
                          ? 'text-white/75'
                          : count > 0 || isToday
                            ? 'text-[var(--mitra-ink-muted)]'
                            : 'text-[var(--mitra-ink-muted)]/60'
                      }`}
                    >
                      <span className="md:hidden">{dayNameShort}</span>
                      <span className="hidden md:inline">{dayNameFull}</span>
                    </span>

                    <span
                      className={`num my-0.5 font-[var(--mitra-font-display)] text-base font-extrabold tabular-nums sm:text-lg ${
                        isSelected
                          ? 'text-white'
                          : count > 0 || isToday
                            ? 'text-[var(--mitra-ink)]'
                            : 'text-[var(--mitra-ink-muted)]/70'
                      }`}
                    >
                      {dayNumber}
                    </span>

                    <div className="flex h-4 items-center justify-center">
                      {count > 0 ? (
                        <>
                          <span
                            className={`inline-flex items-center gap-0.5 text-[10px] font-bold tabular-nums sm:hidden ${
                              isSelected
                                ? 'text-white'
                                : 'text-[var(--mitra-status-ok-fg)]'
                            }`}
                          >
                            <span
                              className={`size-1.5 rounded-full ${
                                isSelected
                                  ? 'bg-white'
                                  : 'bg-[var(--mitra-status-ok-dot)]'
                              }`}
                              aria-hidden="true"
                            />
                            {count}
                          </span>
                          <span
                            className={`hidden items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums sm:inline-flex ${
                              isSelected
                                ? 'bg-white/15 text-white'
                                : 'bg-[var(--mitra-status-ok-bg)] text-[var(--mitra-status-ok-fg)]'
                            }`}
                          >
                            <span
                              className={`size-1.5 rounded-full ${
                                isSelected
                                  ? 'bg-white'
                                  : 'bg-[var(--mitra-status-ok-dot)]'
                              }`}
                              aria-hidden="true"
                            />
                            {count} log
                          </span>
                        </>
                      ) : isToday ? (
                        <span
                          className={`text-[10px] font-bold ${
                            isSelected
                              ? 'text-white/90'
                              : 'text-[var(--mitra-brand)]'
                          }`}
                        >
                          <span className="sm:hidden">Kini</span>
                          <span className="hidden sm:inline">Hari ini</span>
                        </span>
                      ) : (
                        <span
                          className={`text-[10px] ${
                            isSelected
                              ? 'text-white/40'
                              : 'text-[var(--mitra-ink-muted)]/40'
                          }`}
                          aria-hidden="true"
                        >
                          —
                        </span>
                      )}
                    </div>
                  </button>
                )
              })}
            </div>
          </div>

          {/* Detail Aktivitas Hari Terpilih */}
          <div className="p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-4">
              <div>
                <h2 className="font-[var(--mitra-font-display)] text-base font-bold text-[var(--mitra-ink)] sm:text-lg">
                  {formatDayDate(activeDateObj)}
                </h2>
                <p className="mt-0.5 text-xs text-[var(--mitra-ink-muted)]">
                  {dayBatches.length > 0
                    ? `${activeDateLogs.length} catatan dalam ${dayBatches.length} sesi`
                    : 'Tidak ada catatan perubahan stok pada tanggal ini'}
                </p>
              </div>

              {activeDateLogs.length > 0 ? (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {totalDayConsumed > 0 ? (
                    <MitraStatusChip tone="habis">
                      <ArrowUp className="size-3" aria-hidden="true" />
                      <span className="tabular-nums">
                        Keluar {totalDayConsumed.toLocaleString('id-ID')} pcs
                      </span>
                    </MitraStatusChip>
                  ) : null}
                  {totalDayRestocked > 0 ? (
                    <MitraStatusChip tone="aman">
                      <ArrowDown className="size-3" aria-hidden="true" />
                      <span className="tabular-nums">
                        Masuk {totalDayRestocked.toLocaleString('id-ID')} pcs
                      </span>
                    </MitraStatusChip>
                  ) : null}
                </div>
              ) : null}
            </div>

            {dayBatches.length === 0 ? (
              <div className="rounded-[var(--mitra-radius-card)] border-2 border-dashed border-[var(--mitra-line)] bg-[var(--mitra-bg-app)]/50 px-4 py-8 text-center">
                <p className="font-[var(--mitra-font-display)] text-sm font-bold text-[var(--mitra-ink)]">
                  Belum ada aktivitas stok
                </p>
                <p className="mt-1 text-xs text-[var(--mitra-ink-muted)]">
                  Pilih tanggal lain yang memiliki penanda log di kalender di atas untuk melihat rinciannya.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[var(--mitra-line)] overflow-hidden rounded-[var(--mitra-radius-card)] border border-[var(--mitra-line)] bg-[var(--mitra-surface)]">
                {dayBatches.map((batch) => {
                  const isIncoming =
                    batch.source === 'order_received' ||
                    (batch.totalRestocked > 0 && batch.totalConsumed === 0)
                  return (
                    <button
                      key={batch.key}
                      type="button"
                      onClick={() => setSelectedBatch(batch)}
                      className="group flex min-h-16 w-full cursor-pointer items-center justify-between gap-3 bg-[var(--mitra-surface)] px-3.5 py-3.5 text-left transition-colors hover:bg-[var(--mitra-bg-app)]/60 focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[var(--mitra-brand)] sm:px-4"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        <span
                          aria-hidden="true"
                          className={`grid size-10 shrink-0 place-items-center rounded-full ${
                            isIncoming
                              ? 'bg-[var(--mitra-status-ok-bg)] text-[var(--mitra-status-ok-fg)]'
                              : 'bg-[var(--mitra-status-crit-bg)] text-[var(--mitra-status-crit-fg)]'
                          }`}
                        >
                          {isIncoming ? (
                            <ArrowDown className="size-4" />
                          ) : (
                            <ArrowUp className="size-4" />
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="num font-[var(--mitra-font-display)] text-sm font-bold tabular-nums text-[var(--mitra-ink)] sm:text-base">
                              {batch.timeFormatted}
                            </span>
                            <MitraStatusChip
                              tone={isIncoming ? 'aman' : 'packing'}
                            >
                              {batch.sourceLabel}
                            </MitraStatusChip>
                          </div>
                          <p className="mt-0.5 truncate text-xs text-[var(--mitra-ink-muted)]">
                            {batch.totalItems} produk tercatat — ketuk untuk lihat rincian
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <div className="flex flex-col items-end gap-0.5 text-right font-[var(--mitra-font-display)] text-sm font-extrabold tabular-nums sm:flex-row sm:items-center sm:gap-2 sm:text-base">
                          {batch.totalConsumed > 0 ? (
                            <span className="text-[var(--mitra-status-crit-fg)]">
                              −{batch.totalConsumed.toLocaleString('id-ID')} pcs
                            </span>
                          ) : null}
                          {batch.totalRestocked > 0 ? (
                            <span className="text-[var(--mitra-status-ok-fg)]">
                              +{batch.totalRestocked.toLocaleString('id-ID')} pcs
                            </span>
                          ) : null}
                        </div>
                        <ChevronRight
                          className="size-4 shrink-0 text-[var(--mitra-ink-muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--mitra-brand)]"
                          aria-hidden="true"
                        />
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          <BatchDetailModal
            batch={selectedBatch}
            partnerName={partnerName}
            dateLabel={formatDayDate(activeDateObj)}
            open={Boolean(selectedBatch)}
            theme="mitra"
            onOpenChange={(isOpen) => {
              if (!isOpen) setSelectedBatch(null)
            }}
          />
        </div>
      ) : (
        /* SEMUA LOG: Daftar lengkap dengan filter dan pencarian */
        <div className="overflow-hidden rounded-[var(--mitra-radius-card)] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] shadow-[var(--mitra-shadow-card)]">
          <div className="flex flex-col gap-3 border-b border-[var(--mitra-line)] bg-[var(--mitra-bg-app)]/55 p-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-baseline justify-between gap-2 lg:block">
              <h2 className="font-[var(--mitra-font-display)] text-base font-bold text-[var(--mitra-ink)]">
                Semua catatan
              </h2>
              <p className="text-xs tabular-nums text-[var(--mitra-ink-muted)] lg:mt-0.5">
                {filteredLogs.length.toLocaleString('id-ID')} dari{' '}
                {logs.length.toLocaleString('id-ID')} catatan
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
              <div className="relative col-span-2 sm:w-52">
                <Search
                  className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-[var(--mitra-ink-muted)]"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  aria-label="Cari produk dalam catatan stok"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari produk..."
                  className="h-11 w-full rounded-[var(--mitra-radius-input)] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] pl-10 pr-3 text-base text-[var(--mitra-ink)] placeholder:text-[var(--mitra-ink-muted)] focus-visible:border-[var(--mitra-brand)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--mitra-brand)] sm:text-sm"
                />
              </div>

              {productOptions.length > 1 ? (
                <select
                  value={selectedProduct}
                  onChange={(e) => setSelectedProduct(e.target.value)}
                  className="h-11 min-w-0 rounded-[var(--mitra-radius-input)] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] px-3 text-sm text-[var(--mitra-ink)] focus-visible:border-[var(--mitra-brand)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--mitra-brand)]"
                  aria-label="Filter berdasarkan produk"
                >
                  <option value="all">Semua Produk</option>
                  {productOptions.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              ) : null}

              <select
                value={selectedSource}
                onChange={(e) => setSelectedSource(e.target.value)}
                className={`h-11 min-w-0 rounded-[var(--mitra-radius-input)] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] px-3 text-sm text-[var(--mitra-ink)] focus-visible:border-[var(--mitra-brand)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--mitra-brand)] ${productOptions.length > 1 ? '' : 'col-span-2'}`}
                aria-label="Filter berdasarkan tipe aktivitas"
              >
                <option value="all">Semua Tipe</option>
                <option value="manual_update">Laporan stok</option>
                <option value="order_received">Barang diterima</option>
              </select>

              {hasActiveListFilter ? (
                <MitraButton
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setSearch('')
                    setSelectedProduct('all')
                    setSelectedSource('all')
                  }}
                  className="col-span-2 sm:col-span-1"
                >
                  Reset filter
                </MitraButton>
              ) : null}
            </div>
          </div>

          {filteredLogs.length === 0 ? (
            <div className="p-8">
              <EmptyState
                title="Tidak ada log yang cocok"
                description="Coba ubah kata kunci pencarian atau reset filter untuk melihat catatan log lainnya."
              />
            </div>
          ) : (
            <div className="divide-y divide-[var(--mitra-line)]">
              {filteredLogs.map((log) => {
                const isConsumption = log.delta > 0
                const isRestock = log.delta < 0
                const sourceLabel =
                  log.source === 'manual_update'
                    ? 'Laporan stok'
                    : log.source === 'order_received'
                      ? 'Barang diterima'
                      : 'Penyesuaian stok'

                return (
                  <article
                    key={log.id}
                    className="flex flex-col gap-2.5 px-4 py-3.5 transition-colors hover:bg-[var(--mitra-bg-app)]/50 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <span
                        aria-hidden="true"
                        className={`grid size-9 shrink-0 place-items-center rounded-full ${
                          isRestock
                            ? 'bg-[var(--mitra-status-ok-bg)] text-[var(--mitra-status-ok-fg)]'
                            : isConsumption
                              ? 'bg-[var(--mitra-status-crit-bg)] text-[var(--mitra-status-crit-fg)]'
                              : 'bg-[var(--mitra-bg-app)] text-[var(--mitra-ink-muted)]'
                        }`}
                      >
                        {isRestock ? (
                          <ArrowDown className="size-4" />
                        ) : (
                          <ArrowUp className="size-4" />
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-[var(--mitra-font-display)] text-sm font-bold leading-snug text-[var(--mitra-ink)]">
                          {log.product_name}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[var(--mitra-ink-muted)]">
                          <span className="font-semibold tabular-nums text-[var(--mitra-ink)]">
                            <span className="sm:hidden">
                              {formatCompactDateTime(log.created_at)}
                            </span>
                            <span className="hidden sm:inline">
                              {formatDetailedDateTime(log.created_at)}
                            </span>
                          </span>
                          <MitraStatusChip
                            tone={isRestock ? 'aman' : 'packing'}
                          >
                            {sourceLabel}
                          </MitraStatusChip>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-3 pl-12 sm:justify-end sm:pl-0">
                      <div className="flex items-center gap-1.5 text-xs tabular-nums text-[var(--mitra-ink-muted)] sm:text-sm">
                        <span className="sm:hidden">Stok</span>
                        <span className="font-semibold text-[var(--mitra-ink)]">
                          {log.qty_before.toLocaleString('id-ID')}
                        </span>
                        <span className="text-xs" aria-hidden="true">
                          →
                        </span>
                        <span className="font-bold text-[var(--mitra-ink)]">
                          {log.qty_after.toLocaleString('id-ID')} pcs
                        </span>
                      </div>
                      <span
                        className={`num min-w-[74px] rounded-[var(--mitra-radius-pill)] px-2.5 py-1 text-center font-[var(--mitra-font-display)] text-sm font-extrabold tabular-nums ${
                          isConsumption
                            ? 'bg-[var(--mitra-status-crit-bg)] text-[var(--mitra-status-crit-fg)]'
                            : isRestock
                              ? 'bg-[var(--mitra-status-ok-bg)] text-[var(--mitra-status-ok-fg)]'
                              : 'bg-[var(--mitra-bg-app)] text-[var(--mitra-ink-muted)]'
                        }`}
                      >
                        {isConsumption
                          ? `−${log.delta.toLocaleString('id-ID')}`
                          : isRestock
                            ? `+${Math.abs(log.delta).toLocaleString('id-ID')}`
                            : '0'}
                      </span>
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </div>
      )}
    </section>
  )
}

function MitraRecallReadySection({
  recall,
  isSubmitting,
  onSubmit,
}: {
  recall: StockRecall
  isSubmitting: boolean
  onSubmit: (payload: { note?: string; photo_data_url?: string }) => Promise<void>
}) {
  const [expanded, setExpanded] = useState(false)
  const [note, setNote] = useState(recall.mitra_ready_note ?? '')
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null)
  const [photoError, setPhotoError] = useState<string | null>(null)
  const [compressing, setCompressing] = useState(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const isReady = Boolean(recall.mitra_ready_at)

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setPhotoError(null)
    setCompressing(true)
    try {
      const compressed = await compressPhotoToJpegDataUrl(file)
      setPhotoDataUrl(compressed)
    } catch (err) {
      setPhotoError(
        err instanceof Error ? err.message : 'Gagal memproses foto.',
      )
    } finally {
      setCompressing(false)
    }
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    await onSubmit({
      note: note.trim() || undefined,
      photo_data_url: photoDataUrl ?? undefined,
    })
    setPhotoDataUrl(null)
    setExpanded(false)
  }

  if (isReady && !expanded) {
    return (
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[var(--mitra-line)] bg-[var(--mitra-surface)] px-3.5 py-2.5">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--mitra-status-ok-bg)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--mitra-status-ok-fg)]">
              <CheckCircle2 className="size-3" aria-hidden="true" />
              Barang siap dijemput
            </span>
            {recall.mitra_ready_at ? (
              <span className="text-[11px] text-[var(--mitra-ink-muted)]">
                {formatRecallDateTimeLabel(recall.mitra_ready_at)}
              </span>
            ) : null}
          </div>
          {recall.mitra_ready_note ? (
            <p className="text-xs text-[var(--mitra-ink-muted)]">
              <span className="font-medium text-[var(--mitra-ink)]">Catatan:</span>{' '}
              {recall.mitra_ready_note}
            </p>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          {recall.mitra_ready_photo_url ? (
            <a
              href={resolveImageUrl(recall.mitra_ready_photo_url) ?? '#'}
              target="_blank"
              rel="noreferrer"
              className="block size-10 shrink-0 overflow-hidden rounded-lg border border-[var(--mitra-line)]"
              title="Lihat foto barang siap dijemput"
            >
              <img
                src={resolveImageUrl(recall.mitra_ready_photo_url) ?? ''}
                alt="Foto barang siap dijemput"
                className="size-full object-cover"
              />
            </a>
          ) : null}
          <button
            type="button"
            onClick={() => {
              setNote(recall.mitra_ready_note ?? '')
              setExpanded(true)
            }}
            className="min-h-9 rounded-full border border-[var(--mitra-line)] bg-[var(--mitra-surface)] px-3 text-xs font-semibold text-[var(--mitra-ink)] hover:bg-[var(--mitra-surface-2)] cursor-pointer"
          >
            Perbarui
          </button>
        </div>
      </div>
    )
  }

  if (!expanded) {
    return (
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 pt-1">
        <p className="text-xs text-[var(--mitra-ink-muted)]">
          Sudah dikemas? Beri tahu Admin agar kurir dapat segera menjemput.
        </p>
        <MitraButton
          type="button"
          variant="primary"
          className="min-h-11 px-4 text-xs"
          onClick={() => setExpanded(true)}
        >
          <CheckCircle2 className="size-4" aria-hidden="true" />
          Barang Siap Dijemput
        </MitraButton>
      </div>
    )
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="mt-3 space-y-3 rounded-xl border border-[var(--mitra-line)] bg-[var(--mitra-surface)] p-3.5"
    >
      <div>
        <label
          htmlFor={`recall-ready-note-${recall.id}`}
          className="block text-xs font-semibold text-[var(--mitra-ink)]"
        >
          Catatan untuk kurir (opsional)
        </label>
        <input
          id={`recall-ready-note-${recall.id}`}
          type="text"
          maxLength={300}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="Contoh: Barang sudah dikemas di gudang belakang, hubungi PIC Budi"
          className="mt-1.5 min-h-11 w-full rounded-xl border border-[var(--mitra-line)] bg-[var(--mitra-bg-app)] px-3 text-xs text-[var(--mitra-ink)] placeholder:text-[var(--mitra-ink-muted)] focus:border-[var(--mitra-ink)] focus:outline-none"
        />
      </div>

      <div className="space-y-1.5">
        <span className="block text-xs font-semibold text-[var(--mitra-ink)]">
          Foto barang siap dijemput (opsional)
        </span>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={handleFileChange}
          className="hidden"
        />
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={compressing || isSubmitting}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-dashed border-[var(--mitra-line)] bg-[var(--mitra-surface-2)] px-3.5 text-xs font-semibold text-[var(--mitra-ink)] hover:border-[var(--mitra-ink)] disabled:opacity-50 cursor-pointer"
          >
            {compressing ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <ImagePlus className="size-4" aria-hidden="true" />
            )}
            {photoDataUrl ? 'Ganti foto' : 'Unggah foto'}
          </button>

          {photoDataUrl ? (
            <div className="relative inline-flex items-center gap-2 rounded-xl border border-[var(--mitra-line)] bg-[var(--mitra-surface-2)] p-1.5 pr-2.5">
              <img
                src={photoDataUrl}
                alt="Pratinjau foto barang siap dijemput"
                className="size-10 rounded-lg object-cover"
              />
              <span className="text-[11px] font-medium text-[var(--mitra-ink)]">
                Foto siap diunggah
              </span>
              <button
                type="button"
                aria-label="Hapus foto"
                onClick={() => setPhotoDataUrl(null)}
                className="grid size-6 place-items-center rounded-full bg-[var(--mitra-surface)] text-[var(--mitra-ink-muted)] hover:text-[var(--mitra-ink)] cursor-pointer"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </div>
          ) : null}
        </div>
        {photoError ? (
          <p className="text-xs font-medium text-[var(--mitra-status-crit-fg)]">
            {photoError}
          </p>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
        <MitraButton
          type="button"
          variant="secondary"
          className="min-h-11 px-4 text-xs"
          disabled={isSubmitting}
          onClick={() => {
            setExpanded(false)
            setPhotoDataUrl(null)
            setPhotoError(null)
          }}
        >
          Batal
        </MitraButton>
        <MitraButton
          type="submit"
          variant="primary"
          className="min-h-11 px-4 text-xs"
          disabled={isSubmitting || compressing}
        >
          {isSubmitting ? 'Mengirim...' : 'Kirim Konfirmasi'}
        </MitraButton>
      </div>
    </form>
  )
}
