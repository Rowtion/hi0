#!/usr/bin/env node
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline';
import {
  buildToolListForClient,
  CODE_MODE_MCP_TOOL_DEFINITIONS,
  detectMcpAppHostProfile,
  HI0_AGENT_PROACTIVE_GUIDE,
  HI0_BEHAVIOR_CHARTER,
  HI0_CODE_MODE_INSTRUCTIONS,
  HI0_PURE_WAYLAND_POLICY_NOTE,
  MCP_APP_EXTENSION_ID,
  MCP_APP_MIME_TYPE,
  type McpAppHostProfile,
} from '@hi0/wland-hub';
import { MCP_TOOL_CATALOG } from './index.js';

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
  result?: unknown;
  error?: unknown;
}

const DEFAULT_PROTOCOL_VERSION = '2024-11-05';
const SERVER_INFO = {
  name: 'hi0-computer',
  version: '0.2.2',
};

function sendMessage(payload: Record<string, unknown>): void {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
}

function sendResult(id: string | number | null, result: unknown): void {
  sendMessage({ jsonrpc: '2.0', id, result });
}

function sendError(id: string | number | null, code: number, message: string): void {
  sendMessage({ jsonrpc: '2.0', id, error: { code, message } });
}

async function handleToolCall(
  hubUrl: string,
  params: Record<string, unknown> | undefined,
  clientName: string,
  userId?: string,
  sessionId?: string,
  mcpAppHostProfile: McpAppHostProfile = 'none',
): Promise<{
  content: Array<Record<string, unknown>>;
  isError: boolean;
  structuredContent?: Record<string, unknown>;
  _meta?: Record<string, unknown>;
}> {
  const name = typeof params?.name === 'string' ? params.name : '';
  const args =
    params?.arguments && typeof params.arguments === 'object' && !Array.isArray(params.arguments)
      ? (params.arguments as Record<string, unknown>)
      : {};

  if (!name) {
    return {
      isError: true,
      content: [{ type: 'text', text: JSON.stringify({ ok: false, error: 'Tool name is required' }) }],
    };
  }

  const requestedTimeout = typeof args.timeoutMs === 'number' && Number.isFinite(args.timeoutMs)
    ? args.timeoutMs
    : 0;
  const fetchTimeoutMs = Math.max(
    90_000,
    Math.min(Math.max(requestedTimeout + 30_000, name === 'app_launch' && args.installIfMissing ? 210_000 : 90_000), 330_000),
  );

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Hi0-Client': clientName,
    };
    if (userId) {
      headers['X-Hi0-User'] = userId;
    }
    if (sessionId) {
      headers['Mcp-Session-Id'] = sessionId;
    }
    if (mcpAppHostProfile !== 'none') {
      headers['X-Hi0-Mcp-Apps'] = mcpAppHostProfile;
    }
    const res = await fetch(`${hubUrl}/api/mcp/call`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ tool: name, input: args }),
      signal: AbortSignal.timeout(fetchTimeoutMs),
    });

    const body = (await res.json()) as {
      ok?: boolean;
      data?: Record<string, unknown>;
      _meta?: Record<string, unknown>;
      mcpAppResult?: {
        isError: boolean;
        content: Array<Record<string, unknown>>;
        structuredContent?: Record<string, unknown>;
        _meta?: Record<string, unknown>;
      };
      [key: string]: unknown;
    };

    if (body.mcpAppResult && typeof body.mcpAppResult === 'object') {
      return body.mcpAppResult;
    }

    const resultMeta =
      body._meta && typeof body._meta === 'object' && !Array.isArray(body._meta)
        ? body._meta
        : undefined;
    const cleanBody: Record<string, unknown> = { ...body };
    delete cleanBody._meta;

    if (
      body.ok &&
      name === 'hi0_execute' &&
      body.data &&
      typeof body.data.screenshotBase64 === 'string'
    ) {
      const imageBase64 = body.data.screenshotBase64;
      const mimeType =
        typeof body.data.screenshotMimeType === 'string'
          ? body.data.screenshotMimeType
          : 'image/png';
      const sanitizedData = { ...body.data };
      delete sanitizedData.screenshotBase64;
      delete sanitizedData.screenshotMimeType;
      const summary = { ...cleanBody, data: sanitizedData };
      return {
        isError: false,
        content: [
          { type: 'image', data: imageBase64, mimeType },
          { type: 'text', text: JSON.stringify(summary) },
        ],
        ...(resultMeta ? { _meta: resultMeta } : {}),
      };
    }

    const isImagePayload =
      body.ok &&
      body.data &&
      typeof body.data.dataBase64 === 'string' &&
      (name === 'ui_screenshot' ||
        name === 'hi0_screenshot' ||
        (name === 'workspace_files' && body.data?.kind === 'image') ||
        (typeof body.data.mimeType === 'string' && body.data.mimeType.startsWith('image/')));

    if (isImagePayload && body.data && typeof body.data.dataBase64 === 'string') {
      const imageBase64 = body.data.dataBase64;
      const mimeType = typeof body.data.mimeType === 'string' ? body.data.mimeType : 'image/png';
      const sanitizedData = { ...body.data };
      delete sanitizedData.dataBase64;
      const summary = { ...cleanBody, data: sanitizedData };
      return {
        isError: false,
        content: [
          { type: 'image', data: imageBase64, mimeType },
          { type: 'text', text: JSON.stringify(summary) },
        ],
        ...(resultMeta ? { _meta: resultMeta } : {}),
      };
    }

    return {
      isError: !body.ok,
      content: [{ type: 'text', text: JSON.stringify(cleanBody) }],
      ...(resultMeta ? { _meta: resultMeta } : {}),
    };
  } catch (err) {
    return {
      isError: true,
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            ok: false,
            error: {
              code: 'INTERNAL_ERROR',
              message: `Failed to reach Hi0 Hub (${hubUrl}): ${(err as Error).message}`,
            },
          }),
        },
      ],
    };
  }
}

function isConcurrentReadOnlyRequest(msg: JsonRpcRequest): boolean {
  const method = msg.method ?? '';
  if (
    method === 'ping' ||
    method === 'tools/list' ||
    method === 'resources/list' ||
    method === 'resources/templates/list' ||
    method === 'resources/read' ||
    method === 'prompts/list' ||
    method === 'prompts/get'
  ) {
    return true;
  }
  if (method === 'tools/call') {
    const toolName = typeof msg.params?.name === 'string' ? msg.params.name : '';
    if (
      toolName === 'app_list' ||
      toolName === 'hi0_search' ||
      toolName === 'ui_observe' ||
      toolName === 'ui_screenshot' ||
      toolName === 'hi0_screenshot' ||
      toolName === 'hi0_app_frame' ||
      toolName === 'hi0_present_rpc'
    ) {
      return true;
    }
    if (toolName === 'hi0_execute') {
      const args =
        msg.params?.arguments && typeof msg.params.arguments === 'object'
          ? (msg.params.arguments as Record<string, unknown>)
          : {};
      if (args.code === undefined || (typeof args.code === 'string' && !args.code.trim())) {
        return true;
      }
    }
    if (toolName === 'workspace_files') {
      const args =
        msg.params?.arguments && typeof msg.params.arguments === 'object'
          ? (msg.params.arguments as Record<string, unknown>)
          : {};
      const act = typeof args.action === 'string' ? args.action : 'list';
      return act === 'list' || act === 'read' || act === 'stat' || act === 'resolve_host_path';
    }
  }
  return false;
}

export function startMcpStdioServer(hubUrl = process.env.HI0_HUB_URL ?? 'http://127.0.0.1:17700'): void {
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  let writeChain = Promise.resolve();
  const explicitUser = (process.env.HI0_USER ?? '').trim().slice(0, 64);
  let clientName = explicitUser || 'mcp-stdio';
  const stdioSessionId = `stdio_${randomUUID().slice(0, 12)}`;
  let clientSupportsRoots = false;
  let mcpAppHostProfile: McpAppHostProfile = 'none';
  let rootsSynced = false;
  let serverReqSeq = 0;
  const pendingClientResponses = new Map<
    string,
    { resolve: (msg: JsonRpcRequest) => void; timer: ReturnType<typeof setTimeout> }
  >();

  const pushRootsToHub = async (
    roots: Array<{ uri?: string; path?: string; name?: string }>,
    source: 'mcp_roots' | 'stdio_cwd',
  ): Promise<void> => {
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Hi0-Client': clientName,
        'Mcp-Session-Id': stdioSessionId,
      };
      if (explicitUser || clientName) {
        headers['X-Hi0-User'] = explicitUser || clientName;
      }
      await fetch(`${hubUrl}/api/mcp/session/roots`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          sessionId: stdioSessionId,
          client: clientName,
          userId: explicitUser || clientName,
          source,
          roots,
        }),
        signal: AbortSignal.timeout(5_000),
      });
    } catch {
      // Non-fatal if Hub is still booting
    }
  };

  const clearRootsOnHub = (): void => {
    void fetch(
      `${hubUrl}/api/mcp/session/roots?sessionId=${encodeURIComponent(stdioSessionId)}`,
      {
        method: 'DELETE',
        headers: { 'Mcp-Session-Id': stdioSessionId },
        signal: AbortSignal.timeout(1_500),
      },
    ).catch(() => undefined);
  };

  const getFallbackCwdRoots = (): Array<{ path: string }> => {
    const envRaw = (process.env.HI0_AGENT_ROOTS ?? '').trim();
    if (envRaw) {
      return envRaw
        .split(process.platform === 'win32' ? ';' : ':')
        .map((p) => p.trim())
        .filter(Boolean)
        .map((p) => ({ path: p }));
    }
    try {
      const cwd = process.cwd();
      return cwd ? [{ path: cwd }] : [];
    } catch {
      return [];
    }
  };

  const queryClientRoots = (): Promise<Array<{ uri?: string; name?: string }> | null> => {
    return new Promise((resolveQuery) => {
      serverReqSeq += 1;
      const reqId = `hi0-roots-${serverReqSeq}`;
      const timer = setTimeout(() => {
        pendingClientResponses.delete(reqId);
        resolveQuery(null);
      }, 2_500);
      timer.unref?.();
      pendingClientResponses.set(reqId, {
        timer,
        resolve: (resp) => {
          const resultObj =
            resp.result && typeof resp.result === 'object'
              ? (resp.result as { roots?: unknown })
              : null;
          if (resultObj && Array.isArray(resultObj.roots)) {
            const parsed = resultObj.roots
              .filter((r): r is { uri?: string; name?: string } => Boolean(r && typeof r === 'object'))
              .map((r) => ({
                ...(typeof r.uri === 'string' ? { uri: r.uri } : {}),
                ...(typeof r.name === 'string' ? { name: r.name } : {}),
              }));
            resolveQuery(parsed);
          } else {
            resolveQuery(null);
          }
        },
      });
      sendMessage({ jsonrpc: '2.0', id: reqId, method: 'roots/list', params: {} });
    });
  };

  const syncHarnessRoots = async (): Promise<void> => {
    rootsSynced = true;
    if (clientSupportsRoots) {
      const clientRoots = await queryClientRoots();
      if (clientRoots && clientRoots.length > 0) {
        await pushRootsToHub(clientRoots, 'mcp_roots');
        return;
      }
      if (clientRoots && clientRoots.length === 0) {
        // Client explicitly declared empty roots -> honor least privilege (clear roots)
        await pushRootsToHub([], 'mcp_roots');
        return;
      }
    }
    const fallback = getFallbackCwdRoots();
    if (fallback.length > 0) {
      await pushRootsToHub(fallback, 'stdio_cwd');
    }
  };

  const dispatchMessage = async (msg: JsonRpcRequest): Promise<void> => {
      const id = msg.id !== undefined ? msg.id : null;
      const hasId = msg.id !== undefined;
      const method = msg.method ?? '';

      if (method === 'notifications/initialized') {
        if (!rootsSynced) {
          void syncHarnessRoots();
        }
        return;
      }

      if (method === 'notifications/roots/list_changed') {
        void syncHarnessRoots();
        return;
      }

      if (method.startsWith('notifications/')) {
        return;
      }

      if (method === 'initialize') {
        const clientVersion =
          typeof msg.params?.protocolVersion === 'string'
            ? msg.params.protocolVersion
            : DEFAULT_PROTOCOL_VERSION;
        const info = msg.params?.clientInfo as { name?: unknown } | undefined;
        if (typeof info?.name === 'string' && info.name.trim()) {
          clientName = info.name.trim().slice(0, 64);
        }
        const caps = msg.params?.capabilities as { roots?: unknown } | undefined;
        clientSupportsRoots = Boolean(caps && typeof caps === 'object' && caps.roots !== undefined);
        mcpAppHostProfile = detectMcpAppHostProfile(msg.params);
        const supportsMcpApps = mcpAppHostProfile !== 'none';
        const legacyMode = process.env.HI0_MCP_LEGACY_TOOLS === '1';
        sendResult(id, {
          protocolVersion: clientVersion,
          capabilities: {
            tools: {},
            resources: {},
            prompts: {},
            ...(supportsMcpApps
              ? { extensions: { [MCP_APP_EXTENSION_ID]: { mimeTypes: [MCP_APP_MIME_TYPE] } } }
              : {}),
          },
          serverInfo: SERVER_INFO,
          instructions: legacyMode
            ? `Connected to Hi0 (isolated Linux ARM64 desktop). ${HI0_BEHAVIOR_CHARTER} Use app_launch for GUI apps/URLs/scripts, and hi0-app install/register/open in shell_exec for Linux or self-built apps. Read MCP resources hi0://space/overview, hi0://store/catalog, and hi0://apps/<appId>/guide. For login/2FA, call human_takeover (Hi0 never stores passwords). ${HI0_PURE_WAYLAND_POLICY_NOTE} ${HI0_AGENT_PROACTIVE_GUIDE}`
            : `Connected to Hi0 (isolated Linux desktop — Hi0 Code Mode). ${HI0_CODE_MODE_INSTRUCTIONS} ${HI0_PURE_WAYLAND_POLICY_NOTE} ${HI0_AGENT_PROACTIVE_GUIDE}`,
        });
        if (!clientSupportsRoots) {
          void syncHarnessRoots();
        }
        return;
      }

      if (method === 'ping') {
        if (hasId) sendResult(id, {});
        return;
      }

      if (method === 'tools/list') {
        const legacyMode = process.env.HI0_MCP_LEGACY_TOOLS === '1';
        const activeTools = legacyMode ? MCP_TOOL_CATALOG : CODE_MODE_MCP_TOOL_DEFINITIONS;
        sendResult(id, {
          tools: buildToolListForClient(activeTools, mcpAppHostProfile),
        });
        return;
      }

      if (method === 'resources/list') {
        try {
          const res = await fetch(`${hubUrl}/api/mcp/resources`, {
            signal: AbortSignal.timeout(10_000),
          });
          const data = (await res.json()) as { resources?: unknown[] };
          if (hasId) sendResult(id, { resources: Array.isArray(data.resources) ? data.resources : [] });
        } catch (err) {
          if (hasId) sendError(id, -32603, `Failed to list resources: ${(err as Error).message}`);
        }
        return;
      }

      if (method === 'resources/templates/list') {
        try {
          const res = await fetch(`${hubUrl}/api/mcp/resources`, {
            signal: AbortSignal.timeout(10_000),
          });
          const data = (await res.json()) as { resourceTemplates?: unknown[] };
          if (hasId) {
            sendResult(id, {
              resourceTemplates: Array.isArray(data.resourceTemplates) ? data.resourceTemplates : [],
            });
          }
        } catch (err) {
          if (hasId) {
            sendError(id, -32603, `Failed to list resource templates: ${(err as Error).message}`);
          }
        }
        return;
      }

      if (method === 'resources/read') {
        const uri = typeof msg.params?.uri === 'string' ? msg.params.uri : '';
        try {
          const headers: Record<string, string> = { 'Content-Type': 'application/json' };
          if (explicitUser || clientName) headers['X-Hi0-User'] = explicitUser || clientName;
          const res = await fetch(`${hubUrl}/api/mcp/resources/read`, {
            method: 'POST',
            headers,
            body: JSON.stringify({ uri }),
            signal: AbortSignal.timeout(15_000),
          });
          const data = (await res.json()) as { ok?: boolean; contents?: unknown[]; error?: string };
          if (!res.ok || !data.ok || !Array.isArray(data.contents)) {
            if (hasId) sendError(id, -32002, data.error ?? `Resource not found: ${uri}`);
            return;
          }
          if (hasId) sendResult(id, { contents: data.contents });
        } catch (err) {
          if (hasId) sendError(id, -32603, `Failed to read resource: ${(err as Error).message}`);
        }
        return;
      }

      if (method === 'prompts/list') {
        try {
          const res = await fetch(`${hubUrl}/api/mcp/prompts`, {
            signal: AbortSignal.timeout(10_000),
          });
          const data = (await res.json()) as { prompts?: unknown[] };
          if (hasId) sendResult(id, { prompts: Array.isArray(data.prompts) ? data.prompts : [] });
        } catch (err) {
          if (hasId) sendError(id, -32603, `Failed to list prompts: ${(err as Error).message}`);
        }
        return;
      }

      if (method === 'prompts/get') {
        const name = typeof msg.params?.name === 'string' ? msg.params.name : '';
        const promptArgs =
          msg.params?.arguments &&
          typeof msg.params.arguments === 'object' &&
          !Array.isArray(msg.params.arguments)
            ? (msg.params.arguments as Record<string, unknown>)
            : {};
        try {
          const res = await fetch(`${hubUrl}/api/mcp/prompts/get`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, arguments: promptArgs }),
            signal: AbortSignal.timeout(10_000),
          });
          const data = (await res.json()) as {
            ok?: boolean;
            description?: string;
            messages?: unknown[];
            error?: string;
          };
          if (!res.ok || !data.ok || !Array.isArray(data.messages)) {
            if (hasId) sendError(id, -32602, data.error ?? `Prompt not found: ${name}`);
            return;
          }
          if (hasId) {
            sendResult(id, {
              description: data.description ?? '',
              messages: data.messages,
            });
          }
        } catch (err) {
          if (hasId) sendError(id, -32603, `Failed to get prompt: ${(err as Error).message}`);
        }
        return;
      }

      if (method === 'tools/call') {
        const result = await handleToolCall(
          hubUrl,
          msg.params,
          clientName,
          explicitUser || clientName,
          stdioSessionId,
          mcpAppHostProfile,
        );
        if (hasId) sendResult(id, result);
        return;
      }

      if (hasId) {
        sendError(id, -32601, `Method not found: ${method}`);
      }
  };

  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;

    let msg: JsonRpcRequest;
    try {
      msg = JSON.parse(trimmed) as JsonRpcRequest;
    } catch {
      sendError(null, -32700, 'Parse error');
      return;
    }

    // Handle JSON-RPC responses from the client to our server-initiated requests (e.g. roots/list)
    if (!msg.method && msg.id !== undefined && msg.id !== null) {
      const key = String(msg.id);
      const pending = pendingClientResponses.get(key);
      if (pending) {
        clearTimeout(pending.timer);
        pendingClientResponses.delete(key);
        pending.resolve(msg);
      }
      return;
    }

    // Run concurrent-safe read-only requests in parallel once prior mutating writes settle;
    // keep mutating / GUI-driving calls strictly serialized in order.
    if (isConcurrentReadOnlyRequest(msg)) {
      const barrier = writeChain;
      void barrier.then(() => dispatchMessage(msg));
    } else {
      writeChain = writeChain.then(() => dispatchMessage(msg));
    }
  });

  rl.on('close', () => {
    clearRootsOnHub();
  });
}

const isEntrypoint =
  typeof process.argv[1] === 'string' &&
  /(?:^|[\\/])stdio\.(?:js|ts)$/i.test(process.argv[1]);

if (isEntrypoint) {
  startMcpStdioServer();
}
