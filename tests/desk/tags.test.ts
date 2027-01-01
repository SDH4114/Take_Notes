import { describe, expect, it } from 'vitest';
import type { Clip } from '@/src/core/types';
import { renameInText, renameTag, tagTree } from '@/src/desk/tags';
import { addThought } from '@/src/desk/thoughts';

const clip = (tags: string[], markdown = ''): Clip => ({ id: markdown + tags.join(), projectId: null, kind: 'page', title: 't', html: '', markdown, source: { url: '', title: 't', authors: [], accessed: '' }, tags, order: 0, assetIds: [], createdAt: '', updatedAt: '' });

describe('tags', () => {
  it('a tree: the parent counts a note once', () => {
    const tree = tagTree([clip(['кино/свет', 'кино/звук']), clip(['кино']), clip(['кино-2'])]);
    expect(tree.map((x) => [x.tag, x.depth, x.n])).toEqual([['кино', 0, 2], ['кино/звук', 1, 1], ['кино/свет', 1, 1], ['кино-2', 0, 1]]);
  });
  it('another name takes the nested ones with it, but not those that only look alike', () => {
    const out = renameTag(clip(['film', 'film/light', 'filmed'], 'see #film/light and #filmed (#film)'), 'film', 'cinema')!;
    expect(out.tags).toEqual(['cinema', 'cinema/light', 'filmed']);
    expect(out.markdown).toBe('see #cinema/light and #filmed (#cinema)');
  });
  it('a name that exists merges the two', () => {
    expect(renameTag(clip(['a', 'b']), 'a', 'b')!.tags).toEqual(['b']);
  });
  it('a tag that goes leaves its word; notes without it are not touched', () => {
    expect(renameTag(clip(['x'], 'about #x here'), 'x', null)).toMatchObject({ tags: [], markdown: 'about x here' });
    expect(renameTag(clip(['y'], 'no'), 'x', null)).toBeNull();
  });
  it('code, headings and addresses stay', () => {
    const md = '# x\n`#x` #x\n```\n#x\n```\nhttps://a.test/#x\n#x';
    expect(renameInText(md, 'x', 'z')).toBe('# x\n`#x` #z\n```\n#x\n```\nhttps://a.test/#x\n#z');
  });
});

describe('quick notes', () => {
  const day = (h: number, d = 1) => new Date(2027, 0, d, h, 5);
  it('thoughts of a day stand under one heading', () => {
    let md = addThought('', 'one', day(9));
    md = addThought(md, 'two\nlines', day(10));
    md = addThought(md, 'three', day(8, 2));
    expect(md).toBe('## 2027-01-01\n\n- 09:05 one\n- 10:05 two\n  lines\n\n## 2027-01-02\n\n- 08:05 three\n');
  });
});
