import React, { useState, useEffect, useMemo, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  Cpu,
  Bot,
  Radio,
  Sigma,
  Server,
  Sliders,
  Check,
  Eye,
  EyeOff,
  Loader2,
  Plus,
  X,
  RefreshCw,
  ChevronDown,
  ChevronRight,
  RotateCcw,
  Globe,
  TrendingUp,
  TrendingDown,
  Briefcase,
  Search,
  Newspaper,
  CheckCircle2,
  AlertCircle,
  Trash2,
  Download,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { confirmAction } from '@/components/ui/confirmAction'
import {
  llmApi,
  type GlobalSettingsResponse,
  type AgentProfileSetting,
  type ProviderTestResult,
} from '@/lib/api-client'
import {
  SettingSwitch,
  SettingsCard,
  SettingRow,
  SegmentedControl,
} from '@/components/settings/SettingsPrimitives'
import { NEWS_SOURCES, VIEW_MODE_STORAGE_KEY, type NewsViewMode } from '@/components/news/news-utils'
import { useLanguageStore } from '@/store/useLanguageStore'
import { useSettingsStore } from '@/store/useSettingsStore'
import { applyAppearance, useAppearanceMode, type AppearanceMode } from '@/theme/appearance'
import '@/components/settings/settings.css'

type SettingsTab = 'models' | 'agents' | 'crawl' | 'quant' | 'infra' | 'general'

const VALID_TABS: SettingsTab[] = ['models', 'agents', 'crawl', 'quant', 'infra', 'general']

const AGENT_META: Record<
  string,
  {
    zh: string
    en: string
    descZh: string
    descEn: string
    icon: React.ComponentType<{ className?: string }>
    defaultPrompt: string
  }
> = {
  NewsAnalyst: {
    zh: '金融新闻分析师',
    en: 'News Analyst',
    descZh: '负责财经快讯清洗、核心事件提炼与情感极性评分',
    descEn: 'Extracts events, entities, and sentiment polarity from news wire',
    icon: Newspaper,
    defaultPrompt:
      '你是一位专业的金融新闻分析师，擅长从A股快讯与公告中提炼核心事件、识别关联标的并客观评估市场情绪影响。',
  },
  BullResearcher: {
    zh: '看多研究员',
    en: 'Bull Researcher',
    descZh: '辩论室多方代表，挖掘成长逻辑、业绩弹性与催化因素',
    descEn: 'Bullish advocate focusing on growth catalysts and upside thesis',
    icon: TrendingUp,
    defaultPrompt:
      '你是一位看多研究员，擅长从成长逻辑、行业景气度、盈利弹性与催化剂维度发掘投资机会，保持乐观但有理有据。',
  },
  BearResearcher: {
    zh: '看空研究员',
    en: 'Bear Researcher',
    descZh: '辩论室空方代表，识别估值泡沫、财务风险与逻辑漏洞',
    descEn: 'Bearish advocate identifying downside risks and thesis flaws',
    icon: TrendingDown,
    defaultPrompt:
      '你是一位看空研究员，擅长识别财务隐患、估值泡沫、竞争恶化与宏观政策风险，保持冷静审慎并直击薄弱环节。',
  },
  InvestmentManager: {
    zh: '投资经理',
    en: 'Investment Manager',
    descZh: '主持多空辩论，权衡赔率胜率并输出最终投研结论',
    descEn: 'Moderates debate and synthesizes final investment decision',
    icon: Briefcase,
    defaultPrompt:
      '你是一位经验丰富的投资经理，负责统筹多空双方观点、权衡赔率与胜率，给出清晰可执行且附带风控条件的最终投资决策。',
  },
  SearchAnalyst: {
    zh: '搜索分析师',
    en: 'Search Analyst',
    descZh: '动态调用 AkShare、BochaAI 与公开财报检索补齐事实',
    descEn: 'Orchestrates AkShare and web search tools to verify facts',
    icon: Search,
    defaultPrompt:
      '你是一位金融数据与情报搜索分析师，擅长拆解信息缺口并调度 AkShare、BochaAI 与公开财报检索工具补齐事实依据。',
  },
  QuantitativeAgent: {
    zh: '量化因子研究员',
    en: 'Quantitative Agent',
    descZh: '驱动符号回归与情感融合，生成并评估 Alpha 因子公式',
    descEn: 'Generates and evaluates symbolic Alpha factors with sentiment',
    icon: Sigma,
    defaultPrompt:
      '你是一位量化因子研究员，擅长结合符号回归、时序算子与新闻情绪特征构建、解释与评估 Alpha 因子。',
  },
}

function apiErrorMessage(err: unknown): string {
  const anyErr = err as {
    response?: { data?: { detail?: unknown } }
    message?: string
  } | null
  const detail = anyErr?.response?.data?.detail
  if (typeof detail === 'string' && detail.trim()) return detail
  return anyErr?.message || String(err)
}

function readLocalNewsMode(): NewsViewMode {
  try {
    const raw = localStorage.getItem(VIEW_MODE_STORAGE_KEY)
    if (raw === 'wire' || raw === 'split' || raw === 'editorial' || raw === 'table') {
      return raw
    }
  } catch {
    // ignore
  }
  return 'wire'
}

export default function SettingsPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const queryClient = useQueryClient()
  const { lang, setLang } = useLanguageStore()
  const zh = lang === 'zh'
  const appearance = useAppearanceMode()
  const hydrateFromServer = useSettingsStore((s) => s.hydrateFromServer)

  const initialTab = (() => {
    const raw = searchParams.get('tab') as SettingsTab | null
    return raw && VALID_TABS.includes(raw) ? raw : 'models'
  })()

  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab)

  useEffect(() => {
    const raw = searchParams.get('tab') as SettingsTab | null
    if (raw && VALID_TABS.includes(raw) && raw !== activeTab) {
      setActiveTab(raw)
    }
  }, [searchParams, activeTab])

  const switchTab = (tab: SettingsTab) => {
    setActiveTab(tab)
    setSearchParams({ tab }, { replace: true })
  }

  // Fetch global settings from backend
  const {
    data: serverSettings,
    isLoading,
    isError,
    refetch: refetchSettings,
  } = useQuery({
    queryKey: ['global-settings'],
    queryFn: llmApi.getSettings,
    staleTime: 30 * 1000,
  })

  // Fetch live infra health when on infra tab
  const {
    data: infraHealth,
    isFetching: infraChecking,
    isError: infraError,
    refetch: refetchHealth,
  } = useQuery({
    queryKey: ['infra-health'],
    queryFn: llmApi.getInfraHealth,
    enabled: activeTab === 'infra',
    staleTime: 10 * 1000,
  })

  // Editable draft state
  const [draft, setDraft] = useState<GlobalSettingsResponse | null>(null)
  const [providerKeyInputs, setProviderKeyInputs] = useState<Record<string, string>>({})
  const [bochaKeyInput, setBochaKeyInput] = useState<string>('')
  const [showKeyMap, setShowKeyMap] = useState<Record<string, boolean>>({})
  const [selectedProviderId, setSelectedProviderId] = useState<string>('bailian')
  const [newModelInput, setNewModelInput] = useState<string>('')
  const [expandedAgent, setExpandedAgent] = useState<string | null>('BullResearcher')
  const [testResults, setTestResults] = useState<Record<string, ProviderTestResult>>({})
  const [testingProvider, setTestingProvider] = useState<string | null>(null)
  const [dirty, setDirty] = useState(false)
  const [newsViewMode, setNewsViewMode] = useState<NewsViewMode>(readLocalNewsMode)

  // Add-provider dialog + upstream model fetching (enterprise-style flow)
  const [showAddProvider, setShowAddProvider] = useState(false)
  const providerDialog = useRef<HTMLDialogElement>(null)
  const [providerError, setProviderError] = useState('')
  const [addProviderTab, setAddProviderTab] = useState<'template' | 'custom'>('template')
  const [pickedTemplateId, setPickedTemplateId] = useState<string>('')
  const [customProviderForm, setCustomProviderForm] = useState({
    id: '',
    displayName: '',
    baseUrl: '',
    route: 'third-party',
  })
  const [addProviderApiKey, setAddProviderApiKey] = useState('')
  const [showAddProviderKey, setShowAddProviderKey] = useState(false)
  const [fetchedModels, setFetchedModels] = useState<string[]>([])
  const [fetchingModels, setFetchingModels] = useState(false)
  const [fetchModelsError, setFetchModelsError] = useState('')

  useEffect(() => {
    if (showAddProvider) providerDialog.current?.showModal()
  }, [showAddProvider])

  useEffect(() => {
    // A focus refetch must not replace unsaved fields, including after a failed save.
    if (serverSettings && !dirty) {
      setDraft(JSON.parse(JSON.stringify(serverSettings)))
      const keyInit: Record<string, string> = {}
      serverSettings.providers.forEach((p) => {
        keyInit[p.value] = p.api_key_masked || ''
      })
      setProviderKeyInputs(keyInit)
      setBochaKeyInput(serverSettings.search.bochaai_api_key_masked || '')
      hydrateFromServer(serverSettings)

      // Keep localStorage active model aligned if unset
      const savedLocal = localStorage.getItem('modelConfig')
      if (!savedLocal) {
        const nextCfg = {
          provider: serverSettings.inference.default_provider,
          model: serverSettings.inference.default_model,
        }
        localStorage.setItem('modelConfig', JSON.stringify(nextCfg))
        window.dispatchEvent(new CustomEvent('model-config-changed', { detail: nextCfg }))
      }
    }
  }, [serverSettings, dirty, hydrateFromServer])

  // Save mutation
  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!draft) throw new Error('Settings not loaded')

      const providersPatch: Record<string, unknown> = {}
      draft.providers.forEach((p) => {
        providersPatch[p.value] = {
          api_key: providerKeyInputs[p.value] ?? '',
          base_url: p.base_url,
          models: p.models,
        }
      })

      const payload = {
        inference: draft.inference,
        providers: providersPatch,
        agents: draft.agents,
        debate: draft.debate,
        search: {
          bochaai_api_key: bochaKeyInput,
          bochaai_endpoint: draft.search.bochaai_endpoint,
        },
        crawl: draft.crawl,
        quant: draft.quant,
        embedding: draft.embedding,
      }
      return llmApi.updateSettings(payload)
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(['global-settings'], updated)
      queryClient.invalidateQueries({ queryKey: ['llm-config'] })
      hydrateFromServer(updated)

      // Sync active model to localStorage + global event so News/Stock/Sidebar update instantly
      const activeCfg = {
        provider: updated.inference.default_provider,
        model: updated.inference.default_model,
      }
      localStorage.setItem('modelConfig', JSON.stringify(activeCfg))
      window.dispatchEvent(new CustomEvent('model-config-changed', { detail: activeCfg }))

      setDirty(false)
      toast.success(zh ? '全局设置已保存并实时生效' : 'Settings saved and applied')
    },
  })

  const handleDiscard = () => {
    if (!serverSettings) return
    saveMutation.reset()
    setDirty(false)
    toast.info(zh ? '已放弃未保存的修改' : 'Changes discarded')
  }

  const handleTestProvider = async (providerId: string, baseUrl?: string, keyValue?: string) => {
    setTestingProvider(providerId)
    try {
      const res = await llmApi.testProvider({
        provider: providerId,
        api_key: keyValue,
        base_url: baseUrl,
      })
      setTestResults((prev) => ({ ...prev, [providerId]: res }))
      if (res.ok) {
        toast.success(res.message)
      } else {
        toast.error(res.message)
      }
    } catch {
      const fallback = { ok: false, latency_ms: 0, message: zh ? '探测请求失败' : 'Probe failed' }
      setTestResults((prev) => ({ ...prev, [providerId]: fallback }))
      toast.error(fallback.message)
    } finally {
      setTestingProvider(null)
    }
  }

  const openAddProviderDialog = () => {
    const existingIds = new Set((draft?.providers ?? []).map((p) => p.value))
    const available = (draft?.provider_templates ?? []).filter((t) => !existingIds.has(t.id))
    setAddProviderTab(available.length > 0 ? 'template' : 'custom')
    setPickedTemplateId(available[0]?.id ?? '')
    setCustomProviderForm({ id: '', displayName: '', baseUrl: '', route: 'third-party' })
    setAddProviderApiKey('')
    setProviderError('')
    setShowAddProviderKey(false)
    setShowAddProvider(true)
  }

  // Provider additions/deletions persist independently of the global draft.
  const applyProviderUpdate = (updated: GlobalSettingsResponse) => {
    setFetchModelsError('')
    setFetchedModels([])
    setNewModelInput('')
    queryClient.setQueryData(['global-settings'], updated)
    queryClient.invalidateQueries({ queryKey: ['llm-config'] })
    hydrateFromServer(updated)
    if (!dirty || !draft) return
    const providers = updated.providers.map(provider =>
      draft.providers.find(p => p.value === provider.value) ?? provider
    )
    const defaultExists = providers.some(p => p.value === draft.inference.default_provider)
    setDraft({
      ...draft,
      providers,
      inference: defaultExists ? draft.inference : {
        ...draft.inference,
        default_provider: updated.inference.default_provider,
        default_model: updated.inference.default_model,
      },
    })
    setProviderKeyInputs(prev => Object.fromEntries(
      providers.map(p => [p.value, prev[p.value] ?? p.api_key_masked ?? ''])
    ))
  }

  const createProviderMutation = useMutation({
    mutationFn: llmApi.createProvider,
    onSuccess: (updated, variables) => {
      applyProviderUpdate(updated)
      providerDialog.current?.close()
      // The created id may be derived server-side (e.g. Chinese ID -> slug
      // from display name), so select whichever provider is newly present.
      const knownIds = new Set((draft?.providers ?? []).map((p) => p.value))
      const createdProvider = updated.providers.find((p) => !knownIds.has(p.value))
      setSelectedProviderId(createdProvider?.value ?? variables.id.toLowerCase())
      toast.success(zh ? '供应商已添加' : 'Provider added')
    },
    onError: (err: unknown) => {
      setProviderError(zh ? `添加失败：${apiErrorMessage(err)}` : `Add failed: ${apiErrorMessage(err)}`)
    },
  })

  const handleSubmitAddProvider = () => {
    setProviderError('')
    if (addProviderTab === 'template') {
      const tpl = (draft?.provider_templates ?? []).find((t) => t.id === pickedTemplateId)
      if (!tpl) {
        setProviderError(zh ? '请选择一个模板' : 'Select a template')
        return
      }
      createProviderMutation.mutate({
        id: tpl.id,
        displayName: tpl.label,
        baseUrl: tpl.base_url,
        apiKey: addProviderApiKey.trim() || undefined,
        route: tpl.route,
        models: tpl.popular_models,
      })
      return
    }
    if (
      !customProviderForm.baseUrl.trim() ||
      (!customProviderForm.id.trim() && !customProviderForm.displayName.trim())
    ) {
      setProviderError(
        zh
          ? '厂商 ID（或显示名）与 Base URL 必填'
          : 'Provider ID (or display name) and Base URL are required'
      )
      return
    }
    createProviderMutation.mutate({
      id: customProviderForm.id.trim(),
      displayName: customProviderForm.displayName.trim() || undefined,
      baseUrl: customProviderForm.baseUrl.trim(),
      apiKey: addProviderApiKey.trim() || undefined,
      route: customProviderForm.route,
    })
  }

  const deleteProviderMutation = useMutation({
    mutationFn: (providerId: string) => llmApi.deleteProvider(providerId),
    onSuccess: (updated) => {
      applyProviderUpdate(updated)
      setSelectedProviderId(updated.inference.default_provider)
      toast.success(zh ? '自定义供应商已删除' : 'Custom provider deleted')
    },
  })

  const handleDeleteProvider = async (providerId: string) => {
    const message = zh ? `确定删除供应商 ${providerId} 及其全部配置吗？` : `Delete ${providerId} and its configuration?`
    if (!(await confirmAction(message, 'delete'))) return
    deleteProviderMutation.mutate(providerId)
  }

  const handleFetchModels = async () => {
    if (!selectedProvider) return
    setFetchModelsError('')
    setFetchedModels([])
    setFetchingModels(true)
    try {
      const res = await llmApi.fetchModels({
        provider: selectedProvider.value,
        base_url: selectedProvider.base_url,
        api_key: providerKeyInputs[selectedProvider.value] || undefined,
      })
      const fresh = res.models.filter((m) => !selectedProvider.models.includes(m))
      setFetchedModels(fresh)
      toast.success(
        zh
          ? `上游返回 ${res.models.length} 个模型，其中 ${fresh.length} 个尚未添加`
          : `Upstream returned ${res.models.length} models, ${fresh.length} not yet added`
      )
    } catch (err: unknown) {
      setFetchModelsError(zh ? `拉取失败：${apiErrorMessage(err)}` : `Fetch failed: ${apiErrorMessage(err)}`)
    } finally {
      setFetchingModels(false)
    }
  }

  // Helpers to mutate draft safely
  const updateDraft = (updater: (prev: GlobalSettingsResponse) => GlobalSettingsResponse) => {
    setDraft((prev) => (prev ? updater(prev) : prev))
    setDirty(true)
  }

  const selectedProvider = useMemo(
    () => draft?.providers.find((p) => p.value === selectedProviderId) ?? draft?.providers[0],
    [draft, selectedProviderId]
  )

  const configuredModelOptions = useMemo(() => {
    if (!draft) return []
    const items: Array<{ key: string; provider: string; model: string; label: string }> = []
    draft.providers.forEach((p) => {
      const keyVal = (providerKeyInputs[p.value] ?? '').trim()
      if (!keyVal && !p.has_api_key) return
      p.models.forEach((m) => {
        items.push({
          key: `${p.value}::${m}`,
          provider: p.value,
          model: m,
          label: `${zh ? p.label : p.label_en} / ${m}`,
        })
      })
    })
    return items
  }, [draft, providerKeyInputs, zh])

  const navItems: Array<{
    id: SettingsTab
    label: string
    desc: string
    icon: React.ComponentType<{ className?: string }>
  }> = [
    {
      id: 'models',
      label: zh ? '模型服务' : 'Model Providers',
      desc: zh ? '厂商密钥与默认模型' : 'Keys & default models',
      icon: Cpu,
    },
    {
      id: 'agents',
      label: zh ? '智能体与辩论' : 'Agents & Debate',
      desc: zh ? '辩论策略、人设与搜索' : 'Roles, prompts & tools',
      icon: Bot,
    },
    {
      id: 'crawl',
      label: zh ? '新闻与采集' : 'News & Crawl',
      desc: zh ? '阅读视图、信源与抓取' : 'Feed modes & sources',
      icon: Radio,
    },
    {
      id: 'quant',
      label: zh ? '量化与因子' : 'Quant & Alpha',
      desc: zh ? '因子挖掘与回测默认' : 'Factor mining defaults',
      icon: Sigma,
    },
    {
      id: 'infra',
      label: zh ? '知识库与服务' : 'KB & Services',
      desc: zh ? 'Embedding 与运行健康' : 'Embeddings & health',
      icon: Server,
    },
    {
      id: 'general',
      label: zh ? '外观与通用' : 'General',
      desc: zh ? '主题、语言与重置' : 'Theme & language',
      icon: Sliders,
    },
  ]

  const inputClass =
    'h-9 w-full rounded-lg border border-[var(--fh-border)] bg-[var(--fh-bg)] px-3 text-[13px] text-[var(--fh-text)] placeholder:text-[var(--fh-text-secondary)]/60 focus:border-[var(--fh-accent)] focus:bg-[var(--fh-surface)] focus:outline-none transition-colors'

  const selectClass =
    'h-9 appearance-none rounded-lg border border-[var(--fh-border)] bg-[var(--fh-bg)] pl-3 pr-9 text-[13px] text-[var(--fh-text)] focus:border-[var(--fh-accent)] focus:bg-[var(--fh-surface)] focus:outline-none transition-colors bg-[url("data:image/svg+xml,%3Csvg%20xmlns%3D%27http%3A//www.w3.org/2000/svg%27%20width%3D%2714%27%20height%3D%2714%27%20viewBox%3D%270%200%2024%2024%27%20fill%3D%27none%27%20stroke%3D%27%2364748B%27%20stroke-width%3D%272%27%20stroke-linecap%3D%27round%27%20stroke-linejoin%3D%27round%27%3E%3Cpath%20d%3D%27m6%209%206%206%206-6%27/%3E%3C/svg%3E")] bg-[length:14px_14px] bg-[right_10px_center] bg-no-repeat'

  const renderProviderConfigured = (pValue: string, hasServerKey: boolean) => {
    const val = (providerKeyInputs[pValue] ?? '').trim()
    return val.length > 0 || (hasServerKey && val !== '')
  }

  const writingSettings = saveMutation.isPending || deleteProviderMutation.isPending || createProviderMutation.isPending
  const title = zh ? '全局设置' : 'Settings'

  return (
    <div className="fh-settings mx-auto flex h-full min-h-0 max-w-[1180px] bg-[var(--fh-bg)] text-[var(--fh-text)]">
      {/* Left Settings Category Navigation */}
      <aside className="settings-navigation">
        <h1 className="font-editorial text-xl font-semibold tracking-tight">{title}</h1>
        <select
          aria-label={zh ? '设置分类' : 'Settings category'}
          className={selectClass}
          value={activeTab}
          onChange={e => switchTab(e.target.value as SettingsTab)}
        >
          {navItems.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
        <nav aria-label={title}>
          {navItems.map((item) => {
            const Icon = item.icon
            const active = activeTab === item.id
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => switchTab(item.id)}
                className={cn(
                  'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-all duration-150',
                  active
                    ? 'bg-[var(--fh-accent-soft)] text-[var(--fh-accent)]'
                    : 'text-[var(--fh-text-secondary)] hover:bg-[var(--fh-surface-hover)] hover:text-[var(--fh-text)]'
                )}
              >
                <Icon
                  className={cn(
                    'h-4 w-4 shrink-0',
                    active ? 'text-[var(--fh-accent)]' : 'text-[var(--fh-text-secondary)]'
                  )}
                />
                <div className="min-w-0">
                  <div className={cn('truncate text-[13px]', active ? 'font-semibold' : 'font-medium')}>
                    {item.label}
                  </div>
                  <div className="settings-caption truncate text-[11px] text-[var(--fh-text-secondary)]">
                    {item.desc}
                  </div>
                </div>
              </button>
            )
          })}
        </nav>
      </aside>

      {/* Right Settings Content Pane */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <div key={activeTab} className="settings-content flex-1 overflow-y-auto">
          <fieldset disabled={writingSettings} className="mx-auto min-w-0 max-w-[820px] space-y-5 fh-cq">
            {isError && draft && activeTab !== 'general' && (
              <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--fh-danger)]">
                {zh ? '设置刷新失败，已保留当前内容。' : 'Refresh failed. Current settings kept.'}
                <button type="button" className="text-[var(--fh-accent)]" onClick={() => refetchSettings()}>
                  {zh ? '重试' : 'Retry'}
                </button>
              </div>
            )}
            {isLoading && !draft && activeTab !== 'general' ? (
              <div className="flex items-center justify-center py-24 text-sm text-[var(--fh-text-secondary)]">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {zh ? '正在加载全局配置...' : 'Loading settings...'}
              </div>
            ) : isError && !draft && activeTab !== 'general' ? (
              <SettingsCard
                title={zh ? '设置加载失败' : 'Could not load settings'}
                action={
                  <button
                    type="button"
                    onClick={() => refetchSettings()}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fh-ink-panel)] px-3 text-xs font-medium text-[var(--fh-ink-panel-text)]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    {zh ? '重试' : 'Retry'}
                  </button>
                }
              >
                <p role="alert" className="text-xs text-[var(--fh-text-secondary)]">
                  {zh ? '仍可在「外观与通用」切换主题与语言。' : 'Theme and language are still available in General.'}
                </p>
              </SettingsCard>
            ) : (
              <>
                {/* ==================== TAB 1: MODEL PROVIDERS ==================== */}
                {activeTab === 'models' && draft && (
                  <>
                    <div>
                      <h2 className="text-[16px] font-semibold tracking-tight text-[var(--fh-text)]">
                        {zh ? '模型服务与供应商' : 'Model Providers'}
                      </h2>
                    </div>

                    {/* Master-Detail Provider Card */}
                    <SettingsCard className="p-0 overflow-hidden">
                      <div className="fh-provider-split">
                        {/* Provider Sidebar List */}
                        <div className="bg-[var(--fh-surface-muted)]/55 p-3 fh-provider-side">
                          <div className="mb-2 flex items-center justify-between px-2">
                            <span className="text-[11px] font-medium text-[var(--fh-text-secondary)]">
                              {zh ? '供应商列表' : 'Providers'}
                            </span>
                            <button
                              type="button"
                              onClick={openAddProviderDialog}
                              disabled={fetchingModels}
                              className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-[var(--fh-border)] bg-[var(--fh-surface)] px-2 text-[11.5px] font-medium text-[var(--fh-text)] transition-colors hover:border-[var(--fh-border-strong)] hover:bg-[var(--fh-surface-hover)]"
                            >
                              <Plus className="h-3 w-3" />
                              {zh ? '添加供应商' : 'Add Provider'}
                            </button>
                          </div>
                          <div className="settings-provider-list">
                            {draft.providers.map((provider) => {
                              const configured = renderProviderConfigured(
                                provider.value,
                                provider.has_api_key
                              )
                              const isSelected = selectedProvider?.value === provider.value
                              const isGlobalDefault =
                                draft.inference.default_provider === provider.value

                              return (
                                <button
                                  key={provider.value}
                                  type="button"
                                  disabled={fetchingModels}
                                  aria-pressed={isSelected}
                                  onClick={() => {
                                    setSelectedProviderId(provider.value)
                                    setNewModelInput('')
                                    setFetchedModels([])
                                    setFetchModelsError('')
                                  }}
                                  className={cn(
                                    'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-all',
                                    isSelected
                                      ? 'bg-[var(--fh-surface)] text-[var(--fh-text)]'
                                      : 'text-[var(--fh-text-secondary)] hover:bg-[var(--fh-surface)]/60 hover:text-[var(--fh-text)]'
                                  )}
                                  style={
                                    isSelected
                                      ? { boxShadow: 'var(--fh-pill-shadow)' }
                                      : undefined
                                  }
                                >
                                  <div className="flex min-w-0 items-center gap-2">
                                    <span
                                      className="h-2 w-2 shrink-0 rounded-full"
                                      style={{
                                        backgroundColor: configured
                                          ? 'var(--fh-success)'
                                          : 'var(--fh-danger)',
                                      }}
                                    />
                                    <span className="truncate text-[13px] font-medium">
                                      {zh ? provider.label : provider.label_en}
                                    </span>
                                  </div>
                                  <div className="flex shrink-0 items-center gap-1">
                                    {provider.custom && (
                                      <span className="rounded bg-[var(--fh-surface-muted)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--fh-text-secondary)]">
                                        {zh ? '自定义' : 'Custom'}
                                      </span>
                                    )}
                                    {isGlobalDefault && (
                                      <span className="rounded bg-[var(--fh-accent-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--fh-accent)]">
                                        {zh ? '默认' : 'Active'}
                                      </span>
                                    )}
                                  </div>
                                </button>
                              )
                            })}
                          </div>
                        </div>

                        {/* Selected Provider Detail */}
                        {selectedProvider && (
                          <div className="space-y-5 p-5 fh-provider-detail">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                              <div className="min-w-0">
                                <div className="flex min-w-0 items-center gap-2">
                                  <h3 className="truncate text-[15px] font-semibold text-[var(--fh-text)]">
                                    {zh ? selectedProvider.label : selectedProvider.label_en}
                                  </h3>
                                  <span
                                    className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium"
                                    style={{
                                      backgroundColor: renderProviderConfigured(
                                        selectedProvider.value,
                                        selectedProvider.has_api_key
                                      )
                                        ? 'rgba(22, 163, 74, 0.1)'
                                        : 'rgba(220, 38, 38, 0.1)',
                                      color: renderProviderConfigured(
                                        selectedProvider.value,
                                        selectedProvider.has_api_key
                                      )
                                        ? 'var(--fh-success)'
                                        : 'var(--fh-danger)',
                                    }}
                                  >
                                    <span
                                      className="h-1.5 w-1.5 rounded-full"
                                      style={{
                                        backgroundColor: renderProviderConfigured(
                                          selectedProvider.value,
                                          selectedProvider.has_api_key
                                        )
                                          ? 'var(--fh-success)'
                                          : 'var(--fh-danger)',
                                      }}
                                    />
                                    {renderProviderConfigured(
                                      selectedProvider.value,
                                      selectedProvider.has_api_key
                                    )
                                      ? zh
                                        ? '已配置'
                                        : 'Configured'
                                      : zh
                                      ? '未配置'
                                      : 'Not configured'}
                                  </span>
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center gap-2">
                                {selectedProvider.custom && (
                                  <button
                                    type="button"
                                    disabled={deleteProviderMutation.isPending || fetchingModels}
                                    onClick={() => handleDeleteProvider(selectedProvider.value)}
                                    className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--fh-border)] bg-[var(--fh-bg)] px-3 text-[12px] font-medium text-[var(--fh-danger)] transition-colors hover:border-[var(--fh-danger)]/40 hover:bg-[var(--fh-surface-hover)] disabled:opacity-50"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                    {deleteProviderMutation.isPending
                                      ? (zh ? '正在删除…' : 'Deleting…')
                                      : (zh ? '删除供应商' : 'Delete Provider')}
                                  </button>
                                )}
                              <button
                                type="button"
                                disabled={testingProvider === selectedProvider.value}
                                onClick={() =>
                                  handleTestProvider(
                                    selectedProvider.value,
                                    selectedProvider.base_url,
                                    providerKeyInputs[selectedProvider.value]
                                  )
                                }
                                className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--fh-border)] bg-[var(--fh-bg)] px-3 text-[12px] font-medium text-[var(--fh-text)] transition-colors hover:bg-[var(--fh-surface-hover)] disabled:opacity-50"
                              >
                                {testingProvider === selectedProvider.value ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Globe className="h-3.5 w-3.5 text-[var(--fh-text-secondary)]" />
                                )}
                                {zh ? '测试连通性' : 'Test Connection'}
                              </button>
                              </div>
                            </div>

                            {deleteProviderMutation.isError && deleteProviderMutation.variables === selectedProvider.value && (
                              <p role="alert" className="text-xs text-[var(--fh-danger)]">
                                {zh ? '删除失败：' : 'Delete failed: '}{apiErrorMessage(deleteProviderMutation.error)}
                              </p>
                            )}
                            {testResults[selectedProvider.value] && (
                              <div
                                className="flex items-center gap-2 rounded-lg px-3 py-2 text-[12px]"
                                style={{
                                  backgroundColor: testResults[selectedProvider.value].ok
                                    ? 'rgba(22, 163, 74, 0.08)'
                                    : 'rgba(220, 38, 38, 0.08)',
                                  color: testResults[selectedProvider.value].ok
                                    ? 'var(--fh-success)'
                                    : 'var(--fh-danger)',
                                }}
                              >
                                {testResults[selectedProvider.value].ok ? (
                                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                                ) : (
                                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                                )}
                                <span>{testResults[selectedProvider.value].message}</span>
                              </div>
                            )}

                            {/* Single API Key Field */}
                            <div className="space-y-1.5">
                              <label className="block text-[12px] font-medium text-[var(--fh-text)]">
                                API Key
                              </label>
                              <div className="relative">
                                <input
                                  type={showKeyMap[selectedProvider.value] ? 'text' : 'password'}
                                  aria-label="API Key"
                                  value={providerKeyInputs[selectedProvider.value] ?? ''}
                                  onChange={(e) => {
                                    setProviderKeyInputs((prev) => ({
                                      ...prev,
                                      [selectedProvider.value]: e.target.value,
                                    }))
                                    setDirty(true)
                                  }}
                                  placeholder={
                                    zh ? '输入 API Key（留空即清除）' : 'Enter API Key'
                                  }
                                  className={cn(inputClass, 'pr-10 font-mono-num')}
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    setShowKeyMap((prev) => ({
                                      ...prev,
                                      [selectedProvider.value]: !prev[selectedProvider.value],
                                    }))
                                  }
                                  aria-label={zh ? '显示或隐藏 API Key' : 'Toggle API key visibility'}
                                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)]"
                                >
                                  {showKeyMap[selectedProvider.value] ? (
                                    <EyeOff className="h-4 w-4" />
                                  ) : (
                                    <Eye className="h-4 w-4" />
                                  )}
                                </button>
                              </div>
                            </div>

                            {/* Base URL Field */}
                            <div className="space-y-1.5">
                              <label className="block text-[12px] font-medium text-[var(--fh-text)]">
                                API Base URL
                              </label>
                              <input
                                type="text"
                                aria-label="API Base URL"
                                value={selectedProvider.base_url}
                                onChange={(e) => {
                                  const nextUrl = e.target.value
                                  updateDraft((prev) => ({
                                    ...prev,
                                    providers: prev.providers.map((p) =>
                                      p.value === selectedProvider.value
                                        ? { ...p, base_url: nextUrl }
                                        : p
                                    ),
                                  }))
                                }}
                                placeholder={selectedProvider.default_base_url}
                                className={cn(inputClass, 'font-mono-num')}
                              />
                              <p className="text-[11px] text-[var(--fh-text-secondary)]">
                                {zh
                                  ? `默认地址：${selectedProvider.default_base_url}`
                                  : `Default: ${selectedProvider.default_base_url}`}
                              </p>
                            </div>

                            {/* Model Picker + Custom Model Add */}
                            <div className="space-y-2">
                              <div className="flex flex-wrap items-center justify-between gap-3">
                                <label className="text-[12px] font-medium text-[var(--fh-text)]">
                                  {zh ? '选择默认模型' : 'Choose default model'}
                                </label>
                                <div className="flex items-center gap-2.5">
                                  <button
                                    type="button"
                                    disabled={fetchingModels}
                                    onClick={handleFetchModels}
                                    className="inline-flex h-7 items-center gap-1 rounded-md border border-[var(--fh-border)] bg-[var(--fh-bg)] px-2 text-[11.5px] font-medium text-[var(--fh-text)] transition-colors hover:bg-[var(--fh-surface-hover)] disabled:opacity-50"
                                  >
                                    {fetchingModels ? (
                                      <Loader2 className="h-3 w-3 animate-spin" />
                                    ) : (
                                      <Download className="h-3 w-3" />
                                    )}
                                    {fetchingModels
                                      ? (zh ? '正在拉取…' : 'Fetching…')
                                      : fetchModelsError ? (zh ? '重试' : 'Retry') : (zh ? '拉取模型' : 'Fetch Models')}
                                  </button>
                                </div>
                              </div>

                              {fetchModelsError && (
                                <p role="alert" className="text-xs text-[var(--fh-danger)]">{fetchModelsError}</p>
                              )}
                              <div className="space-y-1.5">
                                {selectedProvider.models.map((modelId) => {
                                  const isDefault =
                                    draft.inference.default_provider === selectedProvider.value &&
                                    draft.inference.default_model === modelId
                                  return (
                                    <div
                                      key={modelId}
                                      className={cn(
                                        'group flex items-center justify-between rounded-lg px-3 py-2 transition-all',
                                        isDefault
                                          ? 'bg-[var(--fh-accent-soft)] text-[var(--fh-accent)]'
                                          : 'bg-[var(--fh-bg)] text-[var(--fh-text)] hover:bg-[var(--fh-surface-hover)]'
                                      )}
                                      style={{
                                        boxShadow: isDefault
                                          ? '0 0 0 1px var(--fh-accent-border)'
                                          : '0 0 0 1px var(--fh-sheet-ring)',
                                      }}
                                    >
                                      <button
                                        type="button"
                                        onClick={() =>
                                          updateDraft((prev) => ({
                                            ...prev,
                                            inference: {
                                              ...prev.inference,
                                              default_provider: selectedProvider.value,
                                              default_model: modelId,
                                            },
                                          }))
                                        }
                                        aria-pressed={isDefault}
                                        className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                                      >
                                        <span
                                          className={cn(
                                            'flex h-4 w-4 shrink-0 items-center justify-center rounded-full border',
                                            isDefault
                                              ? 'border-[var(--fh-accent)] bg-[var(--fh-accent)] text-white'
                                              : 'border-[var(--fh-border-strong)]'
                                          )}
                                        >
                                          {isDefault && <Check className="h-2.5 w-2.5" />}
                                        </span>
                                        <span className="font-mono-num text-[12.5px] font-medium">
                                          {modelId}
                                        </span>
                                      </button>

                                      {selectedProvider.models.length > 1 && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            updateDraft((prev) => ({
                                              ...prev,
                                              providers: prev.providers.map((p) =>
                                                p.value === selectedProvider.value
                                                  ? {
                                                      ...p,
                                                      models: p.models.filter((m) => m !== modelId),
                                                    }
                                                  : p
                                              ),
                                            }))
                                          }}
                                          className="ml-2 rounded p-1 text-[var(--fh-text-secondary)] transition-colors hover:text-[var(--fh-danger)]"
                                          title={zh ? '移除模型' : 'Remove model'}
                                        >
                                          <X className="h-3.5 w-3.5" />
                                        </button>
                                      )}
                                    </div>
                                  )
                                })}
                              </div>

                              {/* Inline Add Model */}
                              <div className="flex gap-2 pt-1">
                                <input
                                  type="text"
                                  value={newModelInput}
                                  onChange={(e) => setNewModelInput(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' && newModelInput.trim()) {
                                      e.preventDefault()
                                      const trimmed = newModelInput.trim()
                                      if (!selectedProvider.models.includes(trimmed)) {
                                        updateDraft((prev) => ({
                                          ...prev,
                                          providers: prev.providers.map((p) =>
                                            p.value === selectedProvider.value
                                              ? { ...p, models: [...p.models, trimmed] }
                                              : p
                                          ),
                                        }))
                                      }
                                      setNewModelInput('')
                                    }
                                  }}
                                  placeholder={
                                    zh ? '添加自定义模型 ID，如 qwen3-max' : 'Add model ID...'
                                  }
                                  className={cn(inputClass, 'flex-1 font-mono-num')}
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    const trimmed = newModelInput.trim()
                                    if (!trimmed) return
                                    if (!selectedProvider.models.includes(trimmed)) {
                                      updateDraft((prev) => ({
                                        ...prev,
                                        providers: prev.providers.map((p) =>
                                          p.value === selectedProvider.value
                                            ? { ...p, models: [...p.models, trimmed] }
                                            : p
                                        ),
                                      }))
                                    }
                                    setNewModelInput('')
                                  }}
                                  className="inline-flex h-9 items-center gap-1 rounded-lg border border-[var(--fh-border)] bg-[var(--fh-bg)] px-3 text-[12px] font-medium text-[var(--fh-text)] hover:bg-[var(--fh-surface-hover)]"
                                >
                                  <Plus className="h-3.5 w-3.5" />
                                  {zh ? '添加' : 'Add'}
                                </button>
                              </div>

                              {fetchedModels.length > 0 && (
                                <div className="pt-1.5">
                                  <div className="mb-1.5 text-[11px] text-[var(--fh-text-secondary)]">
                                    {zh
                                      ? `从上游拉取到 ${fetchedModels.length} 个未添加模型（点击添加）：`
                                      : `${fetchedModels.length} upstream models not yet added (click to add):`}
                                  </div>
                                  <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto pr-1">
                                    {fetchedModels.slice(0, 80).map((modelId) => (
                                      <button
                                        key={modelId}
                                        type="button"
                                        onClick={() => {
                                          updateDraft((prev) => ({
                                            ...prev,
                                            providers: prev.providers.map((p) =>
                                              p.value === selectedProvider.value && !p.models.includes(modelId)
                                                ? { ...p, models: [...p.models, modelId] }
                                                : p
                                            ),
                                          }))
                                          setFetchedModels((prev) => prev.filter((m) => m !== modelId))
                                        }}
                                        className="rounded-md border border-[var(--fh-border)] bg-[var(--fh-bg)] px-2 py-1 font-mono-num text-[11px] text-[var(--fh-text)] transition-colors hover:border-[var(--fh-accent-border)] hover:bg-[var(--fh-accent-soft)]"
                                      >
                                        + {modelId}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    </SettingsCard>

                    {/* Global Inference Parameters */}
                    <SettingsCard
                      title={zh ? '全局推理参数' : 'Global Inference Parameters'}
                      description={
                        zh
                          ? '未配置专属参数的智能体与新闻分析任务将继承以下默认推理参数。'
                          : 'Applied across analysis and agents unless overridden per role.'
                      }
                    >
                      <div className="divide-y divide-[var(--fh-border)]/50">
                        <SettingRow
                          label={zh ? '采样温度 (Temperature)' : 'Temperature'}
                          hint={
                            zh
                              ? '越低越严谨稳定，越高越发散有创造力（金融研判建议 0.2 ~ 0.7）'
                              : 'Lower is more deterministic; higher is more creative'
                          }
                        >
                          <div className="flex items-center gap-3">
                            <input
                              type="range"
                              min={0}
                              max={1.5}
                              step={0.05}
                              value={draft.inference.temperature}
                              onChange={(e) =>
                                updateDraft((prev) => ({
                                  ...prev,
                                  inference: {
                                    ...prev.inference,
                                    temperature: parseFloat(e.target.value),
                                  },
                                }))
                              }
                              className="w-32 accent-[var(--fh-accent)]"
                            />
                            <span className="w-10 text-right font-mono-num text-[13px] font-semibold">
                              {draft.inference.temperature.toFixed(2)}
                            </span>
                          </div>
                        </SettingRow>

                        <SettingRow
                          label={zh ? '最大输出长度 (Max Tokens)' : 'Max Tokens'}
                          hint={zh ? '单次回复最大 Token 数量限制' : 'Maximum tokens per response'}
                        >
                          <input
                            type="number"
                            min={256}
                            max={16384}
                            step={256}
                            value={draft.inference.max_tokens}
                            onChange={(e) =>
                              updateDraft((prev) => ({
                                ...prev,
                                inference: {
                                  ...prev.inference,
                                  max_tokens: Number(e.target.value) || 2000,
                                },
                              }))
                            }
                            className={cn(inputClass, 'w-28 text-right font-mono-num')}
                          />
                        </SettingRow>

                        <SettingRow
                          label={zh ? '请求超时上限（秒）' : 'Request Timeout (sec)'}
                          hint={
                            zh
                              ? '推理型模型或长研报建议保留 120–180 秒'
                              : 'Recommended 120-180s for deep reasoning models'
                          }
                        >
                          <input
                            type="number"
                            min={15}
                            max={600}
                            step={15}
                            value={draft.inference.timeout}
                            onChange={(e) =>
                              updateDraft((prev) => ({
                                ...prev,
                                inference: {
                                  ...prev.inference,
                                  timeout: Number(e.target.value) || 180,
                                },
                              }))
                            }
                            className={cn(inputClass, 'w-28 text-right font-mono-num')}
                          />
                        </SettingRow>
                      </div>
                    </SettingsCard>
                  </>
                )}

                {/* ==================== TAB 2: AGENTS & DEBATE ==================== */}
                {activeTab === 'agents' && draft && (
                  <>
                    <div>
                      <h2 className="text-[16px] font-semibold tracking-tight text-[var(--fh-text)]">
                        {zh ? '智能体与多空辩论配置' : 'Agents & Debate Orchestration'}
                      </h2>
                      <p className="mt-1 text-[12.5px] text-[var(--fh-text-secondary)]">
                        {zh
                          ? '统一管理多智能体辩论策略、6 大投研角色专属模型与系统人设，以及联网搜索工具。'
                          : 'Configure multi-agent debate defaults, per-agent models/prompts, and search tools.'}
                      </p>
                    </div>

                    {/* Card 1: Debate Defaults */}
                    <SettingsCard
                      title={zh ? '多智能体辩论默认策略' : 'Default Debate Strategy'}
                      description={
                        zh
                          ? '进入个股分析页时默认采用的协作模式与执行护栏。'
                          : 'Default orchestration mode and guardrails for equity analysis.'
                      }
                    >
                      <div className="mb-5 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                        {(
                          [
                            {
                              id: 'parallel',
                              title: zh ? '多空并行分析' : 'Parallel Analysis',
                              desc: zh
                                ? '看多/看空并行研判，投资经理汇总决策'
                                : 'Bull & Bear run in parallel, Manager summarizes',
                            },
                            {
                              id: 'realtime_debate',
                              title: zh ? '四智能体实时辩论' : 'Realtime Debate',
                              desc: zh
                                ? '数据专员+多空交替交锋，经理实时主持'
                                : 'Four agents alternate rounds with live moderation',
                            },
                            {
                              id: 'quick_analysis',
                              title: zh ? '极速单分析师' : 'Quick Analysis',
                              desc: zh
                                ? '单智能体快速研判，适合盘中突发消息'
                                : 'Fast single-agent verdict for breaking headlines',
                            },
                          ] as const
                        ).map((mode) => {
                          const active = draft.debate.default_mode === mode.id
                          return (
                            <button
                              key={mode.id}
                              type="button"
                              onClick={() =>
                                updateDraft((prev) => ({
                                  ...prev,
                                  debate: { ...prev.debate, default_mode: mode.id },
                                }))
                              }
                              className={cn(
                                'rounded-xl p-3.5 text-left transition-all',
                                active
                                  ? 'bg-[var(--fh-accent-soft)]'
                                  : 'bg-[var(--fh-bg)] hover:bg-[var(--fh-surface-hover)]'
                              )}
                              style={{
                                boxShadow: active
                                  ? '0 0 0 1.5px var(--fh-accent)'
                                  : '0 0 0 1px var(--fh-sheet-ring)',
                              }}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[13px] font-semibold text-[var(--fh-text)]">
                                  {mode.title}
                                </span>
                                {active && (
                                  <Check className="h-3.5 w-3.5 text-[var(--fh-accent)]" />
                                )}
                              </div>
                              <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--fh-text-secondary)]">
                                {mode.desc}
                              </p>
                            </button>
                          )
                        })}
                      </div>

                      <div className="divide-y divide-[var(--fh-border)]/50">
                        <SettingRow
                          label={zh ? '默认最大辩论轮次' : 'Default Max Rounds'}
                          hint={
                            zh
                              ? '实时辩论模式下多空双方交锋的最大回合数'
                              : 'Maximum Bull vs Bear rounds in realtime debate'
                          }
                        >
                          <div className="flex items-center gap-3">
                            <input
                              type="range"
                              min={1}
                              max={8}
                              step={1}
                              value={draft.debate.max_rounds}
                              onChange={(e) =>
                                updateDraft((prev) => ({
                                  ...prev,
                                  debate: {
                                    ...prev.debate,
                                    max_rounds: Number(e.target.value),
                                  },
                                }))
                              }
                              className="w-32 accent-[var(--fh-accent)]"
                            />
                            <span className="w-12 text-right font-mono-num text-[13px] font-semibold">
                              {draft.debate.max_rounds} {zh ? '轮' : 'rds'}
                            </span>
                          </div>
                        </SettingRow>

                        <SettingRow
                          label={zh ? '单次辩论超时上限（秒）' : 'Max Debate Timeout (sec)'}
                          hint={zh ? '防止多轮辩论耗时过长导致阻塞' : 'Upper time limit per session'}
                        >
                          <input
                            type="number"
                            min={60}
                            max={1200}
                            step={30}
                            value={draft.debate.max_time}
                            onChange={(e) =>
                              updateDraft((prev) => ({
                                ...prev,
                                debate: {
                                  ...prev.debate,
                                  max_time: Number(e.target.value) || 300,
                                },
                              }))
                            }
                            className={cn(inputClass, 'w-28 text-right font-mono-num')}
                          />
                        </SettingRow>

                        <SettingRow
                          label={zh ? '允许投资经理中途主持插话' : 'Allow Manager Interruption'}
                          hint={
                            zh
                              ? '当辩论偏离核心问题时由投资经理主动收敛节奏'
                              : 'Investment Manager can steer off-track debate'
                          }
                        >
                          <SettingSwitch
                            checked={draft.debate.manager_can_interrupt}
                            onChange={(checked) =>
                              updateDraft((prev) => ({
                                ...prev,
                                debate: { ...prev.debate, manager_can_interrupt: checked },
                              }))
                            }
                          />
                        </SettingRow>

                        <SettingRow
                          label={zh ? '辩论前自动触发数据专员采集' : 'Auto Data Collection'}
                          hint={
                            zh
                              ? '开场前自动拉取该标的近 10 条关联新闻与 AkShare 财务摘要'
                              : 'Automatically gather related news & financial summary first'
                          }
                        >
                          <SettingSwitch
                            checked={draft.debate.require_data_collection}
                            onChange={(checked) =>
                              updateDraft((prev) => ({
                                ...prev,
                                debate: { ...prev.debate, require_data_collection: checked },
                              }))
                            }
                          />
                        </SettingRow>

                        <SettingRow
                          label={zh ? '自动同步辩论记录至后端' : 'Auto-Sync Debate History'}
                          hint={
                            zh
                              ? '辩论结束后自动持久化会话记录，便于跨设备回溯'
                              : 'Persist completed sessions to backend storage'
                          }
                        >
                          <SettingSwitch
                            checked={draft.debate.auto_save_history}
                            onChange={(checked) =>
                              updateDraft((prev) => ({
                                ...prev,
                                debate: { ...prev.debate, auto_save_history: checked },
                              }))
                            }
                          />
                        </SettingRow>

                        <SettingRow
                          label={zh ? '个股页默认展示知识图谱' : 'Show Knowledge Graph by Default'}
                          hint={
                            zh
                              ? '在个股详情页默认加载 Neo4j 关联公司与产业链图谱'
                              : 'Display Neo4j entity graph on stock detail pages'
                          }
                        >
                          <SettingSwitch
                            checked={draft.debate.show_knowledge_graph}
                            onChange={(checked) =>
                              updateDraft((prev) => ({
                                ...prev,
                                debate: { ...prev.debate, show_knowledge_graph: checked },
                              }))
                            }
                          />
                        </SettingRow>
                      </div>
                    </SettingsCard>

                    {/* Card 2: Per-Agent Matrix (All 6 FinnewsHunter Agents) */}
                    <SettingsCard
                      title={zh ? '分角色智能体编排（6 个核心智能体）' : 'Per-Agent Configuration'}
                      description={
                        zh
                          ? '可为每个投研角色单独指定更强的推理模型（例如投资经理用 qwen3-max、新闻分析师用 qwen-plus），并微调人设提示词。'
                          : 'Override model routing, temperature, and system persona per specialist agent.'
                      }
                    >
                      <div className="space-y-2.5">
                        {Object.entries(AGENT_META).map(([agentKey, meta]) => {
                          const Icon = meta.icon
                          const agentCfg: AgentProfileSetting = draft.agents[agentKey] || {
                            enabled: true,
                            provider: '',
                            model: '',
                            temperature: 0.5,
                            system_prompt: meta.defaultPrompt,
                          }
                          const isOpen = expandedAgent === agentKey
                          const modelRouteValue =
                            agentCfg.provider && agentCfg.model
                              ? `${agentCfg.provider}::${agentCfg.model}`
                              : ''

                          const updateAgent = (patch: Partial<AgentProfileSetting>) => {
                            updateDraft((prev) => ({
                              ...prev,
                              agents: {
                                ...prev.agents,
                                [agentKey]: { ...agentCfg, ...patch },
                              },
                            }))
                          }

                          return (
                            <div
                              key={agentKey}
                              className="overflow-hidden rounded-xl bg-[var(--fh-bg)] transition-all"
                              style={{ boxShadow: '0 0 0 1px var(--fh-sheet-ring)' }}
                            >
                              {/* Accordion Header */}
                              <div className="flex items-center justify-between gap-3 px-4 py-3">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedAgent(isOpen ? null : agentKey)
                                  }
                                  className="flex min-w-0 flex-1 items-center gap-3 text-left"
                                >
                                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--fh-surface)] text-[var(--fh-text)] shadow-xs">
                                    <Icon className="h-4 w-4 text-[var(--fh-accent)]" />
                                  </span>
                                  <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="text-[13.5px] font-semibold text-[var(--fh-text)]">
                                        {zh ? meta.zh : meta.en}
                                      </span>
                                      <span className="font-mono-num text-[11px] text-[var(--fh-text-secondary)]">
                                        {agentKey}
                                      </span>
                                      <span className="rounded-md bg-[var(--fh-surface)] px-2 py-0.5 font-mono-num text-[11px] text-[var(--fh-text-secondary)]">
                                        {agentCfg.model
                                          ? agentCfg.model
                                          : zh
                                          ? `跟随全局 (${draft.inference.default_model})`
                                          : `Global (${draft.inference.default_model})`}
                                      </span>
                                    </div>
                                    <p className="mt-0.5 truncate text-[12px] text-[var(--fh-text-secondary)]">
                                      {zh ? meta.descZh : meta.descEn}
                                    </p>
                                  </div>
                                </button>

                                <div className="flex shrink-0 items-center gap-3">
                                  <SettingSwitch
                                    checked={agentCfg.enabled}
                                    onChange={(checked) => updateAgent({ enabled: checked })}
                                    ariaLabel={agentKey}
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedAgent(isOpen ? null : agentKey)
                                    }
                                    className="rounded-md p-1 text-[var(--fh-text-secondary)] hover:bg-[var(--fh-surface-hover)] hover:text-[var(--fh-text)]"
                                  >
                                    {isOpen ? (
                                      <ChevronDown className="h-4 w-4" />
                                    ) : (
                                      <ChevronRight className="h-4 w-4" />
                                    )}
                                  </button>
                                </div>
                              </div>

                              {/* Expanded Editor */}
                              {isOpen && (
                                <div className="space-y-4 border-t border-[var(--fh-border)]/60 bg-[var(--fh-surface)] px-4 py-4">
                                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                    <div className="space-y-1.5">
                                      <label className="block text-[12px] font-medium text-[var(--fh-text)]">
                                        {zh ? '专属模型路由' : 'Model Override'}
                                      </label>
                                      <select
                                        value={modelRouteValue}
                                        onChange={(e) => {
                                          const raw = e.target.value
                                          if (!raw) {
                                            updateAgent({ provider: '', model: '' })
                                          } else {
                                            const [provider, model] = raw.split('::')
                                            updateAgent({ provider, model })
                                          }
                                        }}
                                        className={cn(selectClass, 'w-full')}
                                      >
                                        <option value="">
                                          {zh
                                            ? `跟随全局默认（${draft.inference.default_model}）`
                                            : `Follow Global (${draft.inference.default_model})`}
                                        </option>
                                        {configuredModelOptions.map((opt) => (
                                          <option key={opt.key} value={opt.key}>
                                            {opt.label}
                                          </option>
                                        ))}
                                      </select>
                                    </div>

                                    <div className="space-y-1.5">
                                      <div className="flex items-center justify-between">
                                        <label className="text-[12px] font-medium text-[var(--fh-text)]">
                                          {zh ? '角色 Temperature' : 'Role Temperature'}
                                        </label>
                                        <span className="font-mono-num text-[12px] font-semibold text-[var(--fh-text)]">
                                          {agentCfg.temperature.toFixed(2)}
                                        </span>
                                      </div>
                                      <div className="flex h-9 items-center">
                                        <input
                                          type="range"
                                          min={0}
                                          max={1.5}
                                          step={0.05}
                                          value={agentCfg.temperature}
                                          onChange={(e) =>
                                            updateAgent({
                                              temperature: parseFloat(e.target.value),
                                            })
                                          }
                                          className="w-full accent-[var(--fh-accent)]"
                                        />
                                      </div>
                                    </div>
                                  </div>

                                  <div className="space-y-1.5">
                                    <div className="flex items-center justify-between">
                                      <label className="text-[12px] font-medium text-[var(--fh-text)]">
                                        {zh ? '系统人设与提示词指令' : 'System Persona & Instructions'}
                                      </label>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          updateAgent({ system_prompt: meta.defaultPrompt })
                                        }
                                        className="inline-flex items-center gap-1 text-[11.5px] text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)]"
                                      >
                                        <RotateCcw className="h-3 w-3" />
                                        {zh ? '恢复默认' : 'Reset'}
                                      </button>
                                    </div>
                                    <textarea
                                      rows={3}
                                      value={agentCfg.system_prompt}
                                      onChange={(e) =>
                                        updateAgent({ system_prompt: e.target.value })
                                      }
                                      className="w-full rounded-lg border border-[var(--fh-border)] bg-[var(--fh-bg)] p-3 text-[12.5px] leading-relaxed text-[var(--fh-text)] focus:border-[var(--fh-accent)] focus:bg-[var(--fh-surface)] focus:outline-none"
                                    />
                                  </div>
                                </div>
                              )}
                            </div>
                          )
                        })}
                      </div>
                    </SettingsCard>

                    {/* Card 3: External Search & Market Data Tools */}
                    <SettingsCard
                      title={zh ? '智能体联网搜索与行情工具' : 'Agent Search & Market Tools'}
                      description={
                        zh
                          ? 'SearchAnalyst 用于检索实时财经资讯与补充研报的外部工具凭据。'
                          : 'External tools invoked by SearchAnalyst during research.'
                      }
                      action={
                        <button
                          type="button"
                          disabled={testingProvider === 'bochaai'}
                          onClick={() =>
                            handleTestProvider(
                              'bochaai',
                              draft.search.bochaai_endpoint,
                              bochaKeyInput
                            )
                          }
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--fh-border)] bg-[var(--fh-bg)] px-3 text-[12px] font-medium text-[var(--fh-text)] hover:bg-[var(--fh-surface-hover)] disabled:opacity-50"
                        >
                          {testingProvider === 'bochaai' ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Globe className="h-3.5 w-3.5 text-[var(--fh-text-secondary)]" />
                          )}
                          {zh ? '测试 BochaAI' : 'Test BochaAI'}
                        </button>
                      }
                    >
                      <div className="space-y-4">
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                          <div className="space-y-1.5">
                            <label className="flex items-center gap-2 text-[12px] font-medium text-[var(--fh-text)]">
                              <span
                                className="h-2 w-2 rounded-full"
                                style={{
                                  backgroundColor: bochaKeyInput.trim()
                                    ? 'var(--fh-success)'
                                    : 'var(--fh-danger)',
                                }}
                              />
                              BochaAI Web Search API Key
                            </label>
                            <div className="relative">
                              <input
                                type={showKeyMap.bochaai ? 'text' : 'password'}
                                value={bochaKeyInput}
                                onChange={(e) => {
                                  setBochaKeyInput(e.target.value)
                                  setDirty(true)
                                }}
                                placeholder={zh ? '输入 BochaAI Key' : 'Enter BochaAI Key'}
                                className={cn(inputClass, 'pr-10 font-mono-num')}
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  setShowKeyMap((prev) => ({
                                    ...prev,
                                    bochaai: !prev.bochaai,
                                  }))
                                }
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)]"
                              >
                                {showKeyMap.bochaai ? (
                                  <EyeOff className="h-4 w-4" />
                                ) : (
                                  <Eye className="h-4 w-4" />
                                )}
                              </button>
                            </div>
                          </div>

                          <div className="space-y-1.5">
                            <label className="block text-[12px] font-medium text-[var(--fh-text)]">
                              BochaAI Endpoint
                            </label>
                            <input
                              type="text"
                              value={draft.search.bochaai_endpoint}
                              onChange={(e) =>
                                updateDraft((prev) => ({
                                  ...prev,
                                  search: { ...prev.search, bochaai_endpoint: e.target.value },
                                }))
                              }
                              className={cn(inputClass, 'font-mono-num')}
                            />
                          </div>
                        </div>

                        <div className="border-t border-[var(--fh-border)]/50 pt-3">
                          <SettingRow
                            label={zh ? 'AkShare 行情默认复权方式' : 'Default K-Line Adjustment'}
                            hint={
                              zh
                                ? '个股 K 线与量化回测默认采用的复权口径'
                                : 'Price adjustment applied to A-share historical series'
                            }
                          >
                            <SegmentedControl
                              value={draft.quant.kline_adjust}
                              onChange={(val) =>
                                updateDraft((prev) => ({
                                  ...prev,
                                  quant: { ...prev.quant, kline_adjust: val },
                                }))
                              }
                              options={[
                                { value: 'qfq', label: zh ? '前复权' : 'Forward' },
                                { value: 'hfq', label: zh ? '后复权' : 'Backward' },
                                { value: 'none', label: zh ? '不复权' : 'Raw' },
                              ]}
                            />
                          </SettingRow>
                        </div>
                      </div>
                    </SettingsCard>
                  </>
                )}

                {/* ==================== TAB 3: NEWS & CRAWL ==================== */}
                {activeTab === 'crawl' && draft && (
                  <>
                    <div>
                      <h2 className="text-[16px] font-semibold tracking-tight text-[var(--fh-text)]">
                        {zh ? '新闻阅读与数据采集' : 'News Feed & Crawler'}
                      </h2>
                      <p className="mt-1 text-[12.5px] text-[var(--fh-text-secondary)]">
                        {zh
                          ? '控制新闻流默认阅读视图、自动刷新节奏以及 10 大财经信源的抓取参数。'
                          : 'Configure reading modes, refresh intervals, sources, and crawler behavior.'}
                      </p>
                    </div>

                    <SettingsCard title={zh ? '新闻流阅读偏好' : 'Reading Preferences'}>
                      <div className="divide-y divide-[var(--fh-border)]/50">
                        <SettingRow
                          label={zh ? '默认新闻视图模式' : 'Default News View Mode'}
                          hint={
                            zh
                              ? '与新闻流顶栏快捷键（1/2/3/4）实时双向同步'
                              : 'Synced live with News Wire mode switcher (keys 1-4)'
                          }
                        >
                          <SegmentedControl<NewsViewMode>
                            value={newsViewMode}
                            onChange={(mode) => {
                              setNewsViewMode(mode)
                              localStorage.setItem(VIEW_MODE_STORAGE_KEY, mode)
                              toast.success(zh ? '已切换默认新闻视图' : 'News view updated')
                            }}
                            options={[
                              { value: 'wire', label: zh ? '实时电报' : 'Wire' },
                              { value: 'split', label: zh ? '分栏研读' : 'Split' },
                              { value: 'editorial', label: zh ? '财经画报' : 'Editorial' },
                              { value: 'table', label: zh ? '量化矩阵' : 'Matrix' },
                            ]}
                          />
                        </SettingRow>

                        <SettingRow
                          label={zh ? '前端自动刷新间隔（秒）' : 'Auto-Refresh Interval (sec)'}
                          hint={zh ? '设为 0 则关闭后台轮询刷新' : 'Set to 0 to disable polling'}
                        >
                          <select
                            value={draft.crawl.auto_refresh_seconds}
                            onChange={(e) =>
                              updateDraft((prev) => ({
                                ...prev,
                                crawl: {
                                  ...prev.crawl,
                                  auto_refresh_seconds: Number(e.target.value),
                                },
                              }))
                            }
                            className={selectClass}
                          >
                            <option value={0}>{zh ? '关闭自动刷新' : 'Off'}</option>
                            <option value={60}>{zh ? '每 60 秒' : 'Every 60s'}</option>
                            <option value={180}>{zh ? '每 3 分钟' : 'Every 3m'}</option>
                            <option value={300}>{zh ? '每 5 分钟' : 'Every 5m'}</option>
                          </select>
                        </SettingRow>

                        <SettingRow
                          label={zh ? '自动清洗爬虫广告前缀' : 'Strip Crawler Ad Prefixes'}
                          hint={
                            zh
                              ? '自动去除新浪金麒麟研报推广、弹窗报名提示等冗余开头'
                              : 'Remove boilerplate ad prefixes from snippets and reader'
                          }
                        >
                          <SettingSwitch
                            checked={draft.crawl.strip_ad_prefix}
                            onChange={(checked) =>
                              updateDraft((prev) => ({
                                ...prev,
                                crawl: { ...prev.crawl, strip_ad_prefix: checked },
                              }))
                            }
                          />
                        </SettingRow>
                      </div>
                    </SettingsCard>

                    <SettingsCard
                      title={zh ? '财经信源订阅开关' : 'Financial News Sources'}
                      description={
                        zh
                          ? '选择参与日常采集与首页筛选的财经媒体源。'
                          : 'Enable or disable individual financial news outlets.'
                      }
                    >
                      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                        {NEWS_SOURCES.filter((s) => s.key !== 'all').map((source) => {
                          const enabled = draft.crawl.enabled_sources.includes(source.key)
                          return (
                            <button
                              key={source.key}
                              type="button"
                              onClick={() => {
                                updateDraft((prev) => {
                                  const exists = prev.crawl.enabled_sources.includes(source.key)
                                  const nextList = exists
                                    ? prev.crawl.enabled_sources.filter((k) => k !== source.key)
                                    : [...prev.crawl.enabled_sources, source.key]
                                  return {
                                    ...prev,
                                    crawl: { ...prev.crawl, enabled_sources: nextList },
                                  }
                                })
                              }}
                              className={cn(
                                'flex items-center justify-between rounded-lg px-3 py-2.5 text-left transition-all',
                                enabled
                                  ? 'bg-[var(--fh-accent-soft)] text-[var(--fh-text)]'
                                  : 'bg-[var(--fh-bg)] text-[var(--fh-text-secondary)] opacity-65 hover:opacity-100'
                              )}
                              style={{
                                boxShadow: enabled
                                  ? '0 0 0 1px var(--fh-accent-border)'
                                  : '0 0 0 1px var(--fh-sheet-ring)',
                              }}
                            >
                              <span className="truncate text-[12.5px] font-medium">
                                {zh ? source.nameZh : source.nameEn}
                              </span>
                              <span
                                className="h-2 w-2 shrink-0 rounded-full"
                                style={{
                                  backgroundColor: enabled
                                    ? 'var(--fh-success)'
                                    : 'var(--fh-border-strong)',
                                }}
                              />
                            </button>
                          )
                        })}
                      </div>
                    </SettingsCard>

                    <SettingsCard title={zh ? '爬虫引擎运行参数' : 'Crawler Engine Parameters'}>
                      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                        <div className="space-y-1.5">
                          <label className="text-[12px] font-medium text-[var(--fh-text)]">
                            {zh ? '超时时间 (秒)' : 'Timeout (s)'}
                          </label>
                          <input
                            type="number"
                            min={5}
                            max={120}
                            value={draft.crawl.crawler_timeout}
                            onChange={(e) =>
                              updateDraft((prev) => ({
                                ...prev,
                                crawl: {
                                  ...prev.crawl,
                                  crawler_timeout: Number(e.target.value) || 30,
                                },
                              }))
                            }
                            className={cn(inputClass, 'font-mono-num')}
                          />
                        </div>
                        <div className="space-y-1.5">
                          <label className="text-[12px] font-medium text-[var(--fh-text)]">
                            {zh ? '最大重试次数' : 'Max Retries'}
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={10}
                            value={draft.crawl.crawler_max_retries}
                            onChange={(e) =>
                              updateDraft((prev) => ({
                                ...prev,
                                crawl: {
                                  ...prev.crawl,
                                  crawler_max_retries: Number(e.target.value) || 3,
                                },
                              }))
                            }
                            className={cn(inputClass, 'font-mono-num')}
                          />
                        </div>
                        <div className="space-y-1.5">
                          <label className="text-[12px] font-medium text-[var(--fh-text)]">
                            {zh ? '请求间隔 (秒)' : 'Delay (s)'}
                          </label>
                          <input
                            type="number"
                            min={0.1}
                            max={10}
                            step={0.1}
                            value={draft.crawl.crawler_delay}
                            onChange={(e) =>
                              updateDraft((prev) => ({
                                ...prev,
                                crawl: {
                                  ...prev.crawl,
                                  crawler_delay: parseFloat(e.target.value) || 1.0,
                                },
                              }))
                            }
                            className={cn(inputClass, 'font-mono-num')}
                          />
                        </div>
                        <div className="space-y-1.5">
                          <label className="text-[12px] font-medium text-[var(--fh-text)]">
                            {zh ? '缓存 TTL (秒)' : 'Cache TTL (s)'}
                          </label>
                          <input
                            type="number"
                            min={60}
                            max={86400}
                            step={60}
                            value={draft.crawl.cache_ttl}
                            onChange={(e) =>
                              updateDraft((prev) => ({
                                ...prev,
                                crawl: {
                                  ...prev.crawl,
                                  cache_ttl: Number(e.target.value) || 1800,
                                },
                              }))
                            }
                            className={cn(inputClass, 'font-mono-num')}
                          />
                        </div>
                      </div>
                    </SettingsCard>
                  </>
                )}

                {/* ==================== TAB 4: QUANT & ALPHA ==================== */}
                {activeTab === 'quant' && draft && (
                  <>
                    <div>
                      <h2 className="text-[16px] font-semibold tracking-tight text-[var(--fh-text)]">
                        {zh ? '量化与 Alpha 因子挖掘' : 'Quant & Alpha Mining'}
                      </h2>
                      <p className="mt-1 text-[12.5px] text-[var(--fh-text-secondary)]">
                        {zh
                          ? '设置符号回归强化学习训练的默认超参数与基准标的。'
                          : 'Default hyperparameters for symbolic regression and RL factor search.'}
                      </p>
                    </div>

                    <SettingsCard title={zh ? '训练默认超参数' : 'Default Training Hyperparameters'}>
                      <div className="divide-y divide-[var(--fh-border)]/50">
                        <SettingRow
                          label={zh ? '默认训练步数 (Steps)' : 'Default Training Steps'}
                          hint={zh ? '快速验证建议 100 步，深度挖掘建议 500–2000 步' : '100 for quick run, 500+ for deep mining'}
                        >
                          <input
                            type="number"
                            min={10}
                            max={10000}
                            step={50}
                            value={draft.quant.default_num_steps}
                            onChange={(e) =>
                              updateDraft((prev) => ({
                                ...prev,
                                quant: {
                                  ...prev.quant,
                                  default_num_steps: Number(e.target.value) || 100,
                                },
                              }))
                            }
                            className={cn(inputClass, 'w-28 text-right font-mono-num')}
                          />
                        </SettingRow>

                        <SettingRow
                          label={zh ? '批量大小 (Batch Size)' : 'Batch Size'}
                          hint={zh ? '每步采样生成的候选因子表达式数量' : 'Candidate formulas sampled per step'}
                        >
                          <input
                            type="number"
                            min={4}
                            max={128}
                            step={4}
                            value={draft.quant.default_batch_size}
                            onChange={(e) =>
                              updateDraft((prev) => ({
                                ...prev,
                                quant: {
                                  ...prev.quant,
                                  default_batch_size: Number(e.target.value) || 16,
                                },
                              }))
                            }
                            className={cn(inputClass, 'w-28 text-right font-mono-num')}
                          />
                        </SettingRow>

                        <SettingRow
                          label={zh ? '最大表达式长度 (Max Len)' : 'Max Formula Length'}
                          hint={zh ? '限制 DSL 因子复杂度，避免过拟合（4–16）' : 'Bounds DSL formula complexity (4-16)'}
                        >
                          <div className="flex items-center gap-3">
                            <input
                              type="range"
                              min={4}
                              max={16}
                              step={1}
                              value={draft.quant.default_max_len}
                              onChange={(e) =>
                                updateDraft((prev) => ({
                                  ...prev,
                                  quant: {
                                    ...prev.quant,
                                    default_max_len: Number(e.target.value),
                                  },
                                }))
                              }
                              className="w-32 accent-[var(--fh-accent)]"
                            />
                            <span className="w-10 text-right font-mono-num text-[13px] font-semibold">
                              {draft.quant.default_max_len}
                            </span>
                          </div>
                        </SettingRow>

                        <SettingRow
                          label={zh ? '默认启用新闻情感特征融合' : 'Enable Sentiment Features'}
                          hint={
                            zh
                              ? '将新闻情绪得分注入因子特征空间以增强 IC / Sortino'
                              : 'Fuse news sentiment signals into candidate alpha factors'
                          }
                        >
                          <SettingSwitch
                            checked={draft.quant.default_use_sentiment}
                            onChange={(checked) =>
                              updateDraft((prev) => ({
                                ...prev,
                                quant: { ...prev.quant, default_use_sentiment: checked },
                              }))
                            }
                          />
                        </SettingRow>

                        <SettingRow
                          label={zh ? '默认评估基准标的' : 'Default Benchmark Symbol'}
                          hint={zh ? '用于因子回测与快速评估的默认 A 股代码' : 'Default A-share ticker for evaluation'}
                        >
                          <input
                            type="text"
                            value={draft.quant.default_benchmark_code}
                            onChange={(e) =>
                              updateDraft((prev) => ({
                                ...prev,
                                quant: {
                                  ...prev.quant,
                                  default_benchmark_code: e.target.value.toUpperCase(),
                                },
                              }))
                            }
                            className={cn(inputClass, 'w-32 text-right font-mono-num')}
                          />
                        </SettingRow>
                      </div>
                    </SettingsCard>
                  </>
                )}

                {/* ==================== TAB 5: KB & INFRASTRUCTURE ==================== */}
                {activeTab === 'infra' && draft && (
                  <>
                    <div>
                      <h2 className="text-[16px] font-semibold tracking-tight text-[var(--fh-text)]">
                        {zh ? '知识库与基础设施' : 'Knowledge Base & Infrastructure'}
                      </h2>
                      <p className="mt-1 text-[12.5px] text-[var(--fh-text-secondary)]">
                        {zh
                          ? '管理向量 Embedding 配置，并实时探测数据库、缓存、图谱与向量库连通状态。'
                          : 'Configure embeddings and probe live infrastructure connectivity.'}
                      </p>
                    </div>

                    <SettingsCard
                      title={zh ? '服务连通性实时监控' : 'Live Service Health'}
                      description={
                        zh
                          ? '通过真实 TCP 探测检查本地及远程依赖服务是否在线。'
                          : 'Live TCP probes against PostgreSQL, Redis, Neo4j, and Milvus.'
                      }
                      action={
                        <button
                          type="button"
                          onClick={() => refetchHealth()}
                          disabled={infraChecking}
                          className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--fh-border)] bg-[var(--fh-bg)] px-3 text-[12px] font-medium text-[var(--fh-text)] hover:bg-[var(--fh-surface-hover)]"
                        >
                          <RefreshCw
                            className={cn('h-3.5 w-3.5', infraChecking && 'animate-spin')}
                          />
                          {infraChecking ? (zh ? '检测中…' : 'Checking…') : (zh ? '立即检测' : 'Probe Now')}
                        </button>
                      }
                    >
                      {infraError && (
                        <p role="alert" className="mb-3 text-xs text-[var(--fh-danger)]">
                          {zh ? '检测失败，请重新检测。' : 'Service check failed. Try again.'}
                        </p>
                      )}
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        {(
                          [
                            {
                              key: 'backend',
                              name: zh ? 'FastAPI 后端服务' : 'FastAPI Backend',
                              addr: `mode: ${draft.infra.app_mode}`,
                            },
                            {
                              key: 'postgres',
                              name: 'PostgreSQL',
                              addr: draft.infra.postgres,
                            },
                            {
                              key: 'redis',
                              name: 'Redis',
                              addr: draft.infra.redis,
                            },
                            {
                              key: 'neo4j',
                              name: zh ? 'Neo4j 知识图谱' : 'Neo4j Graph',
                              addr: draft.infra.neo4j,
                            },
                            {
                              key: 'milvus',
                              name: zh ? 'Milvus 向量库' : 'Milvus Vector DB',
                              addr: draft.infra.milvus,
                            },
                          ] as const
                        ).map((svc) => {
                          const probe = infraError ? undefined : infraHealth?.[svc.key]
                          const online = probe ? probe.ok : null
                          return (
                            <div
                              key={svc.key}
                              className="flex items-center justify-between gap-3 rounded-lg bg-[var(--fh-bg)] px-3.5 py-3"
                              style={{ boxShadow: '0 0 0 1px var(--fh-sheet-ring)' }}
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span
                                    className="h-2 w-2 shrink-0 rounded-full"
                                    style={{
                                      backgroundColor:
                                        online === null
                                          ? 'var(--fh-flat)'
                                          : online
                                          ? 'var(--fh-success)'
                                          : 'var(--fh-danger)',
                                    }}
                                  />
                                  <span className="text-[13px] font-medium text-[var(--fh-text)]">
                                    {svc.name}
                                  </span>
                                </div>
                                <div className="mt-0.5 truncate pl-4 font-mono-num text-[11px] text-[var(--fh-text-secondary)]">
                                  {probe?.detail || svc.addr}
                                </div>
                              </div>
                              <span
                                className="shrink-0 font-mono-num text-[11px] font-medium"
                                style={{
                                  color:
                                    online === null
                                      ? 'var(--fh-text-secondary)'
                                      : online
                                      ? 'var(--fh-success)'
                                      : 'var(--fh-danger)',
                                }}
                              >
                                {online === null
                                  ? (infraChecking ? '…' : '—')
                                  : online
                                  ? `${probe?.latency_ms ?? 0}ms`
                                  : zh
                                  ? '离线'
                                  : 'Offline'}
                              </span>
                            </div>
                          )
                        })}
                      </div>
                    </SettingsCard>

                    <SettingsCard
                      title={zh ? '向量嵌入 (Embedding) 配置' : 'Embedding Configuration'}
                      description={
                        zh
                          ? '用于金融新闻语义检索与历史相似事件召回。'
                          : 'Used for semantic news search and historical event recall.'
                      }
                    >
                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <div className="space-y-1.5">
                          <label className="text-[12px] font-medium text-[var(--fh-text)]">
                            {zh ? 'Embedding 提供商' : 'Provider'}
                          </label>
                          <select
                            value={draft.embedding.provider}
                            onChange={(e) =>
                              updateDraft((prev) => ({
                                ...prev,
                                embedding: { ...prev.embedding, provider: e.target.value },
                              }))
                            }
                            className={cn(selectClass, 'w-full')}
                          >
                            <option value="openai">OpenAI</option>
                            <option value="bailian">{zh ? '百炼 (DashScope)' : 'Bailian'}</option>
                            <option value="huggingface">HuggingFace (Local)</option>
                          </select>
                        </div>

                        <div className="space-y-1.5">
                          <label className="text-[12px] font-medium text-[var(--fh-text)]">
                            {zh ? '模型名称' : 'Model'}
                          </label>
                          <input
                            type="text"
                            value={draft.embedding.model}
                            onChange={(e) =>
                              updateDraft((prev) => ({
                                ...prev,
                                embedding: { ...prev.embedding, model: e.target.value },
                              }))
                            }
                            className={cn(inputClass, 'font-mono-num')}
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label className="text-[12px] font-medium text-[var(--fh-text)]">
                            {zh ? '批处理大小 (Batch Size)' : 'Batch Size'}
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={256}
                            value={draft.embedding.batch_size}
                            onChange={(e) =>
                              updateDraft((prev) => ({
                                ...prev,
                                embedding: {
                                  ...prev.embedding,
                                  batch_size: Number(e.target.value) || 10,
                                },
                              }))
                            }
                            className={cn(inputClass, 'font-mono-num')}
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label className="text-[12px] font-medium text-[var(--fh-text)]">
                            {zh ? '超时时间 (秒)' : 'Timeout (sec)'}
                          </label>
                          <input
                            type="number"
                            min={5}
                            max={120}
                            value={draft.embedding.timeout}
                            onChange={(e) =>
                              updateDraft((prev) => ({
                                ...prev,
                                embedding: {
                                  ...prev.embedding,
                                  timeout: Number(e.target.value) || 30,
                                },
                              }))
                            }
                            className={cn(inputClass, 'font-mono-num')}
                          />
                        </div>

                        <div className="space-y-1.5 sm:col-span-2">
                          <label className="text-[12px] font-medium text-[var(--fh-text)]">
                            {zh ? '自定义 Embedding Base URL（可选）' : 'Custom Base URL (Optional)'}
                          </label>
                          <input
                            type="text"
                            value={draft.embedding.base_url}
                            onChange={(e) =>
                              updateDraft((prev) => ({
                                ...prev,
                                embedding: { ...prev.embedding, base_url: e.target.value },
                              }))
                            }
                            placeholder="https://api.openai.com/v1"
                            className={cn(inputClass, 'font-mono-num')}
                          />
                        </div>
                      </div>
                    </SettingsCard>
                  </>
                )}

                {/* ==================== TAB 6: GENERAL & APPEARANCE ==================== */}
                {activeTab === 'general' && (
                  <>
                    <div>
                      <h2 className="text-[16px] font-semibold tracking-tight text-[var(--fh-text)]">
                        {zh ? '外观与通用偏好' : 'Appearance & General'}
                      </h2>
                      <p className="mt-1 text-[12.5px] text-[var(--fh-text-secondary)]">
                        {zh
                          ? '选择界面主题与显示语言，立即生效并保存在本地浏览器。'
                          : 'Theme and language preferences apply immediately.'}
                      </p>
                    </div>

                    <SettingsCard title={zh ? '界面主题' : 'Theme Mode'}>
                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        {(
                          [
                            {
                              mode: 'light' as AppearanceMode,
                              label: zh ? '浅色模式' : 'Light',
                              desc: zh ? '日间投研与长文阅读默认风格' : 'Clean daytime reading surface',
                              rail: '#F1F3F6',
                              canvas: '#F8F9FA',
                              card: '#FFFFFF',
                              line: '#E5E7EB',
                              ink: '#0F172A',
                            },
                            {
                              mode: 'dark' as AppearanceMode,
                              label: zh ? '深色模式' : 'Dark',
                              desc: zh ? '夜间盯盘与低眩光深板岩界面' : 'Low-glare dark desk surface',
                              rail: '#090B0E',
                              canvas: '#0D0F12',
                              card: '#14171C',
                              line: '#242933',
                              ink: '#F1F5F9',
                            },
                          ] as const
                        ).map((opt) => {
                          const active = appearance === opt.mode
                          return (
                            <button
                              key={opt.mode}
                              type="button"
                              onClick={() => applyAppearance(opt.mode)}
                              className="group overflow-hidden rounded-xl bg-[var(--fh-bg)] p-3 text-left transition-all"
                              style={{
                                boxShadow: active
                                  ? '0 0 0 2px var(--fh-accent)'
                                  : '0 0 0 1px var(--fh-sheet-ring)',
                              }}
                            >
                              {/* Miniature Visual Preview */}
                              <div
                                className="mb-3 flex h-24 overflow-hidden rounded-lg p-1.5"
                                style={{ backgroundColor: opt.rail }}
                              >
                                <div className="flex w-12 flex-col gap-1.5 px-1 py-1">
                                  <div
                                    className="h-2.5 w-6 rounded-sm"
                                    style={{ backgroundColor: opt.ink, opacity: 0.8 }}
                                  />
                                  <div
                                    className="h-2 w-8 rounded-sm"
                                    style={{ backgroundColor: opt.card }}
                                  />
                                  <div
                                    className="h-2 w-7 rounded-sm"
                                    style={{ backgroundColor: opt.line }}
                                  />
                                  <div
                                    className="h-2 w-6 rounded-sm"
                                    style={{ backgroundColor: opt.line }}
                                  />
                                </div>
                                <div
                                  className="flex flex-1 flex-col gap-1.5 rounded-md p-2"
                                  style={{ backgroundColor: opt.canvas }}
                                >
                                  <div
                                    className="h-2 w-16 rounded-sm"
                                    style={{ backgroundColor: opt.ink, opacity: 0.7 }}
                                  />
                                  <div className="grid flex-1 grid-cols-3 gap-1.5">
                                    <div
                                      className="col-span-2 rounded"
                                      style={{ backgroundColor: opt.card }}
                                    />
                                    <div
                                      className="rounded"
                                      style={{ backgroundColor: opt.card }}
                                    />
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center justify-between">
                                <div>
                                  <div className="text-[13px] font-semibold text-[var(--fh-text)]">
                                    {opt.label}
                                  </div>
                                  <div className="text-[11.5px] text-[var(--fh-text-secondary)]">
                                    {opt.desc}
                                  </div>
                                </div>
                                {active && (
                                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[var(--fh-accent)] text-white">
                                    <Check className="h-3 w-3" />
                                  </span>
                                )}
                              </div>
                            </button>
                          )
                        })}
                      </div>
                    </SettingsCard>

                    <SettingsCard title={zh ? '语言与行情规范' : 'Language & Market Polarity'}>
                      <div className="divide-y divide-[var(--fh-border)]/50">
                        <SettingRow
                          label={zh ? '界面语言' : 'Display Language'}
                          hint={zh ? '切换全站导航、提示与投研界面语言' : 'Switch interface language'}
                        >
                          <SegmentedControl
                            value={lang}
                            onChange={(val) => setLang(val)}
                            options={[
                              { value: 'zh', label: '简体中文' },
                              { value: 'en', label: 'English' },
                            ]}
                          />
                        </SettingRow>

                        <SettingRow
                          label={zh ? 'A 股涨跌色规范' : 'A-Share Direction Polarity'}
                          hint={
                            zh
                              ? '全站行情曲线、K 线与情感指标统一遵守红涨绿跌标准'
                              : 'Fixed red-up / green-down polarity across all charts'
                          }
                        >
                          <div className="flex items-center gap-3 text-[12px] font-medium">
                            <span
                              className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1"
                              style={{
                                backgroundColor: 'var(--fh-up-soft)',
                                color: 'var(--fh-up)',
                              }}
                            >
                              <span
                                className="h-2 w-2 rounded-full"
                                style={{ backgroundColor: 'var(--fh-up)' }}
                              />
                              {zh ? '涨 / 利好' : 'Up'}
                            </span>
                            <span
                              className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1"
                              style={{
                                backgroundColor: 'var(--fh-down-soft)',
                                color: 'var(--fh-down)',
                              }}
                            >
                              <span
                                className="h-2 w-2 rounded-full"
                                style={{ backgroundColor: 'var(--fh-down)' }}
                              />
                              {zh ? '跌 / 利空' : 'Down'}
                            </span>
                          </div>
                        </SettingRow>
                      </div>
                    </SettingsCard>
                  </>
                )}
              </>
            )}
          </fieldset>
        </div>

        {/* Add provider */}
        {showAddProvider && draft && (
          <dialog
            ref={providerDialog}
            aria-labelledby="settings-provider-title"
            className="settings-provider-dialog"
            onCancel={event => {
              if (createProviderMutation.isPending) event.preventDefault()
            }}
            onClose={() => setShowAddProvider(false)}
            onClick={event => {
              if (event.target === event.currentTarget && !createProviderMutation.isPending) event.currentTarget.close()
            }}
          >
            <fieldset disabled={createProviderMutation.isPending} className="min-w-0 p-5">
              <div className="flex items-center justify-between gap-3">
                <h3 id="settings-provider-title" className="text-[15px] font-semibold tracking-tight">
                  {zh ? '添加供应商' : 'Add Provider'}
                </h3>
                <button
                  type="button"
                  onClick={() => providerDialog.current?.close()}
                  className="rounded-md p-1 text-[var(--fh-text-secondary)] hover:bg-[var(--fh-surface-hover)] hover:text-[var(--fh-text)]"
                  aria-label={zh ? '关闭' : 'Close'}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-3">
                <SegmentedControl<'template' | 'custom'>
                  value={addProviderTab}
                  onChange={tab => {
                    setAddProviderTab(tab)
                    setProviderError('')
                  }}
                  options={[
                    { value: 'template', label: zh ? '从模板添加' : 'From Template' },
                    { value: 'custom', label: zh ? '自定义供应商' : 'Custom Provider' },
                  ]}
                />
              </div>

              {addProviderTab === 'template' ? (
                <div className="mt-4 space-y-1.5">
                  {(draft.provider_templates ?? []).filter(
                    (t) => !draft.providers.some((p) => p.value === t.id)
                  ).length === 0 ? (
                    <p className="py-4 text-center text-[12.5px] text-[var(--fh-text-secondary)]">
                      {zh ? '全部模板厂商都已添加' : 'All template providers already added'}
                    </p>
                  ) : (
                    (draft.provider_templates ?? [])
                      .filter((t) => !draft.providers.some((p) => p.value === t.id))
                      .map((tpl) => {
                        const active = pickedTemplateId === tpl.id
                        return (
                          <button
                            key={tpl.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => setPickedTemplateId(tpl.id)}
                            className={cn(
                              'flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left transition-all',
                              active
                                ? 'bg-[var(--fh-accent-soft)]'
                                : 'bg-[var(--fh-bg)] hover:bg-[var(--fh-surface-hover)]'
                            )}
                            style={{
                              boxShadow: active
                                ? '0 0 0 1.5px var(--fh-accent)'
                                : '0 0 0 1px var(--fh-sheet-ring)',
                            }}
                          >
                            <span className="min-w-0">
                              <span className="block truncate text-[13px] font-medium text-[var(--fh-text)]">
                                {zh ? tpl.label : tpl.label_en}
                              </span>
                              <span className="block truncate font-mono-num text-[11px] text-[var(--fh-text-secondary)]">
                                {tpl.base_url}
                              </span>
                            </span>
                            <span className="shrink-0 rounded bg-[var(--fh-surface-muted)] px-1.5 py-0.5 font-mono-num text-[10.5px] text-[var(--fh-text-secondary)]">
                              {tpl.id}
                            </span>
                          </button>
                        )
                      })
                  )}
                </div>
              ) : (
                <div className="mt-4 space-y-3.5">
                  <div className="space-y-1.5">
                    <label htmlFor="provider-id" className="block text-[12px] font-medium text-[var(--fh-text)]">
                      {zh ? '厂商 ID' : 'Provider ID'}
                    </label>
                    <input
                      id="provider-id"
                      type="text"
                      value={customProviderForm.id}
                      onChange={(e) =>
                        setCustomProviderForm((prev) => ({ ...prev, id: e.target.value }))
                      }
                      placeholder="my-gateway"
                      className={cn(inputClass, 'font-mono-num')}
                    />
                    <p className="text-[11px] text-[var(--fh-text-secondary)]">
                      {zh
                        ? 'ID 和显示名称至少填写一项。ID 使用小写字母、数字、连字符或下划线。'
                        : 'Provide an ID or display name. Use lowercase letters, numbers, hyphens or underscores for the ID.'}
                    </p>
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="provider-name" className="block text-[12px] font-medium text-[var(--fh-text)]">
                      {zh ? '显示名称（可选）' : 'Display Name (optional)'}
                    </label>
                    <input
                      id="provider-name"
                      type="text"
                      value={customProviderForm.displayName}
                      onChange={(e) =>
                        setCustomProviderForm((prev) => ({ ...prev, displayName: e.target.value }))
                      }
                      placeholder={zh ? '留空则使用厂商 ID' : 'Defaults to provider ID'}
                      className={inputClass}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="provider-url" className="block text-[12px] font-medium text-[var(--fh-text)]">
                      Base URL *
                    </label>
                    <input
                      id="provider-url"
                      type="text"
                      value={customProviderForm.baseUrl}
                      onChange={(e) =>
                        setCustomProviderForm((prev) => ({ ...prev, baseUrl: e.target.value }))
                      }
                      placeholder="https://api.example.com/v1"
                      className={cn(inputClass, 'font-mono-num')}
                    />
                    <p className="text-[11px] text-[var(--fh-text-secondary)]">
                      {zh ? 'OpenAI 兼容接口根地址，通常以 /v1 结尾' : 'OpenAI-compatible API root, usually ending in /v1'}
                    </p>
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="provider-route" className="block text-[12px] font-medium text-[var(--fh-text)]">
                      {zh ? '路由类型' : 'Route'}
                    </label>
                    <select
                      id="provider-route"
                      value={customProviderForm.route}
                      onChange={(e) =>
                        setCustomProviderForm((prev) => ({ ...prev, route: e.target.value }))
                      }
                      className={cn(selectClass, 'w-full')}
                    >
                      <option value="third-party">{zh ? '三方服务' : 'Third-party'}</option>
                      <option value="private-cloud">{zh ? '私有云' : 'Private Cloud'}</option>
                      <option value="local">{zh ? '本地部署' : 'Local'}</option>
                    </select>
                  </div>
                </div>
              )}

              <div className="mt-4 space-y-1.5">
                <label htmlFor="provider-key" className="block text-[12px] font-medium text-[var(--fh-text)]">
                  API Key{zh ? '（可选）' : ' (optional)'}
                </label>
                <div className="relative">
                  <input
                    id="provider-key"
                    type={showAddProviderKey ? 'text' : 'password'}
                    value={addProviderApiKey}
                    onChange={(e) => setAddProviderApiKey(e.target.value)}
                    placeholder="sk-..."
                    autoComplete="off"
                    className={cn(inputClass, 'pr-10 font-mono-num')}
                  />
                  <button
                    type="button"
                    onClick={() => setShowAddProviderKey((prev) => !prev)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)]"
                    aria-label={zh ? '显示或隐藏 API Key' : 'Toggle API key visibility'}
                  >
                    {showAddProviderKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {providerError && (
                <p className="mt-3 text-xs text-[var(--fh-danger)]" role="alert">{providerError}</p>
              )}
              <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => providerDialog.current?.close()}
                  className="h-8 rounded-lg border border-[var(--fh-border)] bg-[var(--fh-bg)] px-3.5 text-[12.5px] font-medium text-[var(--fh-text)] transition-colors hover:bg-[var(--fh-surface-hover)]"
                >
                  {zh ? '取消' : 'Cancel'}
                </button>
                <button
                  type="button"
                  disabled={createProviderMutation.isPending}
                  onClick={handleSubmitAddProvider}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fh-ink-panel)] px-4 text-[12.5px] font-medium text-[var(--fh-ink-panel-text)] transition-opacity hover:opacity-90 disabled:opacity-40"
                >
                  {createProviderMutation.isPending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Plus className="h-3.5 w-3.5" />
                  )}
                  {createProviderMutation.isPending ? (zh ? '正在添加…' : 'Adding…') : (zh ? '添加供应商' : 'Add Provider')}
                </button>
              </div>
            </fieldset>
          </dialog>
        )}

        {/* Single Clean Bottom Save Bar (Only for backend-persisted tabs) */}
        {(activeTab !== 'general' || dirty) && draft && (
          <div className="settings-save shrink-0 border-t border-[var(--fh-border)] bg-[var(--fh-surface)]">
            <div className="mx-auto flex max-w-[820px] flex-wrap items-center justify-between gap-2">
              {saveMutation.isError ? (
                <p role="alert" className="max-h-24 w-full overflow-y-auto text-xs text-[var(--fh-danger)]">
                  {zh ? '保存失败，已保留修改：' : 'Save failed. Edits kept: '}{apiErrorMessage(saveMutation.error)}
                </p>
              ) : (
                <p role="status" className="text-xs text-[var(--fh-text-secondary)]">
                  {saveMutation.isPending
                    ? (zh ? '正在保存…' : 'Saving…')
                    : dirty
                      ? (zh ? '有未保存的修改' : 'Unsaved changes')
                      : isError ? (zh ? '未同步' : 'Not synced') : (zh ? '已同步' : 'Synced')}
                </p>
              )}
              <div className="ml-auto flex items-center gap-2">
                <button
                  type="button"
                  disabled={!dirty || writingSettings}
                  onClick={handleDiscard}
                  className="h-8 rounded-lg border border-[var(--fh-border)] bg-[var(--fh-bg)] px-3.5 text-[12.5px] font-medium text-[var(--fh-text)] transition-colors hover:bg-[var(--fh-surface-hover)] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {zh ? '取消' : 'Discard'}
                </button>
                <button
                  type="button"
                  disabled={!dirty || writingSettings}
                  onClick={() => saveMutation.mutate()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fh-ink-panel)] px-4 text-[12.5px] font-medium text-[var(--fh-ink-panel-text)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {saveMutation.isPending && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  {saveMutation.isError ? (zh ? '重试保存' : 'Retry save') : (zh ? '保存设置' : 'Save Settings')}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
