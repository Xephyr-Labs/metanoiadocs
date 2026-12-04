import { describe, expect, it } from 'vitest';
import { BOARDS, boardLayout, boardOrigin, nextStickyAt, STICKY, STICKY_GAP } from './boards';

const inside = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) =>
  a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;

describe('boards', () => {
  it('a sticky goes beside the selection, else centred in the view', () => {
    expect(nextStickyAt({ x: 100, y: 50, w: STICKY, h: 300 }, { x: 0, y: 0 })).toEqual({ x: 100 + STICKY + STICKY_GAP, y: 50 });
    expect(nextStickyAt(null, { x: 500, y: 400 })).toEqual({ x: 500 - STICKY / 2, y: 400 - STICKY / 2 });
  });

  it('a board starts right of what is on the canvas, else at the origin', () => {
    expect(boardOrigin({ x: 0, y: 20, w: 800, h: 300 })).toEqual({ x: 960, y: 20 });
    expect(boardOrigin(null)).toEqual({ x: 0, y: 0 });
    expect(boardOrigin({ x: 0, y: 0, w: 0, h: 0 })).toEqual({ x: 0, y: 0 });
  });

  it('every board: one frame per column, side by side, each holding its starter sticky', () => {
    for (const b of BOARDS) {
      const { frames, stickies } = boardLayout(b, { x: 10, y: 20 });
      expect(frames.map((f) => f.title)).toEqual(b.columns.map((c) => c.title));
      frames.forEach((f, i) => {
        if (i) expect(f.x).toBeGreaterThan(frames[i - 1].x + frames[i - 1].w);
        expect(inside({ ...stickies[i], w: STICKY, h: STICKY }, f)).toBe(true);
      });
      expect(new Set(BOARDS.map((x) => x.id)).size).toBe(BOARDS.length);
    }
  });
});
