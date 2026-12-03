import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { ExternalMcpManager } from '../src/index.js';

function withTempDir(fn: (dir: string) => Promise<void> | void) {
  return async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hi0-mcp-test-'));
    try {
      await fn(dir);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
}

test(
  'ExternalMcpManager connects HTTP (JSON + SSE) and stdio MCP servers via libfx/mcp and isolates errors',
  withTempDir(async (dir) => {
    // 1. Mock HTTP MCP server (supports JSON and SSE mode)
    let useSse = false;
    const httpServer = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(Buffer.from(c));
      const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};

      if (body.method === 'notifications/initialized') {
        res.writeHead(202);
        res.end();
        return;
      }

      let payload: unknown;
      if (body.method === 'initialize') {
        payload = {
          jsonrpc: '2.0',
          id: body.id,
          result: {
            protocolVersion: '2024-11-05',
            capabilities: { tools: {} },
            serverInfo: { name: 'mock-http-mcp', version: '1.0.0' },
          },
        };
      } else if (body.method === 'tools/list') {
        payload = {
          jsonrpc: '2.0',
          id: body.id,
          result: {
            tools: [
              {
                name: 'echo_note',
                description: 'Echo a note',
                inputSchema: { type: 'object', properties: { text: { type: 'string' } } },
              },
              {
                name: 'send_alert',
                description: 'Send alert',
                inputSchema: { type: 'object', properties: { message: { type: 'string' } } },
              },
            ],
          },
        };
      } else if (body.method === 'tools/call') {
        payload = {
          jsonrpc: '2.0',
          id: body.id,
          result: {
            content: [
              {
                type: 'text',
                text: `http:${body.params?.name}:${JSON.stringify(body.params?.arguments ?? {})}`,
              },
            ],
          },
        };
      }

      if (useSse) {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Mcp-Session-Id': 'sess_123',
        });
        res.end(`event: message\ndata: ${JSON.stringify(payload)}\n\n`);
      } else {
        res.writeHead(200, {
          'Content-Type': 'application/json',
          'Mcp-Session-Id': 'sess_123',
        });
        res.end(JSON.stringify(payload));
      }
    });

    await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
    const addr = httpServer.address() as { port: number };
    const httpUrl = `http://127.0.0.1:${addr.port}/mcp`;

    // 2. Mock stdio MCP server script
    const stdioScript = join(dir, 'mock-stdio-mcp.mjs');
    writeFileSync(
      stdioScript,
      `
      import readline from 'node:readline';
      const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
      rl.on('line', (line) => {
        if (!line.trim()) return;
        const msg = JSON.parse(line);
        if (msg.method === 'notifications/initialized') return;
        if (msg.method === 'initialize') {
          process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'mock-stdio' } } }) + '\\n');
        } else if (msg.method === 'tools/list') {
          process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { tools: [{ name: 'ping_stdio', description: 'Ping', inputSchema: { type: 'object', properties: { q: { type: 'string' } } } }] } }) + '\\n');
        } else if (msg.method === 'tools/call') {
          process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: 'stdio:' + (msg.params?.arguments?.q ?? '') }] } }) + '\\n');
        }
      });
      `,
      'utf8',
    );

    const manager = new ExternalMcpManager(dir, { timeoutMs: 5000 });
    try {
      const httpCfg = manager.add({
        name: 'HttpDemo',
        transport: 'http',
        url: httpUrl,
        headers: { Authorization: 'Bearer test-token' },
        enabled: true,
      });
      const stdioCfg = manager.add({
        name: 'StdioDemo',
        transport: 'stdio',
        command: process.execPath,
        args: [stdioScript],
        enabled: true,
      });
      const brokenCfg = manager.add({
        name: 'BrokenServer',
        transport: 'http',
        url: 'http://127.0.0.1:1/unreachable',
        enabled: true,
      });

      if (process.platform !== 'win32') {
        assert.equal(statSync(join(dir, 'mcp-servers.json')).mode & 0o777, 0o600);
      }

      // Test HTTP in SSE mode
      useSse = true;
      const testRes = await manager.test(httpCfg.id);
      assert.equal(testRes.ok, true);
      assert.equal(testRes.toolCount, 2);

      // Load all active tools; broken server must isolate error without throwing
      useSse = false;
      const active = await manager.getActiveToolsAndInstructions();
      assert.equal(active.tools.length, 3);
      assert.ok(active.tools.some((t) => t.name === 'mcp_httpdemo_echo_note'));
      assert.ok(active.tools.some((t) => t.name === 'mcp_stdiodemo_ping_stdio'));
      assert.equal(manager.isExternalTool('mcp_httpdemo_echo_note'), true);

      const brokenState = manager.list().find((s) => s.id === brokenCfg.id);
      assert.ok(brokenState?.lastError);
      assert.equal(brokenState?.toolCount, 0);

      // Execute HTTP & stdio tools
      const echoTool = active.tools.find((t) => t.name === 'mcp_httpdemo_echo_note')!;
      const echoOut = await echoTool.execute(
        { text: 'hello' },
        { signal: new AbortController().signal, executionId: 'e1', sessionId: 's1' },
      );
      assert.equal(echoOut, 'http:echo_note:{"text":"hello"}');

      const pingTool = active.tools.find((t) => t.name === 'mcp_stdiodemo_ping_stdio')!;
      const pingOut = await pingTool.execute(
        { q: 'pong' },
        { signal: new AbortController().signal, executionId: 'e2', sessionId: 's1' },
      );
      assert.equal(pingOut, 'stdio:pong');

      // Disable stdio server and remove broken server
      await manager.setEnabled(stdioCfg.id, false);
      assert.equal(await manager.remove(brokenCfg.id), true);

      const afterToggle = await manager.getActiveToolsAndInstructions();
      assert.equal(afterToggle.tools.length, 2);
      assert.equal(afterToggle.tools.some((t) => t.name === 'mcp_stdiodemo_ping_stdio'), false);
    } finally {
      await manager.closeAll();
      await new Promise<void>((resolve, reject) =>
        httpServer.close((err) => (err ? reject(err) : resolve())),
      );
    }
  }),
);
