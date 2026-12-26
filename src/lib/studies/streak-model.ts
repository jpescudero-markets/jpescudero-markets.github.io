import type {
  LiveAlphaVerdict,
  StreakAssetDataset,
  StreakHorizonStats,
  StreakReversionDataset,
  VolRegimeId,
  VolatilityRegimeMeta,
} from './types';

const DEFAULT_THRESHOLDS = {
  minSampleSize: 50,
  reliableSampleSize: 300,
  zThreshold: 1.96,
  tThreshold: 1.96,
  minPositiveYearRatio: 0.65,
};

export function formatPct(ratio: number, decimals = 1): string {
  return `${(ratio * 100).toFixed(decimals).replace('.', ',')} %`;
}

export function formatPp(deltaRatio: number, decimals = 1): string {
  const val = deltaRatio * 100;
  const sign = val > 0 ? '+' : '';
  return `${sign}${val.toFixed(decimals).replace('.', ',')} pp`;
}

export function formatBps(bps: number, decimals = 2): string {
  const sign = bps > 0 ? '+' : '';
  return `${sign}${bps.toFixed(decimals).replace('.', ',')} bps`;
}

export function formatUnsignedBps(bps: number, decimals = 2): string {
  return `${bps.toFixed(decimals).replace('.', ',')} bps`;
}

export function formatSignedNum(val: number, decimals = 2): string {
  const sign = val > 0 ? '+' : '';
  return `${sign}${val.toFixed(decimals).replace('.', ',')}`;
}

export function formatInt(n: number): string {
  return n.toLocaleString('es-ES');
}

export function inflateRow(row: number[]): StreakHorizonStats {
  return {
    horizon: row[0] ?? 1,
    n: row[1] ?? 0,
    pReversal: row[2] ?? 0,
    ciLow: row[3] ?? 0,
    ciHigh: row[4] ?? 0,
    baselineProb: row[5] ?? 0.5,
    meanReturnBps: row[6] ?? 0,
    baselineReturnBps: row[7] ?? 0,
    medianReturnBps: row[8] ?? 0,
    p10Bps: row[9] ?? 0,
    p25Bps: row[10] ?? 0,
    p75Bps: row[11] ?? 0,
    p90Bps: row[12] ?? 0,
    zScore: row[13] ?? 0,
    tStatGross: row[14] ?? 0,
    spreadCostBps: row[15] ?? 0,
    fixedCostBps: row[16] ?? 0,
    totalCostBps: row[17] ?? 0,
    netMeanReturnBps: row[18] ?? 0,
    netMedianReturnBps: row[19] ?? 0,
    pNetPositive: row[20] ?? 0,
    netCiLow: row[21] ?? 0,
    netCiHigh: row[22] ?? 0,
    tStatNet: row[23] ?? 0,
  };
}

export function getSliceList(
  asset: StreakAssetDataset,
  yearKey: string,
  volKey: VolRegimeId,
  streakKey: string
): StreakHorizonStats[] {
  const sliceId = `${yearKey}|${volKey}`;
  const rawRows = asset.slices?.[sliceId]?.[streakKey];
  if (rawRows && rawRows.length > 0) {
    return rawRows.map(inflateRow);
  }
  return asset.byStreak[streakKey] ?? [];
}

export function getSliceStats(
  asset: StreakAssetDataset,
  yearKey: string,
  volKey: VolRegimeId,
  streakKey: string,
  horizon: number
): StreakHorizonStats | undefined {
  const list = getSliceList(asset, yearKey, volKey, streakKey);
  return list.find((item) => item.horizon === horizon) ?? list[0];
}

export function getYearlySeries(
  asset: StreakAssetDataset,
  volKey: VolRegimeId,
  streakKey: string,
  horizon: number
): Array<{ year: number; stats: StreakHorizonStats }> {
  return asset.years.map((year) => {
    const st = getSliceStats(asset, String(year), volKey, streakKey, horizon);
    return {
      year,
      stats: st ?? inflateRow([horizon]),
    };
  });
}

export function getVolatilitySeries(
  asset: StreakAssetDataset,
  yearKey: string,
  streakKey: string,
  horizon: number
): Array<{ regime: VolatilityRegimeMeta; stats: StreakHorizonStats }> {
  return asset.volatilityRegimes
    .filter((r) => r.id !== 'all')
    .map((regime) => ({
      regime,
      stats: getSliceStats(asset, yearKey, regime.id, streakKey, horizon) ?? inflateRow([horizon]),
    }));
}

export function evaluateLiveAlphaVerdict(
  dataset: StreakReversionDataset,
  asset: StreakAssetDataset,
  yearKey: string,
  volKey: VolRegimeId,
  streakKey: string,
  horizon: number
): LiveAlphaVerdict {
  const thresholds = dataset.verdictThresholds ?? DEFAULT_THRESHOLDS;
  const st = getSliceStats(asset, yearKey, volKey, streakKey, horizon) ?? inflateRow([horizon]);
  const yearly = getYearlySeries(asset, volKey, streakKey, horizon);
  const activeYearly = yearly.filter((item) => item.stats.n > 0);
  const positiveNetYears = activeYearly.filter((item) => item.stats.netMeanReturnBps > 0).length;
  const activeYears = activeYearly.length;
  const yearRatio = activeYears > 0 ? positiveNetYears / activeYears : 0;

  const grossBps = st.meanReturnBps;
  const costBps = st.totalCostBps;
  const netBps = st.netMeanReturnBps;
  const costEatenPct = grossBps > 0.005 ? (costBps / grossBps) * 100 : null;

  if (st.n < thresholds.minSampleSize) {
    return {
      status: 'muestra-insuficiente',
      badgeText: 'MUESTRA PEQUEÑA',
      headline: `Muestra insuficiente (n = ${formatInt(st.n)})`,
      explanation: `Este subfiltro tiene menos de ${thresholds.minSampleSize} ocurrencias. Amplía el año a 2018–2026 o reduce k para evaluar significancia.`,
      grossBps,
      costBps,
      spreadBps: st.spreadCostBps,
      fixedBps: st.fixedCostBps,
      netBps,
      costEatenPct,
      positiveNetYears,
      activeYears,
    };
  }

  if (
    netBps > 0 &&
    st.tStatNet >= thresholds.tThreshold &&
    st.n >= thresholds.reliableSampleSize &&
    yearRatio >= thresholds.minPositiveYearRatio
  ) {
    return {
      status: 'alfa-neto-verificado',
      badgeText: 'ALFA NETO VERIFICADO',
      headline: 'Sobrevive a los costes reales de ejecución',
      explanation: `Expectativa neta positiva (${formatBps(netBps)}) con t = ${formatSignedNum(st.tStatNet)} y ${positiveNetYears}/${activeYears} años en verde tras pagar ${formatUnsignedBps(costBps)} de coste real.`,
      grossBps,
      costBps,
      spreadBps: st.spreadCostBps,
      fixedBps: st.fixedCostBps,
      netBps,
      costEatenPct,
      positiveNetYears,
      activeYears,
    };
  }

  if (netBps > 0) {
    return {
      status: 'alfa-neto-marginal',
      badgeText: 'ALFA MARGINAL · INESTABLE',
      headline: 'Media neta positiva, pero sin robustez estadística',
      explanation: `Quedan ${formatBps(netBps)} tras costes (${formatUnsignedBps(costBps)}), pero t = ${formatSignedNum(st.tStatNet)} (< 1,96) o depende de pocos años (${positiveNetYears}/${activeYears} años netos > 0).`,
      grossBps,
      costBps,
      spreadBps: st.spreadCostBps,
      fixedBps: st.fixedCostBps,
      netBps,
      costEatenPct,
      positiveNetYears,
      activeYears,
    };
  }

  if (grossBps > 0 && (st.zScore >= thresholds.zThreshold || st.tStatGross >= thresholds.tThreshold)) {
    const pctTxt = costEatenPct !== null ? `${Math.round(costEatenPct).toLocaleString('es-ES')} %` : '>100 %';
    return {
      status: 'anulado-por-costes',
      badgeText: 'SIN ALFA · COMIDO POR COSTES',
      headline: 'Sí hay rebote estadístico, pero los costes lo destruyen',
      explanation: `El precio rebota ${formatBps(grossBps)} (z = ${formatSignedNum(st.zScore)}), pero ejecutar cuesta ${formatUnsignedBps(costBps)} (${pctTxt} de la ventaja bruta), dejando ${formatBps(netBps)} netos.`,
      grossBps,
      costBps,
      spreadBps: st.spreadCostBps,
      fixedBps: st.fixedCostBps,
      netBps,
      costEatenPct,
      positiveNetYears,
      activeYears,
    };
  }

  return {
    status: 'sin-alfa',
    badgeText: 'SIN ALFA',
    headline: grossBps < -0.05 ? 'Continuación bajista + fricción de costes' : 'Ruido estadístico sin ventaja operable',
    explanation:
      grossBps < -0.05
        ? `Lejos de girar al alza, el precio sigue cayendo de media (${formatBps(grossBps)} brutos) y suma ${formatUnsignedBps(costBps)} de coste (${formatBps(netBps)} netos).`
        : `El movimiento bruto (${formatBps(grossBps)}, z = ${formatSignedNum(st.zScore)}) no se distingue del azar y tras costes cae a ${formatBps(netBps)}.`,
    grossBps,
    costBps,
    spreadBps: st.spreadCostBps,
    fixedBps: st.fixedCostBps,
    netBps,
    costEatenPct,
    positiveNetYears,
    activeYears,
  };
}
