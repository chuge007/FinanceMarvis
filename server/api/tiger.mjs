/**
 * 老虎证券只读状态接口。
 *
 * GET /api/v1/tiger/status
 * 本期为独立侧车骨架：未配置凭证时明确返回 unavailable，界面显示「缺」。
 * 不提供任何交易方法。
 */
import { envelope, sendJson } from '../http/respond.mjs'

export function registerTigerRoutes(router, { config }) {
  router.get('/api/v1/tiger/status', (_req, res) => {
    const configured = !!(config.tigerClientId && config.tigerPrivateKey && config.tigerAccount)
    sendJson(
      res,
      200,
      envelope(
        {
          available: false,
          configured,
          readOnly: true,
          methods: ['snapshot', 'positions'],
          hint: configured
            ? '凭证已配置；老虎只读接入待侧车启用后可用'
            : '未配置 TIGER_CLIENT_ID / TIGER_PRIVATE_KEY / TIGER_ACCOUNT，显示「缺」',
        },
        {
          source: 'tiger:sidecar-skeleton',
          asOf: new Date().toISOString().slice(0, 10),
          missing: ['tiger:sidecar'],
        },
      ),
    )
  })
}
