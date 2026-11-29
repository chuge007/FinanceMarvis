/**
 * 市场全景聚合接口。
 *
 * GET /api/v1/market/overview
 * 一次返回环境、资金、多空、结构四读数的服务端数据；「我方」由前端本地台账合并。
 * 任何子项取不到都返回 missing 并点名，不编造数值。
 */
import { envelope, sendJson } from '../http/respond.mjs'

const OVERVIEW_SERIES = [
  'fred:DGS10', 'fred:DFII10', 'fred:BAMLH0A0HYM2', 'fred:DTWEXBGS',
  'cn:sector-flow', 'cn:breadth',
]

export function registerMarketOverviewRoutes(router, { db, adapters }) {
  router.get('/api/v1/market/overview', (_req, res) => {
    const known = new Map(adapters.series.map((s) => [s.id, s]))
    const missing = []
    const series = {}

    for (const id of OVERVIEW_SERIES) {
      const points = db.getRange(id, null, null)
      const last = points.length ? points[points.length - 1] : null
      if (!last) {
        missing.push(id)
        continue
      }
      const def = known.get(id)
      series[id] = {
        value: last.v ?? last.value ?? null,
        asOf: last.d ?? last.date ?? null,
        source: def?.source ?? 'unknown',
        unit: def?.unit ?? '',
      }
    }

    // 期权 P/C 由前端 usePositioningStore 直接从 CBOE 拉取（仅当日值），
    // 不走本地序列仓库，因此服务端不在这里返回，避免制造带历史语义的假快照。
    const cotPoints = db.getRange('cftc:cot-net', null, null)
    const positioningAvailable = cotPoints.length > 0
    if (!positioningAvailable) missing.push('cftc:cot-net')

    sendJson(
      res,
      200,
      envelope(
        {
          environment: series['fred:DGS10'] ?? null,
          realRate: series['fred:DFII10'] ?? null,
          credit: series['fred:BAMLH0A0HYM2'] ?? null,
          dollar: series['fred:DTWEXBGS'] ?? null,
          flow: series['cn:sector-flow'] ?? null,
          breadth: series['cn:breadth'] ?? null,
          positioning: { cotAvailable: positioningAvailable, note: 'CBOE P/C 由前端直取，仅当日值' },
          mine: null,
        },
        {
          source: 'compute:market-overview',
          asOf: new Date().toISOString().slice(0, 10),
          ...(missing.length ? { missing } : {}),
          note: '我方仓位由前端手动台账合并；CBOE P/C 仅当日值，不做历史分位',
        },
      ),
    )
  })
}
