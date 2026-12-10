import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type {
  DebateGlobalSettings,
  CrawlGlobalSettings,
  QuantGlobalSettings,
  GlobalSettingsResponse,
} from '@/lib/api-client'

export interface ClientGlobalSettings {
  debate: DebateGlobalSettings
  crawl: CrawlGlobalSettings
  quant: QuantGlobalSettings
  hydrateFromServer: (server: GlobalSettingsResponse) => void
  setDebate: (patch: Partial<DebateGlobalSettings>) => void
  setCrawl: (patch: Partial<CrawlGlobalSettings>) => void
  setQuant: (patch: Partial<QuantGlobalSettings>) => void
}

const DEFAULT_DEBATE: DebateGlobalSettings = {
  default_mode: 'parallel',
  max_rounds: 3,
  max_time: 300,
  manager_can_interrupt: true,
  require_data_collection: true,
  auto_save_history: true,
  show_knowledge_graph: true,
}

const DEFAULT_CRAWL: CrawlGlobalSettings = {
  enabled_sources: [
    'sina',
    'tencent',
    'jwview',
    'eeo',
    'caijing',
    'jingji21',
    'nbd',
    'yicai',
    '163',
    'eastmoney',
  ],
  auto_refresh_seconds: 180,
  default_page_size: 50,
  strip_ad_prefix: true,
  crawler_timeout: 30,
  crawler_max_retries: 3,
  crawler_delay: 1.0,
  cache_ttl: 1800,
}

const DEFAULT_QUANT: QuantGlobalSettings = {
  default_num_steps: 100,
  default_batch_size: 16,
  default_max_len: 8,
  default_use_sentiment: true,
  default_benchmark_code: 'SH600519',
  kline_adjust: 'qfq',
}

export const useSettingsStore = create<ClientGlobalSettings>()(
  persist(
    (set) => ({
      debate: DEFAULT_DEBATE,
      crawl: DEFAULT_CRAWL,
      quant: DEFAULT_QUANT,

      hydrateFromServer: (server) =>
        set({
          debate: { ...DEFAULT_DEBATE, ...server.debate },
          crawl: { ...DEFAULT_CRAWL, ...server.crawl },
          quant: { ...DEFAULT_QUANT, ...server.quant },
        }),

      setDebate: (patch) =>
        set((state) => ({ debate: { ...state.debate, ...patch } })),

      setCrawl: (patch) =>
        set((state) => ({ crawl: { ...state.crawl, ...patch } })),

      setQuant: (patch) =>
        set((state) => ({ quant: { ...state.quant, ...patch } })),
    }),
    {
      name: 'finnews-global-settings-v1',
    }
  )
)
