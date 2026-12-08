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
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react'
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
import { ChatQuotaBar } from '@/components/inventory/chat-quota-bar'
import { AssistantMessageText } from '@/components/inventory/mitra-ai-assistant'
import type { QuickNavAction } from '@/components/inventory/chat-tools'

type Message = { id: string; author: 'admin' | 'assistant'; text: string; time?: string }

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
  const [sessions, setSessions] = useState<MitraChatSession[]>([])
  const [messages, setMessages] = useState<Message[]>([])
  const [summary, setSummary] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [inflight, setInflight] = useState<InflightChatEntry | null>(() => getInflightChat('admin', sessionId))
  const [ending, setEnding] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState(true)
  const [sessionSearch, setSessionSearch] = useState('')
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
      const latest = await getAdminAiModels(force)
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
  const busy = Boolean(inflight)

  const active = sessionId ? sessions.find((item) => item.session_id === sessionId) : undefined
  const closed = active?.is_closed ?? false
  const quotaExhausted = Boolean(
    quota &&
      quota.remaining <= 0 &&
      quota.reset_at &&
      new Date(quota.reset_at).getTime() > Date.now(),
  )

  async function refreshAiStatus(force = false, choiceOverride?: string) {
    const activeChoice = choiceOverride ?? modelChoice
    try {
      const latest = await getAdminAiStatus(force, activeChoice)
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
      const latest = await getAdminChatQuota()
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
      const list = await getAdminChatSessions()
      setSessions(list)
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
    feedRef.current?.scrollTo({ top: 0 })

    const sessionsPromise = sessionsLoadedRef.current
      ? Promise.resolve<MitraChatSession[] | null>(null)
      : getAdminChatSessions().then((list) => {
          sessionsLoadedRef.current = true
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
      { id: optimisticId, author: 'admin', text: message, time: nowTime },
    ])

    void runInflightChat({
      scope: 'admin',
      sessionId: requestSessionId,
      userMessage: { id: optimisticId, text: message, time: nowTime },
      execute: (onStatus) => askAdminAssistant(message, requestSessionId, modelChoice, onStatus),
    }).catch(() => {
      // Error ditangani terpusat di subscribeInflightEvents agar tetap aman saat komponen unmount
    })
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
            className="mitra-press flex min-h-11 w-full items-center justify-center gap-2 rounded-full border border-[var(--mitra-line)] bg-[var(--mitra-surface)] px-4 py-2 text-xs font-semibold text-[var(--mitra-ink)] transition-colors hover:border-[var(--mitra-brand-soft)] hover:bg-[var(--mitra-surface-2)] cursor-pointer"
          >
            <Plus className="size-4 shrink-0" />
            <span>Buat chat baru</span>
          </button>
        </div>

        {/* Label Seksi */}
        <div className="mitra-eyebrow px-4 pt-1 pb-1.5 !text-[11px]">
          Percakapan ({visibleSessions.length})
        </div>

        {/* Daftar Sesi (1 Baris Bersih Tanpa Kartu Bertumpuk) */}
        <nav
          aria-label="Daftar sesi chat admin"
          className="mitra-scroll-thin min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2 pb-4"
        >
          {sessionActionError ? (
            <div className="mx-2 mb-2 rounded-[14px] bg-[var(--mitra-brand-soft)] p-2.5 text-xs font-medium text-[var(--mitra-brand-deep)]">
              {sessionActionError}
            </div>
          ) : null}

          {visibleSessions.length === 0 ? (
            <div className="px-3 py-8 text-center text-xs text-[var(--mitra-ink-muted)]">
              <Inbox className="mx-auto mb-2 size-7 text-[var(--mitra-ink-muted)]/50" />
              <p>{q ? 'Tidak ada percakapan cocok.' : 'Belum ada sesi percakapan.'}</p>
            </div>
          ) : null}

          {visibleSessions.map((item) => {
            const isCurrent = item.session_id === sessionId
            return (
              <div
                key={item.session_id}
                className={`group relative flex items-center gap-1 rounded-[14px] px-1 transition-colors ${
                  isCurrent
                    ? 'border border-[var(--mitra-line)] bg-[var(--mitra-surface)]'
                    : 'border border-transparent hover:bg-[var(--mitra-surface)]/80'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    if (isMobile) setSidebarOpen(false)
                    onSelectSession(item.session_id)
                  }}
                  aria-current={isCurrent ? 'page' : undefined}
                  className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2 py-2 text-left cursor-pointer"
                >
                  <span
                    className={`size-1.5 shrink-0 rounded-full ${
                      item.is_closed
                        ? 'bg-[var(--mitra-ink-muted)]/50'
                        : 'bg-[var(--mitra-status-ok-dot)]'
                    }`}
                    aria-hidden="true"
                  />
                  <span
                    className={`block min-w-0 flex-1 truncate text-sm lg:text-xs ${
                      isCurrent
                        ? 'font-bold text-[var(--mitra-ink)]'
                        : 'font-medium text-[var(--mitra-ink-muted)] group-hover:text-[var(--mitra-ink)]'
                    }`}
                  >
                    {item.title || 'Percakapan Analitik'}
                  </span>
                </button>

                {/* Sesi Toggle & Hapus Actions */}
                <div className="flex shrink-0 items-center opacity-70 group-hover:opacity-100 transition-opacity">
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
                    className="grid min-h-11 min-w-11 place-items-center rounded-lg text-[11px] font-semibold text-[var(--mitra-ink-muted)] hover:bg-[var(--mitra-surface-2)] hover:text-[var(--mitra-ink)] disabled:opacity-30 cursor-pointer"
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
                    disabled={deleting || busy || ending || Boolean(togglingSessionId)}
                    title="Hapus sesi ini"
                    className="grid min-h-11 min-w-11 place-items-center rounded-lg text-[var(--mitra-ink-muted)] hover:bg-[var(--mitra-brand-soft)] hover:text-[var(--mitra-brand-deep)] disabled:opacity-30 cursor-pointer"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              </div>
            )
          })}
        </nav>

        {/* Footer Akun Drawer */}
        <div className="flex items-center justify-between gap-2 border-t border-[var(--mitra-line)] px-3.5 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-[var(--mitra-ink)] font-display text-xs font-bold text-white">
              A
            </span>
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-[var(--mitra-ink)]">Admin Pusat</p>
              {remainingPct !== null ? (
                <p className="text-[11px] tabular-nums text-[var(--mitra-ink-muted)]">Sisa kuota {remainingPct}%</p>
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
      className="flex min-h-0 w-full flex-1 overflow-hidden bg-[var(--mitra-bg-app)]"
    >
      {/* Mobile Drawer Backdrop with Smooth Fade */}
      <div
        aria-hidden="true"
        onClick={() => setSidebarOpen(false)}
        className={`fixed inset-0 z-40 bg-[var(--mitra-ink)]/40 backdrop-blur-xs transition-opacity duration-300 lg:hidden ${
          sidebarOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
      />

      {/* Mobile Drawer with Smooth Slide */}
      <aside
        id="admin-chat-history-drawer-mobile"
        aria-label="Riwayat Chat Admin Mobile"
        aria-hidden={!sidebarOpen}
        inert={!sidebarOpen}
        className={`fixed inset-y-0 left-0 z-50 flex w-[min(86vw,320px)] flex-col border-r border-[var(--mitra-line)] bg-[var(--mitra-surface-2)] pb-[env(safe-area-inset-bottom)] shadow-[var(--mitra-shadow-float)] transition-transform duration-300 ease-out lg:hidden ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {renderSessionList(true)}
      </aside>

      {/* Desktop Sidebar with Smooth Width/Opacity Transition */}
      <aside
        id="admin-chat-history-sidebar-desktop"
        aria-label="Riwayat Chat Admin Desktop"
        aria-hidden={!desktopSidebarOpen}
        inert={!desktopSidebarOpen}
        className={`hidden lg:flex flex-col shrink-0 border-r border-[var(--mitra-line)] bg-[var(--mitra-surface-2)]/70 transition-[width,opacity] duration-300 ease-in-out overflow-hidden ${
          desktopSidebarOpen ? 'w-72 opacity-100' : 'w-0 opacity-0 border-r-0 pointer-events-none'
        }`}
      >
        <div className="w-72 flex flex-col h-full shrink-0">
          {renderSessionList(false)}
        </div>
      </aside>

      {/* Main Admin Conversation Feed */}
      <div className="flex min-w-0 flex-1 flex-col bg-[var(--mitra-bg-app)]">
        {/* Header Ruang Chat */}
        <header className="flex min-h-14 items-center justify-between gap-2 border-b border-[var(--mitra-line)] bg-[var(--mitra-surface)] px-3 py-2 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Buka riwayat chat"
              className="grid size-11 shrink-0 place-items-center rounded-full text-[var(--mitra-ink)] hover:bg-[var(--mitra-surface-2)] cursor-pointer lg:hidden"
            >
              <Menu className="size-5" />
            </button>
            {!desktopSidebarOpen ? (
              <button
                type="button"
                onClick={() => setDesktopSidebarOpen(true)}
                aria-label="Buka riwayat chat"
                className="hidden size-10 shrink-0 place-items-center rounded-full text-[var(--mitra-ink-muted)] hover:bg-[var(--mitra-surface-2)] hover:text-[var(--mitra-ink)] cursor-pointer lg:grid"
              >
                <PanelLeftOpen className="size-4" />
              </button>
            ) : null}

            <div className="hidden min-w-0 sm:block">
              <h1 className="truncate font-display text-sm font-bold text-[var(--mitra-ink)] sm:text-base">
                Pusat Analisis Admin
              </h1>
              <p className="truncate text-[11px] text-[var(--mitra-ink-muted)]">
                {closed ? 'Sesi diarsipkan' : 'Gudang pusat dan seluruh cabang'}
              </p>
            </div>
          </div>

          {/* Action Header (1 Baris Ringkas) */}
          <div className="flex shrink-0 items-center gap-1">
            {closed ? (
              <button
                type="button"
                onClick={() => active && void toggleSession(active)}
                disabled={busy || Boolean(togglingSessionId)}
                className="mitra-press inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border border-[var(--mitra-line)] bg-[var(--mitra-surface)] px-3.5 text-xs font-semibold text-[var(--mitra-ink)] hover:bg-[var(--mitra-surface-2)] transition-colors cursor-pointer"
              >
                <RefreshCw className="size-3.5" />
                <span className="whitespace-nowrap">Buka</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void closeSession()}
                disabled={busy || ending || closed || messages.length === 0}
                className="mitra-press inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border border-[var(--mitra-line)] bg-[var(--mitra-surface)] px-3.5 text-xs font-semibold text-[var(--mitra-ink-muted)] hover:bg-[var(--mitra-surface-2)] hover:text-[var(--mitra-ink)] disabled:opacity-40 transition-colors cursor-pointer"
              >
                {ending ? (
                  <>
                    <Loader2 className="size-3.5 animate-spin" />
                    <span className="whitespace-nowrap">Meringkas...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="size-3.5" />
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
          accountLabel="Akun Admin"
          onCooldownExpired={() => void refreshQuota()}
        />

        {/* Feed Percakapan */}
        <div
          ref={feedRef}
          className="mitra-scroll-thin min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto"
          aria-live="polite"
        >
          <div className="mx-auto min-h-full w-full max-w-4xl space-y-5 px-3 py-5 sm:px-6 sm:py-7">
          {loading ? (
            <div className="flex h-full items-center justify-center py-16 text-center text-xs text-[var(--mitra-ink-muted)]">
              <Loader2 className="mr-2 size-4 animate-spin text-[var(--mitra-brand)]" />
              <span>Tunggu Sebentar...</span>
            </div>
          ) : null}

          {/* State Sesi Kosong Admin */}
          {!loading && displayMessages.length === 0 && !closed ? (
            <div className="mx-auto flex min-h-[46dvh] max-w-2xl flex-col items-center justify-center py-6 text-center sm:min-h-[52vh] sm:py-12">
              <div className="mb-7 flex flex-col items-center">
                <img
                  src="/icons/Maskot%20Camilan%20Daisuki%20Ceria.png"
                  alt="Daisuki AI"
                  className="mb-3 size-16 object-contain sm:size-20"
                />
                <h2 className="font-display text-2xl font-bold tracking-tight text-[var(--mitra-ink)] sm:text-3xl">
                  {getTimeGreeting()}, Admin
                </h2>
              </div>

              <div className="grid w-full grid-cols-1 gap-2.5 sm:grid-cols-2">
                {ADMIN_SUGGESTIONS.map((item) => (
                  <button
                    key={item.title}
                    type="button"
                    onClick={() => void send(item.prompt)}
                    className="mitra-lift mitra-press flex min-h-16 flex-col items-start justify-center rounded-[20px] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] px-4 py-3.5 text-left shadow-[var(--mitra-shadow-card)] hover:border-[var(--mitra-brand-soft)] cursor-pointer"
                  >
                    <span className="font-display text-sm font-semibold text-[var(--mitra-ink)]">
                      {item.title}
                    </span>
                    <span className="mt-0.5 line-clamp-2 text-xs text-[var(--mitra-ink-muted)]">
                      {item.desc}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {/* Bubble Percakapan */}
          {displayMessages.map((item) => {
            const isUser = item.author === 'admin'
            return (
              <div
                key={item.id}
                className={`flex w-full min-w-0 max-w-3xl gap-2.5 ${
                  isUser ? 'ml-auto justify-end' : 'mr-auto justify-start'
                }`}
              >
                {!isUser ? (
                  <div className="mt-0.5 size-8 shrink-0 overflow-hidden rounded-full border border-[var(--mitra-line)] bg-[var(--mitra-surface)] p-1">
                    <img src="/icons/Maskot%20Camilan%20Daisuki%20Ceria.png" alt="" className="size-full object-contain" />
                  </div>
                ) : null}

                <div
                  className={`relative min-w-0 max-w-[calc(100%-2.75rem)] break-words rounded-[20px] px-4 py-3 text-sm leading-relaxed sm:max-w-[85%] ${
                    isUser
                      ? 'rounded-tr-xs bg-[var(--mitra-brand)] text-white'
                      : 'rounded-tl-xs border border-[var(--mitra-line)] bg-[var(--mitra-surface)] text-[var(--mitra-ink)] shadow-[var(--mitra-shadow-card)]'
                  }`}
                >
                  {isUser ? (
                    <p className="whitespace-pre-wrap break-words">{item.text}</p>
                  ) : (
                    <AssistantMessageText text={item.text} onQuickNav={onQuickNav} />
                  )}

                  {item.time ? (
                    <div
                      className={`mt-1.5 text-right text-[11px] tabular-nums ${
                        isUser ? 'text-white/75' : 'text-[var(--mitra-ink-muted)]'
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
              <div className="size-8 shrink-0 overflow-hidden rounded-full border border-[var(--mitra-line)] bg-[var(--mitra-surface)] p-1">
                <img src="/icons/Maskot%20Camilan%20Daisuki%20Ceria.png" alt="" className="size-full object-contain" />
              </div>
              <div className="flex items-center gap-2 rounded-[16px] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] px-3.5 py-2.5 text-xs text-[var(--mitra-ink-muted)]">
                <Loader2 className="size-3.5 animate-spin text-[var(--mitra-brand)]" />
                <span>{inflight?.statusText || 'Menganalisis data jaringan & menyusun jawaban...'}</span>
              </div>
            </div>
          ) : null}

          {/* Summary Box Jika Sesi Selesai */}
          {closed && summary ? (
            <div className="mx-auto my-4 max-w-2xl overflow-hidden rounded-[20px] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] p-4 shadow-[var(--mitra-shadow-card)]">
              <div className="flex items-center gap-2 border-b border-[var(--mitra-line)] pb-2">
                <CheckCircle2 className="size-4 text-[var(--mitra-status-ok-fg)]" />
                <h4 className="font-display text-xs font-bold text-[var(--mitra-ink)]">
                  Ringkasan Kesimpulan Sesi Admin
                </h4>
              </div>
              <p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-[var(--mitra-ink-muted)]">
                {summary}
              </p>
            </div>
          ) : null}
          </div>
        </div>

        {/* Footer Input Area */}
        <footer className="bg-[var(--mitra-bg-app)] px-3 pb-3 pt-1 sm:px-6 sm:pb-5">
          {error ? (
            <p role="alert" className="mb-2 text-center text-xs font-medium text-[var(--mitra-brand-deep)]">
              {error}
            </p>
          ) : null}

          {closed ? (
            <div className="mx-auto flex max-w-3xl flex-col gap-2 rounded-[20px] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] p-3.5 text-xs text-[var(--mitra-ink-muted)] shadow-[var(--mitra-shadow-card)] sm:flex-row sm:items-center sm:justify-between sm:px-4">
              <span className="text-[var(--mitra-ink)]">Sesi ini telah diakhiri. Buka kembali sesi atau buat chat baru.</span>
              <button
                type="button"
                onClick={() => active && void toggleSession(active)}
                className="mitra-press inline-flex min-h-11 items-center justify-center rounded-full border border-[var(--mitra-line)] bg-[var(--mitra-surface)] px-4 py-1.5 font-semibold text-[var(--mitra-ink)] transition-colors hover:bg-[var(--mitra-surface-2)] cursor-pointer sm:self-auto"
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
              className="mx-auto flex max-w-3xl min-w-0 flex-col rounded-[24px] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] p-2.5 shadow-[var(--mitra-shadow-card)] transition-colors focus-within:border-[var(--mitra-brand)]"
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
                className="max-h-36 min-h-11 w-full resize-none bg-transparent px-3 py-2 text-base leading-relaxed text-[var(--mitra-ink)] placeholder:text-[var(--mitra-ink-muted)] focus:outline-hidden disabled:cursor-not-allowed disabled:opacity-60 sm:text-sm"
              />

              <div className="mt-1 flex items-center justify-between gap-2 px-1 select-none">
                <div className="mitra-model-ghost flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2.5">
                  <button
                    type="button"
                    onClick={onNewSession}
                    disabled={busy || Boolean(togglingSessionId)}
                    aria-label="Buat chat baru"
                    title="Chat baru"
                    className="grid size-11 shrink-0 place-items-center rounded-full text-[var(--mitra-ink-muted)] transition-colors hover:bg-[var(--mitra-surface-2)] hover:text-[var(--mitra-ink)] active:scale-95 disabled:opacity-40 cursor-pointer sm:hidden"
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
                  <span className="hidden shrink-0 text-[11px] text-[var(--mitra-ink-muted)] md:inline">
                    <kbd className="rounded border border-[var(--mitra-line)] bg-[var(--mitra-surface-2)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--mitra-ink)]">Enter ↵</kbd> kirim · <kbd className="rounded border border-[var(--mitra-line)] bg-[var(--mitra-surface-2)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--mitra-ink)]">Shift+Enter</kbd> baris baru
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {draft.length > 0 ? (
                    <span className={`text-[11px] tabular-nums transition-colors duration-150 ${draft.length > 500 ? 'font-semibold text-[var(--mitra-status-warn-fg)]' : 'text-[var(--mitra-ink-muted)]'}`}>
                      {draft.length}/600
                    </span>
                  ) : null}
                  <button
                    type="submit"
                    disabled={busy || Boolean(togglingSessionId) || quotaExhausted || !draft.trim()}
                    aria-label="Kirim pesan"
                    className="mitra-press grid size-11 shrink-0 place-items-center rounded-full bg-[var(--mitra-brand)] text-white transition-colors hover:bg-[var(--mitra-brand-deep)] disabled:cursor-not-allowed disabled:bg-[var(--mitra-surface-2)] disabled:text-[var(--mitra-ink-muted)] cursor-pointer sm:size-10"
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
          <Dialog.Overlay className="fixed inset-0 z-50 bg-[var(--mitra-ink)]/40 backdrop-blur-xs" />
          <Dialog.Content className="admin-modal fixed left-1/2 top-1/2 z-50 w-[min(92vw,420px)] -translate-x-1/2 -translate-y-1/2 rounded-[var(--mitra-radius-modal)] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] p-6 shadow-[var(--mitra-shadow-float)] focus:outline-hidden">
            <Dialog.Title className="font-display text-base font-bold text-[var(--mitra-ink)]">
              Hapus Sesi Chat Admin?
            </Dialog.Title>
            <Dialog.Description className="mt-2 text-xs leading-relaxed text-[var(--mitra-ink-muted)]">
              Percakapan <strong className="text-[var(--mitra-ink)]">"{deleteTarget?.title || 'Percakapan Analitik'}"</strong> beserta ringkasannya akan dihapus secara permanen dari riwayat Anda.
            </Dialog.Description>
            {deleteError ? <p className="mt-2 text-xs font-medium text-[var(--mitra-brand-deep)]">{deleteError}</p> : null}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                disabled={deleting}
                className="mitra-press min-h-11 rounded-full border border-[var(--mitra-line)] bg-[var(--mitra-surface)] px-4 text-xs font-semibold text-[var(--mitra-ink)] hover:bg-[var(--mitra-surface-2)] cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => void confirmDelete()}
                disabled={deleting}
                className="mitra-press inline-flex min-h-11 items-center gap-1.5 rounded-full border border-[var(--mitra-brand)]/20 bg-[var(--mitra-brand-soft)] px-4 text-xs font-semibold text-[var(--mitra-brand-deep)] hover:bg-[var(--mitra-brand)]/15 cursor-pointer"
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
