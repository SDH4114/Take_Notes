// Cards of today, lent by Slate: it chooses them and keeps the schedule, the page asks and sends the answers back.
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { send } from '@/src/core/messages';
import type { Grade, SlateCard, SlateStudy, StudyAct } from '@/src/slate/protocol';
import { Empty, errText, IconButton, useUi } from '@/src/ui/components';
import { Icon } from '@/src/ui/icons';
import { SlateGate } from './SlateGate';
import { Side } from './Side';
import { t } from './strings';

const GRADES: Grade[] = ['again', 'hard', 'good', 'easy'];
/** A card that was not remembered comes again after this many others. */
const APART = 4;

/** The first card that was not asked a moment ago; if all were, the one asked longest ago. */
export function nextCard(cards: readonly SlateCard[], asked: readonly string[]): SlateCard | undefined {
  const recent = asked.slice(-APART);
  return cards.find((c) => !recent.includes(c.id)) ?? [...cards].sort((a, b) => recent.lastIndexOf(a.id) - recent.lastIndexOf(b.id))[0];
}

export function StudyView() {
  const ui = useUi();
  const [data, setData] = useState<SlateStudy | null>(null);
  const [problem, setProblem] = useState('');
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState<SlateCard[]>([]);
  const busy = useRef(false);
  const box = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try { setData(await send('slate/study', {})); setProblem(''); } catch (e) { setProblem(errText(e)); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const card = data ? nextCard(data.cards, done.map((c) => c.id)) : undefined;
  useEffect(() => { box.current?.focus(); }, [card?.id, open, !!data]);

  /** True: the app has it. */
  const act = async (what: StudyAct): Promise<boolean> => {
    if (busy.current) return false;
    busy.current = true;
    try {
      setData(await send('slate/study', { act: what }));
      return true;
    } catch (e) {
      // The answer is not lost silently: the card stays on the screen.
      if (errText(e) === 'offline') ui.toast(t('openSlate'), true); else setProblem(errText(e));
      return false;
    } finally { busy.current = false; }
  };
  const grade = async (how: Grade) => {
    if (!card || !(await act({ do: 'answer', id: card.id, grade: how, reps: card.memory?.reps ?? 0 }))) return;
    setDone((d) => [...d, card]);
    setOpen(false);
  };
  const undo = async () => {
    const last = done.at(-1);
    if (!last || !(await act({ do: 'undo', id: last.id, before: last.memory, reps: (last.memory?.reps ?? 0) + 1 }))) return;
    setDone((d) => d.slice(0, -1));
    setOpen(false);
  };
  const onKey = (e: KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.code === 'KeyZ') void undo();
    else if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest('button, a, input')) return;
    else if (!open && card && (e.key === ' ' || e.key === 'Enter')) setOpen(true);
    else if (open && (e.key === ' ' || e.key === 'Enter')) void grade('good');
    else if (open && /^[1-4]$/.test(e.key)) void grade(GRADES[Number(e.key) - 1]!);
    else return;
    e.preventDefault();
  };

  if (problem) return <SlateGate icon="cap" title={t('withSlate')} pitch={t('studyPitch')} problem={problem} retry={() => void load()} />;
  if (!data) return <div class="page" />;
  const all = done.length + data.ready;
  return (
    <div class="page study" ref={box} tabIndex={-1} onKeyDown={onKey}>
      <div class="study-bar">
        <span class="progress"><i style={{ width: `${all ? (done.length / all) * 100 : 100}%` }} /></span>
        <span class="muted small">{t('left', { n: data.ready })}</span>
        <IconButton icon="undo" title={`${t('undo')} (⌘/Ctrl+Z)`} disabled={!done.length} onClick={() => void undo()} />
      </div>
      {card ? (
        <>
          <article class="flash" key={`${card.id}${done.length}`} onClick={(e) => { if (!(e.target as HTMLElement).closest('a')) setOpen(true); }}>
            <Side text={card.cloze && open ? card.back : card.front} />
            {open && !card.cloze && <div class="flash-back"><Side text={card.back} /></div>}
            <span class="muted small">{card.from}</span>
          </article>
          <div class="grades">
            {open ? GRADES.map((g, i) => (
              <button type="button" key={g} class={`grade ${g}`} onClick={() => void grade(g)}>
                <b>{t(g)}</b><small>{card.next[i] ? t('days', { n: card.next[i]! }) : t('today')}</small><kbd class="kbd">{i + 1}</kbd>
              </button>
            )) : <button type="button" class="btn primary lg" onClick={() => setOpen(true)}>{t('show')}</button>}
          </div>
        </>
      ) : data.total
        ? <Empty icon="checkCircle" title={t('studyDone')} text={t('studyDoneText', { n: data.total })} />
        : <Empty icon="layers" title={t('noCards')} text={t('noCardsText')} />}
      {!card && done.length > 0 && <button type="button" class="btn" onClick={() => void undo()}><Icon name="undo" size={14} />{t('undo')}</button>}
    </div>
  );
}
