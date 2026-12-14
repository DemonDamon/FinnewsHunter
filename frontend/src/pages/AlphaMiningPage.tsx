import React, { useState, useRef, useCallback, useEffect } from 'react';
import { Button } from '../components/ui/button';
import { alphaMiningApi } from '../lib/api-client';
import type { AlphaMiningFactor, AlphaMiningMetrics } from '../lib/api-client';
import {
  OperatorGrid,
  TrainingMonitor,
  MetricsDashboard,
  SentimentCompare,
  AgentDemo,
} from '../components/alpha-mining';
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui/tabs';
import { RefreshCw, Play } from 'lucide-react';
import { useLanguageStore } from '@/store/useLanguageStore';
import { toEvaluationFormula } from '@/components/alpha-mining/formula';
import '@/components/alpha-mining/alpha-mining.css';

// ============================================================================
// 国际化文案
// ============================================================================

const i18n = {
  zh: {
    title: 'Alpha 因子挖掘',
    sample: '模拟样本',
    retry: '重试',
    tabs: {
      overview: '概览',
      training: '训练',
      evaluate: '回测',
      sentiment: '情感融合',
      agent: 'Agent',
    },
    factors: {
      title: '因子表现',
      refresh: '刷新因子',
      error: '因子列表加载失败',
      empty: '暂无已发现的因子',
      train: '开始训练',
      loading: '加载中...',
    },
    evaluate: {
      expression: '因子公式',
      placeholder: '例如 ADD(RET, MA5(VOL))',
      button: '运行回测',
      evaluating: '正在回测…',
      operators: '特征与操作符',
      error: '回测失败',
      syntax: '请检查公式的括号和参数。',
      results: '回测结果',
      details: '查看完整指标',
    },
  },
  en: {
    title: 'Alpha Mining',
    sample: 'Simulated data',
    retry: 'Retry',
    tabs: {
      overview: 'Overview',
      training: 'Training',
      evaluate: 'Backtest',
      sentiment: 'Sentiment',
      agent: 'Agent',
    },
    factors: {
      title: 'Factor performance',
      refresh: 'Refresh factors',
      error: 'Could not load factors',
      empty: 'No factors discovered yet',
      train: 'Start training',
      loading: 'Loading...',
    },
    evaluate: {
      expression: 'Factor formula',
      placeholder: 'e.g. ADD(RET, MA5(VOL))',
      button: 'Run backtest',
      evaluating: 'Backtesting…',
      operators: 'Features & operators',
      error: 'Backtest failed',
      syntax: 'Check the parentheses and arguments.',
      results: 'Backtest results',
      details: 'View all metrics',
    },
  },
};

// ============================================================================
// 主页面组件
// ============================================================================

const AlphaMiningPage: React.FC = () => {
  const { lang } = useLanguageStore();
  const [activeTab, setActiveTab] = useState('overview');
  const [operatorsOpen, setOperatorsOpen] = useState(false);
  const [factors, setFactors] = useState<AlphaMiningFactor[] | null>(null);
  const [isLoadingFactors, setIsLoadingFactors] = useState(true);
  const [evaluateFormula, setEvaluateFormula] = useState('');
  const [evaluateResult, setEvaluateResult] = useState<AlphaMiningMetrics | null>(null);
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [evaluationError, setEvaluationError] = useState<string | null>(null);
  const evaluationId = useRef(0);
  const factorsId = useRef(0);
  const editor = useRef<HTMLTextAreaElement>(null);

  const t = i18n[lang];

  // 加载已发现的因子
  const loadFactors = useCallback(async () => {
    const id = ++factorsId.current;
    setIsLoadingFactors(true);
    try {
      const response = await alphaMiningApi.getFactors(20);
      if (id === factorsId.current) {
        setFactors(response.success && Array.isArray(response.factors) ? response.factors : null);
      }
    } catch {
      if (id === factorsId.current) setFactors(null);
    } finally {
      if (id === factorsId.current) setIsLoadingFactors(false);
    }
  }, []);

  useEffect(() => {
    loadFactors();
  }, [loadFactors]);

  // An edit invalidates even a still-running request for the previous formula.
  const changeFormula = useCallback((formula: string) => {
    ++evaluationId.current;
    setEvaluateFormula(formula);
    setEvaluateResult(null);
    setEvaluationError(null);
    setIsEvaluating(false);
  }, []);

  const handleEvaluate = async () => {
    if (!evaluateFormula.trim() || isEvaluating) return;
    const id = ++evaluationId.current;
    setEvaluateResult(null);
    setEvaluationError(null);
    const formula = toEvaluationFormula(evaluateFormula);
    if (!formula) {
      setEvaluationError(t.evaluate.syntax);
      return;
    }
    setIsEvaluating(true);
    try {
      const { success, metrics, error } = await alphaMiningApi.evaluate({ formula });
      if (id !== evaluationId.current) return;
      if (success && metrics && [
        metrics.sortino_ratio, metrics.sharpe_ratio, metrics.ic, metrics.rank_ic,
        metrics.max_drawdown, metrics.turnover, metrics.total_return, metrics.win_rate,
      ].every(Number.isFinite)) {
        setEvaluateResult(metrics);
      } else {
        setEvaluationError(error || '');
      }
    } catch (error) {
      if (id === evaluationId.current) setEvaluationError(error instanceof Error ? error.message : '');
    } finally {
      if (id === evaluationId.current) setIsEvaluating(false);
    }
  };

  const appendToken = (token: string) => {
    changeFormula(`${evaluateFormula.trim()} ${token}`.trim());
  };

  // 训练完成回调
  const handleTrainingComplete = useCallback((result: { best_score: number; best_formula: string }) => {
    loadFactors(); // 刷新因子列表
    if (result.best_formula) {
      changeFormula(result.best_formula);
    }
  }, [loadFactors, changeFormula]);

  const rows = factors?.slice(0, 10) ?? [];
  const columns = (['sortino', 'sharpe', 'ic'] as const).filter(
    key => key === 'sortino' || rows.some(row => Number.isFinite(row[key]))
  );
  const metricLabels = { sortino: 'Sortino', sharpe: 'Sharpe', ic: 'IC' };

  const formulaEditor = (
    <section className="min-w-0 fh-cq">
      <label htmlFor="alpha-formula" className="block py-2 text-sm font-semibold">{t.evaluate.expression}</label>
      <textarea
        ref={editor}
        id="alpha-formula"
        spellCheck={false}
        value={evaluateFormula}
        onChange={event => changeFormula(event.target.value)}
        placeholder={t.evaluate.placeholder}
        className="block min-h-28 w-full resize-y rounded-lg border border-[var(--fh-border-strong)] bg-[var(--fh-surface)] p-3 font-mono text-sm leading-relaxed"
      />
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          className="alpha-link"
          aria-expanded={operatorsOpen}
          onClick={() => setOperatorsOpen(!operatorsOpen)}
        >
          {operatorsOpen ? '−' : '+'} {t.evaluate.operators}
        </button>
        <Button size="sm" onClick={handleEvaluate} disabled={isEvaluating || !evaluateFormula.trim()}>
          <Play />
          {isEvaluating ? t.evaluate.evaluating : evaluationError !== null ? t.retry : t.evaluate.button}
        </Button>
      </div>
      {evaluationError !== null && (
        <p role="alert" className="mt-3 text-sm text-[var(--fh-danger)]">
          {t.evaluate.error}{evaluationError && ` · ${evaluationError}`}
        </p>
      )}
      {evaluateResult && activeTab === 'overview' && (
        <div className="mt-5" role="status">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold">{t.evaluate.results}</h2>
            <button className="alpha-link" onClick={() => setActiveTab('evaluate')}>{t.evaluate.details}</button>
          </div>
          <MetricsDashboard metrics={evaluateResult} compact />
        </div>
      )}
      {operatorsOpen && (
        <div className="mt-5">
          <OperatorGrid onOperatorClick={appendToken} onFeatureClick={appendToken} compact />
        </div>
      )}
    </section>
  );

  return (
    <div className="fh-alpha mx-auto max-w-[1240px]">
      <header className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="font-editorial text-xl font-semibold tracking-tight">{t.title}</h1>
        <span className="text-xs text-[var(--fh-text-secondary)]">{t.sample}</span>
      </header>
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="alpha-tabs">
          {Object.entries(t.tabs).map(([key, label]) => (
            <TabsTrigger key={key} value={key}>{label}</TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="overview">
          <div className="alpha-workbench">
            {formulaEditor}
            <section className="min-w-0">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="text-sm font-semibold">{t.factors.title}</h2>
                <button className="alpha-link flex items-center gap-1.5 p-2" disabled={isLoadingFactors} onClick={loadFactors}>
                  <RefreshCw className={`h-3.5 w-3.5 ${isLoadingFactors ? 'animate-spin' : ''}`} />
                  {!isLoadingFactors && !factors ? t.retry : t.factors.refresh}
                </button>
              </div>
              {isLoadingFactors ? (
                <p className="alpha-notice" role="status">{t.factors.loading}</p>
              ) : !factors ? (
                <p className="alpha-notice" role="alert">{t.factors.error}</p>
              ) : !factors.length ? (
                <div className="alpha-notice">
                  {t.factors.empty}
                  <button className="alpha-link ml-3" onClick={() => setActiveTab('training')}>{t.factors.train}</button>
                </div>
              ) : (
                <>
                  <div className="alpha-row text-xs text-[var(--fh-text-secondary)]">
                    <span>{t.evaluate.expression}</span>
                    {columns.map(key => <span key={key}>{metricLabels[key]}</span>)}
                  </div>
                  {rows.map((factor, index) => (
                    <button
                      key={`${factor.formula_str}-${index}`}
                      className="alpha-row font-mono-num text-xs"
                      aria-pressed={factor.formula_str === evaluateFormula}
                      onClick={() => {
                        changeFormula(factor.formula_str);
                        editor.current?.focus();
                      }}
                    >
                      <span>
                        <code className="block truncate" title={factor.formula_str}>{factor.formula_str}</code>
                        {factor.discovered_at && (
                          <time className="text-[11px] text-[var(--fh-text-secondary)]">
                            {new Date(factor.discovered_at).toLocaleString(lang)}
                          </time>
                        )}
                      </span>
                      {columns.map(key => {
                        const value = factor[key];
                        return <span key={key}>{value != null && Number.isFinite(value) ? value.toFixed(3) : '—'}</span>;
                      })}
                    </button>
                  ))}
                </>
              )}
            </section>
          </div>
        </TabsContent>
        <TabsContent value="training">
          <TrainingMonitor onTrainingComplete={handleTrainingComplete} />
        </TabsContent>
        <TabsContent value="evaluate">
          <div className="alpha-workbench">
            {formulaEditor}
            {evaluationError === null && (
              <MetricsDashboard metrics={evaluateResult} formula={evaluateFormula} loading={isEvaluating} />
            )}
          </div>
        </TabsContent>

        {/* 情感融合 Tab */}
        <TabsContent value="sentiment">
          <SentimentCompare />
        </TabsContent>

        {/* Agent Tab */}
        <TabsContent value="agent">
          <AgentDemo />
        </TabsContent>
      </Tabs>
    </div>
  );
};

export default AlphaMiningPage;
