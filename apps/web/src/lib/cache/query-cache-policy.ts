import type { QueryClient } from '@tanstack/react-query'
import type { ChatScope } from '../chat-inflight-store'

/**
 * Kebijakan client-side caching terstandar untuk TanStack Query di Daisuki Inventory.
 * - SSE_CORE: data operasional utama yang di-invalidasi otomatis oleh SSE (`useInventoryEvents`).
 * - ANALYTICS: ringkasan keuangan & AI Insights yang tidak perlu refetch tiap ganti tab.
 * - PARAMETERIZED: query dengan filter tanggal/halaman/mitra; gcTime lebih singkat agar hemat RAM.
 * - CHAT: sesi & pesan Chat AI yang dipertahankan lintas perpindahan tab.
 */
export const CACHE_POLICIES = {
  SSE_CORE: {
    staleTime: Infinity,
    gcTime: 30 * 60 * 1000,
  },
  ANALYTICS: {
    staleTime: 5 * 60 * 1000,
    gcTime: 20 * 60 * 1000,
  },
  PARAMETERIZED: {
    staleTime: 3 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
  },
  CHAT: {
    staleTime: Infinity,
    gcTime: 15 * 60 * 1000,
  },
} as const

export const chatQueryKeys = {
  sessions: (scope: ChatScope) => ['chat-sessions', scope] as const,
  sessionDetail: (scope: ChatScope, sessionId: string) =>
    ['chat-session-detail', scope, sessionId] as const,
  quota: (scope: ChatScope) => ['chat-quota', scope] as const,
  aiStatus: (scope: ChatScope) => ['chat-ai-status', scope] as const,
  aiModels: (scope: ChatScope) => ['chat-ai-models', scope] as const,
} as const

const PROTECTED_ROOT_KEYS = new Set([
  'admin-stocks',
  'admin-orders',
  'admin-metrics',
  'admin-notifications',
  'admin-partners',
  'admin-central-products',
  'mitra-stocks',
  'mitra-orders',
  'central-products',
  'mitra-stock-logs',
  'mitra-stock-recalls',
  'exchange-rate-usd-idr',
])

/**
 * Pemangkasan otomatis query inaktif tertua (terutama query berparameter tanggal/mitra
 * dan sesi chat lama) agar memori browser tidak membengkak selama sesi operasional panjang.
 */
export function pruneStaleInactiveCache(
  queryClient: QueryClient,
  maxEntries = 80,
): number {
  const allQueries = queryClient.getQueryCache().getAll()
  if (allQueries.length <= maxEntries) return 0

  const evictable = allQueries
    .filter((query) => {
      if (query.getObserversCount() > 0) return false
      const rootKey = Array.isArray(query.queryKey) ? String(query.queryKey[0] ?? '') : ''
      return !PROTECTED_ROOT_KEYS.has(rootKey)
    })
    .sort((a, b) => a.state.dataUpdatedAt - b.state.dataUpdatedAt)

  const excess = allQueries.length - maxEntries
  const targets = evictable.slice(0, Math.max(0, excess))
  for (const query of targets) {
    queryClient.getQueryCache().remove(query)
  }
  return targets.length
}
