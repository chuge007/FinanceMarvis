import { memo, useState } from 'react';
import { SourceBadge } from '../../shared/components/SourceBadge';
import { dbService } from '../../services/storage/indexedDB';

const EXTERNAL_LINKS = [
  { label: 'ETF.com', url: 'https://www.etf.com/etfanalytics/etf-fund-flows' },
  { label: 'ETFdb', url: 'https://etfdb.com/etf-flows/' },
];

interface ParsedRow {
  date: string;
  symbol: string;
  name: string;
  netFlow: number;
  unit: string;
  sourceUrl: string;
}

export const EtfFlowImportPanel = memo(function EtfFlowImportPanel() {
  const [rows, setRows] = useState<ParsedRow[]>([]);
  const [error, setError] = useState('');

  const onFile = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result ?? '');
      const lines = text.split(/\r?\n/).filter((l) => l.trim());
      if (lines.length === 0) {
        setError('CSV 为空');
        return;
      }
      const header = lines[0].split(',').map((s) => s.trim().toLowerCase());
      const need = ['date', 'symbol', 'name', 'netflow', 'unit', 'sourceurl'];
      const missing = need.filter((k) => !header.includes(k));
      if (missing.length > 0) {
        setError(`缺少列：${missing.join(', ')}。必需列：${need.join(', ')}`);
        return;
      }
      const idx = (k: string) => header.indexOf(k);
      const parsed: ParsedRow[] = [];
      for (let i = 1; i < lines.length; i++) {
        const cols = lines[i].split(',');
        const netFlow = Number(cols[idx('netflow')]);
        if (!Number.isFinite(netFlow)) continue;
        parsed.push({
          date: cols[idx('date')]?.trim() ?? '',
          symbol: cols[idx('symbol')]?.trim() ?? '',
          name: cols[idx('name')]?.trim() ?? '',
          netFlow,
          unit: cols[idx('unit')]?.trim() ?? '',
          sourceUrl: cols[idx('sourceurl')]?.trim() ?? '',
        });
      }
      setRows(parsed);
      setError('');
    };
    reader.readAsText(file);
  };

  const save = async () => {
    if (rows.length === 0) return;
    await dbService.saveEtfFlows(rows);
    setRows([]);
  };

  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-[1.125rem] font-semibold text-[#d8dce6]">ETF 净流入 · 外部核对</h2>
          <p className="mt-1 text-[0.75rem] text-[#636878]">
            净流入无免密稳定公开接口。本工具不内置估算，不按价格或份额反推。
          </p>
        </div>
        <SourceBadge kind="missing" />
      </div>

      <div className="flex flex-wrap gap-2">
        {EXTERNAL_LINKS.map((l) => (
          <a
            key={l.url}
            href={l.url}
            target="_blank"
            rel="noreferrer"
            className="rounded border border-[#4078ff]/30 bg-[#4078ff]/10 px-3 py-1.5 text-[0.75rem] text-[#4078ff] hover:bg-[#4078ff]/20"
          >
            {l.label} ↗
          </a>
        ))}
      </div>

      <div className="rounded-[5px] border border-[#1a1d26] bg-[#0f1118] p-3">
        <label className="block text-[0.8125rem] text-[#b0b5c0]">
          导入 CSV（列：date, symbol, name, netFlow, unit, sourceUrl）
          <input
            type="file"
            accept=".csv,text/csv"
            onChange={(e) => onFile(e.target.files?.[0])}
            className="mt-2 block w-full text-[0.75rem] text-[#636878] file:mr-2 file:cursor-pointer file:rounded file:border-0 file:bg-[#4078ff]/20 file:px-3 file:py-1.5 file:text-[#4078ff] hover:file:bg-[#4078ff]/30"
          />
        </label>
        {error && <p className="mt-2 text-[0.75rem] text-[#e5484d]">{error}</p>}
        {rows.length > 0 && (
          <div className="mt-3">
            <div className="text-[0.75rem] text-[#30a46c]">已解析 {rows.length} 行</div>
            <button
              onClick={save}
              className="mt-2 cursor-pointer rounded bg-[#30a46c] px-3 py-1.5 text-[0.75rem] font-bold text-[#0b0e14] hover:bg-[#3fbf7c]"
            >
              保存到本地台账
            </button>
          </div>
        )}
      </div>
    </div>
  );
});
