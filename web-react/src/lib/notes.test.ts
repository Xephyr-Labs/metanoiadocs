import { describe, expect, it } from 'vitest';
import { onlyInNotes } from './notes';
import type { Page } from './types';

const note = { noteExcerpt: '', visibility: 'private', folderId: null, parentId: null, children: [] as string[] } as unknown as Page;

describe('onlyInNotes', () => {
  it('is true for a private note nobody has filed, even an empty one', () => {
    expect(onlyInNotes(note)).toBe(true);
  });

  it('is false once the note is filed, shown to the team, nested or a parent, and for pages', () => {
    for (const change of [{ folderId: 'f' }, { visibility: 'team' }, { parentId: 'p' }, { children: ['c'] }, { noteExcerpt: undefined }]) {
      expect(onlyInNotes({ ...note, ...change } as Page)).toBe(false);
    }
  });
});
