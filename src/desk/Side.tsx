import { useEffect, useRef } from 'preact/hooks';
import { setHtml } from '@/src/core/html';
import { renderMarkdown } from '@/src/ui/markdown';

/** One side of a card. */
export function Side({ text }: { text: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { setHtml(ref.current!, renderMarkdown(text)); }, [text]);
  return <div class="md card-side" ref={ref} />;
}
