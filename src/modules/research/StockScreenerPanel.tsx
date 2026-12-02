/**
 * 选股面板：先显示数据门禁，再谈候选。
 *
 * 没有点时股票池/点时财务时，只说明缺什么、怎么配置；
 * 不接旧 stockPicker 的固定名单，也不生成“综合看好分”。
 */
import { useEffect, useState } from 'react';
import { apiGet } from '../../core/data/client';
import { useAppStore } from '../../stores/useAppStore';
import { Button, Empty, Field, Panel, Pill, inputCls } from '../../shared/ui';

interface Candidate {
  symbol: string;
  name: string;
  market: string;
  asOf: string | null;
  template: string;
  coverage: { available: number; required: number; missing: string[] };
  factors: Array<{ id: string; label: string; raw: number | null; z: number | null; note: string }>;
  exclusions: string[];
  eligible: boolean;
  rank: number | null;
}

interface CandidateResponse {
  available: boolean;
  market: string;
  asOf: string | null;
  reason: string | null;
  missing: string[];
  requirements: string[];
  template: string;
  candidates: Candidate[];
  eligibleCount: number;
  excludedCount: number;
  coverage?: { covered: number; total: number };
  universeSource?: string;
  reportDate?: string;
  rankBasis?: string;
}

const TEMPLATES = [
  { id: 'quality', label: '质量价值' },
  { id: 'growth', label: '成长趋势' },
  { id: 'defensive', label: '防御低波' },
];

export function StockScreenerPanel() {
  const navigate = useAppStore((s) => s.navigate);
  const [template, setTemplate] = useState('quality');
  const [scope, setScope] = useState<'hs300' | 'all'>('hs300');
  const [data, setData] = useState<CandidateResponse | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    apiGet<CandidateResponse>(`/strategy/candidates?market=CN&template=${template}&scope=${scope}`)
      .then((env) => {
        if (!cancelled) setData(env.data);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : '选股接口请求失败');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [template, scope, reload]);

  const unavailable = !data || !data.available;

  return (
    <Panel
      title="选股 · 免费全市场"
      subtitle="Baostock 股票池 + 东财批量财务；显示报告期与覆盖，未覆盖标“不可评分”，不接固定名单。"
      actions={<Pill tone={unavailable ? 'warn' : 'good'}>{loading ? '检查中' : unavailable ? '未接入' : `${data?.eligibleCount ?? 0} 只可评分`}</Pill>}
    >
      <div className="flex flex-wrap items-end gap-2">
        <Field label="模板">
          <select className={inputCls} value={template} onChange={(e) => setTemplate(e.target.value)}>
            {TEMPLATES.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </Field>
        <Field label="股票池">
          <select className={inputCls} value={scope} onChange={(e) => setScope(e.target.value as 'hs300' | 'all')}>
            <option value="hs300">HS300 当前成分</option>
            <option value="all">全市场（Baostock 当日列表）</option>
          </select>
        </Field>
        <Button onClick={() => navigate({ page: 'data', dataTab: 'advanced' })}>去数据页配置</Button>
      </div>

      {error && <p className="mt-2 text-[0.75rem] text-[#f7b267]">{error}</p>}

      {data && !data.available && (
        <div className="mt-3 space-y-2 text-[0.8125rem] leading-relaxed text-[#aeb4c2]">
          <p className="text-[#f7b267]">{data.reason ?? '选股数据未接入'}</p>
          <div>
            <p className="text-[0.75rem] text-[#7b8192]">当前缺失</p>
            <ul className="mt-1 space-y-1">
              {data.missing.map((item) => <li key={item} className="text-[0.75rem] text-[#ff9b9e]">· {item}</li>)}
            </ul>
          </div>
          <div>
            <p className="text-[0.75rem] text-[#7b8192]">接入后必须满足</p>
            <ul className="mt-1 space-y-1">
              {data.requirements.map((item) => <li key={item} className="text-[0.75rem] text-[#8b91a1]">· {item}</li>)}
            </ul>
          </div>
          <p className="text-[0.75rem] text-[#6b7180]">在门禁满足前，旧 stockPicker 的静态候选不会进入研究页，也不会进入动作区。</p>
        </div>
      )}

      {data?.available && (
        <>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-[0.75rem] text-[#8b91a1]">
            <Pill tone="info">财务覆盖 {data.coverage?.covered ?? 0}/{data.coverage?.total ?? 0}</Pill>
            <span>股票池：{data.universeSource === 'all' ? '全市场（Baostock 当日列表）' : 'HS300 当前成分'} · 报告期 {data.reportDate ?? '—'}</span>
            <Button onClick={() => setReload((value) => value + 1)} disabled={loading}>
              {loading ? '刷新中…' : '刷新'}
            </Button>
            <span>批量财务来自东财报表；未覆盖标“不可评分”，不补 0 分。</span>
          </div>
          {data.candidates.length === 0 ? (
            <Empty>已覆盖 {data.coverage?.covered ?? 0}/{data.coverage?.total ?? 0}，暂无满足覆盖与流动性要求的候选；可切换模板或刷新。</Empty>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-[0.75rem]">
                <thead className="text-[#7b8192]">
                  <tr>
                    <th className="py-1 pr-3 font-medium">#</th>
                    <th className="py-1 pr-3 font-medium">代码 / 名称</th>
                    <th className="py-1 pr-3 font-medium">覆盖</th>
                    <th className="py-1 pr-3 font-medium">因子</th>
                    <th className="py-1 font-medium">剔除原因</th>
                  </tr>
                </thead>
                <tbody>
                  {data.candidates.slice(0, 60).map((candidate) => (
                    <tr key={candidate.symbol} className="border-t border-[#151823]">
                      <td className="py-1 pr-3 font-mono text-[#aeb4c2]">{candidate.rank ?? '—'}</td>
                      <td className="py-1 pr-3">
                        <div className="text-[#d8dce6]">{candidate.name}</div>
                        <div className="font-mono text-[#6b7180]">{candidate.symbol}</div>
                      </td>
                      <td className="py-1 pr-3 text-[#aeb4c2]">{candidate.coverage.available}/{candidate.coverage.required}</td>
                      <td className="py-1 pr-3 text-[#8b91a1]">
                        {candidate.factors.map((factor) => `${factor.label} ${factor.z == null ? '—' : factor.z.toFixed(2)}`).join(' · ')}
                      </td>
                      <td className="py-1 text-[#f7b267]">{candidate.exclusions.join('；') || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-2 text-[0.75rem] text-[#6b7180]">{data.rankBasis}；仅显示前 60 行。</p>
            </div>
          )}
        </>
      )}
    </Panel>
  );
}
