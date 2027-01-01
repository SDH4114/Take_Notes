// Tags as chips with a field at the end; names used before are suggested.
import { useId, useState } from 'preact/hooks';
import { normTag } from '@/src/library/graph';
import { Icon } from './icons';
import { ut } from './strings';

export function TagField(p: { tags: string[]; known?: readonly string[]; label: string; onChange: (tags: string[]) => void }) {
  const [typed, setTyped] = useState('');
  const list = useId();
  const add = (raw: string) => {
    const fresh = [...new Set(raw.split(/[,\s]+/).map(normTag).filter(Boolean))].filter((t) => !p.tags.includes(t));
    setTyped('');
    if (fresh.length) p.onChange([...p.tags, ...fresh]);
  };
  return (
    <div class="tags-field" aria-label={p.label}>
      <Icon name="tag" size={13} />
      {p.tags.map((t) => (
        <span key={t} class="tag-chip">#{t}
          <button type="button" class="tag-x" title={ut('delete')} aria-label={`${ut('delete')} #${t}`}
            onClick={() => p.onChange(p.tags.filter((x) => x !== t))}><Icon name="x" size={10} stroke={2.4} /></button>
        </span>
      ))}
      <input class="tag-input" list={list} value={typed} placeholder={p.tags.length ? '' : p.label} aria-label={p.label}
        onInput={(e) => {
          const v = e.currentTarget.value;
          // A suggestion comes as one change, not letter by letter.
          const picked = (e as InputEvent).inputType === 'insertReplacementText' || !(e as InputEvent).inputType;
          if (/[,\s]$/.test(v) || (picked && p.known?.includes(v))) add(v); else setTyped(v);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); add(typed); }
          if (e.key === 'Backspace' && !typed && p.tags.length) p.onChange(p.tags.slice(0, -1));
        }}
        onBlur={() => { if (typed.trim()) add(typed); }} />
      <datalist id={list}>{(p.known ?? []).filter((t) => !p.tags.includes(t)).map((t) => <option key={t} value={t} />)}</datalist>
    </div>
  );
}
