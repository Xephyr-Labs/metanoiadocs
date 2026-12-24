import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { listenText } from './listenText';

const doc = new Y.Doc();
let n = 0;
const text = (...ops: { insert: string; attributes?: object }[]) => {
  const t = doc.getText(`t${n++}`);
  t.applyDelta(ops);
  return t;
};
const block = (id: string, flavour: string, props: object = {}, children: unknown[] = []) => ({ id, flavour, props, children });
const para = (id: string, s: string, children: unknown[] = []) => block(id, 'affine:paragraph', { text: text({ insert: s }) }, children);
const page = (...blocks: unknown[]) => ({
  root: block('root', 'affine:page', { title: text({ insert: 'Plan' }) }, [block('note', 'affine:note', {}, blocks)]),
});

describe('listenText', () => {
  const three = page(para('a', 'First line here'), para('b', 'Second', [para('b1', 'Nested')]), para('c', 'Third line here'));

  it('reads the title, then every block on its own', () => {
    expect(listenText(three)).toEqual({ blocks: ['Plan.', 'First line here.', 'Second.', 'Nested.', 'Third line here.'], skipped: [] });
  });

  it('reads only what is selected', () => {
    const from = { blockId: 'a', index: 6, length: 9 };
    expect(listenText(three, [{ type: 'text', from, to: { blockId: 'c', index: 0, length: 5 } }]).blocks)
      .toEqual(['line here.', 'Second.', 'Nested.', 'Third.']);
    expect(listenText(three, [{ type: 'text', from: { ...from, length: 4 }, to: null }]).blocks).toEqual(['line.']);
    expect(listenText(three, [{ type: 'block', blockId: 'b' }]).blocks).toEqual(['Second.']);
  });

  it('reads the whole page when there is only a caret', () => {
    expect(listenText(three, [{ type: 'text', from: { blockId: 'b', index: 2, length: 0 }, to: null }]).blocks).toHaveLength(5);
  });

  it('leaves out code and other scripts, and says so', () => {
    const r = listenText(page(para('a', 'Hi'), block('x', 'affine:code', { text: text({ insert: 'rm -rf' }) }), para('b', 'আমরা')));
    expect(r).toEqual({ blocks: ['Plan.', 'Hi.'], skipped: ['code', 'non-English text'] });
  });

  it('leaves out suggested text and canvas-only notes', () => {
    const store = page(block('a', 'affine:paragraph', { text: text({ insert: 'Keep' }, { insert: ' new', attributes: { mnSugg: { kind: 'ins' } } }) }),
      block('b', 'affine:paragraph', { text: text({ insert: 'Added' }), mnSugg: { kind: 'add' } }));
    store.root.children.push(block('n2', 'affine:note', { displayMode: 'edgeless' }, [para('z', 'Sticky')]));
    expect(listenText(store).blocks).toEqual(['Plan.', 'Keep.']);
  });

  it('says a linked page by its title and a table row by row', () => {
    const link = block('a', 'affine:paragraph', { text: text({ insert: 'See ' }, { insert: ' ', attributes: { reference: { pageId: 'p9' } } }, { insert: ' now' }) });
    const cell = (s: string) => ({ text: text({ insert: s }) });
    const table = block('t', 'affine:table', {
      rows: { r2: { rowId: 'r2', order: 'b' }, r1: { rowId: 'r1', order: 'a' } },
      columns: { c1: { columnId: 'c1', order: 'a' }, c2: { columnId: 'c2', order: 'b' } },
      cells: { 'r1:c1': cell('Name'), 'r1:c2': cell('Owner'), 'r2:c1': cell('Launch'), 'r2:c2': cell('') },
    });
    expect(listenText(page(link, table), [], (id) => (id === 'p9' ? 'Budget' : undefined)).blocks)
      .toEqual(['Plan.', 'See Budget now.', 'Name, Owner.', 'Launch.']);
  });
});
