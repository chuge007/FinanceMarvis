/** 从研究/选股结果一键加入观察列表：只记录复核条件，不自动下单。 */
import { useState } from 'react';
import { useAlertStore } from '../../stores/useAlertStore';
import { Button } from '../ui';

export function QuickWatchButton({
  symbol,
  name,
  price,
}: {
  symbol: string;
  name?: string;
  price?: number | null;
}) {
  const addAlert = useAlertStore((s) => s.addAlert);
  const [done, setDone] = useState(false);
  const target = price && Number.isFinite(price) ? price * 1.03 : null;

  async function add() {
    await addAlert({
      symbol,
      name: name || symbol,
      condition: target ? 'price_above' : 'change_above',
      targetValue: target ?? 3,
      message: target ? `突破研究价 ${target.toFixed(2)}，需要复核` : '涨幅超过 3%，需要复核',
      enabled: true,
      notifySound: false,
      notifyDesktop: false,
      cooldownMinutes: 60,
    });
    setDone(true);
  }

  return (
    <Button tone="ghost" disabled={done} onClick={() => void add()} title="加入观察列表；触发后生成决策待办">
      {done ? '已观察' : '+观察'}
    </Button>
  );
}
