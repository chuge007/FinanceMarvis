/**
 * 单标的期权链接口。
 *
 *   GET /api/v1/options/AAPL?expiries=2
 *
 * 只做「取数 + 缩减字段」，不做多空结论；分析在前端 core/market/optionBattle.ts，
 * 这样同一份链可以被个股页、市场页和 AI 上下文复用。
 *
 * IV/Greeks：以 Yahoo/v7 链（yfinance.options 的同一上游）为准做摘要；
 * Nasdaq 主链不提供 IV，因此并行补一次 Yahoo 链，仅在真实取到值时返回，缺则标 false。
 */
import { envelope, sendError, sendJson } from '../http/respond.mjs'
import { fetchNasdaqOptionChain } from '../adapters/nasdaqOptions.mjs'
import { fetchOptionChain } from '../adapters/yahooOptions.mjs'

const GREEK_KEYS = ['delta', 'gamma', 'theta', 'vega', 'rho']

function median(values) {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

function summarizeSide(contracts, spot) {
  const ivValues = contracts
    .map((c) => Number(c?.iv))
    .filter((v) => Number.isFinite(v) && v >= 0)
  if (!ivValues.length) {
    return { available: false, count: 0, min: null, median: null, max: null, atmIv: null }
  }
  const byDistance = [...contracts].sort((a, b) => Math.abs(Number(a.strike) - spot) - Math.abs(Number(b.strike) - spot))
  const atm = Number.isFinite(spot) ? byDistance[0] : null
  const atmIv = Number.isFinite(Number(atm?.iv)) ? Number(atm.iv) : null
  const ivByStrike = byDistance
    .filter((c) => Number.isFinite(Number(c?.iv)) && Number(c.iv) >= 0)
    .slice(0, 12)
    .map((c) => ({ strike: Number(c.strike), iv: Number(c.iv) }))
  return {
    available: true,
    count: ivValues.length,
    min: Math.min(...ivValues),
    median: median(ivValues),
    max: Math.max(...ivValues),
    atmIv,
    // 只给近 ATM 的有限样本，避免把整条链塞进响应；缺值不补 0。
    ivByStrike,
  }
}

function summarizeGreeks(contracts) {
  const out = {}
  for (const key of GREEK_KEYS) {
    const values = contracts.map((c) => Number(c?.[key])).filter(Number.isFinite)
    if (values.length) out[key] = median(values)
  }
  return Object.keys(out).length
    ? { available: true, values: out, caliber: '上游合约字段中位数；Yahoo v7 通常不提供' }
    : { available: false, reason: 'Yahoo v7 期权链不提供 Greeks' }
}

function buildIvSummary(chain) {
  if (!chain || !Array.isArray(chain.expirations) || !chain.expirations.length) {
    return {
      available: false,
      source: 'yfinance:options',
      asOf: null,
      expirations: [],
      reason: '期权 IV 上游不可得',
    }
  }
  const spot = Number(chain.quote?.spot)
  const expirations = chain.expirations.map((exp) => ({
    date: exp.date,
    call: summarizeSide(exp.calls ?? [], spot),
    put: summarizeSide(exp.puts ?? [], spot),
    greeks: summarizeGreeks([...(exp.calls ?? []), ...(exp.puts ?? [])]),
  }))
  const available = expirations.some((e) => e.call.available || e.put.available)
  return {
    available,
    source: 'yfinance:options',
    asOf: chain.asOf ?? chain.fetchedAt ?? null,
    expirations,
    caliber: '非交易所实时；Yahoo v7 延迟期权链（yfinance.options 同源），IV 为上游计算值，非交易所逐笔',
    ...(available ? {} : { reason: '上游未返回可用 IV，不以模型值补位' }),
  }
}

export function registerOptionRoutes(router, { transport }) {
  router.get('/api/v1/options/:symbol', async (_req, res, ctx) => {
    const symbol = ctx.params?.symbol
    if (!symbol || !/^[A-Za-z0-9.^=-]{1,12}$/.test(symbol)) {
      sendError(res, 400, 'BAD_REQUEST', '标的代码不合法')
      return
    }
    const expiries = Math.min(4, Math.max(1, Number(ctx.query.get('expiries')) || 2))
    let data = null
    let nasdaqError = ''
    let yahooError = ''
    // 一次 Yahoo 取数同时服务「Nasdaq 失败回退」与「IV/Greeks 摘要」，避免重复请求。
    const yahooPromise = fetchOptionChain(transport, symbol, expiries).catch((err) => {
      yahooError = err?.message ?? String(err)
      return null
    })
    try {
      data = await fetchNasdaqOptionChain(transport, symbol, expiries)
    } catch (err) {
      nasdaqError = err?.message ?? String(err)
    }
    const yahooData = await yahooPromise
    if (!data) {
      data = yahooData
      if (!data) {
        sendError(res, 502, 'UPSTREAM_ERROR', `期权链不可得：Nasdaq ${nasdaqError}；Yahoo ${yahooError}`)
        return
      }
    }
    const ivSummary = buildIvSummary(yahooData ?? (data?.source === 'yahoo-options' ? data : null))
    sendJson(
      res,
      200,
      envelope(
        { ...data, ivSummary },
        {
          source: data.source,
          asOf: data.asOf ?? data.fetchedAt,
          caliber: data.caliber,
          ivSource: 'yfinance:options',
          ...(data.source === 'yahoo-options' ? { degraded: true } : {}),
          note:
            data.source === 'yahoo-options'
              ? `Nasdaq 不可用（${nasdaqError}），已回退 Yahoo；Yahoo 的 OI 可能为 0`
              : '延迟期权链；做市商方向未知，OI/IV 只描述市场结构',
        },
      ),
    )
  })
}
