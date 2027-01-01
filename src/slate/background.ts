// Connection to the Slate app on this computer: pairing, and when to exchange. Everything here is off until the user
// types a code from the app into Settings.
import { browser } from 'wxt/browser';
import { onDataChanged, type BackgroundMessages, type Handlers } from '@/src/core/messages';
import { db } from '@/src/core/storage';
import { nowIso } from '@/src/core/util';
import { hasConsent } from './consent';
import { SLATE_URL, type PlanAct, type SlateAnswer, type SlateError, type SlatePlan, type SlateState, type SlateStudy, type StudyAct } from './protocol';
import { exchange } from './sync';

/** In IndexedDB, not in storage.local: content scripts must not be able to read the token. */
const LINK_KEY = 'slate';
/** The last answer about tasks, to look at while the app is closed. */
const PLAN_KEY = 'slate-plan';
/** In storage.local: survives a restart of the background or the browser. Missing = there may be changes. */
const CLEAN_KEY = 'tn-slate-clean';
const ALARM = 'tn-slate';
const DEBOUNCE_MS = 2000;
const LATER_MS = 12_000;

interface Link { token: string; changes?: string; syncedAt?: string; error?: SlateError; detail?: string }

const getLink = async (): Promise<Link | undefined> => (await (await db()).get('kv', LINK_KEY)) as Link | undefined;
const setLink = async (link: Link): Promise<void> => { await (await db()).put('kv', link, LINK_KEY); };

class SlateFailure extends Error {
  constructor(readonly kind: SlateError, detail = '') { super(detail || kind); }
}

/** Without access to the address the request fails just like with the app closed. Access to sites can be taken away. */
const allowed = (): Promise<boolean> =>
  Promise.resolve().then(() => browser.permissions.contains({ origins: [`http://${new URL(SLATE_URL).hostname}/*`] })).catch(() => true);

async function post<T>(path: string, body: unknown, token?: string): Promise<T> {
  if (!(await hasConsent())) throw new SlateFailure('consent');
  let res: Response;
  try {
    res = await fetch(SLATE_URL + path, {
      method: 'POST', credentials: 'omit', cache: 'no-store',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body),
    });
  } catch (e) {
    throw new SlateFailure((await allowed()) ? 'offline' : 'blocked', e instanceof Error ? e.message : String(e));
  }
  const data = (await res.json().catch(() => ({}))) as T & { detail?: string };
  if (res.ok) return data;
  const kinds: Record<number, SlateError> = { 401: 'refused', 403: 'code', 404: 'old', 409: 'vault' };
  throw new SlateFailure(kinds[res.status] ?? 'failed', data.detail ?? `HTTP ${res.status}`);
}

async function browserName(): Promise<string> {
  const info = await (browser.runtime as { getBrowserInfo?: () => Promise<{ name: string }> }).getBrowserInfo?.().catch(() => undefined);
  if (info?.name) return info.name;
  const brands = (navigator as { userAgentData?: { brands: { brand: string }[] } }).userAgentData?.brands ?? [];
  return brands.map((b) => b.brand).find((b) => !/not.*brand|^chromium$/i.test(b)) ?? 'Chromium';
}

export async function state(): Promise<SlateState> {
  const link = await getLink();
  if (!link) return { linked: false };
  const { syncedAt, error, detail } = link;
  return { linked: true, ...(syncedAt ? { syncedAt } : {}), ...(error ? { error, detail } : {}) };
}

let running: Promise<void> | null = null;
let again = false;
let timer: ReturnType<typeof setTimeout> | undefined;

function soon(ms: number): void {
  clearTimeout(timer);
  timer = setTimeout(() => void sync(), ms);
}

async function once(): Promise<void> {
  const link = await getLink();
  if (!link) return;
  let next: Link;
  try {
    const clean = (await browser.storage.local.get(CLEAN_KEY))[CLEAN_KEY] === true;
    if (clean && !link.error && (await post<{ changes: string }>('/check', {}, link.token)).changes === link.changes) return;
    // Set before reading the data: a change made during the exchange clears it again.
    await browser.storage.local.set({ [CLEAN_KEY]: true });
    const { changes, later } = await exchange((round) => post<SlateAnswer>('/sync', round, link.token));
    next = { token: link.token, changes, syncedAt: nowIso() };
    if (later) {
      await markDirty();
      soon(LATER_MS);
    }
  } catch (e) {
    await markDirty();
    const failure = e instanceof SlateFailure ? e : new SlateFailure('failed', e instanceof Error ? e.message : String(e));
    next = { ...link, error: failure.kind, detail: failure.message };
  }
  // Disconnected meanwhile: do not bring the connection back.
  if ((await getLink())?.token === link.token) await setLink(next);
}

const markDirty = () => browser.storage.local.remove(CLEAN_KEY);

/** One exchange at a time; a call during one asks for another after it. */
export function sync(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      await once();
    } while (again);
  })().finally(() => { running = null; });
  return running;
}

async function pair(code: string): Promise<SlateState> {
  const { token } = await post<{ token: string }>('/pair', { code: code.replace(/\D/g, ''), name: await browserName() })
    // Settings shows its own words for each kind.
    .catch((e: SlateFailure) => { throw e.kind === 'failed' ? e : new Error(e.kind); });
  await setLink({ token });
  await markDirty();
  await browser.alarms.create(ALARM, { periodInMinutes: 1 });
  await sync();
  return state();
}

/** The day where the person is, not in Greenwich. */
export const localDay = (d = new Date()): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** The page shows its own words for each kind of refusal. */
async function borrow<T>(path: string, body: unknown): Promise<T> {
  const link = await getLink();
  if (!link) throw new Error('unlinked');
  return post<T>(path, body, link.token).catch((e: unknown) => {
    throw e instanceof SlateFailure && e.kind !== 'failed' ? new Error(e.kind) : e;
  });
}

async function study(act?: StudyAct): Promise<SlateStudy> {
  // Cards written here a moment ago are to be asked too.
  if (!act && (await getLink())) await sync();
  return borrow('/study', { today: localDay(), act });
}

async function plan(until: string, act?: PlanAct): Promise<SlatePlan> {
  try {
    const answer = await borrow<SlatePlan>('/plan', { today: localDay(), until, act });
    await (await db()).put('kv', answer.tasks, PLAN_KEY);
    return answer;
  } catch (e) {
    const last = (await (await db()).get('kv', PLAN_KEY)) as SlatePlan['tasks'] | undefined;
    if (act || !last || !(e instanceof Error) || e.message !== 'offline') throw e;
    return { tasks: last, stale: true };
  }
}

export function setupSlateBackground(): Handlers<BackgroundMessages> {
  browser.alarms.onAlarm.addListener((a) => { if (a.name === ALARM) void sync(); });
  onDataChanged((kind) => {
    if (kind === 'book') return; // books are not exchanged
    void markDirty().then(getLink).then((link) => { if (link) soon(DEBOUNCE_MS); });
  });
  // Alarms may be gone after an update of the extension or a restart of the browser.
  void getLink().then((link) => { if (link) return browser.alarms.create(ALARM, { periodInMinutes: 1 }); }).catch(() => {});
  return {
    'slate/state': state,
    'slate/pair': ({ code }) => pair(code),
    'slate/sync': async () => { await sync(); return state(); },
    'slate/study': ({ act }) => study(act),
    'slate/plan': ({ until, act }) => plan(until, act),
    'slate/unlink': async () => {
      await (await db()).delete('kv', LINK_KEY);
      await (await db()).delete('kv', PLAN_KEY);
      await browser.alarms.clear(ALARM);
      return state();
    },
  };
}
