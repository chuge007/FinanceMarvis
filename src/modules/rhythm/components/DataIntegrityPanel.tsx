import { memo } from 'react';
import { Panel } from '../../../shared/components/Panel';
import { SourceBadge } from '../../../shared/components/SourceBadge';

const GROUPS = [
  {
    kind: 'real' as const,
    title: '真实上游（服务端直取）',
    items: [
      'FRED / 美国财政部 / NY Fed：利率、实际利率、信用利差、VIX、失业率、流动性序列；缺值跳过，不插值',
      'alternative.me 恐惧贪婪主值与历史日值；CBOE / Yahoo 期权 P/C、VVIX、SKEW 报价',
      '腾讯：A 股指数日 K 与盘口；AkShare / baostock / efinance：A 股K线、两融、龙虎榜、行业资金流（需 Python 侧车）',
      'SEC EDGAR / edgartools：公告与持仓文件；World Bank / BIS / CFTC（需 Token）/ yfinance / ccxt：按可用性标注',
    ],
  },
  {
    kind: 'model' as const,
    title: '模型 / 规则计算（不是原始数据）',
    items: [
      '候选池评分、策略信号分、共振/多空读数、选股「上涨希望」等规则加权结果',
      '波动率期限结构分位与 z-score、资金流派生指标：只用真实序列计算，缺输入则整体标缺',
      '本地回测与绩效：使用落库的真实 K 线，数据不足时直接报缺，不补模拟 K 线',
      '前端展示的中文解读文字：由阈值规则生成，不代表机构观点',
    ],
  },
  {
    kind: 'demo' as const,
    title: '不可用 / 已下线（不得作为依据）',
    items: [
      'ConvexTrade 公开 API 已 404 下线：原宏观/情绪兜底快照及 mock 已删除，不再回退',
      '东方财富 push2 指数与个股宽度在当前网络不可用：相关读数改由腾讯承接或直接标缺',
      '随机数情绪分、AAPL 占位公告、美股快讯静态快照、固定数字面板已摘除',
      'MOVE 无可靠免费序列、alternative.me 7 个子指数不公开分项：明确留空，不推测',
    ],
  },
];

export const DataIntegrityPanel = memo(function DataIntegrityPanel() {
  return (
    <Panel title="数据可信度" hint="先看标签，再看数字">
      <div className="grid grid-cols-3 gap-3">
        {GROUPS.map((g) => (
          <div key={g.kind} className="border border-[#1a1d26] rounded-[0.25rem] p-3">
            <div className="mb-2"><SourceBadge kind={g.kind} text={g.title} /></div>
            <ul className="space-y-1.5">
              {g.items.map((t, i) => (
                <li key={i} className="text-[0.625rem] leading-relaxed text-[#b0b5c0] flex gap-1.5">
                  <span className="text-[#636878]">·</span><span>{t}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <p className="text-[0.6875rem] leading-relaxed mt-3 border-t border-[#1a1d26] pt-3" style={{ color: '#f7d44c' }}>
        降级链：主源（FRED / 腾讯 / CBOE / alternative.me）→ 备源（财政部 / yfinance / AkShare / 本地侧车）→ 明确标缺；
        任何一层失败都不会用 mock 或随机数补位。所有数据均有延迟，本工具仅供研究参考，不构成投资建议。
      </p>
    </Panel>
  );
});
