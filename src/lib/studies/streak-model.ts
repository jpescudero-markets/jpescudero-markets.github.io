import type { StreakAssetDataset, StreakHorizonStats } from './types';

export function formatPct(ratio: number, decimals = 1): string {
  return `${(ratio * 100).toFixed(decimals).replace('.', ',')} %`;
}

export function formatPp(deltaRatio: number, decimals = 1): string {
  const val = deltaRatio * 100;
  const sign = val > 0 ? '+' : '';
  return `${sign}${val.toFixed(decimals).replace('.', ',')} pp`;
}

export function formatBps(bps: number, decimals = 1): string {
  const sign = bps > 0 ? '+' : '';
  return `${sign}${bps.toFixed(decimals).replace('.', ',')} bps`;
}

export function formatInt(n: number): string {
  return n.toLocaleString('es-ES');
}

export function getStats(
  asset: StreakAssetDataset,
  streakK: number,
  horizon: number
): StreakHorizonStats | undefined {
  const list = asset.byStreak[String(streakK)];
  if (!list) return undefined;
  return list.find((item) => item.horizon === horizon) ?? list[0];
}

export function computeWilsonInterval(successes: number, total: number, z = 1.96): [number, number] {
  if (total <= 0) return [0, 0];
  const p = successes / total;
  const z2 = z * z;
  const denom = 1 + z2 / total;
  const center = (p + z2 / (2 * total)) / denom;
  const margin = (z * Math.sqrt((p * (1 - p) + z2 / (4 * total)) / total)) / denom;
  return [Math.max(0, center - margin), Math.min(1, center + margin)];
}
