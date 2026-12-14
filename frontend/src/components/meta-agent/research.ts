import type { ToolCallView } from './ToolCallCard'
import {
  deriveStockFollowups,
  normalizeFollowupCode,
  sanitizeFollowups,
  type FollowupAction,
} from './followups.ts'

// An absent field is a legacy turn. An explicit but invalid payload must not
// silently enable a different set of actions when the session is restored.
export function readFollowups(raw: unknown): FollowupAction[] {
  const actions = sanitizeFollowups(raw) ?? []
  const seen = new Set<string>()
  return actions.filter(action => {
    const key = `${action.code}:${action.id}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function toolStock(call: ToolCallView) {
  const code = call.arguments?.stock_code ?? call.arguments?.stockCode
  return typeof code === 'string' ? normalizeFollowupCode(code) : null
}

export function researchActions(actions: FollowupAction[] | undefined, calls: ToolCallView[]) {
  if (actions !== undefined) return actions
  // Legacy messages have no structured candidates. Never guess from prose or
  // from whichever stock page happens to be open when history is restored.
  const completed = calls.filter(call => call.status === 'done' && toolStock(call))
  const codes = new Set(completed.map(toolStock))
  if (codes.size !== 1) return []
  return deriveStockFollowups(completed, '')
}

export function quoteCode(actions: FollowupAction[]) {
  const [first] = actions
  return first && actions.every(action => action.code === first.code) ? first.code : null
}

export function spotSnapshot(calls: ToolCallView[], code: string) {
  for (let i = calls.length - 1; i >= 0; i--) {
    const call = calls[i]
    if (call.name !== 'get_realtime_quote' || call.status !== 'done' || toolStock(call) !== code) continue
    const price = call.summary?.match(/^get_realtime_quote: price=(\d+(?:\.\d+)?)$/)?.[1]
    if (price && Number(price) > 0 && Number.isFinite(Number(price))) return price
  }
  return null
}

export type NewsEvidence = { newsId: number } | { query: string; count: number }

// tool_result contains summaries, not URLs or the items in a search result.
export function newsEvidence(call: ToolCallView): NewsEvidence | null {
  if (call.status !== 'done' || typeof call.summary !== 'string') return null
  if (call.name === 'get_news_detail' && call.summary === 'get_news_detail: found=True') {
    const id = call.arguments?.news_id
    return typeof id === 'number' && Number.isSafeInteger(id) && id > 0 ? { newsId: id } : null
  }
  const result = call.summary.match(/^(search_news|list_stock_news): ([1-9]\d*) items$/)
  if (!result || call.name !== result[1]) return null
  const keyword = call.arguments?.keyword
  const query = call.name === 'list_stock_news' ? toolStock(call) : typeof keyword === 'string' && keyword.trim()
  return query ? { query, count: Number(result[2]) } : null
}

export function appendSelection(draft: string, selection: string) {
  return draft && !draft.endsWith('\n') ? `${draft}\n${selection}` : draft + selection
}

export function shouldSubmit(event: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'isComposing' | 'keyCode'>) {
  return event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229
}

export function researchQuestions(path: string, code: string | null, zh: boolean) {
  if (code) {
    return zh
      ? [`${code} 近一周有哪些重要消息？`, `${code} 的价量变化与新闻情绪一致吗？`, `${code} 有哪些风险值得跟踪？`]
      : [`What moved ${code} this week?`, `Compare price, volume and sentiment for ${code}`, `What risks should I track for ${code}?`]
  }
  switch (path) {
    case '/news':
      return zh ? ['找出近期提到业绩预告的报道', '最近有哪些回购消息？'] : ['Find recent earnings previews', 'Find news about buybacks']
    case '/stock':
      return zh ? ['如何按公司简称查找股票？', '如何结合新闻和日线研究一只股票？'] : ['How do I look up a company?', 'How can I compare news and price?']
    case '/settings':
      return zh ? ['当前默认分析模型是什么？', '新闻自动刷新间隔是多少？'] : ['What is my default model?', 'How often does news refresh?']
    case '/tasks':
      return zh ? ['如何补充某只股票的历史新闻？', '如何查看定向采集进度？'] : ['How can I backfill stock news?', 'How do I check collection progress?']
    case '/agents':
      return zh ? ['多空分析如何交叉验证？', '当前默认的辩论模式是什么？'] : ['How can I cross-check bull and bear views?', 'What is my default debate mode?']
    case '/alpha-mining':
      return zh ? ['怎样验证新闻情绪因子？', '如何避免回测中的未来数据？'] : ['How can I validate a sentiment factor?', 'How do I avoid look-ahead bias?']
    default:
      return zh ? ['近期有哪些政策变动值得关注？', '梳理最近的行业消息，列出依据', '哪些市场传闻还需要核实？'] : ['What policy changes matter?', 'Summarize recent industry news with sources', 'Which market claims need checking?']
  }
}
