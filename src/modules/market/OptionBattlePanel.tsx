/**
 * 期权多空战场：单标的的 strike 级 Call/Put 持仓、墙位、Max Pain、偏斜与异常成交。
 *
 * 视觉上先给「战场」——同一行权价左右两侧的 Call/Put OI（或成交量），
 * 再给关键价位与交易员解读；不把所有数字塞成一张表。
 */
import { useMemo, useState } from 'react';
import { useOptionChain } from '../../core/data/hooks';
import {
  analyzeOptionBattle,
  formatMoney,
  type OptionBattle,
  type OptionFlowRow,
} from '../../core/market/optionBattle';
import type { Tone } from '../../core/market/capitalStructure';
import { Empty, Panel, Pill } from '../../shared/ui';

const TONE_TEXT: Record<Tone, string> = {
  good: 'text-[#3dd9a4]',
  warn: 'text-[#f7b267]',
  bad: 'text-[#ff7b80]',
  neutral: 'text-[#aeb4c2]',
  info: 'text-[#8fb0ff]',
  missing: 'text-[#7b8192]',
};

const TONE_PILL: Record<Tone, 'good' | 'warn' | 'bad' | 'neutral' | 'info' | 'missing'> = {
  good: 'good',
  warn: 'warn',
  bad: 'bad',
  neutral: 'neutral',
  info: 'info',
  missing: 'missing',
};

function pct(v: number | null | undefined, digits = 1): string {
  return v == null || !Number.isFinite(v) ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(digits)}%`;
}

function iv(v: number | null | undefined): string {
  return v == null || !Number.isFinite(v) ? '—' : `${(v * 100).toFixed(1)}%`;
}

function fmtTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? d.toLocaleString('zh-CN', { hour12: false }) : iso;
}

function num(v: number | null | undefined, digits = 0): string {
  return v == null || !Number.isFinite(v) ? '—' : v.toLocaleString('en-US', { maximumFractionDigits: digits });
}

export function OptionBattlePanel({
  symbol,
  compact = false,
  expiries: expiryCount = 3,
  title = '期权多空战场',
}: {
  symbol: string;
  compact?: boolean;
  expiries?: number;
  title?: string;
}) {
  const chain = useOptionChain(symbol, expiryCount, true);
  const [expiryIndex, setExpiryIndex] = useState(0);
  const battle = useMemo(() => analyzeOptionBattle(chain.data?.chain, expiryIndex), [chain.data, expiryIndex]);

  if (chain.isLoading) {
    return (
      <Panel title={title} subtitle="从 Nasdaq / Yahoo 取延迟期权链；OI、IV、到期日逐项标注。">
        <Empty>正在取 {symbol} 的期权链…</Empty>
      </Panel>
    );
  }
  if (chain.isError) {
    return (
      <Panel title={title} subtitle="只有真实期权链才展示；取不到时明确写原因。">
        <Empty>{`${symbol} 期权链不可得：${(chain.error as Error)?.message ?? '数据服务不可达'}`}</Empty>
      </Panel>
    );
  }
  if (!battle.available) {
    return (
      <Panel title={title} subtitle="只有真实期权链才展示；取不到时明确写原因。">
        <Empty>{`${symbol} 没有可用期权链（可能没有上市期权，或上游未返回）。`}</Empty>
      </Panel>
    );
  }

  const expiries = chain.data?.chain.expirations ?? [];
  return (
    <Panel
      title={title.includes(symbol) ? title : `${title} · ${symbol}`}
      subtitle={`${battle.expiry ?? '—'} 到期（${battle.dte ?? '—'} 天）· 现货 ${battle.spot?.toFixed(2) ?? '—'} · ${battle.dataQuality}`}
      actions={
        <div className="flex flex-wrap items-center gap-1">
          {expiries.slice(0, 3).map((e, i) => (
            <button
              key={e.date}
              onClick={() => setExpiryIndex(i)}
              className={`rounded px-2 py-1 text-[0.75rem] ${i === expiryIndex ? 'bg-[#4078ff] text-white' : 'border border-[#2a3040] text-[#aeb4c2]'}`}
            >
              {e.date.slice(5)}
            </button>
          ))}
          <Pill tone={battle.walls.basis === 'oi' ? 'good' : 'warn'}>
            {battle.walls.basis === 'oi' ? 'OI 可用' : 'OI 不可靠，用成交量'}
          </Pill>
        </div>
      }
    >
      <div className="grid gap-2 sm:grid-cols-3 xl:grid-cols-6">
        <Stat label="P/C 持仓" value={battle.totals.pcOi == null ? '—' : battle.totals.pcOi.toFixed(2)} note={`Call ${num(battle.totals.callOi)} / Put ${num(battle.totals.putOi)}`} />
        <Stat label="P/C 成交" value={battle.totals.pcVolume == null ? '—' : battle.totals.pcVolume.toFixed(2)} note={`Call ${num(battle.totals.callVolume)} / Put ${num(battle.totals.putVolume)}`} />
        <Stat label="Put/Call 权利金" value={battle.premium.pc == null ? '—' : battle.premium.pc.toFixed(2)} note={`Call ${formatMoney(battle.premium.call)} / Put ${formatMoney(battle.premium.put)}`} />
        <Stat label="Max Pain" value={battle.maxPain == null ? '—' : battle.maxPain.toFixed(2)} note={battle.maxPainDistancePct == null ? 'OI 不足' : `距现货 ${pct(battle.maxPainDistancePct)}`} tone={battle.maxPainDistancePct != null && Math.abs(battle.maxPainDistancePct) >= 2 ? 'info' : 'neutral'} />
        <Stat label="到期 1σ" value={battle.expectedMove == null ? '—' : `±${battle.expectedMove.pct.toFixed(1)}%`} note={battle.expectedMove == null ? '跨式/IV 不可得' : `${battle.expectedMove.low.toFixed(2)} – ${battle.expectedMove.high.toFixed(2)}`} tone="info" />
        <Stat label="偏斜（Put IV − Call IV）" value={battle.skew.diffPct == null ? '—' : `${battle.skew.diffPct >= 0 ? '+' : ''}${battle.skew.diffPct.toFixed(1)}`} note={battle.skew.label} tone={battle.skew.diffPct != null && Math.abs(battle.skew.diffPct) >= 5 ? 'warn' : 'neutral'} />
      </div>

      <div className="mt-3 grid gap-3 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        <div className="rounded border border-[#1a1d26] bg-[#0b0d13] p-2">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[0.75rem]">
            <span className="text-[#c4c9d6]">行权价两侧的 Call / Put {battle.walls.basis === 'oi' ? '未平仓' : '成交量'}</span>
            <span className="text-[#6b7180]">左：Put（绿） · 右：Call（红） · ◆ Max Pain · 现货线高亮</span>
          </div>
          <BattleLadder battle={battle} compact={compact} />
        </div>

        <div className="space-y-2">
          <PriceLevels battle={battle} />
          {!compact && <TermStructure battle={battle} />}
        </div>
      </div>

      {!compact && (
        <div className="mt-3 overflow-x-auto">
          <div className="mb-1 flex items-center justify-between gap-2">
            <h3 className="text-[0.8125rem] text-[#c4c9d6]">异常成交 / 权利金最大的合约</h3>
            <span className="text-[0.75rem] text-[#6b7180]">权利金 = 中间价 × 成交量 × 100；只用于找战场，不是方向推荐</span>
          </div>
          {battle.flows.length ? (
            <table className="w-full min-w-[52rem] border-collapse text-[0.8125rem]">
              <thead>
                <tr className="border-b border-[#2a3040] text-left text-[0.75rem] text-[#7b8192]">
                  <th className="py-1.5 pr-3 font-normal">方向</th>
                  <th className="py-1.5 pr-3 text-right font-normal">行权价</th>
                  <th className="py-1.5 pr-3 text-right font-normal">成交量</th>
                  <th className="py-1.5 pr-3 text-right font-normal">OI</th>
                  <th className="py-1.5 pr-3 text-right font-normal">成交/OI</th>
                  <th className="py-1.5 pr-3 text-right font-normal">IV</th>
                  <th className="py-1.5 pr-3 text-right font-normal">权利金</th>
                  <th className="py-1.5 font-normal">解读</th>
                </tr>
              </thead>
              <tbody>
                {battle.flows.map((f) => <FlowRow key={`${f.side}-${f.strike}`} row={f} spot={battle.spot} />)}
              </tbody>
            </table>
          ) : <Empty>没有达到权利金门槛的成交。</Empty>}
        </div>
      )}

      {!compact && battle.signals.length > 0 && (
        <div className="mt-3 grid gap-2 xl:grid-cols-2">
          {battle.signals.map((s) => (
            <div key={s.id} className="rounded border border-[#1a1d26] bg-[#0b0d13] p-2.5">
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-[0.8125rem] font-semibold text-[#d8dce6]">{s.title}</h3>
                <Pill tone={TONE_PILL[s.tone]}>{s.severity === 3 ? '高' : s.severity === 2 ? '中' : '低'}</Pill>
              </div>
              <ul className="mt-1 space-y-0.5 text-[0.75rem] leading-relaxed text-[#aeb4c2]">
                {s.evidence.map((e) => <li key={e}>· {e}</li>)}
              </ul>
              <p className="mt-1 text-[0.75rem] leading-relaxed text-[#c4c9d6]">{s.meaning}</p>
              <p className="mt-1 text-[0.75rem] leading-relaxed text-[#7b8192]">确认：{s.confirm}　否证：{s.invalidate}</p>
            </div>
          ))}
        </div>
      )}

      <div className="mt-3 rounded border border-[#1a1d26] bg-[#0f1118] px-3 py-2 text-[0.8125rem] leading-relaxed text-[#c4c9d6]">
        {battle.reading}
      </div>
      <p className="mt-1 text-[0.75rem] leading-relaxed text-[#6b7180]">
        {battle.caveat} 数据源 {chain.data?.meta?.source ?? '—'} · 采集 {fmtTime(chain.data?.meta?.asOf)} · 链时间 {fmtTime(chain.data?.chain.fetchedAt)}
      </p>
    </Panel>
  );
}

function Stat({ label, value, note, tone = 'neutral' }: { label: string; value: string; note: string; tone?: Tone }) {
  return (
    <div className="rounded border border-[#1a1d26] bg-[#0b0d13] p-2">
      <div className="text-[0.75rem] text-[#7b8192]">{label}</div>
      <div className={`font-mono text-[1.05rem] font-semibold ${TONE_TEXT[tone]}`}>{value}</div>
      <div className="mt-0.5 text-[0.75rem] leading-relaxed text-[#6b7180]">{note}</div>
    </div>
  );
}

function BattleLadder({ battle, compact }: { battle: OptionBattle; compact: boolean }) {
  const basis = battle.walls.basis;
  const max = Math.max(
    1,
    ...battle.strikes.map((s) => basis === 'oi'
      ? Math.max(s.callOi, s.putOi)
      : Math.max(s.callVolume, s.putVolume)),
  );
  const spot = battle.spot ?? 0;
  const maxPain = battle.maxPain;
  const callWall = battle.walls.call?.strike;
  const putWall = battle.walls.put?.strike;
  const candidates = battle.strikes.filter((s) => (s.callOi + s.putOi + s.callVolume + s.putVolume) > 0).filter((s) => {
    const within = spot > 0 ? Math.abs(s.strike - spot) / spot <= (compact ? 0.08 : 0.12) : true;
    return within || s.strike === maxPain || s.strike === callWall || s.strike === putWall;
  });
  const nearest = [...candidates]
    .sort((a, b) => Math.abs(a.strike - spot) - Math.abs(b.strike - spot))
    .slice(0, compact ? 11 : 17);
  const keep = new Set(nearest.map((s) => s.strike));
  if (maxPain != null) keep.add(maxPain);
  if (callWall != null) keep.add(callWall);
  if (putWall != null) keep.add(putWall);
  const rows = battle.strikes
    .filter((s) => keep.has(s.strike))
    .sort((a, b) => b.strike - a.strike)
    .slice(0, compact ? 13 : 20);

  if (!rows.length) return <Empty>没有可画的行权价。</Empty>;
  const nearestSpot = rows.reduce((best, r) => Math.abs(r.strike - spot) < Math.abs(best - spot) ? r.strike : best, rows[0].strike);

  return (
    <div className="space-y-1">
      {rows.map((r) => {
        const put = basis === 'oi' ? r.putOi : r.putVolume;
        const call = basis === 'oi' ? r.callOi : r.callVolume;
        const isSpot = r.strike === nearestSpot;
        const isMaxPain = maxPain != null && r.strike === maxPain;
        const isCallWall = callWall != null && r.strike === callWall;
        const isPutWall = putWall != null && r.strike === putWall;
        return (
          <div key={r.strike} className={`grid grid-cols-[1fr_4.5rem_1fr] items-center gap-1 rounded px-1 ${isSpot ? 'bg-[#4078ff]/10 ring-1 ring-[#4078ff]/30' : ''}`}>
            <div className="flex items-center justify-end gap-1">
              <span className="w-12 shrink-0 text-right font-mono text-[0.75rem] text-[#3dd9a4]">{put > 0 ? num(put) : ''}</span>
              <div className="h-3 w-full rounded-l bg-[#151823]">
                <div className="ml-auto h-full rounded-l bg-[#0ca678]" style={{ width: `${Math.min(100, (put / max) * 100)}%` }} />
              </div>
            </div>
            <div className={`text-center font-mono text-[0.75rem] ${isSpot ? 'text-[#8fb0ff]' : 'text-[#aeb4c2]'}`}>
              {isCallWall ? 'C ' : isPutWall ? 'P ' : ''}{r.strike}{isMaxPain ? ' ◆' : ''}
            </div>
            <div className="flex items-center gap-1">
              <div className="h-3 w-full rounded-r bg-[#151823]">
                <div className="h-full rounded-r bg-[#e5484d]" style={{ width: `${Math.min(100, (call / max) * 100)}%` }} />
              </div>
              <span className="w-12 shrink-0 font-mono text-[0.75rem] text-[#ff7b80]">{call > 0 ? num(call) : ''}</span>
            </div>
          </div>
        );
      })}
      <div className="mt-1 flex flex-wrap gap-3 text-[0.75rem] text-[#6b7180]">
        <span>◆ Max Pain</span>
        <span>C = Call 墙</span>
        <span>P = Put 墙</span>
        <span>高亮行 = 最接近现货的行权价</span>
      </div>
    </div>
  );
}

function PriceLevels({ battle }: { battle: OptionBattle }) {
  return (
    <div className="rounded border border-[#1a1d26] bg-[#0b0d13] p-2">
      <h3 className="mb-1 text-[0.8125rem] text-[#c4c9d6]">关键价位（从上到下）</h3>
      <div className="space-y-1">
        {battle.levels.map((l) => (
          <div key={l.kind} className="flex items-center justify-between gap-2 border-b border-[#151823] py-1 text-[0.75rem] last:border-0">
            <span className={TONE_TEXT[l.tone]}>{l.label}</span>
            <span className="font-mono text-[#aeb4c2]">{l.distancePct == null ? '—' : pct(l.distancePct)}</span>
            <span className="max-w-[9rem] truncate text-[#6b7180]" title={l.note}>{l.note}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function TermStructure({ battle }: { battle: OptionBattle }) {
  const rows = battle.term.filter((t) => t.atmIv != null);
  return (
    <div className="rounded border border-[#1a1d26] bg-[#0b0d13] p-2">
      <h3 className="mb-1 text-[0.8125rem] text-[#c4c9d6]">ATM IV 期限结构</h3>
      {rows.length ? rows.map((t) => (
        <div key={t.date} className="flex items-center justify-between gap-2 border-b border-[#151823] py-1 text-[0.75rem] last:border-0">
          <span className="text-[#aeb4c2]">{t.date}</span>
          <span className="text-[#6b7180]">{t.dte} 天</span>
          <span className="font-mono text-[#d8dce6]">{iv(t.atmIv)}</span>
        </div>
      )) : <p className="text-[0.75rem] text-[#6b7180]">IV 不可得。</p>}
    </div>
  );
}

function FlowRow({ row, spot }: { row: OptionFlowRow; spot: number | null }) {
  const isCall = row.side === 'call';
  const moneyness = spot ? ((row.strike - spot) / spot) * 100 : null;
  return (
    <tr className="border-b border-[#151823] last:border-0">
      <td className={`py-1.5 pr-3 ${isCall ? 'text-[#ff7b80]' : 'text-[#3dd9a4]'}`}>{isCall ? 'Call' : 'Put'}</td>
      <td className="py-1.5 pr-3 text-right font-mono text-[#d8dce6]">
        {row.strike}
        {moneyness != null && <span className="ml-1 text-[0.75rem] text-[#6b7180]">{pct(moneyness)}</span>}
      </td>
      <td className="py-1.5 pr-3 text-right font-mono text-[#aeb4c2]">{num(row.volume)}</td>
      <td className="py-1.5 pr-3 text-right font-mono text-[#aeb4c2]">{num(row.openInterest)}</td>
      <td className="py-1.5 pr-3 text-right font-mono text-[#d8dce6]">{row.volOi == null ? '—' : row.volOi.toFixed(2)}</td>
      <td className="py-1.5 pr-3 text-right font-mono text-[#d8dce6]">{iv(row.iv)}</td>
      <td className="py-1.5 pr-3 text-right font-mono text-[#d8dce6]">{formatMoney(row.premium)}</td>
      <td className="py-1.5 text-[0.75rem] text-[#8b91a1]">{row.note}</td>
    </tr>
  );
}
