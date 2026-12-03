/**
 * 用户工作区接口。
 *
 * 持仓、决策日志、研究视图、画像与偏好统一落在本地 SQLite（workspace 表），
 * localStorage 只保留界面偏好。接口保持「整条记录读写」，前端按 kind 分组，
 * 备份/恢复就是把 GET 的结果原样导回。
 *
 *   GET    /api/v1/workspace                 全部记录（导出用）
 *   GET    /api/v1/workspace/:kind           某一类记录
 *   PUT    /api/v1/workspace/:kind/:id       新增或覆盖
 *   DELETE /api/v1/workspace/:kind/:id       删除
 *   POST   /api/v1/workspace/import          批量导入（可整类替换）
 */
import { envelope, sendError, sendJson } from '../http/respond.mjs'
import { readJsonBody } from '../http/middleware.mjs'

/** 只允许登记过的数据类型，避免任意键把库写脏。 */
const KINDS = new Set([
  'position',
  'trade',
  'watchlist',
  'profile',
  'preference',
  'decision',
  'research-view',
  'plan',
  'review',
  'nav',
  'alert-event',
  'corporate-action',
  'audit',
])
const MAX_PAYLOAD = 320 * 1024
const VERSIONED_KINDS = new Set(['position', 'trade', 'watchlist', 'profile', 'plan', 'review', 'corporate-action', 'audit'])

const today = () => new Date().toISOString().slice(0, 10)

function normalizePayload(kind, payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return payload
  if (VERSIONED_KINDS.has(kind) && payload.schemaVersion == null) {
    return { ...payload, schemaVersion: 1 }
  }
  return payload
}

function validKind(kind) {
  return typeof kind === 'string' && KINDS.has(kind)
}

function validId(id) {
  return typeof id === 'string' && id.length > 0 && id.length <= 80 && /^[\w.:-]+$/.test(id)
}

function itemOf(row) {
  return { kind: row.kind, id: row.id, payload: row.payload, updatedAt: row.updatedAt }
}

export function registerWorkspaceRoutes(router, { db }) {
  router.get('/api/v1/workspace', (_req, res) => {
    const items = (db.getAllWorkspace?.() ?? []).map(itemOf)
    sendJson(
      res,
      200,
      envelope(
        { items },
        { source: 'local:workspace', asOf: today(), note: `本机 ${String(db.driver ?? 'sqlite').toUpperCase()} 用户工作区` },
      ),
    )
  })

  router.post('/api/v1/workspace/import', async (req, res) => {
    let body
    try {
      body = await readJsonBody(req)
    } catch (err) {
      sendError(res, 400, 'BAD_REQUEST', err?.message ?? '请求体不是合法 JSON')
      return
    }
    const items = Array.isArray(body?.items) ? body.items : []
    if (!items.length) {
      sendError(res, 400, 'BAD_REQUEST', '缺少 items')
      return
    }

    const replaceKinds = new Set(items.map((i) => i?.kind).filter(validKind))
    if (body?.replace === true) {
      for (const kind of replaceKinds) {
        for (const row of db.listWorkspace(kind)) db.deleteWorkspace(kind, row.id)
      }
    }

    let written = 0
    const rejected = []
    for (const item of items) {
      if (!validKind(item?.kind) || !validId(item?.id)) {
        rejected.push(item?.id ?? '(无 id)')
        continue
      }
      const text = JSON.stringify(item.payload ?? null)
      if (text.length > MAX_PAYLOAD) {
        rejected.push(item.id)
        continue
      }
      db.putWorkspace(item.kind, item.id, normalizePayload(item.kind, item.payload ?? null), item.updatedAt)
      written += 1
    }

    sendJson(
      res,
      200,
      envelope(
        { written, rejected },
        {
          source: 'local:workspace',
          asOf: today(),
          ...(rejected.length ? { missing: rejected.map((id) => `未导入:${id}`) } : {}),
        },
      ),
    )
  })

  router.get('/api/v1/workspace/:kind', (_req, res, ctx) => {
    const kind = ctx.params?.kind
    if (!validKind(kind)) {
      sendError(res, 400, 'BAD_REQUEST', `未知的工作区类型 ${kind}`)
      return
    }
    const items = (db.listWorkspace(kind) ?? []).map(itemOf)
    sendJson(
      res,
      200,
      envelope({ items }, { source: 'local:workspace', asOf: today() }),
    )
  })

  router.put('/api/v1/workspace/:kind/:id', async (req, res, ctx) => {
    const kind = ctx.params?.kind
    const id = ctx.params?.id
    if (!validKind(kind)) {
      sendError(res, 400, 'BAD_REQUEST', `未知的工作区类型 ${kind}`)
      return
    }
    if (!validId(id)) {
      sendError(res, 400, 'BAD_REQUEST', 'id 只能包含字母、数字、点、冒号、下划线和连字符')
      return
    }

    let body
    try {
      body = await readJsonBody(req)
    } catch (err) {
      sendError(res, 400, 'BAD_REQUEST', err?.message ?? '请求体不是合法 JSON')
      return
    }

    const payload = normalizePayload(kind, body?.payload ?? null)
    if (body?.payload == null) {
      sendError(res, 400, 'BAD_REQUEST', '缺少 payload')
      return
    }
    if (JSON.stringify(payload).length > MAX_PAYLOAD) {
      sendError(res, 400, 'BAD_REQUEST', '单条记录超过 320KB，请拆分')
      return
    }

    const current = db.getWorkspace?.(kind, id) ?? null
    const expected = body?.expectedUpdatedAt
    if (expected != null && current && Number(current.updatedAt) !== Number(expected)) {
      sendError(res, 409, 'CONFLICT', '记录已被另一个窗口或页面修改，请刷新后再保存', {
        current: itemOf(current),
      })
      return
    }
    if (expected != null && !current && Number(expected) > 0) {
      sendError(res, 409, 'CONFLICT', '记录已被删除或不存在，请刷新后再保存', { current: null })
      return
    }

    const nextUpdatedAt = Math.max(Date.now(), Number(current?.updatedAt ?? 0) + 1)
    const saved = db.putWorkspace(kind, id, payload, nextUpdatedAt)
    sendJson(res, 200, envelope(itemOf(saved), { source: 'local:workspace', asOf: today() }))
  })

  router.delete('/api/v1/workspace/:kind/:id', (_req, res, ctx) => {
    const kind = ctx.params?.kind
    const id = ctx.params?.id
    if (!validKind(kind) || !validId(id)) {
      sendError(res, 400, 'BAD_REQUEST', '工作区类型或 id 不合法')
      return
    }
    db.deleteWorkspace(kind, id)
    sendJson(res, 200, envelope({ deleted: true, kind, id }, { source: 'local:workspace', asOf: today() }))
  })
}
