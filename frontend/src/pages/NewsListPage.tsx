import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'
import * as Tooltip from '@radix-ui/react-tooltip'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { confirmAction } from '@/components/ui/confirmAction'
import { newsApi, analysisApi } from '@/lib/api-client'
import { cn } from '@/lib/utils'
import type { News } from '@/types/api'
import {
  RefreshCw,
  Newspaper,
  RefreshCcw,
  XCircle,
  Search,
  X,
  Check,
  Minus,
  Trash2,
  Radio,
  Columns2,
  LayoutGrid,
  Table2,
} from 'lucide-react'
import NewsDetailDrawer from '@/components/NewsDetailDrawer'
import { useNewsToolbar } from '@/context/NewsToolbarContext'
import { useDebounce } from '@/hooks/useDebounce'
import { useModelConfig } from '@/components/ModelSelector'
import { useGlobalI18n, useLanguageStore } from '@/store/useLanguageStore'
import {
  NEWS_SOURCES,
  NEWS_PREFERENCES_KEY,
  VIEW_MODE_STORAGE_KEY,
  feedUpdate,
  getSourceDisplayName,
  matchesNews,
  readNewsPreferences,
  type FilterType,
  type NewsViewMode,
} from '@/components/news/news-utils'
import { useReadingPosition } from '@/components/news/useReadingPosition'
import '@/components/news/news-feed.css'
import NewsSplitReader from '@/components/news/NewsSplitReader'
import NewsTicker from '@/components/news/NewsTicker'
import {
  NewsWireView,
  NewsEditorialView,
  NewsTableView,
} from '@/components/news/NewsViewRenderers'

function SearchBox({ query, onSearch }: { query: string; onSearch: (query: string) => void }) {
  const t = useGlobalI18n()
  const zh = useLanguageStore(s => s.lang === 'zh')
  const [localQuery, setLocalQuery] = useState(query)
  const isComposingRef = useRef(false)

  useEffect(() => {
    setLocalQuery(query)
  }, [query])

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value
    setLocalQuery(value)
    if (!isComposingRef.current) {
      onSearch(value)
    }
  }

  const handleCompositionEnd = (e: React.CompositionEvent<HTMLInputElement>) => {
    isComposingRef.current = false
    onSearch(e.currentTarget.value)
  }

  const handleClear = () => {
    setLocalQuery('')
    onSearch('')
  }

  return (
    <div className="relative w-full">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--fh-text-secondary)]" />
      <input
        type="text"
        aria-label={t.news.search}
        placeholder={t.news.search}
        value={localQuery}
        onCompositionStart={() => {
          isComposingRef.current = true
        }}
        onCompositionEnd={handleCompositionEnd}
        onChange={handleChange}
        className="h-8 w-full rounded-lg border border-[var(--fh-border)] bg-[var(--fh-surface-muted)] pl-9 pr-8 text-xs text-[var(--fh-text)] placeholder:text-[var(--fh-text-secondary)] focus:border-[var(--fh-accent)] focus:bg-[var(--fh-surface)] focus:outline-none"
      />
      {localQuery && (
        <button
          type="button"
          onClick={handleClear}
          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--fh-text-secondary)] transition-colors hover:text-[var(--fh-text)]"
          aria-label={zh ? '清除搜索' : 'Clear search'}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  )
}

function readStoredViewMode(): NewsViewMode {
  try {
    const raw = window.localStorage.getItem(VIEW_MODE_STORAGE_KEY)
    if (raw === 'wire' || raw === 'split' || raw === 'editorial' || raw === 'table') {
      return raw
    }
  } catch {
    // ignore storage errors
  }
  return 'wire'
}

export default function NewsListPage() {
  return (
    <Tooltip.Provider delayDuration={240}>
      <NewsFeed />
    </Tooltip.Provider>
  )
}

function NewsFeed() {
  const t = useGlobalI18n()
  const { lang } = useLanguageStore()
  const zh = lang === 'zh'
  const queryClient = useQueryClient()

  const [preferences] = useState(() => {
    try {
      return readNewsPreferences(localStorage.getItem(NEWS_PREFERENCES_KEY))
    } catch {
      return readNewsPreferences(null)
    }
  })
  const [params, setParams] = useSearchParams({ q: preferences.query })
  const searchQuery = params.get('q') ?? ''
  const debouncedSearchQuery = useDebounce(searchQuery.trim(), 250)
  const [viewMode, setViewMode] = useState<NewsViewMode>(readStoredViewMode)
  const [activeFilter, setActiveFilter] = useState<FilterType>(preferences.filter)
  const [activeSource, setActiveSource] = useState(preferences.source)
  const [activeTicker, setActiveTicker] = useState(preferences.ticker)
  const [analyzingNewsId, setAnalyzingNewsId] = useState<number | null>(null)
  const [checkingRefresh, setCheckingRefresh] = useState(false)
  const [selectedNewsId, setSelectedNewsId] = useState<number | null>(null)
  const [splitActiveId, setSplitActiveId] = useState(preferences.activeId)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [selectedNewsIds, setSelectedNewsIds] = useState<Set<number>>(new Set())
  const [lastSelectedNewsId, setLastSelectedNewsId] = useState<number | null>(null)
  const [expandedStocks, setExpandedStocks] = useState<Set<number>>(new Set())
  const [online, setOnline] = useState(() => navigator.onLine)
  const scope = JSON.stringify([activeSource, activeFilter, activeTicker, debouncedSearchQuery])

  useEffect(() => {
    try {
      localStorage.setItem(NEWS_PREFERENCES_KEY, JSON.stringify({
        source: activeSource, filter: activeFilter, ticker: activeTicker,
        query: searchQuery, activeId: splitActiveId,
      }))
    } catch {
      // Storage is optional.
    }
  }, [activeSource, activeFilter, activeTicker, searchQuery, splitActiveId])

  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    window.addEventListener('offline', update)
    window.addEventListener('online', update)
    return () => {
      window.removeEventListener('offline', update)
      window.removeEventListener('online', update)
    }
  }, [])

  const updateViewMode = useCallback((mode: NewsViewMode) => {
    setViewMode(mode)
    try {
      window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, mode)
    } catch {
      // ignore storage errors
    }
  }, [])

  const getSourceName = useCallback(
    (sourceValue: string) => getSourceDisplayName(sourceValue, zh),
    [zh]
  )

  const handleSearch = useCallback((query: string) => {
    const next = new URLSearchParams(params)
    if (query) next.set('q', query)
    else next.delete('q')
    setParams(next, { replace: true })
  }, [params, setParams])

  const { setContent } = useNewsToolbar()
  const modelConfig = useModelConfig()

  useEffect(() => {
    const handleNewsSelect = (e: CustomEvent<number>) => {
      setSelectedNewsId(e.detail)
      setDrawerOpen(true)
    }
    window.addEventListener('news-select', handleNewsSelect as EventListener)
    return () => {
      window.removeEventListener('news-select', handleNewsSelect as EventListener)
    }
  }, [])

  useEffect(() => {
    setSelectedNewsIds(new Set())
    setLastSelectedNewsId(null)
  }, [scope])

  const {
    data: newsList,
    isLoading,
    isError,
    isPaused,
    refetch,
    error,
  } = useQuery<News[], Error>({
    queryKey: ['news', 'latest', activeSource],
    queryFn: async () => {
      const items = await newsApi.getLatestNews({
        source: activeSource === 'all' ? undefined : activeSource,
        limit: 200,
      })
      if (!Array.isArray(items)) throw new Error(zh ? '新闻数据格式异常' : 'Invalid feed response')
      return items
    },
    staleTime: 1 * 60 * 1000,
    refetchInterval: checkingRefresh ? 5000 : 60_000,
    refetchIntervalInBackground: true,
    retry: 3,
    retryDelay: (attemptIndex) => Math.min(1000 * 2 ** attemptIndex, 30000),
  })

  const disconnected = !online || isPaused || (isError && 'code' in error && error.code === 'ERR_NETWORK')
  const [snapshot, setSnapshot] = useState<{ scope: string; items: News[] } | null>(null)

  useEffect(() => {
    if (!checkingRefresh) return
    const timer = window.setTimeout(() => setCheckingRefresh(false), 120_000)
    return () => window.clearTimeout(timer)
  }, [checkingRefresh])

  const { mutate: refresh, isPending: refreshPending } = useMutation({
    mutationFn: newsApi.forceRefresh,
    onSuccess: result => {
      if (!result.success) {
        toast.error(result.message || (zh ? '刷新失败' : 'Refresh failed'))
        return
      }
      setCheckingRefresh(true)
      toast.success(zh ? '已提交采集任务，正在检查更新' : 'Crawl requested. Checking for updates.')
    },
    onError: (err: Error) => {
      toast.error(`${zh ? '刷新失败' : 'Refresh failed'}: ${err.message}`)
    },
  })
  const isRefreshing = refreshPending || checkingRefresh

  const analyzeMutation = useMutation({
    mutationFn: (newsId: number) => analysisApi.analyzeNews(newsId, modelConfig),
    onSuccess: (data) => {
      setAnalyzingNewsId(null)
      if (data.success) {
        toast.success(zh ? '分析完成' : 'Analysis complete')
        queryClient.invalidateQueries({ queryKey: ['news'] })
        queryClient.invalidateQueries({ queryKey: ['analysis'] })
      } else {
        toast.error(`${t.news.analysisFailed}: ${data.error}`)
      }
    },
    onError: (err: Error) => {
      setAnalyzingNewsId(null)
      toast.error(`${t.news.analysisFailed}: ${err.message}`)
    },
  })

  const batchAnalyzeMutation = useMutation({
    mutationFn: (newsIds: number[]) =>
      analysisApi.batchAnalyzeNews(newsIds, modelConfig),
    onSuccess: (data) => {
      if (data.success) {
        const message = t.news.analysisComplete
          .replace('{success}', data.success_count.toString())
          .replace('{failed}', data.failed_count.toString())
        toast.success(message)
        queryClient.invalidateQueries({ queryKey: ['news'] })
        queryClient.invalidateQueries({ queryKey: ['analysis'] })
      } else {
        toast.error(data.message || t.news.analysisFailed)
      }
    },
    onError: (err: Error) => {
      toast.error(`${t.news.analysisFailed}: ${err.message}`)
    },
  })

  const handleBatchAnalyze = useCallback(() => {
    if (selectedNewsIds.size === 0) return
    batchAnalyzeMutation.mutate(Array.from(selectedNewsIds))
  }, [selectedNewsIds, batchAnalyzeMutation])

  const batchDeleteMutation = useMutation({
    mutationFn: (newsIds: number[]) => newsApi.batchDeleteNews(newsIds),
    onSuccess: (data) => {
      if (data.success) {
        toast.success(data.message || t.news.deleteSelected)
        setSnapshot(null)
        setSelectedNewsIds(new Set())
        setLastSelectedNewsId(null)
        queryClient.invalidateQueries({ queryKey: ['news'] })
      } else {
        toast.error(data.message || (zh ? '删除失败' : 'Delete failed'))
      }
    },
    onError: (err: Error) => {
      toast.error(`${zh ? '删除失败' : 'Delete failed'}: ${err.message}`)
    },
  })

  const toggleNewsSelection = useCallback((newsId: number) => {
    setSelectedNewsIds((prev) => {
      const next = new Set(prev)
      if (next.has(newsId)) next.delete(newsId)
      else next.add(newsId)
      return next
    })
  }, [])

  const selectRange = useCallback(
    (startId: number, endId: number, items: Array<{ id: number }>) => {
      if (!items || items.length === 0) return
      const startIndex = items.findIndex((n) => n.id === startId)
      const endIndex = items.findIndex((n) => n.id === endId)
      if (startIndex === -1 || endIndex === -1) return

      const minIndex = Math.min(startIndex, endIndex)
      const maxIndex = Math.max(startIndex, endIndex)
      setSelectedNewsIds((prev) => {
        const next = new Set(prev)
        for (let i = minIndex; i <= maxIndex; i++) {
          next.add(items[i].id)
        }
        return next
      })
    },
    []
  )

  const clearSelection = useCallback(() => {
    setSelectedNewsIds(new Set())
    setLastSelectedNewsId(null)
  }, [])

  const handleBatchDelete = useCallback(async () => {
    if (selectedNewsIds.size === 0) return
    const count = selectedNewsIds.size
    const confirmMessage = t.news.confirmDelete.replace('{count}', count.toString())
    if (await confirmAction(confirmMessage)) {
      batchDeleteMutation.mutate(Array.from(selectedNewsIds))
    }
  }, [selectedNewsIds, batchDeleteMutation, t])

  const handleForceRefresh = useCallback(() => {
    if (isRefreshing) {
      toast.warning(t.news.crawling)
      return
    }
    refresh({ source: 'sina' })
  }, [isRefreshing, refresh, t.news.crawling])

  useEffect(() => {
    const searchBox = <SearchBox query={searchQuery} onSearch={handleSearch} />
    const refreshButton = (
      <button
        type="button"
        onClick={handleForceRefresh}
        disabled={isRefreshing || !online}
        className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--fh-border)] bg-[var(--fh-surface)] px-3 text-xs font-medium text-[var(--fh-text)] transition-colors hover:border-[var(--fh-border-strong)] hover:bg-[var(--fh-surface-hover)] disabled:opacity-50"
      >
        <RefreshCw
          className={cn('h-3.5 w-3.5 text-[var(--fh-text-secondary)]', isRefreshing && 'animate-spin')}
        />
        <span>{isRefreshing ? (zh ? '检查更新中' : 'Checking for updates') : t.news.refreshNow}</span>
      </button>
    )

    setContent({ left: searchBox, right: refreshButton })
    return () => {
      setContent({ left: null, right: null })
    }
  }, [
    isRefreshing,
    online,
    searchQuery,
    zh,
    setContent,
    handleSearch,
    handleForceRefresh,
    t.news.refreshNow,
  ])

  const handleAnalyze = useCallback(
    (newsId: number) => {
      setAnalyzingNewsId(newsId)
      analyzeMutation.mutate(newsId)
    },
    [analyzeMutation]
  )

  const toggleStockExpand = useCallback((newsId: number) => {
    setExpandedStocks((prev) => {
      const next = new Set(prev)
      if (next.has(newsId)) next.delete(newsId)
      else next.add(newsId)
      return next
    })
  }, [])

  const { filteredNews, pending, hold } = useMemo(() => {
    const query = debouncedSearchQuery.toLowerCase()
    const matches = (news: News) => matchesNews(news, query, activeFilter, activeTicker, zh)
    const update = feedUpdate(snapshot?.scope === scope ? snapshot.items : [], newsList ?? [])
    const filteredNews = update.items.filter(matches)
    if (!filteredNews.length) return { filteredNews: newsList?.filter(matches) ?? [], pending: [], hold: false }
    return { filteredNews, pending: update.pending.filter(matches), hold: update.pending.length > 0 }
  }, [snapshot, scope, newsList, debouncedSearchQuery, activeFilter, activeTicker, zh])

  useEffect(() => {
    if (!newsList || hold || (snapshot?.scope === scope && snapshot.items === newsList)) return
    setSnapshot({ scope, items: newsList })
  }, [newsList, scope, snapshot, hold])

  const feedPane = useReadingPosition(viewMode, scope, viewMode !== 'split' && !!filteredNews.length)
  const showNewItems = () => {
    if (!newsList || !pending.length) return
    setSnapshot({ scope, items: newsList })
    if (viewMode === 'split') setSplitActiveId(pending[0].id)
    else if (feedPane.current) feedPane.current.scrollTop = 0
    clearSelection()
  }

  const handleRead = useCallback((newsId: number) => {
    setSplitActiveId(newsId)
    updateViewMode('split')
  }, [updateViewMode])

  // Keyboard shortcuts: 1-4 switch view modes, j/k navigate in split view
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (drawerOpen || e.defaultPrevented || e.isComposing) return
      const target = e.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.closest('dialog, [role="dialog"]') ||
          target.isContentEditable)
      ) {
        return
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return

      if (e.key === '1') updateViewMode('wire')
      else if (e.key === '2') updateViewMode('split')
      else if (e.key === '3') updateViewMode('editorial')
      else if (e.key === '4') updateViewMode('table')
      else if ((e.key === 'j' || e.key === 'k') && viewMode === 'split' && filteredNews.length > 0) {
        e.preventDefault()
        const idx = filteredNews.findIndex((n) => n.id === splitActiveId)
        const nextIdx =
          e.key === 'j'
            ? Math.min(filteredNews.length - 1, idx < 0 ? 0 : idx + 1)
            : Math.max(0, idx < 0 ? 0 : idx - 1)
        setSplitActiveId(filteredNews[nextIdx].id)
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [drawerOpen, updateViewMode, viewMode, filteredNews, splitActiveId])

  const isAllSelected = useMemo(() => {
    if (!filteredNews || filteredNews.length === 0) return false
    return filteredNews.every((news) => selectedNewsIds.has(news.id))
  }, [filteredNews, selectedNewsIds])

  const isPartiallySelected = useMemo(() => {
    if (!filteredNews || filteredNews.length === 0) return false
    const selectedCount = filteredNews.filter((news) => selectedNewsIds.has(news.id)).length
    return selectedCount > 0 && selectedCount < filteredNews.length
  }, [filteredNews, selectedNewsIds])

  const handleSelectAll = useCallback(() => {
    if (!filteredNews) return
    if (isAllSelected) {
      setSelectedNewsIds((prev) => {
        const next = new Set(prev)
        filteredNews.forEach((news) => next.delete(news.id))
        return next
      })
      setLastSelectedNewsId(null)
    } else {
      setSelectedNewsIds((prev) => {
        const next = new Set(prev)
        filteredNews.forEach((news) => next.add(news.id))
        return next
      })
      if (filteredNews.length > 0) {
        setLastSelectedNewsId(filteredNews[filteredNews.length - 1].id)
      }
    }
  }, [filteredNews, isAllSelected])

  const handleCardClick = useCallback(
    (news: News, e: React.MouseEvent) => {
      if ((e.target as HTMLElement).closest('button, a, .selection-checkbox')) {
        return
      }
      const isCommandOrCtrl = e.metaKey || e.ctrlKey
      const isShift = e.shiftKey

      if (isCommandOrCtrl) {
        e.preventDefault()
        toggleNewsSelection(news.id)
        setLastSelectedNewsId(news.id)
        return
      }
      if (isShift) {
        e.preventDefault()
        if (lastSelectedNewsId !== null) {
          selectRange(lastSelectedNewsId, news.id, filteredNews)
        } else {
          toggleNewsSelection(news.id)
        }
        setLastSelectedNewsId(news.id)
        return
      }
      if (selectedNewsIds.has(news.id)) {
        toggleNewsSelection(news.id)
        setLastSelectedNewsId(null)
      } else {
        setSelectedNewsId(news.id)
        setDrawerOpen(true)
      }
    },
    [filteredNews, lastSelectedNewsId, selectRange, selectedNewsIds, toggleNewsSelection]
  )

  const handleCheckboxClick = useCallback(
    (news: News, e: React.MouseEvent) => {
      const isShift = e.shiftKey
      if (isShift && lastSelectedNewsId !== null) {
        selectRange(lastSelectedNewsId, news.id, filteredNews)
      } else {
        toggleNewsSelection(news.id)
      }
      setLastSelectedNewsId(news.id)
    },
    [filteredNews, lastSelectedNewsId, selectRange, toggleNewsSelection]
  )

  const handleOpenDrawer = useCallback((newsId: number) => {
    setSelectedNewsId(newsId)
    setDrawerOpen(true)
  }, [])

  const filterTabs: Array<{ key: FilterType; label: string; color?: string }> = [
    { key: 'all', label: t.news.all },
    { key: 'pending', label: t.news.pending },
    { key: 'positive', label: t.news.positive, color: 'var(--fh-up)' },
    { key: 'negative', label: t.news.negative, color: 'var(--fh-down)' },
    { key: 'neutral', label: t.news.neutral },
  ]

  const viewModes: Array<{
    key: NewsViewMode
    label: string
    icon: typeof Radio
    shortcut: string
    tip: string
  }> = [
    {
      key: 'wire',
      label: zh ? '实时电报' : 'Wire',
      icon: Radio,
      shortcut: '1',
      tip: zh ? '7×24 时间线快讯 + 右侧情绪标的面板 (快捷键 1)' : '7×24 Live Financial Wire (1)',
    },
    {
      key: 'split',
      label: zh ? '分栏研读' : 'Split',
      icon: Columns2,
      shortcut: '2',
      tip: zh ? '左列表右正文+AI研判沉浸阅读器，支持 J/K 切换 (快捷键 2)' : 'Master-Detail Research Reader (2)',
    },
    {
      key: 'editorial',
      label: zh ? '财经画报' : 'Editorial',
      icon: LayoutGrid,
      shortcut: '3',
      tip: zh ? '头条焦点横幅 + 双列深度卡片晨报版式 (快捷键 3)' : 'Editorial Broadsheet (3)',
    },
    {
      key: 'table',
      label: zh ? '量化矩阵' : 'Matrix',
      icon: Table2,
      shortcut: '4',
      tip: zh ? '高密度专业终端口径表格，适合批量筛查 (快捷键 4)' : 'Quant Terminal Matrix (4)',
    },
  ]

  return (
    <div className="fh-news flex h-full flex-col overflow-hidden bg-[var(--fh-bg)]">
      {/* Unified Sticky Filter & View-Mode Bar */}
      <div className="fh-news-controls z-10 shrink-0 border-b border-[var(--fh-border)] bg-[var(--fh-surface)] px-6 py-3">
        <div className="mx-auto max-w-[1440px] space-y-2.5">
          {/* Row 1: Sources */}
          <div className="fh-news-sources flex items-center gap-1.5">
            {NEWS_SOURCES.map((source) => {
              const active = activeSource === source.key
              return (
                <button
                  key={source.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setActiveSource(source.key)}
                  className={cn(
                    'shrink-0 rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                    active
                      ? 'bg-[var(--fh-ink-panel)] text-[var(--fh-ink-panel-text)]'
                      : 'text-[var(--fh-text-secondary)] hover:bg-[var(--fh-surface-hover)] hover:text-[var(--fh-text)]'
                  )}
                >
                  {getSourceName(source.key)}
                </button>
              )
            })}
          </div>

          {/* Row 2: Select All + Sentiment Filter + Active Ticker + 4-Mode View Switcher */}
          <div className="fh-news-tools flex flex-wrap items-center justify-between gap-3">
            <div className="fh-news-filters flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleSelectAll}
                className={cn(
                  'inline-flex h-8 items-center gap-2 rounded-lg border px-2.5 text-xs font-medium transition-colors',
                  isAllSelected || isPartiallySelected
                    ? 'border-[var(--fh-accent-border)] bg-[var(--fh-accent-soft)] text-[var(--fh-text)]'
                    : 'border-[var(--fh-border)] bg-[var(--fh-surface)] text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)]'
                )}
                aria-label={isAllSelected ? t.news.deselectAll : t.news.selectAll}
              >
                <span
                  className={cn(
                    'flex h-4 w-4 items-center justify-center rounded border transition-colors',
                    isAllSelected
                      ? 'border-[var(--fh-accent)] bg-[var(--fh-accent)] text-white'
                      : isPartiallySelected
                        ? 'border-[var(--fh-accent)] bg-[var(--fh-accent-soft)] text-[var(--fh-accent)]'
                        : 'border-[var(--fh-border-strong)] bg-[var(--fh-surface)]'
                  )}
                >
                  {isAllSelected && <Check className="h-3 w-3" strokeWidth={2.5} />}
                  {isPartiallySelected && <Minus className="h-3 w-3" strokeWidth={2.5} />}
                </span>
                <span>{isAllSelected ? t.news.deselectAll : t.news.selectAll}</span>
              </button>

              <span className="h-4 w-px bg-[var(--fh-border)]" aria-hidden="true" />

              {/* Sentiment Segmented Filter */}
              <div className="inline-flex flex-wrap items-center gap-0.5 rounded-lg border border-[var(--fh-border)] bg-[var(--fh-surface-muted)] p-0.5">
                {filterTabs.map((tab) => {
                  const active = activeFilter === tab.key
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setActiveFilter(tab.key)}
                      className={cn(
                        'inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-all',
                        active
                          ? 'bg-[var(--fh-surface)] text-[var(--fh-text)] shadow-xs'
                          : 'text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)]'
                      )}
                    >
                      {tab.color && (
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{ backgroundColor: tab.color }}
                        />
                      )}
                      <span>{tab.label}</span>
                    </button>
                  )
                })}
              </div>

              {activeTicker && (
                <NewsTicker
                  code={activeTicker}
                  zh={zh}
                  onSelect={() => setActiveTicker(null)}
                  className="font-mono-num inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--fh-accent-border)] bg-[var(--fh-accent-soft)] px-2.5 text-xs font-semibold text-[var(--fh-accent)] transition-opacity hover:opacity-80"
                >
                  <span>
                    {zh ? '标的' : 'Ticker'}: {activeTicker}
                  </span>
                  <X className="h-3 w-3" />
                </NewsTicker>
              )}
            </div>

            {/* Right: Count + 4-Mode View Switcher */}
            <div className="flex flex-wrap items-center gap-3">
              <div role="status" className="font-mono-num text-xs text-[var(--fh-text-secondary)]">
                {newsList && (disconnected || isError) ? (
                  <button type="button" onClick={() => refetch()} className="text-[var(--fh-danger)]">
                    {disconnected ? (zh ? '已断连' : 'Offline') : (zh ? '更新失败' : 'Update failed')}
                    {zh ? ' · 显示缓存 · 重试' : ' · Cached · Retry'}
                  </button>
                ) : pending.length ? (
                  <button type="button" onClick={showNewItems} className="font-semibold text-[var(--fh-accent)] hover:underline">
                    {zh ? `查看 ${pending.length} 条新消息` : `Show ${pending.length} new`}
                  </button>
                ) : newsList ? (zh ? `共 ${filteredNews.length} 条` : `${filteredNews.length} briefs`) : null}
              </div>

              <div
                className="fh-news-modes inline-flex items-center gap-0.5 rounded-lg border border-[var(--fh-border)] bg-[var(--fh-surface-muted)] p-0.5"
                role="tablist"
                aria-label={zh ? '新闻展示模式' : 'News display mode'}
              >
                {viewModes.map((mode) => {
                  const Icon = mode.icon
                  const active = viewMode === mode.key
                  return (
                    <button
                      key={mode.key}
                      type="button"
                      role="tab"
                      aria-label={mode.label}
                      aria-keyshortcuts={mode.shortcut}
                      aria-selected={active}
                      title={mode.tip}
                      onClick={() => updateViewMode(mode.key)}
                      className={cn(
                        'inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-all',
                        active
                          ? 'border border-[var(--fh-accent-border)] bg-[var(--fh-surface)] text-[var(--fh-text)] shadow-xs'
                          : 'border border-transparent text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)]'
                      )}
                    >
                      <Icon
                        className={cn(
                          'h-3.5 w-3.5',
                          active ? 'text-[var(--fh-accent)]' : 'opacity-75'
                        )}
                      />
                      <span>{mode.label}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          </div>

          {/* Batch Action Bar */}
          {selectedNewsIds.size > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-[var(--fh-border-strong)] bg-[var(--fh-surface-muted)] px-4 py-2 text-[var(--fh-text)]">
              <div className="flex items-center gap-3">
                <span className="font-mono-num text-xs font-medium">
                  {t.news.selectedItems.replace('{count}', selectedNewsIds.size.toString())}
                </span>
                <button
                  type="button"
                  onClick={clearSelection}
                  className="text-xs font-medium text-[var(--fh-accent)] hover:underline"
                >
                  {t.news.cancelSelection}
                </button>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleBatchAnalyze}
                  disabled={batchAnalyzeMutation.isPending}
                  className="inline-flex h-7 items-center gap-1.5 rounded-md bg-[var(--fh-ink-panel)] px-3 text-xs font-medium text-[var(--fh-ink-panel-text)] disabled:opacity-50"
                >
                  {batchAnalyzeMutation.isPending ? (
                    <>
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                      {t.news.analyzingSelected.replace(
                        '{count}',
                        selectedNewsIds.size.toString()
                      )}
                    </>
                  ) : activeFilter === 'positive' ||
                    activeFilter === 'negative' ||
                    activeFilter === 'neutral' ? (
                    <>
                      <RefreshCcw className="h-3.5 w-3.5" />
                      {t.news.reanalyzeAll}
                    </>
                  ) : (
                    <span>{t.news.analyzeAll}</span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleBatchDelete}
                  disabled={batchDeleteMutation.isPending}
                  className="inline-flex h-7 items-center gap-1.5 rounded-md border border-[var(--fh-danger)]/35 bg-[var(--fh-danger)]/10 px-3 text-xs font-medium text-[var(--fh-danger)] transition-colors hover:bg-[var(--fh-danger)]/15 disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>
                    {batchDeleteMutation.isPending ? t.common.loading : t.news.deleteSelected}
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Main Content Area */}
      <div
        key={viewMode}
        ref={feedPane}
        className={cn(
          'fh-news-content min-h-0 flex-1 px-6 py-4',
          viewMode === 'split' && filteredNews.length ? 'overflow-hidden' : 'overflow-y-auto'
        )}
      >
        {isLoading && !disconnected ? (
          <div className="fh-panel mx-auto flex h-64 max-w-[1360px] flex-col items-center justify-center gap-3">
            <RefreshCw className="h-5 w-5 animate-spin text-[var(--fh-accent)]" />
            <p className="text-sm text-[var(--fh-text-secondary)]">{t.common.loading}</p>
          </div>
        ) : !newsList && (isError || disconnected) ? (
          <div className="fh-panel mx-auto flex max-w-[1360px] flex-col items-center justify-center px-6 py-16 text-center">
            <XCircle className="mb-3 h-8 w-8 text-[var(--fh-danger)]" />
            <p className="text-base font-semibold text-[var(--fh-text)]">
              {disconnected ? (zh ? '新闻服务断连' : 'Feed disconnected') : (zh ? '新闻加载失败' : 'Failed to load feed')}
            </p>
            <p className="mt-1 text-xs text-[var(--fh-text-secondary)]">
              {disconnected ? (zh ? '请检查网络或服务连接' : 'Check your network or service connection') : error?.message}
            </p>
            <Button
              onClick={() => refetch()}
              variant="outline"
              size="sm"
              className="mt-4"
            >
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
              {zh ? '重试' : 'Retry'}
            </Button>
          </div>
        ) : filteredNews.length > 0 ? (
          viewMode === 'wire' ? (
            <NewsWireView
              items={filteredNews}
              selectedNewsIds={selectedNewsIds}
              onCardClick={handleCardClick}
              onCheckboxClick={handleCheckboxClick}
              analyzingNewsId={analyzingNewsId}
              onAnalyze={handleAnalyze}
              onRead={handleRead}
              expandedStocks={expandedStocks}
              onToggleStockExpand={toggleStockExpand}
              searchQuery={debouncedSearchQuery}
              zh={zh}
              onQuickFilterSentiment={setActiveFilter}
              onQuickFilterTicker={(code) =>
                setActiveTicker((prev) => (prev === code ? null : code))
              }
            />
          ) : viewMode === 'split' ? (
            <NewsSplitReader
              scope={scope}
              items={filteredNews}
              activeId={splitActiveId}
              onSelectActive={setSplitActiveId}
              selectedNewsIds={selectedNewsIds}
              onToggleSelect={(id, e) => {
                const found = filteredNews.find((n) => n.id === id)
                if (found && e) handleCheckboxClick(found, e)
                else toggleNewsSelection(id)
              }}
              analyzingNewsId={analyzingNewsId}
              onAnalyze={handleAnalyze}
              onOpenDrawer={handleOpenDrawer}
              searchQuery={debouncedSearchQuery}
              zh={zh}
            />
          ) : viewMode === 'editorial' ? (
            <NewsEditorialView
              items={filteredNews}
              selectedNewsIds={selectedNewsIds}
              onCardClick={handleCardClick}
              onCheckboxClick={handleCheckboxClick}
              analyzingNewsId={analyzingNewsId}
              onAnalyze={handleAnalyze}
              onRead={handleRead}
              expandedStocks={expandedStocks}
              onToggleStockExpand={toggleStockExpand}
              searchQuery={debouncedSearchQuery}
              zh={zh}
            />
          ) : (
            <NewsTableView
              items={filteredNews}
              selectedNewsIds={selectedNewsIds}
              onCardClick={handleCardClick}
              onCheckboxClick={handleCheckboxClick}
              analyzingNewsId={analyzingNewsId}
              onAnalyze={handleAnalyze}
              onRead={handleRead}
              expandedStocks={expandedStocks}
              onToggleStockExpand={toggleStockExpand}
              searchQuery={debouncedSearchQuery}
              zh={zh}
            />
          )
        ) : (
          <div className="fh-panel mx-auto flex max-w-[1360px] flex-col items-center justify-center px-6 py-20 text-center">
            <Newspaper className="mb-3 h-10 w-10 text-[var(--fh-text-secondary)]/35" />
            <p className="text-sm font-medium text-[var(--fh-text)]">
              {debouncedSearchQuery || activeTicker || activeFilter !== 'all' || activeSource !== 'all'
                ? zh
                  ? '没有匹配当前筛选条件的情报'
                  : 'No matching briefs'
                : t.news.noNews}
            </p>
            {(debouncedSearchQuery || activeTicker || activeFilter !== 'all' || activeSource !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setActiveTicker(null)
                  setActiveFilter('all')
                  setActiveSource('all')
                  handleSearch('')
                }}
                className="mt-3 text-xs font-medium text-[var(--fh-accent)] hover:underline"
              >
                {zh ? '重置筛选条件' : 'Reset filters'}
              </button>
            )}
          </div>
        )}
      </div>

      <NewsDetailDrawer
        newsId={selectedNewsId}
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
      />
    </div>
  )
}
