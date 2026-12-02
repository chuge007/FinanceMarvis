/**
 * 数据侧车适配器：SEC EDGAR / ccxt / AkShare / 世界银行 / Yahoo / Google Trends / Fama-French。
 *
 * 纪律：侧车未就绪或方法失败时 fetch 返回空数组 / {available:false}，
 * 调度器与健康条会显示「缺」，绝不用模拟值顶替（README 数据可信度分级）。
 */
import { defineSeries } from './base.mjs'

/** 把侧车 {rows} 转成 {date,value} 数值点；过滤非法值，不用 0 顶替。 */
function toPoints(rows, valueKey = 'value') {
  if (!Array.isArray(rows)) return []
  return rows
    .filter((r) => r?.date && Number.isFinite(Number(r[valueKey])))
    .map((r) => ({ date: String(r.date).slice(0, 10), value: Number(r[valueKey]) }))
}

/** 历史库只存数值点：加密最新价用单点的「今日」序列承载，口径写在 caliber。 */
export const SERIES = [
  defineSeries({
    id: 'sidecar:btc-usdt',
    label: 'BTC/USDT 现价（ccxt · Binance）',
    source: 'sidecar-data',
    dataset: 'crypto:major',
    market: 'global',
    freq: 'intraday',
    unit: 'USDT',
    caliber: 'ccxt Binance 公共 ticker.last；非历史序列，仅当日快照，不参与跨日分位',
    ttlSec: 300,
    async fetch(ctx) {
      const res = await ctx.dataSidecar.call('ccxt.ticker', { exchange: 'binance', symbol: 'BTC/USDT' })
      if (!res.ok || !Number.isFinite(res.result?.last)) return []
      return [{ date: new Date().toISOString().slice(0, 10), value: Number(res.result.last) }]
    },
  }),
  defineSeries({
    id: 'sidecar:btc-ohlcv',
    label: 'BTC/USDT 日线收盘（ccxt · Binance）',
    source: 'sidecar-data',
    dataset: 'crypto:major',
    market: 'global',
    freq: 'daily',
    unit: 'USDT',
    caliber: 'ccxt fetch_ohlcv 日线 close；单一交易所 Binance，USDT 计价不等同 USD',
    ttlSec: 3600,
    async fetch(ctx) {
      const res = await ctx.dataSidecar.call('ccxt.ohlcv', { exchange: 'binance', symbol: 'BTC/USDT', timeframe: '1d', limit: 500 })
      if (!res.ok || !Array.isArray(res.result?.rows)) return []
      return res.result.rows
        .filter((r) => r?.date && Number.isFinite(Number(r.close)))
        .map((r) => ({ date: String(r.date).slice(0, 10), value: Number(r.close) }))
    },
  }),
  defineSeries({
    id: 'sidecar:hs300-kline',
    label: '沪深300 前复权日线（baostock 备源）',
    source: 'sidecar-data',
    dataset: 'cn:index-kline',
    market: 'cn',
    freq: 'daily',
    unit: '点',
    caliber: 'baostock sh.000001，请求前复权（指数实际返回 adjustflag=3，无复权语义）；与腾讯主源逐日偏差 ≤0.1% 前不得换主',
    ttlSec: 3600,
    async fetch(ctx) {
      const end = new Date().toISOString().slice(0, 10)
      const start = new Date(Date.now() - 365 * 86_400_000).toISOString().slice(0, 10)
      const res = await ctx.dataSidecar.call('baostock.kline', { code: 'sh.000001', start, end, frequency: 'd', adjustflag: '2' })
      if (!res.ok || !Array.isArray(res.result?.rows)) return []
      return res.result.rows
        .filter((r) => r?.date && Number.isFinite(Number(r.close)))
        .map((r) => ({ date: String(r.date).slice(0, 10), value: Number(r.close) }))
    },
  }),

  // ── 世界银行：中国 / 美国 GDP 现价美元（年度，免 Key）────────────────
  defineSeries({
    id: 'wb:CN-gdp-usd',
    label: '中国 GDP（现价美元 · 世界银行）',
    source: 'sidecar-data',
    dataset: 'macro:global',
    market: 'cn',
    freq: 'yearly',
    unit: '美元',
    caliber: 'World Bank WDI NY.GDP.MKTP.CD；年度，现价美元',
    ttlSec: 86_400,
    async fetch(ctx) {
      const res = await ctx.dataSidecar.call('wbgapi.series', { indicator: 'NY.GDP.MKTP.CD', economies: ['CHN'] })
      if (!res.ok) return []
      return toPoints((res.result?.rows ?? []).filter((r) => r.economy === 'CHN'))
    },
  }),
  defineSeries({
    id: 'wb:US-gdp-usd',
    label: '美国 GDP（现价美元 · 世界银行）',
    source: 'sidecar-data',
    dataset: 'macro:global',
    market: 'us',
    freq: 'yearly',
    unit: '美元',
    caliber: 'World Bank WDI NY.GDP.MKTP.CD；年度，现价美元',
    ttlSec: 86_400,
    async fetch(ctx) {
      const res = await ctx.dataSidecar.call('wbgapi.series', { indicator: 'NY.GDP.MKTP.CD', economies: ['USA'] })
      if (!res.ok) return []
      return toPoints((res.result?.rows ?? []).filter((r) => r.economy === 'USA'))
    },
  }),

  // ── yfinance：SPY EOD（需代理，免 Key）─────────────────────────────────
  defineSeries({
    id: 'yfin:spy-eod',
    label: 'SPY 前复权日线（Yahoo 侧车）',
    source: 'sidecar-data',
    dataset: 'us:eod',
    market: 'us',
    freq: 'daily',
    unit: '美元',
    caliber: 'Yahoo 非官方接口前复权日线；需代理；与 FMP 主源交叉核对后才可换主',
    ttlSec: 3600,
    async fetch(ctx) {
      const res = await ctx.dataSidecar.call('yfinance.history', { symbol: 'SPY', period: '2y' })
      if (!res.ok) return []
      return toPoints(res.result?.rows, 'close')
    },
  }),

  // ── yahooquery：SPY EOD，与 yfinance 交叉核对 ──────────────────────────
  defineSeries({
    id: 'yq:spy-eod',
    label: 'SPY 日线（yahooquery 备源）',
    source: 'sidecar-data',
    dataset: 'us:eod',
    market: 'us',
    freq: 'daily',
    unit: '美元',
    caliber: 'Yahoo chart 日线（yahooquery）；与 yfinance / FMP 交叉核对后才可换主',
    ttlSec: 3600,
    async fetch(ctx) {
      const res = await ctx.dataSidecar.call('yahooquery.history', { symbol: 'SPY', period: '2y' })
      if (!res.ok) return []
      return toPoints(res.result?.rows, 'close')
    },
  }),

  // ── efinance：平安银行日线与基金净值，国内直连 ───────────────────────
  defineSeries({
    id: 'ef:000001-kline',
    label: '平安银行日线（efinance 前复权）',
    source: 'sidecar-data',
    dataset: 'cn:index-kline',
    market: 'cn',
    freq: 'daily',
    unit: '元',
    caliber: 'efinance/东财日线 klt=101 fqt=1；A 股个股备源',
    ttlSec: 3600,
    async fetch(ctx) {
      const res = await ctx.dataSidecar.call('efinance.stock_history', { symbol: '000001', beg: '20150101' })
      if (!res.ok) return []
      return toPoints(res.result?.rows, 'close')
    },
  }),
  defineSeries({
    id: 'ef:000001-fund',
    label: '基金 000001 单位净值（efinance）',
    source: 'sidecar-data',
    dataset: 'cn:fund-nav',
    market: 'cn',
    freq: 'daily',
    unit: '元',
    caliber: 'efinance/东财基金单位净值；非货币基金',
    ttlSec: 86_400,
    async fetch(ctx) {
      const res = await ctx.dataSidecar.call('efinance.fund_history', { symbol: '000001', pz: 40000 })
      if (!res.ok) return []
      return toPoints(res.result?.rows, 'value')
    },
  }),

  // ── 通达信 TCP：服务器可达时补 A 股日线 ─────────────────────────────
  defineSeries({
    id: 'mootdx:000001-kline',
    label: '平安银行日线（mootdx 备源）',
    source: 'sidecar-data',
    dataset: 'cn:index-kline',
    market: 'cn',
    freq: 'daily',
    unit: '元',
    caliber: 'mootdx/TDX 日线；本机网络需允许通达信行情服务器，否则显示缺',
    ttlSec: 3600,
    async fetch(ctx) {
      const res = await ctx.dataSidecar.call('mootdx.kline', { symbol: '000001', limit: 800 })
      if (!res.ok) return []
      return toPoints(res.result?.rows, 'close')
    },
  }),
  defineSeries({
    id: 'pytdx:000001-kline',
    label: '平安银行日线（pytdx 备源）',
    source: 'sidecar-data',
    dataset: 'cn:index-kline',
    market: 'cn',
    freq: 'daily',
    unit: '元',
    caliber: 'pytdx/TDX 日线；本机网络需允许通达信行情服务器，否则显示缺',
    ttlSec: 3600,
    async fetch(ctx) {
      const res = await ctx.dataSidecar.call('pytdx.kline', { symbol: '000001', limit: 800 })
      if (!res.ok) return []
      return toPoints(res.result?.rows, 'close')
    },
  }),

  // ── Google Trends：BTC 搜索热度（情绪代理，非官方）────────────────────
  defineSeries({
    id: 'trends:bitcoin',
    label: 'Bitcoin 搜索热度（Google Trends）',
    source: 'sidecar-data',
    dataset: 'sentiment:attention',
    market: 'global',
    freq: 'daily',
    unit: '指数',
    caliber: 'Google Trends 指数化搜索热度 0-100；非官方接口，仅作关注度代理',
    ttlSec: 86_400,
    async fetch(ctx) {
      const res = await ctx.dataSidecar.call('pytrends.interest', { keywords: ['bitcoin'], timeframe: 'today 12-m' })
      if (!res.ok) return []
      return toPoints(res.result?.rows, 'bitcoin')
    },
  }),

  // ── Fama-French 因子（月度，免 Key）───────────────────────────────────
  defineSeries({
    id: 'ff:mkt',
    label: 'Fama-French 市场风险溢价 MKT（月度）',
    source: 'sidecar-data',
    dataset: 'factor:ff',
    market: 'us',
    freq: 'monthly',
    unit: '%',
    caliber: 'Kenneth French 数据库 F-F_Research_Data_Factors；月度 MKT',
    ttlSec: 86_400,
    async fetch(ctx) {
      const res = await ctx.dataSidecar.call('pandas_reader.famafrench', { name: 'F-F_Research_Data_Factors', start: '2015-01-01' })
      if (!res.ok) return []
      return toPoints(res.result?.rows)
    },
  }),
]

/** 快照：SEC 文件清单、A 股龙虎榜、基金净值——返回结构化 rows 供前端展示。 */
export const STRUCTURE_SNAPSHOTS = [
  {
    id: 'cn:market-activity',
    label: 'A 股市场活跃度（全市场涨跌 / 涨跌停）',
    source: 'sidecar-data',
    ttlSec: 300,
    async fetch(ctx) {
      const res = await ctx.dataSidecar.call('akshare.market_activity', {})
      if (!res.ok) return { available: false, reason: res.error?.message ?? '市场活跃度不可得' }
      const data = res.result?.data ?? {}
      return {
        available: true,
        asOf: data.asOf || new Date().toISOString().slice(0, 10),
        data,
        rows: res.result?.rows ?? [],
        caliber: '乐咕乐股全市场涨跌 / 涨跌停统计；与 31 行业宽度分开',
      }
    },
  },
  {
    id: 'cn:limit-pool',
    label: 'A 股涨停 / 跌停池',
    source: 'sidecar-data',
    ttlSec: 300,
    async fetch(ctx) {
      const date = new Date().toISOString().slice(0, 10).replace(/-/g, '')
      const [up, down] = await Promise.all([
        ctx.dataSidecar.call('akshare.limit_pool', { pool: 'up', date }),
        ctx.dataSidecar.call('akshare.limit_pool', { pool: 'down', date }),
      ])
      const upRows = up.ok ? (up.result?.rows ?? []) : []
      const downRows = down.ok ? (down.result?.rows ?? []) : []
      if (!upRows.length && !downRows.length) {
        return { available: false, reason: up.error?.message ?? down.error?.message ?? '涨停/跌停池不可得' }
      }
      return {
        available: true,
        asOf: new Date().toISOString().slice(0, 10),
        up: upRows,
        down: downRows,
        caliber: '东财涨停池 / 跌停池；连板与封板资金分列，不合成情绪分',
      }
    },
  },
]

export const SNAPSHOTS = [
  {
    id: 'us:filings',
    label: 'SEC EDGAR 最新文件',
    source: 'sidecar-data',
    ttlSec: 21_600,
    async fetch(ctx) {
      const res = await ctx.dataSidecar.call('edgar.filings', { ticker: 'AAPL', limit: 10 })
      if (!res.ok) return { available: false, reason: res.error?.message ?? 'EDGAR 不可得' }
      return { available: true, asOf: new Date().toISOString().slice(0, 10), rows: res.result?.rows ?? [] }
    },
  },
  {
    id: 'us:quote-yahooquery',
    label: '美股一致预期摘要（yahooquery）',
    source: 'sidecar-data',
    ttlSec: 21_600,
    async fetch(ctx) {
      const res = await ctx.dataSidecar.call('yahooquery.fundamentals', { symbol: 'AAPL' })
      if (!res.ok) return { available: false, reason: res.error?.message ?? 'yahooquery 不可得' }
      return { available: true, asOf: new Date().toISOString().slice(0, 10), rows: [], value: res.result?.value ?? {}, caliber: res.result?.caliber }
    },
  },
  {
    id: 'cn:lhb',
    label: 'A 股龙虎榜（AkShare）',
    source: 'sidecar-data',
    ttlSec: 86_400,
    async fetch(ctx) {
      const date = new Date().toISOString().slice(0, 10)
      const res = await ctx.dataSidecar.call('akshare.stock_lhb', { date })
      if (!res.ok) return { available: false, reason: res.error?.message ?? '龙虎榜不可得' }
      return { available: true, asOf: date, rows: res.result?.rows ?? [] }
    },
  },
  {
    id: 'us:filings-13f',
    label: 'SEC EDGAR 13F 持仓文件',
    source: 'sidecar-data',
    ttlSec: 86_400,
    async fetch(ctx) {
      const res = await ctx.dataSidecar.call('edgar.13f', { ticker: 'AAPL', limit: 20 })
      if (!res.ok) return { available: false, reason: res.error?.message ?? '13F 不可得' }
      return { available: true, asOf: new Date().toISOString().slice(0, 10), rows: res.result?.rows ?? [] }
    },
  },
  {
    id: 'cn:margin-sidecar',
    label: 'A 股两融（AkShare 备源）',
    source: 'sidecar-data',
    ttlSec: 86_400,
    async fetch(ctx) {
      const res = await ctx.dataSidecar.call('akshare.margin', {})
      if (!res.ok) return { available: false, reason: res.error?.message ?? '两融不可得' }
      return { available: true, asOf: new Date().toISOString().slice(0, 10), rows: res.result?.rows ?? [], caliber: res.result?.caliber }
    },
  },
  {
    id: 'cn:sector-flow-sidecar',
    label: 'A 股行业资金流（AkShare 备源）',
    source: 'sidecar-data',
    ttlSec: 3600,
    async fetch(ctx) {
      const res = await ctx.dataSidecar.call('akshare.sector_flow', {})
      if (!res.ok) return { available: false, reason: res.error?.message ?? '板块资金流不可得' }
      return { available: true, asOf: new Date().toISOString().slice(0, 10), rows: res.result?.rows ?? [], caliber: res.result?.caliber }
    },
  },
  {
    id: 'cn:futures-sidecar',
    label: '商品期货连续合约（AkShare）',
    source: 'sidecar-data',
    ttlSec: 3600,
    async fetch(ctx) {
      const res = await ctx.dataSidecar.call('akshare.futures', { symbol: 'RB0' })
      if (!res.ok) return { available: false, reason: res.error?.message ?? '期货数据不可得' }
      return { available: true, asOf: new Date().toISOString().slice(0, 10), rows: res.result?.rows ?? [], caliber: res.result?.caliber }
    },
  },
  {
    id: 'fx:hist-sidecar',
    label: 'USDCNH 历史（AkShare）',
    source: 'sidecar-data',
    ttlSec: 3600,
    async fetch(ctx) {
      const res = await ctx.dataSidecar.call('akshare.forex', { symbol: 'USDCNH' })
      if (!res.ok) return { available: false, reason: res.error?.message ?? '外汇数据不可得' }
      return { available: true, asOf: new Date().toISOString().slice(0, 10), rows: res.result?.rows ?? [] }
    },
  },

  // ── AkShare 扩展品类：ETF / 可转债 / 中国宏观 ──────────────────────────
  {
    id: 'cn:etf-spot',
    label: '场内 ETF 实时快照（AkShare）',
    source: 'sidecar-data',
    ttlSec: 300,
    async fetch(ctx) {
      const res = await ctx.dataSidecar.call('akshare.dataset', { dataset: 'etf-spot' })
      if (!res.ok) return { available: false, reason: res.error?.message ?? 'ETF 不可得' }
      return { available: true, asOf: new Date().toISOString().slice(0, 10), rows: res.result?.rows ?? [], caliber: res.result?.caliber }
    },
  },
  {
    id: 'cn:convertible-bonds',
    label: '可转债清单（AkShare · 集思录）',
    source: 'sidecar-data',
    ttlSec: 86_400,
    async fetch(ctx) {
      const res = await ctx.dataSidecar.call('akshare.dataset', { dataset: 'cb-list' })
      if (!res.ok) return { available: false, reason: res.error?.message ?? '可转债不可得' }
      return { available: true, asOf: new Date().toISOString().slice(0, 10), rows: res.result?.rows ?? [], caliber: res.result?.caliber }
    },
  },
  {
    id: 'cn:cpi-sidecar',
    label: '中国 CPI 月度（AkShare）',
    source: 'sidecar-data',
    ttlSec: 86_400,
    async fetch(ctx) {
      const res = await ctx.dataSidecar.call('akshare.dataset', { dataset: 'macro-cpi' })
      if (!res.ok) return { available: false, reason: res.error?.message ?? 'CPI 不可得' }
      return { available: true, asOf: new Date().toISOString().slice(0, 10), rows: res.result?.rows ?? [], caliber: res.result?.caliber }
    },
  },
  {
    id: 'cn:pmi-sidecar',
    label: '中国 PMI 月度（AkShare）',
    source: 'sidecar-data',
    ttlSec: 86_400,
    async fetch(ctx) {
      const res = await ctx.dataSidecar.call('akshare.dataset', { dataset: 'macro-pmi' })
      if (!res.ok) return { available: false, reason: res.error?.message ?? 'PMI 不可得' }
      return { available: true, asOf: new Date().toISOString().slice(0, 10), rows: res.result?.rows ?? [], caliber: res.result?.caliber }
    },
  },
]
