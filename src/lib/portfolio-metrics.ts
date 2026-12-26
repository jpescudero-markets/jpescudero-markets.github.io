import type { PortfolioSeriesPoint } from '@/lib/studies/types';

export type PortfolioRange = '1y' | '3y' | 'all';

export interface MonthlyWindowMetrics {
  months: number;
  startDate: string;
  endDate: string;
  startMonth: string;
  endMonth: string;
  cumulativeReturnPct: number;
  maxDrawdownPct: number;
  annualVolatilityPct: number | null;
  sharpeAnnualized: number | null;
  profitFactor: number | null;
  positiveMonthsPct: number;
}

export interface RebasedMonthlyPoint {
  month: string;
  date: string;
  portfolio: number;
  benchmark: number;
  drawdownPct: number;
  portfolioMomPct: number | null;
  benchmarkMomPct: number | null;
}

export function slicePortfolioSeries(
  series: PortfolioSeriesPoint[],
  range: PortfolioRange
): PortfolioSeriesPoint[] {
  if (!series.length) return [];
  if (range === '1y') return series.slice(-13);
  if (range === '3y') return series.slice(-37);
  return series;
}

export function computeMonthlyMetrics(
  points: PortfolioSeriesPoint[],
  key: 'portfolio' | 'benchmark',
  annualizationFactor = 12,
  riskFreeRatePct = 0
): MonthlyWindowMetrics {
  if (points.length < 2) {
    const only = points[0];
    return {
      months: 0,
      startDate: only?.date ?? '',
      endDate: only?.date ?? '',
      startMonth: only?.month ?? '',
      endMonth: only?.month ?? '',
      cumulativeReturnPct: 0,
      maxDrawdownPct: 0,
      annualVolatilityPct: null,
      sharpeAnnualized: null,
      profitFactor: null,
      positiveMonthsPct: 0,
    };
  }

  const vals = points.map((p) => p[key]);
  const monthlyReturns: number[] = [];
  for (let i = 1; i < vals.length; i++) {
    monthlyReturns.push(vals[i] / vals[i - 1] - 1);
  }

  const rfMonthly = riskFreeRatePct / 100 / annualizationFactor;
  const excessReturns = monthlyReturns.map((r) => r - rfMonthly);
  const n = monthlyReturns.length;

  const meanExcess = excessReturns.reduce((acc, r) => acc + r, 0) / n;
  let std: number | null = null;
  if (n > 1) {
    const variance =
      excessReturns.reduce((acc, r) => acc + (r - meanExcess) ** 2, 0) / (n - 1);
    std = Math.sqrt(variance);
  }

  const annualVolPct = std !== null ? std * Math.sqrt(annualizationFactor) * 100 : null;
  const sharpe =
    std !== null && std > 0 ? (meanExcess / std) * Math.sqrt(annualizationFactor) : null;

  const posSum = monthlyReturns.filter((r) => r > 0).reduce((acc, r) => acc + r, 0);
  const negSum = Math.abs(
    monthlyReturns.filter((r) => r < 0).reduce((acc, r) => acc + r, 0)
  );
  const profitFactor = negSum > 0 ? posSum / negSum : posSum > 0 ? Infinity : null;

  const positiveCount = monthlyReturns.filter((r) => r > 0).length;
  const positiveMonthsPct = (positiveCount / n) * 100;
  const cumulativeReturnPct = (vals[vals.length - 1] / vals[0] - 1) * 100;

  let peak = vals[0];
  let maxDrawdownPct = 0;
  for (const v of vals) {
    if (v > peak) peak = v;
    const dd = (v / peak - 1) * 100;
    if (dd < maxDrawdownPct) maxDrawdownPct = dd;
  }

  return {
    months: n,
    startDate: points[0].date,
    endDate: points[points.length - 1].date,
    startMonth: points[0].month,
    endMonth: points[points.length - 1].month,
    cumulativeReturnPct,
    maxDrawdownPct,
    annualVolatilityPct: annualVolPct,
    sharpeAnnualized: sharpe,
    profitFactor,
    positiveMonthsPct,
  };
}

export function buildRebasedCurve(points: PortfolioSeriesPoint[]): RebasedMonthlyPoint[] {
  if (!points.length) return [];
  const basePortfolio = points[0].portfolio;
  const baseBenchmark = points[0].benchmark;
  let peak = 100;

  return points.map((p, idx) => {
    const portfolio = (p.portfolio / basePortfolio) * 100;
    const benchmark = (p.benchmark / baseBenchmark) * 100;
    if (portfolio > peak) peak = portfolio;
    const drawdownPct = (portfolio / peak - 1) * 100;

    const prev = idx > 0 ? points[idx - 1] : null;
    const portfolioMomPct = prev ? (p.portfolio / prev.portfolio - 1) * 100 : null;
    const benchmarkMomPct = prev ? (p.benchmark / prev.benchmark - 1) * 100 : null;

    return {
      month: p.month,
      date: p.date,
      portfolio,
      benchmark,
      drawdownPct,
      portfolioMomPct,
      benchmarkMomPct,
    };
  });
}

export function formatSignedPct(val: number, digits = 2): string {
  const prefix = val > 0 ? '+' : '';
  return `${prefix}${val.toFixed(digits)}%`;
}

export function formatProfitFactor(val: number | null): string {
  if (val === null) return '—';
  if (!Number.isFinite(val)) return '∞';
  return val.toFixed(2);
}

const EXPOSURE_LABEL_EN: Record<string, string> = {
  'Renta variable': 'Equities',
  'Renta fija': 'Fixed income',
  Efectivo: 'Cash',
  Liquidez: 'Cash',
  'Estados Unidos': 'United States',
  'Mercados emergentes': 'Emerging markets',
  'Mercados desarrollados': 'Developed markets',
  Europa: 'Europe',
  Global: 'Global',
};

export function formatExposureLabel(raw: string): string {
  return EXPOSURE_LABEL_EN[raw] ?? raw;
}
