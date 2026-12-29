import type { HighlightSpan } from '../search';

interface HighlightedTextProps {
  text: string;
  spans: HighlightSpan[];
  className?: string;
}

export function HighlightedText({ text, spans, className }: HighlightedTextProps) {
  if (spans.length === 0) {
    return <span className={className}>{text}</span>;
  }

  const ordered = [...spans]
    .filter((s) => s.end > s.start && s.start < text.length)
    .sort((a, b) => a.start - b.start || a.end - b.end);

  const nodes: React.ReactNode[] = [];
  let cursor = 0;

  for (let i = 0; i < ordered.length; i++) {
    const span = ordered[i];
    const start = Math.max(cursor, span.start);
    const end = Math.min(text.length, span.end);
    if (end <= start) continue;

    if (start > cursor) {
      nodes.push(<span key={`t-${cursor}`}>{text.slice(cursor, start)}</span>);
    }

    const markClass = span.variant === 'diff' ? 'hl hl--diff' : 'hl';
    nodes.push(
      <mark key={`m-${i}-${start}`} className={markClass}>
        {text.slice(start, end)}
      </mark>,
    );
    cursor = end;
  }

  if (cursor < text.length) {
    nodes.push(<span key={`t-${cursor}`}>{text.slice(cursor)}</span>);
  }

  return <span className={className}>{nodes}</span>;
}
