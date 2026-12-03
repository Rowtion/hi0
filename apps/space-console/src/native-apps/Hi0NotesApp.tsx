import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Columns2,
  Eye,
  FileCode2,
  FilePlus2,
  FileText,
  Folder,
  FolderOpen,
  PanelLeft,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Search,
  WrapText,
  X,
} from 'lucide-react';
import { openInFinder } from '../chat/space-types';
import { useI18n } from '../i18n';
import { renderHighlightedCode, renderMarkdownDocument } from './editor-render';
import { classifyWorkspaceFile, isEditableInTextEditor } from './file-types';

interface SpaceFsEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  size: number;
  mtimeMs: number;
  ext: string;
}

interface EditorTab {
  path: string;
  name: string;
  content: string;
  savedContent: string;
  loading: boolean;
  error: string | null;
  errorCode?: string;
}

type MarkdownViewMode = 'edit' | 'split' | 'preview';

export interface Hi0NotesAppProps {
  openFilePath?: string | null;
}

function normalizeRel(raw: string): string {
  return raw.replace(/^\/workspace\/?/, '').replace(/^\/+/, '').replace(/\/+$/, '').trim();
}

function baseNameOf(relPath: string): string {
  const parts = relPath.split('/').filter(Boolean);
  return parts[parts.length - 1] ?? relPath;
}

function computeCursorLineCol(text: string, selectionStart: number): { line: number; col: number } {
  const head = text.slice(0, Math.max(0, selectionStart));
  const lines = head.split('\n');
  return {
    line: lines.length,
    col: (lines[lines.length - 1]?.length ?? 0) + 1,
  };
}

function findAllMatchIndices(haystack: string, needle: string): number[] {
  if (!needle) return [];
  const lowerHay = haystack.toLowerCase();
  const lowerNeedle = needle.toLowerCase();
  const hits: number[] = [];
  let pos = 0;
  while (pos <= lowerHay.length - lowerNeedle.length) {
    const idx = lowerHay.indexOf(lowerNeedle, pos);
    if (idx === -1) break;
    hits.push(idx);
    pos = idx + Math.max(1, lowerNeedle.length);
    if (hits.length >= 2000) break;
  }
  return hits;
}

export function Hi0NotesApp({ openFilePath }: Hi0NotesAppProps) {
  const { t, locale } = useI18n();
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [dirCache, setDirCache] = useState<Record<string, SpaceFsEntry[]>>({});
  const [expandedDirs, setExpandedDirs] = useState<Record<string, boolean>>({});
  const [treeLoading, setTreeLoading] = useState(false);
  const [treeFilter, setTreeFilter] = useState('');

  const [tabs, setTabs] = useState<EditorTab[]>([]);
  const [activePath, setActivePath] = useState<string>('');
  const [mdMode, setMdMode] = useState<MarkdownViewMode>('edit');
  const [wordWrap, setWordWrap] = useState(true);
  const [saving, setSaving] = useState(false);
  const [justSavedPath, setJustSavedPath] = useState<string | null>(null);
  const [cursor, setCursor] = useState<{ line: number; col: number }>({ line: 1, col: 1 });

  // Inline new-file & unsaved-close & in-file search states
  const [creatingFile, setCreatingFile] = useState(false);
  const [newFilePath, setNewFilePath] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);
  const [closingDirtyPath, setClosingDirtyPath] = useState<string | null>(null);

  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [findIdx, setFindIdx] = useState(0);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const preRef = useRef<HTMLPreElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);
  const findInputRef = useRef<HTMLInputElement | null>(null);
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;

  const activeTab = useMemo(
    () => tabs.find((t) => t.path === activePath) ?? null,
    [tabs, activePath],
  );

  const activeClass = useMemo(
    () => (activeTab ? classifyWorkspaceFile(activeTab.name) : null),
    [activeTab, locale],
  );

  const loadDirectory = useCallback(async (dirPath: string) => {
    try {
      const res = await fetch(`/api/space/ls?path=${encodeURIComponent(dirPath)}`);
      if (!res.ok) return [] as SpaceFsEntry[];
      const data = (await res.json().catch(() => ({ ok: false }))) as {
        ok?: boolean;
        entries?: SpaceFsEntry[];
      };
      const raw = Array.isArray(data.entries) ? data.entries : [];
      const visible = raw.filter((ent) => {
        if (ent.name === '.hi0' || ent.name === '.DS_Store') return false;
        if (ent.isDirectory) return true;
        return isEditableInTextEditor(ent.name);
      });
      setDirCache((prev) => ({ ...prev, [dirPath]: visible }));
      return visible;
    } catch {
      return [] as SpaceFsEntry[];
    }
  }, []);

  const refreshTree = useCallback(async () => {
    setTreeLoading(true);
    try {
      const openDirs = Object.entries(expandedDirs)
        .filter(([, isOpen]) => isOpen)
        .map(([p]) => p);
      await Promise.all([
        loadDirectory(''),
        ...openDirs.map((d) => loadDirectory(d)),
      ]);
    } finally {
      setTreeLoading(false);
    }
  }, [expandedDirs, loadDirectory]);

  useEffect(() => {
    void loadDirectory('');
  }, [loadDirectory]);

  const openFile = useCallback(
    async (rawPath: string) => {
      const clean = normalizeRel(rawPath);
      if (!clean) return;
      const name = baseNameOf(clean);

      setActivePath(clean);
      setClosingDirtyPath(null);
      setCursor({ line: 1, col: 1 });

      // Ensure parent folders are expanded in sidebar for visibility
      const parts = clean.split('/');
      if (parts.length > 1) {
        let acc = '';
        const toExpand: string[] = [];
        for (let i = 0; i < parts.length - 1; i++) {
          acc = acc ? `${acc}/${parts[i]}` : parts[i];
          toExpand.push(acc);
        }
        setExpandedDirs((prev) => {
          const next = { ...prev };
          for (const d of toExpand) next[d] = true;
          return next;
        });
        for (const d of toExpand) {
          void loadDirectory(d);
        }
      }

      // Check synchronously via tabsRef so concurrent React batching never overwrites unsaved edits
      const existingTab = tabsRef.current.find((t) => t.path === clean);
      if (existingTab && existingTab.content !== existingTab.savedContent) {
        return;
      }

      setTabs((prev) => {
        const existing = prev.find((t) => t.path === clean);
        if (existing) {
          if (existing.content !== existing.savedContent) {
            return prev;
          }
          return prev.map((t) =>
            t.path === clean ? { ...t, loading: true, error: null, errorCode: undefined } : t,
          );
        }
        return [
          ...prev,
          {
            path: clean,
            name,
            content: '',
            savedContent: '',
            loading: true,
            error: null,
          },
        ];
      });

      try {
        const res = await fetch(`/api/space/text?path=${encodeURIComponent(clean)}`);
        const data = (await res.json().catch(() => ({ ok: false }))) as {
          ok?: boolean;
          content?: string;
          error?: string;
          code?: string;
        };
        if (!res.ok || !data.ok) {
          setTabs((prev) =>
            prev.map((tab) =>
              tab.path === clean
                ? {
                    ...tab,
                    loading: false,
                    error: data.error ?? t('notes.error.readFile'),
                    errorCode: data.code,
                  }
                : tab,
            ),
          );
          return;
        }
        const txt = data.content ?? '';
        setTabs((prev) =>
          prev.map((tab) =>
            tab.path === clean
              ? {
                  ...tab,
                  loading: false,
                  error: null,
                  errorCode: undefined,
                  content: txt,
                  savedContent: txt,
                }
              : tab,
          ),
        );
      } catch {
        setTabs((prev) =>
          prev.map((tab) =>
            tab.path === clean
              ? { ...tab, loading: false, error: t('notes.error.connectService') }
              : tab,
          ),
        );
      }
    },
    [loadDirectory, t],
  );

  useEffect(() => {
    if (openFilePath) {
      void openFile(openFilePath);
    }
  }, [openFilePath, openFile]);

  const updateActiveContent = useCallback(
    (nextText: string) => {
      if (!activePath) return;
      setTabs((prev) =>
        prev.map((t) => (t.path === activePath ? { ...t, content: nextText } : t)),
      );
    },
    [activePath],
  );

  const saveTab = useCallback(
    async (targetPath: string): Promise<boolean> => {
      const tab = tabs.find((t) => t.path === targetPath);
      if (!tab || saving) return false;
      setSaving(true);
      try {
        const res = await fetch('/api/space/text', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ path: tab.path, content: tab.content }),
        });
        const data = (await res.json().catch(() => ({ ok: false }))) as {
          ok?: boolean;
          error?: string;
        };
        if (!res.ok || !data.ok) {
          setTabs((prev) =>
            prev.map((item) =>
              item.path === tab.path ? { ...item, error: data.error ?? t('notes.error.saveFailed') } : item,
            ),
          );
          return false;
        }
        setTabs((prev) =>
          prev.map((item) =>
            item.path === tab.path ? { ...item, savedContent: item.content, error: null } : item,
          ),
        );
        setJustSavedPath(tab.path);
        window.setTimeout(() => {
          setJustSavedPath((cur) => (cur === tab.path ? null : cur));
        }, 1600);
        const parent = tab.path.includes('/') ? tab.path.slice(0, tab.path.lastIndexOf('/')) : '';
        void loadDirectory(parent);
        return true;
      } finally {
        setSaving(false);
      }
    },
    [tabs, saving, loadDirectory, t],
  );

  const forceCloseTab = useCallback(
    (targetPath: string) => {
      setClosingDirtyPath(null);
      setTabs((prev) => {
        const idx = prev.findIndex((t) => t.path === targetPath);
        const next = prev.filter((t) => t.path !== targetPath);
        if (activePath === targetPath) {
          const fallback = next[Math.min(idx, next.length - 1)]?.path ?? '';
          setActivePath(fallback);
        }
        return next;
      });
    },
    [activePath],
  );

  const requestCloseTab = useCallback(
    (targetPath: string) => {
      const tab = tabs.find((t) => t.path === targetPath);
      if (!tab) return;
      if (tab.content !== tab.savedContent) {
        setActivePath(targetPath);
        setClosingDirtyPath(targetPath);
        return;
      }
      forceCloseTab(targetPath);
    },
    [tabs, forceCloseTab],
  );

  const handleCreateFile = async (explicitRel?: string, initialContent = '') => {
    const raw = (explicitRel ?? newFilePath).trim();
    const clean = normalizeRel(raw);
    if (!clean) {
      setCreateError(t('notes.error.emptyPath'));
      return;
    }
    if (clean.startsWith('.hi0') || clean.includes('..')) {
      setCreateError(t('notes.error.invalidPath'));
      return;
    }
    setCreateError(null);
    try {
      const res = await fetch('/api/space/text', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: clean, content: initialContent }),
      });
      const data = (await res.json().catch(() => ({ ok: false }))) as {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setCreateError(data.error ?? t('notes.error.createFailed'));
        return;
      }
      setCreatingFile(false);
      setNewFilePath('');
      const parent = clean.includes('/') ? clean.slice(0, clean.lastIndexOf('/')) : '';
      await loadDirectory(parent);
      if (parent) {
        setExpandedDirs((prev) => ({ ...prev, [parent]: true }));
      }
      await openFile(clean);
      window.setTimeout(() => textareaRef.current?.focus(), 40);
    } catch {
      setCreateError(t('notes.error.connectService'));
    }
  };

  const handleQuickCreate = (ext: '.md' | '.txt' | '.py') => {
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
    const name = ext === '.md' ? `untitled-${stamp}.md` : ext === '.txt' ? `untitled-${stamp}.txt` : `script-${stamp}.py`;
    const initial = ext === '.md' ? '# \n\n' : '';
    void handleCreateFile(name, initial);
  };

  // Global shortcuts scoped to the focused Notes window (never hijack background apps or modals)
  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      const notesHost = textareaRef.current?.closest('.hi0-window--native')
        ?? findInputRef.current?.closest('.hi0-window--native')
        ?? document.querySelector('.hi0-window--native .hi0-notes-app')?.closest('.hi0-window--native');
      if (notesHost && !notesHost.classList.contains('is-focused')) return;
      if (document.querySelector('[role="dialog"], .hi0-launcher, .space-chat-page')) return;

      if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 's') {
        if (!activePath) return;
        ev.preventDefault();
        void saveTab(activePath);
      } else if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'f') {
        if (!activePath) return;
        ev.preventDefault();
        setFindOpen(true);
        window.setTimeout(() => {
          findInputRef.current?.focus();
          findInputRef.current?.select();
        }, 20);
      } else if (ev.key === 'Escape') {
        if (findOpen) setFindOpen(false);
        if (creatingFile) setCreatingFile(false);
        if (closingDirtyPath) setClosingDirtyPath(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activePath, saveTab, findOpen, creatingFile, closingDirtyPath]);

  // In-file search matches
  const findMatches = useMemo(() => {
    if (!findOpen || !findQuery || !activeTab) return [];
    return findAllMatchIndices(activeTab.content, findQuery);
  }, [findOpen, findQuery, activeTab]);

  const jumpToMatch = useCallback(
    (nextIndex: number) => {
      if (!findMatches.length || !textareaRef.current) return;
      const wrapped = ((nextIndex % findMatches.length) + findMatches.length) % findMatches.length;
      setFindIdx(wrapped);
      const start = findMatches[wrapped];
      const end = start + findQuery.length;
      const el = textareaRef.current;
      el.focus();
      el.setSelectionRange(start, end);
      setCursor(computeCursorLineCol(el.value, start));
    },
    [findMatches, findQuery.length],
  );

  // Sync textarea scroll with syntax highlight underlay & line-number gutter
  const handleEditorScroll = () => {
    const ta = textareaRef.current;
    if (!ta) return;
    if (preRef.current) {
      preRef.current.scrollTop = ta.scrollTop;
      preRef.current.scrollLeft = ta.scrollLeft;
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = ta.scrollTop;
    }
  };

  // Code/Text editing ergonomics: Tab indent, Shift+Tab outdent, Enter auto-indent
  const handleTextareaKeyDown = (ev: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (ev.nativeEvent.isComposing) return;
    const ta = ev.currentTarget;
    const value = ta.value;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;

    if (ev.key === 'Tab') {
      ev.preventDefault();
      if (start === end && !ev.shiftKey) {
        const next = `${value.slice(0, start)}  ${value.slice(end)}`;
        updateActiveContent(next);
        window.requestAnimationFrame(() => {
          ta.selectionStart = ta.selectionEnd = start + 2;
          setCursor(computeCursorLineCol(next, start + 2));
        });
        return;
      }

      const lineStart = value.lastIndexOf('\n', start - 1) + 1;
      const block = value.slice(lineStart, end);
      const lines = block.split('\n');
      let deltaStart = 0;
      let deltaTotal = 0;

      const updated = lines.map((line, idx) => {
        if (ev.shiftKey) {
          if (line.startsWith('  ')) {
            if (idx === 0) deltaStart = -2;
            deltaTotal -= 2;
            return line.slice(2);
          }
          if (line.startsWith('\t') || line.startsWith(' ')) {
            if (idx === 0) deltaStart = -1;
            deltaTotal -= 1;
            return line.slice(1);
          }
          return line;
        }
        if (idx === 0) deltaStart = 2;
        deltaTotal += 2;
        return `  ${line}`;
      });

      const next = `${value.slice(0, lineStart)}${updated.join('\n')}${value.slice(end)}`;
      updateActiveContent(next);
      window.requestAnimationFrame(() => {
        const nextStart = Math.max(lineStart, start + deltaStart);
        const nextEnd = Math.max(nextStart, end + deltaTotal);
        ta.selectionStart = nextStart;
        ta.selectionEnd = nextEnd;
        setCursor(computeCursorLineCol(next, nextStart));
      });
      return;
    }

    if (ev.key === 'Enter' && !ev.metaKey && !ev.ctrlKey) {
      const lineStart = value.lastIndexOf('\n', start - 1) + 1;
      const currentLine = value.slice(lineStart, start);
      const indentMatch = /^([ \t]+)/.exec(currentLine);
      if (indentMatch) {
        ev.preventDefault();
        const indent = indentMatch[1];
        const next = `${value.slice(0, start)}\n${indent}${value.slice(end)}`;
        const caret = start + 1 + indent.length;
        updateActiveContent(next);
        window.requestAnimationFrame(() => {
          ta.selectionStart = ta.selectionEnd = caret;
          setCursor(computeCursorLineCol(next, caret));
        });
      }
    }
  };

  const toggleDir = (dirPath: string) => {
    const willOpen = !expandedDirs[dirPath];
    setExpandedDirs((prev) => ({ ...prev, [dirPath]: willOpen }));
    if (willOpen && !dirCache[dirPath]) {
      void loadDirectory(dirPath);
    }
  };

  const renderTree = (dirPath: string, depth: number) => {
    const entries = dirCache[dirPath] ?? [];
    const q = treeFilter.trim().toLowerCase();
    const visible = q
      ? entries.filter((e) => e.isDirectory || e.name.toLowerCase().includes(q))
      : entries;

    return visible.map((ent) => {
      const padLeft = 8 + depth * 13;
      if (ent.isDirectory) {
        const isOpen = Boolean(expandedDirs[ent.path]);
        return (
          <div key={ent.path}>
            <button
              type="button"
              className="hi0-ed-tree__item"
              style={{ paddingLeft: padLeft }}
              onClick={() => toggleDir(ent.path)}
            >
              {isOpen ? (
                <ChevronDown size={12} aria-hidden="true" />
              ) : (
                <ChevronRight size={12} aria-hidden="true" />
              )}
              {isOpen ? (
                <FolderOpen size={13.5} color="#4ea1ff" aria-hidden="true" />
              ) : (
                <Folder size={13.5} color="#4ea1ff" aria-hidden="true" />
              )}
              <span className="hi0-ed-tree__label">{ent.name}</span>
            </button>
            {isOpen ? renderTree(ent.path, depth + 1) : null}
          </div>
        );
      }

      const cls = classifyWorkspaceFile(ent.name);
      const isTabOpen = tabs.some((t) => t.path === ent.path && t.content !== t.savedContent);
      return (
        <button
          key={ent.path}
          type="button"
          className="hi0-ed-tree__item"
          data-active={activePath === ent.path}
          style={{ paddingLeft: padLeft + 14 }}
          onClick={() => void openFile(ent.path)}
        >
          {cls.isCode ? (
            <FileCode2 size={13} color={activePath === ent.path ? 'currentColor' : '#a86cf8'} aria-hidden="true" />
          ) : (
            <FileText size={13} color={activePath === ent.path ? 'currentColor' : '#6b9cf5'} aria-hidden="true" />
          )}
          <span className="hi0-ed-tree__label">{ent.name}</span>
          {isTabOpen ? <span className="hi0-ed-dirty-dot" aria-label={t('notes.unsavedAria')} /> : null}
        </button>
      );
    });
  };

  const isDirty = activeTab ? activeTab.content !== activeTab.savedContent : false;
  const isMarkdown = Boolean(activeClass?.isMarkdown);
  const isCode = Boolean(activeClass?.isCode);
  const effectiveMdMode: MarkdownViewMode = isMarkdown ? mdMode : 'edit';

  const lineCount = useMemo(() => {
    if (!activeTab) return 0;
    return activeTab.content ? activeTab.content.split('\n').length : 1;
  }, [activeTab]);

  const highlightedNodes = useMemo(() => {
    if (!activeTab || !isCode || !activeClass) return null;
    // Trailing newline prevents height mismatch on last empty line
    return renderHighlightedCode(`${activeTab.content}\n`, activeClass.language);
  }, [activeTab, isCode, activeClass]);

  const markdownNodes = useMemo(() => {
    if (!activeTab || !isMarkdown || effectiveMdMode === 'edit') return null;
    return renderMarkdownDocument(activeTab.content);
  }, [activeTab, isMarkdown, effectiveMdMode]);

  const lineNumbers = useMemo(() => {
    if (!isCode) return [];
    const arr: number[] = [];
    for (let i = 1; i <= Math.max(1, lineCount); i++) arr.push(i);
    return arr;
  }, [isCode, lineCount]);

  return (
    <div className="hi0-ed-shell" data-sidebar-open={sidebarOpen}>
      {sidebarOpen ? (
        <aside className="hi0-ed-sidebar" aria-label={t('notes.sidebarAria')}>
          <div className="hi0-ed-sidebar__head">
            <span className="hi0-ed-sidebar__title">{t('notes.workspaceTitle')}</span>
            <span className="hi0-ed-sidebar__actions">
              <button
                type="button"
                className="hi0-ed-icon-btn"
                title={t('notes.newFile')}
                aria-label={t('notes.newFile')}
                onClick={() => {
                  setCreatingFile((v) => !v);
                  setCreateError(null);
                }}
              >
                <FilePlus2 size={13} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="hi0-ed-icon-btn"
                title={t('notes.refreshTree')}
                aria-label={t('notes.refreshTree')}
                onClick={() => void refreshTree()}
              >
                <RefreshCw size={12.5} className={treeLoading ? 'hi0-spin' : undefined} aria-hidden="true" />
              </button>
            </span>
          </div>

          <div className="hi0-ed-sidebar__search">
            <input
              type="text"
              className="hi0-napp-input"
              style={{ width: '100%' }}
              aria-label={t('notes.filterPlaceholder')}
              placeholder={t('notes.filterPlaceholder')}
              value={treeFilter}
              onChange={(ev) => setTreeFilter(ev.target.value)}
            />
          </div>

          {creatingFile ? (
            <form
              className="hi0-ed-newfile"
              onSubmit={(ev) => {
                ev.preventDefault();
                void handleCreateFile();
              }}
            >
              <input
                type="text"
                className="hi0-napp-input"
                style={{ width: '100%' }}
                aria-label={t('notes.newFilePlaceholder')}
                placeholder={t('notes.newFilePlaceholder')}
                value={newFilePath}
                autoFocus
                onChange={(ev) => setNewFilePath(ev.target.value)}
              />
              {createError ? <div className="hi0-ed-newfile__err">{createError}</div> : null}
              <div className="hi0-ed-newfile__btns">
                <button type="submit" className="hi0-napp-btn hi0-napp-btn--primary hi0-napp-btn--xs">
                  {t('common.create')}
                </button>
                <button
                  type="button"
                  className="hi0-napp-btn hi0-napp-btn--xs"
                  onClick={() => {
                    setCreatingFile(false);
                    setCreateError(null);
                  }}
                >
                  {t('common.cancel')}
                </button>
              </div>
            </form>
          ) : null}

          <div className="hi0-ed-tree">{renderTree('', 0)}</div>
        </aside>
      ) : null}

      <div className="hi0-napp-main">
        {/* Multi-Tab Bar */}
        <div className="hi0-ed-tabs" role="tablist" aria-label={t('notes.tabsAria')}>
          <button
            type="button"
            className="hi0-ed-icon-btn"
            title={sidebarOpen ? t('notes.collapseTree') : t('notes.expandTree')}
            aria-label={sidebarOpen ? t('notes.collapseTree') : t('notes.expandTree')}
            onClick={() => setSidebarOpen((v) => !v)}
          >
            <PanelLeft size={13.5} aria-hidden="true" />
          </button>

          <div className="hi0-ed-tabs__scroll">
            {tabs.map((tab) => {
              const dirty = tab.content !== tab.savedContent;
              const cls = classifyWorkspaceFile(tab.name);
              return (
                <div
                  key={tab.path}
                  role="tab"
                  tabIndex={0}
                  aria-selected={tab.path === activePath}
                  className="hi0-ed-tab"
                  data-active={tab.path === activePath}
                  onClick={() => setActivePath(tab.path)}
                  onKeyDown={(ev) => {
                    if (ev.target !== ev.currentTarget) return;
                    if (ev.key === 'Enter' || ev.key === ' ') {
                      ev.preventDefault();
                      setActivePath(tab.path);
                    }
                  }}
                  title={`/workspace/${tab.path}`}
                >
                  {cls.isCode ? (
                    <FileCode2 size={12} color="#a86cf8" aria-hidden="true" />
                  ) : (
                    <FileText size={12} color="#6b9cf5" aria-hidden="true" />
                  )}
                  <span className="hi0-ed-tab__name">{tab.name}</span>
                  {dirty ? <span className="hi0-ed-dirty-dot" aria-label={t('notes.unsavedAria')} /> : null}
                  <button
                    type="button"
                    className="hi0-ed-tab__close"
                    aria-label={t('notes.closeTabAria', { name: tab.name })}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      requestCloseTab(tab.path);
                    }}
                  >
                    <X size={11} aria-hidden="true" />
                  </button>
                </div>
              );
            })}
          </div>

          <button
            type="button"
            className="hi0-ed-icon-btn"
            title={t('notes.newFile')}
            aria-label={t('notes.newFile')}
            onClick={() => {
              setSidebarOpen(true);
              setCreatingFile(true);
              setCreateError(null);
            }}
          >
            <Plus size={13.5} aria-hidden="true" />
          </button>
        </div>

        {/* Inline Unsaved Close Bar */}
        {closingDirtyPath ? (
          <div className="hi0-ed-banner" role="alert">
            <span>{t('notes.unsavedPrompt', { name: baseNameOf(closingDirtyPath) })}</span>
            <span className="hi0-files-inline-confirm">
              <button
                type="button"
                className="hi0-napp-btn hi0-napp-btn--primary hi0-napp-btn--xs"
                onClick={() => {
                  const target = closingDirtyPath;
                  void saveTab(target).then((ok) => {
                    if (ok) forceCloseTab(target);
                  });
                }}
              >
                {t('notes.saveAndClose')}
              </button>
              <button
                type="button"
                className="hi0-napp-btn hi0-napp-btn--danger hi0-napp-btn--xs"
                onClick={() => forceCloseTab(closingDirtyPath)}
              >
                {t('notes.dontSave')}
              </button>
              <button
                type="button"
                className="hi0-napp-btn hi0-napp-btn--xs"
                onClick={() => setClosingDirtyPath(null)}
              >
                {t('common.cancel')}
              </button>
            </span>
          </div>
        ) : null}

        {/* Active File Toolbar */}
        {activeTab ? (
          <div className="hi0-napp-toolbar">
            <span
              className="hi0-macset__mono"
              style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
              title={`/workspace/${activeTab.path}`}
            >
              /workspace/{activeTab.path}
              {isDirty ? ' •' : ''}
            </span>

            {isMarkdown ? (
              <div className="hi0-ed-seg" role="group" aria-label={t('notes.mdViewAria')}>
                <button
                  type="button"
                  className="hi0-ed-seg__btn"
                  data-active={effectiveMdMode === 'edit'}
                  onClick={() => setMdMode('edit')}
                >
                  <Pencil size={11.5} aria-hidden="true" />
                  <span>{t('notes.mdEdit')}</span>
                </button>
                <button
                  type="button"
                  className="hi0-ed-seg__btn"
                  data-active={effectiveMdMode === 'split'}
                  onClick={() => setMdMode('split')}
                >
                  <Columns2 size={11.5} aria-hidden="true" />
                  <span>{t('notes.mdSplit')}</span>
                </button>
                <button
                  type="button"
                  className="hi0-ed-seg__btn"
                  data-active={effectiveMdMode === 'preview'}
                  onClick={() => setMdMode('preview')}
                >
                  <Eye size={11.5} aria-hidden="true" />
                  <span>{t('notes.mdPreview')}</span>
                </button>
              </div>
            ) : null}

            <button
              type="button"
              className="hi0-napp-btn"
              data-active={findOpen}
              title={t('notes.findTitle')}
              aria-label={t('notes.findAria')}
              onClick={() => {
                setFindOpen((v) => !v);
                window.setTimeout(() => findInputRef.current?.focus(), 20);
              }}
            >
              <Search size={12.5} aria-hidden="true" />
            </button>

            <button
              type="button"
              className="hi0-napp-btn"
              data-active={wordWrap}
              title={wordWrap ? t('notes.wordWrapOff') : t('notes.wordWrapOn')}
              aria-label={t('notes.wordWrapAria')}
              onClick={() => setWordWrap((v) => !v)}
            >
              <WrapText size={12.5} aria-hidden="true" />
            </button>

            <button
              type="button"
              className="hi0-napp-btn hi0-napp-btn--primary"
              disabled={saving || !isDirty || Boolean(activeTab.error)}
              onClick={() => void saveTab(activeTab.path)}
            >
              {justSavedPath === activeTab.path ? (
                <Check size={12} aria-hidden="true" />
              ) : (
                <Save size={12} aria-hidden="true" />
              )}
              <span>{justSavedPath === activeTab.path ? t('notes.saved') : t('common.save')}</span>
            </button>
          </div>
        ) : null}

        {/* Inline Find Bar */}
        {findOpen && activeTab ? (
          <div className="hi0-ed-findbar">
            <Search size={12.5} aria-hidden="true" />
            <input
              ref={findInputRef}
              type="text"
              className="hi0-napp-input"
              style={{ flex: 1 }}
              aria-label={t('notes.findPlaceholder')}
              placeholder={t('notes.findPlaceholder')}
              value={findQuery}
              onChange={(ev) => {
                setFindQuery(ev.target.value);
                setFindIdx(0);
              }}
              onKeyDown={(ev) => {
                if (ev.key === 'Enter') {
                  ev.preventDefault();
                  jumpToMatch(ev.shiftKey ? findIdx - 1 : findIdx + 1);
                }
              }}
            />
            <span className="hi0-ed-findbar__count">
              {findQuery
                ? findMatches.length > 0
                  ? `${Math.min(findIdx + 1, findMatches.length)} / ${findMatches.length}`
                  : '0 / 0'
                : ''}
            </span>
            <button
              type="button"
              className="hi0-ed-icon-btn"
              disabled={findMatches.length === 0}
              aria-label={t('notes.prevMatchAria')}
              onClick={() => jumpToMatch(findIdx - 1)}
            >
              <ChevronUp size={13} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="hi0-ed-icon-btn"
              disabled={findMatches.length === 0}
              aria-label={t('notes.nextMatchAria')}
              onClick={() => jumpToMatch(findIdx + 1)}
            >
              <ChevronDown size={13} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="hi0-ed-icon-btn"
              aria-label={t('notes.closeFindAria')}
              onClick={() => setFindOpen(false)}
            >
              <X size={13} aria-hidden="true" />
            </button>
          </div>
        ) : null}

        {/* Main Editor Body */}
        {!activeTab ? (
          <div className="hi0-ed-welcome">
            <div className="hi0-ed-welcome__actions">
              <button
                type="button"
                className="hi0-napp-btn hi0-napp-btn--primary"
                onClick={() => handleQuickCreate('.md')}
              >
                <FileText size={13} aria-hidden="true" />
                <span>{t('notes.newMarkdown')}</span>
              </button>
              <button
                type="button"
                className="hi0-napp-btn"
                onClick={() => handleQuickCreate('.txt')}
              >
                <FileText size={13} aria-hidden="true" />
                <span>{t('notes.newPlainText')}</span>
              </button>
              <button
                type="button"
                className="hi0-napp-btn"
                onClick={() => handleQuickCreate('.py')}
              >
                <FileCode2 size={13} aria-hidden="true" />
                <span>{t('notes.newCode')}</span>
              </button>
            </div>
          </div>
        ) : activeTab.loading ? (
          <div className="hi0-macset__empty">{t('notes.reading')}</div>
        ) : activeTab.error ? (
          <div className="hi0-ed-error">
            <div className="hi0-ed-error__msg">{activeTab.error}</div>
            <button
              type="button"
              className="hi0-napp-btn"
              onClick={() => void openInFinder(activeTab.path)}
            >
              <FolderOpen size={13} aria-hidden="true" />
              <span>{t('notes.revealInFinder')}</span>
            </button>
          </div>
        ) : effectiveMdMode === 'preview' ? (
          <div className="hi0-ed-md-preview">{markdownNodes}</div>
        ) : effectiveMdMode === 'split' ? (
          <div className="hi0-ed-split">
            <textarea
              ref={textareaRef}
              className="hi0-ed-prose"
              aria-label={activeTab.name}
              data-wrap={wordWrap}
              value={activeTab.content}
              onChange={(ev) => {
                updateActiveContent(ev.target.value);
                setCursor(computeCursorLineCol(ev.target.value, ev.target.selectionStart));
              }}
              onSelect={(ev) => {
                const el = ev.currentTarget;
                setCursor(computeCursorLineCol(el.value, el.selectionStart));
              }}
              onKeyDown={handleTextareaKeyDown}
              placeholder={t('notes.markdownPlaceholder')}
              spellCheck={false}
            />
            <div className="hi0-ed-md-preview hi0-ed-md-preview--split">{markdownNodes}</div>
          </div>
        ) : isCode ? (
          <div className="hi0-ed-code-wrap" data-wrap={wordWrap}>
            <div ref={gutterRef} className="hi0-ed-gutter" aria-hidden="true">
              {lineNumbers.map((num) => (
                <div key={num} className="hi0-ed-gutter__line" data-current={num === cursor.line}>
                  {num}
                </div>
              ))}
            </div>
            <div className="hi0-ed-code-stage">
              <pre ref={preRef} className="hi0-ed-highlight" aria-hidden="true">
                {highlightedNodes}
              </pre>
              <textarea
                ref={textareaRef}
                className="hi0-ed-code-input"
                aria-label={activeTab.name}
                value={activeTab.content}
                onScroll={handleEditorScroll}
                onChange={(ev) => {
                  updateActiveContent(ev.target.value);
                  setCursor(computeCursorLineCol(ev.target.value, ev.target.selectionStart));
                }}
                onSelect={(ev) => {
                  const el = ev.currentTarget;
                  setCursor(computeCursorLineCol(el.value, el.selectionStart));
                }}
                onKeyDown={handleTextareaKeyDown}
                spellCheck={false}
                autoCapitalize="off"
                autoCorrect="off"
              />
            </div>
          </div>
        ) : (
          <textarea
            ref={textareaRef}
            className="hi0-ed-prose"
            aria-label={activeTab.name}
            data-wrap={wordWrap}
            value={activeTab.content}
            onChange={(ev) => {
              updateActiveContent(ev.target.value);
              setCursor(computeCursorLineCol(ev.target.value, ev.target.selectionStart));
            }}
            onSelect={(ev) => {
              const el = ev.currentTarget;
              setCursor(computeCursorLineCol(el.value, el.selectionStart));
            }}
            onKeyDown={handleTextareaKeyDown}
            placeholder={t('notes.prosePlaceholder')}
            spellCheck={false}
          />
        )}

        {/* Status Bar */}
        {activeTab && !activeTab.error ? (
          <div className="hi0-ed-status">
            <span className="hi0-ed-status__group">
              <span className="hi0-ed-status__pill">{activeClass?.label ?? t('fileTypes.plainText')}</span>
              <span>
                {t('notes.statusCursor', { line: cursor.line, col: cursor.col })}
              </span>
            </span>
            <span className="hi0-ed-status__group">
              <span>
                {t('notes.statusStats', { lines: lineCount, chars: activeTab.content.length })}
              </span>
              <span>UTF-8</span>
              <button
                type="button"
                className="hi0-ed-status__link"
                title={t('notes.revealInFinder')}
                aria-label={t('notes.revealInFinder')}
                onClick={() => void openInFinder(activeTab.path)}
              >
                <FolderOpen size={11.5} aria-hidden="true" />
              </button>
            </span>
          </div>
        ) : null}
      </div>
    </div>
  );
}
