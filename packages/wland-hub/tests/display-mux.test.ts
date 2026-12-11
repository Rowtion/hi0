import assert from 'node:assert/strict';
import test from 'node:test';
import { WebSocket, WebSocketServer } from 'ws';
import {
  DisplayMux,
  DisplayProtocolLedger,
  FRAME_ACK,
  FRAME_BUFFER,
  FRAME_CALL,
  FRAME_CONN_CLOSE,
  FRAME_CONN_OPEN,
  FRAME_EVENT,
  FRAME_FEATURE,
  FRAME_SURFACE,
  splitStreamV2Frames,
} from '../src/display-mux.ts';

function encodeFeature(id = 4): Buffer {
  const b = Buffer.alloc(9);
  b[0] = FRAME_FEATURE;
  b.writeUInt32LE(id, 1);
  b.writeUInt32LE(0, 5);
  return b;
}

function encodeConnOpen(conn: number): Buffer {
  const b = Buffer.alloc(5);
  b[0] = FRAME_CONN_OPEN;
  b.writeUInt32LE(conn, 1);
  return b;
}

function encodeConnClose(conn: number): Buffer {
  const b = Buffer.alloc(5);
  b[0] = FRAME_CONN_CLOSE;
  b.writeUInt32LE(conn, 1);
  return b;
}

function encodeSurface(conn: number, surface: number): Buffer {
  const b = Buffer.alloc(65);
  b[0] = FRAME_SURFACE;
  b.writeUInt32LE(conn, 1);
  b.writeUInt32LE(surface, 5);
  return b;
}

function encodeEvent(op: number, payload: Buffer = Buffer.alloc(0)): Buffer {
  const b = Buffer.alloc(7 + payload.length);
  b[0] = FRAME_EVENT;
  b.writeUInt16LE(op, 1);
  b.writeUInt32LE(payload.length, 3);
  payload.copy(b, 7);
  return b;
}

function encodeFullBuffer(conn: number, surface: number, w: number, h: number): Buffer {
  const pixels = Buffer.alloc(w * h * 4, 0xaa);
  const b = Buffer.alloc(21 + 16 + pixels.length);
  b[0] = FRAME_BUFFER;
  b.writeUInt32LE(conn, 1);
  b.writeUInt32LE(surface, 5);
  b.writeInt32LE(w, 9);
  b.writeInt32LE(h, 13);
  b.writeUInt32LE(1, 17);
  b.writeInt32LE(0, 21);
  b.writeInt32LE(0, 25);
  b.writeInt32LE(w, 29);
  b.writeInt32LE(h, 33);
  pixels.copy(b, 37);
  return b;
}

function encodeCall(op: number, payload: Buffer = Buffer.alloc(0)): Buffer {
  const b = Buffer.alloc(7 + payload.length);
  b[0] = FRAME_CALL;
  b.writeUInt16LE(op, 1);
  b.writeUInt32LE(payload.length, 3);
  payload.copy(b, 7);
  return b;
}

function encodeAck(conn: number, serial: number): Buffer {
  const b = Buffer.alloc(9);
  b[0] = FRAME_ACK;
  b.writeUInt32LE(conn, 1);
  b.writeUInt32LE(serial, 5);
  return b;
}

test('DisplayProtocolLedger replays active state and drops closed connections', () => {
  const ledger = new DisplayProtocolLedger();
  const titlePayload = Buffer.alloc(12 + 5);
  titlePayload.writeUInt32LE(1, 0);
  titlePayload.writeUInt32LE(3, 4);
  titlePayload.writeUInt32LE(5, 8);
  titlePayload.write('hello', 12, 'utf8');

  const initial = Buffer.concat([
    encodeFeature(4),
    encodeConnOpen(1),
    encodeSurface(1, 3),
    encodeEvent(2, titlePayload),
    encodeFullBuffer(1, 3, 2, 2),
    encodeEvent(13),
  ]);

  ledger.ingest(initial);
  assert.equal(ledger.isSynced(), true);
  const snap = ledger.buildSnapshotFrames();
  assert.equal(snap.length, 6);
  assert.equal(snap[0][0], FRAME_FEATURE);
  assert.equal(snap[1][0], FRAME_CONN_OPEN);
  assert.equal(snap[2][0], FRAME_SURFACE);
  assert.equal(snap[3][0], FRAME_EVENT);
  assert.equal(snap[4][0], FRAME_BUFFER);
  assert.equal(snap[5][0], FRAME_EVENT);
  assert.equal(snap[5].readUInt16LE(1), 13);

  // Closing conn 1 drops its surfaces, events, and buffers
  ledger.ingest(encodeConnClose(1));
  const afterClose = ledger.buildSnapshotFrames();
  assert.equal(afterClose.length, 2); // FEATURE + SYNCED
});

test('DisplayMux serves two concurrent viewers over one upstream without takenOver or duplicate init', async () => {
  let upstreamConnections = 0;
  const upstreamReceived: Buffer[] = [];
  let upstreamSocket: WebSocket | null = null;

  const mockUpstream = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  await new Promise<void>((r) => mockUpstream.once('listening', r));
  const upPort = (mockUpstream.address() as { port: number }).port;

  mockUpstream.on('connection', (ws) => {
    upstreamConnections += 1;
    upstreamSocket = ws;
    ws.on('message', (data) => {
      const buf = Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer);
      upstreamReceived.push(buf);
      for (const f of splitStreamV2Frames(buf)) {
        if (f[0] === FRAME_CALL && f.readUInt16LE(1) === 1) {
          // Respond to initial wland_init with full scene + synced
          ws.send(
            Buffer.concat([
              encodeFeature(4),
              encodeConnOpen(7),
              encodeSurface(7, 2),
              encodeFullBuffer(7, 2, 2, 2),
              encodeEvent(13),
            ]),
            { binary: true },
          );
        }
      }
    });
  });

  const mux = new DisplayMux({
    upstreamWsUrl: `ws://127.0.0.1:${upPort}/ws`,
    canForwardInput: () => true,
  });

  const frontWss = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  await new Promise<void>((r) => frontWss.once('listening', r));
  const frontPort = (frontWss.address() as { port: number }).port;
  frontWss.on('connection', (ws) => mux.attachViewer(ws, 'local-console'));

  const v1 = new WebSocket(`ws://127.0.0.1:${frontPort}`);
  const v1Frames: Buffer[] = [];
  await new Promise<void>((resolve) => {
    v1.on('open', () => v1.send(encodeCall(1, Buffer.alloc(12)), { binary: true }));
    v1.on('message', (d) => {
      const b = Buffer.isBuffer(d) ? d : Buffer.from(d as ArrayBuffer);
      v1Frames.push(b);
      if (splitStreamV2Frames(b).some((f) => f[0] === FRAME_EVENT && f.readUInt16LE(1) === 13)) {
        resolve();
      }
    });
  });

  // Connect 2nd viewer simultaneously — must NOT open a 2nd upstream or kick v1!
  const v2 = new WebSocket(`ws://127.0.0.1:${frontPort}`);
  let v1Closed = false;
  v1.on('close', () => {
    v1Closed = true;
  });

  const v2Frames: Buffer[] = [];
  await new Promise<void>((resolve) => {
    v2.on('open', () => v2.send(encodeCall(1, Buffer.alloc(12)), { binary: true }));
    v2.on('message', (d) => {
      const b = Buffer.isBuffer(d) ? d : Buffer.from(d as ArrayBuffer);
      v2Frames.push(b);
      if (splitStreamV2Frames(b).some((f) => f[0] === FRAME_EVENT && f.readUInt16LE(1) === 13)) {
        resolve();
      }
    });
  });

  // Both viewers send identical ACK -> upstream should receive only 1 ACK
  v1.send(encodeAck(7, 42), { binary: true });
  v2.send(encodeAck(7, 42), { binary: true });

  // Upstream pushes a live incremental frame -> BOTH viewers receive it
  const liveEvent = encodeEvent(5, Buffer.alloc(8));
  const gotV1 = new Promise<void>((r) => v1.once('message', () => r()));
  const gotV2 = new Promise<void>((r) => v2.once('message', () => r()));
  upstreamSocket!.send(liveEvent, { binary: true });
  await Promise.all([gotV1, gotV2]);

  await new Promise((r) => setTimeout(r, 40));

  assert.equal(upstreamConnections, 1, 'Must reuse single upstream connection');
  assert.equal(v1Closed, false, 'Viewer 1 must never be kicked by Viewer 2');
  const initCallsUpstream = upstreamReceived
    .flatMap((b) => splitStreamV2Frames(b))
    .filter((f) => f[0] === FRAME_CALL && f.readUInt16LE(1) === 1);
  assert.equal(initCallsUpstream.length, 1, 'Duplicate wland_init must be intercepted');
  const ackCallsUpstream = upstreamReceived
    .flatMap((b) => splitStreamV2Frames(b))
    .filter((f) => f[0] === FRAME_ACK);
  assert.equal(ackCallsUpstream.length, 1, 'Duplicate FRAME_ACK must be deduplicated');

  v1.close();
  v2.close();
  mux.close();
  await new Promise<void>((r) => frontWss.close(() => r()));
  await new Promise<void>((r) => mockUpstream.close(() => r()));
});

test('DisplayMux isolates per-viewer bounds and replays active viewer bounds before maximize', async () => {
  const upstreamCalls: Array<{ op: number; w?: number; dw?: number }> = [];

  const mockUpstream = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  await new Promise<void>((r) => mockUpstream.once('listening', r));
  const upPort = (mockUpstream.address() as { port: number }).port;

  mockUpstream.on('connection', (ws) => {
    ws.on('message', (data) => {
      const buf = Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer);
      for (const f of splitStreamV2Frames(buf)) {
        if (f[0] !== FRAME_CALL) continue;
        const op = f.readUInt16LE(1);
        if (op === 1) {
          ws.send(Buffer.concat([encodeFeature(4), encodeEvent(13)]), { binary: true });
        }
        const entry: { op: number; w?: number; dw?: number } = { op };
        if (op === 4 && f.length >= 15) {
          entry.w = f.readInt32LE(7);
        } else if (op === 30 && f.length >= 23) {
          entry.w = f.readInt32LE(7);
          entry.dw = f.readInt32LE(15);
        }
        upstreamCalls.push(entry);
      }
    });
  });

  const mux = new DisplayMux({
    upstreamWsUrl: `ws://127.0.0.1:${upPort}/ws`,
    canForwardInput: () => true,
  });

  const frontWss = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  await new Promise<void>((r) => frontWss.once('listening', r));
  const frontPort = (frontWss.address() as { port: number }).port;
  frontWss.on('connection', (ws) => mux.attachViewer(ws, 'local-console'));

  const encodeDesktopSize = (w: number, h: number) => {
    const p = Buffer.alloc(8);
    p.writeInt32LE(w, 0);
    p.writeInt32LE(h, 4);
    return encodeCall(4, p);
  };
  const encodeBounds = (w: number, h: number, dw: number, dh: number) => {
    const p = Buffer.alloc(16);
    p.writeInt32LE(w, 0);
    p.writeInt32LE(h, 4);
    p.writeInt32LE(dw, 8);
    p.writeInt32LE(dh, 12);
    return encodeCall(30, p);
  };
  const encodeMaximize = () => {
    const p = Buffer.alloc(16);
    p.writeUInt32LE(1, 0);
    p.writeUInt32LE(3, 4);
    p.writeUInt32LE(1, 8);
    p.writeUInt32LE(1, 12);
    return encodeCall(19, p);
  };

  // Viewer 1 (Hi0.app: 1360 wide)
  const v1 = new WebSocket(`ws://127.0.0.1:${frontPort}`);
  await new Promise<void>((resolve) => {
    v1.on('open', () => {
      v1.send(
        Buffer.concat([
          encodeCall(1, Buffer.alloc(12)),
          encodeDesktopSize(1360, 852),
          encodeBounds(1336, 710, 1336, 676),
        ]),
        { binary: true },
      );
    });
    v1.on('message', (d) => {
      const b = Buffer.isBuffer(d) ? d : Buffer.from(d as ArrayBuffer);
      if (splitStreamV2Frames(b).some((f) => f[0] === FRAME_EVENT && f.readUInt16LE(1) === 13)) resolve();
    });
  });

  // Viewer 2 (narrow side-pane tab: 519 wide) connects and reports narrow bounds
  const v2 = new WebSocket(`ws://127.0.0.1:${frontPort}`);
  await new Promise<void>((resolve) => {
    v2.on('open', () => {
      v2.send(
        Buffer.concat([
          encodeCall(1, Buffer.alloc(12)),
          encodeDesktopSize(519, 798),
          encodeBounds(495, 656, 495, 622),
        ]),
        { binary: true },
      );
    });
    v2.on('message', (d) => {
      const b = Buffer.isBuffer(d) ? d : Buffer.from(d as ArrayBuffer);
      if (splitStreamV2Frames(b).some((f) => f[0] === FRAME_EVENT && f.readUInt16LE(1) === 13)) resolve();
    });
  });

  await new Promise((r) => setTimeout(r, 40));

  // Secondary narrow viewer MUST NOT have overwritten upstream bounds!
  assert.equal(
    upstreamCalls.some((c) => c.op === 30 && c.dw === 495),
    false,
    'Narrow secondary viewer must not clobber primary viewer bounds',
  );

  // When Viewer 2 actually maximizes, Mux replays Viewer 2 bounds right BEFORE op=19
  v2.send(encodeMaximize(), { binary: true });
  await new Promise((r) => setTimeout(r, 40));

  const firstMaxIdx = upstreamCalls.findIndex((c) => c.op === 19);
  assert.ok(firstMaxIdx > 0, 'Maximize op=19 must reach upstream');
  assert.equal(upstreamCalls[firstMaxIdx - 1].op, 30);
  assert.equal(upstreamCalls[firstMaxIdx - 1].dw, 495);

  // When Viewer 1 (Hi0.app) subsequently maximizes, Mux replays Viewer 1 bounds (1336) right BEFORE op=19
  v1.send(encodeMaximize(), { binary: true });
  await new Promise((r) => setTimeout(r, 40));

  const secondMaxIdx = upstreamCalls.map((c) => c.op).lastIndexOf(19);
  assert.ok(secondMaxIdx > firstMaxIdx, 'Second maximize op=19 must reach upstream');
  assert.equal(upstreamCalls[secondMaxIdx - 1].op, 30);
  assert.equal(upstreamCalls[secondMaxIdx - 1].dw, 1336);

  v1.close();
  v2.close();
  mux.close();
  await new Promise<void>((r) => frontWss.close(() => r()));
  await new Promise<void>((r) => mockUpstream.close(() => r()));
});

test('DisplayMux promotes interactive human viewer over passive shadow viewer without 4000 takeover', async () => {
  const mockUpstream = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  await new Promise<void>((r) => mockUpstream.once('listening', r));
  const upPort = (mockUpstream.address() as { port: number }).port;

  let upstreamConnections = 0;
  const upstreamDesktopWidths: number[] = [];

  mockUpstream.on('connection', (ws) => {
    upstreamConnections += 1;
    ws.on('message', (data) => {
      const buf = Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer);
      for (const f of splitStreamV2Frames(buf)) {
        if (f[0] !== FRAME_CALL || f.length < 7) continue;
        const op = f.readUInt16LE(1);
        if (op === 1) {
          ws.send(encodeEvent(13, Buffer.alloc(0)), { binary: true });
        } else if (op === 4 && f.length >= 15) {
          upstreamDesktopWidths.push(f.readInt32LE(7));
        }
      }
    });
  });

  let controlMode: 'HUMAN_TAKEOVER' | 'AGENT_CONTROL' = 'HUMAN_TAKEOVER';
  const mux = new DisplayMux({
    upstreamWsUrl: `ws://127.0.0.1:${upPort}/ws`,
    canForwardInput: (clientId) =>
      clientId === '__hi0_shadow__' ? controlMode === 'AGENT_CONTROL' : controlMode === 'HUMAN_TAKEOVER',
  });

  const frontWss = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  await new Promise<void>((r) => frontWss.once('listening', r));
  const frontPort = (frontWss.address() as { port: number }).port;
  frontWss.on('connection', (ws, req) => {
    const u = new URL(req.url ?? '/', 'http://127.0.0.1');
    mux.attachViewer(ws, u.searchParams.get('clientId') ?? 'local-console');
  });

  const encodeDesktopSize = (w: number, h: number) => {
    const p = Buffer.alloc(8);
    p.writeInt32LE(w, 0);
    p.writeInt32LE(h, 4);
    return encodeCall(4, p);
  };

  // Shadow connects first while passive (HUMAN_TAKEOVER)
  const shadowWs = new WebSocket(`ws://127.0.0.1:${frontPort}/ws/display?clientId=__hi0_shadow__`);
  await new Promise<void>((resolve) => {
    shadowWs.on('open', () => {
      shadowWs.send(Buffer.concat([encodeCall(1, Buffer.alloc(12)), encodeDesktopSize(1280, 800)]), {
        binary: true,
      });
    });
    shadowWs.on('message', (d) => {
      const b = Buffer.isBuffer(d) ? d : Buffer.from(d as ArrayBuffer);
      if (splitStreamV2Frames(b).some((f) => f[0] === FRAME_EVENT && f.readUInt16LE(1) === 13)) resolve();
    });
  });

  // Human viewer connects next and immediately promotes active viewport without kicking shadow
  let shadowClosed = false;
  shadowWs.on('close', () => {
    shadowClosed = true;
  });

  const humanWs = new WebSocket(`ws://127.0.0.1:${frontPort}/ws/display?clientId=local-console`);
  await new Promise<void>((resolve) => {
    humanWs.on('open', () => {
      humanWs.send(Buffer.concat([encodeCall(1, Buffer.alloc(12)), encodeDesktopSize(1440, 900)]), {
        binary: true,
      });
    });
    humanWs.on('message', (d) => {
      const b = Buffer.isBuffer(d) ? d : Buffer.from(d as ArrayBuffer);
      if (splitStreamV2Frames(b).some((f) => f[0] === FRAME_EVENT && f.readUInt16LE(1) === 13)) resolve();
    });
  });

  await new Promise((r) => setTimeout(r, 40));

  assert.equal(upstreamConnections, 1, 'Shadow and human viewer must share exactly one upstream connection');
  assert.equal(shadowClosed, false, 'Shadow must stay connected without 4000 takeover');
  assert.equal(
    upstreamDesktopWidths[upstreamDesktopWidths.length - 1],
    1440,
    'Active human viewer desktop width must promote over passive shadow viewer',
  );

  // Switch to AGENT_CONTROL so shadow becomes active without closing human viewer
  controlMode = 'AGENT_CONTROL';
  shadowWs.send(encodeDesktopSize(1280, 800), { binary: true });
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(upstreamDesktopWidths[upstreamDesktopWidths.length - 1], 1280);

  humanWs.close();
  shadowWs.close();
  mux.close();
  await new Promise<void>((r) => frontWss.close(() => r()));
  await new Promise<void>((r) => mockUpstream.close(() => r()));
});

test('DisplayMux paces FRAME_ACK off real UI viewers so shadow viewer cannot flood upstream, and flushes on disconnect', async () => {
  const upstreamAcks: Array<{ conn: number; serial: number }> = [];

  const mockUpstream = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  await new Promise<void>((r) => mockUpstream.once('listening', r));
  const upPort = (mockUpstream.address() as { port: number }).port;

  mockUpstream.on('connection', (ws) => {
    ws.on('message', (data) => {
      const buf = Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer);
      for (const f of splitStreamV2Frames(buf)) {
        if (f[0] === FRAME_CALL && f.readUInt16LE(1) === 1) {
          ws.send(
            Buffer.concat([encodeFeature(4), encodeConnOpen(7), encodeSurface(7, 1), encodeEvent(13)]),
            { binary: true },
          );
        } else if (f[0] === FRAME_ACK && f.length >= 9) {
          upstreamAcks.push({ conn: f.readUInt32LE(1), serial: f.readUInt32LE(5) });
        }
      }
    });
  });

  const mux = new DisplayMux({
    upstreamWsUrl: `ws://127.0.0.1:${upPort}/ws`,
    canForwardInput: () => true,
  });

  const frontWss = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  await new Promise<void>((r) => frontWss.once('listening', r));
  const frontPort = (frontWss.address() as { port: number }).port;
  frontWss.on('connection', (ws, req) => {
    const u = new URL(req.url ?? '/', 'http://127.0.0.1');
    mux.attachViewer(ws, u.searchParams.get('clientId') ?? 'local-console');
  });

  const connectAndSync = (clientId: string) =>
    new Promise<WebSocket>((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${frontPort}/ws/display?clientId=${clientId}`);
      ws.on('open', () => ws.send(encodeCall(1, Buffer.alloc(12)), { binary: true }));
      ws.on('message', (d) => {
        const b = Buffer.isBuffer(d) ? d : Buffer.from(d as ArrayBuffer);
        if (splitStreamV2Frames(b).some((f) => f[0] === FRAME_EVENT && f.readUInt16LE(1) === 13)) {
          resolve(ws);
        }
      });
    });

  const humanWs = await connectAndSync('local-console');
  const shadowWs = await connectAndSync('__hi0_shadow__');

  // Shadow ACK must NOT short-circuit while real viewer is attached
  shadowWs.send(encodeAck(7, 100), { binary: true });
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(upstreamAcks.length, 0, 'Shadow ACK must be deferred while a real UI viewer is attached');

  // Real viewer ACK forwards immediately (once)
  humanWs.send(encodeAck(7, 100), { binary: true });
  await new Promise((r) => setTimeout(r, 40));
  assert.deepEqual(upstreamAcks, [{ conn: 7, serial: 100 }]);

  // Deferred shadow ACK for next serial flushes cleanly when the real viewer disconnects
  shadowWs.send(encodeAck(7, 101), { binary: true });
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(upstreamAcks.length, 1);

  humanWs.close();
  await new Promise((r) => setTimeout(r, 60));
  assert.deepEqual(upstreamAcks, [
    { conn: 7, serial: 100 },
    { conn: 7, serial: 101 },
  ]);

  shadowWs.close();
  mux.close();
  await new Promise<void>((r) => frontWss.close(() => r()));
  await new Promise<void>((r) => mockUpstream.close(() => r()));
});

test('filterViewerStreamMessage allows wland v0.1.0-261208 CALL 41 (set_keymap) in read-only mode while blocking touch/DnD', async () => {
  const { filterViewerStreamMessage } = await import('../src/server.js');
  const setKeymap = encodeCall(41, Buffer.from([0, 0, 0, 0, 0, 0, 0, 0]));
  const dragBegin = encodeCall(39, Buffer.from([0, 0, 0, 0]));
  const touchDown = encodeCall(35, Buffer.from([0, 0, 0, 0]));
  const combined = Buffer.concat([setKeymap, dragBegin, touchDown]);

  const filtered = filterViewerStreamMessage(combined, false);
  assert.ok(filtered, 'CALL 41 set_keymap must be preserved in read-only mode');
  const kept = splitStreamV2Frames(filtered);
  assert.equal(kept.length, 1);
  assert.equal(kept[0]?.readUInt16LE(1), 41);

  const interactive = filterViewerStreamMessage(combined, true);
  assert.ok(interactive);
  assert.equal(splitStreamV2Frames(interactive).length, 3);
});
