/**
 * 消息派生器：把行情异常、观察触发、日历事件和数据故障统一成四类消息。
 * 组件本身不渲染；只把结果推给消息 store，头部和抽屉共用同一份。
 */
import { useEffect, useMemo } from 'react';
import { useAlertStore, useIntradayAnomalies } from '../../stores/useAlertStore';
import { useAppStore } from '../../stores/useAppStore';
import { useMessageStore, type MessageItem } from '../../stores/useMessageStore';
import { useDecisionStore } from '../../stores/useDecisionStore';
import { useHealth, useSnapshot } from '../../core/data/hooks';
import { useMarketFacts } from '../../core/market/useMarketFacts';
import { buildEvents, type StructureInput } from '../../core/market/insights';

const recordedAlertRules = new Set<string>();

interface BreadthSnap {
  available?: boolean;
  up?: number;
  down?: number;
  flat?: number;
  total?: number;
  asOf?: string;
}

interface SectorRow {
  name: string;
  changePct: number;
  mainNetInflow: number;
}

interface SectorFlowSnap {
  available?: boolean;
  rows?: SectorRow[];
  asOf?: string;
}

interface OptionsSnap {
  available?: boolean;
  ratios?: Record<string, number>;
  asOf?: string;
}

interface CotSnap {
  available?: boolean;
  markets?: Record<string, { label: string; date: string; netRatio: number }>;
}

interface CalendarEvent {
  publicDate: string;
  country: string;
  title: string;
  importance: number;
  actual?: string | null;
  forecast?: string | null;
  previous?: string | null;
}

interface CalendarSnap {
  available?: boolean;
  events?: CalendarEvent[];
  asOf?: string;
}

const SEVERITY_ORDER = { high: 0, medium: 1, low: 2 } as const;

function today() {
  return new Date().toISOString().slice(0, 10);
}

export function MessageCenter() {
  const market = useAppStore((s) => s.market);
  const factsState = useMarketFacts();
  const { byId, asOf } = factsState;
  const snap = useSnapshot<BreadthSnap | SectorFlowSnap | OptionsSnap | CotSnap | CalendarSnap>([
    'cn:breadth',
    'cn:sector-flow',
    'us:options-sentiment',
    'positioning:cot',
    'global:calendar',
  ]);
  const health = useHealth();
  const alerts = useAlertStore((s) => s.alerts);
  const loadAlerts = useAlertStore((s) => s.loadAlerts);
  const refreshTriggers = useAlertStore((s) => s.refreshTriggers);
  const intraday = useIntradayAnomalies();
  const setItems = useMessageStore((s) => s.setItems);
  const decisions = useDecisionStore((s) => s.entries);
  const loadDecisions = useDecisionStore((s) => s.load);
  const addDecision = useDecisionStore((s) => s.add);

  useEffect(() => {
    void loadDecisions();
  }, [loadDecisions]);

  // 触发 → 决策 → 复盘：只建一次，不重复写入。
  useEffect(() => {
    const recorded = new Set(decisions.map((d) => d.ruleId).filter(Boolean));
    for (const alert of alerts.filter((a) => a.enabled && a.triggered && a.triggeredAt)) {
      const ruleId = `alert:${alert.id}:${alert.triggeredAt}`;
      if (recorded.has(ruleId) || recordedAlertRules.has(ruleId)) continue;
      recordedAlertRules.add(ruleId);
      void addDecision({
        title: `观察触发：${alert.symbol} ${alert.message}`,
        object: alert.symbol,
        action: '复核触发时的行情与资金证据，决定是否采用/忽略。',
        kind: 'action',
        ruleId,
        basis: [
          { label: '触发条件', value: alert.message, asOf: alert.conditionSnapshot?.asOf ?? null, source: 'watchlist' },
          { label: '触发时价格', value: String(alert.conditionSnapshot?.price ?? alert.currentValue ?? '—'), asOf: alert.conditionSnapshot?.asOf ?? null, source: alert.conditionSnapshot?.source ?? 'watchlist' },
          { label: '触发原因', value: alert.conditionSnapshot?.reason ?? alert.message, source: 'watchlist' },
        ],
        trigger: alert.message,
        invalidation: '价格回到条件另一侧，或资金证据与触发时相反。',
        risk: '触发只代表需要复核，不等于交易信号。',
        status: 'pending',
        reviewAt: new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10),
      });
    }
  }, [alerts, decisions, addDecision]);

  useEffect(() => {
    void loadAlerts().then(() => refreshTriggers());
  }, [loadAlerts, refreshTriggers]);

  const breadth = snap.data?.snapshots?.['cn:breadth'] as BreadthSnap | undefined;
  const sectorFlow = snap.data?.snapshots?.['cn:sector-flow'] as SectorFlowSnap | undefined;
  const options = snap.data?.snapshots?.['us:options-sentiment'] as OptionsSnap | undefined;
  const cot = snap.data?.snapshots?.['positioning:cot'] as CotSnap | undefined;
  const calendar = snap.data?.snapshots?.['global:calendar'] as CalendarSnap | undefined;

  const items = useMemo<MessageItem[]>(() => {
    const structure: StructureInput = {
      breadth: breadth as StructureInput['breadth'],
      sectorFlow: sectorFlow as StructureInput['sectorFlow'],
      options: options as StructureInput['options'],
      cot: cot as StructureInput['cot'],
      alertsTriggered: alerts.filter((a) => a.enabled && a.triggered).map((a) => `${a.symbol} ${a.condition}`),
    };

    const out: MessageItem[] = [];

    // 1. 市场异常：与今日页同一个事件引擎，最多三条。
    try {
      for (const event of buildEvents(byId, structure, market).filter((e) => e.severity >= 75).slice(0, 3)) {
        out.push({
          id: `market:${event.id}:${asOf ?? ''}`,
          category: 'market',
          title: event.title,
          detail: event.facts[0] ?? event.impact,
          asOf: asOf ?? null,
          source: '事实引擎',
          severity: event.severity >= 90 ? 'high' : 'medium',
          link: { page: 'today' },
        });
      }
    } catch {
      /* 事实不足时不生成市场异常 */
    }

    // 1b. 盘中异动：宽度急缩/扩散与板块资金突变，来自观察列表 store 的统一入口。
    for (const item of intraday.items) {
      out.push({ ...item, link: { page: 'market', view: 'structure' } });
    }

    // 2. 个人触发：只显示已触发且启用中的观察项，携带触发快照。
    for (const alert of alerts.filter((a) => a.enabled && a.triggered)) {
      out.push({
        id: `personal:${alert.id}:${alert.triggeredAt ?? alert.lastTriggeredAt ?? ''}`,
        category: 'personal',
        title: `${alert.symbol} 触发「${alert.condition}」`,
        detail: alert.conditionSnapshot
          ? `${alert.conditionSnapshot.reason} · 触发值 ${alert.conditionSnapshot.price ?? '—'}`
          : `阈值 ${alert.targetValue}`,
        asOf: alert.conditionSnapshot?.asOf ?? null,
        source: alert.conditionSnapshot?.source ?? '观察列表',
        severity: 'high',
        link: { page: 'market', symbol: alert.symbol },
      });
    }

    // 3. 事件风险：今天与未来两天、重要性 ≥2。
    const day = today();
    const inTwoDays = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    for (const event of (calendar?.events ?? [])
      .filter((e) => e.importance >= 2 && e.publicDate >= day && e.publicDate <= inTwoDays)
      .slice(0, 4)) {
      out.push({
        id: `event:${event.publicDate}:${event.title}`,
        category: 'event',
        title: `${event.publicDate} · ${event.country} · ${event.title}`,
        detail: `重要性 ${event.importance} · 实际 ${event.actual || '—'} / 预期 ${event.forecast || '—'} / 前值 ${event.previous || '—'}`,
        asOf: event.publicDate,
        source: 'global:calendar',
        severity: event.importance >= 3 ? 'high' : 'medium',
        link: { page: 'today' },
      });
    }

    // 4. 数据故障：只说明数据问题，不生成交易方向。
    for (const source of (health.data?.sources ?? []).filter((s) => !s.ok).slice(0, 4)) {
      out.push({
        id: `data:${source.id}:${source.checkedAt ?? ''}`,
        category: 'data',
        title: `数据源失败：${source.id}`,
        detail: source.error || (source.cooldownUntil ? `冷却至 ${source.cooldownUntil}` : '本轮无数据'),
        asOf: source.checkedAt ?? null,
        source: '数据健康',
        severity: (source.consecutiveFailures ?? 0) >= 2 ? 'high' : 'medium',
        link: { page: 'data', view: 'health' },
      });
    }

    const seen = new Set<string>();
    return out
      .filter((item) => {
        if (seen.has(item.id)) return false;
        seen.add(item.id);
        return true;
      })
      .sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || String(b.asOf ?? '').localeCompare(String(a.asOf ?? '')))
      .slice(0, 20);
  }, [alerts, asOf, breadth, byId, calendar, cot, health.data?.sources, intraday.items, market, options, sectorFlow]);

  useEffect(() => {
    setItems(items);
  }, [items, setItems]);

  return null;
}
