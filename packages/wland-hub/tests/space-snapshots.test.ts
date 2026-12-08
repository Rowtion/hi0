import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SpaceSnapshotManager } from '../src/space-snapshots.js';

test('SpaceSnapshotManager captures turn diffs and rolls back safely without touching workspace .git', async () => {
  const ws = mkdtempSync(join(tmpdir(), 'hi0-snapshots-'));
  try {
    mkdirSync(join(ws, 'out'), { recursive: true });
    writeFileSync(join(ws, 'out', 'notes.md'), '# Initial\nHello world\n', 'utf8');

    const mgr = new SpaceSnapshotManager();
    const baseSha = await mgr.ensureBaseline(ws);
    assert.ok(baseSha && baseSha.length >= 7, 'baseline commit created');
    assert.equal(existsSync(join(ws, '.git')), false, 'must never create workspace .git');
    assert.equal(existsSync(join(ws, '.hi0', 'snapshots.git', 'HEAD')), true);

    // Turn 1: modify existing file + add new file
    writeFileSync(join(ws, 'out', 'notes.md'), '# Initial\nHello Hi0 Space\nAdded line\n', 'utf8');
    writeFileSync(join(ws, 'out', 'report.txt'), 'generated report\n', 'utf8');

    const snap1 = await mgr.captureTurnSnapshot({
      workspaceDir: ws,
      traceId: 'trace-alpha',
      turnId: 'turn_1',
      title: 'Update notes and generate report',
      agent: 'Claude Code',
    });
    assert.ok(snap1, 'turn snapshot captured');
    assert.equal(snap1.parentCommit, baseSha);
    assert.equal(snap1.traceId, 'trace-alpha');
    assert.equal(snap1.turnId, 'turn_1');
    assert.ok(snap1.files.some((f) => f.path === 'out/notes.md' && f.status === 'M'));
    assert.ok(snap1.files.some((f) => f.path === 'out/report.txt' && f.status === 'A'));

    // Line-level diff works
    const diff = await mgr.getDiff({
      workspaceDir: ws,
      fromCommit: snap1.parentCommit!,
      toCommit: snap1.commit,
    });
    assert.equal(diff.ok, true);
    assert.match(diff.patch, /\+Hello Hi0 Space/);
    assert.match(diff.patch, /\+generated report/);

    // List snapshots filtered by traceId
    const listed = await mgr.listSnapshots(ws, { traceId: 'trace-alpha' });
    assert.equal(listed.length, 1);
    assert.equal(listed[0].commit, snap1.commit);

    // Roll back to baseline before Turn 1
    const rb = await mgr.rollbackToCommit({
      workspaceDir: ws,
      targetCommit: baseSha,
      reason: 'Undo Turn 1',
    });
    assert.equal(rb.ok, true);
    assert.equal(readFileSync(join(ws, 'out', 'notes.md'), 'utf8'), '# Initial\nHello world\n');
    assert.equal(existsSync(join(ws, 'out', 'report.txt')), false, 'newly added file removed cleanly');
    assert.equal(existsSync(join(ws, '.git')), false, 'workspace .git still untouched');
  } finally {
    rmSync(ws, { recursive: true, force: true });
  }
});
