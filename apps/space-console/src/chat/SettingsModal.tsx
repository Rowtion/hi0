import type { ControlState } from '@hi0/protocol';
import {
  AlertTriangle,
  AppWindow,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Cpu,
  FolderOpen,
  Globe,
  HardDrive,
  Info,
  Link2,
  LoaderCircle,
  Moon,
  Package,
  Palette,
  PlugZap,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Server,
  Settings,
  ShieldCheck,
  Sun,
  SunMoon,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArcAlert,
  ArcBadge,
  ArcButton,
} from '../ui/arc';
import {
  formatAppTitle,
  getLocalizedCategoryLabel,
  resolveUnifiedAppCategory,
  type GuestAppInfo,
} from '../app-catalog';
import { AppIcon } from '../AppIcon';
import { Hi0Wordmark } from '../components/Hi0BootLogo';
import { RollingNumber } from '../components/MotionPrimitives';
import {
  formatUpdateSpeed,
  openUpdateExternalUrl,
  useInAppUpdater,
  type Hi0UpdateInfo,
} from '../components/UpdateAvailableModal';
import { useI18n, type LocaleId, type MessageKey } from '../i18n';
import type { ThemePreference } from '../onboarding/Hi0Onboarding';
import { WallpaperSettingsSection } from './WallpaperSettingsSection';
import { McpSettingsSection } from './McpSettingsSection';
import { VaultSettingsSection } from './VaultSettingsSection';
import {
  addLinkedFolder,
  fetchLinkedFolders,
  removeLinkedFolder,
  type LinkedHostFolder,
} from './space-types';
import {
  fetchCapabilities,
  installCapabilities,
  uninstallCapability,
  type CapabilityPackId,
  type CapabilityPackItem,
  type CapabilityPresetItem,
} from '../lib/capabilities';
import thirdPartyNoticesRaw from '../../../../THIRD_PARTY_NOTICES.md?raw';
import './settings-macos.css';

const HI0_OS_VERSION = '0.1.8';

function formatCapSize(sizeMB: number): string {
  if (sizeMB >= 1024) {
    return `${(sizeMB / 1024).toFixed(1).replace(/\.0$/, '')} GB`;
  }
  return `${Math.round(sizeMB)} MB`;
}

export type SettingsCategoryId =
  | 'user'
  | 'general'
  | 'appearance'
  | 'environment'
  | 'apps'
  | 'resources'
  | 'mcp'
  | 'security';

export type SettingsRouteId =
  | 'user'
  | 'general'
  | 'general/about'
  | 'general/licenses'
  | 'general/language'
  | 'general/storage'
  | 'appearance'
  | 'environment'
  | 'environment/python'
  | 'environment/cli'
  | 'environment/services'
  | 'apps'
  | 'resources'
  | 'mcp'
  | 'security';

interface HumanUserProfile {
  displayName: string;
  role: string;
  avatarColor: string;
  avatarDataUrl?: string;
  bio: string;
  preferences: string;
  updatedAt?: string;
}

const USER_AVATAR_SWATCHES = [
  '#3888f0',
  '#14b8a6',
  '#6366f1',
  '#f59e0b',
  '#ec4899',
  '#22c55e',
] as const;

function formatCliVersion(name: string, raw: string): string {
  const clean = raw.trim();
  if (!clean) return '';
  const semver = clean.match(/\b(\d+\.\d+(?:\.\d+)?)\b/);
  if (semver) return `${name} ${semver[1]}`;
  return clean.slice(0, 32);
}

export interface RuntimeResourcesInfo {
  cpuCores: number;
  memoryTotalMb: number;
  memoryAvailableMb: number;
  diskTotalGb: number;
  diskFreeGb: number;
}

interface EnvPythonPkg {
  name: string;
  version: string;
  summary?: string;
  source?: string;
}

interface EnvCliTool {
  name: string;
  installed: boolean;
  path: string;
  version: string;
}

interface EnvService {
  address: string;
  port: string;
  process: string;
}

interface ContainerEnvSnapshot {
  ok?: boolean;
  theme?: string;
  resources?: RuntimeResourcesInfo;
  python?: {
    executable: string;
    version: string;
    pipAvailable: boolean;
    uvAvailable: boolean;
    venvs: Array<{ name: string; path: string; python: string }>;
    packages: EnvPythonPkg[];
  };
  cliTools?: EnvCliTool[];
  services?: EnvService[];
  systemPackageCount?: number;
}

interface PreferencesResponse {
  ok?: boolean;
  preferences?: {
    language: LocaleId;
    resourceQuota: {
      cpuCores: number;
      memoryGb: number;
    };
  };
  limits?: {
    maxCpuCores: number;
    maxMemoryGb: number;
    hostCpuCores: number;
    hostMemoryGb: number;
  };
  restartRequired?: boolean;
}

interface NavCategoryItem {
  id: SettingsCategoryId;
  labelKey: MessageKey;
  icon: ReactNode;
  tint: 'gray' | 'blue' | 'teal' | 'orange' | 'indigo' | 'green' | 'purple';
  keywordsKey: MessageKey;
}

const CATEGORIES: NavCategoryItem[] = [
  {
    id: 'general',
    labelKey: 'settings.cat.general',
    icon: <Settings size={13} aria-hidden="true" />,
    tint: 'gray',
    keywordsKey: 'settings.cat.general.keywords',
  },
  {
    id: 'appearance',
    labelKey: 'settings.cat.appearance',
    icon: <Palette size={13} aria-hidden="true" />,
    tint: 'blue',
    keywordsKey: 'settings.cat.appearance.keywords',
  },
  {
    id: 'environment',
    labelKey: 'settings.cat.environment',
    icon: <Package size={13} aria-hidden="true" />,
    tint: 'teal',
    keywordsKey: 'settings.cat.environment.keywords',
  },
  {
    id: 'apps',
    labelKey: 'settings.cat.apps',
    icon: <AppWindow size={13} aria-hidden="true" />,
    tint: 'purple',
    keywordsKey: 'settings.cat.apps.keywords',
  },
  {
    id: 'resources',
    labelKey: 'settings.cat.resources',
    icon: <Cpu size={13} aria-hidden="true" />,
    tint: 'orange',
    keywordsKey: 'settings.cat.resources.keywords',
  },
  {
    id: 'mcp',
    labelKey: 'settings.cat.mcp',
    icon: <PlugZap size={13} aria-hidden="true" />,
    tint: 'indigo',
    keywordsKey: 'settings.cat.mcp.keywords',
  },
  {
    id: 'security',
    labelKey: 'settings.cat.security',
    icon: <ShieldCheck size={13} aria-hidden="true" />,
    tint: 'green',
    keywordsKey: 'settings.cat.security.keywords',
  },
];

const ROUTE_TITLE_KEYS: Record<SettingsRouteId, MessageKey> = {
  user: 'settings.route.user',
  general: 'settings.route.general',
  'general/about': 'settings.route.generalAbout',
  'general/licenses': 'settings.route.generalLicenses',
  'general/language': 'settings.route.generalLanguage',
  'general/storage': 'settings.route.generalStorage',
  appearance: 'settings.route.appearance',
  environment: 'settings.route.environment',
  'environment/python': 'settings.route.environmentPython',
  'environment/cli': 'settings.route.environmentCli',
  'environment/services': 'settings.route.environmentServices',
  apps: 'settings.route.apps',
  resources: 'settings.route.resources',
  mcp: 'settings.route.mcp',
  security: 'settings.route.security',
};

const SEARCH_INDEX: Array<{
  route: SettingsRouteId;
  titleKey: MessageKey;
  subtitleKey: MessageKey;
  keywordsKey: MessageKey;
}> = [
  {
    route: 'user',
    titleKey: 'settings.search.user.title',
    subtitleKey: 'settings.route.user',
    keywordsKey: 'settings.search.user.keywords',
  },
  {
    route: 'general/about',
    titleKey: 'settings.route.generalAbout',
    subtitleKey: 'settings.route.general',
    keywordsKey: 'settings.search.about.keywords',
  },
  {
    route: 'general/licenses',
    titleKey: 'settings.route.generalLicenses',
    subtitleKey: 'settings.route.generalAbout',
    keywordsKey: 'settings.search.licenses.keywords',
  },
  {
    route: 'general/language',
    titleKey: 'settings.route.generalLanguage',
    subtitleKey: 'settings.route.general',
    keywordsKey: 'settings.search.language.keywords',
  },
  {
    route: 'general/storage',
    titleKey: 'settings.route.generalStorage',
    subtitleKey: 'settings.route.general',
    keywordsKey: 'settings.search.storage.keywords',
  },
  {
    route: 'appearance',
    titleKey: 'settings.route.appearance',
    subtitleKey: 'settings.search.appearance.subtitle',
    keywordsKey: 'settings.search.appearance.keywords',
  },
  {
    route: 'environment/python',
    titleKey: 'settings.search.python.title',
    subtitleKey: 'settings.route.environment',
    keywordsKey: 'settings.search.python.keywords',
  },
  {
    route: 'environment/cli',
    titleKey: 'settings.route.environmentCli',
    subtitleKey: 'settings.route.environment',
    keywordsKey: 'settings.search.cli.keywords',
  },
  {
    route: 'environment/services',
    titleKey: 'settings.route.environmentServices',
    subtitleKey: 'settings.route.environment',
    keywordsKey: 'settings.search.services.keywords',
  },
  {
    route: 'apps',
    titleKey: 'settings.route.apps',
    subtitleKey: 'settings.cat.apps',
    keywordsKey: 'settings.search.apps.keywords',
  },
  {
    route: 'resources',
    titleKey: 'settings.search.resources.title',
    subtitleKey: 'settings.route.resources',
    keywordsKey: 'settings.search.resources.keywords',
  },
  {
    route: 'mcp',
    titleKey: 'settings.search.mcp.title',
    subtitleKey: 'settings.route.mcp',
    keywordsKey: 'settings.search.mcp.keywords',
  },
  {
    route: 'security',
    titleKey: 'settings.search.security.title',
    subtitleKey: 'settings.route.security',
    keywordsKey: 'settings.search.security.keywords',
  },
];

function categoryOfRoute(route: SettingsRouteId): SettingsCategoryId {
  return route.split('/')[0] as SettingsCategoryId;
}

export interface RuntimeGpuInfo {
  mode: string;
  available: boolean;
  active: boolean;
  backend: string;
  cudaAvailable?: boolean;
  adapter?: string | null;
  chromiumGpu?: boolean;
  fallbackActive?: boolean;
  reason?: string;
}

export interface SettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  requestedRoute?: { route: SettingsRouteId; seq: number } | null;
  builtinAgentEnabled?: boolean;
  demoMode?: boolean;
  theme: 'light' | 'dark';
  themePreference?: ThemePreference;
  onThemeChange: (next: 'light' | 'dark') => void;
  onThemePreferenceChange?: (next: ThemePreference) => void;
  onOpenOnboarding?: () => void;
  customWallpaperUrl: string | null;
  uploadingWallpaper: boolean;
  onUploadWallpaper: (file: File | undefined) => void;
  onRemoveCustomWallpaper: () => void;
  controlState: ControlState;
  onTakeover: () => void;
  onHandback: () => void;
  onPauseToggle: () => void;
  workspaceDir: string;
  editingSpaceDir: boolean;
  spaceDirDraft: string;
  onSpaceDirDraftChange: (val: string) => void;
  onCancelEditSpaceDir: () => void;
  onSubmitSpaceDir: (dir: string) => void;
  onChangeSpaceDir: () => void;
  onOpenSpaceFinder: () => void;
  changingSpaceDir: boolean;
  spaceDirError: string | null;
  resetting: boolean;
  onResetVm: () => void;
  agentRevision?: number;
  onAgentChanged: () => void;
  firewallActive: boolean;
  blockedCidrs: string[];
  vmRunning?: boolean;
  waylandReady?: boolean;
  resources?: RuntimeResourcesInfo | null;
  gpu?: RuntimeGpuInfo | null;
  apps?: GuestAppInfo[];
  onAppsUpdated?: (nextApps?: GuestAppInfo[]) => void;
  initialUpdateInfo?: Hi0UpdateInfo | null;
  onUpdateInfoChange?: (info: Hi0UpdateInfo | null) => void;
}

export function SettingsModal({
  open,
  onOpenChange,
  requestedRoute = null,
  builtinAgentEnabled = false,
  demoMode = false,
  theme,
  themePreference,
  onThemeChange,
  onThemePreferenceChange,
  onOpenOnboarding,
  customWallpaperUrl,
  uploadingWallpaper,
  onUploadWallpaper,
  onRemoveCustomWallpaper,
  controlState,
  onTakeover,
  onHandback,
  onPauseToggle,
  workspaceDir,
  editingSpaceDir,
  spaceDirDraft,
  onSpaceDirDraftChange,
  onCancelEditSpaceDir,
  onSubmitSpaceDir,
  onChangeSpaceDir,
  onOpenSpaceFinder,
  changingSpaceDir,
  spaceDirError,
  resetting,
  onResetVm,
  onAgentChanged,
  firewallActive,
  blockedCidrs,
  vmRunning = true,
  waylandReady = true,
  resources = null,
  gpu = null,
  apps = [],
  onAppsUpdated,
  initialUpdateInfo = null,
  onUpdateInfoChange,
}: SettingsModalProps) {
  const { t, tDynamic, locale, setLocale, locales } = useI18n();
  const getCapTitle = useCallback(
    (pack: { id: string; title: string }) => tDynamic(`settings.cap.${pack.id}.title`, pack.title),
    [tDynamic],
  );
  const getCapSubtitle = useCallback(
    (pack: { id: string; subtitle: string }) =>
      tDynamic(`settings.cap.${pack.id}.subtitle`, pack.subtitle),
    [tDynamic],
  );
  const [route, setRoute] = useState<SettingsRouteId>('general');
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (!requestedRoute) return;
    setRoute(requestedRoute.route);
    setSearch('');
  }, [requestedRoute]);
  const [linkedFolders, setLinkedFolders] = useState<LinkedHostFolder[]>([]);
  const [linkedBusy, setLinkedBusy] = useState(false);
  const [linkedError, setLinkedError] = useState<string | null>(null);
  const [addingLinkedPath, setAddingLinkedPath] = useState(false);
  const [linkedPathDraft, setLinkedPathDraft] = useState('');
  const [updateInfo, setUpdateInfo] = useState<Hi0UpdateInfo | null>(initialUpdateInfo);
  const [checkingUpdate, setCheckingUpdate] = useState(false);

  useEffect(() => {
    if (initialUpdateInfo) {
      setUpdateInfo((prev) => prev ?? initialUpdateInfo);
    }
  }, [initialUpdateInfo]);

  const {
    updater: inAppUpdater,
    canSelfUpdate: hubSelfUpdate,
    startDownload: startInAppUpdate,
    applyAndRestart: applyInAppUpdate,
  } = useInAppUpdater(open && !demoMode && route === 'general');

  const handleCheckUpdate = useCallback(async (force = false) => {
    if (demoMode) return;
    setCheckingUpdate(true);
    try {
      const res = await fetch(`/api/system/update-check${force ? '?force=1' : ''}`);
      if (res.ok) {
        const data = (await res.json()) as Hi0UpdateInfo;
        setUpdateInfo(data);
        onUpdateInfoChange?.(data);
      }
    } catch {
      // Ignore offline errors
    } finally {
      setCheckingUpdate(false);
    }
  }, [demoMode, onUpdateInfoChange]);

  useEffect(() => {
    if (!open || demoMode || route !== 'general' || updateInfo) return;
    void handleCheckUpdate(false);
  }, [open, demoMode, route, updateInfo, handleCheckUpdate]);

  const loadLinkedFolders = useCallback(async () => {
    const res = await fetchLinkedFolders();
    if (res.ok) {
      setLinkedFolders(res.linkedFolders);
    }
  }, []);

  useEffect(() => {
    if (open && route === 'general/storage') {
      void loadLinkedFolders();
    }
  }, [open, route, loadLinkedFolders]);

  const handleSubmitLinkedFolder = useCallback(
    async (rawPath: string) => {
      const clean = rawPath.trim();
      if (!clean) return;
      setLinkedBusy(true);
      setLinkedError(null);
      const res = await addLinkedFolder(clean);
      setLinkedBusy(false);
      if (!res.ok) {
        setLinkedError(res.error ?? t('settings.storage.linkError'));
        return;
      }
      setAddingLinkedPath(false);
      setLinkedPathDraft('');
      if (res.linkedFolders) {
        setLinkedFolders(res.linkedFolders);
      } else {
        void loadLinkedFolders();
      }
    },
    [loadLinkedFolders, t],
  );

  const handlePickLinkedFolder = useCallback(async () => {
    if (linkedBusy) return;
    setLinkedError(null);
    if (window.hi0Native?.pickFolder) {
      try {
        const picked = await window.hi0Native.pickFolder();
        if (picked) {
          await handleSubmitLinkedFolder(picked);
        }
        return;
      } catch {
        // Fall through to inline input
      }
    }
    setAddingLinkedPath((v) => !v);
  }, [handleSubmitLinkedFolder, linkedBusy]);

  const handleRemoveLinkedFolder = useCallback(
    async (id: string) => {
      setLinkedBusy(true);
      setLinkedError(null);
      const res = await removeLinkedFolder(id);
      setLinkedBusy(false);
      if (!res.ok) {
        setLinkedError(res.error ?? t('settings.storage.unlinkError'));
        return;
      }
      if (res.linkedFolders) {
        setLinkedFolders(res.linkedFolders);
      } else {
        void loadLinkedFolders();
      }
    },
    [loadLinkedFolders, t],
  );

  // Human User Profile (OS Identity)
  const [userProfile, setUserProfile] = useState<HumanUserProfile>(() => ({
    displayName: 'User',
    role: t('settings.user.defaultRole'),
    avatarColor: '#3888f0',
    avatarDataUrl: '',
    bio: '',
    preferences: '',
  }));
  const avatarFileInputRef = useRef<HTMLInputElement | null>(null);
  const profileSaveTimerRef = useRef<number | null>(null);
  const [userSavedNotice, setUserSavedNotice] = useState<string | null>(null);

  const persistUserProfile = useCallback(async (nextProfile: HumanUserProfile) => {
    try {
      const res = await fetch('/api/user/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(nextProfile),
      });
      const data = (await res.json().catch(() => ({ ok: false }))) as {
        ok?: boolean;
        profile?: HumanUserProfile;
      };
      if (res.ok && data.ok && data.profile) {
        setUserProfile(data.profile);
      }
    } catch {
      // Ignore transient network errors
    }
  }, []);

  const scheduleProfileSave = useCallback(
    (nextProfile: HumanUserProfile) => {
      if (profileSaveTimerRef.current !== null) {
        window.clearTimeout(profileSaveTimerRef.current);
      }
      profileSaveTimerRef.current = window.setTimeout(() => {
        profileSaveTimerRef.current = null;
        void persistUserProfile(nextProfile);
      }, 450);
    },
    [persistUserProfile],
  );

  useEffect(() => {
    return () => {
      if (profileSaveTimerRef.current !== null) {
        window.clearTimeout(profileSaveTimerRef.current);
      }
    };
  }, []);

  const handleAvatarFileChange = (ev: ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    ev.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const src = typeof reader.result === 'string' ? reader.result : '';
      if (!src) return;
      const img = new Image();
      img.onload = () => {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const side = Math.min(img.width, img.height);
        const sx = (img.width - side) / 2;
        const sy = (img.height - side) / 2;
        ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
        setUserProfile((p) => {
          const next = { ...p, avatarDataUrl: dataUrl };
          void persistUserProfile(next);
          return next;
        });
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  };

  // Environment Inspector state
  const [envData, setEnvData] = useState<ContainerEnvSnapshot | null>(null);
  const [envLoading, setEnvLoading] = useState(false);
  const [envError, setEnvError] = useState<string | null>(null);
  const [dockerRelayEnabled, setDockerRelayEnabled] = useState<boolean | null>(null);
  const [dockerRelayBusy, setDockerRelayBusy] = useState(false);
  const [pySearch, setPySearch] = useState('');
  const [cliSearch, setCliSearch] = useState('');
  const [servicesSearch, setServicesSearch] = useState('');
  const [appsSearch, setAppsSearch] = useState('');
  const [appSort, setAppSort] = useState<{ key: 'name' | 'kind' | 'size'; dir: 'asc' | 'desc' }>({
    key: 'size',
    dir: 'desc',
  });
  const [storeCatalogByAppId, setStoreCatalogByAppId] = useState<
    Record<
      string,
      {
        installedSizeMB?: number;
        removable?: boolean;
        subtitle?: string;
        url?: string;
        kind?: string;
      }
    >
  >({});
  const [confirmUninstallApp, setConfirmUninstallApp] = useState<GuestAppInfo | null>(null);
  const [uninstallingAppId, setUninstallingAppId] = useState<string | null>(null);
  const [appsNotice, setAppsNotice] = useState<{ tone: 'success' | 'danger'; text: string } | null>(
    null,
  );
  const [pyBusy, setPyBusy] = useState<string | null>(null);
  const [pyNotice, setPyNotice] = useState<string | null>(null);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const reducedMotion = useReducedMotion() ?? false;

  // On-demand Capability Packs state
  const [capPacks, setCapPacks] = useState<CapabilityPackItem[]>([]);
  const [capPresets, setCapPresets] = useState<CapabilityPresetItem[]>([]);
  const [capBusyId, setCapBusyId] = useState<CapabilityPackId | null>(null);
  const [presetBusyId, setPresetBusyId] = useState<string | null>(null);
  const [capNotice, setCapNotice] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);

  // Preferences & Resource Quota state
  const [quotaCpu, setQuotaCpu] = useState(4);
  const [quotaMemGb, setQuotaMemGb] = useState(4);
  const [limits, setLimits] = useState({ maxCpuCores: 8, maxMemoryGb: 16, hostCpuCores: 8, hostMemoryGb: 16 });
  const [restartRequired, setRestartRequired] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);

  const currentRoute = route;
  const activeCategory = categoryOfRoute(currentRoute);
  const isSubpage = currentRoute.includes('/');
  const parentRoute: SettingsRouteId =
    currentRoute === 'general/licenses' ? 'general/about' : (activeCategory as SettingsRouteId);

  const navigate = useCallback((next: SettingsRouteId) => {
    setRoute(next);
  }, []);

  const loadPreferences = useCallback(async () => {
    try {
      const res = await fetch('/api/system/preferences');
      if (!res.ok) return;
      const data = (await res.json()) as PreferencesResponse;
      if (data.ok && data.preferences) {
        setQuotaCpu(data.preferences.resourceQuota.cpuCores);
        setQuotaMemGb(data.preferences.resourceQuota.memoryGb);
        setRestartRequired(Boolean(data.restartRequired));
      }
      if (data.limits) setLimits(data.limits);
    } catch {
      // Ignore while booting
    }
  }, []);

  const loadCapabilities = useCallback(async () => {
    try {
      const data = await fetchCapabilities();
      setCapPacks(data.packs);
      setCapPresets(Array.isArray(data.presets) ? data.presets : []);
      if (data.restartRequired !== undefined) {
        setRestartRequired(Boolean(data.restartRequired));
      }
    } catch {
      // Ignore while booting
    }
  }, []);

  const loadStoreCatalogMeta = useCallback(async () => {
    try {
      const res = await fetch('/api/store/catalog');
      if (!res.ok) return;
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        items?: Array<{
          id: string;
          appId?: string;
          installedSizeMB?: number;
          removable?: boolean;
          subtitle?: string;
          url?: string;
          kind?: string;
        }>;
      } | null;
      if (!data?.ok || !Array.isArray(data.items)) return;
      const map: Record<
        string,
        {
          installedSizeMB?: number;
          removable?: boolean;
          subtitle?: string;
          url?: string;
          kind?: string;
        }
      > = {};
      for (const item of data.items) {
        const key = item.appId || item.id;
        if (!key) continue;
        map[key] = {
          installedSizeMB: item.installedSizeMB,
          removable: item.removable,
          subtitle: item.subtitle,
          url: item.url,
          kind: item.kind,
        };
      }
      setStoreCatalogByAppId(map);
    } catch {
      // Ignore while booting
    }
  }, []);

  const handleUninstallApp = useCallback(
    async (app: GuestAppInfo) => {
      const displayName = formatAppTitle(app, locale);
      setUninstallingAppId(app.id);
      setAppsNotice(null);
      try {
        const endpoint = `/api/store/app?id=${encodeURIComponent(app.id)}`;
        const res = await fetch(endpoint, { method: 'DELETE' });
        const data = (await res.json().catch(() => ({ ok: false }))) as {
          ok?: boolean;
          apps?: GuestAppInfo[];
          error?: string;
        };
        if (!res.ok || !data.ok) {
          setAppsNotice({
            tone: 'danger',
            text: data.error ?? t('settings.apps.uninstallFailed', { name: displayName }),
          });
          return;
        }
        onAppsUpdated?.(Array.isArray(data.apps) ? data.apps : undefined);
        void loadStoreCatalogMeta();
        setAppsNotice({
          tone: 'success',
          text: t('settings.apps.uninstalledNotice', { name: displayName }),
        });
      } catch {
        setAppsNotice({
          tone: 'danger',
          text: t('settings.apps.uninstallFailed', { name: displayName }),
        });
      } finally {
        setUninstallingAppId(null);
      }
    },
    [locale, loadStoreCatalogMeta, onAppsUpdated, t],
  );

  const loadEnvironment = useCallback(async () => {
    setEnvLoading(true);
    setEnvError(null);
    try {
      const [res, dockerRes] = await Promise.all([
        fetch('/api/system/env'),
        demoMode
          ? Promise.resolve(null)
          : fetch('/api/docker-relay/status')
              .then((r) => (r.ok ? r.json() : null))
              .catch(() => null),
        loadCapabilities(),
        loadStoreCatalogMeta(),
      ]);
      if (dockerRes && typeof (dockerRes as { enabled?: unknown }).enabled === 'boolean') {
        setDockerRelayEnabled(Boolean((dockerRes as { enabled?: boolean }).enabled));
      }
      const data = (await res.json().catch(() => ({ ok: false }))) as ContainerEnvSnapshot & {
        error?: string;
      };
      if (!res.ok || data.ok === false) {
        setEnvError(data.error ?? t('settings.env.readError'));
        return;
      }
      setEnvData(data);
    } catch {
      setEnvError(t('settings.env.connectError'));
    } finally {
      setEnvLoading(false);
    }
  }, [demoMode, loadCapabilities, loadStoreCatalogMeta, t]);

  const handleToggleDockerRelay = useCallback(async () => {
    if (dockerRelayBusy || dockerRelayEnabled === null || demoMode) return;
    setDockerRelayBusy(true);
    try {
      const res = await fetch('/api/docker-relay/toggle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !dockerRelayEnabled }),
      });
      const body = (await res.json().catch(() => ({ ok: false }))) as {
        ok?: boolean;
        enabled?: boolean;
      };
      if (body.ok && typeof body.enabled === 'boolean') {
        setDockerRelayEnabled(body.enabled);
      }
    } finally {
      setDockerRelayBusy(false);
    }
  }, [demoMode, dockerRelayBusy, dockerRelayEnabled]);

  const handleInstallPreset = async (preset: CapabilityPresetItem) => {
    setPresetBusyId(preset.id);
    setCapNotice(null);
    try {
      const res = await installCapabilities({ presetId: preset.id });
      setCapPacks(res.packs);
      if (Array.isArray(res.presets)) {
        setCapPresets(res.presets);
      }
      if (res.currentQuota) {
        setQuotaCpu(res.currentQuota.cpuCores);
        setQuotaMemGb(res.currentQuota.memoryGb);
      }
      if (res.restartRequired !== undefined) {
        setRestartRequired(Boolean(res.restartRequired));
      }
      const presetTitle = tDynamic(`settings.preset.${preset.id}.title`, preset.title);
      setCapNotice({
        tone: 'success',
        text: res.restartRequired
          ? t('settings.env.capEnabledRestart', { title: presetTitle })
          : t('settings.env.capEnabled', { title: presetTitle }),
      });
    } catch (err) {
      setCapNotice({
        tone: 'danger',
        text: err instanceof Error ? err.message : t('settings.env.opFailed'),
      });
    } finally {
      setPresetBusyId(null);
    }
  };

  const handleToggleCapability = async (pack: CapabilityPackItem) => {
    setCapBusyId(pack.id);
    setCapNotice(null);
    try {
      const res = pack.installed
        ? await uninstallCapability(pack.id)
        : await installCapabilities({ id: pack.id });
      setCapPacks(res.packs);
      if (res.currentQuota) {
        setQuotaCpu(res.currentQuota.cpuCores);
        setQuotaMemGb(res.currentQuota.memoryGb);
      }
      if (res.restartRequired !== undefined) {
        setRestartRequired(Boolean(res.restartRequired));
      }
      const packTitle = getCapTitle(pack);
      setCapNotice({
        tone: 'success',
        text: pack.installed
          ? t('settings.env.capRemoved', { title: packTitle })
          : res.restartRequired
            ? t('settings.env.capEnabledRestart', { title: packTitle })
            : t('settings.env.capEnabled', { title: packTitle }),
      });
    } catch (err) {
      setCapNotice({
        tone: 'danger',
        text: err instanceof Error ? err.message : t('settings.env.opFailed'),
      });
    } finally {
      setCapBusyId(null);
    }
  };

  const loadUserProfile = useCallback(async () => {
    try {
      const res = await fetch('/api/user/profile');
      if (!res.ok) return;
      const data = (await res.json()) as {
        ok?: boolean;
        profile?: HumanUserProfile;
      };
      if (data.ok && data.profile) {
        setUserProfile(data.profile);
      }
    } catch {
      // Ignore while booting
    }
  }, []);

  useEffect(() => {
    if (!open) {
      setResetConfirmOpen(false);
      setConfirmUninstallApp(null);
      setAppsNotice(null);
      return;
    }
    setUserSavedNotice(null);
    void loadPreferences();
    void loadUserProfile();
  }, [open, loadPreferences, loadUserProfile]);

  useEffect(() => {
    if (!open) return;
    if (activeCategory === 'apps') {
      void loadStoreCatalogMeta();
    }
    if ((activeCategory === 'environment' || activeCategory === 'apps') && !envData && !envLoading && !envError) {
      void loadEnvironment();
    }
  }, [open, activeCategory, envData, envError, envLoading, loadEnvironment, loadStoreCatalogMeta]);

  const savePreferences = async (next: {
    language?: LocaleId;
    cpuCores?: number;
    memoryGb?: number;
  }) => {
    setSavingPrefs(true);
    try {
      const res = await fetch('/api/system/preferences', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          language: next.language ?? locale,
          resourceQuota: {
            cpuCores: next.cpuCores ?? quotaCpu,
            memoryGb: next.memoryGb ?? quotaMemGb,
          },
        }),
      });
      const data = (await res.json().catch(() => ({}))) as PreferencesResponse;
      if (data.ok && data.preferences) {
        setQuotaCpu(data.preferences.resourceQuota.cpuCores);
        setQuotaMemGb(data.preferences.resourceQuota.memoryGb);
        setRestartRequired(Boolean(data.restartRequired));
      }
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleUninstallPython = async (pkgName: string) => {
    setPyBusy(`rm:${pkgName}`);
    setPyNotice(null);
    setEnvError(null);
    try {
      const res = await fetch('/api/system/env/python/uninstall', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ package: pkgName }),
      });
      const data = (await res.json().catch(() => ({ ok: false }))) as {
        ok?: boolean;
        error?: string;
        env?: ContainerEnvSnapshot;
      };
      if (!res.ok || !data.ok) {
        setEnvError(data.error ?? t('settings.env.uninstallFailed', { name: pkgName }));
        return;
      }
      setPyNotice(t('settings.env.removedNotice', { name: pkgName }));
      if (data.env) setEnvData(data.env);
      else void loadEnvironment();
    } finally {
      setPyBusy(null);
    }
  };

  const visibleCategories = useMemo(
    () => (demoMode ? CATEGORIES.filter((c) => c.id !== 'security') : CATEGORIES),
    [demoMode],
  );

  const searchHits = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    return SEARCH_INDEX.filter((item) => !demoMode || item.route !== 'security')
      .map((item) => ({
        route: item.route,
        title: t(item.titleKey),
        subtitle: t(item.subtitleKey),
        keywords: t(item.keywordsKey),
      }))
      .filter(
        (item) =>
          item.title.toLowerCase().includes(q) ||
          item.subtitle.toLowerCase().includes(q) ||
          item.keywords.toLowerCase().includes(q),
      );
  }, [demoMode, search, t]);

  const effectiveThemePref: ThemePreference = themePreference ?? theme;
  const applyThemePref = (next: ThemePreference) => {
    if (onThemePreferenceChange) {
      onThemePreferenceChange(next);
    } else if (next === 'light' || next === 'dark') {
      onThemeChange(next);
    }
  };

  const pyPackages = envData?.python?.packages ?? [];
  const filteredPyPackages = useMemo(() => {
    const q = pySearch.trim().toLowerCase();
    if (!q) return pyPackages;
    return pyPackages.filter(
      (p) => p.name.toLowerCase().includes(q) || (p.summary ?? '').toLowerCase().includes(q),
    );
  }, [pyPackages, pySearch]);

  const installedCliTools = useMemo(
    () => (envData?.cliTools ?? []).filter((tool) => tool.installed),
    [envData?.cliTools],
  );
  const installedCliCount = installedCliTools.length;
  const filteredCliTools = useMemo(() => {
    const q = cliSearch.trim().toLowerCase();
    if (!q) return installedCliTools;
    return installedCliTools.filter(
      (tool) =>
        tool.name.toLowerCase().includes(q) || (tool.version ?? '').toLowerCase().includes(q),
    );
  }, [installedCliTools, cliSearch]);

  const activeServices = envData?.services ?? [];
  const filteredServices = useMemo(() => {
    const q = servicesSearch.trim().toLowerCase();
    if (!q) return activeServices;
    return activeServices.filter(
      (svc) =>
        svc.port.toLowerCase().includes(q) ||
        svc.address.toLowerCase().includes(q) ||
        (svc.process ?? '').toLowerCase().includes(q),
    );
  }, [activeServices, servicesSearch]);

  const installedGuiApps = useMemo(() => {
    const gui = apps.filter((a) => a.installed && a.kind !== 'cli');
    const hasEog = gui.some((a) => a.id === 'eog');
    // Both eog & papers are handled by native Hi0 Preview; avoid showing duplicate "Preview" rows
    return hasEog ? gui.filter((a) => a.id !== 'papers') : gui;
  }, [apps]);
  const enrichedGuiApps = useMemo(() => {
    return installedGuiApps.map((app) => {
      const catMeta = storeCatalogByAppId[app.id];
      const title = formatAppTitle(app, locale);
      const category = resolveUnifiedAppCategory(app);
      const categoryLabel = getLocalizedCategoryLabel(category, locale);
      const isSystemApp = Boolean(app.preinstalled) || app.kind === 'builtin';
      const kindLabel = isSystemApp
        ? t('settings.apps.kindBuiltin')
        : t('settings.apps.kindDesktop');
      const sizeMB =
        typeof app.installedSizeMB === 'number' && app.installedSizeMB > 0
          ? app.installedSizeMB
          : typeof catMeta?.installedSizeMB === 'number' && catMeta.installedSizeMB > 0
            ? catMeta.installedSizeMB
            : 0;
      const removable =
        !isSystemApp &&
        (Boolean(catMeta?.removable) || app.kind !== 'builtin');
      const subtitle = app.description || catMeta?.subtitle || app.url || app.id;
      return {
        app,
        title,
        subtitle,
        kindLabel,
        categoryLabel,
        sizeMB,
        removable,
      };
    });
  }, [installedGuiApps, storeCatalogByAppId, locale, t]);

  const totalAppsSizeMB = useMemo(
    () => enrichedGuiApps.reduce((acc, item) => acc + item.sizeMB, 0),
    [enrichedGuiApps],
  );

  const filteredGuiApps = useMemo(() => {
    const q = appsSearch.trim().toLowerCase();
    const list = q
      ? enrichedGuiApps.filter(
          (item) =>
            item.title.toLowerCase().includes(q) ||
            item.app.id.toLowerCase().includes(q) ||
            item.kindLabel.toLowerCase().includes(q) ||
            item.categoryLabel.toLowerCase().includes(q) ||
            item.subtitle.toLowerCase().includes(q),
        )
      : [...enrichedGuiApps];

    list.sort((a, b) => {
      const mult = appSort.dir === 'asc' ? 1 : -1;
      if (appSort.key === 'size') {
        if (a.sizeMB !== b.sizeMB) return (a.sizeMB - b.sizeMB) * mult;
        return a.title.localeCompare(b.title);
      }
      if (appSort.key === 'kind') {
        const cmp = a.kindLabel.localeCompare(b.kindLabel);
        if (cmp !== 0) return cmp * mult;
        return a.title.localeCompare(b.title);
      }
      return a.title.localeCompare(b.title) * mult;
    });
    return list;
  }, [enrichedGuiApps, appsSearch, appSort]);

  const toggleAppSort = (key: 'name' | 'kind' | 'size') => {
    setAppSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' }
        : { key, dir: key === 'size' ? 'desc' : 'asc' },
    );
  };

  const liveRes = resources ?? envData?.resources ?? null;
  const memUsedMb = liveRes ? Math.max(0, liveRes.memoryTotalMb - liveRes.memoryAvailableMb) : 0;
  const memRatio = liveRes && liveRes.memoryTotalMb > 0 ? Math.min(100, Math.round((memUsedMb / liveRes.memoryTotalMb) * 100)) : 0;
  const diskUsedGb = liveRes ? Math.max(0, Number((liveRes.diskTotalGb - liveRes.diskFreeGb).toFixed(1))) : 0;
  const diskRatio = liveRes && liveRes.diskTotalGb > 0 ? Math.min(100, Math.round((diskUsedGb / liveRes.diskTotalGb) * 100)) : 0;

  const cpuOptions = useMemo(() => {
    const opts = [2, 4, 6, 8, 12, 16].filter((n) => n <= limits.maxCpuCores);
    if (!opts.includes(quotaCpu) && quotaCpu <= limits.maxCpuCores) opts.push(quotaCpu);
    return opts.sort((a, b) => a - b);
  }, [limits.maxCpuCores, quotaCpu]);

  const memOptions = useMemo(() => {
    const opts = [2, 4, 8, 16, 24, 32].filter((n) => n <= limits.maxMemoryGb);
    if (!opts.includes(quotaMemGb) && quotaMemGb <= limits.maxMemoryGb) opts.push(quotaMemGb);
    return opts.sort((a, b) => a - b);
  }, [limits.maxMemoryGb, quotaMemGb]);

  useEffect(() => {
    if (!open) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onOpenChange(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onOpenChange]);

  const activeLangLabel =
    locales.find((l) => l.id === locale)?.autonym ?? locales[0]?.autonym ?? '';

  if (!open) return null;

  return (
    <div
      className="hi0-macset-backdrop"
      onMouseDown={(ev) => {
        if (ev.target === ev.currentTarget) onOpenChange(false);
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('settings.dialogAria')}
        className="hi0-macset-shell arc-ui"
      >
        <div className="hi0-macset">
          {/* Left macOS Sidebar */}
          <aside className="hi0-macset__sidebar" aria-label={t('settings.sidebarAria')}>
            <div className="hi0-macset__search-wrap">
              <Search size={13} className="hi0-macset__search-icon" aria-hidden="true" />
              <input
                type="text"
                className="hi0-macset__search"
                placeholder={t('settings.searchPlaceholder')}
                aria-label={t('settings.searchAria')}
                value={search}
                onChange={(ev) => setSearch(ev.target.value)}
              />
              {search ? (
                <button
                  type="button"
                  className="hi0-macset__search-clear"
                  aria-label={t('settings.clearSearchAria')}
                  onClick={() => setSearch('')}
                >
                  <X size={11} aria-hidden="true" />
                </button>
              ) : null}
            </div>

            {search.trim() ? (
              <nav className="hi0-macset__nav" aria-label={t('settings.searchResultsAria')}>
                {searchHits.length > 0 ? (
                  searchHits.map((hit) => (
                    <button
                      key={hit.route}
                      type="button"
                      className="hi0-macset__nav-item"
                      data-active={currentRoute === hit.route}
                      onClick={() => {
                        navigate(hit.route);
                        setSearch('');
                      }}
                    >
                      <span className="hi0-macset__row-text">
                        <span className="hi0-macset__row-title">{hit.title}</span>
                        <span className="hi0-macset__row-sub">{hit.subtitle}</span>
                      </span>
                    </button>
                  ))
                ) : (
                  <div className="hi0-macset__empty">{t('settings.noSearchResults')}</div>
                )}
              </nav>
            ) : (
              <>
                <button
                  type="button"
                  className="hi0-macset__identity hi0-macset__identity--btn"
                  data-active={activeCategory === 'user'}
                  aria-current={activeCategory === 'user' ? 'page' : undefined}
                  onClick={() => navigate('user')}
                >
                  <div
                    className="hi0-macset__avatar"
                    style={
                      userProfile.avatarDataUrl
                        ? undefined
                        : { background: userProfile.avatarColor }
                    }
                    aria-hidden="true"
                  >
                    {userProfile.avatarDataUrl ? (
                      <img
                        src={userProfile.avatarDataUrl}
                        alt=""
                        className="hi0-macset__avatar-img"
                      />
                    ) : (
                      (userProfile.displayName.trim().slice(0, 1) || 'U').toUpperCase()
                    )}
                  </div>
                  <div className="hi0-macset__ident-text">
                    <span className="hi0-macset__ident-name">{userProfile.displayName}</span>
                  </div>
                </button>

                <nav className="hi0-macset__nav" aria-label={t('settings.categoriesAria')}>
                  {visibleCategories.map((cat) => {
                    const selected = activeCategory === cat.id;
                    const showUpdateBadge =
                      cat.id === 'general' &&
                      !demoMode &&
                      Boolean(updateInfo?.ok && updateInfo.updateAvailable && updateInfo.latestVersion);
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        className="hi0-macset__nav-item"
                        data-active={selected}
                        aria-current={selected ? 'page' : undefined}
                        onClick={() => navigate(cat.id as SettingsRouteId)}
                      >
                        <span className={`hi0-macset__cat-icon hi0-macset__cat-icon--${cat.tint}`}>
                          {cat.icon}
                        </span>
                        <span>{t(cat.labelKey)}</span>
                        {showUpdateBadge ? (
                          <span className="hi0-macset__nav-badge hi0-macset__nav-badge--alert" aria-hidden="true">
                            1
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </nav>
              </>
            )}
          </aside>

          {/* Right Content Pane — Clean title on top-level pages, breadcrumb back only on subpages */}
          <div className="hi0-macset__main">
            <header className="hi0-macset__topbar">
              {isSubpage ? (
                <button
                  type="button"
                  className="hi0-macset__back-crumb"
                  onClick={() => navigate(parentRoute)}
                >
                  <ChevronLeft size={15} aria-hidden="true" />
                  <span>{t(ROUTE_TITLE_KEYS[parentRoute])}</span>
                </button>
              ) : null}
              <h2 className="hi0-macset__title">{t(ROUTE_TITLE_KEYS[currentRoute])}</h2>
              <button
                type="button"
                className="hi0-macset__close"
                aria-label={t('settings.closeAria')}
                onClick={() => onOpenChange(false)}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </header>

            <div className="hi0-macset__scroll">
              <div className="hi0-macset__stack">
                {/* ==================== User (Identity & Memory) ==================== */}
                {currentRoute === 'user' ? (
                  <>
                    {userSavedNotice ? (
                      <div className="hi0-macset__notice">{userSavedNotice}</div>
                    ) : null}

                    <input
                      ref={avatarFileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      style={{ display: 'none' }}
                      onChange={handleAvatarFileChange}
                    />

                    <div className="hi0-macset__user-hero">
                      <button
                        type="button"
                        className="hi0-macset__user-hero-avatar"
                        style={
                          userProfile.avatarDataUrl
                            ? undefined
                            : { background: userProfile.avatarColor }
                        }
                        aria-label={locale.startsWith('zh') ? '更换头像' : 'Change avatar'}
                        onClick={() => avatarFileInputRef.current?.click()}
                      >
                        {userProfile.avatarDataUrl ? (
                          <img
                            src={userProfile.avatarDataUrl}
                            alt=""
                            className="hi0-macset__avatar-img"
                          />
                        ) : (
                          <span>
                            {(userProfile.displayName.trim().slice(0, 1) || 'U').toUpperCase()}
                          </span>
                        )}
                        <span className="hi0-macset__user-hero-badge" aria-hidden="true">
                          <Camera size={13} strokeWidth={2.1} />
                        </span>
                      </button>
                      <div className="hi0-macset__user-hero-name">
                        {userProfile.displayName.trim() || 'User'}
                      </div>
                    </div>

                    <div className="hi0-macset__group">
                      <div className="hi0-macset__row">
                        <span className="hi0-macset__row-title">
                          {locale.startsWith('zh') ? '头像' : 'Avatar'}
                        </span>
                        <div className="hi0-macset__user-avatar-controls">
                          <div
                            className="hi0-macset__swatches"
                            role="radiogroup"
                            aria-label={t('settings.user.avatarColor')}
                          >
                            {USER_AVATAR_SWATCHES.map((hex) => (
                              <button
                                key={hex}
                                type="button"
                                className="hi0-macset__swatch"
                                data-selected={
                                  !userProfile.avatarDataUrl && userProfile.avatarColor === hex
                                }
                                style={{ backgroundColor: hex }}
                                aria-label={hex}
                                onClick={() =>
                                  setUserProfile((p) => {
                                    const next = {
                                      ...p,
                                      avatarColor: hex,
                                      avatarDataUrl: '',
                                    };
                                    void persistUserProfile(next);
                                    return next;
                                  })
                                }
                              />
                            ))}
                          </div>
                          <ArcButton
                            size="sm"
                            variant="secondary"
                            onClick={() => avatarFileInputRef.current?.click()}
                          >
                            {locale.startsWith('zh') ? '选择图片' : 'Choose Photo'}
                          </ArcButton>
                        </div>
                      </div>

                      <div className="hi0-macset__row">
                        <label className="hi0-macset__row-title" htmlFor="hi0-user-name">
                          {t('settings.user.displayName')}
                        </label>
                        <input
                          id="hi0-user-name"
                          type="text"
                          className="hi0-macset__inline-input hi0-macset__inline-input--sm"
                          value={userProfile.displayName}
                          onChange={(ev) => {
                            const nextName = ev.target.value;
                            setUserProfile((p) => {
                              const next = { ...p, displayName: nextName };
                              scheduleProfileSave(next);
                              return next;
                            });
                          }}
                          onBlur={() => {
                            if (profileSaveTimerRef.current !== null) {
                              window.clearTimeout(profileSaveTimerRef.current);
                              profileSaveTimerRef.current = null;
                            }
                            void persistUserProfile(userProfile);
                          }}
                          onKeyDown={(ev) => {
                            if (ev.key === 'Enter') {
                              ev.currentTarget.blur();
                            }
                          }}
                          placeholder={t('settings.user.displayNamePlaceholder')}
                        />
                      </div>
                    </div>
                  </>
                ) : null}

                {/* ==================== General ==================== */}
                {currentRoute === 'general' ? (
                  <>
                    <div className="hi0-macset__group">
                      <button
                        type="button"
                        className="hi0-macset__row hi0-macset__row--drill"
                        onClick={() => navigate('general/about')}
                      >
                        <span className="hi0-macset__row-left">
                          <span className="hi0-macset__cat-icon hi0-macset__cat-icon--gray">
                            <Info size={13} aria-hidden="true" />
                          </span>
                          <span className="hi0-macset__row-title">
                            {t('settings.general.about')}
                          </span>
                        </span>
                        <span className="hi0-macset__row-right">
                          <span>Hi0</span>
                          <ChevronRight size={14} aria-hidden="true" />
                        </span>
                      </button>

                      {!demoMode ? (() => {
                        const isZh = locale === 'zh-Hans' || locale === 'zh-Hant';
                        const canSelf = Boolean(updateInfo?.canSelfUpdate || hubSelfUpdate);
                        const upPhase = inAppUpdater?.phase ?? 'idle';
                        const upBusy =
                          upPhase === 'downloading' ||
                          upPhase === 'verifying' ||
                          upPhase === 'applying';
                        const upSpeed = inAppUpdater ? formatUpdateSpeed(inAppUpdater.speedBps) : '';
                        const statusText = checkingUpdate
                          ? isZh
                            ? '检查中…'
                            : 'Checking…'
                          : upPhase === 'downloading'
                            ? isZh
                              ? `下载中 ${inAppUpdater?.percent ?? 0}%${upSpeed ? ` · ${upSpeed}` : ''}`
                              : `Downloading ${inAppUpdater?.percent ?? 0}%${upSpeed ? ` · ${upSpeed}` : ''}`
                            : upPhase === 'verifying'
                              ? isZh
                                ? '正在校验 Apple 签名…'
                                : 'Verifying Apple signature…'
                              : upPhase === 'ready_to_restart'
                                ? isZh
                                  ? `v${inAppUpdater?.targetVersion ?? updateInfo?.latestVersion ?? ''} 已就绪`
                                  : `v${inAppUpdater?.targetVersion ?? updateInfo?.latestVersion ?? ''} ready`
                                : upPhase === 'applying'
                                  ? isZh
                                    ? '正在重启安装…'
                                    : 'Restarting…'
                                  : upPhase === 'error'
                                    ? isZh
                                      ? '更新失败，请重试'
                                      : 'Update failed'
                                    : updateInfo?.updateAvailable && updateInfo.latestVersion
                                      ? isZh
                                        ? `新版本 v${updateInfo.latestVersion}`
                                        : `v${updateInfo.latestVersion} available`
                                      : updateInfo?.ok
                                        ? isZh
                                          ? `已是最新 v${updateInfo.currentVersion}`
                                          : `Up to date · v${updateInfo.currentVersion}`
                                        : `v${updateInfo?.currentVersion ?? '0.1.8'}`;
                        const hasAvail = Boolean(updateInfo?.updateAvailable && updateInfo.latestVersion);
                        return (
                          <div className="hi0-macset__row hi0-macset__row--update">
                            <div className="hi0-macset__update-main">
                              <span className="hi0-macset__row-left">
                                <span className="hi0-macset__cat-icon hi0-macset__cat-icon--blue">
                                  <RefreshCw size={13} aria-hidden="true" />
                                </span>
                                <span className="hi0-macset__row-title">
                                  {isZh ? '软件更新' : 'Software Update'}
                                </span>
                                {hasAvail ? (
                                  <span className="hi0-macset__nav-badge hi0-macset__nav-badge--alert" style={{ marginLeft: 4 }} aria-hidden="true">
                                    1
                                  </span>
                                ) : null}
                              </span>
                              <span className="hi0-macset__row-right" style={{ gap: 10 }}>
                                <span className="hi0-macset__mono" style={{ fontSize: 12 }}>
                                  {statusText}
                                </span>
                                {canSelf && upPhase === 'ready_to_restart' ? (
                                  <ArcButton
                                    size="sm"
                                    variant="primary"
                                    onClick={() => void applyInAppUpdate()}
                                  >
                                    {isZh ? '重启并更新' : 'Restart to Update'}
                                  </ArcButton>
                                ) : hasAvail && updateInfo ? (
                                  canSelf ? (
                                    <button
                                      type="button"
                                      className="hi0-update-progress-btn"
                                      data-busy={upBusy}
                                      disabled={upBusy}
                                      onClick={() => void startInAppUpdate(updateInfo)}
                                    >
                                      {upBusy ? (
                                        <motion.span
                                          className="hi0-update-progress-btn__fill"
                                          initial={false}
                                          animate={{
                                            scaleX:
                                              upPhase === 'downloading'
                                                ? Math.max(0.06, Math.min(1, (inAppUpdater?.percent ?? 0) / 100))
                                                : 1,
                                          }}
                                          transition={
                                            reducedMotion
                                              ? { duration: 0.08 }
                                              : { type: 'spring', stiffness: 240, damping: 28 }
                                          }
                                          aria-hidden="true"
                                        />
                                      ) : null}
                                      <span className={upBusy ? 'hi0-update-progress-btn__label hi0-shimmer-text' : 'hi0-update-progress-btn__label'}>
                                        {upPhase === 'downloading' ? (
                                          <>
                                            {isZh ? '更新中 ' : 'Updating '}
                                            <RollingNumber value={`${inAppUpdater?.percent ?? 0}%`} />
                                          </>
                                        ) : upBusy ? (
                                          isZh ? '校验中…' : 'Verifying…'
                                        ) : isZh ? (
                                          '立即更新'
                                        ) : (
                                          'Update Now'
                                        )}
                                      </span>
                                    </button>
                                  ) : (
                                    <ArcButton
                                      size="sm"
                                      variant="primary"
                                      onClick={() =>
                                        void openUpdateExternalUrl(updateInfo.downloadUrl || updateInfo.releaseUrl)
                                      }
                                    >
                                      {isZh ? '下载更新' : 'Download'}
                                    </ArcButton>
                                  )
                                ) : (
                                  <ArcButton
                                    size="sm"
                                    variant="secondary"
                                    disabled={checkingUpdate}
                                    onClick={() => void handleCheckUpdate(true)}
                                  >
                                    {isZh ? '检查更新' : 'Check'}
                                  </ArcButton>
                                )}
                              </span>
                            </div>
                            {hasAvail && updateInfo?.notes ? (
                              <div className="hi0-macset__update-notes">{updateInfo.notes}</div>
                            ) : null}
                          </div>
                        );
                      })() : null}

                      <button
                        type="button"
                        className="hi0-macset__row hi0-macset__row--drill"
                        onClick={() => navigate('general/language')}
                      >
                        <span className="hi0-macset__row-left">
                          <span className="hi0-macset__cat-icon hi0-macset__cat-icon--blue">
                            <Globe size={13} aria-hidden="true" />
                          </span>
                          <span className="hi0-macset__row-title">
                            {t('settings.general.language')}
                          </span>
                        </span>
                        <span className="hi0-macset__row-right">
                          <span lang={locale}>{activeLangLabel}</span>
                          <ChevronRight size={14} aria-hidden="true" />
                        </span>
                      </button>

                      <button
                        type="button"
                        className="hi0-macset__row hi0-macset__row--drill"
                        onClick={() => navigate('general/storage')}
                      >
                        <span className="hi0-macset__row-left">
                          <span className="hi0-macset__cat-icon hi0-macset__cat-icon--indigo">
                            <HardDrive size={13} aria-hidden="true" />
                          </span>
                          <span className="hi0-macset__row-title">
                            {t('settings.general.storage')}
                          </span>
                        </span>
                        <span className="hi0-macset__row-right">
                          <span className="hi0-macset__mono">
                            {workspaceDir.split('/').slice(-2).join('/')}
                          </span>
                          <ChevronRight size={14} aria-hidden="true" />
                        </span>
                      </button>
                    </div>

                    {!demoMode ? (
                      <div className="hi0-macset__group">
                        {onOpenOnboarding ? (
                          <button
                            type="button"
                            className="hi0-macset__row hi0-macset__row--drill"
                            onClick={onOpenOnboarding}
                          >
                            <span className="hi0-macset__row-title">
                              {t('settings.general.rerunOnboarding')}
                            </span>
                            <span className="hi0-macset__row-right">
                              <ChevronRight size={14} aria-hidden="true" />
                            </span>
                          </button>
                        ) : null}

                        <div className="hi0-macset__row">
                          <span className="hi0-macset__row-title">
                            {t('settings.general.resetContainer')}
                          </span>
                          <ArcButton
                            size="sm"
                            variant="danger"
                            disabled={resetting}
                            onClick={() => setResetConfirmOpen((prev) => !prev)}
                          >
                            <RotateCcw size={13} aria-hidden="true" />
                            <span>
                              {resetting
                                ? t('settings.general.resetting')
                                : t('settings.general.resetButton')}
                            </span>
                          </ArcButton>
                        </div>

                        {/* In-place expanding confirmation card (no jarring modal backdrop) */}
                        <AnimatePresence initial={false}>
                          {resetConfirmOpen ? (
                            <motion.div
                              key="inline-reset-confirm"
                              className="hi0-macset__inline-confirm-wrap"
                              role="alertdialog"
                              aria-labelledby="hi0-reset-confirm-title"
                              aria-describedby="hi0-reset-confirm-desc"
                              initial={reducedMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
                              animate={reducedMotion ? { opacity: 1 } : { height: 'auto', opacity: 1 }}
                              exit={reducedMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
                              transition={
                                reducedMotion
                                  ? { duration: 0.1 }
                                  : {
                                      height: { type: 'spring', stiffness: 380, damping: 34, mass: 0.8 },
                                      opacity: { duration: 0.16, ease: [0.16, 1, 0.3, 1] },
                                    }
                              }
                            >
                              <div className="hi0-macset__inline-confirm">
                                <div className="hi0-macset__inline-confirm-head">
                                  <span className="hi0-macset__inline-confirm-ico" aria-hidden="true">
                                    <AlertTriangle size={15} />
                                  </span>
                                  <div className="hi0-macset__inline-confirm-copy">
                                    <strong id="hi0-reset-confirm-title" className="hi0-macset__inline-confirm-title">
                                      {t('settings.general.resetConfirmTitle')}
                                    </strong>
                                    <p id="hi0-reset-confirm-desc" className="hi0-macset__inline-confirm-desc">
                                      {t('settings.general.resetConfirmWarning')}
                                    </p>
                                  </div>
                                </div>
                                <div className="hi0-macset__inline-confirm-actions">
                                  <ArcButton
                                    size="sm"
                                    variant="secondary"
                                    disabled={resetting}
                                    onClick={() => setResetConfirmOpen(false)}
                                  >
                                    {t('common.cancel')}
                                  </ArcButton>
                                  <ArcButton
                                    size="sm"
                                    variant="danger"
                                    loading={resetting}
                                    onClick={() => {
                                      setResetConfirmOpen(false);
                                      onResetVm();
                                    }}
                                  >
                                    <RotateCcw size={13} aria-hidden="true" />
                                    <span>{t('settings.general.resetConfirmAction')}</span>
                                  </ArcButton>
                                </div>
                              </div>
                            </motion.div>
                          ) : null}
                        </AnimatePresence>
                      </div>
                    ) : null}
                  </>
                ) : null}

                {/* General -> About */}
                {currentRoute === 'general/about' ? (
                  <>
                    <div className="hi0-macset__about-hero">
                      <Hi0Wordmark style={{ height: 34, width: 'auto' }} />
                      <div className="hi0-macset__about-name">Hi0</div>
                      <div className="hi0-macset__about-ver">
                        <span className="hi0-macset__mono">v{HI0_OS_VERSION}</span>
                        <ArcBadge size="sm" tone="info">
                          {t('settings.about.betaTag')}
                        </ArcBadge>
                      </div>
                    </div>
                    <div className="hi0-macset__group">
                      <button
                        type="button"
                        className="hi0-macset__row hi0-macset__row--drill"
                        onClick={() => navigate('general/licenses')}
                      >
                        <span className="hi0-macset__row-title">
                          {t('settings.about.openSourceLicenses')}
                        </span>
                        <span className="hi0-macset__row-right">
                          <ChevronRight size={14} aria-hidden="true" />
                        </span>
                      </button>
                    </div>
                  </>
                ) : null}

                {/* General -> About -> Open Source Licenses */}
                {currentRoute === 'general/licenses' ? (
                  <div className="hi0-macset__group hi0-macset__notice-card">
                    <pre className="hi0-macset__notice-pre">{thirdPartyNoticesRaw}</pre>
                  </div>
                ) : null}

                {/* General -> Language */}
                {currentRoute === 'general/language' ? (
                  <div className="hi0-macset__group">
                    {locales.map((opt) => {
                      const active = locale === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          className="hi0-macset__row hi0-macset__row--drill"
                          disabled={savingPrefs}
                          onClick={() => {
                            void (async () => {
                              await setLocale(opt.id, { persist: false });
                              await savePreferences({ language: opt.id });
                            })();
                          }}
                        >
                          <span className="hi0-macset__row-text">
                            <span className="hi0-macset__row-title" lang={opt.id}>
                              {opt.autonym}
                            </span>
                          </span>
                          <span className="hi0-macset__row-right">
                            {active ? (
                              <Check size={15} color="var(--hi0-accent)" aria-hidden="true" />
                            ) : null}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : null}

                {/* General -> Storage */}
                {currentRoute === 'general/storage' ? (
                  <>
                    <div className="hi0-macset__group">
                      <div className="hi0-macset__row">
                        <span className="hi0-macset__row-text">
                          <span className="hi0-macset__row-title">
                            {t('settings.storage.hostMountPath')}
                          </span>
                          <span className="hi0-macset__row-sub hi0-macset__mono">
                            {workspaceDir}
                          </span>
                        </span>
                      </div>
                      {!demoMode ? (
                        <>
                          <div className="hi0-macset__row">
                            <span className="hi0-macset__row-title">
                              {t('settings.storage.viewInFinder')}
                            </span>
                            <ArcButton size="sm" variant="secondary" onClick={onOpenSpaceFinder}>
                              <FolderOpen size={13} aria-hidden="true" />
                              <span>{t('settings.storage.openFinder')}</span>
                            </ArcButton>
                          </div>
                          <div className="hi0-macset__row">
                            <span className="hi0-macset__row-title">
                              {t('settings.storage.changeSpaceDir')}
                            </span>
                            <ArcButton
                              size="sm"
                              variant="secondary"
                              disabled={changingSpaceDir}
                              onClick={onChangeSpaceDir}
                            >
                              {changingSpaceDir
                                ? t('settings.storage.switching')
                                : t('settings.storage.chooseFolder')}
                            </ArcButton>
                          </div>
                        </>
                      ) : null}
                    </div>

                    {editingSpaceDir ? (
                      <form
                        className="hi0-macset__group"
                        onSubmit={(ev) => {
                          ev.preventDefault();
                          onSubmitSpaceDir(spaceDirDraft);
                        }}
                      >
                        <div className="hi0-macset__row">
                          <input
                            type="text"
                            className="hi0-macset__inline-input"
                            aria-label={t('settings.storage.changeSpaceDir')}
                            value={spaceDirDraft}
                            onChange={(ev) => onSpaceDirDraftChange(ev.target.value)}
                            placeholder="/path/to/workspace"
                            autoFocus
                          />
                          <button
                            type="submit"
                            className="hi0-macset__pill-btn hi0-macset__pill-btn--primary"
                            disabled={changingSpaceDir || !spaceDirDraft.trim()}
                          >
                            {t('common.confirm')}
                          </button>
                          <button
                            type="button"
                            className="hi0-macset__pill-btn"
                            onClick={onCancelEditSpaceDir}
                          >
                            {t('common.cancel')}
                          </button>
                        </div>
                      </form>
                    ) : null}

                    {spaceDirError ? <ArcAlert tone="danger" title={spaceDirError} /> : null}

                    <div className="hi0-macset__section-label">
                      {t('settings.storage.linkedSection')}
                    </div>
                    <div className="hi0-macset__group">
                      {linkedFolders.length === 0 ? (
                        <div className="hi0-macset__row">
                          <span className="hi0-macset__row-text">
                            <span className="hi0-macset__row-title">
                              {t('settings.storage.noLinkedFolders')}
                            </span>
                            <span className="hi0-macset__row-sub">
                              {t('settings.storage.noLinkedFoldersDesc')}
                            </span>
                          </span>
                        </div>
                      ) : (
                        linkedFolders.map((folder) => (
                          <div key={folder.id} className="hi0-macset__row">
                            <span className="hi0-macset__row-text">
                              <span
                                className="hi0-macset__row-title"
                                style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                              >
                                <Link2 size={13} aria-hidden="true" />
                                <span>{folder.name}</span>
                              </span>
                              <span className="hi0-macset__row-sub hi0-macset__mono">
                                {folder.hostPath} → /projects/{folder.mountName}
                              </span>
                            </span>
                            <ArcButton
                              size="sm"
                              variant="secondary"
                              disabled={linkedBusy}
                              onClick={() => void handleRemoveLinkedFolder(folder.id)}
                            >
                              {t('settings.storage.unlink')}
                            </ArcButton>
                          </div>
                        ))
                      )}
                      {!demoMode ? (
                        <div className="hi0-macset__row">
                          <span className="hi0-macset__row-title">
                            {t('settings.storage.shareHostFolder')}
                          </span>
                          <ArcButton
                            size="sm"
                            variant="secondary"
                            disabled={linkedBusy}
                            onClick={() => void handlePickLinkedFolder()}
                          >
                            <Plus size={13} aria-hidden="true" />
                            <span>
                              {linkedBusy
                                ? t('settings.storage.reloadingSpace')
                                : t('settings.storage.chooseFolder')}
                            </span>
                          </ArcButton>
                        </div>
                      ) : null}
                    </div>

                    {addingLinkedPath ? (
                      <form
                        className="hi0-macset__group"
                        onSubmit={(ev) => {
                          ev.preventDefault();
                          void handleSubmitLinkedFolder(linkedPathDraft);
                        }}
                      >
                        <div className="hi0-macset__row">
                          <input
                            type="text"
                            className="hi0-macset__inline-input"
                            aria-label={t('settings.storage.shareHostFolder')}
                            value={linkedPathDraft}
                            onChange={(ev) => setLinkedPathDraft(ev.target.value)}
                            placeholder="~/Projects/wgcna"
                            autoFocus
                          />
                          <button
                            type="submit"
                            className="hi0-macset__pill-btn hi0-macset__pill-btn--primary"
                            disabled={linkedBusy || !linkedPathDraft.trim()}
                          >
                            {t('settings.storage.shareButton')}
                          </button>
                          <button
                            type="button"
                            className="hi0-macset__pill-btn"
                            onClick={() => setAddingLinkedPath(false)}
                          >
                            {t('common.cancel')}
                          </button>
                        </div>
                      </form>
                    ) : null}

                    {linkedError ? <ArcAlert tone="danger" title={linkedError} /> : null}
                  </>
                ) : null}

                {/* ==================== Appearance ==================== */}
                {currentRoute === 'appearance' ? (
                  <>
                    <div>
                      <div className="hi0-macset__section-label">
                        {t('settings.appearance.mode')}
                      </div>
                      <div className="hi0-macset__group">
                        <div
                          className="hi0-macset__theme-grid"
                          role="radiogroup"
                          aria-label={t('settings.appearance.mode')}
                        >
                          {(
                            [
                              {
                                value: 'light' as const,
                                label: t('settings.appearance.light'),
                                icon: <Sun size={14} aria-hidden="true" />,
                              },
                              {
                                value: 'dark' as const,
                                label: t('settings.appearance.dark'),
                                icon: <Moon size={14} aria-hidden="true" />,
                              },
                              {
                                value: 'system' as const,
                                label: t('settings.appearance.auto'),
                                icon: <SunMoon size={14} aria-hidden="true" />,
                              },
                            ] as const
                          ).map((opt) => {
                            const selected = effectiveThemePref === opt.value;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                role="radio"
                                aria-checked={selected}
                                className="hi0-macset__theme-card"
                                data-selected={selected}
                                onClick={() => applyThemePref(opt.value)}
                              >
                                <span
                                  className={`hi0-macset__theme-preview hi0-macset__theme-preview--${opt.value}`}
                                  aria-hidden="true"
                                >
                                  <span className="hi0-macset__theme-win">
                                    <span className="hi0-macset__theme-dots" />
                                    <span className="hi0-macset__theme-lines" />
                                  </span>
                                  <span className="hi0-macset__theme-glyph">{opt.icon}</span>
                                </span>
                                <span className="hi0-macset__theme-label">
                                  <span>{opt.label}</span>
                                  {selected ? (
                                    <span className="hi0-macset__theme-check" aria-hidden="true">
                                      <Check size={10} strokeWidth={2.6} />
                                    </span>
                                  ) : null}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    <WallpaperSettingsSection
                      active={open && currentRoute === 'appearance'}
                      customWallpaperUrl={customWallpaperUrl}
                      uploadingWallpaper={uploadingWallpaper}
                      onUploadWallpaper={onUploadWallpaper}
                      onRemoveCustomWallpaper={onRemoveCustomWallpaper}
                    />
                  </>
                ) : null}

                {/* ==================== Environment & Packages ==================== */}
                {currentRoute === 'environment' ? (
                  <>
                    <div className="hi0-macset__toolbar">
                      <ArcButton
                        size="sm"
                        variant="secondary"
                        loading={envLoading}
                        onClick={() => void loadEnvironment()}
                      >
                        <RefreshCw size={12} aria-hidden="true" />
                        <span>{t('common.refresh')}</span>
                      </ArcButton>
                    </div>

                    {envError ? <ArcAlert tone="danger" title={envError} /> : null}
                    {capNotice ? (
                      <ArcAlert
                        tone={capNotice.tone === 'danger' ? 'danger' : 'success'}
                        title={capNotice.text}
                      />
                    ) : null}

                    <div className="hi0-macset__group">
                      <button
                        type="button"
                        className="hi0-macset__row hi0-macset__row--drill"
                        onClick={() => navigate('environment/python')}
                      >
                        <span className="hi0-macset__row-left">
                          <span className="hi0-macset__cat-icon hi0-macset__cat-icon--teal">
                            <Package size={13} aria-hidden="true" />
                          </span>
                          <span className="hi0-macset__row-title">
                            {t('settings.route.environmentPython')}
                          </span>
                        </span>
                        <span className="hi0-macset__row-right">
                          <span>
                            {envData?.python?.version ? `Python ${envData.python.version} · ` : ''}
                            {t('settings.env.countItems', { count: pyPackages.length })}
                          </span>
                          <ChevronRight size={14} aria-hidden="true" />
                        </span>
                      </button>

                      <button
                        type="button"
                        className="hi0-macset__row hi0-macset__row--drill"
                        onClick={() => navigate('environment/cli')}
                      >
                        <span className="hi0-macset__row-left">
                          <span className="hi0-macset__cat-icon hi0-macset__cat-icon--indigo">
                            <Terminal size={13} aria-hidden="true" />
                          </span>
                          <span className="hi0-macset__row-title">
                            {t('settings.route.environmentCli')}
                          </span>
                        </span>
                        <span className="hi0-macset__row-right">
                          <span>
                            {t('settings.env.cliInstalledCount', { count: installedCliCount })}
                          </span>
                          <ChevronRight size={14} aria-hidden="true" />
                        </span>
                      </button>

                      <button
                        type="button"
                        className="hi0-macset__row hi0-macset__row--drill"
                        onClick={() => navigate('environment/services')}
                      >
                        <span className="hi0-macset__row-left">
                          <span className="hi0-macset__cat-icon hi0-macset__cat-icon--orange">
                            <Server size={13} aria-hidden="true" />
                          </span>
                          <span className="hi0-macset__row-title">
                            {t('settings.route.environmentServices')}
                          </span>
                        </span>
                        <span className="hi0-macset__row-right">
                          <span>
                            {t('settings.env.countItems', {
                              count: activeServices.length,
                            })}
                          </span>
                          <ChevronRight size={14} aria-hidden="true" />
                        </span>
                      </button>
                    </div>

                    {capPresets.length > 0 ? (
                      <div>
                        <div className="hi0-macset__section-label">
                          {t('settings.env.scenePresetsSection')}
                        </div>
                        <div className="hi0-macset__group">
                          {capPresets.map((preset) => {
                            const busy = presetBusyId === preset.id;
                            const packMap = new Map(capPacks.map((p) => [p.id, p]));
                            const allInstalled =
                              preset.capabilityIds.length > 0 &&
                              preset.capabilityIds.every((id) => Boolean(packMap.get(id)?.installed));
                            const packLabels = preset.capabilityIds.map((id) => {
                              const p = packMap.get(id);
                              return p ? getCapTitle(p) : id;
                            });
                            return (
                              <div key={preset.id} className="hi0-macset__row">
                                <span className="hi0-macset__row-text">
                                  <span className="hi0-macset__row-title">
                                    {tDynamic(`settings.preset.${preset.id}.title`, preset.title)}
                                  </span>
                                  <span className="hi0-macset__row-sub">
                                    {packLabels.join(' · ')}
                                  </span>
                                </span>
                                <span className="hi0-macset__row-right">
                                  {allInstalled ? (
                                    <ArcBadge tone="success">
                                      {t('settings.env.capEnabledBadge')}
                                    </ArcBadge>
                                  ) : (
                                    <ArcButton
                                      size="sm"
                                      variant="primary"
                                      loading={busy}
                                      disabled={demoMode || capBusyId !== null || (presetBusyId !== null && !busy)}
                                      onClick={() => void handleInstallPreset(preset)}
                                    >
                                      {t('settings.env.capEnable')}
                                    </ArcButton>
                                  )}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ) : null}

                    {capPacks.length > 0 ? (
                      <div>
                        <div className="hi0-macset__section-label">
                          {t('settings.env.capPacksSection')}
                        </div>
                        <div className="hi0-macset__group">
                          {capPacks.map((pack) => {
                            const busy = capBusyId === pack.id;
                            const blocked = pack.installed && pack.inUseBy.length > 0;
                            return (
                              <div key={pack.id} className="hi0-macset__row">
                                <span className="hi0-macset__row-text">
                                  <span className="hi0-macset__row-title">
                                    {getCapTitle(pack)}{' '}
                                    <span className="hi0-macset__cap-size">
                                      ({formatCapSize(pack.estimatedSizeMB)})
                                    </span>
                                  </span>
                                  <span className="hi0-macset__row-sub">
                                    {getCapSubtitle(pack)}
                                    {blocked
                                      ? ` · ${t('settings.env.capInUseBy', { apps: pack.inUseBy.join(', ') })}`
                                      : ''}
                                  </span>
                                </span>
                                <span className="hi0-macset__row-right">
                                  {pack.installed ? (
                                    <ArcBadge tone="success">
                                      {t('settings.env.capEnabledBadge')}
                                    </ArcBadge>
                                  ) : null}
                                  <ArcButton
                                    size="sm"
                                    variant={pack.installed ? 'secondary' : 'primary'}
                                    loading={busy}
                                    disabled={
                                      demoMode ||
                                      presetBusyId !== null ||
                                      (capBusyId !== null && !busy) ||
                                      blocked
                                    }
                                    onClick={() => void handleToggleCapability(pack)}
                                  >
                                    {pack.installed
                                      ? t('settings.env.capRemove')
                                      : t('settings.env.capEnable')}
                                  </ArcButton>
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ) : null}
                    {!demoMode && dockerRelayEnabled !== null ? (
                      <div>
                        <div className="hi0-macset__section-label">
                          {locale.startsWith('zh') ? '本机协同' : 'Host Integration'}
                        </div>
                        <div className="hi0-macset__group">
                          <div className="hi0-macset__row">
                            <span className="hi0-macset__row-text">
                              <span className="hi0-macset__row-title">
                                {locale.startsWith('zh') ? '允许容器使用本机 Docker' : 'Share Host Docker'}
                              </span>
                            </span>
                            <span className="hi0-macset__row-right">
                              {dockerRelayEnabled ? (
                                <ArcBadge tone="success">
                                  {t('settings.env.capEnabledBadge')}
                                </ArcBadge>
                              ) : null}
                              <ArcButton
                                size="sm"
                                variant={dockerRelayEnabled ? 'secondary' : 'primary'}
                                loading={dockerRelayBusy}
                                disabled={dockerRelayBusy}
                                onClick={() => void handleToggleDockerRelay()}
                              >
                                {dockerRelayEnabled
                                  ? locale.startsWith('zh')
                                    ? '关闭'
                                    : 'Disable'
                                  : locale.startsWith('zh')
                                    ? '开启'
                                    : 'Enable'}
                              </ArcButton>
                            </span>
                          </div>
                        </div>
                      </div>
                    ) : null}
                  </>
                ) : null}

                {/* Environment -> Python */}
                {currentRoute === 'environment/python' ? (
                  <>
                    <div className="hi0-macset__toolbar">
                      <div className="hi0-macset__filter-wrap">
                        <Search size={13} className="hi0-macset__search-icon" aria-hidden="true" />
                        <input
                          type="text"
                          className="hi0-macset__filter-input"
                          aria-label={t('settings.env.filterPythonAria')}
                          value={pySearch}
                          onChange={(ev) => setPySearch(ev.target.value)}
                        />
                        {pySearch ? (
                          <button
                            type="button"
                            className="hi0-macset__search-clear"
                            aria-label={t('settings.clearSearchAria')}
                            onClick={() => setPySearch('')}
                          >
                            <X size={11} aria-hidden="true" />
                          </button>
                        ) : null}
                      </div>
                      <ArcButton
                        size="sm"
                        variant="secondary"
                        loading={envLoading}
                        onClick={() => void loadEnvironment()}
                      >
                        <RefreshCw size={12} aria-hidden="true" />
                        <span>{t('common.refresh')}</span>
                      </ArcButton>
                    </div>

                    {pyNotice ? <div className="hi0-macset__notice">{pyNotice}</div> : null}
                    {envError ? (
                      <div className="hi0-macset__notice hi0-macset__notice--err">{envError}</div>
                    ) : null}

                    <div className="hi0-macset__group">
                      {envLoading && pyPackages.length === 0 ? (
                        <div className="hi0-macset__empty">{t('settings.env.scanningPython')}</div>
                      ) : filteredPyPackages.length === 0 ? (
                        <div className="hi0-macset__empty">
                          {t('settings.env.noMatchingPython')}
                        </div>
                      ) : (
                        filteredPyPackages.slice(0, 120).map((pkg) => (
                          <div key={`${pkg.name}:${pkg.source ?? ''}`} className="hi0-macset__row">
                            <span className="hi0-macset__row-text">
                              <span className="hi0-macset__row-title">{pkg.name}</span>
                              {pkg.summary ? (
                                <span className="hi0-macset__row-sub">{pkg.summary}</span>
                              ) : null}
                            </span>
                            <span className="hi0-macset__row-right">
                              {pkg.source && pkg.source !== 'system' ? (
                                <span className="hi0-macset__pkg-ver">{pkg.source}</span>
                              ) : null}
                              <span className="hi0-macset__pkg-ver">{pkg.version}</span>
                              <button
                                type="button"
                                className="hi0-macset__pkg-del"
                                title={t('settings.env.uninstallAria', { name: pkg.name })}
                                aria-label={t('settings.env.uninstallAria', { name: pkg.name })}
                                disabled={pyBusy !== null}
                                onClick={() => void handleUninstallPython(pkg.name)}
                              >
                                {pyBusy === `rm:${pkg.name}` ? (
                                  <LoaderCircle size={12} className="hi0-spin" aria-hidden="true" />
                                ) : (
                                  <Trash2 size={12} aria-hidden="true" />
                                )}
                              </button>
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </>
                ) : null}

                {/* Environment -> CLI Tools (Installed Only + Search) */}
                {currentRoute === 'environment/cli' ? (
                  <>
                    <div className="hi0-macset__toolbar">
                      <div className="hi0-macset__filter-wrap">
                        <Search size={13} className="hi0-macset__search-icon" aria-hidden="true" />
                        <input
                          type="text"
                          className="hi0-macset__filter-input"
                          aria-label={t('settings.env.filterCliAria')}
                          value={cliSearch}
                          onChange={(ev) => setCliSearch(ev.target.value)}
                        />
                        {cliSearch ? (
                          <button
                            type="button"
                            className="hi0-macset__search-clear"
                            aria-label={t('settings.clearSearchAria')}
                            onClick={() => setCliSearch('')}
                          >
                            <X size={11} aria-hidden="true" />
                          </button>
                        ) : null}
                      </div>
                      <ArcButton
                        size="sm"
                        variant="secondary"
                        loading={envLoading}
                        onClick={() => void loadEnvironment()}
                      >
                        <RefreshCw size={12} aria-hidden="true" />
                        <span>{t('common.refresh')}</span>
                      </ArcButton>
                    </div>

                    <div className="hi0-macset__group">
                      {installedCliTools.length === 0 ? (
                        <div className="hi0-macset__empty">
                          {envLoading
                            ? t('settings.env.detectingCli')
                            : t('settings.env.noCliResults')}
                        </div>
                      ) : filteredCliTools.length === 0 ? (
                        <div className="hi0-macset__empty">{t('settings.env.noMatchingCli')}</div>
                      ) : (
                        filteredCliTools.map((tool) => {
                          const cleanVer = tool.version
                            ? formatCliVersion(tool.name, tool.version)
                            : '';
                          return (
                            <div key={tool.name} className="hi0-macset__row">
                              <span className="hi0-macset__row-text">
                                <span className="hi0-macset__row-title hi0-macset__mono">
                                  {tool.name}
                                </span>
                                {cleanVer ? (
                                  <span className="hi0-macset__row-sub">{cleanVer}</span>
                                ) : null}
                              </span>
                              <span className="hi0-macset__row-right">
                                <ArcBadge size="sm" tone="success">
                                  {t('settings.env.installed')}
                                </ArcBadge>
                              </span>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </>
                ) : null}

                {/* Environment -> Active Services & Ports (+ Search) */}
                {currentRoute === 'environment/services' ? (
                  <>
                    <div className="hi0-macset__toolbar">
                      <div className="hi0-macset__filter-wrap">
                        <Search size={13} className="hi0-macset__search-icon" aria-hidden="true" />
                        <input
                          type="text"
                          className="hi0-macset__filter-input"
                          aria-label={t('settings.env.filterServicesAria')}
                          value={servicesSearch}
                          onChange={(ev) => setServicesSearch(ev.target.value)}
                        />
                        {servicesSearch ? (
                          <button
                            type="button"
                            className="hi0-macset__search-clear"
                            aria-label={t('settings.clearSearchAria')}
                            onClick={() => setServicesSearch('')}
                          >
                            <X size={11} aria-hidden="true" />
                          </button>
                        ) : null}
                      </div>
                      <ArcButton
                        size="sm"
                        variant="secondary"
                        loading={envLoading}
                        onClick={() => void loadEnvironment()}
                      >
                        <RefreshCw size={12} aria-hidden="true" />
                        <span>{t('common.refresh')}</span>
                      </ArcButton>
                    </div>

                    <div className="hi0-macset__group">
                      {activeServices.length === 0 ? (
                        <div className="hi0-macset__empty">{t('settings.env.noServices')}</div>
                      ) : filteredServices.length === 0 ? (
                        <div className="hi0-macset__empty">
                          {t('settings.env.noMatchingServices')}
                        </div>
                      ) : (
                        filteredServices.map((svc, idx) => {
                          const isZh = locale.startsWith('zh');
                          const portNum = String(svc.port).trim();
                          const procLower = (svc.process || '').toLowerCase();
                          const systemRole =
                            portNum === '48080' || portNum === '8080' || procLower === 'wlandr'
                              ? {
                                  title: isZh ? 'Hi0 桌面画面流' : 'Hi0 Display Stream',
                                  desc: isZh
                                    ? 'Wayland 120 FPS 隔离桌面视频与输入通道'
                                    : 'Wayland 120 FPS isolated desktop stream & input',
                                  badge: isZh ? '系统核心' : 'System',
                                }
                              : portNum === '48081' || portNum === '8081'
                                ? {
                                    title: isZh ? 'Hi0 应用与系统桥接' : 'Hi0 Runtime Bridge',
                                    desc: isZh
                                      ? '应用启停、无障碍观测（AT-SPI）与容器守护服务'
                                      : 'App launcher, AT-SPI observation & guest daemon',
                                    badge: isZh ? '系统核心' : 'System',
                                  }
                                : portNum === '9222'
                                  ? {
                                      title: isZh ? 'Chromium 自动化通道' : 'Chromium DevTools (CDP)',
                                      desc: isZh
                                        ? '浏览器标签页与网页控制调试端口'
                                        : 'Browser tab & page automation bridge',
                                      badge: isZh ? '系统核心' : 'System',
                                    }
                                  : null;
                          return (
                            <div key={`${svc.address}-${idx}`} className="hi0-macset__row">
                              <span className="hi0-macset__row-text">
                                <span className="hi0-macset__row-title">
                                  <span className="hi0-macset__mono">:{svc.port}</span>
                                  {systemRole ? ` · ${systemRole.title}` : ''}
                                </span>
                                <span className="hi0-macset__row-sub">
                                  {systemRole ? systemRole.desc : svc.address}
                                </span>
                              </span>
                              <span className="hi0-macset__row-right">
                                {systemRole ? (
                                  <ArcBadge size="sm" tone="info">
                                    {systemRole.badge}
                                  </ArcBadge>
                                ) : null}
                                <span className="hi0-macset__pkg-ver">
                                  {svc.process || 'service'}
                                </span>
                              </span>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </>
                ) : null}

                {/* ==================== Dedicated Apps Category ==================== */}
                {currentRoute === 'apps' ? (
                  <>
                    <div className="hi0-macset__toolbar">
                      <div className="hi0-macset__filter-wrap">
                        <Search size={13} className="hi0-macset__search-icon" aria-hidden="true" />
                        <input
                          type="text"
                          className="hi0-macset__filter-input"
                          aria-label={t('settings.env.filterAppsAria')}
                          value={appsSearch}
                          onChange={(ev) => setAppsSearch(ev.target.value)}
                        />
                        {appsSearch ? (
                          <button
                            type="button"
                            className="hi0-macset__search-clear"
                            aria-label={t('settings.clearSearchAria')}
                            onClick={() => setAppsSearch('')}
                          >
                            <X size={11} aria-hidden="true" />
                          </button>
                        ) : null}
                      </div>
                      <span className="hi0-macset__apps-summary">
                        {t('settings.apps.summaryCount', { count: enrichedGuiApps.length })}
                        {totalAppsSizeMB > 0 ? ` · ${formatCapSize(totalAppsSizeMB)}` : ''}
                      </span>
                      <ArcButton
                        size="sm"
                        variant="secondary"
                        loading={envLoading}
                        onClick={() => void loadEnvironment()}
                      >
                        <RefreshCw size={12} aria-hidden="true" />
                        <span>{t('common.refresh')}</span>
                      </ArcButton>
                    </div>

                    {appsNotice ? (
                      <ArcAlert
                        tone={appsNotice.tone === 'danger' ? 'danger' : 'success'}
                        title={appsNotice.text}
                      />
                    ) : null}

                    <div className="hi0-macset__group hi0-macset__apps-card">
                      <div className="hi0-macset__apps-head">
                        <button
                          type="button"
                          className="hi0-macset__apps-th"
                          data-active={appSort.key === 'name'}
                          onClick={() => toggleAppSort('name')}
                        >
                          <span>{t('settings.apps.colName')}</span>
                          {appSort.key === 'name' ? (
                            <span className="hi0-macset__apps-sort" aria-hidden="true">
                              {appSort.dir === 'asc' ? '↑' : '↓'}
                            </span>
                          ) : null}
                        </button>
                        <button
                          type="button"
                          className="hi0-macset__apps-th"
                          data-active={appSort.key === 'kind'}
                          onClick={() => toggleAppSort('kind')}
                        >
                          <span>{t('settings.apps.colKind')}</span>
                          {appSort.key === 'kind' ? (
                            <span className="hi0-macset__apps-sort" aria-hidden="true">
                              {appSort.dir === 'asc' ? '↑' : '↓'}
                            </span>
                          ) : null}
                        </button>
                        <button
                          type="button"
                          className="hi0-macset__apps-th hi0-macset__apps-th--right"
                          data-active={appSort.key === 'size'}
                          onClick={() => toggleAppSort('size')}
                        >
                          <span>{t('settings.apps.colSize')}</span>
                          {appSort.key === 'size' ? (
                            <span className="hi0-macset__apps-sort" aria-hidden="true">
                              {appSort.dir === 'asc' ? '↑' : '↓'}
                            </span>
                          ) : null}
                        </button>
                        <span className="hi0-macset__apps-th hi0-macset__apps-th--right">
                          {t('settings.apps.colStatus')}
                        </span>
                      </div>

                      {filteredGuiApps.length === 0 ? (
                        <div className="hi0-macset__empty">{t('settings.env.noMatchingApps')}</div>
                      ) : (
                        filteredGuiApps.map((item) => {
                          const removing = uninstallingAppId === item.app.id;
                          return (
                            <div key={item.app.id} className="hi0-macset__apps-row">
                              <div className="hi0-macset__apps-name-cell">
                                <span className="hi0-macset__apps-icon" aria-hidden="true">
                                  <AppIcon app={item.app} size={26} />
                                </span>
                                <span className="hi0-macset__row-text">
                                  <span className="hi0-macset__apps-title-line">
                                    <span className="hi0-macset__row-title">{item.title}</span>
                                    {item.app.running ? (
                                      <span
                                        className="hi0-macset__apps-run-dot"
                                        title={t('settings.env.running')}
                                        aria-label={t('settings.env.running')}
                                      />
                                    ) : null}
                                  </span>
                                </span>
                              </div>

                              <div className="hi0-macset__apps-kind-cell">
                                <span className="hi0-macset__apps-kind">{item.kindLabel}</span>
                                <span className="hi0-macset__apps-cat">{item.categoryLabel}</span>
                              </div>

                              <div className="hi0-macset__apps-size-cell hi0-macset__mono">
                                {item.sizeMB > 0 ? formatCapSize(item.sizeMB) : '—'}
                              </div>

                              <div className="hi0-macset__apps-act-cell">
                                {item.removable ? (
                                  <ArcButton
                                    size="sm"
                                    variant="ghost"
                                    loading={removing}
                                    disabled={uninstallingAppId !== null && !removing}
                                    onClick={() => setConfirmUninstallApp(item.app)}
                                  >
                                    <Trash2 size={12} aria-hidden="true" />
                                    <span>
                                      {removing
                                        ? t('settings.apps.uninstalling')
                                        : t('settings.apps.uninstall')}
                                    </span>
                                  </ArcButton>
                                ) : (
                                  <ArcBadge
                                    size="sm"
                                    tone={item.app.running ? 'success' : 'neutral'}
                                  >
                                    {item.app.running
                                      ? t('settings.env.running')
                                      : t('settings.apps.kindBuiltin')}
                                  </ArcBadge>
                                )}
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </>
                ) : null}

                {/* ==================== Resources & Quotas ==================== */}
                {currentRoute === 'resources' ? (
                  <>
                    <div>
                      <div className="hi0-macset__section-label">
                        {t('settings.resources.liveSection')}
                      </div>
                      <div className="hi0-macset__group">
                        <div className="hi0-macset__row">
                          <span className="hi0-macset__row-title">
                            {t('settings.resources.containerVcpu')}
                          </span>
                          <span className="hi0-macset__row-right hi0-macset__mono">
                            {liveRes
                              ? t('settings.resources.coresValue', { count: liveRes.cpuCores })
                              : '—'}
                          </span>
                        </div>
                        <div
                          className="hi0-macset__row"
                          style={{ flexDirection: 'column', alignItems: 'stretch' }}
                        >
                          <div
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                            }}
                          >
                            <span className="hi0-macset__row-title">
                              {t('settings.resources.memoryUsage')}
                            </span>
                            <span className="hi0-macset__row-right hi0-macset__mono">
                              {liveRes
                                ? `${(memUsedMb / 1024).toFixed(2)} / ${(liveRes.memoryTotalMb / 1024).toFixed(2)} GB (${memRatio}%)`
                                : '—'}
                            </span>
                          </div>
                          <div className="hi0-macset__meter">
                            <div
                              className="hi0-macset__meter-fill"
                              data-warn={memRatio >= 82}
                              style={{ width: `${memRatio}%` }}
                            />
                          </div>
                        </div>
                        <div
                          className="hi0-macset__row"
                          style={{ flexDirection: 'column', alignItems: 'stretch' }}
                        >
                          <div
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                            }}
                          >
                            <span className="hi0-macset__row-title">
                              {t('settings.resources.workspaceDisk')}
                            </span>
                            <span className="hi0-macset__row-right hi0-macset__mono">
                              {liveRes
                                ? t('settings.resources.diskFreeOfTotal', {
                                    free: liveRes.diskFreeGb,
                                    total: liveRes.diskTotalGb,
                                  })
                                : '—'}
                            </span>
                          </div>
                          <div className="hi0-macset__meter">
                            <div
                              className="hi0-macset__meter-fill"
                              data-warn={diskRatio >= 88}
                              style={{ width: `${diskRatio}%` }}
                            />
                          </div>
                        </div>
                        {gpu?.active ? (
                          <div className="hi0-macset__row">
                            <span className="hi0-macset__row-title">GPU</span>
                            <span className="hi0-macset__row-right hi0-macset__mono">
                              {`${gpu.adapter || 'DirectX 12 (WSL2)'}${gpu.cudaAvailable ? ' · CUDA' : ''}`}
                            </span>
                          </div>
                        ) : null}
                      </div>
                    </div>

                    <div>
                      <div className="hi0-macset__section-label" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                        <span>
                          {t('settings.resources.quotaSection', {
                            cores: limits.hostCpuCores,
                            mem: limits.hostMemoryGb,
                          })}
                        </span>
                        {demoMode ? (
                          <ArcBadge size="sm" tone="neutral">
                            {locale.startsWith('zh') ? '预览已锁定' : 'Locked in Preview'}
                          </ArcBadge>
                        ) : null}
                      </div>
                      <div className="hi0-macset__group">
                        <div className="hi0-macset__row hi0-macset__row--col">
                          <div className="hi0-macset__slider-head">
                            <label className="hi0-macset__row-title" htmlFor="hi0-quota-cpu-slider">
                              {t('settings.resources.cpuCores')}
                            </label>
                            <span className="hi0-macset__slider-badge hi0-macset__mono">
                              {t('settings.resources.coreOption', { count: quotaCpu })}
                            </span>
                          </div>
                          {(() => {
                            const cpuIdx = Math.max(0, cpuOptions.indexOf(quotaCpu));
                            const pct =
                              cpuOptions.length > 1
                                ? (cpuIdx / (cpuOptions.length - 1)) * 100
                                : 100;
                            return (
                              <div className="hi0-macset__discrete-slider">
                                <input
                                  id="hi0-quota-cpu-slider"
                                  type="range"
                                  className="hi0-macset__range"
                                  min={0}
                                  max={Math.max(0, cpuOptions.length - 1)}
                                  step={1}
                                  disabled={demoMode || savingPrefs || cpuOptions.length <= 1}
                                  value={cpuIdx}
                                  style={{ '--hi0-range-pct': `${pct}%` } as React.CSSProperties}
                                  onChange={(ev) => {
                                    if (demoMode) return;
                                    const nextVal = cpuOptions[Number(ev.currentTarget.value)];
                                    if (nextVal !== undefined && !savingPrefs) {
                                      void savePreferences({ cpuCores: nextVal });
                                    }
                                  }}
                                />
                                <div className="hi0-macset__range-ticks">
                                  {cpuOptions.map((c) => (
                                    <button
                                      key={c}
                                      type="button"
                                      className="hi0-macset__range-tick"
                                      data-active={c === quotaCpu}
                                      disabled={demoMode || savingPrefs}
                                      onClick={() => {
                                        if (!demoMode && !savingPrefs && c !== quotaCpu) {
                                          void savePreferences({ cpuCores: c });
                                        }
                                      }}
                                    >
                                      {t('settings.resources.coreOption', { count: c })}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            );
                          })()}
                        </div>

                        <div className="hi0-macset__row hi0-macset__row--col">
                          <div className="hi0-macset__slider-head">
                            <label className="hi0-macset__row-title" htmlFor="hi0-quota-mem-slider">
                              {t('settings.resources.memoryLimit')}
                            </label>
                            <span className="hi0-macset__slider-badge hi0-macset__mono">
                              {quotaMemGb} GB
                            </span>
                          </div>
                          {(() => {
                            const memIdx = Math.max(0, memOptions.indexOf(quotaMemGb));
                            const pct =
                              memOptions.length > 1
                                ? (memIdx / (memOptions.length - 1)) * 100
                                : 100;
                            return (
                              <div className="hi0-macset__discrete-slider">
                                <input
                                  id="hi0-quota-mem-slider"
                                  type="range"
                                  className="hi0-macset__range"
                                  min={0}
                                  max={Math.max(0, memOptions.length - 1)}
                                  step={1}
                                  disabled={demoMode || savingPrefs || memOptions.length <= 1}
                                  value={memIdx}
                                  style={{ '--hi0-range-pct': `${pct}%` } as React.CSSProperties}
                                  onChange={(ev) => {
                                    if (demoMode) return;
                                    const nextVal = memOptions[Number(ev.currentTarget.value)];
                                    if (nextVal !== undefined && !savingPrefs) {
                                      void savePreferences({ memoryGb: nextVal });
                                    }
                                  }}
                                />
                                <div className="hi0-macset__range-ticks">
                                  {memOptions.map((gb) => (
                                    <button
                                      key={gb}
                                      type="button"
                                      className="hi0-macset__range-tick"
                                      data-active={gb === quotaMemGb}
                                      disabled={demoMode || savingPrefs}
                                      onClick={() => {
                                        if (!demoMode && !savingPrefs && gb !== quotaMemGb) {
                                          void savePreferences({ memoryGb: gb });
                                        }
                                      }}
                                    >
                                      {gb}G
                                    </button>
                                  ))}
                                </div>
                              </div>
                            );
                          })()}
                        </div>
                      </div>
                    </div>

                    {!demoMode && restartRequired ? (
                      <div className="hi0-macset__notice">
                        <span>{t('settings.resources.restartNotice')}</span>
                        <ArcButton
                          size="sm"
                          variant="primary"
                          loading={resetting}
                          onClick={() => {
                            setRestartRequired(false);
                            onResetVm();
                          }}
                        >
                          {t('settings.resources.applyRestart')}
                        </ArcButton>
                      </div>
                    ) : null}
                  </>
                ) : null}

                {/* ==================== AI 用户与连接 (MCP) ==================== */}
                {currentRoute === 'mcp' ? (
                  <McpSettingsSection
                    settingsOpen={open && currentRoute === 'mcp'}
                    builtinAgentEnabled={builtinAgentEnabled}
                    onChanged={onAgentChanged}
                  />
                ) : null}

                {/* ==================== 安全与隔离 (Security) ==================== */}
                {!demoMode && currentRoute === 'security' ? (
                  <VaultSettingsSection
                    firewallActive={firewallActive}
                    blockedCidrs={blockedCidrs}
                  />
                ) : null}
              </div>
            </div>
          </div>
        </div>

        {confirmUninstallApp ? (
          <div
            className="hi0-macset__confirm-overlay"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="hi0-app-uninstall-title"
            aria-describedby="hi0-app-uninstall-desc"
            onMouseDown={(ev) => {
              if (ev.target === ev.currentTarget && !uninstallingAppId) {
                setConfirmUninstallApp(null);
              }
            }}
          >
            <div className="hi0-macset__confirm-card">
              <div className="hi0-macset__confirm-icon" aria-hidden="true">
                <Trash2 size={20} />
              </div>
              <h3 id="hi0-app-uninstall-title" className="hi0-macset__confirm-title">
                {t('settings.apps.uninstallConfirmTitle', {
                  name: formatAppTitle(confirmUninstallApp, locale),
                })}
              </h3>
              <p id="hi0-app-uninstall-desc" className="hi0-macset__confirm-desc">
                {t('settings.apps.uninstallConfirmDesc')}
              </p>
              <div className="hi0-macset__confirm-actions">
                <ArcButton
                  size="sm"
                  variant="secondary"
                  disabled={uninstallingAppId !== null}
                  onClick={() => setConfirmUninstallApp(null)}
                >
                  {t('common.cancel')}
                </ArcButton>
                <ArcButton
                  size="sm"
                  variant="danger"
                  loading={uninstallingAppId === confirmUninstallApp.id}
                  onClick={() => {
                    const target = confirmUninstallApp;
                    setConfirmUninstallApp(null);
                    void handleUninstallApp(target);
                  }}
                >
                  <Trash2 size={13} aria-hidden="true" />
                  <span>{t('settings.apps.uninstall')}</span>
                </ArcButton>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
