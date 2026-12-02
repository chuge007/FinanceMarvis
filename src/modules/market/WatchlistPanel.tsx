/**
 * 观察列表：用户真正关心的标的与条件。
 *
 * 触发评估只用本地历史库能匹配到的序列；匹配不到就写「不可评估」，
 * 不拿随机价格或旧快照冒充实时。触发只代表需要复核，不代表交易信号。
 */
import { useEffect, useMemo, useState } from 'react';
import { useAlertStore, type Alert, type AlertCondition } from '../../stores/useAlertStore';
import { useAppStore } from '../../stores/useAppStore';
import { useCatalog, useSeries } from '../../core/data/hooks';
import { Button, Empty, Field, Panel, Pill, inputCls } from '../../shared/ui';

const CONDITIONS: Array<{ value: AlertCondition; label: string; unit: string; needsPrice: boolean }> = [
  { value: 'price_above', label: '价格突破', unit: '', needsPrice: true },
  { value: 'price_below', label: '价格跌破', unit: '', needsPrice: true },
  { value: 'change_above', label: '涨幅超过', unit: '%', needsPrice: true },
  { value: 'change_below', label: '跌幅超过', unit: '%', needsPrice: true },
  { value: 'rsi_overbought', label: 'RSI 超买', unit: '', needsPrice: false },
  { value: 'rsi_oversold', label: 'RSI 超卖', unit: '', needsPrice: false },
];

function conditionLabel(c: AlertCondition): string {
  return CONDITIONS.find((x) => x.value === c)?.label ?? c;
}

export function WatchlistPanel() {
  const navigate = useAppStore((s) => s.navigate);
  const alerts = useAlertStore((s) => s.alerts);
  const loading = useAlertStore((s) => s.loading);
  const loadAlerts = useAlertStore((s) => s.loadAlerts);
  const addAlert = useAlertStore((s) => s.addAlert);
  const removeAlert = useAlertStore((s) => s.removeAlert);
  const toggleAlert = useAlertStore((s) => s.toggleAlert);
  const refreshTriggers = useAlertStore((s) => s.refreshTriggers);
  const refreshing = useAlertStore((s) => s.refreshing);
  const catalog = useCatalog();

  const [symbol, setSymbol] = useState('');
  const [condition, setCondition] = useState<AlertCondition>('price_above');
  const [target, setTarget] = useState('');
  const [note, setNote] = useState('');

  useEffect(() => {
    void loadAlerts().then(() => refreshTriggers());
  }, [loadAlerts, refreshTriggers]);

  const matched = useMemo(() => {
    const defs = catalog.data?.sources ?? [];
    const map = new Map<string, string>();
    for (const alert of alerts) {
      const key = alert.symbol.toUpperCase();
      if (map.has(key)) continue;
      const hit =
        defs.find((d) => d.id === alert.symbol) ??
        defs.find((d) => d.id.toUpperCase().endsWith(`:${key}`)) ??
        defs.find((d) => d.id.toUpperCase().includes(key)) ??
        defs.find((d) => d.label.toUpperCase().includes(key));
      if (hit) map.set(key, hit.id);
    }
    return map;
  }, [alerts, catalog.data]);

  const ids = useMemo(() => [...new Set([...matched.values()])].slice(0, 18), [matched]);
  const series = useSeries(ids, '1y');

  const pointsById = useMemo(() => {
    const map = new Map<string, Array<{ date: string; value: number }>>();
    for (const bundle of series.data?.series ?? []) map.set(bundle.id, bundle.points ?? []);
    return map;
  }, [series.data]);

  function evaluate(alert: Alert): { state: 'triggered' | 'waiting' | 'unknown'; text: string; date?: string } {
    const id = matched.get(alert.symbol.toUpperCase());
    if (!id) return { state: 'unknown', text: '本地库没有匹配序列' };
    const points = pointsById.get(id) ?? [];
    if (points.length < 2) return { state: 'unknown', text: '该序列没有足够历史点' };
    const latest = Number(points[points.length - 1].value);
    const prev = Number(points[points.length - 2].value);
    const date = points[points.length - 1].date;
    if (!Number.isFinite(latest)) return { state: 'unknown', text: '最新值不可得', date };
    if (alert.condition === 'price_above') {
      return { state: latest > alert.targetValue ? 'triggered' : 'waiting', text: `最新 ${latest.toFixed(2)} · 阈值 ${alert.targetValue}`, date };
    }
    if (alert.condition === 'price_below') {
      return { state: latest < alert.targetValue ? 'triggered' : 'waiting', text: `最新 ${latest.toFixed(2)} · 阈值 ${alert.targetValue}`, date };
    }
    if (alert.condition === 'change_above' || alert.condition === 'change_below') {
      if (!Number.isFinite(prev) || prev === 0) return { state: 'unknown', text: '无法计算涨跌幅', date };
      const change = (latest / prev - 1) * 100;
      const hit = alert.condition === 'change_above' ? change > alert.targetValue : change < -Math.abs(alert.targetValue);
      return { state: hit ? 'triggered' : 'waiting', text: `当日 ${change >= 0 ? '+' : ''}${change.toFixed(2)}% · 阈值 ${alert.targetValue}%`, date };
    }
    return { state: 'unknown', text: 'RSI 条件需要行情轮询，当前未接入' };
  }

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
      notifySound: false,
      notifyDesktop: false,
    });
    setNote('已加入本机观察列表');
    setSymbol('');
    setTarget('');
  }

  return (
    <div className="space-y-4">
      <Panel
        title="加入观察"
        subtitle="观察条件保存在本机；触发评估只使用本地历史库能匹配到的序列，匹配不到会明确写「不可评估」。"
      >
        <div className="grid gap-2 md:grid-cols-[1fr_1fr_1fr_auto]">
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
          <div className="flex items-end">
            <Button tone="primary" onClick={() => void submit()}>加入</Button>
          </div>
        </div>
        {note && <p className="mt-2 text-[0.75rem] text-[#8fb0ff]">{note}</p>}
        <p className="mt-2 text-[0.75rem] leading-relaxed text-[#6b7180]">
          RSI 条件暂不参与自动评估；价格/涨跌幅条件按本地日线最新两个点计算，不是盘中实时。
        </p>
      </Panel>

      <Panel
        title="当前清单"
        subtitle={`${alerts.length} 条 · 只存本机工作区`}
        actions={
          <Button onClick={() => void refreshTriggers()} disabled={refreshing}>
            {refreshing ? '评估中…' : '刷新触发'}
          </Button>
        }
      >        {loading ? (
          <Empty>正在读取观察列表…</Empty>
        ) : alerts.length === 0 ? (
          <Empty>还没有观察项。把「想盯但不想买」的标的放进来，触发时再复核，不在盘中临时起意。</Empty>
        ) : (
          <div className="space-y-2">
            {alerts.map((alert) => {
              const local = evaluate(alert);
              const result = alert.triggered
                ? {
                    state: 'triggered' as const,
                    text: alert.conditionSnapshot
                      ? `触发值 ${alert.conditionSnapshot.price ?? '—'} · ${alert.conditionSnapshot.reason}`
                      : '已触发，等待复核',
                    date: alert.conditionSnapshot?.asOf ?? local.date,
                  }
                : local;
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
                    <span className="font-mono text-[0.75rem] text-[#8fb0ff]">{alert.targetValue}</span>
                    <Pill tone={alert.enabled ? 'good' : 'neutral'}>{alert.enabled ? '启用' : '停用'}</Pill>
                    <Pill tone={tone}>
                      {result.state === 'triggered' ? '已触发' : result.state === 'waiting' ? '未触发' : '不可评估'}
                    </Pill>
                    <span className="text-[0.75rem] text-[#8b91a1]">{result.text}</span>
                    {result.date && <span className="font-mono text-[0.75rem] text-[#6b7180]">数据 {result.date}</span>}
                    <div className="ml-auto flex items-center gap-1">
                      <Button tone="ghost" onClick={() => void toggleAlert(alert.id)}>{alert.enabled ? '停用' : '启用'}</Button>
                      <Button tone="danger" onClick={() => void removeAlert(alert.id)}>删除</Button>
                    </div>
                  </div>
                  {result.state === 'unknown' && (
                    <p className="mt-1 text-[0.75rem] text-[#6b7180]">未匹配到本地序列时，请先在「数据」页确认该标的已有历史；不要用未接入的数据做触发判断。</p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Panel>
    </div>
  );
}
