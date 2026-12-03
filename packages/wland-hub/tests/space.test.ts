import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createHubServer } from '../src/server.ts';
import { SpaceConfigManager } from '../src/space-config.ts';
import { AppleContainerVmDriver } from '../src/vm-driver.ts';

function withTempDir(fn: (dir: string) => Promise<void> | void) {
  return async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hi0-hub-space-test-'));
    try {
      await fn(dir);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
}

test(
  'SpaceConfigManager defaults to uninitialized workspace and persists selection',
  withTempDir((dir) => {
    const baseDataDir = join(dir, 'app-support');
    const customSpace = join(dir, 'MyHi0Space');
    const mgr = new SpaceConfigManager(baseDataDir);

    const initial = mgr.getState();
    assert.equal(initial.initialized, false);
    assert.equal(initial.defaultSpaceDir, join(baseDataDir, 'workspace'));
    assert.equal(initial.spaceDir, initial.defaultSpaceDir);

    const selected = mgr.selectSpace(customSpace);
    assert.equal(selected.initialized, true);
    assert.equal(selected.spaceDir, customSpace);
    assert.equal(selected.changed, true);
    assert.ok(existsSync(join(customSpace, 'input')));
    assert.ok(existsSync(join(customSpace, 'downloads')));
    assert.ok(existsSync(join(customSpace, 'out')));
    assert.ok(existsSync(join(customSpace, '.hi0', 'skills')));

    const persisted = JSON.parse(readFileSync(join(baseDataDir, 'space.json'), 'utf8')) as {
      initialized: boolean;
      spaceDir: string;
    };
    assert.equal(persisted.initialized, true);
    assert.equal(persisted.spaceDir, customSpace);
  }),
);

test(
  'AppleContainerVmDriver keeps 0777 off user Space dirs and injects HI0_HOST_UID/GID',
  withTempDir((dir) => {
    const baseDataDir = join(dir, 'app-support');
    const customSpace = join(dir, 'user-space');
    const vm = new AppleContainerVmDriver({
      baseDataDir,
      workspaceDir: customSpace,
    });

    vm.ensureHostDirs();
    assert.ok(existsSync(join(customSpace, 'input')));
    assert.ok(existsSync(join(customSpace, 'downloads')));
    assert.ok(existsSync(join(customSpace, 'out')));
    assert.ok(existsSync(join(customSpace, '.hi0', 'skills')));

    if (process.platform !== 'win32') {
      // Space dirs must NOT be chmod 0777
      assert.notEqual(statSync(customSpace).mode & 0o777, 0o777);
      assert.notEqual(statSync(join(customSpace, 'downloads')).mode & 0o777, 0o777);
      assert.notEqual(statSync(join(customSpace, 'out')).mode & 0o777, 0o777);

      // Internal profileDir & appsDir remain 0777
      assert.equal(statSync(vm.profileDir).mode & 0o777, 0o777);
      assert.equal(statSync(vm.appsDir).mode & 0o777, 0o777);
    }

    const runArgs = vm.buildContainerRunArgs();
    const uid = typeof process.getuid === 'function' ? process.getuid() : 501;
    const gid = typeof process.getgid === 'function' ? process.getgid() : 20;
    const shmIdx = runArgs.indexOf('--shm-size');
    assert.ok(shmIdx !== -1 && runArgs[shmIdx + 1] === '512M');
    assert.ok(runArgs.includes(`HI0_HOST_UID=${uid}`));
    assert.ok(runArgs.includes(`HI0_HOST_GID=${gid}`));
    assert.ok(runArgs.includes(`type=virtiofs,source=${customSpace},target=/workspace`));
  }),
);

test(
  'hub serves Space lifecycle, strict file serving, open-finder, memory, skills, and reminders routes',
  withTempDir(async (dir) => {
    const baseDataDir = join(dir, 'app-support');
    const agentDir = join(baseDataDir, 'agent');
    const spaceConfig = new SpaceConfigManager(baseDataDir);
    const chosenSpace = join(dir, 'chosen-space');
    const outsideFile = join(dir, 'outside-secret.txt');
    writeFileSync(outsideFile, 'top-secret', 'utf8');

    const finderCalls: string[][] = [];
    const vmWorkspaceChanges: string[] = [];

    const hub = await createHubServer({
      port: 0,
      baseDataDir,
      spaceConfig,
      agentDir,
      workspaceDir: spaceConfig.getState().spaceDir,
      initialControlState: 'AGENT_CONTROL',
      openInFinder: async (args) => {
        finderCalls.push(args);
      },
      vm: {
        status: async () => ({
          runtime: 'apple-container',
          vmName: 'hi0-space',
          image: 'hi0-runtime:v1',
          vmRunning: false,
          waylandReady: false,
          workspaceDir: spaceConfig.getState().spaceDir,
          apps: [],
        }),
        ensureRunning: async () => {
          throw new Error('unused');
        },
        launchApp: async () => ({ ok: true }),
        installApp: async () => ({ ok: true }),
        reset: async () => {
          throw new Error('unused');
        },
        setWorkspaceDir: async (nextDir) => {
          vmWorkspaceChanges.push(nextDir);
          return { changed: true, recreated: false };
        },
      },
    });

    try {
      // 1. Initial GET /api/space -> initialized: false
      const initSpaceRes = await fetch(`${hub.url}/api/space`);
      assert.equal(initSpaceRes.status, 200);
      const initSpace = (await initSpaceRes.json()) as {
        ok: boolean;
        initialized: boolean;
        spaceDir: string;
        defaultSpaceDir: string;
      };
      assert.equal(initSpace.ok, true);
      assert.equal(initSpace.initialized, false);
      assert.equal(initSpace.spaceDir, join(baseDataDir, 'workspace'));
      assert.equal(initSpace.defaultSpaceDir, join(baseDataDir, 'workspace'));

      // 2. POST /api/space/select switches Space, seeds files, remounts VM, reloads runner
      const selectRes = await fetch(`${hub.url}/api/space/select`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ spaceDir: chosenSpace }),
      });
      assert.equal(selectRes.status, 200);
      const selected = (await selectRes.json()) as {
        ok: boolean;
        initialized: boolean;
        spaceDir: string;
      };
      assert.equal(selected.ok, true);
      assert.equal(selected.initialized, true);
      assert.equal(selected.spaceDir, chosenSpace);
      assert.deepEqual(vmWorkspaceChanges, [chosenSpace]);
      assert.ok(existsSync(join(chosenSpace, '.hi0', 'IDENTITY.md')));
      assert.ok(existsSync(join(chosenSpace, '.hi0', 'MEMORY.md')));
      assert.ok(existsSync(join(chosenSpace, '.hi0', 'skills', 'desktop-workflow', 'SKILL.md')));

      // 3. GET /api/space/file serves safe Space files with Cache-Control: no-store and blocks traversal/symlinks
      writeFileSync(join(chosenSpace, 'out', 'note.txt'), 'space-hello', 'utf8');
      const fileRes = await fetch(`${hub.url}/api/space/file?path=out/note.txt`);
      assert.equal(fileRes.status, 200);
      assert.equal(fileRes.headers.get('cache-control'), 'no-store');
      assert.match(fileRes.headers.get('content-type') ?? '', /^text\/plain/);
      assert.equal(await fileRes.text(), 'space-hello');

      const escapeRes = await fetch(`${hub.url}/api/space/file?path=../outside-secret.txt`);
      assert.equal(escapeRes.status, 403);

      symlinkSync(outsideFile, join(chosenSpace, 'out', 'leak.txt'));
      const symlinkEscapeRes = await fetch(`${hub.url}/api/space/file?path=out/leak.txt`);
      assert.equal(symlinkEscapeRes.status, 403);

      // 4. POST /api/space/open-finder opens dir or reveals file, rejects escape
      const openDirRes = await fetch(`${hub.url}/api/space/open-finder`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      assert.equal(openDirRes.status, 200);
      const openFileRes = await fetch(`${hub.url}/api/space/open-finder`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: 'out/note.txt' }),
      });
      assert.equal(openFileRes.status, 200);
      const openBadRes = await fetch(`${hub.url}/api/space/open-finder`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: '../outside-secret.txt' }),
      });
      assert.equal(openBadRes.status, 403);
      const realChosenSpace = realpathSync(chosenSpace);
      assert.deepEqual(finderCalls, [
        [realChosenSpace],
        ['-R', join(realChosenSpace, 'out', 'note.txt')],
      ]);

      // 5. GET/POST /api/agent/memory & GET /api/agent/skills
      const memGetRes = await fetch(`${hub.url}/api/agent/memory`);
      assert.equal(memGetRes.status, 200);
      const memGet = (await memGetRes.json()) as {
        ok: boolean;
        identity: string;
        memory: string;
        identityPath: string;
        memoryPath: string;
      };
      assert.equal(memGet.identityPath, join(chosenSpace, '.hi0', 'IDENTITY.md'));

      const memPostRes = await fetch(`${hub.url}/api/agent/memory`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ memory: '# Space Memory\n\n- Custom fact' }),
      });
      assert.equal(memPostRes.status, 200);
      const memPost = (await memPostRes.json()) as { ok: boolean; memory: string };
      assert.ok(memPost.memory.includes('Custom fact'));

      mkdirSync(join(chosenSpace, '.hi0', 'skills', 'pdf-helper'), { recursive: true });
      writeFileSync(
        join(chosenSpace, '.hi0', 'skills', 'pdf-helper', 'SKILL.md'),
        '---\nname: pdf-helper\ndescription: Extract text from PDFs\n---\nUse pdftotext.\n',
        'utf8',
      );
      const skillsRes = await fetch(`${hub.url}/api/agent/skills`);
      assert.equal(skillsRes.status, 200);
      const skillsBody = (await skillsRes.json()) as {
        ok: boolean;
        skillsDir: string;
        skills: Array<{ id: string; name: string; description: string; filePath: string }>;
      };
      assert.equal(skillsBody.ok, true);
      assert.equal(skillsBody.skillsDir, join(chosenSpace, '.hi0', 'skills'));
      assert.deepEqual(
        skillsBody.skills.map((s) => s.name),
        ['desktop-workflow', 'pdf-helper'],
      );
      assert.ok(skillsBody.skills.every((s) => typeof s.id === 'string' && typeof s.filePath === 'string'));

      // 6. GET/POST/DELETE /api/agent/reminders (both nested schedule and flat everyMinutes/runAt)
      const remCreateRes = await fetch(`${hub.url}/api/agent/reminders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'Daily digest',
          prompt: 'Check downloads folder',
          everyMinutes: 30,
        }),
      });
      assert.equal(remCreateRes.status, 200);
      const remCreate = (await remCreateRes.json()) as {
        ok: boolean;
        reminder: { id: string; title: string };
        reminders: Array<{ id: string }>;
      };
      assert.equal(remCreate.ok, true);
      assert.equal(remCreate.reminders.length, 1);

      const remListRes = await fetch(`${hub.url}/api/agent/reminders`);
      const remList = (await remListRes.json()) as { reminders: Array<{ id: string }> };
      assert.equal(remList.reminders.length, 1);

      const remDelRes = await fetch(
        `${hub.url}/api/agent/reminders?id=${encodeURIComponent(remCreate.reminder.id)}`,
        { method: 'DELETE' },
      );
      assert.equal(remDelRes.status, 200);
      const remDel = (await remDelRes.json()) as { ok: boolean; reminders: unknown[] };
      assert.equal(remDel.reminders.length, 0);
    } finally {
      await hub.close();
    }
  }),
);

test(
  'linked host folders persist, mount via virtiofs at /projects/<name>, and complete MCP one-click approval',
  withTempDir(async (dir) => {
    const baseDataDir = join(dir, 'app-support');
    const chosenSpace = join(dir, 'Hi0');
    const hostProject = join(dir, 'projects-outside', 'wgcna');
    mkdirSync(hostProject, { recursive: true });
    writeFileSync(join(hostProject, 'expr.csv'), 'gene,sample1\nTP53,12.4\n', 'utf8');

    const spaceConfig = new SpaceConfigManager(baseDataDir);
    spaceConfig.selectSpace(chosenSpace);

    // 1. Sensitive roots rejected; subdirs inside Space resolve directly without mounting
    assert.throws(() => spaceConfig.addLinkedFolder('/etc'));
    const insideSub = join(chosenSpace, 'my-inside-proj');
    mkdirSync(insideSub, { recursive: true });
    const insideRes = spaceConfig.addLinkedFolder(insideSub);
    assert.equal(insideRes.alreadyInSpace, true);
    assert.equal(insideRes.changed, false);
    assert.equal(insideRes.containerPath, '/workspace/my-inside-proj');

    // 2. VirtioFS mount flag generation on AppleContainerVmDriver
    const driver = new AppleContainerVmDriver({
      baseDataDir,
      workspaceDir: chosenSpace,
      linkedFolders: [
        {
          id: 'wgcna',
          name: 'wgcna',
          hostPath: realpathSync(hostProject),
          mountName: 'wgcna',
          addedAt: new Date().toISOString(),
        },
      ],
    });
    const runArgs = driver.buildContainerRunArgs();
    assert.ok(
      runArgs.includes(`type=virtiofs,source=${realpathSync(hostProject)},target=/projects/wgcna`),
      'buildContainerRunArgs must include virtiofs mount for linked host folder',
    );

    // 3. End-to-end MCP link_host_folder -> pending approval -> resolve(allow) -> list & read
    let vmLinkedUpdates = 0;
    const hub = await createHubServer({
      port: 0,
      baseDataDir,
      spaceConfig,
      workspaceDir: chosenSpace,
      vm: {
        status: async () => ({
          runtime: 'apple-container',
          vmName: 'hi0-space',
          image: 'hi0-runtime:v1',
          vmRunning: true,
          waylandReady: true,
          workspaceDir: chosenSpace,
          apps: [],
        }),
        launchApp: async () => ({ ok: true, app: 'foot', pid: 1, apps: [] }),
        installApp: async () => ({ ok: true, apps: [] }),
        reset: async () => ({
          runtime: 'apple-container',
          vmName: 'hi0-space',
          image: 'hi0-runtime:v1',
          vmRunning: true,
          waylandReady: true,
          workspaceDir: chosenSpace,
          apps: [],
        }),
        setLinkedFolders: async () => {
          vmLinkedUpdates += 1;
          return { changed: true, recreated: true };
        },
      },
    });

    try {
      // Register agent user first before invoking MCP tool
      await fetch(`${hub.url}/api/users`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: 'cursor', displayName: 'Grok Build' }),
      });

      // Trigger MCP workspace_files link_host_folder in background (waits for user approval)
      const mcpPromise = fetch(`${hub.url}/api/mcp/call`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tool: 'workspace_files',
          client: 'cursor',
          input: {
            action: 'link_host_folder',
            path: hostProject,
            reason: '运行 WGCNA 共表达网络分析',
          },
        }),
      }).then((r) => r.json() as Promise<{ ok: boolean; data?: Record<string, unknown> }>);

      // Poll pending approval request and approve it
      let reqId = '';
      for (let i = 0; i < 20; i++) {
        const res = await fetch(`${hub.url}/api/space/linked-folders`);
        const body = (await res.json()) as {
          pendingRequests: Array<{ id: string; name: string; client: string }>;
        };
        if (body.pendingRequests.length > 0) {
          reqId = body.pendingRequests[0].id;
          assert.equal(body.pendingRequests[0].name, 'wgcna');
          assert.equal(body.pendingRequests[0].client, 'cursor');
          break;
        }
        await new Promise((r) => setTimeout(r, 20));
      }
      assert.ok(reqId, 'Pending host folder link request must appear for approval');

      const approveRes = await fetch(
        `${hub.url}/api/space/linked-folders/requests/${encodeURIComponent(reqId)}/resolve`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ decision: 'allow' }),
        },
      );
      assert.equal(approveRes.status, 200);

      const mcpOut = await mcpPromise;
      assert.equal(mcpOut.ok, true);
      assert.equal(mcpOut.data?.linked, true);
      assert.equal(mcpOut.data?.containerPath, '/projects/wgcna');
      assert.equal(mcpOut.data?.reloaded, true);
      assert.equal(vmLinkedUpdates, 1);

      // Now both /api/space/ls and MCP workspace_files can read the exact host file
      const lsRes = await fetch(`${hub.url}/api/space/ls?path=projects/wgcna`);
      assert.equal(lsRes.status, 200);
      const lsBody = (await lsRes.json()) as {
        ok: boolean;
        entries: Array<{ name: string; path: string }>;
      };
      assert.deepEqual(
        lsBody.entries.map((e) => e.name),
        ['expr.csv'],
      );

      const readRes = await fetch(`${hub.url}/api/mcp/call`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tool: 'workspace_files',
          input: { action: 'read', path: '/projects/wgcna/expr.csv' },
        }),
      });
      const readOut = (await readRes.json()) as { ok: boolean; data?: { content?: string } };
      assert.equal(readOut.ok, true);
      assert.ok(readOut.data?.content?.includes('TP53,12.4'));

      // Unlink cleanly
      const delRes = await fetch(`${hub.url}/api/space/linked-folders/wgcna`, {
        method: 'DELETE',
      });
      assert.equal(delRes.status, 200);
      assert.equal(vmLinkedUpdates, 2);
    } finally {
      await hub.close();
    }
  }),
);

test(
  'Fresh uninitialized Hub does not prematurely create defaultSpaceDir and accepts selecting it cleanly',
  withTempDir(async (dir) => {
    const baseDataDir = join(dir, 'app-support');
    const suggestedDefault = join(dir, 'Hi0-Space');
    const spaceConfig = new SpaceConfigManager(baseDataDir, suggestedDefault);

    const hub = await createHubServer({
      port: 0,
      host: '127.0.0.1',
      baseDataDir,
      spaceConfig,
      agentDir: join(baseDataDir, 'agent'),
    });

    try {
      // Hub startup before onboarding completes must not prematurely pollute defaultSpaceDir
      assert.equal(existsSync(suggestedDefault), false);

      // Selecting the suggested default directory in onboarding must succeed cleanly
      const selectRes = await fetch(`${hub.url}/api/space/select`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ spaceDir: suggestedDefault }),
      });
      assert.equal(selectRes.status, 200);
      const body = (await selectRes.json()) as { ok: boolean; initialized: boolean; spaceDir: string };
      assert.equal(body.ok, true);
      assert.equal(body.initialized, true);
      assert.equal(body.spaceDir, suggestedDefault);
      assert.ok(existsSync(join(suggestedDefault, '.hi0', 'space-marker.json')));
      assert.ok(existsSync(join(suggestedDefault, '.hi0', 'IDENTITY.md')));
      assert.ok(existsSync(join(suggestedDefault, '.hi0', 'locale.json')));
    } finally {
      await hub.close();
    }
  }),
);
