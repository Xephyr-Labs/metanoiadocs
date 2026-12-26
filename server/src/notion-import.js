import { deriveKey, uniqueKey } from './task-key.js';
import { parseCsv } from './csv.js';
import { randomUUID } from 'node:crypto';

export const notionName = name => name.replace(/ [a-f0-9]{32}(?:_all)?$/i, '').trim() || 'Untitled';

// Notion can append IDs to files, folders, or both. A normalized path
// is usable only when it identifies one page in the entire archive.
const pathKey = path => path.split('/').map(notionName).join('/');
function addUnique(map, key, value) {
  map.set(key, map.has(key) ? null : value);
}

export function notionPageIndex(pageIds) {
  const exact = new Map(), pages = new Map();
  for (const [path, id] of pageIds) {
    if (!/\.md$/i.test(path)) continue;
    const stem = path.slice(0, -3);
    addUnique(exact, stem, id);
    addUnique(pages, pathKey(stem), id);
  }
  return path => exact.has(path) ? exact.get(path) : pages.get(pathKey(path)) ?? null;
}

function rowDirectories(paths) {
  const exact = new Map(), aliases = new Map();
  for (const path of paths) {
    const cut = path.lastIndexOf('/');
    if (!/\.md$/i.test(path) || cut < 0) continue;
    const dir = path.slice(0, cut);
    if (!exact.has(dir)) {
      exact.set(dir, new Map());
      addUnique(aliases, pathKey(dir), exact.get(dir));
    }
    addUnique(exact.get(dir), notionName(path.slice(cut + 1, -3)), path);
  }
  return (dir, fallback = true) => exact.get(dir) ?? (fallback ? aliases.get(pathKey(dir)) : null);
}

// Notion exports both the filtered view and an _all copy. Keep both link
// destinations but create only one database, using the complete copy.
export function notionTables(files, newId) {
  const tables = new Map();
  const directory = rowDirectories(files.keys());
  const hasPages = [...files.keys()].some(path => /\.md$/i.test(path));
  let total = 0;
  for (const [key, bytes] of files) {
    if (!/\.csv$/i.test(key)) continue;
    const main = key.replace(/_all\.csv$/i, '.csv');
    if (tables.has(main)) continue;
    const all = main.slice(0, -4) + '_all.csv';
    const names = directory(main.slice(0, -4));
    // A zip of CSVs alone is an explicit database import. In mixed
    // exports keep ordinary linked CSVs as downloadable attachments.
    if (hasPages && !names && !/ [a-f0-9]{32}\.csv$/i.test(main)) continue;
    const data = files.get(all) ?? bytes;
    if (data.length > 5 * 1024 * 1024) throw new Error('Export each Notion database under 5 MB.');
    const [headers, ...rows] = parseCsv(data.toString('utf8'));
    if (!headers?.length || headers.length > 100 || rows.some(r => r.length > headers.length))
      throw new Error('Expected a Notion CSV with a header and up to 100 columns.');
    total += rows.length;
    if (total > 2000 || tables.size >= 100) throw new Error('Split the export into batches of up to 100 databases and 2,000 rows.');
    const name = notionName(main.split('/').pop().slice(0,-4)).slice(0,200);
    const scores = headers.map((_, index) => names
      ? new Set(rows.map(row => row[index]?.trim()).filter(v => names.has(v))).size : 0);
    const best = Math.max(...scores);
    const fallback = headers.findIndex(h => /^(name|title)$/i.test(h.trim()));
    const titleIndex = best && scores.indexOf(best) === scores.lastIndexOf(best)
      ? scores.indexOf(best) : Math.max(0, fallback);
    const columns = headers.map((h, index) => ({
      id: newId(), index, label: h.trim() || `Column ${index+1}`,
    })).filter(c => c.index !== titleIndex);
    const tasks = rows.filter(r => r.some(v => v.trim())).map(row => ({
      title: row[titleIndex]?.trim() || 'Untitled',
      props: Object.fromEntries(columns.map(c => [c.id, row[c.index] ?? ''])),
    }));
    tables.set(main, { id: newId(), name, titleColumn: headers[titleIndex], columns, tasks, all });
  }
  return tables;
}

// Only pair unambiguous row pages inside the matching database directory.
// Duplicated titles stay as independent documents instead of guessing.
export function linkNotionRows(tables, pageIds) {
  const directory = rowDirectories(pageIds.keys());
  const directories = new Map();
  for (const path of tables.keys()) addUnique(directories, pathKey(path.slice(0, -4)), path);
  const linked = new Set();
  for (const [path,table] of tables) {
    const dir = path.slice(0, -4);
    const pages = directory(dir, !!directories.get(pathKey(dir)));
    if (!pages) continue;
    const titles = new Set(), duplicates = new Set();
    for (const row of table.tasks) {
      if (titles.has(row.title)) duplicates.add(row.title);
      titles.add(row.title);
    }
    for (const row of table.tasks) {
      const id = pageIds.get(pages.get(row.title));
      if (id && !duplicates.has(row.title)) {
        row.docId = id;
        linked.add(id);
      }
    }
  }
  return linked;
}

export async function saveNotionTables(pool, tables, userId, spaceId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const keys = (await client.query('SELECT key FROM projects WHERE key IS NOT NULL')).rows.map(r => r.key);
    for (const t of tables) {
      const key = uniqueKey(deriveKey(t.name), keys);
      keys.push(key);
      await client.query('INSERT INTO projects (id,name,doc_id,created_by,space_id,task_seq,key,mode) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
        [t.id,t.name,t.docId,userId,spaceId,t.tasks.length,key,'data']);
      for (const c of t.columns) {
        await client.query("INSERT INTO db_props (id,project_id,key,label,type,position) VALUES ($1,$2,$3,$4,'text',$5)",
          [c.id,t.id,'column_'+c.index,c.label,c.index]);
      }
      for (const [i,row] of t.tasks.entries()) {
        await client.query('INSERT INTO tasks (id,project_id,num,title,position,props,created_by,updated_by,doc_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$7,$8)',
          [randomUUID(),t.id,i+1,row.title,i,row.props,userId,row.docId ?? null]);
      }
    }
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally { client.release(); }
}
