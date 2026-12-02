/**
 * A 股两融（融资 / 融券）日度汇总：东财数据中心官方交易所汇总。
 *
 * 口径：
 *  - RZYE 融资余额、RQYE 融券余额，原单位元，本适配器统一换算为亿元；
 *  - RZJME 融资净买入（买入 - 偿还），RQJMG 融券净卖出；
 *  - RZYEZB 融资余额占流通市值（%），是「杠杆水位」而不是涨幅；
 *  - 250 个交易日用于算 1 年分位与 20 日变化，不补 0、不外推。
 *
 * 这是 A 股少见的公开「多头杠杆 / 空头杠杆」存量数据；北向已停止实时披露，
 * 页面必须把这两件事分开写，不能拿两融冒充北向。
 */

const URL =
  'https://datacenter-web.eastmoney.com/api/data/v1/get' +
  '?reportName=RPTA_RZRQ_LSHJ' +
  '&columns=DIM_DATE,RZYE,RQYE,RZJME,RQJMG,RZMRE,RZCHE,LTSZ,NEW,ZDF,RZYEZB' +
  '&sortColumns=dim_date&sortTypes=-1&pageSize=250&pageNumber=1&source=WEB&client=WEB'

function toYi(value) {
  const n = Number(value)
  return Number.isFinite(n) ? +(n / 1e8).toFixed(2) : null
}

function toNum(value) {
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

function normalizeRows(data) {
  return (Array.isArray(data) ? data : [])
    .map((row) => ({
      date: String(row?.DIM_DATE ?? '').slice(0, 10),
      financingBalance: toYi(row?.RZYE),
      shortBalance: toYi(row?.RQYE),
      financingNetBuy: toYi(row?.RZJME),
      shortNetSell: toYi(row?.RQJMG),
      financingBuy: toYi(row?.RZMRE),
      financingRepay: toYi(row?.RZCHE),
      floatMktCap: toYi(row?.LTSZ),
      leverageRatio: toNum(row?.RZYEZB),
      indexClose: toNum(row?.NEW),
      indexChange: toNum(row?.ZDF),
    }))
    .filter((row) => /^\d{4}-\d{2}-\d{2}$/.test(row.date) && row.financingBalance != null)
    .sort((a, b) => a.date.localeCompare(b.date))
}

export const SNAPSHOTS = [
  {
    id: 'cn:margin-summary',
    label: 'A 股两融余额与融资净买入（250 个交易日）',
    source: 'eastmoney-datacenter',
    ttlSec: 3600,
    async fetch(ctx) {
      let res = await ctx.transport.getJson(URL, { viaProxy: false, timeoutMs: 15_000 })
      if (!res.json?.result?.data?.length) {
        res = await ctx.transport.getJson(URL, { viaProxy: true, timeoutMs: 20_000 })
      }
      const rows = normalizeRows(res.json?.result?.data)
      if (!rows.length) {
        return { available: false, reason: `两融汇总不可得（${res.status || res.error || '空返回'}）` }
      }
      const latest = rows[rows.length - 1]
      return {
        available: true,
        rows,
        asOf: latest.date,
        caliber: '交易所两融汇总（东财数据中心）；余额单位亿元，250 个交易日',
        note: '融资=多头杠杆，融券=空头杠杆；北向资金实时披露已停止，两者不可互相替代',
      }
    },
  },
]
