/**
 * 资金/筹码证据面板：只展示调度器真实归档的观测。
 *
 * 流量、存量、供给与成本估算分列；只有一条记录时写“自何时开始积累”，
 * 不把单点画成趋势，也不合成“主力意图分”。
 */
import { useMemo } from 'react';
import { useCapital, type CapitalObservation } from '../../core/data/hooks';
import { Empty, MiniSpark, Panel, Pill, Button } from '../ui';

const METRIC_LABEL: Record<string, string> = {
  main_net_inflow: '行业主力净流入',
  breadth_up: '上涨行业数',
  breadth_down: '下跌行业数',
  breadth_flat: '平盘行业数',
  net_ratio: '非商业净持仓比例',
  put_call_ratio: 'Put/Call',
  put_call_oi: '期权 P/C 未平仓',
  put_call_volume: '期权 P/C 成交',
  call_open_interest: 'Call 未平仓',
  put_open_interest: 'Put 未平仓',
  call_volume: 'Call 成交量',
  put_volume: 'Put 成交量',
  financing_balance: '融资余额',
  short_balance: '融券余额',
  financing_net_buy: '融资净买入',
  short_net_sell: '融券净卖出',
  margin_leverage_ratio: '融资余额/流通市值',
};

const CATEGORY_LABEL: Record<string, string> = {
  flow: '流量',
  holding: '存量',
  supply: '供给',
  'chip-cost-model': '成本估算',
};

function groupRows(rows: CapitalObservation[]) {
  const map = new Map<string, CapitalObservation[]>();
  for (const row of rows) {
    const key = `${row.scope}:${row.subjectId}:${row.metric}`;
    const list = map.get(key) ?? [];
    list.push(row);
    map.set(key, list);
  }
  return [...map.entries()]
    .map(([key, list]) => {
      const sorted = [...list].sort((a, b) => a.asOf.localeCompare(b.asOf));
      return { key, rows: sorted, latest: sorted[sorted.length - 1] };
    })
    .sort((a, b) => b.latest.asOf.localeCompare(a.latest.asOf));
}

function metricLabel(metric: string): string {
  return METRIC_LABEL[metric] ?? metric;
}

export function CapitalEvidencePanel({
  market,
  scope,
  title = '资金与筹码历史',
  subjectId,
}: {
  market: 'CN' | 'US';
  scope?: 'market' | 'sector' | 'instrument' | 'participant';
  title?: string;
  subjectId?: string;
}) {
  const capital = useCapital({ market, scope, subjectId, limit: 600 });
  const rows = capital.data?.rows ?? [];
  const groups = useMemo(() => groupRows(rows), [rows]);

  return (
    <Panel
      title={title}
      subtitle="只显示真实归档观测；同一条目有两次以上采集才显示历史。COT/P/C/行业资金分列，不合成单一分数。"
      actions={
        <div className="flex items-center gap-2">
          <Pill tone={rows.length ? 'good' : 'warn'}>
            {rows.length ? `${rows.length} 条观测` : '尚未积累'}
          </Pill>
          <Button tone="ghost" onClick={() => void capital.refetch()} disabled={capital.isFetching}>
            {capital.isFetching ? '刷新中…' : '刷新'}
          </Button>
        </div>
      }
    >
      {capital.isLoading ? (
        <Empty>正在读取资金/筹码归档…</Empty>
      ) : groups.length === 0 ? (
        <div className="rounded border border-dashed border-[#2a3040] px-4 py-6 text-center">
          <div className="text-[0.875rem] text-[#f7b267]">还没有可用的资金/筹码历史</div>
          <p className="mt-1 text-[0.75rem] leading-relaxed text-[#8b91a1]">
            调度器会从下一次真实快照开始归档；不补模型历史，也不把单点当趋势。
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[46rem] border-collapse text-[0.8125rem]">
            <thead>
              <tr className="border-b border-[#2a3040] text-left text-[0.75rem] text-[#7b8192]">
                <th className="py-1.5 pr-3 font-normal">对象</th>
                <th className="py-1.5 pr-3 font-normal">指标</th>
                <th className="py-1.5 pr-3 font-normal">类型 / 质量</th>
                <th className="py-1.5 pr-3 text-right font-normal">最新</th>
                <th className="py-1.5 pr-3 font-normal">数据日期</th>
                <th className="py-1.5 pr-3 font-normal">历史</th>
                <th className="py-1.5 font-normal">来源 / 口径</th>
              </tr>
            </thead>
            <tbody>
              {groups.slice(0, 16).map(({ key, rows: list, latest }) => {
                const values = list.map((r) => Number(r.value)).filter((v) => Number.isFinite(v));
                return (
                  <tr key={key} className="border-b border-[#151823] last:border-0">
                    <td className="py-2 pr-3 text-[#d8dce6]">{latest.subjectId}</td>
                    <td className="py-2 pr-3">
                      <div>{metricLabel(latest.metric)}</div>
                      <div className="font-mono text-[0.75rem] text-[#6b7180]">{latest.metric}</div>
                    </td>
                    <td className="py-2 pr-3 text-[0.75rem] text-[#8b91a1]">
                      {CATEGORY_LABEL[latest.category] ?? latest.category} · {latest.quality}
                    </td>
                    <td className="py-2 pr-3 text-right font-mono text-[#d8dce6]">
                      {latest.value == null ? '缺' : `${latest.value.toFixed(2)} ${latest.unit}`}
                    </td>
                    <td className="py-2 pr-3 font-mono text-[0.75rem] text-[#8b91a1]">{latest.asOf}</td>
                    <td className="py-2 pr-3">
                      {values.length >= 2 ? (
                        <div>
                          <MiniSpark values={values} width={100} height={24} color="#8fb0ff" title={`${latest.metric} 历史 ${values.length} 点`} />
                          <span className="text-[0.75rem] text-[#6b7180]">{values.length} 次采集</span>
                        </div>
                      ) : (
                        <span className="text-[0.75rem] text-[#7b8192]">自 {latest.asOf} 开始积累</span>
                      )}
                    </td>
                    <td className="py-2 pr-3 text-[0.75rem] text-[#8b91a1]">
                      {latest.source}
                      <div className="max-w-[14rem] truncate text-[#6b7180]" title={latest.caliber}>{latest.caliber}</div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-2 text-[0.75rem] leading-relaxed text-[#6b7180]">
        观测时点 {capital.data?.meta?.asOf ?? '—'} · 归档口径 {capital.data?.meta?.note ?? 'local:capital'}。历史不足时只看方向，不画趋势结论。
      </p>
    </Panel>
  );
}
