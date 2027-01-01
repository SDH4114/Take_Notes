// Firefox asks the user itself before an extension sends data out of the browser. What goes to Slate is declared in
// wxt.config.ts as optional and asked for when the user connects the app. Chrome has no such question.
import { browser } from 'wxt/browser';

/** The same names as in the manifest: addresses of saved pages, and what was saved from them. */
export const SENT = ['browsingActivity', 'websiteContent'];

interface Consent {
  request(what: { data_collection: string[] }): Promise<boolean>;
  getAll(): Promise<{ data_collection?: string[] }>;
}
const permissions = () => browser.permissions as unknown as Consent;
const firefox = () => import.meta.env.BROWSER === 'firefox';

/** Call it first in the handler of a click: after an `await` Firefox no longer shows the question. */
export const askConsent = (): Promise<boolean> => (firefox() ? permissions().request({ data_collection: SENT }) : Promise.resolve(true));

/** The user can take the consent back in about:addons at any time. */
export async function hasConsent(): Promise<boolean> {
  if (!firefox()) return true;
  const given = (await permissions().getAll()).data_collection ?? [];
  return SENT.every((kind) => given.includes(kind));
}
