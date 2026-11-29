export type AdviceAction = 'buy' | 'add' | 'reduce' | 'hold' | 'watch';
export type AssetClass = 'stock' | 'option' | 'future' | 'etf';
export type SourceQuality = 'real' | 'model' | 'demo' | 'missing' | 'rule' | 'official';

export interface SourceMeta {
  sourceId: string;
  asOf: string;
  caliber: string;
  unit: string;
  stability: 'S1' | 'S2' | 'S3' | 'S4' | 'S5' | 'S6' | 'TOOL';
  quality: SourceQuality;
  degradedFrom?: string;
}

export interface Envelope<T> {
  data: T | null;
  meta: SourceMeta;
  missing?: string[];
  degraded?: boolean;
}

export interface SignalReason {
  sourceId: string;
  asOf: string;
  metric: string;
  value: string;
  caliber: string;
  ruleId: string;
  threshold: string;
  actual: string;
}

export interface Signal {
  id: string;
  ruleId: string;
  direction: 'bullish' | 'bearish' | 'neutral';
  confidence: number;
  reasons: SignalReason[];
  asOf: string;
  missing?: string[];
}

export interface TargetAdvice {
  id: string;
  symbol: string;
  name: string;
  market: 'US' | 'CN' | 'HK';
  assetClass: AssetClass;
  action: AdviceAction;
  confidence: number;
  asOf: string;
  reasons: SignalReason[];
  risks: string[];
  budgetImpact: string;
  confirmationRequired: true;
}

export interface ConsentRecord {
  global: boolean;
  confirmedAt?: string;
  version: string;
  perSignal: Record<string, { confirmed: boolean; at: string; version: string }>;
}

export interface AdviceHistoryEntry {
  adviceId: string;
  createdAt: string;
  signalIds: string[];
  benchmarkAtCreate: number | null;
  benchmarkAfter5d: number | null;
  outcome: 'hit' | 'miss' | 'pending';
}

export const CONSENT_VERSION = '2026-11-29-v1';

export function emptyConsent(): ConsentRecord {
  return { global: false, version: CONSENT_VERSION, perSignal: {} };
}
