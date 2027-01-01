// A thought from the popup: into the list of quick notes, or as a task when Slate is connected.
import { useEffect, useState } from 'preact/hooks';
import { send } from '@/src/core/messages';
import { errText } from '@/src/ui/components';
import { Icon } from '@/src/ui/icons';
import { t as st } from '@/src/slate/strings';
import { t } from './strings';

export function Capture(p: { projectId: string | null; onSaved: (text: string, clipId?: string) => void; onError: (e: unknown) => void }) {
  const [text, setText] = useState('');
  const [linked, setLinked] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { send('slate/state').then((s) => setLinked(s.linked), () => {}); }, []);

  const run = async (job: () => Promise<void>) => {
    if (busy || !text.trim()) return;
    setBusy(true);
    try { await job(); setText(''); } catch (e) {
      // The text stays in the field: nothing was written.
      const kind = errText(e);
      p.onError(['offline', 'blocked', 'consent', 'refused', 'vault', 'old'].includes(kind) ? new Error(st(`err_${kind}` as 'err_offline')) : e);
    } finally { setBusy(false); }
  };
  const note = () => run(async () => {
    const clip = await send('thought/add', { text, projectId: p.projectId });
    p.onSaved(t('thoughts'), clip.id);
  });
  const task = () => run(async () => {
    const words = text.trim().replace(/\s*\n\s*/g, ' ');
    const day = new Date().toLocaleDateString('sv');
    const got = await send('slate/plan', { until: day, act: { do: 'add', text: words, date: null, time: null } });
    if (got.refused) throw new Error(st('err_failed', { detail: got.refused }));
    p.onSaved(t('taskAdded'));
  });
  return (
    <form class="pop-capture" onSubmit={(e) => { e.preventDefault(); void note(); }}>
      <label class="label" for="capture">{t('capture')}</label>
      <textarea id="capture" class="input" rows={2} value={text} placeholder={t('captureHint')} onInput={(e) => setText(e.currentTarget.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); void note(); } }} />
      {text.trim() && (
        <div class="row">
          <button type="submit" class="btn sm primary" disabled={busy}><Icon name="note" size={13} />{t('toNote')}</button>
          {linked && <button type="button" class="btn sm" disabled={busy} onClick={() => void task()}><Icon name="check" size={13} />{t('toTask')}</button>}
        </div>
      )}
    </form>
  );
}
