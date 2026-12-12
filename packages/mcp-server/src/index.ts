import type { McpToolName } from '@hi0/protocol';
import { MCP_TOOL_DEFINITIONS } from '@hi0/wland-hub';

export interface McpToolDescriptor {
  name: McpToolName;
  description: string;
  inputSchema: Record<string, unknown>;
}

export const MCP_TOOL_CATALOG: readonly McpToolDescriptor[] = MCP_TOOL_DEFINITIONS;
