/**
 * 统一叠加图：全站只有这一套图表语法。
 *  - 单一 Y 轴（Z / 分位 / 重定基由调用方先换算好）
 *  - 缺数据就是断点，不插值
 *  - 纵轴永远覆盖全部数据，不裁剪极值；滚轮缩放 / 拖拽平移 / 按钮放大缩小与重置
 *
 * 渲染生命周期：
 *  1. 只在挂载时创建一次 Chart 实例，卸载时销毁 —— 避免重建过程中残留上一帧的 tooltip；
 *  2. 数据变化走 `chart.update()`，不再 destroy/rebuild，杜绝「图面与实际数据不同步」；
 *  3. 图例移出画布改为 HTML 胶囊，不再和 X 轴刻度挤在同一行；
 *  4. 缩放只改 X 轴索引区间，Y 轴随可见数据自动适配；重置后回到全量视图；
 *  5. 高度用 rem 字符串，跟随根字号缩放。
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chart, registerables } from 'chart.js';

Chart.register(...registerables);

export interface OverlaySeries {
  id: string;
  label: string;
  values: (number | null)[];
  color: string;
  dash?: 'solid' | 'dashed' | 'dotted';
}

interface Props {
  dates: string[];
  series: OverlaySeries[];
  /** 优先传 rem 字符串（如 '20rem'）；传数字按 px 处理，仅为兼容旧调用。 */
  height?: string | number;
  yLabel?: string;
  yMin?: number;
  yMax?: number;
  emptyText?: string;
  /** 初始隐藏的序列 id：默认只画前几条，避免 6 条线挤在一起看成一团。 */
  initialHidden?: string[];
}

const DASH: Record<string, number[] | undefined> = {
  solid: undefined,
  dashed: [5, 3],
  dotted: [2, 3],
};

interface ZoomRange { min: number; max: number }

/** 全量范围：取真实 min/max 并留余量；不做分位裁剪，任何极值都留在图内。 */
function fullRange(
  series: OverlaySeries[],
  forcedMin?: number,
  forcedMax?: number,
): { min: number; max: number } {
  let lo = Infinity;
  let hi = -Infinity;
  for (const s of series) {
    for (const v of s.values) {
      if (v == null || !Number.isFinite(v)) continue;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
  }
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return { min: -3, max: 3 };
  let min = forcedMin ?? lo;
  let max = forcedMax ?? hi;
  if (min === max) {
    const step = Math.max(1, Math.abs(min) * 0.01);
    min -= step;
    max += step;
  }
  const pad = Math.max((max - min) * 0.06, Math.abs(max) * 0.001, 1e-6);
  return { min: Number((min - pad).toFixed(4)), max: Number((max + pad).toFixed(4)) };
}

const clampRange = (range: ZoomRange, n: number): ZoomRange | null => {
  if (n < 2) return null;
  const lo = Math.max(0, Math.min(n - 2, Math.round(range.min)));
  const hi = Math.min(n - 1, Math.max(lo + 1, Math.round(range.max)));
  return { min: lo, max: hi };
};

export const OverlayChart = memo(function OverlayChart({
  dates,
  series,
  height = '20rem',
  yLabel = '滚动 Z-score',
  yMin,
  yMax,
  emptyText = '数据不足，暂不绘图',
  initialHidden,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<Chart<'line'> | null>(null);
  const zoomRef = useRef<ZoomRange | null>(null);
  const [hidden, setHidden] = useState<string[]>(initialHidden ?? []);
  const [zoomLabel, setZoomLabel] = useState('全量');

  const visible = useMemo(() => series.filter((s) => !hidden.includes(s.id)), [series, hidden]);
  const labels = useMemo(() => dates.map((d) => (d.length > 7 ? d.slice(5) : d)), [dates]);
  const full = useMemo(() => fullRange(visible, yMin, yMax), [visible, yMin, yMax]);
  const boxHeight = typeof height === 'number' ? `${height}px` : height;

  /** 应用缩放区间；null = 全量。Y 轴不锁死，自动适配可见数据，因此不会被裁。 */
  const applyZoom = useCallback((range: ZoomRange | null) => {
    const chart = chartRef.current;
    if (!chart) return;
    const n = chart.data.labels?.length ?? 0;
    const next = range ? clampRange(range, n) : null;
    const x = chart.options.scales?.x;
    const y = chart.options.scales?.y;
    if (x) {
      x.min = next?.min;
      x.max = next?.max;
    }
    if (y && yMin === undefined && yMax === undefined) {
      y.min = undefined;
      y.max = undefined;
    }
    zoomRef.current = next;
    chart.update('none');
    setZoomLabel(next ? `${next.min + 1}–${next.max + 1} / ${n}` : '全量');
  }, [yMin, yMax]);

  const zoomBy = useCallback((factor: number) => {
    const chart = chartRef.current;
    if (!chart) return;
    const n = chart.data.labels?.length ?? 0;
    if (n < 3) return;
    const cur = zoomRef.current ?? { min: 0, max: n - 1 };
    const center = (cur.min + cur.max) / 2;
    const span = Math.min(n - 1, Math.max(2, Math.round((cur.max - cur.min) * factor)));
    applyZoom({ min: center - span / 2, max: center + span / 2 });
  }, [applyZoom]);

  // 只创建一次 Chart 实例；滚轮缩放、拖拽平移都作用在实例上，不重建。
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const chart = new Chart(ctx, {
      type: 'line',
      data: { labels: [], datasets: [] },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: '#11141c',
            borderColor: '#2a3040',
            borderWidth: 1,
            titleColor: '#d8dce6',
            bodyColor: '#b0b5c0',
            callbacks: {
              label: (item) => {
                const v = item.parsed.y;
                return ` ${item.dataset.label}: ${v === null || Number.isNaN(v) ? '缺' : Number(v).toFixed(2)}`;
              },
            },
          },
        },
        scales: {
          x: {
            ticks: { color: '#8b91a1', font: { size: 12 }, maxTicksLimit: 8, maxRotation: 0 },
            grid: { color: 'rgba(255,255,255,0.04)' },
          },
          y: {
            title: { display: Boolean(yLabel), text: yLabel, color: '#8b91a1', font: { size: 12 } },
            ticks: { color: '#8b91a1', font: { size: 12 } },
            grid: {
              color: (c) =>
                (c.tick as { value: number }).value === 0 ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.04)',
            },
          },
        },
      },
    });

    chartRef.current = chart;
    canvas.style.cursor = 'grab';

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const n = chart.data.labels?.length ?? 0;
      if (n < 3) return;
      const cur = zoomRef.current ?? { min: 0, max: n - 1 };
      const anchorValue = chart.scales.x.getValueForPixel(e.offsetX);
      const anchor = Number.isFinite(anchorValue) ? Math.round(anchorValue as number) : Math.round((cur.min + cur.max) / 2);
      const factor = e.deltaY > 0 ? 1.25 : 0.8;
      const span = Math.min(n - 1, Math.max(2, Math.round((cur.max - cur.min) * factor)));
      let lo = Math.round(anchor - (anchor - cur.min) * factor);
      let hi = lo + span;
      if (lo < 0) { lo = 0; hi = span; }
      if (hi > n - 1) { hi = n - 1; lo = Math.max(0, hi - span); }
      applyZoom({ min: lo, max: hi });
    };

    let drag: { x: number; range: ZoomRange } | null = null;
    const onDown = (e: MouseEvent) => {
      if (e.button !== 0) return;
      const n = chart.data.labels?.length ?? 0;
      drag = { x: e.offsetX, range: zoomRef.current ?? { min: 0, max: Math.max(0, n - 1) } };
      canvas.style.cursor = 'grabbing';
    };
    const onMove = (e: MouseEvent) => {
      if (!drag) return;
      const width = chart.chartArea?.width || 1;
      const span = drag.range.max - drag.range.min;
      const shift = Math.round(((drag.x - e.offsetX) / width) * span);
      applyZoom({ min: drag.range.min + shift, max: drag.range.max + shift });
    };
    const onUp = () => {
      drag = null;
      canvas.style.cursor = 'grab';
    };

    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('mousedown', onDown);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);

    const wrap = wrapRef.current;
    const resize = () => chart.resize();
    const raf = requestAnimationFrame(resize);
    const observer = typeof ResizeObserver !== 'undefined' && wrap ? new ResizeObserver(resize) : null;
    observer?.observe(wrap as Element);

    return () => {
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('mousedown', onDown);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      cancelAnimationFrame(raf);
      observer?.disconnect();
      chart.destroy();
      chartRef.current = null;
    };
  }, [yLabel, applyZoom]);

  // 数据/范围变化只更新，不重建；已有缩放区间按新长度夹紧。
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    chart.data.labels = labels;
    chart.data.datasets = visible.map((s) => ({
      label: s.label,
      data: s.values,
      borderColor: s.color,
      backgroundColor: s.color,
      borderWidth: 1.6,
      borderDash: DASH[s.dash ?? 'solid'],
      pointRadius: 0,
      pointHoverRadius: 2,
      tension: 0.2,
      // 节假日单点缺失（≤2 个点）连起来，长缺口仍然断开：不插值，但不让线碎成一截一截
      spanGaps: 2,
    }));

    const yScale = chart.options.scales?.y;
    if (yScale) {
      if (yMin !== undefined) yScale.min = yMin;
      else yScale.min = undefined;
      if (yMax !== undefined) yScale.max = yMax;
      else yScale.max = undefined;
    }
    applyZoom(zoomRef.current);
    chart.resize();
  }, [labels, visible, full, yMin, yMax, applyZoom]);

  const toggle = (id: string) => {
    setHidden((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const empty = !dates.length || !series.length;
  const ctrl = 'rounded border border-[#2a3040] px-1.5 py-0.5 text-[0.75rem] text-[#aeb4c2] hover:border-[#4078ff] hover:text-[#e4e8f0]';

  return (
    <div>
      <div className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1">
        {series.map((s) => {
          const off = hidden.includes(s.id);
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => toggle(s.id)}
              title={off ? `显示 ${s.label}` : `隐藏 ${s.label}`}
              className="flex items-center gap-1 rounded border px-1.5 py-0.5 text-[0.75rem] transition-opacity"
              style={{
                borderColor: off ? '#1a1d26' : `${s.color}55`,
                color: off ? '#4d5364' : s.color,
                opacity: off ? 0.6 : 1,
              }}
            >
              <span className="inline-block h-1.5 w-1.5 rounded-full" style={{ background: off ? '#2a3040' : s.color }} />
              {s.label}
            </button>
          );
        })}
        <div className="ml-auto flex flex-wrap items-center gap-1">
          <span className="text-[0.75rem] text-[#7b8192]" title="纵轴覆盖全部数据，极值不会被裁掉">
            全量 {full.min} ~ {full.max} · 视图 {zoomLabel}
          </span>
          <button type="button" className={ctrl} onClick={() => zoomBy(0.7)} title="放大">放大</button>
          <button type="button" className={ctrl} onClick={() => zoomBy(1.4)} title="缩小">缩小</button>
          <button type="button" className={ctrl} onClick={() => applyZoom(null)} title="恢复全量视图">重置</button>
        </div>
      </div>
      <div ref={wrapRef} className="relative w-full" style={{ height: boxHeight }}>
        <canvas ref={canvasRef} />
        {empty && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-[0.75rem] text-[#8b91a1]">
            {emptyText}
          </div>
        )}
      </div>
      {!empty && <p className="mt-1 text-[0.75rem] text-[#6b7180]">滚轮缩放 · 按住拖动平移 · 点「重置」回到全量。所有极值都保留在图内，不裁剪。</p>}
    </div>
  );
});
