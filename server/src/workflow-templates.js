import { deriveKey, uniqueKey } from './task-key.js';
import crypto from 'node:crypto';
import { buildDocState } from './blocks.js';
import { spaceForNew } from './space-move.js';

export const WORKFLOW_TEMPLATES = [
  { id: 'launch', name: 'Product launch', description: 'A launch brief, three milestones and private kickoff notes.', milestones: ['Approve launch brief', 'Complete readiness review', 'Launch and review results'], headings: ['Audience and problem', 'Success measures', 'Scope', 'Risks and decisions'] },
  { id: 'onboarding', name: 'Team onboarding', description: 'An onboarding brief, three milestones and private check-in notes.', milestones: ['Agree on onboarding goals', 'Complete first contribution', 'Review first month'], headings: ['Role and goals', 'People and resources', 'First contribution', 'Questions and support'] },
  { id: 'editorial', name: 'Content calendar', description: 'Plan a publication from pitch to release.', milestones: ['Select pitches', 'Review drafts', 'Publish and measure reach'], headings: ['Audience', 'Publishing schedule', 'Distribution channels'] },
  { id: 'research', name: 'Research sprint', description: 'Turn interviews into a decision.', milestones: ['Recruit participants', 'Complete interviews', 'Share findings'], headings: ['Research question', 'Interview guide', 'Evidence and recommendations'] },
  { id: 'incident', name: 'Incident review', description: 'Track recovery and prevent a repeat.', milestones: ['Confirm recovery', 'Review the timeline', 'Verify preventive actions'], headings: ['Customer impact', 'Timeline', 'Contributing factors', 'Follow-up owners'] },
];
const validName = name => typeof name === 'string' && name.trim().length > 0 && name.trim().length <= 120;

export async function createWorkflow(pool, { templateId, name, spaceId, userId }) {
  const template = WORKFLOW_TEMPLATES.find(t => t.id === templateId);
  if (!template) throw new Error('Unknown workflow');
  if (!validName(name)) throw new Error('Enter a name of 1–120 characters');
  name = name.trim();
  const label = name.replace(/[\[\]\\<>]/g, '').replace(/\s+/g, ' ');
  const projectId = crypto.randomUUID(), briefId = crypto.randomUUID(), notesId = crypto.randomUUID();
  const milestoneIds = template.milestones.map(() => crypto.randomUUID());
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    spaceId = await spaceForNew(client, { requested: spaceId });
    const brief = `Project: [${label}](/db/${projectId})\n\n${template.headings.map(h => `## ${h}\n\n`).join('\n')}## Milestones\n${template.milestones.map((m, i) => `- [${m}](/db/${projectId}?task=${milestoneIds[i]})`).join('\n')}`;
    const notes = `Brief: [${label} — brief](/d/${briefId})\nProject: [${label}](/db/${projectId})\n\n## Agenda\n- Review goals and milestones\n\n## Notes\n\n## Decisions\n\n## Action items\n- [ ] `;
    for (const [id, title, visibility, body] of [[briefId, `${name} — brief`, 'team', brief], [notesId, `${name} — meeting notes`, 'private', notes]]) {
      await client.query('INSERT INTO docs (id, title, icon, created_by, visibility, kind, space_id, search_text) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [id, title, '📝', userId, visibility, 'doc', spaceId, body]);
      await client.query("INSERT INTO doc_access (doc_id, user_id, role) VALUES ($1,$2,'owner')", [id, userId]);
      await client.query('INSERT INTO doc_states (doc_id, state) VALUES ($1,$2)', [id, Buffer.from(buildDocState(title, body))]);
    }
    const keys = (await client.query('SELECT key FROM projects WHERE key IS NOT NULL')).rows.map(r => r.key);
    await client.query('INSERT INTO projects (id, name, doc_id, created_by, space_id, key, task_seq) VALUES ($1,$2,$3,$4,$5,$6,$7)',
      [projectId, name, briefId, userId, spaceId, uniqueKey(deriveKey(name), keys), milestoneIds.length]);
    for (let i = 0; i < template.milestones.length; i++) {
      await client.query("INSERT INTO tasks (id, project_id, title, status, milestone, position, created_by, updated_by, num) VALUES ($1,$2,$3,'todo',true,$4,$5,$5,$6)", [milestoneIds[i], projectId, template.milestones[i], i, userId, i+1]);
    }
    await client.query('COMMIT');
    return { projectId, briefId, notesId, milestoneIds, spaceId };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}

export function registerWorkflowTemplateRoutes(app, { requireUser, needsPerson, wrap, pool }) {
  app.get('/api/workflow-templates', requireUser, wrap(async (_req, res) => res.json(WORKFLOW_TEMPLATES)));
  app.post('/api/workflow-templates/:id/use', requireUser, needsPerson, wrap(async (req, res) => {
    if (!WORKFLOW_TEMPLATES.some(t => t.id === req.params.id)) return res.status(404).json({ error: 'Unknown workflow' });
    if (!validName(req.body?.name) || (req.body?.spaceId !== undefined && typeof req.body.spaceId !== 'string')) return res.status(400).json({ error: 'Enter a name of 1–120 characters and a valid space' });
    res.json(await createWorkflow(pool, { templateId: req.params.id, name: req.body.name, spaceId: req.body.spaceId, userId: req.user.id }));
  }));
}
