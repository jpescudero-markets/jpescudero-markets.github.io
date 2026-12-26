import type {
  StreakAssetDataset,
  StreakHorizonStats,
  StreakReversionDataset,
  VolRegimeId,
} from '@/lib/studies/types';
import {
  evaluateLiveAlphaVerdict,
  formatBps,
  formatInt,
  formatPct,
  formatSignedNum,
  formatUnsignedBps,
  getSliceList,
  getSliceStats,
  getVolatilitySeries,
  getYearlySeries,
} from '@/lib/studies/streak-model';

type LabView = 'matrix' | 'costs' | 'years' | 'volatility' | 'anatomy' | 'episodes';
type CostMode = 'gross' | 'net';

interface HitBox {
  x: number;
  y: number;
  w: number;
  h: number;
  tooltipHtml: string;
  onClick?: () => void;
}

interface LabState {
  dataset: StreakReversionDataset;
  assetIndex: number;
  streakKey: string;
  horizon: number;
  yearKey: string;
  volKey: VolRegimeId;
  costMode: CostMode;
  view: LabView;
  episodeIndex: number;
  replayProgress: number;
  replaying: boolean;
}

const VOL_ORDER: VolRegimeId[] = ['all', 'low', 'mid', 'high', 'extreme'];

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

  const rawCtx = canvas.getContext('2d');
  if (!rawCtx) return;
  const ctx: CanvasRenderingContext2D = rawCtx;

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
    streakKey: '7',
    horizon: 5,
    yearKey: 'all',
    volKey: 'all',
    costMode: 'gross',
    view: 'matrix',
    episodeIndex: 0,
    replayProgress: 1,
    replaying: false,
  };

  let width = 0;
  let height = 0;
  let hitBoxes: HitBox[] = [];
  let hoveredHit: HitBox | null = null;

  // Bind DOM elements inside Plate
  const filterPill = document.getElementById('lab-filter-pill');
  const yearsConsistency = document.getElementById('lab-years-consistency');
  const statN = document.getElementById('lab-stat-n');
  const statCi = document.getElementById('lab-stat-ci');
  const statPrev = document.getElementById('lab-stat-prev');
  const statZ = document.getElementById('lab-stat-z');
  const statGross = document.getElementById('lab-stat-gross');
  const statMedGross = document.getElementById('lab-stat-med-gross');
  const statCost = document.getElementById('lab-stat-cost');
  const statCostSplit = document.getElementById('lab-stat-cost-split');
  const statNet = document.getElementById('lab-stat-net');
  const statPnet = document.getElementById('lab-stat-pnet');
  const capAsset = document.getElementById('lab-caption-asset');
  const capSpread = document.getElementById('lab-caption-spread');
  const tooltip = document.getElementById('streak-lab-tooltip');
  const epBar = document.getElementById('streak-episodes-bar');
  const epList = document.getElementById('streak-episodes-list');
  const replayBtn = document.getElementById('streak-replay-btn');

  // Bind Verdict & Controls in Sticky Right Column
  const verdictBadge = document.getElementById('pdp-verdict-badge');
  const verdictHeadline = document.getElementById('pdp-verdict-headline');
  const verdictExplanation = document.getElementById('pdp-verdict-explanation');
  const eqGross = document.getElementById('pdp-eq-gross');
  const eqCost = document.getElementById('pdp-eq-cost');
  const eqNet = document.getElementById('pdp-eq-net');
  const assetAuditTag = document.getElementById('pdp-asset-audit-tag');

  const streakSlider = document.getElementById('pdp-streak-slider') as HTMLInputElement | null;
  const streakValueEl = document.getElementById('pdp-streak-value');
  const streakPooledBtn = document.getElementById('pdp-streak-pooled-btn');

  const horizonSlider = document.getElementById('pdp-horizon-slider') as HTMLInputElement | null;
  const horizonValueEl = document.getElementById('pdp-horizon-value');

  const yearSlider = document.getElementById('pdp-year-slider') as HTMLInputElement | null;
  const yearValueEl = document.getElementById('pdp-year-value');
  const yearAllBtn = document.getElementById('pdp-year-all-btn');

  const volSlider = document.getElementById('pdp-vol-slider') as HTMLInputElement | null;
  const volValueEl = document.getElementById('pdp-vol-value');
  const volMetaEl = document.getElementById('pdp-vol-meta');

  const assetBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-asset-idx]'));
  const tabBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-lab-view]'));
  const costModeHeaderBtns = Array.from(
    root.querySelectorAll<HTMLButtonElement>('.cost-mode-btn[data-cost-mode]')
  );
  const costModePdpBtns = Array.from(
    document.querySelectorAll<HTMLButtonElement>('.cost-mode-pdp[data-cost-mode]')
  );

  const getAsset = (): StreakAssetDataset => state.dataset.assets[state.assetIndex];

  const getVolMeta = (asset: StreakAssetDataset, id: VolRegimeId) =>
    asset.volatilityRegimes.find((v) => v.id === id) ?? asset.volatilityRegimes[0];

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
      const dateShort = ep.timestampUtc ? ep.timestampUtc.slice(0, 10) : `#${idx + 1}`;
      btn.textContent = `${ep.outcome === 'giro' ? 'Giro' : 'Cont.'} · k=${ep.streakLength} (${dateShort})`;
      btn.className = active
        ? 'border border-[#2d2e2f] bg-[#2d2e2f] px-2.5 py-1 font-mono text-[10px] text-[#f6f5f1] cursor-pointer'
        : 'border border-[#d5d2ca] bg-transparent px-2.5 py-1 font-mono text-[10px] text-[#5c5e58] hover:border-[#2d2e2f] hover:text-[#2d2e2f] cursor-pointer';
      btn.addEventListener('click', () => {
        state.episodeIndex = idx;
        state.replayProgress = 0;
        state.replaying = true;
        renderEpisodesBar();
        draw();
      });
      epList.appendChild(btn);
    });
  };

  const applyVerdictStyle = (status: string) => {
    if (!verdictBadge) return;
    verdictBadge.className = 'border px-2 py-0.5 font-mono text-[10px] font-medium';
    if (status === 'alfa-neto-verificado') {
      verdictBadge.classList.add(
        'border-[var(--candle-bull)]',
        'bg-[var(--candle-bull)]/15',
        'text-[var(--candle-bull)]'
      );
    } else if (status === 'alfa-neto-marginal') {
      verdictBadge.classList.add(
        'border-[#8a6d2f]',
        'bg-[#8a6d2f]/15',
        'text-[#8a6d2f]',
        'dark:border-[#d4b483]',
        'dark:bg-[#d4b483]/15',
        'dark:text-[#d4b483]'
      );
    } else if (status === 'muestra-insuficiente') {
      verdictBadge.classList.add(
        'border-[var(--border-strong)]',
        'bg-[var(--bg-subtle)]',
        'text-[var(--fg-muted)]'
      );
    } else {
      verdictBadge.classList.add(
        'border-[var(--candle-bear)]',
        'bg-[var(--candle-bear)]/12',
        'text-[var(--candle-bear)]'
      );
    }
  };

  const syncUI = () => {
    const asset = getAsset();
    const st = getSliceStats(asset, state.yearKey, state.volKey, state.streakKey, state.horizon);
    const verdict = evaluateLiveAlphaVerdict(
      state.dataset,
      asset,
      state.yearKey,
      state.volKey,
      state.streakKey,
      state.horizon
    );
    const volMeta = getVolMeta(asset, state.volKey);

    // Filter breadcrumb
    const yearTxt =
      state.yearKey === 'all'
        ? `${asset.years[0]}–${asset.years[asset.years.length - 1]}`
        : `Año ${state.yearKey}`;
    const kTxt = state.streakKey === '5+' ? 'k ≥ 5 (5–10)' : `k = ${state.streakKey}`;
    if (filterPill) {
      filterPill.textContent = `${asset.label} · ${yearTxt} · ${volMeta.label} · ${kTxt} · +${state.horizon}m`;
    }
    if (yearsConsistency) {
      yearsConsistency.textContent = `${verdict.positiveNetYears} / ${verdict.activeYears} años con neto > 0`;
      yearsConsistency.style.color = verdict.positiveNetYears >= 6 ? '#2f5d41' : '#7a3c30';
    }

    // Bottom telemetry strip
    if (st) {
      if (statN) statN.textContent = formatInt(st.n);
      if (statCi) {
        statCi.textContent =
          st.n > 0
            ? `IC ${(st.ciLow * 100).toFixed(1).replace('.', ',')}–${(st.ciHigh * 100).toFixed(1).replace('.', ',')}%`
            : 'sin muestra';
      }
      if (statPrev) statPrev.textContent = st.n > 0 ? formatPct(st.pReversal, 1) : '—';
      if (statZ) {
        statZ.textContent =
          st.n > 0
            ? `base ${formatPct(st.baselineProb, 1)} · z ${formatSignedNum(st.zScore)}`
            : '—';
      }
      if (statGross) {
        statGross.textContent = st.n > 0 ? formatBps(st.meanReturnBps, 2) : '—';
        statGross.style.color = st.meanReturnBps > 0 ? '#2f4d3b' : '#8c3d2e';
      }
      if (statMedGross) {
        statMedGross.textContent = st.n > 0 ? `mediana ${formatBps(st.medianReturnBps, 2)}` : '—';
      }
      if (statCost) {
        statCost.textContent = st.n > 0 ? `−${formatUnsignedBps(st.totalCostBps, 2)}` : '—';
      }
      if (statCostSplit) {
        statCostSplit.textContent =
          st.n > 0
            ? `${st.spreadCostBps.toFixed(2).replace('.', ',')} sp + ${st.fixedCostBps.toFixed(2).replace('.', ',')} fijo`
            : '—';
      }
      if (statNet) {
        statNet.textContent = st.n > 0 ? formatBps(st.netMeanReturnBps, 2) : '—';
        statNet.style.color = st.netMeanReturnBps > 0 ? '#2f5d41' : '#8c3d2e';
      }
      if (statPnet) {
        statPnet.textContent =
          st.n > 0
            ? `${formatPct(st.pNetPositive, 1)} > coste · t ${formatSignedNum(st.tStatNet)}`
            : '—';
      }
    }

    if (capAsset) capAsset.textContent = `${asset.label} · ${asset.period}`;
    if (capSpread) {
      capSpread.textContent = asset.costModel.medianAllInCostBps.toFixed(2).replace('.', ',');
    }

    // Verdict box in sticky right column
    applyVerdictStyle(verdict.status);
    if (verdictBadge) verdictBadge.textContent = verdict.badgeText;
    if (verdictHeadline) verdictHeadline.textContent = verdict.headline;
    if (verdictExplanation) verdictExplanation.textContent = verdict.explanation;
    if (eqGross) {
      eqGross.textContent = formatBps(verdict.grossBps, 2);
      eqGross.style.color = verdict.grossBps > 0 ? 'var(--candle-bull)' : 'var(--candle-bear)';
    }
    if (eqCost) eqCost.textContent = `−${formatUnsignedBps(verdict.costBps, 2)}`;
    if (eqNet) {
      eqNet.textContent = formatBps(verdict.netBps, 2);
      eqNet.style.color = verdict.netBps > 0 ? 'var(--candle-bull)' : 'var(--candle-bear)';
    }
    if (assetAuditTag) {
      const aud = asset.overallAudit;
      assetAuditTag.textContent = `Bruto sig: ${aud.grossSignificantCells}/${aud.testedCells} · Neto: ${aud.netVerifiedCells}/${aud.testedCells}`;
    }

    // Sync sliders & controls
    if (streakValueEl) {
      streakValueEl.textContent = state.streakKey === '5+' ? 'k ≥ 5 (5–10)' : `k = ${state.streakKey}`;
    }
    if (streakSlider && state.streakKey !== '5+') {
      streakSlider.value = state.streakKey;
    }
    if (streakPooledBtn) {
      const isPooled = state.streakKey === '5+';
      streakPooledBtn.classList.toggle('border-[var(--border-strong)]', isPooled);
      streakPooledBtn.classList.toggle('bg-[var(--fg)]', isPooled);
      streakPooledBtn.classList.toggle('text-[var(--bg)]', isPooled);
      streakPooledBtn.classList.toggle('border-[var(--border)]', !isPooled);
      streakPooledBtn.classList.toggle('text-[var(--fg-muted)]', !isPooled);
    }

    const hIdx = Math.max(0, asset.horizons.indexOf(state.horizon));
    if (horizonSlider) horizonSlider.value = String(hIdx);
    if (horizonValueEl) horizonValueEl.textContent = `+${state.horizon}m`;

    if (yearSlider) {
      yearSlider.max = String(asset.years.length);
      if (state.yearKey === 'all') {
        yearSlider.value = '0';
      } else {
        const yPos = asset.years.indexOf(Number(state.yearKey));
        yearSlider.value = String(yPos >= 0 ? yPos + 1 : 0);
      }
    }
    if (yearValueEl) {
      yearValueEl.textContent =
        state.yearKey === 'all'
          ? `Todo (${asset.years[0]}–${asset.years[asset.years.length - 1]})`
          : `Año ${state.yearKey}`;
    }
    if (yearAllBtn) {
      const isAll = state.yearKey === 'all';
      yearAllBtn.classList.toggle('border-[var(--border-strong)]', isAll);
      yearAllBtn.classList.toggle('bg-[var(--bg-subtle)]', isAll);
      yearAllBtn.classList.toggle('text-[var(--fg)]', isAll);
      yearAllBtn.classList.toggle('border-[var(--border)]', !isAll);
      yearAllBtn.classList.toggle('text-[var(--fg-muted)]', !isAll);
    }

    const vIdx = Math.max(0, VOL_ORDER.indexOf(state.volKey));
    if (volSlider) volSlider.value = String(vIdx);
    if (volValueEl) volValueEl.textContent = volMeta.shortLabel;
    if (volMetaEl) {
      volMetaEl.textContent = `Rango mediano 1m: ${volMeta.medianRange1mBps.toFixed(2).replace('.', ',')} bps · Spread obs.: ${volMeta.medianSpreadBps.toFixed(2).replace('.', ',')} bps (${volMeta.eventSharePct.toFixed(0)}% muestra)`;
    }

    // Buttons active styles
    assetBtns.forEach((btn) => {
      const active = Number(btn.dataset.assetIdx) === state.assetIndex;
      btn.classList.toggle('border-[var(--border-strong)]', active);
      btn.classList.toggle('bg-[var(--fg)]', active);
      btn.classList.toggle('text-[var(--bg)]', active);
      btn.classList.toggle('border-[var(--border)]', !active);
      btn.classList.toggle('text-[var(--fg-muted)]', !active);
    });

    costModeHeaderBtns.forEach((btn) => {
      const active = btn.dataset.costMode === state.costMode;
      btn.classList.toggle('bg-[#2d2e2f]', active);
      btn.classList.toggle('text-[#f6f5f1]', active);
      btn.classList.toggle('text-[#5f615b]', !active);
      btn.classList.toggle('hover:text-[#2d2e2f]', !active);
    });

    costModePdpBtns.forEach((btn) => {
      const active = btn.dataset.costMode === state.costMode;
      btn.classList.toggle('border-[var(--border-strong)]', active);
      btn.classList.toggle('bg-[var(--bg-subtle)]', active);
      btn.classList.toggle('text-[var(--fg)]', active);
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

    draw();
  };

  /* =======================================================================
     VIEW 1: Matriz k (5..10 y 5+) × Horizonte (+1m..+30m) — Bruto vs Neto
     ======================================================================= */
  const drawMatrix = () => {
    const asset = getAsset();
    const horizons = asset.horizons;
    const rowsKeys = ['5', '6', '7', '8', '9', '10', '5+'];
    const narrow = width < 520;
    const padL = narrow ? 58 : 92;
    const padR = narrow ? 16 : 24;
    const padT = 54;
    const padB = 46;
    const gridW = width - padL - padR;
    const gridH = height - padT - padB;
    const cols = horizons.length;
    const rows = rowsKeys.length;
    const cellW = gridW / cols;
    const cellH = gridH / rows;

    ctx.fillStyle = '#5c5e58';
    ctx.font = narrow ? '9px "IBM Plex Mono", monospace' : '10px "IBM Plex Mono", monospace';
    ctx.textAlign = 'left';
    const matrixHeader = narrow
      ? state.costMode === 'gross'
        ? `I · BRUTO (bps / %) · ${asset.label}`
        : `II · NETO (bps / n) · ${asset.label}`
      : state.costMode === 'gross'
        ? `PARTE I · ESTADÍSTICA PURA (bps brutos y % giro) · ${asset.label}`
        : `PARTE II · REALIDAD OPERATIVA (bps NETOS tras spread 1m + comisión) · ${asset.label}`;
    ctx.fillText(matrixHeader, narrow ? 14 : padL, 24);

    horizons.forEach((h, c) => {
      ctx.fillStyle = h === state.horizon ? '#2d2e2f' : '#6c6e68';
      ctx.font =
        h === state.horizon
          ? '600 10.5px "IBM Plex Mono", monospace'
          : '10px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`+${h}m`, padL + (c + 0.5) * cellW, padT - 12);
    });

    rowsKeys.forEach((sKey, r) => {
      const list = getSliceList(asset, state.yearKey, state.volKey, sKey);
      const isRowSel = sKey === state.streakKey;

      // Divider line above summary row "5+"
      if (sKey === '5+') {
        ctx.strokeStyle = 'rgba(45, 46, 47, 0.25)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(Math.max(8, padL - (narrow ? 46 : 62)), padT + r * cellH - 0.5);
        ctx.lineTo(width - padR, padT + r * cellH - 0.5);
        ctx.stroke();
      }

      ctx.fillStyle = isRowSel ? '#2d2e2f' : '#6c6e68';
      ctx.font = isRowSel
        ? narrow
          ? '600 9.5px "IBM Plex Mono", monospace'
          : '600 10.5px "IBM Plex Mono", monospace'
        : narrow
          ? '9px "IBM Plex Mono", monospace'
          : '10px "IBM Plex Mono", monospace';
      ctx.textAlign = 'right';
      const rowLabel = narrow
        ? sKey === '5+'
          ? '≥5 r.'
          : `${sKey} r.`
        : sKey === '5+'
          ? '≥ 5 rojas'
          : `${sKey} rojas`;
      ctx.fillText(rowLabel, padL - (narrow ? 8 : 10), padT + (r + 0.5) * cellH + 3.5);

      list.forEach((st: StreakHorizonStats, c: number) => {
        const cx = padL + c * cellW;
        const cy = padT + r * cellH;
        const valBps = state.costMode === 'gross' ? st.meanReturnBps : st.netMeanReturnBps;

        let fill = '#eae8e0';
        let darkFill = false;
        if (st.n > 0) {
          if (valBps > 0) {
            const scale = state.costMode === 'gross' ? 0.45 : 1.2;
            const norm = Math.min(1, valBps / scale);
            const alpha = 0.14 + norm * 0.72;
            fill = `rgba(54, 92, 68, ${alpha.toFixed(3)})`;
            darkFill = alpha > 0.52;
          } else {
            const scale = state.costMode === 'gross' ? 0.45 : 1.6;
            const norm = Math.min(1, Math.abs(valBps) / scale);
            const alpha = 0.12 + norm * 0.68;
            fill = `rgba(164, 81, 65, ${alpha.toFixed(3)})`;
            darkFill = alpha > 0.52;
          }
        }

        ctx.fillStyle = fill;
        ctx.fillRect(cx + 1.5, cy + 2, cellW - 3, cellH - 4);

        const isSelected = sKey === state.streakKey && st.horizon === state.horizon;
        if (isSelected) {
          ctx.strokeStyle = '#1f2021';
          ctx.lineWidth = 2;
          ctx.strokeRect(cx + 2, cy + 2.5, cellW - 4, cellH - 5);
        }

        if (st.n === 0) {
          ctx.fillStyle = '#8b8d86';
          ctx.font = '10px "IBM Plex Mono", monospace';
          ctx.textAlign = 'center';
          ctx.fillText('—', cx + cellW / 2, cy + cellH / 2 + 3.5);
        } else {
          ctx.fillStyle = darkFill ? '#f6f5f1' : '#262728';
          ctx.font = '500 10.5px "IBM Plex Mono", monospace';
          ctx.textAlign = 'center';
          const mainTxt = `${valBps > 0 ? '+' : ''}${valBps.toFixed(2).replace('.', ',')}`;
          ctx.fillText(mainTxt, cx + cellW / 2, cy + cellH / 2 - 2);

          ctx.fillStyle = darkFill ? 'rgba(246, 245, 241, 0.84)' : '#5d5f59';
          ctx.font = '9px "IBM Plex Mono", monospace';
          const subTxt =
            state.costMode === 'gross'
              ? `${(st.pReversal * 100).toFixed(1).replace('.', ',')}%`
              : `n=${st.n >= 1000 ? `${(st.n / 1000).toFixed(1)}k` : st.n}`;
          ctx.fillText(subTxt, cx + cellW / 2, cy + cellH / 2 + 11);
        }

        hitBoxes.push({
          x: cx,
          y: cy,
          w: cellW,
          h: cellH,
          tooltipHtml:
            st.n > 0
              ? `<strong>${sKey === '5+' ? 'k ≥ 5' : `k = ${sKey}`} · +${st.horizon}m</strong> (n = ${formatInt(st.n)})<br/>` +
                `I · Bruto: <strong>${formatBps(st.meanReturnBps)}</strong> (${formatPct(st.pReversal)} giro, z=${formatSignedNum(st.zScore)})<br/>` +
                `II · Coste real: <strong>−${formatUnsignedBps(st.totalCostBps)}</strong><br/>` +
                `Expectativa neta: <strong>${formatBps(st.netMeanReturnBps)}</strong> (t=${formatSignedNum(st.tStatNet)})`
              : `Sin observaciones en este filtro`,
          onClick: () => {
            state.streakKey = sKey;
            state.horizon = st.horizon;
            syncUI();
          },
        });
      });
    });

    ctx.fillStyle = '#686a64';
    ctx.font = narrow ? '9px "Inter", sans-serif' : '10px "Inter", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(
      narrow
        ? state.costMode === 'gross'
          ? 'Bruto (bps) y % giro. Pulsa «II · Neto» para costes.'
          : 'Neto tras spread + comisión. Verde > 0 · Rojo < 0.'
        : state.costMode === 'gross'
          ? 'Celdas en bps brutos y % de giro. Conmuta arriba a «II · Neto tras costes» para ver cuántas sobreviven.'
          : 'Celdas en bps NETOS tras spread observado + comisión. Verde = alfa neto positivo · Terracota = pérdida neta.',
      narrow ? 14 : padL,
      height - 16
    );
  };

  /* =======================================================================
     VIEW 2: Puente Parte I (Bruto) vs Parte II (Coste real -> Neto)
     ======================================================================= */
  const drawCostBridge = () => {
    const asset = getAsset();
    const list = getSliceList(asset, state.yearKey, state.volKey, state.streakKey);
    const padL = 54;
    const padR = 26;
    const padT = 56;
    const padB = 60;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    const kLabel = state.streakKey === '5+' ? 'k ≥ 5' : `k = ${state.streakKey}`;
    const narrow = width < 520;
    ctx.fillStyle = '#5c5e58';
    ctx.font = narrow ? '9px "IBM Plex Mono", monospace' : '10px "IBM Plex Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText(
      narrow
        ? `I vs II · BRUTO / COSTE / NETO (${kLabel} · ${asset.label})`
        : `PUENTE I vs II · RETORNO BRUTO vs COSTE REAL vs NETO (${kLabel} · ${asset.label})`,
      narrow ? 14 : padL,
      24
    );

    const vals = list.flatMap((s) => [s.meanReturnBps, -s.totalCostBps, s.netMeanReturnBps, 0.5, -0.8]);
    const maxV = Math.max(0.6, ...vals) * 1.24;
    const minV = Math.min(-0.6, ...vals) * 1.24;
    const span = Math.max(0.5, maxV - minV);
    const yFor = (v: number) => padT + ((maxV - v) / span) * plotH;
    const zeroY = yFor(0);

    // Horizontal grid & zero axis
    ctx.strokeStyle = 'rgba(45, 46, 47, 0.12)';
    ctx.lineWidth = 1;
    const ticks = [minV * 0.75, 0, maxV * 0.75];
    ticks.forEach((tv) => {
      const ty = yFor(tv);
      ctx.beginPath();
      ctx.moveTo(padL, ty);
      ctx.lineTo(width - padR, ty);
      ctx.stroke();
      ctx.fillStyle = '#6c6e68';
      ctx.font = '9.5px "IBM Plex Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillText(`${tv > 0 ? '+' : ''}${tv.toFixed(1)}`, padL - 8, ty + 3);
    });

    ctx.strokeStyle = 'rgba(45, 46, 47, 0.42)';
    ctx.beginPath();
    ctx.moveTo(padL, zeroY);
    ctx.lineTo(width - padR, zeroY);
    ctx.stroke();

    const groupW = plotW / Math.max(1, list.length);
    const barW = Math.min(24, groupW * 0.22);

    list.forEach((st, i) => {
      const gx = padL + (i + 0.5) * groupW;
      const isActive = st.horizon === state.horizon;

      if (isActive) {
        ctx.fillStyle = 'rgba(45, 46, 47, 0.045)';
        ctx.fillRect(padL + i * groupW + 3, padT, groupW - 6, plotH);
      }

      const drawBar = (xCenter: number, val: number, color: string) => {
        const yVal = yFor(val);
        const top = Math.min(zeroY, yVal);
        const bh = Math.max(1.5, Math.abs(yVal - zeroY));
        ctx.fillStyle = color;
        ctx.fillRect(xCenter - barW / 2, top, barW, bh);
      };

      // Bar 1: Gross bounce (slate-forest)
      drawBar(gx - barW * 1.15, st.meanReturnBps, '#52735e');
      // Bar 2: Cost magnitude shown as negative friction (-totalCostBps, muted ochre/rust)
      drawBar(gx, -st.totalCostBps, '#c48668');
      // Bar 3: Net return after costs (strong forest if >0, deep terracotta if <=0)
      drawBar(gx + barW * 1.15, st.netMeanReturnBps, st.netMeanReturnBps > 0 ? '#2b5e3f' : '#9a4334');

      // Net label on bar 3
      const ny = yFor(st.netMeanReturnBps);
      ctx.fillStyle = st.netMeanReturnBps > 0 ? '#2b5e3f' : '#8c3d2e';
      ctx.font = isActive ? '600 9.5px "IBM Plex Mono", monospace' : '9px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        `${st.netMeanReturnBps > 0 ? '+' : ''}${st.netMeanReturnBps.toFixed(2).replace('.', ',')}`,
        gx + barW * 1.15,
        st.netMeanReturnBps >= 0 ? ny - 6 : ny + 12
      );

      // X axis label
      ctx.fillStyle = isActive ? '#2d2e2f' : '#6c6e68';
      ctx.font = isActive ? '600 10.5px "IBM Plex Mono", monospace' : '10px "IBM Plex Mono", monospace';
      ctx.fillText(`+${st.horizon}m`, gx, padT + plotH + 20);

      hitBoxes.push({
        x: padL + i * groupW,
        y: padT,
        w: groupW,
        h: plotH + 24,
        tooltipHtml:
          `<strong>Horizonte +${st.horizon}m (${kLabel})</strong> · n = ${formatInt(st.n)}<br/>` +
          `1. Media bruta: <strong>${formatBps(st.meanReturnBps)}</strong><br/>` +
          `2. Spread 1m obs.: <strong>−${formatUnsignedBps(st.spreadCostBps)}</strong><br/>` +
          `3. Comisión + slip.: <strong>−${formatUnsignedBps(st.fixedCostBps)}</strong><br/>` +
          `= Media NETA: <strong>${formatBps(st.netMeanReturnBps)}</strong>`,
        onClick: () => {
          state.horizon = st.horizon;
          syncUI();
        },
      });
    });

    // Legend at bottom
    const legY = height - 16;
    ctx.font = narrow ? '9px "Inter", sans-serif' : '10px "Inter", sans-serif';
    ctx.textAlign = 'left';
    if (narrow) {
      const lx = 14;
      ctx.fillStyle = '#52735e';
      ctx.fillRect(lx, legY - 7, 8, 7);
      ctx.fillStyle = '#2d2e2f';
      ctx.fillText('Bruto', lx + 11, legY - 1);

      ctx.fillStyle = '#c48668';
      ctx.fillRect(lx + 54, legY - 7, 8, 7);
      ctx.fillStyle = '#2d2e2f';
      ctx.fillText('Coste (−bps)', lx + 65, legY - 1);

      ctx.fillStyle = '#9a4334';
      ctx.fillRect(lx + 142, legY - 7, 8, 7);
      ctx.fillStyle = '#2d2e2f';
      ctx.fillText('Neto real', lx + 153, legY - 1);
    } else {
      ctx.fillStyle = '#52735e';
      ctx.fillRect(padL, legY - 8, 10, 8);
      ctx.fillStyle = '#2d2e2f';
      ctx.fillText('I · Retorno bruto', padL + 14, legY - 1);

      ctx.fillStyle = '#c48668';
      ctx.fillRect(padL + 118, legY - 8, 10, 8);
      ctx.fillStyle = '#2d2e2f';
      ctx.fillText('II · Fricción coste (−bps)', padL + 132, legY - 1);

      ctx.fillStyle = '#9a4334';
      ctx.fillRect(padL + 278, legY - 8, 10, 8);
      ctx.fillStyle = '#2d2e2f';
      ctx.fillText('Resultado NETO real (bps)', padL + 292, legY - 1);
    }
  };

  /* =======================================================================
     VIEW 3: Estabilidad anual 2018–2026 (Bruto vs Neto año por año)
     ======================================================================= */
  const drawYears = () => {
    const asset = getAsset();
    const series = getYearlySeries(asset, state.volKey, state.streakKey, state.horizon);
    const padL = 54;
    const padR = 24;
    const padT = 56;
    const padB = 60;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    const kLabel = state.streakKey === '5+' ? 'k ≥ 5' : `k = ${state.streakKey}`;
    const vMeta = getVolMeta(asset, state.volKey);
    const narrow = width < 520;
    ctx.fillStyle = '#5c5e58';
    ctx.font = narrow ? '9px "IBM Plex Mono", monospace' : '10px "IBM Plex Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText(
      narrow
        ? `AÑOS 18–26 · ${asset.label} · ${kLabel} · +${state.horizon}m`
        : `DESGLOSE ANUAL 2018–2026 · ${asset.label} · ${kLabel} · +${state.horizon}m · ${vMeta.shortLabel}`,
      narrow ? 14 : padL,
      24
    );

    const vals = series.flatMap((s) =>
      s.stats.n > 0 ? [s.stats.meanReturnBps, s.stats.netMeanReturnBps] : [0]
    );
    const maxV = Math.max(0.6, ...vals) * 1.22;
    const minV = Math.min(-0.8, ...vals) * 1.22;
    const span = Math.max(0.5, maxV - minV);
    const yFor = (v: number) => padT + ((maxV - v) / span) * plotH;
    const zeroY = yFor(0);

    [minV * 0.75, 0, maxV * 0.75].forEach((tv) => {
      const ty = yFor(tv);
      ctx.strokeStyle = tv === 0 ? 'rgba(45, 46, 47, 0.42)' : 'rgba(45, 46, 47, 0.12)';
      ctx.beginPath();
      ctx.moveTo(padL, ty);
      ctx.lineTo(width - padR, ty);
      ctx.stroke();
      ctx.fillStyle = '#6c6e68';
      ctx.font = '9.5px "IBM Plex Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillText(`${tv > 0 ? '+' : ''}${tv.toFixed(1)}`, padL - 8, ty + 3);
    });

    const groupW = plotW / Math.max(1, series.length);
    const barW = Math.min(20, groupW * 0.28);

    series.forEach(({ year, stats: st }, i) => {
      const gx = padL + (i + 0.5) * groupW;
      const isSelectedYear = state.yearKey === String(year);

      if (isSelectedYear) {
        ctx.fillStyle = 'rgba(66, 93, 75, 0.10)';
        ctx.fillRect(padL + i * groupW + 2, padT, groupW - 4, plotH);
        ctx.strokeStyle = '#2d2e2f';
        ctx.lineWidth = 1;
        ctx.strokeRect(padL + i * groupW + 2, padT, groupW - 4, plotH);
      }

      if (st.n > 0) {
        // Left bar: Gross
        const gy = yFor(st.meanReturnBps);
        ctx.fillStyle = 'rgba(82, 115, 94, 0.65)';
        ctx.fillRect(gx - barW - 1.5, Math.min(zeroY, gy), barW, Math.max(1.5, Math.abs(gy - zeroY)));

        // Right bar: Net
        const ny = yFor(st.netMeanReturnBps);
        ctx.fillStyle = st.netMeanReturnBps > 0 ? '#2b5e3f' : '#9a4334';
        ctx.fillRect(gx + 1.5, Math.min(zeroY, ny), barW, Math.max(1.5, Math.abs(ny - zeroY)));
      }

      ctx.fillStyle = isSelectedYear ? '#2d2e2f' : '#6c6e68';
      ctx.font = isSelectedYear ? '600 9.5px "IBM Plex Mono", monospace' : '9px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(narrow ? `'${String(year).slice(2)}` : String(year), gx, padT + plotH + 19);
      ctx.fillStyle = '#82847d';
      ctx.font = '8.5px "IBM Plex Mono", monospace';
      ctx.fillText(narrow ? `${st.n}` : `n=${st.n}`, gx, padT + plotH + 31);

      hitBoxes.push({
        x: padL + i * groupW,
        y: padT,
        w: groupW,
        h: plotH + 34,
        tooltipHtml:
          `<strong>Año ${year}</strong> (${kLabel} · +${state.horizon}m · n = ${formatInt(st.n)})<br/>` +
          `I · Bruto: <strong>${formatBps(st.meanReturnBps)}</strong> (${formatPct(st.pReversal)} giro)<br/>` +
          `II · Coste real: <strong>−${formatUnsignedBps(st.totalCostBps)}</strong><br/>` +
          `Neto ${year}: <strong>${formatBps(st.netMeanReturnBps)}</strong><br/>` +
          `<em>Clic para filtrar por ${year} (o volver a Todo)</em>`,
        onClick: () => {
          state.yearKey = state.yearKey === String(year) ? 'all' : String(year);
          syncUI();
        },
      });
    });

    const legY = height - 12;
    ctx.font = narrow ? '9px "Inter", sans-serif' : '10px "Inter", sans-serif';
    ctx.textAlign = 'left';
    if (narrow) {
      const lx = 14;
      ctx.fillStyle = 'rgba(82, 115, 94, 0.7)';
      ctx.fillRect(lx, legY - 7, 8, 7);
      ctx.fillStyle = '#2d2e2f';
      ctx.fillText('Izq.: Bruto', lx + 11, legY - 1);

      ctx.fillStyle = '#9a4334';
      ctx.fillRect(lx + 78, legY - 7, 8, 7);
      ctx.fillStyle = '#2d2e2f';
      ctx.fillText('Dcha.: Neto (clic para filtrar)', lx + 89, legY - 1);
    } else {
      ctx.fillStyle = 'rgba(82, 115, 94, 0.7)';
      ctx.fillRect(padL, legY - 8, 10, 8);
      ctx.fillStyle = '#2d2e2f';
      ctx.fillText('Barra izq.: I · Bruto (bps)', padL + 14, legY - 1);

      ctx.fillStyle = '#9a4334';
      ctx.fillRect(padL + 166, legY - 8, 10, 8);
      ctx.fillStyle = '#2d2e2f';
      ctx.fillText('Barra dcha.: II · Neto tras costes (clic en un año para aislarlo)', padL + 180, legY - 1);
    }
  };

  /* =======================================================================
     VIEW 4: Régimen de Volatilidad Previa (Baja -> Extrema ≥ P90)
     ======================================================================= */
  const drawVolatility = () => {
    const asset = getAsset();
    const series = getVolatilitySeries(asset, state.yearKey, state.streakKey, state.horizon);
    const padL = 56;
    const padR = 28;
    const padT = 56;
    const padB = 64;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    const kLabel = state.streakKey === '5+' ? 'k ≥ 5' : `k = ${state.streakKey}`;
    const yTxt = state.yearKey === 'all' ? '2018–2026' : state.yearKey;
    const narrow = width < 520;
    ctx.fillStyle = '#5c5e58';
    ctx.font = narrow ? '9px "IBM Plex Mono", monospace' : '10px "IBM Plex Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText(
      narrow
        ? `VOL. 30m · ${asset.label} · ${kLabel} · +${state.horizon}m`
        : `IMPACTO DE LA VOLATILIDAD PREVIA (30m) · ${asset.label} · ${kLabel} · +${state.horizon}m · ${yTxt}`,
      narrow ? 14 : padL,
      24
    );

    const vals = series.flatMap((s) => [s.stats.meanReturnBps, -s.stats.totalCostBps, s.stats.netMeanReturnBps]);
    const maxV = Math.max(0.7, ...vals) * 1.22;
    const minV = Math.min(-0.9, ...vals) * 1.22;
    const span = Math.max(0.5, maxV - minV);
    const yFor = (v: number) => padT + ((maxV - v) / span) * plotH;
    const zeroY = yFor(0);

    [minV * 0.75, 0, maxV * 0.75].forEach((tv) => {
      const ty = yFor(tv);
      ctx.strokeStyle = tv === 0 ? 'rgba(45, 46, 47, 0.42)' : 'rgba(45, 46, 47, 0.12)';
      ctx.beginPath();
      ctx.moveTo(padL, ty);
      ctx.lineTo(width - padR, ty);
      ctx.stroke();
      ctx.fillStyle = '#6c6e68';
      ctx.font = '9.5px "IBM Plex Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillText(`${tv > 0 ? '+' : ''}${tv.toFixed(1)}`, padL - 8, ty + 3);
    });

    const groupW = plotW / Math.max(1, series.length);
    const barW = Math.min(28, groupW * 0.22);

    series.forEach(({ regime, stats: st }, i) => {
      const gx = padL + (i + 0.5) * groupW;
      const isSel = state.volKey === regime.id;

      if (isSel) {
        ctx.fillStyle = 'rgba(66, 93, 75, 0.10)';
        ctx.fillRect(padL + i * groupW + 4, padT, groupW - 8, plotH);
        ctx.strokeStyle = '#2d2e2f';
        ctx.strokeRect(padL + i * groupW + 4, padT, groupW - 8, plotH);
      }

      if (st.n > 0) {
        const drawB = (xc: number, v: number, col: string) => {
          const yv = yFor(v);
          ctx.fillStyle = col;
          ctx.fillRect(xc - barW / 2, Math.min(zeroY, yv), barW, Math.max(1.5, Math.abs(yv - zeroY)));
        };
        drawB(gx - barW * 1.15, st.meanReturnBps, '#52735e');
        drawB(gx, -st.totalCostBps, '#c48668');
        drawB(gx + barW * 1.15, st.netMeanReturnBps, st.netMeanReturnBps > 0 ? '#2b5e3f' : '#9a4334');

        const ny = yFor(st.netMeanReturnBps);
        ctx.fillStyle = st.netMeanReturnBps > 0 ? '#2b5e3f' : '#8c3d2e';
        ctx.font = '500 9.5px "IBM Plex Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(
          `${st.netMeanReturnBps > 0 ? '+' : ''}${st.netMeanReturnBps.toFixed(2).replace('.', ',')}`,
          gx + barW * 1.15,
          st.netMeanReturnBps >= 0 ? ny - 6 : ny + 12
        );
      }

      ctx.fillStyle = isSel ? '#2d2e2f' : '#555751';
      ctx.font = isSel ? '600 10.5px "IBM Plex Mono", monospace' : '10px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(regime.shortLabel, gx, padT + plotH + 18);
      ctx.fillStyle = '#7b7d77';
      ctx.font = narrow ? '8px "IBM Plex Mono", monospace' : '9px "IBM Plex Mono", monospace';
      ctx.fillText(
        narrow ? `${regime.medianRange1mBps.toFixed(1)} bps` : `~${regime.medianRange1mBps.toFixed(1)} bps/m · n=${st.n}`,
        gx,
        padT + plotH + 31
      );
      if (narrow) {
        ctx.fillText(`n=${st.n}`, gx, padT + plotH + 41);
      }

      hitBoxes.push({
        x: padL + i * groupW,
        y: padT,
        w: groupW,
        h: plotH + 36,
        tooltipHtml:
          `<strong>${regime.label}</strong> (n = ${formatInt(st.n)})<br/>` +
          `Rango 1m mediano: ${regime.medianRange1mBps.toFixed(2).replace('.', ',')} bps<br/>` +
          `I · Bruto: <strong>${formatBps(st.meanReturnBps)}</strong> (${formatPct(st.pReversal)} giro)<br/>` +
          `II · Coste obs.: <strong>−${formatUnsignedBps(st.totalCostBps)}</strong><br/>` +
          `Resultado NETO: <strong>${formatBps(st.netMeanReturnBps)}</strong> (t=${formatSignedNum(st.tStatNet)})`,
        onClick: () => {
          state.volKey = state.volKey === regime.id ? 'all' : regime.id;
          syncUI();
        },
      });
    });

    ctx.fillStyle = '#686a64';
    ctx.font = narrow ? '9px "Inter", sans-serif' : '10px "Inter", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(
      narrow
        ? 'Bruto · −Coste · Neto real (clic para activar).'
        : 'Verde medio: I · Bruto · Ocre: −Coste observado · Derecha: II · Neto real (clic para activar régimen).',
      narrow ? 14 : padL,
      height - 10
    );
  };

  /* =======================================================================
     VIEW 5: Cono de trayectoria + Barrera de coste real
     ======================================================================= */
  const drawAnatomy = () => {
    const asset = getAsset();
    const kDraw = state.streakKey === '5+' ? 5 : Number(state.streakKey) || 7;
    const statsList = getSliceList(asset, state.yearKey, state.volKey, state.streakKey);
    const padL = width < 520 ? 32 : 48;
    const padR = width < 520 ? 24 : 38;
    const padT = 46;
    const padB = 64;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    const splitX = padL + plotW * 0.44;
    const endY = padT + plotH * 0.58;
    const topY = padT + plotH * 0.10;

    const narrow = width < 520;
    ctx.fillStyle = '#5c5e58';
    ctx.font = narrow ? '9px "IBM Plex Mono", monospace' : '10px "IBM Plex Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText(
      narrow
        ? `01 / Racha (${state.streakKey === '5+' ? '≥5' : `k=${kDraw}`})`
        : `01 / Racha observada (${state.streakKey === '5+' ? 'k ≥ 5' : `k = ${kDraw}`})`,
      narrow ? 14 : padL,
      24
    );
    ctx.textAlign = 'right';
    ctx.fillText(
      narrow
        ? state.costMode === 'gross'
          ? '02 / Bruto + coste'
          : '02 / Cono NETO'
        : state.costMode === 'gross'
          ? '02 / Cono bruto + umbral de coste (línea roja)'
          : '02 / Cono NETO descontando coste real',
      width - (narrow ? 14 : padR),
      24
    );

    ctx.strokeStyle = 'rgba(45, 46, 47, 0.2)';
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(padL, endY);
    ctx.lineTo(width - padR, endY);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.strokeStyle = 'rgba(45, 46, 47, 0.3)';
    ctx.beginPath();
    ctx.moveTo(splitX, padT);
    ctx.lineTo(splitX, padT + plotH + 4);
    ctx.stroke();

    // Draw k consecutive bearish candles
    const candleZoneW = splitX - padL - 18;
    const cStep = candleZoneW / Math.max(kDraw, 5);
    const bodyW = Math.max(6, Math.min(18, cStep * 0.55));
    const startOffsetX = splitX - 10 - kDraw * cStep;
    const dropPerBar = (endY - topY) / kDraw;

    for (let i = 0; i < kDraw; i++) {
      const x = startOffsetX + (i + 0.5) * cStep;
      const yO = topY + i * dropPerBar + 2;
      const yC = topY + (i + 1) * dropPerBar - 1;
      const bodyH = Math.max(5, yC - yO);

      ctx.strokeStyle = '#9a493a';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(x, yO - 5);
      ctx.lineTo(x, yC + 5);
      ctx.stroke();

      ctx.fillStyle = i === kDraw - 1 ? '#8c3d2e' : '#a85545';
      ctx.fillRect(x - bodyW / 2, yO, bodyW, bodyH);

      ctx.fillStyle = '#7b7d77';
      ctx.font = '9px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`-${kDraw - i}`, x, padT + plotH + 18);
    }

    if (!statsList.length) return;

    const shift = (st: StreakHorizonStats, bps: number) =>
      state.costMode === 'net' ? bps - st.totalCostBps : bps;

    const fwdZoneW = width - padR - splitX - 18;
    const hPositions = statsList.map((st, idx) => ({
      st,
      x: splitX + 22 + (idx / Math.max(1, statsList.length - 1)) * (fwdZoneW - 14),
    }));

    const maxAbsBps = Math.max(
      1.5,
      ...statsList.map((s) =>
        Math.max(Math.abs(shift(s, s.p90Bps)), Math.abs(shift(s, s.p10Bps)), s.totalCostBps * 1.4)
      )
    );
    const bpsToY = (bps: number) => endY - (bps / maxAbsBps) * (plotH * 0.42);

    // P10-P90 outer band
    ctx.fillStyle = 'rgba(66, 93, 75, 0.09)';
    ctx.beginPath();
    ctx.moveTo(splitX, endY);
    hPositions.forEach((p) => ctx.lineTo(p.x, bpsToY(shift(p.st, p.st.p90Bps))));
    for (let i = hPositions.length - 1; i >= 0; i--) {
      ctx.lineTo(hPositions[i].x, bpsToY(shift(hPositions[i].st, hPositions[i].st.p10Bps)));
    }
    ctx.closePath();
    ctx.fill();

    // P25-P75 inner band
    ctx.fillStyle = 'rgba(66, 93, 75, 0.19)';
    ctx.beginPath();
    ctx.moveTo(splitX, endY);
    hPositions.forEach((p) => ctx.lineTo(p.x, bpsToY(shift(p.st, p.st.p75Bps))));
    for (let i = hPositions.length - 1; i >= 0; i--) {
      ctx.lineTo(hPositions[i].x, bpsToY(shift(hPositions[i].st, hPositions[i].st.p25Bps)));
    }
    ctx.closePath();
    ctx.fill();

    // In Gross mode, draw the red Break-Even Cost Barrier (+totalCostBps) so user sees how high price must climb
    if (state.costMode === 'gross') {
      ctx.strokeStyle = '#a45141';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      hPositions.forEach((p, idx) => {
        const cy = bpsToY(p.st.totalCostBps);
        if (idx === 0) ctx.moveTo(splitX, cy);
        ctx.lineTo(p.x, cy);
      });
      ctx.stroke();
      ctx.setLineDash([]);

      const lastCostY = bpsToY(hPositions[hPositions.length - 1].st.totalCostBps);
      ctx.fillStyle = '#a45141';
      ctx.font = '9.5px "IBM Plex Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillText('umbral break-even (coste real)', width - padR, lastCostY - 5);
    }

    // Mean trajectory curve
    ctx.strokeStyle = state.costMode === 'net' ? '#8c3d2e' : '#2f4d3b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(splitX, endY);
    hPositions.forEach((p) => {
      const val = state.costMode === 'net' ? p.st.netMeanReturnBps : p.st.meanReturnBps;
      ctx.lineTo(p.x, bpsToY(val));
    });
    ctx.stroke();

    hPositions.forEach((p) => {
      const active = p.st.horizon === state.horizon;
      const val = state.costMode === 'net' ? p.st.netMeanReturnBps : p.st.meanReturnBps;
      const py = bpsToY(val);

      ctx.fillStyle = active ? '#2d2e2f' : '#f6f5f1';
      ctx.strokeStyle = '#2d2e2f';
      ctx.lineWidth = 1.5;
      const r = active ? 5 : 3.5;
      ctx.beginPath();
      ctx.rect(p.x - r, py - r, r * 2, r * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = active ? '#2d2e2f' : '#6c6e68';
      ctx.font = active ? '600 10px "IBM Plex Mono", monospace' : '9.5px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`+${p.st.horizon}m`, p.x, padT + plotH + 18);
    });

    ctx.fillStyle = '#686a64';
    ctx.font = narrow ? '9px "Inter", sans-serif' : '10px "Inter", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(
      narrow
        ? 'Bandas P10–P90 · Media · Línea roja: coste real.'
        : 'Bandas P25–P75 y P10–P90 · Línea continua: retorno medio · Línea roja discontinua: coste real round-trip.',
      narrow ? 14 : padL,
      height - 14
    );
  };

  /* =======================================================================
     VIEW 6: Episodios históricos reales (2018–2026)
     ======================================================================= */
  const drawEpisodes = () => {
    const asset = getAsset();
    const ep = asset.episodes[state.episodeIndex] ?? asset.episodes[0];
    if (!ep) return;

    const allBars = [...ep.streakCandles, ...ep.forwardCandles];
    const padL = 48;
    const padR = 30;
    const padT = 54;
    const padB = 54;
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

    const narrow = width < 520;
    ctx.fillStyle = '#2d2e2f';
    ctx.font = narrow ? '500 9.5px "Inter", sans-serif' : '500 11px "Inter", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(
      narrow ? `${ep.label}` : `${ep.label} · ${ep.session}`,
      narrow ? 14 : padL,
      narrow ? 20 : 25
    );

    ctx.fillStyle = '#5c5e58';
    ctx.font = narrow ? '9px "IBM Plex Mono", monospace' : '10px "IBM Plex Mono", monospace';
    ctx.textAlign = narrow ? 'left' : 'right';
    const net5 =
      typeof ep.netReturn5mBps === 'number' ? ` · neto +5m: ${formatBps(ep.netReturn5mBps)}` : '';
    ctx.fillText(
      `bruto +5m: ${formatBps(ep.forwardReturn5mBps)}${net5}`,
      narrow ? 14 : width - padR,
      narrow ? 34 : 25
    );

    const refPrice = ep.streakCandles[ep.streakCandles.length - 1].c;
    const refY = yFor(refPrice);
    ctx.strokeStyle = 'rgba(45, 46, 47, 0.25)';
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(padL, refY);
    ctx.lineTo(width - padR, refY);
    ctx.stroke();
    ctx.setLineDash([]);

    const splitX = padL + ep.streakLength * step;
    ctx.strokeStyle = 'rgba(45, 46, 47, 0.25)';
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
      const bh = Math.max(2, Math.abs(yFor(b.c) - yFor(b.o)));
      ctx.fillStyle = col;
      ctx.fillRect(x - bodyW / 2, top, bodyW, bh);
    });

    ctx.fillStyle = '#6c6e68';
    ctx.font = '9.5px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('cierre racha (t=0)', splitX, padT + plotH + 18);

    ctx.textAlign = 'left';
    ctx.font = narrow ? '9px "Inter", sans-serif' : '10px "Inter", sans-serif';
    ctx.fillText(
      narrow
        ? `Episodio real 1m · coste obs.: ${formatUnsignedBps(ep.costBps ?? 0)}.`
        : `Secuencia histórica real 1m extraída de backtesting-engine (coste observado en el episodio: ${formatUnsignedBps(ep.costBps ?? 0)}).`,
      narrow ? 14 : padL,
      height - 14
    );
  };

  function draw() {
    if (width <= 0 || height <= 0) return;
    hitBoxes = [];
    ctx.clearRect(0, 0, width, height);
    switch (state.view) {
      case 'matrix':
        drawMatrix();
        break;
      case 'costs':
        drawCostBridge();
        break;
      case 'years':
        drawYears();
        break;
      case 'volatility':
        drawVolatility();
        break;
      case 'anatomy':
        drawAnatomy();
        break;
      case 'episodes':
        drawEpisodes();
        break;
    }
  }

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

  const findHit = (mx: number, my: number): HitBox | null => {
    for (const box of hitBoxes) {
      if (mx >= box.x && mx <= box.x + box.w && my >= box.y && my <= box.y + box.h) {
        return box;
      }
    }
    return null;
  };

  const onCanvasMove = (e: PointerEvent) => {
    if (!tooltip) return;
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const hit = findHit(mx, my);
    hoveredHit = hit;
    if (hit) {
      tooltip.classList.remove('hidden');
      tooltip.innerHTML = hit.tooltipHtml;
      const maxLeft = Math.max(12, width - 275);
      tooltip.style.left = `${Math.min(maxLeft, Math.max(12, mx + 14))}px`;
      tooltip.style.top = `${Math.max(10, Math.min(height - 95, my - 10))}px`;
    } else {
      tooltip.classList.add('hidden');
    }
  };

  const onCanvasLeave = () => {
    hoveredHit = null;
    tooltip?.classList.add('hidden');
  };

  const onCanvasClick = (e: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    const hit = findHit(e.clientX - rect.left, e.clientY - rect.top) ?? hoveredHit;
    if (hit?.onClick) {
      hit.onClick();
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
      const next = btn.dataset.labView as LabView | undefined;
      if (!next) return;
      state.view = next;
      tooltip?.classList.add('hidden');
      if (next === 'episodes') {
        state.replayProgress = 0;
        state.replaying = true;
      }
      renderEpisodesBar();
      syncUI();
    };
    btn.addEventListener('click', fn);
    cleanups.push(() => btn.removeEventListener('click', fn));
  });

  const bindCostMode = (btn: HTMLButtonElement) => {
    const fn = () => {
      const mode = btn.dataset.costMode as CostMode | undefined;
      if (!mode) return;
      state.costMode = mode;
      syncUI();
    };
    btn.addEventListener('click', fn);
    cleanups.push(() => btn.removeEventListener('click', fn));
  };
  costModeHeaderBtns.forEach(bindCostMode);
  costModePdpBtns.forEach(bindCostMode);

  assetBtns.forEach((btn) => {
    const fn = () => {
      state.assetIndex = Number(btn.dataset.assetIdx) || 0;
      state.episodeIndex = 0;
      const asset = getAsset();
      if (state.yearKey !== 'all' && !asset.years.includes(Number(state.yearKey))) {
        state.yearKey = 'all';
      }
      renderEpisodesBar();
      syncUI();
    };
    btn.addEventListener('click', fn);
    cleanups.push(() => btn.removeEventListener('click', fn));
  });

  if (streakSlider) {
    const fn = () => {
      state.streakKey = streakSlider.value;
      syncUI();
    };
    streakSlider.addEventListener('input', fn);
    cleanups.push(() => streakSlider.removeEventListener('input', fn));
  }

  if (streakPooledBtn) {
    const fn = () => {
      state.streakKey = state.streakKey === '5+' ? (streakSlider?.value || '7') : '5+';
      syncUI();
    };
    streakPooledBtn.addEventListener('click', fn);
    cleanups.push(() => streakPooledBtn.removeEventListener('click', fn));
  }

  if (horizonSlider) {
    const fn = () => {
      const asset = getAsset();
      const idx = Math.min(asset.horizons.length - 1, Math.max(0, Number(horizonSlider.value) || 0));
      state.horizon = asset.horizons[idx];
      syncUI();
    };
    horizonSlider.addEventListener('input', fn);
    cleanups.push(() => horizonSlider.removeEventListener('input', fn));
  }

  if (yearSlider) {
    const fn = () => {
      const asset = getAsset();
      const v = Number(yearSlider.value) || 0;
      state.yearKey = v === 0 ? 'all' : String(asset.years[v - 1] ?? 'all');
      syncUI();
    };
    yearSlider.addEventListener('input', fn);
    cleanups.push(() => yearSlider.removeEventListener('input', fn));
  }

  if (yearAllBtn) {
    const fn = () => {
      state.yearKey = 'all';
      syncUI();
    };
    yearAllBtn.addEventListener('click', fn);
    cleanups.push(() => yearAllBtn.removeEventListener('click', fn));
  }

  if (volSlider) {
    const fn = () => {
      const idx = Math.min(VOL_ORDER.length - 1, Math.max(0, Number(volSlider.value) || 0));
      state.volKey = VOL_ORDER[idx];
      syncUI();
    };
    volSlider.addEventListener('input', fn);
    cleanups.push(() => volSlider.removeEventListener('input', fn));
  }

  if (replayBtn) {
    const fn = () => {
      state.replayProgress = 0;
      state.replaying = true;
    };
    replayBtn.addEventListener('click', fn);
    cleanups.push(() => replayBtn.removeEventListener('click', fn));
  }

  renderEpisodesBar();
  resize();
  syncUI();

  const tick = () => {
    labRaf = requestAnimationFrame(tick);
    if (document.hidden) return;
    if (state.replaying) {
      state.replayProgress += 0.018;
      if (state.replayProgress >= 1) {
        state.replayProgress = 1;
        state.replaying = false;
      }
      if (state.view === 'episodes') {
        draw();
      }
    }
  };
  labRaf = requestAnimationFrame(tick);

  labCleanup = () => {
    if (labRaf !== null) {
      cancelAnimationFrame(labRaf);
      labRaf = null;
    }
    cleanups.forEach((fn) => fn());
  };
}

initStreakLab();
document.addEventListener('astro:page-load', initStreakLab);
document.addEventListener('astro:before-swap', () => {
  if (labCleanup) {
    labCleanup();
    labCleanup = null;
  }
});
