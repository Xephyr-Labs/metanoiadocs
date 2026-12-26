/* Hallmark · component: editorial bar · genre: modern-minimal
 * theme: project tokens (index.css) · states: default · hover · focus · active
 * (pressed) · disabled (no editor / no selection) · loading (n/a) · error (n/a)
 * · success (n/a — formatting is its own feedback)
 */
import { CONTEXTUAL_ACTIONS, requestContextualAi } from '../../lib/contextualAi';
import { useWorkspace } from '../../store/workspace';
import * as DM from '@radix-ui/react-dropdown-menu';
import { updateBlockType } from '@blocksuite/affine/blocks/note';
import { toggleLink } from '@blocksuite/affine/inlines/link';
import { getTextAttributes, toggleBold, toggleCode, toggleItalic, toggleStrike } from '@blocksuite/affine/inlines/preset';
import { caretTextStyle } from '../../editor/caretTextStyle';
import {
  AArrowDown, AArrowUp, ALargeSmall, AlignHorizontalDistributeCenter, AlignHorizontalJustifyCenter, AlignHorizontalJustifyEnd,
  AlignHorizontalJustifyStart, AlignVerticalDistributeCenter, AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd, AlignVerticalJustifyStart,
  Bold, Check, ChevronDown, Code, Download, FileText, Italic, Link2, List, ListOrdered,
  LayoutDashboard, ListTodo, Timer, Vote, ListTree, Maximize2, Minimize2, MoreHorizontal, PencilRuler, Presentation, StickyNote, Strikethrough,
} from 'lucide-react';
import { DefaultTheme } from '@blocksuite/affine/model';
import { addSticky, insertBoard } from '../../editor/boards';
import { endVote, revealVote, startTimer, startVote, stopTimer, useBoardSession } from '../../editor/boardSession';
import { useAuth } from '../../store/auth';
import { BOARDS, STICKY_COLORS, type StickyColor } from '../../lib/boards';
import * as prefs from '../../lib/docPrefs';
import { useCallback, useEffect, useState } from 'react';
import { applyAlign, selectedCount } from '../../editor/designAlign';
import { exportCanvasPng } from '../../editor/designExport';
import { tableMarkActive, toggleTableLink, toggleTableMark } from '../../editor/tableFormat';
import { selectionSize, setSelectionSize, type TextSize } from '../../editor/textSize';
import { MOD_LABEL } from '../../lib/hotkeys';
import { toast } from '../../lib/toast';
import { MIN_FOR, type AlignMode } from '../../lib/align';
import type { EditorMode } from '../../lib/types';
import { cn } from '../../lib/cn';
import { IconButton } from '../ui/IconButton';
import { Menu } from '../ui/Menu';
import { SegmentedControl } from '../ui/SegmentedControl';

/** BlockSuite's std scope, loosely typed at this boundary like the editor glue. */
type Std = any;

/** The block shapes the style menu can switch between. */
const BLOCK_TYPES: {
  id: string; label: string; flavour: string; props: Record<string, unknown>;
}[] = [
  { id: 'text', label: 'Normal text', flavour: 'affine:paragraph', props: { type: 'text' } },
  { id: 'h1', label: 'Heading 1', flavour: 'affine:paragraph', props: { type: 'h1' } },
  { id: 'h2', label: 'Heading 2', flavour: 'affine:paragraph', props: { type: 'h2' } },
  { id: 'h3', label: 'Heading 3', flavour: 'affine:paragraph', props: { type: 'h3' } },
  { id: 'quote', label: 'Quote', flavour: 'affine:paragraph', props: { type: 'quote' } },
  { id: 'code', label: 'Code block', flavour: 'affine:code', props: {} },
];

/** Body text only — headings have their own scale. */
const SIZES: { id: TextSize | 'normal'; label: string; icon: typeof Bold }[] = [
  { id: 'small', label: 'Small text', icon: AArrowDown },
  { id: 'normal', label: 'Normal size', icon: ALargeSmall },
  { id: 'large', label: 'Large text', icon: AArrowUp },
];

const LISTS = [
  { id: 'bulleted', label: 'Bulleted list', icon: List },
  { id: 'numbered', label: 'Numbered list', icon: ListOrdered },
  { id: 'todo', label: 'To-do list', icon: ListTodo },
] as const;

// The tooltips name the keys the platform uses: BlockSuite binds these to Cmd
// on a Mac and Ctrl elsewhere, so a ⌘ shown on Windows or Linux was a key
// those keyboards do not have.
const SHIFT_LABEL = MOD_LABEL === '⌘' ? '⇧' : 'Shift';
const MARKS = [
  { id: 'bold', label: 'Bold', keys: [MOD_LABEL, 'B'], icon: Bold, cmd: toggleBold },
  { id: 'italic', label: 'Italic', keys: [MOD_LABEL, 'I'], icon: Italic, cmd: toggleItalic },
  { id: 'strike', label: 'Strikethrough', keys: [MOD_LABEL, SHIFT_LABEL, 'S'], icon: Strikethrough, cmd: toggleStrike },
  { id: 'code', label: 'Inline code', keys: [MOD_LABEL, 'E'], icon: Code, cmd: toggleCode },
] as const;

/** Align first, then distribute — the order everyone's muscle memory expects. */
const ALIGNMENTS: { mode: AlignMode; label: string; icon: typeof Bold }[] = [
  { mode: 'left', label: 'Align left', icon: AlignHorizontalJustifyStart },
  { mode: 'center-x', label: 'Align horizontal centres', icon: AlignHorizontalJustifyCenter },
  { mode: 'right', label: 'Align right', icon: AlignHorizontalJustifyEnd },
  { mode: 'top', label: 'Align top', icon: AlignVerticalJustifyStart },
  { mode: 'middle', label: 'Align vertical centres', icon: AlignVerticalJustifyCenter },
  { mode: 'bottom', label: 'Align bottom', icon: AlignVerticalJustifyEnd },
  { mode: 'distribute-x', label: 'Distribute horizontally', icon: AlignHorizontalDistributeCenter },
  { mode: 'distribute-y', label: 'Distribute vertically', icon: AlignVerticalDistributeCenter },
];

const Divider = () => <span className="mx-1 h-4 w-px shrink-0 bg-line" aria-hidden />;

/** A sticky colour's light swatch, as a menu row icon. */
const swatch = (c: StickyColor) => {
  const v = DefaultTheme.NoteBackgroundColorMap[c];
  const fill = typeof v === 'string' ? v : 'light' in v ? v.light : v.normal;
  return function Swatch({ size = 16, className }: { size?: number | string; className?: string }) {
    return <span className={cn('inline-block shrink-0 rounded-[3px] border border-line', className)} style={{ width: size, height: size, background: fill }} aria-hidden />;
  };
};
const SWATCHES = Object.fromEntries(STICKY_COLORS.map((c) => [c, swatch(c)])) as Record<StickyColor, ReturnType<typeof swatch>>;

interface Props {
  /** The mounted `affine-editor-container`, or null before it loads. */
  editor: Element | null;
  mode: EditorMode;
  /** A design has no page view — the toggle drops the Page segment. */
  design?: boolean;
  /** The page/canvas switch, the contents and the width buttons. Left out by
   *  a page shown inside something else (a task's notes), where the page is
   *  always a page and its width is the panel's. */
  onMode?: (m: EditorMode) => void;
  fullWidth?: boolean;
  onFullWidth?: (v: boolean) => void;
  /** The table-of-contents button; EditorArea decides what it does. */
  toc?: { label: string; active: boolean; onClick: () => void };
  /** Voting and the timer on the canvas: only people who can edit the page. */
  sessionControls?: boolean;
}

const TIMERS = [1, 3, 5, 10];

/**
 * Persistent formatting bar. BlockSuite only shows its own toolbar once text is
 * selected, which leaves every formatting control invisible until you already
 * know it exists — this is the always-there entry point. It drives the same
 * command chain the floating toolbar does, so the two never disagree.
 */
export function EditorBar({ editor, mode, design, onMode, fullWidth, onFullWidth, toc, sessionControls }: Props) {
  const ws = useWorkspace();
  const me = useAuth().user?.id ?? '';
  const session = useBoardSession(sessionControls ? editor : null);
  const [selectedText, setSelectedText] = useState('');
  useEffect(() => setSelectedText(''), [editor, ws.currentPage?.id]);
  const [marks, setMarks] = useState<Record<string, boolean>>({});
  const [blockLabel, setBlockLabel] = useState<string | null>(null);
  // The selection's body-text size; null when it is mixed, or nothing sizable
  // (a heading, a code block) is selected.
  const [size, setSize] = useState<TextSize | 'normal' | null>(null);
  // Cells of a table are selected (one cell's text, or a row, column or
  // range): the marks work on them, nothing else on the bar does.
  const [inTable, setInTable] = useState(false);
  // Slides is the same canvas, so both hide the block-formatting half of the bar.
  const edgeless = mode !== 'page';
  // No caret in the document means every command below is a no-op. Say so with
  // the disabled state rather than letting the buttons look live and do nothing.
  const idle = blockLabel === null;

  // How many canvas elements are selected, which is all the align buttons need
  // to know. Polled rather than subscribed: the gfx controller does not exist
  // for a beat after the canvas mounts, and SlidesRail already reads this canvas
  // on a tick. Upgrade to `gfx.selection.slots.updated` if it ever feels laggy.
  const [selected, setSelected] = useState(0);
  const [stickyColor, setStickyColor] = useState<StickyColor>(prefs.stickyColor);
  const pickSticky = (c: StickyColor) => { setStickyColor(c); prefs.setStickyColor(c); addSticky(editor, c); };
  useEffect(() => {
    if (!editor || !edgeless) { setSelected(0); return; }
    const read = () => setSelected(selectedCount(editor));
    read();
    const t = setInterval(read, 400);
    return () => clearInterval(t);
  }, [editor, edgeless]);

  const std = useCallback((): Std | null => {
    const host = editor?.querySelector('editor-host') as { std?: Std } | null;
    return host?.std ?? null;
  }, [editor]);

  // This runs on every caret move, which is every keystroke. A new object for
  // the same marks re-rendered the whole bar each time — its animated
  // Page/Canvas switch included, which re-measured the layout on every key.
  // The old object is kept when nothing changed.
  const same = (next: Record<string, unknown>) => (prev: Record<string, boolean>) => {
    const keys = new Set([...Object.keys(prev), ...Object.keys(next)]);
    for (const k of keys) if (prev[k] !== next[k]) return next as Record<string, boolean>;
    return prev;
  };

  // Mirror the caret's formatting so the pressed states are honest. Reading on
  // selectionchange (rather than polling) keeps this free when nothing moves.
  useEffect(() => {
    if (!editor) return;
    let frame = 0;
    const read = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const selection = document.getSelection();
        const inside = selection?.anchorNode && editor.contains(selection.anchorNode) && selection.focusNode && editor.contains(selection.focusNode);
        if (inside) setSelectedText(selection?.toString().slice(0, 20000) || '');
        else if (selection?.toString().trim()) setSelectedText('');
        const s = std();
        if (!s) return;
        const table = tableMarkActive(s, 'bold') !== null;
        setInTable(table);
        if (table) {
          setMarks(same(Object.fromEntries(MARKS.map((m) => [m.id, !!tableMarkActive(s, m.id)]))));
        } else {
          try {
            // The caret's own line when it can (caretTextStyle.ts): asking
            // the whole page on every keystroke slowed typing in long pages.
            const fast = caretTextStyle(s as never);
            const [, ctx] = fast ? [true, { textAttributes: fast }] : s.command.chain().pipe(getTextAttributes).run();
            setMarks(same({ ...(ctx?.textAttributes ?? {}) }));
          } catch { setMarks(same({})); }
        }
        setSize(selectionSize(s));
        try {
          // `selection.find` takes a selection CLASS, not a string — passing
          // 'text' silently returns undefined, which read as "no caret" and
          // left every control disabled. Match on the plain type instead.
          const blockId = s.selection?.value?.find?.((sel: any) => sel.type === 'text')?.blockId;
          const model = blockId ? s.store?.getBlock?.(blockId)?.model : null;
          if (!model) { setBlockLabel(null); return; }
          const { flavour } = model;
          const type = model.props?.type;
          const hit = flavour === 'affine:code'
            ? 'Code block'
            : flavour === 'affine:list'
              ? LISTS.find((l) => l.id === type)?.label
              : BLOCK_TYPES.find((b) => b.flavour === 'affine:paragraph' && b.props.type === type)?.label;
          setBlockLabel(hit ?? 'Normal text');
        } catch { setBlockLabel(null); }
      });
    };
    document.addEventListener('selectionchange', read);
    // Picking a row or column of a table changes no native selection, so
    // selectionchange alone would leave the bar disabled for it.
    const sub = std()?.selection?.slots?.changed?.subscribe?.(read);
    read();
    return () => {
      sub?.unsubscribe?.();
      document.removeEventListener('selectionchange', read);
      cancelAnimationFrame(frame);
    };
  }, [editor, std]);

  const runMark = (cmd: unknown) => {
    const s = std();
    if (!s) return;
    try { s.command.chain().pipe(cmd).run(); } catch { /* nothing selected */ }
  };

  const toggleMark = (m: (typeof MARKS)[number]) => {
    const s = std();
    if (s && toggleTableMark(s, m.id)) {
      setMarks((prev) => ({ ...prev, [m.id]: !!tableMarkActive(s, m.id) }));
      return;
    }
    runMark(m.cmd);
  };

  // In a table the cells take the link, as they take the marks; elsewhere it
  // is BlockSuite's own command, not a synthesised ⌘K — a dispatched
  // KeyboardEvent never reached its keymap, so the button used to do nothing.
  const link = () => {
    const s = std();
    if (s && toggleTableLink(s)) return;
    runMark(toggleLink);
  };

  const setBlock = (flavour: string, props: Record<string, unknown>) => {
    const s = std();
    if (!s) return;
    try { s.command.chain().pipe(updateBlockType, { flavour, props }).run(); } catch { /* noop */ }
  };

  const applySize = (next: TextSize | 'normal') => {
    const s = std();
    if (s && setSelectionSize(s, next)) setSize(next);
    else toast('Text size applies to body text — not headings or code');
  };

  // Edgeless is a canvas — block formatting has nothing to act on there, so the
  // bar collapses to just the mode switch rather than showing dead controls.
  //
  // The bar is a container (index.css, .mn-editor-bar): as the column narrows
  // — the side panel open on a laptop — the mode switch drops its words, then
  // the lists and the link fold into the ⋯ menu, then the marks do. Nothing
  // is ever clipped off the right edge, which is what used to happen.
  return (
    <div data-formatting={!idle || inTable || !!selectedText.trim()} className="mn-editor-bar flex h-9 shrink-0 items-center gap-0.5 px-3 md:px-4">
      {!edgeless && !!selectedText.trim() && ws.view === 'doc' && ws.currentPage && (
        <DM.Root>
          <DM.Trigger asChild><button type="button" disabled={!selectedText.trim()} className="mn-reveal flex h-7 shrink-0 items-center gap-1 rounded-md bg-accent-soft px-2 text-xs font-medium text-accent-strong hover:bg-selected" aria-label="AI actions for selected text">Ask AI<ChevronDown size={12} /></button></DM.Trigger>
          <DM.Portal><DM.Content sideOffset={5} className="z-50 min-w-40 rounded-lg border border-line bg-panel p-1 shadow-lg">
            {CONTEXTUAL_ACTIONS.map(action => <DM.Item key={action.id} onSelect={() => {
              requestContextualAi({ action: action.id, selection: selectedText, docId: ws.currentPage!.id, title: ws.currentPage!.title });
              ws.setRightPanel('ai');
            }} className="cursor-pointer rounded-md px-2.5 py-1.5 text-sm text-ink outline-none focus:bg-hover">{action.label}</DM.Item>)}
          </DM.Content></DM.Portal>
        </DM.Root>
      )}
      {!edgeless && (
        <>
          <DM.Root>
            <DM.Trigger asChild>
              <button
                type="button"
                disabled={idle}
                className={cn(
                  'flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-sm transition-colors duration-120',
                  'hover:bg-hover active:bg-selected data-[state=open]:bg-hover',
                  idle ? 'text-faint' : 'text-ink',
                  'disabled:pointer-events-none',
                )}
              >
                <span className="max-w-[9ch] truncate md:max-w-none">{blockLabel ?? 'Normal text'}</span>
                <ChevronDown size={14} className="shrink-0 text-faint" />
              </button>
            </DM.Trigger>
            <DM.Portal>
              <DM.Content align="start" sideOffset={4} className="z-50 w-48 rounded-lg border border-line bg-canvas p-1 shadow-pop animate-scale-in">
                {BLOCK_TYPES.map((b) => (
                  <DM.Item
                    key={b.id}
                    onSelect={() => setBlock(b.flavour, b.props)}
                    className="flex cursor-pointer select-none items-center gap-2 rounded px-2 py-[6px] text-sm text-ink outline-none data-[highlighted]:bg-hover"
                  >
                    <span className="flex-1">{b.label}</span>
                    {blockLabel === b.label && <Check size={14} className="text-accent-strong" />}
                  </DM.Item>
                ))}
              </DM.Content>
            </DM.Portal>
          </DM.Root>

          <DM.Root>
            <DM.Trigger asChild>
              <span>
                <IconButton
                  size="sm"
                  icon={<ALargeSmall size={15} />}
                  label="Text size"
                  disabled={idle}
                  active={size === 'small' || size === 'large'}
                />
              </span>
            </DM.Trigger>
            <DM.Portal>
              <DM.Content align="start" sideOffset={4} className="z-50 w-44 rounded-lg border border-line bg-canvas p-1 shadow-pop animate-scale-in">
                {SIZES.map((z) => (
                  <DM.Item
                    key={z.id}
                    onSelect={() => applySize(z.id)}
                    className="flex cursor-pointer select-none items-center gap-2 rounded px-2 py-[6px] text-sm text-ink outline-none data-[highlighted]:bg-hover"
                  >
                    <z.icon size={14} className="shrink-0 text-muted" />
                    <span className="flex-1">{z.label}</span>
                    {size === z.id && <Check size={14} className="text-accent-strong" />}
                  </DM.Item>
                ))}
              </DM.Content>
            </DM.Portal>
          </DM.Root>

          <span className="mn-bar-marks flex items-center gap-0.5">
            <Divider />
            {MARKS.map((m) => (
              <IconButton
                key={m.id}
                size="sm"
                icon={<m.icon size={14} />}
                label={m.label}
                keys={[...m.keys]}
                active={!!marks[m.id]}
                disabled={idle && !inTable}
                onClick={() => toggleMark(m)}
              />
            ))}
          </span>

          <span className="mn-bar-secondary flex items-center gap-0.5">
            <Divider />
            {LISTS.map((l) => (
              <IconButton
                key={l.id}
                size="sm"
                icon={<l.icon size={14} />}
                label={l.label}
                active={blockLabel === l.label}
                disabled={idle}
                onClick={() => setBlock('affine:list', { type: l.id })}
              />
            ))}

            <IconButton
              size="sm"
              icon={<Link2 size={14} />}
              label="Link"
              keys={[MOD_LABEL, 'K']}
              disabled={idle && !inTable}
              onClick={link}
            />
          </span>

          {/* Everything the narrow bar has folded away, in one place. Hidden
              until the container query shows it, so at full width it is not
              a second copy of the buttons beside it. */}
          <span className="mn-bar-more items-center">
            <Divider />
            <Menu
              align="start"
              trigger={<span><IconButton size="sm" icon={<MoreHorizontal size={14} />} label="More formatting" disabled={idle && !inTable} /></span>}
              items={[
                ...MARKS.map((m) => ({ icon: m.icon, label: m.label, checked: !!marks[m.id], keepOpen: true, onSelect: () => toggleMark(m) })),
                ...LISTS.map((l, i) => ({ icon: l.icon, label: l.label, checked: blockLabel === l.label, separatorBefore: i === 0, onSelect: () => setBlock('affine:list', { type: l.id }) })),
                { icon: Link2, label: 'Link', separatorBefore: true, onSelect: link },
              ]}
            />
          </span>
        </>
      )}

      {edgeless && (
        <span className="flex items-center gap-0.5">
          <IconButton size="sm" icon={<StickyNote size={16} />} label="Add a sticky (beside the selected one)" onClick={() => addSticky(editor, stickyColor)} />
          <Menu
            align="start"
            trigger={<span><IconButton size="sm" icon={<ChevronDown size={14} />} label="Sticky colour" /></span>}
            items={STICKY_COLORS.map((c) => ({ icon: SWATCHES[c], label: `${c} sticky`, checked: c === stickyColor, onSelect: () => pickSticky(c) }))}
          />
          <Menu
            align="start"
            width={260}
            trigger={<span><IconButton size="sm" icon={<LayoutDashboard size={16} />} label="Add a board" /></span>}
            items={BOARDS.map((b) => ({
              icon: LayoutDashboard,
              label: `${b.name} — ${b.hint}`,
              onSelect: () => { if (!insertBoard(editor, b)) toast('Switch to Edgeless to add a board'); },
            }))}
          />
          {sessionControls && (
            <>
              <Menu
                align="start"
                width={240}
                trigger={<span><IconButton size="sm" icon={<Vote size={16} />} label="Dot voting" active={!!session.vote} /></span>}
                items={session.vote
                  ? [
                      ...(session.vote.revealed ? [] : [{ icon: Vote, label: 'Reveal results', onSelect: () => revealVote(editor) }]),
                      { icon: Vote, label: 'End voting', onSelect: () => endVote(editor) },
                    ]
                  : [3, 5].map((n) => ({ icon: Vote, label: `Start voting — ${n} dots each`, onSelect: () => startVote(editor, me, n) }))}
              />
              <Menu
                align="start"
                trigger={<span><IconButton size="sm" icon={<Timer size={16} />} label="Timer" active={!!session.timer} /></span>}
                items={[
                  ...TIMERS.map((m) => ({ icon: Timer, label: `${m} minute${m === 1 ? '' : 's'}`, onSelect: () => startTimer(editor, me, m * 60_000) })),
                  ...(session.timer ? [{ icon: Timer, label: 'Stop timer', separatorBefore: true, onSelect: () => stopTimer(editor) }] : []),
                ]}
              />
            </>
          )}
          <Divider />
        </span>
      )}

      {edgeless && (
        <span className="flex items-center gap-0.5">
          {ALIGNMENTS.map(({ mode, label, icon: Icon }, i) => (
            <span key={mode} className="flex items-center">
              {i === 6 && <Divider />}
              <IconButton
                size="sm"
                icon={<Icon size={16} />}
                label={label}
                disabled={selected < MIN_FOR(mode)}
                onClick={() => applyAlign(editor, mode)}
              />
            </span>
          ))}
        </span>
      )}

      {edgeless && (
        <>
          <Divider />
          <IconButton
            size="sm"
            icon={<Download size={16} />}
            label="Export as PNG"
            onClick={async () => {
              if (!(await exportCanvasPng(editor))) toast('Nothing to export from this canvas yet');
            }}
          />
        </>
      )}

      <span className="flex-1" />

      {onMode && <SegmentedControl
        aria-label="Editor mode"
        value={mode}
        onChange={(m) => onMode(m as EditorMode)}
        segments={[
          ...(design ? [] : [{ value: 'page', label: 'Page', icon: <FileText size={14} /> }]),
          { value: 'edgeless', label: 'Edgeless', icon: <PencilRuler size={14} /> },
          { value: 'slides', label: 'Slides', icon: <Presentation size={14} /> },
        ]}
      />}
      {!edgeless && toc && (
        <IconButton
          className="ml-0.5"
          icon={<ListTree size={16} />}
          label={toc.label}
          active={toc.active}
          onClick={toc.onClick}
        />
      )}
      {!edgeless && onFullWidth && (
        <IconButton
          className={cn('ml-0.5')}
          icon={fullWidth ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          label={fullWidth ? 'Narrow width' : 'Full width'}
          onClick={() => onFullWidth(!fullWidth)}
        />
      )}
    </div>
  );
}
