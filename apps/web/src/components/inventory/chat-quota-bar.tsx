import { useEffect, useState } from 'react'
import { Clock } from 'lucide-react'
import type { AssistantQuotaStatus } from '@/lib/api/assistant'

export function formatCountdownHms(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds))
  const hours = Math.floor(safe / 3600)
  const minutes = Math.floor((safe % 3600) / 60)
  const seconds = safe % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`
}

export function useQuotaCountdown(quota: AssistantQuotaStatus | null, onCooldownExpired?: () => void) {
  const [nowMs, setNowMs] = useState(() => Date.now())

  useEffect(() => {
    if (!quota?.reset_at && !(quota?.burst_cooldown_seconds && quota.burst_cooldown_seconds > 0)) {
      return
    }
    setNowMs(Date.now())
    const timer = window.setInterval(() => {
      const current = Date.now()
      setNowMs(current)
      if (quota.reset_at) {
        const target = new Date(quota.reset_at).getTime()
        if (current >= target) {
          window.clearInterval(timer)
          onCooldownExpired?.()
        }
      }
    }, 1000)
    return () => window.clearInterval(timer)
  }, [quota?.reset_at, quota?.burst_cooldown_seconds, onCooldownExpired])

  const resetAtMs = quota?.reset_at ? new Date(quota.reset_at).getTime() : null
  const remainingWindowSeconds =
    resetAtMs !== null ? Math.max(0, Math.ceil((resetAtMs - nowMs) / 1000)) : 0

  const isExhausted = Boolean(quota && quota.remaining <= 0 && remainingWindowSeconds > 0)

  return {
    remainingWindowSeconds,
    countdownLabel: remainingWindowSeconds > 0 ? formatCountdownHms(remainingWindowSeconds) : null,
    isExhausted,
  }
}

export function ChatQuotaBar({
  quota,
  accountLabel,
  compact = false,
  className = '',
  theme = 'default',
  onCooldownExpired,
}: {
  quota: AssistantQuotaStatus | null
  accountLabel: string
  compact?: boolean
  className?: string
  theme?: 'default' | 'mitra'
  onCooldownExpired?: () => void
}) {
  const { remainingWindowSeconds, countdownLabel, isExhausted } = useQuotaCountdown(
    quota,
    onCooldownExpired,
  )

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
  const level: 'ok' | 'warn' | 'crit' =
    isExhausted || usedPercent >= 85 ? 'crit' : usedPercent >= 60 ? 'warn' : 'ok'

  const fillClass =
    level === 'crit' ? 'bg-crit' : level === 'warn' ? 'bg-warn' : 'bg-ok'

  if (theme === 'mitra') {
    const mitraFillClass =
      level === 'crit'
        ? 'bg-gradient-to-r from-[var(--mitra-accent-orange)] to-[var(--mitra-brand)]'
        : level === 'warn'
          ? 'bg-gradient-to-r from-[var(--mitra-status-ok-dot)] via-[var(--mitra-accent-yellow)] to-[var(--mitra-accent-orange)]'
          : 'bg-gradient-to-r from-[var(--mitra-status-ok-dot)] to-[var(--mitra-accent-yellow)]'

    return (
      <div
        role="region"
        aria-label={`Status kuota chat ${accountLabel}`}
        className={`px-3 pt-2.5 pb-1 sm:px-6 ${className}`}
      >
        <div className="rounded-[var(--mitra-radius-input)] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] px-3.5 py-2.5 shadow-[var(--mitra-shadow-card)]">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px]">
            <div className="flex min-w-0 items-center text-[var(--mitra-ink-muted)]">
              <span className="truncate font-medium">
                Kuota{' '}
                <strong className="font-bold tabular-nums text-[var(--mitra-ink)]">
                  {usedPercent}%
                </strong>
                <span className="tabular-nums text-[var(--mitra-ink-muted)]">/100%</span>
              </span>
            </div>

            <div className="flex items-center gap-1.5 text-[11px] tabular-nums text-[var(--mitra-ink-muted)]">
              <Clock className="size-3 shrink-0" aria-hidden="true" />
              {remainingWindowSeconds > 0 && countdownLabel ? (
                <span>
                  {isExhausted ? 'Buka dalam ' : `Reset ${quota.window_hours}j: `}
                  <strong
                    className={`font-bold tabular-nums ${
                      isExhausted
                        ? 'text-[var(--mitra-status-crit-fg)]'
                        : 'text-[var(--mitra-ink)]'
                    }`}
                  >
                    {countdownLabel}
                  </strong>
                </span>
              ) : (
                <span>Jendela {quota.window_hours} jam siap</span>
              )}
            </div>
          </div>

          <div
            role="progressbar"
            aria-label={`Pemakaian kuota chat ${accountLabel}`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={usedPercent}
            aria-valuetext={`${usedPercent}% dari 100% kuota ${quota.window_hours} jam terpakai`}
            className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[var(--mitra-bg-app)]"
          >
            <div
              className={`h-full rounded-full transition-[width] duration-300 ease-out ${mitraFillClass}`}
              style={{ width: `${usedPercent}%` }}
            />
          </div>
        </div>
      </div>
    )
  }

  return (
    <div
      role="region"
      aria-label={`Status kuota chat ${accountLabel}`}
      className={`border-b border-line/70 ${
        compact ? 'px-3.5 py-1.5' : 'px-3 py-1.5 sm:px-6'
      } ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px]">
        <div className="flex min-w-0 items-center text-muted">
          <span className="truncate">
            Kuota{' '}
            <strong className="font-semibold tabular-nums text-ink-900">
              {usedPercent}%
            </strong>
            <span className="tabular-nums text-muted">/100%</span>
          </span>
        </div>

        <div className="flex items-center gap-1.5 text-[11px] tabular-nums text-muted">
          <Clock className="size-3 shrink-0" aria-hidden="true" />
          {remainingWindowSeconds > 0 && countdownLabel ? (
            <span>
              {isExhausted ? 'Buka dalam ' : `Reset ${quota.window_hours}j: `}
              <strong
                className={`font-semibold tabular-nums ${
                  isExhausted ? 'text-crit-fg' : 'text-ink-900'
                }`}
              >
                {countdownLabel}
              </strong>
            </span>
          ) : (
            <span>Jendela {quota.window_hours} jam siap</span>
          )}
        </div>
      </div>

      <div
        role="progressbar"
        aria-label={`Pemakaian kuota chat ${accountLabel}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={usedPercent}
        aria-valuetext={`${usedPercent}% dari 100% kuota ${quota.window_hours} jam terpakai`}
        className="mt-1 h-1 w-full overflow-hidden rounded-full bg-paper"
      >
        <div
          className={`h-full rounded-full transition-[width,background-color] duration-300 ease-out ${fillClass}`}
          style={{ width: `${usedPercent}%` }}
        />
      </div>
    </div>
  )
}
