/** Truncate the middle of a string while keeping file extensions readable. */
export function middleTruncate(text: string, maxLength = 28): string {
  if (!text || text.length <= maxLength) return text;
  if (maxLength <= 5) return text.slice(0, Math.max(0, maxLength - 3)) + '...';

  const dot = text.lastIndexOf('.');
  const extLen = dot > 0 ? text.length - dot : 0;
  const hasExtension = dot > 0 && extLen >= 2 && extLen <= 9 && !/\s/.test(text.slice(dot));

  const ellipsis = '...';
  const budget = maxLength - ellipsis.length;
  if (hasExtension) {
    const ext = text.slice(dot);
    const stem = text.slice(0, dot);
    const tailStem = Math.min(6, Math.max(0, Math.min(stem.length, budget - ext.length - 3)));
    const tail = stem.slice(stem.length - tailStem) + ext;
    if (tail.length < budget) {
      const head = stem.slice(0, budget - tail.length);
      return `${head}${ellipsis}${tail}`;
    }
  }

  const headLen = Math.ceil(budget * 0.58);
  const tailLen = budget - headLen;
  return `${text.slice(0, headLen)}${ellipsis}${text.slice(text.length - tailLen)}`;
}

export function MiddleTruncate({ text, maxLength = 28, className }: { text: string; maxLength?: number; className?: string }) {
  return (
    <span className={className ? `middle-truncate ${className}` : 'middle-truncate'} title={text}>
      {middleTruncate(text, maxLength)}
    </span>
  );
}
