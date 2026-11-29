import { memo } from 'react';
import { SourceBadge } from '../../shared/components/SourceBadge';
import { useFactors } from '../../core/data/hooks';
import { usePositioningStore } from '../../stores/usePositioningStore';

type Asset = 'stock' | 'option' | 'future' | 'etf';
type Dimension = 'trade' | 'flow' | 'position' | 'macro' | 'micro';

const ASSETS: { id: Asset; label: string }[] = [
  { id: 'stock', label: '股票' },
  { id: 'option', label: '期权' },
  { id: 'future', label: '期货' },
  { id: 'etf', label: 'ETF' },
];

const DIMS: { id: Dimension; label: string }[] = [
  { id: 'trade', label: '交易情况' },
  { id: 'flow', label: '资金流动' },
  { id: 'position', label: '仓位分布' },
  { id: 'macro', label: '宏观背景' },
  { id: 'micro', label: '微观结构' },
];

const FACTOR_IDS = ['cn:sector-flow', 'cn:index:sh000300', 'fred:DGS10', 'fred:BAMLH0A0HYM2', 'cn:breadth'];

function cellFor(asset: Asset, dim: Dimension, value: string, asOf: string): { text: string; quality: 'real' | 'missing'; note: string } {
  if (asset === 'etf' && dim === 'flow') {
    return { text: '缺', quality: 'missing', note: 'ETF 净流入无免密接口，禁止反推' };
  }
  if (asset === 'future' && dim === 'position') {
    return { text: '缺', quality: 'missing', note: 'COT 需 CFTC_APP_TOKEN；周频滞后' };
  }
  if (asset === 'option' && dim === 'trade') {
    return { text: value || '缺', quality: value ? 'real' : 'missing', note: 'CBOE 成交量/OI · 当日值' };
  }
  if (asset === 'stock' && dim === 'flow') {
    return { text: value || '缺', quality: value ? 'real' : 'missing', note: '板块主力净流入 · 亿元' };
  }
  if (dim === 'macro') {
    return { text: value || '缺', quality: value ? 'real' : 'missing', note: '利率与信用环境' };
  }
  if (dim === 'micro') {
    return { text: value || '缺', quality: value ? 'real' : 'missing', note: '宽度/情绪/分化' };
  }
  return { text: '缺', quality: 'missing', note: '当前无稳定主源' };
}

export const AssetDimensionMatrix = memo(function AssetDimensionMatrix() {
  const factors = useFactors(FACTOR_IDS);
  const options = usePositioningStore((s) => s.options);
  const find = (id: string) => factors.data?.factors.find((f) => f.id === id)?.value;
  const pcr = options?.ratios.find((r) => r.key === 'TOTAL PUT/CALL RATIO')?.value;

  const fmt = (n: number | null | undefined) => n == null ? '' : n.toFixed(2);

  return (
    <div className="space-y-3">
      <div>
        <h2 className="text-[1.125rem] font-semibold text-[#d8dce6]">资产 × 维度矩阵</h2>
        <p className="mt-1 text-[0.75rem] text-[#636878]">
          格子只放事实与来源，不放操作建议。点击格子可进入标的穿透页。
        </p>
      </div>
      <div className="overflow-x-auto rounded-[5px] border border-[#1a1d26]">
        <table className="w-full min-w-[900px] border-collapse text-left">
          <thead>
            <tr className="bg-[#0f1118]">
              <th className="border-b border-[#1a1d26] px-3 py-2 text-[0.75rem] font-semibold text-[#636878]">资产 \ 维度</th>
              {DIMS.map((d) => (
                <th key={d.id} className="border-b border-[#1a1d26] px-3 py-2 text-[0.75rem] font-semibold text-[#636878]">{d.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ASSETS.map((a) => (
              <tr key={a.id} className="bg-[#0b0e14]">
                <td className="border-b border-[#151823] px-3 py-2 text-[0.8125rem] font-semibold text-[#d8dce6]">{a.label}</td>
                {DIMS.map((d) => {
                  const base = a.id === 'option' && d.id === 'position' ? fmt(pcr)
                    : d.id === 'flow' ? fmt(find('cn:sector-flow'))
                    : d.id === 'macro' ? fmt(find('fred:DGS10'))
                    : fmt(find('cn:breadth'));
                  const cell = cellFor(a.id, d.id, base, '');
                  return (
                    <td key={d.id} className="border-b border-[#151823] px-3 py-2 align-top">
                      <div className="flex items-center justify-between gap-2">
                        <span className={`font-mono text-[0.8125rem] ${cell.quality === 'missing' ? 'text-[#f5a524]' : 'text-[#d8dce6]'}`}>
                          {cell.text}
                        </span>
                        <SourceBadge kind={cell.quality} />
                      </div>
                      <div className="mt-1 text-[0.75rem] text-[#4d5364]">{cell.note}</div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
});
