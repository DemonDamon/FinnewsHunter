import { BarChart3, LineChart, Newspaper, Sparkles } from 'lucide-react'
import {
  followupLabel,
  followupPrompt,
  type FollowupAction,
} from '@/components/meta-agent/followups'

export function FollowupBar({
  actions,
  zh,
  disabled,
  currentPath,
  onOpenStock,
  onPrompt,
}: {
  actions: FollowupAction[]
  zh: boolean
  disabled: boolean
  currentPath: string
  onOpenStock: (code: string) => void
  onPrompt: (text: string) => void
}) {
  const opens = actions.filter(action => action.kind === 'open_stock')
  const prompts = actions.filter(action => action.kind === 'prompt')
  if (opens.length === 0 && prompts.length === 0) return null
  return (
    <div className="mt-2 w-full max-w-[420px]">
      <div className="mb-1.5 text-[11px] text-[var(--fh-text-secondary)]">
        {prompts.length > 0 ? (zh ? '可以接着做' : 'Next steps') : zh ? '打开分析页' : 'Open analysis'}
      </div>
      <div className="flex flex-col gap-1.5">
        {opens.map(action => (
          <button
            key={`${action.id}-${action.code}`}
            type="button"
            onClick={() => onOpenStock(action.code)}
            className="flex w-full items-center gap-2 rounded-lg border border-[var(--fh-accent-border)] bg-[var(--fh-accent-soft)] px-3 py-2 text-left text-[13px] font-medium text-[var(--fh-accent)] transition-opacity hover:opacity-90"
          >
            <LineChart className="h-3.5 w-3.5 shrink-0" />
            <span className="min-w-0 flex-1 truncate">{followupLabel(action, zh, currentPath)}</span>
          </button>
        ))}
        {prompts.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {prompts.map(action => (
              <button
                key={`${action.id}-${action.code}`}
                type="button"
                disabled={disabled}
                onClick={() => onPrompt(followupPrompt(action, zh))}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--fh-border)] bg-[var(--fh-surface)] px-3 py-1 text-[12px] text-[var(--fh-text)] transition-colors hover:border-[var(--fh-accent)] hover:text-[var(--fh-accent)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                {action.id === 'crawl_news' ? (
                  <Newspaper className="h-3 w-3" />
                ) : action.id === 'analyze_sentiment' ? (
                  <Sparkles className="h-3 w-3" />
                ) : (
                  <BarChart3 className="h-3 w-3" />
                )}
                {followupLabel(action, zh, currentPath)}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
