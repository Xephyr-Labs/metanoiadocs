// The run queue an external coding agent polls.
//
// The MCP server is the pull half of letting machines in: an agent asks, the
// workspace answers. This is the push half. Assign a task to an agent account,
// or @-mention one in a comment, and the work becomes a row here; a runner on
// somebody's own machine claims it, gives it to Claude Code (or Codex, or a
// command of their own), and posts back what happened.
//
// Nothing here reaches out to the agent, which is the point: an agent living
// behind a laptop firewall works exactly as well as one on a server, and this
// instance never holds a key to anyone's machine.
import crypto from 'node:crypto';
import { pool } from './db.js';
import { isPerson, rankOf, ROLE_RANK } from './approval.js';
import { ensureTaskPage } from './task-writes.js';
import { agentDecisions } from './decisions.js';
import { inTransaction } from './space-move.js';
import { verifyState } from './verify.js';
import { emit } from './webhooks.js';

export const RUN_TRIGGERS = ['assign', 'mention', 'manual'];
/** A claimed run nobody has reported on for this long is handed to the next
 *  poller. The runner's machine gets closed, loses the network, or is simply
 *  killed mid-task; without this the work is stuck forever behind a process
 *  that no longer exists. */
const STALE_MIN = Number(process.env.AGENT_RUN_STALE_MIN || 30);

/**
 * Queue a run, unless this agent already has an open one for this task.
 *
 * Returns the row, or null when the ask was a duplicate. The dedupe is the
 * partial unique index, not a SELECT first: two board drags landing together
 * would both pass a check and both insert.
 *
 * A mention is never a duplicate: it says something new. One that lands while
 * the task's run is still queued is added to that run's prompt.
 * Later requests wait behind the active claim. Keep their own page and
 * requester so a follow-up never inherits access from an earlier mention.
 */
export async function enqueueRun({ agentId, taskId = null, docId = null, commentId = null, triggerKind = 'manual', prompt = '', requestedBy = null }) {
  if (!agentId) return null;
  const { rows } = await pool.query(
    `WITH queued AS (INSERT INTO agent_runs (id, agent_id, task_id, doc_id, trigger_kind, prompt, requested_by, comment_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     ON CONFLICT (agent_id, task_id) WHERE status IN ('queued', 'running') DO UPDATE
       SET prompt = left(agent_runs.prompt || E'\n\n' || EXCLUDED.prompt, 8000),
           comment_id = EXCLUDED.comment_id, requested_by = EXCLUDED.requested_by, trigger_kind = 'mention'
       WHERE agent_runs.status = 'queued' AND EXCLUDED.trigger_kind = 'mention'
         AND agent_runs.doc_id IS NOT DISTINCT FROM EXCLUDED.doc_id
         AND length(agent_runs.prompt)+length(EXCLUDED.prompt)+2 <= 8000
     RETURNING *), followup AS (
       INSERT INTO agent_runs (id,agent_id,task_id,doc_id,trigger_kind,prompt,requested_by,comment_id,status)
       SELECT $1,$2,$3,$4,$5,$6,$7,$8,'waiting'
       WHERE $5='mention' AND NOT EXISTS (SELECT 1 FROM queued)
       RETURNING *
     ) SELECT * FROM queued UNION ALL SELECT * FROM followup`,
    [crypto.randomUUID(), agentId, taskId, docId,
     RUN_TRIGGERS.includes(triggerKind) ? triggerKind : 'manual',
     String(prompt || '').slice(0, 8000), requestedBy, commentId]
  );
  return rows[0] ?? null;
}

/**
 * Queue a run for whichever of `userIds` are agent accounts, and ignore the
 * rest — assignees.js tells those ones as people, in the same breath.
 *
 * Every way of becoming an assignee routes through its one caller, so an agent
 * can never be given work down one path and merely emailed about it down
 * another. That is the bug this pair exists to make impossible.
 */
export async function enqueueForAssignees({ task, userIds, requestedBy }) {
  const ids = [...new Set(userIds ?? [])].filter(Boolean);
  if (!task || !ids.length) return;
  const { rows } = await pool.query(
    `SELECT id FROM users WHERE id = ANY($1) AND kind = 'agent'`, [ids]);
  for (const { id: agentId } of rows) {
    await enqueueRun({
      agentId,
      taskId: task.id,
      docId: task.doc_id ?? null,
      triggerKind: 'assign',
      prompt: task.title || '',
      requestedBy,
    }).catch((e) => console.error('[agent] enqueue assign:', e.message));
  }
}

/** Everything the runner needs to do the work, read fresh at claim time — the
 *  task may have been renamed, moved or written on since it was queued. */
async function runContext(db, run, grantOn) {
  const out = {
    id: run.id,
    claimId: crypto.randomUUID(),
    heartbeatMs: Math.max(100, Math.min(60_000, Math.floor(STALE_MIN * 20_000))),
    decisions: [],
    trigger: run.trigger_kind,
    prompt: run.prompt,
    createdAt: run.created_at,
    task: null,
    page: null,
    comment: null,
    requestedBy: null,
  };
  if (run.task_id) {
    const { rows } = await db.query(
      `SELECT t.id, t.title, t.status, t.kind, t.priority, t.points, t.due_at, t.start_at,
              t.project_id, t.doc_id, p.name AS project_name
         FROM tasks t JOIN projects p ON p.id = t.project_id
        WHERE t.id = $1 AND t.deleted_at IS NULL AND p.archived_at IS NULL
        FOR SHARE OF t, p`,
      [run.task_id]
    );
    if (!rows[0]) return null;
    out.task = rows[0];
    out.decisions = await agentDecisions(db, run.task_id);
  }
  const docId = out.task ? out.task.doc_id : run.doc_id;
  let visibility = null;
  if (docId && await grantOn(docId, run.agent_id, db)) {
    const { rows } = await db.query(
      `SELECT id, title, visibility, coalesce(search_text, '') AS text,
              verified_by, verified_at, verify_every, verify_stale_at
         FROM docs WHERE id = $1 AND deleted_at IS NULL`,
      [docId]
    );
    const page = rows[0];
    visibility = page?.visibility ?? null;
    if (page) out.page = { id: page.id, title: page.title, text: page.text, verification: verifyState(page) };
  }
  // Queued mentions can contain verbatim page comments, including ones
  // appended to an assignment. Never forward them after access is revoked.
  if (!out.task && !out.page) return null;
  if (run.trigger_kind === 'mention' && !run.comment_id && !run.doc_id) return null;
  if ((run.comment_id || run.trigger_kind === 'mention') && run.doc_id && run.doc_id !== out.page?.id) return null;
  if (out.task && !out.page) out.task.doc_id = null;
  if (run.comment_id) {
    // Threads are one level deep, so an answer goes under the thread's root.
    const { rows } = await db.query(
      `SELECT id, coalesce(parent_id, id) AS thread_id, doc_id, task_id
         FROM comments WHERE id = $1`,
      [run.comment_id]
    );
    out.comment = rows[0] ?? null;
    if (!out.comment || (out.comment.doc_id && out.comment.doc_id !== out.page?.id)) return null;
  }
  if (run.requested_by) {
    const { rows } = await db.query(
      'SELECT id, name, username, email FROM users WHERE id = $1', [run.requested_by]);
    out.requestedBy = rows[0] ?? null;
  }
  return { context: out, docId, visibility };
}

// Save only shared rules and page verification, never a second copy of page text.
async function claimRun(agentId, grantOn) {
  return inTransaction(async db => {
    const { rows: [run] } = await db.query(
      `SELECT * FROM agent_runs r WHERE r.agent_id = $1 AND (r.status = 'queued' OR
         (r.status='waiting' AND NOT EXISTS (
           SELECT 1 FROM agent_runs earlier WHERE earlier.agent_id=r.agent_id AND earlier.task_id=r.task_id
             AND (earlier.status IN ('queued','running') OR
               (earlier.status='waiting' AND (earlier.created_at,earlier.id)<(r.created_at,r.id)))
         )))
       ORDER BY created_at,id LIMIT 1 FOR UPDATE OF r SKIP LOCKED`, [agentId]);
    const info = run && await runContext(db, run, grantOn);
    const context = info?.context;
    if (context) {
      const delivery = {
        claimId: context.claimId,
        docId: info.docId,
        visibility: info.visibility,
        projectId: context.task?.project_id ?? null,
        decisions: context.decisions,
        page: context.page ? { id: context.page.id, verification: context.page.verification } : null,
      };
      await db.query(
        `UPDATE agent_runs SET status = 'running', started_at = now(), heartbeat_at = now(),
          attempts = attempts + 1, delivery = $2 WHERE id = $1`,
        [run.id, delivery]);
    } else if (run) {
      await db.query("UPDATE agent_runs SET status = 'cancelled', finished_at = now() WHERE id = $1", [run.id]);
    }
    return context;
  });
}

async function currentScope(taskId) {
  if (!taskId) return { projectId: null, decisions: [] };
  const { rows } = await pool.query(
    `SELECT t.project_id FROM tasks t JOIN projects p ON p.id = t.project_id
      WHERE t.id = $1 AND t.deleted_at IS NULL AND p.archived_at IS NULL`, [taskId]);
  return { projectId: rows[0]?.project_id ?? null, decisions: await agentDecisions(pool, taskId) };
}

export function obsoleteDelivery(delivery, current) {
  if (!delivery) return null;
  const revisions = new Map(current.decisions.map(d => [d.id, d.revision]));
  return delivery.projectId !== current.projectId || delivery.decisions.length !== revisions.size ||
    delivery.decisions.some(d => revisions.get(d.id) !== d.revision);
}

/**
 * Write the agent's answer where the person who asked will look for it: a
 * comment on the task's page, made if the task had no page yet.
 *
 * The comment notifier lives in the request path for human comments and is not
 * reachable from here, so the one notification that matters — the requester's —
 * is written directly. An agent posting into a thread nobody asked for would be
 * noise; only the person who triggered the run hears about it.
 */
async function postResult(run, text, createDocRow, grantOn) {
  const delivery = run.delivery;
  // Without a recorded destination we cannot tell whether the page was moved.
  if (!delivery || (delivery.docId && !delivery.page)) return null;
  let docId = delivery.page?.id;
  if (!docId && run.task_id) {
    // A page another user linked since claim is not the intended destination.
    // Only accept a new page created by this invocation.
    let created;
    docId = await ensureTaskPage(run.task_id, run.agent_id, async options => {
      created = await createDocRow(options);
      return created;
    });
    if (created?.id !== docId) return null;
  }
  if (!docId) return null;
  return inTransaction(async db => {
    // Lock the destination and task link until both writes have completed.
    // A private page made team-visible may now have a different audience.
    if (run.task_id) {
      const { rowCount } = await db.query(
        `SELECT 1 FROM tasks t JOIN projects p ON p.id = t.project_id
          WHERE t.id = $1 AND t.project_id = $2 AND t.doc_id = $3
          AND t.deleted_at IS NULL AND p.archived_at IS NULL FOR SHARE OF t, p`,
        [run.task_id, delivery.projectId, docId]);
      if (!rowCount) return null;
    }
    const { rows: [page] } = await db.query(
      'SELECT visibility FROM docs WHERE id = $1 AND deleted_at IS NULL FOR SHARE', [docId]);
    if (!page || (delivery.page && delivery.visibility !== page.visibility)) return null;
    if (page.visibility !== 'team') {
      // Revoking either explicit grant must serialize with comment delivery.
      await db.query('SELECT 1 FROM doc_access WHERE doc_id = $1 AND user_id = ANY($2) FOR SHARE',
        [docId, [run.agent_id, run.requested_by]]);
    }
    if (rankOf(await grantOn(docId, run.agent_id, db)) < ROLE_RANK.commenter) return null;
    const commentId = crypto.randomUUID();
    const { rows: agent } = await db.query('SELECT name, email FROM users WHERE id = $1', [run.agent_id]);
    const agentName = agent[0]?.name || agent[0]?.email || 'Agent';
    await db.query(
      `INSERT INTO comments (id, doc_id, body, author_id, author_name)
       VALUES ($1, $2, $3, $4, $5)`,
      [commentId, docId, String(text).slice(0, 4000), run.agent_id, agentName]
    );
    if (run.requested_by && run.requested_by !== run.agent_id && await grantOn(docId, run.requested_by, db)) {
      await db.query(
        `INSERT INTO notifications (id, user_id, actor_id, actor_name, doc_id, task_id, comment_id, kind, body)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'comment',$8)`,
        [crypto.randomUUID(), run.requested_by, run.agent_id, agentName,
         docId, run.task_id, commentId, String(text).slice(0, 280)]
      );
    }
    return { docId, commentId };
  });
}

const publicRun = (r, visible = false) => ({
  id: r.id,
  agent_id: r.agent_id,
  agent_name: r.agent_name ?? null,
  task_id: r.task_id,
  doc_id: visible ? r.doc_id : null,
  trigger: r.trigger_kind,
  status: r.status === 'waiting' ? 'queued' : r.status,
  prompt: visible && (r.trigger_kind !== 'mention' || r.comment_id || r.doc_id) ? r.prompt : '',
  result: visible ? r.result : '',
  error: visible ? r.error : null,
  requested_by: r.requested_by,
  created_at: r.created_at,
  started_at: r.started_at,
  finished_at: r.finished_at,
});

const MAY_CANCEL = '(requested_by = $2 OR agent_id = $2 OR $3::boolean)';
const RUN_SELECT = `
  SELECT r.*, u.name AS agent_name, ${MAY_CANCEL} AS may_cancel, d.visibility AS current_visibility
    FROM agent_runs r LEFT JOIN users u ON u.id = r.agent_id
    LEFT JOIN docs d ON d.id = (r.delivery->'page'->>'id') AND d.deleted_at IS NULL`;

export function registerAgentRoutes(app, { requireUser, wrap, createDocRow, grantOn }) {
  /** Only an agent account may work the queue. A person's token reaching this
   *  is almost always a runner configured with the wrong token, so it says so
   *  rather than returning an empty queue forever. */
  const requireAgent = (req, res, next) => {
    if (req.user?.kind !== 'agent') {
      return res.status(403).json({ error: 'This token belongs to a person. Runs are claimed by an agent account — an admin marks one in Settings → Members.' });
    }
    next();
  };

  // The accounts a run can be given to. Every member sees them: assigning work
  // to an agent is assigning work, not administration.
  app.get('/api/agents', requireUser, wrap(async (_req, res) => {
    const { rows } = await pool.query(
      `SELECT id, name, username, email FROM users WHERE kind = 'agent' ORDER BY name`);
    res.json(rows);
  }));

  // ── the runner's two routes ─────────────────────────────────────────────

  // Claim the next queued run, or 204 when there is nothing to do. SKIP LOCKED
  // means several runners on the same agent account never hand each other the
  // same task — they each take a different row instead of queueing on a lock.
  app.get('/api/agent/runs/next', requireUser, requireAgent, wrap(async (req, res) => {
    await pool.query(
      `UPDATE agent_runs SET status = 'queued', started_at = NULL
        WHERE agent_id = $1 AND status = 'running'
          AND coalesce(heartbeat_at, started_at) < now() - ($2 || ' minutes')::interval`,
      [req.user.id, String(STALE_MIN)]
    );
    const context = await claimRun(req.user.id, grantOn).catch(error=>{
      // An assignment arrived as a waiting mention was becoming runnable.
      // The unique index kept the mention waiting until the next poll.
      if (error.code==='23505' && error.constraint==='agent_runs_one_open_idx') return null;
      throw error;
    });
    if (!context) return res.status(204).end();
    res.json(context);
  }));

  // Only the current claim can extend its lease. Renewing never changes
  // started_at, which remains the time of the recorded delivery.
  app.post('/api/agent/runs/:id/heartbeat', requireUser, requireAgent, wrap(async (req, res) => {
    const { rowCount } = await pool.query(
      `UPDATE agent_runs SET heartbeat_at = now()
        WHERE id = $1 AND agent_id = $2 AND status = 'running' AND delivery->>'claimId' = $3`,
      [req.params.id, req.user.id, req.body?.claimId ?? null]);
    if (!rowCount) return res.status(404).json({ error: 'no current claim' });
    res.status(204).end();
  }));

  // Report what happened. Idempotent in the way that matters: a run already
  // finished is not reopened by a late second call from a runner that retried.
  app.post('/api/agent/runs/:id/result', requireUser, requireAgent, wrap(async (req, res) => {
    const ok = req.body?.ok !== false;
    const result = String(req.body?.result || '').slice(0, 20000);
    const error = req.body?.error ? String(req.body.error).slice(0, 2000) : null;
    const { rows } = await pool.query(
      `UPDATE agent_runs
          SET status = $3, result = $4, error = $5, finished_at = now()
        WHERE id = $1 AND agent_id = $2 AND status = 'running'
          AND (($6::text IS NULL AND attempts = 1) OR delivery->>'claimId' = $6)
        RETURNING *`,
      [req.params.id, req.user.id, ok ? 'done' : 'failed', result, error, req.body?.claimId ?? null]
    );
    if (!rows[0]) return res.status(404).json({ error: 'no run of yours is running under that id' });

    // Say something even on a failure: a run that fails silently is the same
    // experience as one that was never picked up.
    const stale = obsoleteDelivery(rows[0].delivery, await currentScope(rows[0].task_id));
    const warning = stale ? '**Review required.** Project decisions changed after this run started.\n\n' : '';
    const text = ok ? (result || '_Done — nothing to report._') : `**Run failed.**\n\n${error || 'No detail given.'}`;
    let posted = null;
    if (req.body?.comment !== false) {
      posted = await postResult(rows[0], warning + text, createDocRow, grantOn)
        .catch((e) => { console.error('[agent] post result:', e.message); return null; });
    }
    // Webhook destinations have no individual grant to private pages.
    const pageId = rows[0].delivery?.page?.id ?? rows[0].doc_id;
    const shared = !pageId || (rows[0].delivery?.visibility === 'team' && (await pool.query(
      "SELECT 1 FROM docs WHERE id = $1 AND visibility = 'team' AND deleted_at IS NULL", [pageId])).rowCount > 0);
    emit('run.finished', { ...publicRun(rows[0], shared), stale, comment_id: posted?.commentId ?? null });
    res.json({ ok: true, stale, docId: posted?.docId ?? null });
  }));

  // ── the workspace's side ────────────────────────────────────────────────

  app.get('/api/tasks/:id/runs', requireUser, wrap(async (req, res) => {
    const { rows } = await pool.query(
      `${RUN_SELECT} WHERE r.task_id = $1 ORDER BY r.created_at DESC LIMIT 20`,
      [req.params.id, req.user.id, req.user.role === 'admin' && isPerson(req)]
    );
    const scope = await currentScope(req.params.id);
    const grants = new Map();
    const visible = (id) => {
      if (!grants.has(id)) grants.set(id, grantOn(id, req.user.id));
      return grants.get(id);
    };
    res.json(await Promise.all(rows.map(async run => {
      const page = run.delivery?.page;
      const canRead = (!run.doc_id || await visible(run.doc_id)) &&
        (!page || (run.current_visibility === run.delivery.visibility && await visible(page.id)));
      return {
        ...publicRun(run, canRead),
        canCancel: Boolean(run.may_cancel && ['running', 'queued', 'waiting'].includes(run.status)),
        stale: obsoleteDelivery(run.delivery, scope),
        delivery: run.delivery ? {
          decisions: run.delivery.decisions,
          page: canRead ? page : null,
        } : null,
      };
    })));
  }));

  // Hand a task to an agent by hand, without assigning it — "have a look at
  // this" is a different act from "this is yours".
  app.post('/api/tasks/:id/runs', requireUser, wrap(async (req, res) => {
    const agentId = String(req.body?.agentId || '');
    const { rows: agent } = await pool.query(
      `SELECT id FROM users WHERE id = $1 AND kind = 'agent'`, [agentId]);
    if (!agent[0]) return res.status(400).json({ error: 'Pick an agent account.' });
    const { rows: task } = await pool.query(
      'SELECT id, title, doc_id FROM tasks WHERE id = $1 AND deleted_at IS NULL', [req.params.id]);
    if (!task[0]) return res.status(404).json({ error: 'not found' });
    const run = await enqueueRun({
      agentId,
      taskId: task[0].id,
      docId: task[0].doc_id,
      triggerKind: 'manual',
      prompt: String(req.body?.prompt || task[0].title || ''),
      requestedBy: req.user.id,
    });
    if (!run) return res.status(409).json({ error: 'That agent is already working on this task.' });
    res.json(publicRun(run, !run.doc_id || await grantOn(run.doc_id, req.user.id)));
  }));

  // The runner learns of cancellation at its next heartbeat. A late
  // result cannot reopen the run, even if an old runner kept working.
  app.post('/api/agent/runs/:id/cancel', requireUser, wrap(async (req, res) => {
    const { rows } = await pool.query(
      `UPDATE agent_runs SET status = 'cancelled', finished_at = now()
        WHERE id = $1 AND status IN ('queued', 'running', 'waiting') AND ${MAY_CANCEL} RETURNING *`,
      [req.params.id, req.user.id, req.user.role === 'admin' && isPerson(req)]
    );
    if (!rows[0]) return res.status(404).json({ error: 'not found' });
    res.json(publicRun(rows[0]));
  }));
}
