import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  FileText,
  FolderOpen,
  LayoutGrid,
  X,
} from 'lucide-react';
import type { LiveWorkspaceOutput } from '../AgentActivityDrawer';
import { openInFinder } from '../chat/space-types';
import { useI18n } from '../i18n';
import {
  normalizeTagPath,
  readSpaceTagMap,
  SPACE_TAG_DEFS,
  subscribeSpaceTags,
  toggleFileSpaceTag,
  type SpaceTagColor,
} from '../lib/space-tags';
import {
  ACTIVITY_IMAGE_EXTS,
  extOfName,
  formatByteSize,
  formatFullTimestamp,
  normalizeWorkspaceRel,
  parseDelimitedRows,
} from '../native-apps/activity-helpers';
import { renderHighlightedCode, renderMarkdownDocument } from '../native-apps/editor-render';
import { classifyWorkspaceFile } from '../native-apps/file-types';
import './space-quick-look.css';

export interface SpaceQuickLookOverlayProps {
  /** Normalized workspace-relative path (e.g. `out/chart.png` or `host/repo/README.md`), or null when closed */
  filePath: string | null;
  /** Optional sibling list for left/right arrow browsing */
  recentOutputs?: readonly LiveWorkspaceOutput[];
  onClose: () => void;
  onSelectPath?: (relPath: string) => void;
  onEditInNotes?: (relPath: string) => void;
  onOpenInFiles?: (dirPath: string) => void;
}

const QL_SPRING = { type: 'spring' as const, stiffness: 420, damping: 32, mass: 0.78 };

type QuickLookKind = 'image' | 'pdf' | 'html' | 'markdown' | 'data' | 'code' | 'doc';

function resolveQuickLookKind(name: string): QuickLookKind {
  const ext = extOfName(name);
  if (ACTIVITY_IMAGE_EXTS.has(ext)) return 'image';
  if (ext === '.pdf') return 'pdf';
  if (ext === '.html' || ext === '.htm') return 'html';
  if (ext === '.md' || ext === '.markdown' || ext === '.txt') return 'markdown';
  if (ext === '.csv' || ext === '.tsv') return 'data';
  if (classifyWorkspaceFile(name).isCode) return 'code';
  return 'doc';
}

function buildQuickLookFileUrl(relPath: string, mtimeMs?: number): string {
  const qs = mtimeMs ? `&t=${Math.round(mtimeMs)}` : '';
  return `/api/space/file?path=${encodeURIComponent(relPath)}${qs}`;
}

export function SpaceQuickLookOverlay({
  filePath,
  recentOutputs = [],
  onClose,
  onSelectPath,
  onEditInNotes,
  onOpenInFiles,
}: SpaceQuickLookOverlayProps) {
  const { locale } = useI18n();
  const isZh = locale.startsWith('zh');
  const reducedMotion = useReducedMotion() ?? false;

  const [tagMap, setTagMap] = useState<Record<string, SpaceTagColor[]>>(() => readSpaceTagMap());
  const [copiedPath, setCopiedPath] = useState(false);
  const [docState, setDocState] = useState<{ path: string; loading: boolean; text: string | null }>({
    path: '',
    loading: false,
    text: null,
  });

  useEffect(() => {
    return subscribeSpaceTags(setTagMap);
  }, []);

  const normRel = filePath ? normalizeTagPath(filePath) : null;

  const browsableList = useMemo(
    () =>
      recentOutputs
        .filter((o) => !o.isDirectory)
        .map((o) => ({ item: o, rel: normalizeTagPath(o.path) })),
    [recentOutputs],
  );

  const currentIdx = useMemo(() => {
    if (!normRel) return -1;
    return browsableList.findIndex((x) => x.rel === normRel);
  }, [browsableList, normRel]);

  const activeMeta = useMemo(() => {
    if (!normRel) return null;
    const matched = currentIdx >= 0 ? browsableList[currentIdx].item : null;
    const name = matched?.name || normRel.split('/').pop() || normRel;
    const kind = resolveQuickLookKind(name);
    const displayPath =
      normRel.startsWith('projects/') || normRel.startsWith('host/')
        ? `/${normRel}`
        : `/workspace/${normRel}`;
    return {
      rel: normRel,
      name,
      kind,
      displayPath,
      size: matched?.size ?? 0,
      mtimeMs: matched?.mtimeMs ?? 0,
      ownerDisplayName: matched?.ownerDisplayName,
      ownerColor: matched?.ownerColor,
    };
  }, [normRel, browsableList, currentIdx]);

  // Load text content for text/markdown/csv/code files
  useEffect(() => {
    if (!activeMeta) return;
    if (activeMeta.kind === 'image' || activeMeta.kind === 'pdf' || activeMeta.kind === 'html') {
      return;
    }
    let cancelled = false;
    setDocState({ path: activeMeta.rel, loading: true, text: null });
    void fetch(`/api/space/text?path=${encodeURIComponent(activeMeta.rel)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((body: { ok?: boolean; content?: string } | null) => {
        if (cancelled) return;
        setDocState({
          path: activeMeta.rel,
          loading: false,
          text: body?.ok && typeof body.content === 'string' ? body.content : null,
        });
      })
      .catch(() => {
        if (!cancelled) setDocState({ path: activeMeta.rel, loading: false, text: null });
      });
    return () => {
      cancelled = true;
    };
  }, [activeMeta]);

  const canStepPrev = currentIdx > 0 && Boolean(onSelectPath);
  const canStepNext =
    currentIdx >= 0 && currentIdx < browsableList.length - 1 && Boolean(onSelectPath);

  // Keyboard shortcuts: Esc to dismiss, Left/Right arrows to flip through deliverables
  useEffect(() => {
    if (!activeMeta) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        onClose();
      } else if (ev.key === 'ArrowLeft' && canStepPrev && onSelectPath) {
        ev.preventDefault();
        onSelectPath(browsableList[currentIdx - 1].rel);
      } else if (ev.key === 'ArrowRight' && canStepNext && onSelectPath) {
        ev.preventDefault();
        onSelectPath(browsableList[currentIdx + 1].rel);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [activeMeta, canStepPrev, canStepNext, currentIdx, browsableList, onClose, onSelectPath]);

  const activeTags = activeMeta ? tagMap[activeMeta.rel] ?? [] : [];
  const fileUrl = activeMeta ? buildQuickLookFileUrl(activeMeta.rel, activeMeta.mtimeMs) : '';
  const parentDir = activeMeta?.rel.includes('/')
    ? activeMeta.rel.slice(0, activeMeta.rel.lastIndexOf('/'))
    : '';

  return (
    <AnimatePresence>
      {activeMeta ? (
        <motion.div
          key="hi0-quick-look"
          className="hi0-ql-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={activeMeta.name}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reducedMotion ? 0.1 : 0.18 }}
          onClick={(ev) => {
            if (ev.target === ev.currentTarget) onClose();
          }}
        >
          {/* Close button */}
          <button
            type="button"
            className="hi0-ql-close"
            aria-label={isZh ? '关闭快速查看 (Esc)' : 'Close Quick Look (Esc)'}
            onClick={onClose}
          >
            <X size={15} aria-hidden="true" />
          </button>

          {/* Optional Prev / Next navigation arrows */}
          {canStepPrev && onSelectPath ? (
            <button
              type="button"
              className="hi0-ql-nav hi0-ql-nav--prev"
              aria-label={isZh ? '上一个文件' : 'Previous file'}
              onClick={(ev) => {
                ev.stopPropagation();
                onSelectPath(browsableList[currentIdx - 1].rel);
              }}
            >
              <ChevronLeft size={18} aria-hidden="true" />
            </button>
          ) : null}

          {canStepNext && onSelectPath ? (
            <button
              type="button"
              className="hi0-ql-nav hi0-ql-nav--next"
              aria-label={isZh ? '下一个文件' : 'Next file'}
              onClick={(ev) => {
                ev.stopPropagation();
                onSelectPath(browsableList[currentIdx + 1].rel);
              }}
            >
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          ) : null}

          {/* Centered Quick Look Content + Right macOS 7-Color Tag Rail */}
          <div className="hi0-ql-center" onClick={(ev) => ev.stopPropagation()}>
            {activeMeta.kind === 'image' ? (
              <div className="hi0-ql-media-wrap">
                <motion.img
                  key={activeMeta.rel}
                  src={fileUrl}
                  alt={activeMeta.name}
                  className="hi0-ql-photo"
                  initial={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.94 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.95 }}
                  transition={QL_SPRING}
                />
                <div className="hi0-ql-caption">
                  <span className="hi0-ql-caption__name">{activeMeta.name}</span>
                  <div className="hi0-ql-caption__meta">
                    {activeMeta.ownerDisplayName ? (
                      <span className="hi0-ql-owner">
                        <span
                          className="hi0-ql-owner__dot"
                          style={{ backgroundColor: activeMeta.ownerColor || '#1868c4' }}
                          aria-hidden="true"
                        />
                        <span>{activeMeta.ownerDisplayName}</span>
                      </span>
                    ) : null}
                    {activeMeta.size > 0 ? <span>{formatByteSize(activeMeta.size)}</span> : null}
                    {activeMeta.mtimeMs > 0 ? (
                      <span>{formatFullTimestamp(activeMeta.mtimeMs)}</span>
                    ) : null}
                  </div>
                </div>
              </div>
            ) : activeMeta.kind === 'pdf' || activeMeta.kind === 'html' ? (
              <motion.div
                key={activeMeta.rel}
                className="hi0-ql-card hi0-ql-card--frame"
                initial={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96 }}
                transition={QL_SPRING}
              >
                <header className="hi0-ql-card__hdr">
                  <h2 className="hi0-ql-card__title">{activeMeta.name}</h2>
                  <span className="hi0-ql-card__badge">
                    {activeMeta.kind === 'pdf' ? 'PDF' : 'HTML'}
                  </span>
                </header>
                <iframe
                  src={fileUrl}
                  title={activeMeta.name}
                  sandbox={activeMeta.kind === 'html' ? 'allow-scripts' : undefined}
                  className="hi0-ql-iframe"
                />
              </motion.div>
            ) : (
              <motion.article
                key={activeMeta.rel}
                className="hi0-ql-card"
                initial={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96 }}
                transition={QL_SPRING}
              >
                <header className="hi0-ql-card__hdr">
                  <h2 className="hi0-ql-card__title">{activeMeta.name}</h2>
                  <span className="hi0-ql-card__badge">
                    {activeMeta.size > 0
                      ? formatByteSize(activeMeta.size)
                      : extOfName(activeMeta.name).replace(/^\./, '').toUpperCase() || 'FILE'}
                  </span>
                </header>
                <div className="hi0-ql-card__body">
                  {docState.loading && docState.path === activeMeta.rel ? (
                    <div className="hi0-ql-muted">{isZh ? '加载中…' : 'Loading…'}</div>
                  ) : activeMeta.kind === 'markdown' && docState.text ? (
                    <div className="hi0-md-view">{renderMarkdownDocument(docState.text)}</div>
                  ) : activeMeta.kind === 'data' && docState.text ? (
                    (() => {
                      const rows = parseDelimitedRows(
                        docState.text,
                        extOfName(activeMeta.name) === '.tsv' ? '\t' : ',',
                      );
                      const head = rows[0] ?? [];
                      const body = rows.slice(1, 60);
                      return (
                        <table className="hi0-stage-table">
                          <thead>
                            <tr>
                              {head.map((c, idx) => (
                                <th key={idx}>{c}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {body.map((r, ri) => (
                              <tr key={ri}>
                                {r.map((c, ci) => (
                                  <td key={ci}>{c}</td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      );
                    })()
                  ) : activeMeta.kind === 'code' && docState.text ? (
                    <pre className="hi0-stage-code">
                      {renderHighlightedCode(
                        docState.text,
                        classifyWorkspaceFile(activeMeta.name).language,
                      )}
                    </pre>
                  ) : docState.text ? (
                    <pre className="hi0-stage-code">{docState.text}</pre>
                  ) : (
                    <div className="hi0-ql-muted">
                      {isZh
                        ? '该文件不支持直接文本预览，可使用下方按钮在 Finder 中查看或下载。'
                        : 'Binary file — use the toolbar below to reveal in Finder or download.'}
                    </div>
                  )}
                </div>
              </motion.article>
            )}

            {/* Right macOS 7-Color Tag Rail */}
            <motion.div
              className="hi0-ql-tag-rail"
              initial={{ opacity: 0, x: reducedMotion ? 0 : -8 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16, delay: reducedMotion ? 0 : 0.05 }}
              role="group"
              aria-label={isZh ? '颜色标签' : 'Color tags'}
            >
              {SPACE_TAG_DEFS.map((tag) => {
                const isActive = activeTags.includes(tag.id);
                const label = isZh ? tag.zh : tag.en;
                return (
                  <button
                    key={tag.id}
                    type="button"
                    className="hi0-ql-tag-dot"
                    data-active={isActive}
                    style={{ backgroundColor: tag.hex }}
                    title={isActive ? (isZh ? `取消「${label}」标签` : `Remove ${label}`) : label}
                    aria-label={label}
                    aria-pressed={isActive}
                    onClick={() => setTagMap(toggleFileSpaceTag(activeMeta.rel, tag.id))}
                  >
                    {isActive ? (
                      <Check
                        size={11}
                        strokeWidth={3}
                        color={tag.id === 'yellow' ? '#1c1f26' : '#ffffff'}
                        aria-hidden="true"
                      />
                    ) : null}
                  </button>
                );
              })}
            </motion.div>
          </div>

          {/* Floating Bottom Action Pill */}
          <motion.div
            className="hi0-ql-toolbar"
            initial={reducedMotion ? { opacity: 0, x: '-50%' } : { opacity: 0, y: 14, x: '-50%' }}
            animate={{ opacity: 1, y: 0, x: '-50%' }}
            exit={reducedMotion ? { opacity: 0, x: '-50%' } : { opacity: 0, y: 10, x: '-50%' }}
            transition={QL_SPRING}
            onClick={(ev) => ev.stopPropagation()}
          >
            {onEditInNotes &&
            (activeMeta.kind === 'markdown' ||
              activeMeta.kind === 'code' ||
              activeMeta.kind === 'data') ? (
              <button
                type="button"
                className="hi0-ql-tool-btn"
                data-tone="primary"
                onClick={() => {
                  const target = normalizeWorkspaceRel(activeMeta.rel);
                  onClose();
                  onEditInNotes(target);
                }}
              >
                <FileText size={13} aria-hidden="true" />
                <span>{isZh ? '编辑文档' : 'Edit'}</span>
              </button>
            ) : null}
            <button
              type="button"
              className="hi0-ql-tool-btn"
              onClick={() => void openInFinder(activeMeta.rel)}
            >
              <FolderOpen size={13} aria-hidden="true" />
              <span>{isZh ? '在 Finder 显示' : 'Finder'}</span>
            </button>
            {onOpenInFiles ? (
              <button
                type="button"
                className="hi0-ql-tool-btn"
                onClick={() => {
                  onClose();
                  onOpenInFiles(parentDir);
                }}
              >
                <LayoutGrid size={13} aria-hidden="true" />
                <span>{isZh ? '在文件打开' : 'Files'}</span>
              </button>
            ) : null}
            <button
              type="button"
              className="hi0-ql-tool-btn"
              onClick={() => {
                void navigator.clipboard?.writeText(activeMeta.displayPath).then(() => {
                  setCopiedPath(true);
                  window.setTimeout(() => setCopiedPath(false), 1200);
                });
              }}
            >
              {copiedPath ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
              <span>{copiedPath ? (isZh ? '已复制' : 'Copied') : isZh ? '复制路径' : 'Copy path'}</span>
            </button>
            <a
              href={fileUrl}
              download={activeMeta.name}
              className="hi0-ql-tool-btn"
              style={{ textDecoration: 'none' }}
            >
              <Download size={13} aria-hidden="true" />
              <span>{isZh ? '下载' : 'Download'}</span>
            </a>
            {activeMeta.kind === 'html' ? (
              <a
                href={fileUrl}
                target="_blank"
                rel="noreferrer"
                className="hi0-ql-tool-btn"
                style={{ textDecoration: 'none' }}
              >
                <ExternalLink size={13} aria-hidden="true" />
                <span>{isZh ? '新标签打开' : 'Open tab'}</span>
              </a>
            ) : null}
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
