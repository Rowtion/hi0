/**
 * Zero-dependency 120 FPS Financial & Analytics Viewport for Hi0 `studio_data`
 * Hybrid Apps (Python pandas/numpy/openpyxl + LibreOffice Calc backends).
 *
 * Features:
 * - Tabular-nums KPI summary strip with semantic delta pills
 * - HiDPI Canvas2D multi-series Area / Line / Bar / Stacked Bar chart
 * - 120 FPS pointer crosshair, active dots, and floating glass tooltip
 * - Clickable series legend toggles
 * - Sortable interactive data table with row click-to-select (Ask AI context)
 */

export type DataChartType = 'area' | 'line' | 'bar' | 'stacked_bar';
export type DataViewMode = 'split' | 'chart' | 'table';

export interface StudioChartSeries {
  id: string;
  label: string;
  color?: string;
  values: number[];
  dashed?: boolean;
}

export interface StudioChartData {
  type?: DataChartType;
  title?: string;
  xLabels: string[];
  yPrefix?: string;
  ySuffix?: string;
  series: StudioChartSeries[];
}

export interface StudioTableColumn {
  key: string;
  label: string;
  align?: 'left' | 'right';
  format?: 'text' | 'currency' | 'percent' | 'number';
}

export interface StudioTableData {
  title?: string;
  columns: StudioTableColumn[];
  rows: Array<Record<string, string | number | boolean | null>>;
}

export interface DataKpiItem {
  label: string;
  value: string;
  delta?: string;
}

export interface DataViewportOptions {
  container: HTMLElement;
  onSelectRow?: (row: Record<string, string | number | boolean | null> | null, rowIndex: number) => void;
  onStateChange?: () => void;
}

const DEFAULT_PALETTE = ['#3b82f6', '#10b981', '#f59e0b', '#a855f7', '#ec4899', '#06b6d4'];

function formatCompactNumber(val: number, prefix = '', suffix = ''): string {
  if (!Number.isFinite(val)) return '—';
  const sign = val < 0 ? '-' : '';
  const abs = Math.abs(val);
  let body: string;
  if (abs >= 1_000_000_000) body = `${(abs / 1_000_000_000).toFixed(abs >= 10_000_000_000 ? 1 : 2)}B`;
  else if (abs >= 1_000_000) body = `${(abs / 1_000_000).toFixed(abs >= 10_000_000 ? 1 : 2)}M`;
  else if (abs >= 10_000) body = `${(abs / 1_000).toFixed(abs >= 100_000 ? 0 : 1)}K`;
  else if (abs >= 100) body = abs.toFixed(0);
  else if (Number.isInteger(abs)) body = String(abs);
  else body = abs.toFixed(1);
  return `${sign}${prefix}${body}${suffix}`;
}

function formatTableCell(
  raw: string | number | boolean | null | undefined,
  format: StudioTableColumn['format'],
): string {
  if (raw === null || raw === undefined) return '—';
  if (typeof raw === 'boolean') return raw ? 'Yes' : 'No';
  if (typeof raw === 'string') return raw;
  if (!Number.isFinite(raw)) return '—';
  if (format === 'currency') {
    const sign = raw < 0 ? '-' : '';
    const abs = Math.abs(raw);
    if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
    if (abs >= 1_000) return `${sign}$${Math.round(abs).toLocaleString('en-US')}`;
    return `${sign}$${abs.toFixed(abs < 10 ? 2 : 0)}`;
  }
  if (format === 'percent') {
    return `${raw.toFixed(1)}%`;
  }
  if (format === 'number') {
    return Number.isInteger(raw) ? raw.toLocaleString('en-US') : raw.toFixed(2);
  }
  return String(raw);
}

function deltaToneClass(delta: string): string {
  const s = delta.trim();
  if (s.startsWith('+') || /alive|healthy|profit|beat|up/i.test(s)) return 'pos';
  if (s.startsWith('-') || /risk|short|deficit|loss|burn/i.test(s)) return 'neg';
  return 'neu';
}

export class DataViewport {
  private readonly container: HTMLElement;
  private readonly onSelectRow?: (
    row: Record<string, string | number | boolean | null> | null,
    rowIndex: number,
  ) => void;
  private readonly onStateChange?: () => void;

  private readonly rootEl: HTMLDivElement;
  private readonly kpiStripEl: HTMLDivElement;
  private readonly chartPaneEl: HTMLDivElement;
  private readonly chartHeadEl: HTMLDivElement;
  private readonly chartTitleEl: HTMLDivElement;
  private readonly legendEl: HTMLDivElement;
  private readonly canvasWrapEl: HTMLDivElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly tooltipEl: HTMLDivElement;
  private readonly tablePaneEl: HTMLDivElement;
  private readonly tableWrapEl: HTMLDivElement;

  private kpis: DataKpiItem[] = [];
  private chart: StudioChartData | null = null;
  private table: StudioTableData | null = null;

  private viewMode: DataViewMode = 'split';
  private chartTypeOverride: DataChartType | null = null;
  private hiddenSeries = new Set<string>();
  private hoverIdx = -1;
  private sortKey: string | null = null;
  private sortDir: 'asc' | 'desc' = 'asc';
  private selectedRowIdx = -1;

  private plotBounds = { left: 54, right: 16, top: 14, bottom: 26, w: 1, h: 1 };
  private rafId = 0;
  private resizeObserver: ResizeObserver | null = null;

  constructor(opts: DataViewportOptions) {
    this.container = opts.container;
    this.onSelectRow = opts.onSelectRow;
    this.onStateChange = opts.onStateChange;

    this.rootEl = document.createElement('div');
    this.rootEl.className = 'dv-root';

    this.kpiStripEl = document.createElement('div');
    this.kpiStripEl.className = 'dv-kpi-strip';

    this.chartPaneEl = document.createElement('div');
    this.chartPaneEl.className = 'dv-chart-pane';

    this.chartHeadEl = document.createElement('div');
    this.chartHeadEl.className = 'dv-chart-head';
    this.chartTitleEl = document.createElement('div');
    this.chartTitleEl.className = 'dv-chart-title';
    this.legendEl = document.createElement('div');
    this.legendEl.className = 'dv-legend';
    this.chartHeadEl.appendChild(this.chartTitleEl);
    this.chartHeadEl.appendChild(this.legendEl);

    this.canvasWrapEl = document.createElement('div');
    this.canvasWrapEl.className = 'dv-canvas-wrap';
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'dv-canvas';
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('DataViewport 2D canvas unavailable');
    this.ctx = ctx;

    this.tooltipEl = document.createElement('div');
    this.tooltipEl.className = 'dv-tooltip';

    this.canvasWrapEl.appendChild(this.canvas);
    this.canvasWrapEl.appendChild(this.tooltipEl);
    this.chartPaneEl.appendChild(this.chartHeadEl);
    this.chartPaneEl.appendChild(this.canvasWrapEl);

    this.tablePaneEl = document.createElement('div');
    this.tablePaneEl.className = 'dv-table-pane';
    this.tableWrapEl = document.createElement('div');
    this.tableWrapEl.className = 'dv-table-wrap';
    this.tablePaneEl.appendChild(this.tableWrapEl);

    this.rootEl.appendChild(this.kpiStripEl);
    this.rootEl.appendChild(this.chartPaneEl);
    this.rootEl.appendChild(this.tablePaneEl);
    this.container.appendChild(this.rootEl);

    this.bindEvents();
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.scheduleDraw());
      this.resizeObserver.observe(this.canvasWrapEl);
    }
  }

  private bindEvents(): void {
    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.chart || this.chart.xLabels.length === 0) return;
      const rect = this.canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const { left, w } = this.plotBounds;
      const count = this.chart.xLabels.length;
      if (x < left - 12 || x > left + w + 12 || w <= 1) {
        if (this.hoverIdx !== -1) {
          this.hoverIdx = -1;
          this.tooltipEl.style.display = 'none';
          this.scheduleDraw();
        }
        return;
      }
      const mode = this.getActiveChartType();
      let idx: number;
      if (mode === 'bar' || mode === 'stacked_bar') {
        idx = Math.floor(((x - left) / w) * count);
      } else {
        idx = count === 1 ? 0 : Math.round(((x - left) / w) * (count - 1));
      }
      idx = Math.max(0, Math.min(count - 1, idx));
      if (idx !== this.hoverIdx) {
        this.hoverIdx = idx;
        this.scheduleDraw();
      }
      this.positionTooltip(idx, rect.width);
    });

    this.canvas.addEventListener('pointerleave', () => {
      if (this.hoverIdx !== -1) {
        this.hoverIdx = -1;
        this.tooltipEl.style.display = 'none';
        this.scheduleDraw();
      }
    });
  }

  setData(params: {
    metrics?: DataKpiItem[];
    chart?: StudioChartData | null;
    table?: StudioTableData | null;
  }): void {
    if (params.metrics !== undefined) this.kpis = params.metrics;
    if (params.chart !== undefined) this.chart = params.chart;
    if (params.table !== undefined) this.table = params.table;

    this.renderKpis();
    this.renderLegend();
    this.renderTable();
    this.applyViewModeLayout();
    this.scheduleDraw();
  }

  setViewMode(mode: DataViewMode): void {
    this.viewMode = mode;
    this.applyViewModeLayout();
    this.scheduleDraw();
    this.onStateChange?.();
  }

  getViewMode(): DataViewMode {
    return this.viewMode;
  }

  setChartType(type: DataChartType): void {
    this.chartTypeOverride = type;
    this.scheduleDraw();
    this.onStateChange?.();
  }

  getActiveChartType(): DataChartType {
    return this.chartTypeOverride ?? this.chart?.type ?? 'area';
  }

  getSelectedRow(): { row: Record<string, string | number | boolean | null>; index: number } | null {
    if (!this.table || this.selectedRowIdx < 0 || this.selectedRowIdx >= this.table.rows.length) {
      return null;
    }
    return { row: this.table.rows[this.selectedRowIdx]!, index: this.selectedRowIdx };
  }

  requestRender(): void {
    this.scheduleDraw();
  }

  private applyViewModeLayout(): void {
    const hasChart = Boolean(this.chart && this.chart.series.length > 0 && this.chart.xLabels.length > 0);
    const hasTable = Boolean(this.table && this.table.columns.length > 0 && this.table.rows.length > 0);

    const showChart = hasChart && (this.viewMode === 'split' || this.viewMode === 'chart' || !hasTable);
    const showTable = hasTable && (this.viewMode === 'split' || this.viewMode === 'table' || !hasChart);

    this.chartPaneEl.style.display = showChart ? 'flex' : 'none';
    this.tablePaneEl.style.display = showTable ? 'flex' : 'none';
    this.chartPaneEl.style.flex = showChart && showTable ? '1.25 1 0' : '1 1 0';
    this.tablePaneEl.style.flex = showChart && showTable ? '0.95 1 0' : '1 1 0';
  }

  private renderKpis(): void {
    this.kpiStripEl.innerHTML = '';
    if (!this.kpis || this.kpis.length === 0) {
      this.kpiStripEl.style.display = 'none';
      return;
    }
    this.kpiStripEl.style.display = 'grid';
    for (const k of this.kpis.slice(0, 4)) {
      const card = document.createElement('div');
      card.className = 'dv-kpi';
      const head = document.createElement('div');
      head.className = 'dv-kpi-head';
      const lbl = document.createElement('span');
      lbl.className = 'dv-kpi-label';
      lbl.textContent = k.label;
      head.appendChild(lbl);
      if (k.delta) {
        const d = document.createElement('span');
        d.className = `dv-kpi-delta ${deltaToneClass(k.delta)}`;
        d.textContent = k.delta;
        head.appendChild(d);
      }
      const val = document.createElement('div');
      val.className = 'dv-kpi-val';
      val.textContent = k.value;
      card.appendChild(head);
      card.appendChild(val);
      this.kpiStripEl.appendChild(card);
    }
  }

  private renderLegend(): void {
    this.legendEl.innerHTML = '';
    this.chartTitleEl.textContent = this.chart?.title || 'Live Model Projection';
    if (!this.chart) return;
    this.chart.series.forEach((s, idx) => {
      const color = s.color || DEFAULT_PALETTE[idx % DEFAULT_PALETTE.length]!;
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'dv-legend-chip';
      if (this.hiddenSeries.has(s.id)) chip.classList.add('muted');
      const sw = document.createElement('span');
      sw.className = 'dv-legend-dot';
      sw.style.background = color;
      const lbl = document.createElement('span');
      lbl.textContent = s.label;
      chip.appendChild(sw);
      chip.appendChild(lbl);
      chip.addEventListener('click', () => {
        if (this.hiddenSeries.has(s.id)) {
          this.hiddenSeries.delete(s.id);
        } else {
          // Always keep at least one series visible
          const visibleCount = this.chart!.series.filter((item) => !this.hiddenSeries.has(item.id)).length;
          if (visibleCount > 1) this.hiddenSeries.add(s.id);
        }
        this.renderLegend();
        this.scheduleDraw();
      });
      this.legendEl.appendChild(chip);
    });
  }

  private renderTable(): void {
    this.tableWrapEl.innerHTML = '';
    if (!this.table || this.table.columns.length === 0) return;

    const tbl = document.createElement('table');
    tbl.className = 'dv-table';

    const thead = document.createElement('thead');
    const hr = document.createElement('tr');
    for (const col of this.table.columns) {
      const th = document.createElement('th');
      const isRight = col.align === 'right' || (col.format && col.format !== 'text');
      if (isRight) th.classList.add('num');
      const arrow = this.sortKey === col.key ? (this.sortDir === 'asc' ? ' ↑' : ' ↓') : '';
      th.textContent = `${col.label}${arrow}`;
      th.addEventListener('click', () => {
        if (this.sortKey === col.key) {
          this.sortDir = this.sortDir === 'asc' ? 'desc' : 'asc';
        } else {
          this.sortKey = col.key;
          this.sortDir = isRight ? 'desc' : 'asc';
        }
        this.renderTable();
      });
      hr.appendChild(th);
    }
    thead.appendChild(hr);
    tbl.appendChild(thead);

    const indexedRows = this.table.rows.map((row, origIdx) => ({ row, origIdx }));
    if (this.sortKey) {
      const sk = this.sortKey;
      const mult = this.sortDir === 'asc' ? 1 : -1;
      indexedRows.sort((a, b) => {
        const av = a.row[sk];
        const bv = b.row[sk];
        if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * mult;
        return String(av ?? '').localeCompare(String(bv ?? '')) * mult;
      });
    }

    const tbody = document.createElement('tbody');
    for (const { row, origIdx } of indexedRows) {
      const tr = document.createElement('tr');
      if (origIdx === this.selectedRowIdx) tr.classList.add('selected');
      tr.addEventListener('click', () => {
        this.selectedRowIdx = this.selectedRowIdx === origIdx ? -1 : origIdx;
        this.renderTable();
        this.onSelectRow?.(this.selectedRowIdx >= 0 ? row : null, this.selectedRowIdx);
      });

      for (const col of this.table.columns) {
        const td = document.createElement('td');
        const raw = row[col.key];
        const isRight = col.align === 'right' || (col.format && col.format !== 'text');
        if (isRight) td.classList.add('num');
        if (typeof raw === 'number' && raw < 0 && col.format === 'currency') {
          td.classList.add('neg');
        }
        td.textContent = formatTableCell(raw, col.format);
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
    tbl.appendChild(tbody);
    this.tableWrapEl.appendChild(tbl);
  }

  private scheduleDraw(): void {
    if (this.rafId) return;
    this.rafId = requestAnimationFrame(() => {
      this.rafId = 0;
      this.drawChart();
    });
  }

  private drawChart(): void {
    if (!this.chart || this.chart.series.length === 0 || this.chart.xLabels.length === 0) return;
    const rect = this.canvasWrapEl.getBoundingClientRect();
    const cssW = Math.max(1, Math.round(rect.width));
    const cssH = Math.max(1, Math.round(rect.height));
    if (cssW < 20 || cssH < 20) return;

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

    const visibleSeries = this.chart.series
      .map((s, idx) => ({ ...s, color: s.color || DEFAULT_PALETTE[idx % DEFAULT_PALETTE.length]! }))
      .filter((s) => !this.hiddenSeries.has(s.id));
    if (visibleSeries.length === 0) {
      ctx.restore();
      return;
    }

    const labels = this.chart.xLabels;
    const n = labels.length;
    const mode = this.getActiveChartType();
    const prefix = this.chart.yPrefix ?? '';
    const suffix = this.chart.ySuffix ?? '';

    let minVal = 0;
    let maxVal = 0;
    if (mode === 'stacked_bar') {
      for (let i = 0; i < n; i++) {
        let posSum = 0;
        let negSum = 0;
        for (const s of visibleSeries) {
          const v = s.values[i] ?? 0;
          if (v >= 0) posSum += v;
          else negSum += v;
        }
        maxVal = Math.max(maxVal, posSum);
        minVal = Math.min(minVal, negSum);
      }
    } else {
      for (const s of visibleSeries) {
        for (let i = 0; i < n; i++) {
          const v = s.values[i] ?? 0;
          maxVal = Math.max(maxVal, v);
          minVal = Math.min(minVal, v);
        }
      }
    }

    if (maxVal === minVal) {
      maxVal = minVal === 0 ? 10 : minVal * 1.2;
    }
    const padRange = (maxVal - minVal) * 0.1;
    const yMax = maxVal > 0 ? maxVal + padRange : maxVal;
    const yMin = minVal < 0 ? minVal - padRange : 0;
    const ySpan = Math.max(1e-9, yMax - yMin);

    const left = 58;
    const right = 16;
    const top = 12;
    const bottom = 26;
    const plotW = Math.max(10, cssW - left - right);
    const plotH = Math.max(10, cssH - top - bottom);
    this.plotBounds = { left, right, top, bottom, w: plotW, h: plotH };

    const yToPx = (v: number) => top + plotH - ((v - yMin) / ySpan) * plotH;
    const xToPx = (i: number) => {
      if (mode === 'bar' || mode === 'stacked_bar') {
        return left + ((i + 0.5) / n) * plotW;
      }
      return n === 1 ? left + plotW * 0.5 : left + (i / (n - 1)) * plotW;
    };

    // Horizontal gridlines & Y ticks
    const tickCount = 4;
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let t = 0; t <= tickCount; t++) {
      const val = yMin + (ySpan * t) / tickCount;
      const py = Math.round(yToPx(val)) + 0.5;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(left, py);
      ctx.lineTo(left + plotW, py);
      ctx.stroke();

      ctx.fillStyle = 'rgba(148, 163, 184, 0.78)';
      ctx.fillText(formatCompactNumber(val, prefix, suffix), left - 8, py);
    }

    // Crisp zero baseline if data crosses 0
    const zeroY = Math.round(yToPx(0)) + 0.5;
    if (yMin < 0 && yMax > 0) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(left, zeroY);
      ctx.lineTo(left + plotW, zeroY);
      ctx.stroke();
    }

    // X-axis labels (intelligently decimated to prevent overlap)
    const maxLabels = Math.max(2, Math.floor(plotW / 54));
    const step = Math.max(1, Math.ceil(n / maxLabels));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = 'rgba(148, 163, 184, 0.75)';
    for (let i = 0; i < n; i++) {
      if (i % step !== 0 && i !== n - 1) continue;
      const px = xToPx(i);
      ctx.fillText(labels[i]!, px, top + plotH + 8);
    }

    // Draw series
    if (mode === 'bar') {
      const groupW = (plotW / n) * 0.74;
      const barW = Math.max(2, groupW / visibleSeries.length - 1.5);
      for (let i = 0; i < n; i++) {
        const cx = xToPx(i);
        const startX = cx - groupW * 0.5;
        visibleSeries.forEach((s, si) => {
          const v = s.values[i] ?? 0;
          const y0 = yToPx(0);
          const y1 = yToPx(v);
          const bx = startX + si * (barW + 1.5);
          const by = Math.min(y0, y1);
          const bh = Math.max(1, Math.abs(y1 - y0));
          ctx.fillStyle = s.color;
          ctx.globalAlpha = this.hoverIdx === -1 || this.hoverIdx === i ? 0.88 : 0.45;
          ctx.beginPath();
          ctx.roundRect(bx, by, barW, bh, v >= 0 ? [3, 3, 0, 0] : [0, 0, 3, 3]);
          ctx.fill();
        });
      }
      ctx.globalAlpha = 1;
    } else if (mode === 'stacked_bar') {
      const barW = Math.max(4, (plotW / n) * 0.62);
      for (let i = 0; i < n; i++) {
        const cx = xToPx(i);
        let posAcc = 0;
        let negAcc = 0;
        visibleSeries.forEach((s) => {
          const v = s.values[i] ?? 0;
          const start = v >= 0 ? posAcc : negAcc;
          const end = start + v;
          if (v >= 0) posAcc = end;
          else negAcc = end;
          const y0 = yToPx(start);
          const y1 = yToPx(end);
          const by = Math.min(y0, y1);
          const bh = Math.max(1, Math.abs(y1 - y0));
          ctx.fillStyle = s.color;
          ctx.globalAlpha = this.hoverIdx === -1 || this.hoverIdx === i ? 0.9 : 0.48;
          ctx.fillRect(cx - barW * 0.5, by, barW, bh);
        });
      }
      ctx.globalAlpha = 1;
    } else {
      // Area or Line
      for (const s of visibleSeries) {
        const pts = labels.map((_, i) => ({ x: xToPx(i), y: yToPx(s.values[i] ?? 0) }));
        if (pts.length === 0) continue;

        const traceSmoothPath = () => {
          ctx.beginPath();
          ctx.moveTo(pts[0]!.x, pts[0]!.y);
          for (let i = 0; i < pts.length - 1; i++) {
            const p0 = pts[i]!;
            const p1 = pts[i + 1]!;
            const cpx = (p0.x + p1.x) * 0.5;
            ctx.bezierCurveTo(cpx, p0.y, cpx, p1.y, p1.x, p1.y);
          }
        };

        if (mode === 'area' && !s.dashed) {
          traceSmoothPath();
          const last = pts[pts.length - 1]!;
          const baseY = Math.min(top + plotH, Math.max(top, yToPx(0)));
          ctx.lineTo(last.x, baseY);
          ctx.lineTo(pts[0]!.x, baseY);
          ctx.closePath();
          const grad = ctx.createLinearGradient(0, top, 0, top + plotH);
          grad.addColorStop(0, `${s.color}40`);
          grad.addColorStop(1, `${s.color}02`);
          ctx.fillStyle = grad;
          ctx.fill();
        }

        traceSmoothPath();
        ctx.strokeStyle = s.color;
        ctx.lineWidth = s.dashed ? 1.5 : 2;
        ctx.setLineDash(s.dashed ? [5, 4] : []);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // Hover crosshair & glowing dots
    if (this.hoverIdx >= 0 && this.hoverIdx < n) {
      const hx = Math.round(xToPx(this.hoverIdx)) + 0.5;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(hx, top);
      ctx.lineTo(hx, top + plotH);
      ctx.stroke();
      ctx.setLineDash([]);

      if (mode === 'area' || mode === 'line') {
        for (const s of visibleSeries) {
          const hy = yToPx(s.values[this.hoverIdx] ?? 0);
          ctx.beginPath();
          ctx.arc(hx, hy, 4, 0, Math.PI * 2);
          ctx.fillStyle = s.color;
          ctx.fill();
          ctx.strokeStyle = '#0e1118';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }
    }

    ctx.restore();
  }

  private positionTooltip(idx: number, wrapW: number): void {
    if (!this.chart) return;
    const label = this.chart.xLabels[idx] ?? '';
    const prefix = this.chart.yPrefix ?? '';
    const suffix = this.chart.ySuffix ?? '';
    const visibleSeries = this.chart.series
      .map((s, si) => ({ ...s, color: s.color || DEFAULT_PALETTE[si % DEFAULT_PALETTE.length]! }))
      .filter((s) => !this.hiddenSeries.has(s.id));

    this.tooltipEl.innerHTML = '';
    const title = document.createElement('div');
    title.className = 'dv-tt-head';
    title.textContent = label;
    this.tooltipEl.appendChild(title);

    for (const s of visibleSeries) {
      const row = document.createElement('div');
      row.className = 'dv-tt-row';
      const left = document.createElement('span');
      left.className = 'dv-tt-name';
      const dot = document.createElement('span');
      dot.className = 'dv-legend-dot';
      dot.style.background = s.color;
      left.appendChild(dot);
      left.appendChild(document.createTextNode(s.label));
      const val = document.createElement('span');
      val.className = 'dv-tt-val';
      val.textContent = formatCompactNumber(s.values[idx] ?? 0, prefix, suffix);
      row.appendChild(left);
      row.appendChild(val);
      this.tooltipEl.appendChild(row);
    }

    this.tooltipEl.style.display = 'block';
    const n = this.chart.xLabels.length;
    const mode = this.getActiveChartType();
    const px =
      mode === 'bar' || mode === 'stacked_bar'
        ? this.plotBounds.left + ((idx + 0.5) / n) * this.plotBounds.w
        : n === 1
          ? this.plotBounds.left + this.plotBounds.w * 0.5
          : this.plotBounds.left + (idx / (n - 1)) * this.plotBounds.w;
    const ttW = this.tooltipEl.offsetWidth || 156;
    const flipLeft = px + ttW + 18 > wrapW;
    const leftPos = flipLeft ? Math.max(8, px - ttW - 14) : Math.min(wrapW - ttW - 8, px + 14);
    this.tooltipEl.style.left = `${leftPos}px`;
    this.tooltipEl.style.top = '12px';
  }

  destroy(): void {
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.resizeObserver?.disconnect();
    this.rootEl.remove();
  }
}
