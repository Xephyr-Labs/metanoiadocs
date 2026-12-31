import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDocState, docToMarkdown, extractText } from './blocks.js';

const lines = (title, text) => extractText(buildDocState(title, text, undefined, { note: true })).text.split('\n');

test('a note keeps its typed lines and does not repeat its title', () => {
  assert.deepEqual(lines('Launch ideas', 'Launch ideas\nShort clip\nAsk Sam'), ['Short clip', 'Ask Sam']);
  assert.deepEqual(lines('Plan', '# Plan\nOne\nTwo'), ['One', 'Two']);
  assert.deepEqual(lines('Call mom', 'Call mom'), ['']);
});

test('a first line that was shortened for the title stays whole in the note', () => {
  assert.deepEqual(lines('A very long…', 'A very long first line\nmore'), ['A very long first line', 'more']);
});

test('a checklist note keeps every item, and code keeps its line breaks', () => {
  const md = docToMarkdown(buildDocState('Checklist', '- [ ] Milk\n- [x] Bread\nand more\n```\na\nb\n```', undefined, { note: true })).markdown;
  assert.match(md, /- \[ \] Milk\n- \[x\] Bread/);
  assert.match(md, /\n\nand more/);
  assert.match(md, /a\nb/);
});

test('ordinary markdown still joins wrapped lines', () => {
  assert.equal(extractText(buildDocState('T', 'one\ntwo')).text, 'one two');
});
