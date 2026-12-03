import { Fragment, type ReactNode } from 'react';

function renderInline(line: string): ReactNode[] {
  const tokens: ReactNode[] = [];
  const pattern = /(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/g;
  let lastIndex = 0;
  let idx = 0;
  for (const match of line.matchAll(pattern)) {
    const start = match.index ?? 0;
    if (start > lastIndex) {
      tokens.push(line.slice(lastIndex, start));
    }
    const raw = match[0];
    if (raw.startsWith('`') && raw.endsWith('`')) {
      tokens.push(<code key={idx++}>{raw.slice(1, -1)}</code>);
    } else if (raw.startsWith('**') && raw.endsWith('**')) {
      tokens.push(<strong key={idx++}>{raw.slice(2, -2)}</strong>);
    } else if (raw.startsWith('[')) {
      const split = raw.indexOf('](');
      const label = split > 1 ? raw.slice(1, split) : raw;
      // Preserve Hi0's navigation boundary: model links never navigate the native shell.
      tokens.push(
        <span key={idx++} className="hi0-prose__link">
          {label}
        </span>,
      );
    }
    lastIndex = start + raw.length;
  }
  if (lastIndex < line.length) {
    tokens.push(line.slice(lastIndex));
  }
  return tokens;
}

export function SafeMarkdown({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  const fenceSplit = text.split(/(```[\s\S]*?```)/g);

  fenceSplit.forEach((segment, segIdx) => {
    if (!segment) return;
    if (segment.startsWith('```') && segment.endsWith('```')) {
      const inner = segment.slice(3, -3).replace(/^[a-zA-Z0-9_-]*\n/, '');
      blocks.push(
        <pre key={`code-${segIdx}`} className="hi0-prose__pre">
          <code>{inner}</code>
        </pre>,
      );
      return;
    }

    const paragraphs = segment.split(/\r?\n\s*\r?\n/);
    paragraphs.forEach((para, pIdx) => {
      const trimmed = para.trim();
      if (!trimmed) return;
      const lines = trimmed.split(/\r?\n/);
      const isBulletList = lines.every((l) => /^\s*[-*+]\s+/.test(l));
      if (isBulletList) {
        blocks.push(
          <ul key={`ul-${segIdx}-${pIdx}`} className="hi0-prose__list">
            {lines.map((l, li) => (
              <li key={li}>{renderInline(l.replace(/^\s*[-*+]\s+/, ''))}</li>
            ))}
          </ul>,
        );
        return;
      }
      const isOrderedList = lines.every((l) => /^\s*\d+[.)]\s+/.test(l));
      if (isOrderedList) {
        blocks.push(
          <ol key={`ol-${segIdx}-${pIdx}`} className="hi0-prose__list">
            {lines.map((l, li) => (
              <li key={li}>{renderInline(l.replace(/^\s*\d+[.)]\s+/, ''))}</li>
            ))}
          </ol>,
        );
        return;
      }
      if (/^#{1,3}\s+/.test(trimmed) && lines.length === 1) {
        blocks.push(
          <p key={`h-${segIdx}-${pIdx}`} className="hi0-prose__heading">
            {renderInline(trimmed.replace(/^#{1,3}\s+/, ''))}
          </p>,
        );
        return;
      }
      blocks.push(
        <p key={`p-${segIdx}-${pIdx}`}>
          {lines.map((line, li) => (
            <Fragment key={li}>
              {li > 0 ? <br /> : null}
              {renderInline(line)}
            </Fragment>
          ))}
        </p>,
      );
    });
  });

  return <div className="hi0-prose">{blocks}</div>;
}
