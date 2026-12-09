// Quick switcher (Mod+O): jump to any note by title, folder or project; run a command. Enter opens,
// Mod+Enter opens in a new tab, Shift+Enter to the right.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Clip, Project } from '@/src/core/types';
import { Icon, type IconName } from '@/src/ui/icons';
import { ut } from '@/src/ui/strings';
import { clipIcon } from './logic';
import { lt } from './strings';

export interface Command { id: string; label: string; icon: IconName; hint?: string; run: () => void }

/** Notes matching every word of the query; title hits first, then the most recently edited. Pure, for tests. */
export function rankNotes(clips: readonly Clip[], projectName: (id: string | null) => string, query: string, limit = 50): Clip[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const scored: { c: Clip; s: number }[] = [];
  for (const c of clips) {
    const title = c.title.toLowerCase();
    const hay = `${title}\n${(c.section ?? '').toLowerCase()}\n${projectName(c.projectId).toLowerCase()}`;
    if (!words.every((w) => hay.includes(w))) continue;
    const s = !words.length ? 0 : words.every((w) => title.includes(w)) ? (title.startsWith(words[0]!) ? 2 : 1) : 0;
    scored.push({ c, s });
  }
  return scored.sort((a, b) => b.s - a.s || b.c.updatedAt.localeCompare(a.c.updatedAt)).slice(0, limit).map((x) => x.c);
}

export function QuickSwitcher(p: {
  clips: Clip[]; projects: Project[]; commands: Command[]; close: () => void;
  onOpen: (c: Clip, opts?: { newTab?: boolean; split?: boolean }) => void;
}) {
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => { input.current?.focus(); }, []);
  const projectName = (id: string | null) => (id === null ? ut('inbox') : p.projects.find((x) => x.id === id)?.name ?? '');
  const notes = useMemo(() => rankNotes(p.clips, projectName, q), [p.clips, p.projects, q]);
  const cmds = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return p.commands.filter((c) => words.every((w) => c.label.toLowerCase().includes(w)));
  }, [p.commands, q]);
  const rows: ({ kind: 'note'; c: Clip } | { kind: 'cmd'; c: Command })[] = [
    ...notes.map((c) => ({ kind: 'note' as const, c })), ...cmds.map((c) => ({ kind: 'cmd' as const, c })),
  ];
  useEffect(() => { setSel(0); }, [q]);
  useEffect(() => { listRef.current?.querySelector('.qs-row.on')?.scrollIntoView({ block: 'nearest' }); }, [sel]);

  const run = (i: number, opts?: { newTab?: boolean; split?: boolean }) => {
    const r = rows[i];
    if (!r) return;
    p.close();
    if (r.kind === 'note') p.onOpen(r.c, opts); else r.c.run();
  };

  return (
    <div class="dialog-backdrop qs-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) p.close(); }}>
      <div class="qs" role="dialog" aria-modal="true" aria-label={lt('quickOpen')}
        onKeyDown={(e) => {
          if (e.key === 'Escape') { e.preventDefault(); p.close(); }
          else if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(rows.length - 1, s + 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
          else if (e.key === 'Enter') { e.preventDefault(); run(sel, e.ctrlKey || e.metaKey ? { newTab: true } : e.shiftKey ? { split: true } : undefined); }
        }}>
        <div class="qs-input">
          <Icon name="search" size={15} />
          <input ref={input} value={q} placeholder={lt('quickPlaceholder')} aria-label={lt('quickPlaceholder')}
            role="combobox" aria-expanded="true" aria-controls="qs-list" onInput={(e) => setQ(e.currentTarget.value)} />
        </div>
        <div class="qs-list" id="qs-list" role="listbox" ref={listRef}>
          {!rows.length && <div class="qs-empty muted">{lt('noResults')}</div>}
          {rows.map((r, i) => (
            <div key={`${r.kind}:${r.c.id}`} role="option" aria-selected={i === sel} class={`qs-row ${i === sel ? 'on' : ''}`}
              onMouseMove={() => { if (i !== sel) setSel(i); }} onClick={(e) => run(i, e.ctrlKey || e.metaKey ? { newTab: true } : undefined)}>
              {r.kind === 'note' ? (
                <>
                  <Icon name={clipIcon(r.c)} size={15} />
                  <span class="qs-title truncate">{r.c.title.trim() || lt('untitled')}</span>
                  <span class="qs-meta truncate">{[projectName(r.c.projectId), ...(r.c.section ? r.c.section.split('/') : [])].join(' › ')}</span>
                </>
              ) : (
                <>
                  <Icon name={r.c.icon} size={15} />
                  <span class="qs-title truncate">{r.c.label}</span>
                  <span class="qs-meta">{r.c.hint ?? lt('commands')}</span>
                </>
              )}
            </div>
          ))}
        </div>
        <div class="qs-foot muted small">↵ {lt('quickOpen')} · ⌘/Ctrl+↵ {lt('openNewTab')} · ⇧+↵ {lt('openRight')}</div>
      </div>
    </div>
  );
}
