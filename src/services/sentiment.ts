/**
 * 情绪引擎 API - 数据来源: alternative.me Fear & Greed + Yahoo/CBOE 期权情绪 + A 股实时源。
 * 支持 US/CN 市场分离；取不到真实数据时明确标 available:false，不生成随机数、不回退 mock。
 */
import { fngApi } from './api';
import { fetchOptionsSentiment } from './optionsSentiment';
import { fetchCNSentimentReal } from './cnSentiment';
import type { SentimentSnapshot, FNGDay, FNGResponse } from '../types/sentiment';
import type { Market } from '../stores/useAppStore';

/** 在既有快照类型上补充可用性标记；未取到真实值时 value 为 NaN（JSON 序列化为 null）。 */
export type SentimentResult = SentimentSnapshot & {
  available: boolean;
  missing?: string[];
};

function unavailable(missing: string[]): SentimentResult {
  return {
    available: false,
    missing,
    value: Number.NaN,
    classification: 'Unavailable',
    timestamp: new Date().toISOString(),
    trend: [],
    subIndices: [],
    vix: null,
    putCallRatio: undefined,
    reading: `数据不可用：${missing.join('；')}。不生成模拟情绪分。`,
  };
}

// ─── A股情绪快照 ───
async function fetchCNSentiment(): Promise<SentimentResult> {
  try {
    const real = await fetchCNSentimentReal();
    if (real) return { ...real, available: true };
  } catch {
    // 实时源异常，直接标缺，不用随机数/本地估值模型补位。
  }
  return unavailable(['A 股实时情绪源（东财指数 K 线 / 涨跌家数）不可得']);
}

// ─── 主情绪快照 ───
export async function fetchSentiment(market: Market = 'US'): Promise<SentimentResult> {
  if (market === 'CN') {
    return fetchCNSentiment();
  }

  try {
    const [{ data }, options] = await Promise.all([
      fngApi.get<FNGResponse>('/fng/', { params: { limit: 30 } }),
      fetchOptionsSentiment().catch(() => null),
    ]);

    if (!data?.data?.length) return unavailable(['alternative.me Fear & Greed 无数据']);

    const fngData: FNGDay[] = data.data;
    const latest = fngData[0];
    const value = parseInt(latest.value, 10);
    if (!Number.isFinite(value)) return unavailable(['alternative.me Fear & Greed 数值非法']);
    const classification = latest.value_classification;

    // 构建历史趋势（只使用上游真实日值）
    const trend: { date: string; value: number }[] = [...fngData]
      .reverse()
      .map((d) => ({
        date: new Date(parseInt(d.timestamp, 10) * 1000).toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' }),
        value: parseInt(d.value, 10),
      }))
      .filter((d) => Number.isFinite(d.value));

    // alternative.me 公开接口不提供 7 个子因子的分项数值；留空，不用总分加随机数伪装。
    const totalRatio = options?.ratios.find((r) => r.key === 'TOTAL PUT/CALL RATIO')?.value ?? null;
    const yahooVix = options?.quotes['^VIX']?.price ?? null;
    const putCall = totalRatio ?? null;
    const verdict = options?.verdict;
    const missing = ['alternative.me 不公开 7 个子指数的分项数值'];
    if (!yahooVix) missing.push('Yahoo ^VIX 报价不可得');
    if (!options?.available) missing.push('CBOE/Yahoo 期权情绪不可得');

    return {
      available: true,
      missing,
      value,
      classification,
      timestamp: new Date(parseInt(latest.timestamp, 10) * 1000).toISOString(),
      trend,
      subIndices: [],
      vix: yahooVix,
      putCallRatio: putCall !== null ? putCall.toFixed(2) : undefined,
      options,
      optionsVerdict: verdict,
      reading: `${getReading(value, classification)}${verdict ? ` 期权情绪：${verdict}` : ''}`,
    };
  } catch {
    return unavailable(['alternative.me Fear & Greed / Yahoo 期权情绪请求失败']);
  }
}

// ─── 解读 ───
function getReading(value: number, classification: string): string {
  if (value >= 75) return `当前 ${value}，${classification}。市场情绪极度亢奋，追高风险加大，建议保持冷静、逐步减仓或设置止盈。历史上极端贪婪区域往往伴随短期回调。`;
  if (value >= 55) return `当前 ${value}，${classification}。市场偏乐观，但尚未过热。可维持仓位，关注是否进入极端区域。`;
  if (value >= 45) return `当前 ${value}，${classification}。市场多空均衡，无明确方向。适合观望或根据基本面择机布局。`;
  if (value >= 25) return `当前 ${value}，${classification}。市场偏悲观，恐慌情绪蔓延。逆向投资者可关注优质标的的错杀机会，但需控制仓位、分批建仓。`;
  return `当前 ${value}，${classification}。市场极度恐慌，往往是中长期布局的良机。巴菲特名言"别人恐惧时贪婪"正对应此类时刻，但仍需评估基本面是否恶化。`;
}
