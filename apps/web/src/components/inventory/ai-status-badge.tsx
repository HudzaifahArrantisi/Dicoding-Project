import { Loader2 } from 'lucide-react'
import type { AssistantAiStatus } from '@/lib/api/assistant'

export function AiStatusBadge({
  status,
  checking,
  onTestConnection,
}: {
  status: AssistantAiStatus | null
  checking: boolean
  onTestConnection: () => void
}) {
  const active = status?.active ?? false
  const modelName = status?.model_name || 'AI'
  const latency = typeof status?.latency_ms === 'number' && status.latency_ms > 0
    ? `${status.latency_ms}ms`
    : null

  const label = checking && !status
    ? 'Memeriksa model...'
    : active
      ? 'Model Aktif'
      : 'Model Gangguan'

  const dotClass = checking && !status
    ? 'bg-zinc-400'
    : active
      ? 'bg-[var(--color-ok)]'
      : 'bg-[var(--color-crit)]'

  const textToneClass = checking && !status
    ? 'text-ink-700'
    : active
      ? 'text-[var(--color-ok-fg)]'
      : 'text-[var(--color-crit-fg)]'

  const detailTitle = [
    status?.message ?? 'Status koneksi model LLM 9Router',
    status?.endpoint_host ? `Tunnel: ${status.endpoint_host}` : null,
  ]
    .filter(Boolean)
    .join(' | ')

  return (
    <div
      title={detailTitle}
      className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-line bg-paper px-3 text-xs"
    >
      <span className={`size-2 shrink-0 rounded-full ${dotClass}`} aria-hidden="true" />
      <span className={`font-semibold whitespace-nowrap ${textToneClass}`}>{label}</span>
      <span className="hidden text-muted sm:inline">
        {modelName}
        {latency ? <span className="num ml-1 text-[11px]">({latency})</span> : null}
      </span>
      <span className="h-3.5 w-px bg-line" aria-hidden="true" />
      <button
        type="button"
        onClick={onTestConnection}
        disabled={checking}
        aria-label={`Tes koneksi tunnel 9Router untuk model ${modelName}`}
        className="inline-flex min-h-8 items-center gap-1 rounded px-1.5 text-xs font-semibold text-ink-800 transition-colors hover:bg-surface hover:text-ink-950 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900"
      >
        {checking ? (
          <>
            <Loader2 className="size-3 animate-spin" aria-hidden="true" />
            <span>Menguji...</span>
          </>
        ) : (
          <span>Tes Koneksi</span>
        )}
      </button>
    </div>
  )
}
