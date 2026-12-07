import { useEffect, useRef } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import './motion-primitives.css';

export type PixelStatusVariant = 'ring' | 'scan' | 'ripple' | 'pulse' | 'breathe';

export function resolvePixelVariantForPhase(kind?: string | null): PixelStatusVariant {
  switch (kind) {
    case 'read':
    case 'search':
    case 'browse':
    case 'inspect':
      return 'scan';
    case 'run':
    case 'test':
      return 'pulse';
    case 'gui':
    case 'edit':
      return 'ripple';
    case 'takeover':
    case 'wait':
      return 'breathe';
    default:
      return 'ring';
  }
}

function samplePixelIntensity(
  variant: PixelStatusVariant,
  x: number,
  y: number,
  t: number,
): number {
  const cx = 2;
  const cy = 2;
  const dx = x - cx;
  const dy = y - cy;
  const dist = Math.hypot(dx, dy);

  switch (variant) {
    case 'scan': {
      // Horizontal sweeping scanner beam with soft row falloff
      const beam = ((t * 2.6) % 6.5) - 0.75;
      const d = Math.abs(x - beam);
      if (d < 0.7) return 1 - d * 0.65;
      if (y === 2 && d < 1.5) return 0.35;
      return 0.08;
    }
    case 'pulse': {
      // Crisp equalizer / terminal heartbeat columns
      const phase = t * 4.2 + x * 0.85;
      const height = 1.2 + Math.sin(phase) * 1.15 + Math.cos(phase * 0.6) * 0.55;
      const fromBottom = 4 - y;
      if (fromBottom <= height) return 0.45 + (fromBottom / 4) * 0.55;
      return 0.08;
    }
    case 'ripple': {
      // Concentric wave expanding from center
      const wave = (t * 2.8) % 3.4;
      const ringDist = Math.abs(dist - wave);
      if (ringDist < 0.65) return 1 - ringDist * 1.1;
      return dist < 0.5 ? 0.35 : 0.08;
    }
    case 'breathe': {
      // Calm breathing inner 3x3 square for takeover / awaiting human
      const breath = 0.5 + 0.5 * Math.sin(t * 2.4);
      if (x >= 1 && x <= 3 && y >= 1 && y <= 3) {
        return dist < 0.5 ? 0.55 + breath * 0.45 : 0.25 + breath * 0.6;
      }
      return 0.07;
    }
    case 'ring':
    default: {
      // Smooth 5x5 perimeter orbit chase
      const perimeter: ReadonlyArray<readonly [number, number]> = [
        [1, 0], [2, 0], [3, 0],
        [4, 1], [4, 2], [4, 3],
        [3, 4], [2, 4], [1, 4],
        [0, 3], [0, 2], [0, 1],
      ];
      const idx = perimeter.findIndex(([px, py]) => px === x && py === y);
      if (idx === -1) {
        return dist < 0.5 ? 0.32 + 0.16 * Math.sin(t * 3.2) : 0.05;
      }
      const head = (t * 9.5) % perimeter.length;
      const delta = (head - idx + perimeter.length) % perimeter.length;
      if (delta < 3.6) return Math.max(0.12, 1 - delta / 3.6);
      return 0.12;
    }
  }
}

export interface PixelStatusMatrixProps {
  variant?: PixelStatusVariant;
  color?: string;
  size?: number;
  active?: boolean;
  className?: string;
}

/**
 * 5×5 crisp pixel status matrix driven by a lightweight rAF canvas with 0.85/frame phosphor decay.
 * Zero DOM churn per frame, full prefers-reduced-motion compliance.
 */
export function PixelStatusMatrix({
  variant = 'ring',
  color = '#60a5fa',
  size = 15,
  active = true,
  className,
}: PixelStatusMatrixProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const reducedMotion = useReducedMotion() ?? false;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);

    const grid = 5;
    const gap = Math.max(1, size * 0.08);
    const cell = (size - gap * (grid - 1)) / grid;
    const radius = Math.max(0.6, cell * 0.28);
    const trail = new Float32Array(grid * grid);

    const drawGrid = (values: Float32Array) => {
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, size, size);
      ctx.fillStyle = color;

      for (let y = 0; y < grid; y += 1) {
        for (let x = 0; x < grid; x += 1) {
          const v = Math.max(0.08, Math.min(1, values[y * grid + x]));
          ctx.globalAlpha = v;
          const px = x * (cell + gap);
          const py = y * (cell + gap);
          ctx.beginPath();
          if (typeof ctx.roundRect === 'function') {
            ctx.roundRect(px, py, cell, cell, radius);
          } else {
            ctx.rect(px, py, cell, cell);
          }
          ctx.fill();
        }
      }
      ctx.restore();
    };

    if (reducedMotion || !active) {
      for (let y = 0; y < grid; y += 1) {
        for (let x = 0; x < grid; x += 1) {
          trail[y * grid + x] = samplePixelIntensity(variant, x, y, 0.8);
        }
      }
      drawGrid(trail);
      return;
    }

    let rafId = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = (now - start) / 1000;
      for (let y = 0; y < grid; y += 1) {
        for (let x = 0; x < grid; x += 1) {
          const i = y * grid + x;
          const target = samplePixelIntensity(variant, x, y, t);
          trail[i] = Math.max(target, trail[i] * 0.85);
        }
      }
      drawGrid(trail);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [active, color, reducedMotion, size, variant]);

  return (
    <canvas
      ref={canvasRef}
      className={className ? `hi0-pixel-matrix ${className}` : 'hi0-pixel-matrix'}
      style={{ width: size, height: size }}
      aria-hidden="true"
    />
  );
}

const DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

export interface RollingNumberProps {
  value: string | number;
  className?: string;
}

/**
 * NumberFlow-style rolling digit wheels with tabular-nums stability.
 * Animates only compositor transform; falls back to instant text under prefers-reduced-motion.
 */
export function RollingNumber({ value, className }: RollingNumberProps) {
  const reducedMotion = useReducedMotion() ?? false;
  const text = String(value);

  if (reducedMotion) {
    return <span className={className ? `hi0-roll-num ${className}` : 'hi0-roll-num'}>{text}</span>;
  }

  const chars = Array.from(text);

  return (
    <span
      className={className ? `hi0-roll-num ${className}` : 'hi0-roll-num'}
      aria-label={text}
    >
      {chars.map((ch, idx) => {
        const digit = ch >= '0' && ch <= '9' ? Number(ch) : -1;
        // Anchor key from right for numeric stability when digit count changes (e.g. 9 -> 10)
        const rightIdx = chars.length - 1 - idx;
        if (digit < 0) {
          return (
            <span key={`s-${rightIdx}-${ch}`} className="hi0-roll-num__sep" aria-hidden="true">
              {ch}
            </span>
          );
        }
        return (
          <span key={`d-${rightIdx}`} className="hi0-roll-num__slot" aria-hidden="true">
            <motion.span
              className="hi0-roll-num__wheel"
              initial={false}
              animate={{ y: `${-digit * 10}%` }}
              transition={{ type: 'spring', stiffness: 360, damping: 32, mass: 0.72 }}
            >
              {DIGITS.map((d) => (
                <span key={d} className="hi0-roll-num__digit">
                  {d}
                </span>
              ))}
            </motion.span>
          </span>
        );
      })}
    </span>
  );
}

export interface MorphingLabelProps {
  text: string;
  className?: string;
  title?: string;
}

/**
 * Vertical-roll text swap with subtle 3px blur cross-fade for live Dynamic Island & button status changes.
 */
export function MorphingLabel({ text, className, title }: MorphingLabelProps) {
  const reducedMotion = useReducedMotion() ?? false;

  if (reducedMotion) {
    return (
      <span className={className} title={title ?? text}>
        {text}
      </span>
    );
  }

  return (
    <span className={className ? `hi0-morph-label ${className}` : 'hi0-morph-label'} title={title ?? text}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={text}
          className="hi0-morph-label__inner"
          initial={{ opacity: 0, y: 6, filter: 'blur(3px)' }}
          animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          exit={{ opacity: 0, y: -6, filter: 'blur(3px)' }}
          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
        >
          {text}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

/**
 * Shared gliding rail pill + single-icon magnetic tactile spring for Hi0 Dock.
 * - Neighbor icons stay 100% stationary (zero distracting wave).
 * - A single recessed highlight pill glides smoothly between hovered icons via damped spring.
 * - Only the hovered icon's inner glyph subtly tracks the pointer (±2.4px) and springs on press,
 *   keeping the outer button box rock-solid so tooltips anchor cleanly without jumping.
 * - Zero React re-renders, compositor-only transforms, auto-sleeps rAF when settled.
 */
export function useDockGlidingRail(dockRef: React.RefObject<HTMLElement | null>) {
  const reducedMotion = useReducedMotion() ?? false;

  useEffect(() => {
    const dock = dockRef.current;
    if (!dock || reducedMotion) return;

    const RAIL_SIZE = 46;
    const RAIL_STIFF = 480;
    const RAIL_DAMP = 34;
    const RAIL_MASS = 0.65;

    const ICON_STIFF = 420;
    const ICON_DAMP = 25;
    const ICON_MASS = 0.52;

    let activeEl: HTMLElement | null = null;
    let pressedEl: HTMLElement | null = null;
    let pointerX = 0;
    let pointerY = 0;
    let rafId = 0;
    let lastTime = 0;

    const rail = {
      x: 0,
      vx: 0,
      targetX: 0,
      opacity: 0,
      targetOpacity: 0,
      scale: 0.9,
      vScale: 0,
      targetScale: 0.9,
      initialized: false,
    };

    interface IconSpring {
      tx: number;
      vtx: number;
      ty: number;
      vty: number;
      s: number;
      vs: number;
    }
    const iconStates = new Map<HTMLElement, IconSpring>();

    const getRailEl = () => dock.querySelector<HTMLElement>('.hi0-dock__rail');

    const step = (now: number) => {
      const dt = Math.min(0.032, Math.max(0.004, (now - lastTime) / 1000));
      lastTime = now;
      let moving = false;

      // 1. Update gliding rail pill
      const railEl = getRailEl();
      if (railEl) {
        if (activeEl) {
          const dockRect = dock.getBoundingClientRect();
          const itemRect = activeEl.getBoundingClientRect();
          const nextX = itemRect.left - dockRect.left + (itemRect.width - RAIL_SIZE) / 2;
          if (!rail.initialized || rail.opacity < 0.04) {
            rail.x = nextX;
            rail.vx = 0;
            rail.initialized = true;
          }
          rail.targetX = nextX;
          rail.targetOpacity = 1;
          rail.targetScale = pressedEl === activeEl ? 0.95 : 1;
        } else {
          rail.targetOpacity = 0;
          rail.targetScale = 0.9;
        }

        const ax = (-RAIL_STIFF * (rail.x - rail.targetX) - RAIL_DAMP * rail.vx) / RAIL_MASS;
        rail.vx += ax * dt;
        rail.x += rail.vx * dt;

        const as = (-RAIL_STIFF * (rail.scale - rail.targetScale) - RAIL_DAMP * rail.vScale) / RAIL_MASS;
        rail.vScale += as * dt;
        rail.scale += rail.vScale * dt;

        const opRate = rail.targetOpacity > rail.opacity ? 18 : 14;
        rail.opacity += (rail.targetOpacity - rail.opacity) * Math.min(1, opRate * dt);

        if (
          Math.abs(rail.x - rail.targetX) > 0.08 ||
          Math.abs(rail.vx) > 0.4 ||
          Math.abs(rail.scale - rail.targetScale) > 0.002 ||
          Math.abs(rail.vScale) > 0.008 ||
          Math.abs(rail.opacity - rail.targetOpacity) > 0.008
        ) {
          moving = true;
        } else {
          rail.x = rail.targetX;
          rail.vx = 0;
          rail.scale = rail.targetScale;
          rail.vScale = 0;
          rail.opacity = rail.targetOpacity;
          if (rail.opacity === 0) rail.initialized = false;
        }

        railEl.style.transform = `translate3d(${rail.x.toFixed(2)}px, 0, 0) scale(${rail.scale.toFixed(4)})`;
        railEl.style.opacity = rail.opacity.toFixed(3);
      }

      // 2. Update ONLY active / settling single-icon magnetic springs (neighbors untouched)
      for (const [el, st] of Array.from(iconStates.entries())) {
        let targetTx = 0;
        let targetTy = 0;
        let targetS = 1;

        if (el === activeEl) {
          const rect = el.getBoundingClientRect();
          const cx = rect.left + rect.width / 2;
          const cy = rect.top + rect.height / 2;
          const nx = Math.max(-1, Math.min(1, (pointerX - cx) / (rect.width * 0.5)));
          const ny = Math.max(-1, Math.min(1, (pointerY - cy) / (rect.height * 0.5)));
          if (el === pressedEl) {
            targetTx = nx * 1.1;
            targetTy = 1.2;
            targetS = 0.91;
          } else {
            targetTx = nx * 2.4;
            targetTy = ny * 1.4 - 2.4;
            targetS = 1.07;
          }
        }

        const atx = (-ICON_STIFF * (st.tx - targetTx) - ICON_DAMP * st.vtx) / ICON_MASS;
        st.vtx += atx * dt;
        st.tx += st.vtx * dt;

        const aty = (-ICON_STIFF * (st.ty - targetTy) - ICON_DAMP * st.vty) / ICON_MASS;
        st.vty += aty * dt;
        st.ty += st.vty * dt;

        const as = (-ICON_STIFF * (st.s - targetS) - ICON_DAMP * st.vs) / ICON_MASS;
        st.vs += as * dt;
        st.s += st.vs * dt;

        const settled =
          Math.abs(st.tx - targetTx) < 0.04 &&
          Math.abs(st.vtx) < 0.2 &&
          Math.abs(st.ty - targetTy) < 0.04 &&
          Math.abs(st.vty) < 0.2 &&
          Math.abs(st.s - targetS) < 0.0015 &&
          Math.abs(st.vs) < 0.006;

        if (!settled) {
          moving = true;
          el.style.setProperty('--icon-tx', `${st.tx.toFixed(2)}px`);
          el.style.setProperty('--icon-ty', `${st.ty.toFixed(2)}px`);
          el.style.setProperty('--icon-scale', st.s.toFixed(4));
        } else if (el !== activeEl) {
          el.style.removeProperty('--icon-tx');
          el.style.removeProperty('--icon-ty');
          el.style.removeProperty('--icon-scale');
          iconStates.delete(el);
        } else {
          st.tx = targetTx;
          st.vtx = 0;
          st.ty = targetTy;
          st.vty = 0;
          st.s = targetS;
          st.vs = 0;
          el.style.setProperty('--icon-tx', `${targetTx.toFixed(2)}px`);
          el.style.setProperty('--icon-ty', `${targetTy.toFixed(2)}px`);
          el.style.setProperty('--icon-scale', targetS.toFixed(4));
        }
      }

      if (moving) {
        rafId = requestAnimationFrame(step);
      } else {
        rafId = 0;
      }
    };

    const wake = () => {
      if (!rafId) {
        lastTime = performance.now();
        rafId = requestAnimationFrame(step);
      }
    };

    const ensureIconState = (el: HTMLElement) => {
      if (!iconStates.has(el)) {
        iconStates.set(el, { tx: 0, vtx: 0, ty: 0, vty: 0, s: 1, vs: 0 });
      }
    };

    const onPointerMove = (ev: PointerEvent) => {
      pointerX = ev.clientX;
      pointerY = ev.clientY;
      const item = (ev.target as HTMLElement | null)?.closest<HTMLElement>('.hi0-dock__item') ?? null;
      const resolved = item && dock.contains(item) ? item : null;
      if (resolved !== activeEl) {
        activeEl = resolved;
        if (activeEl) ensureIconState(activeEl);
      }
      if (activeEl || iconStates.size > 0 || rail.opacity > 0) {
        wake();
      }
    };

    const onPointerDown = (ev: PointerEvent) => {
      const item = (ev.target as HTMLElement | null)?.closest<HTMLElement>('.hi0-dock__item') ?? null;
      if (item && dock.contains(item)) {
        pressedEl = item;
        activeEl = item;
        ensureIconState(item);
        wake();
      }
    };

    const onPointerUp = () => {
      if (pressedEl) {
        pressedEl = null;
        wake();
      }
    };

    const onPointerLeave = () => {
      activeEl = null;
      pressedEl = null;
      wake();
    };

    dock.addEventListener('pointermove', onPointerMove);
    dock.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    dock.addEventListener('pointerleave', onPointerLeave);

    return () => {
      dock.removeEventListener('pointermove', onPointerMove);
      dock.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      dock.removeEventListener('pointerleave', onPointerLeave);
      if (rafId) cancelAnimationFrame(rafId);
      const railEl = getRailEl();
      if (railEl) {
        railEl.style.opacity = '0';
      }
      for (const el of iconStates.keys()) {
        el.style.removeProperty('--icon-tx');
        el.style.removeProperty('--icon-ty');
        el.style.removeProperty('--icon-scale');
      }
      iconStates.clear();
    };
  }, [dockRef, reducedMotion]);
}

