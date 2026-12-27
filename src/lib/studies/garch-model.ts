import type {
  GarchAssetDataset,
  GarchLiveVerdict,
  GarchOosModelId,
  GarchPersistenceDataset,
  GarchRegimeId,
  GarchTimeframeId,
  GarchVtStrategyId,
} from './types';

export const GARCH_TIMEFRAMES: GarchTimeframeId[] = ['1m', '5m', '15m', '1h', '4h', '1d'];

export const ASSET_ENGLISH_LABELS: Record<string, string> = {
  EURUSD: 'EUR/USD',
  SP500: 'S&P 500',
  XAUUSD: 'XAU/USD',
};

export const ASSET_LONG_LABELS: Record<string, string> = {
  EURUSD: 'EUR/USD',
  SP500: 'S&P 500',
  XAUUSD: 'XAU/USD (Gold)',
};

export const OOS_MODEL_LABELS: Record<GarchOosModelId | string, string> = {
  naive_last: 'Naive last',
  ma_20: 'MA(20)',
  ewma_094: 'EWMA (0.94)',
  garch11: 'GARCH(1,1)',
  gjr11: 'GJR-GARCH(1,1)',
  deseas_garch11: 'Deseas. GARCH',
};

export const VT_STRATEGY_LABELS: Record<GarchVtStrategyId, string> = {
  fixed_1x: 'Fixed 1×',
  inv_atr20: 'Inv. ATR(20)',
  inv_ewma: 'Inv. EWMA',
  inv_garch11: 'Inv. GARCH(1,1)',
};

export const REGIME_LABELS: Record<GarchRegimeId | string, string> = {
  low: 'Low (<P33)',
  mid: 'Mid (P33–P67)',
  high: 'High (P67–P90)',
  extreme: 'Extreme (≥P90)',
  low_mid: 'Low–Mid',
  high_extreme: 'High–Ext.',
  all: 'All regimes',
};

export const REGIME_SHORT_LABELS: Record<GarchRegimeId | string, string> = {
  low: 'Low',
  mid: 'Mid',
  high: 'High',
  extreme: 'Extreme',
};

export const SHOCK_LABELS: Record<string, string> = {
  small: 'Small',
  medium: 'Medium',
  p90: 'P90',
  p95: 'P95',
  p99: 'P99',
  down_p95: 'Down P95',
  up_p95: 'Up P95',
  down_p90: 'Down P90',
  up_p90: 'Up P90',
};

export function formatAssetLabel(asset: GarchAssetDataset, long = false): string {
  if (long) return ASSET_LONG_LABELS[asset.symbol] ?? asset.label;
  return ASSET_ENGLISH_LABELS[asset.symbol] ?? asset.label;
}

export function formatModelName(id: string): string {
  return OOS_MODEL_LABELS[id] ?? id;
}

export function formatStrategyName(id: GarchVtStrategyId): string {
  return VT_STRATEGY_LABELS[id] ?? id;
}

export function formatRegimeLabel(id: string, short = false): string {
  if (short) return REGIME_SHORT_LABELS[id] ?? id;
  return REGIME_LABELS[id] ?? id;
}

export function formatShockLabel(id: string): string {
  return SHOCK_LABELS[id] ?? id;
}

export function formatHalfLife(bars: number | null | undefined, hours: number | null | undefined): string {
  if (bars === null || bars === undefined || !Number.isFinite(bars)) return '—';
  const barsTxt = bars >= 1000 ? `${Math.round(bars).toLocaleString('en-US')} bars` : `${bars.toFixed(1)} bars`;
  if (hours === null || hours === undefined || !Number.isFinite(hours)) return barsTxt;
  if (hours >= 48) {
    return `${barsTxt} (${(hours / 24).toFixed(1)} d)`;
  }
  return `${barsTxt} (${hours.toFixed(1)} h)`;
}

export function formatSigned(val: number | null | undefined, decimals = 2): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  const sign = val > 0 ? '+' : '';
  return `${sign}${val.toFixed(decimals)}`;
}

export function formatNum(val: number | null | undefined, decimals = 2): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return val.toFixed(decimals);
}

export function formatPctShare(val: number | null | undefined, decimals = 1): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return 'N/A (1d)';
  return `${(val * 100).toFixed(decimals)}%`;
}

export function getGarchDatasetTotals(dataset: GarchPersistenceDataset) {
  let totalBars1m = 0;
  let dirTested = 0;
  let dirVerified = 0;
  let dirBonferroni = 0;

  for (const asset of dataset.assets) {
    totalBars1m += asset.totalBars1m;
    for (const row of asset.summaryMatrix) {
      dirTested += row.dirTested;
      dirVerified += row.dirVerified;
      dirBonferroni += row.dirBonferroni;
    }
  }

  return { totalBars1m, dirTested, dirVerified, dirBonferroni };
}

export function evaluateGarchLiveVerdict(
  asset: GarchAssetDataset,
  tfKey: GarchTimeframeId
): GarchLiveVerdict {
  const tf = asset.timeframes[tfKey];
  const g = tf.garch.garch11Normal;
  const gjr = tf.garch.gjrGarch11Normal;
  const vtFixed = tf.applications.volatilityTargeting.strategies.fixed_1x;
  const vtGarch = tf.applications.volatilityTargeting.strategies.inv_garch11;
  const cd = tf.applications.conditionalDirectional;

  const persistence = g.persistence;
  const halfLifeLabel = formatHalfLife(g.halfLifeBars, g.halfLifeHours);
  const gjrGamma = gjr.gamma;
  const gjrTGamma = gjr.tGamma;
  const leverageConfirmed = tf.garch.leverageConfirmed;

  const vtDeltaDdPct = vtGarch.maxDrawdownPct - vtFixed.maxDrawdownPct;
  const vtCostBps = vtGarch.annCostBps;
  const vtFixedSharpe = vtFixed.sharpe;
  const vtGarchSharpe = vtGarch.sharpe;
  const dirBonferroni = cd.bonferroniSurvivors;
  const dirTested = cd.testedCells;
  const dirVerified = cd.verifiedNetCells;

  const assetName = formatAssetLabel(asset);
  const ceilNote = persistence >= 0.99975 ? ' (hits 0.9998 ceiling)' : '';
  const levPhrase = leverageConfirmed
    ? `Leverage confirmed (γ = ${formatSigned(gjrGamma, 3)}, t = ${formatSigned(gjrTGamma, 2)}).`
    : gjrTGamma !== null && gjrTGamma <= -2.0
      ? `Inverted asymmetry (γ = ${formatSigned(gjrGamma, 3)}, t = ${formatSigned(gjrTGamma, 2)}): up-shocks lift future vol more.`
      : `No significant leverage (γ = ${formatSigned(gjrGamma, 3)}, t = ${formatSigned(gjrTGamma, 2)}).`;

  const preBonfNote =
    dirVerified > 0 && dirBonferroni === 0
      ? ` ${dirVerified}/${dirTested} passes unadjusted t≥2, but 0/${dirTested} survives Bonferroni (|t| ≥ ${cd.bonferroniTThreshold.toFixed(1)}).`
      : ` ${dirBonferroni}/${dirTested} directional cells survive Bonferroni.`;

  if (vtGarch.maxDrawdownPct < vtFixed.maxDrawdownPct && vtGarch.sharpe >= vtFixed.sharpe && vtCostBps < 50) {
    return {
      tone: 'bull',
      badgeText: 'RISK IMPROVED · 0 DIR ALPHA',
      headline: `${assetName} ${tfKey}: vol targeting cuts MaxDD and lifts Sharpe`,
      explanation: `Persistence α+β = ${persistence.toFixed(4)}${ceilNote}. ${levPhrase} Inv. GARCH(1,1) trims MaxDD from ${vtFixed.maxDrawdownPct.toFixed(1)}% to ${vtGarch.maxDrawdownPct.toFixed(1)}% and excess kurtosis from ${vtFixed.excessKurtosis.toFixed(1)} to ${vtGarch.excessKurtosis.toFixed(1)} for ${vtCostBps.toFixed(1)} bps/yr.${preBonfNote}`,
      persistence,
      halfLifeLabel,
      gjrGamma,
      gjrTGamma,
      leverageConfirmed,
      vtDeltaDdPct,
      vtCostBps,
      vtFixedSharpe,
      vtGarchSharpe,
      dirBonferroni,
      dirTested,
      dirVerified,
    };
  }

  if (vtGarch.maxDrawdownPct < vtFixed.maxDrawdownPct && vtCostBps < 100) {
    return {
      tone: 'marginal',
      badgeText: 'DD REDUCED · SHARPE FLAT/LOWER',
      headline: `${assetName} ${tfKey}: lower tail risk, modest Sharpe trade-off`,
      explanation: `Persistence α+β = ${persistence.toFixed(4)}${ceilNote}. ${levPhrase} Inv. GARCH(1,1) cuts MaxDD from ${vtFixed.maxDrawdownPct.toFixed(1)}% to ${vtGarch.maxDrawdownPct.toFixed(1)}% for only ${vtCostBps.toFixed(1)} bps/yr, while Sharpe shifts ${vtFixed.sharpe.toFixed(2)} → ${vtGarch.sharpe.toFixed(2)}.${preBonfNote}`,
      persistence,
      halfLifeLabel,
      gjrGamma,
      gjrTGamma,
      leverageConfirmed,
      vtDeltaDdPct,
      vtCostBps,
      vtFixedSharpe,
      vtGarchSharpe,
      dirBonferroni,
      dirTested,
      dirVerified,
    };
  }

  return {
    tone: 'bear',
    badgeText: 'TURNOVER DRAG · 0 DIR ALPHA',
    headline: `${assetName} ${tfKey}: rebalancing friction dominates risk control`,
    explanation: `Persistence α+β = ${persistence.toFixed(4)}${ceilNote}. ${levPhrase} Fast rebalancing burns ${vtCostBps.toLocaleString('en-US', { maximumFractionDigits: 1 })} bps/yr, dropping Sharpe from ${vtFixed.sharpe.toFixed(2)} to ${vtGarch.sharpe.toFixed(2)}.${preBonfNote}`,
    persistence,
    halfLifeLabel,
    gjrGamma,
    gjrTGamma,
    leverageConfirmed,
    vtDeltaDdPct,
    vtCostBps,
    vtFixedSharpe,
    vtGarchSharpe,
    dirBonferroni,
    dirTested,
    dirVerified,
  };
}
