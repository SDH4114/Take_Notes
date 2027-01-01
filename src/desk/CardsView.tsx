// All cards written in the notes: find, edit, delete, go to the note or the page.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { findCards, hasCards, withPictures, type Card, type Written } from '@/src/cards/cards';
import { send } from '@/src/core/messages';
import type { Clip, Project } from '@/src/core/types';
import { isHttpUrl } from '@/src/core/util';
import { Empty, errText, IconButton, INBOX, useUi } from '@/src/ui/components';
import { Icon } from '@/src/ui/icons';
import { ut } from '@/src/ui/strings';
import { t as ct } from '@/src/cards/strings';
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

/** Stays open: cards are written one after another. */
function NewCard(p: { projects: Project[]; project: string; onAdded: () => Promise<void>; onClose?: () => void }) {
  const ui = useUi();
  const [front, setFront] = useState(''), [back, setBack] = useState('');
  const [project, setProject] = useState(p.project || INBOX);
  const question = useRef<HTMLTextAreaElement>(null), busy = useRef(false);
  // Opened by its button: ready to type. `autofocus` works only while a page loads.
  useEffect(() => { if (p.onClose) question.current?.focus(); }, []);
  useEffect(() => { if (p.project) setProject(p.project); }, [p.project]);
  const ready = !!front.trim() && !!back.trim();
  const add = async () => {
    if (!ready || busy.current) return;
    busy.current = true;
    try {
      const { note } = await send('card/add', { front, back, own: { projectId: project === INBOX ? null : project } });
      setFront('');
      setBack('');
      question.current?.focus();
      const linked = await send('slate/state').then((s) => s.linked && !s.error, () => false);
      ui.toast(linked ? t('cardAddedSlate') : t('cardAdded', { note }));
      await p.onAdded();
    } catch (e) { ui.toast(errText(e), true); } finally { busy.current = false; }
  };
  return (
    <form class="card-new" aria-label={ct('title')} onSubmit={(e) => { e.preventDefault(); void add(); }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') p.onClose?.();
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void add(); }
      }}>
      <textarea ref={question} class="input" rows={3} placeholder={t('question')} aria-label={t('question')} value={front} onInput={(e) => setFront(e.currentTarget.value)} />
      <textarea class="input" rows={3} placeholder={t('answer')} aria-label={t('answer')} value={back} onInput={(e) => setBack(e.currentTarget.value)} />
      <div class="row">
        <select class="input" value={project} aria-label={ut('project')} onChange={(e) => setProject(e.currentTarget.value)}>
          <option value={INBOX}>{ut('inbox')}</option>
          {p.projects.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
        <span class="grow" />
        {p.onClose && <button type="button" class="btn ghost" onClick={p.onClose}>{ut('cancel')}</button>}
        <button type="submit" class="btn primary" disabled={!ready}>{t('add')}</button>
      </div>
    </form>
  );
}

export function CardsView(p: { clips: Clip[]; projects: Project[]; onOpen: (c: Clip) => void; onChanged: () => Promise<void> }) {
  const ui = useUi();
  const [query, setQuery] = useState('');
  const [project, setProject] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<{ key: string; front: string; back: string } | null>(null);
  const edited = useRef<HTMLTextAreaElement>(null);
  useEffect(() => edited.current?.focus(), [editing?.key]);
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

  // The first card leaves the form where it was: the next one is likely to follow.
  const added = async () => { setAdding(true); await p.onChanged(); };
  const form = (adding || !all.length) && <NewCard key="new" projects={p.projects} project={project} onAdded={added} onClose={all.length ? () => setAdding(false) : undefined} />;
  if (!all.length) return <div class="page">{form}<Empty icon="layers" title={t('noCards')} text={t('noCardsText')} /></div>;
  return (
    <div class="page">
      {form}
      <div class="page-tools">
        <label class="search"><Icon name="search" size={14} />
          <input class="search-input" value={query} placeholder={t('searchCards')} aria-label={t('searchCards')} onInput={(e) => { setQuery(e.currentTarget.value); setLimit(PAGE); }} /></label>
        <select class="input" value={project} aria-label={ut('project')} onChange={(e) => setProject(e.currentTarget.value)}>
          <option value="">{t('allProjects')}</option><option value={INBOX}>{ut('inbox')}</option>
          {p.projects.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
        <span class="muted small">{t('nCards', { n: shown.length })}</span>
        <span class="grow" />
        {!adding && <button type="button" class="btn primary" onClick={() => setAdding(true)}><Icon name="plus" size={14} />{ct('title')}</button>}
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
                  <textarea ref={edited} class="input" rows={3} aria-label={t('question')} value={editing.front} onInput={(e) => setEditing({ ...editing, front: e.currentTarget.value })} />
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
