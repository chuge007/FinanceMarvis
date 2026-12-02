/**
 * 单标的期权链接口。
 *
 *   GET /api/v1/options/AAPL?expiries=2
 *
 * 只做「取数 + 缩减字段」，不做多空结论；分析在前端 core/market/optionBattle.ts，
 * 这样同一份链可以被个股页、市场页和 AI 上下文复用。
 */
import { envelope, sendError, sendJson } from '../http/respond.mjs'
import { fetchNasdaqOptionChain } from '../adapters/nasdaqOptions.mjs'
import { fetchOptionChain } from '../adapters/yahooOptions.mjs'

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
    try {
      data = await fetchNasdaqOptionChain(transport, symbol, expiries)
    } catch (err) {
      nasdaqError = err?.message ?? String(err)
    }
    if (!data) {
      try {
        data = await fetchOptionChain(transport, symbol, expiries)
      } catch (err) {
        sendError(res, 502, 'UPSTREAM_ERROR', `期权链不可得：Nasdaq ${nasdaqError}；Yahoo ${err?.message ?? err}`)
        return
      }
    }
    sendJson(
      res,
      200,
      envelope(data, {
        source: data.source,
        asOf: data.asOf ?? data.fetchedAt,
        caliber: data.caliber,
        ...(data.source === 'yahoo-options' ? { degraded: true } : {}),
        note:
          data.source === 'yahoo-options'
            ? `Nasdaq 不可用（${nasdaqError}），已回退 Yahoo；Yahoo 的 OI 可能为 0`
            : '延迟期权链；做市商方向未知，OI/IV 只描述市场结构',
      }),
    )
  })
}
