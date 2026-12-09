// Draggable divider between two panes. Pointer drag, arrow keys (16 px / 1% steps), double click = default.
import { useRef } from 'preact/hooks';
import { lt } from './strings';

export function Splitter(p: {
  value: number; onChange: (v: number) => void; onReset: () => void;
  /** Value change per dragged pixel (1 for widths in px, 1/width for ratios). */
  perPixel?: number; step?: number; min: number; max: number; label: string;
  /** Dragging well past the minimum (half of it) hides the pane, like in Obsidian / VS Code. */
  onCollapse?: () => void;
}) {
  const drag = useRef<{ x: number; start: number } | null>(null);
  const per = p.perPixel ?? 1;
  return (
    <div class="splitter" role="separator" aria-orientation="vertical" aria-label={p.label} title={lt('resizePane')} tabIndex={0}
      aria-valuenow={Math.round(p.value * 100) / 100} aria-valuemin={p.min} aria-valuemax={p.max}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
        drag.current = { x: e.clientX, start: p.value };
        document.body.classList.add('resizing');
      }}
      onPointerMove={(e) => {
        if (!drag.current) return;
        const v = drag.current.start + (e.clientX - drag.current.x) * per;
        if (p.onCollapse && v < p.min / 2) {
          drag.current = null;
          document.body.classList.remove('resizing');
          p.onCollapse();
        } else p.onChange(v);
      }}
      onPointerUp={() => { drag.current = null; document.body.classList.remove('resizing'); }}
      onPointerCancel={() => { drag.current = null; document.body.classList.remove('resizing'); }}
      onDblClick={p.onReset}
      onKeyDown={(e) => {
        const step = p.step ?? 16;
        if (e.key === 'ArrowLeft') { e.preventDefault(); p.onChange(p.value - step); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); p.onChange(p.value + step); }
        else if (e.key === 'Home') { e.preventDefault(); p.onChange(p.min); }
        else if (e.key === 'End') { e.preventDefault(); p.onChange(p.max); }
      }}>
      <span class="splitter-hit" />
    </div>
  );
}
