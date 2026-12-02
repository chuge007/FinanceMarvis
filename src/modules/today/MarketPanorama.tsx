/**
 * 今日页市场全景：所有读数来自本地历史库与快照服务，不写示例值。
 *
 * 展示顺序：指数 → 期货 → 期权 → 基金/ETF → 场外衍生品 → 企业债券 → 观察线索。
 * 上游不可用时显示「缺」，并标出数据日期与来源口径。
 */
import { useMemo, type ReactNode } from 'react';
import { MiniSpark, Panel, Pill, toneText, type Tone } from '../../shared/ui';
import { useSeries, useSnapshot } from '../../core/data/hooks';

type Point = { date: string; value: number };
type SeriesBundle = {
  id: string;
  label: string;
  unit?: string;
  points?: Point[];
  meta?: { source?: string; caliber?: string; missing?: string[] };
};

type OptionSnapshot = {
  available?: boolean;
  ratios?: Record<string, number>;
  asOf?: string;
  caliber?: string;
  reason?: string;
};

type ExpirationSnapshot = {
  available?: boolean;
  rows?: Array<{ category: string; expiries: string[] }>;
  asOf?: string;
  caliber?: string;
  reason?: string;
};

type OtcRow = {
  sectorCode: string;
  sector: string;
  riskCode: string;
  risk: string;
  period: string;
  value: number;
  previousPeriod: string;
  previousValue: number | null;
  changePct: number | null;
};

type OtcSnapshot = {
  available?: boolean;
  rows?: OtcRow[];
  asOf?: string;
  previousPeriod?: string;
  unit?: string;
  caliber?: string;
  reason?: string;
};

type Metric = {
  label: string;
  value: string;
  change?: number | null;
  date?: string;
  spark?: number[];
  source?: string;
  note?: string;
};

const MACRO_IDS = ['yahoo:^GSPC', 'yahoo:^IXIC', 'yahoo:^DJI', 'cn:index:sh000300', 'yahoo:^VIX', 'yahoo:DX-Y.NYB'];
const FUTURE_IDS = ['yahoo:ES=F', 'yahoo:NQ=F', 'yahoo:YM=F', 'yahoo:RTY=F', 'yahoo:GC=F', 'yahoo:CL=F'];
const FUND_IDS = ['yahoo:SPY', 'yahoo:QQQ', 'yahoo:HYG', 'yahoo:LQD', 'yahoo:TLT'];
const STRUCTURE_IDS = [
  'fred:BOGZ1FL103163005Q',
  'fred:BOGZ1FL893163005A',
  'fred:BAMLH0A0HYM2',
  'fred:BAMLC0A0CM',
  'fred:THREEFYTP10',
];

function fmt(value: number | null | undefined, unit = ''): string {
  if (value == null || !Number.isFinite(Number(value))) return '缺';
  const n = Number(value);
  if (unit === '百万美元') {
    if (Math.abs(n) >= 1e6) return `${(n / 1e6).toFixed(2)} 万亿美元`;
    if (Math.abs(n) >= 1e2) return `${(n / 1e2).toFixed(0)} 亿美元`;
    return `${n.toFixed(0)} 百万美元`;
  }
  if (unit === '%' || Math.abs(n) < 100) return `${n.toFixed(2)}${unit ? ` ${unit}` : ''}`;
  if (Math.abs(n) >= 1e12) return `${(n / 1e12).toFixed(2)} 万亿${unit ? ` ${unit}` : ''}`;
  if (Math.abs(n) >= 1e8) return `${(n / 1e8).toFixed(1)} 亿${unit ? ` ${unit}` : ''}`;
  if (Math.abs(n) >= 1e4) return `${(n / 1e4).toFixed(1)} 万${unit ? ` ${unit}` : ''}`;
  return `${n.toFixed(1)}${unit ? ` ${unit}` : ''}`;
}

function changeOf(points: Point[] = []): number | null {
  if (points.length < 2) return null;
  const now = Number(points[points.length - 1]?.value);
  const prev = Number(points[points.length - 2]?.value);
  if (!Number.isFinite(now) || !Number.isFinite(prev) || prev === 0) return null;
  return ((now - prev) / Math.abs(prev)) * 100;
}

function metric(bundle: SeriesBundle | undefined, label: string): Metric {
  const points = bundle?.points ?? [];
  const last = points[points.length - 1];
  return {
    label,
    value: fmt(last?.value, bundle?.unit),
    change: changeOf(points),
    date: last?.date,
    spark: points.slice(-60).map((p) => Number(p.value)).filter((v) => Number.isFinite(v)),
    source: bundle?.meta?.source,
  };
}

function toneOfChange(change: number | null | undefined, invert = false): Tone {
  if (change == null || !Number.isFinite(change)) return 'neutral';
  const v = invert ? -change : change;
  return v > 0.05 ? 'good' : v < -0.05 ? 'bad' : 'neutral';
}

function changeText(change: number | null | undefined): string {
  if (change == null || !Number.isFinite(change)) return '—';
  return `${change >= 0 ? '+' : ''}${change.toFixed(2)}%`;
}

function MetricCard({ item, invert = false }: { item: Metric; invert?: boolean }) {
  const tone = toneOfChange(item.change, invert);
  return (
    <div className="min-w-0 rounded border border-[#1a1d26] bg-[#0b0d13] p-3">
      <div className="flex items-baseline justify-between gap-2">
        <span className="truncate text-[0.8125rem] text-[#aeb4c2]" title={item.label}>{item.label}</span>
        <span className={`shrink-0 font-mono text-[0.8125rem] ${toneText(tone)}`}>{item.value}</span>
      </div>
      <div className="mt-1 flex items-end justify-between gap-2">
        <div className="min-w-0">
          <div className={`font-mono text-[0.75rem] ${toneText(tone)}`}>{changeText(item.change)}</div>
          <div className="truncate text-[0.75rem] text-[#6b7180]">{item.date ?? '缺'} · {item.source ?? '缺'}</div>
          {item.note && <div className="mt-0.5 truncate text-[0.75rem] text-[#6b7180]" title={item.note}>{item.note}</div>}
        </div>
        {item.spark && item.spark.length > 1 && <MiniSpark values={item.spark} width={104} height={28} title={`${item.label} 近 60 点`} />}
      </div>
    </div>
  );
}

function MetricGroup({ title, subtitle, items, invert = false, actions }: {
  title: string;
  subtitle: string;
  items: Metric[];
  invert?: boolean;
  actions?: ReactNode;
}) {
  return (
    <Panel title={title} subtitle={subtitle} actions={actions}>
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {items.map((item) => <MetricCard key={item.label} item={item} invert={invert} />)}
      </div>
    </Panel>
  );
}

function OtcPanel({ snap }: { snap: OtcSnapshot | undefined }) {
  const rows = snap?.rows ?? [];
  const byKey = new Map<string, OtcRow>();
  for (const row of rows) byKey.set(`${row.sectorCode}:${row.riskCode}`, row);

  const risks = [
    { code: 'A', label: '名义总额' },
    { code: 'D', label: '利率衍生品' },
    { code: 'B', label: '外汇衍生品' },
    { code: 'T', label: '信用衍生品' },
    { code: 'E', label: '股权衍生品' },
    { code: 'J', label: '商品衍生品' },
  ];

  return (
    <Panel
      title="场外衍生品与信用盘"
      subtitle="BIS OTC 未偿付名义余额 net-net，半年度；非金融客户口径用于观察企业套保需求，不等同风险敞口。"
      actions={<Pill tone={snap?.available ? 'good' : 'missing'}>{snap?.available ? snap.asOf ?? '已接入' : '缺'}</Pill>}
    >
      {!snap?.available || rows.length === 0 ? (
        <p className="text-[0.8125rem] text-[#f7b267]">{snap?.reason ?? 'BIS 场外衍生品快照不可得，不用模拟值替代。'}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-[0.8125rem]">
            <thead>
              <tr className="border-b border-[#1a1d26] text-left text-[0.75rem] text-[#8b91a1]">
                <th className="py-1.5">风险类别</th>
                <th className="py-1.5 text-right">全市场名义</th>
                <th className="py-1.5 text-right">较上期</th>
                <th className="py-1.5 text-right">非金融客户</th>
                <th className="py-1.5 text-right">较上期</th>
              </tr>
            </thead>
            <tbody>
              {risks.map((risk) => {
                const total = byKey.get(`A:${risk.code}`);
                const corporate = byKey.get(`U:${risk.code}`);
                if (!total && !corporate) return null;
                return (
                  <tr key={risk.code} className="border-b border-[#151823] last:border-0">
                    <td className="py-1.5 text-[#d8dce6]">{risk.label}</td>
                    <td className="py-1.5 text-right font-mono text-[#d8dce6]">{fmt(total?.value, '百万美元')}</td>
                    <td className={`py-1.5 text-right font-mono ${toneText(toneOfChange(total?.changePct))}`}>{changeText(total?.changePct)}</td>
                    <td className="py-1.5 text-right font-mono text-[#d8dce6]">{fmt(corporate?.value, '百万美元')}</td>
                    <td className={`py-1.5 text-right font-mono ${toneText(toneOfChange(corporate?.changePct))}`}>{changeText(corporate?.changePct)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="mt-2 text-[0.75rem] leading-relaxed text-[#6b7180]">
            来源 {snap.caliber ?? 'BIS WS_OTC_DERIV2'} · 本期 {snap.asOf ?? '—'} · 上期 {snap.previousPeriod ?? '—'}。名义余额是合约参考金额，不是损失敞口。
          </p>
        </div>
      )}
    </Panel>
  );
}

function OptionsPanel({ options, expirations }: { options: OptionSnapshot | undefined; expirations: ExpirationSnapshot | undefined }) {
  const ratios = options?.ratios ?? {};
  const ratioRows = [
    { label: '全市场 Put/Call', value: ratios['TOTAL P/C'] },
    { label: '指数 Put/Call', value: ratios['Index P/C'] },
    { label: 'SPX Put/Call', value: ratios['SPX P/C'] },
    { label: 'VIX Put/Call', value: ratios['VIX P/C'] },
  ];
  const expiries = (expirations?.rows ?? []).slice(0, 4);

  return (
    <Panel
      title="期权与到期"
      subtitle="Put/Call 用成交量口径；到期日历只提示波动窗口，不解释方向。"
      actions={<Pill tone={options?.available || expirations?.available ? 'good' : 'missing'}>{options?.asOf ?? expirations?.asOf ?? '缺'}</Pill>}
    >
      {!options?.available && !expirations?.available ? (
        <p className="text-[0.8125rem] text-[#f7b267]">{options?.reason ?? expirations?.reason ?? 'CBOE 期权快照不可得。'}</p>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          <div className="space-y-1">
            {ratioRows.map((row) => (
              <div key={row.label} className="flex items-baseline justify-between gap-2 border-b border-[#151823] py-1 last:border-0">
                <span className="text-[0.8125rem] text-[#8b91a1]">{row.label}</span>
                <span className="font-mono text-[0.8125rem] text-[#d8dce6]">{row.value == null ? '缺' : Number(row.value).toFixed(2)}</span>
              </div>
            ))}
          </div>
          <div className="space-y-1">
            {expiries.length ? expiries.map((row) => (
              <div key={row.category} className="flex items-baseline justify-between gap-2 border-b border-[#151823] py-1 last:border-0">
                <span className="truncate text-[0.8125rem] text-[#8b91a1]" title={row.category}>{row.category}</span>
                <span className="shrink-0 font-mono text-[0.75rem] text-[#d8dce6]">{row.expiries.slice(0, 3).join(' / ') || '—'}</span>
              </div>
            )) : <p className="text-[0.8125rem] text-[#f7b267]">到期日历不可得。</p>}
          </div>
        </div>
      )}
    </Panel>
  );
}

export function MarketPanorama() {
  const macro = useSeries(MACRO_IDS, '1y');
  const futures = useSeries(FUTURE_IDS, '1y');
  const funds = useSeries(FUND_IDS, '1y');
  const structure = useSeries(STRUCTURE_IDS, 'max');
  const snap = useSnapshot<OptionSnapshot | ExpirationSnapshot | OtcSnapshot>([
    'us:options-sentiment',
    'us:options-expirations',
    'global:otc-derivatives',
    'positioning:cot',
  ]);

  const macroSeries = macro.data?.series;
  const futureSeries = futures.data?.series;
  const fundSeries = funds.data?.series;
  const structureSeries = structure.data?.series;
  const bundles = useMemo(() => {
    const map = new Map<string, SeriesBundle>();
    for (const list of [macroSeries, futureSeries, fundSeries, structureSeries]) {
      for (const bundle of list ?? []) map.set(bundle.id, bundle as SeriesBundle);
    }
    return map;
  }, [macroSeries, futureSeries, fundSeries, structureSeries]);

  const macroItems = MACRO_IDS.map((id) => metric(bundles.get(id), bundles.get(id)?.label ?? id));
  const futureItems = FUTURE_IDS.map((id) => metric(bundles.get(id), bundles.get(id)?.label ?? id));
  const fundItems = FUND_IDS.map((id) => metric(bundles.get(id), bundles.get(id)?.label ?? id));
  const bondItems = STRUCTURE_IDS.map((id) => metric(bundles.get(id), bundles.get(id)?.label ?? id));

  const options = snap.data?.snapshots?.['us:options-sentiment'] as OptionSnapshot | undefined;
  const expirations = snap.data?.snapshots?.['us:options-expirations'] as ExpirationSnapshot | undefined;
  const otc = snap.data?.snapshots?.['global:otc-derivatives'] as OtcSnapshot | undefined;

  const clues = useMemo(() => {
    const out: Array<{ title: string; detail: string; tone: Tone }> = [];
    const hy = bundles.get('fred:BAMLH0A0HYM2');
    const hyChange = changeOf(hy?.points ?? []);
    const indexPc = options?.ratios?.['Index P/C'];
    const cot = snap.data?.snapshots?.['positioning:cot'] as { available?: boolean; markets?: Record<string, { netRatio?: number; date?: string }> } | undefined;
    const cotNet = cot?.markets?.spx?.netRatio;
    const ust10 = bundles.get('fred:DGS10');
    const ust10Change = changeOf(ust10?.points ?? []);
    const tp10 = bundles.get('fred:THREEFYTP10');
    const tp10Change = changeOf(tp10?.points ?? []);
    const creditRow = otc?.rows?.find((r) => r.sectorCode === 'A' && r.riskCode === 'T');

    if (hyChange != null && hyChange > 0 && indexPc != null && indexPc >= 1) {
      out.push({ title: '信用与期权同时偏防御', detail: `HY OAS 较上期 ${changeText(hyChange)}，指数 Put/Call ${indexPc.toFixed(2)}；权益风险定价未放松。`, tone: 'bad' });
    } else if (hyChange != null && hyChange < 0 && indexPc != null && indexPc < 1) {
      out.push({ title: '信用与期权同时偏进攻', detail: `HY OAS 较上期 ${changeText(hyChange)}，指数 Put/Call ${indexPc.toFixed(2)}；风险偏好边际改善。`, tone: 'good' });
    }
    if (cotNet != null && cotNet < 0) {
      out.push({ title: '标普投机净持仓偏空', detail: `COT 净持仓/未平仓 ${(cotNet * 100).toFixed(1)}%（${cot?.markets?.spx?.date ?? '—'}），拥挤度需与价格共同看。`, tone: 'warn' });
    }
    if (ust10Change != null && tp10Change != null && ust10Change > 0 && tp10Change > 0) {
      out.push({ title: '长端利率上行含期限溢价推力', detail: `10Y 收益率较上期 ${changeText(ust10Change)}，10Y ACM 期限溢价 ${changeText(tp10Change)}；不只由降息预期驱动。`, tone: 'warn' });
    }
    if (creditRow?.changePct != null && creditRow.changePct > 0) {
      out.push({ title: '信用衍生品名义余额上升', detail: `BIS 信用衍生品未偿付名义较上期 ${changeText(creditRow.changePct)}（${otc?.asOf ?? '—'}）；关注信用保护需求变化。`, tone: 'warn' });
    }
    if (!out.length) out.push({ title: '暂未形成跨市场强信号', detail: '现有读数未同时触发防御或进攻线索；这不等于没有风险。', tone: 'neutral' });
    return out;
  }, [bundles, options, otc, snap.data]);

  return (
    <div className="space-y-4">
      <Panel
        title="市场全景 · 暗流监测"
        subtitle="同一屏看指数、期货、期权、基金、场外衍生品与企业债券。没有数据的项目显示「缺」，不使用示例值。"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Pill tone="info">真实数据</Pill>
            <Pill tone="neutral">{macroItems.length + futureItems.length + fundItems.length + bondItems.length} 条序列 + 4 组快照</Pill>
          </div>
        }
      >
        <div className="space-y-1">
          {clues.map((clue) => (
            <div key={clue.title} className="flex flex-wrap items-baseline gap-x-2 rounded border border-[#1a1d26] bg-[#0b0d13] px-3 py-2">
              <Pill tone={clue.tone}>{clue.title}</Pill>
              <span className="text-[0.8125rem] leading-relaxed text-[#aeb4c2]">{clue.detail}</span>
            </div>
          ))}
        </div>
      </Panel>

      <MetricGroup title="宏观指数" subtitle="美股与 A 股核心指数、波动率与美元；最新收盘与近 60 点走势。" items={macroItems} />
      <MetricGroup title="股指与商品期货" subtitle="CME 股指期货连续与商品主力；期现基差需到研究页用同标的序列叠加验证。" items={futureItems} />
      <MetricGroup title="基金 / ETF" subtitle="宽基、行业与信用债 ETF 价格运动；份额与资金流另见数据页 ETF 导入。" items={fundItems} />
      <OptionsPanel options={options} expirations={expirations} />
      <OtcPanel snap={otc} />
      <MetricGroup
        title="企业债券"
        subtitle="美联储 Z.1 企业债券余额与 OAS/ACM 期限溢价；存量是季度/年度口径，变化为较上期。"
        items={bondItems}
      />
    </div>
  );
}
