import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

gsap.registerPlugin(ScrollTrigger);

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';
const FINE_POINTER_QUERY = '(hover: hover) and (pointer: fine)';

const prefersReducedMotion = () => window.matchMedia(REDUCED_MOTION_QUERY).matches;
const hasFinePointer = () => window.matchMedia(FINE_POINTER_QUERY).matches;

let cursorInitialized = false;
let pageCleanups: Array<() => void> = [];

/* =========================================================================
   1. Persistent Square Reticle Cursor (preserved from jpescudero.github.io)
   ========================================================================= */
function initSquareCursor() {
  if (cursorInitialized) return;
  if (!hasFinePointer() || prefersReducedMotion()) return;

  const frame = document.getElementById('sq-cursor-frame');
  const core = document.getElementById('sq-cursor-core');
  const labelEl = document.getElementById('sq-cursor-label');
  if (!frame || !core || !labelEl) return;

  cursorInitialized = true;
  document.documentElement.classList.add('has-custom-cursor');

  let targetX = window.innerWidth / 2;
  let targetY = window.innerHeight / 2;
  let frameX = targetX;
  let frameY = targetY;
  let coreX = targetX;
  let coreY = targetY;
  let visible = false;

  const interactiveSelector =
    'a, button, [role="button"], [data-cursor], summary, input, textarea, select';

  const setHoverState = (target: EventTarget | null) => {
    if (!(target instanceof Element)) {
      frame.classList.remove('is-hover', 'is-card', 'has-label');
      core.classList.remove('is-hover');
      return;
    }

    const customEl = target.closest('[data-cursor], [data-cursor-label]');
    const interactiveEl = target.closest(interactiveSelector);

    if (customEl || interactiveEl) {
      const el = customEl || interactiveEl;
      const mode = el?.getAttribute('data-cursor') || 'hover';
      const label = el?.getAttribute('data-cursor-label') || '';

      frame.classList.toggle('is-card', mode === 'card');
      frame.classList.toggle('is-hover', mode !== 'card');
      core.classList.add('is-hover');

      if (label) {
        labelEl.textContent = label;
        frame.classList.add('has-label');
      } else {
        frame.classList.remove('has-label');
      }
    } else {
      frame.classList.remove('is-hover', 'is-card', 'has-label');
      core.classList.remove('is-hover');
    }
  };

  window.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
      targetX = e.clientX;
      targetY = e.clientY;
      if (!visible) {
        visible = true;
        frameX = targetX;
        frameY = targetY;
        coreX = targetX;
        coreY = targetY;
        frame.classList.add('is-visible');
        core.classList.add('is-visible');
      }
      setHoverState(e.target);
    },
    { passive: true }
  );

  document.addEventListener('pointerdown', () => {
    frame.classList.add('is-pressed');
  });

  document.addEventListener('pointerup', () => {
    frame.classList.remove('is-pressed');
  });

  document.documentElement.addEventListener('mouseleave', () => {
    visible = false;
    frame.classList.remove('is-visible', 'is-hover', 'is-card', 'has-label', 'is-pressed');
    core.classList.remove('is-visible', 'is-hover');
  });

  const tick = () => {
    frameX += (targetX - frameX) * 0.16;
    frameY += (targetY - frameY) * 0.16;
    coreX += (targetX - coreX) * 0.62;
    coreY += (targetY - coreY) * 0.62;

    const fw = frame.offsetWidth || 20;
    const fh = frame.offsetHeight || 20;
    const cw = core.offsetWidth || 4;
    const ch = core.offsetHeight || 4;

    frame.style.transform = `translate3d(${frameX - fw / 2}px, ${frameY - fh / 2}px, 0)`;
    core.style.transform = `translate3d(${coreX - cw / 2}px, ${coreY - ch / 2}px, 0)`;

    requestAnimationFrame(tick);
  };

  requestAnimationFrame(tick);
}

/* =========================================================================
   2. Scroll Progress Hairline
   ========================================================================= */
function initScrollProgress() {
  const bar = document.getElementById('scroll-progress-bar');
  if (!bar) return;

  const update = () => {
    const docHeight = document.documentElement.scrollHeight - window.innerHeight;
    const progress = docHeight > 0 ? Math.min(1, Math.max(0, window.scrollY / docHeight)) : 0;
    bar.style.transform = `scaleX(${progress})`;
  };

  update();
  window.addEventListener('scroll', update, { passive: true });
  window.addEventListener('resize', update, { passive: true });
  pageCleanups.push(() => {
    window.removeEventListener('scroll', update);
    window.removeEventListener('resize', update);
  });
}

/* =========================================================================
   3. Subtle Telemetry Text Scramble Micro-Animation
   ========================================================================= */
const SCRAMBLE_GLYPHS = '0123456789/—·+%';

function runScramble(el: HTMLElement, durationMs = 460) {
  const original = el.dataset.scrambleText || el.textContent || '';
  if (!el.dataset.scrambleText) {
    el.dataset.scrambleText = original;
  }
  if (prefersReducedMotion() || !original.trim()) return;

  const start = performance.now();
  const chars = original.split('');

  const step = (now: number) => {
    const progress = Math.min(1, (now - start) / durationMs);
    const resolvedCount = Math.floor(progress * chars.length);

    let out = '';
    for (let i = 0; i < chars.length; i++) {
      if (chars[i] === ' ' || chars[i] === '·' || i < resolvedCount) {
        out += chars[i];
      } else {
        out += SCRAMBLE_GLYPHS[(i + Math.floor(now / 36)) % SCRAMBLE_GLYPHS.length];
      }
    }
    el.textContent = out;

    if (progress < 1) {
      requestAnimationFrame(step);
    } else {
      el.textContent = original;
    }
  };

  requestAnimationFrame(step);
}

/* =========================================================================
   4. Magnetic Pull & Soft Card Spotlight
   ========================================================================= */
function initInteractiveSurfaceEffects() {
  if (!hasFinePointer() || prefersReducedMotion()) return;

  document.querySelectorAll<HTMLElement>('[data-magnetic]').forEach((el) => {
    const strength = Number(el.dataset.magneticStrength || '0.2');
    const xTo = gsap.quickTo(el, 'x', { duration: 0.45, ease: 'power3.out' });
    const yTo = gsap.quickTo(el, 'y', { duration: 0.45, ease: 'power3.out' });

    const onMove = (e: PointerEvent) => {
      const rect = el.getBoundingClientRect();
      const dx = (e.clientX - rect.left - rect.width / 2) * strength;
      const dy = (e.clientY - rect.top - rect.height / 2) * strength;
      xTo(Math.max(-12, Math.min(12, dx)));
      yTo(Math.max(-8, Math.min(8, dy)));
    };

    const onLeave = () => {
      gsap.to(el, { x: 0, y: 0, duration: 0.55, ease: 'elastic.out(1, 0.45)' });
    };

    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerleave', onLeave);
    pageCleanups.push(() => {
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerleave', onLeave);
    });
  });

  document.querySelectorAll<HTMLElement>('.editorial-surface').forEach((card) => {
    const onMove = (e: PointerEvent) => {
      const rect = card.getBoundingClientRect();
      card.style.setProperty('--mx', `${e.clientX - rect.left}px`);
      card.style.setProperty('--my', `${e.clientY - rect.top}px`);
    };

    card.addEventListener('pointermove', onMove, { passive: true });
    pageCleanups.push(() => card.removeEventListener('pointermove', onMove));
  });

  document.querySelectorAll<HTMLElement>('[data-scramble-hover]').forEach((el) => {
    const onEnter = () => runScramble(el, 360);
    el.addEventListener('pointerenter', onEnter);
    pageCleanups.push(() => el.removeEventListener('pointerenter', onEnter));
  });
}

/* =========================================================================
   5. GSAP + ScrollTrigger Page Choreography
   ========================================================================= */
function initPageChoreography() {
  ScrollTrigger.getAll().forEach((t) => t.kill());

  if (prefersReducedMotion()) return;

  const heroLines = gsap.utils.toArray<HTMLElement>('[data-hero-line]');
  if (heroLines.length) {
    gsap.from(heroLines, {
      yPercent: 112,
      opacity: 0,
      duration: 0.92,
      stagger: 0.08,
      ease: 'power4.out',
      clearProps: 'transform,opacity',
    });
  }

  const heroFade = gsap.utils.toArray<HTMLElement>('[data-hero-fade]');
  if (heroFade.length) {
    gsap.from(heroFade, {
      y: 16,
      opacity: 0,
      duration: 0.72,
      stagger: 0.07,
      delay: 0.18,
      ease: 'power3.out',
      clearProps: 'transform,opacity',
    });
  }

  document.querySelectorAll<HTMLElement>('[data-scramble-init]').forEach((el, idx) => {
    window.setTimeout(() => runScramble(el, 500), 180 + idx * 100);
  });

  gsap.utils.toArray<HTMLElement>('[data-draw-line]').forEach((line) => {
    gsap.from(line, {
      scaleX: 0,
      transformOrigin: 'left center',
      duration: 0.95,
      ease: 'expo.out',
      clearProps: 'transform',
      scrollTrigger: {
        trigger: line,
        start: 'top 92%',
        once: true,
      },
    });
  });

  gsap.utils.toArray<HTMLElement>('[data-reveal-group]').forEach((group) => {
    const items = group.querySelectorAll<HTMLElement>('[data-reveal-item]');
    if (!items.length) return;

    gsap.from(items, {
      y: 28,
      opacity: 0,
      duration: 0.78,
      stagger: 0.09,
      ease: 'power3.out',
      clearProps: 'transform,opacity',
      scrollTrigger: {
        trigger: group,
        start: 'top 92%',
        once: true,
      },
    });
  });

  gsap.utils.toArray<HTMLElement>('[data-reveal]').forEach((el) => {
    gsap.from(el, {
      y: 22,
      opacity: 0,
      duration: 0.72,
      ease: 'power3.out',
      clearProps: 'transform,opacity',
      scrollTrigger: {
        trigger: el,
        start: 'top 90%',
        once: true,
      },
    });
  });
}

/* =========================================================================
   6. Page Lifecycle & Astro ClientRouter Transition Curtain
   ========================================================================= */
function cleanupPage() {
  pageCleanups.forEach((fn) => fn());
  pageCleanups = [];
}

function mountAll() {
  cleanupPage();
  initSquareCursor();
  initScrollProgress();
  initInteractiveSurfaceEffects();
  initPageChoreography();
}

document.addEventListener('astro:before-swap', (event: Event) => {
  const swapEvent = event as Event & { newDocument?: Document };
  const newDoc = swapEvent.newDocument;
  if (!newDoc) return;
  const isDark = document.documentElement.classList.contains('dark');
  newDoc.documentElement.classList.toggle('dark', isDark);
  if (cursorInitialized) {
    newDoc.documentElement.classList.add('has-custom-cursor');
  }
});

document.addEventListener('astro:before-preparation', () => {
  if (prefersReducedMotion()) return;
  const curtain = document.getElementById('page-transition-curtain');
  if (!curtain) return;
  gsap.killTweensOf(curtain);
  curtain.classList.add('is-active');
  gsap.set(curtain, { transformOrigin: 'bottom center' });
  gsap.to(curtain, { scaleY: 1, duration: 0.28, ease: 'power3.inOut' });
});

document.addEventListener('astro:after-swap', () => {
  const curtain = document.getElementById('page-transition-curtain');
  if (!curtain) return;
  if (prefersReducedMotion()) {
    curtain.classList.remove('is-active');
    gsap.set(curtain, { scaleY: 0 });
    return;
  }
  gsap.set(curtain, { transformOrigin: 'top center' });
  gsap.to(curtain, {
    scaleY: 0,
    duration: 0.46,
    delay: 0.05,
    ease: 'expo.out',
    onComplete: () => curtain.classList.remove('is-active'),
  });
});

document.addEventListener('astro:page-load', () => {
  mountAll();
});
