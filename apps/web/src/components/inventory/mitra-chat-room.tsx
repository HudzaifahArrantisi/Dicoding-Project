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
  Pencil,
  PlayCircle,
  Plus,
  RefreshCw,
  RotateCcw,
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
import { ChatModelSelector } from '@/components/inventory/chat-model-selector'
import { ChatQuotaBar } from '@/components/inventory/chat-quota-bar'
import { AssistantMessageText } from '@/components/inventory/mitra-ai-assistant'
import { ChatToolChart, type QuickNavAction, type RestockDraftData } from '@/components/inventory/chat-tools'
import { MitraButton } from '@/components/mitra/ui'

type Message = {
  id: string
  author: 'mitra' | 'assistant'
  text: string
  time?: string
  tour?: MitraTour
  tourLabel?: string
  visualization?: MitraStockVisualization | null
  failed?: boolean
  errorText?: string
}

function isAssistantErrorReply(text: string): boolean {
  return /maaf,\s*(?:layanan\s+ai\s+sedang\s+mengalami\s+gangguan|saya\s+belum\s+dapat\s+menjawab|terjadi\s+gangguan)/i.test(
    text,
  )
}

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

const MITRA_SUGGESTIONS: Array<{
  title: string
  desc: string
  prompt: string
}> = [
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
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null)
  const [editingText, setEditingText] = useState('')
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
        const reason =
          event.error instanceof Error ? event.error.message : 'Pesan belum terkirim. Coba lagi.'
        setMessages((current) => {
          const exists = current.some((item) => item.id === event.userMessage.id)
          if (exists) {
            return current.map((item) =>
              item.id === event.userMessage.id
                ? { ...item, failed: true, errorText: reason }
                : item,
            )
          }
          return [
            ...current,
            {
              id: event.userMessage.id,
              author: 'mitra' as const,
              text: event.userMessage.text,
              time: event.userMessage.time,
              failed: true,
              errorText: reason,
            },
          ]
        })
        setError(reason)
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

  async function send(textToSend?: string, replaceFailedId?: string) {
    const message = (textToSend ?? draft).trim()
    if (!message || busy || closed || togglingSessionId || quotaExhausted) return
    const requestSessionId = sessionId ?? crypto.randomUUID()
    if (!sessionId) {
      justCreatedSessionIdRef.current = requestSessionId
      activeSessionIdRef.current = requestSessionId
      onSessionStarted?.(requestSessionId)
    }
    if (textToSend === undefined) {
      setDraft('')
    }
    setError('')

    const optimisticId = crypto.randomUUID()
    const nowTime = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })

    setMessages((current) => [
      ...(replaceFailedId ? current.filter((item) => item.id !== replaceFailedId) : current),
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

  function startEditMessage(item: Message) {
    if (busy || closed) return
    setEditingMessageId(item.id)
    setEditingText(item.text)
  }

  function cancelEditMessage() {
    setEditingMessageId(null)
    setEditingText('')
  }

  function submitEditedMessage(item: Message) {
    const trimmed = editingText.trim()
    if (!trimmed || busy || closed || togglingSessionId || quotaExhausted) return
    setEditingMessageId(null)
    setEditingText('')
    void send(trimmed, item.failed ? item.id : undefined)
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
        {/* Header Drawer */}
        <div className="flex items-center justify-between gap-2 px-3.5 py-3.5">
          <div className="flex min-w-0 items-center gap-2">
            {isMobile ? (
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                aria-label="Tutup sidebar"
                className="mitra-press grid size-11 shrink-0 cursor-pointer place-items-center rounded-full text-[var(--mitra-ink)] hover:bg-[var(--mitra-surface)] focus-visible:outline-2 focus-visible:outline-[var(--mitra-brand)]"
              >
                <X className="size-5" />
              </button>
            ) : null}
            <h2 className="truncate font-[var(--mitra-font-display)] text-base font-bold tracking-tight text-[var(--mitra-ink)] lg:px-1">
              Daisuki AI
            </h2>
          </div>
          {!isMobile ? (
            <button
              type="button"
              onClick={() => setDesktopSidebarOpen(false)}
              aria-label="Sembunyikan sidebar riwayat chat"
              className="mitra-press grid size-9 cursor-pointer place-items-center rounded-full text-[var(--mitra-ink-muted)] hover:bg-[var(--mitra-surface)] hover:text-[var(--mitra-ink)]"
            >
              <PanelLeftClose className="size-4" />
            </button>
          ) : null}
        </div>

        {/* Input Cari Riwayat + Tombol Buat Baru */}
        <div className="space-y-2.5 px-3.5 pb-3.5">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-[var(--mitra-ink-muted)]"
              aria-hidden="true"
            />
            <input
              type="text"
              value={sessionSearch}
              onChange={(e) => setSessionSearch(e.target.value)}
              placeholder="Cari percakapan..."
              aria-label="Cari riwayat percakapan"
              className="min-h-11 w-full rounded-[var(--mitra-radius-input)] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] pl-10 pr-3 text-base text-[var(--mitra-ink)] placeholder:text-[var(--mitra-ink-muted)] focus:border-[var(--mitra-brand)] focus:outline-none focus:ring-2 focus:ring-[var(--mitra-brand)]/20 sm:min-h-10 sm:text-xs"
            />
          </div>

          <button
            type="button"
            onClick={() => {
              if (isMobile) setSidebarOpen(false)
              onNewSession()
            }}
            className="mitra-press flex min-h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-[var(--mitra-radius-pill)] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] px-4 text-xs font-semibold text-[var(--mitra-ink)] transition-colors hover:bg-[var(--mitra-surface-2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--mitra-ink)]"
          >
            <Plus className="size-4 shrink-0" />
            <span>Buat chat baru</span>
          </button>
        </div>

        {/* Label Seksi */}
        <div className="px-4 pt-1 pb-2 text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--mitra-ink-muted)]">
          Percakapan ({visibleSessions.length})
        </div>

        {/* Daftar Sesi */}
        <nav
          aria-label="Daftar sesi chat"
          className="min-h-0 flex-1 space-y-1 overflow-y-auto px-2.5 pb-4"
        >
          {sessionActionError ? (
            <div className="mx-1.5 mb-2 rounded-[var(--mitra-radius-input)] bg-[var(--mitra-status-crit-bg)] p-2.5 text-xs font-medium text-[var(--mitra-status-crit-fg)]">
              {sessionActionError}
            </div>
          ) : null}

          {visibleSessions.length === 0 ? (
            <div className="px-3 py-8 text-center text-xs text-[var(--mitra-ink-muted)]">
              <Inbox className="mx-auto mb-2 size-7 opacity-40" />
              <p>{q ? 'Tidak ada percakapan cocok.' : 'Belum ada sesi percakapan.'}</p>
            </div>
          ) : null}

          {visibleSessions.map((item) => {
            const isCurrent = item.session_id === sessionId
            return (
              <div
                key={item.session_id}
                className={`group relative flex items-center gap-1 rounded-[14px] border px-1.5 transition-colors ${
                  isCurrent
                    ? 'border-[var(--mitra-line)] bg-[var(--mitra-surface)]'
                    : 'border-transparent hover:bg-[var(--mitra-surface)]/65'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    if (isMobile) setSidebarOpen(false)
                    onSelectSession(item.session_id)
                  }}
                  aria-current={isCurrent ? 'page' : undefined}
                  className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-[12px] px-2 py-2 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--mitra-brand)]"
                >
                  <span
                    className={`size-1.5 shrink-0 rounded-full ${
                      isCurrent && !item.is_closed
                        ? 'bg-[var(--mitra-status-ok-dot)]'
                        : 'bg-[var(--mitra-ink-muted)]/45'
                    }`}
                    aria-hidden="true"
                  />
                  <span
                    className={`block min-w-0 flex-1 truncate text-[13px] ${
                      isCurrent
                        ? 'font-semibold text-[var(--mitra-ink)]'
                        : 'font-normal text-[var(--mitra-ink)]/80'
                    }`}
                  >
                    {item.title || 'Percakapan'}
                  </span>
                </button>

                {/* Sesi Toggle & Hapus Actions: sembunyi di desktop sampai hover/focus, kontras rendah di mobile */}
                <div className="flex shrink-0 items-center opacity-60 transition-opacity lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100">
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
                    className="grid min-h-11 min-w-11 cursor-pointer place-items-center rounded-[10px] text-[11px] font-semibold text-[var(--mitra-ink-muted)] hover:bg-[var(--mitra-surface-2)] hover:text-[var(--mitra-ink)] disabled:opacity-30 focus-visible:outline-2 focus-visible:outline-[var(--mitra-brand)]"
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
                    aria-label={`Hapus sesi ${item.title || 'Percakapan'}`}
                    className="grid min-h-11 min-w-11 cursor-pointer place-items-center rounded-[10px] text-[var(--mitra-ink-muted)] hover:bg-[var(--mitra-brand-soft)] hover:text-[var(--mitra-brand)] disabled:opacity-30 focus-visible:outline-2 focus-visible:outline-[var(--mitra-brand)]"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              </div>
            )
          })}
        </nav>

        {/* Footer Akun Drawer */}
        <div className="flex items-center justify-between gap-2 border-t border-[var(--mitra-line)] px-3.5 py-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-[var(--mitra-ink)] font-[var(--mitra-font-display)] text-xs font-bold text-white">
              {partnerInitial}
            </span>
            <div className="min-w-0">
              <p className="truncate text-xs font-bold text-[var(--mitra-ink)]">
                {displayPartnerName}
              </p>
              {remainingPct !== null ? (
                <p className="text-[11px] tabular-nums text-[var(--mitra-ink-muted)]">
                  Sisa kuota {remainingPct}%
                </p>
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
      className="flex min-h-0 w-full flex-1 overflow-hidden bg-[var(--mitra-bg-app)]"
    >
      {/* Mobile Backdrop with Smooth Fade */}
      <div
        aria-hidden="true"
        onClick={() => setSidebarOpen(false)}
        className={`fixed inset-0 z-40 bg-[var(--mitra-ink)]/40 backdrop-blur-xs transition-opacity duration-300 lg:hidden ${
          sidebarOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
      />

      {/* Mobile Drawer with Smooth Slide */}
      <aside
        id="mitra-chat-history-drawer-mobile"
        aria-label="Riwayat Percakapan Mobile"
        aria-hidden={!sidebarOpen}
        inert={!sidebarOpen}
        className={`fixed inset-y-0 left-0 z-50 flex w-[min(86vw,320px)] flex-col border-r border-[var(--mitra-line)] bg-[var(--mitra-sidebar-bg)] pb-[env(safe-area-inset-bottom)] shadow-[var(--mitra-shadow-float)] transition-transform duration-300 ease-out lg:hidden ${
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
        className={`hidden shrink-0 flex-col overflow-hidden border-r border-[var(--mitra-line)] bg-[var(--mitra-sidebar-bg)] transition-[width,opacity] duration-300 ease-in-out lg:flex ${
          desktopSidebarOpen ? 'w-72 opacity-100' : 'pointer-events-none w-0 border-r-0 opacity-0'
        }`}
      >
        <div className="flex h-full w-72 shrink-0 flex-col">
          {renderSessionList(false)}
        </div>
      </aside>

      {/* Main Chat Conversation Space */}
      <div className="flex min-w-0 flex-1 flex-col bg-[var(--mitra-bg-app)]">
        {/* Header Ruang Chat */}
        <header className="flex min-h-14 items-center justify-between gap-2 border-b border-[var(--mitra-line)] bg-[var(--mitra-surface)]/85 px-3 py-2 backdrop-blur-md sm:px-6 lg:pr-28">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Buka riwayat chat"
              className="mitra-press grid size-11 shrink-0 cursor-pointer place-items-center rounded-full text-[var(--mitra-ink)] hover:bg-[var(--mitra-brand-soft)]/50 focus-visible:outline-2 focus-visible:outline-[var(--mitra-brand)] lg:hidden"
            >
              <Menu className="size-5" />
            </button>
            {!desktopSidebarOpen ? (
              <button
                type="button"
                onClick={() => setDesktopSidebarOpen(true)}
                aria-label="Buka riwayat chat"
                className="mitra-press hidden size-10 shrink-0 cursor-pointer place-items-center rounded-full text-[var(--mitra-ink)] hover:bg-[var(--mitra-brand-soft)]/50 lg:grid"
              >
                <PanelLeftOpen className="size-4" />
              </button>
            ) : null}

            <div className="hidden min-w-0 sm:block">
              <h1 className="truncate font-[var(--mitra-font-display)] text-sm font-bold text-[var(--mitra-ink)] sm:text-base">
                Asisten Inventaris Toko
              </h1>
              <p className="truncate text-[11px] text-[var(--mitra-ink-muted)]">
                {closed ? 'Sesi diarsipkan' : 'Data stok dan pesanan cabang Anda'}
              </p>
            </div>
          </div>

          {/* Action Header */}
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => setTourMenuOpen((open) => !open)}
              aria-expanded={tourMenuOpen}
              aria-controls="mitra-chat-tour-menu"
              className="mitra-press inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-[var(--mitra-radius-pill)] px-3 text-xs font-semibold text-[var(--mitra-ink)] transition-colors hover:bg-[var(--mitra-brand-soft)]/50 hover:text-[var(--mitra-brand)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--mitra-brand)]"
            >
              <PlayCircle className="size-4 shrink-0" aria-hidden="true" />
              <span className="hidden whitespace-nowrap md:inline">Panduan</span>
            </button>
            <span className="h-4 w-px bg-[var(--mitra-line)]" aria-hidden="true" />
            {closed ? (
              <button
                type="button"
                onClick={() => active && void toggleSession(active)}
                disabled={busy || Boolean(togglingSessionId)}
                className="mitra-press inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-[var(--mitra-radius-pill)] px-3 text-xs font-semibold text-[var(--mitra-ink)] transition-colors hover:bg-[var(--mitra-brand-soft)]/50 focus-visible:outline-2 focus-visible:outline-[var(--mitra-brand)]"
              >
                <RefreshCw className="size-3.5" />
                <span className="whitespace-nowrap">Buka</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void closeSession()}
                disabled={busy || ending || closed || messages.length === 0}
                className="mitra-press inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-[var(--mitra-radius-pill)] px-3 text-xs font-semibold text-[var(--mitra-ink)] transition-colors hover:bg-[var(--mitra-brand-soft)]/50 hover:text-[var(--mitra-brand)] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-[var(--mitra-brand)]"
              >
                {ending ? (
                  <>
                    <Loader2 className="size-3.5 animate-spin" />
                    <span className="whitespace-nowrap">Meringkas...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="size-3.5 text-[var(--mitra-status-ok-dot)]" />
                    <span className="hidden whitespace-nowrap sm:inline">Selesaikan Sesi</span>
                    <span className="whitespace-nowrap sm:hidden">Selesai</span>
                  </>
                )}
              </button>
            )}
          </div>
        </header>

        {/* Status Kuota Chat Akun & Cooldown 5 Jam */}
        <ChatQuotaBar
          quota={quota}
          accountLabel="Akun Mitra"
          theme="mitra"
          className="lg:pr-28"
          onCooldownExpired={() => void refreshQuota()}
        />

        {tourMenuOpen ? (
          <div
            id="mitra-chat-tour-menu"
            className="border-b border-[var(--mitra-line)] bg-[var(--mitra-surface)]/80 px-4 py-3 backdrop-blur-sm sm:px-6 lg:pr-28"
          >
            <p className="mb-2 text-xs font-bold text-[var(--mitra-ink)]">
              Pilih fitur yang ingin dipelajari
            </p>
            <div className="flex flex-wrap gap-2">
              {TOUR_OPTIONS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => {
                    setTourMenuOpen(false)
                    onStartTour(option.id)
                  }}
                  className="mitra-press min-h-11 cursor-pointer rounded-[var(--mitra-radius-pill)] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] px-3.5 text-xs font-semibold text-[var(--mitra-ink)] shadow-[var(--mitra-shadow-card)] transition-colors hover:border-[var(--mitra-brand)]/40 hover:bg-[var(--mitra-brand-soft)]/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--mitra-brand)]"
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
          <div className="mx-auto min-h-full w-full max-w-4xl space-y-5 px-3 py-5 sm:px-6 sm:py-7 lg:pr-28">
            {loading ? (
              <div className="flex h-full items-center justify-center py-16 text-center text-xs text-[var(--mitra-ink-muted)]">
                <Loader2 className="mr-2 size-4 animate-spin text-[var(--mitra-brand)]" />
                <span>Memuat percakapan...</span>
              </div>
            ) : null}

            {/* State Sesi Kosong Mitra (Clean monokrom, tanpa ikon berwarna) */}
            {!loading && displayMessages.length === 0 && !closed ? (
              <div className="mitra-fade-up mx-auto flex min-h-[46dvh] max-w-2xl flex-col items-center justify-center py-6 text-center sm:min-h-[52vh] sm:py-10">
                <div className="mb-8 flex flex-col items-center">
                  <img
                    src="/icons/Maskot%20Camilan%20Daisuki%20Ceria.png"
                    alt="Daisuki AI"
                    className="mb-3 size-16 object-contain drop-shadow-[0_8px_16px_rgba(27,27,47,0.08)] sm:size-20"
                  />
                  <h2 className="font-[var(--mitra-font-display)] text-2xl font-bold tracking-tight text-[var(--mitra-ink)] sm:text-3xl">
                    {getTimeGreeting()}, {displayPartnerName}
                  </h2>
                </div>

                <div className="grid w-full grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {MITRA_SUGGESTIONS.map((item, idx) => (
                    <button
                      key={item.title}
                      type="button"
                      title={item.desc}
                      onClick={() => void send(item.prompt)}
                      className={`mitra-fade-up mitra-stagger-${idx + 1} mitra-press flex min-h-14 cursor-pointer flex-col justify-center rounded-2xl border border-[var(--mitra-line)] bg-[var(--mitra-surface)] px-4 py-3.5 text-left transition-colors hover:border-[var(--mitra-ink)]/25 hover:bg-[var(--mitra-surface-2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--mitra-ink)]`}
                    >
                      <p className="text-sm font-semibold text-[var(--mitra-ink)]">
                        {item.title}
                      </p>
                      <p className="mt-0.5 line-clamp-2 text-xs text-[var(--mitra-ink-muted)]">
                        {item.desc}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {/* Bubble Percakapan */}
            {displayMessages.map((item, idx) => {
              const isUser = item.author === 'mitra'
              const nextMsg =
                idx + 1 < displayMessages.length ? displayMessages[idx + 1] : undefined
              const prevMsg = idx > 0 ? displayMessages[idx - 1] : undefined
              const hasFailedReply =
                isUser &&
                (Boolean(item.failed) ||
                  (nextMsg?.author === 'assistant' && isAssistantErrorReply(nextMsg.text)))
              const isAssistantErr = !isUser && isAssistantErrorReply(item.text)
              const isEditing = isUser && editingMessageId === item.id
              const canRetryOrEdit = !closed && !busy && !togglingSessionId && !quotaExhausted

              return (
                <div
                  key={item.id}
                  className={`group flex w-full min-w-0 max-w-3xl gap-2.5 ${
                    isUser ? 'ml-auto justify-end' : 'mr-auto justify-start'
                  }`}
                >
                  {!isUser ? (
                    <div className="mt-0.5 size-8 shrink-0 overflow-hidden rounded-full border border-[var(--mitra-line)] bg-[var(--mitra-surface)] p-0.5">
                      <img src="/icons/Maskot%20Camilan%20Daisuki%20Ceria.png" alt="" className="size-full object-contain" />
                    </div>
                  ) : null}

                  <div
                    className={`flex min-w-0 flex-col ${
                      isUser
                        ? 'max-w-[calc(100%-2.75rem)] items-end sm:max-w-[86%]'
                        : `max-w-[calc(100%-2.75rem)] items-start sm:max-w-[86%] ${item.visualization ? 'w-full' : ''}`
                    } ${isEditing ? 'w-full' : ''}`}
                  >
                    {isEditing ? (
                      <div className="w-full rounded-[20px] border border-[var(--mitra-ink)] bg-[var(--mitra-surface)] p-3 shadow-sm">
                        <label htmlFor={`edit-mitra-msg-${item.id}`} className="sr-only">
                          Edit prompt
                        </label>
                        <textarea
                          id={`edit-mitra-msg-${item.id}`}
                          rows={3}
                          value={editingText}
                          onChange={(e) => setEditingText(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') {
                              e.preventDefault()
                              cancelEditMessage()
                            } else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                              e.preventDefault()
                              submitEditedMessage(item)
                            }
                          }}
                          autoFocus
                          className="w-full resize-y rounded-xl border border-[var(--mitra-line)] bg-[var(--mitra-bg-app)] px-3 py-2 text-sm leading-relaxed text-[var(--mitra-ink)] focus:border-[var(--mitra-ink)] focus:outline-none"
                        />
                        <div className="mt-2.5 flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={cancelEditMessage}
                            className="inline-flex min-h-9 items-center rounded-full border border-[var(--mitra-line)] bg-[var(--mitra-surface)] px-3.5 text-xs font-semibold text-[var(--mitra-ink-muted)] hover:text-[var(--mitra-ink)] cursor-pointer"
                          >
                            Batal
                          </button>
                          <button
                            type="button"
                            disabled={!editingText.trim() || !canRetryOrEdit}
                            onClick={() => submitEditedMessage(item)}
                            className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-[var(--mitra-ink)] px-3.5 text-xs font-semibold text-white hover:bg-[var(--mitra-ink)]/90 disabled:opacity-50 cursor-pointer"
                          >
                            <RotateCcw className="size-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div
                        className={`relative min-w-0 w-full break-words px-4 py-3 text-sm leading-relaxed transition-all ${
                          isUser
                            ? item.failed
                              ? 'rounded-[20px] rounded-br-[6px] border border-[var(--mitra-status-crit-fg)]/40 bg-[var(--mitra-ink)]/90 text-white'
                              : 'rounded-[20px] rounded-br-[6px] bg-[var(--mitra-ink)] text-white'
                            : 'rounded-[20px] rounded-bl-[6px] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] text-[var(--mitra-ink)]'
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
                              <MitraButton
                                type="button"
                                variant="primary"
                                size="sm"
                                onClick={() => onStartTour(item.tour!)}
                                className="mt-3"
                              >
                                <PlayCircle className="size-4" aria-hidden="true" />
                                <span>
                                  {item.tourLabel ??
                                    `Mulai panduan ${TOUR_OPTIONS.find((option) => option.id === item.tour)?.label.toLowerCase() ?? 'fitur'}`}
                                </span>
                              </MitraButton>
                            ) : null}
                            {isAssistantErr && prevMsg?.author === 'mitra' && canRetryOrEdit ? (
                              <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-[var(--mitra-line)] pt-2.5">
                                <button
                                  type="button"
                                  onClick={() => void send(prevMsg.text)}
                                  className="inline-flex min-h-8 items-center gap-1.5 rounded-full bg-[var(--mitra-ink)] px-3 text-xs font-semibold text-white hover:bg-[var(--mitra-ink)]/90 cursor-pointer"
                                >
                                  <RotateCcw className="size-3.5" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => startEditMessage(prevMsg)}
                                  className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-[var(--mitra-line)] bg-[var(--mitra-surface)] px-3 text-xs font-semibold text-[var(--mitra-ink)] hover:bg-[var(--mitra-surface-2)] cursor-pointer"
                                >
                                  <Pencil className="size-3.5" aria-hidden="true" />
                                </button>
                              </div>
                            ) : null}
                          </>
                        )}

                        {item.time ? (
                          <div
                            className={`mt-1.5 flex items-center justify-end gap-2 text-[11px] tabular-nums ${
                              isUser ? 'text-white/75' : 'text-[var(--mitra-ink-muted)]'
                            }`}
                          >
                            {item.failed ? (
                              <span className="rounded-full bg-[var(--mitra-status-crit-bg)] px-2 py-0.5 text-[10px] font-semibold text-[var(--mitra-status-crit-fg)]">
                                Gagal terkirim
                              </span>
                            ) : null}
                            <span>{item.time}</span>
                          </div>
                        ) : null}
                      </div>
                    )}

                    {isUser && !isEditing && canRetryOrEdit ? (
                      <div
                        className={`mt-1.5 flex flex-wrap items-center justify-end gap-1.5 transition-opacity ${
                          hasFailedReply
                            ? 'opacity-100'
                            : 'opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100'
                        }`}
                      >
                        {item.failed && item.errorText ? (
                          <span className="mr-1 text-[11px] font-medium text-[var(--mitra-status-crit-fg)]">
                            {item.errorText}
                          </span>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => startEditMessage(item)}
                          className="inline-flex min-h-7 items-center gap-1 rounded-full border border-[var(--mitra-line)] bg-[var(--mitra-surface)] px-2.5 text-[11px] font-medium text-[var(--mitra-ink-muted)] hover:border-[var(--mitra-ink)]/30 hover:text-[var(--mitra-ink)] cursor-pointer"
                        >
                          <Pencil className="size-3" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void send(item.text, item.failed ? item.id : undefined)}
                          className={`inline-flex min-h-7 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold cursor-pointer ${
                            hasFailedReply
                              ? 'bg-[var(--mitra-brand)] text-white hover:bg-[var(--mitra-brand-deep)]'
                              : 'border border-[var(--mitra-line)] bg-[var(--mitra-surface)] text-[var(--mitra-ink-muted)] hover:border-[var(--mitra-ink)]/30 hover:text-[var(--mitra-ink)]'
                          }`}
                        >
                          <RotateCcw className="size-3" aria-hidden="true" />
                        </button>
                      </div>
                    ) : null}
                  </div>
                </div>
              )
            })}

            {/* Loading Indicator Asisten */}
            {busy ? (
              <div className="flex max-w-3xl items-center gap-2.5">
                <div className="size-8 shrink-0 overflow-hidden rounded-full border border-[var(--mitra-line)] bg-[var(--mitra-surface)] p-0.5">
                  <img src="/icons/Maskot%20Camilan%20Daisuki%20Ceria.png" alt="" className="size-full object-contain" />
                </div>
                <div className="inline-flex items-center gap-2.5 rounded-[var(--mitra-radius-pill)] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] px-4 py-2 text-xs font-medium text-[var(--mitra-ink-muted)]">
                  <span className="inline-flex items-center gap-1" aria-hidden="true">
                    <span className="size-1.5 animate-bounce rounded-full bg-[var(--mitra-ink-muted)] [animation-delay:0ms]" />
                    <span className="size-1.5 animate-bounce rounded-full bg-[var(--mitra-ink-muted)] [animation-delay:120ms]" />
                    <span className="size-1.5 animate-bounce rounded-full bg-[var(--mitra-ink-muted)] [animation-delay:240ms]" />
                  </span>
                  <span>{inflight?.statusText || 'Menyiapkan jawaban...'}</span>
                </div>
              </div>
            ) : null}

            {/* Summary Box Jika Sesi Selesai */}
            {closed && summary ? (
              <div className="mx-auto my-4 max-w-2xl overflow-hidden rounded-[var(--mitra-radius-card)] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] p-4 shadow-[var(--mitra-shadow-card)]">
                <div className="flex items-center gap-2 border-b border-[var(--mitra-line)] pb-2.5">
                  <CheckCircle2 className="size-4 text-[var(--mitra-status-ok-dot)]" />
                  <h4 className="font-[var(--mitra-font-display)] text-xs font-bold text-[var(--mitra-ink)]">
                    Ringkasan Kesimpulan Sesi
                  </h4>
                </div>
                <p className="mt-2.5 whitespace-pre-wrap text-xs leading-relaxed text-[var(--mitra-ink)]/85">
                  {summary}
                </p>
              </div>
            ) : null}
          </div>
        </div>

        {/* Footer Input Area (Kapsul Putih Melayang) */}
        <footer className="bg-transparent px-3 pb-3 pt-1 sm:px-6 sm:pb-5 lg:pr-28">
          {error ? (
            <p role="alert" className="mb-2 text-center text-xs font-semibold text-[var(--mitra-status-crit-fg)]">
              {error}
            </p>
          ) : null}

          {closed ? (
            <div className="mx-auto flex max-w-3xl flex-col gap-2.5 rounded-[var(--mitra-radius-card)] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] p-3.5 text-xs text-[var(--mitra-ink-muted)] shadow-[var(--mitra-shadow-float)] sm:flex-row sm:items-center sm:justify-between sm:px-5">
              <span className="font-medium text-[var(--mitra-ink)]">
                Sesi ini telah diakhiri. Buka kembali sesi atau buat chat baru.
              </span>
              <MitraButton
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => active && void toggleSession(active)}
              >
                Buka Kembali Sesi Ini
              </MitraButton>
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                void send()
              }}
              className="mx-auto flex max-w-3xl min-w-0 flex-col rounded-[var(--mitra-radius-card)] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] p-2.5 shadow-[var(--mitra-shadow-card)] transition-colors focus-within:border-[var(--mitra-ink)]/30"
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
                className="max-h-36 min-h-11 w-full resize-none bg-transparent px-2.5 py-1.5 text-base leading-relaxed text-[var(--mitra-ink)] placeholder:text-[var(--mitra-ink-muted)] focus:outline-hidden disabled:cursor-not-allowed disabled:opacity-60 sm:text-sm"
              />
              <div className="mt-1 flex items-center justify-between gap-2 px-1 select-none">
                <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2">
                  <button
                    type="button"
                    onClick={onNewSession}
                    disabled={busy || Boolean(togglingSessionId)}
                    aria-label="Buat chat baru"
                    title="Chat baru"
                    className="mitra-press grid size-11 shrink-0 cursor-pointer place-items-center rounded-full text-[var(--mitra-ink-muted)] transition-colors hover:bg-[var(--mitra-brand-soft)]/50 hover:text-[var(--mitra-brand)] disabled:opacity-40 sm:hidden"
                  >
                    <Plus className="size-5" aria-hidden="true" />
                  </button>
                  <div className="mitra-model-ghost">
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
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {draft.length > 0 ? (
                    <span
                      className={`text-[11px] tabular-nums transition-colors duration-150 ${
                        draft.length > 500
                          ? 'font-semibold text-[var(--mitra-status-warn-fg)]'
                          : 'text-[var(--mitra-ink-muted)]'
                      }`}
                    >
                      {draft.length}/600
                    </span>
                  ) : null}
                  <button
                    type="submit"
                    disabled={busy || Boolean(togglingSessionId) || quotaExhausted || !draft.trim()}
                    aria-label="Kirim pesan"
                    className="mitra-press grid size-11 shrink-0 cursor-pointer place-items-center rounded-full bg-[var(--mitra-ink)] text-white transition-colors hover:opacity-90 disabled:cursor-not-allowed disabled:bg-[var(--mitra-surface-2)] disabled:text-[var(--mitra-ink-muted)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--mitra-ink)] sm:size-10"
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
          <Dialog.Overlay className="fixed inset-0 z-50 bg-[var(--mitra-ink)]/45 backdrop-blur-sm animate-in fade-in duration-200" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[min(92vw,420px)] -translate-x-1/2 -translate-y-1/2 rounded-[var(--mitra-radius-modal)] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] p-6 shadow-[var(--mitra-shadow-float)] focus:outline-hidden animate-in fade-in zoom-in-95 duration-200">
            <Dialog.Title className="font-[var(--mitra-font-display)] text-lg font-bold text-[var(--mitra-ink)]">
              Hapus Sesi Chat?
            </Dialog.Title>
            <Dialog.Description className="mt-2 text-xs leading-relaxed text-[var(--mitra-ink-muted)]">
              Percakapan <strong className="text-[var(--mitra-ink)]">"{deleteTarget?.title || 'Percakapan'}"</strong> beserta ringkasannya akan dihapus secara permanen dari riwayat Anda.
            </Dialog.Description>
            {deleteError ? (
              <p className="mt-2 text-xs font-medium text-[var(--mitra-status-crit-fg)]">
                {deleteError}
              </p>
            ) : null}
            <div className="mt-5 flex justify-end gap-2">
              <MitraButton
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setDeleteTarget(null)}
                disabled={deleting}
              >
                Batal
              </MitraButton>
              <MitraButton
                type="button"
                variant="primary"
                size="sm"
                onClick={() => void confirmDelete()}
                disabled={deleting}
              >
                {deleting ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
                <span>{deleting ? 'Menghapus...' : 'Ya, Hapus'}</span>
              </MitraButton>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </section>
  )
}
