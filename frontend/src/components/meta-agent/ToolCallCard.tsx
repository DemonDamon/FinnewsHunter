import { useState } from 'react'
import { ChevronRight, Loader2, XCircle } from 'lucide-react'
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
    return JSON.stringify(value).slice(0, 80)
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

function expandBody(call: ToolCallView, zh: boolean, live: boolean): string | null {
  if (call.summary && call.summary.trim()) return call.summary.trim()
  if (call.status === 'running' && !live) return zh ? '未完成' : 'Incomplete'
  if (!call.arguments) return null
  const entries = Object.entries(call.arguments)
  if (entries.length === 0) return null
  return entries.map(([key, value]) => `${key}: ${stringifyArgValue(value)}`).join('\n')
}

export function formatElapsed(ms: number): string {
  const safe = Math.max(0, ms)
  const totalSeconds = Math.round(safe / 1000)
  if (totalSeconds < 60) {
    if (safe < 10000) {
      const tenths = Math.round(safe / 100) / 10
      return `${tenths.toFixed(1)}s`
    }
    return `${totalSeconds}s`
  }
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}m${seconds}s`
}

const rowClass =
  'group flex w-full min-w-0 items-center gap-1.5 rounded-md px-1.5 py-0.5 text-left text-[12px] text-[var(--fh-text-secondary)] transition-colors hover:bg-[var(--fh-surface-hover)] hover:text-[var(--fh-text)] focus:outline-none'

export function ToolCallCard({
  call,
  zh,
  live = false,
}: {
  call: ToolCallView
  zh: boolean
  live?: boolean
}) {
  const [open, setOpen] = useState(false)
  const label = zh ? (TOOL_LABELS_ZH[call.name] ?? call.name) : call.name
  const params = paramSummary(call.arguments, zh)
  const body = expandBody(call, zh, live)
  const spinning = call.status === 'running' && live

  const content = (
    <>
      {spinning ? <Loader2 className="h-3 w-3 shrink-0 animate-spin" /> : null}
      {call.status === 'error' ? <XCircle className="h-3 w-3 shrink-0 text-rose-500" /> : null}
      <span className="shrink-0">{label}</span>
      {params ? <span className="min-w-0 truncate">{params}</span> : null}
      {body ? (
        <ChevronRight
          className={cn(
            'h-3 w-3 shrink-0 opacity-0 transition-transform group-hover:opacity-80',
            open && 'rotate-90 opacity-80',
          )}
        />
      ) : null}
    </>
  )

  if (!body) {
    return <div className={rowClass}>{content}</div>
  }

  return (
    <div className="w-full min-w-0">
      <button
        type="button"
        className={rowClass}
        aria-expanded={open}
        onClick={() => setOpen(value => !value)}
      >
        {content}
      </button>
      {open ? (
        <div className="mb-0.5 ml-2 border-l border-[var(--fh-border-strong)] py-0.5 pl-2.5">
          <p className="whitespace-pre-wrap break-words text-[12px] leading-relaxed text-[var(--fh-text-secondary)]">
            {body}
          </p>
        </div>
      ) : null}
    </div>
  )
}

export function ToolTrace({
  calls,
  durationMs,
  zh,
}: {
  calls: ToolCallView[]
  durationMs?: number
  zh: boolean
}) {
  const [open, setOpen] = useState(false)
  const failed = calls.filter(call => call.status === 'error').length
  const unfinished = calls.filter(call => call.status === 'running').length
  const settled = durationMs != null && unfinished === 0
  const head = settled ? (zh ? '已完成' : 'Done') : zh ? '已结束' : 'Stopped'
  const time = durationMs != null ? formatElapsed(durationMs) : ''
  const fail = failed > 0 ? (zh ? `${failed} 项未成功` : `${failed} failed`) : ''

  return (
    <div className="w-full min-w-0">
      <button
        type="button"
        onClick={() => setOpen(value => !value)}
        aria-expanded={open}
        className="group inline-flex max-w-full items-center gap-1 rounded-md px-1.5 py-0.5 text-left text-[12px] text-[var(--fh-text-secondary)] transition-colors hover:bg-[var(--fh-surface-hover)] hover:text-[var(--fh-text)] focus:outline-none"
      >
        <span className="truncate">
          {head}
          {time ? ` ${time}` : ''}
          {fail ? ` · ${fail}` : ''}
        </span>
        <ChevronRight
          className={cn('h-3 w-3 shrink-0 opacity-60 transition-transform group-hover:opacity-100', open && 'rotate-90')}
        />
      </button>
      {open ? (
        <div className="mt-0.5 flex flex-col">
          {calls.map(call => (
            <ToolCallCard key={call.id} call={call} zh={zh} live={false} />
          ))}
        </div>
      ) : null}
    </div>
  )
}
