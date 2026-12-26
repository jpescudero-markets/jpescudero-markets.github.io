/**
 * Export contract v2 connected to `backtesting-engine` (private)
 * for two-part statistical studies:
 *   Part I  — Pure statistics (gross return and reversal probability)
 *   Part II — Execution reality (observed 1m spread + commission + slippage -> net)
 */

export type VolRegimeId = 'all' | 'low' | 'mid' | 'high' | 'extreme';

export type AlphaVerdictStatus =
  | 'alfa-neto-verificado'
  | 'alfa-neto-marginal'
  | 'anulado-por-costes'
  | 'sin-alfa'
  | 'muestra-insuficiente';

export interface StreakHorizonStats {
  /** Horizon in 1-minute bars (+1, +3, +5, +15, +30) */
  horizon: number;
  /** Number of observed episodes for (asset, year, volatility, streak k, horizon h) */
  n: number;
  /** Part I: Empirical probability of close C_{t+h} > C_t */
  pReversal: number;
  /** Wilson 95% confidence interval [low, high] for pReversal */
  ciLow: number;
  ciHigh: number;
  /** Unconditional baseline probability for the same slice (asset, year, volatility, h) */
  baselineProb: number;
  /** Mean gross return in basis points (bps) */
  meanReturnBps: number;
  /** Unconditional baseline mean return in bps */
  baselineReturnBps: number;
  /** Gross median return in bps */
  medianReturnBps: number;
  /** Gross return percentiles in bps */
  p10Bps: number;
  p25Bps: number;
  p75Bps: number;
  p90Bps: number;
  /** z-statistic against unconditional baseline probability */
  zScore: number;
  /** t-statistic for mean gross return > 0 */
  tStatGross: number;
  /** Part II: Mean observed spread cost (0.5*entry + 0.5*exit) in bps */
  spreadCostBps: number;
  /** Fixed round-trip cost (configured commission + slippage) in bps */
  fixedCostBps: number;
  /** Effective total round-trip cost (gross - causal net from O_{t+1}) in bps */
  totalCostBps: number;
  /** Mean net return after real costs in bps */
  netMeanReturnBps: number;
  /** Median net return after real costs in bps */
  netMedianReturnBps: number;
  /** Share of episodes with net return > 0 after costs */
  pNetPositive: number;
  netCiLow: number;
  netCiHigh: number;
  /** t-statistic for mean net return > 0 */
  tStatNet: number;
}

export interface StreakCandle {
  /** Relative price in bps versus the open of the first candle in the streak */
  o: number;
  h: number;
  l: number;
  c: number;
}

export interface StreakEpisode {
  id: string;
  label: string;
  timestampUtc?: string;
  session: string;
  streakLength: number;
  streakCandles: StreakCandle[];
  forwardCandles: StreakCandle[];
  forwardReturn1mBps: number;
  forwardReturn5mBps: number;
  netReturn5mBps?: number;
  costBps?: number;
  outcome: 'giro' | 'continuacion' | 'reversal' | 'continuation';
}

export interface VolatilityRegimeMeta {
  id: VolRegimeId;
  label: string;
  shortLabel: string;
  medianRange1mBps: number;
  medianSpreadBps: number;
  eventSharePct: number;
}

export interface AssetCostModel {
  venue: string;
  spreadSource: string;
  observedCoveragePct: number;
  medianSpreadBps: number;
  commissionRoundtripBps: number;
  slippageRoundtripBps: number;
  medianAllInCostBps: number;
}

export interface AssetOverallAudit {
  status: AlphaVerdictStatus;
  testedCells: number;
  grossSignificantCells: number;
  netPositiveCells: number;
  netVerifiedCells: number;
  bestGrossCell: {
    streak: string;
    horizon: number;
    grossBps: number;
    costBps: number;
    netBps: number;
  };
  bestNetPocket: {
    streak: string;
    horizon: number;
    volRegime: VolRegimeId;
    n: number;
    grossBps: number;
    costBps: number;
    netBps: number;
    tStatNet: number;
    positiveNetYears: number;
    activeYears: number;
  } | null;
}

export interface StreakAssetDataset {
  symbol: string;
  label: string;
  description: string;
  totalBars1m: number;
  period: string;
  firstTimestampUtc?: string;
  lastTimestampUtc?: string;
  spreadAssumptionBps: number;
  costModel: AssetCostModel;
  years: number[];
  streaks: string[];
  horizons: number[];
  volatilityRegimes: VolatilityRegimeMeta[];
  overallAudit: AssetOverallAudit;
  /** Full "all|all" slice expanded by streak key ("5".."10", "5+") */
  byStreak: Record<string, StreakHorizonStats[]>;
  /** Compact cube indexed by "${yearKey}|${volKey}" -> streakKey -> numeric rows */
  slices: Record<string, Record<string, number[][]>>;
  distribution: {
    focusK?: number;
    focusHorizon?: number;
    binCentersBps: number[];
    baselineDensity: number[];
    conditionalK7Density: number[];
    conditionalNetDensity?: number[];
  };
  episodes: StreakEpisode[];
}

export interface VerdictThresholds {
  minSampleSize: number;
  reliableSampleSize: number;
  zThreshold: number;
  tThreshold: number;
  minPositiveYearRatio: number;
}

export interface StreakReversionDataset {
  schemaVersion: string;
  studyId: string;
  sourceMode: 'synthetic-demo' | 'backtesting-engine';
  generatedAt: string;
  window?: {
    startYear: number;
    endYear: number;
  };
  streakRange?: {
    min: number;
    max: number;
    includePooledGeMin: boolean;
  };
  verdictThresholds?: VerdictThresholds;
  cubeColumns?: string[];
  disclaimer: string;
  assets: StreakAssetDataset[];
}

export interface LiveAlphaVerdict {
  status: AlphaVerdictStatus;
  badgeText: string;
  headline: string;
  explanation: string;
  grossBps: number;
  costBps: number;
  spreadBps: number;
  fixedBps: number;
  netBps: number;
  costEatenPct: number | null;
  positiveNetYears: number;
  activeYears: number;
}

export interface DarwinProfile {
  status: 'in-preparation' | 'incubation' | 'active';
  ticker: string | null;
  targetDScore: string;
  trackRecordMonths: number | null;
  url: string | null;
  widgetImageUrl?: string | null;
  widgetDarkImageUrl?: string | null;
  widgetHref?: string | null;
  note: string;
  regionalNote?: string;
}

export interface PortfolioSeriesPoint {
  month: string;
  date: string;
  portfolio: number;
  benchmark: number;
}

export interface PortfolioPosition {
  name: string;
  isin: string;
  ticker_yahoo: string;
  provider: string | null;
  asset_class: string;
  region: string;
  currency: string;
  virtual_units: number;
  anchor_nav: number;
  anchor_nav_date: string;
  weight_pct: number;
  latest_nav?: number;
  latest_nav_date?: string;
}

export interface PortfolioExposureItem {
  label: string;
  weight_pct: number;
}

export interface PortfolioReferenceMetrics {
  months: number;
  start_date: string;
  end_date: string;
  cumulative_return_pct: number;
  max_drawdown_pct: number;
  annual_volatility_pct: number;
  sharpe_annualized: number;
  profit_factor: number | null;
  positive_months_pct: number;
}

export interface PortfolioWindowReference {
  portfolio: PortfolioReferenceMetrics;
  benchmark: PortfolioReferenceMetrics;
}

export interface PortfolioPublicSnapshot {
  schema_version: string;
  source: string;
  view: string;
  fiscal_mode: string;
  inflation_mode: string;
  price_mode: string;
  frequency: 'monthly';
  series_status: string;
  currency: string;
  base: number;
  generated_at: string;
  updated_at?: string;
  last_closed_month: string;
  last_closed_date: string;
  benchmark: {
    ticker: string;
    fallback_ticker?: string | null;
    isin: string;
    name: string;
  };
  continuation: {
    anchor_date: string;
    portfolio_index: number;
    benchmark_index: number;
    benchmark_anchor_date: string;
    benchmark_anchor_close: number;
    benchmark_virtual_units: number;
    formula: string;
  };
  positions: PortfolioPosition[];
  exposure: {
    asset_class: PortfolioExposureItem[];
    region: PortfolioExposureItem[];
    currency: PortfolioExposureItem[];
  };
  metrics_reference: {
    risk_free_rate_pct: number;
    annualization_factor: number;
    all: PortfolioWindowReference;
    '3y': PortfolioWindowReference;
    '1y': PortfolioWindowReference;
  };
  notes: string[];
  series: PortfolioSeriesPoint[];
}
