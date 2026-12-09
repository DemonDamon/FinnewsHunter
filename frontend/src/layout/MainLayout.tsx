import { Outlet, Link, useLocation } from 'react-router-dom'
import {
  LayoutDashboard,
  Newspaper,
  TrendingUp,
  Activity,
  SlidersHorizontal,
  Sigma,
  Sun,
  Moon,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import ModelSelector from '@/components/ModelSelector'
import { NewsToolbarProvider, useNewsToolbar } from '@/context/NewsToolbarContext'
import { useLanguageStore, useGlobalI18n } from '@/store/useLanguageStore'
import { applyAppearance, useAppearanceMode } from '@/theme/appearance'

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

function BrandMark() {
  return (
    <span
      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[var(--fh-ink-panel)] text-[var(--fh-ink-panel-text)]"
      aria-hidden="true"
    >
      <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none">
        <path
          d="M3.5 14L7.5 9.5L11 12.2L16.5 6"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M13 6H16.5V9.5"
          stroke="currentColor"
          strokeWidth="1.8"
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
  const { lang, setLang } = useLanguageStore()
  const appearance = useAppearanceMode()
  const t = useGlobalI18n()

  const isNewsPage =
    location.pathname === '/news' || location.pathname.startsWith('/news/')

  const pageTitle = (() => {
    if (location.pathname === '/') {
      return lang === 'zh' ? '总览' : 'Overview'
    }
    if (location.pathname.startsWith('/news')) {
      return lang === 'zh' ? '新闻流' : 'News Wire'
    }
    if (location.pathname.startsWith('/stock/')) {
      const code = location.pathname.replace('/stock/', '').toUpperCase()
      return lang === 'zh' ? `个股分析 · ${code}` : `Equity · ${code}`
    }
    if (location.pathname.startsWith('/stock')) {
      return lang === 'zh' ? '个股分析' : 'Equity Analysis'
    }
    if (location.pathname.startsWith('/alpha-mining')) {
      return lang === 'zh' ? 'Alpha 因子挖掘' : 'Alpha Factor Mining'
    }
    if (location.pathname.startsWith('/agents')) {
      return lang === 'zh' ? '智能体监控' : 'Agent Monitor'
    }
    if (location.pathname.startsWith('/tasks')) {
      return lang === 'zh' ? '任务管理' : 'Task Manager'
    }
    return t.header.title
  })()

  const renderNavItem = (
    item: (typeof primaryNav)[number] | (typeof quantNav)[number]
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
        className={cn(
          'group relative flex h-9 items-center gap-2.5 rounded-md px-3 text-[13px] transition-colors',
          isActive
            ? 'bg-[var(--fh-surface-muted)] font-semibold text-[var(--fh-text)]'
            : 'font-medium text-[var(--fh-text-secondary)] hover:bg-[var(--fh-surface-hover)] hover:text-[var(--fh-text)]'
        )}
      >
        {isActive && (
          <span
            className="absolute left-0 top-1/2 h-4 w-[2.5px] -translate-y-1/2 rounded-r bg-[var(--fh-accent)]"
            aria-hidden="true"
          />
        )}
        <Icon
          className={cn(
            'h-4 w-4 shrink-0 transition-colors',
            isActive
              ? 'text-[var(--fh-accent)]'
              : 'text-[var(--fh-text-secondary)] group-hover:text-[var(--fh-text)]'
          )}
          strokeWidth={isActive ? 2 : 1.75}
        />
        <span className="truncate">{name}</span>
      </Link>
    )
  }

  return (
    <div className="fh-app flex h-screen overflow-hidden bg-[var(--fh-bg)] text-[var(--fh-text)]">
      {/* Left Navigation Rail */}
      <aside className="flex w-56 shrink-0 flex-col border-r border-[var(--fh-border)] bg-[var(--fh-surface)]">
        {/* Brand Masthead - Exact h-14 flush with main header */}
        <div className="flex h-14 shrink-0 items-center border-b border-[var(--fh-border)] px-4">
          <Link to="/" className="flex items-center gap-2.5 focus:outline-none">
            <BrandMark />
            <span className="text-[14.5px] font-semibold tracking-tight text-[var(--fh-text)]">
              FinnewsHunter
            </span>
          </Link>
        </div>

        {/* Grouped Navigation */}
        <nav className="flex-1 overflow-y-auto px-2.5 py-4">
          <div className="mb-5">
            <div className="mb-1.5 px-3 text-[11px] font-medium text-[var(--fh-text-secondary)]/80">
              {lang === 'zh' ? '市场与情报' : 'Market'}
            </div>
            <div className="space-y-0.5">{primaryNav.map(renderNavItem)}</div>
          </div>

          <div>
            <div className="mb-1.5 px-3 text-[11px] font-medium text-[var(--fh-text-secondary)]/80">
              {lang === 'zh' ? '量化与系统' : 'Quant & System'}
            </div>
            <div className="space-y-0.5">{quantNav.map(renderNavItem)}</div>
          </div>
        </nav>

        {/* Minimal Footer */}
        <div className="shrink-0 border-t border-[var(--fh-border)] px-4 py-2.5">
          <div className="flex items-center justify-between text-[11px] text-[var(--fh-text-secondary)]">
            <span>AgenticX</span>
            <span className="font-mono-num opacity-75">v0.6.5</span>
          </div>
        </div>
      </aside>

      {/* Main Content Workspace */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Top Utility Header - Exact h-14 flush with sidebar header */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-[var(--fh-border)] bg-[var(--fh-surface)] px-6">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            {isNewsPage && content.left ? (
              <div className="w-full max-w-md">{content.left}</div>
            ) : (
              <h1 className="truncate text-[14px] font-semibold tracking-tight text-[var(--fh-text)]">
                {pageTitle}
              </h1>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {isNewsPage && content.right}

            {/* Segmented Language Toggle */}
            <div
              className="inline-flex h-8 items-center rounded-md border border-[var(--fh-border)] bg-[var(--fh-surface-muted)] p-0.5"
              role="group"
              aria-label="Language"
            >
              <button
                type="button"
                onClick={() => setLang('zh')}
                className={cn(
                  'h-7 rounded px-2 text-xs font-medium transition-colors',
                  lang === 'zh'
                    ? 'bg-[var(--fh-surface)] text-[var(--fh-text)] shadow-xs'
                    : 'text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)]'
                )}
              >
                中文
              </button>
              <button
                type="button"
                onClick={() => setLang('en')}
                className={cn(
                  'h-7 rounded px-2 text-xs font-medium transition-colors',
                  lang === 'en'
                    ? 'bg-[var(--fh-surface)] text-[var(--fh-text)] shadow-xs'
                    : 'text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)]'
                )}
              >
                EN
              </button>
            </div>

            {/* Theme Toggle */}
            <button
              type="button"
              aria-pressed={appearance === 'dark'}
              onClick={() => applyAppearance(appearance === 'dark' ? 'light' : 'dark')}
              title={appearance === 'dark' ? '切换浅色模式' : '切换深色模式'}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--fh-border)] bg-[var(--fh-surface)] px-2.5 text-xs font-medium text-[var(--fh-text-secondary)] transition-colors hover:border-[var(--fh-border-strong)] hover:text-[var(--fh-text)]"
            >
              {appearance === 'dark' ? (
                <>
                  <Sun className="h-3.5 w-3.5" />
                  <span>{lang === 'zh' ? '浅色' : 'Light'}</span>
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5" />
                  <span>{lang === 'zh' ? '深色' : 'Dark'}</span>
                </>
              )}
            </button>

            <ModelSelector />
          </div>
        </header>

        {/* Scrollable Route Content */}
        <main className="flex-1 overflow-auto bg-[var(--fh-bg)]">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
