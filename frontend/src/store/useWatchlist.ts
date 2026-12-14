import { create } from 'zustand'

export type WatchStock = { full_code: string; name: string }
const key = 'fh.watchlist.v1'

function loadStocks(): WatchStock[] {
  try {
    const items: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(items) ? items.filter(item =>
      typeof item?.name === 'string' && /^(SH|SZ|BJ)\d{6}$/.test(item.full_code)
    ) : []
  } catch {
    return []
  }
}

export const useWatchlist = create<{
  stocks: WatchStock[]
  toggle: (stock: WatchStock) => void
}>(set => ({
  stocks: loadStocks(),
  toggle: ({ full_code, name }) => set(({ stocks }) => {
    const next = stocks.some(item => item.full_code === full_code)
      ? stocks.filter(item => item.full_code !== full_code)
      : [{ full_code, name }, ...stocks]
    try { localStorage.setItem(key, JSON.stringify(next)) } catch { /* session only */ }
    return { stocks: next }
  }),
}))
