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

/* =========================================================================
   Export contract v2: Multi-Timeframe GARCH / GJR-GARCH Persistence Study
   ========================================================================= */

export type GarchTimeframeId = '1m' | '5m' | '15m' | '1h' | '4h' | '1d';

export type GarchRegimeId = 'low' | 'mid' | 'high' | 'extreme';

export type GarchShockTierId =
  | 'small'
  | 'medium'
  | 'p90'
  | 'p95'
  | 'p99'
  | 'down_p95'
  | 'up_p95';

export type GarchOosModelId =
  | 'naive_last'
  | 'ma_20'
  | 'ewma_094'
  | 'garch11'
  | 'gjr11'
  | 'deseas_garch11';

export type GarchVtStrategyId =
  | 'fixed_1x'
  | 'inv_atr20'
  | 'inv_ewma'
  | 'inv_garch11';

export interface GarchAcfSeries {
  nBase: number;
  band95: number;
  values: number[];
  ljungBox10: number;
  ljungBox30: number;
}

export interface GarchSeasonalityDecomposition {
  enabled: boolean;
  nBuckets: number;
  genuineClusteringShareLag1: number | null;
  genuineClusteringShareSum30: number | null;
  seasonalityShareLag1: number | null;
  seasonalityShareSum30: number | null;
}

export interface GarchIntradayProfilePoint {
  slot: number;
  utc: string;
  medianVolBps: number;
  medianSpreadBps: number;
  seasonalIndex: number;
}

export interface GarchShockTier {
  n: number;
  rawRatioCurve: number[];
  deseasRatioCurve: number[];
  peakRatioLag1: number;
  deseasPeakRatioLag1: number | null;
  decay50Bars: number | null;
  decay50Minutes: number | null;
  decay10Bars: number | null;
  decay10Minutes: number | null;
  deseasDecay50Bars: number | null;
  deseasDecay50Minutes: number | null;
}

export interface GarchModelFit {
  model: string;
  distribution: string;
  nObs: number;
  converged: boolean;
  mu: number;
  omega: number;
  alpha: number;
  beta: number;
  gamma: number;
  nu: number | null;
  persistence: number;
  halfLifeBars: number | null;
  halfLifeMinutes: number | null;
  halfLifeHours: number | null;
  halfLifeDays: number | null;
  unconditionalVolBps: number | null;
  logLikelihood: number;
  aic: number;
  bic: number;
  seOmega: number | null;
  seAlpha: number | null;
  seBeta: number | null;
  seGamma: number | null;
  tGamma: number | null;
}

export interface GarchYearlyFit {
  year: number;
  nObs: number;
  garchAlpha: number;
  garchBeta: number;
  garchPersistence: number;
  garchHalfLifeBars: number | null;
  gjrAlpha: number;
  gjrBeta: number;
  gjrGamma: number;
  gjrTGamma: number | null;
  gjrPersistence: number;
}

export interface GarchTransitionStateMeta {
  id: GarchRegimeId;
  label: string;
}

export interface GarchOosModelMetrics {
  qlike: number;
  mzR2: number;
  mzIntercept: number;
  mzSlope: number;
  rmse: number;
  mae: number;
  spearman: number;
  dmVsEwmaT: number;
}

export interface GarchOosHorizon {
  n: number;
  models: Partial<Record<GarchOosModelId, GarchOosModelMetrics>>;
}

export interface GarchOosYearRow {
  year: number;
  n: number;
  naive_last?: number | null;
  ma_20?: number | null;
  ewma_094?: number | null;
  garch11?: number | null;
  gjr11?: number | null;
  deseas_garch11?: number | null;
}

export interface GarchSpreadDecilePoint {
  decile: string;
  n: number;
  medianSpreadBps: number;
  meanSpreadBps: number;
  p90SpreadBps: number;
  medianAllInCostBps: number;
  spreadInflationVsD1: number;
}

export interface GarchMoveToCostRow {
  regime?: string;
  decile?: string;
  n: number;
  meanAbsMoveBps?: number;
  medianAbsMoveBps?: number;
  meanCostBps?: number;
  medianCostBps?: number;
  moveToCostMean?: number;
  moveToCostMedian?: number;
  breakevenHitRate?: number;
}

export interface GarchVtStrategyMetrics {
  annReturnPct: number;
  annVolPct: number;
  sharpe: number;
  sortino: number;
  maxDrawdownPct: number;
  calmar: number;
  excessKurtosis: number;
  cvar95Bps: number;
  avgWeight: number;
  annTurnover: number;
  annCostBps: number;
  stress15xSharpe: number;
  stress15xAnnReturnPct: number;
}

export interface GarchConditionalCell {
  horizon: number;
  shock: string;
  regime: string;
  mode: string;
  n: number;
  hitRateGross: number;
  grossMeanBps: number;
  costMeanBps: number;
  netMeanBps: number;
  stress15xNetMeanBps: number;
  tStatGross: number;
  tStatNet: number;
  positiveNetYears: number;
  activeYears: number;
  verdict: AlphaVerdictStatus;
}

export interface GarchEpisodePoint {
  offset: number;
  tsUtc: string;
  relCloseBps: number;
  retBps: number;
  realizedVolBps: number;
  garchPredVolBps: number;
  ewmaPredVolBps: number;
  spreadBps: number;
}

export interface GarchEpisode {
  id: string;
  timeframe: string;
  year: number;
  timestampUtc: string;
  direction: string;
  shockReturnBps: number;
  shockRealizedVolBps: number;
  shockSpreadBps: number;
  series: GarchEpisodePoint[];
}

export interface GarchTimeframeData {
  id: GarchTimeframeId;
  minutes: number;
  minCoverageRatio: number;
  totalBars: number;
  medianBars1mPerCandle: number;
  targetVarEstimator: 'garman_klass' | 'rv_1m' | string;
  empiricalSignature: {
    lags: number[];
    medianElapsedMinutes: number;
    acf: {
      signedReturn: GarchAcfSeries;
      absReturn: GarchAcfSeries;
      squaredReturn: GarchAcfSeries;
      rangeGkVol: GarchAcfSeries;
      targetVol: GarchAcfSeries;
      deseasAbsReturn?: GarchAcfSeries;
      deseasTargetVol?: GarchAcfSeries;
    };
    seasonalityDecomposition: GarchSeasonalityDecomposition;
    intradayProfile: GarchIntradayProfilePoint[];
  };
  shockDecay: {
    lags: number[];
    baselineVolBps: number;
    tiers: Record<GarchShockTierId, GarchShockTier>;
    empiricalAsymmetry: {
      downP95Lag1Ratio: number;
      upP95Lag1Ratio: number;
      downOverUpLag1: number;
      downOverUpAvg5: number;
    };
  };
  garch: {
    garch11Normal: GarchModelFit;
    gjrGarch11Normal: GarchModelFit;
    garch11StudentT: GarchModelFit | null;
    gjrGarch11StudentT: GarchModelFit | null;
    deseasGarch11Normal: GarchModelFit | null;
    leverageConfirmed: boolean;
    byYear: GarchYearlyFit[];
  };
  transitions: {
    smoothingBars: number;
    states: GarchTransitionStateMeta[];
    stateShares: Record<GarchRegimeId, number>;
    transitionMatrices: Record<string, number[][]>;
    rowCounts: Record<string, number[]>;
    empiricalMeanDwellBars: Record<GarchRegimeId, number>;
    impliedGeometricDwellBars: Record<GarchRegimeId, number>;
  };
  oosForecasts: {
    targetEstimator: string;
    oosYears: number[];
    minTrainYears: number;
    bestModelQlike1Step: GarchOosModelId | string;
    horizon1: GarchOosHorizon;
    horizon5: GarchOosHorizon;
    byYearQlike1Step: GarchOosYearRow[];
  };
  moveToCost: {
    horizons: number[];
    spreadByDecile: GarchSpreadDecilePoint[];
    byHorizonRegime: Record<string, GarchMoveToCostRow[]>;
    byHorizonDecile: Record<string, GarchMoveToCostRow[]>;
  };
  applications: {
    volatilityTargeting: {
      enabled: boolean;
      nOosBars: number;
      barsPerYear: number;
      leverageBounds: number[];
      rebalanceBand: number;
      costStressMultiplier: number;
      strategies: Record<GarchVtStrategyId, GarchVtStrategyMetrics>;
    };
    conditionalDirectional: {
      testedCells: number;
      verifiedNetCells: number;
      bonferroniTThreshold: number;
      bonferroniSurvivors: number;
      topByTNet: GarchConditionalCell[];
      bottomByTNet: GarchConditionalCell[];
      allVerified: GarchConditionalCell[];
    };
  };
  episodes: GarchEpisode[];
}

export interface GarchSummaryMatrixRow {
  tf: GarchTimeframeId;
  bars: number;
  acfAbsRet1: number;
  acfSignedRet1: number;
  genuineShareLag1: number | null;
  garchAlpha: number;
  garchBeta: number;
  persistence: number;
  halfLifeBars: number | null;
  halfLifeHours: number | null;
  gjrGamma: number;
  gjrTGamma: number | null;
  leverageConfirmed: boolean;
  bestOosModel: GarchOosModelId | string;
  mtcH1Mid: number | null;
  mtcH1Extreme: number | null;
  vtFixedSharpe: number;
  vtGarchSharpe: number;
  vtFixedMaxDdPct: number;
  vtGarchMaxDdPct: number;
  dirVerified: number;
  dirTested: number;
  dirBonferroni: number;
}

export interface GarchAssetDataset {
  symbol: 'EURUSD' | 'SP500' | 'XAUUSD' | string;
  label: string;
  description: string;
  totalBars1m: number;
  period: string;
  firstTimestampUtc: string;
  lastTimestampUtc: string;
  costModel: AssetCostModel;
  years: number[];
  summaryMatrix: GarchSummaryMatrixRow[];
  timeframes: Record<GarchTimeframeId, GarchTimeframeData>;
}

export interface GarchPersistenceDataset {
  schemaVersion: string;
  studyId: string;
  title: string;
  sourceMode: 'backtesting-engine' | 'synthetic-demo' | string;
  generatedAt: string;
  window: {
    startYear: number;
    endYear: number;
  };
  timeframes: GarchTimeframeId[];
  methodology: {
    estimators: string[];
    garchModels: string[];
    oosScheme: string;
    ewmaLambda: number;
    maWindow: number;
    atrWindow: number;
    costStressMultiplier: number;
    volumeNote: string;
  };
  verdictThresholds: VerdictThresholds;
  disclaimer: string;
  assets: GarchAssetDataset[];
}

export type GarchVerdictTone = 'bull' | 'marginal' | 'bear';

export interface GarchLiveVerdict {
  tone: GarchVerdictTone;
  badgeText: string;
  headline: string;
  explanation: string;
  persistence: number;
  halfLifeLabel: string;
  gjrGamma: number;
  gjrTGamma: number | null;
  leverageConfirmed: boolean;
  vtDeltaDdPct: number;
  vtCostBps: number;
  vtFixedSharpe: number;
  vtGarchSharpe: number;
  dirBonferroni: number;
  dirTested: number;
  dirVerified: number;
}
