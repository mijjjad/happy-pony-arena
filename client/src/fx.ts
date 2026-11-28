/**
 * HPA visual effects.
 *
 * Two small things, all opt-out:
 *   1. A pixel-pony cursor that follows the mouse (desktop, fine pointer only).
 *   2. A gold ripple on every click.
 *
 * Deliberately dependency-free and cheap: pointer tracking is one rAF loop and
 * writes only `transform`. Nothing here touches React state, so it cannot cause
 * re-renders.
 *
 * Respects prefers-reduced-motion, touch devices, and the ?nofx=1 query flag
 * (useful when someone wants a calm session, and useful in screenshots).
 */

const reduced =
  typeof window !== 'undefined' &&
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const noFx =
  typeof window !== 'undefined' &&
  (new URLSearchParams(window.location.search).has('nofx') ||
    window.localStorage?.getItem('hpa_nofx') === '1');

/**
 * "Does this device have a mouse?" — we only need to exclude touch-first
 * devices. Asking `(pointer: coarse)` is the reliable half of the question:
 * phones and tablets all answer yes, desktops (and headless browsers, which
 * report `pointer: none`) answer no. Requiring `(pointer: fine)` instead would
 * silently drop the cursor on Linux and remote-desktop setups that report
 * `none`, so we do not ask that.
 */
const touchFirst =
  typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)').matches);

function mountCursor() {
  const pointer = document.createElement('div');
  pointer.className = 'hpa-pointer';
  const dot = document.createElement('div');
  dot.className = 'hpa-pointer-dot';
  document.body.append(dot, pointer);
  document.body.classList.add('hpa-cursor');

  let px = window.innerWidth / 2;
  let py = window.innerHeight / 2;
  let tx = px;
  let ty = py;
  let raf = 0;

  const onMove = (event: PointerEvent) => {
    tx = event.clientX;
    ty = event.clientY;
    dot.style.transform = `translate3d(${tx}px, ${ty}px, 0)`;
    if (!raf) raf = requestAnimationFrame(tick);
  };

  const tick = () => {
    px += (tx - px) * 0.32;
    py += (ty - py) * 0.32;
    pointer.style.transform = `translate3d(${px}px, ${py}px, 0)`;
    if (Math.abs(tx - px) > 0.4 || Math.abs(ty - py) > 0.4) {
      raf = requestAnimationFrame(tick);
    } else {
      raf = 0;
    }
  };

  const onOver = (event: PointerEvent) => {
    const target = event.target as HTMLElement | null;
    pointer.classList.toggle(
      'is-hot',
      Boolean(target?.closest('a, button, input, textarea, select, [role="button"]'))
    );
  };

  const onLeave = () => {
    pointer.style.opacity = '0';
    dot.style.opacity = '0';
  };
  const onEnter = () => {
    pointer.style.opacity = '1';
    dot.style.opacity = '0.85';
  };

  window.addEventListener('pointermove', onMove, { passive: true });
  window.addEventListener('pointerover', onOver, { passive: true });
  document.addEventListener('pointerleave', onLeave);
  document.addEventListener('pointerenter', onEnter);

  return () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerover', onOver);
    document.removeEventListener('pointerleave', onLeave);
    document.removeEventListener('pointerenter', onEnter);
    document.body.classList.remove('hpa-cursor');
    pointer.remove();
    dot.remove();
  };
}

function mountRipple() {
  const onDown = (event: PointerEvent) => {
    // Keep it off form controls so it never looks like a paint splat on inputs.
    if ((event.target as HTMLElement)?.closest('input, textarea, select')) return;
    const ring = document.createElement('div');
    ring.className = 'hpa-ripple';
    ring.style.transform = `translate3d(${event.clientX}px, ${event.clientY}px, 0)`;
    document.body.appendChild(ring);
    window.setTimeout(() => ring.remove(), 650);
  };
  window.addEventListener('pointerdown', onDown, { passive: true });
  return () => window.removeEventListener('pointerdown', onDown);
}

/* ------------------------------------------------------------------ *
 * Idle ambience.
 *
 * Two rare events that only fire when the tab has been untouched for a
 * while: a white pony trotting across the bottom of the viewport, and a
 * faint rainbow arc drifting in from the top corner. Rarity is the whole
 * point — a page that animates constantly reads as a slot machine.
 * ------------------------------------------------------------------ */

function delay(minMs: number, maxMs: number) {
  return minMs + Math.random() * Math.max(0, maxMs - minMs);
}

/** The house pony, drawn as flat pixel blocks so it matches the brand marks. */
const PONY_SVG = `<svg viewBox="0 0 34 24" width="72" height="51" shape-rendering="crispEdges" aria-hidden="true">
<rect x="4" y="6" width="5" height="11" fill="#e8dcc0"/>
<rect x="7" y="9" width="3" height="9" fill="#f7f2e6"/>
<rect x="8" y="8" width="15" height="9" fill="#f7f2e6"/>
<rect x="19" y="4" width="9" height="9" fill="#f7f2e6"/>
<rect x="21" y="2" width="2" height="3" fill="#e8dcc0"/>
<rect x="25" y="2" width="2" height="3" fill="#e8dcc0"/>
<rect x="24" y="7" width="2" height="2" fill="#2a1a12"/>
<rect x="19" y="2" width="3" height="7" fill="#f4c94d"/>
<rect x="16" y="3" width="3" height="5" fill="#f4c94d"/>
<rect x="9" y="16" width="3" height="8" fill="#f7f2e6"/>
<rect x="17" y="16" width="3" height="8" fill="#f7f2e6"/>
<rect x="8" y="22" width="4" height="2" fill="#5b3a2a"/>
<rect x="16" y="22" width="4" height="2" fill="#5b3a2a"/>
<rect x="27" y="6" width="3" height="4" fill="#f4c94d"/>
<rect x="29" y="9" width="3" height="3" fill="#e8dcc0"/>
</svg>`;

function mountIdlePony() {
  let timer = 0;
  let lastActive = Date.now();

  const markActive = () => {
    lastActive = Date.now();
  };
  window.addEventListener('pointermove', markActive, { passive: true });
  window.addEventListener('keydown', markActive);

  const spawn = () => {
    // Skip if the user is actively doing something, or the tab is hidden.
    const idleFor = Date.now() - lastActive;
    if (document.hidden || idleFor < 45_000) {
      timer = window.setTimeout(spawn, 60_000);
      return;
    }
    const pony = document.createElement('div');
    pony.className = 'hpa-idle-pony';
    pony.innerHTML = PONY_SVG;
    document.body.appendChild(pony);
    window.setTimeout(() => pony.remove(), 8_000);
    timer = window.setTimeout(spawn, delay(600_000, 1_500_000)); // 10–25 min
  };

  timer = window.setTimeout(spawn, delay(120_000, 300_000)); // first pass in 2–5 min

  return () => {
    window.clearTimeout(timer);
    window.removeEventListener('pointermove', markActive);
    window.removeEventListener('keydown', markActive);
  };
}

function mountRainbow() {
  let timer = 0;

  const spawn = () => {
    if (document.hidden) {
      timer = window.setTimeout(spawn, 120_000);
      return;
    }
    const arc = document.createElement('div');
    arc.className = 'hpa-rainbow';
    document.body.appendChild(arc);
    window.setTimeout(() => arc.remove(), 14_000);
    timer = window.setTimeout(spawn, delay(1_200_000, 2_400_000)); // 20–40 min
  };

  timer = window.setTimeout(spawn, delay(480_000, 1_200_000)); // first pass in 8–20 min

  return () => window.clearTimeout(timer);
}

export function startEffects() {
  if (typeof window === 'undefined') return () => {};
  if (reduced || noFx) return () => {};

  const cleanups: Array<() => void> = [mountRipple(), mountIdlePony(), mountRainbow()];
  if (!touchFirst && window.matchMedia('(min-width: 900px)').matches) {
    cleanups.push(mountCursor());
  }

  return () => cleanups.forEach((fn) => fn());
}
