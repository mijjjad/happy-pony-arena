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

export function startEffects() {
  if (typeof window === 'undefined') return () => {};
  if (reduced || noFx) return () => {};

  const cleanups: Array<() => void> = [mountRipple()];
  if (!touchFirst && window.matchMedia('(min-width: 900px)').matches) {
    cleanups.push(mountCursor());
  }

  return () => cleanups.forEach((fn) => fn());
}
