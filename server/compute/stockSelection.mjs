/**
 * 选股纯函数：只做“可投资性门禁 + 分模板因子排序”。
 *
 * 三条硬规则：
 *  - 缺失字段返回 null，不记 0 分；
 *  - 覆盖不足、ST、停牌、流动性不足直接剔除，不参与排名；
 *  - 不合成“综合看好分”，每个模板的因子分与剔除原因都明列。
 */
export const DEFAULT_RULES = {
  minFields: 6,
  minListedDays: 120,
  minAdv: 5_000_000,
  minFactors: 2,
};

export const TEMPLATE_FACTORS = {
  quality: [
    { id: 'roe', label: 'ROE', field: 'roe', direction: 1 },
    { id: 'grossMargin', label: '毛利率', field: 'grossMargin', direction: 1 },
    { id: 'debtRatio', label: '负债率', field: 'debtRatio', direction: -1 },
    { id: 'netProfit', label: '净利润', field: 'netProfit', direction: 1 },
  ],
  growth: [
    { id: 'revenueGrowth', label: '营收增速', field: 'revenueGrowth', direction: 1 },
    { id: 'profitGrowth', label: '利润增速', field: 'profitGrowth', direction: 1 },
    { id: 'roe', label: 'ROE', field: 'roe', direction: 1 },
  ],
  defensive: [
    { id: 'lowVol', label: '低波动', field: 'volatility', direction: -1 },
    { id: 'dividendYield', label: '股息率', field: 'dividendYield', direction: 1 },
    { id: 'debtRatio', label: '负债率', field: 'debtRatio', direction: -1 },
    { id: 'beta', label: 'Beta', field: 'beta', direction: -1 },
  ],
};

export const REQUIRED_FIELDS = [
  'revenue',
  'netProfit',
  'roe',
  'grossMargin',
  'debtRatio',
  'operatingCashFlow',
  'profitGrowth',
];

export function coverageOf(row) {
  const missing = REQUIRED_FIELDS.filter((field) => row?.[field] == null || !Number.isFinite(Number(row[field])));
  return {
    available: REQUIRED_FIELDS.length - missing.length,
    required: REQUIRED_FIELDS.length,
    missing,
  };
}

export function isEligible(row, rules = DEFAULT_RULES) {
  const coverage = coverageOf(row);
  const exclusions = [];
  if (!row?.listed) exclusions.push('未上市/已退市');
  if (row?.isST) exclusions.push('ST/风险警示');
  if (row?.suspended) exclusions.push('停牌');
  if (row?.listedDays != null && Number.isFinite(Number(row.listedDays)) && Number(row.listedDays) < rules.minListedDays) {
    exclusions.push(`上市不足 ${rules.minListedDays} 天`);
  }
  if (row?.adv != null && Number.isFinite(Number(row.adv)) && Number(row.adv) < rules.minAdv) {
    exclusions.push('流动性不足');
  }
  if (coverage.available < rules.minFields) {
    exclusions.push(`财务覆盖不足 ${coverage.available}/${coverage.required}`);
  }
  return { eligible: exclusions.length === 0, exclusions, coverage };
}

function mean(values) {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function std(values) {
  const avg = mean(values);
  return Math.sqrt(values.reduce((sum, value) => sum + (value - avg) ** 2, 0) / values.length);
}

export function scoreTemplate(rows, template = 'quality', rules = DEFAULT_RULES) {
  const definitions = TEMPLATE_FACTORS[template];
  if (!definitions) throw new Error(`未知选股模板 ${template}`);

  const scored = rows.map((row) => {
    const gate = isEligible(row, rules);
    return { row, ...gate };
  });

  const factorStats = new Map();
  for (const definition of definitions) {
    const values = scored
      .filter((item) => item.eligible)
      .map((item) => item.row?.[definition.field])
      .filter((value) => value != null && Number.isFinite(Number(value)))
      .map((value) => Number(value));
    const avg = values.length ? mean(values) : null;
    const deviation = values.length > 1 ? std(values) : null;
    factorStats.set(definition.id, { avg, deviation });
  }

  const candidates = scored.map((item) => {
    const factors = definitions.map((definition) => {
      const rawValue = item.row?.[definition.field];
      const value = rawValue == null || !Number.isFinite(Number(rawValue)) ? null : Number(rawValue);
      const stat = factorStats.get(definition.id);
      const z = value == null || stat?.avg == null || !stat.deviation
        ? null
        : ((value - stat.avg) / stat.deviation) * definition.direction;
      return {
        id: definition.id,
        label: definition.label,
        raw: value,
        z,
        note: value == null ? '未披露/不可得，不记 0 分' : '按市场截面 z-score 排序',
      };
    });
    const usable = factors.filter((factor) => factor.z != null);
    const sortScore = usable.length >= rules.minFactors
      ? usable.reduce((sum, factor) => sum + (factor.z ?? 0), 0) / usable.length
      : null;
    return {
      symbol: item.row?.symbol ?? '',
      name: item.row?.name ?? item.row?.symbol ?? '',
      market: item.row?.market ?? 'CN',
      asOf: item.row?.asOf ?? null,
      template,
      coverage: item.coverage,
      factors,
      exclusions: item.exclusions,
      eligible: item.eligible,
      rank: null,
      sortScore,
    };
  });

  const ranked = candidates
    .filter((candidate) => candidate.eligible && candidate.sortScore != null)
    .sort((a, b) => (b.sortScore ?? 0) - (a.sortScore ?? 0));
  ranked.forEach((candidate, index) => {
    candidate.rank = index + 1;
  });

  return {
    template,
    rankBasis: '等权因子 z 均值，仅用于同模板排序，不是“综合看好分”',
    candidates,
    eligibleCount: ranked.length,
    excludedCount: candidates.length - ranked.length,
  };
}
