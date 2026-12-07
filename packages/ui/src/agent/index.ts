// Re-export UI SDK Agent Bridge primitives for structured agent observation & control
// across Hi0 first-party apps and WebApp SDK surfaces.
export { agentTools, createAgent, registerTools } from '@ui-sdk/react/agent';
export type {
  AgentAction,
  AgentChange,
  AgentComponent,
  AgentStep,
  ObservedChange,
} from '@ui-sdk/react/agent';
