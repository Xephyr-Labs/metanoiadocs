// What Listen reads: the page's blocks in order, or the part that is selected.
//
// Read off the store like docText.ts, with the same rule for suggestions
// (nothing pending is accepted), but as separate blocks: each is spoken as its
// own sentence, with a pause after it. The store is typed loosely here too.
import { speakable } from '../lib/speakable';

export interface ListenText {
  blocks: string[];
  /** What the page has that was left out, in words for the player. */
  skipped: string[];
}

interface Point { blockId: string; index: number; length: number }
export interface SelectionLike { type: string; blockId?: string; from?: Point; to?: Point | null }

/** `null` is the whole page; otherwise the part of each block to read, by id. */
type Part = (id: string) => [number, number] | null;

function textOf(t: any, [start, end]: [number, number], titleOf: (id: string) => string | undefined): string {
  if (typeof t?.toDelta !== 'function') return (t?.toString?.() ?? '').slice(start, end);
  let at = 0;
  let out = '';
  for (const op of t.toDelta()) {
    if (typeof op.insert !== 'string') continue;
    const from = Math.max(0, start - at);
    const piece = op.insert.slice(from, Math.max(from, end - at));
    at += op.insert.length;
    if (!piece || op.attributes?.mnSugg?.kind === 'ins') continue;
    // A link to a page is one placeholder character carrying the page's id.
    const ref = op.attributes?.reference;
    out += ref ? ref.title || titleOf(ref.pageId) || '' : piece;
  }
  return out;
}

const byOrder = (a: any, b: any) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0);
const ALL: [number, number] = [0, Infinity];

/** Blocks in reading order, canvas-only notes and suggested blocks left out. */
function flatten(store: any): any[] {
  const out: any[] = [];
  const walk = (m: any) => {
    if (m.props?.mnSugg?.kind === 'add') return;
    if (m.flavour === 'affine:surface' || (m.flavour === 'affine:note' && m.props?.displayMode === 'edgeless')) return;
    out.push(m);
    for (const c of m.children ?? []) walk(c);
  };
  if (store?.root) walk(store.root);
  return out;
}

/** The selected part, or null when nothing (or only a caret) is selected. */
function selectedPart(models: any[], selection: readonly SelectionLike[]): Part | null {
  const text = selection.find((s) => s.type === 'text' && s.from);
  if (text?.from && (text.to || text.from.length)) {
    const { from, to } = text;
    const order = new Map(models.map((m, i) => [m.id, i]));
    const first = order.get(from.blockId) ?? -1;
    const last = to ? order.get(to.blockId) ?? -1 : first;
    return (id) => {
      const i = order.get(id) ?? -1;
      if (first < 0 || i < first || i > last) return null;
      if (id === from.blockId) return [from.index, from.index + from.length];
      if (id === to?.blockId) return [to.index, to.index + to.length];
      return ALL;
    };
  }
  const ids = new Set(selection.filter((s) => s.type === 'block').map((s) => s.blockId));
  return ids.size ? (id) => (ids.has(id) ? ALL : null) : null;
}

export function listenText(
  store: unknown,
  selection: readonly SelectionLike[] = [],
  titleOf: (id: string) => string | undefined = () => undefined,
): ListenText {
  const models = flatten(store);
  const part = selectedPart(models, selection) ?? (() => ALL);
  const blocks: string[] = [];
  let code = false;
  let foreign = false;
  const add = (written: string) => {
    const said = speakable(written);
    foreign ||= said.foreign;
    if (said.text) blocks.push(said.text);
  };
  for (const m of models) {
    const range = part(m.id);
    if (!range) continue;
    if (m.flavour === 'affine:code') { code = true; continue; }
    if (m.flavour === 'affine:table') {
      const { rows = {}, columns = {}, cells = {} } = m.props;
      const cols = Object.values(columns).sort(byOrder) as { columnId: string }[];
      for (const row of Object.values(rows).sort(byOrder) as { rowId: string }[]) {
        add(cols.map((c) => textOf(cells[`${row.rowId}:${c.columnId}`]?.text, ALL, titleOf).trim()).filter(Boolean).join(', '));
      }
      continue;
    }
    add(textOf(m.flavour === 'affine:page' ? m.props?.title : m.props?.text, range, titleOf));
  }
  return { blocks, skipped: [...(code ? ['code'] : []), ...(foreign ? ['non-English text'] : [])] };
}
