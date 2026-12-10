import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUp,
  CheckCircle2,
  Clock,
  Inbox,
  Loader2,
  PanelLeftClose,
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
import { useQuotaCountdown } from '@/components/inventory/chat-quota-bar'
import { AssistantMessageText } from '@/components/inventory/mitra-ai-assistant'
import { ChatToolChart, type QuickNavAction, type RestockDraftData } from '@/components/inventory/chat-tools'
import {
  AdminButton,
  AdminModal,
  ChatShell,
  StatusBadge,
  adminInputClass,
} from '@/components/ui-app'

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
  return /maaf,?\s*(?:layanan\s+ai(?:\s+kami)?\s+sedang\s+mengalami\s+gangguan|saya\s+belum\s+dapat\s+menjawab|terjadi\s+gangguan|sistem\s+sedang\s+sibuk|gagal\s+memproses)/i.test(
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
    desc: 'Lihat sisa stok fisik 4 produk di toko saat ini',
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

function CompactQuotaIndicator({
  quota,
  onCooldownExpired,
}: {
  quota: AssistantQuotaStatus | null
  onCooldownExpired?: () => void
}) {
  const [popoverOpen, setPopoverOpen] = useState(false)
  const popoverRef = useRef<HTMLDivElement>(null)
  const { remainingWindowSeconds, countdownLabel, isExhausted } =
    useQuotaCountdown(quota, onCooldownExpired)

  useEffect(() => {
    if (!popoverOpen) return
    const handleOutside = (event: MouseEvent) => {
      if (
        popoverRef.current &&
        !popoverRef.current.contains(event.target as Node)
      ) {
        setPopoverOpen(false)
      }
    }
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPopoverOpen(false)
    }
    document.addEventListener('mousedown', handleOutside)
    document.addEventListener('keydown', handleEsc)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      document.removeEventListener('keydown', handleEsc)
    }
  }, [popoverOpen])

  if (!quota) return null

  const used = Math.min(quota.limit, Math.max(0, quota.used))
  const limit = Math.max(1, quota.limit)
  const usedPercent =
    typeof quota.used_percent === 'number' && Number.isFinite(quota.used_percent)
      ? Math.min(100, Math.max(0, Math.round(quota.used_percent)))
      : used <= 0
        ? 0
        : used >= limit
          ? 100
          : Math.min(99, Math.max(1, Math.round((used / limit) * 100)))

  const fillClass =
    isExhausted || usedPercent >= 90
      ? 'bg-[var(--danger)]'
      : usedPercent >= 75
        ? 'bg-[var(--warning)]'
        : 'bg-[var(--ink)]'

  return (
    <div ref={popoverRef} className="relative flex items-center">
      {/* Desktop compact bar */}
      <div className="hidden items-center gap-2.5 lg:flex">
        <div className="flex items-center gap-2">
          <span className="text-[12px] leading-[16px] font-medium text-[var(--ink-muted)] tabular-nums">
            Kuota{' '}
            <strong className="font-semibold text-[var(--ink)]">
              {usedPercent}%
            </strong>
          </span>
          <div className="h-1 w-[120px] overflow-hidden rounded-full bg-[var(--surface-muted)]">
            <div
              className={`h-full rounded-full transition-[width] duration-200 ${fillClass}`}
              style={{ width: `${usedPercent}%` }}
            />
          </div>
        </div>
        {remainingWindowSeconds > 0 && countdownLabel ? (
          <span className="inline-flex items-center gap-1 text-[12px] leading-[16px] text-[var(--ink-muted)] tabular-nums">
            <Clock className="size-3.5 shrink-0" aria-hidden="true" />
            <span>
              {isExhausted ? 'Buka' : `Reset ${quota.window_hours}j:`}{' '}
              {countdownLabel}
            </span>
          </span>
        ) : null}
      </div>

      {/* Mobile/tablet single chip + detail popover */}
      <div className="lg:hidden">
        <button
          type="button"
          onClick={() => setPopoverOpen((prev) => !prev)}
          aria-expanded={popoverOpen}
          aria-label={`Detail kuota chat, terpakai ${usedPercent}%`}
          className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-[var(--r-pill)] border border-[var(--border)] bg-[var(--surface-muted)] px-2.5 text-[12px] leading-[16px] font-semibold text-[var(--ink)] tabular-nums"
        >
          <span>Kuota {usedPercent}%</span>
        </button>

        {popoverOpen ? (
          <div
            role="dialog"
            aria-label="Detail kuota chat"
            className="absolute right-0 top-11 z-40 w-60 rounded-[var(--r-card)] border border-[var(--border)] bg-[var(--surface)] p-3.5 shadow-[var(--shadow-modal)]"
          >
            <div className="flex items-center justify-between text-[12px] font-semibold text-[var(--ink)]">
              <span>Kuota chat akun</span>
              <span className="tabular-nums">{usedPercent}%</span>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-muted)]">
              <div
                className={`h-full rounded-full ${fillClass}`}
                style={{ width: `${usedPercent}%` }}
              />
            </div>
            <p className="mt-2 text-[12px] leading-[16px] text-[var(--ink-muted)] tabular-nums">
              {remainingWindowSeconds > 0 && countdownLabel
                ? `${isExhausted ? 'Tersedia dalam' : `Reset ${quota.window_hours}j:`} ${countdownLabel}`
                : 'Kuota aktif dan siap digunakan.'}
            </p>
          </div>
        ) : null}
      </div>
    </div>
  )
}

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
      <div className="flex h-full flex-col bg-[var(--surface)]">
        {/* Header Sidebar */}
        <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-[var(--border)] px-3.5">
          <div className="flex min-w-0 items-center gap-2">
            {isMobile ? (
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                aria-label="Tutup riwayat percakapan"
                className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-[var(--r-control)] text-[var(--ink)] hover:bg-[var(--surface-muted)]"
              >
                <X className="size-5" aria-hidden="true" />
              </button>
            ) : null}
            <h2 className="truncate text-[14px] leading-[20px] font-semibold text-[var(--ink)]">
              Riwayat percakapan ({visibleSessions.length})
            </h2>
          </div>
          {!isMobile ? (
            <button
              type="button"
              onClick={() => setDesktopSidebarOpen(false)}
              aria-label="Sembunyikan sidebar riwayat chat"
              className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-[var(--r-control)] text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)]"
            >
              <PanelLeftClose className="size-4" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        {/* Pencarian + Buat chat baru */}
        <div className="space-y-2.5 p-3">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--ink-muted)]"
              aria-hidden="true"
            />
            <input
              type="text"
              value={sessionSearch}
              onChange={(e) => setSessionSearch(e.target.value)}
              placeholder="Cari percakapan..."
              aria-label="Cari riwayat percakapan"
              className={`${adminInputClass} pl-9`}
            />
          </div>

          <AdminButton
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              if (isMobile) setSidebarOpen(false)
              onNewSession()
            }}
            className="w-full justify-center"
          >
            <Plus className="size-4 shrink-0" aria-hidden="true" />
            <span>Buat chat baru</span>
          </AdminButton>
        </div>

        {/* Daftar Sesi */}
        <nav
          aria-label="Daftar sesi chat"
          className="admin-scroll-thin min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2 pb-4"
        >
          {sessionActionError ? (
            <div className="mx-1 mb-2 rounded-[var(--r-control)] bg-[var(--danger-soft)] p-2.5 text-[12px] font-medium text-[var(--danger)]">
              {sessionActionError}
            </div>
          ) : null}

          {visibleSessions.length === 0 ? (
            <div className="px-3 py-8 text-center text-[13px] text-[var(--ink-muted)]">
              <Inbox className="mx-auto mb-2 size-6 opacity-50" aria-hidden="true" />
              <p>{q ? 'Tidak ada percakapan cocok.' : 'Belum ada sesi percakapan.'}</p>
            </div>
          ) : null}

          {visibleSessions.map((item) => {
            const isCurrent = item.session_id === sessionId
            return (
              <div
                key={item.session_id}
                className={`group relative flex h-10 items-center gap-1 rounded-[var(--r-control)] px-1 transition-colors ${
                  isCurrent
                    ? 'bg-[var(--surface-muted)]'
                    : 'hover:bg-[var(--surface-muted)]/60'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    if (isMobile) setSidebarOpen(false)
                    onSelectSession(item.session_id)
                  }}
                  aria-current={isCurrent ? 'page' : undefined}
                  className="flex h-10 min-w-0 flex-1 cursor-pointer items-center rounded-[var(--r-control)] px-2 text-left"
                >
                  <span
                    className={`block min-w-0 flex-1 truncate text-[13px] leading-[18px] ${
                      isCurrent
                        ? 'font-semibold text-[var(--ink)]'
                        : 'font-normal text-[var(--ink)]/85'
                    }`}
                  >
                    {item.title || 'Percakapan'}
                  </span>
                </button>

                <div className="flex shrink-0 items-center opacity-70 transition-opacity lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100">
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
                    className="grid h-9 min-w-9 cursor-pointer place-items-center rounded-[8px] px-1.5 text-[12px] font-medium text-[var(--ink-muted)] hover:bg-[var(--surface)] hover:text-[var(--ink)] disabled:opacity-30"
                  >
                    {togglingSessionId === item.session_id ? (
                      <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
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
                    disabled={
                      deleting ||
                      ending ||
                      Boolean(togglingSessionId) ||
                      pendingSessionIds.has(item.session_id)
                    }
                    title="Hapus sesi ini"
                    aria-label={`Hapus sesi ${item.title || 'Percakapan'}`}
                    className="grid size-9 cursor-pointer place-items-center rounded-[8px] text-[var(--ink-muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] disabled:opacity-30"
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            )
          })}
        </nav>

        {/* Footer Akun */}
        <div className="flex items-center gap-2.5 border-t border-[var(--border)] px-3.5 py-3">
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-[var(--ink)] text-[12px] font-semibold text-white">
            {partnerInitial}
          </span>
          <div className="min-w-0">
            <p className="truncate text-[13px] leading-[18px] font-semibold text-[var(--ink)]">
              {displayPartnerName}
            </p>
            {remainingPct !== null ? (
              <p className="text-[12px] leading-[16px] tabular-nums text-[var(--ink-muted)]">
                Sisa kuota {remainingPct}%
              </p>
            ) : null}
          </div>
        </div>
      </div>
    )
  }

  return (
    <ChatShell
      ariaLabel="Asisten inventaris toko"
      title="Asisten inventaris toko"
      subtitle={closed ? 'Sesi diarsipkan' : 'Data stok dan pesanan cabang Anda'}
      sidebarDesktopOpen={desktopSidebarOpen}
      sidebarMobileOpen={sidebarOpen}
      onOpenMobileSidebar={() => setSidebarOpen(true)}
      onCloseMobileSidebar={() => setSidebarOpen(false)}
      onOpenDesktopSidebar={() => setDesktopSidebarOpen(true)}
      mobileSidebarContent={renderSessionList(true)}
      desktopSidebarContent={renderSessionList(false)}
      topbarQuota={
        <CompactQuotaIndicator
          quota={quota}
          onCooldownExpired={() => void refreshQuota()}
        />
      }
      topbarActions={
        <div className="flex shrink-0 items-center gap-1.5">
          <AdminButton
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setTourMenuOpen((open) => !open)}
            aria-expanded={tourMenuOpen}
            aria-controls="mitra-chat-tour-menu"
          >
            <PlayCircle className="size-4 shrink-0" aria-hidden="true" />
            <span className="hidden md:inline">Panduan</span>
          </AdminButton>

          {closed ? (
            <AdminButton
              type="button"
              variant="outline"
              size="sm"
              onClick={() => active && void toggleSession(active)}
              disabled={busy || Boolean(togglingSessionId)}
            >
              <RefreshCw className="size-3.5" aria-hidden="true" />
              <span>Buka</span>
            </AdminButton>
          ) : (
            <AdminButton
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void closeSession()}
              disabled={busy || ending || closed || messages.length === 0}
            >
              {ending ? (
                <>
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                  <span>Meringkas...</span>
                </>
              ) : (
                <>
                  <CheckCircle2
                    className="size-3.5 text-[var(--success)]"
                    aria-hidden="true"
                  />
                  <span className="hidden sm:inline">Selesaikan sesi</span>
                  <span className="sm:hidden">Selesai</span>
                </>
              )}
            </AdminButton>
          )}
        </div>
      }
      feedRef={feedRef}
      feedContent={
        <>
          {tourMenuOpen ? (
            <div
              id="mitra-chat-tour-menu"
              className="rounded-[var(--r-card)] border border-[var(--border)] bg-[var(--surface)] p-4"
            >
              <p className="mb-2.5 text-[13px] leading-[18px] font-semibold text-[var(--ink)]">
                Pilih fitur yang ingin dipelajari
              </p>
              <div className="flex flex-wrap gap-2">
                {TOUR_OPTIONS.map((option) => (
                  <AdminButton
                    key={option.id}
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setTourMenuOpen(false)
                      onStartTour(option.id)
                    }}
                  >
                    {option.label}
                  </AdminButton>
                ))}
              </div>
            </div>
          ) : null}

          {loading ? (
            <div className="flex items-center justify-center py-16 text-center text-[13px] text-[var(--ink-muted)]">
              <Loader2
                className="mr-2 size-4 animate-spin text-[var(--brand)]"
                aria-hidden="true"
              />
              <span>Memuat percakapan...</span>
            </div>
          ) : null}

          {/* Empty state: Greeting + maskot 72px + 2x2 suggestion grid */}
          {!loading && displayMessages.length === 0 && !closed ? (
            <div className="mx-auto flex min-h-[44dvh] flex-col items-center justify-center py-6 text-center sm:py-10">
              <div className="mb-7 flex flex-col items-center">
                <img
                  src="/icons/Maskot%20Camilan%20Daisuki%20Ceria.png"
                  alt="Daisuki AI"
                  className="mb-3 size-[72px] object-contain"
                />
                <h2 className="text-[22px] leading-[28px] font-bold tracking-tight text-[var(--ink)] sm:text-[24px] sm:leading-[32px]">
                  {getTimeGreeting()}, {displayPartnerName}
                </h2>
                <p className="mt-1 max-w-[46ch] text-[14px] leading-[20px] text-[var(--ink-muted)]">
                  Tanyakan sisa stok toko, rekap penjualan, atau status pesanan restock Anda.
                </p>
              </div>

              <div className="flex max-w-[540px] flex-wrap items-center justify-center gap-2">
                {MITRA_SUGGESTIONS.map((item) => (
                  <button
                    key={item.title}
                    type="button"
                    title={item.desc}
                    onClick={() => void send(item.prompt)}
                    className="inline-flex min-h-10 cursor-pointer items-center rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-[13px] leading-[18px] font-medium text-[var(--ink)] shadow-[var(--shadow-card)] transition-all duration-150 hover:border-[var(--ink-muted)]/40 hover:bg-[var(--surface-muted)] active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)]"
                  >
                    {item.title}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {/* Bubble percakapan */}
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
                className={`group flex w-full min-w-0 gap-2.5 ${
                  isUser ? 'justify-end' : 'justify-start'
                }`}
              >
                {!isUser ? (
                  <div className="mt-0.5 size-8 shrink-0 overflow-hidden rounded-full border border-[var(--border)] bg-[var(--surface)] p-0.5">
                    <img
                      src="/icons/Maskot%20Camilan%20Daisuki%20Ceria.png"
                      alt=""
                      className="size-full object-contain"
                    />
                  </div>
                ) : null}

                <div
                  className={`flex min-w-0 flex-col ${
                    isUser
                      ? 'max-w-[85%] items-end'
                      : `max-w-[85%] items-start ${item.visualization ? 'w-full' : ''}`
                  } ${isEditing ? 'w-full' : ''}`}
                >
                  {isEditing ? (
                    <div className="w-full rounded-[16px] border border-[var(--brand)] bg-[var(--surface)] p-3">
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
                        className="w-full resize-y rounded-[var(--r-control)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-[14px] leading-[20px] text-[var(--ink)] focus:border-[var(--brand)] focus:outline-none"
                      />
                      <div className="mt-2.5 flex items-center justify-end gap-2">
                        <AdminButton
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={cancelEditMessage}
                        >
                          Batal
                        </AdminButton>
                        <AdminButton
                          type="button"
                          variant="primary"
                          size="sm"
                          disabled={!editingText.trim() || !canRetryOrEdit}
                          onClick={() => submitEditedMessage(item)}
                        >
                          <RotateCcw className="size-3.5" aria-hidden="true" />
                          <span>Kirim ulang</span>
                        </AdminButton>
                      </div>
                    </div>
                  ) : (
                    <div
                      className={`relative min-w-0 w-full break-words rounded-[16px] px-4 py-3 text-[14px] leading-[20px] ${
                        isUser
                          ? item.failed
                            ? 'border border-[var(--danger)]/40 bg-[var(--ink)]/90 text-white'
                            : 'bg-[var(--ink)] text-white'
                          : 'border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]'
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
                            <AdminButton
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
                            </AdminButton>
                          ) : null}
                          {isAssistantErr && prevMsg?.author === 'mitra' && !closed ? (
                            <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-2.5">
                              <AdminButton
                                type="button"
                                variant="primary"
                                size="sm"
                                disabled={!canRetryOrEdit}
                                onClick={() => void send(prevMsg.text)}
                              >
                                <RotateCcw className="size-3.5" aria-hidden="true" />
                                <span>Kirim ulang</span>
                              </AdminButton>
                              <AdminButton
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={!canRetryOrEdit}
                                onClick={() => startEditMessage(prevMsg)}
                              >
                                <Pencil className="size-3.5" aria-hidden="true" />
                                <span>Edit prompt</span>
                              </AdminButton>
                            </div>
                          ) : null}
                        </>
                      )}

                      {item.time ? (
                        <div
                          className={`mt-1.5 flex items-center justify-end gap-2 text-[12px] leading-[16px] tabular-nums ${
                            isUser ? 'text-white/75' : 'text-[var(--ink-muted)]'
                          }`}
                        >
                          {item.failed ? (
                            <StatusBadge tone="danger">Gagal terkirim</StatusBadge>
                          ) : null}
                          <span>{item.time}</span>
                        </div>
                      ) : null}
                    </div>
                  )}

                  {isUser && !isEditing && !closed ? (
                    <div className="mt-1.5 flex flex-wrap items-center justify-end gap-1.5">
                      {item.failed && item.errorText ? (
                        <span className="mr-1 text-[12px] font-medium text-[var(--danger)]">
                          {item.errorText}
                        </span>
                      ) : null}
                      <button
                        type="button"
                        disabled={!canRetryOrEdit}
                        onClick={() => startEditMessage(item)}
                        aria-label="Edit prompt"
                        title="Edit prompt"
                        className="grid size-8 cursor-pointer place-items-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)] transition-colors hover:border-[var(--ink-muted)] hover:text-[var(--ink)] disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        <Pencil className="size-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={!canRetryOrEdit}
                        onClick={() => void send(item.text, item.failed ? item.id : undefined)}
                        aria-label="Kirim ulang prompt"
                        title="Kirim ulang"
                        className={`grid size-8 cursor-pointer place-items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                          hasFailedReply
                            ? 'bg-[var(--brand)] text-white hover:opacity-90'
                            : 'border border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)] hover:border-[var(--ink-muted)] hover:text-[var(--ink)]'
                        }`}
                      >
                        <RotateCcw className="size-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  ) : null}
                </div>
              </div>
            )
          })}

          {/* Loading indicator */}
          {busy ? (
            <div className="flex items-center gap-2.5">
              <div className="size-8 shrink-0 overflow-hidden rounded-full border border-[var(--border)] bg-[var(--surface)] p-0.5">
                <img
                  src="/icons/Maskot%20Camilan%20Daisuki%20Ceria.png"
                  alt=""
                  className="size-full object-contain"
                />
              </div>
              <div className="inline-flex items-center gap-2.5 rounded-[var(--r-pill)] border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-[13px] font-medium text-[var(--ink-muted)]">
                <Loader2 className="size-3.5 animate-spin text-[var(--brand)]" aria-hidden="true" />
                <span>{inflight?.statusText || 'Menyiapkan jawaban...'}</span>
              </div>
            </div>
          ) : null}

          {/* Ringkasan sesi */}
          {closed && summary ? (
            <div className="rounded-[var(--r-card)] border border-[var(--border)] bg-[var(--surface)] p-4">
              <div className="flex items-center gap-2 border-b border-[var(--border)] pb-2.5">
                <CheckCircle2 className="size-4 text-[var(--success)]" aria-hidden="true" />
                <h4 className="text-[14px] leading-[20px] font-semibold text-[var(--ink)]">
                  Ringkasan kesimpulan sesi
                </h4>
              </div>
              <p className="mt-2.5 whitespace-pre-wrap text-[13px] leading-[18px] text-[var(--ink)]">
                {summary}
              </p>
            </div>
          ) : null}
        </>
      }
      composerContent={
        <>
          {error ? (
            <p
              role="alert"
              className="mb-2 text-center text-[13px] font-medium text-[var(--danger)]"
            >
              {error}
            </p>
          ) : null}

          {closed ? (
            <div className="flex flex-col gap-3 rounded-[var(--r-card)] border border-[var(--border)] bg-[var(--surface)] p-4 sm:flex-row sm:items-center sm:justify-between">
              <span className="text-[13px] font-medium text-[var(--ink)]">
                Sesi ini telah diakhiri. Buka kembali sesi atau buat chat baru.
              </span>
              <AdminButton
                type="button"
                variant="outline"
                size="sm"
                onClick={() => active && void toggleSession(active)}
              >
                Buka kembali sesi ini
              </AdminButton>
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                void send()
              }}
              className="flex min-w-0 flex-col rounded-[20px] border border-[var(--border)] bg-[var(--surface)] p-3 transition-colors focus-within:border-[var(--brand)] focus-within:ring-[3px] focus-within:ring-[var(--brand-soft)]"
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
                className="max-h-36 min-h-[40px] w-full resize-none border-0 bg-transparent px-1.5 py-1 text-[14px] leading-[20px] text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
              />

              <div className="mt-2 flex items-center justify-between gap-2 select-none">
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <button
                    type="button"
                    onClick={onNewSession}
                    disabled={busy || Boolean(togglingSessionId)}
                    aria-label="Buat chat baru"
                    title="Chat baru"
                    className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] disabled:opacity-40 sm:hidden"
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
                  <span className="hidden text-[12px] text-[var(--ink-muted)] sm:inline">
                    Enter kirim · Shift+Enter baris baru
                  </span>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {draft.length > 0 ? (
                    <span
                      className={`text-[12px] tabular-nums ${
                        draft.length > 500
                          ? 'font-semibold text-[var(--warning)]'
                          : 'text-[var(--ink-muted)]'
                      }`}
                    >
                      {draft.length}/600
                    </span>
                  ) : null}
                  <button
                    type="submit"
                    disabled={
                      busy ||
                      Boolean(togglingSessionId) ||
                      quotaExhausted ||
                      !draft.trim()
                    }
                    aria-label="Kirim pesan"
                    className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-full bg-[var(--brand)] text-white transition-colors hover:opacity-90 disabled:cursor-not-allowed disabled:bg-[var(--surface-muted)] disabled:text-[var(--ink-muted)]"
                  >
                    {busy ? (
                      <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <ArrowUp className="size-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>
            </form>
          )}
        </>
      }
      modalContent={
        <AdminModal
          open={deleteTarget !== null}
          onOpenChange={(isOpen) => {
            if (!isOpen && !deleting) {
              setDeleteTarget(null)
              setDeleteError('')
            }
          }}
          title="Hapus sesi chat?"
          maxWidthClass="sm:max-w-md"
          footer={
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <AdminButton
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setDeleteTarget(null)}
                disabled={deleting}
                className="w-full sm:w-auto"
              >
                Batal
              </AdminButton>
              <AdminButton
                type="button"
                variant="danger-soft"
                size="sm"
                onClick={() => void confirmDelete()}
                disabled={deleting}
                className="w-full sm:w-auto"
              >
                {deleting ? (
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Trash2 className="size-3.5" aria-hidden="true" />
                )}
                <span>{deleting ? 'Menghapus...' : 'Ya, hapus'}</span>
              </AdminButton>
            </div>
          }
        >
          <p className="text-[14px] leading-[20px] text-[var(--ink-muted)]">
            Percakapan{' '}
            <strong className="font-semibold text-[var(--ink)]">
              &ldquo;{deleteTarget?.title || 'Percakapan'}&rdquo;
            </strong>{' '}
            beserta ringkasannya akan dihapus secara permanen dari riwayat Anda.
          </p>
          {deleteError ? (
            <p className="mt-2 text-[13px] font-medium text-[var(--danger)]">
              {deleteError}
            </p>
          ) : null}
        </AdminModal>
      }
    />
  )
}
