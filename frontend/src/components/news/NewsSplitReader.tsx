import { useEffect, useLayoutEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { News } from '@/types/api'
import { newsApi, analysisApi } from '@/lib/api-client'
import { cn, formatRelativeTime } from '@/lib/utils'
import HighlightText from '@/components/HighlightText'
import NewsTicker, { DailyQuote } from './NewsTicker'
import { useReadingPosition } from './useReadingPosition'
import { useGlobalI18n } from '@/store/useLanguageStore'
import {
  Check,
  RefreshCw,
  ExternalLink,
  ArrowUpRight,
  TrendingUp,
  TrendingDown,
  Minus,
  Clock,
  PanelRightOpen,
  ArrowLeft,
} from 'lucide-react'
import {
  cleanNewsSnippet,
  formatClockTime,
  formatFullDateTime,
  getSentimentMeta,
  getSourceDisplayName,
} from './news-utils'

interface NewsSplitReaderProps {
  items: News[]
  activeId: number | null
  onSelectActive: (id: number) => void
  selectedNewsIds: Set<number>
  onToggleSelect: (id: number, e?: React.MouseEvent) => void
  analyzingNewsId: number | null
  onAnalyze: (id: number) => void
  onOpenDrawer: (id: number) => void
  searchQuery: string
  scope: string
  zh: boolean
}

function cleanMarkdown(text: string): string {
  return text
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export default function NewsSplitReader({
  items,
  activeId,
  onSelectActive,
  selectedNewsIds,
  onToggleSelect,
  analyzingNewsId,
  onAnalyze,
  onOpenDrawer,
  searchQuery,
  scope,
  zh,
}: NewsSplitReaderProps) {
  const t = useGlobalI18n()
  const [showFullAnalysis, setShowFullAnalysis] = useState(true)
  const [showList, setShowList] = useState(false)
  const [stock, setStock] = useState<{ newsId: number; code: string } | null>(null)
  const list = useReadingPosition('split', scope, items.length > 0)

  const resolvedActiveId =
    activeId && items.some((n) => n.id === activeId) ? activeId : items[0]?.id ?? null

  useEffect(() => {
    if (resolvedActiveId && resolvedActiveId !== activeId) {
      onSelectActive(resolvedActiveId)
    }
  }, [resolvedActiveId, activeId, onSelectActive])

  const activeListItem = items.find((n) => n.id === resolvedActiveId) ?? null

  useLayoutEffect(() => {
    const pane = list.current
    const row = pane?.querySelector<HTMLElement>(`[data-news-id="${resolvedActiveId}"]`)
    if (!pane || !row || !pane.clientHeight) return
    const bounds = pane.getBoundingClientRect()
    const item = row.getBoundingClientRect()
    if (item.top < bounds.top) pane.scrollTop += item.top - bounds.top
    else if (item.bottom > bounds.bottom) pane.scrollTop += item.bottom - bounds.bottom
  }, [list, resolvedActiveId, showList])

  useEffect(() => {
    setShowList(false)
    setStock(null)
  }, [resolvedActiveId])

  const detail = useQuery({
    queryKey: ['news', 'detail', resolvedActiveId],
    queryFn: () => newsApi.getNewsDetail(resolvedActiveId!),
    enabled: !!resolvedActiveId,
    staleTime: 60 * 1000,
    retry: 1,
  })

  const analysis = useQuery({
    queryKey: ['analysis', 'news', resolvedActiveId],
    queryFn: () => analysisApi.getNewsAnalyses(resolvedActiveId!),
    enabled: !!resolvedActiveId,
    staleTime: 10 * 1000,
    retry: 1,
  })

  const activeNews = detail.data || activeListItem
  const sentiment = activeNews ? getSentimentMeta(activeNews.sentiment_score, zh) : null
  const latestAnalysis = analysis.data?.[0]
  const reader = useReadingPosition('article', String(resolvedActiveId), !!activeNews)
  const selectedCode = stock?.newsId === resolvedActiveId && activeNews?.stock_codes?.includes(stock.code)
    ? stock.code : null

  return (
    <div data-list={showList} className="fh-news-split mx-auto flex h-full max-w-[1440px] overflow-hidden rounded-lg border border-[var(--fh-border)] bg-[var(--fh-surface)]">
      {/* Left Pane: Scannable Master List */}
      <div className="fh-news-master flex shrink-0 flex-col border-r border-[var(--fh-border)]">
        <div className="flex items-center justify-between border-b border-[var(--fh-border)] bg-[var(--fh-surface-muted)]/60 px-4 py-2 text-[11px] text-[var(--fh-text-secondary)]">
          <span className="font-mono-num font-medium">
            {zh ? '情报列表' : 'Feed'} ({items.length})
          </span>
          <span className="font-mono-num hidden items-center gap-1 sm:inline-flex">
            <kbd className="rounded border border-[var(--fh-border)] bg-[var(--fh-surface)] px-1 py-0.5 text-[10px]">
              J
            </kbd>
            <kbd className="rounded border border-[var(--fh-border)] bg-[var(--fh-surface)] px-1 py-0.5 text-[10px]">
              K
            </kbd>
            <span>{zh ? '切换' : 'Nav'}</span>
          </span>
        </div>

        <div ref={list} className="min-h-0 flex-1 divide-y divide-[var(--fh-border)] overflow-y-auto">
          {items.map((news) => {
            const isActive = news.id === resolvedActiveId
            const isChecked = selectedNewsIds.has(news.id)
            const meta = getSentimentMeta(news.sentiment_score, zh)
            const snippet = cleanNewsSnippet(news.content)

            return (
              <div
                key={news.id}
                data-news-id={news.id}
                onClick={event => {
                  if (event.metaKey || event.ctrlKey || event.shiftKey) {
                    onToggleSelect(news.id, event)
                    return
                  }
                  onSelectActive(news.id)
                  setShowList(false)
                }}
                className={cn(
                  'group relative cursor-pointer px-4 py-3 transition-colors',
                  isActive
                    ? 'bg-[var(--fh-accent-soft)]'
                    : 'hover:bg-[var(--fh-surface-hover)]'
                )}
              >
                {isActive && (
                  <span
                    className="absolute bottom-0 left-0 top-0 w-[2.5px] bg-[var(--fh-accent)]"
                    aria-hidden="true"
                  />
                )}

                <div className="flex items-start gap-2.5">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      onToggleSelect(news.id, e)
                    }}
                    className={cn(
                      'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors',
                      isChecked
                        ? 'border-[var(--fh-accent)] bg-[var(--fh-accent)] text-white'
                        : 'border-[var(--fh-border-strong)] bg-[var(--fh-surface)] opacity-60 group-hover:opacity-100'
                    )}
                    aria-pressed={isChecked}
                    aria-label={isChecked ? (zh ? '取消选择' : 'Deselect') : (zh ? '选择' : 'Select')}
                  >
                    {isChecked && <Check className="h-3 w-3" strokeWidth={2.5} />}
                  </button>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <div className="flex min-w-0 items-center gap-1.5">
                        {meta.kind !== 'pending' && (
                          <span
                            className="h-1.5 w-1.5 shrink-0 rounded-full"
                            style={{
                              backgroundColor:
                                meta.kind === 'positive'
                                  ? 'var(--fh-up)'
                                  : meta.kind === 'negative'
                                    ? 'var(--fh-down)'
                                    : 'var(--fh-flat)',
                            }}
                          />
                        )}
                        <span className="truncate font-medium text-[var(--fh-text-secondary)]">
                          {getSourceDisplayName(news.source, zh)}
                        </span>
                      </div>
                      <span className="font-mono-num shrink-0 text-[10.5px] text-[var(--fh-text-secondary)]">
                        {formatClockTime(news.publish_time || news.created_at)}
                      </span>
                    </div>

                    <h3 className="mt-1 line-clamp-2 text-[13.5px] font-semibold leading-snug text-[var(--fh-text)]">
                      <button type="button" aria-current={isActive} className="w-full text-left">
                        <HighlightText text={news.title} highlight={searchQuery} />
                      </button>
                    </h3>

                    <p className="mt-1 line-clamp-1 text-[12px] text-[var(--fh-text-secondary)]">
                      {snippet}
                    </p>

                    {news.stock_codes && news.stock_codes.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap items-center gap-1">
                        {news.stock_codes.slice(0, 3).map((code) => (
                          <NewsTicker key={code} code={code} zh={zh} />
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {/* Right Pane: Clean Full Reader */}
      <div className="fh-news-detail flex min-w-0 flex-1 flex-col bg-[var(--fh-surface)]">
        {activeNews && sentiment ? (
          <>
            {/* Reader Sticky Header */}
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--fh-border)] px-4 py-2.5">
              <button type="button" className="fh-news-back items-center gap-1 text-xs text-[var(--fh-accent)]" onClick={() => setShowList(true)}>
                <ArrowLeft size={14} />{zh ? '列表' : 'List'}
              </button>
              <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs text-[var(--fh-text-secondary)]">
                <span className="font-medium text-[var(--fh-text)]">
                  {getSourceDisplayName(activeNews.source, zh)}
                </span>
                <span>·</span>
                <span className="font-mono-num flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5" />
                  {formatFullDateTime(activeNews.publish_time || activeNews.created_at)}
                </span>
                <span className="fh-news-relative">
                  ({formatRelativeTime(activeNews.publish_time || activeNews.created_at, t.time)})
                </span>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {/^https?:\/\//i.test(activeNews.url) && (
                  <a
                    href={activeNews.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-[var(--fh-border)] px-2.5 text-xs font-medium text-[var(--fh-text-secondary)] transition-colors hover:border-[var(--fh-border-strong)] hover:text-[var(--fh-text)]"
                  >
                    <ExternalLink className="h-3 w-3" />
                    <span>{zh ? '原文' : 'Source'}</span>
                  </a>
                )}
                <button
                  type="button"
                  aria-label={zh ? '打开详情侧栏' : 'Open details drawer'}
                  onClick={() => onOpenDrawer(activeNews.id)}
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-[var(--fh-border)] px-2.5 text-xs font-medium text-[var(--fh-text-secondary)] transition-colors hover:border-[var(--fh-border-strong)] hover:text-[var(--fh-text)]"
                >
                  <PanelRightOpen className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => onAnalyze(activeNews.id)}
                  disabled={analyzingNewsId === activeNews.id}
                  className="inline-flex h-7 items-center gap-1.5 rounded-md bg-[var(--fh-ink-panel)] px-3 text-xs font-medium text-[var(--fh-ink-panel-text)] transition-opacity hover:opacity-90 disabled:opacity-50"
                >
                  {analyzingNewsId === activeNews.id && (
                    <RefreshCw className="h-3 w-3 animate-spin" />
                  )}
                  <span>
                    {activeNews.sentiment_score === null
                      ? zh
                        ? '情感分析'
                        : 'Analyze'
                      : zh
                        ? '重新分析'
                        : 'Re-run'}
                  </span>
                </button>
              </div>
            </div>

            {/* Reader Scrollable Content */}
            <div key={resolvedActiveId} ref={reader} className="fh-news-article min-h-0 flex-1 overflow-y-auto px-8 py-7">
              <div className="mx-auto flex max-w-[700px] flex-col gap-5">
                <div>
                  <h1 className="font-editorial text-2xl font-semibold leading-snug text-[var(--fh-text)]">
                    <HighlightText text={activeNews.title} highlight={searchQuery} />
                  </h1>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {sentiment.kind !== 'pending' && (
                      <span
                        className="font-mono-num inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-medium"
                        style={{ backgroundColor: sentiment.softBg, color: sentiment.color }}
                      >
                        {sentiment.kind === 'positive' && <TrendingUp className="h-3.5 w-3.5" />}
                        {sentiment.kind === 'negative' && <TrendingDown className="h-3.5 w-3.5" />}
                        {sentiment.kind === 'neutral' && <Minus className="h-3.5 w-3.5" />}
                        <span>
                          {sentiment.label} {sentiment.shortScore}
                        </span>
                      </span>
                    )}

                    {!!activeNews.stock_codes?.length && (
                      <span className="text-xs text-[var(--fh-text-secondary)]">{zh ? '关联股票' : 'Related stocks'}</span>
                    )}
                    {activeNews.stock_codes?.map((code) => (
                        <NewsTicker
                          key={code}
                          code={code}
                          zh={zh}
                          selected={selectedCode === code}
                          onSelect={() => setStock(selectedCode === code ? null : { newsId: activeNews.id, code })}
                        />
                      ))}
                  </div>
                  {selectedCode && (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[var(--fh-surface-muted)] p-3">
                      <div className="w-64 max-w-full"><DailyQuote code={selectedCode} zh={zh} /></div>
                      <Link to={`/stock/${encodeURIComponent(selectedCode)}`} className="inline-flex items-center gap-1 text-xs text-[var(--fh-accent)]">
                        {zh ? '个股分析' : 'Stock analysis'}<ArrowUpRight size={14} />
                      </Link>
                    </div>
                  )}
                </div>

                {/* Analysis Section (only shows real result or subtle single-line bar) */}
                {analysis.isLoading ? (
                  <div className="order-last flex items-center gap-2 text-xs text-[var(--fh-text-secondary)]">
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                    <span>{zh ? '正在加载分析结果...' : 'Loading analysis...'}</span>
                  </div>
                ) : !latestAnalysis && (analysis.isError || analysis.isPaused) ? (
                  <button type="button" onClick={() => analysis.refetch()} className="order-last text-left text-xs text-[var(--fh-text-secondary)]">
                    {zh ? '分析结果暂不可用 · 重试' : 'Analysis unavailable · Retry'}
                  </button>
                ) : latestAnalysis ? (
                  <div className="order-last rounded-lg border border-[var(--fh-border)] bg-[var(--fh-surface-muted)]/40">
                    <div className="flex items-center justify-between border-b border-[var(--fh-border)] px-4 py-2.5">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-semibold text-[var(--fh-text)]">
                          {zh ? '分析摘要' : 'Analysis Summary'}
                        </span>
                        {latestAnalysis.confidence != null && (
                          <span className="font-mono-num text-[11px] text-[var(--fh-text-secondary)]">
                            {zh ? '置信度' : 'Conf.'} {(latestAnalysis.confidence * 100).toFixed(0)}%
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowFullAnalysis((v) => !v)}
                        className="text-xs font-medium text-[var(--fh-accent)] hover:underline"
                      >
                        {showFullAnalysis
                          ? zh
                            ? '收起'
                            : 'Hide'
                          : zh
                            ? '展开'
                            : 'Show'}
                      </button>
                    </div>
                    {showFullAnalysis && (
                      <div className="fh-markdown max-w-none px-4 py-3.5">
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>
                          {cleanMarkdown(latestAnalysis.analysis_result || latestAnalysis.summary || '')}
                        </ReactMarkdown>
                      </div>
                    )}
                  </div>
                ) : null}

                {/* Clean Full Article Body */}
                <div className="border-t border-[var(--fh-border)] pt-5">
                  {(detail.isError || detail.isPaused) && (
                    <button type="button" onClick={() => detail.refetch()} className="mb-3 text-xs text-[var(--fh-text-secondary)]">
                      {zh ? '详情未能更新，显示已加载内容 · 重试' : 'Showing saved content · Retry details'}
                    </button>
                  )}
                  {!activeNews.content?.trim() && (
                    <p className="text-sm text-[var(--fh-text-secondary)]">
                      {detail.isLoading ? t.common.loading : (zh ? '暂无正文' : 'Article unavailable')}
                    </p>
                  )}
                  <div className="space-y-4 text-[14.5px] leading-[1.85] text-[var(--fh-text)]/90">
                    {activeNews.content?.trim()
                      .replace(
                        /^[\s\n]*炒股就看[\s\n]*金麒麟分析师研报[\s\n]*[，,][\s\n]*权威[\s\n]*[，,][\s\n]*专业[\s\n]*[，,][\s\n]*及时[\s\n]*[，,][\s\n]*全面[\s\n]*[，,][\s\n]*助您挖掘潜力主题机会[\s\n]*[！!。.]*[\s\n]*/g,
                        ''
                      )
                      .split(/\n+/)
                      .map((p, idx) => (idx === 0 ? cleanNewsSnippet(p) : p.trim()))
                      .filter(Boolean)
                      .map((para, idx) => (
                        <p key={idx}>
                          <HighlightText text={para} highlight={searchQuery} />
                        </p>
                      ))}
                  </div>
                </div>
              </div>
            </div>
          </>
        ) : (
          <div className="flex h-full items-center justify-center text-xs text-[var(--fh-text-secondary)]">
            {zh ? '从左侧选择一条新闻开始阅读' : 'Select an item to read'}
          </div>
        )}
      </div>
    </div>
  )
}
