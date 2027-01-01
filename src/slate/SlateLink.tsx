import { useEffect, useState } from 'preact/hooks';
import { send } from '@/src/core/messages';
import { errText, useUi } from '@/src/ui/components';
import { askConsent } from './consent';
import type { SlateState } from './protocol';
import { t } from './strings';

/** Connection to the Slate app on this computer: a code once, then changes go both ways by themselves. */
export function SlateLink({ onChange }: { onChange?: () => void } = {}) {
  const ui = useUi();
  const [state, setState] = useState<SlateState | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async (job: () => Promise<SlateState>) => {
    setBusy(true);
    try {
      setState(await job());
      return true;
    } catch (e) {
      // The background answers with the kind of the problem.
      const kind = errText(e);
      // Only pairing can fail for want of an answer: there the app may be open, with its code gone.
      ui.toast(kind === 'offline' ? t('err_pairOffline')
        : ['blocked', 'consent', 'code', 'vault'].includes(kind) ? t(`err_${kind}` as 'err_code') : t('err_failed', { detail: kind }), true);
      return false;
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => { void run(() => send('slate/state')); }, []);
  if (!state) return null;

  const connect = async (e: Event) => {
    e.preventDefault();
    const consent = askConsent(); // before anything is awaited
    if (await run(async () => {
      if (!(await consent)) throw new Error('consent');
      return send('slate/pair', { code });
    })) { setCode(''); onChange?.(); }
  };
  const disconnect = async () => {
    if (await ui.confirm(t('disconnect'), { message: t('disconnectText'), okLabel: t('disconnect') })) await run(() => send('slate/unlink')).then(onChange);
  };

  return (
    <>
      {state.linked ? (
        <>
          <p class="small" role="status">
            {state.error ? t(`err_${state.error}`, { detail: state.detail ?? '' }) : t('connected')}
            {state.syncedAt && <span class="muted"> · {t('syncedAt', { time: new Date(state.syncedAt).toLocaleString() })}</span>}
          </p>
          <div class="row">
            <button type="button" class="btn" disabled={busy} onClick={() => void run(() => send('slate/sync'))}>{t('syncNow')}</button>
            <button type="button" class="btn ghost" disabled={busy} onClick={() => void disconnect()}>{t('disconnect')}</button>
          </div>
        </>
      ) : (
        <>
          <p class="muted small">{t('howTo')}</p>
          <form class="row site-add" onSubmit={(e) => void connect(e)}>
            <input class="input grow" value={code} inputMode="numeric" autocomplete="off" maxLength={7} placeholder={t('code')} aria-label={t('code')}
              onInput={(e) => setCode(e.currentTarget.value)} />
            <button type="submit" class="btn" disabled={busy || code.replace(/\D/g, '').length !== 6}>{busy ? t('connecting') : t('connect')}</button>
          </form>
        </>
      )}
    </>
  );
}
