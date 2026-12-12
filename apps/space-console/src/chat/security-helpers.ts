import type { ControlState } from '@hi0/protocol';

export interface HandoffState {
  active: boolean;
  reason?: string;
  app?: string;
  url?: string;
}

export function isHandoffVisible(
  controlState: ControlState,
  handoff: HandoffState | null | undefined,
): boolean {
  return controlState === 'AWAITING_HUMAN' || Boolean(handoff?.active);
}

export function resolveHandoffTargetApp(
  handoff: HandoffState | null | undefined,
  fallbackApp = 'chromium',
): string {
  const app = handoff?.app?.trim();
  return app || fallbackApp;
}
