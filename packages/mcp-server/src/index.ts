import {
  ALL_MCP_TOOL_NAMES,
  type McpToolName,
  type ToolResponse,
} from '@hi0/protocol';
import { MCP_TOOL_DEFINITIONS, type InputArbiter } from '@hi0/wland-hub';

export interface McpToolDescriptor {
  name: McpToolName;
  description: string;
  inputSchema: Record<string, unknown>;
}

export const MCP_TOOL_CATALOG: readonly McpToolDescriptor[] = MCP_TOOL_DEFINITIONS;

export type McpToolHandler = (
  input: Record<string, unknown>,
  context: { epoch: number },
) => Promise<ToolResponse<unknown>> | ToolResponse<unknown>;

export function createToolDispatcher(
  arbiter: InputArbiter,
  handlers: Partial<Record<McpToolName, McpToolHandler>>,
) {
  return async function dispatch(
    tool: McpToolName,
    input: Record<string, unknown> = {},
  ): Promise<ToolResponse<unknown>> {
    if (!ALL_MCP_TOOL_NAMES.includes(tool)) {
      const snap = arbiter.getSnapshot();
      return {
        ok: false,
        epoch: snap.epoch,
        controlState: snap.state,
        error: { code: 'ACTION_BLOCKED', message: `Unknown MCP tool: ${String(tool)}` },
        disposition: { delivery: 'not_delivered', retry: 'safe' },
      };
    }

    const ref = typeof input.ref === 'string' ? input.ref : undefined;
    const blocked = arbiter.guardMcpTool(tool, { ref });
    if (blocked) {
      return blocked;
    }

    const snap = arbiter.getSnapshot();
    const handler = handlers[tool];
    if (!handler) {
      return {
        ok: false,
        epoch: snap.epoch,
        controlState: snap.state,
        error: {
          code: 'INTERNAL_ERROR',
          message: `Tool ${tool} is registered in V1 contract but not yet wired in this phase.`,
        },
        disposition: { delivery: 'not_delivered', retry: 'safe' },
      };
    }

    return handler(input, { epoch: snap.epoch });
  };
}
