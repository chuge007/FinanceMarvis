/**
 * 组合净值序列的风险指标。
 *
 * 只用本地真实归档的组合净值（workspace kind=nav）；
 * 样本不足时返回 null 与原因，不用基准收益冒充组合收益。
 */

export interface NavPoint {
  date: string;
  value: number;
}

export interface NavRisk {
  count: number;
  firstDate: string | null;
  lastDate: string | null;
  totalReturnPct: number | null;
  maxDrawdownPct: number | null;
  annVolPct: number | null;
  downsideVolPct: number | null;
  sharpe: number | null;
  bestDayPct: number | null;
  worstDayPct: number | null;
  beta: number | null;
  correlation: number | null;
  benchmarkReturnPct: number | null;
  unavailable: string[];
}

const MEAN_REQUIRED = 20;

function mean(values: number[]): number | null {
  if (!values.length) return null;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function stdev(values: number[]): number | null {
  if (values.length < 2) return null;
  const m = mean(values) as number;
  return Math.sqrt(values.reduce((s, v) => s + (v - m) ** 2, 0) / (values.length - 1));
}

function pearson(a: number[], b: number[]): number | null {
  const n = Math.min(a.length, b.length);
  if (n < 3) return null;
  const ma = mean(a.slice(0, n)) as number;
  const mb = mean(b.slice(0, n)) as number;
  let cov = 0;
  let va = 0;
  let vb = 0;
  for (let i = 0; i < n; i++) {
    const x = a[i] - ma;
    const y = b[i] - mb;
    cov += x * y;
    va += x * x;
    vb += y * y;
  }
  if (va <= 0 || vb <= 0) return null;
  return cov / Math.sqrt(va * vb);
}

export function computeNavRisk(
  nav: NavPoint[] | null | undefined,
  benchmark: Array<{ date: string; value: number }> | null | undefined = null,
): NavRisk {
  const points = [...(nav ?? [])]
    .filter((p) => p && Number.isFinite(Number(p.value)) && Number(p.value) > 0 && Boolean(p.date))
    .sort((a, b) => a.date.localeCompare(b.date));
  const out: NavRisk = {
    count: points.length,
    firstDate: points[0]?.date ?? null,
    lastDate: points[points.length - 1]?.date ?? null,
    totalReturnPct: null,
    maxDrawdownPct: null,
    annVolPct: null,
    downsideVolPct: null,
    sharpe: null,
    bestDayPct: null,
    worstDayPct: null,
    beta: null,
    correlation: null,
    benchmarkReturnPct: null,
    unavailable: [],
  };
  if (points.length < 2) {
    out.unavailable.push('至少需要 2 个净值观测才能算收益与回撤。');
    return out;
  }

  const values = points.map((p) => Number(p.value));
  out.totalReturnPct = (values[values.length - 1] / values[0] - 1) * 100;
  let peak = values[0];
  let maxDd = 0;
  for (const v of values) {
    peak = Math.max(peak, v);
    maxDd = Math.max(maxDd, (peak - v) / peak);
  }
  out.maxDrawdownPct = maxDd * 100;

  const returns: number[] = [];
  for (let i = 1; i < values.length; i++) returns.push((values[i] / values[i - 1] - 1) * 100);
  const sd = stdev(returns);
  out.bestDayPct = Math.max(...returns);
  out.worstDayPct = Math.min(...returns);
  if (returns.length >= 2) out.annVolPct = sd == null ? null : sd * Math.sqrt(252);
  const downside = returns.filter((r) => r < 0);
  if (downside.length >= 2) {
    const dsd = stdev(downside.map((r) => r * 100)) ?? 0;
    out.downsideVolPct = (dsd / 100) * Math.sqrt(252) * 100;
  }
  if (returns.length >= MEAN_REQUIRED && sd != null && sd > 0) {
    out.sharpe = ((mean(returns) as number) / sd) * Math.sqrt(252);
  } else {
    out.unavailable.push(`Sharpe 需要至少 ${MEAN_REQUIRED} 个日收益样本，当前 ${returns.length} 个。`);
  }

  if (benchmark && benchmark.length >= 2) {
    const bm = new Map<string, number>();
    for (const p of benchmark) {
      const v = Number(p.value);
      if (Number.isFinite(v) && v > 0) bm.set(p.date, v);
    }
    const aligned = points.slice(1).map((p, i) => ({
      pr: returns[i],
      br: bm.has(p.date) && bm.has(points[i].date)
        ? (Number(bm.get(p.date)) / Number(bm.get(points[i].date)) - 1) * 100
        : null,
    })).filter((r) => r.br != null);
    if (aligned.length >= 3) {
      const brs = aligned.map((r) => r.br as number);
      const prs = aligned.map((r) => r.pr);
      out.correlation = pearson(prs, brs);
      const bsd = stdev(brs);
      if (out.correlation != null && sd != null && bsd != null && bsd > 0) {
        out.beta = out.correlation * (sd / bsd);
      }
      out.benchmarkReturnPct = (brs.reduce((a, b) => a + b, 0));
    } else {
      out.unavailable.push('基准与净值共同交易日不足 3 个，不计算 Beta/相关性。');
    }
  } else {
    out.unavailable.push('未提供基准序列，不计算 Beta/相关性。');
  }

  return out;
}

/** 风险贡献代理 = 权重 × 年化波动；不是真实风险分解，界面必须标注。 */
export function riskContributionProxy(positions: Array<{ symbol: string; weight: number }>, vols: Record<string, number | null>) {
  const rows = positions.map((p) => {
    const vol = vols[p.symbol] ?? null;
    return {
      symbol: p.symbol,
      weight: p.weight,
      vol,
      contribution: vol != null ? (p.weight / 100) * vol : null,
    };
  }).sort((a, b) => (b.contribution ?? -1) - (a.contribution ?? -1));
  return rows;
}
