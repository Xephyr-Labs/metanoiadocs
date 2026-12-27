// Typed client for the MetanoiaDocs server. Same-origin (vite proxies /api),
// so the session cookie authenticates every call.
import type { Reaction } from './emoji';
import type { StoredFile } from './uploads';
import type { Verification } from './types';

async function req(path: string, opts: RequestInit = {}): Promise<any> {
  const res = await fetch(`/api${path}`, {
    credentials: 'include',
    headers: opts.body ? { 'Content-Type': 'application/json', ...(opts.headers || {}) } : opts.headers,
    ...opts,
  });
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const d = await res.json();
      if (d?.error) msg = d.error;
    } catch {
      /* ignore */
    }
    throw new Error(msg);
  }
  if (res.status === 204) return null;
  const ct = res.headers.get('content-type') || '';
  return ct.includes('application/json') ? res.json() : res.text();
}

/** What a public link lets its holder do: read, or read and comment under a name. */
export type ShareAccess = 'view' | 'comment';

export interface TagRow {
  id: string;
  name: string;
  color: string;
  count?: number;
}

export interface DocRow {
  id: string;
  title: string;
  icon: string;
  parent_id: string | null;
  folder_id: string | null;
  position: number;
  updated_at: string;
  role: string;
  /** What any workspace member may do on this page when it is team-visible. */
  team_role?: string;
  visibility: 'team' | 'private';
  /** 'design' opens on the canvas; 'task' is a database row's page. */
  kind: 'doc' | 'design' | 'task';
  /** Who saved it last, for the metadata band. Null until someone edits it. */
  updated_by_name: string | null;
  updated_by_kind?: 'person' | 'agent';
  updated_via?: 'human' | 'ai';
  /** Who made it, and when. Unlike the editor above, this never changes. */
  created_by_name?: string | null;
  created_at?: string;
  /** Public applause, Confluence-style: the team's count, and whether you
   *  are in it. Distinct from `favorite` (yours alone) and `pinned` (the
   *  team's shelf) — a love says nothing about where the page lives. */
  loved?: boolean;
  love_count?: number;
  /** Absent from a server that predates verified pages. */
  verify?: Verification;
  shared: boolean;
  favorite: boolean;
  /** Pinned for everyone. Distinct from `favorite`, which is per person. */
  pinned: boolean;
  /** Someone else saved it since you last opened or edited it. */
  unseen?: boolean;
  /** When you last opened or edited it, on any device; null if never. */
  my_last_at?: string | null;
  /** How many pages this one @-references. 0 = no disclosure arrow in the sidebar. */
  link_count: number;
  tags: TagRow[];
  props: Record<string, unknown>;
  /** Marked as a starting point for new pages. Templates stay in every list
   *  they were already in — the mark is the only difference. */
  note_color?: string | null;
  note_excerpt?: string | null;
  is_template?: boolean;
  /** A template offered in every space's picker, not just its own. */
  template_everywhere?: boolean;
  space_id: string | null;
}

/** A page offered as a starting point, as the picker lists it. */
export interface TemplateRow {
  id: string;
  title: string;
  icon: string;
  kind: 'doc' | 'design' | 'task';
  updated_at: string;
  created_by_name: string | null;
}

/**
 * A page property, defined once for the whole workspace. Same shape as a
 * database's PropRow minus the two things a page has no use for — the project
 * it belongs to and a relation target.
 */
export interface DocPropRow {
  id: string;
  key: string;
  label: string;
  type: 'text' | 'number' | 'select' | 'multi_select' | 'date' | 'checkbox' | 'person' | 'url';
  options: { id: string; label: string; color: string }[];
  position: number;
}

export interface FolderRow {
  id: string;
  name: string;
  parent_id: string | null;
  color: string;
  position: number;
  created_by: string | null;
  created_at: string;
  document_count: number;
  folder_count: number;
  favorite: boolean;
  pinned: boolean;
  space_id: string | null;
}

export function normalizeFolderRows(value: unknown): FolderRow[] {
  return Array.isArray(value) ? value as FolderRow[] : [];
}

export interface AccessRow {
  id: string;
  name: string;
  email: string;
  role: string;
}

export interface UserRow {
  id: string;
  name: string;
  email: string;
  username: string;
  role?: string;
  /** 'agent' when this account is something acting for a person. */
  kind?: 'person' | 'agent';
}

export interface CommentRow {
  id: string;
  block_id: string | null;
  quote: string | null;
  body: string;
  author_id: string | null;
  author_name: string;
  parent_id: string | null;
  resolved: boolean;
  created_at: string;
  /** Set once the author has rewritten it; null while untouched. */
  edited_at: string | null;
  /** Written through a public link by someone with no account. */
  guest?: boolean;
  /** 'suggestion': proposes `suggestion` as the new text for `quote`. */
  kind?: 'comment' | 'suggestion';
  suggestion?: string | null;
  /** Which copy of the quote in its block was selected (0 = first). */
  quote_occurrence?: number;
  /** Yjs relative positions of the passage's ends (base64); null on older rows. */
  anchor_start?: string | null;
  anchor_end?: string | null;
  /** Null while a suggestion waits for a decision. */
  suggestion_status?: 'accepted' | 'rejected' | null;
  decided_by_name?: string | null;
  /** Emoji reactions, in picker order. */
  reactions?: Reaction[];
  /** Files posted with it — a voice note. */
  attachments?: StoredFile[];
}

/** What someone may do on a page, weakest first. */
export type DocRole = 'viewer' | 'commenter' | 'suggester' | 'editor' | 'owner';
export const canEditRole = (role?: string | null) => !role || role === 'editor' || role === 'owner';
export const canSuggestRole = (role?: string | null) => canEditRole(role) || role === 'suggester';
export const canCommentRole = (role?: string | null) => canSuggestRole(role) || role === 'commenter';
/** Whether the editor opens writable for this (effective) role. A suggester's
 *  is: Suggesting mode marks what they type, and the server's suggest-guard
 *  refuses anything else. Their effective role is 'suggester' only in Suggesting
 *  (reviewMode.resolveReview); Editing is never theirs. */
export const opensWritable = (role?: string | null) => canEditRole(role) || role === 'suggester';

/** A Suggesting-mode draft of a page. */
export interface SuggestionDraft {
  id: string;
  docId: string;
  authorId: string;
  authorName: string;
  status: 'draft' | 'submitted' | 'closed';
  message: string | null;
  createdAt: string;
  updatedAt: string;
  submittedAt: string | null;
  /** Set on an Ask AI ('ai') or agent ('agent') draft; null for a person's own Suggesting draft. */
  writerVia: 'ai' | 'agent' | null;
  /** Who decides an AI/agent draft; null for a person's draft (any editor). */
  approverId: string | null;
  /** The draft's sync name — what the editor connects to in Suggesting mode. */
  draft: string;
}

/** One change a draft makes, as the review lists it. */
export interface DraftChange {
  id: string;
  kind: 'added' | 'removed' | 'modified';
  flavour: string;
  label: string;
  type: string | null;
  before: string;
  after: string;
  /** The page's own copy was edited since the draft began; accepting overwrites it. */
  mainChanged: boolean;
  /** The block is no longer on the page. */
  gone: boolean;
  /** This exact version of the change; a decision names it, so a later edit isn't applied unseen. */
  sig: string;
  /** The same for the page's own copy of the block, as listed (null when it has none). */
  mainSig: string | null;
}

export interface SuggestionDetail extends SuggestionDraft {
  canReview: boolean;
  approverName?: string | null;
  mine: boolean;
  changes: DraftChange[];
  accepted: number;
  rejected: number;
}

export interface VersionRow {
  id: string;
  label: string | null;
  created_at: string;
  author: string | null;
  author_email: string | null;
}

/** One word run of a changed text block: `del` struck through, `ins` underlined. */
export interface DiffWord { op: 'eq' | 'del' | 'ins'; text: string }

/** One block in a version diff, in the newer page's reading order. */
export interface DiffBlock {
  op: 'same' | 'added' | 'removed' | 'changed' | 'moved';
  id: string;
  flavour: string;
  type: string | null;
  checked: boolean;
  /** Text blocks: what the block reads (the newer side; the older for `removed`). */
  text?: string;
  /** Non-text blocks (image, table…): what to call it — never diffed inside. */
  label?: string;
  /** A changed (or moved-and-edited) text block's word diff. */
  words?: DiffWord[];
  /** The block's earlier shape when it was retyped or ticked. */
  was?: { flavour: string; type: string | null; checked: boolean };
}

export type VersionMeta = Pick<VersionRow, 'id' | 'label' | 'created_at' | 'author' | 'author_email'>;

export interface VersionDiff {
  against: 'previous' | 'current';
  /** The older side; null when the version is the first one kept. */
  from: VersionMeta | null;
  to: VersionMeta | { current: true };
  /** The title's word diff, or null when it did not change. */
  title: DiffWord[] | null;
  /** The title as the newer side reads it — the version's own, not the page's now. */
  titleText: string;
  blocks: DiffBlock[];
  stats: { added: number; removed: number; changed: number; moved: number };
}

/**
 * One hit from the palette's search. Pages and tasks come back in one list,
 * ordered by the server — a query that names a task ("MD-14") is answered with
 * that task first, anything else with the pages that contain the words.
 *
 * `kind` is optional only because a browser can outlive a deploy: a tab that
 * loaded this bundle before the server learned to send it would otherwise
 * render every hit as a task. Absent means page.
 */
export interface SearchRow {
  kind?: 'doc' | 'task' | 'drive';
  id: string;
  title: string;
  /** The matching words for a page; the database's name for a task. */
  snippet: string;
  /** Tasks only — where to go when this hit is chosen. */
  projectId?: string;
  projectIcon?: string;
  status?: string;
  dueAt?: string | null;
  /** Tasks only — the task's type key. Absent from a server that does not
   *  send it yet, in which case the hit shows its status dot instead. */
  taskKind?: string;
  space_id?: string | null;
  /** Pages only — verified and not due for review. */
  verified?: boolean;
  /** Tasks only — the task the query's key names (it stays first). */
  named?: boolean;
  /** Drive files only — where the file opens in Google Drive. */
  url?: string | null;
  mimeType?: string;
}

export interface TrashRow {
  id: string;
  title: string;
  icon: string;
  deleted_at: string;
  /** When the retention sweeper will destroy it. Computed server-side. */
  purge_at: string;
  /** False for pages you can see and restore but do not own. */
  can_delete: boolean;
}

/** A page that @-references the one being viewed. */
export interface BacklinkRow {
  id: string;
  title: string;
  icon: string;
  updated_at: string;
}

export interface InboxRow {
  id: string;
  /** 'reminder' and 'digest' come from the daily sweep rather than from a
   *  person, so they carry a body that already reads as a sentence and no
   *  actor to name. See server/src/reminders.js. */
  kind: 'mention' | 'comment' | 'reply' | 'reply_to_you' | 'suggestion' | 'suggestion_accepted' | 'suggestion_rejected'
    | 'review_requested' | 'review_done' | 'ai_suggestion' | 'page_suggestion' | 'assigned' | 'due_soon' | 'due_today' | 'overdue' | 'digest' | 'verify_review' | 'agent_failed' | 'agent_suggested';
  /** The comment that triggered it — null for notifications with no thread. */
  comment_id: string | null;
  /** Null for anything the system raised rather than a person. */
  actor_id: string | null;
  actor_name: string;
  body: string;
  read_at: string | null;
  created_at: string;
  doc_id: string | null;
  doc_title: string;
  doc_icon: string;
  /** Set on kind='assigned'. The task may have no page yet, so these open the
   *  project rather than a document. */
  task_id: string | null;
  task_title: string | null;
  project_id: string | null;
  /** Set on kind='ai_suggestion': the draft to open for review; on
   *  kind='page_suggestion': the inline suggestion to open the page on. */
  suggestion_id?: string | null;
}

export interface Intelligence {
  summary: string;
  keyphrases: string[];
  related: { id: string; title: string; icon: string; score: number }[];
  tasks: { text: string; checked: boolean }[];
  decisions: { text: string; unresolved: boolean }[];
  risks: { text: string }[];
  deadlines: { text: string; date: string | null }[];
  suggestedTags: { name: string; exists: boolean; tagId?: string }[];
  suggestedLinks: { id: string; title: string; count: number }[];
  changedDeps: { id: string; title: string; updated_at: string }[];
  duplicateOf: { id: string; title: string; similarity: number } | null;
  stale: { months: number } | null;
  collaborators: { id: string; name: string }[];
  templates: { id: string; title: string }[];
  terminology: { term: string; suggest: string; count: number }[];
}

/** An outgoing webhook, as the settings screen sees it. The secret is absent on
 *  purpose: it comes back once, from create or rotate, and never again. */
export interface WebhookRow {
  id: string;
  url: string;
  /** Empty means every event. */
  events: string[];
  active: boolean;
  created_at: string;
  /** How the most recent delivery went — null when nothing has been sent yet. */
  last_ok?: boolean | null;
  last_at?: string | null;
  /** Deliveries that have failed in a row. Past the server's threshold the hook
   *  switches itself off, which otherwise looks identical to an admin doing it. */
  consecutive_failures?: number;
}

/** A linked team chat: the address of its plugin, never the secret. */
export interface ChatSettings { enabled: boolean; name: string; url: string }

export interface DeliveryRow {
  id: string;
  event: string;
  status_code: number | null;
  error: string | null;
  attempts: number;
  ok: boolean;
  created_at: string;
}

/** When a workspace agent runs. No cron: a time, and the weekdays it runs on. */
export type AgentTrigger =
  | { kind: 'manual' }
  | { kind: 'schedule'; time: string; /** 0 = Sunday; empty = every day. */ days: number[] }
  | { kind: 'page_changed'; folderId?: string; spaceId?: string };

export interface AgentRunRow {
  id: string;
  trigger_kind: 'schedule' | 'page_changed' | 'manual' | 'agent';
  status: 'running' | 'done' | 'failed';
  tool_calls: { name: string; hint: string; error?: string }[];
  output: string;
  error: string | null;
  started_at: string;
  finished_at: string | null;
}

/** A saved agent, its owner's own (nobody else sees it). */
export interface AgentRow {
  id: string;
  name: string;
  instructions: string;
  trigger: AgentTrigger;
  target_doc_id: string | null;
  target_title?: string | null;
  output_mode: 'suggest' | 'comment';
  /** The attached skills as copied when attached: runs use these, not the live skill. */
  skills: { id: string; name: string; body: string; updated_at: string }[];
  enabled: boolean;
  next_run_at: string | null;
  last_run?: Pick<AgentRunRow, 'id' | 'status' | 'started_at' | 'finished_at' | 'error'> | null;
}

export type AgentSummary = Pick<AgentRow, 'name' | 'id'> & {
  last_run: Pick<AgentRunRow, 'status' | 'started_at' | 'finished_at'>;
};

export interface AgentInput {
  name?: string; instructions?: string; trigger?: AgentTrigger; targetDocId?: string | null;
  outputMode?: 'suggest' | 'comment'; skillIds?: string[]; enabled?: boolean;
  /** Re-copy attached skills from their current text (after reviewing an edit). */
  refreshSkills?: boolean;
}

/** A workspace skill: named instructions agents and Ask AI (`/name`) can use. */
export interface SkillRow {
  id: string;
  name: string;
  description: string;
  body: string;
  created_by: string | null;
  author_name: string | null;
  updated_at: string;
}

export type AdminToken = {
  id: string; name: string; userId: string; userName: string; userKind: 'person' | 'agent';
  trusted: boolean; createdAt: string; lastUsedAt: string | null;
};

export const docsApi = {
  list: (): Promise<DocRow[]> => req('/docs'),
  folders: async (): Promise<FolderRow[]> => normalizeFolderRows(await req('/folders')),
  createFolder: (body: { name: string; parentId?: string | null; spaceId?: string }): Promise<FolderRow> =>
    req('/folders', { method: 'POST', body: JSON.stringify(body) }),
  patchFolder: (id: string, body: { name?: string; color?: string; parentId?: string | null }) =>
    req(`/folders/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  /** `ids` is the parent's whole subfolder list in its new order, not just the moved one. */
  reorderFolders: (parentId: string | null, ids: string[]) =>
    req('/folders/reorder', { method: 'POST', body: JSON.stringify({ parentId, ids }) }),
  removeFolder: (id: string) => req(`/folders/${id}`, { method: 'DELETE' }),
  /**
   * Import one file as a new doc: .md, .txt, .docx or .pdf.
   *
   * Raw bytes, not multipart — one file per request, so the name and
   * destination ride on the query string. Everything format-specific happens
   * server-side (server/src/import.js); .docx and .pdf cannot be read here.
   */
  import: (file: File, folderId: string | null, spaceId?: string): Promise<DocRow & { warnings?: string[] }> => {
    const q = new URLSearchParams({ name: file.name });
    if (folderId) q.set('folderId', folderId);
    if (spaceId) q.set('spaceId', spaceId);
    return req(`/docs/import?${q}`, {
      method: 'POST',
      body: file,
      // The browser would otherwise send the File's own type, which is empty
      // for .md and wrong often enough elsewhere; the server goes by extension.
      headers: { 'Content-Type': 'application/octet-stream' },
    });
  },
  /**
   * Import a zip — a Confluence space export, an Obsidian vault or a folder of
   * Markdown — as folders and pages. The reply's `warnings` are the summary
   * (pages, folders, attachments, unresolved links, unknown macros).
   */
  previewNotion: (file: File, folderId: string | null, spaceId?: string): Promise<{
    summary: { pages: number; attachments: number; unresolvedLinks: number; unresolved: string[] };
    root: string;
    duplicate: boolean;
    undoId: string | null;
    review: string | null;
    attachments: string[];
    pages: string[];
    unused: string[];
    replacedViews: string[];
    tables: { name: string; titleColumn: string; columns: string[]; rows: number; linked: number }[];
  }> => {
    const q = new URLSearchParams({ kind: 'notion', preview: '1' });
    if (folderId) q.set('folderId', folderId);
    if (spaceId) q.set('spaceId', spaceId);
    return req(`/docs/import-archive?${q}`, {
      method: 'POST', body: file, headers: { 'Content-Type': 'application/octet-stream', 'X-Notion-Name': encodeURIComponent(file.name) },
    });
  },
  undoNotion: (id: string): Promise<{ undone: true }> =>
    req(`/notion-imports/${encodeURIComponent(id)}/undo`, { method: 'POST' }),
  importArchive: (file: File, kind: string, folderId: string | null, spaceId?: string, review?: string): Promise<{ id: string; importId?: string; folderId: string; warnings: string[] }> => {
    const q = new URLSearchParams({ name: file.name, kind });
    if (folderId) q.set('folderId', folderId);
    if (spaceId) q.set('spaceId', spaceId);
    const headers: Record<string, string> = { 'Content-Type': 'application/octet-stream' };
    if (kind === 'notion') {
      if (!review) throw new Error('Review this Notion export before sharing it.');
      q.delete('name');
      headers['X-Notion-Name'] = encodeURIComponent(file.name);
      q.set('share', 'team');
      headers['X-Notion-Review'] = review;
    }
    return req(`/docs/import-archive?${q}`, { method: 'POST', body: file, headers });
  },
  /** `content` is markdown, built into real blocks server-side (used by import). */
  create: (body: { title?: string; icon?: string; folderId?: string | null; content?: string; note?: boolean; noteColor?: string; visibility?: 'private' | 'team'; kind?: 'doc' | 'design'; spaceId?: string }): Promise<DocRow> =>
    req('/docs', { method: 'POST', body: JSON.stringify(body) }),
  /** Every page offered as a starting point. */
  templates: (): Promise<TemplateRow[]> => req('/templates'),
  /** Mark a page as a template, or stop. */
  markTemplate: (id: string, isTemplate: boolean): Promise<{ id: string; isTemplate: boolean }> =>
    req(`/docs/${id}/template`, { method: 'POST', body: JSON.stringify({ isTemplate }) }),
  /** A new page with this template's body, copied block for block. */
  useTemplate: (id: string, body: { title?: string; folderId?: string | null; spaceId?: string }): Promise<DocRow> =>
    req(`/templates/${id}/use`, { method: 'POST', body: JSON.stringify(body) }),
  /** Create a page nested under `parentId` — the parent gains a reference to it. */
  createChild: (parentId: string, title?: string): Promise<DocRow> =>
    req(`/docs/${parentId}/children`, { method: 'POST', body: JSON.stringify({ title }) }),
  /** Nest an *existing* page under `parentId`, the same way createChild nests a new one. */
  linkChild: (parentId: string, childId: string): Promise<{ ok: true; already?: boolean }> =>
    req(`/docs/${parentId}/links`, { method: 'POST', body: JSON.stringify({ childId }) }),
  patch: (id: string, body: { title?: string; icon?: string; folderId?: string | null }) =>
    req(`/docs/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  remove: (id: string) => req(`/docs/${id}`, { method: 'DELETE' }),
  trash: (): Promise<{ retentionDays: number; rows: TrashRow[] }> => req('/docs/trash'),
  /** Destroy every trashed page you own. Pages you can only see are reported as skipped. */
  emptyTrash: (): Promise<{ deleted: number; skipped: number }> =>
    req('/docs/trash/empty', { method: 'POST' }),
  preview: (id: string): Promise<{ html: string }> => req(`/docs/${id}/preview`),
  markdown: (id: string): Promise<{ markdown: string }> => req(`/docs/${id}/markdown`),
  backlinks: (id: string): Promise<BacklinkRow[]> => req(`/docs/${id}/backlinks`),
  /** Pages this one @-references — the sidebar hangs them under it. */
  links: (id: string): Promise<BacklinkRow[]> => req(`/docs/${id}/links`),
  /** `ids` is the container's whole list in its new order, not just the moved one. */
  reorder: (folderId: string | null, ids: string[], dragId?: string) =>
    req('/docs/reorder', { method: 'POST', body: JSON.stringify({ folderId, ids, dragId }) }),
  restore: (id: string) => req(`/docs/${id}/restore`, { method: 'POST' }),
  /** Remember that you opened this page now. Callers fire and forget. */
  markOpened: (id: string) => req(`/docs/${id}/opened`, { method: 'POST' }),
  /** Destroy a trashed page. Owner or admin only; there is no undo. */
  destroy: (id: string) => req(`/docs/${id}/permanent`, { method: 'DELETE' }),
  docProps: (): Promise<DocPropRow[]> => req('/doc-props'),
  createDocProp: (body: { label: string; type: string }): Promise<DocPropRow> =>
    req('/doc-props', { method: 'POST', body: JSON.stringify(body) }),
  patchDocProp: (id: string, body: Record<string, unknown>): Promise<DocPropRow> =>
    req(`/doc-props/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteDocProp: (id: string) => req(`/doc-props/${id}`, { method: 'DELETE' }),
  setDocProps: (id: string, props: Record<string, unknown>) =>
    req(`/docs/${id}/props`, { method: 'PATCH', body: JSON.stringify({ props }) }),
  clearDocProp: (id: string, propId: string) =>
    req(`/docs/${id}/props/${propId}`, { method: 'DELETE' }),

  /** Newest first, 50 at a time; `before` (a row's id) asks for the page after it. */
  inbox: (before?: string): Promise<InboxRow[]> => req(`/inbox${before ? `?before=${encodeURIComponent(before)}` : ''}`),
  unreadCount: (): Promise<{ count: number }> => req('/notifications/unread-count'),
  markNotificationsRead: () => req('/notifications/read', { method: 'POST' }),

  tags: (): Promise<TagRow[]> => req('/tags'),
  createTag: (name: string, color?: string): Promise<TagRow> =>
    req('/tags', { method: 'POST', body: JSON.stringify({ name, color }) }),
  deleteTag: (id: string) => req(`/tags/${id}`, { method: 'DELETE' }),
  addDocTag: (docId: string, body: { tagId?: string; name?: string; color?: string }): Promise<TagRow> =>
    req(`/docs/${docId}/tags`, { method: 'POST', body: JSON.stringify(body) }),
  removeDocTag: (docId: string, tagId: string) =>
    req(`/docs/${docId}/tags/${tagId}`, { method: 'DELETE' }),
  setNoteColor: (id: string, color: string): Promise<void> =>
    req(`/docs/${id}/note-color`, { method: 'PUT', body: JSON.stringify({ color }) }),
  favorite: (id: string, favorite: boolean) =>
    req(`/docs/${id}/favorite`, { method: 'PUT', body: JSON.stringify({ favorite }) }),
  favoriteFolder: (id: string, favorite: boolean) =>
    req(`/folders/${id}/favorite`, { method: 'PUT', body: JSON.stringify({ favorite }) }),
  pin: (id: string, pinned: boolean): Promise<{ pinned: boolean; visibleToTeam?: boolean }> =>
    req(`/docs/${id}/pin`, { method: 'PUT', body: JSON.stringify({ pinned }) }),
  pinFolder: (id: string, pinned: boolean) =>
    req(`/folders/${id}/pin`, { method: 'PUT', body: JSON.stringify({ pinned }) }),
  setVisibility: (id: string, visibility: 'team' | 'private') =>
    req(`/docs/${id}/visibility`, { method: 'PUT', body: JSON.stringify({ visibility }) }),
  access: (id: string): Promise<AccessRow[]> => req(`/docs/${id}/access`),
  shareWith: (id: string, email: string, role?: DocRole) =>
    req(`/docs/${id}/share`, { method: 'POST', body: JSON.stringify({ email, role }) }),
  setAccessRole: (id: string, userId: string, role: DocRole) =>
    req(`/docs/${id}/access/${userId}`, { method: 'PUT', body: JSON.stringify({ role }) }),
  /** What every workspace member may do on the page when it is team-visible. */
  setTeamRole: (id: string, role: DocRole) =>
    req(`/docs/${id}/team-role`, { method: 'PUT', body: JSON.stringify({ role }) }),
  removeAccess: (id: string, userId: string) =>
    req(`/docs/${id}/access/${userId}`, { method: 'DELETE' }),
  users: (): Promise<UserRow[]> => req('/users'),
  updateMe: (name: string) => req('/me', { method: 'PATCH', body: JSON.stringify({ name }) }),
  listTokens: (): Promise<{ id: string; name: string; created_at: string; last_used_at: string | null }[]> => req('/tokens'),
  /** Admin: every token of every account. */
  listAllTokens: (): Promise<AdminToken[]> => req('/admin/tokens'),
  setTokenTrusted: (id: string, trusted: boolean) =>
    req(`/admin/tokens/${id}/trusted`, { method: 'PUT', body: JSON.stringify({ trusted }) }),
  createToken: (name: string): Promise<{ id: string; name: string; token: string }> =>
    req('/tokens', { method: 'POST', body: JSON.stringify({ name }) }),
  deleteToken: (id: string) => req(`/tokens/${id}`, { method: 'DELETE' }),
  setUserRole: (id: string, role: 'admin' | 'collaborator') =>
    req(`/users/${id}/role`, { method: 'PATCH', body: JSON.stringify({ role }) }),
  /** Mark an account as something running on a person's behalf, or back again. */
  setUserKind: (id: string, kind: 'person' | 'agent') =>
    req(`/users/${id}/kind`, { method: 'PATCH', body: JSON.stringify({ kind }) }),
  /** Admin: mint an API token for another account (an agent cannot mint its own). Plaintext once. */
  mintUserToken: (id: string, name?: string): Promise<{ id: string; name: string; token: string }> =>
    req(`/admin/users/${id}/tokens`, { method: 'POST', body: JSON.stringify({ name }) }),
  removeUser: (id: string) => req(`/users/${id}`, { method: 'DELETE' }),

  /** Vouch for a page (or again). `ownerId` defaults to you; `every` is 30, 90, 180 or 0 (never). */
  verify: (id: string, body: { every?: number; ownerId?: string }): Promise<Verification> =>
    req(`/docs/${id}/verify`, { method: 'PUT', body: JSON.stringify(body) }),
  unverify: (id: string): Promise<Verification> => req(`/docs/${id}/verify`, { method: 'DELETE' }),

  love: (id: string, loved: boolean): Promise<{ count: number; loved: boolean }> =>
    req(`/docs/${id}/love`, { method: 'PUT', body: JSON.stringify({ loved }) }),

  publicGet: (id: string): Promise<{ token: string | null; access: ShareAccess }> => req(`/docs/${id}/public`),
  /** Turn the link on; with `access`, also set what it allows. */
  publicEnable: (id: string, access?: ShareAccess): Promise<{ token: string; access: ShareAccess }> =>
    req(`/docs/${id}/public`, { method: 'POST', body: JSON.stringify(access ? { access } : {}) }),
  publicDisable: (id: string) => req(`/docs/${id}/public`, { method: 'DELETE' }),

  search: (q: string, prefer?: string): Promise<SearchRow[]> => req(`/search?q=${encodeURIComponent(q)}${prefer ? `&prefer=${encodeURIComponent(prefer)}` : ''}`),
  intelligence: (id: string): Promise<Intelligence> => req(`/docs/${id}/intelligence`),

  comments: (id: string): Promise<CommentRow[]> => req(`/docs/${id}/comments`),
  addComment: (id: string, body: string, opts?: {
    parentId?: string; blockId?: string | null; quote?: string; occurrence?: number;
    anchorStart?: string; anchorEnd?: string;
    attachments?: StoredFile[];
  }) =>
    req(`/docs/${id}/comments`, { method: 'POST', body: JSON.stringify({ body, ...opts }) }),
  resolveComment: (cid: string, resolved: boolean) =>
    req(`/comments/${cid}/resolve`, { method: 'POST', body: JSON.stringify({ resolved }) }),
  editComment: (cid: string, body: string): Promise<{ body: string; edited_at: string }> =>
    req(`/comments/${cid}`, { method: 'PATCH', body: JSON.stringify({ body }) }),
  deleteComment: (cid: string) => req(`/comments/${cid}`, { method: 'DELETE' }),
  /** Toggle your emoji reaction on any comment — a page's or a task's. */
  react: (cid: string, emoji: string): Promise<{ reacted: boolean; reactions: Reaction[] }> =>
    req(`/comments/${cid}/reactions`, { method: 'POST', body: JSON.stringify({ emoji }) }),
  /** Accept (writes the new text into the page) or reject a suggested change. */
  decideSuggestion: (cid: string, decision: 'accept' | 'reject'): Promise<{ ok: true; status: string }> =>
    req(`/comments/${cid}/decision`, { method: 'POST', body: JSON.stringify({ decision }) }),

  /** Open Suggesting-mode drafts: your own, plus submitted ones if you can edit. */
  inlineSuggestions: (docId: string): Promise<{ id: string; kind: string; before: string; after: string }[]> =>
    req(`/docs/${encodeURIComponent(docId)}/inline-suggestions`),
  suggestions: (docId: string): Promise<SuggestionDraft[]> => req(`/docs/${docId}/suggestions`),
  /** Your open draft of the page, started now if there isn't one. */
  startSuggesting: (docId: string): Promise<SuggestionDraft> => req(`/docs/${docId}/suggestions`, { method: 'POST' }),
  suggestion: (sid: string): Promise<SuggestionDetail> => req(`/suggestions/${sid}`),
  submitSuggestion: (sid: string, message?: string) =>
    req(`/suggestions/${sid}/submit`, { method: 'POST', body: JSON.stringify({ message }) }),
  decideChanges: (sid: string, body: {
    accept?: { id: string; sig: string; mainSig: string | null }[];
    reject?: { id: string; sig: string }[];
    all?: 'accept' | 'reject';
    /** With `all`: every change the review showed. */
    seen?: { id: string; sig: string; mainSig: string | null }[];
  }): Promise<{ applied: number; skipped: number; stale: number; remaining: number; closed: boolean }> =>
    req(`/suggestions/${sid}/decide`, { method: 'POST', body: JSON.stringify(body) }),
  discardSuggestion: (sid: string) => req(`/suggestions/${sid}`, { method: 'DELETE' }),

  versions: (id: string): Promise<VersionRow[]> => req(`/docs/${id}/versions`),
  /** A snapshot's plain text, for previewing it before restoring. */
  versionText: (id: string, vid: string): Promise<{ id: string; text: string }> =>
    req(`/docs/${id}/versions/${vid}/text`),
  /** What changed in a version: against the one before it, or from it to the page now. */
  versionDiff: (id: string, vid: string, against: 'previous' | 'current'): Promise<VersionDiff> =>
    req(`/docs/${id}/versions/${vid}/diff?against=${against}`),
  /** A snapshot's raw Yjs state — the History view renders it as the real page. */
  versionState: async (id: string, vid: string): Promise<Uint8Array> => {
    // ?icons: a new URL, so browsers drop snapshots cached (immutable) before
    // the server started upgrading 0.22 callout icons in them.
    const res = await fetch(`/api/docs/${id}/versions/${vid}/state?icons`, { credentials: 'include' });
    if (!res.ok) throw new Error(`Could not load that version (${res.status})`);
    return new Uint8Array(await res.arrayBuffer());
  },
  /** Roll the page itself back. The state it replaces is snapshotted first, so
   *  the restore shows up in the same list as "Before restore" and is undoable. */
  restoreVersionInPlace: (id: string, vid: string): Promise<{ ok: true; undoVersionId: string }> =>
    req(`/docs/${id}/versions/${vid}/restore-in-place`, { method: 'POST' }),
  /** Non-destructive: the snapshot becomes a new "… (restored)" doc, which this returns. */
  restoreVersion: (id: string, vid: string): Promise<{ id: string; title: string }> =>
    req(`/docs/${id}/versions/${vid}/restore`, { method: 'POST' }),
  snapshot: (id: string, label: string) =>
    req(`/docs/${id}/versions`, { method: 'POST', body: JSON.stringify({ label }) }),

  /** The address of this person's calendar feed, if one has been minted. */
  calendarToken: (): Promise<{ token: string | null; url: string | null }> => req('/calendar/token'),
  /** Mint one, or replace the one there is — which is how a feed pasted into
   *  the wrong chat is revoked. */
  makeCalendarToken: (rotate = false): Promise<{ token: string; url: string }> =>
    req('/calendar/token', { method: 'POST', body: JSON.stringify({ rotate }) }),

  webhooks: (): Promise<WebhookRow[]> => req('/webhooks'),
  webhookEvents: (): Promise<string[]> => req('/webhooks/events'),
  /** The one response carrying the secret. It is not recoverable afterwards. */
  createWebhook: (b: { url: string; events: string[] }): Promise<WebhookRow & { secret: string }> =>
    req('/webhooks', { method: 'POST', body: JSON.stringify(b) }),
  patchWebhook: (id: string, b: Partial<{ url: string; events: string[]; active: boolean }>): Promise<WebhookRow> =>
    req(`/webhooks/${id}`, { method: 'PATCH', body: JSON.stringify(b) }),
  rotateWebhook: (id: string): Promise<WebhookRow & { secret: string }> =>
    req(`/webhooks/${id}/rotate`, { method: 'POST' }),
  deleteWebhook: (id: string) => req(`/webhooks/${id}`, { method: 'DELETE' }),
  testWebhook: (id: string): Promise<{ ok: boolean; statusCode: number | null; attempts: number; error?: string }> =>
    req(`/webhooks/${id}/test`, { method: 'POST' }),
  chatSettings: (): Promise<ChatSettings & { secretSet: boolean }> => req('/settings/chat'),
  saveChatSettings: (body: ChatSettings & { secret: string }): Promise<{ ok: true }> =>
    req('/settings/chat', { method: 'PUT', body: JSON.stringify(body) }),
  webhookDeliveries: (id: string): Promise<DeliveryRow[]> => req(`/webhooks/${id}/deliveries`),

  agentSummary: (): Promise<AgentSummary[]> => req('/workspace-agents?summary=1'),
  agents: (): Promise<{ aiReady: boolean; agents: AgentRow[] }> => req('/workspace-agents'),
  createAgent: (b: AgentInput): Promise<AgentRow> => req('/workspace-agents', { method: 'POST', body: JSON.stringify(b) }),
  patchAgent: (id: string, b: AgentInput): Promise<AgentRow> =>
    req(`/workspace-agents/${id}`, { method: 'PATCH', body: JSON.stringify(b) }),
  deleteAgent: (id: string) => req(`/workspace-agents/${id}`, { method: 'DELETE' }),
  /** Starts a run and returns at once; the run shows in agentRuns. */
  runAgent: (id: string): Promise<{ runId: string }> => req(`/workspace-agents/${id}/run`, { method: 'POST', body: '{}' }),
  agentRuns: (id: string): Promise<AgentRunRow[]> => req(`/workspace-agents/${id}/runs`),
  skills: (): Promise<SkillRow[]> => req('/skills'),
  createSkill: (b: { name: string; description: string; body: string }): Promise<SkillRow> =>
    req('/skills', { method: 'POST', body: JSON.stringify(b) }),
  patchSkill: (id: string, b: { name: string; description: string; body: string }): Promise<SkillRow> =>
    req(`/skills/${id}`, { method: 'PATCH', body: JSON.stringify(b) }),
  deleteSkill: (id: string) => req(`/skills/${id}`, { method: 'DELETE' }),

  aiConfig: (): Promise<{ baseUrl: string; model: string; enabled: boolean; keySet: boolean }> =>
    req('/settings/ai'),
  saveAiConfig: (body: { baseUrl?: string; model?: string; enabled?: boolean; apiKey?: string }) =>
    req('/settings/ai', { method: 'PUT', body: JSON.stringify(body) }),
  driveStatus: (): Promise<DriveStatus> => req('/settings/drive'),
  saveDriveKey: (key: string): Promise<DriveStatus> =>
    req('/settings/drive/key', { method: 'PUT', body: JSON.stringify({ key }) }),
  driveRoots: (): Promise<DriveRoot[]> => req('/drive/roots'),
  connectDrive: (root: DriveRoot): Promise<DriveStatus> =>
    req('/drive/connect', { method: 'POST', body: JSON.stringify({ driveId: root.id, kind: root.kind }) }),
  syncDrive: () => req('/drive/sync', { method: 'POST' }),
  disconnectDrive: (): Promise<DriveStatus> => req('/settings/drive', { method: 'DELETE' }),
  driveFiles: (p: { q?: string; folder?: string; limit?: number; offset?: number } = {}): Promise<DriveFile[]> => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(p)) if (v !== undefined && v !== '') qs.set(k, String(v));
    return req(`/drive/files?${qs}`);
  },
  taskDriveFiles: (taskId: string): Promise<DriveFile[]> => req(`/tasks/${encodeURIComponent(taskId)}/drive-files`),
  attachDriveFile: (taskId: string, fileId: string): Promise<DriveFile> =>
    req(`/tasks/${encodeURIComponent(taskId)}/drive-files`, { method: 'POST', body: JSON.stringify({ fileId }) }),
  detachDriveFile: (taskId: string, fileId: string) =>
    req(`/tasks/${encodeURIComponent(taskId)}/drive-files/${encodeURIComponent(fileId)}`, { method: 'DELETE' }),
};

export type DriveStatus = {
  keySet: boolean;
  serviceAccount: string;
  connected: boolean;
  driveId: string | null;
  driveName: string | null;
  rootKind: 'drive' | 'folder' | null;
  lastSyncAt: string | null;
  lastError: string | null;
  fileCount: number;
};

/** Something the service account can be connected to. */
export type DriveRoot = { id: string; name: string; kind: 'drive' | 'folder' };

export type DriveFile = {
  id: string;
  name: string;
  mimeType: string;
  isFolder: boolean;
  parentId: string | null;
  url: string | null;
  iconLink: string | null;
  size: number | null;
  modifiedAt: string | null;
  modifiedBy: string | null;
  /** A task link whose file is no longer in the drive. */
  missing?: boolean;
};

/**
 * One step of the copilot's work: a tool it is calling, then the same `i`
 * again with `done` once the tool has answered — which is when the server
 * knows enough to name what it read or changed.
 */
export interface AiToolStep {
  i: number;
  name: string;
  hint?: string;
  done?: boolean;
  error?: string;
}

/** Stream an AI response (SSE over POST). Calls onDelta per token. */
export async function aiStream(
  body: { messages?: { role: string; content: string }[]; action?: string; prompt?: string; selection?: string; docId?: string },
  onDelta: (t: string) => void,
  signal?: AbortSignal,
  onTool?: (step: AiToolStep) => void,
): Promise<void> {
  const res = await fetch('/api/ai', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.body) {
    let msg = 'AI request failed';
    try {
      const d = await res.json();
      if (d?.error) msg = d.error;
    } catch {
      /* ignore */
    }
    throw new Error(msg);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop() ?? '';
    for (const line of lines) {
      const t = line.trim();
      if (!t.startsWith('data:')) continue;
      const data = t.slice(5).trim();
      if (data === '[DONE]') return;
      // Parse inside the try, act outside it: an in-band error must reach the
      // caller, and it cannot do that from a block whose catch ignores throws.
      let p: { text?: string; error?: string; tool?: AiToolStep };
      try {
        p = JSON.parse(data);
      } catch {
        continue; // partial frame
      }
      if (p.text) onDelta(p.text);
      if (p.tool) onTool?.(p.tool);
      if (p.error) throw new Error(p.error);
    }
  }
}
