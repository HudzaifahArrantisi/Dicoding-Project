import { Dialog } from 'radix-ui'
import { Building2, Clock, X } from 'lucide-react'
import type { StockStatus } from '@daisuki/shared'
import { AdminDangerButton } from '@/components/admin/ui'
import { MitraButton } from '@/components/mitra/ui'
import type { StockItem } from '@/lib/inventory-types'

export interface PartnerStockGroup {
  partner_id: string
  partner_name: string
  partner_type: string
  overall_status: StockStatus
  is_stale: boolean
  items: StockItem[]
}

function formatShortDateTime(
  dateInput: string | Date | null | undefined,
): string {
  if (!dateInput) return '—'
  const date = typeof dateInput === 'string' ? new Date(dateInput) : dateInput
  if (Number.isNaN(date.getTime())) return String(dateInput)

  const datePart = new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date)

  const hours = String(date.getHours()).padStart(2, '0')
  const minutes = String(date.getMinutes()).padStart(2, '0')

  return `${datePart}, ${hours}.${minutes} WIB`
}

function StockStatusDot({ status }: { status: StockStatus }) {
  const label =
    status === 'aman' ? 'Aman' : status === 'waspada' ? 'Waspada' : 'Kritis'
  const dotColor =
    status === 'aman'
      ? 'bg-[var(--mitra-status-ok-dot)]'
      : status === 'waspada'
        ? 'bg-[var(--mitra-status-warn-dot)]'
        : 'bg-[var(--mitra-status-crit-dot)]'

  return (
    <span
      role="img"
      aria-label={`Status stok: ${label}`}
      title={`Status stok: ${label}`}
      className={`inline-block size-2.5 shrink-0 rounded-full ${dotColor}`}
    />
  )
}

export function PartnerStockDetailModal({
  group,
  open,
  onOpenChange,
  onRecall,
}: {
  group: PartnerStockGroup | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onRecall?: () => void
}) {
  if (!group) return null

  const criticalCount = group.items.filter((i) => i.status === 'kritis').length
  const warningCount = group.items.filter((i) => i.status === 'waspada').length
  const safeCount = group.items.filter((i) => i.status === 'aman').length

  const latestUpdate = group.items.reduce<string | null>((latest, item) => {
    if (!item.updated_at) return latest
    if (!latest) return item.updated_at
    return new Date(item.updated_at) > new Date(latest)
      ? item.updated_at
      : latest
  }, null)

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[var(--mitra-ink)]/40 backdrop-blur-xs" />
        <Dialog.Content className="admin-modal mitra-scroll-thin fixed inset-x-0 bottom-0 z-50 flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-[28px] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] shadow-[var(--mitra-shadow-float)] focus:outline-none sm:inset-auto sm:left-1/2 sm:top-1/2 sm:max-h-[88vh] sm:w-[calc(100%-2rem)] sm:max-w-xl sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[var(--mitra-radius-modal)]">
          {/* Header */}
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--mitra-line)] bg-[var(--mitra-surface)] px-5 py-4">
            <div className="flex min-w-0 items-center gap-3">
              <span
                className="grid size-10 shrink-0 place-items-center rounded-full bg-[var(--mitra-surface-2)] text-[var(--mitra-ink)]"
                aria-hidden="true"
              >
                <Building2 className="size-4.5" />
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Dialog.Title className="truncate font-display text-base font-bold text-[var(--mitra-ink)] sm:text-lg">
                    {group.partner_name}
                  </Dialog.Title>
                  <StockStatusDot status={group.overall_status} />
                  {group.is_stale ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--mitra-ink-muted)]">
                      <Clock className="size-3 shrink-0" aria-hidden="true" />
                      Belum update
                    </span>
                  ) : null}
                </div>
                <Dialog.Description className="mt-0.5 truncate text-xs text-[var(--mitra-ink-muted)]">
                  Cabang{' '}
                  <span className="capitalize">{group.partner_type}</span>
                  {latestUpdate
                    ? ` · Update: ${formatShortDateTime(latestUpdate)}`
                    : ''}
                </Dialog.Description>
              </div>
            </div>

            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Tutup detail stok mitra"
                className="mitra-press grid size-10 shrink-0 place-items-center rounded-full text-[var(--mitra-ink-muted)] transition-colors hover:bg-[var(--mitra-surface-2)] hover:text-[var(--mitra-ink)] cursor-pointer"
              >
                <X className="size-4.5" aria-hidden="true" />
              </button>
            </Dialog.Close>
          </div>

          <div className="mitra-scroll-thin min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
            {/* Stale Warning Notice */}
            {group.is_stale ? (
              <div className="flex items-center gap-2.5 rounded-[16px] border border-[var(--mitra-line)] bg-[var(--mitra-surface-2)]/70 px-3.5 py-2.5 text-xs text-[var(--mitra-ink-muted)]">
                <Clock className="size-4 shrink-0" aria-hidden="true" />
                <span>
                  Stok belum diperbarui oleh mitra dalam 24 jam terakhir.
                </span>
              </div>
            ) : null}

            {/* Ringkasan Status: Hanya Titik Warna + Jumlah */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[16px] bg-[var(--mitra-surface-2)]/70 px-4 py-2.5 text-xs">
              <span className="font-medium text-[var(--mitra-ink-muted)]">
                Ringkasan ({group.items.length} Produk)
              </span>
              <div className="flex items-center gap-3.5 tabular-nums">
                {safeCount > 0 ? (
                  <span
                    className="inline-flex items-center gap-1.5 font-semibold text-[var(--mitra-ink)]"
                    title={`${safeCount} produk aman`}
                    aria-label={`${safeCount} produk aman`}
                  >
                    <span className="inline-block size-2.5 rounded-full bg-[var(--mitra-status-ok-dot)]" />
                    <span>{safeCount}</span>
                  </span>
                ) : null}
                {warningCount > 0 ? (
                  <span
                    className="inline-flex items-center gap-1.5 font-semibold text-[var(--mitra-ink)]"
                    title={`${warningCount} produk waspada`}
                    aria-label={`${warningCount} produk waspada`}
                  >
                    <span className="inline-block size-2.5 rounded-full bg-[var(--mitra-status-warn-dot)]" />
                    <span>{warningCount}</span>
                  </span>
                ) : null}
                {criticalCount > 0 ? (
                  <span
                    className="inline-flex items-center gap-1.5 font-semibold text-[var(--mitra-ink)]"
                    title={`${criticalCount} produk kritis`}
                    aria-label={`${criticalCount} produk kritis`}
                  >
                    <span className="inline-block size-2.5 rounded-full bg-[var(--mitra-status-crit-dot)]" />
                    <span>{criticalCount}</span>
                  </span>
                ) : null}
              </div>
            </div>

            {/* Daftar Produk */}
            <div className="overflow-hidden rounded-[20px] border border-[var(--mitra-line)] bg-[var(--mitra-surface)]">
              {/* Mobile */}
              <div className="divide-y divide-[var(--mitra-line)] sm:hidden">
                {group.items.map((stock) => (
                  <div key={stock.product_id} className="space-y-1.5 p-4">
                    <div className="flex items-center justify-between gap-3">
                      <p
                        className="truncate text-sm font-semibold text-[var(--mitra-ink)]"
                        title={stock.product_name}
                      >
                        {stock.product_name}
                      </p>
                      <StockStatusDot status={stock.status} />
                    </div>

                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-xs text-[var(--mitra-ink-muted)]">
                        Sisa stok cabang
                      </span>
                      <span className="font-display text-sm font-bold tabular-nums text-[var(--mitra-ink)]">
                        {stock.current_qty.toLocaleString('id-ID')} pcs
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop */}
              <div className="hidden sm:block">
                <div className="grid grid-cols-[minmax(0,1fr)_110px_64px] items-center gap-4 border-b border-[var(--mitra-line)] bg-[var(--mitra-surface-2)]/70 px-4 py-2.5">
                  <span className="mitra-eyebrow !text-[10px]">Produk</span>
                  <span className="mitra-eyebrow text-right !text-[10px]">
                    Sisa Stok
                  </span>
                  <span className="mitra-eyebrow text-right !text-[10px]">
                    Status
                  </span>
                </div>

                <div className="divide-y divide-[var(--mitra-line)]">
                  {group.items.map((stock) => (
                    <div
                      key={stock.product_id}
                      className="grid grid-cols-[minmax(0,1fr)_110px_64px] items-center gap-4 px-4 py-3.5 transition-colors hover:bg-[var(--mitra-surface-2)]/40"
                    >
                      <div className="min-w-0 pr-1">
                        <p
                          className="truncate text-sm font-medium text-[var(--mitra-ink)]"
                          title={stock.product_name}
                        >
                          {stock.product_name}
                        </p>
                      </div>

                      <div className="whitespace-nowrap text-right">
                        <span className="font-display text-sm font-bold tabular-nums text-[var(--mitra-ink)]">
                          {stock.current_qty.toLocaleString('id-ID')} pcs
                        </span>
                      </div>

                      <div className="flex justify-end pr-1">
                        <StockStatusDot status={stock.status} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Footer */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[var(--mitra-line)] bg-[var(--mitra-surface)] px-5 py-3.5">
            {onRecall && group.items.some((stock) => stock.current_qty > 0) ? (
              <AdminDangerButton size="sm" onClick={onRecall}>
                Tarik stok cabang
              </AdminDangerButton>
            ) : (
              <span className="text-xs text-[var(--mitra-ink-muted)]">
                Data sinkron otomatis
              </span>
            )}
            <Dialog.Close asChild>
              <MitraButton variant="secondary" size="sm">
                Tutup
              </MitraButton>
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
