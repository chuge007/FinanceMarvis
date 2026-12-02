/**
 * Nasdaq 期权链（按标的）。
 *
 * 为什么优先 Nasdaq：Yahoo v7 在当前环境下 OI 字段大量为 0，无法做 max pain / 墙位；
 * Nasdaq 的 option-chain 返回 call/put 的 bid/ask/last/volume/open interest，
 * 但**不返回 IV**，所以 IV 由前端用中间价 + Black-Scholes 反解（见 core/market/optionBattle.ts）。
 *
 * 口径：
 *  - 延迟行情，非交易所逐笔；
 *  - 只保留前 N 个到期日，避免把 885KB 的全链塞给前端；
 *  - 没有 OI 的合约保留为 null，不补 0；
 *  - 先试 stocks、再试 etf（SPY/QQQ 属于 etf；AAPL 属于 stocks）。
 */

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36'
const BASE = 'https://api.nasdaq.com/api/quote'
const CHAIN_TTL = 60_000
const cache = new Map()

function num(value) {
  if (value == null) return null
  const text = String(value).replace(/,/g, '').trim()
  if (!text || text === '--' || text === 'N/A') return null
  const n = Number(text)
  return Number.isFinite(n) ? n : null
}

function spotFromLastTrade(text) {
  const m = /\$([\d,.]+)/.exec(String(text ?? ''))
  return m ? num(m[1]) : null
}

/** 从 drillDownURL 的 YYMMDD 取到期日，比 "Dec 2" 更可靠。 */
function dateFromDrill(url) {
  const m = /-(\d{2})(\d{2})(\d{2})[cp]\d+$/i.exec(String(url ?? ''))
  if (!m) return null
  const yy = Number(m[1])
  const mm = String(m[2]).padStart(2, '0')
  const dd = String(m[3]).padStart(2, '0')
  const year = yy >= 70 ? 1900 + yy : 2000 + yy
  return `${year}-${mm}-${dd}`
}

function dateFromGroup(group) {
  const text = String(group ?? '').trim()
  if (!text) return null
  const t = Date.parse(`${text} 12:00:00 UTC`)
  return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : null
}

function isoTs(date) {
  const t = Date.parse(`${date}T00:00:00Z`)
  return Number.isFinite(t) ? Math.floor(t / 1000) : null
}

export function parseNasdaqRows(rows, spot, count) {
  const now = Math.floor(Date.now() / 1000)
  const grouped = new Map()
  let group = ''
  for (const row of rows ?? []) {
    if (row?.expirygroup) {
      group = row.expirygroup
      continue
    }
    if (!row?.strike) continue
    const date = dateFromDrill(row.drillDownURL) ?? dateFromGroup(group)
    if (!date) continue
    const ts = isoTs(date)
    if (ts == null || ts + 86_400 < now) continue
    const strike = num(row.strike)
    if (!strike) continue
    const entry = grouped.get(ts) ?? { timestamp: ts, date, calls: [], puts: [] }
    const callOi = num(row.c_Openinterest)
    const putOi = num(row.p_Openinterest)
    entry.calls.push({
      strike,
      last: num(row.c_Last),
      bid: num(row.c_Bid),
      ask: num(row.c_Ask),
      volume: num(row.c_Volume),
      openInterest: callOi,
      iv: null,
      itm: spot != null ? strike < spot : false,
      expiration: ts,
    })
    entry.puts.push({
      strike,
      last: num(row.p_Last),
      bid: num(row.p_Bid),
      ask: num(row.p_Ask),
      volume: num(row.p_Volume),
      openInterest: putOi,
      iv: null,
      itm: spot != null ? strike > spot : false,
      expiration: ts,
    })
    grouped.set(ts, entry)
  }
  return [...grouped.values()]
    .sort((a, b) => a.timestamp - b.timestamp)
    .slice(0, count)
}

async function fetchJson(transport, assetclass, symbol, count) {
  const limit = Math.min(1200, Math.max(200, count * 220))
  const url = `${BASE}/${encodeURIComponent(symbol)}/option-chain?assetclass=${assetclass}&limit=${limit}`
  return transport.getJson(url, {
    viaProxy: true,
    timeoutMs: 25_000,
    headers: {
      'user-agent': UA,
      accept: 'application/json, text/plain, */*',
      referer: 'https://www.nasdaq.com/',
      origin: 'https://www.nasdaq.com',
    },
  })
}

/**
 * @param {any} transport
 * @param {string} symbol
 * @param {number} count 到期日数量 1-4
 */
export async function fetchNasdaqOptionChain(transport, symbol, count = 2) {
  const clean = String(symbol ?? '').trim().toUpperCase()
  if (!/^[A-Z0-9.^=-]{1,12}$/.test(clean)) throw new Error('标的代码不合法')
  const n = Math.min(4, Math.max(1, Number(count) || 2))
  const cacheKey = `${clean}:${n}`
  const hit = cache.get(cacheKey)
  if (hit && Date.now() - hit.at < CHAIN_TTL) return hit.data

  const attempts = ['stocks', 'etf']
  let lastError = ''
  for (const assetclass of attempts) {
    const res = await fetchJson(transport, assetclass, clean, n)
    const rows = res.json?.data?.table?.rows
    if (res.status >= 200 && res.status < 300 && Array.isArray(rows) && rows.length) {
      const spot = spotFromLastTrade(res.json?.data?.lastTrade)
      const expirations = parseNasdaqRows(rows, spot, n)
      if (!expirations.length) continue
      const data = {
        symbol: clean,
        quote: {
          symbol: clean,
          spot,
          previousClose: null,
          time: null,
          currency: 'USD',
        },
        expirations,
        asOf: new Date().toISOString(),
        fetchedAt: new Date().toISOString(),
        source: 'nasdaq-options',
        caliber: 'Nasdaq 延迟期权链；IV 由中间价按 Black-Scholes 反解，OI 为最新可得日终',
        oiReliable: true,
      }
      cache.set(cacheKey, { at: Date.now(), data })
      return data
    }
    lastError = String(res.json?.message ?? `HTTP ${res.status || '不可达'}`)
  }
  throw new Error(lastError || 'Nasdaq 期权链不可得')
}
