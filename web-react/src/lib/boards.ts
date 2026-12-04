// Boards on the canvas: the sticky sizes, colours, the ready-made boards and
// where things land. Pure geometry, so it is tested without a canvas; the
// BlockSuite side is editor/boards.ts.

/** The note background palette keys BlockSuite already ships (DefaultTheme.NoteBackgroundColorMap). */
export type StickyColor = 'Yellow' | 'Orange' | 'Red' | 'Green' | 'Blue' | 'Purple';
export const STICKY_COLORS: StickyColor[] = ['Yellow', 'Orange', 'Red', 'Green', 'Blue', 'Purple'];

/** A sticky's side, in canvas units. */
export const STICKY = 240;
/** Gap between a sticky and the next one placed beside it. */
export const STICKY_GAP = 24;
/** A board column: room for one sticky across, a few down. */
const COL_PAD = 40;
const COL_W = STICKY + COL_PAD * 2;
const COL_H = 760;
const COL_GAP = 60;
/** Gap between a new board and whatever is already on the canvas. */
const BOARD_GAP = 160;

export interface Box { x: number; y: number; w: number; h: number }

export interface BoardColumn { title: string; color: StickyColor; starter: string }
export interface Board { id: string; name: string; hint: string; columns: BoardColumn[] }

export const BOARDS: Board[] = [
  {
    id: 'retro', name: 'Retro', hint: 'Went well, to improve, actions',
    columns: [
      { title: 'Went well', color: 'Green', starter: 'What went well?' },
      { title: 'To improve', color: 'Orange', starter: 'What could have gone better?' },
      { title: 'Actions', color: 'Blue', starter: 'Who does what, by when?' },
    ],
  },
  {
    id: 'start-stop-continue', name: 'Start, stop, continue', hint: 'What to change about how we work',
    columns: [
      { title: 'Start', color: 'Green', starter: 'Something we should start doing' },
      { title: 'Stop', color: 'Red', starter: 'Something we should stop doing' },
      { title: 'Continue', color: 'Blue', starter: 'Something worth keeping' },
    ],
  },
  {
    id: 'brainstorm', name: 'Brainstorm', hint: 'Ideas, open questions, parking lot',
    columns: [
      { title: 'Ideas', color: 'Yellow', starter: 'One idea per sticky' },
      { title: 'Questions', color: 'Purple', starter: 'What do we still need to find out?' },
      { title: 'Parking lot', color: 'Orange', starter: 'Good, but not today' },
    ],
  },
  {
    id: 'kanban', name: 'Kanban', hint: 'To do, doing, done',
    columns: [
      { title: 'To do', color: 'Yellow', starter: 'A piece of work' },
      { title: 'Doing', color: 'Blue', starter: 'Who is on it' },
      { title: 'Done', color: 'Green', starter: 'Finished this week' },
    ],
  },
];

/** Where a new sticky goes: beside the selected element, else in the middle of the view. */
export function nextStickyAt(selected: Box | null, center: { x: number; y: number }): { x: number; y: number } {
  if (selected) return { x: selected.x + selected.w + STICKY_GAP, y: selected.y };
  return { x: center.x - STICKY / 2, y: center.y - STICKY / 2 };
}

/** Where a new board starts: right of everything on the canvas, else the origin. */
export function boardOrigin(used: Box | null): { x: number; y: number } {
  return used && used.w ? { x: used.x + used.w + BOARD_GAP, y: used.y } : { x: 0, y: 0 };
}

/** A board's columns (frames) and one starter sticky inside each, from `origin`. */
export function boardLayout(board: Board, origin: { x: number; y: number }) {
  const frames: (Box & { title: string })[] = [];
  const stickies: { x: number; y: number; color: StickyColor; text: string }[] = [];
  board.columns.forEach((c, i) => {
    const x = origin.x + i * (COL_W + COL_GAP);
    frames.push({ title: c.title, x, y: origin.y, w: COL_W, h: COL_H });
    stickies.push({ x: x + COL_PAD, y: origin.y + COL_PAD, color: c.color, text: c.starter });
  });
  return { frames, stickies };
}
