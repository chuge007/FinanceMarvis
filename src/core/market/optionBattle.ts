/**
 * 期权多空战场：把一条期权链变成交易员能读的价位与仓位结构。
 *
 * 计算都是确定性的：
 *  - max pain：让到期期权内在价值总额最小的行权价；
 *  - call wall / put wall：OI 最大的 call/put 行权价（OI 不可靠时退回成交量）；
 *  - 隐含波动：优先用链上的 IV；没有 IV 的链（Nasdaq）用中间价 + Black-Scholes 反解；
 *  - ATM 跨式：平值 call + put 的中间价，给出到期 1σ 近似区间；
 *  - skew：OTM put IV − OTM call IV（波动率点）；
 *  - gamma 密度：Black-Scholes gamma × OI，只做「潜在对冲量」排序，不代表做市商方向。
 *
 * 重要边界：期权有买方也有卖方，P/C、OI、gamma 都不能直接等于「谁在做多」；
 * 页面只描述持仓与成交结构，并给出确认/否证条件。
 */

import type { Tone } from './capitalStructure';

export interface OptionContract {
  strike: number;
  last: number | null;
  bid: number | null;
  ask: number | null;
  volume: number | null;
  openInterest: number | null;
  iv: number | null;
  itm: boolean;
  expiration: number;
}

export interface OptionExpiry {
  timestamp: number;
  date: string;
  calls: OptionContract[];
  puts: OptionContract[];
}

export interface OptionChainData {
  symbol: string;
  quote: { symbol?: string | null; spot: number | null; time?: string | null; currency?: string | null } | null;
  expirations: OptionExpiry[];
  asOf: string | null;
  fetchedAt: string;
  source: string;
  caliber?: string;
  oiReliable?: boolean;
}

export interface BattleStrike {
  strike: number;
  callOi: number;
  putOi: number;
  callVolume: number;
  putVolume: number;
  callIv: number | null;
  putIv: number | null;
  netOi: number;
  netVolume: number;
  gammaDensity: number;
  totalOi: number;
  callMid: number | null;
  putMid: number | null;
}

export interface OptionFlowRow {
  strike: number;
  side: 'call' | 'put';
  volume: number;
  openInterest: number | null;
  volOi: number | null;
  iv: number | null;
  last: number | null;
  premium: number;
  note: string;
}

export interface BattleLevel {
  kind: 'call-wall' | 'put-wall' | 'max-pain' | 'spot' | 'gamma-wall';
  label: string;
  price: number;
  distancePct: number | null;
  tone: Tone;
  note: string;
}

export interface OptionSignal {
  id: string;
  title: string;
  severity: 1 | 2 | 3;
  tone: Tone;
  evidence: string[];
  meaning: string;
  confirm: string;
  invalidate: string;
}

export interface OptionBattle {
  available: boolean;
  symbol: string;
  spot: number | null;
  expiry: string | null;
  dte: number | null;
  totals: {
    callOi: number;
    putOi: number;
    callVolume: number;
    putVolume: number;
    pcOi: number | null;
    pcVolume: number | null;
  };
  premium: { call: number; put: number; pc: number | null };
  maxPain: number | null;
  maxPainDistancePct: number | null;
  expectedMove: { pct: number; low: number; high: number; straddle: number; source: 'straddle' | 'iv' } | null;
  walls: {
    call: { strike: number; value: number; distancePct: number | null } | null;
    put: { strike: number; value: number; distancePct: number | null } | null;
    gamma: { strike: number; value: number; distancePct: number | null } | null;
    basis: 'oi' | 'volume';
  };
  skew: { putIv: number | null; callIv: number | null; diffPct: number | null; label: string };
  term: Array<{ date: string; dte: number; atmIv: number | null }>;
  strikes: BattleStrike[];
  flows: OptionFlowRow[];
  levels: BattleLevel[];
  signals: OptionSignal[];
  reading: string;
  caveat: string;
  dataQuality: string;
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function normCdf(x: number): number {
  // Abramowitz-Stegun 7.1.26，误差 < 1.5e-7
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp((-x * x) / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - p : p;
}

function normPdf(x: number): number {
  return 0.3989422804 * Math.exp((-x * x) / 2);
}

function bsPrice(type: 'call' | 'put', s: number, k: number, t: number, r: number, sigma: number): number {
  if (!(s > 0) || !(k > 0) || !(t > 0) || !(sigma > 0)) return 0;
  const sqrtT = Math.sqrt(t);
  const d1 = (Math.log(s / k) + (r + (sigma * sigma) / 2) * t) / (sigma * sqrtT);
  const d2 = d1 - sigma * sqrtT;
  if (type === 'call') return s * normCdf(d1) - k * Math.exp(-r * t) * normCdf(d2);
  return k * Math.exp(-r * t) * normCdf(-d2) - s * normCdf(-d1);
}

function bsGamma(s: number, k: number, t: number, r: number, sigma: number): number {
  if (!(s > 0) || !(k > 0) || !(t > 0) || !(sigma > 0)) return 0;
  const sqrtT = Math.sqrt(t);
  const d1 = (Math.log(s / k) + (r + (sigma * sigma) / 2) * t) / (sigma * sqrtT);
  return normPdf(d1) / (s * sigma * sqrtT);
}

/** 用中间价反解 IV；解不出返回 null，不猜。 */
export function impliedVol(type: 'call' | 'put', price: number | null, s: number, k: number, t: number): number | null {
  if (!(price != null) || !(price > 0) || !(s > 0) || !(k > 0) || !(t > 0)) return null
  const intrinsic = type === 'call' ? Math.max(0, s - k) : Math.max(0, k - s);
  if (price < intrinsic + 1e-6) return null
  let lo = 0.0001
  let hi = 4
  if (bsPrice(type, s, k, t, 0.04, hi) < price) return null
  for (let i = 0; i < 60; i += 1) {
    const mid = (lo + hi) / 2
    const val = bsPrice(type, s, k, t, 0.04, mid)
    if (Math.abs(val - price) < 1e-5) return mid
    if (val < price) lo = mid
    else hi = mid
  }
  return (lo + hi) / 2
}

function midOf(c: OptionContract | null | undefined): number | null {
  if (!c) return null
  const bid = finite(c.bid) ? c.bid : null
  const ask = finite(c.ask) ? c.ask : null
  if (bid != null && ask != null && bid > 0 && ask > 0) return (bid + ask) / 2
  if (finite(c.last) && c.last > 0) return c.last
  if (bid != null && bid > 0) return bid
  if (ask != null && ask > 0) return ask
  return null
}

function ivOf(c: OptionContract | null | undefined, side: 'call' | 'put', s: number, t: number): number | null {
  if (!c) return null
  if (finite(c.iv) && c.iv > 0.005 && c.iv < 5) return c.iv
  const mid = midOf(c)
  return impliedVol(side, mid, s, c.strike, t)
}

function nearestStrike(strikes: number[], target: number): number | null {
  let best: number | null = null
  let dist = Infinity
  for (const k of strikes) {
    const d = Math.abs(k - target)
    if (d < dist) {
      dist = d
      best = k
    }
  }
  return best
}

function maxPainOf(strikes: number[], calls: OptionContract[], puts: OptionContract[]): number | null {
  const oiByK = new Map<number, { call: number; put: number }>()
  for (const c of calls) {
    const row = oiByK.get(c.strike) ?? { call: 0, put: 0 }
    row.call += c.openInterest ?? 0
    oiByK.set(c.strike, row)
  }
  for (const p of puts) {
    const row = oiByK.get(p.strike) ?? { call: 0, put: 0 }
    row.put += p.openInterest ?? 0
    oiByK.set(p.strike, row)
  }
  if (![...oiByK.values()].some((r) => r.call + r.put > 0)) return null
  let best: number | null = null
  let bestValue = Infinity
  for (const settlement of strikes) {
    let value = 0
    for (const [k, row] of oiByK) {
      value += row.call * Math.max(0, settlement - k) + row.put * Math.max(0, k - settlement)
    }
    if (value < bestValue) {
      bestValue = value
      best = settlement
    }
  }
  return best
}

function formatMoney(v: number): string {
  if (v >= 1e8) return `${(v / 1e8).toFixed(1)} 亿美元`
  if (v >= 1e4) return `${(v / 1e4).toFixed(1)} 万美元`
  return `${v.toFixed(0)} 美元`
}

/**
 * 主入口：分析最近到期的一条链。
 * @param data 服务端返回的期权链
 * @param expiryIndex 选择第几个到期日（默认 0）
 */
export function analyzeOptionBattle(data: OptionChainData | null | undefined, expiryIndex = 0): OptionBattle {
  const empty: OptionBattle = {
    available: false,
    symbol: data?.symbol ?? '',
    spot: data?.quote?.spot ?? null,
    expiry: null,
    dte: null,
    totals: { callOi: 0, putOi: 0, callVolume: 0, putVolume: 0, pcOi: null, pcVolume: null },
    premium: { call: 0, put: 0, pc: null },
    maxPain: null,
    maxPainDistancePct: null,
    expectedMove: null,
    walls: { call: null, put: null, gamma: null, basis: 'oi' },
    skew: { putIv: null, callIv: null, diffPct: null, label: '—' },
    term: [],
    strikes: [],
    flows: [],
    levels: [],
    signals: [],
    reading: '期权链不可得。',
    caveat: '延迟期权链；不构成投资建议。',
    dataQuality: '无数据',
  }
  const exp = data?.expirations?.[Math.max(0, Math.min(expiryIndex, (data?.expirations?.length ?? 0) - 1))]
  if (!data || !exp || !data.quote?.spot) return empty

  const spot = data.quote.spot
  const dte = Math.max(1, Math.ceil((exp.timestamp * 1000 - Date.now()) / 86_400_000))
  const t = dte / 365
  const r = 0.04
  const calls = exp.calls.filter((c) => finite(c.strike) && c.strike > 0)
  const puts = exp.puts.filter((p) => finite(p.strike) && p.strike > 0)
  const strikeSet = [...new Set([...calls.map((c) => c.strike), ...puts.map((p) => p.strike)])].sort((a, b) => a - b)
  if (!strikeSet.length) return empty

  const callByK = new Map(calls.map((c) => [c.strike, c]))
  const putByK = new Map(puts.map((p) => [p.strike, p]))
  const sum = (list: OptionContract[], field: 'openInterest' | 'volume') =>
    list.reduce((s, c) => s + (finite(c[field]) ? Number(c[field]) : 0), 0)

  const callOi = sum(calls, 'openInterest')
  const putOi = sum(puts, 'openInterest')
  const callVolume = sum(calls, 'volume')
  const putVolume = sum(puts, 'volume')
  const oiReliable = data.oiReliable !== false && callOi + putOi > 0
  const basis: 'oi' | 'volume' = oiReliable ? 'oi' : 'volume'

  const premium = (list: OptionContract[]) =>
    list.reduce((s, c) => s + (midOf(c) ?? 0) * (c.volume ?? 0) * 100, 0)
  const callPremium = premium(calls)
  const putPremium = premium(puts)

  const strikes: BattleStrike[] = strikeSet.map((strike) => {
    const c = callByK.get(strike)
    const p = putByK.get(strike)
    const cOi = c?.openInterest ?? 0
    const pOi = p?.openInterest ?? 0
    const cVol = c?.volume ?? 0
    const pVol = p?.volume ?? 0
    const cIv = ivOf(c, 'call', spot, t)
    const pIv = ivOf(p, 'put', spot, t)
    const gamma = (cIv ? bsGamma(spot, strike, t, r, cIv) * cOi : 0) + (pIv ? bsGamma(spot, strike, t, r, pIv) * pOi : 0)
    return {
      strike,
      callOi: cOi,
      putOi: pOi,
      callVolume: cVol,
      putVolume: pVol,
      callIv: cIv,
      putIv: pIv,
      netOi: cOi - pOi,
      netVolume: cVol - pVol,
      gammaDensity: gamma * 100 * spot,
      totalOi: cOi + pOi,
      callMid: midOf(c),
      putMid: midOf(p),
    }
  })

  const wallOf = (side: 'call' | 'put', above: boolean) => {
    const pool = strikes.filter((s) => {
      const value = basis === 'oi' ? (side === 'call' ? s.callOi : s.putOi) : (side === 'call' ? s.callVolume : s.putVolume)
      if (!(value > 0)) return false
      return above ? s.strike >= spot * 0.98 : s.strike <= spot * 1.02
    })
    const list = pool.length ? pool : strikes
    const pick = [...list].sort((a, b) => {
      const av = basis === 'oi' ? (side === 'call' ? a.callOi : a.putOi) : (side === 'call' ? a.callVolume : a.putVolume)
      const bv = basis === 'oi' ? (side === 'call' ? b.callOi : b.putOi) : (side === 'call' ? b.callVolume : b.putVolume)
      return bv - av
    })[0]
    if (!pick) return null
    const value = basis === 'oi' ? (side === 'call' ? pick.callOi : pick.putOi) : (side === 'call' ? pick.callVolume : pick.putVolume)
    return { strike: pick.strike, value, distancePct: ((pick.strike - spot) / spot) * 100 }
  }

  const callWall = wallOf('call', true)
  const putWall = wallOf('put', false)
  const gammaWall = [...strikes].sort((a, b) => b.gammaDensity - a.gammaDensity)[0]
  const gamma = gammaWall && gammaWall.gammaDensity > 0
    ? {
      strike: gammaWall.strike,
      value: gammaWall.gammaDensity,
      distancePct: ((gammaWall.strike - spot) / spot) * 100,
    }
    : null

  const maxPain = oiReliable ? maxPainOf(strikeSet, calls, puts) : null
  const maxPainDistancePct = maxPain != null ? ((maxPain - spot) / spot) * 100 : null

  const atmStrike = nearestStrike(strikeSet, spot)
  const atmCall = atmStrike != null ? callByK.get(atmStrike) : null
  const atmPut = atmStrike != null ? putByK.get(atmStrike) : null
  const straddle = (midOf(atmCall) ?? 0) + (midOf(atmPut) ?? 0)
  const atmIv = atmStrike != null ? ((ivOf(atmCall, 'call', spot, t) ?? 0) + (ivOf(atmPut, 'put', spot, t) ?? 0)) / 2 || null : null
  const expectedMove = straddle > 0
    ? { pct: (straddle / spot) * 100, low: spot - straddle, high: spot + straddle, straddle, source: 'straddle' as const }
    : atmIv != null
      ? {
        pct: atmIv * Math.sqrt(t) * 100,
        low: spot * (1 - atmIv * Math.sqrt(t)),
        high: spot * (1 + atmIv * Math.sqrt(t)),
        straddle: spot * atmIv * Math.sqrt(t) * 2,
        source: 'iv' as const,
      }
      : null

  const putIvRef = (() => {
    const target = spot * 0.95
    const k = nearestStrike(strikes.map((s) => s.strike), target)
    return k != null ? ivOf(putByK.get(k), 'put', spot, t) : null
  })()
  const callIvRef = (() => {
    const target = spot * 1.05
    const k = nearestStrike(strikes.map((s) => s.strike), target)
    return k != null ? ivOf(callByK.get(k), 'call', spot, t) : null
  })()
  const skewDiff = putIvRef != null && callIvRef != null ? (putIvRef - callIvRef) * 100 : null
  const skewLabel = skewDiff == null
    ? '—'
    : skewDiff > 5 ? '下行保护偏贵（Put 偏斜）'
      : skewDiff < -5 ? '上行 Call 偏贵（投机偏斜）'
        : '偏斜接近中性'

  const flattenIv = (expiry: OptionExpiry) => {
    const d = Math.max(1, Math.ceil((expiry.timestamp * 1000 - Date.now()) / 86_400_000))
    const tt = d / 365
    const k = nearestStrike([...expiry.calls, ...expiry.puts].map((c) => c.strike), spot)
    if (k == null) return null
    const c = expiry.calls.find((x) => x.strike === k)
    const p = expiry.puts.find((x) => x.strike === k)
    const ivs = [ivOf(c, 'call', spot, tt), ivOf(p, 'put', spot, tt)].filter((v): v is number => v != null)
    return ivs.length ? ivs.reduce((a, b) => a + b, 0) / ivs.length : null
  }
  const term = (data.expirations ?? []).map((e) => ({
    date: e.date,
    dte: Math.max(1, Math.ceil((e.timestamp * 1000 - Date.now()) / 86_400_000)),
    atmIv: flattenIv(e),
  }))

  const flows: OptionFlowRow[] = []
  for (const s of strikes) {
    for (const side of ['call', 'put'] as const) {
      const c = side === 'call' ? callByK.get(s.strike) : putByK.get(s.strike)
      if (!c || !(c.volume && c.volume > 0)) continue
      const mid = midOf(c)
      const oi = c.openInterest
      const volOi = oi && oi > 0 ? c.volume / oi : null
      const prem = (mid ?? 0) * c.volume * 100
      if (prem < 5000) continue
      const note = volOi == null ? '无 OI，无法判断换手'
        : volOi >= 1 ? '成交/持仓 >1，换手或新仓'
          : volOi <= 0.2 ? '存量为主'
            : '正常换手'
      flows.push({
        strike: s.strike,
        side,
        volume: c.volume,
        openInterest: oi,
        volOi,
        iv: side === 'call' ? s.callIv : s.putIv,
        last: c.last,
        premium: prem,
        note,
      })
    }
  }
  flows.sort((a, b) => b.premium - a.premium)
  const topFlows = flows.slice(0, 8)

  const pcOi = callOi > 0 ? putOi / callOi : null
  const pcVolume = callVolume > 0 ? putVolume / callVolume : null
  const totalVolume = callVolume + putVolume
  const totalOi = callOi + putOi

  const signals: OptionSignal[] = []
  const add = (s: OptionSignal) => signals.push(s)

  if (callWall && callWall.strike > spot * 1.005) {
    add({
      id: 'call-wall',
      title: `上方 ${callWall.strike} 是 Call 墙`,
      severity: 2,
      tone: 'warn',
      evidence: [`Call ${basis === 'oi' ? 'OI' : '成交量'} ${callWall.value.toFixed(0)}，全链最大`, `距现货 +${callWall.distancePct?.toFixed(1)}%`],
      meaning: '上方行权价集中了大量 Call 持仓，做市商 delta 对冲会在上涨时卖出、在回落时买回；价格接近该位时容易滞涨。',
      confirm: '价格接近该位时成交量放大但突破失败。',
      invalidate: '放量收在该位上方，且 Call OI 开始下降（空头回补/移仓）。',
    })
  }
  if (putWall && putWall.strike < spot * 0.995) {
    add({
      id: 'put-wall',
      title: `下方 ${putWall.strike} 是 Put 墙`,
      severity: 2,
      tone: 'bad',
      evidence: [`Put ${basis === 'oi' ? 'OI' : '成交量'} ${putWall.value.toFixed(0)}，全链最大`, `距现货 ${putWall.distancePct?.toFixed(1)}%`],
      meaning: '下方 Put 持仓集中，若跌破该位，做市商 delta 对冲会卖出期货/股票，放大下跌；反之，该位常出现承接。',
      confirm: '跌破后放量，且 Put 成交量继续放大。',
      invalidate: '在该位上方止跌，且 Put OI 回落。',
    })
  }
  if (maxPain != null && maxPainDistancePct != null && Math.abs(maxPainDistancePct) >= 2) {
    add({
      id: 'max-pain',
      title: `Max Pain 在 ${maxPain}，距现货 ${maxPainDistancePct >= 0 ? '+' : ''}${maxPainDistancePct.toFixed(1)}%`,
      severity: 1,
      tone: 'info',
      evidence: [`现货 ${spot.toFixed(2)}`, `Max Pain ${maxPain}`, '按全链 OI 的到期内在价值总额最小计算'],
      meaning: 'Max Pain 是到期时让期权买方整体内在价值最小的价位；临近到期时，价格有向该位靠拢的倾向，但不是保证。',
      confirm: '临近到期 2-3 天，价格向 Max Pain 收敛且波动下降。',
      invalidate: '出现放量方向性突破，或 OI 结构快速移仓。',
    })
  }
  if (skewDiff != null && Math.abs(skewDiff) >= 5) {
    add({
      id: 'skew',
      title: skewDiff > 0 ? 'Put 偏斜走阔，下行保护变贵' : 'Call 偏斜走阔，上行投机变贵',
      severity: 2,
      tone: skewDiff > 0 ? 'bad' : 'warn',
      evidence: [`OTM Put IV ${putIvRef == null ? '—' : `${(putIvRef * 100).toFixed(1)}%`}`, `OTM Call IV ${callIvRef == null ? '—' : `${(callIvRef * 100).toFixed(1)}%`}`, `差 ${skewDiff >= 0 ? '+' : ''}${skewDiff.toFixed(1)} 个波动率点`],
      meaning: skewDiff > 0
        ? '市场愿意为下跌保护付更高价格，机构对冲需求偏强；这不等于看空，但说明尾部风险不便宜。'
        : '上行 Call 更贵，投机需求偏强；追涨的赔率在变差。',
      confirm: '偏斜继续走阔，且对应方向成交量放大。',
      invalidate: '偏斜回到 ±3 个波动率点以内。',
    })
  }
  if (pcOi != null && (pcOi > 1.2 || pcOi < 0.5)) {
    add({
      id: 'pc-oi',
      title: pcOi > 1.2 ? 'Put 持仓占优，结构偏防御' : 'Call 持仓占优，结构偏多',
      severity: 1,
      tone: pcOi > 1.2 ? 'bad' : 'warn',
      evidence: [`P/C OI ${pcOi.toFixed(2)}`, `Call OI ${callOi.toFixed(0)} / Put OI ${putOi.toFixed(0)}`],
      meaning: pcOi > 1.2
        ? 'Put 存量明显多于 Call，持仓结构偏防御；但期权有买方也有卖方，不能直接读成「空头仓位」。'
        : 'Call 存量明显多于 Put，常见于 covered call / 追涨结构；拥挤时反而要防回落。',
      confirm: 'P/C 持仓继续朝同一方向，且价格未突破关键位。',
      invalidate: 'P/C 回到 0.7–1.0 的中性区。',
    })
  }
  if (pcOi != null && pcVolume != null && Math.abs(pcOi - pcVolume) >= 0.5) {
    const stockHeavyPut = pcOi > pcVolume
    add({
      id: 'positioning-vs-flow',
      title: stockHeavyPut ? '存量偏防御，今日成交却偏多' : '存量偏多，今日成交却偏防御',
      severity: 2,
      tone: 'warn',
      evidence: [`P/C 持仓 ${pcOi.toFixed(2)}`, `P/C 成交 ${pcVolume.toFixed(2)}`, `差 ${(pcOi - pcVolume).toFixed(2)}`],
      meaning: stockHeavyPut
        ? 'Put 存量更多，但今天 Call 成交更活跃：空头/对冲是存量，日内多头在进攻。价格上涨时可能触发空头回补，下跌时保护需求会重新回来。'
        : 'Call 存量更多，但今天 Put 成交更活跃：多头是存量，日内资金在买保护。价格下跌时 Call 持有人可能减仓，反弹容易遇到供给。',
      confirm: '价格朝日内成交方向突破，且次日 OI 朝同一方向变化。',
      invalidate: 'P/C 持仓与成交重新收敛到 0.4 以内。',
    })
  }
  if (totalOi > 0 && totalVolume / totalOi >= 1) {
    add({
      id: 'turnover',
      title: '期权换手率超过 100%，今天是事件/博弈日',
      severity: 2,
      tone: 'warn',
      evidence: [`总成交 ${totalVolume.toFixed(0)}`, `总 OI ${totalOi.toFixed(0)}`, `成交/OI ${(totalVolume / totalOi).toFixed(2)}`],
      meaning: '成交超过持仓，说明大量头寸是当日建立/平掉，方向性信号更短命；不要用日终 OI 去解释全部波动。',
      confirm: '收盘后 OI 明显变化，且次日价格延续。',
      invalidate: '成交/OI 回落到 0.5 以下。',
    })
  }
  const front = term[0]
  const back = term[1]
  if (front?.atmIv != null && back?.atmIv != null && front.atmIv - back.atmIv > 0.02) {
    add({
      id: 'term-inversion',
      title: '近端 IV 高于远端，市场在为眼前事件定价',
      severity: 2,
      tone: 'warn',
      evidence: [`${front.date} ATM IV ${(front.atmIv * 100).toFixed(1)}%`, `${back.date} ATM IV ${(back.atmIv * 100).toFixed(1)}%`],
      meaning: '近端波动更贵，通常对应财报/事件/到期博弈；事件落地后 IV 可能快速回落。',
      confirm: '近端 IV 继续高于远端，且价格波动放大。',
      invalidate: '近端 IV 回落或期限恢复正价差。',
    })
  }
  if (expectedMove) {
    add({
      id: 'expected-move',
      title: `到期 1σ 约 ±${expectedMove.pct.toFixed(1)}%`,
      severity: 1,
      tone: 'info',
      evidence: [`现货 ${spot.toFixed(2)}`, `区间 ${expectedMove.low.toFixed(2)} – ${expectedMove.high.toFixed(2)}`, expectedMove.source === 'straddle' ? 'ATM 跨式中间价' : 'ATM IV × √T 近似'],
      meaning: '这是期权市场定价的到期波动区间，不是预测；止损/加仓间距应放在这个区间之外。',
      confirm: '实际波动超过区间，说明定价被突破。',
      invalidate: 'IV 快速回落，区间收窄。',
    })
  }

  const levels: BattleLevel[] = []
  if (callWall) levels.push({ kind: 'call-wall', label: `Call 墙 ${callWall.strike}`, price: callWall.strike, distancePct: callWall.distancePct, tone: 'warn', note: `上方阻力；${basis === 'oi' ? 'OI' : '成交量'} ${callWall.value.toFixed(0)}` })
  if (gamma) levels.push({ kind: 'gamma-wall', label: `Gamma 密度 ${gamma.strike}`, price: gamma.strike, distancePct: gamma.distancePct, tone: 'info', note: '潜在对冲量最大的行权价（方向未知）' })
  if (maxPain != null) levels.push({ kind: 'max-pain', label: `Max Pain ${maxPain}`, price: maxPain, distancePct: maxPainDistancePct, tone: 'neutral', note: '到期内在价值总额最小' })
  levels.push({ kind: 'spot', label: `现货 ${spot.toFixed(2)}`, price: spot, distancePct: 0, tone: 'neutral', note: '当前价格' })
  if (putWall) levels.push({ kind: 'put-wall', label: `Put 墙 ${putWall.strike}`, price: putWall.strike, distancePct: putWall.distancePct, tone: 'bad', note: `下方支撑；${basis === 'oi' ? 'OI' : '成交量'} ${putWall.value.toFixed(0)}` })
  levels.sort((a, b) => b.price - a.price)

  let reading = `现货 ${spot.toFixed(2)}；到期 ${exp.date}（${dte} 天）。`
  if (callWall && putWall) {
    reading += `上方 ${callWall.strike} 是 Call 墙（${callWall.distancePct?.toFixed(1)}%），下方 ${putWall.strike} 是 Put 墙（${putWall.distancePct?.toFixed(1)}%）。`
  }
  if (maxPain != null) reading += ` Max Pain 在 ${maxPain}（${maxPainDistancePct?.toFixed(1)}%）。`
  if (expectedMove) reading += ` ATM 跨式定价的到期 1σ 约 ±${expectedMove.pct.toFixed(1)}%。`
  if (pcOi != null) reading += ` P/C OI ${pcOi.toFixed(2)}。`
  if (pcOi != null && pcVolume != null && Math.abs(pcOi - pcVolume) >= 0.5) {
    reading += ` 持仓与今日成交背离（P/C OI ${pcOi.toFixed(2)} vs 成交 ${pcVolume.toFixed(2)}）：${pcOi > pcVolume ? '存量偏防御、日内偏进攻' : '存量偏进攻、日内偏防御'}，看价格先打破哪一边。`
  }
  if (skewDiff != null) reading += ` ${skewLabel}。`
  reading += ' 这不是方向预测；看价格在墙位附近是被吸收还是被突破。'

  const dataQuality = !oiReliable
    ? 'OI 不可靠（可能为 0）；墙位/ Max Pain 已退回成交量或不可得，不能当持仓结构。'
    : data.source === 'nasdaq-options'
      ? 'Nasdaq 延迟链；OI 可用，IV 由中间价反解。'
      : 'Yahoo 延迟链；OI 可能为 0，优先看成交量与价格行为。'

  return {
    available: true,
    symbol: data.symbol,
    spot,
    expiry: exp.date,
    dte,
    totals: { callOi, putOi, callVolume, putVolume, pcOi, pcVolume },
    premium: { call: callPremium, put: putPremium, pc: callPremium > 0 ? putPremium / callPremium : null },
    maxPain,
    maxPainDistancePct,
    expectedMove,
    walls: { call: callWall, put: putWall, gamma, basis },
    skew: { putIv: putIvRef, callIv: callIvRef, diffPct: skewDiff, label: skewLabel },
    term,
    strikes,
    flows: topFlows,
    levels,
    signals: signals.sort((a, b) => b.severity - a.severity),
    reading,
    caveat: '延迟期权链；OI/IV 只描述市场结构，做市商方向未知；不构成投资建议。',
    dataQuality,
  }
}

/** 给 UI 用的最大 OI/成交量，便于画双侧条形。 */
export function battleMax(battle: OptionBattle): number {
  return Math.max(1, ...battle.strikes.map((s) => Math.max(s.callOi, s.putOi, s.callVolume, s.putVolume)))
}

export { formatMoney, clamp }
