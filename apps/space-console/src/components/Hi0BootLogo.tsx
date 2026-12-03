import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import { useI18n } from '../i18n';

export interface Hi0WordmarkProps {
  className?: string;
  style?: CSSProperties;
  'aria-label'?: string;
}

export interface Hi0BootLogoProps {
  /** Trigger playback whenever this transitions to true. */
  active?: boolean;
  /** Resolved light/dark surface theme for crisp Canvas ASCII ink matching. */
  theme?: 'light' | 'dark';
  /** Enable gentle procedural Web Audio foley (requires prior user gesture). */
  sound?: boolean;
  /** Playback rate multiplier (defaults to 0.75 for poised full-screen pacing). */
  speed?: number;
  /** Optional click-to-replay affordance. */
  replayOnClick?: boolean;
  className?: string;
  style?: CSSProperties;
  onComplete?: () => void;
}

export interface Hi0BootSplashProps {
  open: boolean;
  theme?: 'light' | 'dark';
  sound?: boolean;
  /** Pure white/black silent hold before the boot logo begins animating. */
  leadInMs?: number;
  /** Playback rate multiplier for the boot animation. */
  speed?: number;
  onDone: () => void;
}

const DURATION = 1.95;
const VB_X = -16.5;
const VB_W = 360;
const VB_H = 180;
const ZERO_CX = 237.5;
const ZERO_CY = 93.0;
const ZERO_OX = 37.5;
const ZERO_OY = 57.4;
const ZERO_OR = 36.2;
const ZERO_IX = 14.3;
const ZERO_IY = 34.2;
const ZERO_IR = 14.3;
const FONT_UNIT = 7.8;

const H_BUBBLES: ReadonlyArray<readonly [number, number, number, number, number, number, number]> = [
  [64, 136, 12.95, 0.02, 0.23, -1.4, 1.4],
  [64, 125, 12.65, 0.045, 0.22, 1.3, 0.8],
  [64, 114, 12.65, 0.07, 0.22, -1.2, 0.4],
  [64, 103, 12.65, 0.095, 0.22, 1.1, 0],
  [64, 93, 12.65, 0.12, 0.22, -1.1, 0],
  [64, 82, 12.65, 0.145, 0.22, 1.1, -0.4],
  [64, 71, 12.65, 0.17, 0.22, -1.2, -0.8],
  [64, 60, 12.65, 0.195, 0.23, 1.2, -1.1],
  [64, 50, 12.95, 0.22, 0.24, -0.9, -1.4],
  [75, 93, 11.50, 0.14, 0.21, 0, -1.3],
  [84, 93, 11.45, 0.17, 0.21, 0, 1.3],
  [93, 93, 11.45, 0.20, 0.21, 0, -1.2],
  [103, 93, 11.45, 0.23, 0.21, 0, 1.2],
  [112, 93, 11.45, 0.26, 0.21, 0, -1.2],
  [121, 93, 11.50, 0.28, 0.21, 0, 1.1],
  [132, 93, 12.65, 0.29, 0.22, 1.2, 0],
  [132, 82, 12.65, 0.315, 0.22, -1.1, -0.5],
  [132, 104, 12.65, 0.315, 0.22, 1.1, 0.5],
  [132, 71, 12.65, 0.34, 0.22, 1.2, -0.8],
  [132, 115, 12.65, 0.34, 0.22, -1.2, 0.8],
  [132, 60, 12.65, 0.365, 0.22, -1.0, -1.1],
  [132, 126, 12.65, 0.365, 0.22, 1.0, 1.1],
  [132, 50, 12.95, 0.39, 0.23, 0.9, -1.4],
  [132, 136, 12.95, 0.39, 0.23, -0.9, 1.4],
];

const I_BUBBLES: ReadonlyArray<readonly [number, number, number, number, number, number, number]> = [
  [172, 136, 12.15, 0.44, 0.24, -1.4, 1.6],
  [172, 123, 12.1, 0.48, 0.23, 1.3, 0.8],
  [172, 110, 12.1, 0.52, 0.23, -1.2, 0],
  [172, 97, 12.1, 0.56, 0.23, 1.2, -0.7],
  [172, 84, 12.15, 0.60, 0.24, 0.5, -1.4],
];

const SPARSE_POOL = ['.', ':', '+', '-', '/'];
const CODE_POOL = ['0', '1', '#', '=', '+', '/', 'x', '8'];
const SHADE_RAMP = ['░', '▒', '▓', '█'];

const H_PATH_D =
  'M 52 50 A 12 12 0 0 1 76 50 L 76 73 Q 76 82 85 82 L 111 82 Q 120 82 120 73 L 120 50 A 12 12 0 0 1 144 50 L 144 136 A 12 12 0 0 1 120 136 L 120 113 Q 120 104 111 104 L 85 104 Q 76 104 76 113 L 76 136 A 12 12 0 0 1 52 136 Z';

const ZERO_PATH_D =
  'M 200 71.8 A 36.2 36.2 0 0 1 236.2 35.6 L 238.8 35.6 A 36.2 36.2 0 0 1 275 71.8 L 275 114.2 A 36.2 36.2 0 0 1 238.8 150.4 L 236.2 150.4 A 36.2 36.2 0 0 1 200 114.2 Z M 223.2 73.1 A 14.3 14.3 0 0 1 251.8 73.1 L 251.8 112.9 A 14.3 14.3 0 0 1 223.2 112.9 Z';

const BUBBLE_NOTES = [294, 330, 370, 415, 440, 494, 523, 587];
const H_SFX_INDICES: Record<number, number> = { 0: 0, 2: 1, 5: 2, 10: 3, 15: 4, 19: 5 };
const I_SFX_INDICES: Record<number, number> = { 0: 6, 2: 7 };

let sharedBootAudioCtx: AudioContext | null = null;
function getBootAudioCtx(): AudioContext | null {
  try {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    if (!sharedBootAudioCtx) sharedBootAudioCtx = new Ctor();
    if (sharedBootAudioCtx.state === 'suspended') void sharedBootAudioCtx.resume();
    return sharedBootAudioCtx;
  } catch {
    return null;
  }
}

/** Call inside a user click gesture so delayed boot foley plays cleanly without autoplay blocks. */
export function unlockBootAudio(): void {
  getBootAudioCtx();
}

function playBootBubble(noteIdx: number) {
  const ctx = getBootAudioCtx();
  if (!ctx) return;
  const t = ctx.currentTime;
  const f = BUBBLE_NOTES[noteIdx % BUBBLE_NOTES.length];
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(f * 0.82, t);
  osc.frequency.exponentialRampToValueAtTime(f * 1.28, t + 0.038);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.linearRampToValueAtTime(0.024, t + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.048);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(t);
  osc.stop(t + 0.055);
}

function playBootBallPop() {
  const ctx = getBootAudioCtx();
  if (!ctx) return;
  const t = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(310, t);
  osc.frequency.exponentialRampToValueAtTime(790, t + 0.06);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.linearRampToValueAtTime(0.05, t + 0.009);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.085);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(t);
  osc.stop(t + 0.095);

  const bell = ctx.createOscillator();
  const bellGain = ctx.createGain();
  bell.type = 'triangle';
  bell.frequency.setValueAtTime(1046.5, t + 0.06);
  bellGain.gain.setValueAtTime(0.0001, t + 0.06);
  bellGain.gain.linearRampToValueAtTime(0.02, t + 0.072);
  bellGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
  bell.connect(bellGain);
  bellGain.connect(ctx.destination);
  bell.start(t + 0.06);
  bell.stop(t + 0.26);
}

function playBootAsciiTick(stepIdx: number) {
  const ctx = getBootAudioCtx();
  if (!ctx) return;
  const t = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'triangle';
  const f = 1480 + (stepIdx % 6) * 170;
  osc.frequency.setValueAtTime(f, t);
  osc.frequency.exponentialRampToValueAtTime(f * 0.72, t + 0.017);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.linearRampToValueAtTime(0.01, t + 0.003);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.021);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(t);
  osc.stop(t + 0.024);
}

function playBootResolveChime() {
  const ctx = getBootAudioCtx();
  if (!ctx) return;
  const t = ctx.currentTime;
  [523.25, 783.99].forEach((freq, idx) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, t + idx * 0.028);
    gain.gain.setValueAtTime(0.0001, t + idx * 0.028);
    gain.gain.linearRampToValueAtTime(0.02, t + idx * 0.028 + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + idx * 0.028 + 0.34);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t + idx * 0.028);
    osc.stop(t + idx * 0.028 + 0.36);
  });
}

/**
 * Canonical Hi0 OS v2 static brand wordmark (matches docs/design/brand/hi0-logo.svg 1:1).
 */
export function Hi0Wordmark({ className, style, 'aria-label': ariaLabel = 'Hi0' }: Hi0WordmarkProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="44 26 239 134"
      fill="none"
      role="img"
      aria-label={ariaLabel}
      className={className}
      style={style}
    >
      <g fill="currentColor">
        <path d={H_PATH_D} />
        <rect x="160" y="72" width="24" height="76" rx="12" />
        <circle cx="172" cy="48.5" r="13.5" />
        <path fillRule="evenodd" d={ZERO_PATH_D} />
      </g>
    </svg>
  );
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - clamp(t, 0, 1), 3);
}

function hash01(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

function noise2D(x: number, y: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  return lerp(
    lerp(hash01(xi * 57 + yi * 131), hash01((xi + 1) * 57 + yi * 131), u),
    lerp(hash01(xi * 57 + (yi + 1) * 131), hash01((xi + 1) * 57 + (yi + 1) * 131), u),
    v,
  );
}

function springPop(lt: number, dur: number): number {
  if (lt <= 0) return 0;
  const p = lt / dur;
  if (p >= 1.6) return 1;
  const zeta = 0.46;
  const w = 10.2;
  const wd = w * Math.sqrt(1 - zeta * zeta);
  return Math.max(
    0,
    1 - Math.exp(-zeta * w * p) * (Math.cos(wd * p) + (zeta / Math.sqrt(1 - zeta * zeta)) * Math.sin(wd * p)),
  );
}

function sdRoundedRect(px: number, py: number, hx: number, hy: number, r: number): number {
  const qx = Math.abs(px) - (hx - r);
  const qy = Math.abs(py) - (hy - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

interface AsciiCell {
  x: number;
  y: number;
  seed: number;
  tAppear: number;
  tSolid: number;
}

const ASCII_CELLS: readonly AsciiCell[] = (() => {
  const colStep = FONT_UNIT * 0.6;
  const rowStep = FONT_UNIT * 0.94;
  const cellMargin = Math.hypot(colStep * 0.5, rowStep * 0.5) + 0.8;
  const halfC = Math.ceil((ZERO_OX + cellMargin) / colStep);
  const halfR = Math.ceil((ZERO_OY + cellMargin) / rowStep);
  const raw: Array<{ x: number; y: number; d: number; seed: number }> = [];
  let minD = Infinity;
  let maxD = -Infinity;

  for (let r = -halfR; r <= halfR; r++) {
    for (let c = -halfC; c <= halfC; c++) {
      const dx = c * colStep;
      const dy = r * rowStep;
      const x = ZERO_CX + dx;
      const y = ZERO_CY + dy;
      if (sdRoundedRect(dx, dy, ZERO_OX, ZERO_OY, ZERO_OR) > cellMargin) continue;
      if (sdRoundedRect(dx, dy, ZERO_IX, ZERO_IY, ZERO_IR) < -cellMargin) continue;
      const d = (dx / ZERO_OX) * 0.52 + (dy / ZERO_OY) * 0.48 + (noise2D(x * 0.09, y * 0.09) - 0.5) * 0.1;
      if (d < minD) minD = d;
      if (d > maxD) maxD = d;
      raw.push({ x, y, d, seed: (r + 50) * 89 + (c + 50) * 37 });
    }
  }

  return raw.map((it) => {
    const nd = (it.d - minD) / Math.max(1e-4, maxD - minD);
    return {
      x: it.x,
      y: it.y,
      seed: it.seed,
      tAppear: 0.94 + nd * 0.36 + (hash01(it.seed) - 0.5) * 0.036,
      tSolid: 1.18 + nd * 0.36 + hash01(it.seed + 19) * 0.055,
    };
  });
})();

/**
 * Hi0 OS v2 signature boot logo animation:
 * Gooey metaball Hi -> elastic i-dot pop with restrained Switch-2 apex glint ->
 * single-layer native monochrome ASCII shade-block progression (░▒▓█) -> pure rounded 0.
 */
export function Hi0BootLogo({
  active = true,
  theme = 'light',
  sound = false,
  speed = 0.75,
  replayOnClick = true,
  className = '',
  style,
  onComplete,
}: Hi0BootLogoProps) {
  const uid = useId().replace(/:/g, '');
  const gooId = `hi0-goo-${uid}`;
  const iridId = `hi0-irid-${uid}`;
  const hPathId = `hi0-h-${uid}`;

  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hGooRef = useRef<SVGGElement>(null);
  const hBubbleRefs = useRef<Array<SVGCircleElement | null>>([]);
  const iStemRef = useRef<SVGGElement>(null);
  const iBubbleRefs = useRef<Array<SVGCircleElement | null>>([]);
  const neck1Ref = useRef<SVGCircleElement>(null);
  const neck2Ref = useRef<SVGCircleElement>(null);
  const ballGooRef = useRef<SVGEllipseElement>(null);
  const crispHRef = useRef<SVGGElement>(null);
  const crispIRef = useRef<SVGGElement>(null);
  const crispBallRef = useRef<SVGGElement>(null);
  const ballBaseRef = useRef<SVGEllipseElement>(null);
  const ballAccentRef = useRef<SVGEllipseElement>(null);
  const ballIridRef = useRef<SVGEllipseElement>(null);

  const themeRef = useRef(theme);
  themeRef.current = theme;
  const soundRef = useRef(sound);
  soundRef.current = sound;
  const speedRef = useRef(speed);
  speedRef.current = speed;
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  const replayFnRef = useRef<(() => void) | null>(null);
  const currentTimeRef = useRef(0);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let startMs = 0;
    let completed = false;
    let cssW = 260;
    let cssH = 130;
    let dpr = Math.min(3, window.devicePixelRatio || 1);
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const triggeredSfx = new Set<string>();
    const fireSfx = (key: string, fn: () => void) => {
      if (!soundRef.current || reduced || triggeredSfx.has(key)) return;
      triggeredSfx.add(key);
      fn();
    };

    const syncSize = () => {
      const rect = wrap.getBoundingClientRect();
      cssW = Math.max(1, rect.width);
      cssH = Math.max(1, rect.height);
      dpr = Math.min(3, window.devicePixelRatio || 1);
      const tw = Math.round(cssW * dpr);
      const th = Math.round(cssH * dpr);
      if (canvas.width !== tw || canvas.height !== th) {
        canvas.width = tw;
        canvas.height = th;
      }
    };

    const fillZero = (sx: number, sy: number, col: string) => {
      const cx = (ZERO_CX - VB_X) * sx;
      const cy = ZERO_CY * sy;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.roundRect(cx - ZERO_OX * sx, cy - ZERO_OY * sy, ZERO_OX * 2 * sx, ZERO_OY * 2 * sy, ZERO_OR * sx);
      ctx.roundRect(cx - ZERO_IX * sx, cy - ZERO_IY * sy, ZERO_IX * 2 * sx, ZERO_IY * 2 * sy, ZERO_IR * sx);
      ctx.fill('evenodd');
    };

    const renderZero = (t: number) => {
      const sx = cssW / VB_W;
      const sy = cssH / VB_H;
      const isDark = themeRef.current === 'dark';
      const ink = isDark ? [239, 242, 247] : [27, 30, 37];
      const mid = isDark ? [152, 160, 174] : [112, 118, 132];
      const inkHex = isDark ? '#EFF2F7' : '#1B1E25';

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);

      if (reduced) {
        const op = smoothstep(0, 0.45, t);
        if (op > 0.01) fillZero(sx, sy, `rgba(${ink[0]},${ink[1]},${ink[2]},${op.toFixed(3)})`);
        ctx.restore();
        return;
      }
      if (t < 0.92) {
        ctx.restore();
        return;
      }
      if (t >= 1.74) {
        fillZero(sx, sy, inkHex);
        ctx.restore();
        return;
      }

      const cx = (ZERO_CX - VB_X) * sx;
      const cy = ZERO_CY * sy;
      ctx.beginPath();
      ctx.roundRect(cx - ZERO_OX * sx, cy - ZERO_OY * sy, ZERO_OX * 2 * sx, ZERO_OY * 2 * sy, ZERO_OR * sx);
      ctx.roundRect(cx - ZERO_IX * sx, cy - ZERO_IY * sy, ZERO_IX * 2 * sx, ZERO_IY * 2 * sy, ZERO_IR * sx);
      ctx.clip('evenodd');

      const cellW = FONT_UNIT * 0.6 * sx;
      const cellH = FONT_UNIT * 0.94 * sy;
      ctx.font = `800 ${(FONT_UNIT * sy).toFixed(2)}px ui-monospace, "SF Mono", "JetBrains Mono", Menlo, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const seal = smoothstep(1.60, 1.74, t);
      if (seal < 0.995) {
        const solidRects: Array<[number, number, number, number]> = [];
        for (let i = 0; i < ASCII_CELLS.length; i++) {
          const cell = ASCII_CELLS[i];
          const lt = t - cell.tAppear;
          if (lt <= 0) continue;
          const st = t - cell.tSolid;
          const bucket = Math.floor(lt * 24);
          let ch = '';
          let isSolidBlock = false;
          let tone = 0;
          let alpha = smoothstep(0, 0.09, lt);

          if (st < 0) {
            if (lt < 0.09) {
              ch = SPARSE_POOL[Math.floor(hash01(cell.seed + bucket * 7.1) * SPARSE_POOL.length)];
              tone = 0.25;
            } else {
              ch = CODE_POOL[Math.floor(hash01(cell.seed + bucket * 13.7) * CODE_POOL.length)];
              tone = 0.65;
            }
          } else {
            const sp = clamp(st / 0.16, 0, 1);
            const shadeIdx = Math.min(3, Math.floor(sp * 4));
            if (shadeIdx === 3) {
              isSolidBlock = true;
              tone = 1;
            } else {
              ch = SHADE_RAMP[shadeIdx];
              tone = lerp(0.72, 0.96, sp);
            }
            alpha = 1;
          }
          const px = (cell.x - VB_X) * sx;
          const py = cell.y * sy;
          if (isSolidBlock) {
            const rx = Math.floor(px - cellW * 0.5) - 1;
            const ry = Math.floor(py - cellH * 0.5) - 1;
            const rw = Math.ceil(cellW) + 3;
            const rh = Math.ceil(cellH) + 3;
            solidRects.push([rx, ry, rw, rh]);
          } else {
            ctx.fillStyle = `rgba(${Math.round(lerp(mid[0], ink[0], tone))},${Math.round(lerp(mid[1], ink[1], tone))},${Math.round(lerp(mid[2], ink[2], tone))},${alpha.toFixed(3)})`;
            ctx.fillText(ch, px, py);
          }
        }
        // Paint all locked solid cells in one single integer-snapped merged path so zero grid hairlines can ever form
        if (solidRects.length > 0) {
          ctx.fillStyle = inkHex;
          ctx.beginPath();
          for (let i = 0; i < solidRects.length; i++) {
            const [rx, ry, rw, rh] = solidRects[i];
            ctx.rect(rx, ry, rw, rh);
          }
          ctx.fill();
        }
      }
      if (seal > 0.005) {
        fillZero(sx, sy, `rgba(${ink[0]},${ink[1]},${ink[2]},${seal.toFixed(3)})`);
      }
      ctx.restore();
    };

    const renderFrame = (t: number) => {
      currentTimeRef.current = t;
      const hGoo = hGooRef.current;
      const iStem = iStemRef.current;
      const neck1 = neck1Ref.current;
      const neck2 = neck2Ref.current;
      const ballGoo = ballGooRef.current;
      const crispH = crispHRef.current;
      const crispI = crispIRef.current;
      const crispBall = crispBallRef.current;
      const ballBase = ballBaseRef.current;
      const ballAccent = ballAccentRef.current;
      const ballIrid = ballIridRef.current;
      if (!hGoo || !iStem || !neck1 || !neck2 || !ballGoo || !crispH || !crispI || !crispBall || !ballBase || !ballAccent || !ballIrid) {
        return;
      }

      if (reduced) {
        const op = smoothstep(0, 0.45, t).toFixed(3);
        hGoo.setAttribute('opacity', '0');
        iStem.setAttribute('opacity', '0');
        ballGoo.setAttribute('opacity', '0');
        neck1.setAttribute('r', '0');
        neck2.setAttribute('r', '0');
        crispH.setAttribute('opacity', op);
        crispI.setAttribute('opacity', op);
        crispBall.setAttribute('opacity', op);
        ballAccent.setAttribute('opacity', '0');
        ballIrid.setAttribute('opacity', '0');
        renderZero(t);
        return;
      }

      const hDone = t >= 0.66;
      hGoo.setAttribute('opacity', hDone ? '0' : '1');
      crispH.setAttribute('opacity', smoothstep(0.58, 0.66, t).toFixed(3));
      if (!hDone) {
        for (let i = 0; i < H_BUBBLES.length; i++) {
          const el = hBubbleRefs.current[i];
          if (!el) continue;
          const [x, y, r, t0, dur, jx, jy] = H_BUBBLES[i];
          const lt = t - t0;
          if (lt <= 0) {
            el.setAttribute('r', '0');
            continue;
          }
          if (H_SFX_INDICES[i] !== undefined) {
            const noteIdx = H_SFX_INDICES[i];
            fireSfx(`h-${noteIdx}`, () => playBootBubble(noteIdx));
          }
          const s = springPop(lt, dur);
          const settle = easeOutCubic(clamp(lt / (dur * 1.05), 0, 1));
          el.setAttribute('cx', (x + jx * (1 - settle)).toFixed(2));
          el.setAttribute('cy', (y + jy * (1 - settle)).toFixed(2));
          el.setAttribute('r', (r * s).toFixed(2));
        }
      }

      let sx = 1;
      let sy = 1;
      if (t >= 0.70 && t < 0.805) {
        const q = Math.sin(smoothstep(0.70, 0.805, t) * Math.PI * 0.5);
        sy = lerp(1, 0.84, q);
        sx = lerp(1, 1.14, q);
      } else if (t >= 0.805 && t < 1.16) {
        const dt = t - 0.805;
        sy = 1 + Math.exp(-dt * 11.5) * (0.11 * Math.sin(dt * 26) - 0.14 * Math.cos(dt * 20));
        sx = 1 / Math.max(0.84, sy);
      }
      const tr = `translate(172 148) scale(${sx.toFixed(4)} ${sy.toFixed(4)}) translate(-172 -148)`;
      iStem.setAttribute('transform', tr);
      crispI.setAttribute('transform', tr);

      const iDone = t >= 1.02;
      iStem.setAttribute('opacity', iDone ? '0' : '1');
      crispI.setAttribute('opacity', smoothstep(0.94, 1.02, t).toFixed(3));
      if (!iDone) {
        for (let i = 0; i < I_BUBBLES.length; i++) {
          const el = iBubbleRefs.current[i];
          if (!el) continue;
          const [x, y, r, t0, dur, jx, jy] = I_BUBBLES[i];
          const lt = t - t0;
          if (lt <= 0) {
            el.setAttribute('r', '0');
            continue;
          }
          if (I_SFX_INDICES[i] !== undefined) {
            const noteIdx = I_SFX_INDICES[i];
            fireSfx(`i-${noteIdx}`, () => playBootBubble(noteIdx));
          }
          const s = springPop(lt, dur);
          const settle = easeOutCubic(clamp(lt / (dur * 1.05), 0, 1));
          el.setAttribute('cx', (x + jx * (1 - settle)).toFixed(2));
          el.setAttribute('cy', (y + jy * (1 - settle)).toFixed(2));
          el.setAttribute('r', (r * s).toFixed(2));
        }
      }

      if (t < 0.795) {
        ballGoo.setAttribute('rx', '0');
        ballGoo.setAttribute('ry', '0');
        ballGoo.setAttribute('opacity', '0');
        neck1.setAttribute('r', '0');
        neck2.setAttribute('r', '0');
        crispBall.setAttribute('opacity', '0');
        ballAccent.setAttribute('opacity', '0');
        ballIrid.setAttribute('opacity', '0');
      } else {
        fireSfx('ball-pop', playBootBallPop);
        const dt = t - 0.795;
        let by = 48.5;
        let rx = 13.5;
        let ry = 13.5;
        if (dt < 0.155) {
          const p = dt / 0.155;
          const stretch = Math.sin(p * Math.PI);
          const rg = easeOutCubic(clamp(p * 1.45, 0, 1));
          by = lerp(85, 33, 1 - Math.pow(1 - p, 2.7));
          rx = 13.5 * rg * (1 - 0.19 * stretch);
          ry = 13.5 * rg * (1 + 0.26 * stretch);
        } else if (dt < 0.44) {
          const p = (dt - 0.155) / 0.285;
          const sq = Math.exp(-Math.pow((p - 0.44) / 0.18, 2)) * 0.11;
          by = 48.5 + -15.5 * Math.exp(-p * 5.2) * Math.cos(p * Math.PI * 2.15);
          rx = 13.5 * (1 + sq);
          ry = 13.5 * (1 - sq * 0.9);
        }
        if (dt < 0.092) {
          const sp = dt / 0.092;
          const ns = Math.sin(sp * Math.PI) * (1 - sp * 0.55);
          const topY = 148 - 76 * sy + 12;
          neck1.setAttribute('cy', lerp(topY, by, 0.34).toFixed(2));
          neck1.setAttribute('r', Math.max(0, 8.8 * ns).toFixed(2));
          neck2.setAttribute('cy', lerp(topY, by, 0.66).toFixed(2));
          neck2.setAttribute('r', Math.max(0, 7.4 * ns * (1 - sp * 0.4)).toFixed(2));
        } else {
          neck1.setAttribute('r', '0');
          neck2.setAttribute('r', '0');
        }

        const crispOn = dt >= 0.10;
        ballGoo.setAttribute('cy', by.toFixed(2));
        ballGoo.setAttribute('rx', crispOn ? '0' : rx.toFixed(2));
        ballGoo.setAttribute('ry', crispOn ? '0' : ry.toFixed(2));
        ballGoo.setAttribute('opacity', crispOn ? '0' : '1');
        crispBall.setAttribute('opacity', crispOn ? '1' : '0');
        [ballBase, ballAccent, ballIrid].forEach((el) => {
          el.setAttribute('cy', by.toFixed(2));
          el.setAttribute('rx', rx.toFixed(2));
          el.setAttribute('ry', ry.toFixed(2));
        });
        const env = smoothstep(0.09, 0.16, dt) * (1 - smoothstep(0.20, 0.42, dt));
        ballAccent.setAttribute('opacity', (env * 0.56).toFixed(3));
        ballIrid.setAttribute('opacity', (env * 0.44).toFixed(3));
      }

      for (let k = 0; k < 8; k++) {
        if (t >= 0.97 + k * 0.068) fireSfx(`ascii-${k}`, () => playBootAsciiTick(k));
      }
      if (t >= 1.72) fireSfx('resolve', playBootResolveChime);

      renderZero(t);
    };

    const effectiveDuration = reduced ? 0.55 : DURATION;
    const tick = (now: number) => {
      if (!startMs) startMs = now;
      const rate = reduced ? 1 : Math.max(0.1, speedRef.current);
      const t = Math.min(effectiveDuration, ((now - startMs) / 1000) * rate);
      renderFrame(t);
      if (t < effectiveDuration) {
        rafId = requestAnimationFrame(tick);
      } else if (!completed) {
        completed = true;
        onCompleteRef.current?.();
      }
    };

    const startPlayback = () => {
      cancelAnimationFrame(rafId);
      startMs = 0;
      completed = false;
      triggeredSfx.clear();
      syncSize();
      renderFrame(0);
      rafId = requestAnimationFrame(tick);
    };

    replayFnRef.current = startPlayback;

    const ro = new ResizeObserver(() => {
      syncSize();
      renderFrame(currentTimeRef.current);
    });
    ro.observe(wrap);

    if (active) {
      startPlayback();
    } else {
      syncSize();
      renderFrame(DURATION);
    }

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      replayFnRef.current = null;
    };
  }, [active]);

  // Repaint Canvas ink cleanly when light/dark theme flips after playback settles
  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    if (currentTimeRef.current < DURATION) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const rect = wrap.getBoundingClientRect();
    const cssW = Math.max(1, rect.width);
    const cssH = Math.max(1, rect.height);
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const sx = cssW / VB_W;
    const sy = cssH / VB_H;
    const cx = (ZERO_CX - VB_X) * sx;
    const cy = ZERO_CY * sy;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    ctx.fillStyle = theme === 'dark' ? '#EFF2F7' : '#1B1E25';
    ctx.beginPath();
    ctx.roundRect(cx - ZERO_OX * sx, cy - ZERO_OY * sy, ZERO_OX * 2 * sx, ZERO_OY * 2 * sy, ZERO_OR * sx);
    ctx.roundRect(cx - ZERO_IX * sx, cy - ZERO_IY * sy, ZERO_IX * 2 * sx, ZERO_IY * 2 * sy, ZERO_IR * sx);
    ctx.fill('evenodd');
    ctx.restore();
  }, [theme]);

  return (
    <div
      ref={wrapRef}
      className={className}
      role="img"
      aria-label="Hi0"
      onClick={replayOnClick ? () => replayFnRef.current?.() : undefined}
      style={{
        position: 'relative',
        color: theme === 'dark' ? '#EFF2F7' : '#1B1E25',
        cursor: replayOnClick ? 'pointer' : undefined,
        ['--hi0-boot-accent' as string]: theme === 'dark' ? '#3888F0' : '#1868C4',
        ...style,
      }}
    >
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block', pointerEvents: 'none' }}
      />
      <svg
        viewBox="-16.5 0 360 180"
        aria-hidden="true"
        focusable="false"
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          display: 'block',
          overflow: 'visible',
          pointerEvents: 'none',
        }}
      >
        <defs>
          <filter id={gooId} x="-22%" y="-22%" width="144%" height="144%" colorInterpolationFilters="sRGB">
            <feGaussianBlur in="SourceGraphic" stdDeviation="4.6" result="blur" />
            <feColorMatrix
              in="blur"
              type="matrix"
              values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 26 -12.6"
              result="goo"
            />
          </filter>
          <linearGradient id={iridId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#42b9ff" />
            <stop offset="35%" stopColor="#7f9cff" />
            <stop offset="70%" stopColor="#d78bf9" />
            <stop offset="100%" stopColor="#f89ec4" />
          </linearGradient>
          <path id={hPathId} d={H_PATH_D} />
        </defs>

        <g filter={`url(#${gooId})`}>
          <rect x="24" y="8" width="190" height="164" fill="none" opacity="0" />
          <g ref={hGooRef} fill="currentColor">
            {H_BUBBLES.map((_, idx) => (
              <circle
                key={idx}
                ref={(el) => {
                  hBubbleRefs.current[idx] = el;
                }}
                r="0"
              />
            ))}
          </g>
          <g fill="currentColor">
            <g ref={iStemRef}>
              {I_BUBBLES.map((_, idx) => (
                <circle
                  key={idx}
                  ref={(el) => {
                    iBubbleRefs.current[idx] = el;
                  }}
                  r="0"
                />
              ))}
            </g>
            <circle ref={neck1Ref} cx="172" cy="80" r="0" />
            <circle ref={neck2Ref} cx="172" cy="72" r="0" />
            <ellipse ref={ballGooRef} cx="172" cy="84" rx="0" ry="0" opacity="0" />
          </g>
        </g>

        <g ref={crispHRef} fill="currentColor" opacity="0">
          <use href={`#${hPathId}`} />
        </g>
        <g ref={crispIRef} fill="currentColor" opacity="0">
          <rect x="160" y="72" width="24" height="76" rx="12" />
        </g>
        <g ref={crispBallRef} opacity="0">
          <ellipse ref={ballBaseRef} cx="172" cy="48.5" rx="13.5" ry="13.5" fill="currentColor" />
          <ellipse ref={ballAccentRef} cx="172" cy="48.5" rx="13.5" ry="13.5" fill="var(--hi0-boot-accent)" opacity="0" />
          <ellipse ref={ballIridRef} cx="172" cy="48.5" rx="13.5" ry="13.5" fill={`url(#${iridId})`} opacity="0" />
        </g>
      </svg>
    </div>
  );
}

/**
 * Full-screen pure white / pure black boot splash played once right after completing Onboarding:
 * holds a calm blank white/black breath, then plays the signature Hi0 animation at 0.75x
 * before lifting smoothly into the live Hi0 OS desktop. Escape skips cleanly without accidental click-dismiss.
 */
export function Hi0BootSplash({
  open,
  theme = 'light',
  sound = true,
  leadInMs = 700,
  speed = 0.75,
  onDone,
}: Hi0BootSplashProps) {
  const { t } = useI18n();
  const [bootStarted, setBootStarted] = useState(false);
  const [exiting, setExiting] = useState(false);
  const exitingRef = useRef(false);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  const timersRef = useRef<number[]>([]);

  const beginExit = (durationMs: number) => {
    if (exitingRef.current) return;
    exitingRef.current = true;
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
    setExiting(true);
    const id = window.setTimeout(() => {
      doneRef.current();
    }, durationMs);
    timersRef.current.push(id);
  };

  useEffect(() => {
    if (!open) {
      exitingRef.current = false;
      setBootStarted(false);
      setExiting(false);
      return;
    }
    exitingRef.current = false;
    setBootStarted(false);
    setExiting(false);

    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const waitMs = reduced ? Math.min(260, leadInMs) : leadInMs;
    const startId = window.setTimeout(() => {
      if (!exitingRef.current) setBootStarted(true);
    }, waitMs);
    timersRef.current.push(startId);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') beginExit(260);
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      timersRef.current.forEach((id) => window.clearTimeout(id));
      timersRef.current = [];
    };
  }, [open, leadInMs]);

  if (!open) return null;

  const isDark = theme === 'dark';

  const handleComplete = () => {
    if (exitingRef.current) return;
    const holdId = window.setTimeout(() => {
      beginExit(460);
    }, 520);
    timersRef.current.push(holdId);
  };

  return (
    <div
      role="status"
      aria-label={t('desktop.boot.welcomeAria')}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9600,
        display: 'grid',
        placeItems: 'center',
        background: isDark ? '#000000' : '#FFFFFF',
        opacity: exiting ? 0 : 1,
        pointerEvents: exiting ? 'none' : 'auto',
        transition: 'opacity 440ms ease',
      }}
    >
      <div
        style={{
          width: 'min(580px, 78vw)',
          aspectRatio: '2 / 1',
          transform: exiting ? 'translateY(-16px) scale(0.955)' : 'translateY(0) scale(1)',
          opacity: exiting ? 0 : 1,
          transition: 'transform 460ms cubic-bezier(0.22, 1, 0.36, 1), opacity 380ms ease',
          willChange: 'transform, opacity',
        }}
      >
        {bootStarted ? (
          <Hi0BootLogo
            active
            theme={theme}
            sound={sound}
            speed={speed}
            replayOnClick={false}
            onComplete={handleComplete}
            className="hi0-boot-splash-logo"
            style={{ width: '100%', height: '100%' }}
          />
        ) : null}
      </div>
    </div>
  );
}
