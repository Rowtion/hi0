#!/usr/bin/env node
import { createInterface } from 'node:readline';
import { HI0_AGENT_PROACTIVE_GUIDE, HI0_PURE_WAYLAND_POLICY_NOTE } from '@hi0/wland-hub';
import { MCP_TOOL_CATALOG } from './index.js';

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

const DEFAULT_PROTOCOL_VERSION = '2024-11-05';
const SERVER_INFO = {
  name: 'hi0-runtime',
  version: '0.1.3',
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
): Promise<{ content: Array<Record<string, unknown>>; isError: boolean }> {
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
    const res = await fetch(`${hubUrl}/api/mcp/call`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ tool: name, input: args }),
      signal: AbortSignal.timeout(fetchTimeoutMs),
    });

    const body = (await res.json()) as {
      ok?: boolean;
      data?: Record<string, unknown>;
      [key: string]: unknown;
    };

    const isImagePayload =
      body.ok &&
      body.data &&
      typeof body.data.dataBase64 === 'string' &&
      (name === 'ui_screenshot' ||
        (name === 'workspace_files' && body.data?.kind === 'image') ||
        (typeof body.data.mimeType === 'string' && body.data.mimeType.startsWith('image/')));

    if (isImagePayload && body.data && typeof body.data.dataBase64 === 'string') {
      const imageBase64 = body.data.dataBase64;
      const mimeType = typeof body.data.mimeType === 'string' ? body.data.mimeType : 'image/png';
      const sanitizedData = { ...body.data };
      delete sanitizedData.dataBase64;
      const summary = { ...body, data: sanitizedData };
      return {
        isError: false,
        content: [
          { type: 'image', data: imageBase64, mimeType },
          { type: 'text', text: JSON.stringify(summary) },
        ],
      };
    }

    return {
      isError: !body.ok,
      content: [{ type: 'text', text: JSON.stringify(body) }],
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

export function startMcpStdioServer(hubUrl = process.env.HI0_HUB_URL ?? 'http://127.0.0.1:17700'): void {
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  let chain = Promise.resolve();
  const explicitUser = (process.env.HI0_USER ?? '').trim().slice(0, 64);
  let clientName = explicitUser || 'mcp-stdio';

  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;

    chain = chain.then(async () => {
      let msg: JsonRpcRequest;
      try {
        msg = JSON.parse(trimmed) as JsonRpcRequest;
      } catch {
        sendError(null, -32700, 'Parse error');
        return;
      }

      const id = msg.id !== undefined ? msg.id : null;
      const hasId = msg.id !== undefined;
      const method = msg.method ?? '';

      if (method === 'notifications/initialized' || method.startsWith('notifications/')) {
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
        sendResult(id, {
          protocolVersion: clientVersion,
          capabilities: { tools: {}, resources: {}, prompts: {} },
          serverInfo: SERVER_INFO,
          instructions: `Connected to Hi0 Space OS (isolated Linux ARM64 desktop). Use app_launch for GUI apps/URLs/scripts, and hi0-app install/register/open in shell_exec for Linux or self-built apps. Read MCP resources hi0://space/overview, hi0://store/catalog, hi0://vault/credentials (zero-secret saved logins usable via ui_act fill_credential), and hi0://apps/<appId>/guide. ${HI0_PURE_WAYLAND_POLICY_NOTE} ${HI0_AGENT_PROACTIVE_GUIDE}`,
        });
        return;
      }

      if (method === 'ping') {
        if (hasId) sendResult(id, {});
        return;
      }

      if (method === 'tools/list') {
        sendResult(id, {
          tools: MCP_TOOL_CATALOG.map((t) => ({
            name: t.name,
            description: t.description,
            inputSchema: t.inputSchema,
          })),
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
        );
        if (hasId) sendResult(id, result);
        return;
      }

      if (hasId) {
        sendError(id, -32601, `Method not found: ${method}`);
      }
    });
  });
}

const isEntrypoint =
  typeof process.argv[1] === 'string' &&
  /(?:^|[\\/])stdio\.(?:js|ts)$/i.test(process.argv[1]);

if (isEntrypoint) {
  startMcpStdioServer();
}
