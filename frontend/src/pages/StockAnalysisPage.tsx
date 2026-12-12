import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { stockApi, agentApi, knowledgeGraphApi, SSEDebateEvent } from '@/lib/api-client'
import { formatRelativeTime } from '@/lib/utils'
import NewsDetailDrawer from '@/components/NewsDetailDrawer'
import { useGlobalI18n, useLanguageStore } from '@/store/useLanguageStore'
import { useSettingsStore } from '@/store/useSettingsStore'
import DebateChatRoom, { ChatMessage, ChatRole } from '@/components/DebateChatRoom'
import DebateHistorySidebar from '@/components/DebateHistorySidebar'
import { useDebateStore, DebateSession } from '@/store/useDebateStore'
import MentionInput, { type MentionTarget } from '@/components/MentionInput'
import {
  TrendingUp,
  TrendingDown,
  Minus,
  Newspaper,
  BarChart3,
  MessageSquare,
  RefreshCw,
  Calendar,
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
  Settings,
  Trash2,
  Network,
  Building2,
  StopCircle,
  History,
  X,
  ArrowUp,
  ChevronRight,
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
  Line,
} from 'recharts'
import KLineChart from '@/components/KLineChart'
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
  const { code } = useParams<{ code: string }>()
  const navigate = useNavigate()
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
  const [debateMode, setDebateMode] = useState<string>(globalDebateDefaults.default_mode) // 辩论模式
  const [showModelSelector, setShowModelSelector] = useState(false) // 模型选择器显示状态
  const [showKnowledgeGraph, setShowKnowledgeGraph] = useState(
    globalDebateDefaults.show_knowledge_graph
  ) // 是否展示知识图谱
  // Copilot 坞：右侧辩论面板可收起为右下角圆形浮钮，选择记忆在本地。
  const [followUpInput, setFollowUpInput] = useState('')
  const [drawerWide, setDrawerWide] = useState(() => {
    try { return localStorage.getItem('fh.stock.drawerWide') === '1' } catch { return false }
  })
  const [themePref, setThemePref] = useThemePreference()
  const [copilotOpen, setCopilotOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem('fh.stock.copilotOpen') !== '0'
    } catch {
      return true
    }
  })
  useEffect(() => {
    try {
      localStorage.setItem('fh.stock.copilotOpen', copilotOpen ? '1' : '0')
    } catch {
      // storage unavailable; keep in-memory state only
    }
  }, [copilotOpen])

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
  
  // 辩论历史 Store
  const { 
    currentSession,
    startSession, 
    addMessage: addMessageToStore, 
    syncMessages,
    getStockSessions,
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
    const checkAndRestoreSession = () => {
      const inProgressSession = getLatestInProgressSession(stockCode)
      if (inProgressSession && inProgressSession.messages.length > 0) {
        // 有未完成的会话，提示用户恢复
        const shouldRestore = window.confirm(
          `${t.stockDetail.detectIncompleteSession || '检测到有未完成的'}${inProgressSession.mode === 'realtime_debate' ? t.stockDetail.realtimeDebate : t.stockDetail.analysis || '分析'}${t.stockDetail.session || '会话'}（${inProgressSession.messages.length} ${t.stockDetail.messages || '条消息'}），${t.stockDetail.restore || '是否恢复'}？`
        )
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
    return () => clearTimeout(timer)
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
  
  // 股票名称：优先使用查询结果，否则显示代码
  const stockName = stockInfo?.[0]?.name || stockCode

  // 获取股票概览
  const { data: overview, isLoading: overviewLoading, refetch: refetchOverview } = useQuery({
    queryKey: ['stock', 'overview', stockCode],
    queryFn: () => stockApi.getOverview(stockCode),
    staleTime: 5 * 60 * 1000,
  })

  // 获取关联新闻
  const { data: newsList, isLoading: newsLoading } = useQuery({
    queryKey: ['stock', 'news', stockCode],
    queryFn: () => stockApi.getNews(stockCode, { limit: 200 }), // 获取更多数据，前端分页
    staleTime: 5 * 60 * 1000,
  })

  // 计算排序后的展示新闻（按时间从新到旧）
  const displayedNews = useMemo(() => {
    if (!newsList) return []
    const sorted = [...newsList].sort((a, b) => {
      const timeA = a.publish_time ? new Date(a.publish_time).getTime() : 0
      const timeB = b.publish_time ? new Date(b.publish_time).getTime() : 0
      return timeB - timeA // 降序排列（最新的在前）
    })
    return sorted.slice(0, newsDisplayCount)
  }, [newsList, newsDisplayCount])

  // 是否还有更多新闻
  const hasMoreNews = (newsList?.length || 0) > newsDisplayCount
  
  // 是否有历史新闻数据
  const hasHistoryNews = newsList && newsList.length > 0

  // 获取新闻卡片样式（根据情感分数）
  const getNewsCardStyle = (sentiment: number | null) => {
    const baseStyle = "flex cursor-pointer flex-col border-x-0 border-t-0 bg-transparent shadow-none"
    if (sentiment != null && sentiment > 0.1) return `${baseStyle} border-l-2 border-l-[var(--fh-up)]`
    if (sentiment != null && sentiment < -0.1) return `${baseStyle} border-l-2 border-l-[var(--fh-down)]`
    return baseStyle
  }

  // 获取情感趋势
  const { data: sentimentTrend, isLoading: trendLoading } = useQuery({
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
  const { data: klineData, isLoading: klineLoading, refetch: refetchKline } = useQuery({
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
    if (window.confirm(t.stockDetail.stopCrawlConfirm)) {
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

  const handleClearNews = () => {
    if (window.confirm(`${t.stockDetail.clearNewsConfirm}${stockName}${t.stockDetail.clearNewsConfirmEnd}`)) {
      clearNewsMutation.mutate()
    }
  }

  // 情感趋势指示器
  const getTrendIcon = (trend: string) => {
    switch (trend) {
      case 'up':
        return <TrendingUp className="w-5 h-5 text-emerald-500" />
      case 'down':
        return <TrendingDown className="w-5 h-5 text-rose-500" />
      default:
        return <Minus className="w-5 h-5 text-gray-500" />
    }
  }

  const getSentimentColor = (score: number | null) => {
    if (score === null) return 'gray'
    if (score > 0.1) return 'emerald'
    if (score < -0.1) return 'rose'
    return 'amber'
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
    <div className="mx-auto min-h-full max-w-[1600px] bg-[var(--fh-bg)] px-6 py-6 text-[var(--fh-text)] sm:px-8">
      {/* 顶部标题区 */}
      <div className="sticky top-0 z-40 -mt-6 flex flex-wrap items-end justify-between gap-4 border-b border-[var(--fh-border)] bg-[var(--fh-bg)] pb-4 pt-6">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="font-editorial text-2xl font-semibold tracking-tight text-[var(--fh-text)]">
              {stockName}
            </h1>
            <Badge
              variant="outline"
              className="font-mono-num border-[var(--fh-border)] bg-[var(--fh-surface)] px-2 py-0.5 text-xs font-semibold text-[var(--fh-text)]"
            >
              {stockCode}
            </Badge>
          </div>
          <p className="mt-1 flex items-center gap-1.5 text-xs text-[var(--fh-text-secondary)]">
            <Activity className="h-3.5 w-3.5" />
            {t.stockDetail.title}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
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

      <div className="mt-6 grid items-start gap-6">
        <div className="min-w-0 space-y-6">
      {/* 知识图谱卡片 */}
      {showKnowledgeGraph && knowledgeGraph && knowledgeGraph.graph_exists && (
        <Card className="border-[var(--fh-accent-border)]">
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
                title="刷新图谱"
              >
                <RefreshCw className={`h-3.5 w-3.5 text-[var(--fh-accent)] ${kgLoading ? 'animate-spin' : ''}`} />
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {/* 名称变体 */}
            {knowledgeGraph.name_variants && knowledgeGraph.name_variants.length > 0 && (
              <div>
                <p className="text-xs text-gray-500 mb-1">{t.stockDetail.nameVariants}</p>
                <div className="flex flex-wrap gap-1">
                  {knowledgeGraph.name_variants.map((variant, idx) => (
                    <Badge key={idx} variant="outline" className="text-xs bg-white">
                      {variant}
                    </Badge>
                  ))}
                </div>
              </div>
            )}
            
            {/* 业务线 */}
            {knowledgeGraph.businesses && knowledgeGraph.businesses.length > 0 && (
              <div>
                <p className="text-xs text-gray-500 mb-1">{t.stockDetail.mainBusiness}</p>
                <div className="flex flex-wrap gap-1">
                  {knowledgeGraph.businesses
                    .filter(b => b.status === 'active')
                    .slice(0, 5)
                    .map((business, idx) => (
                      <Badge 
                        key={idx} 
                        className={`text-xs ${
                          business.type === 'new' 
                            ? 'bg-emerald-100 text-emerald-700' 
                            : 'bg-blue-100 text-blue-700'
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
                <p className="text-xs text-gray-500 mb-1">{t.stockDetail.relatedConcepts}</p>
                <div className="flex flex-wrap gap-1">
                  {knowledgeGraph.concepts.slice(0, 6).map((concept, idx) => (
                    <Badge key={idx} className="text-xs bg-purple-100 text-purple-700">
                      {concept}
                    </Badge>
                  ))}
                </div>
              </div>
            )}
            
            {/* 检索策略 */}
            {knowledgeGraph.search_queries && knowledgeGraph.search_queries.length > 0 && (
              <div>
                <p className="text-xs text-gray-500 mb-1">{t.stockDetail.concurrentQueries}（{knowledgeGraph.search_queries.length}{t.stockDetail.queries}）</p>
                <div className="text-xs text-gray-600 bg-white rounded p-2 max-h-20 overflow-y-auto">
                  {knowledgeGraph.search_queries.slice(0, 3).map((query, idx) => (
                    <div key={idx} className="truncate">• {query}</div>
                  ))}
                  {knowledgeGraph.search_queries.length > 3 && (
                    <div className="text-gray-400">... 还有 {knowledgeGraph.search_queries.length - 3} 条</div>
                  )}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {(overview?.total_news ?? 0) > 0 && (
        <div className="fh-panel grid grid-cols-2 divide-y divide-[var(--fh-border)] overflow-hidden rounded-xl md:grid-cols-4 md:divide-x md:divide-y-0">
          <div className="px-5 py-4">
            <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-[0.08em] text-[var(--fh-text-secondary)]">
              <span>{t.stockDetail.relatedNews}</span>
              <Newspaper className="h-3.5 w-3.5 text-[var(--fh-accent)]" />
            </div>
            <div className="font-mono-num mt-2 text-2xl font-semibold text-[var(--fh-text)]">
              {overview?.total_news || 0}
            </div>
            <div className="mt-1 text-[11px] text-[var(--fh-text-secondary)]">
              {t.stockDetail.analyzed} {overview?.analyzed_news || 0} {t.stockDetail.items}
            </div>
          </div>

          <div className="px-5 py-4">
            <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-[0.08em] text-[var(--fh-text-secondary)]">
              <span>{t.stockDetail.overallSentiment}</span>
              <BarChart3 className="h-3.5 w-3.5 text-[var(--fh-accent)]" />
            </div>
            <div
              className="font-mono-num mt-2 text-2xl font-semibold"
              style={{
                color:
                  overview?.avg_sentiment != null && overview.avg_sentiment > 0.1
                    ? 'var(--fh-up)'
                    : overview?.avg_sentiment != null && overview.avg_sentiment < -0.1
                    ? 'var(--fh-down)'
                    : 'var(--fh-text)',
              }}
            >
              {overview?.avg_sentiment != null
                ? (overview.avg_sentiment > 0 ? '+' : '') + overview.avg_sentiment.toFixed(2)
                : '--'}
            </div>
            <div className="mt-1 text-[11px] text-[var(--fh-text-secondary)]">
              {getSentimentLabel(overview?.avg_sentiment || null)}
            </div>
          </div>

          <div className="px-5 py-4">
            <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-[0.08em] text-[var(--fh-text-secondary)]">
              <span>{t.stockDetail.recent7d}</span>
              {getTrendIcon(overview?.sentiment_trend || 'stable')}
            </div>
            <div
              className="font-mono-num mt-2 text-2xl font-semibold"
              style={{
                color:
                  overview?.recent_sentiment != null && overview.recent_sentiment > 0.1
                    ? 'var(--fh-up)'
                    : overview?.recent_sentiment != null && overview.recent_sentiment < -0.1
                    ? 'var(--fh-down)'
                    : 'var(--fh-text)',
              }}
            >
              {overview?.recent_sentiment != null
                ? (overview.recent_sentiment > 0 ? '+' : '') + overview.recent_sentiment.toFixed(2)
                : '--'}
            </div>
            <div className="mt-1 flex items-center gap-1 text-[11px] text-[var(--fh-text-secondary)]">
              <span>{t.stockDetail.trend}：</span>
              {overview?.sentiment_trend === 'up' && (
                <span className="font-medium text-[var(--fh-up)]">{t.stockDetail.up} ↑</span>
              )}
              {overview?.sentiment_trend === 'down' && (
                <span className="font-medium text-[var(--fh-down)]">{t.stockDetail.down} ↓</span>
              )}
              {overview?.sentiment_trend === 'stable' && (
                <span>{t.stockDetail.stable} →</span>
              )}
            </div>
          </div>

          <div className="px-5 py-4">
            <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-[0.08em] text-[var(--fh-text-secondary)]">
              <span>{t.stockDetail.latestNews}</span>
              <Calendar className="h-3.5 w-3.5 text-[var(--fh-accent)]" />
            </div>
            <div className="font-mono-num mt-2.5 text-lg font-semibold text-[var(--fh-text)]">
              {overview?.last_news_time
                ? formatRelativeTime(overview.last_news_time, t.time)
                : t.stockDetail.none}
            </div>
            <div className="mt-1 text-[11px] text-[var(--fh-text-secondary)]">最近情报收录</div>
          </div>
        </div>
      )}

          {/* K线图 */}
          <Card>
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between flex-wrap gap-4">
                <div>
              <CardTitle className="flex items-center gap-2 text-[var(--fh-text)]">
                <TrendingUp className="h-4 w-4 text-[var(--fh-accent)]" />
                    {t.stockDetail.kline}
              </CardTitle>
              <CardDescription>
                    {t.stockDetail.dataSource}：akshare · {ADJUST_OPTIONS.find(o => o.value === klineAdjust)?.label || t.stockDetail.qfq} · {t.stockDetail.supportZoom}
              </CardDescription>
                </div>
                {klineData && klineData.length > 0 && (
                  <div className="flex items-center gap-4 text-sm">
                    <div className="flex items-center gap-1">
                      <span className="text-gray-500">{t.stockDetail.close}：</span>
                      <span className={`font-semibold ${
                        klineData[klineData.length - 1].change_percent !== undefined &&
                        klineData[klineData.length - 1].change_percent! >= 0
                          ? 'text-rose-600'
                          : 'text-emerald-600'
                      }`}>
                        ¥{klineData[klineData.length - 1].close.toFixed(2)}
                      </span>
                    </div>
                    {klineData[klineData.length - 1].change_percent !== undefined && (
                      <div className="flex items-center gap-1">
                        <span className="text-gray-500">{t.stockDetail.change}：</span>
                        <Badge className={
                          klineData[klineData.length - 1].change_percent! >= 0
                            ? 'bg-rose-100 text-rose-700'
                            : 'bg-emerald-100 text-emerald-700'
                        }>
                          {klineData[klineData.length - 1].change_percent! >= 0 ? '+' : ''}
                          {klineData[klineData.length - 1].change_percent!.toFixed(2)}%
                        </Badge>
                      </div>
                    )}
                    {klineData[klineData.length - 1].turnover !== undefined && (
                      <div className="flex items-center gap-1">
                        <span className="text-gray-500">{t.stockDetail.volume}：</span>
                        <span className="font-medium">
                          {(klineData[klineData.length - 1].turnover! / 100000000).toFixed(2)}{t.stockDetail.billion}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>
              {/* 周期和复权选择器 */}
              <div className="flex items-center gap-1 mt-3 pt-3 border-t border-gray-100 flex-wrap">
                <span className="text-sm text-gray-500 mr-2">{t.stockDetail.period}：</span>
                {PERIOD_OPTIONS.map((option) => (
                  <Button
                    key={option.value}
                    variant={klinePeriod === option.value ? 'default' : 'ghost'}
                    size="sm"
                    onClick={() => setKlinePeriod(option.value)}
                    className={`h-7 px-3 text-xs rounded-md ${
                      klinePeriod === option.value
                        ? 'bg-[var(--fh-ink-panel)] text-[var(--fh-ink-panel-text)] hover:opacity-90'
                        : 'text-[var(--fh-text-secondary)] hover:bg-[var(--fh-surface-muted)] hover:text-[var(--fh-text)]'
                    }`}
                  >
                    {option.label}
                  </Button>
                ))}
                
                {/* 复权类型选择器（仅日线有效） */}
                {klinePeriod === 'daily' && (
                  <>
                    <span className="text-gray-300 mx-2">|</span>
                    <span className="text-sm text-gray-500 mr-2" title="前复权可消除分红送股产生的缺口，保持K线连续性">
                      {t.stockDetail.adjust}：
                    </span>
                    {ADJUST_OPTIONS.map((option) => (
                      <Button
                        key={option.value}
                        variant={klineAdjust === option.value ? 'default' : 'ghost'}
                        size="sm"
                        onClick={() => setKlineAdjust(option.value)}
                        title={option.tip}
                        className={`h-7 px-3 text-xs rounded-md ${
                          klineAdjust === option.value
                            ? 'border border-[var(--fh-accent-border)] bg-[var(--fh-accent-soft)] text-[var(--fh-accent)] hover:bg-[var(--fh-accent-soft)]'
                            : 'text-[var(--fh-text-secondary)] hover:bg-[var(--fh-surface-muted)] hover:text-[var(--fh-text)]'
                        }`}
                      >
                        {option.label}
                        {option.value === 'qfq' && <span className="ml-1 text-[10px] opacity-70">{t.stockDetail.recommendLabel || 'Recommend'}</span>}
                      </Button>
                    ))}
                  </>
                )}
                
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => refetchKline()}
                  disabled={klineLoading}
                  className="h-7 px-2 ml-2"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${klineLoading ? 'animate-spin' : ''}`} />
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              {klineLoading ? (
                <div className="h-[550px] flex items-center justify-center">
                  <Loader2 className="w-8 h-8 animate-spin text-blue-500" />
                </div>
              ) : klineData && klineData.length > 0 ? (
                <KLineChart
                  data={klineData}
                  height={550}
                  showVolume={true}
                  showMA={klinePeriod === 'daily'}
                  showMACD={false}
                  period={klinePeriod}
                />
              ) : (
                <div className="h-[550px] flex flex-col items-center justify-center text-gray-500">
                  <BarChart3 className="w-12 h-12 opacity-50 mb-3" />
                  <p>{t.stockDetail.noKline}</p>
                  <p className="text-sm mt-1">{t.stockDetail.checkCode}</p>
                </div>
              )}
          </CardContent>
        </Card>
        </div>

        <aside className={`fixed inset-y-0 right-0 z-50 ${drawerWide ? 'w-[min(880px,96vw)]' : 'w-[520px] max-w-[92vw]'} transition-[transform,width] duration-300 ease-out ${copilotOpen ? 'translate-x-0' : 'pointer-events-none translate-x-full'}`} aria-label="智能体辩论" aria-hidden={!copilotOpen}>
      {/* Bull vs Bear 辩论对话框 */}
        <div className="flex h-full flex-col border-l border-[var(--fh-border)] bg-[var(--fh-surface)] shadow-[-16px_0_40px_-12px_rgba(15,23,42,0.28)]">
          {/* 对话框头部：面包屑 + 面板控制组（加宽/主题/关闭） */}
          <div className="flex items-center justify-between gap-2 border-b border-[var(--fh-border)] bg-[var(--fh-surface-muted)]/60 px-4 py-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--fh-ink-panel)] text-[var(--fh-ink-panel-text)]">
                <Bot className="h-4 w-4" />
              </div>
              <nav className="flex min-w-0 items-center gap-1 text-[13px]">
                <span className="shrink-0 text-[var(--fh-text-secondary)]">{lang === 'zh' ? '个股分析' : 'Stock Analysis'}</span>
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--fh-text-secondary)]" />
                <span className="truncate font-medium text-[var(--fh-text)]">{lang === 'zh' ? '智能体辩论' : 'Agent Debate'}</span>
              </nav>
              <span className="hidden shrink-0 rounded-md border border-[var(--fh-border)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--fh-text-secondary)] sm:inline-block">{stockCode}</span>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => setDrawerWide(v => !v)}
                title={drawerWide ? (lang === 'zh' ? '收起面板宽度' : 'Narrow panel') : (lang === 'zh' ? '加宽面板' : 'Widen panel')}
                aria-label={drawerWide ? (lang === 'zh' ? '收起面板宽度' : 'Narrow panel') : (lang === 'zh' ? '加宽面板' : 'Widen panel')}
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--fh-text-secondary)] transition-colors hover:bg-[var(--fh-surface-hover)] hover:text-[var(--fh-text)] focus:outline-none"
              >
                {drawerWide ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={() => setThemePref(themePref === 'system' ? 'light' : themePref === 'light' ? 'dark' : 'system')}
                title={lang === 'zh' ? `主题：${themePref === 'system' ? '跟随系统' : themePref === 'dark' ? '深色' : '浅色'}（点击切换）` : `Theme: ${themePref === 'system' ? 'System' : themePref === 'dark' ? 'Dark' : 'Light'} (click to switch)`}
                aria-label={lang === 'zh' ? '切换主题' : 'Switch theme'}
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--fh-text-secondary)] transition-colors hover:bg-[var(--fh-surface-hover)] hover:text-[var(--fh-text)] focus:outline-none"
              >
                {themePref === 'system' ? <Monitor className="h-4 w-4" /> : themePref === 'dark' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={() => setCopilotOpen(false)}
                title={lang === 'zh' ? '收起智能体面板' : 'Collapse agent panel'}
                aria-label={lang === 'zh' ? '收起智能体面板' : 'Collapse agent panel'}
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--fh-text-secondary)] transition-colors hover:bg-[var(--fh-surface-hover)] hover:text-[var(--fh-text)] focus:outline-none"
              >
                <X className="h-[18px] w-[18px]" />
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
                <div className="grid grid-cols-1 gap-4">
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
                              onClick={handleStartDebate}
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
                              onClick={handleStartDebate}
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
                              onClick={handleStartDebate}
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
                <div className="grid grid-cols-1 gap-4">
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
                            onClick={handleStartDebate}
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
                            onClick={handleStartDebate}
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
                            onClick={handleStartDebate}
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
        </aside>
        <div className="min-w-0 space-y-6">
      {/* 关联新闻 */}
      <Card className="bg-white/90">
          <CardHeader>
            <div className="flex items-start justify-between">
              <div className="flex-1">
                <div className="flex items-center justify-between">
                  <div>
                    <CardTitle className="flex items-center gap-2">
                      <Newspaper className="w-5 h-5 text-blue-500" />
                      {t.stockDetail.news}
                    </CardTitle>
                    <CardDescription className="mt-1.5">
                      {t.stockDetail.newsContain} {stockCode} {t.stockDetail.newsTotal} {newsList && `（${t.stockDetail.newsTotal}${newsList.length}${t.stockDetail.items}）`}
                    </CardDescription>
                  </div>
                  {/* 展开/折叠按钮 */}
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setNewsExpanded(!newsExpanded)
                      if (newsExpanded) {
                        // 折叠时重置为12条
                        setNewsDisplayCount(12)
                      }
                    }}
                    className="gap-2"
                  >
                    <ChevronDown className={`w-4 h-4 transition-transform ${newsExpanded ? '' : 'rotate-180'}`} />
                    {newsExpanded ? t.stockDetail.fold : t.stockDetail.expand}
                  </Button>
                </div>
              </div>
              {/* 定向爬取按钮组 */}
              <div className="flex items-center gap-2">
                {/* 一键清除按钮 - 仅在有新闻时显示 */}
                {hasHistoryNews && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={handleClearNews}
                    disabled={clearNewsMutation.isPending || crawlTask.status === 'running' || crawlTask.status === 'pending'}
                    className="gap-2 text-rose-600 hover:text-rose-700 hover:bg-rose-50"
                    title="清除该股票的所有新闻"
                  >
                    {clearNewsMutation.isPending ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>清除中...</span>
                      </>
                    ) : (
                      <>
                        <Trash2 className="w-4 h-4" />
                        <span>{t.stockDetail.clearData}</span>
                      </>
                    )}
                  </Button>
                )}
                
                {crawlTask.status === 'completed' && (
                  <span className="flex items-center gap-1 text-xs text-emerald-600">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {t.stockDetail.crawlComplete}
                  </span>
                )}
                {crawlTask.status === 'failed' && (
                  <span className="flex items-center gap-1 text-xs text-rose-600">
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
                      className="gap-2"
                    >
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{t.stockDetail.crawling}</span>
                      {crawlTask.progress && (
                        <span className="text-xs text-gray-500">
                          {crawlTask.progress.message || `${crawlTask.progress.current}%`}
                        </span>
                      )}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={handleStopCrawl}
                      className="gap-2 text-rose-600 hover:text-rose-700 hover:bg-rose-50"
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
                    className="gap-2"
                  >
                    <Download className="w-4 h-4" />
                    {hasHistoryNews ? t.stockDetail.updateCrawl : t.stockDetail.targetCrawl}
                  </Button>
                )}
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {newsLoading ? (
              <div className="flex items-center justify-center py-12">
                <Loader2 className="w-8 h-8 animate-spin text-blue-500" />
              </div>
            ) : newsList && newsList.length > 0 ? (
              newsExpanded ? (
                <div className="space-y-4">
                  {/* 卡片 Grid 布局 */}
                  <div className="grid gap-4 grid-cols-1 md:grid-cols-2 lg:grid-cols-3">
                  {displayedNews.map((news) => (
                    <Card
                      key={news.id}
                      className={getNewsCardStyle(news.sentiment_score)}
                      onClick={() => {
                        setSelectedNewsId(news.id)
                        setDrawerOpen(true)
                      }}
                    >
                      <CardHeader className="pb-2 flex-shrink-0">
                        <CardTitle className="text-sm leading-tight font-semibold text-gray-900 line-clamp-2 min-h-[40px]">
                          {news.title}
                        </CardTitle>
                        <div className="flex items-center gap-2 text-xs text-gray-500 mt-1">
                          <Calendar className="w-3 h-3" />
                          <span>{news.publish_time ? formatRelativeTime(news.publish_time, t.time) : t.stockDetail.unknown}</span>
                          <span>•</span>
                          <span>{news.source}</span>
                        </div>
                      </CardHeader>
                      
                      <CardContent className="flex-1 flex flex-col pb-3 pt-1 overflow-hidden">
                        <p 
                          className="text-sm text-gray-600 leading-relaxed flex-1"
                          style={{
                            display: '-webkit-box',
                            WebkitLineClamp: 3,
                            WebkitBoxOrient: 'vertical',
                            overflow: 'hidden'
                          }}
                        >
                          {news.content}
                        </p>
                        
                        {/* 底部标签区域 */}
                        <div className="flex items-center justify-between mt-3 pt-2 border-t border-gray-100">
                          <div className="flex items-center gap-1.5">
                            {news.sentiment_score !== null && (
                              <Badge 
                                className={`text-xs px-2 py-0.5 ${
                                  news.sentiment_score > 0.1 ? 'bg-emerald-100 text-emerald-700 border-emerald-200' :
                                  news.sentiment_score < -0.1 ? 'bg-rose-100 text-rose-700 border-rose-200' :
                                  'bg-amber-100 text-amber-700 border-amber-200'
                                }`}
                              >
                                {news.sentiment_score > 0.1 ? `📈 ${t.stockDetail.positive}` : 
                                 news.sentiment_score < -0.1 ? `📉 ${t.stockDetail.negative}` : `➖ ${t.stockDetail.neutral}`}
                              </Badge>
                            )}
                            {news.has_analysis && (
                              <Badge variant="outline" className="text-xs px-2 py-0.5">
                                {t.stockDetail.analyzed}
                              </Badge>
                            )}
                          </div>
                          {news.sentiment_score !== null && (
                            <span className="text-xs text-gray-400">
                              {news.sentiment_score > 0 ? '+' : ''}{news.sentiment_score.toFixed(2)}
                            </span>
                          )}
                        </div>
                      </CardContent>
                    </Card>
                  ))}
                </div>
                
                  {/* 继续扩展按钮 */}
                  {hasMoreNews && (
                    <div className="text-center pt-4">
                      <Button
                        variant="outline"
                        onClick={() => setNewsDisplayCount(prev => prev + 12)}
                        className="gap-2 hover:bg-blue-50"
                      >
                        <ChevronDown className="w-4 h-4" />
                        {t.stockDetail.loadMore} ({t.stockDetail.remaining} {(newsList?.length || 0) - newsDisplayCount} {t.stockDetail.items})
                      </Button>
                    </div>
                  )}
                  
                  {/* 已显示全部提示 */}
                  {!hasMoreNews && newsList && newsList.length > 12 && (
                    <div className="text-center pt-4 text-sm text-gray-400">
                      {t.stockDetail.showAll} {newsList.length} {t.stockDetail.items}
                    </div>
                  )}
                </div>
              ) : (
                <div className="text-center py-8 text-gray-500">
                  <p className="text-sm">{t.stockDetail.newsFolded}</p>
                </div>
              )
            ) : (
              <div className="text-center py-12 text-gray-500">
                <Newspaper className="w-12 h-12 mx-auto opacity-50 mb-3" />
                <p>{t.stockDetail.noRelatedNews}</p>
                <p className="text-sm mt-1">{t.stockDetail.clickCrawl}</p>
                </div>
              )}
            </CardContent>
          </Card>

          {/* 情感趋势图 */}
          <Card className="bg-white/90">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <MessageSquare className="w-5 h-5 text-purple-500" />
                {t.stockDetail.sentimentTrend}
              </CardTitle>
              <CardDescription>
                {t.stockDetail.sentimentDesc}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {trendLoading ? (
                <div className="h-64 flex items-center justify-center">
                  <Loader2 className="w-8 h-8 animate-spin text-purple-500" />
                </div>
              ) : sentimentTrend && sentimentTrend.length > 0 ? (
                <ResponsiveContainer width="100%" height={300}>
                  <ComposedChart data={sentimentTrend}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                    <XAxis 
                      dataKey="date" 
                      tick={{ fontSize: 10 }}
                      tickFormatter={(value) => value.slice(5)}
                    />
                    <YAxis 
                      yAxisId="left"
                      domain={[-1, 1]}
                      tick={{ fontSize: 10 }}
                    />
                    <YAxis 
                      yAxisId="right"
                      orientation="right"
                      tick={{ fontSize: 10 }}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'rgba(255, 255, 255, 0.95)',
                        borderRadius: '8px',
                        border: '1px solid #e5e7eb',
                      }}
                    />
                    <Legend />
                    <Bar 
                      yAxisId="right"
                      dataKey="positive_count" 
                      stackId="a" 
                      fill="#10b981" 
                      name={t.stockDetail.positive}
                    />
                    <Bar 
                      yAxisId="right"
                      dataKey="neutral_count" 
                      stackId="a" 
                      fill="#f59e0b" 
                      name={t.stockDetail.neutral}
                    />
                    <Bar 
                      yAxisId="right"
                      dataKey="negative_count" 
                      stackId="a" 
                      fill="#ef4444" 
                      name={t.stockDetail.negative}
                    />
                    <Line
                      yAxisId="left"
                      type="monotone"
                      dataKey="avg_sentiment"
                      stroke="#8b5cf6"
                      strokeWidth={2}
                      dot={false}
                      name={t.stockDetail.avgSentiment}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-64 flex items-center justify-center text-gray-500">
                  暂无数据
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Copilot 常驻浮钮：收起时在右下角为机器人图标，展开时让位到面板左侧变为关闭图标 */}
      <button
        type="button"
        onClick={() => setCopilotOpen((v) => !v)}
        title={copilotOpen ? (lang === 'zh' ? '收起智能体面板' : 'Collapse agent panel') : (lang === 'zh' ? '展开智能体辩论' : 'Open agent debate panel')}
        aria-label={copilotOpen ? (lang === 'zh' ? '收起智能体面板' : 'Collapse agent panel') : (lang === 'zh' ? '展开智能体辩论' : 'Open agent debate panel')}
        aria-expanded={copilotOpen}
        className={`fixed bottom-6 z-[60] flex h-14 w-14 items-center justify-center rounded-full bg-[var(--fh-ink-panel)] text-[var(--fh-ink-panel-text)] shadow-xl transition-all hover:scale-105 focus:outline-none ${copilotOpen ? (drawerWide ? 'right-[calc(96vw+12px)] md:right-[892px]' : 'right-[calc(92vw+12px)] md:right-[532px]') : 'right-6'}`}
      >
        {copilotOpen ? <X className="h-6 w-6" /> : <Bot className="h-6 w-6" />}
        {isStreaming && (
          <span className="absolute right-0.5 top-0.5 h-3.5 w-3.5 animate-pulse rounded-full bg-[var(--fh-accent)] ring-2 ring-[var(--fh-surface)]" />
        )}
      </button>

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
