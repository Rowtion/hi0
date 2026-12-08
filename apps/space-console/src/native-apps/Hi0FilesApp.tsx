import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Check,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  File,
  FileArchive,
  FileAudio,
  FileCode2,
  FileImage,
  FileText,
  FileVideo,
  Folder,
  FolderOpen,
  FolderPlus,
  Globe,
  HardDrive,
  Link2,
  Package,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import {
  addLinkedFolder,
  fetchLinkedFolders,
  openInFinder,
  removeLinkedFolder,
  type LinkedHostFolder,
} from '../chat/space-types';
import {
  AUDIO_EXTS,
  classifyWorkspaceFile,
  IMAGE_EXTS,
  VIDEO_EXTS,
} from './file-types';
import { AppWelcomeGate } from '../components/AppWelcomeGate';
import { useI18n, type MessageKey } from '../i18n';

interface SpaceFsEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  size: number;
  mtimeMs: number;
  ext: string;
}

interface SpaceTrashItem {
  id: string;
  name: string;
  originalPath: string;
  isDirectory: boolean;
  size: number;
  ext: string;
  deletedAt: string;
}

interface FilesNotice {
  id: string;
  message: string;
  tone?: 'neutral' | 'success' | 'warning';
  undoTrashId?: string;
  openDirPath?: string;
  showTrashLink?: boolean;
}

export interface Hi0FilesAppProps {
  initialPath?: string;
  onOpenInPreview: (relPath: string) => void;
  onOpenInBrowser?: (workspacePath: string) => void;
}

const SIDEBAR_ROOTS: Array<{ path: string; labelKey: MessageKey; icon: ReactNode }> = [
  { path: '', labelKey: 'files.sidebar.workspace', icon: <HardDrive size={14} aria-hidden="true" /> },
  { path: 'out', labelKey: 'files.sidebar.outputs', icon: <Package size={14} aria-hidden="true" /> },
  { path: 'downloads', labelKey: 'files.sidebar.downloads', icon: <Download size={14} aria-hidden="true" /> },
  { path: 'notes', labelKey: 'files.sidebar.notes', icon: <FileText size={14} aria-hidden="true" /> },
];

interface SessionHostRootItem {
  mountName: string;
  name: string;
  hostPath: string;
  containerPath: string;
  client: string;
}

const PROTECTED_ROOT_NAMES = new Set([
  '.hi0',
  'downloads',
  'input',
  'notes',
  'out',
]);

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function entryIcon(name: string, isDirectory: boolean) {
  if (isDirectory) return <Folder size={15} color="#4ea1ff" aria-hidden="true" />;
  const cls = classifyWorkspaceFile(name);
  if (cls.kind === 'installer') return <Package size={15} color="#7c8cff" aria-hidden="true" />;
  if (cls.kind === 'archive') return <FileArchive size={15} color="#e59a28" aria-hidden="true" />;
  if (IMAGE_EXTS.has(cls.ext)) return <FileImage size={15} color="#34c769" aria-hidden="true" />;
  if (VIDEO_EXTS.has(cls.ext)) return <FileVideo size={15} color="#ec6c9c" aria-hidden="true" />;
  if (AUDIO_EXTS.has(cls.ext)) return <FileAudio size={15} color="#26b9a6" aria-hidden="true" />;
  if (cls.isCode) return <FileCode2 size={15} color="#a86cf8" aria-hidden="true" />;
  if (cls.kind === 'editor' || cls.ext === '.pdf' || cls.ext === '.csv' || cls.ext === '.tsv') {
    return <FileText size={15} color="#6b9cf5" aria-hidden="true" />;
  }
  return <File size={15} color="#8f97a8" aria-hidden="true" />;
}

export function Hi0FilesApp({
  initialPath = '',
  onOpenInPreview,
  onOpenInBrowser,
}: Hi0FilesAppProps) {
  const { t, tp, locale, formatDate: formatLocaleDate } = useI18n();
  const isZh = locale.startsWith('zh');
  const [viewMode, setViewMode] = useState<'browse' | 'trash'>('browse');
  const [cwd, setCwd] = useState(() => initialPath.trim());
  const [entries, setEntries] = useState<SpaceFsEntry[]>([]);
  const [trashItems, setTrashItems] = useState<SpaceTrashItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');

  // Inline confirmation & non-text file action drawer states (zero modal popups)
  const [pendingDeletePath, setPendingDeletePath] = useState<string | null>(null);
  const [pendingPurgeId, setPendingPurgeId] = useState<string | null>(null);
  const [confirmEmptyTrash, setConfirmEmptyTrash] = useState(false);
  const [expandedFilePath, setExpandedFilePath] = useState<string | null>(null);
  const [busyPath, setBusyPath] = useState<string | null>(null);
  const [copiedPath, setCopiedPath] = useState<string | null>(null);
  const [notice, setNotice] = useState<FilesNotice | null>(null);
  const [linkedFolders, setLinkedFolders] = useState<LinkedHostFolder[]>([]);
  const [sessionHostRoots, setSessionHostRoots] = useState<SessionHostRootItem[]>([]);
  const [linkingHostFolder, setLinkingHostFolder] = useState(false);
  const [addingHostPath, setAddingHostPath] = useState(false);
  const [hostPathDraft, setHostPathDraft] = useState('');
  const [confirmUnlinkId, setConfirmUnlinkId] = useState<string | null>(null);

  const formatEntryDate = useCallback(
    (ms: number): string => {
      if (!ms || !Number.isFinite(ms)) return '';
      return formatLocaleDate(ms, {
        month: 'numeric',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      });
    },
    [formatLocaleDate],
  );

  const loadLinkedFolders = useCallback(async () => {
    const res = await fetchLinkedFolders();
    if (res.ok) {
      setLinkedFolders(res.linkedFolders);
    }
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
      // Ignore transient refresh errors
    }
  }, []);

  const loadTrash = useCallback(async () => {
    try {
      const res = await fetch('/api/space/trash');
      if (!res.ok) return;
      const data = (await res.json().catch(() => ({ ok: false }))) as {
        ok?: boolean;
        items?: SpaceTrashItem[];
      };
      if (data.ok && Array.isArray(data.items)) {
        setTrashItems(data.items);
      }
    } catch {
      // Ignore transient trash refresh errors
    }
  }, []);

  const loadDirSeqRef = useRef(0);

  const loadDir = useCallback(async (dirPath: string) => {
    const seq = ++loadDirSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/space/ls?path=${encodeURIComponent(dirPath)}`);
      if (seq !== loadDirSeqRef.current) return;
      const data = (await res.json().catch(() => ({ ok: false }))) as {
        ok?: boolean;
        entries?: SpaceFsEntry[];
        error?: string;
      };
      if (seq !== loadDirSeqRef.current) return;
      if (!res.ok || !data.ok) {
        if (dirPath && res.status === 404) {
          setEntries([]);
          return;
        }
        setError(data.error ?? t('files.error.readDir'));
        return;
      }
      setEntries(Array.isArray(data.entries) ? data.entries : []);
    } catch {
      if (seq !== loadDirSeqRef.current) return;
      setError(t('files.error.connectService'));
    } finally {
      if (seq === loadDirSeqRef.current) {
        setLoading(false);
      }
    }
  }, [t]);

  useEffect(() => {
    void loadTrash();
    void loadLinkedFolders();
    void loadSessionHostRoots();
    const timer = window.setInterval(() => {
      void loadSessionHostRoots();
    }, 8_000);
    return () => window.clearInterval(timer);
  }, [loadTrash, loadLinkedFolders, loadSessionHostRoots]);

  useEffect(() => {
    if (initialPath && initialPath.trim().length > 0) {
      setViewMode('browse');
      setCwd(initialPath.trim());
    }
  }, [initialPath]);

  useEffect(() => {
    if (viewMode === 'browse') {
      setPendingDeletePath(null);
      setExpandedFilePath(null);
      void loadDir(cwd);
    } else if (viewMode === 'trash') {
      setPendingPurgeId(null);
      setConfirmEmptyTrash(false);
      setLoading(true);
      void loadTrash().finally(() => setLoading(false));
    }
  }, [viewMode, cwd, loadDir, loadTrash]);

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setPendingDeletePath(null);
        setPendingPurgeId(null);
        setConfirmEmptyTrash(false);
        setExpandedFilePath(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const filteredEntries = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter((e) => e.name.toLowerCase().includes(q));
  }, [entries, filter]);

  const filteredTrash = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return trashItems;
    return trashItems.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.originalPath.toLowerCase().includes(q),
    );
  }, [trashItems, filter]);

  const crumbs = useMemo(() => {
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
    const list: Array<{ label: string; path: string }> = [{ label: t('files.sidebar.workspace'), path: '' }];
    let acc = '';
    for (const part of parts) {
      acc = acc ? `${acc}/${part}` : part;
      list.push({ label: part, path: acc });
    }
    return list;
  }, [cwd, linkedFolders, sessionHostRoots, t]);

  const pushNotice = useCallback((next: Omit<FilesNotice, 'id'>) => {
    setNotice({ id: `${Date.now()}`, ...next });
  }, []);

  const handleOpenEntry = (entry: SpaceFsEntry) => {
    setPendingDeletePath(null);
    if (entry.isDirectory) {
      setExpandedFilePath(null);
      setCwd(entry.path);
      return;
    }
    const cls = classifyWorkspaceFile(entry.name);
    if (cls.kind === 'video') {
      setExpandedFilePath(null);
      void openInFinder(entry.path);
      return;
    }
    if (cls.kind === 'browser') {
      setExpandedFilePath(null);
      const workspacePath = `/workspace/${entry.path.replace(/^\/+/, '')}`;
      if (onOpenInBrowser) {
        onOpenInBrowser(workspacePath);
      } else {
        void fetch('/api/workspace/open', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ path: workspacePath }),
        }).catch(() => null);
      }
      return;
    }
    if (cls.kind === 'preview' || cls.kind === 'editor') {
      setExpandedFilePath(null);
      onOpenInPreview(entry.path);
      return;
    }
    // Archives, Linux installers (.deb / .AppImage / .tar.*), and binary files:
    // Never send to text editor — expand inline action bar instead.
    setExpandedFilePath((cur) => (cur === entry.path ? null : entry.path));
  };

  const handleCreateFolder = async () => {
    const name = newFolderName.trim().replace(/[/\\]+/g, '');
    if (!name) return;
    const targetPath = cwd ? `${cwd}/${name}` : name;
    setError(null);
    try {
      const res = await fetch('/api/space/mkdir', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: targetPath }),
      });
      const data = (await res.json().catch(() => ({ ok: false }))) as {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setError(data.error ?? t('files.error.readDir'));
        return;
      }
      setNewFolderName('');
      setCreatingFolder(false);
      void loadDir(cwd);
    } catch {
      setError(t('files.error.connectService'));
    }
  };

  const handleMoveToTrash = async (entry: SpaceFsEntry) => {
    setPendingDeletePath(null);
    if (expandedFilePath === entry.path) setExpandedFilePath(null);
    try {
      const res = await fetch(`/api/space/entry?path=${encodeURIComponent(entry.path)}`, {
        method: 'DELETE',
      });
      const data = (await res.json().catch(() => ({ ok: false }))) as {
        ok?: boolean;
        item?: SpaceTrashItem;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        pushNotice({ message: data.error ?? t('files.error.moveToTrash'), tone: 'warning' });
        return;
      }
      void loadDir(cwd);
      void loadTrash();
      pushNotice({
        message: t('files.notice.movedToTrash', { name: entry.name }),
        tone: 'neutral',
        undoTrashId: data.item?.id,
        showTrashLink: true,
      });
    } catch {
      pushNotice({ message: t('files.error.connectService'), tone: 'warning' });
    }
  };

  const handleRestoreTrash = async (id: string, displayName?: string) => {
    try {
      const res = await fetch('/api/space/trash/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      const data = (await res.json().catch(() => ({ ok: false }))) as {
        ok?: boolean;
        restoredPath?: string;
        item?: SpaceTrashItem;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        pushNotice({ message: data.error ?? t('files.error.restore'), tone: 'warning' });
        return;
      }
      await loadTrash();
      if (viewMode === 'browse') {
        void loadDir(cwd);
      }
      pushNotice({
        message: t('files.notice.restored', {
          name: displayName ?? data.item?.name ?? '',
          path: data.restoredPath ?? '',
        }),
        tone: 'success',
      });
    } catch {
      pushNotice({ message: t('files.error.restore'), tone: 'warning' });
    }
  };

  const handlePurgeTrashItem = async (item: SpaceTrashItem) => {
    setPendingPurgeId(null);
    try {
      const res = await fetch(`/api/space/trash?id=${encodeURIComponent(item.id)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        pushNotice({ message: t('files.error.purge'), tone: 'warning' });
        return;
      }
      await loadTrash();
      pushNotice({ message: t('files.notice.purged', { name: item.name }), tone: 'neutral' });
    } catch {
      pushNotice({ message: t('files.error.purge'), tone: 'warning' });
    }
  };

  const handleEmptyTrash = async () => {
    setConfirmEmptyTrash(false);
    try {
      const res = await fetch('/api/space/trash?all=1', { method: 'DELETE' });
      if (!res.ok) {
        pushNotice({ message: t('files.error.emptyTrash'), tone: 'warning' });
        return;
      }
      await loadTrash();
      pushNotice({ message: t('files.notice.emptiedTrash'), tone: 'neutral' });
    } catch {
      pushNotice({ message: t('files.error.emptyTrash'), tone: 'warning' });
    }
  };

  const handleExtractArchive = async (entry: SpaceFsEntry) => {
    setBusyPath(entry.path);
    try {
      const res = await fetch('/api/space/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: entry.path }),
      });
      const data = (await res.json().catch(() => ({ ok: false }))) as {
        ok?: boolean;
        extractedPath?: string;
        entryCount?: number;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        pushNotice({ message: data.error ?? t('files.error.extract'), tone: 'warning' });
        return;
      }
      setExpandedFilePath(null);
      await loadDir(cwd);
      pushNotice({
        message: t('files.notice.extracted', { path: data.extractedPath ?? '' }),
        tone: 'success',
        openDirPath: data.extractedPath,
      });
    } catch {
      pushNotice({ message: t('files.error.extractService'), tone: 'warning' });
    } finally {
      setBusyPath(null);
    }
  };

  const handleInstallLinuxFile = async (entry: SpaceFsEntry) => {
    setBusyPath(entry.path);
    try {
      const res = await fetch('/api/space/install-file', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: entry.path }),
      });
      const data = (await res.json().catch(() => ({ ok: false }))) as {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        pushNotice({ message: data.error ?? t('files.error.installer'), tone: 'warning' });
        return;
      }
      setExpandedFilePath(null);
      pushNotice({ message: t('files.notice.installerStarted', { name: entry.name }), tone: 'success' });
    } catch {
      pushNotice({ message: t('files.error.installerUnavailable'), tone: 'warning' });
    } finally {
      setBusyPath(null);
    }
  };

  const handleCopyPath = (relPath: string) => {
    const full =
      relPath.startsWith('projects/') || relPath.startsWith('host/')
        ? `/${relPath}`
        : `/workspace/${relPath}`;
    void navigator.clipboard?.writeText(full).catch(() => {});
    setCopiedPath(relPath);
    window.setTimeout(() => {
      setCopiedPath((cur) => (cur === relPath ? null : cur));
    }, 1500);
  };

  const submitLinkHostFolder = async (rawPath: string) => {
    const clean = rawPath.trim();
    if (!clean) return;
    setLinkingHostFolder(true);
    const res = await addLinkedFolder(clean);
    setLinkingHostFolder(false);
    if (!res.ok) {
      pushNotice({ message: res.error ?? t('files.error.shareHostFolder'), tone: 'warning' });
      return;
    }
    setAddingHostPath(false);
    setHostPathDraft('');
    if (res.linkedFolders) {
      setLinkedFolders(res.linkedFolders);
    } else {
      void loadLinkedFolders();
    }
    setViewMode('browse');
    if (res.spaceRelPath !== undefined) {
      setCwd(res.spaceRelPath);
    }
    const folderName = res.folder?.name ?? t('files.notice.hostFolderFallback');
    pushNotice({
      message: res.alreadyInSpace
        ? t('files.notice.alreadyInSpace')
        : res.reloaded
          ? t('files.notice.sharedReloaded', { name: folderName })
          : t('files.notice.shared', { name: folderName }),
      tone: 'success',
    });
  };

  const handleAddHostFolderClick = async () => {
    if (linkingHostFolder) return;
    if (window.hi0Native?.pickFolder) {
      try {
        const picked = await window.hi0Native.pickFolder();
        if (picked) {
          await submitLinkHostFolder(picked);
        }
        return;
      } catch {
        // Fall through to inline input
      }
    }
    setAddingHostPath((v) => !v);
  };

  const handleUnlinkHostFolder = async (folder: LinkedHostFolder) => {
    setConfirmUnlinkId(null);
    setLinkingHostFolder(true);
    const res = await removeLinkedFolder(folder.id);
    setLinkingHostFolder(false);
    if (!res.ok) {
      pushNotice({ message: res.error ?? t('files.error.unshare'), tone: 'warning' });
      return;
    }
    if (res.linkedFolders) {
      setLinkedFolders(res.linkedFolders);
    } else {
      void loadLinkedFolders();
    }
    if (cwd === `projects/${folder.mountName}` || cwd.startsWith(`projects/${folder.mountName}/`)) {
      setCwd('');
    }
  };

  return (
    <AppWelcomeGate appId="files">
    <div className="hi0-napp-split">
      <aside className="hi0-napp-side" aria-label={t('files.sidebar.quickAccessAria')}>
        <div className="hi0-napp-side__head">
          <span>{isZh ? 'Hi0 空间' : 'Hi0 Space'}</span>
        </div>
        {SIDEBAR_ROOTS.map((root) => {
          const active =
            viewMode === 'browse' &&
            (cwd === root.path || (root.path !== '' && cwd.startsWith(`${root.path}/`)));
          return (
            <button
              key={root.path || 'root'}
              type="button"
              className="hi0-napp-side__item"
              data-active={active}
              onClick={() => {
                setViewMode('browse');
                setCwd(root.path);
              }}
            >
              {root.icon}
              <span>{t(root.labelKey)}</span>
            </button>
          );
        })}

        <div className="hi0-napp-side__sep" />

        <div className="hi0-napp-side__head">
          <span>{isZh ? '本机目录' : 'Host Folders'}</span>
          <button
            type="button"
            className="hi0-napp-side__add"
            title={t('files.sidebar.shareHostFolderTitle')}
            aria-label={t('files.sidebar.shareHostFolderAria')}
            disabled={linkingHostFolder}
            onClick={() => void handleAddHostFolderClick()}
          >
            <Plus size={12.5} aria-hidden="true" />
          </button>
        </div>

        {addingHostPath ? (
          <form
            className="hi0-napp-side__link-form"
            onSubmit={(ev) => {
              ev.preventDefault();
              void submitLinkHostFolder(hostPathDraft);
            }}
          >
            <input
              type="text"
              className="hi0-napp-input"
              aria-label={t('files.sidebar.addHostFolder')}
              placeholder="~/Projects/app"
              value={hostPathDraft}
              autoFocus
              onChange={(ev) => setHostPathDraft(ev.target.value)}
            />
            <div className="hi0-napp-side__link-actions">
              <button
                type="submit"
                className="hi0-napp-btn hi0-napp-btn--primary hi0-napp-btn--xs"
                disabled={linkingHostFolder}
              >
                {linkingHostFolder ? t('files.sidebar.linking') : t('files.sidebar.share')}
              </button>
              <button
                type="button"
                className="hi0-napp-btn hi0-napp-btn--xs"
                onClick={() => setAddingHostPath(false)}
              >
                {t('common.cancel')}
              </button>
            </div>
          </form>
        ) : null}

        {sessionHostRoots.map((root) => {
          const folderPath = `host/${root.mountName}`;
          const active =
            viewMode === 'browse' &&
            (cwd === folderPath || cwd.startsWith(`${folderPath}/`));
          return (
            <button
              key={`session-${root.mountName}`}
              type="button"
              className="hi0-napp-side__item"
              data-active={active}
              title={`${root.client} · ${root.hostPath}`}
              onClick={() => {
                setViewMode('browse');
                setCwd(folderPath);
              }}
            >
              <Globe size={13.5} aria-hidden="true" />
              <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {root.name}
              </span>
              <span className="hi0-files-badge">{root.client}</span>
            </button>
          );
        })}

        {linkedFolders.map((folder) => {
          const folderPath = `projects/${folder.mountName}`;
          const active =
            viewMode === 'browse' &&
            (cwd === folderPath || cwd.startsWith(`${folderPath}/`));
          const confirming = confirmUnlinkId === folder.id;
          return (
            <div
              key={folder.id}
              className="hi0-napp-side__linked-row"
              data-active={active}
              title={folder.hostPath}
            >
              <button
                type="button"
                className="hi0-napp-side__item hi0-napp-side__item--linked"
                data-active={active}
                onClick={() => {
                  setViewMode('browse');
                  setCwd(folderPath);
                }}
              >
                <Link2 size={13.5} aria-hidden="true" />
                <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {folder.name}
                </span>
              </button>
              {confirming ? (
                <button
                  type="button"
                  className="hi0-napp-side__unlink-confirm"
                  disabled={linkingHostFolder}
                  onClick={() => void handleUnlinkHostFolder(folder)}
                >
                  {t('files.sidebar.unshare')}
                </button>
              ) : (
                <button
                  type="button"
                  className="hi0-napp-side__unlink"
                  title={t('files.sidebar.unshareTitle')}
                  aria-label={t('files.sidebar.unshareAria', { name: folder.name })}
                  onClick={() => setConfirmUnlinkId(folder.id)}
                >
                  <X size={11.5} aria-hidden="true" />
                </button>
              )}
            </div>
          );
        })}

        <div className="hi0-napp-side__sep" />

        <button
          type="button"
          className="hi0-napp-side__item"
          data-active={viewMode === 'trash'}
          onClick={() => setViewMode('trash')}
        >
          <Trash2 size={14} aria-hidden="true" />
          <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {t('files.sidebar.trash')}
          </span>
          {trashItems.length > 0 ? (
            <span className="hi0-files-badge">{trashItems.length}</span>
          ) : null}
        </button>
      </aside>

      <div className="hi0-napp-main">
        {viewMode === 'browse' ? (
          <>
            <div className="hi0-napp-toolbar">
              <div className="hi0-files-crumbs" aria-label={t('files.crumbsAria')}>
                {crumbs.map((c, idx) => (
                  <span key={c.path || 'root'} style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                    {idx > 0 ? <ChevronRight size={12} aria-hidden="true" /> : null}
                    <button
                      type="button"
                      className="hi0-files-crumb"
                      onClick={() => setCwd(c.path)}
                    >
                      {c.label}
                    </button>
                  </span>
                ))}
              </div>

              <input
                type="text"
                className="hi0-napp-input"
                style={{ width: 130 }}
                aria-label={t('files.filterPlaceholder')}
                placeholder={t('files.filterPlaceholder')}
                value={filter}
                onChange={(ev) => setFilter(ev.target.value)}
              />
              <button
                type="button"
                className="hi0-napp-btn"
                title={t('files.newFolder')}
                aria-label={t('files.newFolder')}
                onClick={() => setCreatingFolder((v) => !v)}
              >
                <FolderPlus size={13} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="hi0-napp-btn"
                title={t('files.openInFinder')}
                aria-label={t('files.openInFinder')}
                onClick={() => void openInFinder(cwd || undefined)}
              >
                <ExternalLink size={12.5} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="hi0-napp-btn"
                title={t('common.refresh')}
                aria-label={t('common.refresh')}
                onClick={() => {
                  void loadDir(cwd);
                  void loadTrash();
                }}
              >
                <RefreshCw size={12.5} className={loading ? 'hi0-spin' : undefined} aria-hidden="true" />
              </button>
            </div>

            {creatingFolder ? (
              <form
                className="hi0-napp-toolbar"
                onSubmit={(ev) => {
                  ev.preventDefault();
                  void handleCreateFolder();
                }}
              >
                <input
                  type="text"
                  className="hi0-napp-input"
                  style={{ flex: 1 }}
                  aria-label={t('files.newFolderPlaceholder')}
                  placeholder={t('files.newFolderPlaceholder')}
                  value={newFolderName}
                  autoFocus
                  onChange={(ev) => setNewFolderName(ev.target.value)}
                />
                <button type="submit" className="hi0-napp-btn hi0-napp-btn--primary">
                  {t('common.create')}
                </button>
                <button
                  type="button"
                  className="hi0-napp-btn"
                  onClick={() => setCreatingFolder(false)}
                >
                  {t('common.cancel')}
                </button>
              </form>
            ) : null}

            <div className="hi0-files-list">
              {error ? (
                <div className="hi0-macset__empty">{error}</div>
              ) : filteredEntries.length === 0 ? (
                <div className="hi0-macset__empty">{loading ? t('files.reading') : t('files.emptyFolder')}</div>
              ) : (
                filteredEntries.map((entry) => {
                  const isProtectedRoot =
                    entry.isDirectory && !cwd && PROTECTED_ROOT_NAMES.has(entry.name);
                  const isConfirmingDelete = pendingDeletePath === entry.path;
                  const isExpanded = expandedFilePath === entry.path;
                  const cls = entry.isDirectory ? null : classifyWorkspaceFile(entry.name);
                  const isBusy = busyPath === entry.path;

                  return (
                    <div key={entry.path} className="hi0-files-item">
                      <div
                        className="hi0-files-row"
                        data-expanded={isExpanded}
                        data-confirming={isConfirmingDelete}
                        role="button"
                        tabIndex={0}
                        onClick={() => handleOpenEntry(entry)}
                        onKeyDown={(ev) => {
                          if (ev.key === 'Enter' || ev.key === ' ') {
                            ev.preventDefault();
                            handleOpenEntry(entry);
                          }
                        }}
                      >
                        <span className="hi0-files-row__name">
                          {entryIcon(entry.name, entry.isDirectory)}
                          <span className="hi0-files-row__label">{entry.name}</span>
                        </span>
                        <span className="hi0-files-row__meta">
                          {entry.isDirectory ? t('files.folderKind') : formatSize(entry.size)}
                        </span>
                        <span className="hi0-files-row__meta">{formatEntryDate(entry.mtimeMs)}</span>
                        {isProtectedRoot ? (
                          <span style={{ width: 24, flexShrink: 0 }} aria-hidden="true" />
                        ) : isConfirmingDelete ? (
                          <span
                            className="hi0-files-inline-confirm"
                            onClick={(ev) => ev.stopPropagation()}
                          >
                            <button
                              type="button"
                              className="hi0-napp-btn hi0-napp-btn--danger hi0-napp-btn--xs"
                              onClick={() => void handleMoveToTrash(entry)}
                            >
                              {t('files.moveToTrash')}
                            </button>
                            <button
                              type="button"
                              className="hi0-napp-btn hi0-napp-btn--xs"
                              onClick={() => setPendingDeletePath(null)}
                            >
                              {t('common.cancel')}
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            className="hi0-macset__pkg-del"
                            title={t('files.moveToTrashTitle', { name: entry.name })}
                            aria-label={t('files.moveToTrashAria', { name: entry.name })}
                            onClick={(ev) => {
                              ev.stopPropagation();
                              setPendingDeletePath(entry.path);
                            }}
                          >
                            <Trash2 size={12} aria-hidden="true" />
                          </button>
                        )}
                      </div>

                      {isExpanded && cls ? (
                        <div className="hi0-files-drawer" role="region" aria-label={t('files.entryActionsAria', { name: entry.name })}>
                          <span className="hi0-files-drawer__tag">
                            {cls.label} · {formatSize(entry.size)}
                          </span>
                          <div className="hi0-files-drawer__actions">
                            {cls.canInstallInHi0 ? (
                              <button
                                type="button"
                                className="hi0-napp-btn hi0-napp-btn--primary hi0-napp-btn--xs"
                                disabled={isBusy}
                                onClick={() => void handleInstallLinuxFile(entry)}
                              >
                                <Package size={12} aria-hidden="true" />
                                <span>{isBusy ? t('files.processing') : t('files.installToHi0')}</span>
                              </button>
                            ) : null}
                            {cls.canExtract ? (
                              <button
                                type="button"
                                className="hi0-napp-btn hi0-napp-btn--xs"
                                disabled={isBusy}
                                onClick={() => void handleExtractArchive(entry)}
                              >
                                <FileArchive size={12} aria-hidden="true" />
                                <span>{isBusy ? t('files.extracting') : t('files.extractHere')}</span>
                              </button>
                            ) : null}
                            <button
                              type="button"
                              className="hi0-napp-btn hi0-napp-btn--xs"
                              onClick={() => void openInFinder(entry.path)}
                            >
                              <FolderOpen size={12} aria-hidden="true" />
                              <span>{t('files.revealInFinder')}</span>
                            </button>
                            <button
                              type="button"
                              className="hi0-napp-btn hi0-napp-btn--xs"
                              onClick={() => handleCopyPath(entry.path)}
                            >
                              {copiedPath === entry.path ? (
                                <Check size={12} aria-hidden="true" />
                              ) : (
                                <Copy size={12} aria-hidden="true" />
                              )}
                              <span>{copiedPath === entry.path ? t('common.copied') : t('files.copyPath')}</span>
                            </button>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  );
                })
              )}
            </div>
          </>
        ) : (
          <>
            <div className="hi0-napp-toolbar">
              <span className="hi0-files-trash-title">
                {trashItems.length > 0
                  ? tp('files.trashCount', trashItems.length)
                  : t('files.trashTitle')}
              </span>
              <input
                type="text"
                className="hi0-napp-input"
                style={{ width: 130 }}
                aria-label={t('files.filterPlaceholder')}
                placeholder={t('files.filterPlaceholder')}
                value={filter}
                onChange={(ev) => setFilter(ev.target.value)}
              />
              {trashItems.length > 0 ? (
                confirmEmptyTrash ? (
                  <span className="hi0-files-inline-confirm">
                    <button
                      type="button"
                      className="hi0-napp-btn hi0-napp-btn--danger hi0-napp-btn--xs"
                      onClick={() => void handleEmptyTrash()}
                    >
                      {t('files.confirmEmptyTrash')}
                    </button>
                    <button
                      type="button"
                      className="hi0-napp-btn hi0-napp-btn--xs"
                      onClick={() => setConfirmEmptyTrash(false)}
                    >
                      {t('common.cancel')}
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    className="hi0-napp-btn"
                    onClick={() => setConfirmEmptyTrash(true)}
                  >
                    {t('files.emptyTrash')}
                  </button>
                )
              ) : null}
              <button
                type="button"
                className="hi0-napp-btn"
                title={t('common.refresh')}
                aria-label={t('common.refresh')}
                onClick={() => void loadTrash()}
              >
                <RefreshCw size={12.5} className={loading ? 'hi0-spin' : undefined} aria-hidden="true" />
              </button>
            </div>

            <div className="hi0-files-list">
              {filteredTrash.length === 0 ? (
                <div className="hi0-macset__empty">{loading ? t('files.reading') : t('files.trashEmpty')}</div>
              ) : (
                filteredTrash.map((item) => {
                  const isConfirmingPurge = pendingPurgeId === item.id;
                  return (
                    <div key={item.id} className="hi0-files-trash-row">
                      <span className="hi0-files-trash-row__info">
                        {entryIcon(item.name, item.isDirectory)}
                        <span className="hi0-files-trash-row__text">
                          <span className="hi0-files-row__label">{item.name}</span>
                          <span className="hi0-files-trash-row__origin">
                            {item.originalPath} · {formatSize(item.size)} · {formatEntryDate(Date.parse(item.deletedAt))}
                          </span>
                        </span>
                      </span>
                      <span className="hi0-files-inline-confirm">
                        <button
                          type="button"
                          className="hi0-napp-btn hi0-napp-btn--xs"
                          onClick={() => void handleRestoreTrash(item.id, item.name)}
                        >
                          <RotateCcw size={11.5} aria-hidden="true" />
                          <span>{t('files.restore')}</span>
                        </button>
                        {isConfirmingPurge ? (
                          <>
                            <button
                              type="button"
                              className="hi0-napp-btn hi0-napp-btn--danger hi0-napp-btn--xs"
                              onClick={() => void handlePurgeTrashItem(item)}
                            >
                              {t('files.deletePermanently')}
                            </button>
                            <button
                              type="button"
                              className="hi0-napp-btn hi0-napp-btn--xs"
                              onClick={() => setPendingPurgeId(null)}
                            >
                              {t('common.cancel')}
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="hi0-napp-btn hi0-napp-btn--xs"
                            title={t('files.purgeTitle')}
                            aria-label={t('files.purgeAria', { name: item.name })}
                            onClick={() => setPendingPurgeId(item.id)}
                          >
                            <Trash2 size={11.5} aria-hidden="true" />
                          </button>
                        )}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </>
        )}

        {notice ? (
          <div className="hi0-files-notice" data-tone={notice.tone ?? 'neutral'} role="status">
            <span className="hi0-files-notice__msg">{notice.message}</span>
            <span className="hi0-files-notice__actions">
              {notice.undoTrashId ? (
                <button
                  type="button"
                  className="hi0-napp-btn hi0-napp-btn--primary hi0-napp-btn--xs"
                  onClick={() => {
                    const id = notice.undoTrashId!;
                    setNotice(null);
                    void handleRestoreTrash(id);
                  }}
                >
                  <RotateCcw size={11.5} aria-hidden="true" />
                  <span>{t('files.undo')}</span>
                </button>
              ) : null}
              {notice.openDirPath ? (
                <button
                  type="button"
                  className="hi0-napp-btn hi0-napp-btn--primary hi0-napp-btn--xs"
                  onClick={() => {
                    const dir = notice.openDirPath!;
                    setNotice(null);
                    setViewMode('browse');
                    setCwd(dir);
                  }}
                >
                  {t('files.openDirectory')}
                </button>
              ) : null}
              {notice.showTrashLink ? (
                <button
                  type="button"
                  className="hi0-napp-btn hi0-napp-btn--xs"
                  onClick={() => {
                    setNotice(null);
                    setViewMode('trash');
                  }}
                >
                  {t('files.viewTrash')}
                </button>
              ) : null}
              <button
                type="button"
                className="hi0-files-notice__close"
                aria-label={t('files.dismissNoticeAria')}
                onClick={() => setNotice(null)}
              >
                <X size={12} aria-hidden="true" />
              </button>
            </span>
          </div>
        ) : null}
      </div>
    </div>
    </AppWelcomeGate>
  );
}
