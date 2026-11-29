/**
 * 标的穿透聚合接口。
 *
 * GET /api/v1/instrument/:symbol?asset=stock|option|future|etf
 * 返回该标的在本地历史库中的序列；无数据时逐条点名，不编造。
 */
import { envelope, sendError, sendJson } from '../http/respond.mjs'

export function registerInstrumentRoutes(router, { db, adapters }) {
  router.get('/api/v1/instrument/:symbol', (req, res, ctx) => {
    const symbol = ctx.params?.symbol
    if (!symbol) {
      sendError(res, 400, 'BAD_REQUEST', '缺少标的符号')
      return
    }

    const asset = ctx.query.get('asset') ?? 'stock'
    const allowed = ['stock', 'option', 'future', 'etf']
    if (!allowed.includes(asset)) {
      sendError(res, 400, 'BAD_REQUEST', `asset 必须是 ${allowed.join('|')}`)
      return
    }

    const known = adapters.series.filter((s) => s.id.includes(symbol) || (s.dataset ?? '').includes(symbol))
    const series = []
    const missing = []

    for (const def of known.slice(0, 12)) {
      const points = db.getRange(def.id, null, null)
      const last = points.length ? points[points.length - 1] : null
      if (!last) {
        missing.push(def.id)
        continue
      }
      series.push({
        id: def.id,
        label: def.label ?? def.id,
        value: last.v ?? last.value ?? null,
        asOf: last.d ?? last.date ?? null,
        source: def.source ?? 'unknown',
        unit: def.unit ?? '',
      })
    }

    if (series.length === 0) missing.push(`${asset}:${symbol}:no-series`)

    sendJson(
      res,
      200,
      envelope(
        { symbol, asset, series },
        {
          source: 'compute:instrument',
          asOf: new Date().toISOString().slice(0, 10),
          ...(missing.length ? { missing } : {}),
          note: '逐笔/买卖盘/期权链需本机 OpenD，未配置时显示缺',
        },
      ),
    )
  })
}
