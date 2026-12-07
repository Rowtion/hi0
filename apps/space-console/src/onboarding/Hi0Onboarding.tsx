import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Box,
  Check,
  Copy,
  Download,
  ExternalLink,
  FolderOpen,
  Globe,
  ShieldCheck,
  WifiOff,
  X,
  Zap,
} from 'lucide-react';
import { selectSpaceDir } from '../chat/space-types';
import { Hi0Wordmark, unlockBootAudio } from '../components/Hi0BootLogo';
import {
  buildDemoAgentConfigSnippet,
  buildDemoTestPrompt,
  getDemoCopy,
  HI0_LANDING_PAGE_URL,
  isZeroResidueCliAgent,
} from '../demo/demo-helpers';
import {
  BUILTIN_AGENT_IDS,
  BUILTIN_AGENT_META,
  getAgentConnectHint,
  getAgentOpenTip,
  isBuiltinClientId,
  type BuiltinClientId,
  type HostMcpClientStatus,
} from './ai-agents';
import { useI18n } from '../i18n';
import {
  getOnboardingCopy,
  normalizeOnboardingLanguage,
  ONBOARDING_LANGUAGES,
  type OnboardingLanguage,
} from './onboarding-i18n';
import './onboarding.css';

export type ThemePreference = 'light' | 'dark' | 'system';

interface OsUser {
  id: string;
  displayName: string;
  role: 'admin' | 'agent';
  source: 'builtin' | 'mcp-host' | 'manual';
  enabled: boolean;
  homeDir: string;
  lastSeenAt: number | null;
}

interface TestConnectionResult {
  state: 'idle' | 'testing' | 'ok' | 'error';
  message?: string;
}

type RuntimeBootstrapPhase =
  | 'idle'
  | 'checking'
  | 'need_container_cli'
  | 'starting_engine'
  | 'downloading'
  | 'verifying'
  | 'importing'
  | 'starting_vm'
  | 'ready'
  | 'error';

interface RuntimeBootstrapSnapshot {
  phase: RuntimeBootstrapPhase;
  image: string;
  ready: boolean;
  hostPlatform?: 'darwin' | 'win32' | 'linux';
  hostArch?: string;
  runtimeEngine?: 'apple-container' | 'wsl2' | 'docker' | 'podman';
  runtimeImageFormat?: 'oci' | 'wsl-rootfs';
  guestArch?: 'arm64' | 'amd64';
  needsReboot?: boolean;
  containerCliInstalled: boolean | null;
  imagePresent: boolean | null;
  downloadedBytes: number;
  totalBytes: number;
  percent: number;
  speedBps: number;
  etaSec: number | null;
  sourceUrl: string | null;
  containerDownloadUrl: string;
  error: string | null;
  errorCode: string | null;
  canRetry: boolean;
  updatedAt: number;
}

interface AppleContainerInstallSnapshot {
  phase: 'idle' | 'downloading' | 'verifying' | 'opened' | 'error';
  version: string;
  downloadedBytes: number;
  totalBytes: number;
  percent: number;
  speedBps: number;
  sourceUrl: string | null;
  pkgPath: string | null;
  error: string | null;
  updatedAt: number;
}

function formatBytesMb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  return mb >= 100 ? `${Math.round(mb)} MB` : `${mb.toFixed(1)} MB`;
}

function formatSpeed(bps: number): string {
  if (!Number.isFinite(bps) || bps <= 0) return '';
  const mbps = bps / (1024 * 1024);
  if (mbps >= 1) return `${mbps.toFixed(1)} MB/s`;
  return `${Math.round(bps / 1024)} KB/s`;
}

export interface Hi0OnboardingProps {
  open: boolean;
  demoMode?: boolean;
  demoMcpUrl?: string | null;
  themePreference: ThemePreference;
  resolvedTheme: 'light' | 'dark';
  onThemePreferenceChange: (pref: ThemePreference) => void;
  customWallpaperUrl: string | null;
  workspaceDir: string;
  defaultSpaceDir?: string | null;
  spaceInitialized: boolean;
  onSpaceInitialized: (spaceDir: string) => void;
  onComplete: () => void;
  onClose?: () => void;
}

const TOTAL_STEPS = 7;
const STEP_LANGUAGE = 1;
const STEP_WORKSPACE = 2;
const STEP_NETWORK = 3;
const STEP_AGENTS = 4;
const STEP_DOWNLOAD = 5;
const STEP_READY = 6;

type NetworkMode = 'standard' | 'offline';

interface OnboardingNetworkPrefs {
  mode: NetworkMode;
  followHostProxy: boolean;
  cnMirror: boolean;
}

function renderBuiltinIcon(id: BuiltinClientId): ReactNode {
  const meta = BUILTIN_AGENT_META[id];
  return (
    <img
      src={meta.iconUrl}
      alt=""
      className={meta.invertIcon ? 'hi0-ob-brand-icon hi0-ob-brand-icon--invert' : 'hi0-ob-brand-icon'}
      draggable={false}
      aria-hidden="true"
    />
  );
}


let sharedAudioCtx: AudioContext | null = null;
function playSfx(kind: 'move' | 'ok' | 'back') {
  try {
    const AudioCtor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return;
    if (!sharedAudioCtx) sharedAudioCtx = new AudioCtor();
    if (sharedAudioCtx.state === 'suspended') void sharedAudioCtx.resume();
    const t = sharedAudioCtx.currentTime;
    const osc = sharedAudioCtx.createOscillator();
    const gain = sharedAudioCtx.createGain();
    osc.connect(gain);
    gain.connect(sharedAudioCtx.destination);
    if (kind === 'move') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(520, t);
      osc.frequency.exponentialRampToValueAtTime(640, t + 0.035);
      gain.gain.setValueAtTime(0.036, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
      osc.start(t);
      osc.stop(t + 0.05);
    } else if (kind === 'ok') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(660, t);
      osc.frequency.setValueAtTime(990, t + 0.04);
      gain.gain.setValueAtTime(0.048, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
      osc.start(t);
      osc.stop(t + 0.12);
    } else {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(460, t);
      osc.frequency.exponentialRampToValueAtTime(340, t + 0.055);
      gain.gain.setValueAtTime(0.036, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.065);
      osc.start(t);
      osc.stop(t + 0.07);
    }
  } catch {
    // Ignore audio context restrictions
  }
}

export function Hi0Onboarding({
  open,
  demoMode = false,
  demoMcpUrl = null,
  resolvedTheme,
  workspaceDir,
  defaultSpaceDir,
  spaceInitialized,
  onSpaceInitialized,
  onComplete,
  onClose,
}: Hi0OnboardingProps) {
  const { locale: language, setLocale } = useI18n();
  const [step, setStep] = useState(() => (demoMode ? STEP_AGENTS : 0));
  const [leavingToBoot, setLeavingToBoot] = useState(false);
  const [networkPrefs, setNetworkPrefs] = useState<OnboardingNetworkPrefs>({
    mode: 'standard',
    followHostProxy: false,
    cnMirror: false,
  });
  const [spaceDirDraft, setSpaceDirDraft] = useState('');
  const [pickingFolder, setPickingFolder] = useState(false);
  const [savingSpace, setSavingSpace] = useState(false);
  const [spaceError, setSpaceError] = useState<string | null>(null);
  const [hostClients, setHostClients] = useState<HostMcpClientStatus[]>([]);
  const [clientsLoaded, setClientsLoaded] = useState(false);
  const [osUsers, setOsUsers] = useState<OsUser[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [openedClientIds, setOpenedClientIds] = useState<Record<string, boolean>>({});
  const [copiedPromptIds, setCopiedPromptIds] = useState<Record<string, boolean>>({});
  const [copiedDemoMcpIds, setCopiedDemoMcpIds] = useState<Record<string, boolean>>({});
  const [customDraftName, setCustomDraftName] = useState('');
  const [customCreatedUser, setCustomCreatedUser] = useState<OsUser | null>(null);
  const [customCopied, setCustomCopied] = useState(false);
  const [customLinked, setCustomLinked] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, TestConnectionResult>>({});
  const [bootstrap, setBootstrap] = useState<RuntimeBootstrapSnapshot | null>(null);
  const [retryingBootstrap, setRetryingBootstrap] = useState(false);
  const [brewCopied, setBrewCopied] = useState(false);
  const [installingWsl, setInstallingWsl] = useState(false);
  const [wslInstallNotice, setWslInstallNotice] = useState<string | null>(null);
  const [appleInstaller, setAppleInstaller] = useState<AppleContainerInstallSnapshot | null>(null);
  const [showAppleAltInstall, setShowAppleAltInstall] = useState(false);
  const prevLiveSeenRef = useRef<Record<string, boolean>>({});
  const lastClientsJsonRef = useRef<string>('');
  const lastUsersJsonRef = useRef<string>('');
  const leaveTimerRef = useRef<number | null>(null);
  const bootstrapAutoKickRef = useRef(false);

  const customNameInputRef = useRef<HTMLInputElement>(null);
  const spaceDirInputRef = useRef<HTMLInputElement>(null);
  const userEditedSpaceDirRef = useRef(false);

  const copy = getOnboardingCopy(language);
  const demoCopy = getDemoCopy(language);
  const canPickFolder = typeof window !== 'undefined' && typeof window.hi0Native?.pickFolder === 'function';

  const visibleSteps = useMemo(
    () =>
      demoMode
        ? [STEP_AGENTS]
        : [0, STEP_LANGUAGE, STEP_WORKSPACE, STEP_NETWORK, STEP_AGENTS, STEP_DOWNLOAD, STEP_READY],
    [demoMode],
  );

  const handleDemoClose = useCallback(() => {
    setSelectedId(null);
    if (onClose) {
      onClose();
    } else {
      onComplete();
    }
  }, [onClose, onComplete]);

  useEffect(() => {
    if (open && demoMode) {
      setStep(STEP_AGENTS);
      setSelectedId(null);
    }
  }, [open, demoMode]);

  const getNextStep = useCallback(
    (cur: number) => {
      const idx = visibleSteps.indexOf(cur);
      if (idx < 0 || idx >= visibleSteps.length - 1) return TOTAL_STEPS;
      return visibleSteps[idx + 1]!;
    },
    [visibleSteps],
  );

  const getPrevStep = useCallback(
    (cur: number) => {
      const idx = visibleSteps.indexOf(cur);
      if (idx <= 0) return 0;
      return visibleSteps[idx - 1]!;
    },
    [visibleSteps],
  );

  // Seed space directory draft from /api/space defaultSpaceDir (~/Hi0) until user manually edits
  useEffect(() => {
    if (!open) {
      userEditedSpaceDirRef.current = false;
      return;
    }
    if (userEditedSpaceDirRef.current) return;
    const candidate = (!spaceInitialized ? defaultSpaceDir || workspaceDir : workspaceDir || defaultSpaceDir || '').trim();
    if (candidate) {
      setSpaceDirDraft(candidate);
    }
  }, [open, spaceInitialized, defaultSpaceDir, workspaceDir]);

  // Poll runtime bootstrap status while onboarding is open so image download overlaps with setup steps
  const triggerBootstrapStart = useCallback(async () => {
    setRetryingBootstrap(true);
    try {
      const res = await fetch('/api/system/bootstrap/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cnMirror: networkPrefs.cnMirror, forceRetry: true }),
      });
      if (res.ok) {
        const data = (await res.json()) as { ok?: boolean; bootstrap?: RuntimeBootstrapSnapshot };
        if (data.ok && data.bootstrap) setBootstrap(data.bootstrap);
      }
    } catch {
      // Ignore transient poll errors
    } finally {
      setRetryingBootstrap(false);
    }
  }, [networkPrefs.cnMirror]);

  // Auto-detect Apple container installation silently (both on window focus and background interval)
  useEffect(() => {
    if (!open || demoMode || bootstrap?.phase !== 'need_container_cli') return;
    const isAppleEngine =
      bootstrap.runtimeEngine !== 'wsl2' &&
      bootstrap.runtimeEngine !== 'docker' &&
      bootstrap.runtimeEngine !== 'podman';
    const checkSilently = () => {
      void fetch('/api/system/bootstrap/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cnMirror: networkPrefs.cnMirror, forceRetry: true }),
      })
        .then((res) => (res.ok ? (res.json() as Promise<{ ok?: boolean; bootstrap?: RuntimeBootstrapSnapshot }>) : null))
        .then((data) => {
          if (data?.ok && data.bootstrap) setBootstrap(data.bootstrap);
        })
        .catch(() => null);
    };
    window.addEventListener('focus', checkSilently);
    const intervalId = isAppleEngine ? window.setInterval(checkSilently, 2500) : null;
    return () => {
      window.removeEventListener('focus', checkSilently);
      if (intervalId !== null) window.clearInterval(intervalId);
    };
  }, [open, demoMode, bootstrap?.phase, bootstrap?.runtimeEngine, networkPrefs.cnMirror]);

  const startAppleContainerInstall = useCallback(async () => {
    try {
      const res = await fetch('/api/system/bootstrap/install-apple-container', { method: 'POST' });
      if (res.ok) {
        const data = (await res.json()) as {
          ok?: boolean;
          installer?: AppleContainerInstallSnapshot;
        };
        if (data.ok && data.installer) {
          setAppleInstaller(data.installer);
          return;
        }
      }
      setAppleInstaller({
        phase: 'error',
        version: '1.7.1',
        downloadedBytes: 0,
        totalBytes: 0,
        percent: 0,
        speedBps: 0,
        sourceUrl: null,
        pkgPath: null,
        error: language.startsWith('zh')
          ? '无法启动下载，请使用下方 Homebrew 命令或手动下载。'
          : 'Could not start installer download. Use Homebrew or the direct link below.',
        updatedAt: Date.now(),
      });
    } catch {
      setAppleInstaller({
        phase: 'error',
        version: '1.7.1',
        downloadedBytes: 0,
        totalBytes: 0,
        percent: 0,
        speedBps: 0,
        sourceUrl: null,
        pkgPath: null,
        error: language.startsWith('zh')
          ? '下载中断，请重试或使用下方 Homebrew 命令。'
          : 'Download interrupted. Retry or use Homebrew below.',
        updatedAt: Date.now(),
      });
    }
  }, [language]);

  useEffect(() => {
    if (
      !open ||
      demoMode ||
      bootstrap?.phase !== 'need_container_cli' ||
      (appleInstaller?.phase !== 'downloading' && appleInstaller?.phase !== 'verifying')
    ) {
      return;
    }
    let cancelled = false;
    let timer: number | null = null;
    const pollInstaller = async () => {
      try {
        const res = await fetch('/api/system/bootstrap/apple-container');
        if (res.ok && !cancelled) {
          const data = (await res.json()) as {
            ok?: boolean;
            installer?: AppleContainerInstallSnapshot;
          };
          if (data.ok && data.installer) {
            setAppleInstaller(data.installer);
            if (data.installer.phase === 'downloading' || data.installer.phase === 'verifying') {
              timer = window.setTimeout(() => void pollInstaller(), 350);
            }
            return;
          }
        }
      } catch {
        // Ignore transient poll errors
      }
      if (!cancelled) {
        timer = window.setTimeout(() => void pollInstaller(), 600);
      }
    };
    timer = window.setTimeout(() => void pollInstaller(), 250);
    return () => {
      cancelled = true;
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [open, demoMode, bootstrap?.phase, appleInstaller?.phase]);

  const openExternalLink = useCallback(async (url: string) => {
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
  }, []);

  useEffect(() => {
    if (!open || demoMode) {
      bootstrapAutoKickRef.current = false;
      return;
    }
    let cancelled = false;
    let timer: number | null = null;
    const poll = async () => {
      try {
        const res = await fetch('/api/system/bootstrap');
        if (res.ok && !cancelled) {
          const data = (await res.json()) as { ok?: boolean; bootstrap?: RuntimeBootstrapSnapshot };
          if (data.ok && data.bootstrap) {
            setBootstrap(data.bootstrap);
            if (data.bootstrap.phase === 'idle' && !bootstrapAutoKickRef.current) {
              bootstrapAutoKickRef.current = true;
              void fetch('/api/system/bootstrap/start', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ forceRetry: false }),
              }).catch(() => null);
            }
            const active =
              data.bootstrap.phase === 'checking' ||
              data.bootstrap.phase === 'starting_engine' ||
              data.bootstrap.phase === 'downloading' ||
              data.bootstrap.phase === 'verifying' ||
              data.bootstrap.phase === 'importing' ||
              data.bootstrap.phase === 'starting_vm';
            timer = window.setTimeout(() => void poll(), active ? 750 : 3000);
            return;
          }
        }
      } catch {
        // Ignore transient network errors
      }
      if (!cancelled) {
        timer = window.setTimeout(() => void poll(), 2000);
      }
    };
    void poll();
    return () => {
      cancelled = true;
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [open]);

  // Load persisted onboarding preferences on open
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void fetch('/api/system/preferences')
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            ok?: boolean;
            preferences?: {
              language?: string;
              network?: Partial<OnboardingNetworkPrefs>;
              scenes?: unknown[];
            };
          } | null,
        ) => {
          if (cancelled || !data?.ok) return;
          const normalized = normalizeOnboardingLanguage(data.preferences?.language);
          if (normalized) {
            void setLocale(normalized, { persist: false });
          }
          const net = data.preferences?.network;
          if (net && typeof net === 'object') {
            setNetworkPrefs({
              mode: net.mode === 'offline' ? 'offline' : 'standard',
              followHostProxy: Boolean(net.followHostProxy),
              cnMirror: Boolean(net.cnMirror),
            });
          }
        },
      )
      .catch(() => {
        // Ignore while booting
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const persistPreferences = useCallback(
    (patch: {
      language?: OnboardingLanguage;
      network?: OnboardingNetworkPrefs;
    }) => {
      void fetch('/api/system/preferences', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      }).catch(() => {
        // Non-fatal while booting
      });
    },
    [],
  );

  const handleSelectLanguage = useCallback(
    (nextLang: OnboardingLanguage) => {
      playSfx('move');
      void setLocale(nextLang, { persist: true });
      if (nextLang !== 'zh-Hans') {
        setNetworkPrefs((prev) => {
          if (!prev.cnMirror) return prev;
          const next = { ...prev, cnMirror: false };
          persistPreferences({ network: next });
          return next;
        });
      }
    },
    [setLocale, persistPreferences],
  );

  const updateNetworkPrefs = useCallback(
    (updater: (prev: OnboardingNetworkPrefs) => OnboardingNetworkPrefs) => {
      playSfx('move');
      setNetworkPrefs((prev) => {
        const next = updater(prev);
        persistPreferences({ network: next });
        return next;
      });
    },
    [persistPreferences],
  );

  const loadClientsAndUsers = useCallback(async () => {
    try {
      const res = await fetch('/api/mcp/clients');
      if (!res.ok) return;
      const data = (await res.json()) as {
        ok?: boolean;
        clients?: HostMcpClientStatus[];
        users?: OsUser[];
      };
      if (data.ok) {
        setClientsLoaded(true);
        if (Array.isArray(data.clients)) {
          const nextJson = JSON.stringify(data.clients);
          if (nextJson !== lastClientsJsonRef.current) {
            lastClientsJsonRef.current = nextJson;
            setHostClients(data.clients);
          }
        }
        if (Array.isArray(data.users)) {
          for (const u of data.users) {
            const seenNow = Boolean(u.lastSeenAt);
            if (seenNow && prevLiveSeenRef.current[u.id] === false) {
              playSfx('ok');
            }
            prevLiveSeenRef.current[u.id] = seenNow;
          }
          const nextUsersJson = JSON.stringify(data.users);
          if (nextUsersJson !== lastUsersJsonRef.current) {
            lastUsersJsonRef.current = nextUsersJson;
            setOsUsers(data.users);
          }
        }
      }
    } catch {
      // Ignore transient boot failures
    }
  }, []);

  useEffect(() => {
    if (!open) {
      setLeavingToBoot(false);
      if (leaveTimerRef.current !== null) {
        window.clearTimeout(leaveTimerRef.current);
        leaveTimerRef.current = null;
      }
      return;
    }
    void loadClientsAndUsers();
  }, [open, loadClientsAndUsers]);

  useEffect(() => {
    return () => {
      if (leaveTimerRef.current !== null) {
        window.clearTimeout(leaveTimerRef.current);
        leaveTimerRef.current = null;
      }
    };
  }, []);

  // Poll gently while on Agents step so real external client handshakes light up live
  useEffect(() => {
    if (!open || step !== STEP_AGENTS) return;
    const id = window.setInterval(() => {
      void loadClientsAndUsers();
    }, 1500);
    return () => window.clearInterval(id);
  }, [open, step, loadClientsAndUsers]);

  const userMap = useMemo(() => {
    const m = new Map<string, OsUser>();
    for (const u of osUsers) m.set(u.id, u);
    return m;
  }, [osUsers]);

  const clientMap = useMemo(() => {
    const m = new Map<BuiltinClientId, HostMcpClientStatus>();
    for (const c of hostClients) m.set(c.id, c);
    return m;
  }, [hostClients]);

  const discoveredBuiltinIds = useMemo(
    () =>
      demoMode
        ? [...BUILTIN_AGENT_IDS]
        : BUILTIN_AGENT_IDS.filter((id) => {
            const c = clientMap.get(id);
            return Boolean(c?.detected || c?.connected);
          }),
    [clientMap, demoMode],
  );

  const customUsers = useMemo(
    () =>
      osUsers.filter(
        (u) => u.role === 'agent' && !isBuiltinClientId(u.id),
      ),
    [osUsers],
  );

  const demoConfirmedUser = useMemo(() => {
    if (!demoMode) return null;
    const confirmed = osUsers.filter(
      (u) => u.role === 'agent' && u.enabled && Boolean(u.lastSeenAt),
    );
    if (confirmed.length === 0) return null;
    confirmed.sort((a, b) => (b.lastSeenAt ?? 0) - (a.lastSeenAt ?? 0));
    return confirmed[0] ?? null;
  }, [demoMode, osUsers]);

  const commitSpaceDirIfNeeded = useCallback(async (): Promise<boolean> => {
    const target = spaceDirDraft.trim();
    if (!target) {
      if (spaceInitialized) return true;
      setSpaceError(copy.workspace.emptyError);
      return false;
    }
    const unchanged = spaceInitialized && target === workspaceDir.trim();
    if (unchanged) {
      setSpaceError(null);
      return true;
    }
    setSavingSpace(true);
    setSpaceError(null);
    try {
      const result = await selectSpaceDir(target);
      if (!result.ok || !result.spaceDir) {
        const rawErr = result.error ?? '';
        if (rawErr.includes('SPACE_DIR_NOT_EMPTY')) {
          setSpaceError(copy.workspace.notEmptyError);
        } else if (rawErr.includes('SPACE_DIR_FORBIDDEN')) {
          setSpaceError(copy.workspace.forbiddenError);
        } else {
          setSpaceError(rawErr || copy.workspace.initError);
        }
        return false;
      }
      setSpaceDirDraft(result.spaceDir);
      onSpaceInitialized(result.spaceDir);
      return true;
    } catch {
      setSpaceError(copy.workspace.connectError);
      return false;
    } finally {
      setSavingSpace(false);
    }
  }, [spaceDirDraft, spaceInitialized, workspaceDir, copy.workspace, onSpaceInitialized]);

  const goStep = useCallback(
    async (next: number) => {
      if (next < 0 || leavingToBoot || savingSpace) return;
      // Moving forward past Workspace step commits/initializes space directory (local mode only)
      if (!demoMode && step === STEP_WORKSPACE && next > STEP_WORKSPACE) {
        const ok = await commitSpaceDirIfNeeded();
        if (!ok) return;
      }
      if (next >= TOTAL_STEPS) {
        if (!demoMode && !spaceInitialized) {
          const ok = await commitSpaceDirIfNeeded();
          if (!ok) {
            setStep(STEP_WORKSPACE);
            return;
          }
        }
        unlockBootAudio();
        playSfx('ok');
        setLeavingToBoot(true);
        leaveTimerRef.current = window.setTimeout(() => {
          leaveTimerRef.current = null;
          onComplete();
        }, 280);
        return;
      }
      playSfx(next > step ? 'ok' : 'back');
      setInlineError(null);
      setSpaceError(null);
      setStep(next);
      if (next === STEP_AGENTS || next === STEP_READY) {
        void loadClientsAndUsers();
      }
    },
    [demoMode, step, leavingToBoot, savingSpace, spaceInitialized, commitSpaceDirIfNeeded, onComplete, loadClientsAndUsers],
  );

  const handlePickSpaceFolder = async () => {
    if (!window.hi0Native?.pickFolder || pickingFolder || savingSpace) return;
    setPickingFolder(true);
    setSpaceError(null);
    try {
      const picked = await window.hi0Native.pickFolder();
      if (picked) {
        playSfx('move');
        userEditedSpaceDirRef.current = true;
        setSpaceDirDraft(picked);
      }
    } catch {
      setSpaceError(copy.workspace.pickError);
    } finally {
      setPickingFolder(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (document.activeElement === customNameInputRef.current) {
        if (e.key === 'Escape') {
          e.preventDefault();
          setSelectedId(null);
        }
        return;
      }
      if (document.activeElement === spaceDirInputRef.current) {
        if (e.key === 'Enter') {
          e.preventDefault();
          void goStep(step + 1);
        } else if (e.key === 'Escape') {
          spaceDirInputRef.current?.blur();
        }
        return;
      }
      if (e.key === 'Enter') {
        const target = e.target as HTMLElement | null;
        // Let focused buttons/links/radios/switches/checkboxes handle Enter natively
        if (
          target &&
          target.closest(
            'button, a, select, textarea, [role="radio"], [role="switch"], [role="checkbox"], [role="option"]',
          )
        ) {
          return;
        }
        // Never bypass the disabled final CTA while runtime image is still preparing
        const bootstrapBlocking = Boolean(
          !demoMode &&
            step === STEP_READY &&
            bootstrap &&
            !bootstrap.ready &&
            (bootstrap.phase === 'downloading' ||
              bootstrap.phase === 'verifying' ||
              bootstrap.phase === 'importing'),
        );
        if (bootstrapBlocking || (demoMode && step === STEP_AGENTS && !demoConfirmedUser)) {
          e.preventDefault();
          return;
        }
        e.preventDefault();
        void goStep(getNextStep(step));
      } else if (e.key === 'Escape') {
        e.preventDefault();
        if (demoMode) {
          if (selectedId) {
            playSfx('back');
            setSelectedId(null);
          } else {
            handleDemoClose();
          }
          return;
        }
        if (step === STEP_AGENTS && selectedId) {
          playSfx('back');
          setSelectedId(null);
        } else if (step > 0) {
          void goStep(getPrevStep(step));
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, demoMode, demoConfirmedUser, step, selectedId, bootstrap, goStep, getNextStep, getPrevStep, handleDemoClose]);

  const isBuiltinSelected = isBuiltinClientId(selectedId);
  const isNewCustomSelected = selectedId === '__custom__';
  const selectedExistingCustom = !isBuiltinSelected && !isNewCustomSelected && selectedId
    ? customUsers.find((u) => u.id === selectedId) ?? null
    : null;

  const isBuiltinLiveConnected = useCallback(
    (id: BuiltinClientId): boolean => {
      const client = clientMap.get(id);
      const user = userMap.get(id);
      return Boolean(client?.connected && user?.enabled && user?.lastSeenAt);
    },
    [clientMap, userMap],
  );

  const isBuiltinConfigWritten = useCallback(
    (id: BuiltinClientId): boolean => {
      const client = clientMap.get(id);
      const user = userMap.get(id);
      return Boolean(client?.connected && user?.enabled);
    },
    [clientMap, userMap],
  );

  const handleCreateUser = async (
    id: string,
    displayName: string,
    options?: { markConnected?: boolean },
  ): Promise<OsUser | null> => {
    setBusyAction(`${id || '__custom__'}:user`);
    setInlineError(null);
    try {
      const res = await fetch('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: id || undefined,
          displayName,
          ...(options?.markConnected ? { markConnected: true } : {}),
        }),
      });
      const data = (await res.json().catch(() => ({ ok: false }))) as {
        ok?: boolean;
        user?: OsUser;
        users?: OsUser[];
        error?: string;
      };
      if (!res.ok || !data.ok || !data.user) {
        setInlineError(data.error ?? copy.agents.createUserError);
        return null;
      }
      if (Array.isArray(data.users)) {
        lastUsersJsonRef.current = JSON.stringify(data.users);
        setOsUsers(data.users);
      }
      playSfx('ok');
      return data.user;
    } catch {
      setInlineError(copy.agents.serviceError);
      return null;
    } finally {
      setBusyAction(null);
    }
  };

  const handleInstallBuiltin = async (id: BuiltinClientId): Promise<boolean> => {
    setBusyAction(`${id}:install`);
    setInlineError(null);
    try {
      const res = await fetch(`/api/mcp/clients/${encodeURIComponent(id)}/install`, {
        method: 'POST',
      });
      const data = (await res.json().catch(() => ({ ok: false }))) as {
        ok?: boolean;
        clients?: HostMcpClientStatus[];
        users?: OsUser[];
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setInlineError(data.error ?? copy.agents.installError);
        return false;
      }
      if (Array.isArray(data.clients)) {
        lastClientsJsonRef.current = JSON.stringify(data.clients);
        setHostClients(data.clients);
      }
      if (Array.isArray(data.users)) {
        lastUsersJsonRef.current = JSON.stringify(data.users);
        setOsUsers(data.users);
      }
      playSfx('ok');
      return true;
    } catch {
      setInlineError(copy.agents.serviceError);
      return false;
    } finally {
      setBusyAction(null);
    }
  };

  const handleOpenBuiltin = async (id: BuiltinClientId): Promise<boolean> => {
    setBusyAction(`${id}:open`);
    setInlineError(null);
    try {
      await fetch(`/api/mcp/clients/${encodeURIComponent(id)}/open`, { method: 'POST' });
      setOpenedClientIds((prev) => ({ ...prev, [id]: true }));
      playSfx('ok');
      return true;
    } catch {
      setOpenedClientIds((prev) => ({ ...prev, [id]: true }));
      return true;
    } finally {
      setBusyAction(null);
    }
  };

  const handleTestConnection = async (targetId: string) => {
    setTestResults((prev) => ({ ...prev, [targetId]: { state: 'testing' } }));
    setInlineError(null);
    playSfx('move');
    try {
      const res = await fetch(`/api/mcp/clients/${encodeURIComponent(targetId)}/test`, {
        method: 'POST',
      });
      const data = (await res.json().catch(() => ({ ok: false }))) as {
        ok?: boolean;
        liveHandshake?: boolean;
        latencyMs?: number;
        toolCount?: number;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setTestResults((prev) => ({
          ...prev,
          [targetId]: { state: 'error', message: data.error ?? copy.agents.testError },
        }));
        return;
      }
      const ms = typeof data.latencyMs === 'number' ? `${data.latencyMs}ms` : '';
      const msg = data.liveHandshake
        ? copy.agents.liveLatency(ms)
        : copy.agents.configReadyLatency(ms);
      setTestResults((prev) => ({
        ...prev,
        [targetId]: { state: data.liveHandshake ? 'ok' : 'idle', message: msg },
      }));
      playSfx('ok');
    } catch {
      setTestResults((prev) => ({
        ...prev,
        [targetId]: { state: 'error', message: copy.agents.mcpServiceError },
      }));
    }
  };

  const handleDisconnectBuiltin = async (id: BuiltinClientId) => {
    setBusyAction(`${id}:remove`);
    setInlineError(null);
    try {
      const res = await fetch(`/api/mcp/clients/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      const data = (await res.json().catch(() => ({ ok: false }))) as {
        ok?: boolean;
        clients?: HostMcpClientStatus[];
        users?: OsUser[];
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setInlineError(data.error ?? copy.agents.removeError);
        return;
      }
      if (Array.isArray(data.clients)) {
        lastClientsJsonRef.current = JSON.stringify(data.clients);
        setHostClients(data.clients);
      }
      if (Array.isArray(data.users)) {
        lastUsersJsonRef.current = JSON.stringify(data.users);
        setOsUsers(data.users);
      }
      setOpenedClientIds((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      setCopiedPromptIds((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      setTestResults((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      playSfx('back');
    } catch {
      setInlineError(copy.agents.serviceError);
    } finally {
      setBusyAction(null);
    }
  };

  const handleRemoveCustomUser = async (userId: string) => {
    setBusyAction(`${userId}:remove`);
    setInlineError(null);
    try {
      const res = await fetch(`/api/users/${encodeURIComponent(userId)}`, { method: 'DELETE' });
      const data = (await res.json().catch(() => ({ ok: false }))) as {
        ok?: boolean;
        users?: OsUser[];
      };
      if (data.ok && Array.isArray(data.users)) {
        lastUsersJsonRef.current = JSON.stringify(data.users);
        setOsUsers(data.users);
      }
      setSelectedId(null);
      playSfx('back');
    } catch {
      setInlineError(copy.agents.removeUserError);
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopyCustomSnippet = async (userId: string) => {
    const snippet = demoMode
      ? buildDemoAgentConfigSnippet(demoMcpUrl, userId)
      : JSON.stringify(
          { mcpServers: { hi0: { url: `${window.location.origin}/mcp?user=${encodeURIComponent(userId)}` } } },
          null,
          2,
        );
    try {
      await navigator.clipboard.writeText(snippet);
    } catch {
      // Clipboard fallback ignored
    }
    setCustomCopied(true);
    playSfx('ok');
  };

  const handleCopyDemoMcp = async (agentId: string) => {
    const snippet = buildDemoAgentConfigSnippet(demoMcpUrl, agentId);
    try {
      await navigator.clipboard.writeText(snippet);
    } catch {
      // Clipboard fallback ignored
    }
    setCopiedDemoMcpIds((prev) => ({ ...prev, [agentId]: true }));
    playSfx('ok');
  };

  if (!open) return null;

  const readyMembers: Array<{ id: string; name: string; avClass: string; icon: ReactNode }> = [
    {
      id: 'admin',
      name: 'Admin',
      avClass: 'hi0-ob-av-admin',
      icon: (
        <svg width="50%" height="50%" viewBox="0 0 40 40" fill="none" aria-hidden="true">
          <circle cx="20" cy="14" r="6" stroke="#fff" strokeWidth="3" />
          <path d="M10 31c0-5.5 4.5-9.5 10-9.5s10 4 10 9.5" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
        </svg>
      ),
    },
    ...(demoMode
      ? demoConfirmedUser
        ? [
            isBuiltinClientId(demoConfirmedUser.id)
              ? {
                  id: demoConfirmedUser.id,
                  name: BUILTIN_AGENT_META[demoConfirmedUser.id].name,
                  avClass: BUILTIN_AGENT_META[demoConfirmedUser.id].avClass,
                  icon: renderBuiltinIcon(demoConfirmedUser.id),
                }
              : {
                  id: demoConfirmedUser.id,
                  name: demoConfirmedUser.displayName,
                  avClass: 'hi0-ob-av-custom',
                  icon: (
                    <span style={{ color: '#fff', fontSize: 16, fontWeight: 600 }}>
                      {demoConfirmedUser.displayName.slice(0, 2).toUpperCase()}
                    </span>
                  ),
                },
          ]
        : []
      : [
          ...BUILTIN_AGENT_IDS.filter((id) => isBuiltinLiveConnected(id)).map((id) => ({
            id,
            name: BUILTIN_AGENT_META[id].name,
            avClass: BUILTIN_AGENT_META[id].avClass,
            icon: renderBuiltinIcon(id),
          })),
          ...customUsers.map((u) => ({
            id: u.id,
            name: u.displayName,
            avClass: 'hi0-ob-av-custom',
            icon: (
              <span style={{ color: '#fff', fontSize: 16, fontWeight: 600 }}>
                {u.displayName.slice(0, 2).toUpperCase()}
              </span>
            ),
          })),
        ]),
  ];

  const handleCopyTestPrompt = async (id: string) => {
    const promptText = demoMode
      ? buildDemoTestPrompt(demoMcpUrl, id, language)
      : copy.agents.testPrompt;
    try {
      await navigator.clipboard.writeText(promptText);
    } catch {
      // Ignore clipboard failures
    }
    setCopiedPromptIds((prev) => ({ ...prev, [id]: true }));
    playSfx('ok');
  };

  const renderInlineFlow = () => {
    if (isBuiltinSelected) {
      const id = selectedId as BuiltinClientId;
      const meta = BUILTIN_AGENT_META[id];

      if (demoMode) {
        const isLiveConnected = demoConfirmedUser?.id === id;
        const copiedMcp = Boolean(copiedDemoMcpIds[id]) || isLiveConnected;
        const copiedPrompt = Boolean(copiedPromptIds[id]) || isLiveConnected;
        const zeroResidueCli = isZeroResidueCliAgent(id);

        return (
          <div className="hi0-ob-inline">
            <div className="hi0-ob-flow-steps">
              <button
                type="button"
                className="hi0-ob-flow-step"
                data-done={copiedMcp}
                onClick={() => void handleCopyDemoMcp(id)}
              >
                <span className="hi0-ob-flow-left">
                  <span className="hi0-ob-flow-num">{copiedMcp ? '✓' : '1'}</span>
                  <span className="hi0-ob-flow-label">
                    {zeroResidueCli
                      ? copiedMcp
                        ? demoCopy.onboarding.copiedCliBtn
                        : demoCopy.onboarding.copyCliBtn
                      : copiedMcp
                        ? demoCopy.onboarding.copiedMcpBtn
                        : demoCopy.onboarding.copyMcpBtn}
                  </span>
                </span>
                <span className="hi0-ob-flow-arrow">{isLiveConnected ? '' : '⎘'}</span>
              </button>

              <button
                type="button"
                className="hi0-ob-flow-step"
                data-done={copiedPrompt}
                disabled={isLiveConnected}
                title={buildDemoTestPrompt(demoMcpUrl, id, language)}
                onClick={() => void handleCopyTestPrompt(id)}
              >
                <span className="hi0-ob-flow-left">
                  <span className="hi0-ob-flow-num">{copiedPrompt ? '✓' : '2'}</span>
                  <span className="hi0-ob-flow-label">
                    {copiedPrompt ? copy.agents.copiedPrompt : copy.agents.copyPrompt}
                  </span>
                </span>
                <span className="hi0-ob-flow-arrow">{isLiveConnected ? '' : '⎘'}</span>
              </button>

              <button
                type="button"
                className="hi0-ob-flow-step"
                data-done={isLiveConnected}
                disabled
              >
                <span className="hi0-ob-flow-left">
                  <span className="hi0-ob-flow-num">{isLiveConnected ? '✓' : '3'}</span>
                  <span className="hi0-ob-flow-label">
                    {isLiveConnected
                      ? demoCopy.onboarding.liveConnectedBtn
                      : demoCopy.onboarding.waitingHandshake(meta.name)}
                  </span>
                </span>
                <span className="hi0-ob-flow-arrow">
                  {isLiveConnected ? '' : <span className="hi0-ob-status-dot hi0-ob-status-dot--wait" />}
                </span>
              </button>
            </div>

            <div className="hi0-ob-status-bar">
              {inlineError ? <span className="hi0-ob-status-err">{inlineError}</span> : null}
              {isLiveConnected ? (
                <>
                  <span className="hi0-ob-status-ok">
                    <span className="hi0-ob-status-dot" />
                    {demoCopy.onboarding.liveDetectedLabel(meta.name)}
                  </span>
                  <button
                    type="button"
                    className="hi0-ob-link"
                    disabled={busyAction !== null}
                    onClick={() => void handleRemoveCustomUser(id)}
                  >
                    {copy.common.remove}
                  </button>
                </>
              ) : (
                <span>
                  {zeroResidueCli
                    ? demoCopy.onboarding.zeroResidueCliHint
                    : demoCopy.onboarding.tempIdeHint}
                </span>
              )}
            </div>
          </div>
        );
      }

      const client = clientMap.get(id);
      const configWritten = isBuiltinConfigWritten(id);
      const liveConnected = isBuiltinLiveConnected(id);
      const copiedOnce = Boolean(copiedPromptIds[id]) || liveConnected;
      const openedOnce = Boolean(openedClientIds[id]);
      const tRes = testResults[id] ?? { state: 'idle' };

      return (
        <div className="hi0-ob-inline">
          <div className="hi0-ob-flow-steps">
            <button
              type="button"
              className="hi0-ob-flow-step"
              data-done={configWritten}
              disabled={configWritten || busyAction !== null}
              title={client ? client.configPath : copy.agents.stepWrite}
              onClick={() => void handleInstallBuiltin(id)}
            >
              <span className="hi0-ob-flow-left">
                <span className="hi0-ob-flow-num">{configWritten ? '✓' : '1'}</span>
                <span className="hi0-ob-flow-label">
                  {busyAction === `${id}:install`
                    ? copy.agents.stepWriting
                    : configWritten
                      ? copy.agents.stepWritten
                      : copy.agents.stepWrite}
                </span>
              </span>
              <span className="hi0-ob-flow-arrow">{configWritten ? '' : '→'}</span>
            </button>

            <button
              type="button"
              className="hi0-ob-flow-step"
              data-done={copiedOnce}
              disabled={!configWritten || liveConnected || busyAction !== null}
              title={copy.agents.testPrompt}
              onClick={() => void handleCopyTestPrompt(id)}
            >
              <span className="hi0-ob-flow-left">
                <span className="hi0-ob-flow-num">{copiedOnce ? '✓' : '2'}</span>
                <span className="hi0-ob-flow-label">
                  {copiedOnce ? copy.agents.copiedPrompt : copy.agents.copyPrompt}
                </span>
              </span>
              <span className="hi0-ob-flow-arrow">{liveConnected ? '' : '⎘'}</span>
            </button>

            <button
              type="button"
              className="hi0-ob-flow-step"
              data-done={liveConnected}
              disabled={!configWritten || liveConnected || busyAction !== null}
              title={getAgentOpenTip(id, language)}
              onClick={() => void handleOpenBuiltin(id)}
            >
              <span className="hi0-ob-flow-left">
                <span className="hi0-ob-flow-num">{liveConnected ? '✓' : '3'}</span>
                <span className="hi0-ob-flow-label">
                  {liveConnected
                    ? copy.agents.stepLive
                    : busyAction === `${id}:open`
                      ? copy.agents.stepOpening
                      : openedOnce
                        ? copy.agents.stepWaiting(meta.name)
                        : copy.agents.stepOpen(meta.name)}
                </span>
              </span>
              <span className="hi0-ob-flow-arrow">{liveConnected ? '' : '↗'}</span>
            </button>
          </div>

          <div className="hi0-ob-status-bar">
            {inlineError ? <span className="hi0-ob-status-err">{inlineError}</span> : null}
            {liveConnected ? (
              <>
                <span className="hi0-ob-status-ok">
                  <span className="hi0-ob-status-dot" />
                  {tRes.state === 'testing'
                    ? copy.agents.testingConn
                    : tRes.message
                      ? tRes.message
                      : copy.agents.liveLabel(meta.name)}
                </span>
                <button
                  type="button"
                  className="hi0-ob-pill-btn"
                  disabled={tRes.state === 'testing'}
                  onClick={() => void handleTestConnection(id)}
                >
                  {tRes.state === 'testing' ? copy.common.testing : copy.common.testConnection}
                </button>
                <button
                  type="button"
                  className="hi0-ob-link"
                  disabled={busyAction !== null}
                  onClick={() => void handleDisconnectBuiltin(id)}
                >
                  {copy.common.remove}
                </button>
              </>
            ) : configWritten ? (
              <>
                <span className="hi0-ob-status-ok">
                  <span className="hi0-ob-status-dot hi0-ob-status-dot--wait" />
                  <span>{getAgentConnectHint(id, language)}</span>
                </span>
                <button
                  type="button"
                  className="hi0-ob-link"
                  disabled={busyAction !== null}
                  onClick={() => void handleDisconnectBuiltin(id)}
                >
                  {copy.common.remove}
                </button>
              </>
            ) : (
              <span>{copy.agents.writeHint}</span>
            )}
          </div>
        </div>
      );
    }

    if (isNewCustomSelected) {
      const s1 = Boolean(customCreatedUser);
      const s2 = customCopied;
      const s3 = customLinked;
      const targetUserId = customCreatedUser?.id ?? (customDraftName.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-') || 'custom-agent');

      if (demoMode) {
        const isLiveConnected = Boolean(
          demoConfirmedUser && !isBuiltinClientId(demoConfirmedUser.id),
        );
        const copiedPrompt = Boolean(copiedPromptIds[targetUserId]) || isLiveConnected;
        const displayName = customDraftName.trim() || copy.agents.customDefaultName;
        return (
          <div className="hi0-ob-inline">
            <input
              ref={customNameInputRef}
              type="text"
              className="hi0-ob-custom-input"
              aria-label={copy.agents.customPlaceholder}
              placeholder={copy.agents.customPlaceholder}
              value={customDraftName}
              onChange={(e) => setCustomDraftName(e.target.value)}
            />

            <div className="hi0-ob-flow-steps">
              <button
                type="button"
                className="hi0-ob-flow-step"
                data-done={s2 || isLiveConnected}
                onClick={() => void handleCopyCustomSnippet(targetUserId)}
              >
                <span className="hi0-ob-flow-left">
                  <span className="hi0-ob-flow-num">{s2 || isLiveConnected ? '✓' : '1'}</span>
                  <span className="hi0-ob-flow-label">
                    {s2 || isLiveConnected ? demoCopy.onboarding.copiedMcpBtn : demoCopy.onboarding.copyMcpBtn}
                  </span>
                </span>
                <span className="hi0-ob-flow-arrow">{isLiveConnected ? '' : '⎘'}</span>
              </button>

              <button
                type="button"
                className="hi0-ob-flow-step"
                data-done={copiedPrompt}
                disabled={isLiveConnected}
                title={buildDemoTestPrompt(demoMcpUrl, targetUserId, language)}
                onClick={() => void handleCopyTestPrompt(targetUserId)}
              >
                <span className="hi0-ob-flow-left">
                  <span className="hi0-ob-flow-num">{copiedPrompt ? '✓' : '2'}</span>
                  <span className="hi0-ob-flow-label">
                    {copiedPrompt ? copy.agents.copiedPrompt : copy.agents.copyPrompt}
                  </span>
                </span>
                <span className="hi0-ob-flow-arrow">{isLiveConnected ? '' : '⎘'}</span>
              </button>

              <button
                type="button"
                className="hi0-ob-flow-step"
                data-done={isLiveConnected}
                disabled
              >
                <span className="hi0-ob-flow-left">
                  <span className="hi0-ob-flow-num">{isLiveConnected ? '✓' : '3'}</span>
                  <span className="hi0-ob-flow-label">
                    {isLiveConnected
                      ? demoCopy.onboarding.liveConnectedBtn
                      : demoCopy.onboarding.waitingHandshake(displayName)}
                  </span>
                </span>
                <span className="hi0-ob-flow-arrow">
                  {isLiveConnected ? '' : <span className="hi0-ob-status-dot hi0-ob-status-dot--wait" />}
                </span>
              </button>
            </div>

            {inlineError ? (
              <div className="hi0-ob-status-bar">
                <span className="hi0-ob-status-err">{inlineError}</span>
              </div>
            ) : (
              <div className="hi0-ob-status-bar">
                <span>{demoCopy.onboarding.tempIdeHint}</span>
              </div>
            )}
          </div>
        );
      }

      return (
        <div className="hi0-ob-inline">
          <input
            ref={customNameInputRef}
            type="text"
            className="hi0-ob-custom-input"
            aria-label={copy.agents.customPlaceholder}
            placeholder={copy.agents.customPlaceholder}
            value={customDraftName}
            disabled={s1}
            onChange={(e) => setCustomDraftName(e.target.value)}
          />

          <div className="hi0-ob-flow-steps">
            <button
              type="button"
              className="hi0-ob-flow-step"
              data-done={s1}
              disabled={s1 || busyAction !== null}
              onClick={async () => {
                const name = customDraftName.trim() || copy.agents.customDefaultName;
                const created = await handleCreateUser('', name);
                if (created) setCustomCreatedUser(created);
              }}
            >
              <span className="hi0-ob-flow-left">
                <span className="hi0-ob-flow-num">{s1 ? '✓' : '1'}</span>
                <span className="hi0-ob-flow-label">{copy.agents.customStep1}</span>
              </span>
              <span className="hi0-ob-flow-arrow">{s1 ? '' : '→'}</span>
            </button>

            <button
              type="button"
              className="hi0-ob-flow-step"
              data-done={s2}
              disabled={s2}
              onClick={() => void handleCopyCustomSnippet(targetUserId)}
            >
              <span className="hi0-ob-flow-left">
                <span className="hi0-ob-flow-num">{s2 ? '✓' : '2'}</span>
                <span className="hi0-ob-flow-label">{copy.agents.customStep2}</span>
              </span>
              <span className="hi0-ob-flow-arrow">{s2 ? '' : '⎘'}</span>
            </button>

            <button
              type="button"
              className="hi0-ob-flow-step"
              data-done={s3}
              disabled={s3 || !s1}
              onClick={() => {
                setCustomLinked(true);
                playSfx('ok');
                if (customCreatedUser) {
                  setSelectedId(customCreatedUser.id);
                  setCustomDraftName('');
                  setCustomCreatedUser(null);
                  setCustomCopied(false);
                  setCustomLinked(false);
                }
              }}
            >
              <span className="hi0-ob-flow-left">
                <span className="hi0-ob-flow-num">{s3 ? '✓' : '3'}</span>
                <span className="hi0-ob-flow-label">{copy.agents.customStep3}</span>
              </span>
              <span className="hi0-ob-flow-arrow">{s3 ? '' : '✓'}</span>
            </button>
          </div>

          {inlineError ? (
            <div className="hi0-ob-status-bar">
              <span className="hi0-ob-status-err">{inlineError}</span>
            </div>
          ) : null}
        </div>
      );
    }

    if (selectedExistingCustom) {
      const uid = selectedExistingCustom.id;
      const tRes = testResults[uid] ?? { state: 'idle' };
      return (
        <div className="hi0-ob-inline">
          <div className="hi0-ob-flow-steps">
            <button type="button" className="hi0-ob-flow-step" data-done="true" disabled>
              <span className="hi0-ob-flow-left">
                <span className="hi0-ob-flow-num">✓</span>
                <span className="hi0-ob-flow-label">{copy.agents.customStep1}</span>
              </span>
            </button>
            <button
              type="button"
              className="hi0-ob-flow-step"
              data-done="false"
              onClick={() => void handleCopyCustomSnippet(uid)}
            >
              <span className="hi0-ob-flow-left">
                <span className="hi0-ob-flow-num">✓</span>
                <span className="hi0-ob-flow-label">{copy.agents.customStep2}</span>
              </span>
              <span className="hi0-ob-flow-arrow">⎘</span>
            </button>
            <button type="button" className="hi0-ob-flow-step" data-done="true" disabled>
              <span className="hi0-ob-flow-left">
                <span className="hi0-ob-flow-num">✓</span>
                <span className="hi0-ob-flow-label">{copy.agents.customReady}</span>
              </span>
            </button>
          </div>
          <div className="hi0-ob-status-bar">
            <span className="hi0-ob-status-ok">
              <span className="hi0-ob-status-dot" />
              {tRes.state === 'testing'
                ? copy.agents.testingConn
                : tRes.state === 'ok' && tRes.message
                  ? tRes.message
                  : copy.agents.customConnected}
            </span>
            <button
              type="button"
              className="hi0-ob-pill-btn"
              disabled={tRes.state === 'testing'}
              onClick={() => void handleTestConnection(uid)}
            >
              {tRes.state === 'testing' ? copy.common.testing : copy.common.testConnection}
            </button>
            <button
              type="button"
              className="hi0-ob-link"
              disabled={busyAction !== null}
              onClick={() => void handleRemoveCustomUser(uid)}
            >
              {copy.common.remove}
            </button>
          </div>
        </div>
      );
    }

    return null;
  };

  return (
    <div
      className="hi0-ob-root"
      data-ob-theme={resolvedTheme}
      data-leaving={leavingToBoot ? 'true' : undefined}
    >
      <main className="hi0-ob-canvas">
        {demoMode ? (
          <button
            type="button"
            className="hi0-ob-demo-close"
            aria-label={language === 'zh-Hans' || language === 'zh-Hant' ? '关闭' : 'Close'}
            title={language === 'zh-Hans' || language === 'zh-Hant' ? '返回桌面' : 'Back to Desktop'}
            onClick={handleDemoClose}
          >
            <X size={16} aria-hidden="true" />
          </button>
        ) : (
          <nav className="hi0-ob-rail" aria-label={copy.railLabel}>
            {visibleSteps.map((stepNum) => {
              const label = copy.stepNames[stepNum] ?? '';
              const curVisIdx = visibleSteps.indexOf(step);
              const itemVisIdx = visibleSteps.indexOf(stepNum);
              const canJumpBack = itemVisIdx < curVisIdx;
              return (
                <button
                  key={stepNum}
                  type="button"
                  className="hi0-ob-rail-seg"
                  data-state={stepNum === step ? 'active' : canJumpBack ? 'done' : 'future'}
                  aria-label={label}
                  title={canJumpBack ? label : undefined}
                  disabled={!canJumpBack}
                  onClick={() => {
                    if (!canJumpBack) return;
                    setSelectedId(null);
                    void goStep(stepNum);
                  }}
                />
              );
            })}
          </nav>
        )}

        <div className="hi0-ob-stage">
          {/* STEP 0: Welcome */}
          <section
            className="hi0-ob-step"
            data-pos={step === 0 ? 'active' : 'prev'}
            aria-hidden={step !== 0}
          >
            <Hi0Wordmark className="hi0-ob-boot-logo" />
            <h1 className="hi0-ob-heading hi0-ob-heading--hero">{copy.welcome.heading}</h1>
            <div className="hi0-ob-actions">
              <button
                type="button"
                className="hi0-ob-btn hi0-ob-btn--primary"
                onClick={() => void goStep(STEP_LANGUAGE)}
              >
                {copy.common.start}
              </button>
            </div>
          </section>

          {/* STEP 1: Language (Dedicated Step) */}
          <section
            className="hi0-ob-step"
            data-pos={step === STEP_LANGUAGE ? 'active' : step > STEP_LANGUAGE ? 'prev' : 'next'}
            aria-hidden={step !== STEP_LANGUAGE}
          >
            <h1 className="hi0-ob-heading">{copy.language.heading}</h1>

            <div className="hi0-ob-lang-list" role="radiogroup" aria-label={copy.language.heading}>
              {ONBOARDING_LANGUAGES.map((opt) => {
                const active = language === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    lang={opt.id}
                    className="hi0-ob-lang-row"
                    data-active={active}
                    onClick={() => handleSelectLanguage(opt.id)}
                  >
                    <span className="hi0-ob-lang-name">{opt.autonym}</span>
                    <span className="hi0-ob-lang-check" aria-hidden="true">
                      {active ? '✓' : ''}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="hi0-ob-actions">
              <button
                type="button"
                className="hi0-ob-btn hi0-ob-btn--primary"
                onClick={() => void goStep(STEP_WORKSPACE)}
              >
                {copy.common.continue}
              </button>
              <div className="hi0-ob-sub-actions">
                <button type="button" className="hi0-ob-link" onClick={() => void goStep(0)}>
                  {copy.common.back}
                </button>
              </div>
            </div>
          </section>

          {/* STEP 2: Workspace Directory (or Temporary 30-Min Warning in Online Demo Mode) */}
          <section
            className="hi0-ob-step"
            data-pos={step === STEP_WORKSPACE ? 'active' : step > STEP_WORKSPACE ? 'prev' : 'next'}
            aria-hidden={step !== STEP_WORKSPACE}
          >
            {demoMode ? (
              <>
                <h1 className="hi0-ob-heading">{demoCopy.onboarding.warningHeading}</h1>
                <p className="hi0-ob-lead">{demoCopy.onboarding.warningLead}</p>

                <div className="hi0-ob-demo-stack">
                  <div className="hi0-ob-space-card hi0-ob-demo-warn-card">
                    <div className="hi0-ob-space-row">
                      <span className="hi0-ob-space-ico hi0-ob-space-ico--warn" aria-hidden="true">
                        <AlertTriangle size={18} />
                      </span>
                      <div className="hi0-ob-space-field">
                        <strong className="hi0-ob-demo-warn-title">
                          {demoCopy.onboarding.warningCardTitle}
                        </strong>
                        <span className="hi0-ob-demo-warn-sub">
                          {demoCopy.onboarding.warningCardBody}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="hi0-ob-space-card hi0-ob-demo-local-card">
                    <div className="hi0-ob-space-row">
                      <span className="hi0-ob-space-ico hi0-ob-space-ico--local" aria-hidden="true">
                        <Download size={18} />
                      </span>
                      <div className="hi0-ob-space-field">
                        <strong className="hi0-ob-demo-warn-title">
                          {demoCopy.onboarding.localCardTitle}
                        </strong>
                        <span className="hi0-ob-demo-warn-sub">
                          {demoCopy.onboarding.localCardBody}
                        </span>
                      </div>
                      <a
                        href={HI0_LANDING_PAGE_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="hi0-ob-demo-dl-primary"
                      >
                        <Download size={14} aria-hidden="true" />
                        <span>{demoCopy.downloadMac}</span>
                      </a>
                    </div>
                  </div>
                </div>

                <div className="hi0-ob-actions">
                  <button
                    type="button"
                    className="hi0-ob-btn hi0-ob-btn--primary"
                    onClick={() => void goStep(getNextStep(STEP_WORKSPACE))}
                  >
                    {copy.common.continue}
                  </button>
                  <div className="hi0-ob-sub-actions">
                    <button
                      type="button"
                      className="hi0-ob-link"
                      onClick={() => void goStep(getPrevStep(STEP_WORKSPACE))}
                    >
                      {copy.common.back}
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <>
                <h1 className="hi0-ob-heading">{copy.workspace.heading}</h1>
                <p className="hi0-ob-lead">{copy.workspace.lead}</p>

                <div className="hi0-ob-space-card">
                  <div className="hi0-ob-space-row">
                    <span className="hi0-ob-space-ico" aria-hidden="true">
                      <FolderOpen size={18} />
                    </span>
                    <div className="hi0-ob-space-field">
                      <label htmlFor="hi0-ob-space-path" className="hi0-ob-space-label">
                        {copy.workspace.inputLabel}
                      </label>
                      <input
                        id="hi0-ob-space-path"
                        ref={spaceDirInputRef}
                        type="text"
                        className="hi0-ob-space-input"
                        value={spaceDirDraft}
                        disabled={savingSpace}
                        spellCheck={false}
                        onChange={(e) => {
                          userEditedSpaceDirRef.current = true;
                          setSpaceDirDraft(e.target.value);
                          if (spaceError) setSpaceError(null);
                        }}
                      />
                    </div>
                    {canPickFolder ? (
                      <button
                        type="button"
                        className="hi0-ob-pill-btn hi0-ob-space-pick"
                        disabled={pickingFolder || savingSpace}
                        onClick={() => void handlePickSpaceFolder()}
                      >
                        {pickingFolder ? copy.workspace.picking : copy.workspace.pickFolder}
                      </button>
                    ) : null}
                  </div>
                  {spaceError ? (
                    <div className="hi0-ob-space-foot">
                      <span className="hi0-ob-status-err">{spaceError}</span>
                    </div>
                  ) : null}
                </div>

                <div className="hi0-ob-actions">
                  <button
                    type="button"
                    className="hi0-ob-btn hi0-ob-btn--primary"
                    disabled={savingSpace || (!spaceDirDraft.trim() && !spaceInitialized)}
                    onClick={() => void goStep(STEP_NETWORK)}
                  >
                    {savingSpace ? copy.workspace.initializing : copy.common.continue}
                  </button>
                  <div className="hi0-ob-sub-actions">
                    <button type="button" className="hi0-ob-link" onClick={() => void goStep(STEP_LANGUAGE)}>
                      {copy.common.back}
                    </button>
                  </div>
                </div>
              </>
            )}
          </section>

          {/* STEP 3: Network & Download Acceleration */}
          <section
            className="hi0-ob-step"
            data-pos={step === STEP_NETWORK ? 'active' : step > STEP_NETWORK ? 'prev' : 'next'}
            aria-hidden={step !== STEP_NETWORK}
          >
            <h1 className="hi0-ob-heading">{copy.network.heading}</h1>

            <div className="hi0-ob-net-stack">
              <div className="hi0-ob-net-modes" role="radiogroup" aria-label={copy.network.modeAria}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={networkPrefs.mode === 'standard'}
                  className="hi0-ob-net-card"
                  data-active={networkPrefs.mode === 'standard'}
                  onClick={() => updateNetworkPrefs((prev) => ({ ...prev, mode: 'standard' }))}
                >
                  <span className="hi0-ob-net-card-top">
                    <span className="hi0-ob-net-card-ico" aria-hidden="true">
                      <Globe size={18} strokeWidth={1.9} />
                    </span>
                    <span className="hi0-ob-card-check" aria-hidden="true">
                      {networkPrefs.mode === 'standard' ? '✓' : ''}
                    </span>
                  </span>
                  <span className="hi0-ob-net-card-title">{copy.network.standardTitle}</span>
                  <span className="hi0-ob-net-card-desc">{copy.network.standardDesc}</span>
                </button>

                <button
                  type="button"
                  role="radio"
                  aria-checked={networkPrefs.mode === 'offline'}
                  className="hi0-ob-net-card"
                  data-active={networkPrefs.mode === 'offline'}
                  onClick={() => updateNetworkPrefs((prev) => ({ ...prev, mode: 'offline' }))}
                >
                  <span className="hi0-ob-net-card-top">
                    <span className="hi0-ob-net-card-ico" aria-hidden="true">
                      <WifiOff size={18} strokeWidth={1.9} />
                    </span>
                    <span className="hi0-ob-card-check" aria-hidden="true">
                      {networkPrefs.mode === 'offline' ? '✓' : ''}
                    </span>
                  </span>
                  <span className="hi0-ob-net-card-title">{copy.network.offlineTitle}</span>
                  <span className="hi0-ob-net-card-desc">{copy.network.offlineDesc}</span>
                </button>
              </div>

              <div className={`hi0-ob-net-accel-wrap${networkPrefs.mode === 'standard' ? ' open' : ''}`}>
                <div className="hi0-ob-net-accel-inner">
                  <div className="hi0-ob-net-accel-card">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={networkPrefs.followHostProxy}
                      className="hi0-ob-toggle-row"
                      onClick={() =>
                        updateNetworkPrefs((prev) => ({
                          ...prev,
                          followHostProxy: !prev.followHostProxy,
                        }))
                      }
                    >
                      <span className="hi0-ob-toggle-ico" aria-hidden="true">
                        <ArrowLeftRight size={16} strokeWidth={1.9} />
                      </span>
                      <span className="hi0-ob-toggle-copy">
                        <span className="hi0-ob-toggle-title">{copy.network.proxyTitle}</span>
                        <span className="hi0-ob-toggle-desc">{copy.network.proxyDesc}</span>
                      </span>
                      <span className="hi0-ob-switch" data-on={networkPrefs.followHostProxy} aria-hidden="true">
                        <span className="hi0-ob-switch-knob" />
                      </span>
                    </button>

                    {language === 'zh-Hans' ? (
                      <>
                        <div className="hi0-ob-toggle-sep" aria-hidden="true" />

                        <button
                          type="button"
                          role="switch"
                          aria-checked={networkPrefs.cnMirror}
                          className="hi0-ob-toggle-row"
                          onClick={() =>
                            updateNetworkPrefs((prev) => ({
                              ...prev,
                              cnMirror: !prev.cnMirror,
                            }))
                          }
                        >
                          <span className="hi0-ob-toggle-ico" aria-hidden="true">
                            <Zap size={16} strokeWidth={1.9} />
                          </span>
                          <span className="hi0-ob-toggle-copy">
                            <span className="hi0-ob-toggle-title">
                              <span>{copy.network.mirrorTitle}</span>
                              <span className="hi0-ob-rec-pill">{copy.network.recommended}</span>
                            </span>
                            <span className="hi0-ob-toggle-desc">{copy.network.mirrorDesc}</span>
                          </span>
                          <span className="hi0-ob-switch" data-on={networkPrefs.cnMirror} aria-hidden="true">
                            <span className="hi0-ob-switch-knob" />
                          </span>
                        </button>
                      </>
                    ) : null}
                  </div>
                </div>
              </div>

              {networkPrefs.mode === 'offline' ? (
                <div className="hi0-ob-net-offline-note">{copy.network.offlineNote}</div>
              ) : null}
            </div>

            <div className="hi0-ob-actions">
              <button
                type="button"
                className="hi0-ob-btn hi0-ob-btn--primary"
                onClick={() => void goStep(STEP_AGENTS)}
              >
                {copy.common.continue}
              </button>
              <div className="hi0-ob-sub-actions">
                <button type="button" className="hi0-ob-link" onClick={() => void goStep(STEP_WORKSPACE)}>
                  {copy.common.back}
                </button>
              </div>
            </div>
          </section>

          {/* STEP 4: Connect AI Agents */}
          <section
            className="hi0-ob-step"
            data-pos={step === STEP_AGENTS ? 'active' : step > STEP_AGENTS ? 'prev' : 'next'}
            aria-hidden={step !== STEP_AGENTS}
          >
            <h1 className="hi0-ob-heading">{copy.agents.heading}</h1>
            {demoMode ? (
              <p className="hi0-ob-lead">{demoCopy.onboarding.agentsSingleLead}</p>
            ) : clientsLoaded && discoveredBuiltinIds.length === 0 ? (
              <p className="hi0-ob-lead">{copy.agents.leadEmpty}</p>
            ) : null}

            <div
              className={`hi0-ob-user-row${demoMode ? ' hi0-ob-user-row--all' : ''}`}
              data-expanded={Boolean(selectedId)}
            >
              {discoveredBuiltinIds.map((id) => {
                const meta = BUILTIN_AGENT_META[id];
                const added = demoMode ? demoConfirmedUser?.id === id : isBuiltinLiveConnected(id);
                const selected = selectedId === id;
                return (
                  <button
                    key={id}
                    type="button"
                    className="hi0-ob-user-item"
                    data-added={added}
                    data-selected={selected}
                    onClick={() => {
                      playSfx('move');
                      setInlineError(null);
                      setSelectedId(selected ? null : id);
                    }}
                  >
                    <span className={`hi0-ob-orb ${meta.avClass}`}>
                      {renderBuiltinIcon(id)}
                      <span className="hi0-ob-badge">✓</span>
                    </span>
                    <span className="hi0-ob-user-label">{meta.name}</span>
                  </button>
                );
              })}

              {customUsers.map((u) => {
                const selected = selectedId === u.id;
                const added = demoMode ? demoConfirmedUser?.id === u.id : true;
                return (
                  <button
                    key={u.id}
                    type="button"
                    className="hi0-ob-user-item"
                    data-added={added}
                    data-selected={selected}
                    onClick={() => {
                      playSfx('move');
                      setInlineError(null);
                      setSelectedId(selected ? null : u.id);
                    }}
                  >
                    <span className="hi0-ob-orb hi0-ob-av-custom">
                      <span style={{ color: '#fff', fontSize: 18, fontWeight: 600 }}>
                        {u.displayName.slice(0, 2).toUpperCase()}
                      </span>
                      <span className="hi0-ob-badge">✓</span>
                    </span>
                    <span className="hi0-ob-user-label">{u.displayName}</span>
                  </button>
                );
              })}

              <button
                type="button"
                className="hi0-ob-user-item"
                data-selected={isNewCustomSelected}
                onClick={() => {
                  playSfx('move');
                  setInlineError(null);
                  setSelectedId(isNewCustomSelected ? null : '__custom__');
                  if (!isNewCustomSelected) {
                    setTimeout(() => customNameInputRef.current?.focus(), 140);
                  }
                }}
              >
                <span className="hi0-ob-orb hi0-ob-orb--custom">
                  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                </span>
                <span className="hi0-ob-user-label">{copy.agents.customLabel}</span>
              </button>
            </div>

            <div className={`hi0-ob-inline-wrap${selectedId ? ' open' : ''}`}>
              <div className="hi0-ob-inline-inner">{renderInlineFlow()}</div>
            </div>

            <div className="hi0-ob-actions">
              {demoMode ? (
                <button
                  type="button"
                  className="hi0-ob-btn hi0-ob-btn--primary"
                  onClick={handleDemoClose}
                >
                  {demoConfirmedUser
                    ? language === 'zh-Hans' || language === 'zh-Hant'
                      ? '完成并返回桌面'
                      : 'Done · Back to Desktop'
                    : language === 'zh-Hans' || language === 'zh-Hant'
                      ? '返回桌面'
                      : 'Back to Desktop'}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className="hi0-ob-btn hi0-ob-btn--primary"
                    onClick={() => void goStep(getNextStep(STEP_AGENTS))}
                  >
                    {copy.common.continue}
                  </button>
                  <div className="hi0-ob-sub-actions">
                    <button type="button" className="hi0-ob-link" onClick={() => void goStep(getPrevStep(STEP_AGENTS))}>
                      {copy.common.back}
                    </button>
                    <button type="button" className="hi0-ob-link" onClick={() => void goStep(getNextStep(STEP_AGENTS))}>
                      {copy.common.skipLater}
                    </button>
                  </div>
                </>
              )}
            </div>
          </section>

          {/* STEP 6 (Penultimate): Dedicated Runtime Image & Capability Packs Download Page — ALWAYS VISIBLE */}
          <section
            className="hi0-ob-step"
            data-pos={step === STEP_DOWNLOAD ? 'active' : step > STEP_DOWNLOAD ? 'prev' : 'next'}
            aria-hidden={step !== STEP_DOWNLOAD}
          >
            {(() => {
              const isReady = Boolean(bootstrap?.ready);
              const phase = bootstrap?.phase ?? 'checking';
              const isWslEngine = bootstrap?.runtimeEngine === 'wsl2';
              const isDockerEngine =
                bootstrap?.runtimeEngine === 'docker' || bootstrap?.runtimeEngine === 'podman';
              const isMacNeedAppleContainer =
                !isReady && phase === 'need_container_cli' && !isWslEngine && !isDockerEngine;
              const isZh = language.startsWith('zh');

              if (isMacNeedAppleContainer && bootstrap) {
                const inst = appleInstaller;
                const instBusy = inst?.phase === 'downloading' || inst?.phase === 'verifying';
                const instOpened = inst?.phase === 'opened';
                const instError = inst?.phase === 'error' ? inst.error : null;
                const instSpeed = inst ? formatSpeed(inst.speedBps) : '';

                const primaryBtnLabel =
                  inst?.phase === 'downloading'
                    ? isZh
                      ? `正在下载 ${inst.percent}%…`
                      : `Downloading ${inst.percent}%…`
                    : inst?.phase === 'verifying'
                      ? isZh
                        ? '正在校验 Apple 官方签名…'
                        : 'Verifying Apple signature…'
                      : instOpened
                        ? isZh
                          ? '重新打开安装器'
                          : 'Reopen Installer'
                        : isZh
                          ? '安装 Apple Container'
                          : 'Install Apple Container';

                return (
                  <>
                    <h1 className="hi0-ob-heading">
                      {isZh ? '安装 Apple Container' : 'Install Apple Container'}
                    </h1>
                    <p className="hi0-ob-lead">
                      {isZh
                        ? 'Hi0 借助 Apple 官方虚拟化技术，为 AI 创建完全隔离的独立桌面。只需安装一次。'
                        : "Hi0 uses Apple's official virtualization to give your AI an isolated desktop. Install once to continue."}
                    </p>

                    <div className="hi0-ob-apple-card">
                      <div className="hi0-ob-apple-head">
                        <div className="hi0-ob-apple-ident">
                          <span className="hi0-ob-apple-icon" aria-hidden="true">
                            <Box size={20} strokeWidth={1.8} />
                          </span>
                          <div className="hi0-ob-apple-meta">
                            <div className="hi0-ob-apple-name">Apple Container</div>
                            <div className="hi0-ob-apple-spec">
                              v1.7.1 · 162 MB · Apple Silicon · macOS 15+
                            </div>
                          </div>
                        </div>

                        <div
                          className="hi0-ob-apple-status"
                          data-state={
                            instOpened
                              ? 'waiting'
                              : instBusy
                                ? 'active'
                                : instError
                                  ? 'error'
                                  : 'verified'
                          }
                        >
                          {inst?.phase === 'downloading' ? (
                            <span>
                              {inst.percent}%{instSpeed ? ` · ${instSpeed}` : ''}
                            </span>
                          ) : inst?.phase === 'verifying' ? (
                            <span>{isZh ? '校验签名…' : 'Verifying…'}</span>
                          ) : instOpened ? (
                            <>
                              <span className="hi0-ob-apple-pulse" aria-hidden="true" />
                              <span>{isZh ? '等待安装完成' : 'Waiting…'}</span>
                            </>
                          ) : instError ? (
                            <span>{isZh ? '下载中断' : 'Failed'}</span>
                          ) : (
                            <>
                              <ShieldCheck size={14} strokeWidth={2} aria-hidden="true" />
                              <span>{isZh ? 'Apple 官方签名' : 'Signed by Apple'}</span>
                            </>
                          )}
                        </div>
                      </div>

                      {instBusy ? (
                        <div
                          className="hi0-ob-bootstrap-track"
                          role="progressbar"
                          aria-valuenow={inst?.percent ?? 0}
                          aria-valuemin={0}
                          aria-valuemax={100}
                        >
                          <div
                            className="hi0-ob-bootstrap-fill"
                            style={{ width: `${Math.max(4, inst?.percent ?? 0)}%` }}
                          />
                        </div>
                      ) : null}

                      {instOpened ? (
                        <div className="hi0-ob-apple-guide" role="status">
                          <div className="hi0-ob-apple-step">
                            <span className="hi0-ob-apple-step-num">1</span>
                            <span>
                              {isZh
                                ? '在弹出的 macOS 安装器中点击「继续」完成安装'
                                : 'Follow the macOS Installer window to finish setup'}
                            </span>
                          </div>
                          <div className="hi0-ob-apple-step">
                            <span className="hi0-ob-apple-step-num">2</span>
                            <span>
                              {isZh
                                ? '装完后无需手动操作，Hi0 会自动检测并继续启动桌面'
                                : 'Hi0 will automatically detect completion and continue'}
                            </span>
                          </div>
                        </div>
                      ) : null}

                      {instError ? <p className="hi0-ob-bootstrap-err">{instError}</p> : null}
                    </div>

                    <div className="hi0-ob-actions">
                      <button
                        type="button"
                        className={instOpened ? 'hi0-ob-btn' : 'hi0-ob-btn hi0-ob-btn--primary'}
                        disabled={instBusy}
                        onClick={() => void startAppleContainerInstall()}
                      >
                        {primaryBtnLabel}
                      </button>

                      <div className="hi0-ob-sub-actions">
                        <button
                          type="button"
                          className="hi0-ob-link"
                          onClick={() => void goStep(STEP_AGENTS)}
                        >
                          {copy.common.back}
                        </button>
                        <button
                          type="button"
                          className="hi0-ob-link"
                          aria-expanded={showAppleAltInstall}
                          onClick={() => setShowAppleAltInstall((v) => !v)}
                        >
                          {isZh ? '其他安装方式' : 'Other options'}
                        </button>
                      </div>

                      {showAppleAltInstall ? (
                        <div className="hi0-ob-apple-alt">
                          <div className="hi0-ob-apple-alt-label">
                            {isZh
                              ? '开发者也可在终端通过 Homebrew 安装：'
                              : 'Developers can also install via Homebrew in Terminal:'}
                          </div>
                          <button
                            type="button"
                            className="hi0-ob-brew-cmd"
                            onClick={() => {
                              const cmd = 'brew install --cask container';
                              void navigator.clipboard?.writeText(cmd).catch(() => null);
                              setBrewCopied(true);
                              window.setTimeout(() => setBrewCopied(false), 1800);
                            }}
                          >
                            <code>brew install --cask container</code>
                            <span className="hi0-ob-brew-cmd__icon">
                              {brewCopied ? (
                                <>
                                  <Check size={12} />
                                  <span>{isZh ? '已复制' : 'Copied'}</span>
                                </>
                              ) : (
                                <Copy size={12} />
                              )}
                            </span>
                          </button>
                          <div className="hi0-ob-bootstrap-footnote">
                            <span>{isZh ? '开源项目 (Apache-2.0)' : 'Open source (Apache-2.0)'}</span>
                            <span aria-hidden="true">·</span>
                            <button
                              type="button"
                              className="hi0-ob-bootstrap-link"
                              onClick={() => void openExternalLink(bootstrap.containerDownloadUrl)}
                            >
                              <span>{isZh ? '前往 GitHub 手动下载' : 'Download on GitHub'}</span>
                              <ExternalLink size={11} aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  </>
                );
              }

              const needEngineLabel = isWslEngine
                ? bootstrap?.needsReboot
                  ? isZh
                    ? '请重启电脑以完成启用'
                    : 'Restart Windows to finish setup'
                  : isZh
                    ? '需要开启 Windows 隔离沙盒'
                    : 'Windows sandbox required'
                : isDockerEngine
                  ? isZh
                    ? `需要启动 ${bootstrap?.runtimeEngine === 'podman' ? 'Podman' : 'Docker'} 引擎`
                    : `${bootstrap?.runtimeEngine === 'podman' ? 'Podman' : 'Docker'} engine required`
                  : copy.bootstrap.needContainerCli;
              const phaseLabel = isReady
                ? copy.download.runtimeReady
                : phase === 'need_container_cli'
                  ? needEngineLabel
                  : phase === 'downloading'
                    ? copy.bootstrap.downloading
                    : phase === 'verifying'
                      ? copy.bootstrap.verifying
                      : phase === 'importing'
                        ? copy.bootstrap.importing
                        : phase === 'starting_engine'
                          ? copy.bootstrap.startingEngine
                          : phase === 'starting_vm'
                            ? copy.bootstrap.startingVm
                            : phase === 'error'
                              ? copy.bootstrap.interrupted
                              : copy.bootstrap.checking;

              const speedText = bootstrap ? formatSpeed(bootstrap.speedBps) : '';
              const detailText = isReady
                ? '100%'
                : bootstrap && phase === 'downloading'
                  ? [
                      bootstrap.totalBytes > 0
                        ? `${formatBytesMb(bootstrap.downloadedBytes)} / ${formatBytesMb(bootstrap.totalBytes)}`
                        : formatBytesMb(bootstrap.downloadedBytes),
                      speedText,
                      bootstrap.etaSec !== null && bootstrap.etaSec > 0
                        ? copy.bootstrap.etaSec(bootstrap.etaSec)
                        : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  : bootstrap && (phase === 'importing' || phase === 'verifying')
                    ? `${bootstrap.percent}%`
                    : '';

              const isProgressPhase =
                !isReady &&
                (phase === 'checking' ||
                  phase === 'starting_engine' ||
                  phase === 'downloading' ||
                  phase === 'verifying' ||
                  phase === 'importing' ||
                  phase === 'starting_vm');

              const runtimeDownloading = Boolean(
                bootstrap &&
                  !bootstrap.ready &&
                  (bootstrap.phase === 'downloading' ||
                    bootstrap.phase === 'verifying' ||
                    bootstrap.phase === 'importing'),
              );

              return (
                <>
                  <h1 className="hi0-ob-heading">{copy.download.heading}</h1>

                  <div className="hi0-ob-dl-stack">
                    <div
                      className="hi0-ob-bootstrap-card"
                      data-tone={
                        isReady
                          ? 'ready'
                          : phase === 'error'
                            ? 'error'
                            : phase === 'need_container_cli'
                              ? 'warn'
                              : 'active'
                      }
                    >
                      <div className="hi0-ob-bootstrap-head">
                        <span className="hi0-ob-bootstrap-title">
                          {isReady ? (
                            <span className="hi0-ob-dl-check" aria-hidden="true">
                              <Check size={12} strokeWidth={2.5} />
                            </span>
                          ) : null}
                          <span>{copy.download.runtimeTitle}</span>
                        </span>
                        <span className="hi0-ob-bootstrap-meta" data-ready={isReady ? 'true' : undefined}>
                          {isReady ? copy.download.runtimeReady : detailText || phaseLabel}
                        </span>
                      </div>

                      {!isReady && detailText ? (
                        <div className="hi0-ob-dl-sub">{phaseLabel}</div>
                      ) : null}

                      {isProgressPhase ? (
                        <div
                          className="hi0-ob-bootstrap-track"
                          role="progressbar"
                          aria-valuenow={bootstrap?.percent ?? 0}
                          aria-valuemin={0}
                          aria-valuemax={100}
                        >
                          {(() => {
                            const pct = bootstrap?.percent ?? 0;
                            const isIndeterminate =
                              phase === 'checking' ||
                              phase === 'starting_engine' ||
                              phase === 'starting_vm' ||
                              (phase === 'downloading' && pct === 0 && (bootstrap?.downloadedBytes ?? 0) === 0) ||
                              ((phase === 'verifying' || phase === 'importing') && pct === 0);
                            return (
                              <div
                                className="hi0-ob-bootstrap-fill"
                                data-indeterminate={isIndeterminate ? 'true' : undefined}
                                style={isIndeterminate ? undefined : { width: `${Math.max(3, pct)}%` }}
                              />
                            );
                          })()}
                        </div>
                      ) : isReady ? (
                        <div className="hi0-ob-bootstrap-track" aria-hidden="true">
                          <div className="hi0-ob-bootstrap-fill hi0-ob-bootstrap-fill--done" style={{ width: '100%' }} />
                        </div>
                      ) : null}

                      {bootstrap && phase === 'need_container_cli' ? (
                        <div className="hi0-ob-bootstrap-cli">
                          {wslInstallNotice ? (
                            <p className="hi0-ob-bootstrap-err">{wslInstallNotice}</p>
                          ) : null}
                          <div className="hi0-ob-bootstrap-actions">
                            {isWslEngine && !bootstrap.needsReboot ? (
                              <button
                                type="button"
                                className="hi0-ob-pill-btn"
                                disabled={installingWsl}
                                onClick={() => {
                                  setInstallingWsl(true);
                                  setWslInstallNotice(null);
                                  void fetch('/api/system/bootstrap/install-wsl', { method: 'POST' })
                                    .then((r) => r.json() as Promise<{ ok?: boolean; needsReboot?: boolean; output?: string }>)
                                    .then((res) => {
                                      if (res.needsReboot) {
                                        setWslInstallNotice(
                                          isZh
                                            ? '已开启 Windows 隔离沙盒，请重启电脑后重新打开 Hi0。'
                                            : 'Windows sandbox enabled. Restart your PC and reopen Hi0.',
                                        );
                                        void triggerBootstrapStart();
                                      } else if (res.ok) {
                                        void triggerBootstrapStart();
                                      } else {
                                        setWslInstallNotice(
                                          res.output ||
                                            (isZh
                                              ? '未能完成自动配置，请重新运行 Hi0 安装程序。'
                                              : 'Automatic setup did not complete. Please rerun the Hi0 installer.'),
                                        );
                                      }
                                    })
                                    .catch(() => {
                                      setWslInstallNotice(
                                        isZh
                                          ? '未能完成自动配置，请重新运行 Hi0 安装程序。'
                                          : 'Automatic setup did not complete. Please rerun the Hi0 installer.',
                                      );
                                    })
                                    .finally(() => setInstallingWsl(false));
                                }}
                              >
                                {installingWsl
                                  ? isZh
                                    ? '正在自动配置，请稍候…'
                                    : 'Configuring…'
                                  : isZh
                                    ? '自动开启'
                                    : 'Enable Automatically'}
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="hi0-ob-pill-btn"
                                onClick={() => void openExternalLink(bootstrap.containerDownloadUrl)}
                              >
                                {isWslEngine
                                  ? isZh
                                    ? '查看帮助'
                                    : 'Help'
                                  : isDockerEngine
                                    ? isZh
                                      ? `下载 ${bootstrap.runtimeEngine === 'podman' ? 'Podman' : 'Docker'}`
                                      : `Download ${bootstrap.runtimeEngine === 'podman' ? 'Podman' : 'Docker'}`
                                    : copy.bootstrap.downloadContainerBtn}
                              </button>
                            )}
                            <button
                              type="button"
                              className="hi0-ob-pill-btn"
                              disabled={retryingBootstrap}
                              onClick={() => void triggerBootstrapStart()}
                            >
                              {isWslEngine
                                ? isZh
                                  ? '重新检测'
                                  : 'Check Again'
                                : copy.bootstrap.checkAgainBtn}
                            </button>
                          </div>
                        </div>
                      ) : null}

                      {bootstrap && phase === 'error' ? (
                        <>
                          <p className="hi0-ob-bootstrap-err">
                            {copy.bootstrap.errorByCode(bootstrap.errorCode)}
                          </p>
                          <div className="hi0-ob-bootstrap-actions">
                            <button
                              type="button"
                              className="hi0-ob-pill-btn"
                              disabled={retryingBootstrap}
                              onClick={() => void triggerBootstrapStart()}
                            >
                              {copy.bootstrap.retryBtn}
                            </button>
                          </div>
                        </>
                      ) : null}
                    </div>
                  </div>

                  <div className="hi0-ob-actions">
                    <button
                      type="button"
                      className="hi0-ob-btn hi0-ob-btn--primary"
                      disabled={!isReady}
                      onClick={() => void goStep(STEP_READY)}
                    >
                      {runtimeDownloading && bootstrap
                        ? copy.bootstrap.preparingBtn(bootstrap.percent)
                        : !isReady
                          ? bootstrap?.phase === 'need_container_cli'
                            ? bootstrap.needsReboot
                              ? isZh
                                ? '请重启电脑后继续'
                                : 'Restart Windows to continue'
                              : isWslEngine
                                ? isZh
                                  ? '请先开启 Windows 隔离沙盒'
                                  : 'Enable Windows sandbox first'
                                : copy.bootstrap.needContainerCli
                            : copy.bootstrap.bgPreparing
                          : copy.common.continue}
                    </button>
                    <div className="hi0-ob-sub-actions">
                      <button type="button" className="hi0-ob-link" onClick={() => void goStep(STEP_AGENTS)}>
                        {copy.common.back}
                      </button>
                    </div>
                  </div>
                </>
              );
            })()}
          </section>

          {/* STEP 7: Ready */}
          <section
            className="hi0-ob-step"
            data-pos={step === STEP_READY ? 'active' : 'next'}
            aria-hidden={step !== STEP_READY}
          >
            <h1 className="hi0-ob-heading">{copy.ready.heading}</h1>

            <div className="hi0-ob-ready-roster">
              {readyMembers.map((member) => (
                <div key={member.id} className="hi0-ob-ready-member">
                  <div className={`hi0-ob-ready-circle ${member.avClass}`}>{member.icon}</div>
                  <span className="hi0-ob-ready-name">{member.name}</span>
                </div>
              ))}
            </div>

            <div className="hi0-ob-actions">
              <button
                type="button"
                className="hi0-ob-btn hi0-ob-btn--primary"
                onClick={() => void goStep(TOTAL_STEPS)}
              >
                {copy.common.enterOs}
              </button>
              <div className="hi0-ob-sub-actions">
                <button type="button" className="hi0-ob-link" onClick={() => void goStep(getPrevStep(STEP_READY))}>
                  {copy.common.back}
                </button>
              </div>
            </div>
          </section>
        </div>

        {/* Quiet non-blocking background runtime progress pill during Steps 0-5 (read-only status indicator) */}
        {!demoMode && step < STEP_DOWNLOAD && bootstrap && !bootstrap.ready && bootstrap.phase !== 'idle' ? (
          <div
            className="hi0-ob-bg-pill"
            role="status"
            aria-live="polite"
            data-tone={
              bootstrap.phase === 'error'
                ? 'error'
                : bootstrap.phase === 'need_container_cli'
                  ? 'warn'
                  : 'active'
            }
          >
            <span className="hi0-ob-bg-pill__dot" aria-hidden="true" />
            <span>
              {bootstrap.phase === 'downloading'
                ? copy.bootstrap.bgDownloading(bootstrap.percent)
                : bootstrap.phase === 'need_container_cli'
                  ? bootstrap.runtimeEngine === 'wsl2'
                    ? language.startsWith('zh')
                      ? '需要启用 WSL2'
                      : 'WSL2 required'
                    : copy.bootstrap.bgNeedContainer
                  : bootstrap.phase === 'error'
                    ? copy.bootstrap.bgPaused
                    : copy.bootstrap.bgPreparing}
            </span>
          </div>
        ) : null}
      </main>
    </div>
  );
}
