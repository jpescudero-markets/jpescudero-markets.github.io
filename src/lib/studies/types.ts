/**
 * Contrato de exportación pensado para conectar `backtesting-engine` (privado)
 * con esta web editorial (pública) sin exponer lógica propietaria.
 */

export interface StreakHorizonStats {
  /** Horizonte en velas de 1 minuto (+1, +3, +5, +15, +30) */
  horizon: number;
  /** Número de episodios observados para (activo, racha k, horizonte h) */
  n: number;
  /** Probabilidad empírica de cierre por encima del cierre de la última vela roja (giro alcista) */
  pReversal: number;
  /** Intervalo de confianza de Wilson 95% [inferior, superior] */
  ciLow: number;
  ciHigh: number;
  /** Probabilidad base incondicional para el mismo activo y horizonte */
  baselineProb: number;
  /** Retorno medio condicional en puntos básicos (bps) */
  meanReturnBps: number;
  /** Retorno medio incondicional (baseline) en bps */
  baselineReturnBps: number;
  /** Mediana condicional en bps */
  medianReturnBps: number;
  /** Percentil 25 y 75 condicionales en bps (para el cono de trayectoria) */
  p25Bps: number;
  p75Bps: number;
  /** Percentil 10 y 90 condicionales en bps */
  p10Bps: number;
  p90Bps: number;
  /** Estadístico z frente a la probabilidad base incondicional */
  zScore: number;
}

export interface StreakCandle {
  /** Apertura relativa en bps respecto al inicio de la racha */
  o: number;
  h: number;
  l: number;
  c: number;
}

export interface StreakEpisode {
  id: string;
  label: string;
  session: string;
  streakLength: number;
  /** Velas de la racha negativa (longitud = streakLength) */
  streakCandles: StreakCandle[];
  /** Velas posteriores (p.ej. +15m) para el modo replay */
  forwardCandles: StreakCandle[];
  forwardReturn1mBps: number;
  forwardReturn5mBps: number;
  outcome: 'giro' | 'continuacion';
}

export interface StreakAssetDataset {
  symbol: string;
  label: string;
  description: string;
  totalBars1m: number;
  period: string;
  spreadAssumptionBps: number;
  horizons: number[];
  /** Mapa por longitud de racha k ("1".."10") -> lista de métricas por horizonte */
  byStreak: Record<string, StreakHorizonStats[]>;
  /** Histograma normalizado para comparar base vs condicional (k=7, h=+1m) */
  distribution: {
    binCentersBps: number[];
    baselineDensity: number[];
    conditionalK7Density: number[];
  };
  episodes: StreakEpisode[];
}

export interface StreakReversionDataset {
  schemaVersion: string;
  studyId: string;
  sourceMode: 'synthetic-demo' | 'backtesting-engine';
  generatedAt: string;
  disclaimer: string;
  assets: StreakAssetDataset[];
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
