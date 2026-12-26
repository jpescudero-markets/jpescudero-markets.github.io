interface EquityPoint {
  date: string;
  equity: number;
  drawdownPct: number;
  benchmark: number;
}

let portCleanup: (() => void) | null = null;

function initPortfolioChart() {
  if (portCleanup) {
    portCleanup();
    portCleanup = null;
  }

  const canvas = document.getElementById('portfolio-equity-canvas') as HTMLCanvasElement | null;
  const dataEl = document.getElementById('portfolio-curve-data');
  const tooltip = document.getElementById('portfolio-tooltip');
  if (!canvas || !dataEl) return;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  let fullSeries: EquityPoint[] = [];
  try {
    fullSeries = JSON.parse(dataEl.textContent || '[]');
  } catch {
    return;
  }
  if (!fullSeries.length) return;

  let rangeCount = 252;
  let hoverIdx: number | null = null;
  let width = 0;
  let height = 0;

  const rangeBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-port-range]'));

  const getSlice = () => {
    const raw = fullSeries.slice(-rangeCount);
    if (!raw.length) return raw;
    const baseEq = raw[0].equity;
    const baseBm = raw[0].benchmark;
    return raw.map((p) => ({
      ...p,
      equity: (p.equity / baseEq) * 100,
      benchmark: (p.benchmark / baseBm) * 100,
    }));
  };

  const draw = () => {
    const pts = getSlice();
    if (!pts.length || width <= 0 || height <= 0) return;

    const isDark = document.documentElement.classList.contains('dark');
    const ink = isDark ? '#efefeb' : '#343436';
    const muted = isDark ? '#a1a89f' : '#66666a';
    const grid = isDark ? 'rgba(239, 239, 235, 0.08)' : 'rgba(66, 66, 68, 0.09)';
    const accent = isDark ? '#90b498' : '#425d4b';
    const ddFill = isDark ? 'rgba(207, 130, 114, 0.22)' : 'rgba(164, 81, 65, 0.16)';
    const ddStroke = isDark ? '#cf8272' : '#a45141';

    ctx.clearRect(0, 0, width, height);

    const padL = 48;
    const padR = 24;
    const padT = 26;
    const eqBottom = height * 0.72;
    const ddTop = height * 0.79;
    const ddBottom = height - 30;
    const plotW = width - padL - padR;

    const minVal = Math.min(...pts.map((p) => Math.min(p.equity, p.benchmark)));
    const maxVal = Math.max(...pts.map((p) => Math.max(p.equity, p.benchmark)));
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
    ctx.lineWidth = 1.1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    pts.forEach((p, i) => {
      if (i === 0) ctx.moveTo(xFor(i), yEq(p.benchmark));
      else ctx.lineTo(xFor(i), yEq(p.benchmark));
    });
    ctx.stroke();
    ctx.setLineDash([]);

    // Equity line
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    ctx.beginPath();
    pts.forEach((p, i) => {
      if (i === 0) ctx.moveTo(xFor(i), yEq(p.equity));
      else ctx.lineTo(xFor(i), yEq(p.equity));
    });
    ctx.stroke();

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

    // Date ticks
    ctx.fillStyle = muted;
    ctx.textAlign = 'left';
    ctx.fillText(pts[0].date, padL, height - 10);
    ctx.textAlign = 'right';
    ctx.fillText(pts[pts.length - 1].date, width - padR, height - 10);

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

      ctx.fillStyle = accent;
      ctx.fillRect(hx - 3, yEq(p.equity) - 3, 6, 6);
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
    const pts = getSlice();
    const rect = canvas.getBoundingClientRect();
    const padL = 48;
    const padR = 24;
    const mx = e.clientX - rect.left;
    const ratio = (mx - padL) / Math.max(1, width - padL - padR);
    if (ratio >= 0 && ratio <= 1) {
      hoverIdx = Math.round(ratio * (pts.length - 1));
      const p = pts[hoverIdx];
      if (tooltip && p) {
        tooltip.classList.remove('hidden');
        tooltip.innerHTML = `<strong>${p.date}</strong><br/>Portfolio: ${p.equity.toFixed(2)}<br/>Bench.: ${p.benchmark.toFixed(2)}<br/>DD: ${p.drawdownPct.toFixed(2)}%`;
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
      rangeCount = Number(btn.dataset.portRange) || 252;
      rangeBtns.forEach((b) => {
        const active = b === btn;
        b.classList.toggle('border-[var(--border-strong)]', active);
        b.classList.toggle('bg-[var(--fg)]', active);
        b.classList.toggle('text-[var(--bg)]', active);
        b.classList.toggle('border-transparent', !active);
        b.classList.toggle('text-[var(--fg-muted)]', !active);
      });
      draw();
    };
    btn.addEventListener('click', fn);
    cleanups.push(() => btn.removeEventListener('click', fn));
  });

  // Redraw when user toggles dark/light mode
  const themeObserver = new MutationObserver(() => draw());
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  cleanups.push(() => themeObserver.disconnect());

  resize();

  portCleanup = () => {
    cleanups.forEach((fn) => fn());
  };
}

document.addEventListener('astro:page-load', initPortfolioChart);
