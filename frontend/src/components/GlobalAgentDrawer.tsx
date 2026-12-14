import { useCallback, useEffect, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import {
  X,
  Plus,
  ArrowUp,
  Loader2,
  CheckCircle2,
  XCircle,
  ArrowUpRight,
  History,
  Trash2,
  Square,
  Search,
  Copy,
  Check,
  RotateCcw,
  ThumbsUp,
  ThumbsDown,
} from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { cn } from '@/lib/utils'
import { llmApi } from '@/lib/api-client'
import { useAppearanceMode, useThemePreference, applyThemePreference, type ThemePreference } from '@/theme/appearance'
import { useLanguageStore } from '@/store/useLanguageStore'
import { BrandMark, ResearchPanel } from '@/layout/ResearchPanel'
import { useResearchDesk } from '@/store/useResearchDesk'
import { ToolCallCard, ToolTrace, toolLabelZh, type ToolCallView } from '@/components/meta-agent/ToolCallCard'
import { normalizeFollowupCode, type FollowupAction } from '@/components/meta-agent/followups'
import { ResearchExtras } from '@/components/meta-agent/ResearchExtras'
import {
  appendSelection, readFollowups, researchQuestions, shouldSubmit, type NewsEvidence,
} from '@/components/meta-agent/research'

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000/api/v1'
const MAX_MESSAGE_LENGTH = 4000

type AgentAction =
  | { type: 'set_theme'; mode: ThemePreference }
  | { type: 'navigate'; path: string }
  | { type: 'open_stock'; code: string }
  | { type: 'update_settings'; patch: Record<string, Record<string, unknown>> }
  | { type: 'reload_page' }

interface ActionResult {
  label: string
  ok: boolean
}

interface PendingConfirmCall {
  id: string
  name: string
  arguments: Record<string, unknown>
  level: string
}

type MessageSegment =
  | { kind: 'text'; text: string }
  | { kind: 'tool'; call: ToolCallView }

interface UiMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  streaming?: boolean
  durationMs?: number
  actionResults?: ActionResult[]
  toolCalls?: ToolCallView[]
  followups?: FollowupAction[]
  pendingConfirm?: PendingConfirmCall[]
  pendingActions?: AgentAction[]
  segments?: MessageSegment[]
  feedback?: { rating: 'up' | 'down' | null; text?: string; submittedAt?: number }
  createdAt: Date
}

function appendTextSegment(segments: MessageSegment[], delta: string): MessageSegment[] {
  if (!delta) return segments
  const last = segments[segments.length - 1]
  if (last && last.kind === 'text') {
    return [...segments.slice(0, -1), { kind: 'text', text: last.text + delta }]
  }
  return [...segments, { kind: 'text', text: delta }]
}

function upsertToolSegment(segments: MessageSegment[], call: ToolCallView): MessageSegment[] {
  const idx = segments.findIndex(s => s.kind === 'tool' && s.call.id === call.id)
  if (idx < 0) return [...segments, { kind: 'tool', call }]
  return segments.map((s, i) => (i === idx && s.kind === 'tool' ? { kind: 'tool' as const, call } : s))
}

function updateToolSegment(
  segments: MessageSegment[],
  id: string,
  patch: Partial<Pick<ToolCallView, 'status' | 'summary'>>,
): MessageSegment[] {
  return segments.map(s => {
    if (s.kind !== 'tool' || s.call.id !== id) return s
    return {
      kind: 'tool' as const,
      call: {
        ...s.call,
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        ...(patch.summary !== undefined ? { summary: patch.summary } : {}),
      },
    }
  })
}

function messageSegments(m: UiMessage): MessageSegment[] {
  if (m.segments && m.segments.length > 0) return m.segments
  const segs: MessageSegment[] = []
  if (m.content) segs.push({ kind: 'text', text: m.content })
  for (const call of m.toolCalls ?? []) segs.push({ kind: 'tool', call })
  return segs
}

function plainText(m: UiMessage): string {
  const texts = messageSegments(m)
    .filter(s => s.kind === 'text')
    .map(s => s.text)
  return texts.length > 0 ? texts.join('\n') : m.content
}

function isToolCall(raw: unknown): raw is ToolCallView {
  if (!raw || typeof raw !== 'object') return false
  const call = raw as Record<string, unknown>
  return typeof call.id === 'string' && typeof call.name === 'string'
    && (call.status === 'running' || call.status === 'done' || call.status === 'error')
    && (call.summary === undefined || typeof call.summary === 'string')
}

function sanitizeSegments(raw: unknown): MessageSegment[] | undefined {
  if (!Array.isArray(raw)) return undefined
  for (const item of raw) {
    if (!item || typeof item !== 'object') return undefined
    const seg = item as Record<string, unknown>
    if (seg.kind === 'text') {
      if (typeof seg.text !== 'string') return undefined
    } else if (seg.kind === 'tool') {
      if (!isToolCall(seg.call)) return undefined
    } else {
      return undefined
    }
  }
  return raw as MessageSegment[]
}

interface SendOptions {
  confirmedToolCalls?: { name: string; arguments: Record<string, unknown> }[]
  pendingUiActions?: AgentAction[]
  fromQueue?: boolean
}

const SESSIONS_KEY = 'fh-global-agent-sessions-v2'
const LEGACY_KEY = 'fh-global-agent-messages-v1'

interface QueuedFollowUp {
  id: string
  text: string
  createdAt: number
}

interface AgentSession {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  messages: UiMessage[]
  queued: QueuedFollowUp[]
}

interface DrawerStoreV2 {
  version: 2
  currentId: string
  sessions: AgentSession[]
}

function makeSessionId(): string {
  return (
    (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `s-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`)
  )
}

function restoreMessages(raw: unknown): UiMessage[] {
  if (!Array.isArray(raw)) return []
  const restored: UiMessage[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const record = item as Record<string, unknown>
    if (record.role !== 'user' && record.role !== 'assistant') continue
    if (typeof record.content !== 'string') continue
    const createdAt = new Date(record.createdAt as string)
    const segments = sanitizeSegments(record.segments)
    let feedback: UiMessage['feedback']
    const rawFeedback = record.feedback
    if (rawFeedback && typeof rawFeedback === 'object' && !Array.isArray(rawFeedback)) {
      const fb = rawFeedback as Record<string, unknown>
      if (fb.rating === 'up' || fb.rating === 'down' || fb.rating === null) {
        feedback = {
          rating: fb.rating,
          ...(typeof fb.text === 'string' ? { text: fb.text } : {}),
          ...(typeof fb.submittedAt === 'number' && Number.isFinite(fb.submittedAt)
            ? { submittedAt: fb.submittedAt }
            : {}),
        }
      }
    }
    restored.push({
      ...(record as unknown as UiMessage),
      id: typeof record.id === 'string' && record.id ? record.id : `restored-${restored.length}`,
      role: record.role,
      content: record.content,
      streaming: false,
      segments,
      toolCalls: Array.isArray(record.toolCalls) ? record.toolCalls.filter(isToolCall) : undefined,
      followups: record.followups === undefined ? undefined : readFollowups(record.followups),
      feedback,
      createdAt: Number.isNaN(createdAt.getTime()) ? new Date() : createdAt,
    })
  }
  return restored
}

function restoreQueued(raw: unknown): QueuedFollowUp[] {
  if (!Array.isArray(raw)) return []
  const restored: QueuedFollowUp[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const record = item as Record<string, unknown>
    if (typeof record.text !== 'string' || !record.text) continue
    restored.push({
      id: typeof record.id === 'string' && record.id ? record.id : `q-restored-${restored.length}`,
      text: record.text,
      createdAt: typeof record.createdAt === 'number' && Number.isFinite(record.createdAt) ? record.createdAt : Date.now(),
    })
  }
  return restored.slice(0, 10)
}

function saveDrawerStore(store: DrawerStoreV2): void {
  try {
    const sessions = [...store.sessions]
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 20)
      .map(s => ({
        ...s,
        messages: s.messages.slice(-60).map(m => ({ ...m, streaming: false, content: m.content.slice(0, 4000) })),
        queued: s.queued.slice(0, 10),
      }))
    localStorage.setItem(SESSIONS_KEY, JSON.stringify({ version: 2, currentId: store.currentId, sessions }))
  } catch {
    /* ignore quota / unavailable storage */
  }
}

function makeEmptySession(title: string): AgentSession {
  const now = Date.now()
  return { id: makeSessionId(), title, createdAt: now, updatedAt: now, messages: [], queued: [] }
}

function loadDrawerStore(defaultTitle: string): DrawerStoreV2 {
  try {
    const raw = localStorage.getItem(SESSIONS_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as { currentId?: unknown; sessions?: unknown }
      if (parsed && typeof parsed === 'object' && Array.isArray(parsed.sessions)) {
        const sessions: AgentSession[] = []
        for (const item of parsed.sessions) {
          if (!item || typeof item !== 'object') continue
          const record = item as Record<string, unknown>
          if (typeof record.id !== 'string' || !record.id) continue
          sessions.push({
            id: record.id,
            title: typeof record.title === 'string' && record.title ? record.title : defaultTitle,
            createdAt: typeof record.createdAt === 'number' && Number.isFinite(record.createdAt) ? record.createdAt : Date.now(),
            updatedAt: typeof record.updatedAt === 'number' && Number.isFinite(record.updatedAt) ? record.updatedAt : Date.now(),
            messages: restoreMessages(record.messages).slice(-60),
            queued: restoreQueued(record.queued),
          })
        }
        if (sessions.length > 0) {
          const currentId =
            typeof parsed.currentId === 'string' && sessions.some(s => s.id === parsed.currentId)
              ? parsed.currentId
              : sessions[0].id
          return { version: 2, currentId, sessions }
        }
      }
    }
  } catch {
    /* fall through to legacy migration */
  }
  try {
    const legacyRaw = localStorage.getItem(LEGACY_KEY)
    if (legacyRaw) {
      const messages = restoreMessages(JSON.parse(legacyRaw) as unknown).slice(-60)
      if (messages.length > 0) {
        const firstUser = messages.find(m => m.role === 'user')
        const title = firstUser ? firstUser.content.slice(0, 24) || defaultTitle : defaultTitle
        const session: AgentSession = {
          id: makeSessionId(),
          title,
          createdAt: messages[0].createdAt.getTime(),
          updatedAt: messages[messages.length - 1].createdAt.getTime(),
          messages,
          queued: [],
        }
        const migrated: DrawerStoreV2 = { version: 2, currentId: session.id, sessions: [session] }
        saveDrawerStore(migrated)
        try {
          localStorage.removeItem(LEGACY_KEY)
        } catch {
          /* ignore unavailable storage */
        }
        return migrated
      }
    }
  } catch {
    /* fall through to a single empty session */
  }
  const session = makeEmptySession(defaultTitle)
  return { version: 2, currentId: session.id, sessions: [session] }
}

function formatConfirmArgs(args: Record<string, unknown>): string {
  return Object.entries(args)
    .map(([key, value]) => `${key}=${value !== null && typeof value === 'object' ? JSON.stringify(value) : String(value)}`)
    .join(' · ')
    .slice(0, 80)
}

interface SettingsSummary {
  default_provider?: string
  default_model?: string
  temperature?: number
  debate_default_mode?: string
  crawl_auto_refresh_seconds?: number
  available_providers?: string[]
}

function AssistantTextBubble({ text, cursor }: { text: string; cursor?: boolean }) {
  return (
    <div className="w-full min-w-0 text-sm leading-relaxed text-[var(--fh-text)]">
      <div className="fh-markdown max-w-none">
        <ReactMarkdown remarkPlugins={[remarkGfm]}>{text}</ReactMarkdown>
        {cursor ? (
          <span className="ml-1 inline-block h-4 w-2 animate-pulse rounded-sm bg-current opacity-70 align-middle" />
        ) : null}
      </div>
    </div>
  )
}

function AssistantSegments({ message, zh }: { message: UiMessage; zh: boolean }) {
  const segs = messageSegments(message)
  if (segs.length === 0) {
    if (!message.streaming) return null
    return (
      <div className="py-1 text-sm leading-relaxed text-[var(--fh-text)]">
        <div className="flex items-center gap-2 text-[var(--fh-text-secondary)]">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span className="text-sm">{zh ? '思考中…' : 'Thinking…'}</span>
        </div>
      </div>
    )
  }

  const streaming = !!message.streaming
  const toolCalls = segs.flatMap(seg => (seg.kind === 'tool' ? [seg.call] : []))
  if (!streaming && toolCalls.length > 0) {
    const texts = segs.filter((seg): seg is Extract<MessageSegment, { kind: 'text' }> => seg.kind === 'text')
    return (
      <div className="flex w-full max-w-full flex-col items-start gap-1.5">
        <div className="flex w-full items-baseline gap-1">
          <span className="shrink-0 text-xs text-[var(--fh-text-secondary)]">{zh ? '工具记录' : 'Tools'}</span>
          <ToolTrace calls={toolCalls} durationMs={message.durationMs} zh={zh} />
        </div>
        {texts.map((seg, segIdx) => (
          <AssistantTextBubble key={`text-${segIdx}`} text={seg.text} />
        ))}
      </div>
    )
  }

  return (
    <div className="flex w-full max-w-full flex-col items-start gap-1.5">
      {segs.map((seg, segIdx, all) =>
        seg.kind === 'text' ? (
          <AssistantTextBubble
            key={`text-${segIdx}`}
            text={seg.text}
            cursor={streaming && segIdx === all.length - 1}
          />
        ) : (
          <ToolCallCard key={seg.call.id} call={seg.call} zh={zh} live={streaming} />
        ),
      )}
    </div>
  )
}

function pageLabel(pathname: string, zh: boolean): string {
  if (pathname === '/') return zh ? '市场概览' : 'Overview'
  if (pathname.startsWith('/news')) return zh ? '新闻流' : 'News'
  if (pathname.startsWith('/stock/')) return zh ? '个股分析' : 'Stock Analysis'
  if (pathname.startsWith('/stock')) return zh ? '个股搜索' : 'Stock Search'
  if (pathname.startsWith('/agents')) return zh ? '智能体监控' : 'Agent Monitor'
  if (pathname.startsWith('/tasks')) return zh ? '采集任务' : 'Tasks'
  if (pathname.startsWith('/alpha-mining')) return zh ? '因子研究' : 'Factors'
  if (pathname.startsWith('/settings')) return zh ? '设置' : 'Settings'
  return pathname
}

export default function GlobalAgentDrawer() {
  const location = useLocation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { lang } = useLanguageStore()
  const zh = lang === 'zh'
  const appearanceMode = useAppearanceMode()
  const [themePref] = useThemePreference()

  const { assistantOpen: open, setAssistantOpen: setOpen } = useResearchDesk()
  const [store, setStore] = useState<DrawerStoreV2>(() => loadDrawerStore(zh ? '新对话' : 'New session'))
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const [settingsSummary, setSettingsSummary] = useState<SettingsSummary | null>(null)
  const [showHistory, setShowHistory] = useState(false)
  const [historyQuery, setHistoryQuery] = useState('')
  const [feedbackEditorMsgId, setFeedbackEditorMsgId] = useState<string | null>(null)
  const [feedbackDraft, setFeedbackDraft] = useState('')
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null)
  const [newsId, setNewsId] = useState<number | null>(null)

  const storeRef = useRef<DrawerStoreV2>(store)
  const messagesRef = useRef<UiMessage[]>([])
  const abortRef = useRef<AbortController | null>(null)
  const sendingRef = useRef(false)
  const stoppedByUserRef = useRef(false)
  const sendNowRef = useRef<((text: string, opts?: SendOptions) => Promise<void>) | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const focusSelection = useRef(false)

  const currentSession = store.sessions.find(s => s.id === store.currentId) ?? store.sessions[0]!
  const messages = currentSession.messages
  const queued = currentSession.queued
  const stockCode = normalizeFollowupCode(location.pathname.match(/^\/stock\/([^/]+)\/?$/)?.[1] ?? '')
  const tooLong = input.trim().length > MAX_MESSAGE_LENGTH
  const queueFull = sending && queued.length >= 10

  useEffect(() => {
    const onAsk = (event: Event) => {
      const text: unknown = (event as CustomEvent<unknown>).detail
      if (typeof text !== 'string' || !text.trim()) return
      focusSelection.current = true
      setShowHistory(false)
      setOpen(true)
      setInput(prev => appendSelection(prev, text))
    }
    window.addEventListener('fh:ask', onAsk)
    return () => window.removeEventListener('fh:ask', onAsk)
  }, [setOpen])

  useLayoutEffect(() => {
    const field = inputRef.current
    if (!open || !field) return
    field.style.height = 'auto'
    field.style.height = `${field.scrollHeight}px`
    if (focusSelection.current) {
      focusSelection.current = false
      field.focus()
      field.setSelectionRange(field.value.length, field.value.length)
      field.scrollTop = field.scrollHeight
    }
  }, [open, input])

  const revealTarget = () => {
    if (scrollRef.current?.closest('dialog')?.dataset.docked !== 'true') setOpen(false)
  }

  const openStockChart = (code: string) => {
    revealTarget()
    if (stockCode === code && location.hash === '#kline') {
      document.getElementById('kline')?.scrollIntoView({ block: 'start' })
    } else {
      navigate(`/stock/${code}#kline`)
    }
  }

  const openEvidence = (source: NewsEvidence) => {
    revealTarget()
    if ('newsId' in source) {
      setNewsId(source.newsId)
      if (location.pathname !== '/news') navigate('/news')
    } else {
      navigate(`/news?q=${encodeURIComponent(source.query)}`)
    }
  }

  // NewsListPage subscribes to news-select on mount, after navigation.
  useEffect(() => {
    if (newsId === null || location.pathname !== '/news') return
    window.dispatchEvent(new CustomEvent('news-select', { detail: newsId }))
    setNewsId(null)
  }, [newsId, location.pathname])

  const setMessages = useCallback<Dispatch<SetStateAction<UiMessage[]>>>(action => {
    const targetId = storeRef.current.currentId
    setStore(prev => {
      const session = prev.sessions.find(s => s.id === targetId) ?? prev.sessions.find(s => s.id === prev.currentId)
      if (!session) return prev
      const prevMessages = session.messages
      const nextMessages =
        typeof action === 'function' ? (action as (p: UiMessage[]) => UiMessage[])(prevMessages) : action
      if (nextMessages === prevMessages) return prev
      const changed =
        nextMessages.length !== prevMessages.length || nextMessages.some((m, i) => m !== prevMessages[i])
      if (!changed) return prev
      const hasUserBefore = prevMessages.some(m => m.role === 'user')
      const firstUser = nextMessages.find(m => m.role === 'user')
      const title =
        !hasUserBefore && firstUser ? firstUser.content.trim().slice(0, 24) || session.title : session.title
      return {
        ...prev,
        sessions: prev.sessions.map(s =>
          s.id === session.id ? { ...s, messages: nextMessages, title, updatedAt: Date.now() } : s,
        ),
      }
    })
  }, [])

  const abortCurrentStream = useCallback(() => {
    stoppedByUserRef.current = true
    abortRef.current?.abort()
    abortRef.current = null
    sendingRef.current = false
    setSending(false)
  }, [])

  useEffect(() => {
    messagesRef.current = messages
    storeRef.current = store
    saveDrawerStore(store)
  }, [store, messages])

  useEffect(() => {
    const el = scrollRef.current
    if (el && messages.length) el.scrollTop = el.scrollHeight
  }, [messages, open])

  const refreshSettingsSummary = useCallback(async () => {
    try {
      const view = (await llmApi.getSettings()) as unknown as Record<string, any>
      const inf = view?.inference ?? {}
      setSettingsSummary({
        default_provider: inf.default_provider,
        default_model: inf.default_model,
        temperature: inf.temperature,
        debate_default_mode: view?.debate?.default_mode,
        crawl_auto_refresh_seconds: view?.crawl?.auto_refresh_seconds,
        available_providers: view?.providers ? Object.keys(view.providers) : undefined,
      })
    } catch {
      setSettingsSummary(null)
    }
  }, [])

  useEffect(() => {
    if (open) void refreshSettingsSummary()
  }, [open, refreshSettingsSummary])

  const buildContext = useCallback(async () => {
    const stockMatch = location.pathname.match(/^\/stock\/(.+)$/)
    return {
      route: location.pathname,
      page: pageLabel(location.pathname, zh),
      stockCode: stockMatch?.[1] ?? null,
      appearanceMode,
      themePreference: themePref,
      language: lang,
      settings: settingsSummary,
    }
  }, [location.pathname, appearanceMode, themePref, lang, settingsSummary, zh])

  const executeAction = useCallback(
    async (action: AgentAction): Promise<ActionResult> => {
      try {
        switch (action.type) {
          case 'set_theme': {
            applyThemePreference(action.mode)
            const label =
              action.mode === 'dark'
                ? zh ? '已切换到深色主题' : 'Switched to dark theme'
                : action.mode === 'light'
                  ? zh ? '已切换到浅色主题' : 'Switched to light theme'
                  : zh ? '已切换为跟随系统' : 'Now following system theme'
            return { ok: true, label }
          }
          case 'navigate':
            navigate(action.path)
            return { ok: true, label: zh ? `已打开：${action.path}` : `Opened ${action.path}` }
          case 'open_stock':
            navigate(`/stock/${action.code}`)
            return { ok: true, label: zh ? `已打开 ${action.code} 个股分析` : `Opened stock ${action.code}` }
          case 'reload_page':
            window.setTimeout(() => window.location.reload(), 800)
            return { ok: true, label: zh ? '页面即将刷新' : 'Reloading page' }
          case 'update_settings': {
            const view = (await llmApi.getSettings()) as unknown as Record<string, any>
            const flat: string[] = []
            for (const [section, kv] of Object.entries(action.patch)) {
              view[section] = { ...(view[section] ?? {}), ...kv }
              for (const [k, v] of Object.entries(kv)) flat.push(`${section}.${k} = ${String(v)}`)
            }
            await llmApi.updateSettings(view as never)
            await queryClient.invalidateQueries()
            await refreshSettingsSummary()
            return { ok: true, label: `${zh ? '设置已更新' : 'Settings updated'}：${flat.join('，')}` }
          }
        }
      } catch (error) {
        return { ok: false, label: `${zh ? '执行失败' : 'Failed'}：${String((error as Error)?.message || error).slice(0, 60)}` }
      }
    },
    [navigate, queryClient, refreshSettingsSummary, zh],
  )

  const sendNow = useCallback(
    async (rawText: string, opts?: SendOptions) => {
      const text = rawText.trim()
      if (!text || sendingRef.current) return
      const ownerSessionId = storeRef.current.currentId
      stoppedByUserRef.current = false
      const asstId = `a-${Date.now()}`
      setMessages(prev => [
        ...prev,
        { id: `u-${Date.now()}`, role: 'user', content: text, createdAt: new Date() },
        { id: asstId, role: 'assistant', content: '', streaming: true, createdAt: new Date() },
      ])
      setInput(prev => (prev.trim() === text ? '' : prev))
      setSending(true)
      sendingRef.current = true
      const startedAt = Date.now()
      const controller = new AbortController()
      abortRef.current = controller

      const failMessage = (detail: string) => {
        console.error('Meta agent failed:', detail)
        const friendly = /do request failed|InternalServerError|upstream|litellm/i.test(detail)
          ? zh ? '回复失败：模型服务暂时不可用，请稍后重试。' : 'Reply failed: model service unavailable, please retry.'
          : `${zh ? '回复失败' : 'Reply failed'}：${detail.slice(0, 120)}`
        setMessages(prev =>
          prev.map(m => (m.id === asstId ? { ...m, streaming: false, content: m.content || `⚠️ ${friendly}` } : m)),
        )
      }

      try {
        const context = await buildContext()
        if (opts?.pendingUiActions?.length) {
          ;(context as Record<string, unknown>).pendingUiActions = opts.pendingUiActions
        }
        const history = messagesRef.current
          .filter(m => !m.streaming && m.content)
          .slice(-10)
          .map(m => {
            let content = m.content
            if (m.role === 'assistant') {
              const parts: string[] = []
              for (const t of m.toolCalls ?? []) parts.push(`${t.name}${t.summary ? ': ' + t.summary : ''}`)
              for (const r of m.actionResults ?? []) parts.push(`页面动作: ${r.label}`)
              if (parts.length > 0) {
                content = `${content}\n[工具证据] ${parts.join('; ').slice(0, 300)}`
              }
            }
            return { role: m.role, content: content.slice(0, 2200) }
          })
        const resp = await fetch(`${API_BASE_URL}/agents/meta-agent/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: text, context, history, confirmed_tool_calls: opts?.confirmedToolCalls }),
          signal: controller.signal,
        })
        if (!resp.ok || !resp.body) throw new Error(`HTTP ${resp.status}`)
        const reader = resp.body.getReader()
        const decoder = new TextDecoder()
        let buffer = ''
        let currentEvent = ''
        let currentData = ''
        let pendingActions: AgentAction[] = []
        let streamError: string | null = null

        const handleSse = (eventType: string, data: any) => {
          if (eventType === 'chunk' && typeof data?.content === 'string') {
            const delta: string = data.content
            setMessages(prev =>
              prev.map(m =>
                m.id === asstId
                  ? { ...m, content: m.content + delta, segments: appendTextSegment(m.segments ?? [], delta) }
                  : m,
              ),
            )
          } else if (eventType === 'actions' && Array.isArray(data?.actions)) {
            pendingActions = data.actions as AgentAction[]
          } else if (eventType === 'followups') {
            const followups = readFollowups(data?.actions)
            setMessages(prev => prev.map(m => m.id === asstId ? { ...m, followups } : m))
          } else if (eventType === 'tool_call' && typeof data?.id === 'string' && typeof data?.name === 'string') {
            const call: ToolCallView = {
              id: data.id,
              name: data.name,
              arguments:
                data.arguments && typeof data.arguments === 'object' && !Array.isArray(data.arguments)
                  ? (data.arguments as Record<string, unknown>)
                  : undefined,
              level: typeof data.level === 'string' ? data.level : undefined,
              status: 'running',
            }
            setMessages(prev =>
              prev.map(m => {
                if (m.id !== asstId) return m
                return {
                  ...m,
                  toolCalls: m.toolCalls?.some(c => c.id === call.id) ? m.toolCalls : [...(m.toolCalls ?? []), call],
                  segments: upsertToolSegment(m.segments ?? [], call),
                }
              }),
            )
          } else if (eventType === 'tool_result' && typeof data?.id === 'string') {
            const resultId: string = data.id
            const ok = data?.ok === true
            const summary = typeof data?.summary === 'string' ? data.summary : undefined
            setMessages(prev =>
              prev.map(m => {
                if (m.id !== asstId) return m
                return {
                  ...m,
                  toolCalls: m.toolCalls
                    ? m.toolCalls.map(c =>
                        c.id === resultId ? { ...c, status: ok ? 'done' : 'error', summary: summary ?? c.summary } : c,
                      )
                    : m.toolCalls,
                  segments: updateToolSegment(m.segments ?? [], resultId, {
                    status: ok ? 'done' : 'error',
                    ...(summary !== undefined ? { summary } : {}),
                  }),
                }
              }),
            )
          } else if (eventType === 'confirm_required' && Array.isArray(data?.calls)) {
            const calls: PendingConfirmCall[] = data.calls
              .filter((c: any) => c && typeof c.name === 'string')
              .map((c: any, idx: number) => ({
                id: typeof c.id === 'string' ? c.id : `confirm-${idx}`,
                name: c.name,
                arguments:
                  c.arguments && typeof c.arguments === 'object' && !Array.isArray(c.arguments)
                    ? (c.arguments as Record<string, unknown>)
                    : {},
                level: typeof c.level === 'string' ? c.level : 'write',
              }))
            const pendingUiActions: AgentAction[] = Array.isArray(data?.pending_actions)
              ? data.pending_actions.filter(
                  (a: any) => a && typeof a === 'object' && typeof a.type === 'string',
                )
              : []
            setMessages(prev =>
              prev.map(m =>
                m.id === asstId
                  ? {
                      ...m,
                      pendingConfirm: calls,
                      pendingActions: pendingUiActions.length ? pendingUiActions : undefined,
                    }
                  : m,
              ),
            )
          } else if (eventType === 'error') {
            streamError = String(data?.message || '回复失败')
          }
        }

        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          const lines = buffer.split(/\r?\n/)
          buffer = lines.pop() || ''
          for (const line of lines) {
            if (line.startsWith('event: ')) {
              currentEvent = line.slice(7).trim()
            } else if (line.startsWith('data: ')) {
              currentData = line.slice(6)
            } else if (line === '' && currentEvent && currentData) {
              try {
                handleSse(currentEvent, JSON.parse(currentData))
              } catch {
                /* ignore malformed event */
              }
              currentEvent = ''
              currentData = ''
            }
          }
        }

        if (streamError) throw new Error(streamError)

        const results: ActionResult[] = []
        for (const action of pendingActions) {
          results.push(await executeAction(action))
        }
        setMessages(prev =>
          prev.map(m =>
            m.id === asstId
              ? { ...m, streaming: false, durationMs: Date.now() - startedAt, actionResults: results.length ? results : undefined }
              : m,
          ),
        )
      } catch (error) {
        if ((error as Error)?.name !== 'AbortError') {
          failMessage(String((error as Error)?.message || error))
        } else {
          setMessages(prev =>
            prev.map(m =>
              m.id === asstId
                ? { ...m, streaming: false, content: m.content || (zh ? '已停止生成。' : 'Generation stopped.') }
                : m,
            ),
          )
        }
      } finally {
        if (abortRef.current === controller) abortRef.current = null
        if (storeRef.current.currentId === ownerSessionId) {
          setSending(false)
          sendingRef.current = false
          if (!stoppedByUserRef.current) {
            const owner = storeRef.current.sessions.find(s => s.id === ownerSessionId)
            const next = owner?.queued?.[0]
            if (next) {
              setStore(prev => ({
                ...prev,
                sessions: prev.sessions.map(s =>
                  s.id === ownerSessionId && s.queued[0]?.id === next.id
                    ? { ...s, queued: s.queued.slice(1), updatedAt: Date.now() }
                    : s,
                ),
              }))
              void sendNowRef.current?.(next.text)
            }
          }
        }
      }
    },
    [buildContext, executeAction, setMessages, zh],
  )

  useEffect(() => {
    sendNowRef.current = sendNow
  }, [sendNow])

  const send = useCallback(
    async (rawText: string, opts?: SendOptions) => {
      const text = rawText.trim()
      if (!text) return
      if (sendingRef.current && !opts?.fromQueue) {
        const ownerSessionId = storeRef.current.currentId
        const queuedItem: QueuedFollowUp = {
          id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          text,
          createdAt: Date.now(),
        }
        setStore(prev => ({
          ...prev,
          sessions: prev.sessions.map(s =>
            s.id === ownerSessionId && s.queued.length < 10
              ? { ...s, queued: [...s.queued, queuedItem], updatedAt: Date.now() }
              : s,
          ),
        }))
        setInput(prev => (prev.trim() === text ? '' : prev))
        return
      }
      const runNow = sendNowRef.current ?? sendNow
      await runNow(text, opts)
    },
    [sendNow],
  )

  const submitFeedback = useCallback(
    async (message: UiMessage, rating: 'up' | 'down' | null, text?: string | null) => {
      try {
        const list = messagesRef.current
        const idx = list.findIndex(m => m.id === message.id)
        let question: string | null = null
        for (let i = idx - 1; i >= 0; i--) {
          if (list[i].role === 'user') {
            question = list[i].content.slice(0, 1000)
            break
          }
        }
        const answerText = plainText(message).slice(0, 2000)
        const resp = await fetch(`${API_BASE_URL}/agents/meta-agent/feedback`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            session_id: storeRef.current.currentId,
            message_id: message.id,
            rating,
            text: text ?? null,
            question,
            answer: answerText || null,
          }),
        })
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
      } catch (error) {
        console.error('Meta feedback failed:', error)
      }
    },
    [],
  )

  const handleRate = useCallback(
    (message: UiMessage, rating: 'up' | 'down') => {
      const current = message.feedback?.rating ?? null
      if (current === rating) {
        setMessages(prev =>
          prev.map(m =>
            m.id === message.id ? { ...m, feedback: { ...m.feedback, rating: null } } : m,
          ),
        )
        setFeedbackEditorMsgId(cur => (cur === message.id ? null : cur))
        void submitFeedback(message, null, null)
        return
      }
      setMessages(prev =>
        prev.map(m =>
          m.id === message.id ? { ...m, feedback: { ...m.feedback, rating } } : m,
        ),
      )
      setFeedbackEditorMsgId(message.id)
      setFeedbackDraft(message.feedback?.text ?? '')
      void submitFeedback(message, rating, null)
    },
    [setMessages, submitFeedback],
  )

  const handleCopyMessage = useCallback(async (message: UiMessage) => {
    try {
      await navigator.clipboard.writeText(plainText(message))
      setCopiedMsgId(message.id)
      window.setTimeout(() => {
        setCopiedMsgId(cur => (cur === message.id ? null : cur))
      }, 1500)
    } catch {
      /* clipboard unavailable: swallow */
    }
  }, [])

  const handleRetryMessage = useCallback(
    (msgIdx: number) => {
      if (sendingRef.current) return
      let userIdx = -1
      let userText = ''
      for (let i = msgIdx - 1; i >= 0; i--) {
        if (messagesRef.current[i]?.role === 'user') {
          userIdx = i
          userText = messagesRef.current[i].content
          break
        }
      }
      if (userIdx < 0 || !userText) return
      setMessages(prev => prev.slice(0, userIdx))
      setFeedbackEditorMsgId(null)
      setFeedbackDraft('')
      void send(userText)
    },
    [send, setMessages],
  )

  const switchSession = useCallback(
    (id: string) => {
      abortCurrentStream()
      setStore(prev => (prev.currentId === id ? prev : { ...prev, currentId: id }))
      setShowHistory(false)
      setInput('')
      setFeedbackEditorMsgId(null)
      setFeedbackDraft('')
    },
    [abortCurrentStream],
  )

  const createSession = useCallback(() => {
    abortCurrentStream()
    const session = makeEmptySession(zh ? '新对话' : 'New session')
    setStore(prev => ({ version: 2, currentId: session.id, sessions: [session, ...prev.sessions] }))
    setShowHistory(false)
    setInput('')
    setFeedbackEditorMsgId(null)
    setFeedbackDraft('')
  }, [abortCurrentStream, zh])

  const deleteSession = useCallback(
    (id: string) => {
      if (id === storeRef.current.currentId && sendingRef.current) abortCurrentStream()
      setStore(prev => {
        const remaining = prev.sessions.filter(s => s.id !== id)
        if (remaining.length === 0) {
          const session = makeEmptySession(zh ? '新对话' : 'New session')
          return { version: 2, currentId: session.id, sessions: [session] }
        }
        if (prev.currentId === id) {
          const next = [...remaining].sort((a, b) => b.updatedAt - a.updatedAt)[0]
          return { version: 2, currentId: next.id, sessions: remaining }
        }
        return { ...prev, sessions: remaining }
      })
    },
    [abortCurrentStream, zh],
  )

  const removeQueued = useCallback((queuedId: string) => {
    const ownerSessionId = storeRef.current.currentId
    setStore(prev => ({
      ...prev,
      sessions: prev.sessions.map(s =>
        s.id === ownerSessionId ? { ...s, queued: s.queued.filter(q => q.id !== queuedId) } : s,
      ),
    }))
  }, [])

  const suggestions = researchQuestions(location.pathname, stockCode, zh)
  const contextLabel = stockCode ?? pageLabel(location.pathname, zh)

  const timeLabel = (d: Date) =>
    d.toLocaleTimeString(zh ? 'zh-CN' : 'en-US', { hour: '2-digit', minute: '2-digit' })

  const historyQueryNorm = historyQuery.trim().toLowerCase()
  const historySessions = [...store.sessions]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .filter(
      s =>
        !historyQueryNorm ||
        s.title.toLowerCase().includes(historyQueryNorm) ||
        s.messages.some(m => m.content.toLowerCase().includes(historyQueryNorm)),
    )

  return (
      <ResearchPanel open={open} onClose={() => setOpen(false)} title={zh ? '研究助手' : 'Research assistant'}>
        <div className="flex h-full flex-col overflow-hidden rounded-2xl">
          {/* 头部 */}
          <div className="flex shrink-0 items-center justify-between gap-2 px-4 py-2">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <BrandMark className="w-7" />
              <span className="truncate text-sm font-semibold" title={currentSession.title}>
                {zh ? '研究助手' : 'Research assistant'}
              </span>
              <span
                className="ml-auto truncate text-[11px] text-[var(--fh-text-secondary)]"
                title={[settingsSummary?.default_provider, settingsSummary?.default_model].filter(Boolean).join(' · ')}
              >
                {contextLabel}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-0.5">
              <button
                type="button"
                onClick={() => setShowHistory(v => !v)}
                aria-label={zh ? '历史会话' : 'Session history'}
                aria-pressed={showHistory}
                className={cn(
                  'inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--fh-text-secondary)] transition-colors hover:bg-[var(--fh-surface-hover)] hover:text-[var(--fh-text)] focus:outline-none',
                  showHistory && 'bg-[var(--fh-surface-hover)] text-[var(--fh-text)]',
                )}
              >
                <History className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={createSession}
                aria-label={zh ? '新建对话' : 'New conversation'}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--fh-text-secondary)] transition-colors hover:bg-[var(--fh-surface-hover)] hover:text-[var(--fh-text)] focus:outline-none"
              >
                <Plus className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label={zh ? '收起研究助手' : 'Collapse'}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--fh-text-secondary)] transition-colors hover:bg-[var(--fh-surface-hover)] hover:text-[var(--fh-text)] focus:outline-none"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* 消息滚动区 */}
          <div className="relative min-h-0 flex-1">
          <div ref={scrollRef} className="h-full space-y-4 overflow-y-auto px-4 py-2">
            {messages.length === 0 ? (
              <div className="mx-auto flex min-h-full max-w-md flex-col justify-center py-5">
                <p className="text-base font-semibold tracking-tight">
                  {stockCode
                    ? (zh ? `一起研读 ${stockCode}` : `Research ${stockCode}`)
                    : (zh ? '想从哪里开始？' : 'What would you like to explore?')}
                </p>
                <div className="mt-4 space-y-2">
                  {suggestions.map(text => (
                    <button
                      key={text}
                      type="button"
                      onClick={() => void send(text)}
                      className="flex w-full items-center justify-between gap-3 rounded-lg bg-[var(--fh-accent-soft)] px-3 py-2.5 text-left text-[13px] leading-relaxed transition-colors hover:text-[var(--fh-accent)]"
                    >
                      {text}
                      <ArrowUpRight size={15} className="shrink-0 text-[var(--fh-accent)]" />
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((message, msgIdx) =>
                message.role === 'user' ? (
                  <div key={message.id} title={timeLabel(message.createdAt)}
                    className="whitespace-pre-wrap rounded-lg bg-[var(--fh-accent-soft)] px-3 py-2.5 text-[13px] leading-relaxed [overflow-wrap:anywhere]">
                    {message.content}
                  </div>
                ) : (
                  <div key={message.id}>
                    <div className="flex min-w-0 flex-col items-start">
                      <AssistantSegments message={message} zh={zh} />
                      {message.pendingConfirm && message.pendingConfirm.length > 0 && (
                        <div className="mt-1.5 w-full max-w-[340px] rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-2 text-[11px] text-amber-900">
                          <div className="font-medium">{zh ? '需要你确认后执行' : 'Confirmation required'}</div>
                          <ul className="mt-1 space-y-0.5">
                            {message.pendingConfirm.map(call => (
                              <li key={call.id} className="flex min-w-0 items-baseline gap-1.5">
                                <span className="shrink-0 font-medium">{zh ? toolLabelZh(call.name) : call.name}</span>
                                <span className="min-w-0 truncate">{formatConfirmArgs(call.arguments)}</span>
                              </li>
                            ))}
                          </ul>
                          <div className="mt-2 flex gap-1.5">
                            <button
                              type="button"
                              disabled={sending || message.streaming}
                              onClick={() => {
                                const pending = message.pendingConfirm ?? []
                                const pendingUiActions = message.pendingActions
                                setMessages(prev =>
                                  prev.map(m =>
                                    m.id === message.id
                                      ? { ...m, pendingConfirm: undefined, pendingActions: undefined }
                                      : m,
                                  ),
                                )
                                void send(
                                  '确认执行：' +
                                    pending.map(c => (zh ? toolLabelZh(c.name) : c.name)).join('、'),
                                  {
                                    confirmedToolCalls: pending.map(({ name, arguments: args }) => ({
                                      name,
                                      arguments: args,
                                    })),
                                    pendingUiActions,
                                  },
                                )
                              }}
                              className="rounded-md bg-amber-600 px-2.5 py-1 font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-40"
                            >
                              {zh ? '确认执行' : 'Confirm'}
                            </button>
                            <button
                              type="button"
                              disabled={sending || message.streaming}
                              onClick={() => {
                                setMessages(prev =>
                                  prev.map(m =>
                                    m.id === message.id
                                      ? { ...m, pendingConfirm: undefined, pendingActions: undefined }
                                      : m,
                                  ),
                                )
                                void send('取消执行刚才的操作')
                              }}
                              className="rounded-md border border-amber-300 bg-white px-2.5 py-1 text-amber-800 transition-opacity hover:opacity-90 disabled:opacity-40"
                            >
                              {zh ? '取消' : 'Cancel'}
                            </button>
                          </div>
                        </div>
                      )}
                      {message.actionResults && message.actionResults.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {message.actionResults.map((r, i) => (
                            <span
                              key={i}
                              className={cn(
                                'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]',
                                r.ok
                                  ? 'border-[var(--fh-accent-border)] bg-[var(--fh-accent-soft)] text-[var(--fh-accent)]'
                                  : 'border-rose-200 bg-rose-50 text-rose-600',
                              )}
                            >
                              {r.ok ? <CheckCircle2 className="h-3 w-3" /> : <XCircle className="h-3 w-3" />}
                              {r.label}
                            </span>
                          ))}
                        </div>
                      )}
                      {open && !showHistory && !message.streaming && (
                        <ResearchExtras
                          calls={messageSegments(message).flatMap(seg => seg.kind === 'tool' ? [seg.call] : [])}
                          followups={message.followups}
                          createdAt={message.createdAt}
                          latest={msgIdx === messages.length - 1}
                          zh={zh}
                          disabled={sending || !!message.pendingConfirm?.length}
                          currentPath={location.pathname}
                          onOpenStock={openStockChart}
                          onEvidence={openEvidence}
                          onPrompt={text => void send(text)}
                        />
                      )}
                      {message.durationMs != null &&
                        !message.streaming &&
                        !messageSegments(message).some(seg => seg.kind === 'tool') && (
                        <div className="mt-1 flex items-center gap-1 text-[11px] text-[var(--fh-text-secondary)]">
                          <CheckCircle2 className="h-3 w-3 text-emerald-500" />
                          {(message.durationMs / 1000).toFixed(1)}s
                        </div>
                      )}
                      {!message.streaming && (message.content || (message.segments && message.segments.length > 0)) && (
                        <>
                          <div className="mt-1 flex w-full items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void handleCopyMessage(message)}
                              aria-label={zh ? '复制' : 'Copy'}
                              title={zh ? '复制' : 'Copy'}
                              className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[var(--fh-text-secondary)] transition-colors hover:bg-[var(--fh-surface-hover)] hover:text-[var(--fh-text)] focus:outline-none"
                            >
                              {copiedMsgId === message.id ? (
                                <>
                                  <Check className="h-3.5 w-3.5 text-[var(--fh-accent)]" />
                                  <span className="text-[11px]">{zh ? '已复制' : 'Copied'}</span>
                                </>
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                            </button>
                            {msgIdx === messages.length - 1 && !sending && (
                              <button
                                type="button"
                                onClick={() => handleRetryMessage(msgIdx)}
                                aria-label={zh ? '重试' : 'Retry'}
                                title={zh ? '重试' : 'Retry'}
                                className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--fh-text-secondary)] transition-colors hover:bg-[var(--fh-surface-hover)] hover:text-[var(--fh-text)] focus:outline-none"
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                              </button>
                            )}
                            <span className="flex-1" />
                            <span className="text-[11px] text-[var(--fh-text-secondary)]">{timeLabel(message.createdAt)}</span>
                            <button
                              type="button"
                              onClick={() => handleRate(message, 'up')}
                              aria-label={
                                message.feedback?.rating === 'up'
                                  ? zh ? '取消点赞' : 'Remove like'
                                  : zh ? '点赞' : 'Like'
                              }
                              title={
                                message.feedback?.rating === 'up'
                                  ? zh ? '取消点赞' : 'Remove like'
                                  : zh ? '点赞' : 'Like'
                              }
                              className={cn(
                                'inline-flex h-6 w-6 items-center justify-center rounded-md transition-colors hover:bg-[var(--fh-surface-hover)] focus:outline-none',
                                message.feedback?.rating === 'up'
                                  ? 'text-[var(--fh-accent)]'
                                  : 'text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)]',
                              )}
                            >
                              <ThumbsUp
                                className="h-3.5 w-3.5"
                                fill={message.feedback?.rating === 'up' ? 'currentColor' : 'none'}
                              />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRate(message, 'down')}
                              aria-label={
                                message.feedback?.rating === 'down'
                                  ? zh ? '取消点踩' : 'Remove dislike'
                                  : zh ? '点踩' : 'Dislike'
                              }
                              title={
                                message.feedback?.rating === 'down'
                                  ? zh ? '取消点踩' : 'Remove dislike'
                                  : zh ? '点踩' : 'Dislike'
                              }
                              className={cn(
                                'inline-flex h-6 w-6 items-center justify-center rounded-md transition-colors hover:bg-[var(--fh-surface-hover)] focus:outline-none',
                                message.feedback?.rating === 'down'
                                  ? 'text-[var(--fh-accent)]'
                                  : 'text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)]',
                              )}
                            >
                              <ThumbsDown
                                className="h-3.5 w-3.5"
                                fill={message.feedback?.rating === 'down' ? 'currentColor' : 'none'}
                              />
                            </button>
                          </div>
                          {feedbackEditorMsgId === message.id && (
                            <div className="mt-1.5 w-full max-w-[340px] rounded-lg border border-[var(--fh-border)] bg-[var(--fh-surface)] px-2.5 py-2">
                              <textarea
                                value={feedbackDraft}
                                onChange={e => setFeedbackDraft(e.target.value)}
                                maxLength={2000}
                                rows={2}
                                placeholder={
                                  zh
                                    ? '补充你的反馈（可选），将提交后台标记…'
                                    : 'Add optional feedback (submitted for labelling)…'
                                }
                                aria-label={zh ? '反馈文本' : 'Feedback text'}
                                className="w-full resize-none bg-transparent text-[12px] text-[var(--fh-text)] outline-none placeholder:text-[var(--fh-text-secondary)]"
                              />
                              <div className="mt-1.5 flex gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    const rating = message.feedback?.rating ?? null
                                    if (!rating) return
                                    const text = feedbackDraft
                                    setMessages(prev =>
                                      prev.map(m =>
                                        m.id === message.id
                                          ? { ...m, feedback: { rating, text, submittedAt: Date.now() } }
                                          : m,
                                      ),
                                    )
                                    setFeedbackEditorMsgId(null)
                                    setFeedbackDraft('')
                                    void submitFeedback(message, rating, text)
                                  }}
                                  className="rounded-md bg-[var(--fh-accent)] px-2.5 py-1 text-[11px] font-medium text-white transition-opacity hover:opacity-90"
                                >
                                  {zh ? '提交反馈' : 'Submit feedback'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setFeedbackEditorMsgId(null)}
                                  className="rounded-md border border-[var(--fh-border)] px-2.5 py-1 text-[11px] text-[var(--fh-text-secondary)] transition-colors hover:text-[var(--fh-text)]"
                                >
                                  {zh ? '收起' : 'Collapse'}
                                </button>
                              </div>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                ),
              )
            )}
          </div>

          {showHistory && open && (
            <div className="absolute inset-0 z-10 flex flex-col bg-[var(--fh-surface)]">
              <div className="flex items-center justify-between gap-2 border-b border-[var(--fh-border)] px-4 py-2.5">
                <span className="text-[13px] font-medium text-[var(--fh-text)]">
                  {zh ? '历史会话' : 'Session history'}
                </span>
                <button
                  type="button"
                  onClick={() => setShowHistory(false)}
                  aria-label={zh ? '关闭历史会话' : 'Close history'}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--fh-text-secondary)] transition-colors hover:bg-[var(--fh-surface-hover)] hover:text-[var(--fh-text)] focus:outline-none"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="px-4 pb-2 pt-3">
                <div className="flex items-center gap-2 rounded-xl border border-[var(--fh-border)] bg-[var(--fh-surface)] px-3 py-2 transition-colors focus-within:border-[var(--fh-accent)]">
                  <Search className="h-4 w-4 shrink-0 text-[var(--fh-text-secondary)]" />
                  <input
                    type="text"
                    value={historyQuery}
                    onChange={e => setHistoryQuery(e.target.value)}
                    placeholder={zh ? '搜索会话标题或内容…' : 'Search title or content…'}
                    aria-label={zh ? '搜索历史会话' : 'Search history'}
                    className="w-full bg-transparent text-sm text-[var(--fh-text)] outline-none placeholder:text-[var(--fh-text-secondary)]"
                  />
                </div>
              </div>
              <div className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3 pb-3">
                {historySessions.length === 0 ? (
                  <p className="px-2 py-8 text-center text-sm text-[var(--fh-text-secondary)]">
                    {zh ? '暂无匹配的会话' : 'No matching sessions'}
                  </p>
                ) : (
                  historySessions.map(session => (
                    <div
                      key={session.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => switchSession(session.id)}
                      onKeyDown={e => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          switchSession(session.id)
                        }
                      }}
                      className={cn(
                        'flex cursor-pointer items-start justify-between gap-2 rounded-xl px-3 py-2 transition-colors hover:bg-[var(--fh-surface-hover)]',
                        session.id === store.currentId && 'bg-[var(--fh-surface-hover)]',
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <div
                          className={cn(
                            'truncate text-[13px] text-[var(--fh-text)]',
                            session.id === store.currentId ? 'font-medium' : 'font-normal',
                          )}
                        >
                          {session.title}
                        </div>
                        <div className="mt-0.5 truncate text-[11px] text-[var(--fh-text-secondary)]">
                          {`${new Date(session.updatedAt).toLocaleString(zh ? 'zh-CN' : 'en-US')} · ${session.messages.length} ${zh ? '条消息' : 'messages'}`}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation()
                          deleteSession(session.id)
                        }}
                        aria-label={zh ? '删除会话' : 'Delete session'}
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--fh-text-secondary)] transition-colors hover:bg-[var(--fh-surface-hover)] hover:text-[var(--fh-text)] focus:outline-none"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
          </div>

          {queued.length > 0 && (
            <div className="max-h-[20dvh] shrink-0 overflow-y-auto px-4 pt-2">
              <div className="mb-1 text-[11px] text-[var(--fh-text-secondary)]">
                {zh ? '排队中' : 'Queued'}
              </div>
              <div className="space-y-1">
                {queued.map((item, idx) => (
                  <div
                    key={item.id}
                    className="flex items-center gap-2 rounded-lg border border-[var(--fh-border)] bg-[var(--fh-surface-muted)] px-2.5 py-1.5 text-[11px] text-[var(--fh-text-secondary)]"
                  >
                    <span className="shrink-0 font-medium">{idx + 1}</span>
                    <span className="min-w-0 flex-1 truncate text-[var(--fh-text)]">{item.text}</span>
                    <button
                      type="button"
                      onClick={() => removeQueued(item.id)}
                      aria-label={zh ? '移除排队项' : 'Remove queued item'}
                      className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--fh-text-secondary)] transition-colors hover:bg-[var(--fh-surface-hover)] hover:text-[var(--fh-text)] focus:outline-none"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 输入区 */}
          <form
            onSubmit={e => {
              e.preventDefault()
              if (!input.trim() || tooLong || queueFull) return
              setShowHistory(false)
              void send(input)
            }}
            className="shrink-0 px-4 pb-4 pt-2"
          >
            <div className="group rounded-xl border border-[var(--fh-border-strong)] px-3 py-2 transition-colors focus-within:border-[var(--fh-accent)]">
              <div className="flex items-end gap-2">
                <textarea
                  ref={inputRef}
                  rows={1}
                  aria-label={zh ? '向研究助手提问' : 'Ask the research assistant'}
                  value={input}
                  onChange={e => setInput(e.target.value)}
                  onKeyDown={event => {
                    if (!shouldSubmit(event.nativeEvent)) return
                    event.preventDefault()
                    if (!event.repeat) event.currentTarget.form?.requestSubmit()
                  }}
                  placeholder={
                    sending
                      ? (zh ? '写下一个问题，回复后自动发送…' : 'Queue your next question…')
                      : messages.length
                        ? (zh ? '继续追问…' : 'Ask a follow-up…')
                        : (zh ? `关于${contextLabel}，我想了解…` : `Ask about ${contextLabel}…`)
                  }
                  className="my-1 block max-h-[25dvh] min-w-0 flex-1 resize-none bg-transparent text-sm leading-6 text-[var(--fh-text)] outline-none placeholder:text-[var(--fh-text-secondary)]"
                />
                {sending && (
                  <button
                    type="button"
                    onClick={() => {
                      stoppedByUserRef.current = true
                      abortRef.current?.abort()
                    }}
                    aria-label={zh ? '停止生成' : 'Stop generating'}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--fh-ink-panel)] text-[var(--fh-ink-panel-text)] transition-opacity hover:opacity-90"
                  >
                    <Square className="h-3.5 w-3.5" fill="currentColor" />
                  </button>
                )}
                {(!sending || input.trim()) && (
                  <button
                    type="submit"
                    disabled={!input.trim() || tooLong || queueFull}
                    aria-label={sending ? (zh ? '排队发送' : 'Queue') : (zh ? '发送' : 'Send')}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--fh-accent)] text-[var(--fh-surface)] transition-opacity hover:opacity-90 disabled:opacity-50"
                  >
                    <ArrowUp className="h-4 w-4" />
                  </button>
                )}
              </div>
              <div
                className={cn(
                  'pt-1 text-[11px] text-[var(--fh-text-secondary)]',
                  !sending && !input && 'hidden group-focus-within:block',
                )}
                aria-live="polite"
              >
                {tooLong
                  ? (zh ? `请缩短到 ${MAX_MESSAGE_LENGTH} 字以内` : `Limit: ${MAX_MESSAGE_LENGTH} characters`)
                  : queueFull
                    ? (zh ? '排队已满，请稍后发送' : 'Queue full, try again later')
                    : sending
                      ? (zh ? '回复中 · Enter 排队' : 'Replying · Enter to queue')
                      : (zh ? 'Enter 发送 · Shift+Enter 换行' : 'Enter to send · Shift+Enter for newline')}
              </div>
            </div>
          </form>
        </div>
      </ResearchPanel>
  )
}
