/**
 * 适配器总装配：把所有 SeriesDef / SnapshotDef 收成一张表，并做能力探测。
 *
 * 调度器只认这里导出的 SERIES / SNAPSHOTS，不再关心具体是哪个源。
 */
import { SERIES as FRED } from './fred.mjs'
import { SERIES as TREASURY } from './treasury.mjs'
import { SERIES as YAHOO } from './yahoo.mjs'
import { SERIES as TENCENT, SNAPSHOTS as TENCENT_SNAPSHOTS } from './tencent.mjs'
import { SERIES as ALTERNATIVE } from './alternative.mjs'
import { SNAPSHOTS as CBOE_SNAPSHOTS } from './cboe.mjs'
import { NYFED_SERIES, WORLDBANK_SERIES, CFTC_SNAPSHOTS, JGB_SERIES } from './macroGlobal.mjs'
import { SNAPSHOTS as WSCN_SNAPSHOTS } from './wscnCalendar.mjs'
import { BIS_SERIES, GLOBAL_INDEX_SERIES, SNAPSHOTS as GLOBAL_SNAPSHOTS } from './globalExtra.mjs'
import { SNAPSHOTS as CN_MARGIN_SNAPSHOTS } from './cnMargin.mjs'
import { createTushareClient, createDataBullClient, createFmpClient, createAlphaVantageClient, createTwelveDataClient, createOptionalSeries, createOptionalSnapshots } from './optional.mjs'
import { SERIES as SIDECAR_SERIES, SNAPSHOTS as SIDECAR_SNAPSHOTS, STRUCTURE_SNAPSHOTS } from './dataSidecar.mjs'

export function buildAdapters({ transport, config, log }) {
  const tushare = createTushareClient({ transport, config, log })
  const databull = createDataBullClient({ transport, config })
  const fmp = createFmpClient({ transport, config })
  const alphaVantage = createAlphaVantageClient({ transport, config })
  const twelveData = createTwelveDataClient({ transport, config })

  // ConvexTrade 的公开 API 已下线（2026-11-26 实测 404 Application not found），
  // 不再作为镜像源注册；宏观序列以 FRED 为主、财政部为备。
  const baseSeries = [
    ...FRED,
    ...TREASURY,
    ...YAHOO,
    ...TENCENT,
    ...ALTERNATIVE,
    ...NYFED_SERIES,
    ...WORLDBANK_SERIES,
    ...JGB_SERIES,
    ...BIS_SERIES,
    ...GLOBAL_INDEX_SERIES,
    ...SIDECAR_SERIES,
  ]

  const optionalSeries = config.profile === 'lean' ? [] : createOptionalSeries({ tushare, databull, fmp, alphaVantage, twelveData })

  const series = [...baseSeries, ...optionalSeries]
  // 东财 push2 系接口在当前网络被重置（socket hang up），指数与快照已由腾讯承接；
  // 保留 registry 里的 /eastmoney-* 转发给旧前端服务兜底，但不再挂适配器。
  const snapshots = [
    ...STRUCTURE_SNAPSHOTS,
    ...TENCENT_SNAPSHOTS,
    ...CBOE_SNAPSHOTS,
    ...CFTC_SNAPSHOTS,
    ...CN_MARGIN_SNAPSHOTS,
    ...WSCN_SNAPSHOTS,
    ...GLOBAL_SNAPSHOTS,
    ...SIDECAR_SNAPSHOTS,
    ...(config.profile === 'lean' ? [] : createOptionalSnapshots({ tushare, fmp, alphaVantage, twelveData })),
  ]

  // 侧车 / 外部客户端能力以独立探测接口为准；未经探测一律 unavailable，避免「已安装」被误读为可用。
  // 调用方若把探测结果注入 config.capabilityProbe，则这里直接采用探测值。
  const probe = config?.capabilityProbe ?? {}
  const probePath = {
    'python-runtime': '/api/v1/data-sidecar/status',
    baostock: '/api/v1/data-sidecar/status',
    futu: '/api/v1/futu/status',
    'data-sidecar': '/api/v1/data-sidecar/status',
    wbgapi: '/api/v1/data-sidecar/status',
    pytrends: '/api/v1/data-sidecar/status',
    yfinance: '/api/v1/data-sidecar/status',
    wind: '/api/v1/wind/status',
  }
  const capabilities = [
    {
      id: 'tushare',
      label: 'Tushare Pro（财务三表 / 两融 / 龙虎榜）',
      available: tushare.available,
      hint: tushare.available ? '已启用' : '在设置里填入 TUSHARE_TOKEN 后启用',
    },
    {
      id: 'databull',
      label: 'DataBull（指数 / 实时 Tick / 新闻）',
      available: databull.available,
      hint: databull.available ? '已启用' : '在设置里填入 DATABULL_API_KEY 后启用',
    },
    {
      id: 'fmp',
      label: 'FMP（美股 EOD 备源 / SPY）',
      available: fmp.available,
      hint: fmp.available ? '已启用；免费 250 次/天，402 时自动降级' : '在设置里填入 FMP_API_KEY 后启用',
    },
    {
      id: 'python-runtime',
      label: 'Python 3.11+ 运行时（侧车依赖）',
      available: probe['python-runtime'] ?? false,
      hint: `状态以 ${probePath['python-runtime']} 探测为准；未探测前显示不可得`,
    },
    {
      id: 'baostock',
      label: 'baostock（A 股 K 线备源）',
      available: probe.baostock ?? false,
      hint: `状态以 ${probePath.baostock} 探测为准；未探测前显示不可得`,
    },
    {
      id: 'alpha-vantage',
      label: 'Alpha Vantage（S2 Key，美股 EOD 备源）',
      available: alphaVantage.available,
      hint: alphaVantage.available ? '已启用；免费档 25 次/天，配额提示立即降级' : '在设置里填入 ALPHA_VANTAGE_API_KEY 后启用',
    },
    {
      id: 'twelvedata',
      label: 'Twelve Data（S2 Key，全球行情备源）',
      available: twelveData.available,
      hint: twelveData.available ? '已启用；免费档 8 次/分钟，status=error 立即降级' : '在设置里填入 TWELVEDATA_API_KEY 后启用',
    },
    {
      id: 'nasdaq-data-link',
      label: 'Nasdaq Data Link（另类数据集，登记）',
      available: false,
      hint: '多数数据集需 Key / 付费，能力已在「全景」登记，不静默供数',
    },
    {
      id: 'strategy-runner',
      label: '本地回测 / 绩效计算',
      available: true,
      hint: '已隔离安装 Backtrader / vectorbt / RQAlpha / vn.py / pyfolio / empyrical / freqtrade / OpenBB；研究工具，不作为行情源',
    },
    {
      id: 'cftc',
      label: 'CFTC 持仓报告（COT）',
      available: !!config.keys?.cftc,
      hint: config.keys?.cftc
        ? '已启用'
        : 'Socrata 匿名请求会 403；在 socrata.com 免费申请 app token 后设 CFTC_APP_TOKEN',
    },
    {
      id: 'futu',
      label: '富途 OpenD（实时逐笔 / 期权链）',
      available: probe.futu ?? false,
      hint: `状态以 ${probePath.futu} 探测为准；未探测前显示不可得`,
    },
    {
      id: 'data-sidecar',
      label: 'Python 数据侧车（AkShare / EDGAR / ccxt / 世行 / Yahoo / Trends）',
      available: probe['data-sidecar'] ?? false,
      hint: `状态以 ${probePath['data-sidecar']} 探测为准；未探测前显示不可得`,
    },
    {
      id: 'wbgapi',
      label: '世界银行 WDI（1600+ 指标，免 Key）',
      available: probe.wbgapi ?? false,
      hint: `状态以 ${probePath.wbgapi} 探测为准；未探测前显示不可得`,
    },
    {
      id: 'pytrends',
      label: 'Google Trends 搜索热度（免 Key）',
      available: probe.pytrends ?? false,
      hint: `状态以 ${probePath.pytrends} 探测为准；未探测前显示不可得`,
    },
    {
      id: 'yfinance',
      label: 'Yahoo Finance 侧车（免 Key，需代理）',
      available: probe.yfinance ?? false,
      hint: `状态以 ${probePath.yfinance} 探测为准；未探测前显示不可得`,
    },
    {
      id: 'wind',
      label: 'Wind Alice（研报 / 信用 / 配置结论）',
      available: probe.wind ?? false,
      hint: `状态以 ${probePath.wind} 探测为准；未探测前显示不可得`,
    },
  ]

  log(`[adapters] 序列 ${series.length} 条，快照 ${snapshots.length} 组，可选通道 ${optionalSeries.length} 条`)

  return { series, snapshots, capabilities, clients: { tushare, databull } }
}
