import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LayoutGroup, motion, useReducedMotion } from 'motion/react';
import {
  ArrowLeft,
  ChevronRight,
  FolderOpen,
  Globe,
  HardDrive,
  LayoutGrid,
  Link2,
  RefreshCw,
} from 'lucide-react';
import type { LiveWorkspaceOutput } from '../AgentActivityDrawer';
import {
  fetchLinkedFolders,
  openInFinder,
  type LinkedHostFolder,
} from '../chat/space-types';
import { AppWelcomeGate } from '../components/AppWelcomeGate';
import { SpaceFilesCanvas, type SpaceCanvasNode } from '../components/SpaceFilesCanvas';
import { useI18n } from '../i18n';
import { ACTIVITY_IMAGE_EXTS, extOfName, normalizeWorkspaceRel } from './activity-helpers';
import { classifyWorkspaceFile } from './file-types';

interface SpaceFsEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  size: number;
  mtimeMs: number;
  ext: string;
}

interface SessionHostRootItem {
  mountName: string;
  name: string;
  hostPath: string;
  containerPath: string;
  client: string;
}

export interface Hi0FilesAppProps {
  initialPath?: string;
  recentOutputs?: LiveWorkspaceOutput[];
  onOpenInPreview: (relPath: string, siblings?: LiveWorkspaceOutput[]) => void;
}

type ActiveScope = 'outputs' | 'dir';
type KindFilter = 'all' | 'image' | 'doc';

function timelineBucket(
  mtimeMs: number,
  todayStartMs: number,
  yesterdayStartMs: number,
  isZh: boolean,
): { id: string; label: string; color: string } {
  if (mtimeMs >= todayStartMs) {
    return { id: 'today', label: isZh ? '今天' : 'Today', color: '#1868c4' };
  }
  if (mtimeMs >= yesterdayStartMs) {
    return { id: 'yesterday', label: isZh ? '昨天' : 'Yesterday', color: '#d97706' };
  }
  return { id: 'earlier', label: isZh ? '更早' : 'Earlier', color: '#6b7280' };
}

function matchesKindFilter(name: string, isDirectory: boolean, kindFilter: KindFilter): boolean {
  if (kindFilter === 'all') return true;
  if (isDirectory) return true;
  const ext = extOfName(name);
  const isImage = ACTIVITY_IMAGE_EXTS.has(ext);
  if (kindFilter === 'image') return isImage;
  // 'doc': readable documents, PDF, HTML, markdown, CSV, code, text (everything non-image previewable)
  if (isImage) return false;
  const cls = classifyWorkspaceFile(name);
  return (
    ext === '.pdf' ||
    ext === '.html' ||
    ext === '.htm' ||
    cls.kind === 'editor' ||
    cls.isCode
  );
}

export function Hi0FilesApp({
  initialPath = '',
  recentOutputs = [],
  onOpenInPreview,
}: Hi0FilesAppProps) {
  const { t, locale } = useI18n();
  const isZh = locale.startsWith('zh');
  const reducedMotion = useReducedMotion() ?? false;

  const initialTrim = initialPath.trim();
  const [scope, setScope] = useState<ActiveScope>(() => {
    if (initialTrim === 'out' || (!initialTrim && recentOutputs.length > 0)) {
      return 'outputs';
    }
    return 'dir';
  });
  const [cwd, setCwd] = useState<string>(() =>
    initialTrim && initialTrim !== 'out' ? normalizeWorkspaceRel(initialTrim) : '',
  );
  const [entries, setEntries] = useState<SpaceFsEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState('');
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [linkedFolders, setLinkedFolders] = useState<LinkedHostFolder[]>([]);
  const [sessionHostRoots, setSessionHostRoots] = useState<SessionHostRootItem[]>([]);

  const filterInputRef = useRef<HTMLInputElement | null>(null);

  const loadLinkedFolders = useCallback(async () => {
    const res = await fetchLinkedFolders();
    if (res.ok) setLinkedFolders(res.linkedFolders);
  }, []);

  const loadSessionHostRoots = useCallback(async () => {
    try {
      const res = await fetch('/api/hostfs/status');
      if (!res.ok) return;
      const data = (await res.json()) as {
        ok?: boolean;
        sessions?: Array<{
          client?: string;
          roots?: Array<{ mountName: string; name: string; hostPath: string; containerPath: string }>;
        }>;
      };
      if (!data.ok || !Array.isArray(data.sessions)) return;
      const seen = new Set<string>();
      const list: SessionHostRootItem[] = [];
      for (const s of data.sessions) {
        const clientName = s.client || 'Agent';
        for (const r of s.roots ?? []) {
          if (!r.mountName || seen.has(r.mountName)) continue;
          seen.add(r.mountName);
          list.push({
            mountName: r.mountName,
            name: r.name || r.mountName,
            hostPath: r.hostPath,
            containerPath: r.containerPath || `/host/${r.mountName}`,
            client: clientName,
          });
        }
      }
      setSessionHostRoots(list);
    } catch {
      // Non-fatal
    }
  }, []);

  const loadDirSeqRef = useRef(0);
  const loadDir = useCallback(async (dirPath: string) => {
    const seq = ++loadDirSeqRef.current;
    setLoading(true);
    try {
      const res = await fetch(`/api/space/ls?path=${encodeURIComponent(dirPath)}`);
      if (seq !== loadDirSeqRef.current) return;
      const data = (await res.json().catch(() => ({ ok: false }))) as {
        ok?: boolean;
        entries?: SpaceFsEntry[];
      };
      if (seq !== loadDirSeqRef.current) return;
      setEntries(res.ok && data.ok && Array.isArray(data.entries) ? data.entries : []);
    } catch {
      if (seq === loadDirSeqRef.current) setEntries([]);
    } finally {
      if (seq === loadDirSeqRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLinkedFolders();
    void loadSessionHostRoots();
    const timer = window.setInterval(() => void loadSessionHostRoots(), 8_000);
    return () => window.clearInterval(timer);
  }, [loadLinkedFolders, loadSessionHostRoots]);

  // React to external openNativeApp('files', targetPath) updates
  useEffect(() => {
    const clean = initialPath.trim();
    if (!clean) return;
    if (clean === 'out') {
      setScope('outputs');
      return;
    }
    setScope('dir');
    setCwd(normalizeWorkspaceRel(clean));
  }, [initialPath]);

  useEffect(() => {
    if (scope === 'dir') {
      void loadDir(cwd);
    }
  }, [scope, cwd, loadDir]);

  const fileOutputs = useMemo(
    () =>
      recentOutputs
        .filter((o) => !o.isDirectory)
        .slice()
        .sort((a, b) => (b.mtimeMs || 0) - (a.mtimeMs || 0)),
    [recentOutputs],
  );

  // Breadcrumbs when drilled inside a subfolder
  const crumbs = useMemo(() => {
    if (scope !== 'dir') return [];
    const parts = cwd.split('/').filter(Boolean);
    if (parts[0] === 'host' && parts[1]) {
      const mountName = parts[1];
      const sessionRoot = sessionHostRoots.find((r) => r.mountName === mountName);
      const list: Array<{ label: string; path: string }> = [
        { label: sessionRoot?.name ?? mountName, path: `host/${mountName}` },
      ];
      let acc = `host/${mountName}`;
      for (const part of parts.slice(2)) {
        acc = `${acc}/${part}`;
        list.push({ label: part, path: acc });
      }
      return list;
    }
    if (parts[0] === 'projects' && parts[1]) {
      const mountName = parts[1];
      const linked = linkedFolders.find((f) => f.mountName === mountName || f.id === mountName);
      const list: Array<{ label: string; path: string }> = [
        { label: linked?.name ?? mountName, path: `projects/${mountName}` },
      ];
      let acc = `projects/${mountName}`;
      for (const part of parts.slice(2)) {
        acc = `${acc}/${part}`;
        list.push({ label: part, path: acc });
      }
      return list;
    }
    const list: Array<{ label: string; path: string }> = [
      { label: t('files.sidebar.workspace'), path: '' },
    ];
    let acc = '';
    for (const part of parts) {
      acc = acc ? `${acc}/${part}` : part;
      list.push({ label: part, path: acc });
    }
    return list;
  }, [cwd, linkedFolders, scope, sessionHostRoots, t]);

  const showFloatingCrumbs = scope === 'dir' && crumbs.length > 1;

  // Keyboard ergonomics: Cmd/Ctrl+F focuses search, Esc clears filter, Backspace goes up folder
  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      const target = ev.target as HTMLElement | null;
      const isEditing =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target?.isContentEditable;

      if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'f') {
        ev.preventDefault();
        filterInputRef.current?.focus();
        filterInputRef.current?.select();
        return;
      }
      if (ev.key === 'Escape' && (filter || kindFilter !== 'all')) {
        setFilter('');
        setKindFilter('all');
        if (document.activeElement === filterInputRef.current) {
          filterInputRef.current?.blur();
        }
        return;
      }
      if (ev.key === 'Backspace' && !isEditing && showFloatingCrumbs) {
        const parent = crumbs[crumbs.length - 2];
        if (parent) {
          ev.preventDefault();
          setCwd(parent.path);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [crumbs, filter, kindFilter, showFloatingCrumbs]);

  // Build unified canvas nodes for the active scope
  const canvasNodes = useMemo<SpaceCanvasNode[]>(() => {
    const q = filter.trim().toLowerCase();
    if (scope === 'outputs') {
      const now = new Date();
      const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      const yesterdayStart = todayStart - 86_400_000;

      const list = fileOutputs.filter((o) => {
        if (!matchesKindFilter(o.name, false, kindFilter)) return false;
        if (!q) return true;
        return o.name.toLowerCase().includes(q) || o.path.toLowerCase().includes(q);
      });

      return list.map((o) => {
        const bucket = timelineBucket(o.mtimeMs || 0, todayStart, yesterdayStart, isZh);
        return {
          path: normalizeWorkspaceRel(o.path),
          name: o.name,
          isDirectory: false,
          size: o.size,
          mtimeMs: o.mtimeMs,
          clusterId: bucket.id,
          clusterLabel: bucket.label,
          clusterColor: bucket.color,
          ownerDisplayName: o.ownerDisplayName,
          ownerColor: o.ownerColor,
        };
      });
    }

    const filtered = entries
      .filter((e) => {
        if (!matchesKindFilter(e.name, e.isDirectory, kindFilter)) return false;
        if (!q) return true;
        return e.name.toLowerCase().includes(q);
      })
      .slice()
      .sort((a, b) => {
        if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
        if (a.isDirectory) return a.name.localeCompare(b.name);
        return (b.mtimeMs || 0) - (a.mtimeMs || 0);
      });

    return filtered.map((e) => ({
      path: normalizeWorkspaceRel(e.path),
      name: e.name,
      isDirectory: e.isDirectory,
      size: e.size,
      mtimeMs: e.mtimeMs,
    }));
  }, [entries, fileOutputs, filter, isZh, kindFilter, scope]);

  // Sibling file list passed to global Quick Look for Left/Right arrow flipping
  const quickLookSiblings = useMemo<LiveWorkspaceOutput[]>(() => {
    return canvasNodes
      .filter((n) => !n.isDirectory)
      .map((n) => ({
        path: n.path,
        name: n.name,
        area: 'out' as const,
        size: n.size,
        mtimeMs: n.mtimeMs,
        isDirectory: false,
        ownerDisplayName: n.ownerDisplayName,
        ownerColor: n.ownerColor,
      }));
  }, [canvasNodes]);

  const activeScopeKey = useMemo(() => {
    if (scope === 'outputs') return 'outputs';
    if (cwd.startsWith('host/')) {
      const mount = cwd.split('/')[1];
      return `host:${mount}`;
    }
    if (cwd.startsWith('projects/')) {
      const mount = cwd.split('/')[1];
      return `projects:${mount}`;
    }
    return 'workspace';
  }, [cwd, scope]);

  const activeFinderPath = scope === 'outputs' ? '' : cwd;

  const handleOpenFolder = useCallback((relPath: string) => {
    setFilter('');
    setScope('dir');
    setCwd(normalizeWorkspaceRel(relPath));
  }, []);

  const handleOpenFile = useCallback(
    (node: SpaceCanvasNode) => {
      const rel = normalizeWorkspaceRel(node.path);
      const cls = classifyWorkspaceFile(node.name);
      if (
        cls.kind === 'video' ||
        cls.kind === 'archive' ||
        cls.kind === 'installer' ||
        cls.kind === 'binary'
      ) {
        void openInFinder(rel);
        return;
      }
      onOpenInPreview(rel, quickLookSiblings);
    },
    [onOpenInPreview, quickLookSiblings],
  );

  const springThumb = reducedMotion
    ? { duration: 0 }
    : { type: 'spring' as const, stiffness: 460, damping: 34, mass: 0.72 };

  return (
    <AppWelcomeGate appId="files">
      <div className="hi0-files-canvas-shell">
        {/* Top Minimal Scope, Kind Filter & Finder Bar */}
        <header className="hi0-files-topbar">
          <LayoutGroup id="hi0-files-scope-tabs">
            <div className="hi0-files-scopes" role="tablist" aria-label={isZh ? '文件范围' : 'File scope'}>
              <button
                type="button"
                role="tab"
                aria-selected={activeScopeKey === 'outputs'}
                className="hi0-files-scope-tab"
                data-active={activeScopeKey === 'outputs'}
                onClick={() => {
                  setFilter('');
                  setScope('outputs');
                }}
              >
                {activeScopeKey === 'outputs' ? (
                  <motion.span
                    layoutId="hi0-files-scope-thumb"
                    className="hi0-files-scope-tab__thumb"
                    transition={springThumb}
                    aria-hidden="true"
                  />
                ) : null}
                <span className="hi0-files-scope-tab__inner">
                  <LayoutGrid size={13} aria-hidden="true" />
                  <span>{isZh ? '空间产出' : 'Outputs'}</span>
                  {fileOutputs.length > 0 ? (
                    <span className="hi0-files-scope-count">{fileOutputs.length}</span>
                  ) : null}
                </span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeScopeKey === 'workspace'}
                className="hi0-files-scope-tab"
                data-active={activeScopeKey === 'workspace'}
                onClick={() => {
                  setFilter('');
                  setScope('dir');
                  setCwd('');
                }}
              >
                {activeScopeKey === 'workspace' ? (
                  <motion.span
                    layoutId="hi0-files-scope-thumb"
                    className="hi0-files-scope-tab__thumb"
                    transition={springThumb}
                    aria-hidden="true"
                  />
                ) : null}
                <span className="hi0-files-scope-tab__inner">
                  <HardDrive size={13} aria-hidden="true" />
                  <span>{t('files.sidebar.workspace')}</span>
                </span>
              </button>

              {sessionHostRoots.map((root) => {
                const key = `host:${root.mountName}`;
                const active = activeScopeKey === key;
                return (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className="hi0-files-scope-tab"
                    data-active={active}
                    title={`${root.client} · ${root.hostPath}`}
                    onClick={() => {
                      setFilter('');
                      setScope('dir');
                      setCwd(`host/${root.mountName}`);
                    }}
                  >
                    {active ? (
                      <motion.span
                        layoutId="hi0-files-scope-thumb"
                        className="hi0-files-scope-tab__thumb"
                        transition={springThumb}
                        aria-hidden="true"
                      />
                    ) : null}
                    <span className="hi0-files-scope-tab__inner">
                      <Globe size={12.5} aria-hidden="true" />
                      <span>{root.name}</span>
                      <span className="hi0-files-scope-count">{root.client}</span>
                    </span>
                  </button>
                );
              })}

              {linkedFolders.map((folder) => {
                const key = `projects:${folder.mountName}`;
                const active = activeScopeKey === key;
                return (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className="hi0-files-scope-tab"
                    data-active={active}
                    title={folder.hostPath}
                    onClick={() => {
                      setFilter('');
                      setScope('dir');
                      setCwd(`projects/${folder.mountName}`);
                    }}
                  >
                    {active ? (
                      <motion.span
                        layoutId="hi0-files-scope-thumb"
                        className="hi0-files-scope-tab__thumb"
                        transition={springThumb}
                        aria-hidden="true"
                      />
                    ) : null}
                    <span className="hi0-files-scope-tab__inner">
                      <Link2 size={12.5} aria-hidden="true" />
                      <span>{folder.name}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </LayoutGroup>

          <div className="hi0-files-topbar-right">
            <div className="hi0-files-kind-seg" role="group" aria-label={isZh ? '按类型筛选' : 'Filter by type'}>
              {(
                [
                  { id: 'all', label: isZh ? '全部' : 'All' },
                  { id: 'image', label: isZh ? '图片' : 'Images' },
                  { id: 'doc', label: isZh ? '文档' : 'Docs' },
                ] as const
              ).map((k) => (
                <button
                  key={k.id}
                  type="button"
                  className="hi0-files-kind-btn"
                  data-active={kindFilter === k.id}
                  onClick={() => setKindFilter(k.id)}
                >
                  {k.label}
                </button>
              ))}
            </div>

            <input
              ref={filterInputRef}
              type="search"
              className="hi0-napp-input"
              style={{ width: 132, height: 28 }}
              aria-label={t('files.filterPlaceholder')}
              placeholder={t('files.filterPlaceholder')}
              value={filter}
              onChange={(ev) => setFilter(ev.target.value)}
            />
            {scope === 'dir' ? (
              <button
                type="button"
                className="hi0-napp-btn"
                style={{ height: 28 }}
                title={t('common.refresh')}
                aria-label={t('common.refresh')}
                onClick={() => void loadDir(cwd)}
              >
                <RefreshCw size={12.5} aria-hidden="true" />
              </button>
            ) : null}
            <button
              type="button"
              className="hi0-files-finder-btn"
              title={t('files.openInFinder')}
              onClick={() => void openInFinder(activeFinderPath)}
            >
              <FolderOpen size={13} aria-hidden="true" />
              <span>{isZh ? '在 Finder 打开' : 'Finder'}</span>
            </button>
          </div>
        </header>

        {/* Full-Bleed Infinite Spatial Canvas */}
        <div style={{ position: 'relative', flex: 1, minHeight: 0, overflow: 'hidden' }}>
          {showFloatingCrumbs ? (
            <nav className="hi0-sfc-crumbs-float" aria-label={t('files.crumbsAria')}>
              <button
                type="button"
                className="hi0-sfc-crumb-btn"
                title={isZh ? '返回上一级 (Backspace)' : 'Up one level (Backspace)'}
                aria-label={isZh ? '返回上一级' : 'Up one level'}
                onClick={() => {
                  const parent = crumbs[crumbs.length - 2];
                  if (parent) setCwd(parent.path);
                }}
              >
                <ArrowLeft size={12.5} aria-hidden="true" />
              </button>
              {crumbs.map((c, idx) => {
                const isLast = idx === crumbs.length - 1;
                return (
                  <span
                    key={c.path || 'root'}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 1 }}
                  >
                    {idx > 0 ? (
                      <ChevronRight size={11.5} style={{ opacity: 0.45 }} aria-hidden="true" />
                    ) : null}
                    <button
                      type="button"
                      className="hi0-sfc-crumb-btn"
                      data-current={isLast}
                      onClick={() => setCwd(c.path)}
                    >
                      {c.label}
                    </button>
                  </span>
                );
              })}
            </nav>
          ) : null}

          <SpaceFilesCanvas
            viewKey={`${scope}:${cwd}:${kindFilter}`}
            nodes={canvasNodes}
            loading={scope === 'dir' && loading}
            topInset={showFloatingCrumbs ? 38 : 0}
            emptyLabel={
              filter.trim() || kindFilter !== 'all'
                ? isZh
                  ? '没有匹配的文件'
                  : 'No matching files'
                : scope === 'outputs'
                  ? isZh
                    ? 'Agent 生成的文件会自动铺展在这里'
                    : 'Files created by agents appear here'
                  : t('files.emptyFolder')
            }
            onOpenFolder={handleOpenFolder}
            onOpenFile={handleOpenFile}
            onOpenInFinder={() => void openInFinder(activeFinderPath)}
          />
        </div>
      </div>
    </AppWelcomeGate>
  );
}
