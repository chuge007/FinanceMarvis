/**
 * MA 交叉回测执行内核（日频，只做多）。
 *
 * 成交假设：t 日收盘产信号，t+1 日收盘成交；不使用未来数据。
 * 成本：每次换仓按单边 bps 扣费（佣金+税费+滑点合并输入），最后一个交易日
 * 若仍持仓不强制平仓，按市值计；结果同时给毛收益与净收益，避免把成本藏起来。
 */
import {
  annualizedReturn,
  annualizedVol,
  maxDrawdownFromReturns,
  sharpeRatio,
  sortinoRatio,
  calmarRatio,
} from './factors.mjs'

const ENGINE = 'ma-cross'
const MODEL_VERSION = 2
const MIN_RETURNS = 20

function cleanPoints(points) {
  const closes = points
    .filter((p) => Number.isFinite(p.value) && p.value > 0)
    .map((p) => ({ date: p.date, close: p.value }))
  return { closes, skipped: points.length - closes.length }
}

function metricsOf(returns, rfDaily) {
  return {
    annualizedReturn: annualizedReturn(returns),
    annualizedVol: annualizedVol(returns),
    maxDrawdown: maxDrawdownFromReturns(returns),
    sharpe: sharpeRatio(returns, rfDaily),
    sortino: sortinoRatio(returns),
    calmar: calmarRatio(returns),
  }
}

function buildSignals(closes, fast, slow) {
  const held = closes.map(() => 0)
  let position = 0
  const sma = (i, n) => {
    if (i + 1 < n) return null
    let sum = 0
    for (let k = i - n + 1; k <= i; k += 1) sum += closes[k].close
    return sum / n
  }
  for (let i = 1; i < closes.length; i += 1) {
    const prevFast = sma(i - 1, fast)
    const prevSlow = sma(i - 1, slow)
    const curFast = sma(i, fast)
    const curSlow = sma(i, slow)
    if ([prevFast, prevSlow, curFast, curSlow].some((v) => v == null)) continue
    if (prevFast <= prevSlow && curFast > curSlow) position = 1
    else if (prevFast >= prevSlow && curFast < curSlow) position = 0
    held[i] = position
  }
  return held
}

/** 同一口径的净收益序列，供参数网格复用；信号始终后移一根 bar 成交。 */
function netReturnsFor(closes, fast, slow, perSideCost) {
  const signal = buildSignals(closes, fast, slow)
  const held = signal.map((_, i) => (i === 0 ? 0 : signal[i - 1]))
  const out = []
  for (let j = 0; j < closes.length - 1; j += 1) {
    const gross = held[j] === 1 && closes[j].close > 0 ? closes[j + 1].close / closes[j].close - 1 : 0
    const cost = j > 0 && held[j] !== held[j - 1] ? perSideCost : 0
    out.push(gross - cost)
  }
  return out
}

/** 参数敏感性：同一时间切分下扫描网格，识别参数高原，不把它冒充真样本外。 */
function sensitivityGrid(closes, splitIndex, perSideCost, rfDaily) {
  const rows = []
  for (const fast of [5, 10, 20]) {
    for (const slow of [20, 40, 60]) {
      if (fast >= slow || closes.length < slow + 22) continue
      const returns = netReturnsFor(closes, fast, slow, perSideCost)
      const train = returns.slice(0, splitIndex)
      const test = returns.slice(splitIndex)
      if (train.length < 20 || test.length < 20) continue
      const compound = (arr) => (arr.reduce((a, r) => a * (1 + r), 1) - 1) * 100
      rows.push({
        fast,
        slow,
        inSampleReturn: compound(train),
        outOfSampleReturn: compound(test),
        inSampleSharpe: metricsOf(train, rfDaily).sharpe,
      })
    }
  }
  return rows.sort((a, b) => (b.inSampleSharpe ?? -Infinity) - (a.inSampleSharpe ?? -Infinity))
}

/**
 * @param {Array<{date:string,value:number}>} points
 * @param {{fast:number,slow:number,rfDaily?:number,feeBps?:number,slippageBps?:number,trainRatio?:number}} opts
 */
export function runMaCross(points, opts = {}) {
  const fast = Number(opts.fast)
  const slow = Number(opts.slow)
  const rfDaily = Number.isFinite(Number(opts.rfDaily)) ? Number(opts.rfDaily) : 0
  const feeBps = Math.min(200, Math.max(0, Number(opts.feeBps) || 0))
  const slippageBps = Math.min(200, Math.max(0, Number(opts.slippageBps) || 0))
  const trainRatio = Math.min(0.9, Math.max(0.5, Number(opts.trainRatio) || 0.7))
  const { closes, skipped } = cleanPoints(points)
  if (closes.length < slow + 2) {
    return {
      engine: ENGINE,
      modelVersion: MODEL_VERSION,
      insufficient: true,
      required: slow + 2,
      available: closes.length,
      skipped,
    }
  }

  const signal = buildSignals(closes, fast, slow)
  // t 日收盘出信号，最早只能在 t+1 日收盘成交：把持仓整体后移一根 bar。
  // 之前直接用 held[j] 吃 close[j]→close[j+1]，等于信号与成交同 bar，结果偏乐观。
  const held = signal.map((_, i) => (i === 0 ? 0 : signal[i - 1]))
  const perSideCost = (feeBps + slippageBps) / 10000
  const grossReturns = []
  const netReturns = []
  const equity = [{ date: closes[0].date, value: 1 }]
  const tradeLog = []
  let nav = 1
  let grossNav = 1
  let transitions = 0
  let entryNav = null
  let entryDate = null

  for (let j = 0; j < closes.length - 1; j += 1) {
    const gross = held[j] === 1 && closes[j].close > 0
      ? closes[j + 1].close / closes[j].close - 1
      : 0
    const transitioned = j > 0 && held[j] !== held[j - 1]
    const cost = transitioned ? perSideCost : 0
    if (transitioned) transitions += 1
    const net = gross - cost
    grossReturns.push(gross)
    netReturns.push(net)
    grossNav *= 1 + gross
    nav *= 1 + net
    equity.push({ date: closes[j + 1].date, value: Math.round(nav * 10000) / 10000 })

    if (held[j] === 1 && (j === 0 || held[j - 1] === 0)) {
      entryNav = nav
      entryDate = closes[j].date
    }
    if (held[j] === 0 && j > 0 && held[j - 1] === 1 && entryNav != null) {
      tradeLog.push({ entryDate, exitDate: closes[j].date, ret: nav / entryNav - 1 })
      entryNav = null
      entryDate = null
    }
  }
  if (entryNav != null) {
    tradeLog.push({ entryDate, exitDate: closes[closes.length - 1].date, ret: nav / entryNav - 1, open: true })
  }

  const splitIndex = Math.floor(netReturns.length * trainRatio)
  const inReturns = netReturns.slice(0, splitIndex)
  const outReturns = netReturns.slice(splitIndex)
  const benchmarkReturns = closes.slice(1).map((c, i) => c.close / closes[i].close - 1)
  const wins = tradeLog.filter((t) => t.ret > 0).length

  const inSample = inReturns.length >= MIN_RETURNS
    ? { days: inReturns.length, totalReturn: (inReturns.reduce((a, r) => a * (1 + r), 1) - 1) * 100, metrics: metricsOf(inReturns, rfDaily) }
    : null
  const outOfSample = outReturns.length >= MIN_RETURNS
    ? { days: outReturns.length, totalReturn: (outReturns.reduce((a, r) => a * (1 + r), 1) - 1) * 100, metrics: metricsOf(outReturns, rfDaily) }
    : null

  return {
    engine: ENGINE,
    modelVersion: MODEL_VERSION,
    fast,
    slow,
    rfDaily,
    skipped,
    days: netReturns.length,
    trades: tradeLog.length,
    winRate: tradeLog.length ? Math.round((wins / tradeLog.length) * 1000) / 10 : null,
    totalReturn: (nav - 1) * 100,
    grossTotalReturn: (grossNav - 1) * 100,
    metrics: metricsOf(netReturns, rfDaily),
    benchmark: {
      totalReturn: (benchmarkReturns.reduce((a, r) => a * (1 + r), 1) - 1) * 100,
      metrics: metricsOf(benchmarkReturns, rfDaily),
    },
    sample: {
      trainRatio,
      splitDate: closes[Math.min(closes.length - 1, splitIndex)]?.date ?? null,
      inSample,
      outOfSample,
      // 参数没有在 train 段上拟合，"outOfSample" 只是时间后段，不能当真样本外结论。
      isTrueOutOfSample: false,
      note: '后 30% 仅作时间切分观察；参数由用户手选，未做训练拟合，不能作为样本外验证。',
    },
    sensitivity: {
      grid: sensitivityGrid(closes, splitIndex, perSideCost, rfDaily),
      note: '参数网格用于观察结果是否依赖单组参数；排名按样本内 Sharpe，不代表未来收益。',
    },
    costs: {
      feeBps,
      slippageBps,
      perSideBps: feeBps + slippageBps,
      transitions,
      note: '换仓日按单边 bps 扣费；佣金、税费与滑点合并输入，未单独拆分。',
    },
    assumptions: {
      execution: 't 日收盘产信号，t+1 日收盘成交；只做多，不加杠杆',
      sameBar: false,
      tPlusOne: true,
      forcedExit: false,
      benchmark: '同区间买入持有，未扣交易成本',
    },
    equity,
    /** 全量逐笔用于导出；tradesLog 只为页面展示截断到最近 30 笔。 */
    allTrades: tradeLog,
    tradesLog: tradeLog.slice(-30),
  }
}

export { ENGINE, MODEL_VERSION }
