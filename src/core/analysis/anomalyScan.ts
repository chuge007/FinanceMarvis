/**
 * 逐日异常扫描器：把「今天算一次异动」升级为「逐日回放历史、沉淀异常事件」。
 *
 * 纪律（与 regimeHistory 一致）：
 *  - 每个点的基线只用截至当天的数据，无未来函数；
 *  - 缺数据返回 null，不用 0 顶替；
 *  - 单指标异动不报警，须同日共振指标≥阈值才升级为可信异常（见 resonance）。
 *  - 所有阈值集中在这里，页面不得自行写死。
 *
 * 本文件是纯函数，不产生数据、不访问 IndexedDB；事件持久化见 core/data/anomalyVault.ts。
 */
import type { SeriesBundle } from '../data/contracts';
import {
  clamp,
  median,
  mad,
  zScore,
  robustZScore,
  percentileOf,
  coeffOfVariation,
} from '../../shared/utils/seriesStats';

export type AnomalyDirection = 'up' | 'down';
export type AnomalyLevel = 'mild' | 'warning' | 'severe' | 'info';
export type AnomalyPhase = 'start' | 'ongoing' | 'ended';
export type AnomalyMetric = 'price' | 'volume' | 'volatility';

/** 判定口径：全部可配，但默认集中在 THRESHOLDS，页面不另写阈值。 */
export interface ScanThresholds {
  /** 纳入异常的最小严重度分（0~5）。 */
  minSeverity: number;
  /** 轻度 / 预警 / 重度的分界。 */
  warningAt: number;
  severeAt: number;
  /** 滚动窗口长度。 */
  window: number;
  /** 可信异常所需的同日同向共振指标数（含自身）。 */
  minResonance: number;
  /** 持续性确认：连续 N 日超阈值才算事件（1 = 不要求连续）。 */
  confirmDays: number;
}

export const THRESHOLDS: ScanThresholds = {
  minSeverity: 1.5,
  warningAt: 2,
  severeAt: 3,
  window: 60,
  minResonance: 2,
  confirmDays: 2,
};

/**
 * 严重度评分：S = 0.5|z| + 0.2·(2|p−0.5|) + 0.3·m
 *  - z 用稳健 Z（MAD），抗极端值污染；
 *  - p 为历史分位（0~1），越靠两端越异常；
 *  - m 为同日同向共振指标数归一化到 0~1。
 * 样本不足或基线退化时返回 null，绝不编造分数。
 */
export function severityOf(z: number | null, pct: number | null, resonance: number): number | null {
  if (z === null || pct === null || !Number.isFinite(z) || !Number.isFinite(pct)) return null;
  const m = clamp(resonance / 4, 0, 1);
  const s = 0.5 * Math.abs(z) + 0.2 * (2 * Math.abs(pct - 0.5)) + 0.3 * m;
  return Number(s.toFixed(2));
}

export function levelOf(severity: number, th: ScanThresholds = THRESHOLDS): AnomalyLevel {
  if (severity >= th.severeAt) return 'severe';
  if (severity >= th.warningAt) return 'warning';
  if (severity >= th.minSeverity) return 'mild';
  return 'info';
}

/** 一条序列在某一天的扫描信号。 */
export interface DailySignal {
  seriesId: string;
  label: string;
  metric: AnomalyMetric;
  date: string;
  value: number;
  baseline: number;
  z: number | null;
  robustZ: number | null;
  pct: number | null;
  severity: number | null;
  direction: AnomalyDirection;
  resonance: number;
  level: AnomalyLevel;
}

/** 合并后的异常事件：连续同向超阈值的日子合并为一个事件，记录起止与峰值。 */
export interface AnomalyEvent {
  eventId: string;
  seriesId: string;
  label: string;
  metric: AnomalyMetric;
  direction: AnomalyDirection;
  startDate: string;
  endDate: string;
  durationDays: number;
  peakSeverity: number;
  peakZ: number | null;
  peakValue: number;
  baseline: number;
  level: AnomalyLevel;
  phase: AnomalyPhase;
  /** 同日共振的其它指标 id（用于相关性与共同驱动分析）。 */
  coSignals: string[];
  /** 事件结束后 N 日的标的变化（事件研究）；未发生时为 null。 */
  forwardReturn: number | null;
  window: number;
  source: string;
  createdAt: number;
}

function metricOf(seriesId: string): AnomalyMetric {
  const s = seriesId.toLowerCase();
  if (/volume|amount|成交|vol[0-9]?$/i.test(s)) return 'volume';
  if (/vix|vol|波动|skew|vvix/i.test(s)) return 'volatility';
  return 'price';
}

function stableId(seriesId: string, date: string): string {
  let h = 0;
  const s = `${seriesId}|${date}`;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return `anom_${h.toString(36)}`;
}

/**
 * 扫描单条序列：逐日计算基线、稳健 Z、分位与严重度。
 * 只输出达到 minSeverity 的信号；低于阈值的日子不进事件库。
 */
export function scanSeries(
  bundle: SeriesBundle,
  th: ScanThresholds = THRESHOLDS,
): DailySignal[] {
  const points = (bundle.points ?? [])
    .filter((p) => Number.isFinite(p.value))
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date));
  if (points.length < th.window + 8) return [];

  const metric = metricOf(bundle.id);
  const values = points.map((p) => p.value);
  const out: DailySignal[] = [];

  for (let i = th.window; i < points.length; i++) {
    const upto = values.slice(0, i + 1);
    const windowVals = upto.slice(-th.window);
    const current = values[i];
    const baseline = median(windowVals) ?? 0;
    const z = robustZScore(windowVals, current) ?? zScore(windowVals, current);
    const pct = percentileOf(windowVals, current);

    // 序列几乎不动时不报警：MAD=0 且标准差=0 会让 z 退化成 null，这里显式跳过。
    if (z === null || pct === null) continue;
    const preliminary = severityOf(z, pct / 100, 1);
    if (preliminary === null || preliminary < th.minSeverity) continue;

    const direction: AnomalyDirection = current >= baseline ? 'up' : 'down';
    out.push({
      seriesId: bundle.id,
      label: bundle.label || bundle.id,
      metric,
      date: points[i].date,
      value: current,
      baseline,
      z: Number(z.toFixed(2)),
      robustZ: z,
      pct: Number(pct.toFixed(1)),
      severity: preliminary,
      direction,
      resonance: 1,
      level: levelOf(preliminary, th),
    });
  }
  return out;
}

/**
 * 计算共振：同一天、同一方向、达到最小严重度的不同指标数量。
 * 共振数写回每条信号的 resonance，并据此重算严重度与等级。
 */
export function applyResonance(signals: DailySignal[], th: ScanThresholds = THRESHOLDS): DailySignal[] {
  const buckets = new Map<string, DailySignal[]>();
  signals.forEach((s) => {
    const k = `${s.date}|${s.direction}`;
    const arr = buckets.get(k) ?? [];
    arr.push(s);
    buckets.set(k, arr);
  });

  return signals.map((s) => {
    const peers = buckets.get(`${s.date}|${s.direction}`) ?? [];
    // 同一标的的多个口径不重复计数；不同 metric 才算不同指标。
    const distinct = new Set(peers.filter((p) => (p.severity ?? 0) >= th.minSeverity).map((p) => `${p.seriesId}:${p.metric}`));
    const resonance = Math.max(1, distinct.size);
    if (resonance < th.minResonance) return { ...s, resonance, level: 'info' as AnomalyLevel };
    const severity = severityOf(s.z, s.pct !== null ? s.pct / 100 : null, resonance);
    if (severity === null) return { ...s, resonance };
    return { ...s, resonance, severity, level: levelOf(severity, th) };
  });
}

/** 事件结束后 N 个交易日的前瞻收益（%），用于事件研究；数据不足返回 null。 */
function forwardReturnAfter(bundle: SeriesBundle, endDate: string, days = 5): number | null {
  const sorted = (bundle.points ?? [])
    .filter((p) => Number.isFinite(p.value))
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date));
  const idx = sorted.findIndex((p) => p.date === endDate);
  if (idx < 0 || idx + days >= sorted.length) return null;
  const base = sorted[idx].value;
  const target = sorted[idx + days].value;
  if (base === 0) return null;
  return ((target - base) / Math.abs(base)) * 100;
}

/**
 * 把逐日信号合并成事件：连续（允许跨周末，按信号序列相邻）同向超阈值合成一个事件。
 * - 合并后重算峰值严重度与峰值日；
 * - phase 由事件是否延伸到最后一个交易日决定（ended / ongoing）；
 * - 共振指标去重后写入 coSignals。
 */
export function mergeToEvents(
  signals: DailySignal[],
  bundles: SeriesBundle[],
  th: ScanThresholds = THRESHOLDS,
): AnomalyEvent[] {
  const valid = signals.filter((s) => s.level !== 'info' && (s.severity ?? 0) >= th.minSeverity);
  const bySeries = new Map<string, DailySignal[]>();
  valid.forEach((s) => {
    const arr = bySeries.get(s.seriesId) ?? [];
    arr.push(s);
    bySeries.set(s.seriesId, arr);
  });

  const events: AnomalyEvent[] = [];
  bySeries.forEach((arr, seriesId) => {
    arr.sort((a, b) => a.date.localeCompare(b.date));
    const bundle = bundles.find((b) => b.id === seriesId);
    const lastDate = bundle?.points?.length
      ? bundle.points.map((p) => p.date).sort().at(-1) ?? ''
      : '';

    let group: DailySignal[] = [];
    const flush = () => {
      if (!group.length) return;
      // 持续性确认：不足 confirmDays 的短脉冲丢弃，过滤单日毛刺。
      if (group.length >= th.confirmDays) {
        const peak = group.reduce((a, b) => ((b.severity ?? 0) > (a.severity ?? 0) ? b : a));
        const start = group[0];
        const end = group[group.length - 1];
        const forwardReturn = bundle
          ? forwardReturnAfter(bundle, end.date, 5)
          : null;
        events.push({
          eventId: stableId(seriesId, start.date),
          seriesId,
          label: start.label,
          metric: start.metric,
          direction: peak.direction,
          startDate: start.date,
          endDate: end.date,
          durationDays: group.length,
          peakSeverity: peak.severity ?? 0,
          peakZ: peak.z,
          peakValue: peak.value,
          baseline: peak.baseline,
          level: levelOf(peak.severity ?? 0, th),
          phase: end.date >= lastDate ? 'ongoing' : 'ended',
          coSignals: [...new Set(group.flatMap((g) => {
            const peers = valid.filter((v) => v.date === g.date && v.direction === g.direction && v.seriesId !== seriesId);
            return peers.map((p) => p.seriesId);
          }))].slice(0, 8),
          forwardReturn: forwardReturn !== null ? Number(forwardReturn.toFixed(2)) : null,
          window: th.window,
          source: bundle?.meta?.source ?? 'unknown',
          createdAt: Date.now(),
        });
      }
      group = [];
    };

    arr.forEach((sig, i) => {
      // 相邻信号必须在时间上靠近（≤5 天，容忍周末与短假期），否则切段。
      const prev = group[group.length - 1];
      const gapDays = prev ? (Date.parse(sig.date) - Date.parse(prev.date)) / 86_400_000 : 0;
      if (prev && (gapDays > 5 || sig.direction !== prev.direction)) flush();
      group.push(sig);
      if (i === arr.length - 1) flush();
    });
  });

  return events.sort((a, b) => b.peakSeverity - a.peakSeverity || b.endDate.localeCompare(a.endDate));
}

/** 全量扫描入口：多序列 → 逐日信号 → 共振 → 事件。 */
export function scanAll(
  bundles: SeriesBundle[],
  th: ScanThresholds = THRESHOLDS,
): { signals: DailySignal[]; events: AnomalyEvent[] } {
  const raw = bundles.flatMap((b) => scanSeries(b, th));
  const signals = applyResonance(raw, th);
  const events = mergeToEvents(signals, bundles, th);
  return { signals, events };
}

/** 标的画像：用于指数/期货对比表的汇总统计。 */
export interface InstrumentProfile {
  seriesId: string;
  label: string;
  eventCount: number;
  upCount: number;
  downCount: number;
  severeCount: number;
  avgSeverity: number | null;
  avgAbsZ: number | null;
  maxSeverity: number;
  /** 该标的序列自身的变异系数，作为「谁更爱动」的基线。 */
  volatilityCv: number | null;
}

export function profileOf(bundles: SeriesBundle[], events: AnomalyEvent[]): InstrumentProfile[] {
  return bundles.map((b) => {
    const own = events.filter((e) => e.seriesId === b.id);
    const sevs = own.map((e) => e.peakSeverity);
    const zs = own.map((e) => e.peakZ).filter((z): z is number => z !== null);
    const vals = (b.points ?? []).map((p) => p.value).filter(Number.isFinite);
    return {
      seriesId: b.id,
      label: b.label || b.id,
      eventCount: own.length,
      upCount: own.filter((e) => e.direction === 'up').length,
      downCount: own.filter((e) => e.direction === 'down').length,
      severeCount: own.filter((e) => e.level === 'severe').length,
      avgSeverity: sevs.length ? Number((sevs.reduce((a, c) => a + c, 0) / sevs.length).toFixed(2)) : null,
      avgAbsZ: zs.length ? Number((zs.reduce((a, c) => a + Math.abs(c), 0) / zs.length).toFixed(2)) : null,
      maxSeverity: sevs.length ? Number(Math.max(...sevs).toFixed(2)) : 0,
      volatilityCv: coeffOfVariation(vals),
    };
  }).sort((a, b) => b.eventCount - a.eventCount);
}
