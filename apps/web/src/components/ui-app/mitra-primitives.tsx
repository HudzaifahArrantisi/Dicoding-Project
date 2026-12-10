import { useRef, type ReactNode } from 'react'
import { ImagePlus, Store, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { AdminButton } from './primitives'

/**
 * StickyActionBar: bar aksi bawah konsisten.
 * - Mobile/tablet (<1024px): fixed menempel di atas bottom nav (bottom: calc(64px + env(safe-area-inset-bottom)))
 * - Desktop (>=1024px): sticky di bawah konten dalam lebar kolom konten
 */
export function StickyActionBar({
  left,
  right,
  className,
}: {
  left?: ReactNode
  right: ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        'fixed inset-x-3 bottom-[calc(84px+env(safe-area-inset-bottom))] z-20 rounded-[var(--r-card)] border border-[var(--border)] bg-[var(--surface)]/95 px-4 py-3 shadow-[0_8px_24px_rgba(28,26,36,0.08)] backdrop-blur-md lg:sticky lg:inset-x-auto lg:bottom-4 lg:bg-[var(--surface)] lg:px-5 lg:py-3.5 lg:shadow-[var(--shadow-card)] lg:backdrop-blur-none',
        className,
      )}
    >
      <div className="mx-auto flex w-full max-w-[var(--content-max-mitra)] items-center justify-between gap-3">
        {left ? <div className="min-w-0 flex-1">{left}</div> : <div className="flex-1" />}
        <div className="shrink-0">{right}</div>
      </div>
    </div>
  )
}

/**
 * ProductCard: foto 4/3 bg surface-muted (tanpa rotasi/shadow/frame) -> nama (15/600 line-clamp-2)
 * + StatusBadge -> grid stat 2 kolom -> divider 1px -> aksi/stepper di bawah.
 */
export interface ProductCardStat {
  label: string
  value: ReactNode
  unit?: string
}

export function ProductCard({
  imageUrl,
  name,
  badge,
  stats,
  footer,
  highlighted = false,
  className,
  dataTour,
}: {
  imageUrl?: string | null
  name: string
  badge?: ReactNode
  stats: ProductCardStat[]
  footer?: ReactNode
  highlighted?: boolean
  className?: string
  dataTour?: string
}) {
  return (
    <article
      className={cn(
        'flex min-w-0 flex-col justify-between rounded-[var(--r-card)] border bg-[var(--surface)] p-4 shadow-[var(--shadow-card)] transition-colors duration-150 ease-out sm:p-5',
        highlighted ? 'border-[var(--brand)] ring-1 ring-[var(--brand)]' : 'border-[var(--border)]',
        className,
      )}
    >
      <div>
        <div className="flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-[var(--r-control)] bg-[var(--surface-muted)] p-3">
          {imageUrl ? (
            <img
              src={imageUrl}
              alt={name}
              loading="lazy"
              decoding="async"
              className="h-full w-full object-contain"
            />
          ) : (
            <Store className="size-8 text-[var(--ink-muted)]" aria-hidden="true" />
          )}
        </div>

        <div className="mt-3.5 flex items-start justify-between gap-2" data-tour={dataTour}>
          <h3
            className="min-w-0 flex-1 line-clamp-2 text-[15px] leading-[22px] font-semibold text-[var(--ink)]"
            title={name}
          >
            {name}
          </h3>
          {badge ? <div className="shrink-0 pt-0.5">{badge}</div> : null}
        </div>

        <div
          className={cn(
            'mt-3 grid gap-3',
            stats.length === 1 ? 'grid-cols-1' : 'grid-cols-2',
          )}
          aria-live="polite"
        >
          {stats.map((stat) => (
            <div key={stat.label} className="min-w-0">
              <span className="block text-[13px] leading-[18px] font-medium text-[var(--ink-muted)]">
                {stat.label}
              </span>
              <div className="mt-0.5 flex items-baseline gap-1">
                <strong className="text-[20px] leading-[26px] font-bold tabular-nums text-[var(--ink)]">
                  {stat.value}
                </strong>
                {stat.unit ? (
                  <span className="text-[13px] leading-[18px] font-medium text-[var(--ink-muted)]">
                    {stat.unit}
                  </span>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      </div>

      {footer ? (
        <div className="mt-4 border-t border-[var(--border)] pt-3.5">{footer}</div>
      ) : null}
    </article>
  )
}

/**
 * DayStrip: 7 hari (Sen–Min) satu baris, tiap sel min-w-[44px] h-16.
 * State: default (tanpa border), ada log (badge jumlah kecil), terpilih (bg ink teks putih),
 * hari tanpa log (teks muted, tanpa border).
 */
export interface DayStripItem {
  key: string
  dayLabel: string
  dateNumber: number
  logCount: number
  isSelected: boolean
  isToday?: boolean
  ariaLabel?: string
}

export function DayStrip({
  days,
  onSelect,
  className,
}: {
  days: DayStripItem[]
  onSelect: (key: string) => void
  className?: string
}) {
  return (
    <div
      className={cn(
        'admin-no-scrollbar grid grid-cols-7 gap-1 overflow-x-auto sm:gap-2',
        className,
      )}
      role="tablist"
      aria-label="Pilih hari dalam minggu"
    >
      {days.map((day) => {
        const hasLogs = day.logCount > 0
        return (
          <button
            key={day.key}
            type="button"
            role="tab"
            aria-selected={day.isSelected}
            aria-label={day.ariaLabel ?? `${day.dayLabel} tanggal ${day.dateNumber}`}
            onClick={() => onSelect(day.key)}
            className={cn(
              'relative flex h-16 min-w-[44px] cursor-pointer flex-col items-center justify-center gap-0.5 rounded-[var(--r-control)] px-1 transition-colors duration-150 ease-out',
              day.isSelected
                ? 'bg-[var(--ink)] text-white'
                : hasLogs
                  ? 'bg-[var(--surface-muted)] text-[var(--ink)] hover:bg-[var(--border)]/60'
                  : 'bg-transparent text-[var(--ink-muted)] hover:bg-[var(--surface-muted)]/60',
            )}
          >
            <span
              className={cn(
                'text-[12px] leading-[16px] font-medium',
                day.isSelected ? 'text-white/80' : 'text-[var(--ink-muted)]',
              )}
            >
              {day.dayLabel}
            </span>
            <span className="text-[15px] leading-[20px] font-semibold tabular-nums">
              {day.dateNumber}
            </span>
            {hasLogs ? (
              <span
                className={cn(
                  'inline-flex h-4 min-w-4 items-center justify-center rounded-[var(--r-pill)] px-1 text-[12px] leading-none font-semibold tabular-nums',
                  day.isSelected
                    ? 'bg-white/20 text-white'
                    : 'bg-[var(--surface)] text-[var(--ink)]',
                )}
              >
                {day.logCount}
              </span>
            ) : (
              <span className="h-4" aria-hidden="true" />
            )}
          </button>
        )
      })}
    </div>
  )
}

/**
 * LedgerRow: Awal - Keluar = Sisa (atau Awal + Masuk = Sisa).
 * Grid 3 kolom sejajar, label 12 muted di atas, nilai 16/600 tabular di bawah,
 * operator dekoratif (aria-hidden) di antara kolom.
 */
export function LedgerRow({
  startValue,
  deltaLabel,
  deltaValue,
  endValue,
  operator = '−',
  deltaTone = 'neutral',
  unit = 'pcs',
  className,
}: {
  startValue: number
  deltaLabel: string
  deltaValue: number
  endValue: number
  operator?: '−' | '+'
  deltaTone?: 'neutral' | 'success'
  unit?: string
  className?: string
}) {
  return (
    <div
      className={cn(
        'grid grid-cols-[1fr_auto_1fr_auto_1fr] items-center gap-2 rounded-[var(--r-control)] bg-[var(--surface-muted)] px-3 py-2.5 text-center',
        className,
      )}
    >
      <div className="min-w-0">
        <span className="block text-[12px] leading-[16px] font-medium text-[var(--ink-muted)]">
          Awal
        </span>
        <strong className="mt-0.5 block text-[16px] leading-[22px] font-semibold tabular-nums text-[var(--ink)]">
          {startValue.toLocaleString('id-ID')}
          <span className="ml-0.5 text-[12px] font-normal text-[var(--ink-muted)]">
            {unit}
          </span>
        </strong>
      </div>

      <span
        aria-hidden="true"
        className="text-[15px] font-semibold text-[var(--ink-muted)]"
      >
        {operator}
      </span>

      <div className="min-w-0">
        <span className="block text-[12px] leading-[16px] font-medium text-[var(--ink-muted)]">
          {deltaLabel}
        </span>
        <strong
          className={cn(
            'mt-0.5 block text-[16px] leading-[22px] font-semibold tabular-nums',
            deltaTone === 'success' ? 'text-[var(--success)]' : 'text-[var(--ink)]',
          )}
        >
          {Math.abs(deltaValue).toLocaleString('id-ID')}
          <span className="ml-0.5 text-[12px] font-normal text-[var(--ink-muted)]">
            {unit}
          </span>
        </strong>
      </div>

      <span
        aria-hidden="true"
        className="text-[15px] font-semibold text-[var(--ink-muted)]"
      >
        =
      </span>

      <div className="min-w-0">
        <span className="block text-[12px] leading-[16px] font-medium text-[var(--ink-muted)]">
          Sisa
        </span>
        <strong className="mt-0.5 block text-[16px] leading-[22px] font-semibold tabular-nums text-[var(--ink)]">
          {endValue.toLocaleString('id-ID')}
          <span className="ml-0.5 text-[12px] font-normal text-[var(--ink-muted)]">
            {unit}
          </span>
        </strong>
      </div>
    </div>
  )
}

/**
 * FileDropzone: area upload foto dengan border dashed 1px, ikon, teks 14 + hint 13 muted,
 * tombol "Pilih foto" bergaya outline (tanpa input file native), preview thumbnail + nama file + tombol hapus.
 */
export function FileDropzone({
  previewUrl,
  fileName,
  accept = 'image/*',
  hint = 'Format JPG, PNG, atau WebP · maks. 5 MB',
  buttonLabel = 'Pilih foto',
  disabled = false,
  loading = false,
  onFileSelect,
  onRemove,
  className,
}: {
  previewUrl?: string | null
  fileName?: string | null
  accept?: string
  hint?: string
  buttonLabel?: string
  disabled?: boolean
  loading?: boolean
  onFileSelect: (file: File) => void
  onRemove?: () => void
  className?: string
}) {
  const inputRef = useRef<HTMLInputElement>(null)

  return (
    <div
      className={cn(
        'rounded-[var(--r-card)] border border-dashed border-[var(--border)] bg-[var(--surface-muted)]/55 p-4 transition-colors duration-150',
        className,
      )}
    >
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        disabled={disabled || loading}
        className="sr-only"
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) onFileSelect(file)
          e.target.value = ''
        }}
      />

      {previewUrl ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-[var(--r-control)] border border-[var(--border)] bg-[var(--surface)]">
            <img
              src={previewUrl}
              alt={fileName ?? 'Pratinjau foto'}
              className="h-full w-full object-cover"
            />
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[14px] leading-[20px] font-semibold text-[var(--ink)]">
              {fileName || 'Foto terpilih'}
            </p>
            <p className="mt-0.5 text-[13px] leading-[18px] text-[var(--ink-muted)]">
              {hint}
            </p>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <AdminButton
                variant="outline"
                size="sm"
                disabled={disabled || loading}
                onClick={() => inputRef.current?.click()}
              >
                Ganti foto
              </AdminButton>
              {onRemove ? (
                <AdminButton
                  variant="danger-soft"
                  size="sm"
                  disabled={disabled || loading}
                  onClick={onRemove}
                  aria-label="Hapus foto"
                >
                  <Trash2 className="size-4" aria-hidden="true" />
                  <span>Hapus</span>
                </AdminButton>
              ) : null}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center py-3 text-center">
          <span
            className="grid size-10 place-items-center rounded-[var(--r-control)] bg-[var(--surface)] text-[var(--ink-muted)]"
            aria-hidden="true"
          >
            <ImagePlus className="size-5" />
          </span>
          <p className="mt-2.5 text-[14px] leading-[20px] font-medium text-[var(--ink)]">
            Unggah foto bukti penerimaan barang
          </p>
          <p className="mt-0.5 text-[13px] leading-[18px] text-[var(--ink-muted)]">
            {hint}
          </p>
          <AdminButton
            variant="outline"
            size="sm"
            disabled={disabled || loading}
            onClick={() => inputRef.current?.click()}
            className="mt-3"
          >
            {loading ? 'Memproses foto...' : buttonLabel}
          </AdminButton>
        </div>
      )}
    </div>
  )
}
