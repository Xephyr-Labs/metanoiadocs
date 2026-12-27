import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { RunDelivery, RunRow } from './TaskAgents';
import type { AgentRunRow } from '../../lib/tasksApi';

const run: AgentRunRow = {
  id: 'run', agent_id: 'bot', agent_name: 'Bot', task_id: 'task', status: 'done',
  trigger: 'assign', result: '', error: null, created_at: '', started_at: null, finished_at: null,
};

it('keeps the old revision visible with warnings when a result needs review', () => {
  const delivery: AgentRunRow['delivery'] = {
    decisions: [{ id: 'rule', revision: 2, current: 'Use UTC', rationale: 'Consistent timestamps' }],
    page: { id: 'd', verification: { state: 'needs_review', reason: 'edited' } },
  };
  const html = renderToStaticMarkup(<RunDelivery run={{ ...run, delivery, stale: true }} />);
  expect(html).toContain('Project decisions changed');
  expect(html).toContain('Page had changed since verification');
  expect(html).toContain('Revision 2 · Use UTC');
  expect(html).toContain('Consistent timestamps');
});

it('does not present older runs without a delivery record as verified', () => {
  expect(renderToStaticMarkup(<RunDelivery run={run} />)).toBe('');
});

it('shows cancellation only for active runs the caller can cancel', () => {
  const render = (status: AgentRunRow['status'], canCancel: boolean) =>
    renderToStaticMarkup(<RunRow run={{ ...run, status, canCancel }} onCancel={() => {}} />);
  expect(render('queued', true)).toContain('Cancel');
  expect(render('running', false)).not.toContain('Cancel');
  expect(render('done', true)).not.toContain('Cancel');
});
