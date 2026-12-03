/**
 * 行情解析：把持仓代码映射到本地历史序列或已有快照。
 *
 * 只使用真实上游数据；映射不到、上一收盘缺失或数据过期时返回 null + 原因，
 * 绝不生成估算价格。快照优先（更接近实时），否则用日线最后两个点。
 */
import { apiGet } from '../core/data/client';
import type { SeriesPoint, SeriesResponse } from '../core/data/contracts';

export type QuoteMarket = 'CN' | 'US' | 'HK' | 'CRYPTO' | 'OTHER';

export interface ResolvedQuote {
  symbol: string;
  market: QuoteMarket;
  price: number | null;
  previousClose: number | null;
  changePct: number | null;
  currency: string;
  asOf: string | null;
  source: string;
  stale: boolean;
  missing: string[];
  kind: 'snapshot' | 'series' | 'missing';
}

interface CatalogSource {
  id: string;
  label: string;
  source: string;
  market?: string;
  unit?: string;
}

interface QuoteSnapshotRow {
  symbol?: string;
  name?: string;
  price?: number;
  prevClose?: number;
  previousClose?: number;
  changePct?: number;
  asOf?: string;
}

const DAY = 86_400_000;
const CATALOG_TTL = 30_000;
const SNAPSHOT_TTL = 15_000;

let catalogCache: { at: number; sources: CatalogSource[] } | null = null;
let snapshotCache: { at: number; cn: QuoteSnapshotRow[]; us: QuoteSnapshotRow[] } | null = null;

const CN_INDEX_ALIASES: Record<string, string> = {
  '000001': 'sh000001',
  '000010': 'sh000010',
  '000016': 'sh000016',
  '000300': 'sh000300',
  '000688': 'sh000688',
  '000852': 'sh000852',
  '000905': 'sh000905',
  '399001': 'sz399001',
  '399006': 'sz399006',
};

const US_INDEX_ALIASES: Record<string, string> = {
  '^GSPC': 'usINX',
  '^SPX': 'usINX',
  'SPX': 'usINX',
  'SPY': 'usINX',
  'USINX': 'usINX',
  '^IXIC': 'usIXIC',
  'IXIC': 'usIXIC',
  'QQQ': 'usIXIC',
  'USIXIC': 'usIXIC',
  '^DJI': 'usDJI',
  'DJI': 'usDJI',
  'USDJI': 'usDJI',
  '^VIX': 'usVIX',
  'VIX': 'usVIX',
  'USVIX': 'usVIX',
};

function defaultCurrency(market: QuoteMarket): string {
  return market === 'CN' ? 'CNY' : market === 'HK' ? 'HKD' : market === 'CRYPTO' ? 'USDT' : 'USD';
}

function numberOrNull(value: unknown): number | null {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** 把腾讯的 `20261201103245` 和 Yahoo 的 ISO 统一成可显示的日期。 */
export function normalizeAsOf(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const text = value.trim();
  if (/^\d{14}$/.test(text)) {
    return `${text.slice(0, 4)}-${text.slice(4, 6)}-${text.slice(6, 8)} ${text.slice(8, 10)}:${text.slice(10, 12)}:${text.slice(12, 14)}`;
  }
  return text.replace('T', ' ').replace('Z', '').slice(0, 19);
}

/** 快照新鲜度上限：上游快照 TTL 最长 120s，加前端缓存与时钟偏差，3 分钟后不用于决策。 */
const SNAPSHOT_MAX_AGE_MS = 3 * 60_000;
/** 日线新鲜度上限：约 1 个交易日；跨周末最多 3 个自然日，超过则不用于决策。 */
const SERIES_MAX_AGE_MS = 3 * DAY;

function parseStamp(asOf: string | null): number | null {
  if (!asOf || !asOf.trim()) return null;
  const text = asOf.trim();
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(text)
    ? `${text}T00:00:00`
    : text.replace(' ', 'T').replace('Z', '');
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

function isStale(asOf: string | null, maxAgeMs: number, now = Date.now()): boolean {
  const stamp = parseStamp(asOf);
  if (stamp == null) return true;
  return now - stamp > maxAgeMs;
}

/** 用日线最后两个点构造行情；点数不足时明确缺失。 */
export function quoteFromSeries(
  symbol: string,
  market: QuoteMarket,
  points: SeriesPoint[],
  source: string,
  now = Date.now(),
): ResolvedQuote {
  const usable = points
    .map((p) => ({ date: p.date, value: Number(p.value) }))
    .filter((p) => Number.isFinite(p.value))
    .sort((a, b) => a.date.localeCompare(b.date));
  if (!usable.length) {
    return {
      symbol,
      market,
      price: null,
      previousClose: null,
      changePct: null,
      currency: defaultCurrency(market),
      asOf: null,
      source,
      stale: true,
      missing: ['本地历史库没有该标的序列'],
      kind: 'missing',
    };
  }
  const latest = usable[usable.length - 1];
  const prev = usable.length > 1 ? usable[usable.length - 2] : null;
  return {
    symbol,
    market,
    price: latest.value,
    previousClose: prev?.value ?? null,
    changePct: prev && prev.value !== 0 ? (latest.value / prev.value - 1) * 100 : null,
    currency: defaultCurrency(market),
    asOf: latest.date,
    source,
    stale: isStale(latest.date, SERIES_MAX_AGE_MS, now),
    missing: prev ? [] : ['缺少上一交易日收盘，当日盈亏不可计算'],
    kind: 'series',
  };
}

/** 用已有快照构造行情；快照没有上一收盘时保留 null。 */
export function quoteFromSnapshot(
  symbol: string,
  market: QuoteMarket,
  row: QuoteSnapshotRow,
  source: string,
  now = Date.now(),
): ResolvedQuote {
  const price = numberOrNull(row.price);
  const previousClose = numberOrNull(row.prevClose ?? row.previousClose);
  const changePct = numberOrNull(row.changePct) ?? (price != null && previousClose ? (price / previousClose - 1) * 100 : null);
  const asOf = normalizeAsOf(row.asOf);
  const missing: string[] = [];
  if (price == null) missing.push('快照没有价格');
  if (previousClose == null) missing.push('快照缺少上一收盘，当日盈亏不可计算');
  return {
    symbol,
    market,
    price,
    previousClose,
    changePct,
    currency: defaultCurrency(market),
    asOf,
    source,
    stale: isStale(asOf, SNAPSHOT_MAX_AGE_MS, now),
    missing,
    kind: price == null ? 'missing' : 'snapshot',
  };
}

function snapshotSymbol(symbol: string, market: QuoteMarket): string | null {
  const text = symbol.trim();
  const bare = text.replace(/^cn:index:/, '').replace(/^yahoo:/, '');
  if (market === 'CN') {
    if (CN_INDEX_ALIASES[bare]) return CN_INDEX_ALIASES[bare];
    if (/^(sh|sz)\d{6}$/i.test(bare)) return bare.toLowerCase();
    if (/^\d{6}$/.test(bare)) {
      if (bare.startsWith('399')) return `sz${bare}`;
      if (bare.startsWith('000')) return `sh${bare}`;
      return `sh${bare}`;
    }
    return null;
  }
  if (market === 'US') {
    return US_INDEX_ALIASES[bare.toUpperCase()] ?? null;
  }
  return null;
}

function findSeriesId(sources: CatalogSource[], symbol: string): CatalogSource | null {
  const text = symbol.trim().toLowerCase();
  if (!text) return null;
  const exact = sources.find((s) => s.id.toLowerCase() === text);
  if (exact) return exact;
  const suffix = sources.find((s) => s.id.toLowerCase().endsWith(`:${text}`));
  if (suffix) return suffix;
  const label = sources.find((s) => s.label.toLowerCase() === text);
  if (label) return label;
  return null;
}

async function loadCatalog(): Promise<CatalogSource[]> {
  if (catalogCache && Date.now() - catalogCache.at < CATALOG_TTL) return catalogCache.sources;
  const env = await apiGet<{ sources: CatalogSource[] }>('/catalog');
  const sources = env.data.sources ?? [];
  catalogCache = { at: Date.now(), sources };
  return sources;
}

async function loadSnapshots(): Promise<{ cn: QuoteSnapshotRow[]; us: QuoteSnapshotRow[] }> {
  if (snapshotCache && Date.now() - snapshotCache.at < SNAPSHOT_TTL) return snapshotCache;
  try {
    const env = await apiGet<{ snapshots: Record<string, { quotes?: QuoteSnapshotRow[] }> }>('/snapshot', {
      ids: 'cn:quote-batch,us:quotes',
    });
    const cn = env.data.snapshots?.['cn:quote-batch']?.quotes ?? [];
    const us = env.data.snapshots?.['us:quotes']?.quotes ?? [];
    snapshotCache = { at: Date.now(), cn, us };
    return snapshotCache;
  } catch {
    snapshotCache = { at: Date.now(), cn: [], us: [] };
    return snapshotCache;
  }
}

/** 批量解析：一次目录、一次快照、一次序列请求。 */
export async function resolveQuotes(items: Array<{ symbol: string; market: QuoteMarket }>): Promise<Map<string, ResolvedQuote>> {
  const out = new Map<string, ResolvedQuote>();
  const unique = [...new Map(items.map((i) => [`${i.market}:${i.symbol}`, i])).values()];
  if (!unique.length) return out;

  let sources: CatalogSource[] = [];
  let snapshots = { cn: [] as QuoteSnapshotRow[], us: [] as QuoteSnapshotRow[] };
  const [catalogResult, snapshotResult] = await Promise.allSettled([loadCatalog(), loadSnapshots()]);
  if (catalogResult.status === 'fulfilled') sources = catalogResult.value;
  if (snapshotResult.status === 'fulfilled') snapshots = snapshotResult.value;

  const pending: Array<{ key: string; symbol: string; market: QuoteMarket; seriesId: string; source: string }> = [];

  for (const item of unique) {
    const key = `${item.market}:${item.symbol}`;
    const snapSymbol = snapshotSymbol(item.symbol, item.market);
    if (snapSymbol) {
      const row = (item.market === 'CN' ? snapshots.cn : snapshots.us).find(
        (q) => String(q.symbol ?? '').toLowerCase() === snapSymbol.toLowerCase(),
      );
      if (row) {
        out.set(key, quoteFromSnapshot(item.symbol, item.market, row, item.market === 'CN' ? 'tencent-quote' : 'yahoo-quote'));
        continue;
      }
    }

    const match = findSeriesId(sources, item.symbol);
    if (match) {
      pending.push({ key, symbol: item.symbol, market: item.market, seriesId: match.id, source: match.source });
    } else {
      out.set(key, {
        symbol: item.symbol,
        market: item.market,
        price: null,
        previousClose: null,
        changePct: null,
        currency: defaultCurrency(item.market),
        asOf: null,
        source: 'local',
        stale: true,
        missing: ['本地没有匹配的行情序列或快照，请使用手工估值'],
        kind: 'missing',
      });
    }
  }

  if (pending.length) {
    try {
      const ids = [...new Set(pending.map((p) => p.seriesId))];
      const env = await apiGet<SeriesResponse>('/series', { ids: ids.join(','), range: '1m' });
      const byId = new Map(env.data.series.map((s) => [s.id, s]));
      for (const item of pending) {
        const bundle = byId.get(item.seriesId);
        if (!bundle) {
          out.set(item.key, {
            symbol: item.symbol,
            market: item.market,
            price: null,
            previousClose: null,
            changePct: null,
            currency: defaultCurrency(item.market),
            asOf: null,
            source: item.source,
            stale: true,
            missing: ['序列请求未返回该标的'],
            kind: 'missing',
          });
          continue;
        }
        out.set(item.key, quoteFromSeries(item.symbol, item.market, bundle.points, bundle.meta?.source ?? item.source));
      }
    } catch {
      for (const item of pending) {
        if (out.has(item.key)) continue;
        out.set(item.key, {
          symbol: item.symbol,
          market: item.market,
          price: null,
          previousClose: null,
          changePct: null,
          currency: defaultCurrency(item.market),
          asOf: null,
          source: item.source,
          stale: true,
          missing: ['行情请求失败，当前不可用'],
          kind: 'missing',
        });
      }
    }
  }

  return out;
}

export async function resolveQuote(symbol: string, market: QuoteMarket): Promise<ResolvedQuote> {
  const map = await resolveQuotes([{ symbol, market }]);
  return map.get(`${market}:${symbol}`) ?? {
    symbol,
    market,
    price: null,
    previousClose: null,
    changePct: null,
    currency: defaultCurrency(market),
    asOf: null,
    source: 'local',
    stale: true,
    missing: ['行情解析失败'],
    kind: 'missing',
  };
}

/** 测试或手动刷新后清缓存。 */
export function clearMarketPriceCache() {
  catalogCache = null;
  snapshotCache = null;
}
