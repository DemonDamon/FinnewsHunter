import type { KLineDataPoint, News } from '@/types/api'

export type NewsViewMode = 'wire' | 'split' | 'editorial' | 'table'

export const VIEW_MODE_STORAGE_KEY = 'fh.news.viewMode'
export const NEWS_PREFERENCES_KEY = 'fh.news.preferences'
export type FilterType = 'all' | 'pending' | 'positive' | 'negative' | 'neutral'

interface NewsPreferences {
  source: string
  filter: FilterType
  ticker: string | null
  query: string
  activeId: number | null
}

export function readNewsPreferences(raw: string | null): NewsPreferences {
  const defaults: NewsPreferences = { source: 'all', filter: 'all', ticker: null, query: '', activeId: null }
  if (!raw) return defaults
  try {
    const saved = JSON.parse(raw)
    return {
      source: NEWS_SOURCES.some(s => s.key === saved.source) ? saved.source : 'all',
      filter: ['pending', 'positive', 'negative', 'neutral'].includes(saved.filter) ? saved.filter : 'all',
      ticker: typeof saved.ticker === 'string' && saved.ticker ? saved.ticker : null,
      query: typeof saved.query === 'string' ? saved.query : '',
      activeId: Number.isSafeInteger(saved.activeId) && saved.activeId > 0 ? saved.activeId : null,
    }
  } catch {
    return defaults
  }
}

export function matchesNews(news: News, query: string, filter: FilterType, ticker: string | null, zh: boolean) {
  if (filter !== 'all' && getSentimentMeta(news.sentiment_score, zh).kind !== filter) return false
  if (ticker && !news.stock_codes?.includes(ticker)) return false
  return !query || news.title.toLowerCase().includes(query) ||
    news.content?.toLowerCase().includes(query) ||
    news.stock_codes?.some(code => code.toLowerCase().includes(query)) ||
    getSourceDisplayName(news.source, zh).toLowerCase().includes(query)
}

// Keep the original order and tail even when fresh stories push rows out of the API window.
export function feedUpdate(reading: News[], latest: News[]) {
  if (!reading.length || reading === latest) return { items: latest, pending: [] }
  const seen = new Set(reading.map(item => item.id))
  // Rows appended after the last overlapping story are older backfills, e.g. after deletion.
  const lastOverlap = latest.reduce((pos, item, i) => seen.has(item.id) ? i : pos, -1)
  const pending = latest.filter((item, i) => (lastOverlap < 0 || i < lastOverlap) && !seen.has(item.id))
  if (!pending.length) return { items: latest, pending }
  const updates = new Map(latest.map(item => [item.id, item]))
  return { items: reading.map(item => updates.get(item.id) ?? item), pending }
}

export function dailyPreview(data: KLineDataPoint[]) {
  const sessions = data
    .filter(point => Number.isFinite(point?.timestamp) && Number.isFinite(point.close) && point.close > 0 && point.date)
    .sort((a, b) => a.timestamp - b.timestamp)
  const last = sessions[sessions.length - 1]
  if (!last) return null
  const previous = sessions[sessions.length - 2]
  const change = previous ? ((last.close - previous.close) * 100) / previous.close : null
  return { close: last.close, date: last.date, change, prices: sessions.map(point => point.close) }
}

export const NEWS_SOURCES = [
  { key: 'all', nameZh: '全部来源', nameEn: 'All' },
  { key: 'sina', nameZh: '新浪财经', nameEn: 'Sina' },
  { key: 'tencent', nameZh: '腾讯财经', nameEn: 'Tencent' },
  { key: 'jwview', nameZh: '金融界', nameEn: 'JRJ' },
  { key: 'eeo', nameZh: '经济观察网', nameEn: 'EEO' },
  { key: 'caijing', nameZh: '财经网', nameEn: 'Caijing' },
  { key: 'jingji21', nameZh: '21经济网', nameEn: '21Jingji' },
  { key: 'nbd', nameZh: '每日经济新闻', nameEn: 'NBD' },
  { key: 'yicai', nameZh: '第一财经', nameEn: 'Yicai' },
  { key: '163', nameZh: '网易财经', nameEn: '163' },
  { key: 'eastmoney', nameZh: '东方财富', nameEn: 'Eastmoney' },
] as const

const SOURCE_NAME_TO_KEY: Record<string, string> = {
  全部来源: 'all',
  新浪财经: 'sina',
  腾讯财经: 'tencent',
  金融界: 'jwview',
  经济观察网: 'eeo',
  财经网: 'caijing',
  '21经济网': 'jingji21',
  每日经济新闻: 'nbd',
  第一财经: 'yicai',
  网易财经: '163',
  东方财富: 'eastmoney',
  东方财富网: 'eastmoney',
  同花顺财经: 'tonghuashun',
  证券时报: 'securities_times',
  证券之星: 'stockstar',
  中金在线: 'cnfol',
  澎湃新闻: 'thepaper',
  证券时报网: 'securities_times_online',
  北京商报: 'bbtnews',
  卡车之家: 'truckhome',
  sogou: 'sogou',
}

const EXTENDED_NEWS_SOURCES: Record<string, { nameZh: string; nameEn: string }> = {
  tonghuashun: { nameZh: '同花顺财经', nameEn: 'Tonghuashun' },
  securities_times: { nameZh: '证券时报', nameEn: 'Securities Times' },
  stockstar: { nameZh: '证券之星', nameEn: 'Stockstar' },
  cnfol: { nameZh: '中金在线', nameEn: 'CNFOL' },
  thepaper: { nameZh: '澎湃新闻', nameEn: 'The Paper' },
  securities_times_online: { nameZh: '证券时报网', nameEn: 'STCN' },
  bbtnews: { nameZh: '北京商报', nameEn: 'BBT' },
  truckhome: { nameZh: '卡车之家', nameEn: 'Truck Home' },
  sogou: { nameZh: '搜狗', nameEn: 'Sogou' },
}

export function getSourceDisplayName(sourceValue: string, zh: boolean): string {
  const sourceByKey = NEWS_SOURCES.find((s) => s.key === sourceValue)
  if (sourceByKey) return zh ? sourceByKey.nameZh : sourceByKey.nameEn

  const mappedKey = SOURCE_NAME_TO_KEY[sourceValue]
  if (mappedKey) {
    const source = NEWS_SOURCES.find((s) => s.key === mappedKey)
    if (source) return zh ? source.nameZh : source.nameEn
    const extended = EXTENDED_NEWS_SOURCES[mappedKey]
    if (extended) return zh ? extended.nameZh : extended.nameEn
  }

  const extendedDirect = EXTENDED_NEWS_SOURCES[sourceValue]
  if (extendedDirect) return zh ? extendedDirect.nameZh : extendedDirect.nameEn

  return sourceValue
}

/**
 * Strip repetitive Chinese financial portal crawler boilerplate from list snippets
 * so users immediately read real financial substance.
 */
export function cleanNewsSnippet(raw: string): string {
  if (!raw) return ''
  let text = raw
    .replace(/\r?\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  // Strip Sina Finance boilerplate ad prefix (tolerates spaces/newlines around punctuation)
  text = text.replace(
    /^炒股就看\s*金麒麟分析师研报\s*[，,]\s*权威\s*[，,]\s*专业\s*[，,]\s*及时\s*[，,]\s*全面\s*[，,]\s*助您挖掘潜力主题机会\s*[！!。.\s]*/g,
    ''
  )

  // Strip EEO boilerplate popup prefix
  text = text.replace(
    /^点击报名按钮进行报名[，,]\s*不报名可关闭\s*(?:经济观察报关注\s*\d{4}-\d{2}-\d{2}\s*\d{2}:\d{2}\s*)?/g,
    ''
  )

  // Strip NBD breadcrumb + byline header: "每经网首页>要闻> 正文 2026-12-09 01:03:41 每经记者｜... 每经编辑｜..."
  text = text.replace(
    /^每经网首页\s*>\s*[^>\s]+\s*>\s*正文\s*(?:每日经济新闻)?\s*\d{4}-\d{2}-\d{2}\s*\d{2}:\d{2}:\d{2}\s*/g,
    ''
  )
  text = text.replace(
    /^(?:(?:每经记者|记者|作者|每经编辑|编辑|校对)\s*[｜|：:]\s*[^\s]{1,20}\s*|(?:[^\s]{2,5}\s+){0,2}(?:每经编辑|编辑|校对)\s*[｜|：:]\s*[^\s]{1,20}\s*)+/g,
    ''
  )
  text = text.replace(/^[^\s]{1,8}校对\s*[｜|]\s*[^\s]{1,8}\s*/g, '')

  // Strip generic source prefix brackets at very start if followed by duplicate spacing
  text = text.replace(/^(?:每经AI快讯|财联社\d+月\d+日电)[，,：:\s]*/, '')

  return text.trim() || raw.trim()
}

export function formatClockTime(dateStr: string | null | undefined): string {
  if (!dateStr) return '--:--'
  const d = new Date(dateStr)
  if (Number.isNaN(d.getTime())) return '--:--'
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  return `${hh}:${mm}`
}

export function formatFullDateTime(dateStr: string | null | undefined): string {
  if (!dateStr) return '--'
  const d = new Date(dateStr)
  if (Number.isNaN(d.getTime())) return '--'
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  return `${y}-${m}-${day} ${hh}:${mm}`
}

export function getDateGroupKey(dateStr: string | null | undefined): string {
  if (!dateStr) return 'unknown'
  const d = new Date(dateStr)
  if (Number.isNaN(d.getTime())) return 'unknown'
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function formatDateGroupLabel(groupKey: string, zh: boolean): string {
  if (groupKey === 'unknown') return zh ? '近期电报' : 'Recent'
  const [y, m, d] = groupKey.split('-').map(Number)
  const target = new Date(y, (m || 1) - 1, d || 1)
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const diffDays = Math.round((today.getTime() - target.getTime()) / 86400000)

  const weekdayZh = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][target.getDay()]
  const datePartZh = `${m}月${d}日 · ${weekdayZh}`
  const datePartEn = target.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    weekday: 'short',
  })

  if (diffDays === 0) return zh ? `今天 · ${datePartZh}` : `Today · ${datePartEn}`
  if (diffDays === 1) return zh ? `昨天 · ${datePartZh}` : `Yesterday · ${datePartEn}`
  return zh ? `${y}年${datePartZh}` : `${datePartEn}, ${y}`
}

export interface SentimentMeta {
  kind: 'positive' | 'negative' | 'neutral' | 'pending'
  label: string
  shortScore: string
  color: string
  softBg: string
}

export function getSentimentMeta(score: number | null, zh: boolean): SentimentMeta {
  if (score === null || score === undefined) {
    return {
      kind: 'pending',
      label: zh ? '待研判' : 'Pending',
      shortScore: '--',
      color: 'var(--fh-text-secondary)',
      softBg: 'var(--fh-surface-muted)',
    }
  }
  if (score > 0.1) {
    return {
      kind: 'positive',
      label: zh ? '利好' : 'Bullish',
      shortScore: `+${score.toFixed(2)}`,
      color: 'var(--fh-up)',
      softBg: 'var(--fh-up-soft)',
    }
  }
  if (score < -0.1) {
    return {
      kind: 'negative',
      label: zh ? '利空' : 'Bearish',
      shortScore: score.toFixed(2),
      color: 'var(--fh-down)',
      softBg: 'var(--fh-down-soft)',
    }
  }
  return {
    kind: 'neutral',
    label: zh ? '中性' : 'Neutral',
    shortScore: score.toFixed(2),
    color: 'var(--fh-text-secondary)',
    softBg: 'var(--fh-surface-muted)',
  }
}

export function extractTopTickers(items: News[], limit = 10): Array<{ code: string; count: number }> {
  const counts = new Map<string, number>()
  for (const item of items) {
    if (!item.stock_codes) continue
    for (const code of item.stock_codes) {
      if (!code) continue
      counts.set(code, (counts.get(code) || 0) + 1)
    }
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([code, count]) => ({ code, count }))
}
