/**
 * 股票搜索入口页面 · Equity Intelligence Spotlight
 */
import { useState, useCallback, useRef, useEffect } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useLocation, useNavigate } from 'react-router-dom'
import { useWatchlist } from '@/store/useWatchlist'
import { stockApi } from '@/lib/api-client'
import { cn } from '@/lib/utils'
import {
  Search,
  Loader2,
  Database,
  RefreshCw,
  ArrowRight,
  ArrowUpRight,
  Star,
} from 'lucide-react'
import { toast } from 'sonner'
import { useGlobalI18n, useLanguageStore } from '@/store/useLanguageStore'

const HOT_STOCKS = [
  { code: '600519', name: '贵州茅台', full_code: 'SH600519', sectorZh: '消费 · 白酒', sectorEn: 'Consumer' },
  { code: '300750', name: '宁德时代', full_code: 'SZ300750', sectorZh: '电力设备 · 电池', sectorEn: 'New Energy' },
  { code: '601318', name: '中国平安', full_code: 'SH601318', sectorZh: '非银金融 · 保险', sectorEn: 'Insurance' },
  { code: '000001', name: '平安银行', full_code: 'SZ000001', sectorZh: '银行 · 股份行', sectorEn: 'Banking' },
  { code: '000858', name: '五粮液', full_code: 'SZ000858', sectorZh: '消费 · 白酒', sectorEn: 'Spirits' },
  { code: '600036', name: '招商银行', full_code: 'SH600036', sectorZh: '银行 · 零售龙头', sectorEn: 'Banking' },
]

export default function StockSearchPage() {
  const t = useGlobalI18n()
  const { lang } = useLanguageStore()
  const zh = lang === 'zh'

  const location = useLocation()
  const { stocks, toggle } = useWatchlist()
  const [keyword, setKeyword] = useState(() => new URLSearchParams(location.search).get('q') ?? '')
  const [isOpen, setIsOpen] = useState(false)
  const [selectedIndex, setSelectedIndex] = useState(-1)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  useEffect(() => {
    const term = new URLSearchParams(location.search).get('q') ?? ''
    setKeyword(term)
    setSelectedIndex(-1)
    setIsOpen(Boolean(term))
    if (term) inputRef.current?.focus()
  }, [location.key, location.search])

  const { data: stockCount } = useQuery({
    queryKey: ['stock-count'],
    queryFn: () => stockApi.getStockCount(),
    staleTime: 60 * 1000,
  })

  const initMutation = useMutation({
    mutationFn: () => stockApi.initStockData(),
    onSuccess: (data) => {
      if (data.success) {
        toast.success(`成功导入 ${data.count} 只股票！`)
        queryClient.invalidateQueries({ queryKey: ['stock-count'] })
        queryClient.invalidateQueries({ queryKey: ['stock-search'] })
      } else {
        toast.error(data.message)
      }
    },
    onError: (error: Error) => {
      toast.error(`初始化失败: ${error.message}`)
    },
  })

  const { data: searchResults, isLoading, isError, refetch } = useQuery({
    queryKey: ['stock-search', keyword],
    queryFn: () => stockApi.searchRealtime(keyword, 15),
    enabled: keyword.length >= 1,
    staleTime: 30 * 1000,
  })

  const handleSelect = useCallback(
    (stock: { full_code: string }) => {
      setKeyword('')
      setIsOpen(false)
      setSelectedIndex(-1)
      navigate(`/stock/${stock.full_code}`)
    },
    [navigate]
  )

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (!searchResults || searchResults.length === 0) return

      switch (e.key) {
        case 'ArrowDown':
          e.preventDefault()
          setSelectedIndex((prev) =>
            prev < searchResults.length - 1 ? prev + 1 : 0
          )
          break
        case 'ArrowUp':
          e.preventDefault()
          setSelectedIndex((prev) =>
            prev > 0 ? prev - 1 : searchResults.length - 1
          )
          break
        case 'Enter':
          e.preventDefault()
          if (selectedIndex >= 0 && searchResults[selectedIndex]) {
            handleSelect(searchResults[selectedIndex])
          } else if (searchResults[0]) {
            handleSelect(searchResults[0])
          }
          break
        case 'Escape':
          setIsOpen(false)
          setSelectedIndex(-1)
          break
      }
    },
    [searchResults, selectedIndex, handleSelect]
  )

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        inputRef.current &&
        !inputRef.current.contains(e.target as Node) &&
        listRef.current &&
        !listRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false)
      }
    }

    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  useEffect(() => {
    if (selectedIndex >= 0 && listRef.current) {
      const selectedItem = listRef.current.querySelectorAll<HTMLElement>('[data-result]')[selectedIndex]
      if (selectedItem) {
        selectedItem.scrollIntoView({ block: 'nearest' })
      }
    }
  }, [selectedIndex])

  return (
    <div className="min-h-full bg-[var(--fh-bg)] px-6 py-12 text-[var(--fh-text)] sm:py-16">
      <div className="mx-auto max-w-3xl">
        {/* Clean Page Header */}
        <div className="mb-8 text-center">
          <h1 className="font-editorial text-2xl font-semibold tracking-tight text-[var(--fh-text)] sm:text-3xl">
            {t.stock.title}
          </h1>
          <p className="mx-auto mt-2 max-w-lg text-sm text-[var(--fh-text-secondary)]">
            {t.stock.subtitle}
            {stockCount && stockCount.count > 0 ? ` · ${stockCount.count} A股` : ''}
          </p>
        </div>

        {/* Search Box */}
        <div className="relative">
          <div
            className={cn(
              'fh-panel relative flex items-center overflow-hidden transition-colors focus-within:border-[var(--fh-accent)]',
              isOpen && keyword.length >= 1 && 'rounded-b-none border-b-0'
            )}
          >
            <Search className="pointer-events-none ml-4 h-4.5 w-4.5 shrink-0 text-[var(--fh-text-secondary)]" />
            <input
              ref={inputRef}
              type="text"
              value={keyword}
              onChange={(e) => {
                setKeyword(e.target.value)
                setIsOpen(true)
                setSelectedIndex(-1)
              }}
              onFocus={() => setIsOpen(true)}
              onKeyDown={handleKeyDown}
              placeholder={t.stock.searchPlaceholder}
              className="h-14 w-full bg-transparent px-4 text-[15px] text-[var(--fh-text)] placeholder:text-[var(--fh-text-secondary)]/70 focus:outline-none"
              autoFocus
            />
            <div className="mr-4 flex shrink-0 items-center gap-2">
              {isLoading ? (
                <Loader2 className="h-4 w-4 animate-spin text-[var(--fh-accent)]" />
              ) : keyword.length > 0 && searchResults && searchResults[0] ? (
                <button
                  type="button"
                  onClick={() => handleSelect(searchResults[0])}
                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fh-ink-panel)] px-3 text-xs font-medium text-[var(--fh-ink-panel-text)] transition-opacity hover:opacity-90"
                >
                  <span>{zh ? '进入' : 'Open'}</span>
                  <ArrowRight className="h-3.5 w-3.5 text-[var(--fh-accent)]" />
                </button>
              ) : (
                <kbd className="font-mono-num hidden rounded border border-[var(--fh-border)] bg-[var(--fh-surface-muted)] px-2 py-0.5 text-[11px] text-[var(--fh-text-secondary)] sm:inline-block">
                  600519
                </kbd>
              )}
            </div>
          </div>

          {/* Search Dropdown */}
          {isOpen && keyword.length >= 1 && (
            <div
              ref={listRef}
              className="absolute z-50 max-h-[400px] w-full overflow-y-auto rounded-b-xl border border-t border-[var(--fh-border)] bg-[var(--fh-surface)] shadow-xl"
            >
              {isLoading ? (
                <div className="flex items-center justify-center py-10 text-sm text-[var(--fh-text-secondary)]">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin text-[var(--fh-accent)]" />
                  {t.stock.searching}
                </div>
              ) : isError ? (
                <p role="alert" className="p-6 text-sm">
                  {zh ? '个股搜索暂不可用。' : 'Stock search is unavailable. '}
                  <button className="text-[var(--fh-accent)]" onClick={() => refetch()}>{zh ? '重试' : 'Retry'}</button>
                </p>
              ) : searchResults && searchResults.length > 0 ? (
                <div className="divide-y divide-[var(--fh-border)]">
                  {searchResults.map((stock, index) => (
                    <div
                      key={stock.code}
                      data-result
                      onClick={() => handleSelect(stock)}
                      className={cn(
                        'flex cursor-pointer items-center justify-between px-5 py-3.5 transition-colors',
                        selectedIndex === index
                          ? 'bg-[var(--fh-accent-soft)]'
                          : 'hover:bg-[var(--fh-surface-hover)]'
                      )}
                    >
                      <div className="flex items-center gap-3.5">
                        <span className="font-mono-num flex h-9 w-20 items-center justify-center rounded-md border border-[var(--fh-border)] bg-[var(--fh-surface-muted)] text-xs font-semibold text-[var(--fh-text)]">
                          {stock.full_code}
                        </span>
                        <div>
                          <div className="text-sm font-semibold text-[var(--fh-text)]">
                            {stock.name}
                          </div>
                          {stock.industry && (
                            <div className="text-xs text-[var(--fh-text-secondary)]">
                              {stock.industry}
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {stock.market && (
                          <span className="font-mono-num rounded bg-[var(--fh-surface-muted)] px-2 py-0.5 text-[11px] text-[var(--fh-text-secondary)]">
                            {stock.market}
                          </span>
                        )}
                        <button type="button" className="p-2 text-[var(--fh-accent)]" aria-pressed={stocks.some(s => s.full_code === stock.full_code)}
                          aria-label={`${zh ? '切换自选' : 'Toggle watchlist'} ${stock.name}`}
                          onClick={e => { e.stopPropagation(); toggle(stock) }}>
                          <Star size={17} fill={stocks.some(s => s.full_code === stock.full_code) ? 'currentColor' : 'none'} />
                        </button>
                        <ArrowUpRight className="h-4 w-4 text-[var(--fh-accent)]" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="px-6 py-10 text-center">
                  {stockCount && stockCount.count === 0 ? (
                    <div className="space-y-3">
                      <Database className="mx-auto h-10 w-10 text-[var(--fh-text-secondary)]/40" />
                      <p className="text-sm font-medium text-[var(--fh-text)]">
                        {t.stock.emptyDb}
                      </p>
                      <p className="text-xs text-[var(--fh-text-secondary)]">
                        {t.stock.initTip}
                      </p>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          initMutation.mutate()
                        }}
                        disabled={initMutation.isPending}
                        className="inline-flex h-9 items-center gap-2 rounded-lg bg-[var(--fh-ink-panel)] px-4 text-xs font-medium text-[var(--fh-ink-panel-text)] disabled:opacity-50"
                      >
                        {initMutation.isPending ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--fh-accent)]" />
                            {t.stock.importing}
                          </>
                        ) : (
                          <>
                            <RefreshCw className="h-3.5 w-3.5 text-[var(--fh-accent)]" />
                            {t.stock.initBtn}
                          </>
                        )}
                      </button>
                    </div>
                  ) : (
                    <div>
                      <p className="text-sm font-medium text-[var(--fh-text)]">
                        {t.stock.notFound}
                      </p>
                      <p className="mt-1 text-xs text-[var(--fh-text-secondary)]">
                        {t.stock.tryInput}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Keyboard Hints */}
              <div className="flex items-center gap-5 border-t border-[var(--fh-border)] bg-[var(--fh-surface-muted)] px-5 py-2.5 text-[11px] text-[var(--fh-text-secondary)]">
                <span className="flex items-center gap-1.5">
                  <kbd className="font-mono-num rounded border border-[var(--fh-border)] bg-[var(--fh-surface)] px-1.5 py-0.5 text-[10px]">
                    ↑↓
                  </kbd>
                  <span>{t.stock.nav}</span>
                </span>
                <span className="flex items-center gap-1.5">
                  <kbd className="font-mono-num rounded border border-[var(--fh-border)] bg-[var(--fh-surface)] px-1.5 py-0.5 text-[10px]">
                    Enter
                  </kbd>
                  <span>{t.stock.select}</span>
                </span>
                <span className="flex items-center gap-1.5">
                  <kbd className="font-mono-num rounded border border-[var(--fh-border)] bg-[var(--fh-surface)] px-1.5 py-0.5 text-[10px]">
                    Esc
                  </kbd>
                  <span>{t.stock.close}</span>
                </span>
              </div>
            </div>
          )}
        </div>

        {stocks.length > 0 && !keyword && (
          <section className="mt-8">
            <h2 className="mb-2 font-semibold">{zh ? '我的自选' : 'My watchlist'}</h2>
            {stocks.map(stock => (
              <div key={stock.full_code} className="flex items-center border-b border-[var(--fh-border)] text-sm">
                <button className="flex-1 py-3 text-left" onClick={() => handleSelect(stock)}>{stock.name}　{stock.full_code}</button>
                <button className="p-3 text-[var(--fh-accent)]" aria-label={`${zh ? '移出自选' : 'Unpin'} ${stock.name}`} onClick={() => toggle(stock)}>
                  <Star size={17} fill="currentColor" />
                </button>
              </div>
            ))}
          </section>
        )}
        {/* Benchmark Watchlist Grid */}
        {!(isOpen && keyword.length >= 1) && (
          <section className="mt-10">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-xs font-semibold text-[var(--fh-text-secondary)]">
                {zh ? '常用标的' : 'Benchmarks'}
              </h2>
              <span className="text-xs text-[var(--fh-text-secondary)]">
                {zh ? '点击查看 K 线与舆情' : 'Click to view K-Line & Sentiment'}
              </span>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {HOT_STOCKS.map((stock) => (
                <button
                  key={stock.code}
                  type="button"
                  onClick={() => navigate(`/stock/${stock.full_code}`)}
                  className="fh-panel group flex items-center justify-between p-4 text-left transition-colors hover:border-[var(--fh-accent)]"
                >
                  <div>
                    <div className="text-sm font-semibold text-[var(--fh-text)] transition-colors group-hover:text-[var(--fh-accent)]">
                      {stock.name}
                    </div>
                    <div className="mt-1 flex items-center gap-2">
                      <span className="font-mono-num text-xs text-[var(--fh-text-secondary)]">
                        {stock.full_code}
                      </span>
                      <span className="text-[11px] text-[var(--fh-text-secondary)]/75">
                        {zh ? stock.sectorZh : stock.sectorEn}
                      </span>
                    </div>
                  </div>
                  <ArrowUpRight className="h-4 w-4 shrink-0 text-[var(--fh-text-secondary)] transition-colors group-hover:text-[var(--fh-accent)]" />
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  )
}
