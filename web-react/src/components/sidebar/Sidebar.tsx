/* Hallmark · component: the workspace sidebar · genre: modern-minimal
 * theme: project tokens (index.css)
 * states: default · hover · focus-visible · current · section folded ·
 *         section capped ("N more") · empty section · collapsed · mobile
 *         drawer · resizing
 */
import {
  Archive,
  CalendarDays,
  CheckSquare,
  Workflow,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileText,
  Files,
  Folder,
  Home,
  Inbox,
  KanbanSquare,
  LayoutTemplate,
  Link2,
  LogOut,
  MoreHorizontal,
  PanelLeftClose,
  Plus,
  Settings,
  Shapes,
  Star,
  Table2,
  Upload,
} from 'lucide-react';
import { Children, useEffect, useRef, useState, type ReactNode } from 'react';
import { calendarConnected } from '../../lib/calendar';
import { cn } from '../../lib/cn';
import { MOD_LABEL } from '../../lib/hotkeys';
import { SECTION_LIMIT, collapsedSections, toggleSection } from '../../lib/sidebarPrefs';
import { copyLink } from '../../lib/clipboard';
import { dbUrl } from '../../lib/route';
import { pickImportFiles } from '../../lib/docFiles';
import { avatarFor } from '../../lib/avatar';
import { LogoMark } from '../brand/Logo';
import { PageIcon } from '../ui/PageIcon';
import type { ProjectMode, ProjectRow } from '../../lib/tasksApi';
import { workspaces } from '../../data/mock';
import { templates } from '../../data/templates';
import { useAuth } from '../../store/auth';
import { useWorkspace } from '../../store/workspace';
import { isUnseen } from '../../lib/unseen';
import { IconButton } from '../ui/IconButton';
import { Menu, type MenuItem } from '../ui/Menu';
import { RowInput } from '../ui/RowInput';
import { rowAction } from '../ui/styles';
import { PageTree } from './PageTree';
import { DOC_MIME, dragSource } from './rowDrag';
import { useDocMenu } from '../../hooks/useDocMenu';
import { moveToSpaceItem } from '../../hooks/useMoveToSpace';
import { ProjectIcon } from '../ui/ProjectIcon';
import { SpaceSection } from './SpaceSection';
import type { SpaceRow } from '../../lib/spacesApi';
import { inCurrentSpace, spaceOf } from '../../lib/spaceTree';
import { SpaceAvatar } from '../spaces/SpaceAvatar';
import { SpaceSwitcher, useCurrentSpace } from '../spaces/SpaceSwitcher';

/**
 * Only `alert` spends the accent. "You are here" is a neutral fill — where you
 * are is already obvious from the page in front of you, and a rail that tints
 * the current row leaves the accent competing with itself the moment something
 * genuinely wants attention. `alert` is that something: accent lettering plus
 * its badge, and in a neutral rail it is the only coloured thing in the column.
 */
function NavItem({ icon, label, onClick, trailing, active, alert }: { icon: ReactNode; label: string; onClick?: () => void; trailing?: ReactNode; active?: boolean; alert?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'group flex h-7 coarse:h-11 w-full items-center gap-2 rounded-md px-2 text-sm leading-5 transition-colors duration-120',
        active ? 'bg-accent-soft font-medium text-accent-strong' : alert ? 'font-medium text-accent-strong hover:bg-hover' : 'text-ink hover:bg-hover',
      )}
    >
      <span className={cn('flex h-5 w-5 shrink-0 items-center justify-center', alert ? 'text-accent-strong' : active ? 'text-accent-strong' : 'text-muted group-hover:text-ink')}>{icon}</span>
      <span className="block h-5 min-w-0 flex-1 !self-center truncate leading-5 text-left">{label}</span>
      {trailing}
    </button>
  );
}

/**
 * Headers are one neutral voice. They used to carry a hue each (the tag
 * palette, on the dot and the label), and a column of purple, teal and pink
 * words was the loudest thing in the rail — louder than `alert`, the one place
 * it spends colour. Muted lettering in caps is enough to tell a header from a
 * row; telling sections apart is the label's job, not a colour's.
 */
const headerText = 'mn-side-label min-w-0 flex-1 truncate text-left text-xs font-semibold text-muted';

/**
 * A section label that does not fold.
 *
 * It reserves the chevron's slot anyway. Half the sections in this rail fold
 * and half do not, and when only the folding ones carried the mark their
 * labels started 16px further right — six headers, two left edges, in one
 * column. The empty slot costs nothing and buys the column its edge back; it
 * is the same reasoning as the always-drawn chevron in the view tabs, where a
 * control that appears and disappears is a control that moves everything
 * around it.
 *
 * The slot is the width of an item's icon (20px) and the gap is the item's
 * gap, so a header's mark lands in the icon column of the rows it captions and
 * its label lands in their text column. A header indented to some third
 * position of its own aligns with nothing, which is what a 12px slot did.
 */
export function SectionLabel({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mt-3 coarse:mt-1 flex h-6 coarse:h-11 items-center gap-2 px-2 first:mt-0">
      {/* The slot a folding section puts its chevron in, left empty, so every
          header's label starts in the same column. */}
      <span aria-hidden className="w-5 shrink-0" />
      <span className={headerText}>{children}</span>
      {action}
    </div>
  );
}

/**
 * A section label that folds its body away, and remembers that you folded it.
 *
 * It used to hold `open` in component state seeded from a prop, so every reload
 * re-opened what you had just put away — the sidebar forgot the one thing you
 * had told it. The set now lives once, up in `Sidebar`.
 *
 * `count` and `action` exist so a folded section still says how much is inside
 * it and still offers its "+" — a fold that hides the count turns "collapse"
 * into "forget", and you stop folding things.
 */
export function CollapsibleSection({ sectionKey, label, collapsed, onToggle, count, action, children }: {
  sectionKey: string;
  label: string;
  collapsed: Set<string>;
  onToggle: (key: string) => void;
  count?: number;
  action?: ReactNode;
  children: ReactNode;
}) {
  const open = !collapsed.has(sectionKey);

  return (
    <>
      <div className="relative mt-3 coarse:mt-1 flex h-6 coarse:h-11 items-center gap-1 pr-2 first:mt-0">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => onToggle(sectionKey)}
          className="group flex h-6 coarse:h-11 min-w-0 flex-1 items-center gap-2 rounded-md px-2 transition-colors duration-120 hover:bg-hover"
        >
          <span aria-hidden className="flex w-5 shrink-0 items-center justify-center text-faint group-hover:text-muted">
            <ChevronRight size={12} className={cn('transition-transform duration-180', open && 'rotate-90')} />
          </span>
          <span className={headerText}>{label}</span>
          {/* Only while folded: an expanded section is already showing them.
              `ml-auto` and not `ml-1`: glued to the label the number landed at
              a different x in every section, and a column of counts that never
              lines up reads as debris rather than as data. Pushed to the end
              of the button it shares one right edge with every other count. */}
          {!open && count ? (
            // `tracking-normal` because .mn-side-label opens the header's
            // letters to 0.07em, which is right for a word in caps and wrong
            // for a number: "12" came out reading as "1 2".
            <span className="ml-auto shrink-0 pl-2 text-2xs tabular-nums tracking-normal text-faint">{count}</span>
          ) : null}
        </button>
        {action}
      </div>
      {open && <div className="mt-0.5">{children}</div>}
    </>
  );
}

/**
 * A list that shows the first few and offers the rest behind a click.
 *
 * Not a scrollbar: a list that scrolls inside a sidebar that also scrolls is two
 * scrollbars answering the same gesture, and neither one tells you how much you
 * have not seen. A count does.
 */
export function Capped({ limit = SECTION_LIMIT, children }: { limit?: number; children: ReactNode }) {
  const [all, setAll] = useState(false);
  const items = Children.toArray(children);
  if (items.length <= limit) return <>{items}</>;
  return (
    <>
      {all ? items : items.slice(0, limit)}
      <button
        type="button"
        onClick={() => setAll((v) => !v)}
        // The same row as the tree's "Show more": icon column, text column,
        // body size. At 11px with no icon it was the one row in the rail that
        // started at neither edge.
        className="flex h-7 coarse:h-11 w-full items-center gap-2 rounded-md px-2 text-sm text-muted
                   transition-colors duration-120 hover:bg-hover hover:text-ink"
      >
        <span className="flex h-5 w-5 shrink-0 items-center justify-center">
          <ChevronDown size={14} className={cn('transition-transform duration-180', all && 'rotate-180')} />
        </span>
        {all ? 'Show fewer' : `${items.length - limit} more`}
      </button>
    </>
  );
}

/**
 * A database in the tree. Kept as a recursive component (not a flat map) so
 * a database can nest under another; the naming input for "new sub-database
 * under this row" lives one level down, alongside its siblings, and its
 * placement is driven by `namingParent` — see `SpaceSection`'s comment.
 *
 * Which id belongs under which parent is decided once, up in `SpaceSection`, by
 * `nestByParent` — the same helper the page and folder trees use. That's what
 * keeps a project whose parent got archived (or a parent_id that loops back
 * on itself) visible at the top level instead of vanishing or hanging the
 * recursion; re-filtering `ws.projects` by `parent_id` at each level here
 * would lose both guarantees.
 */
export function ProjectRows({
  parentId,
  depth,
  roots,
  childrenOf,
  namingParent,
  onNewUnder,
  onArchive,
  onSetMode,
  onCommitName,
  onCancelName,
}: {
  parentId: string | null;
  depth: number;
  roots: string[];
  childrenOf: Map<string, string[]>;
  namingParent: string | null | undefined;
  onNewUnder: (parentId: string, mode: ProjectMode) => void;
  onArchive: (project: ProjectRow) => void;
  onSetMode: (project: ProjectRow, mode: ProjectMode) => void;
  onCommitName: (name: string) => void;
  onCancelName: () => void;
}) {
  const ws = useWorkspace();
  const ids = parentId === null ? roots : (childrenOf.get(parentId) ?? []);
  const kids = ids.map((id) => ws.projects.find((p) => p.id === id)).filter((p): p is ProjectRow => !!p);
  const naming = namingParent === parentId;
  if (!kids.length && !naming) return null;
  return (
    <>
      {kids.map((p) => {
        const open = Number(p.total) - Number(p.done);
        const moveSpace = moveToSpaceItem(ws, 'project', p.id, p.space_id);
        return (
          <div key={p.id}>
            <div className="group flex items-center coarse:gap-2">
              <button
                type="button"
                onClick={() => ws.openProject(p.id)}
                // 20: the tree's chevron slot, so every list under a header
                // shares one icon column whether or not its rows fold.
                style={{ paddingLeft: 20 + depth * 16 }}
                className={cn(
                  'flex h-7 coarse:h-11 min-w-0 flex-1 items-center gap-2 rounded-md pr-2 text-sm leading-5 transition-colors duration-120',
                  ws.view === 'project' && ws.activeProjectId === p.id ? 'bg-selected font-medium text-ink' : 'text-ink hover:bg-hover',
                )}
              >
                <span className="flex h-5 w-5 shrink-0 items-center justify-center"><ProjectIcon project={p} size={16} /></span>
                <span className="block h-5 min-w-0 flex-1 !self-center truncate leading-5 text-left">{p.name}</span>
                {Number(p.overdue) > 0 ? (
                  <span className="shrink-0 text-2xs font-semibold text-danger-strong">{p.overdue}</span>
                ) : open > 0 ? (
                  // muted, not faint: this count is information. Faint is for
                  // affordances — hover chevrons and the like.
                  <span className="shrink-0 text-2xs text-muted">{open}</span>
                ) : null}
              </button>
              <button
                type="button"
                aria-label={`New database under ${p.name}`}
                onClick={() => onNewUnder(p.id, 'tasks')}
                className={cn(rowAction, 'opacity-0 group-hover:opacity-100')}
              >
                <Plus size={14} />
              </button>
              <Menu
                trigger={
                  <button
                    type="button"
                    aria-label={`Actions for ${p.name}`}
                    className={cn(rowAction, 'opacity-0 group-hover:opacity-100')}
                  >
                    <MoreHorizontal size={16} />
                  </button>
                }
                items={[
                  // A database has an address now, so it links and opens like a
                  // page does — see lib/route's dbUrl.
                  {
                    icon: ExternalLink,
                    label: 'Open in a new tab',
                    onSelect: () => { window.open(dbUrl(p.id), '_blank', 'noopener,noreferrer'); },
                  },
                  { icon: Link2, label: 'Copy link', onSelect: () => { copyLink(dbUrl(p.id)); } },
                  { icon: KanbanSquare, label: 'New database inside', separatorBefore: true, onSelect: () => onNewUnder(p.id, 'tasks') },
                  { icon: Table2, label: 'New data database inside', onSelect: () => onNewUnder(p.id, 'data') },
                  {
                    icon: p.mode === 'data' ? KanbanSquare : Table2,
                    label: p.mode === 'data' ? 'Turn into a task database' : 'Turn into a data database',
                    separatorBefore: true,
                    onSelect: () => onSetMode(p, p.mode === 'data' ? 'tasks' : 'data'),
                  },
                  ...(moveSpace ? [{ ...moveSpace, separatorBefore: true }] : []),
                  {
                    icon: Archive,
                    label: 'Archive database',
                    danger: true,
                    separatorBefore: true,
                    onSelect: () => onArchive(p),
                  },
                ]}
              />
            </div>
            <ProjectRows
              parentId={p.id}
              depth={depth + 1}
              roots={roots}
              childrenOf={childrenOf}
              namingParent={namingParent}
              onNewUnder={onNewUnder}
              onArchive={onArchive}
              onSetMode={onSetMode}
              onCommitName={onCommitName}
              onCancelName={onCancelName}
            />
          </div>
        );
      })}
      {naming && (
        <RowInput
          icon={<span className="flex h-5 w-5 shrink-0 items-center justify-center text-md leading-none">📋</span>}
          placeholder="Database name…"
          label="New database name"
          depth={depth + 0.75}
          onCommit={onCommitName}
          onCancel={onCancelName}
        />
      )}
    </>
  );
}

/** A row in Recent, Pinned, Favorites, Designs or Public links. Draggable onto
 *  a folder like a tree row, and carrying the same menu the tree does — these
 *  are the pages reached most often, and they used to be the ones you could do
 *  least with. */
export function DocRow({ id, selectable = true }: { id: string; selectable?: boolean }) {
  const ws = useWorkspace();
  const p = ws.pages[id];
  const menu = useDocMenu(id);
  if (!p) return null;
  return (
    <div className="group/row relative flex items-center">
      <button
        type="button"
        onClick={() => ws.select(id)}
        {...dragSource(DOC_MIME, id)}
        // Favorites pass selectable={false}: the open page is
        // already selected where it lives in the tree, and two grey rows for
        // one page read as two pages. Designs and Shared are the only place
        // their pages appear, so they stay selectable.
        // pl-5 is the tree's chevron slot, so the icon and title land in the
        // tree's columns. The ⋯ only claims its room while it is showing.
        className={cn(
          'flex h-7 coarse:h-11 w-full items-center gap-2 rounded-md pl-5 pr-2 text-sm leading-5 text-ink transition-colors duration-120',
          selectable && ws.view === 'doc' && ws.currentId === id ? 'bg-selected font-medium' : 'hover:bg-hover',
          'group-hover/row:pr-7 group-focus-within/row:pr-7 group-has-[[data-state=open]]/row:pr-7 [@media(hover:none)]:pr-7',
        )}
      >
        <span className="flex h-5 w-5 shrink-0 items-center justify-center"><PageIcon icon={p.icon} size={16} /></span>
        <span className={cn('block h-5 min-w-0 flex-1 !self-center truncate leading-5 text-left', isUnseen(ws.pages, ws.currentId, id) && 'font-semibold')}>{p.title}</span>
        {p.favorite && <Star size={14} className="shrink-0 fill-current text-amber-400" />}
      </button>
      <span className="absolute right-1 opacity-0 transition-opacity duration-120 focus-within:opacity-100 group-hover/row:opacity-100">
        <Menu
          align="end"
          items={menu}
          trigger={<button type="button" onClick={(e) => e.stopPropagation()} className={rowAction} aria-label={`Actions for ${p.title}`}><MoreHorizontal size={14} /></button>}
        />
      </span>
    </div>
  );
}

export function FavoriteFolderRow({ id }: { id: string }) {
  const ws = useWorkspace();
  const f = ws.folders[id];
  if (!f) return null;
  return (
    <button
      type="button"
      onClick={() => ws.openFolder(id)}
      // Same columns as DocRow beside it, and likewise never selected: the
      // folder tree shows where you are.
      className="flex h-7 coarse:h-11 w-full items-center gap-2 rounded-md pl-5 pr-2 text-sm leading-5 text-ink transition-colors duration-120 hover:bg-hover"
    >
      <span className="flex h-5 w-5 shrink-0 items-center justify-center"><Folder size={16} /></span>
      <span className="block h-5 min-w-0 flex-1 !self-center truncate leading-5 text-left">{f.name}</span>
      <Star size={14} className="shrink-0 fill-current text-amber-400" />
    </button>
  );
}

/** Stand-in when no spaces loaded: the store files everything under ''. */
const NO_SPACE: SpaceRow = {
  id: '', name: 'Workspace', icon: '', description: '', is_default: true,
  created_by: null, member_count: 0, joined: true, position: 0,
};

/** A template's emoji, in the slot a menu row keeps for its icon. */
const emojiIcon = (icon: string) => () => <span aria-hidden className="flex w-3.5 shrink-0 justify-center leading-none">{icon}</span>;

export function Sidebar() {
  const ws = useWorkspace();
  const auth = useAuth();
  const activeWs = workspaces[0];
  const av = avatarFor(auth.user?.name || auth.user?.username || 'You');
  const dragging = useRef(false);
  const [, force] = useState(0);
  const [hasCalendar, setHasCalendar] = useState(false);
  useEffect(() => { calendarConnected().then(setHasCalendar); }, []);

  const [collapsed, setCollapsed] = useState<Set<string>>(collapsedSections);
  const toggle = (key: string) => setCollapsed(toggleSection(key));

  // The space you are in, Notion-workspace style: the switcher names it and
  // everything below is cut to it.
  const space = useCurrentSpace();
  const pageHere = (id: string) => inCurrentSpace(ws.pages[id]?.spaceId, ws.currentSpaceId, ws.spaces);
  const folderHere = (id: string) => inCurrentSpace(ws.folders[id]?.spaceId, ws.currentSpaceId, ws.spaces);
  const favoriteIds = ws.favoriteIds.filter(pageHere);
  const favoriteFolderIds = ws.favoriteFolderIds.filter(folderHere);
  const privateRootIds = ws.privateRootIds.filter(pageHere);
  const sharedRootIds = ws.sharedRootIds.filter(pageHere);
  const libraryRootIds = ws.libraryRootIds.filter(pageHere);
  // A template shows in its own space, or in every space when marked so. A
  // page made from one lands in the space you are in (the store's default).
  const docTemplates = ws.docTemplates.filter((t) => t.templateEverywhere || !ws.spaces.length || spaceOf(t.spaceId, ws.spaces) === ws.currentSpaceId);

  // The team's own templates first: a page somebody here wrote and marked
  // beats a starter nobody chose.
  const fromTemplate: MenuItem[] = [
    ...docTemplates.map((t) => ({ icon: emojiIcon(t.icon), label: t.title || 'Untitled', onSelect: () => { void ws.createFromPage(t.id); } })),
    ...templates.map((t, i) => ({
      icon: emojiIcon(t.icon),
      label: t.name,
      separatorBefore: i === 0 && docTemplates.length > 0,
      onSelect: () => { void ws.createFromTemplate(t); },
    })),
  ];
  const newItems: MenuItem[] = [
    { icon: FileText, label: 'Page', onSelect: () => { void ws.createPage(null); } },
    { icon: Shapes, label: 'Design', onSelect: () => { void ws.createDesign(); } },
    { icon: LayoutTemplate, label: 'From a template', items: fromTemplate },
    {
      icon: Upload,
      label: 'Import…',
      separatorBefore: true,
      // No folder: an import from here lands beside the other unfiled
      // documents, and the per-folder menu is where you say otherwise.
      onSelect: () => { pickImportFiles().then((f) => { if (f.length) ws.importFiles(f, null); }); },
    },
  ];

  const onResizeStart = (e: React.MouseEvent) => {
    e.preventDefault();
    dragging.current = true;
    const startX = e.clientX;
    const startW = ws.sidebarWidth;
    const onMove = (ev: MouseEvent) => {
      if (!dragging.current) return;
      ws.setSidebarWidth(Math.min(420, Math.max(220, startW + ev.clientX - startX)));
      force((n) => n + 1);
    };
    const onUp = () => {
      dragging.current = false;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  return (
    <aside
      className="mn-side relative flex h-full shrink-0 bg-surface max-md:!w-full"
      style={{ width: ws.sidebarWidth, maxWidth: '100%' }}
    >
      <div className="flex min-w-0 flex-1 flex-col">
      {/* workspace switcher, and the way to put the rail away. The « shows on
          hover like Notion's — the row is the first thing the eye lands on, so
          a control that lived here permanently would be the loudest thing in
          the rail. Always visible where there is no hover (touch). */}
      <div className="group/head flex h-[var(--mn-head-h)] shrink-0 items-center gap-1 px-2">
        <SpaceSwitcher
          fallbackLabel={activeWs.name}
          trigger={
            <button aria-label={`Space: ${space?.name ?? activeWs.name}`} className="group flex h-7 coarse:h-11 min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-left leading-5 transition-colors duration-120 hover:bg-hover">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center">
                {space ? <SpaceAvatar space={space} size={20} /> : <LogoMark size={16} />}
              </span>
              <span className="block h-5 min-w-0 flex-1 !self-center truncate text-sm font-semibold leading-5 text-ink">{space?.name ?? activeWs.name}</span>
              <ChevronDown size={16} className="shrink-0 text-faint opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 coarse:opacity-100" />
            </button>
          }
        />
        <IconButton
          icon={<PanelLeftClose size={16} />}
          label="Close sidebar"
          keys={[MOD_LABEL, '\\']}
          onClick={() => ws.setSidebarCollapsed(true)}
          className="mn-hover-reveal opacity-0 transition-opacity duration-120 group-hover/head:opacity-100"
        />
      </div>

      {/* primary nav — Search lives on the top bar now, where it acts on the
          whole workspace; this tree is a list of places to go. Settings is not
          one: it opens a dialog over wherever you already are, so it sits with
          the account it belongs to, in the footer. */}
      <div className="px-2 pt-2">
        <NavItem icon={<Home size={16} />} label="Home" active={ws.view === 'home'} onClick={ws.openHome} />
        <NavItem
          icon={<Inbox size={16} />}
          label="Inbox"
          alert={ws.unreadCount > 0}
          onClick={() => ws.setInboxOpen(true)}
          // accent-strong, not accent: white on #2383e2 is 4.0:1, and this is
          // 11px lettering inside a 16px pill.
          trailing={ws.unreadCount > 0 ? (
            <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-accent-fill px-1 text-3xs font-semibold text-white">
              {ws.unreadCount > 99 ? '99+' : ws.unreadCount}
            </span>
          ) : undefined}
        />
        <NavItem icon={<CheckSquare size={16} />} label="Tasks" active={ws.view === 'tasks'} onClick={ws.openTasks} />
        <NavItem icon={<Workflow size={16} />} label="Workflows" active={ws.view === 'workflows'} onClick={ws.openWorkflows} />
        {hasCalendar && (
          <NavItem icon={<CalendarDays size={16} />} label="Calendar" active={ws.view === 'calendar'} onClick={ws.openCalendar} />
        )}
        {/* Every page, filed or not, with Drive, tags and Trash on it. */}
        <NavItem icon={<Files size={16} />} label="Docs" active={ws.view === 'docs' || ws.view === 'drive'} onClick={ws.openAllDocs} />
        <Menu
          width={232}
          items={newItems}
          trigger={
            <button type="button" className="group flex h-7 coarse:h-11 w-full items-center gap-2 rounded-md px-2 text-sm leading-5 text-ink transition-colors duration-120 hover:bg-hover data-[state=open]:bg-hover">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center text-muted group-hover:text-ink"><Plus size={16} /></span>
              <span className="block h-5 min-w-0 flex-1 !self-center truncate leading-5 text-left">New</span>
            </button>
          }
        />
      </div>

      {/* scroll region */}
      <div className="scrollarea mt-4 flex-1 overflow-y-auto px-2 pb-2">
        {(favoriteFolderIds.length > 0 || favoriteIds.length > 0) && (
          <section className="mb-5">
            <CollapsibleSection collapsed={collapsed} onToggle={toggle} sectionKey="favorites" label="Favorites" count={favoriteFolderIds.length + favoriteIds.length}>
            <div className="space-y-px">
              <Capped>
                {[...favoriteFolderIds.map((id) => <FavoriteFolderRow key={`f${id}`} id={id} />),
                  ...favoriteIds.map((id) => <DocRow key={id} id={id} selectable={false} />)]}
              </Capped>
            </div>
            </CollapsibleSection>
          </section>
        )}

        {privateRootIds.length > 0 && (
          <section className="mb-5">
            <CollapsibleSection collapsed={collapsed} onToggle={toggle} sectionKey="private" label="Private" count={privateRootIds.length}>
              <PageTree roots={privateRootIds} />
            </CollapsibleSection>
          </section>
        )}

        {sharedRootIds.length > 0 && (
          <section className="mb-5">
            <CollapsibleSection collapsed={collapsed} onToggle={toggle} sectionKey="public" label="Public links" count={sharedRootIds.length}>
              <div className="space-y-px">
                <Capped>{sharedRootIds.map((id) => <DocRow key={id} id={id} />)}</Capped>
              </div>
            </CollapsibleSection>
          </section>
        )}

        {libraryRootIds.length > 0 && (
          <section className="mb-5">
            <CollapsibleSection collapsed={collapsed} onToggle={toggle} sectionKey="shared" label="Shared with me" count={libraryRootIds.length}>
              <PageTree roots={libraryRootIds} />
            </CollapsibleSection>
          </section>
        )}

        {/* The space you are in: its pins, databases, folders and designs.
            With no spaces at all (they failed to load) one unscoped section
            holds everything. */}
        <SpaceSection key={space?.id ?? ''} space={space ?? NO_SPACE} collapsed={collapsed} onToggle={toggle} />
      </div>

      {/* footer */}
      <div className="border-t border-line px-2 py-2">
        <div className="flex items-center gap-2 rounded-md px-1.5 py-1">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-3xs font-semibold text-white" style={{ background: av.color }}>{av.initials}</span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-ink">{auth.user?.name ?? 'User'}</p>
            <p className="truncate text-2xs text-faint">{auth.user?.role === 'admin' ? 'Admin' : `@${auth.user?.username ?? 'you'}`}</p>
          </div>
          {/* The two smallest targets in the chrome were here, hand-rolled at
              24px. IconButton is the same control the rail and the top bar use:
              28px, tooltip-labelled, and it already owns the danger tone that
              Log out was spelling out by hand. */}
          <IconButton icon={<Settings size={16} />} label="Settings" side="top" onClick={() => {
            // Settings replaces the phone drawer. Leaving both dialogs open
            // keeps the drawer's scroll lock after the sheet is dismissed.
            ws.setMobileDrawer(false);
            ws.setSettingsOpen(true);
          }} />
          <IconButton icon={<LogOut size={16} />} label="Log out" side="top" tone="danger" onClick={() => auth.logout()} />
        </div>
      </div>
      </div>

      <div onMouseDown={onResizeStart} className="group absolute right-0 top-0 h-full w-1 cursor-col-resize" role="separator" aria-label="Resize sidebar">
        <div className="absolute right-0 top-0 h-full w-px bg-line transition-colors group-hover:w-0.5 group-hover:bg-accent" />
      </div>
    </aside>
  );
}
