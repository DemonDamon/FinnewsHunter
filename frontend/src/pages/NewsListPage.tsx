import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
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
  VIEW_MODE_STORAGE_KEY,
  getSourceDisplayName,
  type NewsViewMode,
} from '@/components/news/news-utils'
import NewsSplitReader from '@/components/news/NewsSplitReader'
import {
  NewsWireView,
  NewsEditorialView,
  NewsTableView,
} from '@/components/news/NewsViewRenderers'

type FilterType = 'all' | 'pending' | 'positive' | 'negative' | 'neutral'

function SearchBox({ onSearch }: { onSearch: (query: string) => void }) {
  const t = useGlobalI18n()
  const [localQuery, setLocalQuery] = useState('')
  const isComposingRef = useRef(false)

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
          aria-label="清除搜索"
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
  const t = useGlobalI18n()
  const { lang } = useLanguageStore()
  const zh = lang === 'zh'
  const queryClient = useQueryClient()

  const [viewMode, setViewMode] = useState<NewsViewMode>(readStoredViewMode)
  const [activeFilter, setActiveFilter] = useState<FilterType>('all')
  const [activeSource, setActiveSource] = useState<string>('all')
  const [activeTicker, setActiveTicker] = useState<string | null>(null)
  const [analyzingNewsId, setAnalyzingNewsId] = useState<number | null>(null)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [selectedNewsId, setSelectedNewsId] = useState<number | null>(null)
  const [splitActiveId, setSplitActiveId] = useState<number | null>(null)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const debouncedSearchQuery = useDebounce(searchQuery, 250)
  const [selectedNewsIds, setSelectedNewsIds] = useState<Set<number>>(new Set())
  const [lastSelectedNewsId, setLastSelectedNewsId] = useState<number | null>(null)
  const [expandedStocks, setExpandedStocks] = useState<Set<number>>(new Set())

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
    setSearchQuery(query)
  }, [])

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
  }, [activeSource])

  const {
    data: newsList,
    isLoading,
    isError,
    error,
  } = useQuery<News[], Error>({
    queryKey: ['news', 'latest', activeSource],
    queryFn: () =>
      newsApi.getLatestNews({
        source: activeSource === 'all' ? undefined : activeSource,
        limit: 200,
      }),
    staleTime: 1 * 60 * 1000,
    refetchInterval: 1 * 60 * 1000,
    refetchIntervalInBackground: true,
    retry: 3,
    retryDelay: (attemptIndex) => Math.min(1000 * 2 ** attemptIndex, 30000),
  })

  useEffect(() => {
    if (isError && error) {
      toast.error(`加载新闻失败: ${error.message}`)
    }
  }, [isError, error])

  const refreshMutation = useMutation({
    mutationFn: newsApi.forceRefresh,
    onSuccess: () => {
      toast.success('爬取任务已触发，正在获取最新新闻...')
      const checkInterval = setInterval(() => {
        queryClient.invalidateQueries({ queryKey: ['news', 'latest'] })
      }, 5000)

      setTimeout(() => {
        clearInterval(checkInterval)
        queryClient.invalidateQueries({ queryKey: ['news', 'latest'] })
        setIsRefreshing(false)
        toast.success('刷新完成！')
      }, 120000)
    },
    onError: (err: Error) => {
      setIsRefreshing(false)
      toast.error(`刷新失败: ${err.message}`)
    },
  })

  const analyzeMutation = useMutation({
    mutationFn: (newsId: number) => analysisApi.analyzeNews(newsId, modelConfig),
    onSuccess: (data) => {
      setAnalyzingNewsId(null)
      if (data.success) {
        toast.success(t.news.analysisComplete)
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
        toast.error(data.message || '批量分析失败')
      }
    },
    onError: (err: Error) => {
      toast.error(`批量分析失败: ${err.message}`)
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
        setSelectedNewsIds(new Set())
        setLastSelectedNewsId(null)
        queryClient.invalidateQueries({ queryKey: ['news'] })
      } else {
        toast.error(data.message || '删除失败')
      }
    },
    onError: (err: Error) => {
      toast.error(`删除失败: ${err.message}`)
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

  const handleBatchDelete = useCallback(() => {
    if (selectedNewsIds.size === 0) return
    const count = selectedNewsIds.size
    const confirmMessage = t.news.confirmDelete.replace('{count}', count.toString())
    if (window.confirm(confirmMessage)) {
      batchDeleteMutation.mutate(Array.from(selectedNewsIds))
    }
  }, [selectedNewsIds, batchDeleteMutation, t])

  const handleForceRefresh = useCallback(() => {
    if (isRefreshing) {
      toast.warning(t.news.crawling)
      return
    }
    setIsRefreshing(true)
    refreshMutation.mutate({ source: 'sina' })
  }, [isRefreshing, refreshMutation, t.news.crawling])

  useEffect(() => {
    const searchBox = <SearchBox onSearch={handleSearch} />
    const refreshButton = (
      <button
        type="button"
        onClick={handleForceRefresh}
        disabled={isRefreshing}
        className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--fh-border)] bg-[var(--fh-surface)] px-3 text-xs font-medium text-[var(--fh-text)] transition-colors hover:border-[var(--fh-border-strong)] hover:bg-[var(--fh-surface-hover)] disabled:opacity-50"
      >
        <RefreshCw
          className={cn('h-3.5 w-3.5 text-[var(--fh-text-secondary)]', isRefreshing && 'animate-spin')}
        />
        <span>{isRefreshing ? t.news.crawlingProgress : t.news.refreshNow}</span>
      </button>
    )

    setContent({ left: searchBox, right: refreshButton })
    return () => {
      setContent({ left: null, right: null })
    }
  }, [
    isRefreshing,
    setContent,
    handleSearch,
    handleForceRefresh,
    t.news.crawlingProgress,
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

  const filteredNews = useMemo(() => {
    if (!newsList) return []
    const query = debouncedSearchQuery.toLowerCase().trim()

    return newsList.filter((news) => {
      let sentimentMatch = true
      switch (activeFilter) {
        case 'pending':
          sentimentMatch = news.sentiment_score === null
          break
        case 'positive':
          sentimentMatch = news.sentiment_score !== null && news.sentiment_score > 0.1
          break
        case 'negative':
          sentimentMatch = news.sentiment_score !== null && news.sentiment_score < -0.1
          break
        case 'neutral':
          sentimentMatch =
            news.sentiment_score !== null &&
            news.sentiment_score >= -0.1 &&
            news.sentiment_score <= 0.1
          break
        default:
          sentimentMatch = true
      }

      if (!sentimentMatch) return false

      if (activeTicker) {
        const hasTicker = news.stock_codes?.includes(activeTicker) ?? false
        if (!hasTicker) return false
      }

      if (!query) return true

      const titleMatch = news.title.toLowerCase().includes(query)
      const contentMatch = news.content.toLowerCase().includes(query)
      const codeMatch =
        news.stock_codes?.some((code) => code.toLowerCase().includes(query)) || false
      const sourceMatch = getSourceName(news.source).toLowerCase().includes(query)

      return titleMatch || contentMatch || codeMatch || sourceMatch
    })
  }, [newsList, activeFilter, activeTicker, debouncedSearchQuery, getSourceName])

  // Keyboard shortcuts: 1-4 switch view modes, j/k navigate in split view
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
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
  }, [updateViewMode, viewMode, filteredNews, splitActiveId])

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
      if (
        (e.target as HTMLElement).closest('button') ||
        (e.target as HTMLElement).closest('.selection-checkbox')
      ) {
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
    <div className="flex h-full flex-col overflow-hidden bg-[var(--fh-bg)]">
      {/* Unified Sticky Filter & View-Mode Bar */}
      <div className="z-10 shrink-0 border-b border-[var(--fh-border)] bg-[var(--fh-surface)] px-6 py-3">
        <div className="mx-auto max-w-[1440px] space-y-2.5">
          {/* Row 1: Sources */}
          <div className="flex flex-wrap items-center gap-1.5">
            {NEWS_SOURCES.map((source) => {
              const active = activeSource === source.key
              return (
                <button
                  key={source.key}
                  type="button"
                  onClick={() => setActiveSource(source.key)}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                    active
                      ? 'bg-[var(--fh-ink-panel)] text-[var(--fh-ink-panel-text)]'
                      : 'bg-[var(--fh-surface-muted)] text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)]'
                  )}
                >
                  {getSourceName(source.key)}
                </button>
              )
            })}
          </div>

          {/* Row 2: Select All + Sentiment Filter + Active Ticker + 4-Mode View Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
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
                <button
                  type="button"
                  onClick={() => setActiveTicker(null)}
                  className="font-mono-num inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--fh-accent-border)] bg-[var(--fh-accent-soft)] px-2.5 text-xs font-semibold text-[var(--fh-accent)] transition-opacity hover:opacity-80"
                >
                  <span>
                    {zh ? '标的' : 'Ticker'}: {activeTicker}
                  </span>
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            {/* Right: Count + 4-Mode View Switcher */}
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-mono-num text-xs text-[var(--fh-text-secondary)]">
                {zh ? `共 ${filteredNews.length} 条情报` : `${filteredNews.length} briefs`}
              </span>

              <div
                className="inline-flex items-center gap-0.5 rounded-lg border border-[var(--fh-border)] bg-[var(--fh-surface-muted)] p-0.5"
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
        className={cn(
          'min-h-0 flex-1 px-6 py-4',
          viewMode === 'split' ? 'overflow-hidden' : 'overflow-y-auto'
        )}
      >
        {isLoading ? (
          <div className="fh-panel mx-auto flex h-64 max-w-[1360px] flex-col items-center justify-center gap-3">
            <RefreshCw className="h-5 w-5 animate-spin text-[var(--fh-accent)]" />
            <p className="text-sm text-[var(--fh-text-secondary)]">{t.common.loading}</p>
          </div>
        ) : isError ? (
          <div className="fh-panel mx-auto flex max-w-[1360px] flex-col items-center justify-center px-6 py-16 text-center">
            <XCircle className="mb-3 h-8 w-8 text-[var(--fh-danger)]" />
            <p className="text-base font-semibold text-[var(--fh-text)]">
              {zh ? '情报流加载失败' : 'Failed to load feed'}
            </p>
            <p className="mt-1 text-xs text-[var(--fh-text-secondary)]">
              {error?.message || '未知错误'}
            </p>
            <Button
              onClick={() => queryClient.invalidateQueries({ queryKey: ['news', 'latest'] })}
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
              onOpenDrawer={handleOpenDrawer}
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
              onOpenDrawer={handleOpenDrawer}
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
              onOpenDrawer={handleOpenDrawer}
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
              {debouncedSearchQuery || activeTicker
                ? zh
                  ? '没有匹配当前筛选条件的情报'
                  : 'No matching briefs'
                : t.news.noNews}
            </p>
            {(debouncedSearchQuery || activeTicker || activeFilter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setActiveTicker(null)
                  setActiveFilter('all')
                  setSearchQuery('')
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
