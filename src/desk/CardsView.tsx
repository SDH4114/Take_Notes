// All cards written in the notes: find, edit, delete, go to the note or the page.
import { useMemo, useState } from 'preact/hooks';
import { findCards, hasCards, withPictures, type Card, type Written } from '@/src/cards/cards';
import { send } from '@/src/core/messages';
import type { Clip, Project } from '@/src/core/types';
import { isHttpUrl } from '@/src/core/util';
import { Empty, errText, IconButton, INBOX, useUi } from '@/src/ui/components';
import { Icon } from '@/src/ui/icons';
import { ut } from '@/src/ui/strings';
import { Side } from './Side';
import { t } from './strings';

const PAGE = 60;
export interface Found { clip: Clip; card: Written; /** Address of the page it was made on. */ url: string }

/** Cards made on pages stand under a heading with the link to the page. */
function pageOf(lines: readonly string[], from: number, clip: Clip): string {
  for (let i = from; i >= 0; i--) {
    if (!lines[i]!.startsWith('## ')) continue;
    const url = /\]\(<?([^>)\s]+)>?\)\s*$/.exec(lines[i]!)?.[1] ?? '';
    return isHttpUrl(url) ? url : clip.source.url;
  }
  return clip.source.url;
}

export function allCards(clips: readonly Clip[]): Found[] {
  return clips.filter(hasCards).flatMap((clip) => {
    const lines = clip.markdown.split(/\r?\n/);
    return findCards(clip.markdown, clip.tags).filter((c) => !c.flip).map((card) => ({ clip, card, url: pageOf(lines, card.from, clip) }));
  });
}

export function CardsView(p: { clips: Clip[]; projects: Project[]; onOpen: (c: Clip) => void; onChanged: () => Promise<void> }) {
  const ui = useUi();
  const [query, setQuery] = useState('');
  const [project, setProject] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [editing, setEditing] = useState<{ key: string; front: string; back: string } | null>(null);
  const all = useMemo(() => allCards(p.clips), [p.clips]);
  const shown = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return all.filter(({ clip, card }) => (!project || (clip.projectId ?? INBOX) === project)
      && words.every((w) => `${card.front}\n${card.back}\n${clip.title}`.toLowerCase().includes(w)));
  }, [all, query, project]);

  const change = async ({ clip, card }: Found, next: Card | null) => {
    const { front, back, kind, from } = card;
    try {
      await send('card/change', { clip: clip.id, card: { front, back, kind, from }, next });
      setEditing(null);
      await p.onChanged();
    } catch (e) { ui.toast(errText(e), true); }
  };
  const remove = async (f: Found) => {
    if (await ui.confirm(t('deleteCard'), { message: t('deleteCardText', { note: f.clip.title }), okLabel: ut('delete'), danger: true })) await change(f, null);
  };

  if (!all.length) return <div class="page"><Empty icon="layers" title={t('noCards')} text={t('noCardsText')} /></div>;
  return (
    <div class="page">
      <div class="page-tools">
        <label class="search"><Icon name="search" size={14} />
          <input class="search-input" value={query} placeholder={t('searchCards')} aria-label={t('searchCards')} onInput={(e) => { setQuery(e.currentTarget.value); setLimit(PAGE); }} /></label>
        <select class="input" value={project} aria-label={ut('project')} onChange={(e) => setProject(e.currentTarget.value)}>
          <option value="">{t('allProjects')}</option><option value={INBOX}>{ut('inbox')}</option>
          {p.projects.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
        <span class="muted small">{t('nCards', { n: shown.length })}</span>
      </div>
      <ul class="cards">
        {shown.slice(0, limit).map((f) => {
          const { clip, card, url } = f;
          const key = `${clip.id}:${card.from}:${card.front}`;
          return (
            <li key={key} class="card-row">
              {editing?.key === key ? (
                <form class="card-edit" onSubmit={(e) => { e.preventDefault(); void change(f, { front: editing.front, back: editing.back }); }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') setEditing(null);
                    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void change(f, { front: editing.front, back: editing.back }); }
                  }}>
                  <textarea class="input" rows={3} autoFocus aria-label={t('question')} value={editing.front} onInput={(e) => setEditing({ ...editing, front: e.currentTarget.value })} />
                  <textarea class="input" rows={3} aria-label={t('answer')} value={editing.back} onInput={(e) => setEditing({ ...editing, back: e.currentTarget.value })} />
                  <div class="row"><button type="submit" class="btn primary sm" disabled={!editing.front.trim() || !editing.back.trim()}>{ut('save')}</button>
                    <button type="button" class="btn ghost sm" onClick={() => setEditing(null)}>{ut('cancel')}</button></div>
                </form>
              ) : (
                <>
                  <Side text={withPictures(card.front, clip.markdown)} />
                  <Side text={withPictures(card.back, clip.markdown)} />
                </>
              )}
              <footer class="muted small">
                <button type="button" class="crumb" title={t('openNote')} onClick={() => p.onOpen(clip)}><Icon name="note" size={12} />{clip.title}</button>
                {card.kind === 'both' && <span title={t('both')}>⇄</span>}
                <span class="grow" />
                {url && <a class="icon-btn sm" href={url} target="_blank" rel="noopener noreferrer" title={t('source')} aria-label={t('source')}><Icon name="external" size={13} /></a>}
                {/* Hidden words are a sentence of the note: it is edited there. */}
                <IconButton icon="pencil" size="sm" title={card.kind === 'cloze' ? t('openNote') : t('editCard')}
                  onClick={() => (card.kind === 'cloze' ? p.onOpen(clip) : setEditing({ key, front: card.front, back: card.back }))} />
                {card.kind !== 'cloze' && <IconButton icon="trash" size="sm" danger title={ut('delete')} onClick={() => void remove(f)} />}
              </footer>
            </li>
          );
        })}
      </ul>
      {shown.length > limit && <button type="button" class="btn page-more" onClick={() => setLimit(limit + PAGE)}>+{Math.min(PAGE, shown.length - limit)}</button>}
    </div>
  );
}
