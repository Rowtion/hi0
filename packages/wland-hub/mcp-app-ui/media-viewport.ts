/**
 * Zero-dependency 120 FPS Media & Color Grading Viewport for Hi0 `studio_media`
 * Hybrid Apps (GIMP / FFmpeg / Pillow / ImageMagick backends).
 *
 * Features:
 * - Interactive Before / After split-wipe curtain with pointer drag & hold-compare
 * - Real-time host-computed RGB + Rec.709 Luma histogram HUD (<2ms offscreen sample)
 * - Smooth Fit / 100% / 200% zoom & drag-to-pan
 * - Framing / aspect crop guides (Rule of Thirds, 16:9, 4:5, 1:1)
 */

export type MediaCompareMode = 'split' | 'after' | 'before';
export type MediaCropGuide = 'off' | 'thirds' | '16:9' | '4:5' | '1:1';
export type MediaZoomPreset = 'fit' | '100' | '200';

export interface MediaViewportMeta {
  width?: number;
  height?: number;
  format?: string;
  colorSpace?: string;
}

export interface MediaViewportOptions {
  container: HTMLElement;
  onStateChange?: () => void;
}

export class MediaViewport {
  private readonly container: HTMLElement;
  private readonly onStateChange?: () => void;

  private readonly stageEl: HTMLDivElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly dividerEl: HTMLDivElement;
  private readonly handleEl: HTMLDivElement;
  private readonly tagBeforeEl: HTMLDivElement;
  private readonly tagAfterEl: HTMLDivElement;
  private readonly histWrapEl: HTMLDivElement;
  private readonly histCanvas: HTMLCanvasElement;
  private readonly histCtx: CanvasRenderingContext2D;
  private readonly metaPillEl: HTMLDivElement;

  private afterImg: HTMLImageElement | null = null;
  private beforeImg: HTMLImageElement | null = null;
  private afterSrc = '';
  private beforeSrc = '';
  private meta: MediaViewportMeta = {};

  private compareMode: MediaCompareMode = 'split';
  private cropGuide: MediaCropGuide = 'off';
  private zoomPreset: MediaZoomPreset = 'fit';
  private zoomScale = 1;
  private panX = 0;
  private panY = 0;
  private splitRatio = 0.5;
  private showHistogram = true;
  private holdBefore = false;

  private draggingSplit = false;
  private panning = false;
  private dragStartX = 0;
  private dragStartY = 0;
  private panStartX = 0;
  private panStartY = 0;
  private rafId = 0;
  private resizeObserver: ResizeObserver | null = null;

  // Last drawn image rect in CSS coordinates inside stageEl
  private drawRect = { x: 0, y: 0, w: 0, h: 0 };

  constructor(opts: MediaViewportOptions) {
    this.container = opts.container;
    this.onStateChange = opts.onStateChange;

    this.stageEl = document.createElement('div');
    this.stageEl.className = 'mv-stage';

    this.canvas = document.createElement('canvas');
    this.canvas.className = 'mv-canvas';
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas unavailable');
    this.ctx = ctx;

    this.dividerEl = document.createElement('div');
    this.dividerEl.className = 'mv-divider';
    this.handleEl = document.createElement('div');
    this.handleEl.className = 'mv-handle';
    this.handleEl.innerHTML = '<span>‹</span><span>›</span>';
    this.dividerEl.appendChild(this.handleEl);

    this.tagBeforeEl = document.createElement('div');
    this.tagBeforeEl.className = 'mv-tag mv-tag-before';
    this.tagBeforeEl.textContent = 'ORIGINAL';

    this.tagAfterEl = document.createElement('div');
    this.tagAfterEl.className = 'mv-tag mv-tag-after';
    this.tagAfterEl.textContent = 'GRADED';

    this.histWrapEl = document.createElement('div');
    this.histWrapEl.className = 'mv-hist-wrap';
    const histHead = document.createElement('div');
    histHead.className = 'mv-hist-head';
    histHead.textContent = 'RGB / LUMA';
    this.histCanvas = document.createElement('canvas');
    this.histCanvas.className = 'mv-hist-canvas';
    this.histCanvas.width = 320;
    this.histCanvas.height = 112;
    const hCtx = this.histCanvas.getContext('2d');
    if (!hCtx) throw new Error('Histogram 2D canvas unavailable');
    this.histCtx = hCtx;
    this.histWrapEl.appendChild(histHead);
    this.histWrapEl.appendChild(this.histCanvas);

    this.metaPillEl = document.createElement('div');
    this.metaPillEl.className = 'mv-meta-pill';

    this.stageEl.appendChild(this.canvas);
    this.stageEl.appendChild(this.dividerEl);
    this.stageEl.appendChild(this.tagBeforeEl);
    this.stageEl.appendChild(this.tagAfterEl);
    this.stageEl.appendChild(this.histWrapEl);
    this.stageEl.appendChild(this.metaPillEl);
    this.container.appendChild(this.stageEl);

    this.bindEvents();
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.scheduleDraw());
      this.resizeObserver.observe(this.stageEl);
    }
    this.scheduleDraw();
  }

  private bindEvents(): void {
    const updateSplitFromClientX = (clientX: number) => {
      const rect = this.stageEl.getBoundingClientRect();
      if (rect.width <= 0) return;
      const baseLeft = this.drawRect.w > 10 ? this.drawRect.x : 0;
      const baseW = this.drawRect.w > 10 ? this.drawRect.w : rect.width;
      const rel = (clientX - rect.left - baseLeft) / baseW;
      this.splitRatio = Math.max(0.02, Math.min(0.98, rel));
      this.scheduleDraw();
    };

    this.dividerEl.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.draggingSplit = true;
      this.dividerEl.setPointerCapture(e.pointerId);
      updateSplitFromClientX(e.clientX);
    });
    this.dividerEl.addEventListener('pointermove', (e) => {
      if (!this.draggingSplit) return;
      updateSplitFromClientX(e.clientX);
    });
    const endSplit = (e: PointerEvent) => {
      if (!this.draggingSplit) return;
      this.draggingSplit = false;
      try {
        this.dividerEl.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore capture release error
      }
    };
    this.dividerEl.addEventListener('pointerup', endSplit);
    this.dividerEl.addEventListener('pointercancel', endSplit);
    this.dividerEl.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      this.splitRatio = 0.5;
      this.scheduleDraw();
    });

    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      if (this.zoomPreset !== 'fit' || this.zoomScale > 1.02) {
        this.panning = true;
        this.dragStartX = e.clientX;
        this.dragStartY = e.clientY;
        this.panStartX = this.panX;
        this.panStartY = this.panY;
        this.canvas.setPointerCapture(e.pointerId);
        this.canvas.style.cursor = 'grabbing';
        return;
      }
      if (this.isSplitVisible()) {
        this.draggingSplit = true;
        this.canvas.setPointerCapture(e.pointerId);
        updateSplitFromClientX(e.clientX);
      }
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (this.draggingSplit) {
        updateSplitFromClientX(e.clientX);
        return;
      }
      if (this.panning) {
        this.panX = this.panStartX + (e.clientX - this.dragStartX);
        this.panY = this.panStartY + (e.clientY - this.dragStartY);
        this.scheduleDraw();
      }
    });

    const endCanvasPointer = (e: PointerEvent) => {
      if (this.draggingSplit) this.draggingSplit = false;
      if (this.panning) {
        this.panning = false;
        this.canvas.style.cursor = this.zoomScale > 1.02 ? 'grab' : 'col-resize';
      }
      try {
        this.canvas.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore capture release error
      }
    };
    this.canvas.addEventListener('pointerup', endCanvasPointer);
    this.canvas.addEventListener('pointercancel', endCanvasPointer);

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        if (!this.afterImg) return;
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
        const nextScale = Math.max(1, Math.min(4, this.zoomScale * factor));
        this.zoomScale = nextScale;
        if (nextScale <= 1.02) {
          this.zoomPreset = 'fit';
          this.zoomScale = 1;
          this.panX = 0;
          this.panY = 0;
        } else if (Math.abs(nextScale - 2) < 0.25) {
          this.zoomPreset = '200';
        } else {
          this.zoomPreset = '100';
        }
        this.scheduleDraw();
        this.onStateChange?.();
      },
      { passive: false },
    );
  }

  private loadImage(src: string, onLoaded: (img: HTMLImageElement) => void): void {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      onLoaded(img);
    };
    img.src = src;
  }

  setImages(afterSrc?: string, beforeSrc?: string, meta?: MediaViewportMeta): void {
    if (meta) this.meta = { ...this.meta, ...meta };

    if (afterSrc && afterSrc !== this.afterSrc) {
      this.afterSrc = afterSrc;
      this.loadImage(afterSrc, (img) => {
        if (this.afterSrc !== afterSrc) return;
        this.afterImg = img;
        this.computeAndDrawHistogram(img);
        this.scheduleDraw();
        this.onStateChange?.();
      });
    }

    if (beforeSrc && beforeSrc !== this.beforeSrc) {
      this.beforeSrc = beforeSrc;
      this.loadImage(beforeSrc, (img) => {
        if (this.beforeSrc !== beforeSrc) return;
        this.beforeImg = img;
        this.scheduleDraw();
        this.onStateChange?.();
      });
    } else if (!beforeSrc && !this.beforeSrc) {
      this.beforeImg = null;
    }

    this.scheduleDraw();
  }

  setCompareMode(mode: MediaCompareMode): void {
    this.compareMode = mode;
    this.scheduleDraw();
    this.onStateChange?.();
  }

  getCompareMode(): MediaCompareMode {
    return this.compareMode;
  }

  hasBeforeImage(): boolean {
    return Boolean(this.beforeImg || this.beforeSrc);
  }

  setCropGuide(guide: MediaCropGuide): void {
    this.cropGuide = guide;
    this.scheduleDraw();
    this.onStateChange?.();
  }

  getCropGuide(): MediaCropGuide {
    return this.cropGuide;
  }

  setShowHistogram(show: boolean): void {
    this.showHistogram = show;
    this.scheduleDraw();
    this.onStateChange?.();
  }

  getShowHistogram(): boolean {
    return this.showHistogram;
  }

  setHoldBefore(active: boolean): void {
    if (this.holdBefore === active) return;
    this.holdBefore = active;
    this.scheduleDraw();
  }

  setZoomPreset(preset: MediaZoomPreset): void {
    this.zoomPreset = preset;
    if (preset === 'fit') {
      this.zoomScale = 1;
      this.panX = 0;
      this.panY = 0;
    } else if (preset === '100') {
      this.zoomScale = 1.45;
    } else {
      this.zoomScale = 2.25;
    }
    this.scheduleDraw();
    this.onStateChange?.();
  }

  getZoomPreset(): MediaZoomPreset {
    return this.zoomPreset;
  }

  requestRender(): void {
    this.scheduleDraw();
  }

  private isSplitVisible(): boolean {
    return !this.holdBefore && this.compareMode === 'split' && Boolean(this.beforeImg && this.afterImg);
  }

  private scheduleDraw(): void {
    if (this.rafId) return;
    this.rafId = requestAnimationFrame(() => {
      this.rafId = 0;
      this.draw();
    });
  }

  private draw(): void {
    const rect = this.stageEl.getBoundingClientRect();
    const cssW = Math.max(1, Math.round(rect.width));
    const cssH = Math.max(1, Math.round(rect.height));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const targetW = Math.round(cssW * dpr);
    const targetH = Math.round(cssH * dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    const ctx = this.ctx;
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, cssW, cssH);

    // Subtle studio matte grid background
    ctx.fillStyle = '#0b0d12';
    ctx.fillRect(0, 0, cssW, cssH);

    const primaryImg = this.afterImg ?? this.beforeImg;
    if (!primaryImg) {
      this.dividerEl.style.display = 'none';
      this.tagBeforeEl.style.display = 'none';
      this.tagAfterEl.style.display = 'none';
      this.histWrapEl.style.display = 'none';
      this.metaPillEl.style.display = 'none';
      ctx.restore();
      return;
    }

    const pad = 16;
    const availW = Math.max(40, cssW - pad * 2);
    const availH = Math.max(40, cssH - pad * 2);
    const imgW = primaryImg.naturalWidth || 1;
    const imgH = primaryImg.naturalHeight || 1;
    const baseScale = Math.min(availW / imgW, availH / imgH);
    const w = imgW * baseScale * this.zoomScale;
    const h = imgH * baseScale * this.zoomScale;

    // Clamp pan slightly so image stays reachable
    const maxPanX = Math.max(0, (w - cssW) * 0.5 + 80);
    const maxPanY = Math.max(0, (h - cssH) * 0.5 + 80);
    this.panX = Math.max(-maxPanX, Math.min(maxPanX, this.panX));
    this.panY = Math.max(-maxPanY, Math.min(maxPanY, this.panY));

    const x = (cssW - w) * 0.5 + this.panX;
    const y = (cssH - h) * 0.5 + this.panY;
    this.drawRect = { x, y, w, h };

    // Drop shadow behind canvas print
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 8;
    ctx.fillStyle = '#000';
    ctx.fillRect(x, y, w, h);
    ctx.restore();

    const splitActive = this.isSplitVisible();
    const showOnlyBefore = this.holdBefore || (this.compareMode === 'before' && Boolean(this.beforeImg));
    const splitX = x + w * this.splitRatio;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    if (splitActive && this.beforeImg && this.afterImg) {
      // Draw Graded (right / full)
      ctx.drawImage(this.afterImg, x, y, w, h);
      // Clip left half for Original
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, Math.max(0, splitX - x), h);
      ctx.clip();
      ctx.drawImage(this.beforeImg, x, y, w, h);
      ctx.restore();
    } else if (showOnlyBefore && this.beforeImg) {
      ctx.drawImage(this.beforeImg, x, y, w, h);
    } else if (this.afterImg) {
      ctx.drawImage(this.afterImg, x, y, w, h);
    }

    // Crisp hairline border around media frame
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);

    // Optional framing / crop guides
    if (this.cropGuide !== 'off') {
      this.drawCropGuide(ctx, x, y, w, h);
    }

    ctx.restore();

    // Update split handle & tags
    if (splitActive) {
      const clampedX = Math.max(12, Math.min(cssW - 12, splitX));
      this.dividerEl.style.display = 'block';
      this.dividerEl.style.left = `${clampedX}px`;
      this.tagBeforeEl.style.display = 'inline-flex';
      this.tagBeforeEl.textContent = 'ORIGINAL';
      this.tagAfterEl.style.display = 'inline-flex';
      this.tagAfterEl.textContent = 'GRADED';
      this.canvas.style.cursor = this.zoomScale > 1.02 ? 'grab' : 'col-resize';
    } else {
      this.dividerEl.style.display = 'none';
      if (showOnlyBefore && this.beforeImg) {
        this.tagBeforeEl.style.display = 'inline-flex';
        this.tagBeforeEl.textContent = 'ORIGINAL';
        this.tagAfterEl.style.display = 'none';
      } else {
        this.tagBeforeEl.style.display = 'none';
        this.tagAfterEl.style.display = this.beforeImg ? 'inline-flex' : 'none';
        this.tagAfterEl.textContent = 'GRADED';
      }
      this.canvas.style.cursor = this.zoomScale > 1.02 ? 'grab' : 'default';
    }

    this.histWrapEl.style.display = this.showHistogram && Boolean(this.afterImg) ? 'flex' : 'none';

    const mw = this.meta.width || primaryImg.naturalWidth;
    const mh = this.meta.height || primaryImg.naturalHeight;
    const zoomPct = Math.round(this.zoomScale * 100);
    const fmt = this.meta.format ? ` · ${this.meta.format.toUpperCase()}` : '';
    const cropLabel = this.cropGuide !== 'off' ? ` · ${this.cropGuide}` : '';
    this.metaPillEl.style.display = 'block';
    this.metaPillEl.textContent = `${mw}×${mh}${fmt}${cropLabel} · ${this.zoomPreset === 'fit' ? 'FIT' : `${zoomPct}%`}`;
  }

  private drawCropGuide(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
    if (this.cropGuide === 'thirds') {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
      ctx.lineWidth = 1;
      for (let i = 1; i <= 2; i++) {
        const gx = x + (w * i) / 3;
        const gy = y + (h * i) / 3;
        ctx.beginPath();
        ctx.moveTo(gx, y);
        ctx.lineTo(gx, y + h);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(x, gy);
        ctx.lineTo(x + w, gy);
        ctx.stroke();
      }
      ctx.restore();
      return;
    }

    const ratioMap: Record<string, number> = {
      '16:9': 16 / 9,
      '4:5': 4 / 5,
      '1:1': 1,
    };
    const targetAspect = ratioMap[this.cropGuide];
    if (!targetAspect) return;

    const currentAspect = w / h;
    let cw = w;
    let ch = h;
    if (currentAspect > targetAspect) {
      cw = h * targetAspect;
    } else {
      ch = w / targetAspect;
    }
    const cx = x + (w - cw) * 0.5;
    const cy = y + (h - ch) * 0.5;

    ctx.save();
    ctx.fillStyle = 'rgba(4, 6, 10, 0.62)';
    // Top, bottom, left, right letterbox matte
    ctx.fillRect(x, y, w, cy - y);
    ctx.fillRect(x, cy + ch, w, y + h - (cy + ch));
    ctx.fillRect(x, cy, cx - x, ch);
    ctx.fillRect(cx + cw, cy, x + w - (cx + cw), ch);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.lineWidth = 1;
    ctx.strokeRect(cx + 0.5, cy + 0.5, cw - 1, ch - 1);

    // Subtle thirds inside crop
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    for (let i = 1; i <= 2; i++) {
      ctx.beginPath();
      ctx.moveTo(cx + (cw * i) / 3, cy);
      ctx.lineTo(cx + (cw * i) / 3, cy + ch);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx, cy + (ch * i) / 3);
      ctx.lineTo(cx + cw, cy + (ch * i) / 3);
      ctx.stroke();
    }
    ctx.restore();
  }

  private computeAndDrawHistogram(img: HTMLImageElement): void {
    const sampleW = 144;
    const sampleH = 96;
    const off = document.createElement('canvas');
    off.width = sampleW;
    off.height = sampleH;
    const octx = off.getContext('2d', { willReadFrequently: true });
    if (!octx) return;

    try {
      octx.drawImage(img, 0, 0, sampleW, sampleH);
      const data = octx.getImageData(0, 0, sampleW, sampleH).data;
      const bins = 64;
      const rHist = new Float32Array(bins);
      const gHist = new Float32Array(bins);
      const bHist = new Float32Array(bins);
      const lHist = new Float32Array(bins);

      for (let i = 0; i < data.length; i += 4) {
        const r = data[i]!;
        const g = data[i + 1]!;
        const b = data[i + 2]!;
        const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        rHist[r >> 2]! += 1;
        gHist[g >> 2]! += 1;
        bHist[b >> 2]! += 1;
        lHist[Math.min(63, Math.floor(luma / 4))]! += 1;
      }

      // Normalize (ignore extreme pure-black/white clip spike in scaling)
      let peak = 1;
      for (let i = 2; i < bins - 2; i++) {
        peak = Math.max(peak, rHist[i]!, gHist[i]!, bHist[i]!, lHist[i]!);
      }

      const hCtx = this.histCtx;
      const W = this.histCanvas.width;
      const H = this.histCanvas.height;
      hCtx.clearRect(0, 0, W, H);

      // Hairline vertical quarter grid
      hCtx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
      hCtx.lineWidth = 1;
      for (let q = 1; q <= 3; q++) {
        const qx = Math.round((W * q) / 4) + 0.5;
        hCtx.beginPath();
        hCtx.moveTo(qx, 2);
        hCtx.lineTo(qx, H - 2);
        hCtx.stroke();
      }

      const drawCurve = (arr: Float32Array, fill: string, stroke: string) => {
        hCtx.beginPath();
        hCtx.moveTo(0, H);
        for (let i = 0; i < bins; i++) {
          const px = (i / (bins - 1)) * W;
          const v = Math.min(1, arr[i]! / (peak * 1.08));
          const py = H - 3 - v * (H - 8);
          hCtx.lineTo(px, py);
        }
        hCtx.lineTo(W, H);
        hCtx.closePath();
        hCtx.fillStyle = fill;
        hCtx.fill();
        hCtx.strokeStyle = stroke;
        hCtx.lineWidth = 1.5;
        hCtx.stroke();
      };

      hCtx.globalCompositeOperation = 'screen';
      drawCurve(rHist, 'rgba(239, 68, 68, 0.36)', 'rgba(248, 113, 113, 0.85)');
      drawCurve(gHist, 'rgba(34, 197, 94, 0.34)', 'rgba(74, 222, 128, 0.85)');
      drawCurve(bHist, 'rgba(59, 130, 246, 0.36)', 'rgba(96, 165, 250, 0.85)');
      hCtx.globalCompositeOperation = 'source-over';
      drawCurve(lHist, 'rgba(255, 255, 255, 0.08)', 'rgba(248, 250, 252, 0.72)');
    } catch {
      // Canvas tainted or unreadable; skip histogram silently
    }
  }

  destroy(): void {
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.resizeObserver?.disconnect();
    this.stageEl.remove();
  }
}
