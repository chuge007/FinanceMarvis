/**
 * 交易微观：逐笔、买卖盘、四级资金流与期权链。
 * 只有本机 OpenD 可用时才给数据；不可用时明确说明缺什么，并保留标的详情其它部分。
 */
import { useMemo, useState } from 'react';
import { futuCall, useFutuStatus } from '../../core/data/hooks';
import { Button, Empty, Field, Pill, inputCls } from '../../shared/ui';

type Row = Record<string, unknown>;

const TABS = [
  { id: 'snapshot', label: '实时快照' },
  { id: 'ticker', label: '逐笔' },
  { id: 'orderbook', label: '买卖盘' },
  { id: 'capitalFlow', label: '资金流' },
  { id: 'optionChain', label: '期权链' },
] as const;

const COLUMNS: Record<string, Array<{ key: string; label: string; digits?: number }>> = {
  snapshot: [
    { key: 'code', label: '代码' }, { key: 'name', label: '名称' }, { key: 'last_price', label: '最新' },
    { key: 'prev_close_price', label: '昨收' }, { key: 'change_rate', label: '涨跌%' },
    { key: 'volume', label: '成交量', digits: 0 }, { key: 'turnover', label: '成交额', digits: 0 },
    { key: 'price_spread', label: '价差' },
  ],
  ticker: [
    { key: 'ticker_time', label: '时间' }, { key: 'price', label: '成交价' },
    { key: 'volume', label: '量', digits: 0 }, { key: 'turnover', label: '额', digits: 0 },
    { key: 'ticker_direction', label: '方向' },
  ],
  orderbook: [
    { key: 'Bid', label: '买盘' }, { key: 'Ask', label: '卖盘' },
  ],
  capitalFlow: [
    { key: 'capital_flow_item_time', label: '时间' }, { key: 'in_flow', label: '流入' },
    { key: 'super_in_flow', label: '超大单' }, { key: 'big_in_flow', label: '大单' },
    { key: 'mid_in_flow', label: '中单' }, { key: 'sml_in_flow', label: '小单' },
    { key: 'main_in_flow', label: '主力' },
  ],
  optionChain: [
    { key: 'code', label: '合约' }, { key: 'name', label: '名称' },
    { key: 'strike_price', label: '行权价' }, { key: 'last_price', label: '最新' },
    { key: 'volume', label: '量', digits: 0 }, { key: 'open_interest', label: '持仓', digits: 0 },
  ],
};

/** 把本地序列 id 映射成富途代码；映射不了就保留用户输入。 */
export function toFutuCode(id: string): string {
  const text = id.replace(/^yahoo:/, '').replace(/^cn:index:/, '');
  if (/^US\.[A-Z.]+$/i.test(text)) return text.toUpperCase();
  if (/^HK\./i.test(text)) return text.toUpperCase();
  if (/^SH\.|^SZ\./i.test(text)) return text.toUpperCase();
  if (/^[a-z]{2}\d{6}$/i.test(text)) {
    return `${text.slice(0, 2).toUpperCase()}.${text.slice(2)}`;
  }
  if (/^\d{6}$/.test(text)) return `SH.${text}`;
  if (/^[A-Z]{1,5}$/.test(text)) return `US.${text}`;
  return id;
}

function fmt(value: unknown, digits = 2): string {
  if (value == null || value === '') return '—';
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  return n.toFixed(digits);
}

export function MicrostructurePanel({ symbol }: { symbol: string }) {
  const status = useFutuStatus();
  const [code, setCode] = useState(() => toFutuCode(symbol));
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('snapshot');
  const [rows, setRows] = useState<Row[]>([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const available = status.data?.available === true;

  const columns = useMemo(() => COLUMNS[tab] ?? [], [tab]);

  async function load() {
    setBusy(true);
    setNote('');
    try {
      const params = tab === 'snapshot' ? { codes: code } : { code };
      const env = await futuCall<{ rows?: Row[] }>(tab, params);
      setRows(env.data?.rows ?? []);
      setNote(env.meta?.missing?.join('；') ?? '');
    } catch (err) {
      setRows([]);
      setNote(err instanceof Error ? err.message : '请求失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="rounded border border-[#1a1d26] bg-[#0b0d13] p-3">
        <div className="flex flex-wrap items-end gap-2">
          <Field label="富途代码" className="min-w-[14rem] flex-1">
            <input className={inputCls} value={code} onChange={(e) => setCode(e.target.value)} placeholder="US.AAPL / HK.00700 / SH.600519" />
          </Field>
          <Button tone="primary" onClick={() => void load()} disabled={busy || !available}>{busy ? '读取中…' : '读取'}</Button>
          <Pill tone={available ? 'good' : 'warn'}>{available ? 'OpenD 已连接' : 'OpenD 未就绪'}</Pill>
        </div>
        {!available && (
          <div className="mt-2 rounded border border-[#f59e4b]/30 bg-[#f59e4b]/5 px-3 py-2">
            <p className="text-[0.8125rem] text-[#f7b267]">交易微观不可得</p>
            <p className="mt-1 text-[0.75rem] leading-relaxed text-[#8b91a1]">
              {status.data?.importError ? `Python 侧车：${status.data.importError}；` : ''}
              {status.data?.hint ?? '安装 futu-api、运行 OpenD 并登录后自动启用。未连接时不会用延迟行情冒充实时。'}
            </p>
          </div>
        )}
        {note && <p className="mt-2 text-[0.75rem] text-[#f7b267]">{note}</p>}
        <p className="mt-2 text-[0.75rem] leading-relaxed text-[#6b7180]">
          日内与做 T 不在此页生成信号：需要分钟历史、账户权限与明确的 T+1/涨跌停成交假设；未接入时保持空白。
        </p>
      </div>

      <div className="flex flex-wrap gap-1 border-b border-[#1a1d26]">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => { setTab(t.id); setRows([]); setNote(''); }}
            className={`border-b-2 px-3 py-2 text-[0.8125rem] transition-colors ${
              tab === t.id ? 'border-[#4078ff] text-[#8fb0ff]' : 'border-transparent text-[#8b91a1] hover:text-[#d8dce6]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {rows.length === 0 ? (
        <Empty>{available ? '还没有读取数据；点「读取」获取当前页面标的的盘口。' : 'OpenD 未就绪，这一页只显示缺什么，不显示模拟盘口。'}</Empty>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[40rem] border-collapse text-[0.8125rem]">
            <thead>
              <tr className="border-b border-[#2a3040] text-left text-[0.75rem] text-[#7b8192]">
                {columns.map((c) => <th key={c.key} className="py-1.5 pr-3 font-normal">{c.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, 60).map((r, i) => (
                <tr key={i} className="border-b border-[#151823] last:border-0">
                  {columns.map((c) => (
                    <td key={c.key} className="py-1.5 pr-3 font-mono text-[#aeb4c2]">{fmt(r[c.key], c.digits ?? 2)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p className="text-[0.75rem] leading-relaxed text-[#6b7180]">
        逐笔与买卖盘受 LV1/LV2 权限影响；期权链只展示已订阅的合约。券商数据只读，不代下单。
      </p>
    </div>
  );
}
