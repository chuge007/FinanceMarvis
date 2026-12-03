/**
 * 今日：唯一的市场指挥屏。
 *
 * 阅读顺序固定：市场状态 → 主线 → 三件事 → 跨资产 → 怎么应对 → 事件 → 持仓影响 → 决策记录。
 * 所有结论都来自事实引擎；没有数据就写「缺」，没有持仓就不生成个人建议。
 */
import { useEffect, useMemo, useState } from 'react';
import { useMarketFacts } from '../../core/market/useMarketFacts';
import { factChange, factValue, type Fact } from '../../core/market/facts';
import {
  buildActions,
  buildEvents,
  buildHoldingInsight,
  buildMainline,
  buildMarketState,
  portfolioRisk,
  type ActionCard,
  type MarketEvent,
  type MarketStateRow,
} from '../../core/market/insights';
import { useAppStore } from '../../stores/useAppStore';
import { usePortfolioStore } from '../../stores/usePortfolioStore';
import { useDecisionStore, type DecisionEntry } from '../../stores/useDecisionStore';
import { useAlertStore } from '../../stores/useAlertStore';
import { useQueryClient } from '@tanstack/react-query';
import { useSnapshot, useHealth, useRefresh } from '../../core/data/hooks';
import { useAiContextStore } from '../../stores/useAiContextStore';
import { resolveSessionMode, SESSION_LABEL, SESSION_NOTE } from '../../core/market/session';
import { buildAssistantBrief } from '../../core/market/summary';
import { EvidenceDrawer } from '../../shared/components/EvidenceDrawer';
import { CrossAssetTable } from '../../shared/components/CrossAssetTable';
import { MarketPanorama } from './MarketPanorama';
import { SessionFocusBar } from './SessionFocusBar';
import { EventBattlePanel } from './EventBattlePanel';
import { PreTradeChecklist } from '../rhythm/components/TodayThree';
import {
  Button,
  Divider,
  Empty,
  Field,
  PageHeader,
  Panel,
  Pill,
  inputCls,
  toneText,
  type Tone,
} from '../../shared/ui';

interface BreadthSnap {
  available?: boolean;
  up?: number;
  down?: number;
  flat?: number;
  total?: number;
  asOf?: string;
  caliber?: string;
}

interface SectorRow {
  name: string;
  changePct: number;
  change5d?: number;
  change20d?: number;
  mainNetInflow: number;
  turnover?: number;
}

interface SectorFlowSnap {
  available?: boolean;
  rows?: SectorRow[];
  asOf?: string;
  caliber?: string;
}

interface OptionsSnap {
  available?: boolean;
  ratios?: Record<string, number>;
  asOf?: string;
}

interface CotSnap {
  available?: boolean;
  markets?: Record<string, { label: string; date: string; netRatio: number; net: number }>;
}

interface CalendarEvent {
  publicDate: string;
  country: string;
  title: string;
  importance: number;
  actual?: string | null;
  forecast?: string | null;
  previous?: string | null;
  unit?: string;
}

interface CalendarSnap {
  available?: boolean;
  events?: CalendarEvent[];
  asOf?: string;
  caliber?: string;
  _fetchedAt?: string;
}

function marketMood(rows: MarketStateRow[]): { text: string; tone: Tone } {
  const good = rows.filter((r) => r.tone === 'good').length;
  const bad = rows.filter((r) => r.tone === 'bad').length;
  if (good > bad + 1) return { text: '偏进攻', tone: 'good' };
  if (bad > good + 1) return { text: '偏防守', tone: 'bad' };
  if (bad > 0 && good > 0) return { text: '分歧', tone: 'warn' };
  return { text: '中性', tone: 'neutral' };
}

export function TodayPage() {
  const navigate = useAppStore((s) => s.navigate);
  const openResearch = useAppStore((s) => s.openResearch);
  const market = useAppStore((s) => s.market);
  const factsState = useMarketFacts();
  const { facts, byId, missing, stale, loading, error, asOf, latestDataDate, fetchedAt } = factsState;

  const positions = usePortfolioStore((s) => s.positions);
  const summary = usePortfolioStore((s) => s.summary);
  const loadPositions = usePortfolioStore((s) => s.loadPositions);
  const decisions = useDecisionStore((s) => s.entries);
  const loadDecisions = useDecisionStore((s) => s.load);
  const addDecision = useDecisionStore((s) => s.add);
  const alerts = useAlertStore((s) => s.alerts);
  const loadAlerts = useAlertStore((s) => s.loadAlerts);
  const refreshTriggers = useAlertStore((s) => s.refreshTriggers);
  const setAiContext = useAiContextStore((s) => s.set);
  const snap = useSnapshot<BreadthSnap | SectorFlowSnap | OptionsSnap | CotSnap | CalendarSnap>([
    'cn:breadth',
    'cn:market-activity',
    'cn:sector-flow',
    'us:options-sentiment',
    'positioning:cot',
    'global:calendar',
  ]);
  const health = useHealth();
  const refresh = useRefresh('snapshots');
  const queryClient = useQueryClient();
  const [refreshing, setRefreshing] = useState(false);

  const [evidence, setEvidence] = useState<Fact | null>(null);
  const [saved, setSaved] = useState<Record<string, 'adopted' | 'ignored'>>({});
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState({
    title: '',
    object: '',
    action: '',
    trigger: '',
    invalidation: '',
    risk: '',
    reviewAt: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10),
  });

  useEffect(() => {
    void loadPositions();
    void loadDecisions();
    void loadAlerts().then(() => refreshTriggers());
  }, [loadPositions, loadDecisions, loadAlerts, refreshTriggers]);

  const breadth = snap.data?.snapshots?.['cn:breadth'] as BreadthSnap | undefined;
  const marketActivity = snap.data?.snapshots?.['cn:market-activity'] as {
    available?: boolean;
    data?: { up?: number | null; down?: number | null };
    asOf?: string;
  } | undefined;
  const sectorFlow = snap.data?.snapshots?.['cn:sector-flow'] as SectorFlowSnap | undefined;
  const options = snap.data?.snapshots?.['us:options-sentiment'] as OptionsSnap | undefined;
  const cot = snap.data?.snapshots?.['positioning:cot'] as CotSnap | undefined;
  const calendar = snap.data?.snapshots?.['global:calendar'] as CalendarSnap | undefined;

  const triggered = alerts.filter((a) => a.enabled && a.triggered).map((a) => `${a.symbol} ${a.condition} ${a.targetValue}`);
  const structure = useMemo(
    () => ({ breadth, sectorFlow, options, cot, alertsTriggered: triggered }),
    [breadth, sectorFlow, options, cot, triggered],
  );
  const risk = useMemo(() => portfolioRisk(positions), [positions]);
  const state = useMemo(() => buildMarketState(byId, structure, positions, risk, market), [byId, structure, positions, risk, market]);
  const mainline = useMemo(() => buildMainline(byId, state, structure, market), [byId, state, structure, market]);
  const events = useMemo(() => buildEvents(byId, structure, market), [byId, structure, market]);
  const actions = useMemo(() => buildActions(byId, state, positions, risk, structure, market), [byId, state, positions, risk, structure, market]);
  const holding = useMemo(() => buildHoldingInsight(positions, risk), [positions, risk]);
  const mood = marketMood(state.rows);
  const mode = resolveSessionMode(market);
  const brief = useMemo(
    () => buildAssistantBrief({
      market,
      mode,
      asOf,
      state,
      mainline,
      events,
      actions,
      positions,
      summary,
      factCount: facts.length,
      missing,
    }),
    [market, mode, asOf, state, mainline, events, actions, positions, summary, facts.length, missing],
  );
  const aiEvidenceIds = useMemo(
    () => [...new Set([
      ...brief.headline.evidenceIds,
      ...brief.important.flatMap((i) => i.evidenceIds),
      ...mainline.evidenceIds,
    ])],
    [brief, mainline.evidenceIds],
  );

  const today = new Date().toISOString().slice(0, 10);
  const todayDecisions = decisions.filter((d) => d.createdAt.slice(0, 10) === today);
  const upcoming = (calendar?.events ?? [])
    .filter((e) => e.importance >= 2)
    .filter((e) => e.publicDate >= today)
    .slice(0, 8);

  useEffect(() => {
    const lines = [
      `市场状态：${state.rows.map((r) => `${r.label} ${r.status}（${r.evidence.map((e) => `${e.label} ${e.value}`).join('，')}）`).join('；')}`,
      `确认度：${state.confirmation}（${state.confirmationReason}）；我的风险：${state.riskLabel}`,
      `主线（${mainline.kind === 'candidate' ? '候选解释' : mainline.kind === 'confirmed' ? '已确认事件' : '原因未明'}）：${mainline.text}`,
      `支持证据：${mainline.supports.join('；') || '无'}；相反证据：${mainline.againsts.join('；') || '无'}`,
      ...events.slice(0, 3).map((e) => `异常：${e.title}｜${e.facts.join('；')}｜催化：${e.catalyst.kind === 'unknown' ? '原因未明' : e.catalyst.text}`),
      ...actions.slice(0, 3).map((a) => `动作参考：${a.title}｜对象 ${a.object}｜依据 ${a.basis.map((b) => `${b.label} ${b.value}${b.asOf ? `（${b.asOf}）` : ''}`).join('，')}｜触发 ${a.trigger}｜失效 ${a.invalidation}`),
      positions.length
        ? `我的持仓：市值 ${summary.totalValue.toFixed(0)}，浮动盈亏 ${summary.totalPnL.toFixed(0)}（${summary.totalPnLPercent.toFixed(2)}%），当日盈亏 ${summary.dayPnL == null ? '不可得' : summary.dayPnL.toFixed(0)}，现金 ${summary.cash.toFixed(0)}；暴露 ${risk.byMarket.map((b) => `${b.key} ${b.weight.toFixed(1)}%`).join('，')}`
        : '未录入持仓：不要生成个人减仓/加仓建议。',
    ];
    setAiContext({ page: 'today', label: '今日指挥屏', asOf: asOf ?? undefined, lines, evidenceIds: aiEvidenceIds });
  }, [state, mainline, events, actions, positions, summary, risk, asOf, setAiContext, aiEvidenceIds]);

  /** 盘中手动刷新：服务端快照重抓 + 前端序列/快照缓存失效。 */
  async function refreshAll() {
    setRefreshing(true);
    try {
      await refresh();
      await snap.refetch();
      await queryClient.invalidateQueries({ queryKey: ['series'] });
      await queryClient.invalidateQueries({ queryKey: ['option-chain'] });
    } finally {
      setRefreshing(false);
    }
  }

  /** 盘中每 60 秒重取快照与序列；非交易时段不轮询，避免无意义请求。 */
  useEffect(() => {
    if (mode !== 'intraday') return;
    const refetchSnap = snap.refetch;
    const timer = window.setInterval(() => {
      void refetchSnap();
      void queryClient.invalidateQueries({ queryKey: ['series'] });
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [mode, snap.refetch, queryClient]);

  /** 数据龄期：用真实数据日期与响应生成时刻，不再拿「今天零点」冒充数据时间。 */
  const dataAge = (() => {
    if (!latestDataDate) return null;
    const stamp = Date.parse(latestDataDate.length === 10 ? `${latestDataDate}T00:00:00` : latestDataDate);
    if (!Number.isFinite(stamp)) return null;
    const minutes = Math.max(0, Math.round((Date.now() - stamp) / 60_000));
    const days = minutes / 1440;
    return {
      minutes,
      days,
      label: days >= 1 ? `${Math.floor(days)} 天 ${minutes % 1440} 分钟` : `${minutes} 分钟`,
      tone: days > 3 ? 'bad' as const : days > 1 ? 'warn' as const : 'good' as const,
    };
  })();
  const snapshotAgeMinutes = (() => {
    if (!fetchedAt) return null;
    const stamp = Date.parse(fetchedAt);
    return Number.isFinite(stamp) ? Math.max(0, Math.round((Date.now() - stamp) / 60_000)) : null;
  })();

  async function recordAction(action: ActionCard, status: 'adopted' | 'ignored') {
    await addDecision({
      title: action.title,
      object: action.object,
      action: action.title,
      kind: 'action',
      ruleId: action.ruleId,
      planId: `plan_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      basis: action.basis,
      trigger: action.trigger,
      invalidation: action.invalidation,
      risk: action.risk,
      impact: action.impact,
      status,
      reviewAt: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10),
    });
    setSaved((prev) => ({ ...prev, [action.id]: status }));
  }

  async function submitManual() {
    if (!form.title.trim()) return;
    await addDecision({
      title: form.title.trim(),
      object: form.object.trim() || '组合',
      action: form.action.trim() || form.title.trim(),
      kind: 'manual',
      basis: state.rows.flatMap((r) => r.evidence.slice(0, 2).map((e) => ({ label: `${r.label} · ${e.label}`, value: e.value }))),
      trigger: form.trigger.trim() || '—',
      invalidation: form.invalidation.trim() || '—',
      risk: form.risk.trim() || '—',
      status: 'pending',
      reviewAt: form.reviewAt,
    });
    setFormOpen(false);
    setForm({ title: '', object: '', action: '', trigger: '', invalidation: '', risk: '', reviewAt: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10) });
  }

  return (
    <div className="space-y-4 p-4">
      <PageHeader
        title="今日 · 市场指挥屏"
        question="先看发生了什么，再看为什么重要，最后决定要不要动。所有数字都带来源与数据日期；缺就是缺。"
        meta={
          <div className="flex flex-wrap items-center gap-2">
            <Pill tone="info">{market === 'CN' ? 'A 股视角' : '美股视角'}</Pill>
            <Pill tone="neutral" title={SESSION_NOTE[mode]}>{SESSION_LABEL[mode]} · 市场时区</Pill>
            <Pill tone={error ? 'bad' : loading ? 'warn' : 'good'}>
              {error ? '数据服务异常' : loading ? '加载中' : `数据 ${asOf ?? '—'}`}
            </Pill>
            {dataAge != null && (
              <Pill
                tone={dataAge.tone}
                title="按最新序列的真实数据日期计算；日线/宏观序列不能用于盘中实时决策"
              >
                数据日期 {latestDataDate} · 龄期 {dataAge.label}
              </Pill>
            )}
            {snapshotAgeMinutes != null && (
              <Pill
                tone={snapshotAgeMinutes > 5 ? 'bad' : snapshotAgeMinutes > 2 ? 'warn' : 'good'}
                title="快照响应生成时刻距现在；超过 5 分钟请点「刷新数据」"
              >
                快照龄期 {snapshotAgeMinutes} 分钟
              </Pill>
            )}
            <Button onClick={() => void refreshAll()} disabled={refreshing} title="重抓快照并失效本地缓存">
              {refreshing ? '刷新中…' : '刷新数据'}
            </Button>
          </div>
        }
      />

      <SessionFocusBar mode={brief.mode} sessionFocus={brief.sessionFocus} />

      {/* 助理摘要：先给结论，再给证据与动作入口 */}
      <Panel bodyClassName="p-4" className="border-[#4078ff]/30 bg-[linear-gradient(135deg,rgba(64,120,255,0.08),rgba(15,17,24,1)_45%)]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[0.8125rem] font-semibold text-[#8fb0ff]">今日助理</span>
            <Pill tone={brief.headline.kind === 'confirmed' ? 'good' : brief.headline.kind === 'candidate' ? 'warn' : 'missing'}>
              {brief.headline.kind === 'confirmed' ? '已确认事件' : brief.headline.kind === 'candidate' ? '候选解释' : '原因未明'}
            </Pill>
            <Pill tone="neutral" title={SESSION_NOTE[brief.mode]}>{SESSION_LABEL[brief.mode]}</Pill>
            <Pill tone={brief.missing.length ? 'warn' : 'good'}>
              覆盖 {brief.coverage.available}/{brief.coverage.required}
            </Pill>
          </div>
          <span className="text-[0.75rem] text-[#7b8192]">数据时点 {brief.asOf ?? '—'} · 最多三件事、三个动作</span>
        </div>

        <p className="mt-2 text-[1.0625rem] leading-relaxed text-[#e4e8f0]">{brief.headline.text}</p>

        <div className="mt-3 grid gap-3 lg:grid-cols-3">
          <div className="rounded border border-[#1a1d26] bg-[#0b0d13] p-3">
            <div className="text-[0.75rem] text-[#8b91a1]">今天重要的事</div>
            {brief.important.length ? (
              <ul className="mt-1 space-y-1">
                {brief.important.map((item) => (
                  <li key={item.title} className="text-[0.8125rem] leading-relaxed text-[#c4c9d6]">
                    · {item.title}
                    <span className="block text-[0.75rem] text-[#6b7180]">{item.impact}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-[0.8125rem] text-[#6b7180]">没有达到异常阈值的重要事项。</p>
            )}
          </div>

          <div className="rounded border border-[#1a1d26] bg-[#0b0d13] p-3">
            <div className="text-[0.75rem] text-[#8b91a1]">与我有关</div>
            <div className="mt-1 space-y-1">
              {brief.portfolioImpacts.map((item) => (
                <p key={item.title} className="text-[0.8125rem] leading-relaxed text-[#c4c9d6]">
                  · {item.title}
                  <span className="block text-[0.75rem] text-[#6b7180]">{item.detail}</span>
                </p>
              ))}
            </div>
          </div>

          <div className="rounded border border-[#1a1d26] bg-[#0b0d13] p-3">
            <div className="text-[0.75rem] text-[#8b91a1]">怎么应对</div>
            <ul className="mt-1 space-y-1">
              {brief.actions.map((a) => (
                <li key={a.id} className="text-[0.8125rem] leading-relaxed text-[#c4c9d6]">
                  · {a.title}
                  <span className="block text-[0.75rem] text-[#6b7180]">对象：{a.object}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button tone="primary" onClick={() => openResearch(brief.headline.evidenceIds)} disabled={!brief.headline.evidenceIds.length}>
            查看主线证据
          </Button>
          <Button onClick={() => document.getElementById('today-actions')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
            查看动作
          </Button>
          <Button tone="ghost" onClick={() => setFormOpen(true)}>记录判断</Button>
          {brief.missing.length > 0 && (
            <span className="text-[0.75rem] text-[#f7b267]">缺 {brief.missing.length} 项：{brief.missing.slice(0, 3).join('；')}</span>
          )}
        </div>
      </Panel>

      {/* 市场状态：四行事实，不给孤立分数 */}
      <Panel bodyClassName="p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[0.8125rem] text-[#8b91a1]">市场状态</span>
            <Pill tone={mood.tone}>{mood.text}</Pill>
            <span className="text-[0.8125rem] text-[#8b91a1]">确认度</span>
            <Pill tone={state.confirmation === '高' ? 'good' : state.confirmation === '中' ? 'warn' : 'neutral'}>
              {state.confirmation} · {state.confirmationReason}
            </Pill>
            <span className="text-[0.8125rem] text-[#8b91a1]">我的风险</span>
            <Pill tone={state.riskTone}>{state.riskLabel}</Pill>
          </div>
          <span className="text-[0.75rem] text-[#7b8192]">
            数据时点 {asOf ?? '—'} · 事实 {facts.length} 项 · 缺 {missing.length} · 陈旧 {stale.length}
          </span>
        </div>

        <div className="mt-3 grid gap-2 md:grid-cols-2 xl:grid-cols-4">
          {state.rows.map((row) => (
            <div
              key={row.key}
              className={`rounded border border-[#1a1d26] border-l-2 bg-[#0b0d13] p-3 ${
                row.tone === 'good' ? 'border-l-[#0ca678]' : row.tone === 'bad' ? 'border-l-[#e5484d]' : row.tone === 'warn' ? 'border-l-[#f59e4b]' : 'border-l-[#3a4254]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[0.8125rem] text-[#aeb4c2]">{row.label}</span>
                <Pill tone={row.tone}>{row.status}</Pill>
              </div>
              <div className="mt-2 space-y-1">
                {row.evidence.map((e) => (
                  <div key={`${row.key}-${e.label}`} className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-[0.75rem] text-[#7b8192]" title={e.label}>{e.label}</span>
                    <span className={`shrink-0 font-mono text-[0.75rem] ${toneText(e.tone ?? 'neutral')}`}>{e.value}</span>
                  </div>
                ))}
              </div>
              <p className="mt-2 text-[0.75rem] leading-relaxed text-[#6b7180]">{row.note}</p>
            </div>
          ))}
        </div>
      </Panel>

      {/* 五组事实读数：按操盘手提问顺序组织，不按数据源 */}
      <Panel
        title="五组事实读数"
        subtitle="资金价格 → 流动性与信用 → 风险定价 → 资金与仓位 → 市场结构。每项都能点开看历史与口径。"
      >
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
          <ReadingCard
            title="资金价格"
            rows={[
              { fact: byId['fred:DFII10'], label: '10Y 实际利率' },
              { fact: byId['fred:DGS10'], label: '10Y 名义' },
              { fact: byId['derived:2s10s'], label: '2s10s' },
              { fact: byId['yahoo:DX-Y.NYB'], label: '美元指数' },
            ]}
            onEvidence={setEvidence}
          />
          <ReadingCard
            title="流动性与信用"
            rows={[
              { fact: byId['fred:RRPONTSYD'], label: '隔夜逆回购' },
              { fact: byId['fred:WALCL'], label: '美联储总资产' },
              { fact: byId['fred:NFCI'], label: '金融条件' },
              { fact: byId['fred:BAMLH0A0HYM2'], label: 'HY OAS' },
            ]}
            onEvidence={setEvidence}
          />
          <ReadingCard
            title="风险定价"
            rows={[
              { fact: byId['fred:VIXCLS'], label: 'VIX' },
              { fact: byId['yahoo:^VIX3M'], label: 'VIX3M' },
              { fact: byId['yahoo:^SKEW'], label: 'SKEW' },
              { fact: byId['yahoo:GC=F'], label: '黄金' },
            ]}
            onEvidence={setEvidence}
          />
          <ReadingCard
            title="资金与仓位"
            rows={[
              { label: '指数 P/C', value: options?.ratios?.['Index P/C']?.toFixed(2) ?? '缺', date: options?.asOf },
              { label: '标普 COT 净持仓', value: cot?.markets?.spx ? `${(cot.markets.spx.netRatio * 100).toFixed(1)}%` : '缺', date: cot?.markets?.spx?.date },
              {
                label: '板块主力净流入',
                value: sectorFlow?.rows?.length ? `${sectorFlow.rows.reduce((s, r) => s + (r.mainNetInflow ?? 0), 0).toFixed(1)} 亿` : '缺',
                date: sectorFlow?.asOf,
              },
            ]}
            onEvidence={setEvidence}
          />
          <ReadingCard
            title="市场结构"
            rows={
              market === 'CN'
                ? [
                    { fact: byId['yahoo:^GSPC'], label: '标普 500' },
                    { fact: byId['cn:index:sh000300'], label: '沪深 300' },
                    { label: 'A股行业宽度', value: breadth?.up != null ? `${breadth.up} 涨 / ${breadth.down ?? 0} 跌` : '缺', date: breadth?.asOf },
                    { label: 'A股全市场涨跌', value: marketActivity?.available && marketActivity.data?.up != null ? `${marketActivity.data.up} 涨 / ${marketActivity.data.down ?? 0} 跌` : '未取到', date: marketActivity?.asOf },
                  ]
                : [
                    { fact: byId['yahoo:^GSPC'], label: '标普 500' },
                    { fact: byId['yahoo:^RUT'], label: '罗素 2000' },
                    { fact: byId['yahoo:RSP'], label: '标普等权 RSP（宽度代理）' },
                  ]
            }
            onEvidence={setEvidence}
          />
        </div>
      </Panel>

      {/* 市场全景：真实数据驱动，替代原先的演示式卡片 */}
      <MarketPanorama />

      {/* 主线 */}
      <Panel bodyClassName="p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[1rem] font-semibold text-[#e4e8f0]">今天的主线</h2>
              <Pill tone={mainline.kind === 'candidate' ? 'warn' : mainline.kind === 'confirmed' ? 'good' : 'missing'}>
                {mainline.kind === 'candidate' ? '候选解释' : mainline.kind === 'confirmed' ? '已确认事件' : '原因未明'}
              </Pill>
            </div>
            <p className="mt-2 text-[1.0625rem] leading-relaxed text-[#d8dce6]">{mainline.text}</p>
          </div>
          <Button tone="primary" onClick={() => openResearch(mainline.evidenceIds)}>在研究中验证</Button>
        </div>

        <div className="mt-3 grid gap-3 md:grid-cols-2">
          <div className="rounded border border-[#1a1d26] bg-[#0b0d13] p-3">
            <div className="text-[0.75rem] text-[#3dd9a4]">支持证据</div>
            {mainline.supports.length ? (
              <ul className="mt-1 space-y-1">
                {mainline.supports.map((s) => (
                  <li key={s} className="text-[0.8125rem] leading-relaxed text-[#aeb4c2]">· {s}</li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-[0.8125rem] text-[#6b7180]">暂无可列出的支持证据。</p>
            )}
          </div>
          <div className="rounded border border-[#1a1d26] bg-[#0b0d13] p-3">
            <div className="text-[0.75rem] text-[#f7b267]">反对 / 相反证据</div>
            {mainline.againsts.length ? (
              <ul className="mt-1 space-y-1">
                {mainline.againsts.map((s) => (
                  <li key={s} className="text-[0.8125rem] leading-relaxed text-[#aeb4c2]">· {s}</li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-[0.8125rem] text-[#6b7180]">没有自动识别的相反证据；仍需人工检查事件与口径。</p>
            )}
          </div>
        </div>
      </Panel>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,2.15fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-4">
          <Panel
            title="今天发生了什么"
            subtitle="默认三张，按异常程度与资产重要性排序；每张都标出「已确认事件 / 候选解释 / 原因未明」。"
            actions={<span className="text-[0.75rem] text-[#7b8192]">共识别 {events.length} 条</span>}
          >
            {events.length === 0 ? (
              <Empty>没有达到异常阈值的变化。这不是「没有风险」，只表示今天没有可量化的跨资产异常。</Empty>
            ) : (
              <div className="space-y-3">
                {events.slice(0, 3).map((event) => (
                  <EventCard
                    key={event.id}
                    event={event}
                    onEvidence={(id) => setEvidence(byId[id] ?? null)}
                    onResearch={() => openResearch(event.evidenceIds, '1y')}
                    onWatch={() => navigate({ page: 'market', marketView: 'watchlist' })}
                    onAction={() => document.getElementById('today-actions')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                  />
                ))}
                {events.length > 3 && (
                  <div className="text-[0.75rem] text-[#7b8192]">
                    另有 {events.length - 3} 条异常未展开；到「市场 → 跨资产」按异常排序查看。
                  </div>
                )}
              </div>
            )}
          </Panel>

          <Panel
            title="钱往哪里走"
            subtitle="跨资产同表比较。默认按异常程度排序；点名称看证据，点「研究」把序列放进同一张图。"
            actions={<Button tone="ghost" onClick={() => navigate({ page: 'market', marketView: 'cross' })}>打开完整市场页</Button>}
          >
            {loading ? (
              <Empty>正在读取本地历史库…</Empty>
            ) : (
              <CrossAssetTable
                facts={facts}
                onEvidence={setEvidence}
                onResearch={(id) => openResearch([id])}
                onInstrument={(id) => navigate({ page: 'market', symbol: id })}
              />
            )}
          </Panel>
        </div>

        <div className="min-w-0 space-y-4">
          <Panel
            title="我怎么应对"
            subtitle="风险优先，其次组合，最后机会；最多三条。没有阈值触发时，「今日无需操作」也是结论。"
            className="scroll-mt-20"
            actions={<span id="today-actions" className="text-[0.75rem] text-[#7b8192]" />}
          >
            <div className="space-y-3">
              {actions.map((action) => (
                <ActionCardView
                  key={action.id}
                  action={action}
                  saved={saved[action.id]}
                  onAdopt={() => recordAction(action, 'adopted')}
                  onIgnore={() => recordAction(action, 'ignored')}
                />
              ))}
            </div>
          </Panel>

          <Panel title="下单前 6 问" subtitle="新增加敞口前逐项确认；勾选按日期存本机，未完成前不建议下单。">
            <PreTradeChecklist defaultOpen />
          </Panel>

          <Panel title="今日关键事件" subtitle="按重要性筛选；已公布显示实际值，未公布只列预期与前值。">
            {upcoming.length === 0 ? (
              <Empty>未来 7 天没有重要性 ≥2 的日历事件，或日历数据不可得。</Empty>
            ) : (
              <div className="space-y-2">
                {upcoming.map((e, idx) => (
                  <div key={`${e.publicDate}-${e.title}-${idx}`} className="rounded border border-[#1a1d26] bg-[#0b0d13] px-3 py-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[0.75rem] text-[#8fb0ff]">{e.publicDate}</span>
                      <span className="text-[0.75rem] text-[#7b8192]">{e.country}</span>
                      <Pill tone={e.importance >= 3 ? 'bad' : 'warn'}>重要性 {e.importance}</Pill>
                    </div>
                    <div className="mt-1 text-[0.8125rem] leading-relaxed text-[#d8dce6]">{e.title}</div>
                    <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[0.75rem] text-[#8b91a1]">
                      <span>实际 {e.actual || '—'}{e.unit || ''}</span>
                      <span>预期 {e.forecast || '—'}{e.unit || ''}</span>
                      <span>前值 {e.previous || '—'}{e.unit || ''}</span>
                    </div>
                  </div>
                ))}
                <p className="text-[0.75rem] text-[#6b7180]">
                  来源 global:calendar · 数据日期 {calendar?.asOf ?? calendar?._fetchedAt?.slice(0, 10) ?? '—'}；事件只说明时间，不自动解释价格。
                  发布时刻与时区未由上游提供，以下均为按日期显示的预约时点；{mode === 'weekend' ? '当前为周末休市。' : '交易时段仅按周末近似，交易所节假日日历未接入。'}
                </p>
                {calendar?.caliber && <p className="text-[0.75rem] text-[#6b7180]">口径：{calendar.caliber}</p>}
              </div>
            )}
          </Panel>

          <EventBattlePanel
            events={upcoming}
            positions={positions}
            watch={alerts.map((a) => ({ symbol: a.symbol, name: a.name }))}
            asOf={calendar?.asOf ?? calendar?._fetchedAt ?? null}
          />

          <Panel title="数据状态" subtitle="缺数据、陈旧与来源失败分开标注，不把数据故障当市场信号。">
            <div className="space-y-2 text-[0.8125rem]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#8b91a1]">历史库</span>
                <span className="font-mono text-[#d8dce6]">
                  {health.data?.db.driver ?? '—'} · {health.data?.db.seriesCount ?? 0} 序列 · {health.data?.db.pointCount ?? 0} 点
                </span>
              </div>
              {missing.length > 0 ? (
                <div>
                  <div className="text-[#f7b267]">缺失 {missing.length} 项</div>
                  <p className="mt-1 break-all text-[0.75rem] leading-relaxed text-[#8b91a1]">{missing.slice(0, 8).join('、')}{missing.length > 8 ? '…' : ''}</p>
                </div>
              ) : (
                <div className="text-[#3dd9a4]">本页事实无缺失。</div>
              )}
              {stale.length > 0 && (
                <div>
                  <div className="text-[#f7b267]">陈旧 {stale.length} 项</div>
                  <p className="mt-1 break-all text-[0.75rem] leading-relaxed text-[#8b91a1]">{stale.slice(0, 8).join('、')}{stale.length > 8 ? '…' : ''}</p>
                </div>
              )}
              <Divider />
              <Button tone="ghost" onClick={() => navigate({ page: 'data', dataTab: 'health' })}>查看数据源健康与抓取状态</Button>
            </div>
          </Panel>
        </div>
      </div>

      {/* 与我有什么关系 */}
      <Panel
        title="与我有什么关系"
        subtitle="只显示能算出来的：持仓浮盈亏贡献、暴露与集中度、数据缺口。浮盈亏不是当日收益。"
        actions={<Button tone="ghost" onClick={() => navigate({ page: 'portfolio', portfolioTab: 'positions' })}>管理持仓</Button>}
      >
        {!holding.hasPositions ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded border border-dashed border-[#2a3040] px-4 py-6">
            <div>
              <div className="text-[0.9375rem] text-[#d8dce6]">录入持仓后可查看个人影响</div>
              <p className="mt-1 text-[0.8125rem] text-[#8b91a1]">没有真实持仓时，本页不会用虚拟资金或虚拟持仓生成建议。</p>
            </div>
            <Button tone="primary" onClick={() => navigate({ page: 'portfolio', portfolioTab: 'positions' })}>去录入持仓</Button>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
              <SummaryCard label="持仓市值" value={summary.totalValue.toLocaleString('en-US', { maximumFractionDigits: 0 })} note={`${positions.length} 条持仓`} />
              <SummaryCard
                label="浮动盈亏"
                value={`${summary.totalPnL >= 0 ? '+' : ''}${summary.totalPnL.toLocaleString('en-US', { maximumFractionDigits: 0 })}`}
                note={`${summary.totalPnLPercent >= 0 ? '+' : ''}${summary.totalPnLPercent.toFixed(2)}% · 相对成本`}
                tone={summary.totalPnL >= 0 ? 'good' : 'bad'}
              />
              <SummaryCard
                label="当日盈亏"
                value={summary.dayPnL == null ? '不可得' : `${summary.dayPnL >= 0 ? '+' : ''}${summary.dayPnL.toLocaleString('en-US', { maximumFractionDigits: 0 })}`}
                note={summary.dayPnL == null ? (summary.dayPnLUnavailableReason ?? '缺上一收盘') : '真实行情驱动'}
                tone={summary.dayPnL == null ? 'warn' : summary.dayPnL >= 0 ? 'good' : 'bad'}
              />
              <SummaryCard label="现金" value={summary.cash.toLocaleString('en-US', { maximumFractionDigits: 0 })} note="手工录入；未录入为 0" />
              <SummaryCard label="总资产" value={summary.totalAssets.toLocaleString('en-US', { maximumFractionDigits: 0 })} note="持仓市值 + 现金" />
            </div>

            <div className="grid gap-3 lg:grid-cols-[1.2fr_1fr]">
              <div className="rounded border border-[#1a1d26] bg-[#0b0d13] p-3">
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="text-[0.875rem] font-semibold text-[#d8dce6]">浮盈亏贡献（不是当日收益）</h3>
                  <span className="text-[0.75rem] text-[#7b8192]">按当前价 − 成本</span>
                </div>
                <div className="space-y-1">
                  {holding.contributors.map((p) => (
                    <div key={p.id} className="flex items-center justify-between gap-2 border-b border-[#151823] py-1.5 last:border-0">
                      <div className="min-w-0">
                        <div className="truncate text-[0.8125rem] text-[#d8dce6]">{p.name} <span className="font-mono text-[0.75rem] text-[#6b7180]">{p.symbol}</span></div>
                        <div className="text-[0.75rem] text-[#7b8192]">权重 {p.weight.toFixed(1)}% · 数据日期 {p.asOf ?? '—'}</div>
                      </div>
                      <div className="text-right">
                        <div className={`font-mono text-[0.8125rem] ${p.pnl >= 0 ? 'text-[#ff7b80]' : 'text-[#3dd9a4]'}`}>
                          {p.pnl >= 0 ? '+' : ''}{p.pnl.toLocaleString('en-US', { maximumFractionDigits: 0 })}
                        </div>
                        <div className="font-mono text-[0.75rem] text-[#8b91a1]">{p.pnlPercent >= 0 ? '+' : ''}{p.pnlPercent.toFixed(2)}%</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded border border-[#1a1d26] bg-[#0b0d13] p-3">
                <h3 className="mb-2 text-[0.875rem] font-semibold text-[#d8dce6]">暴露与集中度</h3>
                <div className="space-y-1">
                  {risk.byMarket.map((b) => (
                    <ExposureBar key={b.key} label={{ CN: 'A 股', US: '美股', HK: '港股', CRYPTO: '加密', OTHER: '其他' }[b.key] ?? b.key} weight={b.weight} />
                  ))}
                </div>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[0.75rem] text-[#8b91a1]">
                  <span>最大单一 {risk.maxWeight.toFixed(1)}%（阈值 35%）</span>
                  <span>有效持仓 {risk.effectiveN.toFixed(1)}</span>
                  <span>HHI {risk.hhi.toFixed(3)}</span>
                </div>
                {holding.dataIssues.length > 0 && (
                  <ul className="mt-2 space-y-1">
                    {holding.dataIssues.map((issue) => (
                      <li key={issue} className="text-[0.75rem] text-[#f7b267]">· {issue}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        )}
      </Panel>

      {/* 决策记录 */}
      <Panel
        title="今日决策记录"
        subtitle="判断、动作、失效条件与复查日期一起保存；到期在「组合 → 复盘」处理。"
        actions={<Button onClick={() => setFormOpen((v) => !v)}>{formOpen ? '收起' : '记录一条判断'}</Button>}
      >
        {formOpen && (
          <div className="mb-4 rounded border border-[#2a3040] bg-[#0b0d13] p-3">
            <div className="grid gap-2 md:grid-cols-2">
              <Field label="判断 / 标题"><input className={inputCls} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="例如：信用利差走阔但 VIX 未跟随，先不追高" /></Field>
              <Field label="对象"><input className={inputCls} value={form.object} onChange={(e) => setForm({ ...form, object: e.target.value })} placeholder="组合 / 某标的 / 观察列表" /></Field>
              <Field label="动作"><input className={inputCls} value={form.action} onChange={(e) => setForm({ ...form, action: e.target.value })} placeholder="保持不动 / 观察 / 降低某暴露" /></Field>
              <Field label="复查日期"><input type="date" className={inputCls} value={form.reviewAt} onChange={(e) => setForm({ ...form, reviewAt: e.target.value })} /></Field>
              <Field label="触发条件"><input className={inputCls} value={form.trigger} onChange={(e) => setForm({ ...form, trigger: e.target.value })} placeholder="哪些数据达到什么阈值" /></Field>
              <Field label="失效条件"><input className={inputCls} value={form.invalidation} onChange={(e) => setForm({ ...form, invalidation: e.target.value })} placeholder="哪些变化说明判断不再成立" /></Field>
            </div>
            <Field label="风险 / 相反证据" className="mt-2"><input className={inputCls} value={form.risk} onChange={(e) => setForm({ ...form, risk: e.target.value })} placeholder="数据缺口、相反证据、事件风险" /></Field>
            <div className="mt-2 flex items-center gap-2">
              <Button tone="primary" onClick={() => void submitManual()} disabled={!form.title.trim()}>保存到决策日志</Button>
              <span className="text-[0.75rem] text-[#7b8192]">会自动带上当前四行状态里的证据快照。</span>
            </div>
          </div>
        )}

        {todayDecisions.length === 0 ? (
          <Empty>今天还没有记录。可以先把「观察到什么、为什么不动作」写下来，复盘时才有依据。</Empty>
        ) : (
          <div className="space-y-2">
            {todayDecisions.map((d) => (
              <DecisionRow key={d.id} entry={d} />
            ))}
          </div>
        )}
      </Panel>

      <EvidenceDrawer
        fact={evidence}
        onClose={() => setEvidence(null)}
        onResearch={(id) => { setEvidence(null); openResearch([id]); }}
        onInstrument={(id) => { setEvidence(null); navigate({ page: 'market', symbol: id }); }}
      />
    </div>
  );
}

function ReadingCard({
  title,
  rows,
  onEvidence,
}: {
  title: string;
  rows: Array<{ fact?: Fact; label: string; value?: string; date?: string }>;
  onEvidence: (fact: Fact) => void;
}) {
  return (
    <div className="rounded border border-[#1a1d26] bg-[#0b0d13] p-3">
      <div className="border-b border-[#1a1d26] pb-1 text-[0.75rem] text-[#8fb0ff]">{title}</div>
      <div className="mt-1 space-y-1">
        {rows.map((row) => {
          const fact = row.fact;
          const value = fact ? factValue(fact) : row.value ?? '缺';
          const date = fact?.latestDate ?? row.date;
          const tone = fact ? (fact.status === 'missing' ? 'missing' : fact.status === 'stale' ? 'warn' : 'neutral') : value === '缺' ? 'missing' : 'neutral';
          return (
            <button
              key={row.label}
              type="button"
              onClick={() => fact && onEvidence(fact)}
              disabled={!fact}
              className="block w-full rounded px-1 py-1 text-left transition-colors enabled:hover:bg-[rgba(64,120,255,0.06)] disabled:cursor-default"
              title={fact ? `${fact.def.label} · 点击查看证据` : row.label}
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="truncate text-[0.75rem] text-[#8b91a1]">{row.label}</span>
                <span className={`shrink-0 font-mono text-[0.8125rem] ${toneText(tone)}`}>{value}</span>
              </div>
              <div className="flex items-baseline justify-between gap-2 text-[0.75rem] text-[#6b7180]">
                <span>{date ?? '—'}</span>
                {fact && <span>{factChange(fact, 'd1')}</span>}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function SummaryCard({ label, value, note, tone = 'neutral' }: { label: string; value: string; note: string; tone?: Tone }) {
  return (
    <div className="rounded border border-[#1a1d26] bg-[#0b0d13] p-3">
      <div className="text-[0.75rem] text-[#7b8192]">{label}</div>
      <div className={`mt-1 font-mono text-[1.125rem] font-semibold ${toneText(tone)}`}>{value}</div>
      <div className="mt-0.5 text-[0.75rem] text-[#6b7180]">{note}</div>
    </div>
  );
}

function ExposureBar({ label, weight }: { label: string; weight: number }) {
  return (
    <div>
      <div className="flex items-center justify-between text-[0.75rem]">
        <span className="text-[#aeb4c2]">{label}</span>
        <span className="font-mono text-[#d8dce6]">{weight.toFixed(1)}%</span>
      </div>
      <div className="mt-0.5 h-1.5 overflow-hidden rounded bg-[#151823]">
        <div className="h-full rounded bg-[#4078ff]" style={{ width: `${Math.min(100, weight)}%` }} />
      </div>
    </div>
  );
}

function EventCard({
  event,
  onEvidence,
  onResearch,
  onWatch,
  onAction,
}: {
  event: MarketEvent;
  onEvidence: (id: string) => void;
  onResearch: () => void;
  onWatch: () => void;
  onAction: () => void;
}) {
  return (
    <article className="rounded border border-[#1a1d26] bg-[#0b0d13] p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="min-w-0 flex-1 text-[0.9375rem] font-semibold leading-snug text-[#e4e8f0]">{event.title}</h3>
        <Pill tone={event.severity >= 85 ? 'bad' : 'warn'}>严重度 {event.severity}</Pill>
      </div>

      <div className="mt-2 space-y-1">
        {event.facts.map((f) => (
          <p key={f} className="text-[0.8125rem] leading-relaxed text-[#aeb4c2]">{f}</p>
        ))}
      </div>

      <div className="mt-2 rounded border border-[#1a1d26] bg-[#0f1118] px-2.5 py-2">
        <span className="text-[0.75rem] text-[#7b8192]">催化：</span>
        <span className={`text-[0.75rem] ${event.catalyst.kind === 'confirmed' ? 'text-[#3dd9a4]' : event.catalyst.kind === 'candidate' ? 'text-[#f7b267]' : 'text-[#8b91a1]'}`}>
          {event.catalyst.kind === 'confirmed' ? '已确认事件' : event.catalyst.kind === 'candidate' ? '候选解释' : '原因未明'}
        </span>
        <span className="ml-1 text-[0.8125rem] leading-relaxed text-[#aeb4c2]">{event.catalyst.text}</span>
      </div>

      <div className="mt-2 grid gap-1 sm:grid-cols-2">
        {event.verification.map((v) => (
          <div key={v.label} className="flex items-baseline justify-between gap-2 border-b border-[#151823] py-1 last:border-0">
            <span className="text-[0.75rem] text-[#7b8192]">{v.label}</span>
            <span className={`text-[0.75rem] ${v.verdict === 'support' ? 'text-[#3dd9a4]' : v.verdict === 'against' ? 'text-[#ff7b80]' : 'text-[#8b91a1]'}`}>
              {v.verdict === 'support' ? '支持' : v.verdict === 'against' ? '反对' : '中性'} · {v.detail}
            </span>
          </div>
        ))}
      </div>

      <p className="mt-2 text-[0.75rem] leading-relaxed text-[#8b91a1]">影响：{event.impact}</p>

      <div className="mt-2 flex flex-wrap gap-2">
        <Button tone="primary" onClick={onResearch}>查看叠加证据</Button>
        <Button onClick={onWatch}>去观察列表</Button>
        <Button tone="ghost" onClick={onAction}>查看应对</Button>
      </div>

      <div className="mt-2 flex flex-wrap gap-1">
        {event.evidenceIds.map((id) => (
          <button
            key={id}
            type="button"
            onClick={() => onEvidence(id)}
            className="rounded border border-[#2a3040] px-1.5 py-0.5 font-mono text-[0.75rem] text-[#8fb0ff] hover:border-[#4078ff]"
            title="查看该序列证据"
          >
            {id}
          </button>
        ))}
      </div>
    </article>
  );
}

function ActionCardView({
  action,
  saved,
  onAdopt,
  onIgnore,
}: {
  action: ActionCard;
  saved?: 'adopted' | 'ignored';
  onAdopt: () => void;
  onIgnore: () => void;
}) {
  const tone: Tone = action.severity === 'high' ? 'bad' : action.severity === 'medium' ? 'warn' : 'neutral';
  return (
    <article className={`rounded border border-[#1a1d26] border-l-2 bg-[#0b0d13] p-3 ${
      action.type === 'risk' ? 'border-l-[#e5484d]' : action.type === 'portfolio' ? 'border-l-[#f59e4b]' : 'border-l-[#3a4254]'
    }`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="min-w-0 flex-1 text-[0.9375rem] font-semibold leading-snug text-[#e4e8f0]">{action.title}</h3>
        <Pill tone={tone}>{action.type === 'risk' ? '风险处理' : action.type === 'portfolio' ? '组合处理' : action.type === 'hold' ? '保持不动' : '条件观察'}</Pill>
      </div>
      <p className="mt-1 text-[0.75rem] text-[#8fb0ff]">对象：{action.object}</p>
      <p className="mt-1 text-[0.8125rem] leading-relaxed text-[#aeb4c2]">{action.rationale}</p>

      <div className="mt-2 space-y-1">
        {action.basis.slice(0, 6).map((b, i) => (
          <div key={`${b.label}-${i}`} className="flex items-baseline justify-between gap-2 border-b border-[#151823] py-1 last:border-0">
            <span className="text-[0.75rem] text-[#7b8192]">{b.label}</span>
            <span className="text-right font-mono text-[0.75rem] text-[#d8dce6]">{b.value}</span>
          </div>
        ))}
      </div>

      <div className="mt-2 space-y-1 text-[0.75rem] leading-relaxed text-[#8b91a1]">
        <p><span className="text-[#7b8192]">触发：</span>{action.trigger}</p>
        <p><span className="text-[#7b8192]">失效：</span>{action.invalidation}</p>
        <p><span className="text-[#7b8192]">风险：</span>{action.risk}</p>
        <p><span className="text-[#7b8192]">影响：</span>{action.impact}</p>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button tone="primary" onClick={onAdopt} disabled={Boolean(saved)}>{saved === 'adopted' ? '已记录采用' : '记录采用'}</Button>
        <Button onClick={onIgnore} disabled={Boolean(saved)}>{saved === 'ignored' ? '已记录忽略' : '忽略'}</Button>
        {saved && <span className="text-[0.75rem] text-[#3dd9a4]">已写入决策日志，可在「组合 → 复盘」查看。</span>}
      </div>
    </article>
  );
}

function DecisionRow({ entry }: { entry: DecisionEntry }) {
  return (
    <div className="rounded border border-[#1a1d26] bg-[#0b0d13] px-3 py-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[0.875rem] text-[#d8dce6]">{entry.title}</span>
        <div className="flex items-center gap-2">
          <Pill tone={entry.status === 'adopted' ? 'good' : entry.status === 'ignored' ? 'neutral' : entry.status === 'done' ? 'info' : 'warn'}>
            {entry.status === 'adopted' ? '已采用' : entry.status === 'ignored' ? '已忽略' : entry.status === 'done' ? '已复盘' : '待处理'}
          </Pill>
          <span className="text-[0.75rem] text-[#7b8192]">复查 {entry.reviewAt}</span>
        </div>
      </div>
      <div className="mt-1 text-[0.75rem] text-[#8b91a1]">对象 {entry.object} · 动作 {entry.action}</div>
    </div>
  );
}

