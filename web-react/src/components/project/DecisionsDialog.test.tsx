import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { decisionsApi, handover, type Decision, type DecisionReport } from '../../lib/decisions';
import { Checks, TaskWhy } from './DecisionsDialog';

const rule: Decision = {
  id: 'rule', revision: 3, author: 'Jess', createdAt: '2026-12-26T00:00:00Z', canManage: true,
  previous: 'Allow writes', current: 'Read only', taskId: null, rationale: 'Shared browser', source: 'Team summary',
  history: [], evidence: [], impacts: [], checks: [],
};
const report: DecisionReport = {
  tasks: [{ id: 'a', title: 'Allow writes', status: 'todo' }, { id: 'b', title: 'Release docs', status: 'doing' }],
  decisions: [rule, { ...rule, id: 'other', taskId: 'b', rationale: 'Other reason' }],
  partial: false, pagesChecked: 1, pages: [{ id: 'privateID', title: 'privateTitle' }],
};

describe('Why this task?', () => {
  it('distinguishes project guidance from a direct reason and omits unrelated tasks', () => {
    const page = renderToStaticMarkup(<TaskWhy taskId="a" report={report} onReview={() => {}} />);
    expect(page).toContain('original reason is unknown');
    expect(page).toContain('Project-wide guidance');
    expect(page).not.toContain('Other reason');
  });

  it('explains a direct link and displays exceptions on the relevant task', () => {
    const direct = { ...rule, taskId: 'a', impacts: [{
      id: 'a', kind: 'task' as const, title: 'Allow writes', exception: 'Legacy mode', excerpt: '', proposed: null,
    }] };
    const page = renderToStaticMarkup(<TaskWhy taskId="a" report={{ ...report, decisions: [direct] }} onReview={() => {}} />);
    expect(page).toContain('Shared browser');
    expect(page).toContain('Legacy mode');
    expect(page).not.toContain('unknown');
  });
});

it('exports open work, exceptions and older results, excluding page metadata and excerpts', () => {
  const text = handover('Launch', { ...report, partial: true, decisions: [{
    ...rule, checks: [
      { question: 'privateQuestion', expected: 'privateAnswer', passed: true, pageId: 'privateID' },
      { question: 'Shared question', expected: 'Phrase', passed: false },
    ],
    rationale: 'Use `v1`\n# heading',
    evidence: [{ label: 'UI', result: 'pass', reference: 'build 10', author: 'Jess', createdAt: 'yesterday', revision: 1 }],
    impacts: [
      { kind: 'page', id: 'privateID', title: 'privateTitle', excerpt: 'privateText', proposed: null, exception: null },
      { kind: 'task', id: 'a', title: 'Allow writes', excerpt: 'privateSnippet', proposed: null, exception: 'Legacy mode' },
    ],
  }] });
  expect(text).toContain('Shared question');
  expect(text).toContain('Release docs');
  expect(text).toContain('Search was incomplete');
  expect(text).toContain('Legacy mode');
  expect(text).toContain('Reported pass (v1)');
  expect(text).toContain('`` Use `v1` # heading ``');
  expect(text).not.toContain('private');
});

afterEach(() => vi.unstubAllGlobals());

it('submits the reviewed title and revision and surfaces a stale edit without retry', async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json({ error: 'Target changed' }, { status: 409 }));
  vi.stubGlobal('fetch', fetch);
  const change = { action: 'repair' as const, id: 'r', revision: 2, targetId: 'a', title: 'Allow writes', replacement: 'Read only' };
  await expect(decisionsApi.save('p/1', change)).rejects.toThrow('Target changed');
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledWith('/api/projects/p%2F1/decisions', expect.objectContaining({
    method: 'POST', cache: 'no-store', body: JSON.stringify(change),
  }));
});

it('does not mark an incomplete private page as a failed check', () => {
  const checks = [{ pageId: 'privateID', passed: false, question: 'Who can write?', expected: 'Editors', unavailable: true }];
  const page = renderToStaticMarkup(<Checks decision={{ ...rule, checks }} pages={report.pages} save={async () => false} />);
  expect(page).toContain('Private check');
  expect(page).toContain('Page text is unavailable or incomplete.');
  expect(page).not.toContain('Missing');
});
