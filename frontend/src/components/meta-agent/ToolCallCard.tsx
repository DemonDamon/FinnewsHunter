import { CheckCircle2, Loader2, XCircle } from 'lucide-react'
import { cn } from '@/lib/utils'

export interface ToolCallView {
  id: string
  name: string
  arguments?: Record<string, unknown>
  level?: string
  status: 'running' | 'done' | 'error'
  summary?: string
}

const TOOL_LABELS_ZH: Record<string, string> = {
  resolve_stock: '解析股票',
  get_stock_overview: '查个股概览',
  count_stock_news: '数个股新闻',
  list_stock_news: '查相关新闻',
  get_sentiment_trend: '查情感趋势',
  search_news: '搜新闻',
  get_news_detail: '看新闻详情',
  get_realtime_quote: '查实时行情',
  get_targeted_crawl_status: '查爬取进度',
  trigger_targeted_crawl: '触发定向爬取',
  trigger_realtime_crawl: '触发实时刷新',
  analyze_news_sentiment: '分析新闻情感',
  batch_analyze_stock_news: '批量分析情感',
  start_quick_analysis: '个股快速分析',
}

export function toolLabelZh(name: string): string {
  return TOOL_LABELS_ZH[name] ?? name
}

function stringifyArgValue(value: unknown): string {
  if (value !== null && typeof value === 'object') {
    return JSON.stringify(value).slice(0, 60)
  }
  return String(value)
}

function paramSummary(args: Record<string, unknown> | undefined, zh: boolean): string {
  if (!args) return ''
  const parts: string[] = []
  const stockCode = args.stock_code ?? args.stockCode
  if (stockCode != null) parts.push(stringifyArgValue(stockCode))
  if (args.keyword != null) parts.push(stringifyArgValue(args.keyword))
  if (args.news_id != null) parts.push(stringifyArgValue(args.news_id))
  if (args.days != null) {
    parts.push(zh ? `近${stringifyArgValue(args.days)}天` : `last ${stringifyArgValue(args.days)} days`)
  }
  if (args.limit != null) parts.push(stringifyArgValue(args.limit))
  return parts.join(' · ')
}

export function ToolCallCard({ call, zh }: { call: ToolCallView; zh: boolean }) {
  const label = zh ? (TOOL_LABELS_ZH[call.name] ?? call.name) : call.name
  const params = paramSummary(call.arguments, zh)
  return (
    <div className="w-full max-w-[340px] rounded-lg border border-[var(--fh-border)] bg-[var(--fh-surface-muted)] px-2 py-1.5 text-[11px] text-[var(--fh-text-secondary)]">
      <div className="flex min-w-0 items-center gap-1.5">
        {call.status === 'running' ? (
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
        ) : call.status === 'done' ? (
          <CheckCircle2 className={cn('h-3.5 w-3.5 shrink-0 text-emerald-500')} />
        ) : (
          <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-600" />
        )}
        <span className="shrink-0 font-medium text-[var(--fh-text)]">{label}</span>
        {params && <span className="min-w-0 truncate">{params}</span>}
      </div>
      {call.summary && (
        <p className="mt-0.5 truncate pl-5" title={call.summary}>
          {call.summary}
        </p>
      )}
    </div>
  )
}
