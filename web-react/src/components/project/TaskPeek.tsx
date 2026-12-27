/* Hallmark · component: row detail panel · genre: modern-minimal
 * theme: project tokens (index.css)
 * pre-emit critique: P5 H5 E4 S5 R5 V4
 * states: opening · loaded · data mode · no page yet · dependency added ·
 *         dependency removed · backlinked · empty property · deleting
 */
import { ArrowRight, BookOpenCheck, CalendarClock, ChevronDown, ExternalLink, Link2, MoreHorizontal, Plus, Settings2, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { calendarDate, fullTime, relativeTime } from '../../lib/time';
import type { UserRow } from '../../lib/docsApi';
import { cn } from '../../lib/cn';
import { STATUS_DOT } from '../../lib/grouping';
import { useAuth } from '../../store/auth';
import { useWorkspace } from '../../store/workspace';
import { builtinProps, isAuditProp, visibleProps } from '../../lib/builtinProps';
import {
  isClosed,
  tasksApi, STATUS_LABEL,
  type ProjectMode, type PropOption, type PropRow, type RelatedRow, type SprintRow, type TaskDetail, type TaskPatch, type TaskRow, type BuiltinOverride, type DueChange,
} from '../../lib/tasksApi';
import { LazyEditor } from '../../editor/LazyEditor';
import { focusDocEnd } from '../../editor/blockGaps';
import { EditorBar } from '../editor/EditorBar';
import { IconButton } from '../ui/IconButton';
import { Menu } from '../ui/Menu';
import { useDocLinking } from '../../hooks/useDocLinking';
import { useMoveToFolder } from '../../hooks/useMoveToFolder';
import { SearchSelect } from '../ui/SearchSelect';
import { useKinds } from './kinds';
import { KindIcon } from './TaskChip';
import { PropertyCell } from './props/PropertyCell';
import { TaskAgents } from './TaskAgents';
import { TaskDriveFiles } from './TaskDriveFiles';
import { TaskGitHub } from './TaskGitHub';
import { TaskComments } from './TaskComments';
import { CommentsTab } from '../panel/CommentsTab';
import { onCommentRequest, useOpenCommentCount } from '../../editor/comments';
import { canDecideSuggestions } from '../../lib/reviewMode';
import { useSuggestions } from '../../editor/suggest/rail';
import { SuggestionBar } from '../suggest/SuggestionBar';
import { SuggestionLayer } from '../suggest/SuggestionRail';

interface Props {
  task: TaskRow | null;
  tasks: TaskRow[];
  /** A data database's rows carry no status, assignee, dates or dependencies. */
  mode: ProjectMode;
  props: PropRow[];
  sprints: SprintRow[];
  users: UserRow[];
  /** The project's own colours for the four statuses, so the chip here is the
   *  colour the board and the table paint. */
  statusColors?: Record<string, string>;
  /** The project's labels for, and hiding of, built-in properties. */
  builtinOverrides?: Record<string, BuiltinOverride>;
  onExplain?: (id: string) => void;
  onClose: () => void;
  onPatch: (id: string, body: TaskPatch) => void;
  onSetProp: (taskId: string, propId: string, value: unknown) => void;
  onDelete: (id: string) => void;
  onAddDep: (id: string, dependsOn: string) => void;
  onRemoveDep: (id: string, dependsOn: string) => void;
  /** Opens the type editor from beside the Type field, the way Notion does. */
  onManageKinds: () => void;
  /** Opens the property editor, for adding one without leaving the task. */
  onManageProps: () => void;
  /** Persist a new/renamed/recoloured option made from a select's own menu. */
  onEditOptions?: (prop: PropRow, options: PropOption[]) => void;
  /** Re-read the row after its page tags change — focus areas live on the page,
   *  so the task list does not hear about them by itself. */
  onTagsChanged?: () => void;
}

/**
 * One property: its name on a fixed rail, its value beside it.
 *
 * The panel used to run two layouts at once — the built-in fields as labels
 * stacked above 32px boxes in a two-column grid, the database's own as a left
 * rail — so the same panel had two value columns at two different x positions,
 * and half of every section was blank while the panel scrolled for 1600px. One
 * row per property, name left, value right, is both the shorter shape and the
 * only one that lines up.
 */
function Row({ name, note, action, children }: {
  name: string;
  /** "built-in" / "yours", where two properties share a label. */
  note?: string;
  /** A control that belongs beside the value, not inside it (the Type gear). */
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="group/row grid grid-cols-[148px_minmax(0,1fr)] items-start gap-2">
      <span className="flex min-h-7 items-center py-0.5 text-xs text-muted">
        <span className="truncate" title={name}>{name}</span>
        {note && <span className="ml-1 shrink-0 text-faint">{note}</span>}
      </span>
      {action ? (
        <div className="flex min-w-0 items-center gap-1">
          <div className="min-w-0 flex-1">{children}</div>
          {action}
        </div>
      ) : (
        <div className="min-w-0">{children}</div>
      )}
    </div>
  );
}

/**
 * A row's page: properties on top, its BlockSuite document underneath. Replaces
 * the old centered TaskDialog — a row is no longer a record you edit and close,
 * it's a page you can write in, reachable at /d/<id> like any other document.
 *
 * The fields are not written out here. They come from `builtinProps()` and the
 * database's own list, both rendered through `PropertyCell` — the same call the
 * table makes for the same task. Hand-coding eleven fields here is what let the
 * peek and the grid drift apart: a date read `09/14/2026` in one and `Sep 14`
 * in the other, a status was a native select here and a coloured chip there.
 */
/**
 * One neighbouring row, as a link rather than a control.
 *
 * Carries its status dot so a list of blocked rows says at a glance whether
 * anything is actually moving, and strikes the done ones out the same way
 * every other list in the app does.
 */
function EdgeLink({ task, onOpen }: { task: TaskRow; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full items-center gap-2 rounded-md border border-line px-2 py-1 text-left text-sm transition-colors duration-120 hover:bg-hover focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
    >
      <KindIcon kind={task.kind} />
      <span className={cn('min-w-0 flex-1 truncate', isClosed(task.status) ? 'text-muted line-through' : 'text-ink')}>
        {task.title || 'Untitled'}
      </span>
      <span title={STATUS_LABEL[task.status]} className={cn('h-1.5 w-1.5 shrink-0 rounded-full', STATUS_DOT[task.status] ?? 'bg-line-strong')} />
    </button>
  );
}

/** Grow the title box to its text, so a long title wraps instead of scrolling. */
function fitTitle(el: HTMLTextAreaElement | null) {
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight}px`;
}

export function TaskPeek({
  task, mode, tasks, props, sprints, users, statusColors, builtinOverrides, onClose, onPatch, onSetProp, onDelete, onAddDep, onRemoveDep,
  onExplain, onManageKinds, onManageProps, onEditOptions, onTagsChanged,
}: Props) {
  const ws = useWorkspace();
  const auth = useAuth();
  const kinds = useKinds();
  const [depPick, setDepPick] = useState('');
  // Refit the title when its width changes too — a phone turned upright, the
  // panel resized — or the extra lines are cut off below the box.
  const titleRef = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => {
    const el = titleRef.current;
    if (!el) return;
    let width = el.clientWidth;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      fitTitle(el);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [task?.title]);
  const [docId, setDocId] = useState<string | null>(task?.doc_id ?? null);
  const [detail, setDetail] = useState<TaskDetail | null>(null);
  // The notes editor, once mounted: the formatting bar above it drives it.
  const [notesEl, setNotesEl] = useState<Element | null>(null);
  // The page's pending suggestions, reviewed here as on the page itself.
  const sugg = useSuggestions(notesEl);
  // Comments on a passage of the page. The side panel that takes them on a
  // page of its own isn't shown beside a board, so the peek holds them itself.
  const [pageComments, setPageComments] = useState(false);
  const pageCommentsRef = useRef<HTMLElement>(null);
  const openThreads = useOpenCommentCount();
  useEffect(() => {
    setPageComments(false);
    if (!docId) return;
    return onCommentRequest((id) => {
      if (id !== docId) return;
      setPageComments(true);
      requestAnimationFrame(() => pageCommentsRef.current?.scrollIntoView({ block: 'start' }));
    });
  }, [docId]);
  // A task's page is a page like any other, so it can be filed in a folder
  // straight from here rather than being hunted down in the sidebar first.
  const moveTo = useMoveToFolder(docId);
  // Due date history: out of the way under ⋯, loaded when asked for.
  const [dueHistory, setDueHistory] = useState<DueChange[] | null | 'loading'>(null);
  const [dueHistoryOpen, setDueHistoryOpen] = useState(false);
  useEffect(() => { setDueHistoryOpen(false); }, [task?.id]);
  // Reloaded when the due date changes while it is open; a reply for a task
  // the panel has since moved off is dropped.
  useEffect(() => {
    if (!dueHistoryOpen || !task) { setDueHistory(null); return; }
    let live = true;
    setDueHistory((h) => (Array.isArray(h) ? h : 'loading'));
    tasksApi.dueHistory(task.id).then((h) => { if (live) setDueHistory(h); }).catch(() => { if (live) setDueHistory([]); });
    return () => { live = false; };
  }, [dueHistoryOpen, task?.id, task?.due_at]); // eslint-disable-line react-hooks/exhaustive-deps
  const showDueHistory = () => setDueHistoryOpen(true);
  // Without these the notes editor installs no link extensions at all, so
  // every page reference in a task's notes rendered as "Deleted page" and
  // clicked through to nothing. See useDocLinking.
  const { pages: linkTargets, createPage: createLinkedPage } = useDocLinking();

  // Every field the panel draws, built-in and database-defined alike. The four
  // audit columns are left out for the same reason the table leaves them out
  // of its default: worth having, not worth four rows before anyone asks.
  const fields = useMemo(() => {
    const builtins = visibleProps(builtinProps(mode, kinds, sprints, statusColors, builtinOverrides))
      .filter((p) => !isAuditProp(p.id));
    // `_`-prefixed properties are the app's own — provenance, agent notes,
    // anything written about the row rather than by its owner. They stay out
    // of the panel for the same reason the audit columns do.
    return [...builtins, ...visibleProps(props)];
  }, [mode, kinds, sprints, statusColors, builtinOverrides, props]);

  // Labels carried by more than one property — a database may define its own
  // "Status" beside the built-in one. Two identical rows is a coin flip.
  const twice = useMemo(() => new Set(
    fields.map((p) => p.label.toLowerCase()).filter((l, i, all) => all.indexOf(l) !== i),
  ), [fields]);

  // Opening the row is what creates its page — importing a thousand rows must
  // not create a thousand empty documents.
  useEffect(() => {
    if (!task) return;
    let alive = true;
    setDocId(task.doc_id);
    tasksApi.taskPage(task.id).then((r) => {
      if (!alive) return;
      setDocId(r.docId);
      // A brand-new row page isn't in the workspace's doc list yet — without this
      // the ↗ button would navigate to a document the sidebar/editor can't find.
      if (!ws.pages[r.docId]) ws.refresh();
    }).catch(() => {});
    tasksApi.task(task.id).then((d) => alive && setDetail(d)).catch(() => {});
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task?.id]);

  // Esc closes the peek — the same reflex every other overlay in the app answers
  // to. No backdrop and no Modal here on purpose: a click outside must still
  // reach the board underneath.
  useEffect(() => {
    if (!task) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      // Esc inside the notes belongs to the editor — closing the slash menu, a
      // link popup, turning a text selection into a block selection. It used
      // to close the whole task as well. The bar above the notes is not the
      // editor; Esc there still closes.
      const t = e.target instanceof Element ? e.target : null;
      if (t?.closest('.mn-peek-editor editor-host, .blocksuite-portal, affine-slash-menu')) return;
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [task, onClose]);

  if (!task) return null;

  const candidates = tasks.filter((t) => t.id !== task.id && !task.deps.includes(t.id));
  // The other half of every edge this panel already draws. A task knows what
  // it waits for and what it hangs under; it has never been able to say what
  // waits for IT, which is the half that decides whether this row matters
  // today. Derived here rather than fetched: the whole database is already in
  // `tasks`, and an edge is the same edge read backwards.
  const blocking = tasks.filter((t) => t.id !== task.id && t.deps.includes(task.id));
  const children = tasks.filter((t) => t.parent_id === task.id);
  const byId = new Map(tasks.map((t) => [t.id, t]));
  // Pages a task can be moved onto: ordinary documents, not other tasks' pages
  // (which belong to a row already) and not designs.
  const linkable = Object.values(ws.pages)
    .filter((p) => p.kind === 'doc' && p.id !== docId)
    .sort((a, b) => a.title.localeCompare(b.title))
    .slice(0, 200);
  const groupKeys = new Set(kinds.filter((k) => k.is_group).map((k) => k.key));
  const parents = tasks.filter((t) => groupKeys.has(t.kind) && t.id !== task.id);
  const isGroup = groupKeys.has(task.kind);

  return (
    <aside className="fixed right-0 top-0 z-40 flex h-full w-full max-w-[560px] flex-col border-l border-line bg-canvas shadow-modal">
      {/* A fixed 53px: the 1px rule plus a 52px box, which centres the
          28px buttons on whole pixels rather than on a half pixel. */}
      <header className="flex h-[53px] shrink-0 items-center gap-2.5 border-b border-line px-4">
        {/* The type leads the title, as it does on a card, and it is the
            control that changes it: the name sits beside the glyph here
            because this is the one place the type is read rather than
            scanned. */}
        {mode !== 'data' && (
          <Menu
            align="start"
            trigger={(
              <button
                type="button"
                aria-label={`Type: ${kinds.find((k) => k.key === task.kind)?.label ?? task.kind}. Change type`}
                className="mn-hit flex h-7 shrink-0 items-center gap-1 rounded-md px-1.5 transition-colors duration-120 hover:bg-hover active:bg-selected"
              >
                <KindIcon kind={task.kind} labelled />
                <ChevronDown size={12} className="text-faint" />
              </button>
            )}
            items={kinds.map((k) => ({
              // Menu dims its icons; the type's square has to keep its
              // measured contrast, so this one ignores the class it is handed.
              icon: () => <KindIcon kind={k.key} />,
              label: k.label,
              checked: k.key === task.kind,
              onSelect: () => { if (k.key !== task.kind) onPatch(task.id, { kind: k.key }); },
            }))}
          />
        )}
        <span className="flex-1" />
        <IconButton
          icon={<ExternalLink size={16} />}
          label="Open as page"
          disabled={!docId}
          onClick={() => { if (docId) { ws.select(docId); onClose(); } }}
        />
        <Menu
          align="end"
          items={[...(moveTo ? [moveTo] : []), { icon: CalendarClock, label: 'Due date history', onSelect: showDueHistory }]}
          trigger={<span><IconButton icon={<MoreHorizontal size={16} />} label="Task actions" /></span>}
        />
        <IconButton icon={<X size={16} />} label="Close" onClick={onClose} />
      </header>

      <div className="scrollarea min-h-0 flex-1 divide-y divide-line overflow-y-auto">
        {/* The title is the panel's heading and wraps, rather than a one-line
            field squeezed between the header's buttons: on a phone that field
            was about 20 characters wide and cut the title off mid-word. Same
            reason as the table's title cell for being uncontrolled — keyed on
            the title, it picks up a change made in the document body. */}
        <section className="space-y-0.5 px-4 py-3">
          <textarea
            key={task.title}
            ref={(el) => { titleRef.current = el; fitTitle(el); }}
            rows={1}
            autoFocus={!task.title}
            aria-label="Task title"
            className="mb-2 block w-full resize-none overflow-hidden bg-transparent text-xl font-semibold leading-snug text-ink outline-none placeholder:text-faint"
            defaultValue={task.title}
            placeholder="Task title"
            onInput={(e) => fitTitle(e.currentTarget)}
            onBlur={(e) => {
              const v = e.target.value.replace(/\s*\n\s*/g, ' ').trim();
              if (v !== task.title) onPatch(task.id, { title: v });
            }}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }}
          />
          {mode !== 'data' && onExplain && (
            <button type="button" onClick={() => onExplain(task.id)}
              className="mn-hit flex items-center gap-1.5 rounded py-1.5 text-sm font-medium text-accent hover:underline">
              <BookOpenCheck size={15} /> Why this task?
            </button>
          )}
          {fields.map((p) => (
            <Row
              key={p.id}
              name={p.label}
              note={twice.has(p.label.toLowerCase()) ? (p.id.startsWith('sys:') ? 'built-in' : 'yours') : undefined}
              // The type editor opens from beside the Type field, the way the
              // property editor opens from the bottom of this list.
              action={p.id === 'sys:kind'
                ? (
                  <IconButton
                    size="sm"
                    icon={<Settings2 size={14} />}
                    label="Edit task types"
                    onClick={onManageKinds}
                    className="opacity-0 transition-opacity duration-120 group-hover/row:opacity-100 focus-visible:opacity-100"
                  />
                )
                : undefined}
            >
              {/* A relation's choices live in another database and its writes
                  are their own endpoints, so the generic cell cannot draw it —
                  in the grid it is a link to this panel, and this panel is
                  where it is actually edited. */}
              {p.type === 'relation'
                ? <RelationField task={task} prop={p} detail={detail} onChanged={setDetail} />
                : (
                  <PropertyCell
                    prop={p}
                    task={task}
                    users={users}
                    onPatch={onPatch}
                    onSetProp={onSetProp}
                    onEditOptions={onEditOptions}
                    onTagsChanged={onTagsChanged}
                    labelled
                  />
                )}
            </Row>
          ))}

          {/* Not properties: a parent, a dependency and a page are edges
              between rows, not values on one. They keep the rail so the panel
              still reads as a single list. */}
          {mode !== 'data' && !isGroup && parents.length > 0 && (
            <Row name="Parent">
              <SearchSelect
                variant="bare"
                value={task.parent_id ?? null}
                placeholder="Empty"
                empty="No group rows in this database."
                options={parents.map((t) => ({ value: t.id, label: t.title || 'Untitled' }))}
                onChange={(id) => onPatch(task.id, { parentId: id || null })}
              />
            </Row>
          )}

          {mode !== 'data' && (
            <Row name="Depends on">
              <div className="space-y-1">
                {task.deps.map((d) => (
                  <div key={d} className="flex items-center gap-2 rounded-md border border-line px-2 py-1 text-sm text-ink">
                    <Link2 size={14} className="shrink-0 text-faint" />
                    <span className="min-w-0 flex-1 truncate">{byId.get(d)?.title || 'Untitled'}</span>
                    <button type="button" onClick={() => onRemoveDep(task.id, d)} className="shrink-0 text-faint hover:text-danger-strong" aria-label="Remove dependency">
                      <X size={14} />
                    </button>
                  </div>
                ))}
                {/* Searchable: a project's task list is the kind of list a
                    native select stops working on at about thirty rows. */}
                <SearchSelect
                  variant="bare"
                  value={depPick || null}
                  placeholder="Empty"
                  empty="Nothing else in this project yet."
                  options={candidates.map((t) => ({ value: t.id, label: t.title || 'Untitled' }))}
                  onChange={(id) => { onAddDep(task.id, id); setDepPick(''); }}
                />
              </div>
            </Row>
          )}

          {/* Read-only, and only when there is something to read. The rows
              above are edges you set; these are edges other rows set at you,
              and there is nothing to pick — following one is the only useful
              thing to do with it. Empty they would be two more "None"s in a
              panel that already has enough. */}
          {mode !== 'data' && blocking.length > 0 && (
            <Row name="Blocks">
              <div className="space-y-1">
                {blocking.map((t) => (
                  <EdgeLink key={t.id} task={t} onOpen={() => ws.openProject(t.project_id, t.id)} />
                ))}
              </div>
            </Row>
          )}

          {mode !== 'data' && children.length > 0 && (
            <Row name={`Children ${children.length}`}>
              <div className="space-y-1">
                {children.map((t) => (
                  <EdgeLink key={t.id} task={t} onOpen={() => ws.openProject(t.project_id, t.id)} />
                ))}
              </div>
            </Row>
          )}

          {/* The page this task is written on. Every task gets one of its own;
              linking an existing page instead is how a task and a document that
              were made separately are brought together. */}
          <Row
            name="Page"
            action={(
              <IconButton
                size="sm"
                icon={<ExternalLink size={14} />}
                label="Open this page"
                disabled={!docId}
                onClick={() => { if (docId) { ws.select(docId); onClose(); } }}
              />
            )}
          >
            <SearchSelect
              variant="bare"
              value={docId}
              placeholder="Pick a page…"
              empty="No other pages to link."
              options={[
                ...(docId
                  ? [{ value: docId, label: ws.pages[docId]?.title || task.title || 'This task’s page' }]
                  : []),
                ...linkable.map((pg) => ({ value: pg.id, label: pg.title || 'Untitled' })),
              ]}
              onChange={(next) => {
                if (next === docId) return;
                setDocId(next);
                onPatch(task.id, { docId: next });
              }}
            />
          </Row>

          {/* Properties belong to the whole database, but this is where people
              notice one is missing — so the editor opens from here too, the way
              the type editor does from beside the Type field. */}
          <button
            type="button"
            onClick={onManageProps}
            className="flex items-center gap-1.5 rounded-md py-1 pl-0.5 pr-2 text-xs font-medium text-faint transition-colors hover:bg-hover hover:text-ink"
          >
            <Plus size={14} /> Add a property
          </button>
        </section>

        {dueHistory !== null && (
          <section className="px-4 py-3" aria-label="Due date history">
            <div className="mb-1.5 flex items-center justify-between">
              <h3 className="text-2xs font-semibold uppercase text-muted">Due date history</h3>
              <IconButton size="sm" icon={<X size={14} />} label="Hide due date history" onClick={() => setDueHistoryOpen(false)} />
            </div>
            {dueHistory === 'loading' ? (
              <p className="text-xs text-faint">Loading…</p>
            ) : dueHistory.length === 0 ? (
              <p className="text-xs text-faint">
                {task.due_at ? `Due ${calendarDate(String(task.due_at).slice(0, 10))} since it was set.` : 'No due date yet.'} Changes are recorded from 12 October 2026.
              </p>
            ) : (
              <ol className="space-y-1">
                {dueHistory.map((c, i) => (
                  <li key={i} className="flex flex-wrap items-center gap-x-1.5 text-xs">
                    <span className="text-muted">{c.from ? calendarDate(c.from) : 'No date'}</span>
                    <ArrowRight size={11} className="text-faint" aria-label="to" />
                    <span className="font-medium text-ink">{c.to ? calendarDate(c.to) : 'No date'}</span>
                    <span className="text-faint" title={fullTime(c.at)}>· {c.by_name ?? 'Someone'}, {relativeTime(c.at)}</span>
                  </li>
                ))}
              </ol>
            )}
          </section>
        )}

        {/* A data database's rows are records, not work — nothing to hand over
            and no status for a rule to fire on. */}
        {mode !== 'data' && (
          <TaskAgents
            taskId={task.id}
            projectId={task.project_id}
            // A quick action writes the row on the server, so the list has to
            // be re-read rather than patched locally — the same "something
            // changed this row from outside" refresh a page tag needs.
            onChanged={() => onTagsChanged?.()}
          />
        )}

        {/* Above the page, below the fields: the conversation is about the row,
            and the page under it is one thing the row happens to have. A data
            database's records are not work and have nobody to discuss them
            with, so they get the same silence they get from the agent rail. */}
        {mode !== 'data' && <TaskGitHub key={`github-${task.id}`} taskId={task.id} />}
        {mode !== 'data' && <TaskDriveFiles key={`drive-${task.id}`} taskId={task.id} />}

        {mode !== 'data' && <TaskComments key={task.id} taskId={task.id} users={users} />}

        {!!detail?.backlinks.length && (
          <section className="px-4 py-3">
            <h3 className="mb-1.5 text-2xs font-semibold uppercase text-muted">Linked from</h3>
            <ul className="space-y-0.5">
              {detail.backlinks.map((r) => (
                <li key={r.id}>
                  {/* A list of names you cannot click is a dead end: the row
                      that links to this one is precisely the row you now want
                      to read. Its page if it has one, its board if it does
                      not — a row created by an import has no page yet. */}
                  <button
                    type="button"
                    onClick={() => {
                      if (r.doc_id) ws.select(r.doc_id);
                      else ws.openProject(r.project_id, r.id);
                      onClose();
                    }}
                    className="flex w-full items-center gap-1.5 rounded-md px-1.5 py-1 text-left text-sm text-ink transition-colors hover:bg-hover"
                  >
                    <Link2 size={14} className="shrink-0 text-faint" />
                    <span className="shrink-0 text-faint">{r.project_name}</span>
                    <span className="min-w-0 flex-1 truncate">{r.title || 'Untitled'}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* The panel header is already the title field, so the document's own
            title block is hidden here (mn-peek-editor in index.css) — two
            titles, one of them a 36px display line inside a 560px panel, was
            the loudest thing in the panel and said nothing new. */}
        <section className="mn-peek-editor">
          {/* Without the document's own title the body starts on blank canvas,
              which reads as a rendering fault rather than an empty page. The
              formatting bar rides along with the label and stays in reach while
              the notes scroll: the floating toolbar only appears once text is
              selected, which left the notes with no visible way to format. */}
          <div className="sticky top-0 z-10 flex items-center border-b border-line bg-canvas">
            <p className="shrink-0 pl-4 text-xs text-muted">Notes</p>
            {/* A wrapper with a width: the bar measures itself (a size
                container) to decide what to fold away, and as a bare flex item
                it measured zero and folded everything. */}
            {docId && <div className="min-w-0 flex-1"><EditorBar editor={notesEl} mode="page" /></div>}
          </div>
          {docId && <SuggestionBar s={sugg} canDecide={canDecideSuggestions(ws.pages[docId]?.role, auth.user?.kind)} />}
          {docId && (
            // A click under the last line puts the caret there. A task's notes
            // are often one short line, and a click anywhere else in the panel
            // used to leave focus nowhere.
            <div
              className="relative min-h-56 cursor-text pb-6"
              onMouseDown={(e) => {
                if (notesEl && e.button === 0 && focusDocEnd(notesEl, e.clientY)) e.preventDefault();
              }}
            >
            <LazyEditor
              // A fresh editor per page and per role, never a remount into the
              // same host while the last one may still be loading.
              key={`${docId}:${ws.pages[docId]?.role ?? ''}`}
              docId={docId}
              // A page linked from elsewhere keeps its own name (the server
              // decides so); the task's is only for the task's own new page.
              title={ws.pages[docId]?.title || task.title}
              mode="page"
              userName={auth.user?.name ?? 'You'}
              fullWidth
              // Someone who may only view or comment on the page gets it read-only
              // here too. Unknown (not in the sidebar index) keeps it editable,
              // as before — the server still refuses a write it doesn't allow.
              role={ws.pages[docId]?.role}
              // Typing into the page's own title block writes docs.title (and,
              // server-side, tasks.title) but never touches this component's
              // `tasks` list — onPatch is what keeps that cache in step, the
              // same call the header input below makes. Without this, reopening
              // the row in the same session hands mountEditor a stale title,
              // which would overwrite the very edit that was just typed.
              onTitle={(t) => { ws.applyTitleFromEditor(docId, t); if (t !== task.title) onPatch(task.id, { title: t }); }}
              pages={linkTargets}
              createPage={createLinkedPage}
              onOpenDoc={(id) => { ws.select(id); onClose(); }}
              onEditor={setNotesEl}
            />
            {/* No margin in a peek: the cards go under their paragraphs. */}
            <SuggestionLayer s={sugg} container={notesEl} canDecide={canDecideSuggestions(ws.pages[docId]?.role, auth.user?.kind)} fullWidth />
            </div>
          )}
        </section>

        {docId && (pageComments || openThreads > 0) && (
          <section ref={pageCommentsRef} className="border-t border-line">
            <h3 className="px-4 pt-3 text-2xs font-semibold uppercase text-muted">On the page</h3>
            <CommentsTab docId={docId} withTask={false} />
          </section>
        )}
      </div>

      <footer className="flex shrink-0 items-center gap-3 border-t border-line px-3 py-2.5">
        <p className="min-w-0 flex-1 pl-1 text-2xs leading-snug text-faint">
          {task.created_at && (
            <span title={fullTime(task.created_at)}>
              Created {calendarDate(task.created_at)}{task.created_by_name ? ` by ${task.created_by_name}` : ''}
            </span>
          )}
          {task.updated_at && task.updated_at !== task.created_at && (
            <span title={fullTime(task.updated_at)} className="whitespace-nowrap">
              {' · '}Edited {relativeTime(task.updated_at)}{task.updated_by_name ? ` by ${task.updated_by_name}` : ''}
            </span>
          )}
        </p>
        <button
          type="button"
          onClick={() => { onDelete(task.id); onClose(); }}
          className="flex items-center gap-1.5 rounded-md px-2 py-1 text-sm text-faint transition-colors hover:bg-hover hover:text-danger-strong"
        >
          <Trash2 size={14} /> Delete task
        </button>
      </footer>
    </aside>
  );
}

/** A picker over the target database's rows, plus a chip list of what's linked. */
function RelationField({ task, prop, detail, onChanged }: {
  task: TaskRow;
  prop: PropRow;
  detail: TaskDetail | null;
  onChanged: (d: TaskDetail) => void;
}) {
  const [choices, setChoices] = useState<TaskRow[]>([]);
  const linked: RelatedRow[] = detail?.relations[prop.id] ?? [];

  useEffect(() => {
    if (!prop.target_project_id) return;
    tasksApi.projectTasks(prop.target_project_id).then(setChoices).catch(() => setChoices([]));
  }, [prop.target_project_id]);

  const refresh = () => tasksApi.task(task.id).then(onChanged).catch(() => {});

  return (
    <div className="min-w-0">
      <div className={cn('flex flex-wrap gap-1', linked.length && 'mb-1')}>
        {linked.map((r) => (
          <button
            key={r.id}
            type="button"
            title="Remove this link"
            onClick={() => tasksApi.removeRelation(task.id, prop.id, r.id).then(refresh)}
            className="rounded-full border border-line px-2 py-0.5 text-2xs text-ink hover:bg-hover"
          >
            {r.title || 'Untitled'} ×
          </button>
        ))}
      </div>
      <SearchSelect
        variant="bare"
        value={null}
        placeholder="Empty"
        empty="That database has no rows yet."
        options={choices
          .filter((c) => !linked.some((l) => l.id === c.id))
          .map((c) => ({ value: c.id, label: c.title || 'Untitled' }))}
        onChange={(id) => tasksApi.addRelation(task.id, prop.id, id).then(refresh)}
      />
    </div>
  );
}
