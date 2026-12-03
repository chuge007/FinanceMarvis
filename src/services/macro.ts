/**
 * 快讯服务（产业催化）。
 *
 * 纪律：只使用真实上游。ConvexTrade 公开 API 已 404 下线，原先依赖它的宏观指标
 * 导出函数无调用方，已整体删除；不再以本地 mock / 静态快照冒充真实数据。
 * 东财快讯仍走同域 /eastmoney-news 转发，取不到就返回空，不编造。
 */
import type { NewsItem } from '../types/macro';

// 东方财富快讯接口（经 Vite 代理 /eastmoney-news 转发达成同源，规避浏览器 CORS 拦截）。
// 实测必填参数：fastColumn + sortEnd(近端边界) + req_trace；返回结构 data.fastNewsList，字段 title/showTime。
const NEWS_FETCH_TIMEOUT = 8000;

// 东财快讯：走同域 /eastmoney-news 转发规避 CORS/WAF（dev 由 vite 代理，生产由 server/proxy.mjs 转发）。
// 海外直连部署且构建加 VITE_UPSTREAM=direct 时，改用绝对地址直连。
const NEWS_BASE = import.meta.env.VITE_UPSTREAM === 'direct' ? 'https://np-listapi.eastmoney.com' : '/eastmoney-news'

function buildNewsUrl(): string {
  const end = new Date(Date.now() - 60_000)
    .toISOString()
    .replace('T', ' ')
    .slice(0, 19); // 近端时间 yyyy-MM-dd HH:mm:ss
  const trace = Math.random().toString(36).slice(2, 12);
  return (
    `${NEWS_BASE}/comm/web/getFastNewsList` +
    `?client=web&biz=web_news_col&fastColumn=102&sortEnd=${encodeURIComponent(end)}` +
    `&pageSize=40&type=1&req_trace=${trace}`
  );
}

const TAG_KEYWORDS: [RegExp, NewsItem['tag']][] = [
  [/政策|监管|央行|国务院|证监会|发改委|降准|降息|新规|规定|会议|专项债|税/i, 'policy'],
  [/财报|业绩|营收|净利润|净利|利润|盈利|预增|预减|快报|季报|年报|分红/i, 'earn'],
  [/关税|制裁|冲突|战争|地缘|中东|俄乌|欧盟|特朗普|加征|出口管制|贸易/i, 'geo'],
];
const IMPACT_KEYWORDS = [
  'AI', '人工智能', '算力', '数据中心', '云计算', '半导体', '芯片', '光模块', '存储',
  '新能源', '光伏', '锂电', '电池', '储能', '风电', '新能源汽车', '汽车',
  '白酒', '食品饮料', '消费', '家电', '医药', '医疗', '创新药',
  '银行', '券商', '证券', '保险', '地产', '黄金', '有色', '煤炭', '石油', '原油',
  '机器人', '卫星', '航天', '军工', '游戏', '传媒', '低空经济', 'PCB', 'CPO',
].slice(0, 32);

function tagFromTitle(title: string): NewsItem['tag'] {
  for (const [re, tag] of TAG_KEYWORDS) {
    if (re.test(title)) return tag;
  }
  return 'macro';
}

function impactFromTitle(title: string): string {
  for (const kw of IMPACT_KEYWORDS) {
    if (title.includes(kw)) return `${kw} · 板块`;
  }
  return '宏观 · 综合';
}

function parseTime(raw?: string): string {
  if (!raw) return new Date().toLocaleTimeString('zh-CN', { hour12: false });
  const m = String(raw).match(/\d{2}:\d{2}/);
  return m ? m[0] : new Date().toLocaleTimeString('zh-CN', { hour12: false });
}

async function fetchEastmoneyNews(): Promise<NewsItem[]> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), NEWS_FETCH_TIMEOUT);
  try {
    const resp = await fetch(buildNewsUrl(), {
      signal: ctrl.signal,
      headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
    });
    const json = await resp.json();
    // 东财快讯结构：data.fastNewsList[]，字段 title / showTime（ISO 时间）。兼容多种层级。
    const list = json?.data?.fastNewsList ?? json?.data?.list ?? json?.list ?? [];
    if (!Array.isArray(list) || list.length === 0) return [];
    return list.slice(0, 14).flatMap((n: any, i: number): NewsItem[] => {
      const title = String(n?.title ?? n?.summary ?? '').trim();
      if (!title) return [];
      return [{
        id: `em-${Date.now()}-${i}`,
        time: parseTime(n?.showTime ?? n?.time),
        tag: tagFromTitle(title),
        content: title.slice(0, 64),
        impact: impactFromTitle(title),
        source: 'realtime' as const,
      }];
    });
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 实时产业催化快讯：CN 仅走东方财富实时快讯；US 暂无免 Key 实时源，返回空。
 * 上游不可得时返回空数组（调用方显示「缺」），不再用离线快照冒充实时数据。
 */
export async function fetchNewsFeed(market: 'CN' | 'US' = 'CN'): Promise<NewsItem[]> {
  if (market === 'US') return [];
  const realtime = await fetchEastmoneyNews();
  return realtime.length >= 8 ? realtime : [];
}
