import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { boardMap, endVote, readSession, revealVote, setBallot, startTimer, startVote, stopTimer } from './boardSession';

/** Two people on the same page: two docs kept in sync, as the sync server does. */
function pair() {
  const a = new Y.Doc();
  const b = new Y.Doc();
  a.on('update', (u: Uint8Array) => Y.applyUpdate(b, u));
  b.on('update', (u: Uint8Array) => Y.applyUpdate(a, u));
  const ed = (doc: Y.Doc) => ({ querySelector: () => ({ std: { store: { doc: { spaceDoc: doc } } } }) }) as unknown as Element;
  return { a: ed(a), b: ed(b) };
}
const session = (ed: Element) => readSession(boardMap(ed)!);

describe('board session in the page doc', () => {
  it('a round started by one person is everyone\'s; each votes on their own ballot', () => {
    const { a, b } = pair();
    startVote(a, 'u1', 3);
    expect(session(b).vote).toMatchObject({ by: 'u1', perPerson: 3, revealed: false });
    setBallot(a, 'u1', ['s1', 's1']);
    setBallot(b, 'u2', ['s2']);
    expect(session(a).ballots).toEqual({ u1: ['s1', 's1'], u2: ['s2'] });
    revealVote(b);
    expect(session(a).vote?.revealed).toBe(true);
  });

  it('a new round clears the old ballots; ending clears everything', () => {
    const { a, b } = pair();
    startVote(a, 'u1', 3);
    setBallot(b, 'u2', ['s2']);
    startVote(b, 'u2', 5);
    expect(session(a).ballots).toEqual({});
    setBallot(a, 'u1', ['s1']);
    endVote(a);
    expect(session(b)).toMatchObject({ vote: null, ballots: {} });
  });

  it('the timer is one shared end time', () => {
    const { a, b } = pair();
    const before = Date.now();
    startTimer(a, 'u1', 60_000);
    const t = session(b).timer!;
    expect(t.ms).toBe(60_000);
    expect(t.endsAt).toBeGreaterThanOrEqual(before + 60_000);
    stopTimer(b);
    expect(session(a).timer).toBeNull();
  });

  it('nothing to write to before the editor is up', () => {
    expect(startVote(null, 'u1', 3)).toBe(false);
  });
});
