import type { ReactNode } from 'react'
import * as Tooltip from '@radix-ui/react-tooltip'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { ArrowUpRight } from 'lucide-react'
import { stockApi } from '@/lib/api-client'
import { dailyPreview } from './news-utils'

interface QuoteProps {
  code: string
  zh: boolean
}

// Mounted only for an open tooltip or an explicitly selected stock in the reader.
export function DailyQuote({ code, zh }: QuoteProps) {
  const { data, isLoading, isError, isPaused } = useQuery({
    queryKey: ['kline', 'news-preview', code],
    queryFn: () => stockApi.getKLineData(code, 'daily', 30, 'qfq'),
    staleTime: 300_000,
    retry: false,
  })
  const quote = !isError && !isPaused && Array.isArray(data) ? dailyPreview(data) : null
  if (!quote) {
    return (
      <span className="text-xs text-[var(--fh-text-secondary)]">
        {code} · {isLoading ? (zh ? '加载中…' : 'Loading…') : (zh ? '暂无行情' : 'No quote available')}
      </span>
    )
  }

  const { prices, close, change, date } = quote
  const max = Math.max(...prices)
  const range = max - Math.min(...prices)
  const color = change ? (change > 0 ? 'var(--fh-up)' : 'var(--fh-down)') : 'var(--fh-text-secondary)'
  return (
    <div className="space-y-2 text-xs text-[var(--fh-text)]">
      <div className="font-mono-num flex items-baseline justify-between gap-3">
        <strong>{code}</strong>
        <span>{close.toFixed(2)}</span>
        {change !== null && <span style={{ color }}>{change > 0 ? '+' : ''}{change.toFixed(2)}%</span>}
      </div>
      {prices.length > 1 && (
        <svg viewBox="0 0 200 42" className="h-11 w-full" preserveAspectRatio="none" aria-hidden="true">
          <polyline
            fill="none" stroke={color} strokeWidth="1.5" vectorEffect="non-scaling-stroke"
            points={prices.map((price, i) =>
              `${200 * i / (prices.length - 1)},${range ? 2 + (max - price) * 38 / range : 21}`
            ).join(' ')}
          />
        </svg>
      )}
      <div className="text-[11px] text-[var(--fh-text-secondary)]">
        {date} · {zh ? '日线 · 前复权' : 'Daily · Adjusted'}
      </div>
    </div>
  )
}

interface NewsTickerProps extends QuoteProps {
  onSelect?: (code: string) => void
  selected?: boolean
  className?: string
  children?: ReactNode
}

export default function NewsTicker({ code, zh, onSelect, selected, className, children }: NewsTickerProps) {
  const navigate = useNavigate()
  return (
    <Tooltip.Root>
      <Tooltip.Trigger
        type="button"
        aria-pressed={selected}
        className={className ?? 'fh-news-ticker font-mono-num'}
        onClick={event => {
          event.stopPropagation()
          if (onSelect) onSelect(code)
          else navigate(`/stock/${encodeURIComponent(code)}`)
        }}
      >
        {children ?? <>{code}{!onSelect && <ArrowUpRight size={11} aria-hidden />}</>}
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content sideOffset={7} collisionPadding={10} className="fh-panel z-[60] w-60 p-3 shadow-md">
          <DailyQuote code={code} zh={zh} />
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  )
}
