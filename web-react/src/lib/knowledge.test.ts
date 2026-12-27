import { expect, it } from 'vitest';
import { analyze, type KnowledgeData, type SourcePage } from './knowledge';
import type { TaskRow } from './tasksApi';
import type { Decision } from './decisions';

const empty: KnowledgeData = { tasks: [], pages: [], decisions: [], warnings: [] };
const page: SourcePage = {
  id: 'book', title: 'Journal', links: [], tags: [], partial: false, versions: null, parent_id: null,
  created_at: '2025-01-01', updated_at: '2025-02-01',
  blocks: [
    { type: 'h2', id: '1', text: 'Features' },
    { type: 'bulleted', id: '2', text: 'Playback' },
    { type: 'text', id: '3', text: '2025-03-01 Playback not yet released' },
    { type: 'todo', id: '4', text: 'Schedule launch', checked: false },
    { type: 'text', id: '5', text: 'Decision: consider recordings?' },
    { type: 'todo', id: '6', text: 'Select narrator', checked: true },
  ],
};

it('keeps explicit tasks, proposals and dated text linked to the original block', () => {
  const result = analyze({ ...empty, pages: [page] });
  expect(result.features.map(e => e.title)).toEqual(['Select narrator', 'Playback']);
  expect(result.open.map(e => e.source.block)).toEqual(['3', '4']);
  expect(result.decisions[0].evidence).toBe('Needs review');
  expect(result.timeline[0]).toMatchObject({ date: '2025-03-01', label: 'Date mentioned', source: { page: 'book', block: '3' } });
  expect(result.features[0].date).toBeUndefined();
});

it('does not turn discarded tasks, due dates or checked tasks into product releases', () => {
  const tasks = ['done', 'approved', 'discarded', 'doing'].map((status, i) => ({
    title: 'Feature ' + i, id: String(i), project_id: 'p', deps: [], status,
    due_at: '2025-03-02', done_at: i === 0 ? '2025-02-20' : null,
  } as unknown as TaskRow));
  const result = analyze({ ...empty, tasks });
  expect(result.timeline.map(e => e.label)).toEqual(['Task completed']);
  expect(result.open.map(e => e.title)).toEqual(['Feature 3']);
  expect(result.features.map(e => e.label)).toEqual(['Done', 'Approved']);
});

it('shows superseded decisions in history only', () => {
  const decision = { current: 'New', history: [{ current: 'Old', createdAt: '2024-01-01' }], createdAt: '2025-01-01', evidence: [] } as unknown as Decision;
  const result = analyze({ ...empty, decisions: [decision] });
  expect(result.timeline.map(e => e.title)).toEqual(['New', 'Old']);
  expect(result.decisions.map(e => e.title)).toEqual(['New']);
});

it.each(['We have not implemented offline mode', 'Not approved', 'We haven’t yet shipped it',
  'Never launched', 'No decision yet', 'We did not agree', 'It was not delivered'])(
  'flags negated outcomes for review: %s', text => {
    const result = analyze({ ...empty, pages: [{ ...page, blocks: [{ type: 'text', id: '1', text }] }] });
    expect(result.open[0]?.evidence).toBe('Needs review');
    expect(result.decisions).toEqual([]);
    expect(result.features).toEqual([]);
  },
);
