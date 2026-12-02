/**
 * 跨资产表：今日页与市场页共用。
 *
 * 默认按异常程度排序，而不是按数据源分组；分组顺序固定为
 * 股指 → 利率 → 信用 → 外汇 → 商品 → 加密，保证每天位置一致。
 */
import { useMemo, useState } from 'react';
import { factChange, factPercentile, factValue, downsamplePoints, type Fact, type FactGroup } from '../../core/market/facts';
import { groupFacts, severityOf, sortFacts } from '../../core/market/insights';
import { Change, MiniSpark, Pill } from '../ui';

type SortKey = 'abnormal' | 'd1' | 'd5' | 'd20';

const SORTS: Array<{ key: SortKey; label: string }> = [
  { key: 'abnormal', label: '异常程度' },
  { key: 'd1', label: '今日变化' },
  { key: 'd5', label: '近一周' },
  { key: 'd20', label: '近一月' },
];

function statusOf(f: Fact): { tone: 'good' | 'warn' | 'bad' | 'missing'; text: string } {
  if (f.status === 'missing') return { tone: 'missing', text: '缺' };
  if (f.status === 'stale') return { tone: 'warn', text: '陈旧' };
  if (f.status === 'abnormal') return { tone: 'bad', text: '异常' };
  return { tone: 'good', text: '正常' };
}

export function CrossAssetTable({
  facts,
  onEvidence,
  onResearch,
  onInstrument,
  limitGroups,
}: {
  facts: Fact[];
  onEvidence: (fact: Fact) => void;
  onResearch: (id: string) => void;
  onInstrument: (id: string) => void;
  limitGroups?: FactGroup[];
}) {
  const [sort, setSort] = useState<SortKey>('abnormal');
  const groups = useMemo(() => {
    const all = groupFacts(facts);
    return limitGroups ? all.filter((g) => limitGroups.includes(g.group)) : all;
  }, [facts, limitGroups]);

  const sorted = useMemo(
    () => groups.map((g) => ({ ...g, items: sortFacts(g.items, sort) })),
    [groups, sort],
  );

  const abnormalCount = facts.filter((f) => f.status === 'abnormal').length;
  const missingCount = facts.filter((f) => f.status === 'missing').length;

  return (
    <div className="min-w-0">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1">
          <span className="mr-1 text-[0.75rem] text-[#7b8192]">排序</span>
          {SORTS.map((s) => (
            <button
              key={s.key}
              onClick={() => setSort(s.key)}
              className={`rounded px-2.5 py-1 text-[0.75rem] transition-colors ${
                sort === s.key ? 'bg-[#4078ff] text-white' : 'border border-[#2a3040] text-[#aeb4c2] hover:text-[#e4e8f0]'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[0.75rem] text-[#7b8192]">
          <span>共 {facts.length} 项</span>
          <span>异常 {abnormalCount}</span>
          <span>缺失 {missingCount}</span>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[58rem] border-collapse text-[0.8125rem]">
          <thead>
            <tr className="border-b border-[#2a3040] text-left text-[0.75rem] text-[#7b8192]">
              <th className="py-2 pr-3 font-normal">名称</th>
              <th className="py-2 pr-3 text-right font-normal">最新</th>
              <th className="py-2 pr-3 text-right font-normal">当日</th>
              <th className="py-2 pr-3 text-right font-normal">5 日</th>
              <th className="py-2 pr-3 text-right font-normal">20 日</th>
              <th className="py-2 pr-3 text-right font-normal">近一年位置</th>
              <th className="py-2 pr-3 font-normal">走势（抽样）</th>
              <th className="py-2 pr-3 font-normal">状态</th>
              <th className="py-2 pr-3 font-normal">来源 / 数据日期</th>
              <th className="py-2 font-normal">操作</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((group) => (
              <GroupRows
                key={group.group}
                label={group.label}
                items={group.items}
                onEvidence={onEvidence}
                onResearch={onResearch}
                onInstrument={onInstrument}
              />
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[0.75rem] leading-relaxed text-[#6b7180]">
        「近一年位置」按该序列最近 252 个观测计算；走势为等距抽样预览，点名称看完整历史。利率与利差的变化用 bp，价格与指数用 %。
      </p>
    </div>
  );
}

function GroupRows({
  label,
  items,
  onEvidence,
  onResearch,
  onInstrument,
}: {
  label: string;
  items: Fact[];
  onEvidence: (fact: Fact) => void;
  onResearch: (id: string) => void;
  onInstrument: (id: string) => void;
}) {
  return (
    <>
      <tr>
        <td colSpan={10} className="border-b border-[#1a1d26] bg-[#0b0d13] px-2 py-1.5 text-[0.75rem] font-semibold text-[#8fb0ff]">
          {label}
        </td>
      </tr>
      {items.map((f) => {
        const st = statusOf(f);
        const sparkValues = downsamplePoints(f.points, 70).map((p) => Number(p.value));
        const color = st.tone === 'bad' ? '#ff7b80' : st.tone === 'warn' ? '#f7b267' : st.tone === 'missing' ? '#7b8192' : '#8fb0ff';
        return (
          <tr key={f.def.id} className="border-b border-[#151823] last:border-0 hover:bg-[rgba(255,255,255,0.02)]">
            <td className="py-2 pr-3">
              <button
                type="button"
                onClick={() => onEvidence(f)}
                className="block max-w-[16rem] truncate text-left text-[0.8125rem] text-[#e4e8f0] hover:text-[#8fb0ff]"
                title={`${f.def.label} · 点击查看证据`}
              >
                {f.def.label}
              </button>
              <span className="block max-w-[16rem] truncate font-mono text-[0.75rem] text-[#6b7180]" title={f.def.id}>
                {f.def.id}
              </span>
            </td>
            <td className="py-2 pr-3 text-right font-mono text-[#e4e8f0]">{factValue(f)}</td>
            <td className="py-2 pr-3 text-right"><Change value={f.d1} unit={f.def.changeUnit} /></td>
            <td className="py-2 pr-3 text-right"><Change value={f.d5} unit={f.def.changeUnit} /></td>
            <td className="py-2 pr-3 text-right"><Change value={f.d20} unit={f.def.changeUnit} /></td>
            <td className="py-2 pr-3 text-right font-mono text-[#aeb4c2]">{factPercentile(f).replace('分位 ', '')}</td>
            <td className="py-2 pr-3">
              {sparkValues.length >= 2 ? (
                <MiniSpark values={sparkValues} color={color} width={120} height={30} title={`${f.def.label} 抽样 ${sparkValues.length} 点`} />
              ) : (
                <span className="text-[0.75rem] text-[#6b7180]">无点</span>
              )}
            </td>
            <td className="py-2 pr-3"><Pill tone={st.tone}>{st.text}</Pill></td>
            <td className="py-2 pr-3">
              <span className="block max-w-[11rem] truncate text-[0.75rem] text-[#8b91a1]" title={`${f.source} · ${f.latestDate ?? '—'}`}>
                {f.source}
              </span>
              <span className="block font-mono text-[0.75rem] text-[#6b7180]">{f.latestDate ?? '—'}</span>
            </td>
            <td className="py-2">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onResearch(f.def.id)}
                  className="rounded border border-[#2a3040] px-2 py-0.5 text-[0.75rem] text-[#8fb0ff] hover:border-[#4078ff]"
                  title="加入研究叠加图"
                >
                  研究
                </button>
                <button
                  type="button"
                  onClick={() => onInstrument(f.def.id)}
                  className="rounded border border-[#2a3040] px-2 py-0.5 text-[0.75rem] text-[#aeb4c2] hover:border-[#3a4254]"
                  title="查看标的详情"
                >
                  详情
                </button>
              </div>
            </td>
          </tr>
        );
      })}
    </>
  );
}

/** 异常徽标上的严重度文案，避免只靠颜色。 */
export function severityLabel(f: Fact): string {
  const score = severityOf(f);
  if (score >= 5) return '强异常';
  if (score >= 2.5) return '异常';
  if (score >= 1.5) return '偏异常';
  return '正常';
}

export function changeSummary(f: Fact): string {
  return `${factChange(f, 'd1')} / ${factChange(f, 'd5')}`;
}
