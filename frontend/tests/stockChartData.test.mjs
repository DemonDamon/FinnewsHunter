import test from 'node:test'
import assert from 'node:assert/strict'
import { marketTime, prepareBars, linkReports, lastChange, projectMarkers } from '../src/components/stockChartData.ts'

const bar = (date, close) => ({
  date, timestamp: Date.parse(`${date.replace(' ', 'T')}Z`),
  open: close, high: close, low: close, close, volume: 120, turnover: 0,
})

test('market time accepts exchange wall time and converts explicit offsets before grouping', () => {
  assert.equal(marketTime('2026-12-10T16:30:00Z'), '2026-12-11 00:30')
  assert.equal(marketTime('2026-12-11T23:30:00.000000-05:00'), '2026-12-12 12:30')
  assert.equal(marketTime('2026-12-11 09:31:00'), '2026-12-11 09:31')
  assert.equal(marketTime('2026-12-11'), '2026-12-11')
  for (const invalid of [null, '', '2026-02-30', '2026-12-11 25:30', 'bad']) {
    assert.equal(marketTime(invalid), null)
  }
})

test('bar ordering, chart timestamps and time labels use the source market date, not server TZ', () => {
  const bars = prepareBars([bar('2026-12-11 15:00:00', 12), bar('2026-12-11 09:30:00', 10)])
  assert.equal(bars[0].timestamp, Date.parse('2026-12-11T01:30:00Z'))
  assert.equal(bars[1].date, '2026-12-11 15:00')
  assert.deepEqual(prepareBars([{ ...bar('bad', 10), timestamp: NaN }]), [])
  assert.equal(prepareBars([{ ...bar('bad', 10), timestamp: Date.parse('2026-12-10T16:00Z') }])[0].date, '2026-12-11 00:00')
})

test('only actual same-day reports create markers, while unmatched news remains readable', () => {
  const bars = prepareBars([bar('2026-12-11', 10), bar('2026-12-14', 11)])
  const news = [null, '2026-12-12', '2026-12-10T16:01Z', '2026-12-11 17:20', 'bad'].map(
    (publish_time, id) => ({ id, publish_time }),
  )
  const { markers, reports } = linkReports(bars, news)
  assert.deepEqual(markers, [{ day: '2026-12-11', dataIndex: 0, count: 2 }])
  assert.deepEqual(reports.filter(r => r.day === '2026-12-11').map(r => r.news.id), [3, 2])
  assert.deepEqual(reports.filter(r => r.dataIndex == null).map(r => r.news.id), [1, 0, 4])
  assert.deepEqual(linkReports([], news).markers, [])
  assert.deepEqual(linkReports(bars, []).markers, [])
})

test('minute links choose nearest timestamp only within the same trading day', () => {
  const bars = prepareBars([
    bar('2026-12-10 15:00', 10), bar('2026-12-11 09:35', 10), bar('2026-12-11 09:40', 11),
  ])
  const news = ['2026-12-11T00:01', '2026-12-11T09:39', '2026-12-11T15:50'].map(
    (publish_time, id) => ({ id, publish_time }),
  )
  const { reports, markers } = linkReports(bars, news)
  assert.deepEqual(reports.map(r => r.dataIndex), [2, 2, 1])
  assert.deepEqual(markers.map(m => m.count), [1, 2])
})

test('date-only intraday bars retain their distinct real times, not duplicate midnights', () => {
  const bars = prepareBars(['09:35', '09:40'].map(clock => ({
    ...bar('2026-12-11', 10), timestamp: Date.parse(`2026-12-11T${clock}:00+08:00`),
  })), true)
  assert.deepEqual(bars.map(b => b.date), ['2026-12-11 09:35', '2026-12-11 09:40'])
  const { reports } = linkReports(bars, [{ publish_time: '2026-12-11' }])
  assert.equal(reports[0].dataIndex, 1)
})

test('minute change ignores placeholder zeros; daily preserves provider values, including flat', () => {
  const bars = [bar('2026-12-10', 10), { ...bar('2026-12-11', 11), change_percent: 0, change_amount: 0 }]
  assert.deepEqual(lastChange(bars, false), { amount: 1, percent: 10 })
  assert.deepEqual(lastChange(bars, true), { amount: 0, percent: 0 })
  assert.deepEqual(lastChange([bar('2026-12-10', 0), bar('2026-12-11', 11)], true), { amount: null, percent: null })
  assert.deepEqual(lastChange([], false), { amount: null, percent: null })
})

test('projection uses chart pixel coordinates and clips to the resized candle pane, not the page', () => {
  const markers = [0, 1, 2, 3].map(dataIndex => ({ dataIndex, day: '2026-12-11', count: 1 }))
  const pixels = [-2, 14, 23, 310]
  const visible = projectMarkers(markers, 300, index => pixels[index])
  assert.deepEqual(visible.map(({ dataIndex, x, width }) => [dataIndex, x, width]), [[1, 14, 9], [2, 23, 9]])
  const shifted = projectMarkers(markers, 375, index => pixels[index] + 80)
  assert.deepEqual(shifted.map(m => m.x), [78, 94, 103])
  assert.deepEqual(projectMarkers(markers, 375, () => undefined), [])
})
