import { useEffect, useMemo, useRef, useState } from 'react'
import {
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
import type { LlmModelCatalog, LlmModelOption, LlmProviderCatalogGroup } from '@/lib/api/assistant'

const FALLBACK_CATALOG: LlmModelCatalog = {
  modes: [
    {
      id: 'auto:default',
      label: 'Default Model',
      description: 'Menggunakan model utama Daisuki seperti biasa dengan failover otomatis.',
      mode: 'default',
      group: 'mode',
    },
    {
      id: 'auto:round_robin',
      label: 'Round-Robin (Bergantian)',
      description: 'Memutar semua provider & model aktif secara bergantian dengan cooldown & failover.',
      mode: 'round_robin',
      group: 'mode',
    },
    {
      id: 'auto:orchestrator',
      label: 'Orchestrator (Plan + Eksekusi)',
      description: 'AI Planner menyusun rencana jawaban, lalu AI Executor mengeksekusi jawaban final terbaik.',
      mode: 'orchestrator',
      group: 'mode',
    },
  ],
  providers: [
    {
      id: 'tunnel',
      group: 'daisuki',
      name: 'Daisuki AI (Tunnel)',
      description: 'Server model lokal Daisuki via Tunnel',
      available: true,
      models: [
        {
          id: 'model:tunnel:cmc/stealth/glyph-cluster:free',
          label: 'cmc/stealth/glyph-cluster:free',
          description: 'Model utama server lokal Daisuki via Tunnel.',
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
      description: 'Model gratis Cloudflare Workers AI (Llama, Gemma, Qwen)',
      available: true,
      models: [
        {
          id: 'model:cloudflare_ai:@cf/meta/llama-3.3-70b-instruct-fp8-fast',
          label: 'llama-3.3-70b-instruct-fp8-fast',
          description: 'Meta Llama 3.3 70B FP8 cepat & akurat untuk analisis data.',
          mode: 'model',
          provider: 'cloudflare_ai',
          model: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
          group: 'cloudflare',
        },
        {
          id: 'model:cloudflare_ai:@cf/meta/llama-4-scout-17b-16e-instruct',
          label: 'llama-4-scout-17b-16e-instruct',
          description: 'Meta Llama 4 Scout 17B MoE responsif & modern.',
          mode: 'model',
          provider: 'cloudflare_ai',
          model: '@cf/meta/llama-4-scout-17b-16e-instruct',
          group: 'cloudflare',
        },
        {
          id: 'model:cloudflare_ai:@cf/aisingapore/gemma-sea-lion-v4-27b-it',
          label: 'gemma-sea-lion-v4-27b-it',
          description: 'Gemma SEA-LION 27B khusus bahasa Asia Tenggara & Indonesia.',
          mode: 'model',
          provider: 'cloudflare_ai',
          model: '@cf/aisingapore/gemma-sea-lion-v4-27b-it',
          group: 'cloudflare',
        },
        {
          id: 'model:cloudflare_ai:@cf/meta/llama-3.1-8b-instruct',
          label: 'llama-3.1-8b-instruct',
          description: 'Meta Llama 3.1 8B ringan & sangat hemat Neurons.',
          mode: 'model',
          provider: 'cloudflare_ai',
          model: '@cf/meta/llama-3.1-8b-instruct',
          group: 'cloudflare',
        },
        {
          id: 'model:cloudflare_ai:@cf/meta/llama-3.2-3b-instruct',
          label: 'llama-3.2-3b-instruct',
          description: 'Meta Llama 3.2 3B ultra-ringan untuk jawaban cepat.',
          mode: 'model',
          provider: 'cloudflare_ai',
          model: '@cf/meta/llama-3.2-3b-instruct',
          group: 'cloudflare',
        },
        {
          id: 'model:cloudflare_ai:@cf/qwen/qwen2.5-coder-32b-instruct',
          label: 'qwen2.5-coder-32b-instruct',
          description: 'Qwen 2.5 32B kuat untuk logika terstruktur & tabel.',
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
      name: 'OpenRouter (Free)',
      description: 'Semua model :free aktif dari OpenRouter',
      available: true,
      models: [
        {
          id: 'model:openrouter:~recursive/flint-latest:free',
          label: '~recursive/flint-latest:free',
          description: 'Model gratis terkonfigurasi di OpenRouter.',
          mode: 'model',
          provider: 'openrouter',
          model: '~recursive/flint-latest:free',
          group: 'openrouter',
        },
        {
          id: 'model:openrouter:openrouter/free',
          label: 'openrouter/free',
          description: 'Router otomatis model gratis OpenRouter.',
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

function compactLabel(option: LlmModelOption): string {
  if (option.id === 'auto:default') return 'Default Model'
  if (option.id === 'auto:round_robin') return 'Round-Robin'
  if (option.id === 'auto:orchestrator') return 'Orchestrator (Plan+Exec)'
  if (option.group === 'daisuki') {
    const short = option.model?.split('/').pop() ?? option.label
    return `Tunnel · ${short}`
  }
  if (option.group === 'openrouter') {
    const short = option.model?.split('/').pop() ?? option.label
    return `OpenRouter · ${short}`
  }
  const short = option.model?.split('/').pop()?.replace(/-instruct.*$/, '') ?? option.label
  return `CF AI · ${short}`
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
  loadingCatalog = false,
  onRefreshCatalog,
  disabled = false,
  align = 'left',
}: {
  value: string
  onChange: (nextId: string) => void
  catalog?: LlmModelCatalog | null
  loadingCatalog?: boolean
  onRefreshCatalog?: () => void
  disabled?: boolean
  align?: 'left' | 'right'
}) {
  const [open, setOpen] = useState(false)
  const [expandedProvider, setExpandedProvider] = useState<LlmProviderCatalogGroup['id'] | null>(null)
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

  useEffect(() => {
    if (!open) return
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

  function toggleProvider(providerId: LlmProviderCatalogGroup['id']) {
    setSearchQuery('')
    setExpandedProvider((prev) => (prev === providerId ? null : providerId))
  }

  return (
    <div ref={containerRef} className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={selected.description}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-paper px-2.5 py-1 text-xs font-medium text-ink-800 transition-colors hover:bg-ink-100/70 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-8"
      >
        {selected.provider ? <ProviderIcon id={selected.provider} /> : <ModeIcon mode={selected.mode} />}
        <span className="max-w-[175px] truncate sm:max-w-[230px]">{compactLabel(selected)}</span>
        <ChevronDown
          className={`size-3.5 shrink-0 text-ink-500 transition-transform ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label="Pilih metode dan model AI"
          className={`absolute bottom-full z-40 mb-2 w-[min(92vw,360px)] max-h-[min(72vh,460px)] overflow-y-auto rounded-xl border border-line bg-surface p-2 shadow-xl ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          {/* Bagian 1: Metode Penggunaan */}
          <div className="flex items-center justify-between px-2 py-1">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-muted">
              Metode Penggunaan
            </span>
            {onRefreshCatalog ? (
              <button
                type="button"
                onClick={onRefreshCatalog}
                disabled={loadingCatalog}
                title="Muat ulang daftar model free terbaru"
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-ink-600 hover:bg-paper hover:text-ink-900 disabled:opacity-50"
              >
                {loadingCatalog ? (
                  <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                ) : (
                  <RefreshCw className="size-3" aria-hidden="true" />
                )}
                <span>Segarkan</span>
              </button>
            ) : null}
          </div>

          <div className="space-y-0.5">
            {resolvedCatalog.modes.map((opt) => {
              const isSelected = opt.id === selected.id
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => {
                    onChange(opt.id)
                    setOpen(false)
                  }}
                  className={`flex min-h-11 w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors ${
                    isSelected ? 'bg-ink-900/6 text-ink-950' : 'text-ink-800 hover:bg-paper'
                  }`}
                >
                  <div className="mt-0.5">
                    <ModeIcon mode={opt.mode} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-semibold">{opt.label}</span>
                      {isSelected ? <Check className="size-3.5 shrink-0 text-ok-fg" aria-hidden="true" /> : null}
                    </div>
                    <p className="mt-0.5 text-[11px] leading-snug text-muted">{opt.description}</p>
                  </div>
                </button>
              )
            })}
          </div>

          {/* Bagian 2: Pilih Detail Model per Provider */}
          <div className="mt-2 border-t border-line pt-2">
            <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted">
              Pilih Detail Model per Provider
            </div>
            <div className="space-y-1">
              {resolvedCatalog.providers.map((provider) => {
                const isExpanded = expandedProvider === provider.id
                const hasSelectedChild = provider.models.some((m) => m.id === selected.id)
                const filteredModels = isExpanded && searchQuery.trim()
                  ? provider.models.filter((m) => {
                      const q = searchQuery.trim().toLowerCase()
                      return (
                        m.label.toLowerCase().includes(q) ||
                        (m.model?.toLowerCase().includes(q) ?? false) ||
                        m.description.toLowerCase().includes(q)
                      )
                    })
                  : provider.models

                return (
                  <div key={provider.id} className="rounded-lg border border-line/70 bg-paper/40">
                    <button
                      type="button"
                      onClick={() => toggleProvider(provider.id)}
                      aria-expanded={isExpanded}
                      className={`flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-colors ${
                        hasSelectedChild ? 'bg-ink-900/5 text-ink-950' : 'text-ink-800 hover:bg-paper'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <ProviderIcon id={provider.id} />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-xs font-semibold">{provider.name}</span>
                            {hasSelectedChild ? (
                              <span className="size-1.5 rounded-full bg-ok" aria-hidden="true" />
                            ) : null}
                          </div>
                          <p className="truncate text-[10px] text-muted">{provider.description}</p>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <span className="rounded-full bg-surface px-1.5 py-0.5 text-[10px] font-medium text-ink-600 tabular-nums border border-line/70">
                          {provider.models.length} model
                        </span>
                        <ChevronRight
                          className={`size-3.5 text-ink-500 transition-transform ${isExpanded ? 'rotate-90' : ''}`}
                          aria-hidden="true"
                        />
                      </div>
                    </button>

                    {isExpanded ? (
                      <div className="border-t border-line/70 bg-surface px-1.5 py-1.5">
                        {!provider.available ? (
                          <p className="mb-1.5 rounded-md bg-warn-bg px-2 py-1 text-[10px] font-medium text-warn-fg">
                            Belum aktif di env lokal — otomatis aktif di Cloudflare Workers produksi (atau fallback jika dipilih di lokal).
                          </p>
                        ) : null}
                        {provider.models.length > 6 ? (
                          <div className="relative mb-1.5">
                            <Search
                              className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-400"
                              aria-hidden="true"
                            />
                            <input
                              type="text"
                              value={searchQuery}
                              onChange={(e) => setSearchQuery(e.target.value)}
                              placeholder={`Cari model ${provider.name}...`}
                              className="min-h-9 w-full rounded-md border border-line bg-paper pl-8 pr-2.5 text-base text-ink-900 placeholder:text-ink-400 focus:border-ink-700 focus:outline-hidden sm:text-xs"
                            />
                          </div>
                        ) : null}

                        {filteredModels.length === 0 ? (
                          <p className="px-2 py-3 text-center text-[11px] text-muted">
                            {provider.available
                              ? 'Tidak ada model yang cocok dengan pencarian.'
                              : 'Provider belum aktif di server ini.'}
                          </p>
                        ) : (
                          <div className="max-h-48 space-y-0.5 overflow-y-auto">
                            {filteredModels.map((opt) => {
                              const isSelected = opt.id === selected.id
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  role="option"
                                  aria-selected={isSelected}
                                  onClick={() => {
                                    onChange(opt.id)
                                    setOpen(false)
                                  }}
                                  className={`flex min-h-10 w-full items-start justify-between gap-2 rounded-md px-2 py-1.5 text-left transition-colors ${
                                    isSelected ? 'bg-ink-900/6 text-ink-950' : 'text-ink-800 hover:bg-paper'
                                  }`}
                                >
                                  <div className="min-w-0 flex-1">
                                    <span className="block truncate text-xs font-medium">{opt.label}</span>
                                    <span className="block truncate text-[10px] text-muted">{opt.description}</span>
                                  </div>
                                  {isSelected ? (
                                    <Check className="mt-0.5 size-3.5 shrink-0 text-ok-fg" aria-hidden="true" />
                                  ) : null}
                                </button>
                              )
                            })}
                          </div>
                        )}
                      </div>
                    ) : null}
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
