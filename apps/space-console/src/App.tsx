import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ActivitySummaryI18n, ControlState, HubServerEvent } from '@hi0/protocol';
import type { WindowEntry, Wland } from 'wland/client';
import {
  Download,
  ExternalLink,
  KeyRound,
  LoaderCircle,
  Minimize2,
  Package,
  Palette,
  Pin,
  PinOff,
  RefreshCw,
  Command,
  Search,
  Shuffle,
  Trash2,
  X,
} from 'lucide-react';
import {
  ArcButton,
  ArcDialog,
  ArcDialogContent,
  ArcEmptyState,
  ArcTooltip,
} from './ui/arc';
import { MacScrollArea } from './components/MacScrollArea';
import { DockOutputsStack } from './components/DockOutputsStack';
import { TraceReplayModal } from './components/TraceReplayModal';
import { formatActivitySummary, type LocalizableActivitySummary } from './lib/activity-summary';
import {
  computeMaxOutputMtimeMs,
  countUnseenOutputs,
  readOutputsSeenAtMs,
  writeOutputsSeenAtMs,
} from './outputs-seen';
import {
  AppIcon,
  SystemLauncherIcon,
  SystemSettingsIcon,
  SystemStoreIcon,
} from './AppIcon';
import {
  AgentActivityDrawer,
  type BlockedAgentNotice,
  type LiveActivityEntry,
  type LiveActivityHierarchy,
  type LiveActivityHighlight,
  type LiveWorkspaceOutput,
} from './AgentActivityDrawer';
import {
  SystemContextMenu,
  type ContextMenuEntry,
  type ContextMenuState,
} from './SystemContextMenu';
import { AgentAvatar } from './chat/AgentAvatar';
import {
  AgentChatOverlay,
  type AgentWindowActionPayload,
  type DesktopNotificationPayload,
} from './chat/AgentChatOverlay';
import {
  useSystemAgent,
  type VaultAutofillOfferPayload,
  type VaultCapturePromptPayload,
} from './chat/useSystemAgent';
import type { AgentAppRoute } from './native-apps/Hi0AgentApp';
import type { AppStoreMode } from './chat/AppStoreModal';
import { ApprovalBanner } from './chat/ApprovalBanner';
import { HostFolderApprovalBanner } from './chat/HostFolderApprovalBanner';
import { HandoffBanner } from './chat/HandoffBanner';
import type { RuntimeGpuInfo, RuntimeResourcesInfo, SettingsRouteId } from './chat/SettingsModal';
import {
  mapRuntimeIdToNativeApp,
  NativeAppManager,
  type NativeAppId,
  type NativeAppWindowState,
} from './native-apps/NativeAppManager';
import { classifyWorkspaceFile } from './native-apps/file-types';
import type { GuideActionId } from './native-apps/Hi0GuideApp';
import type { LiveShellRun } from './native-apps/Hi0ShellApp';
import type { ThemePreference } from './onboarding/Hi0Onboarding';

const SettingsModal = lazy(() =>
  import('./chat/SettingsModal').then((m) => ({ default: m.SettingsModal })),
);
const AppStoreModal = lazy(() =>
  import('./chat/AppStoreModal').then((m) => ({ default: m.AppStoreModal })),
);
const SpaceOnboardingModal = lazy(() =>
  import('./chat/SpaceOnboardingModal').then((m) => ({ default: m.SpaceOnboardingModal })),
);
const Hi0Onboarding = lazy(() =>
  import('./onboarding/Hi0Onboarding').then((m) => ({ default: m.Hi0Onboarding })),
);
import {
  BUILTIN_AGENT_META,
  isBuiltinClientId,
  type HostMcpClientStatus,
} from './onboarding/ai-agents';
import type { ConnectedExternalClient } from './onboarding/StarterPlaybookSheet';
import { FirstRunContextualTour } from './onboarding/FirstRunContextualTour';
import {
  createInitialFirstRunTourState,
  loadFirstRunTourState,
  markTourCueSeen,
  resolveActiveStarterClients,
  resolveActiveTourCue,
  saveFirstRunTourState,
  type FirstRunTourState,
  type StarterOsUserLike,
  type TourCueId,
} from './onboarding/first-run-tour';
import { Hi0BootSplash } from './components/Hi0BootLogo';
import type { Hi0UpdateInfo } from './components/UpdateAvailableModal';
import { DemoLiveDock } from './demo/DemoLiveDock';
import { DemoPromoCard } from './demo/DemoPromoCard';
import { DemoWelcomeWindow, type DemoWelcomeTab } from './demo/DemoWelcomeWindow';
import { DemoUnsupportedModal } from './demo/DemoUnsupportedModal';
import type { DemoDirectorState, DemoLiveScenarioId } from './demo/demo-helpers';
import { getDemoCopy } from './demo/demo-helpers';
import {
  openInFinder,
  selectSpaceDir,
  type PendingHostFolderLinkRequest,
  type SpaceStatusResponse,
} from './chat/space-types';
import {
  isHandoffVisible,
  removePendingApproval,
  resolveHandoffTargetApp,
  upsertPendingApproval,
  type ApprovalRequest,
  type HandoffState,
} from './chat/security-helpers';
import {
  computeDockApps,
  CORE_APP_CATEGORIES,
  DEFAULT_GUEST_APPS,
  filterLauncherApps,
  findMatchingWindows,
  formatAppTitle,
  getLocalizedCategoryLabel,
  isDesktopGuiApp,
  isPinnedDockApp,
  resolveUnifiedAppCategory,
  type GuestAppInfo,
  type UnifiedAppCategory,
} from './app-catalog';
import { useI18n } from './i18n';
import {
  WlandStage,
  type CapsuleActionPayload,
  type RuntimeAppId,
  type StageBootstrapIssue,
} from './WlandStage';
import {
  nextRandomWallpaper,
  selectWallpaper,
  syncCustomWallpaper,
} from './wallpapers';
import { WallpaperCredit, WallpaperLayer } from './components/WallpaperLayer';

interface LaunchCompatibilityIssue {
  code: string;
  app: string;
  title?: string;
  reason?: string;
  suggestion?: string;
  error?: string;
  message?: string;
  detectedAt?: number;
}

interface StatusResponse {
  ok: boolean;
  demoMode?: boolean;
  demoExpiresAt?: number;
  demoMcpUrl?: string;
  demoSessionId?: string;
  control: {
    state: ControlState;
    epoch: number;
    locked?: boolean;
  };
  waitingExternalTakeover?: boolean;
  vm: {
    runtime: string;
    vmName: string;
    image: string;
    vmRunning: boolean;
    waylandReady: boolean;
    firewallActive?: boolean;
    blockedCidrs?: string[];
    resources?: RuntimeResourcesInfo;
    gpu?: RuntimeGpuInfo;
    workspaceDir: string;
    apps: GuestAppInfo[];
    recentLaunchIssues?: LaunchCompatibilityIssue[];
  };
  bootstrap?: {
    phase: string;
    ready: boolean;
    runtimeEngine?: 'apple-container' | 'wsl2' | 'docker' | 'podman';
    error: string | null;
    errorCode: string | null;
    containerDownloadUrl?: string;
  };
}

interface WallpaperResponse {
  ok: boolean;
  hasCustom: boolean;
  url: string | null;
}

function detectImageMime(file: File): string {
  const lowerName = file.name.toLowerCase();
  if (file.type && file.type !== 'application/octet-stream') return file.type;
  if (lowerName.endsWith('.heic') || lowerName.endsWith('.heif')) return 'image/heic';
  if (lowerName.endsWith('.png')) return 'image/png';
  if (lowerName.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

export function App() {
  const { t, locale } = useI18n();
  const builtinAgentEnabled = useMemo(() => {
    try {
      return localStorage.getItem('hi0.experimental.builtinAgent') === 'true';
    } catch {
      return false;
    }
  }, []);

  const [themePreference, setThemePreference] = useState<ThemePreference>(() => {
    try {
      const saved = localStorage.getItem('hi0.theme');
      if (saved === 'light' || saved === 'dark' || saved === 'system') return saved;
    } catch {
      // Ignore storage errors
    }
    return 'system';
  });

  const [systemDark, setSystemDark] = useState<boolean>(() =>
    window.matchMedia('(prefers-color-scheme: dark)').matches,
  );

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (ev: MediaQueryListEvent) => setSystemDark(ev.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const theme: 'light' | 'dark' =
    themePreference === 'system' ? (systemDark ? 'dark' : 'light') : themePreference;

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    try {
      localStorage.setItem('hi0.theme', themePreference);
    } catch {
      // Ignore
    }
  }, [theme, themePreference]);

  const [demoMode, setDemoMode] = useState<boolean>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('demo') === '1') return true;
      const host = window.location.hostname.toLowerCase();
      return host === 'demo.hi0.app' || host.startsWith('demo.');
    } catch {
      return false;
    }
  });
  const [demoMcpUrl, setDemoMcpUrl] = useState<string | null>(null);
  const [demoSessionId, setDemoSessionId] = useState<string | null>(() => {
    try {
      return new URLSearchParams(window.location.search).get('session')?.trim() || null;
    } catch {
      return null;
    }
  });
  const [demoUnsupported, setDemoUnsupported] = useState<{ open: boolean; reason?: string | null }>({
    open: false,
    reason: null,
  });
  const [demoDirectorState, setDemoDirectorState] = useState<DemoDirectorState | null>(null);
  const [demoWelcomeOpen, setDemoWelcomeOpen] = useState(false);
  const [demoWelcomeTab, setDemoWelcomeTab] = useState<DemoWelcomeTab>('connect');
  const showDemoUnsupported = useCallback((reason?: string) => {
    setDemoUnsupported({ open: true, reason: reason ?? null });
  }, []);

  // In online demo mode, send a lightweight keep-alive heartbeat every 60s only while the tab
  // is visible and the visitor is genuinely interacting (pointer/keyboard/video playback).
  // Idle or closed tabs send nothing so the cloud sandbox reclaims cleanly after 5 minutes.
  useEffect(() => {
    if (!demoMode) return;
    let lastActiveAt = Date.now();
    let lastPingAt = Date.now();
    let stopped = false;

    const markActive = () => {
      lastActiveAt = Date.now();
    };

    const isWatchingVideo = () =>
      Array.from(document.querySelectorAll('video')).some(
        (v) => !v.paused && !v.ended && v.readyState >= 2,
      );

    const sendPing = () => {
      if (stopped || document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastPingAt < 45_000) return;
      if (now - lastActiveAt > 90_000 && !isWatchingVideo()) return;
      lastPingAt = now;
      void fetch('/api/demo/ping', { method: 'POST', keepalive: true })
        .then((res) => {
          if (res.status === 410) stopped = true;
        })
        .catch(() => undefined);
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        lastActiveAt = Date.now();
        sendPing();
      }
    };

    const events: Array<keyof WindowEventMap> = [
      'pointerdown',
      'pointermove',
      'keydown',
      'wheel',
      'touchstart',
    ];
    for (const ev of events) {
      window.addEventListener(ev, markActive, { passive: true });
    }
    document.addEventListener('visibilitychange', onVisibilityChange);
    const timer = window.setInterval(sendPing, 60_000);

    return () => {
      stopped = true;
      window.clearInterval(timer);
      for (const ev of events) {
        window.removeEventListener(ev, markActive);
      }
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [demoMode]);
  const [updateInfo, setUpdateInfo] = useState<Hi0UpdateInfo | null>(null);
  const updateCheckedOnBootRef = useRef(false);
  const hasUpdateAvailable =
    !demoMode && Boolean(updateInfo?.ok && updateInfo.updateAvailable && updateInfo.latestVersion);

  const [osOnboardingOpen, setOsOnboardingOpen] = useState<boolean>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const host = window.location.hostname.toLowerCase();
      if (params.get('demo') === '1' || host === 'demo.hi0.app' || host.startsWith('demo.')) {
        return false;
      }
      if (params.get('onboarding') === '1') return true;
      if (params.get('onboarding') === '0') return false;
      return localStorage.getItem('hi0.onboarding.v1.done') !== 'true';
    } catch {
      return false;
    }
  });
  const onboardingAutoSkipCheckedRef = useRef(false);

  // If opened from an external browser or IDE side-pane (fresh localStorage) while Hi0 Space
  // is already initialized and running, skip onboarding automatically instead of re-prompting.
  useEffect(() => {
    if (demoMode || !osOnboardingOpen || onboardingAutoSkipCheckedRef.current) return;
    onboardingAutoSkipCheckedRef.current = true;
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('onboarding') === '1') return;
    } catch {
      // Ignore URL errors
    }
    let cancelled = false;
    void Promise.all([
      fetch('/api/space').then((r) => (r.ok ? (r.json() as Promise<{ ok?: boolean; initialized?: boolean }>) : null)),
      fetch('/api/status').then((r) =>
        r.ok ? (r.json() as Promise<{ ok?: boolean; vm?: { waylandReady?: boolean } }>) : null,
      ),
    ])
      .then(([space, status]) => {
        if (cancelled) return;
        if (space?.ok && space.initialized && status?.ok && status.vm?.waylandReady) {
          try {
            localStorage.setItem('hi0.onboarding.v1.done', 'true');
          } catch {
            // Ignore storage errors
          }
          setOsOnboardingOpen(false);
        }
      })
      .catch(() => null);
    return () => {
      cancelled = true;
    };
  }, [demoMode, osOnboardingOpen]);

  const [postOnboardingBootOpen, setPostOnboardingBootOpen] = useState<boolean>(false);

  const [customWallpaperUrl, setCustomWallpaperUrl] = useState<string | null>(null);
  const [uploadingWallpaper, setUploadingWallpaper] = useState(false);

  const [controlState, setControlState] = useState<ControlState>('AGENT_CONTROL');
  const [controlLocked, setControlLocked] = useState<boolean>(false);
  const [waitingExternalTakeover, setWaitingExternalTakeover] = useState<boolean>(false);
  const lastHumanInputAtRef = useRef<number>(Date.now());
  const [waylandReady, setWaylandReady] = useState(false);
  const [vmRunning, setVmRunning] = useState(false);
  const [bootstrapIssue, setBootstrapIssue] = useState<StageBootstrapIssue | null>(null);
  const [retryingBootstrap, setRetryingBootstrap] = useState(false);
  const [vmResources, setVmResources] = useState<RuntimeResourcesInfo | null>(null);
  const [vmGpu, setVmGpu] = useState<RuntimeGpuInfo | null>(null);
  const [firewallActive, setFirewallActive] = useState(false);
  const [blockedCidrs, setBlockedCidrs] = useState<string[]>([]);
  const [workspaceDir, setWorkspaceDir] = useState('');
  const [apps, setApps] = useState<GuestAppInfo[]>(DEFAULT_GUEST_APPS);

  // Silently check for app updates on boot and surface a macOS-style red badge on Settings (never auto-popup).
  useEffect(() => {
    if (demoMode || osOnboardingOpen || postOnboardingBootOpen || updateCheckedOnBootRef.current) {
      return;
    }
    updateCheckedOnBootRef.current = true;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void fetch('/api/system/update-check')
        .then((res) => (res.ok ? res.json() : null))
        .then((data: Hi0UpdateInfo | null) => {
          if (cancelled || !data?.ok) return;
          setUpdateInfo(data);
        })
        .catch(() => {
          // Ignore offline errors silently
        });
    }, 3000);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [demoMode, osOnboardingOpen, postOnboardingBootOpen]);

  useEffect(() => {
    if (!vmRunning) return;
    void fetch('/api/system/theme', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ theme }),
    }).catch(() => null);
  }, [theme, vmRunning, waylandReady]);

  // Unified desktop window z-index allocator shared by Wayland windows, Chromium, and First-Party Native Apps.
  // Normal windows sit in 100..3099 (below Pinned 3200..3799, Dock 4000, Dynamic Island 4250).
  const windowZRef = useRef(100);
  const allocateWindowZ = useCallback(() => {
    windowZRef.current = windowZRef.current >= 3090 ? 101 : windowZRef.current + 1;
    return windowZRef.current;
  }, []);
  const getTopWindowZ = useCallback(() => windowZRef.current, []);

  // First-Party Native System Apps state (文件管理器, 备忘录, 预览, 提示, 密码; 终端 runs native Foot PTY)
  const [focusedNativeApp, setFocusedNativeApp] = useState<NativeAppId | null>(null);
  const [nativeApps, setNativeApps] = useState<Record<NativeAppId, NativeAppWindowState>>({
    files: { id: 'files', open: false, minimized: false, zIndex: 100 },
    notes: { id: 'notes', open: false, minimized: false, zIndex: 100 },
    preview: { id: 'preview', open: false, minimized: false, zIndex: 100 },
    guide: { id: 'guide', open: false, minimized: false, zIndex: 100 },
    passwords: { id: 'passwords', open: false, minimized: false, zIndex: 100 },
    activity: { id: 'activity', open: false, minimized: false, zIndex: 100 },
    agent: { id: 'agent', open: false, minimized: false, zIndex: 100 },
    shell: { id: 'shell', open: false, minimized: false, zIndex: 100 },
  });
  const [shellRuns, setShellRuns] = useState<LiveShellRun[]>([]);
  const [shellAutoOpen, setShellAutoOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem('hi0.shell.autoOpen') === '1';
    } catch {
      return false;
    }
  });
  const shellAutoOpenRef = useRef(shellAutoOpen);
  useEffect(() => {
    shellAutoOpenRef.current = shellAutoOpen;
    try {
      localStorage.setItem('hi0.shell.autoOpen', shellAutoOpen ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }, [shellAutoOpen]);
  const [agentRequestedRoute, setAgentRequestedRoute] = useState<{
    route: AgentAppRoute;
    seq: number;
  } | null>(null);
  const [zeroNudgeDismissed, setZeroNudgeDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('hi0.zero.nudge.dismissed') === '1';
    } catch {
      return false;
    }
  });

  const openNativeApp = useCallback(
    (id: NativeAppId, targetPath?: string | null) => {
      if (demoMode && id === 'passwords') {
        return;
      }
      wlandRef.current?.input.blur();
      const z = allocateWindowZ();
      setFocusedNativeApp(id);
      setNativeApps((prev) => ({
        ...prev,
        [id]: {
          ...prev[id],
          open: true,
          minimized: false,
          zIndex: z,
          ...(targetPath !== undefined ? { targetPath } : {}),
        },
      }));
    },
    [allocateWindowZ, demoMode],
  );
  const openNativeAppRef = useRef(openNativeApp);
  openNativeAppRef.current = openNativeApp;

  const focusNativeApp = useCallback(
    (id: NativeAppId) => {
      wlandRef.current?.input.blur();
      setFocusedNativeApp(id);
      setNativeApps((prev) => {
        const cur = prev[id];
        if (!cur) return prev;
        if (!cur.minimized && cur.zIndex === windowZRef.current) {
          return prev;
        }
        const z = allocateWindowZ();
        return {
          ...prev,
          [id]: { ...cur, minimized: false, zIndex: z },
        };
      });
    },
    [allocateWindowZ],
  );

  const minimizeNativeApp = useCallback((id: NativeAppId) => {
    setNativeApps((prev) => ({
      ...prev,
      [id]: { ...prev[id], minimized: true },
    }));
    setFocusedNativeApp((curr) => (curr === id ? null : curr));
  }, []);

  const closeNativeApp = useCallback((id: NativeAppId) => {
    setNativeApps((prev) => ({
      ...prev,
      [id]: { ...prev[id], open: false, minimized: false },
    }));
    setFocusedNativeApp((curr) => (curr === id ? null : curr));
  }, []);

  const [windows, setWindows] = useState<WindowEntry[]>([]);
  const [agentStageWindowCount, setAgentStageWindowCount] = useState(0);
  const [firstRunTour, setFirstRunTour] = useState<FirstRunTourState>(() => loadFirstRunTourState());
  const [starterRevealReady, setStarterRevealReady] = useState(false);
  const [starterRevealSeq, setStarterRevealSeq] = useState(0);
  const [connectedExternalClients, setConnectedExternalClients] = useState<ConnectedExternalClient[]>([]);

  const updateFirstRunTour = useCallback(
    (updater: (prev: FirstRunTourState) => FirstRunTourState) => {
      setFirstRunTour((prev) => {
        const next = updater(prev);
        if (next !== prev) {
          saveFirstRunTourState(next);
        }
        return next;
      });
    },
    [],
  );
  const [agentActivity, setAgentActivity] = useState<LocalizableActivitySummary | null>(null);
  const [activityEntries, setActivityEntries] = useState<LiveActivityEntry[]>([]);
  const [liveHierarchies, setLiveHierarchies] = useState<LiveActivityHierarchy[]>([]);
  const [traceReplayModal, setTraceReplayModal] = useState<{ open: boolean; traceId: string | null }>({
    open: false,
    traceId: null,
  });
  const [recentOutputs, setRecentOutputs] = useState<LiveWorkspaceOutput[]>([]);
  const [outputsSeenAtMs, setOutputsSeenAtMs] = useState<number | null>(() => readOutputsSeenAtMs());
  const recentOutputsRef = useRef<LiveWorkspaceOutput[]>([]);
  recentOutputsRef.current = recentOutputs;
  const markOutputsSeen = useCallback((list?: readonly LiveWorkspaceOutput[]) => {
    const target = list ?? recentOutputsRef.current;
    const next = Math.max(Date.now(), computeMaxOutputMtimeMs(target));
    setOutputsSeenAtMs((prev) => {
      const resolved = prev !== null && prev >= next ? prev : next;
      writeOutputsSeenAtMs(resolved);
      return resolved;
    });
  }, []);
  const unseenOutputsCount = useMemo(
    () => countUnseenOutputs(recentOutputs, outputsSeenAtMs),
    [recentOutputs, outputsSeenAtMs],
  );
  const [recentMcpClients, setRecentMcpClients] = useState<Array<{ name: string; lastSeenAt: number }>>([]);
  const [blockedNotice, setBlockedNotice] = useState<BlockedAgentNotice | null>(null);
  const [activityDrawerOpen, setActivityDrawerOpen] = useState(false);
  const [activityRequestedTab, setActivityRequestedTab] = useState<{
    tab: 'stream' | 'outputs';
    seq: number;
  } | null>(null);
  const [dockOutputsOpen, setDockOutputsOpen] = useState(false);
  const [actionHighlight, setActionHighlight] = useState<LiveActivityHighlight | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const [takeoverReason, setTakeoverReason] = useState<string | null>(null);
  const [handoffState, setHandoffState] = useState<HandoffState | null>(null);
  const [pendingApprovals, setPendingApprovals] = useState<ApprovalRequest[]>([]);
  const [pendingFolderLinks, setPendingFolderLinks] = useState<PendingHostFolderLinkRequest[]>([]);
  const [launcherOpen, setLauncherOpen] = useState(false);
  const [launcherCategory, setLauncherCategory] = useState<'all' | UnifiedAppCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [appStoreOpen, setAppStoreOpen] = useState(false);
  const [appStoreMode, setAppStoreMode] = useState<AppStoreMode>('discover');
  const [uninstallingAppId, setUninstallingAppId] = useState<string | null>(null);
  const [confirmUninstallApp, setConfirmUninstallApp] = useState<GuestAppInfo | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [pinnedDockIds, setPinnedDockIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('hi0.dock.pinned');
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
    } catch {
      return [];
    }
  });
  const [dockPeek, setDockPeek] = useState(false);
  const [fsBarPeek, setFsBarPeek] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsRequestedRoute, setSettingsRequestedRoute] = useState<{
    route: SettingsRouteId;
    seq: number;
  } | null>(null);
  const openSettingsAt = useCallback((route: SettingsRouteId) => {
    setSettingsRequestedRoute((prev) => ({ route, seq: (prev?.seq ?? 0) + 1 }));
    setSettingsOpen(true);
  }, []);
  const [agentBusy, setAgentBusy] = useState(false);
  const [externalPrompt, setExternalPrompt] = useState<{
    id: number;
    text: string;
    autoSend?: boolean;
  } | null>(null);
  const [toasts, setToasts] = useState<DesktopNotificationPayload[]>([]);
  const [vaultCapturePrompt, setVaultCapturePrompt] = useState<VaultCapturePromptPayload | null>(null);
  const [vaultCaptureSaving, setVaultCaptureSaving] = useState(false);
  const [vaultAutofillOffer, setVaultAutofillOffer] = useState<VaultAutofillOfferPayload | null>(null);
  const [vaultAutofillBusyId, setVaultAutofillBusyId] = useState<string | null>(null);
  const vaultPromptTimerRef = useRef<number | null>(null);
  const vaultOfferTimerRef = useRef<number | null>(null);
  const promptSeqRef = useRef(0);
  const windowActionRef = useRef<((action: AgentWindowActionPayload) => void) | null>(null);
  const seenLaunchIssuesRef = useRef<Set<string>>(new Set());

  const dispatchAgentPrompt = useCallback((text: string, autoSend = false) => {
    promptSeqRef.current += 1;
    setExternalPrompt({ id: promptSeqRef.current, text, autoSend });
  }, []);

  const pushDesktopToast = useCallback(
    (toast: DesktopNotificationPayload, durationMs = 5500) => {
      setToasts((prev) => [...prev.slice(-2), toast]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((item) => item.id !== toast.id));
      }, durationMs);
    },
    [],
  );
  const [installingId, setInstallingId] = useState<RuntimeAppId | null>(null);
  const [launchingIds, setLaunchingIds] = useState<ReadonlySet<string>>(() => new Set());
  const launchTimersRef = useRef<Map<string, number>>(new Map());
  const prevWindowCountRef = useRef(0);
  const closeRefreshTimerRef = useRef<number | null>(null);

  const clearLaunching = useCallback((appId: string) => {
    const t = launchTimersRef.current.get(appId);
    if (t !== undefined) {
      window.clearTimeout(t);
      launchTimersRef.current.delete(appId);
    }
    setLaunchingIds((prev) => {
      if (!prev.has(appId)) return prev;
      const next = new Set(prev);
      next.delete(appId);
      return next;
    });
  }, []);

  const markLaunching = useCallback(
    (appId: string) => {
      const prevTimer = launchTimersRef.current.get(appId);
      if (prevTimer !== undefined) window.clearTimeout(prevTimer);
      setLaunchingIds((prev) => {
        if (prev.has(appId)) return prev;
        const next = new Set(prev);
        next.add(appId);
        return next;
      });
      const timer = window.setTimeout(() => {
        launchTimersRef.current.delete(appId);
        setLaunchingIds((prev) => {
          if (!prev.has(appId)) return prev;
          const next = new Set(prev);
          next.delete(appId);
          return next;
        });
      }, 5000);
      launchTimersRef.current.set(appId, timer);
    },
    [],
  );

  useEffect(() => {
    if (launchingIds.size === 0) return;
    for (const appId of launchingIds) {
      const entry = apps.find((a) => a.id === appId);
      if (findMatchingWindows(windows, entry ?? appId).length > 0) {
        clearLaunching(appId);
      }
    }
  }, [apps, clearLaunching, launchingIds, windows]);

  const handleCommitVaultCapture = useCallback(async () => {
    if (!vaultCapturePrompt || vaultCaptureSaving) return;
    setVaultCaptureSaving(true);
    try {
      const res = await fetch('/api/agent/vault/capture/commit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ promptId: vaultCapturePrompt.promptId }),
      });
      const body = (await res.json().catch(() => ({ ok: false }))) as { ok?: boolean; error?: string };
      if (res.ok && body.ok) {
        const savedLabel = vaultCapturePrompt.label;
        const wasUpdate = vaultCapturePrompt.isUpdate;
        setVaultCapturePrompt(null);
        pushDesktopToast({
          id: `vault-saved-${Date.now()}`,
          title: wasUpdate
            ? t('desktop.vault.updatedToast', { label: savedLabel })
            : t('desktop.vault.savedToast', { label: savedLabel }),
          tone: 'success',
          createdAt: new Date().toISOString(),
        });
      } else {
        pushDesktopToast({
          id: `vault-save-err-${Date.now()}`,
          title: t('desktop.vault.saveFailed'),
          body: body.error ?? t('desktop.vault.pleaseRetry'),
          tone: 'warning',
          createdAt: new Date().toISOString(),
        });
      }
    } finally {
      setVaultCaptureSaving(false);
    }
  }, [pushDesktopToast, t, vaultCapturePrompt, vaultCaptureSaving]);

  const handleDismissVaultCapture = useCallback(async () => {
    const current = vaultCapturePrompt;
    setVaultCapturePrompt(null);
    if (!current) return;
    void fetch('/api/agent/vault/capture/dismiss', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ promptId: current.promptId }),
    }).catch(() => undefined);
  }, [vaultCapturePrompt]);

  const handleAcceptVaultAutofill = useCallback(
    async (credentialId: string) => {
      if (!vaultAutofillOffer || vaultAutofillBusyId) return;
      setVaultAutofillBusyId(credentialId);
      try {
        const res = await fetch('/api/agent/vault/autofill', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            credentialId,
            targetUrl: vaultAutofillOffer.targetUrl,
            submit: false,
          }),
        });
        const body = (await res.json().catch(() => ({ ok: false }))) as { ok?: boolean; error?: string };
        if (res.ok && body.ok) {
          setVaultAutofillOffer(null);
        } else {
          pushDesktopToast({
            id: `vault-fill-err-${Date.now()}`,
            title: t('desktop.vault.autofillFailed'),
            body: body.error ?? t('desktop.vault.autofillNoForm'),
            tone: 'warning',
            createdAt: new Date().toISOString(),
          });
        }
      } finally {
        setVaultAutofillBusyId(null);
      }
    },
    [pushDesktopToast, t, vaultAutofillBusyId, vaultAutofillOffer],
  );

  useEffect(
    () => () => {
      for (const t of launchTimersRef.current.values()) window.clearTimeout(t);
      launchTimersRef.current.clear();
      if (closeRefreshTimerRef.current !== null) window.clearTimeout(closeRefreshTimerRef.current);
      if (vaultPromptTimerRef.current !== null) window.clearTimeout(vaultPromptTimerRef.current);
      if (vaultOfferTimerRef.current !== null) window.clearTimeout(vaultOfferTimerRef.current);
    },
    [],
  );
  const [resetting, setResetting] = useState(false);
  const [agentRevision, setAgentRevision] = useState(0);
  const [onboardingDefaultDir, setOnboardingDefaultDir] = useState<string | null>(null);
  const [editingSpaceDir, setEditingSpaceDir] = useState(false);
  const [spaceDirDraft, setSpaceDirDraft] = useState('');
  const [changingSpaceDir, setChangingSpaceDir] = useState(false);
  const [spaceDirError, setSpaceDirError] = useState<string | null>(null);

  const wlandRef = useRef<Wland | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const handoffAutoRaisedRef = useRef(false);

  const refreshStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/status');
      if (!res.ok) return;
      const data = (await res.json()) as StatusResponse;
      if (!data.ok) return;
      if (data.demoMode) {
        setDemoMode(true);
        setOsOnboardingOpen(false);
        if (typeof data.demoMcpUrl === 'string' && data.demoMcpUrl.trim()) {
          setDemoMcpUrl(data.demoMcpUrl.trim());
        }
        if (typeof data.demoSessionId === 'string' && data.demoSessionId.trim()) {
          const sid = data.demoSessionId.trim();
          setDemoSessionId(sid);
        }
      }
      setControlState(data.control.state);
      setControlLocked(Boolean(data.control.locked));
      setWaitingExternalTakeover(Boolean(data.waitingExternalTakeover));
      setVmRunning(data.vm.vmRunning);
      setWaylandReady(data.vm.waylandReady);
      if (
        !data.vm.waylandReady &&
        data.bootstrap &&
        (data.bootstrap.phase === 'error' || data.bootstrap.phase === 'need_container_cli')
      ) {
        setBootstrapIssue({
          phase: data.bootstrap.phase,
          runtimeEngine: data.bootstrap.runtimeEngine,
          error: data.bootstrap.error ?? null,
          errorCode: data.bootstrap.errorCode ?? null,
          containerDownloadUrl: data.bootstrap.containerDownloadUrl,
        });
      } else {
        setBootstrapIssue(null);
      }
      if (data.vm.resources) setVmResources(data.vm.resources);
      if (data.vm.gpu) setVmGpu(data.vm.gpu);
      setFirewallActive(Boolean(data.vm.firewallActive));
      setBlockedCidrs(Array.isArray(data.vm.blockedCidrs) ? data.vm.blockedCidrs : []);
      if (data.vm.workspaceDir) setWorkspaceDir(data.vm.workspaceDir);
      if (Array.isArray(data.vm.apps) && data.vm.apps.length > 0) {
        setApps(data.vm.apps);
      }
      if (Array.isArray(data.vm.recentLaunchIssues)) {
        for (const issue of data.vm.recentLaunchIssues) {
          if (issue.code !== 'WAYLAND_INCOMPATIBLE') continue;
          const dedupeKey = `${issue.app}:${issue.detectedAt ?? ''}`;
          if (seenLaunchIssuesRef.current.has(dedupeKey)) continue;
          seenLaunchIssuesRef.current.add(dedupeKey);
          const label = issue.title || issue.app;
          pushDesktopToast(
            {
              id: `wayland-incompat-${issue.app}-${issue.detectedAt ?? Date.now()}`,
              title: t('desktop.launch.waylandIncompatibleTitle', { label }),
              body: t('desktop.launch.waylandIncompatibleReason'),
              tone: 'warning',
              createdAt: new Date().toISOString(),
            },
            11000,
          );
        }
      }
    } catch {
      // Hub booting
    }
  }, [pushDesktopToast, t]);

  const refreshApprovals = useCallback(async () => {
    try {
      const res = await fetch('/api/agent/approvals');
      if (!res.ok) return;
      const data = (await res.json()) as {
        ok?: boolean;
        pending?: ApprovalRequest[];
      };
      if (data.ok && Array.isArray(data.pending)) {
        setPendingApprovals(data.pending);
      }
    } catch {
      // Ignore while booting
    }
  }, []);

  const systemAgent = useSystemAgent({
    enabled: builtinAgentEnabled,
    agentRevision,
    onWsConnected: () => {
      void refreshApprovals();
    },
    onApprovalRequested: (request) => {
      setPendingApprovals((prev) => upsertPendingApproval(prev, request));
    },
    onApprovalResolved: (id) => {
      setPendingApprovals((prev) => removePendingApproval(prev, id));
    },
    onHandoffEvent: (handoff) => {
      setHandoffState(handoff.active ? handoff : null);
    },
    onWindowAction: (action) => {
      windowActionRef.current?.(action);
    },
    onNotify: pushDesktopToast,
    onVaultCapturePrompt: (prompt) => {
      setVaultCapturePrompt(prompt);
      setVaultAutofillOffer(null);
      if (vaultPromptTimerRef.current !== null) window.clearTimeout(vaultPromptTimerRef.current);
      vaultPromptTimerRef.current = window.setTimeout(() => {
        vaultPromptTimerRef.current = null;
        setVaultCapturePrompt((curr) => (curr?.promptId === prompt.promptId ? null : curr));
      }, 55_000);
    },
    onVaultAutofillOffer: (offer) => {
      setVaultAutofillOffer(offer);
      if (vaultOfferTimerRef.current !== null) window.clearTimeout(vaultOfferTimerRef.current);
      vaultOfferTimerRef.current = window.setTimeout(() => {
        vaultOfferTimerRef.current = null;
        setVaultAutofillOffer((curr) => (curr?.offerId === offer.offerId ? null : curr));
      }, 18_000);
    },
    onAgentBusyChange: setAgentBusy,
  });

  const openAgentNativeApp = useCallback(
    (targetRoute?: AgentAppRoute) => {
      if (targetRoute) {
        setAgentRequestedRoute((prev) => ({
          route: targetRoute,
          seq: (prev?.seq ?? 0) + 1,
        }));
      }
      openNativeApp('agent');
    },
    [openNativeApp],
  );

  const refreshWallpaper = useCallback(async () => {
    try {
      const res = await fetch('/api/wallpaper');
      if (!res.ok) return;
      const data = (await res.json()) as WallpaperResponse;
      if (!data.ok) return;
      setCustomWallpaperUrl(data.url);
      syncCustomWallpaper(data.url, Boolean(data.hasCustom));
    } catch {
      // Ignore
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
    void refreshApprovals();
    void refreshWallpaper();
    const timer = window.setInterval(() => void refreshStatus(), 2500);
    return () => window.clearInterval(timer);
  }, [refreshStatus, refreshApprovals, refreshWallpaper]);

  useEffect(() => {
    let cancelled = false;
    let retryTimer: number | null = null;

    const checkSpace = async () => {
      try {
        const res = await fetch('/api/space');
        if (cancelled) return;
        if (!res.ok) return;
        const data = (await res.json()) as SpaceStatusResponse;
        if (cancelled || !data.ok) return;
        if (data.spaceDir) setWorkspaceDir(data.spaceDir);
        if (!data.initialized) {
          setOnboardingDefaultDir(data.defaultSpaceDir || data.spaceDir);
        } else {
          setOnboardingDefaultDir(null);
        }
      } catch {
        if (!cancelled) {
          retryTimer = window.setTimeout(() => void checkSpace(), 1500);
        }
      }
    };

    void checkSpace();
    return () => {
      cancelled = true;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
    };
  }, []);

  useEffect(() => {
    if (!settingsOpen) {
      setEditingSpaceDir(false);
      setSpaceDirError(null);
    }
  }, [settingsOpen]);

  useEffect(() => {
    let cancelled = false;
    let ws: WebSocket | null = null;
    let retryTimer: number | null = null;
    let attempt = 0;

    const scheduleReconnect = () => {
      if (cancelled || retryTimer !== null) return;
      const delay = Math.min(3000, 700 + attempt * 500);
      attempt += 1;
      retryTimer = window.setTimeout(() => {
        retryTimer = null;
        connect();
      }, delay);
    };

    const connect = () => {
      if (cancelled) return;
      const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
      const sock = new WebSocket(`${protocol}://${window.location.host}/ws/control`);
      ws = sock;
      wsRef.current = sock;
      sock.onopen = () => {
        attempt = 0;
      };
      sock.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as HubServerEvent;
          if (msg.type === 'session.state') {
            setControlState(msg.state);
            setControlLocked(Boolean(msg.locked));
            if (msg.state !== 'AWAITING_HUMAN') {
              setTakeoverReason(null);
              setWaitingExternalTakeover(false);
            } else {
              if (msg.takeover?.reason) {
                setTakeoverReason(msg.takeover.reason);
              }
              void refreshStatus();
            }
            if (msg.state !== 'AGENT_CONTROL') {
              setAgentActivity(null);
              setActionHighlight(null);
            } else {
              setBlockedNotice(null);
            }
          } else if (msg.type === 'action.intent') {
            setAgentActivity({
              summary: msg.summary || `Agent · ${msg.tool}`,
              summaryI18n: msg.summaryI18n,
            });
            if (msg.highlight) {
              const incoming: LiveActivityHighlight = {
                ...msg.highlight,
                actionId: msg.actionId,
                tier: msg.tier,
                tool: msg.tool,
                summary: msg.summary,
                summaryI18n: msg.summaryI18n,
              };
              setActionHighlight((prev) =>
                prev?.actionId && prev.actionId === incoming.actionId
                  ? { ...prev, ...incoming }
                  : incoming,
              );
              if (highlightTimerRef.current !== null) {
                window.clearTimeout(highlightTimerRef.current);
              }
              const holdMs = Math.max(1800, (msg.highlight.durationMs ?? 0) + 1200);
              highlightTimerRef.current = window.setTimeout(() => {
                setActionHighlight(null);
                highlightTimerRef.current = null;
              }, holdMs);
            }
          } else if (msg.type === 'action.result') {
            setAgentActivity(null);
          } else if (msg.type === 'takeover.requested') {
            setTakeoverReason(msg.reason);
          }
        } catch {
          // Ignore
        }
      };
      sock.onerror = () => {
        try {
          sock.close();
        } catch {
          // Ignore
        }
      };
      sock.onclose = () => {
        if (wsRef.current === sock) {
          wsRef.current = null;
        }
        if (!cancelled) {
          scheduleReconnect();
        }
      };
    };

    const onWake = () => {
      if (cancelled || document.hidden) return;
      if (!wsRef.current || wsRef.current.readyState === WebSocket.CLOSED) {
        if (retryTimer !== null) {
          window.clearTimeout(retryTimer);
          retryTimer = null;
        }
        attempt = 0;
        connect();
      }
    };

    connect();
    window.addEventListener('online', onWake);
    document.addEventListener('visibilitychange', onWake);

    return () => {
      cancelled = true;
      window.removeEventListener('online', onWake);
      document.removeEventListener('visibilitychange', onWake);
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
        highlightTimerRef.current = null;
      }
      wsRef.current = null;
      ws?.close();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    let ws: WebSocket | null = null;
    let retryTimer: number | null = null;

    const connect = () => {
      if (cancelled) return;
      const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
      ws = new WebSocket(`${protocol}://${window.location.host}/ws/activity`);
      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as
            | {
                type: 'activity.snapshot';
                entries: LiveActivityEntry[];
                recentOutputs: LiveWorkspaceOutput[];
                recentClients: Array<{ name: string; lastSeenAt: number }>;
                pendingFolderLinkRequests?: PendingHostFolderLinkRequest[];
                liveHierarchies?: LiveActivityHierarchy[];
                shellRuns?: LiveShellRun[];
              }
            | { type: 'shell.start'; run: LiveShellRun }
            | { type: 'shell.chunk'; runId: string; stream: 'stdout' | 'stderr'; chunk: string }
            | { type: 'shell.done'; run: LiveShellRun }
            | { type: 'activity.start'; entry: LiveActivityEntry; liveHierarchy?: LiveActivityHierarchy }
            | { type: 'activity.chunk'; actionId: string; stream: 'stdout' | 'stderr'; chunk: string }
            | {
                type: 'activity.highlight';
                actionId: string;
                userId?: string;
                userDisplayName?: string;
                userColor?: string;
                tier: LiveActivityHighlight['tier'];
                tool: string;
                summary: string;
                summaryI18n?: ActivitySummaryI18n;
                highlight: LiveActivityHighlight;
              }
            | {
                type: 'activity.done';
                entry: LiveActivityEntry;
                recentOutputs?: LiveWorkspaceOutput[];
                liveHierarchy?: LiveActivityHierarchy;
              }
            | {
                type: 'activity.blocked';
                actionId: string;
                client: string;
                tool: string;
                summary: string;
                summaryI18n?: ActivitySummaryI18n;
                at: number;
              }
            | {
                type: 'space.folder_link.requested';
                request: PendingHostFolderLinkRequest;
              }
            | {
                type: 'space.folder_link.resolved';
                id: string;
                decision: 'allow' | 'deny';
              };

          if (msg.type === 'activity.snapshot') {
            setActivityEntries(Array.isArray(msg.entries) ? msg.entries : []);
            const incomingOutputs = Array.isArray(msg.recentOutputs) ? msg.recentOutputs : [];
            setRecentOutputs(incomingOutputs);
            // Seed baseline watermark once on first launch so historical workspace files never show a stale badge
            setOutputsSeenAtMs((prev) => {
              if (prev !== null) return prev;
              const baseline = Math.max(Date.now(), computeMaxOutputMtimeMs(incomingOutputs));
              writeOutputsSeenAtMs(baseline);
              return baseline;
            });
            setRecentMcpClients(Array.isArray(msg.recentClients) ? msg.recentClients : []);
            if (Array.isArray(msg.pendingFolderLinkRequests)) {
              setPendingFolderLinks(msg.pendingFolderLinkRequests);
            }
            if (Array.isArray(msg.liveHierarchies)) {
              setLiveHierarchies(msg.liveHierarchies);
            }
            if (Array.isArray(msg.shellRuns)) {
              setShellRuns(msg.shellRuns);
            }
          } else if (msg.type === 'shell.start') {
            setShellRuns((prev) => [msg.run, ...prev.filter((r) => r.runId !== msg.run.runId)].slice(0, 40));
            if (shellAutoOpenRef.current) {
              openNativeAppRef.current('shell', msg.run.runId);
            }
          } else if (msg.type === 'shell.chunk') {
            setShellRuns((prev) =>
              prev.map((r) =>
                r.runId === msg.runId
                  ? { ...r, output: `${r.output}${msg.chunk}`.slice(-65_536) }
                  : r,
              ),
            );
          } else if (msg.type === 'shell.done') {
            setShellRuns((prev) => [msg.run, ...prev.filter((r) => r.runId !== msg.run.runId)].slice(0, 40));
          } else if (msg.type === 'space.folder_link.requested') {
            setPendingFolderLinks((prev) => [
              ...prev.filter((r) => r.id !== msg.request.id),
              msg.request,
            ]);
          } else if (msg.type === 'space.folder_link.resolved') {
            setPendingFolderLinks((prev) => prev.filter((r) => r.id !== msg.id));
            if (msg.decision === 'allow') {
              void refreshStatus();
            }
          } else if (msg.type === 'activity.start') {
            setActivityEntries((prev) => [msg.entry, ...prev.filter((e) => e.actionId !== msg.entry.actionId)].slice(0, 60));
            if (msg.liveHierarchy) {
              const incomingH = msg.liveHierarchy;
              setLiveHierarchies((prev) => [incomingH, ...prev.filter((h) => h.traceId !== incomingH.traceId)].slice(0, 12));
            }
            if (msg.entry.client !== 'hi0-builtin') {
              setRecentMcpClients((prev) => [
                { name: msg.entry.client, lastSeenAt: Date.now() },
                ...prev.filter((c) => c.name !== msg.entry.client),
              ].slice(0, 8));
            }
          } else if (msg.type === 'activity.chunk') {
            setActivityEntries((prev) =>
              prev.map((ent) =>
                ent.actionId === msg.actionId
                  ? { ...ent, outputTail: `${ent.outputTail}${msg.chunk}`.slice(-16_000) }
                  : ent,
              ),
            );
          } else if (msg.type === 'activity.highlight') {
            const incoming: LiveActivityHighlight = {
              ...msg.highlight,
              actionId: msg.actionId,
              userId: msg.userId,
              userDisplayName: msg.userDisplayName,
              userColor: msg.userColor,
              tier: msg.tier,
              tool: msg.tool,
              summary: msg.summary,
              summaryI18n: msg.summaryI18n,
            };
            setActionHighlight((prev) =>
              prev?.actionId && prev.actionId === incoming.actionId
                ? { ...prev, ...incoming }
                : incoming,
            );
            if (highlightTimerRef.current !== null) {
              window.clearTimeout(highlightTimerRef.current);
            }
            const holdMs = Math.max(1800, (msg.highlight.durationMs ?? 0) + 1200);
            highlightTimerRef.current = window.setTimeout(() => {
              setActionHighlight(null);
              highlightTimerRef.current = null;
            }, holdMs);
          } else if (msg.type === 'activity.done') {
            setActivityEntries((prev) => [
              msg.entry,
              ...prev.filter((e) => e.actionId !== msg.entry.actionId),
            ].slice(0, 60));
            if (msg.liveHierarchy) {
              const incomingH = msg.liveHierarchy;
              setLiveHierarchies((prev) => [incomingH, ...prev.filter((h) => h.traceId !== incomingH.traceId)].slice(0, 12));
            }
            if (Array.isArray(msg.recentOutputs)) {
              setRecentOutputs(msg.recentOutputs);
            }
          } else if (msg.type === 'activity.blocked') {
            setBlockedNotice({
              actionId: msg.actionId,
              client: msg.client,
              tool: msg.tool,
              summary: msg.summary,
              summaryI18n: msg.summaryI18n,
              at: msg.at,
            });
          }
        } catch {
          // Ignore malformed activity frames
        }
      };
      ws.onclose = () => {
        if (!cancelled) {
          retryTimer = window.setTimeout(connect, 1500);
        }
      };
    };

    connect();
    return () => {
      cancelled = true;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
      ws?.close();
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (
        controlState === 'AGENT_CONTROL' ||
        onboardingDefaultDir !== null ||
        osOnboardingOpen ||
        postOnboardingBootOpen
      ) {
        return;
      }
      if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'k') {
        if (settingsOpen || appStoreOpen) return;
        ev.preventDefault();
        setLauncherOpen((prev) => !prev);
      } else if (ev.key === 'Escape' && launcherOpen && !appStoreOpen) {
        setLauncherOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [controlState, launcherOpen, appStoreOpen, settingsOpen, osOnboardingOpen, postOnboardingBootOpen, onboardingDefaultDir]);

  useEffect(() => {
    if (controlState !== 'AGENT_CONTROL') return;
    setLauncherOpen(false);
    setDockOutputsOpen(false);
    setContextMenu(null);
  }, [controlState]);

  const handoffVisible = isHandoffVisible(controlState, handoffState);

  useEffect(() => {
    if (!handoffVisible) {
      handoffAutoRaisedRef.current = false;
      return;
    }
    if (handoffAutoRaisedRef.current) return;
    const targetApp = resolveHandoffTargetApp(handoffState, 'chromium');
    const targetInfo = apps.find((a) => a.id === targetApp);
    const matched = findMatchingWindows(windows, targetInfo ?? targetApp);
    if (matched.length > 0) {
      matched[0].raise();
      handoffAutoRaisedRef.current = true;
    }
  }, [handoffVisible, handoffState, apps, windows]);

  useEffect(() => {
    if (launcherOpen) {
      setSearchQuery('');
      requestAnimationFrame(() => searchInputRef.current?.focus());
    }
  }, [launcherOpen]);

  const sendControl = useCallback((cmd: unknown): boolean => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(cmd));
      return true;
    }
    return false;
  }, []);

  const handleTakeover = useCallback(
    (locked = true) => {
      lastHumanInputAtRef.current = Date.now();
      const sent = sendControl({ type: 'control.takeover', clientId: 'local-console', locked });
      if (!sent) {
        void fetch('/api/control/takeover', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ clientId: 'local-console', locked }),
        }).catch(() => null);
      }
    },
    [sendControl],
  );

  const handleTemporaryTakeover = useCallback(() => {
    handleTakeover(false);
  }, [handleTakeover]);

  const handleStopAgent = useCallback(() => {
    handleTakeover(false);
  }, [handleTakeover]);

  const handleLockHuman = useCallback(() => {
    handleTakeover(true);
  }, [handleTakeover]);

  const handleUnlockHuman = useCallback(() => {
    handleTakeover(false);
  }, [handleTakeover]);

  const handleHandback = useCallback(() => {
    const sent = sendControl({
      type: 'control.handback',
      clientId: 'local-console',
      clearClipboard: true,
    });
    if (!sent) {
      void fetch('/api/control/handback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientId: 'local-console' }),
      }).catch(() => null);
    }
  }, [sendControl]);

  function handlePause() {
    if (controlState === 'PAUSED') {
      const sent = sendControl({ type: 'control.resume', clientId: 'local-console' });
      if (!sent) {
        void fetch('/api/control/resume', { method: 'POST' }).catch(() => null);
      }
    } else {
      const sent = sendControl({ type: 'control.pause', clientId: 'local-console' });
      if (!sent) {
        void fetch('/api/control/pause', { method: 'POST' }).catch(() => null);
      }
    }
  }

  // Mark workspace outputs as seen whenever the user is actively viewing the Dock outputs stack or Activity window
  useEffect(() => {
    if (dockOutputsOpen || (nativeApps.activity.open && !nativeApps.activity.minimized)) {
      markOutputsSeen(recentOutputs);
    }
  }, [dockOutputsOpen, nativeApps.activity.open, nativeApps.activity.minimized, recentOutputs, markOutputsSeen]);

  async function handleOpenWorkspaceOutput(workspacePath: string) {
    markOutputsSeen();
    const cleanRel = workspacePath.replace(/^\/workspace\/?/, '').replace(/^\/+/, '');
    const cls = classifyWorkspaceFile(cleanRel);
    if (cls.kind === 'video') {
      void openInFinder(cleanRel);
      return;
    }
    if (cls.kind === 'preview') {
      openNativeApp('preview', cleanRel);
      return;
    }
    if (cls.kind === 'editor') {
      openNativeApp('notes', cleanRel);
      return;
    }
    // Directories, archives, installers, and other binary files open in Hi0's native Files app
    // Note: cls.kind === 'browser' (.html/.htm) falls through to /api/workspace/open -> Chromium
    if (
      !cleanRel ||
      workspacePath.trim().endsWith('/') ||
      cls.kind === 'archive' ||
      cls.kind === 'installer' ||
      cls.kind === 'binary'
    ) {
      const targetDir =
        !cleanRel || workspacePath.trim().endsWith('/')
          ? cleanRel.replace(/\/+$/, '')
          : cleanRel.includes('/')
            ? cleanRel.slice(0, cleanRel.lastIndexOf('/'))
            : '';
      openNativeApp('files', targetDir);
      return;
    }
    try {
      const res = await fetch('/api/workspace/open', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: workspacePath }),
      });
      const body = (await res.json().catch(() => ({ ok: false }))) as {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !body.ok) {
        pushDesktopToast({
          id: `open-out-err-${Date.now()}`,
          title: t('desktop.output.openFailed'),
          body: body.error ?? workspacePath,
          tone: 'warning',
          createdAt: new Date().toISOString(),
        });
      } else {
        setFocusedNativeApp(null);
      }
      await refreshStatus();
    } catch {
      pushDesktopToast({
        id: `open-out-err-${Date.now()}`,
        title: t('desktop.error.serviceUnavailable'),
        body: workspacePath,
        tone: 'warning',
        createdAt: new Date().toISOString(),
      });
    }
  }

  async function launchOrInstallApp(id: RuntimeAppId, options?: { forceContainer?: boolean }) {
    const nativeId = options?.forceContainer ? null : mapRuntimeIdToNativeApp(id);
    if (nativeId) {
      setLauncherOpen(false);
      openNativeApp(nativeId);
      return;
    }

    const entry = apps.find((a) => a.id === id);
    if (entry && !isDesktopGuiApp(entry)) {
      return;
    }
    if (entry && entry.installed) {
      const existing = findMatchingWindows(windows, entry);
      if (existing.length > 0) {
        setLauncherOpen(false);
        setFocusedNativeApp(null);
        const target = existing.find((w) => !w.minimized) ?? existing[0];
        target.setVisible(true);
        if (target.minimized) target.restore();
        target.raise();
        return;
      }
    }
    if (entry && !entry.installed) {
      if (demoMode) {
        showDemoUnsupported(getDemoCopy(locale).unsupported.storeInstallBody);
        return;
      }
      setInstallingId(id);
      try {
        const res = await fetch('/api/apps/install', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ app: id }),
        });
        const body = (await res.json().catch(() => ({ ok: false }))) as {
          ok: boolean;
          code?: string;
          error?: string;
        };
        await refreshStatus();
        if (!body.ok) {
          if (demoMode && (res.status === 403 || body.code === 'DEMO_MODE_LOCKED')) {
            showDemoUnsupported(getDemoCopy(locale).unsupported.storeInstallBody);
            return;
          }
          pushDesktopToast({
            id: `install-err-${Date.now()}`,
            title: t('desktop.launch.installFailed', {
              name: entry ? formatAppTitle(entry, locale) : id,
            }),
            body: body.error ?? t('desktop.launch.tryLater'),
            tone: 'warning',
            createdAt: new Date().toISOString(),
          });
          return;
        }
      } finally {
        setInstallingId(null);
      }
    }

    setLauncherOpen(false);
    if (controlState === 'AGENT_CONTROL') {
      return;
    }
    setFocusedNativeApp(null);

    const existing = findMatchingWindows(windows, entry ?? id);
    if (existing.length > 0) {
      existing[0].raise();
    } else {
      markLaunching(id);
      try {
        const res = await fetch('/api/apps/launch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ app: id }),
        });
        const body = (await res.json().catch(() => ({ ok: false }))) as {
          ok?: boolean;
          error?: string;
          code?: string;
          title?: string;
          reason?: string;
          suggestion?: string;
          detectedAt?: number;
        };
        if (!res.ok || !body.ok) {
          clearLaunching(id);
          if (demoMode) {
            showDemoUnsupported(getDemoCopy(locale).unsupported.defaultBody);
          } else if (body.code === 'WAYLAND_INCOMPATIBLE') {
            if (body.detectedAt) {
              seenLaunchIssuesRef.current.add(`${id}:${body.detectedAt}`);
            }
            const label = body.title || (entry ? formatAppTitle(entry, locale) : id);
            pushDesktopToast(
              {
                id: `launch-incompat-${Date.now()}`,
                title: t('desktop.launch.waylandIncompatibleTitle', { label }),
                body: t('desktop.launch.waylandIncompatibleReason'),
                tone: 'warning',
                createdAt: new Date().toISOString(),
              },
              11000,
            );
          } else {
            pushDesktopToast({
              id: `launch-err-${Date.now()}`,
              title: t('desktop.launch.openFailed', {
                name: entry ? formatAppTitle(entry, locale) : id,
              }),
              body: body.error ?? t('desktop.launch.launchFailed'),
              tone: 'warning',
              createdAt: new Date().toISOString(),
            });
          }
        } else if (!entry?.preinstalled) {
          window.setTimeout(() => {
            void refreshStatus();
          }, 2400);
        }
        await refreshStatus();
      } catch {
        clearLaunching(id);
        pushDesktopToast({
          id: `launch-net-err-${Date.now()}`,
          title: t('desktop.launch.openFailed', {
            name: entry ? formatAppTitle(entry, locale) : id,
          }),
          body: t('desktop.error.serviceUnavailable'),
          tone: 'warning',
          createdAt: new Date().toISOString(),
        });
      }
    }
  }

  function handleDockAppClick(item: GuestAppInfo) {
    if (controlState === 'AGENT_CONTROL') {
      return;
    }
    const nativeId = mapRuntimeIdToNativeApp(item.id);
    if (nativeId) {
      const st = nativeApps[nativeId];
      if (!st.open) {
        openNativeApp(nativeId);
      } else if (st.minimized || focusedNativeApp !== nativeId) {
        focusNativeApp(nativeId);
      } else {
        minimizeNativeApp(nativeId);
      }
      return;
    }

    const hadNativeFocus = focusedNativeApp !== null;
    if (hadNativeFocus) {
      setFocusedNativeApp(null);
    }
    const matched = findMatchingWindows(windows, item);
    if (matched.length === 0) {
      void launchOrInstallApp(item.id);
      return;
    }
    const target = matched[0];
    if (!hadNativeFocus && target.focused && !target.minimized) {
      target.minimize();
    } else {
      target.raise();
    }
  }

  async function handleUninstallApp(id: string) {
    if (uninstallingAppId === id) return;
    setUninstallingAppId(id);
    try {
      const res = await fetch(`/api/store/app?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      const data = (await res.json().catch(() => ({ ok: false }))) as {
        ok?: boolean;
        apps?: GuestAppInfo[];
      };
      if (res.ok && data.ok && Array.isArray(data.apps)) {
        setApps(data.apps);
      } else {
        await refreshStatus();
      }
    } finally {
      setUninstallingAppId(null);
    }
  }

  async function handleWallpaperFile(file: File | undefined) {
    if (!file) return;
    setUploadingWallpaper(true);
    try {
      const res = await fetch('/api/wallpaper', {
        method: 'POST',
        headers: {
          'Content-Type': detectImageMime(file),
        },
        body: file,
      });
      if (!res.ok) return;
      const body = (await res.json()) as WallpaperResponse;
      if (body.ok && body.url) {
        setCustomWallpaperUrl(body.url);
        syncCustomWallpaper(body.url, true);
        void selectWallpaper({ kind: 'custom' });
      }
    } finally {
      setUploadingWallpaper(false);
    }
  }

  async function handleRemoveCustomWallpaper() {
    await fetch('/api/wallpaper', { method: 'DELETE' });
    setCustomWallpaperUrl(null);
    syncCustomWallpaper(null, false);
  }

  async function handleResetVm() {
    setResetting(true);
    try {
      await fetch('/api/session/reset', { method: 'POST' });
      await refreshStatus();
    } finally {
      setResetting(false);
    }
  }

  async function applySpaceSelection(nextDir: string) {
    const trimmed = nextDir.trim();
    if (!trimmed) return;
    setChangingSpaceDir(true);
    setSpaceDirError(null);
    try {
      const result = await selectSpaceDir(trimmed);
      if (!result.ok || !result.spaceDir) {
        setSpaceDirError(result.error ?? t('desktop.spaceDir.switchFailed'));
        return;
      }
      setWorkspaceDir(result.spaceDir);
      setEditingSpaceDir(false);
      setBootstrapIssue(null);
      setAgentRevision((r) => r + 1);
      if (!waylandReady) {
        void fetch('/api/system/bootstrap/start', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ forceRetry: true }),
        }).catch(() => null);
      }
      await refreshStatus();
    } catch {
      setSpaceDirError(t('desktop.error.serviceUnavailable'));
    } finally {
      setChangingSpaceDir(false);
    }
  }

  async function handleChangeSpaceDir() {
    setSpaceDirError(null);
    if (typeof window.hi0Native?.pickFolder === 'function') {
      try {
        const picked = await window.hi0Native.pickFolder();
        if (picked) {
          await applySpaceSelection(picked);
        }
      } catch {
        setSpaceDirError(t('desktop.spaceDir.pickFailed'));
      }
      return;
    }
    setSpaceDirDraft(workspaceDir);
    setEditingSpaceDir(true);
  }

  async function handleRetryBootstrapFromStage() {
    if (retryingBootstrap) return;
    setRetryingBootstrap(true);
    setBootstrapIssue(null);
    try {
      await fetch('/api/system/bootstrap/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ forceRetry: true }),
      });
      await refreshStatus();
    } catch {
      // Next status poll will surface any persistent issue
    } finally {
      setRetryingBootstrap(false);
    }
  }

  async function handleOpenExternalUrl(url: string) {
    try {
      const res = await fetch('/api/system/open-external', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      });
      if (res.ok) return;
    } catch {
      // Fallback below
    }
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  async function handleOpenSpaceFinder() {
    setSpaceDirError(null);
    const ok = await openInFinder();
    if (!ok) {
      setSpaceDirError(t('desktop.spaceDir.finderFailed'));
    }
  }

  const pinnedDockSet = useMemo(() => new Set(pinnedDockIds), [pinnedDockIds]);

  const togglePinDock = useCallback((appId: string) => {
    setPinnedDockIds((prev) => {
      const next = prev.includes(appId) ? prev.filter((id) => id !== appId) : [...prev, appId];
      try {
        localStorage.setItem('hi0.dock.pinned', JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const fullscreenWindow = useMemo(
    () => windows.find((w) => w.fullscreen && !w.minimized) ?? null,
    [windows],
  );

  useEffect(() => {
    if (!fullscreenWindow) {
      setDockPeek(false);
      setFsBarPeek(false);
    }
  }, [fullscreenWindow]);

  const dockCatalogApps = useMemo<GuestAppInfo[]>(
    () => [
      ...apps,
      {
        id: '__hi0_activity__',
        title: t('catalog.app.activity'),
        category: 'utility',
        kind: 'catalog',
        installed: true,
        preinstalled: true,
        running: nativeApps.activity.open,
        pid: null,
        pinnedInDock: false,
      },
      {
        id: '__hi0_guide__',
        title: t('catalog.app.guide'),
        category: 'utility',
        kind: 'catalog',
        installed: true,
        preinstalled: true,
        running: nativeApps.guide.open,
        pid: null,
        pinnedInDock: false,
      },
      ...(demoMode
        ? []
        : [
            {
              id: '__hi0_passwords__',
              title: t('catalog.app.passwords'),
              category: 'utility' as const,
              kind: 'catalog' as const,
              installed: true,
              preinstalled: true,
              running: nativeApps.passwords.open,
              pid: null,
              pinnedInDock: false,
            },
          ]),
    ],
    [apps, demoMode, nativeApps.activity.open, nativeApps.guide.open, nativeApps.passwords.open, t],
  );

  const openNativeDockIds = useMemo(() => {
    const ids = new Set<string>();
    if (nativeApps.files.open) ids.add('nautilus');
    if (nativeApps.notes.open) ids.add('gnome-text-editor');
    if (nativeApps.preview.open) ids.add('eog');
    if (nativeApps.activity.open) ids.add('__hi0_activity__');
    if (nativeApps.guide.open) ids.add('__hi0_guide__');
    if (!demoMode && nativeApps.passwords.open) ids.add('__hi0_passwords__');
    return ids;
  }, [
    demoMode,
    nativeApps.activity.open,
    nativeApps.files.open,
    nativeApps.guide.open,
    nativeApps.notes.open,
    nativeApps.passwords.open,
    nativeApps.preview.open,
  ]);

  const dockItems = useMemo(
    () =>
      computeDockApps(dockCatalogApps, windows, pinnedDockSet, {
        liveWindowsOnly: waylandReady,
        launchingIds,
        openNativeAppIds: openNativeDockIds,
      }),
    [dockCatalogApps, launchingIds, openNativeDockIds, pinnedDockSet, waylandReady, windows],
  );

  const pinnedDockItems = useMemo(() => {
    const pinned = dockItems.filter((item) => isPinnedDockApp(item) || pinnedDockSet.has(item.id));
    const coreOrder = ['nautilus', 'chromium', 'foot'];
    return [...pinned].sort((a, b) => {
      const ia = coreOrder.indexOf(a.id);
      const ib = coreOrder.indexOf(b.id);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return 0;
    });
  }, [dockItems, pinnedDockSet]);

  const activeDynamicDockItems = useMemo(
    () => dockItems.filter((item) => !isPinnedDockApp(item) && !pinnedDockSet.has(item.id)),
    [dockItems, pinnedDockSet],
  );

  const [renderedDynamicDock, setRenderedDynamicDock] = useState<
    Array<{ item: GuestAppInfo; exiting: boolean }>
  >([]);
  const dockExitTimersRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    const activeMap = new Map(activeDynamicDockItems.map((it) => [it.id, it]));
    setRenderedDynamicDock((prev) => {
      const next: Array<{ item: GuestAppInfo; exiting: boolean }> = [];
      const seen = new Set<string>();

      for (const entry of prev) {
        const live = activeMap.get(entry.item.id);
        if (live) {
          const timer = dockExitTimersRef.current.get(entry.item.id);
          if (timer !== undefined) {
            window.clearTimeout(timer);
            dockExitTimersRef.current.delete(entry.item.id);
          }
          next.push({ item: live, exiting: false });
          seen.add(entry.item.id);
        } else {
          next.push({ item: entry.item, exiting: true });
          seen.add(entry.item.id);
          if (!dockExitTimersRef.current.has(entry.item.id)) {
            const removeId = entry.item.id;
            const timer = window.setTimeout(() => {
              dockExitTimersRef.current.delete(removeId);
              setRenderedDynamicDock((curr) => curr.filter((e) => !(e.item.id === removeId && e.exiting)));
            }, 230);
            dockExitTimersRef.current.set(removeId, timer);
          }
        }
      }

      for (const item of activeDynamicDockItems) {
        if (seen.has(item.id)) continue;
        next.push({ item, exiting: false });
      }
      return next;
    });
  }, [activeDynamicDockItems]);

  useEffect(
    () => () => {
      for (const t of dockExitTimersRef.current.values()) window.clearTimeout(t);
      dockExitTimersRef.current.clear();
    },
    [],
  );

  const openAppContextMenu = useCallback(
    (ev: React.MouseEvent, item: GuestAppInfo, source: 'launcher' | 'dock') => {
      ev.preventDefault();
      ev.stopPropagation();
      const matched = findMatchingWindows(windows, item);
      const nativeId = mapRuntimeIdToNativeApp(item.id);
      const nativeState = nativeId ? nativeApps[nativeId] : null;
      const isNativeOpen = Boolean(nativeId && nativeState?.open);
      const isOpen = matched.length > 0 || isNativeOpen || item.running;
      const isVisible =
        matched.some((w) => !w.minimized) || Boolean(nativeId && nativeState?.open && !nativeState.minimized);
      const isBuiltinPinned = isPinnedDockApp(item);
      const isUserPinned = pinnedDockSet.has(item.id);

      const items: ContextMenuEntry[] = [
        {
          type: 'item',
          id: 'open',
          label: item.installed
            ? isOpen
              ? t('menu.app.switchToWindow')
              : t('common.open')
            : t('menu.app.installAndOpen'),
          icon: <ExternalLink size={14} aria-hidden="true" />,
          onSelect: () => {
            if (nativeId) {
              if (nativeState?.open) {
                focusNativeApp(nativeId);
              } else {
                openNativeApp(nativeId);
              }
            } else if (source === 'dock' && matched.length > 0) {
              matched[0].raise();
            } else {
              void launchOrInstallApp(item.id);
            }
          },
        },
      ];

      if (source === 'dock' && isVisible && (matched.length > 0 || isNativeOpen)) {
        items.push({
          type: 'item',
          id: 'minimize',
          label: t('stage.window.minimize'),
          icon: <Minimize2 size={14} aria-hidden="true" />,
          onSelect: () => {
            if (nativeId && isNativeOpen) {
              minimizeNativeApp(nativeId);
            } else if (matched.length > 0) {
              matched[0].minimize();
            }
          },
        });
      }

      if (item.installed && !isBuiltinPinned) {
        items.push({
          type: 'item',
          id: 'pin',
          label: isUserPinned ? t('menu.app.unpinDock') : t('menu.app.pinDock'),
          icon: isUserPinned ? <PinOff size={14} aria-hidden="true" /> : <Pin size={14} aria-hidden="true" />,
          onSelect: () => togglePinDock(item.id),
        });
      }

      if (source === 'dock' && (matched.length > 0 || isNativeOpen)) {
        if (builtinAgentEnabled) {
          const winTitle = matched[0]?.title || formatAppTitle(item, locale);
          items.push({
            type: 'item',
            id: 'ask-hi0',
            label: t('menu.app.askHi0'),
            icon: <Command size={14} aria-hidden="true" />,
            onSelect: () => {
              dispatchAgentPrompt(t('desktop.prompt.windowContext', { title: winTitle }), false);
            },
          });
        }
        items.push(
          { type: 'separator', id: 'sep-close' },
          {
            type: 'item',
            id: 'close',
            label: t('menu.app.closeWindow'),
            icon: <X size={14} aria-hidden="true" />,
            tone: 'danger',
            onSelect: () => {
              if (nativeId && isNativeOpen) {
                closeNativeApp(nativeId);
              } else {
                for (const w of matched) w.close();
              }
            },
          },
        );
      }

      if (source === 'launcher' && !item.preinstalled && item.kind !== 'builtin') {
        items.push(
          { type: 'separator', id: 'sep-uninstall' },
          {
            type: 'item',
            id: 'uninstall',
            label: t('menu.app.uninstall'),
            icon: <Trash2 size={14} aria-hidden="true" />,
            tone: 'danger',
            disabled: uninstallingAppId === item.id,
            onSelect: () => setConfirmUninstallApp(item),
          },
        );
      }

      setContextMenu({ x: ev.clientX, y: ev.clientY, items });
    },
    [
      builtinAgentEnabled,
      closeNativeApp,
      uninstallingAppId,
      dispatchAgentPrompt,
      focusNativeApp,
      locale,
      minimizeNativeApp,
      nativeApps,
      openNativeApp,
      pinnedDockSet,
      t,
      togglePinDock,
      windows,
    ],
  );

  const handleDesktopContextMenu = useCallback(
    (ev: React.MouseEvent) => {
      if (controlState === 'AGENT_CONTROL') {
        ev.preventDefault();
        return;
      }
      const target = ev.target instanceof HTMLElement ? ev.target : null;
      if (
        target?.closest(
          '.hi0-window, .hi0-nwin, .hi0-menubar, .hi0-dock, .hi0-dock-stack-popover, .hi0-launcher, .hi0-ctx-menu, .hi0-chat-shell, .hi0-chat-fab, .hi0-wallpaper-credit, .hi0-demo-promo, .hi0-demo-live-dock, [role="dialog"]',
        )
      ) {
        return;
      }
      ev.preventDefault();
      setContextMenu({
        x: ev.clientX,
        y: ev.clientY,
        items: [
          {
            type: 'item',
            id: 'wallpaper-next',
            label: t('menu.desktop.nextWallpaper'),
            icon: <Shuffle size={14} aria-hidden="true" />,
            onSelect: () => void nextRandomWallpaper(),
          },
          {
            type: 'item',
            id: 'wallpaper',
            label: t('menu.desktop.wallpaperSettings'),
            icon: <Palette size={14} aria-hidden="true" />,
            onSelect: () => openSettingsAt('appearance'),
          },
          { type: 'separator', id: 'sep-desktop-refresh' },
          {
            type: 'item',
            id: 'refresh-desktop',
            label: t('common.refresh'),
            icon: <RefreshCw size={14} aria-hidden="true" />,
            onSelect: () => {
              void Promise.all([
                refreshStatus(),
                refreshApprovals(),
                refreshWallpaper(),
                ...(builtinAgentEnabled ? [systemAgent.refreshState()] : []),
              ]);
            },
          },
        ],
      });
    },
    [
      builtinAgentEnabled,
      controlState,
      openSettingsAt,
      refreshApprovals,
      refreshStatus,
      refreshWallpaper,
      systemAgent,
      t,
    ],
  );

  const hasOtherCategoryApps = useMemo(() => {
    const installedGui = filterLauncherApps(apps, 'all', '');
    return installedGui.some((app) => resolveUnifiedAppCategory(app) === 'other');
  }, [apps]);

  const launcherCategoryTabs = useMemo(
    () => [
      { id: 'all' as const, label: t('common.all') },
      ...CORE_APP_CATEGORIES.map((cat) => ({
        id: cat.id,
        label: getLocalizedCategoryLabel(cat.id, locale),
      })),
      ...(hasOtherCategoryApps
        ? [{ id: 'other' as const, label: getLocalizedCategoryLabel('other', locale) }]
        : []),
    ],
    [hasOtherCategoryApps, locale, t],
  );

  useEffect(() => {
    if (launcherCategory === 'other' && !hasOtherCategoryApps) {
      setLauncherCategory('all');
    }
  }, [launcherCategory, hasOtherCategoryApps]);

  const filteredCatalog = useMemo(() => {
    const base = filterLauncherApps(apps, 'all', searchQuery);
    const q = searchQuery.trim().toLowerCase();
    const systemEntries: GuestAppInfo[] = [];
    const includeSystem = q.length > 0 || launcherCategory === 'all' || launcherCategory === 'utility';
    if (includeSystem) {
      const guideTitle = t('catalog.app.guide');
      if (!q || guideTitle.toLowerCase().includes(q) || 'guide 提示 指南 帮助 教程 tips 新手'.includes(q)) {
        systemEntries.push({
          id: '__hi0_guide__',
          title: guideTitle,
          category: 'utility',
          kind: 'catalog',
          installed: true,
          preinstalled: true,
          running: nativeApps.guide.open,
          pid: null,
          pinnedInDock: false,
        });
      }
      const activityTitle = t('catalog.app.activity');
      if (
        !q ||
        activityTitle.toLowerCase().includes(q) ||
        'activity 活动 执行流 产物 监控 board 灵动岛'.includes(q)
      ) {
        systemEntries.push({
          id: '__hi0_activity__',
          title: activityTitle,
          category: 'utility',
          kind: 'catalog',
          installed: true,
          preinstalled: true,
          running: nativeApps.activity.open,
          pid: null,
          pinnedInDock: false,
        });
      }
      if (!demoMode) {
        const passwordsTitle = t('catalog.app.passwords');
        if (
          !q ||
          passwordsTitle.toLowerCase().includes(q) ||
          'passwords 密码 凭据 保险箱 vault 密钥 key token'.includes(q)
        ) {
          systemEntries.push({
            id: '__hi0_passwords__',
            title: passwordsTitle,
            category: 'utility',
            kind: 'catalog',
            installed: true,
            preinstalled: true,
            running: nativeApps.passwords.open,
            pid: null,
            pinnedInDock: false,
          });
        }
      }
      const storeTitle = t('catalog.app.store');
      if (!q || storeTitle.toLowerCase().includes(q) || 'hi0 apps 应用 管理 安装 manager store'.includes(q)) {
        systemEntries.push({
          id: '__hi0_store__',
          title: storeTitle,
          category: 'utility',
          kind: 'catalog',
          installed: true,
          preinstalled: true,
          running: appStoreOpen,
          pid: null,
          pinnedInDock: false,
        });
      }
      const settingsTitle = t('catalog.app.settings');
      if (!q || settingsTitle.toLowerCase().includes(q) || '设置 系统设置 settings 偏好 preferences'.includes(q)) {
        systemEntries.push({
          id: '__hi0_settings__',
          title: settingsTitle,
          category: 'utility',
          kind: 'catalog',
          installed: true,
          preinstalled: true,
          running: settingsOpen,
          pid: null,
          pinnedInDock: false,
        });
      }
    }
    if (launcherCategory === 'all' || q) return [...base, ...systemEntries];
    const filtered = base.filter((app) => resolveUnifiedAppCategory(app) === launcherCategory);
    return launcherCategory === 'utility' ? [...filtered, ...systemEntries] : filtered;
  }, [apps, demoMode, searchQuery, launcherCategory, appStoreOpen, settingsOpen, nativeApps.activity.open, nativeApps.guide.open, nativeApps.passwords.open, t]);

  const handleLauncherItemActivate = useCallback(
    (appId: string) => {
      if (controlState === 'AGENT_CONTROL') {
        return;
      }
      if (appId === '__hi0_activity__') {
        setLauncherOpen(false);
        setSearchQuery('');
        openNativeApp('activity');
        return;
      }
      if (appId === '__hi0_guide__') {
        setLauncherOpen(false);
        setSearchQuery('');
        openNativeApp('guide');
        return;
      }
      if (appId === '__hi0_passwords__') {
        if (demoMode) return;
        setLauncherOpen(false);
        setSearchQuery('');
        openNativeApp('passwords');
        return;
      }
      if (appId === '__hi0_store__') {
        setLauncherOpen(false);
        setSearchQuery('');
        setAppStoreMode('discover');
        setAppStoreOpen(true);
        return;
      }
      if (appId === '__hi0_settings__') {
        setLauncherOpen(false);
        setSearchQuery('');
        setSettingsOpen(true);
        return;
      }
      void launchOrInstallApp(appId);
    },
    [controlState, handleTemporaryTakeover, launchOrInstallApp, openNativeApp],
  );

  const handleGuideAction = useCallback(
    (action: GuideActionId) => {
      if (action === 'open-settings') {
        setSettingsOpen(true);
      } else if (action === 'open-connect-agents') {
        openSettingsAt('mcp');
      } else if (action === 'open-security') {
        if (demoMode) {
          showDemoUnsupported();
          return;
        }
        openSettingsAt('security');
      } else if (action === 'open-launcher') {
        setLauncherOpen(true);
      } else if (action === 'open-store') {
        setAppStoreMode('discover');
        setAppStoreOpen(true);
      } else if (action === 'open-files') {
        openNativeApp('files');
      } else if (action === 'open-activity') {
        setActivityDrawerOpen(true);
      } else if (action === 'open-onboarding') {
        if (demoMode) {
          setDemoWelcomeTab('connect');
          setDemoWelcomeOpen(true);
        } else {
          setOsOnboardingOpen(true);
        }
      } else if (action === 'restart-desktop-tour') {
        const latestActionId = activityEntries[0]?.actionId ?? null;
        closeNativeApp('guide');
        setActivityDrawerOpen(false);
        setLauncherOpen(false);
        setSettingsOpen(false);
        setAppStoreOpen(false);
        setStarterRevealReady(false);
        setStarterRevealSeq((seq) => seq + 1);
        updateFirstRunTour(() =>
          createInitialFirstRunTourState(recentOutputs.length, latestActionId),
        );
      } else if (action === 'open-finder') {
        if (demoMode) {
          showDemoUnsupported();
          return;
        }
        void handleOpenSpaceFinder();
      }
    },
    [
      activityEntries,
      closeNativeApp,
      demoMode,
      handleOpenSpaceFinder,
      openNativeApp,
      openSettingsAt,
      recentOutputs.length,
      showDemoUnsupported,
      updateFirstRunTour,
    ],
  );

  const agentActive = controlState === 'AGENT_CONTROL';
  const runningActivityEntry = useMemo(
    () => activityEntries.find((entry) => entry.status === 'running') ?? null,
    [activityEntries],
  );
  const latestActivityEntry = runningActivityEntry ?? activityEntries[0] ?? null;
  const agentWorking = agentActive;
  const agentStageMode = agentActive && !osOnboardingOpen && !postOnboardingBootOpen;

  const desktopTourReady =
    !osOnboardingOpen && !postOnboardingBootOpen && (demoMode || onboardingDefaultDir === null);
  const latestEntryActionId = activityEntries[0]?.actionId ?? null;
  const hasNewAgentEntry =
    latestEntryActionId !== null && latestEntryActionId !== firstRunTour.baselineEntryId;
  const starterActive = demoMode
    ? false
    : desktopTourReady &&
      (firstRunTour.starterStatus === 'open' || firstRunTour.starterStatus === 'collapsed') &&
      !hasNewAgentEntry &&
      !agentActive;

  // Poll live demo director state when demoMode is active
  const refreshDemoDirector = useCallback(async () => {
    if (!demoMode) return;
    try {
      const res = await fetch('/api/demo/scenarios');
      if (!res.ok) return;
      const data = (await res.json()) as DemoDirectorState & { ok?: boolean };
      if (data.ok) {
        setDemoDirectorState(data);
      }
    } catch {
      // Ignore transient poll errors
    }
  }, [demoMode]);

  useEffect(() => {
    if (!demoMode) return;
    void refreshDemoDirector();
    const fast =
      demoDirectorState?.status === 'running' ||
      demoDirectorState?.status === 'takeover_prompt' ||
      demoDirectorState?.status === 'human_takeover';
    const timer = window.setInterval(() => {
      void refreshDemoDirector();
    }, fast ? 600 : 3500);
    return () => window.clearInterval(timer);
  }, [demoMode, demoDirectorState?.status, refreshDemoDirector]);

  const handleRunDemoScenario = useCallback(
    async (id: DemoLiveScenarioId) => {
      if (!demoMode) return;
      updateFirstRunTour((prev) => ({ ...prev, starterStatus: 'collapsed' }));
      try {
        const res = await fetch(`/api/demo/scenarios/${encodeURIComponent(id)}/run`, {
          method: 'POST',
        });
        if (res.ok) {
          const data = (await res.json()) as DemoDirectorState & { ok?: boolean };
          if (data.ok) setDemoDirectorState(data);
        }
      } catch {
        // Ignore network errors
      }
    },
    [demoMode, updateFirstRunTour],
  );

  const handleStopDemoScenario = useCallback(async () => {
    if (!demoMode) return;
    // Optimistically clear running UI immediately so Stop feels instantaneous.
    setDemoDirectorState((prev) =>
      prev
        ? {
            ...prev,
            status: 'idle',
            activeScenarioId: null,
            stepIndex: 0,
            totalSteps: 0,
            stepKey: null,
            stepText: '',
            takeoverRemainingMs: null,
          }
        : prev,
    );
    try {
      const res = await fetch('/api/demo/scenarios/stop', { method: 'POST' });
      if (res.ok) {
        const data = (await res.json()) as DemoDirectorState & { ok?: boolean };
        if (data.ok) setDemoDirectorState(data);
      }
      void refreshStatus();
    } catch {
      // Ignore network errors
    }
  }, [demoMode, refreshStatus]);

  const handleContinueDemoScenario = useCallback(async () => {
    if (!demoMode) return;
    try {
      const res = await fetch('/api/demo/scenarios/continue', { method: 'POST' });
      if (res.ok) {
        const data = (await res.json()) as DemoDirectorState & { ok?: boolean };
        if (data.ok) setDemoDirectorState(data);
      }
    } catch {
      // Ignore network errors
    }
  }, [demoMode]);

  // Auto-open the dedicated in-system Online Demo Welcome window once per fresh session
  // (never a fullscreen onboarding wall, and leaves Dynamic Island 100% pure for real activity).
  const demoWelcomeAutoOpenedRef = useRef(false);
  useEffect(() => {
    if (!demoMode || !desktopTourReady || !waylandReady || agentActive) return;
    if (demoWelcomeAutoOpenedRef.current) return;
    const sid = demoSessionId || 'active';
    const key = `hi0.demo.welcome.auto.${sid}`;
    try {
      if (sessionStorage.getItem(key) === '1') {
        demoWelcomeAutoOpenedRef.current = true;
        return;
      }
      sessionStorage.setItem(key, '1');
    } catch {
      // Ignore storage errors
    }
    demoWelcomeAutoOpenedRef.current = true;
    setDemoWelcomeTab('connect');
    setDemoWelcomeOpen(true);
  }, [demoMode, desktopTourReady, waylandReady, agentActive, demoSessionId]);

  // Gently unfurl the L1 starter card beneath Dynamic Island shortly after entering or replaying
  useEffect(() => {
    if (!desktopTourReady || firstRunTour.starterStatus !== 'open') {
      setStarterRevealReady(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setStarterRevealReady(true);
    }, 120);
    return () => window.clearTimeout(timer);
  }, [desktopTourReady, firstRunTour.starterStatus, firstRunTour.baselineEntryId, starterRevealSeq]);

  // Load active & enabled AI users so L1 starter card only surfaces users activated in this Space
  useEffect(() => {
    if (!starterActive || settingsOpen) return;
    let cancelled = false;
    void fetch('/api/mcp/clients')
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            ok?: boolean;
            clients?: HostMcpClientStatus[];
            users?: StarterOsUserLike[];
          } | null,
        ) => {
          if (cancelled || !data?.ok) return;
          const next = resolveActiveStarterClients(data.clients, data.users, (id) =>
            isBuiltinClientId(id) ? { id, name: BUILTIN_AGENT_META[id].name } : null,
          );
          setConnectedExternalClients(next);
        },
      )
      .catch(() => {
        // Ignore transient startup errors
      });
    return () => {
      cancelled = true;
    };
  }, [starterActive, settingsOpen]);

  // Dismiss Tips window automatically when Agent takes control so the stage stays clear
  useEffect(() => {
    if (agentActive && nativeApps.guide.open) {
      closeNativeApp('guide');
    }
  }, [agentActive, nativeApps.guide.open, closeNativeApp]);

  // Transition L1 -> done automatically once external Agent starts a fresh real run (desktop mode only)
  useEffect(() => {
    if (!desktopTourReady || demoMode) return;
    if (!agentActive && !hasNewAgentEntry) return;
    updateFirstRunTour((prev) => {
      const nextStarter =
        prev.starterStatus === 'open' || prev.starterStatus === 'collapsed'
          ? 'done'
          : prev.starterStatus;
      if (nextStarter === prev.starterStatus && prev.hadFirstAgentRun) return prev;
      return {
        ...prev,
        starterStatus: nextStarter,
        hadFirstAgentRun: true,
      };
    });
  }, [demoMode, desktopTourReady, agentActive, hasNewAgentEntry, updateFirstRunTour]);

  const activeTourCue: TourCueId | null = useMemo(
    () =>
      demoMode
        ? null
        : resolveActiveTourCue(firstRunTour, {
        desktopReady: desktopTourReady,
        hasModalOpen:
          settingsOpen ||
          appStoreOpen ||
          launcherOpen ||
          Boolean(nativeApps.guide.open && !nativeApps.guide.minimized),
        agentStageMode,
        agentStageWindowCount,
        hasBottomNarration: agentStageMode && (agentWorking || activityEntries.length > 0),
        hasNewAgentEntry,
        outputsCount: recentOutputs.length,
        dockVisible: !agentStageMode && !fullscreenWindow,
      }),
    [
      demoMode,
      firstRunTour,
      desktopTourReady,
      settingsOpen,
      appStoreOpen,
      launcherOpen,
      nativeApps.guide.open,
      nativeApps.guide.minimized,
      agentStageMode,
      agentStageWindowCount,
      agentWorking,
      activityEntries.length,
      hasNewAgentEntry,
      recentOutputs.length,
      fullscreenWindow,
    ],
  );
  const activeAgentIdentity = useMemo(() => {
    if (!agentActive) return null;
    const label =
      latestActivityEntry?.userDisplayName?.trim() ||
      latestActivityEntry?.client?.trim() ||
      '';
    const rawColor = latestActivityEntry?.userColor || actionHighlight?.userColor || '';
    const isMutedGrey = rawColor.toLowerCase() === '#64748b';
    const color =
      rawColor && !isMutedGrey
        ? rawColor
        : theme === 'light'
          ? '#1868c4'
          : '#3888f0';
    const actionSummary =
      (runningActivityEntry ? formatActivitySummary(runningActivityEntry, locale) : '') ||
      formatActivitySummary(agentActivity, locale) ||
      undefined;
    return {
      label,
      color,
      actionSummary,
      working: agentWorking,
    };
  }, [agentActive, latestActivityEntry, runningActivityEntry, actionHighlight?.userColor, agentActivity, agentWorking, theme, locale]);
  const agentRecentSteps = useMemo(
    () =>
      activityEntries.slice(0, 3).map((ent) => ({
        id: ent.actionId,
        userLabel: ent.userDisplayName || ent.client || 'Agent',
        userColor:
          ent.userColor && ent.userColor.toLowerCase() !== '#64748b'
            ? ent.userColor
            : theme === 'light'
              ? '#1868c4'
              : '#3888f0',
        summary: formatActivitySummary(ent, locale),
        status: ent.status,
        elapsedMs: ent.elapsedMs,
      })),
    [activityEntries, theme, locale],
  );

  return (
    <div
      className="hi0-desktop-root"
      data-agent-active={agentActive}
      data-agent-stage={agentStageMode}
      data-agent-working={agentWorking}
      data-fullscreen={Boolean(fullscreenWindow)}
      style={
        activeAgentIdentity?.color
          ? ({ '--hi0-agent-accent': activeAgentIdentity.color } as React.CSSProperties)
          : undefined
      }
      onContextMenu={handleDesktopContextMenu}
    >
      {/* Layer 0: Offline-First Photography / Atmospheric Wallpaper + Subtle Photographer Credit */}
      <WallpaperLayer theme={theme} />
      <div className="hi0-wallpaper-scrim" aria-hidden="true" />
      <WallpaperCredit />

      {/* Layer 1: Live Transparent Rootless Wayland Workspace */}
      <WlandStage
        waylandReady={waylandReady}
        controlState={controlState}
        bootstrapIssue={bootstrapIssue}
        retryingBootstrap={retryingBootstrap}
        onRetryBootstrap={() => void handleRetryBootstrapFromStage()}
        onChooseSpaceFolder={() => {
          if (typeof window.hi0Native?.pickFolder === 'function') {
            void handleChangeSpaceDir();
          } else {
            setSettingsRequestedRoute((prev) => ({ route: 'general', seq: (prev?.seq ?? 0) + 1 }));
            setSettingsOpen(true);
            void handleChangeSpaceDir();
          }
        }}
        onOpenExternalUrl={(url) => void handleOpenExternalUrl(url)}
        apps={apps}
        agentBusy={agentBusy}
        agentIdentity={activeAgentIdentity}
        agentRecentSteps={agentRecentSteps}
        builtinAgentEnabled={builtinAgentEnabled}
        actionHighlight={actionHighlight}
        nativeFocused={focusedNativeApp !== null}
        allocateWindowZ={allocateWindowZ}
        getTopWindowZ={getTopWindowZ}
        onWaylandWindowFocus={() => setFocusedNativeApp(null)}
        windowActionRef={windowActionRef}
        onCapsuleAction={(payload: CapsuleActionPayload) => {
          if (payload.mode === 'takeover') {
            if (controlState === 'AWAITING_HUMAN') {
              handleLockHuman();
            }
          } else if (payload.mode === 'summarize') {
            dispatchAgentPrompt(t('desktop.prompt.summarizeWindow', { title: payload.title }), true);
          } else {
            dispatchAgentPrompt(t('desktop.prompt.windowContext', { title: payload.title }), false);
          }
        }}
        onOpenActivity={() => setActivityDrawerOpen(true)}
        onRedirectNativeApp={(id) => openNativeApp(id)}
        onAgentStageCountChange={setAgentStageWindowCount}
        onWlandReady={(wl) => {
          wlandRef.current = wl;
        }}
        onWindowsChange={(list) => {
          setWindows(list);
          if (list.length < prevWindowCountRef.current) {
            if (closeRefreshTimerRef.current !== null) {
              window.clearTimeout(closeRefreshTimerRef.current);
            }
            closeRefreshTimerRef.current = window.setTimeout(() => {
              closeRefreshTimerRef.current = null;
              void refreshStatus();
            }, 350);
          }
          prevWindowCountRef.current = list.length;
        }}
      />

      {/* Hi0 OS-Native Vault Save / Auto-Fill Prompts + Quiet Kernel Toasts (top-right) */}
      {vaultCapturePrompt || vaultAutofillOffer || toasts.length > 0 ? (
        <div className="hi0-toast-stack" aria-live="polite" aria-label={t('desktop.notifications.aria')}>
          {vaultCapturePrompt ? (
            <div className="hi0-toast-card hi0-vault-prompt" role="dialog" aria-label={t('desktop.vault.saveTitle')}>
              <div className="hi0-vault-prompt__head">
                <span className="hi0-vault-prompt__icon" aria-hidden="true">
                  <KeyRound size={15} />
                </span>
                <div className="hi0-toast-card__content">
                  <strong className="hi0-toast-card__title">
                    {vaultCapturePrompt.isUpdate ? t('desktop.vault.updateTitle') : t('desktop.vault.saveTitle')}
                  </strong>
                  <p className="hi0-toast-card__body">
                    {vaultCapturePrompt.label} · {vaultCapturePrompt.username}
                  </p>
                </div>
                <button
                  type="button"
                  className="hi0-toast-card__close"
                  aria-label={t('desktop.vault.dismissSaveAria')}
                  onClick={() => void handleDismissVaultCapture()}
                >
                  <X size={13} aria-hidden="true" />
                </button>
              </div>
              <div className="hi0-vault-prompt__actions">
                <button
                  type="button"
                  className="hi0-vault-btn"
                  onClick={() => void handleDismissVaultCapture()}
                  disabled={vaultCaptureSaving}
                >
                  {t('desktop.vault.notNow')}
                </button>
                <button
                  type="button"
                  className="hi0-vault-btn hi0-vault-btn--primary"
                  onClick={() => void handleCommitVaultCapture()}
                  disabled={vaultCaptureSaving}
                >
                  {vaultCaptureSaving
                    ? t('common.saving')
                    : vaultCapturePrompt.isUpdate
                      ? t('desktop.vault.updateAction')
                      : t('common.save')}
                </button>
              </div>
            </div>
          ) : null}

          {!vaultCapturePrompt && vaultAutofillOffer ? (
            <div className="hi0-toast-card hi0-vault-prompt" role="region" aria-label={t('desktop.vault.autofillAria')}>
              <div className="hi0-vault-prompt__head">
                <span className="hi0-vault-prompt__icon" aria-hidden="true">
                  <KeyRound size={15} />
                </span>
                <div className="hi0-toast-card__content">
                  <strong className="hi0-toast-card__title">{t('desktop.vault.autofillTitle')}</strong>
                  <p className="hi0-toast-card__body">{vaultAutofillOffer.domain}</p>
                </div>
                <button
                  type="button"
                  className="hi0-toast-card__close"
                  aria-label={t('desktop.vault.dismissAutofillAria')}
                  onClick={() => setVaultAutofillOffer(null)}
                >
                  <X size={13} aria-hidden="true" />
                </button>
              </div>
              <div className="hi0-vault-prompt__list">
                {vaultAutofillOffer.credentials.map((cred) => (
                  <button
                    key={cred.id}
                    type="button"
                    className="hi0-vault-fill-row"
                    disabled={vaultAutofillBusyId !== null}
                    onClick={() => void handleAcceptVaultAutofill(cred.id)}
                  >
                    <span className="hi0-vault-fill-row__name">{cred.label}</span>
                    <span className="hi0-vault-fill-row__user">
                      {vaultAutofillBusyId === cred.id
                        ? t('desktop.vault.filling')
                        : cred.username || t('desktop.vault.clickToFill')}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {toasts.map((toast) => (
            <div key={toast.id} className="hi0-toast-card" data-tone={toast.tone}>
              <div className="hi0-toast-card__content">
                <strong className="hi0-toast-card__title">{toast.title}</strong>
                {toast.body ? <p className="hi0-toast-card__body">{toast.body}</p> : null}
              </div>
              <button
                type="button"
                className="hi0-toast-card__close"
                aria-label={t('notifications.closeAria')}
                onClick={() => setToasts((prev) => prev.filter((item) => item.id !== toast.id))}
              >
                <X size={13} aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      ) : null}

      {/* Browser Handoff Top Live Activity Pill */}
      {(() => {
        const recentId = (latestActivityEntry?.userId || latestActivityEntry?.client || '')
          .trim()
          .toLowerCase();
        const recentExternalClient = isBuiltinClientId(recentId)
          ? { id: recentId, name: BUILTIN_AGENT_META[recentId].name }
          : null;
        return (
          <HandoffBanner
            controlState={controlState}
            handoff={handoffState}
            takeoverReason={takeoverReason}
            externalClient={recentExternalClient}
            externalWaiting={waitingExternalTakeover}
            onFocusTarget={(appId) => {
              const targetInfo = apps.find((a) => a.id === appId);
              const matched = findMatchingWindows(windows, targetInfo ?? appId);
              matched[0]?.raise();
            }}
            onResumed={(mode) => {
              setHandoffState(null);
              setTakeoverReason(null);
              if (mode === 'external_ready') {
                pushDesktopToast({
                  id: `handoff-ext-ready-${Date.now()}`,
                  title: t('security.handoff.externalReadyTitle'),
                  body: recentExternalClient
                    ? t('security.handoff.externalReadyBodyNamed', {
                        name: recentExternalClient.name,
                      })
                    : t('security.handoff.externalReadyBody'),
                  tone: 'info',
                  createdAt: new Date().toISOString(),
                });
              }
              void refreshStatus();
            }}
          />
        );
      })()}

      {/* Runtime Permission Approval Card */}
      <ApprovalBanner
        pending={pendingApprovals}
        handoffVisible={handoffVisible}
        onResolved={(id) => {
          setPendingApprovals((prev) => removePendingApproval(prev, id));
        }}
      />

      {/* External Agent Host Folder Link One-Click Approval Card */}
      <HostFolderApprovalBanner
        pending={pendingFolderLinks}
        offsetBelowApproval={handoffVisible || pendingApprovals.length > 0}
        onResolved={(id, decision) => {
          setPendingFolderLinks((prev) => prev.filter((r) => r.id !== id));
          if (decision === 'allow') {
            void refreshStatus();
          }
        }}
      />

      {/* Full-viewport interaction shield during AGENT_CONTROL: only Dynamic Island (takeover) responds */}
      {agentActive ? (
        <div
          className="hi0-agent-control-shield"
          aria-hidden="true"
          onPointerDown={(ev) => {
            ev.preventDefault();
            ev.stopPropagation();
          }}
          onMouseDown={(ev) => {
            ev.preventDefault();
            ev.stopPropagation();
          }}
          onClick={(ev) => {
            ev.preventDefault();
            ev.stopPropagation();
          }}
          onDoubleClick={(ev) => {
            ev.preventDefault();
            ev.stopPropagation();
          }}
          onContextMenu={(ev) => {
            ev.preventDefault();
            ev.stopPropagation();
          }}
        />
      ) : null}

      {/* Invisible native macOS top drag strip + Centered Floating Status Capsule */}
      {!handoffVisible && !fullscreenWindow && !osOnboardingOpen && !postOnboardingBootOpen ? (
        <>
          <div
            className="hi0-shell-drag-strip"
            aria-hidden="true"
            onMouseDown={(ev) => {
              if (ev.button !== 0) return;
              window.hi0Native?.startWindowDrag?.();
            }}
            onDoubleClick={() => {
              window.hi0Native?.toggleWindowZoom?.();
            }}
          />

          {typeof document !== 'undefined' && document.documentElement?.dataset?.hi0Shell === 'windows' ? (
            <div className="hi0-shell-win-controls" role="group" aria-label="Window controls">
              <button
                type="button"
                className="hi0-shell-win-controls__btn"
                aria-label="Minimize"
                onClick={() => window.hi0Native?.minimizeWindow?.()}
              >
                <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                  <path d="M1 5h8" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
                </svg>
              </button>
              <button
                type="button"
                className="hi0-shell-win-controls__btn"
                aria-label="Maximize"
                onClick={() => window.hi0Native?.toggleWindowZoom?.()}
              >
                <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                  <rect x="1.5" y="1.5" width="7" height="7" fill="none" stroke="currentColor" strokeWidth="1.1" rx="0.8" />
                </svg>
              </button>
              <button
                type="button"
                className="hi0-shell-win-controls__btn hi0-shell-win-controls__btn--close"
                aria-label="Close"
                onClick={() => window.hi0Native?.closeWindow?.()}
              >
                <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                  <path d="M1.8 1.8l6.4 6.4M8.2 1.8L1.8 8.2" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
                </svg>
              </button>
            </div>
          ) : null}

          <AgentActivityDrawer
            open={activityDrawerOpen}
            onOpenChange={setActivityDrawerOpen}
            requestedTab={activityRequestedTab}
            controlState={controlState}
            controlLocked={controlLocked}
            agentStageActive={agentStageMode}
            entries={activityEntries}
            liveHierarchies={liveHierarchies}
            recentOutputs={recentOutputs}
            unseenOutputsCount={unseenOutputsCount}
            recentClientCount={recentMcpClients.length}
            blockedNotice={blockedNotice}
            onDismissBlocked={() => setBlockedNotice(null)}
            onClearActivity={() => {
              setActivityEntries([]);
              setLiveHierarchies([]);
              setBlockedNotice(null);
              void fetch('/api/activity', { method: 'DELETE' }).catch(() => null);
            }}
            onHandback={handleHandback}
            onTakeover={handleStopAgent}
            onLockHuman={handleLockHuman}
            onUnlockHuman={handleUnlockHuman}
            onPauseAgent={handlePause}
            onResumeAgent={handlePause}
            onOpenOutput={(path) => void handleOpenWorkspaceOutput(path)}
            onOpenTraceReplay={(traceId) => setTraceReplayModal({ open: true, traceId })}
            onRenamedSession={(traceId, nextTitle) => {
              setLiveHierarchies((prev) =>
                prev.map((h) => (h.traceId === traceId ? { ...h, traceTitle: nextTitle } : h)),
              );
            }}
            onViewOutputs={() => markOutputsSeen()}
            onExpandWindow={(initialView) => {
              setActivityDrawerOpen(false);
              openNativeApp('activity', initialView === 'gallery' ? '__gallery__' : null);
            }}
            shellRunsCount={shellRuns.length}
            runningShellCount={shellRuns.filter((r) => r.status === 'running').length}
            onOpenShellWindow={() => {
              setActivityDrawerOpen(false);
              openNativeApp('shell', shellRuns.find((r) => r.status === 'running')?.runId ?? shellRuns[0]?.runId ?? null);
            }}
            demoMode={demoMode}
            demoDirectorState={demoDirectorState}
            onRunDemoScenario={(id) => void handleRunDemoScenario(id)}
            onDemoUnsupported={showDemoUnsupported}
            starterActive={starterActive}
            starterOpen={firstRunTour.starterStatus === 'open' && starterRevealReady}
            connectedClients={connectedExternalClients}
            onStarterOpenChange={(nextOpen) => {
              if (nextOpen) setStarterRevealReady(true);
              updateFirstRunTour((prev) => ({
                ...prev,
                starterStatus: nextOpen ? 'open' : 'collapsed',
              }));
            }}
            onStarterDismiss={() => {
              updateFirstRunTour((prev) => ({
                ...prev,
                starterStatus: 'dismissed',
              }));
              pushDesktopToast({
                id: `tour-dismiss-${Date.now()}`,
                title: t('tour.l1.dismissedToastTitle'),
                body: t('tour.l1.dismissedToastBody'),
                tone: 'info',
                createdAt: new Date().toISOString(),
              });
            }}
            onOpenConnectAgents={() => {
              if (demoMode) {
                setActivityDrawerOpen(false);
                setDemoWelcomeTab('connect');
                setDemoWelcomeOpen(true);
              } else {
                openSettingsAt('mcp');
              }
            }}
            onOpenGuide={() => openNativeApp('guide')}
          />

          <TraceReplayModal
            open={traceReplayModal.open}
            initialTraceId={traceReplayModal.traceId}
            onClose={() => setTraceReplayModal({ open: false, traceId: null })}
            onExportedOutput={(savedPath) => {
              void handleOpenWorkspaceOutput(savedPath);
            }}
          />

          <FirstRunContextualTour
            activeCue={activeTourCue}
            onAcknowledgeCue={(cue) => {
              updateFirstRunTour((prev) => markTourCueSeen(prev, cue));
            }}
            onDismissAll={() => {
              updateFirstRunTour((prev) => ({
                ...prev,
                tourDismissed: true,
              }));
            }}
            onOpenGuide={() => openNativeApp('guide')}
          />

          <TraceReplayModal
            open={traceReplayModal.open}
            initialTraceId={traceReplayModal.traceId}
            onClose={() => setTraceReplayModal({ open: false, traceId: null })}
            onExportedOutput={(savedPath) => {
              void handleOpenWorkspaceOutput(savedPath);
            }}
          />
        </>
      ) : null}

      {/* Fallback quiet activity pill only when activity drawer has no entries yet */}
      {!handoffVisible && agentActivity && activityEntries.length === 0 ? (
        <div className="hi0-stage-pill" role="status">
          <span className="hi0-pill-dot hi0-pill-dot--agent" />
          <span>{formatActivitySummary(agentActivity, locale)}</span>
        </div>
      ) : null}

      {/* Fullscreen Top Edge Exit Bar & Bottom Dock Reveal Sensor */}
      {fullscreenWindow ? (
        <>
          <div
            className="hi0-fs-exit-zone"
            data-visible={fsBarPeek}
            onMouseEnter={() => setFsBarPeek(true)}
            onMouseLeave={() => setFsBarPeek(false)}
          >
            <div className="hi0-fs-exit-pill">
              <span className="hi0-fs-exit-pill__title">
                {fullscreenWindow.title || fullscreenWindow.appId || t('desktop.fullscreen.fallbackTitle')}
              </span>
              <button
                type="button"
                className="hi0-fs-exit-pill__btn"
                onClick={() => fullscreenWindow.setFullscreen(false)}
              >
                {t('desktop.fullscreen.exit')}
              </button>
              <button
                type="button"
                className="hi0-fs-exit-pill__close"
                aria-label={t('desktop.fullscreen.closeAria')}
                onClick={() => fullscreenWindow.close()}
              >
                <X size={13} aria-hidden="true" />
              </button>
            </div>
          </div>
          <div
            className="hi0-dock-reveal-zone"
            aria-hidden="true"
            onMouseEnter={() => setDockPeek(true)}
          />
        </>
      ) : null}

      {/* Layer 3: Centered Glass Bottom Dock with Crisp macOS-Style Tooltips (auto-hidden during Agent Stage) */}
      <nav
        className="hi0-dock"
        aria-label={t('dock.navAria')}
        data-hidden={agentStageMode || (Boolean(fullscreenWindow) && !dockPeek)}
        onMouseEnter={() => {
          if (fullscreenWindow) setDockPeek(true);
        }}
        onMouseLeave={() => {
          if (fullscreenWindow) setDockPeek(false);
        }}
      >
        {/* Section 1 (Left): Pinned Apps — Launchpad, Core & User-Pinned Apps, Store, Settings */}
        <ArcTooltip content={t('dock.launchpad')}>
          <button
            type="button"
            className="hi0-dock__item"
            data-active={launcherOpen}
            aria-label={t('dock.launchpad')}
            aria-expanded={launcherOpen}
            onClick={() => setLauncherOpen((prev) => !prev)}
          >
            <SystemLauncherIcon size={34} />
          </button>
        </ArcTooltip>

        {pinnedDockItems.map((item) => {
          const matched = findMatchingWindows(windows, item);
          const nativeId = mapRuntimeIdToNativeApp(item.id);
          const nativeState = nativeId ? nativeApps[nativeId] : null;
          const isOpen = waylandReady
            ? matched.length > 0 || Boolean(nativeState?.open)
            : matched.length > 0 || item.running || Boolean(nativeState?.open);
          const isFocused =
            matched.some((w) => w.focused && !w.minimized) ||
            Boolean(nativeId && nativeState?.open && !nativeState.minimized && focusedNativeApp === nativeId);
          const isInstalling = installingId === item.id;
          const isLaunching = launchingIds.has(item.id) && !isOpen;
          const title = formatAppTitle(item, locale);

          return (
            <ArcTooltip key={item.id} content={title}>
              <button
                type="button"
                className="hi0-dock__item"
                data-app={item.id}
                data-kind={item.kind ?? 'catalog'}
                data-open={isOpen}
                data-focused={isFocused}
                data-launching={isLaunching}
                disabled={isInstalling}
                aria-label={title}
                onMouseDown={(ev) => ev.preventDefault()}
                onClick={() => handleDockAppClick(item)}
                onContextMenu={(ev) => openAppContextMenu(ev, item, 'dock')}
              >
                {isInstalling ? (
                  <LoaderCircle size={20} className="hi0-spin" aria-hidden="true" />
                ) : (
                  <AppIcon app={item} size={34} />
                )}
                <span className="hi0-dock__dot" data-open={isOpen} aria-hidden="true" />
              </button>
            </ArcTooltip>
          );
        })}

        <ArcTooltip content={t('catalog.app.store')}>
          <button
            type="button"
            className="hi0-dock__item"
            data-open={appStoreOpen}
            data-active={appStoreOpen}
            aria-label={t('catalog.app.store')}
            onClick={() => {
              setAppStoreMode('discover');
              setAppStoreOpen((prev) => !prev);
            }}
          >
            <SystemStoreIcon size={34} />
            <span className="hi0-dock__dot" data-open={appStoreOpen} aria-hidden="true" />
          </button>
        </ArcTooltip>

        <ArcTooltip
          content={
            hasUpdateAvailable && updateInfo?.latestVersion
              ? `${t('catalog.app.settings')} · v${updateInfo.latestVersion}`
              : t('catalog.app.settings')
          }
        >
          <button
            type="button"
            className="hi0-dock__item"
            data-open={settingsOpen}
            data-active={settingsOpen}
            aria-label={t('catalog.app.settings')}
            onClick={() => {
              if (!settingsOpen && hasUpdateAvailable) {
                setSettingsRequestedRoute({ route: 'general', seq: Date.now() });
              }
              setSettingsOpen((prev) => !prev);
            }}
          >
            <SystemSettingsIcon size={34} />
            {hasUpdateAvailable ? (
              <span className="hi0-dock__badge" aria-hidden="true">
                1
              </span>
            ) : null}
            <span className="hi0-dock__dot" data-open={settingsOpen} aria-hidden="true" />
          </button>
        </ArcTooltip>

        {/* Section 2 (Middle): Transient Running Apps (unpinned Linux and native apps) */}
        {renderedDynamicDock.length > 0 ? (
          <span
            className="hi0-dock__sep"
            data-exiting={renderedDynamicDock.every((entry) => entry.exiting)}
            aria-hidden="true"
          />
        ) : null}

        {renderedDynamicDock.map(({ item, exiting }) => {
          const matched = findMatchingWindows(windows, item);
          const nativeId = mapRuntimeIdToNativeApp(item.id);
          const nativeState = nativeId ? nativeApps[nativeId] : null;
          const isOpen = !exiting && (matched.length > 0 || Boolean(nativeState?.open));
          const isFocused =
            !exiting &&
            (matched.some((w) => w.focused && !w.minimized) ||
              Boolean(nativeId && nativeState?.open && !nativeState.minimized && focusedNativeApp === nativeId));
          const isInstalling = installingId === item.id;
          const isLaunching = !exiting && launchingIds.has(item.id) && !isOpen;
          const title = formatAppTitle(item, locale);

          return (
            <span
              key={item.id}
              className="hi0-dock__slot"
              data-dynamic="true"
              data-exiting={exiting}
            >
              <ArcTooltip content={title}>
                <button
                  type="button"
                  className="hi0-dock__item"
                  data-app={item.id}
                  data-kind={item.kind ?? 'catalog'}
                  data-open={isOpen}
                  data-focused={isFocused}
                  data-launching={isLaunching}
                  disabled={isInstalling || exiting}
                  aria-label={title}
                  onMouseDown={(ev) => ev.preventDefault()}
                  onClick={() => handleDockAppClick(item)}
                  onContextMenu={(ev) => openAppContextMenu(ev, item, 'dock')}
                >
                  {isInstalling ? (
                    <LoaderCircle size={20} className="hi0-spin" aria-hidden="true" />
                  ) : (
                    <AppIcon app={item} size={34} />
                  )}
                  <span className="hi0-dock__dot" data-open={isOpen} aria-hidden="true" />
                </button>
              </ArcTooltip>
            </span>
          );
        })}

        {/* Section 3 (Right): Stacks (Workspace Outputs Stack) */}
        <span className="hi0-dock__sep" aria-hidden="true" />

        <DockOutputsStack
          open={dockOutputsOpen}
          onOpenChange={setDockOutputsOpen}
          outputs={recentOutputs}
          unseenCount={unseenOutputsCount}
          onOpenOutput={(path) => void handleOpenWorkspaceOutput(path)}
          onOpenFinder={() => void handleOpenSpaceFinder()}
          onViewAllOutputs={() => {
            setDockOutputsOpen(false);
            setActivityDrawerOpen(false);
            openNativeApp('activity', '__gallery__');
          }}
        />
      </nav>

      {/* Layer 4: Frosted Glass Applications Launchpad */}
      {launcherOpen ? (
        <div
          className="hi0-launcher"
          role="dialog"
          aria-modal="true"
          aria-label={t('dock.launchpad')}
          onClick={(ev) => {
            if (ev.target === ev.currentTarget) {
              setLauncherOpen(false);
            }
          }}
        >
          <div className="hi0-launcher__sheet">
            <div className="hi0-launcher__header">
              <form
                className="hi0-launcher__spotlight-row"
                onSubmit={(ev) => {
                  ev.preventDefault();
                  if (filteredCatalog.length > 0) {
                    handleLauncherItemActivate(filteredCatalog[0].id);
                  } else if (builtinAgentEnabled && searchQuery.trim()) {
                    const cmd = searchQuery.trim();
                    setLauncherOpen(false);
                    setSearchQuery('');
                    dispatchAgentPrompt(cmd, true);
                  }
                }}
              >
                <Search size={18} strokeWidth={2.1} className="hi0-launcher__spotlight-icon" aria-hidden="true" />
                <input
                  ref={searchInputRef}
                  type="text"
                  className="hi0-launcher__spotlight-input"
                  aria-label={t('desktop.launcher.searchAria')}
                  placeholder={t('common.search')}
                  value={searchQuery}
                  onChange={(ev) => setSearchQuery(ev.target.value)}
                />
                {searchQuery ? (
                  <button
                    type="button"
                    className="hi0-launcher__spotlight-clear"
                    aria-label={t('desktop.launcher.clearSearchAria')}
                    onClick={() => setSearchQuery('')}
                  >
                    <X size={13} aria-hidden="true" />
                  </button>
                ) : null}
              </form>
            </div>

            {!searchQuery.trim() ? (
              <div className="hi0-launcher__cats" role="tablist" aria-label={t('desktop.launcher.categoriesAria')}>
                {launcherCategoryTabs.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    role="tab"
                    aria-selected={launcherCategory === cat.id}
                    className="hi0-launcher__cat-pill"
                    data-active={launcherCategory === cat.id}
                    onClick={() => setLauncherCategory(cat.id)}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
            ) : null}

            <MacScrollArea className="hi0-launcher__scroll">
              {filteredCatalog.length === 0 && searchQuery.trim() ? (
                <div className="hi0-launcher__empty">
                  <ArcEmptyState
                    title={t('desktop.launcher.noMatchTitle')}
                    description={t('desktop.launcher.noMatchDesc')}
                    icon={<Search size={20} />}
                    action={
                      builtinAgentEnabled ? (
                        <ArcButton
                          size="sm"
                          variant="primary"
                          onClick={() => {
                            const cmd = searchQuery.trim();
                            setLauncherOpen(false);
                            setSearchQuery('');
                            dispatchAgentPrompt(cmd, true);
                          }}
                        >
                          {t('desktop.launcher.runWithHi0')}
                        </ArcButton>
                      ) : undefined
                    }
                  />
                </div>
              ) : filteredCatalog.length === 0 ? (
                <div className="hi0-launcher__empty-text">{t('desktop.launcher.emptyCategory')}</div>
              ) : (
                <div className="hi0-launcher__grid-wrap">
                  {(() => {
                    const renderTile = (item: GuestAppInfo, showInstallBadge: boolean) => {
                      const isBuiltinModal =
                        item.id === '__hi0_activity__' ||
                        item.id === '__hi0_guide__' ||
                        item.id === '__hi0_passwords__' ||
                        item.id === '__hi0_store__' ||
                        item.id === '__hi0_settings__';
                      const installed = item.installed;
                      const isRunning =
                        item.running ||
                        (!isBuiltinModal && findMatchingWindows(windows, item).length > 0);
                      const isInstalling = !isBuiltinModal && installingId === item.id;
                      const title = isBuiltinModal ? (item.title ?? item.id) : formatAppTitle(item, locale);
                      return (
                        <div key={item.id} className="hi0-launcher__tile-wrap" data-app={item.id}>
                          <button
                            type="button"
                            className="hi0-launcher__tile"
                            data-app={item.id}
                            data-installed={installed}
                            data-running={isRunning}
                            disabled={isInstalling}
                            onClick={() => handleLauncherItemActivate(item.id)}
                            onContextMenu={(ev) => {
                              if (!isBuiltinModal) openAppContextMenu(ev, item, 'launcher');
                            }}
                          >
                            <span className="hi0-launcher__icon">
                              {isInstalling ? (
                                <LoaderCircle size={24} className="hi0-spin" aria-hidden="true" />
                              ) : (
                                <AppIcon app={item} size={60} />
                              )}
                              {showInstallBadge && !installed && !isInstalling ? (
                                <span
                                  className="hi0-launcher__badge"
                                  aria-label={t('desktop.launcher.installOnDemandAria')}
                                >
                                  <Download size={10} aria-hidden="true" />
                                </span>
                              ) : null}
                            </span>
                            <span className="hi0-launcher__name">{title}</span>
                            {isRunning ? <span className="hi0-launcher__dot" aria-hidden="true" /> : null}
                          </button>
                        </div>
                      );
                    };

                    if (launcherCategory === 'all' && !searchQuery.trim() && filteredCatalog.length > 6) {
                      return (
                        <>
                          <div className="hi0-launcher__grid">
                            {filteredCatalog.slice(0, 6).map((item) => renderTile(item, false))}
                          </div>
                          <div className="hi0-launcher__divider" aria-hidden="true" />
                          <div className="hi0-launcher__grid">
                            {filteredCatalog.slice(6).map((item) => renderTile(item, false))}
                          </div>
                        </>
                      );
                    }
                    return (
                      <div className="hi0-launcher__grid">
                        {filteredCatalog.map((item) => renderTile(item, true))}
                      </div>
                    );
                  })()}
                </div>
              )}
            </MacScrollArea>
          </div>
        </div>
      ) : null}

      {/* First-Party Native System Apps (Files, Notes, Preview, Guide, Passwords, Activity, Agent) */}
      <NativeAppManager
        demoMode={demoMode}
        onDemoUnsupported={showDemoUnsupported}
        windows={nativeApps}
        focusedId={focusedNativeApp}
        apps={apps}
        recentOutputs={recentOutputs}
        activityEntries={activityEntries}
        shellRuns={shellRuns}
        shellAutoOpen={shellAutoOpen}
        onShellAutoOpenChange={setShellAutoOpen}
        onCancelShellRun={async (runId) => {
          await fetch(`/api/shell/runs/${encodeURIComponent(runId)}/cancel`, {
            method: 'POST',
          }).catch(() => null);
        }}
        vmResources={vmResources}
        agentController={builtinAgentEnabled ? systemAgent : null}
        agentRequestedRoute={agentRequestedRoute}
        agentControlActive={agentActive}
        theme={theme}
        onThemeChange={(next) => setThemePreference(next)}
        onOpenSettings={() => setSettingsOpen(true)}
        onFocus={focusNativeApp}
        onMinimize={minimizeNativeApp}
        onClose={closeNativeApp}
        onOpenFileInApp={(appId, relPath) => openNativeApp(appId, relPath)}
        onOpenOutput={(path) => void handleOpenWorkspaceOutput(path)}
        onGuideAction={handleGuideAction}
      />

      {/* macOS-Style Drill-Down System Settings */}
      {settingsOpen ? (
        <Suspense fallback={null}>
          <SettingsModal
            open={settingsOpen}
            onOpenChange={setSettingsOpen}
            requestedRoute={settingsRequestedRoute}
            initialUpdateInfo={updateInfo}
            onUpdateInfoChange={setUpdateInfo}
            builtinAgentEnabled={builtinAgentEnabled}
            demoMode={demoMode}
            theme={theme}
            themePreference={themePreference}
            onThemeChange={(next) => setThemePreference(next)}
            onThemePreferenceChange={setThemePreference}
            onOpenOnboarding={
              demoMode
                ? undefined
                : () => {
                    setSettingsOpen(false);
                    setOsOnboardingOpen(true);
                  }
            }
            customWallpaperUrl={customWallpaperUrl}
            uploadingWallpaper={uploadingWallpaper}
            onUploadWallpaper={(file) => void handleWallpaperFile(file)}
            onRemoveCustomWallpaper={() => void handleRemoveCustomWallpaper()}
            controlState={controlState}
            onTakeover={handleLockHuman}
            onHandback={handleUnlockHuman}
            onPauseToggle={handlePause}
            workspaceDir={workspaceDir}
            editingSpaceDir={editingSpaceDir}
            spaceDirDraft={spaceDirDraft}
            onSpaceDirDraftChange={setSpaceDirDraft}
            onCancelEditSpaceDir={() => setEditingSpaceDir(false)}
            onSubmitSpaceDir={(dir) => void applySpaceSelection(dir)}
            onChangeSpaceDir={() => void handleChangeSpaceDir()}
            onOpenSpaceFinder={() => void handleOpenSpaceFinder()}
            changingSpaceDir={changingSpaceDir}
            spaceDirError={spaceDirError}
            resetting={resetting}
            onResetVm={() => void handleResetVm()}
            onAgentChanged={() => setAgentRevision((r) => r + 1)}
            firewallActive={firewallActive}
            blockedCidrs={blockedCidrs}
            vmRunning={vmRunning}
            waylandReady={waylandReady}
            resources={vmResources}
            gpu={vmGpu}
            apps={apps}
            onAppsUpdated={(nextApps) => {
              if (Array.isArray(nextApps)) {
                setApps(nextApps);
              } else {
                void refreshStatus();
              }
            }}
          />
        </Suspense>
      ) : null}

      {appStoreOpen ? (
        <Suspense fallback={null}>
          <AppStoreModal
            open={appStoreOpen}
            demoMode={demoMode}
            onDemoUnsupported={showDemoUnsupported}
            initialMode={appStoreMode}
            onOpenChange={setAppStoreOpen}
            apps={apps}
            windows={windows}
            pinnedDockSet={pinnedDockSet}
            onTogglePinDock={togglePinDock}
            onAppsUpdated={(nextApps) => {
              if (nextApps && nextApps.length > 0) {
                setApps(nextApps);
              } else {
                void refreshStatus();
              }
            }}
            onLaunchApp={(appId) => {
              void launchOrInstallApp(appId);
            }}
          />
        </Suspense>
      ) : null}

      {!demoMode && !osOnboardingOpen && onboardingDefaultDir !== null ? (
        <Suspense fallback={null}>
          <SpaceOnboardingModal
            open
            defaultSpaceDir={onboardingDefaultDir ?? ''}
            onCompleted={(dir) => {
              setOnboardingDefaultDir(null);
              setWorkspaceDir(dir);
              setAgentRevision((r) => r + 1);
              void refreshStatus();
            }}
          />
        </Suspense>
      ) : null}

      {!demoMode && osOnboardingOpen ? (
        <Suspense fallback={null}>
          <Hi0Onboarding
            open={osOnboardingOpen}
            demoMode={demoMode}
            demoMcpUrl={demoMcpUrl}
            themePreference={themePreference}
            resolvedTheme={theme}
            onThemePreferenceChange={setThemePreference}
            customWallpaperUrl={customWallpaperUrl}
            workspaceDir={workspaceDir}
            defaultSpaceDir={onboardingDefaultDir}
            spaceInitialized={demoMode ? true : onboardingDefaultDir === null}
            onSpaceInitialized={(dir) => {
              setOnboardingDefaultDir(null);
              setWorkspaceDir(dir);
              setAgentRevision((r) => r + 1);
              void refreshStatus();
            }}
            onComplete={() => {
              if (demoMode) {
                setOsOnboardingOpen(false);
                void refreshStatus();
                return;
              }
              try {
                localStorage.setItem('hi0.onboarding.v1.done', 'true');
              } catch {
                // Ignore
              }
              setStarterRevealReady(false);
              updateFirstRunTour(() =>
                createInitialFirstRunTourState(
                  recentOutputs.length,
                  activityEntries[0]?.actionId ?? null,
                ),
              );
              setOsOnboardingOpen(false);
              setPostOnboardingBootOpen(true);
              void refreshStatus();
            }}
            onClose={() => {
              setOsOnboardingOpen(false);
              void refreshStatus();
            }}
          />
        </Suspense>
      ) : null}

      {demoMode ? (
        <DemoWelcomeWindow
          open={demoWelcomeOpen}
          activeTab={demoWelcomeTab}
          onTabChange={setDemoWelcomeTab}
          onClose={() => setDemoWelcomeOpen(false)}
          demoMcpUrl={demoMcpUrl}
          demoDirectorState={demoDirectorState}
          activityEntries={activityEntries}
          recentMcpClients={recentMcpClients}
          onRunReplay={(id) => void handleRunDemoScenario(id)}
        />
      ) : null}
      {demoMode && !osOnboardingOpen ? (
        <DemoLiveDock
          state={demoDirectorState}
          starterOpen={demoWelcomeOpen}
          hideTopPills={activityDrawerOpen || demoWelcomeOpen}
          onOpenScenarios={() => {
            setActivityDrawerOpen(false);
            setDemoWelcomeTab('runs');
            setDemoWelcomeOpen(true);
          }}
          onTakeover={() => handleTakeover()}
          onHandback={() => {
            handleHandback();
            void handleContinueDemoScenario();
          }}
          onContinue={() => void handleContinueDemoScenario()}
          onStop={() => void handleStopDemoScenario()}
          onOpenConnectMcp={() => {
            setActivityDrawerOpen(false);
            setDemoWelcomeTab('connect');
            setDemoWelcomeOpen(true);
          }}
        />
      ) : null}
      {demoMode && !osOnboardingOpen ? <DemoPromoCard /> : null}
      {demoMode ? (
        <DemoUnsupportedModal
          open={demoUnsupported.open}
          reason={demoUnsupported.reason}
          onClose={() => setDemoUnsupported({ open: false, reason: null })}
        />
      ) : null}

      <Hi0BootSplash
        open={postOnboardingBootOpen}
        theme={theme}
        sound
        leadInMs={700}
        speed={0.75}
        onDone={() => setPostOnboardingBootOpen(false)}
      />

      <SystemContextMenu menu={contextMenu} onClose={() => setContextMenu(null)} />

      <ArcDialog
        open={confirmUninstallApp !== null}
        onOpenChange={(next) => {
          if (!next) setConfirmUninstallApp(null);
        }}
      >
        <ArcDialogContent
          title={
            confirmUninstallApp
              ? t('desktop.uninstall.title', { name: formatAppTitle(confirmUninstallApp, locale) })
              : t('menu.app.uninstall')
          }
          closeLabel={t('common.cancel')}
        >
          <div className="hi0-confirm-body">
            <p className="hi0-confirm-text">{t('desktop.uninstall.description')}</p>
            <div className="hi0-confirm-actions">
              <ArcButton
                size="sm"
                variant="secondary"
                onClick={() => setConfirmUninstallApp(null)}
              >
                {t('common.cancel')}
              </ArcButton>
              <ArcButton
                size="sm"
                variant="danger"
                disabled={!confirmUninstallApp || uninstallingAppId === confirmUninstallApp.id}
                onClick={() => {
                  if (!confirmUninstallApp) return;
                  const targetId = confirmUninstallApp.id;
                  setConfirmUninstallApp(null);
                  setPinnedDockIds((prev) => {
                    const next = prev.filter((id) => id !== targetId);
                    try {
                      localStorage.setItem('hi0.dock.pinned', JSON.stringify(next));
                    } catch {
                      // Ignore
                    }
                    return next;
                  });
                  void handleUninstallApp(targetId);
                }}
              >
                {t('desktop.uninstall.confirm')}
              </ArcButton>
            </div>
          </div>
        </ArcDialogContent>
      </ArcDialog>

      {/* Gentle First-Entry Discovery Nudge for Zero (non-blocking, disappears once Zero onboarding completes) */}
      {builtinAgentEnabled &&
      !osOnboardingOpen &&
      !postOnboardingBootOpen &&
      systemAgent.onboardingLoaded &&
      !systemAgent.onboarding.completed &&
      !nativeApps.agent.open &&
      !zeroNudgeDismissed ? (
        <aside
          className="hi0-zero-nudge"
          aria-label={t('desktop.nudge.meetAria', { name: systemAgent.status.name || 'Zero' })}
        >
          <span className="hi0-zero-nudge__avatar">
            <AgentAvatar src={systemAgent.status.avatarUrl} />
          </span>
          <span className="hi0-zero-nudge__text">
            {t('desktop.nudge.meetPrefix')} <strong>{systemAgent.status.name || 'Zero'}</strong>
          </span>
          <button
            type="button"
            className="hi0-zero-nudge__cta"
            onClick={() => openAgentNativeApp({ type: 'home' })}
          >
            {t('common.open')}
          </button>
          <button
            type="button"
            className="hi0-zero-nudge__close"
            aria-label={t('desktop.nudge.dismissAria')}
            onClick={() => {
              setZeroNudgeDismissed(true);
              try {
                localStorage.setItem('hi0.zero.nudge.dismissed', '1');
              } catch {
                // Ignore
              }
            }}
          >
            ×
          </button>
        </aside>
      ) : null}

      {/* Layer 5: Floating Bottom-Right Always-Reachable Built-in Agent Overlay (auto-hidden when native Agent window is open) */}
      {builtinAgentEnabled ? (
        <AgentChatOverlay
          controller={systemAgent}
          suppressed={nativeApps.agent.open && !nativeApps.agent.minimized}
          externalPrompt={externalPrompt}
          onOpenSettings={() => openAgentNativeApp({ type: 'settings' })}
          onOpenNativeApp={(targetRoute) => openAgentNativeApp(targetRoute)}
        />
      ) : null}
    </div>
  );
}
