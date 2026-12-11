import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, extname, join, posix, resolve, sep } from 'node:path';
import {
  formatNodeRef,
  parseNodeRef,
  TakeoverKindSchema,
  type ActivityHighlightKind,
  type ActivityHighlightPoint,
  type ControlState,
  type ErrorCode,
  type McpToolName,
  type TakeoverKind,
  type ToolDelta,
  type ToolResponse,
} from '@hi0/protocol';
import {
  isSensitiveFieldMeta,
  REDACTED_VALUE,
  redactPngRegions,
  redactSecretText,
  type RedactRect,
} from './redaction.js';
import {
  formatCompactObserveSnapshot,
  formatCompactWindows,
  resolveCompactWindowRef,
} from './compact-snapshot.js';

export interface RuntimeHighlightPayload {
  x: number;
  y: number;
  width: number;
  height: number;
  windowKey?: string;
  kind?: ActivityHighlightKind;
  from?: ActivityHighlightPoint;
  to?: ActivityHighlightPoint;
  points?: ActivityHighlightPoint[];
  durationMs?: number;
}

function sampleStrokeHighlightPoints(
  strokes: Array<Array<{ x: number; y: number }>>,
  maxPoints = 36,
): ActivityHighlightPoint[] {
  const flat: ActivityHighlightPoint[] = [];
  for (const s of strokes) {
    for (const p of s) {
      flat.push({ x: Math.round(p.x), y: Math.round(p.y) });
    }
  }
  if (flat.length <= maxPoints) return flat;
  const sampled: ActivityHighlightPoint[] = [];
  const lastIdx = flat.length - 1;
  for (let i = 0; i < maxPoints; i += 1) {
    const idx = Math.round((i / (maxPoints - 1)) * lastIdx);
    sampled.push(flat[idx]);
  }
  return sampled;
}
import type { Button } from 'wland/headless';
import {
  applyTargetedFileEdits,
  validateEditedFileSyntax,
  type FileEditOperation,
} from './file-edit.js';
import {
  mapHostPathToHarnessRoot,
  resolveHarnessHostPath,
  type HarnessRootEntry,
} from './hostfs-relay.js';
import type { CropRegion } from './image-codec.js';
import { describeControlContext, type InputArbiter } from './index.js';
import type { ShadowCompositor } from './shadow-compositor.js';
import { STORE_CATALOG, type StoreAppSpecV2 } from './store-registry.js';
import {
  resolveHostPathMapping,
  resolveSafeSpacePath,
  type LinkedHostFolder,
} from './space-config.js';
import type {
  AtspiActResult,
  AtspiAppInfo,
  AtspiObserveResult,
  CdpBatchCommand,
  CdpBatchResult,
  CdpCommandResult,
  CdpTarget,
  GuestAppInfo,
  LaunchAppResult,
  LaunchCompatibilityIssue,
  ShellExecResult,
  VmStatus,
} from './vm-driver.js';

export interface McpToolSchemaDescriptor {
  name: McpToolName;
  description: string;
  inputSchema: Record<string, unknown>;
}

const TRACE_DECLARE_SCHEMA_PRIMARY = {
  type: 'object',
  description:
    'Optional JSON work declaration sent once at the start of a new chat/turn (or when advancing a multi-step plan phase) to pin Hi0 Session, Turn, Plan, and Phase titles in the user language (subsequent tool calls inherit the pin automatically).',
  properties: {
    action: {
      type: 'string',
      enum: ['new_session', 'new_turn', 'continue_turn'],
      description: 'Start a new Session, start a new Turn in sessionId, or continue/advance an existing Turn.',
    },
    sessionId: {
      type: 'string',
      description: 'Existing Hi0 sessionId (tr_...) returned by Hi0 or app_list recentSessions.',
    },
    sessionTitle: {
      type: 'string',
      description: 'Short human-readable Session topic in the user language (used on new_session).',
    },
    turnId: {
      type: 'string',
      description: 'Optional existing turnId (e.g. turn_2) when action="continue_turn".',
    },
    turnTitle: {
      type: 'string',
      description: 'Short human-readable goal for this user turn in the user language.',
    },
    plan: {
      type: 'array',
      items: { type: 'string' },
      description: 'Optional ordered checklist of 2-8 short high-level milestone titles for this turn (renders segmented progress in Hi0 Dynamic Island).',
    },
    stepIndex: {
      type: 'number',
      description: 'Optional 1-based current step index into plan (or totalSteps) when advancing to the next milestone.',
    },
    totalSteps: {
      type: 'number',
      description: 'Optional total planned steps (1-12) if plan[] was not supplied upfront.',
    },
    phaseTitle: {
      type: 'string',
      description: 'Optional short human-readable label for the current milestone phase (e.g. "Updating 5 test files").',
    },
    outputs: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: 'File path of the final user-facing deliverable (e.g. "/workspace/out/solar/index.html" or "/host/<project>/report.pdf").',
          },
          title: {
            type: 'string',
            description: 'Short human-readable title in the user language (e.g. "Interactive Solar System" or "Q3 Competitive Report", NEVER raw technical filenames).',
          },
        },
        required: ['path', 'title'],
      },
      description:
        'ONLY final user-facing deliverables to publish to Hi0 Outputs Library (finished HTML pages, final images, reports, exported PDFs/tables). NEVER declare intermediate screenshots, CSS/JS/source modules, build artifacts, or scratch files.',
    },
  },
} as const;

const TRACE_DECLARE_SCHEMA_COMPACT = {
  type: 'object',
  description:
    'Optional JSON work & deliverable declaration { action?: "new_session"|"new_turn"|"continue_turn", sessionId?, sessionTitle?, turnId?, turnTitle?, plan?, stepIndex?, totalSteps?, phaseTitle?, outputs?: [{ path, title }] }. Use outputs ONLY for final user-facing deliverables with clear titles in the user language.',
  properties: {
    action: { type: 'string', enum: ['new_session', 'new_turn', 'continue_turn'] },
    sessionId: { type: 'string' },
    sessionTitle: { type: 'string' },
    turnId: { type: 'string' },
    turnTitle: { type: 'string' },
    plan: { type: 'array', items: { type: 'string' } },
    stepIndex: { type: 'number' },
    totalSteps: { type: 'number' },
    phaseTitle: { type: 'string' },
    outputs: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          path: { type: 'string' },
          title: { type: 'string' },
        },
        required: ['path', 'title'],
      },
    },
  },
} as const;

const RAW_MCP_TOOL_DEFINITIONS: readonly McpToolSchemaDescriptor[] = [
  {
    name: 'app_list',
    description:
      'List live container apps, compositor Wayland window geometry (windowId, bounds, focused), CDP targets, AT-SPI apps, recent Hi0 Sessions (recentSessions), and current human/agent control state. Pass optional declare={...} on check-in to pin Session & Turn context.',
    inputSchema: {
      type: 'object',
      properties: {
        declare: TRACE_DECLARE_SCHEMA_PRIMARY,
      },
      additionalProperties: false,
    },
  },
  {
    name: 'app_launch',
    description:
      'Launch any pure-Wayland GUI app, http(s):// URL, /workspace/*.html, or script. Pass layout ("maximize"|"left"|"right"|"center") or bounds ({x,y,width,height}) to position the window in the same turn, and includeScreenshot/includeObserve to avoid follow-up wait/list/screenshot turns. Pure Wayland only (no XWayland): X11-only GUI apps fail with WAYLAND_INCOMPATIBLE.',
    inputSchema: {
      type: 'object',
      properties: {
        app: {
          type: 'string',
          description:
            'Registered app id, http(s):// URL, /workspace/*.html, or executable/script path under /workspace or /opt/hi0-apps/user',
        },
        args: { type: 'array', items: { type: 'string' } },
        installIfMissing: { type: 'boolean' },
        layout: {
          type: 'string',
          enum: ['maximize', 'left', 'right', 'center'],
          description: 'Optional: arrange the launched window in one turn ("maximize", "left", "right", or "center").',
        },
        bounds: {
          type: 'object',
          description: 'Optional: exact window geometry { x, y, width, height } applied once mapped.',
          properties: {
            x: { type: 'number' },
            y: { type: 'number' },
            width: { type: 'number' },
            height: { type: 'number' },
          },
        },
        includeScreenshot: {
          type: 'string',
          enum: ['desktop', 'window'],
          description: 'Optional: attach a post-launch screenshot in this same response.',
        },
        includeObserve: {
          type: 'boolean',
          description: 'Optional: attach a compact semantic ui_observe snapshot of the launched window.',
        },
      },
      required: ['app'],
    },
  },
  {
    name: 'app_window',
    description:
      'Focus, layout, move, resize, maximize, minimize, restore, close, or navigate any Wayland window or Chromium CDP target. Use action="bounds" with layout ("maximize"|"left"|"right"|"center") or x/y/width/height to set geometry in a single turn instead of separate move+resize calls; action="resize" also honors optional x/y.',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: [
            'list',
            'focus',
            'move',
            'resize',
            'maximize',
            'minimize',
            'restore',
            'close',
            'navigate',
            'bounds',
          ],
        },
        windowId: { type: 'string' },
        targetId: { type: 'string' },
        cdpPort: { type: 'number' },
        app: { type: 'string' },
        url: { type: 'string' },
        layout: {
          type: 'string',
          enum: ['maximize', 'left', 'right', 'center'],
          description: 'One-turn preset layout applied with action="bounds".',
        },
        x: { type: 'number' },
        y: { type: 'number' },
        width: { type: 'number' },
        height: { type: 'number' },
        maximized: { type: 'boolean' },
        includeScreenshot: {
          type: 'string',
          enum: ['desktop', 'window'],
          description: 'Optional: attach a post-action screenshot in this same response.',
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'ui_observe',
    description:
      'Auto-route semantic observation: Chromium CDP (T1) or Linux native AT-SPI2 (T2) with epoch-scoped @e<epoch> refs, optional substring query filtering, and fused desktop coordinates.',
    inputSchema: {
      type: 'object',
      properties: {
        app: { type: 'string' },
        windowId: { type: 'string' },
        targetId: { type: 'string' },
        cdpPort: { type: 'number' },
        channel: { type: 'string', enum: ['auto', 'cdp', 'atspi'] },
        maxNodes: { type: 'number' },
        query: {
          type: 'string',
          description: 'Optional case-insensitive substring filter over node role/name/text/value.',
        },
        includeOffscreen: {
          type: 'boolean',
          description: 'When false, omits nodes outside the visible viewport.',
        },
        format: {
          type: 'string',
          enum: ['json', 'compact'],
          description:
            'Output encoding: "json" returns structured nodes[] (default); "compact" returns a dense line-oriented @e text snapshot that cuts token usage by ~60%.',
        },
      },
    },
  },
  {
    name: 'ui_act',
    description:
      'Execute semantic @e<epoch> ref, direct semantic query (query="Export" without a prior ui_observe turn), Tier-2.5 coordinate actions, or atomic multi-step batch (action="batch" with steps[] including click/fill/type/press/wait/window). ALWAYS batch predictable multi-step flows (e.g. click -> fill -> wait -> press Enter) into one call. For login, passwords, or 2FA, NEVER ask for or store passwords — call human_takeover instead so the human enters secrets directly. When a click opens a new dialog/window, Hi0 automatically attaches autoObserve nodes of the new dialog to save a follow-up ui_observe turn. Pass includeScreenshot="desktop"|"window" to inspect visuals in the same turn.',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['click', 'dblclick', 'fill', 'type', 'press', 'navigate', 'scroll', 'hover', 'batch'],
        },
        ref: { type: 'string' },
        query: {
          type: 'string',
          description:
            'Optional: directly locate and act on the best-matching semantic control (AT-SPI2 or CDP) by role/name/text substring without a separate ui_observe turn.',
        },
        channel: { type: 'string', enum: ['auto', 'cdp', 'atspi', 'compositor'] },
        coordinateSpace: {
          type: 'string',
          enum: ['desktop', 'window'],
          description: 'Coordinate space for x/y on compositor actions (default "desktop"; pass "window" with windowId for window-screenshot coordinates).',
        },
        windowId: { type: 'string' },
        app: { type: 'string' },
        targetId: { type: 'string' },
        cdpPort: { type: 'number' },
        x: { type: 'number' },
        y: { type: 'number' },
        text: { type: 'string' },
        key: { type: 'string' },
        url: { type: 'string' },
        deltaX: { type: 'number', description: 'Horizontal scroll delta in pixels (120 ≈ 1 wheel notch).' },
        deltaY: { type: 'number', description: 'Vertical scroll delta in pixels (120 ≈ 1 wheel notch, default 240).' },
        submit: { type: 'boolean' },
        returnDelta: { type: 'boolean' },
        steps: {
          type: 'array',
          description:
            'Ordered list of up to 12 step objects executed sequentially when action="batch". Supports all ui_act actions plus { action: "wait", ms|text|window|settled } and { action: "window", windowAction: "focus"|"bounds"|"maximize"|"restore", ... }.',
          items: { type: 'object' },
        },
        stepDelayMs: {
          type: 'number',
          description: 'Optional settle delay between batch steps in ms (0-1000, default 120).',
        },
        stopOnWindowChange: {
          type: 'boolean',
          description: 'When true in action="batch", stop remaining steps immediately if an unexpected new dialog/window opens and return its autoObserve nodes.',
        },
        includeObserve: {
          type: 'boolean',
          description: 'Optional: attach compact post-action ui_observe nodes (automatically enabled when a new dialog/window opens; pass false to suppress).',
        },
        includeScreenshot: {
          type: 'string',
          enum: ['desktop', 'window'],
          description: 'Optional: attach a compact post-action screenshot ("desktop" or "window") in this tool response to save a separate ui_screenshot turn.',
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'ui_pointer',
    description:
      'Inject Tier 3 compositor pointer, drag, smooth multi-point stroke (for canvases/whiteboards/design apps), wheel, or key combo globally across any desktop window (or CDP when targetId/channel=cdp is specified). Default coordinates are desktop pixels (1280x800); when using coordinates measured on ui_screenshot(scope="window"), pass coordinateSpace="window" with windowId so Hi0 automatically adds the window origin. Wheel deltaX/deltaY are in pixels (120 ≈ 1 wheel notch, default 240).',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['move', 'click', 'dblclick', 'down', 'up', 'wheel', 'drag', 'stroke', 'key'],
        },
        channel: { type: 'string', enum: ['auto', 'compositor', 'cdp'] },
        coordinateSpace: {
          type: 'string',
          enum: ['desktop', 'window'],
          description: 'Coordinate space for x/y/endX/endY/points/strokes (default "desktop"; pass "window" with windowId for window-screenshot coordinates).',
        },
        app: { type: 'string' },
        windowId: { type: 'string' },
        targetId: { type: 'string' },
        cdpPort: { type: 'number' },
        x: { type: 'number' },
        y: { type: 'number' },
        endX: { type: 'number' },
        endY: { type: 'number' },
        points: {
          type: 'array',
          description: 'Polyline of {x, y} coordinates for a single continuous stroke.',
          items: {
            type: 'object',
            properties: {
              x: { type: 'number' },
              y: { type: 'number' },
            },
            required: ['x', 'y'],
          },
        },
        strokes: {
          type: 'array',
          description: 'Batch of polylines (Array<Array<{x, y}>>) for multi-stroke drawing in one call.',
          items: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                x: { type: 'number' },
                y: { type: 'number' },
              },
              required: ['x', 'y'],
            },
          },
        },
        stepDelayMs: {
          type: 'number',
          description: 'Optional per-interpolation-step delay in ms (0-60, default 6).',
        },
        button: { type: 'string', enum: ['left', 'right', 'middle'] },
        deltaX: { type: 'number', description: 'Horizontal scroll delta in pixels (120 ≈ 1 wheel notch).' },
        deltaY: { type: 'number', description: 'Vertical scroll delta in pixels (120 ≈ 1 wheel notch, default 240).' },
        key: { type: 'string' },
        includeScreenshot: {
          type: 'string',
          enum: ['desktop', 'window'],
          description: 'Optional: attach a post-action PNG screenshot ("desktop" or "window") in this tool response.',
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'ui_type',
    description:
      'Type Unicode/CJK text into any focused desktop window (via text_input_commit or race-free wl-copy paste fallback) or Chromium CDP target. Pass clear=true to select-all and clear existing text first.',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string' },
        app: { type: 'string' },
        windowId: { type: 'string' },
        targetId: { type: 'string' },
        cdpPort: { type: 'number' },
        channel: { type: 'string', enum: ['auto', 'compositor', 'cdp'] },
        clear: { type: 'boolean', description: 'Select all and clear existing input before typing.' },
        pressEnter: { type: 'boolean' },
        includeScreenshot: {
          type: 'string',
          enum: ['desktop', 'window'],
          description: 'Optional: attach a post-action PNG screenshot ("desktop" or "window") in this tool response.',
        },
      },
      required: ['text'],
    },
  },
  {
    name: 'ui_screenshot',
    description:
      'Capture a compact screenshot (default JPEG q=82 at native 1280x800 logical coordinates, or lossless PNG when format="png" or saveAs ends in .png) from Shadow compositor or Chromium CDP. Pass region=[x,y,width,height] to inspect dense toolbars/icons at 1:1 native detail with minimal image tokens.',
    inputSchema: {
      type: 'object',
      properties: {
        scope: { type: 'string', enum: ['desktop', 'window', 'cdp'] },
        windowId: { type: 'string' },
        app: { type: 'string' },
        targetId: { type: 'string' },
        cdpPort: { type: 'number' },
        fullPage: { type: 'boolean' },
        format: {
          type: 'string',
          enum: ['jpeg', 'png'],
          description: 'Image format (default "jpeg" for fast LLM inspection; automatically "png" when saveAs ends with .png).',
        },
        quality: {
          type: 'number',
          description: 'JPEG quality 40-95 (default 82).',
        },
        region: {
          description: 'Optional exact-pixel crop [x, y, width, height] or { x, y, width, height } for inspecting small UI controls.',
        },
        saveAs: { type: 'string' },
      },
    },
  },
  {
    name: 'ui_wait',
    description:
      'Wait for a UI condition (window map, page/AT-SPI text, URL substring, CSS selector, or settled compositor damage). NEVER call ui_wait with only { ms } just to pause for animations — embed { action: "wait", ms } inside ui_act(action="batch") instead.',
    inputSchema: {
      type: 'object',
      properties: {
        app: { type: 'string' },
        window: { type: 'string' },
        targetId: { type: 'string' },
        cdpPort: { type: 'number' },
        text: { type: 'string' },
        urlContains: { type: 'string' },
        selector: { type: 'string' },
        settled: { type: 'boolean' },
        ms: { type: 'number' },
        timeoutMs: { type: 'number' },
        force: { type: 'boolean', description: 'Escape hatch to bypass consecutive bare-sleep protection when strictly required.' },
      },
    },
  },
  {
    name: 'shell_exec',
    description:
      'Run an isolated /bin/bash -lc command as shelluser inside /workspace or linked host folders (/projects/<name>) (physically isolated from guiuser GUI/CDP). Supports long-running background jobs via background=true and jobAction=status|log|cancel|list. Use `hi0-app install <pkg1> [pkg2 ...]` to batch-install APT packages without sudo password (or pass a .deb/.tar.gz/.zip/.AppImage), and `hi0-app register` to add apps to Hi0 Launcher. Pure Wayland ARM64 policy (no XWayland): do NOT install X11-only GUI apps (e.g. Blender GUI, ONLYOFFICE Desktop, WeChat/DingTalk native, Krita, VLC 3, JetBrains Swing, WPS, Bruno, RStudio, Xmind) — prefer Chromium browser tabs, verified Store apps (hi0://store/catalog), Wayland-native GUI apps, or headless CLI.',
    inputSchema: {
      type: 'object',
      properties: {
        command: { type: 'string' },
        cwd: {
          type: 'string',
          description: 'Working directory inside /workspace, auto-mounted harness root /host/<name>, or linked folder /projects/<name>.',
        },
        timeoutMs: { type: 'number' },
        background: {
          type: 'boolean',
          description: 'Run asynchronously in background and immediately return jobId for polling.',
        },
        jobAction: {
          type: 'string',
          enum: ['status', 'log', 'cancel', 'list'],
          description: 'Inspect, tail logs of, cancel, or list background shell jobs.',
        },
        jobId: { type: 'string' },
        tailBytes: { type: 'number' },
      },
    },
  },
  {
    name: 'workspace_files',
    description:
      'List, read, stat, write, targeted edit (action="edit"), mkdir, or copy files inside /workspace or linked host folders (/projects/<name>). To modify an existing file, ALWAYS use action="edit" with oldText/newText or edits[] instead of rewriting the whole file with action="write" (overwriting existing >=8KB files is guarded unless forceOverwrite=true). Example: {"action":"edit","path":"/workspace/app.py","edits":[{"oldText":"x = 1","newText":"x = 2"}]}.',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: [
            'list',
            'read',
            'stat',
            'write',
            'edit',
            'mkdir',
            'copy',
            'resolve_host_path',
            'link_host_folder',
          ],
        },
        path: { type: 'string' },
        destPath: { type: 'string' },
        name: { type: 'string' },
        reason: { type: 'string' },
        content: { type: 'string' },
        oldText: { type: 'string', description: 'Exact text to replace when using action="edit" (single edit shorthand).' },
        newText: { type: 'string', description: 'Replacement text when using action="edit".' },
        replaceAll: { type: 'boolean', description: 'Replace every occurrence of oldText when using action="edit".' },
        edits: {
          type: 'array',
          description: 'Atomic list of { oldText, newText, replaceAll? } edits for action="edit".',
          items: {
            type: 'object',
            properties: {
              oldText: { type: 'string' },
              newText: { type: 'string' },
              replaceAll: { type: 'boolean' },
            },
            required: ['oldText', 'newText'],
          },
        },
        forceOverwrite: {
          type: 'boolean',
          description: 'Explicitly allow action="write" to overwrite an existing >=8KB file in full.',
        },
        append: { type: 'boolean' },
        maxBytes: { type: 'number' },
      },
    },
  },
  {
    name: 'human_takeover',
    description:
      'Pause agent actions and request human takeover for login, 2FA, captcha, or manual review. By default blocks up to timeoutSeconds (default 45s) waiting for the human to finish and hand control back in Hi0, automatically wipes the guest clipboard on handback, and returns status="handed_back" so you can immediately continue. If status="still_waiting" is returned, call human_takeover({ action: "wait", reason }) to keep waiting.',
    inputSchema: {
      type: 'object',
      properties: {
        windowId: { type: 'string' },
        kind: { type: 'string', enum: ['login', '2fa', 'captcha', 'review'] },
        reason: { type: 'string' },
        action: {
          type: 'string',
          enum: ['request', 'wait'],
          description:
            'Use "request" (default) to start human takeover, or "wait" to continue waiting after a still_waiting response.',
        },
        waitForHandback: {
          type: 'boolean',
          description:
            'When true (default), wait up to timeoutSeconds for the human to hand control back before returning.',
        },
        timeoutSeconds: {
          type: 'number',
          description:
            'Maximum seconds to block per call while waiting for handback (default 45, range 1..120).',
        },
      },
      required: ['reason'],
    },
  },
] as const;

/**
 * Frozen V1 12-tool definitions with optional `declare` work-context support on every tool
 * so external agents can pin Session & Turn boundaries in 0 extra LLM round-trips.
 */
export const MCP_TOOL_DEFINITIONS: readonly McpToolSchemaDescriptor[] = RAW_MCP_TOOL_DEFINITIONS.map(
  (def) => {
    if (def.name === 'app_list') return def;
    const schema = def.inputSchema;
    const props =
      schema.properties && typeof schema.properties === 'object'
        ? (schema.properties as Record<string, unknown>)
        : {};
    return {
      ...def,
      inputSchema: {
        ...schema,
        properties: {
          ...props,
          declare: TRACE_DECLARE_SCHEMA_COMPACT,
        },
      },
    };
  },
);

export interface McpVmController {
  status(): Promise<VmStatus>;
  ensureRunning(): Promise<VmStatus>;
  launchApp(app: string, args?: string[]): Promise<LaunchAppResult>;
  getLaunchIssues?(app?: string): Promise<LaunchCompatibilityIssue[]>;
  installApp(
    app: string,
    pkg?: string,
    options?: {
      extraPackages?: string[];
      kind?: string;
      artifactUrl?: string;
      artifactSha256?: string;
    },
  ): Promise<{ ok: boolean; error?: string }>;
  reset(): Promise<VmStatus>;
  cdpTargets?(cdpPort?: number): Promise<CdpTarget[]>;
  cdpCommand?<T = unknown>(
    method: string,
    params?: Record<string, unknown>,
    targetId?: string,
    cdpPort?: number,
  ): Promise<CdpCommandResult<T>>;
  cdpBatch?(
    commands: readonly CdpBatchCommand[],
    targetId?: string,
    cdpPort?: number,
  ): Promise<CdpBatchResult>;
  execShell?(
    command: string,
    options?: {
      cwd?: string;
      timeoutMs?: number;
      signal?: AbortSignal;
      onChunk?: (stream: 'stdout' | 'stderr', chunk: string) => void;
    },
  ): Promise<ShellExecResult>;
  atspiApps?(): Promise<AtspiAppInfo[]>;
  atspiObserve?(params?: {
    app?: string;
    windowTitle?: string;
    maxNodes?: number;
    pid?: number;
    query?: string;
  }): Promise<AtspiObserveResult>;
  atspiAct?(params: {
    path: number[];
    action: 'click' | 'activate' | 'focus' | 'set_text';
    text?: string;
  }): Promise<AtspiActResult>;
  setGuestClipboard?(text: string): Promise<void>;
}

interface ObservedNodeRecord {
  ref: string;
  channel: 'cdp' | 'atspi';
  role: string;
  tag?: string;
  name: string;
  text: string;
  href?: string;
  value?: string;
  inputType?: string;
  attrName?: string;
  checked?: boolean;
  selected?: boolean;
  disabled?: boolean;
  inViewport?: boolean;
  redacted?: boolean;
  actions?: string[];
  atspiPath?: number[];
  windowKey?: string;
  x?: number;
  y?: number;
  left?: number;
  top?: number;
  width?: number;
  height?: number;
}

interface SnapshotRecord {
  epoch: number;
  channel: 'cdp' | 'atspi';
  scopeKey: string;
  targetId?: string;
  cdpPort?: number;
  windowKey?: string;
  appName?: string;
  nodes: Map<string, ObservedNodeRecord>;
}

const OBSERVE_EXPRESSION = `(snapId, maxNodes, rawQuery) => {
  const limit = Math.max(1, Math.min(Number(maxNodes) || 60, 120));
  const queryNeedle = typeof rawQuery === 'string' ? rawQuery.trim().toLowerCase() : '';
  const selector = 'a[href],button,input,textarea,select,option,[role="button"],[role="link"],[role="textbox"],[role="checkbox"],[role="radio"],[role="option"],[role="tab"],[role="menuitem"],[role="menubar"],[role="treeitem"],[role="row"],[role="listitem"],[role="combobox"],[role="switch"],[role="gridcell"],[role="status"],[role="alert"],[role="heading"],[role="dialog"],[aria-live],h1,h2,h3,canvas,svg';
  const els = Array.from(document.querySelectorAll(selector));
  if (queryNeedle) {
    const seenEls = new Set(els);
    let extraMatches = 0;
    for (const candidate of document.querySelectorAll('p,span,div,li,td,th,label,h4,h5,h6')) {
      if (extraMatches >= 12) break;
      if (seenEls.has(candidate) || candidate.children.length > 2) continue;
      const txt = String(candidate.innerText || candidate.textContent || '').replace(/\\s+/g, ' ').trim();
      if (!txt || txt.length > 180) continue;
      if (txt.toLowerCase().includes(queryNeedle)) {
        els.push(candidate);
        seenEls.add(candidate);
        extraMatches += 1;
      }
    }
  }
  const reg = (window.__hi0Refs = window.__hi0Refs || {});
  // Keep only the latest snapshot map so stale refs cannot resolve to old DOM handles
  for (const k of Object.keys(reg)) {
    delete reg[k];
  }
  const snapMap = (reg[snapId] = {});
  const vw = window.innerWidth || 0;
  const vh = window.innerHeight || 0;

  const cleanText = (s) => String(s || '').replace(/\\s+/g, ' ').trim();
  const resolveAccessibleName = (el, tag) => {
    const labelledBy = el.getAttribute('aria-labelledby');
    if (labelledBy) {
      const parts = labelledBy.split(/\\s+/).map((id) => {
        const ref = document.getElementById(id);
        return ref ? cleanText(ref.innerText || ref.textContent) : '';
      }).filter(Boolean);
      if (parts.length > 0) return parts.join(' ').slice(0, 120);
    }
    const ariaLabel = cleanText(el.getAttribute('aria-label'));
    if (ariaLabel) return ariaLabel.slice(0, 120);
    if ('labels' in el && el.labels && el.labels.length > 0) {
      const lbl = Array.from(el.labels).map((l) => cleanText(l.innerText || l.textContent)).filter(Boolean).join(' ');
      if (lbl) return lbl.slice(0, 120);
    }
    const wrappingLabel = el.closest && el.closest('label');
    if (wrappingLabel) {
      const lbl = cleanText(wrappingLabel.innerText || wrappingLabel.textContent);
      if (lbl) return lbl.slice(0, 120);
    }
    const placeholder = cleanText(el.getAttribute('placeholder'));
    if (placeholder) return placeholder.slice(0, 120);
    const title = cleanText(el.getAttribute('title'));
    if (title) return title.slice(0, 120);
    const alt = cleanText(el.getAttribute('alt'));
    if (alt) return alt.slice(0, 120);
    if (tag === 'input') {
      const t = (el.getAttribute('type') || 'text').toLowerCase();
      if ((t === 'submit' || t === 'button' || t === 'reset') && el.value) {
        return cleanText(el.value).slice(0, 120);
      }
    }
    const inner = cleanText(el.innerText || el.textContent);
    if (inner) return inner.slice(0, 120);
    const attrName = cleanText(el.getAttribute('name'));
    if (attrName) return attrName.slice(0, 120);
    const id = cleanText(el.id);
    if (id) return id.slice(0, 120);
    if (tag === 'canvas' || tag === 'svg') {
      const container = el.closest && el.closest('.chart, .section, section, figure, [class*="chart"], [id*="chart"], div');
      if (container) {
        const heading =
          container.querySelector('h1,h2,h3,h4,figcaption,legend,.chart-title') ||
          (container.previousElementSibling && /^(H[1-6]|P|DIV|SPAN|LABEL)$/.test(container.previousElementSibling.tagName)
            ? container.previousElementSibling
            : null);
        const hText = heading ? cleanText(heading.innerText || heading.textContent) : '';
        if (hText) return (hText.slice(0, 90) + ' ' + tag).trim();
        const cid = cleanText(container.id || container.getAttribute('class'));
        if (cid) return (cid.slice(0, 90) + ' ' + tag).trim();
      }
      const cls = cleanText(el.getAttribute('class'));
      if (cls) return (cls.slice(0, 90) + ' ' + tag).trim();
    }
    return '';
  };

  const nodes = [];
  const chartRectIndexByKey = new Map();
  for (const el of els) {
    if (nodes.length >= limit) break;
    const tag = el.tagName.toLowerCase();
    if (tag === 'option') continue;
    let rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;
    // Skip small decorative/icon SVGs, tiny canvases, and offscreen measurement canvases/SVGs (e.g. Plotly js-plotly-tester at -10000)
    if (
      (tag === 'canvas' || tag === 'svg') &&
      (rect.width < 80 || rect.height < 50 || rect.right <= -500 || rect.bottom <= -500 || rect.left < -2000 || rect.top < -2000)
    ) {
      continue;
    }
    const style = window.getComputedStyle(el);
    if (style.visibility === 'hidden' || style.display === 'none') continue;
    const inputType = tag === 'input' ? (el.getAttribute('type') || 'text').toLowerCase() : undefined;
    // For styled/visually-hidden/clipped radio & checkbox inputs (Streamlit/BaseWeb/Radix/MUI/Tailwind),
    // prefer the enclosing or associated <label> bounds whenever the raw <input> is hidden or occluded.
    if (tag === 'input' && (inputType === 'radio' || inputType === 'checkbox')) {
      const lbl =
        (typeof el.closest === 'function' && el.closest('label')) ||
        (el.id ? document.querySelector('label[for="' + CSS.escape(el.id) + '"]') : null);
      if (lbl) {
        const lr = lbl.getBoundingClientRect();
        const rawCx = Math.round(rect.left + rect.width / 2);
        const rawCy = Math.round(rect.top + rect.height / 2);
        const hit =
          rawCx >= 0 && rawCy >= 0 && rawCx <= vw && rawCy <= vh
            ? document.elementFromPoint(rawCx, rawCy)
            : null;
        const occluded = Boolean(hit && hit !== el && !el.contains(hit) && !lbl.contains(hit));
        const hiddenOrCustom =
          parseFloat(style.opacity || '1') === 0 || rect.width <= 2 || rect.height <= 2 || occluded;
        if (hiddenOrCustom && lr.width > 4 && lr.height > 4) {
          rect = lr;
        }
      }
    }
    // Deduplicate stacked chart layers (e.g., Flot .flot-base + .flot-overlay) at identical bounds,
    // keeping the later (top-most interactive) layer.
    const chartKey =
      tag === 'canvas' || tag === 'svg'
        ? tag + ':' + Math.round(rect.left / 4) + ':' + Math.round(rect.top / 4) + ':' + Math.round(rect.width / 4) + ':' + Math.round(rect.height / 4)
        : null;
    const existingChartIdx = chartKey ? chartRectIndexByKey.get(chartKey) : undefined;
    const nodeId = existingChartIdx !== undefined ? 'n' + (existingChartIdx + 1) : 'n' + (nodes.length + 1);
    snapMap[nodeId] = el;
    const role =
      el.getAttribute('role') ||
      (tag === 'a'
        ? 'link'
        : tag === 'button'
          ? 'button'
          : tag === 'input' && (inputType === 'checkbox' || inputType === 'radio')
            ? inputType
            : tag === 'input' && (inputType === 'submit' || inputType === 'button' || inputType === 'reset')
              ? 'button'
              : tag === 'canvas' || tag === 'svg'
                ? 'chart'
                : tag.startsWith('h')
                  ? 'heading'
                  : tag);
    const cx = Math.round(rect.left + rect.width / 2);
    const cy = Math.round(rect.top + rect.height / 2);
    const inViewport = cx >= 0 && cy >= 0 && cx <= vw && cy <= vh;
    const ariaChecked = el.getAttribute('aria-checked');
    const checked =
      tag === 'input' && (inputType === 'checkbox' || inputType === 'radio')
        ? Boolean(el.checked)
        : ariaChecked === 'true'
          ? true
          : ariaChecked === 'false'
            ? false
            : undefined;
    const ariaSelected = el.getAttribute('aria-selected');
    const selected =
      ariaSelected === 'true' ? true : ariaSelected === 'false' ? false : undefined;
    const disabled =
      Boolean(el.disabled) || el.getAttribute('aria-disabled') === 'true' ? true : undefined;
    const attrName = el.getAttribute('name') || undefined;
    const accessibleName = resolveAccessibleName(el, tag);
    const acVal = (el.getAttribute('autocomplete') || '').toLowerCase();
    const acList = acVal ? acVal.split(/\\s+/) : [];
    const dataSecret =
      el.hasAttribute('data-hi0-secret') ||
      (el.getAttribute('data-secret') || '').toLowerCase() === 'true';
    const sensitiveNameRe =
      /(^|[\\s_\\-./:])(pass(word|wd|code|phrase)?|secret|api[_-]?key|access[_-]?token|auth[_-]?token|private[_-]?key|client[_-]?secret|cvv|cvc|otp|totp|pin)($|[\\s_\\-./:])/i;
    const isEditableField =
      (tag === 'input' &&
        inputType !== 'button' &&
        inputType !== 'submit' &&
        inputType !== 'reset' &&
        inputType !== 'checkbox' &&
        inputType !== 'radio' &&
        inputType !== 'file' &&
        inputType !== 'hidden') ||
      tag === 'textarea' ||
      role === 'textbox' ||
      role === 'searchbox';
    const isSensitive =
      dataSecret ||
      inputType === 'password' ||
      acList.some((tok) =>
        tok === 'current-password' ||
        tok === 'new-password' ||
        tok === 'one-time-code' ||
        tok === 'cc-number' ||
        tok === 'cc-csc'
      ) ||
      (isEditableField &&
        [attrName, el.id, el.getAttribute('aria-label'), el.getAttribute('placeholder'), accessibleName]
          .filter(Boolean)
          .some((s) => sensitiveNameRe.test(String(s))));
    const rawValue = 'value' in el && typeof el.value === 'string' ? el.value : undefined;
    const node = {
      tag,
      role,
      name: accessibleName,
      text: isSensitive || tag === 'canvas' || tag === 'svg' ? '' : cleanText(el.innerText || el.textContent).slice(0, 120),
      href: el instanceof HTMLAnchorElement ? el.href : undefined,
      value: isSensitive
        ? rawValue && rawValue.length > 0
          ? '[redacted]'
          : inputType === 'password'
            ? '[redacted]'
            : undefined
        : rawValue !== undefined
          ? rawValue.slice(0, 120)
          : undefined,
      ...(isSensitive ? { redacted: true } : {}),
      ...(inputType ? { inputType } : {}),
      ...(attrName ? { attrName } : {}),
      ...(checked !== undefined ? { checked } : {}),
      ...(selected !== undefined ? { selected } : {}),
      ...(disabled ? { disabled } : {}),
      inViewport,
      x: cx,
      y: cy,
      ...(tag === 'canvas' || tag === 'svg' ? { left: Math.round(rect.left), top: Math.round(rect.top) } : {}),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
    };
    if (queryNeedle) {
      const hay = [node.role, node.name, node.text, node.value, node.attrName, node.href]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!hay.includes(queryNeedle)) {
        delete snapMap[nodeId];
        continue;
      }
    }
    if (existingChartIdx !== undefined) {
      nodes[existingChartIdx] = node;
    } else {
      if (chartKey) chartRectIndexByKey.set(chartKey, nodes.length);
      nodes.push(node);
    }
  }

  const rawBodyText = (document.body && (document.body.innerText || document.body.textContent)) ||
    (document.documentElement && document.documentElement.textContent) || '';
  const textSample = rawBodyText.trim().slice(0, 4000);
  if (nodes.length === 0 && textSample) {
    const contentEl = document.querySelector('pre, main, article') || document.body || document.documentElement;
    if (contentEl) {
      const r = contentEl.getBoundingClientRect();
      snapMap['n1'] = contentEl;
      nodes.push({
        tag: contentEl.tagName ? contentEl.tagName.toLowerCase() : 'body',
        role: 'document',
        name: document.title || location.pathname || 'document',
        text: textSample.slice(0, 400),
        inViewport: true,
        x: Math.max(0, Math.round(r.left + Math.min(r.width, vw) / 2)),
        y: Math.max(0, Math.round(r.top + Math.min(r.height, vh) / 2)),
        width: Math.round(r.width),
        height: Math.round(r.height),
      });
    }
  }

  return {
    url: location.href,
    title: document.title || '',
    textSample,
    viewport: { width: vw, height: vh },
    nodes,
  };
}`;

const SCROLL_REF_INTO_VIEW_EXPRESSION = `async (snapId, nodeId) => {
  const el = window.__hi0Refs && window.__hi0Refs[snapId] && window.__hi0Refs[snapId][nodeId];
  if (!el || !el.isConnected) return null;
  let target = el;
  const tag = (el.tagName || '').toLowerCase();
  if (tag === 'input' && (el.type === 'radio' || el.type === 'checkbox')) {
    const st = window.getComputedStyle(el);
    const er = el.getBoundingClientRect();
    const lbl =
      (typeof el.closest === 'function' && el.closest('label')) ||
      (el.id ? document.querySelector('label[for="' + CSS.escape(el.id) + '"]') : null);
    if (lbl) {
      const lr = lbl.getBoundingClientRect();
      const rawCx = Math.round(er.left + er.width / 2);
      const rawCy = Math.round(er.top + er.height / 2);
      const rawHit =
        rawCx >= 0 && rawCy >= 0 && rawCx <= (window.innerWidth || 0) && rawCy <= (window.innerHeight || 0)
          ? document.elementFromPoint(rawCx, rawCy)
          : null;
      const occluded = Boolean(rawHit && rawHit !== el && !el.contains(rawHit) && !lbl.contains(rawHit));
      if (
        (parseFloat(st.opacity || '1') === 0 || er.width <= 2 || er.height <= 2 || st.pointerEvents === 'none' || occluded) &&
        lr.width > 4 &&
        lr.height > 4
      ) {
        target = lbl;
      }
    }
  }
  const waitFrame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  if (typeof target.scrollIntoView === 'function') {
    target.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
  }
  await waitFrame();
  let r = target.getBoundingClientRect();
  let vw = window.innerWidth || 0;
  let vh = window.innerHeight || 0;
  let cx = Math.round(r.left + r.width / 2);
  let cy = Math.round(r.top + r.height / 2);
  if (cy < 0 || cy > vh || cx < 0 || cx > vw) {
    window.scrollBy({ left: cx - vw / 2, top: cy - vh / 2, behavior: 'instant' });
    await waitFrame();
    r = target.getBoundingClientRect();
    cx = Math.round(r.left + r.width / 2);
    cy = Math.round(r.top + r.height / 2);
  }
  const inViewport = r.width > 0 && r.height > 0 && cx >= 0 && cy >= 0 && cx <= vw && cy <= vh;
  const hit = inViewport ? document.elementFromPoint(cx, cy) : null;
  const hitMatches = !hit || hit === target || target.contains(hit) || hit.contains(target) || hit === el;
  return { x: cx, y: cy, inViewport, hitMatches, viewport: { width: vw, height: vh } };
}`;

const PAGE_SUMMARY_EXPRESSION = `() => ({
  url: location.href,
  title: document.title,
  width: window.innerWidth,
  height: window.innerHeight,
})`;

/**
 * Event-driven post-action rAF micro-wait + summary in ONE CDP round-trip.
 * Replaces blind 150ms sleeps: waits 2 animation frames (typically 16-32ms) or, for combobox fills,
 * up to 180ms until autocomplete [role="option"] items become visible, then returns page summary.
 */
const CDP_POST_ACTION_SETTLE_EXPRESSION = `(isComboboxFill) => new Promise((resolve) => {
  const maxMs = isComboboxFill ? 180 : 60;
  let frames = 0;
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    resolve({
      url: location.href,
      title: document.title || '',
      width: window.innerWidth,
      height: window.innerHeight,
    });
  };
  const timer = setTimeout(finish, maxMs);
  const check = () => {
    if (done) return;
    frames += 1;
    if (frames >= 2) {
      if (!isComboboxFill) {
        clearTimeout(timer);
        finish();
        return;
      }
      const active = document.activeElement;
      const ids = ((active && (active.getAttribute('aria-controls') || active.getAttribute('aria-owns'))) || '')
        .split(/\\s+/)
        .filter(Boolean);
      const roots = ids.length ? ids.map((id) => document.getElementById(id)).filter(Boolean) : [document];
      const hasOption = roots.some((root) =>
        Array.from(root.querySelectorAll('[role="option"]')).some((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight;
        }),
      );
      if (hasOption) {
        clearTimeout(timer);
        finish();
        return;
      }
    }
    requestAnimationFrame(check);
  };
  requestAnimationFrame(check);
})`;

/**
 * Event-driven post-navigate readiness micro-wait + summary in ONE CDP round-trip.
 * Resolves as soon as document.readyState leaves 'loading' + 1 paint frame (capped at maxMs).
 */
const CDP_NAVIGATE_SETTLE_EXPRESSION = `(maxMs) => new Promise((resolve) => {
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    resolve({
      url: location.href,
      title: document.title || '',
      width: window.innerWidth,
      height: window.innerHeight,
    });
  };
  const timer = setTimeout(finish, Math.max(40, Math.min(400, Number(maxMs) || 250)));
  const onReady = () => {
    requestAnimationFrame(() => {
      clearTimeout(timer);
      finish();
    });
  };
  if (document.readyState !== 'loading') {
    onReady();
  } else {
    document.addEventListener('DOMContentLoaded', onReady, { once: true });
    window.addEventListener('load', onReady, { once: true });
  }
})`;

/**
 * Event-driven in-page MutationObserver wait expression (runs in CDP Isolated World).
 * Converges immediately when text, selector, and urlContains match instead of polling across VM every 200ms.
 */
const CDP_WAIT_CONDITION_EXPRESSION = `(needleText, selector, urlContains, maxMs) => new Promise((resolve) => {
  const budget = Math.max(40, Math.min(4000, Number(maxMs) || 1000));
  let done = false;
  let observer = null;
  let pollTimer = null;
  let deadlineTimer = null;
  const check = () => {
    const url = location.href || '';
    const title = document.title || '';
    const urlOk = !urlContains || url.includes(urlContains);
    const hasSelector = !selector || Boolean(document.querySelector(selector));
    const textOk = !needleText || ((document.body && document.body.innerText) || '').includes(needleText);
    if (urlOk && hasSelector && textOk) {
      return { matched: true, url, title, hasSelector };
    }
    return null;
  };
  const finish = (hit) => {
    if (done) return;
    done = true;
    if (observer) { try { observer.disconnect(); } catch {} }
    if (pollTimer !== null) clearInterval(pollTimer);
    if (deadlineTimer !== null) clearTimeout(deadlineTimer);
    window.removeEventListener('popstate', onChange);
    window.removeEventListener('hashchange', onChange);
    resolve(hit || { matched: false, url: location.href || '', title: document.title || '' });
  };
  const onChange = () => {
    const hit = check();
    if (hit) finish(hit);
  };
  const immediate = check();
  if (immediate) {
    finish(immediate);
    return;
  }
  window.addEventListener('popstate', onChange);
  window.addEventListener('hashchange', onChange);
  try {
    const root = document.documentElement || document.body;
    if (root && typeof MutationObserver === 'function') {
      observer = new MutationObserver(onChange);
      observer.observe(root, { childList: true, subtree: true, characterData: true, attributes: true });
    }
  } catch {}
  // Lightweight safety interval for SPA history.pushState URL changes that don't emit popstate
  if (urlContains) {
    pollTimer = setInterval(onChange, 60);
  }
  deadlineTimer = setTimeout(() => finish(check()), budget);
})`;

const KEY_CODE_MAP: Record<string, { code: string; key: string; keyCode: number }> = {
  Enter: { code: 'Enter', key: 'Enter', keyCode: 13 },
  Return: { code: 'Enter', key: 'Enter', keyCode: 13 },
  Tab: { code: 'Tab', key: 'Tab', keyCode: 9 },
  Escape: { code: 'Escape', key: 'Escape', keyCode: 27 },
  Backspace: { code: 'Backspace', key: 'Backspace', keyCode: 8 },
  Space: { code: 'Space', key: ' ', keyCode: 32 },
  ArrowUp: { code: 'ArrowUp', key: 'ArrowUp', keyCode: 38 },
  ArrowDown: { code: 'ArrowDown', key: 'ArrowDown', keyCode: 40 },
  ArrowLeft: { code: 'ArrowLeft', key: 'ArrowLeft', keyCode: 37 },
  ArrowRight: { code: 'ArrowRight', key: 'ArrowRight', keyCode: 39 },
};

function resolveSafeWorkspacePath(
  baseDir: string,
  relPath: string,
  linkedFolders: readonly LinkedHostFolder[] = [],
  harnessRoots: readonly HarnessRootEntry[] = [],
): string {
  const trimmed = relPath.trim();
  const normalized = trimmed.replace(/\\/g, '/');
  if (normalized === '/host' || normalized.startsWith('/host/') || normalized.startsWith('host/')) {
    const resolvedHost = resolveHarnessHostPath(normalized, harnessRoots);
    if (resolvedHost) return resolvedHost;
    throw new Error(`Dynamic harness root not found for path: ${trimmed}`);
  }
  if (
    harnessRoots.length > 0 &&
    !normalized.startsWith('/workspace') &&
    !normalized.startsWith('/projects') &&
    (trimmed.startsWith('~/') || trimmed.startsWith('/') || /^[A-Za-z]:[\\/]/.test(trimmed))
  ) {
    const harnessHit = mapHostPathToHarnessRoot(trimmed, harnessRoots);
    if (harnessHit) {
      return harnessHit.hostPath;
    }
  }
  if (trimmed.startsWith('~/') || /^\/(Users|home|Volumes|private|tmp)\//.test(trimmed)) {
    const mapped = resolveHostPathMapping(trimmed, baseDir, linkedFolders);
    if (mapped.linked && mapped.containerPath) {
      return resolveSafeSpacePath(baseDir, mapped.containerPath, linkedFolders);
    }
    throw new Error(
      `Host folder is not shared with Hi0 yet (${trimmed}). Call workspace_files with action="link_host_folder" and path="${trimmed}" to request user approval.`,
    );
  }
  return resolveSafeSpacePath(baseDir, relPath, linkedFolders);
}

export function isAllowedNavigationUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed || /[\x00-\x1f\x7f]/.test(trimmed)) return false;
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('about:')) {
    return lower === 'about:blank';
  }
  if (lower.startsWith('http://') || lower.startsWith('https://')) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
      if (!parsed.hostname) return false;
      // Reject userinfo spoofing (e.g. https://github.com@evil.com)
      if (parsed.username !== '' || parsed.password !== '') return false;
      return true;
    } catch {
      return false;
    }
  }
  if (lower.startsWith('file://')) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'file:') return false;
      const host = parsed.hostname.toLowerCase();
      if (host !== '' && host !== 'localhost') return false;
      const decoded = decodeURIComponent(parsed.pathname);
      if (decoded.includes('\0')) return false;
      const normalized = posix.normalize(decoded);
      return normalized === '/workspace' || normalized.startsWith('/workspace/');
    } catch {
      return false;
    }
  }
  return false;
}

function buildAppWindowNeedles(app: string, info?: GuestAppInfo, resolvedApp?: string): string[] {
  const needles: string[] = [];
  const push = (val?: string) => {
    const clean = val?.trim().toLowerCase();
    if (clean && clean.length >= 2 && !needles.includes(clean)) {
      needles.push(clean);
    }
  };
  push(app);
  if (resolvedApp) push(resolvedApp);
  if (app.trim().toLowerCase() === 'canvas') {
    push('chrome-127.0.0.1__apps_canvas');
    push('apps_canvas');
    push('canvas');
    push('画板');
  }
  if (
    app === 'chromium' ||
    resolvedApp === 'chromium' ||
    /^(?:https?:|file:)/i.test(app) ||
    /\.(?:html?)$/i.test(app)
  ) {
    push('chrome-127.0.0.1__browser_t_');
    push('chromium');
  }
  if (info?.title) push(info.title);
  if (info?.url) {
    try {
      const host = new URL(info.url).hostname.replace(/^www\./i, '');
      push(host);
    } catch {
      // Ignore malformed URL
    }
  }
  return needles;
}

function isDirectLaunchTarget(app: string): boolean {
  const trimmed = app.trim();
  return (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('file://') ||
    trimmed.startsWith('/')
  );
}

async function waitForLaunchedWindow(
  shadow: ShadowCompositor,
  app: string,
  info?: GuestAppInfo,
  timeoutMs = 3500,
  options?: { beforeKeys?: Set<string>; args?: string[]; tabId?: string; resolvedApp?: string },
) {
  const needles = buildAppWindowNeedles(app, info, options?.resolvedApp);
  const directTarget = isDirectLaunchTarget(app);
  const tabAppIdNeedle = options?.tabId
    ? `chrome-127.0.0.1__browser_t_${options.tabId.trim().toLowerCase()}`
    : undefined;
  const argNeedles: string[] = [];
  for (const rawArg of options?.args ?? []) {
    const clean = rawArg.trim();
    if (!clean || clean.startsWith('-')) continue;
    const base = clean.split('/').filter(Boolean).pop()?.toLowerCase();
    if (base && base.length >= 2 && !argNeedles.includes(base)) {
      argNeedles.push(base);
    }
  }
  const beforeKeys = options?.beforeKeys;
  const preferNewUntil = Date.now() + Math.min(1100, Math.floor(timeoutMs / 2));

  await shadow.ensureConnected();
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const wins = shadow.windows();
    const matchesTab = (w: { appId: string }) =>
      Boolean(tabAppIdNeedle && w.appId.toLowerCase().includes(tabAppIdNeedle));
    const matchesApp = (w: { appId: string; title: string }) => {
      const appId = w.appId.toLowerCase();
      const title = w.title.toLowerCase();
      return needles.some((n) => appId.includes(n) || title.includes(n));
    };
    const matchesArg = (w: { title: string }) => {
      const title = w.title.toLowerCase();
      return argNeedles.length > 0 && argNeedles.some((n) => title.includes(n));
    };

    // 0. Exact browser tab window match when guest_launcher returned tabId (e.g. canvas, chromium URL)
    if (tabAppIdNeedle) {
      const exactTab = wins.find((w) => matchesTab(w));
      if (exactTab) return exactTab;
    }

    // 1. Prefer a brand-new window matching arg or app (or any newly mapped window for browser/direct launches)
    if (beforeKeys && beforeKeys.size > 0) {
      const brandNew =
        wins.find((w) => !beforeKeys.has(w.key) && matchesArg(w)) ??
        wins.find((w) => !beforeKeys.has(w.key) && matchesApp(w)) ??
        (directTarget || options?.resolvedApp === 'chromium' || app.trim().toLowerCase() === 'canvas'
          ? wins.find((w) => !beforeKeys.has(w.key))
          : undefined);
      if (brandNew) return brandNew;
    } else if (directTarget && wins.length > 0) {
      return wins[wins.length - 1];
    }
    // 2. Or an existing window whose title already reflects the requested file/arg
    const byArg = wins.find((w) => matchesArg(w));
    if (byArg) return byArg;

    // 3. Fall back to existing app window once brief new-window grace period passes
    if (!beforeKeys || beforeKeys.size === 0 || Date.now() >= preferNewUntil) {
      const existing = wins.find((w) => matchesApp(w));
      if (existing) return existing;
    }

    await new Promise((r) => setTimeout(r, 120));
  }
  return undefined;
}

function computeWindowVisibility(w: { x: number; y: number; width: number; height: number }): {
  offscreen: boolean;
  partiallyOffscreen: boolean;
} {
  const vw = 1280;
  const vh = 800;
  const ix1 = Math.max(0, w.x);
  const iy1 = Math.max(0, w.y);
  const ix2 = Math.min(vw, w.x + w.width);
  const iy2 = Math.min(vh, w.y + w.height);
  const visW = Math.max(0, ix2 - ix1);
  const visH = Math.max(0, iy2 - iy1);
  const totalArea = Math.max(1, w.width * w.height);
  const visibleArea = visW * visH;
  const partiallyOffscreen = w.x < 0 || w.y < 0 || w.x + w.width > vw || w.y + w.height > vh;
  const offscreen = visibleArea === 0 || visibleArea / totalArea < 0.5;
  return { offscreen, partiallyOffscreen };
}

export interface CdpRouteResolution {
  useCdp: boolean;
  cdpPort?: number;
  storeApp?: StoreAppSpecV2;
  isBrowserUrl?: boolean;
}

export function parseValidCdpPort(raw: unknown): number | undefined {
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 1024 && raw <= 65535) {
    return raw;
  }
  return undefined;
}

function parseOptionalCdpPortInput(raw: unknown): { port?: number; error?: string } {
  if (raw === undefined) return {};
  const port = parseValidCdpPort(raw);
  if (port === undefined) {
    return {
      error: `Invalid cdpPort: ${JSON.stringify(raw)} (must be an integer between 1024 and 65535)`,
    };
  }
  return { port };
}

function parseChromeAppIdHint(appId: string): { host?: string; path?: string } | null {
  const trimmed = appId.trim();
  if (!/^chrome-/i.test(trimmed)) return null;
  let body = trimmed.replace(/^chrome-/i, '');
  body = body.replace(/-(?:Default|Profile_\d+)$/i, '');
  const splitIdx = body.indexOf('__');
  const rawHost = (splitIdx >= 0 ? body.slice(0, splitIdx) : body).trim().toLowerCase();
  const rawPath = splitIdx >= 0 ? body.slice(splitIdx + 2).trim() : '';
  const host = rawHost ? rawHost.replace(/^www\./i, '') : undefined;
  const path = rawPath
    ? '/' + rawPath.replace(/^_+/, '').replace(/_+/g, '/').toLowerCase()
    : undefined;
  return { host, path };
}

function extractUrlHostPath(rawUrl?: string): { host?: string; path?: string; isLoopback: boolean } {
  if (!rawUrl) return { isLoopback: false };
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    const path = (parsed.pathname || '/').replace(/\/+$/, '').toLowerCase() || '/';
    const isLoopback = host === '127.0.0.1' || host === 'localhost' || host === '::1';
    return { host, path, isLoopback };
  } catch {
    return { isLoopback: false };
  }
}

function matchStoreAppForRoute(
  app?: string,
  win?: { appId: string; title: string },
): StoreAppSpecV2 | undefined {
  const appClean = app?.trim().toLowerCase();
  if (appClean) {
    for (const item of STORE_CATALOG) {
      if (item.kind === 'bundle') continue;
      if (
        item.id.toLowerCase() === appClean ||
        item.appId?.toLowerCase() === appClean ||
        item.title.toLowerCase() === appClean ||
        item.wmAppIds?.some((w) => w.toLowerCase() === appClean)
      ) {
        return item;
      }
    }
    if (appClean.startsWith('http://') || appClean.startsWith('https://')) {
      const targetInfo = extractUrlHostPath(appClean);
      for (const item of STORE_CATALOG) {
        if (!item.url) continue;
        const itemInfo = extractUrlHostPath(item.url);
        if (itemInfo.host && itemInfo.host === targetInfo.host) {
          if (!itemInfo.isLoopback || itemInfo.path === targetInfo.path) {
            return item;
          }
        }
      }
    }
    return undefined;
  }

  if (win) {
    const winAppLower = (win.appId || '').trim().toLowerCase();
    const chromeHint = parseChromeAppIdHint(win.appId || '');

    for (const item of STORE_CATALOG) {
      if (item.kind === 'bundle') continue;
      if (
        winAppLower &&
        (item.wmAppIds?.some((w) => w.toLowerCase() === winAppLower) ||
          item.appId?.toLowerCase() === winAppLower)
      ) {
        return item;
      }
    }

    if (chromeHint?.host) {
      for (const item of STORE_CATALOG) {
        if (!item.url) continue;
        const itemInfo = extractUrlHostPath(item.url);
        if (!itemInfo.host) continue;
        const hostMatches =
          chromeHint.host === itemInfo.host ||
          chromeHint.host.endsWith(`.${itemInfo.host}`) ||
          itemInfo.host.endsWith(`.${chromeHint.host}`);
        if (!hostMatches) continue;
        if (itemInfo.isLoopback) {
          if (chromeHint.path && itemInfo.path && itemInfo.path !== '/' && chromeHint.path.startsWith(itemInfo.path)) {
            return item;
          }
          continue;
        }
        return item;
      }
    }

    for (const item of STORE_CATALOG) {
      if (item.kind === 'bundle') continue;
      if (
        winAppLower &&
        item.wmAppIds?.some((w) => {
          const wl = w.toLowerCase();
          return wl.length >= 4 && winAppLower.includes(wl);
        })
      ) {
        return item;
      }
    }
  }

  return undefined;
}

export function resolveCdpRoute(
  app?: string,
  win?: { appId: string; title: string },
  explicitCdpPort?: number,
): CdpRouteResolution {
  const validExplicitPort = parseValidCdpPort(explicitCdpPort);
  const storeApp = matchStoreAppForRoute(app, app ? undefined : win) ?? (app ? undefined : matchStoreAppForRoute(undefined, win));

  if (validExplicitPort !== undefined) {
    return {
      useCdp: true,
      cdpPort: validExplicitPort,
      ...(storeApp ? { storeApp } : {}),
    };
  }

  if (storeApp) {
    const storePort = parseValidCdpPort(storeApp.cdpPort);
    if (storePort !== undefined) {
      return { useCdp: true, cdpPort: storePort, storeApp };
    }
    if (storeApp.channels.includes('cdp')) {
      return { useCdp: true, storeApp };
    }
    return { useCdp: false, storeApp };
  }

  if (app) {
    const l = app.trim().toLowerCase();
    if (l.startsWith('http://') || l.startsWith('https://') || l.startsWith('file://')) {
      return { useCdp: true, isBrowserUrl: true };
    }
    if (l.includes('chrom') || l.includes('browser') || l === 'canvas') {
      return { useCdp: true };
    }
    return { useCdp: false };
  }

  if (win) {
    const a = (win.appId || '').toLowerCase();
    const t = (win.title || '').toLowerCase();
    if (a.startsWith('chrome-') || a.includes('chrom') || t.includes('chromium')) {
      return { useCdp: true };
    }
  }

  return { useCdp: false };
}

export function selectCdpTargetForApp(
  targets: readonly CdpTarget[],
  ctx: {
    app?: string;
    win?: { appId: string; title: string };
    storeApp?: StoreAppSpecV2;
  },
): CdpTarget | undefined {
  const pages = targets.filter((t) => t.type === 'page' && t.targetId);
  if (pages.length === 0) return undefined;

  const expectedUrls: string[] = [];
  if (ctx.storeApp?.url) expectedUrls.push(ctx.storeApp.url);
  if (ctx.app && /^https?:\/\//i.test(ctx.app.trim())) expectedUrls.push(ctx.app.trim());
  if (ctx.app && ctx.app.trim().toLowerCase() === 'canvas') {
    expectedUrls.push('http://127.0.0.1:48081/apps/canvas');
  }

  const chromeHint = ctx.win?.appId ? parseChromeAppIdHint(ctx.win.appId) : null;
  const cleanWinTitle = (ctx.win?.title || '')
    .replace(/\s*[-—–]\s*chromium\s*$/i, '')
    .trim()
    .toLowerCase();
  const storeTitle = ctx.storeApp?.title?.trim().toLowerCase() ?? '';

  let best: CdpTarget | undefined;
  let bestScore = 0;

  for (const target of pages) {
    const tUrlRaw = (target.url || '').trim();
    const tUrlLower = tUrlRaw.toLowerCase();
    const tTitleLower = (target.title || '').trim().toLowerCase();
    if (tUrlLower.startsWith('devtools://')) continue;

    const tInfo = extractUrlHostPath(tUrlRaw);
    let score = 0;

    for (const rawExpected of expectedUrls) {
      const expClean = rawExpected.replace(/\/+$/, '').toLowerCase();
      const tClean = tUrlLower.replace(/\/+$/, '');
      if (tClean === expClean) {
        score = Math.max(score, 130);
        continue;
      }
      const eInfo = extractUrlHostPath(rawExpected);
      if (eInfo.host && tInfo.host) {
        const hostMatch =
          tInfo.host === eInfo.host ||
          tInfo.host.endsWith(`.${eInfo.host}`) ||
          eInfo.host.endsWith(`.${tInfo.host}`);
        if (hostMatch) {
          if (eInfo.path && eInfo.path !== '/' && tInfo.path?.startsWith(eInfo.path)) {
            score = Math.max(score, 110);
          } else if (!eInfo.isLoopback) {
            score = Math.max(score, 85);
          }
        }
      }
    }

    if (chromeHint?.host && tInfo.host) {
      const hostMatch =
        tInfo.host === chromeHint.host ||
        tInfo.host.endsWith(`.${chromeHint.host}`) ||
        chromeHint.host.endsWith(`.${tInfo.host}`);
      if (hostMatch) {
        if (chromeHint.path && chromeHint.path !== '/' && tInfo.path?.startsWith(chromeHint.path)) {
          score = Math.max(score, 105);
        } else if (!tInfo.isLoopback) {
          score = Math.max(score, 80);
        }
      }
    }

    if (cleanWinTitle && cleanWinTitle !== 'chromium' && cleanWinTitle !== 'new tab') {
      if (tTitleLower === cleanWinTitle) {
        score += 65;
      } else if (
        cleanWinTitle.length >= 3 &&
        tTitleLower.length >= 3 &&
        (tTitleLower.includes(cleanWinTitle) || cleanWinTitle.includes(tTitleLower))
      ) {
        score += 40;
      }
    }

    if (storeTitle && storeTitle.length >= 2) {
      if (tTitleLower === storeTitle) {
        score += 45;
      } else if (tTitleLower.includes(storeTitle)) {
        score += 25;
      }
    }

    if (score > bestScore) {
      bestScore = score;
      best = target;
    }
  }

  return bestScore > 0 ? best : undefined;
}

export function parseCdpKeyCombo(keyName: string): {
  key: string;
  code: string;
  keyCode: number;
  modifiers: number;
} {
  const parts = keyName
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean);
  let modifiers = 0;
  let primary = keyName.trim();
  if (parts.length > 1) {
    const nonMod: string[] = [];
    for (const part of parts) {
      const low = part.toLowerCase();
      if (low === 'alt' || low === 'option') modifiers |= 1;
      else if (low === 'ctrl' || low === 'control') modifiers |= 2;
      else if (low === 'meta' || low === 'cmd' || low === 'super') modifiers |= 4;
      else if (low === 'shift') modifiers |= 8;
      else nonMod.push(part);
    }
    if (nonMod.length > 0) primary = nonMod[nonMod.length - 1];
  }
  const aliasMap: Record<string, string> = {
    enter: 'Enter',
    return: 'Enter',
    esc: 'Escape',
    escape: 'Escape',
    tab: 'Tab',
    backspace: 'Backspace',
    delete: 'Delete',
    space: 'Space',
    up: 'ArrowUp',
    arrowup: 'ArrowUp',
    down: 'ArrowDown',
    arrowdown: 'ArrowDown',
    left: 'ArrowLeft',
    arrowleft: 'ArrowLeft',
    right: 'ArrowRight',
    arrowright: 'ArrowRight',
    home: 'Home',
    end: 'End',
    pageup: 'PageUp',
    pagedown: 'PageDown',
  };
  const canonical = aliasMap[primary.toLowerCase()] ?? primary;
  const mapped = KEY_CODE_MAP[canonical];
  if (mapped) {
    return { key: mapped.key, code: mapped.code, keyCode: mapped.keyCode, modifiers };
  }
  if (/^[a-z]$/i.test(canonical)) {
    const upper = canonical.toUpperCase();
    const isShift = Boolean(modifiers & 8);
    return {
      key: isShift ? upper : upper.toLowerCase(),
      code: `Key${upper}`,
      keyCode: upper.charCodeAt(0),
      modifiers,
    };
  }
  if (/^[0-9]$/.test(canonical)) {
    return {
      key: canonical,
      code: `Digit${canonical}`,
      keyCode: canonical.charCodeAt(0),
      modifiers,
    };
  }
  if (/^f([1-9]|1[0-2])$/i.test(canonical)) {
    const n = Number(canonical.slice(1));
    return {
      key: `F${n}`,
      code: `F${n}`,
      keyCode: 111 + n,
      modifiers,
    };
  }
  return {
    key: canonical,
    code: canonical,
    keyCode: canonical.length === 1 ? canonical.toUpperCase().charCodeAt(0) : 0,
    modifiers,
  };
}

export function resolveAtspiWindowOrigin(
  win?: {
    x: number;
    y: number;
    originX?: number;
    originY?: number;
    width?: number;
    height?: number;
  },
  windowBounds?: { x: number; y: number; width: number; height: number } | null,
): { x: number; y: number } {
  if (win) {
    const hasSurfaceOffset =
      typeof win.originX === 'number' &&
      typeof win.originY === 'number' &&
      (win.originX !== win.x || win.originY !== win.y);
    if (hasSurfaceOffset && windowBounds && typeof win.width === 'number' && typeof win.height === 'number') {
      const gx = win.x - win.originX!;
      const gy = win.y - win.originY!;
      // If AT-SPI frame dimensions include the CSD surface shadow margins (~2*gx, ~2*gy),
      // AT-SPI WINDOW coordinates are relative to the wl_surface origin (originX, originY).
      const surfaceW = win.width + Math.max(0, gx * 2);
      const surfaceH = win.height + Math.max(0, gy * 2);
      const distToSurface = Math.abs(windowBounds.width - surfaceW) + Math.abs(windowBounds.height - surfaceH);
      const distToGeometry = Math.abs(windowBounds.width - win.width) + Math.abs(windowBounds.height - win.height);
      if (distToSurface + 4 < distToGeometry) {
        return { x: win.originX!, y: win.originY! };
      }
    }
    return { x: win.x, y: win.y };
  }
  return { x: windowBounds?.x ?? 0, y: windowBounds?.y ?? 0 };
}

export interface HostFolderLinkApprovalResult {
  approved: boolean;
  status?: 'approved' | 'denied' | 'still_waiting';
  requestId?: string;
  name?: string;
  elapsedMs?: number;
  alreadyInSpace?: boolean;
  alreadyLinked?: boolean;
  reloaded?: boolean;
  hostPath?: string;
  containerPath?: string;
  spaceRelPath?: string;
  folder?: LinkedHostFolder;
  error?: string;
}

export function createMcpRuntime(options: {
  arbiter: InputArbiter;
  vm?: McpVmController;
  shadow?: ShadowCompositor;
  workspaceDir?: string;
  getLinkedFolders?: () => LinkedHostFolder[];
  requestHostFolderLink?: (req: {
    hostPath: string;
    name?: string;
    reason?: string;
    client?: string;
  }) => Promise<HostFolderLinkApprovalResult>;
  onAgentAppLaunch?: (app: string, actor?: string) => void;
  onTakeoverRequested?: (req: { windowId: string; kind: TakeoverKind; reason: string }) => void;
  listDevPorts?: () => Promise<
    Array<{
      port: number;
      process: string;
      suggestedName: string;
      alias?: string | null;
      url: string;
      hostForwardPort?: number | null;
    }>
  >;
  getDockerRelayStatus?: () => {
    enabled: boolean;
    active: boolean;
    guestSocketPath: string;
  };
  getHarnessRoots?: (sessionId?: string) => HarnessRootEntry[];
  waitForHandback?: (req: { timeoutMs: number; reason: string }) => Promise<{
    handedBack: boolean;
    cancelled?: boolean;
    elapsedMs: number;
    note?: string;
    state: ControlState;
    epoch: number;
    clipboardCleared: boolean;
  }>;
}) {
  const { arbiter, vm, shadow } = options;
  const MAX_SNAPSHOTS = 64;
  const MAX_LAST_CLICK_REFS = 256;
  const MAX_ISOLATED_WORLDS = 64;
  const MAX_SENSITIVE_WINDOWS = 64;
  const MAX_CDP_BATCH_SLICE = 32;

  function setBoundedMap<K, V>(map: Map<K, V>, key: K, value: V, maxEntries: number): void {
    if (map.has(key)) {
      map.delete(key);
    }
    map.set(key, value);
    while (map.size > maxEntries) {
      const oldestKey = map.keys().next().value;
      if (oldestKey === undefined) break;
      map.delete(oldestKey);
    }
  }

  const snapshots = new Map<string, SnapshotRecord>();
  const sensitiveDesktopRectsByWindow = new Map<string, { epoch: number; rects: RedactRect[] }>();
  const isolatedWorlds = new Map<string, { contextId: number; epoch: number }>();
  let atspiAppsCache: { commitSeq: number; fetchedAt: number; apps: AtspiAppInfo[] } | null = null;
  const ATSPI_APPS_CACHE_TTL_MS = 500;

  function invalidateAtspiAppsCache(): void {
    atspiAppsCache = null;
  }

  async function getCachedAtspiApps(): Promise<AtspiAppInfo[]> {
    if (!vm?.atspiApps) return [];
    const curSeq = shadow && typeof shadow.getCommitSeq === 'function' ? shadow.getCommitSeq() : -1;
    const now = Date.now();
    if (
      atspiAppsCache &&
      curSeq >= 0 &&
      atspiAppsCache.commitSeq === curSeq &&
      now - atspiAppsCache.fetchedAt < ATSPI_APPS_CACHE_TTL_MS
    ) {
      return atspiAppsCache.apps;
    }
    const apps = await vm.atspiApps().catch(() => []);
    if (curSeq >= 0) {
      atspiAppsCache = { commitSeq: curSeq, fetchedAt: Date.now(), apps };
    }
    return apps;
  }

  async function waitCdpNavigateSummary(
    targetId: string | undefined,
    cdpPort: number | undefined,
    maxWaitMs = 250,
  ): Promise<{ targetId?: string | null; value: { url: string; title: string } }> {
    try {
      return await evalPage<{ url: string; title: string }>(
        `(${CDP_NAVIGATE_SETTLE_EXPRESSION})(${Math.round(maxWaitMs)})`,
        targetId,
        cdpPort,
      );
    } catch {
      // Context may have reset right as navigation committed; brief fallback and retry summary.
      await new Promise((r) => setTimeout(r, 90));
      return await evalPage<{ url: string; title: string }>(
        `(${PAGE_SUMMARY_EXPRESSION})()`,
        targetId,
        cdpPort,
      );
    }
  }

  function collectShadowSensitiveRects(
    scope: 'desktop' | 'window',
    winKey?: string,
    winBounds?: { x: number; y: number; width: number; height: number },
  ): RedactRect[] {
    const currentEpoch = arbiter.getSnapshot().epoch;
    const activeKeys = new Set((shadow?.windows() ?? []).map((w) => w.key));
    const rects: RedactRect[] = [];
    for (const [k, rec] of sensitiveDesktopRectsByWindow.entries()) {
      if (rec.epoch !== currentEpoch || (activeKeys.size > 0 && !activeKeys.has(k))) {
        sensitiveDesktopRectsByWindow.delete(k);
        continue;
      }
      if (scope === 'window' && winKey && k !== winKey) continue;
      for (const r of rec.rects) {
        if (scope === 'window' && winBounds) {
          rects.push({
            x: r.x - winBounds.x,
            y: r.y - winBounds.y,
            width: r.width,
            height: r.height,
          });
        } else {
          rects.push(r);
        }
      }
    }
    return rects;
  }
  const latestSnapByScope = new Map<string, string>();
  const lastClickAtByRef = new Map<string, number>();
  let snapSeq = 0;

  interface BackgroundShellJob {
    jobId: string;
    command: string;
    cwd: string;
    status: 'running' | 'completed' | 'failed' | 'cancelled';
    startedAt: number;
    finishedAt: number | null;
    exitCode: number | null;
    stdout: string;
    stderr: string;
    logPath: string | null;
    controller: AbortController;
  }
  const backgroundJobs = new Map<string, BackgroundShellJob>();
  const MAX_FINISHED_JOBS = 50;
  let jobSeq = 0;

  function pruneFinishedJobs(): void {
    const finished = [...backgroundJobs.entries()]
      .filter(([, j]) => j.status !== 'running')
      .sort(([, a], [, b]) => (a.finishedAt ?? a.startedAt) - (b.finishedAt ?? b.startedAt));
    while (finished.length > MAX_FINISHED_JOBS) {
      const oldest = finished.shift();
      if (oldest) backgroundJobs.delete(oldest[0]);
    }
  }

  const MAX_JOB_RING_BYTES = 262_144;
  function appendRing(current: string, chunk: string): string {
    const combined = current + chunk;
    return combined.length > MAX_JOB_RING_BYTES
      ? combined.slice(combined.length - MAX_JOB_RING_BYTES)
      : combined;
  }

  function filterAtspiActions(actions?: string[]): string[] | undefined {
    if (!Array.isArray(actions) || actions.length === 0) return undefined;
    const noisyPrefix = /^(settings|win|page|session|window|app)\./i;
    const kept: string[] = [];
    for (const raw of actions) {
      const a = String(raw || '').trim();
      if (!a || noisyPrefix.test(a) || a === 'default.activate') continue;
      if (!kept.includes(a)) kept.push(a);
      if (kept.length >= 8) break;
    }
    return kept.length > 0 ? kept : undefined;
  }

  function compactObservedNode(node: ObservedNodeRecord): Record<string, unknown> {
    const out: Record<string, unknown> = {
      ref: node.ref,
      role: node.role,
    };
    if (node.tag && node.tag !== node.role) out.tag = node.tag;
    if (node.name) out.name = node.name;
    if (node.text && node.text !== node.name) out.text = node.text;
    if (node.href) out.href = node.href;
    if (node.value !== undefined && node.value !== '') out.value = node.value;
    if (node.inputType) out.inputType = node.inputType;
    if (node.attrName) out.attrName = node.attrName;
    if (node.checked !== undefined) out.checked = node.checked;
    if (node.selected !== undefined) out.selected = node.selected;
    if (node.disabled) out.disabled = true;
    const actions = filterAtspiActions(node.actions);
    if (actions) out.actions = actions;
    if (node.inViewport !== undefined) out.inViewport = node.inViewport;
    if (node.redacted) out.redacted = true;
    if (node.x !== undefined) out.x = node.x;
    if (node.y !== undefined) out.y = node.y;
    if (node.left !== undefined) out.left = node.left;
    if (node.top !== undefined) out.top = node.top;
    if (node.width !== undefined) out.width = node.width;
    if (node.height !== undefined) out.height = node.height;
    return out;
  }

  function filterObservedNodes(
    nodes: ObservedNodeRecord[],
    query?: string,
    includeOffscreen?: boolean,
  ): ObservedNodeRecord[] {
    let filtered = nodes;
    if (includeOffscreen === false) {
      filtered = filtered.filter((n) => n.inViewport !== false);
    }
    const q = query?.trim().toLowerCase();
    if (q) {
      filtered = filtered.filter((n) => {
        const hay = [n.role, n.name, n.text, n.tag, n.attrName, n.href, n.value]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      });
    }
    return filtered;
  }

  function normalizeStrokesInput(
    input: Record<string, unknown>,
  ): Array<Array<{ x: number; y: number }>> {
    const parsePolyline = (raw: unknown): Array<{ x: number; y: number }> => {
      if (!Array.isArray(raw)) return [];
      const out: Array<{ x: number; y: number }> = [];
      for (const pt of raw) {
        if (pt && typeof pt === 'object') {
          const px = Number((pt as Record<string, unknown>).x);
          const py = Number((pt as Record<string, unknown>).y);
          if (Number.isFinite(px) && Number.isFinite(py)) {
            out.push({ x: Math.round(px), y: Math.round(py) });
          }
        }
      }
      return out;
    };

    if (Array.isArray(input.strokes)) {
      return input.strokes.map(parsePolyline).filter((s) => s.length > 0);
    }
    if (Array.isArray(input.points)) {
      const single = parsePolyline(input.points);
      return single.length > 0 ? [single] : [];
    }
    return [];
  }

  function invalidateScopeSnapshots(scopeKey: string): void {
    const prevId = latestSnapByScope.get(scopeKey);
    if (prevId) {
      snapshots.delete(prevId);
    }
    for (const [sid, rec] of snapshots.entries()) {
      if (rec.scopeKey === scopeKey) {
        snapshots.delete(sid);
      }
    }
    latestSnapByScope.delete(scopeKey);
  }

  function invalidateIsolatedWorlds(targetId?: string, cdpPort?: number): void {
    const portTag = cdpPort === undefined ? 'pipe' : String(cdpPort);
    for (const key of isolatedWorlds.keys()) {
      const prefix = `${portTag}:`;
      if (!key.startsWith(prefix)) continue;
      if (!targetId || key === `${prefix}${targetId}` || key === `${prefix}default`) {
        isolatedWorlds.delete(key);
      }
    }
  }

  function invalidateCdpSnapshots(targetId?: string, cdpPort?: number): void {
    invalidateIsolatedWorlds(targetId, cdpPort);
    for (const [sid, rec] of snapshots.entries()) {
      const portMatches = rec.cdpPort === cdpPort;
      if (
        rec.channel === 'cdp' &&
        portMatches &&
        (!targetId || rec.targetId === targetId || !rec.targetId)
      ) {
        snapshots.delete(sid);
        if (latestSnapByScope.get(rec.scopeKey) === sid) {
          latestSnapByScope.delete(rec.scopeKey);
        }
      }
    }
  }

  function makeFail(
    code: ErrorCode,
    message: string,
    retry: 'safe' | 'reobserve_first' = 'safe',
    delivery: 'not_delivered' | 'dispatched' = 'not_delivered',
    extra?: { hint?: string; details?: Record<string, unknown> },
  ): ToolResponse<never> {
    const snap = arbiter.getSnapshot();
    return {
      ok: false,
      epoch: snap.epoch,
      controlState: snap.state,
      ...(snap.state !== 'AGENT_CONTROL' ? { control: describeControlContext(snap) } : {}),
      error: {
        code,
        message,
        ...(extra?.hint ? { hint: extra.hint } : {}),
        ...(extra?.details ? { details: extra.details } : {}),
      },
      disposition: { delivery, retry },
    };
  }

  function makeOk<T>(data: T, delta?: ToolDelta): ToolResponse<T> {
    const snap = arbiter.getSnapshot();
    return {
      ok: true,
      epoch: snap.epoch,
      controlState: snap.state,
      ...(snap.state !== 'AGENT_CONTROL' ? { control: describeControlContext(snap) } : {}),
      data,
      disposition: { delivery: 'confirmed', retry: 'safe' },
      ...(delta ? { delta } : {}),
    };
  }

  async function requireCdp(): Promise<NonNullable<McpVmController['cdpCommand']>> {
    if (!vm?.cdpCommand) {
      throw new Error('CDP bridge is not configured');
    }
    return vm.cdpCommand.bind(vm);
  }

  async function cdpBatchOrSequential(
    commands: readonly CdpBatchCommand[],
    targetId?: string,
    cdpPort?: number,
  ): Promise<{ targetId?: string | null; results: unknown[] }> {
    if (commands.length === 0) return { targetId, results: [] };
    if (vm?.cdpBatch) {
      const allResults: unknown[] = [];
      let resolvedTargetId: string | null | undefined = targetId;
      for (let i = 0; i < commands.length; i += MAX_CDP_BATCH_SLICE) {
        const slice = commands.slice(i, i + MAX_CDP_BATCH_SLICE);
        const batchRes = await vm.cdpBatch(slice, resolvedTargetId ?? undefined, cdpPort);
        if (!batchRes.ok) {
          throw new Error(batchRes.error ?? 'CDP batch command failed');
        }
        resolvedTargetId = batchRes.targetId ?? resolvedTargetId;
        if (Array.isArray(batchRes.results)) {
          allResults.push(...batchRes.results);
        }
      }
      return { targetId: resolvedTargetId, results: allResults };
    }
    const cdp = await requireCdp();
    const results: unknown[] = [];
    let resolvedTargetId: string | null | undefined = targetId;
    for (const cmd of commands) {
      const res: CdpCommandResult = await cdp(cmd.method, cmd.params, resolvedTargetId ?? undefined, cdpPort);
      if (!res.ok) {
        throw new Error(res.error ?? `CDP ${cmd.method} failed`);
      }
      resolvedTargetId = res.targetId ?? resolvedTargetId;
      results.push(res.result);
    }
    return { targetId: resolvedTargetId, results };
  }

  async function ensureIsolatedWorld(
    targetId?: string,
    cdpPort?: number,
  ): Promise<{ contextId: number; targetId?: string | null; worldKey: string } | null> {
    const epoch = arbiter.getSnapshot().epoch;
    const portTag = cdpPort === undefined ? 'pipe' : String(cdpPort);
    const initialKey = `${portTag}:${targetId ?? 'default'}`;
    const cached = isolatedWorlds.get(initialKey);
    if (cached && cached.epoch === epoch) {
      return { contextId: cached.contextId, targetId, worldKey: initialKey };
    }
    if (cached) {
      isolatedWorlds.delete(initialKey);
    }
    const cdp = await requireCdp();
    const ft = await cdp<{ frameTree?: { frame?: { id?: string } } }>(
      'Page.getFrameTree',
      {},
      targetId,
      cdpPort,
    ).catch(() => null);
    const frameId = ft?.ok ? ft.result?.frameTree?.frame?.id : undefined;
    if (!frameId || typeof frameId !== 'string') {
      return null;
    }
    const resolvedTid = ft?.targetId ?? targetId;
    const iw = await cdp<{ executionContextId?: number }>(
      'Page.createIsolatedWorld',
      { frameId, worldName: 'hi0_isolated' },
      resolvedTid ?? undefined,
      cdpPort,
    ).catch(() => null);
    const contextId = iw?.ok ? iw.result?.executionContextId : undefined;
    if (typeof contextId !== 'number' || !Number.isFinite(contextId) || contextId <= 0) {
      return null;
    }
    const finalTid = iw?.targetId ?? resolvedTid;
    const finalKey = `${portTag}:${finalTid ?? 'default'}`;
    setBoundedMap(isolatedWorlds, finalKey, { contextId, epoch }, MAX_ISOLATED_WORLDS);
    if (finalKey !== initialKey && targetId === undefined) {
      setBoundedMap(isolatedWorlds, initialKey, { contextId, epoch }, MAX_ISOLATED_WORLDS);
    }
    return { contextId, targetId: finalTid, worldKey: finalKey };
  }

  async function evalPage<T>(
    expression: string,
    targetId?: string,
    cdpPort?: number,
  ): Promise<{ targetId?: string | null; value: T }> {
    const cdp = await requireCdp();
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const world = await ensureIsolatedWorld(targetId, cdpPort);
      const evalTargetId = world?.targetId ?? targetId;
      const res = await cdp<{ result?: { value?: T }; exceptionDetails?: { text?: string } }>(
        'Runtime.evaluate',
        {
          expression,
          ...(world ? { contextId: world.contextId } : {}),
          returnByValue: true,
          awaitPromise: true,
        },
        evalTargetId ?? undefined,
        cdpPort,
      );
      if (!res.ok) {
        const errMsg = res.error ?? 'CDP Runtime.evaluate failed';
        if (
          world &&
          attempt === 0 &&
          /cannot find context|execution context was destroyed|context with specified id/i.test(errMsg)
        ) {
          invalidateIsolatedWorlds(evalTargetId ?? targetId, cdpPort);
          continue;
        }
        throw new Error(errMsg);
      }
      if (res.result?.exceptionDetails) {
        throw new Error(res.result.exceptionDetails.text ?? 'Page evaluation exception');
      }
      return { targetId: res.targetId ?? evalTargetId, value: res.result?.result?.value as T };
    }
    throw new Error('CDP Runtime.evaluate failed after isolated world retry');
  }

  function findMatchingWindow(query: { windowId?: string; app?: string }) {
    if (!shadow) return undefined;
    if (query.windowId) {
      if (typeof shadow.windows === 'function') {
        const byShortRef = resolveCompactWindowRef(query.windowId, shadow.windows());
        if (byShortRef) return byShortRef;
      }
      return shadow.findWindow({ windowId: query.windowId });
    }
    if (query.app && typeof shadow.windows === 'function') {
      const list = shadow.windows();
      const byShortRef = resolveCompactWindowRef(query.app, list);
      if (byShortRef) return byShortRef;
      const storeApp = matchStoreAppForRoute(query.app);
      const needles: string[] = [];
      const pushNeedle = (val?: string) => {
        const clean = val?.trim().toLowerCase();
        if (clean && clean.length >= 2 && !needles.includes(clean)) {
          needles.push(clean);
        }
      };
      pushNeedle(query.app);
      const lowerApp = query.app.trim().toLowerCase();
      if (lowerApp === 'canvas') {
        pushNeedle('chrome-127.0.0.1__apps_canvas');
        pushNeedle('apps_canvas');
        pushNeedle('canvas');
        pushNeedle('画板');
      }
      // Hi0 launches Chromium tabs via --app=http://127.0.0.1:48081/browser/t/<id>,
      // whose Wayland app_id is chrome-127.0.0.1__browser_t_<id>-Default.
      if (
        lowerApp === 'chromium' ||
        lowerApp === 'chromium-browser' ||
        lowerApp === 'chrome' ||
        lowerApp === 'browser' ||
        lowerApp.startsWith('http://') ||
        lowerApp.startsWith('https://') ||
        lowerApp.startsWith('file://')
      ) {
        pushNeedle('chrome-127.0.0.1__browser_');
        pushNeedle('chromium');
        pushNeedle('chrome-');
      }
      if (storeApp) {
        pushNeedle(storeApp.appId);
        pushNeedle(storeApp.title);
        for (const wmId of storeApp.wmAppIds ?? []) pushNeedle(wmId);
        if (storeApp.url) {
          const info = extractUrlHostPath(storeApp.url);
          if (info.host && !info.isLoopback) pushNeedle(info.host);
          if (info.path && info.path !== '/') {
            const seg = info.path.split('/').filter(Boolean).pop();
            if (seg) pushNeedle(seg);
          }
        }
      }
      // Prefer focused matching windows so newly opened dialogs/floating panels (e.g., XML Editor, Find) win over background windows.
      const orderedList = [...list].sort((a, b) => Number(Boolean(b.focused)) - Number(Boolean(a.focused)));
      const matched =
        orderedList.find((w) => needles.some((n) => (w.appId || '').toLowerCase() === n)) ??
        orderedList.find((w) => needles.some((n) => (w.appId || '').toLowerCase().includes(n))) ??
        orderedList.find((w) => needles.some((n) => (w.title || '').toLowerCase().includes(n)));
      if (matched) return matched;
      // Avoid returning an unrelated focused window when a specific app was requested and is not mapped.
      return undefined;
    }
    return shadow.findWindow(query);
  }

  async function resolveCdpTargetId(
    explicitTargetId: string | undefined,
    cdpRoute: CdpRouteResolution,
    ctx: { app?: string; win?: { appId: string; title: string } },
  ): Promise<string | undefined> {
    if (explicitTargetId) return explicitTargetId;
    if (!vm?.cdpTargets) return undefined;
    const shouldResolve =
      Boolean(cdpRoute.isBrowserUrl) ||
      Boolean(cdpRoute.storeApp) ||
      Boolean(ctx.win?.appId?.toLowerCase().startsWith('chrome-')) ||
      Boolean(ctx.win?.title?.trim());
    if (!shouldResolve) return undefined;
    const targets = await vm.cdpTargets(cdpRoute.cdpPort).catch(() => []);
    const picked = selectCdpTargetForApp(targets, {
      app: ctx.app,
      win: ctx.win,
      storeApp: cdpRoute.storeApp,
    });
    return picked?.targetId;
  }

  async function focusWindowForCdpTarget(
    resolvedTargetId: string | undefined,
    cdpPort: number | undefined,
    hint?: { windowId?: string; app?: string; win?: ReturnType<ShadowCompositor['findWindow']> },
  ): Promise<ReturnType<ShadowCompositor['findWindow']>> {
    if (!shadow) return hint?.win;
    await shadow.ensureConnected().catch(() => null);
    const list = shadow.windows();
    if (list.length === 0) return undefined;

    let win: ReturnType<ShadowCompositor['findWindow']>;
    if (hint?.windowId) {
      win = shadow.findWindow({ windowId: hint.windowId });
    }
    if (!win && vm?.cdpTargets) {
      const targets = await vm.cdpTargets(cdpPort).catch(() => []);
      const target = resolvedTargetId
        ? targets.find((t) => t.targetId === resolvedTargetId)
        : selectCdpTargetForApp(targets, {
            app: hint?.app ?? (cdpPort === undefined ? 'chromium' : undefined),
            win: hint?.win,
          });
      if (target) {
        if (target.appId) {
          const wantAppId = target.appId.toLowerCase();
          win = list.find((w) => (w.appId || '').toLowerCase() === wantAppId);
        }
        if (!win && target.tabId) {
          const tabNeedle = `chrome-127.0.0.1__browser_t_${target.tabId.toLowerCase()}`;
          win = list.find((w) => (w.appId || '').toLowerCase().includes(tabNeedle));
        }
        if (!win && target.title) {
          const tTitle = target.title.trim().toLowerCase();
          if (tTitle.length >= 2) {
            win =
              list.find((w) => (w.title || '').trim().toLowerCase() === tTitle) ??
              list.find((w) => (w.title || '').trim().toLowerCase().includes(tTitle));
          }
        }
      }
    }
    if (!win && hint?.win) {
      win = shadow.findWindow({ windowId: hint.win.key }) ?? hint.win;
    }
    if (!win && hint?.app) {
      win = findMatchingWindow({ app: hint.app });
    }
    // When targeting Chromium's default CDP (no explicit non-browser port), never fall back
    // to an unrelated focused native dialog (such as a GTK file chooser) if a Chromium window exists.
    if (!win && cdpPort === undefined) {
      const isChromeWin = (w: { appId?: string }) => {
        const a = (w.appId || '').toLowerCase();
        return a.startsWith('chrome-') || a === 'chromium' || a === 'chromium-browser';
      };
      win = list.find((w) => w.focused && isChromeWin(w)) ?? list.find(isChromeWin);
    }
    if (!win) {
      win = list.find((w) => w.focused) ?? list[0];
    }
    const activeFocusKey =
      typeof shadow.getActiveFocusKey === 'function' ? shadow.getActiveFocusKey() : win?.key;
    if (win && (!win.focused || (activeFocusKey !== null && activeFocusKey !== win.key))) {
      const focused =
        typeof shadow.windowAction === 'function'
          ? await shadow.windowAction({ windowId: win.key }, 'focus').catch(() => null)
          : null;
      win = shadow.findWindow({ windowId: win.key }) ?? focused ?? win;
    }
    return win;
  }

  async function focusWindowForCompositorPointer(
    hint: { windowId?: string; app?: string; existingWinKey?: string },
    refPoint?: { x: number; y: number },
    isWindowRelative = false,
  ): Promise<{ win?: ReturnType<ShadowCompositor['findWindow']>; dx: number; dy: number }> {
    if (!shadow) return { dx: 0, dy: 0 };
    await shadow.ensureConnected().catch(() => null);
    let win = hint.existingWinKey
      ? shadow.findWindow({ windowId: hint.existingWinKey })
      : hint.windowId || hint.app
        ? findMatchingWindow({ windowId: hint.windowId, app: hint.app })
        : undefined;
    if (!win && refPoint && !isWindowRelative) {
      const list = shadow.windows().filter((w) => !w.minimized && !w.hidden);
      const contains = (w: { x: number; y: number; width: number; height: number }) =>
        refPoint.x >= w.x &&
        refPoint.x <= w.x + w.width &&
        refPoint.y >= w.y &&
        refPoint.y <= w.y + w.height;
      const focusedWin = list.find((w) => w.focused);
      if (focusedWin && contains(focusedWin)) {
        win = focusedWin;
      } else {
        win = [...list].sort((a, b) => b.z - a.z).find(contains) ?? focusedWin ?? list[0];
      }
    }
    if (!win) {
      win = shadow.windows().find((w) => w.focused);
      return { win, dx: 0, dy: 0 };
    }
    const activeFocusKey =
      typeof shadow.getActiveFocusKey === 'function' ? shadow.getActiveFocusKey() : win.key;
    if (win.focused && (activeFocusKey === null || activeFocusKey === win.key)) {
      return { win, dx: 0, dy: 0 };
    }
    const oldX = win.x;
    const oldY = win.y;
    const oldW = win.width;
    const oldH = win.height;
    const pointInsideOld =
      !isWindowRelative &&
      refPoint !== undefined &&
      refPoint.x >= oldX &&
      refPoint.x <= oldX + oldW &&
      refPoint.y >= oldY &&
      refPoint.y <= oldY + oldH;
    const focused =
      typeof shadow.windowAction === 'function'
        ? await shadow.windowAction({ windowId: win.key }, 'focus').catch(() => null)
        : null;
    const nextWin = shadow.findWindow({ windowId: win.key }) ?? focused ?? win;
    const dx = pointInsideOld ? nextWin.x - oldX : 0;
    const dy = pointInsideOld ? nextWin.y - oldY : 0;
    return { win: nextWin, dx, dy };
  }

  async function resolveWorkspaceRoot(): Promise<string> {
    if (options.workspaceDir) return options.workspaceDir;
    if (vm) {
      const st = await vm.status();
      if (st.workspaceDir) return st.workspaceDir;
    }
    throw new Error('Workspace directory not configured');
  }

  async function saveOutPng(png: Buffer, saveAs: string): Promise<string> {
    const wsRoot = await resolveWorkspaceRoot();
    const raw = saveAs.trim();
    const isAbsoluteWorkspace = raw === '/workspace' || raw.startsWith('/workspace/');
    const baseDir = isAbsoluteWorkspace ? wsRoot : join(wsRoot, 'out');
    const rel = isAbsoluteWorkspace ? raw.replace(/^\/workspace\/?/, '') : raw.replace(/^\/+/, '');
    if (!rel) {
      throw new Error('saveAs must include a filename');
    }
    const targetPath = resolveSafeWorkspacePath(baseDir, rel);
    mkdirSync(dirname(targetPath), { recursive: true });
    writeFileSync(targetPath, png);
    return isAbsoluteWorkspace ? `/workspace/${rel}` : `/workspace/out/${rel}`;
  }

  async function dispatchCdpKey(
    keyName: string,
    targetId?: string,
    cdpPort?: number,
  ): Promise<void> {
    const info = parseCdpKeyCombo(keyName);
    const modField = info.modifiers > 0 ? { modifiers: info.modifiers } : {};
    await cdpBatchOrSequential(
      [
        {
          method: 'Input.dispatchKeyEvent',
          params: {
            type: 'keyDown',
            key: info.key,
            code: info.code,
            windowsVirtualKeyCode: info.keyCode,
            nativeVirtualKeyCode: info.keyCode,
            ...modField,
            ...(!info.modifiers && (info.key === '\r' || info.key === 'Enter') ? { text: '\r' } : {}),
          },
        },
        {
          method: 'Input.dispatchKeyEvent',
          params: {
            type: 'keyUp',
            key: info.key,
            code: info.code,
            windowsVirtualKeyCode: info.keyCode,
            nativeVirtualKeyCode: info.keyCode,
            ...modField,
          },
        },
      ],
      targetId,
      cdpPort,
    );
  }

  async function dispatchCdpClick(
    x: number,
    y: number,
    button: 'left' | 'right' | 'middle' = 'left',
    clickCount = 1,
    targetId?: string,
    cdpPort?: number,
  ): Promise<void> {
    await cdpBatchOrSequential(
      [
        { method: 'Input.dispatchMouseEvent', params: { type: 'mouseMoved', x, y, button: 'none' } },
        { method: 'Input.dispatchMouseEvent', params: { type: 'mousePressed', x, y, button, clickCount } },
        { method: 'Input.dispatchMouseEvent', params: { type: 'mouseReleased', x, y, button, clickCount } },
      ],
      targetId,
      cdpPort,
    );
  }

  async function resolveWindowOriginForCoords(
    coordinateSpace: unknown,
    hint: { windowId?: string; app?: string },
  ): Promise<{ win?: ReturnType<ShadowCompositor['findWindow']>; error?: string }> {
    if (coordinateSpace !== 'window') return {};
    if (!shadow) {
      return { error: 'Shadow compositor is unavailable for coordinateSpace="window".' };
    }
    await shadow.ensureConnected().catch(() => null);
    let win =
      hint.windowId || hint.app
        ? findMatchingWindow({ windowId: hint.windowId, app: hint.app })
        : shadow.windows().find((w) => w.focused) ?? shadow.windows()[0];
    if (!win) {
      return { error: `Window not found for coordinateSpace="window" (${hint.windowId ?? hint.app ?? 'active'})` };
    }
    if ((hint.windowId || hint.app) && !win.focused) {
      await shadow.windowAction({ windowId: win.key }, 'focus').catch(() => null);
      win = shadow.findWindow({ windowId: win.key }) ?? win;
    }
    return { win };
  }

  function parseRegionInput(raw: unknown): CropRegion | undefined {
    if (Array.isArray(raw) && raw.length === 4) {
      const nums = raw.map((v) => Number(v));
      if (nums.every((n) => Number.isFinite(n)) && nums[2] > 0 && nums[3] > 0) {
        return { x: nums[0], y: nums[1], width: nums[2], height: nums[3] };
      }
      return undefined;
    }
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      const r = raw as Record<string, unknown>;
      const x = Number(r.x);
      const y = Number(r.y);
      const width = Number(r.width ?? r.w);
      const height = Number(r.height ?? r.h);
      if ([x, y, width, height].every((n) => Number.isFinite(n)) && width > 0 && height > 0) {
        return { x, y, width, height };
      }
    }
    return undefined;
  }

  async function captureShadowImage(
    winRef?: string,
    opts?: {
      format?: 'jpeg' | 'png';
      quality?: number;
      region?: CropRegion;
    },
  ): Promise<{
    data: Buffer;
    mimeType: 'image/jpeg' | 'image/png';
    width: number;
    height: number;
    fullWidth: number;
    fullHeight: number;
    croppedRegion?: CropRegion;
  }> {
    if (!shadow) {
      throw new Error('Shadow compositor is unavailable');
    }
    const shadowWithEncoded = shadow as ShadowCompositor & {
      screenshotEncoded?: ShadowCompositor['screenshotEncoded'];
    };
    if (typeof shadowWithEncoded.screenshotEncoded === 'function') {
      return await shadowWithEncoded.screenshotEncoded(winRef, {
        format: opts?.format ?? 'jpeg',
        quality: opts?.quality,
        region: opts?.region,
      });
    }
    const { png, width, height } = await shadow.screenshotPng(winRef);
    return {
      data: png,
      mimeType: 'image/png',
      width,
      height,
      fullWidth: width,
      fullHeight: height,
    };
  }

  async function waitForWindowDelta(
    before: ReturnType<ShadowCompositor['windows']>,
    maxMs = 150,
  ): Promise<{
    opened?: Array<{
      windowId: string;
      appId: string;
      title: string;
      bounds: { x: number; y: number; width: number; height: number };
    }>;
    closed?: string[];
    focusedWindowId?: string | null;
  } | undefined> {
    if (!shadow) return undefined;
    const beforeKeys = new Set(before.map((w) => w.key));
    const beforeFocused = before.find((w) => w.focused)?.key ?? null;
    const hasChanged = (list: ReturnType<ShadowCompositor['windows']>) =>
      list.some((w) => !beforeKeys.has(w.key)) ||
      before.some((w) => !list.some((a) => a.key === w.key)) ||
      (list.find((w) => w.focused)?.key ?? null) !== beforeFocused;

    let windowsAfter = shadow.windows();
    if (!hasChanged(windowsAfter)) {
      const shadowWithWait = shadow as ShadowCompositor & {
        waitForWindowChange?: ShadowCompositor['waitForWindowChange'];
      };
      if (typeof shadowWithWait.waitForWindowChange === 'function') {
        await shadowWithWait.waitForWindowChange(maxMs);
        windowsAfter = shadow.windows();
      } else {
        const deadline = Date.now() + maxMs;
        while (Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, 45));
          windowsAfter = shadow.windows();
          if (hasChanged(windowsAfter)) break;
        }
      }
    }
    const afterKeys = new Set(windowsAfter.map((w) => w.key));
    const opened = windowsAfter
      .filter((w) => !beforeKeys.has(w.key))
      .map((w) => ({
        windowId: w.key,
        appId: w.appId,
        title: w.title,
        bounds: { x: w.x, y: w.y, width: w.width, height: w.height },
      }));
    const closed = before.filter((w) => !afterKeys.has(w.key)).map((w) => w.key);
    const afterFocused = windowsAfter.find((w) => w.focused)?.key ?? null;
    if (opened.length > 0 || closed.length > 0 || afterFocused !== beforeFocused) {
      return {
        ...(opened.length > 0 ? { opened } : {}),
        ...(closed.length > 0 ? { closed } : {}),
        ...(afterFocused !== beforeFocused ? { focusedWindowId: afterFocused } : {}),
      };
    }
    return undefined;
  }

  async function attachPostActionScreenshot(
    res: ToolResponse<unknown>,
    rawMode: unknown,
    hint: { windowId?: string; app?: string },
  ): Promise<ToolResponse<unknown>> {
    if (!res.ok || !shadow || !res.data || typeof res.data !== 'object') return res;
    const mode =
      rawMode === true
        ? hint.windowId || hint.app
          ? 'window'
          : 'desktop'
        : rawMode === 'desktop' || rawMode === 'window'
          ? rawMode
          : null;
    if (!mode) return res;
    try {
      const shadowWithSettle = shadow as ShadowCompositor & {
        waitForFrameSettle?: ShadowCompositor['waitForFrameSettle'];
      };
      if (typeof shadowWithSettle.waitForFrameSettle === 'function') {
        await shadowWithSettle.waitForFrameSettle(220, 35);
      } else {
        await new Promise((r) => setTimeout(r, 120));
      }
      await shadow.ensureConnected().catch(() => null);
      let winRef: string | undefined;
      let winBounds: { x: number; y: number; width: number; height: number } | undefined;
      let actualScope: 'desktop' | 'window' = mode;
      if (mode === 'window') {
        const win =
          hint.windowId || hint.app
            ? findMatchingWindow(hint)
            : shadow.windows().find((w) => w.focused);
        if (win) {
          winRef = win.key;
          winBounds = { x: win.x, y: win.y, width: win.width, height: win.height };
        } else {
          actualScope = 'desktop';
        }
      }
      const maskRects = collectShadowSensitiveRects(actualScope, winRef, winBounds);
      let shotData: Buffer;
      let shotMime: 'image/jpeg' | 'image/png';
      let shotWidth: number;
      let shotHeight: number;
      let redactedCount = 0;
      if (maskRects.length > 0) {
        const raw = await shadow.screenshotPng(winRef);
        const redacted = redactPngRegions(raw.png, maskRects);
        shotData = redacted.png;
        shotMime = 'image/png';
        shotWidth = raw.width;
        shotHeight = raw.height;
        redactedCount = redacted.redactedCount;
      } else {
        const shot = await captureShadowImage(winRef, { format: 'jpeg', quality: 82 });
        shotData = shot.data;
        shotMime = shot.mimeType;
        shotWidth = shot.width;
        shotHeight = shot.height;
      }
      return {
        ...res,
        data: {
          ...(res.data as Record<string, unknown>),
          mimeType: shotMime,
          dataBase64: shotData.toString('base64'),
          screenshotScope: actualScope,
          screenshotWidth: shotWidth,
          screenshotHeight: shotHeight,
          ...(redactedCount > 0 ? { redactedRegions: redactedCount } : {}),
          ...(winRef ? { screenshotWindowId: winRef } : {}),
          ...(winBounds ? { screenshotBounds: winBounds } : {}),
          ...(actualScope === 'window' && winRef
            ? {
                coordinateHint: `Coordinates measured on this window image are window-relative; pass coordinateSpace="window" with windowId="${winRef}" in ui_pointer/ui_act, or add screenshotBounds.x/y for desktop coordinates.`,
              }
            : {}),
        },
      };
    } catch {
      return res;
    }
  }

  async function attachPostActionObserve(
    res: ToolResponse<unknown>,
    hint: { windowId?: string; app?: string; targetId?: string; cdpPort?: number },
    hooks?: {
      onShellChunk?: (stream: 'stdout' | 'stderr', chunk: string) => void;
      onHighlight?: (highlight: RuntimeHighlightPayload) => void;
      userId?: string;
    },
  ): Promise<ToolResponse<unknown>> {
    if (!res.ok || !res.data || typeof res.data !== 'object') return res;
    try {
      const obs = await executeToolInner(
        'ui_observe',
        {
          ...(hint.windowId ? { windowId: hint.windowId } : {}),
          ...(hint.app ? { app: hint.app } : {}),
          ...(hint.targetId ? { targetId: hint.targetId } : {}),
          ...(hint.cdpPort !== undefined ? { cdpPort: hint.cdpPort } : {}),
          maxNodes: 35,
          includeOffscreen: false,
        },
        hooks,
      );
      if (!obs.ok || !obs.data || typeof obs.data !== 'object') return res;
      const obsData = obs.data as Record<string, unknown>;
      return {
        ...res,
        data: {
          ...(res.data as Record<string, unknown>),
          autoObserve: {
            channel: obsData.channel,
            snapshotId: obsData.snapshotId,
            windowId: obsData.windowId ?? null,
            title: obsData.windowTitle ?? obsData.title ?? '',
            totalNodes: obsData.totalNodes ?? 0,
            nodes: obsData.nodes ?? [],
          },
        },
      };
    } catch {
      return res;
    }
  }

  async function executeTool(
    tool: McpToolName,
    input: Record<string, unknown> = {},
    hooks?: {
      onShellChunk?: (stream: 'stdout' | 'stderr', chunk: string) => void;
      shellSignal?: AbortSignal;
      onShellBackgroundStart?: (info: {
        jobId: string;
        command: string;
        cwd: string;
        logPath: string | null;
        controller: AbortController;
      }) => void;
      onShellBackgroundChunk?: (jobId: string, stream: 'stdout' | 'stderr', chunk: string) => void;
      onShellBackgroundDone?: (
        jobId: string,
        info: {
          status: 'completed' | 'failed' | 'cancelled';
          exitCode: number | null;
          outputFallback?: string;
        },
      ) => void;
      onHighlight?: (highlight: RuntimeHighlightPayload) => void;
      userId?: string;
      sessionId?: string;
    },
  ): Promise<ToolResponse<unknown>> {
    let res = await executeToolInner(tool, input, hooks);

    // Auto-Observe Delta: when ui_act opens a new dialog/window (or includeObserve=true),
    // attach compact semantic nodes in the same turn to eliminate a follow-up ui_observe round-trip.
    if (res.ok && res.data && typeof res.data === 'object' && input.includeObserve !== false) {
      const dataObj = res.data as Record<string, unknown>;
      const winDelta =
        dataObj.windowDelta && typeof dataObj.windowDelta === 'object'
          ? (dataObj.windowDelta as { opened?: Array<{ windowId?: string; appId?: string }> })
          : undefined;
      const firstOpened = Array.isArray(winDelta?.opened) ? winDelta.opened[0] : undefined;
      const launchedWin =
        tool === 'app_launch' && dataObj.window && typeof dataObj.window === 'object'
          ? (dataObj.window as { windowId?: string; appId?: string })
          : undefined;
      const shouldAutoObserve =
        (tool === 'ui_act' && (Boolean(firstOpened) || input.includeObserve === true)) ||
        (tool === 'app_launch' && input.includeObserve === true);

      if (shouldAutoObserve) {
        res = await attachPostActionObserve(
          res,
          {
            windowId:
              firstOpened?.windowId ??
              launchedWin?.windowId ??
              (typeof input.windowId === 'string' ? input.windowId : undefined),
            app:
              firstOpened?.appId ??
              launchedWin?.appId ??
              (typeof input.app === 'string' ? input.app : undefined),
            targetId: typeof input.targetId === 'string' ? input.targetId : undefined,
            cdpPort: parseValidCdpPort(input.cdpPort),
          },
          hooks,
        );
      }
    }

    if (
      res.ok &&
      (tool === 'ui_act' ||
        tool === 'ui_pointer' ||
        tool === 'ui_type' ||
        tool === 'app_launch' ||
        tool === 'app_window') &&
      input.includeScreenshot !== undefined &&
      input.includeScreenshot !== false &&
      input.includeScreenshot !== 'none'
    ) {
      const dataObj =
        res.data && typeof res.data === 'object' ? (res.data as Record<string, unknown>) : null;
      const launchedWinId =
        dataObj?.window && typeof dataObj.window === 'object'
          ? (dataObj.window as { windowId?: string }).windowId
          : typeof dataObj?.windowId === 'string'
            ? dataObj.windowId
            : undefined;
      res = await attachPostActionScreenshot(res, input.includeScreenshot, {
        windowId:
          launchedWinId ?? (typeof input.windowId === 'string' ? input.windowId : undefined),
        app: typeof input.app === 'string' ? input.app : undefined,
      });
    }
    return res;
  }

  async function executeToolInner(
    tool: McpToolName,
    input: Record<string, unknown> = {},
    hooks?: {
      onShellChunk?: (stream: 'stdout' | 'stderr', chunk: string) => void;
      shellSignal?: AbortSignal;
      onShellBackgroundStart?: (info: {
        jobId: string;
        command: string;
        cwd: string;
        logPath: string | null;
        controller: AbortController;
      }) => void;
      onShellBackgroundChunk?: (jobId: string, stream: 'stdout' | 'stderr', chunk: string) => void;
      onShellBackgroundDone?: (
        jobId: string,
        info: {
          status: 'completed' | 'failed' | 'cancelled';
          exitCode: number | null;
          outputFallback?: string;
        },
      ) => void;
      onHighlight?: (highlight: RuntimeHighlightPayload) => void;
      userId?: string;
      sessionId?: string;
    },
  ): Promise<ToolResponse<unknown>> {
    const ref = typeof input.ref === 'string' ? input.ref : undefined;

    if (tool === 'human_takeover') {
      const snap = arbiter.getSnapshot();
      const rawAction = typeof input.action === 'string' ? input.action.trim().toLowerCase() : 'request';
      const action: 'request' | 'wait' = rawAction === 'wait' ? 'wait' : 'request';
      const parsedKind = TakeoverKindSchema.safeParse(input.kind ?? 'review');
      if (!parsedKind.success) {
        return makeFail(
          'ACTION_BLOCKED',
          'Invalid takeover kind; expected login, 2fa, captcha, or review.',
        );
      }
      const reason =
        typeof input.reason === 'string' && input.reason.trim()
          ? input.reason.trim()
          : 'Human takeover requested';
      const windowId =
        typeof input.windowId === 'string' && input.windowId.trim()
          ? input.windowId.trim()
          : 'chromium';
      const shouldWait = Boolean(options.waitForHandback) && input.waitForHandback !== false;
      const rawTimeoutSec =
        typeof input.timeoutSeconds === 'number' && Number.isFinite(input.timeoutSeconds)
          ? input.timeoutSeconds
          : 45;
      const timeoutMs = Math.max(50, Math.min(120_000, Math.round(rawTimeoutSec * 1000)));

      if (action === 'wait') {
        if (snap.state === 'AGENT_CONTROL') {
          return makeOk({
            state: 'AGENT_CONTROL',
            status: 'handed_back',
            epoch: snap.epoch,
            elapsedMs: 0,
            clipboardCleared: true,
            windowId,
            kind: parsedKind.data,
            reason,
            nextAction:
              'Human already handed control back. Call ui_observe first because the page changed and the session epoch incremented.',
          });
        }
        if (snap.state !== 'AWAITING_HUMAN') {
          return makeFail('HUMAN_IN_CONTROL', `Cannot wait for handback from state ${snap.state}.`);
        }
      } else {
        if (snap.state === 'AGENT_CONTROL') {
          arbiter.requestHumanTakeover({ windowId, kind: parsedKind.data, reason });
          shadow?.disconnect();
          options.onTakeoverRequested?.({ windowId, kind: parsedKind.data, reason });
        } else if (snap.state === 'AWAITING_HUMAN' && shouldWait) {
          // Agent re-called human_takeover while already waiting for human: seamlessly keep waiting.
        } else {
          return makeFail('HUMAN_IN_CONTROL', `Cannot request takeover from state ${snap.state}.`);
        }
      }

      if (!shouldWait || !options.waitForHandback) {
        return makeOk({
          state: 'AWAITING_HUMAN',
          status: 'awaiting_human',
          windowId,
          kind: parsedKind.data,
          reason,
        });
      }

      const waitRes = await options.waitForHandback({ timeoutMs, reason });
      if (waitRes.handedBack) {
        return makeOk({
          state: waitRes.state,
          status: 'handed_back',
          epoch: waitRes.epoch,
          elapsedMs: waitRes.elapsedMs,
          clipboardCleared: waitRes.clipboardCleared,
          ...(waitRes.note ? { note: waitRes.note } : {}),
          windowId,
          kind: parsedKind.data,
          reason,
          nextAction:
            'Human completed the action and handed control back. Call ui_observe first because the page changed and the session epoch incremented.',
        });
      }
      if (waitRes.cancelled) {
        return makeFail(
          'HUMAN_IN_CONTROL',
          'Human kept manual control or paused the desktop instead of handing back.',
        );
      }
      return makeOk({
        state: 'AWAITING_HUMAN',
        status: 'still_waiting',
        elapsedMs: waitRes.elapsedMs,
        windowId,
        kind: parsedKind.data,
        reason,
        nextAction:
          'Human is still completing the takeover in Hi0. Call human_takeover({ action: "wait", reason }) to continue waiting.',
      });
    }

    const blocked = arbiter.guardMcpTool(tool, { ref });
    if (blocked) {
      return blocked;
    }

    try {
      if (tool === 'app_list') {
        if (!vm) return makeFail('INTERNAL_ERROR', 'VM controller not configured');
        const [st, targets, atspiApps, devPorts] = await Promise.all([
          vm.status(),
          vm.cdpTargets ? vm.cdpTargets().catch(() => []) : Promise.resolve([]),
          getCachedAtspiApps(),
          options.listDevPorts ? options.listDevPorts().catch(() => []) : Promise.resolve([]),
        ]);
        if (shadow) {
          await shadow.ensureConnected().catch(() => null);
        }
        const liveWindows = shadow?.windows() ?? [];
        const hasCdpTargets = targets.length > 0;
        const atspiNames = new Set(atspiApps.map((a) => a.name.toLowerCase()));

        // Probe active multi-port Electron CDP endpoints referenced by currently open windows
        const activePorts = new Set<number>();
        for (const w of liveWindows) {
          const route = resolveCdpRoute(undefined, w);
          if (route.useCdp && route.cdpPort !== undefined) {
            activePorts.add(route.cdpPort);
          }
        }
        const portTargetsMap = new Map<number, CdpTarget[]>();
        if (activePorts.size > 0 && vm.cdpTargets) {
          await Promise.all(
            Array.from(activePorts).map(async (p) => {
              const list = await vm.cdpTargets!(p).catch(() => []);
              portTargetsMap.set(p, list);
            }),
          );
        }

        const windows = liveWindows.map((w) => {
          const route = resolveCdpRoute(undefined, w);
          const channels: Array<'cdp' | 'atspi' | 'compositor'> = [];
          if (route.useCdp) {
            const portHasTargets =
              route.cdpPort !== undefined
                ? (portTargetsMap.get(route.cdpPort)?.length ?? 0) > 0
                : hasCdpTargets;
            if (portHasTargets) {
              channels.push('cdp');
            }
          }
          const appIdLower = (w.appId || '').toLowerCase();
          const hasAtspi =
            atspiApps.length > 0 &&
            (atspiNames.has(appIdLower) ||
              Array.from(atspiNames).some(
                (n) => (appIdLower && n.includes(appIdLower)) || (n && appIdLower.includes(n)),
              ) ||
              !route.useCdp);
          if (hasAtspi) {
            channels.push('atspi');
          }
          channels.push('compositor');
          const vis = computeWindowVisibility(w);
          return {
            windowId: w.key,
            connId: w.conn,
            surfaceId: w.surface,
            appId: w.appId,
            title: w.title,
            x: w.x,
            y: w.y,
            width: w.width,
            height: w.height,
            z: w.z,
            focused: w.focused,
            maximized: w.maximized,
            minimized: w.minimized,
            offscreen: vis.offscreen,
            partiallyOffscreen: vis.partiallyOffscreen,
            ...(route.cdpPort !== undefined ? { cdpPort: route.cdpPort } : {}),
            channels,
          };
        });
        const hasChromiumWindow = liveWindows.some((w) => {
          const r = resolveCdpRoute(undefined, w);
          return r.useCdp && r.cdpPort === undefined;
        });
        const reconciledApps = st.apps.map((a) => {
          if (a.id === 'chromium' && a.running && shadow && !hasChromiumWindow && !hasCdpTargets) {
            return { ...a, running: false, pid: null };
          }
          return a;
        });
        const controlSnap = arbiter.getSnapshot();
        const controlCtx = describeControlContext(controlSnap);
        const dockerRelayStatus = options.getDockerRelayStatus?.();
        const harnessRoots = options.getHarnessRoots?.(hooks?.sessionId) ?? [];
        return makeOk({
          vmRunning: st.vmRunning,
          waylandReady: st.waylandReady,
          control: {
            state: controlSnap.state,
            locked: controlSnap.locked,
            idle: controlSnap.state === 'HUMAN_TAKEOVER' && !controlSnap.locked,
            canDriveGui: controlCtx.canDriveGui,
            ...(controlCtx.note ? { note: controlCtx.note } : {}),
            epoch: controlSnap.epoch,
            reason: controlSnap.takeover?.reason ?? null,
            windowId: controlSnap.takeover?.windowId ?? null,
            kind: controlSnap.takeover?.kind ?? null,
          },
          ...(st.resources ? { resources: st.resources } : {}),
          ...(harnessRoots.length > 0
            ? {
                harnessRoots: harnessRoots.map((r) => ({
                  name: r.name,
                  mountName: r.mountName,
                  containerPath: r.containerPath,
                  readOnly: r.readOnly,
                })),
              }
            : {}),
          ...(devPorts.length > 0
            ? {
                devPorts: devPorts.map((p) => ({
                  port: p.port,
                  process: p.process,
                  name: p.alias || p.suggestedName,
                  url: p.url,
                  ...(p.hostForwardPort ? { hostForwardUrl: `http://127.0.0.1:${p.hostForwardPort}` } : {}),
                })),
              }
            : {}),
          ...(dockerRelayStatus?.enabled
            ? {
                dockerRelay: {
                  active: dockerRelayStatus.active,
                  guestSocketPath: dockerRelayStatus.guestSocketPath,
                },
              }
            : {}),
          apps: reconciledApps,
          windows,
          cdpTargets: targets,
          atspiApps,
        });
      }

      if (tool === 'app_launch') {
        if (!vm) return makeFail('INTERNAL_ERROR', 'VM controller not configured');
        invalidateAtspiAppsCache();
        const app = String(input.app ?? '').trim();
        if (!app) {
          return makeFail('ACTION_BLOCKED', 'app id is required');
        }
        const args = Array.isArray(input.args) ? input.args.map(String) : undefined;
        const installIfMissing = Boolean(input.installIfMissing);
        const st =
          installIfMissing || shadow ? await vm.status().catch(() => null) : null;
        const appInfo = st?.apps.find((a) => a.id === app);
        if (installIfMissing && !isDirectLaunchTarget(app) && (!appInfo || !appInfo.installed)) {
          const installed = await vm.installApp(app);
          if (!installed.ok) {
            return makeFail('ACTION_BLOCKED', installed.error ?? `Failed to install ${app}`);
          }
        }
        const beforeKeys = shadow
          ? new Set(shadow.windows().map((w) => w.key))
          : undefined;
        options.onAgentAppLaunch?.(app, hooks?.userId);
        const res = await vm.launchApp(app, args);
        if (!res.ok) {
          if (res.code === 'WAYLAND_INCOMPATIBLE') {
            return makeFail(
              'ACTION_BLOCKED',
              res.error ?? `App "${app}" is incompatible with Hi0 pure Wayland (no XWayland).`,
              'safe',
              'not_delivered',
              {
                hint: res.suggestion ?? res.reason,
                details: {
                  reasonCode: 'WAYLAND_INCOMPATIBLE',
                  app: res.app ?? app,
                  ...(res.reason ? { reason: res.reason } : {}),
                  ...(res.suggestion ? { suggestion: res.suggestion } : {}),
                  ...(res.logSnippet ? { logSnippet: res.logSnippet } : {}),
                },
              },
            );
          }
          return makeFail('ACTION_BLOCKED', res.error ?? `Failed to launch ${app}`);
        }
        let windowInfo: Record<string, unknown> | undefined;
        if (shadow) {
          const resTabId =
            typeof (res as { tabId?: unknown }).tabId === 'string'
              ? (res as { tabId: string }).tabId
              : undefined;
          const resApp = typeof res.app === 'string' ? res.app : undefined;
          const win = await waitForLaunchedWindow(shadow, app, appInfo, 3500, {
            beforeKeys,
            args,
            tabId: resTabId,
            resolvedApp: resApp,
          }).catch(() => undefined);
          if (win) {
            const reqLayout =
              input.layout === 'maximize' ||
              input.layout === 'left' ||
              input.layout === 'right' ||
              input.layout === 'center'
                ? input.layout
                : undefined;
            const reqBounds =
              input.bounds && typeof input.bounds === 'object' && !Array.isArray(input.bounds)
                ? (input.bounds as { x?: unknown; y?: unknown; width?: unknown; height?: unknown })
                : undefined;
            if (reqLayout || reqBounds) {
              await shadow
                .windowAction({ windowId: win.key }, 'bounds', {
                  ...(reqLayout ? { layout: reqLayout } : {}),
                  ...(typeof reqBounds?.x === 'number' ? { x: reqBounds.x } : {}),
                  ...(typeof reqBounds?.y === 'number' ? { y: reqBounds.y } : {}),
                  ...(typeof reqBounds?.width === 'number' ? { width: reqBounds.width } : {}),
                  ...(typeof reqBounds?.height === 'number' ? { height: reqBounds.height } : {}),
                })
                .catch(() => null);
            } else {
              await shadow.windowAction({ windowId: win.key }, 'focus').catch(() => {
                shadow.arrangeStrip(win.key);
              });
            }
            const settledWin = shadow.findWindow({ windowId: win.key }) ?? win;
            windowInfo = {
              windowId: settledWin.key,
              title: settledWin.title,
              appId: settledWin.appId,
              x: settledWin.x,
              y: settledWin.y,
              width: settledWin.width,
              height: settledWin.height,
            };
          } else if (vm.getLaunchIssues) {
            const issues = await vm.getLaunchIssues(res.app ?? app).catch(() => []);
            const incompat = issues.find((i) => i.code === 'WAYLAND_INCOMPATIBLE');
            if (incompat) {
              return makeFail(
                'ACTION_BLOCKED',
                incompat.error ?? incompat.message ?? `App "${app}" exited because it requires X11 (Hi0 is pure Wayland, no XWayland).`,
                'safe',
                'not_delivered',
                {
                  hint: incompat.suggestion ?? incompat.reason,
                  details: {
                    reasonCode: 'WAYLAND_INCOMPATIBLE',
                    app: incompat.app ?? app,
                    ...(incompat.reason ? { reason: incompat.reason } : {}),
                    ...(incompat.suggestion ? { suggestion: incompat.suggestion } : {}),
                    ...(incompat.logSnippet ? { logSnippet: incompat.logSnippet } : {}),
                  },
                },
              );
            }
          }
        }
        return makeOk(
          { ...res, ...(windowInfo ? { window: windowInfo } : {}) },
          { settled: true, ...(windowInfo ? { focusedWindowId: String(windowInfo.windowId) } : {}) },
        );
      }

      if (tool === 'app_window') {
        const action = String(input.action ?? 'list');
        const windowId = typeof input.windowId === 'string' ? input.windowId : undefined;
        let targetId = typeof input.targetId === 'string' ? input.targetId : undefined;
        const app = typeof input.app === 'string' ? input.app : undefined;
        const parsedPort = parseOptionalCdpPortInput(input.cdpPort);
        if (parsedPort.error) return makeFail('ACTION_BLOCKED', parsedPort.error);
        const reqCdpPort = parsedPort.port;

        if (action === 'list') {
          if (shadow) await shadow.ensureConnected().catch(() => null);
          const windows = (shadow?.windows() ?? []).map((w) => {
            const vis = computeWindowVisibility(w);
            return {
              windowId: w.key,
              appId: w.appId,
              title: w.title,
              x: w.x,
              y: w.y,
              width: w.width,
              height: w.height,
              z: w.z,
              focused: w.focused,
              maximized: w.maximized,
              minimized: w.minimized,
              offscreen: vis.offscreen,
              partiallyOffscreen: vis.partiallyOffscreen,
            };
          });
          const targets = vm?.cdpTargets ? await vm.cdpTargets(reqCdpPort).catch(() => []) : [];
          const windowsText = formatCompactWindows(windows).text;
          return makeOk({ windows, windowsText, targets });
        }

        if (action === 'navigate') {
          const url = typeof input.url === 'string' ? input.url.trim() : '';
          if (!isAllowedNavigationUrl(url)) {
            return makeFail('ACTION_BLOCKED', 'URL must use http://, https://, about:, or file:///workspace/...');
          }
          if (shadow && (windowId || app)) {
            await shadow.ensureConnected().catch(() => null);
          }
          const matchedWin = windowId || app ? findMatchingWindow({ windowId, app }) : undefined;
          const cdpRoute = resolveCdpRoute(app, matchedWin, reqCdpPort);
          const effectivePort = reqCdpPort ?? cdpRoute.cdpPort;
          targetId = await resolveCdpTargetId(targetId, cdpRoute, { app, win: matchedWin });
          await focusWindowForCdpTarget(targetId, effectivePort, { windowId, app, win: matchedWin });
          const cdp = await requireCdp();
          const nav = await cdp<{ errorText?: string }>(
            'Page.navigate',
            { url },
            targetId,
            effectivePort,
          );
          if (!nav.ok || nav.result?.errorText) {
            return makeFail(
              'ACTION_BLOCKED',
              nav.error ?? nav.result?.errorText ?? 'Navigation failed',
              'reobserve_first',
              'dispatched',
            );
          }
          invalidateCdpSnapshots(nav.targetId ?? targetId, effectivePort);
          const summary = await waitCdpNavigateSummary(
            nav.targetId ?? targetId,
            effectivePort,
            250,
          );
          return makeOk(
            {
              targetId: summary.targetId,
              ...(effectivePort !== undefined ? { cdpPort: effectivePort } : {}),
              url: summary.value.url,
              title: summary.value.title,
            },
            { settled: true, urlChanged: summary.value.url, titleChanged: summary.value.title },
          );
        }

        if (action === 'close' && targetId) {
          invalidateAtspiAppsCache();
          const cdp = await requireCdp();
          const cdpRoute = resolveCdpRoute(app, undefined, reqCdpPort);
          const effectivePort = reqCdpPort ?? cdpRoute.cdpPort;
          const res = await cdp('Target.closeTarget', { targetId }, undefined, effectivePort);
          if (!res.ok) return makeFail('WINDOW_NOT_FOUND', res.error ?? 'Close failed');
          invalidateCdpSnapshots(targetId, effectivePort);
          return makeOk({ closed: true, targetId });
        }

        if (
          shadow &&
          (action === 'focus' ||
            action === 'move' ||
            action === 'resize' ||
            action === 'maximize' ||
            action === 'minimize' ||
            action === 'restore' ||
            action === 'close' ||
            action === 'bounds')
        ) {
          await shadow.ensureConnected();
          if (action === 'close') invalidateAtspiAppsCache();
          const reqLayout =
            input.layout === 'maximize' ||
            input.layout === 'left' ||
            input.layout === 'right' ||
            input.layout === 'center'
              ? input.layout
              : undefined;
          const hasExplicitBoundsWrite =
            Boolean(reqLayout) ||
            typeof input.x === 'number' ||
            typeof input.y === 'number' ||
            typeof input.width === 'number' ||
            typeof input.height === 'number';
          if (action === 'bounds' && !hasExplicitBoundsWrite) {
            const win = findMatchingWindow({ windowId, app }) ?? shadow.findWindow({ windowId, app });
            if (!win) return makeFail('WINDOW_NOT_FOUND', 'Window not found');
            return makeOk({
              windowId: win.key,
              appId: win.appId,
              title: win.title,
              x: win.x,
              y: win.y,
              width: win.width,
              height: win.height,
              focused: win.focused,
            });
          }
          const resolvedActionWin =
            windowId || app ? findMatchingWindow({ windowId, app }) : undefined;
          const updated = await shadow.windowAction(
            { windowId: resolvedActionWin?.key ?? windowId, app },
            action,
            {
              x: typeof input.x === 'number' ? input.x : undefined,
              y: typeof input.y === 'number' ? input.y : undefined,
              width: typeof input.width === 'number' ? input.width : undefined,
              height: typeof input.height === 'number' ? input.height : undefined,
              maximized: typeof input.maximized === 'boolean' ? input.maximized : undefined,
              ...(reqLayout ? { layout: reqLayout } : {}),
            },
          );
          const isFocusAction = action === 'focus' || action === 'restore';
          const effectiveFocused = action === 'minimize' || action === 'close' ? false : updated.focused || isFocusAction;
          return makeOk(
            {
              windowId: updated.key,
              action,
              appId: updated.appId,
              title: updated.title,
              x: updated.x,
              y: updated.y,
              width: updated.width,
              height: updated.height,
              focused: effectiveFocused,
            },
            { settled: true, ...(effectiveFocused ? { focusedWindowId: updated.key } : {}) },
          );
        }

        return makeFail('ACTION_BLOCKED', `Unsupported app_window action: ${action}`);
      }

      if (tool === 'ui_observe') {
        const currentEpoch = arbiter.getSnapshot().epoch;
        const maxNodes = typeof input.maxNodes === 'number' ? input.maxNodes : 60;
        const reqChannel = typeof input.channel === 'string' ? input.channel : 'auto';
        const reqApp = typeof input.app === 'string' ? input.app : undefined;
        const reqWindowId = typeof input.windowId === 'string' ? input.windowId : undefined;
        const reqTargetId = typeof input.targetId === 'string' ? input.targetId : undefined;
        const parsedPort = parseOptionalCdpPortInput(input.cdpPort);
        if (parsedPort.error) return makeFail('ACTION_BLOCKED', parsedPort.error);
        const reqCdpPort = parsedPort.port;
        const reqQuery = typeof input.query === 'string' ? input.query.trim() : undefined;
        const reqIncludeOffscreen =
          typeof input.includeOffscreen === 'boolean' ? input.includeOffscreen : undefined;
        const reqFormat = input.format === 'compact' ? 'compact' : 'json';

        for (const [key, rec] of snapshots.entries()) {
          if (rec.epoch !== currentEpoch) snapshots.delete(key);
        }

        if (shadow && (reqWindowId || reqApp || reqChannel === 'atspi')) {
          await shadow.ensureConnected().catch(() => null);
        }
        let matchedWin = findMatchingWindow({ windowId: reqWindowId, app: reqApp });
        const cdpRoute = resolveCdpRoute(reqApp, matchedWin, reqCdpPort);

        const useAtspi =
          reqChannel === 'atspi' ||
          (reqChannel === 'auto' &&
            !reqTargetId &&
            reqCdpPort === undefined &&
            Boolean(reqApp || matchedWin) &&
            !cdpRoute.useCdp);

        const runAtspiObserve = async () => {
          if (!vm?.atspiObserve) {
            return makeFail('SEMANTIC_UNAVAILABLE', 'AT-SPI bridge is not configured');
          }
          if (matchedWin && shadow) {
            const currentFocused = shadow.windows().find((w) => w.focused);
            const sameAppChildFocused =
              currentFocused &&
              currentFocused.conn === matchedWin.conn &&
              currentFocused.key !== matchedWin.key;
            // Avoid stealing focus from an already-focused window or an active child dialog/popup of the same app
            if (!matchedWin.focused && !sameAppChildFocused) {
              const focusedWin = await shadow
                .windowAction({ windowId: matchedWin.key }, 'focus')
                .catch(() => null);
              // Re-read post-focus window bounds after arrangeStrip centers the window onto 1280x800
              matchedWin =
                shadow.findWindow({ windowId: matchedWin.key }) ?? focusedWin ?? matchedWin;
            }
          }
          const res = await vm.atspiObserve({
            app: reqApp ?? matchedWin?.appId,
            windowTitle: matchedWin?.title || undefined,
            maxNodes: Math.round(maxNodes),
            ...(reqQuery ? { query: reqQuery } : {}),
          });
          if (!res.ok) {
            return makeFail('SEMANTIC_UNAVAILABLE', res.error ?? 'AT-SPI observe failed');
          }

          snapSeq += 1;
          const snapId = `s${snapSeq}`;
          const nodeMap = new Map<string, ObservedNodeRecord>();
          const origin = resolveAtspiWindowOrigin(matchedWin, res.windowBounds);
          const winOriginX = origin.x;
          const winOriginY = origin.y;

          const sensitiveRects: RedactRect[] = [];
          const nodes: ObservedNodeRecord[] = res.nodes.map((raw, idx) => {
            const nodeId = `n${idx + 1}`;
            const nodeRef = formatNodeRef(currentEpoch, snapId, nodeId);
            const rel = raw.bounds;
            // GTK4/Wayland AT-SPI2 reports INT32_MIN (-2147483648) for widgets without mapped screen/window extents.
            const hasValidBounds = Boolean(
              rel &&
                Number.isFinite(rel.x) &&
                Number.isFinite(rel.y) &&
                rel.x > -1_000_000 &&
                rel.y > -1_000_000 &&
                rel.width > 0 &&
                rel.height > 0,
            );
            // Fuse AT-SPI window-relative rect with post-focus Shadow Compositor window origin when valid
            const gx = hasValidBounds ? Math.round(winOriginX + rel!.x + rel!.width / 2) : undefined;
            const gy = hasValidBounds ? Math.round(winOriginY + rel!.y + rel!.height / 2) : undefined;
            const hasNativeAction = Array.isArray(raw.actions) && raw.actions.length > 0;
            const rawStates = Array.isArray(raw.states) ? raw.states : [];
            const stateAllowsViewport =
              rawStates.length === 0 || rawStates.includes('showing') || rawStates.includes('visible');
            const isSensitive = isSensitiveFieldMeta({
              role: raw.role,
              name: raw.name,
            });
            if (isSensitive && hasValidBounds) {
              sensitiveRects.push({
                x: Math.round(winOriginX + rel!.x),
                y: Math.round(winOriginY + rel!.y),
                width: Math.round(rel!.width),
                height: Math.round(rel!.height),
              });
            }
            const item: ObservedNodeRecord = {
              ref: nodeRef,
              channel: 'atspi',
              role: raw.role,
              name: raw.name,
              text: isSensitive ? REDACTED_VALUE : raw.text,
              ...(isSensitive
                ? { value: REDACTED_VALUE, redacted: true }
                : raw.value !== undefined && raw.value !== null
                  ? { value: String(raw.value) }
                  : {}),
              actions: raw.actions,
              atspiPath: raw.path,
              windowKey: matchedWin?.key,
              inViewport: hasValidBounds
                ? gx! >= 0 && gy! >= 0 && gx! <= 1280 && gy! <= 800
                : hasNativeAction && stateAllowsViewport,
              ...(hasValidBounds
                ? {
                    x: gx,
                    y: gy,
                    width: rel!.width,
                    height: rel!.height,
                  }
                : {}),
            };
            nodeMap.set(nodeId, item);
            return item;
          });
          if (matchedWin?.key) {
            if (sensitiveRects.length > 0) {
              setBoundedMap(
                sensitiveDesktopRectsByWindow,
                matchedWin.key,
                {
                  epoch: currentEpoch,
                  rects: sensitiveRects,
                },
                MAX_SENSITIVE_WINDOWS,
              );
            } else {
              sensitiveDesktopRectsByWindow.delete(matchedWin.key);
            }
          }

          const atspiScopeKey = matchedWin?.key
            ? `atspi:${matchedWin.key}`
            : `atspi:${res.appName ?? reqApp ?? 'default'}:${res.windowTitle || 'main'}`;
          invalidateScopeSnapshots(atspiScopeKey);
          setBoundedMap(
            snapshots,
            snapId,
            {
              epoch: currentEpoch,
              channel: 'atspi',
              scopeKey: atspiScopeKey,
              windowKey: matchedWin?.key,
              appName: res.appName,
              nodes: nodeMap,
            },
            MAX_SNAPSHOTS,
          );
          latestSnapByScope.set(atspiScopeKey, snapId);

          const filteredAtspiRaw = filterObservedNodes(nodes, reqQuery, reqIncludeOffscreen);
          const atspiWindowTitle = res.windowTitle || matchedWin?.title || '';
          if (reqFormat === 'compact') {
            const snapshotText = formatCompactObserveSnapshot(
              {
                snapshotId: snapId,
                channel: 'atspi',
                coordinateSpace: 'desktop',
                appName: res.appName,
                windowId: matchedWin?.key ?? null,
                title: atspiWindowTitle,
                totalNodes: nodes.length,
                query: reqQuery,
                complete: res.complete,
                truncatedReasons: res.truncatedReasons,
              },
              filteredAtspiRaw.map((n) => ({
                ...n,
                actions: filterAtspiActions(n.actions),
              })),
            );
            return makeOk({
              channel: 'atspi',
              coordinateSpace: 'desktop',
              bboxAnchor: 'center',
              windowOrigin: { x: winOriginX, y: winOriginY },
              snapshotId: snapId,
              appName: res.appName,
              windowTitle: atspiWindowTitle,
              windowId: matchedWin?.key ?? null,
              totalNodes: nodes.length,
              matchedNodes: filteredAtspiRaw.length,
              ...(typeof res.complete === 'boolean' ? { complete: res.complete } : {}),
              ...(typeof res.truncated === 'boolean' ? { truncated: res.truncated } : {}),
              ...(Array.isArray(res.truncatedReasons) && res.truncatedReasons.length > 0
                ? { truncatedReasons: res.truncatedReasons }
                : {}),
              ...(reqQuery ? { query: reqQuery } : {}),
              format: 'compact',
              snapshotText,
            });
          }

          const filteredAtspiNodes = filteredAtspiRaw.map(compactObservedNode);

          return makeOk({
            channel: 'atspi',
            coordinateSpace: 'desktop',
            bboxAnchor: 'center',
            windowOrigin: { x: winOriginX, y: winOriginY },
            snapshotId: snapId,
            appName: res.appName,
            windowTitle: atspiWindowTitle,
            windowId: matchedWin?.key ?? null,
            totalNodes: nodes.length,
            ...(reqQuery ? { query: reqQuery } : {}),
            nodes: filteredAtspiNodes,
          });
        };

        if (useAtspi) {
          return await runAtspiObserve();
        }

        // Default T1: Chromium / WebApp / Multi-port Electron CDP semantic observation
        const effectiveCdpPort = reqCdpPort ?? cdpRoute.cdpPort;
        let effectiveTargetId: string | undefined;
        let evaluated!: {
          targetId?: string | null;
          value: {
            url: string;
            title: string;
            textSample?: string;
            viewport: { width: number; height: number };
            nodes: Array<{
              tag: string;
              role: string;
              name: string;
              text: string;
              href?: string;
              value?: string;
              inputType?: string;
              attrName?: string;
              checked?: boolean;
              selected?: boolean;
              disabled?: boolean;
              inViewport?: boolean;
              x: number;
              y: number;
              width: number;
              height: number;
            }>;
          };
        };

        snapSeq += 1;
        const snapId = `s${snapSeq}`;
        const maxCdpAttempts = effectiveCdpPort !== undefined ? 4 : 1;
        let lastCdpErr: unknown;
        for (let attempt = 0; attempt < maxCdpAttempts; attempt += 1) {
          try {
            effectiveTargetId = await resolveCdpTargetId(reqTargetId, cdpRoute, {
              app: reqApp,
              win: matchedWin,
            });
            evaluated = await evalPage(
              `(${OBSERVE_EXPRESSION})(${JSON.stringify(snapId)}, ${Math.round(maxNodes)}, ${JSON.stringify(reqQuery ?? '')})`,
              effectiveTargetId,
              effectiveCdpPort,
            );
            lastCdpErr = undefined;
            break;
          } catch (cdpErr) {
            lastCdpErr = cdpErr;
            const msg = cdpErr instanceof Error ? cdpErr.message : String(cdpErr);
            const isConnRefused = /connection refused|econnrefused/i.test(msg);
            if (isConnRefused && attempt < maxCdpAttempts - 1) {
              await new Promise((r) => setTimeout(r, 350));
              continue;
            }
            break;
          }
        }
        if (lastCdpErr !== undefined) {
          // Graceful degradation: if an Electron app's CDP port isn't ready yet (e.g. cold-start or native GTK dialog)
          // and caller used channel="auto", fall back to AT-SPI2 instead of failing with Connection refused.
          if (reqChannel === 'auto' && effectiveCdpPort !== undefined && vm?.atspiObserve) {
            return await runAtspiObserve();
          }
          throw lastCdpErr;
        }

        const resolvedTargetId = evaluated.targetId ?? effectiveTargetId;
        const cdpScopeKey = `cdp:${effectiveCdpPort ?? 'pipe'}:${resolvedTargetId ?? 'default'}`;
        invalidateScopeSnapshots(cdpScopeKey);

        const nodeMap = new Map<string, ObservedNodeRecord>();
        const cdpSensitiveDesktopRects: RedactRect[] = [];
        const nodes: ObservedNodeRecord[] = evaluated.value.nodes.map((raw, idx) => {
          const nodeId = `n${idx + 1}`;
          const nodeRef = formatNodeRef(currentEpoch, snapId, nodeId);
          const isSensitive =
            Boolean((raw as { redacted?: boolean }).redacted) ||
            isSensitiveFieldMeta({
              tag: raw.tag,
              role: raw.role,
              inputType: raw.inputType,
              name: raw.name,
              attrName: raw.attrName,
            });
          if (isSensitive && matchedWin && raw.width > 0 && raw.height > 0) {
            cdpSensitiveDesktopRects.push({
              x: Math.round(matchedWin.x + raw.x - raw.width / 2),
              y: Math.round(matchedWin.y + raw.y - raw.height / 2),
              width: Math.round(raw.width),
              height: Math.round(raw.height),
            });
          }
          const item: ObservedNodeRecord = {
            ref: nodeRef,
            channel: 'cdp',
            ...raw,
            ...(isSensitive
              ? {
                  text: '',
                  value: raw.value || raw.inputType === 'password' ? REDACTED_VALUE : undefined,
                  redacted: true,
                }
              : {}),
          };
          nodeMap.set(nodeId, item);
          return item;
        });
        if (matchedWin?.key) {
          if (cdpSensitiveDesktopRects.length > 0) {
            setBoundedMap(
              sensitiveDesktopRectsByWindow,
              matchedWin.key,
              {
                epoch: currentEpoch,
                rects: cdpSensitiveDesktopRects,
              },
              MAX_SENSITIVE_WINDOWS,
            );
          } else {
            sensitiveDesktopRectsByWindow.delete(matchedWin.key);
          }
        }

        setBoundedMap(
          snapshots,
          snapId,
          {
            epoch: currentEpoch,
            channel: 'cdp',
            scopeKey: cdpScopeKey,
            targetId: resolvedTargetId,
            ...(effectiveCdpPort !== undefined ? { cdpPort: effectiveCdpPort } : {}),
            windowKey: matchedWin?.key,
            nodes: nodeMap,
          },
          MAX_SNAPSHOTS,
        );
        latestSnapByScope.set(cdpScopeKey, snapId);

        const effectiveTitle =
          evaluated.value.title || matchedWin?.title || evaluated.value.url || '';

        const filteredCdpRaw = filterObservedNodes(nodes, reqQuery, reqIncludeOffscreen);
        const safeTextSample = evaluated.value.textSample
          ? redactSecretText(evaluated.value.textSample)
          : undefined;
        if (reqFormat === 'compact') {
          const snapshotText = formatCompactObserveSnapshot(
            {
              snapshotId: snapId,
              channel: 'cdp',
              coordinateSpace: 'viewport',
              title: effectiveTitle,
              url: evaluated.value.url,
              totalNodes: nodes.length,
              query: reqQuery,
            },
            filteredCdpRaw,
          );
          return makeOk({
            channel: 'cdp',
            coordinateSpace: 'viewport',
            bboxAnchor: 'center',
            targetId: resolvedTargetId ?? null,
            ...(effectiveCdpPort !== undefined ? { cdpPort: effectiveCdpPort } : {}),
            snapshotId: snapId,
            url: evaluated.value.url,
            title: effectiveTitle,
            viewport: evaluated.value.viewport,
            totalNodes: nodes.length,
            matchedNodes: filteredCdpRaw.length,
            ...(reqQuery ? { query: reqQuery } : {}),
            format: 'compact',
            snapshotText,
          });
        }

        const filteredCdpNodes = filteredCdpRaw.map(compactObservedNode);

        return makeOk({
          channel: 'cdp',
          coordinateSpace: 'viewport',
          bboxAnchor: 'center',
          targetId: resolvedTargetId ?? null,
          ...(effectiveCdpPort !== undefined ? { cdpPort: effectiveCdpPort } : {}),
          snapshotId: snapId,
          url: evaluated.value.url,
          title: effectiveTitle,
          ...(safeTextSample ? { textSample: safeTextSample } : {}),
          viewport: evaluated.value.viewport,
          totalNodes: nodes.length,
          ...(reqQuery ? { query: reqQuery } : {}),
          nodes: filteredCdpNodes,
        });
      }

      if (tool === 'ui_act') {
        const action = String(input.action ?? '');
        const reqChannel = typeof input.channel === 'string' ? input.channel : 'auto';
        const reqApp = typeof input.app === 'string' ? input.app : undefined;
        const reqWindowId = typeof input.windowId === 'string' ? input.windowId : undefined;
        const parsedPort = parseOptionalCdpPortInput(input.cdpPort);
        if (parsedPort.error) return makeFail('ACTION_BLOCKED', parsedPort.error);
        const reqCdpPort = parsedPort.port;
        let targetId = typeof input.targetId === 'string' ? input.targetId : undefined;
        let cdpPort: number | undefined = reqCdpPort;

        if (action === 'batch') {
          const rawSteps = Array.isArray(input.steps) ? input.steps : [];
          if (rawSteps.length === 0) {
            return makeFail('ACTION_BLOCKED', 'batch requires a non-empty steps array');
          }
          if (rawSteps.length > 12) {
            return makeFail('ACTION_BLOCKED', `batch supports at most 12 steps (got ${rawSteps.length})`);
          }
          const stepDelayMs =
            typeof input.stepDelayMs === 'number'
              ? Math.max(0, Math.min(Math.round(input.stepDelayMs), 1000))
              : 120;
          const stopOnWindowChange = input.stopOnWindowChange === true;
          const batchWindowsBefore = shadow ? shadow.windows() : [];
          const batchBeforeKeys = new Set(batchWindowsBefore.map((w) => w.key));
          const batchBeforeFocused = batchWindowsBefore.find((w) => w.focused)?.key ?? null;
          const stepResults: Array<Record<string, unknown>> = [];
          let stoppedEarly = false;
          let stoppedReason: string | undefined;

          for (let i = 0; i < rawSteps.length; i += 1) {
            const rawStep = rawSteps[i];
            if (!rawStep || typeof rawStep !== 'object' || Array.isArray(rawStep)) {
              return makeFail('ACTION_BLOCKED', `Batch step ${i + 1} must be an object`);
            }
            const stepObj = rawStep as Record<string, unknown>;
            const stepAction = String(stepObj.action ?? '');
            if (stepAction === 'batch') {
              return makeFail('ACTION_BLOCKED', 'Nested batch inside batch is not allowed');
            }

            let stepRes: ToolResponse<unknown>;
            if (stepAction === 'wait') {
              const waitPayload: Record<string, unknown> = {
                ...(reqApp ? { app: reqApp } : {}),
                ...(targetId ? { targetId } : {}),
                ...(reqCdpPort !== undefined ? { cdpPort: reqCdpPort } : {}),
                ...stepObj,
              };
              delete waitPayload.action;
              stepRes = await executeToolInner('ui_wait', waitPayload, hooks);
            } else if (stepAction === 'window') {
              const winPayload: Record<string, unknown> = {
                ...(reqWindowId ? { windowId: reqWindowId } : {}),
                ...(reqApp ? { app: reqApp } : {}),
                ...(targetId ? { targetId } : {}),
                ...(reqCdpPort !== undefined ? { cdpPort: reqCdpPort } : {}),
                ...stepObj,
                action: String(stepObj.windowAction ?? stepObj.subAction ?? 'focus'),
              };
              delete winPayload.windowAction;
              delete winPayload.subAction;
              delete winPayload.includeScreenshot;
              stepRes = await executeToolInner('app_window', winPayload, hooks);
            } else {
              const stepPayload: Record<string, unknown> = {
                ...(reqWindowId ? { windowId: reqWindowId } : {}),
                ...(reqApp ? { app: reqApp } : {}),
                ...(reqChannel !== 'auto' ? { channel: reqChannel } : {}),
                ...(typeof input.coordinateSpace === 'string' ? { coordinateSpace: input.coordinateSpace } : {}),
                ...(targetId ? { targetId } : {}),
                ...(reqCdpPort !== undefined ? { cdpPort: reqCdpPort } : {}),
                ...stepObj,
              };
              delete stepPayload.includeScreenshot;
              delete stepPayload.includeObserve;
              stepRes = await executeToolInner('ui_act', stepPayload, hooks);
            }

            if (!stepRes.ok) {
              const stepRetry = stepRes.disposition?.retry === 'safe' ? 'safe' : 'reobserve_first';
              const stepDelivery =
                i > 0 || stepRes.disposition?.delivery === 'dispatched' ? 'dispatched' : 'not_delivered';
              return makeFail(
                stepRes.error?.code ?? 'ACTION_BLOCKED',
                `Batch failed at step ${i + 1}/${rawSteps.length}: ${stepRes.error?.message ?? 'unknown error'}`,
                stepRetry,
                stepDelivery,
              );
            }
            stepResults.push({
              step: i + 1,
              action: stepAction,
              data: stepRes.data ?? null,
            });
            if (stopOnWindowChange && shadow && i < rawSteps.length - 1) {
              const stepWinDelta =
                stepRes.data && typeof stepRes.data === 'object'
                  ? (stepRes.data as { windowDelta?: { opened?: unknown[] } }).windowDelta
                  : undefined;
              const openedNow =
                (Array.isArray(stepWinDelta?.opened) && stepWinDelta.opened.length > 0) ||
                shadow.windows().some((w) => !batchBeforeKeys.has(w.key));
              if (openedNow) {
                stoppedEarly = true;
                stoppedReason = 'window_opened';
                break;
              }
            }
            if (i < rawSteps.length - 1 && stepDelayMs > 0 && stepAction !== 'wait') {
              await new Promise((r) => setTimeout(r, stepDelayMs));
            }
          }

          let batchWindowDelta:
            | {
                opened?: Array<{ windowId: string; appId: string; title: string; bounds: { x: number; y: number; width: number; height: number } }>;
                closed?: string[];
                focusedWindowId?: string | null;
              }
            | undefined;
          if (shadow) {
            const batchWindowsAfter = shadow.windows();
            const afterKeys = new Set(batchWindowsAfter.map((w) => w.key));
            const opened = batchWindowsAfter
              .filter((w) => !batchBeforeKeys.has(w.key))
              .map((w) => ({
                windowId: w.key,
                appId: w.appId,
                title: w.title,
                bounds: { x: w.x, y: w.y, width: w.width, height: w.height },
              }));
            const closed = batchWindowsBefore.filter((w) => !afterKeys.has(w.key)).map((w) => w.key);
            const afterFocused = batchWindowsAfter.find((w) => w.focused)?.key ?? null;
            if (opened.length > 0 || closed.length > 0 || afterFocused !== batchBeforeFocused) {
              batchWindowDelta = {
                ...(opened.length > 0 ? { opened } : {}),
                ...(closed.length > 0 ? { closed } : {}),
                ...(afterFocused !== batchBeforeFocused ? { focusedWindowId: afterFocused } : {}),
              };
            }
          }

          return makeOk(
            {
              action: 'batch',
              completedSteps: stepResults.length,
              totalSteps: rawSteps.length,
              ...(stoppedEarly ? { stoppedEarly: true, stoppedReason } : {}),
              results: stepResults,
              ...(batchWindowDelta ? { windowDelta: batchWindowDelta } : {}),
            },
            { settled: true },
          );
        }

        if (action === 'fill_credential') {
          return makeFail(
            'ACTION_BLOCKED',
            'Hi0 does not store or custody passwords by design. Call human_takeover({ reason: "Please sign in" }) so the user can enter credentials directly.',
          );
        }

        if (action === 'navigate') {
          const url = typeof input.url === 'string' ? input.url.trim() : '';
          if (!isAllowedNavigationUrl(url)) {
            return makeFail('ACTION_BLOCKED', 'URL must use http://, https://, about:, or file:///workspace/...');
          }
          if (shadow && (reqWindowId || reqApp)) {
            await shadow.ensureConnected().catch(() => null);
          }
          const matchedWin =
            reqWindowId || reqApp ? findMatchingWindow({ windowId: reqWindowId, app: reqApp }) : undefined;
          const cdpRoute = resolveCdpRoute(reqApp, matchedWin, reqCdpPort);
          cdpPort = reqCdpPort ?? cdpRoute.cdpPort;
          targetId = await resolveCdpTargetId(targetId, cdpRoute, { app: reqApp, win: matchedWin });
          await focusWindowForCdpTarget(targetId, cdpPort, {
            windowId: reqWindowId,
            app: reqApp,
            win: matchedWin,
          });
          const cdp = await requireCdp();
          const nav = await cdp<{ errorText?: string }>('Page.navigate', { url }, targetId, cdpPort);
          if (!nav.ok || nav.result?.errorText) {
            return makeFail(
              'ACTION_BLOCKED',
              nav.error ?? nav.result?.errorText ?? 'Navigation failed',
              'reobserve_first',
              'dispatched',
            );
          }
          invalidateCdpSnapshots(nav.targetId ?? targetId, cdpPort);
          const after = await waitCdpNavigateSummary(
            nav.targetId ?? targetId,
            cdpPort,
            250,
          );
          return makeOk(
            {
              action,
              ...(cdpPort !== undefined ? { cdpPort } : {}),
              url: after.value.url,
              title: after.value.title,
            },
            { settled: true, urlChanged: after.value.url, titleChanged: after.value.title },
          );
        }

        let effectiveRef = ref;
        const reqQuery = typeof input.query === 'string' ? input.query.trim() : '';
        if (
          effectiveRef === undefined &&
          reqQuery &&
          (action === 'click' || action === 'dblclick' || action === 'fill' || action === 'hover')
        ) {
          const obsRes = await executeToolInner(
            'ui_observe',
            {
              ...(reqApp ? { app: reqApp } : {}),
              ...(reqWindowId ? { windowId: reqWindowId } : {}),
              ...(targetId ? { targetId } : {}),
              ...(reqCdpPort !== undefined ? { cdpPort: reqCdpPort } : {}),
              ...(reqChannel === 'cdp' || reqChannel === 'atspi' ? { channel: reqChannel } : {}),
              query: reqQuery,
              maxNodes: 20,
            },
            hooks,
          );
          if (!obsRes.ok || !obsRes.data || typeof obsRes.data !== 'object') {
            return makeFail(
              'SEMANTIC_UNAVAILABLE',
              `Direct query "${reqQuery}" failed to observe target: ${obsRes.error?.message ?? 'no semantic tree'}`,
              'reobserve_first',
            );
          }
          const obsNodes = Array.isArray((obsRes.data as { nodes?: unknown[] }).nodes)
            ? ((obsRes.data as { nodes: Array<{ ref?: string; name?: string; text?: string; inViewport?: boolean }> }).nodes)
            : [];
          if (obsNodes.length === 0) {
            return makeFail(
              'SEMANTIC_UNAVAILABLE',
              `No semantic control matched query "${reqQuery}". Call ui_observe without query or use coordinates.`,
              'reobserve_first',
            );
          }
          const needleLower = reqQuery.toLowerCase();
          const picked =
            obsNodes.find(
              (n) =>
                (n.name?.trim().toLowerCase() === needleLower ||
                  n.text?.trim().toLowerCase() === needleLower) &&
                n.inViewport !== false,
            ) ??
            obsNodes.find((n) => n.inViewport !== false) ??
            obsNodes[0];
          if (!picked?.ref) {
            return makeFail(
              'SEMANTIC_UNAVAILABLE',
              `Matched node for "${reqQuery}" has no ref.`,
              'reobserve_first',
            );
          }
          effectiveRef = picked.ref;
        }

        let cx = typeof input.x === 'number' ? input.x : undefined;
        let cy = typeof input.y === 'number' ? input.y : undefined;
        let resolvedNode: ObservedNodeRecord | undefined;
        let snapRecord: SnapshotRecord | undefined;
        let atspiDegraded = false;
        let highlightEmitted = false;
        const emitActHighlight = (opts?: {
          kindOverride?: ActivityHighlightKind;
          windowKey?: string;
          offsetX?: number;
          offsetY?: number;
        }) => {
          if (highlightEmitted || cx === undefined || cy === undefined) return;
          highlightEmitted = true;
          const hx = cx + (opts?.offsetX ?? 0);
          const hy = cy + (opts?.offsetY ?? 0);
          const hw = resolvedNode?.width && resolvedNode.width > 8 ? resolvedNode.width : 44;
          const hh = resolvedNode?.height && resolvedNode.height > 8 ? resolvedNode.height : 32;
          hooks?.onHighlight?.({
            x: Math.max(0, Math.round(hx - hw / 2)),
            y: Math.max(0, Math.round(hy - hh / 2)),
            width: Math.round(hw),
            height: Math.round(hh),
            ...(opts?.windowKey ? { windowKey: opts.windowKey } : {}),
            kind: opts?.kindOverride ?? (action === 'click' || action === 'dblclick' ? 'click' : 'element'),
            to: { x: Math.round(hx), y: Math.round(hy) },
          });
        };

        if (effectiveRef !== undefined) {
          const parsed = parseNodeRef(effectiveRef);
          snapRecord = parsed ? snapshots.get(parsed.snapId) : undefined;
          const currentEpoch = arbiter.getSnapshot().epoch;
          if (!parsed || !snapRecord || snapRecord.epoch !== currentEpoch) {
            return makeFail('STALE_REF', `Snapshot ref is missing or expired: ${effectiveRef}`, 'reobserve_first');
          }
          const latestForScope = latestSnapByScope.get(snapRecord.scopeKey);
          if (latestForScope && latestForScope !== parsed.snapId) {
            return makeFail(
              'STALE_REF',
              `Snapshot ref ${effectiveRef} was superseded by ${latestForScope}; call ui_observe again.`,
              'reobserve_first',
            );
          }
          resolvedNode = snapRecord.nodes.get(parsed.nodeId);
          if (!resolvedNode) {
            return makeFail(
              'STALE_REF',
              `Node ${parsed.nodeId} no longer exists in snapshot ${parsed.snapId}`,
              'reobserve_first',
            );
          }
          cx = resolvedNode.x;
          cy = resolvedNode.y;
          targetId = targetId ?? snapRecord.targetId;
          cdpPort = cdpPort ?? snapRecord.cdpPort;

          // Throttle rapid repeat clicks on GTK AT-SPI controls per frozen V1 rule (>= 260ms)
          if (action === 'click' && resolvedNode.channel === 'atspi') {
            const last = lastClickAtByRef.get(effectiveRef) ?? 0;
            const gap = Date.now() - last;
            if (gap < 260) {
              await new Promise((r) => setTimeout(r, 260 - gap));
            }
            setBoundedMap(lastClickAtByRef, effectiveRef, Date.now(), MAX_LAST_CLICK_REFS);
          }

          if (resolvedNode.channel === 'atspi' && reqChannel !== 'compositor') {
            emitActHighlight({
              kindOverride: action === 'hover' ? 'move' : action === 'click' ? 'click' : 'element',
              windowKey: resolvedNode.windowKey ?? snapRecord?.windowKey,
            });
            const atspiPath = resolvedNode.atspiPath;
            let atspiErr: string | undefined;
            // On GTK3/Wayland, AT-SPI grab_focus does NOT open hover submenus or trigger hover tooltips;
            // prefer real Wayland compositor pointer hover whenever valid desktop coordinates exist.
            if (action === 'hover' && shadow && cx !== undefined && cy !== undefined) {
              if (cx >= 4) {
                await shadow.pointerAction({ action: 'move', x: cx - 4, y: cy });
                await new Promise((r) => setTimeout(r, 20));
              }
              await shadow.pointerAction({ action: 'move', x: cx, y: cy });
                return makeOk(
                  {
                    action,
                    channel: 'compositor',
                    ref: effectiveRef,
                    ...(reqQuery ? { matchedQuery: reqQuery } : {}),
                    x: cx,
                    y: cy,
                    targetLabel: resolvedNode.name,
                  },
                  { settled: true },
                );
            }
            if ((action === 'click' || action === 'hover') && atspiPath && vm?.atspiAct) {
              const atspiWindowsBefore = shadow ? shadow.windows() : [];
              const atspiBeforeKeys = new Set(atspiWindowsBefore.map((w) => w.key));
              const atspiBeforeFocused = atspiWindowsBefore.find((w) => w.focused)?.key ?? null;
              const res = await vm.atspiAct({
                path: atspiPath,
                action: action === 'hover' ? 'focus' : 'click',
              });
              if (res.ok) {
                let atspiWindowDelta:
                  | {
                      opened?: Array<{ windowId: string; appId: string; title: string; bounds: { x: number; y: number; width: number; height: number } }>;
                      closed?: string[];
                      focusedWindowId?: string | null;
                    }
                  | undefined;
                if (shadow && action === 'click') {
                  await new Promise((r) => setTimeout(r, 120));
                  const atspiWindowsAfter = shadow.windows();
                  const afterKeys = new Set(atspiWindowsAfter.map((w) => w.key));
                  const opened = atspiWindowsAfter
                    .filter((w) => !atspiBeforeKeys.has(w.key))
                    .map((w) => ({
                      windowId: w.key,
                      appId: w.appId,
                      title: w.title,
                      bounds: { x: w.x, y: w.y, width: w.width, height: w.height },
                    }));
                  const closed = atspiWindowsBefore.filter((w) => !afterKeys.has(w.key)).map((w) => w.key);
                  const afterFocused = atspiWindowsAfter.find((w) => w.focused)?.key ?? null;
                  if (opened.length > 0 || closed.length > 0 || afterFocused !== atspiBeforeFocused) {
                    atspiWindowDelta = {
                      ...(opened.length > 0 ? { opened } : {}),
                      ...(closed.length > 0 ? { closed } : {}),
                      ...(afterFocused !== atspiBeforeFocused ? { focusedWindowId: afterFocused } : {}),
                    };
                  }
                }
                return makeOk(
                  {
                    action,
                    channel: 'atspi',
                    ref: effectiveRef,
                    ...(reqQuery ? { matchedQuery: reqQuery } : {}),
                    method: res.method ?? 'atspi_do_action',
                    ...(res.actionName ? { actionUsed: res.actionName } : {}),
                    targetLabel: resolvedNode.name,
                    ...(atspiWindowDelta ? { windowDelta: atspiWindowDelta } : {}),
                  },
                  { settled: true },
                );
              }
              atspiErr = res.error;
            } else if (action === 'fill' && atspiPath && vm?.atspiAct) {
              const text = typeof input.text === 'string' ? input.text : '';
              const res = await vm.atspiAct({ path: atspiPath, action: 'set_text', text });
              if (res.ok) {
                if (input.submit && shadow) {
                  await shadow.pointerAction({ action: 'key', key: 'Enter' }).catch(() => null);
                }
                return makeOk(
                  {
                    action,
                    channel: 'atspi',
                    ref: effectiveRef,
                    ...(reqQuery ? { matchedQuery: reqQuery } : {}),
                    method: res.method ?? 'atspi_editable_text',
                    actionUsed: res.actionName ?? 'set_text_contents',
                    ...(res.value !== undefined ? { value: res.value } : {}),
                    targetLabel: resolvedNode.name,
                  },
                  { settled: true },
                );
              }
              atspiErr = res.error;
            }
            if (reqChannel === 'atspi') {
              return makeFail(
                'SEMANTIC_UNAVAILABLE',
                atspiErr ??
                  `AT-SPI does not expose ${action} on this node (${resolvedNode.role}); retry with channel="auto" or channel="compositor".`,
                'reobserve_first',
              );
            }
            atspiDegraded = true;
          }

          if (resolvedNode.channel === 'cdp' && (action === 'click' || action === 'hover' || action === 'fill')) {
            const scrolled = await evalPage<{
              x: number;
              y: number;
              inViewport: boolean;
              hitMatches?: boolean;
              viewport?: { width: number; height: number };
            } | null>(
              `(${SCROLL_REF_INTO_VIEW_EXPRESSION})(${JSON.stringify(parsed.snapId)}, ${JSON.stringify(parsed.nodeId)})`,
              targetId,
              cdpPort,
            ).catch(() => null);
            if (scrolled && scrolled.value === null) {
              return makeFail(
                'STALE_REF',
                `Referenced DOM element ${effectiveRef} is detached or no longer exists; call ui_observe again.`,
                'reobserve_first',
              );
            }
            if (scrolled?.value) {
              cx = scrolled.value.x;
              cy = scrolled.value.y;
              if (!scrolled.value.inViewport && action === 'click') {
                const vw = scrolled.value.viewport?.width ?? 0;
                const vh = scrolled.value.viewport?.height ?? 0;
                return makeFail(
                  'ACTION_BLOCKED',
                  `Element ${effectiveRef} at (${cx}, ${cy}) remains outside viewport (${vw}x${vh}) after scrollIntoView; scroll container first.`,
                  'reobserve_first',
                );
              }
            }
          }
        }

        if (shadow && effectiveRef === undefined && (reqWindowId || reqApp || reqChannel === 'auto')) {
          await shadow.ensureConnected().catch(() => null);
        }
        const matchedActWin =
          effectiveRef === undefined
            ? (findMatchingWindow({ windowId: reqWindowId, app: reqApp }) ??
              (shadow && !targetId && reqCdpPort === undefined
                ? shadow.windows().find((w) => w.focused)
                : undefined))
            : undefined;
        const actCdpRoute =
          effectiveRef === undefined
            ? resolveCdpRoute(reqApp, matchedActWin, reqCdpPort)
            : { useCdp: resolvedNode?.channel === 'cdp', cdpPort };
        if (cdpPort === undefined && actCdpRoute.cdpPort !== undefined) {
          cdpPort = actCdpRoute.cdpPort;
        }

        // Route Tier 2.5 / compositor fallback when AT-SPI node needed fallback, explicit compositor mode,
        // or auto coordinate/key action targeting a native non-CDP window (including currently focused native app).
        const useCompositor =
          shadow &&
          (reqChannel === 'compositor' ||
            resolvedNode?.channel === 'atspi' ||
            (reqChannel === 'auto' &&
              effectiveRef === undefined &&
              !targetId &&
              cdpPort === undefined &&
              !actCdpRoute.useCdp &&
              Boolean(reqWindowId || reqApp || matchedActWin)));

        if (useCompositor && shadow) {
          const reqCoordSpace = typeof input.coordinateSpace === 'string' ? input.coordinateSpace : 'desktop';
          let coordWinOrigin: { x: number; y: number } | undefined;
          let targetWin = shadow.findWindow({
            windowId:
              reqWindowId ??
              resolvedNode?.windowKey ??
              snapRecord?.windowKey,
            app: reqApp ?? snapRecord?.appName,
          });
          if (effectiveRef === undefined && reqCoordSpace === 'window') {
            const originRes = await resolveWindowOriginForCoords('window', {
              windowId: reqWindowId ?? snapRecord?.windowKey,
              app: reqApp ?? snapRecord?.appName,
            });
            if (originRes.error || !originRes.win) {
              return makeFail('WINDOW_NOT_FOUND', originRes.error ?? 'Window not found for coordinateSpace="window"');
            }
            targetWin = originRes.win;
            coordWinOrigin = { x: targetWin.x, y: targetWin.y };
            if (cx !== undefined) cx = Math.round(targetWin.x + cx);
            if (cy !== undefined) cy = Math.round(targetWin.y + cy);
          } else if (targetWin) {
            const explicitTarget = Boolean(
              reqWindowId || reqApp || resolvedNode?.windowKey || snapRecord?.windowKey,
            );
            const isPointerDesktopAction =
              effectiveRef === undefined &&
              cx !== undefined &&
              cy !== undefined &&
              (action === 'click' || action === 'dblclick' || action === 'hover' || action === 'scroll');
            // Never call windowAction('focus') / arrangeStrip() before a raw desktop coordinate pointer action
            // on an already-visible screen — doing so can shift newly mapped dialogs right out from under (x, y).
            if ((!isPointerDesktopAction && !targetWin.focused) || (explicitTarget && !targetWin.focused)) {
              await shadow.windowAction({ windowId: targetWin.key }, 'focus');
              targetWin = shadow.findWindow({ windowId: targetWin.key }) ?? targetWin;
            }
          }
          emitActHighlight({
            kindOverride: action === 'hover' ? 'move' : undefined,
            windowKey: targetWin?.key,
          });
          const windowsBefore = shadow.windows();

          if (action === 'click' || action === 'dblclick') {
            if (cx === undefined || cy === undefined) {
              return makeFail('ACTION_BLOCKED', `${action} requires ref or x/y coordinates`);
            }
            await shadow.pointerAction({ action, x: cx, y: cy });
          } else if (action === 'hover') {
            if (cx === undefined || cy === undefined) {
              return makeFail('ACTION_BLOCKED', 'hover requires ref or x/y coordinates');
            }
            // Two-step smooth approach so desktop tooltips & chart hover handlers trigger reliably
            if (cx >= 4) {
              await shadow.pointerAction({ action: 'move', x: cx - 4, y: cy });
              await new Promise((r) => setTimeout(r, 20));
            }
            await shadow.pointerAction({ action: 'move', x: cx, y: cy });
          } else if (action === 'scroll') {
            await shadow.pointerAction({
              action: 'wheel',
              x: cx ?? (targetWin ? targetWin.x + Math.round(targetWin.width / 2) : 640),
              y: cy ?? (targetWin ? targetWin.y + Math.round(targetWin.height / 2) : 400),
              deltaX: typeof input.deltaX === 'number' ? input.deltaX : 0,
              deltaY: typeof input.deltaY === 'number' ? input.deltaY : 240,
            });
          } else if (action === 'press') {
            const key = typeof input.key === 'string' ? input.key : 'Enter';
            await shadow.pointerAction({ action: 'key', key });
          } else if (action === 'type' || action === 'fill') {
            if (cx !== undefined && cy !== undefined) {
              await shadow.pointerAction({ action: 'click', x: cx, y: cy });
            }
            if (action === 'fill') {
              await shadow.pointerAction({ action: 'key', key: 'ControlLeft+KeyA' });
              await shadow.pointerAction({ action: 'key', key: 'Backspace' });
            }
            const text = typeof input.text === 'string' ? input.text : '';
            if (text) {
              await shadow.typeText(text, {
                pressEnter: Boolean(input.submit),
                clipboardCopy: vm?.setGuestClipboard ? (t) => vm.setGuestClipboard!(t) : undefined,
                terminalPaste: (targetWin?.appId ?? '').toLowerCase().includes('foot'),
                windowKey: targetWin?.key,
              });
            }
          } else {
            return makeFail('ACTION_BLOCKED', `Unsupported compositor ui_act action: ${action}`);
          }

          const windowDelta =
            action === 'press' || action === 'click' || action === 'dblclick'
              ? await waitForWindowDelta(windowsBefore, 140)
              : undefined;

          return makeOk(
            {
              action,
              channel: 'compositor',
              ...(atspiDegraded ? { degradedFrom: 'atspi' } : {}),
              ...(effectiveRef ? { ref: effectiveRef } : {}),
              ...(reqQuery ? { matchedQuery: reqQuery } : {}),
              ...(cx !== undefined && cy !== undefined ? { x: cx, y: cy } : {}),
              ...(coordWinOrigin ? { coordinateSpace: 'window', windowOrigin: coordWinOrigin } : {}),
              ...(resolvedNode ? { targetLabel: resolvedNode.name } : {}),
              ...(windowDelta ? { windowDelta } : {}),
            },
            { settled: true },
          );
        }

        // T1 Chromium / WebApp / Multi-port Electron CDP action path
        if (!targetId && effectiveRef === undefined) {
          targetId = await resolveCdpTargetId(targetId, actCdpRoute, {
            app: reqApp,
            win: matchedActWin,
          });
        }
        const cdpActWin = await focusWindowForCdpTarget(targetId, cdpPort, {
          windowId: reqWindowId ?? resolvedNode?.windowKey ?? snapRecord?.windowKey,
          app: reqApp ?? snapRecord?.appName,
          win: matchedActWin,
        });
        emitActHighlight({
          kindOverride: action === 'hover' ? 'move' : undefined,
          windowKey: cdpActWin?.key,
          offsetX: cdpActWin?.x ?? 0,
          offsetY: cdpActWin?.y ?? 0,
        });
        const before =
          input.returnDelta !== false
            ? await evalPage<{ url: string; title: string }>(
                `(${PAGE_SUMMARY_EXPRESSION})()`,
                targetId,
                cdpPort,
              ).catch(() => null)
            : null;

        if (action === 'click' || action === 'dblclick') {
          if (cx === undefined || cy === undefined) {
            return makeFail('ACTION_BLOCKED', `${action} requires either a valid @e ref or numeric x/y coordinates`);
          }
          if (effectiveRef === undefined) {
            const vp = await evalPage<{ width: number; height: number }>(
              `(() => ({ width: window.innerWidth || 0, height: window.innerHeight || 0 }))()`,
              targetId,
              cdpPort,
            ).catch(() => null);
            if (
              vp?.value &&
              vp.value.width > 0 &&
              vp.value.height > 0 &&
              (cx < 0 || cy < 0 || cx > vp.value.width || cy > vp.value.height)
            ) {
              return makeFail(
                'ACTION_BLOCKED',
                `Click coordinates (${cx}, ${cy}) are outside CDP viewport (${vp.value.width}x${vp.value.height}); scroll first or pass a @e ref.`,
                'reobserve_first',
              );
            }
          }
          await dispatchCdpClick(cx, cy, 'left', action === 'dblclick' ? 2 : 1, targetId, cdpPort);
        } else if (action === 'hover') {
          if (cx === undefined || cy === undefined) {
            return makeFail('ACTION_BLOCKED', 'hover requires either a valid @e ref or numeric x/y coordinates');
          }
          const cdp = await requireCdp();
          // Smooth multi-step pointer approach so Flot / ECharts / Chart.js / D3 hover listeners
          // receive mouseenter + mousemove deltas and render tooltips reliably.
          const steps = [
            { x: Math.max(0, cx - 8), y: cy },
            { x: Math.max(0, cx - 3), y: cy },
            { x: cx, y: cy },
          ];
          for (let i = 0; i < steps.length; i += 1) {
            await cdp(
              'Input.dispatchMouseEvent',
              { type: 'mouseMoved', x: steps[i].x, y: steps[i].y, button: 'none' },
              targetId,
              cdpPort,
            );
            if (i < steps.length - 1) {
              await new Promise((r) => setTimeout(r, 25));
            }
          }
          await new Promise((r) => setTimeout(r, 40));
        } else if (action === 'fill') {
          const text = typeof input.text === 'string' ? input.text : '';
          if (cx !== undefined && cy !== undefined) {
            await dispatchCdpClick(cx, cy, 'left', 1, targetId, cdpPort);
          }
          await evalPage(
            `(() => { const el = document.activeElement; if (el && 'value' in el) { el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); } })()`,
            targetId,
            cdpPort,
          );
          const cdp = await requireCdp();
          if (text) {
            await cdp('Input.insertText', { text }, targetId, cdpPort);
          }
          if (input.submit) {
            await dispatchCdpKey('Enter', targetId, cdpPort);
          }
        } else if (action === 'type') {
          const text = typeof input.text === 'string' ? input.text : '';
          const cdp = await requireCdp();
          await cdp('Input.insertText', { text }, targetId, cdpPort);
          if (input.submit) {
            await dispatchCdpKey('Enter', targetId, cdpPort);
          }
        } else if (action === 'press') {
          const key = typeof input.key === 'string' ? input.key : 'Enter';
          await dispatchCdpKey(key, targetId, cdpPort);
        } else if (action === 'scroll') {
          const sx = cx ?? 640;
          const sy = cy ?? 400;
          const deltaX = typeof input.deltaX === 'number' ? input.deltaX : 0;
          const deltaY = typeof input.deltaY === 'number' ? input.deltaY : 320;
          const cdp = await requireCdp();
          await cdp(
            'Input.dispatchMouseEvent',
            { type: 'mouseWheel', x: sx, y: sy, deltaX, deltaY },
            targetId,
            cdpPort,
          );
        } else {
          return makeFail('ACTION_BLOCKED', `Unsupported ui_act action: ${action}`);
        }

        let delta: ToolDelta = { settled: true };
        if (input.returnDelta !== false) {
          const isComboboxFill =
            action === 'fill' &&
            (resolvedNode?.role === 'combobox' ||
              resolvedNode?.role === 'searchbox' ||
              resolvedNode?.tag === 'input');
          const after = await evalPage<{ url: string; title: string }>(
            `(${CDP_POST_ACTION_SETTLE_EXPRESSION})(${JSON.stringify(isComboboxFill)})`,
            targetId,
            cdpPort,
          ).catch(() => null);
          if (after) {
            delta = {
              settled: true,
              ...(before && after.value.url !== before.value.url ? { urlChanged: after.value.url } : {}),
              ...(before && after.value.title !== before.value.title ? { titleChanged: after.value.title } : {}),
            };
          }
        }

        return makeOk(
          {
            action,
            channel: 'cdp',
            ...(cdpPort !== undefined ? { cdpPort } : {}),
            ...(targetId ? { targetId } : {}),
            ...(effectiveRef ? { ref: effectiveRef } : {}),
            ...(reqQuery ? { matchedQuery: reqQuery } : {}),
            ...(cx !== undefined && cy !== undefined ? { x: cx, y: cy } : {}),
            ...(resolvedNode ? { targetLabel: resolvedNode.name || resolvedNode.tag } : {}),
          },
          delta,
        );
      }

      if (tool === 'ui_pointer') {
        const action = String(input.action ?? '');
        const reqChannel = typeof input.channel === 'string' ? input.channel : 'auto';
        const rawCoordSpace = input.coordinateSpace ?? input.coordinate_space;
        const reqCoordSpace = typeof rawCoordSpace === 'string' ? rawCoordSpace : 'desktop';
        const reqApp = typeof input.app === 'string' ? input.app : undefined;
        const rawWinId = input.windowId ?? input.window_id;
        const reqWindowId = typeof rawWinId === 'string' ? rawWinId : undefined;
        const parsedPort = parseOptionalCdpPortInput(input.cdpPort ?? input.cdp_port);
        if (parsedPort.error) return makeFail('ACTION_BLOCKED', parsedPort.error);
        const reqCdpPort = parsedPort.port;
        const rawTargetId = input.targetId ?? input.target_id;
        let targetId = typeof rawTargetId === 'string' ? rawTargetId : undefined;
        const firstNum = (...vals: unknown[]): number | undefined => {
          for (const v of vals) {
            if (typeof v === 'number' && Number.isFinite(v)) return v;
          }
          return undefined;
        };
        const inX = firstNum(input.x, input.startX, input.start_x, input.fromX, input.from_x, input.x1);
        const inY = firstNum(input.y, input.startY, input.start_y, input.fromY, input.from_y, input.y1);
        let x = inX ?? 0;
        let y = inY ?? 0;
        let endX = firstNum(input.endX, input.end_x, input.toX, input.to_x, input.x2);
        let endY = firstNum(input.endY, input.end_y, input.toY, input.to_y, input.y2);
        if (action === 'drag' && (inX === undefined || inY === undefined || endX === undefined || endY === undefined)) {
          return makeFail(
            'ACTION_BLOCKED',
            'drag requires numeric start and end coordinates: x, y, endX, endY',
          );
        }
        const button = (input.button === 'right' || input.button === 'middle' ? input.button : 'left') as Button;
        const wantCdp = reqChannel === 'cdp' || Boolean(targetId) || reqCdpPort !== undefined;
        let ptrWinOrigin: { x: number; y: number } | undefined;
        let ptrOriginWinId: string | undefined;
        if (!wantCdp && reqCoordSpace === 'window' && action !== 'key') {
          const originRes = await resolveWindowOriginForCoords('window', {
            windowId: reqWindowId,
            app: reqApp,
          });
          if (originRes.error || !originRes.win) {
            return makeFail('WINDOW_NOT_FOUND', originRes.error ?? 'Window not found for coordinateSpace="window"');
          }
          ptrWinOrigin = { x: originRes.win.x, y: originRes.win.y };
          ptrOriginWinId = originRes.win.key;
          if (inX !== undefined) x = Math.round(ptrWinOrigin.x + x);
          if (inY !== undefined) y = Math.round(ptrWinOrigin.y + y);
          if (endX !== undefined) endX = Math.round(ptrWinOrigin.x + endX);
          if (endY !== undefined) endY = Math.round(ptrWinOrigin.y + endY);
        }
        if (wantCdp && shadow && (reqWindowId || reqApp)) {
          await shadow.ensureConnected().catch(() => null);
        }
        const matchedPtrWin =
          wantCdp && shadow && (reqWindowId || reqApp)
            ? findMatchingWindow({ windowId: reqWindowId, app: reqApp })
            : undefined;
        const ptrCdpRoute = wantCdp
          ? resolveCdpRoute(reqApp, matchedPtrWin, reqCdpPort)
          : { useCdp: false };
        const ptrCdpPort = reqCdpPort ?? ptrCdpRoute.cdpPort;

        if (action === 'stroke') {
          const rawStrokes = normalizeStrokesInput(input);
          const strokes =
            ptrWinOrigin
              ? rawStrokes.map((s) =>
                  s.map((p) => ({
                    x: Math.round(ptrWinOrigin!.x + p.x),
                    y: Math.round(ptrWinOrigin!.y + p.y),
                  })),
                )
              : rawStrokes;
          if (strokes.length === 0) {
            return makeFail(
              'ACTION_BLOCKED',
              'stroke requires non-empty points ([{x,y}, ...]) or strokes ([[{x,y}, ...], ...])',
            );
          }
          const stepDelayMs =
            typeof input.stepDelayMs === 'number'
              ? Math.max(0, Math.min(Math.round(input.stepDelayMs), 60))
              : 6;

          const emitSingleStrokeHighlight = (
            stroke: Array<{ x: number; y: number }>,
            estDurationMs: number,
            opts?: { windowKey?: string; offsetX?: number; offsetY?: number },
          ) => {
            if (!stroke.length) return;
            const ox = opts?.offsetX ?? 0;
            const oy = opts?.offsetY ?? 0;
            const shifted = ox !== 0 || oy !== 0
              ? stroke.map((p) => ({ x: p.x + ox, y: p.y + oy }))
              : stroke;
            let sMinX = Infinity;
            let sMinY = Infinity;
            let sMaxX = -Infinity;
            let sMaxY = -Infinity;
            for (const p of shifted) {
              if (p.x < sMinX) sMinX = p.x;
              if (p.y < sMinY) sMinY = p.y;
              if (p.x > sMaxX) sMaxX = p.x;
              if (p.y > sMaxY) sMaxY = p.y;
            }
            if (!Number.isFinite(sMinX) || !Number.isFinite(sMinY)) return;
            const sampledPoints = sampleStrokeHighlightPoints([shifted], 36);
            hooks?.onHighlight?.({
              x: Math.max(0, Math.round(sMinX - 6)),
              y: Math.max(0, Math.round(sMinY - 6)),
              width: Math.max(24, Math.round(sMaxX - sMinX + 12)),
              height: Math.max(24, Math.round(sMaxY - sMinY + 12)),
              ...(opts?.windowKey ? { windowKey: opts.windowKey } : {}),
              kind: sampledPoints.length >= 2 ? 'stroke' : 'click',
              ...(sampledPoints.length > 0
                ? { from: sampledPoints[0], to: sampledPoints[sampledPoints.length - 1] }
                : {}),
              ...(sampledPoints.length >= 2 ? { points: sampledPoints } : {}),
              durationMs: estDurationMs,
            });
          };

          if (shadow && !wantCdp) {
            const firstPt = strokes[0]?.[0];
            const focused = await focusWindowForCompositorPointer(
              { windowId: reqWindowId, app: reqApp, existingWinKey: ptrOriginWinId },
              firstPt,
              Boolean(ptrWinOrigin),
            );
            const effectiveStrokes =
              focused.dx !== 0 || focused.dy !== 0
                ? strokes.map((s) =>
                    s.map((p) => ({
                      x: Math.round(p.x + focused.dx),
                      y: Math.round(p.y + focused.dy),
                    })),
                  )
                : strokes;
            let emittedAnyStrokeHighlight = false;
            const res = await shadow.pointerStroke(effectiveStrokes, {
              button,
              stepDelayMs,
              onStrokeStart: (stroke, _idx, estDurationMs) => {
                emittedAnyStrokeHighlight = true;
                emitSingleStrokeHighlight(stroke, estDurationMs, {
                  windowKey: focused.win?.key,
                });
              },
            });
            if (!emittedAnyStrokeHighlight && effectiveStrokes.length > 0) {
              emitSingleStrokeHighlight(effectiveStrokes[0], 600, {
                windowKey: focused.win?.key,
              });
            }
            return makeOk({
              action: 'stroke',
              channel: 'compositor',
              ...(focused.win ? { windowId: focused.win.key } : {}),
              strokeCount: res.strokeCount,
              pointCount: res.pointCount,
              eventCount: res.eventCount,
            });
          }

          // CDP stroke dispatch: mouseMoved -> mousePressed -> interpolated mouseMoved (buttons:1) -> mouseReleased
          targetId = await resolveCdpTargetId(targetId, ptrCdpRoute, {
            app: reqApp,
            win: matchedPtrWin,
          });
          const cdpStrokeWin = await focusWindowForCdpTarget(targetId, ptrCdpPort, {
            windowId: reqWindowId,
            app: reqApp,
            win: matchedPtrWin,
          });
          const cdp = await requireCdp();
          const buttonsMask = button === 'right' ? 2 : button === 'middle' ? 4 : 1;
          let pointCount = 0;
          let eventCount = 0;
          for (const stroke of strokes) {
            let segSteps = 0;
            for (let i = 1; i < stroke.length; i += 1) {
              const segDist = Math.hypot(stroke[i].x - stroke[i - 1].x, stroke[i].y - stroke[i - 1].y);
              segSteps += Math.max(1, Math.min(10, Math.ceil(segDist / 16)));
            }
            const estStrokeMs = Math.max(240, Math.min(2400, segSteps * Math.max(6, stepDelayMs) + 120));
            emitSingleStrokeHighlight(stroke, estStrokeMs, {
              windowKey: cdpStrokeWin?.key,
              offsetX: cdpStrokeWin?.x ?? 0,
              offsetY: cdpStrokeWin?.y ?? 0,
            });
            pointCount += stroke.length;
            let prev = stroke[0];
            if (stepDelayMs === 0 && vm?.cdpBatch) {
              const batchCmds: CdpBatchCommand[] = [
                {
                  method: 'Input.dispatchMouseEvent',
                  params: { type: 'mouseMoved', x: prev.x, y: prev.y, button: 'none', buttons: 0 },
                },
                {
                  method: 'Input.dispatchMouseEvent',
                  params: {
                    type: 'mousePressed',
                    x: prev.x,
                    y: prev.y,
                    button,
                    buttons: buttonsMask,
                    clickCount: 1,
                  },
                },
              ];
              if (stroke.length === 1) {
                batchCmds.push({
                  method: 'Input.dispatchMouseEvent',
                  params: { type: 'mouseMoved', x: prev.x + 1, y: prev.y, button, buttons: buttonsMask },
                });
              } else {
                for (let i = 1; i < stroke.length; i += 1) {
                  const next = stroke[i];
                  const dist = Math.hypot(next.x - prev.x, next.y - prev.y);
                  const steps = Math.max(1, Math.min(10, Math.ceil(dist / 16)));
                  for (let s = 1; s <= steps; s += 1) {
                    const t = s / steps;
                    const ix = Math.round(prev.x + (next.x - prev.x) * t);
                    const iy = Math.round(prev.y + (next.y - prev.y) * t);
                    batchCmds.push({
                      method: 'Input.dispatchMouseEvent',
                      params: { type: 'mouseMoved', x: ix, y: iy, button, buttons: buttonsMask },
                    });
                  }
                  prev = next;
                }
              }
              const last = stroke[stroke.length - 1];
              batchCmds.push({
                method: 'Input.dispatchMouseEvent',
                params: { type: 'mouseReleased', x: last.x, y: last.y, button, buttons: 0, clickCount: 1 },
              });
              await cdpBatchOrSequential(batchCmds, targetId, ptrCdpPort);
              eventCount += batchCmds.length;
            } else {
              await cdp(
                'Input.dispatchMouseEvent',
                { type: 'mouseMoved', x: prev.x, y: prev.y, button: 'none', buttons: 0 },
                targetId,
                ptrCdpPort,
              );
              await cdp(
                'Input.dispatchMouseEvent',
                { type: 'mousePressed', x: prev.x, y: prev.y, button, buttons: buttonsMask, clickCount: 1 },
                targetId,
                ptrCdpPort,
              );
              eventCount += 2;
              if (stroke.length === 1) {
                await cdp(
                  'Input.dispatchMouseEvent',
                  { type: 'mouseMoved', x: prev.x + 1, y: prev.y, button, buttons: buttonsMask },
                  targetId,
                  ptrCdpPort,
                );
                eventCount += 1;
              } else {
                for (let i = 1; i < stroke.length; i += 1) {
                  const next = stroke[i];
                  const dist = Math.hypot(next.x - prev.x, next.y - prev.y);
                  const steps = Math.max(1, Math.min(10, Math.ceil(dist / 16)));
                  for (let s = 1; s <= steps; s += 1) {
                    const t = s / steps;
                    const ix = Math.round(prev.x + (next.x - prev.x) * t);
                    const iy = Math.round(prev.y + (next.y - prev.y) * t);
                    await cdp(
                      'Input.dispatchMouseEvent',
                      { type: 'mouseMoved', x: ix, y: iy, button, buttons: buttonsMask },
                      targetId,
                      ptrCdpPort,
                    );
                    eventCount += 1;
                    if (stepDelayMs > 0) {
                      await new Promise((r) => setTimeout(r, stepDelayMs));
                    }
                  }
                  prev = next;
                }
              }
              const last = stroke[stroke.length - 1];
              await cdp(
                'Input.dispatchMouseEvent',
                { type: 'mouseReleased', x: last.x, y: last.y, button, buttons: 0, clickCount: 1 },
                targetId,
                ptrCdpPort,
              );
              eventCount += 1;
            }
          }
          return makeOk({
            action: 'stroke',
            channel: 'cdp',
            ...(ptrCdpPort !== undefined ? { cdpPort: ptrCdpPort } : {}),
            strokeCount: strokes.length,
            pointCount,
            eventCount,
          });
        }

        const emitPointerHighlight = (opts?: { windowKey?: string; offsetX?: number; offsetY?: number }) => {
          const ox = opts?.offsetX ?? 0;
          const oy = opts?.offsetY ?? 0;
          if (action === 'drag' && inX !== undefined && inY !== undefined) {
            const sx = x + ox;
            const sy = y + oy;
            const ex = (endX ?? x) + ox;
            const ey = (endY ?? y) + oy;
            const minX = Math.min(sx, ex);
            const minY = Math.min(sy, ey);
            const maxX = Math.max(sx, ex);
            const maxY = Math.max(sy, ey);
            const dist = Math.hypot(ex - sx, ey - sy);
            const dragSteps = Math.max(4, Math.min(12, Math.ceil(dist / 24)));
            const dragDurationMs = Math.max(260, Math.min(900, 50 + dragSteps * 20));
            hooks?.onHighlight?.({
              x: Math.max(0, Math.round(minX - 6)),
              y: Math.max(0, Math.round(minY - 6)),
              width: Math.max(24, Math.round(maxX - minX + 12)),
              height: Math.max(24, Math.round(maxY - minY + 12)),
              ...(opts?.windowKey ? { windowKey: opts.windowKey } : {}),
              kind: 'drag',
              from: { x: Math.round(sx), y: Math.round(sy) },
              to: { x: Math.round(ex), y: Math.round(ey) },
              durationMs: dragDurationMs,
            });
          } else if (action !== 'key' && (inX !== undefined || inY !== undefined)) {
            const hx = x + ox;
            const hy = y + oy;
            hooks?.onHighlight?.({
              x: Math.max(0, Math.round(hx - 18)),
              y: Math.max(0, Math.round(hy - 18)),
              width: 36,
              height: 36,
              ...(opts?.windowKey ? { windowKey: opts.windowKey } : {}),
              kind: action === 'move' ? 'move' : 'click',
              to: { x: Math.round(hx), y: Math.round(hy) },
            });
          }
        };

        if (shadow && !wantCdp) {
          const hasCoords = inX !== undefined || inY !== undefined;
          const focused = await focusWindowForCompositorPointer(
            { windowId: reqWindowId, app: reqApp, existingWinKey: ptrOriginWinId },
            action !== 'key' && hasCoords ? { x, y } : undefined,
            Boolean(ptrWinOrigin),
          );
          if (focused.dx !== 0 || focused.dy !== 0) {
            x = Math.round(x + focused.dx);
            y = Math.round(y + focused.dy);
            if (endX !== undefined) endX = Math.round(endX + focused.dx);
            if (endY !== undefined) endY = Math.round(endY + focused.dy);
          }
          emitPointerHighlight({ windowKey: focused.win?.key });
          const trackDelta = action === 'click' || action === 'dblclick' || action === 'key';
          const ptrWindowsBefore = trackDelta ? shadow.windows() : [];

          await shadow.pointerAction({
            action: action as 'move' | 'click' | 'dblclick' | 'down' | 'up' | 'wheel' | 'drag' | 'key',
            x,
            y,
            endX,
            endY,
            button,
            deltaX: typeof input.deltaX === 'number' ? input.deltaX : undefined,
            deltaY: typeof input.deltaY === 'number' ? input.deltaY : undefined,
            key: typeof input.key === 'string' ? input.key : undefined,
          });

          const ptrWindowDelta = trackDelta
            ? await waitForWindowDelta(ptrWindowsBefore, 140)
            : undefined;

          return makeOk({
            action,
            channel: 'compositor',
            x,
            y,
            ...(endX !== undefined ? { endX } : {}),
            ...(endY !== undefined ? { endY } : {}),
            ...(ptrWinOrigin ? { coordinateSpace: 'window', windowOrigin: ptrWinOrigin, windowId: ptrOriginWinId } : {}),
            ...(!ptrWinOrigin && focused.win ? { windowId: focused.win.key } : {}),
            ...(ptrWindowDelta ? { windowDelta: ptrWindowDelta } : {}),
          });
        }

        targetId = await resolveCdpTargetId(targetId, ptrCdpRoute, {
          app: reqApp,
          win: matchedPtrWin,
        });
        const cdpPtrWin = await focusWindowForCdpTarget(targetId, ptrCdpPort, {
          windowId: reqWindowId,
          app: reqApp,
          win: matchedPtrWin,
        });
        emitPointerHighlight({
          windowKey: cdpPtrWin?.key,
          offsetX: cdpPtrWin?.x ?? 0,
          offsetY: cdpPtrWin?.y ?? 0,
        });
        const cdp = await requireCdp();
        if (action === 'move') {
          await cdp(
            'Input.dispatchMouseEvent',
            { type: 'mouseMoved', x, y, button: 'none' },
            targetId,
            ptrCdpPort,
          );
        } else if (action === 'click') {
          await dispatchCdpClick(x, y, button as 'left' | 'right' | 'middle', 1, targetId, ptrCdpPort);
        } else if (action === 'dblclick') {
          await dispatchCdpClick(x, y, button as 'left' | 'right' | 'middle', 2, targetId, ptrCdpPort);
        } else if (action === 'down') {
          await cdp(
            'Input.dispatchMouseEvent',
            { type: 'mousePressed', x, y, button, clickCount: 1 },
            targetId,
            ptrCdpPort,
          );
        } else if (action === 'up') {
          await cdp(
            'Input.dispatchMouseEvent',
            { type: 'mouseReleased', x, y, button, clickCount: 1 },
            targetId,
            ptrCdpPort,
          );
        } else if (action === 'drag') {
          const ex = Math.round(endX ?? x);
          const ey = Math.round(endY ?? y);
          const buttonsMask = button === 'right' ? 2 : button === 'middle' ? 4 : 1;
          const dist = Math.hypot(ex - x, ey - y);
          const steps = Math.max(4, Math.min(12, Math.ceil(dist / 24)));
          await cdp(
            'Input.dispatchMouseEvent',
            { type: 'mouseMoved', x, y, button: 'none', buttons: 0, pointerType: 'mouse' },
            targetId,
            ptrCdpPort,
          );
          await cdp(
            'Input.dispatchMouseEvent',
            { type: 'mousePressed', x, y, button, buttons: buttonsMask, clickCount: 1, pointerType: 'mouse' },
            targetId,
            ptrCdpPort,
          );
          await new Promise((r) => setTimeout(r, 25));
          for (let s = 1; s <= steps; s += 1) {
            const t = s / steps;
            await cdp(
              'Input.dispatchMouseEvent',
              {
                type: 'mouseMoved',
                x: Math.round(x + (ex - x) * t),
                y: Math.round(y + (ey - y) * t),
                button,
                buttons: buttonsMask,
                pointerType: 'mouse',
              },
              targetId,
              ptrCdpPort,
            );
            await new Promise((r) => setTimeout(r, 12));
          }
          await new Promise((r) => setTimeout(r, 25));
          await cdp(
            'Input.dispatchMouseEvent',
            { type: 'mouseReleased', x: ex, y: ey, button, buttons: 0, clickCount: 1, pointerType: 'mouse' },
            targetId,
            ptrCdpPort,
          );
        } else if (action === 'wheel') {
          const deltaX = typeof input.deltaX === 'number' ? input.deltaX : 0;
          const deltaY = typeof input.deltaY === 'number' ? input.deltaY : 240;
          await cdp(
            'Input.dispatchMouseEvent',
            { type: 'mouseWheel', x, y, deltaX, deltaY },
            targetId,
            ptrCdpPort,
          );
        } else if (action === 'key') {
          const key = typeof input.key === 'string' ? input.key : '';
          if (!key) return makeFail('ACTION_BLOCKED', 'key is required for ui_pointer key action');
          await dispatchCdpKey(key, targetId, ptrCdpPort);
        } else {
          return makeFail('ACTION_BLOCKED', `Unsupported ui_pointer action: ${action}`);
        }
        return makeOk({
          action,
          channel: 'cdp',
          ...(ptrCdpPort !== undefined ? { cdpPort: ptrCdpPort } : {}),
          x,
          y,
        });
      }

      if (tool === 'ui_type') {
        const text = typeof input.text === 'string' ? input.text : '';
        const reqChannel = typeof input.channel === 'string' ? input.channel : 'auto';
        let targetId = typeof input.targetId === 'string' ? input.targetId : undefined;
        const app = typeof input.app === 'string' ? input.app : undefined;
        const windowId = typeof input.windowId === 'string' ? input.windowId : undefined;
        const parsedPort = parseOptionalCdpPortInput(input.cdpPort);
        if (parsedPort.error) return makeFail('ACTION_BLOCKED', parsedPort.error);
        const reqCdpPort = parsedPort.port;
        let activeWin: ReturnType<ShadowCompositor['findWindow']>;

        if (
          shadow &&
          (reqChannel === 'compositor' || (!targetId && reqCdpPort === undefined && reqChannel !== 'cdp'))
        ) {
          await shadow.ensureConnected();
          activeWin = findMatchingWindow({ windowId, app });
          if (windowId || app) {
            if (!activeWin) {
              return makeFail('WINDOW_NOT_FOUND', `Window not found (${windowId ?? app})`);
            }
            activeWin = await shadow.windowAction({ windowId: activeWin.key }, 'focus');
          }
          const typeRoute = resolveCdpRoute(app, activeWin, reqCdpPort);
          if (reqChannel === 'compositor' || !typeRoute.useCdp) {
            if (input.clear === true) {
              await shadow.pointerAction({ action: 'key', key: 'ControlLeft+KeyA' });
              await shadow.pointerAction({ action: 'key', key: 'Backspace' });
            }
            const res = await shadow.typeText(text, {
              pressEnter: Boolean(input.pressEnter),
              clipboardCopy: vm?.setGuestClipboard ? (t) => vm.setGuestClipboard!(t) : undefined,
              terminalPaste: (activeWin?.appId ?? '').toLowerCase().includes('foot'),
              windowKey: activeWin?.key,
            });
            return makeOk({
              channel: 'compositor',
              method: res.method,
              windowId: activeWin?.key ?? null,
              typedLength: text.length,
              cleared: Boolean(input.clear),
              pressEnter: Boolean(input.pressEnter),
            });
          }
        } else if (shadow && (windowId || app)) {
          await shadow.ensureConnected().catch(() => null);
          activeWin = findMatchingWindow({ windowId, app });
        }

        const cdpRoute = resolveCdpRoute(app, activeWin, reqCdpPort);
        const typeCdpPort = reqCdpPort ?? cdpRoute.cdpPort;
        targetId = await resolveCdpTargetId(targetId, cdpRoute, { app, win: activeWin });
        await focusWindowForCdpTarget(targetId, typeCdpPort, {
          windowId,
          app,
          win: activeWin,
        });
        const cdp = await requireCdp();
        if (input.clear === true) {
          await evalPage(
            `(() => { const el = document.activeElement; if (el && 'value' in el) { el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); } })()`,
            targetId,
            typeCdpPort,
          ).catch(() => null);
          await dispatchCdpKey('Control+A', targetId, typeCdpPort);
          await dispatchCdpKey('Backspace', targetId, typeCdpPort);
        }
        const cdpLines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
        for (let i = 0; i < cdpLines.length; i += 1) {
          if (cdpLines[i].length > 0) {
            await cdp('Input.insertText', { text: cdpLines[i] }, targetId, typeCdpPort);
          }
          if (i < cdpLines.length - 1) {
            await dispatchCdpKey('Enter', targetId, typeCdpPort);
          }
        }
        if (input.pressEnter) {
          await dispatchCdpKey('Enter', targetId, typeCdpPort);
        }
        return makeOk({
          channel: 'cdp',
          ...(typeCdpPort !== undefined ? { cdpPort: typeCdpPort } : {}),
          ...(targetId ? { targetId } : {}),
          typedLength: text.length,
          pressEnter: Boolean(input.pressEnter),
        });
      }

      if (tool === 'ui_screenshot') {
        let targetId = typeof input.targetId === 'string' ? input.targetId : undefined;
        const windowId = typeof input.windowId === 'string' ? input.windowId : undefined;
        const app = typeof input.app === 'string' ? input.app : undefined;
        const parsedPort = parseOptionalCdpPortInput(input.cdpPort);
        if (parsedPort.error) return makeFail('ACTION_BLOCKED', parsedPort.error);
        const reqCdpPort = parsedPort.port;
        const explicitScope = typeof input.scope === 'string' ? input.scope : undefined;
        const scope =
          explicitScope ??
          (targetId || reqCdpPort !== undefined || input.fullPage
            ? 'cdp'
            : windowId || app
              ? 'window'
              : shadow
                ? 'desktop'
                : 'cdp');

        if (shadow && (scope === 'desktop' || scope === 'window')) {
          await shadow.ensureConnected().catch(() => null);
          let winRef: string | undefined;
          let winBounds: { x: number; y: number; width: number; height: number } | undefined;
          let fallbackToCdp = false;
          if (scope === 'window') {
            const win = findMatchingWindow({ windowId, app });
            if (!win) {
              const implicitCdp = !explicitScope && !windowId && resolveCdpRoute(app, undefined, reqCdpPort).useCdp;
              if (implicitCdp) {
                fallbackToCdp = true;
              } else {
                return makeFail('WINDOW_NOT_FOUND', `Window not found (${windowId ?? app ?? 'active'})`);
              }
            } else {
              winRef = win.key;
              winBounds = { x: win.x, y: win.y, width: win.width, height: win.height };
            }
          }
          if (!fallbackToCdp) {
            const rawSaveAs = typeof input.saveAs === 'string' ? input.saveAs.trim() : '';
            const explicitFormat =
              input.format === 'png' || input.format === 'jpeg' ? input.format : undefined;
            const shadowMaskRects = collectShadowSensitiveRects(scope, winRef, winBounds);
            const wantsPng =
              shadowMaskRects.length > 0 ||
              explicitFormat === 'png' ||
              rawSaveAs.toLowerCase().endsWith('.png');
            const quality =
              typeof input.quality === 'number' && Number.isFinite(input.quality)
                ? Math.max(40, Math.min(95, Math.round(input.quality)))
                : 82;
            const region = parseRegionInput(input.region);
            let finalData: Buffer;
            let finalMime: 'image/jpeg' | 'image/png';
            let finalWidth: number;
            let finalHeight: number;
            let croppedRegion: CropRegion | undefined;
            let fullWidth: number | undefined;
            let fullHeight: number | undefined;
            let redactedCount = 0;
            if (shadowMaskRects.length > 0 && !region) {
              const raw = await shadow.screenshotPng(winRef);
              const redacted = redactPngRegions(raw.png, shadowMaskRects);
              finalData = redacted.png;
              finalMime = 'image/png';
              finalWidth = raw.width;
              finalHeight = raw.height;
              redactedCount = redacted.redactedCount;
            } else {
              const shot = await captureShadowImage(winRef, {
                format: wantsPng ? 'png' : 'jpeg',
                quality,
                region,
              });
              finalData = shot.data;
              finalMime = shot.mimeType;
              finalWidth = shot.width;
              finalHeight = shot.height;
              croppedRegion = shot.croppedRegion;
              fullWidth = shot.fullWidth;
              fullHeight = shot.fullHeight;
              if (shadowMaskRects.length > 0 && finalMime === 'image/png') {
                const adjRects = croppedRegion
                  ? shadowMaskRects.map((r) => ({
                      x: r.x - croppedRegion!.x,
                      y: r.y - croppedRegion!.y,
                      width: r.width,
                      height: r.height,
                    }))
                  : shadowMaskRects;
                const redacted = redactPngRegions(finalData, adjRects);
                finalData = redacted.png;
                redactedCount = redacted.redactedCount;
              }
            }
            const dataBase64 = finalData.toString('base64');
            const savedPath = rawSaveAs ? await saveOutPng(finalData, rawSaveAs) : undefined;
            const regionHint = croppedRegion
              ? `Cropped region (${croppedRegion.x}, ${croppedRegion.y}, ${croppedRegion.width}x${croppedRegion.height}) from ${fullWidth}x${fullHeight}; add croppedRegion.x/y to translate coordinates back.`
              : undefined;
            const windowHint =
              scope === 'window' && winRef
                ? `Coordinates measured on this window image are window-relative; pass coordinateSpace="window" with windowId="${winRef}" in ui_pointer/ui_act, or add bounds.x/bounds.y for desktop coordinates.`
                : undefined;
            const coordinateHint = [windowHint, regionHint].filter(Boolean).join(' ') || undefined;
            return makeOk({
              mimeType: finalMime,
              scope,
              coordinateSpace: scope === 'window' ? 'window_pixels' : 'desktop_pixels',
              windowId: winRef ?? null,
              ...(winBounds ? { bounds: winBounds } : {}),
              ...(croppedRegion
                ? {
                    croppedRegion,
                    fullWidth,
                    fullHeight,
                  }
                : {}),
              ...(coordinateHint ? { coordinateHint } : {}),
              width: finalWidth,
              height: finalHeight,
              dataBase64,
              bytes: finalData.length,
              ...(redactedCount > 0 ? { redactedRegions: redactedCount } : {}),
              ...(savedPath ? { savedPath } : {}),
            });
          }
        }

        if (shadow && (windowId || app)) {
          await shadow.ensureConnected().catch(() => null);
        }
        const matchedShotWin =
          shadow && (windowId || app) ? findMatchingWindow({ windowId, app }) : undefined;
        const shotCdpRoute = resolveCdpRoute(app, matchedShotWin, reqCdpPort);
        const shotCdpPort = reqCdpPort ?? shotCdpRoute.cdpPort;
        targetId = await resolveCdpTargetId(targetId, shotCdpRoute, { app, win: matchedShotWin });
        const cdp = await requireCdp();
        const rawCdpSaveAs = typeof input.saveAs === 'string' ? input.saveAs.trim() : '';
        const cdpWantsPng =
          input.format === 'png' ||
          rawCdpSaveAs.toLowerCase().endsWith('.png') ||
          (input.format === undefined && rawCdpSaveAs.length > 0 && !/\.jpe?g$/i.test(rawCdpSaveAs));
        const cdpFormat: 'png' | 'jpeg' = cdpWantsPng ? 'png' : 'jpeg';
        const cdpQuality =
          typeof input.quality === 'number' && Number.isFinite(input.quality)
            ? Math.max(40, Math.min(95, Math.round(input.quality)))
            : 82;
        const cdpRegion = parseRegionInput(input.region);
        const [shot, vpEval] = await Promise.all([
          cdp<{ data?: string }>(
            'Page.captureScreenshot',
            {
              format: cdpFormat,
              ...(cdpFormat === 'jpeg' ? { quality: cdpQuality } : {}),
              ...(cdpRegion
                ? { clip: { x: cdpRegion.x, y: cdpRegion.y, width: cdpRegion.width, height: cdpRegion.height, scale: 1 } }
                : {}),
              ...(input.fullPage ? { captureBeyondViewport: true } : {}),
            },
            targetId,
            shotCdpPort,
          ),
          evalPage<{
            width: number;
            height: number;
            dpr: number;
            sensitiveRects?: RedactRect[];
          }>(
            `(() => {
              const dpr = window.devicePixelRatio || 1;
              const re = /(^|[\\s_\\-./:])(pass(word|wd|code|phrase)?|secret|api[_-]?key|access[_-]?token|auth[_-]?token|private[_-]?key|client[_-]?secret|cvv|cvc|otp|totp|pin)($|[\\s_\\-./:])/i;
              const acSet = new Set(['current-password','new-password','one-time-code','cc-number','cc-csc']);
              const rects = [];
              const fullPage = ${Boolean(input.fullPage)};
              const sx = fullPage ? (window.scrollX || 0) : 0;
              const sy = fullPage ? (window.scrollY || 0) : 0;
              for (const el of document.querySelectorAll('input,textarea,[data-hi0-secret],[data-secret="true"]')) {
                const style = window.getComputedStyle(el);
                if (style.display === 'none' || style.visibility === 'hidden') continue;
                const r = el.getBoundingClientRect();
                if (r.width <= 0 || r.height <= 0) continue;
                const tag = el.tagName.toLowerCase();
                const t = tag === 'input' ? (el.getAttribute('type') || 'text').toLowerCase() : '';
                if (tag === 'input' && (t === 'button' || t === 'submit' || t === 'reset' || t === 'checkbox' || t === 'radio' || t === 'file' || t === 'hidden')) continue;
                const ac = (el.getAttribute('autocomplete') || '').toLowerCase().split(/\\s+/);
                const dataSecret = el.hasAttribute('data-hi0-secret') || (el.getAttribute('data-secret') || '').toLowerCase() === 'true';
                const hit = dataSecret || t === 'password' || ac.some((x) => acSet.has(x)) || [el.getAttribute('name'), el.id, el.getAttribute('aria-label'), el.getAttribute('placeholder')].filter(Boolean).some((s) => re.test(String(s)));
                if (hit) {
                  rects.push({ x: (r.left + sx) * dpr, y: (r.top + sy) * dpr, width: r.width * dpr, height: r.height * dpr });
                }
              }
              return { width: window.innerWidth || 0, height: window.innerHeight || 0, dpr, sensitiveRects: rects };
            })()`,
            targetId,
            shotCdpPort,
          ).catch(() => null),
        ]);
        if (!shot.ok || !shot.result?.data) {
          return makeFail('SEMANTIC_UNAVAILABLE', shot.error ?? 'Failed to capture screenshot');
        }
        let cdpFinalFormat: 'png' | 'jpeg' = cdpFormat;
        let finalImgBuf: Buffer = Buffer.from(shot.result.data, 'base64');
        const cdpSensitiveRects = Array.isArray(vpEval?.value?.sensitiveRects)
          ? vpEval!.value.sensitiveRects
          : [];
        let redactedCount = 0;
        if (cdpSensitiveRects.length > 0) {
          // Ensure PNG bytes when redacting sensitive inputs so pixel masking is exact
          let rawPngBuf = finalImgBuf;
          if (cdpFinalFormat !== 'png') {
            const pngRetry = await cdp<{ data?: string }>(
              'Page.captureScreenshot',
              {
                format: 'png',
                ...(cdpRegion
                  ? { clip: { x: cdpRegion.x, y: cdpRegion.y, width: cdpRegion.width, height: cdpRegion.height, scale: 1 } }
                  : {}),
                ...(input.fullPage ? { captureBeyondViewport: true } : {}),
              },
              targetId,
              shotCdpPort,
            );
            if (pngRetry.ok && pngRetry.result?.data) {
              rawPngBuf = Buffer.from(pngRetry.result.data, 'base64');
              cdpFinalFormat = 'png';
            }
          }
          if (cdpFinalFormat === 'png') {
            const redacted = redactPngRegions(rawPngBuf, cdpSensitiveRects);
            finalImgBuf = redacted.png;
            redactedCount = redacted.redactedCount;
          }
        }
        const savedPath = rawCdpSaveAs ? await saveOutPng(finalImgBuf, rawCdpSaveAs) : undefined;
        const vp = vpEval?.value && vpEval.value.width > 0 ? vpEval.value : undefined;
        return makeOk({
          mimeType: cdpFinalFormat === 'jpeg' ? 'image/jpeg' : 'image/png',
          scope: 'cdp',
          coordinateSpace: input.fullPage ? 'cdp_full_page' : 'cdp_viewport',
          targetId: shot.targetId ?? targetId ?? null,
          ...(shotCdpPort !== undefined ? { cdpPort: shotCdpPort } : {}),
          ...(vp ? { viewport: { width: vp.width, height: vp.height }, devicePixelRatio: vp.dpr } : {}),
          ...(cdpRegion ? { croppedRegion: cdpRegion } : {}),
          ...(matchedShotWin
            ? { bounds: { x: matchedShotWin.x, y: matchedShotWin.y, width: matchedShotWin.width, height: matchedShotWin.height } }
            : {}),
          dataBase64: finalImgBuf.toString('base64'),
          bytes: finalImgBuf.length,
          ...(redactedCount > 0 ? { redactedRegions: redactedCount } : {}),
          ...(savedPath ? { savedPath } : {}),
        });
      }

      if (tool === 'ui_wait') {
        let targetId = typeof input.targetId === 'string' ? input.targetId : undefined;
        const reqApp = typeof input.app === 'string' ? input.app : undefined;
        const parsedPort = parseOptionalCdpPortInput(input.cdpPort);
        if (parsedPort.error) return makeFail('ACTION_BLOCKED', parsedPort.error);
        const reqCdpPort = parsedPort.port;
        const timeoutMs = Math.max(100, Math.min(Number(input.timeoutMs ?? 5000), 30_000));
        if (typeof input.ms === 'number' && input.ms > 0) {
          const waitMs = Math.min(input.ms, 30_000);
          await new Promise((r) => setTimeout(r, waitMs));
          return makeOk({ waitedMs: waitMs }, { settled: true });
        }
        const waitWin =
          typeof input.window === 'string'
            ? input.window
            : typeof input.app === 'string' && !input.text && !input.urlContains && !input.selector
              ? input.app
              : undefined;
        if (waitWin && shadow) {
          const win = await shadow.waitForWindow(waitWin, timeoutMs);
          if (!win) return makeFail('TIMEOUT', `Window ${waitWin} did not appear within ${timeoutMs}ms`);
          return makeOk({ matched: true, windowId: win.key, title: win.title }, { settled: true, focusedWindowId: win.key });
        }
        if (input.settled === true && shadow) {
          const settled = await shadow.waitForSettle(180, timeoutMs);
          return makeOk({ settled }, { settled });
        }

        if (shadow && reqApp) {
          await shadow.ensureConnected().catch(() => null);
        }
        const matchedWaitWin = shadow && reqApp ? findMatchingWindow({ app: reqApp }) : undefined;
        const waitCdpRoute = resolveCdpRoute(reqApp, matchedWaitWin, reqCdpPort);

        // If non-CDP app is specified with `text`, poll AT-SPI tree
        if (
          reqApp &&
          reqCdpPort === undefined &&
          !targetId &&
          !waitCdpRoute.useCdp &&
          typeof input.text === 'string' &&
          vm?.atspiObserve
        ) {
          const needle = input.text;
          const deadline = Date.now() + timeoutMs;
          while (Date.now() < deadline) {
            const obs = await vm.atspiObserve({ app: reqApp, maxNodes: 80 }).catch(() => null);
            if (obs?.nodes.some((n) => n.name.includes(needle) || n.text.includes(needle))) {
              return makeOk({ matched: true, channel: 'atspi', appName: obs.appName }, { settled: true });
            }
            await new Promise((r) => setTimeout(r, 200));
          }
          return makeFail('TIMEOUT', `ui_wait AT-SPI text "${needle}" did not appear`);
        }

        const waitCdpPort = reqCdpPort ?? waitCdpRoute.cdpPort;
        targetId = await resolveCdpTargetId(targetId, waitCdpRoute, {
          app: reqApp,
          win: matchedWaitWin,
        });
        const deadline = Date.now() + timeoutMs;
        const waitText = typeof input.text === 'string' ? input.text : '';
        const waitSelector = typeof input.selector === 'string' ? input.selector : '';
        const waitUrlContains = typeof input.urlContains === 'string' ? input.urlContains : '';
        while (Date.now() < deadline) {
          const remainingMs = Math.max(40, Math.min(4000, deadline - Date.now()));
          let check: {
            targetId?: string | null;
            value?: {
              matched?: boolean;
              url?: string;
              title?: string;
              bodyText?: string;
              hasSelector?: boolean;
            };
          };
          try {
            check = await evalPage(
              `(${CDP_WAIT_CONDITION_EXPRESSION})(${JSON.stringify(waitText)}, ${JSON.stringify(waitSelector)}, ${JSON.stringify(waitUrlContains)}, ${Math.round(remainingMs)})`,
              targetId,
              waitCdpPort,
            );
          } catch {
            // Context may reset mid-navigation; brief backoff and re-attach on the new document
            await new Promise((r) => setTimeout(r, Math.min(50, Math.max(10, deadline - Date.now()))));
            continue;
          }
          const val = check.value ?? {};
          const textOk = !waitText || String(val.bodyText ?? '').includes(waitText);
          const urlOk = !waitUrlContains || String(val.url ?? '').includes(waitUrlContains);
          const selOk = !waitSelector || Boolean(val.hasSelector);
          if (val.matched === true || (val.matched !== false && textOk && urlOk && selOk)) {
            return makeOk(
              {
                matched: true,
                ...(waitCdpPort !== undefined ? { cdpPort: waitCdpPort } : {}),
                url: val.url ?? '',
                title: val.title ?? '',
              },
              { settled: true },
            );
          }
          if (Date.now() >= deadline) break;
          await new Promise((r) => setTimeout(r, Math.min(40, Math.max(10, deadline - Date.now()))));
        }
        return makeFail('TIMEOUT', 'ui_wait condition did not become true before timeout');
      }

      if (tool === 'shell_exec') {
        if (!vm?.execShell) {
          return makeFail('INTERNAL_ERROR', 'Isolated shell runner not configured');
        }
        const jobAction = typeof input.jobAction === 'string' ? input.jobAction : undefined;
        if (jobAction) {
          if (jobAction === 'list') {
            const jobs = Array.from(backgroundJobs.values()).map((j) => ({
              jobId: j.jobId,
              status: j.status,
              command: j.command,
              cwd: j.cwd,
              startedAt: j.startedAt,
              finishedAt: j.finishedAt,
              exitCode: j.exitCode,
              logPath: j.logPath,
            }));
            return makeOk({ jobs });
          }
          const jobId = typeof input.jobId === 'string' ? input.jobId.trim() : '';
          const job = jobId ? backgroundJobs.get(jobId) : undefined;
          if (!job) {
            return makeFail('ACTION_BLOCKED', `Background job not found: ${jobId || '(missing jobId)'}`);
          }
          if (jobAction === 'cancel') {
            if (job.status === 'running') {
              job.status = 'cancelled';
              job.exitCode = 130;
              job.finishedAt = Date.now();
              job.controller.abort();
              hooks?.onShellBackgroundDone?.(job.jobId, {
                status: 'cancelled',
                exitCode: 130,
              });
            }
            return makeOk({
              jobId: job.jobId,
              status: job.status,
              exitCode: job.exitCode,
              logPath: job.logPath,
            });
          }
          if (jobAction === 'log') {
            const tailBytes = Math.max(256, Math.min(Number(input.tailBytes ?? 16_384), 262_144));
            return makeOk({
              jobId: job.jobId,
              status: job.status,
              exitCode: job.exitCode,
              stdout: job.stdout.slice(-tailBytes),
              stderr: job.stderr.slice(-tailBytes),
              logPath: job.logPath,
            });
          }
          // status
          const activeDevPorts = options.listDevPorts
            ? await options.listDevPorts().catch(() => [])
            : [];
          return makeOk({
            jobId: job.jobId,
            status: job.status,
            command: job.command,
            cwd: job.cwd,
            startedAt: job.startedAt,
            finishedAt: job.finishedAt,
            exitCode: job.exitCode,
            stdoutTail: job.stdout.slice(-2048),
            stderrTail: job.stderr.slice(-2048),
            logPath: job.logPath,
            ...(activeDevPorts.length > 0
              ? {
                  devPorts: activeDevPorts.map((p) => ({
                    port: p.port,
                    name: p.alias || p.suggestedName,
                    url: p.url,
                  })),
                }
              : {}),
          });
        }

        const command = typeof input.command === 'string' ? input.command : '';
        if (!command.trim()) {
          return makeFail('ACTION_BLOCKED', 'command is required');
        }
        const cwd = typeof input.cwd === 'string' ? input.cwd : undefined;
        const timeoutMs = typeof input.timeoutMs === 'number' ? input.timeoutMs : undefined;

        if (input.background === true) {
          jobSeq += 1;
          const jobId = `job-${jobSeq}`;
          const controller = new AbortController();
          let logFileAbs: string | null = null;
          let logPath: string | null = null;
          try {
            const wsRoot = await resolveWorkspaceRoot();
            const logsDir = join(wsRoot, 'out', 'logs');
            mkdirSync(logsDir, { recursive: true });
            logFileAbs = join(logsDir, `${jobId}.log`);
            logPath = `/workspace/out/logs/${jobId}.log`;
            writeFileSync(logFileAbs, `$ ${command}\n`, 'utf8');
          } catch {
            // Optional log file
          }

          const job: BackgroundShellJob = {
            jobId,
            command,
            cwd: cwd ?? '/workspace',
            status: 'running',
            startedAt: Date.now(),
            finishedAt: null,
            exitCode: null,
            stdout: '',
            stderr: '',
            logPath,
            controller,
          };
          backgroundJobs.set(jobId, job);
          hooks?.onShellBackgroundStart?.({
            jobId,
            command,
            cwd: job.cwd,
            logPath,
            controller,
          });

          void vm
            .execShell(command, {
              cwd,
              timeoutMs: timeoutMs ?? 1_800_000,
              signal: controller.signal,
              onChunk: (stream, chunk) => {
                if (stream === 'stdout') {
                  job.stdout = appendRing(job.stdout, chunk);
                } else {
                  job.stderr = appendRing(job.stderr, chunk);
                }
                if (logFileAbs) {
                  try {
                    appendFileSync(logFileAbs, chunk, 'utf8');
                  } catch {
                    // Ignore log write errors
                  }
                }
                hooks?.onShellBackgroundChunk?.(jobId, stream, chunk);
              },
            })
            .then((res) => {
              if (!job.stdout && res.stdout) job.stdout = appendRing(job.stdout, res.stdout);
              if (!job.stderr && res.stderr) job.stderr = appendRing(job.stderr, res.stderr);
              job.exitCode = res.exitCode;
              job.finishedAt = Date.now();
              const wasCancelled = job.status === 'cancelled' || controller.signal.aborted;
              if (!wasCancelled) {
                job.status = res.exitCode === 0 ? 'completed' : 'failed';
              } else {
                job.status = 'cancelled';
              }
              const combinedFallback = [res.stdout, res.stderr].filter(Boolean).join('\n');
              hooks?.onShellBackgroundDone?.(jobId, {
                status: job.status,
                exitCode: job.exitCode,
                ...(combinedFallback ? { outputFallback: combinedFallback } : {}),
              });
              pruneFinishedJobs();
            })
            .catch((err) => {
              const msg = `${(err as Error).message}\n`;
              job.stderr = appendRing(job.stderr, msg);
              job.exitCode = controller.signal.aborted ? 130 : 1;
              job.finishedAt = Date.now();
              if (job.status !== 'cancelled') {
                job.status = controller.signal.aborted ? 'cancelled' : 'failed';
              }
              hooks?.onShellBackgroundDone?.(jobId, {
                status: job.status,
                exitCode: job.exitCode,
                outputFallback: msg,
              });
              pruneFinishedJobs();
            });

          return makeOk({
            jobId,
            status: 'running',
            command,
            cwd: job.cwd,
            startedAt: job.startedAt,
            logPath,
          });
        }

        const out = await vm.execShell(command, {
          cwd,
          timeoutMs,
          signal: hooks?.shellSignal,
          onChunk: hooks?.onShellChunk,
        });
        const SPILL_THRESHOLD = 65_536;
        if (out.stdout.length > SPILL_THRESHOLD) {
          let logPath: string | undefined;
          try {
            const wsRoot = await resolveWorkspaceRoot();
            const logsDir = join(wsRoot, 'out', 'logs');
            mkdirSync(logsDir, { recursive: true });
            const fname = `shell-${Date.now()}.log`;
            writeFileSync(join(logsDir, fname), out.stdout, 'utf8');
            logPath = `/workspace/out/logs/${fname}`;
          } catch {
            // Best effort
          }
          return makeOk({
            ...out,
            stdout:
              out.stdout.slice(0, 16_384) +
              `\n... [truncated ${out.stdout.length - 32_768} chars${logPath ? `, full log at ${logPath}` : ''}] ...\n` +
              out.stdout.slice(-16_384),
            stdoutTruncated: true,
            totalStdoutBytes: out.stdout.length,
            ...(logPath ? { logPath } : {}),
          });
        }
        return makeOk(out);
      }

      if (tool === 'workspace_files') {
        const wsRoot = await resolveWorkspaceRoot();
        mkdirSync(wsRoot, { recursive: true });
        const linkedFolders = options.getLinkedFolders?.() ?? [];
        const harnessRoots = options.getHarnessRoots?.(hooks?.sessionId) ?? [];
        const action = typeof input.action === 'string' ? input.action : 'list';
        const rel = typeof input.path === 'string' ? input.path : '';

        if (action === 'resolve_host_path') {
          if (!rel.trim()) {
            return makeFail('ACTION_BLOCKED', 'path is required for workspace_files resolve_host_path');
          }
          const harnessHit = mapHostPathToHarnessRoot(rel, harnessRoots);
          if (harnessHit) {
            return makeOk({
              linked: true,
              alreadyInSpace: false,
              dynamicHarnessRoot: true,
              hostPath: harnessHit.hostPath,
              containerPath: harnessHit.containerPath,
              mainSpaceHostPath: wsRoot,
              harnessRoots: harnessRoots.map((r) => ({
                name: r.name,
                mountName: r.mountName,
                hostPath: r.hostPath,
                containerPath: r.containerPath,
              })),
            });
          }
          const mapped = resolveHostPathMapping(rel, wsRoot, linkedFolders);
          return makeOk({
            ...mapped,
            mainSpaceHostPath: wsRoot,
            ...(harnessRoots.length > 0
              ? {
                  harnessRoots: harnessRoots.map((r) => ({
                    name: r.name,
                    mountName: r.mountName,
                    hostPath: r.hostPath,
                    containerPath: r.containerPath,
                  })),
                }
              : {}),
            linkedFolders: linkedFolders.map((f) => ({
              id: f.id,
              name: f.name,
              hostPath: f.hostPath,
              containerPath: `/projects/${f.mountName}`,
            })),
          });
        }

        if (action === 'link_host_folder') {
          if (!rel.trim()) {
            return makeFail('ACTION_BLOCKED', 'path is required for workspace_files link_host_folder');
          }
          const harnessHit = mapHostPathToHarnessRoot(rel, harnessRoots);
          if (harnessHit) {
            return makeOk({
              linked: true,
              alreadyInSpace: false,
              alreadyLinked: true,
              dynamicHarnessRoot: true,
              reloaded: false,
              hostPath: harnessHit.hostPath,
              containerPath: harnessHit.containerPath,
              spaceRelPath: '',
            });
          }
          const mapped = resolveHostPathMapping(rel, wsRoot, linkedFolders);
          if (mapped.linked && mapped.containerPath) {
            return makeOk({
              linked: true,
              alreadyInSpace: Boolean(mapped.alreadyInSpace),
              alreadyLinked: !mapped.alreadyInSpace,
              reloaded: false,
              hostPath: mapped.hostPath,
              containerPath: mapped.containerPath,
              spaceRelPath: mapped.spaceRelPath ?? '',
              ...(mapped.folder ? { folder: mapped.folder } : {}),
            });
          }
          if (!options.requestHostFolderLink) {
            return makeFail(
              'ACTION_BLOCKED',
              'Host folder linking is not enabled in this runtime.',
            );
          }
          const approval = await options.requestHostFolderLink({
            hostPath: rel.trim(),
            name: typeof input.name === 'string' ? input.name.trim() || undefined : undefined,
            reason: typeof input.reason === 'string' ? input.reason.trim() || undefined : undefined,
            client: typeof input._client === 'string' ? input._client : undefined,
          });
          if (approval.status === 'still_waiting') {
            return makeOk({
              linked: false,
              state: 'AWAITING_HUMAN',
              status: 'still_waiting',
              requestId: approval.requestId,
              hostPath: approval.hostPath,
              name: approval.name,
              elapsedMs: approval.elapsedMs ?? 0,
              nextAction: `Waiting for human to click Allow on the top capsule in Hi0 for host folder "${approval.name ?? rel.trim()}". Call human_takeover({ action: "wait", reason: "Approve host folder access in Hi0" }) to continue waiting, or proceed in /workspace/out without linking if host files are not required.`,
            });
          }
          if (!approval.approved) {
            return makeFail(
              'ACTION_BLOCKED',
              approval.error || 'User declined sharing this host folder with Hi0.',
            );
          }
          return makeOk({
            linked: true,
            alreadyInSpace: Boolean(approval.alreadyInSpace),
            alreadyLinked: Boolean(approval.alreadyLinked),
            reloaded: Boolean(approval.reloaded),
            hostPath: approval.hostPath,
            containerPath: approval.containerPath,
            spaceRelPath: approval.spaceRelPath ?? '',
            ...(approval.folder ? { folder: approval.folder } : {}),
          });
        }

        const target = resolveSafeWorkspacePath(wsRoot, rel, linkedFolders, harnessRoots);

        if (action === 'list') {
          const entries = readdirSync(target, { withFileTypes: true }).map((d) => ({
            name: d.name,
            type: d.isDirectory() ? 'directory' : 'file',
          }));
          return makeOk({ path: rel || '/workspace', entries });
        }
        if (action === 'stat') {
          const st = statSync(target);
          return makeOk({
            path: rel,
            size: st.size,
            isDirectory: st.isDirectory(),
            mtimeMs: Math.round(st.mtimeMs),
          });
        }
        if (action === 'read') {
          const IMAGE_MIMES: Record<string, string> = {
            '.png': 'image/png',
            '.jpg': 'image/jpeg',
            '.jpeg': 'image/jpeg',
            '.webp': 'image/webp',
            '.gif': 'image/gif',
          };
          const imgMime = IMAGE_MIMES[extname(target).toLowerCase()];
          const raw = readFileSync(target);
          if (imgMime && raw.length <= 4 * 1024 * 1024) {
            return makeOk({
              path: rel,
              kind: 'image',
              mimeType: imgMime,
              size: raw.length,
              dataBase64: raw.toString('base64'),
            });
          }
          const maxBytes = Math.max(1, Math.min(Number(input.maxBytes ?? 65536), 512_000));
          const sliced = raw.subarray(0, maxBytes);
          return makeOk({
            path: rel,
            size: raw.length,
            truncated: raw.length > maxBytes,
            content: sliced.toString('utf8'),
          });
        }
        if (action === 'write') {
          if (!rel.trim()) {
            return makeFail('ACTION_BLOCKED', 'path is required for workspace_files write');
          }
          if (typeof input.content !== 'string') {
            return makeFail('ACTION_BLOCKED', 'content string is required for workspace_files write');
          }
          const buf = Buffer.from(input.content, 'utf8');
          const MAX_WRITE_BYTES = 2 * 1024 * 1024;
          if (buf.length > MAX_WRITE_BYTES) {
            return makeFail(
              'ACTION_BLOCKED',
              `File content exceeds 2MB limit (${buf.length} bytes)`,
            );
          }
          const append = input.append === true;
          const LARGE_FILE_GUARD_BYTES = 8 * 1024;
          let overwroteLargeFile = false;
          if (!append && existsSync(target)) {
            try {
              const existingStat = statSync(target);
              if (existingStat.isFile() && existingStat.size >= LARGE_FILE_GUARD_BYTES) {
                if (input.forceOverwrite !== true) {
                  return makeFail(
                    'ACTION_BLOCKED',
                    `Blocked full overwrite of existing ${Math.round(existingStat.size / 1024)}KB file "${rel}". Full rewrites waste output tokens and latency.`,
                    'safe',
                    'not_delivered',
                    {
                      hint: `Use workspace_files({ action: "edit", path: ${JSON.stringify(rel)}, edits: [{ oldText: "...", newText: "..." }] }) for targeted changes, or pass forceOverwrite: true if a full rewrite is genuinely required.`,
                      details: {
                        reasonCode: 'FULL_REWRITE_GUARD',
                        existingBytes: existingStat.size,
                      },
                    },
                  );
                }
                overwroteLargeFile = true;
              }
            } catch {
              // Ignore stat error and proceed
            }
          }
          mkdirSync(dirname(target), { recursive: true });
          if (append) {
            appendFileSync(target, buf);
          } else {
            writeFileSync(target, buf);
          }
          return makeOk({
            path: rel,
            bytes: buf.length,
            appended: append,
            ...(overwroteLargeFile ? { overwroteLargeFile: true } : {}),
          });
        }
        if (action === 'edit') {
          if (!rel.trim()) {
            return makeFail('ACTION_BLOCKED', 'path is required for workspace_files edit');
          }
          if (!existsSync(target)) {
            return makeFail('ACTION_BLOCKED', `Target file does not exist: ${rel}`);
          }
          const rawEdits: FileEditOperation[] = [];
          if (Array.isArray(input.edits) && input.edits.length > 0) {
            for (const item of input.edits) {
              if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
              const obj = item as Record<string, unknown>;
              rawEdits.push({
                oldText: String(obj.oldText ?? obj.old_str ?? obj.target ?? ''),
                newText: String(obj.newText ?? obj.new_str ?? obj.replacement ?? ''),
                ...(obj.replaceAll === true ? { replaceAll: true } : {}),
              });
            }
          } else if (typeof input.oldText === 'string' || typeof input.old_str === 'string') {
            rawEdits.push({
              oldText: String(input.oldText ?? input.old_str ?? ''),
              newText: String(input.newText ?? input.new_str ?? ''),
              ...(input.replaceAll === true ? { replaceAll: true } : {}),
            });
          }
          if (rawEdits.length === 0) {
            return makeFail(
              'ACTION_BLOCKED',
              'workspace_files edit requires edits: [{ oldText, newText }] or oldText/newText.',
            );
          }
          const original = readFileSync(target, 'utf8');
          const applied = applyTargetedFileEdits(original, rawEdits);
          if (!applied.ok || applied.content === undefined) {
            return makeFail('ACTION_BLOCKED', applied.error ?? 'Failed to apply file edits');
          }
          const syntaxErr = validateEditedFileSyntax(rel, applied.content);
          if (syntaxErr) {
            return makeFail('ACTION_BLOCKED', syntaxErr);
          }
          const outBuf = Buffer.from(applied.content, 'utf8');
          writeFileSync(target, outBuf);
          return makeOk({
            path: rel,
            edited: true,
            appliedEdits: applied.appliedCount,
            ...(applied.fuzzyMatches > 0 ? { fuzzyMatches: applied.fuzzyMatches } : {}),
            bytes: outBuf.length,
          });
        }
        if (action === 'mkdir') {
          if (!rel.trim()) {
            return makeFail('ACTION_BLOCKED', 'path is required for workspace_files mkdir');
          }
          mkdirSync(target, { recursive: true });
          return makeOk({
            path: rel,
            created: true,
          });
        }
        if (action === 'copy') {
          const destRel = typeof input.destPath === 'string' ? input.destPath.trim() : '';
          if (!rel.trim() || !destRel) {
            return makeFail('ACTION_BLOCKED', 'path and destPath are required for workspace_files copy');
          }
          if (!existsSync(target)) {
            return makeFail('ACTION_BLOCKED', `Source path does not exist: ${rel}`);
          }
          const destTarget = resolveSafeWorkspacePath(wsRoot, destRel, linkedFolders);
          mkdirSync(dirname(destTarget), { recursive: true });
          cpSync(target, destTarget, { recursive: true });
          return makeOk({
            path: rel,
            destPath: destRel,
            copied: true,
          });
        }
        return makeFail('ACTION_BLOCKED', `Unsupported workspace_files action: ${action}`);
      }

      return makeFail('ACTION_BLOCKED', `Unsupported tool: ${String(tool)}`);
    } catch (err) {
      return makeFail('INTERNAL_ERROR', (err as Error).message, 'reobserve_first', 'dispatched');
    }
  }

  function close(): void {
    for (const job of backgroundJobs.values()) {
      if (job.status === 'running') {
        job.status = 'cancelled';
        job.finishedAt = Date.now();
        try {
          job.controller.abort();
        } catch {
          // Ignore abort errors on shutdown
        }
      }
    }
    backgroundJobs.clear();
  }

  return { executeTool, close };
}
