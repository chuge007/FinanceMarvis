/**
 * 腾讯免费实时行情与 1 分钟线。
 *
 * 用途：A 股手动做 T 的实时参考，不接券商、不自动下单。
 * 口径：腾讯公开接口，约数秒延迟；不是交易所 Level-2，也没有逐笔委托。
 */
const QUOTE_URL = 'https://qt.gtimg.cn/q='
const MINUTE_URL = 'https://web.ifzq.gtimg.cn/appstock/app/minute/query?code='

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function normalizeSymbol(symbol) {
  const text = String(symbol ?? '').trim().toLowerCase().replace('.', '');
  if (/^(sh|sz|bj)\d{6}$/.test(text)) return text;
  if (/^\d{6}$/.test(text)) {
    if (/^(6|9)/.test(text)) return `sh${text}`;
    if (/^(0|2|3)/.test(text)) return `sz${text}`;
    return `bj${text}`;
  }
  return text;
}

function decodeQuote(buffer) {
  try {
    return new TextDecoder('gbk').decode(buffer);
  } catch {
    return new TextDecoder('utf-8').decode(buffer);
  }
}

export async function fetchTencentQuote(symbol) {
  const code = normalizeSymbol(symbol);
  const res = await fetch(`${QUOTE_URL}${code}`, {
    headers: { referer: 'https://finance.qq.com/' },
  });
  if (!res.ok) throw new Error(`腾讯行情 HTTP ${res.status}`);
  const text = decodeQuote(await res.arrayBuffer());
  const match = text.match(/="([^"]+)"/);
  if (!match) throw new Error('腾讯行情返回格式无法解析');
  const parts = match[1].split('~');
  const stamp = parts[30] ?? '';
  const asOf = /^\d{14}$/.test(stamp)
    ? `${stamp.slice(0, 4)}-${stamp.slice(4, 6)}-${stamp.slice(6, 8)} ${stamp.slice(8, 10)}:${stamp.slice(10, 12)}:${stamp.slice(12, 14)}`
    : null;
  return {
    symbol: code,
    name: parts[1] ?? code,
    price: num(parts[3]),
    prevClose: num(parts[4]),
    open: num(parts[5]),
    high: num(parts[33]),
    low: num(parts[34]),
    change: num(parts[31]),
    changePct: num(parts[32]),
    volume: num(parts[6]),
    amount: num(parts[37]),
    turnover: num(parts[38]),
    pe: num(parts[39]),
    asOf,
    source: 'tencent',
  };
}

export async function fetchTencentMinute(symbol, quote = null) {
  const code = normalizeSymbol(symbol);
  const res = await fetch(`${MINUTE_URL}${code}`, {
    headers: { referer: 'https://finance.qq.com/' },
  });
  if (!res.ok) throw new Error(`腾讯分钟线 HTTP ${res.status}`);
  const json = await res.json();
  const node = json?.data?.[code]?.data?.data;
  if (!Array.isArray(node) || !node.length) return [];
  const date = quote?.asOf?.slice(0, 10) ?? new Date().toISOString().slice(0, 10);
  let previousVolume = 0;
  let previousAmount = 0;
  const rows = [];
  for (const item of node) {
    const [hhmm, priceText, volumeText, amountText] = String(item).split(/\s+/);
    if (!/^\d{4}$/.test(hhmm)) continue;
    const price = num(priceText);
    const cumVolume = num(volumeText);
    const cumAmount = num(amountText);
    if (price == null) continue;
    const volume = cumVolume == null ? null : Math.max(0, cumVolume - previousVolume);
    const amount = cumAmount == null ? null : Math.max(0, cumAmount - previousAmount);
    if (cumVolume != null) previousVolume = cumVolume;
    if (cumAmount != null) previousAmount = cumAmount;
    rows.push({
      date,
      time: `${date} ${hhmm.slice(0, 2)}:${hhmm.slice(2, 4)}`,
      price,
      close: price,
      volume,
      amount,
      cumVolume,
      cumAmount,
    });
  }
  return rows;
}
