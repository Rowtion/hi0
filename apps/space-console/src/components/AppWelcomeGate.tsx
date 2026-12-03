import {
  Activity,
  Box,
  Cpu,
  FolderHeart,
  FolderLock,
  Image as ImageIcon,
  KeyRound,
  Layers,
  Link2,
  Lock,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppIcon, SystemStoreIcon } from '../AppIcon';
import { useI18n } from '../i18n';
import './app-welcome-gate.css';

export type WelcomeAppId = 'files' | 'passwords' | 'activity' | 'store';

const STORAGE_PREFIX = 'hi0.app.welcomed.';

function hasSeenWelcome(appId: WelcomeAppId): boolean {
  try {
    return localStorage.getItem(`${STORAGE_PREFIX}${appId}`) === '1';
  } catch {
    return true;
  }
}

function markSeenWelcome(appId: WelcomeAppId): void {
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${appId}`, '1');
  } catch {
    // Ignore storage quota / private mode errors
  }
}

interface WelcomeFeature {
  icon: ReactNode;
  tone: 'blue' | 'indigo' | 'emerald' | 'amber';
  titleZh: string;
  descZh: string;
  titleEn: string;
  descEn: string;
}

interface WelcomeSpec {
  titleZh: string;
  titleEn: string;
  renderIcon: () => ReactNode;
  features: readonly WelcomeFeature[];
}

const WELCOME_SPECS: Record<WelcomeAppId, WelcomeSpec> = {
  files: {
    titleZh: '欢迎使用文件管理器',
    titleEn: 'Welcome to Files',
    renderIcon: () => (
      <AppIcon app={{ id: 'files', title: 'Files', kind: 'builtin', installed: true }} size={56} />
    ),
    features: [
      {
        icon: <FolderLock size={17} strokeWidth={1.9} />,
        tone: 'blue',
        titleZh: '独立空间目录',
        descZh: '专属工作区默认位于 ~/Hi0，与本机系统完全隔离。',
        titleEn: 'Isolated Workspace',
        descEn: 'Your dedicated workspace lives in ~/Hi0, separate from macOS.',
      },
      {
        icon: <Link2 size={17} strokeWidth={1.9} />,
        tone: 'indigo',
        titleZh: '来自本机，按需共享',
        descZh: '仅把你明确授权的项目目录挂载给 AI 使用，随时可取消。',
        titleEn: 'Share Host Folders On Demand',
        descEn: 'Mount only the project folders you explicitly approve.',
      },
      {
        icon: <FolderHeart size={17} strokeWidth={1.9} />,
        tone: 'emerald',
        titleZh: '安全回收与直达访达',
        descZh: '删除文件进入回收站可随时还原，也可一键在访达中打开。',
        titleEn: 'Safe Trash & Finder Sync',
        descEn: 'Recover deleted files from Trash or reveal them in Finder.',
      },
    ],
  },
  passwords: {
    titleZh: '欢迎使用密码',
    titleEn: 'Welcome to Passwords',
    renderIcon: () => (
      <AppIcon app={{ id: '__hi0_passwords__', title: 'Passwords', kind: 'builtin', installed: true }} size={56} />
    ),
    features: [
      {
        icon: <KeyRound size={17} strokeWidth={1.9} />,
        tone: 'blue',
        titleZh: '本机加密存储',
        descZh: '所有凭据由 AES-256 与 macOS 钥匙串在本地加密保存。',
        titleEn: 'Encrypted Locally',
        descEn: 'Credentials stay encrypted on disk with AES-256 and Keychain.',
      },
      {
        icon: <ShieldCheck size={17} strokeWidth={1.9} />,
        tone: 'emerald',
        titleZh: 'AI 零明文自动填充',
        descZh: '按域名安全匹配自动填入网页与终端，绝不向模型暴露明文。',
        titleEn: 'Zero-Secret Autofill',
        descEn: 'Domain-scoped autofill without ever exposing plaintext to AI.',
      },
      {
        icon: <Lock size={17} strokeWidth={1.9} />,
        tone: 'indigo',
        titleZh: '支持二级密码保护',
        descZh: '可随时在左下角开启二级密码与闲置自动锁定。',
        titleEn: 'Secondary Passcode Lock',
        descEn: 'Enable a local passcode with automatic idle locking anytime.',
      },
    ],
  },
  activity: {
    titleZh: '欢迎使用活动',
    titleEn: 'Welcome to Activity',
    renderIcon: () => (
      <AppIcon app={{ id: '__hi0_activity__', title: 'Activity', kind: 'builtin', installed: true }} size={56} />
    ),
    features: [
      {
        icon: <Activity size={17} strokeWidth={1.9} />,
        tone: 'blue',
        titleZh: '实时执行轨迹',
        descZh: '透明追踪每位外部 Agent 的工具调用与桌面操作过程。',
        titleEn: 'Live Execution Trace',
        descEn: 'Follow every tool call and desktop action in real time.',
      },
      {
        icon: <ImageIcon size={17} strokeWidth={1.9} />,
        tone: 'indigo',
        titleZh: '工作区产出画廊',
        descZh: '集中预览文档、图表、代码与图片成果，一键直达源文件。',
        titleEn: 'Output Gallery',
        descEn: 'Preview generated docs, images, tables, and code in one place.',
      },
      {
        icon: <Cpu size={17} strokeWidth={1.9} />,
        tone: 'emerald',
        titleZh: '隔离资源监控',
        descZh: '随时掌握隔离容器的 CPU、内存占用与系统就绪状态。',
        titleEn: 'Container Telemetry',
        descEn: 'Inspect isolated CPU, memory, and runtime status at a glance.',
      },
    ],
  },
  store: {
    titleZh: '欢迎使用应用商店',
    titleEn: 'Welcome to Hi0 Store',
    renderIcon: () => <SystemStoreIcon size={56} />,
    features: [
      {
        icon: <Box size={17} strokeWidth={1.9} />,
        tone: 'blue',
        titleZh: '隔离容器按需安装',
        descZh: 'Linux 软件与常用 WebApp 均装于独立容器，不污染本机。',
        titleEn: 'Isolated On-Demand Apps',
        descEn: 'Install Linux apps and WebApps inside the sandboxed container.',
      },
      {
        icon: <Layers size={17} strokeWidth={1.9} />,
        tone: 'indigo',
        titleZh: '场景能力包',
        descZh: '按需一键装配办公字体、科学计算或开发工具链。',
        titleEn: 'Capability Bundles',
        descEn: 'Add curated office fonts, Python science, or dev toolchains.',
      },
      {
        icon: <Trash2 size={17} strokeWidth={1.9} />,
        tone: 'emerald',
        titleZh: '卸载不伤数据',
        descZh: '卸载应用仅移除程序本体，工作区文件与产出完整保留。',
        titleEn: 'Non-Destructive Uninstall',
        descEn: 'Removing an app never touches your workspace files or outputs.',
      },
    ],
  },
};

export interface AppWelcomeGateProps {
  appId: WelcomeAppId;
  /** Set true to bypass welcome screen (e.g. when Passwords app is already locked). */
  bypass?: boolean;
  children: ReactNode;
}

export function AppWelcomeGate({ appId, bypass = false, children }: AppWelcomeGateProps) {
  const { locale } = useI18n();
  const isZh = locale.startsWith('zh');
  const [seen, setSeen] = useState<boolean>(() => hasSeenWelcome(appId));

  const dismiss = useCallback(() => {
    markSeenWelcome(appId);
    setSeen(true);
  }, [appId]);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const showWelcome = !bypass && !seen;

  useEffect(() => {
    if (!showWelcome) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key !== 'Enter' || ev.defaultPrevented) return;
      const stage = stageRef.current;
      if (!stage) return;
      // Do not steal Enter when typing in an input or when a higher-level overlay/other window is active
      const active = document.activeElement as HTMLElement | null;
      if (
        active &&
        (active.tagName === 'INPUT' ||
          active.tagName === 'TEXTAREA' ||
          active.isContentEditable)
      ) {
        return;
      }
      const hostWin = stage.closest('.hi0-window--native');
      if (hostWin && !hostWin.classList.contains('is-focused')) {
        return;
      }
      if (active && !stage.contains(active) && active !== document.body) {
        const ownDialog = stage.closest('[role="dialog"]');
        if (!ownDialog || !ownDialog.contains(active)) return;
      }
      ev.preventDefault();
      dismiss();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showWelcome, dismiss]);

  if (!showWelcome) {
    return <>{children}</>;
  }

  const spec = WELCOME_SPECS[appId];

  return (
    <div
      ref={stageRef}
      className="hi0-welcome-stage"
      role="region"
      aria-label={isZh ? spec.titleZh : spec.titleEn}
    >
      <div className="hi0-welcome-card">
        <div className="hi0-welcome-hero">
          <div className="hi0-welcome-icon" aria-hidden="true">
            {spec.renderIcon()}
          </div>
          <h2 className="hi0-welcome-title">{isZh ? spec.titleZh : spec.titleEn}</h2>
        </div>

        <ul className="hi0-welcome-list">
          {spec.features.map((feat, idx) => (
            <li key={idx} className="hi0-welcome-item">
              <span className={`hi0-welcome-glyph hi0-welcome-glyph--${feat.tone}`} aria-hidden="true">
                {feat.icon}
              </span>
              <div className="hi0-welcome-copy">
                <div className="hi0-welcome-item-title">{isZh ? feat.titleZh : feat.titleEn}</div>
                <div className="hi0-welcome-item-desc">{isZh ? feat.descZh : feat.descEn}</div>
              </div>
            </li>
          ))}
        </ul>

        <div className="hi0-welcome-foot">
          <button
            type="button"
            className="hi0-welcome-cta"
            autoFocus
            onClick={dismiss}
          >
            {isZh ? '继续' : 'Continue'}
          </button>
        </div>
      </div>
    </div>
  );
}
