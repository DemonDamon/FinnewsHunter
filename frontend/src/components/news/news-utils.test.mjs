// Run from frontend: node --test src/components/news/news-utils.test.mjs
import assert from 'node:assert/strict'
import test from 'node:test'
import * as news from './news-utils.ts'

test('polling queues unseen IDs without displacing the last row or counting edits', () => {
  const reading = [{ id: 3 }, { id: 2 }, { id: 1 }]
  const latest = [{ id: 4 }, { id: 3, sentiment_score: 0.8 }, { id: 2 }]
  const update = news.feedUpdate(reading, latest)
  assert.deepEqual(update.items, [latest[1], latest[2], reading[2]])
  assert.deepEqual(update.pending, [latest[0]])
  assert.deepEqual(news.feedUpdate(latest, latest), { items: latest, pending: [] })
})

test('first load, empty feed and deletions never leave phantom rows or notifications', () => {
  const first = [{ id: 1 }]
  assert.deepEqual(news.feedUpdate([], first), { items: first, pending: [] })
  assert.deepEqual(news.feedUpdate(first, []), { items: [], pending: [] })
  const refill = [{ id: 2 }, { id: 1 }]
  assert.deepEqual(news.feedUpdate([{ id: 3 }, { id: 2 }], refill), { items: refill, pending: [] })
})

test('search matches the current query, normalized ticker and translated source', () => {
  const item = { title: '消费板块', content: '业绩预告', stock_codes: ['SH600519'], source: 'sina', sentiment_score: 0.2 }
  const matches = (query, filter = 'all', ticker = null) => news.matchesNews(item, query, filter, ticker, false)
  assert.equal(matches('消费'), true)
  assert.equal(matches('业绩'), true)
  assert.equal(matches('银行'), false)
  assert.equal(matches('sh600519', 'positive', 'SH600519'), true)
  assert.equal(matches('sina', 'negative'), false)
  assert.equal(matches('sina'), true)
  assert.equal(matches('', 'all', 'SZ000001'), false)
})

test('daily quote uses the two latest valid sessions, never fabricated prices', () => {
  const last = { date: '2026-12-11', timestamp: 3, close: 11 }
  const previous = { date: '2026-12-10', timestamp: 2, close: 10 }
  const quote = news.dailyPreview([last, previous, { timestamp: 4, close: NaN }])
  assert.equal(quote.close, 11)
  assert.equal(quote.date, last.date)
  assert.equal(quote.change, 10)
  assert.equal(news.dailyPreview([last]).change, null)
  assert.equal(news.dailyPreview([{ timestamp: 1, close: 0 }]), null)
  assert.equal(news.dailyPreview([]), null)
})

test('restores valid filters and discards invalid persisted state', () => {
  const saved = { source: 'sina', filter: 'positive', ticker: 'SH600519', query: '消费', activeId: 5 }
  assert.deepEqual(news.readNewsPreferences(JSON.stringify(saved)), saved)
  const defaults = { source: 'all', filter: 'all', ticker: null, query: '', activeId: null }
  assert.deepEqual(news.readNewsPreferences('{'), defaults)
  assert.deepEqual(news.readNewsPreferences('{"source":"oops","filter":"x","query":123,"ticker":true,"activeId":-1}'), defaults)
})
