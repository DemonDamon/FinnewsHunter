import { useEffect, useRef, useState } from 'react'
import { Outlet, Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Menu, Monitor, Moon, Search, Settings, Sun, X } from 'lucide-react'
import { llmApi } from '@/lib/api-client'
import GlobalAgentDrawer from '@/components/GlobalAgentDrawer'
import { NewsToolbarProvider, useNewsToolbar } from '@/context/NewsToolbarContext'
import { useLanguageStore } from '@/store/useLanguageStore'
import { useSettingsStore } from '@/store/useSettingsStore'
import { useResearchDesk } from '@/store/useResearchDesk'
import { useThemePreference } from '@/theme/appearance'
import { BrandMark } from './ResearchPanel'
import './workspace.css'

const pages = [
  ['/', '市场概览', 'Overview'],
  ['/news', '新闻流', 'News'],
  ['/stock', '个股分析', 'Stocks'],
  ['/alpha-mining', '因子研究', 'Factors'],
  ['/agents', '智能体监控', 'Agents'],
  ['/tasks', '采集任务', 'Tasks'],
] as const

function askAboutSelection() {
  const selected = window.getSelection()
  if (!selected?.rangeCount || !selected.toString().trim()) return false
  const node = selected.getRangeAt(0).commonAncestorContainer
  if (!document.querySelector('main')?.contains(node)) return false
  window.dispatchEvent(new CustomEvent('fh:ask', { detail: selected.toString().trim() }))
  selected.removeAllRanges()
  return true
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
  const navigate = useNavigate()
  const { content } = useNewsToolbar()
  const zh = useLanguageStore(s => s.lang === 'zh')
  const hydrate = useSettingsStore(s => s.hydrateFromServer)
  const { assistantOpen, setAssistantOpen } = useResearchDesk()
  const [theme, setTheme] = useThemePreference()
  const [menu, setMenu] = useState(false)
  const search = useRef<HTMLDialogElement>(null)
  const shortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K'
  const { data: globalSettings } = useQuery({
    queryKey: ['global-settings'],
    queryFn: llmApi.getSettings,
    staleTime: 60 * 1000,
    retry: 1,
  })
  useEffect(() => {
    if (globalSettings) hydrate(globalSettings)
  }, [globalSettings, hydrate])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return
      if (e.key === 'Escape') setMenu(false)
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        if (!search.current?.open && !document.querySelector('dialog.fh-confirm[open], [role="dialog"][data-state="open"]') && !askAboutSelection()) {
          const field = document.querySelector<HTMLTextAreaElement>('.fh-research-panel[open] form textarea')
          if (assistantOpen && field && document.activeElement === field) setAssistantOpen(false)
          else {
            setAssistantOpen(true)
            requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('.fh-research-panel[open] form textarea')?.focus())
          }
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [assistantOpen, setAssistantOpen])

  const hasNewsHeader = location.pathname === '/news' && Boolean(content.left || content.right)
  const label = zh ? '搜索股票或新闻' : 'Search stocks or news'
  const assistant = zh ? (assistantOpen ? '关闭研究助手' : '打开全局助手') : (assistantOpen ? 'Close assistant' : 'Open global assistant')
  const themeName = zh ? '切换主题' : 'Switch theme'

  return (
    <div className="fh-app">
      <header className="fh-masthead">
        <button className="fh-icon fh-menu" aria-label={zh ? '导航' : 'Menu'} aria-expanded={menu} onClick={() => setMenu(!menu)}>
          {menu ? <X /> : <Menu />}
        </button>
        <Link to="/" className="fh-brand" onClick={() => setMenu(false)}>
          <BrandMark className="w-10" /><span>Finnews<b>Hunter</b></span>
        </Link>
        <nav data-open={menu} aria-label={zh ? '主导航' : 'Main'}>
          {pages.map(([path, cn, en]) => (
            <NavLink key={path} to={path} end={path === '/'} onClick={() => setMenu(false)}>{zh ? cn : en}</NavLink>
          ))}
        </nav>
        <button className="fh-search" aria-label={label} onClick={() => { setMenu(false); search.current?.showModal() }}>
          <Search size={16} /><span>{label}</span>
        </button>
        <button className="fh-icon fh-theme" title={themeName} aria-label={themeName} onClick={() => setTheme(theme === 'system' ? 'light' : theme === 'light' ? 'dark' : 'system')}>
          {theme === 'system' ? <Monitor /> : theme === 'light' ? <Sun /> : <Moon />}
        </button>
        <NavLink className="fh-icon" to="/settings" aria-label={zh ? '设置' : 'Settings'} onClick={() => setMenu(false)}><Settings /></NavLink>
        <button className="fh-assist-trigger" title={`${assistant} (${shortcut})`} aria-label={assistant} aria-expanded={assistantOpen}
          onMouseDown={e => e.preventDefault()}
          onClick={() => { setMenu(false); if (!askAboutSelection()) setAssistantOpen(!assistantOpen) }}>
          <BrandMark className="w-6" /><span>{zh ? '研究助手' : 'Assistant'}</span><kbd>{shortcut}</kbd>
        </button>
      </header>
      <div className="fh-sheet" onPointerDown={() => setMenu(false)}>
        {hasNewsHeader && (
          <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 px-4 pt-4 sm:px-7">
            <div className="min-w-0 max-w-md flex-auto">{content.left}</div>
            <div className="flex flex-wrap items-center gap-2">{content.right}</div>
          </header>
        )}
        <main className="min-h-0 flex-1 overflow-auto"><Outlet /></main>
      </div>
      <dialog ref={search} className="fh-search-dialog" aria-label={label}>
        <form onSubmit={e => {
          e.preventDefault()
          const query = String(new FormData(e.currentTarget).get('query') || '').trim()
          if (!query) return
          const destination = (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') ?? 'stock'
          search.current?.close()
          navigate(`/${destination}?q=${encodeURIComponent(query)}`)
        }}>
          <div className="flex items-center gap-3">
            <Search size={20} /><input name="query" required aria-label={label} placeholder={label} className="min-w-0 flex-1 bg-transparent py-2 outline-none" />
            <button type="button" className="fh-icon" aria-label={zh ? '关闭' : 'Close'} onClick={() => search.current?.close()}><X /></button>
          </div>
          <div className="mt-4 flex gap-2">
            <button value="stock">{zh ? '查个股' : 'Stocks'} ↵</button>
            <button value="news">{zh ? '搜新闻' : 'News'}</button>
          </div>
        </form>
      </dialog>
      <GlobalAgentDrawer />
    </div>
  )
}
