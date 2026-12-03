/** Temporary plain-text presentation only; never declares a semantic reply type. */
export function shortBubbles(text: string): string[] | null {
  // Preserve incomplete replies, documents, code, links and media in the existing renderer.
  if (
    /回复未完成|尚未完成|```|~~~|https?:\/\/|\]\(|<[^>]+>|^\s*(?:#{1,6}\s|[-*+]\s|\d+[.)]\s|>|\|)/m.test(
      text,
    )
  ) {
    return null;
  }
  const paragraphs = text
    .trim()
    .split(/\r?\n[\t ]*\r?\n+/)
    .map((part) => part.trim());
  if (
    !paragraphs.length ||
    paragraphs.length > 4 ||
    paragraphs.some(
      (part) =>
        !part || part.includes('\n') || /[*_`~]/.test(part) || [...part].length > 120,
    )
  ) {
    return null;
  }
  if (paragraphs.reduce((size, part) => size + [...part].length, 0) > 300) return null;
  return paragraphs;
}
