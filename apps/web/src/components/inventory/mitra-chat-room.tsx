import { useEffect, useMemo, useRef, useState } from 'react'
import { Dialog } from 'radix-ui'
import {
  ArrowUp,
  CheckCircle2,
  Inbox,
  Loader2,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  PlayCircle,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import {
  askMitraAssistant,
  AssistantQuotaError,
  deleteMitraChatSession,
  endMitraAssistantSession,
  getMitraAiModels,
  getMitraAiStatus,
  getMitraChatQuota,
  getMitraChatSession,
  getMitraChatSessions,
  reopenMitraChatSession,
  type AssistantAiStatus,
  type AssistantQuotaStatus,
  type LlmModelCatalog,
  type MitraAssistantReply,
  type MitraChatHistoryItem,
  type MitraChatSession,
  type MitraStockVisualization,
  type MitraTour,
} from '@/lib/api/assistant'
import {
  getInflightChat,
  getInflightSessionIds,
  runInflightChat,
  subscribeInflightChat,
  subscribeInflightEvents,
  type InflightChatEntry,
} from '@/lib/chat-inflight-store'
import { AiStatusBadge } from '@/components/inventory/ai-status-badge'
import { ChatModelSelector, formatModelChoiceBadge } from '@/components/inventory/chat-model-selector'
import { ChatQuotaBar } from '@/components/inventory/chat-quota-bar'
import { AssistantMessageText } from '@/components/inventory/mitra-ai-assistant'
import { ChatToolChart, type QuickNavAction, type RestockDraftData } from '@/components/inventory/chat-tools'

type Message = { id: string; author: 'mitra' | 'assistant'; text: string; time?: string; tour?: MitraTour; tourLabel?: string; visualization?: MitraStockVisualization | null }

function getTimeGreeting(): string {
  const hour = new Date().getHours()
  if (hour >= 4 && hour < 11) return 'Selamat pagi'
  if (hour >= 11 && hour < 15) return 'Selamat siang'
  if (hour >= 15 && hour < 18) return 'Selamat sore'
  return 'Selamat malam'
}

const TOUR_OPTIONS: { id: MitraTour; label: string }[] = [
  { id: 'stock_report', label: 'Laporan stok' },
  { id: 'restock', label: 'Ajukan restock' },
  { id: 'delivery', label: 'Terima barang' },
  { id: 'logs', label: 'Riwayat dan log' },
  { id: 'profile', label: 'Profil toko' },
]

const MITRA_SUGGESTIONS = [
  {
    title: 'Cek stok toko saya',
    desc: 'Lihat sisa stok 4 produk dan buffer pengaman cabang',
    prompt: 'Berapa sisa stok fisik 4 produk di toko saya saat ini?',
  },
  {
    title: 'Rekap penjualan dan PDF',
    desc: 'Hitung omzet 7 hari terakhir dan unduh laporan',
    prompt: 'Tolong buatkan rangkuman penjualan dan omset toko saya 7 hari terakhir, dan jadikan file PDF siap unduh.',
  },
  {
    title: 'Grafik komposisi stok',
    desc: 'Tampilkan perbandingan sisa stok produk toko',
    prompt: 'Tampilkan grafik visual perbandingan sisa stok produk di toko saya saat ini.',
  },
  {
    title: 'Status pesanan dan kiriman',
    desc: 'Lacak pesanan restock yang sedang diproses atau dikirim',
    prompt: 'Bagaimana status pesanan restock dan pengiriman barang untuk toko saya?',
  },
]

export function MitraChatRoom({
  sessionId,
  partnerName,
  suggestedDraft,
  onDraftConsumed,
  onSelectSession,
  onSessionStarted,
  onNewSession,
  onStartTour,
  onQuickNav,
  onApplyRestockDraft,
}: {
  sessionId: string | null
  partnerName?: string | null
  suggestedDraft?: string
  onDraftConsumed?: () => void
  onSelectSession: (id: string) => void
  onSessionStarted?: (id: string) => void
  onNewSession: () => void
  onStartTour: (tour: MitraTour) => void
  onQuickNav?: (action: QuickNavAction) => void
  onApplyRestockDraft?: (draft: RestockDraftData) => void
}) {
  const displayPartnerName = partnerName?.trim() || 'Mitra'
  const partnerInitial = displayPartnerName.charAt(0).toUpperCase() || 'M'
  const [sessions, setSessions] = useState<MitraChatSession[]>([])
  const [messages, setMessages] = useState<Message[]>([])
  const [summary, setSummary] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  useEffect(() => {
    if (!suggestedDraft) return
    setDraft(suggestedDraft)
    onDraftConsumed?.()
  }, [suggestedDraft, onDraftConsumed])
  const [pendingSessionIds, setPendingSessionIds] = useState<Set<string>>(() =>
    getInflightSessionIds('mitra'),
  )
  const [inflight, setInflight] = useState<InflightChatEntry | null>(() =>
    getInflightChat('mitra', sessionId),
  )
  const [ending, setEnding] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState(true)
  const [sessionSearch, setSessionSearch] = useState('')
  const [tourMenuOpen, setTourMenuOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<MitraChatSession | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const [togglingSessionId, setTogglingSessionId] = useState<string | null>(null)
  const [sessionActionError, setSessionActionError] = useState('')
  const [quota, setQuota] = useState<AssistantQuotaStatus | null>(null)
  const [aiStatus, setAiStatus] = useState<AssistantAiStatus | null>(null)
  const [checkingAi, setCheckingAi] = useState(true)
  const [modelCatalog, setModelCatalog] = useState<LlmModelCatalog | null>(null)
  const [loadingCatalog, setLoadingCatalog] = useState(false)
  const [modelChoice, setModelChoice] = useState<string>(() => {
    try {
      return window.localStorage.getItem('daisuki_ai_model_choice') || 'auto:default'
    } catch {
      return 'auto:default'
    }
  })

  async function refreshModelCatalog(force = false) {
    setLoadingCatalog(true)
    try {
      const latest = await getMitraAiModels(force)
      setModelCatalog(latest)
    } catch {
      // Gunakan fallback catalog bawaan komponen
    } finally {
      setLoadingCatalog(false)
    }
  }

  function handleModelChoiceChange(nextId: string) {
    setModelChoice(nextId)
    try {
      window.localStorage.setItem('daisuki_ai_model_choice', nextId)
    } catch {
      // Abaikan jika storage diblokir browser
    }
    void refreshAiStatus(false, nextId)
  }

  const selectedModelBadgeLabel = formatModelChoiceBadge(modelChoice)
  const feedRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const activeSessionIdRef = useRef<string | null>(sessionId)
  activeSessionIdRef.current = sessionId
  const sessionCacheRef = useRef(new Map<string, { messages: Message[]; summary: string | null }>())
  const sessionsLoadedRef = useRef(false)
  const justCreatedSessionIdRef = useRef<string | null>(null)

  const active = sessionId ? sessions.find((item) => item.session_id === sessionId) : undefined
  const closed = active?.is_closed ?? false
  const busy =
    Boolean(inflight) ||
    (sessionId
      ? pendingSessionIds.has(sessionId)
      : pendingSessionIds.size > 0 && justCreatedSessionIdRef.current !== null)
  const quotaExhausted = Boolean(
    quota &&
      quota.remaining <= 0 &&
      quota.reset_at &&
      new Date(quota.reset_at).getTime() > Date.now(),
  )

  async function refreshAiStatus(force = false, choiceOverride?: string) {
    const activeChoice = choiceOverride ?? modelChoice
    setCheckingAi(true)
    try {
      const latest = await getMitraAiStatus(force, activeChoice)
      setAiStatus(latest)
    } catch {
      setAiStatus((prev) => ({
        active: false,
        llm_status: 'error',
        model_name: prev?.model_name ?? 'AI',
        checked_at: new Date().toISOString(),
        message: 'Gagal memeriksa koneksi ke server AI.',
      }))
    } finally {
      setCheckingAi(false)
    }
  }

  useEffect(() => {
    void refreshAiStatus(false)
    void refreshModelCatalog(false)
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshAiStatus(false)
      }
    }, 60_000)
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void refreshAiStatus(false)
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  async function refreshQuota() {
    try {
      const latest = await getMitraChatQuota()
      setQuota(latest)
    } catch {
      // Abaikan jika gagal memuat ulang kuota sementara.
    }
  }

  useEffect(() => {
    if (!sidebarOpen) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSidebarOpen(false)
    }
    document.addEventListener('keydown', closeOnEscape)
    return () => document.removeEventListener('keydown', closeOnEscape)
  }, [sidebarOpen])

  useEffect(() => {
    if (!textareaRef.current) return
    textareaRef.current.style.height = 'auto'
    textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 144)}px`
  }, [draft])

  async function refreshSessions() {
    try {
      const list = await getMitraChatSessions()
      setSessions(list)
    } catch {
      // Ignored silently for background refreshes
    }
  }

  useEffect(() => {
    let cancelled = false
    if (sessionId && sessionId === justCreatedSessionIdRef.current) {
      justCreatedSessionIdRef.current = null
      return
    }
    if (!sessionId) {
      setMessages([])
      setSummary(null)
      setLoading(false)
      setError('')
      setTourMenuOpen(false)
      feedRef.current?.scrollTo({ top: 0 })
      if (!sessionsLoadedRef.current) {
        void Promise.all([getMitraChatSessions(), getMitraChatQuota()])
          .then(([list, latestQuota]) => {
            if (cancelled) return
            sessionsLoadedRef.current = true
            setSessions(list)
            setQuota(latestQuota)
          })
          .catch(() => {})
      } else {
        void refreshQuota()
      }
      return () => {
        cancelled = true
      }
    }

    const cached = sessionCacheRef.current.get(sessionId)
    if (cached) {
      setMessages(cached.messages)
      setSummary(cached.summary)
      setLoading(false)
    } else {
      setLoading(true)
      setMessages([])
      setSummary(null)
    }
    setError('')
    setTourMenuOpen(false)
    feedRef.current?.scrollTo({ top: 0 })

    const sessionsPromise = sessionsLoadedRef.current
      ? Promise.resolve<MitraChatSession[] | null>(null)
      : getMitraChatSessions().then((list) => {
          sessionsLoadedRef.current = true
          return list
        })

    void Promise.all([sessionsPromise, getMitraChatSession(sessionId)])
      .then(([list, history]) => {
        if (cancelled) return
        if (list) setSessions(list)
        const nextMessages: Message[] = history.data.flatMap((item: MitraChatHistoryItem) => [
          {
            id: `${item.id}-user`,
            author: 'mitra' as const,
            text: item.message,
            time: new Date(item.created_at).toLocaleTimeString('id-ID', {
              hour: '2-digit',
              minute: '2-digit',
            }),
          },
          {
            id: item.id,
            author: 'assistant' as const,
            text: item.reply,
            tour: item.intent ?? undefined,
            visualization: item.visualization,
            time: new Date(item.created_at).toLocaleTimeString('id-ID', {
              hour: '2-digit',
              minute: '2-digit',
            }),
          },
        ])
        sessionCacheRef.current.set(sessionId, { messages: nextMessages, summary: history.summary })
        setMessages(nextMessages)
        setSummary(history.summary)
        if (history.quota) {
          setQuota(history.quota)
        } else {
          void refreshQuota()
        }
      })
      .catch((reason) => {
        if (!cancelled && !cached) {
          setError(reason instanceof Error ? reason.message : 'Riwayat chat belum dapat dimuat.')
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [sessionId])

  useEffect(() => {
    const sync = () => {
      setInflight(getInflightChat('mitra', sessionId))
      setPendingSessionIds(getInflightSessionIds('mitra'))
    }
    sync()
    return subscribeInflightChat(sync)
  }, [sessionId])

  useEffect(() => {
    return subscribeInflightEvents((event) => {
      if (event.scope !== 'mitra') return
      if (event.type === 'success') {
        const result = event.result as MitraAssistantReply
        if (result.quota) {
          setQuota(result.quota)
        }
        if (result.aiStatus) {
          setAiStatus(result.aiStatus)
        }
        const hasSessionInList = sessions.some((item) => item.session_id === event.sessionId)
        if (hasSessionInList) {
          const nowIso = new Date().toISOString()
          setSessions((current) => {
            const updated = current.map((item) =>
              item.session_id === event.sessionId
                ? {
                    ...item,
                    last_at: nowIso,
                    message_count: item.message_count + 1,
                    title: item.title ?? event.userMessage.text,
                  }
                : item,
            )
            return updated.sort((a, b) => b.last_at.localeCompare(a.last_at))
          })
        } else {
          void refreshSessions()
        }

        if (activeSessionIdRef.current === event.sessionId) {
          setMessages((current) => {
            if (current.some((item) => item.id === result.interactionId)) return current
            const hasUserMessage = current.some(
              (item) =>
                item.id === event.userMessage.id ||
                (item.author === 'mitra' && item.text === event.userMessage.text),
            )
            const base = hasUserMessage
              ? current
              : [
                  ...current,
                  {
                    id: event.userMessage.id,
                    author: 'mitra' as const,
                    text: event.userMessage.text,
                    time: event.userMessage.time,
                  },
                ]
            const next: Message[] = [
              ...base,
              {
                id: result.interactionId,
                author: 'assistant',
                text: result.reply,
                tour: result.suggestedTour,
                tourLabel: result.tourLabel,
                visualization: result.visualization,
                time: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }),
              },
            ]
            sessionCacheRef.current.set(event.sessionId, { messages: next, summary })
            return next
          })
          textareaRef.current?.focus()
        }
        return
      }

      if (event.error instanceof AssistantQuotaError && event.error.quota) {
        setQuota(event.error.quota)
      }
      if (activeSessionIdRef.current === event.sessionId) {
        setMessages((current) => current.filter((item) => item.id !== event.userMessage.id))
        setError(
          event.error instanceof Error ? event.error.message : 'Pesan belum terkirim. Coba lagi.',
        )
        textareaRef.current?.focus()
      }
    })
  }, [sessions, summary])

  const displayMessages = useMemo(() => {
    if (!inflight) return messages
    const alreadyPresent = messages.some(
      (item) =>
        item.id === inflight.userMessage.id ||
        (item.author === 'mitra' &&
          item.text === inflight.userMessage.text &&
          messages[messages.length - 1]?.id === item.id),
    )
    if (alreadyPresent) return messages
    return [
      ...messages,
      {
        id: inflight.userMessage.id,
        author: 'mitra' as const,
        text: inflight.userMessage.text,
        time: inflight.userMessage.time,
      },
    ]
  }, [messages, inflight])

  useEffect(() => {
    feedRef.current?.scrollTo({ top: feedRef.current.scrollHeight, behavior: 'smooth' })
  }, [busy, ending, displayMessages.length])

  async function send(textToSend?: string) {
    const message = (textToSend ?? draft).trim()
    if (!message || busy || closed || togglingSessionId || quotaExhausted) return
    const requestSessionId = sessionId ?? crypto.randomUUID()
    if (!sessionId) {
      justCreatedSessionIdRef.current = requestSessionId
      activeSessionIdRef.current = requestSessionId
      onSessionStarted?.(requestSessionId)
    }
    setDraft('')
    setError('')

    const optimisticId = crypto.randomUUID()
    const nowTime = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })

    setMessages((current) => [
      ...current,
      { id: optimisticId, author: 'mitra', text: message, time: nowTime },
    ])

    void runInflightChat({
      scope: 'mitra',
      sessionId: requestSessionId,
      userMessage: { id: optimisticId, text: message, time: nowTime },
      execute: (onStatus) => askMitraAssistant(message, requestSessionId, modelChoice, onStatus),
    }).catch(() => {
      // Error ditangani terpusat di subscribeInflightEvents agar tetap aman saat komponen unmount
    })
  }

  async function closeSession() {
    if (!sessionId || busy || ending || closed || togglingSessionId) return
    setEnding(true)
    setError('')
    try {
      await endMitraAssistantSession(sessionId)
      const [list, history] = await Promise.all([
        getMitraChatSessions(),
        getMitraChatSession(sessionId),
      ])
      setSessions(list)
      setSummary(history.summary)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Sesi belum dapat diakhiri.')
    } finally {
      setEnding(false)
    }
  }

  async function toggleSession(item: MitraChatSession) {
    if (
      ending ||
      deleting ||
      togglingSessionId ||
      pendingSessionIds.has(item.session_id) ||
      (item.is_closed && item.message_count === 0)
    )
      return
    setTogglingSessionId(item.session_id)
    setSessionActionError('')
    try {
      if (item.is_closed) {
        await reopenMitraChatSession(item.session_id)
      } else {
        await endMitraAssistantSession(item.session_id)
      }
      const list = await getMitraChatSessions()
      setSessions(list)
      if (item.session_id === sessionId) {
        const history = await getMitraChatSession(sessionId)
        setSummary(history.summary)
      }
    } catch (reason) {
      setSessionActionError(
        reason instanceof Error ? reason.message : 'Status sesi belum dapat diubah.',
      )
    } finally {
      setTogglingSessionId(null)
    }
  }

  async function confirmDelete() {
    if (!deleteTarget || deleting || ending || togglingSessionId || pendingSessionIds.has(deleteTarget.session_id)) return
    const deletedId = deleteTarget.session_id
    setDeleting(true)
    setDeleteError('')
    try {
      await deleteMitraChatSession(deletedId)
      setSessions((current) => current.filter((item) => item.session_id !== deletedId))
      setDeleteTarget(null)
      if (deletedId === sessionId) {
        setSidebarOpen(false)
        onNewSession()
      }
    } catch (reason) {
      setDeleteError(reason instanceof Error ? reason.message : 'Sesi belum dapat dihapus.')
    } finally {
      setDeleting(false)
    }
  }

  function renderSessionList(isMobile = false) {
    const q = sessionSearch.trim().toLowerCase()
    const visibleSessions = q
      ? sessions.filter((item) => (item.title || 'Percakapan').toLowerCase().includes(q))
      : sessions
    const remainingPct = quota
      ? typeof quota.remaining_percent === 'number'
        ? Math.max(0, Math.min(100, Math.round(quota.remaining_percent)))
        : Math.max(0, Math.round((quota.remaining / Math.max(1, quota.limit)) * 100))
      : null

    return (
      <div className="flex h-full flex-col bg-surface lg:bg-paper">
        {/* Header Drawer ala Gambar 2: [X] Daisuki AI */}
        <div className="flex items-center justify-between gap-2 px-3 py-3">
          <div className="flex min-w-0 items-center gap-1.5">
            {isMobile ? (
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                aria-label="Tutup sidebar"
                className="grid size-11 shrink-0 place-items-center rounded-lg text-ink-700 hover:bg-paper focus-visible:outline-2 focus-visible:outline-ink-900"
              >
                <X className="size-5" />
              </button>
            ) : null}
            <h2 className="truncate font-display text-base font-bold tracking-tight text-ink-950 lg:px-1 lg:text-sm">
              Daisuki AI
            </h2>
          </div>
          {!isMobile ? (
            <button
              type="button"
              onClick={() => setDesktopSidebarOpen(false)}
              aria-label="Sembunyikan sidebar riwayat chat"
              className="grid size-9 place-items-center rounded-lg text-ink-500 hover:bg-ink-100 hover:text-ink-900"
            >
              <PanelLeftClose className="size-4" />
            </button>
          ) : null}
        </div>

        {/* Input Cari Riwayat + Tombol Buat Baru */}
        <div className="space-y-2 px-3 pb-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-400" aria-hidden="true" />
            <input
              type="text"
              value={sessionSearch}
              onChange={(e) => setSessionSearch(e.target.value)}
              placeholder="Cari percakapan..."
              aria-label="Cari riwayat percakapan"
              className="min-h-11 w-full rounded-xl border border-line bg-paper pl-9 pr-3 text-base text-ink-900 placeholder:text-ink-400 focus:border-ink-700 focus:bg-surface focus:outline-hidden sm:min-h-9 sm:text-xs"
            />
          </div>

          <button
            type="button"
            onClick={() => {
              if (isMobile) setSidebarOpen(false)
              onNewSession()
            }}
            className="flex min-h-11 w-full items-center gap-2.5 rounded-xl bg-paper px-3 py-2 text-sm font-semibold text-ink-950 transition-colors hover:bg-ink-100 active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900 lg:min-h-10 lg:bg-ink-900 lg:justify-center lg:text-xs lg:text-white lg:hover:bg-ink-800"
          >
            <Plus className="size-4 shrink-0" />
            <span>Buat chat baru</span>
          </button>
        </div>

        {/* Label Seksi */}
        <div className="px-4 pt-1 pb-1.5 text-[11px] font-semibold text-muted">
          Percakapan ({visibleSessions.length})
        </div>

        {/* Daftar Sesi (1 Baris Bersih Tanpa Kartu Bertumpuk) */}
        <nav
          aria-label="Daftar sesi chat"
          className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2 pb-4"
        >
          {sessionActionError ? (
            <div className="mx-2 mb-2 rounded-lg bg-red-50 p-2 text-xs font-medium text-crit-fg">
              {sessionActionError}
            </div>
          ) : null}

          {visibleSessions.length === 0 ? (
            <div className="px-3 py-8 text-center text-xs text-muted">
              <Inbox className="mx-auto mb-2 size-7 text-ink-300" />
              <p>{q ? 'Tidak ada percakapan cocok.' : 'Belum ada sesi percakapan.'}</p>
            </div>
          ) : null}

          {visibleSessions.map((item) => {
            const isCurrent = item.session_id === sessionId
            return (
              <div
                key={item.session_id}
                className={`group relative flex items-center gap-1 rounded-xl px-1 transition-colors ${
                  isCurrent ? 'bg-ink-900/6' : 'hover:bg-paper lg:hover:bg-ink-100/60'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    if (isMobile) setSidebarOpen(false)
                    onSelectSession(item.session_id)
                  }}
                  aria-current={isCurrent ? 'page' : undefined}
                  className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2 py-2 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900"
                >
                  <span
                    className={`size-1.5 shrink-0 rounded-full ${
                      item.is_closed ? 'bg-zinc-400' : 'bg-emerald-500'
                    }`}
                    aria-hidden="true"
                  />
                  <span
                    className={`block min-w-0 flex-1 truncate text-sm lg:text-xs ${
                      isCurrent ? 'font-semibold text-ink-950' : 'font-normal text-ink-800'
                    }`}
                  >
                    {item.title || 'Percakapan'}
                  </span>
                </button>

                {/* Sesi Toggle & Hapus Actions */}
                <div className="flex shrink-0 items-center opacity-70 group-hover:opacity-100 transition-opacity">
                  <button
                    type="button"
                    onClick={() => void toggleSession(item)}
                    disabled={
                      deleting ||
                      ending ||
                      Boolean(togglingSessionId) ||
                      pendingSessionIds.has(item.session_id) ||
                      (item.is_closed && item.message_count === 0)
                    }
                    title={
                      item.is_closed && item.message_count === 0
                        ? 'Sesi lama tanpa riwayat'
                        : item.is_closed
                          ? 'Buka kembali sesi'
                          : 'Tutup sesi'
                    }
                    className="grid min-h-11 min-w-11 place-items-center rounded-lg text-[11px] font-semibold text-ink-600 hover:bg-ink-200/70 hover:text-ink-950 disabled:opacity-30 focus-visible:outline-2 focus-visible:outline-ink-900"
                  >
                    {togglingSessionId === item.session_id ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : item.is_closed ? (
                      'Buka'
                    ) : (
                      'Tutup'
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDeleteError('')
                      setDeleteTarget(item)
                    }}
                    disabled={deleting || ending || Boolean(togglingSessionId) || pendingSessionIds.has(item.session_id)}
                    title="Hapus sesi ini"
                    className="grid min-h-11 min-w-11 place-items-center rounded-lg text-ink-400 hover:bg-red-50 hover:text-crit-fg disabled:opacity-30 focus-visible:outline-2 focus-visible:outline-ink-900"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              </div>
            )
          })}
        </nav>

        {/* Footer Akun Drawer ala Gambar 2 */}
        <div className="flex items-center justify-between gap-2 border-t border-line px-3.5 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-ink-900 text-xs font-bold text-white">
              {partnerInitial}
            </span>
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-ink-950">{displayPartnerName}</p>
              {remainingPct !== null ? (
                <p className="text-[11px] tabular-nums text-muted">Sisa kuota {remainingPct}%</p>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    )
  }

  return (
    <section
      aria-label="Ruang Chat AI Mitra Daisuki"
      className="flex min-h-0 w-full flex-1 overflow-hidden rounded-lg border border-line bg-surface shadow-xs"
    >
      {/* Mobile Backdrop with Smooth Fade */}
      <div
        aria-hidden="true"
        onClick={() => setSidebarOpen(false)}
        className={`fixed inset-0 z-40 bg-ink-950/40 backdrop-blur-xs transition-opacity duration-300 lg:hidden ${
          sidebarOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
      />

      {/* Mobile Drawer with Smooth Slide */}
      <aside
        id="mitra-chat-history-drawer-mobile"
        aria-label="Riwayat Percakapan Mobile"
        aria-hidden={!sidebarOpen}
        inert={!sidebarOpen}
        className={`fixed inset-y-0 left-0 z-50 flex w-[min(86vw,320px)] flex-col border-r border-line bg-surface pb-[env(safe-area-inset-bottom)] shadow-2xl transition-transform duration-300 ease-out lg:hidden ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {renderSessionList(true)}
      </aside>

      {/* Desktop Sidebar with Smooth Width/Opacity Transition */}
      <aside
        id="mitra-chat-history-sidebar-desktop"
        aria-label="Riwayat Percakapan Desktop"
        aria-hidden={!desktopSidebarOpen}
        inert={!desktopSidebarOpen}
        className={`hidden lg:flex flex-col shrink-0 border-r border-line bg-paper transition-[width,opacity] duration-300 ease-in-out overflow-hidden ${
          desktopSidebarOpen ? 'w-72 opacity-100' : 'w-0 opacity-0 border-r-0 pointer-events-none'
        }`}
      >
        <div className="w-72 flex flex-col h-full shrink-0">
          {renderSessionList(false)}
        </div>
      </aside>

      {/* Main Chat Conversation Space */}
      <div className="flex min-w-0 flex-1 flex-col bg-surface">
        {/* Header Ruang Chat (1 Baris Ringkas Tanpa Tumpukan Kotak) */}
        <header className="flex min-h-14 items-center justify-between gap-2 border-b border-line px-3 py-2 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Buka riwayat chat"
              className="grid size-11 shrink-0 place-items-center rounded-lg text-ink-700 hover:bg-paper focus-visible:outline-2 focus-visible:outline-ink-900 lg:hidden"
            >
              <Menu className="size-5" />
            </button>
            {!desktopSidebarOpen ? (
              <button
                type="button"
                onClick={() => setDesktopSidebarOpen(true)}
                aria-label="Buka riwayat chat"
                className="hidden size-10 shrink-0 place-items-center rounded-lg text-ink-700 hover:bg-paper lg:grid"
              >
                <PanelLeftOpen className="size-4" />
              </button>
            ) : null}

            <div className="hidden min-w-0 sm:block">
              <h1 className="truncate font-display text-sm font-bold text-ink-950 sm:text-base">
                Asisten Inventaris Toko
              </h1>
              <p className="truncate text-[11px] text-muted">
                {closed ? 'Sesi diarsipkan' : 'Data stok dan pesanan cabang Anda'}
              </p>
            </div>
          </div>

          {/* Action Header */}
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => setTourMenuOpen((open) => !open)}
              aria-expanded={tourMenuOpen}
              aria-controls="mitra-chat-tour-menu"
              className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-ink-700 hover:bg-paper hover:text-ink-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900"
            >
              <PlayCircle className="size-4 shrink-0" aria-hidden="true" />
              <span className="hidden whitespace-nowrap md:inline">Panduan</span>
            </button>
            <span className="h-4 w-px bg-line" aria-hidden="true" />
            <AiStatusBadge
              status={aiStatus}
              checking={checkingAi}
              selectedLabel={selectedModelBadgeLabel}
              onTestConnection={() => void refreshAiStatus(true)}
            />
            <span className="h-4 w-px bg-line" aria-hidden="true" />
            {closed ? (
              <button
                type="button"
                onClick={() => active && void toggleSession(active)}
                disabled={busy || Boolean(togglingSessionId)}
                className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-ink-800 hover:bg-paper transition-colors focus-visible:outline-2 focus-visible:outline-ink-900"
              >
                <RefreshCw className="size-3.5" />
                <span className="whitespace-nowrap">Buka</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void closeSession()}
                disabled={busy || ending || closed || messages.length === 0}
                className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-ink-700 hover:bg-paper hover:text-ink-950 disabled:opacity-40 transition-colors focus-visible:outline-2 focus-visible:outline-ink-900"
              >
                {ending ? (
                  <>
                    <Loader2 className="size-3.5 animate-spin" />
                    <span className="whitespace-nowrap">Meringkas...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="size-3.5 text-ink-500" />
                    <span className="hidden whitespace-nowrap sm:inline">Selesaikan Sesi</span>
                    <span className="whitespace-nowrap sm:hidden">Selesai</span>
                  </>
                )}
              </button>
            )}
          </div>
        </header>

        {/* Status Kuota Chat Akun & Cooldown 5 Jam (Di Bawah Tombol Selesaikan Sesi) */}
        <ChatQuotaBar
          quota={quota}
          accountLabel="Akun Mitra"
          onCooldownExpired={() => void refreshQuota()}
        />

        {tourMenuOpen ? (
          <div id="mitra-chat-tour-menu" className="border-b border-line bg-paper px-4 py-3 sm:px-6">
            <p className="mb-2 text-xs font-semibold text-ink-800">Pilih fitur yang ingin dipelajari</p>
            <div className="flex flex-wrap gap-2">
              {TOUR_OPTIONS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => { setTourMenuOpen(false); onStartTour(option.id) }}
                  className="min-h-11 rounded-lg border border-line bg-surface shadow-xs px-3 text-xs font-semibold text-ink-800 hover:border-ink-400 hover:text-ink-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900"
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {/* Feed Percakapan */}
        <div
          ref={feedRef}
          className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto"
          aria-live="polite"
        >
          <div className="mx-auto min-h-full w-full max-w-4xl space-y-5 px-3 py-5 sm:px-6 sm:py-7">
          {loading ? (
            <div className="flex h-full items-center justify-center py-16 text-center text-xs text-muted">
              <Loader2 className="mr-2 size-4 animate-spin text-ink-700" />
              <span>Memuat percakapan...</span>
            </div>
          ) : null}

          {/* State Sesi Kosong Mitra: Terpusat & Lega di Mobile maupun Desktop */}
          {!loading && displayMessages.length === 0 && !closed ? (
            <div className="mx-auto flex min-h-[46dvh] max-w-2xl flex-col items-center justify-center py-6 text-center sm:min-h-[52vh] sm:py-12">
              <div className="mb-6">
                <h2 className="font-display text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
                  {getTimeGreeting()}, {displayPartnerName}
                </h2>
              </div>

              <div className="flex flex-wrap justify-center gap-2">
                {MITRA_SUGGESTIONS.map((item) => (
                  <button
                    key={item.title}
                    type="button"
                    title={item.desc}
                    onClick={() => void send(item.prompt)}
                    className="min-h-11 rounded-full border border-line bg-paper px-4 py-2 text-xs font-medium text-ink-800 transition-colors hover:border-ink-300 hover:bg-ink-100 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900 sm:text-sm"
                  >
                    {item.title}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {/* Bubble Percakapan */}
          {displayMessages.map((item) => {
            const isUser = item.author === 'mitra'
            return (
              <div
                key={item.id}
                className={`flex w-full min-w-0 max-w-3xl gap-2 ${
                  isUser ? 'ml-auto justify-end' : 'mr-auto justify-start'
                }`}
              >
                {!isUser ? (
                  <div className="mt-0.5 size-7 shrink-0 overflow-hidden rounded-full border border-line">
                    <img src="/icons/logo.jpg" alt="" className="size-full object-cover" />
                  </div>
                ) : null}

                <div
                  className={`relative min-w-0 max-w-[calc(100%-2.5rem)] break-words rounded-2xl px-3 py-2.5 text-sm leading-relaxed transition-all sm:max-w-[88%] sm:px-4 sm:py-3 ${!isUser && item.visualization ? 'w-full' : ''} ${
                    isUser
                      ? 'rounded-tr-xs bg-ink-900 text-white shadow-xs'
                      : 'rounded-tl-xs border border-line bg-surface text-ink-900'
                  }`}
                >
                  {isUser ? (
                    <p className="whitespace-pre-wrap break-words">{item.text}</p>
                  ) : (
                    <>
                      <AssistantMessageText
                        text={item.text}
                        onQuickNav={onQuickNav}
                        onApplyRestockDraft={onApplyRestockDraft}
                      />
                      {item.visualization ? (
                        <ChatToolChart
                          data={{
                            type: 'bar',
                            title: item.visualization.title,
                            unit_label: item.visualization.unit,
                            data: item.visualization.items.map((entry) => ({
                              label: entry.label,
                              value: entry.value,
                            })),
                          }}
                        />
                      ) : null}
                      {item.tour ? (
                        <button
                          type="button"
                          onClick={() => onStartTour(item.tour!)}
                          className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-lg bg-ink-900 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-ink-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900"
                        >
                          <PlayCircle className="size-4" aria-hidden="true" />
                          {item.tourLabel ?? `Mulai panduan ${TOUR_OPTIONS.find((option) => option.id === item.tour)?.label.toLowerCase() ?? 'fitur'}`}
                        </button>
                      ) : null}
                    </>
                  )}

                  {item.time ? (
                    <div
                      className={`mt-1.5 text-right text-[11px] tabular-nums ${
                        isUser ? 'text-white/60' : 'text-muted'
                      }`}
                    >
                      {item.time}
                    </div>
                  ) : null}
                </div>
              </div>
            )
          })}

          {/* Loading Indicator Asisten */}
          {busy ? (
            <div className="flex max-w-3xl items-center gap-2.5">
              <div className="size-7 shrink-0 overflow-hidden rounded-full border border-line">
                <img src="/icons/logo.jpg" alt="" className="size-full object-cover" />
              </div>
              <div className="flex items-center gap-2 rounded-xl border border-line bg-surface/60 px-3.5 py-2 text-xs text-muted">
                <Loader2 className="size-3.5 animate-spin text-ink-700" />
                <span>{inflight?.statusText || 'Menyiapkan jawaban...'}</span>
              </div>
            </div>
          ) : null}

          {/* Summary Box Jika Sesi Selesai */}
          {closed && summary ? (
            <div className="mx-auto my-4 max-w-2xl overflow-hidden rounded-xl border border-line bg-surface/80 p-4 shadow-xs">
              <div className="flex items-center gap-2 border-b border-line pb-2">
                <CheckCircle2 className="size-4 text-emerald-600" />
                <h4 className="font-display text-xs font-bold text-ink-950">
                  Ringkasan Kesimpulan Sesi
                </h4>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-ink-700 whitespace-pre-wrap">
                {summary}
              </p>
            </div>
          ) : null}
          </div>
        </div>

        {/* Footer Input Area */}
        <footer className="border-t border-line bg-paper p-2.5 sm:p-4">
          {error ? (
            <p role="alert" className="mb-2 text-center text-xs font-medium text-crit-fg">
              {error}
            </p>
          ) : null}

          {closed ? (
            <div className="mx-auto flex max-w-3xl flex-col gap-2 rounded-2xl border border-line/70 bg-surface/75 p-3 text-xs text-muted shadow-xs backdrop-blur-md sm:flex-row sm:items-center sm:justify-between sm:px-4">
              <span className="text-ink-700">Sesi ini telah diakhiri. Buka kembali sesi atau buat chat baru.</span>
              <button
                type="button"
                onClick={() => active && void toggleSession(active)}
                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-line bg-surface/90 px-3.5 py-1.5 font-bold text-ink-900 shadow-2xs transition-all hover:bg-ink-50 active:scale-95 sm:self-auto"
              >
                Buka Kembali Sesi Ini
              </button>
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                void send()
              }}
              className="mx-auto flex max-w-3xl min-w-0 flex-col rounded-2xl border border-line bg-surface p-2.5 shadow-sm transition-colors focus-within:border-ink-900 focus-within:ring-2 focus-within:ring-ink-900/10 sm:rounded-xl sm:p-2.5"
            >
              <label htmlFor="mitra-chat-draft" className="sr-only">
                Tulis pesan untuk Asisten Inventaris
              </label>
              <textarea
                id="mitra-chat-draft"
                ref={textareaRef}
                rows={1}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    void send()
                  }
                }}
                maxLength={600}
                placeholder={
                  quotaExhausted
                    ? 'Kuota chat 5 jam penuh. Tunggu cooldown selesai...'
                    : 'Apa yang bisa saya bantu hari ini?'
                }
                disabled={busy || Boolean(togglingSessionId) || quotaExhausted}
                className="max-h-36 min-h-11 w-full resize-none bg-transparent px-2 py-1.5 text-base leading-relaxed text-ink-950 placeholder:text-ink-400 focus:outline-hidden disabled:cursor-not-allowed disabled:opacity-60 sm:px-2.5 sm:text-sm"
              />
              <div className="mt-1 flex items-center justify-between gap-2 px-0.5 select-none">
                <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2">
                  <button
                    type="button"
                    onClick={onNewSession}
                    disabled={busy || Boolean(togglingSessionId)}
                    aria-label="Buat chat baru"
                    title="Chat baru"
                    className="grid size-11 shrink-0 place-items-center rounded-full text-ink-600 transition-colors hover:bg-paper hover:text-ink-950 active:scale-95 disabled:opacity-40 sm:hidden"
                  >
                    <Plus className="size-5" aria-hidden="true" />
                  </button>
                  <ChatModelSelector
                    value={modelChoice}
                    onChange={handleModelChoiceChange}
                    catalog={modelCatalog}
                    tunnelStatus={aiStatus?.tunnel_status}
                    loadingCatalog={loadingCatalog}
                    onRefreshCatalog={() => void refreshModelCatalog(true)}
                    disabled={busy || Boolean(togglingSessionId)}
                  />
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {draft.length > 0 ? (
                    <span className={`text-[11px] tabular-nums transition-colors duration-150 ${draft.length > 500 ? 'font-medium text-warn-fg' : 'text-ink-400'}`}>
                      {draft.length}/600
                    </span>
                  ) : null}
                  <button
                    type="submit"
                    disabled={busy || Boolean(togglingSessionId) || quotaExhausted || !draft.trim()}
                    aria-label="Kirim pesan"
                    className="grid size-11 shrink-0 place-items-center rounded-full bg-ink-900 text-white transition-colors hover:bg-ink-700 active:scale-95 disabled:cursor-not-allowed disabled:opacity-35 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900 sm:size-9"
                  >
                    {busy ? <Loader2 className="size-4 animate-spin" /> : <ArrowUp className="size-5 sm:size-4" />}
                  </button>
                </div>
              </div>
            </form>
          )}
        </footer>
      </div>

      {/* Modal Hapus Sesi */}
      <Dialog.Root
        open={deleteTarget !== null}
        onOpenChange={(isOpen) => {
          if (!isOpen && !deleting) {
            setDeleteTarget(null)
            setDeleteError('')
          }
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-ink-950/40 backdrop-blur-xs" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[min(92vw,420px)] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-line bg-surface shadow-xs p-5 shadow-2xl focus:outline-hidden">
            <Dialog.Title className="font-display text-base font-bold text-ink-950">
              Hapus Sesi Chat?
            </Dialog.Title>
            <Dialog.Description className="mt-2 text-xs leading-relaxed text-ink-600">
              Percakapan <strong className="text-ink-900">"{deleteTarget?.title || 'Percakapan'}"</strong> beserta ringkasannya akan dihapus secara permanen dari riwayat Anda.
            </Dialog.Description>
            {deleteError ? <p className="mt-2 text-xs text-crit-fg">{deleteError}</p> : null}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                disabled={deleting}
                className="min-h-[40px] rounded-lg border border-line px-3 text-xs font-semibold text-ink-700 hover:bg-paper"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => void confirmDelete()}
                disabled={deleting}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-red-600 px-3.5 text-xs font-semibold text-white hover:bg-red-700"
              >
                {deleting ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
                <span>{deleting ? 'Menghapus...' : 'Ya, Hapus'}</span>
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </section>
  )
}
