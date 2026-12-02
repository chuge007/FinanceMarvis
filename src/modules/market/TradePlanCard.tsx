/**
 * 逐股交易计划卡：把入场、止损、目标、数量与费用放在同一张单子上。
 *
 * 只做多；没有有效止损/目标时显示「计划不完整」，不自动编数字。
 * 计划盈亏比、净盈亏比、盈亏平衡胜率三个概念严格分开，
 * 不把历史胜率或主观概率塞进公式。
 */
import { useMemo, useState } from 'react';
import { useDecisionStore } from '../../stores/useDecisionStore';
import { usePortfolioStore } from '../../stores/usePortfolioStore';
import { putWorkspace } from '../../services/workspace';
import { computeTradePlan } from '../../core/portfolio/tradePlan';
import { Button, Field, KeyValue, Panel, Pill, inputCls } from '../../shared/ui';

interface PlanInput {
  entry: string;
  stop: string;
  target: string;
  fees: string;
  slippageBps: string;
  riskBudget: string;
  sectorRemaining: string;
  liquidityCap: string;
  market: 'CN' | 'US';
}

export function TradePlanCard({
  symbol,
  name,
  price,
  currency,
  holdingQuantity,
}: {
  symbol: string;
  name: string;
  price: number | null;
  currency: string;
  holdingQuantity: number;
}) {
  const summary = usePortfolioStore((s) => s.summary);
  const addDecision = useDecisionStore((s) => s.add);
  const [saved, setSaved] = useState('');
  const [savedPlanId, setSavedPlanId] = useState<string | null>(null);
  const [form, setForm] = useState<PlanInput>({
    entry: price != null ? String(price) : '',
    stop: '',
    target: '',
    fees: '0',
    slippageBps: '0',
    riskBudget: summary.totalAssets > 0 ? (summary.totalAssets * 0.01).toFixed(0) : '',
    sectorRemaining: '',
    liquidityCap: '',
    market: currency === 'CNY' ? 'CN' : 'US',
  });

  const calc = useMemo(() => computeTradePlan({
    entry: form.entry === '' ? null : Number(form.entry),
    stop: form.stop === '' ? null : Number(form.stop),
    target: form.target === '' ? null : Number(form.target),
    fees: Number(form.fees) || 0,
    slippageBps: Number(form.slippageBps) || 0,
    riskBudget: form.riskBudget === '' ? null : Number(form.riskBudget),
    availableCash: summary.cash,
    totalAssets: summary.totalAssets,
    market: form.market,
    sectorRemaining: form.sectorRemaining === '' ? null : Number(form.sectorRemaining),
    liquidityCap: form.liquidityCap === '' ? null : Number(form.liquidityCap),
  }), [form, summary]);

  async function savePlan() {
    const id = `plan_${symbol.replace(/[^\w.:-]/g, '_')}_${Date.now()}`;
    await putWorkspace('plan', id, {
      symbol,
      name,
      entry: Number(form.entry),
      stop: Number(form.stop),
      target: Number(form.target),
      fees: Number(form.fees) || 0,
      slippageBps: Number(form.slippageBps) || 0,
      sectorRemaining: form.sectorRemaining === '' ? null : Number(form.sectorRemaining),
      liquidityCap: form.liquidityCap === '' ? null : Number(form.liquidityCap),
      quantity: calc.qty,
      market: form.market,
      currency,
      riskBudget: Number(form.riskBudget),
      grossRR: calc.grossRR,
      netRR: calc.netRR,
      createdAt: new Date().toISOString(),
      dataAt: new Date().toISOString().slice(0, 10),
      schemaVersion: 1,
    });
    setSavedPlanId(id);
    setSaved('计划已保存到本机工作区');
  }

  async function recordDecision() {
    if (!calc.complete) return;
    await addDecision({
      title: `交易计划：${name}（${symbol}）`,
      object: symbol,
      action: `按 ${form.entry} 入场，止损 ${form.stop}，目标 ${form.target}，数量 ${calc.qty}`,
      kind: 'plan',
      planId: savedPlanId ?? undefined,
      basis: [
        { label: '入场 / 止损 / 目标', value: `${form.entry} / ${form.stop} / ${form.target}` },
        { label: '计划数量', value: String(calc.qty) },
        { label: '净盈亏比', value: calc.netRR == null ? '—' : calc.netRR.toFixed(2) },
        { label: '最大可亏', value: calc.maxLoss == null ? '—' : calc.maxLoss.toFixed(0) },
      ],
      trigger: `价格进入 ${form.entry} 区间，且未跌破 ${form.stop}`,
      invalidation: `跌破 ${form.stop}，或投资假设被新数据否定`,
      risk: '费用与滑点已按输入扣除；行业/流动性额度来自手工输入，仍需核对账户与盘口；A 股 T+1、整手和涨跌停未在计划中自动校验。',
      impact: `若成交，最大亏损约 ${calc.maxLoss == null ? '—' : calc.maxLoss.toFixed(0)} ${currency}`,
      status: 'pending',
      reviewAt: new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10),
    });
    setSaved('已写入决策日志');
  }

  return (
    <Panel
      title="交易计划"
      subtitle="只做多；输入必须来自你自己的结构位或估值情景。没有有效止损/目标时不会生成数字。"
      actions={<Pill tone="warn">研究工具，不构成投资建议</Pill>}
    >
      <div className="grid gap-3 lg:grid-cols-[1.1fr_1fr]">
        <div>
          <div className="grid gap-2 sm:grid-cols-2">
            <Field label="入场价"><input className={inputCls} value={form.entry} onChange={(e) => setForm({ ...form, entry: e.target.value })} inputMode="decimal" /></Field>
            <Field label="初始止损"><input className={inputCls} value={form.stop} onChange={(e) => setForm({ ...form, stop: e.target.value })} inputMode="decimal" placeholder="结构位 / ATR，不用固定百分比" /></Field>
            <Field label="目标价"><input className={inputCls} value={form.target} onChange={(e) => setForm({ ...form, target: e.target.value })} inputMode="decimal" /></Field>
            <Field label="双边费用"><input className={inputCls} value={form.fees} onChange={(e) => setForm({ ...form, fees: e.target.value })} inputMode="decimal" /></Field>
            <Field label="滑点 bps/边" hint="与费用分开，净盈亏比会扣除">
              <input className={inputCls} value={form.slippageBps} onChange={(e) => setForm({ ...form, slippageBps: e.target.value })} inputMode="decimal" />
            </Field>
            <Field label="单笔风险预算" hint={summary.totalAssets > 0 ? `总资产 ${summary.totalAssets.toFixed(0)}，默认按 1% 填入` : '未录入持仓/现金，无法按资产比例给默认值'}>
              <input className={inputCls} value={form.riskBudget} onChange={(e) => setForm({ ...form, riskBudget: e.target.value })} inputMode="decimal" />
            </Field>
            <Field label="行业剩余额度" hint="留空表示不校验；由你按当前行业暴露手工填入">
              <input className={inputCls} value={form.sectorRemaining} onChange={(e) => setForm({ ...form, sectorRemaining: e.target.value })} inputMode="decimal" placeholder="例如 15000" />
            </Field>
            <Field label="流动性可买上限" hint="ADV × 最大参与率；留空表示不校验">
              <input className={inputCls} value={form.liquidityCap} onChange={(e) => setForm({ ...form, liquidityCap: e.target.value })} inputMode="decimal" placeholder="例如 20000" />
            </Field>
            <Field label="市场 / 整手规则">
              <select className={inputCls} value={form.market} onChange={(e) => setForm({ ...form, market: e.target.value as 'CN' | 'US' })}>
                <option value="CN">A 股（100 股整手）</option>
                <option value="US">美股（整数股）</option>
              </select>
            </Field>
          </div>
          <p className="mt-2 text-[0.75rem] leading-relaxed text-[#6b7180]">
            当前持仓 {holdingQuantity || 0}；现金 {summary.cash.toFixed(0)}；单票上限按总资产 25% 约束。缺现金/资产时数量约束显示不可得。
          </p>
        </div>

        <div className="rounded border border-[#1a1d26] bg-[#0b0d13] p-3">
          <div className="mb-1 flex items-center justify-between">
            <h3 className="text-[0.875rem] font-semibold text-[#d8dce6]">计划结果</h3>
            <Pill tone={calc.complete ? 'good' : 'warn'}>{calc.complete ? '计划完整' : '计划不完整'}</Pill>
          </div>
          {calc.problems.length > 0 ? (
            <ul className="mb-2 space-y-1">
              {calc.problems.map((p) => (
                <li key={p} className="text-[0.75rem] text-[#f7b267]">· {p}</li>
              ))}
            </ul>
          ) : null}
          <KeyValue label="每股初始风险" value={calc.riskPerUnit == null ? '—' : calc.riskPerUnit.toFixed(2)} />
          <KeyValue label="毛盈亏比" value={calc.grossRR == null ? '—' : calc.grossRR.toFixed(2)} />
          <KeyValue label="净盈亏比（费后）" value={calc.netRR == null ? '—' : calc.netRR.toFixed(2)} tone={calc.netRR != null && calc.netRR >= 1 ? 'good' : 'warn'} />
          <KeyValue label="盈亏平衡所需胜率" value={calc.breakevenWin == null ? '—' : `${(calc.breakevenWin * 100).toFixed(1)}%`} />
          <KeyValue label="建议数量" value={calc.qty == null ? '不可得' : String(calc.qty)} tone={calc.qty == null ? 'warn' : 'neutral'} />
          <KeyValue label="行业 / 流动性约束" value={calc.qtyBySector == null && calc.qtyByLiquidity == null ? '未填，未校验' : `行业 ${calc.qtyBySector == null ? '—' : Math.floor(calc.qtyBySector)} / 流动性 ${calc.qtyByLiquidity == null ? '—' : Math.floor(calc.qtyByLiquidity)}`} />
          <KeyValue label="滑点成本" value={calc.slippageCost == null ? '—' : calc.slippageCost.toFixed(0)} />
          <KeyValue label="最大可亏（含费用）" value={calc.maxLoss == null ? '—' : calc.maxLoss.toFixed(0)} />
          <div className="mt-2 space-y-1 text-[0.75rem] leading-relaxed text-[#6b7180]">
            <p>数量 = min(风险预算/每股风险, 现金可买, 总资产 25%, 行业剩余额度, 流动性上限)，再按整手取整。</p>
            <p>行业与流动性额度由你手工填入；留空表示未校验，不生成“已校验”的假结论。</p>
          </div>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button tone="primary" onClick={() => void savePlan()}>保存计划</Button>
        <Button onClick={() => void recordDecision()} disabled={!calc.complete}>记录决定</Button>
        {saved && <span className="text-[0.75rem] text-[#3dd9a4]">{saved}</span>}
      </div>
    </Panel>
  );
}
