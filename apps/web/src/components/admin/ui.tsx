import {
  useEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type ReactNode,
} from 'react'
import { cn } from '@/lib/utils'

/**
 * Tombol aksi berbahaya khusus Admin (mis. Tarik stok mitra, Nonaktifkan, Tolak).
 * Menggunakan latar brand-soft + teks brand-deep + border halus (BUKAN merah solid).
 */
export interface AdminDangerButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement> {
  size?: 'sm' | 'md'
}

export function AdminDangerButton({
  size = 'md',
  type = 'button',
  className,
  children,
  ...props
}: AdminDangerButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        'mitra-press inline-flex items-center justify-center gap-2 rounded-[var(--mitra-radius-pill)] border border-[var(--mitra-brand)]/20 bg-[var(--mitra-brand-soft)] font-semibold text-[var(--mitra-brand-deep)] transition-colors hover:border-[var(--mitra-brand)]/35 hover:bg-[var(--mitra-brand)]/15 cursor-pointer disabled:cursor-not-allowed disabled:opacity-45',
        size === 'sm' ? 'min-h-10 px-3.5 text-xs' : 'min-h-11 px-4 text-sm',
        className,
      )}
      {...props}
    >
      {children}
    </button>
  )
}

/** Input & Select class helpers dengan radius 16px, tinggi 44px, token --mitra-*. */
export const adminInputClass =
  'h-11 w-full rounded-[var(--mitra-radius-input)] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] px-3.5 text-sm text-[var(--mitra-ink)] placeholder:text-[var(--mitra-ink-muted)] transition-colors focus:border-[var(--mitra-brand)] focus:outline-none disabled:cursor-not-allowed disabled:bg-[var(--mitra-surface-2)] disabled:text-[var(--mitra-ink-muted)]'

export const adminSelectClass =
  'h-11 rounded-[var(--mitra-radius-input)] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] px-3.5 text-sm font-medium text-[var(--mitra-ink)] transition-colors focus:border-[var(--mitra-brand)] focus:outline-none cursor-pointer disabled:cursor-not-allowed disabled:opacity-50'

export const adminPillSelectClass =
  'h-11 rounded-[var(--mitra-radius-pill)] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] px-4 text-sm font-medium text-[var(--mitra-ink)] transition-colors focus:border-[var(--mitra-brand)] focus:outline-none cursor-pointer disabled:cursor-not-allowed disabled:opacity-50'

/**
 * Animasi count-up halus untuk angka stat dashboard.
 * Menghormati prefers-reduced-motion (langsung tampil tanpa animasi).
 */
export function AdminCountUp({
  value,
  format,
}: {
  value: number
  format?: (val: number) => string
}) {
  const [display, setDisplay] = useState(value)
  const prevRef = useRef(value)

  useEffect(() => {
    if (!Number.isFinite(value)) return
    if (
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      prevRef.current = value
      setDisplay(value)
      return
    }

    const from = prevRef.current
    const to = value
    if (from === to) return

    const duration = 360
    const start = performance.now()
    let rafId = 0

    const step = (now: number) => {
      const elapsed = now - start
      const progress = Math.min(1, elapsed / duration)
      // ease-out cubic
      const eased = 1 - Math.pow(1 - progress, 3)
      const next = from + (to - from) * eased
      setDisplay(progress >= 1 ? to : Math.round(next))
      if (progress < 1) {
        rafId = requestAnimationFrame(step)
      } else {
        prevRef.current = to
      }
    }

    rafId = requestAnimationFrame(step)
    return () => cancelAnimationFrame(rafId)
  }, [value])

  return <>{format ? format(display) : display.toLocaleString('id-ID')}</>
}

/** Skeleton cream-shimmer untuk loading panel/tabel Admin. */
export function AdminSkeletonCard({
  className,
  lines = 3,
}: HTMLAttributes<HTMLDivElement> & { lines?: number }) {
  return (
    <div
      role="status"
      aria-label="Memuat data"
      className={cn(
        'rounded-[var(--mitra-radius-card)] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] p-5 shadow-[var(--mitra-shadow-card)]',
        className,
      )}
    >
      <div className="admin-shimmer h-3 w-24 rounded-full" />
      <div className="admin-shimmer mt-3 h-8 w-40 rounded-xl" />
      {lines > 2 ? (
        <div className="mt-4 space-y-2">
          {Array.from({ length: lines - 2 }).map((_, index) => (
            <div
              key={index}
              className="admin-shimmer h-3 w-full rounded-full"
            />
          ))}
        </div>
      ) : null}
    </div>
  )
}

/** Empty/Error state bersih dengan ikon bulat surface-2 dan teks muted. */
export function AdminEmptyNotice({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon: ReactNode
  title: ReactNode
  description?: ReactNode
  action?: ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center rounded-[var(--mitra-radius-card)] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] px-6 py-10 text-center shadow-[var(--mitra-shadow-card)]',
        className,
      )}
    >
      <span
        className="grid size-12 place-items-center rounded-full bg-[var(--mitra-surface-2)] text-[var(--mitra-ink-muted)]"
        aria-hidden="true"
      >
        {icon}
      </span>
      <p className="mt-3 font-display text-base font-bold text-[var(--mitra-ink)]">
        {title}
      </p>
      {description ? (
        <p className="mt-1 max-w-md text-xs text-[var(--mitra-ink-muted)] sm:text-sm">
          {description}
        </p>
      ) : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  )
}
