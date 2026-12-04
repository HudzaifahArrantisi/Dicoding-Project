import { Loader2 } from 'lucide-react'
import type { AssistantAiStatus } from '@/lib/api/assistant'

export function AiStatusBadge({
  status,
  checking,
  selectedLabel,
  onTestConnection,
}: {
  status: AssistantAiStatus | null
  checking: boolean
  selectedLabel?: string
  onTestConnection: () => void
}) {
  const active = status?.active ?? false
  const modelName = selectedLabel || status?.model_name || 'AI'
  const latency = typeof status?.latency_ms === 'number' && status.latency_ms > 0
    ? `${status.latency_ms}ms`
    : null

  const label = checking
    ? 'Menguji...'
    : !status
      ? 'Cek model'
      : active
        ? 'Aktif'
        : 'Gangguan'

  const dotClass = checking || !status
    ? 'bg-zinc-400'
    : active
      ? 'bg-[var(--color-ok)]'
      : 'bg-[var(--color-crit)]'

  const textToneClass = checking || !status
    ? 'text-ink-700'
    : active
      ? 'text-[var(--color-ok-fg)]'
      : 'text-[var(--color-crit-fg)]'

  const detailTitle = [
    status?.message ?? 'Klik untuk tes koneksi tunnel 9Router',
    latency ? `Latensi: ${latency}` : null,
    status?.endpoint_host ? `Tunnel: ${status.endpoint_host}` : null,
    'Klik untuk tes koneksi ulang',
  ]
    .filter(Boolean)
    .join(' | ')

  const tunnelStatus = status?.tunnel_status
  const showSeparateTunnelBadge = Boolean(
    tunnelStatus && status.provider_name && status.provider_name !== 'tunnel',
  )

  return (
    <div className="flex shrink-0 items-center gap-1">
      {showSeparateTunnelBadge && tunnelStatus ? (
        <button
          type="button"
          onClick={onTestConnection}
          disabled={checking}
          title={tunnelStatus.message}
          aria-label={`Status Tunnel lokal: ${tunnelStatus.active ? 'Aktif' : 'Offline'}`}
          className="hidden min-h-11 shrink-0 items-center gap-1.5 rounded-lg px-2 text-xs transition-colors hover:bg-paper disabled:opacity-60 sm:inline-flex"
        >
          <span
            className={`size-2 shrink-0 rounded-full ${
              tunnelStatus.active ? 'bg-[var(--color-ok)]' : 'bg-[var(--color-crit)]'
            }`}
            aria-hidden="true"
          />
          <span
            className={`font-medium whitespace-nowrap ${
              tunnelStatus.active ? 'text-[var(--color-ok-fg)]' : 'text-[var(--color-crit-fg)]'
            }`}
          >
            Tunnel {tunnelStatus.active ? 'Aktif' : 'Offline'}
          </span>
        </button>
      ) : null}

      <button
        type="button"
        onClick={onTestConnection}
        disabled={checking}
        title={detailTitle}
        aria-label={`Status model ${modelName}: ${label}. Klik untuk tes koneksi.`}
        className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs transition-colors hover:bg-paper disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900"
      >
        {checking ? (
          <Loader2 className="size-3 shrink-0 animate-spin text-ink-600" aria-hidden="true" />
        ) : (
          <span className={`size-2 shrink-0 rounded-full ${dotClass}`} aria-hidden="true" />
        )}
        <span className={`font-semibold whitespace-nowrap ${textToneClass}`}>{label}</span>
        <span className="hidden text-muted md:inline">{modelName}</span>
      </button>
    </div>
  )
}
