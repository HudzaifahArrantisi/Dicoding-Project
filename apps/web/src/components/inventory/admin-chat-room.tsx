import { useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  ArrowUp,
  Check,
  CheckCircle2,
  Copy,
  Inbox,
  Loader2,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { AdminButton, AdminModal, SkeletonChatRoom, adminInputClass } from '@/components/ui-admin'
import { chatQueryKeys } from '@/lib/cache/query-cache-policy'
import {
  askAdminAssistant,
  AssistantQuotaError,
  deleteAdminChatSession,
  endAdminAssistantSession,
  getAdminAiModels,
  getAdminAiStatus,
  getAdminChatQuota,
  getAdminChatSession,
  getAdminChatSessions,
  reopenAdminChatSession,
  type AssistantAiStatus,
  type AssistantQuotaStatus,
  type LlmModelCatalog,
  type MitraAssistantReply,
  type MitraChatHistoryItem,
  type MitraChatSession,
} from '@/lib/api/assistant'
import {
  getInflightChat,
  runInflightChat,
  subscribeInflightChat,
  subscribeInflightEvents,
  type InflightChatEntry,
} from '@/lib/chat-inflight-store'
import { ChatModelSelector } from '@/components/inventory/chat-model-selector'
import { ChatQuotaPill } from '@/components/inventory/chat-quota-bar'
import { AssistantMessageText } from '@/components/inventory/mitra-ai-assistant'
import { AiThinkingFeed } from '@/components/inventory/ai-thinking-feed'
import { SessionSummaryCard } from '@/components/inventory/session-summary-card'
import type { QuickNavAction } from '@/components/inventory/chat-tools'

type Message = {
  id: string
  author: 'admin' | 'assistant'
  text: string
  time?: string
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

const ADMIN_SUGGESTIONS = [
  {
    title: 'Ready stock gudang pusat',
    desc: 'Cek sisa fisik 4 produk resmi di gudang pusat',
    prompt: 'Berapa jumlah ready stock 4 produk di gudang pusat saat ini?',
  },
  {
    title: 'Cabang kritis dan belum lapor',
    desc: 'Lihat mitra dengan stok kritis atau laporan lewat 24 jam',
    prompt: 'Tolong tampilkan daftar cabang mitra yang stoknya kritis atau belum lapor/update stok fisik hari ini.',
  },
  {
    title: 'Pesanan menunggu persetujuan',
    desc: 'Pantau antrean restock yang perlu disetujui admin',
    prompt: 'Berapa pesanan restock yang sedang berstatus menunggu persetujuan admin?',
  },
  {
    title: 'Rekap jaringan ke PDF',
    desc: 'Susun ringkasan inventaris seluruh cabang siap unduh',
    prompt: 'Buatkan rangkuman status kesehatan inventaris seluruh jaringan cabang dalam 1 mminggu ini saja dan jadikan file PDF.',
  },
]

export function AdminChatRoom({
  sessionId,
  onSelectSession,
  onSessionStarted,
  onNewSession,
  onQuickNav,
}: {
  sessionId: string | null
  onSelectSession: (id: string) => void
  onSessionStarted?: (id: string) => void
  onNewSession: () => void
  onQuickNav?: (action: QuickNavAction) => void
}) {
  const queryClient = useQueryClient()
  const initialCachedSessions = queryClient.getQueryData<MitraChatSession[]>(
    chatQueryKeys.sessions('admin'),
  )
  const initialCachedDetail = sessionId
    ? queryClient.getQueryData<{ messages: Message[]; summary: string | null }>(
        chatQueryKeys.sessionDetail('admin', sessionId),
      )
    : undefined
  const [sessions, setSessions] = useState<MitraChatSession[]>(
    () => initialCachedSessions ?? [],
  )
  const [messages, setMessages] = useState<Message[]>(
    () => initialCachedDetail?.messages ?? [],
  )
  const [summary, setSummary] = useState<string | null>(
    () => initialCachedDetail?.summary ?? null,
  )
  const [draft, setDraft] = useState('')
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null)
  const [editingText, setEditingText] = useState('')
  const [copiedPromptId, setCopiedPromptId] = useState<string | null>(null)
  const copyResetTimerRef = useRef<number | null>(null)

  async function copyPrompt(item: Message) {
    try {
      await navigator.clipboard.writeText(item.text)
    } catch {
      try {
        const textarea = document.createElement('textarea')
        textarea.value = item.text
        textarea.style.position = 'fixed'
        textarea.style.opacity = '0'
        document.body.appendChild(textarea)
        textarea.select()
        document.execCommand('copy')
        document.body.removeChild(textarea)
      } catch {
        return
      }
    }
    setCopiedPromptId(item.id)
    if (copyResetTimerRef.current) window.clearTimeout(copyResetTimerRef.current)
    copyResetTimerRef.current = window.setTimeout(() => {
      setCopiedPromptId((current) => (current === item.id ? null : current))
    }, 1800)
  }
  const [inflight, setInflight] = useState<InflightChatEntry | null>(() => getInflightChat('admin', sessionId))
  const [ending, setEnding] = useState(false)
  const [loading, setLoading] = useState(() => Boolean(sessionId && !initialCachedDetail))
  const [error, setError] = useState('')
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState(true)
  const [sessionSearch, setSessionSearch] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<MitraChatSession | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const [togglingSessionId, setTogglingSessionId] = useState<string | null>(null)
  const [sessionActionError, setSessionActionError] = useState('')
  const [quota, setQuota] = useState<AssistantQuotaStatus | null>(
    () => queryClient.getQueryData<AssistantQuotaStatus>(chatQueryKeys.quota('admin')) ?? null,
  )
  const [aiStatus, setAiStatus] = useState<AssistantAiStatus | null>(
    () => queryClient.getQueryData<AssistantAiStatus>(chatQueryKeys.aiStatus('admin')) ?? null,
  )
  const [modelCatalog, setModelCatalog] = useState<LlmModelCatalog | null>(
    () => queryClient.getQueryData<LlmModelCatalog>(chatQueryKeys.aiModels('admin')) ?? null,
  )
  const [loadingCatalog, setLoadingCatalog] = useState(false)
  const [modelChoice, setModelChoice] = useState<string>(() => {
    try {
      return window.localStorage.getItem('daisuki_ai_model_choice') || 'auto:default'
    } catch {
      return 'auto:default'
    }
  })

  async function refreshModelCatalog(force = false) {
    if (!force && queryClient.getQueryData<LlmModelCatalog>(chatQueryKeys.aiModels('admin'))) {
      return
    }
    setLoadingCatalog(true)
    try {
      const latest = await getAdminAiModels(force)
      setModelCatalog(latest)
      queryClient.setQueryData(chatQueryKeys.aiModels('admin'), latest)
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
  }

  const feedRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const activeSessionIdRef = useRef<string | null>(sessionId)
  activeSessionIdRef.current = sessionId
  const sessionCacheRef = useRef(new Map<string, { messages: Message[]; summary: string | null }>())
  const sessionsLoadedRef = useRef(Boolean(initialCachedSessions))
  const justCreatedSessionIdRef = useRef<string | null>(null)
  const busy = Boolean(inflight)

  const active = sessionId ? sessions.find((item) => item.session_id === sessionId) : undefined
  const closed = active?.is_closed ?? false
  const quotaExhausted = Boolean(
    quota &&
      quota.remaining <= 0 &&
      quota.reset_at &&
      new Date(quota.reset_at).getTime() > Date.now(),
  )

  async function refreshAiStatus(force = false) {
    try {
      const latest = await getAdminAiStatus(force)
      setAiStatus(latest)
      queryClient.setQueryData(chatQueryKeys.aiStatus('admin'), latest)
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
      const latest = await getAdminChatQuota()
      setQuota(latest)
      queryClient.setQueryData(chatQueryKeys.quota('admin'), latest)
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
      const list = await getAdminChatSessions()
      setSessions(list)
      queryClient.setQueryData(chatQueryKeys.sessions('admin'), list)
    } catch {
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
      feedRef.current?.scrollTo({ top: 0 })
      if (!sessionsLoadedRef.current) {
        void Promise.all([getAdminChatSessions(), getAdminChatQuota()])
          .then(([list, latestQuota]) => {
            if (cancelled) return
            sessionsLoadedRef.current = true
            setSessions(list)
            setQuota(latestQuota)
            queryClient.setQueryData(chatQueryKeys.sessions('admin'), list)
            queryClient.setQueryData(chatQueryKeys.quota('admin'), latestQuota)
          })
          .catch(() => {})
      } else if (!queryClient.getQueryData(chatQueryKeys.quota('admin'))) {
        void refreshQuota()
      }
      return () => {
        cancelled = true
      }
    }

    const cached =
      sessionCacheRef.current.get(sessionId) ??
      queryClient.getQueryData<{ messages: Message[]; summary: string | null }>(
        chatQueryKeys.sessionDetail('admin', sessionId),
      )
    if (cached) {
      sessionCacheRef.current.set(sessionId, cached)
      setMessages(cached.messages)
      setSummary(cached.summary)
      setLoading(false)
      setError('')
      return () => {
        cancelled = true
      }
    }
    setLoading(true)
    setMessages([])
    setSummary(null)
    setError('')
    feedRef.current?.scrollTo({ top: 0 })

    const sessionsPromise = sessionsLoadedRef.current
      ? Promise.resolve<MitraChatSession[] | null>(null)
      : getAdminChatSessions().then((list) => {
          sessionsLoadedRef.current = true
          queryClient.setQueryData(chatQueryKeys.sessions('admin'), list)
          return list
        })

    void Promise.all([sessionsPromise, getAdminChatSession(sessionId)])
      .then(([list, history]) => {
        if (cancelled) return
        if (list) setSessions(list)
        const nextMessages: Message[] = history.data.flatMap((item: MitraChatHistoryItem) => [
          {
            id: `${item.id}-user`,
            author: 'admin' as const,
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
            time: new Date(item.created_at).toLocaleTimeString('id-ID', {
              hour: '2-digit',
              minute: '2-digit',
            }),
          },
        ])
        const detail = { messages: nextMessages, summary: history.summary }
        sessionCacheRef.current.set(sessionId, detail)
        queryClient.setQueryData(chatQueryKeys.sessionDetail('admin', sessionId), detail)
        setMessages(nextMessages)
        setSummary(history.summary)
        if (history.quota) {
          setQuota(history.quota)
          queryClient.setQueryData(chatQueryKeys.quota('admin'), history.quota)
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
    setInflight(getInflightChat('admin', sessionId))
    return subscribeInflightChat(() => {
      setInflight(getInflightChat('admin', sessionId))
    })
  }, [sessionId])

  useEffect(() => {
    return subscribeInflightEvents((event) => {
      if (event.scope !== 'admin') return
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
                (item.author === 'admin' && item.text === event.userMessage.text),
            )
            const base = hasUserMessage
              ? current
              : [
                  ...current,
                  {
                    id: event.userMessage.id,
                    author: 'admin' as const,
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
                time: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }),
              },
            ]
            const nextDetail = { messages: next, summary }
        sessionCacheRef.current.set(event.sessionId, nextDetail)
        queryClient.setQueryData(chatQueryKeys.sessionDetail('admin', event.sessionId), nextDetail)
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
              author: 'admin' as const,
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
        (item.author === 'admin' &&
          item.text === inflight.userMessage.text &&
          messages[messages.length - 1]?.id === item.id),
    )
    if (alreadyPresent) return messages
    return [
      ...messages,
      {
        id: inflight.userMessage.id,
        author: 'admin' as const,
        text: inflight.userMessage.text,
        time: inflight.userMessage.time,
      },
    ]
  }, [messages, inflight])

  useEffect(() => {
    feedRef.current?.scrollTo({ top: feedRef.current.scrollHeight, behavior: 'smooth' })
  }, [busy, ending, displayMessages.length])

  async function send(textToSend?: string, reuseMessageId?: string) {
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

    const targetId = reuseMessageId ?? crypto.randomUUID()
    const nowTime = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })

    setMessages((current) => {
      if (reuseMessageId) {
        const idx = current.findIndex((item) => item.id === reuseMessageId)
        if (idx >= 0) {
          const updated: Message = {
            ...current[idx],
            text: message,
            time: nowTime,
            failed: false,
            errorText: undefined,
          }
          const next = current.slice()
          next[idx] = updated
          // Hapus balasan asisten lama tepat setelah prompt ini agar digantikan oleh hasil kirim ulang
          if (next[idx + 1]?.author === 'assistant') {
            next.splice(idx + 1, 1)
          }
          return next
        }
      }
      return [
        ...current,
        { id: targetId, author: 'admin', text: message, time: nowTime },
      ]
    })

    void runInflightChat({
      scope: 'admin',
      sessionId: requestSessionId,
      userMessage: { id: targetId, text: message, time: nowTime },
      execute: (onStatus) => askAdminAssistant(message, requestSessionId, modelChoice, onStatus),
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
    void send(trimmed, item.id)
  }

  async function closeSession() {
    if (!sessionId || busy || ending || closed || togglingSessionId) return
    setEnding(true)
    setError('')
    try {
      await endAdminAssistantSession(sessionId)
      const [list, history] = await Promise.all([
        getAdminChatSessions(),
        getAdminChatSession(sessionId),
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
      busy ||
      ending ||
      deleting ||
      togglingSessionId ||
      (item.is_closed && item.message_count === 0)
    )
      return
    setTogglingSessionId(item.session_id)
    setSessionActionError('')
    try {
      if (item.is_closed) {
        await reopenAdminChatSession(item.session_id)
      } else {
        await endAdminAssistantSession(item.session_id)
      }
      const list = await getAdminChatSessions()
      setSessions(list)
      if (item.session_id === sessionId) {
        const history = await getAdminChatSession(sessionId)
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
    if (!deleteTarget || deleting || busy || ending || togglingSessionId) return
    const deletedId = deleteTarget.session_id
    setDeleting(true)
    setDeleteError('')
    try {
      await deleteAdminChatSession(deletedId)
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
      ? sessions.filter((item) => (item.title || 'Percakapan Analitik').toLowerCase().includes(q))
      : sessions
    const remainingPct = quota
      ? typeof quota.remaining_percent === 'number'
        ? Math.max(0, Math.min(100, Math.round(quota.remaining_percent)))
        : Math.max(0, Math.round((quota.remaining / Math.max(1, quota.limit)) * 100))
      : null

    return (
      <div className="flex h-full flex-col bg-[var(--surface)] lg:bg-[var(--surface-muted)]">
        {/* Header Drawer */}
        <div className="flex min-h-16 items-center justify-between gap-2 border-b border-[var(--border)] px-3.5 py-3">
          <div className="flex min-w-0 items-center gap-2">
            {isMobile ? (
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                aria-label="Tutup sidebar"
                className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-[var(--r-control)] text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-[var(--brand)]"
              >
                <X className="size-5" aria-hidden="true" />
              </button>
            ) : null}
            <h2 className="truncate text-[15px] font-semibold text-[var(--ink)]">
              Riwayat chat
            </h2>
          </div>
          {!isMobile ? (
            <button
              type="button"
              onClick={() => setDesktopSidebarOpen(false)}
              aria-label="Sembunyikan sidebar riwayat chat"
              className="grid size-9 cursor-pointer place-items-center rounded-[var(--r-control)] text-[var(--ink-muted)] hover:bg-[var(--surface)] hover:text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-[var(--brand)]"
            >
              <PanelLeftClose className="size-4" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        {/* Input Cari Riwayat + Tombol Buat Baru */}
        <div className="space-y-2.5 p-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--ink-muted)]" aria-hidden="true" />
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
            variant="outline"
            size="md"
            onClick={() => {
              if (isMobile) setSidebarOpen(false)
              onNewSession()
            }}
            className="w-full"
          >
            <Plus className="size-4 shrink-0" aria-hidden="true" />
            <span>Buat chat baru</span>
          </AdminButton>
        </div>

        {/* Label Seksi */}
        <div className="px-4 pt-1 pb-1.5 text-xs font-semibold text-[var(--ink-muted)]">
          Percakapan ({visibleSessions.length})
        </div>

        {/* Daftar Sesi */}
        <nav
          aria-label="Daftar sesi chat admin"
          className="admin-scroll-thin min-h-0 flex-1 space-y-1 overflow-y-auto px-2.5 pb-4"
        >
          {sessionActionError ? (
            <div className="mx-1 mb-2 rounded-[var(--r-control)] bg-[var(--danger-soft)] p-2.5 text-xs font-medium text-[var(--danger)]">
              {sessionActionError}
            </div>
          ) : null}

          {visibleSessions.length === 0 ? (
            <div className="px-3 py-8 text-center text-xs text-[var(--ink-muted)]">
              <Inbox className="mx-auto mb-2 size-7 text-[var(--ink-muted)]/60" aria-hidden="true" />
              <p>{q ? 'Tidak ada percakapan cocok.' : 'Belum ada sesi percakapan.'}</p>
            </div>
          ) : null}

          {visibleSessions.map((item) => {
            const isCurrent = item.session_id === sessionId
            return (
              <div
                key={item.session_id}
                className={`group relative flex items-center gap-1 rounded-[var(--r-control)] px-1 transition-colors duration-150 ${
                  isCurrent
                    ? 'bg-[var(--brand-soft)]'
                    : 'hover:bg-[var(--surface)]/80'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    if (isMobile) setSidebarOpen(false)
                    onSelectSession(item.session_id)
                  }}
                  aria-current={isCurrent ? 'page' : undefined}
                  className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-[var(--r-control)] px-2 py-2 text-left sm:min-h-10"
                >
                  <span
                    className={`size-1.5 shrink-0 rounded-full ${
                      item.is_closed
                        ? 'bg-[var(--ink-muted)]/50'
                        : 'bg-[var(--success)]'
                    }`}
                    aria-hidden="true"
                  />
                  <span
                    className={`block min-w-0 flex-1 truncate text-[13px] ${
                      isCurrent
                        ? 'font-semibold text-[var(--brand)]'
                        : 'font-medium text-[var(--ink-muted)] group-hover:text-[var(--ink)]'
                    }`}
                  >
                    {item.title || 'Percakapan analitik'}
                  </span>
                </button>

                <div className="flex shrink-0 items-center opacity-75 transition-opacity group-hover:opacity-100">
                  <button
                    type="button"
                    onClick={() => void toggleSession(item)}
                    disabled={
                      deleting ||
                      busy ||
                      ending ||
                      Boolean(togglingSessionId) ||
                      (item.is_closed && item.message_count === 0)
                    }
                    title={
                      item.is_closed && item.message_count === 0
                        ? 'Sesi lama tanpa riwayat'
                        : item.is_closed
                          ? 'Buka kembali sesi'
                          : 'Tutup sesi'
                    }
                    className="grid min-h-11 min-w-11 cursor-pointer place-items-center rounded-[var(--r-control)] text-xs font-medium text-[var(--ink-muted)] hover:bg-[var(--surface)] hover:text-[var(--ink)] disabled:opacity-30 sm:min-h-9 sm:min-w-9"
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
                    disabled={deleting || busy || ending || Boolean(togglingSessionId)}
                    aria-label={`Hapus sesi ${item.title || 'Percakapan analitik'}`}
                    title="Hapus sesi ini"
                    className="grid min-h-11 min-w-11 cursor-pointer place-items-center rounded-[var(--r-control)] text-[var(--ink-muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] disabled:opacity-30 sm:min-h-9 sm:min-w-9"
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            )
          })}
        </nav>

        {/* Footer Akun Drawer */}
        <div className="flex items-center justify-between gap-2 border-t border-[var(--border)] px-3.5 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="grid size-8 shrink-0 place-items-center rounded-[var(--r-control)] bg-[var(--ink)] text-xs font-bold text-white">
              A
            </span>
            <div className="min-w-0">
              <p className="truncate text-[13px] font-semibold text-[var(--ink)]">Admin Pusat</p>
              {remainingPct !== null ? (
                <p className="text-xs tabular-nums text-[var(--ink-muted)]">Sisa kuota {remainingPct}%</p>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    )
  }

  return (
    <section
      aria-label="Ruang Chat AI Admin Daisuki Pusat"
      className="flex min-h-0 w-full flex-1 overflow-hidden bg-[var(--bg)]"
    >
      {/* Mobile Drawer Backdrop */}
      <div
        aria-hidden="true"
        onClick={() => setSidebarOpen(false)}
        className={`fixed inset-0 z-40 bg-[var(--ink)]/40 backdrop-blur-xs transition-opacity duration-200 lg:hidden ${
          sidebarOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
      />

      {/* Mobile Drawer */}
      <aside
        id="admin-chat-history-drawer-mobile"
        aria-label="Riwayat Chat Admin Mobile"
        aria-hidden={!sidebarOpen}
        inert={!sidebarOpen}
        className={`fixed inset-y-0 left-0 z-50 flex w-[min(86vw,320px)] flex-col border-r border-[var(--border)] bg-[var(--surface)] pb-[env(safe-area-inset-bottom)] shadow-xl transition-transform duration-200 ease-out lg:hidden ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {renderSessionList(true)}
      </aside>

      {/* Desktop History Sidebar */}
      <aside
        id="admin-chat-history-sidebar-desktop"
        aria-label="Riwayat Chat Admin Desktop"
        aria-hidden={!desktopSidebarOpen}
        inert={!desktopSidebarOpen}
        className={`hidden lg:flex flex-col shrink-0 border-r border-[var(--border)] bg-[var(--surface-muted)] transition-[width,opacity] duration-200 ease-out overflow-hidden ${
          desktopSidebarOpen ? 'w-72 opacity-100' : 'w-0 opacity-0 border-r-0 pointer-events-none'
        }`}
      >
        <div className="flex h-full w-72 shrink-0 flex-col">
          {renderSessionList(false)}
        </div>
      </aside>

      {/* Main Admin Conversation Feed */}
      <div className="flex min-w-0 flex-1 flex-col bg-[var(--bg)]">
        {/* Topbar Desktop & Tablet (>=640px); di mobile (<640px) dihilangkan agar tidak ada navbar atas */}
        <header className="hidden min-h-16 items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--surface)] px-4 py-3 sm:flex sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Buka riwayat chat"
              className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-[var(--r-control)] text-[var(--ink)] hover:bg-[var(--surface-muted)] focus-visible:outline-2 focus-visible:outline-[var(--brand)] lg:hidden"
            >
              <Menu className="size-5" aria-hidden="true" />
            </button>
            {!desktopSidebarOpen ? (
              <button
                type="button"
                onClick={() => setDesktopSidebarOpen(true)}
                aria-label="Buka riwayat chat"
                className="hidden size-10 shrink-0 cursor-pointer place-items-center rounded-[var(--r-control)] text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-[var(--brand)] lg:grid"
              >
                <PanelLeftOpen className="size-4" aria-hidden="true" />
              </button>
            ) : null}

            <div className="min-w-0">
              <h1 className="truncate text-lg leading-6 font-bold text-[var(--ink)] sm:text-xl sm:leading-7">
                Pusat Analisis Admin
              </h1>
              <p className="truncate text-xs leading-4 text-[var(--ink-muted)]">
                {closed ? 'Sesi diarsipkan' : 'Gudang pusat dan seluruh cabang'}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <ChatQuotaPill
              quota={quota}
              accountLabel="Kuota chat Admin"
              onCooldownExpired={() => void refreshQuota()}
            />
            {closed ? (
              <AdminButton
                variant="outline"
                size="sm"
                onClick={() => active && void toggleSession(active)}
                disabled={busy || Boolean(togglingSessionId)}
              >
                <RefreshCw className="size-4" aria-hidden="true" />
                <span>Buka sesi</span>
              </AdminButton>
            ) : (
              <AdminButton
                variant="outline"
                size="sm"
                onClick={() => void closeSession()}
                disabled={busy || ending || closed || messages.length === 0}
              >
                {ending ? (
                  <>
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    <span>Meringkas...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="size-4" aria-hidden="true" />
                    <span>Selesaikan sesi</span>
                  </>
                )}
              </AdminButton>
            )}
          </div>
        </header>

        {/* Kontrol mengambang minimal khusus mobile (<640px) tanpa top navbar */}
        <div className="flex items-center justify-between gap-2 px-3 pt-2.5 pb-1 sm:hidden">
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            aria-label="Buka riwayat chat"
            className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 text-[12px] font-semibold text-[var(--ink)] shadow-[var(--shadow-card)] hover:bg-[var(--surface-muted)]"
          >
            <Menu className="size-4" aria-hidden="true" />
            <span>Riwayat</span>
          </button>

          <div className="flex shrink-0 items-center gap-2">
            <ChatQuotaPill
              quota={quota}
              accountLabel="Kuota chat Admin"
              onCooldownExpired={() => void refreshQuota()}
            />
            {closed ? (
              <button
                type="button"
                onClick={() => active && void toggleSession(active)}
                disabled={busy || Boolean(togglingSessionId)}
                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 text-[12px] font-semibold text-[var(--ink)] shadow-[var(--shadow-card)] disabled:opacity-40"
              >
                <RefreshCw className="size-3.5" aria-hidden="true" />
                <span>Buka sesi</span>
              </button>
            ) : messages.length > 0 ? (
              <button
                type="button"
                onClick={() => void closeSession()}
                disabled={busy || ending || closed}
                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 text-[12px] font-semibold text-[var(--ink)] shadow-[var(--shadow-card)] disabled:opacity-40"
              >
                {ending ? (
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="size-3.5 text-[var(--success)]" aria-hidden="true" />
                )}
                <span>{ending ? 'Meringkas...' : 'Selesai'}</span>
              </button>
            ) : null}
          </div>
        </div>

        {/* Feed Percakapan (max-width 720px center) */}
        <div
          ref={feedRef}
          className="admin-scroll-thin min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto"
          aria-live="polite"
        >
          <div className="mx-auto min-h-full w-full max-w-[720px] space-y-5 px-4 py-6 sm:px-6 sm:py-8">
            {loading ? (
              <SkeletonChatRoom label="Memuat percakapan..." />
            ) : null}

            {/* State Sesi Kosong */}
            {!loading && displayMessages.length === 0 && !closed ? (
              <div className="flex min-h-[44dvh] flex-col items-center justify-center py-6 text-center sm:min-h-[50vh] sm:py-10">
                <div className="mb-7 flex flex-col items-center">
                  <img
                    src="/icons/Maskot%20Camilan%20Daisuki%20Ceria.png"
                    alt="Daisuki AI"
                    className="mb-3 size-16 object-contain sm:size-20"
                  />
                  <h2 className="text-2xl leading-8 font-bold tracking-tight text-[var(--ink)]">
                    {getTimeGreeting()}, Admin
                  </h2>
                  <p className="mt-1.5 text-sm text-[var(--ink-muted)]">
                    Pilih topik di bawah atau tulis pertanyaan analitik Anda.
                  </p>
                </div>

                <div className="flex max-w-[540px] flex-wrap items-center justify-center gap-2">
                  {ADMIN_SUGGESTIONS.map((item) => (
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

            {/* Bubble Percakapan */}
            {displayMessages.map((item, idx) => {
              const isUser = item.author === 'admin'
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
                    <div className="mt-0.5 size-8 shrink-0 overflow-hidden rounded-full border border-[var(--border)] bg-[var(--surface)] p-1">
                      <img src="/icons/Maskot%20Camilan%20Daisuki%20Ceria.png" alt="" className="size-full object-contain" />
                    </div>
                  ) : null}

                  <div
                    className={`flex min-w-0 flex-col ${
                      isUser ? 'max-w-[85%] items-end' : 'max-w-[85%] items-start'
                    } ${isEditing ? 'w-full' : ''}`}
                  >
                    {isEditing ? (
                      <div className="w-full rounded-[var(--r-card)] border border-[var(--brand)] bg-[var(--surface)] p-3 shadow-[var(--shadow-card)]">
                        <label htmlFor={`edit-admin-msg-${item.id}`} className="sr-only">
                          Edit prompt
                        </label>
                        <textarea
                          id={`edit-admin-msg-${item.id}`}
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
                          className="w-full resize-y rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm leading-6 text-[var(--ink)] focus:border-[var(--brand)] focus:outline-none"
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
                        className={`relative min-w-0 w-full break-words rounded-[var(--r-card)] px-4 py-3 text-sm leading-6 ${
                          isUser
                            ? item.failed
                              ? 'border border-[var(--danger)]/50 bg-[var(--ink)]/90 text-white'
                              : 'bg-[var(--ink)] text-white'
                            : 'border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] shadow-[var(--shadow-card)]'
                        }`}
                      >
                        {isUser ? (
                          <p className="whitespace-pre-wrap break-words">{item.text}</p>
                        ) : (
                          <>
                            <AssistantMessageText text={item.text} onQuickNav={onQuickNav} />
                            {isAssistantErr && prevMsg?.author === 'admin' && !closed ? (
                              <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-2.5">
                                <button
                                  type="button"
                                  disabled={!canRetryOrEdit}
                                  onClick={() => void send(prevMsg.text, prevMsg.id)}
                                  className="inline-flex min-h-8 items-center gap-1.5 rounded-full bg-[var(--ink)] px-3 text-xs font-semibold text-white hover:bg-[var(--ink)]/90 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
                                >
                                  <RotateCcw className="size-3.5" aria-hidden="true" />
                                  <span>Kirim ulang</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={!canRetryOrEdit}
                                  onClick={() => startEditMessage(prevMsg)}
                                  className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-muted)] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
                                >
                                  <Pencil className="size-3.5" aria-hidden="true" />
                                  <span>Edit prompt</span>
                                </button>
                              </div>
                            ) : null}
                          </>
                        )}

                        {item.time ? (
                          <div
                            className={`mt-1.5 flex items-center justify-end gap-2 text-xs tabular-nums ${
                              isUser ? 'text-white/75' : 'text-[var(--ink-muted)]'
                            }`}
                          >
                            {item.failed ? (
                              <span className="text-[11px] font-medium text-white/70">
                                Belum terkirim
                              </span>
                            ) : null}
                            <span>{item.time}</span>
                          </div>
                        ) : null}
                      </div>
                    )}

                    {isUser && !isEditing ? (
                      <div className="mt-1.5 flex flex-wrap items-center justify-end gap-1.5">
                        {!closed && item.failed && item.errorText ? (
                          <span className="mr-1 text-[11.5px] text-[var(--ink-muted)]">
                            {item.errorText}
                          </span>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => void copyPrompt(item)}
                          aria-label="Salin prompt"
                          title={copiedPromptId === item.id ? 'Disalin' : 'Salin prompt'}
                          className={`grid size-8 place-items-center rounded-full border transition-colors cursor-pointer ${
                            copiedPromptId === item.id
                              ? 'border-[var(--success)]/40 bg-[var(--success-soft)] text-[var(--success)]'
                              : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)] hover:border-[var(--ink)]/30 hover:text-[var(--ink)]'
                          }`}
                        >
                          {copiedPromptId === item.id ? (
                            <Check className="size-3.5" aria-hidden="true" />
                          ) : (
                            <Copy className="size-3.5" aria-hidden="true" />
                          )}
                        </button>
                        {!closed ? (
                          <>
                            <button
                              type="button"
                              disabled={!canRetryOrEdit}
                              onClick={() => startEditMessage(item)}
                              aria-label="Edit prompt"
                              title="Edit prompt"
                              className="grid size-8 place-items-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)] transition-colors hover:border-[var(--ink)]/30 hover:text-[var(--ink)] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
                            >
                              <Pencil className="size-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              disabled={!canRetryOrEdit}
                              onClick={() => void send(item.text, item.id)}
                              aria-label="Kirim ulang prompt"
                              title="Kirim ulang"
                              className={`grid size-8 place-items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer ${
                                hasFailedReply
                                  ? 'bg-[var(--ink)] text-white hover:opacity-85'
                                  : 'border border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)] hover:border-[var(--ink)]/30 hover:text-[var(--ink)]'
                              }`}
                            >
                              <RotateCcw className="size-3.5" aria-hidden="true" />
                            </button>
                          </>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </div>
              )
            })}

            {/* Loading Indicator Asisten realtime step-by-step */}
            {busy ? (
              <AiThinkingFeed
                steps={inflight?.steps ?? []}
                statusText={inflight?.statusText ?? null}
                startedAt={inflight?.startedAt ?? Date.now()}
              />
            ) : null}

            {/* Summary Box Jika Sesi Selesai */}
            {closed && summary ? (
              <SessionSummaryCard title="Ringkasan kesimpulan sesi admin" summary={summary} />
            ) : null}
          </div>
        </div>

        {/* Footer Composer (max-width 720px center, safe-area padding) */}
        <footer className="bg-[var(--bg)] px-4 pt-2 pb-[calc(12px+env(safe-area-inset-bottom))] sm:px-6">
          {error &&
          !displayMessages.some(
            (item) => item.failed && item.errorText === error,
          ) ? (
            <div className="mx-auto mb-2 flex max-w-[720px] justify-center">
              <p
                role="alert"
                className="inline-flex items-center rounded-full border border-[var(--border)] bg-[var(--surface)] px-3.5 py-1 text-center text-[12px] font-medium text-[var(--ink-muted)]"
              >
                {error}
              </p>
            </div>
          ) : null}

          {closed ? (
            <div className="mx-auto flex max-w-[720px] flex-col gap-2.5 rounded-[20px] border border-[var(--border)] bg-[var(--surface)] p-4 text-[13px] text-[var(--ink-muted)] shadow-[var(--shadow-card)] sm:flex-row sm:items-center sm:justify-between">
              <span className="text-[var(--ink)]">Sesi ini telah diakhiri. Buka kembali sesi atau buat chat baru.</span>
              <AdminButton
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
              className="mx-auto flex max-w-[720px] min-w-0 flex-col rounded-[20px] border border-[var(--border)] bg-[var(--surface)] p-3 shadow-[var(--shadow-card)] transition-colors duration-150 focus-within:border-[var(--brand)] focus-within:ring-[3px] focus-within:ring-[var(--brand-soft)]"
            >
              <label htmlFor="admin-chat-draft" className="sr-only">
                Tulis pertanyaan analitik untuk Asisten Admin
              </label>
              <textarea
                id="admin-chat-draft"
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
                className="max-h-36 min-h-11 w-full resize-none border-0 bg-transparent px-1 py-1.5 text-sm leading-6 text-[var(--ink)] placeholder:text-[var(--ink-muted)] outline-none focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
              />

              <div className="mt-2 flex items-center justify-between gap-2 select-none">
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <button
                    type="button"
                    onClick={onNewSession}
                    disabled={busy || Boolean(togglingSessionId)}
                    aria-label="Buat chat baru"
                    title="Chat baru"
                    className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-[var(--r-control)] text-[var(--ink-muted)] transition-colors hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] disabled:opacity-40 sm:hidden"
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
                  <span className="hidden shrink-0 text-xs text-[var(--ink-muted)] sm:inline">
                    Enter kirim · Shift+Enter baris baru
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-2.5">
                  {draft.length > 0 ? (
                    <span
                      className={`text-xs tabular-nums transition-colors duration-150 ${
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
                    disabled={busy || Boolean(togglingSessionId) || quotaExhausted || !draft.trim()}
                    aria-label="Kirim pesan"
                    className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-full bg-[var(--brand)] text-white transition-opacity duration-150 hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)] disabled:cursor-not-allowed disabled:bg-[var(--surface-muted)] disabled:text-[var(--ink-muted)] sm:size-10"
                  >
                    {busy ? (
                      <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <ArrowUp className="size-5 sm:size-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>
            </form>
          )}
        </footer>
      </div>

      {/* Modal Hapus Sesi */}
      <AdminModal
        open={deleteTarget !== null}
        onOpenChange={(isOpen) => {
          if (!isOpen && !deleting) {
            setDeleteTarget(null)
            setDeleteError('')
          }
        }}
        title="Hapus sesi chat admin?"
        description={`Percakapan "${deleteTarget?.title || 'Percakapan analitik'}" beserta ringkasannya akan dihapus permanen.`}
        maxWidthClass="sm:max-w-md"
        footer={
          <>
            <AdminButton
              variant="outline"
              size="md"
              onClick={() => setDeleteTarget(null)}
              disabled={deleting}
            >
              Batal
            </AdminButton>
            <AdminButton
              variant="danger-soft"
              size="md"
              onClick={() => void confirmDelete()}
              disabled={deleting}
            >
              {deleting ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <Trash2 className="size-4" aria-hidden="true" />
              )}
              <span>{deleting ? 'Menghapus...' : 'Ya, hapus'}</span>
            </AdminButton>
          </>
        }
      >
        {deleteError ? (
          <p className="rounded-[var(--r-control)] bg-[var(--danger-soft)] p-3 text-xs font-medium text-[var(--danger)]">
            {deleteError}
          </p>
        ) : (
          <p className="text-sm text-[var(--ink-muted)]">
            Riwayat percakapan yang dihapus tidak dapat dikembalikan.
          </p>
        )}
      </AdminModal>
    </section>
  )
}
