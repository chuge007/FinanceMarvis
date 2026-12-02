/**
 * 日内 / 做 T 门禁面板。
 *
 * 当前没有分钟数据与 OpenD 权限，所以不生成实时计划；
 * 只提供可卖数量与回合成本的手动试算，明确标注“不是信号”。
 */
import { useMemo, useState } from 'react';
import { useAppStore } from '../../stores/useAppStore';
import { apiGet } from '../../core/data/client';
import { computeSellableQuantity, validateTPlan } from '../../core/portfolio/tradeT';
import { Button, Field, KeyValue, MiniSpark, Panel, Pill, inputCls } from '../../shared/ui';

interface Form {
  market: 'CN' | 'US';
  total: string;
  todayBuys: string;
  frozen: string;
  pendingSell: string;
  buyPrice: string;
  sellPrice: string;
  quantity: string;
  fees: string;
  slippageBps: string;
}

const INITIAL: Form = {
  market: 'CN',
  total: '0',
  todayBuys: '0',
  frozen: '0',
  pendingSell: '0',
  buyPrice: '',
  sellPrice: '',
  quantity: '',
  fees: '0',
  slippageBps: '0',
};

interface IntradayBar {
  date: string;
  time: string;
  close: number;
  volume: number;
  amount: number;
}

interface RealtimeQuote {
  symbol: string;
  name: string;
  price: number;
  prevClose: number | null;
  high: number | null;
  low: number | null;
  changePct: number | null;
  volume: number | null;
  asOf: string | null;
  source: string;
}

export function TWorkspace() {
  const navigate = useAppStore((s) => s.navigate);
  const [form, setForm] = useState<Form>(INITIAL);
  const [symbol, setSymbol] = useState('sh600519');
  const [bars, setBars] = useState<IntradayBar[]>([]);
  const [quote, setQuote] = useState<RealtimeQuote | null>(null);
  const [frequency, setFrequency] = useState('1m');
  const [barNote, setBarNote] = useState('');
  const [barLoading, setBarLoading] = useState(false);

  async function loadBars() {
    setBarLoading(true);
    setBarNote('');
    try {
      const [quoteEnv, barsEnv] = await Promise.all([
        apiGet<{ available: boolean } & RealtimeQuote>(`/intraday/quote?symbol=${encodeURIComponent(symbol)}`),
        apiGet<{ available: boolean; frequency: string; rows: IntradayBar[]; quote?: RealtimeQuote | null }>(`/intraday/bars?symbol=${encodeURIComponent(symbol)}&interval=1m`),
      ]);
      setQuote(quoteEnv.data.available ? quoteEnv.data : (barsEnv.data.quote ?? null));
      setBars(barsEnv.data.rows ?? []);
      setFrequency(barsEnv.data.frequency ?? '1m');
      if (!barsEnv.data.available) {
        setBarNote('未取到分钟数据；请检查代码格式或数据源状态。');
      } else if (barsEnv.data.frequency === '5m') {
        setBarNote('腾讯 1 分钟线不可用，已回落到 Baostock 5 分钟历史。');
      }
    } catch (err) {
      setBars([]);
      setQuote(null);
      setBarNote(err instanceof Error ? err.message : '实时行情请求失败');
    } finally {
      setBarLoading(false);
    }
  }

  const sellable = useMemo(() => computeSellableQuantity({
    total: Number(form.total) || 0,
    todayBuys: Number(form.todayBuys) || 0,
    frozen: Number(form.frozen) || 0,
    pendingSell: Number(form.pendingSell) || 0,
  }), [form]);

  const plan = useMemo(() => validateTPlan({
    market: form.market,
    side: 'buy_first',
    sellable,
    buyPrice: form.buyPrice === '' ? null : Number(form.buyPrice),
    sellPrice: form.sellPrice === '' ? null : Number(form.sellPrice),
    quantity: form.quantity === '' ? null : Number(form.quantity),
    fees: Number(form.fees) || 0,
    slippageBps: Number(form.slippageBps) || 0,
    lotSize: form.market === 'CN' ? 100 : 1,
  }), [form, sellable]);

  return (
    <Panel
      title="日内 / 做 T（腾讯实时 + 回放）"
      subtitle="没有分钟数据与 OpenD 权限时，只提供手动成本试算，不生成日内计划、不给买卖点。"
      actions={<Pill tone="warn">未接入实时分钟数据</Pill>}
    >
      <div className="mb-3 rounded border border-[#2a3040] bg-[#0b0d13] p-3 text-[0.75rem] leading-relaxed text-[#8b91a1]">
        <p className="text-[#f7b267]">免费源已接：腾讯实时报价 + 1 分钟线，Baostock 5 分钟回放。手动台账不接券商、不自动下单；OpenD 只用于券商只读盘口，不是本功能前置。</p>
        <p className="mt-1">实时行情约数秒延迟；没有实时数据时自动回落 5 分钟历史，并明确标注。</p>
        <Button tone="ghost" onClick={() => navigate({ page: 'data', dataTab: 'advanced' })}>去数据页查看配置</Button>
      </div>

      <div className="mb-3 rounded border border-[#1a1d26] bg-[#0b0d13] p-3">
        <div className="flex flex-wrap items-end gap-2">
          <Field label="实时/回放代码">
            <input className={inputCls} value={symbol} onChange={(e) => setSymbol(e.target.value)} placeholder="sh600519 / 600519" />
          </Field>
          <Button onClick={() => void loadBars()} disabled={barLoading}>{barLoading ? '加载中…' : '加载实时行情'}</Button>
          <Pill tone="info">{frequency === '5m' ? '5m · 历史回落' : '腾讯实时 · 数秒延迟'}</Pill>
        </div>
        {barNote && <p className="mt-2 text-[0.75rem] text-[#f7b267]">{barNote}</p>}
        {quote && (
          <div className="mt-2 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-[0.8125rem]">
            <span className="text-[#d8dce6]">{quote.name} {quote.symbol}</span>
            <span className={`font-mono text-[1rem] ${quote.changePct != null && quote.changePct >= 0 ? 'text-[#ff7b80]' : 'text-[#3dd9a4]'}`}>{quote.price.toFixed(2)}</span>
            <span className={quote.changePct != null && quote.changePct >= 0 ? 'text-[#ff7b80]' : 'text-[#3dd9a4]'}>
              {quote.changePct == null ? '—' : `${quote.changePct >= 0 ? '+' : ''}${quote.changePct.toFixed(2)}%`}
            </span>
            <span className="text-[#8b91a1]">高 {quote.high?.toFixed(2) ?? '—'} / 低 {quote.low?.toFixed(2) ?? '—'}</span>
            <span className="text-[#6b7180]">截至 {quote.asOf ?? '—'} · {quote.source}</span>
          </div>
        )}
        {bars.length > 0 && (
          <div className="mt-2 space-y-2">
            <MiniSpark values={bars.slice(-60).map((bar) => bar.close)} width={320} height={48} color="#8fb0ff" title="分钟收盘" />
            <div className="max-h-40 overflow-y-auto">
              <table className="w-full text-left text-[0.75rem]">
                <thead className="text-[#7b8192]">
                  <tr><th className="py-1 pr-3 font-medium">时间</th><th className="py-1 pr-3 font-medium">收盘</th><th className="py-1 font-medium">成交量</th></tr>
                </thead>
                <tbody>
                  {bars.slice(-8).reverse().map((bar) => (
                    <tr key={bar.time} className="border-t border-[#151823]">
                      <td className="py-1 pr-3 font-mono text-[#aeb4c2]">{bar.time.slice(11)}</td>
                      <td className="py-1 pr-3 font-mono text-[#d8dce6]">{bar.close.toFixed(2)}</td>
                      <td className="py-1 font-mono text-[#8b91a1]">{bar.volume == null ? '—' : bar.volume.toFixed(0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-[0.75rem] text-[#6b7180]">腾讯实时 1 分钟线约数秒延迟；回落 5 分钟历史时仅用于回放与成本核算，不生成日内信号。</p>
          </div>
        )}
      </div>

      <div className="grid gap-2 md:grid-cols-5">
        <Field label="市场">
          <select className={inputCls} value={form.market} onChange={(e) => setForm({ ...form, market: e.target.value as 'CN' | 'US' })}>
            <option value="CN">A 股（100 股整手 / T+1）</option>
            <option value="US">美股（整数股）</option>
          </select>
        </Field>
        <Field label="总持仓"><input className={inputCls} value={form.total} onChange={(e) => setForm({ ...form, total: e.target.value })} inputMode="numeric" /></Field>
        <Field label="今日买入"><input className={inputCls} value={form.todayBuys} onChange={(e) => setForm({ ...form, todayBuys: e.target.value })} inputMode="numeric" /></Field>
        <Field label="冻结数量"><input className={inputCls} value={form.frozen} onChange={(e) => setForm({ ...form, frozen: e.target.value })} inputMode="numeric" /></Field>
        <Field label="已挂卖单"><input className={inputCls} value={form.pendingSell} onChange={(e) => setForm({ ...form, pendingSell: e.target.value })} inputMode="numeric" /></Field>
      </div>

      <div className="mt-2 grid gap-2 md:grid-cols-5">
        <Field label="买入价"><input className={inputCls} value={form.buyPrice} onChange={(e) => setForm({ ...form, buyPrice: e.target.value })} inputMode="decimal" /></Field>
        <Field label="卖出价"><input className={inputCls} value={form.sellPrice} onChange={(e) => setForm({ ...form, sellPrice: e.target.value })} inputMode="decimal" /></Field>
        <Field label="做T数量"><input className={inputCls} value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} inputMode="numeric" /></Field>
        <Field label="做T费用"><input className={inputCls} value={form.fees} onChange={(e) => setForm({ ...form, fees: e.target.value })} inputMode="decimal" /></Field>
        <Field label="滑点 bps/边"><input className={inputCls} value={form.slippageBps} onChange={(e) => setForm({ ...form, slippageBps: e.target.value })} inputMode="decimal" /></Field>
      </div>

      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <div className="rounded border border-[#1a1d26] bg-[#0b0d13] p-3">
          <KeyValue label="可卖数量" value={String(sellable)} tone={sellable > 0 ? 'good' : 'warn'} />
          <p className="mt-1 text-[0.75rem] leading-relaxed text-[#6b7180]">
            可卖 = 总持仓 − 今日买入 − 冻结 − 已挂卖单。A 股普通股票当日买入份额交收前不可卖。
          </p>
        </div>
        <div className="rounded border border-[#1a1d26] bg-[#0b0d13] p-3">
          <KeyValue label="计划数量（整手后）" value={plan.quantity == null ? '不可得' : String(plan.quantity)} />
          <KeyValue label="毛收益" value={plan.gross == null ? '—' : plan.gross.toFixed(2)} />
          <KeyValue label="费用与滑点" value={plan.costs == null ? '—' : plan.costs.toFixed(2)} />
          <KeyValue label="净收益" value={plan.net == null ? '—' : plan.net.toFixed(2)} tone={plan.net != null && plan.net >= 0 ? 'good' : 'warn'} />
          <KeyValue label="每股净收益" value={plan.perShare == null ? '—' : plan.perShare.toFixed(4)} />
        </div>
      </div>

      {plan.problems.length > 0 && (
        <ul className="mt-2 space-y-1">
          {plan.problems.map((problem) => <li key={problem} className="text-[0.75rem] text-[#f7b267]">· {problem}</li>)}
        </ul>
      )}

      <p className="mt-2 text-[0.75rem] leading-relaxed text-[#6b7180]">
        这是成本试算，不是交易信号；没有分钟数据、盘口和权限时，不判断“该不该做 T”。
      </p>
    </Panel>
  );
}
