import { useEffect, useMemo, type CSSProperties, type ReactNode } from 'react'
import { Dialog } from 'radix-ui'
import { AlertTriangle, Inbox, RotateCw, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { AdminButton } from './primitives'

/**
 * Melacak posisi klik/tap terakhir di viewport agar AdminModal selalu muncul & menutup
 * dengan Genie Effect langsung dari tab/tombol/kartu yang diklik pengguna.
 */
let lastTriggerPoint: { x: number; y: number } | null = null
let triggerListenerAttached = false

function ensureTriggerPointListener() {
  if (typeof window === 'undefined' || triggerListenerAttached) return
  triggerListenerAttached = true
  window.addEventListener(
    'pointerdown',
    (event) => {
      lastTriggerPoint = { x: event.clientX, y: event.clientY }
    },
    { capture: true, passive: true },
  )
}

// Pasang listener segera saat module dimuat di browser agar klik pertama sudah tertangkap
if (typeof window !== 'undefined') {
  ensureTriggerPointListener()
}

export interface GenieModalMeta {
  style: CSSProperties
  dir: 'top' | 'bottom'
}

function computeGenieMeta(): GenieModalMeta {
  if (typeof window === 'undefined') return { style: {}, dir: 'bottom' }
  const vw = Math.max(1, window.innerWidth)
  const vh = Math.max(1, window.innerHeight)
  const isMobile = vw < 640
  const point = lastTriggerPoint ?? { x: vw / 2, y: isMobile ? vh - 36 : vh / 2 }

  const restX = vw / 2
  const restY = isMobile ? vh * 0.56 : vh / 2

  const dx = Math.max(-vw * 0.46, Math.min(vw * 0.46, point.x - restX))
  const dy = Math.max(-vh * 0.46, Math.min(vh * 0.48, point.y - restY))
  const dir: 'top' | 'bottom' = dy < -40 ? 'top' : 'bottom'

  const originX = Math.max(10, Math.min(90, Math.round((point.x / vw) * 100)))
  const originY = dir === 'top' ? 0 : 100

  return {
    dir,
    style: {
      transformOrigin: `${originX}% ${originY}%`,
      '--genie-tx': `${Math.round(dx)}px`,
      '--genie-ty': `${Math.round(dy)}px`,
    } as CSSProperties,
  }
}

let lastOpenedGenieMeta: GenieModalMeta = { style: {}, dir: 'bottom' }

export function useGenieModalStyle(open: boolean): GenieModalMeta {
  useEffect(() => {
    ensureTriggerPointListener()
  }, [])

  return useMemo(() => {
    if (open) {
      lastOpenedGenieMeta = computeGenieMeta()
      return lastOpenedGenieMeta
    }
    return lastOpenedGenieMeta
  }, [open])
}

export interface DataTableColumn<T> {
  key: string
  header: ReactNode
  align?: 'left' | 'right'
  render: (row: T) => ReactNode
  footer?: ReactNode
  mobileLabel?: string
}

/**
 * DataTable:
 * - Header bg surface-muted, teks 12/600 muted (sentence case, bukan caps)
 * - Baris tinggi 56px, divider 1px border, hover surface-muted, angka rata kanan + tabular-nums
 * - Di <640px otomatis berubah jadi list kartu bertumpuk (label di kiri, nilai di kanan).
 */
export function DataTable<T>({
  columns,
  rows,
  rowKey,
  caption,
  footerRow,
  mobileCardTitle,
  className,
}: {
  columns: ReadonlyArray<DataTableColumn<T>>
  rows: ReadonlyArray<T>
  rowKey: (row: T) => string
  caption?: string
  footerRow?: boolean
  mobileCardTitle?: (row: T) => ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        'overflow-hidden rounded-[var(--r-card)] border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-card)]',
        className,
      )}
    >
      {/* Mobile (<640px): list kartu bertumpuk (label kiri, nilai kanan) */}
      <div className="divide-y divide-[var(--border)] sm:hidden">
        {rows.map((row) => (
          <div key={rowKey(row)} className="space-y-2.5 p-4">
            {mobileCardTitle ? (
              <div className="text-[15px] leading-[22px] font-semibold text-[var(--ink)]">
                {mobileCardTitle(row)}
              </div>
            ) : null}
            <dl className="space-y-1.5">
              {columns.map((col, idx) => {
                if (mobileCardTitle && idx === 0) return null
                return (
                  <div
                    key={col.key}
                    className="flex items-baseline justify-between gap-3 text-[13px] leading-[18px]"
                  >
                    <dt className="font-medium text-[var(--ink-muted)]">
                      {col.mobileLabel ?? col.header}
                    </dt>
                    <dd className="text-right font-semibold tabular-nums text-[var(--ink)]">
                      {col.render(row)}
                    </dd>
                  </div>
                )
              })}
            </dl>
          </div>
        ))}
      </div>

      {/* Tablet & Desktop (>=640px) */}
      <div className="admin-scroll-thin hidden overflow-x-auto sm:block">
        <table className="w-full border-collapse text-left">
          {caption ? <caption className="sr-only">{caption}</caption> : null}
          <thead>
            <tr className="border-b border-[var(--border)] bg-[var(--surface-muted)]">
              {columns.map((col) => (
                <th
                  key={col.key}
                  scope="col"
                  className={cn(
                    'px-4 py-3 text-[12px] leading-[16px] font-semibold whitespace-nowrap text-[var(--ink-muted)] first:pl-5 last:pr-5',
                    col.align === 'right' && 'text-right',
                  )}
                >
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {rows.map((row) => (
              <tr
                key={rowKey(row)}
                className="h-14 transition-colors duration-150 ease-out hover:bg-[var(--surface-muted)]/60"
              >
                {columns.map((col) => (
                  <td
                    key={col.key}
                    className={cn(
                      'px-4 py-3 text-[14px] leading-[20px] first:pl-5 last:pr-5',
                      col.align === 'right' && 'text-right tabular-nums',
                    )}
                  >
                    {col.render(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          {footerRow ? (
            <tfoot>
              <tr className="border-t border-[var(--border)] bg-[var(--surface-muted)]">
                {columns.map((col) => (
                  <td
                    key={col.key}
                    className={cn(
                      'px-4 py-3 text-[13px] leading-[18px] font-semibold text-[var(--ink)] first:pl-5 last:pr-5',
                      col.align === 'right' && 'text-right tabular-nums',
                    )}
                  >
                    {col.footer ?? '—'}
                  </td>
                ))}
              </tr>
            </tfoot>
          ) : null}
        </table>
      </div>
    </div>
  )
}

/**
 * AdminModal: Shadcn/Radix Dialog di >=640px, bottom sheet di <640px.
 * Header sticky, footer sticky, body scroll dengan .admin-scroll-thin.
 */
export function AdminModal({
  open,
  onOpenChange,
  title,
  description,
  headerExtra,
  footer,
  maxWidthClass = 'sm:max-w-xl',
  closeLabel = 'Tutup dialog',
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: ReactNode
  description?: ReactNode
  headerExtra?: ReactNode
  footer?: ReactNode
  maxWidthClass?: string
  closeLabel?: string
  children: ReactNode
}) {
  const genie = useGenieModalStyle(open)

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="admin-modal genie-overlay fixed inset-0 z-50 bg-[var(--ink)]/48 backdrop-blur-[4px]" />
        <div className="pointer-events-none fixed inset-0 z-50 flex items-end justify-center p-2.5 sm:items-center sm:p-4">
          <Dialog.Content
            style={genie.style}
            data-genie-dir={genie.dir}
            className={cn(
              'admin-modal mitra-modal genie-modal pointer-events-auto flex max-h-[86dvh] w-full flex-col overflow-hidden rounded-[24px] border border-[var(--border)] bg-[var(--surface)] shadow-[0_24px_60px_rgba(28,26,36,0.2)] focus:outline-none sm:max-h-[88vh] sm:rounded-[20px]',
              maxWidthClass,
            )}
          >
            {/* Mobile sheet drag pill */}
            <div className="flex justify-center pt-2.5 sm:hidden" aria-hidden="true">
              <span className="h-1 w-9 rounded-full bg-[var(--border)]" />
            </div>
            {/* Sticky Header */}
            <div className="shrink-0 border-b border-[var(--border)] bg-[var(--surface)] px-4 pt-3 pb-3.5 sm:px-6 sm:py-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <Dialog.Title className="text-[17px] leading-[24px] font-semibold text-[var(--ink)] sm:text-[18px] sm:leading-[26px]">
                    {title}
                  </Dialog.Title>
                  {description ? (
                    <Dialog.Description className="mt-0.5 text-[13px] leading-[18px] font-medium text-[var(--ink-muted)]">
                      {description}
                    </Dialog.Description>
                  ) : null}
                </div>
                <Dialog.Close asChild>
                  <button
                    type="button"
                    aria-label={closeLabel}
                    className="grid size-10 sm:size-9 shrink-0 place-items-center rounded-full bg-[var(--surface-muted)]/70 text-[var(--ink-muted)] transition-colors duration-150 ease-out hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] cursor-pointer"
                  >
                    <X className="size-4" aria-hidden="true" />
                  </button>
                </Dialog.Close>
              </div>
              {headerExtra ? <div className="mt-2.5">{headerExtra}</div> : null}
            </div>

            {/* Scrollable Body */}
            <div className="admin-scroll-thin min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6">
              {children}
            </div>

            {/* Sticky Footer */}
            {footer ? (
              <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-[var(--border)] bg-[var(--surface)] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-end sm:px-6">
                {footer}
              </div>
            ) : null}
          </Dialog.Content>
        </div>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

/** EmptyState konsisten: ikon + judul + 1 kalimat solusi + aksi opsional. */
export function AdminEmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode
  title: string
  description: string
  action?: ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center rounded-[var(--r-card)] border border-[var(--border)] bg-[var(--surface)] px-6 py-10 text-center shadow-[var(--shadow-card)]',
        className,
      )}
    >
      <span
        className="grid size-10 place-items-center rounded-[var(--r-control)] bg-[var(--surface-muted)] text-[var(--ink-muted)]"
        aria-hidden="true"
      >
        {icon ?? <Inbox className="size-5" />}
      </span>
      <p className="mt-3 text-[15px] leading-[22px] font-semibold text-[var(--ink)]">
        {title}
      </p>
      <p className="mt-1 max-w-[56ch] text-[14px] leading-[20px] text-[var(--ink-muted)]">
        {description}
      </p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  )
}

/** ErrorState konsisten: ikon bahaya + judul + pesan + tombol muat ulang. */
export function AdminErrorState({
  message,
  onRetry,
  className,
}: {
  message: string
  onRetry: () => void
  className?: string
}) {
  return (
    <div
      role="alert"
      className={cn(
        'flex flex-col gap-3 rounded-[var(--r-card)] border border-[var(--danger)]/20 bg-[var(--danger-soft)]/55 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5',
        className,
      )}
    >
      <div className="flex items-start gap-3">
        <span
          className="grid size-9 shrink-0 place-items-center rounded-[var(--r-control)] bg-[var(--danger-soft)] text-[var(--danger)]"
          aria-hidden="true"
        >
          <AlertTriangle className="size-4" />
        </span>
        <div className="min-w-0">
          <p className="text-[14px] leading-[20px] font-semibold text-[var(--danger)]">
            Data belum dapat dimuat
          </p>
          <p className="mt-0.5 text-[13px] leading-[18px] text-[var(--ink-muted)]">
            {message}
          </p>
        </div>
      </div>
      <AdminButton variant="outline" size="sm" onClick={onRetry}>
        <RotateCw className="size-4" aria-hidden="true" />
        <span>Muat ulang</span>
      </AdminButton>
    </div>
  )
}

/** Skeleton loading konsisten dengan shimmer wave bertahap. */
export function AdminSkeleton({
  label = 'Memuat data...',
  rows = 3,
  className,
}: {
  label?: string
  rows?: number
  className?: string
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className={cn('space-y-3', className)}
    >
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }).map((_, index) => (
        <div
          key={index}
          className="rounded-[var(--r-card)] border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-card)]"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1 space-y-2">
              <div
                style={{ ['--sk-delay' as string]: `${Math.min(index * 45, 225)}ms` }}
                className="admin-skeleton h-4 w-2/5 rounded-full"
              />
              <div
                style={{ ['--sk-delay' as string]: `${Math.min((index + 1) * 45, 225)}ms` }}
                className="admin-skeleton h-3 w-3/5 rounded-full"
              />
            </div>
            <div
              style={{ ['--sk-delay' as string]: `${Math.min((index + 2) * 45, 225)}ms` }}
              className="admin-skeleton h-7 w-20 shrink-0 rounded-full"
            />
          </div>
        </div>
      ))}
    </div>
  )
}
