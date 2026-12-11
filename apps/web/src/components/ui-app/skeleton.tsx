import React, { useEffect, useRef, useState } from 'react'
import { cn } from '#/lib/utils'

function delayStyle(index: number, stepMs = 45, maxMs = 225): React.CSSProperties {
  return {
    ['--sk-delay' as string]: `${Math.min(index * stepMs, maxMs)}ms`,
  }
}

export function SkeletonBox({
  className,
  index = 0,
}: {
  className?: string
  index?: number
}) {
  return (
    <div
      aria-hidden="true"
      style={delayStyle(index)}
      className={cn(
        'sk-shimmer rounded-[var(--r-control,10px)]',
        className,
      )}
    />
  )
}

export function SkeletonLine({
  className,
  index = 0,
}: {
  className?: string
  index?: number
}) {
  return (
    <SkeletonBox
      index={index}
      className={cn('h-3.5 rounded-full', className)}
    />
  )
}

export function SkeletonCircle({
  className,
  index = 0,
}: {
  className?: string
  index?: number
}) {
  return (
    <SkeletonBox
      index={index}
      className={cn('size-10 shrink-0 rounded-full', className)}
    />
  )
}

export function SkeletonPill({
  className,
  index = 0,
}: {
  className?: string
  index?: number
}) {
  return (
    <SkeletonBox
      index={index}
      className={cn('h-6 w-20 rounded-full', className)}
    />
  )
}

/**
 * Wrapper transisi skeleton -> konten asli dengan anti-flash delay & minimum dwell time.
 * Mencegah kedipan 1-frame ketika data sudah siap di cache dan menganimasikan
 * kemunculan konten dengan crossfade + subtle vertical settle (.sk-reveal).
 */
export function SkeletonTransition({
  isLoading,
  isRefreshing = false,
  skeleton,
  children,
  delayMs = 80,
  minDurationMs = 220,
  className,
}: {
  isLoading: boolean
  isRefreshing?: boolean
  skeleton: React.ReactNode
  children: React.ReactNode
  delayMs?: number
  minDurationMs?: number
  className?: string
}) {
  const [showSkeleton, setShowSkeleton] = useState(isLoading)
  const [hasShownSkeleton, setHasShownSkeleton] = useState(isLoading)
  const shownAtRef = useRef<number | null>(isLoading ? Date.now() : null)

  useEffect(() => {
    if (isLoading) {
      if (showSkeleton) return
      const timer = window.setTimeout(() => {
        shownAtRef.current = Date.now()
        setShowSkeleton(true)
        setHasShownSkeleton(true)
      }, delayMs)
      return () => window.clearTimeout(timer)
    }

    if (!showSkeleton) return
    const elapsed = shownAtRef.current ? Date.now() - shownAtRef.current : minDurationMs
    const remaining = Math.max(0, minDurationMs - elapsed)
    if (remaining === 0) {
      shownAtRef.current = null
      setShowSkeleton(false)
      return
    }
    const timer = window.setTimeout(() => {
      shownAtRef.current = null
      setShowSkeleton(false)
    }, remaining)
    return () => window.clearTimeout(timer)
  }, [isLoading, showSkeleton, delayMs, minDurationMs])

  if (showSkeleton || isLoading) {
    return <div className={className}>{skeleton}</div>
  }

  return (
    <div className={cn(hasShownSkeleton ? 'sk-reveal' : undefined, className)}>
      {isRefreshing ? (
        <div className="sk-refresh-bar mb-2" role="status" aria-label="Memperbarui data" />
      ) : null}
      {children}
    </div>
  )
}

export function SkeletonKpiGrid({
  count = 4,
  label = 'Memuat ringkasan...',
  className,
}: {
  count?: number
  label?: string
  className?: string
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className={cn('grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4', className)}
    >
      <span className="sr-only">{label}</span>
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="rounded-[var(--r-card,16px)] border border-[var(--border,#ebe3de)] bg-[var(--surface,#ffffff)] p-4 shadow-[var(--shadow-card)]"
        >
          <div className="flex items-center justify-between gap-2">
            <SkeletonLine index={idx} className="h-3 w-24" />
            <SkeletonCircle index={idx} className="size-8" />
          </div>
          <SkeletonLine index={idx + 1} className="mt-3.5 h-7 w-32 rounded-lg" />
          <SkeletonLine index={idx + 2} className="mt-2.5 h-3 w-20" />
        </div>
      ))}
    </div>
  )
}

export function SkeletonProductGrid({
  count = 4,
  label = 'Memuat daftar produk...',
  className,
}: {
  count?: number
  label?: string
  className?: string
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className={cn('grid grid-cols-1 gap-3 sm:grid-cols-2', className)}
    >
      <span className="sr-only">{label}</span>
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="rounded-[var(--r-card,16px)] border border-[var(--border,#ebe3de)] bg-[var(--surface,#ffffff)] p-4 shadow-[var(--shadow-card)]"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1 space-y-2">
              <SkeletonLine index={idx} className="h-4 w-3/4" />
              <SkeletonLine index={idx + 1} className="h-3 w-1/2" />
            </div>
            <SkeletonPill index={idx} className="h-6 w-16" />
          </div>
          <div className="mt-4 flex items-center justify-between gap-3 border-t border-[var(--border,#ebe3de)] pt-3">
            <SkeletonLine index={idx + 1} className="h-5 w-24 rounded-md" />
            <SkeletonBox index={idx + 2} className="h-9 w-28 rounded-[var(--r-control,10px)]" />
          </div>
        </div>
      ))}
    </div>
  )
}

export function SkeletonChartCard({
  label = 'Memuat grafik...',
  heightClass = 'h-56',
  className,
}: {
  label?: string
  heightClass?: string
  className?: string
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className={cn(
        'rounded-[var(--r-card,16px)] border border-[var(--border,#ebe3de)] bg-[var(--surface,#ffffff)] p-4 shadow-[var(--shadow-card)]',
        className,
      )}
    >
      <span className="sr-only">{label}</span>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-2">
          <SkeletonLine index={0} className="h-4 w-40" />
          <SkeletonLine index={1} className="h-3 w-56" />
        </div>
        <div className="flex items-center gap-2">
          <SkeletonPill index={1} className="h-8 w-20" />
          <SkeletonPill index={2} className="h-8 w-20" />
        </div>
      </div>
      <div className={cn('mt-4 flex items-end gap-2.5 px-1', heightClass)}>
        {[36, 58, 44, 76, 62, 88, 52, 70, 64, 82].map((pct, idx) => (
          <div
            key={idx}
            style={{ height: `${pct}%`, ...delayStyle(idx, 35, 220) }}
            className="sk-shimmer flex-1 rounded-t-lg"
          />
        ))}
      </div>
    </div>
  )
}

export function SkeletonListCards({
  rows = 4,
  label = 'Memuat daftar...',
  className,
}: {
  rows?: number
  label?: string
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
      {Array.from({ length: rows }).map((_, idx) => (
        <div
          key={idx}
          className="rounded-[var(--r-card,16px)] border border-[var(--border,#ebe3de)] bg-[var(--surface,#ffffff)] p-4 shadow-[var(--shadow-card)]"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <SkeletonCircle index={idx} className="size-10" />
              <div className="min-w-0 flex-1 space-y-2">
                <SkeletonLine index={idx} className="h-4 w-48 max-w-[65%]" />
                <SkeletonLine index={idx + 1} className="h-3 w-32 max-w-[45%]" />
              </div>
            </div>
            <SkeletonPill index={idx + 1} className="h-7 w-20" />
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[var(--border,#ebe3de)] pt-3">
            <SkeletonPill index={idx + 1} className="h-6 w-24" />
            <SkeletonPill index={idx + 2} className="h-6 w-28" />
            <SkeletonPill index={idx + 3} className="ml-auto h-6 w-20" />
          </div>
        </div>
      ))}
    </div>
  )
}

export function SkeletonTableRows({
  rows = 5,
  columns = 4,
  label = 'Memuat tabel...',
  className,
}: {
  rows?: number
  columns?: number
  label?: string
  className?: string
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className={cn(
        'overflow-hidden rounded-[var(--r-card,16px)] border border-[var(--border,#ebe3de)] bg-[var(--surface,#ffffff)]',
        className,
      )}
    >
      <span className="sr-only">{label}</span>
      <div className="grid gap-3 border-b border-[var(--border,#ebe3de)] bg-[var(--surface-muted,#f6f1ee)] px-4 py-3" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
        {Array.from({ length: columns }).map((_, cIdx) => (
          <SkeletonLine key={cIdx} index={cIdx} className="h-3 w-20" />
        ))}
      </div>
      <div className="divide-y divide-[var(--border,#ebe3de)]">
        {Array.from({ length: rows }).map((_row, rIdx) => (
          <div
            key={rIdx}
            className="grid items-center gap-3 px-4 py-3.5"
            style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
          >
            {Array.from({ length: columns }).map((_col, cIdx) => (
              <SkeletonLine
                key={cIdx}
                index={rIdx + cIdx}
                className={cn('h-3.5', cIdx === 0 ? 'w-3/4' : 'w-2/3')}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}

export function SkeletonChatRoom({
  label = 'Memuat percakapan...',
  className,
}: {
  label?: string
  className?: string
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className={cn('flex flex-1 flex-col justify-between gap-4 px-4 py-5 sm:px-6', className)}
    >
      <span className="sr-only">{label}</span>
      <div className="mx-auto w-full max-w-3xl space-y-4">
        {/* Assistant bubble */}
        <div className="flex items-start gap-3">
          <SkeletonCircle index={0} className="size-8" />
          <div className="w-full max-w-[78%] space-y-2 rounded-2xl rounded-tl-md border border-[var(--border,#ebe3de)] bg-[var(--surface,#ffffff)] p-3.5">
            <SkeletonLine index={0} className="h-3.5 w-11/12" />
            <SkeletonLine index={1} className="h-3.5 w-4/5" />
            <SkeletonLine index={2} className="h-3.5 w-2/3" />
          </div>
        </div>
        {/* User bubble */}
        <div className="flex justify-end">
          <div className="w-full max-w-[62%] space-y-2 rounded-2xl rounded-tr-md border border-[var(--border,#ebe3de)] bg-[var(--surface-muted,#f6f1ee)] p-3.5">
            <SkeletonLine index={2} className="h-3.5 w-full" />
            <SkeletonLine index={3} className="h-3.5 w-3/5" />
          </div>
        </div>
        {/* Assistant bubble 2 */}
        <div className="flex items-start gap-3">
          <SkeletonCircle index={3} className="size-8" />
          <div className="w-full max-w-[82%] space-y-2.5 rounded-2xl rounded-tl-md border border-[var(--border,#ebe3de)] bg-[var(--surface,#ffffff)] p-3.5">
            <SkeletonLine index={3} className="h-3.5 w-5/6" />
            <SkeletonLine index={4} className="h-3.5 w-full" />
            <SkeletonBox index={4} className="mt-2 h-20 w-full rounded-xl" />
          </div>
        </div>
      </div>
    </div>
  )
}

export function SkeletonModalBody({
  rows = 3,
  label = 'Memuat detail...',
  className,
}: {
  rows?: number
  label?: string
  className?: string
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className={cn('space-y-3 py-1', className)}
    >
      <span className="sr-only">{label}</span>
      <div className="grid grid-cols-2 gap-2.5">
        <SkeletonBox index={0} className="h-16 rounded-xl" />
        <SkeletonBox index={1} className="h-16 rounded-xl" />
      </div>
      {Array.from({ length: rows }).map((_, idx) => (
        <div
          key={idx}
          className="rounded-xl border border-[var(--border,#ebe3de)] bg-[var(--surface,#ffffff)] p-3.5"
        >
          <div className="flex items-center justify-between gap-2">
            <SkeletonLine index={idx + 1} className="h-3.5 w-40" />
            <SkeletonPill index={idx + 2} className="h-5 w-16" />
          </div>
          <SkeletonLine index={idx + 2} className="mt-2.5 h-3 w-3/4" />
        </div>
      ))}
    </div>
  )
}

export function SkeletonAdminShell({
  label = 'Memeriksa akses admin...',
}: {
  label?: string
}) {
  return (
    <main
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="admin-shell min-h-screen bg-[var(--bg,#faf6f3)] text-[var(--ink,#1c1a24)]"
    >
      <span className="sr-only">{label}</span>
      <div className="mx-auto flex min-h-screen max-w-[1440px]">
        {/* Desktop sidebar skeleton */}
        <aside className="hidden w-[248px] shrink-0 border-r border-[var(--border,#ebe3de)] bg-[var(--surface,#ffffff)] p-4 lg:flex lg:flex-col lg:gap-4">
          <div className="flex items-center gap-3 px-1 py-2">
            <SkeletonCircle index={0} className="size-9" />
            <div className="flex-1 space-y-1.5">
              <SkeletonLine index={0} className="h-4 w-24" />
              <SkeletonLine index={1} className="h-3 w-16" />
            </div>
          </div>
          <div className="space-y-2 pt-2">
            {Array.from({ length: 7 }).map((_, idx) => (
              <SkeletonBox key={idx} index={idx} className="h-10 w-full rounded-xl" />
            ))}
          </div>
        </aside>
        {/* Main content skeleton */}
        <div className="flex-1 p-4 sm:p-6 lg:p-8">
          <div className="mx-auto max-w-[1200px] space-y-6">
            <div className="flex items-center justify-between gap-4">
              <div className="space-y-2">
                <SkeletonLine index={0} className="h-6 w-48 rounded-lg" />
                <SkeletonLine index={1} className="h-3.5 w-64" />
              </div>
              <div className="flex items-center gap-2">
                <SkeletonCircle index={1} className="size-9" />
                <SkeletonPill index={2} className="h-9 w-24" />
              </div>
            </div>
            <SkeletonKpiGrid count={4} label={label} />
            <SkeletonChartCard heightClass="h-52" label={label} />
            <SkeletonProductGrid count={4} label={label} />
          </div>
        </div>
      </div>
    </main>
  )
}

export function SkeletonMitraShell({
  label = 'Memeriksa akses mitra...',
}: {
  label?: string
}) {
  return (
    <main
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="mitra-shell min-h-[100dvh] bg-[var(--bg,#faf6f3)] px-4 pb-24 pt-5 sm:px-6 lg:pr-[120px]"
    >
      <span className="sr-only">{label}</span>
      <div className="mx-auto max-w-[880px] space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div className="space-y-2">
            <SkeletonLine index={0} className="h-6 w-44 rounded-lg" />
            <SkeletonLine index={1} className="h-3.5 w-56" />
          </div>
          <SkeletonCircle index={1} className="size-10" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <SkeletonBox index={1} className="h-24 rounded-[var(--r-card,16px)] border border-[var(--border,#ebe3de)]" />
          <SkeletonBox index={2} className="h-24 rounded-[var(--r-card,16px)] border border-[var(--border,#ebe3de)]" />
        </div>
        <SkeletonProductGrid count={4} label={label} />
      </div>
    </main>
  )
}

export function SkeletonLoginCard({
  label = 'Memeriksa sesi login...',
}: {
  label?: string
}) {
  return (
    <main
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="grid min-h-dvh place-items-center bg-[#faf6f3] px-4 py-8"
    >
      <span className="sr-only">{label}</span>
      <div className="w-full max-w-[420px] rounded-[24px] border border-[#ebe3de] bg-white p-6 shadow-sm sm:p-8">
        <div className="flex flex-col items-center gap-3">
          <SkeletonCircle index={0} className="size-14" />
          <SkeletonLine index={1} className="h-5 w-40" />
          <SkeletonLine index={2} className="h-3.5 w-56" />
        </div>
        <div className="mt-6 space-y-4">
          <div className="space-y-1.5">
            <SkeletonLine index={1} className="h-3 w-20" />
            <SkeletonBox index={2} className="h-11 w-full rounded-xl" />
          </div>
          <div className="space-y-1.5">
            <SkeletonLine index={2} className="h-3 w-24" />
            <SkeletonBox index={3} className="h-11 w-full rounded-xl" />
          </div>
          <SkeletonBox index={4} className="mt-2 h-11 w-full rounded-xl" />
        </div>
      </div>
    </main>
  )
}

export function SkeletonOnboardingSplash({
  label = 'Memuat panduan...',
}: {
  label?: string
}) {
  return (
    <main
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="grid min-h-dvh place-items-center bg-[#faf6f3] px-4 py-8"
    >
      <span className="sr-only">{label}</span>
      <div className="w-full max-w-[480px] rounded-[28px] border border-[#ebe3de] bg-white p-6 shadow-sm sm:p-8">
        <SkeletonBox index={0} className="h-56 w-full rounded-2xl" />
        <div className="mt-6 space-y-2.5 text-center">
          <SkeletonLine index={1} className="mx-auto h-6 w-3/4 rounded-lg" />
          <SkeletonLine index={2} className="mx-auto h-3.5 w-5/6" />
          <SkeletonLine index={3} className="mx-auto h-3.5 w-2/3" />
        </div>
        <div className="mt-6 flex items-center justify-between gap-3">
          <div className="flex gap-1.5">
            <SkeletonPill index={2} className="h-2.5 w-6" />
            <SkeletonPill index={3} className="h-2.5 w-2.5" />
            <SkeletonPill index={4} className="h-2.5 w-2.5" />
          </div>
          <SkeletonBox index={4} className="h-11 w-32 rounded-full" />
        </div>
      </div>
    </main>
  )
}

export function SkeletonAnalysisShell({
  label = 'Memeriksa sesi...',
}: {
  label?: string
}) {
  return (
    <main
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="min-h-dvh bg-[#faf6f3] px-4 py-8 sm:px-8"
    >
      <span className="sr-only">{label}</span>
      <div className="mx-auto max-w-5xl space-y-5">
        <div className="flex items-center justify-between gap-4">
          <div className="space-y-2">
            <SkeletonLine index={0} className="h-6 w-52 rounded-lg" />
            <SkeletonLine index={1} className="h-3.5 w-72" />
          </div>
          <SkeletonPill index={2} className="h-9 w-24" />
        </div>
        <SkeletonListCards rows={4} label={label} />
      </div>
    </main>
  )
}
