import { useEffect, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { apiFetch, resolveApiPath } from './api'
import type { Order, OrderStatus } from './inventory-types'

type Role = 'admin' | 'mitra'
type Topic = 'orders' | 'stocks' | 'logs' | 'products' | 'notifications' | 'metrics' | 'partners' | 'ai'

export interface OrderStatusEvent {
  orderId: string
  orderNo: string
  partnerId: string
  partnerName?: string
  status: OrderStatus
  completedAt?: string | null
  deliveryCodeClaimedAt?: string | null
}

export interface ParsedInventoryEvent {
  topics: Topic[]
  orderUpdate?: OrderStatusEvent
}

export interface UseInventoryEventsOptions {
  onOrderUpdate?: (event: OrderStatusEvent) => void
}

const topics: Topic[] = [
  'orders',
  'stocks',
  'logs',
  'products',
  'notifications',
  'metrics',
  'partners',
  'ai',
]

const validOrderStatuses = new Set<OrderStatus>([
  'ditunda',
  'diproses',
  'disetujui',
  'dipacking',
  'dalam_pengiriman',
  'selesai',
  'ditolak',
  'dibatalkan',
])

const queryKeys: Record<Role, Partial<Record<Topic, string[][]>>> = {
  admin: {
    orders: [
      ['admin-orders'],
      ['admin-receipt-proof'],
    ],
    stocks: [['admin-stocks'], ['admin-stock-recalls']],
    logs: [
      ['admin-shipment-logs'],
      ['admin-stock-logs-partner'],
      ['admin-stock-log-partners'],
      ['admin-weekly-summary'],
      ['admin-live-weekly-summary'],
      ['admin-live-weekly-details'],
      ['admin-finance-summary'],
      ['admin-finance-weekly-history'],
      ['admin-finance-daily-history'],
    ],
    products: [
      ['admin-central-products'],
      ['admin-stocks'],
      ['admin-orders'],
      ['admin-metrics'],
      ['admin-ai-insights'],
    ],
    notifications: [['admin-notifications']],
    metrics: [['admin-metrics'], ['admin-ai-insights']],
    partners: [['admin-partners']],
    ai: [['admin-ai-run'], ['admin-ai-insights']],
  },
  mitra: {
    orders: [['mitra-orders']],
    stocks: [['mitra-stocks'], ['mitra-stock-recalls']],
    logs: [['mitra-stock-logs'], ['mitra-finance-summary']],
    products: [['central-products'], ['mitra-stocks']],
  },
}

export function parseInventoryEvent(raw: string): ParsedInventoryEvent {
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return { topics: [] }
    const obj = parsed as { topics?: unknown; orderUpdate?: unknown }
    const validTopics = Array.isArray(obj.topics)
      ? obj.topics.filter(
          (value): value is Topic =>
            typeof value === 'string' && topics.some((topic) => topic === value),
        )
      : []

    let orderUpdate: OrderStatusEvent | undefined
    if (obj.orderUpdate && typeof obj.orderUpdate === 'object') {
      const candidate = obj.orderUpdate as Record<string, unknown>
      if (
        typeof candidate.orderId === 'string' &&
        typeof candidate.orderNo === 'string' &&
        typeof candidate.partnerId === 'string' &&
        typeof candidate.status === 'string' &&
        validOrderStatuses.has(candidate.status as OrderStatus)
      ) {
        orderUpdate = {
          orderId: candidate.orderId,
          orderNo: candidate.orderNo,
          partnerId: candidate.partnerId,
          partnerName: typeof candidate.partnerName === 'string' ? candidate.partnerName : undefined,
          status: candidate.status as OrderStatus,
          completedAt: typeof candidate.completedAt === 'string' ? candidate.completedAt : null,
          deliveryCodeClaimedAt:
            typeof candidate.deliveryCodeClaimedAt === 'string'
              ? candidate.deliveryCodeClaimedAt
              : null,
        }
      }
    }

    return { topics: validTopics, orderUpdate }
  } catch {
    return { topics: [] }
  }
}

export function applyOrderStatusEvent(
  current: Order[] | undefined,
  event: OrderStatusEvent,
): Order[] | undefined {
  if (!current) return current
  const targetIndex = current.findIndex((order) => order.id === event.orderId)
  if (targetIndex < 0) return current
  const next = current.slice()
  const order = next[targetIndex]
  next[targetIndex] = {
    ...order,
    status: event.status,
    completed_at: event.completedAt ?? order.completed_at,
    delivery_code_claimed_at:
      event.deliveryCodeClaimedAt ?? order.delivery_code_claimed_at,
  }
  return next
}

export const HIDDEN_DISCONNECT_DELAY_MS = 3 * 60_000
export const RECONNECT_RESYNC_THRESHOLD_MS = 60_000

export function shouldResyncOnReconnect(
  disconnectedAt: number | null,
  nowMs: number = Date.now(),
  thresholdMs: number = RECONNECT_RESYNC_THRESHOLD_MS,
): boolean {
  if (disconnectedAt === null) return false
  return nowMs - disconnectedAt >= thresholdMs
}

export function useInventoryEvents(
  enabled: boolean,
  role: Role,
  options?: UseInventoryEventsOptions,
): void {
  const queryClient = useQueryClient()
  const queryClientRef = useRef(queryClient)
  queryClientRef.current = queryClient
  const onOrderUpdateRef = useRef(options?.onOrderUpdate)
  onOrderUpdateRef.current = options?.onOrderUpdate

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return

    let stopped = false
    let eventSource: EventSource | null = null
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null
    let hiddenCloseTimer: ReturnType<typeof setTimeout> | null = null
    let invalidateTimer: ReturnType<typeof setTimeout> | null = null
    let retryDelay = 3_000
    let hasConnected = false
    let disconnectedAt: number | null = null
    const pending = new Set<Topic>()

    const flush = () => {
      invalidateTimer = null
      if (pending.size === 0) return
      const keys = new Map<string, string[]>()
      for (const topic of pending) {
        for (const key of queryKeys[role][topic] ?? []) {
          keys.set(key.join(':'), key)
        }
      }
      pending.clear()
      for (const key of keys.values()) {
        void queryClientRef.current.invalidateQueries({ queryKey: key, refetchType: 'active' })
      }
    }

    const queue = (changed: Topic[]) => {
      for (const topic of changed) pending.add(topic)
      if (pending.size && !invalidateTimer) {
        invalidateTimer = setTimeout(flush, 80)
      }
    }

    const connect = () => {
      if (stopped || eventSource) return

      try {
        const url = resolveApiPath('/events')
        const es = new EventSource(url, { withCredentials: true })
        eventSource = es

        es.onopen = () => {
          retryDelay = 3_000
          if (hasConnected && shouldResyncOnReconnect(disconnectedAt, Date.now())) {
            queue(topics)
          }
          disconnectedAt = null
          hasConnected = true
        }

        es.addEventListener('inventory', (event) => {
          if (stopped) return
          const { topics: changed, orderUpdate } = parseInventoryEvent(event.data)
          if (orderUpdate) {
            const targetKey = role === 'admin' ? ['admin-orders'] : ['mitra-orders']
            queryClientRef.current.setQueryData<Order[]>(targetKey, (current) =>
              applyOrderStatusEvent(current, orderUpdate),
            )
            onOrderUpdateRef.current?.(orderUpdate)
          }
          if (changed.length > 0) {
            queue(changed)
          }
        })

        es.onerror = () => {
          if (stopped) return
          es.close()
          eventSource = null
          if (disconnectedAt === null) {
            disconnectedAt = Date.now()
          }

          const reconnect = () => {
            if (stopped || reconnectTimer) return
            const delay = retryDelay
            retryDelay = Math.min(retryDelay * 2, 30_000)
            reconnectTimer = setTimeout(() => {
              reconnectTimer = null
              connect()
            }, delay)
          }

          void apiFetch('/me')
            .then((response) => { if (response.status !== 401) reconnect() })
            .catch(reconnect)
        }
      } catch {
        if (disconnectedAt === null) {
          disconnectedAt = Date.now()
        }
        if (!reconnectTimer) {
          reconnectTimer = setTimeout(connect, 5_000)
        }
      }
    }

    const handleVisibility = () => {
      if (document.hidden) {
        // Biarkan SSE tetap tersambung saat pindah tab sebentar agar tidak memicu
        // siklus putus-sambung & refetch berulang; tutup hanya jika idle lama.
        if (!hiddenCloseTimer && eventSource) {
          hiddenCloseTimer = setTimeout(() => {
            hiddenCloseTimer = null
            if (!document.hidden || stopped) return
            if (eventSource) {
              eventSource.close()
              eventSource = null
              if (disconnectedAt === null) {
                disconnectedAt = Date.now()
              }
            }
            if (reconnectTimer) {
              clearTimeout(reconnectTimer)
              reconnectTimer = null
            }
          }, HIDDEN_DISCONNECT_DELAY_MS)
        }
      } else {
        if (hiddenCloseTimer) {
          clearTimeout(hiddenCloseTimer)
          hiddenCloseTimer = null
        }
        retryDelay = 3_000
        connect()
      }
    }

    document.addEventListener('visibilitychange', handleVisibility)
    if (!document.hidden) connect()

    return () => {
      stopped = true
      document.removeEventListener('visibilitychange', handleVisibility)
      if (hiddenCloseTimer) clearTimeout(hiddenCloseTimer)
      if (reconnectTimer) clearTimeout(reconnectTimer)
      if (invalidateTimer) clearTimeout(invalidateTimer)
      if (eventSource) {
        eventSource.close()
        eventSource = null
      }
    }
  }, [enabled, role])
}
