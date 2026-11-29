/**
 * 事实信号接口：只返回规则层产出的事实信号，不返回用户级操作建议。
 *
 * GET /api/v1/signals
 * 建议的标的级编排在前端 adviceService 完成，因为台账在用户本机、不上云。
 */
import { envelope, sendJson } from '../http/respond.mjs'

const SIGNAL_SERIES = [
  { ruleId: 'R1', id: 'fred:BAMLH0A0HYM2', label: '信用利差（环境门禁）' },
  { ruleId: 'R2', id: 'fred:VIXCLS', label: 'VIX（信用-波动背离）' },
  { ruleId: 'R4', id: 'yahoo:^VIX3M', label: 'VIX 期限结构' },
  { ruleId: 'R5', id: 'cn:sector-flow', label: '板块主力净流入（资金确认）' },
  { ruleId: 'R6', id: 'cn:breadth', label: '市场宽度（资金背离）' },
  { ruleId: 'R7', id: 'cftc:cot-net', label: 'COT 净持仓（拥挤度）' },
]

export function registerSignalsRoutes(router, { db }) {
  router.get('/api/v1/signals', (_req, res) => {
    const missing = []
    const signals = []

    for (const def of SIGNAL_SERIES) {
      const points = db.getRange(def.id, null, null)
      const last = points.length ? points[points.length - 1] : null
      if (!last) {
        missing.push(def.id)
        continue
      }
      signals.push({
        id: `${def.ruleId}:${def.id}`,
        ruleId: def.ruleId,
        direction: 'neutral',
        confidence: 0,
        reasons: [{
          sourceId: def.id,
          asOf: String(last.d ?? last.date ?? ''),
          metric: def.id,
          value: String(last.v ?? last.value ?? ''),
          caliber: def.label,
          ruleId: def.ruleId,
          threshold: '由前端规则引擎公示',
          actual: '事实值已提供',
        }],
        asOf: String(last.d ?? last.date ?? ''),
      })
    }

    sendJson(
      res,
      200,
      envelope(
        { signals, missing },
        {
          source: 'compute:signals',
          asOf: new Date().toISOString().slice(0, 10),
          note: '仅事实信号；方向、置信度与标的级建议由前端规则引擎生成',
        },
      ),
    )
  })
}
