// URL ↔ open document.
//
// The app used to keep the open page only in memory, so every page shared the
// one address: a link somebody pasted into chat opened whatever document the
// reader had open last, the back button left the workspace entirely, and there
// was nothing for "copy link to block" to copy. A page is /d/<id>, and a block
// inside it is the fragment.
//
// Deliberately not a router: there is one route with one parameter, and pulling
// in react-router to express that would be more moving parts than the feature.

/** `/share/<token>` is handled in main.tsx before the app mounts. */
const DOC_PATH = /^\/d\/([^/?#]+)/;
const FOLDER_PATH = /^\/f\/([^/?#]+)/;
/** A space's overview page. */
const SPACE_PATH = /^\/s\/([^/?#]+)/;
/** A database, and optionally which of its saved views. */
const DB_PATH = /^\/db\/([^/?#]+)(?:\/([^/?#]+))?/;
/** AFFiNE's page address, from before the move to MetanoiaDocs:
 *  `/workspace/<workspace>/<page>?blockIds=<block>`. The pages kept their ids
 *  in the migration, so every link copied in AFFiNE still names a real page
 *  here — it only needs reading. Without this the app saw no page in the path
 *  and opened the home dashboard instead. AFFiNE's own non-page addresses
 *  (`/all`, `/collection/…`, `/trash`, …) are not pages and are left alone. */
const AFFINE_PATH = /^\/workspace\/[^/?#]+\/(?!(?:all|collection|tag|trash|journals|settings|home)(?:[/?#]|$))([^/?#]+)/;

/** Every address this app answers, and nothing else on the origin.
 *
 *  The service worker's navigation fallback is allowlisted to exactly these:
 *  docs.xephyrlabs.com also serves sibling apps under /bexpharma, /taskgantt and
 *  /jira, and a fallback that covered the whole origin handed them the app shell
 *  out of the precache instead of letting the request reach Caddy. A new route
 *  here is a new route there — that is the point of the shared list. */
export const APP_PATHS = [/^\/$/, DOC_PATH, FOLDER_PATH, SPACE_PATH, DB_PATH, AFFINE_PATH];

export const docUrl = (docId: string, blockId?: string) =>
  `${location.origin}/d/${encodeURIComponent(docId)}${blockId ? `#${encodeURIComponent(blockId)}` : ''}`;

/**
 * The address of a database, and of one of its views.
 *
 * Databases had no address at all, which is why "open in a new tab" worked for
 * a document and not for a board, and why a link to "the sprint view" could
 * only be a link to the workspace plus instructions. The view is a second
 * segment rather than a query parameter so it reads as what it is — one of the
 * things inside the database.
 */
export const dbPath = (projectId: string, viewId?: string | null) =>
  `/db/${encodeURIComponent(projectId)}${viewId ? `/${encodeURIComponent(viewId)}` : ''}`;

export const dbUrl = (projectId: string, viewId?: string) => `${location.origin}${dbPath(projectId, viewId)}`;

/** The address of a folder, for "Copy link". Folders are workspace-wide, so any
 *  signed-in member who follows one lands on the same folder — there is no
 *  per-folder grant to check, the way there is for a document. */
export const folderUrl = (folderId: string) =>
  `${location.origin}/f/${encodeURIComponent(folderId)}`;

export interface Route {
  docId: string | null;
  folderId: string | null;
  spaceId: string | null;
  projectId: string | null;
  viewId: string | null;
  blockId: string | null;
  /** `/db/<id>?task=<task>`: a task has no address of its own — its peek over
   *  the database is where it lives — so a notification about one names it
   *  here, and the database opens with that task's panel up. */
  taskId: string | null;
  /** `/d/<doc>?review=<draft>`: an AI (or person) suggestion waiting on this reader;
   *  the link in its email, push and inbox row. */
  reviewId: string | null;
  /** `/d/<doc>?sugg=<id>`: an inline suggestion to focus — its card active, its
   *  text in view (editor/suggest/rail.ts). The link agents and notifications give. */
  suggId: string | null;
}

/** The parsing half, kept apart from `location` so it can be tested without a
 *  DOM — this suite runs in node, and a route is exactly the sort of thing
 *  worth a test. */
/** decodeURIComponent that keeps a malformed escape ("%E0%A4%A") as typed:
 *  parseRoute runs inside a capture click handler, where a throw would break
 *  every link click on the page. */
const decode = (s: string) => {
  try { return decodeURIComponent(s); } catch { return s; }
};

export function parseRoute(pathname: string, hash = '', search = ''): Route {
  const doc = DOC_PATH.exec(pathname) ?? AFFINE_PATH.exec(pathname);
  const folder = FOLDER_PATH.exec(pathname);
  const space = SPACE_PATH.exec(pathname);
  const db = DB_PATH.exec(pathname);
  // AFFiNE put the block in the query (`blockIds`, comma-separated); ours is
  // the fragment.
  const legacyBlock = AFFINE_PATH.test(pathname) ? new URLSearchParams(search).get('blockIds')?.split(',')[0] : null;
  const fragment = hash.replace(/^#/, '') || legacyBlock || '';
  return {
    docId: doc ? decode(doc[1]) : null,
    folderId: folder ? decode(folder[1]) : null,
    spaceId: space ? decode(space[1]) : null,
    projectId: db ? decode(db[1]) : null,
    viewId: db?.[2] ? decode(db[2]) : null,
    blockId: fragment ? decode(fragment) : null,
    taskId: db ? new URLSearchParams(search).get('task') : null,
    reviewId: doc && !AFFINE_PATH.test(pathname) ? new URLSearchParams(search).get('review') : null,
    suggId: doc && !AFFINE_PATH.test(pathname) ? new URLSearchParams(search).get('sugg') : null,
  };
}

/**
 * The page and block a link points at, when it is a link to a page in this
 * workspace — ours (`/d/<id>#<block>`) or one copied in AFFiNE before the move.
 * Null for anything else, including other apps on this origin.
 */
export function pageLinkTarget(href: string): { docId: string; blockId: string | null } | null {
  let url: URL;
  try { url = new URL(href, location.origin); } catch { return null; }
  if (url.origin !== location.origin) return null;
  const { docId, blockId } = parseRoute(url.pathname, url.hash, url.search);
  return docId ? { docId, blockId } : null;
}

/** The database and task a link points at (`/db/<id>?task=<task>`), on this
 *  origin; null for anything else. */
export function taskLinkTarget(href: string): { projectId: string; taskId: string } | null {
  let url: URL;
  try { url = new URL(href, location.origin); } catch { return null; }
  if (url.origin !== location.origin) return null;
  const { projectId, taskId } = parseRoute(url.pathname, url.hash, url.search);
  return projectId && taskId ? { projectId, taskId } : null;
}

/** An AFFiNE-era address in the bar is rewritten to ours before the app reads
 *  it, so everything downstream — the open page, the block reveal, the back
 *  button — sees one shape. */
export function canonicalizeLegacyAddress(): void {
  if (!AFFINE_PATH.test(location.pathname)) return;
  const { docId, blockId } = readRoute();
  if (docId) history.replaceState(null, '', docUrl(docId, blockId ?? undefined));
}

/** What the current address says is open. Every part may be absent. */
export function readRoute(): Route {
  return parseRoute(location.pathname, location.hash, location.search);
}

const sections = ['home', 'docs', 'tasks', 'projects', 'workflows', 'calendar', 'drive', 'notes', 'knowledge'] as const;
export type Section = typeof sections[number];

export function readSection(): Section | undefined {
  if (location.pathname !== '/') return;
  const value = new URLSearchParams(location.search).get('view');
  return sections.find(section => section === value);
}

// history.back() completes asynchronously. A fast create or search result
// can select a destination while the browser still shows the dialog entry.
// Write that destination after the pop so it cannot be immediately undone.
let dismissing: { destination?: () => void } | null = null;

export function dismissPhoneDialog() {
  dismissing = {};
  history.back();
}

export function finishPhoneDismissal(returned: boolean) {
  const pending = dismissing;
  dismissing = null;
  if (returned) pending?.destination?.();
}

// Only follow history from the app's Back arrow if this entry was pushed
// by the workspace. A cold link still goes up to its folder or collection.
function navigate(path: string, replace: boolean, state: object = {}) {
  if (dismissing) {
    dismissing.destination = () => navigate(path, false, state);
    return;
  }
  if (replace) {
    history.replaceState({ ...state, workspaceBack: history.state?.workspaceBack }, '', path);
    return;
  }
  if (history.state?.phoneDialog) {
    history.replaceState({ ...state, workspaceBack: true }, '', path);
    return;
  }
  saveListPosition();
  history.pushState({ ...state, workspaceBack: true }, '', path);
}

export function saveListPosition() {
  const list = document.querySelector('#main [data-view-scroll]');
  if (list) history.replaceState({ ...history.state, listTop: list.scrollTop }, '');
}

export function showSection(section: Section, replace = false) {
  const path = section === 'home' ? '/' : '/?view=' + section;
  if (location.pathname + location.search + location.hash !== path) navigate(path, replace);
}

// The list may still be loading when the browser restores its entry.
// Stop trying as soon as the user starts scrolling on their own.
export function restoreListPosition() {
  const top = history.state?.listTop;
  if (!top) return;
  const until = performance.now() + 3000;
  let frame: number;
  function stop() {
    cancelAnimationFrame(frame);
    window.removeEventListener('touchstart', stop);
    window.removeEventListener('wheel', stop);
    window.removeEventListener('keydown', stop);
  }
  function restore() {
    const list = document.querySelector('#main [data-view-scroll]');
    if (list) list.scrollTop = top;
    if ((list && Math.abs(list.scrollTop - top) < 1) || performance.now() > until) stop();
    else frame = requestAnimationFrame(restore);
  }
  window.addEventListener('touchstart', stop, { passive: true });
  window.addEventListener('wheel', stop, { passive: true });
  window.addEventListener('keydown', stop);
  frame = requestAnimationFrame(restore);
  return stop;
}

/**
 * Point the address at a document without reloading. `replace` is for the
 * initial sync — restoring the last-open page on sign-in should not leave a
 * history entry the back button lands on.
 */
export function showDoc(docId: string, { replace = false } = {}): void {
  const path = `/d/${encodeURIComponent(docId)}`;
  if (location.pathname === path && !location.hash) return;
  navigate(path, replace, { docId });
}

/** Point the address at a database, optionally at one of its views. Same
 *  contract as `showDoc`. */
export function showDatabase(projectId: string, viewId?: string | null, { replace = false } = {}): void {
  const path = dbPath(projectId, viewId);
  if (location.pathname === path && !location.hash) return;
  navigate(path, replace, { projectId, viewId });
}

/** Point the address at a folder. Same contract as `showDoc`. */
export function showFolder(folderId: string, { replace = false } = {}): void {
  const path = `/f/${encodeURIComponent(folderId)}`;
  if (location.pathname === path && !location.hash) return;
  navigate(path, replace, { folderId });
}

/** Point the address at a space's page. Same contract as `showDoc`. */
export function showSpace(spaceId: string, { replace = false } = {}): void {
  const path = `/s/${encodeURIComponent(spaceId)}`;
  if (location.pathname === path && !location.hash) return;
  navigate(path, replace, { spaceId });
}

export function showHome({ replace = false } = {}): void {
  showSection('home', replace);
}

/**
 * Scroll a block into view and mark it, once the editor has rendered it.
 *
 * BlockSuite mounts asynchronously and images/embeds settle later still, so
 * this polls briefly rather than assuming the block exists on the first frame.
 * Returns a cancel function — navigating away mid-wait must not scroll the next
 * document to a block id it doesn't contain.
 */
export function revealBlock(blockId: string, root: ParentNode = document): () => void {
  let tries = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const tick = () => {
    const el = root.querySelector(`[data-block-id="${CSS.escape(blockId)}"]`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.classList.add('mn-block-flash');
      setTimeout(() => el.classList.remove('mn-block-flash'), 2000);
      return;
    }
    if (tries++ < 40) timer = setTimeout(tick, 150); // ~6s, then give up quietly
  };
  tick();
  return () => { if (timer) clearTimeout(timer); };
}

/**
 * The page the address names when the workspace does not have it — deleted,
 * never shared with you, or mistyped — or null. The store falls back to the
 * last page open, and drawing that page (and its title in the bar) under the
 * dead link's address read as the link working.
 */
export function deadDocLink(pages: Record<string, unknown>, currentId: string | null | undefined, loading: boolean): string | null {
  const routed = readRoute().docId;
  // An empty list is a list that failed to load, not one without this page.
  if (loading || !routed || routed === currentId || pages[routed] || !Object.keys(pages).length) return null;
  return routed;
}
