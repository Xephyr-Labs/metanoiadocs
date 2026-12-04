import { describe, expect, it } from 'vitest';
import { addVote, clock, dropVote, remaining, tally, timeLeft } from './boardSession';

describe('dot voting', () => {
  it('adds a vote while I have some left, more than one on a sticky allowed', () => {
    expect(addVote([], 'a', 3)).toEqual(['a']);
    expect(addVote(['a'], 'a', 3)).toEqual(['a', 'a']);
    expect(addVote(['a', 'b', 'c'], 'd', 3)).toBeNull();
    expect(remaining(['a', 'a'], 3)).toBe(1);
    expect(remaining(['a', 'b', 'c', 'd'], 3)).toBe(0);
  });

  it('takes back one vote from a sticky, not all of them', () => {
    expect(dropVote(['a', 'b', 'a'], 'a')).toEqual(['b', 'a']);
    expect(dropVote(['b'], 'a')).toEqual(['b']);
  });

  it('counts everyone\'s votes per sticky, most first', () => {
    const t = tally({ u1: ['a', 'b'], u2: ['b', 'b'], u3: [] });
    expect([...t.entries()]).toEqual([['b', 3], ['a', 1]]);
  });
});

describe('timer', () => {
  it('counts down to zero, never below', () => {
    expect(timeLeft(10_000, 4_000)).toBe(6_000);
    expect(timeLeft(10_000, 12_000)).toBe(0);
  });

  it('reads as m:ss, rounding up so it shows 0:00 only at the end', () => {
    expect(clock(300_000)).toBe('5:00');
    expect(clock(65_400)).toBe('1:06');
    expect(clock(400)).toBe('0:01');
    expect(clock(0)).toBe('0:00');
  });
});
