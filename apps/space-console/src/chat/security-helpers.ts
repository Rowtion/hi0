import type { ControlState } from '@hi0/protocol';
import { t } from '../i18n';

export type ApprovalPolicyMode = 'full-access' | 'strict' | 'permissive';
export type ApprovalDecision = 'approve' | 'deny';
export type ApprovalRisk = 'payment' | 'delete' | 'install' | 'outbound' | 'privileged' | string;

export interface ApprovalRequest {
  id: string;
  tool: string;
  risk: ApprovalRisk;
  title: string;
  summary: string;
  target?: string;
  createdAt: string;
}

export interface RiskBadgeMeta {
  label: string;
  tone: 'danger' | 'warning';
}

export function getRiskDisplay(risk: ApprovalRisk): RiskBadgeMeta {
  switch (risk) {
    case 'delete':
      return { label: t('security.risk.delete'), tone: 'danger' };
    case 'payment':
      return { label: t('security.risk.payment'), tone: 'danger' };
    case 'install':
      return { label: t('security.risk.install'), tone: 'warning' };
    case 'outbound':
      return { label: t('security.risk.outbound'), tone: 'warning' };
    default:
      return { label: t('security.risk.privileged'), tone: 'warning' };
  }
}

export function upsertPendingApproval(
  list: readonly ApprovalRequest[],
  request: ApprovalRequest,
): ApprovalRequest[] {
  if (list.some((item) => item.id === request.id)) {
    return list.map((item) => (item.id === request.id ? request : item));
  }
  return [...list, request];
}

export function removePendingApproval(
  list: readonly ApprovalRequest[],
  id: string,
): ApprovalRequest[] {
  return list.filter((item) => item.id !== id);
}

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

export type McpTransport = 'http' | 'stdio';

export interface ExternalMcpServerConfig {
  id: string;
  name: string;
  transport: McpTransport;
  url?: string;
  headers?: Record<string, string>;
  command?: string;
  args?: string[];
  enabled: boolean;
  lastError?: string;
  toolCount?: number;
}

export function parseStdioArgs(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  const parts: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (current) {
        parts.push(current);
        current = '';
      }
      continue;
    }
    current += ch;
  }
  if (current) parts.push(current);
  return parts;
}

export type VaultCredentialKind = 'login' | 'token' | 'note';

export interface VaultCredentialSummary {
  id: string;
  label: string;
  domain: string;
  username: string;
  kind: VaultCredentialKind;
  updatedAt: string;
}

export function getVaultKindLabel(kind: VaultCredentialKind): string {
  if (kind === 'token') return t('security.vault.kind.token');
  if (kind === 'note') return t('security.vault.kind.note');
  return t('security.vault.kind.login');
}

export function formatVaultSummaryLine(item: Pick<VaultCredentialSummary, 'label' | 'domain' | 'username'>): string {
  return [item.label, item.domain, item.username]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(' · ');
}
