import { useState } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  Bot,
  Check,
  Copy,
  Moon,
  Printer,
  Sun,
} from 'lucide-react';
import { Hi0Wordmark } from '../../components/Hi0BootLogo';
import { HI0_BRAND_SPEC, renderAgentMarkdownSpec } from '../hi0-brand-spec';

export type BrandViewMode = 'human' | 'agent';
export type BrandThemeMode = 'light' | 'dark';

export interface BrandHeroHudProps {
  viewMode: BrandViewMode;
  onChangeViewMode: (mode: BrandViewMode) => void;
  theme: BrandThemeMode;
  onChangeTheme: (theme: BrandThemeMode) => void;
  activeBreadcrumb: string;
  activeChapterId?: string;
  onSelectChapter?: (chapterId: string) => void;
  /** Optional convenience flag to also render BrandEditorialCover directly below the sticky bar. */
  showCover?: boolean;
}

export interface BrandEditorialCoverProps {
  activeChapterId?: string;
  onSelectChapter: (chapterId: string) => void;
}

function copyTextFallback(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    return navigator.clipboard.writeText(text);
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  document.execCommand('copy');
  document.body.removeChild(textarea);
  return Promise.resolve();
}

export function BrandEditorialCover({
  activeChapterId,
  onSelectChapter,
}: BrandEditorialCoverProps) {
  return (
    <section className="bb-cover" aria-label="Hi0 品牌与设计指南封面">
      <div className="bb-cover__meta">
        <span className="bb-eyebrow">
          HI0 HUMAN INTERFACE GUIDELINES · v{HI0_BRAND_SPEC.version}
        </span>
        <span className="bb-cover__updated">
          {HI0_BRAND_SPEC.updatedAt} · Human + Agent Dual-Readable
        </span>
      </div>

      <div className="bb-cover__hero">
        <h1 className="bb-cover__title">Hi0 品牌与设计系统</h1>
        <p className="bb-cover__northstar">{HI0_BRAND_SPEC.northStar}</p>
      </div>

      <nav className="bb-toc-grid" aria-label="章节目录">
        {HI0_BRAND_SPEC.chapters.map((chapter) => (
          <button
            key={chapter.id}
            type="button"
            className="bb-toc-cell"
            data-active={activeChapterId === chapter.id}
            onClick={() => onSelectChapter(chapter.id)}
          >
            <div className="bb-toc-cell__top">
              <span className="bb-toc-num">{chapter.num}</span>
              <span className="bb-toc-en">{chapter.en}</span>
              <ArrowUpRight size={14} className="bb-toc-arrow" aria-hidden="true" />
            </div>
            <strong className="bb-toc-title">{chapter.title}</strong>
            <span className="bb-toc-summary">{chapter.summary}</span>
          </button>
        ))}
      </nav>
    </section>
  );
}

export function BrandHeroHud({
  viewMode,
  onChangeViewMode,
  theme,
  onChangeTheme,
  activeBreadcrumb,
  activeChapterId,
  onSelectChapter,
  showCover = false,
}: BrandHeroHudProps) {
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  const handleCopyPrompt = () => {
    void copyTextFallback(renderAgentMarkdownSpec()).then(() => {
      setCopiedPrompt(true);
      window.setTimeout(() => setCopiedPrompt(false), 1800);
    });
  };

  const handlePrint = () => {
    window.print();
  };

  const hud = (
    <header className="bb-hud" role="banner">
      <div className="bb-hud__inner">
        <div className="bb-hud__left">
          <span className="bb-hud__brand">
            <Hi0Wordmark style={{ height: 17, width: 'auto' }} />
            <span className="hig-version-pill">HIG 2.0</span>
          </span>
          <span className="bb-hud__sep" aria-hidden="true" />
          <span className="bb-hud__crumb" aria-live="polite">
            {viewMode === 'agent' ? 'Agent 规范 · /brand.md' : activeBreadcrumb}
          </span>
        </div>

        <div className="bb-hud__controls">
          <div className="hig-seg bb-hud__mode" role="group" aria-label="视图模式">
            <button
              type="button"
              className="hig-seg__btn"
              aria-pressed={viewMode === 'human'}
              onClick={() => onChangeViewMode('human')}
            >
              <BookOpen size={12} aria-hidden="true" />
              <span>人类视图</span>
            </button>
            <button
              type="button"
              className="hig-seg__btn"
              aria-pressed={viewMode === 'agent'}
              onClick={() => onChangeViewMode('agent')}
            >
              <Bot size={12} aria-hidden="true" />
              <span>Agent 规范</span>
            </button>
          </div>

          <div className="hig-seg bb-hud__theme" role="group" aria-label="主题切换">
            <button
              type="button"
              className="hig-seg__btn"
              aria-pressed={theme === 'light'}
              onClick={() => onChangeTheme('light')}
            >
              <Sun size={12} aria-hidden="true" />
              <span>亮·云感</span>
            </button>
            <button
              type="button"
              className="hig-seg__btn"
              aria-pressed={theme === 'dark'}
              onClick={() => onChangeTheme('dark')}
            >
              <Moon size={12} aria-hidden="true" />
              <span>暗·深海</span>
            </button>
          </div>

          <button
            type="button"
            className="hig-btn hig-btn--primary bb-hud__copy-btn"
            onClick={handleCopyPrompt}
          >
            {copiedPrompt ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
            <span>{copiedPrompt ? '已复制 Prompt' : '复制 Agent Prompt'}</span>
          </button>

          <button
            type="button"
            className="hig-btn bb-hud__print-btn"
            onClick={handlePrint}
          >
            <Printer size={13} aria-hidden="true" />
            <span>导出 PDF</span>
          </button>
        </div>
      </div>
    </header>
  );

  if (!showCover || !onSelectChapter) {
    return hud;
  }

  return (
    <>
      {hud}
      <BrandEditorialCover
        activeChapterId={activeChapterId}
        onSelectChapter={onSelectChapter}
      />
    </>
  );
}
