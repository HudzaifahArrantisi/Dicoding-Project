import { Building2, Clock } from 'lucide-react'
import type { StockStatus } from '@daisuki/shared'
import {
  AdminButton,
  AdminModal,
  DataTable,
} from '@/components/ui-admin'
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

function stockDotClass(status: StockStatus) {
  return status === 'aman'
    ? 'bg-[var(--success)]'
    : status === 'waspada'
      ? 'bg-[var(--warning)]'
      : 'bg-[var(--danger)]'
}

function stockLabel(status: StockStatus) {
  return status === 'aman' ? 'Aman' : status === 'waspada' ? 'Waspada' : 'Kritis'
}

function StockStatusDot({ status }: { status: StockStatus }) {
  const label = stockLabel(status)
  return (
    <span
      role="img"
      aria-label={`Status stok: ${label}`}
      title={`Status stok: ${label}`}
      className={`inline-block size-2.5 shrink-0 rounded-full ${stockDotClass(status)}`}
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
    <AdminModal
      open={open}
      onOpenChange={onOpenChange}
      closeLabel="Tutup detail stok mitra"
      title={
        <span className="flex flex-wrap items-center gap-2">
          <span className="grid size-8 shrink-0 place-items-center rounded-[var(--r-control)] bg-[var(--surface-muted)] text-[var(--ink)]">
            <Building2 className="size-4" aria-hidden="true" />
          </span>
          <span className="truncate">{group.partner_name}</span>
          <StockStatusDot status={group.overall_status} />
        </span>
      }
      description={
        <span>
          Cabang <span className="capitalize">{group.partner_type}</span>
          {latestUpdate ? ` · Update: ${formatShortDateTime(latestUpdate)}` : ''}
        </span>
      }
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          {onRecall && group.items.some((stock) => stock.current_qty > 0) ? (
            <AdminButton variant="danger-soft" size="sm" onClick={onRecall}>
              Tarik stok cabang
            </AdminButton>
          ) : (
            <span className="text-[13px] leading-[18px] text-[var(--ink-muted)]">
              Data sinkron otomatis
            </span>
          )}
          <AdminButton
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
          >
            Tutup
          </AdminButton>
        </div>
      }
    >
      <div className="space-y-4">
        {group.is_stale ? (
          <div className="flex items-center gap-2.5 rounded-[var(--r-control)] border border-[var(--warning)]/25 bg-[var(--warning-soft)] px-3.5 py-2.5 text-[13px] leading-[18px] font-medium text-[var(--warning)]">
            <Clock className="size-4 shrink-0" aria-hidden="true" />
            <span>Stok belum diperbarui oleh mitra dalam 24 jam terakhir.</span>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--r-control)] bg-[var(--surface-muted)] px-4 py-2.5 text-[13px] leading-[18px]">
          <span className="font-medium text-[var(--ink-muted)]">
            Ringkasan ({group.items.length} produk)
          </span>
          <div className="flex flex-wrap items-center gap-3 tabular-nums">
            {safeCount > 0 ? (
              <span
                className="inline-flex items-center gap-1.5 font-semibold text-[var(--ink)]"
                aria-label={`${safeCount} produk aman`}
                title={`${safeCount} produk aman`}
              >
                <span className="size-2.5 shrink-0 rounded-full bg-[var(--success)]" aria-hidden="true" />
                <span>{safeCount}</span>
              </span>
            ) : null}
            {warningCount > 0 ? (
              <span
                className="inline-flex items-center gap-1.5 font-semibold text-[var(--ink)]"
                aria-label={`${warningCount} produk waspada`}
                title={`${warningCount} produk waspada`}
              >
                <span className="size-2.5 shrink-0 rounded-full bg-[var(--warning)]" aria-hidden="true" />
                <span>{warningCount}</span>
              </span>
            ) : null}
            {criticalCount > 0 ? (
              <span
                className="inline-flex items-center gap-1.5 font-semibold text-[var(--ink)]"
                aria-label={`${criticalCount} produk kritis`}
                title={`${criticalCount} produk kritis`}
              >
                <span className="size-2.5 shrink-0 rounded-full bg-[var(--danger)]" aria-hidden="true" />
                <span>{criticalCount}</span>
              </span>
            ) : null}
          </div>
        </div>

        <DataTable
          rows={group.items}
          rowKey={(stock) => stock.product_id}
          caption={`Rincian stok produk di ${group.partner_name}`}
          mobileCardTitle={(stock) => stock.product_name}
          columns={[
            {
              key: 'product',
              header: 'Produk',
              render: (stock) => (
                <span className="font-medium text-[var(--ink)]">
                  {stock.product_name}
                </span>
              ),
            },
            {
              key: 'qty',
              header: 'Sisa stok',
              align: 'right',
              render: (stock) => (
                <span className="font-semibold text-[var(--ink)]">
                  {stock.current_qty.toLocaleString('id-ID')} pcs
                </span>
              ),
            },
            {
              key: 'status',
              header: 'Status',
              align: 'right',
              render: (stock) => (
                <span className="inline-flex items-center justify-end">
                  <StockStatusDot status={stock.status} />
                </span>
              ),
            },
          ]}
        />
      </div>
    </AdminModal>
  )
}
