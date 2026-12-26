// "When a task enters this status, do these things."
//
// The smallest automation that pays for itself: the board move someone makes
// twenty times a day, done once. A quick action is the same list of actions
// with nobody firing it automatically — same table, different trigger_kind —
// because a rule you sometimes want to run by hand and a button you sometimes
// want to run by itself are the same thing twice.
import crypto from 'node:crypto';
import { pool } from './db.js';
import { setAssignees, MAX_ASSIGNEES, STATUSES, COMPLETE } from './task-writes.js';
import { notifyAssigneesById } from './assignees.js';

/**
 * What can set a rule off.
 *
 * `status` and `manual` were the whole list, which meant a rule could only ever
 * answer a board move. The other three are the things people actually want a
 * rule for: tag the new bugs, notify on a handover, and chase what has gone
 * quiet or gone past its date.
 *
 * `status`, `created` and `assigned` are events — they fire on a write as it
 * happens. `due` and `stale` are conditions, so they are swept for; see
 * sweepTimeTriggers for why each of those fires once per task and not once an
 * hour forever.
 */
export const AUTOMATION_TRIGGERS = ['status', 'created', 'assigned', 'due', 'stale', 'manual'];

/** The triggers a clock finds rather than a person. */
export const SWEPT_TRIGGERS = ['due', 'stale'];

/** What `due` can mean. `today` is the morning-of nudge; `overdue` is the one
 *  after the date has passed. */
export const DUE_VALUES = ['today', 'overdue'];

/** How long `stale` waits, when a rule does not say. */
const DEFAULT_STALE_DAYS = 7;
export const ACTION_TYPES = ['assign', 'status', 'priority', 'kind', 'sprint', 'points', 'progress'];
/** Enough rules for a real workflow, few enough that a status change stays one
 *  round trip rather than a batch job. */
const MAX_ACTIONS = 10;

/**
 * The actions a rule may carry, with anything unrecognised dropped.
 *
 * A trust boundary: the body is written whole by the settings dialog and read
 * straight back into SQL later. Shapes are checked here; whether a status,
 * type or sprint still exists is checked when the rule runs, because a rule
 * outlives the things it names.
 */
export function cleanActions(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const a of value) {
    if (!a || typeof a !== 'object' || !ACTION_TYPES.includes(a.type)) continue;
    if (a.type === 'assign') {
      const userIds = Array.isArray(a.userIds)
        ? [...new Set(a.userIds.filter((id) => typeof id === 'string' && id))].slice(0, MAX_ASSIGNEES)
        : [];
      out.push({ type: 'assign', userIds });
    } else if (a.type === 'priority' || a.type === 'points' || a.type === 'progress') {
      out.push({ type: a.type, value: a.value == null ? null : Number(a.value) || 0 });
    } else {
      out.push({ type: a.type, value: a.value == null ? null : String(a.value).slice(0, 200) });
    }
    if (out.length >= MAX_ACTIONS) break;
  }
  return out;
}

/**
 * The value stored beside a trigger, normalised for the trigger it belongs to.
 *
 * Each trigger reads its value differently, and the ones that read nothing
 * store NULL rather than whatever the dialog last had in the box — a stale
 * value on a trigger that ignores it is what makes a rule look like it should
 * be firing when it is.
 */
export function triggerValue(kind, raw) {
  if (kind === 'status') {
    const v = String(raw || 'done');
    return STATUSES.includes(v) ? v : 'done';
  }
  if (kind === 'due') {
    const v = String(raw || 'overdue');
    return DUE_VALUES.includes(v) ? v : 'overdue';
  }
  if (kind === 'stale') {
    // Days. Floored at one — "stale after zero days" is every task, every
    // sweep, which is a rule that fires on everything rather than on something.
    const n = Math.round(Number(raw));
    return String(Number.isFinite(n) && n > 0 ? Math.min(365, n) : DEFAULT_STALE_DAYS);
  }
  return null;
}

/** What a rule is set to right now, for a patch that changes only one half. */
async function triggerNow(id) {
  const { rows } = await pool.query(
    'SELECT trigger_kind, trigger_value FROM automations WHERE id = $1', [id]);
  return { kind: rows[0]?.trigger_kind ?? 'status', value: rows[0]?.trigger_value ?? null };
}

/** The sprint an action means. 'active' is the useful one — "move it into
 *  whatever we are working on now" survives the sprint it was written in. */
async function sprintTarget(projectId, value) {
  if (!value) return null;
  if (value === 'active') {
    const { rows } = await pool.query(
      `SELECT id FROM sprints WHERE project_id = $1 AND state = 'active'
        ORDER BY start_at ASC NULLS LAST LIMIT 1`,
      [projectId]
    );
    return rows[0]?.id ?? null;
  }
  const { rows } = await pool.query(
    'SELECT id FROM sprints WHERE id = $1 AND project_id = $2', [value, projectId]);
  return rows[0]?.id ?? null;
}

/**
 * Which tasks a rule is allowed to touch.
 *
 * The same {id, field, op, value} shape a saved view stores, so a condition and
 * a view filter are the same vocabulary and the UI can eventually share one
 * editor. Clauses are ANDed: every one must hold. An empty condition means
 * every task, which is what every rule written before this column meant.
 *
 * Evaluated here rather than in SQL because a rule runs against a row already
 * in hand — going back to the database to ask whether the row we are holding
 * matches would be a second query to answer a question we can answer locally.
 */
const FILTER_OPS = [
  'is', 'is_not', 'is_any_of', 'is_none_of', 'contains',
  'is_empty', 'is_not_empty', 'on', 'before', 'after', 'gt', 'lt',
];

/** A condition, with anything unrecognised dropped. Same trust boundary as
 *  cleanActions: written whole by the dialog, read back into a matcher. */
export function cleanCondition(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((f) => f && typeof f === 'object' && typeof f.field === 'string' && FILTER_OPS.includes(f.op))
    .slice(0, 10)
    .map((f) => ({
      id: typeof f.id === 'string' && f.id ? f.id.slice(0, 60) : crypto.randomUUID(),
      field: f.field.slice(0, 60),
      op: f.op,
      // Always a string, so a condition survives a JSON round trip unchanged —
      // the same rule the view filters follow.
      value: f.value == null ? '' : String(f.value).slice(0, 200),
    }));
}

/** The value a clause is asking about. Only columns a rule could sensibly gate
 *  on; a field it does not know about never matches, so a typo disables the
 *  rule rather than silently widening it. */
function fieldValue(task, field) {
  switch (field) {
    case 'status':    return task.status;
    case 'kind':      return task.kind;
    case 'title':     return task.title;
    case 'priority':  return task.priority;
    case 'points':    return task.points;
    case 'progress':  return task.progress;
    case 'milestone': return task.milestone;
    case 'sprint':
    case 'sprint_id': return task.sprint_id;
    case 'assignee':
    case 'assignee_id': return task.assignee_id;
    case 'due':
    case 'due_at':    return task.due_at;
    case 'start':
    case 'start_at':  return task.start_at;
    default:          return undefined;
  }
}

const asList = (v) => String(v ?? '').split(',').map((x) => x.trim()).filter(Boolean);
const empty = (v) => v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length);
const asDay = (v) => (v ? String(v).slice(0, 10) : '');

/** True when every clause holds. An unknown field fails closed. */
export function matchesCondition(task, condition) {
  const clauses = cleanCondition(condition);
  if (!clauses.length) return true;
  if (!task) return false;

  return clauses.every((f) => {
    const actual = fieldValue(task, f.field);
    if (actual === undefined && !['is_empty', 'is_not_empty'].includes(f.op)) return false;

    switch (f.op) {
      case 'is_empty':     return empty(actual);
      case 'is_not_empty': return !empty(actual);
      case 'is':           return String(actual ?? '') === f.value;
      case 'is_not':       return String(actual ?? '') !== f.value;
      case 'is_any_of':    return asList(f.value).includes(String(actual ?? ''));
      case 'is_none_of':   return !asList(f.value).includes(String(actual ?? ''));
      case 'contains':     return String(actual ?? '').toLowerCase().includes(f.value.toLowerCase());
      case 'gt':           return Number(actual) > Number(f.value);
      case 'lt':           return Number(actual) < Number(f.value);
      case 'on':           return asDay(actual) === asDay(f.value);
      case 'before':       return !!asDay(actual) && asDay(actual) < asDay(f.value);
      case 'after':        return !!asDay(actual) && asDay(actual) > asDay(f.value);
      default:             return false;
    }
  });
}

/**
 * Apply one rule's actions to one task.
 *
 * Writes columns directly rather than going back through PATCH /api/tasks/:id,
 * which is what stops a rule that sets a status from firing the rule for that
 * status: automations run on a change a person made, never on one another.
 * Two rules that fight each other settle by position, not by looping.
 *
 * Returns the action types that actually changed something, so the caller can
 * say what happened without re-reading the row twice.
 */
export async function runActions(task, actions, actorId) {
  const applied = [];
  const sets = [];
  const vals = [];
  const set = (sql, v) => { vals.push(v); sets.push(`${sql} = $${vals.length}`); };

  // Existing rules can set a field twice. SQL permits one assignment
  // per column, so keep the last requested value for each action.
  const effective = new Map(cleanActions(actions).map(action => [action.type, action]));
  for (const a of effective.values()) {
    if (a.type === 'assign') {
      const added = await setAssignees(task.id, a.userIds);
      applied.push({ type: 'assign', added });
      // A rule that assigns is still an assignment. Whoever it landed on hears
      // about it, and an agent gets the work queued — exactly as if a person
      // had typed the name in. Without this the agent owns work it never sees.
      await notifyAssigneesById(task.id, actorId, added)
        .catch((e) => console.error('[automation] notify assignees:', e.message));
      continue;
    }
    if (a.type === 'status') {
      // Guarded against a rule naming a status that no longer exists; the set
      // is fixed today, so this is cheap insurance rather than live logic.
      if (!STATUSES.includes(a.value)) continue;
      set('status', a.value);
      sets.push(COMPLETE.includes(a.value) ? 'done_at = coalesce(done_at, now())' : 'done_at = NULL');
      applied.push({ type: 'status', value: a.value });
      continue;
    }
    if (a.type === 'kind') {
      const { rows } = await pool.query(
        'SELECT 1 FROM task_kinds WHERE project_id = $1 AND key = $2', [task.project_id, a.value]);
      if (!rows[0]) continue;
      set('kind', a.value);
      applied.push({ type: 'kind', value: a.value });
      continue;
    }
    if (a.type === 'sprint') {
      const sprintId = await sprintTarget(task.project_id, a.value);
      // A rule pointing at "the active sprint" when there is none is a no-op,
      // not a move to the backlog — the backlog is what an empty value means,
      // and the two must not be confused.
      if (a.value === 'active' && !sprintId) continue;
      set('sprint_id', sprintId);
      applied.push({ type: 'sprint', value: sprintId });
      continue;
    }
    if (a.type === 'priority') { set('priority', a.value ?? 0); applied.push(a); continue; }
    if (a.type === 'points') { set('points', a.value); applied.push(a); continue; }
    if (a.type === 'progress') {
      const value = Math.max(0, Math.min(100, Math.round(a.value ?? 0)));
      set('progress', value);
      applied.push({ type: 'progress', value });
      continue;
    }
  }

  if (sets.length) {
    sets.push('updated_at = now()');
    set('updated_by', actorId ?? null);
    vals.push(task.id);
    await pool.query(
      `UPDATE tasks SET ${sets.join(', ')} WHERE id = $${vals.length} AND deleted_at IS NULL`, vals);
  }
  return applied;
}

// History is informational. A logging failure must never retry an action.
async function runRule(task, rule, actorId) {
  let result;
  try {
    const applied = await runActions(task, rule.actions, actorId);
    result = applied.map(action => {
      if (action.type === 'assign') return 'assignment updated';
      if (action.type === 'sprint') return action.value ? 'sprint updated' : 'moved to backlog';
      return action.type + ' → ' + (action.value ?? 'cleared');
    }).join(', ') || 'No changes · check actions and sprint availability';
    return applied;
  } catch (error) {
    result = error.code === '23503' ? 'Failed · a referenced item no longer exists'
      : 'Failed · could not update the task. Check the rule and task.';
    throw error;
  } finally {
    try {
      await pool.query('INSERT INTO automation_runs (rule_id, task_id, result) VALUES ($1,$2,$3)',
        [rule.id, task.id, result]);
      await pool.query(`DELETE FROM automation_runs WHERE id IN
        (SELECT id FROM automation_runs WHERE rule_id = $1 ORDER BY id DESC OFFSET 50)`, [rule.id]);
    } catch (error) { console.error('[automation] history:', error.message); }
  }
}

/**
 * Run every active rule listening for one thing that just happened.
 *
 * Called after the person's own write has landed, so a rule always sees — and
 * can override — what they actually did. Best-effort: a broken rule must not
 * fail the board move that triggered it, so this never throws at its caller.
 *
 * `value` narrows a trigger that has variants: which status was entered. A
 * trigger with no variants (`created`, `assigned`) matches whatever the rule
 * happens to have stored beside it, which is nothing.
 */
export async function fireTrigger({ task, kind, value = null, actorId }) {
  if (!task || !kind) return [];
  try {
    const { rows } = await pool.query(
      `SELECT * FROM automations
        WHERE project_id = $1 AND active = true AND trigger_kind = $2
          AND ($3::text IS NULL OR trigger_value = $3)
        ORDER BY position, created_at`,
      [task.project_id, kind, value]
    );
    const applied = [];
    for (const rule of rows) {
      // The trigger got it this far; the condition decides whether this
      // particular task is one the rule was written for.
      if (!matchesCondition(task, rule.condition)) continue;
      try { applied.push(...await runRule(task, rule, actorId)); }
      catch (error) { console.error('[automation] rule failed:', error.message); }
    }
    return applied;
  } catch (e) {
    console.error('[automation] apply failed:', e.message);
    return [];
  }
}

/** The status half, kept as its own name because that is what the task PATCH
 *  reads and because "entered" says something "value" does not. */
export const applyAutomations = ({ task, entered, actorId }) =>
  fireTrigger({ task, kind: 'status', value: entered, actorId });

/**
 * The tasks a swept rule is about, right now.
 *
 * `due` is read in the zone of whoever the rule would act for — except that a
 * rule belongs to a database rather than to a person, so it uses the server's
 * day. That is a real limitation and a deliberate one: the alternative is a
 * rule that fires at four different times for four readers of the same board,
 * which is harder to explain than a rule that fires at midnight where the
 * server lives.
 */
async function tasksFor(rule, today) {
  if (rule.trigger_kind === 'due') {
    const cmp = rule.trigger_value === 'today' ? '=' : '<';
    const { rows } = await pool.query(
      `SELECT * FROM tasks
        WHERE project_id = $1 AND deleted_at IS NULL AND status NOT IN ('done', 'approved', 'discarded')
          AND due_at IS NOT NULL AND due_at ${cmp} $2::date
        LIMIT 500`,
      [rule.project_id, today]
    );
    return rows;
  }
  if (rule.trigger_kind === 'stale') {
    const days = Number(rule.trigger_value) || DEFAULT_STALE_DAYS;
    const { rows } = await pool.query(
      `SELECT * FROM tasks
        WHERE project_id = $1 AND deleted_at IS NULL AND status NOT IN ('done', 'approved', 'discarded')
          AND updated_at < now() - ($2 || ' days')::interval
        LIMIT 500`,
      [rule.project_id, String(days)]
    );
    return rows;
  }
  return [];
}

/**
 * Run the rules a clock sets off, once each per task.
 *
 * The claim is the insert. A rule fires for a task only if this process is the
 * one that managed to write the (rule, task) row, so two servers sweeping the
 * same database at the same moment still act once — and a task that stays
 * overdue for a fortnight is not reassigned three hundred times.
 *
 * Deleting a rule drops its rows with it, so re-creating the same rule starts
 * clean, which is the only sensible reading of "I made this rule again".
 */
export async function sweepTimeTriggers(today = new Date().toISOString().slice(0, 10)) {
  const { rows: rules } = await pool.query(
    `SELECT * FROM automations a
      WHERE a.active = true AND a.trigger_kind = ANY($1)
        AND EXISTS (SELECT 1 FROM projects p WHERE p.id = a.project_id AND p.archived_at IS NULL)
      ORDER BY a.project_id, a.position, a.created_at`,
    [SWEPT_TRIGGERS]
  );
  let fired = 0;
  for (const rule of rules) {
    const tasks = await tasksFor(rule, today);
    for (const task of tasks) {
      if (!matchesCondition(task, rule.condition)) continue;
      const claim = await pool.query(
        'INSERT INTO automation_fires (rule_id, task_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
        [rule.id, task.id]
      );
      if (!claim.rowCount) continue;
      // created_by, not null: the actions include assigning, and an assignment
      // with no actor reads as nobody having handed it over.
      await runRule(task, rule, rule.created_by ?? null);
      fired += 1;
    }
  }
  return fired;
}

/** How often the sweep wakes. Hourly: `due today` should land within the
 *  morning, and anything finer is polling for a date that changes once a day. */
const SWEEP_INTERVAL_MS = 60 * 60 * 1000;

/** Sweep once at boot, then hourly. A failed sweep is logged, never fatal. */
export function startAutomationSweeper() {
  let running = false;
  const sweep = () => {
    if (running) return;
    running = true;
    sweepTimeTriggers()
      .then((n) => { if (n) console.log(`[automation] ${n} time-triggered rule run(s)`); })
      .catch((e) => console.error('[automation] sweep failed', e.message))
      .finally(() => { running = false; });
  };
  sweep();
  setInterval(sweep, SWEEP_INTERVAL_MS).unref();
}

export function registerAutomationRoutes(app, { requireUser, wrap }) {
  app.get('/api/projects/:id/automation-runs', requireUser, wrap(async (req, res) => {
    const { rows } = await pool.query(
      `SELECT r.id, r.ran_at, r.result, a.name, t.title FROM automation_runs r
       JOIN automations a ON a.id = r.rule_id
       JOIN tasks t ON t.id = r.task_id AND t.project_id = a.project_id
       WHERE a.project_id = $1 AND t.deleted_at IS NULL ORDER BY r.id DESC LIMIT 50`, [req.params.id]);
    res.json(rows);
  }));

  // Same project scope as GET /api/projects. Only send listing fields.
  app.get('/api/automation-summary', requireUser, wrap(async (_req, res) => {
    const { rows } = await pool.query(
      `SELECT a.id, a.project_id, a.name, a.trigger_kind, a.trigger_value, a.active,
              jsonb_array_length(a.actions) AS action_count
         FROM automations a JOIN projects p ON p.id = a.project_id
        WHERE p.archived_at IS NULL
        ORDER BY a.project_id, a.position, a.created_at`);
    res.json(rows);
  }));

  app.get('/api/projects/:id/automations', requireUser, wrap(async (req, res) => {
    const { rows } = await pool.query(
      `SELECT * FROM automations WHERE project_id = $1 ORDER BY position, created_at`,
      [req.params.id]
    );
    res.json(rows);
  }));

  app.post('/api/projects/:id/automations', requireUser, wrap(async (req, res) => {
    const trigger = AUTOMATION_TRIGGERS.includes(req.body?.trigger) ? req.body.trigger : 'status';
    const value = triggerValue(trigger, req.body?.value);
    const { rows: pos } = await pool.query(
      'SELECT coalesce(max(position), 0) + 1 AS n FROM automations WHERE project_id = $1',
      [req.params.id]
    );
    const { rows } = await pool.query(
      `INSERT INTO automations (id, project_id, name, trigger_kind, trigger_value, actions, condition, position, created_by, active)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [crypto.randomUUID(), req.params.id, String(req.body?.name || '').slice(0, 120),
       trigger, value, JSON.stringify(cleanActions(req.body?.actions)),
       JSON.stringify(cleanCondition(req.body?.condition)), pos[0].n, req.user.id, req.body?.active !== false]
    );
    res.json(rows[0]);
  }));

  app.patch('/api/automations/:id', requireUser, wrap(async (req, res) => {
    const b = req.body || {};
    const sets = [];
    const vals = [];
    const set = (sql, v) => { vals.push(v); sets.push(`${sql} = $${vals.length}`); };
    if (b.name !== undefined) set('name', String(b.name).slice(0, 120));
    if (b.trigger !== undefined && !AUTOMATION_TRIGGERS.includes(b.trigger)) {
      return res.status(400).json({ error: 'bad trigger' });
    }
    if (b.trigger !== undefined) set('trigger_kind', b.trigger);
    // The value is rewritten whenever either half moves, not only when a value
    // was sent. Changing a rule from "nothing has changed in 7 days" to "it is
    // overdue" used to leave trigger_value = '7' sitting on a due trigger: a
    // rule storing a number where it holds a word, which the editor's single
    // select cannot represent and so drew blank. triggerValue coerces whatever
    // is there into something the new trigger can actually use.
    if (b.trigger !== undefined || b.value !== undefined) {
      const now = await triggerNow(req.params.id);
      const kind = b.trigger !== undefined ? b.trigger : now.kind;
      const raw = b.value !== undefined ? b.value : now.value;
      set('trigger_value', triggerValue(kind, raw));
    }
    if (b.actions !== undefined) set('actions', JSON.stringify(cleanActions(b.actions)));
    if (b.condition !== undefined) set('condition', JSON.stringify(cleanCondition(b.condition)));
    if (b.active !== undefined) set('active', !!b.active);
    if (b.position !== undefined) set('position', Number(b.position) || 0);
    if (!sets.length) return res.json({ ok: true });
    vals.push(req.params.id);
    const { rows } = await pool.query(
      `UPDATE automations SET ${sets.join(', ')} WHERE id = $${vals.length} RETURNING *`, vals);
    if (!rows[0]) return res.status(404).json({ error: 'not found' });
    res.json(rows[0]);
  }));

  app.delete('/api/automations/:id', requireUser, wrap(async (req, res) => {
    await pool.query('DELETE FROM automations WHERE id = $1', [req.params.id]);
    res.json({ ok: true });
  }));

  // Run a rule on one task, now. The same actions a status change would have
  // fired — this is what makes a rule a quick action.
  app.post('/api/tasks/:id/automations/:aid/run', requireUser, wrap(async (req, res) => {
    const { rows: task } = await pool.query(
      'SELECT id, project_id FROM tasks WHERE id = $1 AND deleted_at IS NULL', [req.params.id]);
    if (!task[0]) return res.status(404).json({ error: 'not found' });
    const { rows: rule } = await pool.query(
      'SELECT * FROM automations WHERE id = $1 AND project_id = $2',
      [req.params.aid, task[0].project_id]);
    if (!rule[0]) return res.status(404).json({ error: 'no such action on this database' });
    if (!rule[0].active) return res.status(409).json({ error: 'This rule is paused.' });
    // Pressed by hand, but the condition still holds: "Send to review" should
    // decline a task already in review rather than pretend it did something.
    // Read the whole row — the matcher gates on fields the two-column lookup
    // above does not carry.
    const { rows: full } = await pool.query('SELECT * FROM tasks WHERE id = $1', [req.params.id]);
    if (!matchesCondition(full[0], rule[0].condition)) {
      return res.status(409).json({ error: 'This action does not apply to that task.' });
    }
    const applied = await runRule(task[0], rule[0], req.user.id);
    res.json({ ok: true, applied });
  }));
}
