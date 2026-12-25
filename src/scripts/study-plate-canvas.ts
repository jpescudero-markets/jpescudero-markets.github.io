/**
 * Living 4:5 editorial specimen posters for StudyCard.astro.
 * Mirrors Everyday Needs' matte studio backdrop + hover visual swap:
 * - Rest state: clean archival specimen inside the textured plate
 * - Hover state: smooth interpolation unfolding the statistical fingerprint
 */

type PlateKind = 'streak-reversal' | 'opening-range' | 'weekend-gap' | 'volatility-clock';
type PlateTone = 'sage' | 'slate' | 'stone' | 'charcoal';

interface PlateState {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  kind: PlateKind;
  tone: PlateTone;
  hover: number;
  targetHover: number;
  time: number;
  width: number;
  height: number;
  visible: boolean;
}

let activeStates: PlateState[] = [];
let rafId: number | null = null;
let plateCleanup: (() => void) | null = null;

function getPalette(tone: PlateTone) {
  if (tone === 'stone') {
    return {
      paper: '#f6f4ef',
      ink: '#2d2d2f',
      muted: 'rgba(45, 45, 47, 0.66)',
      accent: '#425d4b',
      bear: '#a45141',
      bull: '#3f634c',
      line: 'rgba(45, 45, 47, 0.18)',
      frameStroke: 'rgba(45, 45, 47, 0.22)',
      ghostPaper: 'rgba(246, 244, 239, 0.85)',
    };
  }
  return {
    paper: '#f3f1ec',
    ink: '#2f3331',
    muted: 'rgba(47, 51, 49, 0.46)',
    accent: '#425d4b',
    bear: '#a45141',
    bull: '#3f634c',
    line: 'rgba(47, 51, 49, 0.14)',
    frameStroke: 'rgba(243, 241, 236, 0.25)',
    ghostPaper: 'rgba(243, 241, 236, 0.96)',
  };
}

function drawSpecimenPaper(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  padX: number,
  padY: number,
  paperColor: string
) {
  const pw = w - padX * 2;
  const ph = h - padY * 2;
  ctx.fillStyle = paperColor;
  ctx.fillRect(padX, padY, pw, ph);
  return { x: padX, y: padY, w: pw, h: ph };
}

function renderStreakReversal(s: PlateState) {
  const { ctx, width: w, height: h, hover, time } = s;
  const pal = getPalette(s.tone);
  const px = w * 0.15;
  const py = h * 0.15;
  const box = drawSpecimenPaper(ctx, w, h, px, py, pal.paper);

  // Inner quiet header micro-line
  ctx.fillStyle = pal.muted;
  ctx.font = `${Math.max(8, Math.round(w * 0.028))}px "IBM Plex Mono", monospace`;
  ctx.textAlign = 'left';
  ctx.fillText('01 / 1m', box.x + box.w * 0.08, box.y + box.h * 0.09);
  ctx.textAlign = 'right';
  ctx.fillText(hover > 0.3 ? 'p(giro)' : 'k = 7', box.x + box.w * 0.92, box.y + box.h * 0.09);

  // Baseline axis
  ctx.strokeStyle = pal.line;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(box.x + box.w * 0.08, box.y + box.h * 0.72);
  ctx.lineTo(box.x + box.w * 0.92, box.y + box.h * 0.72);
  ctx.stroke();

  // 7 descending terracotta candles
  const count = 7;
  const areaW = box.w * (0.76 - hover * 0.2);
  const startX = box.x + box.w * 0.12;
  const step = areaW / count;
  const bodyW = Math.max(4, step * 0.56);
  let yCursor = box.y + box.h * 0.24;
  let lastX = startX;

  for (let i = 0; i < count; i++) {
    const breathe = Math.sin(time * 1.4 + i * 0.5) * 1.2;
    const x = startX + (i + 0.5) * step;
    const drop = box.h * (0.048 + (i % 2) * 0.014);
    const yO = yCursor + breathe;
    const yC = yO + drop;
    ctx.strokeStyle = pal.bear;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, yO - drop * 0.35);
    ctx.lineTo(x, yC + drop * 0.4);
    ctx.stroke();

    ctx.fillStyle = pal.bear;
    ctx.fillRect(x - bodyW / 2, yO, bodyW, drop);
    yCursor = yC - drop * 0.1;
    lastX = x;
  }

  // Hover-unfolded probability fan / turning candles
  const endY = yCursor;
  const fanSpan = box.w * (0.14 + hover * 0.24);
  const rightX = Math.min(box.x + box.w * 0.9, lastX + fanSpan);

  // Ghost cone
  const coneAlpha = 0.08 + hover * 0.18;
  ctx.fillStyle = `rgba(63, 99, 76, ${coneAlpha.toFixed(3)})`;
  ctx.beginPath();
  ctx.moveTo(lastX + bodyW * 0.4, endY);
  ctx.lineTo(rightX, endY - box.h * (0.1 + hover * 0.2));
  ctx.lineTo(rightX, endY + box.h * (0.04 + hover * 0.07));
  ctx.closePath();
  ctx.fill();

  // Median trajectory
  ctx.strokeStyle = pal.bull;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(lastX + bodyW * 0.4, endY);
  ctx.quadraticCurveTo(
    (lastX + rightX) * 0.5,
    endY - box.h * (0.03 + hover * 0.05),
    rightX,
    endY - box.h * (0.06 + hover * 0.12)
  );
  ctx.stroke();

  // Vertical probability bars along bottom (fade in strongly on hover)
  const barAlpha = 0.25 + hover * 0.75;
  ctx.globalAlpha = barAlpha;
  const probs = [0.54, 0.57, 0.56, 0.53, 0.51];
  const barBaseY = box.y + box.h * 0.89;
  const barAreaW = box.w * 0.76;
  probs.forEach((p, idx) => {
    const bx = box.x + box.w * 0.12 + idx * (barAreaW / probs.length);
    const bh = (p - 0.44) * box.h * (0.55 + hover * 0.35);
    ctx.fillStyle = idx === 1 ? pal.bull : pal.ink;
    ctx.fillRect(bx, barBaseY - bh, barAreaW / probs.length - 6, bh);
  });
  ctx.globalAlpha = 1;

  // Footer specimen caption
  ctx.fillStyle = pal.ink;
  ctx.font = `${Math.max(8, Math.round(w * 0.027))}px "Inter", sans-serif`;
  ctx.textAlign = 'left';
  ctx.fillText('Racha bajista → giro', box.x + box.w * 0.08, box.y + box.h * 0.945);
}

function renderOpeningRange(s: PlateState) {
  const { ctx, width: w, height: h, hover, time } = s;
  const pal = getPalette(s.tone);
  const px = w * 0.15;
  const py = h * 0.15;
  const box = drawSpecimenPaper(ctx, w, h, px, py, pal.paper);

  ctx.fillStyle = pal.muted;
  ctx.font = `${Math.max(8, Math.round(w * 0.028))}px "IBM Plex Mono", monospace`;
  ctx.textAlign = 'left';
  ctx.fillText('02 / 15m', box.x + box.w * 0.08, box.y + box.h * 0.09);
  ctx.textAlign = 'right';
  ctx.fillText('ORB', box.x + box.w * 0.92, box.y + box.h * 0.09);

  // Opening range compression box
  const orX = box.x + box.w * 0.12;
  const orW = box.w * 0.32;
  const midY = box.y + box.h * 0.5;
  const bandH = box.h * (0.14 - hover * 0.02);

  ctx.fillStyle = 'rgba(76, 90, 99, 0.14)';
  ctx.fillRect(orX, midY - bandH / 2, orW, bandH);
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(orX, midY - bandH / 2);
  ctx.lineTo(box.x + box.w * 0.88, midY - bandH / 2);
  ctx.moveTo(orX, midY + bandH / 2);
  ctx.lineTo(box.x + box.w * 0.88, midY + bandH / 2);
  ctx.stroke();

  // Compressed price path inside range
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  for (let i = 0; i <= 14; i++) {
    const t = i / 14;
    const x = orX + t * orW;
    const y = midY + Math.sin(t * Math.PI * 3.5 + time * 1.1) * (bandH * 0.34);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  // Breakout expansion trajectories (bloom open on hover)
  const startOutX = orX + orW;
  const endOutX = box.x + box.w * 0.88;
  const branches = [
    { dir: -1, amp: 0.24, col: pal.bull, w: 1.5 },
    { dir: -1, amp: 0.15, col: pal.muted, w: 0.9 },
    { dir: 1, amp: 0.19, col: pal.bear, w: 1.1 },
    { dir: 1, amp: 0.09, col: pal.muted, w: 0.8 },
  ];
  branches.forEach((br, idx) => {
    const scale = 0.4 + hover * 0.65;
    ctx.strokeStyle = br.col;
    ctx.lineWidth = br.w;
    ctx.beginPath();
    for (let i = 0; i <= 16; i++) {
      const t = i / 16;
      const x = startOutX + t * (endOutX - startOutX);
      const y =
        midY +
        br.dir * (bandH * 0.4 + t * box.h * br.amp * scale) +
        Math.sin(t * 7 + idx + time) * (box.h * 0.015);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  });

  // Labels
  ctx.fillStyle = pal.ink;
  ctx.font = `${Math.max(8, Math.round(w * 0.027))}px "Inter", sans-serif`;
  ctx.textAlign = 'left';
  ctx.fillText('Rango de apertura', box.x + box.w * 0.08, box.y + box.h * 0.945);
}

function renderWeekendGap(s: PlateState) {
  const { ctx, width: w, height: h, hover, time } = s;
  const pal = getPalette(s.tone);
  const px = w * 0.15;
  const py = h * 0.15;
  const box = drawSpecimenPaper(ctx, w, h, px, py, pal.paper);

  ctx.fillStyle = pal.muted;
  ctx.font = `${Math.max(8, Math.round(w * 0.028))}px "IBM Plex Mono", monospace`;
  ctx.textAlign = 'left';
  ctx.fillText('03 / gap', box.x + box.w * 0.08, box.y + box.h * 0.09);
  ctx.textAlign = 'right';
  ctx.fillText('Vie → Lun', box.x + box.w * 0.92, box.y + box.h * 0.09);

  const fridayY = box.y + box.h * 0.64;
  const mondayY = box.y + box.h * 0.34;
  const splitX = box.x + box.w * 0.36;

  // Equilibrium dashed line (Friday close)
  ctx.strokeStyle = pal.muted;
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  ctx.moveTo(box.x + box.w * 0.1, fridayY);
  ctx.lineTo(box.x + box.w * 0.9, fridayY);
  ctx.stroke();
  ctx.setLineDash([]);

  // Friday close block
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(box.x + box.w * 0.12, fridayY + 8);
  ctx.lineTo(splitX - box.w * 0.04, fridayY);
  ctx.stroke();

  // Vertical gap indicator
  ctx.strokeStyle = pal.bear;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(splitX + box.w * 0.02, fridayY);
  ctx.lineTo(splitX + box.w * 0.02, mondayY);
  ctx.stroke();

  // Drift fill paths collapsing toward Friday close on hover
  const paths = 6;
  for (let p = 0; p < paths; p++) {
    const fills = p < 4;
    const progress = 0.25 + hover * 0.72;
    ctx.strokeStyle = fills ? pal.accent : pal.bear;
    ctx.globalAlpha = fills ? 0.25 + p * 0.14 : 0.42;
    ctx.lineWidth = p === 2 ? 1.6 : 0.9;
    ctx.beginPath();
    const x0 = splitX + box.w * 0.04;
    const x1 = box.x + box.w * (0.58 + progress * 0.32);
    const targetY = fills
      ? fridayY - (p - 1.5) * box.h * 0.03
      : mondayY - box.h * (0.06 + (p - 4) * 0.05);
    const drift = Math.sin(time * 1.2 + p) * 3;
    ctx.moveTo(x0, mondayY);
    ctx.bezierCurveTo(
      x0 + (x1 - x0) * 0.35,
      mondayY + (targetY - mondayY) * 0.25 + drift,
      x0 + (x1 - x0) * 0.65,
      targetY - (targetY - mondayY) * 0.12 - drift,
      x1,
      targetY
    );
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // Endpoint marker
  ctx.fillStyle = pal.ink;
  ctx.fillRect(splitX + box.w * 0.02 - 2.5, mondayY - 2.5, 5, 5);
  ctx.fillRect(splitX - box.w * 0.04 - 2.5, fridayY - 2.5, 5, 5);

  ctx.fillStyle = pal.ink;
  ctx.font = `${Math.max(8, Math.round(w * 0.027))}px "Inter", sans-serif`;
  ctx.textAlign = 'left';
  ctx.fillText('Cierre de huecos semanales', box.x + box.w * 0.08, box.y + box.h * 0.945);
}

function renderVolatilityClock(s: PlateState) {
  const { ctx, width: w, height: h, hover, time } = s;
  const pal = getPalette(s.tone);
  const px = w * 0.15;
  const py = h * 0.15;
  const box = drawSpecimenPaper(ctx, w, h, px, py, pal.paper);

  ctx.fillStyle = pal.muted;
  ctx.font = `${Math.max(8, Math.round(w * 0.028))}px "IBM Plex Mono", monospace`;
  ctx.textAlign = 'left';
  ctx.fillText('04 / 24h', box.x + box.w * 0.08, box.y + box.h * 0.09);
  ctx.textAlign = 'right';
  ctx.fillText('UTC', box.x + box.w * 0.92, box.y + box.h * 0.09);

  const cx = box.x + box.w * 0.5;
  const cy = box.y + box.h * 0.51;
  const innerR = Math.min(box.w, box.h) * 0.18;
  const maxBar = Math.min(box.w, box.h) * 0.23;

  // Inner quiet ring
  ctx.strokeStyle = pal.line;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
  ctx.stroke();

  // 24 radial hourly bars representing intraday volatility clustering
  const profile = [
    0.28, 0.22, 0.2, 0.24, 0.28, 0.34, 0.48, 0.72,
    0.85, 0.68, 0.58, 0.52, 0.62, 0.92, 1.0, 0.94,
    0.78, 0.64, 0.52, 0.45, 0.42, 0.36, 0.32, 0.3,
  ];
  for (let i = 0; i < 24; i++) {
    const angle = (i / 24) * Math.PI * 2 - Math.PI / 2 + hover * 0.18;
    const pulse = 1 + Math.sin(time * 2 - i * 0.4) * (0.04 + hover * 0.08);
    const len = maxBar * profile[i] * pulse;
    const x1 = cx + Math.cos(angle) * (innerR + 4);
    const y1 = cy + Math.sin(angle) * (innerR + 4);
    const x2 = cx + Math.cos(angle) * (innerR + 4 + len);
    const y2 = cy + Math.sin(angle) * (innerR + 4 + len);

    const isPeak = i === 8 || i === 13 || i === 14 || i === 15;
    ctx.strokeStyle = isPeak ? (hover > 0.25 ? pal.accent : pal.bear) : pal.ink;
    ctx.lineWidth = isPeak ? 2.6 : 1.5;
    ctx.globalAlpha = isPeak ? 0.95 : 0.42 + hover * 0.25;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // Center readout
  ctx.fillStyle = pal.ink;
  ctx.font = `${Math.max(8, Math.round(w * 0.03))}px "IBM Plex Mono", monospace`;
  ctx.textAlign = 'center';
  ctx.fillText(hover > 0.35 ? 'LDN/NY' : '24H', cx, cy + 3);

  ctx.fillStyle = pal.ink;
  ctx.font = `${Math.max(8, Math.round(w * 0.027))}px "Inter", sans-serif`;
  ctx.textAlign = 'left';
  ctx.fillText('Memoria de volatilidad', box.x + box.w * 0.08, box.y + box.h * 0.945);
}

function drawState(s: PlateState) {
  if (s.width <= 0 || s.height <= 0) return;
  s.ctx.clearRect(0, 0, s.width, s.height);
  switch (s.kind) {
    case 'streak-reversal':
      renderStreakReversal(s);
      break;
    case 'opening-range':
      renderOpeningRange(s);
      break;
    case 'weekend-gap':
      renderWeekendGap(s);
      break;
    case 'volatility-clock':
      renderVolatilityClock(s);
      break;
  }
}

function initStudyPlates() {
  if (plateCleanup) {
    plateCleanup();
    plateCleanup = null;
  }

  const canvases = Array.from(document.querySelectorAll<HTMLCanvasElement>('[data-study-plate]'));
  if (!canvases.length) return;

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const cleanups: Array<() => void> = [];

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        const st = activeStates.find((item) => item.canvas === entry.target);
        if (st) st.visible = entry.isIntersecting;
      });
    },
    { threshold: 0.05 }
  );

  activeStates = canvases.map((canvas) => {
    const ctx = canvas.getContext('2d')!;
    const kind = (canvas.dataset.studyPlate || 'streak-reversal') as PlateKind;
    const tone = (canvas.dataset.plateTone || 'sage') as PlateTone;

    const state: PlateState = {
      canvas,
      ctx,
      kind,
      tone,
      hover: 0,
      targetHover: 0,
      time: Math.random() * 6,
      width: 0,
      height: 0,
      visible: true,
    };

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      state.width = rect.width;
      state.height = rect.height;
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawState(state);
    };

    resize();
    window.addEventListener('resize', resize, { passive: true });
    cleanups.push(() => window.removeEventListener('resize', resize));

    const hostCard = canvas.closest('[data-study-card]') || canvas;
    const onEnter = () => {
      state.targetHover = 1;
      if (reduced) {
        state.hover = 1;
        drawState(state);
      }
    };
    const onLeave = () => {
      state.targetHover = 0;
      if (reduced) {
        state.hover = 0;
        drawState(state);
      }
    };
    hostCard.addEventListener('pointerenter', onEnter);
    hostCard.addEventListener('pointerleave', onLeave);
    cleanups.push(() => {
      hostCard.removeEventListener('pointerenter', onEnter);
      hostCard.removeEventListener('pointerleave', onLeave);
    });

    observer.observe(canvas);
    return state;
  });

  if (!reduced) {
    const tick = () => {
      rafId = requestAnimationFrame(tick);
      if (document.hidden) return;
      for (const s of activeStates) {
        if (!s.visible) continue;
        s.time += 0.012;
        s.hover += (s.targetHover - s.hover) * 0.09;
        drawState(s);
      }
    };
    rafId = requestAnimationFrame(tick);
  }

  plateCleanup = () => {
    if (rafId !== null) cancelAnimationFrame(rafId);
    rafId = null;
    observer.disconnect();
    cleanups.forEach((fn) => fn());
    activeStates = [];
  };
}

document.addEventListener('astro:page-load', initStudyPlates);
