// Stickies and ready-made boards on the canvas
// (docs/superpowers/specs/2026-12-04-canvas-boards-design.md).
//
// A sticky is an edgeless-only `affine:note` dressed as one: square, coloured,
// sticker shadow. Not a new element: rich text, mentions, comments, and the
// server's canvas reader (blocks.js reads edgeless notes) all work on it as is.
// A board is frames for columns with a starter sticky in each; the frames adopt
// what sits inside them, so a column moves as one. Geometry is lib/boards.ts.
import { EdgelessFrameManagerIdentifier } from '@blocksuite/affine/blocks/frame';
import { Bound } from '@blocksuite/affine/global/gfx';
import { DefaultTheme, NoteDisplayMode, NoteShadow, StrokeStyle } from '@blocksuite/affine/model';
import { focusTextModel } from '@blocksuite/affine/rich-text';
import { GfxControllerIdentifier } from '@blocksuite/affine/std/gfx';
import { Text } from '@blocksuite/affine/store';
import { boardLayout, boardOrigin, nextStickyAt, STICKY, type Board, type Box, type StickyColor } from '../lib/boards';

/** Loosely typed at the BlockSuite boundary, like the rest of our editor glue. */
type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any

function scope(editor: Element | null): { std: Any; gfx: Any; frames: Any; store: Any } | null {
  const std = (editor?.querySelector('editor-host') as { std?: Any } | null)?.std;
  if (!std) return null;
  try {
    // Edgeless scope only: in page mode this throws, the honest "no canvas here".
    const gfx = std.get(GfxControllerIdentifier);
    return { std, gfx, frames: std.get(EdgelessFrameManagerIdentifier), store: gfx.doc ?? std.store };
  } catch {
    return null;
  }
}

const boxOf = (el: Any): Box | null => {
  try { const b = Bound.deserialize(el.xywh); return { x: b.x, y: b.y, w: b.w, h: b.h }; } catch { return null; }
};

/** One sticky at (x, y): the note and the paragraph to type in. */
function createSticky(s: NonNullable<ReturnType<typeof scope>>, x: number, y: number, color: StickyColor, text = '') {
  const noteId = s.store.addBlock('affine:note', {
    xywh: new Bound(x, y, STICKY, STICKY).serialize(),
    background: DefaultTheme.NoteBackgroundColorMap[color],
    displayMode: NoteDisplayMode.EdgelessOnly,
    index: s.gfx.layer.generateIndex(),
    // collapse + collapsedHeight is the note's own fixed-height state (what a
    // manual resize sets): square, not shrunk to one line of text. Longer text
    // gets BlockSuite's expand arrow.
    edgeless: {
      style: { borderRadius: 8, borderSize: 0, borderStyle: StrokeStyle.None, shadowType: NoteShadow.Sticker },
      collapse: true,
      collapsedHeight: STICKY,
    },
  }, s.store.root.id);
  const paraId = s.store.addBlock('affine:paragraph', { type: 'text', text: new Text(text) }, noteId);
  return { noteId: noteId as string, paraId: paraId as string };
}

/**
 * Put a sticky beside the selected element (else mid-view), select it and put
 * the caret in it, so a row of ideas is click, type, click, type.
 */
export function addSticky(editor: Element | null, color: StickyColor): string | null {
  const s = scope(editor);
  if (!s) return null;
  try {
    const sel = s.gfx.selection.selectedElements?.[0];
    const { x, y } = nextStickyAt(sel ? boxOf(sel) : null, s.gfx.viewport.center);
    const { noteId, paraId } = createSticky(s, x, y, color);
    // The note's component exists from the next frame.
    requestAnimationFrame(() => {
      try {
        s.gfx.selection.set({ elements: [noteId], editing: true });
        focusTextModel(s.std, paraId);
      } catch { /* the user clicked elsewhere first */ }
    });
    return noteId;
  } catch {
    return null;
  }
}

/** Drop `board` right of what is on the canvas and move the view onto it. */
export function insertBoard(editor: Element | null, board: Board): boolean {
  const s = scope(editor);
  if (!s) return false;
  try {
    const used = s.gfx.elementsBound;
    const { frames, stickies } = boardLayout(board, boardOrigin(used ? { x: used.x, y: used.y, w: used.w, h: used.h } : null));
    s.store.captureSync?.();
    // Stickies first: a frame adopts what is already inside its bound.
    for (const st of stickies) createSticky(s, st.x, st.y, st.color, st.text);
    for (const f of frames) {
      const frame = s.frames.createFrameOnBound(new Bound(f.x, f.y, f.w, f.h));
      s.store.updateBlock(frame, { title: new Text(f.title), background: { light: '#f4f4f2', dark: '#2a2a2a' } });
    }
    s.gfx.selection.clear?.();
    const first = frames[0];
    const last = frames[frames.length - 1];
    s.gfx.viewport.setViewportByBound(new Bound(first.x, first.y, last.x + last.w - first.x, first.h), [60, 60, 60, 60], true);
    return true;
  } catch {
    return false;
  }
}
