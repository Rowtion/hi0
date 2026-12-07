import { Suspense, lazy } from 'react';
import type { LiveActivityEntry, LiveWorkspaceOutput } from '../AgentActivityDrawer';
import { AppIcon } from '../AppIcon';
import type { GuestAppInfo } from '../app-catalog';
import { AgentAvatar } from '../chat/AgentAvatar';
import type { RuntimeResourcesInfo } from '../chat/SettingsModal';
import type { SystemAgentController } from '../chat/useSystemAgent';
import { useI18n, type MessageKey } from '../i18n';
import type { AgentAppRoute } from './Hi0AgentApp';
import type { GuideActionId } from './Hi0GuideApp';
import { Hi0NativeWindow } from './Hi0NativeWindow';

const Hi0ActivityApp = lazy(() =>
  import('./Hi0ActivityApp').then((m) => ({ default: m.Hi0ActivityApp })),
);
const Hi0AgentApp = lazy(() =>
  import('./Hi0AgentApp').then((m) => ({ default: m.Hi0AgentApp })),
);
const Hi0FilesApp = lazy(() =>
  import('./Hi0FilesApp').then((m) => ({ default: m.Hi0FilesApp })),
);
const Hi0GuideApp = lazy(() =>
  import('./Hi0GuideApp').then((m) => ({ default: m.Hi0GuideApp })),
);
const Hi0NotesApp = lazy(() =>
  import('./Hi0NotesApp').then((m) => ({ default: m.Hi0NotesApp })),
);
const Hi0PasswordsApp = lazy(() =>
  import('./Hi0PasswordsApp').then((m) => ({ default: m.Hi0PasswordsApp })),
);
const Hi0PreviewApp = lazy(() =>
  import('./Hi0PreviewApp').then((m) => ({ default: m.Hi0PreviewApp })),
);
const Hi0ShellApp = lazy(() =>
  import('./Hi0ShellApp').then((m) => ({ default: m.Hi0ShellApp })),
);

export type NativeAppId = 'files' | 'notes' | 'preview' | 'guide' | 'passwords' | 'activity' | 'agent' | 'shell';

export interface NativeAppWindowState {
  id: NativeAppId;
  open: boolean;
  minimized: boolean;
  zIndex: number;
  targetPath?: string | null;
}

const APP_META: Record<
  NativeAppId,
  {
    titleKey: MessageKey;
    iconId: string;
    defaultRect: (vw: number, vh: number) => { x: number; y: number; width: number; height: number };
  }
> = {
  files: {
    titleKey: 'apps.files',
    iconId: 'files',
    defaultRect: (vw, vh) => ({
      x: Math.max(24, Math.round((vw - 780) / 2) - 40),
      y: Math.max(60, Math.round((vh - 500) / 2) - 20),
      width: Math.min(780, vw - 48),
      height: Math.min(500, vh - 150),
    }),
  },
  notes: {
    titleKey: 'apps.notes',
    iconId: 'notes',
    defaultRect: (vw, vh) => ({
      x: Math.max(24, Math.round((vw - 880) / 2)),
      y: Math.max(58, Math.round((vh - 560) / 2)),
      width: Math.min(880, vw - 48),
      height: Math.min(560, vh - 148),
    }),
  },
  preview: {
    titleKey: 'apps.preview',
    iconId: 'preview',
    defaultRect: (vw, vh) => ({
      x: Math.max(24, Math.round((vw - 820) / 2) + 18),
      y: Math.max(58, Math.round((vh - 540) / 2) - 10),
      width: Math.min(820, vw - 48),
      height: Math.min(540, vh - 150),
    }),
  },
  guide: {
    titleKey: 'apps.guide',
    iconId: 'guide',
    defaultRect: (vw, vh) => ({
      x: Math.max(24, Math.round((vw - 860) / 2)),
      y: Math.max(48, Math.round((vh - 640) / 2) - 4),
      width: Math.min(860, vw - 48),
      height: Math.min(640, vh - 120),
    }),
  },
  passwords: {
    titleKey: 'apps.passwords',
    iconId: 'passwords',
    defaultRect: (vw, vh) => ({
      x: Math.max(24, Math.round((vw - 840) / 2) + 12),
      y: Math.max(76, Math.round((vh - 540) / 2) - 6),
      width: Math.min(840, vw - 48),
      height: Math.min(540, vh - 168),
    }),
  },
  activity: {
    titleKey: 'apps.activity',
    iconId: 'activity',
    defaultRect: (vw, vh) => ({
      x: Math.max(20, Math.round((vw - 1080) / 2)),
      y: Math.max(54, Math.round((vh - 660) / 2) - 6),
      width: Math.min(1080, vw - 40),
      height: Math.min(660, vh - 136),
    }),
  },
  agent: {
    titleKey: 'apps.agent',
    iconId: 'agent',
    defaultRect: (vw, vh) => ({
      x: Math.max(20, Math.round((vw - 1040) / 2)),
      y: Math.max(50, Math.round((vh - 680) / 2) - 8),
      width: Math.min(1040, vw - 48),
      height: Math.min(680, vh - 132),
    }),
  },
  shell: {
    titleKey: 'apps.shell',
    iconId: 'terminal',
    defaultRect: (vw, vh) => ({
      x: Math.max(24, Math.round((vw - 840) / 2) + 24),
      y: Math.max(58, Math.round((vh - 480) / 2) + 20),
      width: Math.min(840, vw - 48),
      height: Math.min(480, vh - 144),
    }),
  },
};

/**
 * Maps runtime app IDs to host-native React apps.
 * Note: Terminal (`foot`) intentionally returns `null` so it always launches the real
 * Wayland native Foot PTY inside Hi0's unified window chrome (zero fake HTTP shell).
 */
export function mapRuntimeIdToNativeApp(runtimeAppId: string): NativeAppId | null {
  if (runtimeAppId === 'nautilus' || runtimeAppId === 'files') return 'files';
  if (runtimeAppId === 'gnome-text-editor' || runtimeAppId === 'notes') return 'notes';
  if (runtimeAppId === 'eog' || runtimeAppId === 'loupe' || runtimeAppId === 'papers' || runtimeAppId === 'preview') {
    return 'preview';
  }
  if (runtimeAppId === 'guide' || runtimeAppId === '__hi0_guide__') return 'guide';
  if (runtimeAppId === 'passwords' || runtimeAppId === '__hi0_passwords__') return 'passwords';
  if (runtimeAppId === 'activity' || runtimeAppId === '__hi0_activity__') return 'activity';
  if (runtimeAppId === 'agent' || runtimeAppId === '__hi0_agent__') return 'agent';
  return null;
}

export interface NativeAppManagerProps {
  demoMode?: boolean;
  onDemoUnsupported?: (reason?: string) => void;
  windows: Record<NativeAppId, NativeAppWindowState>;
  focusedId: NativeAppId | null;
  apps?: GuestAppInfo[];
  recentOutputs: LiveWorkspaceOutput[];
  activityEntries?: LiveActivityEntry[];
  shellRuns?: import('./Hi0ShellApp').LiveShellRun[];
  shellAutoOpen?: boolean;
  onShellAutoOpenChange?: (next: boolean) => void;
  onCancelShellRun?: (runId: string) => Promise<void> | void;
  vmResources?: RuntimeResourcesInfo | null;
  agentController?: SystemAgentController | null;
  agentRequestedRoute?: { route: AgentAppRoute; seq: number } | null;
  agentControlActive?: boolean;
  theme?: 'light' | 'dark';
  onThemeChange?: (next: 'light' | 'dark') => void;
  onOpenSettings?: () => void;
  onFocus: (id: NativeAppId) => void;
  onMinimize: (id: NativeAppId) => void;
  onClose: (id: NativeAppId) => void;
  onOpenFileInApp: (id: 'notes' | 'preview' | 'files', relPath: string) => void;
  onOpenOutput?: (path: string) => void;
  onGuideAction: (action: GuideActionId) => void;
}

export function NativeAppManager({
  demoMode = false,
  onDemoUnsupported,
  windows,
  focusedId,
  apps = [],
  recentOutputs,
  activityEntries = [],
  shellRuns = [],
  shellAutoOpen = false,
  onShellAutoOpenChange,
  onCancelShellRun,
  vmResources = null,
  agentController = null,
  agentRequestedRoute = null,
  agentControlActive = false,
  theme = 'light',
  onThemeChange,
  onOpenSettings,
  onFocus,
  onMinimize,
  onClose,
  onOpenFileInApp,
  onOpenOutput,
  onGuideAction,
}: NativeAppManagerProps) {
  const { t } = useI18n();
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;

  return (
    <>
      {(Object.keys(APP_META) as NativeAppId[]).map((id) => {
        const st = windows[id];
        if (!st?.open || st.minimized) return null;
        if (demoMode && id === 'passwords') return null;
        if (id === 'agent' && !agentController) return null;
        // During AGENT_CONTROL, keep the horizontal Agent Stage unobstructed by stepping back
        // non-observability host windows (activity and transparent Agent Shell stay accessible).
        if (agentControlActive && id !== 'activity' && id !== 'shell') return null;
        const meta = APP_META[id];
        const localizedMetaTitle = t(meta.titleKey);
        const title = id === 'agent' && agentController ? agentController.status.name : localizedMetaTitle;
        const icon =
          id === 'agent' && agentController ? (
            <span style={{ width: 18, height: 18, display: 'inline-block', borderRadius: '50%', overflow: 'hidden' }}>
              <AgentAvatar src={agentController.status.avatarUrl} />
            </span>
          ) : (
            <AppIcon app={{ id: meta.iconId, title: localizedMetaTitle, kind: 'builtin', installed: true }} size={18} />
          );
        const resolvedZIndex =
          agentControlActive && (id === 'activity' || id === 'shell')
            ? Math.max(st.zIndex, id === 'shell' ? 4246 : 4245)
            : st.zIndex;
        return (
          <Hi0NativeWindow
            key={id}
            title={title}
            icon={icon}
            focused={focusedId === id}
            zIndex={resolvedZIndex}
            initialRect={meta.defaultRect(vw, vh)}
            onFocus={() => onFocus(id)}
            onMinimize={() => onMinimize(id)}
            onClose={() => onClose(id)}
          >
            <Suspense fallback={null}>
              {id === 'files' ? (
                <Hi0FilesApp
                  initialPath={st.targetPath ?? ''}
                  onOpenInNotes={(p) => onOpenFileInApp('notes', p)}
                  onOpenInPreview={(p) => onOpenFileInApp('preview', p)}
                  onOpenInBrowser={onOpenOutput}
                />
              ) : id === 'notes' ? (
                <Hi0NotesApp openFilePath={st.targetPath} />
              ) : id === 'guide' ? (
                <Hi0GuideApp
                  demoMode={demoMode}
                  onDemoUnsupported={onDemoUnsupported}
                  onAction={onGuideAction}
                />
              ) : id === 'passwords' ? (
                <Hi0PasswordsApp apps={apps} />
              ) : id === 'activity' ? (
                <Hi0ActivityApp
                  entries={activityEntries}
                  recentOutputs={recentOutputs}
                  resources={vmResources}
                  initialTarget={st.targetPath}
                  onOpenOutput={(p) => (onOpenOutput ? onOpenOutput(p) : onOpenFileInApp('preview', p))}
                  onOpenInFiles={(dir) => onOpenFileInApp('files', dir)}
                />
              ) : id === 'agent' && agentController ? (
                <Hi0AgentApp
                  controller={agentController}
                  requestedRoute={agentRequestedRoute}
                  recentOutputs={recentOutputs}
                  onOpenSettings={() => onOpenSettings?.()}
                  onOpenOutput={(p) => (onOpenOutput ? onOpenOutput(p) : onOpenFileInApp('preview', p))}
                />
              ) : id === 'shell' ? (
                <Hi0ShellApp
                  runs={shellRuns}
                  selectedRunId={st.targetPath ?? null}
                  autoOpen={shellAutoOpen}
                  onAutoOpenChange={(next) => onShellAutoOpenChange?.(next)}
                  onCancelRun={(runId) => onCancelShellRun?.(runId)}
                />
              ) : (
                <Hi0PreviewApp
                  filePath={st.targetPath}
                  recentFiles={recentOutputs}
                  onSelectFile={(p) => onOpenFileInApp('preview', p)}
                />
              )}
            </Suspense>
          </Hi0NativeWindow>
        );
      })}
    </>
  );
}
