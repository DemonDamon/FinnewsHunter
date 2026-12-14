import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { newsApi, stockApi } from '@/lib/api-client'
import { useState, useMemo, useEffect } from 'react'
import { formatRelativeTime, cn } from '@/lib/utils'
import NewsDetailDrawer from '@/components/NewsDetailDrawer'
import { useGlobalI18n, useLanguageStore } from '@/store/useLanguageStore'
import { useWatchlist } from '@/store/useWatchlist'
import type { News } from '@/types/api'
import {
  ArrowUpRight,
  ArrowRight,
  Search,
  RefreshCw,
  FileText,
  TrendingUp,
  TrendingDown,
  Minus,
} from 'lucide-react'
import {
  NEWS_SOURCES,
  cleanNewsSnippet,
  formatClockTime,
  getSourceDisplayName,
} from '@/components/news/news-utils'

type Direction = 'up' | 'down' | 'flat'

function SessionClock({ zh }: { zh: boolean }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(interval)
  }, [])
  const exchange = new Date(now + 8 * 3600_000)
  const day = exchange.getUTCDay()
  const minute = exchange.getUTCHours() * 60 + exchange.getUTCMinutes()
  const regularHours = day >= 1 && day <= 5 &&
    ((minute >= 570 && minute < 690) || (minute >= 780 && minute < 900))
  const date = new Intl.DateTimeFormat(zh ? 'zh-CN' : 'en-US', {
    timeZone: 'Asia/Shanghai', month: 'short', day: 'numeric',
  }).format(now)
  return (
    <span title={zh ? '按北京时间计算，不含节假日及临时休市调整' : 'Shanghai time, not adjusted for holidays or unscheduled closures'}>
      {date}　{regularHours
        ? (zh ? '常规交易时段内' : 'Within regular hours')
        : (zh ? '常规交易时段外' : 'Outside regular hours')}
    </span>
  )
}

function QuoteSparkline({
  points,
  direction,
}: {
  points: number[]
  direction: Direction
}) {
  if (points.length < 2) return null
  const min = Math.min(...points)
  const max = Math.max(...points)
  const span = max - min || 1
  const width = 340
  const height = 76
  const padY = 6

  const coords = points.map((point, index) => {
    const x = (index / (points.length - 1)) * width
    const y = height - padY - ((point - min) / span) * (height - padY * 2)
    return { x, y }
  })

  const linePath = coords
    .map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
    .join(' ')
  const areaPath = `${linePath} L${width},${height} L0,${height} Z`
  const last = coords[coords.length - 1]
  const stroke =
    direction === 'up'
      ? 'var(--fh-up)'
      : direction === 'down'
        ? 'var(--fh-down)'
        : 'var(--fh-accent)'
  const gradId = `fh-spark-${direction}`

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="h-[76px] w-full overflow-visible"
      role="img"
      aria-label="Recent close sparkline"
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity="0.16" />
          <stop offset="100%" stopColor={stroke} stopOpacity="0.0" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#${gradId})`} />
      <path
        d={linePath}
        fill="none"
        stroke={stroke}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx={last.x} cy={last.y} r="3" fill={stroke} />
    </svg>
  )
}

const BENCHMARK_WATCHLIST = [
  { code: 'SH600519', nameZh: '贵州茅台', nameEn: 'Kweichow Moutai', sectorZh: '白酒', sectorEn: 'Consumer' },
  { code: 'SZ300750', nameZh: '宁德时代', nameEn: 'CATL', sectorZh: '电池', sectorEn: 'Battery' },
  { code: 'SH601318', nameZh: '中国平安', nameEn: 'Ping An', sectorZh: '保险', sectorEn: 'Insurance' },
  { code: 'SZ000001', nameZh: '平安银行', nameEn: 'Ping An Bank', sectorZh: '银行', sectorEn: 'Banking' },
  { code: 'SZ000858', nameZh: '五粮液', nameEn: 'Wuliangye', sectorZh: '白酒', sectorEn: 'Spirits' },
]

export default function Dashboard() {
  const t = useGlobalI18n()
  const { lang } = useLanguageStore()
  const navigate = useNavigate()
  const zh = lang === 'zh'
  const watched = useWatchlist(s => s.stocks)

  const [selectedSource, setSelectedSource] = useState<string>('all')
  const [selectedNewsId, setSelectedNewsId] = useState<number | null>(null)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [quickCode, setQuickCode] = useState('')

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

  const {
    data: newsList,
    isLoading,
    isError,
    error,
    refetch,
    isFetching,
    dataUpdatedAt,
  } = useQuery<News[]>({
    queryKey: ['news', 'dashboard', selectedSource],
    queryFn: () =>
      newsApi.getLatestNews({
        source: selectedSource === 'all' ? undefined : selectedSource,
        limit: 30,
      }),
    staleTime: 60 * 1000,
    refetchInterval: 60 * 1000,
    refetchIntervalInBackground: true,
    retry: 2,
  })

  // Surface the real failure reason instead of a blanket "cannot connect" label:
  // a 500 from the API (e.g. database refused) is not a network problem.
  const apiErrorDetail = (() => {
    const e = error as unknown as {
      response?: { status?: number; data?: { detail?: unknown } }
      code?: string
    } | null
    if (!e) return null
    if (e.response) {
      const d = e.response.data?.detail
      const detailText = typeof d === 'string' ? d : d ? JSON.stringify(d) : ''
      return `HTTP ${e.response.status ?? '?'}${detailText ? ` · ${detailText}` : ''}`
    }
    return e.code === 'ECONNABORTED'
      ? zh
        ? '请求超时'
        : 'Request timed out'
      : zh
        ? '无法连接后端（网络不可达）'
        : 'Cannot reach backend (network error)'
  })()

  const leadItem: News | null = useMemo(() => {
    if (!newsList || newsList.length === 0) return null
    const withTicker = newsList.find((n) => n.stock_codes && n.stock_codes.length > 0)
    return withTicker ?? newsList[0]
  }, [newsList])

  const leadCode = leadItem?.stock_codes?.[0] ?? null

  const { data: leadKline } = useQuery({
    queryKey: ['kline', 'dashboard-lead', leadCode],
    queryFn: () => stockApi.getKLineData(leadCode!, 'daily', 30, 'qfq'),
    enabled: Boolean(leadCode),
    staleTime: 5 * 60 * 1000,
    retry: 1,
  })

  const leadQuote = useMemo(() => {
    if (!leadKline || leadKline.length === 0) return null
    const closes = leadKline
      .map((bar) => Number(bar.close))
      .filter((v) => Number.isFinite(v))
    if (closes.length === 0) return null
    const latest = leadKline[leadKline.length - 1]
    const prev = leadKline.length > 1 ? leadKline[leadKline.length - 2] : null
    const pct =
      latest.change_percent != null
        ? Number(latest.change_percent)
        : prev && prev.close
          ? ((latest.close - prev.close) / prev.close) * 100
          : null
    if (pct == null || !Number.isFinite(pct)) return null
    const dir: Direction = pct > 0.01 ? 'up' : pct < -0.01 ? 'down' : 'flat'
    return {
      close: latest.close,
      date: latest.date,
      pct,
      direction: dir,
      points: closes,
      high: Math.max(...closes),
      low: Math.min(...closes),
    }
  }, [leadKline])

  const feedStats = useMemo(() => {
    const items = newsList ?? []
    let positive = 0
    let negative = 0
    let neutral = 0
    let pending = 0
    const tickerCount = new Map<string, number>()

    for (const item of items) {
      if (item.sentiment_score == null) pending += 1
      else if (item.sentiment_score > 0.1) positive += 1
      else if (item.sentiment_score < -0.1) negative += 1
      else neutral += 1

      if (item.stock_codes) {
        for (const code of item.stock_codes) {
          tickerCount.set(code, (tickerCount.get(code) ?? 0) + 1)
        }
      }
    }

    const hotTickers = Array.from(tickerCount.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([code, mentions]) => ({ code, mentions }))

    return {
      total: items.length,
      analyzed: positive + negative + neutral,
      positive,
      negative,
      neutral,
      pending,
      uniqueTickers: tickerCount.size,
      hotTickers,
    }
  }, [newsList])

  const wireItems = useMemo(() => {
    if (!newsList) return []
    return newsList.filter((item) => item.id !== leadItem?.id).slice(0, 14)
  }, [newsList, leadItem])

  const handleQuickJump = (e: React.FormEvent) => {
    e.preventDefault()
    const raw = quickCode.trim().toUpperCase()
    if (!raw) {
      navigate('/stock')
      return
    }
    if (/^(SH|SZ|BJ)\d{6}$/.test(raw)) {
      navigate(`/stock/${raw}`)
      return
    }
    if (/^\d{6}$/.test(raw)) {
      const prefix = raw.startsWith('6') ? 'SH' : raw.startsWith('8') || raw.startsWith('4') ? 'BJ' : 'SZ'
      navigate(`/stock/${prefix}${raw}`)
      return
    }
    navigate('/stock')
  }

  const renderSentimentPill = (score: number | null) => {
    if (score == null) return null
    if (score > 0.1) {
      return (
        <span
          className="font-mono-num inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium"
          style={{ backgroundColor: 'var(--fh-up-soft)', color: 'var(--fh-up)' }}
        >
          <TrendingUp className="h-3 w-3" />+{score.toFixed(2)}
        </span>
      )
    }
    if (score < -0.1) {
      return (
        <span
          className="font-mono-num inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium"
          style={{ backgroundColor: 'var(--fh-down-soft)', color: 'var(--fh-down)' }}
        >
          <TrendingDown className="h-3 w-3" />
          {score.toFixed(2)}
        </span>
      )
    }
    return (
      <span className="font-mono-num inline-flex items-center gap-1 rounded bg-[var(--fh-surface-muted)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--fh-text-secondary)]">
        <Minus className="h-3 w-3" />
        {score.toFixed(2)}
      </span>
    )
  }

  return (
    <div className="fh-brief mx-auto max-w-[1360px] px-5 py-7 sm:px-10">
      {/* Compact Header & Real Status Summary */}
      <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-baseline gap-3">
            <h1 className="font-editorial text-2xl font-semibold text-[var(--fh-text)]">
              {zh ? '市场概览' : 'Market briefing'}
            </h1>
            <span className="font-mono-num text-xs text-[var(--fh-text-secondary)]">
              <SessionClock zh={zh} />
              {dataUpdatedAt > 0 && `　${zh ? '同步于' : 'Synced'} ${new Date(dataUpdatedAt).toLocaleTimeString()}`}
            </span>
          </div>
          {!isLoading && feedStats.total > 0 && (
            <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-[var(--fh-text-secondary)]">
              <span>
                {zh ? '当前来源最近' : 'Latest'}{' '}
                <strong className="font-mono-num font-semibold text-[var(--fh-text)]">
                  {feedStats.total}
                </strong>{' '}
                {zh ? '条快讯' : 'briefs'}
              </span>
              {feedStats.uniqueTickers > 0 && (
                <>
                  <span className="text-[var(--fh-border-strong)]">·</span>
                  <span>
                    {zh ? '涉及' : 'Covering'}{' '}
                    <strong className="font-mono-num font-semibold text-[var(--fh-text)]">
                      {feedStats.uniqueTickers}
                    </strong>{' '}
                    {zh ? '只 A 股标的' : 'A-share tickers'}
                  </span>
                </>
              )}
              {feedStats.positive > 0 && (
                <>
                  <span className="text-[var(--fh-border-strong)]">·</span>
                  <span className="font-mono-num font-medium" style={{ color: 'var(--fh-up)' }}>
                    {zh ? '利好' : 'Bull'} {feedStats.positive}
                  </span>
                </>
              )}
              {feedStats.negative > 0 && (
                <>
                  <span className="text-[var(--fh-border-strong)]">·</span>
                  <span className="font-mono-num font-medium" style={{ color: 'var(--fh-down)' }}>
                    {zh ? '利空' : 'Bear'} {feedStats.negative}
                  </span>
                </>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => refetch()}
            disabled={isFetching}
            className="h-8 shrink-0 whitespace-nowrap rounded-md border-[var(--fh-border)] bg-[var(--fh-surface)] px-3 text-xs font-medium text-[var(--fh-text)] hover:bg-[var(--fh-surface-hover)]"
          >
            <RefreshCw className={cn('mr-1.5 h-3.5 w-3.5', isFetching && 'animate-spin')} />
            {zh ? '刷新' : 'Refresh'}
          </Button>
          <Link
            to="/news"
            className="inline-flex h-8 shrink-0 whitespace-nowrap items-center gap-1.5 rounded-md bg-[var(--fh-ink-panel)] px-3.5 text-xs font-medium text-[var(--fh-ink-panel-text)] transition-opacity hover:opacity-90"
          >
            <span>{zh ? '进入新闻流' : 'Open Wire'}</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>

      {isError && newsList && (
        <p className="mb-4 text-sm text-[var(--fh-danger)]" role="status">{zh ? '刷新失败，正在显示上次同步的快讯。' : 'Refresh failed. Showing the last synced news.'}</p>
      )}
      {watched.length > 0 && (
        <div className="mb-6 flex flex-wrap items-center gap-3 border-b border-[var(--fh-border)] pb-4 text-sm">
          <Link to="/stock" className="text-[var(--fh-text-secondary)]">{zh ? '我的自选' : 'My watchlist'}</Link>
          {watched.map(s => <Link key={s.full_code} to={`/stock/${s.full_code}`} className="font-medium text-[var(--fh-accent)]">{s.name}</Link>)}
        </div>
      )}
      {isLoading ? (
        <div className="space-y-6" role="status">
          <p className="text-xs text-[var(--fh-text-secondary)]">
            {zh ? '正在同步最新报道…' : 'Syncing the latest articles…'}
          </p>
          <div className="h-10 w-3/4 animate-pulse rounded bg-[var(--fh-surface-muted)]" />
          {[90, 80, 60, 75, 55].map(w => <div key={w} style={{ width: `${w}%` }} className="h-4 animate-pulse rounded bg-[var(--fh-surface-muted)]" />)}
        </div>
      ) : isError && !newsList ? (
        <div className="fh-panel flex flex-col items-center justify-center px-6 py-16 text-center">
          <FileText className="mb-3 h-7 w-7 text-[var(--fh-text-secondary)]/50" />
          <p className="text-sm font-medium text-[var(--fh-text)]">
            {zh ? '暂时无法加载市场快讯' : 'Unable to load market wire right now'}
          </p>
          {apiErrorDetail && (
            <p className="font-mono-num mt-1.5 max-w-md break-all text-[11px] text-[var(--fh-text-secondary)]">
              {apiErrorDetail}
            </p>
          )}
          <Button onClick={() => refetch()} variant="outline" size="sm" className="mt-4">
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            {zh ? '重试' : 'Retry'}
          </Button>
        </div>
      ) : (
        <div className="fh-brief-grid">
          {/* Left 8 Columns: Lead Story + Wire */}
          <div className="min-w-0 space-y-6">
            {/* Lead Story */}
            {leadItem && (
              <article
                onClick={() => {
                  setSelectedNewsId(leadItem.id)
                  setDrawerOpen(true)
                }}
                className="fh-lead group cursor-pointer border-b-2 border-[var(--fh-text)] pb-6"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--fh-text-secondary)]">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-[var(--fh-text)]">
                      {getSourceDisplayName(leadItem.source, zh)}
                    </span>
                    <span>·</span>
                    <span className="font-mono-num">
                      {formatRelativeTime(leadItem.publish_time || leadItem.created_at, t.time)}
                    </span>
                  </div>
                  {renderSentimentPill(leadItem.sentiment_score)}
                </div>

                <h2 className="mt-4 transition-colors group-hover:text-[var(--fh-accent)]">
                  <button className="text-left" type="button">{leadItem.title}</button>
                </h2>

                <p className="mt-3 line-clamp-3 text-[15px] leading-7 text-[var(--fh-text-secondary)]">
                  {cleanNewsSnippet(leadItem.content)}
                </p>
                <span className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-[var(--fh-accent)]">
                  {zh ? '研读原文与分析' : 'Read story and analysis'} <ArrowUpRight size={16} />
                </span>

                {/* Live 30D Quote Strip (when real quote exists) */}
                {leadCode && leadQuote ? (
                  <div className="mt-4 grid grid-cols-1 items-end gap-4 border-t border-[var(--fh-border)] pt-4 sm:grid-cols-12">
                    <div className="sm:col-span-5">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            navigate(`/stock/${leadCode}`)
                          }}
                          className="font-mono-num inline-flex items-center gap-1 rounded border border-[var(--fh-border)] bg-[var(--fh-surface-muted)] px-2 py-0.5 text-xs font-semibold text-[var(--fh-text)] transition-colors hover:border-[var(--fh-accent)] hover:text-[var(--fh-accent)]"
                        >
                          <span>{leadCode}</span>
                          <ArrowUpRight className="h-3 w-3" />
                        </button>
                        <span className="text-[11px] text-[var(--fh-text-secondary)]">
                          {leadQuote.date} · {zh ? '前复权' : 'Adjusted'}
                        </span>
                      </div>

                      <div className="mt-2 flex items-baseline gap-2.5">
                        <span className="font-mono-num text-2xl font-semibold text-[var(--fh-text)]">
                          ¥{leadQuote.close.toFixed(2)}
                        </span>
                        <span
                          className="font-mono-num rounded px-1.5 py-0.5 text-xs font-semibold"
                          style={{
                            color:
                              leadQuote.direction === 'up'
                                ? 'var(--fh-up)'
                                : leadQuote.direction === 'down'
                                  ? 'var(--fh-down)'
                                  : 'var(--fh-text-secondary)',
                            backgroundColor:
                              leadQuote.direction === 'up'
                                ? 'var(--fh-up-soft)'
                                : leadQuote.direction === 'down'
                                  ? 'var(--fh-down-soft)'
                                  : 'var(--fh-surface-muted)',
                          }}
                        >
                          {leadQuote.pct >= 0 ? '+' : ''}
                          {leadQuote.pct.toFixed(2)}%
                        </span>
                      </div>

                      <div className="font-mono-num mt-1.5 flex items-center gap-3 text-[11px] text-[var(--fh-text-secondary)]">
                        <span>H {leadQuote.high.toFixed(2)}</span>
                        <span>L {leadQuote.low.toFixed(2)}</span>
                      </div>
                    </div>

                    <div className="sm:col-span-7">
                      <QuoteSparkline
                        points={leadQuote.points}
                        direction={leadQuote.direction}
                      />
                    </div>
                  </div>
                ) : leadItem.stock_codes && leadItem.stock_codes.length > 0 ? (
                  <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-[var(--fh-border)] pt-3">
                    {leadItem.stock_codes.slice(0, 6).map((code) => (
                      <button
                        key={code}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          navigate(`/stock/${code}`)
                        }}
                        className="font-mono-num inline-flex items-center gap-0.5 rounded border border-[var(--fh-border)] bg-[var(--fh-surface-muted)] px-2 py-0.5 text-[11px] font-medium text-[var(--fh-text)] hover:border-[var(--fh-accent)] hover:text-[var(--fh-accent)]"
                      >
                        {code}
                        <ArrowUpRight className="h-3 w-3 opacity-60" />
                      </button>
                    ))}
                  </div>
                ) : null}
              </article>
            )}

            {/* Live Financial Wire */}
            <section className="overflow-hidden">
              <div className="border-b border-[var(--fh-border)] pb-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <h2 className="text-lg font-semibold text-[var(--fh-text)]">
                      {zh ? '最新快讯' : 'Latest news'}
                    </h2>
                    <span className="font-mono-num text-xs text-[var(--fh-text-secondary)]">
                      ({wireItems.length})
                    </span>
                  </div>
                  <Link
                    to="/news"
                    className="text-xs font-medium text-[var(--fh-accent)] hover:underline"
                  >
                    {zh ? '全部电报 →' : 'View all →'}
                  </Link>
                </div>

                {/* Source Pills */}
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {NEWS_SOURCES.map((source) => {
                    const active = selectedSource === source.key
                    return (
                      <button
                        key={source.key}
                        type="button"
                        onClick={() => setSelectedSource(source.key)}
                        className={cn(
                          'rounded px-2 py-0.5 text-xs font-medium transition-colors',
                          active
                            ? 'bg-[var(--fh-ink-panel)] text-[var(--fh-ink-panel-text)]'
                            : 'bg-[var(--fh-surface-muted)] text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)]'
                        )}
                      >
                        {zh ? source.nameZh : source.nameEn}
                      </button>
                    )
                  })}
                </div>
              </div>

              {wireItems.length > 0 ? (
                <div className="divide-y divide-[var(--fh-border)]">
                  {wireItems.map((news) => {
                    const dotColor =
                      news.sentiment_score != null && news.sentiment_score > 0.1
                        ? 'var(--fh-up)'
                        : news.sentiment_score != null && news.sentiment_score < -0.1
                          ? 'var(--fh-down)'
                          : 'var(--fh-border-strong)'

                    return (
                      <div
                        key={news.id}
                        onClick={() => {
                          setSelectedNewsId(news.id)
                          setDrawerOpen(true)
                        }}
                        className="group flex cursor-pointer items-start gap-3 py-4 transition-colors hover:bg-[var(--fh-surface-hover)]"
                      >
                        <span className="font-mono-num w-11 shrink-0 pt-0.5 text-xs text-[var(--fh-text-secondary)]">
                          {formatClockTime(news.publish_time || news.created_at)}
                        </span>

                        <span
                          className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full"
                          style={{ backgroundColor: dotColor }}
                        />

                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="line-clamp-2 text-[15px] font-medium text-[var(--fh-text)] transition-colors group-hover:text-[var(--fh-accent)]">
                              <button className="text-left">{news.title}</button>
                            </h3>
                            {renderSentimentPill(news.sentiment_score)}
                          </div>

                          <div className="mt-1 flex flex-wrap items-center gap-2 text-[11.5px] text-[var(--fh-text-secondary)]">
                            <span>{getSourceDisplayName(news.source, zh)}</span>
                            {news.stock_codes &&
                              news.stock_codes.slice(0, 3).map((code) => (
                                <button
                                  key={code}
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    navigate(`/stock/${code}`)
                                  }}
                                  className="font-mono-num rounded bg-[var(--fh-surface-muted)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--fh-text)] hover:text-[var(--fh-accent)]"
                                >
                                  {code}
                                </button>
                              ))}
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              ) : (
                <div className="px-5 py-12 text-center text-xs text-[var(--fh-text-secondary)]">
                  {zh ? '该数据源暂无更多快讯' : 'No more items from this source'}
                </div>
              )}
            </section>
          </div>

          {/* Right 4 Columns: Utility Search + Mentions + Core Benchmarks */}
          <div className="fh-market-notes min-w-0 space-y-5">
            {/* Quick Equity Lookup */}
            <section className="fh-panel p-4">
              <h3 className="text-xs font-semibold text-[var(--fh-text)]">
                {zh ? '个股快速跳转' : 'Quick Equity Lookup'}
              </h3>
              <form onSubmit={handleQuickJump} className="mt-2.5 flex gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--fh-text-secondary)]" />
                  <input
                    type="text"
                    value={quickCode}
                    onChange={(e) => setQuickCode(e.target.value)}
                    placeholder={zh ? '输入代码，如 600519' : 'Ticker, e.g. 600519'}
                    className="font-mono-num h-8 w-full rounded-md border border-[var(--fh-border)] bg-[var(--fh-surface-muted)] pl-8 pr-3 text-xs text-[var(--fh-text)] placeholder:font-sans placeholder:text-[var(--fh-text-secondary)] focus:border-[var(--fh-accent)] focus:bg-[var(--fh-surface)] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  className="h-8 shrink-0 rounded-md bg-[var(--fh-ink-panel)] px-3 text-xs font-medium text-[var(--fh-ink-panel-text)] transition-opacity hover:opacity-90"
                >
                  {zh ? '查看' : 'Go'}
                </button>
              </form>
            </section>

            {/* Sentiment Breakdown — ONLY rendered when there are analyzed items */}
            {feedStats.analyzed > 0 && (
              <section className="fh-panel p-4">
                <div className="flex items-center justify-between text-xs">
                  <h3 className="font-semibold text-[var(--fh-text)]">
                    {zh ? '已研判情绪分布' : 'Analyzed Sentiment'}
                  </h3>
                  <span className="font-mono-num text-[var(--fh-text-secondary)]">
                    {feedStats.analyzed}/{feedStats.total}
                  </span>
                </div>
                <div className="mt-3 flex h-1.5 overflow-hidden rounded-full bg-[var(--fh-surface-muted)]">
                  {feedStats.positive > 0 && (
                    <div
                      style={{
                        width: `${(feedStats.positive / feedStats.analyzed) * 100}%`,
                        backgroundColor: 'var(--fh-up)',
                      }}
                    />
                  )}
                  {feedStats.negative > 0 && (
                    <div
                      style={{
                        width: `${(feedStats.negative / feedStats.analyzed) * 100}%`,
                        backgroundColor: 'var(--fh-down)',
                      }}
                    />
                  )}
                  {feedStats.neutral > 0 && (
                    <div
                      style={{
                        width: `${(feedStats.neutral / feedStats.analyzed) * 100}%`,
                        backgroundColor: 'var(--fh-flat)',
                      }}
                    />
                  )}
                </div>
                <div className="font-mono-num mt-2.5 flex items-center justify-between text-xs">
                  <span style={{ color: 'var(--fh-up)' }}>
                    {zh ? '利好' : 'Bull'} {feedStats.positive}
                  </span>
                  <span className="text-[var(--fh-text-secondary)]">
                    {zh ? '中性' : 'Flat'} {feedStats.neutral}
                  </span>
                  <span style={{ color: 'var(--fh-down)' }}>
                    {zh ? '利空' : 'Bear'} {feedStats.negative}
                  </span>
                </div>
              </section>
            )}

            {/* Recently Mentioned Tickers */}
            {feedStats.hotTickers.length > 0 && (
              <section className="fh-panel overflow-hidden">
                <div className="flex items-center justify-between border-b border-[var(--fh-border)] px-4 py-3">
                  <h3 className="text-xs font-semibold text-[var(--fh-text)]">
                    {zh ? '新闻提及标的' : 'Mentioned Tickers'}
                  </h3>
                  <Link
                    to="/news"
                    className="text-[11px] text-[var(--fh-text-secondary)] hover:text-[var(--fh-accent)]"
                  >
                    {zh ? '筛选' : 'Filter'}
                  </Link>
                </div>
                <div className="divide-y divide-[var(--fh-border)]">
                  {feedStats.hotTickers.map(({ code, mentions }) => (
                    <button
                      key={code}
                      type="button"
                      onClick={() => navigate(`/stock/${code}`)}
                      className="group flex w-full items-center justify-between px-4 py-2.5 text-left transition-colors hover:bg-[var(--fh-surface-hover)]"
                    >
                      <span className="font-mono-num text-xs font-semibold text-[var(--fh-text)] group-hover:text-[var(--fh-accent)]">
                        {code}
                      </span>
                      <span className="flex items-center gap-1.5 text-[11px] text-[var(--fh-text-secondary)]">
                        <span className="font-mono-num">
                          {mentions} {zh ? '条' : 'mentions'}
                        </span>
                        <ArrowUpRight className="h-3.5 w-3.5 opacity-50 group-hover:text-[var(--fh-accent)] group-hover:opacity-100" />
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* Benchmark Watchlist */}
            <section className="fh-panel overflow-hidden">
              <div className="flex items-center justify-between border-b border-[var(--fh-border)] px-4 py-3">
                <h3 className="text-xs font-semibold text-[var(--fh-text)]">
                  {zh ? '常用标的' : 'Watchlist'}
                </h3>
                <Link
                  to="/stock"
                  className="text-[11px] text-[var(--fh-text-secondary)] hover:text-[var(--fh-accent)]"
                >
                  {zh ? '搜索' : 'Search'}
                </Link>
              </div>
              <div className="divide-y divide-[var(--fh-border)]">
                {BENCHMARK_WATCHLIST.map((item) => (
                  <button
                    key={item.code}
                    type="button"
                    onClick={() => navigate(`/stock/${item.code}`)}
                    className="group flex w-full items-center justify-between px-4 py-2.5 text-left transition-colors hover:bg-[var(--fh-surface-hover)]"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[var(--fh-text)] group-hover:text-[var(--fh-accent)]">
                        {zh ? item.nameZh : item.nameEn}
                      </div>
                      <div className="font-mono-num text-[11px] text-[var(--fh-text-secondary)]">
                        {item.code} · {zh ? item.sectorZh : item.sectorEn}
                      </div>
                    </div>
                    <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[var(--fh-text-secondary)] opacity-50 group-hover:text-[var(--fh-accent)] group-hover:opacity-100" />
                  </button>
                ))}
              </div>
            </section>
          </div>
        </div>
      )}

      <NewsDetailDrawer
        newsId={selectedNewsId}
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
      />
    </div>
  )
}
