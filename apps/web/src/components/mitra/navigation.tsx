import { useEffect, useRef, useState } from 'react'
import {
  History,
  LogOut,
  MessageSquare,
  PackagePlus,
  Store,
  Truck,
  User,
  type LucideIcon,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import type { MitraTab } from '@/components/inventory/mitra-product-tour'

export type MitraPortalTab = MitraTab | 'chat'

interface MitraNavItem {
  id: MitraPortalTab
  label: string
  shortLabel: string
  Icon: LucideIcon
}

const DESKTOP_ITEMS: MitraNavItem[] = [
  { id: 'stocks', label: 'Stok saya', shortLabel: 'Stok saya', Icon: Store },
  { id: 'order', label: 'Pesan', shortLabel: 'Pesan', Icon: PackagePlus },
  { id: 'history', label: 'Lacak', shortLabel: 'Lacak', Icon: Truck },
  { id: 'logs', label: 'Log stok', shortLabel: 'Log stok', Icon: History },
  { id: 'profile', label: 'Profil', shortLabel: 'Profil', Icon: User },
  { id: 'chat', label: 'Chat AI', shortLabel: 'Chat AI', Icon: MessageSquare },
]

const MOBILE_ITEMS: MitraNavItem[] = [
  { id: 'stocks', label: 'Stok saya', shortLabel: 'Stok saya', Icon: Store },
  { id: 'order', label: 'Pesan', shortLabel: 'Pesan', Icon: PackagePlus },
  { id: 'history', label: 'Lacak', shortLabel: 'Lacak', Icon: Truck },
  { id: 'logs', label: 'Log stok', shortLabel: 'Log stok', Icon: History },
  { id: 'chat', label: 'Chat AI', shortLabel: 'Chat AI', Icon: MessageSquare },
]

/**
 * Mobile/Tablet (<1024px) Topbar (56px, sticky):
 * Logo + nama mitra di kiri, avatar di kanan yang membuka menu Profil + Keluar.
 */
export function MitraMobileTopbar({
  partnerName,
  photoUrl,
  activeTab,
  onSelectProfile,
  onLogout,
}: {
  partnerName: string
  photoUrl?: string | null
  activeTab: MitraPortalTab
  onSelectProfile: () => void
  onLogout: () => void
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!menuOpen) return
    const handlePointerDown = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false)
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [menuOpen])

  const initial = (partnerName.trim()[0] || 'M').toUpperCase()

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--surface)] px-4 pt-[env(safe-area-inset-top)] lg:hidden">
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-[var(--r-control)] border border-[var(--border)] bg-[var(--brand-soft)] p-1">
          <img
            src="/icons/Maskot%20Camilan%20Daisuki%20Ceria.png"
            alt="Daisuki"
            className="size-full object-contain"
          />
        </span>
        <span className="truncate text-[15px] leading-[22px] font-semibold text-[var(--ink)]">
          {partnerName || 'Portal Mitra'}
        </span>
      </div>

      <div ref={menuRef} className="relative shrink-0">
        <button
          type="button"
          onClick={() => setMenuOpen((prev) => !prev)}
          aria-label="Menu akun mitra"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          className={cn(
            'grid size-11 cursor-pointer place-items-center rounded-full border transition-colors duration-150',
            activeTab === 'profile' || menuOpen
              ? 'border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--brand)]'
              : 'border-[var(--border)] bg-[var(--surface-muted)] text-[var(--ink)] hover:border-[var(--ink-muted)]/40',
          )}
        >
          {photoUrl ? (
            <img
              src={photoUrl}
              alt={partnerName}
              className="size-9 rounded-full object-cover"
            />
          ) : (
            <span className="text-[13px] font-semibold">{initial}</span>
          )}
        </button>

        {menuOpen ? (
          <div
            role="menu"
            aria-label="Menu akun"
            className="absolute right-0 mt-2 w-48 overflow-hidden rounded-[var(--r-card)] border border-[var(--border)] bg-[var(--surface)] p-1.5 shadow-[var(--shadow-modal)]"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false)
                onSelectProfile()
              }}
              className={cn(
                'flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-[var(--r-control)] px-3 text-left text-[14px] font-medium transition-colors duration-150',
                activeTab === 'profile'
                  ? 'bg-[var(--brand-soft)] font-semibold text-[var(--brand)]'
                  : 'text-[var(--ink)] hover:bg-[var(--surface-muted)]',
              )}
            >
              <User className="size-4 shrink-0" aria-hidden="true" />
              <span>Profil</span>
            </button>
            <div className="my-1 h-px bg-[var(--border)]" role="separator" />
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false)
                onLogout()
              }}
              className="flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-[var(--r-control)] px-3 text-left text-[14px] font-medium text-[var(--danger)] transition-colors duration-150 hover:bg-[var(--danger-soft)]"
            >
              <LogOut className="size-4 shrink-0" aria-hidden="true" />
              <span>Keluar</span>
            </button>
          </div>
        ) : null}
      </div>
    </header>
  )
}

/**
 * Mobile/Tablet (<1024px) Fixed Bottom Nav:
 * Tinggi 64px + safe-area, bg surface, border-top 1px, 5 item utama (Stok saya, Pesan, Lacak, Log stok, Chat AI).
 * Label 12px, aktif = ikon + teks brand + indikator garis 2px di atas.
 */
export function MitraMobileBottomNav({
  activeTab,
  onSelectTab,
  trackingNotificationCount = 0,
}: {
  activeTab: MitraPortalTab
  onSelectTab: (tab: MitraPortalTab) => void
  trackingNotificationCount?: number
}) {
  return (
    <nav
      aria-label="Navigasi utama mitra"
      className="fixed inset-x-0 bottom-0 z-30 grid h-[calc(64px+env(safe-area-inset-bottom))] grid-cols-5 border-t border-[var(--border)] bg-[var(--surface)] pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      {MOBILE_ITEMS.map(({ id, shortLabel, label, Icon }) => {
        const isActive = activeTab === id
        return (
          <button
            key={id}
            type="button"
            data-tour={id === 'logs' ? 'logs-tab' : undefined}
            onClick={() => onSelectTab(id)}
            aria-current={isActive ? 'page' : undefined}
            aria-label={label}
            className={cn(
              'relative flex h-16 min-w-0 cursor-pointer flex-col items-center justify-center gap-1 px-1 transition-colors duration-150 ease-out',
              isActive
                ? 'font-semibold text-[var(--brand)]'
                : 'font-medium text-[var(--ink-muted)] hover:text-[var(--ink)]',
            )}
          >
            {isActive ? (
              <span
                aria-hidden="true"
                className="absolute inset-x-3 top-0 h-0.5 rounded-b-full bg-[var(--brand)]"
              />
            ) : null}
            <span className="relative">
              <Icon className="size-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              {id === 'history' && trackingNotificationCount > 0 ? (
                <span
                  className="absolute -right-2.5 -top-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-[var(--r-pill)] bg-[var(--brand)] px-1 text-[12px] leading-none font-semibold tabular-nums text-white"
                  aria-label={`${trackingNotificationCount} pesanan perlu ditindaklanjuti`}
                >
                  {trackingNotificationCount > 99 ? '99+' : trackingNotificationCount}
                </span>
              ) : null}
            </span>
            <span className="max-w-full truncate text-[12px] leading-[16px]">
              {shortLabel}
            </span>
          </button>
        )
      })}
    </nav>
  )
}

/**
 * Desktop (>=1024px) Floating Vertical Pill Nav:
 * Fixed right-6 (24px), vertically centered, lebar 72px, item 56x56 radius 14,
 * ikon 20 + label 12/500, gap 4. "Keluar" terpisah sebagai pill di bawahnya.
 */
export function MitraDesktopPillNav({
  activeTab,
  onSelectTab,
  onLogout,
  trackingNotificationCount = 0,
}: {
  activeTab: MitraPortalTab
  onSelectTab: (tab: MitraPortalTab) => void
  onLogout: () => void
  trackingNotificationCount?: number
}) {
  return (
    <div className="pointer-events-none fixed right-6 top-1/2 z-30 hidden -translate-y-1/2 flex-col items-center gap-2.5 lg:flex">
      <nav
        aria-label="Menu mitra"
        className="pointer-events-auto flex w-[84px] flex-col items-center gap-1.5 rounded-[20px] border border-[var(--border)] bg-[var(--surface)] p-2 shadow-[var(--shadow-card)]"
      >
        {DESKTOP_ITEMS.map(({ id, label, shortLabel, Icon }) => {
          const isActive = activeTab === id
          return (
            <button
              key={id}
              type="button"
              data-tour={id === 'logs' ? 'logs-tab' : undefined}
              onClick={() => onSelectTab(id)}
              aria-current={isActive ? 'page' : undefined}
              aria-label={label}
              title={label}
              className={cn(
                'group relative flex h-14 w-[68px] shrink-0 cursor-pointer flex-col items-center justify-center gap-1 rounded-[14px] px-1 transition-colors duration-150 ease-out',
                isActive
                  ? 'bg-[var(--brand)] font-semibold text-white'
                  : 'font-medium text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)]',
              )}
            >
              <Icon className="size-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span className="max-w-full truncate text-[12px] leading-[14px]">
                {shortLabel}
              </span>

              {id === 'history' && trackingNotificationCount > 0 ? (
                <span
                  className={cn(
                    'absolute right-1 top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-[var(--r-pill)] px-1 text-[12px] leading-none font-semibold tabular-nums',
                    isActive
                      ? 'bg-white text-[var(--brand)]'
                      : 'bg-[var(--brand)] text-white',
                  )}
                  aria-label={`${trackingNotificationCount} pesanan perlu ditindaklanjuti`}
                >
                  {trackingNotificationCount > 99 ? '99+' : trackingNotificationCount}
                </span>
              ) : null}

              <span
                role="tooltip"
                className="pointer-events-none absolute right-[calc(100%+10px)] top-1/2 -translate-y-1/2 whitespace-nowrap rounded-[var(--r-control)] bg-[var(--ink)] px-2.5 py-1 text-[12px] leading-[16px] font-medium text-white opacity-0 shadow-[var(--shadow-card)] transition-opacity duration-150 group-hover:opacity-100"
              >
                {label}
              </span>
            </button>
          )
        })}
      </nav>

      {/* Pill Keluar terpisah di bawah */}
      <button
        type="button"
        onClick={onLogout}
        aria-label="Keluar dari akun"
        title="Keluar"
        className="pointer-events-auto group relative flex h-[64px] w-[84px] shrink-0 cursor-pointer flex-col items-center justify-center gap-1 rounded-[20px] border border-[var(--border)] bg-[var(--surface)] px-1 text-[var(--ink-muted)] shadow-[var(--shadow-card)] transition-colors duration-150 ease-out hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
      >
        <LogOut className="size-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
        <span className="text-[12px] leading-[14px] font-medium">Keluar</span>
        <span
          role="tooltip"
          className="pointer-events-none absolute right-[calc(100%+10px)] top-1/2 -translate-y-1/2 whitespace-nowrap rounded-[var(--r-control)] bg-[var(--ink)] px-2.5 py-1 text-[12px] leading-[16px] font-medium text-white opacity-0 shadow-[var(--shadow-card)] transition-opacity duration-150 group-hover:opacity-100"
        >
          Keluar
        </span>
      </button>
    </div>
  )
}
