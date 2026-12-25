import type { StreakAssetDataset, StreakHorizonStats, StreakReversionDataset } from '@/lib/studies/types';
import { formatBps, formatInt, formatPct, formatPp, getStats } from '@/lib/studies/streak-model';

interface LabState {
  dataset: StreakReversionDataset;
  assetIndex: number;
  streakK: number;
  horizon: number;
  view: 'anatomy' | 'matrix' | 'distribution' | 'episodes';
  episodeIndex: number;
  replayProgress: number;
  replaying: boolean;
  hoverCell: { k: number; h: number } | null;
  hoverHorizon: number | null;
}

let labCleanup: (() => void) | null = null;
let labRaf: number | null = null;

function initStreakLab() {
  if (labCleanup) {
    labCleanup();
    labCleanup = null;
  }

  const root = document.getElementById('streak-lab-root');
  const canvas = document.getElementById('streak-lab-canvas') as HTMLCanvasElement | null;
  const dataEl = document.getElementById('streak-initial-data');
  if (!root || !canvas || !dataEl) return;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  let dataset: StreakReversionDataset;
  try {
    dataset = JSON.parse(dataEl.textContent || '{}');
  } catch {
    return;
  }
  if (!dataset.assets?.length) return;

  const state: LabState = {
    dataset,
    assetIndex: 0,
    streakK: 7,
    horizon: 1,
    view: 'anatomy',
    episodeIndex: 0,
    replayProgress: 1,
    replaying: false,
    hoverCell: null,
    hoverHorizon: null,
  };

  let width = 0;
  let height = 0;
  let animPhase = 0;
  let transitionPulse = 0;

  // Bind DOM outputs (inside lab AND sticky PDP right column)
  const statN = document.getElementById('lab-stat-n');
  const statCi = document.getElementById('lab-stat-ci');
  const statBps = document.getElementById('lab-stat-bps');
  const statZ = document.getElementById('lab-stat-z');
  const capAsset = document.getElementById('lab-caption-asset');
  const capSpread = document.getElementById('lab-caption-spread');
  const tooltip = document.getElementById('streak-lab-tooltip');
  const epBar = document.getElementById('streak-episodes-bar');
  const epList = document.getElementById('streak-episodes-list');
  const replayBtn = document.getElementById('streak-replay-btn');

  // External PDP controls (Everyday Needs right-hand sticky rail)
  const kValueEl = document.getElementById('pdp-streak-value');
  const kMinus = document.getElementById('pdp-streak-minus');
  const kPlus = document.getElementById('pdp-streak-plus');
  const pdpMetric = document.getElementById('pdp-headline-metric');
  const pdpMetricLabel = document.getElementById('pdp-headline-label');
  const pdpDelta = document.getElementById('pdp-headline-delta');
  const pdpAssetBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-asset-idx]'));
  const pdpHorizonBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-horizon-val]'));
  const tabBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-lab-view]'));

  const getAsset = (): StreakAssetDataset => state.dataset.assets[state.assetIndex];

  const renderEpisodesBar = () => {
    if (!epList || !epBar) return;
    epBar.classList.toggle('hidden', state.view !== 'episodes');
    epBar.classList.toggle('flex', state.view === 'episodes');
    const asset = getAsset();
    epList.innerHTML = '';
    asset.episodes.forEach((ep, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const active = idx === state.episodeIndex;
      btn.textContent = `${String(idx + 1).padStart(2, '0')} · ${ep.outcome === 'giro' ? 'Giro' : 'Cont.'} (${ep.streakLength})`;
      btn.className = active
        ? 'border border-[#2d2e2f] bg-[#2d2e2f] px-2.5 py-1 font-mono text-[10.5px] text-[#f6f5f1] cursor-pointer'
        : 'border border-[#d5d2ca] bg-transparent px-2.5 py-1 font-mono text-[10.5px] text-[#5c5e58] hover:border-[#2d2e2f] hover:text-[#2d2e2f] cursor-pointer';
      btn.addEventListener('click', () => {
        state.episodeIndex = idx;
        state.replayProgress = 0;
        state.replaying = true;
        renderEpisodesBar();
      });
      epList.appendChild(btn);
    });
  };

  const syncStatsUI = () => {
    const asset = getAsset();
    const st = getStats(asset, state.streakK, state.horizon);
    if (!st) return;

    if (statN) statN.textContent = formatInt(st.n);
    if (statCi) statCi.textContent = `${(st.ciLow * 100).toFixed(1).replace('.', ',')}–${(st.ciHigh * 100).toFixed(1).replace('.', ',')} %`;
    if (statBps) statBps.textContent = formatBps(st.meanReturnBps, 2);
    if (statZ) {
      const sign = st.zScore > 0 ? '+' : '';
      statZ.textContent = `${sign}${st.zScore.toFixed(2).replace('.', ',')}`;
    }
    if (capAsset) capAsset.textContent = `${asset.label} · ${asset.period}`;
    if (capSpread) capSpread.textContent = asset.spreadAssumptionBps.toFixed(1).replace('.', ',');

    if (kValueEl) kValueEl.textContent = String(state.streakK);
    if (pdpMetric) pdpMetric.textContent = formatPct(st.pReversal, 1);
    if (pdpMetricLabel) pdpMetricLabel.textContent = `P(giro alcista en +${state.horizon}m | ${state.streakK} rojas)`;
    if (pdpDelta) {
      const diff = st.pReversal - st.baselineProb;
      pdpDelta.textContent = `${formatPp(diff, 1)} sobre base (${formatPct(st.baselineProb, 1)})`;
    }

    pdpAssetBtns.forEach((btn) => {
      const active = Number(btn.dataset.assetIdx) === state.assetIndex;
      btn.classList.toggle('border-[var(--border-strong)]', active);
      btn.classList.toggle('text-[var(--fg)]', active);
      btn.classList.toggle('bg-[var(--bg-subtle)]', active);
      btn.classList.toggle('border-[var(--border)]', !active);
      btn.classList.toggle('text-[var(--fg-muted)]', !active);
    });

    pdpHorizonBtns.forEach((btn) => {
      const active = Number(btn.dataset.horizonVal) === state.horizon;
      btn.classList.toggle('border-[var(--border-strong)]', active);
      btn.classList.toggle('bg-[var(--fg)]', active);
      btn.classList.toggle('text-[var(--bg)]', active);
      btn.classList.toggle('border-[var(--border)]', !active);
      btn.classList.toggle('text-[var(--fg-muted)]', !active);
    });

    tabBtns.forEach((btn) => {
      const active = btn.dataset.labView === state.view;
      btn.setAttribute('aria-selected', String(active));
      btn.classList.toggle('border-[#2d2e2f]', active);
      btn.classList.toggle('font-medium', active);
      btn.classList.toggle('text-[#2d2e2f]', active);
      btn.classList.toggle('border-transparent', !active);
      btn.classList.toggle('font-normal', !active);
      btn.classList.toggle('text-[#666862]', !active);
    });
  };

  /* -----------------------------------------------------------------------
     Drawing View 1: Anatomía de la racha + cono de probabilidad condicional
     ----------------------------------------------------------------------- */
  const drawAnatomy = () => {
    const asset = getAsset();
    const k = state.streakK;
    const statsList = asset.byStreak[String(k)] || [];
    const padL = width < 520 ? 30 : 48;
    const padR = width < 520 ? 22 : 38;
    const padT = 44;
    const padB = 72;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    const splitX = padL + plotW * 0.54;
    const endY = padT + plotH * 0.66;
    const topY = padT + plotH * 0.08;

    // Quiet section labels
    ctx.fillStyle = '#6c6e68';
    ctx.font = '10px "IBM Plex Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`01 / Racha bajista (k = ${k})`, padL, 26);
    ctx.textAlign = 'right';
    ctx.fillText(`02 / Respuesta condicional (+1m → +30m)`, width - padR, 26);

    // Subtle baseline at streak end (t = 0)
    ctx.strokeStyle = 'rgba(45, 46, 47, 0.16)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(padL, endY);
    ctx.lineTo(width - padR, endY);
    ctx.stroke();
    ctx.setLineDash([]);

    // Vertical split separator ("ahora")
    ctx.strokeStyle = 'rgba(45, 46, 47, 0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(splitX, padT);
    ctx.lineTo(splitX, padT + plotH + 6);
    ctx.stroke();

    ctx.fillStyle = '#4d4f49';
    ctx.font = '9.5px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('t = 0', splitX, padT + plotH + 20);

    // Draw k consecutive bearish candles approaching splitX
    const candleZoneW = splitX - padL - 22;
    const cStep = candleZoneW / Math.max(k, 4);
    const bodyW = Math.max(7, Math.min(20, cStep * 0.54));
    const startOffsetX = splitX - 14 - k * cStep;
    const dropPerBar = (endY - topY) / k;

    const pseudo = (seed: number) => {
      const x = Math.sin(seed * 91.7 + k * 17.3 + state.assetIndex * 11.1) * 43758.5453;
      return x - Math.floor(x);
    };

    for (let i = 0; i < k; i++) {
      const x = startOffsetX + (i + 0.5) * cStep;
      const ratio = 0.72 + pseudo(i + 1) * 0.45;
      const yO = topY + i * dropPerBar;
      const yC = Math.min(endY, topY + (i + 1) * dropPerBar - 1);
      const bodyH = Math.max(6, (yC - yO) * Math.min(1, ratio));
      const yMidTop = yC - bodyH;
      const wickH = Math.max(3, 6 + pseudo(i + 20) * 10);
      const wickL = Math.max(3, 5 + pseudo(i + 40) * 10);

      const pulse = transitionPulse * (1 - i / k) * 6;
      ctx.strokeStyle = '#9a493a';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(x, yMidTop - wickH - pulse);
      ctx.lineTo(x, yC + wickL - pulse);
      ctx.stroke();

      ctx.fillStyle = i === k - 1 ? '#8c3d2e' : '#a85545';
      ctx.fillRect(x - bodyW / 2, yMidTop - pulse, bodyW, bodyH);

      // Tiny index beneath candle
      ctx.fillStyle = '#7b7d77';
      ctx.font = '9px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`-${k - i}`, x, padT + plotH + 20);
    }

    // Probability cone forward across horizons [+1, +3, +5, +15, +30]
    const fwdZoneW = width - padR - splitX - 18;
    const hPositions = statsList.map((st, idx) => ({
      st,
      x: splitX + 18 + ((idx + 0.3) / (statsList.length - 0.1)) * fwdZoneW,
    }));

    // Scale bps to pixels using max p90/p10 across horizons
    const maxAbsBps = Math.max(
      1,
      ...statsList.map((s) => Math.max(Math.abs(s.p90Bps), Math.abs(s.p10Bps)))
    );
    const bpsToY = (bps: number) => endY - (bps / maxAbsBps) * (plotH * 0.44);

    // P10–P90 wide faint cone
    ctx.fillStyle = 'rgba(66, 93, 75, 0.08)';
    ctx.beginPath();
    ctx.moveTo(splitX, endY);
    hPositions.forEach((p) => ctx.lineTo(p.x, bpsToY(p.st.p90Bps)));
    for (let i = hPositions.length - 1; i >= 0; i--) {
      ctx.lineTo(hPositions[i].x, bpsToY(hPositions[i].st.p10Bps));
    }
    ctx.closePath();
    ctx.fill();

    // P25–P75 inner cone
    ctx.fillStyle = 'rgba(66, 93, 75, 0.18)';
    ctx.beginPath();
    ctx.moveTo(splitX, endY);
    hPositions.forEach((p) => ctx.lineTo(p.x, bpsToY(p.st.p75Bps)));
    for (let i = hPositions.length - 1; i >= 0; i--) {
      ctx.lineTo(hPositions[i].x, bpsToY(hPositions[i].st.p25Bps));
    }
    ctx.closePath();
    ctx.fill();

    // Faint ghost median-noise paths for atmospheric storytelling
    for (let g = 0; g < 9; g++) {
      ctx.strokeStyle = g % 3 === 0 ? 'rgba(168, 85, 69, 0.16)' : 'rgba(66, 93, 75, 0.14)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(splitX, endY);
      hPositions.forEach((p, idx) => {
        const wave = Math.sin(animPhase * 0.8 + g * 1.4 + idx * 0.9) * 0.12;
        const mix = (g / 8) * 1.4 - 0.7 + wave;
        const bps = p.st.medianReturnBps + mix * ((p.st.p75Bps - p.st.p25Bps) * 0.9);
        ctx.lineTo(p.x, bpsToY(bps));
      });
      ctx.stroke();
    }

    // Main median return curve
    ctx.strokeStyle = '#2f4d3b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(splitX, endY);
    hPositions.forEach((p) => ctx.lineTo(p.x, bpsToY(p.st.medianReturnBps)));
    ctx.stroke();

    // Horizon dots + probability bar indicators
    hPositions.forEach((p) => {
      const active = p.st.horizon === state.horizon;
      const py = bpsToY(p.st.medianReturnBps);

      // Vertical hairline guide
      ctx.strokeStyle = active ? 'rgba(47, 77, 59, 0.45)' : 'rgba(45, 46, 47, 0.1)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(p.x, padT + 8);
      ctx.lineTo(p.x, padT + plotH + 6);
      ctx.stroke();

      // Median node
      ctx.fillStyle = active ? '#2f4d3b' : '#f6f5f1';
      ctx.strokeStyle = '#2f4d3b';
      ctx.lineWidth = 1.6;
      const r = active ? 5.5 : 3.8;
      ctx.beginPath();
      ctx.rect(p.x - r, py - r, r * 2, r * 2);
      ctx.fill();
      ctx.stroke();

      // Probability readout pill above cone
      ctx.fillStyle = active ? '#2d2e2f' : '#5e605a';
      ctx.font = active ? '500 11px "IBM Plex Mono", monospace' : '10px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(formatPct(p.st.pReversal, 1), p.x, bpsToY(p.st.p90Bps) - 10);

      // Horizon label along bottom
      ctx.fillStyle = active ? '#2d2e2f' : '#767871';
      ctx.fillText(`+${p.st.horizon}m`, p.x, padT + plotH + 20);
    });

    // Bottom legend note
    ctx.fillStyle = '#6c6e68';
    ctx.font = '10px "Inter", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(
      'Banda oscura: P25–P75 · Banda clara: P10–P90 · Línea: mediana condicional respecto al cierre t = 0',
      padL,
      height - 20
    );
  };

  /* -----------------------------------------------------------------------
     Drawing View 2: Matriz risográfica k × horizonte
     ----------------------------------------------------------------------- */
  let matrixBounds = { x0: 0, y0: 0, cellW: 0, cellH: 0, rows: 10, cols: 5 };

  const drawMatrix = () => {
    const asset = getAsset();
    const horizons = asset.horizons;
    const padL = width < 520 ? 48 : 82;
    const padR = 28;
    const padT = 56;
    const padB = 48;
    const gridW = width - padL - padR;
    const gridH = height - padT - padB;
    const cols = horizons.length;
    const rows = 10;
    const cellW = gridW / cols;
    const cellH = gridH / rows;
    matrixBounds = { x0: padL, y0: padT, cellW, cellH, rows, cols };

    ctx.fillStyle = '#6c6e68';
    ctx.font = '10px "IBM Plex Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`Mapa de probabilidad de giro · ${asset.label}`, padL, 26);

    // Column headers (horizons)
    horizons.forEach((h, c) => {
      ctx.fillStyle = h === state.horizon ? '#2d2e2f' : '#6c6e68';
      ctx.font = h === state.horizon ? '500 10.5px "IBM Plex Mono", monospace' : '10px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`+${h}m`, padL + (c + 0.5) * cellW, padT - 12);
    });

    for (let r = 0; r < rows; r++) {
      const k = r + 1;
      const list = asset.byStreak[String(k)] || [];
      // Row label
      ctx.fillStyle = k === state.streakK ? '#2d2e2f' : '#6c6e68';
      ctx.font = k === state.streakK ? '500 10.5px "IBM Plex Mono", monospace' : '10px "IBM Plex Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillText(`${k} ${k === 1 ? 'vela' : 'velas'}`, padL - 10, padT + (r + 0.5) * cellH + 3.5);

      list.forEach((st: StreakHorizonStats, c: number) => {
        const cx = padL + c * cellW;
        const cy = padT + r * cellH;
        const edge = st.pReversal - st.baselineProb;

        // Sage-green for positive reversion edge, terracotta for continuation (< baseline)
        let fill = '#eceae3';
        if (edge >= 0) {
          const norm = Math.min(1, edge / 0.085);
          fill = `rgba(66, 93, 75, ${(0.1 + norm * 0.72).toFixed(3)})`;
        } else {
          const norm = Math.min(1, Math.abs(edge) / 0.05);
          fill = `rgba(164, 81, 65, ${(0.12 + norm * 0.55).toFixed(3)})`;
        }

        ctx.fillStyle = fill;
        ctx.fillRect(cx + 1.5, cy + 1.5, cellW - 3, cellH - 3);

        const isSelected = k === state.streakK && st.horizon === state.horizon;
        const isHovered = state.hoverCell?.k === k && state.hoverCell?.h === st.horizon;
        if (isSelected || isHovered) {
          ctx.strokeStyle = '#2d2e2f';
          ctx.lineWidth = isSelected ? 1.8 : 1.1;
          ctx.strokeRect(cx + 2, cy + 2, cellW - 4, cellH - 4);
        }

        const isDarkFill = edge > 0.045;
        ctx.fillStyle = isDarkFill ? '#f6f5f1' : '#2d2e2f';
        ctx.font = '10.5px "IBM Plex Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(formatPct(st.pReversal, 1).replace(' %', '%'), cx + cellW / 2, cy + cellH / 2 + 3.5);
      });
    }

    ctx.fillStyle = '#6c6e68';
    ctx.font = '10px "Inter", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(
      'Haz clic en cualquier celda para fijar racha (k) y horizonte (+h). Verde: giro sobre base · Terracota: continuación.',
      padL,
      height - 18
    );
  };

  /* -----------------------------------------------------------------------
     Drawing View 3: Distribución de retornos (Base vs Condicional k=7)
     ----------------------------------------------------------------------- */
  const drawDistribution = () => {
    const asset = getAsset();
    const { binCentersBps, baselineDensity, conditionalK7Density } = asset.distribution;
    const padL = 44;
    const padR = 32;
    const padT = 56;
    const padB = 62;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    const baseLineY = padT + plotH;

    ctx.fillStyle = '#6c6e68';
    ctx.font = '10px "IBM Plex Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`Densidad +1m · Base vs corte fijo k = 7 · ${asset.label}`, padL, 26);

    const xFor = (idx: number) => padL + (idx / (binCentersBps.length - 1)) * plotW;
    const yFor = (d: number) => baseLineY - d * (plotH * 0.88);

    // Zero vertical axis
    const zeroIdx = binCentersBps.findIndex((b) => b >= 0);
    const zx = xFor(zeroIdx >= 0 ? zeroIdx : Math.floor(binCentersBps.length / 2));
    ctx.strokeStyle = 'rgba(45, 46, 47, 0.24)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(zx, padT);
    ctx.lineTo(zx, baseLineY);
    ctx.stroke();
    ctx.setLineDash([]);

    // Horizontal axis
    ctx.strokeStyle = 'rgba(45, 46, 47, 0.32)';
    ctx.beginPath();
    ctx.moveTo(padL, baseLineY);
    ctx.lineTo(width - padR, baseLineY);
    ctx.stroke();

    // Baseline density curve (grey fill)
    ctx.fillStyle = 'rgba(45, 46, 47, 0.08)';
    ctx.strokeStyle = 'rgba(45, 46, 47, 0.45)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(xFor(0), baseLineY);
    baselineDensity.forEach((d, i) => ctx.lineTo(xFor(i), yFor(d)));
    ctx.lineTo(xFor(baselineDensity.length - 1), baseLineY);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Conditional k=7 density curve (sage forest)
    ctx.fillStyle = 'rgba(66, 93, 75, 0.24)';
    ctx.strokeStyle = '#2f4d3b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(xFor(0), baseLineY);
    conditionalK7Density.forEach((d, i) => ctx.lineTo(xFor(i), yFor(d)));
    ctx.lineTo(xFor(conditionalK7Density.length - 1), baseLineY);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Tick labels
    ctx.fillStyle = '#6c6e68';
    ctx.font = '10px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    [0, 7, 14, 21, 28].forEach((idx) => {
      const val = binCentersBps[Math.min(idx, binCentersBps.length - 1)];
      ctx.fillText(`${val > 0 ? '+' : ''}${val.toFixed(1)}`, xFor(Math.min(idx, binCentersBps.length - 1)), baseLineY + 18);
    });

    // Clean top-right legend
    const lx = width - padR - 178;
    const ly = padT + 4;
    ctx.fillStyle = 'rgba(45, 46, 47, 0.35)';
    ctx.fillRect(lx, ly, 12, 3);
    ctx.fillStyle = '#5e605a';
    ctx.font = '10.5px "Inter", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('Incondicional (todas las velas)', lx + 18, ly + 4);

    ctx.fillStyle = '#2f4d3b';
    ctx.fillRect(lx, ly + 18, 12, 3);
    ctx.fillStyle = '#2d2e2f';
    ctx.fillText('Tras 7 velas rojas (k = 7)', lx + 18, ly + 22);

    ctx.fillStyle = '#6c6e68';
    ctx.font = '10px "Inter", sans-serif';
    ctx.textAlign = 'left';
    const kNote =
      state.streakK !== 7
        ? ` · Estás viendo el corte fijo k = 7 (selector actual: k = ${state.streakK})`
        : '';
    ctx.fillText(`Eje horizontal: retorno posterior en bps respecto a t = 0${kNote}`, padL, height - 18);
  };

  /* -----------------------------------------------------------------------
     Drawing View 4: Replay vela a vela de episodios ilustrativos
     ----------------------------------------------------------------------- */
  const drawEpisodes = () => {
    const asset = getAsset();
    const ep = asset.episodes[state.episodeIndex] ?? asset.episodes[0];
    if (!ep) return;

    const allBars = [...ep.streakCandles, ...ep.forwardCandles];
    const padL = 44;
    const padR = 32;
    const padT = 56;
    const padB = 56;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    const minP = Math.min(...allBars.map((b) => b.l));
    const maxP = Math.max(...allBars.map((b) => b.h));
    const span = Math.max(0.5, maxP - minP);
    const yFor = (p: number) => padT + (1 - (p - minP) / span) * plotH;

    const total = allBars.length;
    const step = plotW / total;
    const bodyW = Math.max(5, Math.min(18, step * 0.56));
    const visibleCount = Math.max(
      ep.streakLength,
      Math.round(ep.streakLength + ep.forwardCandles.length * state.replayProgress)
    );

    // Header
    ctx.fillStyle = '#2d2e2f';
    ctx.font = '500 11.5px "Inter", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`${ep.label} · ${ep.session}`, padL, 27);
    ctx.fillStyle = '#6c6e68';
    ctx.font = '10px "IBM Plex Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText(`+1m: ${formatBps(ep.forwardReturn1mBps)} · +5m: ${formatBps(ep.forwardReturn5mBps)}`, width - padR, 27);

    // Reference close line at end of streak
    const refPrice = ep.streakCandles[ep.streakCandles.length - 1].c;
    const refY = yFor(refPrice);
    ctx.strokeStyle = 'rgba(45, 46, 47, 0.25)';
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(padL, refY);
    ctx.lineTo(width - padR, refY);
    ctx.stroke();
    ctx.setLineDash([]);

    // Vertical split at end of streak
    const splitX = padL + ep.streakLength * step;
    ctx.strokeStyle = 'rgba(45, 46, 47, 0.2)';
    ctx.beginPath();
    ctx.moveTo(splitX, padT);
    ctx.lineTo(splitX, padT + plotH);
    ctx.stroke();

    allBars.slice(0, visibleCount).forEach((b, i) => {
      const x = padL + (i + 0.5) * step;
      const isBear = b.c < b.o;
      const isStreak = i < ep.streakLength;
      const col = isBear ? (isStreak ? '#9a493a' : '#c07e70') : '#3f634c';

      ctx.strokeStyle = col;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(x, yFor(b.h));
      ctx.lineTo(x, yFor(b.l));
      ctx.stroke();

      const top = Math.min(yFor(b.o), yFor(b.c));
      const h = Math.max(2, Math.abs(yFor(b.c) - yFor(b.o)));
      ctx.fillStyle = col;
      ctx.fillRect(x - bodyW / 2, top, bodyW, h);
    });

    ctx.fillStyle = '#6c6e68';
    ctx.font = '10px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('fin racha (t=0)', splitX, padT + plotH + 22);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#6c6e68';
    ctx.font = '10px "Inter", sans-serif';
    ctx.fillText('Episodio sintético ilustrativo · Al conectar backtesting-engine se mostrarán secuencias reales.', padL, height - 18);
  };

  const draw = () => {
    if (width <= 0 || height <= 0) return;
    ctx.clearRect(0, 0, width, height);
    switch (state.view) {
      case 'anatomy':
        drawAnatomy();
        break;
      case 'matrix':
        drawMatrix();
        break;
      case 'distribution':
        drawDistribution();
        break;
      case 'episodes':
        drawEpisodes();
        break;
    }
  };

  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = rect.width;
    height = rect.height;
    canvas.width = Math.max(1, Math.floor(width * dpr));
    canvas.height = Math.max(1, Math.floor(height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw();
  };

  const onCanvasMove = (e: PointerEvent) => {
    if (!tooltip) return;
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    if (state.view === 'matrix') {
      const { x0, y0, cellW, cellH, rows, cols } = matrixBounds;
      const c = Math.floor((mx - x0) / cellW);
      const r = Math.floor((my - y0) / cellH);
      if (c >= 0 && c < cols && r >= 0 && r < rows) {
        const asset = getAsset();
        const k = r + 1;
        const h = asset.horizons[c];
        state.hoverCell = { k, h };
        const st = getStats(asset, k, h);
        if (st) {
          tooltip.classList.remove('hidden');
          tooltip.innerHTML = `<strong>k=${k} · +${h}m</strong><br/>P(giro): ${formatPct(st.pReversal)}<br/>n = ${formatInt(st.n)} · z = ${st.zScore > 0 ? '+' : ''}${st.zScore.toFixed(2).replace('.', ',')}<br/>Δ ret: ${formatBps(st.meanReturnBps - st.baselineReturnBps, 2)}`;
        }
        return;
      }
      state.hoverCell = null;
      tooltip.classList.add('hidden');
    } else {
      tooltip.classList.add('hidden');
    }
  };

  const onCanvasLeave = () => {
    state.hoverCell = null;
    tooltip?.classList.add('hidden');
  };

  const onCanvasClick = (e: PointerEvent) => {
    if (state.view !== 'matrix') return;
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const { x0, y0, cellW, cellH, rows, cols } = matrixBounds;
    const c = Math.floor((mx - x0) / cellW);
    const r = Math.floor((my - y0) / cellH);
    if (c >= 0 && c < cols && r >= 0 && r < rows) {
      state.streakK = r + 1;
      state.horizon = getAsset().horizons[c];
      transitionPulse = 1;
      syncStatsUI();
    }
  };

  const cleanups: Array<() => void> = [];
  window.addEventListener('resize', resize, { passive: true });
  cleanups.push(() => window.removeEventListener('resize', resize));
  canvas.addEventListener('pointermove', onCanvasMove);
  canvas.addEventListener('pointerleave', onCanvasLeave);
  canvas.addEventListener('click', onCanvasClick);
  cleanups.push(() => {
    canvas.removeEventListener('pointermove', onCanvasMove);
    canvas.removeEventListener('pointerleave', onCanvasLeave);
    canvas.removeEventListener('click', onCanvasClick);
  });

  tabBtns.forEach((btn) => {
    const fn = () => {
      const next = btn.dataset.labView as LabState['view'];
      if (!next) return;
      state.view = next;
      if (next === 'episodes') {
        state.replayProgress = 0;
        state.replaying = true;
      }
      renderEpisodesBar();
      syncStatsUI();
    };
    btn.addEventListener('click', fn);
    cleanups.push(() => btn.removeEventListener('click', fn));
  });

  if (replayBtn) {
    const fn = () => {
      state.replayProgress = 0;
      state.replaying = true;
    };
    replayBtn.addEventListener('click', fn);
    cleanups.push(() => replayBtn.removeEventListener('click', fn));
  }

  if (kMinus) {
    const fn = () => {
      state.streakK = Math.max(1, state.streakK - 1);
      transitionPulse = 1;
      syncStatsUI();
    };
    kMinus.addEventListener('click', fn);
    cleanups.push(() => kMinus.removeEventListener('click', fn));
  }

  if (kPlus) {
    const fn = () => {
      state.streakK = Math.min(10, state.streakK + 1);
      transitionPulse = 1;
      syncStatsUI();
    };
    kPlus.addEventListener('click', fn);
    cleanups.push(() => kPlus.removeEventListener('click', fn));
  }

  pdpAssetBtns.forEach((btn) => {
    const fn = () => {
      state.assetIndex = Number(btn.dataset.assetIdx) || 0;
      state.episodeIndex = 0;
      transitionPulse = 1;
      renderEpisodesBar();
      syncStatsUI();
    };
    btn.addEventListener('click', fn);
    cleanups.push(() => btn.removeEventListener('click', fn));
  });

  pdpHorizonBtns.forEach((btn) => {
    const fn = () => {
      state.horizon = Number(btn.dataset.horizonVal) || 1;
      transitionPulse = 0.6;
      syncStatsUI();
    };
    btn.addEventListener('click', fn);
    cleanups.push(() => btn.removeEventListener('click', fn));
  });

  renderEpisodesBar();
  syncStatsUI();
  resize();

  const tick = () => {
    labRaf = requestAnimationFrame(tick);
    if (document.hidden) return;
    animPhase += 0.015;
    transitionPulse *= 0.88;
    if (state.replaying) {
      state.replayProgress += 0.016;
      if (state.replayProgress >= 1) {
        state.replayProgress = 1;
        state.replaying = false;
      }
    }
    draw();
  };
  labRaf = requestAnimationFrame(tick);

  labCleanup = () => {
    if (labRaf !== null) cancelAnimationFrame(labRaf);
    labRaf = null;
    cleanups.forEach((fn) => fn());
  };
}

document.addEventListener('astro:page-load', initStreakLab);
