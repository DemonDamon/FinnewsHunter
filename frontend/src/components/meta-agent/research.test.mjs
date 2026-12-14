// From frontend: node --test src/components/meta-agent/research.test.mjs
import assert from 'node:assert/strict'
import test from 'node:test'
import * as research from './research.ts'
import { followupPrompt } from './followups.ts'

const open = { id: 'open_kline', kind: 'open_stock', code: 'SZ000001', name: '平安银行' }
const call = (name, args, summary) => ({ id: 't0-0', name, arguments: args, summary, status: 'done' })
const stock = call('get_stock_overview', { stock_code: '600000' }, 'get_stock_overview: ok')

test('SSE and restored followups keep only valid unique actions in server order', () => {
  const prompt = { ...open, id: 'crawl_news', kind: 'prompt' }
  const received = research.readFollowups([
    null, { ...open, code: ' sz000001 ' }, { ...open, code: '000001' },
    { ...open, code: 'SZ000001/../../settings' }, { ...prompt, kind: 'open_stock' },
    { ...prompt, id: 'update_settings' }, prompt,
  ])
  const restored = research.readFollowups(JSON.parse(JSON.stringify(received)))
  assert.deepEqual(restored, [open, prompt])
  assert.deepEqual(research.researchActions(restored, [stock]), [open, prompt])
  assert.match(followupPrompt(restored[1], true), /平安银行（SZ000001）/)
  assert.deepEqual(research.researchActions(research.readFollowups({}), [stock]), [])
})

test('legacy stock calls can recover actions; failed, ambiguous or unrelated calls cannot invent a focus', () => {
  const actions = research.researchActions(undefined, [stock])
  assert.equal(actions[0].code, 'SH600000')
  assert.equal(actions[0].id, 'open_kline')
  assert.deepEqual(research.researchActions(undefined, [{ ...stock, status: 'error' }]), [])
  assert.deepEqual(research.researchActions(undefined, [call('search_news', { keyword: 'SH600000' })]), [])
  const candidates = [open, { ...open, code: 'SH600000', name: '浦发银行' }]
  assert.deepEqual(research.researchActions(candidates, [stock]), candidates)
  assert.equal(research.quoteCode(candidates), null)
  assert.equal(research.quoteCode(actions), 'SH600000')
})

test('news evidence uses positive exact hits only and keeps a fresh search distinct from the original', () => {
  const detail = call('get_news_detail', { news_id: 78 }, 'get_news_detail: found=True')
  assert.deepEqual(research.newsEvidence(detail), { newsId: 78 })
  assert.equal(research.newsEvidence({ ...detail, status: 'error' }), null)
  assert.equal(research.newsEvidence({ ...detail, summary: 'get_news_detail: found=False' }), null)
  assert.equal(research.newsEvidence({ ...detail, arguments: { news_id: -1 } }), null)
  assert.equal(research.newsEvidence(call('search_news', { keyword: '银行' }, 'search_news: 0 items')), null)
  assert.deepEqual(research.newsEvidence(call('search_news', { keyword: 'ETF & 股' }, 'search_news: 2 items')),
    { query: 'ETF & 股', count: 2 })
  assert.deepEqual(research.newsEvidence(call('list_stock_news', stock.arguments, 'list_stock_news: 3 items')),
    { query: 'SH600000', count: 3 })
  assert.equal(research.newsEvidence(call('other', { news_id: 100 }, 'https://example.com')), null)
})

test('a spot snapshot must come from a matching successful real-time quote, not a daily close', () => {
  const spot = call('get_realtime_quote', stock.arguments, 'get_realtime_quote: price=12.34')
  assert.equal(research.spotSnapshot([spot], 'SH600000'), '12.34')
  assert.equal(research.spotSnapshot([spot], 'SZ000001'), null)
  assert.equal(research.spotSnapshot([{ ...spot, status: 'error' }], 'SH600000'), null)
  assert.equal(research.spotSnapshot([{ ...spot, summary: 'get_realtime_quote: no quote' }], 'SH600000'), null)
  assert.equal(research.spotSnapshot([{ ...spot, name: 'get_kline' }], 'SH600000'), null)
})

test('draft insertion preserves edits and composition never submits', () => {
  assert.equal(research.appendSelection('原稿  ', '选中文本'), '原稿  \n选中文本')
  assert.equal(research.appendSelection('原稿\n', '第二段'), '原稿\n第二段')
  assert.equal(research.appendSelection('', '第一段'), '第一段')
  const enter = { key: 'Enter', shiftKey: false, isComposing: false, keyCode: 13 }
  assert.equal(research.shouldSubmit(enter), true)
  assert.equal(research.shouldSubmit({ ...enter, shiftKey: true }), false)
  assert.equal(research.shouldSubmit({ ...enter, isComposing: true }), false)
  assert.equal(research.shouldSubmit({ ...enter, keyCode: 229 }), false)
  assert.equal(research.shouldSubmit({ ...enter, key: 'a' }), false)
})

test('empty-state prompts refer to the active page or security', () => {
  assert.ok(research.researchQuestions('/stock/SZ000001', 'SZ000001', true).every(q => q.includes('SZ000001')))
  assert.notDeepEqual(research.researchQuestions('/news', null, true), research.researchQuestions('/settings', null, true))
})
