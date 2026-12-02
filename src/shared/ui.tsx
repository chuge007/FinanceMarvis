/**
 * 五页共用的基础视觉件。
 *
 * 统一在这里定义，避免各页面各写一套颜色和字号：
 *  - 正文字号不低于 0.75rem（1920 下实际 ≥12px）；
 *  - 涨跌用红/绿 + 正负号 + 文本，颜色不是唯一信息；
 *  - 缺失、陈旧、降级都有独立文案，不混成一个灰色「—」。
 */
import type { ReactNode } from 'react';

export type Tone = 'good' | 'warn' | 'bad' | 'neutral' | 'missing' | 'info';

const PILL: Record<Tone, string> = {
  good: 'border-[#0ca678]/40 bg-[#0ca678]/10 text-[#3dd9a4]',
  warn: 'border-[#f59e4b]/40 bg-[#f59e4b]/10 text-[#f7b267]',
  bad: 'border-[#e5484d]/40 bg-[#e5484d]/10 text-[#ff7b80]',
  neutral: 'border-[#2a3040] bg-[#151823] text-[#aeb4c2]',
  missing: 'border-[#2a3040] bg-[#12151d] text-[#7b8192]',
  info: 'border-[#4078ff]/40 bg-[#4078ff]/10 text-[#8fb0ff]',
};

const TEXT: Record<Tone, string> = {
  good: 'text-[#3dd9a4]',
  warn: 'text-[#f7b267]',
  bad: 'text-[#ff7b80]',
  neutral: 'text-[#aeb4c2]',
  missing: 'text-[#7b8192]',
  info: 'text-[#8fb0ff]',
};

export function toneText(tone: Tone): string {
  return TEXT[tone];
}

export function Pill({ tone = 'neutral', children, title }: { tone?: Tone; children: ReactNode; title?: string }) {
  return (
    <span
      title={title}
      className={`inline-flex shrink-0 items-center gap-1 rounded border px-2 py-0.5 text-[0.75rem] leading-5 ${PILL[tone]}`}
    >
      {children}
    </span>
  );
}

export function PageHeader({
  title,
  question,
  actions,
  meta,
}: {
  title: string;
  question: string;
  actions?: ReactNode;
  meta?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-[1.375rem] font-bold leading-tight text-[#e4e8f0]">{title}</h1>
        <p className="mt-1 max-w-4xl text-[0.8125rem] leading-relaxed text-[#8b91a1]">{question}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {meta}
        {actions}
      </div>
    </div>
  );
}

export function Panel({
  title,
  subtitle,
  actions,
  children,
  className = '',
  bodyClassName = '',
}: {
  title?: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={`min-w-0 rounded-[6px] border border-[#1a1d26] bg-[#0f1118] ${className}`}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1a1d26] px-4 py-2.5">
          <div className="min-w-0">
            {title && <h2 className="text-[0.9375rem] font-semibold text-[#d8dce6]">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-[0.75rem] leading-relaxed text-[#7b8192]">{subtitle}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={`p-4 ${bodyClassName}`}>{children}</div>
    </section>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="py-8 text-center text-[0.8125rem] leading-relaxed text-[#7b8192]">{children}</div>;
}

export function Button({
  children,
  onClick,
  tone = 'default',
  disabled,
  title,
  type = 'button',
}: {
  children: ReactNode;
  onClick?: () => void;
  tone?: 'default' | 'primary' | 'ghost' | 'danger';
  disabled?: boolean;
  title?: string;
  type?: 'button' | 'submit';
}) {
  const cls =
    tone === 'primary'
      ? 'bg-[#4078ff] text-white hover:brightness-110'
      : tone === 'danger'
        ? 'border border-[#e5484d]/40 bg-[#e5484d]/10 text-[#ff7b80] hover:bg-[#e5484d]/20'
        : tone === 'ghost'
          ? 'text-[#8fb0ff] hover:bg-[rgba(64,120,255,0.08)]'
          : 'border border-[#2a3040] bg-[#151823] text-[#c4c9d6] hover:border-[#3a4254] hover:text-[#e4e8f0]';
  return (
    <button
      type={type}
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={`rounded px-3 py-1.5 text-[0.8125rem] transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${cls}`}
    >
      {children}
    </button>
  );
}

export function Field({
  label,
  hint,
  children,
  className = '',
}: {
  label: string;
  hint?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={`block min-w-0 ${className}`}>
      <span className="mb-1 block text-[0.75rem] text-[#8b91a1]">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[0.75rem] leading-relaxed text-[#6b7180]">{hint}</span>}
    </label>
  );
}

export const inputCls =
  'w-full rounded border border-[#2a3040] bg-[#0b0d13] px-2.5 py-1.5 text-[0.8125rem] text-[#e4e8f0] outline-none placeholder:text-[#5b6172] focus:border-[#4078ff]';

export function Change({
  value,
  unit,
  digits = 2,
}: {
  value: number | null | undefined;
  unit: 'pct' | 'bp' | 'abs';
  digits?: number;
}) {
  if (value == null || !Number.isFinite(value)) return <span className="text-[#7b8192]">—</span>;
  const suffix = unit === 'pct' ? '%' : unit === 'bp' ? 'bp' : '';
  const d = unit === 'bp' ? 0 : digits;
  const cls = value > 0 ? 'text-[#ff7b80]' : value < 0 ? 'text-[#3dd9a4]' : 'text-[#aeb4c2]';
  return (
    <span className={`font-mono tabular-nums ${cls}`}>
      {value > 0 ? '+' : ''}
      {value.toFixed(d)}
      {suffix}
    </span>
  );
}

/** 真实数据迷你走势；调用方负责传入抽样后的点，图上不插值。 */
export function MiniSpark({
  values,
  color = '#4078ff',
  width = 132,
  height = 34,
  title = '历史走势抽样',
}: {
  values: number[];
  color?: string;
  width?: number;
  height?: number;
  title?: string;
}) {
  const clean = values.filter((v) => Number.isFinite(v));
  if (clean.length < 2) {
    return <span className="text-[0.75rem] text-[#6b7180]">点不足</span>;
  }
  const min = Math.min(...clean);
  const max = Math.max(...clean);
  const span = max - min || 1;
  const path = clean
    .map((v, i) => {
      const x = (i / (clean.length - 1)) * width;
      const y = height - 3 - ((v - min) / span) * (height - 6);
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const area = `${path} L${width},${height} L0,${height} Z`;
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      preserveAspectRatio="none"
      className="shrink-0"
      role="img"
      aria-label={title}
    >
      <title>{title}</title>
      <path d={area} fill={color} opacity="0.08" />
      <path d={path} fill="none" stroke={color} strokeWidth="1.4" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function KeyValue({ label, value, tone = 'neutral' }: { label: string; value: ReactNode; tone?: Tone }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-[#151823] py-1.5 last:border-0">
      <span className="shrink-0 text-[0.75rem] text-[#8b91a1]">{label}</span>
      <span className={`text-right text-[0.8125rem] font-mono tabular-nums ${toneText(tone)}`}>{value}</span>
    </div>
  );
}

export function Divider() {
  return <div className="my-2 h-px bg-[#1a1d26]" />;
}

export function SourceLine({ source, asOf, coverage, note }: { source?: string; asOf?: string | null; coverage?: string; note?: string }) {
  return (
    <p className="text-[0.75rem] leading-relaxed text-[#6b7180]">
      来源 {source ?? '—'} · 数据日期 {asOf ?? '—'}
      {coverage ? ` · 覆盖 ${coverage}` : ''}
      {note ? ` · ${note}` : ''}
    </p>
  );
}

export function ExternalIcon() {
  return <span aria-hidden="true" className="text-[0.75rem]">↗</span>;
}

export function Arrow({ direction }: { direction: 'up' | 'down' | 'flat' }) {
  return <span aria-hidden="true">{direction === 'up' ? '▲' : direction === 'down' ? '▼' : '—'}</span>;
}
