/**
 * 今日/市场共用的事实取数：按 API 上限分批请求，合并成同源事实。
 *
 * 所有序列都走 /api/v1/series（本地历史库），与数据页、研究页完全同口径。
 */
import { useMemo } from 'react';
import { useSeries } from '../data/hooks';
import { FACT_BY_ID, FACT_DEFS, buildFact, type Fact } from './facts';

const BATCH = 22;

export function useMarketFacts(range = '2y') {
  const ids = FACT_DEFS.map((d) => d.id);
  const first = ids.slice(0, BATCH);
  const second = ids.slice(BATCH);

  const a = useSeries(first, range);
  const b = useSeries(second, range);

  const facts = useMemo(() => {
    const points = new Map<string, { points: any[]; source: string }>();
    for (const bundle of [...(a.data?.series ?? []), ...(b.data?.series ?? [])]) {
      points.set(bundle.id, { points: bundle.points ?? [], source: bundle.meta?.source ?? 'local' });
    }
    const list: Fact[] = FACT_DEFS.map((def) => {
      const hit = points.get(def.id);
      return buildFact(def, hit?.points ?? [], hit?.source ?? 'missing');
    });

    // 2s10s 由本地 10Y 与 2Y 同日相减派生；不单独请求上游，也不伪造缺失日期。
    const ten = points.get('fred:DGS10')?.points ?? [];
    const two = points.get('fred:DGS2')?.points ?? [];
    if (ten.length && two.length) {
      const twoMap = new Map(two.map((p: any) => [p.date, Number(p.value)]));
      const curve = ten
        .map((p: any) => ({ date: p.date, value: Number(p.value) - Number(twoMap.get(p.date)) }))
        .filter((p: any) => Number.isFinite(p.value));
      list.push(
        buildFact(
          {
            id: 'derived:2s10s',
            label: '10Y-2Y 利差',
            short: '2s10s',
            group: 'rates',
            unit: '%',
            digits: 2,
            changeUnit: 'bp',
            importance: 1,
            staleDays: 5,
            note: '由本地 10Y 与 2Y 名义利率同日相减派生，不单独请求上游。',
          },
          curve as any,
          'derived:local',
        ),
      );
    }

    return list;
  }, [a.data, b.data]);

  // 每条序列自带真实 asOf；信封 asOf 只是「今天」，不能拿来算数据龄期。
  const latestDataDate = useMemo(() => {
    const dates = [...(a.data?.series ?? []), ...(b.data?.series ?? [])]
      .map((bundle: any) => bundle?.meta?.asOf)
      .filter((d: unknown): d is string => typeof d === 'string' && d.length > 0)
      .sort();
    return dates.length ? dates[dates.length - 1] : null;
  }, [a.data, b.data]);

  const fetchedAt = a.data?.meta?.fetchedAt ?? b.data?.meta?.fetchedAt ?? null;

  const byId = useMemo(() => Object.fromEntries(facts.map((f) => [f.def.id, f])), [facts]);
  const missing = facts.filter((f) => f.status === 'missing').map((f) => f.def.label);
  const stale = facts.filter((f) => f.stale).map((f) => f.def.label);

  return {
    facts,
    byId,
    missing,
    stale,
    loading: a.isLoading || b.isLoading,
    fetching: a.isFetching || b.isFetching,
    error: a.error ?? b.error ?? null,
    asOf: a.data?.meta?.asOf ?? b.data?.meta?.asOf ?? null,
    /** 最新一条真实数据日期（来自各序列 meta.asOf），不是当天日期。 */
    latestDataDate,
    /** 响应生成时刻，仅表示前端数据是否陈旧。 */
    fetchedAt,
  };
}

/** 某条事实的口径与来源说明。 */
export function factSourceNote(fact: Fact | undefined): string {
  if (!fact) return '不可得';
  const def = FACT_BY_ID[fact.def.id];
  return `${def?.note ?? ''} 来源 ${fact.source} · 数据日期 ${fact.latestDate ?? '—'} · 覆盖 ${fact.coverage.first ?? '—'} → ${fact.coverage.last ?? '—'}`;
}
