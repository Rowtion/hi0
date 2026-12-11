import {
  parseNodeRef,
  type ControlState,
  type ErrorCode,
  type McpToolName,
  type TakeoverKind,
  type ToolControlContext,
  type ToolResponse,
} from '@hi0/protocol';

export interface TakeoverRequest {
  windowId: string;
  kind: TakeoverKind;
  reason: string;
}

export interface ArbiterSnapshot {
  state: ControlState;
  epoch: number;
  controllerClientId: string | null;
  locked: boolean;
  idleYielded?: boolean;
  takeover: TakeoverRequest | null;
}

export interface TransitionEffects {
  snapshot: ArbiterSnapshot;
  releaseAllPressedInputs: boolean;
  clearClipboard: boolean;
}

const NON_GUI_BACKGROUND_TOOLS: ReadonlySet<McpToolName> = new Set([
  'app_list',
  'ui_observe',
  'ui_screenshot',
  'ui_wait',
  'shell_exec',
  'workspace_files',
  'hi0_search',
  'hi0_execute',
  'hi0_screenshot',
]);

export function describeControlContext(snap: ArbiterSnapshot): ToolControlContext {
  if (snap.state === 'AGENT_CONTROL') {
    return {
      locked: false,
      canRunShell: true,
      canWriteFiles: true,
      canDriveGui: true,
    };
  }
  if (snap.state === 'HUMAN_TAKEOVER' && !snap.locked) {
    if (snap.idleYielded) {
      return {
        locked: false,
        canRunShell: true,
        canWriteFiles: true,
        canDriveGui: true,
        note: 'Desktop is idle and unlocked (not locked by human); any MCP tool call will automatically resume AGENT_CONTROL.',
      };
    }
    return {
      locked: false,
      canRunShell: true,
      canWriteFiles: true,
      canDriveGui: false,
      note: 'Human is casually interacting with the desktop; shell_exec and workspace_files remain active while GUI input pauses until idle/handback.',
    };
  }
  if (snap.state === 'AWAITING_HUMAN') {
    const reason = snap.takeover?.reason
      ? `Awaiting human action (${snap.takeover.kind}): ${snap.takeover.reason}`
      : 'Awaiting human action before resuming.';
    return {
      locked: true,
      canRunShell: false,
      canWriteFiles: false,
      canDriveGui: false,
      note: reason,
    };
  }
  if (snap.state === 'PAUSED') {
    return {
      locked: true,
      canRunShell: false,
      canWriteFiles: false,
      canDriveGui: false,
      note: 'Session is paused by the user.',
    };
  }
  return {
    locked: true,
    canRunShell: false,
    canWriteFiles: false,
    canDriveGui: false,
    note: 'Human holds exclusive control; wait for handback before continuing.',
  };
}

/**
 * Full-channel Input Arbiter for wland-hub.
 * Enforces single control authority, input-release safety on state transitions,
 * epoch fencing for semantic references, and smart decoupling between casual human
 * touches (locked=false: allows background shell/read-only) vs explicit security lock (locked=true).
 */
export class InputArbiter {
  private state: ControlState = 'AGENT_CONTROL';
  private epoch = 0;
  private controllerClientId: string | null = null;
  private locked = false;
  private idleYielded = false;
  private pendingTakeover: TakeoverRequest | null = null;

  getSnapshot(): ArbiterSnapshot {
    return {
      state: this.state,
      epoch: this.epoch,
      controllerClientId: this.controllerClientId,
      locked: this.locked,
      ...(this.idleYielded ? { idleYielded: true } : {}),
      takeover: this.pendingTakeover ? { ...this.pendingTakeover } : null,
    };
  }

  takeover(clientId: string, options?: { locked?: boolean; idleYield?: boolean }): TransitionEffects {
    const changed = this.state !== 'HUMAN_TAKEOVER';
    const nextLocked = options?.locked ?? true;
    this.state = 'HUMAN_TAKEOVER';
    this.controllerClientId = clientId;
    this.locked = nextLocked;
    // Only mark idleYielded when an automated idle timer yields control with locked=false.
    // Any explicit human takeover or casual human touch clears idleYielded so handback MUST bump epoch.
    this.idleYielded = Boolean(options?.idleYield && !nextLocked);
    this.pendingTakeover = null;
    return {
      snapshot: this.getSnapshot(),
      releaseAllPressedInputs: changed,
      clearClipboard: false,
    };
  }

  requestHumanTakeover(request: TakeoverRequest): TransitionEffects {
    if (this.state !== 'AGENT_CONTROL') {
      throw new Error(`Cannot request human takeover while state is ${this.state}`);
    }
    this.state = 'AWAITING_HUMAN';
    this.controllerClientId = null;
    this.locked = true;
    this.idleYielded = false;
    this.pendingTakeover = { ...request };
    return {
      snapshot: this.getSnapshot(),
      releaseAllPressedInputs: true,
      clearClipboard: false,
    };
  }

  attachHumanController(clientId: string): ArbiterSnapshot {
    if (this.state !== 'HUMAN_TAKEOVER' && this.state !== 'AWAITING_HUMAN') {
      throw new Error(`Cannot attach controller while state is ${this.state}`);
    }
    this.controllerClientId = clientId;
    return this.getSnapshot();
  }

  handback(
    clientId: string,
    options?: { clearClipboard?: boolean; preserveEpochIfIdle?: boolean },
  ): TransitionEffects {
    if (this.state !== 'HUMAN_TAKEOVER' && this.state !== 'AWAITING_HUMAN') {
      throw new Error(`Cannot hand back control from state ${this.state}`);
    }
    if (this.controllerClientId !== null && this.controllerClientId !== clientId) {
      throw new Error(`Client ${clientId} does not hold active control`);
    }
    const preserveEpoch = Boolean(options?.preserveEpochIfIdle && this.idleYielded && !this.locked);
    this.state = 'AGENT_CONTROL';
    this.controllerClientId = null;
    this.locked = false;
    this.idleYielded = false;
    this.pendingTakeover = null;
    if (!preserveEpoch) {
      this.epoch += 1;
    }
    return {
      snapshot: this.getSnapshot(),
      releaseAllPressedInputs: true,
      clearClipboard: options?.clearClipboard ?? true,
    };
  }

  pause(): TransitionEffects {
    const changed = this.state !== 'PAUSED';
    this.state = 'PAUSED';
    this.controllerClientId = null;
    this.locked = true;
    this.idleYielded = false;
    return {
      snapshot: this.getSnapshot(),
      releaseAllPressedInputs: changed,
      clearClipboard: false,
    };
  }

  resume(): TransitionEffects {
    if (this.state !== 'PAUSED') {
      throw new Error(`Cannot resume from state ${this.state}`);
    }
    this.state = 'AGENT_CONTROL';
    this.locked = false;
    this.idleYielded = false;
    this.epoch += 1;
    return {
      snapshot: this.getSnapshot(),
      releaseAllPressedInputs: false,
      clearClipboard: false,
    };
  }

  canForwardClientDisplayCall(clientId: string): boolean {
    if (this.state !== 'HUMAN_TAKEOVER' && this.state !== 'AWAITING_HUMAN') {
      return false;
    }
    return this.controllerClientId === null || this.controllerClientId === clientId;
  }

  guardMcpTool(
    tool: McpToolName,
    options?: { ref?: string },
  ): ToolResponse<never> | null {
    if (this.state !== 'AGENT_CONTROL') {
      // During temporary casual human interaction (locked=false), keep background shell & read-only tools flowing
      if (this.state === 'HUMAN_TAKEOVER' && !this.locked && NON_GUI_BACKGROUND_TOOLS.has(tool)) {
        // Still validate epoch if a ref was supplied
      } else {
        const hint =
          this.state === 'HUMAN_TAKEOVER' && !this.locked
            ? 'Human is briefly interacting with Hi0 Computer; control automatically returns to AGENT_CONTROL once they switch windows or go idle for a few seconds.'
            : 'Ask the user to hand control back to Agent in Hi0 (click the handback check button on the Dynamic Island or POST /api/control/handback) to enter AGENT_CONTROL.';
        return this.deny(
          'HUMAN_IN_CONTROL',
          `Channel locked in state ${this.state}; human holds control.`,
          hint,
        );
      }
    }

    if (options?.ref !== undefined) {
      const parsed = parseNodeRef(options.ref);
      if (!parsed) {
        return this.deny('STALE_REF', `Invalid semantic reference: ${options.ref}`);
      }
      if (parsed.epoch !== this.epoch) {
        return this.deny(
          'STALE_EPOCH',
          `Reference epoch ${parsed.epoch} does not match current epoch ${this.epoch}.`,
        );
      }
    }

    return null;
  }

  private deny(code: ErrorCode, message: string, hint?: string): ToolResponse<never> {
    const snap = this.getSnapshot();
    return {
      ok: false,
      epoch: snap.epoch,
      controlState: snap.state,
      ...(snap.state !== 'AGENT_CONTROL' ? { control: describeControlContext(snap) } : {}),
      error: { code, message, ...(hint ? { hint } : {}) },
      disposition: {
        delivery: 'not_delivered',
        retry: 'reobserve_first',
      },
    };
  }
}

export * from './capability-packs.js';
export * from './code-mode-bridge.js';
export * from './code-mode-mcp.js';
export * from './code-mode-recipes.js';
export * from './code-mode-sdk.js';
export * from './declared-outputs.js';
export * from './dev-port-proxy.js';
export * from './docker-relay.js';
export * from './docker-vm-driver.js';
export * from './hostfs-relay.js';
export * from './mcp-app.js';
export * from './mcp-present.js';
export * from './mcp-behavior.js';
export { HI0_AGENT_PROACTIVE_GUIDE, HI0_PURE_WAYLAND_POLICY_NOTE } from './mcp-extensions.js';
export * from './mcp-runtime.js';
export * from './platform.js';
export * from './runtime-bootstrap.js';
export * from './shadow-compositor.js';
export * from './trace-phases.js';
export * from './trace-recorder.js';
export * from './uninstaller.js';
export * from './vm-driver.js';
export * from './vm-driver-factory.js';
export * from './wsl-vm-driver.js';
