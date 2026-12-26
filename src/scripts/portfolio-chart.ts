import {
  buildRebasedCurve,
  computeMonthlyMetrics,
  formatProfitFactor,
  formatSignedPct,
  slicePortfolioSeries,
  type PortfolioRange,
} from '@/lib/portfolio-metrics';
import type { PortfolioSeriesPoint } from '@/lib/studies/types';

interface ChartPayload {
  series: PortfolioSeriesPoint[];
  benchmarkTicker: string;
  annualizationFactor: number;
  riskFreeRatePct: number;
  defaultRange: PortfolioRange;
}

const RANGE_LABELS: Record<PortfolioRange, string> = {
  '1y': '1Y',
  '3y': '3Y',
  all: 'All',
};

let portCleanups: Array<() => void> = [];

function normalizeZero(val: number, threshold = 0.005): number {
  return Math.abs(val) < threshold ? 0 : val;
}

function initSingleChart(chartRoot: HTMLElement): () => void {
  const canvas = chartRoot.querySelector<HTMLCanvasElement>('[data-portfolio-canvas]');
  const dataEl = chartRoot.querySelector<HTMLScriptElement>('[data-portfolio-curve-data]');
  const tooltip = chartRoot.querySelector<HTMLElement>('[data-portfolio-tooltip]');
  const scope = chartRoot.closest<HTMLElement>('[data-portfolio-scope]') ?? chartRoot;

  if (!canvas || !dataEl) return () => {};
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};

  let payload: ChartPayload;
  try {
    payload = JSON.parse(dataEl.textContent || '{}');
  } catch {
    return () => {};
  }

  const fullSeries = Array.isArray(payload.series) ? payload.series : [];
  if (!fullSeries.length) return () => {};

  const benchmarkTicker = payload.benchmarkTicker || 'Benchmark';
  const annualizationFactor = payload.annualizationFactor || 12;
  const riskFreeRatePct = payload.riskFreeRatePct ?? 0;

  let activeRange: PortfolioRange =
    payload.defaultRange === '1y' || payload.defaultRange === '3y' || payload.defaultRange === 'all'
      ? payload.defaultRange
      : 'all';
  let hoverIdx: number | null = null;
  let width = 0;
  let height = 0;

  const rangeBtns = Array.from(chartRoot.querySelectorAll<HTMLButtonElement>('[data-port-range]'));

  const updateKpis = () => {
    const rawSlice = slicePortfolioSeries(fullSeries, activeRange);
    const port = computeMonthlyMetrics(rawSlice, 'portfolio', annualizationFactor, riskFreeRatePct);
    const bench = computeMonthlyMetrics(rawSlice, 'benchmark', annualizationFactor, riskFreeRatePct);

    const setText = (selector: string, value: string) => {
      scope.querySelectorAll<HTMLElement>(selector).forEach((el) => {
        el.textContent = value;
      });
    };

    const ddVal = normalizeZero(port.maxDrawdownPct);
    const bmDdVal = normalizeZero(bench.maxDrawdownPct);

    setText('[data-kpi="cumulativeReturn"]', formatSignedPct(port.cumulativeReturnPct, 2));
    setText('[data-kpi="maxDrawdown"]', `${ddVal.toFixed(2)}%`);
    setText(
      '[data-kpi="sharpe"]',
      port.sharpeAnnualized !== null ? port.sharpeAnnualized.toFixed(2) : '—'
    );
    setText(
      '[data-kpi="annualVol"]',
      port.annualVolatilityPct !== null ? `${port.annualVolatilityPct.toFixed(2)}%` : '—'
    );
    setText('[data-kpi="profitFactor"]', formatProfitFactor(port.profitFactor));
    setText('[data-kpi="positiveMonths"]', `${port.positiveMonthsPct.toFixed(1)}%`);

    setText('[data-kpi-bench="cumulativeReturn"]', `BM ${formatSignedPct(bench.cumulativeReturnPct, 2)}`);
    setText('[data-kpi-bench="maxDrawdown"]', `BM ${bmDdVal.toFixed(2)}%`);
    setText(
      '[data-kpi-bench="sharpe"]',
      `BM ${bench.sharpeAnnualized !== null ? bench.sharpeAnnualized.toFixed(2) : '—'}`
    );
    setText(
      '[data-kpi-bench="annualVol"]',
      `BM ${bench.annualVolatilityPct !== null ? `${bench.annualVolatilityPct.toFixed(2)}%` : '—'}`
    );
    setText('[data-kpi-bench="profitFactor"]', `BM ${formatProfitFactor(bench.profitFactor)}`);
    setText('[data-kpi-bench="positiveMonths"]', `BM ${bench.positiveMonthsPct.toFixed(1)}%`);

    setText(
      '[data-port-window]',
      `${port.startMonth} → ${port.endMonth} · ${port.months} mo`
    );
    setText('[data-port-range-label]', RANGE_LABELS[activeRange]);
  };

  const getPoints = () => buildRebasedCurve(slicePortfolioSeries(fullSeries, activeRange));

  const draw = () => {
    const pts = getPoints();
    if (!pts.length || width <= 0 || height <= 0) return;

    const isDark = document.documentElement.classList.contains('dark');
    const ink = isDark ? '#efefeb' : '#343436';
    const muted = isDark ? '#a1a89f' : '#66666a';
    const grid = isDark ? 'rgba(239, 239, 235, 0.08)' : 'rgba(66, 66, 68, 0.09)';
    const accent = isDark ? '#90b498' : '#425d4b';
    const ddFill = isDark ? 'rgba(207, 130, 114, 0.22)' : 'rgba(164, 81, 65, 0.16)';
    const ddStroke = isDark ? '#cf8272' : '#a45141';

    ctx.clearRect(0, 0, width, height);

    const padL = 50;
    const padR = 24;
    const padT = 26;
    const eqBottom = height * 0.72;
    const ddTop = height * 0.79;
    const ddBottom = height - 30;
    const plotW = width - padL - padR;

    const rawMin = Math.min(...pts.map((p) => Math.min(p.portfolio, p.benchmark)));
    const rawMax = Math.max(...pts.map((p) => Math.max(p.portfolio, p.benchmark)));
    const padY = Math.max(0.8, (rawMax - rawMin) * 0.08);
    const minVal = rawMin - padY;
    const maxVal = rawMax + padY;
    const span = Math.max(1, maxVal - minVal);
    const xFor = (i: number) => padL + (i / Math.max(1, pts.length - 1)) * plotW;
    const yEq = (v: number) => eqBottom - ((v - minVal) / span) * (eqBottom - padT);

    // Subtle horizontal gridlines on equity panel
    ctx.strokeStyle = grid;
    ctx.lineWidth = 1;
    for (let g = 0; g <= 3; g++) {
      const val = minVal + (span * g) / 3;
      const y = Math.round(yEq(val)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(width - padR, y);
      ctx.stroke();

      ctx.fillStyle = muted;
      ctx.font = '10px "IBM Plex Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillText(val.toFixed(1), padL - 8, y + 3);
    }

    // Benchmark dashed line
    ctx.strokeStyle = muted;
    ctx.lineWidth = 1.15;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    pts.forEach((p, i) => {
      if (i === 0) ctx.moveTo(xFor(i), yEq(p.benchmark));
      else ctx.lineTo(xFor(i), yEq(p.benchmark));
    });
    ctx.stroke();
    ctx.setLineDash([]);

    // Portfolio line
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    ctx.beginPath();
    pts.forEach((p, i) => {
      if (i === 0) ctx.moveTo(xFor(i), yEq(p.portfolio));
      else ctx.lineTo(xFor(i), yEq(p.portfolio));
    });
    ctx.stroke();

    // Subtle monthly close markers on 1Y (few enough points to stay crisp)
    if (pts.length <= 16) {
      ctx.fillStyle = accent;
      pts.forEach((p, i) => {
        ctx.fillRect(xFor(i) - 2, yEq(p.portfolio) - 2, 4, 4);
      });
    }

    // Drawdown sub-panel
    const minDd = Math.min(-1, ...pts.map((p) => p.drawdownPct));
    const yDd = (d: number) => ddTop + (d / minDd) * (ddBottom - ddTop);

    ctx.strokeStyle = grid;
    ctx.beginPath();
    ctx.moveTo(padL, ddTop);
    ctx.lineTo(width - padR, ddTop);
    ctx.stroke();

    ctx.fillStyle = ddFill;
    ctx.strokeStyle = ddStroke;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(xFor(0), ddTop);
    pts.forEach((p, i) => ctx.lineTo(xFor(i), yDd(p.drawdownPct)));
    ctx.lineTo(xFor(pts.length - 1), ddTop);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = muted;
    ctx.font = '9.5px "IBM Plex Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText('Drawdown', padL, ddTop - 4);
    ctx.textAlign = 'right';
    ctx.fillText(`${minDd.toFixed(1)}%`, padL - 8, ddBottom);

    // Month ticks
    ctx.fillStyle = muted;
    ctx.textAlign = 'left';
    ctx.fillText(pts[0].month, padL, height - 10);
    if (pts.length >= 6 && width >= 460) {
      const midIdx = Math.floor((pts.length - 1) / 2);
      ctx.textAlign = 'center';
      ctx.fillText(pts[midIdx].month, xFor(midIdx), height - 10);
    }
    ctx.textAlign = 'right';
    ctx.fillText(pts[pts.length - 1].month, width - padR, height - 10);

    // Hover crosshair
    if (hoverIdx !== null && pts[hoverIdx]) {
      const p = pts[hoverIdx];
      const hx = xFor(hoverIdx);
      ctx.strokeStyle = ink;
      ctx.lineWidth = 0.8;
      ctx.globalAlpha = 0.35;
      ctx.beginPath();
      ctx.moveTo(hx, padT);
      ctx.lineTo(hx, ddBottom);
      ctx.stroke();
      ctx.globalAlpha = 1;

      ctx.fillStyle = muted;
      ctx.fillRect(hx - 2.5, yEq(p.benchmark) - 2.5, 5, 5);
      ctx.fillStyle = accent;
      ctx.fillRect(hx - 3, yEq(p.portfolio) - 3, 6, 6);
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

  const onMove = (e: PointerEvent) => {
    const pts = getPoints();
    const rect = canvas.getBoundingClientRect();
    const padL = 50;
    const padR = 24;
    const mx = e.clientX - rect.left;
    const ratio = (mx - padL) / Math.max(1, width - padL - padR);
    if (ratio >= 0 && ratio <= 1) {
      hoverIdx = Math.round(ratio * (pts.length - 1));
      const p = pts[hoverIdx];
      if (tooltip && p) {
        const momPort =
          p.portfolioMomPct !== null ? ` (${formatSignedPct(p.portfolioMomPct, 2)})` : '';
        const momBench =
          p.benchmarkMomPct !== null ? ` (${formatSignedPct(p.benchmarkMomPct, 2)})` : '';
        const dd = normalizeZero(p.drawdownPct);
        tooltip.classList.remove('hidden');
        tooltip.innerHTML =
          `<strong>${p.month}</strong> <span style="opacity:.65">${p.date}</span>` +
          `<br/>Portfolio: ${p.portfolio.toFixed(2)}${momPort}` +
          `<br/>${benchmarkTicker}: ${p.benchmark.toFixed(2)}${momBench}` +
          `<br/>DD: ${dd.toFixed(2)}%`;
      }
      draw();
    }
  };

  const onLeave = () => {
    hoverIdx = null;
    tooltip?.classList.add('hidden');
    draw();
  };

  const cleanups: Array<() => void> = [];
  window.addEventListener('resize', resize, { passive: true });
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerleave', onLeave);
  cleanups.push(() => {
    window.removeEventListener('resize', resize);
    canvas.removeEventListener('pointermove', onMove);
    canvas.removeEventListener('pointerleave', onLeave);
  });

  rangeBtns.forEach((btn) => {
    const fn = () => {
      const next = btn.dataset.portRange as PortfolioRange | undefined;
      if (next !== '1y' && next !== '3y' && next !== 'all') return;
      activeRange = next;
      hoverIdx = null;
      tooltip?.classList.add('hidden');
      rangeBtns.forEach((b) => {
        const active = b === btn;
        b.setAttribute('aria-pressed', active ? 'true' : 'false');
        b.classList.toggle('border-[var(--border-strong)]', active);
        b.classList.toggle('bg-[var(--fg)]', active);
        b.classList.toggle('text-[var(--bg)]', active);
        b.classList.toggle('border-transparent', !active);
        b.classList.toggle('text-[var(--fg-muted)]', !active);
      });
      updateKpis();
      draw();
    };
    btn.addEventListener('click', fn);
    cleanups.push(() => btn.removeEventListener('click', fn));
  });

  const themeObserver = new MutationObserver(() => draw());
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class'],
  });
  cleanups.push(() => themeObserver.disconnect());

  updateKpis();
  resize();

  return () => {
    cleanups.forEach((fn) => fn());
  };
}

function initPortfolioCharts() {
  portCleanups.forEach((fn) => fn());
  portCleanups = [];

  const roots = Array.from(document.querySelectorAll<HTMLElement>('[data-portfolio-chart]'));
  roots.forEach((root) => {
    portCleanups.push(initSingleChart(root));
  });
}

document.addEventListener('astro:page-load', initPortfolioCharts);
