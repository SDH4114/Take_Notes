// One side of the exchange with Slate: tell what we have, do what the answer says, repeat until it is empty.
import { broadcast } from '@/src/core/messages';
import { boards, clips, highlights, projects, settings } from '@/src/core/storage';
import type { Clip, Highlight, Project, SourceMeta } from '@/src/core/types';
import { clipHighlightUrl, nowIso } from '@/src/core/util';
import { dom } from '@/src/core/dom';
import { defaultColumns } from '@/src/library/board';
import { lt } from '@/src/library/strings';
import { serialClip, updateClip } from '@/src/projects/background';
import type { SlateAnswer, SlateChange, SlateRound, SlateSource } from './protocol';

/** Texts sent in one request (the app accepts 64 MB). */
const LARGEST_TEXTS = 16 * 1024 * 1024;
const LARGEST_TEXT = 40 * 1024 * 1024;
const MAX_ROUNDS = 500;

export type Post = (round: SlateRound) => Promise<SlateAnswer>;

const inbox = (id: string | null) => id ?? '';
const projectId = (id: string) => id || null;

const toSource = (s: SourceMeta): SlateSource => ({
  url: s.url, authors: s.authors ?? [], site: s.siteName ?? '', published: s.published ?? '', accessed: s.accessed ?? '',
});

/** The note a page highlight belongs to: of the same project if there is one, whole pages before fragments. */
function noteFor(h: Highlight, byUrl: Map<string, Clip[]>): Clip | undefined {
  const rank = (c: Clip) => (c.projectId === h.projectId ? 0 : 2) + (c.kind === 'selection' ? 1 : 0);
  return [...(byUrl.get(h.url) ?? [])].sort((a, b) => rank(a) - rank(b) || a.createdAt.localeCompare(b.createdAt))[0];
}

export async function collect(want: readonly string[] = []): Promise<SlateRound> {
  const list: (Project | null)[] = [null, ...(await projects.list())];
  const round: SlateRound = { projects: [], clips: [], texts: {}, highlights: [] };
  const byUrl = new Map<string, Clip[]>();
  const wanted = new Set(want);
  let size = 0;
  for (const p of list) {
    const mine = await clips.listByProject(p?.id ?? null);
    const stored = await boards.get(p?.id ?? null);
    // The default columns are stored only after a change; a note with a status shows that the board is in use.
    const columns = stored ?? (mine.some((c) => c.status) ? defaultColumns({ todo: lt('colTodo'), doing: lt('colDoing'), done: lt('colDone') }) : []);
    round.projects.push({ id: inbox(p?.id ?? null), name: p?.name ?? '', columns: columns.map((c) => ({ id: c.id, name: c.name, ...(c.done ? { done: true } : {}) })) });
    for (const c of mine) {
      const url = clipHighlightUrl(c);
      byUrl.set(url, [...(byUrl.get(url) ?? []), c]);
      round.clips.push({
        id: c.id, rev: c.updatedAt, title: c.title, project: inbox(c.projectId), section: c.section ?? '', tags: c.tags ?? [],
        status: c.status ?? '', note: c.note ?? '', source: toSource(c.source),
      });
      if (!wanted.has(c.id) || c.markdown.length > LARGEST_TEXT || (size && size + c.markdown.length > LARGEST_TEXTS)) continue;
      size += c.markdown.length;
      round.texts[c.id] = c.markdown;
    }
  }
  for (const h of await highlights.listAll()) {
    const clip = noteFor(h, byUrl);
    round.highlights.push({
      id: h.id, clip: clip?.id ?? '', project: inbox(h.projectId), url: h.url, page: h.source.title, text: h.text, note: h.note ?? '', created: h.createdAt,
    });
  }
  return round;
}

async function applyChange(change: SlateChange): Promise<void> {
  const old = await clips.get(change.id);
  const now = nowIso();
  if (change.rev === null) {
    if (old) return; // the last answer was carried out, but the app did not hear about it
    const s = change.source;
    const markdown = change.markdown ?? '';
    const title = change.title?.trim() || 'Untitled';
    const project = projectId(change.project ?? '');
    await clips.put({
      id: change.id, projectId: project, kind: 'selection', title, markdown, html: await dom('renderMarkdown', { md: markdown }),
      source: {
        url: s?.url ?? '', title, authors: s?.authors ?? [], accessed: s?.accessed || now,
        ...(s?.site ? { siteName: s.site } : {}), ...(s?.published ? { published: s.published } : {}),
      },
      tags: change.tags ?? [], order: await clips.nextOrder(project), assetIds: [], createdAt: now, updatedAt: now,
      ...(change.section ? { section: change.section } : {}), ...(change.note ? { note: change.note } : {}),
    });
    return;
  }
  if (!old || old.updatedAt !== change.rev) return;
  const next: Clip = { ...old };
  if (change.title !== undefined) next.title = change.title;
  if (change.markdown !== undefined) next.markdown = change.markdown;
  if (change.tags) next.tags = change.tags;
  if (change.project !== undefined) next.projectId = projectId(change.project);
  for (const k of ['section', 'status', 'note'] as const) {
    if (change[k] === undefined) continue;
    if (change[k]) next[k] = change[k];
    else delete next[k];
  }
  await updateClip(next);
}

/** Returns true when anything was asked for. */
export async function apply(answer: SlateAnswer): Promise<boolean> {
  for (const { id, name } of answer.projects) {
    const old = await projects.get(id);
    const now = nowIso();
    await projects.put(old ? { ...old, name, updatedAt: now }
      : { id, name, citationStyle: (await settings.get()).citationStyle, createdAt: now, updatedAt: now });
  }
  for (const c of answer.columns) await boards.set(projectId(c.project), c.columns);
  for (const change of answer.set) await serialClip(() => applyChange(change));
  for (const id of answer.remove) await serialClip(() => clips.delete(id));
  for (const { id, note } of answer.highlights) {
    const h = await highlights.get(id);
    if (h) await highlights.put({ ...h, note: note || undefined, updatedAt: nowIso() });
  }
  if (answer.projects.length || answer.columns.length) broadcast('data/changed', { kind: 'project' });
  if (answer.set.length || answer.remove.length) broadcast('data/changed', { kind: 'clip' });
  if (answer.highlights.length) broadcast('data/changed', { kind: 'highlight' });
  return !!(answer.projects.length || answer.columns.length || answer.set.length || answer.remove.length || answer.highlights.length);
}

/** Talk until there is nothing left to say. Every round stands on its own, so a break at any moment is harmless. */
export async function exchange(post: Post): Promise<{ changes: string; later: boolean }> {
  let want: string[] = [];
  let last = '';
  for (let n = 0; ; n++) {
    const answer = await post(await collect(want));
    const said = JSON.stringify({ ...answer, changes: '' });
    const did = await apply(answer);
    // The same answer twice: something cannot be carried out, repeating it will not help.
    if ((!did && !answer.want.length) || said === last || n >= MAX_ROUNDS) return { changes: answer.changes, later: answer.later };
    want = answer.want;
    last = said;
  }
}
