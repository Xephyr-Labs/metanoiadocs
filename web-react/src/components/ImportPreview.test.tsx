import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { ImportPreview } from './ImportPreview';

vi.mock('./ui/Modal', () => ({ Modal: ({ children }: { children: ReactNode }) => <>{children}</> }));

const data = {
  root: 'Export', summary: { pages: 1, attachments: 1, unresolvedLinks: 1, unresolved: ['missing.md'] },
  pages: ['Notes'], tables: [], attachments: ['diagram.png'], unused: ['old.txt'], replacedViews: ['filtered.csv'],
  duplicate: false, review: 'review', undoId: null,
};

it('shows losses and requires an explicit opt-in before sharing', () => {
  const html = renderToStaticMarkup(<ImportPreview data={data} decide={() => {}} />);
  for (const value of ['Notes', 'missing.md', 'diagram.png', 'old.txt', 'filtered.csv']) expect(html).toContain(value);
  expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Share with team/);
  expect(html).not.toContain('Undo import');
});

it('only offers undo to the original importer and never shares a repeat', () => {
  for (const undoId of [null, 'mine']) {
    const html = renderToStaticMarkup(<ImportPreview data={{ ...data, duplicate: true, undoId }} decide={() => {}} />);
    expect(html.includes('Undo import')).toBe(!!undoId);
    expect(html).not.toContain('Share with team');
  }
});
