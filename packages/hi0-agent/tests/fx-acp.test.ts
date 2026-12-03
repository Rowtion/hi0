import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  AgentSpaceStore,
  ApprovalGateManager,
  buildFxRuntimeConfig,
  composeAgentInstructions,
  Hi0AgentRunner,
  requiresHumanApproval,
  type AgentStreamEvent,
  type RunnerToolDefinition,
} from '../src/index.js';

function withTempDir(fn: (dir: string) => Promise<void> | void) {
  return async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hi0-fx-acp-test-'));
    try {
      await fn(dir);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
}

function sampleTools(): RunnerToolDefinition[] {
  return [
    {
      name: 'ui_screenshot',
      description: 'Capture live desktop screenshot',
      inputSchema: { type: 'object', properties: {} },
    },
    {
      name: 'shell_exec',
      description: 'Run shell command',
      inputSchema: { type: 'object', properties: { command: { type: 'string' } } },
    },
    {
      name: 'workspace_files',
      description: 'Read/write workspace files',
      inputSchema: { type: 'object', properties: { action: { type: 'string' } } },
    },
  ];
}

test('buildFxRuntimeConfig maps providers to native fx protocols and container loopback proxy', () => {
  const anth = buildFxRuntimeConfig({
    activeProvider: 'anthropic',
    model: 'claude-sonnet-4-5',
    baseUrl: 'https://api.anthropic.com/v1',
    apiKey: 'sk-ant-test',
    runningInContainer: true,
  });
  assert.equal(anth.fxProviderName, 'hi0_anthropic');
  assert.equal(anth.settings.providers?.hi0_anthropic.protocol, 'anthropic-messages');
  assert.equal(anth.settings.providers?.hi0_anthropic.base_url, 'https://api.anthropic.com/v1');
  assert.deepEqual(anth.settings.providers?.hi0_anthropic.auth, {
    type: 'bearer',
    env: 'HI0_FX_API_KEY',
  });
  assert.equal(anth.env.HI0_FX_API_KEY, 'sk-ant-test');
  assert.equal(anth.settings.permission_mode, 'full-access');
  assert.equal(anth.settings.auto_compact_percent, 80);
  assert.equal(anth.settings.auto_upgrade, false);
  assert.equal(anth.loopbackProxyTarget, null);

  const openai = buildFxRuntimeConfig({
    activeProvider: 'openai',
    model: 'gpt-5',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: 'sk-openai-test',
    runningInContainer: true,
  });
  assert.equal(openai.settings.providers?.hi0_openai.protocol, 'openai-responses');

  const ollama = buildFxRuntimeConfig({
    activeProvider: 'ollama',
    model: 'qwen2.5-coder:14b',
    baseUrl: 'http://127.0.0.1:11434/v1',
    apiKey: '',
    runningInContainer: true,
  });
  assert.equal(ollama.settings.providers?.hi0_ollama.protocol, 'openai-chat-completions');
  assert.deepEqual(ollama.settings.providers?.hi0_ollama.auth, { type: 'none' });
  assert.equal(ollama.loopbackProxyTarget, 'http://127.0.0.1:11434/v1');
  assert.equal(ollama.loopbackProviderKey, 'hi0_ollama');
  assert.equal(ollama.loopbackPathPrefix, '/v1');

  const gw = buildFxRuntimeConfig({
    activeProvider: 'gateway',
    model: 'anthropic/claude-sonnet-4.5',
    baseUrl: '',
    apiKey: 'vck-test',
    runningInContainer: true,
  });
  assert.equal(gw.fxProviderName, 'gateway');
  assert.equal(gw.env.AI_GATEWAY_API_KEY, 'vck-test');
});

test('Tier-0 full-access approval policy auto-approves inside Hi0 OS while keeping strict/permissive intact', withTempDir((dir) => {
  assert.equal(requiresHumanApproval('payment', 'full-access'), false);
  assert.equal(requiresHumanApproval('delete', 'full-access'), false);
  assert.equal(requiresHumanApproval('privileged', 'full-access'), false);

  const gate = new ApprovalGateManager({ agentDir: dir, defaultPolicyMode: 'full-access' });
  assert.equal(gate.getPolicyMode(), 'full-access');
  assert.equal(gate.requiresApproval('delete'), false);
  assert.equal(gate.requiresApproval('payment'), false);

  // Can be tightened in the future when users bring payment/credentials
  gate.setPolicyMode('permissive');
  assert.equal(gate.getPolicyMode(), 'permissive');
  assert.equal(gate.requiresApproval('payment'), true);
}));

test('composeAgentInstructions uses Tier-0 in-container framing for fx-acp-container', () => {
  const prompt = composeAgentInstructions(
    { name: 'Nova', persona: 'Calm personal companion' },
    { runtimeMode: 'fx-acp-container' },
  );
  assert.ok(prompt.includes('Personal Super-Agent'));
  assert.ok(prompt.includes('Tier-0 root administrator privileges'));
  assert.ok(prompt.includes('strictly confined inside Hi0 OS'));
  assert.ok(prompt.includes('concurrent subagents'));
});

test(
  'Hi0AgentRunner runs end-to-end over hi0_agent_bridge.py + hi0_kernel_mcp.py with streaming, compaction, and MCP tools',
  { skip: process.platform === 'win32' },
  withTempDir(async (dir) => {
    const agentDir = join(dir, 'agent');
    const spaceDir = join(dir, 'space');
    const fakeFxPath = join(dir, 'fake-fx');

    // Fake fx binary speaking real ACP JSON-RPC + calling the hi0-kernel stdio MCP server
    writeFileSync(
      fakeFxPath,
      `#!/usr/bin/env python3
import json, os, subprocess, sys

def send(obj):
    sys.stdout.write(json.dumps(obj) + "\\n")
    sys.stdout.flush()

session_id = "acp_sess_test_1"
kernel_mcp_spec = None

while True:
    raw = sys.stdin.readline()
    if not raw:
        break
    line = raw.strip()
    if not line:
        continue
    msg = json.loads(line)
    method = msg.get("method")
    mid = msg.get("id")
    params = msg.get("params") or {}

    if method == "initialize":
        send({
            "jsonrpc": "2.0",
            "id": mid,
            "result": {
                "protocolVersion": 1,
                "agentCapabilities": {
                    "loadSession": True,
                    "promptCapabilities": {"image": True},
                    "mcpCapabilities": {"http": True},
                    "sessionCapabilities": {"resume": {}, "systemPrompt": {}},
                    "_meta": {"fx": {"steering": True}}
                },
                "agentInfo": {"name": "fx", "version": "0.0.17-test"}
            }
        })
    elif method == "session/new":
        mcps = params.get("mcpServers") or []
        for s in mcps:
            if s.get("name") == "hi0-kernel":
                kernel_mcp_spec = s
        send({
            "jsonrpc": "2.0",
            "id": mid,
            "result": {"sessionId": session_id}
        })
    elif method == "session/resume":
        send({
            "jsonrpc": "2.0",
            "id": mid,
            "result": {"sessionId": params.get("sessionId") or session_id}
        })
    elif method == "session/prompt":
        prompt_text = ""
        for blk in params.get("prompt") or []:
            if isinstance(blk, dict) and blk.get("type") == "text":
                prompt_text += blk.get("text", "")

        # Emit native thought + compaction + native shell tool + call real hi0-kernel MCP server
        send({
            "jsonrpc": "2.0",
            "method": "session/update",
            "params": {"sessionId": session_id, "update": {"sessionUpdate": "agent_thought_chunk", "content": {"type": "text", "text": "checking desktop"}}}
        })
        send({
            "jsonrpc": "2.0",
            "method": "session/update",
            "params": {"sessionId": session_id, "update": {"sessionUpdate": "tool_call", "toolCallId": "native_1", "title": "shell", "_meta": {"fx": {"toolName": "shell"}}}}
        })
        send({
            "jsonrpc": "2.0",
            "method": "session/update",
            "params": {"sessionId": session_id, "update": {"sessionUpdate": "tool_call_update", "toolCallId": "native_1", "status": "completed"}}
        })

        mcp_tools_seen = []
        shot_images = 0
        if kernel_mcp_spec:
            mcp_env = os.environ.copy()
            for item in kernel_mcp_spec.get("env") or []:
                mcp_env[item["name"]] = item["value"]
            p = subprocess.Popen(
                [kernel_mcp_spec["command"], *(kernel_mcp_spec.get("args") or [])],
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                env=mcp_env,
                text=True,
            )
            assert p.stdin and p.stdout
            p.stdin.write(json.dumps({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2024-11-05"}}) + "\\n")
            p.stdin.flush()
            _ = p.stdout.readline()

            p.stdin.write(json.dumps({"jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {}}) + "\\n")
            p.stdin.flush()
            list_resp = json.loads(p.stdout.readline())
            mcp_tools_seen = [t["name"] for t in list_resp.get("result", {}).get("tools", [])]

            p.stdin.write(json.dumps({"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "ui_screenshot", "arguments": {}}}) + "\\n")
            p.stdin.flush()
            call_resp = json.loads(p.stdout.readline())
            for item in call_resp.get("result", {}).get("content", []):
                if item.get("type") == "image":
                    shot_images += 1

            p.stdin.close()
            p.wait(timeout=5)

        reply = f"ACP reply ({len(mcp_tools_seen)} kernel tools, {shot_images} shot img): {prompt_text}"
        send({
            "jsonrpc": "2.0",
            "method": "session/update",
            "params": {"sessionId": session_id, "update": {"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": reply}}}
        })
        send({
            "jsonrpc": "2.0",
            "id": mid,
            "result": {"stopReason": "end_turn"}
        })
`,
      'utf8',
    );
    chmodSync(fakeFxPath, 0o755);

    const store = new AgentSpaceStore(agentDir, { spaceDir });
    store.updateConfig({
      name: 'Nova',
      activeProvider: 'openrouter',
      apiKey: 'sk-or-test',
      model: 'anthropic/claude-sonnet-4.5',
    });

    const events: AgentStreamEvent[] = [];
    const tinyPngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

    const runner = new Hi0AgentRunner({
      store,
      toolDefinitions: sampleTools(),
      executeTool: async (tool) => {
        if (tool === 'ui_screenshot') {
          return {
            ok: true,
            epoch: 1,
            controlState: 'AGENT_CONTROL',
            data: { mimeType: 'image/png', dataBase64: tinyPngBase64 },
          };
        }
        return { ok: true, epoch: 1, controlState: 'AGENT_CONTROL', data: { ok: true } };
      },
      getControlState: () => 'HUMAN_TAKEOVER',
      acquireControl: () => {},
      releaseControl: () => {},
      fxAcp: {
        mode: 'local',
        localFxBin: fakeFxPath,
        localFxHome: join(agentDir, 'fx-home'),
        cwd: spaceDir,
      },
      onEvent: (ev) => events.push(ev),
    });

    try {
      assert.equal(runner.getApprovalGate().getPolicyMode(), 'full-access');
      await runner.sendMessage('看看桌面上有什么', { dialogOpen: true });
      // Wait for queue to settle
      for (let i = 0; i < 100 && runner.getStatus().state !== 'idle'; i += 1) {
        await new Promise((r) => setTimeout(r, 30));
      }

      const status = runner.getStatus();
      assert.equal(status.runtimeEngine, 'fx-acp-local');
      assert.equal(status.runtimeVersion, '0.0.17-test');
      assert.equal(status.capabilities?.subagents, true);
      assert.equal(status.capabilities?.compaction, true);
      assert.equal(status.lastError, null);

      const messages = store.listMessages();
      const assistant = messages.find((m) => m.role === 'assistant');
      assert.ok(assistant, 'assistant reply should be saved');
      assert.ok(assistant.content.includes('1 shot img'), `unexpected reply: ${assistant.content}`);
      assert.ok(
        assistant.toolCalls?.some((t) => t.tool === 'shell' && t.ok),
        'native fx shell tool should be recorded in toolCalls',
      );
      assert.ok(
        assistant.toolCalls?.some((t) => t.tool === 'ui_screenshot' && t.ok),
        'hi0-kernel MCP ui_screenshot tool should be recorded in toolCalls',
      );
      assert.ok(
        events.some((e) => e.type === 'agent.thought'),
        'thought_delta should emit agent.thought',
      );
      assert.equal(store.getAcpSessionId(), 'acp_sess_test_1');

      // Verify spaces, threads, upload attachment, and per-thread ACP session + Daily Echo card
      const spaces = store.listSpaces();
      assert.ok(spaces.length >= 4, 'default spaces should be seeded');
      const customSpace = store.createSpace('专题测试');
      assert.equal(customSpace.name, '专题测试');

      const uploaded = store.saveInputAttachment('brief.txt', Buffer.from('hello hi0', 'utf8'));
      assert.equal(uploaded.kind, 'file');
      assert.ok(uploaded.relPath.startsWith('input/'));

      const thread = store.createThread({ spaceId: customSpace.id, title: '测试专题' });
      await runner.sendMessage('帮我处理附件', {
        dialogOpen: true,
        threadId: thread.id,
        attachments: [uploaded],
      });
      for (let i = 0; i < 100 && runner.getStatus().state !== 'idle'; i += 1) {
        await new Promise((r) => setTimeout(r, 30));
      }

      const loadedThread = store.getThread(thread.id);
      assert.ok(loadedThread, 'thread should persist');
      assert.equal(loadedThread.messages.length, 2, 'thread should contain user + assistant messages');
      assert.equal(loadedThread.messages[0].attachments?.[0]?.name, 'brief.txt');
      assert.ok(loadedThread.acpSessionId, 'thread should receive its own ACP session id');

      const dailyAfter = store.listMessages();
      const echoMsg = dailyAfter.find((m) => m.echoThread?.threadId === thread.id);
      assert.ok(echoMsg, 'Daily Mainline should receive an Echo card for the completed thread');
    } finally {
      await runner.close();
    }
  }),
);
