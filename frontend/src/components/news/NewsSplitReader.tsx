import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { News } from '@/types/api'
import { newsApi, analysisApi } from '@/lib/api-client'
import { cn, formatRelativeTime } from '@/lib/utils'
import HighlightText from '@/components/HighlightText'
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
  zh,
}: NewsSplitReaderProps) {
  const t = useGlobalI18n()
  const navigate = useNavigate()
  const [showFullAnalysis, setShowFullAnalysis] = useState(true)

  const resolvedActiveId =
    activeId && items.some((n) => n.id === activeId) ? activeId : items[0]?.id ?? null

  useEffect(() => {
    if (resolvedActiveId && resolvedActiveId !== activeId) {
      onSelectActive(resolvedActiveId)
    }
  }, [resolvedActiveId, activeId, onSelectActive])

  const activeListItem = items.find((n) => n.id === resolvedActiveId) ?? null

  const { data: detailNews } = useQuery({
    queryKey: ['news', 'detail', resolvedActiveId],
    queryFn: () => newsApi.getNewsDetail(resolvedActiveId!),
    enabled: !!resolvedActiveId,
    staleTime: 60 * 1000,
  })

  const { data: analyses, isLoading: analysesLoading } = useQuery({
    queryKey: ['analysis', 'news', resolvedActiveId],
    queryFn: () => analysisApi.getNewsAnalyses(resolvedActiveId!),
    enabled: !!resolvedActiveId,
    staleTime: 10 * 1000,
  })

  const activeNews = detailNews || activeListItem
  const sentiment = activeNews ? getSentimentMeta(activeNews.sentiment_score, zh) : null
  const latestAnalysis = analyses && analyses.length > 0 ? analyses[0] : null

  return (
    <div className="mx-auto flex h-full max-w-[1440px] overflow-hidden rounded-lg border border-[var(--fh-border)] bg-[var(--fh-surface)]">
      {/* Left Pane: Scannable Master List */}
      <div className="flex w-full shrink-0 flex-col border-r border-[var(--fh-border)] md:w-[360px] lg:w-[400px]">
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

        <div className="min-h-0 flex-1 divide-y divide-[var(--fh-border)] overflow-y-auto">
          {items.map((news) => {
            const isActive = news.id === resolvedActiveId
            const isChecked = selectedNewsIds.has(news.id)
            const meta = getSentimentMeta(news.sentiment_score, zh)
            const snippet = cleanNewsSnippet(news.content)

            return (
              <div
                key={news.id}
                onClick={() => onSelectActive(news.id)}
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
                    aria-label={isChecked ? '取消选择' : '选择'}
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
                      <HighlightText text={news.title} highlight={searchQuery} />
                    </h3>

                    <p className="mt-1 line-clamp-1 text-[12px] text-[var(--fh-text-secondary)]">
                      {snippet}
                    </p>

                    {news.stock_codes && news.stock_codes.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap items-center gap-1">
                        {news.stock_codes.slice(0, 3).map((code) => (
                          <span
                            key={code}
                            className="font-mono-num rounded bg-[var(--fh-surface-muted)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--fh-text-secondary)]"
                          >
                            {code}
                          </span>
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
      <div className="hidden min-w-0 flex-1 flex-col bg-[var(--fh-surface)] md:flex">
        {activeNews && sentiment ? (
          <>
            {/* Reader Sticky Header */}
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--fh-border)] px-6 py-2.5">
              <div className="flex min-w-0 items-center gap-2.5 text-xs text-[var(--fh-text-secondary)]">
                <span className="font-medium text-[var(--fh-text)]">
                  {getSourceDisplayName(activeNews.source, zh)}
                </span>
                <span>·</span>
                <span className="font-mono-num flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5" />
                  {formatFullDateTime(activeNews.publish_time || activeNews.created_at)}
                </span>
                <span className="hidden lg:inline">
                  ({formatRelativeTime(activeNews.publish_time || activeNews.created_at, t.time)})
                </span>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {activeNews.url && (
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
                  onClick={() => onOpenDrawer(activeNews.id)}
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-[var(--fh-border)] px-2.5 text-xs font-medium text-[var(--fh-text-secondary)] transition-colors hover:border-[var(--fh-border-strong)] hover:text-[var(--fh-text)]"
                >
                  <PanelRightOpen className="h-3 w-3" />
                  <span className="hidden lg:inline">{zh ? '侧栏' : 'Drawer'}</span>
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
            <div className="min-h-0 flex-1 overflow-y-auto px-8 py-7">
              <div className="mx-auto max-w-[700px] space-y-6">
                <div>
                  <div className="mb-3 flex flex-wrap items-center gap-2">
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

                    {activeNews.stock_codes &&
                      activeNews.stock_codes.map((code) => (
                        <button
                          key={code}
                          type="button"
                          onClick={() => navigate(`/stock/${code}`)}
                          className="font-mono-num inline-flex items-center gap-0.5 rounded border border-[var(--fh-border)] bg-[var(--fh-surface-muted)] px-2 py-0.5 text-xs font-medium text-[var(--fh-text)] transition-colors hover:border-[var(--fh-accent)] hover:text-[var(--fh-accent)]"
                        >
                          <span>{code}</span>
                          <ArrowUpRight className="h-3 w-3 opacity-60" />
                        </button>
                      ))}
                  </div>

                  <h1 className="font-editorial text-2xl font-semibold leading-snug text-[var(--fh-text)]">
                    <HighlightText text={activeNews.title} highlight={searchQuery} />
                  </h1>
                </div>

                {/* Analysis Section (only shows real result or subtle single-line bar) */}
                {analysesLoading ? (
                  <div className="flex items-center gap-2 text-xs text-[var(--fh-text-secondary)]">
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                    <span>{zh ? '正在加载分析结果...' : 'Loading analysis...'}</span>
                  </div>
                ) : latestAnalysis ? (
                  <div className="rounded-lg border border-[var(--fh-border)] bg-[var(--fh-surface-muted)]/40">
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
                      <div className="prose prose-sm dark:prose-invert max-w-none px-4 py-3.5 text-[13.5px] leading-relaxed text-[var(--fh-text)]">
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>
                          {cleanMarkdown(latestAnalysis.analysis_result || latestAnalysis.summary || '')}
                        </ReactMarkdown>
                      </div>
                    )}
                  </div>
                ) : null}

                {/* Clean Full Article Body */}
                <div className="border-t border-[var(--fh-border)] pt-5">
                  <div className="space-y-4 text-[14.5px] leading-[1.85] text-[var(--fh-text)]/90">
                    {activeNews.content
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
