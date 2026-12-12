import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { agentApi } from '@/lib/api-client'
import { cn, formatRelativeTime as formatRelativeTimeUtil } from '@/lib/utils'
import {
  Bot,
  Activity,
  CheckCircle2,
  XCircle,
  RefreshCw,
  Trash2,
  Play,
  Zap,
  GitBranch,
  MessageSquare,
  TrendingUp,
  AlertCircle,
  Workflow,
  ArrowRight,
  Timer,
  Swords,
} from 'lucide-react'
import { useGlobalI18n, useLanguageStore } from '@/store/useLanguageStore'

const AGENT_ROLES: Record<
  string,
  { roleZh: string; roleEn: string; descZh: string; descEn: string }
> = {
  NewsAnalyst: {
    roleZh: '金融新闻分析师',
    roleEn: 'Financial News Analyst',
    descZh: '分析金融新闻的情感、影响和关键信息',
    descEn: 'Analyzes sentiment, impact and key information of financial news',
  },
  BullResearcher: {
    roleZh: '看多研究员',
    roleEn: 'Bull Researcher',
    descZh: '从积极角度分析股票，发掘投资催化与上行逻辑',
    descEn: 'Analyzes stocks from a bullish perspective to uncover catalysts',
  },
  BearResearcher: {
    roleZh: '看空研究员',
    roleEn: 'Bear Researcher',
    descZh: '从风险角度审视标的，识别估值与基本面隐患',
    descEn: 'Analyzes stocks from a risk perspective to identify downside risks',
  },
  InvestmentManager: {
    roleZh: '投资经理',
    roleEn: 'Investment Manager',
    descZh: '主持多空辩论，综合各方论据做出最终裁决',
    descEn: 'Moderates multi-agent debate and delivers the final investment decision',
  },
  SearchAnalyst: {
    roleZh: '数据与搜索专员',
    roleEn: 'Search & Data Analyst',
    descZh: '动态调取 AkShare、BochaAI 与实时网页情报',
    descEn: 'Dynamically fetches AkShare, BochaAI and live web intelligence',
  },
}

const WORKFLOW_DESCRIPTIONS: Record<string, { descZh: string; descEn: string }> = {
  NewsAnalysisWorkflow: {
    descZh: '新闻分析工作流：爬取 → 清洗 → 情感研判',
    descEn: 'News Analysis Workflow: Crawl → Clean → Sentiment Analysis',
  },
  InvestmentDebateWorkflow: {
    descZh: '投资辩论工作流：Bull vs Bear 多智能体对决',
    descEn: 'Investment Debate Workflow: Bull vs Bear Multi-Agent Debate',
  },
}

const agentIcons: Record<string, React.ReactNode> = {
  NewsAnalyst: <MessageSquare className="h-4 w-4" />,
  BullResearcher: <TrendingUp className="h-4 w-4" />,
  BearResearcher: <AlertCircle className="h-4 w-4" />,
  InvestmentManager: <Zap className="h-4 w-4" />,
  DebateWorkflow: <Workflow className="h-4 w-4" />,
}

export default function AgentMonitorPage() {
  const t = useGlobalI18n()
  const { lang } = useLanguageStore()
  const zh = lang === 'zh'
  const queryClient = useQueryClient()
  const [selectedAgent, setSelectedAgent] = useState<string | null>(null)
  const [autoRefresh, setAutoRefresh] = useState(true)

  const getAgentInfo = (agentName: string, defaultRole: string, defaultDesc: string) => {
    const info = AGENT_ROLES[agentName]
    if (info) {
      return {
        role: zh ? info.roleZh : info.roleEn,
        description: zh ? info.descZh : info.descEn,
      }
    }
    return { role: defaultRole, description: defaultDesc }
  }

  const getWorkflowDescription = (workflowName: string, defaultDesc: string) => {
    const info = WORKFLOW_DESCRIPTIONS[workflowName]
    if (info) return zh ? info.descZh : info.descEn
    return defaultDesc
  }

  const {
    data: metrics,
    isLoading: metricsLoading,
    isError: metricsError,
    refetch: refetchMetrics,
  } = useQuery({
    queryKey: ['agent', 'metrics'],
    queryFn: agentApi.getMetrics,
    refetchInterval: autoRefresh ? 10000 : false,
    staleTime: 5000,
  })

  const {
    data: logs,
    isLoading: logsLoading,
    isError: logsError,
    refetch: refetchLogs,
  } = useQuery({
    queryKey: ['agent', 'logs', selectedAgent],
    queryFn: () =>
      agentApi.getLogs({
        limit: 50,
        agent_name: selectedAgent || undefined,
      }),
    refetchInterval: autoRefresh ? 5000 : false,
    staleTime: 3000,
  })

  const { data: available } = useQuery({
    queryKey: ['agent', 'available'],
    queryFn: agentApi.getAvailable,
    staleTime: 60000,
  })

  const clearLogsMutation = useMutation({
    mutationFn: agentApi.clearLogs,
    onSuccess: (data) => {
      toast.success(data.message)
      queryClient.invalidateQueries({ queryKey: ['agent', 'logs'] })
      queryClient.invalidateQueries({ queryKey: ['agent', 'metrics'] })
    },
    onError: (error: Error) => {
      toast.error(`清空失败: ${error.message}`)
    },
  })

  const handleRefresh = () => {
    refetchMetrics()
    refetchLogs()
    toast.success(zh ? '监控数据已刷新' : 'Telemetry refreshed')
  }

  const handleClearLogs = () => {
    if (window.confirm(t.agents.confirmClearLogs)) {
      clearLogsMutation.mutate()
    }
  }

  const successRate = metrics
    ? ((metrics.successful_executions / metrics.total_executions) * 100 || 0).toFixed(1)
    : '0.0'

  const totalExec = metrics?.total_executions ?? 0

  return (
    <div className="mx-auto max-w-[1360px] space-y-6 px-6 py-6 sm:px-8 fh-cq">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--fh-border)] pb-4">
        <div>
          <h1 className="font-editorial text-xl font-semibold tracking-tight text-[var(--fh-text)]">
            {t.agents.title}
          </h1>
          <p className="mt-1 text-xs text-[var(--fh-text-secondary)]">{t.agents.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setAutoRefresh(!autoRefresh)}
            className={cn(
              'inline-flex h-8 items-center gap-2 rounded-lg border px-3 text-xs font-medium transition-colors',
              autoRefresh
                ? 'border-[var(--fh-accent-border)] bg-[var(--fh-accent-soft)] text-[var(--fh-accent)]'
                : 'border-[var(--fh-border)] bg-[var(--fh-surface)] text-[var(--fh-text-secondary)]'
            )}
          >
            <span
              className={cn(
                'h-2 w-2 rounded-full',
                autoRefresh ? 'animate-pulse bg-[var(--fh-accent)]' : 'bg-[var(--fh-border-strong)]'
              )}
            />
            <span>{autoRefresh ? t.agents.autoRefreshing : zh ? '自动刷新已暂停' : 'Paused'}</span>
          </button>

          <button
            type="button"
            onClick={handleRefresh}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--fh-border)] bg-[var(--fh-surface)] px-3 text-xs font-medium text-[var(--fh-text)] transition-colors hover:border-[var(--fh-border-strong)] hover:bg-[var(--fh-surface-hover)]"
          >
            <RefreshCw className="h-3.5 w-3.5 text-[var(--fh-accent)]" />
            <span>{t.agents.refresh}</span>
          </button>

          <button
            type="button"
            onClick={handleClearLogs}
            disabled={clearLogsMutation.isPending}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--fh-border)] bg-[var(--fh-surface)] px-3 text-xs font-medium text-[var(--fh-text-secondary)] transition-colors hover:border-[var(--fh-danger)]/40 hover:text-[var(--fh-danger)] disabled:opacity-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>{t.agents.clearLogs}</span>
          </button>
        </div>
      </div>

      {/* Telemetry Ribbon or Standby Banner */}
      {metricsLoading ? (
        <div className="fh-panel flex h-24 items-center justify-center gap-2 text-xs text-[var(--fh-text-secondary)]">
          <RefreshCw className="h-4 w-4 animate-spin text-[var(--fh-accent)]" />
          <span>{zh ? '正在读取智能体遥测数据...' : 'Loading telemetry...'}</span>
        </div>
      ) : metricsError ? (
        <div className="fh-panel flex flex-wrap items-center justify-between gap-4 px-6 py-5">
          <div>
            <div className="text-sm font-semibold text-[var(--fh-text)]">
              {zh ? '无法连接智能体遥测服务' : 'Telemetry service unreachable'}
            </div>
            <p className="mt-1 text-xs text-[var(--fh-text-secondary)]">
              {zh
                ? '后端服务可能未启动（默认端口 8000）。请先启动后端，再点击重试——没有执行记录不等于引擎故障。'
                : 'The backend (port 8000) may not be running. Start it and retry — no executions is not an engine failure.'}
            </p>
          </div>
          <button
            type="button"
            onClick={handleRefresh}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[var(--fh-ink-panel)] px-4 text-xs font-medium text-[var(--fh-ink-panel-text)] transition-opacity hover:opacity-90"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>{zh ? '重试连接' : 'Retry'}</span>
          </button>
        </div>
      ) : totalExec === 0 ? (
        <div className="fh-panel flex flex-wrap items-center justify-between gap-4 px-6 py-5">
          <div>
            <div className="text-sm font-semibold text-[var(--fh-text)]">
              {zh ? '智能体编排引擎已就绪，等待首次研判任务' : 'Agent engine on standby'}
            </div>
            <p className="mt-1 text-xs text-[var(--fh-text-secondary)]">
              {zh
                ? '前往任意个股详情页点击「开始辩论」，或对新闻触发 AI 研判后，实时思考链与执行耗时将在此汇总。'
                : 'Open any equity and start a Bull vs Bear debate to stream live metrics and execution traces here.'}
            </p>
          </div>
          <Link
            to="/stock/SH600519"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[var(--fh-ink-panel)] px-4 text-xs font-medium text-[var(--fh-ink-panel-text)] transition-opacity hover:opacity-90"
          >
            <Swords className="h-3.5 w-3.5 text-[var(--fh-accent)]" />
            <span>{zh ? '前往贵州茅台发起辩论' : 'Start Debate on SH600519'}</span>
          </Link>
        </div>
      ) : (
        <div className="fh-panel grid grid-cols-2 divide-y divide-[var(--fh-border)] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
          <div className="px-5 py-4">
            <div className="text-[11.5px] text-[var(--fh-text-secondary)]">{t.agents.totalExec}</div>
            <div className="font-mono-num mt-1 text-2xl font-semibold text-[var(--fh-text)]">
              {metrics?.total_executions || 0}
            </div>
          </div>
          <div className="px-5 py-4">
            <div className="text-[11.5px] text-[var(--fh-text-secondary)]">{t.agents.successExec}</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span
                className="font-mono-num text-2xl font-semibold"
                style={{ color: 'var(--fh-success)' }}
              >
                {metrics?.successful_executions || 0}
              </span>
              <span className="font-mono-num text-xs text-[var(--fh-text-secondary)]">
                {successRate}%
              </span>
            </div>
          </div>
          <div className="px-5 py-4">
            <div className="text-[11.5px] text-[var(--fh-text-secondary)]">{t.agents.failedExec}</div>
            <div
              className="font-mono-num mt-1 text-2xl font-semibold"
              style={{
                color: (metrics?.failed_executions ?? 0) > 0 ? 'var(--fh-danger)' : 'var(--fh-text)',
              }}
            >
              {metrics?.failed_executions || 0}
            </div>
          </div>
          <div className="px-5 py-4">
            <div className="text-[11.5px] text-[var(--fh-text-secondary)]">{t.agents.avgTime}</div>
            <div className="font-mono-num mt-1 text-2xl font-semibold text-[var(--fh-accent)]">
              {metrics?.avg_execution_time?.toFixed(1) || '0.0'}s
            </div>
          </div>
        </div>
      )}

      {/* Main Split: Agent Roster + Execution Logs */}
      <div className="fh-split12">
        {/* Left 4 Cols: Registered Agents & Workflows */}
        <div className="space-y-5 min-w-0 fh-span4">
          <div className="fh-panel overflow-hidden">
            <div className="border-b border-[var(--fh-border)] px-5 py-3.5">
              <h2 className="text-sm font-semibold text-[var(--fh-text)]">
                {t.agents.availableAgents}
              </h2>
              <p className="mt-0.5 text-xs text-[var(--fh-text-secondary)]">
                {t.agents.availableAgentsDesc}
              </p>
            </div>

            <div className="space-y-5 p-4">
              {/* Agents */}
              <div>
                <div className="font-mono-num mb-2 px-1 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[var(--fh-text-secondary)]">
                  {t.agents.agents}
                </div>
                <div className="space-y-2">
                  {available?.agents.map((agent) => {
                    const isSelected = selectedAgent === agent.name
                    const info = getAgentInfo(agent.name, agent.role, agent.description)
                    const stats = metrics?.agent_stats?.[agent.name]
                    return (
                      <div
                        key={agent.name}
                        onClick={() => setSelectedAgent(isSelected ? null : agent.name)}
                        className={cn(
                          'cursor-pointer rounded-lg border p-3.5 transition-all',
                          isSelected
                            ? 'border-[var(--fh-accent)] bg-[var(--fh-accent-soft)]'
                            : 'border-[var(--fh-border)] bg-[var(--fh-surface)] hover:border-[var(--fh-border-strong)] hover:bg-[var(--fh-surface-hover)]'
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--fh-border)] bg-[var(--fh-surface-muted)] text-[var(--fh-accent)]">
                              {agentIcons[agent.name] || <Bot className="h-4 w-4" />}
                            </div>
                            <div className="min-w-0">
                              <div className="font-mono-num truncate text-xs font-semibold text-[var(--fh-text)]">
                                {agent.name}
                              </div>
                              <div className="truncate text-[11px] text-[var(--fh-text-secondary)]">
                                {info.role}
                              </div>
                            </div>
                          </div>
                          <span
                            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 text-[10.5px] font-medium"
                            style={{
                              backgroundColor:
                                agent.status === 'active'
                                  ? 'color-mix(in srgb, var(--fh-success) 12%, transparent)'
                                  : 'var(--fh-surface-muted)',
                              color:
                                agent.status === 'active'
                                  ? 'var(--fh-success)'
                                  : 'var(--fh-text-secondary)',
                            }}
                          >
                            <span
                              className="h-1.5 w-1.5 rounded-full"
                              style={{
                                backgroundColor:
                                  agent.status === 'active'
                                    ? 'var(--fh-success)'
                                    : 'var(--fh-text-secondary)',
                              }}
                            />
                            {agent.status === 'active' ? t.agents.active : t.agents.inactive}
                          </span>
                        </div>
                        <p className="mt-2 text-xs leading-relaxed text-[var(--fh-text-secondary)]">
                          {info.description}
                        </p>
                        {stats && (
                          <div className="font-mono-num mt-2 flex flex-wrap items-center gap-2.5 border-t border-[var(--fh-border)] pt-2 text-[11px] text-[var(--fh-text-secondary)]">
                            <span>
                              {t.agents.execTimes} {stats.total}
                            </span>
                            <span>·</span>
                            <span>
                              {t.agents.success} {stats.successful}
                            </span>
                            {stats.avg_time > 0 && (
                              <>
                                <span>·</span>
                                <span>{stats.avg_time.toFixed(1)}s</span>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>

              {/* Workflows */}
              <div>
                <div className="font-mono-num mb-2 px-1 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[var(--fh-text-secondary)]">
                  {t.agents.workflows}
                </div>
                <div className="space-y-2">
                  {available?.workflows.map((workflow) => (
                    <div
                      key={workflow.name}
                      className="rounded-lg border border-[var(--fh-border)] bg-[var(--fh-surface)] p-3.5"
                    >
                      <div className="flex items-center gap-2">
                        <GitBranch className="h-3.5 w-3.5 text-[var(--fh-accent)]" />
                        <span className="font-mono-num text-xs font-semibold text-[var(--fh-text)]">
                          {workflow.name}
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs text-[var(--fh-text-secondary)]">
                        {getWorkflowDescription(workflow.name, workflow.description)}
                      </p>
                      <div className="mt-2.5 flex flex-wrap items-center gap-1">
                        {workflow.agents.map((agent, idx) => (
                          <span key={agent} className="inline-flex items-center">
                            <span className="font-mono-num rounded border border-[var(--fh-border)] bg-[var(--fh-surface-muted)] px-1.5 py-0.5 text-[10.5px] text-[var(--fh-text)]">
                              {agent}
                            </span>
                            {idx < workflow.agents.length - 1 && (
                              <ArrowRight className="mx-1 h-3 w-3 text-[var(--fh-text-secondary)]" />
                            )}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Right 8 Cols: Execution Logs */}
        <div className="min-w-0 fh-span8">
          <div className="fh-panel overflow-hidden">
            <div className="flex items-center justify-between border-b border-[var(--fh-border)] px-5 py-3.5">
              <div className="flex items-center gap-2.5">
                <Activity className="h-4 w-4 text-[var(--fh-accent)]" />
                <h2 className="text-sm font-semibold text-[var(--fh-text)]">{t.agents.execLogs}</h2>
                {selectedAgent && (
                  <span className="font-mono-num inline-flex items-center gap-1 rounded-md border border-[var(--fh-accent-border)] bg-[var(--fh-accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--fh-accent)]">
                    {selectedAgent}
                    <button
                      type="button"
                      onClick={() => setSelectedAgent(null)}
                      className="ml-0.5 hover:opacity-70"
                    >
                      ×
                    </button>
                  </span>
                )}
              </div>
              <span className="font-mono-num text-xs text-[var(--fh-text-secondary)]">
                {logs?.length || 0} {t.agents.records}
              </span>
            </div>

            <div className="p-5">
              {logsLoading ? (
                <div className="flex h-64 items-center justify-center">
                  <RefreshCw className="h-5 w-5 animate-spin text-[var(--fh-accent)]" />
                </div>
              ) : logs && logs.length > 0 ? (
                <div className="max-h-[620px] space-y-3 overflow-y-auto pr-1">
                  {logs.map((log) => (
                    <div
                      key={log.id}
                      className="rounded-lg border border-[var(--fh-border)] bg-[var(--fh-surface-hover)]/60 p-4"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3">
                          <div
                            className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md"
                            style={{
                              backgroundColor:
                                log.status === 'completed'
                                  ? 'color-mix(in srgb, var(--fh-success) 14%, transparent)'
                                  : log.status === 'failed'
                                    ? 'color-mix(in srgb, var(--fh-danger) 14%, transparent)'
                                    : 'var(--fh-accent-soft)',
                              color:
                                log.status === 'completed'
                                  ? 'var(--fh-success)'
                                  : log.status === 'failed'
                                    ? 'var(--fh-danger)'
                                    : 'var(--fh-accent)',
                            }}
                          >
                            {log.status === 'completed' ? (
                              <CheckCircle2 className="h-3.5 w-3.5" />
                            ) : log.status === 'failed' ? (
                              <XCircle className="h-3.5 w-3.5" />
                            ) : (
                              <Play className="h-3.5 w-3.5" />
                            )}
                          </div>
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono-num text-xs font-semibold text-[var(--fh-text)]">
                                {log.agent_name}
                              </span>
                              {log.agent_role && (
                                <span className="text-xs text-[var(--fh-text-secondary)]">
                                  {getAgentInfo(log.agent_name || '', log.agent_role, '').role}
                                </span>
                              )}
                            </div>
                            <p className="mt-1 text-xs text-[var(--fh-text-secondary)]">
                              {log.action.replace(/_/g, ' ')}
                            </p>
                            {log.details && Object.keys(log.details).length > 0 && (
                              <div className="font-mono-num mt-2.5 space-y-1 rounded-md border border-[var(--fh-border)] bg-[var(--fh-surface)] p-2.5 text-[11px] text-[var(--fh-text-secondary)]">
                                {Object.entries(log.details).map(([key, value]) => (
                                  <div key={key} className="flex gap-2">
                                    <span className="font-medium text-[var(--fh-text)]">{key}:</span>
                                    <span className="break-all">{String(value)}</span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="font-mono-num shrink-0 text-right text-[11px] text-[var(--fh-text-secondary)]">
                          <div>{formatRelativeTimeUtil(log.timestamp, t.time)}</div>
                          {log.duration_seconds != null && (
                            <div className="mt-1 inline-flex items-center gap-1 text-[var(--fh-accent)]">
                              <Timer className="h-3 w-3" />
                              {log.duration_seconds.toFixed(2)}s
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center py-20 text-center">
                  <Activity className="mb-3 h-10 w-10 text-[var(--fh-text-secondary)]/35" />
                  <p className="text-sm font-medium text-[var(--fh-text)]">
                    {logsError
                      ? zh
                        ? '执行日志读取失败'
                        : 'Failed to load execution logs'
                      : zh
                      ? '暂无智能体执行日志'
                      : 'No execution logs yet'}
                  </p>
                  <p className="mt-1 max-w-sm text-xs text-[var(--fh-text-secondary)]">
                    {logsError
                      ? zh
                        ? '遥测接口暂不可达，请确认后端已启动（端口 8000）后重试。'
                        : 'Telemetry API is unreachable. Ensure the backend is running (port 8000) and retry.'
                      : zh
                      ? '在个股详情页发起多空辩论或在新闻流触发 AI 研判后，各角色调用轨迹将实时显示在这里。执行日志保存在后端内存中，重启后端后会清空。'
                      : 'Start a debate on a stock page or run AI analysis from the news feed to stream traces here. Logs are kept in backend memory and reset on restart.'}
                  </p>
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                    {logsError ? (
                      <button
                        type="button"
                        onClick={handleRefresh}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fh-ink-panel)] px-3.5 text-xs font-medium text-[var(--fh-ink-panel-text)] transition-opacity hover:opacity-90"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>{zh ? '重试' : 'Retry'}</span>
                      </button>
                    ) : (
                      <>
                        <Link
                          to="/stock/SH600519"
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fh-ink-panel)] px-3.5 text-xs font-medium text-[var(--fh-ink-panel-text)] transition-opacity hover:opacity-90"
                        >
                          <Swords className="h-3.5 w-3.5 text-[var(--fh-accent)]" />
                          <span>{zh ? '去发起多空辩论' : 'Start a debate'}</span>
                        </Link>
                        <Link
                          to="/news"
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--fh-border)] bg-[var(--fh-surface)] px-3.5 text-xs font-medium text-[var(--fh-text)] transition-colors hover:border-[var(--fh-border-strong)] hover:bg-[var(--fh-surface-hover)]"
                        >
                          <MessageSquare className="h-3.5 w-3.5 text-[var(--fh-text-secondary)]" />
                          <span>{zh ? '去新闻流触发研判' : 'Analyze news'}</span>
                        </Link>
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
