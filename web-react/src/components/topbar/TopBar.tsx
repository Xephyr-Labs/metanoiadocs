import {
  ALargeSmall,
  ArrowUpRight,
  ChevronLeft,
  BookOpen,
  ChevronDown,
  Cloud,
  Code2,
  Download,
  FileText,
  FileType,
  Folder,
  FolderOpen,
  Globe,
  History,
  Link2,
  ListChecks,
  Lock,
  Maximize2,
  MessageSquareText,
  Minimize2,
  Moon,
  MoreHorizontal,
  PanelLeft, Columns2,
  PanelRight,
  Pin,
  Printer,
  Volume2,
  CloudOff,
  Search,
  Share2,
  Sparkles,
  Star,
  Sun,
  Trash2,
  Type,
  Upload,
} from 'lucide-react';
import type { Page } from '../../lib/types';
import { folderChain } from '../../lib/folderPath';
import { avatarFor } from '../../lib/avatar';
import { usePresence } from '../../editor/presence';
import { relativeTime } from '../../lib/time';
import { useWorkspace } from '../../store/workspace';
import { cn } from '../../lib/cn';
import { MOD_LABEL } from '../../lib/hotkeys';
import { deadDocLink, showDoc, showFolder, showSection } from '../../lib/route';
import { spaceOf } from '../../lib/spaceTree';
import { useOpenCommentCount } from '../../editor/comments';
import { downloadDocx, downloadMarkdown, pickImportFiles, printDoc } from '../../lib/docFiles';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { useOnline } from '../../hooks/useOnline';
import { Button } from '../ui/Button';
import { PageIcon } from '../ui/PageIcon';
import { IconButton } from '../ui/IconButton';
import { Menu } from '../ui/Menu';
import { useMoveToFolder } from '../../hooks/useMoveToFolder';
import { useMoveToSpace } from '../../hooks/useMoveToSpace';
import { copyLink } from '../../lib/clipboard';
import { requestListen } from '../../lib/listenSignal';
import { useEffect, useReducer, useState } from 'react';
import { MakeTasksDialog } from '../editor/MakeTasksDialog';
import { SuggestTasksDialog } from '../editor/SuggestTasksDialog';
import { askAiReady } from '../../lib/meetingTasks';
import { calendarAvailable } from '../../lib/calendar';
import { docsApi } from '../../lib/docsApi';
import * as prefs from '../../lib/docPrefs';
import { ProjectIcon } from '../ui/ProjectIcon';
import { SpaceAvatar } from '../spaces/SpaceAvatar';
import { SpaceSwitcher, useCurrentSpace } from '../spaces/SpaceSwitcher';
import { EditModeSwitch } from './EditModeSwitch';

/** Google-Docs-style stack of everyone else currently in the open doc. */
function PresenceStack() {
  const people = usePresence();
  // One avatar per person, even when they have the doc open in several tabs.
  const unique = [...new Map(people.map((p) => [p.name, p])).values()];
  if (unique.length === 0) return null;
  const shown = unique.slice(0, 3);
  const extra = unique.length - shown.length;
  return (
    <div className="mr-0.5 flex items-center -space-x-1.5" aria-label={`Also here: ${unique.map((p) => p.name).join(', ')}`}>
      {shown.map((p) => (
        <span
          key={p.name}
          title={p.name}
          className="flex h-[22px] w-[22px] items-center justify-center rounded-full text-[9px] font-semibold leading-none text-white ring-2 ring-canvas"
          style={{ background: p.color }}
        >
          {avatarFor(p.name).initials}
        </span>
      ))}
      {extra > 0 && (
        <span
          title={unique.slice(3).map((p) => p.name).join(', ')}
          className="flex h-[22px] w-[22px] items-center justify-center rounded-full bg-surface text-3xs font-semibold text-muted ring-2 ring-canvas"
        >
          +{extra}
        </span>
      )}
    </div>
  );
}


/**
 * One step of the path in the bar, with the separator that precedes it.
 *
 * A slash rather than a chevron, and the same 12px for every step: the bar
 * says *where you are*, and the page under it is already saying *what this
 * is* in display type. The bar used to repeat that title — two headings, one
 * of them redundant.
 */
function Crumb({
  children, icon, current, onClick, keep,
}: {
  children: React.ReactNode;
  icon?: React.ReactNode;
  current?: boolean;
  onClick?: () => void;
  /** Never shrinks. The root is one short word, and a path that has lost its
   *  root reads as "/ 📄" — which is what happened at 1280 with the panel open. */
  keep?: boolean;
}) {
  const body = (
    <>
      {icon}
      <span className="truncate">{children}</span>
    </>
  );
  return (
    // Ancestors give up their width four times as fast as the current page,
    // so a long path squeezes "Marketing" to its icon before it cuts the title
    // of the page you are on to "Laun…".
    <span className={cn('flex items-center', keep ? 'shrink-0' : current ? 'min-w-[3rem]' : 'min-w-0 shrink-[4]')}>
      <span aria-hidden className="mx-0.5 shrink-0 select-none text-faint">/</span>
      {onClick && !current ? (
        <button
          type="button"
          onClick={onClick}
          className="flex min-w-0 items-center gap-1.5 rounded px-1.5 py-1 text-muted transition-colors duration-120 hover:bg-hover hover:text-ink"
        >
          {body}
        </button>
      ) : (
        <span
          aria-current={current ? 'page' : undefined}
          className={cn(
            'flex min-w-0 items-center gap-1.5 px-1.5 py-1',
            current ? 'font-medium text-ink' : 'text-muted',
          )}
        >
          {body}
        </span>
      )}
    </span>
  );
}

function ancestry(pages: Record<string, Page>, id: string): Page[] {
  const chain: Page[] = [];
  const seen = new Set<string>();
  let cur: Page | undefined = pages[id];
  // `seen` guards against a parent_id cycle (A→B→A) hanging the render.
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    chain.unshift(cur);
    cur = cur.parentId ? pages[cur.parentId] : undefined;
  }
  return chain;
}

export function TopBar() {
  const ws = useWorkspace();
  const online = useOnline();
  const openComments = useOpenCommentCount();
  // Home and project views keep currentPage around for "continue where you left
  // off", but the doc breadcrumb and doc actions must not follow them there.
  const page = ws.view === 'doc' && !deadDocLink(ws.pages, ws.currentPage?.id, ws.loading) ? ws.currentPage : null;
  const project = ws.view === 'project' ? ws.projects.find((p) => p.id === ws.activeProjectId) : null;
  const folder = ws.view === 'folder' && ws.activeFolderId ? ws.folders[ws.activeFolderId] : null;
  const pagePath = page ? ancestry(ws.pages, page.id) : [];
  // A page's folder is its top page's: sub-pages are filed under their parent,
  // not in a folder of their own. Without these crumbs a page opened from a
  // folder had no way back to it but the sidebar.
  const rootFolderId = pagePath.find((p) => p.folderId)?.folderId;
  const pageFolders = rootFolderId ? folderChain(ws.folders, rootFolderId) : [];
  // Every path starts at a space: a page, folder or database at its own, the
  // space page at itself, and Home, Tasks and All documents (which are cut to
  // the space you are in) at the switcher's.
  const spaceId = page ? page.spaceId : folder ? folder.spaceId : project ? project.space_id
    : ws.view === 'space' ? ws.activeSpaceId : (ws.currentSpaceId || undefined);
  const space = spaceId !== undefined && ws.spaces.length
    ? ws.spaces.find((s) => s.id === (ws.view === 'space' ? spaceId : spaceOf(spaceId, ws.spaces)))
    : undefined;
  const isMobile = useMediaQuery('(max-width: 767px)');
  const topLevel = ws.view === 'home' || ws.view === 'docs' || ws.view === 'tasks' || ws.view === 'projects';
  const currentSpace = useCurrentSpace();
  const compact = useMediaQuery('(max-width: 1023px)');
  const moveTo = useMoveToFolder(page?.id);
  // A task page moves with its database, never alone.
  const moveSpace = useMoveToSpace('doc', page?.kind === 'task' ? null : page?.id, page?.spaceId);
  // Read on every render rather than mirrored into state: the settings dialog
  // writes the same preference, and a mirror would leave this menu ticking the
  // opposite of what the document is actually doing until the bar remounted.
  // The bump is only to redraw after a write from here.
  const [, bump] = useReducer((n: number) => n + 1, 0);
  const [makeTasksOpen, setMakeTasksOpen] = useState(false);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [aiReady, setAiReady] = useState(false);
  // Both task entries belong to the calendar feature and are absent without it.
  const [calendarOn, setCalendarOn] = useState(false);
  useEffect(() => { askAiReady(docsApi.aiConfig).then(setAiReady); calendarAvailable().then(setCalendarOn); }, []);
  const canEditPage = page?.role === 'owner' || page?.role === 'editor';
  const font = prefs.docFont();
  const small = prefs.smallText();
  const chooseFont = (f: prefs.DocFont) => { prefs.setDocFont(f); bump(); };
  const toggleSmall = () => { prefs.setSmallText(!small); bump(); };

  // The rule under the bar is an inset shadow, not a border: a border sits
  // inside `h-11` and leaves a 43px content box, which puts every 28px control
  // at y=7.5 and every icon in it on a half pixel. The shadow draws the same
  // line without touching the box.
  return (
    <header className="mn-topbar sticky top-0 z-30 flex h-11 shrink-0 items-center gap-1 bg-canvas px-2.5 shadow-[inset_0_-1px_0_var(--line)]">
      {/* Prefer the actual previous view. Cold links have no workspace history. */}
      {isMobile && !topLevel && (
        <IconButton
          icon={<ChevronLeft size={22} />}
          label="Back"
          className="h-10 w-10"
          onClick={() => {
            if (history.state?.workspaceBack) { history.back(); return; }
            const parent = pagePath.at(-2);
            const folderId = pageFolders.at(-1)?.id;
            // Replace a cold link so the next Back cannot descend into it again.
            if (parent) showDoc(parent.id, { replace: true });
            else if (folderId) showFolder(folderId, { replace: true });
            else if (ws.view === 'project') showSection('tasks', true);
            else if (['calendar', 'workflows', 'space', 'notes', 'knowledge'].includes(ws.view)) showSection('home', true);
            else showSection('docs', true);
            window.dispatchEvent(new PopStateEvent('popstate'));
          }}
        />
      )}
      {!isMobile && ws.sidebarCollapsed && (
        <IconButton
          icon={<PanelLeft size={16} />}
          label="Open sidebar"
          keys={[MOD_LABEL, '\\']}
          onClick={() => {
            // On mobile the sidebar is a drawer (mobileDrawerOpen); toggling
            // sidebarCollapsed there would strand the button after a page open.
            ws.setSidebarCollapsed(false);
          }}
        />
      )}

      {/* A phone's top-level screens (the tab bar's Home, Docs and Tasks) lead
          with the space you are in, as Notion's app leads with the workspace:
          the tab bar already says which screen this is, and the drawer is two
          taps away from the switcher otherwise. */}
      {isMobile && topLevel && currentSpace ? (
        <div className="flex min-w-0 flex-1 items-center">
          <SpaceSwitcher
            fallbackLabel="Metanoia"
            width={260}
            trigger={
              <button
                type="button"
                aria-label={`Space: ${currentSpace.name}`}
                className="flex h-10 min-w-0 max-w-full items-center gap-2 rounded-lg px-2 text-left transition-colors duration-120 active:bg-hover"
              >
                <SpaceAvatar space={currentSpace} size={22} />
                <span className="min-w-0 truncate text-md font-semibold text-ink">{currentSpace.name}</span>
                <ChevronDown size={16} className="shrink-0 text-faint" />
              </button>
            }
          />
        </div>
      ) : (
      <nav aria-label="Breadcrumb" className="mn-crumbs flex min-w-0 flex-1 items-center overflow-hidden text-xs">
        {/* The space is the root of a path inside one; elsewhere the
            workspace is, and the way home. */}
        {space ? (
          <>
            <Crumb
              keep
              icon={<SpaceAvatar space={space} size={16} />}
              current={ws.view === 'space'}
              onClick={() => ws.openSpace(space.id)}
            >
              {space.name}
            </Crumb>
            {!space.joined && (
              <button
                type="button"
                onClick={() => { void ws.joinSpace(space.id); }}
                aria-label={`Join ${space.name}`}
                className="ml-0.5 shrink-0 rounded-md border border-line px-1.5 py-0.5 text-2xs font-medium text-muted transition-colors duration-120 hover:border-line-strong hover:text-ink"
              >
                Join
              </button>
            )}
          </>
        ) : (
          <Crumb onClick={ws.openHome} keep>Metanoia</Crumb>
        )}
        {page && pageFolders.map((f) => (
          <Crumb key={f.id} icon={<Folder size={14} className="text-faint" />} onClick={() => ws.openFolder(f.id)}>
            {f.name}
          </Crumb>
        ))}
        {page ? (
          pagePath.map((p, i, arr) => (
            <Crumb
              key={p.id}
              icon={<PageIcon icon={p.icon} size={14} />}
              current={i === arr.length - 1}
              onClick={() => ws.select(p.id)}
            >
              {p.title || 'Untitled'}
            </Crumb>
          ))
        ) : project ? (
          <Crumb icon={<ProjectIcon project={project} size={14} />} current>
            {project.name}
          </Crumb>
        ) : folder ? (
          // The folder's own page carries its full path; the bar just says
          // which folder you are in, the way it says which page.
          <Crumb icon={<FolderOpen size={14} className="text-faint" />} current>
            {folder.name}
          </Crumb>
        ) : ws.view === 'projects' ? (
          <Crumb current>Projects</Crumb>
        ) : ws.view === 'tasks' ? (
          <Crumb current>Tasks</Crumb>
        ) : ws.view === 'docs' ? (
          <Crumb current>All documents</Crumb>
        ) : ws.view === 'calendar' ? (
          <Crumb current>Calendar</Crumb>
        ) : ws.view === 'drive' ? (
          <Crumb current>Drive</Crumb>
        ) : ws.view === 'notes' || ws.view === 'knowledge' ? (
          <Crumb current>{ws.view === 'notes' ? 'Notes' : 'Knowledge'}</Crumb>
        ) : ws.view === 'workflows' ? (
          <Crumb current>Workflows</Crumb>
        ) : ws.view === 'home' ? (
          <Crumb current>Home</Crumb>
        ) : null}
      </nav>
      )}

      {/* Said once, on the bar, and only while it is true. A banner across the
          top would push every view down and back up again on a flaky
          connection; this keeps its place and changes what is in it.

          The claim is deliberately narrow. The page you have open is a Yjs
          document persisted in this browser, so typing into it is safe and it
          merges when the network comes back. Everything else — a board, a
          table, a comment — is a request that will fail, and saying "offline"
          rather than "you can work offline" is the difference between the two. */}
      {!online && (
        <span
          role="status"
          title="Edits to an open page are saved in this browser and sync when you reconnect. Boards, tables and comments need the network."
          className="mr-1.5 flex h-7 shrink-0 items-center gap-1.5 rounded-lg bg-hover px-2 text-2xs font-medium text-muted"
        >
          <CloudOff size={13} className="shrink-0 text-faint" />
          <span className="hidden sm:inline">Offline</span>
        </span>
      )}

      {/* Search belongs on the bar, not in the sidebar tree: it is an action on
          the whole workspace, and the tree is a list of places. */}
      <button
        type="button"
        onClick={() => ws.setPaletteOpen(true)}
        aria-label="Search"
        aria-keyshortcuts="Meta+K"
        className={cn(
          'group mr-1 flex h-7 shrink-0 items-center gap-1.5 rounded-lg border border-line bg-surface text-2xs text-muted',
          'transition-colors duration-120 ease-out hover:border-line-strong hover:text-ink',
          // With the side panel open the bar has ~700px for path + search +
          // actions; the search collapses to its icon so the path keeps its words.
          // A page's bar carries its own actions too, and the pill squeezed the
          // folder crumb to "M…" at 1440; ⌘K still opens it.
          isMobile && topLevel ? 'h-10 px-3 text-sm' : ws.rightPanel || page ? 'w-7 justify-center px-0' : 'w-7 justify-center px-0 sm:w-[188px] sm:justify-start sm:px-2',
        )}
      >
        <Search size={14} className="shrink-0 text-faint" />
        <span className={cn('flex-1 text-left', isMobile && topLevel ? 'inline' : ws.rightPanel || page ? 'hidden' : 'hidden sm:inline')}>Search</span>
        <kbd className={cn('shrink-0 font-sans text-3xs tracking-wide text-faint', ws.rightPanel || page ? 'hidden' : 'hidden sm:inline')}>{MOD_LABEL === '⌘' ? '⌘K' : 'Ctrl K'}</kbd>
      </button>

      {/* Non-doc views keep a small global cluster: Ask AI + theme. Without it
          the top-right is empty on Home (the sign-in landing view). */}
      {!page && (
        <div className="flex shrink-0 items-center gap-0.5 sm:border-l sm:border-line sm:pl-1.5">
          <IconButton
            icon={<Sparkles size={16} />}
            label="Ask AI"
            active={ws.rightPanel === 'ai'}
            onClick={() => ws.setRightPanel(ws.rightPanel === 'ai' ? null : 'ai')}
          />
          <IconButton
            className="hidden sm:inline-flex"
            icon={ws.theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
            label={ws.theme === 'dark' ? 'Light mode' : 'Dark mode'}
            keys={[MOD_LABEL, 'J']}
            onClick={ws.toggleTheme}
          />
        </div>
      )}

      {page && (
        <div className="flex shrink-0 items-center gap-0.5 sm:border-l sm:border-line sm:pl-1.5">
          {/* lg, not md: between 768 and 1024 with the side panel open, this
              cluster was squeezing the breadcrumb to its first letter. The
              save time is the least important thing on the bar. */}
          <span className="mr-1 hidden items-center gap-1 text-2xs text-faint lg:flex">
            <Cloud size={14} /> Edited {relativeTime(page.updatedAt)}
          </span>
          <PresenceStack />
          <EditModeSwitch page={page} />
          {page.kind !== 'design' && <IconButton className="hidden md:inline-flex" label="Split view" icon={<Columns2 size={16} />}
            active={ws.splitId === page.id} onClick={() => {
              ws.setRightPanel(null);
              ws.setSplitId(ws.splitId ? null : page.id);
            }} />}
          {page.role === 'owner' ? (
            <Menu
              align="end"
              width={248}
              items={[
                { icon: Globe, label: 'Team · everyone in the workspace', onSelect: () => ws.setVisibility(page.id, 'team') },
                { icon: Lock, label: 'Private · only you', onSelect: () => ws.setVisibility(page.id, 'private') },
              ]}
              trigger={
                // Off the bar on a phone, where it pushed the page title down
                // to its first letter; the ⋯ menu carries it there.
                <button className="hidden h-7 items-center gap-1.5 rounded-md px-2 text-sm font-medium text-muted transition-colors hover:bg-hover sm:flex">
                  {page.visibility === 'private' ? <Lock size={14} /> : <Globe size={14} />}
                  <span className="hidden lg:inline">{page.visibility === 'private' ? 'Private' : 'Team'}</span>
                  <ChevronDown size={14} className="hidden text-faint sm:block" />
                </button>
              }
            />
          ) : (
            <span className="hidden h-7 items-center gap-1.5 px-2 text-sm text-faint sm:flex" title="Visibility (owner controls this)">
              {page.visibility === 'private' ? <Lock size={14} /> : <Globe size={14} />}
              <span className="hidden sm:inline">{page.visibility === 'private' ? 'Private' : 'Team'}</span>
            </span>
          )}
          <Button variant="ghost" size="sm" onClick={() => ws.setShareOpen(true)} className="hidden lg:inline-flex">
            Share
          </Button>
          {/* On a phone the title needs the room; the ⋯ menu carries this. */}
          <IconButton
            className="hidden sm:inline-flex"
            icon={<Sparkles size={16} />}
            label="Chat with this page"
            active={ws.rightPanel === 'ai'}
            onClick={() => ws.setRightPanel(ws.rightPanel === 'ai' ? null : 'ai')}
          />
          {/* The count is the whole point: without it, an open thread is
              invisible until someone thinks to look in the panel. */}
          <span className="relative inline-flex">
            <IconButton
              icon={<MessageSquareText size={16} />}
              label={openComments ? `Comments (${openComments} open)` : 'Comments'}
              active={ws.rightPanel === 'comments'}
              onClick={() => ws.setRightPanel(ws.rightPanel === 'comments' ? null : 'comments')}
            />
            {openComments > 0 && (
              <span className="pointer-events-none absolute -right-0.5 -top-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-accent-fill px-1 text-3xs font-semibold tabular-nums text-white ring-2 ring-canvas">
                {openComments}
              </span>
            )}
          </span>
          <IconButton
            className="hidden sm:inline-flex"
            icon={<Star size={16} className={cn(page.favorite && 'fill-amber-400 text-amber-400')} />}
            label={page.favorite ? 'Remove from Favorites' : 'Add to Favorites'}
            onClick={() => ws.toggleFavorite(page.id)}
          />
          <IconButton
            className="hidden sm:inline-flex"
            icon={ws.theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
            label={ws.theme === 'dark' ? 'Light mode' : 'Dark mode'}
            keys={[MOD_LABEL, 'J']}
            onClick={ws.toggleTheme}
          />
          <IconButton
            className="hidden sm:inline-flex"
            icon={<PanelRight size={16} />}
            label="Side panel"
            active={!!ws.rightPanel}
            onClick={() => ws.setRightPanel(ws.rightPanel ? null : 'outline')}
          />
          <Menu
            align="end"
            items={[
              // Share leaves the bar below lg (see the Edited note above); it
              // has to be somewhere, and this menu is where the bar's
              // overflow already lives.
              ...(!isMobile && compact ? [{ icon: Share2, label: 'Share', onSelect: () => ws.setShareOpen(true) }] : []),
              // On phones the toolbar icons collapse in here so the bar isn't crammed.
              ...(isMobile ? [
                { icon: Share2, label: 'Share', onSelect: () => ws.setShareOpen(true) },
                ...(page.role === 'owner' ? [page.visibility === 'private'
                  ? { icon: Globe, label: 'Make visible to the team', onSelect: () => ws.setVisibility(page.id, 'team') }
                  : { icon: Lock, label: 'Make private', onSelect: () => ws.setVisibility(page.id, 'private') }] : []),
                { icon: Star, label: page.favorite ? 'Remove from Favorites' : 'Add to Favorites', onSelect: () => ws.toggleFavorite(page.id) },
                { icon: ws.theme === 'dark' ? Sun : Moon, label: ws.theme === 'dark' ? 'Light mode' : 'Dark mode', onSelect: ws.toggleTheme },
                { icon: PanelRight, label: 'Outline & details', onSelect: () => ws.setRightPanel(ws.rightPanel ? null : 'outline') },
              ] : []),
              // The chat opens with this page already attached, so the menu
              // entry and the toolbar button say the same thing.
              { icon: Sparkles, label: 'Chat with this page', onSelect: () => ws.setRightPanel('ai') },
              // Reads the selected text, or the whole page when none is selected.
              ...(page.kind === 'design' || ws.view !== 'doc' ? [] : [{ icon: Volume2, label: 'Listen', onSelect: requestListen }]),
              // Favorites are per person; a pin puts it on the team's shelf.
              { icon: Pin, label: page.pinned ? 'Unpin for everyone' : 'Pin for everyone', separatorBefore: true, onSelect: () => ws.togglePin(page.id) },
              { icon: Link2, label: 'Copy link', onSelect: () => { copyLink(location.href); } },
              { icon: History, label: 'Version history', onSelect: () => ws.openHistory(page.id) },
              ...(calendarOn && canEditPage && page.kind !== 'design'
                ? [
                  { icon: ListChecks, label: 'Make tasks from to-dos', onSelect: () => setMakeTasksOpen(true) },
                  ...(aiReady ? [{ icon: Sparkles, label: 'Suggest tasks (Ask AI)', onSelect: () => setSuggestOpen(true) }] : []),
                ]
                : []),
              { icon: ArrowUpRight, label: 'Open in new tab', onSelect: () => window.open(location.href, '_blank') },
              // How the page reads. A canvas has no measure and no body text, so
              // the three reading controls are page-mode only.
              ...(page.kind === 'design' ? [] : [
                {
                  icon: Type,
                  label: 'Font',
                  separatorBefore: true,
                  items: [
                    { icon: Type, label: 'Default', checked: font === 'default', onSelect: () => chooseFont('default') },
                    { icon: BookOpen, label: 'Serif', checked: font === 'serif', onSelect: () => chooseFont('serif') },
                    { icon: Code2, label: 'Mono', checked: font === 'mono', onSelect: () => chooseFont('mono') },
                  ],
                },
                { icon: ALargeSmall, label: 'Small text', checked: small, keepOpen: true, onSelect: toggleSmall },
                {
                  icon: ws.fullWidth ? Minimize2 : Maximize2,
                  label: 'Full width',
                  checked: ws.fullWidth,
                  keepOpen: true,
                  onSelect: () => ws.setFullWidth(!ws.fullWidth),
                },
              ]),
              {
                icon: Upload,
                // "Import" alone read as "put a file into this page", which is
                // not what it does — every import is its own new page. Say the
                // destination, so nobody makes a blank page to import into. An
                // unfiled page has no folder to name, so it says the other true
                // half instead of naming one that isn't there.
                label: page.folderId ? 'Import into this folder' : 'Import as a new page',
                // Files land in the folder this page is filed under, which is
                // the one thing the sidebar's own import can't know. Unlike the
                // reading controls above, this has nothing to do with how the
                // page renders — a canvas can be filed beside documents too.
                // It opens the files group; Export closes it.
                separatorBefore: true,
                onSelect: () => { pickImportFiles().then((f) => { if (f.length) ws.importFiles(f, page.folderId, page.spaceId ?? undefined); }); },
              },
              // One row instead of three: the formats belong together and this
              // menu already carries everything else a page can do.
              // A design is a canvas: docx, markdown and the print stylesheet all
              // render its (empty) page mode, so the export that means anything
              // lives on the canvas bar instead.
              ...(page.kind === 'design' ? [] : [{
                icon: Download,
                label: 'Export',
                items: [
                  { icon: FileType, label: 'Word (.docx)', onSelect: () => downloadDocx(page.id) },
                  { icon: FileText, label: 'Markdown (.md)', onSelect: () => downloadMarkdown(page.id) },
                  { icon: Printer, label: 'PDF', onSelect: () => printDoc(page.id) },
                ],
              }]),
              ...(moveTo ? [{ ...moveTo, separatorBefore: true }] : []),
              ...(moveSpace ? [{ ...moveSpace, separatorBefore: !moveTo }] : []),
              { icon: Trash2, label: 'Move to Trash', danger: true, separatorBefore: true, onSelect: () => ws.deletePage(page.id) },
            ]}
            trigger={<span><IconButton icon={<MoreHorizontal size={16} />} label={isMobile ? "Page actions" : "More"} /></span>}
          />
          <MakeTasksDialog docId={page.id} open={makeTasksOpen} onOpenChange={setMakeTasksOpen} />
          <SuggestTasksDialog docId={page.id} open={suggestOpen} onOpenChange={setSuggestOpen} />
        </div>
      )}
    </header>
  );
}
