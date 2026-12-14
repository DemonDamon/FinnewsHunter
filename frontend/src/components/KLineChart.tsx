/**
 * KLineChart 组件
 * 使用 klinecharts 库展示专业的 K 线图
 * 支持：蜡烛图、成交量、MA均线、MACD等
 */
import { useEffect, useRef, useState } from 'react'
import {
  init, dispose, registerLocale, ActionType, DomPosition, CandleType, LineType, PolygonType,
  TooltipShowRule, TooltipShowType, YAxisPosition, YAxisType,
} from 'klinecharts'
import type { Chart } from 'klinecharts'
import type { KLineDataPoint } from '@/types/api'
import { cn } from '@/lib/utils'
import { useLanguageStore } from '@/store/useLanguageStore'
import { hexToRgba, tokensFor, useAppearanceMode } from '@/theme/appearance'
import { marketLabel, projectMarkers, type NewsMarker } from './stockChartData'

// 初始化注册
registerLocale('zh-CN', {
  time: '时间：',
  open: '开：',
  high: '高：',
  low: '低：',
  close: '收：',
  volume: '量：',
  turnover: '额：',
  change: '涨跌：',
})

registerLocale('en-US', {
  time: 'Time: ',
  open: 'Open: ',
  high: 'High: ',
  low: 'Low: ',
  close: 'Close: ',
  volume: 'Volume: ',
  turnover: 'Turnover: ',
  change: 'Change: ',
})

interface KLineChartProps {
  data: KLineDataPoint[]
  height?: number | string
  className?: string
  showVolume?: boolean
  showMA?: boolean
  showMACD?: boolean
  period?: 'daily' | '1m' | '5m' | '15m' | '30m' | '60m'  // 添加周期参数
  markers?: NewsMarker[]
  focus?: { dataIndex: number; locate: boolean }
  onMarkerClick?: (marker: NewsMarker) => void
  expanded?: boolean
}

export default function KLineChart({
  data,
  height = 500,
  className,
  showVolume = true,
  showMA = true,
  showMACD = false,
  period = 'daily',
  markers,
  focus,
  onMarkerClick,
  expanded = false,
}: KLineChartProps) {
  const { lang } = useLanguageStore()
  const mode = useAppearanceMode()
  const containerRef = useRef<HTMLDivElement>(null)
  const [instance, setInstance] = useState<Chart | null>(null)

  // 初始化图表
  useEffect(() => {
    if (!containerRef.current) return

    const appearance = tokensFor(mode)
    // 中国 A 股风格样式：红涨绿跌，颜色来自共享外观 token
    const styles = {
      grid: {
        show: true,
        horizontal: {
          show: true,
          size: 1,
          color: appearance.grid,
          style: LineType.Dashed,
        },
        vertical: {
          show: true,
          size: 1,
          color: appearance.grid,
          style: LineType.Dashed,
        },
      },
      candle: {
        type: CandleType.CandleSolid,
        bar: {
          upColor: appearance.up,
          downColor: appearance.down,
          noChangeColor: appearance.flat,
          upBorderColor: appearance.up,
          downBorderColor: appearance.down,
          noChangeBorderColor: appearance.flat,
          upWickColor: appearance.up,
          downWickColor: appearance.down,
          noChangeWickColor: appearance.flat,
        },
        priceMark: {
          show: true,
          high: {
            show: true,
            color: appearance.text,
            textOffset: 5,
            textSize: 10,
            textFamily: 'Helvetica Neue',
            textWeight: 'normal',
          },
          low: {
            show: true,
            color: appearance.text,
            textOffset: 5,
            textSize: 10,
            textFamily: 'Helvetica Neue',
            textWeight: 'normal',
          },
          last: {
            show: true,
            upColor: appearance.up,
            downColor: appearance.down,
            noChangeColor: appearance.flat,
            line: {
              show: true,
              style: LineType.Dashed,
              dashedValue: [4, 4],
              size: 1,
            },
            text: {
              show: true,
              style: PolygonType.Fill,
              size: 12,
              paddingLeft: 4,
              paddingTop: 4,
              paddingRight: 4,
              paddingBottom: 4,
              borderColor: 'transparent',
              borderSize: 0,
              borderRadius: 2,
              color: '#FFFFFF',
              family: 'Helvetica Neue',
              weight: 'normal',
            },
          },
        },
        tooltip: {
          showRule: TooltipShowRule.FollowCross,
          showType: TooltipShowType.Standard,
          text: { color: appearance.text },
        },
      },
      indicator: {
        tooltip: { showRule: TooltipShowRule.FollowCross, text: { color: appearance.text } },
        ohlc: {
          upColor: appearance.up,
          downColor: appearance.down,
          noChangeColor: appearance.flat,
        },
        bars: [
          {
            style: PolygonType.Fill,
            borderStyle: LineType.Solid,
            borderSize: 1,
            borderDashedValue: [2, 2],
            upColor: hexToRgba(appearance.up, 0.7),
            downColor: hexToRgba(appearance.down, 0.7),
            noChangeColor: appearance.flat,
          },
        ],
        lines: [
          { style: LineType.Solid, smooth: false, size: 1, dashedValue: [2, 2], color: appearance.series[0] },
          { style: LineType.Solid, smooth: false, size: 1, dashedValue: [2, 2], color: appearance.series[1] },
          { style: LineType.Solid, smooth: false, size: 1, dashedValue: [2, 2], color: appearance.series[2] },
          { style: LineType.Solid, smooth: false, size: 1, dashedValue: [2, 2], color: appearance.series[3] },
          { style: LineType.Solid, smooth: false, size: 1, dashedValue: [2, 2], color: appearance.series[4] },
        ],
      },
      xAxis: {
        show: true,
        size: 'auto' as const,
        axisLine: {
          show: true,
          color: appearance.axis,
          size: 1,
        },
        tickText: {
          show: true,
          color: appearance.axisText,
          family: 'Helvetica Neue',
          weight: 'normal',
          size: 11,
        },
        tickLine: {
          show: true,
          size: 1,
          length: 3,
          color: appearance.axis,
        },
      },
      yAxis: {
        show: true,
        size: 'auto' as const,
        position: YAxisPosition.Right,
        type: YAxisType.Normal,
        inside: false,
        reverse: false,
        axisLine: {
          show: true,
          color: appearance.axis,
          size: 1,
        },
        tickText: {
          show: true,
          color: appearance.axisText,
          family: 'Helvetica Neue',
          weight: 'normal',
          size: 11,
        },
        tickLine: {
          show: true,
          size: 1,
          length: 3,
          color: appearance.axis,
        },
      },
      crosshair: {
        show: true,
        horizontal: {
          show: true,
          line: {
            show: true,
            style: LineType.Dashed,
            dashedValue: [4, 2],
            size: 1,
            color: appearance.crosshair,
          },
          text: {
            show: true,
            style: PolygonType.Fill,
            color: '#FFFFFF',
            size: 12,
            family: 'Helvetica Neue',
            weight: 'normal',
            borderStyle: LineType.Solid,
            borderDashedValue: [2, 2],
            borderSize: 1,
            borderColor: appearance.axis,
            borderRadius: 2,
            paddingLeft: 4,
            paddingRight: 4,
            paddingTop: 2,
            paddingBottom: 2,
            backgroundColor: appearance.tagBg,
          },
        },
        vertical: {
          show: true,
          line: {
            show: true,
            style: LineType.Dashed,
            dashedValue: [4, 2],
            size: 1,
            color: appearance.crosshair,
          },
          text: {
            show: true,
            style: PolygonType.Fill,
            color: '#FFFFFF',
            size: 12,
            family: 'Helvetica Neue',
            weight: 'normal',
            borderStyle: LineType.Solid,
            borderDashedValue: [2, 2],
            borderSize: 1,
            borderColor: appearance.axis,
            borderRadius: 2,
            paddingLeft: 4,
            paddingRight: 4,
            paddingTop: 2,
            paddingBottom: 2,
            backgroundColor: appearance.tagBg,
          },
        },
      },
    }

    // 创建图表
    const chart = init(containerRef.current, {
      locale: lang === 'zh' ? 'zh-CN' : 'en-US',
      timezone: 'Asia/Shanghai',
      styles,
    })

    if (chart) {
      chart.setCustomApi({
        formatDate: (_, timestamp) => marketLabel(timestamp).slice(5, period === 'daily' ? 10 : 16),
      })
      
      // 设置右侧留白为最小，让 K 线尽量占满
      chart.setOffsetRightDistance(20)
      
      // 先添加 MA 均线到主图（蜡烛图上叠加）
      if (showMA) {
        chart.createIndicator('MA', false, { id: 'candle_pane' })
      }

      // 添加成交量指标 - 在独立的副图面板
      if (showVolume) {
        chart.createIndicator('VOL', false, { height: 80 })
      }

      // 添加 MACD 指标 - 在独立的副图面板
      if (showMACD) {
        chart.createIndicator('MACD')
      }

      setInstance(chart)
      return () => dispose(chart)
    }
  }, [mode, showVolume, showMA, showMACD, period, lang])

  useEffect(() => {
    instance?.applyNewData(data, false)
  }, [instance, data])

  useEffect(() => {
    if (!instance) return
    instance.setBarSpace(expanded ? 16 : 9)
  }, [instance, expanded])

  const [positions, setPositions] = useState<ReturnType<typeof projectMarkers>>([])
  const [focusX, setFocusX] = useState<number>()
  useEffect(() => {
    const container = containerRef.current
    if (!instance || !container) return
    let frame = 0
    let reveal = true
    const pixel = (dataIndex: number) => {
      const point = instance.convertToPixel({ dataIndex }, { paneId: 'candle_pane' })
      return Array.isArray(point) ? undefined : point.x
    }
    const project = () => {
      frame = 0
      const pane = instance.getSize('candle_pane', DomPosition.Main)
      if (!pane?.width) return
      const x = focus && pixel(focus.dataIndex)
      if (reveal && x != null && (focus?.locate || x < 0 || x >= pane.width)) {
        // v9 scrollToDataIndex aligns to the right edge. Center the actual
        // pixel instead, then recompute after any axis-width adjustments.
        instance.scrollByDistance(pane.width / 2 - x)
      }
      reveal = false
      const selected = focus && pixel(focus.dataIndex)
      setFocusX(selected != null && selected >= 0 && selected < pane.width ? selected : undefined)
      if (markers) setPositions(projectMarkers(markers, pane.width, pixel))
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(project)
    }
    const resize = () => {
      if (!container.clientWidth || !container.clientHeight) return
      instance.resize()
      reveal = true
      schedule()
    }
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize)
    observer?.observe(container)
    if (!observer) window.addEventListener('resize', resize)
    instance.subscribeAction(ActionType.OnVisibleRangeChange, schedule)
    instance.subscribeAction(ActionType.OnDataReady, schedule)
    schedule()
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', resize)
      instance.unsubscribeAction(ActionType.OnVisibleRangeChange, schedule)
      instance.unsubscribeAction(ActionType.OnDataReady, schedule)
      cancelAnimationFrame(frame)
    }
  }, [instance, markers, focus, expanded])

  return (
    <div className={cn('relative min-w-0 w-full overflow-hidden', className)}>
      {!!markers?.length && (
        <div className="relative h-7">
          {positions.map(marker => {
            const active = marker.dataIndex === focus?.dataIndex
            const label = `${data[marker.dataIndex]?.date ?? marker.day} · ${marker.count} ${lang === 'zh' ? '条报道' : 'reports'}`
            return (
              <button
                type="button" key={marker.dataIndex} title={label} aria-label={label} aria-pressed={active}
                className="group absolute inset-y-0 flex -translate-x-1/2 items-center justify-center text-[var(--fh-accent)]"
                style={{ left: marker.x, width: marker.width }}
                onClick={() => onMarkerClick?.(marker)}
              >
                <span className={`rounded-full bg-current group-hover:ring-2 group-hover:ring-[var(--fh-accent-border)] ${active ? 'ring-2 ring-[var(--fh-accent-border)]' : ''}`}
                  style={{ width: Math.min(marker.width - 1, active ? 11 : 7), aspectRatio: 1 }} />
              </button>
            )
          })}
        </div>
      )}
      <div ref={containerRef} className="w-full min-w-0" style={{ height }} />
      {focus && focusX != null && data[focus.dataIndex] && (
        <>
          <div aria-hidden className="pointer-events-none absolute bottom-5 top-4 border-l border-dashed border-[var(--fh-accent)]" style={{ left: focusX }} />
          <span aria-hidden className="pointer-events-none absolute bottom-0 -translate-x-1/2 whitespace-nowrap rounded bg-[var(--fh-accent)] px-1.5 py-0.5 text-[11px] tabular-nums text-[var(--fh-bg)]"
            style={{ left: `clamp(56px, ${focusX}px, 100% - 56px)` }}>
            {data[focus.dataIndex].date.slice(5)}
          </span>
        </>
      )}
    </div>
  )
}

// 简化版迷你 K 线图组件
export function MiniKLineChart({
  data,
  height = 150,
  className,
}: {
  data: KLineDataPoint[]
  height?: number
  className?: string
}) {
  return (
    <KLineChart
      data={data}
      height={height}
      className={className}
      showVolume={false}
      showMA={false}
      showMACD={false}
    />
  )
}
