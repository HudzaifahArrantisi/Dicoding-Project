import type { ReactNode, RefObject } from 'react'
import { Menu, PanelLeftOpen } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * ChatShell: komponen shell chat bersama untuk Admin dan Mitra.
 * Menyediakan sidebar riwayat desktop (>=1024px, 280px), drawer mobile/tablet (<1024px),
 * topbar 56px, area feed pesan terpusat max-w-[720px], dan slot composer.
 */
export function ChatShell({
  ariaLabel,
  title,
  subtitle,
  sidebarDesktopOpen,
  sidebarMobileOpen,
  onOpenMobileSidebar,
  onCloseMobileSidebar,
  onOpenDesktopSidebar,
  mobileSidebarContent,
  desktopSidebarContent,
  topbarQuota,
  topbarActions,
  feedRef,
  feedContent,
  composerContent,
  modalContent,
  className,
}: {
  ariaLabel: string
  title: string
  subtitle?: string
  sidebarDesktopOpen: boolean
  sidebarMobileOpen: boolean
  onOpenMobileSidebar: () => void
  onCloseMobileSidebar: () => void
  onOpenDesktopSidebar: () => void
  mobileSidebarContent: ReactNode
  desktopSidebarContent: ReactNode
  topbarQuota?: ReactNode
  topbarActions?: ReactNode
  feedRef?: RefObject<HTMLDivElement | null>
  feedContent: ReactNode
  composerContent: ReactNode
  modalContent?: ReactNode
  className?: string
}) {
  return (
    <section
      aria-label={ariaLabel}
      className={cn(
        'flex min-h-0 w-full flex-1 overflow-hidden bg-[var(--bg)]',
        className,
      )}
    >
      {/* Mobile/Tablet (<1024px) Sheet Backdrop */}
      <div
        aria-hidden="true"
        onClick={onCloseMobileSidebar}
        className={cn(
          'fixed inset-0 z-40 bg-[var(--ink)]/35 transition-opacity duration-200 lg:hidden',
          sidebarMobileOpen
            ? 'pointer-events-auto opacity-100'
            : 'pointer-events-none opacity-0',
        )}
      />

      {/* Mobile/Tablet (<1024px) Sheet Drawer */}
      <aside
        aria-label="Riwayat percakapan mobile"
        aria-hidden={!sidebarMobileOpen}
        inert={!sidebarMobileOpen}
        className={cn(
          'fixed inset-y-0 left-0 z-50 flex w-[min(86vw,300px)] flex-col border-r border-[var(--border)] bg-[var(--surface)] pb-[env(safe-area-inset-bottom)] shadow-[var(--shadow-modal)] transition-transform duration-200 ease-out lg:hidden',
          sidebarMobileOpen ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        {mobileSidebarContent}
      </aside>

      {/* Desktop (>=1024px) History Sidebar 280px */}
      <aside
        aria-label="Riwayat percakapan desktop"
        aria-hidden={!sidebarDesktopOpen}
        inert={!sidebarDesktopOpen}
        className={cn(
          'hidden shrink-0 flex-col overflow-hidden border-r border-[var(--border)] bg-[var(--surface)] transition-[width,opacity] duration-200 ease-out lg:flex',
          sidebarDesktopOpen
            ? 'w-[280px] opacity-100'
            : 'pointer-events-none w-0 border-r-0 opacity-0',
        )}
      >
        <div className="flex h-full w-[280px] shrink-0 flex-col">
          {desktopSidebarContent}
        </div>
      </aside>

      {/* Main Conversation Column */}
      <div className="flex min-w-0 flex-1 flex-col bg-[var(--bg)]">
        {/* Topbar 56px */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface)] px-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={onOpenMobileSidebar}
              aria-label="Buka riwayat percakapan"
              className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-[var(--r-control)] text-[var(--ink)] hover:bg-[var(--surface-muted)] lg:hidden"
            >
              <Menu className="size-5" aria-hidden="true" />
            </button>
            {!sidebarDesktopOpen ? (
              <button
                type="button"
                onClick={onOpenDesktopSidebar}
                aria-label="Buka sidebar riwayat percakapan"
                className="hidden size-10 shrink-0 cursor-pointer place-items-center rounded-[var(--r-control)] text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] lg:grid"
              >
                <PanelLeftOpen className="size-4" aria-hidden="true" />
              </button>
            ) : null}

            <div className="min-w-0">
              <h1 className="truncate text-[15px] leading-[20px] font-semibold text-[var(--ink)] sm:text-[16px]">
                {title}
              </h1>
              {subtitle ? (
                <p className="hidden truncate text-[12px] leading-[16px] text-[var(--ink-muted)] sm:block">
                  {subtitle}
                </p>
              ) : null}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {topbarQuota}
            {topbarActions}
          </div>
        </header>

        {/* Scrollable Message Feed (max-w-720 center) */}
        <div
          ref={feedRef}
          className="admin-scroll-thin min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto"
          aria-live="polite"
        >
          <div className="mx-auto min-h-full w-full max-w-[720px] space-y-5 px-4 py-5 sm:px-6 sm:py-7">
            {feedContent}
          </div>
        </div>

        {/* Composer Footer */}
        <footer className="shrink-0 bg-[var(--bg)] px-4 pt-2 pb-[calc(12px+env(safe-area-inset-bottom))] sm:px-6">
          <div className="mx-auto w-full max-w-[720px]">{composerContent}</div>
        </footer>
      </div>

      {modalContent}
    </section>
  )
}
