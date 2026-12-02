/**
 * 把真实快照归档为可追溯的 capital_observation。
 *
 * 只归档已有真实来源；COT、P/C、行业资金分别保持原口径，
 * 不合成“主力意图分”，也不把模型估算写成真实持仓。
 */

function today() {
  return new Date().toISOString().slice(0, 10)
}

function observationsFor(snapshotId, payload, now) {
  if (!payload || payload.available === false) return []
  const availableAt = new Date(now).toISOString()
  const asOf = String(payload.asOf ?? payload._fetchedAt ?? today()).slice(0, 10)
  const rows = []
  const push = (row) => {
    const id = `capital:${row.market}:${row.scope}:${row.subjectId}:${row.category}:${row.metric}:${row.period}:${row.asOf}`
    rows.push({ id, ...row, availableAt, source: row.source, quality: row.quality })
  }

  if (snapshotId === 'cn:sector-flow' && Array.isArray(payload.rows)) {
    for (const r of payload.rows.slice(0, 40)) {
      const value = Number(r.mainNetInflow)
      if (!Number.isFinite(value)) continue
      push({
        market: 'CN',
        scope: 'sector',
        subjectId: String(r.name ?? '未知行业'),
        category: 'flow',
        metric: 'main_net_inflow',
        value,
        unit: '亿元',
        period: 'daily',
        asOf,
        source: payload.source ?? 'tencent',
        caliber: payload.caliber ?? '行业主力净流入',
        quality: 'real',
      })
    }
  }

  if (snapshotId === 'cn:breadth') {
    const asOfBreadth = String(payload.asOf ?? asOf).slice(0, 10)
    for (const [metric, value] of [
      ['breadth_up', payload.up],
      ['breadth_down', payload.down],
      ['breadth_flat', payload.flat],
    ]) {
      if (!Number.isFinite(Number(value))) continue
      push({
        market: 'CN',
        scope: 'market',
        subjectId: 'CN',
        category: 'flow',
        metric,
        value: Number(value),
        unit: 'count',
        period: 'daily',
        asOf: asOfBreadth,
        source: payload.source ?? 'tencent',
        caliber: payload.caliber ?? '31 个行业涨跌分布',
        quality: 'real',
      })
    }
  }

  if (snapshotId === 'positioning:cot' && payload.markets) {
    for (const [key, m] of Object.entries(payload.markets).slice(0, 12)) {
      if (!Number.isFinite(Number(m.netRatio))) continue
      push({
        market: 'US',
        scope: 'participant',
        subjectId: key,
        category: 'holding',
        metric: 'net_ratio',
        value: Number(m.netRatio) * 100,
        unit: '%',
        period: 'weekly',
        asOf: String(m.date ?? asOf).slice(0, 10),
        source: 'CFTC',
        caliber: '非商业净持仓 / 未平仓',
        quality: 'official',
      })
    }
  }

  if (snapshotId === 'us:options-sentiment' && payload.ratios) {
    for (const [key, value] of Object.entries(payload.ratios).slice(0, 12)) {
      if (!Number.isFinite(Number(value))) continue
      push({
        market: 'US',
        scope: 'market',
        subjectId: key,
        category: 'holding',
        metric: 'put_call_ratio',
        value: Number(value),
        unit: 'ratio',
        period: 'daily',
        asOf: String(payload.asOf ?? asOf).slice(0, 10),
        source: 'CBOE',
        caliber: '期权成交量 Put/Call',
        quality: 'official',
      })
    }
  }

  // 期权「多空仓位」：未平仓是存量（stock），成交量是流量（flow），分品种归档。
  if (snapshotId === 'us:options-sentiment' && payload.categories) {
    for (const [key, c] of Object.entries(payload.categories).slice(0, 6)) {
      if (!c) continue
      const base = {
        market: 'US',
        scope: 'market',
        subjectId: key,
        period: 'daily',
        asOf: String(payload.asOf ?? asOf).slice(0, 10),
        source: 'CBOE',
        quality: 'official',
      }
      if (Number.isFinite(Number(c.pcOi))) {
        push({ ...base, category: 'holding', metric: 'put_call_oi', value: Number(c.pcOi), unit: 'ratio', caliber: 'Put 未平仓 / Call 未平仓' })
      }
      if (Number.isFinite(Number(c.pcVolume))) {
        push({ ...base, category: 'flow', metric: 'put_call_volume', value: Number(c.pcVolume), unit: 'ratio', caliber: 'Put 成交量 / Call 成交量' })
      }
      for (const [field, metric, category, caliber] of [
        ['callOi', 'call_open_interest', 'holding', 'Call 未平仓合约数'],
        ['putOi', 'put_open_interest', 'holding', 'Put 未平仓合约数'],
        ['callVolume', 'call_volume', 'flow', 'Call 当日成交量'],
        ['putVolume', 'put_volume', 'flow', 'Put 当日成交量'],
      ]) {
        if (Number.isFinite(Number(c[field]))) {
          push({ ...base, category, metric, value: Number(c[field]), unit: '张', caliber })
        }
      }
    }
  }

  // A 股两融：融资=多头杠杆，融券=空头杠杆；只归档最新交易日，避免重复写历史。
  if (snapshotId === 'cn:margin-summary' && Array.isArray(payload.rows) && payload.rows.length) {
    const latest = payload.rows[payload.rows.length - 1]
    const base = {
      market: 'CN',
      scope: 'market',
      subjectId: 'CN',
      period: 'daily',
      asOf: String(latest.date ?? asOf).slice(0, 10),
      source: 'eastmoney-datacenter',
      quality: 'real',
    }
    for (const [field, metric, category, unit, caliber] of [
      ['financingBalance', 'financing_balance', 'holding', '亿元', '融资余额（多头杠杆存量）'],
      ['shortBalance', 'short_balance', 'holding', '亿元', '融券余额（空头杠杆存量）'],
      ['financingNetBuy', 'financing_net_buy', 'flow', '亿元', '融资净买入（买入-偿还）'],
      ['shortNetSell', 'short_net_sell', 'flow', '亿元', '融券净卖出'],
      ['leverageRatio', 'margin_leverage_ratio', 'holding', '%', '融资余额 / 流通市值'],
    ]) {
      const value = Number(latest[field])
      if (Number.isFinite(value)) {
        push({ ...base, category, metric, value, unit, caliber })
      }
    }
  }

  return rows
}

export function archiveCapitalSnapshot(db, snapshotId, payload, now = Date.now()) {
  if (!db?.appendCapitalObservations) return 0
  const rows = observationsFor(snapshotId, payload, now)
  if (!rows.length) return 0
  return db.appendCapitalObservations(rows)
}

export { observationsFor }
