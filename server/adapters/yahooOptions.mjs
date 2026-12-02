/**
 * Yahoo 期权链（按标的、按到期日）。
 *
 * Yahoo 的 v7 options 接口需要 cookie + crumb：先访问 fc.yahoo.com 拿 A1/A3，
 * 再用同一 cookie 取 getcrumb，最后带 crumb 请求期权链。直接请求会 401。
 *
 * 口径与边界：
 *  - 返回的是 Yahoo 延迟期权链（通常延迟 15 分钟），不是交易所逐笔；
 *  - 只保留分析需要的字段（strike / bid / ask / volume / OI / IV / ITM）；
 *  - 单标的缓存 60 秒，crumb 缓存 20 分钟；401/403 时清空并重试一次；
 *  - 没有期权链的标的返回明确原因，不伪造空链。
 */

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36'

const AUTH_TTL = 20 * 60_000
const CHAIN_TTL = 60_000
const BASE = 'https://query1.finance.yahoo.com'

let auth = { cookie: '', crumb: '', at: 0 }
const chainCache = new Map()

function cookieFrom(headers) {
  const raw = headers?.['set-cookie']
  const list = Array.isArray(raw) ? raw : raw ? [raw] : []
  return list
    .map((item) => String(item).split(';')[0])
    .filter((item) => item.includes('='))
    .join('; ')
}

async function ensureAuth(transport) {
  if (auth.crumb && Date.now() - auth.at < AUTH_TTL) return auth
  const fc = await transport.getText('https://fc.yahoo.com', {
    viaProxy: true,
    timeoutMs: 15_000,
    headers: { 'user-agent': UA, accept: '*/*' },
  })
  const cookie = cookieFrom(fc.headers)
  if (!cookie) throw new Error(`Yahoo cookie 获取失败（${fc.status || '不可达'}）`)
  const cr = await transport.getText(`${BASE}/v1/test/getcrumb`, {
    viaProxy: true,
    timeoutMs: 15_000,
    headers: { 'user-agent': UA, accept: '*/*', cookie },
  })
  const crumb = String(cr.text ?? '').trim()
  if (cr.status < 200 || cr.status >= 300 || !crumb || crumb.length > 32 || crumb.includes('<')) {
    throw new Error(`Yahoo crumb 获取失败（${cr.status || '空返回'}）`)
  }
  auth = { cookie, crumb, at: Date.now() }
  return auth
}

function clearAuth() {
  auth = { cookie: '', crumb: '', at: 0 }
}

async function requestOptions(transport, symbol, date) {
  const a = await ensureAuth(transport)
  const qs = new URLSearchParams({ crumb: a.crumb })
  if (date) qs.set('date', String(date))
  const url = `${BASE}/v7/finance/options/${encodeURIComponent(symbol)}?${qs.toString()}`
  const res = await transport.getJson(url, {
    viaProxy: true,
    timeoutMs: 20_000,
    headers: { 'user-agent': UA, accept: 'application/json', cookie: a.cookie },
  })
  if (res.status === 401 || res.status === 403) {
    clearAuth()
    const b = await ensureAuth(transport)
    const qs2 = new URLSearchParams({ crumb: b.crumb })
    if (date) qs2.set('date', String(date))
    const retry = await transport.getJson(`${BASE}/v7/finance/options/${encodeURIComponent(symbol)}?${qs2.toString()}`, {
      viaProxy: true,
      timeoutMs: 20_000,
      headers: { 'user-agent': UA, accept: 'application/json', cookie: b.cookie },
    })
    if (retry.status < 200 || retry.status >= 300) throw new Error(`Yahoo options 返回 ${retry.status}`)
    return retry.json
  }
  if (res.status < 200 || res.status >= 300) throw new Error(`Yahoo options 返回 ${res.status || '不可达'}`)
  return res.json
}

function compactContract(c, nowSec) {
  return {
    strike: Number(c?.strike) || null,
    last: Number.isFinite(Number(c?.lastPrice)) ? Number(c.lastPrice) : null,
    bid: Number.isFinite(Number(c?.bid)) ? Number(c.bid) : null,
    ask: Number.isFinite(Number(c?.ask)) ? Number(c.ask) : null,
    volume: Number.isFinite(Number(c?.volume)) ? Number(c.volume) : null,
    openInterest: Number.isFinite(Number(c?.openInterest)) ? Number(c.openInterest) : null,
    iv: Number.isFinite(Number(c?.impliedVolatility)) ? Number(c.impliedVolatility) : null,
    itm: Boolean(c?.inTheMoney),
    expiration: Number.isFinite(Number(c?.expiration)) ? Number(c.expiration) : nowSec,
  }
}

function compactExpiry(ts, calls, puts, nowSec) {
  return {
    timestamp: ts,
    date: new Date(ts * 1000).toISOString().slice(0, 10),
    calls: (calls ?? []).map((c) => compactContract(c, nowSec)).filter((c) => c.strike != null),
    puts: (puts ?? []).map((c) => compactContract(c, nowSec)).filter((c) => c.strike != null),
  }
}

function normalizeQuote(q) {
  if (!q) return null
  const spot = Number(q.regularMarketPrice)
  return {
    symbol: q.symbol ?? null,
    spot: Number.isFinite(spot) ? spot : null,
    previousClose: Number.isFinite(Number(q.regularMarketPreviousClose)) ? Number(q.regularMarketPreviousClose) : null,
    time: Number.isFinite(Number(q.regularMarketTime))
      ? new Date(Number(q.regularMarketTime) * 1000).toISOString()
      : null,
    currency: q.currency ?? null,
  }
}

/**
 * 取某个标的的期权链。
 * @param {any} transport
 * @param {string} symbol
 * @param {number} count 到期日数量 1-4
 */
export async function fetchOptionChain(transport, symbol, count = 2) {
  const clean = String(symbol ?? '').trim().toUpperCase()
  if (!/^[A-Z0-9.^=-]{1,12}$/.test(clean)) throw new Error('标的代码不合法')
  const n = Math.min(4, Math.max(1, Number(count) || 2))
  const cacheKey = `${clean}:${n}`
  const hit = chainCache.get(cacheKey)
  if (hit && Date.now() - hit.at < CHAIN_TTL) return hit.data

  const first = await requestOptions(transport, clean)
  const result = first?.optionChain?.result?.[0]
  if (!result) {
    const reason = first?.optionChain?.error?.description ?? 'Yahoo 未返回期权链'
    throw new Error(reason)
  }
  const nowSec = Math.floor(Date.now() / 1000)
  const rawDates = (result.expirationDates ?? []).filter((ts) => Number(ts) > nowSec - 86_400)
  const fallbackDates = (result.options ?? []).map((exp) => Number(exp?.expirationDate)).filter((ts) => Number(ts) > nowSec - 86_400)
  const dates = (rawDates.length ? rawDates : fallbackDates).slice(0, n)
  const byDate = new Map()
  for (const exp of result.options ?? []) {
    if (exp?.expirationDate) byDate.set(Number(exp.expirationDate), exp)
  }

  const expirations = []
  for (const ts of dates) {
    if (!byDate.has(ts)) {
      try {
        const next = await requestOptions(transport, clean, ts)
        const exp = next?.optionChain?.result?.[0]?.options?.[0]
        if (exp) {
          byDate.set(ts, exp)
          if (!result.quote && next?.optionChain?.result?.[0]?.quote) result.quote = next.optionChain.result[0].quote
        }
      } catch {
        /* 单个到期失败不影响其它到期 */
      }
    }
    const exp = byDate.get(ts)
    if (exp) expirations.push(compactExpiry(ts, exp.calls, exp.puts, nowSec))
  }

  if (!expirations.length) throw new Error('Yahoo 期权链为空（该标的可能没有上市期权）')
  const totalOi = expirations.reduce(
    (sum, exp) => sum + [...exp.calls, ...exp.puts].reduce((s, c) => s + (c.openInterest ?? 0), 0),
    0,
  )
  const data = {
    symbol: clean,
    quote: normalizeQuote(result.quote),
    expirations,
    asOf: normalizeQuote(result.quote)?.time ?? new Date().toISOString(),
    fetchedAt: new Date().toISOString(),
    source: 'yahoo-options',
    caliber: 'Yahoo 延迟期权链；OI/Volume 为最新可得日终，IV 为 Yahoo 计算值',
    oiReliable: totalOi > 0,
  }
  chainCache.set(cacheKey, { at: Date.now(), data })
  return data
}
