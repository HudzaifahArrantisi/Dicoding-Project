import { useEffect, useRef, useState, type ButtonHTMLAttributes, type HTMLAttributes, type ReactNode } from 'react'
import { ChevronRight, Minus, Plus } from 'lucide-react'
import { cn } from '@/lib/utils'

/** Input & Select control styles: radius 10px, tinggi 44px mobile / 40px desktop. */
export const adminInputClass =
  'h-11 sm:h-10 w-full rounded-[var(--r-control)] border border-[var(--border)] bg-[var(--surface)] px-3 text-[14px] leading-[20px] text-[var(--ink)] placeholder:text-[var(--ink-muted)] transition-colors duration-150 ease-out focus:border-[var(--brand)] focus:outline-none disabled:cursor-not-allowed disabled:bg-[var(--surface-muted)] disabled:text-[var(--ink-muted)]'

export const adminSelectClass =
  'h-11 sm:h-10 rounded-[var(--r-control)] border border-[var(--border)] bg-[var(--surface)] px-3 text-[14px] leading-[20px] font-medium text-[var(--ink)] transition-colors duration-150 ease-out focus:border-[var(--brand)] focus:outline-none cursor-pointer disabled:cursor-not-allowed disabled:opacity-50'

export type AdminButtonVariant =
  | 'primary'
  | 'outline'
  | 'ghost'
  | 'danger-soft'
  | 'danger'

export type AdminButtonSize = 'sm' | 'md' | 'icon'

export interface AdminButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: AdminButtonVariant
  size?: AdminButtonSize
}

const BUTTON_VARIANTS: Record<AdminButtonVariant, string> = {
  primary:
    'bg-[var(--brand)] text-white hover:bg-[var(--brand-hover)] disabled:bg-[var(--surface-muted)] disabled:text-[var(--ink-muted)]',
  outline:
    'border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-muted)] disabled:opacity-45',
  ghost:
    'bg-transparent text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] disabled:opacity-45',
  'danger-soft':
    'border border-[var(--danger)]/20 bg-[var(--danger-soft)] text-[var(--danger)] hover:bg-[var(--danger)]/15 disabled:opacity-45',
  danger:
    'bg-[var(--danger)] text-white hover:bg-[var(--danger)]/90 disabled:opacity-45',
}

const BUTTON_SIZES: Record<AdminButtonSize, string> = {
  sm: 'min-h-11 sm:min-h-9 px-3 text-[13px] leading-[18px]',
  md: 'min-h-11 sm:min-h-10 px-4 text-[14px] leading-[20px]',
  icon: 'size-11 sm:size-10 p-0',
}

/** Tombol standar Admin berbasis Shadcn + radius --r-control (10px), touch target >=44px mobile. */
export function AdminButton({
  variant = 'outline',
  size = 'md',
  type = 'button',
  className,
  children,
  ...props
}: AdminButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        'inline-flex shrink-0 items-center justify-center gap-2 rounded-[var(--r-control)] font-semibold transition-colors duration-150 ease-out cursor-pointer disabled:cursor-not-allowed',
        BUTTON_VARIANTS[variant],
        BUTTON_SIZES[size],
        className,
      )}
      {...props}
    >
      {children}
    </button>
  )
}

export type StatusTone = 'success' | 'warning' | 'danger' | 'neutral'

const STATUS_TONE_STYLES: Record<StatusTone, { bg: string; dot: string }> = {
  success: {
    bg: 'bg-[var(--success-soft)] text-[var(--success)]',
    dot: 'bg-[var(--success)]',
  },
  warning: {
    bg: 'bg-[var(--warning-soft)] text-[var(--warning)]',
    dot: 'bg-[var(--warning)]',
  },
  danger: {
    bg: 'bg-[var(--danger-soft)] text-[var(--danger)]',
    dot: 'bg-[var(--danger)]',
  },
  neutral: {
    bg: 'bg-[var(--surface-muted)] text-[var(--ink-muted)]',
    dot: 'bg-[var(--ink-muted)]',
  },
}

export interface StatusBadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone: StatusTone
  icon?: ReactNode
  hideDot?: boolean
}

/**
 * StatusBadge: pill tinggi 24px, dot 6px (atau ikon) + teks 12/600, background soft sesuai tone.
 */
export function StatusBadge({
  tone,
  icon,
  hideDot = false,
  className,
  children,
  ...props
}: StatusBadgeProps) {
  const styles = STATUS_TONE_STYLES[tone]
  return (
    <span
      className={cn(
        'inline-flex h-6 shrink-0 items-center gap-1.5 rounded-[var(--r-pill)] px-2.5 text-[12px] leading-[16px] font-semibold',
        styles.bg,
        className,
      )}
      {...props}
    >
      {icon ? (
        <span className="shrink-0" aria-hidden="true">
          {icon}
        </span>
      ) : !hideDot ? (
        <span
          className={cn('size-1.5 shrink-0 rounded-full', styles.dot)}
          aria-hidden="true"
        />
      ) : null}
      <span className="whitespace-nowrap">{children}</span>
    </span>
  )
}

export interface StatCardProps {
  label: ReactNode
  value: ReactNode
  helper?: ReactNode
  icon?: ReactNode
  tone?: 'default' | 'danger' | 'success'
  cornerAction?: ReactNode
  trailingVisual?: ReactNode
  onClick?: () => void
  className?: string
}

/**
 * StatCard: label 13 muted di atas, ikon 32px dalam kotak surface-muted radius 10,
 * nilai 28/36 bold tabular, helper 13 muted.
 * tone="danger" -> latar danger-soft + ikon peringatan + nilai danger.
 */
export function StatCard({
  label,
  value,
  helper,
  icon,
  tone = 'default',
  cornerAction,
  trailingVisual,
  onClick,
  className,
}: StatCardProps) {
  const isDanger = tone === 'danger'
  const isSuccess = tone === 'success'

  const containerClass = cn(
    'flex min-w-0 flex-col justify-between rounded-[var(--r-card)] border p-4 shadow-[var(--shadow-card)] transition-colors duration-150 ease-out [container-type:inline-size] sm:p-5',
    isDanger
      ? 'border-[var(--danger)]/20 bg-[var(--danger-soft)]/55'
      : 'border-[var(--border)] bg-[var(--surface)]',
    onClick && 'cursor-pointer text-left hover:border-[var(--ink-muted)]/40',
    className,
  )

  const iconBoxClass = isDanger
    ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
    : isSuccess
      ? 'bg-[var(--success-soft)] text-[var(--success)]'
      : 'bg-[var(--surface-muted)] text-[var(--ink)]'

  const valueClass = isDanger
    ? 'text-[var(--danger)]'
    : isSuccess
      ? 'text-[var(--success)]'
      : 'text-[var(--ink)]'

  const inner = (
    <>
      <div className="flex items-start justify-between gap-3">
        <span className="text-[13px] leading-[18px] font-medium text-[var(--ink-muted)]">
          {label}
        </span>
        {cornerAction ? (
          <div className="shrink-0">{cornerAction}</div>
        ) : icon ? (
          <span
            className={cn(
              'grid size-8 shrink-0 place-items-center rounded-[var(--r-control)]',
              iconBoxClass,
            )}
            aria-hidden="true"
          >
            {icon}
          </span>
        ) : null}
      </div>

      {trailingVisual ? (
        <div className="mt-3 flex items-end justify-between gap-2">
          <div
            className={cn(
              'min-w-0 whitespace-nowrap text-[clamp(14px,7.2cqw,24px)] leading-[1.25] font-bold tabular-nums tracking-[-0.02em]',
              valueClass,
            )}
          >
            {value}
          </div>
          <div className="shrink-0">{trailingVisual}</div>
        </div>
      ) : (
        <div
          className={cn(
            'mt-3 whitespace-nowrap text-[clamp(22px,11cqw,28px)] leading-[1.25] font-bold tabular-nums tracking-[-0.02em]',
            valueClass,
          )}
        >
          {value}
        </div>
      )}

      {helper ? (
        <div className="mt-2 flex items-center justify-between gap-2 text-[13px] leading-[18px] font-medium text-[var(--ink-muted)]">
          {helper}
        </div>
      ) : null}
    </>
  )

  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={containerClass}>
        {inner}
      </button>
    )
  }

  return <article className={containerClass}>{inner}</article>
}

export interface TabPillItem<T extends string = string> {
  id: T
  label: string
  count: number
  icon?: ReactNode
}

/**
 * FilterChipGroup / TabPill: tinggi 36px (44px mobile), gap 8px, aktif = bg ink teks putih,
 * non-aktif = bg surface-muted. Semua tab menampilkan badge jumlah (termasuk 0).
 * Di mobile overflow-x-auto dengan scroll-snap tanpa wrap.
 */
export function FilterChipGroup<T extends string>({
  items,
  value,
  onChange,
  ariaLabel,
  className,
}: {
  items: ReadonlyArray<TabPillItem<T>>
  value: T
  onChange: (next: T) => void
  ariaLabel: string
  className?: string
}) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn(
        'admin-no-scrollbar flex max-w-full flex-nowrap items-center gap-2 overflow-x-auto snap-x snap-mandatory pb-0.5',
        className,
      )}
    >
      {items.map((item) => {
        const active = value === item.id
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.id)}
            className={cn(
              'inline-flex h-11 sm:h-9 shrink-0 snap-start items-center gap-2 rounded-[var(--r-pill)] px-3.5 text-[13px] leading-[18px] font-semibold transition-colors duration-150 ease-out cursor-pointer',
              active
                ? 'bg-[var(--ink)] text-white'
                : 'bg-[var(--surface-muted)] text-[var(--ink)] hover:bg-[var(--border)]/70',
            )}
          >
            {item.icon ? (
              <span className="shrink-0" aria-hidden="true">
                {item.icon}
              </span>
            ) : null}
            <span className="whitespace-nowrap">{item.label}</span>
            <span
              className={cn(
                'inline-flex h-5 min-w-5 items-center justify-center rounded-[var(--r-pill)] px-1.5 text-[12px] leading-[16px] font-semibold tabular-nums',
                active
                  ? 'bg-white/20 text-white'
                  : 'bg-[var(--surface)] text-[var(--ink-muted)]',
              )}
            >
              {item.count}
            </span>
          </button>
        )
      })}
    </div>
  )
}

/**
 * ListRow: tinggi nyaman >=72px, seluruh baris clickable dengan chevron di kanan,
 * nama (15/600) + badge kategori, meta 13 muted, nilai kanan tabular bold.
 */
export interface ListRowProps {
  title: ReactNode
  badge?: ReactNode
  meta?: ReactNode
  rightPrimary?: ReactNode
  rightSecondary?: ReactNode
  leading?: ReactNode
  onClick?: () => void
  ariaLabel?: string
  buttonRef?: (el: HTMLButtonElement | null) => void
  className?: string
}

export function ListRow({
  title,
  badge,
  meta,
  rightPrimary,
  rightSecondary,
  leading,
  onClick,
  ariaLabel,
  buttonRef,
  className,
}: ListRowProps) {
  const content = (
    <div className="flex w-full flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        {leading ? <div className="shrink-0">{leading}</div> : null}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate text-[15px] leading-[22px] font-semibold text-[var(--ink)]">
              {title}
            </span>
            {badge}
          </div>
          {meta ? (
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] leading-[18px] font-medium text-[var(--ink-muted)]">
              {meta}
            </div>
          ) : null}
        </div>
      </div>

      <div className="flex shrink-0 items-center justify-between gap-3 border-t border-[var(--border)] pt-2.5 sm:justify-end sm:border-t-0 sm:pt-0">
        <div className="flex flex-col sm:items-end">
          {rightPrimary ? (
            <div className="text-[15px] leading-[22px] font-bold tabular-nums text-[var(--ink)]">
              {rightPrimary}
            </div>
          ) : null}
          {rightSecondary ? (
            <div className="mt-0.5 flex items-center gap-1.5 text-[13px] leading-[18px] text-[var(--ink-muted)]">
              {rightSecondary}
            </div>
          ) : null}
        </div>
        {onClick ? (
          <ChevronRight
            className="size-4 shrink-0 text-[var(--ink-muted)]"
            aria-hidden="true"
          />
        ) : null}
      </div>
    </div>
  )

  if (onClick) {
    return (
      <button
        ref={buttonRef}
        type="button"
        onClick={onClick}
        aria-label={ariaLabel}
        className={cn(
          'flex min-h-[72px] w-full items-center rounded-[var(--r-card)] border border-[var(--border)] bg-[var(--surface)] px-4 py-3.5 text-left shadow-[var(--shadow-card)] transition-colors duration-150 ease-out hover:bg-[var(--surface-muted)]/60 cursor-pointer sm:px-5',
          className,
        )}
      >
        {content}
      </button>
    )
  }

  return (
    <div
      className={cn(
        'flex min-h-[72px] w-full items-center rounded-[var(--r-card)] border border-[var(--border)] bg-[var(--surface)] px-4 py-3.5 shadow-[var(--shadow-card)] sm:px-5',
        className,
      )}
    >
      {content}
    </div>
  )
}

/**
 * NumberStepper: − [input] + tinggi 40px desktop / 44px mobile, label 13px "Atur jumlah stok".
 */
export function NumberStepper({
  id,
  label = 'Atur jumlah stok',
  value,
  onChange,
  onDecrement,
  onIncrement,
  onEnter,
  min = 0,
  max,
  disabled = false,
  decrementDisabled = false,
  incrementDisabled = false,
  invalid = false,
  decrementLabel,
  incrementLabel,
}: {
  id: string
  label?: string
  value: string | number
  onChange: (rawValue: string) => void
  onDecrement: () => void
  onIncrement: () => void
  onEnter?: () => void
  min?: number
  max?: number
  disabled?: boolean
  decrementDisabled?: boolean
  incrementDisabled?: boolean
  invalid?: boolean
  decrementLabel: string
  incrementLabel: string
}) {
  return (
    <div>
      {label ? (
        <label
          htmlFor={id}
          className="block text-[13px] leading-[18px] font-medium text-[var(--ink-muted)]"
        >
          {label}
        </label>
      ) : null}
      <div className="mt-2 flex items-center gap-1.5">
        <button
          type="button"
          disabled={disabled || decrementDisabled}
          onClick={onDecrement}
          aria-label={decrementLabel}
          className="inline-flex size-11 sm:size-10 shrink-0 items-center justify-center rounded-[var(--r-control)] border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] transition-colors duration-150 ease-out hover:bg-[var(--surface-muted)] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
        >
          <Minus className="size-4" aria-hidden="true" />
        </button>

        <input
          id={id}
          type="number"
          min={min}
          max={max}
          step={1}
          inputMode="numeric"
          value={value}
          disabled={disabled}
          aria-invalid={invalid}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && onEnter) {
              event.preventDefault()
              onEnter()
            }
          }}
          className={cn(
            'h-11 sm:h-10 w-full min-w-0 rounded-[var(--r-control)] border bg-[var(--surface)] px-2 text-center text-[15px] font-semibold tabular-nums text-[var(--ink)] transition-colors duration-150 ease-out focus:outline-none disabled:opacity-50',
            invalid
              ? 'border-[var(--danger)] focus:border-[var(--danger)]'
              : 'border-[var(--border)] focus:border-[var(--brand)]',
          )}
        />

        <button
          type="button"
          disabled={disabled || incrementDisabled}
          onClick={onIncrement}
          aria-label={incrementLabel}
          className="inline-flex size-11 sm:size-10 shrink-0 items-center justify-center rounded-[var(--r-control)] border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] transition-colors duration-150 ease-out hover:bg-[var(--surface-muted)] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
        >
          <Plus className="size-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}

/**
 * CountUpCurrency: animasi angka mata uang count-up halus (easeOutQuart) saat halaman/komponen dibuka
 * atau saat pengguna beralih antara Rupiah (IDR) dan Dolar (USD).
 * Menghormati prefers-reduced-motion.
 */
export function CountUpCurrency({
  value,
  currency = 'IDR',
  usdRate = 16_300,
  durationMs = 700,
}: {
  value: number
  currency?: 'IDR' | 'USD'
  usdRate?: number
  durationMs?: number
}) {
  const safeIdr = Number.isFinite(value) ? Math.max(0, value) : 0
  const safeRate = usdRate > 0 ? usdRate : 16_300
  const safeTarget =
    currency === 'USD' ? Math.round((safeIdr / safeRate) * 100) / 100 : Math.round(safeIdr)
  const [displayValue, setDisplayValue] = useState(0)
  const fromRef = useRef(0)
  const prevCurrencyRef = useRef(currency)

  useEffect(() => {
    if (prevCurrencyRef.current !== currency) {
      fromRef.current = 0
      prevCurrencyRef.current = currency
    }
    if (typeof window === 'undefined') {
      setDisplayValue(safeTarget)
      fromRef.current = safeTarget
      return
    }
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reducedMotion || safeTarget === 0) {
      setDisplayValue(safeTarget)
      fromRef.current = safeTarget
      return
    }

    const startValue = fromRef.current
    const diff = safeTarget - startValue
    if (Math.abs(diff) < 0.001) {
      setDisplayValue(safeTarget)
      return
    }

    let rafId = 0
    const startTime = performance.now()

    const tick = (now: number) => {
      const elapsed = now - startTime
      const progress = Math.min(1, elapsed / durationMs)
      const eased = 1 - Math.pow(1 - progress, 4)
      const raw = startValue + diff * eased
      const current =
        currency === 'USD' ? Math.round(raw * 100) / 100 : Math.round(raw)
      setDisplayValue(current)
      if (progress < 1) {
        rafId = window.requestAnimationFrame(tick)
      } else {
        fromRef.current = safeTarget
      }
    }

    rafId = window.requestAnimationFrame(tick)
    return () => {
      window.cancelAnimationFrame(rafId)
    }
  }, [safeTarget, currency, durationMs])

  return (
    <span className="tabular-nums">
      {currency === 'USD'
        ? displayValue.toLocaleString('en-US', {
            style: 'currency',
            currency: 'USD',
            minimumFractionDigits: displayValue > 0 ? 2 : 0,
            maximumFractionDigits: 2,
          })
        : Math.round(displayValue).toLocaleString('id-ID', {
            style: 'currency',
            currency: 'IDR',
            maximumFractionDigits: 0,
          })}
    </span>
  )
}
