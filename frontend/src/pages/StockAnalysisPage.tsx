import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import { useParams, useNavigate, useLocation } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { confirmAction } from '@/components/ui/confirmAction'
import { Badge } from '@/components/ui/badge'
import { stockApi, agentApi, knowledgeGraphApi, SSEDebateEvent } from '@/lib/api-client'
import NewsDetailDrawer from '@/components/NewsDetailDrawer'
import { useGlobalI18n, useLanguageStore } from '@/store/useLanguageStore'
import { useSettingsStore } from '@/store/useSettingsStore'
import { useResearchDesk } from '@/store/useResearchDesk'
import { ResearchPanel } from '@/layout/ResearchPanel'
import DebateChatRoom, { ChatMessage, ChatRole } from '@/components/DebateChatRoom'
import DebateHistorySidebar from '@/components/DebateHistorySidebar'
import { useDebateStore, DebateSession } from '@/store/useDebateStore'
import MentionInput, { type MentionTarget } from '@/components/MentionInput'
import {
  Crosshair,
  Newspaper,
  BarChart3,
  RefreshCw,
  Swords,
  Bot,
  ThumbsUp,
  ThumbsDown,
  Scale,
  Loader2,
  Activity,
  ArrowLeft,
  Download,
  CheckCircle2,
  AlertCircle,
  ChevronDown,
  Copy,
  FileDown,
  Trash2,
  Network,
  StopCircle,
  History,
  X,
  ArrowUp,
  Maximize2,
  Minimize2,
  Sun,
  Moon,
  Monitor,
  AtSign,
} from 'lucide-react'
import { useThemePreference } from '@/theme/appearance'
import {
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Bar,
  Legend,
  ComposedChart,
  ReferenceLine,
  Line,
} from 'recharts'
import KLineChart from '@/components/KLineChart'
import { lastChange, linkReports, marketTime, prepareBars } from '@/components/stockChartData'
import type { DebateResponse } from '@/types/api'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

// 从代码中提取纯数字代码
const extractCode = (fullCode: string): string => {
  const code = fullCode.toUpperCase()
  if (code.startsWith('SH') || code.startsWith('SZ')) {
    return code.slice(2)
  }
  return code
}

// K线周期配置
type KLinePeriod = 'daily' | '1m' | '5m' | '15m' | '30m' | '60m'
const getPeriodOptions = (t: any): { value: KLinePeriod; label: string; limit: number }[] => [
  { value: 'daily', label: t.stockDetail.dailyK, limit: 120 },
  { value: '60m', label: t.stockDetail.min60, limit: 200 },
  { value: '30m', label: t.stockDetail.min30, limit: 200 },
  { value: '15m', label: t.stockDetail.min15, limit: 200 },
  { value: '5m', label: t.stockDetail.min5, limit: 300 },
  { value: '1m', label: t.stockDetail.min1, limit: 400 },
]

// 复权类型配置
type KLineAdjust = 'qfq' | 'hfq' | ''
const signed = (value: number) => `${value > 0 ? '+' : ''}${value.toFixed(2)}`
const getAdjustOptions = (t: any): { value: KLineAdjust; label: string; tip: string }[] => [
  { value: 'qfq', label: t.stockDetail.qfq, tip: t.stockDetail.qfqTip },
  { value: '', label: t.stockDetail.noAdjust, tip: t.stockDetail.noAdjustTip },
  { value: 'hfq', label: t.stockDetail.hfq, tip: t.stockDetail.hfqTip },
]

// 定向爬取任务状态类型
type CrawlTaskStatus = 'idle' | 'pending' | 'running' | 'completed' | 'failed'

interface CrawlTaskState {
  status: CrawlTaskStatus
  taskId?: number
  progress?: {
    current: number
    total: number
    message?: string
  }
  error?: string
}

export default function StockAnalysisPage() {
  const t = useGlobalI18n()
  const { lang } = useLanguageStore()
  const zh = lang === 'zh'
  const { code } = useParams<{ code: string }>()
  const navigate = useNavigate()
  const location = useLocation()
  const queryClient = useQueryClient()
  const globalDebateDefaults = useSettingsStore((s) => s.debate)
  const globalQuantDefaults = useSettingsStore((s) => s.quant)
  const [debateResult, setDebateResult] = useState<DebateResponse | null>(null)
  const [klinePeriod, setKlinePeriod] = useState<KLinePeriod>('daily')
  const [klineAdjust, setKlineAdjust] = useState<KLineAdjust>(
    globalQuantDefaults.kline_adjust === 'none' ? '' : globalQuantDefaults.kline_adjust
  )
  const [crawlTask, setCrawlTask] = useState<CrawlTaskState>({ status: 'idle' })
  const [selectedNewsId, setSelectedNewsId] = useState<number | null>(null)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [newsDisplayCount, setNewsDisplayCount] = useState(12) // 默认显示12条
  const [newsExpanded, setNewsExpanded] = useState(true) // 新闻是否展开
  const [chartExpanded, setChartExpanded] = useState(false)
  const [selection, setSelection] = useState<{ day: string; timestamp?: number; locate: boolean } | null>(null)
  const [debateMode, setDebateMode] = useState<string>(globalDebateDefaults.default_mode) // 辩论模式
  const [showKnowledgeGraph] = useState(
    globalDebateDefaults.show_knowledge_graph
  ) // 是否展示知识图谱
  // Copilot 坞：右侧辩论面板可收起为右下角圆形浮钮，选择记忆在本地。
  const [followUpInput, setFollowUpInput] = useState('')
  const [drawerWide, setDrawerWide] = useState(() => {
    try { return localStorage.getItem('fh.stock.drawerWide') === '1' } catch { return false }
  })
  const [themePref, setThemePref] = useThemePreference()
  const { assistantOpen, setAssistantOpen } = useResearchDesk()
  const [copilotOpen, setCopilotOpen] = useState<boolean>(() => {
    try {
      return window.innerWidth >= 1080 && localStorage.getItem('fh.stock.copilotOpen') !== '0'
    } catch {
      return false
    }
  })
  const debateVisible = copilotOpen && !assistantOpen
  const toggleDebate = () => {
    setAssistantOpen(false)
    setCopilotOpen(!debateVisible)
    try {
      localStorage.setItem('fh.stock.copilotOpen', debateVisible ? '0' : '1')
    } catch {
      // storage unavailable; keep in-memory state only
    }
  }

  useEffect(() => {
    try { localStorage.setItem('fh.stock.drawerWide', drawerWide ? '1' : '0') } catch {}
  }, [drawerWide])

  
  // 流式辩论状态
  const [isStreaming, setIsStreaming] = useState(false)
  const [streamPhase, setStreamPhase] = useState<string>('')
  const [streamingContent, setStreamingContent] = useState<{
    bull: string
    bear: string
    manager: string
    quick: string
  }>({ bull: '', bear: '', manager: '', quick: '' })
  // 流式输出时保持文本容器自动滚到底部（输出光标可见，滚动条已隐藏）
  useEffect(() => {
    if (!isStreaming) return
    document.querySelectorAll('.fh-stream-scroll').forEach(el => {
      el.scrollTop = el.scrollHeight
    })
  }, [streamingContent, isStreaming])
  const [activeAgent, setActiveAgent] = useState<string | null>(null)
  const [currentRound, setCurrentRound] = useState<{ round: number; maxRounds: number } | null>(null)
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([])
  const currentMessageIdRef = useRef<string | null>(null)
  const cancelStreamRef = useRef<(() => void) | null>(null)
  const chatMessagesRef = useRef<ChatMessage[]>([])
  
  // 保持 ref 同步
  useEffect(() => {
    chatMessagesRef.current = chatMessages
  }, [chatMessages])
  
  const stockCode = code?.toUpperCase() || 'SH600519'
  const pureCode = extractCode(stockCode)

  useEffect(() => {
    if (location.hash !== '#kline') return
    document.getElementById('kline')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [location.hash, stockCode])
  
  // 辩论历史 Store
  const { 
    currentSession,
    startSession, 
    addMessage: addMessageToStore, 
    syncMessages,
    loadSession,
    clearStockHistory,
    syncToBackend,
    loadFromBackend,
    saveAnalysisResult,
    updateSessionStatus,
    deleteSession,
    getLatestInProgressSession
  } = useDebateStore()
  
  // 历史侧边栏状态
  const [showHistorySidebar, setShowHistorySidebar] = useState(false)
  
  // 获取该股票的历史会话（直接从 Store 订阅，确保数据变化时自动更新）
  const allSessions = useDebateStore(state => state.sessions)
  const historySessions = useMemo(() => allSessions[stockCode] || [], [stockCode, allSessions])
  
  // 页面加载时从后端加载历史
  useEffect(() => {
    loadFromBackend(stockCode)
  }, [stockCode, loadFromBackend])

  // 页面加载时检查是否有未完成的会话，并提示恢复
  useEffect(() => {
    const controller = new AbortController()
    const checkAndRestoreSession = async () => {
      const inProgressSession = getLatestInProgressSession(stockCode)
      if (inProgressSession && inProgressSession.messages.length > 0) {
        // 有未完成的会话，提示用户恢复
        const shouldRestore = await confirmAction(
          `${t.stockDetail.detectIncompleteSession || '检测到有未完成的'}${inProgressSession.mode === 'realtime_debate' ? t.stockDetail.realtimeDebate : t.stockDetail.analysis || '分析'}${t.stockDetail.session || '会话'}（${inProgressSession.messages.length} ${t.stockDetail.messages || '条消息'}），${t.stockDetail.restore || '是否恢复'}？`,
          'restore', controller.signal,
        )
        if (controller.signal.aborted) return
        if (shouldRestore) {
          restoreSessionState(inProgressSession)
          toast.success(t.stockDetail.sessionRestored)
        } else {
          // 标记为中断
          updateSessionStatus('interrupted')
        }
      } else if (inProgressSession && inProgressSession.analysisResult) {
        // 有分析结果的会话，直接恢复
        restoreSessionState(inProgressSession)
      }
    }
    
    // 延迟执行，确保 store 数据已加载
    const timer = setTimeout(checkAndRestoreSession, 500)
    return () => { clearTimeout(timer); controller.abort() }
  }, [stockCode])

  // 恢复会话状态到页面
  const restoreSessionState = useCallback((session: DebateSession) => {
    // 恢复模式
    setDebateMode(session.mode)
    
    // 恢复聊天消息（需要类型转换）
    if (session.messages.length > 0) {
      const restoredMessages: ChatMessage[] = session.messages.map(m => ({
        id: m.id,
        role: m.role as ChatRole,
        content: m.content,
        timestamp: new Date(m.timestamp),
        round: m.round,
        isStreaming: false
      }))
      setChatMessages(restoredMessages)
    }
    
    // 恢复分析结果（并行/快速模式）
    if (session.analysisResult) {
      setStreamingContent({
        bull: session.analysisResult.bull || '',
        bear: session.analysisResult.bear || '',
        manager: session.analysisResult.manager || '',
        quick: session.analysisResult.quick || ''
      })
      
      // 如果有最终决策，设置 debateResult
      if (session.analysisResult.finalDecision || session.analysisResult.bull || session.analysisResult.bear) {
        setDebateResult({
          success: true,
          stock_code: session.stockCode,
          stock_name: session.stockName,
          mode: session.mode as 'parallel' | 'realtime_debate' | 'quick_analysis',
          bull_analysis: session.analysisResult.bull ? {
            success: true,
            agent_name: 'BullResearcher',
            stance: 'bull',
            analysis: session.analysisResult.bull
          } : undefined,
          bear_analysis: session.analysisResult.bear ? {
            success: true,
            agent_name: 'BearResearcher',
            stance: 'bear',
            analysis: session.analysisResult.bear
          } : undefined,
          final_decision: session.analysisResult.finalDecision ? {
            success: true,
            agent_name: 'InvestmentManager',
            rating: session.analysisResult.finalDecision.rating,
            decision: session.analysisResult.finalDecision.decision
          } : undefined,
          quick_analysis: session.analysisResult.quick ? {
            success: true,
            analysis: session.analysisResult.quick
          } : undefined,
          execution_time: session.analysisResult.executionTime
        })
      }
    }
    
    // 加载会话到 store
    loadSession(session.stockCode, session.id)
  }, [loadSession])

  // 获取当前周期配置
  const PERIOD_OPTIONS = getPeriodOptions(t)
  const ADJUST_OPTIONS = getAdjustOptions(t)
  const currentPeriodConfig = PERIOD_OPTIONS.find(p => p.value === klinePeriod) || PERIOD_OPTIONS[0]

  // 获取股票名称（从数据库查询）
  const { data: stockInfo } = useQuery({
    queryKey: ['stock', 'info', pureCode],
    queryFn: () => stockApi.searchRealtime(pureCode, 1),
    staleTime: 24 * 60 * 60 * 1000, // 缓存24小时
  })
  
  // 获取股票概览
  const { data: overview } = useQuery({
    queryKey: ['stock', 'overview', stockCode],
    queryFn: () => stockApi.getOverview(stockCode),
    staleTime: 5 * 60 * 1000,
  })
  const stockName = stockInfo?.find(s => s.code === pureCode || s.full_code === stockCode)?.name || overview?.name || stockCode

  // 获取关联新闻
  const { data: newsList, isLoading: newsLoading, isError: newsError, refetch: reloadNews } = useQuery({
    queryKey: ['stock', 'news', stockCode],
    queryFn: () => stockApi.getNews(stockCode, { limit: 200 }), // 获取更多数据，前端分页
    staleTime: 5 * 60 * 1000,
  })

  // 是否有历史新闻数据
  const hasHistoryNews = newsList && newsList.length > 0

  // 获取情感趋势
  const { data: sentimentTrend, isLoading: trendLoading, isError: trendError, refetch: reloadTrend } = useQuery({
    queryKey: ['stock', 'sentiment-trend', stockCode],
    queryFn: () => stockApi.getSentimentTrend(stockCode, 30),
    staleTime: 5 * 60 * 1000,
  })

  // 获取知识图谱
  const { data: knowledgeGraph, isLoading: kgLoading, refetch: refetchKG } = useQuery({
    queryKey: ['knowledge-graph', stockCode],
    queryFn: () => knowledgeGraphApi.getCompanyGraph(stockCode),
    staleTime: 10 * 60 * 1000, // 缓存10分钟
  })

  // 获取K线数据 - 支持多周期和复权类型
  const { data: klineData, isLoading: klineLoading, isFetching: klineFetching, isError: klineError, refetch: refetchKline } = useQuery({
    queryKey: ['stock', 'kline', stockCode, klinePeriod, currentPeriodConfig.limit, klineAdjust],
    queryFn: async () => {
      const actualAdjust = klinePeriod === 'daily' ? klineAdjust : ''
      console.log(`🔍 Fetching kline data: code=${stockCode}, period=${klinePeriod}, limit=${currentPeriodConfig.limit}, adjust=${actualAdjust}`)
      
      const data = await stockApi.getKLineData(
        stockCode, 
        klinePeriod, 
        currentPeriodConfig.limit,
        actualAdjust
      )
      
      if (data && data.length > 0) {
        console.log(`✅ Received ${data.length} kline data points, latest: ${data[data.length - 1].date}, close: ${data[data.length - 1].close}`)
      } else {
        console.warn(`⚠️ Received empty kline data`)
      }
      
      return data
    },
    staleTime: 0, // 禁用缓存，每次都重新获取以避免混乱
    gcTime: 0, // 立即丢弃缓存 (React Query v5: cacheTime改名为gcTime)
  })

  const daily = klinePeriod === 'daily'
  const bars = useMemo(() => prepareBars(klineData ?? [], !daily), [klineData, daily])
  const latest = bars[bars.length - 1]
  const { amount, percent } = lastChange(bars, daily)
  const direction = percent ?? amount ?? 0
  const { markers, reports, byDay } = useMemo(() => linkReports(bars, newsList ?? []), [bars, newsList])
  const selectedDay = selection?.day
  const selectedTrend = sentimentTrend?.find(point => point.date === selectedDay)
  const chartFocus = useMemo(() => {
    if (!selection) return
    const indices = byDay.get(selection.day)
    const dataIndex = indices?.find(index => bars[index].timestamp === selection.timestamp)
      ?? markers.find(marker => marker.day === selection.day)?.dataIndex
      ?? indices?.[indices.length - 1]
    return dataIndex == null ? undefined : { dataIndex, locate: selection.locate }
  }, [selection, byDay, bars, markers])
  const filteredReports = selectedDay ? reports.filter(report => report.day === selectedDay) : reports
  const displayedNews = filteredReports.slice(0, newsDisplayCount)
  const hasMoreNews = filteredReports.length > newsDisplayCount

  useEffect(() => {
    setSelection(null)
    setNewsDisplayCount(12)
  }, [stockCode, klinePeriod, klineAdjust])

  const selectDay = (day: string, dataIndex?: number, locate = false) => {
    setSelection({ day, timestamp: dataIndex == null ? undefined : bars[dataIndex]?.timestamp, locate })
    setNewsExpanded(true)
    setNewsDisplayCount(12)
    if (locate) document.getElementById('kline')?.scrollIntoView({ block: 'start' })
  }
  const clearDay = () => {
    setSelection(null)
    setNewsDisplayCount(12)
  }

  // 辩论 Mutation（非流式备用）
  const debateMutation = useMutation({
    mutationFn: (mode: string) => agentApi.runDebate({
      stock_code: stockCode,
      stock_name: stockName,
      mode: mode as 'parallel' | 'realtime_debate' | 'quick_analysis',
      language: lang,
    }),
    onSuccess: (data) => {
      setDebateResult(data)
      if (data.success) {
        toast.success(t.stockDetail.debateComplete)
      } else {
        toast.error(`辩论失败: ${data.error}`)
      }
    },
    onError: (error: Error) => {
      toast.error(`辩论失败: ${error.message}`)
    },
  })

  // Agent 名称到聊天角色的映射
  const agentToRole = useCallback((agent: string): ChatRole => {
    switch (agent) {
      case 'BullResearcher': return 'bull'
      case 'BearResearcher': return 'bear'
      case 'InvestmentManager': return 'manager'
      case 'DataCollector': return 'data_collector'
      case 'QuickAnalyst': return 'manager' // 快速分析师用经理角色
      default: return 'system'
    }
  }, [])

  // 处理 SSE 事件
  const handleSSEEvent = useCallback((event: SSEDebateEvent) => {
    console.log('SSE Event:', event.type, event.data)
    
    switch (event.type) {
      case 'task_plan':
        // 搜索计划事件
        const plan = event.data as any
        setChatMessages(prev => {
          // 查找最后一条消息，如果是数据专员的思考中消息，则替换
          const lastMsg = prev[prev.length - 1]
          if (lastMsg && lastMsg.role === 'data_collector' && !lastMsg.content) {
            return prev.map(msg => 
              msg.id === lastMsg.id 
                ? { ...msg, searchPlan: plan, searchStatus: 'pending' } 
                : msg
            )
          }
          // 否则添加新消息
          return [...prev, {
            id: `plan-${Date.now()}`,
            role: 'data_collector' as ChatRole,
            content: '',
            timestamp: new Date(),
            searchPlan: plan,
            searchStatus: 'pending'
          }]
        })
        break

      case 'phase':
        setStreamPhase(event.data.phase || '')
        // 更新轮次信息
        if (event.data.round && event.data.max_rounds) {
          setCurrentRound({ round: event.data.round, maxRounds: event.data.max_rounds })
          
          // 实时辩论模式：添加轮次系统消息
          if (debateMode === 'realtime_debate') {
            setChatMessages(prev => [...prev, {
              id: `system-round-${event.data.round}`,
              role: 'system' as ChatRole,
              content: `📢 ${t.debateRoom.roundPrefix} ${event.data.round}/${event.data.max_rounds} ${t.debateRoom.roundSuffix}${t.debateRoom.roundStarted}`,
              timestamp: new Date()
            }])
          }
        }
        if (event.data.phase === 'complete') {
          toast.success(t.stockDetail.debateComplete)
          // 添加完成消息
          if (debateMode === 'realtime_debate') {
            setChatMessages(prev => [...prev, {
              id: 'system-complete',
              role: 'system' as ChatRole,
              content: `✅ ${t.debateRoom.debateEnded}`,
              timestamp: new Date()
            }])
          }
        }
        if (event.data.phase === 'data_collection' && debateMode === 'realtime_debate') {
          setChatMessages(prev => [...prev, {
            id: 'system-start',
            role: 'system' as ChatRole,
            content: `🎬 ${t.debateRoom.debateStarted}`,
            timestamp: new Date()
          }])
        }
        break
        
      case 'agent':
        const { agent, content, is_start, is_end, is_chunk, round } = event.data
        const chatRole = agentToRole(agent || '')
        
        if (is_start) {
          setActiveAgent(agent || null)
          
          // 实时辩论模式：创建新消息
          if (debateMode === 'realtime_debate') {
            const newMsgId = `msg-${Date.now()}-${agent}`
            currentMessageIdRef.current = newMsgId
            setChatMessages(prev => [...prev, {
              id: newMsgId,
              role: chatRole,
              content: '',
              timestamp: new Date(),
              round: round,
              isStreaming: true
            }])
          }
          
          // 旧逻辑：分栏模式的轮次标记
          if (round && debateMode !== 'realtime_debate') {
            setStreamingContent(prev => {
              const key = agent === 'BullResearcher' ? 'bull' 
                        : agent === 'BearResearcher' ? 'bear'
                        : null
              if (key && round > 1) {
                const roundMarker = lang === 'zh' 
                  ? `\n\n---\n**【第${round}轮】**\n`
                  : `\n\n---\n**【Round ${round}】**\n`
                return { ...prev, [key]: prev[key as keyof typeof prev] + roundMarker }
              }
              return prev
            })
          }
        } else if (is_end) {
          setActiveAgent(null)
          
          // 实时辩论模式：标记消息完成
          if (debateMode === 'realtime_debate' && currentMessageIdRef.current) {
            const msgId = currentMessageIdRef.current
            setChatMessages(prev => prev.map(msg =>
              msg.id === msgId
                ? { ...msg, isStreaming: false, durationMs: Date.now() - new Date(msg.timestamp).getTime() }
                : msg
            ))
            currentMessageIdRef.current = null
          }
        } else if (is_chunk && content) {
          // 实时辩论模式：追加到当前消息
          if (debateMode === 'realtime_debate' && currentMessageIdRef.current) {
            setChatMessages(prev => prev.map(msg => 
              msg.id === currentMessageIdRef.current 
                ? { ...msg, content: msg.content + content }
                : msg
            ))
          }
          
          // 旧逻辑：分栏模式
          setStreamingContent(prev => {
            const key = agent === 'BullResearcher' ? 'bull' 
                      : agent === 'BearResearcher' ? 'bear'
                      : agent === 'InvestmentManager' ? 'manager'
                      : agent === 'QuickAnalyst' ? 'quick'
                      : null
            if (key) {
              return { ...prev, [key]: prev[key as keyof typeof prev] + content }
            }
            return prev
          })
        }
        
        // 处理 DataCollector 的非流式消息
        if (agent === 'DataCollector' && content && !is_chunk && debateMode === 'realtime_debate') {
          setChatMessages(prev => [...prev, {
            id: `data-collector-${Date.now()}`,
            role: 'data_collector' as ChatRole,
            content: content,
            timestamp: new Date()
          }])
        }
        break
        
      case 'result':
        // 最终结果
        setDebateResult({
          success: event.data.success || false,
          stock_code: stockCode,
          stock_name: stockName,
          mode: event.data.mode as any,
          bull_analysis: event.data.bull_analysis,
          bear_analysis: event.data.bear_analysis,
          final_decision: event.data.final_decision,
          quick_analysis: event.data.quick_analysis,
          debate_id: event.data.debate_id,
          execution_time: event.data.execution_time
        })
        setIsStreaming(false)
        setCurrentRound(null)
        
        // 保存分析结果到 store（用于历史恢复）
        saveAnalysisResult({
          bull: event.data.bull_analysis?.analysis,
          bear: event.data.bear_analysis?.analysis,
          manager: event.data.final_decision?.decision,
          quick: event.data.quick_analysis?.analysis,
          finalDecision: event.data.final_decision ? {
            rating: event.data.final_decision.rating,
            decision: event.data.final_decision.decision
          } : undefined,
          executionTime: event.data.execution_time
        })
        break
        
      case 'error':
        toast.error(`辩论失败: ${event.data.message}`)
        setIsStreaming(false)
        setCurrentRound(null)
        // 添加错误消息
        if (debateMode === 'realtime_debate') {
          setChatMessages(prev => [...prev, {
            id: 'system-error',
            role: 'system' as ChatRole,
            content: `❌ 发生错误: ${event.data.message}`,
            timestamp: new Date()
          }])
        }
        break
    }
  }, [stockCode, stockName, debateMode, agentToRole])

  // 追问失败收尾：清掉 pending 的「思考中…」占位并提示（上游异常原文只进控制台）
  const failFollowUpMessage = useCallback((detail: string) => {
    console.error('FollowUp failed:', detail)
    const friendly = /do request failed|InternalServerError|upstream|litellm/i.test(detail)
      ? '回复失败：模型服务暂时不可用，请稍后重试'
      : `回复失败：${detail.slice(0, 120)}`
    toast.error(friendly)
    const msgId = currentMessageIdRef.current
    if (msgId) {
      setChatMessages(prev => prev.map(msg => msg.id === msgId
        ? { ...msg, isStreaming: false, content: msg.content || '⚠️ 回复失败，模型服务暂时不可用，请稍后重试。' }
        : msg))
      currentMessageIdRef.current = null
    }
    setActiveAgent(null)
    setIsStreaming(false)
  }, [])

  // 处理追问 SSE 事件
  const handleFollowUpEvent = useCallback((event: SSEDebateEvent) => {
    console.log('FollowUp Event:', event.type, event.data)
    
    switch (event.type) {
      case 'task_plan':
        const plan = event.data as any
        setChatMessages(prev => [...prev, {
          id: `plan-${Date.now()}`,
          role: 'data_collector' as ChatRole,
          content: '',
          timestamp: new Date(),
          searchPlan: plan,
          searchStatus: 'pending'
        }])
        setIsStreaming(false) // 计划生成完就不再流式了，等待确认
        break

      case 'agent':
        const { agent, content, is_start, is_end, is_chunk } = event.data
        const chatRole = agentToRole(agent || '')
        
        if (is_start) {
          setActiveAgent(agent || null)
          // 创建新消息
          const newMsgId = `followup-${Date.now()}-${agent}`
          currentMessageIdRef.current = newMsgId
          setChatMessages(prev => [...prev, {
            id: newMsgId,
            role: chatRole,
            content: '',
            timestamp: new Date(),
            isStreaming: true
          }])
        } else if (is_end) {
          setActiveAgent(null)
          // 标记消息完成
          const msgId = currentMessageIdRef.current
          if (msgId) {
            setChatMessages(prev => prev.map(msg =>
              msg.id === msgId
                ? { ...msg, isStreaming: false, durationMs: Date.now() - new Date(msg.timestamp).getTime() }
                : msg
            ))
            currentMessageIdRef.current = null
          }
          setIsStreaming(false)
        } else if (is_chunk && content) {
          // 追加到当前消息
          if (currentMessageIdRef.current) {
            setChatMessages(prev => prev.map(msg => 
              msg.id === currentMessageIdRef.current 
                ? { ...msg, content: msg.content + content }
                : msg
            ))
          }
        }
        break
        
      case 'complete':
        setIsStreaming(false)
        break
        
      case 'error':
        failFollowUpMessage(String(event.data.message || '回复失败'))
        break
    }
  }, [agentToRole])

  // 处理用户发送消息（支持 @ 提及）
  const handleUserSendMessage = useCallback((content: string, mentions?: MentionTarget[], contextOverride?: string) => {
    // 添加用户消息到聊天
    const userMessage: ChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user' as ChatRole,
      content: content,
      timestamp: new Date()
    }
    setChatMessages(prev => [...prev, userMessage])
    
    // 同步到 Store
    if (currentSession) {
      addMessageToStore(userMessage)
    }
    
    // 角色名称映射
    const roleNames: Record<string, string> = {
      bull: t.debateHistory.roleNames.bull,
      bear: t.debateHistory.roleNames.bear,
      manager: t.debateHistory.roleNames.manager,
      data_collector: t.debateHistory.roleNames.data_collector,
      user: t.debateHistory.roleNames.user,
      system: t.stockDetail.history === '历史' ? '系统' : 'System'
    }
    
    // 构建上下文（从之前的聊天记录中提取）
    const contextSummary = contextOverride ?? chatMessages
      .filter(m => m.role !== 'system' && m.role !== 'user')
      .slice(-6) // 最近6条消息
      .map(m => `【${roleNames[m.role] || m.role}】${m.content.slice(0, 200)}`)
      .join('\n')
    
    // @ 提及决定回复智能体：优先结构化 mentions，其次解析问题文本中的 @ 名
    const agentMention = mentions?.find(m => m.type === 'agent')
    let targetAgent = agentMention?.id
    if (!targetAgent) {
      const lower = content.toLowerCase()
      if (content.includes('多方') || content.includes('看多') || lower.includes('@bull')) targetAgent = 'bull'
      else if (content.includes('空方') || content.includes('看空') || lower.includes('@bear')) targetAgent = 'bear'
      else if (content.includes('数据专员')) targetAgent = 'data_collector'
      else if (content.includes('投资经理') || content.includes('经理') || lower.includes('@manager')) targetAgent = 'manager'
    }

    // 开始流式请求
    setIsStreaming(true)
    
    const cancel = agentApi.followUp(
      {
        stock_code: stockCode,
        stock_name: stockName,
        question: content,
        target_agent: targetAgent,
        context: contextSummary
      },
      handleFollowUpEvent,
      (error) => {
        failFollowUpMessage(error.message)
      },
      () => {
        setIsStreaming(false)
      }
    )
    
    // 保存取消函数
    cancelStreamRef.current = cancel
  }, [stockCode, stockName, chatMessages, handleFollowUpEvent])

  // 抽屉底部输入框发送：并行/快速完成后的首次追问需带上多空结论作为上下文
  const handleDrawerComposerSend = useCallback((text: string, mentions?: MentionTarget[]) => {
    const q = text.trim()
    if (!q || isStreaming) return
    setFollowUpInput('')
    const hasUserMsg = chatMessages.some(m => m.role === 'user')
    if (!hasUserMsg && debateResult?.success) {
      const parts: string[] = []
      if (debateResult.bull_analysis?.analysis) parts.push(`【看多结论】${debateResult.bull_analysis.analysis.slice(0, 500)}`)
      if (debateResult.bear_analysis?.analysis) parts.push(`【看空结论】${debateResult.bear_analysis.analysis.slice(0, 500)}`)
      if (debateResult.quick_analysis?.analysis) parts.push(`【快速分析结论】${debateResult.quick_analysis.analysis.slice(0, 800)}`)
      if (debateResult.final_decision?.rating) parts.push(`【投资经理评级】${debateResult.final_decision.rating}`)
      handleUserSendMessage(q, mentions, parts.join('\n') || undefined)
    } else {
      handleUserSendMessage(q, mentions)
    }
  }, [isStreaming, chatMessages, debateResult, handleUserSendMessage])

  // 新建对话：清空消息与结果、取消进行中的流、开启新的会话记录
  const handleNewConversation = useCallback(() => {
    if (cancelStreamRef.current) {
      cancelStreamRef.current()
      cancelStreamRef.current = null
    }
    setIsStreaming(false)
    setActiveAgent(null)
    setCurrentRound(null)
    setChatMessages([])
    setDebateResult(null)
    setStreamingContent({ bull: '', bear: '', manager: '', quick: '' })
    setStreamPhase('')
    setFollowUpInput('')
    startSession(stockCode, stockName, debateMode)
  }, [stockCode, stockName, debateMode, startSession])

  // 处理确认搜索
  const handleConfirmSearch = useCallback((plan: any, msgId: string) => {
    // 更新消息状态为执行中
    setChatMessages(prev => prev.map(msg => 
      msg.id === msgId ? { ...msg, searchStatus: 'executing' } : msg
    ))
    
    setIsStreaming(true)
    
    // 执行搜索
    agentApi.executeSearch(
      plan,
      (event) => {
        if (event.type === 'agent') {
          // 搜索结果返回
          const { content } = event.data
          setChatMessages(prev => prev.map(msg => 
            msg.id === msgId 
              ? { ...msg, content: content || '', searchStatus: 'completed' } 
              : msg
          ))
          
          // 同步到 Store
          if (currentSession) {
            const updatedMsg = chatMessages.find(m => m.id === msgId)
            if (updatedMsg) {
              addMessageToStore({ ...updatedMsg, content: content || '', searchStatus: 'completed' })
            }
          }
        }
      },
      (error) => {
        toast.error(`搜索执行失败: ${error.message}`)
        setIsStreaming(false)
        setChatMessages(prev => prev.map(msg => 
          msg.id === msgId ? { ...msg, searchStatus: 'pending' } : msg
        ))
      },
      () => {
        setIsStreaming(false)
        // 先同步消息到 Store，再保存到后端
        syncMessages(chatMessagesRef.current)
        syncToBackend(stockCode)
      }
    )
  }, [stockCode, currentSession, chatMessages, addMessageToStore, syncMessages, syncToBackend])

  // 处理取消搜索
  const handleCancelSearch = useCallback((msgId: string) => {
    setChatMessages(prev => prev.map(msg => 
      msg.id === msgId ? { ...msg, searchStatus: 'cancelled' } : msg
    ))
    toast.info(t.stockDetail.searchCancelled)
  }, [])

  const handleStartDebate = useCallback((modeOverride?: 'parallel' | 'realtime_debate' | 'quick_analysis') => {
    const effectiveMode = typeof modeOverride === 'string' ? modeOverride : debateMode
    // 重置状态
    setDebateResult(null)
    setStreamingContent({ bull: '', bear: '', manager: '', quick: '' })
    setStreamPhase('')
    setActiveAgent(null)
    setCurrentRound(null)
    setChatMessages([]) // 重置聊天消息
    currentMessageIdRef.current = null
    setIsStreaming(true)
    
    // 创建新的辩论会话
    startSession(stockCode, stockName, effectiveMode)
    
    // 取消之前的流
    if (cancelStreamRef.current) {
      cancelStreamRef.current()
    }
    
    // 开始新的流式辩论
    const cancel = agentApi.runDebateStream(
      {
        stock_code: stockCode,
        stock_name: stockName,
        mode: effectiveMode as 'parallel' | 'realtime_debate' | 'quick_analysis',
        language: lang,
      },
      handleSSEEvent,
      (error) => {
        toast.error(`辩论失败: ${error.message}`)
        setIsStreaming(false)
        updateSessionStatus('interrupted')
      },
      () => {
        // 完成后保存分析结果并同步到后端
        console.log('🏁 Debate completed!')
        console.log('🏁 chatMessagesRef.current:', chatMessagesRef.current.length, 'messages')
        console.log('🏁 Message roles:', chatMessagesRef.current.map(m => m.role))
        
        setIsStreaming(false)
        updateSessionStatus('completed')
        // 使用 ref 获取最新的消息列表，批量同步到 Store
        syncMessages(chatMessagesRef.current)
        // 然后同步到后端
        syncToBackend(stockCode)
      }
    )
    
    cancelStreamRef.current = cancel
  }, [stockCode, stockName, debateMode, handleSSEEvent, startSession, syncMessages, syncToBackend])
  
  // 组件卸载时取消流
  useEffect(() => {
    return () => {
      if (cancelStreamRef.current) {
        cancelStreamRef.current()
      }
    }
  }, [])

  // 定期保存流式内容到 store（防止刷新丢失）
  useEffect(() => {
    if (!isStreaming) return
    
    const saveInterval = setInterval(() => {
      // 保存当前分析内容（并行/快速模式）
      if (streamingContent.bull || streamingContent.bear || streamingContent.manager || streamingContent.quick) {
        saveAnalysisResult({
          bull: streamingContent.bull || undefined,
          bear: streamingContent.bear || undefined,
          manager: streamingContent.manager || undefined,
          quick: streamingContent.quick || undefined
        })
      }
    }, 3000) // 每3秒保存一次
    
    return () => clearInterval(saveInterval)
  }, [isStreaming, streamingContent, saveAnalysisResult])

  // 实时辩论模式：同步所有完成的消息到 store
  useEffect(() => {
    if (debateMode !== 'realtime_debate' || chatMessages.length === 0 || !currentSession) return
    
    // 找出所有已完成但尚未在 Store 中的消息
    const storeMessageIds = new Set(currentSession.messages.map(m => m.id))
    const completedMessages = chatMessages.filter(m => 
      !m.isStreaming && // 已完成
      (m.content || m.searchPlan) && // 有内容
      !storeMessageIds.has(m.id) // 不在 Store 中
    )
    
    // 逐个添加到 Store
    for (const msg of completedMessages) {
      addMessageToStore(msg)
    }
  }, [chatMessages, debateMode, currentSession, addMessageToStore])

  // 定向爬取任务状态查询
  const { data: crawlStatus, refetch: refetchCrawlStatus } = useQuery({
    queryKey: ['stock', 'targeted-crawl-status', stockCode],
    queryFn: () => stockApi.getTargetedCrawlStatus(stockCode),
    enabled: crawlTask.status === 'running' || crawlTask.status === 'pending',
    refetchInterval: (crawlTask.status === 'running' || crawlTask.status === 'pending') ? 2000 : false, // pending/running 时每2秒轮询
    staleTime: 0,
  })

  // 监听爬取状态变化
  useEffect(() => {
    // 只在有状态且当前任务正在进行时处理
    if (crawlStatus && (crawlTask.status === 'running' || crawlTask.status === 'pending')) {
      // 重要：检查 task_id 是否匹配，避免使用旧任务的状态
      const isMatchingTask = !crawlTask.taskId || !crawlStatus.task_id || crawlTask.taskId === crawlStatus.task_id
      
      if (!isMatchingTask) {
        console.warn('Task ID mismatch, ignoring status update', { 
          currentTaskId: crawlTask.taskId, 
          statusTaskId: crawlStatus.task_id 
        })
        return
      }
      
      if (crawlStatus.status === 'completed') {
        setCrawlTask({ 
          status: 'completed', 
          taskId: crawlStatus.task_id,
          progress: { current: 100, total: 100, message: t.stockDetail.crawlComplete }
        })
        // 强制刷新新闻列表（忽略缓存）
        queryClient.resetQueries({ queryKey: ['stock', 'news', stockCode] })
        queryClient.resetQueries({ queryKey: ['stock', 'overview', stockCode] })
        queryClient.invalidateQueries({ queryKey: ['stock', 'sentiment-trend', stockCode] })
        // 立即重新获取
        queryClient.refetchQueries({ queryKey: ['stock', 'news', stockCode], type: 'all' })
        queryClient.refetchQueries({ queryKey: ['stock', 'overview', stockCode], type: 'all' })
        toast.success(`${t.stockDetail.crawlSuccess} ${crawlStatus.saved_count || 0} ${t.stockDetail.newsItems}`)
      } else if (crawlStatus.status === 'failed') {
        setCrawlTask({ 
          status: 'failed', 
          taskId: crawlStatus.task_id,
          error: crawlStatus.error_message || t.stockDetail.crawlFailed
        })
        toast.error(`${t.stockDetail.crawlFailed}: ${crawlStatus.error_message || t.stockDetail.unknownError}`)
      } else if (crawlStatus.status === 'running' || crawlStatus.status === 'pending') {
        // 更新进度和真实的 taskId
        setCrawlTask(prev => ({
          ...prev,
          status: crawlStatus.status as CrawlTaskStatus,
          taskId: crawlStatus.task_id || prev.taskId,
          progress: crawlStatus.progress || prev.progress
        }))
      }
    }
  }, [crawlStatus, crawlTask.status, crawlTask.taskId, stockCode, queryClient])

  // 页面加载时检查是否有进行中的任务
  useEffect(() => {
    const checkExistingTask = async () => {
      try {
        const status = await stockApi.getTargetedCrawlStatus(stockCode)
        // 只恢复正在运行或等待中的任务
        if (status && (status.status === 'running' || status.status === 'pending')) {
          setCrawlTask({
            status: status.status as CrawlTaskStatus,
            taskId: status.task_id,
            progress: status.progress
          })
        } else {
          // 其他状态（completed/failed/idle）重置为 idle
          setCrawlTask({ status: 'idle' })
        }
      } catch {
        // 没有进行中的任务，保持 idle 状态
        setCrawlTask({ status: 'idle' })
      }
    }
    checkExistingTask()
  }, [stockCode])

  // 定向爬取 Mutation
  const targetedCrawlMutation = useMutation({
    mutationFn: () => stockApi.startTargetedCrawl(stockCode, stockName),
    onSuccess: (data) => {
      if (data.success) {
        // 任务启动成功，设置为 pending 状态（后端已创建任务记录）
        setCrawlTask({ 
          status: 'pending', 
          taskId: data.task_id!,  // 现在 task_id 一定存在
          progress: { current: 0, total: 100, message: t.stockDetail.taskCreated }
        })
        toast.success(t.stockDetail.crawlTaskStarted)
        // 立即开始轮询（不需要延迟，因为任务记录已创建）
        refetchCrawlStatus()
      } else if (data.task_id) {
        // 已有正在进行的任务，恢复到该任务的状态
        setCrawlTask({ 
          status: 'running', 
          taskId: data.task_id,
          progress: { current: 0, total: 100, message: t.stockDetail.crawlingInProgress }
        })
        toast.info(t.stockDetail.crawlTaskExists)
        // 立即获取任务状态
        refetchCrawlStatus()
      } else {
        setCrawlTask({ status: 'failed', error: data.message })
        toast.error(`启动失败: ${data.message}`)
      }
    },
    onError: (error: Error) => {
      setCrawlTask({ status: 'failed', error: error.message })
      toast.error(`启动失败: ${error.message}`)
    },
  })

  const handleStartCrawl = () => {
    // 重置状态，清除之前的 taskId
    setCrawlTask({ status: 'pending', taskId: undefined })
    targetedCrawlMutation.mutate()
  }

  const handleStopCrawl = async () => {
    if (await confirmAction(t.stockDetail.stopCrawlConfirm, 'stop')) {
      try {
        // 调用后端 API 取消任务
        const result = await stockApi.cancelTargetedCrawl(stockCode)
        if (result.success) {
          setCrawlTask({ status: 'idle' })
          toast.info(result.message || t.stockDetail.crawlTaskStopped)
        } else {
          toast.error(result.message || t.stockDetail.crawlTaskStopFailed)
        }
      } catch (error: any) {
        console.error('Failed to cancel crawl task:', error)
        // 即使后端失败，也重置前端状态
      setCrawlTask({ status: 'idle' })
      toast.info(t.stockDetail.crawlTaskStopped)
      }
    }
  }

  // 清除新闻 Mutation
  const clearNewsMutation = useMutation({
    mutationFn: () => stockApi.clearStockNews(stockCode),
    onSuccess: (data) => {
      if (data.success) {
        toast.success(`${t.stockDetail.newsCleared} ${data.deleted_count || 0} ${t.stockDetail.newsItems}`)
        clearDay()
        queryClient.resetQueries({ queryKey: ['stock', 'sentiment-trend', stockCode] })
        // 强制刷新新闻列表
        queryClient.resetQueries({ queryKey: ['stock', 'news', stockCode] })
        queryClient.resetQueries({ queryKey: ['stock', 'overview', stockCode] })
        queryClient.refetchQueries({ queryKey: ['stock', 'news', stockCode], type: 'all' })
        queryClient.refetchQueries({ queryKey: ['stock', 'overview', stockCode], type: 'all' })
      } else {
        toast.error(`清除失败: ${data.message}`)
      }
    },
    onError: (error: Error) => {
      toast.error(`清除失败: ${error.message}`)
    },
  })

  const handleClearNews = async () => {
    if (await confirmAction(`${t.stockDetail.clearNewsConfirm}${stockName}${t.stockDetail.clearNewsConfirmEnd}`, 'clear')) {
      clearNewsMutation.mutate()
    }
  }

  const getSentimentLabel = (score: number | null) => {
    if (score === null) return t.stockDetail.unknown
    if (score > 0.3) return t.stockDetail.strongBull
    if (score > 0.1) return t.stockDetail.positive
    if (score < -0.3) return t.stockDetail.strongBear
    if (score < -0.1) return t.stockDetail.negative
    return t.stockDetail.neutral
  }

  // 复制内容到剪贴板
  const handleCopyContent = (content: string, label: string) => {
    navigator.clipboard.writeText(content).then(() => {
      toast.success(`${label}${t.stockDetail.copy}`)
    }).catch(() => {
      toast.error(`${t.stockDetail.copy}失败`)
    })
  }

  // 导出内容到本地文件
  const handleExportToFile = (content: string, filename: string) => {
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
    toast.success(`${t.stockDetail.export}成功`)
  }

  const followUpChatActive = debateMode !== 'realtime_debate' && chatMessages.some(m => m.role === 'user')
  const showChatRoom = (debateMode === 'realtime_debate' && (isStreaming || (debateResult?.mode === 'realtime_debate' && chatMessages.length > 0))) || followUpChatActive

  // 模式 chips：空态问候与完成后「再次分析」共用同一入口（点击模式直接开始）
  const renderModeChips = (align: 'center' | 'start') => {
    const chipCls = 'rounded-full border border-[var(--fh-border)] bg-[var(--fh-surface)] px-4 py-2 text-sm text-[var(--fh-text)] transition-colors hover:border-[var(--fh-accent)] hover:text-[var(--fh-accent)]'
    return (
      <div className={`mt-4 flex flex-wrap gap-2 ${align === 'center' ? 'justify-center' : 'justify-start'}`}>
        <button type="button" onClick={() => { setDebateMode('parallel'); handleStartDebate('parallel') }} className={chipCls}>
          {lang === 'zh' ? '并行分析 · 多空同时研判，经理汇总' : 'Parallel · bull vs bear, manager decides'}
        </button>
        <button type="button" onClick={() => { setDebateMode('realtime_debate'); handleStartDebate('realtime_debate') }} className={chipCls}>
          {lang === 'zh' ? '实时辩论 · 多轮交锋，可插话追问' : 'Live debate · multi-round, jump in anytime'}
        </button>
        <button type="button" onClick={() => { setDebateMode('quick_analysis'); handleStartDebate('quick_analysis') }} className={chipCls}>
          {lang === 'zh' ? '快速分析 · 单个分析师快速结论' : 'Quick analysis · single analyst verdict'}
        </button>
      </div>
    )
  }

  return (
    <div className="mx-auto min-h-full min-w-0 max-w-[1320px] bg-[var(--fh-bg)] px-[clamp(14px,4cqw,52px)] py-5 text-[var(--fh-text)]">
      {/* 顶部标题区 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-editorial text-xl font-semibold tracking-tight">{zh ? '个股分析' : 'Stock analysis'}</h1>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={toggleDebate}
            title={zh ? '智能体辩论' : 'Agent debate'}
            aria-label={lang === 'zh' ? '智能体辩论' : 'Agent debate'}
            aria-expanded={debateVisible}
            className={debateVisible
              ? 'relative inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--fh-accent-border)] bg-[var(--fh-accent-soft)] text-[var(--fh-accent)] focus:outline-none'
              : 'relative inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--fh-border)] bg-[var(--fh-surface)] text-[var(--fh-text-secondary)] transition-colors hover:bg-[var(--fh-surface-hover)] hover:text-[var(--fh-text)] focus:outline-none'}
          >
            <Swords className="h-4 w-4" />
            {isStreaming && (
              <span className="absolute right-1 top-1 h-2 w-2 animate-pulse rounded-full bg-[var(--fh-accent)]" />
            )}
          </button>
          {historySessions.length > 0 && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowHistorySidebar(true)}
              className="h-9 gap-2 rounded-lg border-[var(--fh-accent-border)] bg-[var(--fh-accent-soft)] text-xs font-medium text-[var(--fh-accent)] hover:bg-[var(--fh-accent-soft)]/80"
            >
              <History className="h-3.5 w-3.5" />
              {t.stockDetail.history} ({historySessions.length})
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate('/stock')}
            className="h-9 gap-2 rounded-lg border-[var(--fh-border)] bg-[var(--fh-surface)] text-xs font-medium text-[var(--fh-text)] hover:bg-[var(--fh-surface-hover)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {t.stockDetail.backToSearch}
          </Button>
        </div>
      </div>

      <div className="mt-6 flex min-w-0 flex-col gap-6">
      {/* 知识图谱卡片 */}
      {showKnowledgeGraph && knowledgeGraph && knowledgeGraph.graph_exists && (
        <Card className="order-last min-w-0 border-[var(--fh-border)] [overflow-wrap:anywhere]">
          <CardHeader>
            <div className="flex items-start justify-between">
              <div>
                <CardTitle className="flex items-center gap-2 text-[var(--fh-text)]">
                  <Network className="h-4 w-4 text-[var(--fh-accent)]" />
                  {t.stockDetail.knowledgeGraph}
                </CardTitle>
                <CardDescription className="mt-1">
                  {t.stockDetail.knowledgeGraphDesc}
                </CardDescription>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => refetchKG()}
                className="h-8 px-2"
                title={zh ? '刷新图谱' : 'Refresh knowledge graph'}
              >
                <RefreshCw className={`h-3.5 w-3.5 text-[var(--fh-accent)] ${kgLoading ? 'animate-spin' : ''}`} />
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {/* 名称变体 */}
            {knowledgeGraph.name_variants && knowledgeGraph.name_variants.length > 0 && (
              <div>
                <p className="mb-1 text-xs text-[var(--fh-text-secondary)]">{t.stockDetail.nameVariants}</p>
                <div className="flex flex-wrap gap-1">
                  {knowledgeGraph.name_variants.map((variant, idx) => (
                    <Badge key={idx} variant="outline" className="max-w-full bg-[var(--fh-surface)] text-xs text-[var(--fh-text)]">
                      {variant}
                    </Badge>
                  ))}
                </div>
              </div>
            )}
            
            {/* 业务线 */}
            {knowledgeGraph.businesses && knowledgeGraph.businesses.length > 0 && (
              <div>
                <p className="mb-1 text-xs text-[var(--fh-text-secondary)]">{t.stockDetail.mainBusiness}</p>
                <div className="flex flex-wrap gap-1">
                  {knowledgeGraph.businesses
                    .filter(b => b.status === 'active')
                    .slice(0, 5)
                    .map((business, idx) => (
                      <Badge 
                        key={idx} 
                        className={`text-xs ${
                          business.type === 'new'
                            ? 'bg-[var(--fh-down-soft)] text-[var(--fh-down)]'
                            : 'bg-[var(--fh-accent-soft)] text-[var(--fh-accent)]'
                        }`}
                        title={business.description || business.name}
                      >
                        {business.type === 'new' && '🆕 '}
                        {business.name}
                      </Badge>
                    ))}
                </div>
              </div>
            )}
            
            {/* 关联概念 */}
            {knowledgeGraph.concepts && knowledgeGraph.concepts.length > 0 && (
              <div>
                <p className="mb-1 text-xs text-[var(--fh-text-secondary)]">{t.stockDetail.relatedConcepts}</p>
                <div className="flex flex-wrap gap-1">
                  {knowledgeGraph.concepts.slice(0, 6).map((concept, idx) => (
                    <Badge key={idx} className="text-xs bg-[var(--fh-accent-soft)] text-[var(--fh-accent)]">
                      {concept}
                    </Badge>
                  ))}
                </div>
              </div>
            )}
            
            {/* 检索策略 */}
            {knowledgeGraph.search_queries && knowledgeGraph.search_queries.length > 0 && (
              <div>
                <p className="mb-1 text-xs text-[var(--fh-text-secondary)]">{t.stockDetail.concurrentQueries}（{knowledgeGraph.search_queries.length}{t.stockDetail.items}）</p>
                <div className="max-h-20 overflow-y-auto rounded bg-[var(--fh-surface)] p-2 text-xs text-[var(--fh-text-secondary)]">
                  {knowledgeGraph.search_queries.slice(0, 3).map((query, idx) => (
                    <div key={idx} className="truncate">• {query}</div>
                  ))}
                  {knowledgeGraph.search_queries.length > 3 && (
                    <div className="text-[var(--fh-text-secondary)]">… {t.stockDetail.remaining} {knowledgeGraph.search_queries.length - 3} {t.stockDetail.items}</div>
                  )}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

        <section id="kline" aria-label={t.stockDetail.kline} className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 className="text-lg font-semibold [overflow-wrap:anywhere]">{stockName}</h2>
            {stockName !== stockCode && <span className="font-mono-num text-xs text-[var(--fh-text-secondary)]">{stockCode}</span>}
            {latest && (
              <>
                <div className="font-mono-num flex flex-wrap items-baseline gap-x-3 text-sm font-semibold"
                  style={{ color: direction > 0 ? 'var(--fh-up)' : direction < 0 ? 'var(--fh-down)' : 'var(--fh-text)' }}>
                  <span className="text-xl"><span className="sr-only">{zh ? '最近价' : 'Last price'}</span>¥{latest.close.toFixed(2)}</span>
                  <span>
                    {!daily && <span className="mr-1 text-xs font-normal text-[var(--fh-text-secondary)]">{zh ? '较上根' : 'vs prior bar'}</span>}
                    {amount == null ? '' : signed(amount)} {percent == null ? '—' : `${signed(percent)}%`}
                  </span>
                </div>
                <span className="text-xs tabular-nums text-[var(--fh-text-secondary)]">
                  {zh ? '成交量' : 'Volume'} {latest.volume.toLocaleString(zh ? 'zh-CN' : 'en-US')} {zh ? '手' : 'lots'}
                </span>
                <span className="text-xs tabular-nums text-[var(--fh-text-secondary)]">
                  {zh ? '数据截至' : 'As of'} {daily ? latest.date.slice(0, 10) : `${latest.date} UTC+8`}
                </span>
              </>
            )}
          </div>
          <div className="my-2 flex flex-wrap items-center gap-x-1 gap-y-1 text-xs text-[var(--fh-text-secondary)]">
            {PERIOD_OPTIONS.map(option => (
              <button key={option.value} type="button" aria-pressed={option.value === klinePeriod}
                onClick={() => setKlinePeriod(option.value)}
                className="h-8 rounded-md px-2 hover:bg-[var(--fh-surface-hover)] aria-pressed:bg-[var(--fh-accent-soft)] aria-pressed:font-semibold aria-pressed:text-[var(--fh-accent)]">
                {option.label}
              </button>
            ))}
            {daily && (
              <select aria-label={t.stockDetail.adjust} value={klineAdjust} title={ADJUST_OPTIONS.find(o => o.value === klineAdjust)?.tip}
                onChange={event => setKlineAdjust(event.target.value as KLineAdjust)}
                className="h-8 max-w-full rounded-md bg-[var(--fh-bg)] px-1">
                {ADJUST_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            )}
            <div className="ml-auto flex items-center gap-1">
              <button type="button" onClick={() => refetchKline()} disabled={klineFetching}
                aria-label={zh ? '刷新行情' : 'Refresh chart'} className="rounded-md p-2 hover:bg-[var(--fh-surface-hover)]">
                <RefreshCw size={14} className={klineFetching ? 'animate-spin' : ''} />
              </button>
              <button type="button" onClick={() => setChartExpanded(v => !v)} aria-pressed={chartExpanded}
                disabled={!latest} className="inline-flex items-center gap-1.5 rounded-md p-2 hover:bg-[var(--fh-surface-hover)] disabled:opacity-50">
                {chartExpanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                {chartExpanded ? (zh ? '还原' : 'Restore') : (zh ? '放大' : 'Enlarge')}
              </button>
            </div>
          </div>
          {klineError && latest && <p role="alert" className="text-xs text-[var(--fh-danger)]">{zh ? '刷新失败，图表为上次读取的行情。' : 'Refresh failed. Showing previous prices.'}</p>}
          {klineLoading ? (
            <div role="status" className="flex h-72 items-center justify-center gap-2 text-sm text-[var(--fh-text-secondary)]">
              <Loader2 className="h-4 w-4 animate-spin" />{zh ? '正在加载行情' : 'Loading prices'}
            </div>
          ) : latest ? (
            <>
              <KLineChart data={bars} height={chartExpanded ? 'max(510px, 70dvh)' : 'clamp(295px, 44cqw, 440px)'}
                showMA={daily} period={klinePeriod} expanded={chartExpanded} markers={markers} focus={chartFocus}
                onMarkerClick={({ day, dataIndex }) => selectDay(day, dataIndex)} />
              {!newsLoading && !newsError && (
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-[var(--fh-text-secondary)]">
                  {markers.length > 0 ? (
                    <>
                      <span className="h-2 w-2 rounded-full bg-[var(--fh-accent)]" />
                      {daily ? (zh ? '当日报道' : 'Reports by date') : (zh ? '当日报道 · 按同日最近 K 线定位' : 'Reports · nearest bar on the same day')}
                    </>
                  ) : (zh ? '当前行情区间暂无匹配报道' : 'No matching reports in this range')}
                </div>
              )}
            </>
          ) : (
            <div className="flex h-64 flex-col items-center justify-center gap-2 text-sm text-[var(--fh-text-secondary)]">
              <BarChart3 className="h-8 w-8 opacity-50" />
              <p>{klineError ? (zh ? '行情读取失败' : 'Could not load prices') : t.stockDetail.noKline}</p>
              <button onClick={() => refetchKline()} className="text-[var(--fh-accent)]">{zh ? '重试' : 'Retry'}</button>
            </div>
          )}
        </section>

        <ResearchPanel title={lang === 'zh' ? '智能体辩论' : 'Agent debate'} open={debateVisible} onClose={toggleDebate} wide={drawerWide}>
      {/* Bull vs Bear 辩论对话框 */}
        <div className="flex h-full flex-col overflow-hidden rounded-2xl border border-[var(--fh-border)] bg-[var(--fh-surface)] shadow-[0_8px_32px_-12px_rgba(15,23,42,0.22)]">
          {/* 对话框头部：小图标+标题（左） / 面板控制组（右） */}
          <div className="flex h-10 items-center justify-between gap-2 border-b border-[var(--fh-border)] px-3">
            <div className="flex min-w-0 items-center gap-1.5">
              <Swords className="h-4 w-4 shrink-0 text-[var(--fh-text-secondary)]" />
              <span className="truncate text-[13px] font-medium text-[var(--fh-text)]">{lang === 'zh' ? '智能体辩论' : 'Agent Debate'}</span>
              <span className="shrink-0 font-mono text-[11px] text-[var(--fh-text-secondary)]">{stockCode}</span>
            </div>
            <div className="flex shrink-0 items-center gap-0.5">
              <button
                type="button"
                onClick={() => setDrawerWide(v => !v)}
                aria-label={drawerWide ? (lang === 'zh' ? '收起面板宽度' : 'Narrow panel') : (lang === 'zh' ? '加宽面板' : 'Widen panel')}
                className={drawerWide
                  ? 'inline-flex h-7 w-7 items-center justify-center rounded-md bg-[var(--fh-accent-soft)] text-[var(--fh-accent)] ring-1 ring-inset ring-[var(--fh-accent-border)] transition-colors focus:outline-none'
                  : 'inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--fh-text-secondary)] transition-colors hover:bg-[var(--fh-surface-hover)] hover:text-[var(--fh-text)] focus:outline-none'}
              >
                {drawerWide ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={() => setThemePref(themePref === 'system' ? 'light' : themePref === 'light' ? 'dark' : 'system')}
                aria-label={lang === 'zh' ? '切换主题' : 'Switch theme'}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--fh-text-secondary)] transition-colors hover:bg-[var(--fh-surface-hover)] hover:text-[var(--fh-text)] focus:outline-none"
              >
                {themePref === 'system' ? <Monitor className="h-4 w-4" /> : themePref === 'dark' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={toggleDebate}
                aria-label={lang === 'zh' ? '收起智能体面板' : 'Collapse agent panel'}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--fh-text-secondary)] transition-colors hover:bg-[var(--fh-surface-hover)] hover:text-[var(--fh-text)] focus:outline-none"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
          {/* 内容滚动区 */}
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
          {/* 流式辩论进行中 - 实时显示内容 */}
          {isStreaming && (
            <>
              {/* 阶段指示器 - 仅非聊天室模式显示 */}
              {debateMode !== 'realtime_debate' && (
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin text-blue-500" />
                    <span className="text-sm text-blue-600 font-medium">
                      {streamPhase === 'start' && (t.stockDetail.history === '历史' ? '正在初始化...' : 'Initializing...')}
                      {streamPhase === 'data_collection' && (t.stockDetail.history === '历史' ? '📊 数据专员正在搜集资料...' : '📊 Data Collector is gathering materials...')}
                      {streamPhase === 'analyzing' && `${t.stockDetail.quickAnalysis || 'Quick Analysis'}...`}
                      {streamPhase === 'parallel_analysis' && `Bull/Bear ${t.stockDetail.parallelAnalysis}...`}
                      {streamPhase === 'debate' && `${t.stockDetail.realtimeDebate}...`}
                      {streamPhase === 'decision' && `⚖️ ${t.stockDetail.managerDecision}...`}
                      {streamPhase === 'complete' && (t.stockDetail.history === '历史' ? '✅ 分析完成' : '✅ Analysis Complete')}
                    </span>
                  </div>
                </div>
              )}

              {/* 快速分析模式 - 流式显示 */}
              {debateMode === 'quick_analysis' && (
                <Card className="border-[var(--fh-border)]">
                  <CardHeader className="pb-3">
                    <CardTitle className="flex items-center gap-2 text-blue-700">
                      <div className={`w-10 h-10 rounded-full bg-blue-100 flex items-center justify-center ${activeAgent === 'QuickAnalyst' ? 'animate-pulse ring-2 ring-blue-400' : ''}`}>
                        <Activity className="w-5 h-5 text-blue-600" />
                      </div>
                      {t.stockDetail.quickAnalysis || 'Quick Analysis'}
                      {activeAgent === 'QuickAnalyst' && <span className="text-xs bg-blue-200 px-2 py-0.5 rounded animate-pulse">{t.stockDetail.history === '历史' ? '输出中...' : 'Outputting...'}</span>}
                    </CardTitle>
                    <CardDescription>
                      <Bot className="w-3 h-3 inline mr-1" />
                      QuickAnalyst · {t.stockDetail.quickAnalysis || 'Quick Analysis'}
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    {streamingContent.quick ? (
                      <div className="fh-markdown max-w-none prose-headings:text-blue-800">
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>
                          {streamingContent.quick}
                        </ReactMarkdown>
                        {activeAgent === 'QuickAnalyst' && <span className="inline-block w-2 h-4 bg-blue-500 animate-pulse ml-1" />}
                      </div>
                    ) : (
                      <div className="flex flex-col items-center justify-center py-12 text-gray-500">
                        <Loader2 className="w-10 h-10 animate-spin text-blue-500 mb-4" />
                        <p className="text-sm font-medium">{t.stockDetail.waitingAnalysis}</p>
                      </div>
                    )}
                  </CardContent>
                </Card>
              )}

              {/* 实时辩论模式 - 聊天室界面 */}
              {debateMode === 'realtime_debate' && (
                <div className="shrink-0">
                <DebateChatRoom
                  messages={chatMessages}
                  onSendMessage={handleUserSendMessage}
                  isDebating={isStreaming}
                  currentRound={currentRound}
                  activeAgent={activeAgent}
                  stockName={stockName}
                  onNewConversation={handleNewConversation}
                    historySessions={historySessions}
                    onLoadSession={(sessionId) => {
                      const session = loadSession(stockCode, sessionId)
                      if (session) {
                        setChatMessages(session.messages)
                        toast.success(t.stockDetail.historySessionLoaded)
                      }
                    }}
                    onClearHistory={() => {
                      clearStockHistory(stockCode)
                      toast.success(t.stockDetail.allHistoryCleared)
                    }}
                    onConfirmSearch={handleConfirmSearch}
                    onCancelSearch={handleCancelSearch}
                />
                </div>
              )}

              {/* 并行模式 - 分栏显示 */}
              {debateMode === 'parallel' && (
                <div className="fh-debate-pair">
                  {/* 看多观点 - 流式 */}
                  <Card className={`bg-white/90 border-l-4 border-l-emerald-500 ${activeAgent === 'BullResearcher' ? 'ring-2 ring-emerald-400' : ''}`}>
                    <CardHeader className="pb-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex-1">
                          <CardTitle className="flex items-center gap-2 text-emerald-700">
                            <div className={`w-8 h-8 rounded-full bg-emerald-100 flex items-center justify-center ${activeAgent === 'BullResearcher' ? 'animate-pulse' : ''}`}>
                              <ThumbsUp className="w-4 h-4 text-emerald-600" />
                            </div>
                            {t.stockDetail.bullView}
                            {activeAgent === 'BullResearcher' && <span className="text-xs bg-emerald-200 px-2 py-0.5 rounded animate-pulse">{t.stockDetail.outputting}</span>}
                          </CardTitle>
                          <CardDescription>
                            <Bot className="w-3 h-3 inline mr-1" />
                            BullResearcher · {t.stockDetail.bullView}
                          </CardDescription>
                        </div>
                        {/* 操作按钮组 */}
                        {streamingContent.bull && (
                          <div className="flex items-center gap-1">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleCopyContent(streamingContent.bull, t.stockDetail.bullView)}
                              className="h-8 px-2"
                              title={t.stockDetail.copy}
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleExportToFile(
                                streamingContent.bull, 
                                `${stockName}_${t.stockDetail.bullView}_${new Date().toISOString().slice(0,10)}.md`
                              )}
                              className="h-8 px-2"
                              title={t.stockDetail.export}
                            >
                              <FileDown className="w-3.5 h-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleStartDebate()}
                              disabled={isStreaming}
                              className="h-8 px-2"
                              title={t.stockDetail.regenerate}
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                            </Button>
                          </div>
                        )}
                      </div>
                    </CardHeader>
                    <CardContent>
                      {streamingContent.bull ? (
                        <div className="fh-markdown fh-stream-scroll max-w-none prose-headings:text-emerald-800 max-h-96 overflow-y-auto">
                          <ReactMarkdown remarkPlugins={[remarkGfm]}>
                            {streamingContent.bull}
                          </ReactMarkdown>
                          {activeAgent === 'BullResearcher' && <span className="inline-block w-2 h-4 bg-emerald-500 animate-pulse ml-1" />}
                        </div>
                      ) : (
                        <div className="flex flex-col items-center justify-center py-12 text-gray-500">
                          <Loader2 className="w-8 h-8 animate-spin text-emerald-500 mb-4" />
                          <p className="text-sm">等待分析...</p>
                        </div>
                      )}
                    </CardContent>
                  </Card>

                  {/* 看空观点 - 流式 */}
                  <Card className={`bg-white/90 border-l-4 border-l-rose-500 ${activeAgent === 'BearResearcher' ? 'ring-2 ring-rose-400' : ''}`}>
                    <CardHeader className="pb-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex-1">
                          <CardTitle className="flex items-center gap-2 text-rose-700">
                            <div className={`w-8 h-8 rounded-full bg-rose-100 flex items-center justify-center ${activeAgent === 'BearResearcher' ? 'animate-pulse' : ''}`}>
                              <ThumbsDown className="w-4 h-4 text-rose-600" />
                            </div>
                            {t.stockDetail.bearView}
                            {activeAgent === 'BearResearcher' && <span className="text-xs bg-rose-200 px-2 py-0.5 rounded animate-pulse">{t.stockDetail.outputting}</span>}
                          </CardTitle>
                          <CardDescription>
                            <Bot className="w-3 h-3 inline mr-1" />
                            BearResearcher · {t.stockDetail.bearView}
                          </CardDescription>
                        </div>
                        {/* 操作按钮组 */}
                        {streamingContent.bear && (
                          <div className="flex items-center gap-1">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleCopyContent(streamingContent.bear, t.stockDetail.bearView)}
                              className="h-8 px-2"
                              title={t.stockDetail.copy}
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleExportToFile(
                                streamingContent.bear, 
                                `${stockName}_${t.stockDetail.bearView}_${new Date().toISOString().slice(0,10)}.md`
                              )}
                              className="h-8 px-2"
                              title={t.stockDetail.export}
                            >
                              <FileDown className="w-3.5 h-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleStartDebate()}
                              disabled={isStreaming}
                              className="h-8 px-2"
                              title={t.stockDetail.regenerate}
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                            </Button>
                          </div>
                        )}
                      </div>
                    </CardHeader>
                    <CardContent>
                      {streamingContent.bear ? (
                        <div className="fh-markdown fh-stream-scroll max-w-none prose-headings:text-rose-800 max-h-96 overflow-y-auto">
                          <ReactMarkdown remarkPlugins={[remarkGfm]}>
                            {streamingContent.bear}
                          </ReactMarkdown>
                          {activeAgent === 'BearResearcher' && <span className="inline-block w-2 h-4 bg-rose-500 animate-pulse ml-1" />}
                        </div>
                      ) : (
                        <div className="flex flex-col items-center justify-center py-12 text-gray-500">
                          <Loader2 className="w-8 h-8 animate-spin text-rose-500 mb-4" />
                          <p className="text-sm">等待分析...</p>
                        </div>
                      )}
                    </CardContent>
                  </Card>

                  {/* 投资经理决策 - 流式 */}
                  <Card className={`border-[var(--fh-accent-border)] ${activeAgent === 'InvestmentManager' ? 'ring-2 ring-[var(--fh-accent)]' : ''}`}>
                    <CardHeader className="pb-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex-1">
                          <CardTitle className="flex items-center gap-2 text-indigo-700">
                            <div className={`w-10 h-10 rounded-full bg-indigo-100 flex items-center justify-center ${activeAgent === 'InvestmentManager' ? 'animate-pulse' : ''}`}>
                              <Scale className="w-5 h-5 text-indigo-600" />
                            </div>
                            {t.stockDetail.managerDecision}
                            {activeAgent === 'InvestmentManager' && <span className="text-xs bg-indigo-200 px-2 py-0.5 rounded animate-pulse">{t.stockDetail.deciding}</span>}
                          </CardTitle>
                          <CardDescription>
                            <Bot className="w-3 h-3 inline mr-1" />
                            InvestmentManager · {t.stockDetail.managerDecision}
                          </CardDescription>
                        </div>
                        {/* 操作按钮组 */}
                        {streamingContent.manager && (
                          <div className="flex items-center gap-1">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleCopyContent(streamingContent.manager, t.stockDetail.managerDecision)}
                              className="h-8 px-2"
                              title={t.stockDetail.copy}
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleExportToFile(
                                streamingContent.manager, 
                                `${stockName}_${t.stockDetail.managerDecision}_${new Date().toISOString().slice(0,10)}.md`
                              )}
                              className="h-8 px-2"
                              title={t.stockDetail.export}
                            >
                              <FileDown className="w-3.5 h-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleStartDebate()}
                              disabled={isStreaming}
                              className="h-8 px-2"
                              title={t.stockDetail.regenerate}
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                            </Button>
                          </div>
                        )}
                      </div>
                    </CardHeader>
                    <CardContent>
                      {streamingContent.manager ? (
                        <div className="fh-markdown max-w-none prose-headings:text-indigo-800">
                          <ReactMarkdown remarkPlugins={[remarkGfm]}>
                            {streamingContent.manager}
                          </ReactMarkdown>
                          {activeAgent === 'InvestmentManager' && <span className="inline-block w-2 h-4 bg-indigo-500 animate-pulse ml-1" />}
                        </div>
                      ) : (
                        <div className="flex flex-col items-center justify-center py-8 text-gray-500">
                          <Loader2 className="w-10 h-10 animate-spin text-indigo-500 mb-4" />
                          <p className="text-sm font-medium">{t.stockDetail.waitingDecision}</p>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                </div>
              )}
            </>
          )}

          {/* 辩论结果 */}
          {!debateMutation.isPending && debateResult && debateResult.success && (
            <>
              {/* 快速分析结果 */}
              {debateMode === 'quick_analysis' && debateResult.mode === 'quick_analysis' && debateResult.quick_analysis && (
                <Card className="border-[var(--fh-border)]">
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-blue-800">
                      <div className="w-10 h-10 rounded-full bg-blue-100 flex items-center justify-center">
                        <Activity className="w-5 h-5 text-blue-600" />
                      </div>
                      {t.stockDetail.quickAnalysis} {t.stockDetail.result}
                    </CardTitle>
                    <CardDescription className="flex items-center gap-4">
                      <span>
                        <Bot className="w-3 h-3 inline mr-1" />
                        QuickAnalyst · {t.stockDetail.quickAnalysis}
                      </span>
                      {debateResult.execution_time && (
                        <span className="text-xs bg-blue-100 px-2 py-0.5 rounded">
                          {t.stockDetail.executionTime} {debateResult.execution_time.toFixed(1)}s
                        </span>
                      )}
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="fh-markdown max-w-none prose-headings:text-blue-800 prose-headings:font-semibold">
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>
                        {debateResult.quick_analysis.analysis || t.stockDetail.analysisComplete}
                      </ReactMarkdown>
                    </div>
                  </CardContent>
                </Card>
              )}

              {/* 实时辩论结果 - 显示聊天室 */}
              {debateMode === 'realtime_debate' && debateResult.mode === 'realtime_debate' && chatMessages.length > 0 && (
                <div className="space-y-4 xl:shrink-0">
                  <DebateChatRoom
                    messages={chatMessages}
                    onSendMessage={handleUserSendMessage}
                    isDebating={false}
                    currentRound={null}
                    activeAgent={null}
                    stockName={stockName}
                    onNewConversation={handleNewConversation}
                    historySessions={historySessions}
                    onLoadSession={(sessionId) => {
                      const session = loadSession(stockCode, sessionId)
                      if (session) {
                        setChatMessages(session.messages)
                        toast.success(t.stockDetail.historySessionLoaded)
                      }
                    }}
                    onClearHistory={() => {
                      clearStockHistory(stockCode)
                      toast.success(t.stockDetail.allHistoryCleared)
                    }}
                    onConfirmSearch={handleConfirmSearch}
                    onCancelSearch={handleCancelSearch}
                  />
                  {/* 投资经理决策摘要 */}
                  {debateResult.final_decision && (
                    <Card className="border-[var(--fh-accent-border)]">
                      <CardHeader>
                        <CardTitle className="flex items-center gap-2 text-blue-800">
                          <div className="w-10 h-10 rounded-full bg-blue-100 flex items-center justify-center">
                            <Scale className="w-5 h-5 text-blue-600" />
                          </div>
                          📊 {t.stockDetail.managerDecision}
                          {debateResult.final_decision?.rating && (
                            <Badge 
                              className={`ml-2 ${
                                debateResult.final_decision.rating === '强烈推荐' || debateResult.final_decision.rating === '推荐' ||
                                debateResult.final_decision.rating === t.stockDetail.stronglyRec || debateResult.final_decision.rating === t.stockDetail.recommend ||
                                debateResult.final_decision.rating === 'Strongly Recommend' || debateResult.final_decision.rating === 'Recommend'
                                  ? 'bg-emerald-500' 
                                  : debateResult.final_decision.rating === '中性' || debateResult.final_decision.rating === 'Neutral'
                                  ? 'bg-amber-500'
                                  : 'bg-rose-500'
                              }`}
                            >
                              {debateResult.final_decision.rating}
                            </Badge>
                          )}
                        </CardTitle>
                      </CardHeader>
                    </Card>
                  )}
                </div>
              )}

              {/* 并行分析结果 */}
              {debateMode === 'parallel' && (debateResult.mode === 'parallel' || !debateResult.mode) && (
                <div className="fh-debate-pair">
                  {/* 看多观点 */}
                  <Card className="bg-white/90 border-l-4 border-l-emerald-500">
                    <CardHeader className="pb-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex-1">
                          <CardTitle className="flex items-center gap-2 text-emerald-700">
                            <div className="w-8 h-8 rounded-full bg-emerald-100 flex items-center justify-center">
                              <ThumbsUp className="w-4 h-4 text-emerald-600" />
                            </div>
                            {t.stockDetail.bullView}
                          </CardTitle>
                          <CardDescription>
                            <Bot className="w-3 h-3 inline mr-1" />
                            {debateResult.bull_analysis?.agent_name || 'BullResearcher'} · {t.stockDetail.bullResearcher}
                          </CardDescription>
                        </div>
                        {/* 操作按钮组 */}
                        <div className="flex items-center gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleCopyContent(debateResult.bull_analysis?.analysis || '', t.stockDetail.bullView)}
                            className="h-8 px-2"
                            title={t.stockDetail.copy}
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleExportToFile(
                              debateResult.bull_analysis?.analysis || '', 
                              `${stockName}_${t.stockDetail.bullView}_${new Date().toISOString().slice(0,10)}.md`
                            )}
                            className="h-8 px-2"
                            title={t.stockDetail.export}
                          >
                            <FileDown className="w-3.5 h-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleStartDebate()}
                            className="h-8 px-2"
                            title={t.stockDetail.regenerate}
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      </div>
                    </CardHeader>
                    <CardContent>
                      <div className="fh-markdown max-w-none prose-headings:text-emerald-800 prose-headings:font-semibold">
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>
                          {debateResult.bull_analysis?.analysis || t.stockDetail.analysisGenerating}
                        </ReactMarkdown>
                      </div>
                    </CardContent>
                  </Card>

                  {/* 看空观点 */}
                  <Card className="bg-white/90 border-l-4 border-l-rose-500">
                    <CardHeader className="pb-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex-1">
                          <CardTitle className="flex items-center gap-2 text-rose-700">
                            <div className="w-8 h-8 rounded-full bg-rose-100 flex items-center justify-center">
                              <ThumbsDown className="w-4 h-4 text-rose-600" />
                            </div>
                            {t.stockDetail.bearView}
                          </CardTitle>
                          <CardDescription>
                            <Bot className="w-3 h-3 inline mr-1" />
                            {debateResult.bear_analysis?.agent_name || 'BearResearcher'} · {t.stockDetail.bearResearcher}
                          </CardDescription>
                        </div>
                        {/* 操作按钮组 */}
                        <div className="flex items-center gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleCopyContent(debateResult.bear_analysis?.analysis || '', t.stockDetail.bearView)}
                            className="h-8 px-2"
                            title={t.stockDetail.copy}
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleExportToFile(
                              debateResult.bear_analysis?.analysis || '', 
                              `${stockName}_${t.stockDetail.bearView}_${new Date().toISOString().slice(0,10)}.md`
                            )}
                            className="h-8 px-2"
                            title={t.stockDetail.export}
                          >
                            <FileDown className="w-3.5 h-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleStartDebate()}
                            className="h-8 px-2"
                            title={t.stockDetail.regenerate}
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      </div>
                    </CardHeader>
                    <CardContent>
                      <div className="fh-markdown max-w-none prose-headings:text-rose-800 prose-headings:font-semibold">
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>
                          {debateResult.bear_analysis?.analysis || t.stockDetail.analysisGenerating}
                        </ReactMarkdown>
                      </div>
                    </CardContent>
                  </Card>

                  {/* 最终决策 */}
                  <Card className="border-[var(--fh-accent-border)]">
                    <CardHeader>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex-1">
                          <CardTitle className="flex items-center gap-2 text-blue-800">
                            <div className="w-10 h-10 rounded-full bg-blue-100 flex items-center justify-center">
                              <Scale className="w-5 h-5 text-blue-600" />
                            </div>
                            {t.stockDetail.managerDecision}
                            {debateResult.final_decision?.rating && (
                              <Badge 
                                className={`ml-2 ${
                                  debateResult.final_decision.rating === '强烈推荐' || debateResult.final_decision.rating === '推荐' ||
                                  debateResult.final_decision.rating === t.stockDetail.stronglyRec || debateResult.final_decision.rating === t.stockDetail.recommend ||
                                  debateResult.final_decision.rating === 'Strongly Recommend' || debateResult.final_decision.rating === 'Recommend'
                                    ? 'bg-emerald-500'
                                    : debateResult.final_decision.rating === '回避' || debateResult.final_decision.rating === '谨慎' ||
                                      debateResult.final_decision.rating === t.stockDetail.avoid || debateResult.final_decision.rating === t.stockDetail.caution ||
                                      debateResult.final_decision.rating === 'Avoid' || debateResult.final_decision.rating === 'Caution'
                                    ? 'bg-rose-500'
                                    : 'bg-amber-500'
                                }`}
                              >
                                {debateResult.final_decision.rating}
                              </Badge>
                            )}
                          </CardTitle>
                          <CardDescription className="flex items-center gap-4">
                            <span>
                              <Bot className="w-3 h-3 inline mr-1" />
                              {debateResult.final_decision?.agent_name || 'InvestmentManager'} · {t.stockDetail.investmentManager}
                            </span>
                            {debateResult.execution_time && (
                              <span className="text-xs bg-blue-100 px-2 py-0.5 rounded">
                                {t.stockDetail.executionTime} {debateResult.execution_time.toFixed(1)}s
                              </span>
                            )}
                          </CardDescription>
                        </div>
                        {/* 操作按钮组 */}
                        <div className="flex items-center gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleCopyContent(debateResult.final_decision?.decision || '', t.stockDetail.managerDecision)}
                            className="h-8 px-2"
                            title={t.stockDetail.copy}
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleExportToFile(
                              debateResult.final_decision?.decision || '', 
                              `${stockName}_${t.stockDetail.managerDecision}_${new Date().toISOString().slice(0,10)}.md`
                            )}
                            className="h-8 px-2"
                            title={t.stockDetail.export}
                          >
                            <FileDown className="w-3.5 h-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleStartDebate()}
                            className="h-8 px-2"
                            title={t.stockDetail.regenerate}
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      </div>
                    </CardHeader>
                    <CardContent>
                      <div className="fh-markdown max-w-none prose-headings:text-blue-800 prose-headings:font-semibold">
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>
                          {debateResult.final_decision?.decision || t.stockDetail.decisionGenerating}
                        </ReactMarkdown>
                      </div>
                    </CardContent>
                  </Card>
                </div>
              )}
            </>
          )}

          {/* 辩论失败 */}
          {debateResult && !debateResult.success && (
            <Card className="bg-rose-50 border-rose-200">
              <CardContent className="py-6">
                <p className="text-rose-700">{t.stockDetail.debateFailed}: {debateResult.error}</p>
              </CardContent>
            </Card>
          )}

          {/* 初始状态：当前选中模式尚无完成结果时显示（旧模式的结果保留在状态里，切回即恢复） */}
          {(!debateResult || (debateResult.mode ?? 'parallel') !== debateMode) && !debateMutation.isPending && !isStreaming && (
            <div className="flex flex-col items-center justify-center px-4 py-14 text-center">
              <Swords className="h-14 w-14 opacity-40" />
              <p className="mt-4 text-lg font-medium text-[var(--fh-text)]">
                {lang === 'zh' ? `${stockName}，我们开始分析` : `Let's analyze ${stockName}`}
              </p>
              <p className="mx-auto mt-2 max-w-sm text-sm text-[var(--fh-text-secondary)]">
                {t.stockDetail.debateDesc}
              </p>
              {renderModeChips('center')}
            </div>
          )}

          {/* 追问对话（并行/快速完成后自由问答） */}
          {followUpChatActive && (
            <div ref={(el) => { if (el && followUpChatActive) el.scrollIntoView({ behavior: 'smooth', block: 'nearest' }) }}>
              <DebateChatRoom
                messages={chatMessages}
                onSendMessage={handleUserSendMessage}
                isDebating={isStreaming}
                currentRound={null}
                activeAgent={null}
                stockName={stockName}
                onNewConversation={handleNewConversation}
                historySessions={historySessions}
                onLoadSession={(sessionId) => {
                  const session = loadSession(stockCode, sessionId)
                  if (session) {
                    setChatMessages(session.messages)
                    toast.success(t.stockDetail.historySessionLoaded)
                  }
                }}
                onClearHistory={() => clearStockHistory(stockCode)}
                onConfirmSearch={handleConfirmSearch}
                onCancelSearch={handleCancelSearch}
              />
            </div>
          )}
          {/* 再次分析入口（完成后常驻滚动区末尾，点击模式直接重跑） */}
          {debateResult && !isStreaming && !debateMutation.isPending && (debateResult.mode ?? 'parallel') === debateMode && (
            <div className="border-t border-[var(--fh-border)] px-1 pt-4">
              <p className="text-xs text-[var(--fh-text-secondary)]">
                {lang === 'zh' ? '再次分析（点击模式直接开始）' : 'Analyze again (click a mode to start)'}
              </p>
              {renderModeChips('start')}
            </div>
          )}
          </div>
          {/* 自由提问输入框（实时聊天室自带输入框时隐藏） */}
          {!showChatRoom && (
            <form
              onSubmit={(e) => { e.preventDefault(); handleDrawerComposerSend(followUpInput) }}
              className="shrink-0 px-4 pb-2 pt-3"
            >
              <div className="rounded-2xl border border-[var(--fh-border)] bg-[var(--fh-surface)] shadow-sm transition-colors focus-within:border-[var(--fh-accent)]">
                <div className="px-3 pt-2.5">
                  <MentionInput
                    value={followUpInput}
                    onChange={setFollowUpInput}
                    onSubmit={(v, ms) => handleDrawerComposerSend(v, ms)}
                    placeholder={lang === 'zh' ? `向智能体提问关于 ${stockName} 的问题…` : `Ask the agents about ${stockName}…`}
                    disabled={isStreaming}
                    variant="bare"
                  />
                </div>
                <div className="flex items-center justify-between gap-2 px-3 pb-2 pt-0.5">
                  <span className="flex min-w-0 items-center gap-1 text-[11px] text-[var(--fh-text-secondary)]">
                    <AtSign className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{lang === 'zh' ? '输入 @ 提及智能体 · Enter 发送' : 'Type @ to mention · Enter to send'}</span>
                  </span>
                  <button
                    type="submit"
                    disabled={!followUpInput.trim() || isStreaming}
                    aria-label={lang === 'zh' ? '发送' : 'Send'}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--fh-ink-panel)] text-[var(--fh-ink-panel-text)] transition-opacity hover:opacity-90 disabled:opacity-40"
                  >
                    <ArrowUp className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </form>
          )}
          {/* 状态条：上下文 + 轮次进度/状态 */}
          <div className="flex items-center justify-between gap-3 border-t border-[var(--fh-border)] px-4 py-1.5 text-[11px] text-[var(--fh-text-secondary)]">
            <span className="truncate">{stockName} · {stockCode}</span>
            {currentRound ? (
              <span className="flex shrink-0 items-center gap-2">
                <span className="h-1 w-24 overflow-hidden rounded-full bg-[var(--fh-border)]">
                  <span className="block h-full rounded-full bg-[var(--fh-accent)] transition-all" style={{ width: `${Math.min(100, Math.round((currentRound.round / currentRound.maxRounds) * 100))}%` }} />
                </span>
                {currentRound.round}/{currentRound.maxRounds} {lang === 'zh' ? '轮' : 'rounds'}
              </span>
            ) : isStreaming ? (
              <span className="flex shrink-0 items-center gap-1.5"><Loader2 className="h-3 w-3 animate-spin" />{lang === 'zh' ? '分析进行中' : 'Analyzing'}</span>
            ) : (
              <span className="shrink-0">{debateResult ? (lang === 'zh' ? '分析完成' : 'Done') : (lang === 'zh' ? '待开始' : 'Ready')}</span>
            )}
          </div>
        </div>
        </ResearchPanel>
        <div className="min-w-0 space-y-6">
          {/* 关联新闻 */}
          <section aria-label={t.stockDetail.news}>
            {selectedDay && (
              <div aria-live="polite" className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md bg-[var(--fh-accent-soft)] px-3 py-2 text-xs">
                <strong className="font-mono-num text-[var(--fh-accent)]">{chartFocus ? bars[chartFocus.dataIndex].date : selectedDay}</strong>
                {!chartFocus && <span>{zh ? '当前区间无当日 K 线' : 'No bar for this day in range'}</span>}
                {chartFocus && <span>{t.stockDetail.close} ¥{bars[chartFocus.dataIndex].close.toFixed(2)}</span>}
                {!trendLoading && (selectedTrend
                  ? <span>{t.stockDetail.avgSentiment} {signed(selectedTrend.avg_sentiment)}</span>
                  : <span>{zh ? '当日暂无情感数据' : 'No sentiment data for this day'}</span>)}
                <button type="button" onClick={clearDay} className="ml-auto inline-flex items-center gap-1 py-1.5 text-[var(--fh-accent)]">
                  <X size={13} />{zh ? '清除选中日' : 'Clear date'}
                </button>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-semibold">{selectedDay ? (zh ? '当日报道' : 'Reports for the day') : t.stockDetail.news}</h2>
                {newsList && <span className="font-mono-num text-xs text-[var(--fh-text-secondary)]">{filteredReports.length}</span>}
                <button type="button" aria-expanded={newsExpanded} aria-label={newsExpanded ? t.stockDetail.fold : t.stockDetail.expand}
                  onClick={() => { setNewsExpanded(!newsExpanded); setNewsDisplayCount(12) }}
                  className="rounded-md p-2 hover:bg-[var(--fh-surface-hover)]">
                  <ChevronDown className={`h-4 w-4 transition-transform ${newsExpanded ? '' : '-rotate-90'}`} />
                </button>
              </div>
              {/* 定向爬取按钮组 */}
              <div className="flex min-w-0 flex-wrap items-center gap-1 text-[var(--fh-text-secondary)] [&_button]:max-w-full [&_button]:px-2 [&_button]:text-xs">
                {/* 一键清除按钮 - 仅在有新闻时显示 */}
                {hasHistoryNews && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={handleClearNews}
                    disabled={clearNewsMutation.isPending || crawlTask.status === 'running' || crawlTask.status === 'pending'}
                    className="gap-1 hover:bg-[var(--fh-up-soft)] hover:text-[var(--fh-danger)]"
                    title={zh ? '清除该股票的所有新闻' : 'Clear all reports for this stock'}
                  >
                    {clearNewsMutation.isPending ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>{t.stockDetail.clearing}</span>
                      </>
                    ) : (
                      <>
                        <Trash2 className="w-4 h-4" />
                        <span>{selectedDay ? (zh ? '清除全部新闻' : 'Clear all reports') : t.stockDetail.clearData}</span>
                      </>
                    )}
                  </Button>
                )}
                
                {crawlTask.status === 'completed' && (
                  <span className="flex items-center gap-1 text-xs text-[var(--fh-success)]">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {t.stockDetail.crawlComplete}
                  </span>
                )}
                {crawlTask.status === 'failed' && (
                  <span className="flex items-center gap-1 text-xs text-[var(--fh-danger)]">
                    <AlertCircle className="w-3.5 h-3.5" />
                    {t.stockDetail.crawlFailed}
                  </span>
                )}
                {crawlTask.status === 'running' || crawlTask.status === 'pending' ? (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled
                      className="h-auto whitespace-normal gap-2 py-2 [overflow-wrap:anywhere]"
                    >
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{t.stockDetail.crawling}</span>
                      {crawlTask.progress && (
                        <span className="text-xs text-[var(--fh-text-secondary)]">
                          {crawlTask.progress.message || `${crawlTask.progress.current}%`}
                        </span>
                      )}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={handleStopCrawl}
                      className="gap-2 text-[var(--fh-danger)] hover:bg-[var(--fh-up-soft)]"
                    >
                      <StopCircle className="w-4 h-4" />
                      <span>{t.stockDetail.stop}</span>
                    </Button>
                  </>
                ) : (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleStartCrawl}
                    disabled={targetedCrawlMutation.isPending}
                    className="gap-2 border-[var(--fh-border)] bg-transparent text-[var(--fh-accent)] hover:bg-[var(--fh-accent-soft)]"
                  >
                    <Download className="w-4 h-4" />
                    {hasHistoryNews ? t.stockDetail.updateCrawl : t.stockDetail.targetCrawl}
                  </Button>
                )}
              </div>
            </div>
            {newsError && (
              <p role="alert" className="py-2 text-sm text-[var(--fh-danger)]">
                {zh ? '关联报道读取失败' : 'Could not load related news'}
                {newsList && (zh ? '，显示上次结果' : '. Showing previous articles')}
                <button onClick={() => reloadNews()} className="ml-3 text-[var(--fh-accent)]">{zh ? '重试' : 'Retry'}</button>
              </p>
            )}
            {newsError && !newsList ? null : newsLoading ? (
              <div className="flex items-center justify-center py-12">
                <Loader2 className="h-6 w-6 animate-spin text-[var(--fh-accent)]" />
              </div>
            ) : filteredReports.length > 0 ? (
              newsExpanded ? (
                <div className="divide-y divide-[var(--fh-border)]">
                  {displayedNews.map(({ news, day, dataIndex, published }) => (
                    <article key={news.id} className="py-4">
                      <button type="button" className="group block w-full min-w-0 text-left [overflow-wrap:anywhere]"
                        onClick={() => { setSelectedNewsId(news.id); setDrawerOpen(true) }}>
                        <span className="text-sm font-semibold leading-6 group-hover:text-[var(--fh-accent)]">{news.title}</span>
                        {news.content && <span className="mt-1 line-clamp-2 text-sm leading-relaxed text-[var(--fh-text-secondary)]">{news.content}</span>}
                      </button>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--fh-text-secondary)] [overflow-wrap:anywhere]">
                        <span>{news.source}</span>
                        <span className="tabular-nums">{published ?? t.stockDetail.unknown}</span>
                        {news.sentiment_score != null && (
                          <span style={{ color: news.sentiment_score > 0.1 ? 'var(--fh-up)' : news.sentiment_score < -0.1 ? 'var(--fh-down)' : undefined }}>
                            {getSentimentLabel(news.sentiment_score)} {signed(news.sentiment_score)}
                          </span>
                        )}
                        {news.has_analysis && <span>{t.stockDetail.analyzed}</span>}
                        {day && dataIndex != null && (
                          <button type="button" className="inline-flex items-center gap-1.5 py-1.5 font-medium text-[var(--fh-accent)] hover:underline"
                            onClick={() => selectDay(day, dataIndex, true)}>
                            <Crosshair size={14} />{zh ? '定位 K 线' : 'Locate on chart'}
                          </button>
                        )}
                      </div>
                    </article>
                  ))}
                
                  {/* 继续扩展按钮 */}
                  {hasMoreNews && (
                    <div className="text-center pt-4">
                      <Button
                        variant="outline"
                        onClick={() => setNewsDisplayCount(prev => prev + 12)}
                        className="gap-2 hover:bg-[var(--fh-surface-hover)]"
                      >
                        <ChevronDown className="w-4 h-4" />
                        {t.stockDetail.loadMore} ({t.stockDetail.remaining} {filteredReports.length - newsDisplayCount} {t.stockDetail.items})
                      </Button>
                    </div>
                  )}
                  
                  {/* 已显示全部提示 */}
                  {!hasMoreNews && filteredReports.length > 12 && (
                    <div className="pt-4 text-center text-sm text-[var(--fh-text-secondary)]">
                      {t.stockDetail.showAll} {filteredReports.length} {t.stockDetail.items}
                    </div>
                  )}
                </div>
              ) : (
                <div className="py-8 text-center text-[var(--fh-text-secondary)]">
                  <p className="text-sm">{t.stockDetail.newsFolded}</p>
                </div>
              )
            ) : selectedDay ? (
              <p className="py-6 text-sm text-[var(--fh-text-secondary)]">{zh ? '已加载的报道中没有当日新闻' : 'No reports for this day among loaded articles'}</p>
            ) : (
              <div className="py-12 text-center text-[var(--fh-text-secondary)]">
                <Newspaper className="w-12 h-12 mx-auto opacity-50 mb-3" />
                <p>{t.stockDetail.noRelatedNews}</p>
                <p className="text-sm mt-1">{t.stockDetail.clickCrawl}</p>
              </div>
            )}
          </section>

          {/* 情感趋势图 */}
          <section className="min-w-0 border-t border-[var(--fh-border)] pt-5 text-xs">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold">{t.stockDetail.sentimentTrend}</h2>
              <span className="text-[var(--fh-text-secondary)]">{t.stockDetail.sentimentDesc}</span>
              {selectedDay && (
                <button type="button" onClick={clearDay} aria-label={zh ? '清除情感趋势选中日' : 'Clear sentiment date'}
                  className="inline-flex items-center gap-2 rounded-md bg-[var(--fh-accent-soft)] px-2 py-1.5 text-[var(--fh-accent)]">
                  {selectedDay} · {selectedTrend ? signed(selectedTrend.avg_sentiment) : t.stockDetail.none} <X size={13} />
                </button>
              )}
            </div>
            {overview && overview.total_news > 0 && (
              <div className="mb-4 flex flex-wrap gap-x-4 gap-y-2 text-[var(--fh-text-secondary)]">
                <span>{t.stockDetail.relatedNews} {overview.total_news} · {t.stockDetail.analyzed} {overview.analyzed_news}</span>
                <span>{t.stockDetail.overallSentiment} {overview.avg_sentiment == null ? '—' : signed(overview.avg_sentiment)}</span>
                <span>{t.stockDetail.recent7d} {overview.recent_sentiment == null ? '—' : `${signed(overview.recent_sentiment)} · ${t.stockDetail[overview.sentiment_trend]}`}</span>
                {overview.last_news_time && <span>{t.stockDetail.latestNews} {marketTime(overview.last_news_time) ?? t.stockDetail.unknown}</span>}
              </div>
            )}
              {trendError && (
                <p role="alert" className="py-2 text-[var(--fh-danger)]">
                  {zh ? '情感趋势读取失败' : 'Could not load sentiment'}
                  {sentimentTrend && (zh ? '，显示上次结果' : '. Showing previous data')}
                  <button onClick={() => reloadTrend()} className="ml-3 text-[var(--fh-accent)]">{zh ? '重试' : 'Retry'}</button>
                </p>
              )}
              {trendError && !sentimentTrend ? null : trendLoading ? (
                <div className="flex h-40 items-center justify-center">
                  <Loader2 className="h-6 w-6 animate-spin text-[var(--fh-accent)]" />
                </div>
              ) : sentimentTrend && sentimentTrend.length > 0 ? (
                <ResponsiveContainer width="100%" height={245} minWidth={0}>
                  <ComposedChart data={sentimentTrend} className="cursor-pointer"
                    onClick={state => {
                      const day = state?.activeLabel
                      if (typeof day === 'string' && sentimentTrend.some(point => point.date === day)) {
                        selectDay(day, undefined, true)
                      }
                    }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--fh-grid)" />
                    <XAxis 
                      dataKey="date" 
                      stroke="var(--fh-axis-text)"
                      tick={{ fontSize: 10 }}
                      tickFormatter={(value) => value.slice(5)}
                    />
                    <YAxis 
                      yAxisId="left"
                      domain={[-1, 1]}
                      width={32}
                      stroke="var(--fh-axis-text)"
                      tick={{ fontSize: 10 }}
                    />
                    <YAxis 
                      yAxisId="right"
                      orientation="right"
                      width={34}
                      stroke="var(--fh-axis-text)"
                      tick={{ fontSize: 10 }}
                    />
                    <Tooltip
                      cursor={{ fill: 'var(--fh-accent-soft)' }}
                      contentStyle={{
                        backgroundColor: 'var(--fh-surface)',
                        borderRadius: '8px',
                        border: '1px solid var(--fh-border)',
                      }}
                    />
                    <Legend />
                    {selectedTrend && <ReferenceLine x={selectedTrend.date} yAxisId="left" stroke="var(--fh-accent)" strokeDasharray="4 3" strokeWidth={2} isFront />}
                    <Bar 
                      yAxisId="right"
                      dataKey="positive_count" 
                      stackId="a" 
                      fill="var(--fh-up)"
                      name={t.stockDetail.positive}
                    />
                    <Bar 
                      yAxisId="right"
                      dataKey="neutral_count" 
                      stackId="a" 
                      fill="var(--fh-flat)"
                      name={t.stockDetail.neutral}
                    />
                    <Bar 
                      yAxisId="right"
                      dataKey="negative_count" 
                      stackId="a" 
                      fill="var(--fh-down)"
                      name={t.stockDetail.negative}
                    />
                    <Line
                      yAxisId="left"
                      type="monotone"
                      dataKey="avg_sentiment"
                      stroke="var(--fh-accent)"
                      strokeWidth={2}
                      dot={sentimentTrend.length === 1}
                      name={t.stockDetail.avgSentiment}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              ) : (
                <div className="flex h-24 items-center justify-center text-[var(--fh-text-secondary)]">
                  {zh ? '暂无情感数据' : 'No sentiment data'}
                </div>
              )}
          </section>
        </div>
      </div>

      {/* 新闻详情抽屉 */}
      <NewsDetailDrawer
        newsId={selectedNewsId}
        open={drawerOpen}
        onOpenChange={(open) => {
          setDrawerOpen(open)
          if (!open) {
            // 延迟清除newsId，避免关闭动画时闪烁
            setTimeout(() => setSelectedNewsId(null), 300)
          }
        }}
      />
      
      {/* 历史记录侧边栏 */}
      <DebateHistorySidebar
        sessions={historySessions}
        currentSessionId={currentSession?.id}
        onLoadSession={(session) => {
          restoreSessionState(session)
          setShowHistorySidebar(false)
          toast.success(`${t.stockDetail.historySessionLoaded || '已加载历史会话'}：${session.mode === 'realtime_debate' ? t.stockDetail.realtimeDebate : session.mode === 'parallel' ? t.stockDetail.parallelAnalysis : (t.stockDetail.quickAnalysis || 'Quick Analysis')}`)
        }}
        onDeleteSession={(sessionId) => {
          deleteSession(stockCode, sessionId)
          toast.success(t.stockDetail.sessionDeleted)
        }}
        onClearHistory={() => {
          clearStockHistory(stockCode)
          setDebateResult(null)
          setStreamingContent({ bull: '', bear: '', manager: '', quick: '' })
          setChatMessages([])
          toast.success(t.stockDetail.allHistoryCleared)
        }}
        isOpen={showHistorySidebar}
        onToggle={() => setShowHistorySidebar(!showHistorySidebar)}
      />
    </div>
  )
}
