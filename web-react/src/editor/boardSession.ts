// Dot voting and the board timer, kept in the page's own Yjs doc (a top-level
// `mnBoard` map beside `blocks`), so everyone with the page open sees the same
// round and the same countdown with no server endpoint. Not in BlockSuite's
// undo (that tracks `blocks`), which is right: a vote is not an edit.
//
// Only people who can edit the page write here: a suggester's socket is
// checked by the server guard, which refuses anything outside `blocks`.
// Rules (tally, limits, clock) are lib/boardSession.ts.
import { useEffect, useState } from 'react';
import type { Ballots, BoardTimer, VoteRound } from '../lib/boardSession';

interface YMapLike {
  get(k: string): unknown;
  set(k: string, v: unknown): void;
  delete(k: string): void;
  keys(): IterableIterator<string>;
  observe(f: () => void): void;
  unobserve(f: () => void): void;
  doc: { transact(f: () => void): void } | null;
}

const KEY = 'mnBoard';
const BALLOT = 'ballot:';

/** The page's board map, or null before the editor is up. */
export function boardMap(editor: Element | null): YMapLike | null {
  const std = (editor?.querySelector('editor-host') as { std?: { store?: { doc?: { spaceDoc?: { getMap(n: string): YMapLike } } } } } | null)?.std;
  return std?.store?.doc?.spaceDoc?.getMap(KEY) ?? null;
}

export interface BoardSession { vote: VoteRound | null; ballots: Ballots; timer: BoardTimer | null }

export function readSession(m: YMapLike): BoardSession {
  const ballots: Ballots = {};
  for (const k of m.keys()) if (k.startsWith(BALLOT)) ballots[k.slice(BALLOT.length)] = (m.get(k) as string[]) ?? [];
  return { vote: (m.get('vote') as VoteRound) ?? null, ballots, timer: (m.get('timer') as BoardTimer) ?? null };
}

const write = (editor: Element | null, f: (m: YMapLike) => void) => {
  const m = boardMap(editor);
  if (!m) return false;
  (m.doc ? m.doc.transact(() => f(m)) : f(m));
  return true;
};

const clearBallots = (m: YMapLike) => { for (const k of [...m.keys()]) if (k.startsWith(BALLOT)) m.delete(k); };

export const startVote = (editor: Element | null, me: string, perPerson: number) => write(editor, (m) => {
  clearBallots(m);
  m.set('vote', { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, by: me, perPerson, revealed: false, at: Date.now() } satisfies VoteRound);
});
export const revealVote = (editor: Element | null) => write(editor, (m) => {
  const v = m.get('vote') as VoteRound | undefined;
  if (v) m.set('vote', { ...v, revealed: true });
});
export const endVote = (editor: Element | null) => write(editor, (m) => { m.delete('vote'); clearBallots(m); });
export const setBallot = (editor: Element | null, me: string, ids: string[]) => write(editor, (m) => { m.set(BALLOT + me, ids); });

export const startTimer = (editor: Element | null, me: string, ms: number) =>
  write(editor, (m) => { m.set('timer', { endsAt: Date.now() + ms, ms, by: me } satisfies BoardTimer); });
export const stopTimer = (editor: Element | null) => write(editor, (m) => { m.delete('timer'); });

const EMPTY: BoardSession = { vote: null, ballots: {}, timer: null };

/** The live session on this page's board, re-read whenever anyone changes it. */
export function useBoardSession(editor: Element | null): BoardSession {
  const [s, setS] = useState<BoardSession>(EMPTY);
  useEffect(() => {
    setS(EMPTY);
    let m: YMapLike | null = null;
    const read = () => { if (m) setS(readSession(m)); };
    // The store is there a beat after the element is.
    const attach = () => {
      m = boardMap(editor);
      if (!m) return false;
      m.observe(read);
      read();
      return true;
    };
    let t: number | undefined;
    if (!attach()) t = window.setInterval(() => { if (attach()) window.clearInterval(t); }, 300);
    return () => { window.clearInterval(t); m?.unobserve(read); };
  }, [editor]);
  return s;
}
