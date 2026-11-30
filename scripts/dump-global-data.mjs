/**
 * 全量打印 9 个全球市场项目的真实数据：Python 库 + 本机 Key 适配器。
 * 输出完整 JSON 与 Markdown 到 docs/，不在终端打印任何 Key。
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PY = path.join(ROOT, 'runtime', 'python312', 'python.exe')
const OUT_JSON = path.join(ROOT, 'docs', '9个全球市场项目实测数据_2026-11-30.json')
const OUT_MD = path.join(ROOT, 'docs', '9个全球市场项目实测数据_2026-11-30.md')
const KEY_SOURCES = new Set(['fmp', 'alpha-vantage', 'twelvedata'])

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function pickProxy() {
  const { probeCanForward } = await import('../server/upstream/transport.mjs')
  for (const port of [7897, 7890, 10809, 1080]) {
    if (await probeCanForward(port)) return `http://127.0.0.1:${port}`
  }
  return ''
}

function pythonDump(proxyUrl) {
  const env = { ...process.env }
  if (proxyUrl) {
    env.HTTPS_PROXY = proxyUrl
    env.HTTP_PROXY = proxyUrl
    env.MARVIS_PROBE_PROXY = proxyUrl
  }
  const raw = execFileSync(PY, [path.join(ROOT, 'scripts', 'dump-global-data.py')], {
    cwd: ROOT,
    env,
    encoding: 'utf8',
    timeout: 300_000,
    maxBuffer: 80 * 1024 * 1024,
  })
  const start = raw.indexOf('[')
  if (start < 0) throw new Error('Python 脚本未返回 JSON 数组')
  return JSON.parse(raw.slice(start).trim())
}

async function keyDump(proxyUrl) {
  process.env.MARVIS_PROXY = proxyUrl
  process.env.MARVIS_PROFILE = 'full'
  delete process.env.HTTPS_PROXY
  delete process.env.https_proxy
  delete process.env.ALL_PROXY

  const { loadConfig } = await import('../server/config.mjs')
  const { createTransport } = await import('../server/upstream/transport.mjs')
  const { buildAdapters } = await import('../server/adapters/index.mjs')

  const config = loadConfig()
  const transport = createTransport({ ports: config.proxyPorts })
  await transport.init()
  const ctx = { transport, config, log: () => {} }
  const adapters = buildAdapters(ctx)
  const out = []
  const defs = [
    ...adapters.series.filter((s) => KEY_SOURCES.has(s.source)).map((s) => ({ kind: 'series', def: s })),
    ...adapters.snapshots.filter((s) => KEY_SOURCES.has(s.source)).map((s) => ({ kind: 'snapshot', def: s })),
  ]

  let lastSource = ''
  for (const { kind, def } of defs) {
    if (lastSource && def.source !== lastSource) await sleep(1200)
    lastSource = def.source
    const started = Date.now()
    try {
      const value = await def.fetch(ctx)
      const ok = kind === 'series' ? Array.isArray(value) && value.length > 0 : !!value?.available
      out.push({
        name: `${def.source}:${def.id}`,
        ok,
        ms: Date.now() - started,
        data: value,
        ...(ok ? {} : { error: kind === 'series' ? '上游返回空数组（多为免费档配额/限流）' : (value?.reason ?? '上游返回不可用') }),
      })
    } catch (err) {
      out.push({ name: `${def.source}:${def.id}`, ok: false, ms: Date.now() - started,
                 error: err?.message ?? String(err) })
    }
  }
  return out
}

function markdown(results, proxyUrl) {
  const lines = [
    '# 9 个全球市场项目实测数据（2026-11-30）',
    '',
    `> 生成时间：${new Date().toISOString()} ｜ 代理：${proxyUrl || 'none'} ｜ 结果数：${results.length}`,
    '> 仅记录真实返回；Key 与订阅链接不写入文件。',
    '',
  ]
  for (const r of results) {
    lines.push(`## ${r.ok ? 'OK' : 'FAIL'} ${r.name}（${r.ms}ms）`)
    lines.push('')
    lines.push('```json')
    lines.push(JSON.stringify(r.ok ? r.data : { error: r.error }, null, 2))
    lines.push('```')
    lines.push('')
  }
  return lines.join('\n')
}

async function main() {
  const proxyUrl = await pickProxy()
  const results = [
    ...pythonDump(proxyUrl),
    ...(await keyDump(proxyUrl)),
  ]
  const payload = { generatedAt: new Date().toISOString(), proxy: proxyUrl, results }
  fs.writeFileSync(OUT_JSON, JSON.stringify(payload, null, 2) + '\n', 'utf8')
  fs.writeFileSync(OUT_MD, markdown(results, proxyUrl), 'utf8')
  const ok = results.filter((r) => r.ok).length
  const bytes = fs.statSync(OUT_JSON).size
  console.log(`proxy=${proxyUrl || 'none'}  ok=${ok}/${results.length}  json=${bytes}B`)
  for (const r of results) console.log(`${r.ok ? 'OK  ' : 'FAIL'} ${String(r.ms).padStart(6)}ms ${r.name}`)
  console.log(`\n完整数据已写入:
  ${OUT_JSON}
  ${OUT_MD}`)
}

main().catch((err) => {
  console.error(`[dump-global] ${err?.message ?? err}`)
  process.exitCode = 1
})
