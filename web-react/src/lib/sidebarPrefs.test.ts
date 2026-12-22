import { beforeEach, describe, expect, it } from 'vitest';
import { collapsedSections, toggleSection } from './sidebarPrefs';

// The suite runs in node, and nothing else here needs a DOM. Six lines of Map
// is cheaper than pulling jsdom in to store two keys.
const store = new Map<string, string>();
globalThis.localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
  key: (i: number) => [...store.keys()][i] ?? null,
  get length() { return store.size; },
};

beforeEach(() => localStorage.clear());

describe('collapsed sections', () => {
  it('starts with everything open', () => {
    expect([...collapsedSections()]).toEqual([]);
  });

  it('remembers a fold across a reload', () => {
    toggleSection('favorites');
    expect(collapsedSections().has('favorites')).toBe(true);
  });

  it('remembers an unfold too', () => {
    toggleSection('favorites');
    toggleSection('favorites');
    expect(collapsedSections().has('favorites')).toBe(false);
  });
});
