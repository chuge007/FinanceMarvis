import type { ActionCard, Mainline, MarketEvent, MarketState } from '../market/insights';
import type { Position, PortfolioSummary } from '../../stores/usePortfolioStore';

export type AssistantMode = 'premarket' | 'intraday' | 'postclose' | 'weekend';

export interface AssistantHeadline {
  text: string;
  kind: 'confirmed' | 'candidate' | 'unknown';
  evidenceIds: string[];
}

export interface AssistantImportant {
  title: string;
  impact: string;
  evidenceIds: string[];
}

export interface AssistantPortfolioImpact {
  title: string;
  detail: string;
  positionIds: string[];
  evidenceIds: string[];
}

export interface AssistantBrief {
  market: 'CN' | 'US';
  mode: AssistantMode;
  asOf: string | null;
  headline: AssistantHeadline;
  important: AssistantImportant[];
  portfolioImpacts: AssistantPortfolioImpact[];
  actions: ActionCard[];
  missing: string[];
  coverage: { available: number; required: number };
}

export interface AssistantBriefInput {
  market: 'CN' | 'US';
  mode: AssistantMode;
  asOf: string | null;
  state: MarketState;
  mainline: Mainline;
  events: MarketEvent[];
  actions: ActionCard[];
  positions: Position[];
  summary: PortfolioSummary;
  factCount: number;
  missing: string[];
}
