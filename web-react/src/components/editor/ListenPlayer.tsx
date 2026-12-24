import { useEffect, useRef, useState } from 'react';
import { Loader2, Pause, Play, X } from 'lucide-react';
import { listenText, type SelectionLike } from '../../editor/listenText';
import { onListen } from '../../lib/listenSignal';
import { ListenSession, SPEEDS, type ListenView } from '../../lib/listenSession';
import { toast } from '../../lib/toast';
import { IconButton } from '../ui/IconButton';
import { Menu } from '../ui/Menu';

interface Props {
  /** The mounted `affine-editor-container`, or null before it loads. */
  editor: Element | null;
  /** A linked page's title, to say in place of its link. */
  titleOf: (id: string) => string | undefined;
}

/** Reads the page aloud. Mounted per page, so leaving the page stops it. */
export function ListenPlayer({ editor, titleOf }: Props) {
  const session = useRef<ListenSession | null>(null);
  const speed = useRef(1);
  const [view, setView] = useState<ListenView | null>(null);
  const [skipped, setSkipped] = useState<string[]>([]);

  const stop = () => {
    session.current?.close();
    session.current = null;
    setView(null);
  };
  useEffect(() => () => session.current?.close(), []);

  useEffect(() => onListen(() => {
    const std = (editor?.querySelector('editor-host') as { std?: { store: unknown; selection: { value: SelectionLike[] } } } | null)?.std;
    if (!std) { toast('The page is still loading — try again in a moment'); return; }
    const read = listenText(std.store, std.selection.value, titleOf);
    stop();
    if (!read.blocks.length) { toast('Nothing to read here — Listen speaks English text only'); return; }
    setSkipped(read.skipped);
    setView({ state: 'loading', line: 0, total: 0, speed: speed.current });
    const failed = (message: string) => {
      console.error('Listen:', message);
      stop();
      toast(navigator.onLine ? 'Listen could not start in this browser' : 'Listen needs a connection');
    };
    try {
      session.current = new ListenSession(read.blocks, speed.current, { change: setView, end: stop, fail: failed });
    } catch (e) { failed(String(e)); }
  }), [editor, titleOf]);

  if (!view) return null;
  const { state, line, total } = view;
  return (
    <div
      role="region"
      aria-label="Listen"
      className="absolute bottom-4 left-1/2 z-30 flex w-max max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-1 rounded-lg border border-line bg-canvas px-2 py-1.5 text-sm text-ink shadow-pop"
    >
      {state === 'loading'
        ? <span className="flex items-center gap-2 px-1 text-muted" role="status"><Loader2 size={16} className="animate-spin" /> Loading voice…</span>
        : (
          <>
            <IconButton
              icon={state === 'playing' ? <Pause size={16} /> : <Play size={16} />}
              label={state === 'playing' ? 'Pause' : 'Play'}
              side="top"
              onClick={() => session.current?.toggle()}
            />
            <span className="whitespace-nowrap px-1 text-xs tabular-nums text-muted">{line + 1} of {total}</span>
          </>
        )}
      <Menu
        side="top"
        width={120}
        trigger={<button type="button" aria-label={`Speed, ${view.speed}×`} className="h-7 rounded-md px-2 text-xs tabular-nums text-muted hover:bg-hover hover:text-ink">{view.speed}×</button>}
        items={SPEEDS.map((s) => ({
          label: `${s}×`,
          checked: s === view.speed,
          onSelect: () => { speed.current = s; session.current?.setSpeed(s); },
        }))}
      />
      {skipped.length > 0 && <span className="px-1 text-xs text-muted" role="status">Skipping {skipped.join(' and ')}</span>}
      <IconButton icon={<X size={16} />} label="Stop listening" side="top" onClick={stop} />
    </div>
  );
}
