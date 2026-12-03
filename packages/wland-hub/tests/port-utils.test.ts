import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import test from 'node:test';
import { findAvailableLocalPort, isLocalPortAvailable } from '../src/port-utils.js';

test('findAvailableLocalPort avoids occupied host ports and excluded ports cleanly', async () => {
  const blocker = createServer();
  await new Promise<void>((resolve, reject) => {
    blocker.once('error', reject);
    blocker.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = blocker.address();
  assert.ok(addr && typeof addr === 'object');
  const busyPort = addr.port;

  try {
    assert.equal(await isLocalPortAvailable(busyPort), false);
    const chosen = await findAvailableLocalPort(busyPort);
    assert.notEqual(chosen, busyPort);
    assert.ok(chosen > 1024 && chosen <= 65535);
    assert.equal(await isLocalPortAvailable(chosen), true);

    const next = await findAvailableLocalPort(busyPort, { exclude: new Set([chosen]) });
    assert.notEqual(next, busyPort);
    assert.notEqual(next, chosen);
  } finally {
    await new Promise<void>((resolve) => blocker.close(() => resolve()));
  }
});
