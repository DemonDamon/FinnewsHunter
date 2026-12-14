import { apiClient, stockApi, taskApi } from '@/lib/api-client'
import type { CrawlTask } from '@/types/api'
import { InvalidResponse } from './operations'

export const TASK_LIMIT = 30

export async function recentTasks() {
  const tasks = await taskApi.getTaskList({ limit: TASK_LIMIT })
  if (!Array.isArray(tasks) || tasks.some(task =>
    !Number.isInteger(task?.id) || typeof task.source !== 'string' ||
    typeof task.status !== 'string' || typeof task.mode !== 'string' ||
    typeof task.created_at !== 'string' || !Number.isFinite(task.crawled_count) ||
    !Number.isFinite(task.saved_count)
  )) throw new InvalidResponse()
  return tasks
}

// The worker records page progress for batch jobs and current/total for stock crawls.
export function taskProgress(task: CrawlTask) {
  const progress = task.progress as (CrawlTask['progress'] & {
    current?: number
    total?: number
    message?: string
  }) | null
  const { current, total, percentage, message } = progress ?? {}
  const percent = percentage ?? (
    typeof current === 'number' && typeof total === 'number' && Number.isFinite(total) && total > 0
      ? Math.round(current / total * 10000) / 100 : undefined
  )
  return {
    percent: typeof percent === 'number' && percent >= 0 && percent <= 100 ? percent : undefined,
    page: progress?.current_page ?? task.current_page,
    message: typeof message === 'string' ? message.trim() : '',
  }
}

type Submission = { success: boolean; message: string; task_id?: number }

// No retry-by-id endpoint: only resubmit a failed job when its original arguments are known.
export function retryFor({ status, mode, source, config }: CrawlTask): (() => Promise<Submission>) | null {
  if (status !== 'failed' || !config || !source.trim()) return null
  if (mode === 'targeted') {
    const { stock_code, stock_name, days } = config
    if (typeof stock_code !== 'string' || !/^(?:SH|SZ)?\d{6}$/i.test(stock_code) ||
        typeof stock_name !== 'string' || !stock_name.trim() ||
        !Number.isInteger(days) || days < 1 || days > 90) return null
    return () => stockApi.startTargetedCrawl(stock_code, stock_name, days)
  }
  if (source === 'targeted') return null
  if (mode === 'cold_start') {
    const { start_page, end_page } = config
    if (!Number.isInteger(start_page) || !Number.isInteger(end_page) ||
        start_page < 1 || end_page < start_page || end_page > 100) return null
    return () => taskApi.triggerColdStart({ source, start_page, end_page })
  }
  if (mode === 'realtime' && typeof config.force_refresh === 'boolean') {
    const force_refresh = config.force_refresh
    return async () => (await apiClient.post<Submission>('/tasks/realtime', { source, force_refresh })).data
  }
  return null
}
