import { useState } from 'react';
import {
  Check,
  Columns2,
  Copy,
  Lock,
  Moon,
  Sun,
  Terminal as TerminalIcon,
  User,
} from 'lucide-react';
import {
  AppIcon,
  SystemLauncherIcon,
  SystemSettingsIcon,
  SystemStoreIcon,
} from '../AppIcon';

type ThemeId = 'light' | 'dark';
type ViewMode = 'light' | 'dark' | 'twin';
type IslandStateId = 'ready' | 'working' | 'locked';

const DOCK_APPS = [
  { id: 'chromium', title: 'Chromium', kind: 'builtin' as const, installed: true, running: true },
  { id: 'files', title: 'Files', kind: 'builtin' as const, installed: true, running: false },
  { id: 'foot', title: 'Terminal', kind: 'builtin' as const, installed: true, running: true },
  { id: 'celluloid', title: 'Videos', kind: 'builtin' as const, installed: true, running: false },
];

const LIGHT_SPECS = [
  { k: '画布', v: '#F2F5F9' },
  { k: '云面', v: '#FFFFFF' },
  { k: '空气影', v: '26 48 69 / 6.8%' },
  { k: '发丝边', v: '3.5%' },
];

const DARK_SPECS = [
  { k: '深渊底', v: '#05070A' },
  { k: '墨渊面', v: '#0C1016 → #080A0E' },
  { k: '顶光沿', v: '196 226 248 / 14%' },
  { k: '侧边淡出', v: '4.5%' },
];

const CLOUD_CSS_SNIPPET = `/* Hi0 Cloud Surface (Light) */
background: #FFFFFF;
border: 1px solid rgb(26 48 69 / 3.5%);
border-radius: 20px;
box-shadow:
  inset 0 1px 0 rgb(255 255 255 / 90%),
  0 3px 8px rgb(26 48 69 / 2.5%),
  0 26px 72px rgb(26 48 69 / 6.8%);`;

const ABYSS_CSS_SNIPPET = `/* Hi0 Abyss Surface (Dark — Zero-Bleed Single Rim) */
background:
  radial-gradient(72% 85% at 50% -18%, rgb(196 226 248 / 4%), transparent 68%),
  linear-gradient(180deg, #0C1016 0%, #080A0E 100%);
border: 0;
border-radius: 20px;
box-shadow:
  inset 0 1px 0 rgb(196 226 248 / 13%),
  inset 0 0 0 1px rgb(196 226 248 / 5.5%),
  0 0 0 0.5px rgb(0 0 0 / 72%),
  0 14px 36px rgb(0 0 0 / 78%),
  0 34px 82px rgb(0 0 0 / 88%);`;

function SurfaceStage({
  surfaceTheme,
  islandState,
  onCycleIsland,
  compact = false,
  badge,
}: {
  surfaceTheme: ThemeId;
  islandState: IslandStateId;
  onCycleIsland: () => void;
  compact?: boolean;
  badge?: string;
}) {
  const islandText =
    islandState === 'working'
      ? 'Claude Code · Terminal'
      : islandState === 'locked'
        ? '安全锁定 · 仅限人工'
        : 'Hi0 Ready';

  return (
    <div
      className={`ms-stage ms-stage--${surfaceTheme} ${compact ? 'ms-stage--compact' : ''}`}
      data-surface-theme={surfaceTheme}
    >
      {badge ? <span className="ms-stage__tag">{badge}</span> : null}

      {/* Top Dynamic Island */}
      <button
        type="button"
        className="ms-island hi0-surface-live"
        data-surface-theme={surfaceTheme}
        data-island-state={islandState}
        onClick={onCycleIsland}
        title="点击切换灵动岛状态"
      >
        {islandState === 'locked' ? (
          <Lock size={12} />
        ) : (
          <span className="ms-island__dot" data-state={islandState} />
        )}
        <span>{islandText}</span>
        {islandState === 'working' ? <span className="ms-island__pill">接管</span> : null}
      </button>

      {/* Authentic Hi0 Space Cards */}
      <div className="ms-workspace">
        <div
          className="ms-space-card hi0-surface-live"
          data-surface-theme={surfaceTheme}
          data-lift="true"
        >
          <div className="ms-avatar">
            <User size={19} strokeWidth={1.75} />
            <span className="ms-avatar__dot" />
          </div>
          <div className="ms-space-card__body">
            <div className="ms-space-card__top">
              <strong>日常主线</strong>
              <span className="ms-soft-pill">实时同步</span>
            </div>
            <p className="ms-space-card__sub">TP53 序列长 2583bp，GC 48.2%…</p>
          </div>
        </div>

        <div
          className="ms-mini-app hi0-surface-live"
          data-surface-theme={surfaceTheme}
          data-lift="true"
        >
          <div className="ms-mini-app__head">
            <span className="ms-mini-app__title">
              <TerminalIcon size={13} />
              <span>Foot PTY</span>
            </span>
            <span className="ms-mini-app__fps">120 FPS</span>
          </div>
          <div className="ms-mini-app__code">
            <span className="ms-code-acc">hi0</span>
            <span className="ms-code-dim"> ~/ws </span>
            <span>pnpm check</span>
          </div>
        </div>
      </div>

      {/* Real-Scale Bottom Dock */}
      <div className="ms-dock hi0-surface-live" data-surface-theme={surfaceTheme}>
        <button type="button" className="mlab-dock__btn" aria-label="启动台">
          <SystemLauncherIcon size={compact ? 32 : 38} />
        </button>
        <span className="mlab-dock__sep" />
        {DOCK_APPS.map((app) => (
          <button key={app.id} type="button" className="mlab-dock__btn" aria-label={app.title}>
            <AppIcon app={app} size={compact ? 32 : 38} />
            {app.running ? <span className="mlab-dock__dot" /> : null}
          </button>
        ))}
        <span className="mlab-dock__sep" />
        <button type="button" className="mlab-dock__btn" aria-label="商店">
          <SystemStoreIcon size={compact ? 32 : 38} />
        </button>
        <button type="button" className="mlab-dock__btn" aria-label="设置">
          <SystemSettingsIcon size={compact ? 32 : 38} />
        </button>
      </div>
    </div>
  );
}

export function SurfaceMaterialLab({
  pageTheme,
  onSyncPageTheme,
}: {
  pageTheme: ThemeId;
  onSyncPageTheme?: (mode: ThemeId) => void;
}) {
  const [viewMode, setViewMode] = useState<ViewMode>('twin');
  const [islandState, setIslandState] = useState<IslandStateId>('ready');
  const [copiedCss, setCopiedCss] = useState(false);

  const cycleIsland = () => {
    setIslandState((cur) =>
      cur === 'ready' ? 'working' : cur === 'working' ? 'locked' : 'ready',
    );
  };

  const selectMode = (mode: ViewMode) => {
    setViewMode(mode);
    if (mode === 'light') onSyncPageTheme?.('light');
    if (mode === 'dark') onSyncPageTheme?.('dark');
  };

  const activeSpecTheme: ThemeId = viewMode === 'twin' ? pageTheme : viewMode;
  const specs = activeSpecTheme === 'dark' ? DARK_SPECS : LIGHT_SPECS;

  const copyCss = () => {
    const snippet =
      viewMode === 'twin'
        ? `${CLOUD_CSS_SNIPPET}\n\n${ABYSS_CSS_SNIPPET}`
        : activeSpecTheme === 'dark'
          ? ABYSS_CSS_SNIPPET
          : CLOUD_CSS_SNIPPET;
    void navigator.clipboard?.writeText(snippet);
    setCopiedCss(true);
    window.setTimeout(() => setCopiedCss(false), 1600);
  };

  return (
    <div className="ms-workbench">
      <div className="ms-topbar">
        <div className="ms-meta-left">
          <span className="ms-meta-tag">定稿材质</span>
          <strong>Hi0 云海双生 · Cloud &amp; Abyss</strong>
        </div>

        <div className="ms-actions">
          <div className="ms-pill-group" role="group" aria-label="视图模式">
            <button
              type="button"
              className="ms-env-btn"
              aria-pressed={viewMode === 'twin'}
              onClick={() => selectMode('twin')}
            >
              <Columns2 size={13} />
              <span>云海同览</span>
            </button>
            <button
              type="button"
              className="ms-env-btn"
              aria-pressed={viewMode === 'light'}
              onClick={() => selectMode('light')}
            >
              <Sun size={13} />
              <span>亮·云感</span>
            </button>
            <button
              type="button"
              className="ms-env-btn"
              aria-pressed={viewMode === 'dark'}
              onClick={() => selectMode('dark')}
            >
              <Moon size={13} />
              <span>暗·深海</span>
            </button>
          </div>

          <button type="button" className="ms-copy-btn" onClick={copyCss}>
            {copiedCss ? <Check size={12} /> : <Copy size={12} />}
            <span>{copiedCss ? '已复制 CSS' : '复制 CSS'}</span>
          </button>
        </div>
      </div>

      <div className={`ms-stage-grid ${viewMode === 'twin' ? 'ms-stage-grid--split' : ''}`}>
        {viewMode === 'twin' ? (
          <>
            <SurfaceStage
              surfaceTheme="light"
              islandState={islandState}
              onCycleIsland={cycleIsland}
              compact
              badge="Light · 高空云感"
            />
            <SurfaceStage
              surfaceTheme="dark"
              islandState={islandState}
              onCycleIsland={cycleIsland}
              compact
              badge="Dark · 万米深海"
            />
          </>
        ) : (
          <SurfaceStage
            surfaceTheme={viewMode}
            islandState={islandState}
            onCycleIsland={cycleIsland}
          />
        )}
      </div>

      {/* Compact Optical Spec Strip */}
      <div className="ms-spec-strip">
        {specs.map((item) => (
          <div key={item.k} className="ms-spec-chip">
            <span>{item.k}</span>
            <code>{item.v}</code>
          </div>
        ))}
      </div>
    </div>
  );
}
