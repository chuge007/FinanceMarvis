/**
 * 组合台账：真实手工持仓，统一存本机工作区（SQLite，服务不可达时降级 localStorage）。
 *
 * 四条硬规则：
 *  - 没有持仓就是空，不注入默认 10 万现金、不生成虚拟组合；
 *  - 现金默认 0（未录入），总资产 = 持仓市值 + 手工录入现金；
 *  - 价格优先真实行情；行情缺失时用明确标注的手工估值；
 *  - 当日盈亏缺上一收盘就是 null，不写 0。
 */
import { create } from 'zustand';
import { deleteWorkspace, listWorkspace, putWorkspace, workspaceStorageNote } from '../services/workspace';
import { dbService } from '../services/storage/indexedDB';
import { resolveQuotes, type ResolvedQuote } from '../services/marketPrice';
import { positionMetrics, summarizePortfolio, realizedPnl } from '../core/portfolio/valuation';
import type { NavPoint } from '../core/risk/portfolioRisk';

export type PositionMarket = 'CN' | 'US' | 'HK' | 'CRYPTO' | 'OTHER';
export type AssetClass = 'stock' | 'etf' | 'option' | 'future' | 'bond' | 'crypto' | 'other';
export type PriceMode = 'auto' | 'manual';

export interface Position {
  id: string;
  symbol: string;
  name: string;
  quantity: number;
  avgCost: number;
  /** 手工估值；真实行情缺失时使用。 */
  manualPrice: number | null;
  priceMode: PriceMode;
  /** 当前行情，不落库；加载时重新解析。 */
  quote: ResolvedQuote | null;
  /** 展示价：auto 时来自 quote，manual/缺行情时来自 manualPrice。 */
  currentPrice: number;
  market: PositionMarket;
  currency: string;
  /** 手动录入的「换算到本位币 CNY」汇率；缺则跨币种合计标记为不可比。 */
  fxToBase?: number | null;
  assetClass: AssetClass;
  sector?: string;
  thesis?: string;
  asOf?: string;
  targetWeight?: number;
  /** 止损/止盈价：风控门禁与组合热度使用；缺省表示未设置，不写 0。 */
  stopLoss?: number | null;
  takeProfit?: number | null;
  source?: 'manual' | 'broker-readonly';
  createdAt: number;
  updatedAt: number;
  /** 派生字段，读取时统一重算，不落库。 */
  pnl: number;
  pnlPercent: number;
  marketValue: number;
  costBasis: number;
  weight: number;
  dayPnL: number | null;
  dayPnLPercent: number | null;
  priceSource: string;
  priceAsOf: string | null;
  quoteStale: boolean;
  quoteMissing: string[];
}

export interface PortfolioSummary {
  totalValue: number;
  totalCost: number;
  totalPnL: number;
  totalPnLPercent: number;
  dayPnL: number | null;
  dayPnLPercent: number | null;
  cash: number;
  totalAssets: number;
  positionCount: number;
  winRate: number;
  /** true 表示没有足够数据计算，0 不是真实读数 */
  dayPnLUnavailable: boolean;
  dayPnLUnavailableReason: string | null;
  winRateUnavailable: boolean;
  /** 跨币种但未取得汇率：合计不可直接比较。 */
  mixedCurrencyUnconverted: boolean;
  fxMissingCurrencies: string[];
  baseCurrency: string;
}

export interface PositionInput {
  symbol: string;
  name?: string;
  quantity: number;
  avgCost: number;
  /** 手工估值/兼容旧字段；auto 模式下只作为行情缺失时的兜底。 */
  currentPrice?: number;
  manualPrice?: number | null;
  priceMode?: PriceMode;
  market?: PositionMarket;
  currency?: string;
  fxToBase?: number | null;
  assetClass?: AssetClass;
  sector?: string;
  thesis?: string;
  asOf?: string;
  targetWeight?: number;
  stopLoss?: number | null;
  takeProfit?: number | null;
  /** 来自券商只读同步的持仓与手工台账区分，避免把只读快照误当手工录入。 */
  source?: 'manual' | 'broker-readonly';
}

export interface TradeRecord {
  id: string;
  symbol: string;
  name?: string;
  market?: PositionMarket;
  currency?: string;
  type: 'buy' | 'sell';
  quantity: number;
  price: number;
  amount: number;
  fee: number;
  /** 费用拆分（可选）：佣金、印花税、过户费；fee 为合计。 */
  feeBreakdown?: { commission?: number; stampDuty?: number; transferFee?: number };
  timestamp: number;
  note?: string;
  planId?: string;
  realizedPnl?: number;
  schemaVersion: 1;
}

export interface TradeInput {
  symbol: string;
  name?: string;
  market?: PositionMarket;
  currency?: string;
  type: 'buy' | 'sell';
  quantity: number;
  price: number;
  fee?: number;
  feeBreakdown?: { commission?: number; stampDuty?: number; transferFee?: number };
  timestamp?: number;
  note?: string;
  planId?: string;
}

export interface CorporateAction {
  id: string;
  symbol: string;
  /** dividend=每股现金分红；split=拆股比例（新股/旧股，例如 2 表示 1 拆 2）。 */
  type: 'dividend' | 'split';
  date: string;
  value: number;
  note?: string;
  createdAt: number;
  schemaVersion: 1;
}

interface PortfolioState {
  positions: Position[];
  cash: number;
  summary: PortfolioSummary;
  trades: TradeRecord[];
  actions: CorporateAction[];
  nav: NavPoint[];
  loading: boolean;
  quotesLoading: boolean;
  error: string | null;
  quotesError: string | null;
  quotesAsOf: string | null;
  storageNote: string;

  loadPositions: () => Promise<void>;
  refreshQuotes: () => Promise<void>;
  addPosition: (input: PositionInput) => Promise<void>;
  updatePosition: (id: string, updates: Partial<PositionInput>) => Promise<void>;
  removePosition: (id: string) => Promise<void>;
  setCash: (value: number) => Promise<void>;
  importCsv: (text: string) => Promise<{ added: number; rejected: string[] }>;
  replaceAll: (positions: PositionInput[], cash?: number) => Promise<void>;
  updatePrice: (symbol: string, price: number) => void;
  addTrade: (input: TradeInput) => Promise<TradeRecord>;
  addCorporateAction: (input: Omit<CorporateAction, 'id' | 'createdAt' | 'schemaVersion'>) => Promise<void>;
  executeTrade: (trade: Omit<TradeRecord, 'id' | 'timestamp'>) => Promise<void>;
  loadTrades: () => Promise<void>;
  loadNav: () => Promise<void>;
  recordNav: (date?: string) => Promise<{ ok: boolean; reason?: string }>;
  calculateSummary: () => void;
}

const CASH_ID = 'portfolio.cash';

type StoredPosition = Omit<
  Position,
  | 'pnl'
  | 'pnlPercent'
  | 'marketValue'
  | 'costBasis'
  | 'weight'
  | 'dayPnL'
  | 'dayPnLPercent'
  | 'priceSource'
  | 'priceAsOf'
  | 'quoteStale'
  | 'quoteMissing'
  | 'quote'
  | 'currentPrice'
> & { schemaVersion?: number };

function emptySummary(): PortfolioSummary {
  return {
    totalValue: 0,
    totalCost: 0,
    totalPnL: 0,
    totalPnLPercent: 0,
    dayPnL: null,
    dayPnLPercent: null,
    cash: 0,
    totalAssets: 0,
    positionCount: 0,
    winRate: 0,
    dayPnLUnavailable: true,
    dayPnLUnavailableReason: '没有持仓',
    winRateUnavailable: true,
    mixedCurrencyUnconverted: false,
    fxMissingCurrencies: [],
    baseCurrency: 'CNY',
  };
}

function normalizeMarket(value: unknown): PositionMarket {
  const text = String(value ?? '').toUpperCase();
  if (text === 'CN' || text === 'A股' || text.includes('沪') || text.includes('深')) return 'CN';
  if (text === 'US' || text === '美股') return 'US';
  if (text === 'HK' || text === '港股') return 'HK';
  if (text === 'CRYPTO' || text === '加密') return 'CRYPTO';
  return 'OTHER';
}

function defaultCurrency(market: PositionMarket): string {
  return market === 'CN' ? 'CNY' : market === 'HK' ? 'HKD' : market === 'CRYPTO' ? 'USDT' : 'USD';
}

function num(value: unknown): number | null {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function enrich(raw: StoredPosition, quote: ResolvedQuote | null, totalValue: number): Position {
  const m = positionMetrics({
    quantity: raw.quantity,
    avgCost: raw.avgCost,
    manualPrice: raw.manualPrice,
    priceMode: raw.priceMode,
    quote,
  });
  return {
    ...raw,
    quote,
    currentPrice: m.price,
    marketValue: m.marketValue,
    costBasis: m.costBasis,
    pnl: m.pnl,
    pnlPercent: m.pnlPercent,
    weight: totalValue > 0 ? (m.marketValue / totalValue) * 100 : 0,
    dayPnL: m.dayPnL,
    dayPnLPercent: m.dayPnLPercent,
    priceSource: m.priceSource,
    priceAsOf: m.priceAsOf,
    quoteStale: m.quoteStale,
    quoteMissing: m.missing,
  };
}

function recalc(positions: Position[], cash: number): { positions: Position[]; summary: PortfolioSummary } {
  const metrics = summarizePortfolio({
    positions: positions.map((p) => ({
      id: p.id,
      quantity: p.quantity,
      avgCost: p.avgCost,
      manualPrice: p.manualPrice,
      priceMode: p.priceMode,
      quote: p.quote,
      currency: p.currency,
      fxToBase: p.fxToBase,
    })),
    cash,
  });
  const next = positions.map((p) => enrich(p, p.quote, metrics.totalValue));
  return {
    positions: next,
    summary: {
      totalValue: metrics.totalValue,
      totalCost: metrics.totalCost,
      totalPnL: metrics.totalPnL,
      totalPnLPercent: metrics.totalPnLPercent,
      dayPnL: metrics.dayPnL,
      dayPnLPercent: metrics.dayPnLPercent,
      cash: metrics.cash,
      totalAssets: metrics.totalAssets,
      positionCount: metrics.positionCount,
      winRate: 0,
      dayPnLUnavailable: metrics.dayPnLUnavailable,
      dayPnLUnavailableReason: metrics.dayPnLUnavailableReason,
      winRateUnavailable: true,
      mixedCurrencyUnconverted: metrics.mixedCurrencyUnconverted,
      fxMissingCurrencies: metrics.fxMissingCurrencies,
      baseCurrency: metrics.baseCurrency,
    },
  };
}

function hydrate(payload: Partial<StoredPosition> & Record<string, unknown>, id: string, rowUpdatedAt: number): Position {
  const market = normalizeMarket(payload.market);
  const avgCost = num(payload.avgCost) ?? 0;
  const manualPrice = num(payload.manualPrice) ?? num(payload.currentPrice) ?? avgCost;
  const createdAt = num(payload.createdAt) ?? rowUpdatedAt;
  // 版本号必须与 workspace 行的 updated_at 一致，否则下一次 If-Match 会误判冲突。
  const updatedAt = rowUpdatedAt;
  const base: StoredPosition = {
    id,
    symbol: String(payload.symbol ?? '').trim(),
    name: String(payload.name ?? payload.symbol ?? ''),
    quantity: num(payload.quantity) ?? 0,
    avgCost,
    manualPrice,
    priceMode: payload.priceMode === 'manual' ? 'manual' : 'auto',
    market,
    currency: String(payload.currency ?? defaultCurrency(market)),
    fxToBase: num(payload.fxToBase) ?? undefined,
    assetClass: (payload.assetClass as AssetClass) ?? 'stock',
    sector: typeof payload.sector === 'string' ? payload.sector : undefined,
    thesis: typeof payload.thesis === 'string' ? payload.thesis : undefined,
    asOf: typeof payload.asOf === 'string' ? payload.asOf : undefined,
    targetWeight: num(payload.targetWeight) ?? undefined,
    stopLoss: num(payload.stopLoss) ?? null,
    takeProfit: num(payload.takeProfit) ?? null,
    source: payload.source === 'broker-readonly' ? 'broker-readonly' : 'manual',
    createdAt,
    updatedAt,
    schemaVersion: 1,
  };
  return enrich(base, null, 0);
}

function toPayload(p: Position): StoredPosition & { schemaVersion: 1 } {
  return {
    id: p.id,
    symbol: p.symbol,
    name: p.name,
    quantity: p.quantity,
    avgCost: p.avgCost,
    manualPrice: p.manualPrice,
    priceMode: p.priceMode,
    market: p.market,
    currency: p.currency,
    fxToBase: p.fxToBase ?? undefined,
    assetClass: p.assetClass,
    sector: p.sector,
    thesis: p.thesis,
    asOf: p.asOf,
    targetWeight: p.targetWeight,
    stopLoss: p.stopLoss ?? undefined,
    takeProfit: p.takeProfit ?? undefined,
    source: p.source,
    createdAt: p.createdAt,
    updatedAt: Date.now(),
    schemaVersion: 1,
  };
}

/** 用户操作留痕：写工作区 audit 类型，备份时一并导出。失败不阻断主操作。 */
export async function writeAudit(action: string, target?: string, detail?: string): Promise<void> {
  try {
    const id = `audit_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    await putWorkspace('audit', id, {
      id,
      action,
      target: target ?? null,
      detail: detail ?? null,
      at: Date.now(),
      schemaVersion: 1,
    });
  } catch {
    /* 审计写失败不能让持仓/交易主流程回滚 */
  }
}

function sanitizeInput(input: PositionInput): { ok: true; value: Position } | { ok: false; reason: string } {
  const symbol = input.symbol?.trim();
  if (!symbol) return { ok: false, reason: '缺少代码' };
  const quantity = Number(input.quantity);
  if (!Number.isFinite(quantity) || quantity <= 0) return { ok: false, reason: '数量必须大于 0' };
  const avgCost = Number(input.avgCost);
  if (!Number.isFinite(avgCost) || avgCost <= 0) return { ok: false, reason: '成本必须大于 0' };
  const market = normalizeMarket(input.market);
  const manualCandidate = input.manualPrice ?? input.currentPrice;
  const manualPrice = Number.isFinite(Number(manualCandidate)) && Number(manualCandidate) > 0
    ? Number(manualCandidate)
    : avgCost;
  const priceMode: PriceMode = input.priceMode === 'manual' ? 'manual' : 'auto';
  const now = Date.now();
  const id = (input as { id?: string }).id || `pos_${now}_${Math.random().toString(36).slice(2, 9)}`;
  const base: StoredPosition = {
    id,
    symbol,
    name: input.name?.trim() || symbol,
    quantity,
    avgCost,
    manualPrice,
    priceMode,
    market,
    currency: input.currency?.trim() || defaultCurrency(market),
    fxToBase: num(input.fxToBase) ?? undefined,
    assetClass: input.assetClass ?? 'stock',
    sector: input.sector?.trim() || undefined,
    thesis: input.thesis?.trim() || undefined,
    asOf: input.asOf || new Date().toISOString().slice(0, 10),
    targetWeight: Number.isFinite(Number(input.targetWeight)) ? Number(input.targetWeight) : undefined,
    stopLoss: Number.isFinite(Number(input.stopLoss)) && Number(input.stopLoss) > 0 ? Number(input.stopLoss) : null,
    takeProfit: Number.isFinite(Number(input.takeProfit)) && Number(input.takeProfit) > 0 ? Number(input.takeProfit) : null,
    source: input.source === 'broker-readonly' ? 'broker-readonly' : 'manual',
    createdAt: now,
    updatedAt: now,
    schemaVersion: 1,
  };
  return { ok: true, value: enrich(base, null, 0) };
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        quoted = !quoted;
      }
    } else if (ch === ',' && !quoted) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

const HEADER_ALIASES: Record<string, string> = {
  symbol: 'symbol', 代码: 'symbol', 标的: 'symbol',
  name: 'name', 名称: 'name',
  quantity: 'quantity', qty: 'quantity', 数量: 'quantity', 持仓: 'quantity',
  avgcost: 'avgCost', 'avg cost': 'avgCost', 成本: 'avgCost', 成本价: 'avgCost',
  currentprice: 'currentPrice', price: 'currentPrice', 现价: 'currentPrice', 最新价: 'currentPrice',
  market: 'market', 市场: 'market',
  currency: 'currency', 币种: 'currency',
  assetclass: 'assetClass', 资产类别: 'assetClass',
  sector: 'sector', 行业: 'sector',
  thesis: 'thesis', 投资假设: 'thesis', 逻辑: 'thesis',
};

export const usePortfolioStore = create<PortfolioState>((set, get) => ({
  positions: [],
  cash: 0,
  summary: emptySummary(),
  trades: [],
  actions: [],
  nav: [],
  loading: false,
  quotesLoading: false,
  error: null,
  quotesError: null,
  quotesAsOf: null,
  storageNote: '',

  loadPositions: async () => {
    set({ loading: true, error: null });
    try {
      const [rows, prefs, actions] = await Promise.all([
        listWorkspace<StoredPosition & Record<string, unknown>>('position'),
        listWorkspace<{ value: number }>('preference'),
        listWorkspace<CorporateAction>('corporate-action'),
      ]);

      let items = rows.map((row) => hydrate(row.payload, row.id, row.updatedAt));

      // 一次性迁移：旧版 IndexedDB 台账存在、工作区为空时搬过来。
      if (!items.length) {
        try {
          const legacy = await dbService.getAllPositions();
          items = legacy.map((r) => {
            const market = normalizeMarket(r.market);
            return hydrate(
              {
                symbol: r.symbol,
                name: r.name || r.symbol,
                quantity: Number(r.quantity) || 0,
                avgCost: Number(r.avgCost) || 0,
                manualPrice: Number(r.currentPrice) || Number(r.avgCost) || 0,
                market,
                currency: r.currency || defaultCurrency(market),
                assetClass: (r.assetClass as AssetClass) ?? 'stock',
                createdAt: Number(r.createdAt) || Date.now(),
                updatedAt: Number(r.updatedAt) || Date.now(),
              },
              r.id,
              Number(r.updatedAt) || Date.now(),
            );
          });
          for (const p of items) {
            const saved = await putWorkspace('position', p.id, toPayload(p));
            p.updatedAt = saved.updatedAt;
            try {
              await dbService.deletePosition(p.id);
            } catch {
              /* 旧库删除失败不影响已写入的工作区 */
            }
          }
        } catch {
          /* 旧库不可读时保持空台账 */
        }
      }

      const cash = prefs.find((p) => p.id === CASH_ID)?.payload?.value;
      const cashValue = Number.isFinite(Number(cash)) ? Number(cash) : 0;
      const next = recalc(items, cashValue);
      set({
        positions: next.positions,
        cash: cashValue,
        summary: next.summary,
        actions: actions.map((a) => a.payload).sort((a, b) => a.date.localeCompare(b.date)),
        loading: false,
        storageNote: workspaceStorageNote(),
      });
      void get().refreshQuotes();
      void get().loadTrades();
      void get().loadNav();
    } catch (err) {
      set({ loading: false, error: err instanceof Error ? err.message : '工作区读取失败' });
    }
  },

  refreshQuotes: async () => {
    const positions = get().positions;
    if (!positions.length) {
      set({ quotesLoading: false, quotesAsOf: null, quotesError: null });
      return;
    }
    set({ quotesLoading: true, quotesError: null });
    try {
      const map = await resolveQuotes(positions.map((p) => ({ symbol: p.symbol, market: p.market })));
      const next = positions.map((p) => ({ ...p, quote: map.get(`${p.market}:${p.symbol}`) ?? null }));
      const r = recalc(next, get().cash);
      const dates = [...map.values()].map((q) => q.asOf).filter((d): d is string => Boolean(d)).sort();
      set({
        positions: r.positions,
        summary: r.summary,
        quotesLoading: false,
        quotesError: null,
        quotesAsOf: dates[dates.length - 1] ?? null,
      });
      // 逐日 NAV：每个交易日只记一次；只在行情属于当日或手工估值时记录，避免把旧价写成净值。
      const today = new Date().toISOString().slice(0, 10);
      const pricedToday = r.positions.every((p) =>
        p.priceMode === 'manual'
        || (p.quote?.kind !== 'missing' && (p.quote?.asOf ?? '').slice(0, 10) === today));
      if (pricedToday && r.summary.totalAssets > 0 && !get().nav.some((n) => n.date === today)) {
        void get().recordNav(today);
      }
    } catch (err) {
      set({
        quotesLoading: false,
        quotesError: err instanceof Error ? err.message : '行情刷新失败',
      });
    }
  },

  addPosition: async (input) => {
    const parsed = sanitizeInput(input);
    if (!parsed.ok) throw new Error(parsed.reason);
    const saved = await putWorkspace('position', parsed.value.id, toPayload(parsed.value));
    const withMeta = { ...parsed.value, updatedAt: saved.updatedAt };
    const next = recalc([...get().positions, withMeta], get().cash);
    set({ positions: next.positions, summary: next.summary });
    void writeAudit('position.add', parsed.value.symbol, `数量 ${parsed.value.quantity} · 成本 ${parsed.value.avgCost}`);
    void get().refreshQuotes();
  },

  updatePosition: async (id, updates) => {
    const current = get().positions.find((p) => p.id === id);
    if (!current) return;
    const merged = sanitizeInput({
      ...current,
      ...updates,
      symbol: updates.symbol ?? current.symbol,
      manualPrice: updates.manualPrice ?? updates.currentPrice ?? current.manualPrice,
      priceMode: updates.priceMode ?? current.priceMode,
    });
    if (!merged.ok) throw new Error(merged.reason);
    const nextPosition = { ...merged.value, id, createdAt: current.createdAt };
    const saved = await putWorkspace('position', id, toPayload(nextPosition), {
      expectedUpdatedAt: current.updatedAt,
    });
    const updated = { ...nextPosition, updatedAt: saved.updatedAt };
    const next = recalc(
      get().positions.map((p) => (p.id === id ? updated : p)),
      get().cash,
    );
    set({ positions: next.positions, summary: next.summary });
    void get().refreshQuotes();
  },

  removePosition: async (id) => {
    await deleteWorkspace('position', id);
    const next = recalc(get().positions.filter((p) => p.id !== id), get().cash);
    set({ positions: next.positions, summary: next.summary });
  },

  setCash: async (value) => {
    const cash = Number.isFinite(Number(value)) ? Math.max(0, Number(value)) : 0;
    await putWorkspace('preference', CASH_ID, { value: cash });
    const next = recalc(get().positions, cash);
    set({ cash, positions: next.positions, summary: next.summary });
  },

  importCsv: async (text) => {
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    if (lines.length < 2) return { added: 0, rejected: ['CSV 至少需要表头和一行数据'] };
    const headers = splitCsvLine(lines[0]).map((h) => HEADER_ALIASES[h.toLowerCase()] ?? h);
    if (!headers.includes('symbol')) return { added: 0, rejected: ['表头缺少 symbol / 代码 列'] };

    const added: Position[] = [];
    const rejected: string[] = [];
    // 原实现直接拼接，重复导入同一份 CSV 会复制持仓；改为按标的跳过且不覆盖已有记录。
    const existing = new Set(get().positions.map((p) => p.symbol.toUpperCase()));
    for (let i = 1; i < lines.length; i++) {
      const cells = splitCsvLine(lines[i]);
      const row: Record<string, string> = {};
      headers.forEach((h, idx) => {
        row[h] = cells[idx] ?? '';
      });
      const symbolKey = (row.symbol || '').trim().toUpperCase();
      if (existing.has(symbolKey)) {
        rejected.push(`第 ${i + 1} 行 ${row.symbol || '(无代码)'}：台账已存在，跳过（不覆盖原记录）`);
        continue;
      }
      const parsed = sanitizeInput({
        symbol: row.symbol,
        name: row.name,
        quantity: Number(row.quantity),
        avgCost: Number(row.avgCost),
        currentPrice: Number(row.currentPrice),
        market: row.market as PositionMarket,
        currency: row.currency,
        assetClass: row.assetClass as AssetClass,
        sector: row.sector,
        thesis: row.thesis,
      });
      if (!parsed.ok) {
        rejected.push(`第 ${i + 1} 行 ${row.symbol || '(无代码)'}：${parsed.reason}`);
        continue;
      }
      existing.add(symbolKey);
      added.push(parsed.value);
    }

    for (let i = 0; i < added.length; i++) {
      const saved = await putWorkspace('position', added[i].id, toPayload(added[i]));
      added[i] = { ...added[i], updatedAt: saved.updatedAt };
    }
    const next = recalc([...get().positions, ...added], get().cash);
    set({ positions: next.positions, summary: next.summary });
    if (added.length) void get().refreshQuotes();
    void writeAudit('position.importCsv', undefined, `新增 ${added.length} · 跳过 ${rejected.length}`);
    return { added: added.length, rejected };
  },

  replaceAll: async (inputs, cash) => {
    for (const p of get().positions) await deleteWorkspace('position', p.id);
    const parsed = inputs.map((i) => sanitizeInput(i)).filter((r): r is { ok: true; value: Position } => r.ok);
    const parsedWithVersion: Position[] = [];
    for (const r of parsed) {
      const saved = await putWorkspace('position', r.value.id, toPayload(r.value));
      parsedWithVersion.push({ ...r.value, updatedAt: saved.updatedAt });
    }
    const nextCash = Number.isFinite(Number(cash)) ? Math.max(0, Number(cash)) : get().cash;
    if (cash != null) await putWorkspace('preference', CASH_ID, { value: nextCash });
    const next = recalc(parsedWithVersion, nextCash);
    set({ positions: next.positions, cash: nextCash, summary: next.summary });
    void get().refreshQuotes();
  },

  updatePrice: (symbol, price) => {
    if (!Number.isFinite(price) || price <= 0) return;
    const nextPositions = get().positions.map((p) => (
      p.symbol.toLowerCase() === symbol.toLowerCase()
        ? { ...p, manualPrice: price, priceMode: 'manual' as const }
        : p
    ));
    const next = recalc(nextPositions, get().cash);
    set({ positions: next.positions, summary: next.summary });
    for (const p of next.positions) {
      if (p.symbol.toLowerCase() === symbol.toLowerCase()) void putWorkspace('position', p.id, toPayload(p));
    }
  },

  addTrade: async (input) => {
    const quantity = Number(input.quantity);
    const price = Number(input.price);
    if (!input.symbol?.trim()) throw new Error('缺少代码');
    if (!Number.isFinite(quantity) || quantity <= 0) throw new Error('数量必须大于 0');
    if (!Number.isFinite(price) || price <= 0) throw new Error('价格必须大于 0');
    // 填了费用拆分就以拆分为准；只填合计时沿用旧口径，避免破坏既有台账。
    const parts = input.feeBreakdown;
    const partsTotal = parts
      ? ['commission', 'stampDuty', 'transferFee'].reduce((sum, key) => {
          const v = Number((parts as Record<string, unknown>)[key]);
          return sum + (Number.isFinite(v) ? Math.max(0, v) : 0);
        }, 0)
      : null;
    const fee = partsTotal != null ? partsTotal : Number.isFinite(Number(input.fee)) ? Math.max(0, Number(input.fee)) : 0;
    const timestamp = Number.isFinite(Number(input.timestamp)) ? Number(input.timestamp) : Date.now();
    const symbol = input.symbol.trim();
    const position = get().positions.find((p) => p.symbol.toLowerCase() === symbol.toLowerCase());

    if (input.type === 'sell') {
      if (!position) throw new Error('没有该标的持仓，不能记录卖出');
      if (quantity > position.quantity) throw new Error(`卖出数量超过持仓（当前 ${position.quantity}）`);
    }

    let nextPositions = get().positions;
    if (input.type === 'buy') {
      if (position) {
        const nextQty = position.quantity + quantity;
        const nextAvg = (position.avgCost * position.quantity + price * quantity + fee) / nextQty;
        const updated = { ...position, quantity: nextQty, avgCost: nextAvg, manualPrice: price, updatedAt: timestamp };
        const saved = await putWorkspace('position', position.id, toPayload(updated), { expectedUpdatedAt: position.updatedAt });
        const withVersion = { ...updated, updatedAt: saved.updatedAt };
        nextPositions = nextPositions.map((p) => (p.id === position.id ? withVersion : p));
      } else {
        const parsed = sanitizeInput({
          symbol,
          name: input.name ?? symbol,
          quantity,
          avgCost: (price * quantity + fee) / quantity,
          currentPrice: price,
          market: input.market,
          currency: input.currency,
        });
        if (!parsed.ok) throw new Error(parsed.reason);
        const saved = await putWorkspace('position', parsed.value.id, toPayload(parsed.value));
        nextPositions = [...nextPositions, { ...parsed.value, updatedAt: saved.updatedAt }];
      }
    } else if (position) {
      const nextQty = position.quantity - quantity;
      if (nextQty <= 0) {
        await deleteWorkspace('position', position.id);
        nextPositions = nextPositions.filter((p) => p.id !== position.id);
      } else {
        const updated = { ...position, quantity: nextQty, updatedAt: timestamp };
        const saved = await putWorkspace('position', position.id, toPayload(updated), { expectedUpdatedAt: position.updatedAt });
        const withVersion = { ...updated, updatedAt: saved.updatedAt };
        nextPositions = nextPositions.map((p) => (p.id === position.id ? withVersion : p));
      }
    }

    const trade: TradeRecord = {
      id: `trade_${timestamp}_${Math.random().toString(36).slice(2, 8)}`,
      symbol,
      name: input.name ?? position?.name ?? symbol,
      market: input.market ?? position?.market,
      currency: input.currency ?? position?.currency,
      type: input.type,
      quantity,
      price,
      amount: price * quantity,
      fee,
      ...(parts ? { feeBreakdown: parts } : {}),
      timestamp,
      note: input.note,
      planId: input.planId,
      realizedPnl: input.type === 'sell' && position ? realizedPnl(price, position.avgCost, quantity, fee) : undefined,
      schemaVersion: 1,
    };
    await putWorkspace('trade', trade.id, trade);
    set({ trades: [trade, ...get().trades] });
    void writeAudit('trade.add', symbol, `${trade.type} ${quantity} @ ${price}${trade.planId ? ` · ${trade.planId}` : ''}`);
    const next = recalc(nextPositions, get().cash);
    set({ positions: next.positions, summary: next.summary });
    void get().refreshQuotes();
    return trade;
  },

  addCorporateAction: async (input) => {
    const symbol = input.symbol?.trim().toUpperCase();
    const value = Number(input.value);
    const date = input.date || new Date().toISOString().slice(0, 10);
    if (!symbol) throw new Error('缺少标的');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('公司行动日期格式应为 YYYY-MM-DD');
    if (!Number.isFinite(value) || value <= 0) throw new Error(input.type === 'split' ? '拆股比例必须大于 0' : '每股分红必须大于 0');
    const position = get().positions.find((p) => p.symbol.toUpperCase() === symbol);
    if (!position) throw new Error(`没有 ${symbol} 的持仓，无法应用公司行动`);

    const updated: Position = input.type === 'split'
      ? { ...position, quantity: position.quantity * value, avgCost: position.avgCost / value, updatedAt: Date.now() }
      : { ...position, avgCost: Math.max(0.0001, position.avgCost - value), updatedAt: Date.now() };
    const record: CorporateAction = {
      id: `ca_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      symbol,
      type: input.type,
      date,
      value,
      note: input.note,
      createdAt: Date.now(),
      schemaVersion: 1,
    };
    await putWorkspace('corporate-action', record.id, record);
    const saved = await putWorkspace('position', position.id, toPayload(updated), { expectedUpdatedAt: position.updatedAt });
    const next = recalc(get().positions.map((p) => (p.id === position.id ? { ...updated, updatedAt: saved.updatedAt } : p)), get().cash);
    set({
      positions: next.positions,
      summary: next.summary,
      actions: [...get().actions, record].sort((a, b) => a.date.localeCompare(b.date)),
    });
    await writeAudit('corporate-action', symbol, `${input.type} ${value} @ ${date}`);
  },

  /** 兼容旧调用：只调整台账，不编造资金流。 */
  executeTrade: async (trade) => {
    await get().addTrade({
      symbol: trade.symbol,
      type: trade.type,
      quantity: trade.quantity,
      price: trade.price,
      fee: trade.fee,
      note: trade.note,
      planId: trade.planId,
    });
  },

  loadTrades: async () => {
    try {
      const rows = await listWorkspace<TradeRecord>('trade');
      const trades = rows
        .map((r) => ({ ...r.payload, id: r.id }))
        .sort((a, b) => b.timestamp - a.timestamp);
      set({ trades });
    } catch {
      set({ trades: [] });
    }
  },

  loadNav: async () => {
    try {
      const rows = await listWorkspace<NavPoint>('nav');
      const nav = rows
        .map((r) => r.payload)
        .filter((p) => p && Number.isFinite(Number(p.value)) && Number(p.value) > 0)
        .sort((a, b) => a.date.localeCompare(b.date));
      set({ nav });
    } catch {
      set({ nav: [] });
    }
  },

  recordNav: async (date) => {
    const { summary, positions, quotesAsOf } = get();
    if (!positions.length || !(summary.totalAssets > 0)) {
      return { ok: false, reason: '没有持仓或总资产为 0，不记录净值。' };
    }
    const day = date ?? new Date().toISOString().slice(0, 10);
    const point: NavPoint = {
      date: day,
      value: summary.totalAssets,
    };
    await putWorkspace('nav', day, { ...point, cash: summary.cash, positionCount: positions.length, quotesAsOf: quotesAsOf ?? null, note: '本机手工记录；行情来自真实快照或手工估值' });
    await get().loadNav();
    return { ok: true };
  },

  calculateSummary: () => {
    const next = recalc(get().positions, get().cash);
    set({ positions: next.positions, summary: next.summary });
  },
}));
