import type { QueryClient } from '@tanstack/react-query'
import { resetInflightChatStore } from '../chat-inflight-store'
import { clearViewStateCache, revokeTrackedObjectUrls } from './view-state-cache'

/**
 * Explicit allowlist key localStorage non-sensitif milik perangkat yang tetap
 * dipertahankan saat logout. Seluruh key lain dibersihkan agar tidak ada
 * sisa sampah sesi maupun kebocoran data antar akun.
 */
export const LOCAL_STORAGE_ALLOWLIST = new Set<string>([
  'daisuki_mitra_last_login',
  'daisuki_intro_seen',
  'daisuki_exchange_rate_usd_idr',
])

const AUTH_SYNC_CHANNEL = 'daisuki_auth_sync'
const AUTH_SYNC_STORAGE_KEY = 'daisuki_auth_logout_ping'

export interface PurgeOptions {
  /** Broadcast event logout ke tab browser lain yang sedang terbuka. */
  broadcast?: boolean
}

export interface PurgeReport {
  clearedLocalKeys: string[]
  revokedObjectUrls: number
  clearedCaches: string[]
}

/**
 * Membersihkan seluruh cache memori & storage sesi pengguna saat logout,
 * sesi kedaluwarsa (401), atau pergantian akun.
 */
export function purgeClientMemoryOnLogout(
  queryClient: QueryClient,
  options: PurgeOptions = {},
): PurgeReport {
  const { broadcast = false } = options

  // 1. Batalkan seluruh request in-flight agar respons terlambat tidak menulis ulang cache.
  void queryClient.cancelQueries()

  // 2. Kosongkan seluruh QueryCache & MutationCache.
  queryClient.removeQueries()
  queryClient.clear()
  queryClient.getMutationCache().clear()

  // 3. Reset in-memory stores & lepaskan blob: object URLs.
  resetInflightChatStore()
  clearViewStateCache()
  const revokedObjectUrls = revokeTrackedObjectUrls()

  // 4. Bersihkan sessionStorage 100%.
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.clear()
    }
  } catch {
    // Abaikan jika storage diblokir oleh mode privasi browser.
  }

  // 5. Sapu localStorage di luar explicit allowlist.
  const clearedLocalKeys: string[] = []
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const keysToDelete: string[] = []
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const key = window.localStorage.key(i)
        if (key && !LOCAL_STORAGE_ALLOWLIST.has(key)) {
          keysToDelete.push(key)
        }
      }
      for (const key of keysToDelete) {
        window.localStorage.removeItem(key)
        clearedLocalKeys.push(key)
      }
    }
  } catch {
    // Abaikan jika localStorage tidak tersedia.
  }

  // 6. Bersihkan Browser Cache Storage API (non-static runtime caches) secara async.
  const clearedCaches: string[] = []
  try {
    if (typeof window !== 'undefined' && 'caches' in window && window.caches) {
      void window.caches
        .keys()
        .then((names) =>
          Promise.all(
            names
              .filter((name) => !name.startsWith('workbox-precache'))
              .map(async (name) => {
                const deleted = await window.caches.delete(name)
                if (deleted) clearedCaches.push(name)
              }),
          ),
        )
        .catch(() => {})
    }
  } catch {
    // Abaikan jika Cache Storage API tidak tersedia.
  }

  // 7. Sinkronisasi logout lintas tab browser.
  if (broadcast) {
    broadcastLogoutSync()
  }

  return {
    clearedLocalKeys,
    revokedObjectUrls,
    clearedCaches,
  }
}

export function broadcastLogoutSync(): void {
  if (typeof window === 'undefined') return
  try {
    if ('BroadcastChannel' in window) {
      const channel = new BroadcastChannel(AUTH_SYNC_CHANNEL)
      channel.postMessage({ type: 'LOGOUT', at: Date.now() })
      channel.close()
    }
  } catch {
    // Fallback ke storage event di bawah.
  }
  try {
    window.localStorage.setItem(AUTH_SYNC_STORAGE_KEY, String(Date.now()))
    window.localStorage.removeItem(AUTH_SYNC_STORAGE_KEY)
  } catch {
    // Abaikan jika storage diblokir.
  }
}

export function subscribeLogoutSync(onLogout: () => void): () => void {
  if (typeof window === 'undefined') return () => {}

  let channel: BroadcastChannel | null = null
  try {
    if ('BroadcastChannel' in window) {
      channel = new BroadcastChannel(AUTH_SYNC_CHANNEL)
      channel.onmessage = (event: MessageEvent<{ type?: string }>) => {
        if (event.data?.type === 'LOGOUT') {
          onLogout()
        }
      }
    }
  } catch {
    channel = null
  }

  const handleStorage = (event: StorageEvent) => {
    if (event.key === AUTH_SYNC_STORAGE_KEY && event.newValue) {
      onLogout()
    }
  }
  window.addEventListener('storage', handleStorage)

  return () => {
    window.removeEventListener('storage', handleStorage)
    if (channel) {
      channel.close()
      channel = null
    }
  }
}
