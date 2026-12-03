/**
 * 集中度规则：与 E8 检查项保持同一口径。
 *
 * 有目标权重时用 max(目标×1.5, 25%)，没有目标权重时用 25%。
 * 该函数只回答“是否超过检查阈值”，不生成减仓建议。
 */
export function concentrationLimit(input: { targetWeight?: number | null }): number {
  const target = Number(input.targetWeight);
  return Number.isFinite(target) && target > 0 ? Math.max(target * 1.5, 25) : 25;
}

export function concentrationExceeded(weight: number, targetWeight?: number | null): boolean {
  return Number.isFinite(weight) && weight > concentrationLimit({ targetWeight });
}

export type RiskBreachSeverity = 'high' | 'medium' | 'low';

export interface RiskBreachThresholds {
  /** 单一标的权重上限（%）；未覆盖时沿用 concentrationLimit 的目标口径。 */
  concentrationPct: number;
  /** 单一市场上限（%）。 */
  singleMarketPct: number;
  /** 单一行业上限（%）。 */
  sectorPct: number;
  /** 组合最大回撤上限（%，按幅度的正值比较）。 */
  drawdownPct: number;
}

export const DEFAULT_RISK_BREACH_THRESHOLDS: RiskBreachThresholds = {
  concentrationPct: 25,
  singleMarketPct: 70,
  sectorPct: 40,
  drawdownPct: 15,
};

export type RiskWeightBuckets =
  | Record<string, number | null | undefined>
  | Array<{ key: string; weight?: number | null }>
  | null;

export interface RiskBreachInput {
  /** 组合风险指标：权重均为百分数。 */
  maxWeight?: number | null;
  targetWeight?: number | null;
  /** 接受 Record 或 portfolioRisk 返回的 byMarket/bySector 数组。 */
  marketWeights?: RiskWeightBuckets;
  sectorWeights?: RiskWeightBuckets;
  /** 最大回撤，允许传 -12.3 或 12.3。 */
  drawdownPct?: number | null;
  thresholds?: Partial<RiskBreachThresholds>;
}

export interface RiskBreach {
  rule: 'concentration' | 'single-market' | 'sector' | 'drawdown';
  label: string;
  value: number;
  limit: number;
  severity: RiskBreachSeverity;
}

function finitePositive(value: number | null | undefined): number | null {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function severityOf(value: number, limit: number, base: RiskBreachSeverity): RiskBreachSeverity {
  return value >= limit * 1.5 ? 'high' : base;
}

function weightEntries(buckets: RiskWeightBuckets | undefined): Array<[string, number]> {
  if (!buckets) return [];
  if (Array.isArray(buckets)) {
    return buckets.map((b) => [b.key, Number(b.weight)] as [string, number]);
  }
  return Object.entries(buckets).map(([key, value]) => [key, Number(value)] as [string, number]);
}

/**
 * 硬阈值检查：只返回实际越界的规则，不生成减仓建议。
 * 全部阈值可传入覆盖；未传集中度阈值时沿用 concentrationLimit 的目标权重口径。
 */
export function riskBreach(input: RiskBreachInput): RiskBreach[] {
  const limits = { ...DEFAULT_RISK_BREACH_THRESHOLDS, ...input.thresholds };
  const breaches: RiskBreach[] = [];
  const concentrationLimitValue = finitePositive(input.thresholds?.concentrationPct)
    ?? (input.targetWeight != null
      ? concentrationLimit({ targetWeight: input.targetWeight })
      : DEFAULT_RISK_BREACH_THRESHOLDS.concentrationPct);

  const maxWeight = finitePositive(input.maxWeight);
  if (maxWeight != null && maxWeight > concentrationLimitValue) {
    breaches.push({
      rule: 'concentration',
      label: '单一标的集中度',
      value: maxWeight,
      limit: concentrationLimitValue,
      severity: severityOf(maxWeight, concentrationLimitValue, 'medium'),
    });
  }

  const marketLimit = finitePositive(limits.singleMarketPct);
  if (marketLimit != null) {
    for (const [name, raw] of weightEntries(input.marketWeights)) {
      const value = finitePositive(raw);
      if (value != null && value > marketLimit) {
        breaches.push({
          rule: 'single-market',
          label: `单一市场：${name}`,
          value,
          limit: marketLimit,
          severity: severityOf(value, marketLimit, 'medium'),
        });
      }
    }
  }

  const sectorLimit = finitePositive(limits.sectorPct);
  if (sectorLimit != null) {
    for (const [name, raw] of weightEntries(input.sectorWeights)) {
      const value = finitePositive(raw);
      if (value != null && value > sectorLimit) {
        breaches.push({
          rule: 'sector',
          label: `单一行业：${name}`,
          value,
          limit: sectorLimit,
          severity: severityOf(value, sectorLimit, 'medium'),
        });
      }
    }
  }

  const drawdownLimit = finitePositive(limits.drawdownPct);
  const rawDrawdown = Number(input.drawdownPct);
  const drawdown = Number.isFinite(rawDrawdown) ? Math.abs(rawDrawdown) : null;
  if (drawdownLimit != null && drawdown != null && drawdown > drawdownLimit) {
    breaches.push({
      rule: 'drawdown',
      label: '组合最大回撤',
      value: drawdown,
      limit: drawdownLimit,
      severity: 'high',
    });
  }

  const severityOrder = { high: 0, medium: 1, low: 2 } as const;
  return breaches.sort((a, b) =>
    severityOrder[a.severity] - severityOrder[b.severity]
    || b.value / b.limit - a.value / a.limit
    || a.label.localeCompare(b.label));
}
