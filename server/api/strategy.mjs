/**
 * 本地回测接口：/api/v1/strategy/*
 *
 * 纪律：只做本地研究，不接实盘下单、不荐股、不给目标价。
 * 标的只用主源已落库的历史序列；样本不足/序列不可得时返回「缺」，不补模拟值。
 * 结果落 SQLite（或 JSONL 兜底）的 snapshot 表，重启不丢。
 */
import { envelope, sendError, sendJson } from '../http/respond.mjs'
import { readJsonBody } from '../http/middleware.mjs'
import { runMaCross } from '../compute/backtest.mjs'
import { DEFAULT_RULES, REQUIRED_FIELDS, coverageOf, scoreTemplate } from '../compute/stockSelection.mjs'
import { fetchTencentMinute, fetchTencentQuote, normalizeSymbol } from '../adapters/tencentIntraday.mjs'
import {
  annualizedReturn,
  annualizedVol,
  maxDrawdownFromReturns,
  sharpeRatio,
  sortinoRatio,
  calmarRatio,
} from '../compute/factors.mjs'

const RUN_INDEX = 'strategy:runs:index'
const MAX_RUNS = 30
const ENGINE = 'ma-cross'
const TODAY = () => new Date().toISOString().slice(0, 10)
const PRICE_UNIT = /^(美元|元|港元|点|usd|cny|hkd|usdt)(\/.*)?$/i
const NON_TRADABLE_DATASET = /fund-nav|fundamental|macro|rate|yield/i

/** 选股门禁：Baostock 股票池 + 点时财务可用才生成候选。 */
const UNIVERSE_REQUIREMENTS = [
  'HS300/全市场股票池（Baostock，按交易日）',
  `点时财务 ${REQUIRED_FIELDS.length} 项，带 pubDate/statDate`,
  `最少覆盖 ${DEFAULT_RULES.minFields}/${REQUIRED_FIELDS.length} 个字段`,
  'ST/停牌/财务覆盖不足自动剔除；未补齐的股票标“不可评分”',
]

function universeGate(adapters, market) {
  const enabled = process.env.MARVIS_STOCK_UNIVERSE !== 'off'
    && typeof adapters.stockUniverse?.fetch === 'function'
  return {
    available: enabled,
    market,
    asOf: null,
    reason: enabled ? null : '选股数据源未启用',
    missing: enabled ? [] : ['Baostock 股票池/财务侧车'],
    requirements: UNIVERSE_REQUIREMENTS,
  }
}

/** 回测只接受价格型单位；利率、利差、金额、基金净值等序列即使有日线也不能当可交易价格。 */
function isPriceSeries(s) {
  return s.freq === 'daily' && PRICE_UNIT.test(String(s.unit ?? '').trim()) && !NON_TRADABLE_DATASET.test(String(s.dataset ?? ''))
}

/** 可执行引擎只有一个：其余框架只展示能力，状态如实标 catalog-only / python-required。 */
function engineStatus(engine) {
  if (engine === ENGINE) return null
  return `引擎 ${String(engine ?? '').slice(0, 32)} 未接本地执行（仅展示能力，需 Python 依赖）`
}

function num(v, min, max, fallback) {
  const n = Number(v)
  return Number.isFinite(n) && n >= min && n <= max ? Math.round(n) : fallback
}

function pushIndex(db, summary) {
  const hit = db.getSnapshot(RUN_INDEX)
  const runs = Array.isArray(hit?.payload?.runs) ? hit.payload.runs : []
  const next = [summary, ...runs.filter((r) => r?.id !== summary.id)].slice(0, MAX_RUNS)
  db.putSnapshot(RUN_INDEX, { runs: next }, { ttl: 0 })
}

export function registerStrategyRoutes(router, { db, adapters, dataSidecar }) {
  /** 可回测标的：主源已落库的日频序列，附样本数与口径。 */
  router.get('/api/v1/strategy/targets', (_req, res) => {
    const targets = adapters.series
      .filter(isPriceSeries)
      .map((s) => {
        const cov = db.coverage(s.id)
        return {
          id: s.id,
          label: s.label,
          source: s.source,
          dataset: s.dataset,
          market: s.market,
          unit: s.unit ?? '',
          caliber: s.caliber ?? '',
          points: cov.points ?? 0,
          first: cov.first ?? null,
          last: cov.last ?? null,
        }
      })
      .sort((a, b) => b.points - a.points || a.id.localeCompare(b.id))
    sendJson(res, 200, envelope(
      { targets },
      {
        source: 'local:strategy',
        asOf: TODAY(),
        note: '只用主源已落库的日频序列；points=0 表示本地无样本，不可回测',
      },
    ))
  })

  /** 选股门禁：Baostock 股票池 + 点时财务可用才生成候选。 */
  router.get('/api/v1/strategy/universe', async (_req, res, ctx) => {
    const market = ctx.query.get('market') === 'US' ? 'US' : 'CN'
    const scope = ctx.query.get('scope') === 'all' ? 'all' : 'hs300'
    const gate = universeGate(adapters, market)
    if (!gate.available) {
      sendJson(res, 200, envelope({ ...gate, scope }, {
        source: 'local:strategy',
        asOf: gate.asOf,
        ...(gate.missing.length ? { missing: gate.missing } : {}),
        note: gate.reason ?? '选股不可用',
      }))
      return
    }
    try {
      const data = await adapters.stockUniverse.fetch({ market, scope, limit: 1 })
      sendJson(res, 200, envelope({ ...gate, ...data, available: true, reason: null, missing: [] }, {
        source: 'local:strategy',
        asOf: data.asOf,
        note: `${data.source} 股票池；财务覆盖 ${data.coverage.covered}/${data.coverage.total}`,
      }))
    } catch (err) {
      sendJson(res, 200, envelope({ ...gate, scope, available: false, reason: err?.message ?? '股票池不可用', missing: [err?.message ?? '股票池不可用'] }, {
        source: 'local:strategy',
        asOf: gate.asOf,
      }))
    }
  })

  router.get('/api/v1/strategy/candidates', async (_req, res, ctx) => {
    const market = ctx.query.get('market') === 'US' ? 'US' : 'CN'
    const scope = ctx.query.get('scope') === 'all' ? 'all' : 'hs300'
    const requested = ctx.query.get('template') ?? 'quality'
    const template = ['quality', 'growth', 'defensive'].includes(requested) ? requested : 'quality'
    const limit = Math.min(20, Math.max(1, Number(ctx.query.get('limit')) || 4))
    const gate = universeGate(adapters, market)
    if (!gate.available) {
      sendJson(res, 200, envelope({ ...gate, scope, template, candidates: [], eligibleCount: 0, excludedCount: 0 }, {
        source: 'local:strategy',
        asOf: gate.asOf,
        ...(gate.missing.length ? { missing: gate.missing } : {}),
        note: gate.reason ?? '选股不可用',
      }))
      return
    }
    try {
      const data = await adapters.stockUniverse.fetch({ market, scope, limit, template })
      const result = scoreTemplate(data.rows, template)
      sendJson(res, 200, envelope({
        ...result,
        available: true,
        scope: data.scope,
        coverage: data.coverage,
        universeSource: data.source,
        reportDate: data.reportDate,
        asOf: data.asOf,
      }, {
        source: 'local:strategy',
        asOf: data.asOf,
        note: `${result.rankBasis}；财务覆盖 ${data.coverage.covered}/${data.coverage.total}，未覆盖标“不可评分”`,
      }))
    } catch (err) {
      sendJson(res, 200, envelope({ ...gate, scope, available: false, template, candidates: [], reason: err?.message ?? '选股不可用', missing: [err?.message ?? '选股不可用'] }, {
        source: 'local:strategy',
        asOf: gate.asOf,
      }))
    }
  })

  /**
   * 多因子选股原始截面：同一批 Baostock 股票池 + 东财批量财务，返回全部原始字段，
   * 由前端按用户自定义权重做横截面 z-score。缺失字段保留 null，不补 0。
   * 美股保留入口并如实返回缺口，不用模拟值补齐。
   */
  router.get('/api/v1/strategy/factor-universe', async (_req, res, ctx) => {
    const market = ctx.query.get('market') === 'US' ? 'US' : 'CN'
    const scope = ctx.query.get('scope') === 'all' ? 'all' : 'hs300'
    const limit = Math.min(500, Math.max(20, Number(ctx.query.get('limit')) || 200))
    const symbol = String(ctx.query.get('symbol') ?? '').trim()
    const asOfParam = String(ctx.query.get('asOf') ?? '').trim()
    const asOf = /^\d{4}-\d{2}-\d{2}$/.test(asOfParam) ? asOfParam : undefined
    const gate = universeGate(adapters, market)
    if (!gate.available || market !== 'CN') {
      const reason = market === 'US'
        ? '美股批量财务未接入：当前股票池与财务侧车只覆盖 A 股，保留入口但不生成模拟截面'
        : (gate.reason ?? '选股数据源未启用')
      sendJson(res, 200, envelope({
        available: false, market, scope, rows: [], coverage: { covered: 0, total: 0 },
        reason, missing: market === 'US' ? ['us:bulk-fundamentals:not-connected'] : gate.missing,
        requirements: UNIVERSE_REQUIREMENTS,
      }, {
        source: 'local:strategy', asOf: gate.asOf, degraded: true,
        missing: market === 'US' ? ['us:bulk-fundamentals:not-connected'] : gate.missing,
        note: reason,
      }))
      return
    }
    try {
      const data = await adapters.stockUniverse.fetch({ market, scope, limit, ...(asOf ? { asOf } : {}) })
      const fields = [
        'symbol', 'name', 'market', 'asOf', 'source',
        'revenue', 'netProfit', 'roe', 'grossMargin', 'debtRatio',
        'operatingCashFlow', 'profitGrowth', 'revenueGrowth',
        'pe', 'pb', 'marketCap', 'listed', 'isST', 'suspended', 'adv', 'listedDays',
        'statDate', 'pubDate',
      ]
      const selected = symbol
        ? data.rows.filter((row) => String(row?.symbol ?? '') === symbol || String(row?.code ?? '').endsWith(symbol))
        : data.rows.slice(0, limit)
      const rows = selected.map((row) => {
        const out = {}
        for (const field of fields) out[field] = row?.[field] ?? null
        out.coverage = coverageOf(row)
        out.code = row?.code ?? null
        return out
      })
      sendJson(res, 200, envelope({
        available: true, market, scope, rows, coverage: data.coverage,
        universeSource: data.source, reportDate: data.reportDate, asOf: data.asOf,
        pitAsOf: data.pitAsOf ?? null,
        fields, note: '横截面原始字段；momentum/volatility 需行情日线，前端单独取数，缺则显式标注',
      }, {
        source: 'local:strategy', asOf: data.asOf,
        caliber: data.pitAsOf
          ? data.caliber
          : `${data.source} 股票池 + 东财最新报告期批量财务（非历史 PIT）`,
        note: `覆盖 ${data.coverage.covered}/${data.coverage.total}；报告期 ${data.reportDate}`,
      }))
    } catch (err) {
      sendJson(res, 200, envelope({
        available: false, market, scope, rows: [], reason: err?.message ?? '股票池不可用',
        missing: [err?.message ?? '股票池不可用'], requirements: UNIVERSE_REQUIREMENTS,
      }, { source: 'local:strategy', asOf: null, degraded: true }))
    }
  })

  router.get('/api/v1/strategy/candidates/:symbol', async (_req, res, ctx) => {
    const market = 'CN'
    const gate = universeGate(adapters, market)
    if (!gate.available) {
      sendJson(res, 200, envelope({ ...gate, candidate: null }, {
        source: 'local:strategy',
        asOf: gate.asOf,
        ...(gate.missing.length ? { missing: gate.missing } : {}),
        note: gate.reason ?? '选股不可用',
      }))
      return
    }
    try {
      const data = await adapters.stockUniverse.fetch({ market, limit: 1, template: 'quality' })
      const result = scoreTemplate(data.rows, 'quality')
      const candidate = result.candidates.find((item) => item.symbol === ctx.params.symbol)
      if (!candidate) {
        sendJson(res, 200, envelope({ available: true, coverage: data.coverage, candidate: null, reason: '尚未补齐该标的财务' }, {
          source: 'local:strategy',
          asOf: data.asOf,
        }))
        return
      }
      sendJson(res, 200, envelope({ candidate, rankBasis: result.rankBasis, coverage: data.coverage }, {
        source: 'local:strategy',
        asOf: candidate.asOf,
      }))
    } catch (err) {
      sendError(res, 502, 'UPSTREAM_ERROR', err?.message ?? '选股数据不可用')
    }
  })

  /** 免费实时报价：腾讯公开接口，约数秒延迟；只做手动做 T 参考，不自动下单。 */
  router.get('/api/v1/intraday/quote', async (_req, res, ctx) => {
    const symbol = ctx.query.get('symbol') || 'sh600519'
    try {
      const quote = await fetchTencentQuote(symbol)
      if (quote.price == null) throw new Error('腾讯行情没有有效价格')
      sendJson(res, 200, envelope({ available: true, ...quote }, {
        source: 'tencent',
        asOf: quote.asOf,
        note: '腾讯免费实时行情，约数秒延迟；不是交易所 Level-2',
      }))
    } catch (err) {
      sendJson(res, 200, envelope({ available: false, symbol: normalizeSymbol(symbol), missing: [err?.message ?? '实时行情不可用'] }, {
        source: 'tencent',
        asOf: null,
      }))
    }
  })

  /** 1 分钟优先用腾讯免费实时；失败回落到 Baostock 5 分钟历史。 */
  router.get('/api/v1/intraday/bars', async (_req, res, ctx) => {
    const rawSymbol = ctx.query.get('symbol') || 'sh600519'
    const interval = ctx.query.get('interval') === '5m' ? '5m' : '1m'
    const symbol = normalizeSymbol(rawSymbol)
    if (!/^(sh|sz|bj)\d{6}$/.test(symbol)) {
      sendError(res, 400, 'BAD_REQUEST', 'symbol 只支持 sh600519 / sz000001 / 600519 形式')
      return
    }

    if (interval === '1m') {
      const quote = await fetchTencentQuote(symbol).catch(() => null)
      const rows = await fetchTencentMinute(symbol, quote).catch(() => []);
      if (rows.length) {
        sendJson(res, 200, envelope({
          available: true,
          symbol,
          frequency: '1m',
          realtime: true,
          quote,
          rows,
        }, {
          source: 'tencent',
          asOf: rows[rows.length - 1].time,
          note: '腾讯免费 1 分钟线，约数秒延迟；手动做 T 参考，不自动下单',
        }))
        return
      }
    }

    if (!dataSidecar?.call) {
      sendJson(res, 200, envelope({ available: false, symbol, rows: [], frequency: '5m' }, {
        source: 'sidecar-data',
        asOf: null,
        missing: ['腾讯分钟线不可用，且数据侧车未就绪'],
      }))
      return
    }

    const baoCode = (() => {
      const digits = symbol.slice(2);
      if (/^(6|9)/.test(digits)) return `sh.${digits}`;
      if (/^(0|2|3)/.test(digits)) return `sz.${digits}`;
      return `bj.${digits}`;
    })();
    const days = Math.min(10, Math.max(1, Number(ctx.query.get('days')) || 5))
    const end = new Date().toISOString().slice(0, 10)
    const start = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10)
    const result = await dataSidecar.call('baostock.kline', {
      code: baoCode,
      start,
      end,
      frequency: '5',
      adjustflag: '2',
    }, 60_000)
    if (!result.ok) {
      sendJson(res, 200, envelope({ available: false, symbol, rows: [], frequency: '5m' }, {
        source: 'sidecar-data',
        asOf: end,
        missing: [result.error?.message ?? '腾讯分钟线与 5 分钟历史均不可用'],
      }))
      return
    }
    const rows = (result.result?.rows ?? [])
      .map((row) => ({
        date: row.date,
        time: row.time,
        open: Number(row.open),
        high: Number(row.high),
        low: Number(row.low),
        close: Number(row.close),
        volume: Number(row.volume),
        amount: Number(row.amount),
      }))
      .filter((row) => Number.isFinite(row.close));
    sendJson(res, 200, envelope({
      available: rows.length > 0,
      symbol,
      frequency: '5m',
      realtime: false,
      delayed: true,
      rows,
    }, {
      source: 'sidecar-data',
      asOf: rows.length ? rows[rows.length - 1].date : end,
      note: '腾讯 1 分钟线不可用，回落到 Baostock 5 分钟历史；仅用于回放/研究',
    }))
  })

  /** 执行回测并落库。 */
  router.post('/api/v1/strategy/backtest', async (req, res) => {
    let body = {}
    try {
      body = await readJsonBody(req)
    } catch {
      sendError(res, 400, 'BAD_REQUEST', '请求体不是合法 JSON')
      return
    }
    const blocked = engineStatus(body.engine)
    if (blocked) {
      sendError(res, 400, 'BAD_REQUEST', blocked)
      return
    }
    const target = adapters.series.find((s) => s.id === body.seriesId && isPriceSeries(s))
    if (!target) {
      sendError(res, 400, 'BAD_REQUEST', '标的不是可回测的价格型日频序列（利率/金额/比率序列不可当价格回测）')
      return
    }
    const fast = num(body.fast, 2, 120, 10)
    const slow = num(body.slow, fast + 1, 250, Math.min(250, fast + 20))
    const rfDaily = Number.isFinite(Number(body.rfDaily)) ? Number(body.rfDaily) : 0
    const feeBps = Number.isFinite(Number(body.feeBps)) ? Math.min(200, Math.max(0, Number(body.feeBps))) : 0
    const slippageBps = Number.isFinite(Number(body.slippageBps)) ? Math.min(200, Math.max(0, Number(body.slippageBps))) : 0
    const trainRatio = Number.isFinite(Number(body.trainRatio)) ? Math.min(0.9, Math.max(0.5, Number(body.trainRatio))) : 0.7
    const points = db.getRange(target.id, body.start || null, body.end || null)
    const result = runMaCross(points, { fast, slow, rfDaily, feeBps, slippageBps, trainRatio })
    if (!result || result.insufficient) {
      const required = result?.required ?? slow + 2
      sendJson(res, 200, envelope(
        { run: null },
        {
          source: 'local:strategy',
          asOf: body.end || TODAY(),
          degraded: true,
          missing: [`本地样本不足（${points.length} 点，至少需要 ${required} 点），不生成模拟回测`],
          note: '请先在「数据」页回填该序列，或缩短参数/扩大区间',
        },
      ))
      return
    }

    const id = `run-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
    const run = {
      id,
      createdAt: new Date().toISOString(),
      seriesId: target.id,
      label: target.label,
      source: target.source,
      caliber: target.caliber ?? '',
      unit: target.unit ?? '',
      range: { start: points[0]?.date ?? null, end: points[points.length - 1]?.date ?? null },
      ...result,
      disclaimer: '本地研究工具：结果已扣单边费用/滑点，次日收盘成交，仍不构成投资建议、不提供买卖点与目标价',
    }
    db.putSnapshot(`strategy:run:${id}`, run, { ttl: 0 })
    pushIndex(db, {
      id,
      createdAt: run.createdAt,
      seriesId: run.seriesId,
      label: run.label,
      fast,
      slow,
      feeBps,
      slippageBps,
      trainRatio,
      engine: run.engine,
      modelVersion: run.modelVersion,
      totalReturn: run.totalReturn,
      metrics: run.metrics,
    })

    sendJson(res, 200, envelope(
      { run },
      {
        source: 'local:strategy',
        asOf: run.range.end,
        caliber: `${target.label} 主源日线；MA${fast}/${slow} 次日收盘成交；单边 ${feeBps + slippageBps}bps 成本`,
        note: `结果已落本地历史库，重启不丢；${run.skipped} 根非正价/缺失点已跳过不插值；样本内 ${Math.round(trainRatio * 100)}% / 样本外 ${100 - Math.round(trainRatio * 100)}%`,
      },
    ))
  })

  /** 历史回测列表（最近 30 次）。 */
  router.get('/api/v1/strategy/runs', (_req, res) => {
    const hit = db.getSnapshot(RUN_INDEX)
    const runs = Array.isArray(hit?.payload?.runs) ? hit.payload.runs : []
    sendJson(res, 200, envelope(
      { runs },
      { source: 'local:snapshot', asOf: runs[0]?.createdAt?.slice(0, 10) ?? null, note: `本地已落库 ${runs.length} 次回测` },
    ))
  })

  /** 单次回测详情。 */
  router.get('/api/v1/strategy/runs/:id', (_req, res, ctx) => {
    const hit = db.getSnapshot(`strategy:run:${ctx.params.id}`)
    if (!hit) {
      sendError(res, 404, 'NO_DATA', '回测记录不存在或已被清理')
      return
    }
    sendJson(res, 200, envelope(
      { run: hit.payload },
      { source: 'local:snapshot', asOf: hit.payload?.range?.end ?? null },
    ))
  })
}
