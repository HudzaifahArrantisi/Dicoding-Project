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
  orders: 'Persetujuan',
  shipments: 'Log pengiriman',
  'data-science': 'Log & Data',
  'ai-insights': 'AI Insights',
  chat: 'Chat AI',
  partners: 'Manajemen mitra',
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

function SidebarNavItem({
  item,
  isActive,
  collapsed,
  onSelect,
}: {
  item: NavGroupItem
  isActive: boolean
  collapsed: boolean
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
        'mitra-press group relative flex h-11 w-full items-center rounded-[14px] text-sm transition-colors cursor-pointer',
        collapsed ? 'justify-center px-0' : 'gap-3 px-3 text-left',
        isActive
          ? 'border border-[var(--mitra-line)] bg-[var(--mitra-surface)] font-bold text-[var(--mitra-ink)]'
          : 'border border-transparent font-medium text-[var(--mitra-ink-muted)] hover:bg-[var(--mitra-surface)] hover:text-[var(--mitra-ink)]',
      )}
    >
      {isActive ? (
        <span
          aria-hidden="true"
          className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-[var(--mitra-brand)]"
        />
      ) : null}
      <Icon
        className={cn(
          'size-[18px] shrink-0',
          isActive
            ? 'text-[var(--mitra-brand)]'
            : 'text-[var(--mitra-ink-muted)] group-hover:text-[var(--mitra-ink)]',
        )}
        aria-hidden="true"
      />
      {!collapsed ? (
        <span className="min-w-0 flex-1 truncate">{label}</span>
      ) : null}
      {!collapsed && totalBadgeCount > 0 ? (
        <span
          title={badgeSummary}
          className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-[var(--mitra-brand-soft)] px-1.5 text-[11px] font-bold leading-none text-[var(--mitra-brand-deep)] tabular-nums"
        >
          {totalBadgeCount > 99 ? '99+' : totalBadgeCount}
        </span>
      ) : collapsed && totalBadgeCount > 0 ? (
        <span
          aria-hidden="true"
          className="absolute right-2 top-2 size-2 rounded-full bg-[var(--mitra-brand)] ring-2 ring-[var(--mitra-surface-2)]"
        />
      ) : null}
    </button>
  )
}

/** Desktop Sidebar (248px expanded, 76px collapsed), surface-2 solid, border-r line, no shadow. */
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
        'admin-nav-sidebar sticky top-0 z-20 hidden h-screen shrink-0 overflow-hidden lg:flex',
        collapsed ? 'lg:w-[76px]' : 'lg:w-[248px]',
      )}
    >
      <div
        className={cn(
          'mitra-scroll-thin flex h-full w-full flex-col overflow-y-auto py-5',
          collapsed ? 'px-2.5' : 'px-3.5',
        )}
      >
        {/* Header Brand + Collapse */}
        <div
          className={cn(
            'flex items-center',
            collapsed ? 'justify-center' : 'justify-between gap-2.5',
          )}
        >
          {!collapsed ? (
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-full border border-[var(--mitra-line)] bg-[var(--mitra-surface)] p-1">
                <img
                  src="/icons/Maskot%20Camilan%20Daisuki%20Ceria.png"
                  alt="Daisuki"
                  className="size-full object-contain"
                />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-display text-base font-bold leading-tight text-[var(--mitra-ink)]">
                  Daisuki
                </p>
                <p className="truncate text-xs font-medium text-[var(--mitra-ink-muted)]">
                  Admin Pusat
                </p>
              </div>
            </div>
          ) : null}
          <button
            type="button"
            onClick={() => setCollapsed((current) => !current)}
            className="mitra-press grid size-11 shrink-0 place-items-center rounded-[14px] border border-[var(--mitra-line)] bg-[var(--mitra-surface)] text-[var(--mitra-ink-muted)] transition-colors hover:text-[var(--mitra-ink)] cursor-pointer"
            aria-label={collapsed ? 'Buka sidebar' : 'Tutup sidebar'}
            aria-controls="admin-sidebar"
            aria-expanded={!collapsed}
            title={collapsed ? 'Buka sidebar' : 'Tutup sidebar'}
          >
            <PanelLeftClose
              className={cn(
                'size-[18px] transition-transform duration-200',
                collapsed && 'rotate-180',
              )}
              aria-hidden="true"
            />
          </button>
        </div>

        {/* Groups: OPERASIONAL & ANALISIS */}
        <nav className="mt-6 flex-1 space-y-6" aria-label="Menu admin">
          <div>
            {collapsed ? (
              <div
                className="mx-auto mb-2.5 h-px w-6 bg-[var(--mitra-line)]"
                aria-hidden="true"
              />
            ) : (
              <p className="mitra-eyebrow px-3 pb-2 !text-[11px]">Operasional</p>
            )}
            <div className="flex flex-col gap-1">
              {operationalNavItems.map((item) => (
                <SidebarNavItem
                  key={item.id}
                  item={item}
                  isActive={tab === item.id}
                  collapsed={collapsed}
                  onSelect={() => onSelectTab(item.id)}
                />
              ))}
            </div>
          </div>

          <div>
            {collapsed ? (
              <div
                className="mx-auto mb-2.5 h-px w-6 bg-[var(--mitra-line)]"
                aria-hidden="true"
              />
            ) : (
              <p className="mitra-eyebrow px-3 pb-2 !text-[11px]">Analisis</p>
            )}
            <div className="flex flex-col gap-1">
              {analysisNavItems.map((item) => (
                <SidebarNavItem
                  key={item.id}
                  item={item}
                  isActive={tab === item.id}
                  collapsed={collapsed}
                  onSelect={() => onSelectTab(item.id)}
                />
              ))}
            </div>
          </div>
        </nav>

        {/* Footer: Notifikasi, Mitra, Keluar */}
        <div className="mt-4 space-y-1 border-t border-[var(--mitra-line)] pt-3">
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
              'mitra-press relative flex h-11 w-full items-center rounded-[14px] text-sm font-medium text-[var(--mitra-ink-muted)] transition-colors hover:bg-[var(--mitra-surface)] hover:text-[var(--mitra-ink)] cursor-pointer',
              collapsed ? 'justify-center px-0' : 'gap-3 px-3 text-left',
            )}
          >
            <Bell className="size-[18px] shrink-0" aria-hidden="true" />
            {!collapsed ? (
              <span className="min-w-0 flex-1 truncate">Notifikasi</span>
            ) : null}
            {unreadNotifications > 0 ? (
              <span
                className={
                  collapsed
                    ? 'absolute right-2 top-2 size-2 rounded-full bg-[var(--mitra-brand)] ring-2 ring-[var(--mitra-surface-2)]'
                    : 'grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-[var(--mitra-brand)] px-1.5 text-[11px] font-bold text-white tabular-nums'
                }
              >
                {collapsed
                  ? null
                  : unreadNotifications > 99
                    ? '99+'
                    : unreadNotifications}
              </span>
            ) : null}
          </button>

          <SidebarNavItem
            item={{ id: 'partners', label: 'Mitra', Icon: Building2 }}
            isActive={tab === 'partners'}
            collapsed={collapsed}
            onSelect={() => onSelectTab('partners')}
          />

          <div className="pt-1">
            <button
              type="button"
              onClick={onLogout}
              aria-label="Keluar"
              title="Keluar"
              className={cn(
                'mitra-press flex h-11 w-full items-center rounded-[14px] text-sm font-medium text-[var(--mitra-ink-muted)] transition-colors hover:bg-[var(--mitra-brand-soft)] hover:text-[var(--mitra-brand-deep)] cursor-pointer',
                collapsed ? 'justify-center px-0' : 'gap-3 px-3 text-left',
              )}
            >
              <LogOut className="size-[18px] shrink-0" aria-hidden="true" />
              {!collapsed ? <span>Keluar</span> : null}
            </button>
          </div>
        </div>
      </div>
    </aside>
  )
}

/** Mobile (<1024px) Top App Bar (56px, putih, border bawah line). */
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
    <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-2 border-b border-[var(--mitra-line)] bg-[var(--mitra-surface)] px-3 lg:hidden">
      <button
        type="button"
        onClick={onOpenDrawer}
        aria-label="Buka menu navigasi"
        className="mitra-press grid size-11 shrink-0 place-items-center rounded-full text-[var(--mitra-ink)] hover:bg-[var(--mitra-surface-2)] cursor-pointer"
      >
        <Menu className="size-5" aria-hidden="true" />
      </button>

      <div className="flex min-w-0 flex-1 items-center justify-center gap-2">
        <span className="truncate font-display text-base font-bold text-[var(--mitra-ink)]">
          {PAGE_TITLES[tab]}
        </span>
      </div>

      <button
        type="button"
        onClick={onOpenNotifications}
        aria-haspopup="dialog"
        aria-expanded={notificationModalOpen}
        aria-label={`${unreadNotifications} notifikasi belum dibaca`}
        className="mitra-press relative grid size-11 shrink-0 place-items-center rounded-full text-[var(--mitra-ink)] hover:bg-[var(--mitra-surface-2)] cursor-pointer"
      >
        <Bell className="size-5" aria-hidden="true" />
        {unreadNotifications > 0 ? (
          <span className="absolute right-1.5 top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-[var(--mitra-brand)] px-1 text-[10px] font-bold leading-none text-white tabular-nums">
            {unreadNotifications > 99 ? '99+' : unreadNotifications}
          </span>
        ) : null}
      </button>
    </header>
  )
}

/** Mobile (<1024px) Slide-over Drawer from left with blur overlay. */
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
      className="fixed inset-0 z-50 flex lg:hidden"
      role="dialog"
      aria-modal="true"
      aria-label="Menu navigasi admin"
    >
      {/* Backdrop blur */}
      <button
        type="button"
        aria-label="Tutup menu navigasi"
        onClick={onClose}
        className="fixed inset-0 bg-[var(--mitra-ink)]/30 backdrop-blur-xs"
      />

      {/* Drawer Panel */}
      <div className="mitra-scroll-thin relative z-10 flex h-full w-[276px] max-w-[85vw] flex-col overflow-y-auto border-r border-[var(--mitra-line)] bg-[var(--mitra-surface-2)] px-4 py-5 shadow-[var(--mitra-shadow-float)]">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-full border border-[var(--mitra-line)] bg-[var(--mitra-surface)] p-1">
              <img
                src="/icons/Maskot%20Camilan%20Daisuki%20Ceria.png"
                alt="Daisuki"
                className="size-full object-contain"
              />
            </span>
            <div className="min-w-0">
              <p className="truncate font-display text-base font-bold leading-tight text-[var(--mitra-ink)]">
                Daisuki
              </p>
              <p className="truncate text-xs font-medium text-[var(--mitra-ink-muted)]">
                Admin Pusat
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup menu"
            className="mitra-press grid size-11 shrink-0 place-items-center rounded-full border border-[var(--mitra-line)] bg-[var(--mitra-surface)] text-[var(--mitra-ink-muted)] hover:text-[var(--mitra-ink)] cursor-pointer"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>

        <nav className="mt-6 flex-1 space-y-6" aria-label="Menu lengkap admin">
          <div>
            <p className="mitra-eyebrow px-3 pb-2 !text-[11px]">Operasional</p>
            <div className="flex flex-col gap-1">
              {operationalNavItems.map((item) => (
                <SidebarNavItem
                  key={item.id}
                  item={item}
                  isActive={tab === item.id}
                  collapsed={false}
                  onSelect={() => selectAndClose(item.id)}
                />
              ))}
            </div>
          </div>

          <div>
            <p className="mitra-eyebrow px-3 pb-2 !text-[11px]">Analisis</p>
            <div className="flex flex-col gap-1">
              {analysisNavItems.map((item) => (
                <SidebarNavItem
                  key={item.id}
                  item={item}
                  isActive={tab === item.id}
                  collapsed={false}
                  onSelect={() => selectAndClose(item.id)}
                />
              ))}
            </div>
          </div>
        </nav>

        <div className="mt-4 space-y-1 border-t border-[var(--mitra-line)] pt-3">
          <button
            type="button"
            onClick={() => {
              onClose()
              onOpenNotifications()
            }}
            aria-haspopup="dialog"
            aria-expanded={notificationModalOpen}
            className="mitra-press flex h-11 w-full items-center gap-3 rounded-[14px] px-3 text-left text-sm font-medium text-[var(--mitra-ink-muted)] transition-colors hover:bg-[var(--mitra-surface)] hover:text-[var(--mitra-ink)] cursor-pointer"
          >
            <Bell className="size-[18px] shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">Notifikasi</span>
            {unreadNotifications > 0 ? (
              <span className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-[var(--mitra-brand)] px-1.5 text-[11px] font-bold text-white tabular-nums">
                {unreadNotifications > 99 ? '99+' : unreadNotifications}
              </span>
            ) : null}
          </button>

          <SidebarNavItem
            item={{ id: 'partners', label: 'Mitra', Icon: Building2 }}
            isActive={tab === 'partners'}
            collapsed={false}
            onSelect={() => selectAndClose('partners')}
          />

          <div className="pt-1">
            <button
              type="button"
              onClick={() => {
                onClose()
                onLogout()
              }}
              className="mitra-press flex h-11 w-full items-center gap-3 rounded-[14px] px-3 text-left text-sm font-medium text-[var(--mitra-ink-muted)] transition-colors hover:bg-[var(--mitra-brand-soft)] hover:text-[var(--mitra-brand-deep)] cursor-pointer"
            >
              <LogOut className="size-[18px] shrink-0" aria-hidden="true" />
              <span>Keluar</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

/** Mobile (<1024px) Floating Bottom Nav: 4 primary tabs + Menu drawer trigger. */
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
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:hidden">
      <nav
        aria-label="Navigasi utama admin"
        className="pointer-events-auto mx-auto grid w-full max-w-[460px] grid-cols-5 items-center rounded-full border border-[var(--mitra-line)] bg-[var(--mitra-surface)] p-1.5 shadow-[var(--mitra-shadow-float)]"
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
                'mitra-press relative flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-full px-1 py-1 text-[10px] font-semibold transition-colors cursor-pointer',
                isActive
                  ? 'bg-[var(--mitra-brand)] text-white'
                  : 'text-[var(--mitra-ink-muted)] hover:text-[var(--mitra-ink)]',
              )}
            >
              <Icon className="size-[18px] shrink-0" aria-hidden="true" />
              <span className="max-w-full truncate leading-none">{label}</span>
              {badge && badge > 0 ? (
                <span
                  className={cn(
                    'absolute right-2 top-1 grid h-4 min-w-4 place-items-center rounded-full px-1 text-[9px] font-bold leading-none tabular-nums',
                    isActive
                      ? 'bg-[var(--mitra-surface)] text-[var(--mitra-brand)]'
                      : 'bg-[var(--mitra-brand)] text-white',
                  )}
                >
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
            'mitra-press relative flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-full px-1 py-1 text-[10px] font-semibold transition-colors cursor-pointer',
            isDrawerTabActive
              ? 'bg-[var(--mitra-surface-2)] text-[var(--mitra-ink)] font-bold'
              : 'text-[var(--mitra-ink-muted)] hover:text-[var(--mitra-ink)]',
          )}
        >
          <Menu className="size-[18px] shrink-0" aria-hidden="true" />
          <span className="max-w-full truncate leading-none">Menu</span>
          {isDrawerTabActive ? (
            <span
              aria-hidden="true"
              className="absolute right-2.5 top-1.5 size-1.5 rounded-full bg-[var(--mitra-brand)]"
            />
          ) : null}
        </button>
      </nav>
    </div>
  )
}
