import { useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FileJson,
  XCircle,
} from 'lucide-react';
import {
  HI0_BRAND_SPEC,
  renderAgentJsonSpec,
  renderAgentMarkdownSpec,
} from '../hi0-brand-spec';

export type AgentSpecFormat = 'markdown' | 'json';

export interface AgentSpecViewProps {
  defaultFormat?: AgentSpecFormat;
}

/**
 * Always mounted in the DOM so AI Agents inspecting Human View still discover
 * the complete structured Hi0 Design System & Brand specification.
 */
export function AgentJsonLdScript() {
  const jsonLd = useMemo(() => {
    const parsed = JSON.parse(renderAgentJsonSpec()) as Record<string, unknown>;
    const doc = {
      '@context': 'https://schema.org',
      '@type': 'TechArticle',
      identifier: 'hi0-design-system-spec',
      name: `${HI0_BRAND_SPEC.name} (${HI0_BRAND_SPEC.shortName})`,
      version: HI0_BRAND_SPEC.version,
      dateModified: HI0_BRAND_SPEC.updatedAt,
      encodingFormat: 'application/json',
      url: HI0_BRAND_SPEC.endpoints.agentPortal,
      mainEntity: parsed,
    };
    return JSON.stringify(doc).replace(/<\/script/gi, '<\\/script');
  }, []);

  return (
    <script
      type="application/ld+json"
      id="hi0-design-system-spec"
      dangerouslySetInnerHTML={{ __html: jsonLd }}
    />
  );
}

export function AgentSpecView({ defaultFormat = 'markdown' }: AgentSpecViewProps) {
  const [format, setFormat] = useState<AgentSpecFormat>(defaultFormat);
  const [copied, setCopied] = useState(false);

  const markdownContent = useMemo(() => renderAgentMarkdownSpec(), []);
  const jsonContent = useMemo(() => renderAgentJsonSpec(), []);

  const activeContent = format === 'markdown' ? markdownContent : jsonContent;
  const activeFilename = format === 'markdown' ? 'brand.md' : 'brand.json';
  const activeMime = format === 'markdown' ? 'text/markdown;charset=utf-8' : 'application/json;charset=utf-8';

  const stats = useMemo(() => {
    const lines = activeContent.split('\n').length;
    const kb = (new TextEncoder().encode(activeContent).length / 1024).toFixed(1);
    return { lines, kb };
  }, [activeContent]);

  const handleCopy = () => {
    void navigator.clipboard?.writeText(activeContent);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  const handleDownload = () => {
    const blob = new Blob([activeContent], { type: activeMime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeFilename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <section className="hig-section bb-agent-view" aria-label="Hi0 Agent 机器可读规范">
      {/* Quick-reference MUST / MUST NOT checklist bar */}
      <div className="bb-agent-rules">
        <article className="bb-agent-rule-card bb-agent-rule-card--must">
          <div className="bb-agent-rule-card__head">
            <CheckCircle2 size={14} aria-hidden="true" />
            <strong>MUST · 必守铁律</strong>
          </div>
          <ul className="bb-agent-rule-list">
            {HI0_BRAND_SPEC.mustRules.map((rule) => (
              <li key={rule}>{rule}</li>
            ))}
          </ul>
        </article>

        <article className="bb-agent-rule-card bb-agent-rule-card--mustnot">
          <div className="bb-agent-rule-card__head">
            <XCircle size={14} aria-hidden="true" />
            <strong>MUST NOT · 明确禁止</strong>
          </div>
          <ul className="bb-agent-rule-list">
            {HI0_BRAND_SPEC.mustNotRules.map((rule) => (
              <li key={rule}>{rule}</li>
            ))}
          </ul>
        </article>
      </div>

      {/* Machine-readable Spec Viewer */}
      <div className="bb-agent-panel">
        <div className="bb-agent-toolbar">
          <div className="hig-seg" role="tablist" aria-label="规范格式">
            <button
              type="button"
              role="tab"
              className="hig-seg__btn"
              aria-selected={format === 'markdown'}
              aria-pressed={format === 'markdown'}
              onClick={() => setFormat('markdown')}
            >
              <FileCode2 size={12} aria-hidden="true" />
              <span>Markdown (LLMs / Prompt)</span>
            </button>
            <button
              type="button"
              role="tab"
              className="hig-seg__btn"
              aria-selected={format === 'json'}
              aria-pressed={format === 'json'}
              onClick={() => setFormat('json')}
            >
              <FileJson size={12} aria-hidden="true" />
              <span>JSON (Structured Tokens)</span>
            </button>
          </div>

          <div className="bb-agent-links">
            <a
              className="hig-btn"
              href={HI0_BRAND_SPEC.endpoints.markdown}
              target="_blank"
              rel="noreferrer"
            >
              <span>/brand.md</span>
              <ExternalLink size={12} aria-hidden="true" />
            </a>
            <a
              className="hig-btn"
              href={HI0_BRAND_SPEC.endpoints.json}
              target="_blank"
              rel="noreferrer"
            >
              <span>/brand.json</span>
              <ExternalLink size={12} aria-hidden="true" />
            </a>
          </div>

          <div className="bb-agent-actions">
            <button
              type="button"
              className="hig-btn hig-btn--primary"
              onClick={handleCopy}
            >
              {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
              <span>{copied ? '已复制' : `复制 ${format === 'markdown' ? 'Markdown' : 'JSON'}`}</span>
            </button>
            <button
              type="button"
              className="hig-btn"
              onClick={handleDownload}
            >
              <Download size={13} aria-hidden="true" />
              <span>下载 {activeFilename}</span>
            </button>
          </div>
        </div>

        <div className="bb-agent-meta">
          <span className="bb-agent-meta__item">
            <code>{activeFilename}</code>
          </span>
          <span className="bb-agent-meta__item">{stats.lines} lines · {stats.kb} KB</span>
          <span className="bb-agent-meta__item">SSOT v{HI0_BRAND_SPEC.version}</span>
          <span className="bb-agent-meta__item">
            <code>{HI0_BRAND_SPEC.endpoints.tokensSource}</code>
          </span>
        </div>

        <pre className="bb-agent-code" tabIndex={0} aria-label={`${activeFilename} 内容`}>
          <code>{activeContent}</code>
        </pre>
      </div>
    </section>
  );
}
