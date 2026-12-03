/**
 * 全局助理上下文：把跨页但彼此相关的状态登记给 AI，仍逐条带来源/asOf。
 * 只写文本，不替代页面上下文；页面切换不会清空它。
 */
import { useEffect, useMemo } from 'react';
import { useAiContextStore } from '../../stores/useAiContextStore';
import { usePortfolioStore } from '../../stores/usePortfolioStore';
import { useAlertStore } from '../../stores/useAlertStore';
import { useProfileStore } from '../../stores/useProfileStore';
import { useSnapshot } from '../../core/data/hooks';
import type { AiPageContext } from '../../stores/useAiContextStore';

interface CalRow { publicDate: string; title: string; importance: number }

export function GlobalAiContext() {
  const setGlobal = useAiContextStore((s) => s.setGlobal);
  const summary = usePortfolioStore((s) => s.summary);
  const positions = usePortfolioStore((s) => s.positions);
  const alerts = useAlertStore((s) => s.alerts);
  const profile = useProfileStore((s) => s.profile);
  const snap = useSnapshot(['global:calendar', 'us:options-sentiment', 'cn:margin-summary']);

  const ctx = useMemo<AiPageContext>(() => {
    const lines: string[] = [];
    const ids: string[] = ['portfolio:summary'];
    lines.push(
      `持仓：${positions.length} 笔，总资产 ${summary.totalAssets.toFixed(0)}，现金 ${summary.cash.toFixed(0)}，当日盈亏 ${summary.dayPnL == null ? '不可得' : summary.dayPnL.toFixed(0)}（来源 portfolio）`,
      `风险预算：单次最大亏损 ${profile?.maxLossPct == null ? '未设置' : `${profile.maxLossPct}%`}，风险评分 ${profile?.riskScore ?? '—'}（来源 profile）`,
    );
    if (positions.length) {
      lines.push(`持仓标的：${positions.slice(0, 12).map((p) => `${p.symbol}(${p.weight.toFixed(1)}%)`).join('、')}（来源 portfolio）`);
    }
    const triggered = alerts.filter((a) => a.enabled && a.triggered);
    if (triggered.length) {
      lines.push(`观察触发：${triggered.slice(0, 5).map((a) => `${a.symbol} ${a.message}`).join('；')}（来源 watchlist）`);
      ids.push('watchlist:triggered');
    }
    const events = (snap.data?.snapshots?.['global:calendar'] as { events?: CalRow[]; asOf?: string } | undefined)?.events ?? [];
    const soon = events.filter((e) => e.importance >= 2 && e.publicDate >= new Date().toISOString().slice(0, 10)).slice(0, 3);
    if (soon.length) {
      lines.push(`未来重要事件：${soon.map((e) => `${e.publicDate} ${e.title}`).join('；')}（来源 global:calendar；仅日期、预约时点，发布时刻与时区未提供）`);
      ids.push('global:calendar');
    }
    const options = snap.data?.snapshots?.['us:options-sentiment'] as { available?: boolean; asOf?: string; categories?: Record<string, unknown> } | undefined;
    if (options?.available && options.categories) {
      lines.push(`美股期权：${Object.keys(options.categories).length} 个品种，数据日期 ${options.asOf ?? '—'}（来源 us:options-sentiment）`);
      ids.push('us:options-sentiment');
    }
    const margin = snap.data?.snapshots?.['cn:margin-summary'] as { asOf?: string; rows?: unknown[] } | undefined;
    if (margin?.asOf) {
      lines.push(`A股两融：数据日期 ${margin.asOf}，归档 ${margin.rows?.length ?? '—'} 日（来源 cn:margin-summary）`);
      ids.push('cn:margin-summary');
    }
    return {
      page: 'global',
      label: '全局助理上下文',
      asOf: new Date().toISOString().slice(0, 10),
      lines,
      evidenceIds: ids,
    };
  }, [summary, positions, alerts, profile, snap.data]);

  useEffect(() => {
    setGlobal(ctx);
  }, [ctx, setGlobal]);

  return null;
}
