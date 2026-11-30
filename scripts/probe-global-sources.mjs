/**
 * 汇总探测 9 个全球市场数据项目：Python 库 + Key 适配器。
 *
 * 输出事实结果，不做模拟、不打印 Key；订阅链接/密钥只从本机环境读取。
 * 用法：node scripts/probe-global-sources.mjs
 */
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PY = path.join(ROOT, 'runtime', 'python312', 'python.exe')
const KEY_SOURCES = new Set(['fmp', 'alpha-vantage', 'twelvedata'])

function short(value, max = 160) {
  const text = typeof value === 'string' ? value : JSON.stringify(value)
  return text && text.length > max ? `${text.slice(0, max)}…` : text
}

async function pickProxy() {
  const { probeCanForward } = await import('../server/upstream/transport.mjs')
  for (const port of [7897, 7890, 10809, 1080]) {
    if (await probeCanForward(port)) return `http://127.0.0.1:${port}`
  }
  return ''
}

function pythonProbe(proxyUrl) {
  const env = { ...process.env }
  if (proxyUrl) {
    env.HTTPS_PROXY = proxyUrl
    env.HTTP_PROXY = proxyUrl
  }
  const raw = execFileSync(PY, [path.join(ROOT, 'scripts', 'probe-global-libs.py')], {
    cwd: ROOT,
    env,
    encoding: 'utf8',
    timeout: 180_000,
  })
  return JSON.parse(raw.trim())
}

async function keyProbe(proxyUrl) {
  // 显式指定实测可转发的代理，绕开工具进程里可能存在的失效 HTTPS_PROXY。
  process.env.MARVIS_PROXY = proxyUrl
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

  for (const def of adapters.series.filter((s) => KEY_SOURCES.has(s.source))) {
    const started = Date.now()
    try {
      const points = await def.fetch(ctx)
      out.push({
        name: def.id,
        ok: points.length > 0,
        ms: Date.now() - started,
        value: points.length ? { rows: points.length, last: points.at(-1).date } : { rows: 0 },
      })
    } catch (err) {
      out.push({ name: def.id, ok: false, ms: Date.now() - started, error: String(err?.message ?? err) })
    }
  }

  for (const def of adapters.snapshots.filter((s) => KEY_SOURCES.has(s.source))) {
    const started = Date.now()
    try {
      const snap = await def.fetch(ctx)
      out.push({
        name: def.id,
        ok: !!snap?.available,
        ms: Date.now() - started,
        value: snap?.available
          ? { rows: Array.isArray(snap.rows) ? snap.rows.length : 0, asOf: snap.asOf ?? null }
          : { reason: snap?.reason ?? 'unavailable' },
      })
    } catch (err) {
      out.push({ name: def.id, ok: false, ms: Date.now() - started, error: String(err?.message ?? err) })
    }
  }
  return out
}

async function main() {
  const proxyUrl = await pickProxy()
  const results = [
    ...pythonProbe(proxyUrl),
    ...(await keyProbe(proxyUrl)),
  ]
  const rows = results.map((r) => {
    const mark = r.ok ? 'OK  ' : 'FAIL'
    const detail = r.ok ? short(r.value) : r.error ?? short(r.value)
    return `${mark} ${String(r.ms).padStart(6)}ms  ${r.name.padEnd(34)} ${detail}`
  })
  console.log(`proxy=${proxyUrl || 'none'}`)
  console.log(rows.join('\n'))
  console.log(`\n${results.filter((r) => r.ok).length}/${results.length} passed`)
}

main().catch((err) => {
  console.error(`[probe-global] ${err?.message ?? err}`)
  process.exitCode = 1
})
