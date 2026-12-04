// What a live board session draws over the canvas: the shared timer, the
// voting banner, and on every sticky (edgeless note) its dots. State lives in
// the page doc (editor/boardSession.ts); this only draws it and casts votes.
import { useEffect, useRef, useState } from 'react';
import { Bound } from '@blocksuite/affine/global/gfx';
import { GfxControllerIdentifier } from '@blocksuite/affine/std/gfx';
import { Plus, Timer } from 'lucide-react';
import { addVote, clock, dropVote, remaining, tally, timeLeft } from '../../lib/boardSession';
import { endVote, revealVote, setBallot, stopTimer, useBoardSession } from '../../editor/boardSession';
import { toast } from '../../lib/toast';
import { cn } from '../../lib/cn';

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Where each canvas note's top-right corner is on screen, relative to `layer`. */
function noteCorners(editor: Element | null, layer: HTMLElement | null): { id: string; x: number; y: number }[] {
  const std = (editor?.querySelector('editor-host') as { std?: Any } | null)?.std;
  if (!std || !layer) return [];
  try {
    const gfx = std.get(GfxControllerIdentifier);
    const vp = gfx.viewport;
    const shell = vp.boundingClientRect as DOMRect;
    const own = layer.getBoundingClientRect();
    return std.store.getBlocksByFlavour('affine:note')
      .map((b: Any) => b.model)
      .filter((m: Any) => m.props.displayMode === 'edgeless' && !m.props.hidden)
      .map((m: Any) => {
        const b = Bound.deserialize(m.props.xywh);
        const [vx, vy] = vp.toViewCoord(b.x + b.w, b.y);
        return { id: m.id as string, x: Math.round(vx + shell.left - own.left), y: Math.round(vy + shell.top - own.top) };
      });
  } catch {
    return []; // page mode: no canvas
  }
}

/** A short two-note chime, so time's up is heard by people looking elsewhere. */
function chime() {
  try {
    const ctx = new AudioContext();
    [880, 660].forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = f;
      g.gain.setValueAtTime(0.15, ctx.currentTime + i * 0.25);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.25 + 0.22);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + i * 0.25);
      o.stop(ctx.currentTime + i * 0.25 + 0.25);
    });
  } catch { /* no audio here */ }
}

export function BoardSessionLayer({ editor, me, canWrite }: { editor: Element | null; me: string; canWrite: boolean }) {
  const s = useBoardSession(editor);
  const layer = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(Date.now());
  const [corners, setCorners] = useState<{ id: string; x: number; y: number }[]>([]);
  const rang = useRef<number | null>(null);

  // The timer ticks; time's up rings once per countdown on each screen.
  useEffect(() => {
    if (!s.timer) return;
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [s.timer]);
  const left = s.timer ? timeLeft(s.timer.endsAt, now) : 0;
  useEffect(() => {
    if (s.timer && left === 0 && rang.current !== s.timer.endsAt) {
      rang.current = s.timer.endsAt;
      chime();
      toast('Time’s up');
    }
  }, [s.timer, left]);

  // Badges follow their stickies through pan, zoom and drags.
  // shortcut: polled each frame while a round is on; subscribe to viewportUpdated + block updates if it ever shows in a profile.
  useEffect(() => {
    if (!s.vote) { setCorners([]); return; }
    let frame = 0;
    let last = '';
    const tick = () => {
      const next = noteCorners(editor, layer.current);
      const key = JSON.stringify(next);
      if (key !== last) { last = key; setCorners(next); }
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [s.vote, editor]);

  if (!s.vote && !s.timer) return null;
  const mine = s.ballots[me] ?? [];
  const totals = tally(s.ballots);
  const top = s.vote?.revealed ? [...totals.values()][0] ?? 0 : 0;
  const vote = (id: string) => {
    if (!s.vote || !canWrite) return;
    const next = addVote(mine, id, s.vote.perPerson);
    if (next) setBallot(editor, me, next);
    else toast(`You've used all ${s.vote.perPerson} dots. Click one of your dots to take it back.`);
  };

  return (
    <div ref={layer} className="pointer-events-none absolute inset-0 z-20 overflow-hidden">
      <div className="absolute left-1/2 top-3 flex -translate-x-1/2 items-center gap-2">
        {s.timer && (
          <div
            role="timer"
            aria-label={left ? `${clock(left)} left` : 'Time’s up'}
            className={cn(
              'pointer-events-auto flex items-center gap-2 rounded-full border px-3 py-1 text-sm font-semibold tabular-nums shadow-pop',
              left ? 'border-line bg-canvas text-ink' : 'border-danger-strong bg-danger-strong text-white',
            )}
          >
            <Timer size={14} aria-hidden />
            {left ? clock(left) : 'Time’s up'}
            {canWrite && (
              <button type="button" className="text-xs font-medium opacity-70 hover:opacity-100" onClick={() => stopTimer(editor)}>
                {left ? 'Stop' : 'Close'}
              </button>
            )}
          </div>
        )}
        {s.vote && (
          <div className="pointer-events-auto flex items-center gap-3 rounded-full border border-line bg-canvas px-3 py-1 text-sm shadow-pop">
            <span className="font-semibold text-ink">{s.vote.revealed ? 'Voting results' : 'Voting'}</span>
            {!s.vote.revealed && (
              <span className="text-muted">
                {canWrite ? `${remaining(mine, s.vote.perPerson)} of ${s.vote.perPerson} dots left` : 'Only editors can vote'}
              </span>
            )}
            {canWrite && !s.vote.revealed && (
              <button type="button" className="font-medium text-accent-strong hover:underline" onClick={() => revealVote(editor)}>Reveal</button>
            )}
            {canWrite && (
              <button type="button" className="font-medium text-muted hover:text-ink hover:underline" onClick={() => endVote(editor)}>End</button>
            )}
          </div>
        )}
      </div>

      {s.vote && corners.map(({ id, x, y }) => {
        const myDots = mine.filter((v) => v === id).length;
        const total = totals.get(id) ?? 0;
        return (
          <div
            key={id}
            data-vote-badge={id}
            className="pointer-events-auto absolute flex -translate-x-full -translate-y-1/2 items-center gap-1 rounded-full border border-line bg-canvas px-1.5 py-0.5 shadow-pop"
            style={{ left: x, top: y }}
          >
            {s.vote!.revealed && (
              <span className={cn('min-w-5 text-center text-xs font-semibold tabular-nums', total && total === top ? 'text-accent-strong' : 'text-ink')} aria-label={`${total} votes`}>
                {total}
              </span>
            )}
            {Array.from({ length: myDots }, (_, i) => (
              <button
                key={i}
                type="button"
                aria-label="Take back a dot"
                title="Take back a dot"
                disabled={!canWrite}
                onClick={() => setBallot(editor, me, dropVote(mine, id))}
                className="h-3 w-3 rounded-full bg-accent hover:opacity-70"
              />
            ))}
            {canWrite && !s.vote!.revealed && (
              <button
                type="button"
                aria-label="Vote for this sticky"
                title="Vote"
                onClick={() => vote(id)}
                className="flex h-5 w-5 items-center justify-center rounded-full text-muted hover:bg-hover hover:text-ink"
              >
                <Plus size={12} />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
