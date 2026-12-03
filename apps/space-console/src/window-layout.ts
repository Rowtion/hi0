export type SnapSide = 'left' | 'right' | 'center';

export interface ViewportSize {
  width: number;
  height: number;
}

export interface WindowRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const LAYOUT_INSETS = {
  top: 94,
  bottom: 96,
  gutter: 16,
  gap: 12,
} as const;

interface WorkArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

function computeWorkArea(viewport: ViewportSize): WorkArea {
  const vw = Number.isFinite(viewport.width) ? Math.floor(viewport.width) : 0;
  const vh = Number.isFinite(viewport.height) ? Math.floor(viewport.height) : 0;
  const x = Math.min(LAYOUT_INSETS.gutter, Math.max(0, Math.floor(vw / 4)));
  const y = Math.min(LAYOUT_INSETS.top, Math.max(0, Math.floor(vh / 4)));
  const bottom = Math.min(LAYOUT_INSETS.bottom, Math.max(0, Math.floor(vh / 3)));
  const width = Math.max(1, vw - x * 2);
  const height = Math.max(1, vh - y - bottom);
  return { x, y, width, height };
}

function splitSpan(total: number, parts: number, gap: number): Array<{ offset: number; size: number }> {
  if (parts <= 0) return [];
  if (parts === 1) return [{ offset: 0, size: Math.max(1, total) }];

  const totalGap = gap * (parts - 1);
  const usable = Math.max(parts, total - totalGap);
  const base = Math.floor(usable / parts);
  let remainder = usable - base * parts;

  const result: Array<{ offset: number; size: number }> = [];
  let cursor = 0;
  for (let i = 0; i < parts; i++) {
    const extra = remainder > 0 ? 1 : 0;
    if (remainder > 0) remainder--;
    const size = base + extra;
    result.push({ offset: cursor, size });
    cursor += size + gap;
  }
  return result;
}

/**
 * Compute target geometry for snapping a window to the left half, right half,
 * or centered comfortable frame inside the usable desktop work area.
 */
export function computeSnapRect(side: SnapSide, viewport: ViewportSize): WindowRect {
  const work = computeWorkArea(viewport);
  const gap = Math.min(LAYOUT_INSETS.gap, Math.max(0, work.width - 2));

  if (side === 'left' || side === 'right') {
    const [leftCol, rightCol] = splitSpan(work.width, 2, gap);
    const col = side === 'left' ? leftCol : rightCol;
    return {
      x: work.x + col.offset,
      y: work.y,
      width: col.size,
      height: work.height,
    };
  }

  const width = Math.min(work.width, Math.max(Math.min(work.width, 640), Math.round(work.width * 0.72)));
  const height = Math.min(work.height, Math.max(Math.min(work.height, 440), Math.round(work.height * 0.86)));
  return {
    x: work.x + Math.floor((work.width - width) / 2),
    y: work.y + Math.floor((work.height - height) / 2),
    width,
    height,
  };
}

/**
 * Compute non-overlapping tiled rectangles for 1, 2, or 3+ windows
 * within the desktop work area (clear of titlebar margin and bottom Dock).
 */
export function computeAutoTileRects(count: number, viewport: ViewportSize): WindowRect[] {
  if (!Number.isFinite(count) || count <= 0) return [];
  const n = Math.floor(count);
  const work = computeWorkArea(viewport);
  const gap = LAYOUT_INSETS.gap;

  if (n === 1) {
    return [{ x: work.x, y: work.y, width: work.width, height: work.height }];
  }

  if (n === 2) {
    return [computeSnapRect('left', viewport), computeSnapRect('right', viewport)];
  }

  if (n === 3) {
    const [leftCol, rightCol] = splitSpan(work.width, 2, Math.min(gap, Math.max(0, work.width - 2)));
    const [topRow, bottomRow] = splitSpan(work.height, 2, Math.min(gap, Math.max(0, work.height - 2)));
    return [
      {
        x: work.x + leftCol.offset,
        y: work.y,
        width: leftCol.size,
        height: work.height,
      },
      {
        x: work.x + rightCol.offset,
        y: work.y + topRow.offset,
        width: rightCol.size,
        height: topRow.size,
      },
      {
        x: work.x + rightCol.offset,
        y: work.y + bottomRow.offset,
        width: rightCol.size,
        height: bottomRow.size,
      },
    ];
  }

  const cols = Math.ceil(Math.sqrt(n));
  const rows = Math.ceil(n / cols);
  const rowSlices = splitSpan(work.height, rows, Math.min(gap, Math.max(0, Math.floor((work.height - rows) / Math.max(1, rows - 1)))));

  const rects: WindowRect[] = [];
  for (let r = 0; r < rows; r++) {
    const remaining = n - r * cols;
    const colsInRow = Math.min(cols, remaining);
    const colSlices = splitSpan(
      work.width,
      colsInRow,
      Math.min(gap, Math.max(0, Math.floor((work.width - colsInRow) / Math.max(1, colsInRow - 1)))),
    );
    const rowSlice = rowSlices[r];
    for (let c = 0; c < colsInRow; c++) {
      const colSlice = colSlices[c];
      rects.push({
        x: work.x + colSlice.offset,
        y: work.y + rowSlice.offset,
        width: colSlice.size,
        height: rowSlice.size,
      });
    }
  }
  return rects;
}
