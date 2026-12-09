import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import type { News } from '@/types/api'
import { cn, formatRelativeTime } from '@/lib/utils'
import HighlightText from '@/components/HighlightText'
import { useGlobalI18n } from '@/store/useLanguageStore'
import {
  Check,
  RefreshCw,
  ArrowUpRight,
  TrendingUp,
  TrendingDown,
  Minus,
  ChevronDown,
  ChevronUp,
} from 'lucide-react'
import {
  cleanNewsSnippet,
  extractTopTickers,
  formatClockTime,
  formatDateGroupLabel,
  getDateGroupKey,
  getSentimentMeta,
  getSourceDisplayName,
} from './news-utils'

export interface SharedViewProps {
  items: News[]
  selectedNewsIds: Set<number>
  onCardClick: (news: News, e: React.MouseEvent) => void
  onCheckboxClick: (news: News, e: React.MouseEvent) => void
  analyzingNewsId: number | null
  onAnalyze: (newsId: number) => void
  onOpenDrawer: (newsId: number) => void
  expandedStocks: Set<number>
  onToggleStockExpand: (newsId: number) => void
  searchQuery: string
  zh: boolean
  onQuickFilterSentiment?: (filter: 'all' | 'pending' | 'positive' | 'negative' | 'neutral') => void
  onQuickFilterTicker?: (code: string) => void
}

function SentimentPill({ score, zh }: { score: number | null; zh: boolean }) {
  const meta = getSentimentMeta(score, zh)
  if (meta.kind === 'pending') {
    return (
      <span className="inline-flex shrink-0 items-center rounded bg-[var(--fh-surface-muted)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--fh-text-secondary)]">
        {meta.label}
      </span>
    )
  }
  return (
    <span
      className="font-mono-num inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium"
      style={{ backgroundColor: meta.softBg, color: meta.color }}
    >
      {meta.kind === 'positive' && <TrendingUp className="h-3 w-3" />}
      {meta.kind === 'negative' && <TrendingDown className="h-3 w-3" />}
      {meta.kind === 'neutral' && <Minus className="h-3 w-3" />}
      <span>
        {meta.label} {meta.shortScore}
      </span>
    </span>
  )
}

function SelectBox({
  checked,
  onClick,
}: {
  checked: boolean
  onClick: (e: React.MouseEvent) => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'selection-checkbox flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors',
        checked
          ? 'border-[var(--fh-accent)] bg-[var(--fh-accent)] text-white'
          : 'border-[var(--fh-border-strong)] bg-[var(--fh-surface)] hover:border-[var(--fh-accent)]'
      )}
      aria-label={checked ? '取消选择' : '选择'}
    >
      {checked && <Check className="h-3 w-3" strokeWidth={2.5} />}
    </button>
  )
}

function QuietAnalyzeButton({
  analyzed,
  loading,
  zh,
  onClick,
}: {
  analyzed: boolean
  loading: boolean
  zh: boolean
  onClick: (e: React.MouseEvent) => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={loading}
      className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-[var(--fh-border)] bg-[var(--fh-surface)] px-2.5 text-xs font-medium text-[var(--fh-text-secondary)] transition-colors hover:border-[var(--fh-border-strong)] hover:bg-[var(--fh-surface-hover)] hover:text-[var(--fh-text)] disabled:opacity-50"
    >
      {loading && <RefreshCw className="h-3 w-3 animate-spin" />}
      <span>{analyzed ? (zh ? '重新分析' : 'Re-run') : zh ? '分析' : 'Analyze'}</span>
    </button>
  )
}

/* ============================================================================
 * MODE 1: 7×24 LIVE FINANCIAL WIRE
 * ============================================================================ */
export function NewsWireView({
  items,
  selectedNewsIds,
  onCardClick,
  onCheckboxClick,
  analyzingNewsId,
  onAnalyze,
  onOpenDrawer,
  searchQuery,
  zh,
  onQuickFilterSentiment,
  onQuickFilterTicker,
}: SharedViewProps) {
  const navigate = useNavigate()

  const grouped = useMemo(() => {
    const groups: Array<{ dateKey: string; label: string; items: News[] }> = []
    const map = new Map<string, News[]>()
    for (const item of items) {
      const key = getDateGroupKey(item.publish_time || item.created_at)
      if (!map.has(key)) map.set(key, [])
      map.get(key)!.push(item)
    }
    for (const [dateKey, list] of map.entries()) {
      groups.push({ dateKey, label: formatDateGroupLabel(dateKey, zh), items: list })
    }
    return groups
  }, [items, zh])

  const stats = useMemo(() => {
    let positive = 0
    let negative = 0
    let neutral = 0
    let pending = 0
    for (const n of items) {
      if (n.sentiment_score == null) pending++
      else if (n.sentiment_score > 0.1) positive++
      else if (n.sentiment_score < -0.1) negative++
      else neutral++
    }
    return { total: items.length, analyzed: positive + negative + neutral, positive, negative, neutral, pending }
  }, [items])

  const topTickers = useMemo(() => extractTopTickers(items, 10), [items])
  const maxTickerCount = topTickers[0]?.count || 1
  const safeTotal = Math.max(stats.total, 1)

  return (
    <div className="mx-auto grid max-w-[1400px] grid-cols-1 gap-6 xl:grid-cols-12">
      {/* Left 9 Columns: 7x24 Wire Timeline */}
      <div className="space-y-5 xl:col-span-9">
        {grouped.map((group) => (
          <section key={group.dateKey} className="fh-panel overflow-hidden">
            <div className="flex items-center justify-between border-b border-[var(--fh-border)] bg-[var(--fh-surface-muted)]/60 px-5 py-2">
              <span className="font-mono-num text-xs font-semibold text-[var(--fh-text)]">
                {group.label}
              </span>
              <span className="font-mono-num text-[11px] text-[var(--fh-text-secondary)]">
                {group.items.length} {zh ? '条' : 'items'}
              </span>
            </div>

            <div className="divide-y divide-[var(--fh-border)]">
              {group.items.map((news) => {
                const isSelected = selectedNewsIds.has(news.id)
                const meta = getSentimentMeta(news.sentiment_score, zh)
                const snippet = cleanNewsSnippet(news.content)
                const nodeColor =
                  meta.kind === 'positive'
                    ? 'var(--fh-up)'
                    : meta.kind === 'negative'
                      ? 'var(--fh-down)'
                      : 'var(--fh-border-strong)'

                return (
                  <article
                    key={news.id}
                    onClick={(e) => onCardClick(news, e)}
                    className={cn(
                      'group flex cursor-pointer items-start gap-4 px-5 py-3.5 transition-colors hover:bg-[var(--fh-surface-hover)]',
                      isSelected && 'bg-[var(--fh-accent-soft)]/50'
                    )}
                  >
                    <div className="flex w-[74px] shrink-0 items-center gap-2.5 pt-0.5">
                      <SelectBox
                        checked={isSelected}
                        onClick={(e) => {
                          e.stopPropagation()
                          onCheckboxClick(news, e)
                        }}
                      />
                      <span className="font-mono-num text-xs font-medium text-[var(--fh-text-secondary)]">
                        {formatClockTime(news.publish_time || news.created_at)}
                      </span>
                    </div>

                    <div className="flex shrink-0 pt-2">
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: nodeColor }}
                      />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-3">
                        <h3 className="text-[14.5px] font-semibold leading-snug text-[var(--fh-text)] transition-colors group-hover:text-[var(--fh-accent)]">
                          <HighlightText text={news.title} highlight={searchQuery} />
                        </h3>
                        {news.sentiment_score !== null && (
                          <SentimentPill score={news.sentiment_score} zh={zh} />
                        )}
                      </div>

                      {snippet && (
                        <p className="mt-1 line-clamp-2 text-[13px] leading-relaxed text-[var(--fh-text-secondary)]">
                          <HighlightText text={snippet} highlight={searchQuery} />
                        </p>
                      )}

                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11.5px] text-[var(--fh-text-secondary)]">
                            {getSourceDisplayName(news.source, zh)}
                          </span>

                          {news.stock_codes?.slice(0, 5).map((code) => (
                            <button
                              key={code}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                navigate(`/stock/${code}`)
                              }}
                              className="font-mono-num inline-flex items-center gap-0.5 rounded border border-[var(--fh-border)] bg-[var(--fh-surface-muted)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--fh-text)] transition-colors hover:border-[var(--fh-accent)] hover:text-[var(--fh-accent)]"
                            >
                              <span>{code}</span>
                              <ArrowUpRight className="h-2.5 w-2.5 opacity-60" />
                            </button>
                          ))}
                        </div>

                        <div className="flex items-center gap-2 opacity-80 transition-opacity group-hover:opacity-100">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              onOpenDrawer(news.id)
                            }}
                            className="text-xs font-medium text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)]"
                          >
                            {zh ? '正文' : 'Read'}
                          </button>
                          <QuietAnalyzeButton
                            analyzed={news.sentiment_score !== null}
                            loading={analyzingNewsId === news.id}
                            zh={zh}
                            onClick={(e) => {
                              e.stopPropagation()
                              onAnalyze(news.id)
                            }}
                          />
                        </div>
                      </div>
                    </div>
                  </article>
                )
              })}
            </div>
          </section>
        ))}
      </div>

      {/* Right 3 Columns: Clean Telemetry Sidebar */}
      <aside className="space-y-4 xl:col-span-3">
        {/* Hot Mentioned Tickers */}
        <div className="fh-panel p-4">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-[var(--fh-text)]">
              {zh ? '高频提及标的' : 'Top Mentioned'}
            </h3>
            <span className="text-[11px] text-[var(--fh-text-secondary)]">
              {zh ? '点击筛选' : 'Filter'}
            </span>
          </div>

          {topTickers.length > 0 ? (
            <div className="mt-3 space-y-2.5">
              {topTickers.map(({ code, count }) => (
                <div key={code} className="group flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onQuickFilterTicker?.(code)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono-num font-semibold text-[var(--fh-text)] group-hover:text-[var(--fh-accent)]">
                        {code}
                      </span>
                      <span className="font-mono-num text-[11px] text-[var(--fh-text-secondary)]">
                        {count}
                      </span>
                    </div>
                    <div className="mt-1 h-1 overflow-hidden rounded-full bg-[var(--fh-surface-muted)]">
                      <div
                        className="h-full rounded-full bg-[var(--fh-accent)]/70"
                        style={{ width: `${Math.max(10, (count / maxTickerCount) * 100)}%` }}
                      />
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate(`/stock/${code}`)}
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded border border-[var(--fh-border)] text-[var(--fh-text-secondary)] transition-colors hover:border-[var(--fh-accent)] hover:text-[var(--fh-accent)]"
                    title={zh ? `查看 ${code}` : `Open ${code}`}
                  >
                    <ArrowUpRight className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-3 text-xs text-[var(--fh-text-secondary)]">
              {zh ? '当前筛选范围内暂未提取到个股代码。' : 'No tickers in current view.'}
            </p>
          )}
        </div>

        {/* Sentiment Breakdown — clean compact counts */}
        <div className="fh-panel p-4">
          <div className="flex items-center justify-between text-xs">
            <h3 className="font-semibold text-[var(--fh-text)]">
              {zh ? '情绪分布' : 'Sentiment'}
            </h3>
            <span className="font-mono-num text-[11px] text-[var(--fh-text-secondary)]">
              {stats.total} {zh ? '条' : ''}
            </span>
          </div>

          {stats.analyzed > 0 && (
            <div className="mt-3 flex h-1.5 overflow-hidden rounded-full bg-[var(--fh-surface-muted)]">
              {stats.positive > 0 && (
                <div
                  style={{
                    width: `${(stats.positive / safeTotal) * 100}%`,
                    backgroundColor: 'var(--fh-up)',
                  }}
                />
              )}
              {stats.negative > 0 && (
                <div
                  style={{
                    width: `${(stats.negative / safeTotal) * 100}%`,
                    backgroundColor: 'var(--fh-down)',
                  }}
                />
              )}
            </div>
          )}

          <div className="mt-3 divide-y divide-[var(--fh-border)] text-xs">
            {[
              { key: 'positive' as const, label: zh ? '利好' : 'Bullish', count: stats.positive, dot: 'var(--fh-up)' },
              { key: 'negative' as const, label: zh ? '利空' : 'Bearish', count: stats.negative, dot: 'var(--fh-down)' },
              { key: 'neutral' as const, label: zh ? '中性' : 'Neutral', count: stats.neutral, dot: 'var(--fh-flat)' },
              { key: 'pending' as const, label: zh ? '待分析' : 'Pending', count: stats.pending, dot: 'var(--fh-border-strong)' },
            ].map((row) => (
              <button
                key={row.key}
                type="button"
                onClick={() => onQuickFilterSentiment?.(row.key)}
                className="flex w-full items-center justify-between py-2 text-left transition-colors hover:text-[var(--fh-accent)]"
              >
                <span className="flex items-center gap-2 text-[var(--fh-text-secondary)]">
                  <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: row.dot }} />
                  {row.label}
                </span>
                <span className="font-mono-num font-medium text-[var(--fh-text)]">{row.count}</span>
              </button>
            ))}
          </div>
        </div>
      </aside>
    </div>
  )
}

/* ============================================================================
 * MODE 3: EDITORIAL BROADSHEET (Clean Lead Story + 2-Column Grid)
 * ============================================================================ */
export function NewsEditorialView({
  items,
  selectedNewsIds,
  onCardClick,
  onCheckboxClick,
  analyzingNewsId,
  onAnalyze,
  onOpenDrawer,
  expandedStocks,
  onToggleStockExpand,
  searchQuery,
  zh,
}: SharedViewProps) {
  const t = useGlobalI18n()
  const navigate = useNavigate()
  const [lead, ...rest] = items

  return (
    <div className="mx-auto max-w-[1360px] space-y-5">
      {/* Clean Lead Story Panel (No dark promo box) */}
      {lead && (
        <article
          onClick={(e) => onCardClick(lead, e)}
          className="fh-panel group cursor-pointer p-6 transition-colors hover:border-[var(--fh-border-strong)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2.5">
              <SelectBox
                checked={selectedNewsIds.has(lead.id)}
                onClick={(e) => {
                  e.stopPropagation()
                  onCheckboxClick(lead, e)
                }}
              />
              <span className="font-semibold text-[var(--fh-text)]">
                {getSourceDisplayName(lead.source, zh)}
              </span>
              <span className="text-[var(--fh-border-strong)]">·</span>
              <span className="font-mono-num text-[var(--fh-text-secondary)]">
                {formatRelativeTime(lead.publish_time || lead.created_at, t.time)}
              </span>
            </div>
            <SentimentPill score={lead.sentiment_score} zh={zh} />
          </div>

          <h2 className="font-editorial mt-3 text-xl font-semibold leading-snug text-[var(--fh-text)] transition-colors group-hover:text-[var(--fh-accent)] sm:text-2xl">
            <HighlightText text={lead.title} highlight={searchQuery} />
          </h2>

          <p className="mt-2.5 line-clamp-3 max-w-4xl text-[14px] leading-relaxed text-[var(--fh-text-secondary)]">
            <HighlightText text={cleanNewsSnippet(lead.content)} highlight={searchQuery} />
          </p>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--fh-border)] pt-3.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {lead.stock_codes?.slice(0, 6).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    navigate(`/stock/${code}`)
                  }}
                  className="font-mono-num inline-flex items-center gap-0.5 rounded border border-[var(--fh-border)] bg-[var(--fh-surface-muted)] px-2 py-0.5 text-xs font-medium text-[var(--fh-text)] hover:border-[var(--fh-accent)] hover:text-[var(--fh-accent)]"
                >
                  <span>{code}</span>
                  <ArrowUpRight className="h-3 w-3 opacity-60" />
                </button>
              ))}
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  onOpenDrawer(lead.id)
                }}
                className="text-xs font-medium text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)]"
              >
                {zh ? '阅读全文' : 'Read full'}
              </button>
              <QuietAnalyzeButton
                analyzed={lead.sentiment_score !== null}
                loading={analyzingNewsId === lead.id}
                zh={zh}
                onClick={(e) => {
                  e.stopPropagation()
                  onAnalyze(lead.id)
                }}
              />
            </div>
          </div>
        </article>
      )}

      {/* 2-Column Clean Broadsheet Grid */}
      {rest.length > 0 && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {rest.map((news) => {
            const isSelected = selectedNewsIds.has(news.id)
            const sentimentBorder =
              news.sentiment_score != null && news.sentiment_score > 0.1
                ? 'var(--fh-up)'
                : news.sentiment_score != null && news.sentiment_score < -0.1
                  ? 'var(--fh-down)'
                  : 'transparent'

            return (
              <article
                key={news.id}
                onClick={(e) => onCardClick(news, e)}
                className={cn(
                  'fh-panel group flex cursor-pointer flex-col overflow-hidden transition-colors hover:border-[var(--fh-border-strong)]',
                  isSelected && 'border-[var(--fh-accent)] ring-1 ring-[var(--fh-accent)]'
                )}
                style={{
                  borderLeftWidth: sentimentBorder !== 'transparent' ? '3px' : '1px',
                  borderLeftColor:
                    sentimentBorder !== 'transparent'
                      ? sentimentBorder
                      : isSelected
                        ? 'var(--fh-accent)'
                        : 'var(--fh-border)',
                }}
              >
                <div className="flex items-center justify-between gap-2 px-5 pt-4">
                  <div className="flex items-center gap-2.5 text-xs">
                    <SelectBox
                      checked={isSelected}
                      onClick={(e) => {
                        e.stopPropagation()
                        onCheckboxClick(news, e)
                      }}
                    />
                    <span className="font-medium text-[var(--fh-text)]">
                      {getSourceDisplayName(news.source, zh)}
                    </span>
                    <span className="text-[var(--fh-border-strong)]">·</span>
                    <span className="font-mono-num text-[11.5px] text-[var(--fh-text-secondary)]">
                      {formatRelativeTime(news.publish_time || news.created_at, t.time)}
                    </span>
                  </div>
                  {news.sentiment_score !== null && (
                    <SentimentPill score={news.sentiment_score} zh={zh} />
                  )}
                </div>

                <div className="flex-1 px-5 py-3">
                  <h3 className="line-clamp-2 text-[15px] font-semibold leading-snug text-[var(--fh-text)] transition-colors group-hover:text-[var(--fh-accent)]">
                    <HighlightText text={news.title} highlight={searchQuery} />
                  </h3>
                  <p className="mt-1.5 line-clamp-3 text-[13px] leading-relaxed text-[var(--fh-text-secondary)]">
                    <HighlightText text={cleanNewsSnippet(news.content)} highlight={searchQuery} />
                  </p>

                  {news.stock_codes && news.stock_codes.length > 0 && (
                    <div className="mt-3 flex flex-wrap items-center gap-1.5">
                      {(expandedStocks.has(news.id)
                        ? news.stock_codes
                        : news.stock_codes.slice(0, 6)
                      ).map((code) => (
                        <button
                          key={code}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            navigate(`/stock/${code}`)
                          }}
                          className="font-mono-num inline-flex items-center gap-0.5 rounded border border-[var(--fh-border)] bg-[var(--fh-surface-muted)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--fh-text)] hover:border-[var(--fh-accent)] hover:text-[var(--fh-accent)]"
                        >
                          <span>{code}</span>
                          <ArrowUpRight className="h-3 w-3 opacity-60" />
                        </button>
                      ))}
                      {news.stock_codes.length > 6 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            onToggleStockExpand(news.id)
                          }}
                          className="inline-flex items-center gap-0.5 px-1 text-[11px] font-medium text-[var(--fh-accent)] hover:underline"
                        >
                          {expandedStocks.has(news.id) ? (
                            <>
                              <ChevronUp className="h-3 w-3" />
                              {t.news.collapse}
                            </>
                          ) : (
                            <>
                              <ChevronDown className="h-3 w-3" />+{news.stock_codes.length - 6}
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between border-t border-[var(--fh-border)] px-5 py-2.5">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      onOpenDrawer(news.id)
                    }}
                    className="text-xs font-medium text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)]"
                  >
                    {zh ? '查看正文' : 'Read'}
                  </button>
                  <QuietAnalyzeButton
                    analyzed={news.sentiment_score !== null}
                    loading={analyzingNewsId === news.id}
                    zh={zh}
                    onClick={(e) => {
                      e.stopPropagation()
                      onAnalyze(news.id)
                    }}
                  />
                </div>
              </article>
            )
          })}
        </div>
      )}
    </div>
  )
}

/* ============================================================================
 * MODE 4: QUANT SIGNAL MATRIX (High-Density Institutional Terminal Table)
 * ============================================================================ */
export function NewsTableView({
  items,
  selectedNewsIds,
  onCardClick,
  onCheckboxClick,
  analyzingNewsId,
  onAnalyze,
  searchQuery,
  zh,
}: SharedViewProps) {
  const navigate = useNavigate()

  return (
    <div className="mx-auto max-w-[1440px]">
      <div className="fh-panel overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-[var(--fh-border)] bg-[var(--fh-surface-muted)]/70 text-[11px] font-semibold text-[var(--fh-text-secondary)]">
                <th className="w-10 px-4 py-2.5" />
                <th className="w-20 px-3 py-2.5">{zh ? '时间' : 'Time'}</th>
                <th className="w-24 px-3 py-2.5">{zh ? '信号' : 'Signal'}</th>
                <th className="w-28 px-3 py-2.5">{zh ? '来源' : 'Source'}</th>
                <th className="px-3 py-2.5">{zh ? '标题与摘要' : 'Headline & Summary'}</th>
                <th className="w-36 px-3 py-2.5">{zh ? '关联标的' : 'Tickers'}</th>
                <th className="w-24 px-4 py-2.5 text-right">{zh ? '操作' : 'Action'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--fh-border)] text-xs">
              {items.map((news) => {
                const isSelected = selectedNewsIds.has(news.id)
                const snippet = cleanNewsSnippet(news.content)

                return (
                  <tr
                    key={news.id}
                    onClick={(e) => onCardClick(news, e)}
                    className={cn(
                      'group cursor-pointer transition-colors hover:bg-[var(--fh-surface-hover)]',
                      isSelected && 'bg-[var(--fh-accent-soft)]/50'
                    )}
                  >
                    <td className="px-4 py-2.5 align-middle">
                      <SelectBox
                        checked={isSelected}
                        onClick={(e) => {
                          e.stopPropagation()
                          onCheckboxClick(news, e)
                        }}
                      />
                    </td>
                    <td className="font-mono-num whitespace-nowrap px-3 py-2.5 align-middle text-[var(--fh-text-secondary)]">
                      {formatClockTime(news.publish_time || news.created_at)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 align-middle">
                      <SentimentPill score={news.sentiment_score} zh={zh} />
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 align-middle font-medium text-[var(--fh-text)]">
                      {getSourceDisplayName(news.source, zh)}
                    </td>
                    <td className="max-w-[560px] px-3 py-2.5 align-middle">
                      <div className="truncate text-[13px] font-medium text-[var(--fh-text)] transition-colors group-hover:text-[var(--fh-accent)]">
                        <HighlightText text={news.title} highlight={searchQuery} />
                      </div>
                      {snippet && (
                        <div className="mt-0.5 truncate text-[11.5px] text-[var(--fh-text-secondary)]">
                          <HighlightText text={snippet} highlight={searchQuery} />
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 align-middle">
                      {news.stock_codes && news.stock_codes.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {news.stock_codes.slice(0, 2).map((code) => (
                            <button
                              key={code}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                navigate(`/stock/${code}`)
                              }}
                              className="font-mono-num rounded border border-[var(--fh-border)] bg-[var(--fh-surface-muted)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--fh-text)] hover:border-[var(--fh-accent)] hover:text-[var(--fh-accent)]"
                            >
                              {code}
                            </button>
                          ))}
                          {news.stock_codes.length > 2 && (
                            <span className="font-mono-num self-center text-[10.5px] text-[var(--fh-text-secondary)]">
                              +{news.stock_codes.length - 2}
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-[var(--fh-text-secondary)]/45">—</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right align-middle">
                      <QuietAnalyzeButton
                        analyzed={news.sentiment_score !== null}
                        loading={analyzingNewsId === news.id}
                        zh={zh}
                        onClick={(e) => {
                          e.stopPropagation()
                          onAnalyze(news.id)
                        }}
                      />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
