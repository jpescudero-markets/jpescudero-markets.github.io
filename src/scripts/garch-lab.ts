import type {
  GarchAssetDataset,
  GarchConditionalCell,
  GarchOosModelId,
  GarchOosModelMetrics,
  GarchPersistenceDataset,
  GarchRegimeId,
  GarchShockTierId,
  GarchTimeframeData,
  GarchTimeframeId,
  GarchVtStrategyId,
} from '@/lib/studies/types';
import {
  GARCH_TIMEFRAMES,
  evaluateGarchLiveVerdict,
  formatAssetLabel,
  formatHalfLife,
  formatModelName,
  formatPctShare,
  formatRegimeLabel,
  formatShockLabel,
  formatSigned,
  formatStrategyName,
  getGarchDatasetTotals,
} from '@/lib/studies/garch-model';

type GarchLabView = 'acf' | 'gjr' | 'regimes' | 'costs' | 'episodes';
type DecayMode = 'tiers' | 'asymmetry';
type DecaySeriesMode = 'raw' | 'deseas';
type OosHorizonMode = 'h1' | 'h5';
type CostsSubView = 'mtc' | 'vt' | 'dir';
type MtcBreakdownMode = 'regime' | 'decile';

interface HitZone {
  x: number;
  y: number;
  w: number;
  h: number;
  html: string;
}

interface LabPalette {
  dark: boolean;
  bg: string;
  bgAlt: string;
  ink: string;
  inkMuted: string;
  grid: string;
  axis: string;
  bull: string;
  bear: string;
  accent: string;
  slate: string;
  amber: string;
  mutedBar: string;
  series: Record<string, string>;
}

interface LabState {
  dataset: GarchPersistenceDataset;
  assetIndex: number;
  tf: GarchTimeframeId;
  view: GarchLabView;
  decayMode: DecayMode;
  decaySeries: DecaySeriesMode;
  markovHorizon: string;
  oosHorizon: OosHorizonMode;
  costsSubView: CostsSubView;
  mtcHorizon: string;
  mtcBreakdown: MtcBreakdownMode;
  episodeIndex: number;
}

const REGIME_ORDER: GarchRegimeId[] = ['low', 'mid', 'high', 'extreme'];
const VT_ORDER: GarchVtStrategyId[] = ['fixed_1x', 'inv_atr20', 'inv_ewma', 'inv_garch11'];
const OOS_MODEL_ORDER: GarchOosModelId[] = [
  'naive_last',
  'ma_20',
  'ewma_094',
  'garch11',
  'gjr11',
  'deseas_garch11',
];

let cleanupFn: (() => void) | null = null;

function getPalette(): LabPalette {
  const dark = document.documentElement.classList.contains('dark');
  if (dark) {
    return {
      dark: true,
      bg: '#1e2421',
      bgAlt: '#252d29',
      ink: '#eceee9',
      inkMuted: '#9aa398',
      grid: 'rgba(236, 238, 233, 0.08)',
      axis: 'rgba(236, 238, 233, 0.28)',
      bull: '#90b498',
      bear: '#cf8272',
      accent: '#8da591',
      slate: '#8ea6b5',
      amber: '#d4b483',
      mutedBar: 'rgba(154, 163, 152, 0.35)',
      series: {
        small: '#7f8a80',
        medium: '#97a99b',
        p90: '#8ea6b5',
        p95: '#d4b483',
        p99: '#cf8272',
        down_p95: '#cf8272',
        up_p95: '#90b498',
      },
    };
  }
  return {
    dark: false,
    bg: '#f6f5f1',
    bgAlt: '#efede6',
    ink: '#2d2e2f',
    inkMuted: '#63665f',
    grid: 'rgba(45, 46, 47, 0.08)',
    axis: 'rgba(45, 46, 47, 0.28)',
    bull: '#3f634c',
    bear: '#a45141',
    accent: '#425d4b',
    slate: '#4c5a63',
    amber: '#8a6d2f',
    mutedBar: 'rgba(99, 102, 95, 0.28)',
    series: {
      small: '#989a93',
      medium: '#6a7c70',
      p90: '#4c5a63',
      p95: '#9a7127',
      p99: '#a45141',
      down_p95: '#a45141',
      up_p95: '#3f634c',
    },
  };
}

function escapeHtml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatElapsed(minutes: number): string {
  if (minutes >= 1440) return `${(minutes / 1440).toFixed(1)}d`;
  if (minutes >= 60) return `${(minutes / 60).toFixed(minutes % 60 === 0 ? 0 : 1)}h`;
  return `${Math.round(minutes)}m`;
}

function formatTargetEst(est: string): string {
  if (est === 'garman_klass') return 'Garman-Klass';
  if (est === 'rv_1m') return 'RV 1m';
  return est;
}

function initGarchLab() {
  if (cleanupFn) {
    cleanupFn();
    cleanupFn = null;
  }

  const root = document.getElementById('garch-lab-root');
  const canvas = document.getElementById('garch-lab-canvas') as HTMLCanvasElement | null;
  const dataEl = document.getElementById('garch-initial-data');
  if (!root || !canvas || !dataEl) return;

  const rawCtx = canvas.getContext('2d');
  if (!rawCtx) return;
  const ctx: CanvasRenderingContext2D = rawCtx;

  let dataset: GarchPersistenceDataset;
  try {
    dataset = JSON.parse(dataEl.textContent || '{}');
  } catch {
    return;
  }
  if (!dataset.assets?.length) return;

  const totals = getGarchDatasetTotals(dataset);

  const state: LabState = {
    dataset,
    assetIndex: 0,
    tf: '1m',
    view: 'acf',
    decayMode: 'tiers',
    decaySeries: 'raw',
    markovHorizon: '1',
    oosHorizon: 'h1',
    costsSubView: 'mtc',
    mtcHorizon: '1',
    mtcBreakdown: 'regime',
    episodeIndex: 0,
  };

  let width = 0;
  let height = 0;
  let hitZones: HitZone[] = [];

  // DOM refs inside lab
  const canvasWrap = document.getElementById('garch-canvas-wrap');
  const regimesPanel = document.getElementById('garch-regimes-panel');
  const costsPanel = document.getElementById('garch-costs-panel');
  const emptyPanel = document.getElementById('garch-empty-panel');
  const subBar = document.getElementById('garch-subbar');
  const tooltip = document.getElementById('garch-lab-tooltip');
  const filterPill = document.getElementById('garch-filter-pill');
  const sliceBadge = document.getElementById('garch-slice-badge');

  // Bottom strip
  const statPersist = document.getElementById('garch-stat-persist');
  const statHl = document.getElementById('garch-stat-hl');
  const statGamma = document.getElementById('garch-stat-gamma');
  const statTgamma = document.getElementById('garch-stat-tgamma');
  const statGenuine = document.getElementById('garch-stat-genuine');
  const statSeasonal = document.getElementById('garch-stat-seasonal');
  const statOos = document.getElementById('garch-stat-oos');
  const statQlike = document.getElementById('garch-stat-qlike');
  const statVt = document.getElementById('garch-stat-vt');
  const statVtCost = document.getElementById('garch-stat-vtcost');
  const capAsset = document.getElementById('garch-caption-asset');
  const capCost = document.getElementById('garch-caption-cost');

  // Sticky right rail refs
  const verdictBadge = document.getElementById('garch-verdict-badge');
  const verdictHeadline = document.getElementById('garch-verdict-headline');
  const verdictExplanation = document.getElementById('garch-verdict-explanation');
  const eqPersist = document.getElementById('garch-eq-persist');
  const eqGamma = document.getElementById('garch-eq-gamma');
  const eqBonf = document.getElementById('garch-eq-bonf');
  const assetAuditTag = document.getElementById('garch-asset-audit-tag');
  const tfMeta = document.getElementById('garch-tf-meta');
  const railHl = document.getElementById('garch-rail-hl');
  const railOos = document.getElementById('garch-rail-oos');
  const railVtDd = document.getElementById('garch-rail-vtdd');
  const railCost = document.getElementById('garch-rail-cost');
  const railNote = document.getElementById('garch-rail-note');

  const tabBtns = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-garch-view]'));
  const assetBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-garch-asset-idx]'));
  const tfBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-garch-tf]'));

  const getAsset = (): GarchAssetDataset => state.dataset.assets[state.assetIndex];
  const getTfData = (): GarchTimeframeData => getAsset().timeframes[state.tf];

  const ensureValidSubState = () => {
    const tf = getTfData();
    const transKeys = Object.keys(tf.transitions.transitionMatrices);
    if (!transKeys.includes(state.markovHorizon)) {
      state.markovHorizon = transKeys[0] ?? '1';
    }
    const mtcKeys = tf.moveToCost.horizons.map(String);
    if (!mtcKeys.includes(state.mtcHorizon)) {
      state.mtcHorizon = mtcKeys[0] ?? '1';
    }
    if (!tf.empiricalSignature.seasonalityDecomposition.enabled && state.decaySeries === 'deseas') {
      state.decaySeries = 'raw';
    }
    if (state.episodeIndex >= tf.episodes.length) {
      state.episodeIndex = 0;
    }
  };

  const hideTooltip = () => {
    if (tooltip) tooltip.classList.add('hidden');
  };

  const showTooltip = (clientX: number, clientY: number, html: string) => {
    if (!tooltip || !canvasWrap) return;
    const rect = canvasWrap.getBoundingClientRect();
    tooltip.innerHTML = html;
    tooltip.classList.remove('hidden');
    const tw = tooltip.offsetWidth || 220;
    const th = tooltip.offsetHeight || 90;
    let left = clientX - rect.left + 14;
    let top = clientY - rect.top + 14;
    if (left + tw > rect.width - 8) left = Math.max(8, clientX - rect.left - tw - 14);
    if (top + th > rect.height - 8) top = Math.max(8, clientY - rect.top - th - 14);
    tooltip.style.left = `${left}px`;
    tooltip.style.top = `${top}px`;
  };

  const resizeCanvas = () => {
    if (!canvasWrap) return;
    const rect = canvasWrap.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = rect.width;
    height = rect.height;
    canvas.width = Math.max(1, Math.floor(width * dpr));
    canvas.height = Math.max(1, Math.floor(height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  const syncRailAndTelemetry = () => {
    const asset = getAsset();
    const tf = getTfData();
    const verdict = evaluateGarchLiveVerdict(asset, state.tf);
    const assetLabel = formatAssetLabel(asset);
    const estLabel = formatTargetEst(tf.targetVarEstimator);
    const sd = tf.empiricalSignature.seasonalityDecomposition;
    const g = tf.garch.garch11Normal;
    const gjr = tf.garch.gjrGarch11Normal;
    const oosH1 = tf.oosForecasts.horizon1.models;
    const bestKey = tf.oosForecasts.bestModelQlike1Step as GarchOosModelId;
    const bestQlike = oosH1[bestKey]?.qlike;
    const vtFix = tf.applications.volatilityTargeting.strategies.fixed_1x;
    const vtG = tf.applications.volatilityTargeting.strategies.inv_garch11;

    // Active buttons
    assetBtns.forEach((btn, idx) => {
      const active = idx === state.assetIndex;
      btn.className = active
        ? 'cursor-pointer border border-[var(--border-strong)] bg-[var(--fg)] py-1.5 font-mono text-[11px] font-medium text-[var(--bg)] transition-colors'
        : 'cursor-pointer border border-[var(--border)] py-1.5 font-mono text-[11px] text-[var(--fg-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--fg)]';
    });

    tfBtns.forEach((btn) => {
      const active = btn.dataset.garchTf === state.tf;
      btn.className = active
        ? 'cursor-pointer border border-[var(--border-strong)] bg-[var(--fg)] py-1.5 font-mono text-[11px] font-medium text-[var(--bg)] transition-colors'
        : 'cursor-pointer border border-[var(--border)] py-1.5 font-mono text-[11px] text-[var(--fg-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--fg)]';
    });

    tabBtns.forEach((btn) => {
      const active = btn.dataset.garchView === state.view;
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
      btn.className = active
        ? 'garch-tab cursor-pointer border-b border-[#2d2e2f] py-1 text-[11.5px] font-medium text-[#2d2e2f] transition-colors dark:border-[#eceee9] dark:text-[#eceee9]'
        : 'garch-tab cursor-pointer border-b border-transparent py-1 text-[11.5px] font-normal text-[#62655e] transition-colors hover:text-[#2d2e2f] dark:text-[#9ea69c] dark:hover:text-[#eceee9]';
    });

    // Breadcrumb strip
    if (filterPill) {
      filterPill.textContent = `${assetLabel} · ${state.tf} · ${tf.totalBars.toLocaleString('en-US')} bars · target: ${estLabel}`;
    }
    if (sliceBadge) {
      if (sd.enabled && sd.genuineClusteringShareLag1 !== null) {
        const gt100 = sd.genuineClusteringShareLag1 > 1 ? ' (>100% after diurnal scaling)' : '';
        sliceBadge.textContent = `Genuine lag-1: ${(sd.genuineClusteringShareLag1 * 100).toFixed(1)}%${gt100}`;
      } else {
        sliceBadge.textContent = 'Daily bars · no intraday seasonality';
      }
    }

    // Bottom telemetry strip
    const ceilFlag = g.persistence >= 0.99975 ? ' [ceil]' : '';
    if (statPersist) statPersist.textContent = `${g.persistence.toFixed(4)}${ceilFlag}`;
    if (statHl) statHl.textContent = `HL: ${formatHalfLife(g.halfLifeBars, g.halfLifeHours)}`;

    if (statGamma) {
      statGamma.textContent = formatSigned(gjr.gamma, 4);
      statGamma.style.color = tf.garch.leverageConfirmed
        ? 'var(--candle-bear)'
        : gjr.tGamma !== null && gjr.tGamma <= -2
          ? 'var(--candle-bull)'
          : '';
    }
    if (statTgamma) {
      const tag = tf.garch.leverageConfirmed
        ? 'confirmed'
        : gjr.tGamma !== null && gjr.tGamma <= -2
          ? 'inverted'
          : 'symmetric';
      statTgamma.textContent = `t = ${formatSigned(gjr.tGamma, 2)} · ${tag}`;
    }

    if (statGenuine) statGenuine.textContent = formatPctShare(sd.genuineClusteringShareLag1, 1);
    if (statSeasonal) {
      statSeasonal.textContent =
        sd.enabled && sd.seasonalityShareLag1 !== null
          ? `seasonal: ${(sd.seasonalityShareLag1 * 100).toFixed(1)}%`
          : 'N/A on 1d';
    }

    if (statOos) statOos.textContent = formatModelName(bestKey);
    if (statQlike) statQlike.textContent = bestQlike !== undefined ? `QLIKE ${bestQlike.toFixed(4)}` : '—';

    if (statVt) {
      const deltaDd = vtG.maxDrawdownPct - vtFix.maxDrawdownPct;
      statVt.textContent = `${deltaDd > 0 ? '+' : ''}${deltaDd.toFixed(1)} pp DD`;
      statVt.style.color = deltaDd < 0 ? 'var(--candle-bull)' : 'var(--candle-bear)';
    }
    if (statVtCost) {
      statVtCost.textContent = `Sh ${vtG.sharpe.toFixed(2)} · ${vtG.annCostBps.toFixed(1)} bps/yr`;
    }

    if (capAsset) {
      capAsset.textContent = `${assetLabel} · 2018–2026 · ${asset.totalBars1m.toLocaleString('en-US')} 1m bars`;
    }
    if (capCost) {
      capCost.textContent = asset.costModel.medianAllInCostBps.toFixed(3);
    }

    // Sticky right rail
    if (verdictBadge) {
      verdictBadge.textContent = verdict.badgeText;
      verdictBadge.className = 'border px-2 py-0.5 font-mono text-[10px] font-medium';
      if (verdict.tone === 'bull') {
        verdictBadge.classList.add(
          'border-[var(--candle-bull)]',
          'bg-[var(--candle-bull)]/15',
          'text-[var(--candle-bull)]'
        );
      } else if (verdict.tone === 'marginal') {
        verdictBadge.classList.add(
          'border-[#8a6d2f]',
          'bg-[#8a6d2f]/15',
          'text-[#8a6d2f]',
          'dark:border-[#d4b483]',
          'dark:bg-[#d4b483]/15',
          'dark:text-[#d4b483]'
        );
      } else {
        verdictBadge.classList.add(
          'border-[var(--candle-bear)]',
          'bg-[var(--candle-bear)]/12',
          'text-[var(--candle-bear)]'
        );
      }
    }
    if (verdictHeadline) verdictHeadline.textContent = verdict.headline;
    if (verdictExplanation) verdictExplanation.textContent = verdict.explanation;
    if (eqPersist) eqPersist.textContent = verdict.persistence.toFixed(4);
    if (eqGamma) {
      eqGamma.textContent = formatSigned(verdict.gjrGamma, 3);
      eqGamma.style.color = verdict.leverageConfirmed
        ? 'var(--candle-bear)'
        : verdict.gjrTGamma !== null && verdict.gjrTGamma <= -2
          ? 'var(--candle-bull)'
          : 'var(--fg)';
    }
    if (eqBonf) eqBonf.textContent = `${verdict.dirBonferroni}/${verdict.dirTested}`;
    if (assetAuditTag) {
      assetAuditTag.textContent = `Bonf: ${totals.dirBonferroni}/${totals.dirTested.toLocaleString('en-US')}`;
    }
    if (tfMeta) {
      tfMeta.textContent = `${tf.totalBars.toLocaleString('en-US')} bars · ${estLabel}`;
    }
    if (railHl) railHl.textContent = verdict.halfLifeLabel;
    if (railOos) railOos.textContent = formatModelName(bestKey);
    if (railVtDd) {
      railVtDd.textContent = `${vtFix.maxDrawdownPct.toFixed(1)}% → ${vtG.maxDrawdownPct.toFixed(1)}%`;
    }
    if (railCost) {
      railCost.textContent = `${asset.costModel.medianAllInCostBps.toFixed(3)} bps`;
    }
    if (railNote) {
      if ((asset.symbol === 'SP500' || asset.symbol === 'XAUUSD') && state.tf === '1h') {
        railNote.textContent =
          'Note: the daily 1h maintenance break leaves Move/Cost h=24, 48 and Episodes empty under strict contiguity.';
      } else if (g.persistence >= 0.99975) {
        railNote.textContent =
          'Raw 1m–15m α+β touches the 0.9998 stationary ceiling; compare deseasonalized GARCH inside ACF & GJR tabs.';
      } else if (asset.symbol === 'EURUSD' && (state.tf === '1m' || state.tf === '5m' || state.tf === '15m')) {
        railNote.textContent =
          'EUR/USD 1m–15m exhibits D10/D1 < 1 because D1 clusters in Asian/rollover hours with wider spreads.';
      } else {
        railNote.textContent =
          'OHLC + intrabar 1m realized variance only (NPZ volume field v is constant 1.0 across the dataset).';
      }
    }
  };

  /* -----------------------------------------------------------------------
     Sub-bar builder (contextual per tab)
     ----------------------------------------------------------------------- */
  const pillBtnCls = (active: boolean) =>
    active
      ? 'cursor-pointer border border-[#2d2e2f] bg-[#2d2e2f] px-2.5 py-1 font-medium text-[#f6f5f1] transition-colors dark:border-[#eceee9] dark:bg-[#eceee9] dark:text-[#181d1a]'
      : 'cursor-pointer border border-[#d0cdc5] bg-transparent px-2.5 py-1 text-[#5c5f59] transition-colors hover:border-[#2d2e2f] hover:text-[#2d2e2f] dark:border-[#3c4841] dark:text-[#9ea69c] dark:hover:border-[#eceee9] dark:hover:text-[#eceee9]';

  const renderSubBar = () => {
    if (!subBar) return;
    const tf = getTfData();
    const hasDeseas = tf.empiricalSignature.seasonalityDecomposition.enabled;

    if (state.view === 'acf') {
      subBar.classList.add('hidden');
      subBar.classList.remove('flex');
      subBar.innerHTML = '';
      return;
    }

    subBar.classList.remove('hidden');
    subBar.classList.add('flex');

    if (state.view === 'gjr') {
      subBar.innerHTML = `
        <div class="flex flex-wrap items-center gap-1.5">
          <button type="button" data-decay-mode="tiers" class="${pillBtnCls(state.decayMode === 'tiers')}">Shock tiers (small → P99)</button>
          <button type="button" data-decay-mode="asymmetry" class="${pillBtnCls(state.decayMode === 'asymmetry')}">Asymmetry (Down vs Up P95)</button>
        </div>
        <div class="flex items-center gap-1.5">
          <button type="button" data-decay-series="raw" class="${pillBtnCls(state.decaySeries === 'raw')}">Raw ratio</button>
          <button type="button" data-decay-series="deseas" ${hasDeseas ? '' : 'disabled'} class="${pillBtnCls(state.decaySeries === 'deseas')}${hasDeseas ? '' : ' opacity-40 cursor-not-allowed'}">Deseas.</button>
        </div>
      `;
      subBar.querySelectorAll<HTMLButtonElement>('[data-decay-mode]').forEach((b) => {
        b.addEventListener('click', () => {
          state.decayMode = b.dataset.decayMode as DecayMode;
          renderSubBar();
          renderActiveView();
        });
      });
      subBar.querySelectorAll<HTMLButtonElement>('[data-decay-series]').forEach((b) => {
        b.addEventListener('click', () => {
          if (b.disabled) return;
          state.decaySeries = b.dataset.decaySeries as DecaySeriesMode;
          renderSubBar();
          renderActiveView();
        });
      });
      return;
    }

    if (state.view === 'regimes') {
      const horizons = Object.keys(tf.transitions.transitionMatrices);
      subBar.innerHTML = `
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="text-[#62655e] dark:text-[#98a096] mr-1">Markov h:</span>
          ${horizons
            .map(
              (h) =>
                `<button type="button" data-markov-h="${h}" class="${pillBtnCls(state.markovHorizon === h)}">${h} ${h === '1' ? 'bar' : 'bars'}</button>`
            )
            .join('')}
        </div>
        <div class="flex items-center gap-1.5">
          <span class="text-[#62655e] dark:text-[#98a096] mr-1">OOS:</span>
          <button type="button" data-oos-h="h1" class="${pillBtnCls(state.oosHorizon === 'h1')}">h = 1</button>
          <button type="button" data-oos-h="h5" class="${pillBtnCls(state.oosHorizon === 'h5')}">h = 5</button>
        </div>
      `;
      subBar.querySelectorAll<HTMLButtonElement>('[data-markov-h]').forEach((b) => {
        b.addEventListener('click', () => {
          state.markovHorizon = b.dataset.markovH || '1';
          renderSubBar();
          renderRegimesPanel();
        });
      });
      subBar.querySelectorAll<HTMLButtonElement>('[data-oos-h]').forEach((b) => {
        b.addEventListener('click', () => {
          state.oosHorizon = b.dataset.oosH as OosHorizonMode;
          renderSubBar();
          renderRegimesPanel();
        });
      });
      return;
    }

    if (state.view === 'costs') {
      const mtcHorizons = tf.moveToCost.horizons.map(String);
      subBar.innerHTML = `
        <div class="flex flex-wrap items-center gap-1.5">
          <button type="button" data-costs-sub="mtc" class="${pillBtnCls(state.costsSubView === 'mtc')}">Spread &amp; Move/Cost</button>
          <button type="button" data-costs-sub="vt" class="${pillBtnCls(state.costsSubView === 'vt')}">Volatility targeting</button>
          <button type="button" data-costs-sub="dir" class="${pillBtnCls(state.costsSubView === 'dir')}">Directional post-shock</button>
        </div>
        ${
          state.costsSubView === 'mtc'
            ? `<div class="flex flex-wrap items-center gap-1">
                <span class="text-[#62655e] dark:text-[#98a096] mr-0.5">h:</span>
                ${mtcHorizons
                  .map(
                    (h) =>
                      `<button type="button" data-mtc-h="${h}" class="${pillBtnCls(state.mtcHorizon === h)}">+${h}</button>`
                  )
                  .join('')}
               </div>`
            : `<span class="text-[#62655e] dark:text-[#98a096]">OOS 2020–2026 &middot; observed 1m spread</span>`
        }
      `;
      subBar.querySelectorAll<HTMLButtonElement>('[data-costs-sub]').forEach((b) => {
        b.addEventListener('click', () => {
          state.costsSubView = b.dataset.costsSub as CostsSubView;
          renderSubBar();
          renderCostsPanel();
        });
      });
      subBar.querySelectorAll<HTMLButtonElement>('[data-mtc-h]').forEach((b) => {
        b.addEventListener('click', () => {
          state.mtcHorizon = b.dataset.mtcH || mtcHorizons[0] || '1';
          renderSubBar();
          renderCostsPanel();
        });
      });
      return;
    }

    if (state.view === 'episodes') {
      const eps = tf.episodes;
      if (!eps.length) {
        subBar.innerHTML = `<span class="text-[#62655e] dark:text-[#98a096]">0 contiguous shock windows available for ${escapeHtml(formatAssetLabel(getAsset()))} ${state.tf}</span>`;
        return;
      }
      subBar.innerHTML = `
        <div class="flex flex-wrap items-center gap-1.5">
          ${eps
            .map((ep, idx) => {
              const dateShort = ep.timestampUtc.slice(0, 10);
              const dirTxt = ep.direction === 'bearish' ? '↓' : '↑';
              return `<button type="button" data-ep-idx="${idx}" class="${pillBtnCls(idx === state.episodeIndex)}">${dirTxt} ${dateShort} (${ep.shockReturnBps > 0 ? '+' : ''}${Math.round(ep.shockReturnBps)} bps)</button>`;
            })
            .join('')}
        </div>
        <span class="text-[#62655e] dark:text-[#98a096]">offset &minus;10 to +30 bars</span>
      `;
      subBar.querySelectorAll<HTMLButtonElement>('[data-ep-idx]').forEach((b) => {
        b.addEventListener('click', () => {
          state.episodeIndex = Number(b.dataset.epIdx) || 0;
          renderSubBar();
          drawCanvasView();
        });
      });
    }
  };

  /* -----------------------------------------------------------------------
     Canvas Drawings: ACF, GJR & Decay, Episodes
     ----------------------------------------------------------------------- */
  const drawAcfAndSeasonality = (pal: LabPalette) => {
    const tf = getTfData();
    const sig = tf.empiricalSignature;
    const lags = sig.lags;
    const absVals = sig.acf.absReturn.values;
    const signedVals = sig.acf.signedReturn.values;
    const deseasVals = sig.acf.deseasTargetVol?.values ?? sig.acf.targetVol.values;
    const deseasLabel = sig.acf.deseasTargetVol ? 'Deseas. target vol' : 'Target vol (RV)';
    const band = sig.acf.absReturn.band95;

    const padL = 46;
    const padR = 46;
    const topY = 24;
    const panelAGap = 54;
    const panelAH = Math.max(145, Math.floor((height - topY - 28 - panelAGap) * 0.56));
    const plotW = Math.max(120, width - padL - padR);

    // Panel A Title & Legend
    ctx.font = '500 10.5px "Inter", sans-serif';
    ctx.fillStyle = pal.ink;
    ctx.textAlign = 'left';
    ctx.fillText('A · Autocorrelation across lags 1–30 (Bartlett 95% bands)', padL, 16);

    ctx.font = '400 9.5px "IBM Plex Mono", monospace';
    ctx.textAlign = 'right';
    const q10 = sig.acf.absReturn.ljungBox10;
    const q30 = sig.acf.absReturn.ljungBox30;
    ctx.fillStyle = pal.inkMuted;
    ctx.fillText(`|r| Q(10)=${q10.toLocaleString('en-US', { maximumFractionDigits: 0 })} · Q(30)=${q30.toLocaleString('en-US', { maximumFractionDigits: 0 })}`, width - padR, 16);

    // Y range for Panel A
    const allA = [...absVals, ...deseasVals, ...signedVals, band, -band];
    const maxPos = Math.max(0.08, ...allA) * 1.12;
    const minNeg = Math.min(-0.04, ...allA) * 1.18;
    const spanA = maxPos - minNeg;
    const yA = (v: number) => topY + ((maxPos - v) / spanA) * panelAH;
    const yZeroA = yA(0);

    // Gridlines
    const ticksA = [minNeg < -0.05 ? -0.05 : minNeg, 0, maxPos * 0.35, maxPos * 0.7, maxPos * 0.95];
    ctx.lineWidth = 1;
    ctx.font = '400 9px "IBM Plex Mono", monospace';
    ctx.textAlign = 'right';
    ticksA.forEach((tv) => {
      if (tv < minNeg || tv > maxPos) return;
      const py = yA(tv);
      ctx.strokeStyle = Math.abs(tv) < 0.001 ? pal.axis : pal.grid;
      ctx.beginPath();
      ctx.moveTo(padL, py);
      ctx.lineTo(padL + plotW, py);
      ctx.stroke();
      ctx.fillStyle = pal.inkMuted;
      ctx.fillText(tv.toFixed(2), padL - 6, py + 3);
    });

    // Bartlett 95% bands
    ctx.save();
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = pal.amber;
    ctx.beginPath();
    ctx.moveTo(padL, yA(band));
    ctx.lineTo(padL + plotW, yA(band));
    ctx.moveTo(padL, yA(-band));
    ctx.lineTo(padL + plotW, yA(-band));
    ctx.stroke();
    ctx.restore();

    // Bars
    const step = plotW / lags.length;
    const barW = Math.max(2, step * 0.36);

    lags.forEach((lag, i) => {
      const cx = padL + (i + 0.5) * step;
      const va = absVals[i] ?? 0;
      const vd = deseasVals[i] ?? 0;
      const vs = signedVals[i] ?? 0;

      // absReturn bar
      ctx.fillStyle = pal.slate;
      ctx.globalAlpha = 0.85;
      const ya = yA(va);
      ctx.fillRect(cx - barW - 0.5, Math.min(yZeroA, ya), barW, Math.max(1, Math.abs(yZeroA - ya)));

      // deseasTargetVol bar
      ctx.fillStyle = pal.bull;
      ctx.globalAlpha = 0.85;
      const yd = yA(vd);
      ctx.fillRect(cx + 0.5, Math.min(yZeroA, yd), barW, Math.max(1, Math.abs(yZeroA - yd)));

      // signedReturn thin bar
      ctx.fillStyle = pal.bear;
      ctx.globalAlpha = 0.95;
      const ys = yA(vs);
      ctx.fillRect(cx - 1, Math.min(yZeroA, ys), 2, Math.max(1, Math.abs(yZeroA - ys)));
      ctx.globalAlpha = 1;

      if (lag === 1 || lag % 5 === 0) {
        ctx.fillStyle = pal.inkMuted;
        ctx.textAlign = 'center';
        ctx.font = '400 9px "IBM Plex Mono", monospace';
        ctx.fillText(String(lag), cx, topY + panelAH + 12);
      }

      hitZones.push({
        x: padL + i * step,
        y: topY,
        w: step,
        h: panelAH,
        html: `<strong>Lag ${lag} (${formatElapsed(lag * tf.minutes)})</strong><br/>|r| ACF: ${va.toFixed(4)}<br/>${escapeHtml(deseasLabel)}: ${vd.toFixed(4)}<br/>Signed r: ${vs >= 0 ? '+' : ''}${vs.toFixed(4)}<br/>95% band: ±${band.toFixed(4)}`,
      });
    });

    // Inline legend under Panel A with clean breathing room below lag ticks
    const legY = topY + panelAH + 29;
    const legItems = [
      { label: '|r| raw', col: pal.slate },
      { label: deseasLabel, col: pal.bull },
      { label: 'Signed r', col: pal.bear },
      { label: `±95% (${band.toFixed(3)})`, col: pal.amber },
    ];
    let lx = padL;
    ctx.font = '400 9.5px "IBM Plex Mono", monospace';
    ctx.textAlign = 'left';
    legItems.forEach((it) => {
      ctx.fillStyle = it.col;
      ctx.fillRect(lx, legY - 7, 8, 6);
      ctx.fillStyle = pal.inkMuted;
      ctx.fillText(it.label, lx + 12, legY - 1);
      lx += ctx.measureText(it.label).width + 26;
    });

    // Panel B: Intraday UTC Profile (or 1d alternate ACF comparison)
    const botTop = topY + panelAH + panelAGap + 14;
    const botH = Math.max(95, height - botTop - 28);
    const ip = sig.intradayProfile;

    if (ip.length > 0) {
      ctx.font = '500 10.5px "Inter", sans-serif';
      ctx.fillStyle = pal.ink;
      ctx.textAlign = 'left';
      ctx.fillText('B · Intraday UTC profile: realized volatility (bps) vs observed spread (bps)', padL, botTop - 10);

      const vols = ip.map((p) => p.medianVolBps);
      const spreads = ip.map((p) => p.medianSpreadBps);
      const vMin = Math.min(...vols) * 0.85;
      const vMax = Math.max(...vols) * 1.12;
      const sMin = Math.min(...spreads) * 0.85;
      const sMax = Math.max(...spreads) * 1.15;

      const xB = (idx: number) => (ip.length === 1 ? padL + plotW / 2 : padL + (idx / (ip.length - 1)) * plotW);
      const yV = (v: number) => botTop + ((vMax - v) / Math.max(1e-6, vMax - vMin)) * botH;
      const yS = (s: number) => botTop + ((sMax - s) / Math.max(1e-6, sMax - sMin)) * botH;

      // Grid
      [0, 0.5, 1].forEach((frac) => {
        const py = botTop + frac * botH;
        ctx.strokeStyle = frac === 1 ? pal.axis : pal.grid;
        ctx.beginPath();
        ctx.moveTo(padL, py);
        ctx.lineTo(padL + plotW, py);
        ctx.stroke();

        ctx.font = '400 8.5px "IBM Plex Mono", monospace';
        ctx.textAlign = 'right';
        ctx.fillStyle = pal.bull;
        ctx.fillText((vMax - frac * (vMax - vMin)).toFixed(2), padL - 6, py + 3);

        ctx.textAlign = 'left';
        ctx.fillStyle = pal.bear;
        ctx.fillText((sMax - frac * (sMax - sMin)).toFixed(2), padL + plotW + 6, py + 3);
      });

      // Vol area fill
      ctx.fillStyle = pal.dark ? 'rgba(144, 180, 152, 0.14)' : 'rgba(63, 99, 76, 0.11)';
      ctx.beginPath();
      ip.forEach((p, idx) => {
        if (idx === 0) ctx.moveTo(xB(idx), botTop + botH);
        ctx.lineTo(xB(idx), yV(p.medianVolBps));
      });
      ctx.lineTo(xB(ip.length - 1), botTop + botH);
      ctx.closePath();
      ctx.fill();

      // Vol solid line
      ctx.strokeStyle = pal.bull;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ip.forEach((p, idx) => {
        if (idx === 0) ctx.moveTo(xB(idx), yV(p.medianVolBps));
        else ctx.lineTo(xB(idx), yV(p.medianVolBps));
      });
      ctx.stroke();

      // Spread dashed line
      ctx.save();
      ctx.strokeStyle = pal.bear;
      ctx.lineWidth = 1.4;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ip.forEach((p, idx) => {
        if (idx === 0) ctx.moveTo(xB(idx), yS(p.medianSpreadBps));
        else ctx.lineTo(xB(idx), yS(p.medianSpreadBps));
      });
      ctx.stroke();
      ctx.restore();

      const slotStep = plotW / Math.max(1, ip.length);
      const labelEvery = ip.length > 48 ? 16 : ip.length > 24 ? 8 : ip.length > 10 ? 4 : 1;
      ip.forEach((p, idx) => {
        const px = xB(idx);
        if (idx % labelEvery === 0 || idx === ip.length - 1) {
          ctx.fillStyle = pal.inkMuted;
          ctx.font = '400 8.5px "IBM Plex Mono", monospace';
          ctx.textAlign = 'center';
          ctx.fillText(p.utc, px, botTop + botH + 13);
        }
        hitZones.push({
          x: px - slotStep / 2,
          y: botTop,
          w: slotStep,
          h: botH,
          html: `<strong>${escapeHtml(p.utc)} UTC</strong><br/>Median vol: ${p.medianVolBps.toFixed(3)} bps<br/>Observed spread: ${p.medianSpreadBps.toFixed(3)} bps<br/>Seasonal idx: ${p.seasonalIndex.toFixed(3)}×`,
        });
      });

      // Right-corner legend for Panel B
      ctx.font = '400 9px "IBM Plex Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillStyle = pal.bull;
      ctx.fillText('— vol (L)', width - padR - 86, botTop - 10);
      ctx.fillStyle = pal.bear;
      ctx.fillText('-- spread (R)', width - padR, botTop - 10);
    } else {
      // 1d fallback: compare squaredReturn vs rangeGkVol vs targetVol ACF
      ctx.font = '500 10.5px "Inter", sans-serif';
      ctx.fillStyle = pal.ink;
      ctx.textAlign = 'left';
      ctx.fillText('B · Estimator ACF comparison on 1d (no intraday seasonal cycle)', padL, botTop - 10);

      const sq = sig.acf.squaredReturn.values;
      const gk = sig.acf.rangeGkVol.values;
      const tv = sig.acf.targetVol.values;
      const yMax = Math.max(0.08, ...sq, ...gk, ...tv) * 1.15;
      const xB = (idx: number) => padL + (idx / Math.max(1, lags.length - 1)) * plotW;
      const yB = (v: number) => botTop + ((yMax - v) / yMax) * botH;

      [0, 0.5, 1].forEach((f) => {
        const py = botTop + f * botH;
        ctx.strokeStyle = f === 1 ? pal.axis : pal.grid;
        ctx.beginPath();
        ctx.moveTo(padL, py);
        ctx.lineTo(padL + plotW, py);
        ctx.stroke();
        ctx.fillStyle = pal.inkMuted;
        ctx.font = '400 8.5px "IBM Plex Mono", monospace';
        ctx.textAlign = 'right';
        ctx.fillText((yMax * (1 - f)).toFixed(2), padL - 6, py + 3);
      });

      const drawLine = (arr: number[], col: string, dash: number[] = []) => {
        ctx.save();
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.6;
        ctx.setLineDash(dash);
        ctx.beginPath();
        arr.forEach((v, i) => {
          if (i === 0) ctx.moveTo(xB(i), yB(v));
          else ctx.lineTo(xB(i), yB(v));
        });
        ctx.stroke();
        ctx.restore();
      };
      drawLine(sq, pal.amber, [3, 3]);
      drawLine(gk, pal.slate);
      drawLine(tv, pal.bull);

      lags.forEach((lag, i) => {
        if (lag === 1 || lag % 5 === 0) {
          ctx.fillStyle = pal.inkMuted;
          ctx.font = '400 8.5px "IBM Plex Mono", monospace';
          ctx.textAlign = 'center';
          ctx.fillText(String(lag), xB(i), botTop + botH + 13);
        }
        hitZones.push({
          x: xB(i) - step / 2,
          y: botTop,
          w: step,
          h: botH,
          html: `<strong>Lag ${lag}d</strong><br/>RV 1m ACF: ${tv[i].toFixed(4)}<br/>Garman-Klass: ${gk[i].toFixed(4)}<br/>r² ACF: ${sq[i].toFixed(4)}`,
        });
      });

      ctx.font = '400 9px "IBM Plex Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillStyle = pal.bull;
      ctx.fillText('— RV', width - padR - 110, botTop - 10);
      ctx.fillStyle = pal.slate;
      ctx.fillText('— GK', width - padR - 64, botTop - 10);
      ctx.fillStyle = pal.amber;
      ctx.fillText('-- r²', width - padR, botTop - 10);
    }
  };

  const drawGjrAndDecay = (pal: LabPalette) => {
    const tf = getTfData();
    const sd = tf.shockDecay;
    const lags = sd.lags;
    const padL = 46;
    const padR = 24;
    const topY = 24;
    const panelAGap = 54;
    const panelAH = Math.max(145, Math.floor((height - topY - 28 - panelAGap) * 0.54));
    const plotW = Math.max(120, width - padL - padR);

    const activeTiers: GarchShockTierId[] =
      state.decayMode === 'tiers' ? ['small', 'medium', 'p90', 'p95', 'p99'] : ['down_p95', 'up_p95'];
    const useDeseas =
      state.decaySeries === 'deseas' &&
      tf.empiricalSignature.seasonalityDecomposition.enabled &&
      sd.tiers.p95.deseasRatioCurve.length > 0;

    const getCurve = (tier: GarchShockTierId) =>
      useDeseas ? sd.tiers[tier].deseasRatioCurve : sd.tiers[tier].rawRatioCurve;

    const allVals = activeTiers.flatMap((t) => getCurve(t));
    const yMin = Math.min(0.85, ...allVals) * 0.96;
    const yMax = Math.max(1.25, ...allVals) * 1.06;

    ctx.font = '500 10.5px "Inter", sans-serif';
    ctx.fillStyle = pal.ink;
    ctx.textAlign = 'left';
    ctx.fillText(
      `A · Post-shock volatility ratio vs baseline (${sd.baselineVolBps.toFixed(2)} bps · ${useDeseas ? 'deseasonalized' : 'raw'})`,
      padL,
      16
    );

    const xD = (i: number) => padL + (i / Math.max(1, lags.length - 1)) * plotW;
    const yD = (v: number) => topY + ((yMax - v) / Math.max(1e-6, yMax - yMin)) * panelAH;

    // Gridlines
    const nTicks = 4;
    for (let i = 0; i <= nTicks; i++) {
      const v = yMin + ((yMax - yMin) * i) / nTicks;
      const py = yD(v);
      ctx.strokeStyle = pal.grid;
      ctx.beginPath();
      ctx.moveTo(padL, py);
      ctx.lineTo(padL + plotW, py);
      ctx.stroke();
      ctx.fillStyle = pal.inkMuted;
      ctx.font = '400 8.5px "IBM Plex Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillText(`${v.toFixed(2)}×`, padL - 6, py + 3);
    }

    // Baseline 1.0x reference
    if (1.0 >= yMin && 1.0 <= yMax) {
      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = pal.axis;
      ctx.beginPath();
      ctx.moveTo(padL, yD(1.0));
      ctx.lineTo(padL + plotW, yD(1.0));
      ctx.stroke();
      ctx.restore();
    }

    activeTiers.forEach((tier) => {
      const curve = getCurve(tier);
      ctx.strokeStyle = pal.series[tier] || pal.ink;
      ctx.lineWidth = tier === 'p99' || tier === 'down_p95' || tier === 'up_p95' ? 2.1 : 1.5;
      ctx.beginPath();
      curve.forEach((v, i) => {
        if (i === 0) ctx.moveTo(xD(i), yD(v));
        else ctx.lineTo(xD(i), yD(v));
      });
      ctx.stroke();
    });

    const stepD = plotW / Math.max(1, lags.length - 1);
    lags.forEach((lag, i) => {
      if (lag === 1 || lag % 5 === 0) {
        ctx.fillStyle = pal.inkMuted;
        ctx.font = '400 8.5px "IBM Plex Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(String(lag), xD(i), topY + panelAH + 12);
      }
      const rows = activeTiers
        .map((t) => {
          const val = getCurve(t)[i];
          return `${escapeHtml(formatShockLabel(t))}: ${val !== undefined ? val.toFixed(3) : '—'}× (n=${sd.tiers[t].n.toLocaleString('en-US')})`;
        })
        .join('<br/>');
      hitZones.push({
        x: xD(i) - stepD / 2,
        y: topY,
        w: stepD,
        h: panelAH,
        html: `<strong>Lag +${lag} (${formatElapsed(lag * tf.minutes)})</strong><br/>${rows}`,
      });
    });

    // Legend under Panel A with clean breathing room below lag ticks
    let lx = padL;
    const legY = topY + panelAH + 29;
    ctx.font = '400 9.5px "IBM Plex Mono", monospace';
    ctx.textAlign = 'left';
    activeTiers.forEach((t) => {
      ctx.fillStyle = pal.series[t] || pal.ink;
      ctx.fillRect(lx, legY - 6, 10, 3);
      const lbl = formatShockLabel(t);
      ctx.fillStyle = pal.inkMuted;
      ctx.fillText(lbl, lx + 14, legY - 1);
      lx += ctx.measureText(lbl).width + 26;
    });
    if (state.decayMode === 'asymmetry') {
      ctx.textAlign = 'right';
      ctx.fillStyle = pal.ink;
      ctx.fillText(
        `Down/Up lag-1: ${sd.empiricalAsymmetry.downOverUpLag1.toFixed(3)}× · avg5: ${sd.empiricalAsymmetry.downOverUpAvg5.toFixed(3)}×`,
        width - padR,
        legY - 1
      );
    }

    // Panel B: Annual 2018-2026 evolution split left (alpha+beta) and right (GJR gamma)
    const botTop = topY + panelAH + panelAGap + 14;
    const botH = Math.max(95, height - botTop - 28);
    const byYear = tf.garch.byYear;
    const splitGap = 44;
    const halfW = Math.max(100, (plotW - splitGap) / 2);

    // Left: alpha + beta persistence
    const leftX = padL;
    const pVals = byYear.map((y) => y.garchPersistence);
    const pMin = Math.min(0.95, ...pVals) - 0.015;
    const pMax = 1.005;
    ctx.font = '500 10px "Inter", sans-serif';
    ctx.fillStyle = pal.ink;
    ctx.textAlign = 'left';
    ctx.fillText('B1 · Annual GARCH persistence (α+β)', leftX, botTop - 10);

    const xY1 = (i: number) => leftX + (i / Math.max(1, byYear.length - 1)) * halfW;
    const yP = (v: number) => botTop + ((pMax - v) / (pMax - pMin)) * botH;

    // Ceiling line 0.9998
    ctx.save();
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = pal.amber;
    ctx.beginPath();
    ctx.moveTo(leftX, yP(0.9998));
    ctx.lineTo(leftX + halfW, yP(0.9998));
    ctx.stroke();
    ctx.restore();

    [pMin, (pMin + pMax) / 2, 0.9998].forEach((tv) => {
      const py = yP(tv);
      ctx.strokeStyle = pal.grid;
      ctx.beginPath();
      ctx.moveTo(leftX, py);
      ctx.lineTo(leftX + halfW, py);
      ctx.stroke();
      ctx.fillStyle = pal.inkMuted;
      ctx.font = '400 8px "IBM Plex Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillText(tv.toFixed(3), leftX - 5, py + 3);
    });

    ctx.strokeStyle = pal.slate;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    byYear.forEach((row, i) => {
      if (i === 0) ctx.moveTo(xY1(i), yP(row.garchPersistence));
      else ctx.lineTo(xY1(i), yP(row.garchPersistence));
    });
    ctx.stroke();

    const yStep = halfW / Math.max(1, byYear.length);
    byYear.forEach((row, i) => {
      const px = xY1(i);
      const py = yP(row.garchPersistence);
      ctx.fillStyle = row.garchPersistence >= 0.99975 ? pal.amber : pal.slate;
      ctx.fillRect(px - 2.5, py - 2.5, 5, 5);
      if (i % 2 === 0 || i === byYear.length - 1) {
        ctx.fillStyle = pal.inkMuted;
        ctx.font = '400 8px "IBM Plex Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`'${String(row.year).slice(2)}`, px, botTop + botH + 12);
      }
      hitZones.push({
        x: px - yStep / 2,
        y: botTop,
        w: yStep,
        h: botH,
        html: `<strong>${row.year} (n=${row.nObs.toLocaleString('en-US')})</strong><br/>α=${row.garchAlpha.toFixed(4)} · β=${row.garchBeta.toFixed(4)}<br/>α+β=${row.garchPersistence.toFixed(4)}<br/>GJR γ=${formatSigned(row.gjrGamma, 4)} (t=${formatSigned(row.gjrTGamma, 2)})`,
      });
    });

    // Right: GJR gamma diverging bars
    const rightX = padL + halfW + splitGap;
    ctx.font = '500 10px "Inter", sans-serif';
    ctx.fillStyle = pal.ink;
    ctx.textAlign = 'left';
    ctx.fillText('B2 · Annual GJR γ (solid = |tγ| ≥ 2)', rightX, botTop - 10);

    const gVals = byYear.map((y) => y.gjrGamma);
    const gAbsMax = Math.max(0.05, ...gVals.map((v) => Math.abs(v))) * 1.25;
    const yG = (v: number) => botTop + ((gAbsMax - v) / (gAbsMax * 2)) * botH;
    const yGZero = yG(0);

    [-gAbsMax * 0.8, 0, gAbsMax * 0.8].forEach((tv) => {
      const py = yG(tv);
      ctx.strokeStyle = tv === 0 ? pal.axis : pal.grid;
      ctx.beginPath();
      ctx.moveTo(rightX, py);
      ctx.lineTo(rightX + halfW, py);
      ctx.stroke();
      ctx.fillStyle = pal.inkMuted;
      ctx.font = '400 8px "IBM Plex Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillText(tv === 0 ? '0' : `${tv > 0 ? '+' : ''}${tv.toFixed(2)}`, rightX - 5, py + 3);
    });

    const bStep = halfW / Math.max(1, byYear.length);
    const bW = Math.max(5, bStep * 0.54);
    byYear.forEach((row, i) => {
      const cx = rightX + (i + 0.5) * bStep;
      const py = yG(row.gjrGamma);
      const sig = row.gjrTGamma !== null && Math.abs(row.gjrTGamma) >= 2.0;
      const col = row.gjrGamma >= 0 ? pal.bear : pal.bull;

      if (sig) {
        ctx.fillStyle = col;
        ctx.fillRect(cx - bW / 2, Math.min(yGZero, py), bW, Math.max(2, Math.abs(yGZero - py)));
      } else {
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.2;
        ctx.fillStyle = pal.dark ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.03)';
        ctx.fillRect(cx - bW / 2, Math.min(yGZero, py), bW, Math.max(2, Math.abs(yGZero - py)));
        ctx.strokeRect(cx - bW / 2, Math.min(yGZero, py), bW, Math.max(2, Math.abs(yGZero - py)));
      }

      if (i % 2 === 0 || i === byYear.length - 1) {
        ctx.fillStyle = pal.inkMuted;
        ctx.font = '400 8px "IBM Plex Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`'${String(row.year).slice(2)}`, cx, botTop + botH + 12);
      }

      hitZones.push({
        x: rightX + i * bStep,
        y: botTop,
        w: bStep,
        h: botH,
        html: `<strong>${row.year} GJR-GARCH</strong><br/>γ = ${formatSigned(row.gjrGamma, 4)}<br/>t(γ) = ${formatSigned(row.gjrTGamma, 2)} ${sig ? '<strong>(sig.)</strong>' : '(n.s.)'}<br/>α+β+½γ = ${row.gjrPersistence.toFixed(4)}`,
      });
    });
  };

  const drawEpisodes = (pal: LabPalette) => {
    const tf = getTfData();
    const ep = tf.episodes[state.episodeIndex];
    if (!ep) return;

    const pts = ep.series;
    const padL = 50;
    const padR = 50;
    const topY = 26;
    const panelAGap = 44;
    const panelAH = Math.max(150, Math.floor((height - topY - 30 - panelAGap) * 0.58));
    const plotW = Math.max(120, width - padL - padR);

    ctx.font = '500 10.5px "Inter", sans-serif';
    ctx.fillStyle = pal.ink;
    ctx.textAlign = 'left';
    ctx.fillText(
      `A · Realized vol vs GARCH(1,1) vs EWMA forecast (bps) — ${ep.timestampUtc}`,
      padL,
      16
    );

    const vMax = Math.max(
      1,
      ...pts.map((p) => Math.max(p.realizedVolBps, p.garchPredVolBps, p.ewmaPredVolBps))
    ) * 1.1;

    const xE = (i: number) => padL + (i / Math.max(1, pts.length - 1)) * plotW;
    const yV = (v: number) => topY + ((vMax - v) / vMax) * panelAH;

    // Grid
    [0, 0.33, 0.67, 1].forEach((f) => {
      const py = topY + f * panelAH;
      ctx.strokeStyle = f === 1 ? pal.axis : pal.grid;
      ctx.beginPath();
      ctx.moveTo(padL, py);
      ctx.lineTo(padL + plotW, py);
      ctx.stroke();
      ctx.fillStyle = pal.inkMuted;
      ctx.font = '400 8.5px "IBM Plex Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillText((vMax * (1 - f)).toFixed(vMax >= 20 ? 0 : 1), padL - 6, py + 3);
    });

    // Shock marker at offset = 0
    const shockIdx = pts.findIndex((p) => p.offset === 0);
    if (shockIdx >= 0) {
      const sx = xE(shockIdx);
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = pal.bear;
      ctx.beginPath();
      ctx.moveTo(sx, topY);
      ctx.lineTo(sx, topY + panelAH);
      ctx.stroke();
      ctx.restore();
    }

    // Realized vol bars (muted translucent)
    const bW = Math.max(2, (plotW / pts.length) * 0.56);
    ctx.fillStyle = pal.mutedBar;
    pts.forEach((p, i) => {
      const py = yV(p.realizedVolBps);
      ctx.fillRect(xE(i) - bW / 2, py, bW, topY + panelAH - py);
    });

    // GARCH forecast solid line
    ctx.strokeStyle = pal.bull;
    ctx.lineWidth = 2;
    ctx.beginPath();
    pts.forEach((p, i) => {
      if (i === 0) ctx.moveTo(xE(i), yV(p.garchPredVolBps));
      else ctx.lineTo(xE(i), yV(p.garchPredVolBps));
    });
    ctx.stroke();

    // EWMA forecast dashed line
    ctx.save();
    ctx.strokeStyle = pal.amber;
    ctx.lineWidth = 1.6;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    pts.forEach((p, i) => {
      if (i === 0) ctx.moveTo(xE(i), yV(p.ewmaPredVolBps));
      else ctx.lineTo(xE(i), yV(p.ewmaPredVolBps));
    });
    ctx.stroke();
    ctx.restore();

    // Legend under Panel A
    const legY = topY + panelAH + 22;
    ctx.font = '400 9.5px "IBM Plex Mono", monospace';
    ctx.textAlign = 'left';
    const items = [
      { lbl: 'Realized vol (bps)', col: pal.inkMuted },
      { lbl: 'GARCH(1,1) pred', col: pal.bull },
      { lbl: 'EWMA(0.94) pred', col: pal.amber },
    ];
    let lx = padL;
    items.forEach((it) => {
      ctx.fillStyle = it.col;
      ctx.fillRect(lx, legY - 6, 10, 4);
      ctx.fillStyle = pal.inkMuted;
      ctx.fillText(it.lbl, lx + 14, legY - 1);
      lx += ctx.measureText(it.lbl).width + 26;
    });

    // Panel B: Observed spread (left) & relative close path (right)
    const botTop = topY + panelAH + panelAGap + 12;
    const botH = Math.max(90, height - botTop - 28);

    ctx.font = '500 10.5px "Inter", sans-serif';
    ctx.fillStyle = pal.ink;
    ctx.textAlign = 'left';
    ctx.fillText('B · Observed spread (bps, left) & relative close path (bps, right)', padL, botTop - 10);

    const spreads = pts.map((p) => p.spreadBps);
    const sMin = Math.min(...spreads) * 0.85;
    const sMax = Math.max(sMin + 0.1, ...spreads) * 1.15;
    const rels = pts.map((p) => p.relCloseBps);
    const rMin = Math.min(...rels);
    const rMax = Math.max(rMin + 1, ...rels);

    const yS = (s: number) => botTop + ((sMax - s) / Math.max(1e-6, sMax - sMin)) * botH;
    const yR = (r: number) => botTop + ((rMax - r) / Math.max(1e-6, rMax - rMin)) * botH;

    [0, 0.5, 1].forEach((f) => {
      const py = botTop + f * botH;
      ctx.strokeStyle = f === 1 ? pal.axis : pal.grid;
      ctx.beginPath();
      ctx.moveTo(padL, py);
      ctx.lineTo(padL + plotW, py);
      ctx.stroke();

      ctx.font = '400 8.5px "IBM Plex Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillStyle = pal.bear;
      ctx.fillText((sMax - f * (sMax - sMin)).toFixed(2), padL - 6, py + 3);

      ctx.textAlign = 'left';
      ctx.fillStyle = pal.slate;
      ctx.fillText(`${(rMax - f * (rMax - rMin)).toFixed(0)}`, padL + plotW + 6, py + 3);
    });

    if (shockIdx >= 0) {
      const sx = xE(shockIdx);
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = pal.bear;
      ctx.beginPath();
      ctx.moveTo(sx, botTop);
      ctx.lineTo(sx, botTop + botH);
      ctx.stroke();
      ctx.restore();
    }

    // Spread curve
    ctx.strokeStyle = pal.bear;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    pts.forEach((p, i) => {
      if (i === 0) ctx.moveTo(xE(i), yS(p.spreadBps));
      else ctx.lineTo(xE(i), yS(p.spreadBps));
    });
    ctx.stroke();

    // Relative close dashed curve
    ctx.save();
    ctx.strokeStyle = pal.slate;
    ctx.lineWidth = 1.4;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    pts.forEach((p, i) => {
      if (i === 0) ctx.moveTo(xE(i), yR(p.relCloseBps));
      else ctx.lineTo(xE(i), yR(p.relCloseBps));
    });
    ctx.stroke();
    ctx.restore();

    const stepE = plotW / Math.max(1, pts.length - 1);
    pts.forEach((p, i) => {
      if (p.offset === -10 || p.offset === 0 || p.offset === 10 || p.offset === 20 || p.offset === 30) {
        ctx.fillStyle = p.offset === 0 ? pal.bear : pal.inkMuted;
        ctx.font = '400 8.5px "IBM Plex Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(p.offset > 0 ? `+${p.offset}` : String(p.offset), xE(i), botTop + botH + 13);
      }
      hitZones.push({
        x: xE(i) - stepE / 2,
        y: topY,
        w: stepE,
        h: botTop + botH - topY,
        html: `<strong>offset ${p.offset > 0 ? '+' : ''}${p.offset} · ${escapeHtml(p.tsUtc)} UTC</strong><br/>Realized vol: ${p.realizedVolBps.toFixed(2)} bps<br/>GARCH pred: ${p.garchPredVolBps.toFixed(2)} bps<br/>EWMA pred: ${p.ewmaPredVolBps.toFixed(2)} bps<br/>Spread: ${p.spreadBps.toFixed(3)} bps<br/>Rel. close: ${p.relCloseBps > 0 ? '+' : ''}${p.relCloseBps.toFixed(1)} bps`,
      });
    });
  };

  const drawCanvasView = () => {
    if (!canvasWrap || canvasWrap.classList.contains('hidden')) return;
    if (width <= 0 || height <= 0) resizeCanvas();
    const pal = getPalette();
    hitZones = [];
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, width, height);

    if (state.view === 'acf') drawAcfAndSeasonality(pal);
    else if (state.view === 'gjr') drawGjrAndDecay(pal);
    else if (state.view === 'episodes') drawEpisodes(pal);
  };

  /* -----------------------------------------------------------------------
     Structured Panel: Regimes (4x4 Markov Heatmap) & OOS Forecasts
     ----------------------------------------------------------------------- */
  const renderRegimesPanel = () => {
    if (!regimesPanel) return;
    const tf = getTfData();
    const tr = tf.transitions;
    const matrix = tr.transitionMatrices[state.markovHorizon] ?? [];
    const counts = tr.rowCounts[state.markovHorizon] ?? [];
    const isDark = document.documentElement.classList.contains('dark');

    const cellBg = (prob: number) => {
      const alpha = Math.max(0.05, Math.min(0.88, prob * 0.92));
      return isDark
        ? `rgba(144, 180, 152, ${(alpha * 0.58).toFixed(3)})`
        : `rgba(66, 93, 75, ${(alpha * 0.72).toFixed(3)})`;
    };
    const cellText = (prob: number) => {
      if (isDark) return prob > 0.6 ? '#f3f5f1' : '#dce0d8';
      return prob > 0.52 ? '#f6f5f1' : '#2d2e2f';
    };

    const maxDwell = Math.max(
      1,
      ...REGIME_ORDER.flatMap((r) => [tr.empiricalMeanDwellBars[r], tr.impliedGeometricDwellBars[r]])
    );

    // OOS forecasts
    const oosBlock = state.oosHorizon === 'h1' ? tf.oosForecasts.horizon1 : tf.oosForecasts.horizon5;
    const modelEntries: Array<{ id: GarchOosModelId; m: GarchOosModelMetrics }> = OOS_MODEL_ORDER.filter(
      (id) => oosBlock.models[id] !== undefined
    ).map((id) => ({ id, m: oosBlock.models[id]! }));

    const minQlike = Math.min(...modelEntries.map((e) => e.m.qlike));
    const maxQlike = Math.max(...modelEntries.map((e) => e.m.qlike));
    const winnerId =
      state.oosHorizon === 'h1'
        ? (tf.oosForecasts.bestModelQlike1Step as GarchOosModelId)
        : modelEntries.reduce((best, cur) => (cur.m.qlike < best.m.qlike ? cur : best), modelEntries[0])?.id;

    // Mini SVG sparkline for annual QLIKE 2020-2026 (ewma vs garch11 vs best)
    const yrRows = tf.oosForecasts.byYearQlike1Step;
    const sparkW = 320;
    const sparkH = 68;
    const sparkKeys: Array<{ k: 'ewma_094' | 'garch11' | 'gjr11'; col: string; lbl: string }> = [
      { k: 'ewma_094', col: isDark ? '#d4b483' : '#9a7127', lbl: 'EWMA' },
      { k: 'garch11', col: isDark ? '#8ea6b5' : '#4c5a63', lbl: 'GARCH' },
      { k: 'gjr11', col: isDark ? '#90b498' : '#3f634c', lbl: 'GJR' },
    ];
    const yrVals = yrRows.flatMap((r) => sparkKeys.map((sk) => r[sk.k]).filter((v): v is number => typeof v === 'number'));
    const yMinS = Math.min(...yrVals);
    const yMaxS = Math.max(yMinS + 0.01, ...yrVals);
    const sx = (i: number) => 28 + (i / Math.max(1, yrRows.length - 1)) * (sparkW - 40);
    const sy = (v: number) => 8 + ((yMaxS - v) / (yMaxS - yMinS)) * (sparkH - 24);
    const sparkPaths = sparkKeys
      .map((sk) => {
        const pts = yrRows
          .map((r, i) => {
            const val = r[sk.k];
            return typeof val === 'number' ? `${sx(i).toFixed(1)},${sy(val).toFixed(1)}` : null;
          })
          .filter(Boolean)
          .join(' ');
        return `<polyline fill="none" stroke="${sk.col}" stroke-width="1.5" points="${pts}"/>`;
      })
      .join('');
    const sparkYears = yrRows
      .map((r, i) => `<text x="${sx(i).toFixed(1)}" y="${sparkH - 3}" text-anchor="middle" font-size="8" fill="currentColor" opacity="0.6">${String(r.year).slice(2)}</text>`)
      .join('');

    const formatCompactN = (n: number) => {
      if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
      if (n >= 10_000) return `${Math.round(n / 1_000)}k`;
      if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
      return String(n);
    };

    regimesPanel.innerHTML = `
      <div class="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.02fr)]">
        <!-- Left: 4x4 Markov Heatmap + Dwell Times -->
        <div class="min-w-0">
          <div class="mb-2 flex items-baseline justify-between gap-2">
            <h3 class="text-[11.5px] font-medium text-[#2d2e2f] dark:text-[#eceee9]">Markov transition (+${escapeHtml(state.markovHorizon)} ${state.markovHorizon === '1' ? 'bar' : 'bars'})</h3>
            <span class="font-mono text-[9.5px] text-[#666962] dark:text-[#98a096]">smooth: ${tr.smoothingBars}b</span>
          </div>

          <div class="w-full">
            <table class="w-full table-fixed border-collapse font-mono text-[9.5px] tabular-nums">
              <colgroup>
                <col class="w-[16%]" />
                <col class="w-[17%]" />
                <col class="w-[17%]" />
                <col class="w-[17%]" />
                <col class="w-[17%]" />
                <col class="w-[16%]" />
              </colgroup>
              <thead>
                <tr class="text-[#666962] dark:text-[#98a096]">
                  <th class="px-1 py-1 text-left font-normal">From</th>
                  ${REGIME_ORDER.map((r) => `<th class="px-1 py-1 text-center font-normal">${r === 'extreme' ? 'Ext.' : escapeHtml(formatRegimeLabel(r, true))}</th>`).join('')}
                  <th class="px-1 py-1 text-right font-normal">n</th>
                </tr>
              </thead>
              <tbody>
                ${REGIME_ORDER.map((rowId, ri) => {
                  const row = matrix[ri] ?? [];
                  const rc = counts[ri] ?? 0;
                  return `
                    <tr>
                      <td class="border-t border-[#e2e0d9] py-2 pr-1 text-left text-[#2d2e2f] dark:border-[#303a34] dark:text-[#eceee9]">${rowId === 'extreme' ? 'Ext.' : escapeHtml(formatRegimeLabel(rowId, true))}</td>
                      ${REGIME_ORDER.map((colId, ci) => {
                        const prob = row[ci] ?? 0;
                        return `<td class="border border-[#f6f5f1] px-1 py-2 text-center font-medium dark:border-[#1e2421]" style="background:${cellBg(prob)};color:${cellText(prob)};" title="${escapeHtml(formatRegimeLabel(rowId))} → ${escapeHtml(formatRegimeLabel(colId))}: ${(prob * 100).toFixed(2)}%">${(prob * 100).toFixed(1)}%</td>`;
                      }).join('')}
                      <td class="border-t border-[#e2e0d9] pl-1 text-right text-[9px] text-[#666962] dark:border-[#303a34] dark:text-[#98a096]" title="n = ${rc.toLocaleString('en-US')}">${formatCompactN(rc)}</td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>

          <div class="mt-4 border-t border-[#e2e0d9] pt-3 dark:border-[#303a34]">
            <div class="mb-2 flex items-center justify-between font-mono text-[9px] text-[#666962] dark:text-[#98a096]">
              <span>Mean dwell time (bars)</span>
              <span>■ Empirical &nbsp; ░ Implied geom.</span>
            </div>
            <div class="space-y-1.5 font-mono text-[9.5px] tabular-nums">
              ${REGIME_ORDER.map((r) => {
                const emp = tr.empiricalMeanDwellBars[r] ?? 0;
                const geo = tr.impliedGeometricDwellBars[r] ?? 0;
                return `
                  <div class="grid grid-cols-[44px_1fr_72px] items-center gap-2">
                    <span class="text-[#2d2e2f] dark:text-[#eceee9]">${r === 'extreme' ? 'Ext.' : escapeHtml(formatRegimeLabel(r, true))}</span>
                    <div class="space-y-0.5">
                      <div class="h-1.5 bg-[#425d4b] dark:bg-[#90b498]" style="width:${((emp / maxDwell) * 100).toFixed(1)}%"></div>
                      <div class="h-1 bg-[#4c5a63]/45 dark:bg-[#8ea6b5]/45" style="width:${((geo / maxDwell) * 100).toFixed(1)}%"></div>
                    </div>
                    <span class="text-right text-[#5e615a] dark:text-[#a2aaa0]">${emp.toFixed(1)} / ${geo.toFixed(1)}</span>
                  </div>
                `;
              }).join('')}
            </div>
          </div>
        </div>

        <!-- Right: OOS Forecasts (QLIKE, MZ R2, DM vs EWMA) -->
        <div class="min-w-0">
          <div class="mb-2 flex items-baseline justify-between gap-2">
            <h3 class="text-[11.5px] font-medium text-[#2d2e2f] dark:text-[#eceee9]">OOS forecasts (${tf.oosForecasts.oosYears[0]}–${tf.oosForecasts.oosYears[tf.oosForecasts.oosYears.length - 1]}, ${state.oosHorizon === 'h1' ? 'h=1' : 'h=5'})</h3>
            <span class="font-mono text-[9px] text-[#666962] dark:text-[#98a096]">n=${formatCompactN(oosBlock.n)}</span>
          </div>

          <div class="w-full">
            <table class="w-full border-collapse font-mono text-[9.5px] tabular-nums">
              <thead>
                <tr class="border-b border-[#2d2e2f]/25 text-[#666962] dark:border-[#eceee9]/20 dark:text-[#98a096]">
                  <th class="py-1 text-left font-normal">Model</th>
                  <th class="py-1 pl-1.5 text-right font-normal">QLIKE↓</th>
                  <th class="py-1 pl-1.5 text-right font-normal">MZ R²</th>
                  <th class="py-1 pl-1.5 text-right font-normal">DM t</th>
                </tr>
              </thead>
              <tbody>
                ${modelEntries
                  .map(({ id, m }) => {
                    const isWinner = id === winnerId;
                    const pct = maxQlike > minQlike ? 100 - ((m.qlike - minQlike) / (maxQlike - minQlike)) * 75 : 100;
                    const dmColor =
                      id === 'ewma_094'
                        ? ''
                        : m.dmVsEwmaT < -1.96
                          ? 'color:var(--candle-bull);'
                          : m.dmVsEwmaT > 1.96
                            ? 'color:var(--candle-bear);'
                            : '';
                    return `
                      <tr class="border-b border-[#e5e3dc] dark:border-[#2f3933] ${isWinner ? 'bg-[#425d4b]/8 dark:bg-[#90b498]/10' : ''}" title="RMSE ${m.rmse.toFixed(3)} · MAE ${m.mae.toFixed(3)} · Spearman ${m.spearman.toFixed(3)} · MZ slope ${m.mzSlope.toFixed(3)}">
                        <td class="py-1.5 pr-1 text-left text-[#2d2e2f] dark:text-[#eceee9]">
                          <div class="flex items-center gap-1">
                            <span class="${isWinner ? 'font-semibold' : ''} truncate">${escapeHtml(formatModelName(id))}</span>
                            ${isWinner ? '<span class="shrink-0 border border-[var(--candle-bull)] px-1 text-[7.5px] uppercase text-[var(--candle-bull)]">best</span>' : ''}
                          </div>
                          <div class="mt-0.5 h-1 w-full bg-[#e2e0d9] dark:bg-[#313b35]">
                            <div class="h-1 ${isWinner ? 'bg-[#425d4b] dark:bg-[#90b498]' : 'bg-[#7d847f] dark:bg-[#717b74]'}" style="width:${Math.max(12, pct).toFixed(1)}%"></div>
                          </div>
                        </td>
                        <td class="py-1.5 pl-1.5 text-right font-medium text-[#2d2e2f] dark:text-[#eceee9]">${m.qlike.toFixed(4)}</td>
                        <td class="py-1.5 pl-1.5 text-right text-[#555852] dark:text-[#b2bab0]">${m.mzR2.toFixed(3)}</td>
                        <td class="py-1.5 pl-1.5 text-right" style="${dmColor}">${id === 'ewma_094' ? 'ref.' : formatSigned(m.dmVsEwmaT, 2)}</td>
                      </tr>
                    `;
                  })
                  .join('')}
              </tbody>
            </table>
          </div>
          <p class="mt-1.5 font-mono text-[8.5px] text-[#666962] dark:text-[#98a096]">DM t &lt; 0 = lower QLIKE loss than EWMA(0.94). Hover rows for RMSE/MAE/Spearman.</p>

          <div class="mt-2.5 border-t border-[#e2e0d9] pt-2 dark:border-[#303a34]">
            <div class="mb-0.5 flex items-center justify-between font-mono text-[9px] text-[#666962] dark:text-[#98a096]">
              <span>Annual 1-step QLIKE (2020–2026)</span>
              <span class="flex items-center gap-2">
                <span style="color:${sparkKeys[0].col}">— EWMA</span>
                <span style="color:${sparkKeys[1].col}">— GARCH</span>
                <span style="color:${sparkKeys[2].col}">— GJR</span>
              </span>
            </div>
            <svg viewBox="0 0 ${sparkW} ${sparkH}" class="h-[62px] w-full text-[#2d2e2f] dark:text-[#eceee9]" role="img" aria-label="Annual QLIKE sparkline">
              <line x1="28" y1="${sparkH - 16}" x2="${sparkW - 12}" y2="${sparkH - 16}" stroke="currentColor" opacity="0.2" stroke-width="1"/>
              <text x="24" y="13" text-anchor="end" font-size="7.5" fill="currentColor" opacity="0.55">${yMaxS.toFixed(2)}</text>
              <text x="24" y="${sparkH - 16}" text-anchor="end" font-size="7.5" fill="currentColor" opacity="0.55">${yMinS.toFixed(2)}</text>
              ${sparkPaths}
              ${sparkYears}
            </svg>
          </div>
        </div>
      </div>
    `;
  };

  /* -----------------------------------------------------------------------
     Structured Panel: Costs & Applications (Move/Cost, Vol Target, Dir.)
     ----------------------------------------------------------------------- */
  const renderCostsPanel = () => {
    if (!costsPanel) return;
    const asset = getAsset();
    const tf = getTfData();
    const isDark = document.documentElement.classList.contains('dark');
    const cInk = isDark ? '#eceee9' : '#2d2e2f';
    const cMuted = isDark ? '#9ea69c' : '#63665f';
    const cBull = isDark ? '#90b498' : '#3f634c';
    const cBear = isDark ? '#cf8272' : '#a45141';
    const cSlate = isDark ? '#8ea6b5' : '#4c5a63';
    const cAmber = isDark ? '#d4b483' : '#8a6d2f';
    const cGrid = isDark ? 'rgba(236,238,233,0.1)' : 'rgba(45,46,47,0.1)';

    if (state.costsSubView === 'mtc') {
      const deciles = tf.moveToCost.spreadByDecile;
      const d10Ratio = deciles[deciles.length - 1]?.spreadInflationVsD1 ?? 1;
      const maxP90 = Math.max(0.5, ...deciles.map((d) => d.p90SpreadBps));
      const dSvgW = 460;
      const dSvgH = 152;
      const dPadL = 38;
      const dPadB = 22;
      const dPlotW = dSvgW - dPadL - 12;
      const dPlotH = dSvgH - 18 - dPadB;
      const dStep = dPlotW / Math.max(1, deciles.length);

      const dBars = deciles
        .map((d, i) => {
          const cx = dPadL + (i + 0.5) * dStep;
          const bw = dStep * 0.56;
          const hMed = (d.medianSpreadBps / maxP90) * dPlotH;
          const yMed = 18 + dPlotH - hMed;
          const yP90 = 18 + dPlotH - (d.p90SpreadBps / maxP90) * dPlotH;
          const col = i === 0 ? cSlate : i === deciles.length - 1 ? cBear : cBull;
          return `
            <g>
              <line x1="${cx}" y1="${yMed}" x2="${cx}" y2="${yP90}" stroke="${cMuted}" stroke-width="1"/>
              <line x1="${cx - 4}" y1="${yP90}" x2="${cx + 4}" y2="${yP90}" stroke="${cMuted}" stroke-width="1.2"/>
              <rect x="${cx - bw / 2}" y="${yMed}" width="${bw}" height="${Math.max(1, hMed)}" fill="${col}" opacity="0.88">
                <title>${d.decile}: median ${d.medianSpreadBps.toFixed(3)} bps · P90 ${d.p90SpreadBps.toFixed(3)} bps · all-in ${d.medianAllInCostBps.toFixed(3)} bps (${d.spreadInflationVsD1.toFixed(2)}× D1)</title>
              </rect>
              <text x="${cx}" y="${dSvgH - 6}" text-anchor="middle" font-size="8.5" fill="${cMuted}">${d.decile}</text>
            </g>
          `;
        })
        .join('');

      const rows =
        state.mtcBreakdown === 'regime'
          ? tf.moveToCost.byHorizonRegime[state.mtcHorizon] ?? []
          : tf.moveToCost.byHorizonDecile[state.mtcHorizon] ?? [];
      const activeRows = rows.filter((r) => r.n > 0 && typeof r.moveToCostMean === 'number');

      let mtcContent = '';
      if (!activeRows.length) {
        mtcContent = `
          <div class="border border-dashed border-[#c7c4bb] bg-[#efede6]/60 px-4 py-7 text-center font-mono text-[10.5px] dark:border-[#3f4c45] dark:bg-[#252d29]/60">
            <p class="font-medium text-[#2d2e2f] dark:text-[#eceee9]">No contiguous samples for ${escapeHtml(formatAssetLabel(asset))} ${state.tf} at h = +${escapeHtml(state.mtcHorizon)} bars</p>
            <p class="mx-auto mt-1.5 max-w-md text-[10px] leading-relaxed text-[#63665f] dark:text-[#9ea69c]">
              The daily 1-hour maintenance pause interrupts strict bar-to-bar contiguity across 24h and 48h windows. Choose a shorter horizon (+1, +4, +8) above to inspect observed Move/Cost ratios.
            </p>
          </div>
        `;
      } else {
        const maxMtc = Math.max(2, ...activeRows.map((r) => r.moveToCostMean ?? 0));
        mtcContent = `
          <div class="space-y-2 font-mono text-[10px] tabular-nums">
            ${activeRows
              .map((r) => {
                const label = r.regime ? formatRegimeLabel(r.regime) : r.decile ?? '—';
                const mtc = r.moveToCostMean ?? 0;
                const be = r.breakevenHitRate !== undefined ? `${(r.breakevenHitRate * 100).toFixed(1)}%` : '—';
                const pct = (mtc / maxMtc) * 100;
                const barCol = mtc < 2 ? cBear : mtc < 6 ? cAmber : cBull;
                return `
                  <div class="grid grid-cols-[96px_1fr_140px] items-center gap-2.5 sm:grid-cols-[110px_1fr_165px]">
                    <span class="truncate text-[#2d2e2f] dark:text-[#eceee9]">${escapeHtml(label)}</span>
                    <div class="h-3.5 bg-[#e5e3dc] dark:bg-[#2f3933]">
                      <div class="h-3.5" style="width:${Math.max(2, pct).toFixed(1)}%;background:${barCol};"></div>
                    </div>
                    <span class="text-right text-[#4d504a] dark:text-[#c0c8be]">${mtc.toFixed(2)}× &middot; BE ${be}</span>
                  </div>
                `;
              })
              .join('')}
          </div>
        `;
      }

      costsPanel.innerHTML = `
        <div class="space-y-5">
          <div>
            <div class="mb-2 flex flex-wrap items-baseline justify-between gap-2">
              <h3 class="text-[12px] font-medium text-[#2d2e2f] dark:text-[#eceee9]">Observed spread by volatility decile (D1–D10, median bar &amp; P90 whisker)</h3>
              <span class="font-mono text-[10px] font-medium" style="color:${d10Ratio < 1 ? cAmber : cBear};">D10 / D1 = ${d10Ratio.toFixed(2)}&times;</span>
            </div>
            <svg viewBox="0 0 ${dSvgW} ${dSvgH}" class="h-[155px] w-full" role="img" aria-label="Observed spread by volatility decile">
              <line x1="${dPadL}" y1="18" x2="${dSvgW - 12}" y2="18" stroke="${cGrid}" stroke-width="1"/>
              <line x1="${dPadL}" y1="${18 + dPlotH / 2}" x2="${dSvgW - 12}" y2="${18 + dPlotH / 2}" stroke="${cGrid}" stroke-width="1"/>
              <line x1="${dPadL}" y1="${18 + dPlotH}" x2="${dSvgW - 12}" y2="${18 + dPlotH}" stroke="${cMuted}" stroke-opacity="0.4" stroke-width="1"/>
              <text x="${dPadL - 5}" y="22" text-anchor="end" font-size="8" fill="${cMuted}">${maxP90.toFixed(2)}</text>
              <text x="${dPadL - 5}" y="${22 + dPlotH / 2}" text-anchor="end" font-size="8" fill="${cMuted}">${(maxP90 / 2).toFixed(2)}</text>
              <text x="${dPadL - 5}" y="${18 + dPlotH}" text-anchor="end" font-size="8" fill="${cMuted}">0</text>
              ${dBars}
            </svg>
            ${
              d10Ratio < 1
                ? `<p class="mt-1 font-mono text-[9.5px] text-[#8a6d2f] dark:text-[#d4b483]">Note: D10/D1 &lt; 1 on ${escapeHtml(formatAssetLabel(asset))} ${state.tf} because low-volatility decile D1 falls in thin Asian / rollover hours with wider observed spreads.</p>`
                : ''
            }
          </div>

          <div class="border-t border-[#e2e0d9] pt-4 dark:border-[#303a34]">
            <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 class="text-[12px] font-medium text-[#2d2e2f] dark:text-[#eceee9]">Move-to-cost ratio (mean |move| / all-in cost) at h = +${escapeHtml(state.mtcHorizon)} ${state.mtcHorizon === '1' ? 'bar' : 'bars'}</h3>
              <div class="flex items-center gap-1 font-mono text-[9.5px]">
                <button type="button" data-mtc-bk="regime" class="${pillBtnCls(state.mtcBreakdown === 'regime')}">By regime</button>
                <button type="button" data-mtc-bk="decile" class="${pillBtnCls(state.mtcBreakdown === 'decile')}">By decile</button>
              </div>
            </div>
            ${mtcContent}
            <p class="mt-2 font-mono text-[9px] text-[#666962] dark:text-[#98a096]">BE = minimum directional hit rate needed to break even after real spread + commission + slippage.</p>
          </div>
        </div>
      `;

      costsPanel.querySelectorAll<HTMLButtonElement>('[data-mtc-bk]').forEach((b) => {
        b.addEventListener('click', () => {
          state.mtcBreakdown = b.dataset.mtcBk as MtcBreakdownMode;
          renderCostsPanel();
        });
      });
      return;
    }

    if (state.costsSubView === 'vt') {
      const vt = tf.applications.volatilityTargeting;
      const rows = VT_ORDER.map((id) => ({ id, m: vt.strategies[id] }));
      const shMin = Math.min(-0.5, ...rows.flatMap((r) => [r.m.sharpe, r.m.stress15xSharpe]));
      const shMax = Math.max(0.5, ...rows.flatMap((r) => [r.m.sharpe, r.m.stress15xSharpe]));
      const shSpan = shMax - shMin;
      const ddMax = Math.max(20, ...rows.map((r) => r.m.maxDrawdownPct));

      const sW = 240;
      const sH = 128;
      const sPadL = 32;
      const sPlotH = sH - 36;
      const ySh = (v: number) => 14 + ((shMax - v) / shSpan) * sPlotH;
      const yShZero = ySh(0);
      const step = (sW - sPadL - 10) / rows.length;

      const shBars = rows
        .map(({ id, m }, i) => {
          const cx = sPadL + (i + 0.5) * step;
          const bw = step * 0.32;
          const y1 = ySh(m.sharpe);
          const y2 = ySh(m.stress15xSharpe);
          const lbl = id === 'fixed_1x' ? '1×' : id === 'inv_atr20' ? 'ATR' : id === 'inv_ewma' ? 'EWMA' : 'GARCH';
          return `
            <rect x="${cx - bw - 1}" y="${Math.min(yShZero, y1)}" width="${bw}" height="${Math.max(1.5, Math.abs(yShZero - y1))}" fill="${m.sharpe >= 0 ? cBull : cBear}"/>
            <rect x="${cx + 1}" y="${Math.min(yShZero, y2)}" width="${bw}" height="${Math.max(1.5, Math.abs(yShZero - y2))}" fill="${cAmber}" opacity="0.75"/>
            <text x="${cx}" y="${sH - 6}" text-anchor="middle" font-size="8" fill="${cMuted}">${lbl}</text>
          `;
        })
        .join('');

      const ddBars = rows
        .map(({ id, m }, i) => {
          const cx = sPadL + (i + 0.5) * step;
          const bw = step * 0.54;
          const h = (m.maxDrawdownPct / ddMax) * sPlotH;
          const lbl = id === 'fixed_1x' ? '1×' : id === 'inv_atr20' ? 'ATR' : id === 'inv_ewma' ? 'EWMA' : 'GARCH';
          const col = id === 'inv_garch11' ? cSlate : id === 'fixed_1x' ? cMuted : cBull;
          return `
            <rect x="${cx - bw / 2}" y="${14 + sPlotH - h}" width="${bw}" height="${Math.max(1.5, h)}" fill="${col}" opacity="${id === 'fixed_1x' ? '0.55' : '0.88'}"/>
            <text x="${cx}" y="${10 + sPlotH - h}" text-anchor="middle" font-size="7.5" fill="${cInk}">${m.maxDrawdownPct.toFixed(0)}%</text>
            <text x="${cx}" y="${sH - 6}" text-anchor="middle" font-size="8" fill="${cMuted}">${lbl}</text>
          `;
        })
        .join('');

      costsPanel.innerHTML = `
        <div class="space-y-4">
          <div class="grid gap-4 sm:grid-cols-2">
            <div>
              <div class="mb-1 flex items-center justify-between font-mono text-[9.5px] text-[#666962] dark:text-[#98a096]">
                <span class="font-medium text-[#2d2e2f] dark:text-[#eceee9]">Sharpe (base vs 1.5× cost)</span>
                <span>■ Base · <span style="color:${cAmber}">■ 1.5×</span></span>
              </div>
              <svg viewBox="0 0 ${sW} ${sH}" class="h-[130px] w-full" role="img" aria-label="Volatility targeting Sharpe comparison">
                <line x1="${sPadL}" y1="${yShZero}" x2="${sW - 8}" y2="${yShZero}" stroke="${cMuted}" stroke-opacity="0.55" stroke-width="1"/>
                <text x="${sPadL - 4}" y="17" text-anchor="end" font-size="7.5" fill="${cMuted}">${shMax.toFixed(1)}</text>
                ${yShZero > 28 && yShZero < sPlotH + 2 ? `<text x="${sPadL - 4}" y="${yShZero + 3}" text-anchor="end" font-size="7.5" fill="${cMuted}">0</text>` : ''}
                <text x="${sPadL - 4}" y="${14 + sPlotH}" text-anchor="end" font-size="7.5" fill="${cMuted}">${shMin.toFixed(1)}</text>
                ${shBars}
              </svg>
            </div>
            <div>
              <div class="mb-1 flex items-center justify-between font-mono text-[9.5px] text-[#666962] dark:text-[#98a096]">
                <span class="font-medium text-[#2d2e2f] dark:text-[#eceee9]">Max drawdown (%)</span>
                <span>leverage [${vt.leverageBounds.join('–')}×]</span>
              </div>
              <svg viewBox="0 0 ${sW} ${sH}" class="h-[130px] w-full" role="img" aria-label="Volatility targeting MaxDD comparison">
                <line x1="${sPadL}" y1="${14 + sPlotH}" x2="${sW - 8}" y2="${14 + sPlotH}" stroke="${cMuted}" stroke-opacity="0.55" stroke-width="1"/>
                <text x="${sPadL - 4}" y="18" text-anchor="end" font-size="7.5" fill="${cMuted}">${ddMax.toFixed(0)}%</text>
                <text x="${sPadL - 4}" y="${14 + sPlotH}" text-anchor="end" font-size="7.5" fill="${cMuted}">0%</text>
                ${ddBars}
              </svg>
            </div>
          </div>

          <div class="overflow-x-auto border-t border-[#e2e0d9] pt-3 dark:border-[#303a34]">
            <table class="w-full border-collapse font-mono text-[9.5px] tabular-nums">
              <thead>
                <tr class="border-b border-[#2d2e2f]/25 text-[#666962] dark:border-[#eceee9]/20 dark:text-[#98a096]">
                  <th class="py-1.5 text-left font-normal">Strategy</th>
                  <th class="py-1.5 text-right font-normal">Ann Ret</th>
                  <th class="py-1.5 text-right font-normal">Sharpe</th>
                  <th class="py-1.5 text-right font-normal">1.5× Sh</th>
                  <th class="py-1.5 text-right font-normal">MaxDD</th>
                  <th class="py-1.5 text-right font-normal">Kurt.</th>
                  <th class="py-1.5 text-right font-normal">Cost bp/yr</th>
                  <th class="py-1.5 text-right font-normal">Turn.</th>
                </tr>
              </thead>
              <tbody>
                ${rows
                  .map(({ id, m }) => `
                    <tr class="border-b border-[#e5e3dc] dark:border-[#2f3933] ${id === 'inv_garch11' ? 'bg-[#425d4b]/8 dark:bg-[#90b498]/10' : ''}">
                      <td class="py-2 pr-2 text-left font-medium text-[#2d2e2f] dark:text-[#eceee9]">${escapeHtml(formatStrategyName(id))}</td>
                      <td class="py-2 pl-2 text-right">${m.annReturnPct > 0 ? '+' : ''}${m.annReturnPct.toFixed(1)}%</td>
                      <td class="py-2 pl-2 text-right font-medium" style="color:${m.sharpe >= 0 ? cBull : cBear}">${m.sharpe.toFixed(3)}</td>
                      <td class="py-2 pl-2 text-right">${m.stress15xSharpe.toFixed(3)}</td>
                      <td class="py-2 pl-2 text-right">${m.maxDrawdownPct.toFixed(2)}%</td>
                      <td class="py-2 pl-2 text-right">${m.excessKurtosis.toFixed(1)}</td>
                      <td class="py-2 pl-2 text-right">${m.annCostBps.toFixed(1)}</td>
                      <td class="py-2 pl-2 text-right text-[#666962] dark:text-[#98a096]">${m.annTurnover.toFixed(1)}×</td>
                    </tr>
                  `)
                  .join('')}
              </tbody>
            </table>
          </div>
          <p class="font-mono text-[9px] text-[#666962] dark:text-[#98a096]">OOS bars: ${vt.nOosBars.toLocaleString('en-US')} · rebalance band: ${(vt.rebalanceBand * 100).toFixed(0)}% · cost stress: ${vt.costStressMultiplier}×</p>
        </div>
      `;
      return;
    }

    // Directional post-shock table
    const cd = tf.applications.conditionalDirectional;
    const renderDirRows = (list: GarchConditionalCell[], highlight = false) =>
      list
        .map((r) => `
          <tr class="border-b border-[#e5e3dc] dark:border-[#2f3933] ${highlight ? 'bg-[#8a6d2f]/10 dark:bg-[#d4b483]/10' : ''}">
            <td class="py-1.5 pr-2 text-left">${escapeHtml(formatShockLabel(r.shock))}</td>
            <td class="py-1.5 px-1.5 text-left text-[#5c5f59] dark:text-[#a2aaa0]">${escapeHtml(formatRegimeLabel(r.regime))}</td>
            <td class="py-1.5 px-1.5 text-left">${r.mode === 'continuation' ? 'Cont.' : 'Rev.'}</td>
            <td class="py-1.5 px-1.5 text-right">+${r.horizon}</td>
            <td class="py-1.5 px-1.5 text-right">${r.n.toLocaleString('en-US')}</td>
            <td class="py-1.5 px-1.5 text-right">${r.grossMeanBps > 0 ? '+' : ''}${r.grossMeanBps.toFixed(2)}</td>
            <td class="py-1.5 px-1.5 text-right" style="color:${r.netMeanBps > 0 ? cBull : cBear}">${r.netMeanBps > 0 ? '+' : ''}${r.netMeanBps.toFixed(2)}</td>
            <td class="py-1.5 px-1.5 text-right font-medium">${r.tStatNet > 0 ? '+' : ''}${r.tStatNet.toFixed(2)}</td>
            <td class="py-1.5 pl-1.5 text-right text-[#666962] dark:text-[#98a096]">${r.positiveNetYears}/${r.activeYears}</td>
          </tr>
        `)
        .join('');

    costsPanel.innerHTML = `
      <div class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2 border border-[#d6d3cb] bg-[#efede6] px-3 py-2.5 font-mono text-[10px] dark:border-[#39453e] dark:bg-[#252d29]">
          <span class="text-[#2d2e2f] dark:text-[#eceee9]">
            <strong>${cd.bonferroniSurvivors} / ${cd.testedCells}</strong> Bonferroni survivors (|t| &ge; ${cd.bonferroniTThreshold.toFixed(1)})
            ${cd.verifiedNetCells > 0 ? `<span class="ml-2 text-[#8a6d2f] dark:text-[#d4b483]">(${cd.verifiedNetCells} unadjusted t&ge;2 only)</span>` : ''}
          </span>
          <span class="text-[#666962] dark:text-[#98a096]">Global: 0 / 1,238</span>
        </div>

        ${
          cd.allVerified.length > 0
            ? `<div class="border border-[#8a6d2f]/50 bg-[#8a6d2f]/8 px-3 py-2 font-mono text-[9.5px] text-[#6d5420] dark:border-[#d4b483]/45 dark:bg-[#d4b483]/10 dark:text-[#e3c89c]">
                Unadjusted candidate (fails Bonferroni |t| &ge; ${cd.bonferroniTThreshold.toFixed(1)}): ${escapeHtml(formatShockLabel(cd.allVerified[0].shock))} &middot; ${escapeHtml(formatRegimeLabel(cd.allVerified[0].regime))} &middot; ${escapeHtml(cd.allVerified[0].mode)} (+${cd.allVerified[0].horizon}b, net +${cd.allVerified[0].netMeanBps.toFixed(2)} bps, t=${cd.allVerified[0].tStatNet.toFixed(2)}, ${cd.allVerified[0].positiveNetYears}/${cd.allVerified[0].activeYears} yrs).
              </div>`
            : ''
        }

        <div class="overflow-x-auto">
          <table class="w-full border-collapse font-mono text-[9.5px] tabular-nums">
            <thead>
              <tr class="border-b border-[#2d2e2f]/25 text-[#666962] dark:border-[#eceee9]/20 dark:text-[#98a096]">
                <th class="py-1.5 text-left font-normal">Shock</th>
                <th class="py-1.5 px-1.5 text-left font-normal">Regime</th>
                <th class="py-1.5 px-1.5 text-left font-normal">Mode</th>
                <th class="py-1.5 px-1.5 text-right font-normal">h</th>
                <th class="py-1.5 px-1.5 text-right font-normal">n</th>
                <th class="py-1.5 px-1.5 text-right font-normal">Gross</th>
                <th class="py-1.5 px-1.5 text-right font-normal">Net</th>
                <th class="py-1.5 px-1.5 text-right font-normal">t(net)</th>
                <th class="py-1.5 pl-1.5 text-right font-normal">Yrs+</th>
              </tr>
            </thead>
            <tbody>
              ${renderDirRows(cd.allVerified, true)}
              ${renderDirRows(cd.topByTNet.filter((x) => !cd.allVerified.some((v) => v.shock === x.shock && v.horizon === x.horizon && v.regime === x.regime && v.mode === x.mode)).slice(0, 7))}
              ${cd.bottomByTNet.slice(0, 3).length ? `<tr><td colspan="9" class="pt-2 pb-1 text-[8.5px] uppercase tracking-[0.06em] text-[#666962] dark:text-[#98a096]">Worst cells by t(net)</td></tr>` : ''}
              ${renderDirRows(cd.bottomByTNet.slice(0, 3))}
            </tbody>
          </table>
        </div>
        <p class="font-mono text-[9px] text-[#666962] dark:text-[#98a096]">Returns in bps after causal O<sub>t+1</sub> entry, observed 1m spread, and canonical commission/slippage.</p>
      </div>
    `;
  };

  const renderEmptyEpisodesPanel = () => {
    if (!emptyPanel) return;
    const asset = getAsset();
    emptyPanel.innerHTML = `
      <div class="max-w-md border border-dashed border-[#c7c4bb] bg-[#efede6]/70 p-6 text-center dark:border-[#3e4c45] dark:bg-[#252d29]/70">
        <p class="font-mono text-[10px] uppercase tracking-[0.08em] text-[#8a6d2f] dark:text-[#d4b483]">Strict contiguity gap</p>
        <h3 class="mt-2 text-[14px] font-medium text-[#2d2e2f] dark:text-[#eceee9]">
          No 41-bar contiguous episode in ${escapeHtml(formatAssetLabel(asset))} ${state.tf}
        </h3>
        <p class="mt-2 text-[12px] leading-[1.6] text-[#5c5f59] dark:text-[#a6afa4]">
          The daily 1-hour maintenance pause interrupts strict bar-to-bar contiguity across 41 consecutive hourly candles (&minus;10 to +30), so zero shock windows were exported without stitching across a market close.
        </p>
        <div class="mt-4 flex flex-wrap justify-center gap-2 font-mono text-[10px]">
          <button type="button" data-jump-tf="4h" class="${pillBtnCls(false)}">Inspect 4h episodes</button>
          <button type="button" data-jump-tf="1d" class="${pillBtnCls(false)}">Inspect 1d episodes</button>
        </div>
      </div>
    `;
    emptyPanel.querySelectorAll<HTMLButtonElement>('[data-jump-tf]').forEach((b) => {
      b.addEventListener('click', () => {
        const next = b.dataset.jumpTf as GarchTimeframeId;
        if (GARCH_TIMEFRAMES.includes(next)) {
          state.tf = next;
          updateAll();
        }
      });
    });
  };

  const renderActiveView = () => {
    hideTooltip();
    const tf = getTfData();
    const showRegimes = state.view === 'regimes';
    const showCosts = state.view === 'costs';
    const showEmptyEp = state.view === 'episodes' && tf.episodes.length === 0;
    const showCanvas = !showRegimes && !showCosts && !showEmptyEp;

    canvasWrap?.classList.toggle('hidden', !showCanvas);
    regimesPanel?.classList.toggle('hidden', !showRegimes);
    costsPanel?.classList.toggle('hidden', !showCosts);
    emptyPanel?.classList.toggle('hidden', !showEmptyEp);
    emptyPanel?.classList.toggle('flex', showEmptyEp);

    if (showCanvas) {
      resizeCanvas();
      drawCanvasView();
    } else if (showRegimes) {
      renderRegimesPanel();
    } else if (showCosts) {
      renderCostsPanel();
    } else if (showEmptyEp) {
      renderEmptyEpisodesPanel();
    }
  };

  const updateAll = () => {
    ensureValidSubState();
    syncRailAndTelemetry();
    renderSubBar();
    renderActiveView();
  };

  // Bind listeners with clean teardown
  const cleanups: Array<() => void> = [];

  tabBtns.forEach((btn) => {
    const fn = () => {
      state.view = (btn.dataset.garchView as GarchLabView) || 'acf';
      updateAll();
    };
    btn.addEventListener('click', fn);
    cleanups.push(() => btn.removeEventListener('click', fn));
  });

  assetBtns.forEach((btn) => {
    const fn = () => {
      state.assetIndex = Number(btn.dataset.garchAssetIdx) || 0;
      updateAll();
    };
    btn.addEventListener('click', fn);
    cleanups.push(() => btn.removeEventListener('click', fn));
  });

  tfBtns.forEach((btn) => {
    const fn = () => {
      const next = btn.dataset.garchTf as GarchTimeframeId;
      if (GARCH_TIMEFRAMES.includes(next)) {
        state.tf = next;
        updateAll();
      }
    };
    btn.addEventListener('click', fn);
    cleanups.push(() => btn.removeEventListener('click', fn));
  });

  const onMove = (e: PointerEvent) => {
    if (!canvasWrap) return;
    const rect = canvasWrap.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const hit = hitZones.find((z) => x >= z.x && x <= z.x + z.w && y >= z.y && y <= z.y + z.h);
    if (hit) showTooltip(e.clientX, e.clientY, hit.html);
    else hideTooltip();
  };
  const onLeave = () => hideTooltip();
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerleave', onLeave);
  cleanups.push(() => {
    canvas.removeEventListener('pointermove', onMove);
    canvas.removeEventListener('pointerleave', onLeave);
  });

  const onResize = () => {
    if (canvasWrap && !canvasWrap.classList.contains('hidden')) {
      resizeCanvas();
      drawCanvasView();
    }
  };
  window.addEventListener('resize', onResize, { passive: true });
  cleanups.push(() => window.removeEventListener('resize', onResize));

  // Theme change observer to redraw canvas & SVG colors cleanly
  const themeObserver = new MutationObserver(() => {
    renderActiveView();
  });
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  cleanups.push(() => themeObserver.disconnect());

  updateAll();

  cleanupFn = () => {
    cleanups.forEach((fn) => fn());
  };
}

initGarchLab();
document.addEventListener('astro:page-load', initGarchLab);
document.addEventListener('astro:before-swap', () => {
  if (cleanupFn) {
    cleanupFn();
    cleanupFn = null;
  }
});
