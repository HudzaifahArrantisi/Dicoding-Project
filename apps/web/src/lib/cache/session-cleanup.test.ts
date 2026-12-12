import { describe, expect, it } from 'bun:test'
import { QueryClient } from '@tanstack/react-query'
import { pruneStaleInactiveCache } from './query-cache-policy'
import { LOCAL_STORAGE_ALLOWLIST, purgeClientMemoryOnLogout } from './session-cleanup'
import { getViewState, getViewStateSize, setViewState } from './view-state-cache'

function createMockStorage(initial: Record<string, string> = {}): Storage {
  const map = new Map<string, string>(Object.entries(initial))
  return {
    get length() {
      return map.size
    },
    clear() {
      map.clear()
    },
    getItem(key: string) {
      return map.get(key) ?? null
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null
    },
    removeItem(key: string) {
      map.delete(key)
    },
    setItem(key: string, value: string) {
      map.set(key, String(value))
    },
  }
}

describe('purgeClientMemoryOnLogout', () => {
  it('clears QueryClient, view-state cache, sessionStorage, and non-allowlist localStorage keys', () => {
    const localStorage = createMockStorage({
      daisuki_mitra_last_login: '{"email":"mitra1"}',
      daisuki_intro_seen: 'true',
      daisuki_exchange_rate_usd_idr: '{"rate":16500}',
      daisuki_seen_completed_recalls: '["recall-1"]',
      daisuki_ai_model_choice: 'openrouter:qwen',
      daisuki_temp_filter: 'pending',
    })
    const sessionStorage = createMockStorage({
      temp_scroll: '420',
      draft_order: '[1,2]',
    })

    const originalWindow = (globalThis as { window?: unknown }).window
    ;(globalThis as { window?: unknown }).window = {
      localStorage,
      sessionStorage,
    }

    try {
      const queryClient = new QueryClient()
      queryClient.setQueryData(['admin-stocks'], [{ id: '1' }])
      queryClient.setQueryData(['chat-sessions', 'admin'], [{ session_id: 's1' }])
      setViewState('admin-tab-scroll', 320)

      expect(queryClient.getQueryCache().getAll().length).toBe(2)
      expect(getViewStateSize()).toBe(1)

      const report = purgeClientMemoryOnLogout(queryClient, { broadcast: false })

      expect(queryClient.getQueryCache().getAll().length).toBe(0)
      expect(getViewStateSize()).toBe(0)
      expect(getViewState('admin-tab-scroll')).toBeUndefined()
      expect(sessionStorage.length).toBe(0)

      // Allowlisted device keys remain intact
      for (const allowed of LOCAL_STORAGE_ALLOWLIST) {
        expect(localStorage.getItem(allowed)).not.toBeNull()
      }
      // Non-allowlisted user/session keys are removed
      expect(localStorage.getItem('daisuki_ai_model_choice')).toBeNull()
      expect(localStorage.getItem('daisuki_temp_filter')).toBeNull()
      expect(report.clearedLocalKeys).toContain('daisuki_ai_model_choice')
      expect(report.clearedLocalKeys).toContain('daisuki_temp_filter')
    } finally {
      ;(globalThis as { window?: unknown }).window = originalWindow
    }
  })
})

describe('pruneStaleInactiveCache', () => {
  it('evicts oldest inactive parameterized queries beyond maxEntries while keeping protected core keys', () => {
    const queryClient = new QueryClient()
    queryClient.setQueryData(['admin-stocks'], [{ id: 'core-1' }])
    queryClient.setQueryData(['admin-orders'], [{ id: 'core-2' }])

    for (let i = 0; i < 10; i += 1) {
      queryClient.setQueryData(['admin-live-weekly-summary', `2026-11-0${i}`], { total: i })
    }

    const removed = pruneStaleInactiveCache(queryClient, 6)
    expect(removed).toBe(6)
    expect(queryClient.getQueryCache().getAll().length).toBe(6)
    expect(queryClient.getQueryData(['admin-stocks'])).toEqual([{ id: 'core-1' }])
    expect(queryClient.getQueryData(['admin-orders'])).toEqual([{ id: 'core-2' }])
  })
})
