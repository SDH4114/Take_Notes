// Calendar and tasks of Slate. Every change goes to the line of the note there; the list that comes back is shown.
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { send } from '@/src/core/messages';
import type { PlanAct, SlatePlan, SlateTask } from '@/src/slate/protocol';
import { errText, IconButton, useUi } from '@/src/ui/components';
import { Icon } from '@/src/ui/icons';
import { dayName, monthGrid, monthName, monthStart, shortDay, today, weekdayName } from './days';
import { SlateGate } from './SlateGate';
import { t } from './strings';

const REFRESH_MS = 20_000;
const FOLDED_KEY = 'tn-plan-folded';
const readFolded = (): string[] => {
  try {
    const got: unknown = JSON.parse(localStorage.getItem(FOLDED_KEY) ?? '[]');
    return Array.isArray(got) ? got.filter((x): x is string => typeof x === 'string') : [];
  } catch { return []; }
};
const byTime = (a: SlateTask, b: SlateTask) => (a.date ?? '9').localeCompare(b.date ?? '9') || (a.time ?? '99').localeCompare(b.time ?? '99');

export interface Group { id: 'late' | 'today' | 'soon' | 'someday'; tasks: SlateTask[] }
/** What waits, by nearness. Done tasks are seen only in their day. */
export function groupsOf(tasks: readonly SlateTask[], now: string): Group[] {
  const open = tasks.filter((x) => !x.done).sort(byTime);
  const all: Group[] = [
    { id: 'late', tasks: open.filter((x) => x.date && x.date < now) },
    { id: 'today', tasks: open.filter((x) => x.date === now) },
    { id: 'soon', tasks: open.filter((x) => x.date && x.date > now) },
    { id: 'someday', tasks: open.filter((x) => !x.date) },
  ];
  return all.filter((g) => g.tasks.length);
}
/** Tasks of a day, with repeating ones that come on it. */
export const tasksOn = (tasks: readonly SlateTask[], day: string): SlateTask[] =>
  tasks.filter((x) => x.date === day || x.ahead.includes(day)).sort((a, b) => Number(a.done) - Number(b.done) || (a.time ?? '99').localeCompare(b.time ?? '99'));

export function PlanView() {
  const ui = useUi();
  const now = today();
  const [data, setData] = useState<SlatePlan | null>(null);
  const [problem, setProblem] = useState('');
  const [month, setMonth] = useState(() => monthStart(now));
  const [day, setDay] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [folded, setFolded] = useState(readFolded);
  const fold = (id: string) => {
    const next = folded.includes(id) ? folded.filter((x) => x !== id) : [...folded, id];
    setFolded(next);
    try { localStorage.setItem(FOLDED_KEY, JSON.stringify(next)); } catch { /* storage unavailable: until the page is closed */ }
  };
  const grid = useMemo(() => monthGrid(month), [month]);
  const until = grid.at(-1)!;
  const turn = useRef(0);

  const ask = useCallback(async (act?: PlanAct): Promise<boolean> => {
    const mine = ++turn.current;
    try {
      const got = await send('slate/plan', { until, ...(act ? { act } : {}) });
      if (mine === turn.current) { setData(got); setProblem(''); }
      if (got.refused) ui.toast(t('moved'), true);
      return !got.refused;
    } catch (e) {
      if (act) ui.toast(errText(e) === 'offline' ? t('openSlate') : errText(e), true);
      else if (mine === turn.current) setProblem(errText(e));
      return false;
    }
  }, [until, ui]);
  useEffect(() => {
    const look = () => { if (document.visibilityState === 'visible') void ask(); };
    look();
    const timer = setInterval(look, REFRESH_MS);
    window.addEventListener('focus', look);
    return () => { clearInterval(timer); window.removeEventListener('focus', look); };
  }, [ask]);

  if (problem) return <SlateGate icon="calendar" title={t('withSlate')} pitch={t('planPitch')} problem={problem} retry={() => void ask()} />;
  if (!data) return <div class="page" />;
  const { tasks, stale = false } = data;
  const add = async (e: Event) => {
    e.preventDefault();
    if (text.trim() && await ask({ do: 'add', text: text.trim(), date: day, time: null })) setText('');
  };
  const line = ({ path, line: n, raw }: SlateTask) => ({ path, line: n, raw });
  const row = (x: SlateTask) => (
    <li key={`${x.path}:${x.line}`} class={`task ${x.done ? 'done' : ''}`}>
      <button type="button" class={`todo-check ${x.done ? 'on' : ''}`} role="checkbox" aria-checked={x.done} aria-label={x.plain}
        disabled={stale || (!!day && x.date !== day)} onClick={() => void ask({ do: 'check', done: !x.done, ...line(x) })}>{x.done && <Icon name="check" size={11} stroke={3} />}</button>
      <span class="task-words"><span>{x.plain}</span><small class="muted truncate">{x.from}</small></span>
      {x.flag && <span class="dot pink" />}
      {(x.date || x.time) && <span class={`task-when ${x.late && !x.done ? 'late' : ''}`}>{[x.date && x.date !== now && !day ? shortDay(x.date) : '', x.time?.slice(0, 5) ?? ''].filter(Boolean).join(', ')}</span>}
      {!x.done && !stale && (
        <label class="icon-btn sm task-move" title={t('moveTask')}><Icon name="calendar" size={13} />
          <input type="date" value={x.date ?? ''} aria-label={`${t('moveTask')}: ${x.plain}`} onClick={(e) => { try { e.currentTarget.showPicker(); } catch { /* typed by hand */ } }}
            onChange={(e) => void ask({ do: 'move', date: e.currentTarget.value || null, time: x.time?.slice(0, 5) ?? null, ...line(x) })} />
        </label>
      )}
    </li>
  );
  const groups = groupsOf(tasks, now);
  const here = day ? tasksOn(tasks, day) : [];
  return (
    <div class="page plan">
      <section class="plan-tasks">
        {stale && <p class="plan-note">{t('stale')}</p>}
        <header class="plan-head">
          <h2>{day ? dayName(day) : t('allTasks')}</h2>
          {day && <button type="button" class="btn sm ghost" onClick={() => setDay(null)}>{t('allTasks')}</button>}
        </header>
        <form class="plan-add" onSubmit={(e) => void add(e)}>
          <input class="input" value={text} disabled={stale} placeholder={t('newTask')} aria-label={t('newTask')} onInput={(e) => setText(e.currentTarget.value)} />
          <button type="submit" class="btn primary" disabled={stale || !text.trim()}>{t('add')}</button>
        </form>
        {day ? (here.length ? <ul class="tasks">{here.map(row)}</ul> : <p class="muted">{t('noTasks')}</p>)
          : groups.length ? groups.map((g) => (
            <div key={g.id}>
              <h3 class={g.id === 'late' ? 'late' : ''}><button type="button" class="fold" aria-expanded={!folded.includes(g.id)} onClick={() => fold(g.id)}>
                <Icon name="chevronDown" size={13} />{t(g.id)}<small>{g.tasks.length}</small></button></h3>
              {!folded.includes(g.id) && <ul class="tasks">{g.tasks.map(row)}</ul>}
            </div>
          )) : <p class="muted">{t('noTasks')}</p>}
      </section>
      <section class="plan-month" aria-label={monthName(month)}>
        <header class="plan-head">
          <h2>{monthName(month)}</h2>
          <button type="button" class="btn sm ghost" onClick={() => { setMonth(monthStart(now)); setDay(now); }}>{t('today')}</button>
          <IconButton icon="chevronLeft" title={t('prev')} onClick={() => setMonth(monthStart(month, -1))} />
          <IconButton icon="chevronRight" title={t('next')} onClick={() => setMonth(monthStart(month, 1))} />
        </header>
        <div class="month">
          {grid.slice(0, 7).map((d) => <span key={d} class="month-name">{weekdayName(d)}</span>)}
          {grid.map((d) => {
            const all = tasksOn(tasks, d);
            return (
              <button type="button" key={d} class={`month-day ${d.slice(0, 7) === month.slice(0, 7) ? '' : 'other'} ${d === now ? 'now' : ''} ${d === day ? 'on' : ''}`}
                aria-pressed={d === day} aria-label={`${dayName(d)}: ${all.length}`} onClick={() => setDay(d === day ? null : d)}>
                <b>{Number(d.slice(8))}</b>
                {all.slice(0, 3).map((x) => <span key={`${x.path}:${x.line}`} class={`month-task truncate ${x.done ? 'done' : ''} ${d < now && !x.done ? 'late' : ''}`}>{x.plain}</span>)}
                {all.length > 3 && <small>+{all.length - 3}</small>}
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
