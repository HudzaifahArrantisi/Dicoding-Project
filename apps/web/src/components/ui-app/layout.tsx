import type { HTMLAttributes, ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * PageShell: container halaman utama Admin.
 * max-width: var(--content-max) (1200px), padding responsif 16/24/32/40,
 * gap antar section 24 (mobile/tablet) / 32 (desktop), padding bawah 48-64.
 */
export function PageShell({
  variant = 'admin',
  className,
  children,
  ...props
}: HTMLAttributes<HTMLDivElement> & {
  variant?: 'admin' | 'mitra'
}) {
  return (
    <div
      className={cn(
        variant === 'mitra'
          ? 'mx-auto flex w-full max-w-full flex-col gap-6 px-4 pt-5 pb-[calc(112px+env(safe-area-inset-bottom))] sm:px-6 sm:pt-6 md:max-w-[720px] lg:max-w-[var(--content-max-mitra)] lg:gap-8 lg:px-8 lg:pt-8 lg:pb-16'
          : 'mx-auto flex w-full max-w-[var(--content-max)] flex-col gap-6 px-4 pt-4 pb-28 sm:px-6 sm:pt-6 sm:pb-14 lg:gap-8 lg:px-8 lg:pt-8 lg:pb-16 xl:px-10',
        className,
      )}
      {...props}
    >
      {children}
    </div>
  )
}

/**
 * PageHeader: H1 24/32 bold, deskripsi 14 muted (maks ~70ch), count sebagai badge netral,
 * actions rata kanan (wrap ke bawah di mobile). Tanpa eyebrow ALL CAPS.
 */
export interface PageHeaderProps {
  title: ReactNode
  titleId?: string
  description?: ReactNode
  count?: ReactNode
  actions?: ReactNode
  className?: string
}

export function PageHeader({
  title,
  titleId,
  description,
  count,
  actions,
  className,
}: PageHeaderProps) {
  return (
    <header
      className={cn(
        'flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between',
        className,
      )}
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1
            id={titleId}
            className="inline-flex items-center rounded-[12px] bg-gradient-to-r from-[#D9302A] to-[#B7211C] px-3.5 py-1.5 text-[20px] leading-[28px] font-bold tracking-[-0.015em] text-white shadow-[0_6px_18px_-10px_rgba(217,48,42,0.5)] sm:px-4 sm:text-[22px] sm:leading-[30px]"
          >
            {title}
          </h1>
          {count !== undefined && count !== null ? (
            <span className="inline-flex h-6 items-center rounded-[var(--r-pill)] bg-[var(--surface-muted)] px-2.5 text-[12px] leading-[16px] font-semibold tabular-nums text-[var(--ink-muted)]">
              {count}
            </span>
          ) : null}
        </div>
        {description ? (
          <p className="mt-1.5 max-w-[70ch] text-[14px] leading-[20px] font-normal text-[var(--ink-muted)]">
            {description}
          </p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {actions}
        </div>
      ) : null}
    </header>
  )
}

/**
 * SectionHeader: Hanya judul fitur/seksi (H2) yang diberi latar merah Daisuki;
 * deskripsi dan aksi tetap berada di luar latar merah.
 */
export interface SectionHeaderProps {
  title: ReactNode
  titleId?: string
  description?: ReactNode
  action?: ReactNode
  className?: string
}

export function SectionHeader({
  title,
  titleId,
  description,
  action,
  className,
}: SectionHeaderProps) {
  return (
    <div
      className={cn(
        'mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between',
        className,
      )}
    >
      <div className="min-w-0">
        <h2
          id={titleId}
          className="inline-flex items-center rounded-[10px] bg-gradient-to-r from-[#D9302A] to-[#B7211C] px-3.5 py-1.5 text-[15px] leading-[22px] font-semibold tracking-[-0.01em] text-white shadow-[0_5px_14px_-8px_rgba(217,48,42,0.45)] sm:text-[16px]"
        >
          {title}
        </h2>
        {description ? (
          <p className="mt-1.5 max-w-[70ch] text-[13px] leading-[18px] font-medium text-[var(--ink-muted)]">
            {description}
          </p>
        ) : null}
      </div>
      {action ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {action}
        </div>
      ) : null}
    </div>
  )
}

/**
 * SurfaceCard: permukaan kartu standar Admin (radius 16px, border 1px, shadow tipis).
 */
export function SurfaceCard({
  className,
  children,
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'rounded-[var(--r-card)] border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-card)]',
        className,
      )}
      {...props}
    >
      {children}
    </div>
  )
}
