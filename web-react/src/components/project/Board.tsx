import { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { cn } from '../../lib/cn';
import { buildLinkIndex } from '../../lib/taskTree';
import type { TaskRow, TaskStatus, PropRow } from '../../lib/tasksApi';
import { STATUS_DOT, type BoardGroup } from '../../lib/grouping';
import type { UserRow } from '../../lib/docsApi';
import { rowAction } from '../ui/styles';
import { TaskChip } from './TaskChip';

interface Props {
  tasks: TaskRow[];
  /**
   * The columns, in order, and which task belongs in which. Passed in rather
   * than derived here: the board used to map over the four statuses, so it
   * could only ever be a status board. `groupOf` is the caller's because only
   * it knows what the view is grouped by.
   */
  groups: BoardGroup[];
  groupOf: (task: TaskRow) => string;
  /** Custom properties to show on each card, ordered by the view's settings.
   *  Absent where there is no per-view setting to read — a database embedded
   *  in a page has no toolbar to configure one. */
  cardProps?: PropRow[];
  users?: UserRow[];
  /** `value` is the column's, whatever the board is grouped by — the caller
   *  turns it back into a status, an assignee or a property write. */
  onMove: (id: string, value: string, position: number) => void;
  onOpen: (t: TaskRow) => void;
  /** Absent where a column has nowhere to put a new row — a board drawn over
   *  tasks from several projects has no project to add one to. The control is
   *  then not drawn at all, rather than drawn and inert. */
  onAdd?: (value: string) => void;
  /** Cards picked for a bulk action. Absent turns the checkboxes off — a board
   *  with no bar to act on a selection has nothing to pick rows for. */
  selected?: ReadonlySet<string>;
  onSelect?: (id: string, shift: boolean) => void;
  /** The card j/k has walked to. */
  focusedId?: string | null;
}

/** One dot per column, so the four headers are told apart before they are read.
 *  Re-exported from lib/grouping rather than declared again: this file and that
 *  one held byte-identical copies, which is the drift the old comment here
 *  warned about happening to itself. */
export const DOT = STATUS_DOT as Record<TaskStatus, string>;

/**
 * Kanban. Uses the native HTML drag-and-drop API rather than a drag library —
 * columns are drop targets and a card carries its own id, which is all this
 * needs.
 */
export function Board({ tasks, groups, groupOf, cardProps, users, onMove, onOpen, onAdd, selected, onSelect, focusedId }: Props) {
  const [moving, setMoving] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  // Once per board, not once per card: "what waits on this" is the reverse of
  // an edge each row carries, and asking it per card walks the list per card.
  const links = useMemo(() => buildLinkIndex(tasks), [tasks]);

  // On a phone a column is most of the screen and swipes snap to the next
  // one, like pages — a 280px column left a sliver of the next as the only hint.
  return (
    <div className="mn-board mn-scroll-cue scrollarea flex h-full snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto p-4 md:snap-none">
      {groups.map((group) => {
        // Only the ungrouped board keeps the manual order a drag writes; any
        // other grouping has no position of its own, so the list arrives
        // already sorted by the view and is left as it is.
        const column = tasks.filter((t) => groupOf(t) === group.value);
        return (
          <div
            key={group.value}
            onDragOver={(e) => { e.preventDefault(); setOver(group.value); }}
            onDragLeave={e => {
              if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
              setOver(s => s === group.value ? null : s);
            }}
            onDrop={(e) => {
              e.preventDefault();
              setOver(null); setMoving(null);
              const id = e.dataTransfer.getData('text/task-id');
              if (!id) return;
              const last = column[column.length - 1];
              onMove(id, group.value, (last ? last.position : 0) + 1);
            }}
            className={cn(
              'flex w-[280px] shrink-0 snap-start flex-col rounded-lg bg-surface p-2 transition-colors duration-120 max-md:w-[84vw]',
              moving && over === group.value && 'bg-accent-soft ring-1 ring-inset ring-accent',
            )}
          >
            <header className="flex h-8 items-center justify-between px-1.5">
              {/* Set like a section label, not like a heading: four of these sit
                  side by side all day, and the cards under them are the content. */}
              <span className="flex items-center gap-2 text-xs font-semibold text-ink">
                <span aria-hidden className={cn('h-1.5 w-1.5 rounded-full', group.dot)} />
                {group.label}
                <span className="rounded-full bg-canvas px-1.5 text-3xs font-medium tabular-nums text-faint ring-1 ring-line">
                  {column.length}
                </span>
              </span>
              {onAdd && (
                <button
                  type="button"
                  onClick={() => onAdd(group.value)}
                  className={rowAction}
                  aria-label={`Add to ${group.label}`}
                >
                  <Plus size={14} />
                </button>
              )}
            </header>

            <div className="scrollarea flex-1 space-y-1.5 overflow-y-auto p-0.5">
              {column.map((t) => (
                <div
                  key={t.id}
                  data-task-row={t.id}
                  draggable
                  onDragEnd={() => { setMoving(null); setOver(null); }}
                  onDragStart={(e) => {
                    e.dataTransfer.setData('text/task-id', t.id);
                    e.dataTransfer.effectAllowed = 'move';
                    setMoving(t.id);
                  }}
                  className={cn(
                    'group/card relative rounded-lg transition-opacity duration-150',
                    moving === t.id && 'opacity-40',
                    selected?.has(t.id) && 'ring-2 ring-accent-strong',
                    focusedId === t.id && !selected?.has(t.id) && 'ring-2 ring-accent',
                  )}
                  // A held modifier picks the card instead of opening it — no
                  // checkbox. A board card is a title that starts in its own
                  // top-left corner, so a box there lands on the first letter
                  // of every task; the table, whose rows have a gutter, gets
                  // the checkboxes. Capture, because the chip's own click
                  // handler is further down and would open the task first.
                  onClickCapture={(e) => {
                    if (!onSelect) return;
                    if (!(e.metaKey || e.ctrlKey || e.shiftKey)) return;
                    e.preventDefault();
                    e.stopPropagation();
                    onSelect(t.id, e.shiftKey);
                  }}
                >
                  <TaskChip task={t} onOpen={() => onOpen(t)} cardProps={cardProps} users={users} links={links.get(t.id)} />
                </div>
              ))}
              {moving && over === group.value ? (
                <p className="rounded-lg border border-dashed border-accent p-3 text-center text-xs font-medium text-accent-strong">Move to {group.label}</p>
              ) : !column.length && (
                <p className="px-2 py-6 text-center text-2xs text-faint">Nothing here</p>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
