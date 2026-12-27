import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { buildDocState, pageLinksOf } from './blocks.js';
import { saveNotionTables } from './notion-import.js';
import { inTransaction, spaceForNew } from './space-move.js';

// Ignore zip timestamps, compression, ordering and the outer zip's filename.
export function fingerprint(files) {
  const digest = createHash('sha256');
  for (const path of [...files.keys()].sort()) {
    const bytes = files.get(path);
    digest.update(JSON.stringify([path, bytes.length])).update(bytes);
  }
  return digest.digest('hex');
}

// A restart invalidates open previews. No uploaded bytes or tokens are cached.
const secret = randomBytes(32);
export function reviewKey(userId, fingerprint, destination, priorId) {
  return createHmac('sha256', secret)
    .update(JSON.stringify([userId, fingerprint, destination, priorId]))
    .digest('hex');
}

export async function receipt(client, fingerprint) {
  return (await client.query('SELECT id, owner_id, undone FROM notion_imports WHERE fingerprint=$1', [fingerprint])).rows[0];
}

// Lock the imported parents first to serialize edits and additions. Compare
// both the rows and their membership. A newly added row or subpage matters
// even when the parent itself is unchanged. Ignore derived search indexes.
async function snapshot(client, { folders, pages, projects }) {
  const digest = createHash('sha256');
  async function add(sql, ...args) {
    const { rows } = await client.query(sql + ' ORDER BY 1 FOR UPDATE', args);
    digest.update(JSON.stringify(rows));
  }
  await add('SELECT id, to_jsonb(f) FROM folders f WHERE id=ANY($1) OR parent_id=ANY($1)', folders);
  await add('SELECT id, to_jsonb(p) FROM projects p WHERE id=ANY($1) OR parent_id=ANY($1)', projects);
  await add(`SELECT id, to_jsonb(d)-'search_text'-'search_tsv' FROM docs d
    WHERE id=ANY($1) OR parent_id=ANY($1) OR folder_id=ANY($2)`, pages, folders);
  await add('SELECT doc_id, sha256(state) FROM doc_states WHERE doc_id=ANY($1)', pages);
  await add('SELECT id, to_jsonb(t) FROM tasks t WHERE project_id=ANY($1) OR doc_id=ANY($2)', projects, pages);
  await add('SELECT id, to_jsonb(p) FROM db_props p WHERE project_id=ANY($1)', projects);
  await add('SELECT id FROM project_decisions WHERE project_id=ANY($1)', projects);
  await add('SELECT id FROM db_views WHERE project_id=ANY($1)', projects);
  await add(`SELECT id FROM comments WHERE doc_id=ANY($1) OR
    task_id IN (SELECT id FROM tasks WHERE project_id=ANY($2))`, pages, projects);
  await add('SELECT id FROM automations WHERE project_id=ANY($1)', projects);
  await add('SELECT id FROM doc_suggestions WHERE doc_id=ANY($1)', pages);
  await add('SELECT doc_id, user_id, role FROM doc_access WHERE doc_id=ANY($1)', pages);
  return digest.digest('hex');
}

async function savePages(client, plan, userId, folderId, spaceId) {
  for (const folder of plan.folders) {
    await client.query(
      `INSERT INTO folders (id,name,parent_id,position,created_by,space_id)
       VALUES ($1,$2,$3,COALESCE((SELECT max(position)+1 FROM folders
         WHERE parent_id IS NOT DISTINCT FROM $3 AND deleted_at IS NULL),0),$4,$5)`,
      [folder.id, folder.name, folder.parentId ?? folderId, userId, spaceId]);
  }
  const ids = new Set(plan.pages.map(p => p.id));
  const resolve = key => ids.has(key) ? key : null;
  const links = new Map();
  for (const p of plan.pages) {
    await client.query(
      `INSERT INTO docs (id,title,created_by,folder_id,visibility,kind,space_id,search_text)
       VALUES ($1,$2,$3,$4,'team',$5,$6,$7)`,
      [p.id, p.title, userId, p.taskPage ? null : p.folderId, p.taskPage ? 'task' : 'doc', spaceId, p.markdown.slice(0, 100000)]);
    await client.query("INSERT INTO doc_access (doc_id,user_id,role) VALUES ($1,$2,'owner')", [p.id, userId]);
    const state = Buffer.from(buildDocState(p.title, p.markdown, resolve));
    await client.query('INSERT INTO doc_states (doc_id,state) VALUES ($1,$2)', [p.id, state]);
    links.set(p.id, [...new Set(pageLinksOf(state).filter(id => id !== p.id && ids.has(id)))].slice(0, 500));
  }
  for (const p of plan.pages) {
    if (p.parentId) await client.query('UPDATE docs SET parent_id=$2 WHERE id=$1', [p.id, p.parentId]);
    if (links.get(p.id).length) await client.query(
      'INSERT INTO doc_links (from_id,to_id) SELECT $1, unnest($2::text[])', [p.id, links.get(p.id)]);
  }
  if (plan.tables) await saveNotionTables(client, plan.tables, userId, spaceId);
}

export function publishNotion({ hash, userId, destination, review, makePlan, saveBlob }) {
  return inTransaction(async client => {
    // Serialize even the first publication, when there is no row to lock.
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [hash]);
    const prior = await receipt(client, hash);
    if (prior && !prior.undone) return { error: 'This export has already been shared. Review it again to see the available actions.' };
    if (review !== reviewKey(userId, hash, destination, prior?.id)) return { error: 'Review this export again before sharing it.' };
    const { folderId, spaceId: requested } = destination;
    const folder = folderId && (await client.query(
      'SELECT space_id FROM folders WHERE id=$1 AND deleted_at IS NULL FOR SHARE', [folderId])).rows[0];
    if (folderId && !folder) return { error: 'The selected folder is no longer available.' };
    const spaceId = await spaceForNew(client, { folderSpace: folder?.space_id, requested });
    const plan = await makePlan((bytes, name) => saveBlob(bytes, name, client));
    await savePages(client, plan, userId, folderId, spaceId);
    const importId = randomUUID();
    const items = {
      folders: plan.folders.map(f => f.id),
      pages: plan.pages.map(p => p.id),
      projects: (plan.tables ?? []).map(t => t.id),
    };
    const baseline = await snapshot(client, items);
    await client.query(`INSERT INTO notion_imports (fingerprint,id,owner_id,items,baseline)
      VALUES ($1,$2,$3,$4,$5) ON CONFLICT (fingerprint) DO UPDATE
      SET id=$2, owner_id=$3, items=$4, baseline=$5, undone=false`, [hash, importId, userId, items, baseline]);
    return { importId, id: items.pages[0], folderId: items.folders[0], summary: plan.summary };
  });
}

export function undoNotion(importId, userId) {
  return inTransaction(async client => {
    const { rows: [run] } = await client.query(
      'SELECT items, baseline, undone FROM notion_imports WHERE id=$1 AND owner_id=$2 FOR UPDATE', [importId, userId]);
    if (!run) return { error: 'Import not found.' };
    if (run.undone) return { undone: true };
    if (await snapshot(client, run.items) !== run.baseline) {
      return { error: 'Someone changed this import. Nothing was removed.' };
    }
    // Never hard-delete collaborative data or shared content-addressed files.
    await client.query('UPDATE docs SET deleted_at=now() WHERE id=ANY($1)', [run.items.pages]);
    await client.query('UPDATE folders SET deleted_at=now() WHERE id=ANY($1)', [run.items.folders]);
    await client.query('UPDATE projects SET archived_at=now() WHERE id=ANY($1)', [run.items.projects]);
    await client.query('UPDATE notion_imports SET undone=true WHERE id=$1', [importId]);
    return { undone: true };
  });
}
