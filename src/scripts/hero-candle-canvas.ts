interface BarSpec {
  baseO: number;
  baseC: number;
  wickUp: number;
  wickDn: number;
  isBear: boolean;
  isHighlightedStreak: boolean;
}

let heroRaf: number | null = null;
let heroCleanup: (() => void) | null = null;

function initHeroCandleCanvas() {
  if (heroCleanup) {
    heroCleanup();
    heroCleanup = null;
  }

  const canvas = document.getElementById('hero-candle-canvas') as HTMLCanvasElement | null;
  if (!canvas) return;

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  let width = 0;
  let height = 0;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);
  let visible = true;
  let time = 0;

  const pointer = { x: -999, y: -999, sx: -999, sy: -999, active: false };

  // Deterministic sequence resembling calm 1m bars with an embedded 7-bearish streak turning up
  const bars: BarSpec[] = [];
  let cursor = 0.52;
  const streakStart = 20;
  const totalBars = 42;
  const pseudo = (n: number) => {
    const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  };

  for (let i = 0; i < totalBars; i++) {
    const o = cursor;
    let delta = 0;
    let isStreak = false;
    if (i >= streakStart && i < streakStart + 7) {
      delta = -(0.024 + pseudo(i * 3) * 0.022);
      isStreak = true;
    } else if (i === streakStart + 7) {
      delta = 0.056;
    } else if (i === streakStart + 8) {
      delta = 0.036;
    } else if (i === streakStart + 9) {
      delta = 0.022;
    } else {
      delta = (pseudo(i * 5 + 1) - 0.48) * 0.055;
    }
    let c = Math.max(0.24, Math.min(0.76, o + delta));
    if (isStreak && c >= o) c = o - 0.02;
    bars.push({
      baseO: o,
      baseC: c,
      wickUp: 0.015 + pseudo(i * 7 + 2) * 0.032,
      wickDn: 0.015 + pseudo(i * 11 + 4) * 0.032,
      isBear: c < o,
      isHighlightedStreak: isStreak,
    });
    cursor = c;
  }

  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    width = rect.width;
    height = rect.height;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.floor(width * dpr));
    canvas.height = Math.max(1, Math.floor(height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  resize();

  const onMove = (e: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    pointer.x = e.clientX - rect.left;
    pointer.y = e.clientY - rect.top;
    pointer.active = pointer.x >= 0 && pointer.x <= width && pointer.y >= 0 && pointer.y <= height;
    if (pointer.sx < -500) {
      pointer.sx = pointer.x;
      pointer.sy = pointer.y;
    }
  };
  const onLeave = () => {
    pointer.active = false;
  };

  window.addEventListener('resize', resize, { passive: true });
  window.addEventListener('pointermove', onMove, { passive: true });
  document.documentElement.addEventListener('mouseleave', onLeave);

  const observer = new IntersectionObserver(
    (entries) => {
      visible = entries[0]?.isIntersecting ?? true;
    },
    { threshold: 0.05 }
  );
  observer.observe(canvas);

  const drawFrame = () => {
    if (!reduced) heroRaf = requestAnimationFrame(drawFrame);
    if (!visible || document.hidden || width === 0 || height === 0) return;

    time += 0.01;
    if (pointer.active) {
      pointer.sx += (pointer.x - pointer.sx) * 0.08;
      pointer.sy += (pointer.y - pointer.sy) * 0.08;
    } else {
      const autoX = width * 0.66 + Math.cos(time * 0.35) * 60;
      const autoY = height * 0.5 + Math.sin(time * 0.5) * 28;
      pointer.sx += (autoX - pointer.sx) * 0.025;
      pointer.sy += (autoY - pointer.sy) * 0.025;
    }

    const isDark = document.documentElement.classList.contains('dark');
    const ruleColor = isDark ? 'rgba(239, 239, 235, 0.055)' : 'rgba(66, 66, 68, 0.065)';
    const bullStroke = isDark ? 'rgba(144, 180, 152, 0.34)' : 'rgba(66, 93, 75, 0.24)';
    const bearStroke = isDark ? 'rgba(207, 130, 114, 0.32)' : 'rgba(164, 81, 65, 0.22)';
    const streakFill = isDark ? 'rgba(207, 130, 114, 0.26)' : 'rgba(164, 81, 65, 0.16)';
    const streakBorder = isDark ? 'rgba(207, 130, 114, 0.58)' : 'rgba(164, 81, 65, 0.48)';
    const turnFill = isDark ? 'rgba(144, 180, 152, 0.28)' : 'rgba(66, 93, 75, 0.2)';
    const turnBorder = isDark ? 'rgba(144, 180, 152, 0.62)' : 'rgba(66, 93, 75, 0.52)';
    const labelColor = isDark ? 'rgba(239, 239, 235, 0.38)' : 'rgba(66, 66, 68, 0.42)';

    ctx.clearRect(0, 0, width, height);

    // Subtle horizontal measurement grid lines (3 lines only — gallery calm)
    ctx.strokeStyle = ruleColor;
    ctx.lineWidth = 1;
    [0.24, 0.5, 0.76].forEach((frac) => {
      const y = Math.round(height * frac) + 0.5;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    });

    const startX = width < 640 ? width * 0.04 : width * 0.22;
    const spanW = width < 640 ? width * 0.92 : width * 0.74;
    const step = spanW / totalBars;
    const bodyW = Math.max(4, Math.min(13, step * 0.48));
    const plotTop = height * 0.14;
    const plotH = height * 0.72;

    let streakMinX = 0;
    let streakMaxX = 0;
    let streakBottomY = 0;
    let turnX = 0;
    let turnTopY = height;

    bars.forEach((b, i) => {
      const x = startX + (i + 0.5) * step;
      const dist = Math.hypot(x - pointer.sx, height * 0.5 - pointer.sy);
      const influence = Math.exp(-(dist * dist) / (155 * 155));
      const wave = Math.sin(i * 0.28 - time * 1.1) * 0.012;
      const drift = (pointer.sy - height * 0.5) * -0.00018 * influence;

      const yO = plotTop + (1 - (b.baseO + wave + drift)) * plotH;
      const yC = plotTop + (1 - (b.baseC + wave + drift)) * plotH;
      const yH = Math.min(yO, yC) - b.wickUp * plotH;
      const yL = Math.max(yO, yC) + b.wickDn * plotH;

      const isTurn = i === streakStart + 7;
      if (i === streakStart) streakMinX = x - bodyW * 0.8;
      if (i === streakStart + 6) streakMaxX = x + bodyW * 0.8;
      if (b.isHighlightedStreak) streakBottomY = Math.max(streakBottomY, yL);
      if (isTurn) {
        turnX = x;
        turnTopY = yH;
      }

      const stroke = b.isHighlightedStreak
        ? streakBorder
        : isTurn
          ? turnBorder
          : b.isBear
            ? bearStroke
            : bullStroke;

      ctx.strokeStyle = stroke;
      ctx.lineWidth = b.isHighlightedStreak || isTurn ? 1.2 : 0.9;
      ctx.beginPath();
      ctx.moveTo(x, yH);
      ctx.lineTo(x, yL);
      ctx.stroke();

      const top = Math.min(yO, yC);
      const h = Math.max(2, Math.abs(yC - yO));
      if (b.isHighlightedStreak) {
        ctx.fillStyle = streakFill;
        ctx.fillRect(x - bodyW / 2, top, bodyW, h);
        ctx.strokeRect(x - bodyW / 2, top, bodyW, h);
      } else if (isTurn) {
        ctx.fillStyle = turnFill;
        ctx.fillRect(x - bodyW / 2, top, bodyW, h);
        ctx.strokeRect(x - bodyW / 2, top, bodyW, h);
      } else {
        ctx.fillStyle = b.isBear
          ? isDark
            ? 'rgba(207, 130, 114, 0.09)'
            : 'rgba(164, 81, 65, 0.07)'
          : isDark
            ? 'rgba(144, 180, 152, 0.09)'
            : 'rgba(66, 93, 75, 0.06)';
        ctx.fillRect(x - bodyW / 2, top, bodyW, h);
        ctx.strokeRect(x - bodyW / 2, top, bodyW, h);
      }
    });

    // Minimalist bracket annotation around the 7-candle streak on wider screens
    if (width >= 640 && streakMaxX > streakMinX) {
      const by = Math.min(height - 34, streakBottomY + 14);
      ctx.strokeStyle = labelColor;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(streakMinX, by - 5);
      ctx.lineTo(streakMinX, by);
      ctx.lineTo(streakMaxX, by);
      ctx.lineTo(streakMaxX, by - 5);
      ctx.stroke();

      ctx.fillStyle = labelColor;
      ctx.font = '10px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText('7 velas negativas (1m)', (streakMinX + streakMaxX) / 2, by + 13);

      // Subtle dashed line toward turning candle
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.moveTo(turnX, turnTopY - 6);
      ctx.lineTo(turnX, turnTopY - 26);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.textAlign = 'left';
      ctx.fillText('¿giro +1m?', turnX - 2, turnTopY - 31);
    }
  };

  drawFrame();

  heroCleanup = () => {
    if (heroRaf !== null) cancelAnimationFrame(heroRaf);
    heroRaf = null;
    observer.disconnect();
    window.removeEventListener('resize', resize);
    window.removeEventListener('pointermove', onMove);
    document.documentElement.removeEventListener('mouseleave', onLeave);
  };
}

document.addEventListener('astro:page-load', initHeroCandleCanvas);
