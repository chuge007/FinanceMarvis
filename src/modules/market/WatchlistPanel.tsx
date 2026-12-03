/**
 * 观察列表：用户真正关心的标的与条件。
 *
 * 触发状态完全来自 useAlertStore 的统一评估（triggered / currentValue /
 * conditionSnapshot）；组件只展示结果，不再用本地日线另算一套口径。
 */
import { useEffect, useMemo, useState } from 'react';
import {
  requestNotificationPermission,
  useAlertStore,
  type Alert,
  type AlertCondition,
} from '../../stores/useAlertStore';
import { useAppStore } from '../../stores/useAppStore';
import { usePortfolioStore } from '../../stores/usePortfolioStore';
import { useRealtimeQuotes, useWebSocketState } from '../../hooks/useRealtimeQuote';
import { resolveSessionMode } from '../../core/market/session';
import { Button, Empty, Field, Panel, Pill, inputCls } from '../../shared/ui';

const CONDITIONS: Array<{ value: AlertCondition; label: string; unit: string }> = [
  { value: 'price_above', label: '价格突破', unit: '' },
  { value: 'price_below', label: '价格跌破', unit: '' },
  { value: 'change_above', label: '涨幅超过', unit: '%' },
  { value: 'change_below', label: '跌幅超过', unit: '%' },
  { value: 'volume_spike', label: '成交量突破', unit: '股' },
  { value: 'ma_cross', label: '均线金叉(5/20)', unit: '' },
  { value: 'rsi_overbought', label: 'RSI 超买', unit: '' },
  { value: 'rsi_oversold', label: 'RSI 超卖', unit: '' },
];

function conditionLabel(c: AlertCondition): string {
  return CONDITIONS.find((x) => x.value === c)?.label ?? c;
}

function fmt(value: number | null | undefined): string {
  return value == null || !Number.isFinite(value)
    ? '—'
    : value.toLocaleString('zh-CN', { maximumFractionDigits: 4 });
}

/** 只做展示映射，不重新评估行情。 */
function displayOf(alert: Alert): { state: 'triggered' | 'waiting' | 'unknown'; text: string; date?: string } {
  const snap = alert.conditionSnapshot;
  if (alert.triggered) {
    return {
      state: 'triggered',
      text: snap ? `当前 ${fmt(snap.price ?? alert.currentValue)} · ${snap.reason}` : '已触发，等待复核',
      date: snap?.asOf ?? (alert.triggeredAt ? new Date(alert.triggeredAt).toLocaleString('zh-CN') : undefined),
    };
  }
  if (alert.currentValue != null && Number.isFinite(alert.currentValue)) {
    return {
      state: 'waiting',
      text: `当前 ${fmt(alert.currentValue)} · 阈值 ${fmt(alert.targetValue)}${snap?.reason ? ` · ${snap.reason}` : ''}`,
      date: snap?.asOf ?? undefined,
    };
  }
  return {
    state: 'unknown',
    text: snap?.reason ?? '尚未取得可评估行情，刷新触发后再看',
    date: snap?.asOf ?? undefined,
  };
}

export function WatchlistPanel() {
  const navigate = useAppStore((s) => s.navigate);
  const market = useAppStore((s) => s.market);
  const alerts = useAlertStore((s) => s.alerts);
  const loading = useAlertStore((s) => s.loading);
  const loadAlerts = useAlertStore((s) => s.loadAlerts);
  const addAlert = useAlertStore((s) => s.addAlert);
  const removeAlert = useAlertStore((s) => s.removeAlert);
  const updateAlert = useAlertStore((s) => s.updateAlert);
  const toggleAlert = useAlertStore((s) => s.toggleAlert);
  const refreshTriggers = useAlertStore((s) => s.refreshTriggers);
  const acknowledgeAlert = useAlertStore((s) => s.acknowledgeAlert);
  const closeAlert = useAlertStore((s) => s.closeAlert);
  const refreshing = useAlertStore((s) => s.refreshing);
  const notificationPermission = useAlertStore((s) => s.notificationPermission);
  const positions = usePortfolioStore((s) => s.positions);
  const positionSymbols = useMemo(() => new Set(positions.map((p) => p.symbol.toUpperCase())), [positions]);
  // 只在 A 股盘中订阅新浪实时推送；美股和非交易时段沿用快照/日线，不假装实时。
  const liveSymbols = useMemo(
    () => (market === 'CN' && resolveSessionMode(market) === 'intraday'
      ? alerts.filter((a) => a.enabled && /^\d{6}$/.test(a.symbol)).map((a) => a.symbol)
      : []),
    [alerts, market],
  );
  const live = useRealtimeQuotes(liveSymbols, { enabled: liveSymbols.length > 0 });
  const wsState = useWebSocketState();

  const [symbol, setSymbol] = useState('');
  const [condition, setCondition] = useState<AlertCondition>('price_above');
  const [target, setTarget] = useState('');
  const [group, setGroup] = useState('');
  const [groupFilter, setGroupFilter] = useState('全部');
  const [note, setNote] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editCondition, setEditCondition] = useState<AlertCondition>('price_above');
  const [editTarget, setEditTarget] = useState('');
  const [editCooldown, setEditCooldown] = useState('30');
  const [editGroup, setEditGroup] = useState('');

  const groups = useMemo(() => {
    const map = new Map<string, Alert[]>();
    for (const alert of alerts) {
      const key = alert.group?.trim() || '未分组';
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(alert);
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0], 'zh-CN'));
  }, [alerts]);

  const groupOptions = useMemo(
    () => [...new Set(alerts.map((a) => a.group?.trim() || '未分组'))],
    [alerts],
  );
  const visibleGroups = groupFilter === '全部' ? groups : groups.filter(([name]) => name === groupFilter);

  useEffect(() => {
    void loadAlerts().then(() => refreshTriggers());
  }, [loadAlerts, refreshTriggers]);

  async function submit() {
    const value = Number(target);
    if (!symbol.trim() || !Number.isFinite(value)) {
      setNote('请填写标的与数值阈值');
      return;
    }
    await addAlert({
      symbol: symbol.trim().toUpperCase(),
      name: symbol.trim().toUpperCase(),
      condition,
      targetValue: value,
      message: '',
      enabled: true,
      cooldownMinutes: 30,
      group: group.trim() || undefined,
      notifySound: true,
      notifyDesktop: true,
    });
    if (notificationPermission === 'default') {
      // 按钮点击属于用户手势，这里请求桌面通知最容易被浏览器接受。
      const result = await requestNotificationPermission();
      setNote(result === 'granted' ? '已加入本机观察列表，桌面通知与声音已开启' : '已加入；声音已开启，桌面通知可点下方按钮授权');
    } else {
      setNote('已加入本机观察列表，声音默认开启');
    }
    setSymbol('');
    setTarget('');
  }

  function beginEdit(alert: Alert) {
    setEditingId(alert.id);
    setEditCondition(alert.condition);
    setEditTarget(String(alert.targetValue));
    setEditCooldown(String(alert.cooldownMinutes ?? 30));
    setEditGroup(alert.group ?? '');
  }

  async function saveEdit(alert: Alert) {
    const value = Number(editTarget);
    if (!Number.isFinite(value)) {
      setNote('阈值必须是数值');
      return;
    }
    const cooldown = Number(editCooldown);
    await updateAlert(alert.id, {
      condition: editCondition,
      targetValue: value,
      cooldownMinutes: Number.isFinite(cooldown) && cooldown >= 0 ? cooldown : 30,
      group: editGroup.trim() || undefined,
      message: `${alert.symbol}: ${conditionLabel(editCondition)} ${value}`,
      triggered: false,
      triggeredAt: undefined,
      lastTriggeredAt: undefined,
    });
    setEditingId(null);
    setNote('已更新观察条件');
    void refreshTriggers();
  }

  return (
    <div className="space-y-4">
      <Panel
        title="加入观察"
        subtitle="观察条件保存在本机；触发评估使用统一行情口径，历史或成交数据不足会明确写「不可评估」。"
      >
        <div className="grid gap-2 md:grid-cols-[1fr_1fr_1fr_1fr_auto]">
          <Field label="代码 / 名称">
            <input className={inputCls} value={symbol} onChange={(e) => setSymbol(e.target.value)} placeholder="例如 AAPL / 600519 / fred:DGS10" />
          </Field>
          <Field label="条件">
            <select className={inputCls} value={condition} onChange={(e) => setCondition(e.target.value as AlertCondition)}>
              {CONDITIONS.map((c) => (
                <option key={c.value} value={c.value}>{c.label}</option>
              ))}
            </select>
          </Field>
          <Field label="阈值">
            <input className={inputCls} value={target} onChange={(e) => setTarget(e.target.value)} placeholder="数值" inputMode="decimal" />
          </Field>
          <Field label="分组">
            <input className={inputCls} value={group} onChange={(e) => setGroup(e.target.value)} placeholder="可选，如：核心仓" />
          </Field>
          <div className="flex items-end">
            <Button tone="primary" onClick={() => void submit()}>加入</Button>
          </div>
        </div>
        {note && <p className="mt-2 text-[0.75rem] text-[#8fb0ff]">{note}</p>}
        {notificationPermission !== 'granted' && notificationPermission !== 'unsupported' && (
          <p className="mt-2 text-[0.75rem] leading-relaxed text-[#6b7180]">
            桌面通知尚未授权，触发时默认仍会播放声音。
            <button
              type="button"
              onClick={() => void requestNotificationPermission()}
              className="ml-1 text-[#8fb0ff] hover:underline"
            >
              授权桌面通知
            </button>
          </p>
        )}
        <p className="mt-2 text-[0.75rem] leading-relaxed text-[#6b7180]">
          MA 使用 5/20 日线、RSI 使用 14 日；成交量与指标都取本地日线/快照，历史不足时不触发。
        </p>
        <p className="mt-1 text-[0.75rem] leading-relaxed text-[#6b7180]">
          A 股盘中尝试新浪实时推送（当前 {wsState.state}，已订阅 {liveSymbols.length} 只）；推送失败时只显示快照/日线，告警评估不因推送改变口径。
        </p>
      </Panel>

      <Panel
        title="当前清单"
        subtitle={`${alerts.length} 条 · 只存本机工作区`}
        actions={
          <div className="flex items-center gap-2">
            <select
              className={inputCls}
              value={groupFilter}
              onChange={(e) => setGroupFilter(e.target.value)}
              aria-label="按分组筛选"
            >
              <option value="全部">全部分组</option>
              {groupOptions.map((name) => (
                <option key={name} value={name}>{name}</option>
              ))}
            </select>
            <Button onClick={() => void refreshTriggers()} disabled={refreshing}>
              {refreshing ? '评估中…' : '刷新触发'}
            </Button>
          </div>
        }
      >
        {loading ? (
          <Empty>正在读取观察列表…</Empty>
        ) : alerts.length === 0 ? (
          <Empty>还没有观察项。把「想盯但不想买」的标的放进来，触发时再复核，不在盘中临时起意。</Empty>
        ) : visibleGroups.length === 0 ? (
          <Empty>当前分组没有观察项。</Empty>
        ) : (
          <div className="space-y-4">
            {visibleGroups.map(([name, items]) => (
              <div key={name} className="space-y-2">
                <div className="text-[0.75rem] font-semibold text-[#8fb0ff]">{name} · {items.length} 条</div>
                {items.map((alert) => {
                  const result = displayOf(alert);
                  const tone = result.state === 'triggered' ? 'bad' : result.state === 'waiting' ? 'neutral' : 'missing';
                  return (
                    <div key={alert.id} className="rounded border border-[#1a1d26] bg-[#0b0d13] px-3 py-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => navigate({ page: 'market', symbol: alert.symbol })}
                          className="text-[0.875rem] text-[#e4e8f0] hover:text-[#8fb0ff]"
                          title="打开标的详情"
                        >
                          {alert.symbol}
                        </button>
                        <span className="text-[0.75rem] text-[#8b91a1]">{conditionLabel(alert.condition)}</span>
                        <span className="font-mono text-[0.75rem] text-[#8fb0ff]">{fmt(alert.targetValue)}</span>
                        <Pill tone={alert.enabled ? 'good' : 'neutral'}>{alert.enabled ? '启用' : '停用'}</Pill>
                        {positionSymbols.has(alert.symbol.toUpperCase()) && <Pill tone="info">持仓中</Pill>}
                        <Pill tone={tone}>
                          {result.state === 'triggered' ? '已触发' : result.state === 'waiting' ? '未触发' : '不可评估'}
                        </Pill>
                        <span className="text-[0.75rem] text-[#8b91a1]">{result.text}</span>
                        {result.date && <span className="font-mono text-[0.75rem] text-[#6b7180]">数据 {result.date}</span>}
                        {live.quotes[alert.symbol] && (
                          <span className="font-mono text-[0.75rem] text-[#8fb0ff]" title="新浪实时推送；告警评估仍按统一口径">
                            实时 {live.quotes[alert.symbol].price.toFixed(2)} · {live.quotes[alert.symbol].changePercent.toFixed(2)}%
                            {live.quotes[alert.symbol].bid[0]?.price > 0 && ` · 买一 ${live.quotes[alert.symbol].bid[0].price.toFixed(2)} / 卖一 ${live.quotes[alert.symbol].ask[0]?.price.toFixed(2)}`}
                          </span>
                        )}
                        {alert.triggered && (
                          <Pill tone={alert.status === 'acknowledged' ? 'warn' : alert.status === 'closed' ? 'neutral' : 'bad'}>
                            {alert.status === 'acknowledged' ? '已复核' : alert.status === 'closed' ? '已关闭' : '待复核'}
                          </Pill>
                        )}
                        <div className="ml-auto flex items-center gap-1">
                          {alert.triggered && alert.status !== 'acknowledged' && (
                            <Button tone="ghost" onClick={() => void acknowledgeAlert(alert.id)}>标记复核</Button>
                          )}
                          {alert.triggered && (
                            <Button tone="ghost" onClick={() => void closeAlert(alert.id)}>关闭触发</Button>
                          )}
                          <Button tone="ghost" onClick={() => beginEdit(alert)}>编辑</Button>
                          <Button tone="ghost" onClick={() => void toggleAlert(alert.id)}>{alert.enabled ? '停用' : '启用'}</Button>
                          <Button tone="danger" onClick={() => void removeAlert(alert.id)}>删除</Button>
                        </div>
                      </div>
                      {editingId === alert.id && (
                        <div className="mt-2 grid gap-2 md:grid-cols-4">
                          <Field label="条件">
                            <select className={inputCls} value={editCondition} onChange={(e) => setEditCondition(e.target.value as AlertCondition)}>
                              {CONDITIONS.map((c) => (
                                <option key={c.value} value={c.value}>{c.label}</option>
                              ))}
                            </select>
                          </Field>
                          <Field label="阈值">
                            <input className={inputCls} value={editTarget} onChange={(e) => setEditTarget(e.target.value)} inputMode="decimal" />
                          </Field>
                          <Field label="冷却(分钟)">
                            <input className={inputCls} value={editCooldown} onChange={(e) => setEditCooldown(e.target.value)} inputMode="numeric" />
                          </Field>
                          <Field label="分组">
                            <input className={inputCls} value={editGroup} onChange={(e) => setEditGroup(e.target.value)} />
                          </Field>
                          <div className="flex items-end gap-2 md:col-span-4">
                            <Button tone="primary" onClick={() => void saveEdit(alert)}>保存</Button>
                            <Button tone="ghost" onClick={() => setEditingId(null)}>取消</Button>
                          </div>
                        </div>
                      )}
                      {result.state === 'unknown' && (
                        <p className="mt-1 text-[0.75rem] text-[#6b7180]">
                          数据缺失、陈旧或指标历史不足时不触发；请勿用未接入的数据做判断。
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}
