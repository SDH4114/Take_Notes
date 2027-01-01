// What stands in place of a page of Slate while there is no connection.
import { Icon, type IconName } from '@/src/ui/icons';
import { SlateLink } from '@/src/slate/SlateLink';
import { t as st } from '@/src/slate/strings';
import { t } from './strings';

export const SLATE_DOWNLOAD = 'https://github.com/SDH4114/slate-releases/releases/latest';
const KNOWN = ['offline', 'blocked', 'consent', 'refused', 'vault', 'old'] as const;

/** `problem`: a kind of SlateError, `unlinked`, or the words of an unexpected error. */
export function SlateGate({ icon, title, pitch, problem, retry }: { icon: IconName; title: string; pitch: string; problem: string; retry: () => void }) {
  const kind = KNOWN.find((k) => k === problem);
  const fresh = problem === 'unlinked';
  return (
    <div class="gate">
      <span class="gate-icon"><Icon name={icon} size={26} /></span>
      <h2>{problem === 'offline' ? t('openSlate') : title}</h2>
      <p>{fresh ? pitch : kind ? st(`err_${kind}`) : st('err_failed', { detail: problem })}</p>
      <div class="row">
        {(fresh || problem === 'old') && <a class="btn primary" href={SLATE_DOWNLOAD} target="_blank" rel="noopener noreferrer"><Icon name="download" size={14} />{t('getSlate')}</a>}
        {!fresh && <button type="button" class={`btn ${problem === 'old' ? '' : 'primary'}`} onClick={retry}>{t('retry')}</button>}
      </div>
      {(fresh || problem === 'refused' || problem === 'consent') && <div class="gate-link"><SlateLink onChange={retry} /></div>}
    </div>
  );
}
