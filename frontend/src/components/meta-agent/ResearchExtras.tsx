import { useState } from 'react'
import { ArrowUpRight, ChevronDown, LineChart } from 'lucide-react'
import { DailyQuote } from '@/components/news/NewsTicker'
import { FollowupBar } from './FollowupBar'
import type { FollowupAction } from './followups'
import type { ToolCallView } from './ToolCallCard'
import { newsEvidence, quoteCode, researchActions, spotSnapshot, type NewsEvidence } from './research'

interface Props {
  calls: ToolCallView[]
  followups?: FollowupAction[]
  createdAt: Date
  latest: boolean
  zh: boolean
  disabled: boolean
  currentPath: string
  onOpenStock: (code: string) => void
  onPrompt: (text: string) => void
  onEvidence: (source: NewsEvidence) => void
}

export function ResearchExtras({
  calls, followups, createdAt, latest, zh, disabled, currentPath, onOpenStock, onPrompt, onEvidence,
}: Props) {
  const [expanded, setExpanded] = useState(false)
  const actions = researchActions(followups, calls)
  const code = quoteCode(actions)
  const spot = code && spotSnapshot(calls, code)
  const sources = calls.flatMap(call => {
    const source = newsEvidence(call)
    return source ? [source] : []
  })
  if (!actions.length && !sources.length) return null
  const showResearch = latest || expanded

  return (
    <div className="mt-2 w-full space-y-2">
      {sources.length > 0 && (
        <div className="space-y-1.5">
          {sources.map((source, index) => (
            <button
              key={index}
              type="button"
              onClick={() => onEvidence(source)}
              className="flex w-full items-center gap-2 rounded-lg bg-[var(--fh-accent-soft)] px-3 py-2 text-left text-xs text-[var(--fh-accent)] hover:underline"
            >
              <span className="font-mono-num">{index + 1}</span>
              <span className="min-w-0 flex-1 truncate">
                {'newsId' in source
                  ? (zh ? '查看新闻详情' : 'Read article')
                  : (zh ? `重新搜索「${source.query}」` : `Search again: ${source.query}`)}
              </span>
              {'count' in source && (
                <span>{zh ? `本轮 ${source.count} 条` : `${source.count} in reply`}</span>
              )}
              <ArrowUpRight size={14} className="shrink-0" />
            </button>
          ))}
        </div>
      )}
      {!latest && actions.length > 0 && (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(value => !value)}
          className="flex items-center gap-1.5 text-xs text-[var(--fh-accent)]"
        >
          <LineChart size={14} />
          {code ? `${code} · ${zh ? '行情与追问' : 'Chart & next steps'}` : (zh ? '相关个股' : 'Related stocks')}
          <ChevronDown size={14} className={expanded ? 'rotate-180' : ''} />
        </button>
      )}
      {showResearch && code && (
        <div className="space-y-2 rounded-xl border border-[var(--fh-border)] bg-[var(--fh-surface)] p-3 text-xs">
          {spot && (
            <div className="flex flex-wrap items-baseline justify-between gap-1 border-b border-[var(--fh-border)] pb-2">
              <span className="text-[var(--fh-text-secondary)]">
                {zh ? '实时行情快照 · 提问于' : 'Spot snapshot · Asked'} {createdAt.toLocaleString(zh ? 'zh-CN' : 'en-US', {
                  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
                })}
              </span>
              <strong className="font-mono-num">{spot}</strong>
            </div>
          )}
          <div className="flex items-baseline justify-between gap-2">
            <strong className="min-w-0 truncate">{actions[0].name}</strong>
            <span className="shrink-0 text-[11px] text-[var(--fh-text-secondary)]">
              {zh ? '历史收盘价 · 非实时' : 'Daily closes · Not live'}
            </span>
          </div>
          <DailyQuote code={code} zh={zh} />
        </div>
      )}
      {showResearch && actions.length > 0 && (
        <FollowupBar
          actions={actions} zh={zh} disabled={disabled} currentPath={currentPath}
          onOpenStock={onOpenStock} onPrompt={onPrompt}
        />
      )}
    </div>
  )
}
