/**
 * 组合：真实持仓、风险、操作参考、决策日志与复盘。
 *
 * 没有持仓时不生成虚拟组合、不显示默认 10 万资金；
 * 每条动作都能展开到当时的规则、数据、日期与来源；
 * 复盘只做分类，不用一次盈亏评价规则好坏。
 */
import { useEffect, useMemo, useState } from 'react';
import { useAppStore } from '../../stores/useAppStore';
import { usePortfolioStore, type Position, type PositionInput } from '../../stores/usePortfolioStore';
import { tradePerformance, linkDecisionsToTrades } from '../../core/portfolio/performance';
import { riskBreach } from '../../core/portfolio/risk';
import { computeNavRisk } from '../../core/risk/portfolioRisk';
import { useDecisionStore, OUTCOME_LABEL, dueForReview, outcomeStats, type DecisionEntry, type DecisionOutcome } from '../../stores/useDecisionStore';
import { useAlertStore } from '../../stores/useAlertStore';
import { useProfileStore } from '../../stores/useProfileStore';
import { PositionSizingPanel } from './PositionSizingPanel';
import { NavRiskPanel } from './NavRiskPanel';
import { LiquidityCorrelationPanel } from './LiquidityCorrelationPanel';
import { HedgeProxyPanel } from './HedgeProxyPanel';
import { useMarketFacts } from '../../core/market/useMarketFacts';
import { buildActions, buildMarketState, portfolioRisk, rebalanceOrders, type ActionCard, type StructureInput } from '../../core/market/insights';
import { futuCall, useFutuStatus, useSnapshot } from '../../core/data/hooks';
import { useAiContextStore } from '../../stores/useAiContextStore';
import { TWorkspace } from './TWorkspace';
import { Button, Empty, Field, KeyValue, PageHeader, Panel, Pill, inputCls, toneText } from '../../shared/ui';
import { readJSON } from '../../shared/utils/localStore';

type Tab = 'positions' | 'risk' | 'actions' | 'journal' | 'review';

const TABS: Array<{ id: Tab; label: string; hint: string }> = [
  { id: 'positions', label: '持仓', hint: '手工录入、编辑、删除、CSV 导入' },
  { id: 'risk', label: '风险', hint: '暴露、集中度、回撤与数据质量' },
  { id: 'actions', label: '操作参考', hint: '规则结果与完整依据链' },
  { id: 'journal', label: '决策日志', hint: '当时的数据、判断、动作与失效条件' },
  { id: 'review', label: '复盘', hint: '后来发生了什么，判断是否成立' },
];

const today = () => new Date().toISOString().slice(0, 10);

/** 下单前 6 问与今日页共用同一份本机勾选记录；未完成不做买入。 */
function pretradeReady(): boolean {
  const saved = readJSON<{ date: string; checked: boolean[] } | null>('marvis.pretrade.v1', null);
  return saved?.date === today() && saved.checked.length === 6 && saved.checked.every(Boolean);
}

const MARKET_NAME: Record<string, string> = { CN: 'A 股', US: '美股', HK: '港股', CRYPTO: '加密', OTHER: '其他' };
const ASSET_NAME: Record<string, string> = {
  stock: '股票',
  etf: 'ETF',
  option: '期权',
  future: '期货',
  bond: '债券',
  crypto: '加密',
  other: '其他',
};

const EMPTY_FORM: PositionInput & { currency: string; sector: string; thesis: string; targetWeight?: number } = {
  symbol: '',
  name: '',
  quantity: 0,
  avgCost: 0,
  currentPrice: 0,
  manualPrice: null,
  priceMode: 'auto',
  market: 'CN',
  currency: 'CNY',
  fxToBase: undefined,
  assetClass: 'stock',
  sector: '',
  thesis: '',
  targetWeight: undefined,
  stopLoss: null,
  takeProfit: null,
};

export function PortfolioPage() {
  const route = useAppStore((s) => s.route);
  const navigate = useAppStore((s) => s.navigate);
  const tab = (route.portfolioTab as Tab) ?? 'positions';
  const positions = usePortfolioStore((s) => s.positions);
  const cash = usePortfolioStore((s) => s.cash);
  const summary = usePortfolioStore((s) => s.summary);
  const loading = usePortfolioStore((s) => s.loading);
  const storageNote = usePortfolioStore((s) => s.storageNote);
  const loadPositions = usePortfolioStore((s) => s.loadPositions);
  const decisions = useDecisionStore((s) => s.entries);
  const loadDecisions = useDecisionStore((s) => s.load);
  const alerts = useAlertStore((s) => s.alerts);
  const loadAlerts = useAlertStore((s) => s.loadAlerts);
  const refreshTriggers = useAlertStore((s) => s.refreshTriggers);
  const setAiContext = useAiContextStore((s) => s.set);

  useEffect(() => {
    void loadPositions();
    void loadDecisions();
    void loadAlerts().then(() => refreshTriggers());
  }, [loadPositions, loadDecisions, loadAlerts, refreshTriggers]);

  const risk = useMemo(() => portfolioRisk(positions), [positions]);
  const due = dueForReview(decisions);
  const stats = outcomeStats(decisions);
  const trades = usePortfolioStore((s) => s.trades);
  const perf = useMemo(() => tradePerformance(trades), [trades]);
  const linked = useMemo(() => linkDecisionsToTrades(decisions, trades), [decisions, trades]);

  useEffect(() => {
    const lines = positions.length
      ? [
          `持仓 ${positions.length} 条；市值 ${summary.totalValue.toFixed(0)}，成本 ${summary.totalCost.toFixed(0)}，浮动盈亏 ${summary.totalPnL.toFixed(0)}（${summary.totalPnLPercent.toFixed(2)}%），现金 ${summary.cash.toFixed(0)}，总资产 ${summary.totalAssets.toFixed(0)}。`,
          `集中度：最大单一 ${risk.maxWeight.toFixed(1)}%，HHI ${risk.hhi.toFixed(3)}，有效持仓 ${risk.effectiveN.toFixed(2)}。`,
          `市场暴露：${risk.byMarket.map((b) => `${MARKET_NAME[b.key] ?? b.key} ${b.weight.toFixed(1)}%`).join('，')}。`,
          `行业暴露：${risk.bySector.map((b) => `${b.key} ${b.weight.toFixed(1)}%`).join('，')}。`,
          `数据质量：未标注行业 ${risk.missingSector} 条，未记录投资假设 ${risk.missingThesis} 条。`,
          `决策日志 ${decisions.length} 条，待复盘 ${due.length} 条，已复盘 ${stats.reviewed} 条。`,
        ]
      : ['没有持仓记录；不要生成虚拟组合或个人动作。', `决策日志 ${decisions.length} 条，待复盘 ${due.length} 条。`];
    setAiContext({ page: 'portfolio', label: '组合', asOf: new Date().toISOString().slice(0, 10), lines });
  }, [positions, summary, risk, decisions, due.length, stats.reviewed, setAiContext]);

  return (
    <div className="space-y-4 p-4">
      <PageHeader
        title="组合 · 我实际做了什么，结果怎样"
        question="先有真实持仓，再谈风险与动作。没有持仓时这里保持空，不造虚拟组合；每条建议都能回溯到规则与数据快照。"
        meta={
          <div className="flex flex-wrap items-center gap-2">
            <Pill tone={positions.length ? 'good' : 'warn'}>{positions.length} 条持仓</Pill>
            <Pill tone={due.length ? 'warn' : 'neutral'}>{due.length} 条待复盘</Pill>
            <Pill tone="neutral">{storageNote || '本机工作区'}</Pill>
          </div>
        }
      />

      <div className="flex flex-wrap items-center gap-1 border-b border-[#1a1d26] pb-2">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => navigate({ page: 'portfolio', portfolioTab: t.id })}
            title={t.hint}
            className={`rounded px-3 py-1.5 text-[0.8125rem] transition-colors ${
              tab === t.id ? 'bg-[#4078ff] text-white' : 'text-[#aeb4c2] hover:bg-[rgba(255,255,255,0.04)] hover:text-[#e4e8f0]'
            }`}
          >
            {t.label}
            {t.id === 'review' && due.length > 0 && <span className="ml-1 text-[0.75rem] text-[#f7b267]">{due.length}</span>}
          </button>
        ))}
        <span className="ml-2 text-[0.75rem] text-[#7b8192]">{TABS.find((t) => t.id === tab)?.hint}</span>
      </div>

      {loading && <p className="text-[0.75rem] text-[#8b91a1]">正在读取本机持仓…</p>}

      {tab === 'positions' && <PositionsPanel positions={positions} cash={cash} summary={summary} />}
      {tab === 'positions' && <TWorkspace />}
      {tab === 'risk' && <RiskPanel positions={positions} risk={risk} summary={summary} />}
      {tab === 'actions' && <ActionsPanel />}
      {tab === 'journal' && <JournalPanel entries={decisions} />}
      {tab === 'review' && <ReviewPanel entries={decisions} due={due} stats={stats} perf={perf} linked={linked} />}

      {alerts.length > 0 && tab === 'actions' && (
        <p className="text-[0.75rem] text-[#7b8192]">观察列表 {alerts.length} 条；触发条件在「市场 → 观察列表」复核。</p>
      )}
    </div>
  );
}

/** 富途只读持仓 → 本地台账输入；不覆盖已有记录，只用于差异对账与补录。 */
function brokerRowsToInputs(rows: unknown[], market: 'CN' | 'US'): PositionInput[] {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((raw) => {
    const r = raw as Record<string, unknown>;
    const symbol = String(r.code ?? r.stock_code ?? r.symbol ?? '')
      .split('.')
      .pop()
      ?.trim()
      .toUpperCase() ?? '';
    const quantity = Number(r.qty ?? r.position_qty ?? 0);
    const avgCost = Number(r.cost_price ?? r.avg_cost ?? r.cost ?? 0);
    if (!symbol || !Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(avgCost) || avgCost <= 0) return [];
    return [{
      symbol,
      name: String(r.stock_name ?? r.name ?? symbol),
      quantity,
      avgCost,
      market,
      currency: String(r.currency ?? (market === 'US' ? 'USD' : 'CNY')),
      source: 'broker-readonly' as const,
      asOf: today(),
    }];
  });
}

function PositionsPanel({
  positions,
  cash,
  summary,
}: {
  positions: Position[];
  cash: number;
  summary: ReturnType<typeof usePortfolioStore.getState>['summary'];
}) {
  const addPosition = usePortfolioStore((s) => s.addPosition);
  const updatePosition = usePortfolioStore((s) => s.updatePosition);
  const removePosition = usePortfolioStore((s) => s.removePosition);
  const setCash = usePortfolioStore((s) => s.setCash);
  const importCsv = usePortfolioStore((s) => s.importCsv);
  const refreshQuotes = usePortfolioStore((s) => s.refreshQuotes);
  const actions = usePortfolioStore((s) => s.actions);
  const addCorporateAction = usePortfolioStore((s) => s.addCorporateAction);
  const trades = usePortfolioStore((s) => s.trades);
  const addTrade = usePortfolioStore((s) => s.addTrade);
  const quotesLoading = usePortfolioStore((s) => s.quotesLoading);
  const quotesAsOf = usePortfolioStore((s) => s.quotesAsOf);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({ ...EMPTY_FORM });
  const [cashDraft, setCashDraft] = useState(String(cash || ''));
  const [csv, setCsv] = useState('');
  const [tradeForm, setTradeForm] = useState({ symbol: '', type: 'buy' as 'buy' | 'sell', quantity: 0, price: 0, fee: 0, commission: 0, stampDuty: 0, transferFee: 0, planId: '', note: '' });
  const [tradeNote, setTradeNote] = useState('');
  const [caForm, setCaForm] = useState({ symbol: '', type: 'dividend' as 'dividend' | 'split', value: 0, date: today(), note: '' });
  const [caNote, setCaNote] = useState('');
  const [note, setNote] = useState('');
  const [rejected, setRejected] = useState<string[]>([]);
  const [brokerRows, setBrokerRows] = useState<PositionInput[] | null>(null);
  const [brokerNote, setBrokerNote] = useState('');
  const [brokerBusy, setBrokerBusy] = useState(false);
  const market = useAppStore((s) => s.market);
  const futuStatus = useFutuStatus();

  useEffect(() => {
    setCashDraft(String(cash || ''));
  }, [cash]);

  function startAdd() {
    setEditingId(null);
    setForm({ ...EMPTY_FORM });
    setFormOpen(true);
    setNote('');
  }

  function startEdit(p: Position) {
    setEditingId(p.id);
    setForm({
      symbol: p.symbol,
      name: p.name,
      quantity: p.quantity,
      avgCost: p.avgCost,
      currentPrice: p.currentPrice,
      manualPrice: p.manualPrice,
      priceMode: p.priceMode,
      market: p.market,
      currency: p.currency,
      fxToBase: p.fxToBase ?? undefined,
      assetClass: p.assetClass,
      sector: p.sector ?? '',
      thesis: p.thesis ?? '',
      targetWeight: p.targetWeight,
      stopLoss: p.stopLoss ?? null,
      takeProfit: p.takeProfit ?? null,
    });
    setFormOpen(true);
    setNote('');
  }

  async function save() {
    setNote('');
    setRejected([]);
    try {
      if (editingId) {
        await updatePosition(editingId, form);
        setNote('已更新持仓');
      } else {
        await addPosition(form);
        setNote('已添加持仓');
      }
      setFormOpen(false);
      setEditingId(null);
      setForm({ ...EMPTY_FORM });
    } catch (err) {
      setNote(err instanceof Error ? err.message : '保存失败');
    }
  }

  async function saveCash() {
    await setCash(Number(cashDraft) || 0);
    setNote('现金已更新；未录入时为 0，不设置默认资金。');
  }

  async function doImport() {
    setNote('');
    const result = await importCsv(csv);
    setRejected(result.rejected);
    setNote(`导入完成：新增 ${result.added} 条${result.rejected.length ? `，拒绝 ${result.rejected.length} 条` : ''}`);
    if (result.added) setCsv('');
  }

  async function loadBrokerPositions() {
    setBrokerBusy(true);
    setBrokerNote('');
    try {
      const env = await futuCall<unknown[]>('portfolio', { market });
      const missing = env.meta?.missing ?? [];
      if (missing.length) {
        setBrokerRows([]);
        setBrokerNote(`券商只读持仓不可得：${missing.join('；')}`);
        return;
      }
      const inputs = brokerRowsToInputs(env.data, market);
      setBrokerRows(inputs);
      setBrokerNote(`已读取 ${inputs.length} 条券商持仓（SIMULATE 只读）；仅展示差异，不覆盖本地台账。`);
    } catch (err) {
      setBrokerRows([]);
      setBrokerNote(err instanceof Error ? err.message : '读取券商持仓失败');
    } finally {
      setBrokerBusy(false);
    }
  }

  async function importBrokerPositions() {
    if (!brokerRows?.length) return;
    const existing = new Set(positions.map((p) => p.symbol.toUpperCase()));
    let added = 0;
    let skipped = 0;
    for (const row of brokerRows) {
      const key = row.symbol.toUpperCase();
      if (existing.has(key)) {
        skipped += 1;
        continue;
      }
      try {
        await addPosition(row);
        existing.add(key);
        added += 1;
      } catch {
        skipped += 1;
      }
    }
    setBrokerRows(null);
    setBrokerNote(`已补录 ${added} 条，跳过已存在或无效 ${skipped} 条；来源标记为券商只读。`);
  }

  async function submitCorporateAction() {
    setCaNote('');
    try {
      await addCorporateAction({
        symbol: caForm.symbol || positions[0]?.symbol || '',
        type: caForm.type,
        value: caForm.value,
        date: caForm.date,
        note: caForm.note || undefined,
      });
      setCaNote(`已应用：${caForm.type === 'split' ? '拆股' : '现金分红'} ${caForm.value}，成本/数量已调整。`);
      setCaForm({ ...caForm, value: 0, note: '' });
    } catch (err) {
      setCaNote(err instanceof Error ? err.message : '公司行动保存失败');
    }
  }

  async function submitTrade() {
    setTradeNote('');
    if (tradeForm.type === 'buy') {
      if (!pretradeReady()) {
        setTradeNote('风控门禁：请先在「今日 → 下单前 6 问」逐项确认后再录入买入。');
        return;
      }
      const symbolKey = (tradeForm.symbol || positions[0]?.symbol || '').trim().toUpperCase();
      const existing = positions.find((p) => p.symbol.toUpperCase() === symbolKey);
      const addedValue = tradeForm.quantity * tradeForm.price;
      const projectedSingle = (existing?.marketValue ?? 0) + addedValue;
      const projectedAssets = summary.totalAssets + addedValue;
      if (projectedAssets > 0 && projectedSingle / projectedAssets > 0.25) {
        setTradeNote(`风控门禁：买入后 ${symbolKey} 占比 ${(projectedSingle / projectedAssets * 100).toFixed(1)}%，超过 25% 单票上限。`);
        return;
      }
    }
    const hasBreakdown = tradeForm.commission > 0 || tradeForm.stampDuty > 0 || tradeForm.transferFee > 0;
    try {
      const trade = await addTrade({
        symbol: (tradeForm.symbol || positions[0]?.symbol || '').trim(),
        type: tradeForm.type,
        quantity: tradeForm.quantity,
        price: tradeForm.price,
        fee: tradeForm.fee,
        ...(hasBreakdown ? {
          feeBreakdown: {
            commission: tradeForm.commission,
            stampDuty: tradeForm.stampDuty,
            transferFee: tradeForm.transferFee,
          },
        } : {}),
        planId: tradeForm.planId || undefined,
        note: tradeForm.note || undefined,
      });
      setTradeNote(`已记录 ${trade.type === 'buy' ? '买入' : '卖出'} ${trade.symbol} ${trade.quantity} 股，费用 ${trade.fee}`);
      setTradeForm({ ...tradeForm, quantity: 0, price: 0, fee: 0, commission: 0, stampDuty: 0, transferFee: 0, planId: '', note: '' });
    } catch (err) {
      setTradeNote(err instanceof Error ? err.message : '流水保存失败');
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-6">
        <Metric label="持仓市值" value={summary.totalValue.toLocaleString('en-US', { maximumFractionDigits: 0 })} note={`${positions.length} 条`} />
        <Metric label="持仓成本" value={summary.totalCost.toLocaleString('en-US', { maximumFractionDigits: 0 })} note="数量 × 成本价" />
        <Metric
          label="浮动盈亏"
          value={`${summary.totalPnL >= 0 ? '+' : ''}${summary.totalPnL.toLocaleString('en-US', { maximumFractionDigits: 0 })}`}
          note={`${summary.totalPnLPercent >= 0 ? '+' : ''}${summary.totalPnLPercent.toFixed(2)}% · 相对成本`}
          tone={summary.totalPnL >= 0 ? 'good' : 'bad'}
        />
        <Metric
          label="当日盈亏"
          value={summary.dayPnL == null ? '不可得' : `${summary.dayPnL >= 0 ? '+' : ''}${summary.dayPnL.toLocaleString('en-US', { maximumFractionDigits: 0 })}`}
          note={summary.dayPnL == null ? (summary.dayPnLUnavailableReason ?? '缺上一收盘') : `${summary.dayPnLPercent == null ? '—' : `${summary.dayPnLPercent >= 0 ? '+' : ''}${summary.dayPnLPercent.toFixed(2)}%`} · 行情驱动`}
          tone={summary.dayPnL == null ? 'warn' : summary.dayPnL >= 0 ? 'good' : 'bad'}
        />
        <Metric label="现金" value={summary.cash.toLocaleString('en-US', { maximumFractionDigits: 0 })} note="手工录入，默认 0" />
        <Metric label="总资产" value={summary.totalAssets.toLocaleString('en-US', { maximumFractionDigits: 0 })} note="持仓市值 + 现金" />
      </div>
      {summary.mixedCurrencyUnconverted && (
        <div className="rounded border border-[#f59e4b]/30 bg-[#f59e4b]/5 px-3 py-2 text-[0.8125rem] text-[#f7b267]">
          持仓含多币种（{summary.fxMissingCurrencies.join('、')}）但未录入换算到 {summary.baseCurrency} 的汇率；上方市值与盈亏为原币直接相加，<strong>不可用于跨市场比较</strong>。请在持仓编辑中填写「换算汇率」。
        </div>
      )}
      <p className="text-[0.75rem] text-[#6b7180]">
        行情时点 {quotesAsOf ?? '—'} · {quotesLoading ? '正在刷新…' : '自动/手工价按录入设置'}
      </p>

      <Panel
        title="持仓台账"
        subtitle="行情优先自动解析；行情缺失时使用明确标注的手工估值。当日盈亏缺上一收盘即显示不可得。"
        actions={
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void refreshQuotes()} disabled={quotesLoading}>{quotesLoading ? '刷新中…' : '刷新价格'}</Button>
            <Button tone="primary" onClick={startAdd}>添加持仓</Button>
          </div>
        }
      >
        {formOpen && (
          <div className="mb-4 rounded border border-[#2a3040] bg-[#0b0d13] p-3">
            <div className="grid gap-2 md:grid-cols-3">
              <Field label="代码"><input className={inputCls} value={form.symbol} onChange={(e) => setForm({ ...form, symbol: e.target.value })} placeholder="600519 / AAPL" /></Field>
              <Field label="名称"><input className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="贵州茅台" /></Field>
              <Field label="数量"><input className={inputCls} value={form.quantity || ''} onChange={(e) => setForm({ ...form, quantity: Number(e.target.value) })} inputMode="decimal" /></Field>
              <Field label="成本价"><input className={inputCls} value={form.avgCost || ''} onChange={(e) => setForm({ ...form, avgCost: Number(e.target.value) })} inputMode="decimal" /></Field>
              <Field label="现价 / 手工估值" hint={form.priceMode === 'auto' ? '自动模式优先使用行情；行情缺失时用这里的兜底价' : '手工模式固定使用此价格，当日盈亏不可计算'}>
                <input className={inputCls} value={form.manualPrice ?? form.currentPrice ?? ''} onChange={(e) => setForm({ ...form, manualPrice: Number(e.target.value), currentPrice: Number(e.target.value) })} inputMode="decimal" />
              </Field>
              <Field label="价格来源">
                <select className={inputCls} value={form.priceMode ?? 'auto'} onChange={(e) => setForm({ ...form, priceMode: e.target.value as 'auto' | 'manual' })}>
                  <option value="auto">自动行情优先</option>
                  <option value="manual">手工估值</option>
                </select>
              </Field>
              <Field label="市场">
                <select className={inputCls} value={form.market} onChange={(e) => setForm({ ...form, market: e.target.value as PositionInput['market'] })}>
                  <option value="CN">A 股</option>
                  <option value="US">美股</option>
                  <option value="HK">港股</option>
                  <option value="CRYPTO">加密</option>
                  <option value="OTHER">其他</option>
                </select>
              </Field>
              <Field label="币种"><input className={inputCls} value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })} /></Field>
              <Field label="换算汇率（→CNY）"><input className={inputCls} value={form.fxToBase ?? ''} onChange={(e) => setForm({ ...form, fxToBase: e.target.value === '' ? undefined : Number(e.target.value) })} inputMode="decimal" placeholder="非人民币持仓必填，如 USD=7.2" /></Field>
              <Field label="资产类别">
                <select className={inputCls} value={form.assetClass} onChange={(e) => setForm({ ...form, assetClass: e.target.value as PositionInput['assetClass'] })}>
                  <option value="stock">股票</option>
                  <option value="etf">ETF</option>
                  <option value="option">期权</option>
                  <option value="future">期货</option>
                  <option value="bond">债券</option>
                  <option value="crypto">加密</option>
                  <option value="other">其他</option>
                </select>
              </Field>
              <Field label="行业"><input className={inputCls} value={form.sector} onChange={(e) => setForm({ ...form, sector: e.target.value })} placeholder="食品饮料" /></Field>
              <Field label="目标权重 %"><input className={inputCls} value={form.targetWeight ?? ''} onChange={(e) => setForm({ ...form, targetWeight: e.target.value === '' ? undefined : Number(e.target.value) })} inputMode="decimal" /></Field>
              <Field label="止损价"><input className={inputCls} value={form.stopLoss ?? ''} onChange={(e) => setForm({ ...form, stopLoss: e.target.value === '' ? null : Number(e.target.value) })} inputMode="decimal" placeholder="未设置" /></Field>
              <Field label="止盈价"><input className={inputCls} value={form.takeProfit ?? ''} onChange={(e) => setForm({ ...form, takeProfit: e.target.value === '' ? null : Number(e.target.value) })} inputMode="decimal" placeholder="未设置" /></Field>
            </div>
            <Field label="投资假设" className="mt-2" hint="写清楚为什么持有、什么情况下失效；复盘时才判断得了是判断错误还是执行偏差。">
              <input className={inputCls} value={form.thesis} onChange={(e) => setForm({ ...form, thesis: e.target.value })} placeholder="例如：高端白酒需求稳定，估值处于历史中低位" />
            </Field>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Button tone="primary" onClick={() => void save()}>{editingId ? '保存修改' : '添加'}</Button>
              <Button onClick={() => { setFormOpen(false); setEditingId(null); }}>取消</Button>
              {note && <span className="text-[0.75rem] text-[#8fb0ff]">{note}</span>}
            </div>
          </div>
        )}

        {positions.length === 0 ? (
          <Empty>还没有持仓记录。手工添加或导入 CSV 后，今日页与组合页才会出现个人影响与动作。</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[76rem] border-collapse text-[0.8125rem]">
              <thead>
                <tr className="border-b border-[#2a3040] text-left text-[0.75rem] text-[#7b8192]">
                  <th className="py-1.5 pr-3 font-normal">标的</th>
                  <th className="py-1.5 pr-3 font-normal">市场 / 行业</th>
                  <th className="py-1.5 pr-3 text-right font-normal">数量</th>
                  <th className="py-1.5 pr-3 text-right font-normal">成本</th>
                  <th className="py-1.5 pr-3 text-right font-normal">现价 / 来源</th>
                  <th className="py-1.5 pr-3 text-right font-normal">市值</th>
                  <th className="py-1.5 pr-3 text-right font-normal">浮动盈亏</th>
                  <th className="py-1.5 pr-3 text-right font-normal">当日盈亏</th>
                  <th className="py-1.5 pr-3 text-right font-normal">权重</th>
                  <th className="py-1.5 pr-3 font-normal">假设 / 数据日期</th>
                  <th className="py-1.5 font-normal">操作</th>
                </tr>
              </thead>
              <tbody>
                {positions.map((p) => (
                  <tr key={p.id} className="border-b border-[#151823] last:border-0">
                    <td className="py-2 pr-3">
                      <div className="text-[#d8dce6]">{p.name}</div>
                      <div className="font-mono text-[0.75rem] text-[#6b7180]">{p.symbol} · {p.currency}</div>
                    </td>
                    <td className="py-2 pr-3 text-[0.75rem] text-[#8b91a1]">{p.market} · {p.sector || '未标注行业'}</td>
                    <td className="py-2 pr-3 text-right font-mono text-[#aeb4c2]">{p.quantity}</td>
                    <td className="py-2 pr-3 text-right font-mono text-[#aeb4c2]">{p.avgCost.toFixed(2)}</td>
                    <td className="py-2 pr-3 text-right font-mono text-[#aeb4c2]">
                      {p.currentPrice.toFixed(2)}
                      <div className={`text-[0.75rem] ${p.priceSource === 'manual' ? 'text-[#f7b267]' : p.quoteStale ? 'text-[#f7b267]' : 'text-[#6b7180]'}`}>
                        {p.priceSource === 'manual' ? '手工估值' : `${p.quote?.source ?? '行情'} · ${p.priceAsOf ?? '—'}${p.quoteStale ? ' · 陈旧' : ''}`}
                      </div>
                    </td>
                    <td className="py-2 pr-3 text-right font-mono text-[#d8dce6]">{p.marketValue.toLocaleString('en-US', { maximumFractionDigits: 0 })}</td>
                    <td className={`py-2 pr-3 text-right font-mono ${p.pnl >= 0 ? 'text-[#ff7b80]' : 'text-[#3dd9a4]'}`}>
                      {p.pnl >= 0 ? '+' : ''}{p.pnl.toLocaleString('en-US', { maximumFractionDigits: 0 })}
                      <div className="text-[0.75rem]">{p.pnlPercent >= 0 ? '+' : ''}{p.pnlPercent.toFixed(2)}%</div>
                    </td>
                    <td className={`py-2 pr-3 text-right font-mono ${p.dayPnL == null ? 'text-[#7b8192]' : p.dayPnL >= 0 ? 'text-[#ff7b80]' : 'text-[#3dd9a4]'}`}>
                      {p.dayPnL == null ? '不可得' : `${p.dayPnL >= 0 ? '+' : ''}${p.dayPnL.toLocaleString('en-US', { maximumFractionDigits: 0 })}`}
                      <div className="text-[0.75rem]">{p.dayPnLPercent == null ? '—' : `${p.dayPnLPercent >= 0 ? '+' : ''}${p.dayPnLPercent.toFixed(2)}%`}</div>
                    </td>
                    <td className="py-2 pr-3 text-right font-mono text-[#d8dce6]">{p.weight.toFixed(1)}%</td>
                    <td className="max-w-[16rem] py-2 pr-3">
                      <div className="truncate text-[0.75rem] text-[#aeb4c2]" title={p.thesis ?? ''}>{p.thesis || '未记录投资假设'}</div>
                      <div className="font-mono text-[0.75rem] text-[#6b7180]">{p.asOf ?? '未标日期'} · 目标 {p.targetWeight == null ? '—' : `${p.targetWeight}%`} · 止损 {p.stopLoss ?? '—'} / 止盈 {p.takeProfit ?? '—'}</div>
                    </td>
                    <td className="py-2">
                      <div className="flex gap-1">
                        <Button tone="ghost" onClick={() => startEdit(p)}>编辑</Button>
                        <Button tone="ghost" onClick={() => { if (window.confirm(`删除 ${p.name}？`)) void removePosition(p.id); }}>删除</Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="现金与总资产" subtitle="现金由你手工录入；不设置默认 10 万，也不把未录入当 0 收益。">
          <div className="flex flex-wrap items-end gap-2">
            <Field label="现金余额" className="w-[14rem]"><input className={inputCls} value={cashDraft} onChange={(e) => setCashDraft(e.target.value)} inputMode="decimal" /></Field>
            <Button tone="primary" onClick={() => void saveCash()}>保存现金</Button>
          </div>
          <p className="mt-2 text-[0.75rem] leading-relaxed text-[#6b7180]">总资产 = 持仓市值 + 现金。当前现金 {cash.toLocaleString('en-US', { maximumFractionDigits: 0 })}。</p>
        </Panel>

        <Panel title="CSV 导入" subtitle="表头支持中英文：symbol/代码, name/名称, quantity/数量, avgCost/成本, currentPrice/现价, market/市场, currency/币种, sector/行业, thesis/投资假设。">
          <textarea
            className={`${inputCls} h-[7rem] font-mono text-[0.75rem]`}
            value={csv}
            onChange={(e) => setCsv(e.target.value)}
            placeholder={'symbol,name,quantity,avgCost,currentPrice,market,currency,sector,thesis\n600519,贵州茅台,100,1500,1600,CN,CNY,食品饮料,高端白酒需求稳定'}
          />
          <div className="mt-2 flex items-center gap-2">
            <Button tone="primary" onClick={() => void doImport()} disabled={!csv.trim()}>导入</Button>
            <Button tone="ghost" onClick={() => setCsv('')}>清空</Button>
            {note && <span className="text-[0.75rem] text-[#8fb0ff]">{note}</span>}
          </div>
          {rejected.length > 0 && (
            <ul className="mt-2 space-y-1">
              {rejected.slice(0, 6).map((r) => <li key={r} className="text-[0.75rem] text-[#f7b267]">· {r}</li>)}
            </ul>
          )}
        </Panel>

        <Panel
          title="券商只读对账"
          subtitle="本机 OpenD + futu-api 就绪时可读取 SIMULATE 持仓；只展示差异并补录，不推送订单、不覆盖本地记录。"
        >
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={() => void loadBrokerPositions()} disabled={brokerBusy || !futuStatus.data?.available}>
              {brokerBusy ? '读取中…' : '读取券商持仓'}
            </Button>
            {brokerRows && brokerRows.length > 0 && (
              <Button tone="primary" onClick={() => void importBrokerPositions()}>补录差异持仓</Button>
            )}
            <span className="text-[0.75rem] text-[#7b8192]">
              {futuStatus.data?.available ? '侧车就绪 · 只读' : '侧车不可用：需 OpenD 127.0.0.1:11111 与 futu-api'}
            </span>
          </div>
          {brokerNote && <p className="mt-2 text-[0.75rem] text-[#8fb0ff]">{brokerNote}</p>}
          {brokerRows && brokerRows.length > 0 && (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[32rem] text-[0.75rem]">
                <thead className="text-[#7b8192]">
                  <tr><th className="text-left py-1">标的</th><th className="text-right py-1">券商数量</th><th className="text-right py-1">本地数量</th><th className="text-left py-1">差异</th></tr>
                </thead>
                <tbody>
                  {brokerRows.map((row) => {
                    const local = positions.find((p) => p.symbol.toUpperCase() === row.symbol.toUpperCase());
                    const diff = local ? row.quantity - local.quantity : row.quantity;
                    return (
                      <tr key={row.symbol} className="border-t border-[#1a1d26]">
                        <td className="py-1 font-mono text-[#d8dce6]">{row.symbol}</td>
                        <td className="py-1 text-right font-mono">{row.quantity}</td>
                        <td className="py-1 text-right font-mono">{local ? local.quantity : '—'}</td>
                        <td className={`py-1 ${diff === 0 ? 'text-[#0ca678]' : 'text-[#f7b267]'}`}>
                          {local ? (diff === 0 ? '一致' : `差 ${diff > 0 ? '+' : ''}${diff}`) : '本地缺失'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>

      <Panel
        title="公司行动"
        subtitle="现金分红按每股下调成本；拆股按新股/旧股比例同步调整数量与成本。不写回券商，只调整本机台账。"
      >
        {positions.length === 0 ? (
          <Empty>没有持仓，无法应用公司行动。</Empty>
        ) : (
          <>
            <div className="grid gap-2 md:grid-cols-5">
              <Field label="标的">
                <select className={inputCls} value={caForm.symbol || positions[0]?.symbol} onChange={(e) => setCaForm({ ...caForm, symbol: e.target.value })}>
                  {positions.map((p) => <option key={p.id} value={p.symbol}>{p.symbol}</option>)}
                </select>
              </Field>
              <Field label="类型">
                <select className={inputCls} value={caForm.type} onChange={(e) => setCaForm({ ...caForm, type: e.target.value as 'dividend' | 'split' })}>
                  <option value="dividend">现金分红（每股）</option>
                  <option value="split">拆股（新股/旧股）</option>
                </select>
              </Field>
              <Field label={caForm.type === 'split' ? '比例' : '每股金额'}>
                <input className={inputCls} value={caForm.value || ''} onChange={(e) => setCaForm({ ...caForm, value: Number(e.target.value) })} inputMode="decimal" placeholder={caForm.type === 'split' ? '2' : '0.5'} />
              </Field>
              <Field label="日期"><input className={inputCls} value={caForm.date} onChange={(e) => setCaForm({ ...caForm, date: e.target.value })} /></Field>
              <div className="flex items-end"><Button tone="primary" onClick={() => void submitCorporateAction()}>应用</Button></div>
            </div>
            {caNote && <p className="mt-2 text-[0.75rem] text-[#8fb0ff]">{caNote}</p>}
            {actions.length > 0 && (
              <ul className="mt-2 space-y-1 text-[0.75rem] text-[#8b91a1]">
                {actions.slice(-6).reverse().map((a) => (
                  <li key={a.id}>· {a.date} {a.symbol} {a.type === 'split' ? `拆股 1→${a.value}` : `分红 ${a.value}/股`}</li>
                ))}
              </ul>
            )}
          </>
        )}
      </Panel>

      <Panel
        title="交易流水"
        subtitle="记录真实买卖、费用与计划关联；卖出已实现盈亏 =（卖出价 − 平均成本）× 数量 − 费用。"
        actions={<span className="text-[0.75rem] text-[#7b8192]">最近 {Math.min(trades.length, 20)} 条</span>}
      >
        <div className="grid gap-2 md:grid-cols-6">
          <Field label="代码"><input className={inputCls} value={tradeForm.symbol} onChange={(e) => setTradeForm({ ...tradeForm, symbol: e.target.value })} placeholder={positions[0]?.symbol ?? '600519'} /></Field>
          <Field label="方向">
            <select className={inputCls} value={tradeForm.type} onChange={(e) => setTradeForm({ ...tradeForm, type: e.target.value as 'buy' | 'sell' })}>
              <option value="buy">买入</option>
              <option value="sell">卖出</option>
            </select>
          </Field>
          <Field label="数量"><input className={inputCls} value={tradeForm.quantity || ''} onChange={(e) => setTradeForm({ ...tradeForm, quantity: Number(e.target.value) })} inputMode="decimal" /></Field>
          <Field label="成交价"><input className={inputCls} value={tradeForm.price || ''} onChange={(e) => setTradeForm({ ...tradeForm, price: Number(e.target.value) })} inputMode="decimal" /></Field>
          <Field label="费用"><input className={inputCls} value={tradeForm.fee || ''} onChange={(e) => setTradeForm({ ...tradeForm, fee: Number(e.target.value) })} inputMode="decimal" /></Field>
          <div className="flex items-end"><Button tone="primary" onClick={() => void submitTrade()} disabled={!tradeForm.symbol && !positions[0]}>记录成交</Button></div>
        </div>
        <div className="mt-2 grid gap-2 md:grid-cols-2">
          <Field label="关联计划 ID（可选）"><input className={inputCls} value={tradeForm.planId} onChange={(e) => setTradeForm({ ...tradeForm, planId: e.target.value })} placeholder="plan_..." /></Field>
          <Field label="备注（可选）"><input className={inputCls} value={tradeForm.note} onChange={(e) => setTradeForm({ ...tradeForm, note: e.target.value })} placeholder="执行原因/滑点" /></Field>
        </div>
        <div className="mt-2 grid gap-2 md:grid-cols-4">
          <Field label="佣金（可选）"><input className={inputCls} value={tradeForm.commission || ''} onChange={(e) => setTradeForm({ ...tradeForm, commission: Number(e.target.value) })} inputMode="decimal" /></Field>
          <Field label="印花税（可选）"><input className={inputCls} value={tradeForm.stampDuty || ''} onChange={(e) => setTradeForm({ ...tradeForm, stampDuty: Number(e.target.value) })} inputMode="decimal" /></Field>
          <Field label="过户费（可选）"><input className={inputCls} value={tradeForm.transferFee || ''} onChange={(e) => setTradeForm({ ...tradeForm, transferFee: Number(e.target.value) })} inputMode="decimal" /></Field>
          <p className="self-end text-[0.75rem] leading-relaxed text-[#6b7180]">任一项填写后以三项合计作为总费用；不填则用上方「费用」。</p>
        </div>
        {tradeNote && <p className="mt-2 text-[0.75rem] text-[#8fb0ff]">{tradeNote}</p>}

        {trades.length === 0 ? (
          <Empty>还没有交易流水。记录买卖后，持仓数量、平均成本和已实现盈亏会同步更新。</Empty>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[44rem] border-collapse text-[0.8125rem]">
              <thead>
                <tr className="border-b border-[#2a3040] text-left text-[0.75rem] text-[#7b8192]">
                  <th className="py-1.5 pr-3 font-normal">时间</th>
                  <th className="py-1.5 pr-3 font-normal">方向 / 标的</th>
                  <th className="py-1.5 pr-3 text-right font-normal">数量</th>
                  <th className="py-1.5 pr-3 text-right font-normal">价格</th>
                  <th className="py-1.5 pr-3 text-right font-normal">费用</th>
                  <th className="py-1.5 pr-3 text-right font-normal">已实现盈亏</th>
                  <th className="py-1.5 font-normal">计划 / 备注</th>
                </tr>
              </thead>
              <tbody>
                {trades.slice(0, 20).map((t) => (
                  <tr key={t.id} className="border-b border-[#151823] last:border-0">
                    <td className="py-1.5 pr-3 font-mono text-[0.75rem] text-[#8b91a1]">{new Date(t.timestamp).toLocaleString('zh-CN')}</td>
                    <td className="py-1.5 pr-3 text-[#d8dce6]">{t.type === 'buy' ? '买入' : '卖出'} · {t.symbol}</td>
                    <td className="py-1.5 pr-3 text-right font-mono text-[#aeb4c2]">{t.quantity}</td>
                    <td className="py-1.5 pr-3 text-right font-mono text-[#aeb4c2]">{t.price.toFixed(2)}</td>
                    <td className="py-1.5 pr-3 text-right font-mono text-[#aeb4c2]" title={t.feeBreakdown ? `佣金 ${t.feeBreakdown.commission ?? 0} · 印花税 ${t.feeBreakdown.stampDuty ?? 0} · 过户费 ${t.feeBreakdown.transferFee ?? 0}` : undefined}>
                      {t.fee.toFixed(2)}{t.feeBreakdown ? ' *' : ''}
                    </td>
                    <td className={`py-1.5 pr-3 text-right font-mono ${t.realizedPnl == null ? 'text-[#7b8192]' : t.realizedPnl >= 0 ? 'text-[#ff7b80]' : 'text-[#3dd9a4]'}`}>
                      {t.realizedPnl == null ? '—' : `${t.realizedPnl >= 0 ? '+' : ''}${t.realizedPnl.toFixed(2)}`}
                    </td>
                    <td className="py-1.5 text-[0.75rem] text-[#8b91a1]">{[t.planId, t.note].filter(Boolean).join(' · ') || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}

function RiskPanel({
  positions,
  risk,
  summary,
}: {
  positions: Position[];
  risk: ReturnType<typeof portfolioRisk>;
  summary: ReturnType<typeof usePortfolioStore.getState>['summary'];
}) {
  const nav = usePortfolioStore((s) => s.nav);
  const drawdownPct = useMemo(() => computeNavRisk(nav).maxDrawdownPct, [nav]);
  const breaches = useMemo(
    () => riskBreach({
      maxWeight: risk.maxWeight,
      marketWeights: risk.byMarket,
      sectorWeights: risk.bySector,
      drawdownPct,
    }),
    [risk, drawdownPct],
  );
  return (
    <div className="space-y-4">
      <NavRiskPanel />
      <LiquidityCorrelationPanel positions={positions} />
      <Panel title="风险硬阈值" subtitle="统一口径：单票 25% / 单市场 70% / 单行业 40% / 回撤 15%；越界只报警，不代替你减仓。">
        {breaches.length === 0 ? (
          <p className="text-[0.8125rem] text-[#0ca678]">当前没有越界项。</p>
        ) : (
          <ul className="space-y-1 text-[0.8125rem]">
            {breaches.map((b) => (
              <li key={`${b.rule}-${b.label}`} className="flex flex-wrap items-center gap-2">
                <Pill tone={b.severity === 'high' ? 'bad' : 'warn'}>{b.severity === 'high' ? '高' : '中'}</Pill>
                <span className="text-[#d8dce6]">{b.label}</span>
                <span className="font-mono text-[#f7b267]">{b.value.toFixed(1)}% / 上限 {b.limit}%</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <HedgeProxyPanel />
      <Panel title="集中度与暴露" subtitle="只用当前台账能算出的部分；VaR、回撤等需要逐日持仓序列，未积累时明确写不可计算。">
        {positions.length === 0 ? (
          <Empty>没有持仓，无法计算暴露。先到「持仓」录入。</Empty>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            <div>
              <h3 className="text-[0.875rem] font-semibold text-[#d8dce6]">按市场</h3>
              <div className="mt-2 space-y-1">
                {risk.byMarket.map((b) => <Exposure key={b.key} label={MARKET_NAME[b.key] ?? b.key} weight={b.weight} />)}
              </div>
              <h3 className="mt-4 text-[0.875rem] font-semibold text-[#d8dce6]">按行业</h3>
              <div className="mt-2 space-y-1">
                {risk.bySector.map((b) => <Exposure key={b.key} label={b.key} weight={b.weight} />)}
              </div>
            </div>
            <div>
              <h3 className="text-[0.875rem] font-semibold text-[#d8dce6]">按资产类别</h3>
              <div className="mt-2 space-y-1">
                {risk.byAsset.map((b) => <Exposure key={b.key} label={ASSET_NAME[b.key] ?? b.key} weight={b.weight} />)}
              </div>
              <div className="mt-4 rounded border border-[#1a1d26] bg-[#0b0d13] p-3">
                <KeyValue label="最大单一权重" value={`${risk.maxWeight.toFixed(1)}%`} tone={risk.maxWeight > 35 ? 'bad' : risk.maxWeight > 25 ? 'warn' : 'good'} />
                <KeyValue label="HHI 集中度" value={risk.hhi.toFixed(3)} tone={risk.hhi > 0.35 ? 'bad' : 'neutral'} />
                <KeyValue label="有效持仓数" value={risk.effectiveN.toFixed(2)} />
                <KeyValue label="权益类权重" value={`${risk.equityWeight.toFixed(1)}%`} />
                <KeyValue label="现金 / 总资产" value={`${summary.cash.toFixed(0)} / ${summary.totalAssets.toFixed(0)}`} />
              </div>
            </div>
          </div>
        )}
      </Panel>

      <Panel title="风险指标不可计算的部分" subtitle="不用沪深300或其它基准的收益替代组合收益，也不把样本不足显示成 0。">
        <ul className="space-y-1 text-[0.8125rem] leading-relaxed text-[#8b91a1]">
          <li>· 组合日收益序列：需要逐日持仓快照；当前只有当前时点持仓，无法还原历史权重。</li>
          <li>· VaR / CVaR / 最大回撤 / Sharpe：在组合收益序列不足 100~250 个样本前不计算。</li>
          <li>· 流动性变现与拥挤度：ADV20 与持仓相关矩阵见上方面板（仅真实个股日线）；券源与冲击成本仍未接入，不参与结论。</li>
        </ul>
        <p className="mt-2 text-[0.75rem] text-[#6b7180]">这是有意的：宁可显示不可计算，也不用基准收益冒充组合风险。</p>
      </Panel>

      <Panel title="数据质量" subtitle="这些缺口会直接影响风险判断，必须显式列出。">
        <div className="grid gap-2 sm:grid-cols-3">
          <Quality label="未标注行业" value={risk.missingSector} total={positions.length} />
          <Quality label="未记录投资假设" value={risk.missingThesis} total={positions.length} />
          <Quality label="缺少数据日期" value={positions.filter((p) => !p.asOf).length} total={positions.length} />
        </div>
      </Panel>
    </div>
  );
}

function ActionsPanel() {
  const positions = usePortfolioStore((s) => s.positions);
  const summary = usePortfolioStore((s) => s.summary);
  const profile = useProfileStore((s) => s.profile);
  const market = useAppStore((s) => s.market);
  const factsState = useMarketFacts();
  const snap = useSnapshot(['cn:breadth', 'cn:sector-flow', 'us:options-sentiment', 'positioning:cot']);
  const addDecision = useDecisionStore((s) => s.add);
  const alerts = useAlertStore((s) => s.alerts);
  const [saved, setSaved] = useState<Record<string, 'adopted' | 'ignored'>>({});

  const breadth = snap.data?.snapshots?.['cn:breadth'];
  const sectorFlow = snap.data?.snapshots?.['cn:sector-flow'];
  const options = snap.data?.snapshots?.['us:options-sentiment'];
  const cot = snap.data?.snapshots?.['positioning:cot'];
  const structure: StructureInput = {
    breadth: breadth as StructureInput['breadth'],
    sectorFlow: sectorFlow as StructureInput['sectorFlow'],
    options: options as StructureInput['options'],
    cot: cot as StructureInput['cot'],
    alertsTriggered: alerts.filter((a) => a.enabled && a.triggered).map((a) => `${a.symbol} ${a.condition} ${a.targetValue}`),
  };
  const risk = useMemo(() => portfolioRisk(positions), [positions]);
  const state = useMemo(() => buildMarketState(factsState.byId, structure, positions, risk, market), [factsState.byId, structure, positions, risk, market]);
  const actions = useMemo(() => buildActions(factsState.byId, state, positions, risk, structure, market), [factsState.byId, state, positions, risk, structure, market]);
  const rebalance = useMemo(() => {
    const targets: Record<string, number | null | undefined> = {};
    const prices: Record<string, number | null | undefined> = {};
    for (const p of positions) {
      targets[p.symbol] = p.targetWeight;
      prices[p.symbol] = p.currentPrice;
    }
    return rebalanceOrders(positions, targets, prices, {});
  }, [positions]);

  async function record(action: ActionCard, status: 'adopted' | 'ignored') {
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

  return (
    <div className="space-y-4">
      <PositionSizingPanel positions={positions} summary={summary} maxLossPct={profile?.maxLossPct ?? null} />
      <Panel
        title="再平衡调仓清单"
        subtitle="按持仓里填写的目标权重计算买卖股数（A 股整手 100 股），只做测算，不代下单。未填目标权重的标的不参与。"
      >
        {rebalance.orders.length === 0 ? (
          <Empty>{rebalance.note ?? '没有可计算的调仓（需同时填写目标权重与可用现价）。'}</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[42rem] border-collapse text-[0.8125rem]">
              <thead>
                <tr className="border-b border-[#2a3040] text-left text-[0.75rem] text-[#7b8192]">
                  <th className="py-1.5 pr-3 font-normal">标的</th>
                  <th className="py-1.5 pr-3 font-normal">方向</th>
                  <th className="py-1.5 pr-3 text-right font-normal">股数</th>
                  <th className="py-1.5 pr-3 text-right font-normal">名义金额</th>
                  <th className="py-1.5 pr-3 text-right font-normal">预计费用</th>
                </tr>
              </thead>
              <tbody>
                {rebalance.orders.map((o) => (
                  <tr key={`${o.symbol}-${o.side}`} className="border-b border-[#151823] last:border-0">
                    <td className="py-1.5 pr-3 text-[#d8dce6]">{o.symbol}</td>
                    <td className="py-1.5 pr-3">
                      <Pill tone={o.side === 'buy' ? 'good' : 'bad'}>{o.side === 'buy' ? '买入' : '卖出'}</Pill>
                    </td>
                    <td className="py-1.5 pr-3 text-right font-mono text-[#b0b5c0]">{o.shares}</td>
                    <td className="py-1.5 pr-3 text-right font-mono text-[#b0b5c0]">{o.estimatedValue.toFixed(0)}</td>
                    <td className="py-1.5 pr-3 text-right font-mono text-[#8b91a1]">{o.estimatedFee.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-[0.75rem] text-[#8b91a1]">
              毛买入 {rebalance.grossBuy.toFixed(0)} · 毛卖出 {rebalance.grossSell.toFixed(0)} · 预计费用 {rebalance.estimatedFees.toFixed(2)}
              {rebalance.skipped.length > 0 ? ` · 跳过：${rebalance.skipped.slice(0, 4).join('；')}` : ''}
            </p>
          </div>
        )}
      </Panel>
      <Panel title="当前市场状态" subtitle="动作参考从这四行状态与真实持仓推导；冲突时会在卡片里写明。">
        <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-4">
          {state.rows.map((row) => (
            <div key={row.key} className="rounded border border-[#1a1d26] bg-[#0b0d13] p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[0.75rem] text-[#8b91a1]">{row.label}</span>
                <Pill tone={row.tone}>{row.status}</Pill>
              </div>
              <div className="mt-1 space-y-0.5">
                {row.evidence.slice(0, 3).map((e) => (
                  <div key={`${row.key}-${e.label}`} className="flex justify-between gap-2 text-[0.75rem]">
                    <span className="truncate text-[#7b8192]">{e.label}</span>
                    <span className={`shrink-0 font-mono ${toneText(e.tone ?? 'neutral')}`}>{e.value}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </Panel>

      <Panel title="操作参考" subtitle="规则结果，不是投资建议；采用或忽略都会写入决策日志。">
        <div className="space-y-3">
          {actions.map((a) => (
            <article key={a.id} className={`rounded border border-[#1a1d26] border-l-2 bg-[#0b0d13] p-3 ${
              a.type === 'risk' ? 'border-l-[#e5484d]' : a.type === 'portfolio' ? 'border-l-[#f59e4b]' : 'border-l-[#3a4254]'
            }`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h3 className="min-w-0 flex-1 text-[0.9375rem] font-semibold text-[#e4e8f0]">{a.title}</h3>
                <div className="flex gap-1">
                  <Pill tone={a.type === 'risk' ? 'bad' : a.type === 'portfolio' ? 'warn' : 'neutral'}>
                    {a.type === 'risk' ? '风险处理' : a.type === 'portfolio' ? '组合处理' : a.type === 'hold' ? '保持不动' : '条件观察'}
                  </Pill>
                  <Pill tone="neutral">{a.ruleId}</Pill>
                </div>
              </div>
              <p className="mt-1 text-[0.75rem] text-[#8fb0ff]">对象：{a.object}</p>
              <p className="mt-1 text-[0.8125rem] leading-relaxed text-[#aeb4c2]">{a.rationale}</p>
              <div className="mt-2 grid gap-1 sm:grid-cols-2">
                {a.basis.map((b, i) => (
                  <div key={`${b.label}-${i}`} className="flex items-baseline justify-between gap-2 border-b border-[#151823] py-1">
                    <span className="text-[0.75rem] text-[#7b8192]">{b.label}</span>
                    <span className="text-right font-mono text-[0.75rem] text-[#d8dce6]">{b.value}</span>
                  </div>
                ))}
              </div>
              <div className="mt-2 space-y-1 text-[0.75rem] leading-relaxed text-[#8b91a1]">
                <p><span className="text-[#7b8192]">触发：</span>{a.trigger}</p>
                <p><span className="text-[#7b8192]">失效：</span>{a.invalidation}</p>
                <p><span className="text-[#7b8192]">风险：</span>{a.risk}</p>
                <p><span className="text-[#7b8192]">影响：</span>{a.impact}</p>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Button tone="primary" onClick={() => void record(a, 'adopted')} disabled={Boolean(saved[a.id])}>{saved[a.id] === 'adopted' ? '已记录采用' : '记录采用'}</Button>
                <Button onClick={() => void record(a, 'ignored')} disabled={Boolean(saved[a.id])}>{saved[a.id] === 'ignored' ? '已记录忽略' : '忽略'}</Button>
                {saved[a.id] && <span className="text-[0.75rem] text-[#3dd9a4]">已写入决策日志</span>}
              </div>
            </article>
          ))}
        </div>
      </Panel>
    </div>
  );
}

function JournalPanel({ entries }: { entries: DecisionEntry[] }) {
  const addDecision = useDecisionStore((s) => s.add);
  const remove = useDecisionStore((s) => s.remove);
  const setStatus = useDecisionStore((s) => s.setStatus);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ title: '', object: '', action: '', trigger: '', invalidation: '', risk: '', reviewAt: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10) });
  const [note, setNote] = useState('');

  async function save() {
    if (!form.title.trim()) return;
    await addDecision({
      title: form.title.trim(),
      object: form.object.trim() || '组合',
      action: form.action.trim() || form.title.trim(),
      kind: 'manual',
      basis: [],
      trigger: form.trigger || '—',
      invalidation: form.invalidation || '—',
      risk: form.risk || '—',
      status: 'pending',
      reviewAt: form.reviewAt,
    });
    setOpen(false);
    setForm({ title: '', object: '', action: '', trigger: '', invalidation: '', risk: '', reviewAt: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10) });
    setNote('已保存');
  }

  return (
    <div className="space-y-4">
      <Panel
        title="决策日志"
        subtitle="每条记录保留当时的数据快照与失效条件；采用/忽略都可以在这里补记。"
        actions={<Button tone="primary" onClick={() => setOpen((v) => !v)}>{open ? '收起' : '新增记录'}</Button>}
      >
        {open && (
          <div className="mb-3 rounded border border-[#2a3040] bg-[#0b0d13] p-3">
            <div className="grid gap-2 md:grid-cols-2">
              <Field label="判断 / 标题"><input className={inputCls} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
              <Field label="对象"><input className={inputCls} value={form.object} onChange={(e) => setForm({ ...form, object: e.target.value })} /></Field>
              <Field label="动作"><input className={inputCls} value={form.action} onChange={(e) => setForm({ ...form, action: e.target.value })} /></Field>
              <Field label="复查日期"><input type="date" className={inputCls} value={form.reviewAt} onChange={(e) => setForm({ ...form, reviewAt: e.target.value })} /></Field>
              <Field label="触发条件"><input className={inputCls} value={form.trigger} onChange={(e) => setForm({ ...form, trigger: e.target.value })} /></Field>
              <Field label="失效条件"><input className={inputCls} value={form.invalidation} onChange={(e) => setForm({ ...form, invalidation: e.target.value })} /></Field>
            </div>
            <Field label="风险 / 相反证据" className="mt-2"><input className={inputCls} value={form.risk} onChange={(e) => setForm({ ...form, risk: e.target.value })} /></Field>
            <div className="mt-2 flex items-center gap-2">
              <Button tone="primary" onClick={() => void save()} disabled={!form.title.trim()}>保存</Button>
              {note && <span className="text-[0.75rem] text-[#3dd9a4]">{note}</span>}
            </div>
          </div>
        )}

        {entries.length === 0 ? (
          <Empty>还没有决策记录。今日页的动作卡可以一键写入，也可以在这里手写一条。</Empty>
        ) : (
          <div className="space-y-2">
            {entries.map((e) => (
              <details key={e.id} className="rounded border border-[#1a1d26] bg-[#0b0d13] px-3 py-2">
                <summary className="flex cursor-pointer flex-wrap items-center gap-2">
                  <span className="min-w-0 flex-1 text-[0.875rem] text-[#d8dce6]">{e.title}</span>
                  <Pill tone={e.status === 'adopted' ? 'good' : e.status === 'ignored' ? 'neutral' : e.status === 'done' ? 'info' : 'warn'}>
                    {e.status === 'adopted' ? '已采用' : e.status === 'ignored' ? '已忽略' : e.status === 'done' ? '已复盘' : '待处理'}
                  </Pill>
                  <span className="text-[0.75rem] text-[#7b8192]">复查 {e.reviewAt}</span>
                </summary>
                <div className="mt-2 space-y-2">
                  <p className="text-[0.8125rem] text-[#aeb4c2]">对象：{e.object} · 动作：{e.action}</p>
                  <p className="text-[0.75rem] text-[#8b91a1]">创建 {e.createdAt.slice(0, 16).replace('T', ' ')} {e.ruleId ? `· 规则 ${e.ruleId}` : ''}</p>
                  <div className="grid gap-1 sm:grid-cols-2">
                    {e.basis.length === 0 ? <p className="text-[0.75rem] text-[#6b7180]">没有自动证据快照（手写记录）。</p> : e.basis.map((b, i) => (
                      <div key={`${b.label}-${i}`} className="flex items-baseline justify-between gap-2 border-b border-[#151823] py-1">
                        <span className="text-[0.75rem] text-[#7b8192]">{b.label}{b.asOf ? ` · ${b.asOf}` : ''}{b.source ? ` · ${b.source}` : ''}</span>
                        <span className="text-right font-mono text-[0.75rem] text-[#d8dce6]">{b.value}</span>
                      </div>
                    ))}
                  </div>
                  <div className="space-y-1 text-[0.75rem] leading-relaxed text-[#8b91a1]">
                    <p>触发：{e.trigger}</p>
                    <p>失效：{e.invalidation}</p>
                    <p>风险：{e.risk}</p>
                    {e.impact && <p>影响：{e.impact}</p>}
                  </div>
                  {e.outcome && (
                    <p className="text-[0.75rem] text-[#8fb0ff]">复盘：{OUTCOME_LABEL[e.outcome]}{e.reviewNote ? ` · ${e.reviewNote}` : ''}</p>
                  )}
                  <div className="flex flex-wrap gap-1">
                    {e.status === 'pending' && (
                      <>
                        <Button tone="ghost" onClick={() => void setStatus(e.id, 'adopted')}>标记采用</Button>
                        <Button tone="ghost" onClick={() => void setStatus(e.id, 'ignored')}>标记忽略</Button>
                      </>
                    )}
                    <Button tone="ghost" onClick={() => { if (window.confirm('删除这条记录？')) void remove(e.id); }}>删除</Button>
                  </div>
                </div>
              </details>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}

function ReviewPanel({
  entries,
  due,
  stats,
  perf,
  linked,
}: {
  entries: DecisionEntry[];
  due: DecisionEntry[];
  stats: ReturnType<typeof outcomeStats>;
  perf: ReturnType<typeof tradePerformance>;
  linked: ReturnType<typeof linkDecisionsToTrades>;
}) {
  const review = useDecisionStore((s) => s.review);
  const [drafts, setDrafts] = useState<Record<string, { outcome: DecisionOutcome; note: string }>>({});
  const attribution = useMemo(() => {
    const bySource = new Map<string, { total: number; correct: number }>();
    for (const entry of entries.filter((e) => e.outcome)) {
      const key = entry.ruleId ? `规则 ${entry.ruleId}` : entry.kind === 'plan' ? '仓位计划' : '手工记录';
      const row = bySource.get(key) ?? { total: 0, correct: 0 };
      row.total += 1;
      if (entry.outcome === 'correct') row.correct += 1;
      bySource.set(key, row);
    }
    const pnlOf = (rows: typeof linked) => rows.reduce((sum, row) => sum + row.trades.reduce((s, t) => s + (t.realizedPnl ?? 0), 0), 0);
    const precise = linked.filter((l) => l.trades.length > 0 && !l.isInferred);
    const inferred = linked.filter((l) => l.trades.length > 0 && l.isInferred);
    return {
      bySource: [...bySource.entries()].sort((a, b) => b[1].total - a[1].total),
      precise: precise.length,
      inferred: inferred.length,
      precisePnl: pnlOf(precise),
      inferredPnl: pnlOf(inferred),
    };
  }, [entries, linked]);

  return (
    <div className="space-y-4">
      <Panel title="复盘概览" subtitle="分类统计，不用单次盈亏评价规则好坏。">
        <div className="grid gap-2 sm:grid-cols-3 xl:grid-cols-6">
          <Metric label="已复盘" value={String(stats.reviewed)} note={`共 ${stats.total} 条`} />
          {(Object.keys(OUTCOME_LABEL) as DecisionOutcome[]).map((k) => (
            <Metric key={k} label={OUTCOME_LABEL[k]} value={String(stats.byOutcome[k])} note="条" />
          ))}
        </div>
      </Panel>

      <Panel
        title="交易绩效（来自已实现流水）"
        subtitle="胜率、盈亏比与期望值只统计已卖出的成交；样本不足时不下结论，且不与判断归因混为一谈。"
      >
        <div className="grid gap-2 sm:grid-cols-3 xl:grid-cols-6">
          <Metric label="已闭合" value={String(perf.closedTrades)} note="卖出流水" />
          <Metric label="胜率" value={perf.winRate == null ? '—' : `${perf.winRate.toFixed(1)}%`} note={perf.insufficient ? '样本不足' : `${perf.wins} 胜 / ${perf.losses} 负`} />
          <Metric label="盈亏比" value={perf.profitFactor == null ? '—' : perf.profitFactor.toFixed(2)} note="总盈利 / 总亏损" />
          <Metric label="期望值" value={perf.expectancy == null ? '—' : perf.expectancy.toFixed(2)} note="每笔平均已实现盈亏" />
          <Metric label="平均盈利" value={perf.avgWin == null ? '—' : perf.avgWin.toFixed(2)} note="含费用" />
          <Metric label="平均亏损" value={perf.avgLoss == null ? '—' : perf.avgLoss.toFixed(2)} note="含费用" />
        </div>
        <p className="mt-2 text-[0.75rem] text-[#8b91a1]">{perf.note} · 已实现合计 {perf.totalRealizedPnl.toFixed(2)}</p>
        {linked.some((l) => l.trades.length > 0) && (
          <p className="mt-1 text-[0.75rem] text-[#6b7180]">
            {linked.filter((l) => l.trades.length > 0).length} 条决策已关联到成交流水（{linked.filter((l) => l.trades.length > 0 && !l.isInferred).length} 条按计划号精确关联，其余为同标的 30 天内推断关联）。
          </p>
        )}
      </Panel>

      <Panel title="交叉归因" subtitle="按决策来源看判断命中，按关联强度看已实现盈亏；样本少时只作为线索，不下规则优劣结论。">
        {attribution.bySource.length === 0 ? (
          <Empty>还没有已复盘决策，无法归因。</Empty>
        ) : (
          <ul className="space-y-1 text-[0.8125rem]">
            {attribution.bySource.map(([key, row]) => (
              <li key={key} className="flex flex-wrap items-center gap-2">
                <span className="text-[#d8dce6]">{key}</span>
                <span className="font-mono text-[#8fb0ff]">{row.correct}/{row.total} 判断成立</span>
                <span className="text-[#6b7180]">{row.total ? `${((row.correct / row.total) * 100).toFixed(0)}%` : '—'}</span>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <KeyValue label="按计划号精确关联" value={`${attribution.precise} 条 · 已实现 ${attribution.precisePnl.toFixed(0)}`} />
          <KeyValue label="同标的推断关联" value={`${attribution.inferred} 条 · 已实现 ${attribution.inferredPnl.toFixed(0)}`} />
        </div>
      </Panel>

      <Panel title="到期复查" subtitle="到期只表示需要回看，不代表必须改变动作。">
        {due.length === 0 ? (
          <Empty>没有到期记录。</Empty>
        ) : (
          <div className="space-y-3">
            {due.map((e) => {
              const draft = drafts[e.id] ?? { outcome: 'correct' as DecisionOutcome, note: '' };
              return (
                <div key={e.id} className="rounded border border-[#1a1d26] bg-[#0b0d13] p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[0.875rem] text-[#d8dce6]">{e.title}</span>
                    <span className="text-[0.75rem] text-[#f7b267]">应复查 {e.reviewAt}</span>
                  </div>
                  <p className="mt-1 text-[0.75rem] text-[#8b91a1]">对象 {e.object} · 动作 {e.action} · 失效条件 {e.invalidation}</p>
                  <div className="mt-2 grid gap-2 md:grid-cols-[12rem_1fr_auto] md:items-end">
                    <Field label="结论分类">
                      <select
                        className={inputCls}
                        value={draft.outcome}
                        onChange={(ev) => setDrafts({ ...drafts, [e.id]: { ...draft, outcome: ev.target.value as DecisionOutcome } })}
                      >
                        {(Object.keys(OUTCOME_LABEL) as DecisionOutcome[]).map((k) => (
                          <option key={k} value={k}>{OUTCOME_LABEL[k]}</option>
                        ))}
                      </select>
                    </Field>
                    <Field label="发生了什么 / 为什么">
                      <input
                        className={inputCls}
                        value={draft.note}
                        onChange={(ev) => setDrafts({ ...drafts, [e.id]: { ...draft, note: ev.target.value } })}
                        placeholder="事实、执行偏差、数据问题或纯随机"
                      />
                    </Field>
                    <Button tone="primary" onClick={() => void review(e.id, draft.outcome, draft.note)}>保存复盘</Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Panel>

      <Panel title="已复盘记录" subtitle="保留判断、执行与数据质量的区别，供后续规则复盘。">
        {entries.filter((e) => e.outcome).length === 0 ? (
          <Empty>还没有已复盘记录。</Empty>
        ) : (
          <div className="space-y-2">
            {entries.filter((e) => e.outcome).map((e) => (
              <div key={e.id} className="rounded border border-[#1a1d26] bg-[#0b0d13] px-3 py-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[0.875rem] text-[#d8dce6]">{e.title}</span>
                  <div className="flex gap-2">
                    <Pill tone={e.outcome === 'correct' ? 'good' : e.outcome === 'data_issue' ? 'warn' : e.outcome === 'random' ? 'neutral' : 'bad'}>
                      {e.outcome ? OUTCOME_LABEL[e.outcome] : '—'}
                    </Pill>
                    <span className="text-[0.75rem] text-[#7b8192]">{e.reviewedAt ?? ''}</span>
                  </div>
                </div>
                {e.reviewNote && <p className="mt-1 text-[0.75rem] text-[#8b91a1]">{e.reviewNote}</p>}
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}

function Metric({ label, value, note, tone = 'neutral' }: { label: string; value: string; note: string; tone?: 'neutral' | 'good' | 'bad' | 'warn' }) {
  return (
    <div className="rounded border border-[#1a1d26] bg-[#0b0d13] p-3">
      <div className="text-[0.75rem] text-[#7b8192]">{label}</div>
      <div className={`mt-1 font-mono text-[1.125rem] font-semibold ${toneText(tone)}`}>{value}</div>
      <div className="mt-0.5 text-[0.75rem] text-[#6b7180]">{note}</div>
    </div>
  );
}

function Exposure({ label, weight }: { label: string; weight: number }) {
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

function Quality({ label, value, total }: { label: string; value: number; total: number }) {
  const tone = value === 0 ? 'good' : value / Math.max(1, total) > 0.5 ? 'bad' : 'warn';
  return (
    <div className="rounded border border-[#1a1d26] bg-[#0b0d13] p-2.5">
      <div className="text-[0.75rem] text-[#8b91a1]">{label}</div>
      <div className={`mt-1 font-mono text-[1rem] ${toneText(tone)}`}>{value} / {total}</div>
    </div>
  );
}
