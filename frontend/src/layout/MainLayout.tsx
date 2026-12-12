import { useEffect } from 'react'
import { Outlet, Link, useLocation } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import {
  LayoutDashboard,
  Newspaper,
  TrendingUp,
  Activity,
  SlidersHorizontal,
  Sigma,
  Settings,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { llmApi } from '@/lib/api-client'
import GlobalAgentDrawer from '@/components/GlobalAgentDrawer'
import { NewsToolbarProvider, useNewsToolbar } from '@/context/NewsToolbarContext'
import { useLanguageStore, useGlobalI18n } from '@/store/useLanguageStore'
import { useSettingsStore } from '@/store/useSettingsStore'

const primaryNav = [
  { key: 'home', href: '/', icon: LayoutDashboard },
  { key: 'news', href: '/news', icon: Newspaper },
  { key: 'stock', href: '/stock', icon: TrendingUp },
] as const

const quantNav = [
  { key: 'alphaMining', href: '/alpha-mining', icon: Sigma },
  { key: 'agents', href: '/agents', icon: Activity },
  { key: 'tasks', href: '/tasks', icon: SlidersHorizontal },
] as const

const settingsNav = { key: 'settings', href: '/settings', icon: Settings } as const

function BrandMark() {
  return (
    <span
      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-[var(--fh-ink-panel)] text-[var(--fh-ink-panel-text)] shadow-xs"
      aria-hidden="true"
    >
      <svg viewBox="0 0 20 20" className="h-[15px] w-[15px]" fill="none">
        <path
          d="M3.5 14L7.5 9.5L11 12.2L16.5 6"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M13 6H16.5V9.5"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  )
}

export default function MainLayout() {
  return (
    <NewsToolbarProvider>
      <MainLayoutInner />
    </NewsToolbarProvider>
  )
}

function MainLayoutInner() {
  const location = useLocation()
  const { content } = useNewsToolbar()
  const { lang } = useLanguageStore()
  const t = useGlobalI18n()
  const hydrateFromServer = useSettingsStore((s) => s.hydrateFromServer)

  const { data: globalSettings } = useQuery({
    queryKey: ['global-settings'],
    queryFn: llmApi.getSettings,
    staleTime: 60 * 1000,
    retry: 1,
  })

  useEffect(() => {
    if (globalSettings) {
      hydrateFromServer(globalSettings)
    }
  }, [globalSettings, hydrateFromServer])

  const isNewsPage =
    location.pathname === '/news' || location.pathname.startsWith('/news/')
  const hasNewsHeader = isNewsPage && Boolean(content.left || content.right)

  const renderNavItem = (
    item: (typeof primaryNav)[number] | (typeof quantNav)[number] | typeof settingsNav
  ) => {
    const Icon = item.icon
    const name = t.nav[item.key as keyof typeof t.nav]
    const isActive =
      location.pathname === item.href ||
      (item.href !== '/' && location.pathname.startsWith(item.href))

    return (
      <Link
        key={item.key}
        to={item.href}
        // Mouse clicks must not leave the link focused: browsers (notably
        // Safari/WebKit) paint a thick native focus ring that flashes on
        // every navigation click. Keyboard activation (detail === 0) keeps focus.
        onClick={(e) => {
          if (e.detail > 0) e.currentTarget.blur()
        }}
        className={cn(
          'group flex h-[34px] items-center gap-2.5 rounded-lg px-2.5 text-[13px] transition-all duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fh-accent-border)]',
          isActive
            ? 'bg-[var(--fh-surface)] font-medium text-[var(--fh-text)]'
            : 'text-[var(--fh-text-secondary)] hover:bg-[var(--fh-surface-hover)] hover:text-[var(--fh-text)]'
        )}
        style={isActive ? { boxShadow: 'var(--fh-pill-shadow)' } : undefined}
      >
        <Icon
          className={cn(
            'h-[15px] w-[15px] shrink-0 transition-colors',
            isActive
              ? 'text-[var(--fh-accent)]'
              : 'text-[var(--fh-text-secondary)]/85 group-hover:text-[var(--fh-text)]'
          )}
          strokeWidth={isActive ? 2 : 1.75}
        />
        <span className="truncate">{name}</span>
      </Link>
    )
  }

  return (
    <div className="fh-app flex h-screen overflow-hidden bg-[var(--fh-rail)] text-[var(--fh-text)]">
      {/* Borderless Tonal Sidebar Rail */}
      <aside className="flex w-[228px] shrink-0 flex-col bg-[var(--fh-rail)] px-3 pb-2 pt-3.5">
        {/* Brand Lockup */}
        <div className="mb-5 flex items-center px-2">
          <Link
            to="/"
            onClick={(e) => {
              if (e.detail > 0) e.currentTarget.blur()
            }}
            className="flex items-center gap-2.5 rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fh-accent-border)]"
          >
            <BrandMark />
            <span className="text-[14.5px] font-semibold tracking-[-0.02em] text-[var(--fh-text)]">
              FinnewsHunter
            </span>
          </Link>
        </div>

        {/* Navigation Groups. The scroll container carries 6px of inline
            padding compensated by negative margin: without it, overflow-y-auto
            clips the active pill's 1px outer shadow on the left/right edges,
            making clicked items look shaved flat on both sides. */}
        <nav className="-mx-1.5 flex flex-1 flex-col overflow-y-auto px-1.5 pb-1.5">
          <div>
            <div className="mb-1.5 px-2.5 text-[11px] font-medium tracking-wide text-[var(--fh-text-secondary)]/70">
              {lang === 'zh' ? '市场与情报' : 'Market'}
            </div>
            <div className="space-y-0.5">{primaryNav.map(renderNavItem)}</div>
          </div>

          <div className="mt-6">
            <div className="mb-1.5 px-2.5 text-[11px] font-medium tracking-wide text-[var(--fh-text-secondary)]/70">
              {lang === 'zh' ? '量化与系统' : 'Quant & System'}
            </div>
            <div className="space-y-0.5">{quantNav.map(renderNavItem)}</div>
          </div>

          {/* Settings is the last navigation row, pinned to the very bottom. */}
          <div className="mt-auto pt-6">{renderNavItem(settingsNav)}</div>
        </nav>
      </aside>

      {/* Elevated Rounded Inset Workspace Sheet (Zero harsh grid lines) */}
      <div
        className="flex min-w-0 flex-1 pb-3 pl-0 pr-4 pt-3 transition-[padding-right] duration-300"
        style={{ paddingRight: 'max(16px, max(var(--fh-global-agent-w, 0px), var(--fh-stock-drawer-w, 0px)))' }}
      >
        <div
          className="fh-sheet flex min-w-0 flex-1 flex-col overflow-hidden rounded-2xl bg-[var(--fh-bg)]"
          style={{
            boxShadow: '0 0 0 1px var(--fh-sheet-ring), 0 1px 8px rgba(15, 23, 42, 0.03)',
          }}
        >
          {hasNewsHeader && (
            <header className="flex h-13 shrink-0 items-center justify-between gap-4 bg-[var(--fh-bg)] px-6 pt-2">
              <div className="flex min-w-0 flex-1 items-center gap-3">
                {content.left && <div className="w-full max-w-md">{content.left}</div>}
              </div>
              <div className="flex shrink-0 items-center gap-2">{content.right}</div>
            </header>
          )}

          <main className="flex-1 overflow-auto bg-[var(--fh-bg)]">
            <Outlet />
          </main>
        </div>
      </div>
      <GlobalAgentDrawer />
    </div>
  )
}
