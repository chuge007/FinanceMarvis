/**
 * 选股数据服务：Baostock 全市场/HS300 股票池 + AkShare 东财批量财务。
 *
 * 免费链路：
 *  - 股票池：Baostock query_all_stock（按交易日）或 HS300 当前成分；
 *  - 财务：AkShare stock_zcfz_em / stock_lrb_em / stock_xjll_em，一次取 5000+ 只；
 *  - 缓存：股票池 1 天、批量财务 7 天；没有数据就返回空覆盖，不伪造。
 *
 * 边界：HS300 是当前成分；全市场是当日可交易列表；批量财务是“最新报告期”，
 * 不是历史 PIT 截面。页面必须显示来源、报告期与覆盖。
 */
const DAY = 86_400
const UNIVERSE_PREFIX = 'stock:universe:CN:'
const BULK_PREFIX = 'stock:fin:bulk:'

function universeKey(scope, day) {
  const base = scope === 'all' ? 'all' : 'hs300';
  return day ? `${UNIVERSE_PREFIX}${base}:${day}` : `${UNIVERSE_PREFIX}${base}`;
}

const FIN_FIELDS = [
  'revenue', 'netProfit', 'roe', 'grossMargin', 'debtRatio',
  'operatingCashFlow', 'revenueGrowth', 'profitGrowth',
  'pe', 'pb', 'marketCap', 'statDate', 'pubDate',
];

/** asOf 之前最近 N 个季末，格式 YYYYMMDD，严格小于 asOf。 */
export function reportDatesBefore(asOf, count = 8) {
  const day = String(asOf).replace(/-/g, '');
  if (!/^\d{8}$/.test(day)) return [];
  const year = Number(day.slice(0, 4));
  const ends = [];
  for (let y = year - 3; y <= year; y += 1) {
    for (const q of ['0331', '0630', '0930', '1231']) ends.push(`${y}${q}`);
  }
  return ends.filter((d) => d < day).sort().slice(-count);
}

function latestReportDate() {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  if (month <= 3) return `${year - 1}1231`;
  if (month <= 6) return `${year}0331`;
  if (month <= 9) return `${year}0630`;
  return `${year}0930`;
}

export function createStockUniverse({ dataSidecar, db, log = () => {} } = {}) {
  async function sidecarCall(method, params, timeoutMs = 60_000, attempts = 2) {
    let last = null;
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      const res = await dataSidecar.call(method, params, timeoutMs);
      if (res.ok) return res;
      last = res;
      await new Promise((resolve) => setTimeout(resolve, 1200));
    }
    return last;
  }

  async function loadUniverse(scope = 'hs300', day) {
    const targetDay = day || new Date().toISOString().slice(0, 10);
    const key = universeKey(scope, day);
    const hit = db.getSnapshot?.(key);
    if (hit?.payload?.rows?.length && Date.now() / 1000 - Number(hit.updatedAt ?? 0) < DAY) {
      return hit.payload;
    }
    const res = await sidecarCall('baostock.universe', { day: targetDay, scope }, 60_000, 3);
    if (!res?.ok) throw new Error(res?.error?.message ?? 'Baostock 股票池不可用');
    const payload = {
      rows: res.result?.rows ?? [],
      day: res.result?.day ?? targetDay,
      source: res.result?.source ?? 'baostock',
      scope,
      fetchedAt: new Date().toISOString(),
    };
    if (!payload.rows.length) throw new Error('Baostock 股票池为空');
    db.putSnapshot?.(key, payload, { ttl: DAY });
    return payload;
  }

  async function loadBulkFinancials(reportDate) {
    const key = `${BULK_PREFIX}${reportDate}`;
    const hit = db.getSnapshot?.(key);
    if (hit?.payload?.rows?.length && Date.now() / 1000 - Number(hit.updatedAt ?? 0) < 7 * DAY) {
      return hit.payload;
    }
    const res = await sidecarCall('akshare.financials_bulk', { date: reportDate }, 120_000, 2);
    if (!res?.ok) throw new Error(res?.error?.message ?? '批量财务不可用');
    const payload = {
      rows: res.result?.rows ?? [],
      date: reportDate,
      count: res.result?.count ?? 0,
      fetchedAt: new Date().toISOString(),
    };
    if (!payload.rows.length) throw new Error('批量财务为空');
    db.putSnapshot?.(key, payload, { ttl: 7 * DAY });
    return payload;
  }

  /** 首次抓取即冻结：pit:fin 快照永久保留，不被「当前视图」覆盖。 */
  async function loadPitBulk(reportDate) {
    const key = `pit:fin:${reportDate}`;
    const hit = db.getSnapshot?.(key);
    if (hit?.payload?.rows?.length) return hit.payload;
    const res = await sidecarCall('akshare.financials_bulk', { date: reportDate }, 120_000, 2);
    if (!res?.ok) throw new Error(res?.error?.message ?? '批量财务不可用');
    const payload = {
      rows: res.result?.rows ?? [],
      date: reportDate,
      count: res.result?.count ?? 0,
      fetchedAt: new Date().toISOString(),
      caliber: 'first-observed PIT：首次抓取冻结，非公告当日原始版本',
    };
    if (!payload.rows.length) throw new Error('批量财务为空');
    db.putSnapshot?.(key, payload, { ttl: 0, asOf: reportDate });
    return payload;
  }

  async function fetch({ market = 'CN', scope = 'hs300', asOf } = {}) {
    const pitDay = typeof asOf === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(asOf) ? asOf : null;
    let universe;
    let bulk;
    let bySymbol;

    if (pitDay) {
      const periods = reportDatesBefore(pitDay, 8);
      if (!periods.length) throw new Error('asOf 早于可用报告期，无法构成 PIT 截面');
      const snapshots = await Promise.all(periods.map(loadPitBulk));
      universe = await loadUniverse(scope, pitDay);
      bySymbol = new Map();
      for (const snap of snapshots) {
        for (const raw of snap.rows) {
          const symbol = String(raw.symbol ?? '');
          const pub = String(raw.pubDate ?? '').slice(0, 10);
          // 披露日晚于调仓日不可用；pubDate 缺失也按未披露处理，不用 statDate 代替。
          if (!symbol || !/^\d{4}-\d{2}-\d{2}$/.test(pub) || pub > pitDay) continue;
          const stat = String(raw.statDate ?? raw.asOf ?? snap.date);
          const prev = bySymbol.get(symbol);
          if (!prev || stat > String(prev.statDate ?? prev.asOf ?? '')) {
            bySymbol.set(symbol, { ...raw, statDate: stat, pubDate: pub, asOf: stat });
          }
        }
      }
      const latest = [...bySymbol.values()].map((r) => String(r.statDate ?? '')).sort().at(-1) ?? null;
      bulk = { date: latest, rows: [...bySymbol.values()] };
    } else {
      [universe, bulk] = await Promise.all([
        loadUniverse(scope),
        loadBulkFinancials(latestReportDate()),
      ]);
      bySymbol = new Map(bulk.rows.map((row) => [String(row.symbol), row]));
    }
    let covered = 0;

    const rows = universe.rows.map((item) => {
      const symbol = String(item.code).split('.')[1] ?? String(item.code);
      const fin = bySymbol.get(symbol);
      const base = {
        symbol,
        code: item.code,
        market: 'CN',
        name: item.name,
        asOf: universe.day,
        listed: item.tradeStatus === '1',
        isST: /ST/i.test(item.name ?? ''),
        suspended: item.tradeStatus !== '1',
        source: 'baostock+akshare',
      };
      if (!fin) {
        return {
          ...base,
          revenue: null,
          netProfit: null,
          roe: null,
          grossMargin: null,
          debtRatio: null,
          operatingCashFlow: null,
          profitGrowth: null,
          revenueGrowth: null,
          pe: null,
          pb: null,
          marketCap: null,
        };
      }
      covered += 1;
      if (pitDay) {
        const fields = {};
        for (const key of FIN_FIELDS) fields[key] = fin?.[key] ?? null;
        return { ...base, ...fields, name: item.name };
      }
      return {
        ...base,
        ...fin,
        name: item.name,
        listed: base.listed,
        isST: base.isST,
        suspended: base.suspended,
        source: 'baostock+akshare',
      };
    });

    return {
      rows,
      coverage: { covered, total: rows.length },
      source: universe.source,
      reportDate: bulk.date,
      asOf: universe.day,
      market,
      scope: universe.scope ?? scope,
      ...(pitDay ? {
        pitAsOf: pitDay,
        caliber: 'first-observed PIT：按 pubDate <= asOf 选最新报告期；首次抓取冻结，非公告当日原始版本',
      } : {}),
    };
  }

  return {
    fetch,
    loadUniverse,
    status(scope = 'hs300') {
      const hit = db.getSnapshot?.(universeKey(scope));
      return {
        available: true,
        source: hit?.payload?.source ?? null,
        asOf: hit?.payload?.day ?? null,
        total: hit?.payload?.rows?.length ?? 0,
        scope: hit?.payload?.scope ?? scope,
      };
    },
  };
}
