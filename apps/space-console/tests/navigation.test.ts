import assert from 'node:assert/strict';
import test from 'node:test';
import { spatialNeighbor } from '../src/space/desktop-navigation';
import { reorderDesktopItems } from '../src/space/desktop-reorder';

test('spatialNeighbor moves across 2D grid tiles accurately', () => {
  const boxes = [
    { left: 0, right: 100, top: 0, bottom: 100 },
    { left: 120, right: 220, top: 0, bottom: 100 },
    { left: 0, right: 100, top: 120, bottom: 220 },
    { left: 120, right: 220, top: 120, bottom: 220 },
  ];
  assert.equal(spatialNeighbor(boxes, 0, 'ArrowRight'), 1);
  assert.equal(spatialNeighbor(boxes, 0, 'ArrowDown'), 2);
  assert.equal(spatialNeighbor(boxes, 3, 'ArrowLeft'), 2);
  assert.equal(spatialNeighbor(boxes, 3, 'ArrowUp'), 1);
});

test('reorderDesktopItems moves dragged item cleanly', () => {
  const items = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  assert.deepEqual(
    reorderDesktopItems(items, 'a', 'c').map((item) => item.id),
    ['b', 'c', 'a'],
  );
});
