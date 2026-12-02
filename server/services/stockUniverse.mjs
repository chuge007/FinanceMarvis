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

function universeKey(scope) {
  return `${UNIVERSE_PREFIX}${scope === 'all' ? 'all' : 'hs300'}`;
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

  async function loadUniverse(scope = 'hs300') {
    const key = universeKey(scope);
    const hit = db.getSnapshot?.(key);
    if (hit?.payload?.rows?.length && Date.now() / 1000 - Number(hit.updatedAt ?? 0) < DAY) {
      return hit.payload;
    }
    const res = await sidecarCall('baostock.universe', {
      day: new Date().toISOString().slice(0, 10),
      scope,
    }, 60_000, 3);
    if (!res?.ok) throw new Error(res?.error?.message ?? 'Baostock 股票池不可用');
    const payload = {
      rows: res.result?.rows ?? [],
      day: res.result?.day ?? new Date().toISOString().slice(0, 10),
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

  async function fetch({ market = 'CN', scope = 'hs300' } = {}) {
    const [universe, bulk] = await Promise.all([
      loadUniverse(scope),
      loadBulkFinancials(latestReportDate()),
    ]);
    const bySymbol = new Map(bulk.rows.map((row) => [String(row.symbol), row]));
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
