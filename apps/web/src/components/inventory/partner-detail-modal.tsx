import { Check, Copy, Pencil, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { AdminButton, AdminModal } from '@/components/ui-admin'
import type { ManagedPartner } from '@/lib/inventory-types'

export function PartnerDetailModal({
  partner,
  open,
  onOpenChange,
  onEdit,
  onDelete,
}: {
  partner: ManagedPartner | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onEdit: (partner: ManagedPartner) => void
  onDelete: (partner: ManagedPartner) => void
}) {
  const [copied, setCopied] = useState(false)

  if (!partner) return null

  const partnerTypeDisplay =
    partner.type === 'lainnya'
      ? partner.type_other || 'Lainnya'
      : partner.type.charAt(0).toUpperCase() + partner.type.slice(1)

  const regionText = [
    partner.village_name,
    partner.district_name,
    partner.regency_name,
    partner.province_name,
  ]
    .filter(Boolean)
    .join(', ')

  const handleCopyPhone = () => {
    if (!partner.pic_phone) return
    void navigator.clipboard.writeText(partner.pic_phone)
    setCopied(true)
    toast.success('Nomor telepon disalin')
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <AdminModal
      open={open}
      onOpenChange={onOpenChange}
      maxWidthClass="sm:max-w-md"
      closeLabel="Tutup detail mitra"
      title={partner.name}
      description={partnerTypeDisplay}
      footer={
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:items-center sm:justify-end">
          <AdminButton
            type="button"
            variant="danger-soft"
            size="md"
            onClick={() => {
              onOpenChange(false)
              onDelete(partner)
            }}
            className="w-full sm:w-auto"
          >
            <Trash2 className="size-4" aria-hidden="true" />
            <span>Nonaktifkan</span>
          </AdminButton>
          <AdminButton
            type="button"
            variant="primary"
            size="md"
            onClick={() => {
              onOpenChange(false)
              onEdit(partner)
            }}
            className="w-full sm:w-auto"
          >
            <Pencil className="size-4" aria-hidden="true" />
            <span>Ubah</span>
          </AdminButton>
        </div>
      }
    >
      <dl className="divide-y divide-[var(--border)]/70 text-[13.5px]">
        <div className="flex items-center justify-between gap-4 py-2.5">
          <dt className="shrink-0 text-[var(--ink-muted)]">PIC</dt>
          <dd className="min-w-0 truncate text-right font-medium text-[var(--ink)]">
            {partner.pic_name || '—'}
          </dd>
        </div>

        <div className="flex items-center justify-between gap-4 py-2.5">
          <dt className="shrink-0 text-[var(--ink-muted)]">Telepon</dt>
          <dd className="flex min-w-0 items-center justify-end gap-1.5">
            {partner.pic_phone ? (
              <>
                <a
                  href={`tel:${partner.pic_phone}`}
                  className="truncate font-medium tabular-nums text-[var(--ink)] hover:text-[var(--brand)]"
                >
                  {partner.pic_phone}
                </a>
                <button
                  type="button"
                  onClick={handleCopyPhone}
                  className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)]"
                  title="Salin nomor"
                  aria-label="Salin nomor telepon"
                >
                  {copied ? (
                    <Check className="size-3.5 text-[var(--success)]" />
                  ) : (
                    <Copy className="size-3.5" />
                  )}
                </button>
              </>
            ) : (
              <span className="text-[var(--ink-muted)]">—</span>
            )}
          </dd>
        </div>

        <div className="flex items-center justify-between gap-4 py-2.5">
          <dt className="shrink-0 text-[var(--ink-muted)]">Username</dt>
          <dd className="min-w-0 truncate text-right font-mono text-[13px] font-medium text-[var(--ink)]">
            {partner.username || '—'}
          </dd>
        </div>

        {regionText ? (
          <div className="flex items-start justify-between gap-4 py-2.5">
            <dt className="shrink-0 text-[var(--ink-muted)]">Wilayah</dt>
            <dd className="min-w-0 text-right font-medium leading-[19px] text-[var(--ink)]">
              {regionText}
            </dd>
          </div>
        ) : null}

        <div className="flex items-start justify-between gap-4 py-2.5">
          <dt className="shrink-0 text-[var(--ink-muted)]">Alamat</dt>
          <dd className="min-w-0 text-right leading-[19px] text-[var(--ink)]">
            {partner.address || '—'}
          </dd>
        </div>
      </dl>
    </AdminModal>
  )
}
