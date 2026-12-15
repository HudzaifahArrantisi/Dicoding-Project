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
      <div className="flex min-h-screen">
        {/* Desktop sidebar skeleton matching AdminSidebar */}
        <aside className="hidden w-[248px] shrink-0 border-r border-[var(--border,#ebe3de)] bg-[var(--surface,#ffffff)] p-4 lg:flex lg:flex-col lg:justify-between">
          <div className="space-y-5">
            <div className="flex items-center gap-3 px-1 py-1.5">
              <SkeletonCircle index={0} className="size-9" />
              <div className="flex-1 space-y-1.5">
                <SkeletonLine index={0} className="h-4 w-20" />
                <SkeletonLine index={1} className="h-3 w-24" />
              </div>
            </div>
            <div className="space-y-1.5">
              <SkeletonLine index={1} className="mx-2 h-2.5 w-16" />
              {Array.from({ length: 3 }).map((_item, idx) => (
                <SkeletonBox key={`op-${idx}`} index={idx} className="h-10 w-full rounded-xl" />
              ))}
            </div>
            <div className="space-y-1.5">
              <SkeletonLine index={2} className="mx-2 h-2.5 w-14" />
              {Array.from({ length: 3 }).map((_item, idx) => (
                <SkeletonBox key={`an-${idx}`} index={idx + 3} className="h-10 w-full rounded-xl" />
              ))}
            </div>
          </div>
          <div className="space-y-1.5 border-t border-[var(--border,#ebe3de)] pt-3">
            {Array.from({ length: 3 }).map((_item, idx) => (
              <SkeletonBox key={`bt-${idx}`} index={idx + 6} className="h-9 w-full rounded-xl" />
            ))}
          </div>
        </aside>

        {/* Main content skeleton matching Admin /admin Stok cabang layout */}
        <div className="min-w-0 flex-1 px-4 pt-4 pb-28 sm:px-6 sm:pt-6 sm:pb-14 lg:px-8 lg:pt-8 xl:px-10">
          <div className="mx-auto flex max-w-[var(--content-max,1200px)] flex-col gap-6 lg:gap-8">
            {/* PageHeader: title + Rp/$ USD toggle */}
            <div className="flex items-center justify-between gap-4">
              <SkeletonLine index={0} className="h-7 w-40 rounded-lg" />
              <SkeletonPill index={1} className="h-9 w-28" />
            </div>

            {/* 3 Finance KPI cards with sparkline */}
            <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-3 sm:gap-4">
              {Array.from({ length: 3 }).map((_item, idx) => (
                <div
                  key={`kpi-${idx}`}
                  className="rounded-[var(--r-card,16px)] border border-[var(--border,#ebe3de)] bg-[var(--surface,#ffffff)] p-4 shadow-[var(--shadow-card)] sm:p-5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <SkeletonLine index={idx} className="h-3.5 w-28" />
                    <SkeletonLine index={idx + 1} className="h-3 w-20" />
                  </div>
                  <div className="mt-3 flex items-end justify-between gap-3">
                    <SkeletonLine index={idx + 1} className="h-7 w-36 rounded-lg" />
                    <SkeletonBox index={idx + 2} className="h-9 w-20 rounded-lg" />
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-2">
                    <SkeletonLine index={idx + 2} className="h-3 w-24" />
                    <SkeletonLine index={idx + 3} className="h-3 w-10" />
                  </div>
                </div>
              ))}
            </div>

            {/* Kondisi Operasional Seluruh Cabang bordered card */}
            <div className="rounded-[var(--r-card,16px)] border border-[var(--border,#ebe3de)] bg-[var(--surface,#ffffff)] p-4 shadow-[var(--shadow-card)] sm:p-6">
              <SkeletonLine index={1} className="mb-4 h-5 w-60 rounded-lg" />
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
                {Array.from({ length: 3 }).map((_item, idx) => (
                  <div
                    key={`ops-${idx}`}
                    className="rounded-[var(--r-card,16px)] border border-[var(--border,#ebe3de)] bg-[var(--surface,#ffffff)] p-4 sm:p-5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <SkeletonLine index={idx} className="h-3.5 w-24" />
                      <SkeletonBox index={idx + 1} className="size-8 rounded-[10px]" />
                    </div>
                    <SkeletonLine index={idx + 1} className="mt-3 h-7 w-14 rounded-lg" />
                    <SkeletonLine index={idx + 2} className="mt-2 h-3 w-32" />
                  </div>
                ))}
              </div>
            </div>

            {/* Stok Gudang Pusat Daisuki Inventory bordered card */}
            <div className="rounded-[var(--r-card,16px)] border border-[var(--border,#ebe3de)] bg-[var(--surface,#ffffff)] p-4 shadow-[var(--shadow-card)] sm:p-6">
              <SkeletonLine index={2} className="mb-4 h-5 w-64 rounded-lg" />
              <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3 sm:gap-4">
                {Array.from({ length: 4 }).map((_item, idx) => (
                  <div
                    key={`prod-${idx}`}
                    className="rounded-[var(--r-card,16px)] border border-[var(--border,#ebe3de)] bg-[var(--surface,#ffffff)] p-4 sm:p-5"
                  >
                    <SkeletonLine index={idx} className="h-4 w-32" />
                    <SkeletonLine index={idx + 1} className="mt-3 h-7 w-20 rounded-lg" />
                    <div className="mt-4 border-t border-[var(--border,#ebe3de)] pt-3">
                      <SkeletonLine index={idx + 2} className="mb-2 h-3 w-24" />
                      <SkeletonBox index={idx + 3} className="h-10 w-full rounded-[var(--r-control,10px)]" />
                    </div>
                  </div>
                ))}
              </div>
            </div>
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
      className="mitra-shell min-h-[100dvh] bg-[var(--bg,#faf6f3)]"
    >
      <span className="sr-only">{label}</span>

      {/* Desktop floating right pill nav skeleton matching MitraDesktopPillNav */}
      <aside
        aria-hidden="true"
        className="fixed right-5 top-1/2 z-20 hidden -translate-y-1/2 flex-col items-center gap-2 rounded-full border border-[var(--border,#ebe3de)] bg-[var(--surface,#ffffff)] p-2 shadow-[var(--shadow-card)] lg:flex"
      >
        {Array.from({ length: 4 }).map((_item, idx) => (
          <SkeletonCircle key={`nav-${idx}`} index={idx} className="size-11" />
        ))}
      </aside>

      {/* Main container matching PageShell variant="mitra" */}
      <div className="mx-auto flex w-full max-w-full flex-col gap-6 px-4 pt-5 pb-[calc(112px+env(safe-area-inset-bottom))] sm:px-6 sm:pt-6 md:max-w-[720px] lg:max-w-[var(--content-max-mitra,880px)] lg:gap-8 lg:px-8 lg:pt-8 lg:pb-16">
        {/* 1. Hero Banner + 2. Stok Gudang Pusat wrapper */}
        <div className="sm:space-y-6">
          {/* Hero Card skeleton matching red hero banner */}
          <div className="-mx-4 -mt-5 rounded-b-[28px] bg-[var(--surface-muted,#f6f1ee)] px-5 pt-6 pb-12 sm:mx-0 sm:mt-0 sm:rounded-[24px] sm:border sm:border-[var(--border,#ebe3de)] sm:px-7 sm:py-6">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <SkeletonBox index={0} className="size-9 rounded-[12px]" />
                <SkeletonLine index={0} className="h-5 w-36 rounded-lg" />
              </div>
              <SkeletonPill index={1} className="h-8 w-28" />
            </div>
            <div className="mt-5 border-t border-[var(--border,#ebe3de)] pt-4">
              <SkeletonLine index={1} className="h-3.5 w-44" />
              <SkeletonLine index={2} className="mt-2 h-9 w-52 rounded-lg" />
              <SkeletonLine index={3} className="mt-2 h-3.5 w-36" />
            </div>
          </div>

          {/* 2. Stok Gudang Pusat Daisuki sheet/card */}
          <div className="relative z-10 -mx-4 -mt-7 rounded-t-[26px] border-t border-b border-[var(--border,#ebe3de)] bg-[var(--surface,#ffffff)] px-4 pt-5 pb-5 sm:mx-0 sm:mt-0 sm:rounded-[20px] sm:border sm:px-6 sm:py-6 sm:shadow-[var(--shadow-card)]">
            <SkeletonLine index={1} className="mb-4 h-5 w-52 rounded-lg" />
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
              {Array.from({ length: 4 }).map((_item, idx) => (
                <div
                  key={`central-${idx}`}
                  className="rounded-[var(--r-control,10px)] bg-[var(--surface-muted,#f6f1ee)] px-3.5 py-3"
                >
                  <SkeletonLine index={idx} className="h-3.5 w-24" />
                  <SkeletonLine index={idx + 1} className="mt-2.5 h-6 w-16 rounded-md" />
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* 3. Stok Saya bordered section card */}
        <div className="rounded-[var(--r-card,16px)] border border-[var(--border,#ebe3de)] bg-[var(--surface,#ffffff)] p-4 shadow-[var(--shadow-card)] sm:p-6">
          <div className="mb-4 space-y-1.5">
            <SkeletonLine index={2} className="h-5 w-28 rounded-lg" />
            <SkeletonLine index={3} className="h-3.5 w-72 max-w-full" />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
            {Array.from({ length: 4 }).map((_item, idx) => (
              <div
                key={`my-stock-${idx}`}
                className="rounded-[var(--r-card,16px)] border border-[var(--border,#ebe3de)] bg-[var(--surface,#ffffff)] p-4"
              >
                <div className="flex items-start gap-3">
                  <SkeletonBox index={idx} className="size-16 shrink-0 rounded-xl" />
                  <div className="min-w-0 flex-1 space-y-2">
                    <SkeletonLine index={idx + 1} className="h-4 w-3/4" />
                    <SkeletonLine index={idx + 2} className="h-6 w-20 rounded-md" />
                  </div>
                </div>
                <div className="mt-3.5 border-t border-[var(--border,#ebe3de)] pt-3">
                  <SkeletonBox index={idx + 3} className="h-11 w-full rounded-[var(--r-control,10px)]" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Mobile bottom floating nav skeleton */}
      <div
        aria-hidden="true"
        className="fixed inset-x-4 bottom-4 z-20 flex h-16 items-center justify-around rounded-full border border-[var(--border,#ebe3de)] bg-[var(--surface,#ffffff)] px-4 shadow-[var(--shadow-card)] sm:hidden"
      >
        {Array.from({ length: 4 }).map((_item, idx) => (
          <SkeletonCircle key={`mnav-${idx}`} index={idx} className="size-10" />
        ))}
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
      className="flex min-h-dvh flex-col overflow-x-hidden bg-[var(--mitra-surface,#ffffff)] sm:grid sm:place-items-center sm:bg-[var(--mitra-bg-app,#faf6f3)] sm:px-6 sm:py-8 lg:px-8 lg:py-10"
    >
      <span className="sr-only">{label}</span>
      <div className="w-full sm:max-w-[460px] lg:max-w-[960px]">
        <section className="flex min-h-dvh w-full flex-col sm:min-h-0 sm:overflow-hidden sm:rounded-3xl sm:border sm:border-[var(--mitra-line,#ebe3de)] sm:bg-[var(--mitra-surface,#ffffff)] sm:shadow-[0_14px_40px_-20px_rgba(26,26,46,0.14)] lg:grid lg:min-h-[600px] lg:grid-cols-[0.45fr_0.55fr]">
          {/* Panel Brand Kiri (Desktop >=1024px) */}
          <aside className="hidden flex-col justify-between bg-[var(--surface-muted,#f6f1ee)] p-10 lg:flex">
            <div className="flex items-center gap-2.5">
              <SkeletonLine index={0} className="h-5 w-20 rounded-md" />
              <SkeletonPill index={1} className="h-5 w-20" />
            </div>
            <div className="mt-8 space-y-3">
              <SkeletonLine index={1} className="h-8 w-full rounded-lg" />
              <SkeletonLine index={2} className="h-8 w-4/5 rounded-lg" />
              <SkeletonLine index={3} className="mt-2 h-4 w-full" />
              <SkeletonLine index={4} className="h-4 w-3/4" />
            </div>
            <div className="mt-6 flex items-end justify-center pt-2">
              <SkeletonCircle index={3} className="size-[180px]" />
            </div>
          </aside>

          {/* Header Brand Ringkas Tablet (640px - 1023px) */}
          <div className="hidden items-center justify-between gap-4 bg-[var(--surface-muted,#f6f1ee)] px-7 py-5 sm:flex lg:hidden">
            <div className="min-w-0 space-y-2">
              <div className="flex items-center gap-2">
                <SkeletonLine index={0} className="h-5 w-20 rounded-md" />
                <SkeletonPill index={1} className="h-5 w-16" />
              </div>
              <SkeletonLine index={2} className="h-3.5 w-52" />
            </div>
            <SkeletonCircle index={2} className="size-14 shrink-0" />
          </div>

          {/* Header Brand Mobile (<640px) */}
          <div className="flex flex-col items-center gap-2.5 bg-[var(--surface-muted,#f6f1ee)] px-6 pt-9 pb-8 sm:hidden">
            <SkeletonCircle index={0} className="size-12" />
            <SkeletonLine index={1} className="h-5 w-36 rounded-lg" />
          </div>

          {/* Form Login Kanan / Utama */}
          <div className="flex flex-1 flex-col justify-center px-6 py-7 sm:px-9 sm:py-9 lg:px-12 lg:py-10">
            <div className="space-y-2">
              <SkeletonLine index={0} className="h-7 w-44 rounded-lg" />
              <SkeletonLine index={1} className="h-4 w-64 max-w-full" />
            </div>

            <div className="mt-7 space-y-4">
              <div className="space-y-1.5">
                <SkeletonLine index={1} className="h-3.5 w-16" />
                <SkeletonBox index={2} className="h-11 w-full rounded-xl" />
              </div>
              <div className="space-y-1.5">
                <SkeletonLine index={2} className="h-3.5 w-20" />
                <SkeletonBox index={3} className="h-11 w-full rounded-xl" />
              </div>
              <div className="flex items-center gap-2 pt-1">
                <SkeletonBox index={3} className="size-4 rounded" />
                <SkeletonLine index={4} className="h-3.5 w-44" />
              </div>
              <SkeletonBox index={4} className="mt-2 h-12 w-full rounded-xl" />
            </div>
          </div>
        </section>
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
