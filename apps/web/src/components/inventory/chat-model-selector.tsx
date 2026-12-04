import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  Cloud,
  Cpu,
  Globe,
  Layers,
  Loader2,
  RefreshCw,
  Search,
  Server,
  Shuffle,
  Sparkles,
} from 'lucide-react'
import type {
  LlmModelCatalog,
  LlmModelOption,
  LlmProviderCatalogGroup,
  TunnelHealthStatus,
} from '@/lib/api/assistant'

const FALLBACK_CATALOG: LlmModelCatalog = {
  modes: [
    {
      id: 'auto:default',
      label: 'Default Model',
      description: 'Model utama Daisuki dengan failover otomatis.',
      mode: 'default',
      group: 'mode',
    },
    {
      id: 'auto:round_robin',
      label: 'Round-Robin',
      description: 'Bergantian antar semua provider & model aktif.',
      mode: 'round_robin',
      group: 'mode',
    },
    {
      id: 'auto:orchestrator',
      label: 'Orchestrator',
      description: 'Tahap 1 AI Planner lalu tahap 2 AI Executor.',
      mode: 'orchestrator',
      group: 'mode',
    },
  ],
  providers: [
    {
      id: 'tunnel',
      group: 'daisuki',
      name: 'Daisuki AI',
      description: 'Server lokal via Tunnel',
      available: true,
      models: [
        {
          id: 'model:tunnel:cmc/stealth/glyph-cluster:free',
          label: 'glyph-cluster:free',
          description: 'cmc/stealth/glyph-cluster:free',
          mode: 'model',
          provider: 'tunnel',
          model: 'cmc/stealth/glyph-cluster:free',
          group: 'daisuki',
        },
      ],
    },
    {
      id: 'cloudflare_ai',
      group: 'cloudflare',
      name: 'Cloudflare AI',
      description: 'Workers AI Free',
      available: true,
      models: [
        {
          id: 'model:cloudflare_ai:@cf/meta/llama-3.3-70b-instruct-fp8-fast',
          label: 'llama-3.3-70b-instruct-fp8-fast',
          description: 'Meta Llama 3.3 70B FP8',
          mode: 'model',
          provider: 'cloudflare_ai',
          model: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
          group: 'cloudflare',
        },
        {
          id: 'model:cloudflare_ai:@cf/meta/llama-4-scout-17b-16e-instruct',
          label: 'llama-4-scout-17b-16e-instruct',
          description: 'Meta Llama 4 Scout 17B',
          mode: 'model',
          provider: 'cloudflare_ai',
          model: '@cf/meta/llama-4-scout-17b-16e-instruct',
          group: 'cloudflare',
        },
        {
          id: 'model:cloudflare_ai:@cf/aisingapore/gemma-sea-lion-v4-27b-it',
          label: 'gemma-sea-lion-v4-27b-it',
          description: 'Gemma SEA-LION 27B',
          mode: 'model',
          provider: 'cloudflare_ai',
          model: '@cf/aisingapore/gemma-sea-lion-v4-27b-it',
          group: 'cloudflare',
        },
        {
          id: 'model:cloudflare_ai:@cf/meta/llama-3.1-8b-instruct',
          label: 'llama-3.1-8b-instruct',
          description: 'Meta Llama 3.1 8B',
          mode: 'model',
          provider: 'cloudflare_ai',
          model: '@cf/meta/llama-3.1-8b-instruct',
          group: 'cloudflare',
        },
        {
          id: 'model:cloudflare_ai:@cf/meta/llama-3.2-3b-instruct',
          label: 'llama-3.2-3b-instruct',
          description: 'Meta Llama 3.2 3B',
          mode: 'model',
          provider: 'cloudflare_ai',
          model: '@cf/meta/llama-3.2-3b-instruct',
          group: 'cloudflare',
        },
        {
          id: 'model:cloudflare_ai:@cf/qwen/qwen2.5-coder-32b-instruct',
          label: 'qwen2.5-coder-32b-instruct',
          description: 'Qwen 2.5 32B',
          mode: 'model',
          provider: 'cloudflare_ai',
          model: '@cf/qwen/qwen2.5-coder-32b-instruct',
          group: 'cloudflare',
        },
      ],
    },
    {
      id: 'openrouter',
      group: 'openrouter',
      name: 'OpenRouter',
      description: 'Model :free OpenRouter',
      available: true,
      models: [
        {
          id: 'model:openrouter:~recursive/flint-latest:free',
          label: 'flint-latest:free',
          description: '~recursive/flint-latest:free',
          mode: 'model',
          provider: 'openrouter',
          model: '~recursive/flint-latest:free',
          group: 'openrouter',
        },
        {
          id: 'model:openrouter:openrouter/free',
          label: 'openrouter/free',
          description: 'Router gratis otomatis OpenRouter',
          mode: 'model',
          provider: 'openrouter',
          model: 'openrouter/free',
          group: 'openrouter',
        },
      ],
    },
  ],
  fetched_at: '',
}

const SHORT_MODE_META: Record<string, { title: string; tag: string } | undefined> = {
  'auto:default': { title: 'Default', tag: 'Utama' },
  'auto:round_robin': { title: 'Round-Robin', tag: 'Bergantian' },
  'auto:orchestrator': { title: 'Orchestrator', tag: 'Plan + Exec' },
}

const SHORT_PROVIDER_NAME: Record<LlmProviderCatalogGroup['id'], string> = {
  tunnel: 'Daisuki AI',
  cloudflare_ai: 'Cloudflare AI',
  openrouter: 'OpenRouter',
}

function compactLabel(option: LlmModelOption): string {
  if (option.id === 'auto:default') return 'Default'
  if (option.id === 'auto:round_robin') return 'Round-Robin'
  if (option.id === 'auto:orchestrator') return 'Orchestrator'
  if (option.group === 'daisuki') {
    const short = option.model?.split('/').pop() ?? option.label
    return `Daisuki · ${short}`
  }
  if (option.group === 'openrouter') {
    const short = option.model?.split('/').pop() ?? option.label
    return `OpenRouter · ${short}`
  }
  const short = option.model?.split('/').pop()?.replace(/-instruct.*$/, '') ?? option.label
  return `CF AI · ${short}`
}

function shortModelDisplay(option: LlmModelOption): string {
  if (option.group === 'cloudflare') {
    return (option.model?.split('/').pop() ?? option.label).replace(/-instruct$/, '')
  }
  if (option.group === 'daisuki') {
    return option.model?.split('/').pop() ?? option.label
  }
  return option.label.replace(/\s*\(free\)\s*$/i, '')
}

function ModeIcon({ mode }: { mode: LlmModelOption['mode'] }) {
  if (mode === 'default') return <Sparkles className="size-3.5 shrink-0 text-ink-700" aria-hidden="true" />
  if (mode === 'orchestrator') return <Layers className="size-3.5 shrink-0 text-ink-700" aria-hidden="true" />
  if (mode === 'round_robin') return <Shuffle className="size-3.5 shrink-0 text-ink-700" aria-hidden="true" />
  return <Cpu className="size-3.5 shrink-0 text-ink-600" aria-hidden="true" />
}

function ProviderIcon({ id }: { id: LlmProviderCatalogGroup['id'] }) {
  if (id === 'cloudflare_ai') return <Cloud className="size-3.5 shrink-0 text-ink-700" aria-hidden="true" />
  if (id === 'openrouter') return <Globe className="size-3.5 shrink-0 text-ink-700" aria-hidden="true" />
  return <Server className="size-3.5 shrink-0 text-ink-700" aria-hidden="true" />
}

export function ChatModelSelector({
  value,
  onChange,
  catalog,
  tunnelStatus,
  loadingCatalog = false,
  onRefreshCatalog,
  disabled = false,
  align = 'left',
}: {
  value: string
  onChange: (nextId: string) => void
  catalog?: LlmModelCatalog | null
  tunnelStatus?: TunnelHealthStatus | null
  loadingCatalog?: boolean
  onRefreshCatalog?: () => void
  disabled?: boolean
  align?: 'left' | 'right'
}) {
  const [open, setOpen] = useState(false)
  const [activeProviderId, setActiveProviderId] = useState<LlmProviderCatalogGroup['id'] | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const containerRef = useRef<HTMLDivElement>(null)

  const resolvedCatalog = catalog ?? FALLBACK_CATALOG
  const allOptions = useMemo(
    () => [
      ...resolvedCatalog.modes,
      ...resolvedCatalog.providers.flatMap((provider) => provider.models),
    ],
    [resolvedCatalog],
  )

  const selected = useMemo(
    () => allOptions.find((opt) => opt.id === value) ?? resolvedCatalog.modes[0],
    [allOptions, resolvedCatalog.modes, value],
  )

  const activeProvider = useMemo(
    () => resolvedCatalog.providers.find((p) => p.id === activeProviderId) ?? null,
    [resolvedCatalog.providers, activeProviderId],
  )

  const filteredModels = useMemo(() => {
    if (!activeProvider) return []
    const q = searchQuery.trim().toLowerCase()
    if (!q) return activeProvider.models
    return activeProvider.models.filter(
      (m) =>
        m.label.toLowerCase().includes(q) ||
        (m.model?.toLowerCase().includes(q) ?? false),
    )
  }, [activeProvider, searchQuery])

  useEffect(() => {
    if (!open) {
      setActiveProviderId(null)
      setSearchQuery('')
      return
    }
    const onPointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('mousedown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('mousedown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  function handleSelectProvider(id: LlmProviderCatalogGroup['id']) {
    setSearchQuery('')
    setActiveProviderId((prev) => (prev === id ? null : id))
  }

  return (
    <div ref={containerRef} className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={selected.description}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-paper px-2.5 py-1 text-xs font-medium text-ink-800 transition-colors hover:bg-ink-100/70 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-8"
      >
        {selected.provider ? <ProviderIcon id={selected.provider} /> : <ModeIcon mode={selected.mode} />}
        <span className="max-w-[175px] truncate sm:max-w-[220px]">{compactLabel(selected)}</span>
        <ChevronDown
          className={`size-3.5 shrink-0 text-ink-500 transition-transform ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label="Pilih mode dan model AI"
          className={`absolute bottom-full z-40 mb-2 flex overflow-hidden rounded-xl border border-line bg-surface shadow-xl ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          {/* Panel Kiri: Mode + Daftar Provider (Ringkas & Bersih) */}
          <div
            className={`w-[min(86vw,224px)] shrink-0 p-1.5 ${
              activeProvider ? 'hidden sm:block sm:border-r sm:border-line' : 'block'
            }`}
          >
            <div className="flex items-center justify-between px-2 py-1">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-muted">
                Mode
              </span>
              {onRefreshCatalog ? (
                <button
                  type="button"
                  onClick={onRefreshCatalog}
                  disabled={loadingCatalog}
                  aria-label="Segarkan daftar model"
                  title="Segarkan daftar model"
                  className="grid size-6 place-items-center rounded text-ink-500 hover:bg-paper hover:text-ink-900 disabled:opacity-50"
                >
                  {loadingCatalog ? (
                    <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                  ) : (
                    <RefreshCw className="size-3" aria-hidden="true" />
                  )}
                </button>
              ) : null}
            </div>

            <div className="space-y-0.5">
              {resolvedCatalog.modes.map((opt) => {
                const isSelected = opt.id === selected.id
                const meta = SHORT_MODE_META[opt.id]
                return (
                  <button
                    key={opt.id}
                    type="button"
                    title={opt.description}
                    onClick={() => {
                      onChange(opt.id)
                      setOpen(false)
                    }}
                    className={`flex min-h-10 w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition-colors sm:min-h-8 ${
                      isSelected ? 'bg-ink-900/6 font-semibold text-ink-950' : 'text-ink-800 hover:bg-paper'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <ModeIcon mode={opt.mode} />
                      <span className="truncate text-xs">{meta?.title ?? opt.label}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5">
                      {meta?.tag ? (
                        <span className="text-[10px] font-normal text-muted">{meta.tag}</span>
                      ) : null}
                      {isSelected ? <Check className="size-3.5 text-ok-fg" aria-hidden="true" /> : null}
                    </span>
                  </button>
                )
              })}
            </div>

            <div className="my-1.5 border-t border-line" />

            <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted">
              Model
            </div>

            <div className="space-y-0.5">
              {resolvedCatalog.providers.map((provider) => {
                const isActive = activeProviderId === provider.id
                const hasSelectedChild = provider.models.some((m) => m.id === selected.id)
                const isTunnel = provider.id === 'tunnel'
                const tunnelDotClass = !tunnelStatus
                  ? 'bg-zinc-400'
                  : tunnelStatus.active
                    ? 'bg-[var(--color-ok)]'
                    : 'bg-[var(--color-crit)]'
                return (
                  <button
                    key={provider.id}
                    type="button"
                    onClick={() => handleSelectProvider(provider.id)}
                    aria-expanded={isActive}
                    title={isTunnel && tunnelStatus ? tunnelStatus.message : provider.description}
                    className={`flex min-h-10 w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition-colors sm:min-h-8 ${
                      isActive
                        ? 'bg-ink-900 text-white'
                        : hasSelectedChild
                          ? 'bg-ink-900/6 font-semibold text-ink-950'
                          : 'text-ink-800 hover:bg-paper'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span className={isActive ? '[&_svg]:text-white' : ''}>
                        <ProviderIcon id={provider.id} />
                      </span>
                      <span className="truncate text-xs font-medium">
                        {SHORT_PROVIDER_NAME[provider.id]}
                      </span>
                      {isTunnel ? (
                        <span
                          className={`size-1.5 shrink-0 rounded-full ${tunnelDotClass}`}
                          aria-label={tunnelStatus?.active ? 'Tunnel aktif' : 'Tunnel offline'}
                        />
                      ) : null}
                    </span>
                    <span className="flex shrink-0 items-center gap-1">
                      {isTunnel && tunnelStatus ? (
                        <span
                          className={`text-[10px] font-medium ${
                            isActive
                              ? 'text-white/80'
                              : tunnelStatus.active
                                ? 'text-[var(--color-ok-fg)]'
                                : 'text-[var(--color-crit-fg)]'
                          }`}
                        >
                          {tunnelStatus.active ? 'Aktif' : 'Offline'}
                        </span>
                      ) : (
                        <span
                          className={`text-[10px] tabular-nums ${
                            isActive ? 'text-white/75' : 'text-muted'
                          }`}
                        >
                          {provider.models.length}
                        </span>
                      )}
                      <ChevronRight
                        className={`size-3.5 ${isActive ? 'text-white' : 'text-ink-400'}`}
                        aria-hidden="true"
                      />
                    </span>
                  </button>
                )
              })}
            </div>
          </div>

          {/* Panel Kanan (Ke Samping): Detail Model Provider Terpilih */}
          {activeProvider ? (
            <div className="flex w-[min(86vw,268px)] max-h-[320px] flex-col p-1.5">
              <div className="flex items-center justify-between gap-1.5 px-1.5 pb-1.5">
                <div className="flex min-w-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setActiveProviderId(null)}
                    aria-label="Kembali ke daftar provider"
                    className="grid size-7 shrink-0 place-items-center rounded-md text-ink-600 hover:bg-paper sm:hidden"
                  >
                    <ArrowLeft className="size-3.5" aria-hidden="true" />
                  </button>
                  <ProviderIcon id={activeProvider.id} />
                  <span className="truncate text-xs font-semibold text-ink-950">
                    {SHORT_PROVIDER_NAME[activeProvider.id]}
                  </span>
                </div>
                {activeProvider.id === 'tunnel' && tunnelStatus ? (
                  <span
                    className={`inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                      tunnelStatus.active
                        ? 'bg-[var(--color-ok-bg)] text-[var(--color-ok-fg)]'
                        : 'bg-[var(--color-crit-bg)] text-[var(--color-crit-fg)]'
                    }`}
                  >
                    <span
                      className={`size-1.5 rounded-full ${
                        tunnelStatus.active ? 'bg-[var(--color-ok)]' : 'bg-[var(--color-crit)]'
                      }`}
                      aria-hidden="true"
                    />
                    {tunnelStatus.active
                      ? `Aktif${typeof tunnelStatus.latency_ms === 'number' && tunnelStatus.latency_ms > 0 ? ` · ${tunnelStatus.latency_ms}ms` : ''}`
                      : 'Offline'}
                  </span>
                ) : (
                  <span className="shrink-0 text-[10px] text-muted tabular-nums">
                    {filteredModels.length} model
                  </span>
                )}
              </div>

              {activeProvider.models.length > 6 ? (
                <div className="relative mb-1.5 px-1">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 size-3 -translate-y-1/2 text-ink-400"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Cari model..."
                    className="min-h-8 w-full rounded-md border border-line bg-paper pl-7 pr-2 text-base text-ink-900 placeholder:text-ink-400 focus:border-ink-700 focus:outline-hidden sm:text-xs"
                  />
                </div>
              ) : null}

              <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-0.5">
                {filteredModels.length === 0 ? (
                  <p className="px-2 py-6 text-center text-xs text-muted">
                    Model tidak ditemukan
                  </p>
                ) : (
                  filteredModels.map((opt) => {
                    const isSelected = opt.id === selected.id
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        title={opt.model || opt.description}
                        onClick={() => {
                          onChange(opt.id)
                          setOpen(false)
                        }}
                        className={`flex min-h-9 w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition-colors sm:min-h-8 ${
                          isSelected
                            ? 'bg-ink-900/6 font-semibold text-ink-950'
                            : 'text-ink-800 hover:bg-paper'
                        }`}
                      >
                        <span className="truncate text-xs">{shortModelDisplay(opt)}</span>
                        {isSelected ? (
                          <Check className="size-3.5 shrink-0 text-ok-fg" aria-hidden="true" />
                        ) : null}
                      </button>
                    )
                  })
                )}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
