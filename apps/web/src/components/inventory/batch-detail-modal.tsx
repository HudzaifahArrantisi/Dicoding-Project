import { Dialog } from 'radix-ui'
import { Clock, X } from 'lucide-react'
import type { StockLog } from '@/lib/inventory-types'

export interface StockLogBatch {
  key: string
  timeFormatted: string
  timeRaw: string
  dateStr: string
  source: string
  sourceLabel: string
  totalItems: number
  totalConsumed: number
  totalRestocked: number
  logs: StockLog[]
}

export function BatchDetailModal({
  batch,
  partnerName,
  dateLabel,
  open,
  onOpenChange,
  theme = 'default',
}: {
  batch: StockLogBatch | null
  partnerName: string
  dateLabel: string
  open: boolean
  onOpenChange: (open: boolean) => void
  theme?: 'default' | 'mitra'
}) {
  if (!batch) return null

  const isMitra = theme === 'mitra'

  if (isMitra) {
    return (
      <Dialog.Root open={open} onOpenChange={onOpenChange}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[60] bg-[var(--mitra-ink)]/45 backdrop-blur-sm animate-in fade-in duration-200" />
          <Dialog.Content className="fixed inset-x-0 bottom-0 z-[60] flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-[var(--mitra-radius-modal)] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] shadow-[var(--mitra-shadow-float)] focus:outline-none animate-in fade-in slide-in-from-bottom-4 duration-200 sm:inset-auto sm:left-1/2 sm:top-1/2 sm:w-[calc(100%-2rem)] sm:max-w-lg sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[var(--mitra-radius-modal)]">
            <div
              aria-hidden="true"
              className="mx-auto mt-3 h-1.5 w-10 shrink-0 rounded-full bg-[var(--mitra-line)] sm:hidden"
            />
            {/* Header Sticky */}
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[var(--mitra-line)] bg-[var(--mitra-bg-app)]/85 p-4 backdrop-blur-sm sm:p-5">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Dialog.Title className="inline-flex items-center gap-1.5 font-[var(--mitra-font-display)] text-base font-bold text-[var(--mitra-ink)] sm:text-lg">
                    <Clock
                      className="size-4 text-[var(--mitra-brand)]"
                      aria-hidden="true"
                    />
                    {batch.timeFormatted}
                  </Dialog.Title>
                  <span
                    className={`inline-flex items-center rounded-[var(--mitra-radius-pill)] px-2.5 py-0.5 text-xs font-semibold ${
                      batch.source === 'order_received'
                        ? 'bg-[var(--mitra-status-ok-bg)] text-[var(--mitra-status-ok-fg)]'
                        : 'border border-[var(--mitra-line)] bg-[var(--mitra-surface-2)] text-[var(--mitra-ink)]'
                    }`}
                  >
                    {batch.sourceLabel}
                  </span>
                </div>
                <Dialog.Description className="mt-1 truncate text-xs text-[var(--mitra-ink-muted)] sm:text-sm">
                  <span className="font-semibold text-[var(--mitra-ink)]">
                    {partnerName}
                  </span>{' '}
                  · {dateLabel}
                </Dialog.Description>
              </div>

              <Dialog.Close asChild>
                <button
                  type="button"
                  className="mitra-press grid size-11 shrink-0 cursor-pointer place-items-center rounded-full border border-[var(--mitra-line)] bg-[var(--mitra-surface)] text-[var(--mitra-ink-muted)] transition-colors hover:bg-[var(--mitra-brand-soft)] hover:text-[var(--mitra-brand)] focus-visible:outline-2 focus-visible:outline-[var(--mitra-brand)]"
                  aria-label="Tutup rincian log"
                >
                  <X className="size-5" aria-hidden="true" />
                </button>
              </Dialog.Close>
            </div>

            {/* Ringkasan Perubahan Ringkas */}
            <div className="flex items-center justify-between gap-2 border-b border-[var(--mitra-line)] bg-[var(--mitra-surface)] px-4 py-3 text-xs sm:px-5">
              <span className="font-semibold text-[var(--mitra-ink-muted)]">
                {batch.totalItems} Produk
              </span>
              <div className="flex items-center gap-1.5 font-bold tabular-nums">
                {batch.totalConsumed > 0 ? (
                  <span className="rounded-[var(--mitra-radius-pill)] bg-[var(--mitra-status-crit-bg)] px-2.5 py-1 text-[var(--mitra-status-crit-fg)]">
                    −{batch.totalConsumed} pcs
                  </span>
                ) : null}
                {batch.totalRestocked > 0 ? (
                  <span className="rounded-[var(--mitra-radius-pill)] bg-[var(--mitra-status-ok-bg)] px-2.5 py-1 text-[var(--mitra-status-ok-fg)]">
                    +{batch.totalRestocked} pcs
                  </span>
                ) : null}
              </div>
            </div>

            {/* List Item Perubahan */}
            <div className="flex-1 overflow-y-auto bg-[var(--mitra-bg-app)]/45 p-4 sm:p-5">
              <div className="space-y-3">
                {batch.logs.map((log) => {
                  const isConsumption = log.delta > 0
                  const isRestock = log.delta < 0
                  return (
                    <div
                      key={log.id}
                      className="rounded-[var(--mitra-radius-card)] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] p-4 shadow-[var(--mitra-shadow-card)]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-[var(--mitra-font-display)] text-sm font-bold text-[var(--mitra-ink)]">
                          {log.product_name}
                        </span>
                        <span
                          className={`inline-flex items-center rounded-[var(--mitra-radius-pill)] px-2.5 py-1 text-xs font-extrabold tabular-nums ${
                            isConsumption
                              ? 'bg-[var(--mitra-status-crit-bg)] text-[var(--mitra-status-crit-fg)]'
                              : isRestock
                                ? 'bg-[var(--mitra-status-ok-bg)] text-[var(--mitra-status-ok-fg)]'
                                : 'bg-[var(--mitra-bg-app)] text-[var(--mitra-ink-muted)]'
                          }`}
                        >
                          {isConsumption
                            ? `−${log.delta} pcs`
                            : isRestock
                              ? `+${Math.abs(log.delta)} pcs`
                              : '0 pcs'}
                        </span>
                      </div>

                      {/* Alur Kalkulasi Ringkas: Awal + jumlah = Sisa */}
                      <div className="mt-3 flex items-center justify-between rounded-[var(--mitra-radius-input)] bg-[var(--mitra-bg-app)] px-3 py-2 text-xs">
                        <div className="flex items-center gap-1">
                          <span className="text-[var(--mitra-ink-muted)]">
                            Awal:
                          </span>
                          <span className="font-[var(--mitra-font-display)] text-sm font-bold tabular-nums text-[var(--mitra-ink)]">
                            {log.qty_before}
                          </span>
                          <span className="text-[11px] text-[var(--mitra-ink-muted)]">
                            pcs
                          </span>
                        </div>

                        <span
                          className="font-bold text-[var(--mitra-ink-muted)]"
                          aria-hidden="true"
                        >
                          {isConsumption ? '−' : isRestock ? '+' : '→'}
                        </span>

                        <div className="flex items-center gap-1">
                          <span
                            className={`font-[var(--mitra-font-display)] text-sm font-bold tabular-nums ${
                              isConsumption
                                ? 'text-[var(--mitra-status-crit-fg)]'
                                : isRestock
                                  ? 'text-[var(--mitra-status-ok-fg)]'
                                  : 'text-[var(--mitra-ink)]'
                            }`}
                          >
                            {Math.abs(log.delta)}
                          </span>
                          <span className="text-[11px] text-[var(--mitra-ink-muted)]">
                            pcs
                          </span>
                        </div>

                        <span
                          className="font-bold text-[var(--mitra-ink-muted)]"
                          aria-hidden="true"
                        >
                          =
                        </span>

                        <div className="flex items-center gap-1">
                          <span className="text-[var(--mitra-ink-muted)]">
                            Sisa:
                          </span>
                          <span className="font-[var(--mitra-font-display)] text-sm font-extrabold tabular-nums text-[var(--mitra-ink)]">
                            {log.qty_after}
                          </span>
                          <span className="text-[11px] text-[var(--mitra-ink-muted)]">
                            pcs
                          </span>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>

            {/* Footer Sticky */}
            <div className="flex shrink-0 items-center justify-end border-t border-[var(--mitra-line)] bg-[var(--mitra-surface)] p-4 sm:px-5">
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="mitra-press min-h-11 cursor-pointer rounded-[var(--mitra-radius-pill)] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] px-5 text-sm font-semibold text-[var(--mitra-ink)] shadow-[var(--mitra-shadow-card)] transition-colors hover:bg-[var(--mitra-bg-app)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--mitra-brand)]"
                >
                  Tutup
                </button>
              </Dialog.Close>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    )
  }

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[60] bg-ink-900/60 backdrop-blur-xs animate-in fade-in duration-200" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-[60] flex max-h-[90vh] w-[calc(100%-1rem)] sm:w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-xs shadow-2xl focus:outline-none animate-in fade-in zoom-in-95 duration-200">
          {/* Header Sticky */}
          <div className="flex shrink-0 items-start justify-between gap-3 border-b border-line bg-ink-50/95 p-4 backdrop-blur-sm sm:p-5">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <Dialog.Title className="inline-flex items-center gap-1.5 font-display text-base font-bold text-ink-900 sm:text-lg">
                  <Clock className="size-4 text-ink-700" aria-hidden="true" />
                  {batch.timeFormatted}
                </Dialog.Title>
                <span
                  className={`inline-flex items-center rounded px-2 py-0.5 text-xs font-semibold ${
                    batch.source === 'order_received'
                      ? 'bg-ok-bg text-ok-fg'
                      : 'bg-ink-100 text-ink-700'
                  }`}
                >
                  {batch.sourceLabel}
                </span>
              </div>
              <Dialog.Description className="mt-1 truncate text-xs text-muted sm:text-sm">
                <span className="font-medium text-ink-900">{partnerName}</span> ·{' '}
                {dateLabel}
              </Dialog.Description>
            </div>

            <Dialog.Close asChild>
              <button
                type="button"
                className="grid size-10 shrink-0 place-items-center rounded-lg border border-line bg-surface shadow-xs text-muted transition-colors hover:bg-ink-100 hover:text-ink-900 focus-visible:outline-2 focus-visible:outline-ink-700 cursor-pointer"
                aria-label="Tutup rincian log"
              >
                <X className="size-5" aria-hidden="true" />
              </button>
            </Dialog.Close>
          </div>

          {/* Ringkasan Perubahan Ringkas */}
          <div className="flex items-center justify-between gap-2 border-b border-line bg-surface px-4 py-2.5 text-xs sm:px-5">
            <span className="font-medium text-muted">
              {batch.totalItems} Produk
            </span>
            <div className="flex items-center gap-1.5 font-bold tabular-nums">
              {batch.totalConsumed > 0 ? (
                <span className="rounded bg-crit-bg px-2 py-0.5 text-crit-fg">
                  −{batch.totalConsumed} pcs
                </span>
              ) : null}
              {batch.totalRestocked > 0 ? (
                <span className="rounded bg-ok-bg px-2 py-0.5 text-ok-fg">
                  +{batch.totalRestocked} pcs
                </span>
              ) : null}
            </div>
          </div>

          {/* List Item Perubahan */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-5">
            <div className="space-y-2.5">
              {batch.logs.map((log) => {
                const isConsumption = log.delta > 0
                const isRestock = log.delta < 0
                return (
                  <div
                    key={log.id}
                    className="rounded-lg border border-line bg-surface shadow-xs p-3 shadow-2xs transition-colors hover:border-ink-400"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-ink-900">
                        {log.product_name}
                      </span>
                      <span
                        className={`inline-flex items-center rounded px-2 py-0.5 text-xs font-bold tabular-nums ${
                          isConsumption
                            ? 'bg-crit-bg text-crit-fg'
                            : isRestock
                              ? 'bg-ok-bg text-ok-fg'
                              : 'bg-ink-100 text-muted'
                        }`}
                      >
                        {isConsumption
                          ? `−${log.delta} pcs`
                          : isRestock
                            ? `+${Math.abs(log.delta)} pcs`
                            : '0 pcs'}
                      </span>
                    </div>

                    {/* Alur Kalkulasi Ringkas: Awal: 30 pcs − 5 pcs = Sisa: 25 pcs */}
                    <div className="mt-2 flex items-center justify-between rounded-md bg-ink-50/70 px-2.5 py-1.5 text-xs">
                      <div className="flex items-center gap-1">
                        <span className="text-muted">Awal:</span>
                        <span className="font-semibold tabular-nums text-ink-900">
                          {log.qty_before} pcs
                        </span>
                      </div>

                      <span
                        className="font-bold text-muted"
                        aria-hidden="true"
                      >
                        {isConsumption ? '−' : isRestock ? '+' : '→'}
                      </span>

                      <div className="flex items-center gap-1">
                        <span
                          className={`font-semibold tabular-nums ${
                            isConsumption
                              ? 'text-crit-fg'
                              : isRestock
                                ? 'text-ok-fg'
                                : 'text-ink-700'
                          }`}
                        >
                          {Math.abs(log.delta)} pcs
                        </span>
                      </div>

                      <span
                        className="font-bold text-muted"
                        aria-hidden="true"
                      >
                        =
                      </span>

                      <div className="flex items-center gap-1">
                        <span className="text-muted">Sisa:</span>
                        <span className="font-display font-bold tabular-nums text-ink-900">
                          {log.qty_after} pcs
                        </span>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          {/* Footer Sticky */}
          <div className="flex shrink-0 items-center justify-end border-t border-line bg-paper/95 p-3.5 backdrop-blur-sm sm:px-5">
            <Dialog.Close asChild>
              <button
                type="button"
                className="min-h-11 rounded-md border border-line bg-surface px-5 text-sm font-semibold text-ink-900 hover:bg-ink-50 active:bg-ink-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-700 cursor-pointer shadow-2xs"
              >
                Tutup
              </button>
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
