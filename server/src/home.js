// The dashboard payload. One endpoint, one round trip — the home screen needs
// five unrelated lists and five sequential fetches would show five spinners.
import { pool } from './db.js';
import { dayIn, zoneOf } from './timezone.js';
import { needsQueries, needsDays } from './needs.js';
import { verifyState } from './verify.js';

// Docs the caller may see: team-visible, or explicitly granted.
export const VISIBLE = `(a.user_id IS NOT NULL OR d.visibility = 'team')`;
// Home favours the caller's joined spaces (My tasks and the my_* stats don't:
// work assigned to me shows wherever it lives). Every row has a space_id.
export const JOINED = (col) => `${col} IN (SELECT space_id FROM space_members WHERE user_id = $1)`;
// With a space (the switcher's), Home is that space alone; without one, every
// space you joined. $n is the query's space parameter.
export const IN_SPACE = (col, n, space) => (space ? `${col} = $${n}` : JOINED(col));
// Your own tasks also count from a space you have not joined: you cannot
// switch there, and a task given to you must never drop out of sight.
export const MY_SPACE = (col, n, space) => (space
  ? `(${col} = $${n} OR ${col} NOT IN (SELECT space_id FROM space_members WHERE user_id = $1))`
  : 'true');
export const VISIBLE_JOIN = `LEFT JOIN doc_access a ON a.doc_id = d.id AND a.user_id = $1`;

/**
 * Activity feed, derived rather than logged: no write on the save path and it
 * works retroactively over everything already in the database. Doc edits are
 * one row per doc (the last save) rather than one per keystroke — doc_versions
 * is deliberately not a source, since it would double every edit.
 */
const ACTIVITY_SQL = (space) => `
  WITH visible AS (
    SELECT d.id, d.title, d.icon, d.kind, d.created_at, d.created_by, d.updated_at, d.updated_by,
           coalesce(d.updated_via, 'human') AS updated_via,
           coalesce(d.search_text, '') <> '' AS has_text
      FROM docs d ${VISIBLE_JOIN}
     WHERE d.deleted_at IS NULL AND ${VISIBLE} AND ${IN_SPACE('d.space_id', 2, space)}
  ),
  events AS (
    SELECT 'doc_created' AS kind, v.created_by AS actor_id, v.created_at AS at,
           v.id AS doc_id, NULL::text AS project_id, v.title, v.icon,
           NULL::text AS task_id, NULL::text AS body, 'human'::text AS via
      -- A task's page is created with the task, and the task already has its
      -- own row below; counting the page too said everything twice.
      FROM visible v WHERE v.created_by IS NOT NULL AND v.kind <> 'task'
    UNION ALL
    SELECT 'doc_edited', v.updated_by, v.updated_at, v.id, NULL, v.title, v.icon, NULL, NULL, v.updated_via
      FROM visible v
     -- Opening a page for the first time seeds its skeleton, which is a real
     -- save with nothing in it. An edit is worth reporting once there is text.
     WHERE v.updated_by IS NOT NULL AND v.updated_at > v.created_at + interval '1 minute' AND v.has_text
    UNION ALL
    SELECT 'comment', c.author_id, c.created_at, c.doc_id, NULL, v.title, v.icon, NULL,
           left(coalesce(nullif(c.body, ''), CASE WHEN jsonb_array_length(c.attachments) > 0 THEN '🎤 Voice note' END), 140), 'human'::text
      FROM comments c JOIN visible v ON v.id = c.doc_id
    UNION ALL
    SELECT 'task_created', t.created_by, t.created_at, t.doc_id, p.id, p.name, p.icon, t.id, t.title, 'human'::text
      FROM tasks t JOIN projects p ON p.id = t.project_id
     WHERE t.deleted_at IS NULL AND p.archived_at IS NULL AND p.mode <> 'data' AND t.created_by IS NOT NULL
       AND ${IN_SPACE('p.space_id', 2, space)}
    UNION ALL
    SELECT 'task_done', t.updated_by, t.done_at, t.doc_id, p.id, p.name, p.icon, t.id, t.title, coalesce(t.updated_via, 'human')
      FROM tasks t JOIN projects p ON p.id = t.project_id
     WHERE t.deleted_at IS NULL AND p.archived_at IS NULL AND p.mode <> 'data' AND t.done_at IS NOT NULL
       AND ${IN_SPACE('p.space_id', 2, space)}
  )
  SELECT e.*, u.name AS actor_name, coalesce(u.kind, 'person') AS actor_kind
    FROM events e LEFT JOIN users u ON u.id = e.actor_id
   ORDER BY e.at DESC NULLS LAST
   LIMIT 30`;

// Assigned to me — one of possibly several people on it — not done, bucketed
// by how late it is.
//
// $2 is the reader's own today rather than `current_date`, which Postgres
// answers in the server's zone: "overdue" and "due today" are statements about
// the calendar the person reading is looking at, and a dashboard that disagrees
// with the badge on the card is a dashboard nobody trusts twice.
const MY_TASKS_SQL = (space) => `
  SELECT t.id, t.title, t.status, t.due_at, t.priority, t.progress, t.project_id,
         p.name AS project_name, p.icon AS project_icon,
         CASE WHEN t.due_at IS NULL           THEN 'later'
              WHEN t.due_at <  $2::date       THEN 'overdue'
              WHEN t.due_at =  $2::date       THEN 'today'
              WHEN t.due_at <= $2::date + 7   THEN 'week'
              ELSE 'later' END AS bucket
    FROM tasks t JOIN projects p ON p.id = t.project_id
   WHERE EXISTS (SELECT 1 FROM task_assignees ta WHERE ta.task_id = t.id AND ta.user_id = $1) AND t.status NOT IN ('done', 'approved', 'discarded')
     AND t.deleted_at IS NULL AND p.archived_at IS NULL AND p.mode <> 'data'
     AND ${MY_SPACE('p.space_id', 3, space)}
   ORDER BY t.due_at ASC NULLS LAST, t.priority DESC
   LIMIT 60`;

/**
 * Pages the caller is responsible for (their verify owner, else their verifier)
 * that have gone to Needs review, longest-waiting first. The SQL only narrows to
 * the caller's verified pages; whether one needs review is verifyState's call,
 * so Home, the badge and the notification cannot disagree.
 */
export async function reviewPagesFor(userId, space, now = new Date()) {
  const { rows } = await pool.query(
    `SELECT d.id, d.title, d.icon, d.verified_by, d.verified_at, d.verify_every, d.verify_stale_at
       FROM docs d ${VISIBLE_JOIN}
      WHERE d.deleted_at IS NULL AND ${VISIBLE} AND d.kind IS DISTINCT FROM 'task'
        AND d.verified_at IS NOT NULL AND coalesce(d.verify_owner, d.verified_by) = $1
        AND ${IN_SPACE('d.space_id', 2, space)}`,
    [userId, ...(space ? [space] : [])],
  );
  return rows
    .map((r) => ({ id: r.id, title: r.title, icon: r.icon, verifiedAt: r.verified_at, ...verifyState(r, now) }))
    .filter((r) => r.state === 'needs_review')
    .sort((a, b) => new Date(a.verifiedAt) - new Date(b.verifiedAt))
    .slice(0, 20);
}

export function registerHomeRoutes(app, { requireUser, wrap }) {
  app.get('/api/home', requireUser, wrap(async (req, res) => {
    const uid = req.user.id;
    const today = dayIn(zoneOf(req.user));
    const space = typeof req.query.spaceId === 'string' && req.query.spaceId ? req.query.spaceId : null;
    const sp = space ? [space] : [];
    const [activity, myTasks, recentDocs, projects, reviewPages, briefing] = await Promise.all([
      pool.query(ACTIVITY_SQL(space), [uid, ...sp]),
      pool.query(MY_TASKS_SQL(space), [uid, today, ...sp]),
      pool.query(
        `SELECT d.id, d.title, d.icon, d.updated_at, u.name AS updated_by_name, left(d.search_text, 240) AS preview
           FROM docs d ${VISIBLE_JOIN}
           LEFT JOIN users u ON u.id = d.updated_by
           LEFT JOIN doc_opens o ON o.doc_id = d.id AND o.user_id = $1
          WHERE d.deleted_at IS NULL AND ${VISIBLE} AND ${IN_SPACE('d.space_id', 2, space)}
            -- A task's page lives behind its row (see tasks.js); opening the row
            -- creates it, which is not the same as working on a document.
            AND d.kind IS DISTINCT FROM 'task'
            -- My own loose notes live on the Notes board (onlyInNotes in the web app).
            AND NOT (d.is_note AND d.created_by = $1 AND d.visibility = 'private' AND d.folder_id IS NULL AND d.parent_id IS NULL)
          -- What I opened, newest first (not doc_editors: a rename or a move
            -- into a folder bumps that without anyone working on the page); the team's latest edits
            -- only fill the row after that (an agent saving forty pages a day
            -- otherwise pushed everything I worked on off it).
          ORDER BY o.opened_at DESC NULLS LAST, d.updated_at DESC LIMIT 12`,
        [uid, ...sp]
      ),
      pool.query(
        `SELECT p.id, p.name, p.icon, p.color, p.doc_id,
                count(t.id) FILTER (WHERE t.deleted_at IS NULL AND t.status <> 'discarded') AS total,
                count(t.id) FILTER (WHERE t.deleted_at IS NULL AND t.status IN ('done', 'approved')) AS done,
                count(t.id) FILTER (WHERE t.deleted_at IS NULL AND t.status NOT IN ('done', 'approved', 'discarded')
                                      AND t.due_at < $2::date) AS overdue
           FROM projects p LEFT JOIN tasks t ON t.project_id = p.id
          WHERE p.archived_at IS NULL AND p.mode <> 'data' AND ${space ? 'p.space_id = $1' : JOINED('p.space_id')}
          GROUP BY p.id ORDER BY p.position ASC, p.created_at ASC LIMIT 12`,
        // Nothing else here names the user, and Postgres cannot type a
        // parameter no clause uses, so the space takes $1 when given.
        [space ?? uid, today]
      ),
      reviewPagesFor(uid, space),
      pool.query(`
        SELECT r.id, r.revision, r.active->>'current' AS instruction, r.changed_at,
               p.id AS project_id, p.name AS project_name
          FROM project_decisions r JOIN projects p ON p.id=r.project_id
         WHERE r.retired_at IS NULL AND p.archived_at IS NULL AND p.mode <> 'data'
           AND ${IN_SPACE('p.space_id', 2, space)}
           AND (r.owner_id=$1 OR EXISTS (
             SELECT 1 FROM tasks t JOIN task_assignees a ON a.task_id=t.id
              WHERE a.user_id=$1 AND t.project_id=p.id AND t.deleted_at IS NULL
                AND t.status NOT IN ('done','approved','discarded')
                AND (r.task_id IS NULL OR t.id=r.task_id)
                AND NOT coalesce((r.exceptions->t.id->>'title')=t.title
                    AND (r.exceptions->t.id->>'expires')::bigint > extract(epoch FROM now())*1000,false)
           ))
         ORDER BY r.changed_at DESC LIMIT 10`, [uid,...sp]),
    ]);

    const buckets = { overdue: [], today: [], week: [], later: [] };
    for (const t of myTasks.rows) buckets[t.bucket].push(t);

    res.json({
      myTasks: buckets,
      recentDocs: recentDocs.rows,
      activity: activity.rows,
      projects: projects.rows,
      reviewPages,
      briefing: briefing.rows,
    });
  }));

  // What is waiting on me: To review, Overdue, Mentions, Changed pages (needs.js).
  app.get('/api/home/needs', requireUser, wrap(async (req, res) => {
    const spaceId = typeof req.query.spaceId === 'string' && req.query.spaceId ? req.query.spaceId : null;
    res.json(await needsQueries(pool, { userId: req.user.id, spaceId, today: needsDays(req.user).today }));
  }));
}
