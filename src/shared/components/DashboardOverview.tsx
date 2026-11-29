import { memo, useEffect, useState } from 'react';
import { fetchRhythm, type RhythmSnapshot } from '../../modules/rhythm/services/rhythm';
import { useFearGreed } from '../../modules/sentiment/hooks/useFearGreed';
import { useFundFlowOverview } from '../../modules/fundflow/hooks/useSectorFlow';
import { Sparkline } from './Sparkline';

const TONE_COLOR: Record<string, string> = {
  进攻: '#f04452', 均衡: '#20c4d8', 防守: '#f59e4b', 观望: '#9b6efb',
};

function statusColor(value: number, invert = false): string {
  const v = invert ? 100 - value : value;
  if (v >= 70) return '#f04452';
  if (v >= 55) return '#f59e4b';
  if (v >= 45) return '#636878';
  if (v >= 25) return '#20c4d8';
  return '#0ca678';
}

function Gauge({ value, color, label, sub }: { value: number | null; color: string; label: string; sub: string }) {
  const r = 30;
  const c = Math.PI * r;
  const pct = value === null ? 0 : Math.max(0, Math.min(100, value));
  return (
    <div className="flex flex-col items-center">
      <svg width="76" height="44" viewBox="0 0 76 44" aria-label={`${label} ${value ?? '—'}`}>
        <path d="M 8 40 A 30 30 0 0 1 68 40" fill="none" stroke="#1a1d26" strokeWidth="6" strokeLinecap="round" />
        <path d="M 8 40 A 30 30 0 0 1 68 40" fill="none" stroke={color} strokeWidth="6" strokeLinecap="round"
          strokeDasharray={`${(pct / 100) * c} ${c}`} />
        <text x="38" y="35" textAnchor="middle" fontSize="16" fontWeight="bold" fill={color}
          fontFamily="JetBrains_Mono, Consolas, monospace">{value === null ? '—' : value}</text>
      </svg>
      <div className="text-[10.5px] text-[#b0b5c0] mt-0.5">{label}</div>
      <div className="text-[9px] text-[#636878]">{sub}</div>
    </div>
  );
}

/** 中轴对向条：把净流入/流出画成方向+强弱 */
function FlowBar({ value, max = 300 }: { value: number | null; max?: number }) {
  if (value === null) return <span className="text-[10px] text-[#636878]">数据不可用</span>;
  const strength = Math.min(50, (Math.abs(value) / max) * 50);
  const positive = value >= 0;
  const color = positive ? '#f04452' : '#0ca678';
  return (
    <div className="flex items-center gap-2">
      <div className="relative w-[120px] h-[7px] rounded-full bg-[#1a1d26]">
        <div className="absolute left-1/2 top-[-2px] w-px h-[11px] bg-[#4d5364]" />
        <div className="absolute top-0 h-full rounded-full"
          style={{ background: color, opacity: 0.9, left: positive ? '50%' : `${50 - strength}%`, width: `${strength}%` }} />
      </div>
      <span className="text-[10px] tabular-nums" style={{ color }}>
        {positive ? '+' : ''}{value.toFixed(0)} 亿
      </span>
    </div>
  );
}

export const DashboardOverview = memo(function DashboardOverview() {
  const [rhythm, setRhythm] = useState<RhythmSnapshot | null>(null);
  const fg = useFearGreed();
  const flow = useFundFlowOverview();

  useEffect(() => {
    let alive = true;
    fetchRhythm().then((s) => { if (alive) setRhythm(s); }).catch(() => {});
    const id = setInterval(() => {
      fetchRhythm().then((s) => { if (alive) setRhythm(s); }).catch(() => {});
    }, 300_000);
    return () => { alive = false; clearInterval(id); };
  }, []);

  const regime = rhythm?.regime ?? null;
  const toneColor = TONE_COLOR[regime?.tone ?? '观望'] ?? '#636878';
  const fgValue = fg.data?.value ?? null;
  const fgColor = fgValue === null ? '#636878' : statusColor(fgValue, true);
  const netFlow = flow.data?.totalNetFlow ?? null;
  const fgTrend = fg.data?.trend?.map((p) => p.value) ?? [];

  return (
    <section className="mt-3 rounded-[6px] border border-[#1a1d26] bg-gradient-to-r from-[#0f1219] to-[#0b0e14] px-3 py-2.5">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <h2 className="text-[12px] font-bold text-[#d8dce6]">操盘总览</h2>
          <p className="text-[9.5px] text-[#636878]">一眼看方向、强弱、极端 · 全部来自真实序列或明确标注的估算</p>
        </div>
        <div className="text-[9px] text-[#4d5364]">红=强/流入 · 绿=弱/流出 · 灰=中性</div>
      </div>

      <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="flex flex-col items-center rounded-[4px] border border-[#1a1d26] bg-[rgba(255,255,255,0.015)] py-2">
          <Gauge value={regime?.score ?? null} color={toneColor} label={regime?.tone ?? '状态'} sub="风险偏好评分" />
        </div>
        <div className="flex flex-col items-center rounded-[4px] border border-[#1a1d26] bg-[rgba(255,255,255,0.015)] py-2">
          <Gauge value={fgValue} color={fgColor} label="恐惧贪婪" sub={fg.data?.classification ?? '—'} />
          {fgTrend.length >= 2 && <div className="mt-0.5"><Sparkline data={fgTrend} width={96} height={16} color={fgColor} /></div>}
        </div>
        <div className="rounded-[4px] border border-[#1a1d26] bg-[rgba(255,255,255,0.015)] py-3 px-2">
          <div className="text-[10.5px] text-[#636878] mb-2">主力资金净流向</div>
          <FlowBar value={netFlow} />
          <div className="text-[9px] text-[#4d5364] mt-2">北向 {flow.data?.northBoundFlow?.toFixed(0) ?? '—'} · 机构 {flow.data?.institutionalFlow?.toFixed(0) ?? '—'}</div>
        </div>
        <div className="rounded-[4px] border border-[#1a1d26] bg-[rgba(255,255,255,0.015)] py-3 px-2">
          <div className="text-[10.5px] text-[#636878] mb-2">置信度 / 数据覆盖</div>
          <div className="flex items-center gap-2">
            <div className="flex-1 h-[7px] rounded-full bg-[#1a1d26] overflow-hidden">
              <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${regime?.confidence ?? 0}%`, background: toneColor }} />
            </div>
            <span className="text-[10px] tabular-nums text-[#b0b5c0]">{regime?.confidence ?? '—'}%</span>
          </div>
          <div className="text-[9px] text-[#4d5364] mt-2">真实数据 {regime?.available ?? '—'}/{regime?.total ?? '—'} 项 · 最新 {regime?.asOf ?? '—'}</div>
        </div>
      </div>

      <p className="text-[9px] text-[#636878] mt-2 border-t border-[#1a1d26] pt-1.5">
        说明：以上为描述当前环境的仪表，不预测涨跌、不构成投资建议。F&amp;G 子因子为前端估算，资金流动为真实/估算混合，页面内会标注来源。
      </p>
    </section>
  );
});
