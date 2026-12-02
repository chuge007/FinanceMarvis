/**
 * 资金与筹码观测接口。
 *
 * 只返回调度器从真实快照归档的 observation；没有历史时返回空并由前端
 * 显示“自何时开始积累”，不伪造早期走势。
 */
import { envelope, sendError, sendJson } from '../http/respond.mjs'

const today = () => new Date().toISOString().slice(0, 10)
const SCOPES = new Set(['market', 'sector', 'instrument', 'participant'])

export function registerCapitalRoutes(router, { db }) {
  router.get('/api/v1/capital', (_req, res, ctx) => {
    const market = ctx.query.get('market') || undefined
    const scope = ctx.query.get('scope') || undefined
    const subjectId = ctx.query.get('subjectId') || undefined
    const metric = ctx.query.get('metric') || undefined
    const from = ctx.query.get('from') || undefined
    const to = ctx.query.get('to') || undefined
    const limit = Math.min(1000, Math.max(1, Number(ctx.query.get('limit')) || 200))

    if (market && market !== 'CN' && market !== 'US') {
      sendError(res, 400, 'BAD_REQUEST', 'market 只能是 CN 或 US')
      return
    }
    if (scope && !SCOPES.has(scope)) {
      sendError(res, 400, 'BAD_REQUEST', 'scope 不合法')
      return
    }

    const rows = db.listCapitalObservations({ market, scope, subjectId, metric, from, to, limit })
    const asOf = rows.map((r) => r.asOf).sort().slice(-1)[0] ?? null
    sendJson(
      res,
      200,
      envelope(
        { rows },
        {
          source: 'local:capital',
          asOf: asOf ?? today(),
          ...(rows.length ? {} : { missing: ['尚未积累资金/筹码观测'] }),
          note: '按真实快照归档；COT/P/C/行业资金分列，不合成单一资金分',
        },
      ),
    )
  })
}
