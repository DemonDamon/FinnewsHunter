export type FollowupId = 'open_kline' | 'crawl_news' | 'analyze_sentiment' | 'pull_kline'

export interface FollowupAction {
  id: FollowupId
  kind: 'open_stock' | 'prompt'
  code: string
  name: string
}

const FOLLOWUP_IDS: FollowupId[] = ['open_kline', 'crawl_news', 'analyze_sentiment', 'pull_kline']
const CODE_RE = /^(SH|SZ|BJ)[0-9]{6}$/

export function normalizeFollowupCode(raw: string): string | null {
  const normalized = raw.trim().toUpperCase()
  if (CODE_RE.test(normalized)) return normalized
  if (/^[0-9]{6}$/.test(normalized)) {
    return normalized.startsWith('6') ? `SH${normalized}` : `SZ${normalized}`
  }
  return null
}

export function sanitizeFollowups(raw: unknown): FollowupAction[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const actions: FollowupAction[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const record = item as Record<string, unknown>
    if (typeof record.id !== 'string' || !FOLLOWUP_IDS.includes(record.id as FollowupId)) continue
    const id = record.id as FollowupId
    const kind = id === 'open_kline' ? 'open_stock' : 'prompt'
    if (record.kind !== kind) continue
    if (typeof record.code !== 'string') continue
    const code = normalizeFollowupCode(record.code)
    if (!code) continue
    actions.push({
      id,
      kind,
      code,
      name: typeof record.name === 'string' ? record.name.trim() : '',
    })
  }
  return actions.length > 0 ? actions : undefined
}

function stockNameBeforeCode(text: string, code: string): string {
  const match = text.match(new RegExp(`([\\u4e00-\\u9fff]{2,24})[（(]\\s*${code}\\s*[）)]`))
  const raw = match?.[1] ?? ''
  if (!raw) return ''
  const cut = raw.match(/(?:是|为|叫|称)([\u4e00-\u9fff]{2,8})$/)
  if (cut?.[1]) return cut[1]
  return raw.length > 8 ? raw.slice(-8) : raw
}

export function deriveStockFollowups(
  calls: Array<{ arguments?: Record<string, unknown> }>,
  text: string,
): FollowupAction[] {
  let code = ''
  for (const call of calls) {
    const raw = call.arguments?.stock_code ?? call.arguments?.stockCode
    if (typeof raw !== 'string') continue
    const normalized = normalizeFollowupCode(raw)
    if (normalized) code = normalized
  }
  if (!code && calls.length > 0) {
    const mentioned = text.match(/\b((?:SH|SZ|BJ)[0-9]{6})\b/)
    if (mentioned?.[1]) code = mentioned[1]
  }
  if (!code) return []
  const name = stockNameBeforeCode(text, code)
  return [
    { id: 'open_kline', kind: 'open_stock', code, name },
    { id: 'crawl_news', kind: 'prompt', code, name },
    { id: 'analyze_sentiment', kind: 'prompt', code, name },
    { id: 'pull_kline', kind: 'prompt', code, name },
  ]
}

function subject(action: FollowupAction): string {
  return action.name || action.code
}

export function followupLabel(action: FollowupAction, zh: boolean, currentPath: string): string {
  if (action.id === 'open_kline') {
    const here = currentPath.toUpperCase() === `/STOCK/${action.code}`
    if (here) return zh ? '查看 K 线' : 'View K-line'
    const who = subject(action)
    return zh ? `打开${who} K 线与分析` : `Open ${who} chart`
  }
  if (action.id === 'crawl_news') return zh ? '继续爬取新闻' : 'Crawl more news'
  if (action.id === 'analyze_sentiment') return zh ? '分析未分析新闻情感' : 'Analyze sentiment'
  return zh ? '拉取价量并分析' : 'Pull price & volume'
}

export function followupPrompt(action: FollowupAction, zh: boolean): string {
  const who = action.name ? `${action.name}（${action.code}）` : action.code
  if (action.id === 'crawl_news') {
    return zh
      ? `请对${who}触发定向爬取，补充最近 30 天新闻。`
      : `Trigger a targeted crawl for ${who} to fetch news from the last 30 days.`
  }
  if (action.id === 'analyze_sentiment') {
    return zh
      ? `请批量分析${who}尚未做情感分析的新闻。`
      : `Batch-analyze unanalyzed news sentiment for ${who}.`
  }
  return zh
    ? `请先查询${who}近 60 日 K 线价量，再概括涨跌和量能，并给出简要分析。数字只能来自工具结果。`
    : `Look up the last 60 daily price and volume bars for ${who}, then summarize the move and volume. Use only figures from tool results.`
}
