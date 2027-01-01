// What TakeNotes and the Slate app say to each other (http://127.0.0.1, POST, JSON). The app is the one that merges:
// it compares both sides with the last state they had in common. The other half: src-tauri/core/src/takenotes in Slate.
export const SLATE_URL = 'http://127.0.0.1:27184';

export interface SlateColumn { id: string; name: string; done?: boolean }
export interface SlateSource { url: string; authors: string[]; site: string; published: string; accessed: string }

/** An empty project id means the Inbox. */
export interface SlateRound {
  projects: { id: string; name: string; columns: SlateColumn[] }[];
  clips: {
    id: string; rev: string; title: string; project: string; section: string; tags: string[]; status: string; note: string; source: SlateSource;
  }[];
  /** Markdown by note id, only what the app asked for. */
  texts: Record<string, string>;
  /** `clip`: the note of the same page; empty = the page was not saved. */
  highlights: { id: string; clip: string; project: string; url: string; page: string; text: string; note: string; created: string }[];
}

export interface SlateChange {
  id: string;
  /** updatedAt the change was made from; another one here = skip it, the next round sorts it out. null = a new note. */
  rev: string | null;
  title?: string; markdown?: string; tags?: string[]; project?: string; section?: string; status?: string; note?: string;
  source?: SlateSource;
}

export interface SlateAnswer {
  /** Counter of changes in the app's folder. */
  changes: string;
  want: string[];
  projects: { id: string; name: string }[];
  columns: { project: string; columns: SlateColumn[] }[];
  set: SlateChange[];
  highlights: { id: string; note: string }[];
  /** Notes the user chose to delete on both sides. */
  remove: string[];
  conflicts: string[];
  /** Some files are being edited right now: ask again soon. */
  later: boolean;
}

/** offline: no answer (the app is closed, or it does not listen: no code on its screen and no browser connected);
 *  blocked: the browser does not let the extension reach it; refused: it does not know this browser (any more);
 *  consent: Firefox was not allowed to hand the data over;
 *  code: wrong or old code; vault: its notes folder for this browser is not open. */
export type SlateError = 'offline' | 'blocked' | 'consent' | 'refused' | 'code' | 'vault' | 'failed';
export interface SlateState { linked: boolean; syncedAt?: string; error?: SlateError; detail?: string }
