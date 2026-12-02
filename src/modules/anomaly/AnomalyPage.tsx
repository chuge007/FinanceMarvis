/**
 * 异常监测页：历史异常时间轴 + 指数/期货异常对比 + 规律与相关性。
 *
 * 数据来源纪律：
 *  - 只用 /api/v1/series 的真实历史序列；缺失标的显式点名，不编造；
 *  - 异常判定全部在 core/analysis/anomalyScan.ts，本页不写阈值；
 *  - 事件库只在本机（IndexedDB），关闭应用不丢，清空需用户主动操作。
 *
 * 可视化纪律：
 *  - 叠加图用同轴原始值，不引入比值/偏相关分析层；
 *  - 缺数据的线在「监测范围」面板点名；走势全量可见且可缩放（OverlayChart）。
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSeries } from '../../core/data/hooks';
import type { SeriesBundle } from '../../core/data/contracts';
import {
  THRESHOLDS,
  scanAll,
  profileOf,
  type AnomalyEvent,
  type AnomalyLevel,
} from '../../core/analysis/anomalyScan';
import {
  saveAnomalyEvents,
  listAnomalyEvents,
  clearAnomalyEvents,
  anomalyVaultStats,
  type AnomalyVaultStats,
} from '../../core/data/anomalyVault';
import { buildAxis, alignToAxis } from '../../core/analysis/series';
import { OverlayChart, type OverlaySeries } from '../../core/charts/OverlayChart';
import { Button, Empty, PageHeader, Panel, Pill, toneText, type Tone } from '../../shared/ui';

const BASKET_IDS = [
  'cn:index:sh000300',
  'cn:index:sh000001',
  'yahoo:^GSPC',
  'yahoo:^IXIC',
  'yahoo:ES=F',
  'yahoo:NQ=F',
  'yahoo:^VIX',
];

const PALETTE = ['#4078ff', '#20c4d8', '#f59e4b', '#0ca678', '#9b6efb', '#e5484d', '#f7d44c'];
const LEVEL_TONE: Record<AnomalyLevel, Tone> = {
  severe: 'bad', warning: 'warn', mild: 'info', info: 'neutral',
};
const LEVEL_LABEL: Record<AnomalyLevel, string> = {
  severe: '重度', warning: '预警', mild: '轻度', info: '关注',
};

function fmtPct(v: number | null): string {
  return v === null ? '不可得' : `${v > 0 ? '+' : ''}${v.toFixed(2)}%`;
}

function toneOfSeverity(s: number): Tone {
  if (s >= THRESHOLDS.severeAt) return 'bad';
  if (s >= THRESHOLDS.warningAt) return 'warn';
  return 'info';
}

export function AnomalyPage() {
  const [selected, setSelected] = useState<string[]>(BASKET_IDS);
  const [range, setRange] = useState('2y');
  const [vaultSummary, setVaultSummary] = useState<AnomalyVaultStats | null>(null);
  const [savedNote, setSavedNote] = useState('');

  const seriesQuery = useSeries(selected, range);
  const bundles = useMemo(
    () => (seriesQuery.data?.series ?? []).filter((b) => b.points?.length > 0) as SeriesBundle[],
    [seriesQuery.data],
  );
  const missing = useMemo(
    () => (seriesQuery.data?.series ?? []).filter((b) => !b.points?.length).map((b) => b.id),
    [seriesQuery.data],
  );

  const scan = useMemo(() => scanAll(bundles, THRESHOLDS), [bundles]);
  const events = scan.events;
  const profiles = useMemo(() => profileOf(bundles, events), [bundles, events]);

  useEffect(() => {
    if (!events.length) return;
    let cancelled = false;
    void saveAnomalyEvents(events).then(async () => {
      if (cancelled) return;
      const summary = await anomalyVaultStats();
      if (cancelled) return;
      setVaultSummary(summary);
      setSavedNote(`已保存 ${events.length} 条事件（本机）`);
    });
    void listAnomalyEvents({ limit: 1 });
    return () => { cancelled = true; };
  }, [events]);

  const levelCounts = useMemo(() => {
    const c: Record<AnomalyLevel, number> = { severe: 0, warning: 0, mild: 0, info: 0 };
    events.forEach((e) => { c[e.level]++; });
    return c;
  }, [events]);
  const ongoing = useMemo(() => events.filter((e) => e.phase === 'ongoing'), [events]);
  const corrMatrix = useMemo(() => buildCorrMatrix(bundles), [bundles]);
  const priceBundles = useMemo(() => bundles.filter((b) => !/vix/i.test(b.id)), [bundles]);
  const priceChart = useMemo(() => buildChart(priceBundles), [priceBundles]);
  const volChart = useMemo(() => buildChart(bundles.filter((b) => /vix/i.test(b.id))), [bundles]);

  const toggle = (id: string) => {
    setSelected((prev) => prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]);
  };

  return (
    <div className="space-y-4 p-4 sm:p-6">
      <PageHeader
        title="历史异常监测"
        question="哪些标的的价格与波动相对自身历史均值出现显著偏离？这些异常在历史上何时扎堆、彼此是否相关？"
        meta={<Pill tone={missing.length ? 'warn' : 'good'}>{missing.length ? `${missing.length} 条不可得` : '数据覆盖完整'}</Pill>}
        actions={
          <>
            <select
              value={range}
              onChange={(e) => setRange(e.target.value)}
              className="h-8 rounded border border-[#2a3040] bg-[#151823] px-2 text-[0.8125rem] text-[#c4c9d6]"
              aria-label="历史区间"
            >
              <option value="1y">近 1 年</option>
              <option value="2y">近 2 年</option>
              <option value="5y">近 5 年</option>
              <option value="max">全部</option>
            </select>
            <Button onClick={() => void clearAnomalyEvents().then(() => { setVaultSummary(null); setSavedNote('已清空本机事件库'); })}>
              清空本机记录
            </Button>
          </>
        }
      />

      <Panel title="监测范围" subtitle={`共 ${selected.length} 个标的；点击标签增删。判定口径：滚动 ${THRESHOLDS.window} 日，严重度≥${THRESHOLDS.minSeverity}，同向共振≥${THRESHOLDS.minResonance}，连续≥${THRESHOLDS.confirmDays} 日确认。`}>
        <div className="flex flex-wrap gap-2">
          {[...new Set([...BASKET_IDS, ...selected])].map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => toggle(id)}
              className={`rounded border px-2.5 py-1 text-[0.8125rem] transition-colors ${
                selected.includes(id)
                  ? 'border-[rgba(64,120,255,0.5)] bg-[rgba(64,120,255,0.14)] text-[#cfd6e4]'
                  : 'border-[#2a3040] bg-[#151823] text-[#7b8192] hover:text-[#aeb4c2]'
              }`}
            >
              {id}
            </button>
          ))}
        </div>
        {missing.length > 0 && (
          <p className="mt-3 text-[0.8125rem] leading-relaxed text-[#f7b267]">
            以下标的历史序列不可得，已从分析中剔除：{missing.join('、')}。它们不会画线，也不参与共振判定。
          </p>
        )}
        {savedNote && <p className="mt-2 text-[0.8125rem] text-[#7b8192]">{savedNote}</p>}
      </Panel>

      <Panel title="异常总览" subtitle="本次扫描的异常事件分布；事件库统计为本机累计。">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <Stat label="本次事件" value={String(events.length)} />
          <Stat label="重度" value={String(levelCounts.severe)} tone="bad" />
          <Stat label="预警" value={String(levelCounts.warning)} tone="warn" />
          <Stat label="轻度" value={String(levelCounts.mild)} tone="info" />
          <Stat label="仍在持续" value={String(ongoing.length)} tone={ongoing.length ? 'warn' : 'neutral'} />
          <Stat label="本机累计" value={vaultSummary ? String(vaultSummary.count) : '—'} />
        </div>
      </Panel>

      <Panel title="异常事件时间轴" subtitle="按严重度排序，展示最近 12 条；持续中的事件标出。">
        {events.length === 0 ? (
          <Empty>当前区间内没有达到判定标准的异常事件。样本越短越难触发，并非市场一定平静。</Empty>
        ) : (
          <div className="space-y-2">
            {events.slice(0, 12).map((e) => <EventRow key={e.eventId} event={e} />)}
          </div>
        )}
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="价格走势 · 原始值同轴" subtitle="把有数据的价格标的放在同一轴；滚轮缩放、拖拽平移。不做比值或归一化分析层。">
          <OverlayChart dates={priceChart.dates} series={priceChart.series} height="18rem" yLabel="点位" emptyText="没有可用的价格序列" />
        </Panel>
        <Panel title="波动率走势 · 独立轴" subtitle="VIX 与价格量级不同，单独成图，避免同轴失真。">
          <OverlayChart dates={volChart.dates} series={volChart.series} height="18rem" yLabel="VIX" emptyText="VIX 序列不可得" />
        </Panel>
      </div>

      <Panel title="指数 vs 期货：异常表现对比" subtitle="同样的判定标准下，谁更常偏离、偏向哪个方向。变异系数是各标的自身波动基线。">
        {profiles.length === 0 ? (
          <Empty>没有可对比的标的。</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[52rem] text-left text-[0.8125rem]">
              <thead className="text-[#7b8192]">
                <tr className="border-b border-[#1a1d26]">
                  <Th>标的</Th><Th>异常数</Th><Th>上偏</Th><Th>下偏</Th><Th>重度</Th><Th>平均严重度</Th><Th>峰值 |Z|</Th><Th>变异系数</Th>
                </tr>
              </thead>
              <tbody>
                {profiles.map((p) => (
                  <tr key={p.seriesId} className="border-b border-[#151823] last:border-0">
                    <Td><span className="text-[#d8dce6]">{p.label}</span><span className="ml-1 font-mono text-[#6b7180]">{p.seriesId}</span></Td>
                    <Td>{p.eventCount}</Td>
                    <Td className={toneText('bad')}>{p.upCount}</Td>
                    <Td className={toneText('good')}>{p.downCount}</Td>
                    <Td className={p.severeCount ? toneText('bad') : ''}>{p.severeCount}</Td>
                    <Td>{p.avgSeverity ?? '—'}</Td>
                    <Td>{p.avgAbsZ ?? '—'}</Td>
                    <Td>{p.volatilityCv === null ? '—' : p.volatilityCv.toFixed(3)}</Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="异常强度相关性" subtitle="用日收益计算的相关系数，看哪些标的的异常同步；样本重叠不足显示「—」。">
          {corrMatrix.ids.length === 0 ? (
            <Empty>可用于相关的序列不足。</Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[34rem] text-center text-[0.8125rem]">
                <thead className="text-[#7b8192]">
                  <tr><th className="p-1.5" />
                    {corrMatrix.ids.map((id) => <th key={id} className="p-1.5 font-mono text-[0.6875rem]">{shortLabel(id)}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {corrMatrix.ids.map((row) => (
                    <tr key={row}>
                      <th className="p-1.5 text-left font-mono text-[0.6875rem] text-[#7b8192]">{shortLabel(row)}</th>
                      {corrMatrix.ids.map((col) => {
                        const v = corrMatrix.values.get(`${row}|${col}`) ?? null;
                        return <Td key={col} className={v === null ? 'text-[#6b7180]' : Math.abs(v) >= 0.7 ? toneText('warn') : ''}>{v === null ? '—' : v.toFixed(2)}</Td>;
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <Panel title="事件研究 · 异常后 5 日" subtitle="对每个异常事件，统计事件结束后 5 个交易日的平均收益与胜率；数据不足的尾部事件不计入。">
          <EventStudy events={events} />
        </Panel>
      </div>

      <Panel title="当前仍处异常态" subtitle="相位为 ongoing 的事件需要人工复核；单指标异常不等于信号，优先看共振。">
        {ongoing.length === 0 ? (
          <Empty>当前没有仍处异常态的事件。</Empty>
        ) : (
          <div className="space-y-2">
            {ongoing.slice(0, 6).map((e) => <EventRow key={e.eventId} event={e} />)}
          </div>
        )}
      </Panel>

      <Panel title="本机事件库" subtitle="事件按「标的 + 起始日」稳定去重，同一事件每次扫描覆盖而非新增。">
        {vaultSummary ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="累计事件" value={String(vaultSummary.count)} />
            <Stat label="重度" value={String(vaultSummary.severe)} tone="bad" />
            <Stat label="持续中" value={String(vaultSummary.ongoing)} tone="warn" />
            <Stat label="最新事件日" value={vaultSummary.last ?? '—'} />
          </div>
        ) : (
          <Empty>尚未写入本机事件库。</Empty>
        )}
      </Panel>
    </div>
  );
}

function Stat({ label, value, tone = 'neutral' }: { label: string; value: string; tone?: Tone }) {
  return (
    <div className="rounded border border-[#1a1d26] bg-[#12151d] px-3 py-2">
      <div className="text-[0.75rem] text-[#7b8192]">{label}</div>
      <div className={`mt-0.5 text-[1.125rem] font-semibold ${toneText(tone)}`}>{value}</div>
    </div>
  );
}

function Th({ children }: { children: ReactNode }) {
  return <th className="px-2 py-1.5 font-medium">{children}</th>;
}

function Td({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <td className={`px-2 py-1.5 ${className}`}>{children}</td>;
}

function shortLabel(id: string): string {
  const parts = id.split(':');
  return parts[parts.length - 1];
}

function EventRow({ event }: { event: AnomalyEvent }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded border border-[#1a1d26] bg-[#12151d] px-3 py-2 text-[0.8125rem]">
      <Pill tone={LEVEL_TONE[event.level]}>{LEVEL_LABEL[event.level]}</Pill>
      <span className="text-[#d8dce6]">{event.label}</span>
      <span className={event.direction === 'up' ? toneText('bad') : toneText('good')}>
        {event.direction === 'up' ? '上偏' : '下偏'}
      </span>
      <Pill tone={toneOfSeverity(event.peakSeverity)}>严重度 {event.peakSeverity.toFixed(2)}</Pill>
      <span className="text-[#7b8192]">{event.startDate} → {event.endDate}（{event.durationDays} 日）</span>
      {event.peakZ !== null && <span className="font-mono text-[#8b91a1]">Z {event.peakZ > 0 ? '+' : ''}{event.peakZ.toFixed(2)}</span>}
      <span className="text-[#7b8192]">前瞻 5 日 {fmtPct(event.forwardReturn)}</span>
      {event.phase === 'ongoing' && <Pill tone="warn">持续中</Pill>}
      {event.coSignals.length > 0 && (
        <span className="text-[#6b7180]" title={event.coSignals.join('、')}>
          共振 {event.coSignals.length} 项：{event.coSignals.map(shortLabel).join('、')}
        </span>
      )}
    </div>
  );
}

function EventStudy({ events }: { events: AnomalyEvent[] }) {
  const byGroup = useMemo(() => {
    const groups = new Map<string, number[]>();
    events.forEach((e) => {
      if (e.forwardReturn === null) return;
      const key = `${e.direction === 'up' ? '上偏' : '下偏'} · ${LEVEL_LABEL[e.level]}`;
      const arr = groups.get(key) ?? [];
      arr.push(e.forwardReturn);
      groups.set(key, arr);
    });
    return [...groups.entries()].map(([key, arr]) => ({
      key,
      n: arr.length,
      avg: arr.reduce((a, b) => a + b, 0) / arr.length,
      win: arr.filter((v) => v > 0).length / arr.length,
    })).sort((a, b) => b.n - a.n);
  }, [events]);

  if (!byGroup.length) return <Empty>没有足够的样本计算异常后收益（需要事件结束后还有 5 个交易日数据）。</Empty>;
  return (
    <div className="space-y-2">
      {byGroup.map((g) => (
        <div key={g.key} className="flex items-center justify-between rounded border border-[#1a1d26] bg-[#12151d] px-3 py-2 text-[0.8125rem]">
          <span className="text-[#d8dce6]">{g.key}<span className="ml-2 text-[#6b7180]">n={g.n}</span></span>
          <span className="flex items-center gap-3">
            <span className={g.avg > 0 ? toneText('bad') : toneText('good')}>均值 {fmtPct(g.avg)}</span>
            <span className="text-[#8b91a1]">胜率 {(g.win * 100).toFixed(0)}%</span>
          </span>
        </div>
      ))}
      <p className="pt-1 text-[0.75rem] leading-relaxed text-[#6b7180]">
        事件研究仅描述历史关联，不构成预测或投资建议；样本少、区间重叠时结论不稳定。
      </p>
    </div>
  );
}

function buildChart(bundles: SeriesBundle[]): { dates: string[]; series: OverlaySeries[] } {
  if (!bundles.length) return { dates: [], series: [] };
  const dated = bundles.map((b) => b.points.map((p) => ({ date: p.date, value: p.value })));
  const dates = buildAxis(dated, 500);
  const series = bundles.map((b, i) => ({
    id: b.id,
    label: b.label || b.id,
    values: alignToAxis(b.points.map((p) => ({ date: p.date, value: p.value })), dates, 'value'),
    color: PALETTE[i % PALETTE.length],
  }));
  return { dates, series };
}

function buildCorrMatrix(bundles: SeriesBundle[]): { ids: string[]; values: Map<string, number | null> } {
  const ids = bundles.slice(0, 8).map((b) => b.id);
  const values = new Map<string, number | null>();
  const rets = bundles.map((b) => {
    const sorted = b.points.slice().sort((a, c) => a.date.localeCompare(c.date));
    const out = new Map<string, number>();
    for (let k = 1; k < sorted.length; k++) {
      const prev = sorted[k - 1].value;
      if (prev !== 0) out.set(sorted[k].date, sorted[k].value / prev - 1);
    }
    return out;
  });

  ids.forEach((row, i) => {
    ids.forEach((col, j) => {
      if (i === j) { values.set(`${row}|${col}`, 1); return; }
      const a = rets[i], b = rets[j];
      const common = [...a.keys()].filter((d) => b.has(d)).sort();
      if (common.length < 30) { values.set(`${row}|${col}`, null); return; }
      const av = common.map((d) => a.get(d)!);
      const bv = common.map((d) => b.get(d)!);
      const ma = av.reduce((x, y) => x + y, 0) / av.length;
      const mb = bv.reduce((x, y) => x + y, 0) / bv.length;
      let num = 0, da = 0, db = 0;
      for (let k = 0; k < av.length; k++) {
        const x = av[k] - ma, y = bv[k] - mb;
        num += x * y; da += x * x; db += y * y;
      }
      values.set(`${row}|${col}`, da > 0 && db > 0 ? num / Math.sqrt(da * db) : null);
    });
  });
  return { ids, values };
}
