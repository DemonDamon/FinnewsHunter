import type { KLineDataPoint, StockNewsItem } from '@/types/api'

// The stock API emits exchange wall time without a zone. Never let the browser
// reinterpret it in the user's timezone. Offset-bearing news is an instant.
const shanghaiOffset = 8 * 60 * 60 * 1000

function parseTime(value: string | null): number | null {
  if (!value) return null
  const match = /^(\d{4}-\d{2}-\d{2})(?:[T ]([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d)(?:\.(\d+))?)?(Z|[+-]\d{2}:?\d{2})?)?$/.exec(value)
  if (!match) return null
  const [, day, hour = '00', minute = '00', second = '00', fraction = '0', zone = '+08:00'] = match
  const midnight = new Date(`${day}T00:00Z`)
  if (!Number.isFinite(midnight.getTime()) || !midnight.toISOString().startsWith(day)) return null
  const time = Date.parse(`${day}T${hour}:${minute}:${second}.${fraction.padEnd(3, '0').slice(0, 3)}${zone}`)
  return Number.isFinite(time) ? time : null
}

export function marketLabel(timestamp: number) {
  return new Date(timestamp + shanghaiOffset).toISOString().slice(0, 16).replace('T', ' ')
}

export function marketTime(value: string | null, time = parseTime(value)) {
  return time == null ? null : value?.length === 10 ? value : marketLabel(time)
}

export function prepareBars(data: KLineDataPoint[], intraday = false) {
  // Server timestamps originate from naive datetime.timestamp(); prefer the
  // exchange date so intraday candles don't shift with the server timezone.
  const bars: KLineDataPoint[] = []
  for (const bar of data) {
    const dateOnly = bar.date?.length === 10
    const timestamp = intraday && dateOnly ? bar.timestamp : parseTime(bar.date) ?? bar.timestamp
    if (!Number.isFinite(timestamp) || timestamp <= 0 || !Number.isFinite(new Date(timestamp + shanghaiOffset).getTime())) continue
    const date = dateOnly && !intraday ? marketLabel(timestamp).slice(0, 10) : marketLabel(timestamp)
    bars.push({ ...bar, date, timestamp })
  }
  return bars.sort((a, b) => a.timestamp - b.timestamp)
}

export interface NewsMarker {
  day: string
  dataIndex: number
  count: number
}

export function projectMarkers(markers: NewsMarker[], paneWidth: number, pixel: (index: number) => number | undefined) {
  const visible = markers.flatMap(marker => {
    const x = pixel(marker.dataIndex)
    return x != null && x >= 0 && x < paneWidth ? [{ ...marker, x }] : []
  })
  // Keep each hit area centered on the candle without covering adjacent dates.
  return visible.map((item, i) => ({
    ...item,
    width: Math.min(28, item.x - (visible[i - 1]?.x ?? -Infinity), (visible[i + 1]?.x ?? Infinity) - item.x),
  }))
}

export function linkReports(bars: KLineDataPoint[], newsList: StockNewsItem[]) {
  const byDay = new Map<string, number[]>()
  bars.forEach((bar, index) => {
    const day = bar.date.slice(0, 10)
    const indices = byDay.get(day)
    if (indices) indices.push(index)
    else byDay.set(day, [index])
  })

  const markers = new Map<number, NewsMarker>()
  const reports = newsList.map(news => {
    const time = parseTime(news.publish_time)
    const published = marketTime(news.publish_time, time)
    const day = published?.slice(0, 10)
    const indices = day ? byDay.get(day) : undefined
    let dataIndex: number | undefined
    if (indices && day && time != null) {
      // Intraday: use the nearest loaded candle of this day only. A date-only
      // report has no time precision; anchor it to the day's last bar.
      dataIndex = published?.length === 10 ? indices[indices.length - 1] : indices.reduce((best, next) =>
        Math.abs(bars[next].timestamp - time) < Math.abs(bars[best].timestamp - time) ? next : best,
      )
      const marker = markers.get(dataIndex)
      if (marker) marker.count++
      else markers.set(dataIndex, { day, dataIndex, count: 1 })
    }
    return { news, time, published, day, dataIndex }
  }).sort((a, b) => (b.time ?? 0) - (a.time ?? 0))

  return { reports, byDay, markers: [...markers.values()].sort((a, b) => a.dataIndex - b.dataIndex) }
}

export function lastChange(bars: KLineDataPoint[], daily: boolean) {
  const latest = bars[bars.length - 1]
  const previous = bars[bars.length - 2]?.close
  // Minute endpoints return literal 0 for both fields even when price moved.
  const difference = previous > 0 ? latest.close - previous : null
  const amount = daily && Number.isFinite(latest?.change_amount) ? latest.change_amount! : difference
  const percent = daily && Number.isFinite(latest?.change_percent) ? latest.change_percent!
    : difference == null ? null : difference / previous * 100
  return { amount, percent }
}
