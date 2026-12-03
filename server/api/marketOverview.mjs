/**
 * 市场全景聚合接口。
 *
 * GET /api/v1/market/overview
 * 一次返回环境、资金、多空、结构四读数的服务端数据；「我方」由前端本地台账合并。
 * 任何子项取不到都返回 missing 并点名，不编造数值。
 */
import { envelope, sendJson } from '../http/respond.mjs'

// 只保留服务端序列仓库里真实注册且已落库的 id。
// fred:DTWEXBGS 不存在；cftc:cot-net 不存在，COT 走 positioning:cot 快照。
const OVERVIEW_SERIES = [
  'fred:DGS10', 'fred:DFII10', 'fred:BAMLH0A0HYM2',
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

    // COT 是快照（非数值序列），取已落库的 positioning:cot；无快照即标缺。
    const cotHit = db.getSnapshot?.('positioning:cot') ?? null
    const cotPayload = cotHit?.payload ?? null
    const cotMarkets = cotPayload?.markets ?? {}
    const positioningAvailable = Boolean(cotPayload?.available && Object.keys(cotMarkets).length > 0)
    if (!positioningAvailable) missing.push('positioning:cot')

    // 期权 P/C 由前端 usePositioningStore 直接从 CBOE 拉取（仅当日值），
    // 不走本地序列仓库，因此服务端不在这里返回，避免制造带历史语义的假快照。
    sendJson(
      res,
      200,
      envelope(
        {
          environment: series['fred:DGS10'] ?? null,
          realRate: series['fred:DFII10'] ?? null,
          credit: series['fred:BAMLH0A0HYM2'] ?? null,
          // 当前序列目录无美元指数：CFTC COT 的美元持仓不能等价为美元指数，故不适用。
          dollar: null,
          flow: series['cn:sector-flow'] ?? null,
          breadth: series['cn:breadth'] ?? null,
          positioning: {
            available: positioningAvailable,
            markets: positioningAvailable ? cotMarkets : null,
            asOf: positioningAvailable
              ? (cotMarkets.spx?.date ?? cotMarkets.dxy?.date ?? null)
              : null,
            note: positioningAvailable
              ? 'CFTC COT 非商业净持仓快照（需代理与 App Token）；CBOE P/C 由前端直取，仅当日值'
              : (cotPayload?.reason ?? 'CFTC COT 快照不可得，需检查代理与 CFTC_APP_TOKEN'),
          },
          mine: null,
        },
        {
          source: 'compute:market-overview',
          asOf: new Date().toISOString().slice(0, 10),
          ...(missing.length ? { missing } : {}),
          notApplicable: ['dollar'],
          note: '美元指数在当前序列目录无对应 id，不再请求 fred:DTWEXBGS；我方仓位由前端手动台账合并',
        },
      ),
    )
  })
}
