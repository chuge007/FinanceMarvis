/**
 * 个股深度研究：财务 / 估值 / 资金流 / 新闻情绪 / 多空力量 / 趋势信号。
 *
 * 所有读数都带来源与时间；没有取到的项目直接显示缺口，不生成模拟值。
 * 多空力量是观察指标，不是买卖指令；趋势信号附置信度与风险，并列出依据。
 */
import { useEffect, useMemo, useState } from 'react';
import type { StockCandle } from '../../services/api';
import { OverlayChart } from '../../core/charts/OverlayChart';
import { Button, Empty, Field, KeyValue, Panel, Pill, inputCls } from '../../shared/ui';
import { QuickWatchButton } from '../../shared/components/QuickWatchButton';
import type { Market } from '../../stores/useAppStore';
import {
  fetchBars,
  fetchLiveQuote,
  fetchStockFlow,
  fetchStockNews,
  fetchUniverse,
  priceMetrics,
  signalOf,
  type FlowPoint,
  type LiveQuote,
  type NewsHit,
  type UniverseRow,
} from './data';

const fmt = (v: number | null | undefined, d = 2, suffix = '') => (v == null || !Number.isFinite(v) ? '—' : `${v.toFixed(d)}${suffix}`);
const QUICK: Record<Market, string[]> = { CN: ['600519', '000858', '300750', '601318'], US: ['AAPL', 'NVDA', 'MSFT', 'TSLA'] };

export function StockResearchTab({ market, symbol, onSymbolChange }: { market: Market; symbol: string; onSymbolChange: (s: string) => void }) {
  const [input, setInput] = useState(symbol);
  const [quote, setQuote] = useState<LiveQuote | null>(null);
  const [bars, setBars] = useState<StockCandle[]>([]);
  const [flows, setFlows] = useState<FlowPoint[]>([]);
  const [news, setNews] = useState<NewsHit[]>([]);
  const [fundamental, setFundamental] = useState<UniverseRow | null>(null);
  const [loading, setLoading] = useState(false);
  const [notes, setNotes] = useState<string[]>([]);

  useEffect(() => { setInput(symbol); }, [symbol]);

  const active = (symbol || input).replace(/^(sh|sz|bj)/i, '');

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    setLoading(true);
    setNotes([]);
    Promise.all([
      fetchLiveQuote(active, market).catch(() => null),
      fetchBars(active, market, '2y').catch(() => []),
      fetchStockFlow(active, market).catch(() => []),
      market === 'CN' ? fetchUniverse('all', market, 500, active).catch(() => null) : Promise.resolve(null),
    ]).then(async ([q, b, f, u]) => {
      if (cancelled) return;
      setQuote(q);
      setBars(b);
      setFlows(f);
      const row = u?.rows?.find((r) => r.symbol === active || r.code === active) ?? null;
      setFundamental(row);
      const missing: string[] = [];
      if (!q) missing.push('实时行情/五档未取到');
      if (!b.length) missing.push('真实日线未取到');
      if (market === 'CN' && !f.length) missing.push('东财个股资金流未取到');
      if (market === 'CN' && !row) missing.push('批量财务未覆盖该标的');
      if (market === 'US') missing.push('美股财务批量与五档未接入，保留入口并标缺');
      const hits = await fetchStockNews(market === 'CN' ? (row?.name ?? q?.name ?? active) : (q?.name ?? active), active).catch(() => []);
      if (cancelled) return;
      setNews(hits);
      if (market === 'CN' && !hits.length) missing.push('未检索到命中该标的的真实快讯，情绪不评分');
      setNotes(missing);
    }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [active, market]);

  const metrics = useMemo(() => priceMetrics(active, bars), [active, bars]);
  const signal = useMemo(() => signalOf(metrics, quote, news), [metrics, quote, news]);
  const priceSeries = useMemo(() => [{
    id: 'close',
    label: `${active} 前复权收盘`,
    values: bars.map((b) => b.close),
    color: '#4078ff',
  }], [active, bars]);
  const flowSeries = useMemo(() => {
    let acc = 0;
    const cum = flows.map((p) => { acc += p.mainNet ?? 0; return acc / 1e8; });
    return [{ id: 'flow', label: '主力净流入累计（亿元）', values: cum, color: '#20c4d8' }];
  }, [flows]);

  const obv = useMemo(() => {
    if (market !== 'US' || bars.length < 2) return [];
    let acc = 0;
    return bars.map((b, i) => {
      if (i > 0) acc += Math.sign(b.close - bars[i - 1].close) * b.volume;
      return { date: b.time, value: acc / 1e6 };
    });
  }, [market, bars]);
  const obv20 = obv.length >= 2 ? obv[obv.length - 1].value - obv[Math.max(0, obv.length - 21)].value : null;

  const bidVol = quote?.bids.reduce((s, b) => s + b.volume, 0) ?? 0;
  const askVol = quote?.asks.reduce((s, a) => s + a.volume, 0) ?? 0;
  const bookRatio = bidVol + askVol > 0 ? bidVol / (bidVol + askVol) : null;
  const flow5 = flows.slice(-5).reduce((s, p) => s + (p.mainNet ?? 0), 0) / 1e8;
  const newsPos = news.filter((n) => n.tone === 'positive').length;
  const newsNeg = news.filter((n) => n.tone === 'negative').length;
  const longShort = [bookRatio != null ? (bookRatio - 0.5) * 2 : null, Number.isFinite(flow5) ? Math.max(-1, Math.min(1, flow5 / 5)) : null, metrics.mom60 != null ? Math.max(-1, Math.min(1, metrics.mom60 * 3)) : null]
    .filter((v): v is number => v != null && Number.isFinite(v));
  const longShortScore = longShort.length ? longShort.reduce((s, v) => s + v, 0) / longShort.length : null;

  function open() {
    const v = input.trim();
    if (v) onSymbolChange(v);
  }

  return (
    <div className="space-y-4">
      <Panel
        title="标的选择"
        subtitle="输入真实代码；A股用 6 位数字，美股用 ticker。数据源与缺口在下方逐项标注。"
        actions={loading ? <Pill tone="warn">取数中…</Pill> : <Pill tone={bars.length ? 'good' : 'missing'}>{bars.length ? `${bars.length} 根日线` : '无日线'}</Pill>}
      >
        <div className="flex flex-wrap items-end gap-2">
          <Field label="代码" className="min-w-[14rem] flex-1">
            <input className={inputCls} value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') open(); }} placeholder={market === 'CN' ? '600519' : 'AAPL'} />
          </Field>
          <Button tone="primary" onClick={open} disabled={!input.trim()}>研究该标的</Button>
          {active && <QuickWatchButton symbol={active} name={active} />}
          {QUICK[market].map((code) => (
            <Button key={code} tone="ghost" onClick={() => onSymbolChange(code)} title={`打开 ${code}`}>{code}</Button>
          ))}
        </div>
        {notes.length > 0 && <p className="mt-2 text-[0.75rem] leading-relaxed text-[#f7b267]">缺口：{notes.join('；')}</p>}
      </Panel>

      {!active ? (
        <Panel title="等待标的"><Empty>输入代码后展示真实财务、行情、资金与情绪。</Empty></Panel>
      ) : (
        <>
          <Panel
            title={`${active} · 行情与估值`}
            subtitle={`实时来源 ${quote?.source ?? '—'} · 报价时间 ${quote?.time ?? '—'} · 日线截至 ${metrics.lastDate ?? '—'}`}
            actions={quote?.changePercent != null ? <Pill tone={quote.changePercent >= 0 ? 'bad' : 'good'}>{fmt(quote.changePercent, 2, '%')}</Pill> : <Pill tone="missing">涨跌缺</Pill>}
          >
            <div className="grid gap-2 sm:grid-cols-3 xl:grid-cols-6">
              <KeyValue label="最新价" value={fmt(quote?.price)} tone={(quote?.changePercent ?? 0) >= 0 ? 'bad' : 'good'} />
              <KeyValue label="PE(TTM/行情)" value={fmt(quote?.pe ?? fundamental?.pe, 2)} />
              <KeyValue label="PB" value={fmt(fundamental?.pb, 2)} />
              <KeyValue label="ROE" value={fmt(fundamental?.roe == null ? null : fundamental.roe * 100, 2, '%')} />
              <KeyValue label="总市值" value={fundamental?.marketCap == null ? '—' : `${(fundamental.marketCap / 1e8).toFixed(1)} 亿`} />
              <KeyValue label="60日年化波动" value={metrics.vol60 == null ? '—' : fmt(metrics.vol60 * 100, 1, '%')} />
            </div>
            <div className="mt-3 grid gap-3 lg:grid-cols-2">
              <div>
                <div className="mb-1 text-[0.75rem] text-[#8b91a1]">前复权收盘（真实日线）</div>
                <OverlayChart dates={bars.map((b) => b.time)} series={priceSeries} height="16rem" yLabel="收盘价" emptyText="真实日线未取到" />
              </div>
              <div>
                <div className="mb-1 text-[0.75rem] text-[#8b91a1]">财务口径 · 报告期 {fundamental?.asOf ?? '—'}</div>
                <div className="grid gap-1 sm:grid-cols-2">
                  <KeyValue label="营业收入" value={fundamental?.revenue == null ? '—' : `${(fundamental.revenue / 1e8).toFixed(2)} 亿`} />
                  <KeyValue label="净利润" value={fundamental?.netProfit == null ? '—' : `${(fundamental.netProfit / 1e8).toFixed(2)} 亿`} />
                  <KeyValue label="毛利率" value={fmt(fundamental?.grossMargin == null ? null : fundamental.grossMargin * 100, 2, '%')} />
                  <KeyValue label="负债率" value={fmt(fundamental?.debtRatio == null ? null : fundamental.debtRatio * 100, 2, '%')} />
                  <KeyValue label="经营现金流" value={fundamental?.operatingCashFlow == null ? '—' : `${(fundamental.operatingCashFlow / 1e8).toFixed(2)} 亿`} />
                  <KeyValue label="利润增速" value={fmt(fundamental?.profitGrowth == null ? null : fundamental.profitGrowth * 100, 2, '%')} />
                </div>
                {!fundamental && <p className="mt-2 text-[0.75rem] text-[#f7b267]">批量财务未覆盖；不填估算值。</p>}
              </div>
            </div>
          </Panel>

          <div className="grid gap-4 xl:grid-cols-[22rem_minmax(0,1fr)]">
            <Panel title="多空力量 · 盘口" subtitle="腾讯真实五档；累计量比只是当下挂单结构，不代表成交意愿。">
              {quote?.bids.length ? (
                <>
                  <div className="space-y-1">
                    {[...quote.asks].reverse().map((a, i) => (
                      <div key={`a${i}`} className="flex items-center gap-2">
                        <span className="w-10 shrink-0 text-[0.75rem] text-[#ff7b80]">卖{5 - i}</span>
                        <div className="h-3 rounded-sm bg-[rgba(229,72,77,0.16)]" style={{ width: `${Math.min(100, (a.volume / Math.max(1, askVol)) * 100 * 5)}%` }} />
                        <span className="ml-auto font-mono text-[0.75rem] text-[#aeb4c2]">{a.price} / {a.volume}</span>
                      </div>
                    ))}
                    <div className="my-1 border-t border-[#2a3040]" />
                    {quote.bids.map((b, i) => (
                      <div key={`b${i}`} className="flex items-center gap-2">
                        <span className="w-10 shrink-0 text-[0.75rem] text-[#3dd9a4]">买{i + 1}</span>
                        <div className="h-3 rounded-sm bg-[rgba(12,166,120,0.16)]" style={{ width: `${Math.min(100, (b.volume / Math.max(1, bidVol)) * 100 * 5)}%` }} />
                        <span className="ml-auto font-mono text-[0.75rem] text-[#aeb4c2]">{b.price} / {b.volume}</span>
                      </div>
                    ))}
                  </div>
                  <div className="mt-3 border-t border-[#1a1d26] pt-2">
                    <KeyValue label="买盘量占比" value={bookRatio == null ? '—' : `${(bookRatio * 100).toFixed(1)}%`} tone={bookRatio != null && bookRatio > 0.5 ? 'bad' : 'good'} />
                    <KeyValue label="卖盘量占比" value={bookRatio == null ? '—' : `${((1 - bookRatio) * 100).toFixed(1)}%`} />
                    <p className="mt-1 text-[0.75rem] text-[#6b7180]">A股五档为免费行情，非 Level-2；撤单与冰山单无法识别。</p>
                  </div>
                </>
              ) : <Empty>五档未取到（美股无该口径），不生成模拟盘口。</Empty>}
            </Panel>

            <div className="space-y-4">
              <Panel title="资金流向" subtitle={market === 'CN' ? '东财主力净流入日线；累计曲线为真实净额求和' : '美股无逐笔主力资金，用真实成交量构造 OBV 量价代理（单位：百万股）'}>
                {flows.length > 0 ? (
                  <>
                    <OverlayChart dates={flows.map((f) => f.date)} series={flowSeries} height="13rem" yLabel="亿元" emptyText="资金流未取到" />
                    <div className="mt-2 grid gap-2 sm:grid-cols-3">
                      <KeyValue label="近 5 日主力净额" value={`${flow5 >= 0 ? '+' : ''}${flow5.toFixed(2)} 亿`} tone={flow5 >= 0 ? 'bad' : 'good'} />
                      <KeyValue label="最新净额" value={`${((flows[flows.length - 1].mainNet ?? 0) / 1e8).toFixed(2)} 亿`} />
                      <KeyValue label="样本天数" value={String(flows.length)} />
                    </div>
                  </>
                ) : obv.length > 0 ? (
                  <>
                    <OverlayChart
                      dates={obv.map((p) => p.date)}
                      series={[{ id: 'obv', label: 'OBV 累计（百万股）', values: obv.map((p) => p.value), color: '#20c4d8' }]}
                      height="13rem"
                      yLabel="百万股"
                      emptyText="成交量不足"
                    />
                    <div className="mt-2 grid gap-2 sm:grid-cols-3">
                      <KeyValue label="OBV 20 日变化" value={obv20 == null ? '—' : `${obv20 >= 0 ? '+' : ''}${obv20.toFixed(1)} 百万股`} tone={obv20 != null && obv20 > 0 ? 'warn' : 'neutral'} />
                      <KeyValue label="样本天数" value={String(obv.length)} />
                      <KeyValue label="口径" value="OBV 量价代理，不是逐笔主力" />
                    </div>
                  </>
                ) : <Empty>未取到真实资金流数据。</Empty>}
              </Panel>

              <Panel title="新闻情绪" subtitle="东财真实快讯标题命中股票名称/代码后按关键词计数；未命中不评分">
                {news.length > 0 ? (
                  <>
                    <div className="flex flex-wrap gap-2">
                      <Pill tone="bad">正面 {newsPos}</Pill>
                      <Pill tone="good">负面 {newsNeg}</Pill>
                      <Pill tone="neutral">中性 {news.length - newsPos - newsNeg}</Pill>
                    </div>
                    <div className="mt-2 max-h-[14rem] space-y-1 overflow-auto">
                      {news.map((n, i) => (
                        <div key={`${n.title}-${i}`} className="border-b border-[#151823] py-1 text-[0.8125rem] leading-relaxed text-[#aeb4c2]">
                          <span className={`mr-2 ${n.tone === 'positive' ? 'text-[#ff7b80]' : n.tone === 'negative' ? 'text-[#3dd9a4]' : 'text-[#7b8192]'}`}>
                            {n.tone === 'positive' ? '正' : n.tone === 'negative' ? '负' : '中'}
                          </span>
                          {n.title}
                          <span className="ml-2 font-mono text-[0.75rem] text-[#6b7180]">{n.time.slice(5, 16)}</span>
                        </div>
                      ))}
                    </div>
                  </>
                ) : <Empty>没有命中该标的的真实快讯，情绪项不参与多空判断。</Empty>}
              </Panel>
            </div>
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            <Panel title="多空比（观察指标）" subtitle="三项真实输入的等权均值：五档买盘占比、近 5 日资金净额、60 日动量；缺项直接剔除。">
              <div className="flex items-baseline gap-3">
                <span className={`font-mono text-[2rem] font-semibold ${longShortScore == null ? 'text-[#7b8192]' : longShortScore > 0.15 ? 'text-[#ff7b80]' : longShortScore < -0.15 ? 'text-[#3dd9a4]' : 'text-[#aeb4c2]'}`}>
                  {longShortScore == null ? '—' : `${longShortScore >= 0 ? '+' : ''}${longShortScore.toFixed(2)}`}
                </span>
                <span className="text-[0.8125rem] text-[#8b91a1]">{longShortScore == null ? '不可判定' : longShortScore > 0.15 ? '偏多' : longShortScore < -0.15 ? '偏空' : '均衡'}</span>
              </div>
              <div className="mt-2 space-y-1 text-[0.75rem] text-[#8b91a1]">
                <div>五档买盘占比：{bookRatio == null ? '缺' : `${(bookRatio * 100).toFixed(1)}%`}</div>
                <div>近 5 日主力净额：{flows.length ? `${flow5.toFixed(2)} 亿` : '缺'}</div>
                <div>60 日动量：{fmt(metrics.mom60 == null ? null : metrics.mom60 * 100, 1, '%')}</div>
              </div>
              <p className="mt-2 text-[0.75rem] leading-relaxed text-[#f7b267]">该值只汇总当下可观测的多空证据，不是买卖信号；免费五档与东财资金口径都可能滞后。</p>
            </Panel>

            <Panel title="趋势信号 · 置信度与风险" subtitle="由均线、动量、涨跌与新闻票数合成；置信度随一致度与样本长度上升，上限 92%。">
              <div className="flex flex-wrap items-baseline gap-3">
                <span className="text-[1.25rem] font-semibold text-[#e4e8f0]">{signal.direction}</span>
                <Pill tone={signal.confidence == null ? 'missing' : signal.confidence >= 65 ? 'info' : 'warn'}>置信度 {signal.confidence == null ? '—' : `${signal.confidence}%`}</Pill>
                <Pill tone={signal.risk === '高' ? 'bad' : signal.risk === '中' ? 'warn' : signal.risk === '低' ? 'good' : 'missing'}>风险 {signal.risk}</Pill>
              </div>
              <ul className="mt-2 space-y-1 text-[0.8125rem] leading-relaxed text-[#aeb4c2]">
                {signal.reasons.map((r) => <li key={r}>· {r}</li>)}
              </ul>
              <div className="mt-2 grid gap-1 sm:grid-cols-3">
                <KeyValue label="MA20" value={fmt(metrics.ma20)} />
                <KeyValue label="MA60" value={fmt(metrics.ma60)} />
                <KeyValue label="区间最大回撤" value={fmt(metrics.maxDD, 1, '%')} />
              </div>
              <p className="mt-2 text-[0.75rem] leading-relaxed text-[#6b7180]">
                这是历史数据的条件归纳，不是未来收益预测；置信度只表示证据一致性，不代表正确概率。
              </p>
            </Panel>
          </div>
        </>
      )}
    </div>
  );
}
