import { describe, expect, it } from 'vitest';
import type { Clip } from '@/src/core/types';
import { rankNotes } from '@/src/library/QuickSwitcher';

const c = (id: string, title: string, updatedAt: string, section?: string, projectId: string | null = 'p'): Clip => ({
  id, projectId, kind: 'page', title, html: '', markdown: '', tags: [], order: 0, assetIds: [], section,
  source: { url: '', title, authors: [], accessed: '' }, createdAt: '', updatedAt,
});
const name = (id: string | null) => (id === 'p' ? 'Rust course' : 'Inbox');

describe('rankNotes', () => {
  const notes = [
    c('1', 'Ownership rules', '2026-01-01'), c('2', 'Intro to ownership', '2026-03-01'),
    c('3', 'Lifetimes', '2026-02-01', 'Ownership/Advanced'), c('4', 'Заметка про владение', '2026-04-01', undefined, null),
  ];
  it('title starts with the query > title contains it > only folder/project match; ties by last edit', () => {
    expect(rankNotes(notes, name, 'owner').map((x) => x.id)).toEqual(['1', '2', '3']);
  });
  it('every word must match somewhere (title, folder or project), any case, Cyrillic too', () => {
    expect(rankNotes(notes, name, 'rust life').map((x) => x.id)).toEqual(['3']);
    expect(rankNotes(notes, name, 'ВЛАДЕНИЕ').map((x) => x.id)).toEqual(['4']);
    expect(rankNotes(notes, name, 'nothing here')).toEqual([]);
  });
  it('empty query lists recent notes first, capped by the limit', () => {
    expect(rankNotes(notes, name, '  ', 2).map((x) => x.id)).toEqual(['4', '2']);
  });
});
