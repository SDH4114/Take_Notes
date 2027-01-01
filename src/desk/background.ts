// Tags of all notes, and thoughts written down in the popup.
import { broadcast, type BackgroundMessages, type Handlers } from '@/src/core/messages';
import { clips, projects } from '@/src/core/storage';
import type { Clip } from '@/src/core/types';
import { newId, nowIso } from '@/src/core/util';
import { dom } from '@/src/core/dom';
import { normTag } from '@/src/library/graph';
import { serialClip, updateClip } from '@/src/projects/background';
import { LANGS } from '@/src/core/i18n';
import { dict, t } from './strings';
import { renameTag, tagTree } from './tags';
import { addThought } from './thoughts';

async function allClips(): Promise<Clip[]> {
  const ids = [null, ...(await projects.list()).map((p) => p.id)];
  return (await Promise.all(ids.map((id) => clips.listByProject(id)))).flat();
}

/** The list keeps its name when the language changes. */
const isThoughts = (c: Clip) => !c.source.url && LANGS.some((l) => dict[l].thoughts === c.title);

export function setupDeskBackground(): Handlers<BackgroundMessages> {
  return {
    'tag/list': async () => tagTree(await allClips()).map(({ tag, n }) => ({ tag, n })),
    'tag/rename': ({ from, to }) => serialClip(async () => {
      const [old, next] = [normTag(from), to === null ? null : normTag(to).replace(/^\/+|\/+$/g, '')];
      if (!old || next === '' || next === old) return 0;
      const changed = (await allClips()).map((c) => renameTag(c, old, next)).filter((c): c is Clip => !!c);
      for (const clip of changed) await updateClip(clip);
      return changed.length;
    }),
    'thought/add': ({ text, projectId }) => serialClip(async () => {
      if (!text.trim()) throw new Error(t('captureEmpty'));
      const now = new Date();
      const note = (await clips.listByProject(projectId)).find(isThoughts);
      if (note) return updateClip({ ...note, markdown: addThought(note.markdown, text, now) });
      const markdown = addThought('', text, now);
      const at = nowIso();
      const clip: Clip = {
        id: newId(), projectId, kind: 'selection', title: t('thoughts'), markdown, html: await dom('renderMarkdown', { md: markdown }),
        source: { url: '', title: t('thoughts'), authors: [], accessed: at }, tags: [], order: await clips.nextOrder(projectId), assetIds: [], createdAt: at, updatedAt: at,
      };
      await clips.put(clip);
      broadcast('data/changed', { kind: 'clip' });
      return clip;
    }),
  };
}
