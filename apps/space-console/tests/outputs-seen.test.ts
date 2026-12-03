import assert from 'node:assert/strict';
import test from 'node:test';
import { computeMaxOutputMtimeMs, countUnseenOutputs } from '../src/outputs-seen';

test('countUnseenOutputs returns 0 before baseline watermark and counts only newer non-directory outputs', () => {
  const outputs = [
    { mtimeMs: 1_000, isDirectory: false },
    { mtimeMs: 2_000, isDirectory: false },
    { mtimeMs: 3_000, isDirectory: true },
    { mtimeMs: 4_500, isDirectory: false },
  ];

  // Uninitialized baseline treats historical files as already known
  assert.equal(countUnseenOutputs(outputs, null), 0);

  // Baseline at 2_000: only 4_500 file is unseen (3_000 directory is ignored)
  assert.equal(countUnseenOutputs(outputs, 2_000), 1);

  // Baseline at 1_000: 2_000 and 4_500 are unseen
  assert.equal(countUnseenOutputs(outputs, 1_000), 2);

  // After marking seen at max mtime (4_500): 0 unseen
  const maxMs = computeMaxOutputMtimeMs(outputs);
  assert.equal(maxMs, 4_500);
  assert.equal(countUnseenOutputs(outputs, maxMs), 0);

  // A subsequent new file immediately increments unseen count to 1
  const withNew = [...outputs, { mtimeMs: 5_000, isDirectory: false }];
  assert.equal(countUnseenOutputs(withNew, maxMs), 1);
});
