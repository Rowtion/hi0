import { t } from '../i18n';

declare global {
  interface Window {
    hi0Native?: {
      isDesktopShell?: boolean;
      platform?: 'macos' | 'windows' | 'linux';
      startWindowDrag?: () => void;
      toggleWindowZoom?: () => void;
      minimizeWindow?: () => void;
      closeWindow?: () => void;
      pickFolder?: () => Promise<string | null>;
      setLocale?: (locale: string) => void;
      quitForUpdate?: () => void;
      requestAttention?: () => void;
    };
  }
}

export interface LinkedHostFolder {
  id: string;
  name: string;
  hostPath: string;
  mountName: string;
  readOnly?: boolean;
  addedAt: string;
  addedBy?: string;
}

export interface PendingHostFolderLinkRequest {
  id: string;
  hostPath: string;
  name: string;
  client: string;
  reason?: string;
  requestedAt: number;
}

export interface SpaceStatusResponse {
  ok: boolean;
  initialized: boolean;
  spaceDir: string;
  defaultSpaceDir: string;
  linkedFolders?: LinkedHostFolder[];
  pendingFolderLinkRequests?: PendingHostFolderLinkRequest[];
}

export interface SpaceSelectResponse {
  ok: boolean;
  initialized?: boolean;
  spaceDir?: string;
  error?: string;
}

export interface AgentMemoryResponse {
  ok: boolean;
  identity: string;
  memory: string;
  identityPath: string;
  memoryPath: string;
  error?: string;
}

export interface SpaceSkillItem {
  id: string;
  name: string;
  description: string;
  filePath: string;
}

export interface AgentSkillsResponse {
  ok: boolean;
  skillsDir: string;
  skills: SpaceSkillItem[];
}

export type ReminderSchedule =
  | { kind: 'once'; runAt: string }
  | { kind: 'interval'; everyMinutes: number };

export interface SpaceReminderItem {
  id: string;
  title: string;
  prompt: string;
  schedule: ReminderSchedule;
  enabled: boolean;
  lastRunAt: string | null;
  nextRunAt: string | null;
}

export interface AgentRemindersResponse {
  ok: boolean;
  reminders: SpaceReminderItem[];
}

export async function selectSpaceDir(spaceDir: string): Promise<SpaceSelectResponse> {
  const res = await fetch('/api/space/select', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ spaceDir }),
  });
  const data = (await res.json().catch(() => ({ ok: false }))) as SpaceSelectResponse;
  if (!res.ok && !data.error) {
    return { ok: false, error: t('chat.space.switchError') };
  }
  return data;
}

export async function openInFinder(relPath?: string, mode: 'reveal' | 'open' = 'reveal'): Promise<boolean> {
  try {
    const res = await fetch('/api/space/open-finder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(relPath ? { path: relPath, mode } : { mode }),
    });
    if (!res.ok) return false;
    const data = (await res.json().catch(() => ({ ok: false }))) as { ok?: boolean };
    return Boolean(data.ok);
  } catch {
    return false;
  }
}

export async function openOnHost(relPath: string): Promise<boolean> {
  try {
    const res = await fetch('/api/space/open-finder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: relPath, mode: 'open' }),
    });
    if (!res.ok) return false;
    const data = (await res.json().catch(() => ({ ok: false }))) as { ok?: boolean };
    return Boolean(data.ok);
  } catch {
    return false;
  }
}

export async function fetchLinkedFolders(): Promise<{
  ok: boolean;
  spaceDir?: string;
  linkedFolders: LinkedHostFolder[];
  pendingRequests: PendingHostFolderLinkRequest[];
}> {
  try {
    const res = await fetch('/api/space/linked-folders');
    const data = (await res.json().catch(() => ({ ok: false }))) as {
      ok?: boolean;
      spaceDir?: string;
      linkedFolders?: LinkedHostFolder[];
      pendingRequests?: PendingHostFolderLinkRequest[];
    };
    return {
      ok: Boolean(res.ok && data.ok),
      spaceDir: data.spaceDir,
      linkedFolders: Array.isArray(data.linkedFolders) ? data.linkedFolders : [],
      pendingRequests: Array.isArray(data.pendingRequests) ? data.pendingRequests : [],
    };
  } catch {
    return { ok: false, linkedFolders: [], pendingRequests: [] };
  }
}

export async function addLinkedFolder(
  hostPath: string,
  opts?: { name?: string; readOnly?: boolean },
): Promise<{
  ok: boolean;
  folder?: LinkedHostFolder;
  alreadyInSpace?: boolean;
  alreadyLinked?: boolean;
  reloaded?: boolean;
  containerPath?: string;
  spaceRelPath?: string;
  linkedFolders?: LinkedHostFolder[];
  error?: string;
}> {
  try {
    const res = await fetch('/api/space/linked-folders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hostPath, ...opts }),
    });
    const data = (await res.json().catch(() => ({ ok: false }))) as {
      ok?: boolean;
      folder?: LinkedHostFolder;
      alreadyInSpace?: boolean;
      alreadyLinked?: boolean;
      reloaded?: boolean;
      containerPath?: string;
      spaceRelPath?: string;
      linkedFolders?: LinkedHostFolder[];
      error?: string;
    };
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error ?? t('chat.space.linkError') };
    }
    return { ok: true, ...data };
  } catch {
    return { ok: false, error: t('chat.space.connectError') };
  }
}

export async function removeLinkedFolder(id: string): Promise<{
  ok: boolean;
  reloaded?: boolean;
  linkedFolders?: LinkedHostFolder[];
  error?: string;
}> {
  try {
    const res = await fetch(`/api/space/linked-folders/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    const data = (await res.json().catch(() => ({ ok: false }))) as {
      ok?: boolean;
      reloaded?: boolean;
      linkedFolders?: LinkedHostFolder[];
      error?: string;
    };
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error ?? t('chat.space.unlinkError') };
    }
    return { ok: true, ...data };
  } catch {
    return { ok: false, error: t('chat.space.connectError') };
  }
}

export async function resolveFolderLinkRequest(
  id: string,
  decision: 'allow' | 'deny',
): Promise<{
  ok: boolean;
  containerPath?: string;
  reloaded?: boolean;
  mode?: 'external_resumed' | 'external_ready';
  error?: string;
}> {
  try {
    const res = await fetch(
      `/api/space/linked-folders/requests/${encodeURIComponent(id)}/resolve`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision }),
      },
    );
    const data = (await res.json().catch(() => ({ ok: false }))) as {
      ok?: boolean;
      containerPath?: string;
      reloaded?: boolean;
      mode?: 'external_resumed' | 'external_ready';
      error?: string;
    };
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error ?? t('chat.space.resolveApprovalError') };
    }
    return { ok: true, ...data };
  } catch {
    return { ok: false, error: t('chat.space.connectError') };
  }
}
