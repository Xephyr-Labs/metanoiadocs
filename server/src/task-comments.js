// A comment thread on a task.
//
// Work is discussed where it is tracked. Until now the only place to say
// anything about a task was its page — which does not exist until somebody
// opens the task, is a document rather than a conversation, and is invisible
// from the board, the table and the calendar where the work is actually looked
// at. So "what's the status of this?" went to chat, and the answer never came
// back to the row it was about.
//
// The rows live in `comments` beside a page's, distinguished by which of
// doc_id / task_id is filled (see the CHECK in db.js). Threading, resolving
// and deleting are the same for both; only who gets told is different, which
// is what this module is.
import crypto from 'node:crypto';
import { pool } from './db.js';
import { sendNotificationEmail } from './auth.js';
import { mentionHandles } from './mentions.js';
import { sendPush } from './push.js';
import { linkFor } from './push-rules.js';
import { emit } from './webhooks.js';
import { enqueueRun } from './agent-runs.js';
import { withReactions } from './reactions.js';
import { commentInput, commentText } from './comment-input.js';


/**
 * Everyone who should hear about a comment on this task, and why.
 *
 * Five ways to be involved, in falling order of directness — named in the
 * text, being the one answered, carrying the work, having asked for it, having
 * already spoken in the thread. The same order a page comment uses
 * (comment-recipients.js); on a reply the last three hear "replied in". The reason is kept because it is what the notification says, and
 * because a mention should not be demoted to "commented on" by an assignment
 * that also happens to be true.
 *
 * Exported for its test: this is the whole behaviour of the feature that is
 * worth getting wrong, and it needs no database to check.
 */
export function recipientsFor({ handles, byHandle, assigneeIds, creatorId, participantIds, authorId, repliedToIds = [], isReply = false }) {
  const out = new Map();
  const add = (id, kind) => {
    if (!id || id === authorId || out.has(id)) return;
    out.set(id, kind);
  };
  for (const handle of handles) add(byHandle.get(handle), 'mention');
  for (const id of repliedToIds) add(id, 'reply_to_you');
  const involved = isReply ? 'reply' : 'comment';
  for (const id of assigneeIds) add(id, involved);
  add(creatorId, involved);
  for (const id of participantIds) add(id, involved);
  return out;
}

/**
 * Tell them. Best-effort in the same way a page comment's fan-out is: the
 * comment is already saved, and a push service or mail server having a bad
 * minute must not turn into a failed request for the person who wrote it.
 */
const VERBS = { mention: 'mentioned you in', reply_to_you: 'replied to your comment on', reply: 'replied in' };

async function notify({ commentId, task, body, actor, parentId, replyToId }) {
  const handles = mentionHandles(body);
  const byHandle = new Map();
  if (handles.length) {
    const { rows } = await pool.query(
      `SELECT id, kind, lower(username) AS handle FROM users
        WHERE lower(username) = ANY($1)`,
      [handles]
    );
    for (const r of rows) {
      if (r.kind !== 'agent') { byHandle.set(r.handle, r.id); continue; }
      // An agent is asked, not told, the same as on a page. Never by itself,
      // or its own answer would queue its next run.
      if (r.id === actor.id) continue;
      await enqueueRun({
        agentId: r.id,
        taskId: task.id,
        docId: task.doc_id ?? null,
        commentId,
        triggerKind: 'mention',
        prompt: body,
        requestedBy: actor.id,
      }).catch((e) => console.error('[agent] enqueue task mention:', e.message));
    }
  }
  const [{ rows: assignees }, { rows: participants }, { rows: answered }] = await Promise.all([
    pool.query('SELECT user_id FROM task_assignees WHERE task_id = $1', [task.id]),
    pool.query(
      'SELECT DISTINCT author_id FROM comments WHERE task_id = $1 AND author_id IS NOT NULL',
      [task.id]
    ),
    // Whoever wrote the comment answered, and whoever started its thread.
    pool.query(
      'SELECT author_id FROM comments WHERE id = ANY($1) AND author_id IS NOT NULL',
      [[...new Set([parentId, replyToId].filter(Boolean))]]
    ),
  ]);

  const recipients = recipientsFor({
    handles,
    byHandle,
    assigneeIds: assignees.map((r) => r.user_id),
    creatorId: task.created_by,
    participantIds: participants.map((r) => r.author_id),
    authorId: actor.id,
    repliedToIds: answered.map((r) => r.author_id),
    isReply: Boolean(parentId),
  });
  if (!recipients.size) return;

  // An agent account is left out: a machine has no inbox to read and no
  // mailbox to read it in. One that was named has its run queued above.
  const { rows: people } = await pool.query(
    `SELECT id, email FROM users WHERE id = ANY($1) AND kind <> 'agent'`,
    [[...recipients.keys()]]
  );

  const actorName = actor.name || actor.email;
  const title = task.title || 'Untitled task';
  const snippet = body.slice(0, 280);
  const base = process.env.BASE_URL || '';
  const link = linkFor({ docId: task.doc_id, projectId: task.project_id, taskId: task.id });

  for (const person of people) {
    const kind = recipients.get(person.id);
    const rowId = crypto.randomUUID();
    const verb = VERBS[kind] || 'commented on';
    await pool.query(
      `INSERT INTO notifications (id, user_id, actor_id, actor_name, doc_id, task_id, comment_id, kind, body)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [rowId, person.id, actor.id, actorName, task.doc_id, task.id, commentId, kind, snippet]
    );
    // Tagged with the notification row id, the same as every other alert, so a
    // push and the open tab's own poll raise one notification between them.
    sendPush(person.id, {
      title: `${actorName} ${verb} "${title}"`,
      body: snippet,
      tag: rowId,
      docId: task.doc_id,
      projectId: task.project_id,
      taskId: task.id,
      chat: true,
    }).catch((e) => console.error('[push] task comment:', e.message));
    if (!person.email) continue;
    await sendNotificationEmail(
      person.email,
      `${actorName} ${verb} "${title}"`,
      snippet,
      `${base}${link}`
    );
  }
}

// Also used by the page-comment route: a reply whose parent is a task comment
// belongs to the task's thread, or neither panel would ever show it.
//
// Threads are one level deep, as on a page: answering a reply files the answer
// under that reply's thread, and the reply's author is the one told. A parent
// that is not a comment on this task returns null rather than being stored
// somewhere no panel would show it.
export async function insertTaskComment({ task, body, attachments = [], user, parentId: asked }) {
  let parentId = null;
  let replyToId = null;
  if (asked) {
    const { rows: [p] } = await pool.query(
      'SELECT id, parent_id FROM comments WHERE id = $1 AND task_id = $2',
      [String(asked), task.id]
    );
    if (!p) return null;
    parentId = p.parent_id || p.id;
    replyToId = p.id;
  }
  const id = crypto.randomUUID();
  await pool.query(
    `INSERT INTO comments (id, task_id, body, author_id, author_name, parent_id, attachments)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [id, task.id, body, user.id, user.name || user.email, parentId, JSON.stringify(attachments)]
  );
  notify({ commentId: id, task, body: commentText(body, attachments), actor: user, parentId, replyToId })
    .catch((e) => console.error('[notify] task comment fanout failed:', e.message));
  emit('comment.created', { id, task_id: task.id, body, attachments, author_id: user.id });
  return { id, parentId };
}

export function registerTaskCommentRoutes(app, { requireUser, wrap }) {
  app.get('/api/tasks/:id/comments', requireUser, wrap(async (req, res) => {
    const { rows } = await pool.query(
      `SELECT c.id, c.body, c.author_id, c.author_name, c.parent_id, c.resolved,
              c.created_at, c.edited_at, c.attachments, u.kind AS author_kind
         FROM comments c
         LEFT JOIN users u ON u.id = c.author_id
        WHERE c.task_id = $1
        ORDER BY c.created_at ASC`,
      [req.params.id]
    );
    res.json(await withReactions(rows, req.user.id));
  }));

  app.post('/api/tasks/:id/comments', requireUser, wrap(async (req, res) => {
    const input = commentInput(req.body);
    if (input.error) return res.status(input.status ?? 400).json({ error: input.error });
    const { body, attachments } = input;
    const { rows: task } = await pool.query(
      'SELECT id, title, doc_id, project_id, created_by FROM tasks WHERE id = $1 AND deleted_at IS NULL',
      [req.params.id]
    );
    if (!task[0]) return res.status(404).json({ error: 'not found' });

    const saved = await insertTaskComment({ task: task[0], body, attachments, user: req.user, parentId: req.body?.parentId });
    if (!saved) return res.status(400).json({ error: 'That comment is not on this task.' });
    const { id, parentId } = saved;
    res.json({
      id,
      body,
      attachments,
      author_id: req.user.id,
      author_name: req.user.name || req.user.email,
      parent_id: parentId,
      resolved: false,
      created_at: new Date().toISOString(),
    });
  }));
}
