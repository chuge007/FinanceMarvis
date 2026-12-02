/**
 * 做T方法选择：先过门禁，再用真实分钟/日线数据评估方法适配度。
 *
 * 硬约束（项目既定规则）：
 *  - 日线数据不生成日内买卖点；只有真实分钟线可用时才展示日内位置；
 *  - 可卖底仓 = 总持仓 - 今日买入 - 冻结 - 已挂卖单；A股当日买入不可卖；
 *  - 不做裸空；覆盖不了费用与滑点、停牌/涨跌停、行情陈旧时不生成T提示；
 *  - 只做方法与风险预算辅助，不接券商、不自动下单。
 */
import { useEffect, useMemo, useState } from 'react';
import { apiGet } from '../../core/data/client';
import type { StockCandle } from '../../services/api';
import { OverlayChart } from '../../core/charts/OverlayChart';
import { Button, Field, KeyValue, Panel, Pill, inputCls } from '../../shared/ui';
import type { Market } from '../../stores/useAppStore';
import { fetchBars, fetchLiveQuote, priceMetrics, type LiveQuote } from './data';

interface MinuteRow { time: string; open: number; high: number; low: number; close: number; volume: number }
interface IntradayResp {
  available: boolean;
  symbol: string;
  frequency: string;
  realtime: boolean;
  delayed?: boolean;
  rows: MinuteRow[];
  quote?: unknown;
}

type MethodId = 'positive' | 'reverse' | 'vwap' | 'grid' | 'none';
interface Method {
  id: MethodId;
  name: string;
  rule: string;
  fit: number | null;
  note: string;
}

const QUICK: Record<Market, string[]> = { CN: ['600519', '000858', '300750'], US: ['AAPL', 'NVDA', 'TSLA'] };
const fmt = (v: number | null | undefined, d = 1, suffix = '') => (v == null || !Number.isFinite(v) ? '—' : `${v.toFixed(d)}${suffix}`);

export function TTradingTab({ market, symbol, onSymbolChange }: { market: Market; symbol: string; onSymbolChange: (s: string) => void }) {
  const [input, setInput] = useState(symbol);
  const [quote, setQuote] = useState<LiveQuote | null>(null);
  const [daily, setDaily] = useState<StockCandle[]>([]);
  const [minute, setMinute] = useState<MinuteRow[]>([]);
  const [minuteMeta, setMinuteMeta] = useState<{ frequency: string; realtime: boolean; available: boolean } | null>(null);
  const [loading, setLoading] = useState(false);
  const [holdings, setHoldings] = useState(0);
  const [todayBought, setTodayBought] = useState(0);
  const [frozen, setFrozen] = useState(0);
  const [pendingSell, setPendingSell] = useState(0);
  const [tCap, setTCap] = useState(0);
  const [riskBudget, setRiskBudget] = useState(5000);
  const [feeBps, setFeeBps] = useState(3);
  const [slippageBps, setSlippageBps] = useState(2);

  useEffect(() => { setInput(symbol); }, [symbol]);
  const active = (symbol || input).replace(/^(sh|sz|bj)/i, '');

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    setLoading(true);
    Promise.all([
      fetchLiveQuote(active, market).catch(() => null),
      fetchBars(active, market, '1y').catch(() => []),
      market === 'CN'
        ? apiGet<IntradayResp>('/intraday/bars', { symbol: active, interval: '1m' }, 30_000).catch(() => null)
        : Promise.resolve(null),
    ]).then(([q, d, m]) => {
      if (cancelled) return;
      setQuote(q);
      setDaily(d);
      setMinute(m?.data?.rows ?? []);
      setMinuteMeta(m ? { frequency: m.data.frequency, realtime: Boolean(m.data.realtime), available: Boolean(m.data.available) } : { frequency: '—', realtime: false, available: false });
    }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [active, market]);

  const metrics = useMemo(() => priceMetrics(active, daily), [active, daily]);
  const sellable = Math.max(0, holdings - todayBought - frozen - pendingSell);
  const maxQty = Math.max(0, Math.min(sellable, tCap > 0 ? tCap : sellable));
  const price = quote?.price ?? metrics.lastClose;
  const costPerShare = price != null ? price * ((feeBps + slippageBps) / 10_000) * 2 : null;
  const budgetQty = price != null && price > 0 ? Math.floor(riskBudget / price) : 0;
  const feasibleQty = Math.max(0, Math.min(maxQty, budgetQty));
  // 用真实振幅估计一次 T 的价差空间；这不是预测，只是历史波动尺度。
  const spreadEstimate = metrics.amplitude20 != null ? price != null ? price * (metrics.amplitude20 / 100) * 0.4 : null : null;
  const netPerShare = spreadEstimate != null && costPerShare != null ? spreadEstimate - costPerShare : null;
  const netTotal = netPerShare != null ? netPerShare * feasibleQty : null;

  const hasMinute = minute.length >= 20 && minuteMeta?.available === true;
  const stale = quote?.time ? (() => {
    const t = quote.time.replace(/^(\d{4})(\d{2})(\d{2})/, '$1-$2-$3');
    const ts = Date.parse(t);
    return Number.isFinite(ts) ? Date.now() - ts > 15 * 60_000 : false;
  })() : false;
  const blocked: string[] = [];
  if (!hasMinute) blocked.push(minuteMeta && minuteMeta.frequency === '5m' ? '只有 5 分钟历史，日内价位精度不足' : '未取到真实分钟数据（日线不得生成买卖点）');
  if (sellable <= 0) blocked.push('可卖底仓为 0；当日买入份额不可卖');
  if (!quote) blocked.push('实时行情不可得');
  if (stale) blocked.push('行情时间陈旧，超过 15 分钟');
  if (market === 'US') blocked.push('美股日内权限与盘前盘后规则未接入，本页只给方法框架');
  if (netPerShare != null && netPerShare <= 0) blocked.push('估计价差覆盖不了双边费用与滑点');

  const minuteSeries = useMemo(() => [{
    id: 'minute', label: `${active} 真实分钟收盘`, values: minute.map((r) => r.close), color: '#4078ff',
  }], [active, minute]);

  const methods: Method[] = useMemo(() => {
    const amp = metrics.amplitude20;
    const vol = metrics.vol60;
    const trend = metrics.trendUp;
    const liquidity = market === 'CN' ? quote?.turnover ?? null : null;
    const base = amp == null || vol == null ? null : Math.round(Math.max(0, Math.min(100,
      30 + Math.min(30, amp * 5) + Math.min(20, (1 / Math.max(0.1, vol)) * 6) + (trend === true ? 10 : 0) + (liquidity != null && liquidity > 1 ? 10 : 0),
    )));
    return [
      {
        id: 'positive',
        name: '正T：先买后卖等量旧底仓',
        rule: '盘中低位用现金买入，等反弹卖出等量旧底仓；今日新买份额交收前不可卖。',
        fit: base == null || trend !== true ? null : Math.min(100, base + 5),
        note: '需要可用现金 + 可卖底仓，且日内有足够振幅；上涨趋势中更常见。',
      },
      {
        id: 'reverse',
        name: '反T：先卖底仓再买回',
        rule: '冲高先卖已有底仓，回落买回；不是无持仓做空，默认禁止裸空。',
        fit: base == null || trend !== false ? null : Math.min(100, base + 5),
        note: '需要可卖底仓；弱趋势或高波动标的更适合，但踏空风险更高。',
      },
      {
        id: 'vwap',
        name: '分时均价线回归',
        rule: '只按真实分钟均价与成交量判断偏离，均价上方减T仓、下方补回；分钟数据缺失时不启用。',
        fit: !hasMinute || amp == null ? null : Math.round(Math.max(0, Math.min(100, 35 + Math.min(35, amp * 4) + (minute.length > 200 ? 15 : 5)))),
        note: '项目规则：没有分钟数据就不给日内价位；本页不生成具体买卖点。',
      },
      {
        id: 'grid',
        name: '区间网格做T',
        rule: '在真实日内区间内分档回转；趋势突破时停止，避免卖飞或越补越多。',
        fit: !hasMinute || amp == null || trend === true ? null : Math.round(Math.max(0, Math.min(100, 30 + Math.min(40, amp * 5)))),
        note: '适合横盘、振幅足够、流动性好的标的；趋势行情不适用。',
      },
      {
        id: 'none',
        name: '不做T（默认）',
        rule: '门禁未过就保持底仓不动，不为了做T而做T。',
        fit: blocked.length ? 100 : 20,
        note: '可卖底仓不足、无分钟数据、行情陈旧、费用无法覆盖时选这个。',
      },
    ];
  }, [metrics.amplitude20, metrics.vol60, metrics.trendUp, quote?.turnover, hasMinute, minute.length, market, blocked.length]);

  const ranked = [...methods].sort((a, b) => (b.fit ?? -1) - (a.fit ?? -1));

  function open() {
    const v = input.trim();
    if (v) onSymbolChange(v);
  }

  return (
    <div className="space-y-4">
      <Panel
        title="做T标的与数据门禁"
        subtitle="先看分钟数据、可卖底仓、行情时效与成本覆盖；任何一项不过关都不生成T提示。"
        actions={loading ? <Pill tone="warn">取数中…</Pill> : <Pill tone={blocked.length ? 'warn' : 'good'}>{blocked.length ? `${blocked.length} 项未过` : '门禁通过'}</Pill>}
      >
        <div className="flex flex-wrap items-end gap-2">
          <Field label="代码" className="min-w-[14rem] flex-1">
            <input className={inputCls} value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') open(); }} placeholder={market === 'CN' ? '600519' : 'AAPL'} />
          </Field>
          <Button tone="primary" onClick={open} disabled={!input.trim()}>评估该标的</Button>
          {QUICK[market].map((c) => <Button key={c} tone="ghost" onClick={() => onSymbolChange(c)}>{c}</Button>)}
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          <KeyValue label="日线样本" value={`${daily.length} 根 · 截至 ${metrics.lastDate ?? '—'}`} />
          <KeyValue label="分钟数据" value={minuteMeta ? `${minute.length} 根 ${minuteMeta.frequency}${minuteMeta.realtime ? '（实时）' : '（历史）'}` : '未接入'} tone={hasMinute ? 'good' : 'warn'} />
          <KeyValue label="20日平均振幅" value={fmt(metrics.amplitude20, 2, '%')} />
          <KeyValue label="60日年化波动" value={metrics.vol60 == null ? '—' : fmt(metrics.vol60 * 100, 1, '%')} />
        </div>
        {blocked.length > 0 && (
          <div className="mt-3 rounded border border-[#f59e4b]/30 bg-[#f59e4b]/5 p-3">
            <div className="text-[0.8125rem] text-[#f7b267]">当前不生成做T提示，原因：</div>
            <ul className="mt-1 space-y-1 text-[0.75rem] leading-relaxed text-[#aeb4c2]">
              {blocked.map((b) => <li key={b}>· {b}</li>)}
            </ul>
          </div>
        )}
        {minute.length > 0 && (
          <div className="mt-3">
            <div className="mb-1 text-[0.75rem] text-[#8b91a1]">真实分钟走势（仅用于观察，不自动标注买卖点）</div>
            <OverlayChart dates={minute.map((r) => r.time)} series={minuteSeries} height="13rem" yLabel="分钟收盘" emptyText="分钟数据不足" />
          </div>
        )}
      </Panel>

      <div className="grid gap-4 xl:grid-cols-[22rem_minmax(0,1fr)]">
        <Panel title="可卖底仓与风险预算" subtitle="A股当日买入交收前不可卖；可卖数量逐只计算，不把所有 ETF/股票统一标成 T+0。">
          <div className="grid gap-2 sm:grid-cols-2">
            <Field label="总持仓（股）"><input className={inputCls} value={holdings} onChange={(e) => setHoldings(Math.max(0, Number(e.target.value)))} inputMode="numeric" /></Field>
            <Field label="今日买入（股）"><input className={inputCls} value={todayBought} onChange={(e) => setTodayBought(Math.max(0, Number(e.target.value)))} inputMode="numeric" /></Field>
            <Field label="冻结（股）"><input className={inputCls} value={frozen} onChange={(e) => setFrozen(Math.max(0, Number(e.target.value)))} inputMode="numeric" /></Field>
            <Field label="已挂卖单（股）"><input className={inputCls} value={pendingSell} onChange={(e) => setPendingSell(Math.max(0, Number(e.target.value)))} inputMode="numeric" /></Field>
            <Field label="个人T仓上限（股）"><input className={inputCls} value={tCap} onChange={(e) => setTCap(Math.max(0, Number(e.target.value)))} inputMode="numeric" /></Field>
            <Field label="风险预算（元）"><input className={inputCls} value={riskBudget} onChange={(e) => setRiskBudget(Math.max(0, Number(e.target.value)))} inputMode="numeric" /></Field>
            <Field label="费用 bps/边"><input className={inputCls} value={feeBps} onChange={(e) => setFeeBps(Math.max(0, Number(e.target.value)))} inputMode="numeric" /></Field>
            <Field label="滑点 bps/边"><input className={inputCls} value={slippageBps} onChange={(e) => setSlippageBps(Math.max(0, Number(e.target.value)))} inputMode="numeric" /></Field>
          </div>
          <div className="mt-3 space-y-1">
            <KeyValue label="可卖底仓" value={`${sellable} 股`} tone={sellable > 0 ? 'good' : 'warn'} />
            <KeyValue label="T数量上限" value={`${feasibleQty} 股`} />
            <KeyValue label="双边成本/股" value={fmt(costPerShare, 3, ' 元')} />
            <KeyValue label="估计价差/股" value={fmt(spreadEstimate, 3, ' 元')} />
            <KeyValue label="预期净T收益" value={netTotal == null ? '—' : `${netTotal >= 0 ? '+' : ''}${netTotal.toFixed(1)} 元`} tone={netTotal != null && netTotal > 0 ? 'bad' : 'good'} />
          </div>
          <p className="mt-2 text-[0.75rem] leading-relaxed text-[#6b7180]">
            价差用真实 20 日平均振幅的 40% 作为尺度估计，不是预测；零和负收益时不生成提示。T 收益与底仓成本分开记录。
          </p>
        </Panel>

        <Panel title="方法适配度排序" subtitle="分数由真实振幅、波动率、趋势方向与分钟数据覆盖计算；门禁未过时「不做T」优先。">
          <div className="space-y-2">
            {ranked.map((m) => (
              <div key={m.id} className={`rounded border p-2.5 ${m.id === ranked[0].id ? 'border-[#4078ff]/50 bg-[#4078ff]/5' : 'border-[#1a1d26] bg-[#0b0d13]'}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[0.875rem] text-[#e4e8f0]">{m.name}</span>
                  <Pill tone={m.fit == null ? 'missing' : m.fit >= 60 ? 'good' : m.fit >= 40 ? 'warn' : 'neutral'}>
                    {m.fit == null ? '数据不足，不评分' : `适配 ${m.fit}`}
                  </Pill>
                </div>
                <p className="mt-1 text-[0.8125rem] leading-relaxed text-[#aeb4c2]">{m.rule}</p>
                <p className="mt-1 text-[0.75rem] leading-relaxed text-[#6b7180]">{m.note}</p>
              </div>
            ))}
          </div>
          <div className="mt-3 rounded border border-[#2a3040] bg-[#0b0d13] p-3 text-[0.75rem] leading-relaxed text-[#8b91a1]">
            <p>正T = 现金买入 + 卖出等量旧底仓；反T = 先卖底仓再买回，不是裸空。两者都要求可卖底仓与整手（A股 100 股）。</p>
            <p className="mt-1">真实做T回测需分钟数据 + T+1 可卖量 + 涨跌停/停牌/部分成交；仅有日线时不生成日内买卖点。</p>
            <p className="mt-1 text-[#f7b267]">本页只做方法选择与预算核算，不接券商、不自动下单、不构成投资建议。</p>
          </div>
        </Panel>
      </div>
    </div>
  );
}
