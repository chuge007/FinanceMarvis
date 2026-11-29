// 自动生成，请勿手改。生成命令：node scripts/gen-financial-taxonomy.mjs
// 生成时间：2026-11-27T15:06:19.798Z
// 用途：按数据资产域分门别类列出 Github 项目能获取的金融数据；不承诺运行时已接入。
export type TaxonomyAccess = '免Key' | '需Key' | '需Python' | '需本机服务' | '目录登记';
export type TaxonomyRole = '主源' | '备源' | '聚合' | '抓取' | '外部手册' | '目录登记' | '工具';

export interface TaxonomyItem {
  name: string;
  detail: string;
  domain: string;
  access: TaxonomyAccess;
  role: TaxonomyRole;
}

export interface TaxonomyProject {
  id: string;
  label: string;
  group: string;
  domains: string[];
  access: TaxonomyAccess;
  role: TaxonomyRole;
  note: string;
  items: TaxonomyItem[];
}

export interface TaxonomyDomain {
  id: string;
  label: string;
  hint: string;
}

export const TAXONOMY_DOMAINS: TaxonomyDomain[] = [
  {
    "id": "market",
    "label": "行情与价格",
    "hint": "快照 / K 线 / 逐笔 / 期权行情"
  },
  {
    "id": "fundamental",
    "label": "基本面与财务",
    "hint": "三表 / 指标 / 估值 / 申报文件"
  },
  {
    "id": "macro",
    "label": "宏观与利率",
    "hint": "通胀就业 / 利率曲线 / 央行政策"
  },
  {
    "id": "flow",
    "label": "资金与持仓",
    "hint": "主力资金 / 两融 / 北向 / CO / 13F"
  },
  {
    "id": "sentiment",
    "label": "情绪与波动",
    "hint": "VIX / PCR / 热榜 / 搜索热度"
  },
  {
    "id": "sector",
    "label": "板块与结构",
    "hint": "行业榜 / 概念 / 轮动 / 指数成分"
  },
  {
    "id": "event",
    "label": "事件与日历",
    "hint": "财报 / IPO / 宏观日历 / 解禁"
  },
  {
    "id": "alternative",
    "label": "另类与加密",
    "hint": "加密行情 / 新闻 / 舆情 / 票房"
  },
  {
    "id": "tool",
    "label": "研究工具",
    "hint": "回测 / 组合 / 终端（仅登记，不供数）"
  }
];
export const TAXONOMY_PROJECTS: TaxonomyProject[] = [
  {
    "id": "a-stock-data",
    "label": "A股数据 Skill",
    "group": "中国市场",
    "domains": [
      "market",
      "fundamental",
      "flow",
      "macro",
      "sector",
      "event",
      "alternative"
    ],
    "access": "免Key",
    "role": "抓取",
    "note": "15 层架构 / 87 端点 / 34 数据源，仅问财语义检索需 Key",
    "items": [
      {
        "name": "行情与逐笔",
        "detail": "腾讯报价含 PE/PB/市值/换手；日/周/月复权与 1–60 分钟 K；全市场日线；当日逐笔",
        "domain": "market",
        "access": "免Key",
        "role": "抓取"
      },
      {
        "name": "打板与异动",
        "detail": "涨停/炸板/跌停/昨涨停四池、涨停原因与封板率、日内异动 12 条规则",
        "domain": "market",
        "access": "免Key",
        "role": "抓取"
      },
      {
        "name": "期货与大宗",
        "detail": "六所官方日行情、商品/股指期权 IV 与 Greek、会员持仓前 20、上金所现货",
        "domain": "market",
        "access": "免Key",
        "role": "抓取"
      },
      {
        "name": "ETF 期权",
        "detail": "50/300/科创50/500ETF 合约清单、T 型报价五档、Delta/Gamma/Vega/IV",
        "domain": "market",
        "access": "免Key",
        "role": "抓取"
      },
      {
        "name": "财务与估值",
        "detail": "三表、日频 PE/PB/PS/PCF 回溯 2016、季报 37 字段、申万行业变迁",
        "domain": "fundamental",
        "access": "免Key",
        "role": "抓取"
      },
      {
        "name": "研报与预期",
        "detail": "个股/行业研报、评级、三年 EPS、PDF、一致预期（问财需 Key）",
        "domain": "fundamental",
        "access": "需Key",
        "role": "抓取"
      },
      {
        "name": "资金面与筹码",
        "detail": "融资融券、大宗交易、股东户数、分红、120 日资金流、CYQ 筹码",
        "domain": "flow",
        "access": "免Key",
        "role": "抓取"
      },
      {
        "name": "北向与板块资金",
        "detail": "北向分钟级、行业/概念/地域 1/5/10 日资金流、主力分钟净流入",
        "domain": "flow",
        "access": "免Key",
        "role": "抓取"
      },
      {
        "name": "宏观与利率",
        "detail": "社融、PMI、国债/AAA 收益率曲线、回购定盘、LPR 全历史、宏观日历",
        "domain": "macro",
        "access": "免Key",
        "role": "抓取"
      },
      {
        "name": "舆情互动",
        "detail": "互动易、上证 e 互动、同花顺热榜、东财人气榜、概念热度",
        "domain": "sentiment",
        "access": "免Key",
        "role": "抓取"
      },
      {
        "name": "板块与指数",
        "detail": "个股所属全部板块与龙头、中证/国证成分权重、指数估值、交易日历",
        "domain": "sector",
        "access": "免Key",
        "role": "抓取"
      },
      {
        "name": "事件与可转债",
        "detail": "业绩预告、机构调研、增减持、回购、质押、新股日历；转股价/价值/溢价率",
        "domain": "event",
        "access": "免Key",
        "role": "抓取"
      },
      {
        "name": "新闻",
        "detail": "东财个股新闻、财联社电报、7×24 全球、华尔街见闻、新闻联播文字稿",
        "domain": "alternative",
        "access": "免Key",
        "role": "抓取"
      }
    ]
  },
  {
    "id": "akshare",
    "label": "AkShare",
    "group": "中国市场",
    "domains": [
      "market",
      "fundamental",
      "macro",
      "flow",
      "sentiment",
      "sector",
      "event",
      "alternative"
    ],
    "access": "需Python",
    "role": "备源",
    "note": "约 950 个接口 / 15 大类；公开网页爬虫合集，无 PIT 锚点，特色品类补字段",
    "items": [
      {
        "name": "股票行情",
        "detail": "A/港/美股历史与实时、分钟、逐笔、涨停池系列、竞价分时",
        "domain": "market",
        "access": "需Python",
        "role": "备源"
      },
      {
        "name": "期货期权",
        "detail": "六所日行情与持仓排名、仓单、展期收益、ETF/商品期权 Greeks 与隐波",
        "domain": "market",
        "access": "需Python",
        "role": "备源"
      },
      {
        "name": "财务与报表",
        "detail": "三表按季/年报/退市、业绩报表预告快报、港美股财报、估值",
        "domain": "fundamental",
        "access": "需Python",
        "role": "备源"
      },
      {
        "name": "资金与交易",
        "detail": "主力/行业/概念资金流、沪深港通、龙虎榜、两融、大宗、筹码、账户统计",
        "domain": "flow",
        "access": "需Python",
        "role": "备源"
      },
      {
        "name": "基金债券",
        "detail": "开放/ETF/LOF/REITs 净值、估值持仓评级、可转债、中债指数、回购",
        "domain": "fundamental",
        "access": "需Python",
        "role": "备源"
      },
      {
        "name": "宏观",
        "detail": "中国 GDP/CPI/PPI/PMI/社融/货币供应；美日德英等多国指标与宏观日历",
        "domain": "macro",
        "access": "需Python",
        "role": "备源"
      },
      {
        "name": "外汇利率与商品",
        "detail": "外汇、Shibor/LPR/互换、黄金生猪现货、碳排放与油价",
        "domain": "macro",
        "access": "需Python",
        "role": "备源"
      },
      {
        "name": "板块与热度",
        "detail": "东财/同花顺概念行业、人气榜、百度搜索热度、互动易",
        "domain": "sector",
        "access": "需Python",
        "role": "备源"
      },
      {
        "name": "指数",
        "detail": "A/港/美/全球指数、成分权重、申万指数、QVIX 波动率指数",
        "domain": "sector",
        "access": "需Python",
        "role": "备源"
      },
      {
        "name": "另类数据",
        "detail": "加密货币、空气质量、票房、人口迁移、财富榜、微博情绪、学术因子",
        "domain": "alternative",
        "access": "需Python",
        "role": "抓取"
      },
      {
        "name": "交易日历",
        "detail": "交易日历历史与查询",
        "domain": "event",
        "access": "需Python",
        "role": "备源"
      }
    ]
  },
  {
    "id": "tushare",
    "label": "Tushare Pro",
    "group": "中国市场",
    "domains": [
      "market",
      "fundamental",
      "macro",
      "flow",
      "event",
      "alternative"
    ],
    "access": "需Key",
    "role": "主源",
    "note": "财务字段带 ann_date 公告日锚点，是 PIT / 两融 / 龙虎榜主源；Pro 需 token 积分",
    "items": [
      {
        "name": "历史与实时行情",
        "detail": "历史/复权/实时/分笔、指数、通用 bar/tick",
        "domain": "market",
        "access": "需Key",
        "role": "主源"
      },
      {
        "name": "财务三表与指标",
        "detail": "三表、五类财务指标、基本面，带公告日期",
        "domain": "fundamental",
        "access": "需Key",
        "role": "主源"
      },
      {
        "name": "两融与龙虎榜",
        "detail": "沪深两融明细、龙虎榜五类席位",
        "domain": "flow",
        "access": "需Key",
        "role": "主源"
      },
      {
        "name": "沪深港通与股东",
        "detail": "资金流、股东、发行质押、高送转、基金持仓",
        "domain": "flow",
        "access": "需Key",
        "role": "备源"
      },
      {
        "name": "宏观",
        "detail": "GDP/CPI/PPI、利率准备金、货币供应、外汇储备",
        "domain": "macro",
        "access": "需Key",
        "role": "备源"
      },
      {
        "name": "事件与参考",
        "detail": "业绩预告、Shibor/LPR、IPO、退市暂停、交易日历",
        "domain": "event",
        "access": "需Key",
        "role": "备源"
      },
      {
        "name": "加密与票房",
        "detail": "火币/OKCoin 行情、电影票房、BDI、全球指数",
        "domain": "alternative",
        "access": "需Key",
        "role": "抓取"
      },
      {
        "name": "新闻公告",
        "detail": "最新新闻、公告正文、股吧热度",
        "domain": "alternative",
        "access": "需Key",
        "role": "抓取"
      }
    ]
  },
  {
    "id": "baostock",
    "label": "baostock",
    "group": "中国市场",
    "domains": [
      "market",
      "fundamental",
      "macro",
      "event"
    ],
    "access": "免Key",
    "role": "备源",
    "note": "匿名登录免费；K 线第二备源，财务无 PIT 锚点",
    "items": [
      {
        "name": "日/周/月 K",
        "detail": "17 字段含 PE/PB/PS/PCF/换手/ST，起点 2006",
        "domain": "market",
        "access": "免Key",
        "role": "备源"
      },
      {
        "name": "指数成分",
        "detail": "上证50/沪深300/中证500 成分",
        "domain": "sector",
        "access": "免Key",
        "role": "备源"
      },
      {
        "name": "财务指标",
        "detail": "盈利/营运/成长/偿债/现金流/杜邦、业绩预告快报、分红",
        "domain": "fundamental",
        "access": "免Key",
        "role": "备源"
      },
      {
        "name": "交易日历与证券信息",
        "detail": "交易日历、证券基本信息与行业",
        "domain": "event",
        "access": "免Key",
        "role": "备源"
      }
    ]
  },
  {
    "id": "adata",
    "label": "ADATA",
    "group": "中国市场",
    "domains": [
      "market",
      "fundamental",
      "flow",
      "sentiment",
      "sector"
    ],
    "access": "需Python",
    "role": "抓取",
    "note": "多源融合（同花顺/百度/东财/腾讯/新浪），免费；东财 push2 受限时合并进腾讯链",
    "items": [
      {
        "name": "行情",
        "detail": "日/周/月 K、分时、多股实时、五档、分笔、概念与指数行情",
        "domain": "market",
        "access": "需Python",
        "role": "抓取"
      },
      {
        "name": "基本信息与板块",
        "detail": "全 A 代码、股本、申万行业、同花顺/东财概念与成分、指数成分",
        "domain": "sector",
        "access": "需Python",
        "role": "抓取"
      },
      {
        "name": "核心财务指标",
        "detail": "东财核心指标（不提供三大报表）",
        "domain": "fundamental",
        "access": "需Python",
        "role": "抓取"
      },
      {
        "name": "资金流",
        "detail": "个股实时/日度资金流、全市场概念 1/5/10 日资金流",
        "domain": "flow",
        "access": "需Python",
        "role": "抓取"
      },
      {
        "name": "北向与两融",
        "detail": "北向当前/分时/历史、全市场两融余额、解禁列表",
        "domain": "flow",
        "access": "需Python",
        "role": "抓取"
      },
      {
        "name": "人气榜与龙虎榜",
        "detail": "东财/同花顺人气榜、热门概念、龙虎榜、扫雷避险",
        "domain": "sentiment",
        "access": "需Python",
        "role": "抓取"
      },
      {
        "name": "ETF 与可转债",
        "detail": "场内 ETF 日/分时/实时、可转债代码与实时行情",
        "domain": "market",
        "access": "需Python",
        "role": "抓取"
      }
    ]
  },
  {
    "id": "efinance",
    "label": "efinance",
    "group": "中国市场",
    "domains": [
      "market",
      "fundamental",
      "flow",
      "event"
    ],
    "access": "需Python",
    "role": "抓取",
    "note": "东财等公开源轻量封装，免费；同东财风险，限流建议 TickFlow",
    "items": [
      {
        "name": "股票行情",
        "detail": "日/周/月/分钟 K、全市场实时 18 字段、成交明细、指数成分",
        "domain": "market",
        "access": "需Python",
        "role": "抓取"
      },
      {
        "name": "业绩与股东",
        "detail": "全市场季度业绩 14 列、十大股东、股东户数、IPO、所属板块",
        "domain": "fundamental",
        "access": "需Python",
        "role": "抓取"
      },
      {
        "name": "资金流与龙虎榜",
        "detail": "日/分钟资金流、龙虎榜 16 字段",
        "domain": "flow",
        "access": "需Python",
        "role": "抓取"
      },
      {
        "name": "基金",
        "detail": "净值、公开持仓、经理、行业分布、PDF 报告",
        "domain": "fundamental",
        "access": "需Python",
        "role": "备源"
      },
      {
        "name": "可转债与期货",
        "detail": "可转债基础 12 列与行情、期货代码/实时/K 线",
        "domain": "market",
        "access": "需Python",
        "role": "备源"
      }
    ]
  },
  {
    "id": "pytdx",
    "label": "pytdx",
    "group": "中国市场",
    "domains": [
      "market",
      "fundamental",
      "sector",
      "flow"
    ],
    "access": "需本机服务",
    "role": "外部手册",
    "note": "通达信协议纯 Python 实现；需兼容行情服务器，机构勿用",
    "items": [
      {
        "name": "标准行情",
        "detail": "K 线、指数、实时报价、分时、逐笔、F10、除权、财务、板块",
        "domain": "market",
        "access": "需本机服务",
        "role": "外部手册"
      },
      {
        "name": "扩展行情",
        "detail": "外盘、期货、期权的行情/K 线/逐笔",
        "domain": "market",
        "access": "需本机服务",
        "role": "外部手册"
      },
      {
        "name": "离线文件",
        "detail": "日/分钟/扩展日线、股本变迁、历史专业财务、板块文件",
        "domain": "fundamental",
        "access": "需本机服务",
        "role": "外部手册"
      },
      {
        "name": "交易接口",
        "detail": "登录/查询/下单/撤单/还款",
        "domain": "flow",
        "access": "需本机服务",
        "role": "外部手册"
      }
    ]
  },
  {
    "id": "mootdx",
    "label": "mootdx",
    "group": "中国市场",
    "domains": [
      "market",
      "fundamental",
      "sector"
    ],
    "access": "需本机服务",
    "role": "外部手册",
    "note": "通达信数据读写；2026-09 起公开服务器行情命令失效，目前多用于财务与 F10",
    "items": [
      {
        "name": "在线行情",
        "detail": "实时报价、K 线、指数、逐笔、五档、F10、除权",
        "domain": "market",
        "access": "需本机服务",
        "role": "外部手册"
      },
      {
        "name": "本地数据",
        "detail": "日/分钟/分时、板块文件读取",
        "domain": "market",
        "access": "需本机服务",
        "role": "外部手册"
      },
      {
        "name": "财务文件",
        "detail": "通达信财务文件远程列表、下载与解析",
        "domain": "fundamental",
        "access": "需本机服务",
        "role": "外部手册"
      },
      {
        "name": "扩展市场",
        "detail": "期货、黄金、外盘合约行情",
        "domain": "market",
        "access": "需本机服务",
        "role": "外部手册"
      }
    ]
  },
  {
    "id": "akhub",
    "label": "AKHub",
    "group": "中国市场",
    "domains": [
      "tool"
    ],
    "access": "目录登记",
    "role": "工具",
    "note": "资源聚合清单，非数据 SDK；汇总工具/SDK/公开与商业数据源/框架/平台，逐条标注免费或付费",
    "items": [
      {
        "name": "开源工具目录",
        "detail": "AKShare/Tushare/Yfinance/CCXT/Nasdaq Data Link/ZVT 等",
        "domain": "tool",
        "access": "目录登记",
        "role": "工具"
      },
      {
        "name": "官方数据源目录",
        "detail": "统计局/央行/六所/巨潮/披露易/FRED/SEC EDGAR/世行/IMF/OECD",
        "domain": "tool",
        "access": "目录登记",
        "role": "工具"
      },
      {
        "name": "商业与量化平台",
        "detail": "CSMAR/CNRDS/RESSET/慧博；Wind/JQData/RQData/TQSDK/Futu；聚宽/米筐/优矿",
        "domain": "tool",
        "access": "目录登记",
        "role": "工具"
      }
    ]
  },
  {
    "id": "yfinance",
    "label": "yfinance",
    "group": "全球市场",
    "domains": [
      "market",
      "fundamental",
      "flow",
      "sentiment",
      "alternative"
    ],
    "access": "免Key",
    "role": "抓取",
    "note": "Yahoo 非官方公开接口，个人研究用；无 SLA、429 限流，合并进 Yahoo 直连",
    "items": [
      {
        "name": "价格与动作",
        "detail": "历史行情、分红、拆股、股本、info、多 ticker 下载",
        "domain": "market",
        "access": "免Key",
        "role": "抓取"
      },
      {
        "name": "财务报表",
        "detail": "三表含季度与 TTM、盈利与日期",
        "domain": "fundamental",
        "access": "免Key",
        "role": "抓取"
      },
      {
        "name": "分析师预期",
        "detail": "目标价、EPS/营收预期、修正、升降级、估值",
        "domain": "fundamental",
        "access": "免Key",
        "role": "抓取"
      },
      {
        "name": "持有人与 ESG",
        "detail": "机构/基金/内部人持股、可持续评分、SEC 申报、日历",
        "domain": "flow",
        "access": "免Key",
        "role": "抓取"
      },
      {
        "name": "期权与新闻",
        "detail": "期权到期链、新闻、搜索、筛选器、市场状态、板块行业排行、WebSocket",
        "domain": "sentiment",
        "access": "免Key",
        "role": "抓取"
      }
    ]
  },
  {
    "id": "yahooquery",
    "label": "yahooquery",
    "group": "全球市场",
    "domains": [
      "market",
      "fundamental",
      "flow",
      "sentiment"
    ],
    "access": "免Key",
    "role": "目录登记",
    "note": "Yahoo 另一非官方封装，字段更全但同源同限流；Premium 需订阅登录",
    "items": [
      {
        "name": "报价与历史",
        "detail": "报价、历史、日历事件、公司概况与关键统计",
        "domain": "market",
        "access": "免Key",
        "role": "目录登记"
      },
      {
        "name": "财务报表",
        "detail": "三表与全财务数据，含 p_ Premium 版",
        "domain": "fundamental",
        "access": "免Key",
        "role": "目录登记"
      },
      {
        "name": "盈利与预期",
        "detail": "盈利趋势、推荐、评级历史、估值测度、公司指引",
        "domain": "fundamental",
        "access": "免Key",
        "role": "目录登记"
      },
      {
        "name": "持仓与内部人",
        "detail": "机构/基金持仓、内部人交易、SEC 申报",
        "domain": "flow",
        "access": "免Key",
        "role": "目录登记"
      },
      {
        "name": "基金与 ESG",
        "detail": "基金持仓/行业/债券评级、ESG 评分、新闻、技术洞察、筛选器",
        "domain": "sentiment",
        "access": "免Key",
        "role": "目录登记"
      }
    ]
  },
  {
    "id": "alpha_vantage",
    "label": "Alpha Vantage",
    "group": "全球市场",
    "domains": [
      "market",
      "fundamental",
      "macro",
      "sentiment",
      "alternative"
    ],
    "access": "需Key",
    "role": "备源",
    "note": "免费 Key 限频；技术指标 82+ 个",
    "items": [
      {
        "name": "时间序列",
        "detail": "1–60 分钟/日/周/月含复权、实时报价、符号搜索、市场状态",
        "domain": "market",
        "access": "需Key",
        "role": "备源"
      },
      {
        "name": "技术指标",
        "detail": "SMA/EMA/MACD/RSI/BBANDS/ADX/OBV 等 82+ 指标",
        "domain": "sentiment",
        "access": "需Key",
        "role": "备源"
      },
      {
        "name": "基本面",
        "detail": "公司概况、分红拆股、三表、盈利",
        "domain": "fundamental",
        "access": "需Key",
        "role": "备源"
      },
      {
        "name": "外汇加密商品",
        "detail": "外汇汇率、加密货币、WTI/布伦特/天然气/铜/小麦等 11 种商品",
        "domain": "alternative",
        "access": "需Key",
        "role": "备源"
      },
      {
        "name": "经济指标",
        "detail": "GDP/CPI/通胀/非农/失业/国债收益率",
        "domain": "macro",
        "access": "需Key",
        "role": "备源"
      },
      {
        "name": "期权与新闻",
        "detail": "实时/历史期权、新闻情绪、涨跌榜",
        "domain": "market",
        "access": "需Key",
        "role": "备源"
      }
    ]
  },
  {
    "id": "finnhub-python",
    "label": "Finnhub",
    "group": "全球市场",
    "domains": [
      "market",
      "fundamental",
      "flow",
      "macro",
      "sentiment",
      "event",
      "alternative"
    ],
    "access": "需Key",
    "role": "备源",
    "note": "分层套餐，133 个公开方法；多端点为付费 Tier",
    "items": [
      {
        "name": "行情",
        "detail": "报价/K 线/tick/NBBO、符号查询、价格指标、历史市值",
        "domain": "market",
        "access": "需Key",
        "role": "备源"
      },
      {
        "name": "公司基本面",
        "detail": "概况/高管/ESG/财务三表/盈利与营收 EBITDA EPS 预期/电话会",
        "domain": "fundamental",
        "access": "需Key",
        "role": "备源"
      },
      {
        "name": "分析师",
        "detail": "评级趋势、目标价、升降级、期权链",
        "domain": "fundamental",
        "access": "需Key",
        "role": "备源"
      },
      {
        "name": "持仓与内部人",
        "detail": "机构/基金持仓、13F、内部人交易与情绪、国会交易",
        "domain": "flow",
        "access": "需Key",
        "role": "备源"
      },
      {
        "name": "另类数据",
        "detail": "社交情绪、投资主题、供应链、专利、签证、游说、FDA 日历、新闻",
        "domain": "sentiment",
        "access": "需Key",
        "role": "备源"
      },
      {
        "name": "ETF 基金债券",
        "detail": "ETF/共同基金资料与持仓、债券资料/价格/收益率曲线",
        "domain": "fundamental",
        "access": "需Key",
        "role": "备源"
      },
      {
        "name": "宏观与日历",
        "detail": "经济数据、经济/IPO/财报日历、市场状态与假期",
        "domain": "event",
        "access": "需Key",
        "role": "备源"
      },
      {
        "name": "加密外汇指数",
        "detail": "加密/外汇交易所与 K 线、指数成分",
        "domain": "alternative",
        "access": "需Key",
        "role": "备源"
      },
      {
        "name": "技术指标",
        "detail": "聚合指标、技术指标、形态识别、支撑阻力",
        "domain": "sentiment",
        "access": "需Key",
        "role": "备源"
      }
    ]
  },
  {
    "id": "fmpsdk",
    "label": "FMP SDK",
    "group": "全球市场",
    "domains": [
      "market",
      "fundamental",
      "flow",
      "macro",
      "sentiment",
      "event",
      "alternative"
    ],
    "access": "需Key",
    "role": "主源",
    "note": "约 240 端点 / 29 组；免费 250 请求/天，402/429 立即降级不重试；美股 EOD 备源",
    "items": [
      {
        "name": "行情",
        "detail": "实时/盘后/历史行情、批量报价、价格变动",
        "domain": "market",
        "access": "需Key",
        "role": "主源"
      },
      {
        "name": "财务报表",
        "detail": "三表 as-reported/TTM/增长/批量、财报日期与 Excel",
        "domain": "fundamental",
        "access": "需Key",
        "role": "备源"
      },
      {
        "name": "估值",
        "detail": "DCF、比率、关键指标、市值、风险溢价",
        "domain": "fundamental",
        "access": "需Key",
        "role": "备源"
      },
      {
        "name": "分析师与评级",
        "detail": "预期、评级共识、目标价、TipRanks、升降级",
        "domain": "fundamental",
        "access": "需Key",
        "role": "备源"
      },
      {
        "name": "持仓与合规",
        "detail": "内部人、机构持仓、SEC 申报、ESG、COT、流通股",
        "domain": "flow",
        "access": "需Key",
        "role": "备源"
      },
      {
        "name": "国会交易",
        "detail": "参众议院交易、净资产、持仓",
        "domain": "flow",
        "access": "需Key",
        "role": "备源"
      },
      {
        "name": "日历",
        "detail": "财报、股息、拆股、IPO、经济日历、交易所假期与时段",
        "domain": "event",
        "access": "需Key",
        "role": "备源"
      },
      {
        "name": "另类市场",
        "detail": "加密/外汇/商品/指数/ETF 列表与持仓、基金披露、新闻",
        "domain": "alternative",
        "access": "需Key",
        "role": "备源"
      },
      {
        "name": "宏观参考",
        "detail": "经济指标、国债利率、员工数、搜索、退市、行业分类、技术指标",
        "domain": "macro",
        "access": "需Key",
        "role": "备源"
      }
    ]
  },
  {
    "id": "polygon-api-client",
    "label": "Polygon / Massive",
    "group": "全球市场",
    "domains": [
      "market",
      "fundamental",
      "flow",
      "macro",
      "event",
      "alternative"
    ],
    "access": "需Key",
    "role": "备源",
    "note": "2025-10 更名 Massive；REST 由 18 个 mixin 组成，实时/全套需订阅",
    "items": [
      {
        "name": "逐笔与报价",
        "detail": "聚合 K 线、逐笔成交、最后报价、期权异常交易、实时汇率换算",
        "domain": "market",
        "access": "需Key",
        "role": "备源"
      },
      {
        "name": "快照与期权",
        "detail": "全市场快照、期权链快照、期权合约/持仓量/Greeks 分析",
        "domain": "market",
        "access": "需Key",
        "role": "备源"
      },
      {
        "name": "参考数据",
        "detail": "ticker 详情/新闻、拆分分红、做空数据、交易所",
        "domain": "fundamental",
        "access": "需Key",
        "role": "备源"
      },
      {
        "name": "SEC 文件",
        "detail": "风险因子、8-K/10-K 章节、13F、Form 3/4、内部人活动",
        "domain": "fundamental",
        "access": "需Key",
        "role": "备源"
      },
      {
        "name": "财报与宏观",
        "detail": "三表与比率、国债收益率、通胀、劳动力市场、 funding conditions",
        "domain": "macro",
        "access": "需Key",
        "role": "备源"
      },
      {
        "name": "Benzinga",
        "detail": "分析师洞察、共识评级、财报、指引、新闻、多空观点",
        "domain": "sentiment",
        "access": "需Key",
        "role": "备源"
      },
      {
        "name": "期货与 ETF",
        "detail": "期货聚合/合约/交易/交易日历、全球 ETF 分析/成分/资金流",
        "domain": "alternative",
        "access": "需Key",
        "role": "备源"
      },
      {
        "name": "技术指标与 WS",
        "detail": "SMA/EMA/RSI/MACD、WebSocket 实时逐笔/报价/聚合",
        "domain": "market",
        "access": "需Key",
        "role": "备源"
      }
    ]
  },
  {
    "id": "tiingo-python",
    "label": "Tiingo",
    "group": "全球市场",
    "domains": [
      "market",
      "fundamental",
      "sentiment",
      "alternative"
    ],
    "access": "需Key",
    "role": "备源",
    "note": "免费层部分数据 + 付费；含 IEX 实时 WebSocket",
    "items": [
      {
        "name": "EOD 价格",
        "detail": "股票/ETF/基金分钟至年度价格、元数据与列表",
        "domain": "market",
        "access": "需Key",
        "role": "备源"
      },
      {
        "name": "新闻",
        "detail": "按 ticker/标签/来源/日期的新闻与批量新闻",
        "domain": "sentiment",
        "access": "需Key",
        "role": "备源"
      },
      {
        "name": "基本面",
        "detail": "基本面定义、日度指标（市值等）、季度报表（SEC 原样）",
        "domain": "fundamental",
        "access": "需Key",
        "role": "备源"
      },
      {
        "name": "加密",
        "detail": "加密元数据、盘口、价格历史",
        "domain": "alternative",
        "access": "需Key",
        "role": "备源"
      },
      {
        "name": "实时流",
        "detail": "IEX 实时逐笔 WebSocket",
        "domain": "market",
        "access": "需Key",
        "role": "备源"
      }
    ]
  },
  {
    "id": "twelvedata-python",
    "label": "Twelve Data",
    "group": "全球市场",
    "domains": [
      "market",
      "fundamental",
      "sentiment",
      "event",
      "alternative"
    ],
    "access": "需Key",
    "role": "备源",
    "note": "覆盖全球股/外汇/加密/ETF/指数/基金/债券/商品；WebSocket 需 Pro+",
    "items": [
      {
        "name": "核心行情",
        "detail": "时间序列 JSON/CSV/Pandas、跨序列、报价、价格、EOD、汇率换算、涨跌榜",
        "domain": "market",
        "access": "需Key",
        "role": "备源"
      },
      {
        "name": "基本面",
        "detail": "资料/统计/高管、股息拆股、财报日历、三表、内部人、机构持仓、制裁",
        "domain": "fundamental",
        "access": "需Key",
        "role": "备源"
      },
      {
        "name": "分析师预期",
        "detail": "评级、EPS 修正/趋势、目标价、成长与营收预期",
        "domain": "fundamental",
        "access": "需Key",
        "role": "备源"
      },
      {
        "name": "ETF 与基金",
        "detail": "ETF/共同基金家族、类型、地区、持仓、表现、风险、摘要",
        "domain": "fundamental",
        "access": "需Key",
        "role": "备源"
      },
      {
        "name": "技术指标",
        "detail": "100+ 指标链式调用、期权到期与链、WebSocket",
        "domain": "sentiment",
        "access": "需Key",
        "role": "备源"
      },
      {
        "name": "日历",
        "detail": "股息/拆股/财报/IPO 日历",
        "domain": "event",
        "access": "需Key",
        "role": "备源"
      }
    ]
  },
  {
    "id": "simfin",
    "label": "SimFin",
    "group": "全球市场",
    "domains": [
      "market",
      "fundamental",
      "sentiment"
    ],
    "access": "需Key",
    "role": "备源",
    "note": "免费 Key；市场含 us/de 及银行保险变体；标准化财务报表",
    "items": [
      {
        "name": "股价",
        "detail": "日度股价、公司/行业/市场信息",
        "domain": "market",
        "access": "需Key",
        "role": "备源"
      },
      {
        "name": "财务报表",
        "detail": "三表年度/季度/TTM，银行与保险变体",
        "domain": "fundamental",
        "access": "需Key",
        "role": "备源"
      },
      {
        "name": "衍生指标",
        "detail": "EBITDA、自由现金流、价格/交易量/财务/成长/估值信号",
        "domain": "sentiment",
        "access": "需Key",
        "role": "备源"
      }
    ]
  },
  {
    "id": "pandas-datareader",
    "label": "pandas-datareader",
    "group": "全球市场",
    "domains": [
      "macro",
      "sentiment"
    ],
    "access": "免Key",
    "role": "目录登记",
    "note": "Yahoo 源已移除；FRED 需免费 Key；Fama-French 等仍可用，合并进 /fred 直连",
    "items": [
      {
        "name": "FRED 序列",
        "detail": "美国宏观海量序列（需免费 Key）",
        "domain": "macro",
        "access": "需Key",
        "role": "目录登记"
      },
      {
        "name": "Fama-French 因子",
        "detail": "日/周/月因子与组合数据集",
        "domain": "sentiment",
        "access": "免Key",
        "role": "目录登记"
      },
      {
        "name": "国际宏观",
        "detail": "加拿大央行、OECD、Eurostat、ECONDB、世界银行",
        "domain": "macro",
        "access": "免Key",
        "role": "目录登记"
      },
      {
        "name": "宏发现",
        "detail": "Eurostat/OECD 客户端、数据集检索与描述",
        "domain": "macro",
        "access": "免Key",
        "role": "目录登记"
      }
    ]
  },
  {
    "id": "data-link-python",
    "label": "Nasdaq Data Link",
    "group": "全球市场",
    "domains": [
      "market",
      "fundamental",
      "macro",
      "alternative"
    ],
    "access": "需Key",
    "role": "外部手册",
    "note": "无 Key 仅样本；平台上千数据库（ZACKS/NSE/WHO/UN 等），多数需付费",
    "items": [
      {
        "name": "时间序列数据集",
        "detail": "get() 取数、时点数据、批量下载、导出",
        "domain": "market",
        "access": "需Key",
        "role": "外部手册"
      },
      {
        "name": "数据表",
        "detail": "get_table() 取数、Database/Dataset/Datatable 对象与元数据",
        "domain": "fundamental",
        "access": "需Key",
        "role": "外部手册"
      },
      {
        "name": "另类数据",
        "detail": "ZACKS 基本面、NSE、WHO、UN 等数据库",
        "domain": "alternative",
        "access": "需Key",
        "role": "外部手册"
      }
    ]
  },
  {
    "id": "global-stock-data",
    "label": "Global Stock Data",
    "group": "全球市场",
    "domains": [
      "market",
      "fundamental",
      "flow",
      "macro",
      "sentiment",
      "event",
      "alternative"
    ],
    "access": "免Key",
    "role": "主源",
    "note": "17 层 / 50+ 端点 / 18 源；官方源优先，美股深度与全球宏观重点新增",
    "items": [
      {
        "name": "多源行情",
        "detail": "新浪/腾讯/东财实时报价与 K 线，回溯 1984，标普 500 自 1927",
        "domain": "market",
        "access": "免Key",
        "role": "主源"
      },
      {
        "name": "基本面",
        "detail": "东财三表与 GMAININDICATOR、Yahoo 23 模块、SEC XBRL 503 个 GAAP 指标",
        "domain": "fundamental",
        "access": "免Key",
        "role": "主源"
      },
      {
        "name": "期权与波动率",
        "detail": "CBOE 全链、IV/Greeks、0DTE、异常资金流；VIX 全系列与期限结构",
        "domain": "sentiment",
        "access": "免Key",
        "role": "主源"
      },
      {
        "name": "卖空数据",
        "detail": "FINRA Reg SHO 全市场日度卖空量与每月空头头寸",
        "domain": "flow",
        "access": "免Key",
        "role": "备源"
      },
      {
        "name": "SEC 申报",
        "detail": "当日 filing 流、全文检索、Form 4 内部人、13F 机构持仓、frames 筛选器",
        "domain": "fundamental",
        "access": "免Key",
        "role": "主源"
      },
      {
        "name": "宏观与日历",
        "detail": "美债曲线、CFTC COT、Nasdaq 财报日历、BLS 一次 23 项指标",
        "domain": "macro",
        "access": "免Key",
        "role": "主源"
      },
      {
        "name": "全球利率外汇",
        "detail": "BIS 48 央行政策利率、ECB 参考汇率与收益率曲线、NY Fed SOFR/EFFR、Fed H.10/H.6、美债拍卖",
        "domain": "macro",
        "access": "免Key",
        "role": "主源"
      },
      {
        "name": "台湾与能源",
        "detail": "TWSE/TPEx 官方 OpenAPI 报价/估值/月营收；EIA 库存与 WTI/Brent/Henry Hub",
        "domain": "alternative",
        "access": "免Key",
        "role": "主源"
      },
      {
        "name": "事件与工具",
        "detail": "经济日历、中英文搜索、全市场列表、ticker↔CIK 映射",
        "domain": "event",
        "access": "免Key",
        "role": "主源"
      }
    ]
  },
  {
    "id": "edgartools",
    "label": "edgartools",
    "group": "SEC 披露",
    "domains": [
      "fundamental",
      "flow",
      "event"
    ],
    "access": "免Key",
    "role": "主源",
    "note": "SEC 官方一手；需 User-Agent 标识；提供 MCP 与 Agent Skill",
    "items": [
      {
        "name": "XBRL 财务",
        "detail": "标准化三表跨公司对齐、离散季度与 TTM、DataFrame 输出",
        "domain": "fundamental",
        "access": "免Key",
        "role": "主源"
      },
      {
        "name": "全文检索",
        "detail": "2001 年以来申报正文，按表单/Item/日期过滤",
        "domain": "fundamental",
        "access": "免Key",
        "role": "主源"
      },
      {
        "name": "章节文本",
        "detail": "10-K/10-Q 任意 Item 文本与整篇 markdown（供 RAG）",
        "domain": "fundamental",
        "access": "免Key",
        "role": "主源"
      },
      {
        "name": "表单对象",
        "detail": "13F 持仓、Form 4 内部人、N-PORT 基金组合、8-K items 与 EX-99.1",
        "domain": "flow",
        "access": "免Key",
        "role": "主源"
      },
      {
        "name": "申报检索",
        "detail": "按年/季/表单检索、实时 filing 流、通用标识解析",
        "domain": "event",
        "access": "免Key",
        "role": "主源"
      }
    ]
  },
  {
    "id": "sec-edgar-downloader",
    "label": "SEC EDGAR Downloader",
    "group": "SEC 披露",
    "domains": [
      "fundamental",
      "event"
    ],
    "access": "免Key",
    "role": "备源",
    "note": "350+ 表格原始文件批量下载；需声明 User-Agent，遵守 10 req/s",
    "items": [
      {
        "name": "申报文件下载",
        "detail": "按代码/CIK 下载 10-K/10-Q/8-K/13F/DEF 14A/S-1/N-PORT 等 350+ 种",
        "domain": "fundamental",
        "access": "免Key",
        "role": "备源"
      },
      {
        "name": "过滤条件",
        "detail": "after/before 日期、limit 最近 N 份、含修订、下载详情",
        "domain": "event",
        "access": "免Key",
        "role": "备源"
      }
    ]
  },
  {
    "id": "fredapi",
    "label": "fredapi",
    "group": "宏观/另类",
    "domains": [
      "macro"
    ],
    "access": "需Key",
    "role": "主源",
    "note": "需免费 FRED Key；项目已直连 FRED CSV，不装库",
    "items": [
      {
        "name": "FRED 序列",
        "detail": "美国为主含国际宏观序列，返回 pandas Series/DataFrame",
        "domain": "macro",
        "access": "需Key",
        "role": "主源"
      },
      {
        "name": "点时修订",
        "detail": "ALFRED 首次发布/最新/指定日期/全部版本/vintage dates",
        "domain": "macro",
        "access": "需Key",
        "role": "主源"
      },
      {
        "name": "检索与元数据",
        "detail": "按文本/发布/分类检索，标题单位频率 notes 起止日期季调",
        "domain": "macro",
        "access": "需Key",
        "role": "主源"
      }
    ]
  },
  {
    "id": "wbgapi",
    "label": "wbgapi",
    "group": "宏观/另类",
    "domains": [
      "macro"
    ],
    "access": "免Key",
    "role": "主源",
    "note": "世界银行公开 API，无需 Key；60+ 数据库",
    "items": [
      {
        "name": "世界银行指标",
        "detail": "WDI/营商/治理/国际债务等 60+ 数据库的指标与国家元数据",
        "domain": "macro",
        "access": "免Key",
        "role": "主源"
      },
      {
        "name": "取数",
        "detail": "data.fetch / DataFrame，支持 all/区间/mrv/版本维度",
        "domain": "macro",
        "access": "免Key",
        "role": "主源"
      },
      {
        "name": "元数据与检索",
        "detail": "series/economy/region/income/lending/topic、脚注与搜索",
        "domain": "macro",
        "access": "免Key",
        "role": "主源"
      }
    ]
  },
  {
    "id": "pysdmx",
    "label": "pysdmx",
    "group": "宏观/另类",
    "domains": [
      "macro"
    ],
    "access": "免Key",
    "role": "主源",
    "note": "SDMX 通用统计工具箱；对接 ECB/Eurostat/BIS/IMF/OECD 公共 REST 服务",
    "items": [
      {
        "name": "SDMX 元数据",
        "detail": "DSD/代码表/概念/层次/元数据模型，JSON/YAML/MessagePack 序列化",
        "domain": "macro",
        "access": "免Key",
        "role": "主源"
      },
      {
        "name": "消息读写",
        "detail": "SDMX-CSV/JSON/ML 读写与 to_pandas",
        "domain": "macro",
        "access": "免Key",
        "role": "主源"
      },
      {
        "name": "API 客户端",
        "detail": "机构/数据流/结构发现、数据获取与提交管理",
        "domain": "macro",
        "access": "免Key",
        "role": "主源"
      }
    ]
  },
  {
    "id": "pytrends",
    "label": "pytrends",
    "group": "宏观/另类",
    "domains": [
      "sentiment",
      "alternative"
    ],
    "access": "免Key",
    "role": "抓取",
    "note": "Google Trends 非官方 API；约 1400 次连续请求触限，建议 60s sleep",
    "items": [
      {
        "name": "搜索热度",
        "detail": "历史指数、多时段、小时级历史",
        "domain": "sentiment",
        "access": "免Key",
        "role": "抓取"
      },
      {
        "name": "地区热度",
        "detail": "按国家/州/城市/DMA 的搜索热度与 ISO 码",
        "domain": "sentiment",
        "access": "免Key",
        "role": "抓取"
      },
      {
        "name": "相关查询",
        "detail": "相关主题/查询、关键词建议、类别表",
        "domain": "sentiment",
        "access": "免Key",
        "role": "抓取"
      },
      {
        "name": "实时趋势",
        "detail": "实时热门搜索、年度排行榜、gprop 限定新闻/图片/YouTube",
        "domain": "alternative",
        "access": "免Key",
        "role": "抓取"
      }
    ]
  },
  {
    "id": "FinNews",
    "label": "FinNews",
    "group": "资讯与另类",
    "domains": [
      "alternative",
      "sentiment"
    ],
    "access": "免Key",
    "role": "抓取",
    "note": "14 类 RSS 源聚合，可按主题或股票代码订阅",
    "items": [
      {
        "name": "财经新闻",
        "detail": "CNBC/Seeking Alpha/Investing/WSJ/Yahoo/FT/Fortune/MarketWatch/Zacks/Nasdaq/Reddit/CNN/Reuters",
        "domain": "alternative",
        "access": "免Key",
        "role": "抓取"
      },
      {
        "name": "条目字段",
        "detail": "标题、链接、摘要、发布时间、标签、作者、主题，导出 DataFrame/SQLite/JSON",
        "domain": "alternative",
        "access": "免Key",
        "role": "抓取"
      },
      {
        "name": "订阅",
        "detail": "按主题或 `$AAPL` 代码订阅，Reddit 子版块，历史累积",
        "domain": "sentiment",
        "access": "免Key",
        "role": "抓取"
      }
    ]
  },
  {
    "id": "realtime-newsapi",
    "label": "Realtime NewsAPI",
    "group": "资讯与另类",
    "domains": [
      "alternative",
      "sentiment"
    ],
    "access": "目录登记",
    "role": "聚合",
    "note": "1 万+ 新闻源实时推送与历史查询，多语言客户端",
    "items": [
      {
        "name": "实时新闻流",
        "detail": "WebSocket/socket.io 推送新文章，含关联股票代码",
        "domain": "alternative",
        "access": "目录登记",
        "role": "聚合"
      },
      {
        "name": "历史查询",
        "detail": "按标题/描述/代码组合检索文章",
        "domain": "alternative",
        "access": "目录登记",
        "role": "聚合"
      }
    ]
  },
  {
    "id": "stock-market-scraper",
    "label": "Stock Market Scraper",
    "group": "资讯与另类",
    "domains": [
      "market",
      "fundamental",
      "alternative"
    ],
    "access": "免Key",
    "role": "抓取",
    "note": "Yahoo 全量批量抓取，10.6 万 ticker 清单",
    "items": [
      {
        "name": "历史行情",
        "detail": "OHLCV 与复权价，3mo/1d/5m/1m，含盘前盘后与分红拆股",
        "domain": "market",
        "access": "免Key",
        "role": "抓取"
      },
      {
        "name": "基本面 27 模块",
        "detail": "三表/ESG/估值/盈利趋势/机构与内部人持股/SEC 申报",
        "domain": "fundamental",
        "access": "免Key",
        "role": "抓取"
      },
      {
        "name": "期权链与清单",
        "detail": "当前及指定到期的期权链、全球 ticker 清单、打包基本面数据",
        "domain": "alternative",
        "access": "免Key",
        "role": "抓取"
      }
    ]
  },
  {
    "id": "automated-market-report",
    "label": "Automated Market Report",
    "group": "资讯与另类",
    "domains": [
      "market",
      "macro",
      "sentiment",
      "alternative"
    ],
    "access": "需Key",
    "role": "工具",
    "note": "多源聚合生成 PDF 日报；美债收益率需 FRED Key",
    "items": [
      {
        "name": "市场表格",
        "detail": "全球指数、FICC 货币商品、GICS 行业 ETF、涨跌榜",
        "domain": "market",
        "access": "免Key",
        "role": "工具"
      },
      {
        "name": "美债与日历",
        "detail": "美债收益率曲线（FRED Key）、当日重要经济事件",
        "domain": "macro",
        "access": "需Key",
        "role": "工具"
      },
      {
        "name": "新闻标题",
        "detail": "Reuters 与 FT 标题，自动缩短 URL",
        "domain": "alternative",
        "access": "免Key",
        "role": "工具"
      }
    ]
  },
  {
    "id": "awesome-financial-data-apis",
    "label": "Awesome Financial Data APIs",
    "group": "资源目录",
    "domains": [
      "tool"
    ],
    "access": "目录登记",
    "role": "工具",
    "note": "API 策展清单，2026-04 验证状态；本身不直接获取数据",
    "items": [
      {
        "name": "市场与基本面 API",
        "detail": "Alpha Vantage/Polygon/Tiingo/yfinance/Stooq；SEC XBRL/SimFin/Macrotrends/Nasdaq Data Link",
        "domain": "tool",
        "access": "目录登记",
        "role": "工具"
      },
      {
        "name": "宏观与衍生品 API",
        "detail": "FRED/BLS/World Bank/Census；CBOE/Polygon Options/yfinance 期权链",
        "domain": "tool",
        "access": "目录登记",
        "role": "工具"
      },
      {
        "name": "另类与客户端",
        "detail": "NewsAPI/Reddit/Google Trends；yfinance/fredapi/alpha_vantage/openbb 等客户端",
        "domain": "tool",
        "access": "目录登记",
        "role": "工具"
      },
      {
        "name": "数据质量配方",
        "detail": "复权缺口、幸存者偏差、PIT vs as-reported、多源 fallback、速查表",
        "domain": "tool",
        "access": "目录登记",
        "role": "工具"
      }
    ]
  },
  {
    "id": "awesome-quant",
    "label": "Awesome Quant",
    "group": "资源目录",
    "domains": [
      "tool"
    ],
    "access": "目录登记",
    "role": "工具",
    "note": "量化资源全景清单（20 章），本身不提供数据接口",
    "items": [
      {
        "name": "市场数据源目录",
        "detail": "OpenBB/yfinance/akshare/tushare/investpy/各国官方源/SEC 系/加密",
        "domain": "tool",
        "access": "目录登记",
        "role": "工具"
      },
      {
        "name": "情绪与另类目录",
        "detail": "WSB API/AlphaAI/Social Stock Sentiment/StockKit",
        "domain": "tool",
        "access": "目录登记",
        "role": "工具"
      },
      {
        "name": "预测市场与日历",
        "detail": "Polymarket/Kalshi；exchange_calendars/pandas_market_calendars",
        "domain": "tool",
        "access": "目录登记",
        "role": "工具"
      },
      {
        "name": "商业服务目录",
        "detail": "新闻稿/SEC 事件/财报电话会/FX 情绪/Nasdaq Data Link/SaxoOpenAPI",
        "domain": "tool",
        "access": "目录登记",
        "role": "工具"
      }
    ]
  },
  {
    "id": "ccxt",
    "label": "CCXT",
    "group": "加密货币",
    "domains": [
      "market",
      "alternative"
    ],
    "access": "免Key",
    "role": "主源",
    "note": "105 家加密交易所 + 9 家预测市场；公共行情免 Key，为加密行情主源",
    "items": [
      {
        "name": "市场与报价",
        "detail": "fetchMarkets/fetchTicker(s) 统一 REST 与 WebSocket",
        "domain": "market",
        "access": "免Key",
        "role": "主源"
      },
      {
        "name": "K 线与订单簿",
        "detail": "fetchOHLCV、fetchOrderBook、fetchTrades（含 WS 版）",
        "domain": "market",
        "access": "免Key",
        "role": "主源"
      },
      {
        "name": "衍生数据",
        "detail": "资金费率与历史、持仓量、未平仓量历史",
        "domain": "alternative",
        "access": "免Key",
        "role": "主源"
      },
      {
        "name": "交易所覆盖",
        "detail": "Binance/Bybit/OKX/Kraken/Bitget/Gate/HTX/Hyperliquid 等 105 家 + 9 家预测市场",
        "domain": "alternative",
        "access": "免Key",
        "role": "主源"
      }
    ]
  },
  {
    "id": "freqtrade",
    "label": "freqtrade",
    "group": "加密货币",
    "domains": [
      "market",
      "tool"
    ],
    "access": "免Key",
    "role": "工具",
    "note": "加密交易机器人；官方 11 现货 + 7 期货所，兼容全部 ccxt；仅登记不接实盘",
    "items": [
      {
        "name": "加密行情",
        "detail": "OHLCV K 线、逐笔成交、订单簿；download-data 等数据命令",
        "domain": "market",
        "access": "免Key",
        "role": "工具"
      },
      {
        "name": "交易所",
        "detail": "Binance/Bybit/OKX/Kraken/Bitget/Gate/HTX/Hyperliquid 等，社区 KuCoin/Bitvavo",
        "domain": "market",
        "access": "免Key",
        "role": "工具"
      },
      {
        "name": "分析能力",
        "detail": "回测、hyperopt、FreqAI、收益归因（仅登记）",
        "domain": "tool",
        "access": "免Key",
        "role": "工具"
      }
    ]
  },
  {
    "id": "backtrader",
    "label": "Backtrader",
    "group": "工具框架",
    "domains": [
      "market",
      "tool"
    ],
    "access": "免Key",
    "role": "工具",
    "note": "事件驱动回测，已停止维护；9 类 Feed，只登记不接入",
    "items": [
      {
        "name": "行情 Feed",
        "detail": "Yahoo、Quandl、IB、Oanda、Visual Chart、CSV/MT4/Sierra、Pandas、Blaze、InfluxDB",
        "domain": "market",
        "access": "免Key",
        "role": "工具"
      },
      {
        "name": "分析能力",
        "detail": "122 个指标、TA-Lib、Sharpe/SQN 分析、佣金滑点撮合",
        "domain": "tool",
        "access": "免Key",
        "role": "工具"
      }
    ]
  },
  {
    "id": "vectorbt",
    "label": "vectorbt",
    "group": "工具框架",
    "domains": [
      "market",
      "tool"
    ],
    "access": "免Key",
    "role": "工具",
    "note": "向量化回测；内置 6 个 Data 类，合成/GBM 数据非真实行情",
    "items": [
      {
        "name": "OHLCV 下载",
        "detail": "YFData(yfinance)、BinanceData、CCXTData、AlpacaData",
        "domain": "market",
        "access": "免Key",
        "role": "工具"
      },
      {
        "name": "合成数据",
        "detail": "SyntheticData、GBMData（几何布朗运动，非真实行情）",
        "domain": "market",
        "access": "免Key",
        "role": "工具"
      },
      {
        "name": "分析能力",
        "detail": "向量化回测、TA-Lib/Pandas TA、QuantStats 组合分析",
        "domain": "tool",
        "access": "免Key",
        "role": "工具"
      }
    ]
  },
  {
    "id": "rqalpha",
    "label": "RQAlpha",
    "group": "工具框架",
    "domains": [
      "market",
      "fundamental",
      "macro",
      "tool"
    ],
    "access": "需Key",
    "role": "工具",
    "note": "RQData 为商业数据需授权；bundle 每月更新本地 HDF5，起点 2005",
    "items": [
      {
        "name": "A股全品类",
        "detail": "A股/指数/基金/期货/期权/债券合约与行情、实时",
        "domain": "market",
        "access": "需Key",
        "role": "工具"
      },
      {
        "name": "财务与 PIT",
        "detail": "上市以来全部财务数据，含 Point-in-Time",
        "domain": "fundamental",
        "access": "需Key",
        "role": "工具"
      },
      {
        "name": "因子与宏观",
        "detail": "行业/板块/概念、风格因子暴露与收益协方差、准备金率与货币供应",
        "domain": "macro",
        "access": "需Key",
        "role": "工具"
      },
      {
        "name": "另类",
        "detail": "天猫/淘宝/京东电商数据、雪球与股吧舆情",
        "domain": "alternative",
        "access": "需Key",
        "role": "工具"
      }
    ]
  },
  {
    "id": "vnpy",
    "label": "VeighNa",
    "group": "工具框架",
    "domains": [
      "market",
      "tool"
    ],
    "access": "需本机服务",
    "role": "工具",
    "note": "16 国内 + 3 海外网关、9 个 datafeed；只登记不接实盘",
    "items": [
      {
        "name": "国内品种",
        "detail": "期货、期权、ETF 期权、A股、黄金 TD、资管期货实时 Tick 与 K 线",
        "domain": "market",
        "access": "需本机服务",
        "role": "工具"
      },
      {
        "name": "海外品种",
        "detail": "全球证券、期货、期权、外汇（IB/Esunny TAP/Direct Futures）",
        "domain": "market",
        "access": "需本机服务",
        "role": "工具"
      },
      {
        "name": "数据服务",
        "detail": "XtQuant/RQData/MultiCharts/TuShare/Wind/iFinD/TQSDK/GoldMiner/Polygon",
        "domain": "market",
        "access": "需本机服务",
        "role": "工具"
      },
      {
        "name": "分析能力",
        "detail": "CTA 回测、组合策略、期权定价与隐波曲面、多因子 ML（仅登记）",
        "domain": "tool",
        "access": "需本机服务",
        "role": "工具"
      }
    ]
  },
  {
    "id": "pyfolio",
    "label": "pyfolio",
    "group": "工具框架",
    "domains": [
      "tool"
    ],
    "access": "免Key",
    "role": "工具",
    "note": "纯绩效分析库，无数据抓取能力；输入用户提供的收益序列",
    "items": [
      {
        "name": "绩效归因",
        "detail": "tear sheet 收益/回撤/风险归因，与 Zipline 配合",
        "domain": "tool",
        "access": "免Key",
        "role": "工具"
      }
    ]
  },
  {
    "id": "empyrical",
    "label": "empyrical",
    "group": "工具框架",
    "domains": [
      "tool"
    ],
    "access": "免Key",
    "role": "工具",
    "note": "纯风险指标库；原 Yahoo/Fama-French 读取已全部弃用",
    "items": [
      {
        "name": "风险指标",
        "detail": "max_drawdown、alpha_beta、capture、rolling 指标",
        "domain": "tool",
        "access": "免Key",
        "role": "工具"
      }
    ]
  },
  {
    "id": "FinanceToolkit",
    "label": "FinanceToolkit",
    "group": "工具框架",
    "domains": [
      "market",
      "fundamental",
      "macro",
      "sentiment",
      "tool"
    ],
    "access": "需Key",
    "role": "聚合",
    "note": "FMP 主源 + Yahoo 备 + FRED/OECD/SEC/FINRA；1100+ 方法；免费 250 请求/天、5 年、仅美股",
    "items": [
      {
        "name": "历史行情",
        "detail": "日/周/月/季/年 OHLCV 与收益率、基准",
        "domain": "market",
        "access": "需Key",
        "role": "聚合"
      },
      {
        "name": "基本面",
        "detail": "三表、statistics、130+ 比率、DuPont 分析",
        "domain": "fundamental",
        "access": "需Key",
        "role": "聚合"
      },
      {
        "name": "技术指标",
        "detail": "150+ 指标与 62 种 K 线形态",
        "domain": "sentiment",
        "access": "需Key",
        "role": "聚合"
      },
      {
        "name": "期权",
        "detail": "实时链、PCR、max pain、dealer gamma、隐波偏斜与期限结构、希腊值",
        "domain": "sentiment",
        "access": "需Key",
        "role": "聚合"
      },
      {
        "name": "宏观与固收",
        "detail": "60+ 国家 100+ 宏观指标；国债曲线、央行利率、互换/FRA/TIPS/期货基差",
        "domain": "macro",
        "access": "需Key",
        "role": "聚合"
      },
      {
        "name": "内置数据",
        "detail": "报表科目标准化 CSV 与示例组合（随仓库附带）",
        "domain": "tool",
        "access": "需Key",
        "role": "聚合"
      }
    ]
  },
  {
    "id": "OpenBB",
    "label": "OpenBB",
    "group": "综合终端",
    "domains": [
      "market",
      "fundamental",
      "macro",
      "flow",
      "sentiment",
      "event",
      "alternative",
      "tool"
    ],
    "access": "目录登记",
    "role": "聚合",
    "note": "17 个 provider + 13 个 extension + 500+ RSS；聚合层不随仓库分发行情，公司 2026 关停转非营利维护",
    "items": [
      {
        "name": "股票与 ETF",
        "detail": "价格、基本面、预期、期权、持仓、卖空、暗池、日历、发现、比较",
        "domain": "market",
        "access": "目录登记",
        "role": "聚合"
      },
      {
        "name": "加密与衍生品",
        "detail": "Deribit 期权/期货/永续/现货全公开数据（免 Key）",
        "domain": "alternative",
        "access": "免Key",
        "role": "聚合"
      },
      {
        "name": "固收与宏观",
        "detail": "政府债、央行利率、全球宏观、商品、外汇、指数",
        "domain": "macro",
        "access": "目录登记",
        "role": "聚合"
      },
      {
        "name": "SEC 与 CFTC",
        "detail": "EDGAR 全文/13F/NPORT（免 Key）；COT 全历史与 DTCC 互换",
        "domain": "fundamental",
        "access": "免Key",
        "role": "聚合"
      },
      {
        "name": "官方 provider",
        "detail": "FRED/BLS/CBOE/ECB/EIA/Fama-French/Fed/FINRA/政府数据/IMF/JODI/OECD/TMX/Nasdaq",
        "domain": "macro",
        "access": "免Key",
        "role": "聚合"
      },
      {
        "name": "新闻",
        "detail": "500+ RSS 源：Benzinga/GlobeNewswire/PR Newswire/Axios/Yahoo/Fortune/BBC/Google News",
        "domain": "sentiment",
        "access": "免Key",
        "role": "聚合"
      },
      {
        "name": "量化与计量",
        "detail": "正态性/单位根检验、CAPM、多因子归因、技术分析与计量经济",
        "domain": "tool",
        "access": "目录登记",
        "role": "聚合"
      }
    ]
  },
  {
    "id": "FinceptTerminal",
    "label": "FinceptTerminal",
    "group": "综合终端",
    "domains": [
      "market",
      "fundamental",
      "macro",
      "flow",
      "sentiment",
      "event",
      "alternative",
      "tool"
    ],
    "access": "目录登记",
    "role": "聚合",
    "note": "100+ 连接器（目录 489 KB）；终端不自带不转售行情，用户自带账号与 Key",
    "items": [
      {
        "name": "市场数据",
        "detail": "Yahoo/Alpha Vantage/Nasdaq/FMP/Trading Economics/CoinGecko/CBOE/CFTC",
        "domain": "market",
        "access": "目录登记",
        "role": "聚合"
      },
      {
        "name": "美国金融监管",
        "detail": "US Treasury Fiscal Data、SEC EDGAR、EIA",
        "domain": "fundamental",
        "access": "免Key",
        "role": "聚合"
      },
      {
        "name": "经济组织",
        "detail": "FRED/World Bank/IMF/OECD/BEA/BLS/ECB/WTO/WITS/UNESCO/HDX",
        "domain": "macro",
        "access": "免Key",
        "role": "聚合"
      },
      {
        "name": "中国数据",
        "detail": "AkShare 生态（A股/港股/期货/宏观/基金/另类）、BaoStock",
        "domain": "market",
        "access": "免Key",
        "role": "聚合"
      },
      {
        "name": "区域与专项",
        "detail": "日本 e-Stat、瑞典 SCB、西班牙 INE、Open Africa、ADB、EconDB、Multpl、经济日历",
        "domain": "macro",
        "access": "免Key",
        "role": "聚合"
      },
      {
        "name": "分析能力",
        "detail": "DCF、组合优化、VaR/Sharpe、18 模块 QuantLib、37 Agent、16 家券商实盘（仅登记）",
        "domain": "tool",
        "access": "目录登记",
        "role": "聚合"
      }
    ]
  },
  {
    "id": "gloomberb",
    "label": "Gloom",
    "group": "综合终端",
    "domains": [
      "market",
      "fundamental",
      "flow",
      "macro",
      "sentiment",
      "tool"
    ],
    "access": "目录登记",
    "role": "外部手册",
    "note": "闭源 Gloom Cloud 供数；免费版延迟 15 分钟，Pro 实时；插件可接自有数据源",
    "items": [
      {
        "name": "行情与财务",
        "detail": "报价、日/周/月 K、财务报表与比率、估值倍数",
        "domain": "market",
        "access": "目录登记",
        "role": "外部手册"
      },
      {
        "name": "申报与期权",
        "detail": "SEC 申报、期权链与持仓/隐波",
        "domain": "fundamental",
        "access": "目录登记",
        "role": "外部手册"
      },
      {
        "name": "预期与事件",
        "detail": "分析师评级与 EPS/营收预期、股息拆股与事件日历",
        "domain": "sentiment",
        "access": "目录登记",
        "role": "外部手册"
      },
      {
        "name": "宏观与另类",
        "detail": "宏观统计、供应链/催化剂/KPI、地缘政治与船舶追踪、SnapTrade 组合",
        "domain": "macro",
        "access": "目录登记",
        "role": "外部手册"
      }
    ]
  },
  {
    "id": "questdb",
    "label": "QuestDB",
    "group": "基础设施",
    "domains": [
      "tool"
    ],
    "access": "免Key",
    "role": "工具",
    "note": "高性能时序数据库；本地落库候选，非金融数据源，只登记不接入",
    "items": [
      {
        "name": "时序存储",
        "detail": "高性能时序库，可存 OHLCV 与逐笔（候选，不内置落库管线）",
        "domain": "tool",
        "access": "免Key",
        "role": "工具"
      }
    ]
  }
];
export const TAXONOMY_PROJECT_COUNT = 46;
export const TAXONOMY_ITEM_COUNT = 216;
export const TAXONOMY_GENERATED_AT = '2026-11-27T15:06:19.798Z';
export const TAXONOMY_URL = '/data/financial-taxonomy.json';
