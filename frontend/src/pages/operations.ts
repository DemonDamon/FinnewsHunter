// Both APIs serialize datetime.utcnow() without an offset.
export function localTime(value: string | number, zh: boolean) {
  const date = new Date(
    typeof value === 'string' && !/(?:Z|[+-]\d\d:?\d\d)$/i.test(value) ? `${value}Z` : value
  )
  if (!Number.isFinite(date.getTime())) return '—'
  return date.toLocaleString(zh ? 'zh-CN' : 'en-GB', {
    month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    hour12: false,
  })
}

export function duration(seconds?: number | null) {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return '—'
  return seconds > 0 && seconds < 0.01 ? '<0.01s' : `${seconds.toFixed(2)}s`
}

export class InvalidResponse extends Error {}

export function failureReason(error: unknown, zh: boolean) {
  if (error instanceof InvalidResponse) return zh ? '服务返回的数据格式异常' : 'Invalid response from server'
  const { response, code, message } = (error ?? {}) as {
    response?: { data?: { detail?: unknown; message?: unknown }; status?: number }
    code?: string
    message?: string
  }
  if (code === 'ERR_NETWORK') return zh ? '无法连接服务' : 'Cannot reach the service'
  if (code === 'ECONNABORTED') return zh ? '请求超时' : 'Request timed out'
  const detail = response?.data?.detail ?? response?.data?.message
  if (typeof detail === 'string' && detail.trim()) return detail
  if (response?.status) return `HTTP ${response.status}`
  return message || (zh ? '服务未返回原因' : 'No reason provided')
}
