import { expect, it } from 'vitest';
import { docExcerpt } from './docExcerpt';

it('removes a repeated heading and internal page identifiers from Home', () => {
  expect(docExcerpt('# Overview\n[[f0891a5f-597b-42e2-8f14-483b474dfff1]]', 'Overview')).toBe('Linked page');
  expect(docExcerpt('[[abc|Brief]] ## Next steps', 'Plan')).toBe('Brief · Next steps');
});
it('handles partial links, empty content and titles that prefix other words', () => {
  expect(docExcerpt('Go to [Agenda](/d/bf80', '')).toBe('Go to Agenda');
  expect(docExcerpt('Plans for Friday', 'Plan')).toBe('Plans for Friday');
  expect(docExcerpt(undefined, 'Plan')).toBe('');
});
