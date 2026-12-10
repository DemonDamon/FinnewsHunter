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
  ChevronRight,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { llmApi } from '@/lib/api-client'
import { useModelConfig } from '@/components/ModelSelector'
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
  const modelConfig = useModelConfig()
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

  const activeProviderMeta = globalSettings?.providers.find(
    (p) => p.value === modelConfig.provider
  )
  const isModelReady = activeProviderMeta ? activeProviderMeta.has_api_key : true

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
        className={cn(
          'group flex h-[34px] items-center gap-2.5 rounded-lg px-2.5 text-[13px] transition-all duration-150',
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
      <aside className="flex w-[228px] shrink-0 flex-col bg-[var(--fh-rail)] px-3 py-3.5">
        {/* Brand Lockup */}
        <div className="mb-5 flex items-center px-2">
          <Link to="/" className="flex items-center gap-2.5 focus:outline-none">
            <BrandMark />
            <span className="text-[14.5px] font-semibold tracking-[-0.02em] text-[var(--fh-text)]">
              FinnewsHunter
            </span>
          </Link>
        </div>

        {/* Navigation Groups */}
        <nav className="flex flex-1 flex-col overflow-y-auto">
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

          {/* Bottom Global Settings & Active Model Anchor */}
          <div className="mt-auto space-y-2 pt-6">
            <Link
              to="/settings?tab=models"
              className="group flex items-center justify-between gap-2 rounded-lg bg-[var(--fh-surface)]/70 px-2.5 py-2 transition-all hover:bg-[var(--fh-surface)]"
              style={{ boxShadow: '0 0 0 1px var(--fh-sheet-ring)' }}
              title={lang === 'zh' ? '点击前往模型服务设置' : 'Configure model providers'}
            >
              <div className="flex min-w-0 items-center gap-2">
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{
                    backgroundColor: isModelReady
                      ? 'var(--fh-success)'
                      : 'var(--fh-danger)',
                  }}
                />
                <div className="min-w-0">
                  <div className="truncate font-mono-num text-[11.5px] font-medium text-[var(--fh-text)]">
                    {modelConfig.model}
                  </div>
                  <div className="truncate text-[10.5px] text-[var(--fh-text-secondary)]">
                    {activeProviderMeta
                      ? lang === 'zh'
                        ? activeProviderMeta.label
                        : activeProviderMeta.label_en
                      : modelConfig.provider}
                  </div>
                </div>
              </div>
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--fh-text-secondary)]/60 transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--fh-text)]" />
            </Link>

            {renderNavItem(settingsNav)}

            <div className="flex items-center justify-between px-2.5 pt-1 text-[10.5px] text-[var(--fh-text-secondary)]/70">
              <span>AgenticX</span>
              <span className="font-mono-num">v0.6.5</span>
            </div>
          </div>
        </nav>
      </aside>

      {/* Elevated Rounded Inset Workspace Sheet (Zero harsh grid lines) */}
      <div className="flex min-w-0 flex-1 p-2 pl-0">
        <div
          className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-2xl bg-[var(--fh-bg)]"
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
    </div>
  )
}
