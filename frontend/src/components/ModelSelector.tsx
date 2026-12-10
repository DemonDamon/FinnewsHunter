import { useState, useEffect, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check } from 'lucide-react'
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

export function ModelSettings() {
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
    return <p className="text-sm text-[var(--fh-text-secondary)]">{t.model.loading}</p>
  }

  if (isError || providers.length === 0) {
    return (
      <p className="text-sm text-[var(--fh-text-secondary)]">
        {isError ? t.model.backendUnreachable : t.model.notConfigured}
      </p>
    )
  }

  return (
    <div className="space-y-9">
      {providers.map((provider) => (
        <div key={provider.value}>
          <div className="flex items-baseline justify-between gap-6">
            <h3 className="text-[13px] font-medium text-[var(--fh-text)]">{provider.label}</h3>
            <span className="text-[12px] text-[var(--fh-text-secondary)]">
              {provider.has_api_key ? t.settings.keyReady : t.settings.keyMissing}
            </span>
          </div>
          <div className="mt-2">
            {provider.models.map((model) => {
              const isActive =
                config.provider === provider.value && config.model === model.value
              return (
                <button
                  key={`${provider.value}-${model.value}`}
                  type="button"
                  disabled={!provider.has_api_key}
                  onClick={() =>
                    saveConfig({
                      provider: provider.value,
                      model: model.value,
                    })
                  }
                  className={cn(
                    'flex w-full items-center justify-between gap-6 py-1.5 text-left',
                    provider.has_api_key
                      ? 'cursor-pointer'
                      : 'cursor-default opacity-40',
                    isActive
                      ? 'text-[var(--fh-text)]'
                      : 'text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)]'
                  )}
                >
                  <span className="font-mono-num text-[13px]">{model.label}</span>
                  {isActive && <Check className="h-3.5 w-3.5 shrink-0" />}
                </button>
              )
            })}
          </div>
        </div>
      ))}
      {(currentProvider || currentModel) && (
        <p className="text-[12px] text-[var(--fh-text-secondary)]">
          {t.model.current}{' '}
          <span className="text-[var(--fh-text)]">
            {currentProvider?.label}
            {currentModel ? ` · ${currentModel.label}` : ''}
          </span>
        </p>
      )}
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
