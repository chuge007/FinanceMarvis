/**
 * 资金—价格四象限：可切行业/概念、5/20/60 日与不同基准；所有点标名称。
 *
 * 横轴不是固定的「20 日相对沪深300」，而是用户选的周期与基准；
 * 标签用八方向候选位做防重叠排布，标不下的点仍会显示（不会静默隐藏）。
 */
import { useMemo, useState } from 'react';
import type { CapitalAnalysis, SectorMetric } from '../../core/market/capitalStructure';
import { Empty, Panel } from '../../shared/ui';
import type { ReactNode } from 'react';

const COLORS = {
  demand: '#e5484d',
  supply: '#f59e4b',
  absorb: '#4078ff',
  exit: '#0ca678',
} as const;

type QuadrantKey = keyof typeof COLORS;
const LABELS: Record<QuadrantKey, string> = {
  demand: '主动做多',
  supply: '借涨派发',
  absorb: '逆势吸筹',
  exit: '主动撤退',
};

function fmtPct(v: number | null | undefined, digits = 1): string {
  return v == null || !Number.isFinite(v) ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(digits)}%`;
}
function fmtNum(v: number | null | undefined, digits = 2): string {
  return v == null || !Number.isFinite(v) ? '—' : v.toFixed(digits);
}
function fmtYi(v: number | null | undefined, digits = 1): string {
  return v == null || !Number.isFinite(v) ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(digits)} 亿`;
}

interface PlacedLabel {
  name: string;
  x: number;
  y: number;
  anchor: 'start' | 'middle' | 'end';
}

/**
 * 八方向候选位排序：优先放在点右侧，冲突时换到下/上/对角。
 * 盒宽按中文字符数 × 12 估算（与 SVG fontSize 一致）。
 */
function placeLabels(
  points: Array<{ id: string; name: string; x: number; y: number }>,
  bounds: { left: number; right: number; top: number; bottom: number },
): PlacedLabel[] {
  const offsets: Array<{ dx: number; dy: number; anchor: 'start' | 'middle' | 'end' }> = [
    { dx: 9, dy: 4, anchor: 'start' },
    { dx: -9, dy: 4, anchor: 'end' },
    { dx: 0, dy: -10, anchor: 'middle' },
    { dx: 0, dy: 18, anchor: 'middle' },
    { dx: 10, dy: -8, anchor: 'start' },
    { dx: -10, dy: -8, anchor: 'end' },
    { dx: 10, dy: 16, anchor: 'start' },
    { dx: -10, dy: 16, anchor: 'end' },
  ];
  const placed: Array<{ l: number; t: number; r: number; b: number }> = [];
  const result: PlacedLabel[] = [];

  const ordered = [...points].sort((a, b) =>
    (Math.abs(b.x) + Math.abs(b.y)) - (Math.abs(a.x) + Math.abs(a.y))
  );

  for (const p of ordered) {
    const width = Math.max(24, p.name.length * 12 + 6);
    let best: PlacedLabel | null = null;
    let bestOverlap = Infinity;

    for (const off of offsets) {
      const x = p.x + off.dx;
      const y = p.y + off.dy;
      const l = off.anchor === 'start' ? x : off.anchor === 'end' ? x - width : x - width / 2;
      const r = l + width;
      const t = y - 12;
      const b = y + 3;
      const inside = l >= bounds.left && r <= bounds.right && t >= bounds.top && b <= bounds.bottom;
      const overlap = placed.reduce((sum, box) =>
        sum + Math.max(0, Math.min(r, box.r) - Math.max(l, box.l)) * Math.max(0, Math.min(b, box.b) - Math.max(t, box.t)),
      0);
      if (inside && overlap === 0) {
        best = { name: p.name, x, y, anchor: off.anchor };
        placed.push({ l, t, r, b });
        break;
      }
      if (inside && overlap < bestOverlap) {
        bestOverlap = overlap;
        best = { name: p.name, x, y, anchor: off.anchor };
      }
    }
    if (best) {
      if (!placed.some((box) => Math.abs(box.l - (best!.anchor === 'start' ? best!.x : best!.anchor === 'end' ? best!.x - width : best!.x - width / 2)) < 0.01)) {
        placed.push({
          l: best.anchor === 'start' ? best.x : best.anchor === 'end' ? best.x - width : best.x - width / 2,
          t: best.y - 12,
          r: (best.anchor === 'start' ? best.x : best.anchor === 'end' ? best.x - width : best.x - width / 2) + width,
          b: best.y + 3,
        });
      }
      result.push(best);
    }
  }
  return result;
}

export function QuadrantPanel({
  analysis,
  xValues,
  xLabel,
  actions,
  unitNote,
}: {
  analysis: CapitalAnalysis;
  xValues: Record<string, number | null>;
  xLabel: string;
  actions?: ReactNode;
  unitNote?: string;
}) {
  const [showAllLabels, setShowAllLabels] = useState(false);
  const rows = useMemo(
    () => analysis.sectors.filter((s) => xValues[s.id] != null && s.flowRatio != null),
    [analysis, xValues],
  );
  const crowded = rows.length > 45;

  return (
    <Panel
      title="资金—价格四象限"
      subtitle={`横轴：${xLabel}；纵轴：${analysis.market === 'CN' ? '主力净流入 ÷ 成交额' : 'OBV 20 日净累积 ÷ 同期成交量（量价代理）'}。右上才是资金与价格同时确认。`}
      actions={actions}
    >
      <div className="mb-2 flex flex-wrap items-center gap-2 text-[0.75rem] text-[#7b8192]">
        <button
          onClick={() => setShowAllLabels((v) => !v)}
          className={`rounded border px-2 py-1 ${showAllLabels ? 'border-[#4078ff] text-[#8fb0ff]' : 'border-[#2a3040] text-[#aeb4c2]'}`}
        >
          {showAllLabels ? '全部名称（密集）' : '标签：自动'}
        </button>
        <span>{rows.length} 个点 · {crowded && !showAllLabels ? '密度过高，先标重点，完整名单在下方' : '所有点都标名称'}</span>
      </div>
      {rows.length ? (
        <Chart rows={rows} xValues={xValues} xLabel={xLabel} showAll={showAllLabels} crowded={crowded} />
      ) : <Empty>行业资金/序列不足，暂时画不出四象限。</Empty>}
      {unitNote && <p className="mt-1 text-[0.75rem] leading-relaxed text-[#6b7180]">{unitNote}</p>}
    </Panel>
  );
}

function Chart({
  rows,
  xValues,
  xLabel,
  showAll,
  crowded,
}: {
  rows: SectorMetric[];
  xValues: Record<string, number | null>;
  xLabel: string;
  showAll: boolean;
  crowded: boolean;
}) {
  const W = 760;
  const H = 520;
  const pad = { l: 58, r: 24, t: 24, b: 54 };
  const xVals = rows.map((r) => xValues[r.id] ?? 0);
  const yVals = rows.map((r) => r.flowRatio ?? 0);
  const xMax = Math.max(1, ...xVals.map((v) => Math.abs(v))) * 1.15;
  const yMax = Math.max(1.5, ...yVals.map((v) => Math.abs(v))) * 1.15;
  const sx = (x: number) => pad.l + ((x + xMax) / (2 * xMax)) * (W - pad.l - pad.r);
  const sy = (y: number) => pad.t + ((yMax - y) / (2 * yMax)) * (H - pad.t - pad.b);
  const halfW = (W - pad.l - pad.r) / 2;
  const halfH = (H - pad.t - pad.b) / 2;

  const points = rows.map((r) => {
    const x = xValues[r.id] ?? 0;
    const y = r.flowRatio ?? 0;
    const key: QuadrantKey = x > 0 && y > 0 ? 'demand' : x < 0 && y > 0 ? 'absorb' : x > 0 && y < 0 ? 'supply' : 'exit';
    return { id: r.id, name: r.name, x: sx(x), y: sy(y), rawX: x, rawY: y, key, row: r };
  });
  const counts = points.reduce<Record<QuadrantKey, number>>((acc, p) => {
    acc[p.key] = (acc[p.key] ?? 0) + 1;
    return acc;
  }, { demand: 0, supply: 0, absorb: 0, exit: 0 });
  const labelPoints = crowded && !showAll
    ? [...points].sort((a, b) => (Math.abs(b.rawX) + Math.abs(b.rawY)) - (Math.abs(a.rawX) + Math.abs(a.rawY))).slice(0, 24)
    : points;
  const labels = placeLabels(labelPoints, { left: 60, right: W - 26, top: 26, bottom: H - 52 });

  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="资金价格四象限">
        <rect x={pad.l} y={pad.t} width={W - pad.l - pad.r} height={H - pad.t - pad.b} fill="#0b0d13" stroke="#1a1d26" />
        <rect x={sx(0)} y={pad.t} width={halfW} height={halfH} fill={COLORS.demand} opacity="0.04" />
        <rect x={pad.l} y={pad.t} width={halfW} height={halfH} fill={COLORS.absorb} opacity="0.04" />
        <rect x={sx(0)} y={sy(0)} width={halfW} height={halfH} fill={COLORS.supply} opacity="0.04" />
        <rect x={pad.l} y={sy(0)} width={halfW} height={halfH} fill={COLORS.exit} opacity="0.04" />
        <line x1={sx(0)} y1={pad.t} x2={sx(0)} y2={H - pad.b} stroke="#2a3040" strokeDasharray="3 3" />
        <line x1={pad.l} y1={sy(0)} x2={W - pad.r} y2={sy(0)} stroke="#2a3040" strokeDasharray="3 3" />

        <text x={W - pad.r - 6} y={pad.t + 18} textAnchor="end" fontSize="12" fill="#8b91a1">主动做多 · {counts.demand}</text>
        <text x={pad.l + 6} y={pad.t + 18} fontSize="12" fill="#8b91a1">逆势吸筹 · {counts.absorb}</text>
        <text x={W - pad.r - 6} y={H - pad.b - 10} textAnchor="end" fontSize="12" fill="#8b91a1">借涨派发 · {counts.supply}</text>
        <text x={pad.l + 6} y={H - pad.b - 10} fontSize="12" fill="#8b91a1">主动撤退 · {counts.exit}</text>

        <text x={(W + pad.l) / 2} y={H - 4} textAnchor="middle" fontSize="12" fill="#7b8192">{xLabel}</text>
        <text x={14} y={H / 2} textAnchor="middle" fontSize="12" fill="#7b8192" transform={`rotate(-90 14 ${H / 2})`}>资金强度</text>
        <text x={pad.l} y={H - pad.b + 18} fontSize="12" fill="#6b7180">-{xMax.toFixed(1)}%</text>
        <text x={W - pad.r} y={H - pad.b + 18} textAnchor="end" fontSize="12" fill="#6b7180">+{xMax.toFixed(1)}%</text>

        {points.map((p) => (
          <g key={p.id}>
            <circle cx={p.x} cy={p.y} r={6} fill={COLORS[p.key]} fillOpacity={0.85} stroke="#0b0d13" strokeWidth={1.6}>
              <title>{`${p.name}｜${LABELS[p.key]}\n${xLabel} ${fmtPct(p.rawX)}｜资金强度 ${fmtNum(p.row.flowRatio)}%\n5日 ${fmtPct(p.row.change5d)}｜20日 ${fmtPct(p.row.change20d)}｜主力 ${fmtYi(p.row.flow)}`}</title>
            </circle>
          </g>
        ))}
        {labels.map((l) => (
          <text
            key={l.name}
            x={l.x}
            y={l.y}
            textAnchor={l.anchor}
            fontSize="12"
            fill="#d8dce6"
            stroke="#0b0d13"
            strokeWidth={3}
            paintOrder="stroke"
            pointerEvents="none"
          >
            {l.name}
          </text>
        ))}
      </svg>
      <div className="mt-2 flex flex-wrap gap-3 text-[0.75rem] text-[#8b91a1]">
        {(['demand', 'supply', 'absorb', 'exit'] as const).map((key) => (
          <span key={key} className="inline-flex items-center gap-1">
            <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: COLORS[key] }} />
            {LABELS[key]} {counts[key]}
          </span>
        ))}
      </div>
      <p className="mt-1 text-[0.75rem] leading-relaxed text-[#6b7180]">
        横轴 ±{xMax.toFixed(1)}%，纵轴 ±{yMax.toFixed(1)}%；{crowded && !showAll ? '密度过高，图上只标偏离最大的 24 个，完整名称见下方名单。' : '所有点都标名称（防重叠排布，仍可能有个别靠近）。'}悬停看超额、资金与主力净额。
      </p>
      {crowded && !showAll && (
        <div className="mt-3 rounded border border-[#1a1d26] bg-[#0b0d13] p-2">
          <div className="mb-1 text-[0.75rem] text-[#c4c9d6]">全部 {points.length} 个名称（按象限分组）</div>
          <div className="grid gap-x-4 gap-y-1 sm:grid-cols-2 xl:grid-cols-4">
            {(['demand', 'supply', 'absorb', 'exit'] as const).map((key) => (
              <div key={key}>
                <div className="mb-0.5 text-[0.75rem]" style={{ color: COLORS[key] }}>{LABELS[key]} · {counts[key]}</div>
                {points.filter((p) => p.key === key).map((p) => (
                  <div key={p.id} className="truncate text-[0.75rem] leading-relaxed text-[#aeb4c2]" title={`${p.name}｜${xLabel} ${fmtPct(p.rawX)}｜资金强度 ${fmtNum(p.row.flowRatio)}%`}>
                    · {p.name}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
