import { readPublicRun } from './decision-run.js';
import { randomUUID } from 'node:crypto';
import * as Y from 'yjs';
import { withKey, usableTitle } from './task-key.js';
import { isPerson } from './approval.js';
import { pool } from './db.js';
import { inTransaction } from './space-move.js';
import { extractText } from './blocks.js';
import { suggestEdits } from './suggest-writer.js';
import { listSuggestions } from './inline-suggest.js';

const closed = new Set(['done', 'approved', 'discarded']);
const fail = (status, message) => {
  throw Object.assign(new Error(message), { decisionStatus: status });
};
const stale = () => fail(409, 'The decision or target changed. Refresh and review again.');
const field = (value, limit, optional = false) => {
  if (optional && value == null) return '';
  if (typeof value !== 'string' || value.length > limit || (!optional && !value.trim()) || value.includes('\0'))
    fail(400, 'Check required fields and length limits.');
  return value.trim();
};

// Match literal wording only. Avoid "14 days" inside "114 days" and allow
// punctuation at either end of a rule, including version strings.
function phrasePattern(phrase) {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const word = '[\\p{L}\\p{M}\\p{N}_]';
  const left = /^[\p{L}\p{M}\p{N}_]/u.test(phrase) ? '(?<!' + word + ')' : '';
  const right = /[\p{L}\p{M}\p{N}_]$/u.test(phrase) ? '(?!' + word + ')' : '';
  return left + escaped + right;
}

export function findPhrase(text, phrase) {
  return phrase ? new RegExp(phrasePattern(phrase), 'iu').exec(text) : null;
}

// Read left to right, longest wording first. Consume current wording as a
// whole so a replacement containing an earlier phrase cannot match itself.
function matcher(row) {
  const phrases = new Set([row.active.previous, row.active.current]);
  for (const rev of row.history ?? []) {
    phrases.add(rev.current);
    phrases.add(rev.previous);
  }
  const all = [...phrases].sort((a, b) => b.length - a.length).map(phrasePattern);
  const pattern = new RegExp(all.join('|'), 'giu');
  const current = new RegExp('^' + phrasePattern(row.active.current) + '$', 'iu');
  return (text) => {
    pattern.lastIndex = 0;
    let hit;
    while ((hit = pattern.exec(text))) if (!current.test(hit[0])) return hit;
    return null;
  };
}

export function exceptionFor(row, task, now = Date.now()) {
  const item = row.exceptions[task.id];
  return item?.title === task.title && item.expires > now ? item.reason : null;
}

const excerptAt = (text, hit) => text.slice(Math.max(0, hit.index - 70), hit.index + hit[0].length + 70);
export function impactsFor(row, tasks, pages) {
  const { current } = row.active;
  const match = matcher(row);
  const impacts = [];
  for (const task of tasks) {
    if (closed.has(task.status) || (row.task_id && row.task_id !== task.id)) continue;
    const hit = match(task.title);
    if (!hit) continue;
    const proposed = task.title.slice(0, hit.index) + current + task.title.slice(hit.index + hit[0].length);
    impacts.push({
      kind: 'task',
      id: task.id,
      title: task.title,
      excerpt: task.title,
      proposed: proposed.length <= 200 ? proposed : null,
      exception: exceptionFor(row, task),
    });
  }
  for (const p of pages) {
    if (row.task_id && row.task_id !== p.task_id) continue;
    const hit = match(p.body);
    if (hit)
      impacts.push({
        kind: 'page',
        id: p.id,
        title: p.title,
        excerpt: excerptAt(p.body, hit),
        proposed: null,
        exception: null,
        canSuggest: p.editable && p.body.indexOf(hit[0]) === hit.index && !p.body.includes(hit[0], hit.index + 1),
      });
  }
  return impacts;
}

// Decisions are explicitly team-shared like project tasks. No private page
// excerpts, exception reasons or source metadata cross the runner boundary.
export async function agentDecisions(db, taskId) {
  if (!taskId) return [];
  const { rows } = await db.query(
    `
    SELECT d.id,d.revision,d.active,d.exceptions,t.id AS tid,t.title
    FROM tasks t JOIN projects p ON p.id=t.project_id
    JOIN project_decisions d ON d.project_id=p.id
    WHERE t.id=$1 AND t.deleted_at IS NULL AND p.archived_at IS NULL
      AND d.retired_at IS NULL AND (d.task_id IS NULL OR d.task_id=t.id)
    ORDER BY d.id`,
    [taskId],
  );
  return rows
    .filter((r) => !exceptionFor(r, { id: r.tid, title: r.title }))
    .map(({ id, revision, active }) => ({ id, revision, current: active.current, rationale: active.rationale }));
}

const activeRows = async (db, project) =>
  (
    await db.query(
      'SELECT * FROM project_decisions WHERE project_id=$1 AND retired_at IS NULL ORDER BY changed_at DESC',
      [project],
    )
  ).rows;

const humanAdmin = (req) => req.user.role === 'admin' && isPerson(req);
async function review(project, user, canEdit, admin) {
  const rules = await activeRows(pool, project.id);
  const { rows: tasks } = await pool.query(
    `SELECT id,title,status FROM tasks WHERE project_id=$1
    AND deleted_at IS NULL AND status NOT IN ('done','discarded','approved') ORDER BY id LIMIT 501`,
    [project.id],
  );
  const { rows: pages } = rules.length
    ? await pool.query(
        `
    WITH linked AS (
      SELECT doc_id,id AS task_id FROM tasks WHERE project_id=$1 AND deleted_at IS NULL
        AND status NOT IN ('done','discarded','approved')
      UNION ALL SELECT $2::text,NULL::text
    )
    SELECT d.id,d.title,l.task_id,coalesce(a.role,d.team_role) AS role,
      left(coalesce(d.search_text,''),20000) AS body, length(d.search_text)>20000 AS truncated
    FROM linked l JOIN docs d ON d.id=l.doc_id
    LEFT JOIN doc_access a ON a.doc_id=d.id AND a.user_id=$3
    WHERE d.deleted_at IS NULL AND (a.user_id IS NOT NULL OR d.visibility='team')
    ORDER BY d.id LIMIT 101`,
        [project.id, project.doc_id, user.id],
      )
    : { rows: [] };
  const partial = tasks.length > 500 || pages.length > 100 || pages.some((p) => p.truncated);
  tasks.splice(500);
  pages.splice(100);
  for (const p of pages) p.editable = canEdit(p.role);
  const decisions = rules.map((r) => ({
    ...r.active,
    canManage: r.owner_id === user.id || admin,
    history: r.history,
    evidence: r.evidence,
    checks: r.checks.flatMap((c) => {
      if (!c.pageId) return [{ ...c, passed: !!findPhrase(r.active.current, c.expected) }];
      if (c.owner !== user.id) return [];
      const page = pages.find((p) => p.id === c.pageId && (!r.task_id || p.task_id === r.task_id));
      const passed = !!page && !!findPhrase(page.body, c.expected);
      return [
        {
          question: c.question,
          expected: c.expected,
          pageId: c.pageId,
          passed,
          unavailable: !page || (!passed && page.truncated),
        },
      ];
    }),
    impacts: impactsFor(r, tasks, pages),
  }));
  return {
    decisions,
    tasks,
    partial,
    pagesChecked: pages.length,
    pages: pages.map(({ id, title, task_id }) => ({ id, title, taskId: task_id })),
  };
}

async function suggest(db, row, b, user, { grantOn, canEdit, getHocuspocus }) {
  const docId = field(b.targetId, 100);
  const { rowCount } = await db.query(
    `SELECT 1 FROM projects p JOIN docs d ON d.id=$2
    WHERE p.id=$1 AND d.deleted_at IS NULL AND ((p.doc_id=d.id AND $3::text IS NULL)
      OR EXISTS (SELECT 1 FROM tasks t WHERE t.doc_id=d.id AND t.project_id=p.id AND t.deleted_at IS NULL
      AND t.status NOT IN ('done','approved','discarded') AND ($3::text IS NULL OR t.id=$3)))`,
    [row.project_id, docId, row.task_id],
  );
  if (!rowCount || !canEdit(await grantOn(docId, user.id, db)))
    fail(403, 'You need edit access to this linked page.');
  const conn = await getHocuspocus().openDirectConnection(docId, { docId, user });
  let added = false;
  try {
    await conn.transact((doc) => {
      const { text } = extractText(Y.encodeStateAsUpdate(doc));
      const hit = matcher(row)(text);
      if (
        !hit ||
        excerptAt(text, hit) !== b.excerpt ||
        text.indexOf(hit[0]) !== hit.index ||
        text.includes(hit[0], hit.index + 1) ||
        listSuggestions(doc).length
      )
        return;
      const out = suggestEdits({ doc, edits: [{ find: hit[0], replace: row.active.current }], by: user.id });
      added = !!out.fresh.length;
    });
  } finally {
    await conn.disconnect();
  }
  if (!added) fail(409, 'Review this page manually. Its wording changed, is ambiguous or has pending edits.');
}

async function change(db, project, b, user, options) {
  const author = user.name || user.username || 'Member';
  const createdAt = new Date().toISOString();
  const id = b.id == null && b.action === 'approve' ? randomUUID() : field(b.id, 100);
  const {
    rows: [row],
  } = await db.query(
    `SELECT * FROM project_decisions WHERE project_id=$1 AND id=$2
    AND retired_at IS NULL FOR UPDATE`,
    [project.id, id],
  );
  if (b.id != null && (!row || row.revision !== b.revision)) stale();
  if (row && ['approve', 'retire'].includes(b.action) && row.owner_id !== user.id && !options.admin)
    fail(403, 'Only the decision owner or an administrator can revise or retire this rule.');
  if (b.action === 'approve') {
    const taskId = b.taskId ? field(b.taskId, 100) : null;
    if (
      taskId &&
      !(
        await db.query(
          `SELECT 1 FROM tasks WHERE project_id=$1 AND id=$2 AND deleted_at IS NULL
      AND status NOT IN ('approved','discarded','done') FOR SHARE`,
          [project.id, taskId],
        )
      ).rowCount
    )
      stale();
    const previous = field(b.previous, 500),
      current = field(b.current, 500);
    if (previous.toLowerCase() === current.toLowerCase()) fail(400, 'Enter different wording.');
    const active = {
      id,
      revision: (row?.revision || 0) + 1,
      previous,
      current,
      taskId,
      author,
      createdAt,
      rationale: field(b.rationale, 1000),
      source: field(b.source, 300, true),
    };
    const rules = await activeRows(db, project.id);
    if (
      rules.some(
        (r) => r.id !== id && r.task_id === taskId && r.active.previous.toLowerCase() === previous.toLowerCase(),
      )
    )
      fail(409, 'Revise the existing decision for that wording.');
    if (row) {
      if (row.active.current !== previous) stale();
      if (row.revision >= 50) fail(400, 'Retire this decision before starting another 50 revisions.');
      await db.query(
        `UPDATE project_decisions SET revision=revision+1,history=jsonb_build_array(active)||history,
        task_id=$2,active=$3,exceptions='{}',changed_at=now() WHERE id=$1`,
        [id, taskId, active],
      );
    } else {
      if (rules.length >= 50) fail(400, 'Retire an older decision before adding more than 50 active rules.');
      await db.query(
        `INSERT INTO project_decisions(id,project_id,owner_id,revision,task_id,active)
        VALUES ($1,$2,$3,1,$4,$5)`,
        [id, project.id, user.id, taskId, active],
      );
    }
    return { ok: true, id, revision: active.revision };
  }
  if (!row) stale();
  if (b.action === 'retire') {
    await db.query('UPDATE project_decisions SET retired_at=now() WHERE id=$1', [id]);
  } else if (b.action === 'check') {
    const check = { question: field(b.question, 300), expected: field(b.expected, 300) };
    if (b.pageId) {
      check.pageId = field(b.pageId, 100);
      check.owner = user.id;
      if (!(await options.grantOn(check.pageId, user.id, db))) fail(403, 'Page unavailable.');
      const linked = await db.query(
        `SELECT 1 FROM tasks WHERE project_id=$1 AND doc_id=$2 AND deleted_at IS NULL
        AND ($3::text IS NULL OR id=$3)`,
        [project.id, check.pageId, row.task_id],
      );
      if (!linked.rowCount && (row.task_id || project.doc_id !== check.pageId)) fail(400, 'Select a linked page.');
    }
    if (row.checks.length >= 50) fail(400, 'This decision already has 50 checks.');
    if (
      !row.checks.some(
        (c) =>
          c.owner === check.owner &&
          c.pageId === check.pageId &&
          c.question === check.question &&
          c.expected === check.expected,
      )
    )
      await db.query('UPDATE project_decisions SET checks=checks||jsonb_build_array($2::jsonb) WHERE id=$1', [
        id,
        check,
      ]);
  } else if (b.action === 'evidence' || b.action === 'github') {
    if (row.evidence.length >= 100) fail(400, 'This decision already has 100 results.');
    if (!['pass', 'fail'].includes(b.result)) fail(400, 'Select a test result.');
    const details =
      b.action === 'github'
        ? b
        : { label: field(b.label, 300), result: b.result, reference: field(b.reference, 300) };
    const item = { ...details, revision: row.revision, author, createdAt };
    await db.query('UPDATE project_decisions SET evidence=jsonb_build_array($2::jsonb)||evidence WHERE id=$1', [
      id,
      item,
    ]);
  } else if (b.action === 'suggest') {
    await suggest(db, row, b, user, options);
  } else if (['repair', 'except', 'restore'].includes(b.action)) {
    const target = field(b.targetId, 100);
    const {
      rows: [t],
    } = await db.query(
      'SELECT id,title,status,doc_id,num FROM tasks WHERE id=$1 AND project_id=$2 AND deleted_at IS NULL FOR UPDATE',
      [target, project.id],
    );
    if (!t || closed.has(t.status) || (row.task_id && row.task_id !== target)) stale();
    if (b.action !== 'restore' && (t.title !== b.title || !matcher(row)(t.title))) stale();
    if (b.action === 'repair') {
      if (exceptionFor(row, t)) stale();
      const title = withKey(project.key, t.num, field(b.replacement, 200));
      if (!usableTitle(title)) fail(400, 'A task needs a title.');
      if (title === t.title) fail(400, 'Enter a changed title.');
      if (t.doc_id && !options.canEdit(await options.grantOn(t.doc_id, user.id, db)))
        fail(403, 'You need edit access to this task page.');
      await db.query("UPDATE tasks SET title=$2,updated_at=now(),updated_by=$3,updated_via='human' WHERE id=$1", [
        target,
        title,
        user.id,
      ]);
      if (t.doc_id)
        await db.query(
          "UPDATE docs SET title=$2,updated_at=now(),updated_by=$3,updated_via='human' WHERE id=$1 AND deleted_at IS NULL",
          [t.doc_id, title, user.id],
        );
    }
    const exceptions = row.exceptions;
    if (b.action === 'except')
      exceptions[target] = {
        reason: field(b.reason, 300),
        author,
        title: t.title,
        expires: Date.now() + 30 * 86400000,
      };
    else delete exceptions[target];
    await db.query('UPDATE project_decisions SET exceptions=$2 WHERE id=$1', [id, exceptions]);
    if (b.action === 'repair') return { ok: true, title: withKey(project.key, t.num, b.replacement.trim()) };
  } else fail(400, 'Unknown decision action.');
  return { ok: true };
}

export function registerDecisionRoutes(app, options) {
  const { requireUser, needsPerson, wrap } = options;
  const path = '/api/projects/:id/decisions';
  const projectFor = async (db, id, lock = false) => {
    const {
      rows: [p],
    } = await db.query(
      "SELECT id,doc_id,key FROM projects WHERE id=$1 AND archived_at IS NULL AND mode <> 'data'" +
        (lock ? ' FOR UPDATE' : ''),
      [id],
    );
    if (!p) fail(404, 'Project unavailable.');
    return p;
  };
  const route = (fn) =>
    wrap(async (req, res) => {
      res.set('Cache-Control', 'private, no-store');
      try {
        res.json(await fn(req));
      } catch (err) {
        if (!err.decisionStatus) throw err;
        res.status(err.decisionStatus).json({ error: err.message });
      }
    });
  app.get(
    path,
    requireUser,
    needsPerson,
    route(async (req) =>
      review(await projectFor(pool, req.params.id), req.user, options.canEdit, humanAdmin(req)),
    ),
  );
  app.post(
    path,
    requireUser,
    needsPerson,
    route(async (req) => {
      if (req.token) fail(403, 'Use a signed-in browser session to review project decisions.');
      let body = req.body ?? {};
      if (body.action === 'github') {
        await projectFor(pool, req.params.id);
        const url = field(body.reference, 300);
        try {
          const run = await readPublicRun(url);
          body = { action: 'github', id: body.id, revision: body.revision, ...run };
        } catch (e) {
          fail(400, e.message);
        }
      }
      if (body.action === 'plan') {
        const plan = field(body.plan, 20000);
        const project = await projectFor(pool, req.params.id);
        const rules = await activeRows(pool, project.id);
        return {
          matches: rules.flatMap((r) => {
            const hit = matcher(r)(plan);
            return hit ? [{ id: r.id, current: r.active.current, previous: hit[0], taskId: r.task_id }] : [];
          }),
        };
      }
      return inTransaction(async (db) =>
        change(db, await projectFor(db, req.params.id, true), body, req.user, {
          ...options,
          admin: humanAdmin(req),
        }),
      );
    }),
  );
}
