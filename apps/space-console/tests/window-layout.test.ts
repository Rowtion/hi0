import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeAutoTileRects,
  computeSnapRect,
  LAYOUT_INSETS,
  type WindowRect,
} from '../src/window-layout';

function rectsOverlap(a: WindowRect, b: WindowRect): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

function assertInsideWorkArea(rect: WindowRect, viewport: { width: number; height: number }): void {
  assert.ok(rect.width > 0, `expected positive width, got ${rect.width}`);
  assert.ok(rect.height > 0, `expected positive height, got ${rect.height}`);
  assert.ok(rect.x >= LAYOUT_INSETS.gutter, `expected x >= ${LAYOUT_INSETS.gutter}, got ${rect.x}`);
  assert.ok(rect.y >= LAYOUT_INSETS.top, `expected y >= ${LAYOUT_INSETS.top}, got ${rect.y}`);
  assert.ok(
    rect.x + rect.width <= viewport.width - LAYOUT_INSETS.gutter,
    `expected right edge <= ${viewport.width - LAYOUT_INSETS.gutter}, got ${rect.x + rect.width}`,
  );
  assert.ok(
    rect.y + rect.height <= viewport.height - LAYOUT_INSETS.bottom,
    `expected bottom edge <= ${viewport.height - LAYOUT_INSETS.bottom}, got ${rect.y + rect.height}`,
  );
}

test('computeSnapRect left and right split cleanly with exact insets and gap', () => {
  const viewport = { width: 1280, height: 800 };
  const left = computeSnapRect('left', viewport);
  const right = computeSnapRect('right', viewport);

  assertInsideWorkArea(left, viewport);
  assertInsideWorkArea(right, viewport);
  assert.equal(left.x, LAYOUT_INSETS.gutter);
  assert.equal(left.y, LAYOUT_INSETS.top);
  assert.equal(right.x - (left.x + left.width), LAYOUT_INSETS.gap);
  assert.equal(right.x + right.width, 1280 - LAYOUT_INSETS.gutter);
  assert.equal(left.y + left.height, 800 - LAYOUT_INSETS.bottom);
  assert.equal(right.y + right.height, 800 - LAYOUT_INSETS.bottom);
  assert.equal(rectsOverlap(left, right), false);
});

test('computeSnapRect handles odd viewport width without losing outer gutter', () => {
  const viewport = { width: 1281, height: 801 };
  const left = computeSnapRect('left', viewport);
  const right = computeSnapRect('right', viewport);

  assert.equal(left.x, LAYOUT_INSETS.gutter);
  assert.equal(right.x - (left.x + left.width), LAYOUT_INSETS.gap);
  assert.equal(right.x + right.width, 1281 - LAYOUT_INSETS.gutter);
  assert.equal(left.height, 801 - LAYOUT_INSETS.top - LAYOUT_INSETS.bottom);
});

test('computeSnapRect center stays centered and clear of Dock and top bar', () => {
  const viewport = { width: 1440, height: 900 };
  const center = computeSnapRect('center', viewport);

  assertInsideWorkArea(center, viewport);
  const leftMargin = center.x;
  const rightMargin = viewport.width - (center.x + center.width);
  assert.ok(Math.abs(leftMargin - rightMargin) <= 1);
});

test('computeAutoTileRects arranges 1, 2, 3, 4, and 5 windows cleanly without overlap', () => {
  const viewport = { width: 1440, height: 900 };

  assert.deepEqual(computeAutoTileRects(0, viewport), []);

  const one = computeAutoTileRects(1, viewport);
  assert.equal(one.length, 1);
  assertInsideWorkArea(one[0], viewport);

  const two = computeAutoTileRects(2, viewport);
  assert.deepEqual(two, [computeSnapRect('left', viewport), computeSnapRect('right', viewport)]);

  for (const count of [3, 4, 5, 6]) {
    const rects = computeAutoTileRects(count, viewport);
    assert.equal(rects.length, count);
    for (let i = 0; i < rects.length; i++) {
      assertInsideWorkArea(rects[i], viewport);
      for (let j = i + 1; j < rects.length; j++) {
        assert.equal(
          rectsOverlap(rects[i], rects[j]),
          false,
          `expected rect ${i} and ${j} for count=${count} not to overlap`,
        );
      }
    }
  }

  const three = computeAutoTileRects(3, viewport);
  assert.equal(three[1].x - (three[0].x + three[0].width), 12);
  assert.equal(three[2].y - (three[1].y + three[1].height), 12);
});

test('layout helpers remain positive on constrained viewports', () => {
  const tiny = { width: 240, height: 220 };
  const snap = computeSnapRect('left', tiny);
  const grid = computeAutoTileRects(3, tiny);
  assert.ok(snap.width >= 1 && snap.height >= 1);
  assert.equal(grid.length, 3);
  for (const r of grid) {
    assert.ok(r.width >= 1 && r.height >= 1);
  }
});
