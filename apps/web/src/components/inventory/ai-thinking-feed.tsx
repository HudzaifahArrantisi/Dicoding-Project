import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, Loader2 } from 'lucide-react'
import type { InflightChatStep } from '@/lib/chat-inflight-store'

export function AiThinkingFeed({
  steps,
  statusText,
  startedAt,
}: {
  steps: InflightChatStep[]
  statusText: string | null
  startedAt: number
}) {
  const [expanded, setExpanded] = useState(true)
  const [elapsedSec, setElapsedSec] = useState(() =>
    Math.max(0, Math.floor((Date.now() - startedAt) / 1000)),
  )

  useEffect(() => {
    const update = () => {
      setElapsedSec(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)))
    }
    update()
    const timer = window.setInterval(update, 1000)
    return () => window.clearInterval(timer)
  }, [startedAt])

  const activeLabel =
    steps.length > 0
      ? steps[steps.length - 1].label
      : (statusText ?? 'Menghubungkan ke Daisuki AI...')

  const [swapState, setSwapState] = useState<{
    current: string
    previous: string | null
    seq: number
  }>(() => ({
    current: activeLabel,
    previous: null,
    seq: 0,
  }))
  const clearPreviousTimerRef = useRef<number | null>(null)

  useEffect(() => {
    if (activeLabel === swapState.current) return
    setSwapState((prev) => ({
      current: activeLabel,
      previous: prev.current,
      seq: prev.seq + 1,
    }))
    if (clearPreviousTimerRef.current !== null) {
      window.clearTimeout(clearPreviousTimerRef.current)
    }
    clearPreviousTimerRef.current = window.setTimeout(() => {
      setSwapState((prev) => ({ ...prev, previous: null }))
      clearPreviousTimerRef.current = null
    }, 260)
  }, [activeLabel, swapState.current])

  useEffect(() => {
    return () => {
      if (clearPreviousTimerRef.current !== null) {
        window.clearTimeout(clearPreviousTimerRef.current)
      }
    }
  }, [])

  return (
    <div className="flex items-start gap-2.5">
      <div className="mt-0.5 size-8 shrink-0 overflow-hidden rounded-full border border-[var(--border)] bg-[var(--surface)] p-0.5">
        <img
          src="/icons/Maskot%20Camilan%20Daisuki%20Ceria.png"
          alt=""
          className="size-full object-contain"
        />
      </div>

      <div className="min-w-0 max-w-[min(100%,520px)] flex-1">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          className="group inline-flex max-w-full cursor-pointer items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3.5 py-1.5 text-left text-[13px] transition-colors hover:border-[var(--ink-muted)]/40"
        >
          <Loader2
            className="size-3.5 shrink-0 animate-spin text-[var(--brand)]"
            aria-hidden="true"
          />
          <span
            className="relative block h-[20px] min-w-0 flex-1 overflow-hidden leading-[20px]"
            aria-live="polite"
          >
            {swapState.previous ? (
              <span
                key={`out-${swapState.seq}`}
                aria-hidden="true"
                className="ai-status-swap-out pointer-events-none absolute inset-0 block truncate font-medium text-[var(--ink-muted)]"
              >
                {swapState.previous}
              </span>
            ) : null}
            <span
              key={`in-${swapState.seq}`}
              className="ai-status-swap-in ai-thinking-shimmer-text block truncate font-medium"
            >
              {swapState.current}
            </span>
          </span>
          <span className="shrink-0 text-[12px] font-medium text-[var(--ink-muted)] tabular-nums">
            {elapsedSec} dtk
          </span>
          <ChevronDown
            className={`size-3.5 shrink-0 text-[var(--ink-muted)] transition-transform duration-150 ${
              expanded ? 'rotate-180' : ''
            }`}
            aria-hidden="true"
          />
        </button>

        {expanded && steps.length > 0 ? (
          <div className="mt-2 rounded-[16px] border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 shadow-[var(--shadow-card)]">
            <ul className="space-y-1.5" aria-label="Tahapan proses AI">
              {steps.map((step, index) => {
                const isLast = index === steps.length - 1
                return (
                  <li
                    key={`${step.stage}-${index}`}
                    className="ai-step-enter flex items-start gap-2 text-[12.5px] leading-relaxed"
                  >
                    {isLast ? (
                      <span
                        className="relative mt-1.5 inline-flex size-2 shrink-0 items-center justify-center"
                        aria-hidden="true"
                      >
                        <span className="ai-step-dot-ring absolute inset-0 rounded-full bg-[var(--brand)]/55" />
                        <span className="relative size-1.5 rounded-full bg-[var(--brand)]" />
                      </span>
                    ) : (
                      <Check
                        className="ai-step-check mt-0.5 size-3.5 shrink-0 text-[var(--success)]"
                        aria-hidden="true"
                      />
                    )}
                    <span
                      className={
                        isLast
                          ? 'ai-thinking-shimmer-text font-medium'
                          : 'text-[var(--ink-muted)] transition-colors duration-200'
                      }
                    >
                      {step.label}
                    </span>
                  </li>
                )
              })}
            </ul>
          </div>
        ) : null}
      </div>
    </div>
  )
}
