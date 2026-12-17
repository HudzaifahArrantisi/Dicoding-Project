import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, ArrowRight, X } from 'lucide-react'
import type { MitraTour } from '@/lib/api/assistant'

export type MitraTab = 'stocks' | 'order' | 'history' | 'logs' | 'profile'

type TourStep = { tab: MitraTab; target: string; fallback?: string; title: string; description: string }

const tours: Record<MitraTour, TourStep[]> = {
  restock: [
    { tab: 'stocks', target: 'central-stock-card', title: 'Cek stok gudang pusat', description: 'Pastikan stok siap kirim tersedia sebelum memesan.' },
    { tab: 'order', target: 'restock-item-input', title: 'Pilih produk & jumlah', description: 'Isi jumlah kebutuhan sesuai ketersediaan stok pusat.' },
    { tab: 'order', target: 'restock-note-input', title: 'Catatan (opsional)', description: 'Tambahkan instruksi pengiriman untuk admin bila perlu.' },
    { tab: 'order', target: 'submit-order-button', title: 'Kirim pengajuan', description: 'Periksa ringkasan lalu kirim agar ditinjau admin.' },
  ],
  stock_report: [
    { tab: 'stocks', target: 'daily-report-card', title: 'Sisa stok toko', description: 'Menampilkan stok fisik terakhir yang tercatat di sistem.' },
    { tab: 'stocks', target: 'daily-report-counter', fallback: 'daily-report-card', title: 'Sesuaikan jumlah fisik', description: 'Ubah angka sesuai sisa barang nyata di rak toko.' },
    { tab: 'stocks', target: 'stock-status-badge', fallback: 'daily-report-card', title: 'Indikator status stok', description: 'Hijau aman, kuning menipis, merah kritis.' },
    { tab: 'stocks', target: 'save-stock-button', fallback: 'daily-report-card', title: 'Simpan laporan', description: 'Tekan simpan setelah angka stok diperbarui.' },
  ],
  delivery: [
    { tab: 'history', target: 'order-history-list', title: 'Riwayat pesanan', description: 'Cari pesanan berstatus Dalam Pengiriman.' },
    { tab: 'history', target: 'delivery-order-card', fallback: 'order-history-list', title: 'Pilih paket yang tiba', description: 'Buka kartu pesanan untuk mulai konfirmasi.' },
    { tab: 'history', target: 'delivery-confirm-button', fallback: 'order-history-list', title: 'Buka pemindai resi', description: 'Tekan Scan Barcode saat paket fisik diterima.' },
    { tab: 'history', target: 'delivery-scanner-viewfinder', title: 'Arahkan ke barcode', description: 'Posisikan kamera ke QR/barcode pada resi paket.' },
    { tab: 'history', target: 'delivery-scanner-photo', title: 'Atau unggah foto', description: 'Gunakan foto resi jika kamera tidak tersedia.' },
    { tab: 'history', target: 'delivery-scanner-manual', title: 'Input kode manual', description: 'Ketik kode resi di dus bila barcode tidak terbaca.' },
    { tab: 'history', target: 'delivery-scanner-verify', title: 'Verifikasi penerimaan', description: 'Konfirmasi untuk menyelesaikan pesanan & menambah stok.' },
  ],
  logs: [
    { tab: 'history', target: 'order-history-list', title: 'Status pesanan', description: 'Pantau progres pesanan serta catatan dari admin.' },
    { tab: 'logs', target: 'logs-tab', fallback: 'stock-log-panel', title: 'Log mutasi stok', description: 'Lihat riwayat laporan fisik dan barang restock masuk.' },
  ],
  profile: [
    { tab: 'profile', target: 'profile-section', title: 'Data kontak toko', description: 'Pastikan nama PIC, nomor HP, dan alamat sudah benar.' },
    { tab: 'profile', target: 'profile-region', fallback: 'profile-section', title: 'Wilayah pengiriman', description: 'Lengkapi provinsi hingga kelurahan lalu simpan.' },
  ],
}

function visibleTarget(name: string): HTMLElement | null {
  const candidates = document.querySelectorAll<HTMLElement>(`[data-tour="${name}"]`)
  return Array.from(candidates).find((element) => {
    const rect = element.getBoundingClientRect()
    return rect.width > 0 && rect.height > 0
  }) ?? null
}

export function MitraProductTour({
  tour,
  onClose,
  onTabChange,
  onDeliveryStepChange,
}: {
  tour: MitraTour
  onClose: () => void
  onTabChange: (tab: MitraTab) => void
  onDeliveryStepChange: (step: number) => void
}) {
  const [index, setIndex] = useState(0)
  const [rect, setRect] = useState<DOMRect | null>(null)
  const [usingFallback, setUsingFallback] = useState(false)
  const [isLocating, setIsLocating] = useState(true)
  const [isScrolling, setIsScrolling] = useState(false)
  const [dialogHeight, setDialogHeight] = useState(240)
  const [viewport, setViewport] = useState({ width: 375, height: 800 })
  const [reducedMotion, setReducedMotion] = useState(false)
  const closeRef = useRef<HTMLButtonElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const previousTabRef = useRef<MitraTab | null>(null)
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const dialogHeightRef = useRef(dialogHeight)
  dialogHeightRef.current = dialogHeight
  const step = tours[tour][index]

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const updateMotion = () => setReducedMotion(media.matches)
    const updateViewport = () => setViewport({
      width: window.visualViewport?.width ?? window.innerWidth,
      height: window.visualViewport?.height ?? window.innerHeight,
    })
    updateMotion()
    updateViewport()
    media.addEventListener('change', updateMotion)
    window.addEventListener('resize', updateViewport)
    window.visualViewport?.addEventListener('resize', updateViewport)
    return () => {
      media.removeEventListener('change', updateMotion)
      window.removeEventListener('resize', updateViewport)
      window.visualViewport?.removeEventListener('resize', updateViewport)
    }
  }, [])

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    closeRef.current?.focus()
    return () => previous?.focus()
  }, [])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      } else if (event.key === 'ArrowRight') {
        event.preventDefault()
        setIndex((value) => (value >= tours[tour].length - 1 ? value : value + 1))
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault()
        setIndex((value) => Math.max(0, value - 1))
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose, tour])

  useEffect(() => {
    const el = dialogRef.current
    if (!el) return
    const update = () => {
      setDialogHeight(el.offsetHeight || 240)
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [index])

  useEffect(() => {
    const isTabSwitching = previousTabRef.current !== null && previousTabRef.current !== step.tab
    previousTabRef.current = step.tab

    onTabChange(step.tab)
    onDeliveryStepChange(tour === 'delivery' ? index : -1)

    if (isTabSwitching) {
      setRect(null)
    }
    setUsingFallback(false)
    setIsLocating(true)

    let attempts = 0
    const timers = new Set<ReturnType<typeof setTimeout>>()
    let active = true
    let scrolledElement: HTMLElement | null = null
    const schedule = (callback: () => void, delay: number) => {
      const timer = setTimeout(() => {
        timers.delete(timer)
        callback()
      }, delay)
      timers.add(timer)
    }

    const measure = () => {
      if (!active) return
      const target = visibleTarget(step.target)
      const fallback = target ? null : (step.fallback ? visibleTarget(step.fallback) : null)
      const element = target ?? fallback
      if (element) {
        if (scrolledElement !== element) {
          scrolledElement = element
          element.scrollIntoView({ block: window.innerWidth < 640 ? 'start' : 'center', behavior: reducedMotion ? 'auto' : 'smooth' })
          schedule(() => {
            const bounds = element.getBoundingClientRect()
            const mobile = window.innerWidth < 640
            const visibleBottom = (window.visualViewport?.height ?? window.innerHeight) - (mobile ? 92 + dialogHeightRef.current + 24 : 24)
            if (mobile && bounds.top < 20 && bounds.height < visibleBottom - 20) {
              window.scrollBy({ top: bounds.top - 20, behavior: reducedMotion ? 'auto' : 'smooth' })
            } else if (mobile && bounds.bottom > visibleBottom) {
              window.scrollBy({ top: bounds.bottom - visibleBottom, behavior: reducedMotion ? 'auto' : 'smooth' })
            }
            refresh()
          }, reducedMotion ? 30 : 360)
        }
        const bounds = element.getBoundingClientRect()
        setRect(bounds)
        setUsingFallback(Boolean(fallback))
        setIsLocating(false)
      } else if (isTabSwitching) {
        setRect(null)
      }
      if (!target && attempts < 35) {
        attempts += 1
        schedule(measure, 150)
      } else if (!element) {
        setIsLocating(false)
      }
    }

    schedule(measure, isTabSwitching ? 120 : 30)

    let rafId: number | null = null
    const refresh = () => {
      if (rafId !== null) return
      rafId = requestAnimationFrame(() => {
        rafId = null
        if (!active) return
        const target = visibleTarget(step.target) ?? (step.fallback ? visibleTarget(step.fallback) : null)
        if (target) {
          setRect(target.getBoundingClientRect())
          setUsingFallback(target.dataset.tour !== step.target)
        }
      })
    }

    const handleScroll = () => {
      setIsScrolling(true)
      if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current)
      scrollTimerRef.current = setTimeout(() => {
        setIsScrolling(false)
      }, 120)
      refresh()
    }

    window.addEventListener('resize', refresh, { passive: true })
    window.addEventListener('scroll', handleScroll, { passive: true, capture: true })
    window.visualViewport?.addEventListener('resize', refresh)
    window.visualViewport?.addEventListener('scroll', refresh)

    return () => {
      active = false
      timers.forEach(clearTimeout)
      if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current)
      if (rafId !== null) cancelAnimationFrame(rafId)
      window.removeEventListener('resize', refresh)
      window.removeEventListener('scroll', handleScroll, true)
      window.visualViewport?.removeEventListener('resize', refresh)
      window.visualViewport?.removeEventListener('scroll', refresh)
    }
  }, [index, step, tour, onTabChange, onDeliveryStepChange, reducedMotion])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
      if (event.key !== 'Tab' || !dialogRef.current) return
      const controls = Array.from(dialogRef.current.querySelectorAll<HTMLElement>('button:not([disabled])'))
      if (!controls.length) return
      const first = controls[0]
      const last = controls[controls.length - 1]
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const last = index === tours[tour].length - 1

  const vh = viewport.height
  const vw = viewport.width
  const isMobile = vw < 640
  const isTablet = vw >= 640 && vw < 1024
  const isCompact = isMobile || isTablet
  const isScannerStep = step.target.startsWith('delivery-scanner-')
  const topSafeBoundary = 16
  const bottomSafeBoundary = isMobile ? 16 : 24
  const sheetAtTop = Boolean(
    isCompact &&
    !isScannerStep &&
    rect &&
    rect.top > vh - bottomSafeBoundary - dialogHeight - 24 &&
    rect.top > dialogHeight + 32 &&
    rect.bottom < vh - bottomSafeBoundary,
  )
  const spotlightTop = sheetAtTop ? dialogHeight + 24 : 0
  const spotlightBottom = isCompact && !sheetAtTop ? vh - bottomSafeBoundary - dialogHeight - 16 : vh - bottomSafeBoundary
  const dialogW = isMobile ? Math.min(420, vw - 24) : isTablet ? Math.min(440, vw - 32) : Math.min(360, vw - 32)
  const minDialogTop = topSafeBoundary
  const maxDialogTop = Math.max(topSafeBoundary, vh - bottomSafeBoundary - dialogHeight)

  const isTargetInViewport = Boolean(
    rect &&
    rect.bottom > topSafeBoundary &&
    rect.top < vh - bottomSafeBoundary &&
    (isScannerStep || (rect.top >= spotlightTop && rect.top < spotlightBottom)),
  )

  let placeAbove = false
  let placeSide = false
  let clampedTop = maxDialogTop
  let leftPos = Math.max(12, Math.min(vw - dialogW - 12, (vw - dialogW) / 2))
  let arrowLeft = 24

  if (rect && typeof window !== 'undefined' && !isCompact) {
    const modalRightSpace = vw - (rect.right + 28)
    const modalLeftSpace = rect.left - 28
    if (isScannerStep && (modalRightSpace >= dialogW + 16 || modalLeftSpace >= dialogW + 16)) {
      // Pada desktop saat modal Scan QR terbuka, posisikan kartu panduan di sisi kanan/kiri modal agar tidak menutupi modal
      placeSide = true
      leftPos = modalRightSpace >= dialogW + 16
        ? Math.min(vw - dialogW - 16, rect.right + 28)
        : Math.max(16, rect.left - dialogW - 28)
      const centeredY = rect.top + rect.height / 2 - dialogHeight / 2
      clampedTop = Math.max(minDialogTop, Math.min(maxDialogTop, centeredY))
    } else {
      const targetCenterX = rect.left + rect.width / 2
      leftPos = Math.max(12, Math.min(vw - dialogW - 12, targetCenterX - dialogW / 2))
      arrowLeft = Math.max(20, Math.min(dialogW - 20, targetCenterX - leftPos))

      if (isTargetInViewport) {
        const spaceAbove = rect.top - topSafeBoundary
        const spaceBelow = vh - bottomSafeBoundary - rect.bottom

        if (spaceBelow >= dialogHeight + 12) {
          placeAbove = false
          clampedTop = Math.max(minDialogTop, Math.min(maxDialogTop, rect.bottom + 12))
        } else if (spaceAbove >= dialogHeight + 12) {
          placeAbove = true
          clampedTop = Math.max(minDialogTop, Math.min(maxDialogTop, rect.top - dialogHeight - 12))
        } else {
          const preferAbove = spaceAbove >= spaceBelow
          placeAbove = preferAbove
          const desiredTop = preferAbove ? rect.top - dialogHeight - 12 : rect.bottom + 12
          clampedTop = Math.max(minDialogTop, Math.min(maxDialogTop, desiredTop))
        }
      } else if (rect.bottom <= topSafeBoundary) {
        clampedTop = maxDialogTop
        placeAbove = false
      } else {
        clampedTop = minDialogTop
        placeAbove = false
      }
    }
  }

  const dialogPositionStyle: React.CSSProperties = isCompact
    ? {
        ...(sheetAtTop
          ? { top: 'max(12px, env(safe-area-inset-top))' }
          : { bottom: 'max(12px, env(safe-area-inset-bottom))' }),
        left: '50%',
        transform: 'translateX(-50%)',
        width: `${dialogW}px`,
        maxHeight: 'min(42dvh, 300px)',
      }
    : rect
    ? {
        top: `${clampedTop}px`,
        left: `${leftPos}px`,
        width: `${dialogW}px`,
        maxHeight: `min(85dvh, calc(100dvh - ${topSafeBoundary + bottomSafeBoundary}px))`,
      }
    : {}

  const content = (
    <div className="pointer-events-none fixed inset-0 z-[100] font-sans" role="dialog" aria-modal="false" aria-labelledby="mitra-tour-title" aria-describedby="mitra-tour-description">
      {rect && isTargetInViewport ? (
        <div
          className={`pointer-events-none fixed rounded-xl border-2 border-amber-500 bg-amber-400/5 ring-4 ring-amber-400/30 will-change-[top,left,width,height] ${
            isScrolling || reducedMotion
              ? 'transition-none'
              : 'transition-[top,left,width,height] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]'
          }`}
          style={{
            left: Math.max(4, rect.left - 6),
            top: Math.max(4, rect.top - 6),
            width: rect.width + 12,
            height: rect.height + 12,
          }}
          aria-hidden="true"
        />
      ) : null}
      <div
        ref={dialogRef}
        style={dialogPositionStyle}
        className={`pointer-events-auto fixed z-10 overflow-y-auto rounded-2xl border border-line bg-surface p-4 shadow-2xl ring-1 ring-ink-900/10 sm:p-5 ${
          isScrolling || reducedMotion
            ? 'transition-none'
            : 'transition-[top,left,bottom,transform,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]'
        } ${
          rect || isCompact
            ? ''
            : 'inset-x-3 bottom-[max(12px,env(safe-area-inset-bottom))] mx-auto max-h-[min(42dvh,300px)] max-w-md sm:bottom-6'
        }`}
      >
        {rect && isTargetInViewport && !isCompact && !placeSide ? (
          <div
            className={`pointer-events-none absolute size-3.5 rotate-45 bg-surface transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              placeAbove
                ? '-bottom-1.5 border-r border-b border-line shadow-2xs'
                : '-top-1.5 border-l border-t border-line shadow-2xs'
            }`}
            style={{ left: `${arrowLeft}px`, transform: 'translateX(-50%) rotate(45deg)' }}
            aria-hidden="true"
          />
        ) : null}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center rounded-full bg-ink-100/90 px-2.5 py-0.5 text-[11px] font-bold tabular-nums text-ink-800">
              {index + 1} / {tours[tour].length}
            </span>
            <div className="flex items-center gap-1" aria-hidden="true">
              {tours[tour].map((_, dotIdx) => (
                <span
                  key={dotIdx}
                  className={`h-1.5 rounded-full transition-all duration-200 ${
                    dotIdx === index
                      ? 'w-4 bg-ink-900'
                      : dotIdx < index
                        ? 'w-1.5 bg-ink-400'
                        : 'w-1.5 bg-ink-200'
                  }`}
                />
              ))}
            </div>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Tutup panduan"
            className="grid size-10 shrink-0 place-items-center rounded-full text-ink-600 transition-all hover:bg-ink-100 hover:text-ink-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900 active:scale-95"
          >
            <X className="size-4" />
          </button>
        </div>
        <div key={index} className={reducedMotion ? '' : 'animate-in fade-in slide-in-from-bottom-1 duration-200'}>
          <h2 id="mitra-tour-title" className="mt-2 font-display text-[15px] sm:text-base font-bold text-ink-900 leading-snug">
            {step.title}
          </h2>
          <p id="mitra-tour-description" className="mt-1 text-[13px] leading-relaxed text-text">
            {step.description}
          </p>
        </div>
        {!rect && isLocating ? (
          <p className="mt-2 text-xs text-muted" role="status">Menyiapkan sorotan...</p>
        ) : null}
        {usingFallback || (!rect && !isLocating) ? (
          <p className="mt-2 text-xs text-muted">
            Bagian ini sedang tidak aktif. Tekan Lanjut untuk langkah berikutnya.
          </p>
        ) : null}
        {rect && !isTargetInViewport ? (
          <p className="mt-2 text-xs text-muted">
            Elemen di luar layar — gulir atau tekan Lanjut.
          </p>
        ) : null}
        <div className="mt-4 flex items-center justify-between gap-3 pt-2 border-t border-line/60">
          <button
            type="button"
            onClick={() => setIndex((value) => Math.max(0, value - 1))}
            disabled={index === 0}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line px-3.5 text-xs sm:text-sm font-semibold text-ink-700 disabled:opacity-30 hover:bg-ink-50 active:scale-98 transition-all focus-visible:outline-2 focus-visible:outline-ink-700"
          >
            <ArrowLeft className="size-3.5" /> Mundur
          </button>
          <button
            type="button"
            onClick={last ? onClose : () => setIndex((value) => value + 1)}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-ink-900 px-4.5 text-xs sm:text-sm font-semibold text-white hover:bg-ink-800 active:scale-98 shadow-sm transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900"
          >
            {last ? 'Selesai' : 'Lanjut'}
            {last ? null : <ArrowRight className="size-3.5" />}
          </button>
        </div>
      </div>
    </div>
  )

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content
}
