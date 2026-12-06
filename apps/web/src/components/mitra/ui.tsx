import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from 'react'
import { cn } from '@/lib/utils'

export type MitraTint = 'peach' | 'sky' | 'butter' | 'lavender' | 'mint'

export type MitraStatusTone =
  | 'aman'
  | 'menipis'
  | 'habis'
  | 'info'
  | 'packing'
  | 'pengiriman'
  | 'neutral'

export const MITRA_TINT_BG: Record<MitraTint, string> = {
  peach: 'bg-[var(--mitra-tint-peach)]',
  sky: 'bg-[var(--mitra-tint-sky)]',
  butter: 'bg-[var(--mitra-tint-butter)]',
  lavender: 'bg-[var(--mitra-tint-lavender)]',
  mint: 'bg-[var(--mitra-tint-mint)]',
}

/**
 * Pemetaan konsisten warna tint pastel per kategori produk resmi Daisuki
 * agar seragam di Stok Saya, Ajukan Restock, Lacak, dan Log Stok.
 */
export function getMitraProductTint(productName: string): MitraTint {
  const normalized = productName.trim().toLowerCase()
  if (normalized.includes('keripik') || normalized.includes('pisang')) {
    return 'sky'
  }
  if (normalized.includes('basreng')) {
    return 'peach'
  }
  if (normalized.includes('makaroni')) {
    return 'butter'
  }
  if (normalized.includes('seblak')) {
    return 'lavender'
  }
  return 'mint'
}

export interface MitraCardProps extends HTMLAttributes<HTMLDivElement> {
  variant?: 'surface' | 'panel' | 'tint'
  tint?: MitraTint
  interactive?: boolean
}

/** Kartu dasar Portal Mitra menggunakan radius, border, dan shadow dari tokens. */
export function MitraCard({
  variant = 'surface',
  tint = 'peach',
  interactive = false,
  className,
  children,
  ...props
}: MitraCardProps) {
  return (
    <div
      className={cn(
        'border border-[var(--mitra-line)] text-[var(--mitra-ink)]',
        variant === 'panel'
          ? 'rounded-[var(--mitra-radius-panel)] bg-[var(--mitra-surface)] shadow-[var(--mitra-shadow-card)]'
          : variant === 'tint'
            ? cn(
                'rounded-[var(--mitra-radius-card)] border-transparent shadow-[var(--mitra-shadow-card)]',
                MITRA_TINT_BG[tint],
              )
            : 'rounded-[var(--mitra-radius-card)] bg-[var(--mitra-surface)] shadow-[var(--mitra-shadow-card)]',
        interactive && 'mitra-lift cursor-pointer',
        className,
      )}
      {...props}
    >
      {children}
    </div>
  )
}

const STATUS_CHIP_STYLES: Record<
  MitraStatusTone,
  { container: string; dot: string }
> = {
  aman: {
    container:
      'bg-[var(--mitra-status-ok-bg)] text-[var(--mitra-status-ok-fg)]',
    dot: 'bg-[var(--mitra-status-ok-dot)]',
  },
  menipis: {
    container:
      'bg-[var(--mitra-status-warn-bg)] text-[var(--mitra-status-warn-fg)]',
    dot: 'bg-[var(--mitra-status-warn-dot)]',
  },
  habis: {
    container:
      'bg-[var(--mitra-status-crit-bg)] text-[var(--mitra-status-crit-fg)]',
    dot: 'bg-[var(--mitra-status-crit-dot)]',
  },
  info: {
    container:
      'bg-[var(--mitra-status-info-bg)] text-[var(--mitra-status-info-fg)]',
    dot: 'bg-[var(--mitra-status-info-dot)]',
  },
  packing: {
    container:
      'bg-[var(--mitra-status-pack-bg)] text-[var(--mitra-status-pack-fg)]',
    dot: 'bg-[var(--mitra-status-pack-dot)]',
  },
  pengiriman: {
    container:
      'bg-[var(--mitra-status-ship-bg)] text-[var(--mitra-status-ship-fg)]',
    dot: 'bg-[var(--mitra-status-ship-dot)]',
  },
  neutral: {
    container:
      'bg-[var(--mitra-bg-app)] text-[var(--mitra-ink-muted)] border border-[var(--mitra-line)]',
    dot: 'bg-[var(--mitra-ink-muted)]',
  },
}

export interface MitraStatusChipProps extends HTMLAttributes<HTMLSpanElement> {
  tone: MitraStatusTone
  showDot?: boolean
  icon?: ReactNode
}

/** Chip status pill pastel dengan kontras WCAG AA dan titik status opsional. */
export function MitraStatusChip({
  tone,
  showDot = false,
  icon,
  className,
  children,
  ...props
}: MitraStatusChipProps) {
  const styles = STATUS_CHIP_STYLES[tone]
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-[var(--mitra-radius-pill)] px-2.5 py-1 text-[11px] font-bold leading-none tracking-wide',
        styles.container,
        className,
      )}
      {...props}
    >
      {icon ? (
        <span className="shrink-0" aria-hidden="true">
          {icon}
        </span>
      ) : showDot ? (
        <span
          className={cn('size-1.5 shrink-0 rounded-full', styles.dot)}
          aria-hidden="true"
        />
      ) : null}
      <span>{children}</span>
    </span>
  )
}

export type MitraButtonVariant =
  | 'primary'
  | 'secondary'
  | 'ghost'
  | 'danger-ghost'
  | 'accent'

export type MitraButtonSize = 'sm' | 'md' | 'lg' | 'icon'

export interface MitraButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: MitraButtonVariant
  size?: MitraButtonSize
}

const BUTTON_VARIANT_STYLES: Record<MitraButtonVariant, string> = {
  primary:
    'bg-[var(--mitra-brand)] text-white shadow-[var(--mitra-shadow-brand)] hover:bg-[var(--mitra-brand-deep)] hover:shadow-[var(--mitra-shadow-brand-hover)] disabled:bg-[#e7ded7] disabled:text-[#8b8594] disabled:shadow-none',
  secondary:
    'border border-[var(--mitra-line)] bg-[var(--mitra-surface)] text-[var(--mitra-ink)] shadow-[var(--mitra-shadow-card)] hover:border-[var(--mitra-brand-soft)] hover:bg-[var(--mitra-bg-app)] disabled:opacity-45',
  ghost:
    'bg-transparent text-[var(--mitra-ink-muted)] hover:bg-[var(--mitra-brand-soft)]/70 hover:text-[var(--mitra-brand-deep)] disabled:opacity-45',
  'danger-ghost':
    'bg-transparent text-[var(--mitra-brand)] hover:bg-[var(--mitra-brand-soft)] disabled:opacity-45',
  accent:
    'bg-[var(--mitra-accent-yellow)] text-[var(--mitra-ink)] hover:brightness-95 disabled:opacity-45',
}

const BUTTON_SIZE_STYLES: Record<MitraButtonSize, string> = {
  sm: 'min-h-10 px-3.5 text-xs',
  md: 'min-h-11 px-5 text-sm',
  lg: 'min-h-12 px-6 text-sm',
  icon: 'size-11 p-0',
}

/** Tombol pill Portal Mitra dengan target sentuh mobile >=44px dan efek press scale .97. */
export function MitraButton({
  variant = 'primary',
  size = 'md',
  type = 'button',
  className,
  children,
  ...props
}: MitraButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        'mitra-press inline-flex items-center justify-center gap-2 rounded-[var(--mitra-radius-pill)] font-semibold cursor-pointer disabled:cursor-not-allowed',
        BUTTON_VARIANT_STYLES[variant],
        BUTTON_SIZE_STYLES[size],
        className,
      )}
      {...props}
    >
      {children}
    </button>
  )
}

export interface MitraStatBlockProps extends HTMLAttributes<HTMLDivElement> {
  label: string
  value: ReactNode
  subtext?: ReactNode
  tint?: MitraTint | 'surface'
  compact?: boolean
}

/** Blok statistik angka besar dengan font display tebal & tabular-nums. */
export function MitraStatBlock({
  label,
  value,
  subtext,
  tint = 'surface',
  compact = false,
  className,
  ...props
}: MitraStatBlockProps) {
  return (
    <div
      className={cn(
        'min-w-0 rounded-[var(--mitra-radius-card)]',
        tint === 'surface'
          ? 'border border-[var(--mitra-line)] bg-[var(--mitra-surface)] shadow-[var(--mitra-shadow-card)]'
          : MITRA_TINT_BG[tint],
        compact ? 'px-3.5 py-2.5' : 'p-4 sm:p-5',
        className,
      )}
      {...props}
    >
      <p className="mitra-eyebrow truncate">{label}</p>
      <div
        className={cn(
          'mt-1 font-display font-extrabold tabular-nums text-[var(--mitra-ink)]',
          compact ? 'text-xl leading-tight' : 'mitra-stat-value',
        )}
      >
        {value}
      </div>
      {subtext ? (
        <div className="mt-1 text-xs font-medium text-[var(--mitra-ink-muted)]">
          {subtext}
        </div>
      ) : null}
    </div>
  )
}

export interface MitraSectionHeaderProps
  extends Omit<HTMLAttributes<HTMLDivElement>, 'title'> {
  eyebrow?: string
  title: ReactNode
  subtitle?: ReactNode
  icon?: ReactNode
  iconTint?: MitraTint
  action?: ReactNode
  titleId?: string
}

/** Header bagian reusable dengan ikon tint opsional, judul display, subjudul, dan slot aksi. */
export function MitraSectionHeader({
  eyebrow,
  title,
  subtitle,
  icon,
  iconTint = 'peach',
  action,
  titleId,
  className,
  ...props
}: MitraSectionHeaderProps) {
  return (
    <div
      className={cn(
        'flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between',
        className,
      )}
      {...props}
    >
      <div className="flex min-w-0 items-start gap-3">
        {icon ? (
          <span
            className={cn(
              'grid size-11 shrink-0 place-items-center rounded-[var(--mitra-radius-input)] text-[var(--mitra-ink)]',
              MITRA_TINT_BG[iconTint],
            )}
            aria-hidden="true"
          >
            {icon}
          </span>
        ) : null}
        <div className="min-w-0">
          {eyebrow ? <p className="mitra-eyebrow">{eyebrow}</p> : null}
          <h2
            id={titleId}
            className={cn(
              'font-display text-xl font-bold tracking-tight text-[var(--mitra-ink)] sm:text-2xl',
              eyebrow && 'mt-0.5',
            )}
          >
            {title}
          </h2>
          {subtitle ? (
            <p className="mt-0.5 text-xs text-[var(--mitra-ink-muted)] sm:text-sm">
              {subtitle}
            </p>
          ) : null}
        </div>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  )
}
