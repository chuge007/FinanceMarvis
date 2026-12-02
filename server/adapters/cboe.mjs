/**
 * CBOE 每日市场统计：Put/Call 比率 + 成交量 + 未平仓。
 *
 * CBOE 把统计以 Next.js flight 字符串内嵌在页面里。必须先把每个
 * `self.__next_f.push([1,"..."])` 的字符串单独反序列化再拼接，否则 JSON
 * 会在分块边界被截断 —— 旧实现只做全局反转义，导致 call 量被解析成 0。
 *
 * 口径：全市场与分品种（Index / Equity / ETP / VIX / SPX）分别列示，
 * 成交（flow）与未平仓（stock）分开，不合成单一「多空分」。
 */

const URL_DAILY = 'https://www.cboe.com/markets/us/options/market-statistics/daily/'
const URL_WEEKLY = 'https://www.cboe.com/available_weeklys/get_csv_download/'

const RATIO_LABELS = {
  'TOTAL PUT/CALL RATIO': 'TOTAL P/C',
  'INDEX PUT/CALL RATIO': 'Index P/C',
  'EXCHANGE TRADED PRODUCTS PUT/CALL RATIO': 'ETP P/C',
  'EQUITY PUT/CALL RATIO': 'Equity P/C',
  'CBOE VOLATILITY INDEX (VIX) PUT/CALL RATIO': 'VIX P/C',
  'SPX + SPXW + SPXO PUT/CALL RATIO': 'SPX P/C',
  'XSP PUT/CALL RATIO': 'XSP P/C',
  'MRUT PUT/CALL RATIO': 'MRUT P/C',
  'OEX PUT/CALL RATIO': 'OEX P/C',
  'DJX PUT/CALL RATIO': 'DJX P/C',
}

const CATEGORY_META = {
  'SUM OF ALL PRODUCTS': { key: 'total', label: '全市场' },
  'INDEX OPTIONS': { key: 'index', label: '指数期权' },
  'EQUITY OPTIONS': { key: 'equity', label: '股票期权' },
  'EXCHANGE TRADED PRODUCTS': { key: 'etp', label: 'ETF / ETP' },
  'CBOE VOLATILITY INDEX (VIX)': { key: 'vix', label: 'VIX 期权' },
  'SPX + SPXW + SPXO': { key: 'spx', label: 'SPX 期权' },
  'XSP': { key: 'xsp', label: 'XSP 迷你标普' },
  'MRUT': { key: 'mrut', label: 'MRUT 迷你罗素' },
}

/** 核心展示品种；其余仍保留在 raw 里，页面不堆满。 */
const CORE_CATEGORIES = ['total', 'index', 'equity', 'etp', 'spx', 'vix']

/** 把 Next.js flight 的多个字符串块解码后拼接；失败返回空串。 */
function decodeNextFlight(html) {
  const re = /self\.__next_f\.push\(\[1,("(?:\\.|[^"\\])*")\]\)/g
  let out = ''
  let m
  while ((m = re.exec(html))) {
    try {
      out += JSON.parse(m[1])
    } catch {
      /* 单个分块损坏不影响其它分块 */
    }
  }
  return out
}

/** 从 fromIndex 处的 `{` 开始做括号配对，返回完整 JSON 子串；失败返回 null。 */
function sliceBalancedJson(text, fromIndex) {
  if (fromIndex < 0) return null
  let depth = 0
  let inStr = false
  let esc = false
  for (let i = fromIndex; i < text.length; i += 1) {
    const ch = text[i]
    if (inStr) {
      if (esc) esc = false
      else if (ch === '\\') esc = true
      else if (ch === '"') inStr = false
      continue
    }
    if (ch === '"') inStr = true
    else if (ch === '{') depth += 1
    else if (ch === '}') {
      depth -= 1
      if (depth === 0) return text.slice(fromIndex, i + 1)
    }
  }
  return null
}

function num(value) {
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

function ratio(put, call) {
  return call != null && call > 0 && put != null ? Number((put / call).toFixed(3)) : null
}

function parseRatios(ratios) {
  const out = {}
  for (const item of Array.isArray(ratios) ? ratios : []) {
    const label = RATIO_LABELS[String(item?.name ?? '').trim()]
    if (!label) continue
    const value = num(item?.value)
    if (value != null) out[label] = value
  }
  return out
}

function parseProducts(optionsData) {
  const categories = {}
  const volume = {}
  const openInterest = {}
  for (const [name, blocks] of Object.entries(optionsData ?? {})) {
    if (!Array.isArray(blocks)) continue
    const meta = CATEGORY_META[name]
    const vol = blocks.find((b) => b?.name === 'VOLUME')
    const oi = blocks.find((b) => b?.name === 'OPEN INTEREST')
    if (!vol && !oi) continue
    const callVolume = num(vol?.call)
    const putVolume = num(vol?.put)
    const totalVolume = num(vol?.total)
    const callOi = num(oi?.call)
    const putOi = num(oi?.put)
    const totalOi = num(oi?.total)
    const entry = {
      key: meta?.key ?? null,
      label: meta?.label ?? name,
      callVolume,
      putVolume,
      totalVolume,
      callOi,
      putOi,
      totalOi,
      pcVolume: ratio(putVolume, callVolume),
      pcOi: ratio(putOi, callOi),
      sourceName: name,
    }
    if (meta && CORE_CATEGORIES.includes(meta.key)) categories[meta.key] = entry
    // 兼容旧页面：保留原始英文块名。
    if (vol) volume[name] = { call: callVolume ?? 0, put: putVolume ?? 0, total: totalVolume ?? 0 }
    if (oi) openInterest[name] = { call: callOi ?? 0, put: putOi ?? 0, total: totalOi ?? 0 }
  }
  return { categories, volume, openInterest }
}

/** 页面结构变化时的兜底：至少保留 Put/Call 比率，不让整组数据消失。 */
function parseRatiosFallback(html) {
  const flat = html.replace(/\\"/g, '"').replace(/\\\//g, '/').replace(/&quot;/g, '"')
  const ratios = {}
  const re = /\{\s*"name"\s*:\s*"([^"]+)"\s*,\s*"value"\s*:\s*"([^"]*)"\s*\}/g
  let m
  while ((m = re.exec(flat))) {
    const label = RATIO_LABELS[m[1].trim()]
    if (!label) continue
    const value = num(String(m[2]).replace(/,/g, ''))
    if (value != null) ratios[label] = value
  }
  if (!Object.keys(ratios).length) return null
  return {
    available: true,
    ratios,
    categories: {},
    volume: {},
    openInterest: {},
    asOf: new Date().toISOString().slice(0, 10),
    caliber: 'CBOE 页面结构变化，仅回退到 Put/Call 比率；成交量与未平仓不可得',
  }
}

/**
 * 从 CBOE 页面解析 optionsData。导出以便单测。
 * 失败时返回 { available:false, reason }。
 */
export function parseOptionsPage(html) {
  const decoded = decodeNextFlight(html)
  const sources = decoded ? [decoded, html.replace(/\\"/g, '"').replace(/\\\//g, '/').replace(/&quot;/g, '"')] : []
  for (const text of sources) {
    const start = text.indexOf('{"data":{"optionsData"')
    const slice = sliceBalancedJson(text, start)
    if (!slice) continue
    try {
      const outer = JSON.parse(slice)
      const optionsData = outer?.data?.optionsData
      if (!optionsData) continue
      const { categories, volume, openInterest } = parseProducts(optionsData)
      const ratios = parseRatios(optionsData.ratios)
      const ok = Object.keys(ratios).length > 0 || Object.keys(categories).length > 0
      if (!ok) continue
      const selectedDate = typeof outer?.data?.selectedDate === 'string' ? outer.data.selectedDate : null
      return {
        available: true,
        ratios,
        categories,
        volume,
        openInterest,
        selectedDate,
        prevTradingDay: outer?.data?.prevTradingDay ?? null,
        asOf: selectedDate ?? new Date().toISOString().slice(0, 10),
        caliber: 'CBOE 每日市场统计；成交量=当日成交，未平仓=calls/puts 存量，按品种分列',
      }
    } catch {
      /* 尝试下一个来源 */
    }
  }
  const fallback = parseRatiosFallback(html)
  if (fallback) return fallback
  return {
    available: false,
    reason: 'CBOE 页面结构变化，未解析到 optionsData',
  }
}

export const SNAPSHOTS = [
  {
    id: 'us:options-sentiment',
    label: 'CBOE Put/Call、成交量与未平仓',
    source: 'cboe',
    ttlSec: 1800,
    async fetch(ctx) {
      const res = await ctx.transport.getText(URL_DAILY, {
        viaProxy: true,
        timeoutMs: 20_000,
        headers: { Referer: 'https://www.cboe.com/' },
      })
      if (res.status < 200 || res.status >= 300 || !res.text) {
        return { available: false, reason: `CBOE 返回 ${res.status || '不可达'}` }
      }
      return parseOptionsPage(res.text)
    },
  },
  {
    id: 'us:options-expirations',
    label: 'CBOE 期权到期日历',
    source: 'cboe',
    ttlSec: 86_400,
    async fetch(ctx) {
      const res = await ctx.transport.getText(URL_WEEKLY, { viaProxy: false, timeoutMs: 15_000 })
      if (res.status < 200 || res.status >= 300 || !res.text) {
        return { available: false, reason: `CBOE 到期日历返回 ${res.status || '不可达'}` }
      }
      const lines = res.text.split(/\r?\n/).filter((line) => line.trim())
      const rows = []
      for (const line of lines.slice(1)) {
        const cells = (line.match(/"([^"]*)"/g) ?? []).map((s) => s.slice(1, -1))
        if (cells.length < 2) continue
        const expiries = cells.slice(1).filter(Boolean).map((raw) => {
          const m = /^(\d{2})\/(\d{2})\/(\d{2})$/.exec(raw.trim())
          return m ? `20${m[3]}-${m[1]}-${m[2]}` : raw
        })
        rows.push({ category: cells[0], expiries })
      }
      return {
        available: rows.length > 0,
        rows,
        asOf: new Date().toISOString().slice(0, 10),
        caliber: 'CBOE Available Weeklys CSV；到期日按 MM/DD/YY 转 ISO',
        reason: rows.length ? undefined : 'CSV 结构变化，未解析到到期日',
      }
    },
  },
]
