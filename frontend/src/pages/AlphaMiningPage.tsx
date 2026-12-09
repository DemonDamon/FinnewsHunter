/**
 * Alpha Mining 因子挖掘页面（增强版）
 * 
 * 技术亮点展示：
 * - 符号回归 + RL: Transformer 策略网络 + REINFORCE 算法
 * - DSL 系统: 21 个时序/算术/条件操作符
 * - 情感融合: 支持新闻情感特征增强因子效果
 * - 完整评估: Sortino/Sharpe/IC/Rank IC 等指标
 * - AgenticX 集成: BaseTool 封装，支持 Agent 调用
 */

import React, { useState, useEffect, useCallback } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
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
import {
  Zap, Code, BarChart2, Heart, Bot,
  RefreshCw, ChevronRight, Brain
} from 'lucide-react';
import { useLanguageStore } from '@/store/useLanguageStore';

// ============================================================================
// 国际化文案
// ============================================================================

const i18n = {
  zh: {
    title: 'Alpha因子挖掘',
    subtitle: '',
    tabs: {
      overview: '概览',
      training: '训练',
      evaluate: '评估',
      sentiment: '情感融合',
      agent: 'Agent',
    },
    techBadges: {
      rl: '符号回归 + RL',
      dsl: '21 个 DSL 操作符',
      sentiment: '情感融合',
      metrics: '完整评估体系',
      agent: 'AgenticX 集成',
    },
    dsl: {
      title: 'DSL 操作符系统',
      desc: '21 个可组合操作符，支持算术/时序/条件运算',
    },
    factors: {
      title: '已发现的因子',
      desc: '按 Sortino Ratio 排序的最优因子',
      empty: '暂无已发现的因子',
      emptyHint: '去"训练"标签页启动因子挖掘',
      loading: '加载中...',
    },
    arch: {
      title: '系统架构',
      features: '特征数据',
      featuresDesc: '行情 + 情感',
      generator: 'AlphaGenerator',
      generatorDesc: 'Transformer',
      vm: 'FactorVM',
      vmDesc: 'StackVM 执行',
      evaluator: 'Evaluator',
      evaluatorDesc: '回测评估',
      rl: 'REINFORCE',
      rlDesc: '策略梯度',
    },
    evaluate: {
      expression: '因子表达式',
      placeholder: '点击下方操作符构建表达式，如: ADD(RET, MA5(VOL))',
      button: '评估因子',
      evaluating: '评估中...',
      operators: '操作符',
    },
  },
  en: {
    title: 'Alpha Mining',
    subtitle: '',
    tabs: {
      overview: 'Overview',
      training: 'Training',
      evaluate: 'Evaluate',
      sentiment: 'Sentiment',
      agent: 'Agent',
    },
    techBadges: {
      rl: 'Symbolic Regression + RL',
      dsl: '21 DSL Operators',
      sentiment: 'Sentiment Fusion',
      metrics: 'Full Evaluation',
      agent: 'AgenticX Integration',
    },
    dsl: {
      title: 'DSL Operator System',
      desc: '21 composable operators for arithmetic/timeseries/conditional operations',
    },
    factors: {
      title: 'Discovered Factors',
      desc: 'Top factors ranked by Sortino Ratio',
      empty: 'No factors discovered yet',
      emptyHint: 'Go to "Training" tab to start factor mining',
      loading: 'Loading...',
    },
    arch: {
      title: 'System Architecture',
      features: 'Features',
      featuresDesc: 'Price + Sentiment',
      generator: 'AlphaGenerator',
      generatorDesc: 'Transformer',
      vm: 'FactorVM',
      vmDesc: 'StackVM Executor',
      evaluator: 'Evaluator',
      evaluatorDesc: 'Backtesting',
      rl: 'REINFORCE',
      rlDesc: 'Policy Gradient',
    },
    evaluate: {
      expression: 'Factor Expression',
      placeholder: 'Click operators below to build expression, e.g.: ADD(RET, MA5(VOL))',
      button: 'Evaluate',
      evaluating: 'Evaluating...',
      operators: 'Operators',
    },
  },
};

// ============================================================================
// 主页面组件
// ============================================================================

const AlphaMiningPage: React.FC = () => {
  const { lang } = useLanguageStore();
  const [activeTab, setActiveTab] = useState('overview');
  const [factors, setFactors] = useState<AlphaMiningFactor[]>([]);
  const [isLoadingFactors, setIsLoadingFactors] = useState(true);
  const [evaluateFormula, setEvaluateFormula] = useState('');
  const [evaluateResult, setEvaluateResult] = useState<AlphaMiningMetrics | null>(null);
  const [isEvaluating, setIsEvaluating] = useState(false);

  const t = i18n[lang];

  // 加载已发现的因子
  const loadFactors = useCallback(async () => {
    setIsLoadingFactors(true);
    try {
      const response = await alphaMiningApi.getFactors(20);
      setFactors(response.factors || []);
    } catch (error) {
      console.error('Failed to load factors:', error);
    } finally {
      setIsLoadingFactors(false);
    }
  }, []);

  useEffect(() => {
    loadFactors();
  }, [loadFactors]);

  // 评估因子
  const handleEvaluate = useCallback(async () => {
    if (!evaluateFormula.trim()) return;
    
    setIsEvaluating(true);
    try {
      const response = await alphaMiningApi.evaluate({ formula: evaluateFormula });
      if (response.success && response.metrics) {
        setEvaluateResult(response.metrics);
      }
    } catch (error) {
      console.error('Evaluate error:', error);
    } finally {
      setIsEvaluating(false);
    }
  }, [evaluateFormula]);

  // 插入操作符到表达式
  const handleOperatorClick = (op: string) => {
    setEvaluateFormula(prev => prev ? `${prev} ${op}` : op);
  };

  // 插入特征到表达式
  const handleFeatureClick = (feature: string) => {
    setEvaluateFormula(prev => prev ? `${prev} ${feature}` : feature);
  };

  // 训练完成回调
  const handleTrainingComplete = useCallback((result: { best_score: number; best_formula: string }) => {
    loadFactors(); // 刷新因子列表
    if (result.best_formula) {
      setEvaluateFormula(result.best_formula);
    }
  }, [loadFactors]);

  return (
    <div className="mx-auto min-h-full max-w-[1360px] space-y-6 bg-[var(--fh-bg)] px-6 py-6 text-[var(--fh-text)] sm:px-8">
      {/* Header */}
      <div className="border-b border-[var(--fh-border)] pb-4">
        <h1 className="font-editorial text-xl font-semibold tracking-tight text-[var(--fh-text)]">
          {t.title}
        </h1>
        {t.subtitle && (
          <p className="mt-1 text-xs text-[var(--fh-text-secondary)]">{t.subtitle}</p>
        )}
      </div>

      {/* 主内容区 - Tab 切换 */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
        <TabsList className="grid w-full max-w-xl grid-cols-5">
          <TabsTrigger value="overview" className="gap-1.5 text-xs">
            <Code className="h-3.5 w-3.5" />
            {t.tabs.overview}
          </TabsTrigger>
          <TabsTrigger value="training" className="gap-1.5 text-xs">
            <Zap className="h-3.5 w-3.5" />
            {t.tabs.training}
          </TabsTrigger>
          <TabsTrigger value="evaluate" className="gap-1.5 text-xs">
            <BarChart2 className="h-3.5 w-3.5" />
            {t.tabs.evaluate}
          </TabsTrigger>
          <TabsTrigger value="sentiment" className="gap-1.5 text-xs">
            <Heart className="h-3.5 w-3.5" />
            {t.tabs.sentiment}
          </TabsTrigger>
          <TabsTrigger value="agent" className="gap-1.5 text-xs">
            <Bot className="h-3.5 w-3.5" />
            {t.tabs.agent}
          </TabsTrigger>
        </TabsList>

        {/* 概览 Tab */}
        <TabsContent value="overview" className="space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* DSL 操作符展示 */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Code className="h-4 w-4 text-[var(--fh-accent)]" />
                  {t.dsl.title}
                </CardTitle>
                <CardDescription>{t.dsl.desc}</CardDescription>
              </CardHeader>
              <CardContent>
                <OperatorGrid
                  onOperatorClick={handleOperatorClick}
                  onFeatureClick={handleFeatureClick}
                  compact
                />
              </CardContent>
            </Card>

            {/* 已发现的因子 */}
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <div>
                    <CardTitle className="flex items-center gap-2">
                      <BarChart2 className="h-4 w-4 text-[var(--fh-accent)]" />
                      {t.factors.title}
                    </CardTitle>
                    <CardDescription>{t.factors.desc}</CardDescription>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={loadFactors}
                    className="h-8 border-[var(--fh-border)] bg-[var(--fh-surface)]"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 text-[var(--fh-accent)] ${isLoadingFactors ? 'animate-spin' : ''}`} />
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                {isLoadingFactors ? (
                  <div className="py-10 text-center text-xs text-[var(--fh-text-secondary)]">
                    {t.factors.loading}
                  </div>
                ) : factors.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-[var(--fh-border)] bg-[var(--fh-surface-muted)]/40 py-12 text-center">
                    <BarChart2 className="mx-auto mb-2 h-7 w-7 text-[var(--fh-text-secondary)]/40" />
                    <p className="text-sm font-medium text-[var(--fh-text)]">{t.factors.empty}</p>
                    <p className="mt-1 text-xs text-[var(--fh-text-secondary)]">{t.factors.emptyHint}</p>
                  </div>
                ) : (
                  <div className="max-h-96 space-y-2 overflow-y-auto">
                    {factors.slice(0, 10).map((factor, idx) => (
                      <FactorCard
                        key={idx}
                        factor={factor}
                        rank={idx + 1}
                        onSelect={() => setEvaluateFormula(factor.formula_str)}
                      />
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* 系统架构说明 */}
          <Card>
            <CardContent className="py-6">
              <div className="mb-5 flex items-center justify-between">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--fh-text)]">
                  <Brain className="h-4 w-4 text-[var(--fh-accent)]" />
                  {t.arch.title}
                </h3>
                <span className="font-mono-num text-[11px] uppercase tracking-[0.12em] text-[var(--fh-text-secondary)]">
                  CLOSED-LOOP PIPELINE
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <ArchNode label={t.arch.features} sub={t.arch.featuresDesc} />
                <ChevronRight className="h-4 w-4 text-[var(--fh-text-secondary)]" />
                <ArchNode label={t.arch.generator} sub={t.arch.generatorDesc} highlight />
                <ChevronRight className="h-4 w-4 text-[var(--fh-text-secondary)]" />
                <ArchNode label={t.arch.vm} sub={t.arch.vmDesc} />
                <ChevronRight className="h-4 w-4 text-[var(--fh-text-secondary)]" />
                <ArchNode label={t.arch.evaluator} sub={t.arch.evaluatorDesc} />
                <ChevronRight className="h-4 w-4 text-[var(--fh-text-secondary)]" />
                <ArchNode label={t.arch.rl} sub={t.arch.rlDesc} highlight />
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* 训练 Tab */}
        <TabsContent value="training">
          <TrainingMonitor onTrainingComplete={handleTrainingComplete} />
        </TabsContent>

        {/* 评估 Tab */}
        <TabsContent value="evaluate" className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* 左侧：操作符和输入 */}
            <div className="space-y-4">
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">{t.evaluate.expression}</CardTitle>
                </CardHeader>
                <CardContent>
                  <textarea
                    value={evaluateFormula}
                    onChange={(e) => setEvaluateFormula(e.target.value)}
                    placeholder={t.evaluate.placeholder}
                    className="w-full px-3 py-2 border rounded-md font-mono text-sm h-24"
                  />
                  <Button
                    onClick={handleEvaluate}
                    disabled={isEvaluating || !evaluateFormula.trim()}
                    className="w-full mt-2"
                  >
                    {isEvaluating ? t.evaluate.evaluating : t.evaluate.button}
                  </Button>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">{t.evaluate.operators}</CardTitle>
                </CardHeader>
                <CardContent>
                  <OperatorGrid
                    onOperatorClick={handleOperatorClick}
                    onFeatureClick={handleFeatureClick}
                    compact
                  />
                </CardContent>
              </Card>
            </div>

            {/* 右侧：评估结果 */}
            <div className="lg:col-span-2">
              <MetricsDashboard
                metrics={evaluateResult}
                formula={evaluateFormula}
                loading={isEvaluating}
              />
            </div>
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

// ============================================================================
// 子组件
// ============================================================================

const TechBadge: React.FC<{ icon: React.ReactNode; label: string }> = ({ icon, label }) => (
  <span className="inline-flex items-center gap-1.5 rounded-md border border-[var(--fh-border)] bg-[var(--fh-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--fh-text-secondary)]">
    {icon}
    {label}
  </span>
);

interface FactorCardProps {
  factor: AlphaMiningFactor;
  rank: number;
  onSelect: () => void;
}

const FactorCard: React.FC<FactorCardProps> = ({ factor, rank, onSelect }) => {
  const sortinoStyle =
    factor.sortino > 1
      ? { backgroundColor: 'var(--fh-up-soft)', color: 'var(--fh-up)' }
      : factor.sortino > 0
        ? { backgroundColor: 'var(--fh-accent-soft)', color: 'var(--fh-accent)' }
        : { backgroundColor: 'var(--fh-down-soft)', color: 'var(--fh-down)' };

  return (
    <div
      className="cursor-pointer rounded-lg border border-[var(--fh-border)] bg-[var(--fh-surface-hover)]/60 p-3 transition-colors hover:border-[var(--fh-accent)]"
      onClick={onSelect}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-mono-num text-xs font-medium text-[var(--fh-text-secondary)]">#{rank}</span>
          <code className="font-mono-num truncate text-xs font-medium text-[var(--fh-text)]" title={factor.formula_str}>
            {factor.formula_str}
          </code>
        </div>
        <Badge className="font-mono-num border-transparent text-xs" style={sortinoStyle}>
          {factor.sortino.toFixed(3)}
        </Badge>
      </div>
      {factor.discovered_at && (
        <div className="font-mono-num mt-1 text-[11px] text-[var(--fh-text-secondary)]">
          {new Date(factor.discovered_at).toLocaleString()}
        </div>
      )}
    </div>
  );
};

const ArchNode: React.FC<{ label: string; sub: string; highlight?: boolean }> = ({
  label,
  sub,
  highlight,
}) => (
  <div
    className={`min-w-[132px] rounded-lg border px-4 py-2.5 text-center transition-colors ${
      highlight
        ? 'border-[var(--fh-accent-border)] bg-[var(--fh-accent-soft)]'
        : 'border-[var(--fh-border)] bg-[var(--fh-surface-muted)]/60'
    }`}
  >
    <div className={`font-mono-num text-xs font-semibold ${highlight ? 'text-[var(--fh-accent)]' : 'text-[var(--fh-text)]'}`}>
      {label}
    </div>
    <div className="mt-0.5 text-[11px] text-[var(--fh-text-secondary)]">{sub}</div>
  </div>
);

export default AlphaMiningPage;
