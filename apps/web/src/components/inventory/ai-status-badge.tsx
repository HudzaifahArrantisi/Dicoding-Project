import { Loader2, RefreshCw } from 'lucide-react'
import type { AssistantAiStatus } from '@/lib/api/assistant'

export function AiStatusBadge({
  status,
  checking,
  onRefresh,
}: {
  status: AssistantAiStatus | null
  checking: boolean
  onRefresh: () => void
}) {
  const active = status?.active ?? false
  const modelName = status?.model_name || 'AI'
  const label = checking && !status
    ? 'Cek Model...'
    : active
      ? 'Model Aktif'
      : 'Model Gangguan'

  const toneClass = checking && !status
    ? 'border-line bg-paper text-ink-700'
    : active
      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
      : 'border-red-200 bg-red-50 text-red-800'

  const dotClass = checking && !status
    ? 'bg-zinc-400'
    : active
      ? 'bg-[var(--color-ok)]'
      : 'bg-[var(--color-crit)]'

  return (
    <button
      type="button"
      onClick={onRefresh}
      disabled={checking}
      title={status?.message ?? 'Klik untuk memeriksa ulang koneksi model AI'}
      aria-label={`${label} (${modelName}). Klik untuk cek ulang status model AI.`}
      className={`inline-flex min-h-11 items-center gap-2 rounded-lg border px-3 text-xs font-semibold transition-colors hover:brightness-95 disabled:opacity-75 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900 ${toneClass}`}
    >
      <span className="relative flex size-2 shrink-0">
        {active && !checking ? (
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
        ) : null}
        <span className={`relative inline-flex size-2 rounded-full ${dotClass}`} />
      </span>
      <span className="whitespace-nowrap">{label}</span>
      <span className="hidden rounded bg-black/5 px-1.5 py-0.5 font-mono text-[10px] font-medium sm:inline">
        {modelName}
      </span>
      {checking ? (
        <Loader2 className="size-3 shrink-0 animate-spin opacity-75" aria-hidden="true" />
      ) : (
        <RefreshCw className="size-3 shrink-0 opacity-60" aria-hidden="true" />
      )}
    </button>
  )
}
