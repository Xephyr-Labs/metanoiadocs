import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPrompt } from './prompt.js';

const task = { title: 'Fix the date picker', project_name: 'Web', status: 'todo', kind: 'bug', due_at: '2026-10-01' };

test('an assigned task leads with what it is and ends with what to do', () => {
  const p = buildPrompt({ trigger: 'assign', prompt: 'Fix the date picker', task, page: null });
  assert.match(p, /^# Fix the date picker/);
  assert.match(p, /- Database: Web/);
  assert.match(p, /- Due: 2026-10-01/);
  assert.match(p, /assigned to you/);
});

test('a mention carries what was actually said, and who said it', () => {
  const p = buildPrompt({
    trigger: 'mention',
    prompt: '@bot can you draft the migration?',
    task,
    requestedBy: { name: 'Ada' },
  });
  assert.match(p, /@-mentioned by Ada/);
  assert.match(p, /> @bot can you draft the migration\?/);
  // The ask replaces the generic "this is yours", it does not sit beside it.
  assert.doesNotMatch(p, /assigned to you/);
});

test("the page's text is included when there is any", () => {
  const p = buildPrompt({ trigger: 'assign', prompt: '', task, page: { text: 'Repro: open in Safari.' } });
  assert.match(p, /## The page\n\nRepro: open in Safari\./);
  // An empty page adds no empty section.
  const bare = buildPrompt({ trigger: 'assign', prompt: '', task, page: { text: '   ' } });
  assert.doesNotMatch(bare, /## The page/);
});

test('a run with no task at all is still a usable prompt', () => {
  const p = buildPrompt({ trigger: 'manual', prompt: 'Summarise this page.', task: null, page: null });
  assert.match(p, /## What to do\n\nSummarise this page\./);
});

test('the prompt never names a reviewer: anyone who can edit the page reviews', () => {
  const p = buildPrompt({ trigger: 'mention', prompt: 'fix it', task, requestedBy: { name: 'Ada', username: 'ada', email: 'ada@x.io' } });
  assert.doesNotMatch(p, /onBehalfOf/);
});

test('places the current rule, revision and reason before untrusted page text and the actual ask', () => {
  const p = buildPrompt({
    task, trigger: 'mention', prompt: 'Check the plan',
    decisions: [{ id: 'rule-1', revision: 3, current: 'Use UTC', rationale: 'Avoid clock drift' }],
    page: { text: 'Use local time', verification: { state: 'needs_review', reason: 'expired' } },
  });
  assert.match(p, /rule-1 \(revision 3\): Use UTC\s+Why: Avoid clock drift/);
  assert.match(p, /Page verification: needs_review \(expired\)/);
  assert.match(p, /Check the page/);
  assert.ok(p.indexOf('Use UTC') < p.indexOf('Use local time'));
  assert.ok(p.indexOf('Use local time') < p.indexOf('Check the plan'));
});

test('verified pages carry their status and empty decisions omit the section', () => {
  const p = buildPrompt({ task, decisions: [], page: { text: 'Safe text', verification: { state: 'verified' } } });
  assert.match(p, /Page verification: verified/);
  assert.doesNotMatch(p, /Check the page|Current project decisions/);
});

test('a manual request on a task takes precedence over the generic assignment', () => {
  const p = buildPrompt({ trigger: 'manual', task, prompt: 'Only review the accessibility changes.' });
  assert.match(p, /## What to do\n\nOnly review the accessibility changes\./);
  assert.doesNotMatch(p, /assigned to you/);
});

test('legacy assignments keep appended mentions without restoring the old title', () => {
  const p = buildPrompt({ trigger: 'assign', task, prompt: 'Old title\n\n@bot add tests\n\n@bot include mobile' });
  assert.match(p, /assigned to you/);
  assert.match(p, /@bot add tests\n\n@bot include mobile/);
  assert.doesNotMatch(p, /Old title/);
});
