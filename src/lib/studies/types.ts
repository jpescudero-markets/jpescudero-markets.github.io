/**
 * Contrato de exportación v2 conectado a `backtesting-engine` (privado)
 * para estudios estadísticos en dos partes:
 *   Parte I  — Estadística pura (retorno y probabilidad bruta)
 *   Parte II — Realidad operativa (spread observado 1m + comisión + slippage -> neto)
 */

export type VolRegimeId = 'all' | 'low' | 'mid' | 'high' | 'extreme';

export type AlphaVerdictStatus =
  | 'alfa-neto-verificado'
  | 'alfa-neto-marginal'
  | 'anulado-por-costes'
  | 'sin-alfa'
  | 'muestra-insuficiente';

export interface StreakHorizonStats {
  /** Horizonte en velas de 1 minuto (+1, +3, +5, +15, +30) */
  horizon: number;
  /** Número de episodios observados para (activo, año, volatilidad, racha k, horizonte h) */
  n: number;
  /** Parte I: Probabilidad empírica de cierre C_{t+h} > C_t */
  pReversal: number;
  /** Intervalo de confianza de Wilson 95% [inferior, superior] para pReversal */
  ciLow: number;
  ciHigh: number;
  /** Probabilidad base incondicional para el mismo corte (activo, año, volatilidad, h) */
  baselineProb: number;
  /** Retorno medio bruto en puntos básicos (bps) */
  meanReturnBps: number;
  /** Retorno medio incondicional (baseline) en bps */
  baselineReturnBps: number;
  /** Mediana bruta en bps */
  medianReturnBps: number;
  /** Percentiles brutos en bps */
  p10Bps: number;
  p25Bps: number;
  p75Bps: number;
  p90Bps: number;
  /** Estadístico z frente a la probabilidad base incondicional */
  zScore: number;
  /** Estadístico t de retorno medio bruto > 0 */
  tStatGross: number;
  /** Parte II: Coste medio de spread observado (0.5*entrada + 0.5*salida) en bps */
  spreadCostBps: number;
  /** Coste fijo round-trip (comisión + slippage configurado) en bps */
  fixedCostBps: number;
  /** Coste efectivo total round-trip (bruto - neto causal desde O_{t+1}) en bps */
  totalCostBps: number;
  /** Retorno medio neto tras costes reales en bps */
  netMeanReturnBps: number;
  /** Mediana neta tras costes reales en bps */
  netMedianReturnBps: number;
  /** Proporción de episodios con retorno neto > 0 tras costes */
  pNetPositive: number;
  netCiLow: number;
  netCiHigh: number;
  /** Estadístico t de retorno medio neto > 0 */
  tStatNet: number;
}

export interface StreakCandle {
  /** Precio relativo en bps respecto a la apertura de la primera vela de la racha */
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
  outcome: 'giro' | 'continuacion';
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
  /** Corte completo "all|all" expandido por clave de racha ("5".."10", "5+") */
  byStreak: Record<string, StreakHorizonStats[]>;
  /** Cubo compacto indexado por "${yearKey}|${volKey}" -> streakKey -> filas numéricas */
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

export interface PortfolioSnapshot {
  schemaVersion: string;
  sourceMode: 'synthetic-demo' | 'live-feed';
  updatedAt: string;
  currency: string;
  disclaimer: string;
  summary: {
    totalReturnPct: number;
    ytdReturnPct: number;
    maxDrawdownPct: number;
    sharpeRatio: number;
    annualVolPct: number;
    profitFactor: number;
    winRatePct: number;
    totalTrades: number;
  };
  darwin: {
    status: 'en-preparacion' | 'incubacion' | 'activo';
    ticker: string | null;
    targetDScore: string;
    trackRecordMonths: number;
    url: string | null;
    note: string;
  };
  equityCurve: Array<{
    date: string;
    equity: number;
    drawdownPct: number;
    benchmark: number;
  }>;
  allocation: Array<{
    bucket: string;
    weightPct: number;
    strategyCount: number;
    note: string;
  }>;
  positions: Array<{
    symbol: string;
    side: 'Largo' | 'Corto' | 'Liquidez';
    weightPct: number;
    entry: string;
    current: string;
    pnlPct: number;
    horizon: string;
  }>;
}
