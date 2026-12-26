/* Hallmark · component: editable task grid · genre: modern-minimal
 * theme: project tokens (index.css)
 * pre-emit critique: P5 H5 E4 S5 R5 V4
 * states: row default · row hover · field hover · field focus · overdue due ·
 *         clipped · wrapped · empty · no columns · data mode
 * note: fields reuse the shared `input` look (ui/styles) rather than carrying
 *       their own — one hairline for the whole app beats a truer 8-state grid.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, Trash2 } from 'lucide-react';
import {
  AGGREGATE_LABEL, MIN_COL, aggregatesFor, gridPrefFor, reduceColumn,
  setColumnAggregate, setColumnWidth, type Aggregate,
} from '../../lib/gridPrefs';
import type { UserRow } from '../../lib/docsApi';
import { cn } from '../../lib/cn';
import { isBuiltinProp } from '../../lib/builtinProps';
import type { PropOption, PropRow, PropType, TaskPatch, TaskRow } from '../../lib/tasksApi';
import { Menu } from '../ui/Menu';
import { SegmentedControl } from '../ui/SegmentedControl';
import { PropertyCell } from './props/PropertyCell';
import { PropChips } from './props/PropChips';
import { splitKey } from '../../lib/taskKey';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { isGroupLine, withGroupLines, type BoardGroup, type GroupLine } from '../../lib/grouping';

interface Props {
  tasks: TaskRow[];
  /**
   * Every property this view shows, in display order — the built-in fields
   * (status, assignees, dates, points, sprint…) and the database's own,
   * already merged and filtered by the visibility panel. The table used to
   * hard-code six columns and append the custom ones, which is why Points,
   * Sprint, Type, Milestone and Files could not be edited from a grid at all.
   */
  props: PropRow[];
  users: UserRow[];
  onPatch: (id: string, body: TaskPatch) => void;
  onOpen: (t: TaskRow) => void;
  onDelete: (id: string) => void;
  onSetProp: (taskId: string, propId: string, value: unknown) => void;
  /** Persist a change to a property's own option list. */
  onEditOptions?: (prop: PropRow, options: PropOption[]) => void;
  /** Re-read the rows after a focus area is added or removed — those live on
   *  the task's page, so the task list does not hear about them by itself. */
  onTagsChanged?: () => void;
  /** 'Name' rather than 'Task' for the first column, in a data database. */
  rowLabel?: string;
  /** Let the grid grow to its content instead of scrolling inside a fixed
   *  box — what an embedded database wants, so the page scrolls, not the
   *  block. See the two-scrollbar note in EmbeddedDatabase. */
  auto?: boolean;
  /** Which view's column widths and footers to read. Widths are per person and
   *  live in localStorage; order is shared and lives in the view's own config. */
  viewId?: string;
  /** Write a new column order. The ids are the view's `props` array, which the
   *  server already persists — so a drag here is a saved layout, not a local
   *  one. Absent on a surface with no view behind it (an embedded database). */
  onReorder?: (propIds: string[]) => void;
  /** Rows picked for a bulk action. Absent turns the checkboxes off entirely —
   *  an embedded database has no bar to act on a selection, so offering one
   *  would be a control that leads nowhere. */
  selected?: ReadonlySet<string>;
  onSelect?: (id: string, shift: boolean) => void;
  onToggleAll?: () => void;
  /** The row j/k has walked to. Drawn as a rule down the leading edge rather
   *  than a ring: a ring on a table row breaks across the frozen column, and
   *  the eye is scanning down a list, not around a box. */
  focusedId?: string | null;
  /** Groups to section the rows into, in order, and which a row is in.
   *  Absent is the plain list a table is until somebody groups it. */
  groups?: BoardGroup[];
  groupOf?: (task: TaskRow) => string;
}

/**
 * The reducer under one column, and the menu for changing it.
 *
 * Reads as plain text until the pointer is on it — a row of permanently
 * outlined controls under a grid is a second toolbar, and the total is the
 * thing worth seeing, not the machinery for picking it.
 */
function AggregatePicker({ type, value, result, onPick }: {
  type: PropType;
  value: Aggregate;
  result: string;
  onPick: (a: Aggregate) => void;
}) {
  return (
    <Menu
      align="end"
      trigger={
        <button
          type="button"
          className="flex h-6 w-full items-center gap-1 rounded px-2.5 text-left text-2xs
                     text-faint transition-colors duration-120 hover:bg-hover hover:text-ink"
        >
          {value === 'none' ? (
            <span className="opacity-0 transition-opacity group-focus-within/foot:opacity-100 group-hover/foot:opacity-100">Σ</span>
          ) : (
            <>
              <span className="shrink-0 text-faint">{AGGREGATE_LABEL[value]}</span>
              <span className="truncate text-ink">{result}</span>
            </>
          )}
        </button>
      }
      items={aggregatesFor(type).map((a) => ({
        label: AGGREGATE_LABEL[a],
        onSelect: () => onPick(a),
      }))}
    />
  );
}

/**
 * The drag handle on a column's trailing edge.
 *
 * Pointer events rather than mouse: a trackpad drag and a touch drag are the
 * same gesture to the browser, and setPointerCapture keeps the column being
 * dragged even when the pointer outruns it — which it will, because the header
 * is 28px tall and people drag fast.
 */
function ResizeHandle({ width, onResize, onReset }: {
  width: number;
  onResize: (next: number) => void;
  onReset: () => void;
}) {
  return (
    <span
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize column"
      aria-valuenow={Math.round(width)}
      aria-valuemin={MIN_COL}
      tabIndex={0}
      title="Drag to resize · arrow keys to nudge · double-click or Backspace to reset"
      className="absolute right-0 top-0 z-10 h-full w-[7px] translate-x-[3px] cursor-col-resize
                 touch-none select-none after:absolute after:inset-y-1 after:left-[3px] after:w-px
                 after:bg-transparent hover:after:bg-accent focus-visible:after:bg-accent"
      // Dragging is a pointer gesture; the same column has to be resizable
      // without one. Shift takes bigger steps, the way a nudge does everywhere.
      onKeyDown={(e) => {
        const step = e.shiftKey ? 24 : 8;
        if (e.key === 'ArrowLeft')       { e.preventDefault(); onResize(Math.max(MIN_COL, width - step)); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); onResize(width + step); }
        else if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); onReset(); }
      }}
      onDoubleClick={onReset}
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        const startX = e.clientX;
        const startW = width;
        const el = e.currentTarget;
        el.setPointerCapture(e.pointerId);
        const move = (ev: PointerEvent) => onResize(Math.max(MIN_COL, startW + ev.clientX - startX));
        const up = () => {
          el.releasePointerCapture(e.pointerId);
          el.removeEventListener('pointermove', move);
          el.removeEventListener('pointerup', up);
        };
        el.addEventListener('pointermove', move);
        el.addEventListener('pointerup', up);
      }}
    />
  );
}

// A value cell carries no horizontal padding of its own: every control inside
// one already insets its text by 10px (`field` / `cellField` / a chip's
// trigger), so a cell that padded as well put each column's text at a
// different place — measured against the column head, Assignees sat at +2,
// Sprint at +5, the dates at +8, Points at +10, Status at +11 and Files at
// +25. One inset, owned by the control, is what makes a column line up with
// its own heading and with the column beside it.
// Move only from a focused cell. Inputs, menus and column resize handles
// keep their native arrows. Group labels and the action column are skipped.
function moveCell(e: React.KeyboardEvent<HTMLTableElement>) {
  if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
  const cell = e.target;
  if (!(cell instanceof HTMLTableCellElement) || !cell.hasAttribute('data-grid-cell')) return;
  const row = cell.closest('tr');
  if (!row) return;
  const rows = Array.from(e.currentTarget.querySelectorAll<HTMLTableRowElement>('tbody tr[data-task-row]'));
  const y = rows.indexOf(row);
  const x = cell.cellIndex;
  let next: Element | undefined;
  switch (e.key) {
    case 'ArrowLeft': next = row.cells[x-1]; break;
    case 'ArrowRight': next = row.cells[x+1]; break;
    case 'ArrowUp': next = rows[y-1]?.cells[x]; break;
    case 'ArrowDown': next = rows[y+1]?.cells[x]; break;
    case 'Home': next = row.cells[0]; break;
    case 'End': next = row.cells[row.cells.length-2]; break;
    case 'Enter':
    case 'F2': {
      e.stopPropagation();
      e.preventDefault();
      const field = cell.querySelector<HTMLElement>('input:not([type=checkbox]),textarea,select,[contenteditable=true]') ??
        cell.querySelector<HTMLElement>('button:not([disabled]):not([role=checkbox]),[role=button]');
      field?.focus();
      if (field?.matches('button,[role=button]')) field.click();
      return;
    }
    default: return;
  }
  e.preventDefault();
  e.stopPropagation();
  if (next instanceof HTMLElement && next.hasAttribute('data-grid-cell')) {
    const frozenWidth = row.cells[0].getBoundingClientRect().width;
    e.currentTarget.style.setProperty('--frozen-width', frozenWidth + 'px');
    next.focus({ preventScroll: true });
    next.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
}

const cell = 'py-1.5';
// whitespace-nowrap: a two-word column name breaking onto a second line
// ("Files & / media") made the header row taller than any data row.
const head = 'px-2.5 py-1.5 whitespace-nowrap font-semibold';

// The header rides the vertical scroll and the title column rides the
// horizontal one. Both paint an opaque ground: a transparent sticky cell shows
// the rows sliding underneath it, which reads as a rendering fault.
const sticky = 'sticky top-0 bg-canvas after:absolute after:inset-x-0 after:bottom-0 after:h-px after:bg-line';
const frozen = 'sticky left-0';

/** How much room a column needs before its control starts lying about itself.
 *  A select in an auto-width table reports almost no intrinsic width, so
 *  without a floor it collapses to its chevron. */
const MIN_WIDTH: Record<PropType, number> = {
  text: 160,
  number: 90,
  select: 150,
  multi_select: 170,
  date: 116,
  checkbox: 84,
  person: 150,
  url: 160,
  email: 170,
  phone: 130,
  file: 120,
  relation: 96,
  formula: 140,
  rollup: 110,
};

const STORE_KEY = 'mn-table-wrap';

/** Reading it can throw in a locked-down browser, and no stored answer is not
 *  an error. Clip is the default: it is the density the grid was drawn for. */
function storedWrap(): boolean {
  try {
    return localStorage.getItem(STORE_KEY) === 'wrap';
  } catch {
    return false;
  }
}

/**
 * The task title.
 *
 * A textarea rather than an input, because an input is a single line by
 * definition — a long title in one could only ever be scrolled, which is the
 * complaint this answers. It grows to its content when wrapping is on and
 * stays exactly one line, scrolling sideways, when it is off.
 *
 * Height is set from scrollHeight in a layout effect: `field-sizing: content`
 * would do this in CSS but is not in Safari or Firefox yet, and a row that
 * measures itself after paint visibly jumps.
 */
function TitleCell({ value, wrap, onCommit, onOpen }: {
  value: string;
  wrap: boolean;
  onCommit: (v: string) => void;
  onOpen: () => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  // The row's way in. The title is a text field, so a click has to put the
  // caret in it — which left double-click as the only way to open a row, and
  // nothing on screen said so. Every other view opens on a single click; this
  // is the grid's equivalent, and the double-click still works for anyone who
  // learned it.
  const open = (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`Open ${value || 'this row'}`}
      className={cn(
        'absolute right-0 top-1/2 flex h-6 -translate-y-1/2 items-center gap-1 rounded px-1.5',
        'bg-canvas text-2xs font-medium text-muted opacity-0 shadow-subtle ring-1 ring-line',
        'transition-opacity hover:text-ink focus-visible:opacity-100 group-hover:opacity-100',
      )}
    >
      <Maximize2 size={12} /> Open
    </button>
  );

  const fit = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    if (!wrap) {
      el.style.height = '';
      return;
    }
    // Collapse first, or the box can only ever grow.
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [wrap]);

  useLayoutEffect(fit, [fit, value]);

  return (
    <span className="relative block pr-2.5">
    <textarea
      ref={ref}
      key={value}
      rows={1}
      spellCheck={false}
      defaultValue={value}
      onInput={fit}
      onBlur={(e) => e.target.value !== value && onCommit(e.target.value)}
      onDoubleClick={onOpen}
      onKeyDown={(e) => {
        // Enter commits rather than inserting a newline — a task title is one
        // line of text, and the row below is where the eye goes next.
        if (e.key === 'Enter' || e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          if (e.key === 'Escape') e.currentTarget.value = value;
          const cell = e.currentTarget.closest<HTMLElement>('[data-grid-cell]');
          if (cell) cell.focus(); else e.currentTarget.blur();
        }
      }}
      className={cn(
        input,
        'block resize-none overflow-hidden py-1 leading-5',
        // Not overflow-x-auto when clipping: a textarea with a horizontal
        // scrollbar spends 15 of its 28 pixels drawing the bar, which left a
        // grey strip where the title should be. Hidden cuts the line the way
        // a spreadsheet does, and the caret still scrolls it while editing.
        wrap ? 'whitespace-pre-wrap break-words' : 'h-7 whitespace-nowrap',
      )}
    />
    {open}
    </span>
  );
}

const input =
  'w-full rounded border border-transparent bg-transparent px-2.5 py-0.5 text-sm text-ink outline-none hover:border-line focus:border-accent focus:bg-canvas';

/**
 * The box that picks a row.
 *
 * A real checkbox, not a styled div: it is announced, it is reachable by Tab,
 * and Space works on it without a line of code. `onPick` carries the shift key
 * because a range is what a shift-click means everywhere else.
 *
 * Hidden until the row is hovered or something is already picked — a column of
 * empty boxes down the left of every table is a permanent invitation to a
 * gesture almost nobody is making.
 */
function RowCheck({ checked, label, always, className, onPick }: {
  checked: boolean;
  label: string;
  always?: boolean;
  className?: string;
  onPick: (shift: boolean) => void;
}) {
  return (
    <input
      type="checkbox"
      checked={checked}
      aria-label={label}
      onChange={() => { /* onClick owns it: only the click knows about shift. */ }}
      onClick={(e) => { e.stopPropagation(); onPick(e.shiftKey); }}
      className={cn(
        'h-3.5 w-3.5 shrink-0 cursor-pointer accent-accent-strong transition-opacity',
        'focus-visible:opacity-100 group-hover:opacity-100',
        checked || always ? 'opacity-100' : 'opacity-0',
        className,
      )}
    />
  );
}

/** Dense editable grid. Every field writes straight through on change. */
export function TaskTable({
  tasks, props, users, onPatch, onOpen, onDelete, onSetProp, onEditOptions, onTagsChanged,
  viewId, onReorder, selected, onSelect, onToggleAll, focusedId,
  rowLabel = 'Task', auto, groups, groupOf,
}: Props) {
  const lines = useMemo(
    () => (groups && groupOf ? withGroupLines(tasks, groups, groupOf) : tasks),
    [tasks, groups, groupOf],
  );
  const picking = !!onSelect;
  const allPicked = picking && tasks.length > 0 && tasks.every((t) => selected?.has(t.id));
  const [wrap, setWrap] = useState(storedWrap);
  const phone = useMediaQuery('(max-width: 767px)');

  const pick = (next: boolean) => {
    setWrap(next);
    try {
      localStorage.setItem(STORE_KEY, next ? 'wrap' : 'clip');
    } catch {
      /* private mode, quota — the choice still holds for this session */
    }
  };

  // Both modes size columns to their content and let the grid scroll
  // sideways, the way a spreadsheet does. `table-fixed` was tried first and
  // is wrong here: it splits the leftover width evenly, which is what cut
  // "Ravi Menon" to "Ravi Me" and a status to "In p". Each column carries its
  // own minimum instead — see MIN_WIDTH.
  //
  // Clip keeps every cell on one line and hides the overflow; wrap lets the
  // row grow as tall as its tallest cell. `[&_.flex-wrap]:flex-nowrap` is what
  // holds a multi-select's chips on that one line — white-space does not
  // reach flex children.
  // Labels carried by more than one property in this view — see the header.
  const twice = new Set(
    props
      .map((p) => p.label.toLowerCase())
      .filter((label, i, all) => all.indexOf(label) !== i),
  );

  const text = wrap
    ? 'whitespace-normal break-words align-top'
    : 'max-w-0 truncate align-middle [&_.flex-wrap]:flex-nowrap [&_.flex-wrap]:overflow-hidden';

  // Per-person layout, read once per view and kept in state so a drag repaints
  // without going back to localStorage on every pointermove.
  const prefKey = viewId ?? 'default';
  const [widths, setWidths] = useState<Record<string, number>>({});
  const [aggs, setAggs] = useState<Record<string, Aggregate>>({});
  useEffect(() => {
    const pref = gridPrefFor(prefKey);
    setWidths(pref.widths ?? {});
    setAggs(pref.aggregates ?? {});
  }, [prefKey]);

  const resize = (propId: string, next: number) => {
    setWidths((w) => ({ ...w, [propId]: next }));
    setColumnWidth(prefKey, propId, next);
  };
  const resetWidth = (propId: string) => {
    setWidths((w) => { const n = { ...w }; delete n[propId]; return n; });
    setColumnWidth(prefKey, propId, null);
  };
  const setAgg = (propId: string, agg: Aggregate) => {
    setAggs((a) => { const n = { ...a }; if (agg === 'none') delete n[propId]; else n[propId] = agg; return n; });
    setColumnAggregate(prefKey, propId, agg);
  };

  // Drag-to-reorder. The id being dragged lives in state so the header it is
  // over can show where it would land; the drop writes the view's props array.
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const drop = (targetId: string) => {
    if (!onReorder || !dragId || dragId === targetId) return;
    const ids = props.map((p) => p.id);
    const from = ids.indexOf(dragId);
    const to = ids.indexOf(targetId);
    if (from < 0 || to < 0) return;
    ids.splice(to, 0, ...ids.splice(from, 1));
    onReorder(ids);
    setDragId(null);
    setOverId(null);
  };

  // Values down each column, for the reducers under them.
    const columnValues = useMemo(
    () => new Map(props.map((p) => [p.id, tasks.map((t) => (t.props ?? {})[p.id])])),
    [props, tasks],
  );

  if (phone) {
    return (
      <PhoneRows
        tasks={tasks}
        lines={lines}
        props={props}
        users={users}
        auto={auto}
        selected={picking ? selected : undefined}
        allPicked={allPicked}
        onSelect={onSelect}
        onToggleAll={onToggleAll}
        onOpen={onOpen}
        focusedId={focusedId}
      />
    );
  }

  return (
    <div className={cn('scrollarea flex flex-col', auto ? 'min-w-0' : 'h-full overflow-hidden')}>
      {/* The full screen's toolbar. A table on a page is a block among
          paragraphs and keeps the reader's own choice without the control —
          another row of chrome above every inline database was what made it
          read as a widget dropped into the page rather than part of it. */}
      {!auto && (
        <div className="flex items-center justify-end gap-2 px-4 pt-3">
          <SegmentedControl
            aria-label="Long text"
            value={wrap ? 'wrap' : 'clip'}
            onChange={(v) => pick(v === 'wrap')}
            segments={[{ value: 'clip', label: 'Clip' }, { value: 'wrap', label: 'Wrap' }]}
          />
        </div>
      )}

      {/* Embedded, the grid scrolls sideways only, and says so for both axes:
          `overflow-x: auto` alone quietly makes the box a vertical scroller
          too, which is the second scrollbar people saw on a page and the
          reason the column names never stuck while the page scrolled. Flush,
          no padding: the first column lines up with the text above it. */}
      <div className={cn('mn-scroll-cue-end scrollarea', auto ? 'overflow-x-auto overflow-y-hidden pb-1' : 'flex-1 overflow-auto p-4')}>
      <table
        onKeyDown={moveCell}
        className={cn('mn-task-grid border-collapse text-sm', auto ? 'w-auto' : 'w-full')}
        // At least the text column wide, wider only when the columns need it —
        // set by the embedding block, which knows how wide the text is.
        style={auto ? { minWidth: 'var(--mn-db-text, 100%)' } : undefined}
      >
        <thead>
          {/* sticky: the column names are the only thing telling you what a
              value means, and they used to scroll away at row twenty. */}
          <tr className="text-left text-2xs text-muted">
            <th
              className={cn(head, sticky, frozen, 'w-[38%] min-w-[240px] z-30')}
              style={{ width: widths.__title, minWidth: widths.__title ? 0 : undefined }}
            >
              <span className="relative flex items-center gap-1.5">
                {picking && (
                  <RowCheck
                    checked={allPicked}
                    label={allPicked ? 'Clear the selection' : 'Select every row'}
                    // The header box is always visible once picking is on:
                    // it is the only thing that says the column is there.
                    always
                    onPick={() => onToggleAll?.()}
                  />
                )}
                {rowLabel}
                <ResizeHandle
                  width={widths.__title ?? 320}
                  onResize={(n) => resize('__title', n)}
                  onReset={() => resetWidth('__title')}
                />
              </span>
            </th>
            {props.map((p) => (
              <th
                key={p.id}
                className={cn(head, sticky, 'z-20', overId === p.id && 'bg-accent-soft')}
                style={{
                  width: widths[p.id],
                  minWidth: widths[p.id] ? 0 : (MIN_WIDTH[p.type] ?? 140),
                }}
                draggable={!!onReorder}
                onDragStart={() => setDragId(p.id)}
                onDragOver={(e) => { if (dragId) { e.preventDefault(); setOverId(p.id); } }}
                onDragLeave={() => setOverId((c) => (c === p.id ? null : c))}
                onDrop={(e) => { e.preventDefault(); drop(p.id); }}
                onDragEnd={() => { setDragId(null); setOverId(null); }}
              >
                <span className={cn('relative flex items-center', onReorder && 'cursor-grab active:cursor-grabbing')}>
                  <span className="truncate">{p.label}</span>
                  {/* A database may define its own "Status" beside the built-in
                      one — two real properties holding two values. Two identical
                      column heads is a coin flip, so say which is which, and only
                      where the clash is real. */}
                  {twice.has(p.label.toLowerCase()) && (
                    <span className="ml-1 shrink-0 font-normal text-faint">{isBuiltinProp(p.id) ? 'built-in' : 'yours'}</span>
                  )}
                  <ResizeHandle
                    width={widths[p.id] ?? MIN_WIDTH[p.type] ?? 140}
                    onResize={(n) => resize(p.id, n)}
                    onReset={() => resetWidth(p.id)}
                  />
                </span>
              </th>
            ))}
            <th className={cn(cell, sticky, 'w-10 z-20')} />
          </tr>
        </thead>
        <tbody>
          {lines.map((t) => isGroupLine(t) ? (
            // A section heading across the whole row. The label holds still
            // under a sideways scroll, the way the frozen title column does.
            <tr key={`group:${t.group.value}`} className="border-b border-line bg-surface">
              <td colSpan={props.length + 2} className="h-8 p-0">
                <span className="sticky left-0 flex items-center gap-2 px-2.5 text-3xs font-semibold uppercase tracking-[0.08em] text-muted">
                  <span aria-hidden className={cn('h-1.5 w-1.5 shrink-0 rounded-full', t.group.dot)} />
                  <span className="truncate">{t.group.label}</span>
                  <span className="rounded-full bg-canvas px-1.5 text-3xs font-medium tabular-nums text-faint ring-1 ring-line">{t.count}</span>
                </span>
              </td>
            </tr>
          ) : (
            <tr
              key={t.id}
              data-task-row={t.id}
              className={cn(
                'group border-b border-line last:border-0 hover:bg-hover',
                selected?.has(t.id) && 'bg-accent-soft hover:bg-accent-soft',
                focusedId === t.id && 'outline outline-2 -outline-offset-2 outline-accent',
              )}
            >
              <td data-grid-cell="" tabIndex={t.id === tasks[0]?.id ? 0 : -1} className={cn(
                cell, frozen,
                // The frozen cell paints its own ground, so a selected row has
                // to repaint it here too or the title column alone stays white
                // while the rest of the row is tinted.
                selected?.has(t.id) ? 'bg-accent-soft' : 'bg-canvas group-hover:bg-hover',
                wrap ? 'align-top' : 'align-middle',
              )}>
                <span className="flex items-start gap-1.5">
                  {picking && (
                    <RowCheck
                      checked={!!selected?.has(t.id)}
                      label={`Select ${t.title || 'this row'}`}
                      always={!!selected?.size}
                      className="mt-1"
                      onPick={(shift) => onSelect?.(t.id, shift)}
                    />
                  )}
                  <span className="min-w-0 flex-1">
                    <TitleCell
                      value={t.title}
                      wrap={wrap}
                      onCommit={(v) => onPatch(t.id, { title: v })}
                      onOpen={() => onOpen(t)}
                    />
                  </span>
                </span>
              </td>
              {props.map((p) => (
                <td data-grid-cell="" tabIndex={-1} key={p.id} className={cn(cell, text)}>
                  <PropertyCell
                    prop={p}
                    task={t}
                    users={users}
                    onPatch={onPatch}
                    onSetProp={onSetProp}
                    onEditOptions={onEditOptions}
                    onTagsChanged={onTagsChanged}
                    onOpenRow={() => onOpen(t)}
                  />
                </td>
              ))}
              <td className={cn(cell, 'px-2', wrap ? 'align-top' : 'align-middle')}>
                <button
                  type="button"
                  onClick={() => onDelete(t.id)}
                  className="flex h-6 w-6 items-center justify-center rounded text-faint opacity-0 transition-opacity hover:bg-hover hover:text-danger-strong focus-visible:opacity-100 group-hover:opacity-100"
                  aria-label="Delete task"
                >
                  <Trash2 size={14} />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          {/* Always rendered, even with nothing summarised: the control for
              choosing a reducer lives in this row, so gating the row on having
              one already was a door locked from the inside. Empty columns show
              a Σ on hover and nothing at rest. */}
          {/* Pinned to the bottom edge for the same reason the head is pinned
                to the top: a total you have to scroll to find is a total you
                stop reading. */}
            <tr className="group/foot text-2xs text-muted">
              <td className={cn(cell, frozen, 'sticky bottom-0 bg-canvas before:absolute before:inset-x-0 before:top-0 before:h-px before:bg-line', 'z-20 px-2.5 font-medium')}>
                {tasks.length} {tasks.length === 1 ? 'row' : 'rows'}
              </td>
              {props.map((p) => (
                <td key={p.id} className={cn(cell, 'sticky bottom-0 bg-canvas before:absolute before:inset-x-0 before:top-0 before:h-px before:bg-line', 'px-0 tabular-nums')}>
                  <AggregatePicker
                    type={p.type}
                    value={aggs[p.id] ?? 'none'}
                    result={aggs[p.id] ? reduceColumn(columnValues.get(p.id) ?? [], aggs[p.id]) : ''}
                    onPick={(a) => setAgg(p.id, a)}
                  />
                </td>
              ))}
              <td className={cn(cell, 'sticky bottom-0 bg-canvas before:absolute before:inset-x-0 before:top-0 before:h-px before:bg-line')} />
            </tr>
        </tfoot>
      </table>
      {!tasks.length && <p className="py-10 text-center text-sm text-faint">No rows yet.</p>}
      {/* Hiding every column leaves a list of titles, which is a legitimate
          thing to want — but it looks identical to a grid that failed to
          load, so it says which it is. */}
      {!props.length && !!tasks.length && (
        <p className="px-2 py-3 text-2xs text-faint">Every property is hidden in this view.</p>
      )}
      </div>
    </div>
  );
}

/**
 * The table on a phone.
 *
 * A grid of 28px fields scrolled sideways is a spreadsheet seen through a
 * letterbox: the title is cut to a word, the row's controls are smaller than a
 * fingertip, and growing them only pushes them into the next cell. So a phone
 * gets one card-like row per task instead. The whole title wraps on its own
 * line, the view's shown properties sit under it as the read-only chips every
 * other card uses, and the row opens the task, where each field has room to
 * be edited. What stays is the reason the table has checkboxes at all: picking
 * rows for the bulk bar, through a full 44px box at the row's leading edge.
 */
function PhoneRows({ tasks, lines, props, users, auto, selected, allPicked, onSelect, onToggleAll, onOpen, focusedId }: {
  tasks: TaskRow[];
  /** The rows with any group headings among them — see withGroupLines. */
  lines: (TaskRow | GroupLine)[];
  props: PropRow[];
  users: UserRow[];
  auto?: boolean;
  selected?: ReadonlySet<string>;
  allPicked: boolean;
  onSelect?: (id: string, shift: boolean) => void;
  onToggleAll?: () => void;
  onOpen: (t: TaskRow) => void;
  focusedId?: string | null;
}) {
  const picking = !!onSelect;
  const count = selected?.size ?? 0;
  // The input stays a real checkbox for the reasons RowCheck gives; the label
  // around it is what the finger hits, and a click on a label is a click on
  // its input.
  const box = 'flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center';
  const check = 'h-[18px] w-[18px] cursor-pointer accent-accent-strong';

  return (
    <div className={cn('flex flex-col', auto ? 'min-w-0' : 'h-full overflow-hidden')}>
      <div className={cn('flex h-11 shrink-0 items-center border-b border-line text-2xs text-muted', picking ? 'pl-1' : 'pl-4')}>
        {picking && tasks.length > 0 && (
          <label className={box}>
            <input
              type="checkbox"
              className={check}
              checked={allPicked}
              aria-label={allPicked ? 'Clear the selection' : 'Select every row'}
              onChange={() => onToggleAll?.()}
            />
          </label>
        )}
        <span className="font-medium">
          {count ? `${count} of ${tasks.length} selected` : `${tasks.length} ${tasks.length === 1 ? 'row' : 'rows'}`}
        </span>
      </div>
      {/* With rows picked, the bulk bar floats over the bottom of the list;
          the extra room lets the last rows scroll up clear of it. */}
      <ul className={cn(!auto && 'scrollarea flex-1 overflow-y-auto', !auto && (count ? 'pb-28' : 'pb-6'))}>
        {lines.map((t) => {
          if (isGroupLine(t)) {
            return (
              <li key={`group:${t.group.value}`} className="flex h-9 items-center gap-2 border-b border-line bg-surface px-4 text-3xs font-semibold uppercase tracking-[0.08em] text-muted">
                <span aria-hidden className={cn('h-1.5 w-1.5 shrink-0 rounded-full', t.group.dot)} />
                <span className="truncate">{t.group.label}</span>
                <span className="tabular-nums text-faint">{t.count}</span>
              </li>
            );
          }
          const picked = !!selected?.has(t.id);
          const { key, text } = splitKey(t.title);
          return (
            <li
              key={t.id}
              data-task-row={t.id}
              className={cn(
                'flex items-start border-b border-line',
                picked && 'bg-selected',
                focusedId === t.id && 'outline outline-2 -outline-offset-2 outline-accent',
              )}
            >
              {picking && (
                <label className={cn(box, 'ml-1 mt-px')}>
                  <input
                    type="checkbox"
                    className={check}
                    checked={picked}
                    aria-label={`Select ${t.title || 'this row'}`}
                    onChange={() => { /* onClick owns it: only the click knows about shift. */ }}
                    onClick={(e) => onSelect?.(t.id, e.shiftKey)}
                  />
                </label>
              )}
              <button
                type="button"
                onClick={() => onOpen(t)}
                className={cn(
                  'flex min-h-11 min-w-0 flex-1 flex-col items-start gap-1.5 py-3 pr-4 text-left active:bg-hover',
                  !picking && 'pl-4',
                )}
              >
                <span className="w-full break-words text-sm leading-5">
                  {key && <span className="mr-1.5 font-mono text-2xs font-semibold tracking-tight text-muted">{key}</span>}
                  <span className="font-medium text-ink">
                    {text || 'Untitled'}
                  </span>
                </span>
                <PropChips task={t} props={props} users={users} />
              </button>
            </li>
          );
        })}
      </ul>
      {!tasks.length && <p className="py-10 text-center text-sm text-faint">No rows yet.</p>}
    </div>
  );
}
