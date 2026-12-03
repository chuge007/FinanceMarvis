/**
 * 数据侧车适配器：SEC EDGAR / ccxt / AkShare / 世界银行 / Yahoo / Google Trends / Fama-French。
 *
 * 纪律：侧车未就绪或方法失败时 fetch 返回空数组 / {available:false}，
 * 调度器与健康条会显示「缺」，绝不用模拟值顶替（README 数据可信度分级）。
 */
import { defineSeries } from './base.mjs'
import { openDatabase } from '../data/db.mjs'

/** 把侧车 {rows} 转成 {date,value} 数值点；过滤非法值，不用 0 顶替。 */
function toPoints(rows, valueKey = 'value') {
  if (!Array.isArray(rows)) return []
  return rows
    .filter((r) => r?.date && Number.isFinite(Number(r[valueKey])))
    .map((r) => ({ date: String(r.date).slice(0, 10), value: Number(r[valueKey]) }))
}

/** SEC 侧车由 sidecar/data_main.py 调用 edgar.set_identity()，免用户提供 Key；按 SEC 要求标识本机研究用途。 */
const FILING_FORMS = ['10-Q', '8-K', '10-K']
const FILING_LOOKBACK_DAYS = 30

let workspaceDbPromise = null

/** scheduler 不传 db，这里按 dataDir 懒开一个只读连接读取用户 watchlist；失败即按未配置处理。 */
async function watchlistRows(ctx) {
  if (ctx?.db?.listWorkspace) {
    try { return ctx.db.listWorkspace('watchlist') } catch { return [] }
  }
  const dataDir = ctx?.config?.dataDir
  if (!dataDir) return []
  if (!workspaceDbPromise) {
    workspaceDbPromise = openDatabase({ dataDir, log: ctx?.log ?? (() => {}) }).catch(() => null)
  }
  const db = await workspaceDbPromise
  try { return db?.listWorkspace?.('watchlist') ?? [] } catch { return [] }
}

/** 从工作区 watchlist 或服务配置读取真实美股标的；没有登记就返回空，不用 AAPL 占位。 */
async function resolveUsSymbols(ctx) {
  const out = []
  const add = (raw) => {
    const value = String(raw ?? '').trim().toUpperCase().replace(/^US[.:]/, '')
    if (/^[A-Z][A-Z0-9.-]{0,11}$/.test(value) && !out.includes(value)) out.push(value)
  }
  const config = ctx?.config ?? {}
  for (const list of [config.watchlist, config.usSymbols, config.filingsSymbols, config.symbols?.us, config.universe?.us]) {
    if (!Array.isArray(list)) continue
    for (const item of list) add(typeof item === 'string' ? item : item?.symbol ?? item?.ticker)
  }
  for (const row of await watchlistRows(ctx)) {
    const item = row?.payload ?? row
    if (item?.enabled === false) continue
    add(item?.symbol ?? item?.ticker)
  }
  return out
}

/** 13F 由机构报送，按 CIK 抓取；绝不拿股票 ticker 冒充机构。 */
function resolveInstitutionCiks(ctx) {
  const out = []
  const add = (raw) => {
    const value = String(raw ?? '').replace(/\D/g, '')
    if (/^\d{1,10}$/.test(value) && !out.includes(value)) out.push(value)
  }
  const config = ctx?.config ?? {}
  for (const list of [config.filings13fCiks, config.institutionCiks, config.institutions]) {
    if (!Array.isArray(list)) continue
    for (const item of list) add(typeof item === 'string' ? item : item?.cik ?? item?.CIK)
  }
  return out
}

/** 把侧车返回的 SEC 文件压成消息中心可用的结构化事件；缺字段直接丢弃，不填占位值。 */
function filingEvents(rows, symbol, sinceDate) {
  if (!Array.isArray(rows)) return []
  const out = []
  for (const row of rows) {
    const form = String(row?.form ?? '').trim()
    const filingDate = String(row?.filingDate ?? '').slice(0, 10)
    const accessionNo = String(row?.accessionNo ?? row?.accession ?? '').trim()
    if (!form || !/^\d{4}-\d{2}-\d{2}$/.test(filingDate) || !accessionNo) continue
    if (sinceDate && filingDate < sinceDate) continue
    out.push({
      symbol,
      form,
      filingDate,
      accessionNo,
      reportDate: String(row?.reportDate ?? '').slice(0, 10) || null,
    })
  }
  return out
}

/** 逐个标的抓 SEC 公告并按 filingDate 倒序去重；没有任何真实事件就返回 available:false。 */
async function fetchFilingEvents(ctx, { symbols, method = 'edgar.filings', forms = FILING_FORMS, limit = 20, sinceDate = null }) {
  if (!symbols.length) {
    return { available: false, reason: '配置与工作区均无真实美股标的/CIK，未发起 SEC 抓取（不使用 AAPL 占位）' }
  }
  const seen = new Set()
  const events = []
  const errors = []
  for (const symbol of symbols) {
    try {
      const res = await ctx.dataSidecar.call(method, { ticker: symbol, forms, limit })
      if (!res.ok) {
        errors.push(`${symbol}: ${res.error?.message ?? '抓取失败'}`)
        continue
      }
      for (const event of filingEvents(res.result?.rows, symbol, sinceDate)) {
        const key = `${symbol}:${event.accessionNo}`
        if (seen.has(key)) continue
        seen.add(key)
        events.push(event)
      }
    } catch (err) {
      errors.push(`${symbol}: ${err?.message ?? err}`)
    }
  }
  events.sort((a, b) => b.filingDate.localeCompare(a.filingDate) || a.symbol.localeCompare(b.symbol))
  if (!events.length) {
    return { available: false, reason: errors.length ? `SEC 未返回可用文件：${errors.join('；')}` : 'SEC 未返回可用文件' }
  }
  return {
    available: true,
    asOf: new Date().toISOString().slice(0, 10),
    symbols,
    events,
    rows: events,
    ...(errors.length ? { errors } : {}),
    caliber: 'edgartools 经 SEC EDGAR 官方文件抓取；按 accessionNo 去重、按 filingDate 倒序；侧车已 set_identity，无需用户 Key',
  }
}

function incrementalSince(days = FILING_LOOKBACK_DAYS) {
  return new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10)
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
    label: 'SEC EDGAR 最新文件（watchlist 标的）',
    source: 'sidecar-data',
    ttlSec: 21_600,
    async fetch(ctx) {
      const symbols = await resolveUsSymbols(ctx)
      const result = await fetchFilingEvents(ctx, { symbols, limit: 10 })
      if (!result.available) return { available: false, reason: result.reason }
      return { available: true, asOf: result.asOf, rows: result.rows, symbols: result.symbols, caliber: result.caliber }
    },
  },
  {
    id: 'us:filing-events',
    label: 'SEC 公告增量事件（10-Q / 8-K / 10-K）',
    source: 'sidecar-data',
    ttlSec: 3600,
    async fetch(ctx) {
      const symbols = await resolveUsSymbols(ctx)
      const sinceDate = incrementalSince()
      const result = await fetchFilingEvents(ctx, { symbols, limit: 20, sinceDate })
      if (!result.available) return { available: false, reason: result.reason, sinceDate }
      return {
        available: true,
        asOf: result.asOf,
        sinceDate,
        symbols: result.symbols,
        events: result.events,
        rows: result.rows,
        ...(result.errors ? { errors: result.errors } : {}),
        caliber: `近 ${FILING_LOOKBACK_DAYS} 天增量；${result.caliber}`,
      }
    },
  },
  {
    id: 'us:quote-yahooquery',
    label: '美股一致预期摘要（yahooquery）',
    source: 'sidecar-data',
    ttlSec: 21_600,
    async fetch(ctx) {
      const symbols = await resolveUsSymbols(ctx)
      if (!symbols.length) return { available: false, reason: '配置与工作区均无真实美股标的，不使用 AAPL 占位' }
      const out = []
      const errors = []
      for (const symbol of symbols) {
        try {
          const res = await ctx.dataSidecar.call('yahooquery.fundamentals', { symbol })
          if (!res.ok) {
            errors.push(`${symbol}: ${res.error?.message ?? '不可得'}`)
            continue
          }
          out.push({ symbol, value: res.result?.value ?? {} })
        } catch (err) {
          errors.push(`${symbol}: ${err?.message ?? err}`)
        }
      }
      if (!out.length) return { available: false, reason: `yahooquery 不可得：${errors.join('；')}` }
      return {
        available: true,
        asOf: new Date().toISOString().slice(0, 10),
        rows: [],
        values: out,
        ...(errors.length ? { errors } : {}),
        caliber: 'yahooquery 一致预期；按 watchlist 标的逐个抓取',
      }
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
    label: 'SEC EDGAR 13F 持仓文件（按机构 CIK）',
    source: 'sidecar-data',
    ttlSec: 86_400,
    async fetch(ctx) {
      const ciks = resolveInstitutionCiks(ctx)
      const result = await fetchFilingEvents(ctx, { symbols: ciks, method: 'edgar.13f', forms: ['13F-HR'], limit: 20 })
      if (!result.available) return { available: false, reason: result.reason }
      return {
        available: true,
        asOf: result.asOf,
        rows: result.rows,
        ciks: result.symbols,
        ...(result.errors ? { errors: result.errors } : {}),
        caliber: '13F-HR 由机构报送，按配置的 CIK 抓取；股票 ticker 不代表机构，绝不猜测',
      }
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
