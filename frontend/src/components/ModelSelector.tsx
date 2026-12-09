import { useState, useEffect, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ChevronDown, Check, AlertCircle, Cpu } from 'lucide-react'
import { cn } from '@/lib/utils'
import { llmApi } from '@/lib/api-client'
import { useGlobalI18n, useLanguageStore } from '@/store/useLanguageStore'

export interface ModelConfig {
  provider: string
  model: string
}

const PROVIDER_I18N: Record<string, { labelZh: string; labelEn: string }> = {
  bailian: {
    labelZh: '百炼（阿里云）',
    labelEn: 'Bailian (Alibaba)',
  },
  openai: {
    labelZh: 'OpenAI',
    labelEn: 'OpenAI',
  },
  deepseek: {
    labelZh: 'DeepSeek',
    labelEn: 'DeepSeek',
  },
  kimi: {
    labelZh: 'Kimi (Moonshot)',
    labelEn: 'Kimi (Moonshot)',
  },
  zhipu: {
    labelZh: '智谱',
    labelEn: 'Zhipu',
  },
}

const MODEL_DESCRIPTION_I18N: Record<string, { descZh: string; descEn: string }> = {
  bailian: { descZh: '百炼 模型', descEn: 'Bailian Model' },
  openai: { descZh: 'OpenAI 模型', descEn: 'OpenAI Model' },
  deepseek: { descZh: 'DeepSeek 模型', descEn: 'DeepSeek Model' },
  kimi: { descZh: 'Kimi 模型', descEn: 'Kimi Model' },
  zhipu: { descZh: '智谱 模型', descEn: 'Zhipu Model' },
}

const DEFAULT_CONFIG: ModelConfig = {
  provider: 'bailian',
  model: 'qwen-plus',
}

export default function ModelSelector() {
  const t = useGlobalI18n()
  const { lang } = useLanguageStore()
  const [config, setConfig] = useState<ModelConfig>(DEFAULT_CONFIG)

  const { data: llmConfig, isLoading, isError } = useQuery({
    queryKey: ['llm-config'],
    queryFn: llmApi.getConfig,
    staleTime: 5 * 60 * 1000,
    retry: 1,
  })

  const providers = useMemo(() => {
    if (!llmConfig?.providers) return []
    return llmConfig.providers.map((provider) => {
      const providerI18n = PROVIDER_I18N[provider.value] || {
        labelZh: provider.label,
        labelEn: provider.label,
      }
      const modelDescI18n = MODEL_DESCRIPTION_I18N[provider.value] || {
        descZh: `${provider.label} 模型`,
        descEn: `${provider.label} Model`,
      }

      return {
        ...provider,
        label: lang === 'zh' ? providerI18n.labelZh : providerI18n.labelEn,
        models: provider.models.map((model) => ({
          ...model,
          description: lang === 'zh' ? modelDescI18n.descZh : modelDescI18n.descEn,
        })),
      }
    })
  }, [llmConfig?.providers, lang])

  useEffect(() => {
    const saved = localStorage.getItem('modelConfig')
    if (saved) {
      try {
        setConfig(JSON.parse(saved))
      } catch (e) {
        console.error('Failed to load model config:', e)
      }
    }
  }, [])

  const saveConfig = (newConfig: ModelConfig) => {
    setConfig(newConfig)
    localStorage.setItem('modelConfig', JSON.stringify(newConfig))
    window.dispatchEvent(
      new CustomEvent('model-config-changed', { detail: newConfig })
    )
  }

  const currentProvider = providers.find((p) => p.value === config.provider)
  const currentModel = currentProvider?.models.find(
    (m) => m.value === config.model
  )

  if (isLoading) {
    return (
      <div className="flex items-center">
        <Button
          variant="outline"
          size="sm"
          disabled
          className="h-8 gap-2 rounded-lg border-[var(--fh-border)] bg-[var(--fh-surface)] px-3 text-xs text-[var(--fh-text-secondary)]"
        >
          <span>{t.model.loading}</span>
        </Button>
      </div>
    )
  }

  if (isError || (providers.length === 0 && !llmConfig)) {
    return (
      <div className="flex items-center">
        <Button
          variant="outline"
          size="sm"
          disabled
          className="h-8 gap-1.5 rounded-lg border-[var(--fh-accent-border)] bg-[var(--fh-accent-soft)] px-2.5 text-xs text-[var(--fh-accent)]"
        >
          <AlertCircle className="h-3.5 w-3.5" />
          <span>{isError ? t.model.backendUnreachable : t.model.notConfigured}</span>
        </Button>
      </div>
    )
  }

  if (providers.length === 0) {
    return (
      <div className="flex items-center">
        <Button
          variant="outline"
          size="sm"
          disabled
          className="h-8 gap-1.5 rounded-lg border-[var(--fh-accent-border)] bg-[var(--fh-accent-soft)] px-2.5 text-xs text-[var(--fh-accent)]"
        >
          <AlertCircle className="h-3.5 w-3.5" />
          <span>{t.model.notConfigured}</span>
        </Button>
      </div>
    )
  }

  return (
    <div className="flex items-center">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="inline-flex h-8 items-center gap-2 rounded-lg border border-[var(--fh-border)] bg-[var(--fh-surface)] px-2.5 text-left transition-colors hover:border-[var(--fh-border-strong)] hover:bg-[var(--fh-surface-hover)] focus:outline-none"
          >
            <Cpu className="h-3.5 w-3.5 shrink-0 text-[var(--fh-accent)]" />
            <span className="hidden text-[11px] text-[var(--fh-text-secondary)] md:inline">
              {currentProvider?.label || t.model.selectModel}
            </span>
            <span className="hidden h-3 w-px bg-[var(--fh-border)] md:inline-block" />
            <span className="font-mono-num text-xs font-medium text-[var(--fh-text)]">
              {currentModel?.label || config.model}
            </span>
            <ChevronDown className="h-3.5 w-3.5 text-[var(--fh-text-secondary)]" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          className="max-h-[460px] w-80 overflow-y-auto rounded-xl border border-[var(--fh-border)] bg-[var(--fh-surface)] p-1.5 text-[var(--fh-text)] shadow-xl"
        >
          <DropdownMenuLabel className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-[var(--fh-text-secondary)]">
            {t.model.selectTip}
          </DropdownMenuLabel>
          <DropdownMenuSeparator className="bg-[var(--fh-border)]" />

          {providers.map((provider) => (
            <div key={provider.value} className="py-1">
              <DropdownMenuLabel className="flex items-center gap-2 px-2.5 py-1 text-xs font-medium text-[var(--fh-text-secondary)]">
                <span>{provider.label}</span>
                {!provider.has_api_key && (
                  <span className="ml-auto text-[11px] text-[var(--fh-accent)]">
                    {t.model.noApiKey}
                  </span>
                )}
              </DropdownMenuLabel>
              <div className="space-y-0.5 px-1">
                {provider.models.map((model) => {
                  const isActive =
                    config.provider === provider.value &&
                    config.model === model.value
                  return (
                    <DropdownMenuItem
                      key={`${provider.value}-${model.value}`}
                      onClick={() =>
                        saveConfig({
                          provider: provider.value,
                          model: model.value,
                        })
                      }
                      disabled={!provider.has_api_key}
                      className={cn(
                        'flex cursor-pointer items-center justify-between rounded-lg px-2.5 py-2 transition-colors',
                        !provider.has_api_key && 'cursor-not-allowed opacity-45',
                        isActive
                          ? 'bg-[var(--fh-accent-soft)] text-[var(--fh-text)]'
                          : 'hover:bg-[var(--fh-surface-hover)]'
                      )}
                    >
                      <div className="flex flex-col">
                        <span className="font-mono-num text-xs font-semibold text-[var(--fh-text)]">
                          {model.label}
                        </span>
                        <span className="text-[11px] text-[var(--fh-text-secondary)]">
                          {model.description}
                        </span>
                      </div>
                      {isActive && (
                        <Check className="h-3.5 w-3.5 shrink-0 text-[var(--fh-accent)]" />
                      )}
                    </DropdownMenuItem>
                  )
                })}
              </div>
              <DropdownMenuSeparator className="my-1.5 bg-[var(--fh-border)]" />
            </div>
          ))}

          <div className="mx-1 rounded-lg bg-[var(--fh-surface-muted)] px-2.5 py-2 text-[11px] text-[var(--fh-text-secondary)]">
            {t.model.current}：{currentProvider?.label} ·{' '}
            <span className="font-mono-num font-medium text-[var(--fh-text)]">
              {currentModel?.label}
            </span>
          </div>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

export function useModelConfig() {
  const [config, setConfig] = useState<ModelConfig>(DEFAULT_CONFIG)

  useEffect(() => {
    const saved = localStorage.getItem('modelConfig')
    if (saved) {
      try {
        setConfig(JSON.parse(saved))
      } catch (e) {
        console.error('Failed to load model config:', e)
      }
    }

    const handleConfigChange = (e: CustomEvent<ModelConfig>) => {
      setConfig(e.detail)
    }

    window.addEventListener(
      'model-config-changed',
      handleConfigChange as EventListener
    )

    return () => {
      window.removeEventListener(
        'model-config-changed',
        handleConfigChange as EventListener
      )
    }
  }, [])

  return config
}
