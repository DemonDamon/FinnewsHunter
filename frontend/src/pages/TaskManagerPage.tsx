import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { RefreshCw, RotateCcw } from 'lucide-react'
import { useGlobalI18n, useLanguageStore } from '@/store/useLanguageStore'
import type { CrawlTask } from '@/types/api'
import { duration, failureReason, InvalidResponse, localTime } from './operations'
import { recentTasks, retryFor, TASK_LIMIT, taskProgress } from './taskExecution'
import './operations.css'

const taskKey = ['tasks', 'list']

function TaskFailure({ task, stale }: { task: CrawlTask; stale: boolean }) {
  const zh = useLanguageStore(state => state.lang === 'zh')
  const client = useQueryClient()
  const submit = retryFor(task)
  const retry = useMutation({
    mutationFn: async () => {
      if (!submit) throw new InvalidResponse()
      const result = await submit()
      if (result?.success === false && result.message) throw new Error(result.message)
      if (result?.success !== true) throw new InvalidResponse()
      return result
    },
    retry: false,
    onSuccess: () => { void client.invalidateQueries({ queryKey: taskKey }) },
  })
  const reason = (typeof task.error_message === 'string' && task.error_message.trim()) || taskProgress(task).message
  return (
    <div className="col-span-full flex flex-wrap items-center justify-between gap-2">
      <p className="min-w-0 text-[var(--fh-danger)]">
        {reason || (zh ? '未提供失败原因' : 'No failure reason provided')}
      </p>
      {!submit ? (
        <span>{zh ? '无法按原参数重试' : 'Cannot retry with the original parameters'}</span>
      ) : retry.isSuccess ? (
        <span role="status" className="text-[var(--fh-accent)]">
          {zh ? '已重新提交' : 'Resubmitted'} {retry.data.task_id != null && `#${retry.data.task_id}`}
        </span>
      ) : (
        <button className="fh-ops-btn" type="button" disabled={retry.isPending || stale}
          onClick={() => retry.mutate()}>
          <RotateCcw size={13} />
          {retry.isPending ? (zh ? '提交中…' : 'Submitting…') : (zh ? '重试任务' : 'Retry task')}
        </button>
      )}
      {retry.isError && (
        <p role="alert" className="w-full text-[var(--fh-danger)]">
          {zh ? '重新提交失败：' : 'Resubmission failed: '}{failureReason(retry.error, zh)}
        </p>
      )}
    </div>
  )
}

function TaskRow({ task, stale }: { task: CrawlTask; stale: boolean }) {
  const t = useGlobalI18n().tasks
  const zh = useLanguageStore(state => state.lang === 'zh')
  const modes = { cold_start: t.coldStart, realtime: t.realtime, targeted: zh ? '定向' : 'Targeted' }
  const states = {
    pending: t.pending, running: t.running, completed: t.completed, failed: t.failed,
    cancelled: zh ? '已取消' : 'Cancelled',
  }
  const { percent, message, page } = taskProgress(task)
  const stock = task.mode === 'targeted' && task.config?.stock_code
  const phase = message || (typeof page === 'number' ? (zh ? `第 ${page} 页` : `Page ${page}`) : '')
  const runningStage = phase || (percent == null && (zh ? '正在采集' : 'Crawling'))
  return (
    <li className="fh-task-row">
      <div>
        <span className="font-mono-num">#{task.id}</span>{' '}
        <strong className="text-[var(--fh-text)]">{typeof stock === 'string' ? stock : task.source}</strong>
        <div className="mt-1">{modes[task.mode] ?? task.mode}</div>
      </div>
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="fh-ops-status" data-state={task.status}>{states[task.status] ?? task.status}</span>
          {percent != null && <span className="font-mono-num">{percent}%</span>}
        </div>
        {task.status === 'running' && runningStage && <p className="mt-1">{runningStage}</p>}
        {task.status === 'running' && percent != null && (
          <progress className="mt-1 block h-1.5 w-full accent-[var(--fh-accent)]"
            aria-label={t.progress} value={percent} max={100} />
        )}
      </div>
      <div className="fh-task-value"><span>{t.crawled}</span>{task.crawled_count}</div>
      <div className="fh-task-value"><span>{t.saved}</span>{task.saved_count}</div>
      <div className="fh-task-value"><span>{t.duration}</span>{duration(task.execution_time)}</div>
      <div className="fh-task-value"><span>{t.createdAt}</span>{localTime(task.created_at, zh)}</div>
      {task.status === 'failed' && <TaskFailure task={task} stale={stale} />}
    </li>
  )
}

export default function TaskManagerPage() {
  const t = useGlobalI18n().tasks
  const zh = useLanguageStore(state => state.lang === 'zh')
  const query = useQuery({
    queryKey: taskKey,
    queryFn: recentTasks,
    refetchInterval: 5000,
    staleTime: 0,
    retry: false,
  })
  const { data: tasks, isFetching, isPaused, isError, dataUpdatedAt } = query
  const unavailable = isError || isPaused
  const cached = tasks !== undefined
  return (
    <div className="fh-ops">
      <header>
        <div>
          <h1>{t.title}</h1>
          <p>
            {zh ? `最近 ${TASK_LIMIT} 条采集任务 · 每 5 秒刷新` : `Latest ${TASK_LIMIT} crawl tasks · Refresh every 5s`}
            {dataUpdatedAt > 0 && ` · ${zh ? '上次更新' : 'Updated'} ${localTime(dataUpdatedAt, zh)}`}
          </p>
        </div>
        <button className="fh-ops-btn" type="button" onClick={() => void query.refetch()} disabled={isFetching}>
          <RefreshCw size={14} className={isFetching ? 'animate-spin' : ''} />
          {unavailable ? (zh ? '重试查询' : 'Retry query') : (zh ? '刷新状态' : 'Refresh')}
        </button>
      </header>
      {unavailable && (
        <div className="fh-ops-alert" role="alert">
          {tasks?.length
            ? (zh ? '刷新失败，显示上次查询结果。' : 'Refresh failed. Showing the last result. ')
            : cached
              ? (zh ? '刷新失败，上次查询无记录。' : 'Refresh failed. The previous result was empty. ')
              : (zh ? '任务读取失败。' : 'Could not load tasks. ')}
          {isPaused ? (zh ? '网络已断开' : 'Offline') : failureReason(query.error, zh)}
        </div>
      )}
      {tasks?.length ? (
        <>
          <dl className="fh-ops-summary">
            <div><dt>{zh ? '任务数' : 'Tasks'}</dt><dd>{tasks.length}</dd></div>
            <div><dt>{t.running}</dt><dd>{tasks.filter(task => task.status === 'running').length}</dd></div>
            <div><dt>{t.completed}</dt><dd>{tasks.filter(task => task.status === 'completed').length}</dd></div>
            <div><dt>{t.failed}</dt><dd>{tasks.filter(task => task.status === 'failed').length}</dd></div>
            <div><dt>{zh ? '本批爬取数' : 'Items crawled'}</dt>
              <dd>{tasks.reduce((sum, task) => sum + task.crawled_count, 0)}</dd>
            </div>
          </dl>
          <div className="fh-task-row fh-task-head" aria-hidden="true">
            <span>{zh ? '来源 / 模式' : 'Source / mode'}</span>
            <span>{zh ? '状态 / 进度' : 'Status / progress'}</span>
            <span>{t.crawled}</span><span>{t.saved}</span><span>{t.duration}</span><span>{t.createdAt}</span>
          </div>
          <ul>{tasks.map(task => <TaskRow key={task.id} task={task} stale={unavailable} />)}</ul>
        </>
      ) : !unavailable && (
        <p role="status" className="fh-ops-empty">
          {!cached ? (zh ? '正在读取采集任务…' : 'Loading crawl tasks…') : t.noTasks}
        </p>
      )}
    </div>
  )
}
