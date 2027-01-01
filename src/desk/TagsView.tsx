// All tags on the left; what carries the chosen one on the right.
import { useMemo, useState } from 'preact/hooks';
import { send } from '@/src/core/messages';
import { colorHex } from '@/src/core/colors';
import type { Clip, Highlight } from '@/src/core/types';
import { clipHighlightUrl } from '@/src/core/util';
import { clipTags } from '@/src/library/graph';
import { clipIcon, relativeDate, snippet } from '@/src/library/logic';
import { Empty, errText, IconButton, useUi } from '@/src/ui/components';
import { Icon } from '@/src/ui/icons';
import { ut } from '@/src/ui/strings';
import { allCards } from './CardsView';
import { Side } from './Side';
import { t } from './strings';
import { tagHolds, tagName, tagTree } from './tags';

const MOST = 100;

export function TagsView(p: { clips: Clip[]; highlights: Highlight[]; onOpen: (c: Clip) => void; onOpenHighlight: (h: Highlight, c: Clip) => void; onChanged: () => Promise<void> }) {
  const ui = useUi();
  const tree = useMemo(() => tagTree(p.clips), [p.clips]);
  const [picked, setPicked] = useState<string | null>(null);
  const tag = tree.some((x) => x.tag === picked) ? picked : (tree[0]?.tag ?? null);
  const clips = useMemo(() => (tag ? p.clips.filter((c) => clipTags(c).some((x) => tagHolds(tag, x))) : []), [p.clips, tag]);
  const marks = useMemo(() => {
    const note = new Map(clips.map((c) => [clipHighlightUrl(c), c]));
    return p.highlights.flatMap((h) => { const c = note.get(h.url); return c ? [{ h, c }] : []; });
  }, [clips, p.highlights]);
  const cards = useMemo(() => allCards(clips), [clips]);

  const change = async (to: string | null) => {
    if (!tag) return;
    try {
      const n = await send('tag/rename', { from: tag, to });
      if (to) setPicked(tagName(to));
      await p.onChanged();
      ui.toast(t('changedNotes', { n }));
    } catch (e) { ui.toast(errText(e), true); }
  };
  const rename = async () => {
    const to = await ui.prompt(`${t('renameTag')} #${tag}`, { value: tag!, placeholder: t('mergeHint'), okLabel: ut('save') });
    if (to && tagName(to) && tagName(to) !== tag) await change(to);
  };
  const remove = async () => {
    if (await ui.confirm(t('deleteTag'), { message: t('deleteTagText', { tag: tag! }), okLabel: t('deleteTag'), danger: true })) await change(null);
  };

  if (!tag) return <div class="page"><Empty icon="tag" title={t('noTags')} text={t('noTagsText')} /></div>;
  return (
    <div class="page tags-page">
      <nav class="tag-tree" aria-label={t('tags')}>
        {tree.map((x) => (
          <button type="button" key={x.tag} class={`nav-row ${x.tag === tag ? 'active' : ''}`} style={{ paddingLeft: `${8 + x.depth * 16}px` }} aria-current={x.tag === tag} title={`#${x.tag}`} onClick={() => setPicked(x.tag)}>
            <span class="muted">#</span><span class="nav-label truncate">{x.name}</span><span class="nav-count">{x.n}</span>
          </button>
        ))}
      </nav>
      <section class="tag-things">
        <header class="plan-head"><h2 class="truncate">#{tag}</h2>
          <IconButton icon="pencil" title={`${t('renameTag')}. ${t('mergeHint')}`} onClick={() => void rename()} />
          <IconButton icon="trash" danger title={t('deleteTag')} onClick={() => void remove()} /></header>
        <h3>{t('notes')}<small>{clips.length}</small></h3>
        {clips.slice(0, MOST).map((c) => (
          <button type="button" key={c.id} class="thing" onClick={() => p.onOpen(c)}>
            <Icon name={clipIcon(c)} size={15} /><span class="thing-words"><b class="truncate">{c.title}</b><small class="muted truncate">{relativeDate(c.updatedAt)}{c.note ? ` · ${snippet(c.note, 120)}` : ''}</small></span>
          </button>
        ))}
        {marks.length > 0 && <h3>{t('highlights')}<small>{marks.length}</small></h3>}
        {marks.slice(0, MOST).map(({ h, c }) => (
          <button type="button" key={h.id} class="thing" onClick={() => p.onOpenHighlight(h, c)}>
            <span class="hl-bar" style={{ background: colorHex(h.color) }} /><span class="thing-words"><span>{snippet(h.text, 240)}</span><small class="muted truncate">{c.title}</small></span>
          </button>
        ))}
        {cards.length > 0 && <h3>{t('cards')}<small>{cards.length}</small></h3>}
        {cards.slice(0, MOST).map(({ clip, card }) => (
          <button type="button" key={`${clip.id}:${card.from}:${card.front}`} class="thing" onClick={() => p.onOpen(clip)}>
            <Icon name="layers" size={15} /><span class="thing-words"><Side text={card.front} /><small class="muted truncate">{clip.title}</small></span>
          </button>
        ))}
      </section>
    </div>
  );
}
