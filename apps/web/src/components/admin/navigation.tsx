import { useEffect, useState } from 'react'
import {
  Bell,
  Boxes,
  BrainCircuit,
  Building2,
  ClipboardCheck,
  Database,
  LogOut,
  Menu,
  MessageSquare,
  PanelLeftClose,
  RotateCcw,
  Truck,
  X,
  type LucideIcon,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  formatOrderBadgesSummary,
  type AdminOrderStatusBadge,
} from '@/lib/admin-order-badges'

export type AdminNavTabId =
  | 'stocks'
  | 'recalls'
  | 'orders'
  | 'shipments'
  | 'partners'
  | 'data-science'
  | 'ai-insights'
  | 'chat'

const PAGE_TITLES: Record<AdminNavTabId, string> = {
  stocks: 'Stok cabang',
  recalls: 'Penarikan',
  orders: 'Persetujuan pesanan',
  shipments: 'Log pengiriman',
  'data-science': 'Log & Data',
  'ai-insights': 'AI Insights',
  chat: 'Chat AI',
  partners: 'Mitra',
}

interface NavGroupItem {
  id: AdminNavTabId
  label: string
  Icon: LucideIcon
  badges?: ReadonlyArray<AdminOrderStatusBadge>
}

interface AdminNavigationSharedProps {
  tab: AdminNavTabId
  onSelectTab: (tab: AdminNavTabId) => void
  orderStatusBadges?: ReadonlyArray<AdminOrderStatusBadge>
  unreadNotifications?: number
  notificationModalOpen?: boolean
  onOpenNotifications: () => void
  onLogout: () => void
}

function useNavItems(orderStatusBadges: ReadonlyArray<AdminOrderStatusBadge>) {
  const operationalNavItems: NavGroupItem[] = [
    { id: 'stocks', label: 'Stok cabang', Icon: Boxes },
    { id: 'recalls', label: 'Penarikan', Icon: RotateCcw },
    {
      id: 'orders',
      label: 'Persetujuan',
      Icon: ClipboardCheck,
      badges: orderStatusBadges,
    },
    { id: 'shipments', label: 'Log pengiriman', Icon: Truck },
  ]

  const analysisNavItems: NavGroupItem[] = [
    { id: 'data-science', label: 'Log & Data', Icon: Database },
    { id: 'ai-insights', label: 'AI Insights', Icon: BrainCircuit },
    { id: 'chat', label: 'Chat AI', Icon: MessageSquare },
  ]

  return { operationalNavItems, analysisNavItems }
}

/**
 * Item menu sidebar: tinggi 40px, radius 10px, ikon 20px, gap 12px.
 * Aktif: bg brand-soft, teks + ikon brand, font semibold, tanpa garis merah di kiri.
 * Hover: surface-muted.
 */
function SidebarNavItem({
  item,
  isActive,
  railOnly,
  onSelect,
}: {
  item: NavGroupItem
  isActive: boolean
  railOnly: boolean
  onSelect: () => void
}) {
  const { label, Icon, badges } = item
  const activeBadges = badges ?? []
  const badgeSummary =
    activeBadges.length > 0 ? formatOrderBadgesSummary(activeBadges) : ''
  const buttonTitle = badgeSummary ? `${label} — ${badgeSummary}` : label
  const totalBadgeCount = activeBadges.reduce((sum, b) => sum + b.count, 0)

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-current={isActive ? 'page' : undefined}
      aria-label={badgeSummary ? `${label} (${badgeSummary})` : label}
      title={buttonTitle}
      className={cn(
        'relative flex h-10 w-full items-center rounded-[var(--r-control)] text-[14px] leading-[20px] transition-colors duration-150 ease-out cursor-pointer',
        railOnly ? 'justify-center px-0' : 'gap-3 px-3 text-left',
        isActive
          ? 'bg-[var(--brand-soft)] font-semibold text-[var(--brand)]'
          : 'font-medium text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)]',
      )}
    >
      <Icon
        className={cn(
          'size-5 shrink-0',
          isActive ? 'text-[var(--brand)]' : 'text-[var(--ink-muted)]',
        )}
        aria-hidden="true"
      />
      {!railOnly ? <span className="min-w-0 flex-1 truncate">{label}</span> : null}
      {!railOnly && totalBadgeCount > 0 ? (
        <span
          title={badgeSummary}
          className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-[var(--r-pill)] bg-[var(--surface-muted)] px-1.5 text-[12px] leading-[16px] font-semibold tabular-nums text-[var(--ink)]"
        >
          {totalBadgeCount > 99 ? '99+' : totalBadgeCount}
        </span>
      ) : railOnly && totalBadgeCount > 0 ? (
        <span
          aria-hidden="true"
          className="absolute right-2 top-2 size-2 rounded-full bg-[var(--brand)] ring-2 ring-[var(--surface)]"
        />
      ) : null}
    </button>
  )
}

/**
 * Sidebar adaptif:
 * - >=1024px (lg): lebar 248px penuh (collapsible ke 72px via 1 tombol toggle)
 * - 640-1023px (sm..md): rail 72px (ikon saja + tooltip)
 * - <640px: tersembunyi (digantikan drawer + bottom nav)
 */
export function AdminDesktopSidebar({
  tab,
  onSelectTab,
  orderStatusBadges = [],
  unreadNotifications = 0,
  notificationModalOpen = false,
  onOpenNotifications,
  onLogout,
}: AdminNavigationSharedProps) {
  const [collapsed, setCollapsed] = useState(false)
  const { operationalNavItems, analysisNavItems } =
    useNavItems(orderStatusBadges)

  return (
    <aside
      id="admin-sidebar"
      data-collapsed={collapsed}
      aria-label="Navigasi admin pusat"
      className={cn(
        'admin-sidebar-shell sticky top-0 z-20 hidden h-screen shrink-0 overflow-hidden sm:flex',
        'sm:w-[var(--sidebar-w-collapsed)]',
        collapsed
          ? 'lg:w-[var(--sidebar-w-collapsed)]'
          : 'lg:w-[var(--sidebar-w)]',
      )}
    >
      <div
        className={cn(
          'admin-scroll-thin flex h-full w-full flex-col overflow-y-auto py-4',
          collapsed ? 'px-2.5' : 'px-2.5 lg:px-3',
        )}
      >
        {/* Header Brand + 1 tombol toggle sidebar (hanya di lg+) */}
        <div
          className={cn(
            'flex items-center justify-center',
            !collapsed && 'lg:justify-between lg:gap-2',
          )}
        >
          <div
            className={cn(
              'flex min-w-0 items-center gap-2.5',
              collapsed ? 'hidden' : 'sm:justify-center lg:flex-1 lg:justify-start',
            )}
          >
            <span className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-[var(--r-control)] border border-[var(--border)] bg-[var(--brand-soft)] p-1">
              <img
                src="/icons/Maskot%20Camilan%20Daisuki%20Ceria.png"
                alt="Daisuki"
                className="size-full object-contain"
              />
            </span>
            <div className={cn('min-w-0 flex-1', 'hidden lg:block')}>
              <p className="truncate text-[15px] leading-[20px] font-bold text-[var(--ink)]">
                Daisuki
              </p>
              <p className="truncate text-[12px] leading-[16px] font-medium text-[var(--ink-muted)]">
                Admin pusat
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setCollapsed((current) => !current)}
            className="hidden lg:grid size-9 shrink-0 place-items-center rounded-[var(--r-control)] text-[var(--ink-muted)] transition-colors duration-150 ease-out hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] cursor-pointer"
            aria-label={collapsed ? 'Buka sidebar' : 'Ciutkan sidebar'}
            aria-controls="admin-sidebar"
            aria-expanded={!collapsed}
            title={collapsed ? 'Buka sidebar' : 'Ciutkan sidebar'}
          >
            <PanelLeftClose
              className={cn(
                'size-5 transition-transform duration-150 ease-out',
                collapsed && 'rotate-180',
              )}
              aria-hidden="true"
            />
          </button>
        </div>

        {/* Menu Operasional & Analisis */}
        <nav className="mt-6 flex-1 space-y-5" aria-label="Menu admin">
          <div>
            <p
              className={cn(
                'px-3 pb-2 text-[12px] leading-[16px] font-semibold text-[var(--ink-muted)]',
                collapsed ? 'hidden' : 'hidden lg:block',
              )}
            >
              Operasional
            </p>
            <div
              className={cn(
                'mx-auto mb-2 h-px w-6 bg-[var(--border)]',
                collapsed ? 'block' : 'block lg:hidden',
              )}
              aria-hidden="true"
            />
            <div className="flex flex-col gap-1">
              {operationalNavItems.map((item) => (
                <div key={item.id}>
                  {/* Rail view (<lg or collapsed) */}
                  <div className={collapsed ? 'block' : 'block lg:hidden'}>
                    <SidebarNavItem
                      item={item}
                      isActive={tab === item.id}
                      railOnly
                      onSelect={() => onSelectTab(item.id)}
                    />
                  </div>
                  {/* Expanded view (lg+ and not collapsed) */}
                  {!collapsed ? (
                    <div className="hidden lg:block">
                      <SidebarNavItem
                        item={item}
                        isActive={tab === item.id}
                        railOnly={false}
                        onSelect={() => onSelectTab(item.id)}
                      />
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          </div>

          <div>
            <p
              className={cn(
                'px-3 pb-2 text-[12px] leading-[16px] font-semibold text-[var(--ink-muted)]',
                collapsed ? 'hidden' : 'hidden lg:block',
              )}
            >
              Analisis
            </p>
            <div
              className={cn(
                'mx-auto mb-2 h-px w-6 bg-[var(--border)]',
                collapsed ? 'block' : 'block lg:hidden',
              )}
              aria-hidden="true"
            />
            <div className="flex flex-col gap-1">
              {analysisNavItems.map((item) => (
                <div key={item.id}>
                  <div className={collapsed ? 'block' : 'block lg:hidden'}>
                    <SidebarNavItem
                      item={item}
                      isActive={tab === item.id}
                      railOnly
                      onSelect={() => onSelectTab(item.id)}
                    />
                  </div>
                  {!collapsed ? (
                    <div className="hidden lg:block">
                      <SidebarNavItem
                        item={item}
                        isActive={tab === item.id}
                        railOnly={false}
                        onSelect={() => onSelectTab(item.id)}
                      />
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        </nav>

        {/* Footer: Notifikasi, Mitra, Keluar dipisah divider 1px */}
        <div className="mt-4 space-y-1 border-t border-[var(--border)] pt-3">
          <button
            type="button"
            onClick={onOpenNotifications}
            aria-haspopup="dialog"
            aria-expanded={notificationModalOpen}
            aria-label={`${unreadNotifications} notifikasi belum dibaca`}
            title={
              unreadNotifications > 0
                ? `Notifikasi (${unreadNotifications})`
                : 'Notifikasi'
            }
            className={cn(
              'relative flex h-10 w-full items-center rounded-[var(--r-control)] text-[14px] leading-[20px] font-medium text-[var(--ink-muted)] transition-colors duration-150 ease-out hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] cursor-pointer',
              collapsed
                ? 'justify-center px-0'
                : 'justify-center px-0 lg:justify-start lg:gap-3 lg:px-3 lg:text-left',
            )}
          >
            <Bell className="size-5 shrink-0" aria-hidden="true" />
            {!collapsed ? (
              <span className="hidden min-w-0 flex-1 truncate lg:inline">
                Notifikasi
              </span>
            ) : null}
            {unreadNotifications > 0 ? (
              <>
                <span
                  className={cn(
                    'absolute right-2 top-2 size-2 rounded-full bg-[var(--danger)] ring-2 ring-[var(--surface)]',
                    !collapsed && 'lg:hidden',
                  )}
                  aria-hidden="true"
                />
                {!collapsed ? (
                  <span className="hidden lg:inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-[var(--r-pill)] bg-[var(--danger-soft)] px-1.5 text-[12px] leading-[16px] font-semibold tabular-nums text-[var(--danger)]">
                    {unreadNotifications > 99 ? '99+' : unreadNotifications}
                  </span>
                ) : null}
              </>
            ) : null}
          </button>

          <div>
            <div className={collapsed ? 'block' : 'block lg:hidden'}>
              <SidebarNavItem
                item={{ id: 'partners', label: 'Mitra', Icon: Building2 }}
                isActive={tab === 'partners'}
                railOnly
                onSelect={() => onSelectTab('partners')}
              />
            </div>
            {!collapsed ? (
              <div className="hidden lg:block">
                <SidebarNavItem
                  item={{ id: 'partners', label: 'Mitra', Icon: Building2 }}
                  isActive={tab === 'partners'}
                  railOnly={false}
                  onSelect={() => onSelectTab('partners')}
                />
              </div>
            ) : null}
          </div>

          <button
            type="button"
            onClick={onLogout}
            aria-label="Keluar"
            title="Keluar"
            className={cn(
              'flex h-10 w-full items-center rounded-[var(--r-control)] text-[14px] leading-[20px] font-medium text-[var(--ink-muted)] transition-colors duration-150 ease-out hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] cursor-pointer',
              collapsed
                ? 'justify-center px-0'
                : 'justify-center px-0 lg:justify-start lg:gap-3 lg:px-3 lg:text-left',
            )}
          >
            <LogOut className="size-5 shrink-0" aria-hidden="true" />
            {!collapsed ? (
              <span className="hidden lg:inline">Keluar</span>
            ) : null}
          </button>
        </div>
      </div>
    </aside>
  )
}

/** Mobile (<640px) Top App Bar (56px, surface, border bawah 1px). */
export function AdminMobileTopBar({
  tab,
  unreadNotifications = 0,
  notificationModalOpen = false,
  onOpenDrawer,
  onOpenNotifications,
}: {
  tab: AdminNavTabId
  unreadNotifications?: number
  notificationModalOpen?: boolean
  onOpenDrawer: () => void
  onOpenNotifications: () => void
}) {
  return (
    <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface)] px-3 sm:hidden">
      <button
        type="button"
        onClick={onOpenDrawer}
        aria-label="Buka menu navigasi"
        className="grid size-11 shrink-0 place-items-center rounded-[var(--r-control)] text-[var(--ink)] hover:bg-[var(--surface-muted)] cursor-pointer"
      >
        <Menu className="size-5" aria-hidden="true" />
      </button>

      <span className="min-w-0 flex-1 truncate text-center text-[15px] leading-[22px] font-semibold text-[var(--ink)]">
        {PAGE_TITLES[tab]}
      </span>

      <button
        type="button"
        onClick={onOpenNotifications}
        aria-haspopup="dialog"
        aria-expanded={notificationModalOpen}
        aria-label={`${unreadNotifications} notifikasi belum dibaca`}
        className="relative grid size-11 shrink-0 place-items-center rounded-[var(--r-control)] text-[var(--ink)] hover:bg-[var(--surface-muted)] cursor-pointer"
      >
        <Bell className="size-5" aria-hidden="true" />
        {unreadNotifications > 0 ? (
          <span className="absolute right-1.5 top-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-[var(--r-pill)] bg-[var(--danger)] px-1 text-[12px] leading-none font-semibold text-white tabular-nums">
            {unreadNotifications > 99 ? '99+' : unreadNotifications}
          </span>
        ) : null}
      </button>
    </header>
  )
}

/** Mobile (<640px) Slide-over Drawer from left. */
export function AdminMobileDrawer({
  open,
  onClose,
  tab,
  onSelectTab,
  orderStatusBadges = [],
  unreadNotifications = 0,
  notificationModalOpen = false,
  onOpenNotifications,
  onLogout,
}: AdminNavigationSharedProps & {
  open: boolean
  onClose: () => void
}) {
  const { operationalNavItems, analysisNavItems } =
    useNavItems(orderStatusBadges)

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  if (!open) return null

  const selectAndClose = (next: AdminNavTabId) => {
    onSelectTab(next)
    onClose()
  }

  return (
    <div
      className="fixed inset-0 z-50 flex sm:hidden"
      role="dialog"
      aria-modal="true"
      aria-label="Menu navigasi admin"
    >
      <button
        type="button"
        aria-label="Tutup menu navigasi"
        onClick={onClose}
        className="fixed inset-0 bg-[var(--ink)]/35 backdrop-blur-[2px]"
      />

      <div className="admin-scroll-thin relative z-10 flex h-full w-[272px] max-w-[85vw] flex-col overflow-y-auto border-r border-[var(--border)] bg-[var(--surface)] px-3 py-4 shadow-[var(--shadow-modal)]">
        <div className="flex items-center justify-between gap-2 px-1">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-[var(--r-control)] border border-[var(--border)] bg-[var(--brand-soft)] p-1">
              <img
                src="/icons/Maskot%20Camilan%20Daisuki%20Ceria.png"
                alt="Daisuki"
                className="size-full object-contain"
              />
            </span>
            <div className="min-w-0">
              <p className="truncate text-[15px] leading-[20px] font-bold text-[var(--ink)]">
                Daisuki
              </p>
              <p className="truncate text-[12px] leading-[16px] font-medium text-[var(--ink-muted)]">
                Admin pusat
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup menu"
            className="grid size-11 shrink-0 place-items-center rounded-[var(--r-control)] text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] cursor-pointer"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>

        <nav className="mt-6 flex-1 space-y-5" aria-label="Menu lengkap admin">
          <div>
            <p className="px-3 pb-2 text-[12px] leading-[16px] font-semibold text-[var(--ink-muted)]">
              Operasional
            </p>
            <div className="flex flex-col gap-1">
              {operationalNavItems.map((item) => (
                <SidebarNavItem
                  key={item.id}
                  item={item}
                  isActive={tab === item.id}
                  railOnly={false}
                  onSelect={() => selectAndClose(item.id)}
                />
              ))}
            </div>
          </div>

          <div>
            <p className="px-3 pb-2 text-[12px] leading-[16px] font-semibold text-[var(--ink-muted)]">
              Analisis
            </p>
            <div className="flex flex-col gap-1">
              {analysisNavItems.map((item) => (
                <SidebarNavItem
                  key={item.id}
                  item={item}
                  isActive={tab === item.id}
                  railOnly={false}
                  onSelect={() => selectAndClose(item.id)}
                />
              ))}
            </div>
          </div>
        </nav>

        <div className="mt-4 space-y-1 border-t border-[var(--border)] pt-3">
          <button
            type="button"
            onClick={() => {
              onClose()
              onOpenNotifications()
            }}
            aria-haspopup="dialog"
            aria-expanded={notificationModalOpen}
            className="flex h-11 w-full items-center gap-3 rounded-[var(--r-control)] px-3 text-left text-[14px] font-medium text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] cursor-pointer"
          >
            <Bell className="size-5 shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">Notifikasi</span>
            {unreadNotifications > 0 ? (
              <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-[var(--r-pill)] bg-[var(--danger-soft)] px-1.5 text-[12px] leading-[16px] font-semibold tabular-nums text-[var(--danger)]">
                {unreadNotifications > 99 ? '99+' : unreadNotifications}
              </span>
            ) : null}
          </button>

          <SidebarNavItem
            item={{ id: 'partners', label: 'Mitra', Icon: Building2 }}
            isActive={tab === 'partners'}
            railOnly={false}
            onSelect={() => selectAndClose('partners')}
          />

          <button
            type="button"
            onClick={() => {
              onClose()
              onLogout()
            }}
            className="flex h-11 w-full items-center gap-3 rounded-[var(--r-control)] px-3 text-left text-[14px] font-medium text-[var(--ink-muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] cursor-pointer"
          >
            <LogOut className="size-5 shrink-0" aria-hidden="true" />
            <span>Keluar</span>
          </button>
        </div>
      </div>
    </div>
  )
}

/** Mobile (<640px) Bottom Nav: 4 item utama + Menu drawer trigger. */
export function AdminMobileBottomNav({
  tab,
  onSelectTab,
  orderStatusBadges = [],
  onOpenDrawer,
}: {
  tab: AdminNavTabId
  onSelectTab: (tab: AdminNavTabId) => void
  orderStatusBadges?: ReadonlyArray<AdminOrderStatusBadge>
  onOpenDrawer: () => void
}) {
  const pendingOrdersTotal = orderStatusBadges.reduce(
    (sum, b) => sum + b.count,
    0,
  )

  const primaryItems: Array<{
    id: AdminNavTabId
    label: string
    Icon: LucideIcon
    badge?: number
  }> = [
    { id: 'stocks', label: 'Stok', Icon: Boxes },
    {
      id: 'orders',
      label: 'Pesanan',
      Icon: ClipboardCheck,
      badge: pendingOrdersTotal,
    },
    { id: 'shipments', label: 'Kirim', Icon: Truck },
    { id: 'ai-insights', label: 'Insights', Icon: BrainCircuit },
  ]

  const isDrawerTabActive =
    tab === 'recalls' ||
    tab === 'data-science' ||
    tab === 'chat' ||
    tab === 'partners'

  return (
    <nav
      aria-label="Navigasi utama admin"
      className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-[var(--border)] bg-[var(--surface)] px-1 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] sm:hidden"
    >
      {primaryItems.map(({ id, label, Icon, badge }) => {
        const isActive = tab === id
        return (
          <button
            key={id}
            type="button"
            onClick={() => onSelectTab(id)}
            aria-current={isActive ? 'page' : undefined}
            className={cn(
              'relative flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-[var(--r-control)] px-1 text-[12px] leading-[16px] font-semibold transition-colors duration-150 ease-out cursor-pointer',
              isActive
                ? 'text-[var(--brand)]'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink)]',
            )}
          >
            <Icon className="size-5 shrink-0" aria-hidden="true" />
            <span className="max-w-full truncate">{label}</span>
            {badge && badge > 0 ? (
              <span className="absolute right-2 top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-[var(--r-pill)] bg-[var(--brand)] px-1 text-[12px] leading-none font-semibold text-white tabular-nums">
                {badge > 99 ? '99+' : badge}
              </span>
            ) : null}
          </button>
        )
      })}

      <button
        type="button"
        onClick={onOpenDrawer}
        aria-label="Menu lainnya"
        className={cn(
          'relative flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-[var(--r-control)] px-1 text-[12px] leading-[16px] font-semibold transition-colors duration-150 ease-out cursor-pointer',
          isDrawerTabActive
            ? 'text-[var(--brand)]'
            : 'text-[var(--ink-muted)] hover:text-[var(--ink)]',
        )}
      >
        <Menu className="size-5 shrink-0" aria-hidden="true" />
        <span className="max-w-full truncate">Menu</span>
      </button>
    </nav>
  )
}
