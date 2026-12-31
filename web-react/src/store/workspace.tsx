import { ImportPreview } from '../components/ImportPreview';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { onlyInNotes } from '../lib/notes';
import { docsApi, type DocPropRow, type DocRow, type FolderRow } from '../lib/docsApi';
import * as prefs from '../lib/docPrefs';
import { tasksApi, type ProjectRow } from '../lib/tasksApi';
import { spacesApi, type MoveType, type SpaceRow } from '../lib/spacesApi';
import { currentSpaceFrom, groupBySpace, pageSiblings, spaceOf } from '../lib/spaceTree';
import { setPendingSeed } from '../editor/pendingSeed';
import { toast } from '../lib/toast';
import { MAX_ARCHIVE_BYTES, MAX_IMPORT_BYTES, archiveKindOf } from '../lib/docFiles';
import { readSection, showSection, restoreListPosition, readRoute, showDatabase, showDoc, showFolder, showHome, showSpace } from '../lib/route';
import { folderChain } from '../lib/folderPath';
import { useDocSaveTick } from '../lib/docSignal';
import { placeAt } from '../lib/reorder';
import { keepExpanded, nestByParent } from '../lib/pageTree';
import type { Template } from '../data/templates';
import type { EditorMode, Folder, Page, PageId, Tag, Verification } from '../lib/types';

export type RightTab = 'intel' | 'comments' | 'outline' | 'details' | 'ai';

/** Which surface fills the main column. Cheaper than a router for five screens. */
export type View = 'home' | 'doc' | 'project' | 'folder' | 'projects' | 'tasks' | 'docs' | 'space' | 'calendar' | 'drive' | 'workflows' | 'notes' | 'knowledge';
/** Where '/' leads. Inside a chat's side panel people come for a document, so it is the list of them. */
const START_VIEW: View = window.self !== window.top ? 'docs' : 'home';

/** What one space's section in the sidebar draws. */
export interface SpaceTree {
  pinnedIds: PageId[];
  pinnedFolderIds: string[];
  folderRootIds: string[];
  unfiledIds: PageId[];
  designIds: PageId[];
}

interface WorkspaceState {
  view: View;
  activeProjectId: string | null;
  activeFolderId: string | null;
  openHome: () => void;
  /** Every project's work in one filterable list. */
  openTasks: () => void;
  openProjects: () => void;
  /** Every page in one list — the way back to one nobody filed. */
  openAllDocs: () => void;
  /** Your own Google Calendar: day, week and month. */
  openCalendar: () => void;
  openWorkflows: () => void;
  openDrive: () => void;
  /** `taskId` opens that task's panel once the board is up — how a page gets
   *  back to the task it belongs to. */
  openProject: (id: string, taskId?: string, viewId?: string) => void;
  /** Make a task in a database and open its panel. The palette's "New task",
   *  and the capture box's landing path. Resolves to the new task's id. */
  createTaskIn: (projectId: string) => Promise<string | null>;
  /** The view a /db/<id>/<view> link named, until ProjectView takes it. */
  pendingViewId: string | null;
  clearPendingView: () => void;
  /** The task openProject was asked to open, read and cleared by ProjectView. */
  pendingTaskId: string | null;
  clearPendingTask: () => void;
  /** Show a folder's contents in the main column — where a /f/<id> link lands. */
  openFolder: (id: string) => void;
  /** A space's overview — where a /s/<id> link and its breadcrumb land. */
  activeSpaceId: string | null;
  openSpace: (id: string) => void;
  projects: ProjectRow[];
  refreshProjects: () => Promise<void>;
  /** Every space, joined or not, in sidebar order. */
  spaces: SpaceRow[];
  refreshSpaces: () => Promise<void>;
  /** Moves the item and its whole tree, then reloads pages, folders and projects.
   *  Resolves false (with a toast) when the server refuses. */
  moveToSpace: (type: MoveType, id: string, spaceId: string) => Promise<boolean>;
  joinSpace: (id: string) => Promise<void>;
  leaveSpace: (id: string) => Promise<void>;
  /** Null (with a toast) when the server refuses. */
  createSpace: (input: { name: string; description?: string; memberIds?: string[] }) => Promise<SpaceRow | null>;
  /** The sidebar's lists, one set per joined space, in `spaces` order. */
  spaceTrees: Map<string, SpaceTree>;
  /** The space you are in (the switcher's). The sidebar, Home, Tasks and
   *  search are cut to it. '' only while no spaces have loaded. */
  currentSpaceId: string;
  switchSpace: (id: string) => void;

  pages: Record<PageId, Page>;
  folders: Record<string, Folder>;
  folderRootIds: string[];
  unfiledIds: PageId[];
  rootIds: PageId[];
  workspaceRootIds: PageId[];
  privateRootIds: PageId[];
  sharedRootIds: PageId[];
  libraryRootIds: PageId[];
  favoriteIds: PageId[];
  favoriteFolderIds: string[];
  recentIds: PageId[];
  allTags: Tag[];
  /** Tags the page list is narrowed to. Empty means no tag filter is open. */
  tagFilter: string[];
  unreadCount: number;
  refreshUnread: () => void;
  markInboxRead: () => void;
  /** Pinned for the whole workspace - everyone sees these, unlike favorites. */
  pinnedIds: PageId[];
  pinnedFolderIds: string[];
  togglePin: (id: PageId) => void;
  toggleFolderPin: (id: string) => void;
  /** Page property definitions, workspace-wide. */
  docProps: DocPropRow[];
  /** Write one page's value for one property; null is stored, not dropped. */
  setPageProp: (id: PageId, propId: string, value: unknown) => Promise<void>;
  /** Take a property off one page, leaving the definition alone. */
  clearPageProp: (id: PageId, propId: string) => Promise<void>;
  createDocProp: (label: string, type: string) => Promise<DocPropRow>;
  patchDocProp: (propId: string, body: Record<string, unknown>) => Promise<void>;
  deleteDocProp: (propId: string) => Promise<void>;
  currentId: PageId | null;
  currentPage: Page | null;
  /** The document whose version history is open, or null. Full-screen, so it is
   *  its own piece of state rather than a right-panel tab. */
  historyDocId: PageId | null;
  openHistory: (id: PageId) => void;
  closeHistory: () => void;
  loading: boolean;
  error: string | null;
  workspaceId: string;

  sidebarCollapsed: boolean;
  /** The tree beside the rail is put away and only the icons are left. Distinct
   *  from sidebarCollapsed, which takes the whole column including the rail. */
  sidebarWidth: number;
  mobileDrawerOpen: boolean;
  rightPanel: RightTab | null;
  paletteOpen: boolean;
  shareOpen: boolean;
  settingsOpen: boolean;
  trashOpen: boolean;
  inboxOpen: boolean;
  /** The `?` sheet. Its own flag rather than a right-panel tab: it is read
   *  over whatever you were doing and dismissed. */
  shortcutsOpen: boolean;
  /** The one-line capture box, opened with `n` over whatever is on screen. */
  openPersonal: (view: 'notes' | 'knowledge', projectId?: string) => void;
  quickNote: boolean;
  setQuickNote: (open: boolean) => void;
  splitId: string | null;
  setSplitId: (id: string | null) => void;
  captureOpen: boolean;
  mode: EditorMode;
  fullWidth: boolean;
  theme: 'light' | 'dark';

  refresh: () => Promise<void>;
  select: (id: PageId) => void;
  toggleExpand: (id: PageId) => void;
  setNoteColor: (id: PageId, color: string) => Promise<void>;
  toggleFavorite: (id: PageId) => void;
  toggleLove: (id: PageId) => void;
  /** Put a page's new verification (from docsApi.verify / unverify) in the sidebar's copy. */
  setVerification: (id: PageId, v: Verification) => void;
  toggleFolderFavorite: (id: string) => void;
  setVisibility: (id: PageId, visibility: 'team' | 'private') => void;
  rename: (id: PageId, title: string) => void;
  applyTitleFromEditor: (id: PageId, title: string) => void;
  createPage: (folderId: string | null, spaceId?: string) => Promise<PageId | null>;
  /** A design is a page that opens on the canvas. Same everything else. */
  createDesign: (spaceId?: string) => Promise<PageId | null>;
  designIds: PageId[];
  movePage: (id: PageId | PageId[], folderId: string | null) => Promise<void>;
  createChildPage: (parentId: PageId) => Promise<PageId | null>;
  reorderPage: (dragId: PageId, targetId: PageId, place: 'before' | 'after') => Promise<void>;
  linkPage: (parentId: PageId, childId: PageId) => Promise<void>;
  reorderFolder: (dragId: string, targetId: string, place: 'before' | 'after') => Promise<void>;
  moveFolder: (id: string, parentId: string | null) => Promise<void>;
  createFolder: (parentId: string | null, spaceId?: string) => Promise<string | null>;
  renameFolder: (id: string, name: string) => Promise<void>;
  setFolderColor: (id: string, color: string) => void;
  setIcon: (id: PageId, icon: string) => void;
  toggleFolder: (id: string) => void;
  deleteFolder: (id: string) => Promise<void>;
  createFromTemplate: (t: Template, spaceId?: string) => Promise<PageId | null>;
  /** The workspace's own templates — ordinary pages somebody marked. */
  docTemplates: Page[];
  /** A new page carrying a template page's body, copied block for block. */
  createFromPage: (templateId: PageId, spaceId?: string) => Promise<PageId | null>;
  /** Mark a page as a template, or stop. */
  setTemplate: (id: PageId, on: boolean) => Promise<void>;
  importFiles: (files: File[], folderId: string | null, spaceId?: string) => Promise<PageId | null>;
  deletePage: (id: PageId) => void;
  restorePage: (id: PageId, open?: boolean) => Promise<void>;
  refreshTags: () => Promise<void>;
  addTagToPage: (id: PageId, body: { tagId?: string; name?: string; color?: string }) => Promise<void>;
  removeTagFromPage: (id: PageId, tagId: string) => Promise<void>;
  /** Destroy a tag everywhere. Admin-only server-side; resolves to the error
   *  text when it is refused, so the caller can say why. */
  deleteTag: (tagId: string) => Promise<string | null>;
  setTagFilter: (tagIds: string[]) => void;

  setSidebarCollapsed: (v: boolean) => void;
  setSidebarWidth: (w: number) => void;
  setMobileDrawer: (v: boolean) => void;
  setRightPanel: (t: RightTab | null) => void;
  setPaletteOpen: (v: boolean) => void;
  setShareOpen: (v: boolean) => void;
  setSettingsOpen: (v: boolean) => void;
  setTrashOpen: (v: boolean) => void;
  setInboxOpen: (v: boolean) => void;
  setShortcutsOpen: (v: boolean) => void;
  setCaptureOpen: (v: boolean) => void;
  setMode: (m: EditorMode) => void;
  setFullWidth: (v: boolean) => void;
  toggleTheme: () => void;
}

const Ctx = createContext<WorkspaceState | null>(null);

function buildPages(rows: DocRow[]): Record<PageId, Page> {
  const map: Record<PageId, Page> = {};
  for (const r of rows) {
    map[r.id] = {
      id: r.id,
      title: r.title || 'Untitled',
      icon: r.icon || '📄',
      parentId: r.parent_id,
      folderId: r.folder_id ?? null,
      position: r.position,
      shared: !!r.shared,
      favorite: !!r.favorite,
      pinned: !!r.pinned,
      unseen: !!r.unseen,
      lastVisitedAt: r.my_last_at ?? null,
      noteColor: r.note_color ?? undefined,
      noteExcerpt: r.note_excerpt ?? undefined,
      isTemplate: !!r.is_template,
      templateEverywhere: !!r.template_everywhere,
      role: r.role,
      teamRole: r.team_role ?? 'editor',
      visibility: r.visibility === 'private' ? 'private' : 'team',
      kind: r.kind === 'design' ? 'design' : r.kind === 'task' ? 'task' : 'doc',
      updatedByName: r.updated_by_name ?? null,
      updatedByKind: r.updated_by_kind === 'agent' ? 'agent' : 'person',
      updatedVia: r.updated_via === 'ai' ? 'ai' : 'human',
      updatedAt: r.updated_at,
      createdByName: r.created_by_name ?? null,
      createdAt: r.created_at ?? null,
      verify: r.verify ?? { state: 'unverified' },
      loveCount: r.love_count ?? 0,
      loved: !!r.loved,
      linkCount: r.link_count ?? 0,
      tags: r.tags ?? [],
      props: r.props ?? {},
      spaceId: r.space_id ?? null,
      children: [],
  };
  }
  // A page nested under another one hangs there and nowhere else — the rest of
  // the sidebar reads `parentId` to decide that, so a parent that is not in this
  // list (trashed, or private to someone else) has its children handed back to
  // the top level here rather than every caller having to check.
  const ordered = Object.values(map).sort(byOrder);
  const { roots, childrenOf } = nestByParent(ordered);
  for (const id of roots) map[id].parentId = null;
  for (const [parentId, childIds] of childrenOf) map[parentId].children = childIds;
  return map;
}

const byOrder = (a: Page, b: Page) => a.position - b.position || a.title.localeCompare(b.title);

function buildFolders(rows: FolderRow[], expanded: Set<string>, pages: Record<PageId, Page>): Record<string, Folder> {
  const map: Record<string, Folder> = {};
  for (const row of rows) {
    map[row.id] = {
      id: row.id,
      name: row.name,
      color: row.color || 'gray',
      parentId: row.parent_id,
      position: row.position,
      documentIds: [],
      children: [],
      expanded: expanded.has(row.id),
      favorite: !!row.favorite,
      pinned: !!row.pinned,
      spaceId: row.space_id ?? null,
    };
  }
  // Same comparator as unfiledIds below, so a page keeps its place when it is
  // dragged from a folder to the top level. Position is what drag-reorder
  // writes; title only breaks ties among pages nobody has ordered yet.
  for (const page of Object.values(pages).sort(byOrder)) {
    if (page.parentId) continue;
    if (page.folderId && map[page.folderId]) map[page.folderId].documentIds.push(page.id);
  }
  for (const row of [...rows].sort((a, b) => a.position - b.position || a.name.localeCompare(b.name))) {
    if (row.parent_id && map[row.parent_id]) map[row.parent_id].children.push(row.id);
  }
  return map;
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [pages, setPages] = useState<Record<PageId, Page>>({});
  const [folders, setFolders] = useState<Record<string, Folder>>({});
  const [currentId, setCurrentId] = useState<PageId | null>(null);
  const [loading, setLoading] = useState(true);
  // Bumped on back/forward. Who is showing what can hang on the address itself
  // (deadDocLink), and going back from a dead link to the page still open
  // underneath changes no other state, so nothing re-rendered off the
  // "isn't here" screen.
  const [routeTick, setRouteTick] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const pagesRef = useRef(pages);
  pagesRef.current = pages;
  const foldersRef = useRef(folders);
  foldersRef.current = folders;
  const bootstrapped = useRef(false);

  const [workspaceId] = useState('ws-metanoia');
  // Sign-in lands on the dashboard, never inside a document. currentId is still
  // restored below so Home can offer "continue where you left off".
  const [view, setView] = useState<View>(() => readSection() ?? START_VIEW);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [pendingTaskId, setPendingTaskId] = useState<string | null>(null);
  const [activeViewId, setActiveViewId] = useState<string | null>(null);
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [spaces, setSpaces] = useState<SpaceRow[]>([]);
  const spacesRef = useRef(spaces);
  spacesRef.current = spaces;
  // Remembered per browser, like the sidebar's folds; resolved against the
  // live list so a space you left or that was deleted is never "current".
  const [storedSpaceId, setStoredSpaceId] = useState<string | null>(() => {
    try { return localStorage.getItem('mn-space'); } catch { return null; }
  });
  const currentSpaceId = useMemo(() => currentSpaceFrom(storedSpaceId, spaces), [storedSpaceId, spaces]);
  // Something made without saying where lands in the space you are in. The
  // server still lets a parent page or a folder decide first.
  const currentSpaceRef = useRef(currentSpaceId);
  currentSpaceRef.current = currentSpaceId;
  const storedSpaceRef = useRef(storedSpaceId);
  storedSpaceRef.current = storedSpaceId;
  // Settles with the first space list (null if it failed), so something made
  // in the moment before it arrives still lands in your remembered space
  // rather than the default.
  const firstSpaces = useRef<{ done: Promise<SpaceRow[] | null>; settle: (rows: SpaceRow[] | null) => void } | null>(null);
  if (!firstSpaces.current) {
    let settle: (rows: SpaceRow[] | null) => void = () => {};
    const done = new Promise<SpaceRow[] | null>((r) => { settle = r; });
    firstSpaces.current = { done, settle };
  }
  const here = async (spaceId?: string): Promise<string | undefined> => {
    if (spaceId) return spaceId;
    if (currentSpaceRef.current) return currentSpaceRef.current;
    // Never hold a create hostage: after 5s the server picks (the default).
    const rows = await Promise.race([firstSpaces.current!.done, new Promise<null>((r) => setTimeout(() => r(null), 5000))]);
    return (rows && currentSpaceFrom(storedSpaceRef.current, rows)) || undefined;
  };
  const switchSpace = useCallback((id: string) => {
    setStoredSpaceId(id);
    try { localStorage.setItem('mn-space', id); } catch { /* private window */ }
  }, []);
  // Filled in below, once the per-space lists are derived; reorderPage reads it.
  const spaceTreesRef = useRef(new Map<string, SpaceTree>());
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(260);
  const [mobileDrawerOpen, setMobileDrawer] = useState(false);
  const [rightPanel, setRightPanel] = useState<RightTab | null>(null);
  const [activeFolderId, setActiveFolderId] = useState<string | null>(null);
  const [activeSpaceId, setActiveSpaceId] = useState<string | null>(null);
  const [historyDocId, setHistoryDocId] = useState<PageId | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);
  const [inboxOpen, setInboxOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [quickNote, setQuickNote] = useState(false);
  const openPersonal = useCallback((section: 'notes' | 'knowledge', projectId?: string) => {
    setView(section);
    setMobileDrawer(false);
    showSection(section);
    if (projectId) history.replaceState(history.state, '', '/?view=knowledge&project=' + encodeURIComponent(projectId));
  }, []);
  const [splitId, setSplitId] = useState<string | null>(null);
  useEffect(() => setSplitId(null), [currentId, view]);
  const [captureOpen, setCaptureOpen] = useState(false);
  const [allTags, setAllTags] = useState<Tag[]>([]);
  const [tagFilter, setTagFilter] = useState<string[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  // Page property definitions are workspace-wide, so they load once with the
  // rest of the boot payload rather than per page.
  const [docProps, setDocProps] = useState<DocPropRow[]>([]);
  const [mode, setMode] = useState<EditorMode>('page');
  // Remembered across sessions: someone who widens the measure means it for
  // more than the page they happened to be on.
  const [fullWidth, setFullWidthState] = useState(prefs.fullWidth);
  const setFullWidth = useCallback((v: boolean) => {
    setFullWidthState(v);
    prefs.setFullWidthStored(v);
  }, []);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const stored = localStorage.getItem('mn-theme');
    if (stored === 'dark' || stored === 'light') return stored;
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    localStorage.setItem('mn-theme', theme);
  }, [theme]);

  const folderExpandedRef = useRef<Set<string>>(new Set());

  const applyRows = useCallback((rows: DocRow[], folderRows: FolderRow[]) => {
    const next = buildPages(rows);
    const nextFolders = buildFolders(folderRows, folderExpandedRef.current, next);
    setPages((prev) => keepExpanded(prev, next));
    setFolders(nextFolders);
    setCurrentId((cur) => {
      // A /d/<id> address is a deliberate destination and outranks whatever was
      // open last — it is how a shared link, a block link and the back button
      // all arrive. Ahead of `cur` too: a link to a page this list did not have
      // yet (made or shared since it loaded) arrives before the list does.
      const routed = readRoute().docId;
      if (routed && next[routed]) return routed;
      if (cur && next[cur]) return cur;
      const last = localStorage.getItem('mn-last-doc');
      if (last && next[last]) return last;
      return rows[0]?.id ?? null;
    });
  }, []);

  // Arriving on a page or folder link opens it rather than the dashboard.
  useEffect(() => {
    const { docId, folderId, spaceId, projectId, viewId, taskId } = readRoute();
    if (docId) setView('doc');
    else if (folderId) { setActiveFolderId(folderId); setView('folder'); }
    else if (spaceId) { setActiveSpaceId(spaceId); setView('space'); }
    else if (projectId) { setActiveProjectId(projectId); setActiveViewId(viewId); setPendingTaskId(taskId); setView('project'); }
  }, []);

  useEffect(() => restoreListPosition(), [routeTick, view, activeFolderId]);

  // Back/forward. The address is the source of truth here — this is the one
  // path where the URL changes without select() having been called.
  useEffect(() => {
    const onPop = () => {
      setRouteTick((t) => t + 1);
      const { docId, folderId, spaceId, projectId, viewId, taskId } = readRoute();
      if (docId) {
        setCurrentId((cur) => (pagesRef.current[docId] ? docId : cur));
        setView('doc');
        // Not in the list loaded at sign-in: maybe new since. Ask again before
        // the page says it isn't there; applyRows opens it if it is.
        if (!pagesRef.current[docId]) {
          setLoading(true);
          Promise.all([docsApi.list(), docsApi.folders().catch(() => [])])
            .then(([rows, folderRows]) => applyRows(rows, folderRows))
            .catch(() => {})
            .finally(() => setLoading(false));
        }
      } else if (folderId) {
        setActiveFolderId(folderId);
        setView('folder');
      } else if (spaceId) {
        setActiveSpaceId(spaceId);
        setView('space');
      } else if (projectId) {
        setActiveProjectId(projectId);
        setActiveViewId(viewId);
        setPendingTaskId(taskId);
        setView('project');
      } else {
        setView(readSection() ?? START_VIEW);
      }
      // A version-history takeover is tied to the page underneath it; going
      // back should leave it, not strand it over whatever loads next.
      setHistoryDocId(null);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [applyRows]);

  const refresh = useCallback(async () => {
    const [rows, folderRows] = await Promise.all([docsApi.list(), docsApi.folders().catch(() => [])]);
    applyRows(rows, folderRows);
  }, [applyRows]);

  // A save can change what the sidebar shows — a renamed title, a page nested
  // from inside the editor. The editor has announced its saves on a debounce all
  // along and nothing was listening; this is that listener. Guarded on the tick
  // so it doesn't fire a second list fetch on mount, on top of the one the
  // bootstrap already does.
  const saveTick = useDocSaveTick();
  useEffect(() => {
    // Swallowed on purpose, unlike the mutations below: this is the refresh
    // itself failing, there is no optimistic state to reconcile, and a save
    // fires this on a debounce — reporting it would toast on every hiccup.
    if (saveTick) refresh().catch(() => {});
  }, [saveTick, refresh]);

  // Initial load. Brand-new accounts have no docs -> seed a first page so the
  // workspace is never empty on first sign-in.
  useEffect(() => {
    if (bootstrapped.current) return;
    bootstrapped.current = true;
    (async () => {
      try {
        let rows = await docsApi.list();
        if (rows.length === 0) {
          await docsApi.create({ title: 'Getting Started', icon: '👋' });
          rows = await docsApi.list();
        }
        applyRows(rows, await docsApi.folders().catch(() => []));
        refreshTags();
        refreshUnread();
        refreshProjects();
        refreshSpaces();
        refreshDocProps();
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Failed to load documents.');
      } finally {
        setLoading(false);
      }
    })();
  }, [applyRows]);

  const refreshProjects = useCallback(async () => {
    await tasksApi.projects().then(setProjects).catch(() => toast('Could not refresh projects.'));
  }, []);

  const refreshSpaces = useCallback(async () => {
    // A failed re-read keeps what we had: an empty list would empty the
    // whole sidebar tree. Only a failed first load leaves it empty, and the
    // sidebar then falls back to one unscoped section.
    const rows = await spacesApi.list().catch(() => null);
    if (rows) setSpaces(rows);
    firstSpaces.current!.settle(rows);
  }, []);

  const openHome = useCallback(() => {
    setView('home');
    setMobileDrawer(false);
    showHome();
  }, []);

  const openTasks = useCallback(() => {
    setView('tasks');
    setMobileDrawer(false);
    showSection('tasks');
  }, []);

  const openProjects = useCallback(() => {
    setView('projects');
    setMobileDrawer(false);
    showSection('projects');
  }, []);

  const openAllDocs = useCallback(() => {
    setView('docs');
    setMobileDrawer(false);
    showSection('docs');
  }, []);

  const openCalendar = useCallback(() => {
    setView('calendar');
    setMobileDrawer(false);
    showSection('calendar');
  }, []);

  const openWorkflows = useCallback(() => {
    setView('workflows');
    setMobileDrawer(false);
    showSection('workflows');
  }, []);

  const openDrive = useCallback(() => {
    setView('drive');
    setMobileDrawer(false);
    showSection('drive');
  }, []);

  const openProject = useCallback((id: string, taskId?: string, viewId?: string) => {
    setActiveProjectId(id);
    setPendingTaskId(taskId ?? null);
    setActiveViewId(viewId ?? null);
    setView('project');
    setMobileDrawer(false);
    showDatabase(id, viewId ?? null);
  }, []);

  /**
   * Make a task in a database and open it, from anywhere.
   *
   * ProjectView has its own `add` — it has a board's worth of context to put
   * into the new row (the scoped sprint, the column it was dropped in). This
   * one is the context-free version the palette and the capture box need, and
   * it deliberately creates the same empty-titled row: the title is typed in
   * the peek that opens a moment later, which is where the key appears.
   */
  const createTaskIn = useCallback(async (projectId: string) => {
    const row = await tasksApi.createTask({ projectId, title: '' }).catch(() => null);
    if (!row) { toast('Could not create that task'); return null; }
    // The sidebar and Home both count tasks from the project list.
    void refreshProjects();
    openProject(projectId, row.id);
    return row.id;
  }, [openProject, refreshProjects]);

  /** The view a /db/<id>/<view> link asked for, read and cleared by ProjectView
   *  the way pendingTaskId is — after which the screen owns which view is open. */
  const clearPendingView = useCallback(() => setActiveViewId(null), []);

  const clearPendingTask = useCallback(() => setPendingTaskId(null), []);

  /** Open a folder, and show in the sidebar where it lives — a link that only
   *  changed the main column leaves the reader unable to see the folder's
   *  neighbours, which is half of what a folder is. */
  const openFolder = useCallback((id: string) => {
    setActiveFolderId(id);
    setView('folder');
    setMobileDrawer(false);
    setFolders((prev) => {
      let next = prev;
      for (const f of folderChain(prev, id)) {
        folderExpandedRef.current.add(f.id);
        if (!next[f.id]?.expanded) next = { ...next, [f.id]: { ...next[f.id], expanded: true } };
      }
      return next;
    });
    showFolder(id);
  }, []);

  const openSpace = useCallback((id: string) => {
    setActiveSpaceId(id);
    setView('space');
    setMobileDrawer(false);
    showSpace(id);
  }, []);

  // A /f/<id> address arrives before the folder list does, so the reveal waits
  // for the folders and then runs exactly once — re-running it would fight
  // anyone who collapsed the tree by hand.
  const pendingFolderReveal = useRef<string | null>(readRoute().folderId);
  useEffect(() => {
    const id = pendingFolderReveal.current;
    if (!id || !folders[id]) return;
    pendingFolderReveal.current = null;
    setFolders((prev) => {
      let next = prev;
      for (const f of folderChain(prev, id)) {
        folderExpandedRef.current.add(f.id);
        if (!next[f.id]?.expanded) next = { ...next, [f.id]: { ...next[f.id], expanded: true } };
      }
      return next;
    });
  }, [folders]);

  const openHistory = useCallback((id: PageId) => setHistoryDocId(id), []);
  const closeHistory = useCallback(() => setHistoryDocId(null), []);

  /**
   * Open a document. The only way — every caller that made a page and then set
   * `currentId` itself was a partial copy of this, and each one left something
   * out. What they all left out was `showDoc`, so a page you had just created
   * sat at whatever address was there before: "Copy link" handed a colleague
   * the dashboard, "Open in new tab" opened the dashboard, and the back button
   * had nothing to go back to. Clicking away and clicking back was the only
   * way to get the document's own address, because that path went through
   * here.
   */
  const select = useCallback((id: PageId) => {
    setCurrentId(id);
    setView('doc');
    localStorage.setItem('mn-last-doc', id);
    setMobileDrawer(false);
    showDoc(id);
  }, []);

  // Record arrival, not the click: cold loads, shared links, back/forward and
  // new pages all land here. The server ignores tasks and trashed pages.
  // Leaving counts as a look too: edits made while you had the page open are
  // ones you saw, so it must not turn bold behind you.
  useEffect(() => {
    if (view !== 'doc' || !currentId) return;
    const id = currentId;
    const seen = () => {
      docsApi.markOpened(id).catch(() => {});
      setPages((p) => (p[id]?.unseen ? { ...p, [id]: { ...p[id], unseen: false } } : p));
    };
    // Stamp the arrival locally too, so Recent moves now rather than on the
    // next load. Tasks are not documents (the server skips them as well).
    const at = new Date().toISOString();
    setPages((p) => (p[id] && p[id].kind !== 'task' ? { ...p, [id]: { ...p[id], lastVisitedAt: at } } : p));
    seen();
    return seen;
  }, [view, currentId]);

  const toggleExpand = useCallback((id: PageId) => {
    setPages((p) => (p[id] ? { ...p, [id]: { ...p[id], expanded: !p[id].expanded } } : p));
  }, []);

  const setNoteColor = useCallback(async (id: PageId, color: string) => {
    await docsApi.setNoteColor(id, color);
    setPages(p => p[id] ? { ...p, [id]: { ...p[id], noteColor: color } } : p);
  }, []);

  const toggleFavorite = useCallback((id: PageId) => {
    setPages((p) => {
      const cur = p[id];
      if (!cur) return p;
      const favorite = !cur.favorite;
      docsApi.favorite(id, favorite).catch(() => refresh());
      return { ...p, [id]: { ...cur, favorite } };
    });
  }, [refresh]);

  /**
   * Love, the public one. Optimistic like a favourite, but the count can have
   * moved under us — somebody else loving the same page — so the server's
   * count replaces the guess when it answers.
   */
  const toggleLove = useCallback((id: PageId) => {
    setPages((p) => {
      const cur = p[id];
      if (!cur) return p;
      const loved = !cur.loved;
      docsApi.love(id, loved)
        .then((r) => setPages((q) => (q[id] ? { ...q, [id]: { ...q[id], loveCount: r.count, loved: r.loved } } : q)))
        .catch(() => refresh());
      return { ...p, [id]: { ...cur, loved, loveCount: Math.max(0, cur.loveCount + (loved ? 1 : -1)) } };
    });
  }, [refresh]);

  const setVerification = useCallback((id: PageId, verify: Verification) => {
    setPages((p) => (p[id] ? { ...p, [id]: { ...p[id], verify } } : p));
  }, []);

  const toggleFolderFavorite = useCallback((id: string) => {
    setFolders((f) => {
      const cur = f[id];
      if (!cur) return f;
      const favorite = !cur.favorite;
      docsApi.favoriteFolder(id, favorite).catch(() => refresh());
      return { ...f, [id]: { ...cur, favorite } };
    });
  }, [refresh]);

  /**
   * Pin for the whole workspace. A favorite is yours alone; a pin is the team's
   * shelf, which is why there is no user in any of this.
   */
  const togglePin = useCallback((id: PageId) => {
    setPages((p) => {
      const cur = p[id];
      if (!cur) return p;
      const pinned = !cur.pinned;
      docsApi.pin(id, pinned)
        .then((r) => {
          // A private page can be pinned, but only people already shared on it
          // will see the row - say so rather than letting it look broken.
          if (pinned && r?.visibleToTeam === false) {
            toast('Pinned, but this page is private - only people it is shared with will see it.');
          }
        })
        .catch(() => refresh());
      return { ...p, [id]: { ...cur, pinned } };
    });
  }, [refresh]);

  const toggleFolderPin = useCallback((id: string) => {
    setFolders((f) => {
      const cur = f[id];
      if (!cur) return f;
      const pinned = !cur.pinned;
      docsApi.pinFolder(id, pinned).catch(() => refresh());
      return { ...f, [id]: { ...cur, pinned } };
    });
  }, [refresh]);

  const setVisibility = useCallback((id: PageId, visibility: 'team' | 'private') => {
    setPages((p) => (p[id] ? { ...p, [id]: { ...p[id], visibility } } : p));
    docsApi.setVisibility(id, visibility).catch(() => refresh());
  }, [refresh]);

  const rename = useCallback((id: PageId, title: string) => {
    setPages((p) => (p[id] ? { ...p, [id]: { ...p[id], title } } : p));
    docsApi.patch(id, { title }).catch(() => refresh());
  }, [refresh]);

  // Title edited inside BlockSuite -> reflect in the sidebar + persist to the DB.
  const applyTitleFromEditor = useCallback((id: PageId, title: string) => {
    const clean = title.trim() || 'Untitled';
    setPages((p) => (p[id] && p[id].title !== clean ? { ...p, [id]: { ...p[id], title: clean } } : p));
  }, []);

  const createPage = useCallback(async (folderId: string | null, spaceId?: string): Promise<PageId | null> => {
    try {
      const row = await docsApi.create({ title: 'Untitled', folderId, spaceId: await here(spaceId) });
      await refresh();
      if (folderId) {
        folderExpandedRef.current.add(folderId);
        setFolders((f) => (f[folderId] ? { ...f, [folderId]: { ...f[folderId], expanded: true } } : f));
      }
      select(row.id);
      return row.id;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create page.');
      return null;
    }
  }, [refresh, select]);

  const createDesign = useCallback(async (spaceId?: string): Promise<PageId | null> => {
    try {
      const row = await docsApi.create({ title: 'Untitled design', icon: '🎨', kind: 'design', spaceId: await here(spaceId) });
      await refresh();
      select(row.id);
      return row.id;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create that design.');
      return null;
    }
  }, [refresh, select]);

  const createFolder = useCallback(async (parentId: string | null, spaceId?: string): Promise<string | null> => {
    try {
      const row = await docsApi.createFolder({ name: 'New folder', parentId, spaceId: await here(spaceId) });
      folderExpandedRef.current.add(row.id);
      if (parentId) folderExpandedRef.current.add(parentId);
      await refresh();
      return row.id;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create folder.');
      return null;
    }
  }, [refresh]);

  const moveToSpace = useCallback(async (type: MoveType, id: string, spaceId: string): Promise<boolean> => {
    try {
      await spacesApi.moveToSpace(type, id, spaceId);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not move that.');
      return false;
    } finally {
      // Run either way: the sidebar must match the server, moved or not.
      await Promise.all([refresh(), refreshProjects()]).catch(() => {});
    }
    return true;
  }, [refresh, refreshProjects]);

  const joinSpace = useCallback(async (id: string) => {
    await spacesApi.join(id).catch((e) => toast(e instanceof Error ? e.message : 'Could not join that space.'));
    await refreshSpaces();
  }, [refreshSpaces]);

  const leaveSpace = useCallback(async (id: string) => {
    await spacesApi.leave(id).catch((e) => toast(e instanceof Error ? e.message : 'Could not leave that space.'));
    await refreshSpaces();
  }, [refreshSpaces]);

  const createSpace = useCallback(async (input: { name: string; description?: string; memberIds?: string[] }) => {
    try {
      const row = await spacesApi.create(input);
      await refreshSpaces();
      switchSpace(row.id);
      // Its Home, as a switch does: left on an open page from the old space,
      // following that page would switch you straight back.
      openHome();
      return row;
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not create that space.');
      return null;
    }
  }, [refreshSpaces, switchSpace, openHome]);

  const movePage = useCallback(async (id: PageId | PageId[], folderId: string | null) => {
    const ids = [id].flat();
    const failed: unknown[] = [];
    // One at a time: a refused page must not stop the rest.
    for (const each of ids) await docsApi.patch(each, { folderId }).catch((e) => failed.push(e));
    if (failed.length) {
      const why = failed[0] instanceof Error ? failed[0].message : 'Could not move that page.';
      toast(ids.length > 1 ? `${failed.length} of ${ids.length} pages did not move: ${why}` : why);
    }
    // The refresh runs either way: it is what puts the row back if the move failed.
    await refresh();
  }, [refresh]);

  // Create a page inside another one and open it. The reference that does the
  // nesting is written into the parent's body server-side, so this only has to
  // refresh and navigate.
  const createChildPage = useCallback(async (parentId: PageId): Promise<PageId | null> => {
    try {
      const row = await docsApi.createChild(parentId);
      await refresh();
      // Same reason the drag opens its target: the page that was just made has
      // to be visible where it was made.
      setPages((p) => (p[parentId] ? { ...p, [parentId]: { ...p[parentId], expanded: true } } : p));
      select(row.id);
      return row.id;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create that page.');
      return null;
    }
  }, [refresh]);

  // Drop a page above or below another one. The target's container decides where
  // it lands, so dragging onto a page inside a folder both moves and places it —
  // one gesture, one request.
  const reorderPage = useCallback(async (dragId: PageId, targetId: PageId, place: 'before' | 'after') => {
    const all = pagesRef.current;
    const dragged = all[dragId];
    const target = all[targetId];
    if (!dragged || !target || dragId === targetId) return;

    const folderId = target.folderId;
    // Only what the sidebar draws in that container: sending sub-pages too had
    // the server un-nest them. A drop beside a sub-page has no list and does nothing.
    const siblings = pageSiblings(target, foldersRef.current, spaceTreesRef.current, spacesRef.current);
    const ids = siblings && placeAt(siblings, dragId, targetId, place);
    if (!ids) return;

    // Paint the new order immediately — the round trip is long enough that the
    // row visibly springs back to where it was dragged from otherwise.
    setPages((prev) => {
      const next = { ...prev };
      ids.forEach((id, i) => {
        if (next[id]) next[id] = { ...next[id], position: i, folderId };
      });
      return next;
    });
    // The server's refusal ("Move the database instead") is worth reading.
    await docsApi.reorder(folderId, ids, dragId).catch((e) => toast(e instanceof Error ? e.message : 'Could not save the new order.'));
    await refresh();
  }, [refresh]);

  // Nest an existing page under another one — dropping a page onto the middle of
  // another page's row. The reference that does the nesting goes into the parent's
  // body server-side, exactly as "Add a page inside" does. A parent nobody has
  // opened yet has no body to write into, and that 409 has to reach the user:
  // silently doing nothing looks identical to a drop that missed.
  const linkPage = useCallback(async (parentId: PageId, childId: PageId) => {
    try {
      await docsApi.linkChild(parentId, childId);
      await refresh();
      // The Private and Library trees disclose from the store, so the parent has
      // to be open for the page that just moved into it to be visible at all.
      setPages((p) => (p[parentId] ? { ...p, [parentId]: { ...p[parentId], expanded: true } } : p));
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not nest that page.');
    }
  }, [refresh]);

  // Drop a folder above or below another one. Same whole-list contract as
  // reorderPage, but no optimistic paint: the tree renders from each folder's
  // `children` array, which is derived on refresh — repositioning the folders
  // alone would leave the rows drawn in their old order anyway.
  const reorderFolder = useCallback(async (dragId: string, targetId: string, place: 'before' | 'after') => {
    const all = foldersRef.current;
    const target = all[targetId];
    if (!all[dragId] || !target || dragId === targetId) return;
    const parentId = target.parentId;
    const siblings = Object.values(all)
      .filter((f) => f.parentId === parentId)
      .sort((a, b) => a.position - b.position || a.name.localeCompare(b.name))
      .map((f) => f.id);
    const ids = placeAt(siblings, dragId, targetId, place);
    if (!ids) return;
    await docsApi.reorderFolders(parentId, ids).catch((e) => toast(e instanceof Error ? e.message : 'Could not save the new order.'));
    await refresh();
  }, [refresh]);

  // Nest a folder inside another. The server rejects a move that would make a
  // folder its own ancestor; that message is worth showing rather than swallowing.
  const moveFolder = useCallback(async (id: string, parentId: string | null) => {
    if (id === parentId) return;
    try {
      await docsApi.patchFolder(id, { parentId });
      if (parentId) folderExpandedRef.current.add(parentId);
      await refresh();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not move that folder.');
      // A refused cross-space nest leaves nothing optimistic, but re-read anyway.
      await refresh().catch(() => {});
    }
  }, [refresh]);

  const renameFolder = useCallback(async (id: string, name: string) => {
    // Let a failure reject: the inline editor reports it and keeps what was
    // typed, which beats silently reverting to the old name.
    await docsApi.patchFolder(id, { name });
    await refresh();
  }, [refresh]);

  const setFolderColor = useCallback((id: string, color: string) => {
    setFolders((f) => (f[id] ? { ...f, [id]: { ...f[id], color } } : f));
    docsApi.patchFolder(id, { color }).catch(() => refresh());
  }, [refresh]);

  const setIcon = useCallback((id: PageId, icon: string) => {
    setPages((p) => (p[id] ? { ...p, [id]: { ...p[id], icon } } : p));
    docsApi.patch(id, { icon }).catch(() => refresh());
  }, [refresh]);

  const toggleFolder = useCallback((id: string) => {
    folderExpandedRef.current.has(id) ? folderExpandedRef.current.delete(id) : folderExpandedRef.current.add(id);
    setFolders((f) => (f[id] ? { ...f, [id]: { ...f[id], expanded: !f[id].expanded } } : f));
  }, []);

  const deleteFolder = useCallback(async (id: string) => {
    await docsApi.removeFolder(id).catch(() => toast('Could not delete that folder.'));
    await refresh();
  }, [refresh]);

  const createFromTemplate = useCallback(async (t: Template, spaceId?: string): Promise<PageId | null> => {
    try {
      const row = await docsApi.create({ title: t.name, icon: t.icon, spaceId: await here(spaceId) });
      setPendingSeed(row.id, t.blocks); // consumed by mountEditor on first mount
      await refresh();
      select(row.id);
      return row.id;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create from template.');
      return null;
    }
  }, [refresh, select]);

  /**
   * The workspace's own templates.
   *
   * Derived from the pages already loaded rather than fetched: `is_template`
   * rides along on the list the sidebar is built from, so a second request
   * would only be a second answer to the same question.
   */
  const docTemplates = useMemo(
    () => Object.values(pages).filter((p) => p.isTemplate && p.kind !== 'task').sort(byOrder),
    [pages],
  );

  const createFromPage = useCallback(async (templateId: PageId, spaceId?: string): Promise<PageId | null> => {
    try {
      const row = await docsApi.useTemplate(templateId, { spaceId: await here(spaceId) });
      await refresh();
      select(row.id);
      return row.id;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not start from that template.');
      return null;
    }
  }, [refresh, select]);

  const setTemplate = useCallback(async (id: PageId, on: boolean) => {
    // Optimistic: the mark is a label, and the sidebar section it moves into is
    // the confirmation. A failure puts it back and says so.
    setPages((p) => (p[id] ? { ...p, [id]: { ...p[id], isTemplate: on } } : p));
    try {
      await docsApi.markTemplate(id, on);
    } catch {
      setPages((p) => (p[id] ? { ...p, [id]: { ...p[id], isTemplate: !on } } : p));
      toast(on ? 'Could not save that as a template.' : 'Could not remove that template.');
    }
  }, []);

  /**
   * Markdown files → documents. Each file is its own page; a file that fails
   * stops the run but keeps everything imported before it, which is why the
   * refresh below happens either way.
   */
  const [preview, setPreview] = useState<{
    data: Awaited<ReturnType<typeof docsApi.previewNotion>>;
    decide: (accept: boolean) => void;
  } | null>(null);
  const importFiles = useCallback(async (files: File[], folderId: string | null, spaceId?: string): Promise<PageId | null> => {
    let first: PageId | null = null;
    const undo = async (id: string) => {
      await docsApi.undoNotion(id);
      await Promise.all([refresh(), refreshProjects()]);
      toast('Import undone. Pages moved to Trash and projects archived.');
    };
    // One file failing no longer abandons the rest: a bad PDF in a selection of
    // ten used to import nothing after it, with only the first error shown.
    const failed: string[] = [];
    const warnings: string[] = [];
    for (const file of files) {
      try {
        const kind = archiveKindOf(file);
        if (file.size > (kind ? MAX_ARCHIVE_BYTES : MAX_IMPORT_BYTES)) throw new Error(`it is bigger than ${kind ? 100 : 25} MB`);
        const destination = await here(spaceId);
        let review: string | undefined;
        if (kind === 'notion') {
          const data = await docsApi.previewNotion(file, folderId, destination);
          const approved = await new Promise<boolean>(resolve => {
            setPreview({ data, decide: accept => { setPreview(null); resolve(accept); } });
          });
          if (!approved) continue;
          if (data.undoId) {
            await undo(data.undoId);
            continue;
          }
          review = data.review ?? undefined;
        }
        // A zip lands as a new folder of pages; open that folder so they show.
        const row = kind
          ? await docsApi.importArchive(file, kind, folderId, destination, review)
          : await docsApi.import(file, folderId, destination);
        if (kind && 'folderId' in row) folderExpandedRef.current.add(row.folderId);
        if ('importId' in row && row.importId) {
          // Opening an editor can write new state. Let the importer undo
          // before anyone opens the new pages.
          const id = row.importId;
          if (folderId) folderExpandedRef.current.add(folderId);
          await Promise.all([refresh(), refreshProjects()]);
          toast('Shared with your team. Select this zip again to undo later.', {
            label: 'Undo',
            onSelect: () => { void undo(id).catch(e => toast(e instanceof Error ? e.message : 'Could not undo the import.')); },
          });
          continue;
        }
        warnings.push(...(row.warnings ?? []));
        first ??= row.id;
      } catch (e) {
        failed.push(`${file.name} — ${e instanceof Error ? e.message : 'could not be imported'}`);
      }
    }
    if (failed.length) setError(failed.join('\n'));
    else if (warnings.length) setError(warnings.join('\n'));
    if (!first) return null;
    if (folderId) {
      folderExpandedRef.current.add(folderId);
      setFolders((f) => (f[folderId] ? { ...f, [folderId]: { ...f[folderId], expanded: true } } : f));
    }
    await Promise.all([refresh(), refreshProjects()]);
    select(first);
    return first;
  }, [refresh, refreshProjects, select]);

  const restorePage = useCallback(async (id: PageId, open = true) => {
    try {
      await docsApi.restore(id);
    } catch {
      // Opening a page the server still has in the trash shows an empty editor
      // and looks like the restore worked, so bail before navigating.
      toast('Could not restore that page.');
      return;
    }
    await refresh();
    if (open) select(id);
  }, [refresh, select]);

  const refreshDocProps = useCallback(async () => {
    setDocProps(await docsApi.docProps().catch(() => []));
  }, []);

  /**
   * Write one property's value on one page. A null value is stored, not
   * dropped: an empty date is still a date the page carries. Use clearPageProp
   * to take the property off the page entirely.
   */
  const setPageProp = useCallback(async (id: PageId, propId: string, value: unknown) => {
    // Optimistic: a property editor is a form control, and waiting a round trip
    // to redraw the value someone just typed reads as a dropped keystroke.
    setPages((prev) => {
      const page = prev[id];
      if (!page) return prev;
      return { ...prev, [id]: { ...page, props: { ...page.props, [propId]: value } } };
    });
    // Re-read on failure rather than leaving the optimistic value on screen: a
    // property that looks saved but never reached the server is worse than a
    // value that snaps back.
    await docsApi.setDocProps(id, { [propId]: value }).catch(() => refresh());
  }, [refresh]);

  /** Take a property off one page, leaving the definition alone. */
  const clearPageProp = useCallback(async (id: PageId, propId: string) => {
    setPages((prev) => {
      const page = prev[id];
      if (!page) return prev;
      const props = { ...page.props };
      delete props[propId];
      return { ...prev, [id]: { ...page, props } };
    });
    await docsApi.clearDocProp(id, propId).catch(() => refresh());
  }, [refresh]);

  const createDocProp = useCallback(async (label: string, type: string) => {
    const row = await docsApi.createDocProp({ label, type });
    setDocProps((prev) => [...prev, row]);
    return row;
  }, []);

  const patchDocProp = useCallback(async (propId: string, body: Record<string, unknown>) => {
    const row = await docsApi.patchDocProp(propId, body);
    setDocProps((prev) => prev.map((p) => (p.id === row.id ? row : p)));
  }, []);

  const deleteDocProp = useCallback(async (propId: string) => {
    await docsApi.deleteDocProp(propId);
    setDocProps((prev) => prev.filter((p) => p.id !== propId));
    // The value went with it server-side; drop it here so the page stops
    // drawing a row for a property that no longer exists.
    setPages((prev) => {
      const next: typeof prev = {};
      for (const [id, page] of Object.entries(prev)) {
        if (!(propId in page.props)) { next[id] = page; continue; }
        const props = { ...page.props };
        delete props[propId];
        next[id] = { ...page, props };
      }
      return next;
    });
  }, []);

  const refreshUnread = useCallback(async () => {
    const { count } = await docsApi.unreadCount().catch(() => ({ count: 0 }));
    setUnreadCount(count);
  }, []);

  const markInboxRead = useCallback(async () => {
    setUnreadCount(0);
    // Otherwise the badge claims zero until the next boot or notification poll,
    // while the server still has them unread.
    await docsApi.markNotificationsRead().catch(() => refreshUnread());
  }, [refreshUnread]);

  const refreshTags = useCallback(async () => {
    const t = await docsApi.tags().catch(() => []);
    setAllTags(t);
  }, []);

  const addTagToPage = useCallback(
    async (id: PageId, body: { tagId?: string; name?: string; color?: string }) => {
      // Mirror removeTagFromPage: swallow failures and re-sync from the server so
      // a network/500/duplicate-race error can't clear the input as if it worked
      // or surface as an unhandled promise rejection.
      try {
        const tag = await docsApi.addDocTag(id, body);
        setPages((p) => {
          const cur = p[id];
          if (!cur || cur.tags.some((t) => t.id === tag.id)) return p;
          return { ...p, [id]: { ...cur, tags: [...cur.tags, tag].sort((a, b) => a.name.localeCompare(b.name)) } };
        });
        refreshTags();
      } catch {
        refresh();
      }
    },
    [refresh, refreshTags],
  );

  const removeTagFromPage = useCallback(async (id: PageId, tagId: string) => {
    setPages((p) => {
      const cur = p[id];
      if (!cur) return p;
      return { ...p, [id]: { ...cur, tags: cur.tags.filter((t) => t.id !== tagId) } };
    });
    await docsApi.removeDocTag(id, tagId).catch(() => refresh());
    refreshTags();
  }, [refresh, refreshTags]);

  /**
   * Remove a tag from the workspace, not just from a page.
   *
   * There was no way to do this at all: a tag made by a typo stayed in the
   * sidebar and in every picker for good, and taking it off each page one at a
   * time left the tag itself behind. The rows on `doc_tags` cascade, so the
   * pages lose it as a side effect — which is why this re-reads them rather
   * than trying to patch the cache by hand.
   */
  const deleteTag = useCallback(async (tagId: string) => {
    try {
      await docsApi.deleteTag(tagId);
    } catch (e) {
      return e instanceof Error ? e.message : 'Could not delete that tag.';
    }
    setTagFilter((cur) => cur.filter((x) => x !== tagId));
    await Promise.all([refreshTags(), refresh()]);
    return null;
  }, [refresh, refreshTags]);

  const deletePage = useCallback((id: PageId) => {
    const snapshot = pagesRef.current;
    const page = snapshot[id];
    if (!page) return;
    // The team shares templates, so trashing one takes it from everybody.
    if (page.isTemplate && !window.confirm(`"${page.title || 'Untitled'}" is a template the team uses. Move it to Trash for everyone?`)) return;
    docsApi.remove(id)
      .then(() => {
        toast(`Moved "${page.title || 'Untitled'}" to Trash.`, { label: 'Undo', // A note goes back on the board it was deleted from.
          onSelect: () => { void restorePage(id, !onlyInNotes(page)); } });
        return refresh();
      })
      .catch(() => { toast('Could not move that page to Trash.'); return refresh(); });
    // Optimistic local removal of the doc (children re-parent to root, matching
    // the server's soft-delete behavior).
    setPages((p) => {
      const next = { ...p };
      const target = next[id];
      if (!target) return p;
      target.children.forEach((c) => {
        if (next[c]) next[c] = { ...next[c], parentId: null };
      });
      delete next[id];
      if (target.parentId && next[target.parentId]) {
        next[target.parentId] = {
          ...next[target.parentId],
          children: next[target.parentId].children.filter((c) => c !== id),
        };
      }
      return next;
    });
    const survivor = Object.keys(snapshot).find((pid) => pid !== id) ?? null;
    setCurrentId((c) => (c === id ? survivor : c));
    // Same reason every creator goes through select(): the address has to say
    // what is open. Left alone, /d/<id> kept naming the page that just went to
    // the trash, so "Copy link" handed someone a dead link and a reload landed
    // on a fallback that did not match the bar. `replace` because the entry
    // being corrected is this page's own — going back to it is going nowhere.
    if (readRoute().docId === id) {
      if (survivor) showDoc(survivor, { replace: true });
      else showHome({ replace: true });
    }
  }, [refresh, restorePage]);

  const toggleTheme = useCallback(() => setTheme((t) => (t === 'dark' ? 'light' : 'dark')), []);

  // Designs have their own section, so they are kept out of the document tree —
  // a page that appears in two places at once is the thing this sidebar has
  // repeatedly had to fix. Filed into a folder, a design still shows there.
  const rootIds = useMemo(
    () =>
      Object.values(pages)
        .filter((p) => !p.folderId && !p.parentId && p.kind !== 'design' && p.kind !== 'task' && !onlyInNotes(p))
        .sort((a, b) => a.position - b.position || a.title.localeCompare(b.title))
        .map((p) => p.id),
    [pages],
  );
  // Placement is by visibility (a public link is a non-exclusive overlay, like a
  // favorite — it never moves a doc out of its section):
  //   Workspace = team-visible pages (everyone in the workspace sees them).
  //   Private   = your own pages you flipped to private.
  //   Library   = private pages someone explicitly shared with you.
  //   Shared    = flat list of every page that currently has a public link.
  const workspaceRootIds = useMemo(
    () => rootIds.filter((id) => pages[id]?.visibility === 'team'),
    [rootIds, pages],
  );
  const privateRootIds = useMemo(
    () => rootIds.filter((id) => pages[id]?.role === 'owner' && pages[id]?.visibility === 'private'),
    [rootIds, pages],
  );
  const libraryRootIds = useMemo(
    () => rootIds.filter((id) => pages[id]?.role !== 'owner' && pages[id]?.visibility === 'private'),
    [rootIds, pages],
  );
  const sharedRootIds = useMemo(
    () => Object.values(pages).filter((p) => p.shared).map((p) => p.id),
    [pages],
  );
  const designIds = useMemo(
    () => Object.values(pages).filter((p) => p.kind === 'design').sort(byOrder).map((p) => p.id),
    [pages],
  );
  const favoriteIds = useMemo(
    () => Object.values(pages).filter((p) => p.favorite).map((p) => p.id),
    [pages],
  );
  const pinnedIds = useMemo(
    () => Object.values(pages).filter((p) => p.pinned).map((p) => p.id),
    [pages],
  );
  const pinnedFolderIds = useMemo(
    () => Object.values(folders).filter((f) => f.pinned).map((f) => f.id),
    [folders],
  );
  const favoriteFolderIds = useMemo(
    () => Object.values(folders).filter((f) => f.favorite).map((f) => f.id),
    [folders],
  );
  // Recent comes from the server's record of what you opened or edited
  // (doc_opens, doc_editors), so it follows you across devices and counts
  // every way into a page, not only sidebar clicks. Callers filter by space
  // and cap what they show, so keep enough for that.
  const liveRecentIds = useMemo(
    () => Object.values(pages).filter((p) => p.lastVisitedAt && p.kind !== 'task' && !onlyInNotes(p))
      .sort((a, b) => b.lastVisitedAt!.localeCompare(a.lastVisitedAt!)).slice(0, 30).map((p) => p.id),
    [pages],
  );
  const currentPage = currentId ? pages[currentId] ?? null : null;
  const folderRootIds = useMemo(
    () => Object.values(folders).filter((folder) => !folder.parentId).sort((a, b) => a.position - b.position || a.name.localeCompare(b.name)).map((folder) => folder.id),
    [folders],
  );
  const unfiledIds = useMemo(
    () => Object.values(pages).filter((p) => !p.folderId && !p.parentId && p.kind !== 'design' && p.kind !== 'task' && !onlyInNotes(p)).sort(byOrder).map((p) => p.id),
    [pages],
  );

  // The same lists as above, cut per joined space. A page or folder whose
  // space is unknown lands in the default one, so nothing goes missing.
  const spaceTrees = useMemo(() => {
    // No spaces at all (first load failed, or an old server): one unscoped
    // tree under '' holding everything, so no document ever disappears.
    if (!spaces.length) {
      return new Map<string, SpaceTree>([['', { pinnedIds, pinnedFolderIds, folderRootIds, unfiledIds, designIds }]]);
    }
    const pg = groupBySpace(Object.values(pages).sort(byOrder), spaces);
    const fd = groupBySpace(
      Object.values(folders).sort((a, b) => a.position - b.position || a.name.localeCompare(b.name)),
      spaces,
    );
    const out = new Map<string, SpaceTree>();
    for (const [id, ps] of pg) {
      const fs = fd.get(id) ?? [];
      out.set(id, {
        pinnedIds: ps.filter((p) => p.pinned).map((p) => p.id),
        pinnedFolderIds: fs.filter((f) => f.pinned).map((f) => f.id),
        folderRootIds: fs.filter((f) => !f.parentId).map((f) => f.id),
        unfiledIds: ps.filter((p) => !p.folderId && !p.parentId && p.kind !== 'design' && p.kind !== 'task' && !onlyInNotes(p)).map((p) => p.id),
        designIds: ps.filter((p) => p.kind === 'design').map((p) => p.id),
      });
    }
    return out;
  }, [pages, folders, spaces, pinnedIds, pinnedFolderIds, folderRootIds, unfiledIds, designIds]);
  spaceTreesRef.current = spaceTrees;

  // Opening a page, folder, database or space page that lives in another
  // space you joined takes you into that space, as following a link into
  // another Notion workspace does, so the sidebar shows where you are. One in
  // a space you have not joined leaves you where you were (its breadcrumb
  // offers Join).
  const openedSpace =
    view === 'doc' ? currentPage?.spaceId
    : view === 'folder' ? (activeFolderId ? folders[activeFolderId]?.spaceId : undefined)
    : view === 'project' ? projects.find((p) => p.id === activeProjectId)?.space_id
    : view === 'space' ? activeSpaceId
    : undefined;
  useEffect(() => {
    if (openedSpace === undefined || !spaces.length) return;
    const id = spaceOf(openedSpace, spaces);
    if (id && id !== currentSpaceId && spaces.find((s) => s.id === id)?.joined) switchSpace(id);
  }, [openedSpace, spaces, currentSpaceId, switchSpace]);

  const value = useMemo<WorkspaceState>(
    () => ({
      pages, folders, folderRootIds, unfiledIds, rootIds, workspaceRootIds, privateRootIds, sharedRootIds, libraryRootIds, favoriteIds, favoriteFolderIds, designIds, recentIds: liveRecentIds,
      allTags, tagFilter, unreadCount, refreshUnread, markInboxRead,
      docProps, setPageProp, clearPageProp, createDocProp, patchDocProp, deleteDocProp,
      pinnedIds, pinnedFolderIds, togglePin, toggleFolderPin,
      currentId, currentPage, loading, error, workspaceId,
      historyDocId, openHistory, closeHistory,
      view, activeProjectId, activeFolderId, openHome, openTasks, openProjects, openAllDocs, openCalendar, openWorkflows, openDrive, openProject, createTaskIn, pendingTaskId, clearPendingTask, pendingViewId: activeViewId, clearPendingView, openFolder, activeSpaceId, openSpace, projects, refreshProjects, spaces, refreshSpaces, moveToSpace, joinSpace, leaveSpace, createSpace, spaceTrees, currentSpaceId, switchSpace,
      sidebarCollapsed, sidebarWidth, mobileDrawerOpen, rightPanel, paletteOpen, shareOpen,
      settingsOpen, trashOpen, inboxOpen, shortcutsOpen, captureOpen, openPersonal, quickNote, setQuickNote, splitId, setSplitId, mode, fullWidth, theme,
      refresh, select, toggleExpand, setNoteColor, toggleFavorite, toggleLove, setVerification, toggleFolderFavorite, setVisibility, rename, applyTitleFromEditor,
      createPage, createDesign, movePage, createChildPage, reorderPage, linkPage, reorderFolder, moveFolder, createFolder, renameFolder, setFolderColor, setIcon, toggleFolder, deleteFolder, createFromTemplate, docTemplates, createFromPage, setTemplate, importFiles, deletePage, restorePage,
      refreshTags, addTagToPage, removeTagFromPage, deleteTag, setTagFilter,
      setSidebarCollapsed, setSidebarWidth, setMobileDrawer, setRightPanel, setPaletteOpen, setShortcutsOpen, setCaptureOpen,
      setShareOpen, setSettingsOpen, setTrashOpen, setInboxOpen, setMode, setFullWidth, toggleTheme,
    }),
    [
      pages, folders, folderRootIds, unfiledIds, rootIds, workspaceRootIds, privateRootIds, sharedRootIds, libraryRootIds, favoriteIds, favoriteFolderIds, designIds, liveRecentIds,
      allTags, tagFilter, unreadCount, refreshUnread, markInboxRead,
      docProps, setPageProp, clearPageProp, createDocProp, patchDocProp, deleteDocProp,
      pinnedIds, pinnedFolderIds, togglePin, toggleFolderPin,
      currentId, currentPage, loading, error, workspaceId,
      historyDocId, openHistory, closeHistory,
      view, activeProjectId, activeFolderId, openHome, openTasks, openProjects, openAllDocs, openCalendar, openWorkflows, openDrive, openProject, createTaskIn, pendingTaskId, clearPendingTask, activeViewId, clearPendingView, openFolder, activeSpaceId, openSpace, projects, refreshProjects, spaces, refreshSpaces, moveToSpace, joinSpace, leaveSpace, createSpace, spaceTrees, currentSpaceId, switchSpace,
      sidebarCollapsed, sidebarWidth, mobileDrawerOpen, rightPanel, paletteOpen, shareOpen,
      settingsOpen, trashOpen, inboxOpen, shortcutsOpen, captureOpen, openPersonal, quickNote, setQuickNote, splitId, setSplitId, mode, fullWidth, theme,
      refresh, select, toggleExpand, setNoteColor, toggleFavorite, toggleLove, setVerification, toggleFolderFavorite, setVisibility, rename, applyTitleFromEditor,
      createPage, createDesign, movePage, createChildPage, reorderPage, linkPage, reorderFolder, moveFolder, createFolder, renameFolder, setFolderColor, setIcon, toggleFolder, deleteFolder, createFromTemplate, docTemplates, createFromPage, setTemplate, importFiles, deletePage, restorePage,
      refreshTags, addTagToPage, removeTagFromPage, deleteTag, toggleTheme, routeTick,
    ],
  );

  return <Ctx.Provider value={value}>
    {children}
    {preview && <ImportPreview {...preview} />}
  </Ctx.Provider>;
}

export function useWorkspace() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useWorkspace must be used within WorkspaceProvider');
  return ctx;
}
