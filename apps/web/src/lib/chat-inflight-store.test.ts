import { beforeEach, describe, expect, it } from 'bun:test'
import {
  getInflightChat,
  getInflightSessionIds,
  resetInflightChatStore,
  runInflightChat,
  subscribeInflightEvents,
  type InflightChatEvent,
} from './chat-inflight-store'

describe('chat-inflight-store', () => {
  beforeEach(() => {
    resetInflightChatStore()
  })

  it('keeps pending user message and status across component unmount/remount while request is running', async () => {
    let resolveRequest!: (value: { reply: string }) => void
    const pendingPromise = new Promise<{ reply: string }>((resolve) => {
      resolveRequest = resolve
    })

    const events: InflightChatEvent[] = []
    const unsubscribe = subscribeInflightEvents((event) => {
      events.push(event)
    })

    const runPromise = runInflightChat({
      scope: 'admin',
      sessionId: 'sess-123',
      userMessage: { id: 'msg-1', text: 'Berapa omset DKI Jakarta?', time: '01:47' },
      execute: async (onStatus) => {
        onStatus({ stage: 'planning', label: 'Merencanakan analisis...' })
        return pendingPromise
      },
    })

    // Simulasi user pindah tab lalu kembali ke tab chat saat request masih berjalan
    const restored = getInflightChat('admin', 'sess-123')
    expect(restored).not.toBeNull()
    expect(restored?.userMessage.text).toBe('Berapa omset DKI Jakarta?')
    expect(restored?.statusText).toBe('Merencanakan analisis...')
    expect(getInflightSessionIds('admin').has('sess-123')).toBe(true)

    resolveRequest({ reply: 'Total omset Rp 12.000.000' })
    const result = await runPromise
    unsubscribe()

    expect(result.reply).toBe('Total omset Rp 12.000.000')
    expect(getInflightChat('admin', 'sess-123')).toBeNull()
    expect(events).toHaveLength(1)
    expect(events[0]?.type).toBe('success')
  })

  it('clears inflight state and emits error event when request fails', async () => {
    const events: InflightChatEvent[] = []
    const unsubscribe = subscribeInflightEvents((event) => {
      events.push(event)
    })

    await expect(
      runInflightChat({
        scope: 'mitra',
        sessionId: 'sess-err',
        userMessage: { id: 'msg-err', text: 'Cek stok', time: '01:50' },
        execute: async () => {
          throw new Error('Timeout')
        },
      }),
    ).rejects.toThrow('Timeout')

    unsubscribe()
    expect(getInflightChat('mitra', 'sess-err')).toBeNull()
    expect(events).toHaveLength(1)
    expect(events[0]?.type).toBe('error')
  })
})
