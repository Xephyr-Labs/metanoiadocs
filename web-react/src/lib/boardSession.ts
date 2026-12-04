// A live session on a board: dot voting and a shared timer. The rules, pure;
// editor/boardSession.ts keeps the state in the page's Yjs doc.

/** A voting round. Totals stay hidden until someone reveals them. */
export interface VoteRound { id: string; by: string; perPerson: number; revealed: boolean; at: number }
/** Each person's votes: the sticky ids they put a dot on, repeats allowed. */
export type Ballots = Record<string, string[]>;
/** A countdown everyone on the page sees. `endsAt` is a wall-clock time. */
export interface BoardTimer { endsAt: number; ms: number; by: string }

/** `mine` with one more dot on `id`, or null when I have none left. */
export function addVote(mine: string[], id: string, perPerson: number): string[] | null {
  return mine.length < perPerson ? [...mine, id] : null;
}

/** `mine` with one dot taken off `id`. */
export function dropVote(mine: string[], id: string): string[] {
  const i = mine.indexOf(id);
  return i < 0 ? mine : [...mine.slice(0, i), ...mine.slice(i + 1)];
}

export const remaining = (mine: string[], perPerson: number) => Math.max(0, perPerson - mine.length);

/** Dots per sticky across everyone, most first. */
export function tally(ballots: Ballots): Map<string, number> {
  const n = new Map<string, number>();
  for (const ids of Object.values(ballots)) for (const id of ids) n.set(id, (n.get(id) ?? 0) + 1);
  return new Map([...n].sort((a, b) => b[1] - a[1]));
}

export const timeLeft = (endsAt: number, now: number) => Math.max(0, endsAt - now);

/** m:ss, rounded up: "0:01" until the last second is over. */
export function clock(ms: number): string {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
