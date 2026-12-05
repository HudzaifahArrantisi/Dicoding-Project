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

export interface ParsedOrchestratorChoice {
  planId: string
  execId: string
}

export function parseOrchestratorChoice(value: string): ParsedOrchestratorChoice | null {
  if (!value.startsWith('orchestrator:')) return null
  const [planId = '', execId = ''] = value.slice('orchestrator:'.length).split('|')
  if (!planId || !execId) return null
  return { planId, execId }
}

export function formatModelChoiceBadge(value: string): string | undefined {
  if (value === 'auto:round_robin') return 'Round-Robin'
  if (value === 'auto:orchestrator') return 'Orchestrator'
  const orch = parseOrchestratorChoice(value)
  if (orch) {
    const shortId = (id: string) => {
      const parts = id.startsWith('model:') ? id.slice(6).split(':') : [id]
      const raw = parts.slice(1).join(':') || id
      return (raw.split('/').pop() || raw).replace(/-instruct.*$/, '').replace(/:free$/, '')
    }
    return `Orchestrator (${shortId(orch.planId)} → ${shortId(orch.execId)})`
  }
  if (value.startsWith('model:')) {
    const parts = value.slice(6).split(':')
    const rawModel = parts.slice(1).join(':')
    return rawModel.split('/').pop() || rawModel
  }
  return undefined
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
  const [orchestratorOpen, setOrchestratorOpen] = useState(false)
  const [orchestratorStep, setOrchestratorStep] = useState<'plan' | 'exec'>('plan')
  const [draftPlanId, setDraftPlanId] = useState('')
  const [draftExecId, setDraftExecId] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const containerRef = useRef<HTMLDivElement>(null)

  const resolvedCatalog = catalog ?? FALLBACK_CATALOG
  const allModelOptions = useMemo(
    () => resolvedCatalog.providers.flatMap((provider) => provider.models),
    [resolvedCatalog],
  )
  const allOptions = useMemo(
    () => [...resolvedCatalog.modes, ...allModelOptions],
    [resolvedCatalog.modes, allModelOptions],
  )

  const parsedOrchestrator = useMemo(() => parseOrchestratorChoice(value), [value])
  const isOrchestratorSelected = value === 'auto:orchestrator' || Boolean(parsedOrchestrator)

  const selected = useMemo(() => {
    if (isOrchestratorSelected) {
      return resolvedCatalog.modes.find((m) => m.id === 'auto:orchestrator') ?? resolvedCatalog.modes[0]
    }
    return allOptions.find((opt) => opt.id === value) ?? resolvedCatalog.modes[0]
  }, [allOptions, isOrchestratorSelected, resolvedCatalog.modes, value])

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

  const filteredOrchestratorGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return resolvedCatalog.providers
      .map((provider) => ({
        provider,
        models: q
          ? provider.models.filter(
              (m) =>
                m.label.toLowerCase().includes(q) ||
                (m.model?.toLowerCase().includes(q) ?? false) ||
                SHORT_PROVIDER_NAME[provider.id].toLowerCase().includes(q),
            )
          : provider.models,
      }))
      .filter((entry) => entry.models.length > 0)
  }, [resolvedCatalog.providers, searchQuery])

  const draftPlanOption = useMemo(
    () => allModelOptions.find((m) => m.id === draftPlanId) ?? null,
    [allModelOptions, draftPlanId],
  )
  const draftExecOption = useMemo(
    () => allModelOptions.find((m) => m.id === draftExecId) ?? null,
    [allModelOptions, draftExecId],
  )

  const triggerLabel = useMemo(() => {
    if (parsedOrchestrator) {
      const planOpt = allModelOptions.find((m) => m.id === parsedOrchestrator.planId)
      const execOpt = allModelOptions.find((m) => m.id === parsedOrchestrator.execId)
      const planText = planOpt ? shortModelDisplay(planOpt) : parsedOrchestrator.planId.split(':').pop() ?? 'Plan'
      const execText = execOpt ? shortModelDisplay(execOpt) : parsedOrchestrator.execId.split(':').pop() ?? 'Exec'
      return `Orchestrator · ${planText} → ${execText}`
    }
    return compactLabel(selected)
  }, [allModelOptions, parsedOrchestrator, selected])

  const triggerTitle = useMemo(() => {
    if (parsedOrchestrator) {
      const planOpt = allModelOptions.find((m) => m.id === parsedOrchestrator.planId)
      const execOpt = allModelOptions.find((m) => m.id === parsedOrchestrator.execId)
      return `Orchestrator — Plan: ${planOpt?.model ?? parsedOrchestrator.planId} · Eksekusi: ${execOpt?.model ?? parsedOrchestrator.execId}`
    }
    return selected.description
  }, [allModelOptions, parsedOrchestrator, selected.description])

  useEffect(() => {
    if (!open) {
      setActiveProviderId(null)
      setOrchestratorOpen(false)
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
    setOrchestratorOpen(false)
    setActiveProviderId((prev) => (prev === id ? null : id))
  }

  function handleOpenOrchestrator() {
    setSearchQuery('')
    setActiveProviderId(null)
    if (orchestratorOpen) {
      setOrchestratorOpen(false)
      return
    }
    setDraftPlanId(parsedOrchestrator?.planId ?? '')
    setDraftExecId(parsedOrchestrator?.execId ?? '')
    setOrchestratorStep('plan')
    setOrchestratorOpen(true)
  }

  function handlePickOrchestratorModel(modelId: string) {
    if (orchestratorStep === 'plan') {
      setDraftPlanId(modelId)
      if (!draftExecId) {
        setOrchestratorStep('exec')
      }
    } else {
      setDraftExecId(modelId)
    }
  }

  function handleConfirmOrchestrator() {
    if (!draftPlanId || !draftExecId) return
    onChange(`orchestrator:${draftPlanId}|${draftExecId}`)
    setOpen(false)
  }

  const hasRightPanel = Boolean(activeProvider || orchestratorOpen)

  return (
    <div ref={containerRef} className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={triggerTitle}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-paper px-2.5 py-1 text-xs font-medium text-ink-800 transition-colors hover:bg-ink-100/70 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-8"
      >
        {selected.provider ? <ProviderIcon id={selected.provider} /> : <ModeIcon mode={selected.mode} />}
        <span className="max-w-[195px] truncate sm:max-w-[270px]">{triggerLabel}</span>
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
              hasRightPanel ? 'hidden sm:block sm:border-r sm:border-line' : 'block'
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
                const isOrchMode = opt.id === 'auto:orchestrator'
                const isSelected = isOrchMode ? isOrchestratorSelected : opt.id === selected.id
                const isOrchActivePanel = isOrchMode && orchestratorOpen
                const meta = SHORT_MODE_META[opt.id]
                return (
                  <button
                    key={opt.id}
                    type="button"
                    title={opt.description}
                    aria-expanded={isOrchMode ? orchestratorOpen : undefined}
                    onClick={() => {
                      if (isOrchMode) {
                        handleOpenOrchestrator()
                      } else {
                        onChange(opt.id)
                        setOpen(false)
                      }
                    }}
                    className={`flex min-h-10 w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition-colors sm:min-h-8 ${
                      isOrchActivePanel
                        ? 'bg-ink-900 text-white'
                        : isSelected
                          ? 'bg-ink-900/6 font-semibold text-ink-950'
                          : 'text-ink-800 hover:bg-paper'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span className={isOrchActivePanel ? '[&_svg]:text-white' : ''}>
                        <ModeIcon mode={opt.mode} />
                      </span>
                      <span className="truncate text-xs">{meta?.title ?? opt.label}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5">
                      {meta?.tag ? (
                        <span
                          className={`text-[10px] font-normal ${
                            isOrchActivePanel ? 'text-white/80' : 'text-muted'
                          }`}
                        >
                          {meta.tag}
                        </span>
                      ) : null}
                      {isOrchMode ? (
                        <ChevronRight
                          className={`size-3.5 ${isOrchActivePanel ? 'text-white' : 'text-ink-400'}`}
                          aria-hidden="true"
                        />
                      ) : isSelected ? (
                        <Check className="size-3.5 text-ok-fg" aria-hidden="true" />
                      ) : null}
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

          {/* Panel Kanan (Ke Samping): Konfigurasi Orchestrator (Pilih Model Plan & Eksekusi) */}
          {orchestratorOpen ? (
            <div className="flex w-[min(88vw,310px)] max-h-[390px] flex-col p-2">
              <div className="flex items-center justify-between gap-1.5 px-1 pb-1.5">
                <div className="flex min-w-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setOrchestratorOpen(false)}
                    aria-label="Kembali ke daftar mode"
                    className="grid size-7 shrink-0 place-items-center rounded-md text-ink-600 hover:bg-paper sm:hidden"
                  >
                    <ArrowLeft className="size-3.5" aria-hidden="true" />
                  </button>
                  <Layers className="size-3.5 shrink-0 text-ink-700" aria-hidden="true" />
                  <span className="truncate text-xs font-semibold text-ink-950">
                    Pilih Model Plan &amp; Eksekusi
                  </span>
                </div>
                <span className="shrink-0 text-[10px] text-muted tabular-nums">
                  {allModelOptions.length} model
                </span>
              </div>

              {/* 2 Slot Pilihan: 1. Plan & 2. Eksekusi */}
              <div className="mb-2 grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setOrchestratorStep('plan')}
                  className={`flex min-h-11 flex-col items-start justify-center rounded-lg border px-2 py-1.5 text-left transition-colors ${
                    orchestratorStep === 'plan'
                      ? 'border-ink-900 bg-ink-900 text-white'
                      : draftPlanOption
                        ? 'border-line bg-paper text-ink-900 hover:border-ink-400'
                        : 'border-dashed border-line bg-surface text-ink-700 hover:bg-paper'
                  }`}
                >
                  <span
                    className={`text-[10px] font-semibold uppercase tracking-wide ${
                      orchestratorStep === 'plan' ? 'text-white/75' : 'text-muted'
                    }`}
                  >
                    1. Model Plan
                  </span>
                  <span className="mt-0.5 w-full truncate text-[11px] font-medium">
                    {draftPlanOption ? shortModelDisplay(draftPlanOption) : 'Belum dipilih'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setOrchestratorStep('exec')}
                  className={`flex min-h-11 flex-col items-start justify-center rounded-lg border px-2 py-1.5 text-left transition-colors ${
                    orchestratorStep === 'exec'
                      ? 'border-ink-900 bg-ink-900 text-white'
                      : draftExecOption
                        ? 'border-line bg-paper text-ink-900 hover:border-ink-400'
                        : 'border-dashed border-line bg-surface text-ink-700 hover:bg-paper'
                  }`}
                >
                  <span
                    className={`text-[10px] font-semibold uppercase tracking-wide ${
                      orchestratorStep === 'exec' ? 'text-white/75' : 'text-muted'
                    }`}
                  >
                    2. Model Eksekusi
                  </span>
                  <span className="mt-0.5 w-full truncate text-[11px] font-medium">
                    {draftExecOption ? shortModelDisplay(draftExecOption) : 'Belum dipilih'}
                  </span>
                </button>
              </div>

              <div className="relative mb-1.5">
                <Search
                  className="pointer-events-none absolute left-2.5 top-1/2 size-3 -translate-y-1/2 text-ink-400"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={`Cari model untuk ${orchestratorStep === 'plan' ? 'Plan' : 'Eksekusi'}...`}
                  className="min-h-8 w-full rounded-md border border-line bg-paper pl-7 pr-2 text-base text-ink-900 placeholder:text-ink-400 focus:border-ink-700 focus:outline-hidden sm:text-xs"
                />
              </div>

              <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-0.5">
                {filteredOrchestratorGroups.length === 0 ? (
                  <p className="px-2 py-6 text-center text-xs text-muted">
                    Model tidak ditemukan
                  </p>
                ) : (
                  filteredOrchestratorGroups.map(({ provider, models }) => (
                    <div key={provider.id} className="space-y-0.5">
                      <div className="flex items-center justify-between px-1.5 pt-1 text-[10px] font-semibold uppercase tracking-wider text-muted">
                        <span className="inline-flex items-center gap-1">
                          <ProviderIcon id={provider.id} />
                          {SHORT_PROVIDER_NAME[provider.id]}
                        </span>
                        {provider.id === 'tunnel' && tunnelStatus ? (
                          <span
                            className={
                              tunnelStatus.active ? 'text-[var(--color-ok-fg)]' : 'text-[var(--color-crit-fg)]'
                            }
                          >
                            {tunnelStatus.active ? 'Aktif' : 'Offline'}
                          </span>
                        ) : null}
                      </div>
                      {models.map((opt) => {
                        const isPickedPlan = opt.id === draftPlanId
                        const isPickedExec = opt.id === draftExecId
                        const isActiveChoice =
                          (orchestratorStep === 'plan' && isPickedPlan) ||
                          (orchestratorStep === 'exec' && isPickedExec)
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            title={opt.model || opt.description}
                            onClick={() => handlePickOrchestratorModel(opt.id)}
                            className={`flex min-h-9 w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition-colors sm:min-h-8 ${
                              isActiveChoice
                                ? 'bg-ink-900/8 font-semibold text-ink-950'
                                : 'text-ink-800 hover:bg-paper'
                            }`}
                          >
                            <span className="truncate text-xs">{shortModelDisplay(opt)}</span>
                            <span className="flex shrink-0 items-center gap-1">
                              {isPickedPlan ? (
                                <span className="rounded bg-ink-900 px-1.5 py-0.5 text-[9px] font-semibold text-white">
                                  Plan
                                </span>
                              ) : null}
                              {isPickedExec ? (
                                <span className="rounded bg-[var(--color-ok-bg)] px-1.5 py-0.5 text-[9px] font-semibold text-[var(--color-ok-fg)]">
                                  Exec
                                </span>
                              ) : null}
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  ))
                )}
              </div>

              <div className="mt-2 border-t border-line pt-2">
                <button
                  type="button"
                  disabled={!draftPlanId || !draftExecId}
                  onClick={handleConfirmOrchestrator}
                  className="flex min-h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-ink-900 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-ink-800 active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-ink-200 disabled:text-ink-500 sm:min-h-8"
                >
                  {draftPlanId && draftExecId ? (
                    <>
                      <Check className="size-3.5" aria-hidden="true" />
                      Gunakan Orchestrator
                    </>
                  ) : !draftPlanId ? (
                    'Pilih Model Plan dulu'
                  ) : (
                    'Pilih Model Eksekusi dulu'
                  )}
                </button>
              </div>
            </div>
          ) : activeProvider ? (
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
