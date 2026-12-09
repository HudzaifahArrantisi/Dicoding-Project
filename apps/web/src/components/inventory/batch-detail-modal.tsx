import { Dialog } from 'radix-ui'
import { Clock, X } from 'lucide-react'
import { AdminModal, LedgerRow, StatusBadge } from '@/components/ui-app'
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
      <AdminModal
        open={open}
        onOpenChange={onOpenChange}
        maxWidthClass="sm:max-w-lg"
        closeLabel="Tutup rincian log"
        title={
          <span className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 tabular-nums">
              <Clock className="size-4 text-[var(--ink-muted)]" aria-hidden="true" />
              {batch.timeFormatted}
            </span>
            <StatusBadge tone={batch.source === 'order_received' ? 'success' : 'neutral'}>
              {batch.sourceLabel}
            </StatusBadge>
          </span>
        }
        description={
          <span>
            <span className="font-semibold text-[var(--ink)]">{partnerName}</span> · {dateLabel}
          </span>
        }
      >
        <div className="space-y-4">
          {/* Ringkasan total */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--r-control)] bg-[var(--surface-muted)] px-3.5 py-2.5 text-[13px]">
            <span className="font-medium text-[var(--ink-muted)]">
              {batch.totalItems} produk
            </span>
            <div className="flex items-center gap-2 font-semibold tabular-nums">
              {batch.totalConsumed > 0 ? (
                <StatusBadge tone="neutral" hideDot>
                  −{batch.totalConsumed.toLocaleString('id-ID')} pcs
                </StatusBadge>
              ) : null}
              {batch.totalRestocked > 0 ? (
                <StatusBadge tone="success" hideDot>
                  +{batch.totalRestocked.toLocaleString('id-ID')} pcs
                </StatusBadge>
              ) : null}
            </div>
          </div>

          {/* Kartu per produk dengan LedgerRow */}
          <div className="space-y-3">
            {batch.logs.map((log) => {
              const isConsumption = log.delta > 0
              const isRestock = log.delta < 0
              return (
                <div
                  key={log.id}
                  className="space-y-3 rounded-[var(--r-card)] border border-[var(--border)] bg-[var(--surface)] p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[15px] leading-[22px] font-semibold text-[var(--ink)]">
                      {log.product_name}
                    </span>
                    <StatusBadge
                      tone={isRestock ? 'success' : 'neutral'}
                      hideDot
                    >
                      {isConsumption
                        ? `−${log.delta.toLocaleString('id-ID')} pcs`
                        : isRestock
                          ? `+${Math.abs(log.delta).toLocaleString('id-ID')} pcs`
                          : '0 pcs'}
                    </StatusBadge>
                  </div>

                  <LedgerRow
                    startValue={log.qty_before}
                    deltaLabel={isRestock ? 'Masuk' : 'Keluar'}
                    deltaValue={Math.abs(log.delta)}
                    endValue={log.qty_after}
                    operator={isRestock ? '+' : '−'}
                    deltaTone={isRestock ? 'success' : 'neutral'}
                  />
                </div>
              )
            })}
          </div>
        </div>
      </AdminModal>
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
