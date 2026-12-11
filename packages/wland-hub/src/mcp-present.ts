import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import type { DevPortProxyManager } from './dev-port-proxy.js';
import { isValidDevPort } from './dev-port-proxy.js';

export const HI0_MCP_PRESENT_RESOURCE_URI = 'ui://hi0/present-card.html';
export const HI0_MCP_PRESENT_TOOL_NAME = 'hi0_present';
export const HI0_MCP_PRESENT_RPC_TOOL_NAME = 'hi0_present_rpc';

const DEFAULT_PRESENT_GRANT_TTL_MS = 2 * 60 * 60 * 1000;
const MAX_PRESENT_GRANTS = 128;
const MAX_INLINE_IMAGE_BYTES = 480 * 1024; // Keeps CallToolResult safely under Antigravity's 1 MiB cap
const MAX_INLINE_MODEL_BYTES = 320 * 1024; // Keeps optional offline GLB snapshot safely under 1 MiB cap

const IMAGE_MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
};

export interface PresentBackendGrant {
  token: string;
  sessionKey: string;
  userId: string;
  targetPort: number;
  actionPath: string;
  healthPath: string;
  modelPath?: string;
  expiresAt: number;
}

export interface PresentBackendMeta {
  httpUrl: string;
  token: string;
  expiresAt: number;
  port: number;
  actionPath: string;
  healthPath: string;
  modelPath?: string;
}

export class McpPresentGrantStore {
  private readonly grantsByToken = new Map<string, PresentBackendGrant>();
  private readonly tokensBySession = new Map<string, Set<string>>();
  private readonly ttlMs: number;

  constructor(ttlMs = DEFAULT_PRESENT_GRANT_TTL_MS) {
    this.ttlMs = ttlMs;
  }

  private pruneExpired(now = Date.now()): void {
    for (const [token, grant] of this.grantsByToken) {
      if (grant.expiresAt <= now) {
        this.grantsByToken.delete(token);
        const set = this.tokensBySession.get(grant.sessionKey);
        if (set) {
          set.delete(token);
          if (set.size === 0) this.tokensBySession.delete(grant.sessionKey);
        }
      }
    }
  }

  issue(params: {
    sessionKey: string;
    userId: string;
    targetPort: number;
    actionPath: string;
    healthPath: string;
    modelPath?: string;
  }): PresentBackendGrant {
    const now = Date.now();
    this.pruneExpired(now);

    if (this.grantsByToken.size >= MAX_PRESENT_GRANTS) {
      const oldest = this.grantsByToken.keys().next().value;
      if (oldest !== undefined) {
        const dropped = this.grantsByToken.get(oldest);
        this.grantsByToken.delete(oldest);
        if (dropped) {
          const set = this.tokensBySession.get(dropped.sessionKey);
          set?.delete(oldest);
          if (set && set.size === 0) this.tokensBySession.delete(dropped.sessionKey);
        }
      }
    }

    const token = randomBytes(32).toString('hex');
    const grant: PresentBackendGrant = {
      token,
      sessionKey: params.sessionKey,
      userId: params.userId,
      targetPort: params.targetPort,
      actionPath: params.actionPath,
      healthPath: params.healthPath,
      ...(params.modelPath ? { modelPath: params.modelPath } : {}),
      expiresAt: now + this.ttlMs,
    };
    this.grantsByToken.set(token, grant);
    let set = this.tokensBySession.get(params.sessionKey);
    if (!set) {
      set = new Set<string>();
      this.tokensBySession.set(params.sessionKey, set);
    }
    set.add(token);
    return grant;
  }

  validate(candidate: string | null | undefined): PresentBackendGrant | null {
    if (!candidate || candidate.length < 16) return null;
    const now = Date.now();
    this.pruneExpired(now);
    const direct = this.grantsByToken.get(candidate);
    if (!direct || direct.expiresAt <= now) return null;
    const a = Buffer.from(direct.token, 'utf8');
    const b = Buffer.from(candidate, 'utf8');
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    return direct;
  }

  revokeSession(sessionKey: string): void {
    const set = this.tokensBySession.get(sessionKey);
    if (!set) return;
    for (const token of set) {
      this.grantsByToken.delete(token);
    }
    this.tokensBySession.delete(sessionKey);
  }
}

export const HI0_PRESENT_TOOL_DEFINITION = {
  name: HI0_MCP_PRESENT_TOOL_NAME,
  title: 'Hi0 Present',
  description:
    'Present a finished deliverable preview card or an interactive Hybrid Hi0 App inline inside the chat bubble. Always include snapshot preview/metrics/markdown so the card stays viewable offline in chat history; optionally attach a container HTTP `backend` + declarative `controls` (sliders, selects, toggles, buttons) for live interactive studios (e.g. Blender parameter studio, live chart workbench).',
  inputSchema: {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'Short card title in the user language.' },
      subtitle: { type: 'string', description: 'Optional concise metadata subtitle.' },
      kind: { type: 'string', enum: ['preview', 'hybrid_app'] },
      layout: {
        type: 'string',
        enum: ['card', 'studio_3d', 'studio_media', 'studio_data'],
        description:
          'UI layout: "card" (compact card), "studio_3d" (3D Studio Workbench for Blender/GLB), "studio_media" (Before/After split wipe + live RGB histogram workbench for GIMP/FFmpeg/Pillow), or "studio_data" (KPI strip + interactive multi-series chart + sortable table workbench for Python/LibreOffice Calc).',
      },
      imagePath: {
        type: 'string',
        description:
          'Optional workspace image path (e.g. "/workspace/out/render.png" or "out/graded.jpg") embedded as an offline-safe preview snapshot.',
      },
      beforeImagePath: {
        type: 'string',
        description:
          'Optional workspace original/before image path for `studio_media` Before/After split-wipe comparison.',
      },
      modelPath: {
        type: 'string',
        description:
          'Optional workspace glTF 2.0 binary (.glb) path (<= 320 KB) embedded for interactive host-GPU 3D orbit viewing even offline.',
      },
      mediaMeta: {
        type: 'object',
        description: 'Optional media metadata for `studio_media` (width, height, format, colorSpace).',
        properties: {
          width: { type: 'number' },
          height: { type: 'number' },
          format: { type: 'string' },
          colorSpace: { type: 'string' },
        },
        additionalProperties: false,
      },
      chart: {
        type: 'object',
        description: 'Optional structured multi-series chart snapshot for `studio_data`.',
        properties: {
          type: { type: 'string', enum: ['area', 'line', 'bar', 'stacked_bar'] },
          title: { type: 'string' },
          xLabels: { type: 'array', items: { type: 'string' } },
          yPrefix: { type: 'string' },
          ySuffix: { type: 'string' },
          series: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                label: { type: 'string' },
                color: { type: 'string' },
                values: { type: 'array', items: { type: 'number' } },
                dashed: { type: 'boolean' },
              },
              required: ['id', 'label', 'values'],
              additionalProperties: false,
            },
          },
        },
        required: ['xLabels', 'series'],
        additionalProperties: false,
      },
      table: {
        type: 'object',
        description: 'Optional structured sortable data table snapshot for `studio_data`.',
        properties: {
          title: { type: 'string' },
          columns: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                key: { type: 'string' },
                label: { type: 'string' },
                align: { type: 'string', enum: ['left', 'right'] },
                format: { type: 'string', enum: ['text', 'currency', 'percent', 'number'] },
              },
              required: ['key', 'label'],
              additionalProperties: false,
            },
          },
          rows: { type: 'array', items: { type: 'object' } },
        },
        required: ['columns', 'rows'],
        additionalProperties: false,
      },
      markdown: { type: 'string', description: 'Optional crisp Markdown summary or key findings.' },
      metrics: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            label: { type: 'string' },
            value: { type: 'string' },
            delta: { type: 'string' },
          },
          required: ['label', 'value'],
          additionalProperties: false,
        },
      },
      files: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            path: { type: 'string' },
            title: { type: 'string' },
            sizeBytes: { type: 'number' },
          },
          required: ['path'],
          additionalProperties: false,
        },
      },
      backend: {
        type: 'object',
        description: 'Optional container HTTP backend for a live Hybrid Hi0 App.',
        properties: {
          port: { type: 'number', description: 'Container TCP port (1024-65535).' },
          alias: { type: 'string', description: 'Registered DevPortProxy alias.' },
          actionPath: { type: 'string', description: 'POST path for control events (default "/api/action").' },
          healthPath: { type: 'string', description: 'GET path for liveness probe (default "/health").' },
          modelPath: { type: 'string', description: 'Optional GET path returning JSON { modelBase64 } for live 3D GLB viewport loading.' },
        },
        additionalProperties: false,
      },
      controls: {
        type: 'array',
        description:
          'Interactive studio controls bound to `backend` (sliders, selects, toggles, text, buttons, preset cards, material swatches, segmented pills).',
        items: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            label: { type: 'string' },
            type: {
              type: 'string',
              enum: ['slider', 'select', 'toggle', 'button', 'text', 'cards', 'swatches', 'segmented'],
            },
            section: {
              type: 'string',
              enum: [
                'design',
                'material',
                'light',
                'render',
                'looks',
                'color',
                'detail',
                'export',
                'model',
                'drivers',
                'chart',
              ],
            },
            value: {},
            min: { type: 'number' },
            max: { type: 'number' },
            step: { type: 'number' },
            unit: { type: 'string' },
            primary: { type: 'boolean' },
            options: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  label: { type: 'string' },
                  value: { type: 'string' },
                  tag: { type: 'string' },
                  color: { type: 'string' },
                  accent: { type: 'string' },
                  metallic: { type: 'boolean' },
                },
                required: ['label', 'value'],
                additionalProperties: false,
              },
            },
          },
          required: ['id', 'label', 'type'],
          additionalProperties: false,
        },
      },
      state: { type: 'object', description: 'Optional initial control state map.' },
      openUrl: { type: 'string', description: 'Optional http/https URL for the Open button.' },
    },
    required: ['title'],
    additionalProperties: false,
  },
  _meta: {
    ui: { resourceUri: HI0_MCP_PRESENT_RESOURCE_URI },
    'ui/resourceUri': HI0_MCP_PRESENT_RESOURCE_URI,
  },
} as const;

export const HI0_PRESENT_RPC_TOOL_DEFINITION = {
  name: HI0_MCP_PRESENT_RPC_TOOL_NAME,
  description:
    'Internal MCP App bridge: proxy Hybrid Hi0 App health/model/action/reveal requests using scoped presentToken.',
  inputSchema: {
    type: 'object',
    properties: {
      presentToken: { type: 'string' },
      kind: { type: 'string', enum: ['health', 'action', 'model', 'reveal'] },
      payload: { type: 'object' },
    },
    required: ['presentToken', 'kind'],
    additionalProperties: false,
  },
  _meta: {
    ui: { visibility: ['app'] },
  },
} as const;

export function sanitizeBackendPath(raw: unknown, fallback: string): string | null {
  if (raw === undefined || raw === null || raw === '') return fallback;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.length > 256) return null;
  if (/[\r\n\0\s]/.test(trimmed) || trimmed.includes('..') || trimmed.startsWith('//')) {
    return null;
  }
  return trimmed;
}

function sanitizeOpenUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    // Reject non-http(s) URLs
  }
  return undefined;
}

function resolveConfinedWorkspaceFile(workspaceDir: string | undefined, rawPath: string): string | null {
  if (!workspaceDir) return null;
  const cleaned = rawPath.trim().replace(/^\/workspace\/?/, '').replace(/^\/+/, '');
  if (!cleaned || cleaned.includes('\0')) return null;
  try {
    const rootReal = realpathSync(workspaceDir);
    const candidate = resolve(rootReal, cleaned);
    if (candidate !== rootReal && !candidate.startsWith(rootReal + sep)) {
      return null;
    }
    if (!existsSync(candidate)) return null;
    const realTarget = realpathSync(candidate);
    if (realTarget !== rootReal && !realTarget.startsWith(rootReal + sep)) {
      return null;
    }
    return realTarget;
  } catch {
    return null;
  }
}

function loadPreviewImageSnapshot(
  workspaceDir: string | undefined,
  rawImagePath: string,
): { previewDataUrl?: string; previewNote?: string } {
  const fullPath = resolveConfinedWorkspaceFile(workspaceDir, rawImagePath);
  if (!fullPath) {
    return { previewNote: `Preview file not found in workspace: ${rawImagePath}` };
  }
  const ext = extname(fullPath).toLowerCase();
  const mime = IMAGE_MIME_BY_EXT[ext];
  if (!mime) {
    return { previewNote: `Unsupported preview image format: ${ext || 'unknown'}` };
  }
  try {
    const st = statSync(fullPath);
    if (!st.isFile()) return { previewNote: 'Preview target is not a file.' };
    if (st.size > MAX_INLINE_IMAGE_BYTES) {
      return {
        previewNote: `Preview image (${(st.size / 1024).toFixed(0)} KB) exceeds inline snapshot cap (${Math.round(MAX_INLINE_IMAGE_BYTES / 1024)} KB).`,
      };
    }
    const bytes = readFileSync(fullPath);
    return {
      previewDataUrl: `data:${mime};base64,${bytes.toString('base64')}`,
    };
  } catch {
    return { previewNote: 'Failed to read preview image.' };
  }
}

function loadPreviewModelSnapshot(
  workspaceDir: string | undefined,
  rawModelPath: string,
): { modelBase64?: string; modelNote?: string } {
  const fullPath = resolveConfinedWorkspaceFile(workspaceDir, rawModelPath);
  if (!fullPath) {
    return { modelNote: `3D model file not found in workspace: ${rawModelPath}` };
  }
  const ext = extname(fullPath).toLowerCase();
  if (ext !== '.glb') {
    return { modelNote: `Unsupported 3D model format (expected .glb): ${ext || 'unknown'}` };
  }
  try {
    const st = statSync(fullPath);
    if (!st.isFile()) return { modelNote: '3D model target is not a file.' };
    if (st.size > MAX_INLINE_MODEL_BYTES) {
      return {
        modelNote: `3D model (${(st.size / 1024).toFixed(0)} KB) exceeds offline inline cap (${Math.round(MAX_INLINE_MODEL_BYTES / 1024)} KB); serve via backend.modelPath for live streaming.`,
      };
    }
    const bytes = readFileSync(fullPath);
    return { modelBase64: bytes.toString('base64') };
  } catch {
    return { modelNote: 'Failed to read 3D model.' };
  }
}

export interface McpPresentControllerDeps {
  devPortProxy: Pick<DevPortProxyManager, 'resolveGuestBackendPort' | 'requestGuestJson'>;
  grantStore: McpPresentGrantStore;
  getWorkspaceDir: () => string | undefined;
  getHttpOrigin: () => string;
  readJsonBody: (req: IncomingMessage) => Promise<Record<string, unknown>>;
  revealWorkspaceFile?: (absoluteHostPath: string) => Promise<void>;
}

export function createMcpPresentController(deps: McpPresentControllerDeps) {
  const handlePresentToolCall = async (
    args: Record<string, unknown>,
    ctx: { sessionKey: string; userId: string },
  ): Promise<{
    isError: boolean;
    content: Array<Record<string, unknown>>;
    structuredContent: Record<string, unknown>;
    _meta?: Record<string, unknown>;
  }> => {
    const title = typeof args.title === 'string' ? args.title.trim().slice(0, 140) : '';
    if (!title) {
      const err = { ok: false, error: 'hi0_present requires a non-empty `title`.' };
      return {
        isError: true,
        content: [{ type: 'text', text: JSON.stringify(err) }],
        structuredContent: err,
      };
    }

    const subtitle = typeof args.subtitle === 'string' ? args.subtitle.trim().slice(0, 200) : undefined;
    const markdown = typeof args.markdown === 'string' ? args.markdown.slice(0, 16_000) : undefined;
    const workspaceDir = deps.getWorkspaceDir();

    const imageSnap =
      typeof args.imagePath === 'string' && args.imagePath.trim()
        ? loadPreviewImageSnapshot(workspaceDir, args.imagePath.trim())
        : {};
    const beforeImageSnap =
      typeof args.beforeImagePath === 'string' && args.beforeImagePath.trim()
        ? loadPreviewImageSnapshot(workspaceDir, args.beforeImagePath.trim())
        : {};
    const modelSnap =
      typeof args.modelPath === 'string' && args.modelPath.trim()
        ? loadPreviewModelSnapshot(workspaceDir, args.modelPath.trim())
        : {};

    const mediaMeta =
      args.mediaMeta && typeof args.mediaMeta === 'object' && !Array.isArray(args.mediaMeta)
        ? (() => {
            const mm = args.mediaMeta as Record<string, unknown>;
            const out: Record<string, unknown> = {};
            if (typeof mm.width === 'number' && Number.isFinite(mm.width)) out.width = Math.round(mm.width);
            if (typeof mm.height === 'number' && Number.isFinite(mm.height)) out.height = Math.round(mm.height);
            if (typeof mm.format === 'string' && mm.format.trim()) out.format = mm.format.trim().slice(0, 24);
            if (typeof mm.colorSpace === 'string' && mm.colorSpace.trim()) {
              out.colorSpace = mm.colorSpace.trim().slice(0, 32);
            }
            return Object.keys(out).length > 0 ? out : undefined;
          })()
        : undefined;

    const chart =
      args.chart && typeof args.chart === 'object' && !Array.isArray(args.chart)
        ? (() => {
            const c = args.chart as Record<string, unknown>;
            const xLabels = Array.isArray(c.xLabels)
              ? c.xLabels.slice(0, 64).map((x) => String(x).slice(0, 24))
              : [];
            const rawSeries = Array.isArray(c.series) ? c.series : [];
            const series = rawSeries
              .filter(
                (s): s is Record<string, unknown> =>
                  Boolean(s && typeof s === 'object' && typeof (s as { id?: unknown }).id === 'string' && Array.isArray((s as { values?: unknown }).values)),
              )
              .slice(0, 8)
              .map((s) => ({
                id: String(s.id).slice(0, 40),
                label: typeof s.label === 'string' ? s.label.slice(0, 48) : String(s.id).slice(0, 48),
                ...(typeof s.color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(s.color.trim())
                  ? { color: s.color.trim() }
                  : {}),
                values: (s.values as unknown[]).slice(0, 64).map((v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)),
                ...(typeof s.dashed === 'boolean' ? { dashed: s.dashed } : {}),
              }));
            if (xLabels.length === 0 || series.length === 0) return undefined;
            const cType =
              c.type === 'line' || c.type === 'bar' || c.type === 'stacked_bar' || c.type === 'area'
                ? c.type
                : 'area';
            return {
              type: cType,
              ...(typeof c.title === 'string' && c.title.trim() ? { title: c.title.trim().slice(0, 80) } : {}),
              xLabels,
              ...(typeof c.yPrefix === 'string' ? { yPrefix: c.yPrefix.slice(0, 8) } : {}),
              ...(typeof c.ySuffix === 'string' ? { ySuffix: c.ySuffix.slice(0, 8) } : {}),
              series,
            };
          })()
        : undefined;

    const table =
      args.table && typeof args.table === 'object' && !Array.isArray(args.table)
        ? (() => {
            const t = args.table as Record<string, unknown>;
            const rawCols = Array.isArray(t.columns) ? t.columns : [];
            const columns = rawCols
              .filter(
                (col): col is Record<string, unknown> =>
                  Boolean(col && typeof col === 'object' && typeof (col as { key?: unknown }).key === 'string'),
              )
              .slice(0, 16)
              .map((col) => ({
                key: String(col.key).slice(0, 40),
                label: typeof col.label === 'string' ? col.label.slice(0, 40) : String(col.key).slice(0, 40),
                ...(col.align === 'left' || col.align === 'right' ? { align: col.align } : {}),
                ...(col.format === 'text' || col.format === 'currency' || col.format === 'percent' || col.format === 'number'
                  ? { format: col.format }
                  : {}),
              }));
            const rawRows = Array.isArray(t.rows) ? t.rows : [];
            const rows = rawRows
              .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object' && !Array.isArray(r)))
              .slice(0, 60)
              .map((r) => {
                const row: Record<string, string | number | boolean | null> = {};
                for (const col of columns) {
                  const v = r[col.key];
                  if (v === null || v === undefined) row[col.key] = null;
                  else if (typeof v === 'number' && Number.isFinite(v)) row[col.key] = v;
                  else if (typeof v === 'boolean') row[col.key] = v;
                  else row[col.key] = String(v).slice(0, 80);
                }
                return row;
              });
            if (columns.length === 0) return undefined;
            return {
              ...(typeof t.title === 'string' && t.title.trim() ? { title: t.title.trim().slice(0, 80) } : {}),
              columns,
              rows,
            };
          })()
        : undefined;

    const metrics = Array.isArray(args.metrics)
      ? args.metrics
          .filter(
            (m): m is { label: string; value: string; delta?: string } =>
              Boolean(m && typeof m === 'object' && typeof (m as { label?: unknown }).label === 'string' && typeof (m as { value?: unknown }).value === 'string'),
          )
          .slice(0, 8)
          .map((m) => ({
            label: m.label.slice(0, 64),
            value: m.value.slice(0, 64),
            ...(typeof m.delta === 'string' && m.delta.trim() ? { delta: m.delta.trim().slice(0, 32) } : {}),
          }))
      : undefined;

    const files = Array.isArray(args.files)
      ? args.files
          .filter(
            (f): f is { path: string; title?: string } =>
              Boolean(f && typeof f === 'object' && typeof (f as { path?: unknown }).path === 'string'),
          )
          .slice(0, 12)
          .map((f) => {
            const confined = resolveConfinedWorkspaceFile(workspaceDir, f.path);
            let sizeBytes: number | undefined;
            if (confined) {
              try {
                const st = statSync(confined);
                if (st.isFile()) sizeBytes = st.size;
              } catch {
                // Ignore stat failure
              }
            }
            return {
              path: f.path.trim(),
              ...(typeof f.title === 'string' && f.title.trim() ? { title: f.title.trim().slice(0, 80) } : {}),
              ...(sizeBytes !== undefined ? { sizeBytes } : {}),
            };
          })
      : undefined;

    const controls = Array.isArray(args.controls) ? args.controls.slice(0, 24) : undefined;
    const initialState =
      args.state && typeof args.state === 'object' && !Array.isArray(args.state)
        ? (args.state as Record<string, unknown>)
        : undefined;

    let presentMeta: PresentBackendMeta | undefined;
    let hasBackend = false;
    let openUrl = sanitizeOpenUrl(args.openUrl);

    if (args.backend && typeof args.backend === 'object' && !Array.isArray(args.backend)) {
      const b = args.backend as {
        port?: unknown;
        alias?: unknown;
        actionPath?: unknown;
        healthPath?: unknown;
        modelPath?: unknown;
      };
      const actionPath = sanitizeBackendPath(b.actionPath, '/api/action');
      const healthPath = sanitizeBackendPath(b.healthPath, '/health');
      const modelPath =
        b.modelPath !== undefined && b.modelPath !== null && b.modelPath !== ''
          ? sanitizeBackendPath(b.modelPath, '')
          : undefined;
      if (!actionPath || !healthPath || modelPath === null) {
        const err = { ok: false, error: 'Invalid backend actionPath, healthPath, or modelPath.' };
        return {
          isError: true,
          content: [{ type: 'text', text: JSON.stringify(err) }],
          structuredContent: err,
        };
      }
      const rawPort = typeof b.port === 'number' && Number.isInteger(b.port) ? b.port : undefined;
      const rawAlias = typeof b.alias === 'string' ? b.alias.trim() : undefined;
      if (rawPort !== undefined && !isValidDevPort(rawPort)) {
        const err = { ok: false, error: `Invalid or reserved backend port: ${rawPort}` };
        return {
          isError: true,
          content: [{ type: 'text', text: JSON.stringify(err) }],
          structuredContent: err,
        };
      }
      const resolvedPort = await deps.devPortProxy.resolveGuestBackendPort({
        port: rawPort,
        alias: rawAlias,
      });
      if (!resolvedPort) {
        const err = { ok: false, error: 'Unable to resolve container backend port or alias.' };
        return {
          isError: true,
          content: [{ type: 'text', text: JSON.stringify(err) }],
          structuredContent: err,
        };
      }

      const grant = deps.grantStore.issue({
        sessionKey: ctx.sessionKey,
        userId: ctx.userId,
        targetPort: resolvedPort,
        actionPath,
        healthPath,
        ...(modelPath ? { modelPath } : {}),
      });
      const httpUrl = deps.getHttpOrigin().replace(/\/+$/, '');
      presentMeta = {
        httpUrl,
        token: grant.token,
        expiresAt: grant.expiresAt,
        port: resolvedPort,
        actionPath,
        healthPath,
        ...(modelPath ? { modelPath } : {}),
      };
      hasBackend = true;
      if (!openUrl) {
        try {
          const parsedHub = new URL(httpUrl);
          if (parsedHub.hostname === '127.0.0.1' || parsedHub.hostname === 'localhost') {
            const label = rawAlias || String(resolvedPort);
            openUrl = `http://${label}.hi0.localhost${parsedHub.port ? `:${parsedHub.port}` : ''}`;
          }
        } catch {
          // Leave openUrl unset
        }
      }
    }

    const kind: 'preview' | 'hybrid_app' =
      args.kind === 'hybrid_app' || hasBackend || (controls && controls.length > 0)
        ? 'hybrid_app'
        : 'preview';
    const layout: 'card' | 'studio_3d' | 'studio_media' | 'studio_data' =
      args.layout === 'studio_3d' || args.layout === 'studio_media' || args.layout === 'studio_data'
        ? args.layout
        : 'card';

    const previewNote =
      [imageSnap.previewNote, beforeImageSnap.previewNote, modelSnap.modelNote].filter(Boolean).join(' · ') ||
      undefined;

    const structuredContent: Record<string, unknown> = {
      ok: true,
      kind,
      layout,
      title,
      ...(subtitle ? { subtitle } : {}),
      ...(imageSnap.previewDataUrl ? { previewDataUrl: imageSnap.previewDataUrl } : {}),
      ...(beforeImageSnap.previewDataUrl ? { beforePreviewDataUrl: beforeImageSnap.previewDataUrl } : {}),
      ...(modelSnap.modelBase64 ? { modelBase64: modelSnap.modelBase64 } : {}),
      ...(mediaMeta ? { mediaMeta } : {}),
      ...(chart ? { chart } : {}),
      ...(table ? { table } : {}),
      ...(previewNote ? { previewNote } : {}),
      ...(markdown ? { markdown } : {}),
      ...(metrics && metrics.length > 0 ? { metrics } : {}),
      ...(files && files.length > 0 ? { files } : {}),
      ...(controls && controls.length > 0 ? { controls } : {}),
      ...(initialState ? { state: initialState } : {}),
      ...(openUrl ? { openUrl } : {}),
      hasBackend,
    };

    // Model-visible summary MUST NEVER contain previewDataUrl/modelBase64 bloat or scoped presentToken
    const modelSummary = {
      ok: true,
      presented: true,
      kind,
      layout,
      title,
      ...(subtitle ? { subtitle } : {}),
      hasPreviewImage: Boolean(imageSnap.previewDataUrl),
      hasBeforeImage: Boolean(beforeImageSnap.previewDataUrl),
      has3dModel: Boolean(modelSnap.modelBase64 || presentMeta?.modelPath),
      hasChart: Boolean(chart),
      hasTable: Boolean(table),
      ...(previewNote ? { previewNote } : {}),
      hasBackend,
      ...(files && files.length > 0 ? { files: files.map((f) => f.path) } : {}),
    };

    return {
      isError: false,
      content: [{ type: 'text', text: JSON.stringify(modelSummary) }],
      structuredContent,
      ...(presentMeta ? { _meta: { 'hi0/present': presentMeta } } : {}),
    };
  };

  const executeRpcForGrant = async (
    token: string | null | undefined,
    kind: 'health' | 'action' | 'model' | 'reveal',
    payload?: Record<string, unknown>,
  ): Promise<{ ok: boolean; status: number; data?: unknown; error?: string }> => {
    const grant = deps.grantStore.validate(token);
    if (!grant) {
      return { ok: false, status: 403, error: 'INVALID_PRESENT_TOKEN: Scoped present token required.' };
    }
    if (kind === 'reveal') {
      if (!deps.revealWorkspaceFile) {
        return { ok: false, status: 501, error: 'Host file reveal is unavailable in this environment.' };
      }
      const rawPath = typeof payload?.path === 'string' ? payload.path.trim() : '';
      const confined = rawPath ? resolveConfinedWorkspaceFile(deps.getWorkspaceDir(), rawPath) : null;
      if (!confined) {
        return { ok: false, status: 404, error: `Workspace file not found: ${rawPath || '(empty)'}` };
      }
      try {
        await deps.revealWorkspaceFile(confined);
        return { ok: true, status: 200, data: { ok: true, revealed: rawPath } };
      } catch (err) {
        return { ok: false, status: 500, error: (err as Error).message };
      }
    }
    if (kind === 'model' && !grant.modelPath) {
      return { ok: false, status: 404, error: 'No live 3D modelPath configured for this presentation.' };
    }
    const targetPath =
      kind === 'health'
        ? grant.healthPath
        : kind === 'model'
          ? grant.modelPath!
          : grant.actionPath;
    const res = await deps.devPortProxy.requestGuestJson(grant.targetPort, {
      method: kind === 'action' ? 'POST' : 'GET',
      path: targetPath,
      ...(kind === 'action' ? { body: payload ?? {} } : {}),
      timeoutMs: kind === 'action' ? 25_000 : 12_000,
      maxResponseBytes: 4 * 1024 * 1024,
    });
    return {
      ok: res.ok,
      status: res.status,
      ...(res.data !== undefined ? { data: res.data } : {}),
      ...(res.error ? { error: res.error } : {}),
    };
  };

  const handlePresentRpcToolCall = async (args: Record<string, unknown>): Promise<{
    isError: boolean;
    content: Array<Record<string, unknown>>;
    structuredContent: Record<string, unknown>;
    _meta: Record<string, unknown>;
  }> => {
    const token = typeof args.presentToken === 'string' ? args.presentToken : undefined;
    const kind =
      args.kind === 'health'
        ? 'health'
        : args.kind === 'action'
          ? 'action'
          : args.kind === 'model'
            ? 'model'
            : args.kind === 'reveal'
              ? 'reveal'
              : null;
    if (!kind) {
      const err = {
        ok: false,
        error: 'Invalid hi0_present_rpc kind (expected "health", "action", "model", or "reveal").',
      };
      return {
        isError: true,
        content: [{ type: 'text', text: JSON.stringify(err) }],
        structuredContent: err,
        _meta: {},
      };
    }
    const payload =
      args.payload && typeof args.payload === 'object' && !Array.isArray(args.payload)
        ? (args.payload as Record<string, unknown>)
        : undefined;
    const result = await executeRpcForGrant(token, kind, payload);
    return {
      isError: !result.ok,
      content: [{ type: 'text', text: JSON.stringify(result) }],
      structuredContent: result,
      _meta: {},
    };
  };

  const handleHttpProxyRequest = async (
    req: IncomingMessage,
    res: ServerResponse,
    pathname: string,
  ): Promise<boolean> => {
    if (
      pathname !== '/api/mcp-app-proxy/health' &&
      pathname !== '/api/mcp-app-proxy/action' &&
      pathname !== '/api/mcp-app-proxy/model' &&
      pathname !== '/api/mcp-app-proxy/reveal'
    ) {
      return false;
    }

    const corsHeaders: Record<string, string> = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, X-Hi0-Present-Token',
      Vary: 'Origin',
    };

    if (req.method === 'OPTIONS') {
      res.writeHead(204, corsHeaders);
      res.end();
      return true;
    }

    const tokenHeader = req.headers['x-hi0-present-token'];
    const token = typeof tokenHeader === 'string' ? tokenHeader.trim() : '';

    const writeCorsJson = (status: number, body: unknown) => {
      const raw = JSON.stringify(body);
      res.writeHead(status, {
        ...corsHeaders,
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': Buffer.byteLength(raw),
      });
      res.end(raw);
    };

    if (pathname === '/api/mcp-app-proxy/health' && req.method === 'GET') {
      const r = await executeRpcForGrant(token, 'health');
      writeCorsJson(r.status === 403 ? 403 : r.ok ? 200 : r.status, r);
      return true;
    }

    if (pathname === '/api/mcp-app-proxy/model' && req.method === 'GET') {
      const r = await executeRpcForGrant(token, 'model');
      writeCorsJson(r.status === 403 ? 403 : r.ok ? 200 : r.status, r);
      return true;
    }

    if (pathname === '/api/mcp-app-proxy/reveal' && req.method === 'POST') {
      let body: Record<string, unknown>;
      try {
        body = await deps.readJsonBody(req);
      } catch {
        writeCorsJson(400, { ok: false, error: 'Invalid JSON request body' });
        return true;
      }
      const r = await executeRpcForGrant(token, 'reveal', body);
      writeCorsJson(r.status === 403 ? 403 : r.ok ? 200 : r.status, r);
      return true;
    }

    if (pathname === '/api/mcp-app-proxy/action' && req.method === 'POST') {
      let body: Record<string, unknown>;
      try {
        body = await deps.readJsonBody(req);
      } catch {
        writeCorsJson(400, { ok: false, error: 'Invalid JSON request body' });
        return true;
      }
      const r = await executeRpcForGrant(token, 'action', body);
      writeCorsJson(r.status === 403 ? 403 : r.ok ? 200 : r.status, r);
      return true;
    }

    writeCorsJson(405, { ok: false, error: 'Method not allowed' });
    return true;
  };

  return {
    handlePresentToolCall,
    handlePresentRpcToolCall,
    handleHttpProxyRequest,
  };
}
