import { useEffect, useMemo, useState } from 'react';
import { FileCode2, FileText, FolderOpen, Maximize2, RotateCw, ZoomIn, ZoomOut } from 'lucide-react';
import { openInFinder } from '../chat/space-types';
import { useI18n } from '../i18n';

export interface Hi0PreviewAppProps {
  filePath?: string | null;
  recentFiles?: Array<{ path: string; name: string }>;
  onSelectFile?: (relPath: string) => void;
}

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.bmp']);
const AUDIO_EXTS = new Set(['.mp3', '.wav', '.ogg', '.m4a']);
const PREVIEWABLE_EXTS = new Set([
  ...IMAGE_EXTS,
  ...AUDIO_EXTS,
  '.pdf',
  '.csv',
  '.tsv',
]);

function normalizeRel(p: string): string {
  return p.replace(/^\/workspace\/?/, '').replace(/^\/+/, '');
}

function extOf(name: string): string {
  return name.includes('.') ? `.${name.split('.').pop()?.toLowerCase()}` : '';
}

export function Hi0PreviewApp({
  filePath,
  recentFiles = [],
  onSelectFile,
}: Hi0PreviewAppProps) {
  const { t } = useI18n();
  const [zoom, setZoom] = useState(100);
  const [rotation, setRotation] = useState(0);
  const [tableRows, setTableRows] = useState<string[][] | null>(null);
  const [scannedFiles, setScannedFiles] = useState<Array<{ path: string; name: string }>>([]);

  const rel = filePath ? normalizeRel(filePath) : '';
  const ext = extOf(rel);
  const fileUrl = rel ? `/api/space/file?path=${encodeURIComponent(rel)}` : '';
  const isImage = IMAGE_EXTS.has(ext);
  const isPdf = ext === '.pdf';
  const isHtml = ext === '.html' || ext === '.htm';
  const isAudio = AUDIO_EXTS.has(ext);
  const isCsv = ext === '.csv' || ext === '.tsv';

  // Auto-load recent previewable files from workspace when opening Preview directly
  useEffect(() => {
    if (rel) return;
    let cancelled = false;
    const scan = async () => {
      const found: Array<{ path: string; name: string; mtimeMs: number }> = [];
      for (const dir of ['out', 'downloads', '']) {
        try {
          const res = await fetch(`/api/space/ls?path=${encodeURIComponent(dir)}`);
          if (!res.ok) continue;
          const data = (await res.json()) as {
            ok?: boolean;
            entries?: Array<{ name: string; path: string; isDirectory: boolean; ext: string; mtimeMs: number }>;
          };
          for (const ent of data.entries ?? []) {
            if (!ent.isDirectory && PREVIEWABLE_EXTS.has(ent.ext)) {
              found.push({ path: ent.path, name: ent.name, mtimeMs: ent.mtimeMs });
            }
          }
        } catch {
          // Ignore transient errors
        }
      }
      found.sort((a, b) => b.mtimeMs - a.mtimeMs);
      if (!cancelled) {
        setScannedFiles(found.slice(0, 24).map(({ path, name }) => ({ path, name })));
      }
    };
    void scan();
    return () => {
      cancelled = true;
    };
  }, [rel]);

  useEffect(() => {
    setZoom(100);
    setRotation(0);
    setTableRows(null);
    if (!isCsv || !rel) return;
    let cancelled = false;
    void fetch(`/api/space/text?path=${encodeURIComponent(rel)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { ok?: boolean; content?: string } | null) => {
        if (cancelled || !data?.ok || typeof data.content !== 'string') return;
        const delim = ext === '.tsv' ? '\t' : ',';
        const lines = data.content.split(/\r?\n/).filter((l) => l.trim().length > 0).slice(0, 150);
        setTableRows(lines.map((line) => line.split(delim)));
      })
      .catch(() => null);
    return () => {
      cancelled = true;
    };
  }, [rel, isCsv, ext]);

  const mergedRecents = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{ path: string; name: string }> = [];
    for (const item of [...recentFiles, ...scannedFiles]) {
      const clean = normalizeRel(item.path);
      if (seen.has(clean)) continue;
      if (!PREVIEWABLE_EXTS.has(extOf(item.name))) continue;
      seen.add(clean);
      list.push({ path: clean, name: item.name });
    }
    return list;
  }, [recentFiles, scannedFiles]);

  return (
    <div className="hi0-napp-main" style={{ flex: 1 }}>
      {rel ? (
        <div className="hi0-napp-toolbar">
          {onSelectFile ? (
            <button
              type="button"
              className="hi0-napp-btn"
              onClick={() => onSelectFile('')}
            >
              {t('preview.recentFiles')}
            </button>
          ) : null}
          <span className="hi0-macset__mono" style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis' }}>
            /workspace/{rel}
          </span>
          <button
            type="button"
            className="hi0-napp-btn"
            title={t('preview.revealInFinder')}
            aria-label={t('preview.revealInFinder')}
            onClick={() => void openInFinder(rel)}
          >
            <FolderOpen size={13} aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {!rel ? (
        <div className="hi0-preview__recents">
          <div className="hi0-preview__recents-head">{t('preview.recentFiles')}</div>
          {mergedRecents.length > 0 ? (
            <div className="hi0-preview__grid">
              {mergedRecents.map((item) => {
                const itemExt = extOf(item.name);
                const img = IMAGE_EXTS.has(itemExt);
                return (
                  <button
                    key={item.path}
                    type="button"
                    className="hi0-preview__tile"
                    onClick={() => onSelectFile?.(item.path)}
                  >
                    <span className="hi0-preview__tile-thumb">
                      {img ? (
                        <img
                          src={`/api/space/file?path=${encodeURIComponent(item.path)}`}
                          alt={item.name}
                          loading="lazy"
                        />
                      ) : itemExt === '.html' || itemExt === '.htm' ? (
                        <FileCode2 size={24} aria-hidden="true" />
                      ) : (
                        <FileText size={24} aria-hidden="true" />
                      )}
                    </span>
                    <span className="hi0-preview__tile-name">{item.name}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="hi0-macset__empty">{t('preview.noFiles')}</div>
          )}
        </div>
      ) : isImage ? (
        <div className="hi0-preview__stage">
          <div className="hi0-preview__canvas">
            <img
              src={fileUrl}
              alt={rel}
              style={{
                maxWidth: zoom === 100 ? '100%' : 'none',
                maxHeight: zoom === 100 ? '100%' : 'none',
                width: zoom === 100 ? 'auto' : `${zoom}%`,
                transform: `rotate(${rotation}deg)`,
                borderRadius: 6,
                transition: 'transform 160ms ease',
              }}
            />
          </div>
          <div className="hi0-preview__capsule" role="toolbar" aria-label={t('preview.imageControlsAria')}>
            <button
              type="button"
              className="hi0-preview__cap-btn"
              aria-label={t('preview.zoomOut')}
              title={t('preview.zoomOut')}
              disabled={zoom <= 25}
              onClick={() => setZoom((z) => Math.max(25, z - 25))}
            >
              <ZoomOut size={14} aria-hidden="true" />
            </button>
            <span className="hi0-preview__cap-readout">{zoom}%</span>
            <button
              type="button"
              className="hi0-preview__cap-btn"
              aria-label={t('preview.zoomIn')}
              title={t('preview.zoomIn')}
              disabled={zoom >= 300}
              onClick={() => setZoom((z) => Math.min(300, z + 25))}
            >
              <ZoomIn size={14} aria-hidden="true" />
            </button>
            <span className="hi0-preview__cap-sep" aria-hidden="true" />
            <button
              type="button"
              className="hi0-preview__cap-btn"
              aria-label={t('preview.fitWindow')}
              title={t('preview.fitWindow')}
              disabled={zoom === 100 && rotation === 0}
              onClick={() => {
                setZoom(100);
                setRotation(0);
              }}
            >
              <Maximize2 size={13} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="hi0-preview__cap-btn"
              aria-label={t('preview.rotateAria')}
              title={t('preview.rotateTitle')}
              onClick={() => setRotation((r) => (r + 90) % 360)}
            >
              <RotateCw size={14} aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : isPdf || isHtml ? (
        <iframe
          className="hi0-preview__frame"
          title={rel}
          src={fileUrl}
          sandbox={isHtml ? 'allow-scripts' : undefined}
        />
      ) : isAudio ? (
        <div className="hi0-preview__canvas">
          <audio src={fileUrl} controls />
        </div>
      ) : isCsv && tableRows ? (
        <div className="hi0-preview__table-wrap">
          <table className="hi0-preview__table">
            <thead>
              <tr>
                {(tableRows[0] ?? []).map((cell, idx) => (
                  <th key={idx}>{cell}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {tableRows.slice(1).map((row, rIdx) => (
                <tr key={rIdx}>
                  {row.map((cell, cIdx) => (
                    <td key={cIdx}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="hi0-preview__canvas">
          <div className="hi0-macset__empty">{ext || t('preview.unknownFormat')}</div>
        </div>
      )}
    </div>
  );
}
