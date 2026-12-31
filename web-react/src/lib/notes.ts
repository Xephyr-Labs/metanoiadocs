import type { Page } from './types';

/**
 * A note that lives on the Notes board and nowhere else, so page lists leave it
 * out. Filing it in a folder, showing it to the team or nesting pages under it
 * makes it a page like any other. home.js applies the same rule on the server.
 */
export const onlyInNotes = (p: Page): boolean =>
  p.noteExcerpt !== undefined && p.visibility === 'private' && !p.folderId && !p.parentId && !p.children.length;
