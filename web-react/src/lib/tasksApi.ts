import type { StoredFile } from './uploads';
import type { Reaction } from './emoji';
import type { Filter } from './taskFilter';
import type { SortRule } from './taskSort';

// Client for the projects/tasks endpoints and the home dashboard payload.
// Same-origin and cookie-authed, matching docsApi.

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
  return res.status === 204 ? null : res.json();
}

const body = (v: unknown) => ({ body: JSON.stringify(v) });

export type TaskStatus = 'todo' | 'doing' | 'review' | 'approved' | 'done' | 'discarded';
export const STATUSES: TaskStatus[] = ['todo', 'doing', 'review', 'approved', 'done', 'discarded'];
/** Finished as done: counted as completed (server/src/task-writes.js COMPLETE). */
export const isComplete = (s: string) => s === 'done' || s === 'approved';
/** No longer open — completed, or discarded. A discarded task is closed
 *  without being completed: it leaves progress totals altogether. */
export const isClosed = (s: string) => isComplete(s) || s === 'discarded';
/** The five rules a task can repeat on. Mirrors REPEAT_RULES in
 *  server/src/repeat.js, which is what actually applies them. */
export const REPEAT_LABEL: Record<string, string> = {
  daily: 'Every day',
  weekdays: 'Every weekday',
  weekly: 'Every week',
  biweekly: 'Every two weeks',
  monthly: 'Every month',
};
export const REPEAT_RULES = Object.keys(REPEAT_LABEL);

/** One property a public form asks for, as the owner saved it. */
export interface FormField {
  id: string;
  required: boolean;
}

/** A property the form *could* ask for. Person, relation and file are not on
 *  this list — the server decides, and hands back what it allows. */
export interface AskableProp {
  id: string;
  label: string;
  type: string;
}

export interface FormSettings {
  token: string | null;
  url: string | null;
  intro: string;
  fields: FormField[];
  askable: AskableProp[];
}

/** A named starting point for a row: what it begins with, and optionally a
 *  body for its page. */
export interface RowTemplateRow {
  id: string;
  project_id: string;
  name: string;
  icon: string;
  props: Record<string, unknown>;
  fields: Record<string, unknown>;
  body: string | null;
  position: number;
  created_at: string;
}

export interface RowTemplateBody {
  name: string;
  icon: string;
  props: Record<string, unknown>;
  fields: Record<string, unknown>;
  body: string | null;
}

/** What an import did, or would do when `dry`. */
export interface CsvImportResult {
  dry: boolean;
  created: number;
  skipped: number;
  /** Rows a previous import already brought in, matched by their ID column. */
  already?: number;
  columns: {
    header: string;
    kind: 'builtin' | 'prop' | 'new' | 'skip';
    field: string | null;
    propId: string | null;
    /** The property this column stepped in front of, when they share a name. */
    shadows?: string | null;
  }[];
  errors: { line: number; error: string }[];
  errorCount: number;
}

export const STATUS_LABEL: Record<TaskStatus, string> = {
  todo: 'To do',
  doing: 'In progress',
  review: 'Review',
  approved: 'Approved',
  done: 'Done',
  discarded: 'Discarded',
};

/**
 * A task's type is the `key` of one of its project's `TaskKindRow`s — a plain
 * string, not a closed union, because anyone can add a type from the UI.
 * Resolve it to a row with `useKind` before drawing a label or colour.
 */
export type TaskKind = string;

export interface TaskKindRow {
  id: string;
  project_id: string;
  key: string;
  label: string;
  color: string;
  /** Holds children, the way Epic does. Drives the parent picker and rollups. */
  is_group: boolean;
  position: number;
  /** A name from KIND_ICONS, or null for the default glyph. Ignored by the four fixed types. */
  icon?: string | null;
}

export type SprintState = 'planned' | 'active' | 'done';

export interface SprintRow {
  id: string;
  project_id: string;
  name: string;
  start_at: string | null;
  end_at: string | null;
  state: SprintState;
  /** Postgres aggregates arrive as strings. */
  total: string;
  done: string;
  points: string;
  points_done: string;
}

/** A database is either a board of work, or a plain table of records. */
export type ProjectMode = 'tasks' | 'data';

/** A project's say over one built-in property. The property's type and id
 *  are not on offer: a hidden Due still drives overdue, a renamed Status still
 *  drives the board. */
export interface BuiltinOverride {
  label?: string;
  hidden?: boolean;
}

export interface ProjectRow {
  id: string;
  name: string;
  /** The project's short name in a task key: the MD of MD-14. Null only on a
   *  project that predates the column and has not been through the backfill. */
  key: string | null;
  icon: string;
  color: string;
  doc_id: string | null;
  position: number;
  parent_id: string | null;
  mode: ProjectMode;
  /** Per-project colours for the four fixed statuses, `{ status: colour }`.
   *  Missing keys fall back to the palette builtinProps has always drawn. */
  status_colors: Record<string, string>;
  /** What this project says about its built-in properties, by `sys:` id — a
   *  label of its own, and whether the property is shown at all. */
  builtin_props: Record<string, BuiltinOverride>;
  /** Postgres count() arrives as a string. */
  total: string;
  done: string;
  overdue: string;
  space_id: string | null;
}

export type PropType =
  | 'text' | 'number' | 'select' | 'multi_select'
  | 'date' | 'checkbox' | 'person' | 'url' | 'email' | 'phone'
  | 'file' | 'relation' | 'formula' | 'rollup';

export const PROP_TYPES: PropType[] = [
  'text', 'number', 'select', 'multi_select', 'date', 'checkbox', 'person',
  'url', 'email', 'phone', 'file', 'relation', 'formula', 'rollup',
];

export const PROP_TYPE_LABEL: Record<PropType, string> = {
  text: 'Text', number: 'Number', select: 'Select', multi_select: 'Multi-select',
  date: 'Date', checkbox: 'Checkbox', person: 'Person', url: 'URL',
  email: 'Email', phone: 'Phone', file: 'Files & media', relation: 'Relation',
  formula: 'Formula', rollup: 'Rollup',
};

/** Types computed from other cells rather than stored — see lib/computed.ts.
 *  Nothing writes them, so every editor renders them read-only. */
export const COMPUTED_TYPES: PropType[] = ['formula', 'rollup'];

export const isComputed = (type: PropType) => COMPUTED_TYPES.includes(type);

/** The shapes a saved view can take. Mirrors VIEW_KINDS in server/src/views.js. */
export type ViewKind = 'backlog' | 'board' | 'table' | 'gantt' | 'calendar' | 'gallery' | 'dashboard' | 'chart';

export const VIEW_KINDS: ViewKind[] = ['backlog', 'board', 'table', 'gantt', 'calendar', 'gallery', 'dashboard', 'chart'];

export const VIEW_KIND_LABEL: Record<ViewKind, string> = {
  backlog: 'Backlog', board: 'Board', table: 'Table',
  gantt: 'Gantt', calendar: 'Calendar', gallery: 'Gallery', dashboard: 'Dashboard', chart: 'Chart',
};

/** A chart view's settings. Mirrors cleanChart in server/src/chart.js. */
export interface ChartConfig {
  type: 'bar' | 'hbar' | 'line' | 'donut';
  /** A FilterField key — a category, or a date to bucket by `unit`. */
  x: string;
  unit: 'day' | 'week' | 'month';
  measure: 'count' | 'sum' | 'avg';
  /** The number field a sum or an average reads; null for a count. */
  of: string | null;
  /** A second category the bars are split by. */
  stack: string | null;
}

/** What the chart route answers: the buckets along the axis, and one series
 *  per stack value whose `values` line up with them. */
export interface ChartData {
  buckets: { key: string; value: number }[];
  series: { key: string; values: number[] }[];
  /** Rows the view's filters let through — the count a donut's middle shows. */
  tasks: number;
  /** Ids of filters SQL cannot evaluate (formulas, rollups), left out. */
  ignored: string[];
}

/**
 * Everything a view remembers. One bag rather than six columns because the
 * toolbar reads and writes it as a unit — see server/src/views.js.
 *
 * `props` null means "never configured", which is what lets a view fall back to
 * its type's default set instead of showing nothing.
 */
export interface ViewConfig {
  filters?: Filter[];
  sort?: SortRule[];
  /** A FilterField key, or null for an ungrouped view. */
  groupBy?: string | null;
  props?: string[] | null;
  /** 'all', 'backlog', or a sprint id. */
  scope?: string;
  chart?: ChartConfig;
}

export interface ViewRow {
  id: string;
  project_id: string;
  name: string;
  kind: ViewKind;
  position: number;
  config: ViewConfig;
}

export interface PropOption {
  id: string;
  label: string;
  color: string;
}

export interface PropRow {
  id: string;
  project_id: string;
  key: string;
  label: string;
  type: PropType;
  options: PropOption[];
  target_project_id: string | null;
  position: number;
  /** A built-in the project has switched off: kept out of cards, columns,
   *  filters and the peek, still listed in the properties dialog so it can be
   *  switched back on. Never set on a database-defined property. */
  hidden?: boolean;
  /** Type-specific settings: a formula's expression, a rollup's
   *  (relation, target, function). Empty for every other type. */
  config?: { expression?: string; relation?: string; target?: string; fn?: string };
  /** The other half of a two-way relation, if it has one. */
  paired_prop_id?: string | null;
  /** True on the generated half — its edges live under the defining property,
   *  read backwards. */
  is_inverse?: boolean;
}

/** A row in another database, as shown on a relation chip. */
export interface RelatedRow {
  id: string;
  title: string;
  project_id: string;
  project_name: string;
  doc_id: string | null;
}

/** One of the people a task is on, in the order they were put there. */
export interface Assignee {
  id: string;
  name: string;
}

export interface DueChange { from: string | null; to: string | null; at: string; by_name: string | null }

export interface TaskRow {
  id: string;
  project_id: string;
  /** The task's number within its project: the 14 of MD-14. It is already part
   *  of `title`, which is what every view shows; this is here for the places
   *  that want the number on its own, such as a link or a sort. */
  num: number | null;
  title: string;
  status: TaskStatus;
  /** The first assignee. Kept for the narrow cells that show a single name —
   *  `assignees` is the whole list. */
  assignee_id: string | null;
  assignee_name: string | null;
  assignees: Assignee[];
  start_at: string | null;
  due_at: string | null;
  priority: number;
  progress: number;
  points: number | null;
  milestone: boolean;
  /** One of REPEAT_RULES, or null. Finishing a task that carries one creates
   *  the next occurrence — see server/src/repeat.js. */
  repeat_rule: string | null;
  /** The occurrence this one was spawned by, for a repeating task. Also the
   *  interlock that stops two simultaneous completions making two successors. */
  repeat_of?: string | null;
  /** Hours. Points size a sprint; this sizes a week. */
  estimate_h: number | null;
  /** Who sent this in through the database's public intake form, in whatever
   *  they chose to tell us. Null for every task a signed-in person made —
   *  those have created_by instead. */
  submitted_by?: string | null;
  doc_id: string | null;
  parent_id: string | null;
  kind: TaskKind;
  sprint_id: string | null;
  position: number;
  done_at: string | null;
  deps: string[];
  /** Focus areas, read from the tags on the task's own page. Empty when the
   *  task has no page yet, or its page is untagged; absent on a row that came
   *  from a cached response predating them. */
  tags?: string[];
  /** Files on the task itself. A column, not a property, so every database has
   *  them without one first having to be defined. */
  attachments?: StoredFile[];
  props: Record<string, unknown>;
  created_at?: string;
  updated_at?: string;
  /** Names, resolved server-side, so "created by" can be a property without a
   *  second lookup table in the browser. */
  created_by_name?: string | null;
  updated_by_name?: string | null;
  /** Ids of the rows this one links to, keyed by relation property id.
   *  Carried on the list so a rollup can reduce them without a request per
   *  row — distinct from TaskDetail.relations, which carries whole rows. */
  relationIds?: Record<string, string[]>;
  /** Opening text of the row's own page; null when it has no page or an empty
   *  one. Shown by the gallery view — run it through previewLine() first. */
  preview: string | null;
}

/** A task seen from outside its own board, so it has to say where it lives. */
export interface AnyTaskRow extends TaskRow {
  project_name: string;
  project_icon: string;
  space_id: string | null;
}

/** What a page knows about the task it belongs to. */
export interface DocTask {
  id: string;
  title: string;
  status: TaskStatus;
  project_id: string;
  project_name: string;
  project_icon: string;
  project_mode: ProjectMode;
}

export interface TaskDetail extends TaskRow {
  relations: Record<string, RelatedRow[]>;
  backlinks: RelatedRow[];
}

export interface TaskPatch {
  title?: string;
  status?: TaskStatus;
  /** Everyone on the task. Sending it replaces the list. */
  assigneeIds?: string[];
  /** The single-assignee form, still used by the table's one-name cell. */
  assigneeId?: string | null;
  startAt?: string | null;
  dueAt?: string | null;
  priority?: number;
  progress?: number;
  points?: number | null;
  milestone?: boolean;
  /** '' or null stops it repeating. */
  repeatRule?: string | null;
  estimateH?: number | null;
  attachments?: StoredFile[];
  docId?: string | null;
  position?: number;
  kind?: TaskKind;
  sprintId?: string | null;
  parentId?: string | null;
  props?: Record<string, unknown>;
}

export interface ActivityRow {
  kind: 'doc_created' | 'doc_edited' | 'comment' | 'task_created' | 'task_done';
  actor_id: string | null;
  actor_name: string | null;
  /** 'agent' when the account that did this runs on someone's behalf. */
  actor_kind: 'person' | 'agent';
  /** 'ai' when the copilot made this write inside that person's session. */
  via: 'human' | 'ai';
  at: string;
  doc_id: string | null;
  project_id: string | null;
  title: string;
  icon: string;
  task_id: string | null;
  body: string | null;
}

export interface MyTask {
  id: string;
  title: string;
  status: TaskStatus;
  due_at: string | null;
  priority: number;
  progress: number;
  project_id: string;
  project_name: string;
  project_icon: string;
  bucket: 'overdue' | 'today' | 'week' | 'later';
}

export interface HomePayload {
  briefing?: { id: string; revision: number; instruction: string; changed_at: string; project_id: string; project_name: string }[];
  myTasks: Record<'overdue' | 'today' | 'week' | 'later', MyTask[]>;
  recentDocs: { id: string; title: string; icon: string; updated_at: string; preview?: string | null; updated_by_name: string | null }[];
  activity: ActivityRow[];
  projects: ProjectRow[];
  /** Pages you own (server/src/verify.js) that have gone to Needs review. */
  reviewPages?: { id: string; title: string; icon: string; reason?: 'expired' | 'edited'; verifiedAt: string }[];
}

/** GET /api/home/needs (server/src/needs.js). `overdue` counts past-due only;
 *  the overdue list also holds due-today tasks (`today: true`), counted in
 *  `dueToday`. Each list is capped at 20; counts are the full totals. */
export interface NeedsCounts { review: number; overdue: number; dueToday: number; mentions: number; changed: number }
export interface NeedsPayload {
  counts: NeedsCounts;
  review: { suggestionId: string; docId: string; docTitle: string; authorName: string; writerVia: string | null; submittedAt: string; inline?: boolean }[];
  overdue: { taskId: string; title: string; projectId: string; projectName: string; dueAt: string; today: boolean }[];
  mentions: {
    notificationId: string; commentId: string; threadId: string; docId: string | null; taskId: string | null;
    projectId: string | null; title: string; authorName: string; snippet: string | null; createdAt: string; canResolve: boolean;
  }[];
  changed: { docId: string; title: string; changedByName: string; changedAt: string }[];
  today: string;
  tomorrow: string;
}

/* ---- automations ------------------------------------------------------ */

/** What sets a rule off. Mirrors AUTOMATION_TRIGGERS in
 *  server/src/automations.js. `due` and `stale` are found by an hourly sweep
 *  rather than by a write, and each fires once per task. */
export type AutomationTrigger = 'status' | 'created' | 'assigned' | 'due' | 'stale' | 'manual';

/** One thing a rule does. `assign` carries a list; everything else carries one
 *  value, and `null` means "clear it" — a rule that empties the sprint moves a
 *  task to the backlog, which is a real thing to want. */
export type AutomationAction =
  | { type: 'assign'; userIds: string[] }
  | { type: 'status'; value: TaskStatus }
  | { type: 'kind'; value: string }
  /** A sprint id, `'active'` for whichever sprint is running, or null for the backlog. */
  | { type: 'sprint'; value: string | null }
  | { type: 'priority'; value: number }
  | { type: 'points'; value: number | null }
  | { type: 'progress'; value: number };

export type AutomationSummary = Pick<AutomationRow, 'id' | 'project_id' | 'name' | 'trigger_kind' | 'trigger_value' | 'active'> & {
  action_count: number;
};

export interface AutomationRow {
  id: string;
  project_id: string;
  name: string;
  /** Which tasks the rule may touch — the same filter shape a saved view
   *  stores. Empty means every task. */
  condition: Filter[];
  trigger_kind: AutomationTrigger;
  /** The status a task has to enter, for a `status` rule. Null for a manual one. */
  trigger_value: string | null;
  actions: AutomationAction[];
  active: boolean;
  position: number;
}

/* ---- agent runs -------------------------------------------------------- */

export interface AgentRow {
  id: string;
  name: string;
  username: string | null;
  email: string;
}

export type RunStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';

export interface AgentRunRow {
  id: string;
  agent_id: string;
  agent_name: string | null;
  task_id: string | null;
  trigger: 'assign' | 'mention' | 'manual';
  status: RunStatus;
  started_at: string | null;
  canCancel?: boolean;
  stale?: boolean | null;
  delivery?: {
    decisions: Array<{ id: string; revision: number; current: string; rationale: string }>;
    page: { id: string; verification: { state: 'verified' | 'needs_review' | 'unverified'; reason?: 'edited' | 'expired' } } | null;
  } | null;
  result: string;
  error: string | null;
  created_at: string;
  finished_at: string | null;
}

/** One message in a task's thread. `parent_id` threads a reply under another. */
export interface TaskComment {
  id: string;
  body: string;
  author_id: string | null;
  author_name: string | null;
  author_kind?: string | null;
  parent_id: string | null;
  resolved: boolean;
  created_at: string;
  /** Set once the author has rewritten it; null while untouched. */
  edited_at?: string | null;
  reactions?: Reaction[];
  /** Files posted with it — a voice note. */
  attachments?: StoredFile[];
}

export const tasksApi = {
  home: (spaceId?: string): Promise<HomePayload> => req(spaceId ? `/home?spaceId=${encodeURIComponent(spaceId)}` : '/home'),
  needs: (spaceId?: string): Promise<NeedsPayload> =>
    req(spaceId ? `/home/needs?spaceId=${encodeURIComponent(spaceId)}` : '/home/needs'),

  projects: (): Promise<ProjectRow[]> => req('/projects'),
  createProject: (b: { name: string; icon?: string; color?: string; docId?: string; parentId?: string | null; mode?: ProjectMode; spaceId?: string }): Promise<ProjectRow> =>
    req('/projects', { method: 'POST', ...body(b) }),
  patchProject: (
    id: string,
    b: Partial<{ name: string; key: string; icon: string; color: string; position: number; archived: boolean; mode: ProjectMode; statusColors: Record<string, string>; builtinProps: Record<string, BuiltinOverride> }>,
  ) =>
    req(`/projects/${id}`, { method: 'PATCH', ...body(b) }),
  archiveProject: (id: string) => req(`/projects/${id}`, { method: 'DELETE' }),
  moveProject: (id: string, b: { parentId: string | null; position?: number }): Promise<ProjectRow> =>
    req(`/projects/${id}/move`, { method: 'POST', ...body(b) }),

  views: (projectId: string): Promise<ViewRow[]> => req(`/projects/${projectId}/views`),
  createView: (projectId: string, b: { name?: string; kind?: ViewKind; config?: ViewConfig }): Promise<ViewRow> =>
    req(`/projects/${projectId}/views`, { method: 'POST', ...body(b) }),
  /** `config` is MERGED server-side, so one facet can be saved without
   *  restating the rest — see the PATCH in server/src/views.js. */
  patchView: (id: string, b: Partial<{ name: string; kind: ViewKind; position: number; config: ViewConfig }>): Promise<ViewRow> =>
    req(`/views/${id}`, { method: 'PATCH', ...body(b) }),
  deleteView: (id: string) => req(`/views/${id}`, { method: 'DELETE' }),
  /** Counted server-side; the view's filters and scope go along with it. */
  chart: (projectId: string, b: { chart: ChartConfig; filters: Filter[]; scope: string }): Promise<ChartData> =>
    req(`/projects/${projectId}/chart`, { method: 'POST', ...body(b) }),

  props: (projectId: string): Promise<PropRow[]> => req(`/projects/${projectId}/props`),
  createProp: (
    projectId: string,
    b: { label: string; type?: PropType; options?: PropOption[]; targetProjectId?: string; twoWay?: boolean; inverseLabel?: string; config?: PropRow['config'] },
  ): Promise<PropRow> => req(`/projects/${projectId}/props`, { method: 'POST', ...body(b) }),
  patchProp: (
    id: string,
    b: Partial<{ label: string; type: PropType; options: PropOption[]; position: number; targetProjectId: string | null; config: PropRow['config'] }>,
  ): Promise<PropRow> => req(`/props/${id}`, { method: 'PATCH', ...body(b) }),
  deleteProp: (id: string) => req(`/props/${id}`, { method: 'DELETE' }),

  kinds: (projectId: string): Promise<TaskKindRow[]> => req(`/projects/${projectId}/kinds`),
  createKind: (projectId: string, b: { label: string; color?: string; isGroup?: boolean; icon?: string | null }): Promise<TaskKindRow> =>
    req(`/projects/${projectId}/kinds`, { method: 'POST', ...body(b) }),
  patchKind: (id: string, b: Partial<{ label: string; color: string; isGroup: boolean; position: number; icon: string | null }>): Promise<TaskKindRow> =>
    req(`/kinds/${id}`, { method: 'PATCH', ...body(b) }),
  /** Resolves with how many tasks were moved off the deleted type, and where. */
  deleteKind: (id: string): Promise<{ moved: number; movedTo: string }> =>
    req(`/kinds/${id}`, { method: 'DELETE' }),

  projectTasks: (id: string): Promise<TaskRow[]> => req(`/projects/${id}/tasks`),
  /** Every live task in the workspace, plus the union of the task types the
   *  projects define — what the cross-project Tasks view filters over.
   *  `allSpaces` also lists tasks in spaces you have not joined. */
  allTasks: (allSpaces = false): Promise<{ tasks: AnyTaskRow[]; kinds: { key: string; label: string }[] }> =>
    req(allSpaces ? '/tasks?spaces=all' : '/tasks'),
  /** `templateId` names a row template; it fills in what this body leaves out
   *  and never overrules what it sets. */
  createTask: (b: { projectId: string; title: string; templateId?: string } & TaskPatch): Promise<TaskRow> =>
    req('/tasks', { method: 'POST', ...body(b) }),
  patchTask: (id: string, b: TaskPatch): Promise<TaskRow> =>
    req(`/tasks/${id}`, { method: 'PATCH', ...body(b) }),
  deleteTask: (id: string) => req(`/tasks/${id}`, { method: 'DELETE' }),

  task: (id: string): Promise<TaskDetail> => req(`/tasks/${id}`),
  addRelation: (id: string, propId: string, toId: string) =>
    req(`/tasks/${id}/relations`, { method: 'POST', ...body({ propId, toId }) }),
  removeRelation: (id: string, propId: string, toId: string) =>
    req(`/tasks/${id}/relations`, { method: 'DELETE', ...body({ propId, toId }) }),
  /** Creates the row's page on first call, returns the same id after that. */
  taskPage: (id: string): Promise<{ docId: string }> => req(`/tasks/${id}/page`, { method: 'POST' }),
  /** The task a page belongs to, for the link back to its board. Null for the
   *  great majority of pages, which belong to no task. */
  docTask: (docId: string): Promise<{ task: DocTask | null }> => req(`/docs/${docId}/task`),

  sprints: (projectId: string): Promise<SprintRow[]> => req(`/projects/${projectId}/sprints`),
  createSprint: (projectId: string, b: { name: string; startAt?: string | null; endAt?: string | null }): Promise<SprintRow> =>
    req(`/projects/${projectId}/sprints`, { method: 'POST', ...body(b) }),
  patchSprint: (id: string, b: Partial<{ name: string; startAt: string | null; endAt: string | null; state: SprintState }>): Promise<SprintRow> =>
    req(`/sprints/${id}`, { method: 'PATCH', ...body(b) }),
  deleteSprint: (id: string) => req(`/sprints/${id}`, { method: 'DELETE' }),

  /** Every move of the due date, oldest first. `from` of the first is the
   *  date the task had before anyone changed it. */
  dueHistory: (taskId: string): Promise<DueChange[]> => req(`/tasks/${taskId}/due-history`),
  comments: (taskId: string): Promise<TaskComment[]> => req(`/tasks/${taskId}/comments`),
  addComment: (taskId: string, b: { body: string; parentId?: string | null; attachments?: StoredFile[] }): Promise<TaskComment> =>
    req(`/tasks/${taskId}/comments`, { method: 'POST', ...body(b) }),
  /** Shared with a page's comments — same table, same routes. */
  editComment: (id: string, b: { body: string }): Promise<{ body: string; edited_at: string }> =>
    req(`/comments/${id}`, { method: 'PATCH', ...body(b) }),
  deleteComment: (id: string) => req(`/comments/${id}`, { method: 'DELETE' }),

  addDep: (id: string, dependsOn: string) =>
    req(`/tasks/${id}/deps`, { method: 'POST', ...body({ dependsOn }) }),
  removeDep: (id: string, dependsOn: string) =>
    req(`/tasks/${id}/deps/${dependsOn}`, { method: 'DELETE' }),

  /** The intake form a database has, if any. */
  form: (projectId: string): Promise<FormSettings> => req(`/projects/${projectId}/form`),
  /** Turn one on, reword it, choose its fields, or replace its address. */
  saveForm: (projectId: string, b: { intro?: string; rotate?: boolean; fields?: FormField[] }): Promise<FormSettings> =>
    req(`/projects/${projectId}/form`, { method: 'POST', ...body(b) }),
  /** Turn it off. The address stops working at once and is not kept. */
  closeForm: (projectId: string) => req(`/projects/${projectId}/form`, { method: 'DELETE' }),

  automationSummary: (signal: AbortSignal): Promise<AutomationSummary[]> => req('/automation-summary', { signal }),
  automations: (projectId: string): Promise<AutomationRow[]> => req(`/projects/${projectId}/automations`),
  automationRuns: (projectId: string): Promise<{ id: string; ran_at: string; result: string; name: string; title: string }[]> =>
    req(`/projects/${projectId}/automation-runs`),
  createAutomation: (projectId: string, b: { active?: boolean; name?: string; trigger?: AutomationTrigger; value?: string | null; actions?: AutomationAction[]; condition?: Filter[] }): Promise<AutomationRow> =>
    req(`/projects/${projectId}/automations`, { method: 'POST', ...body(b) }),
  patchAutomation: (id: string, b: Partial<{ name: string; trigger: AutomationTrigger; value: string | null; actions: AutomationAction[]; condition: Filter[]; active: boolean; position: number }>): Promise<AutomationRow> =>
    req(`/automations/${id}`, { method: 'PATCH', ...body(b) }),
  deleteAutomation: (id: string) => req(`/automations/${id}`, { method: 'DELETE' }),
  /** Fire a rule on one task by hand — what makes a rule a quick action. */
  runAutomation: (taskId: string, automationId: string): Promise<{ ok: true; applied: unknown[] }> =>
    req(`/tasks/${taskId}/automations/${automationId}/run`, { method: 'POST' }),

  /** The row templates a database offers. */
  rowTemplates: (projectId: string): Promise<RowTemplateRow[]> => req(`/projects/${projectId}/row-templates`),
  createRowTemplate: (projectId: string, b: Partial<RowTemplateBody>): Promise<RowTemplateRow> =>
    req(`/projects/${projectId}/row-templates`, { method: 'POST', ...body(b) }),
  patchRowTemplate: (id: string, b: Partial<RowTemplateBody>): Promise<RowTemplateRow> =>
    req(`/row-templates/${id}`, { method: 'PATCH', ...body(b) }),
  deleteRowTemplate: (id: string) => req(`/row-templates/${id}`, { method: 'DELETE' }),

  /**
   * Read a CSV into this database. `dry` reports what would happen and writes
   * nothing, which is what the dialog shows before anyone commits to a file.
   */
  importCsv: (projectId: string, text: string, opts: { dry?: boolean; create?: boolean; silent?: boolean } = {}): Promise<CsvImportResult> => {
    const q = new URLSearchParams();
    if (opts.dry) q.set('dry', '1');
    if (opts.create) q.set('create', '1');
    // Admin only; the server refuses it from anyone else.
    if (opts.silent) q.set('notify', '0');
    return req(`/projects/${projectId}/import.csv?${q}`, {
      method: 'POST',
      body: text,
      headers: { 'Content-Type': 'text/csv' },
    });
  },

  agents: (): Promise<AgentRow[]> => req('/agents'),
  taskRuns: (taskId: string): Promise<AgentRunRow[]> => req(`/tasks/${taskId}/runs`),
  startRun: (taskId: string, agentId: string): Promise<AgentRunRow> =>
    req(`/tasks/${taskId}/runs`, { method: 'POST', ...body({ agentId }) }),
  cancelRun: (id: string): Promise<AgentRunRow> => req(`/agent/runs/${id}/cancel`, { method: 'POST' }),
};
