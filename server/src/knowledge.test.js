import { test } from 'node:test';
import assert from 'node:assert/strict';
import { citedAnswers } from './knowledge.js';

test('AI claims require citations into the actual excerpt list', () => {
  const claims = [
    { text: 'supported', sources: [1, 2, 2] }, { text: 'absent', sources: [] },
    { text: 'outside selection', sources: [1, 3] }, { text: 'zero', sources: [0] },
    { text: 'invalid type', sources: ['1'] }, { sources: [1] },
  ];
  assert.deepEqual(citedAnswers(JSON.stringify(claims), 2), [{ text: 'supported', sources: [1, 2] }]);
  assert.deepEqual(citedAnswers('```json\n[]\n```', 1), []);
  assert.throws(() => citedAnswers('Just trust me', 1));
});
