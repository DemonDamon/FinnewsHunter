import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { RefreshCw, Timer, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { confirmAction } from '@/components/ui/confirmAction'
import { agentApi } from '@/lib/api-client'
import { useGlobalI18n, useLanguageStore } from '@/store/useLanguageStore'
import type { AgentLogEntry, AgentMetrics } from '@/types/api'
import { duration, failureReason, InvalidResponse, localTime } from './operations'
import './operations.css'

const agentLabels: Record<string, [string, string]> = {
  NewsAnalyst: ['金融新闻分析师', 'Financial news analyst'],
  BullResearcher: ['看多研究员', 'Bull researcher'],
  BearResearcher: ['看空研究员', 'Bear researcher'],
  InvestmentManager: ['投资经理', 'Investment manager'],
  SearchAnalyst: ['数据与搜索专员', 'Search & data analyst'],
}
const descriptions: Record<string, string> = {
  NewsAnalyst: 'Analyzes news sentiment, impact and key facts',
  BullResearcher: 'Identifies potential catalysts and upside',
  BearResearcher: 'Examines valuation and downside risks',
  InvestmentManager: 'Weighs both cases and delivers the final decision',
  SearchAnalyst: 'Retrieves market data and web research',
  NewsAnalysisWorkflow: 'Collects and cleans news for sentiment analysis',
  InvestmentDebateWorkflow: 'Compares bull and bear research',
}
const logLimit = 50

async function loadMetrics() {
  const data = await agentApi.getMetrics()
  if (!data || ![data.total_executions, data.successful_executions, data.failed_executions]
    .every(n => Number.isInteger(n) && n >= 0) ||
    data.successful_executions + data.failed_executions > data.total_executions) {
    throw new InvalidResponse()
  }
  return data
}

async function loadLogs(agent: string | null) {
  const logs = await agentApi.getLogs({ limit: logLimit, agent_name: agent || undefined })
  if (!Array.isArray(logs) || logs.some(log => typeof log?.id !== 'string' ||
    typeof log.timestamp !== 'string' || typeof log.agent_name !== 'string' ||
    typeof log.status !== 'string' || typeof log.action !== 'string')) {
    throw new InvalidResponse()
  }
  return logs
}

async function loadRoster() {
  const data = await agentApi.getAvailable()
  if (!Array.isArray(data?.agents) || !Array.isArray(data.workflows) ||
    data.agents.some(agent => typeof agent?.name !== 'string') ||
    data.workflows.some(flow => typeof flow?.name !== 'string' || !Array.isArray(flow.agents))) {
    throw new InvalidResponse()
  }
  return data
}

function Metrics({ data }: { data: AgentMetrics }) {
  const zh = useLanguageStore(state => state.lang === 'zh')
  const t = useGlobalI18n().agents
  const { successful_executions: completed, failed_executions: failed } = data
  // The API counts start events as separate log entries, not finished attempts.
  const finished = completed + failed
  return (
    <dl className="fh-ops-summary">
      <div><dt>{zh ? '全部日志' : 'All events'}</dt><dd>{data.total_executions}</dd></div>
      <div><dt>{zh ? '完成' : 'Completed'}</dt><dd>{completed}</dd></div>
      <div><dt>{t.failedExec}</dt>
        <dd className={failed > 0 ? 'text-[var(--fh-danger)]' : ''}>{failed}</dd>
      </div>
      <div><dt>{zh ? '已结束任务成功率' : 'Success (finished)'}</dt>
        <dd>{finished ? `${(completed / finished * 100).toFixed(1)}%` : '—'}</dd>
      </div>
      <div><dt>{t.avgTime}</dt>
        <dd>{data.avg_execution_time > 0 ? duration(data.avg_execution_time) : '—'}</dd>
      </div>
    </dl>
  )
}

function EventRow({ log }: { log: AgentLogEntry }) {
  const zh = useLanguageStore(state => state.lang === 'zh')
  const t = useGlobalI18n()
  const states = { started: zh ? '已开始' : 'Started', completed: t.tasks.completed, failed: t.tasks.failed }
  const details = Object.entries(log.details ?? {})
  const reason = log.status === 'failed'
    ? details.find(([key, value]) =>
        ['error', 'error_message', 'message', 'detail'].includes(key) && typeof value === 'string' && value.trim())
    : undefined
  const extra = details.filter(([, value]) => value !== reason?.[1])
  const role = agentLabels[log.agent_name]?.[zh ? 0 : 1] || log.agent_role
  return (
    <li className="fh-ops-event">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="fh-ops-status" data-state={log.status}>{states[log.status] ?? log.status}</span>
        <strong className="text-[13px] text-[var(--fh-text)]">{log.agent_name}</strong>
        {role && <span>{role}</span>}
        <time className="ml-auto tabular-nums">{localTime(log.timestamp, zh)}</time>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
        <span className="font-mono-num">{log.action}</span>
        <span className="inline-flex items-center gap-1 tabular-nums">
          <Timer size={13} /> {t.tasks.duration} {duration(log.execution_time)}
        </span>
      </div>
      {log.status === 'failed' && (
        <p className="mt-2 whitespace-pre-wrap text-[var(--fh-danger)]">
          {reason?.[1] || (zh ? '未提供失败原因' : 'No failure reason provided')}
        </p>
      )}
      <details className="mt-2">
        <summary className="w-fit cursor-pointer hover:text-[var(--fh-accent)]">
          {zh ? '日志详情' : 'Log details'}
        </summary>
        <dl className="font-mono-num mt-2 space-y-1 rounded-md bg-[var(--fh-surface-muted)] p-3">
          <div><dt className="inline">ID: </dt><dd className="inline">{log.id}</dd></div>
          {extra.map(([key, value]) => (
            <div key={key}>
              <dt className="inline text-[var(--fh-text)]">{key}: </dt>
              <dd className="inline whitespace-pre-wrap">
                {typeof value === 'string' ? value : JSON.stringify(value, null, 2)}
              </dd>
            </div>
          ))}
        </dl>
      </details>
    </li>
  )
}

export default function AgentMonitorPage() {
  const t = useGlobalI18n().agents
  const zh = useLanguageStore(state => state.lang === 'zh')
  const client = useQueryClient()
  const [selectedAgent, setSelectedAgent] = useState<string | null>(null)
  const [autoRefresh, setAutoRefresh] = useState(true)
  const metrics = useQuery({
    queryKey: ['agent', 'metrics'],
    queryFn: loadMetrics,
    refetchInterval: autoRefresh ? 10000 : false,
    staleTime: 5000,
    retry: false,
  })
  const logs = useQuery({
    queryKey: ['agent', 'logs', selectedAgent],
    queryFn: () => loadLogs(selectedAgent),
    refetchInterval: autoRefresh ? 5000 : false,
    staleTime: 3000,
    retry: false,
  })
  const roster = useQuery({
    queryKey: ['agent', 'available'],
    queryFn: loadRoster,
    staleTime: 60000,
    retry: false,
  })
  const clearLogs = useMutation({
    mutationFn: async () => {
      const result = await agentApi.clearLogs()
      if (result && 'success' in result && result.success === false) throw new Error(result.message)
      if (!result?.message || typeof result.message !== 'string') throw new InvalidResponse()
    },
    onSuccess: async () => {
      toast.success(zh ? '已清空全部执行日志' : 'All execution logs cleared')
      await Promise.all([
        client.resetQueries({ queryKey: ['agent', 'logs'] }),
        client.resetQueries({ queryKey: ['agent', 'metrics'] }),
      ])
    },
    onError: error => toast.error(`${zh ? '清空失败：' : 'Could not clear logs: '}${failureReason(error, zh)}`),
  })

  const sources = [
    { label: zh ? '指标' : 'Metrics', query: metrics },
    { label: t.execLogs, query: logs },
    { label: t.availableAgents, query: roster },
  ]
  const failures = new Map<string, string[]>()
  for (const { label, query } of sources) {
    if (!query.isError && !query.isPaused) continue
    const reason = query.isPaused ? (zh ? '网络已断开' : 'Offline') : failureReason(query.error, zh)
    const cached = query.data !== undefined ? (zh ? '（上次结果）' : ' (cached)') : ''
    failures.set(reason, [...(failures.get(reason) ?? []), label + cached])
  }
  const fetching = sources.some(({ query }) => query.isFetching)
  const refresh = () => {
    for (const { query } of sources) {
      if (!query.isFetching) void query.refetch()
    }
  }
  const handleClear = async () => {
    if (await confirmAction(t.confirmClearLogs, 'clear')) clearLogs.mutate()
  }
  const hasEvents = !!logs.data?.length || (metrics.data && metrics.data.total_executions > 0)
  return (
    <div className="fh-ops">
      <header>
        <div>
          <h1>{t.title}</h1>
          <p>
            {zh ? '日志仅保留至服务重启' : 'Logs reset on server restart'}
            {metrics.dataUpdatedAt > 0 && ` · ${zh ? '指标更新于' : 'Metrics updated'} ${localTime(metrics.dataUpdatedAt, zh)}`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="fh-ops-btn" aria-pressed={autoRefresh}
            onClick={() => setAutoRefresh(!autoRefresh)}>
            {autoRefresh ? t.autoRefreshing : (zh ? '自动刷新已暂停' : 'Auto-refresh paused')}
          </button>
          <button type="button" className="fh-ops-btn" onClick={refresh}
            disabled={fetching || clearLogs.isPending}>
            <RefreshCw className={fetching ? 'animate-spin' : ''} size={14} />
            {failures.size ? (zh ? '重试查询' : 'Retry query') : t.refresh}
          </button>
          <button type="button" className="fh-ops-btn" onClick={handleClear}
            disabled={!hasEvents || clearLogs.isPending || logs.isPaused || logs.isError}>
            <Trash2 size={14} />
            {clearLogs.isPending ? (zh ? '清空中…' : 'Clearing…') : t.clearLogs}
          </button>
        </div>
      </header>

      {failures.size > 0 && (
        <div className="fh-ops-alert" role="alert">
          {Array.from(failures, ([reason, labels]) => (
            <p key={reason}>
              {zh ? '读取失败：' : 'Could not load: '}{labels.join(zh ? '、' : ', ')} · {reason}
            </p>
          ))}
        </div>
      )}
      {metrics.isLoading && <p role="status">{zh ? '正在读取指标…' : 'Loading metrics…'}</p>}
      {metrics.data && metrics.data.total_executions > 0 && <Metrics data={metrics.data} />}

      <div className="fh-ops-monitor">
        <section>
          <div className="flex flex-wrap items-center gap-2">
            <h2>{t.execLogs}</h2>
            {selectedAgent && (
              <button type="button" className="fh-ops-btn" onClick={() => setSelectedAgent(null)}
                aria-label={zh ? '清除智能体筛选' : 'Clear agent filter'}>
                {selectedAgent} <X size={12} />
              </button>
            )}
            {logs.data && logs.data.length > 0 && (
              <span className="ml-auto">{zh ? `最近 ${logs.data.length} 条` : `Latest ${logs.data.length} events`}</span>
            )}
          </div>
          {logs.dataUpdatedAt > 0 && (
            <p className="mt-1">{zh ? '上次更新' : 'Updated'} {localTime(logs.dataUpdatedAt, zh)}</p>
          )}
          {logs.isLoading && <p className="fh-ops-empty" role="status">{zh ? '正在读取日志…' : 'Loading logs…'}</p>}
          {logs.data && logs.data.length > 0 && (
            <ul className="fh-ops-events" key={selectedAgent}>
              {logs.data.map(log => <EventRow key={log.id} log={log} />)}
            </ul>
          )}
          {logs.data?.length === 0 && !logs.isError && !logs.isPaused && (
            <div className="fh-ops-empty">
              {selectedAgent ? (
                <button className="fh-ops-btn" type="button" onClick={() => setSelectedAgent(null)}>
                  {zh ? '暂无匹配记录，查看全部日志' : 'No matches. Show all logs'}
                </button>
              ) : (
                <>
                  <p>{t.noLogs}</p>
                  <div className="mt-3 flex flex-wrap justify-center gap-3 text-[var(--fh-accent)]">
                    <Link to="/stock/SH600519">{zh ? '查看个股辩论' : 'View stock debate'}</Link>
                    <Link to="/news">{zh ? '查看新闻流' : 'Browse news'}</Link>
                  </div>
                </>
              )}
            </div>
          )}
        </section>
        <aside>
          <h2>{t.availableAgents}</h2>
          {roster.isLoading && <p role="status">{zh ? '正在读取列表…' : 'Loading roster…'}</p>}
          {roster.data && (
            <>
              <div className="fh-ops-roster">
                {roster.data.agents.map(agent => {
                  const stats = metrics.data?.agent_stats?.[agent.name]
                  const selected = agent.name === selectedAgent
                  return (
                    <button type="button" key={agent.name} aria-pressed={selected}
                      title={zh ? agent.description : descriptions[agent.name] || agent.description}
                      onClick={() => setSelectedAgent(selected ? null : agent.name)}>
                      <span className="flex flex-wrap items-center justify-between gap-1">
                        <strong>{agent.name}</strong>
                        <span className="fh-ops-status" data-state={agent.status}>
                          {agent.status === 'active' ? t.active : t.inactive}
                        </span>
                      </span>
                      <span>{agentLabels[agent.name]?.[zh ? 0 : 1] || agent.role}</span>
                      {stats && (
                        <span className="mt-1 block tabular-nums">
                          {t.success} {stats.successful} · {t.failedExec} {stats.failed} · {t.avg} {stats.avg_time > 0 ? duration(stats.avg_time) : '—'}
                        </span>
                      )}
                    </button>
                  )
                })}
                {roster.data.agents.length === 0 && <p>{zh ? '暂无智能体' : 'No agents registered'}</p>}
              </div>
              <h2 className="mt-6">{t.workflows}</h2>
              {roster.data.workflows.map(flow => (
                <div key={flow.name} className="mt-3"
                  title={zh ? flow.description : descriptions[flow.name] || flow.description}>
                  <strong className="text-[var(--fh-text)]">{flow.name}</strong>
                  <p className="mt-1">{flow.agents.join(' · ')}</p>
                </div>
              ))}
              {roster.data.workflows.length === 0 && <p>{zh ? '暂无工作流' : 'No workflows registered'}</p>}
            </>
          )}
        </aside>
      </div>
    </div>
  )
}
