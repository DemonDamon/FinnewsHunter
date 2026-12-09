import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { taskApi } from '@/lib/api-client'
import { formatRelativeTime, cn } from '@/lib/utils'
import { useGlobalI18n, useLanguageStore } from '@/store/useLanguageStore'
import { RefreshCw, Clock, CheckCircle2, AlertCircle, Loader2, PauseCircle } from 'lucide-react'

export default function TaskManagerPage() {
  const t = useGlobalI18n()
  const { lang } = useLanguageStore()
  const zh = lang === 'zh'

  const { data: tasks, isLoading, isFetching, refetch } = useQuery({
    queryKey: ['tasks', 'list'],
    queryFn: () => taskApi.getTaskList({ limit: 30 }),
    refetchInterval: 5000,
  })

  const stats = useMemo(() => {
    const list = tasks ?? []
    let completed = 0
    let running = 0
    let failed = 0
    let totalCrawled = 0
    for (const task of list) {
      if (task.status === 'completed') completed++
      else if (task.status === 'running') running++
      else if (task.status === 'failed') failed++
      totalCrawled += task.crawled_count || 0
    }
    return { total: list.length, completed, running, failed, totalCrawled }
  }, [tasks])

  const renderStatusPill = (status: string) => {
    switch (status) {
      case 'completed':
        return (
          <span
            className="inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-medium"
            style={{
              backgroundColor: 'color-mix(in srgb, var(--fh-success) 12%, transparent)',
              color: 'var(--fh-success)',
            }}
          >
            <CheckCircle2 className="h-3 w-3" />
            {t.tasks.completed}
          </span>
        )
      case 'running':
        return (
          <span className="inline-flex items-center gap-1.5 rounded-md border border-[var(--fh-accent-border)] bg-[var(--fh-accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--fh-accent)]">
            <Loader2 className="h-3 w-3 animate-spin" />
            {t.tasks.running}
          </span>
        )
      case 'failed':
        return (
          <span
            className="inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-medium"
            style={{
              backgroundColor: 'color-mix(in srgb, var(--fh-danger) 12%, transparent)',
              color: 'var(--fh-danger)',
            }}
          >
            <AlertCircle className="h-3 w-3" />
            {t.tasks.failed}
          </span>
        )
      default:
        return (
          <span className="inline-flex items-center gap-1.5 rounded-md border border-[var(--fh-border)] bg-[var(--fh-surface-muted)] px-2 py-0.5 text-[11px] font-medium text-[var(--fh-text-secondary)]">
            <PauseCircle className="h-3 w-3" />
            {t.tasks.pending}
          </span>
        )
    }
  }

  return (
    <div className="mx-auto max-w-[1360px] space-y-6 px-6 py-6 sm:px-8">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--fh-border)] pb-4">
        <div>
          <h1 className="font-editorial text-xl font-semibold tracking-tight text-[var(--fh-text)]">
            {t.tasks.title}
          </h1>
          <p className="mt-1 text-xs text-[var(--fh-text-secondary)]">{t.tasks.subtitle}</p>
        </div>

        <button
          type="button"
          onClick={() => refetch()}
          disabled={isFetching}
          className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--fh-border)] bg-[var(--fh-surface)] px-3 text-xs font-medium text-[var(--fh-text)] transition-colors hover:border-[var(--fh-border-strong)] hover:bg-[var(--fh-surface-hover)]"
        >
          <RefreshCw className={cn('h-3.5 w-3.5 text-[var(--fh-text-secondary)]', isFetching && 'animate-spin')} />
          <span>{zh ? '刷新状态' : 'Refresh'}</span>
        </button>
      </div>

      {/* Unified Summary Ribbon */}
      <div className="fh-panel grid grid-cols-2 divide-y divide-[var(--fh-border)] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <div className="px-5 py-4">
          <div className="text-[11.5px] text-[var(--fh-text-secondary)]">
            {zh ? '近期任务数' : 'Recent Tasks'}
          </div>
          <div className="font-mono-num mt-1 text-2xl font-semibold text-[var(--fh-text)]">
            {stats.total}
          </div>
        </div>
        <div className="px-5 py-4">
          <div className="text-[11.5px] text-[var(--fh-text-secondary)]">
            {zh ? '运行中' : 'Running'}
          </div>
          <div className="font-mono-num mt-1 text-2xl font-semibold text-[var(--fh-accent)]">
            {stats.running}
          </div>
        </div>
        <div className="px-5 py-4">
          <div className="text-[11.5px] text-[var(--fh-text-secondary)]">
            {zh ? '已完成' : 'Completed'}
          </div>
          <div
            className="font-mono-num mt-1 text-2xl font-semibold"
            style={{ color: 'var(--fh-success)' }}
          >
            {stats.completed}
          </div>
        </div>
        <div className="px-5 py-4">
          <div className="text-[11.5px] text-[var(--fh-text-secondary)]">
            {zh ? '累计抓取条目' : 'Items Crawled'}
          </div>
          <div className="font-mono-num mt-1 text-2xl font-semibold text-[var(--fh-text)]">
            {stats.totalCrawled}
          </div>
        </div>
      </div>

      {/* Data Table Panel */}
      <div className="fh-panel overflow-hidden">
        <div className="flex items-center justify-between border-b border-[var(--fh-border)] px-5 py-3.5">
          <h2 className="text-sm font-semibold text-[var(--fh-text)]">
            {zh ? '采集任务明细' : 'Execution Log'}
          </h2>
          <span className="font-mono-num flex items-center gap-1.5 text-[11px] text-[var(--fh-text-secondary)]">
            <Clock className="h-3 w-3 text-[var(--fh-accent)]" />
            {zh ? '每 5 秒自动轮询' : '5s Auto-Poll'}
          </span>
        </div>

        {isLoading ? (
          <div className="flex h-56 items-center justify-center gap-2 text-sm text-[var(--fh-text-secondary)]">
            <RefreshCw className="h-4 w-4 animate-spin text-[var(--fh-accent)]" />
            <span>{t.tasks.loading}</span>
          </div>
        ) : tasks && tasks.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--fh-border)] bg-[var(--fh-surface-muted)]/60 text-[11.5px] font-medium text-[var(--fh-text-secondary)]">
                  <th className="px-5 py-3 font-medium">ID</th>
                  <th className="px-4 py-3 font-medium">{zh ? '数据源 / 模式' : 'Source / Mode'}</th>
                  <th className="px-4 py-3 font-medium">{zh ? '状态' : 'Status'}</th>
                  <th className="px-4 py-3 text-right font-medium">{t.tasks.crawled}</th>
                  <th className="px-4 py-3 text-right font-medium">{t.tasks.saved}</th>
                  <th className="px-4 py-3 text-right font-medium">{t.tasks.duration}</th>
                  <th className="px-5 py-3 text-right font-medium">{t.tasks.createdAt}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--fh-border)]">
                {tasks.map((task) => (
                  <tr
                    key={task.id}
                    className="transition-colors hover:bg-[var(--fh-surface-hover)]"
                  >
                    <td className="font-mono-num px-5 py-3.5 text-xs font-medium text-[var(--fh-text-secondary)]">
                      #{task.id}
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2">
                        <span className="font-mono-num text-xs font-semibold uppercase text-[var(--fh-text)]">
                          {task.source}
                        </span>
                        <span className="rounded border border-[var(--fh-border)] bg-[var(--fh-surface-muted)] px-1.5 py-0.5 text-[10.5px] text-[var(--fh-text-secondary)]">
                          {task.mode === 'realtime' ? t.tasks.realtime : t.tasks.coldStart}
                        </span>
                      </div>
                      {task.progress && task.progress.percentage ? (
                        <div className="mt-2 w-40">
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--fh-surface-muted)]">
                            <div
                              className="h-full rounded-full bg-[var(--fh-accent)] transition-all"
                              style={{ width: `${task.progress.percentage}%` }}
                            />
                          </div>
                        </div>
                      ) : null}
                    </td>
                    <td className="px-4 py-3.5">{renderStatusPill(task.status)}</td>
                    <td className="font-mono-num px-4 py-3.5 text-right text-xs font-medium text-[var(--fh-text)]">
                      {task.crawled_count}
                    </td>
                    <td className="font-mono-num px-4 py-3.5 text-right text-xs font-medium text-[var(--fh-text)]">
                      {task.saved_count}
                    </td>
                    <td className="font-mono-num px-4 py-3.5 text-right text-xs text-[var(--fh-text-secondary)]">
                      {task.execution_time ? `${task.execution_time.toFixed(2)}s` : '—'}
                    </td>
                    <td className="font-mono-num px-5 py-3.5 text-right text-xs text-[var(--fh-text-secondary)]">
                      {formatRelativeTime(task.created_at, t.time)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="py-16 text-center text-sm text-[var(--fh-text-secondary)]">
            {t.tasks.noTasks}
          </div>
        )}
      </div>
    </div>
  )
}
