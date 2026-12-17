import { createFileRoute, useNavigate } from '@tanstack/react-router'
import '@/styles/admin-tokens.css'
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Calendar,
  CameraOff,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  History,
  ImagePlus,
  Loader2,
  MessageSquare,
  Minus,
  PackagePlus,
  Plus,
  Save,
  ScanBarcode,
  Search,
  Store,
  Truck,
  X,
} from 'lucide-react'
import { ORDER_STATUS_LABEL, getStockStatus, type OrderStatus } from '@daisuki/shared'
import { toast } from 'sonner'
import {
  MitraDesktopPillNav,
  MitraMobileBottomNav,
} from '@/components/mitra/navigation'
import {
  AdminButton,
  CountUpCurrency,
  AdminEmptyState,
  AdminErrorState,
  AdminModal,
  DayStrip,
  FileDropzone,
  ListRow,
  PageHeader,
  PageShell,
  ProductCard,
  SectionHeader,
  SkeletonLine,
  SkeletonListCards,
  SkeletonMitraShell,
  SkeletonProductGrid,
  StatCard,
  StatusBadge,
  StickyActionBar,
  SurfaceCard,
  adminInputClass,
  adminSelectClass,
} from '@/components/ui-app'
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
  getStocks,
  getStockRecalls,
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
import { CACHE_POLICIES, pruneStaleInactiveCache } from '@/lib/cache/query-cache-policy'
import { deleteViewState, getViewState } from '@/lib/cache/view-state-cache'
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
  formatRecallScheduleLabel,
  selectFullWarehouseRecallAlert,
} from '@/lib/recall-helpers'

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

function validOrderQuantity(qty: string): boolean {
  const value = Number(qty)
  return (
    /^\d+$/.test(qty) &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= 2_147_483_647
  )
}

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
  const [animateLoginEntrance, setAnimateLoginEntrance] = useState<boolean>(() => {
    const marker = getViewState<number>('mitra_login_entrance')
    return Boolean(marker && Date.now() - marker < 15_000)
  })
  useEffect(() => {
    if (!animateLoginEntrance) return
    deleteViewState('mitra_login_entrance')
    const timer = window.setTimeout(() => {
      setAnimateLoginEntrance(false)
    }, 1_850)
    return () => window.clearTimeout(timer)
  }, [animateLoginEntrance])
  const [lastChatId, setLastChatId] = useState<string | null>(chat ?? null)
  useEffect(() => { if (chat) { setActiveTab('chat'); setLastChatId(chat) } }, [chat])
  const [activeTour, setActiveTour] = useState<MitraTour | null>(null)
  const [deliveryTourStep, setDeliveryTourStep] = useState(-1)
  const [editedStocks, setEditedStocks] = useState<Partial<Record<string, number>>>({})
  const previousStockQtyRef = useRef<Partial<Record<string, number>>>({})
  const [orderItems, setOrderItems] = useState<DraftOrderItem[]>([])
  const [restockConfirmOpen, setRestockConfirmOpen] = useState(false)
  const [skippedProductIds, setSkippedProductIds] = useState<Set<string>>(
    () => new Set(),
  )
  const [orderNote, setOrderNote] = useState('')

  const openTab = useCallback((nextTab: PortalTab) => {
    setActiveTab(nextTab)
    pruneStaleInactiveCache(queryClient)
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
    staleTime: CACHE_POLICIES.SSE_CORE.staleTime,
  })
  const financeQuery = useQuery<FinanceSummary>({
    queryKey: ['mitra-finance-summary'],
    queryFn: getFinanceSummary,
    enabled: user?.role === 'mitra' && activeTab === 'stocks',
    staleTime: CACHE_POLICIES.ANALYTICS.staleTime,
    gcTime: CACHE_POLICIES.ANALYTICS.gcTime,
  })

  const ordersQuery = useQuery<Order[]>({
    queryKey: ['mitra-orders'],
    queryFn: () => getOrders(),
    enabled: user?.role === 'mitra',
    staleTime: CACHE_POLICIES.SSE_CORE.staleTime,
  })

  const centralProductsQuery = useQuery<Product[]>({
    queryKey: ['central-products'],
    queryFn: () => getProducts(),
    enabled: user?.role === 'mitra',
    staleTime: CACHE_POLICIES.SSE_CORE.staleTime,
  })

  const logsQuery = useQuery<StockLog[]>({
    queryKey: ['mitra-stock-logs'],
    queryFn: () => getStockLogs(),
    enabled: user?.role === 'mitra',
    staleTime: CACHE_POLICIES.SSE_CORE.staleTime,
  })

  const recallsQuery = useQuery<StockRecall[]>({
    queryKey: ['mitra-stock-recalls'],
    queryFn: () => getStockRecalls(),
    enabled: user?.role === 'mitra',
    staleTime: CACHE_POLICIES.SSE_CORE.staleTime,
  })
  const pendingRecalls = useMemo(
    () => (recallsQuery.data ?? []).filter((recall) => recall.status === 'pending'),
    [recallsQuery.data],
  )
  const [seenRecallKeys, setSeenRecallKeys] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem('daisuki_seen_completed_recalls')
      const parsed: unknown = raw ? JSON.parse(raw) : []
      return Array.isArray(parsed)
        ? parsed.filter((item): item is string => typeof item === 'string')
        : []
    } catch {
      return []
    }
  })
  const markRecallSeen = useCallback((key: string) => {
    setSeenRecallKeys((prev) => {
      if (prev.includes(key)) return prev
      const next = [...prev, key].slice(-30)
      try {
        window.localStorage.setItem('daisuki_seen_completed_recalls', JSON.stringify(next))
      } catch {
        // Abaikan jika localStorage diblokir browser.
      }
      return next
    })
  }, [])
  const [manualRecallModalOpen, setManualRecallModalOpen] = useState(false)
  const fullRecallAlert = useMemo(
    () => selectFullWarehouseRecallAlert(recallsQuery.data ?? [], stocksQuery.data ?? []),
    [recallsQuery.data, stocksQuery.data],
  )
  const isFullRecallAutoOpen =
    fullRecallAlert !== null &&
    fullRecallAlert.status === 'completed' &&
    !seenRecallKeys.includes(fullRecallAlert.key)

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
    const totalProductCount = stocksQuery.data?.length ?? 4
    const isFullScope = items.length >= totalProductCount && totalProductCount > 0
    return {
      items,
      totalQty,
      reasons,
      isFullScope,
      latestDateIso: pendingRecalls[0]?.created_at ?? '',
    }
  }, [pendingRecalls, stocksQuery.data?.length])

  const recallModalData = useMemo(() => {
    if (isFullRecallAutoOpen) {
      return fullRecallAlert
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
  const [recallCountdown, setRecallCountdown] = useState(10)

  useEffect(() => {
    if (!isRecallModalOpen || recallModalData?.status !== 'completed') return
    setRecallCountdown(10)
    const keyToMark = fullRecallAlert?.key ?? null
    const interval = window.setInterval(() => {
      setRecallCountdown((prev) => (prev > 1 ? prev - 1 : 0))
    }, 1_000)
    const timer = window.setTimeout(() => {
      if (keyToMark) markRecallSeen(keyToMark)
      setManualRecallModalOpen(false)
    }, 10_000)
    return () => {
      window.clearInterval(interval)
      window.clearTimeout(timer)
    }
  }, [isRecallModalOpen, recallModalData?.status, fullRecallAlert?.key, markRecallSeen])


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
      if (pendingRecalls.length > 0) {
        throw new Error(
          'Pengajuan restock sementara dikunci karena stok cabang sedang dalam proses penarikan oleh Admin Pusat.',
        )
      }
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
      setRestockConfirmOpen(false)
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
    return <SkeletonMitraShell label="Memeriksa akses mitra..." />
  }

  return (
    <div
      className={`mitra-shell overflow-x-clip text-[var(--ink)] ${
        activeTab === 'chat'
          ? 'flex h-[100dvh] flex-col overflow-hidden'
          : 'app-scroll-main min-h-[100dvh]'
      }`}
    >
      <main
        className={
          activeTab === 'chat'
            ? 'flex min-h-0 w-full flex-1 flex-col overflow-hidden pb-[calc(82px+env(safe-area-inset-bottom))] lg:pr-[120px] lg:pb-0'
            : 'min-w-0 lg:pr-[120px]'
        }
      >
        {activeTab === 'chat' ? (
          <div key="mitra-tab-chat" className="page-tab-enter flex min-h-0 flex-1 flex-col">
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
          </div>
        ) : (
          <PageShell key={activeTab} variant="mitra" className="page-tab-enter">
        {(() => {
          const recallBanner =
            pendingRecalls.length > 0 ? (
              <section
                role="alert"
                aria-labelledby="mitra-recall-alert-title"
                className="overflow-hidden rounded-[var(--r-card)] border border-[var(--danger)]/25 bg-[var(--danger-soft)]/55 px-4 py-3.5"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 flex-1 items-start gap-3 sm:items-center">
                    <span className="grid size-10 shrink-0 place-items-center rounded-[var(--r-control)] bg-[var(--danger-soft)] text-[var(--danger)]">
                      <AlertTriangle className="size-5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2
                          id="mitra-recall-alert-title"
                          className="text-[14.5px] leading-[20px] font-semibold text-[var(--ink)] sm:text-[15px]"
                        >
                          Stok ditarik admin
                        </h2>
                        <span
                          role="img"
                          aria-label="Mobil box penjemputan sedang berjalan"
                          title="Penjemputan stok"
                          className="inline-flex items-center gap-0.5 rounded-full bg-[var(--warning-soft)] px-2.5 py-0.5 text-[var(--warning)]"
                        >
                          <span className="relative inline-flex h-4 w-12 items-center overflow-hidden">
                            <span className="delivery-road-dash absolute bottom-0.5 left-0 h-[1.5px] w-[calc(100%+12px)] opacity-45" />
                            <Truck
                              className="delivery-truck-drive relative z-10 size-3.5 shrink-0"
                              strokeWidth={2.2}
                              aria-hidden="true"
                            />
                          </span>
                          <Store className="size-3.5 shrink-0 opacity-90" strokeWidth={2.2} aria-hidden="true" />
                        </span>
                      </div>
                      <p className="mt-1 text-[12.5px] leading-[18px] text-[var(--ink-muted)] sm:text-[13px]">
                        <strong className="font-semibold tabular-nums text-[var(--danger)]">
                          {pendingRecallSummary.totalQty.toLocaleString('id-ID')} pcs
                        </strong>{' '}
                        · {pendingRecallSummary.items.length} produk · Restock dikunci sementara
                      </p>
                    </div>
                  </div>

                  <AdminButton
                    variant="outline"
                    size="sm"
                    onClick={() => setManualRecallModalOpen(true)}
                    className="shrink-0"
                  >
                    <span>Detail</span>
                    <ChevronRight className="size-4" aria-hidden="true" />
                  </AdminButton>
                </div>
              </section>
            ) : null

          return (
            <div>
              {activeTab === 'stocks' ? (
                <StocksPanel
                  query={stocksQuery}
                  centralProductsQuery={centralProductsQuery}
                  financeData={financeQuery.data}
                  editedStocks={editedStocks}
                  changedIds={new Set(changedStocks.map((stock) => stock.product_id))}
                  onQtyChange={setStockQty}
                  onSave={() => updateStocks.mutate()}
                  isSaving={updateStocks.isPending}
                  onOpenLogs={() => setActiveTab('logs')}
                  animateLoginEntrance={animateLoginEntrance}
                  recallBanner={recallBanner}
                />
              ) : null}
            </div>
          )
        })()}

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
            onSubmit={() => setRestockConfirmOpen(true)}
            isSubmitting={createOrder.isPending}
            isRestockLockedByRecall={pendingRecalls.length > 0}
            onOpenRecallDetail={() => setManualRecallModalOpen(true)}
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
          <ProfilePanel user={user} />
        ) : null}
          </PageShell>
        )}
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

      <AdminModal
        open={restockConfirmOpen}
        onOpenChange={(open) => {
          if (!createOrder.isPending) setRestockConfirmOpen(open)
        }}
        title="Konfirmasi pengajuan restock"
        description="Periksa status pesanan dan jumlah item sebelum dikirim ke Admin Pusat."
        maxWidthClass="max-w-md"
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AdminButton
              type="button"
              variant="outline"
              size="md"
              onClick={() => setRestockConfirmOpen(false)}
              disabled={createOrder.isPending}
              className="w-full sm:w-auto"
            >
              Tahan dulu
            </AdminButton>
            <AdminButton
              type="button"
              variant="primary"
              size="md"
              onClick={() => createOrder.mutate()}
              disabled={createOrder.isPending || orderItems.length === 0}
              className="w-full sm:w-auto"
            >
              {createOrder.isPending ? 'Mengirim...' : 'Ya, kirim restock'}
            </AdminButton>
          </div>
        }
      >
        {(() => {
          const productMap = new Map(
            (centralProductsQuery.data ?? []).map((p) => [p.id, p]),
          )
          const rows = orderItems.map((item) => {
            const qty = Math.max(0, Number(item.qty) || 0)
            const prod = productMap.get(item.product_id)
            const centralStock = prod?.central_stock ?? 0
            return {
              id: item.product_id,
              name: prod?.name ?? 'Produk',
              qty,
              centralStock,
              exceedsCentral: qty > centralStock,
            }
          })
          const hasBackorder = rows.some((r) => r.exceedsCentral)
          const totalQty = rows.reduce((sum, r) => sum + r.qty, 0)

          return (
            <div className="space-y-4">
              <div
                className={`rounded-xl border px-3.5 py-3 text-sm ${
                  hasBackorder
                    ? 'border-[var(--warning-border,rgba(217,119,6,0.35))] bg-[var(--warning-soft,rgba(254,243,199,0.55))] text-[var(--ink)]'
                    : 'border-[var(--border)] bg-[var(--surface-2)] text-[var(--ink)]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[var(--ink-muted)]">
                    Perkiraan status pesanan
                  </span>
                  <span
                    className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      hasBackorder
                        ? 'bg-amber-500/15 text-amber-800'
                        : 'bg-sky-500/15 text-sky-800'
                    }`}
                  >
                    {hasBackorder ? 'Ditunda (Pre-order pabrik)' : 'Diproses (Menunggu persetujuan)'}
                  </span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-[var(--ink-muted)]">
                  {hasBackorder
                    ? 'Sebagian jumlah melebihi stok gudang pusat saat ini sehingga pesanan masuk antrean tunggu pasokan pabrik.'
                    : 'Stok gudang pusat mencukupi. Pesanan akan langsung dikirim ke Admin Pusat untuk persetujuan.'}
                </p>
              </div>

              <div className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--surface)]">
                {rows.map((row) => (
                  <div
                    key={row.id}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-[var(--ink)]">{row.name}</p>
                      <p className="text-xs text-[var(--ink-muted)] tabular-nums">
                        Stok pusat tersedia: {row.centralStock.toLocaleString('id-ID')} pcs
                      </p>
                    </div>
                    <span className="shrink-0 font-semibold tabular-nums text-[var(--ink)]">
                      {row.qty.toLocaleString('id-ID')} pcs
                    </span>
                  </div>
                ))}
                <div className="flex items-center justify-between bg-[var(--surface-2)]/60 px-3.5 py-2.5 text-sm font-semibold">
                  <span>Total pengajuan</span>
                  <span className="tabular-nums">
                    {rows.length} produk · {totalQty.toLocaleString('id-ID')} pcs
                  </span>
                </div>
              </div>

              {orderNote.trim() ? (
                <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-2)]/50 px-3.5 py-2.5">
                  <p className="text-[11px] font-medium uppercase tracking-wide text-[var(--ink-muted)]">
                    Catatan pengiriman
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--ink)]">{orderNote.trim()}</p>
                </div>
              ) : null}
            </div>
          )
        })()}
      </AdminModal>

      <AdminModal
        open={isRecallModalOpen && Boolean(recallModalData)}
        onOpenChange={(open) => {
          if (!open) {
            setManualRecallModalOpen(false)
            if (isFullRecallAutoOpen) {
              markRecallSeen(fullRecallAlert.key)
            }
          }
        }}
        title={
          recallModalData?.status === 'completed' ? (
            <span className="sr-only">Stok sudah ditarik</span>
          ) : (
            'Penarikan stok'
          )
        }
        headerExtra={
          recallModalData?.status === 'pending' ? (
            <span
              role="img"
              aria-label="Mobil box penjemputan sedang berjalan"
              title="Penjemputan stok"
              className="inline-flex items-center gap-0.5 rounded-full bg-[var(--warning-soft)] px-2.5 py-0.5 text-[var(--warning)]"
            >
              <span className="relative inline-flex h-4 w-12 items-center overflow-hidden">
                <span className="delivery-road-dash absolute bottom-0.5 left-0 h-[1.5px] w-[calc(100%+12px)] opacity-45" />
                <Truck
                  className="delivery-truck-drive relative z-10 size-3.5 shrink-0"
                  strokeWidth={2.2}
                  aria-hidden="true"
                />
              </span>
              <Store className="size-3.5 shrink-0 opacity-90" strokeWidth={2.2} aria-hidden="true" />
            </span>
          ) : undefined
        }
        maxWidthClass={recallModalData?.status === 'completed' ? 'sm:max-w-xs' : 'sm:max-w-md'}
        footer={
          recallModalData?.status === 'pending' ? (
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <AdminButton
                type="button"
                variant="primary"
                className="w-full sm:w-auto"
                onClick={() => setManualRecallModalOpen(false)}
              >
                Tutup
              </AdminButton>
            </div>
          ) : undefined
        }
      >
        {recallModalData?.status === 'completed' ? (
          <div className="sk-reveal flex flex-col items-center justify-center py-2 text-center">
            <span className="grid size-14 place-items-center rounded-full bg-[var(--success-soft)] text-[var(--success)]">
              <CheckCircle2 className="status-check-pop size-8" strokeWidth={2.2} aria-hidden="true" />
            </span>
            <p className="mt-3 text-[16px] leading-[22px] font-bold text-[var(--ink)]">
              Stok sudah ditarik
            </p>
            <div className="mt-4 grid w-full grid-cols-2 gap-2">
              <AdminButton
                type="button"
                variant="outline"
                size="sm"
                className="w-full tabular-nums"
                onClick={() => {
                  setManualRecallModalOpen(false)
                  if (fullRecallAlert) markRecallSeen(fullRecallAlert.key)
                }}
              >
                Close ({recallCountdown}d)
              </AdminButton>
              <AdminButton
                type="button"
                variant="primary"
                size="sm"
                className="w-full"
                onClick={() => {
                  setManualRecallModalOpen(false)
                  if (fullRecallAlert) markRecallSeen(fullRecallAlert.key)
                }}
              >
                Oke
              </AdminButton>
            </div>
            <div
              aria-hidden="true"
              className="mt-3.5 h-1 w-full overflow-hidden rounded-full bg-[var(--surface-muted)]"
            >
              <div className="modal-auto-close-bar h-full w-full rounded-full bg-[var(--success)]/70" />
            </div>
          </div>
        ) : recallModalData ? (
          <div className="space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] bg-[var(--surface-muted)] px-3.5 py-2.5 text-[13px] tabular-nums">
              <strong className="font-bold text-[var(--danger)]">
                {recallModalData.totalQty.toLocaleString('id-ID')} pcs ditarik
              </strong>
              <span className="text-[var(--ink-muted)]">
                {formatRecallScheduleLabel(recallModalData.latestDateIso)}
              </span>
            </div>

            {recallModalData.reasons.length > 0 ? (
              <p className="px-0.5 text-[13px] leading-[18px] text-[var(--ink-muted)]">
                {recallModalData.reasons.join(' · ')}
              </p>
            ) : null}

            <div className="divide-y divide-[var(--border)]/70">
              {recallModalData.items.map((item) => (
                <div
                  key={item.product_id}
                  className="flex items-center justify-between gap-3 py-2.5 text-[13.5px]"
                >
                  <span className="truncate font-medium text-[var(--ink)]">
                    {item.product_name}
                  </span>
                  <span className="shrink-0 font-semibold tabular-nums text-[var(--danger)]">
                    -{item.quantity.toLocaleString('id-ID')} pcs
                  </span>
                </div>
              ))}
            </div>

            <p className="rounded-[10px] bg-[var(--warning-soft)] px-3 py-2 text-[12.5px] leading-[18px] text-[var(--warning)]">
              Pengajuan restock dikunci sementara selama penarikan.
            </p>
          </div>
        ) : null}
      </AdminModal>

      <MitraMobileBottomNav
        activeTab={activeTab}
        onSelectTab={openTab}
        onLogout={handleLogout}
        trackingNotificationCount={trackingNotificationCount}
      />

      <MitraDesktopPillNav
        activeTab={activeTab}
        onSelectTab={openTab}
        onLogout={handleLogout}
        trackingNotificationCount={trackingNotificationCount}
      />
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

interface StocksPanelProps {
  query: ReturnType<typeof useQuery<StockItem[]>>
  centralProductsQuery: ReturnType<typeof useQuery<Product[]>>
  financeData?: FinanceSummary
  editedStocks: Partial<Record<string, number>>
  changedIds: Set<string>
  onQtyChange: (stock: StockItem, qty: number) => void
  onSave: () => void
  isSaving: boolean
  onOpenLogs?: () => void
  animateLoginEntrance?: boolean
  recallBanner?: ReactNode
}

function stockStatusToBadge(status: 'aman' | 'waspada' | 'kritis') {
  const dotClass =
    status === 'kritis'
      ? 'bg-[var(--danger)]'
      : status === 'waspada'
        ? 'bg-[var(--warning)]'
        : 'bg-[var(--success)]'
  const label =
    status === 'kritis'
      ? 'Status stok kritis'
      : status === 'waspada'
        ? 'Status stok waspada'
        : 'Status stok aman'
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={`mt-1.5 inline-block size-2.5 shrink-0 rounded-full ${dotClass}`}
    />
  )
}

function StocksPanel({
  query,
  centralProductsQuery,
  financeData,
  editedStocks,
  changedIds,
  onQtyChange,
  onSave,
  isSaving,
  animateLoginEntrance = false,
  recallBanner,
}: StocksPanelProps) {
  const [confirmSaveOpen, setConfirmSaveOpen] = useState(false)
  const [estimatePeriod, setEstimatePeriod] = useState<'day' | 'week'>('day')
  const stockList = query.data ?? []
  const changedStocks = stockList.filter((s) => changedIds.has(s.product_id))

  return (
    <section aria-labelledby="stock-heading" className="space-y-6 pb-20 lg:space-y-8 lg:pb-0">
      {/* Wrapper Hero Merah + Stok Gudang Pusat: meniban full-bleed di mobile (<640px), kartu terpisah rapi di desktop (>=640px) */}
      <div className="sm:space-y-6">
        {/* Hero Header: Brand Daisuki Inventory + 1 baris saldo estimasi dengan toggle Day / Week */}
        <div
          className={`relative z-10 -mx-4 -mt-5 overflow-hidden rounded-none bg-gradient-to-br from-[#D9302A] via-[#C32520] to-[#981A16] px-5 pt-5 pb-12 text-white sm:mx-0 sm:mt-0 sm:rounded-[24px] sm:px-7 sm:py-6 sm:shadow-[0_14px_34px_-18px_rgba(152,26,22,0.5)] ${
            animateLoginEntrance ? 'mitra-curtain-drop' : ''
          }`}
        >
          {/* Aksen cahaya lembut dekoratif */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-12 -top-16 size-64 rounded-full bg-white/12 blur-3xl"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-20 -left-12 size-56 rounded-full bg-[#FF9A8B]/15 blur-3xl"
          />

          <div className="relative z-10 space-y-5 font-[var(--font-admin)]">
            {/* Baris atas: Ikon & teks Daisuki Inventory + toggle Day / Week */}
            <div
              className={`flex flex-wrap items-center justify-between gap-3 ${
                animateLoginEntrance ? 'mitra-hero-stagger' : ''
              }`}
              style={
                animateLoginEntrance
                  ? ({ '--hero-delay': '220ms' } as CSSProperties)
                  : undefined
              }
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="grid size-9 shrink-0 place-items-center rounded-[12px] bg-white p-1 shadow-[0_4px_14px_-4px_rgba(26,26,46,0.28)]">
                  <img
                    src="/icons/Maskot%20Camilan%20Daisuki%20Ceria.png"
                    alt=""
                    aria-hidden="true"
                    className="size-full object-contain"
                  />
                </div>
                <h1
                  id="stock-heading"
                  className="flex items-center gap-2 text-[17px] leading-[22px] font-bold tracking-[-0.02em] text-white sm:text-[18px]"
                >
                  <span>Daisuki</span>
                  <span className="rounded-full border border-white/30 bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold tracking-normal text-white">
                    Inventory
                  </span>
                </h1>
              </div>

              {financeData ? (
                <div
                  role="group"
                  aria-label="Pilih periode estimasi pemasukan"
                  className="inline-flex shrink-0 items-center rounded-full border border-white/20 bg-black/15 p-0.5 backdrop-blur-xs"
                >
                  <button
                    type="button"
                    aria-pressed={estimatePeriod === 'day'}
                    onClick={() => setEstimatePeriod('day')}
                    className={`min-h-8 cursor-pointer rounded-full px-3.5 text-[12px] font-semibold transition-all duration-150 ${
                      estimatePeriod === 'day'
                        ? 'bg-white text-[#B42318] shadow-xs'
                        : 'text-white/80 hover:text-white'
                    }`}
                  >
                    Day
                  </button>
                  <button
                    type="button"
                    aria-pressed={estimatePeriod === 'week'}
                    onClick={() => setEstimatePeriod('week')}
                    className={`min-h-8 cursor-pointer rounded-full px-3.5 text-[12px] font-semibold transition-all duration-150 ${
                      estimatePeriod === 'week'
                        ? 'bg-white text-[#B42318] shadow-xs'
                        : 'text-white/80 hover:text-white'
                    }`}
                  >
                    Week
                  </button>
                </div>
              ) : null}
            </div>

            {/* 1 baris tampilan saldo estimasi sesuai periode yang dipilih (Day / Week) */}
            {financeData ? (
              <div
                key={estimatePeriod}
                className={`border-t border-white/15 pt-4 ${
                  animateLoginEntrance ? 'mitra-hero-stagger' : 'sk-reveal'
                }`}
                style={
                  animateLoginEntrance
                    ? ({ '--hero-delay': '350ms' } as CSSProperties)
                    : undefined
                }
              >
                <p className="text-[13px] leading-[18px] font-light text-white/80">
                  {estimatePeriod === 'day'
                    ? 'Estimasi pemasukan hari ini (WIB)'
                    : `Estimasi pemasukan minggu ini (minggu ${financeData.current_week})`}
                </p>
                <p className="mt-1.5 text-[34px] leading-[40px] font-light tracking-[-0.025em] tabular-nums text-white sm:text-[38px] sm:leading-[44px]">
                  <CountUpCurrency
                    value={Number(
                      estimatePeriod === 'day'
                        ? financeData.sales_estimate_today
                        : financeData.sales_estimate_current_week,
                    )}
                  />
                </p>
                <p className="mt-1.5 text-[13px] leading-[18px] font-light tabular-nums text-white/75">
                  {estimatePeriod === 'day' ? (
                    `${financeData.stock_outflow_units_today.toLocaleString('id-ID')} pcs keluar hari ini`
                  ) : (
                    <>
                      {financeData.stock_outflow_units_current_week.toLocaleString('id-ID')} pcs keluar ·{' '}
                      {Number(financeData.current_week_start_date.slice(8))}–
                      {Number(financeData.current_week_end_date.slice(8))}{' '}
                      {financeData.current_month_label}
                    </>
                  )}
                </p>
              </div>
            ) : null}
          </div>
        </div>

        {/* 2. Stok Gudang Pusat Daisuki — mobile: full-bleed sheet meniban hero merah; desktop: kartu lega proporsional */}
        <SurfaceCard
          data-tour="central-stock-card"
          className={`relative z-20 -mx-4 -mt-7 rounded-t-[26px] rounded-b-none border-x-0 border-t border-b border-[var(--border)] bg-[var(--surface)] px-4 pt-5 pb-5 shadow-[0_-10px_28px_-14px_rgba(28,26,36,0.22)] sm:mx-0 sm:mt-0 sm:rounded-[20px] sm:border sm:px-6 sm:py-6 sm:shadow-[var(--shadow-card)] ${
            animateLoginEntrance ? 'mitra-hero-stagger' : ''
          }`}
          style={
            animateLoginEntrance
              ? ({ '--hero-delay': '560ms' } as CSSProperties)
              : undefined
          }
        >
          <SectionHeader title="Stok gudang pusat Daisuki" className="mb-4" />

          {centralProductsQuery.isLoading ? (
            <SkeletonProductGrid count={4} label="Memuat stok gudang pusat..." />
          ) : centralProductsQuery.isError ? (
            <AdminErrorState
              message={errorMessage(centralProductsQuery.error)}
              onRetry={() => void centralProductsQuery.refetch()}
            />
          ) : centralProductsQuery.data?.length === 0 ? (
            <AdminEmptyState
              icon={<Store className="size-5" />}
              title="Stok pusat belum tersedia"
              description="Admin belum mengaktifkan produk untuk gudang pusat."
            />
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:gap-3.5 lg:grid-cols-4 lg:gap-4">
              {centralProductsQuery.data?.map((product) => (
                <div
                  key={product.id}
                  className="flex min-w-0 flex-col justify-between rounded-[var(--r-control)] border border-[var(--border)]/60 bg-[var(--surface-muted)]/85 px-3.5 py-3 sm:px-4 sm:py-3.5"
                >
                  <p
                    className="line-clamp-2 text-[13px] leading-[18px] font-medium text-[var(--ink-muted)]"
                    title={product.name}
                  >
                    {product.name}
                  </p>
                  <div className="mt-2 flex items-baseline gap-1">
                    <strong className="text-[20px] leading-[26px] font-bold tabular-nums text-[var(--ink)] sm:text-[22px]">
                      {product.central_stock.toLocaleString('id-ID')}
                    </strong>
                    <span className="text-[13px] leading-[18px] font-medium text-[var(--ink-muted)]">
                      {product.unit}
                    </span>
                  </div>
                  {product.central_stock <= 0 ? (
                    <p className="mt-1 text-[12px] leading-[16px] font-semibold text-[var(--danger)]">
                      Stok habis
                    </p>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </SurfaceCard>
      </div>

      {/* Notifikasi penarikan stok (berada di bawah hero & stok pusat agar tidak menabrak header atas) */}
      {recallBanner ? (
        <div
          className={animateLoginEntrance ? 'mitra-hero-stagger' : undefined}
          style={
            animateLoginEntrance
              ? ({ '--hero-delay': '610ms' } as CSSProperties)
              : undefined
          }
        >
          {recallBanner}
        </div>
      ) : null}

      {/* 3. Section Stok Saya (Grid ProductCard dalam satu border section) */}
      <div
        className={`space-y-4 rounded-[var(--r-card)] border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-card)] sm:p-6 ${animateLoginEntrance ? 'mitra-hero-stagger' : ''}`}
        style={
          animateLoginEntrance
            ? ({ '--hero-delay': '660ms' } as CSSProperties)
            : undefined
        }
        data-tour="daily-report-card"
      >
        <SectionHeader
          title="Stok saya"
          description="Sesuaikan angka dengan sisa fisik di rak toko, lalu simpan laporan harian."
          action={
            changedIds.size > 0 ? (
              <StatusBadge tone="neutral">{changedIds.size} produk diubah</StatusBadge>
            ) : undefined
          }
        />

        {query.isLoading ? (
          <SkeletonProductGrid count={4} label="Memuat stok cabang..." />
        ) : query.isError ? (
          <AdminErrorState
            message={errorMessage(query.error)}
            onRetry={() => void query.refetch()}
          />
        ) : query.data?.length === 0 ? (
          <AdminEmptyState
            icon={<Store className="size-5" />}
            title="Belum ada stok cabang"
            description="Admin perlu menambahkan produk untuk cabang ini."
          />
        ) : query.data && query.data.length > 0 ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-[repeat(auto-fill,minmax(220px,1fr))]">
            {query.data.map((stock) => {
              const qty = editedStocks[stock.product_id] ?? stock.current_qty
              const delta = stock.current_qty - qty
              const status = getStockStatus(qty, stock.par_level)
              const changed = changedIds.has(stock.product_id)
              const productImage = getProductImageUrl(stock.product_name)

              return (
                <ProductCard
                  key={stock.product_id}
                  imageUrl={productImage}
                  name={stock.product_name}
                  badge={stockStatusToBadge(status)}
                  highlighted={changed}
                  dataTour="stock-status-badge"
                  stats={[
                    {
                      label: 'Stok sekarang',
                      value: stock.current_qty.toLocaleString('id-ID'),
                      unit: stock.product_unit,
                    },
                  ]}
                  footer={
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label
                          htmlFor={`stock-${stock.product_id}`}
                          className="text-[13px] leading-[18px] font-medium text-[var(--ink-muted)]"
                        >
                          {delta > 0 ? (
                            <span className="font-semibold tabular-nums text-[var(--ink)]">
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
                            className="inline-flex h-9 min-w-9 cursor-pointer items-center justify-center rounded-[var(--r-control)] bg-[var(--surface-muted)] px-2 text-[12px] font-semibold tabular-nums text-[var(--ink)] transition-colors hover:bg-[var(--border)] disabled:cursor-not-allowed disabled:opacity-40"
                            aria-label={`Kurangi 5 ${stock.product_name}`}
                          >
                            −5
                          </button>
                          <button
                            type="button"
                            onClick={() => onQtyChange(stock, Math.max(0, qty - 10))}
                            disabled={qty <= 0}
                            className="inline-flex h-9 min-w-9 cursor-pointer items-center justify-center rounded-[var(--r-control)] bg-[var(--surface-muted)] px-2 text-[12px] font-semibold tabular-nums text-[var(--ink)] transition-colors hover:bg-[var(--border)] disabled:cursor-not-allowed disabled:opacity-40"
                            aria-label={`Kurangi 10 ${stock.product_name}`}
                          >
                            −10
                          </button>
                          {changed ? (
                            <button
                              type="button"
                              onClick={() => onQtyChange(stock, stock.current_qty)}
                              className="inline-flex h-9 cursor-pointer items-center rounded-[var(--r-control)] px-2 text-[12px] font-semibold text-[var(--brand)] hover:bg-[var(--brand-soft)]"
                              aria-label={`Reset ${stock.product_name}`}
                            >
                              Reset
                            </button>
                          ) : null}
                        </div>
                      </div>

                      <div
                        data-tour="daily-report-counter"
                        className="flex items-center gap-2"
                      >
                        <button
                          type="button"
                          onClick={() => onQtyChange(stock, qty - 1)}
                          disabled={qty <= 0}
                          className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-[var(--r-control)] border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] transition-colors hover:bg-[var(--surface-muted)] disabled:cursor-not-allowed disabled:opacity-40 sm:size-10"
                          aria-label={`Kurangi ${stock.product_name}`}
                        >
                          <Minus className="size-4" aria-hidden="true" />
                        </button>
                        <NumericStockInput
                          id={`stock-${stock.product_id}`}
                          value={qty}
                          max={stock.current_qty}
                          onChange={(val) => onQtyChange(stock, val)}
                          className="h-11 min-w-0 flex-1 rounded-[var(--r-control)] border border-[var(--border)] bg-[var(--surface)] text-center text-[15px] font-semibold tabular-nums text-[var(--ink)] focus:border-[var(--brand)] focus:outline-none sm:h-10"
                          aria-label={`Jumlah stok ${stock.product_name}`}
                        />
                        <button
                          type="button"
                          onClick={() => onQtyChange(stock, qty + 1)}
                          disabled={qty >= stock.current_qty}
                          className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-[var(--r-control)] border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] transition-colors hover:bg-[var(--surface-muted)] disabled:cursor-not-allowed disabled:opacity-40 sm:size-10"
                          aria-label={`Tambah ${stock.product_name}`}
                          title={`Maksimal ${stock.current_qty} pcs sesuai stok tercatat`}
                        >
                          <Plus className="size-4" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  }
                />
              )
            })}
          </div>
        ) : null}
      </div>

      {/* StickyActionBar untuk Simpan Laporan Harian */}
      {query.data && query.data.length > 0 ? (
        <StickyActionBar
          left={
            <p className="text-[14px] leading-[20px] font-semibold tabular-nums text-[var(--ink)]">
              {changedIds.size > 0
                ? `${changedIds.size} produk diubah`
                : 'Belum ada perubahan stok'}
            </p>
          }
          right={
            <AdminButton
              data-tour="save-stock-button"
              variant="primary"
              size="md"
              onClick={() => setConfirmSaveOpen(true)}
              disabled={changedIds.size === 0 || isSaving}
            >
              {isSaving ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <Save className="size-4" aria-hidden="true" />
              )}
              <span>Simpan laporan harian</span>
            </AdminButton>
          }
        />
      ) : null}

      {/* Modal Konfirmasi Simpan Perubahan Stok */}
      <AdminModal
        open={confirmSaveOpen}
        onOpenChange={setConfirmSaveOpen}
        maxWidthClass="sm:max-w-md"
        title="Konfirmasi perubahan stok"
        description="Periksa ringkasan perubahan stok fisik berikut sebelum menyimpan laporan harian."
        footer={
          <>
            <AdminButton
              variant="outline"
              size="md"
              disabled={isSaving}
              onClick={() => setConfirmSaveOpen(false)}
            >
              Batal
            </AdminButton>
            <AdminButton
              variant="primary"
              size="md"
              disabled={isSaving}
              onClick={() => {
                setConfirmSaveOpen(false)
                onSave()
              }}
            >
              {isSaving ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
              <span>Simpan laporan</span>
            </AdminButton>
          </>
        }
      >
        {changedStocks.length > 0 ? (
          <ul className="divide-y divide-[var(--border)] rounded-[var(--r-control)] border border-[var(--border)] bg-[var(--surface-muted)] px-3.5 py-1 text-[13px]">
            {changedStocks.map((stock) => {
              const nextQty = editedStocks[stock.product_id] ?? stock.current_qty
              const delta = stock.current_qty - nextQty
              return (
                <li
                  key={stock.product_id}
                  className="flex items-center justify-between gap-3 py-2.5"
                >
                  <span className="min-w-0 truncate font-medium text-[var(--ink)]">
                    {stock.product_name}
                  </span>
                  <span className="shrink-0 tabular-nums text-[var(--ink-muted)]">
                    {stock.current_qty.toLocaleString('id-ID')} →{' '}
                    <strong className="font-semibold text-[var(--ink)]">
                      {nextQty.toLocaleString('id-ID')} {stock.product_unit}
                    </strong>
                    {delta > 0 ? (
                      <span className="ml-1.5 font-medium text-[var(--ink-muted)]">
                        (−{delta.toLocaleString('id-ID')})
                      </span>
                    ) : null}
                  </span>
                </li>
              )
            })}
          </ul>
        ) : null}
      </AdminModal>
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
  isRestockLockedByRecall: boolean
  onOpenRecallDetail: () => void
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
  isRestockLockedByRecall,
  onOpenRecallDetail,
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

  const setDirectQty = (stock: StockItem, nextQty: number) => {
    if (isRestockLockedByRecall) return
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
    <section aria-labelledby="order-heading" className="space-y-6 pb-20 lg:space-y-8 lg:pb-0">
      <PageHeader
        title="Ajukan restock"
        titleId="order-heading"
        description="Isi jumlah pcs pada produk yang ingin dipesan, lalu kirim pengajuan."
        actions={
          isRestockLockedByRecall ? (
            <StatusBadge tone="warning">Dikunci sementara</StatusBadge>
          ) : undefined
        }
      />

      {isRestockLockedByRecall ? (
        <div
          role="status"
          className="flex flex-col gap-3 rounded-[var(--r-card)] border border-[var(--warning)]/30 bg-[var(--warning-soft)] p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 size-5 shrink-0 text-[var(--warning)]" aria-hidden="true" />
            <div>
              <p className="text-[14px] leading-[20px] font-semibold text-[var(--ink)]">
                Pengajuan restock sementara dinonaktifkan
              </p>
              <p className="mt-0.5 text-[13px] leading-[18px] text-[var(--ink-muted)]">
                Stok cabang Anda sedang dalam proses penarikan oleh Admin Pusat. Pengajuan restock akan dibuka kembali secara otomatis setelah Admin mengonfirmasi barang penarikan telah diterima di gudang.
              </p>
            </div>
          </div>
          <AdminButton
            variant="outline"
            size="sm"
            onClick={onOpenRecallDetail}
            className="shrink-0"
          >
            Lihat detail penarikan
          </AdminButton>
        </div>
      ) : null}

      {stocksQuery.isLoading ? (
        <SkeletonProductGrid count={4} label="Memuat daftar produk..." />
      ) : stocksQuery.isError ? (
        <AdminErrorState
          message={errorMessage(stocksQuery.error)}
          onRetry={() => void stocksQuery.refetch()}
        />
      ) : stocksQuery.data?.length === 0 ? (
        <AdminEmptyState
          icon={<PackagePlus className="size-5" />}
          title="Belum ada produk untuk dipesan"
          description="Produk akan muncul setelah admin menambahkan stok untuk cabang Anda."
        />
      ) : products.length > 0 ? (
        <fieldset
          disabled={isRestockLockedByRecall}
          className={isRestockLockedByRecall ? 'opacity-55' : ''}
        >
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 sm:gap-4">
            {products.map((stock) => {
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

              return (
                <SurfaceCard
                  key={stock.product_id}
                  className={
                    isExceeded
                      ? 'p-4 sm:p-5 border-[var(--warning)] ring-1 ring-[var(--warning)]'
                      : isSelected
                        ? 'p-4 sm:p-5 border-[var(--brand)] ring-1 ring-[var(--brand)]'
                        : 'p-4 sm:p-5'
                  }
                >
                  <div className="flex h-full flex-col justify-between gap-4">
                    <div className="space-y-3">
                      {/* Thumbnail + Nama + StatusBadge */}
                      <div className="flex items-start gap-3">
                        <div className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-[var(--r-control)] bg-[var(--surface-muted)] p-1.5 sm:size-16">
                          {productImage ? (
                            <img
                              src={productImage}
                              alt={stock.product_name}
                              loading="lazy"
                              decoding="async"
                              className="h-full w-full object-contain"
                            />
                          ) : (
                            <Store className="size-5 text-[var(--ink-muted)]" aria-hidden="true" />
                          )}
                        </div>
                        <div className="flex min-w-0 flex-1 items-start justify-between gap-2">
                          <h2
                            className="line-clamp-2 text-[15px] leading-[22px] font-semibold text-[var(--ink)]"
                            title={stock.product_name}
                          >
                            {stock.product_name}
                          </h2>
                          {stockStatusToBadge(status)}
                        </div>
                      </div>

                      {/* 2 Stat: Stok toko & Stok pusat */}
                      <div className="grid grid-cols-2 gap-3 rounded-[var(--r-control)] bg-[var(--surface-muted)] px-3.5 py-2.5">
                        <div className="min-w-0">
                          <span className="block text-[13px] leading-[18px] font-medium text-[var(--ink-muted)]">
                            Stok toko
                          </span>
                          <div className="mt-0.5 flex items-baseline gap-1">
                            <strong className="text-[18px] leading-[24px] font-bold tabular-nums text-[var(--ink)]">
                              {stock.current_qty.toLocaleString('id-ID')}
                            </strong>
                            <span className="text-[13px] text-[var(--ink-muted)]">
                              {stock.product_unit}
                            </span>
                          </div>
                        </div>
                        <div className="min-w-0">
                          <span className="block text-[13px] leading-[18px] font-medium text-[var(--ink-muted)]">
                            Stok pusat
                          </span>
                          <div className="mt-0.5 flex items-baseline gap-1">
                            <strong
                              className={`text-[18px] leading-[24px] font-bold tabular-nums ${
                                isExceeded ? 'text-[var(--warning)]' : 'text-[var(--ink)]'
                              }`}
                            >
                              {centralQty === undefined
                                ? '—'
                                : centralQty.toLocaleString('id-ID')}
                            </strong>
                            {centralQty !== undefined ? (
                              <span className="text-[13px] text-[var(--ink-muted)]">
                                {stock.product_unit}
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Baris Aksi: Chip Saran / +10 / +20 lalu Stepper */}
                    <div className="space-y-3 border-t border-[var(--border)] pt-3.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {suggestedQty > 0 ? (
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
                            className="inline-flex h-9 cursor-pointer items-center rounded-[var(--r-pill)] bg-[var(--brand-soft)] px-3 text-[12px] font-semibold tabular-nums text-[var(--brand)] transition-colors hover:bg-[var(--brand)] hover:text-white"
                          >
                            Saran {suggestedQty}
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => setDirectQty(stock, currentOrderQty + 10)}
                          className="inline-flex h-9 cursor-pointer items-center rounded-[var(--r-pill)] bg-[var(--surface-muted)] px-3 text-[12px] font-semibold tabular-nums text-[var(--ink)] transition-colors hover:bg-[var(--border)]"
                          aria-label={`Tambah 10 ${stock.product_unit} ${stock.product_name}`}
                        >
                          +10
                        </button>
                        <button
                          type="button"
                          onClick={() => setDirectQty(stock, currentOrderQty + 20)}
                          className="inline-flex h-9 cursor-pointer items-center rounded-[var(--r-pill)] bg-[var(--surface-muted)] px-3 text-[12px] font-semibold tabular-nums text-[var(--ink)] transition-colors hover:bg-[var(--border)]"
                          aria-label={`Tambah 20 ${stock.product_unit} ${stock.product_name}`}
                        >
                          +20
                        </button>
                        {selected ? (
                          <button
                            type="button"
                            onClick={() => onRemove(stock.product_id)}
                            className="inline-flex h-9 cursor-pointer items-center rounded-[var(--r-pill)] px-2.5 text-[12px] font-semibold text-[var(--brand)] hover:bg-[var(--brand-soft)]"
                            aria-label={`Reset ${stock.product_name}`}
                          >
                            Reset
                          </button>
                        ) : null}
                      </div>

                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setDirectQty(stock, currentOrderQty - 1)}
                          disabled={currentOrderQty <= 0}
                          className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-[var(--r-control)] border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] transition-colors hover:bg-[var(--surface-muted)] disabled:cursor-not-allowed disabled:opacity-40 sm:size-10"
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
                          className={`h-11 w-20 rounded-[var(--r-control)] border text-center text-[15px] font-semibold tabular-nums focus:border-[var(--brand)] focus:outline-none sm:h-10 ${
                            isExceeded
                              ? 'border-[var(--warning)] bg-[var(--surface)] text-[var(--warning)]'
                              : selected
                                ? 'border-[var(--brand)] bg-[var(--surface)] text-[var(--ink)]'
                                : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)]'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => setDirectQty(stock, currentOrderQty + 1)}
                          className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-[var(--r-control)] border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] transition-colors hover:bg-[var(--surface-muted)] sm:size-10"
                          aria-label={`Tambah jumlah ${stock.product_name}`}
                        >
                          <Plus className="size-4" aria-hidden="true" />
                        </button>
                      </div>

                      {selected && isExceeded && centralQty !== undefined ? (
                        <div className="flex items-start gap-2 rounded-[var(--r-control)] bg-[var(--warning-soft)] px-3 py-2 text-[12px] leading-[16px] font-medium text-[var(--warning)]">
                          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                          <span>
                            Stok pusat tersedia {centralQty.toLocaleString('id-ID')}{' '}
                            {stock.product_unit}. Sisanya menunggu pasokan pabrik.
                          </span>
                        </div>
                      ) : null}
                    </div>
                  </div>
                </SurfaceCard>
              )
            })}
          </div>
        </fieldset>
      ) : null}

      {/* Section Catatan untuk admin (opsional) */}
      <SurfaceCard className="p-4 sm:p-5">
        <div className="space-y-3">
          {hasAnyExceeded ? (
            <div className="flex items-start gap-2 rounded-[var(--r-control)] bg-[var(--warning-soft)] px-3.5 py-2.5 text-[13px] leading-[18px] text-[var(--warning)]">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <div>
                <p className="font-semibold">Sebagian pesanan menjadi pre-order</p>
                <p className="mt-0.5 text-[var(--ink-muted)]">
                  Stok yang tersedia langsung dipesan. Sisanya ditunda sampai pasokan pabrik masuk, lalu diproses sesuai urutan pengajuan.
                </p>
              </div>
            </div>
          ) : null}

          {hasInvalidQty ? (
            <p role="alert" className="text-[13px] font-semibold text-[var(--danger)]">
              Isi jumlah minimal 1 pcs untuk setiap barang yang dipilih.
            </p>
          ) : null}

          <div>
            <label
              htmlFor="order-note"
              className="block text-[13px] leading-[18px] font-medium text-[var(--ink-muted)]"
            >
              Catatan untuk admin (opsional)
            </label>
            <textarea
              data-tour="restock-note-input"
              id="order-note"
              rows={2}
              value={note}
              onChange={(event) => onNoteChange(event.target.value)}
              disabled={isRestockLockedByRecall}
              placeholder="Contoh: dibutuhkan sebelum Jumat untuk akhir pekan"
              className={`${adminInputClass} mt-1.5 min-h-[76px] resize-y py-2.5`}
              maxLength={500}
            />
          </div>
        </div>
      </SurfaceCard>

      {/* StickyActionBar Pengajuan */}
      <StickyActionBar
        left={
          <span className="text-[14px] leading-[20px] font-semibold tabular-nums text-[var(--ink)]">
            {orderItems.length} produk · {totalOrderQty.toLocaleString('id-ID')} pcs
          </span>
        }
        right={
          <AdminButton
            data-tour="submit-order-button"
            variant="primary"
            size="md"
            onClick={onSubmit}
            disabled={
              isRestockLockedByRecall ||
              orderItems.length === 0 ||
              hasInvalidQty ||
              isSubmitting
            }
          >
            {isSubmitting ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : null}
            <span>
              {isRestockLockedByRecall
                ? 'Restock dikunci'
                : orderItems.length === 0
                  ? 'Pilih produk dulu'
                  : 'Kirim pengajuan'}
            </span>
          </AdminButton>
        }
      />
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
  const filterTabRefs = useRef<Partial<Record<MitraOrderStatusFilter, HTMLButtonElement | null>>>({})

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

  useEffect(() => {
    const activeButton = filterTabRefs.current[statusFilter]
    if (!activeButton) return
    activeButton.scrollIntoView({
      behavior: 'smooth',
      inline: 'center',
      block: 'nearest',
    })
  }, [statusFilter, allOrders.length])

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
    { status: 'diproses', label: 'Diproses', fullLabel: 'Menunggu Persetujuan' },
    { status: 'disetujui', label: 'Disetujui', fullLabel: 'Disetujui' },
    { status: 'dipacking', label: 'Packing', fullLabel: 'Dipacking' },
    { status: 'dalam_pengiriman', label: 'Dikirim', fullLabel: 'Dalam Pengiriman' },
    { status: 'selesai', label: 'Selesai', fullLabel: 'Selesai' },
    { status: 'ditolak', label: 'Ditolak', fullLabel: 'Ditolak' },
  ]

  const orderBadgeTone = (status: OrderStatus) => {
    if (status === 'selesai' || status === 'disetujui') return 'success' as const
    if (status === 'dalam_pengiriman' || status === 'ditunda') return 'warning' as const
    if (status === 'ditolak') return 'danger' as const
    return 'neutral' as const
  }

  return (
    <section aria-labelledby="history-heading" className="space-y-6">
      <div data-tour="order-history-list">
        <PageHeader
          title="Status pesanan"
          titleId="history-heading"
          description="Pantau progres dan riwayat restock cabang."
          actions={
            allOrders.length > 0 ? (
              <AdminButton
                variant="primary"
                size="md"
                onClick={onOpenOrder}
                className="w-full sm:w-auto"
              >
                <PackagePlus className="size-4" aria-hidden="true" />
                <span>Ajukan restock baru</span>
              </AdminButton>
            ) : undefined
          }
        />
      </div>

      {query.isLoading ? <SkeletonListCards label="Memuat pesanan cabang..." rows={4} /> : null}

      {query.isError ? (
        <AdminErrorState
          message={errorMessage(query.error)}
          onRetry={() => void query.refetch()}
        />
      ) : null}

      {!query.isLoading && allOrders.length === 0 && !showDeliverySimulation ? (
        <AdminEmptyState
          icon={<Truck className="size-5" />}
          title="Belum ada pesanan"
          description="Ajukan restock pertama untuk produk yang mulai menipis."
          action={
            <div className="flex flex-wrap justify-center gap-2.5">
              <AdminButton variant="primary" size="md" onClick={onOpenOrder}>
                Ajukan restock
              </AdminButton>
              <AdminButton
                variant="outline"
                size="md"
                onClick={() => setSimulationOpen(true)}
              >
                Coba simulasi penerimaan
              </AdminButton>
            </div>
          }
        />
      ) : null}

      {allOrders.length > 0 ? (
        <div className="relative -mx-4 sm:mx-0">
          <div
            role="group"
            aria-label="Filter status pesanan"
            className="admin-no-scrollbar flex snap-x snap-mandatory flex-nowrap items-center gap-2 overflow-x-auto scroll-smooth px-4 pb-1 sm:px-0"
          >
            {filterTabs.map(({ status, label, fullLabel }) => {
              const count = statusCounts[status]
              const isSelected = statusFilter === status
              return (
                <button
                  key={status}
                  ref={(node) => {
                    filterTabRefs.current[status] = node
                  }}
                  type="button"
                  aria-pressed={isSelected}
                  title={fullLabel}
                  onClick={() => {
                    setStatusFilter(status)
                  }}
                  className={`inline-flex h-10 shrink-0 snap-center cursor-pointer items-center gap-2 rounded-[var(--r-pill)] px-3.5 text-[13px] font-medium whitespace-nowrap transition-all duration-200 ease-out active:scale-[0.96] sm:h-9 ${
                    isSelected
                      ? 'bg-[var(--ink)] text-white shadow-[0_6px_16px_-8px_rgba(28,26,36,0.45)]'
                      : count === 0
                        ? 'bg-[var(--surface-muted)] text-[var(--ink-muted)] opacity-60 hover:opacity-100'
                        : 'bg-[var(--surface-muted)] text-[var(--ink-muted)] hover:bg-[var(--surface)] hover:text-[var(--ink)]'
                  }`}
                >
                  <span className="sm:hidden">{label}</span>
                  <span className="hidden sm:inline">{fullLabel}</span>
                  <span
                    className={`inline-flex h-5 min-w-5 items-center justify-center rounded-[var(--r-pill)] px-1.5 text-[12px] leading-none font-medium tabular-nums transition-colors duration-200 ${
                      isSelected
                        ? 'bg-white/20 text-white'
                        : 'bg-[var(--surface)] text-[var(--ink-muted)]'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              )
            })}
          </div>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-[var(--bg)] to-transparent sm:hidden"
          />
        </div>
      ) : null}

      {showDeliverySimulation ? (
        <DeliveryTourSimulation
          step={deliveryTourStep}
          onClose={() => {
            setSimulationOpen(false)
            setDemoScannerOpen(false)
          }}
          onOpenScanner={() => setDemoScannerOpen(true)}
        />
      ) : null}

      {/* List Riwayat Pesanan */}
      {filteredOrders.length > 0 ? (
        <div key={statusFilter} className="mitra-tab-fade space-y-3">
          {filteredOrders.map((order) => {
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

            const proofBadge =
              order.status === 'selesai' && order.receipt_photo_present ? (
                <StatusBadge tone="success">Bukti diterima</StatusBadge>
              ) : order.status === 'selesai' && !order.receipt_photo_present ? (
                <span
                  role="img"
                  aria-label={
                    order.receipt_proof_requested_at
                      ? 'Admin meminta foto bukti'
                      : 'Foto bukti belum diunggah'
                  }
                  title={
                    order.receipt_proof_requested_at
                      ? 'Admin meminta foto bukti'
                      : 'Foto bukti belum diunggah'
                  }
                  className="inline-grid size-6 shrink-0 place-items-center rounded-full bg-[var(--warning-soft)] text-[var(--warning)]"
                >
                  <CameraOff className="size-3.5" aria-hidden="true" />
                </span>
              ) : order.status === 'dalam_pengiriman' ? (
                <span
                  role="img"
                  aria-label="Pindai barcode untuk terima"
                  title="Pindai barcode untuk terima"
                  className="inline-grid size-7 shrink-0 place-items-center rounded-full bg-[var(--warning-soft)] text-[var(--warning)]"
                >
                  <ScanBarcode className="size-4" aria-hidden="true" />
                </span>
              ) : undefined

            return (
              <div
                key={order.id}
                data-tour={
                  order.status === 'dalam_pengiriman'
                    ? 'delivery-order-card'
                    : undefined
                }
              >
                <ListRow
                  title={formatOrderDate(order.created_at)}
                  badge={
                    order.status === 'selesai' ? (
                      <span
                        role="img"
                        aria-label="Pesanan selesai"
                        title="Selesai"
                        className="inline-grid size-6 shrink-0 place-items-center rounded-full bg-[var(--success-soft)] text-[var(--success)]"
                      >
                        <Check className="size-3.5" strokeWidth={2.75} aria-hidden="true" />
                      </span>
                    ) : order.status === 'diproses' ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface-muted)] px-2.5 py-0.5 text-[12px] leading-[18px] font-semibold text-[var(--ink-muted)]">
                        <svg
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                          className="size-3.5 shrink-0"
                        >
                          <circle cx="12" cy="12" r="9" />
                          <line x1="12" y1="12" x2="15.5" y2="12" />
                          <line
                            x1="12"
                            y1="12"
                            x2="12"
                            y2="6.5"
                            className="status-clock-minute"
                          />
                        </svg>
                        <span>Menunggu persetujuan</span>
                      </span>
                    ) : order.status === 'disetujui' ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--success-soft)] px-2.5 py-0.5 text-[12px] leading-[18px] font-semibold text-[var(--success)]">
                        <CheckCircle2
                          className="status-check-pop size-3.5 shrink-0"
                          strokeWidth={2.3}
                          aria-hidden="true"
                        />
                        <span>{ORDER_STATUS_LABEL[order.status]}</span>
                      </span>
                    ) : order.status === 'dipacking' ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface-muted)] px-2.5 py-0.5 text-[12px] leading-[18px] font-semibold text-[var(--ink)]">
                        <svg
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                          className="size-4 shrink-0 overflow-visible"
                        >
                          <rect
                            x="9.5"
                            y="3"
                            width="5"
                            height="4"
                            rx="1"
                            fill="currentColor"
                            stroke="none"
                            className="status-pack-item"
                          />
                          <g className="status-pack-box">
                            <path d="M4.5 10.5h15l-1 8.5a1.5 1.5 0 0 1-1.5 1.3H7A1.5 1.5 0 0 1 5.5 19l-1-8.5Z" />
                            <path d="M3 10.5 6 7h12l3 3.5" />
                            <path d="M12 10.5v9.8" opacity="0.55" />
                          </g>
                        </svg>
                        <span>{ORDER_STATUS_LABEL[order.status]}</span>
                      </span>
                    ) : order.status === 'dalam_pengiriman' ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--warning-soft)] px-2.5 py-0.5 text-[12px] leading-[18px] font-semibold text-[var(--warning)]">
                        <span
                          aria-hidden="true"
                          className="inline-flex items-center gap-0.5"
                        >
                          <span className="relative inline-flex h-4 w-12 items-center overflow-hidden">
                            <span className="delivery-road-dash absolute bottom-0.5 left-0 h-[1.5px] w-[calc(100%+12px)] opacity-45" />
                            <Truck
                              className="delivery-truck-drive relative z-10 size-3.5 shrink-0"
                              strokeWidth={2.2}
                            />
                          </span>
                          <Store className="size-3.5 shrink-0 opacity-90" strokeWidth={2.2} />
                        </span>
                        <span>{ORDER_STATUS_LABEL[order.status]}</span>
                      </span>
                    ) : (
                      <StatusBadge tone={orderBadgeTone(order.status)}>
                        {ORDER_STATUS_LABEL[order.status]}
                      </StatusBadge>
                    )
                  }
                  meta={
                    <span className="tabular-nums">
                      <span>{order.items.length} produk</span>
                      {formatOrderTime(order.created_at) ? (
                        <span> · {formatOrderTime(order.created_at)} WIB</span>
                      ) : null}
                      {order.admin_note ? <span> · Ada catatan</span> : null}
                    </span>
                  }
                  rightPrimary={`${(isApproved ? totalApproved : totalRequested).toLocaleString('id-ID')} pcs`}
                  rightSecondary={proofBadge}
                  className="transition-all duration-200 ease-out hover:-translate-y-0.5 hover:shadow-[0_10px_24px_-12px_rgba(28,26,36,0.14)] active:scale-[0.985]"
                  onClick={() => {
                    setSelectedOrderId(order.id)
                    setReceiptPhoto(null)
                    setReceiptPhotoError('')
                  }}
                />
              </div>
            )
          })}
        </div>
      ) : allOrders.length > 0 && !showDeliverySimulation ? (
        <AdminEmptyState
          icon={<Truck className="size-5" />}
          title="Tidak ada pesanan dengan status ini"
          description="Pilih status lain atau tampilkan semua pesanan untuk melihat riwayat lengkap."
          action={
            <AdminButton
              variant="outline"
              size="sm"
              onClick={() => setStatusFilter('semua')}
            >
              Tampilkan semua pesanan
            </AdminButton>
          }
        />
      ) : null}

      {/* Modal Detail Pesanan */}
      {selectedOrder ? (
        <AdminModal
          open={Boolean(selectedOrder)}
          onOpenChange={(open) => {
            if (!open) {
              setSelectedOrderId(null)
              setReceiptPhoto(null)
              setReceiptPhotoError('')
            }
          }}
          maxWidthClass="sm:max-w-lg"
          closeLabel="Tutup detail pesanan"
          title={
            <span className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[14px] font-semibold tabular-nums text-[var(--ink)]">
                {selectedOrder.order_no}
              </span>
              <StatusBadge tone={orderBadgeTone(selectedOrder.status)}>
                {ORDER_STATUS_LABEL[selectedOrder.status]}
              </StatusBadge>
            </span>
          }
          description={`Diajukan pada ${formatDetailedDateTime(selectedOrder.created_at)}`}
          footer={
            selectedOrder.status === 'selesai' && !selectedOrder.receipt_photo_present ? (
              <AdminButton
                variant="primary"
                size="md"
                disabled={!receiptPhoto || uploadingProof || preparingPhoto}
                onClick={() => {
                  if (!receiptPhoto) return
                  void onUploadProof(selectedOrder.id, receiptPhoto)
                    .then(() => setReceiptPhoto(null))
                    .catch(() => undefined)
                }}
              >
                {uploadingProof ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <ImagePlus className="size-4" aria-hidden="true" />
                )}
                <span>Kirim foto bukti</span>
              </AdminButton>
            ) : selectedOrder.status === 'dalam_pengiriman' ? (
              <AdminButton
                data-tour="delivery-confirm-button"
                variant="primary"
                size="md"
                onClick={() => setScanOpen(true)}
                disabled={confirming}
              >
                <Truck className="size-4" aria-hidden="true" />
                <span>Pindai barcode &amp; terima</span>
              </AdminButton>
            ) : undefined
          }
        >
          <div className="space-y-5">
            {selectedOrder.status === 'dalam_pengiriman' ? (
              <div className="rounded-[var(--r-control)] border border-[var(--border)] bg-[var(--surface-muted)] p-4 text-[14px] text-[var(--ink)]">
                <p className="font-semibold">Manifest pengiriman</p>
                <p className="mt-1 text-[13px] text-[var(--ink-muted)]">
                  {selectedOrder.items.length} jenis produk ·{' '}
                  <span className="font-semibold tabular-nums text-[var(--ink)]">
                    {selectedOrder.items
                      .reduce((sum, item) => sum + (item.qty_approved ?? 0), 0)
                      .toLocaleString('id-ID')}{' '}
                    pcs
                  </span>{' '}
                  disetujui
                </p>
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

            {/* Rincian barang */}
            <div>
              <h4 className="mb-2.5 text-[13px] leading-[18px] font-semibold text-[var(--ink-muted)]">
                Rincian barang ({selectedOrder.items.length} item)
              </h4>
              <div className="divide-y divide-[var(--border)] overflow-hidden rounded-[12px] bg-[var(--surface-muted)]">
                {selectedOrder.items.map((item) => {
                  const thumb = getProductImageUrl(item.product_name)
                  return (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-3 px-4 py-3 text-[14px]"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="flex size-10 shrink-0 items-center justify-center rounded-[var(--r-control)] border border-[var(--border)] bg-[var(--surface)] p-1">
                          {thumb ? (
                            <img
                              src={thumb}
                              alt={item.product_name}
                              className="h-full w-full object-contain"
                            />
                          ) : (
                            <PackagePlus
                              className="size-4 text-[var(--ink-muted)]"
                              aria-hidden="true"
                            />
                          )}
                        </div>
                        <p className="truncate font-medium text-[var(--ink)]">
                          {item.product_name}
                        </p>
                      </div>

                      <div className="shrink-0 text-right tabular-nums">
                        {item.qty_approved !== null ? (
                          <div className="flex flex-col items-end">
                            {item.qty_approved !== item.qty_requested ? (
                              <span className="text-[12px] text-[var(--ink-muted)] line-through">
                                Diminta {item.qty_requested} {item.product_unit}
                              </span>
                            ) : null}
                            <span className="text-[14px] font-semibold text-[var(--ink)]">
                              Disetujui {item.qty_approved} {item.product_unit}
                            </span>
                          </div>
                        ) : (
                          <span className="text-[14px] font-semibold text-[var(--ink)]">
                            Diminta {item.qty_requested} {item.product_unit}
                          </span>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>

            {selectedOrder.status === 'ditunda' ? (
              <div className="space-y-1.5 rounded-[var(--r-control)] bg-[var(--warning-soft)] p-4 text-[13px]">
                <div className="flex items-start gap-2 text-[var(--warning)]">
                  <Clock className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  <div>
                    <p className="font-semibold">Pesanan menunggu pasokan pabrik</p>
                    <p className="mt-0.5 text-[var(--ink-muted)]">
                      Stok yang sudah ada telah dicadangkan. Sisanya akan dialokasikan sesuai urutan saat stok pusat ditambah.
                    </p>
                  </div>
                </div>
                {selectedOrder.items.map((item) => (
                  <p key={item.id} className="pl-6 font-medium tabular-nums text-[var(--ink)]">
                    {item.product_name}: {item.qty_reserved} dari {item.qty_requested} pcs dicadangkan
                  </p>
                ))}
              </div>
            ) : null}

            {selectedOrder.admin_note ? (
              <div className="rounded-[var(--r-control)] border border-[var(--border)] bg-[var(--surface-muted)] p-4 text-[13px]">
                <div className="flex items-center gap-2 font-semibold text-[var(--ink)]">
                  <MessageSquare className="size-4 text-[var(--ink-muted)]" aria-hidden="true" />
                  <span>Catatan admin pusat</span>
                </div>
                <p className="mt-1.5 text-[var(--ink)]">"{selectedOrder.admin_note}"</p>
              </div>
            ) : null}

            {selectedOrder.status === 'ditolak' && selectedOrder.rejected_reason ? (
              <div className="flex items-start gap-2.5 rounded-[var(--r-control)] bg-[var(--danger-soft)] p-4 text-[13px]">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-[var(--danger)]" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="font-semibold text-[var(--danger)]">Alasan penolakan admin</p>
                  <p className="mt-0.5 text-[var(--ink)]">{selectedOrder.rejected_reason}</p>
                </div>
              </div>
            ) : null}

            {selectedOrder.note ? (
              <p className="text-[13px] text-[var(--ink-muted)]">
                Catatan dari cabang:{' '}
                <span className="font-medium text-[var(--ink)]">{selectedOrder.note}</span>
              </p>
            ) : null}

            {selectedOrder.status === 'ditunda' ||
            selectedOrder.status === 'diproses' ||
            selectedOrder.status === 'disetujui' ? (
              <div className="flex flex-wrap gap-2 border-t border-[var(--border)] pt-4">
                {selectedOrder.status === 'diproses' ? (
                  <AdminButton
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setEditTarget(selectedOrder)
                      setSelectedOrderId(null)
                    }}
                  >
                    Edit pengajuan
                  </AdminButton>
                ) : null}
                {!cancelMode ? (
                  <AdminButton
                    variant="danger-soft"
                    size="sm"
                    onClick={() => setCancelMode(true)}
                  >
                    Batalkan pesanan
                  </AdminButton>
                ) : (
                  <div className="w-full rounded-[var(--r-control)] border border-[var(--border)] bg-[var(--surface-muted)] p-4">
                    <p className="text-[14px] font-medium text-[var(--ink)]">
                      Batalkan pengajuan ini? Pesanan tidak akan dikirim.
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <AdminButton
                        variant="outline"
                        size="sm"
                        onClick={() => setCancelMode(false)}
                      >
                        Kembali
                      </AdminButton>
                      <AdminButton
                        variant="danger"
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
                      </AdminButton>
                    </div>
                  </div>
                )}
              </div>
            ) : null}

            {selectedOrder.status === 'selesai' ? (
              <div className="space-y-4">
                <div className="flex items-start gap-2.5 rounded-[var(--r-control)] bg-[var(--success-soft)] px-4 py-3 text-[13px] font-medium text-[var(--success)]">
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  <span>
                    Pesanan selesai. Barang diterima dan stok cabang sudah bertambah.
                  </span>
                </div>

                {selectedOrder.receipt_photo_present ? (
                  <p className="text-[13px] font-medium text-[var(--success)]">
                    Foto bukti sudah dikirim ke admin pusat.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {selectedOrder.receipt_proof_requested_at ? (
                      <p className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--warning)]">
                        <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
                        <span>Admin pusat meminta foto bukti untuk pesanan ini.</span>
                      </p>
                    ) : null}

                    <FileDropzone
                      previewUrl={receiptPhoto}
                      fileName="Foto bukti penerimaan"
                      accept="image/jpeg,image/png,image/webp"
                      hint="Format JPG, PNG, atau WebP · maks. 5 MB"
                      buttonLabel="Pilih foto"
                      loading={preparingPhoto}
                      disabled={uploadingProof}
                      onFileSelect={(file) => void handleReceiptFile(file)}
                      onRemove={() => {
                        setReceiptPhoto(null)
                        setReceiptPhotoError('')
                      }}
                    />

                    {receiptPhotoError ? (
                      <p className="text-[13px] font-medium text-[var(--danger)]" role="alert">
                        {receiptPhotoError}
                      </p>
                    ) : null}
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </AdminModal>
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
    <AdminModal
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      title={`Edit pengajuan ${order.order_no}`}
      description="Atur jumlah barang sebelum admin menyetujui pesanan."
      maxWidthClass="sm:max-w-lg"
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <AdminButton
            type="button"
            variant="outline"
            onClick={onClose}
            className="w-full sm:w-auto"
          >
            Batal
          </AdminButton>
          <AdminButton
            type="button"
            variant="primary"
            disabled={pending || !items.length}
            onClick={() =>
              void onSave(order.id, note, items)
                .then(onClose)
                .catch(() => undefined)
            }
            className="w-full sm:w-auto"
          >
            {pending ? 'Menyimpan...' : 'Simpan perubahan'}
          </AdminButton>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="space-y-2.5">
          {currentItems.map((item) => {
            const qty = quantities[item.product_id] ?? 0
            return (
              <div
                key={item.product_id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[var(--border)] bg-[var(--surface-muted)] p-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[14px] leading-[20px] font-semibold text-[var(--ink)]">
                    {item.product_name}
                  </p>
                  <p className="text-[12px] leading-[16px] text-[var(--ink-muted)] tabular-nums">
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
                    className="grid size-10 sm:size-9 cursor-pointer place-items-center rounded-[var(--r-control)] border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-muted)]"
                    aria-label={`Kurangi ${item.product_name}`}
                  >
                    <Minus className="size-3.5" aria-hidden="true" />
                  </button>
                  <NumericStockInput
                    value={qty}
                    onChange={(val) =>
                      setQuantities((current) => ({
                        ...current,
                        [item.product_id]: val,
                      }))
                    }
                    className="h-10 sm:h-9 w-16 rounded-[var(--r-control)] border border-[var(--border)] bg-[var(--surface)] px-1 text-center text-[14px] font-semibold text-[var(--ink)] tabular-nums"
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
                    className="grid size-10 sm:size-9 cursor-pointer place-items-center rounded-[var(--r-control)] border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-muted)]"
                    aria-label={`Tambah ${item.product_name}`}
                  >
                    <Plus className="size-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveProduct(item.product_id)}
                    className="grid size-10 sm:size-9 cursor-pointer place-items-center rounded-[var(--r-control)] text-[var(--ink-muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                    title="Hapus barang dari pengajuan"
                    aria-label={`Hapus ${item.product_name}`}
                  >
                    <X className="size-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            )
          })}
        </div>

        {unaddedProducts.length > 0 ? (
          <div className="rounded-[12px] border border-dashed border-[var(--border)] bg-[var(--surface)] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[13px] leading-[18px] font-semibold text-[var(--ink)]">
                  Produk lain tersedia
                </p>
                <p className="mt-0.5 text-[12px] leading-[16px] text-[var(--ink-muted)]">
                  Tambahkan kategori produk lain ke pengajuan ini.
                </p>
              </div>
              <StatusBadge tone="neutral">
                {unaddedProducts.length} tersedia
              </StatusBadge>
            </div>

            <div className="mt-3 space-y-2">
              {unaddedProducts.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-3 rounded-[10px] border border-[var(--border)] bg-[var(--surface-muted)] p-2.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-[13px] leading-[18px] font-semibold text-[var(--ink)]">
                      {p.name}
                    </p>
                    <p className="text-[12px] leading-[16px] text-[var(--ink-muted)] tabular-nums">
                      Stok pusat: {p.central_stock.toLocaleString('id-ID')} {p.unit}
                    </p>
                  </div>
                  <AdminButton
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleAddProduct(p)}
                  >
                    <Plus className="size-3.5" aria-hidden="true" />
                    <span>Tambah</span>
                  </AdminButton>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        <div className="space-y-1.5">
          <label
            htmlFor="edit-order-note"
            className="block text-[13px] leading-[18px] font-medium text-[var(--ink-muted)]"
          >
            Catatan cabang
          </label>
          <textarea
            id="edit-order-note"
            value={note}
            maxLength={1000}
            onChange={(event) => setNote(event.target.value)}
            className="min-h-[84px] w-full resize-y rounded-[var(--r-control)] border border-[var(--border)] bg-[var(--surface)] p-3 text-[14px] text-[var(--ink)]"
          />
        </div>

        {items.length === 0 ? (
          <p role="alert" className="text-[13px] font-medium text-[var(--danger)]">
            Sisakan minimal satu barang.
          </p>
        ) : null}
      </div>
    </AdminModal>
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
}: {
  user: User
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

  const photoInputRef = useRef<HTMLInputElement>(null)

  return (
    <section
      aria-label="Profil mitra"
      className="space-y-6 lg:space-y-8 pb-20 lg:pb-0"
    >
      <PageHeader
        title="Profil"
        description="Perbarui data cabang yang digunakan untuk pengiriman barang."
      />

      <form
        id="mitra-profile-form"
        className="space-y-6 lg:space-y-8"
        onSubmit={(event) => {
          event.preventDefault()
          saveProfile.mutate()
        }}
      >
        {/* Section 1: Foto profil */}
        <section>
          <SurfaceCard className="p-4 sm:p-6">
            <SectionHeader title="Foto profil" />
            <div className="flex flex-wrap items-center gap-4">
              {photo ? (
                <img
                  src={resolveImageUrl(photo) ?? ''}
                  alt="Foto profil mitra"
                  className="size-[72px] shrink-0 rounded-full border border-[var(--border)] object-cover"
                />
              ) : (
                <span className="grid size-[72px] shrink-0 place-items-center rounded-full border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--ink-muted)]">
                  <Store className="size-7" aria-hidden="true" />
                </span>
              )}

              <div className="min-w-0 flex-1 space-y-2">
                <input
                  ref={photoInputRef}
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
                  className="sr-only"
                />
                <div className="flex flex-wrap items-center gap-3">
                  <AdminButton
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isProcessingPhoto}
                    onClick={() => photoInputRef.current?.click()}
                  >
                    {isProcessingPhoto ? (
                      <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <ImagePlus className="size-4" aria-hidden="true" />
                    )}
                    <span>Ganti foto</span>
                  </AdminButton>
                  {photo ? (
                    <button
                      type="button"
                      onClick={() => {
                        setPhoto(null)
                        setPhotoError('')
                      }}
                      className="inline-flex min-h-11 sm:min-h-9 cursor-pointer items-center text-[13px] font-medium text-[var(--danger)] hover:underline"
                    >
                      Hapus foto
                    </button>
                  ) : null}
                </div>
                <p
                  id="profile-photo-help"
                  className="text-[13px] leading-[18px] text-[var(--ink-muted)]"
                >
                  JPG, PNG, atau WebP maksimal 5 MB. Foto akan dipotong persegi secara otomatis.
                </p>
                {photoError ? (
                  <p
                    id="profile-photo-error"
                    className="text-[13px] font-medium text-[var(--danger)]"
                    role="alert"
                  >
                    {photoError}
                  </p>
                ) : null}
              </div>
            </div>
          </SurfaceCard>
        </section>

        {/* Section 2: Data mitra */}
        <section>
          <SurfaceCard className="p-4 sm:p-6">
            <SectionHeader title="Data mitra" />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div data-tour="profile-section" className="space-y-1.5">
                <label
                  htmlFor="profile-name"
                  className="block text-[13px] leading-[18px] font-medium text-[var(--ink-muted)]"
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
                  className={adminInputClass}
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="profile-pic"
                  className="block text-[13px] leading-[18px] font-medium text-[var(--ink-muted)]"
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
                  className={adminInputClass}
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="profile-phone"
                  className="block text-[13px] leading-[18px] font-medium text-[var(--ink-muted)]"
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
                  className={adminInputClass}
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2 lg:col-span-3">
                <label
                  htmlFor="profile-address"
                  className="block text-[13px] leading-[18px] font-medium text-[var(--ink-muted)]"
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
                  className="min-h-[96px] w-full resize-y rounded-[var(--r-control)] border border-[var(--border)] bg-[var(--surface)] p-3 text-[14px] text-[var(--ink)] placeholder:text-[var(--ink-muted)] transition-colors focus:border-[var(--brand)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-soft)]"
                />
              </div>
            </div>
          </SurfaceCard>
        </section>

        {/* Section 3: Wilayah */}
        <section>
          <SurfaceCard className="p-4 sm:p-6">
            <SectionHeader title="Wilayah" />
            <RegionPicker
              idPrefix="profile-region"
              value={region}
              onChange={setRegion}
              theme="mitra"
            />
          </SurfaceCard>
        </section>

        {/* Desktop inline save */}
        <div className="hidden lg:flex lg:justify-end">
          <AdminButton
            type="submit"
            variant="primary"
            disabled={saveProfile.isPending || isProcessingPhoto}
          >
            {saveProfile.isPending || isProcessingPhoto ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <Save className="size-4" aria-hidden="true" />
            )}
            <span>Simpan profil</span>
          </AdminButton>
        </div>

        {/* Mobile sticky save */}
        <div className="lg:hidden">
          <StickyActionBar
            left={
              <p className="text-[13px] leading-[18px] text-[var(--ink-muted)]">
                Pastikan data cabang sudah benar
              </p>
            }
            right={
              <AdminButton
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
              </AdminButton>
            }
          />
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

  const dayStripItems = weekDays.map((d, index) => {
    const dStr = toLocalDateStr(d)
    const dayNameShort = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'][index] ?? ''
    const dayNameFull = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'][index] ?? ''
    const count = logsByDate.get(dStr)?.length ?? 0
    return {
      key: dStr,
      dayLabel: dayNameShort,
      dateNumber: d.getDate(),
      logCount: count,
      isSelected: dStr === activeDateStr,
      isToday: dStr === todayStr,
      ariaLabel: `${dayNameFull}, ${d.toLocaleDateString('id-ID', { day: 'numeric', month: 'long' })}, ${count} catatan`,
    }
  })

  return (
    <section aria-labelledby="mitra-logs-title" className="space-y-6">
      <div data-tour="stock-log-panel">
        <PageHeader
          title="Log stok"
          titleId="mitra-logs-title"
          description="Riwayat barang keluar dari laporan fisik dan barang masuk dari restock."
          actions={
            <div className="flex w-full items-center gap-2 sm:w-auto">
              <div
                role="group"
                aria-label="Mode tampilan log stok"
                className="grid flex-1 grid-cols-2 rounded-[var(--r-control)] border border-[var(--border)] bg-[var(--surface-muted)] p-0.5 sm:flex-initial"
              >
                <button
                  type="button"
                  onClick={() => setViewMode('calendar')}
                  aria-pressed={viewMode === 'calendar'}
                  className={`inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-[8px] px-3 text-[13px] font-semibold transition-colors sm:h-9 ${
                    viewMode === 'calendar'
                      ? 'bg-[var(--ink)] text-white'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  <Calendar className="size-4" aria-hidden="true" />
                  <span>Kalender</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('list')}
                  aria-pressed={viewMode === 'list'}
                  className={`inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-[8px] px-3 text-[13px] font-semibold transition-colors sm:h-9 ${
                    viewMode === 'list'
                      ? 'bg-[var(--ink)] text-white'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  <Clock className="size-4" aria-hidden="true" />
                  <span>Daftar</span>
                </button>
              </div>

              <AdminButton
                variant="outline"
                size="sm"
                onClick={handleExportCsv}
                disabled={filteredLogs.length === 0}
                aria-label="Unduh CSV log stok"
                className="shrink-0"
              >
                <Download className="size-4" aria-hidden="true" />
                <span className="hidden sm:inline">Unduh CSV</span>
              </AdminButton>
            </div>
          }
        />
      </div>

      {query.isError ? (
        <AdminErrorState
          message={errorMessage(query.error)}
          onRetry={() => void query.refetch()}
        />
      ) : null}

      {/* 3 StatCard (Stok terjual merah pastel, Stok masuk success, Laporan terakhir) */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3 sm:gap-4">
        <StatCard
          label="Stok terjual"
          value={
            query.isLoading ? (
              <SkeletonLine className="mt-1 h-7 w-24 rounded-lg" />
            ) : (
              `${totalConsumed.toLocaleString('id-ID')} pcs`
            )
          }
          helper={summaryScopeLabel}
          icon={<ArrowUp className="size-4" />}
          tone="danger"
        />
        <StatCard
          label="Stok masuk"
          value={
            query.isLoading ? (
              <SkeletonLine className="mt-1 h-7 w-24 rounded-lg" />
            ) : (
              `${totalReceived.toLocaleString('id-ID')} pcs`
            )
          }
          helper={summaryScopeLabel}
          icon={<ArrowDown className="size-4" />}
          tone="success"
        />
        <StatCard
          label="Laporan terakhir"
          value={
            query.isLoading ? (
              <SkeletonLine className="mt-1 h-7 w-28 rounded-lg" />
            ) : latestUpdate ? (
              new Date(latestUpdate).toLocaleDateString('id-ID', {
                day: 'numeric',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit',
              })
            ) : (
              '—'
            )
          }
          helper={
            query.isLoading
              ? ''
              : viewMode === 'calendar'
                ? `${summaryLogs.length.toLocaleString('id-ID')} catatan pekan ini`
                : `${summaryLogs.length.toLocaleString('id-ID')} catatan`
          }
          icon={<Clock className="size-4" />}
        />
      </div>

      {query.isLoading ? (
        <SkeletonListCards label="Memuat riwayat log perubahan..." rows={4} />
      ) : logs.length === 0 ? (
        <AdminEmptyState
          icon={<History className="size-5" />}
          title="Belum ada riwayat perubahan"
          description="Catatan perubahan stok fisik harian dan konfirmasi penerimaan pesanan restock akan otomatis tercatat di sini."
        />
      ) : viewMode === 'calendar' ? (
        <SurfaceCard className="space-y-5 p-4 sm:p-6">
          {/* Header Navigasi Minggu (simetris & tidak menumpuk di mobile maupun desktop) */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <AdminButton
                variant="outline"
                size="icon"
                onClick={() => {
                  setWeekOffset((w) => w - 1)
                  setSelectedBatch(null)
                }}
                aria-label="Minggu sebelumnya"
                title="Minggu sebelumnya"
                className="shrink-0 rounded-full"
              >
                <ChevronLeft className="size-4" aria-hidden="true" />
              </AdminButton>

              <div className="min-w-0 flex-1 text-center">
                <p className="truncate text-[15px] leading-[22px] font-semibold tabular-nums text-[var(--ink)]">
                  {formatWeekDateRange(weekDays)}
                </p>
                <p className="text-[12px] leading-[16px] font-medium text-[var(--ink-muted)]">
                  {weekOffset === 0
                    ? 'Minggu ini'
                    : weekOffset === -1
                      ? 'Minggu kemarin'
                      : `${Math.abs(weekOffset)} minggu lalu`}
                </p>
              </div>

              <AdminButton
                variant="outline"
                size="icon"
                onClick={() => {
                  setWeekOffset((w) => Math.min(0, w + 1))
                  setSelectedBatch(null)
                }}
                disabled={weekOffset >= 0}
                aria-label="Minggu berikutnya"
                title={weekOffset >= 0 ? 'Sudah berada di minggu ini' : 'Minggu berikutnya'}
                className="shrink-0 rounded-full"
              >
                <ChevronRight className="size-4" aria-hidden="true" />
              </AdminButton>
            </div>

            {weekOffset !== 0 ? (
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={() => {
                    setWeekOffset(0)
                    setSelectedDateStr(todayStr)
                    setSelectedBatch(null)
                  }}
                  className="inline-flex h-8 cursor-pointer items-center rounded-full bg-[var(--brand-soft)] px-3.5 text-[12px] leading-[16px] font-semibold text-[var(--brand)] transition-colors hover:bg-[var(--brand)] hover:text-white"
                >
                  Kembali ke hari ini
                </button>
              </div>
            ) : null}
          </div>

          <DayStrip
            days={dayStripItems}
            onSelect={(key) => {
              setSelectedDateStr(key)
              setSelectedBatch(null)
            }}
          />

          {/* Daftar log hari terpilih */}
          <div className="space-y-4 border-t border-[var(--border)] pt-5">
            <SectionHeader
              title={formatDayDate(activeDateObj)}
              description={
                dayBatches.length > 0
                  ? `${activeDateLogs.length} catatan dalam ${dayBatches.length} sesi`
                  : 'Tidak ada catatan perubahan stok pada tanggal ini'
              }
              action={
                activeDateLogs.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-2">
                    {totalDayConsumed > 0 ? (
                      <StatusBadge
                        tone="danger"
                        icon={<ArrowUp className="size-3.5" />}
                      >
                        Terjual {totalDayConsumed.toLocaleString('id-ID')} pcs
                      </StatusBadge>
                    ) : null}
                    {totalDayRestocked > 0 ? (
                      <StatusBadge
                        tone="success"
                        icon={<ArrowDown className="size-3.5" />}
                      >
                        Masuk {totalDayRestocked.toLocaleString('id-ID')} pcs
                      </StatusBadge>
                    ) : null}
                  </div>
                ) : undefined
              }
            />

            {dayBatches.length === 0 ? (
              <AdminEmptyState
                icon={<Calendar className="size-5" />}
                title="Belum ada aktivitas stok"
                description="Pilih tanggal lain yang memiliki penanda log di kalender di atas untuk melihat rinciannya."
              />
            ) : (
              <div className="space-y-2.5">
                {dayBatches.map((batch) => {
                  const isIncoming =
                    batch.source === 'order_received' ||
                    (batch.totalRestocked > 0 && batch.totalConsumed === 0)
                  return (
                    <ListRow
                      key={batch.key}
                      onClick={() => setSelectedBatch(batch)}
                      leading={
                        <span
                          aria-hidden="true"
                          className={`grid size-9 shrink-0 place-items-center rounded-full ${
                            isIncoming
                              ? 'bg-[var(--success-soft)] text-[var(--success)]'
                              : 'bg-[var(--surface-muted)] text-[var(--ink)]'
                          }`}
                        >
                          {isIncoming ? (
                            <ArrowDown className="size-4" />
                          ) : (
                            <ArrowUp className="size-4" />
                          )}
                        </span>
                      }
                      title={batch.timeFormatted}
                      badge={
                        <StatusBadge tone={isIncoming ? 'success' : 'neutral'} hideDot>
                          {batch.sourceLabel}
                        </StatusBadge>
                      }
                      meta={`${batch.totalItems} produk tercatat — ketuk untuk lihat rincian`}
                      rightPrimary={
                        <span className="flex items-center gap-2 tabular-nums">
                          {batch.totalConsumed > 0 ? (
                            <span className="text-[var(--ink)]">
                              −{batch.totalConsumed.toLocaleString('id-ID')} pcs
                            </span>
                          ) : null}
                          {batch.totalRestocked > 0 ? (
                            <span className="text-[var(--success)]">
                              +{batch.totalRestocked.toLocaleString('id-ID')} pcs
                            </span>
                          ) : null}
                        </span>
                      }
                    />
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
        </SurfaceCard>
      ) : (
        <SurfaceCard className="overflow-hidden !p-0">
          <div className="flex flex-col gap-3 border-b border-[var(--border)] p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <h2 className="text-[15px] leading-[22px] font-semibold text-[var(--ink)]">
                Semua catatan
              </h2>
              <p className="mt-0.5 text-[13px] tabular-nums text-[var(--ink-muted)]">
                {filteredLogs.length.toLocaleString('id-ID')} dari{' '}
                {logs.length.toLocaleString('id-ID')} catatan
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
              <div className="relative col-span-2 sm:w-52">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--ink-muted)]"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  aria-label="Cari produk dalam catatan stok"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari produk..."
                  className={`${adminInputClass} pl-9`}
                />
              </div>

              {productOptions.length > 1 ? (
                <select
                  value={selectedProduct}
                  onChange={(e) => setSelectedProduct(e.target.value)}
                  className={adminSelectClass}
                  aria-label="Filter berdasarkan produk"
                >
                  <option value="all">Semua produk</option>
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
                className={`${adminSelectClass} ${productOptions.length > 1 ? '' : 'col-span-2'}`}
                aria-label="Filter berdasarkan tipe aktivitas"
              >
                <option value="all">Semua tipe</option>
                <option value="manual_update">Laporan stok</option>
                <option value="order_received">Barang diterima</option>
              </select>

              {hasActiveListFilter ? (
                <AdminButton
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSearch('')
                    setSelectedProduct('all')
                    setSelectedSource('all')
                  }}
                  className="col-span-2 sm:col-span-1"
                >
                  Reset filter
                </AdminButton>
              ) : null}
            </div>
          </div>

          {filteredLogs.length === 0 ? (
            <div className="p-6">
              <AdminEmptyState
                icon={<Search className="size-5" />}
                title="Tidak ada log yang cocok"
                description="Coba ubah kata kunci pencarian atau reset filter untuk melihat catatan log lainnya."
              />
            </div>
          ) : (
            <div className="divide-y divide-[var(--border)]">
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
                    className="flex flex-col gap-2.5 px-4 py-3.5 transition-colors hover:bg-[var(--surface-muted)]/60 sm:flex-row sm:items-center sm:justify-between sm:px-5"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <span
                        aria-hidden="true"
                        className={`grid size-9 shrink-0 place-items-center rounded-full ${
                          isRestock
                            ? 'bg-[var(--success-soft)] text-[var(--success)]'
                            : 'bg-[var(--surface-muted)] text-[var(--ink)]'
                        }`}
                      >
                        {isRestock ? (
                          <ArrowDown className="size-4" />
                        ) : (
                          <ArrowUp className="size-4" />
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[15px] leading-[22px] font-semibold text-[var(--ink)]">
                          {log.product_name}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-[var(--ink-muted)]">
                          <span className="tabular-nums">
                            <span className="sm:hidden">
                              {formatCompactDateTime(log.created_at)}
                            </span>
                            <span className="hidden sm:inline">
                              {formatDetailedDateTime(log.created_at)}
                            </span>
                          </span>
                          <StatusBadge tone={isRestock ? 'success' : 'neutral'} hideDot>
                            {sourceLabel}
                          </StatusBadge>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-3 pl-12 sm:justify-end sm:pl-0">
                      <div className="flex items-center gap-1.5 text-[13px] tabular-nums text-[var(--ink-muted)]">
                        <span className="font-medium text-[var(--ink)]">
                          {log.qty_before.toLocaleString('id-ID')}
                        </span>
                        <span aria-hidden="true">→</span>
                        <span className="font-semibold text-[var(--ink)]">
                          {log.qty_after.toLocaleString('id-ID')} pcs
                        </span>
                      </div>
                      <span
                        className={`min-w-[68px] text-right text-[15px] font-semibold tabular-nums ${
                          isRestock ? 'text-[var(--success)]' : 'text-[var(--ink)]'
                        }`}
                      >
                        {isConsumption
                          ? `−${log.delta.toLocaleString('id-ID')} pcs`
                          : isRestock
                            ? `+${Math.abs(log.delta).toLocaleString('id-ID')} pcs`
                            : '0 pcs'}
                      </span>
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </SurfaceCard>
      )}
    </section>
  )
}

