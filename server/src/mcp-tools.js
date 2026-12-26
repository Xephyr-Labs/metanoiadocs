import { retrieveWorkspaceEvidence } from './workspace-evidence.js';
// The MetanoiaDocs tool surface, shared by every MCP transport.
//
// Tools call the workspace's own REST API rather than the database, so a tool
// can never see more than the caller's token already grants: the same route,
// the same auth, the same visibility rules. The caller's credentials arrive as
// headers and are forwarded verbatim.
//
// `mcp/` still ships a standalone stdio server for people who want to run one
// locally; server/src/mcp-http.test.js asserts the two tool lists stay
// identical, so this file and that one cannot drift apart unnoticed.

import { createHash } from 'node:crypto';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { DEFAULT_ZONE, dayIn } from './timezone.js';
import { REPEAT_RULES } from './repeat.js';
import { commentText } from './comment-input.js';
import { CLOSED, STATUSES } from './task-writes.js';

/** A comment's files as an agent can use them: what each is, and where to
 *  fetch it with the same token. withTranscripts adds a voice note's words. */
const agentFiles = (files) =>
  files?.length ? files.map((f) => ({ name: f.name, mime: f.mime, url: `/api/blob/${f.key}` })) : undefined;

/** A comment's proposed replacement for its quote, when it is a suggestion card. */
const commentSuggestion = (c) =>
  c.kind === 'suggestion' ? { text: c.suggestion ?? '', status: c.suggestion_status || 'pending' } : undefined;

/** A Suggesting-mode change as an agent reads it: which block, and its text before and after. */
const agentChange = (c) => ({
  kind: c.kind,
  block: c.label,
  before: c.before,
  after: c.after,
  ...(c.mainChanged ? { pageChangedSince: true } : {}),
  ...(c.gone ? { blockGone: true } : {}),
});

/** What write_doc says when its edit became a suggestion. */
export const suggestedMessage = (r, publicBase = '') =>
  `Suggested ${r.changes} ${r.changes === 1 ? 'change' : 'changes'} for ${r.approverName || 'anyone who can edit the page'} to review: ${publicBase}${r.link ?? r.reviewUrl}`;

/** What a write says about the parts of it that were not applied (R14), or ''. */
export const notApplied = (r) =>
  r?.skipped?.length ? `\nNot applied, because someone else's change is pending there (tell whoever asked): ${r.skipped.map((s) => `block ${s.blockId}: ${s.reason}`).join('; ')}` : '';

/** edit_doc's 409 as the agent reads it: every edit that kept the batch from being applied. */
const editMissMessage = (r) => [
  'Nothing was changed: fix these edits and send them all again.',
  ...(r.notFound || []).map((m) => `- edits[${m.edit}] not found: "${m.find}"${m.under ? ` under "${m.under}"` : ''}`),
  ...(r.ambiguous || []).map((m) => `- edits[${m.edit}] found ${m.matches} times (add surrounding text, occurrence or under): "${m.find}"`),
  ...(r.skipped || []).map((m) => `- edits[${m.edit}] not applied: "${m.find}" (${m.reason})`),
].join('\n');

/** Largest file upload_attachment takes. The server allows 25 MB; an agent's base64 argument is the real limit. */
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

/** base64 -> bytes, refusing what is too big or not base64 before any request is made. */
export function decodeAttachment(b64) {
  const s = String(b64 || '').replace(/\s+/g, '');
  if (!s || s.length % 4 === 1 || !/^[A-Za-z0-9+/_-]+={0,2}$/.test(s)) throw new Error('contentBase64 is not valid base64.');
  if (s.length * 0.75 > MAX_ATTACHMENT_BYTES + 3) throw new Error(`The file is over the ${MAX_ATTACHMENT_BYTES / 1048576} MB limit.`);
  const bytes = Buffer.from(s, 'base64');
  if (!bytes.length) throw new Error('The file is empty.');
  if (bytes.length > MAX_ATTACHMENT_BYTES) throw new Error(`The file is over the ${MAX_ATTACHMENT_BYTES / 1048576} MB limit.`);
  return bytes;
}

/**
 * The markdown line that puts an uploaded blob on a page: a picture for an
 * image (write_doc turns a line of only `![](/api/blob/<key>)` into a real
 * image block), otherwise a link that downloads under its own name. Brackets
 * and parentheses are dropped from the name so it cannot end the link early.
 */
export function attachmentMarkdown(key, filename, mime) {
  const name = String(filename).replace(/[[\]()<>\r\n]+/g, ' ').replace(/\s+/g, ' ').trim() || 'file';
  if (/^image\/(png|jpe?g|gif|webp|svg\+xml)$/i.test(String(mime))) return `![${name}](/api/blob/${key})`;
  return `[${name}](/api/blob/${key}?name=${encodeURIComponent(name)})`;
}

const ok = (obj) => ({
  content: [{ type: 'text', text: typeof obj === 'string' ? obj : JSON.stringify(obj, null, 2) }],
});
const fail = (e) => ({ isError: true, content: [{ type: 'text', text: `Error: ${e.message || e}` }] });

/**
 * @param {object} opts
 * @param {string} opts.base      Origin to call, no trailing slash (e.g. http://127.0.0.1:3000).
 * @param {Record<string,string>} opts.headers  Auth headers forwarded on every call.
 */
/**
 * A board's own columns, resolved to what a person would read.
 *
 * Every task carried its custom properties as `{<uuid>: <uuid>}` and this
 * tool dropped them, so Assignor, Reviewer and Priority — the fields the
 * team actually plans with — came back empty through the friendly tool and
 * only existed in the raw REST response. An agent asked "who is reviewing
 * this?" answered "nobody" and was wrong, which is worse than not offering
 * the field at all.
 *
 * Values are rendered, not raw: a person is a name, a select is its option
 * label. A UUID is not an answer to a question about a colleague.
 */
export function renderPropValue(def, raw, peopleById) {
  if (raw === null || raw === undefined || raw === '') return null;
  const asArray = Array.isArray(raw) ? raw : [raw];
  if (def.type === 'person') {
    const names = asArray.map((id) => peopleById.get(id) || id).filter(Boolean);
    return names.length ? names.join(', ') : null;
  }
  if (def.type === 'select' || def.type === 'multi_select') {
    const labels = asArray
      .map((id) => (def.options || []).find((o) => o.id === id)?.label ?? id)
      .filter(Boolean);
    if (!labels.length) return null;
    return def.type === 'select' ? labels[0] : labels;
  }
  if (def.type === 'checkbox') return raw ? true : null;
  if (def.type === 'file') return Array.isArray(raw) && raw.length ? `${raw.length} file(s)` : null;
  return raw;
}

/** Custom field types an agent can write through `fields`. */
const SETTABLE_FIELD_TYPES = new Set(['text', 'number', 'select', 'multi_select', 'date', 'checkbox', 'person', 'url', 'email', 'phone']);

/** The `fields` input both task tools take. */
const fieldsInput = z
  .record(z.union([z.string(), z.number(), z.boolean(), z.array(z.string()), z.null()]))
  .optional()
  .describe("The board's own columns by label, e.g. { Reviewer: ['Amy', 'cal@example.com'], Priority: 'High' }. People are names, usernames or emails; selects take an option label; null clears.");

export function createMetanoiaMcpServer({ base, headers = {}, zone = DEFAULT_ZONE, signal, readOnly = false }) {
  const origin = String(base || '').replace(/\/+$/, '');

  /** A comment's files with each voice note's transcript ({ status, text }),
   *  so an agent acts on what was said without fetching and transcribing it. */
  const withTranscripts = (files) =>
    files?.length
      ? Promise.all(agentFiles(files).map(async (f, i) =>
        /^audio\//i.test(f.mime)
          ? { ...f, transcript: await api(`/blob/${files[i].key}/transcript`).catch(() => ({ status: 'failed' })) }
          : f))
      : undefined;

  async function api(path, { method = 'GET', body, raw, headers: extra } = {}) {
    if (readOnly && method !== 'GET') throw new Error('Read access only.');
    const res = await fetch(`${origin}/api${path}`, {
      method,
      headers: {
        ...headers,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...extra,
      },
      body: raw !== undefined ? raw : body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    });
    const text = await res.text();
    let data;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    if (!res.ok) throw Object.assign(new Error((data && data.error) || `HTTP ${res.status}`), { data });
    return data;
  }

  const mcp = new McpServer({ name: 'metanoiadocs', version: '1.0.0' });

  const allowed = new Set(['search_docs', 'list_spaces', 'list_docs', 'read_doc', 'read_comments',
    'list_folders', 'list_boards', 'list_tasks', 'read_task_comments', 'list_sprints']);
  const server = readOnly ? {
    registerTool(name, ...args) {
      if (allowed.has(name)) return mcp.registerTool(name, ...args);
    },
  } : mcp;

  // Public origin, for links a person can click.
  const PUBLIC = process.env.BASE_URL || '';

  server.registerTool('workspace_evidence', { title: 'Find workspace evidence', description: 'Retrieve accessible matching pages, tasks and unresolved discussions with direct source links. Start here for sourced workspace answers and blockers. Reports partial or insufficient evidence; verify source context before conclusions.', inputSchema: { query: z.string().min(1).max(1000) } }, async ({ query }) => { try { return ok(await retrieveWorkspaceEvidence(api, query)); } catch (e) { return fail(e); } });

  server.registerTool(
    'search_docs',
    {
      title: 'Search docs',
      description:
        'Search the docs you can access, by words and by meaning, plus the files in the connected Google Drive. Returns id, title, and a snippet for each match. A Drive file comes back with source "drive": pass its id as fileId to read_drive_file for its text.',
      inputSchema: {
        query: z.string().describe('Search terms'),
        spaceId: z.string().optional().describe('Only items in this space (id from list_spaces).'),
      },
    },
    async ({ query, spaceId }) => {
      try {
        const rows = await api(
          `/search?q=${encodeURIComponent(query)}${spaceId ? `&spaceId=${encodeURIComponent(spaceId)}` : ''}`,
        );
        return ok(
          rows.map((r) => ({
            ...(r.kind === 'drive' ? { source: 'drive', mimeType: r.mimeType, url: r.url } : {}),
            id: r.id,
            title: r.title,
            snippet: (r.snippet || '').replace(/<\/?b>/g, ''),
          }))
        );
      } catch (e) {
        return fail(e);
      }
    }
  );

  server.registerTool(
    'list_spaces',
    {
      title: 'List spaces',
      description:
        'The spaces (top-level areas of the workspace), with whether you have joined each. Pass a space id as spaceId to list_docs, search_docs, list_boards, create_doc or create_board.',
      inputSchema: {},
    },
    async () => {
      try {
        const rows = await api('/spaces');
        return ok(
          rows.map((r) => ({
            id: r.id,
            name: r.name,
            icon: r.icon,
            description: r.description,
            joined: r.joined,
          })),
        );
      } catch (e) {
        return fail(e);
      }
    },
  );

  server.registerTool(
    'list_docs',
    {
      title: 'List docs',
      description: 'List the docs you can access (id, title, visibility, favorite, last updated).',
      inputSchema: { spaceId: z.string().optional().describe('Only items in this space (id from list_spaces).'), },
    },
    async ({ spaceId }) => {
      try {
        const rows = await api('/docs');
        return ok(
          rows.filter((r) => !spaceId || r.space_id === spaceId).map((r) => ({
            space_id: r.space_id,
            id: r.id,
            title: r.title,
            visibility: r.visibility,
            favorite: r.favorite,
            updated_at: r.updated_at,
          }))
        );
      } catch (e) {
        return fail(e);
      }
    }
  );

  server.registerTool(
    'read_doc',
    {
      title: 'Read a doc',
      description:
        "Get a doc's title and its body as markdown, by id — the same markdown write_doc and create_doc take, formatting included, with links to other docs as [[Title]] (or [[id|Title]] where two docs share the title). To change part of a doc, use edit_doc. For a full rewrite, change this markdown and write it back with write_doc mode=replace: text, formatting, lists, tables, panels, images and links you leave as they were come back unchanged. If the result has `lossy`, the page also holds things markdown cannot carry (database, canvas, attachment, equation, embed) and replace is refused — append or comment instead. A page built on the canvas has little or no page markdown: its slides come back in `slides` (id, title, body markdown, in presentation order; change one with update_slide) and any other canvas text in `canvas`, so read those before calling the page empty. `verification` says whether anyone has vouched for the page — state unverified, verified or needs_review (its interval passed or someone edited it since), and who verified it when — so you know how far to trust it. Voice notes recorded into the page come back in `audio`, each with its url and `transcript` ({ status, text }; pending means ask again shortly): act on what they say. If you have edits waiting for review on the page, you read your draft (with `pendingSuggestion`), so a further replace builds on it.",
      inputSchema: { id: z.string().describe('Document id') },
    },
    async ({ id }) => {
      try {
        return ok(await api(`/docs/${encodeURIComponent(id)}/markdown`));
      } catch (e) {
        return fail(e);
      }
    }
  );

  server.registerTool(
    'create_doc',
    {
      title: 'Create a doc',
      description:
        'Create a new document. First search_docs for a page on the same subject: if there is one, update it with edit_doc or write_doc instead of making a second. File the new page with folderId. `content` is markdown — headings (#), bullet/numbered lists, to-dos (- [ ]), quotes (>), fenced code (```), dividers (---), and panels (`> [!NOTE]`, `[!INFO]`, `[!SUCCESS]`, `[!WARNING]`, `[!ERROR]`, or a plain grey callout `[!CALLOUT 💡]` with any emoji, with the panel body on the `>` lines below) become real editor blocks; consecutive `>` lines are one multi-line quote. Text formatting beyond markdown: colour and highlight with `<span style="color: red; background: yellow">…</span>` (palette only: red, orange, yellow, green, teal, blue, purple, grey), `<mark>…</mark>` for a yellow highlight, `<u>…</u>` for underline; a whole body line (paragraph, quote or list item, not a heading) wrapped in `<small>…</small>` or `<big>…</big>` sets its text size — use small for footnotes and side notes. Link (tag) another doc inline with `[[Doc title]]` or `[[doc id]]` — it becomes a real page reference, the same as typing @ in the editor; an unknown or ambiguous title stays as plain text. Returns the new doc id.',
      inputSchema: {
        title: z.string().describe('Document title'),
        content: z.string().optional().describe('Markdown body (optional)'),
        visibility: z
          .enum(['team', 'private'])
          .optional()
          .describe('team (default) = whole workspace; private = only you'),
        spaceId: z.string().optional().describe('Space to create it in; defaults to General. A folder decides the space itself.'),
        folderId: z.string().optional().describe('Folder to file it in (id from list_folders). Pick the closest one: a page with no folder is hard for people to find.'),
      },
    },
    async ({ title, content, visibility, spaceId, folderId }) => {
      try {
        const doc = await api('/docs', { method: 'POST', body: { title, content, visibility, spaceId, folderId } });
        return ok({ id: doc.id, title: doc.title, visibility: doc.visibility, ...(folderId ? {} : { note: 'Not in any folder. Pick one with list_folders and file it with move_doc.' }) });
      } catch (e) {
        return fail(e);
      }
    }
  );

  server.registerTool(
    'write_doc',
    {
      title: 'Write to a doc',
      description:
        "Append or replace a doc's content with markdown. mode=append (default) adds to the end, or, with `after` (a passage on the page, as read_doc shows it without markdown syntax), right after the block holding it: the way to add a heading, paragraph or list mid-page without rewriting the page, so comments and everything else stay. A passage inside a list or panel puts the new blocks after the whole list or panel. To turn an existing paragraph into a heading, add the heading after the block before it, then delete the old text with edit_doc. mode=replace overwrites. Same markdown as create_doc — panels (`> [!NOTE]`), text colour and highlight (`<span style=\"color: red\">`, `<mark>`), `<u>` and `<small>`/`<big>` line sizes included, and `[[Doc title]]` / `[[doc id]]` links to other docs. To change part of a doc, use edit_doc instead: it changes only the passages you name. Use mode=replace only to rewrite the whole page: read_doc it, change that markdown and send all of it back — never rewrite from memory or from plain text, which drops formatting and links. Any [[link]] that matched no doc is listed back in unresolvedLinks. Changes appear when the doc is next opened. An edit to an existing page may come back as a suggestion instead: a person reviews it before it lands, and you get a review link — share it with whoever asked.",
      inputSchema: {
        id: z.string().describe('Document id'),
        markdown: z.string().describe('Markdown content'),
        mode: z.enum(['append', 'replace']).optional(),
        after: z.string().optional().describe('mode=append only: a passage on the page; the markdown goes right after its block'),
      },
    },
    async ({ id, markdown, mode, after }) => {
      try {
        const r = await api(`/docs/${encodeURIComponent(id)}/content`, {
          method: 'POST',
          body: { markdown, mode, after },
        });
        if (r?.suggested) return ok(suggestedMessage(r, PUBLIC) + notApplied(r));
        return ok(r?.unresolvedLinks ? { done: true, unresolvedLinks: r.unresolvedLinks } : 'Done.');
      } catch (e) {
        return fail(e);
      }
    }
  );

  server.registerTool(
    'edit_doc',
    {
      title: 'Edit part of a doc',
      description:
        "Change part of a doc without rewriting it: each edit replaces one exact passage (`find`) with `replace`, and nothing else on the page changes. Use this for any change to part of a page, and change only what you were asked to. `find` is the text as it reads on the page (as read_doc shows it, without markdown syntax such as ** or #) inside one block: a paragraph, heading, list item, code block or table cell. It must occur exactly once; if it occurs more than once, include more of the surrounding text, or pass `occurrence` (1 = first match, in page order) or `under` (a heading's text, to search only that heading's section). `replace` is plain text and takes the formatting of the text it replaces; an empty `replace` deletes the passage. Edits apply in order, each to the text the earlier ones left. If any find is missing or found more than once, or an edit would cut through someone else's pending suggestion, nothing is changed and the result lists which edits to fix. To add whole blocks, such as a new heading, use write_doc mode=append with `after` (mid-page, nothing else rewritten); to change formatting, write_doc. Works on pages that write_doc mode=replace refuses. To swap a picture, pass `image`: the uploaded image's /api/blob/<key> url (from upload_image or upload_attachment), with `find` naming the picture now on the page as read_doc shows it (its `![caption](/api/blob/...)` line or url) or by its caption; `replace` is then its new caption, empty to keep the caption. Nothing else on the page moves, and the picture's block id stays, so links into the page keep working. An edit to an existing page may come back as a suggestion instead: a person reviews it before it lands, and you get a review link — share it with whoever asked.",
      inputSchema: {
        id: z.string().describe('Document id'),
        edits: z
          .array(z.object({
            find: z.string().min(1).describe('The exact text to change, as it reads on the page, inside one block'),
            replace: z.string().describe('Its replacement, as plain text; empty deletes it'),
            occurrence: z.number().int().min(1).optional().describe('Which match to change when find occurs more than once: 1 = first, in page order'),
            under: z.string().optional().describe("A heading's text: search only that heading's section"),
            image: z.string().optional().describe("Swap a picture instead of text: the new image's /api/blob/<key> url; `find` names the picture on the page (its url or caption)"),
          }))
          .min(1)
          .max(100)
          .describe('The passages to change, applied in order'),
      },
    },
    async ({ id, edits }) => {
      try {
        const r = await api(`/docs/${encodeURIComponent(id)}/edits`, { method: 'POST', body: { edits } });
        if (r?.suggested) return ok(suggestedMessage(r, PUBLIC) + notApplied(r));
        return ok(`Done: ${r.applied} ${r.applied === 1 ? 'edit' : 'edits'} applied.${notApplied(r)}`);
      } catch (e) {
        return e.data?.notFound ? { isError: true, content: [{ type: 'text', text: editMissMessage(e.data) }] } : fail(e);
      }
    }
  );

  server.registerTool(
    'list_versions',
    {
      title: "List a doc's saved versions",
      description:
        "A page's history, newest first: each saved version's id, label (an autosave, 'Before replace' taken before a write_doc mode=replace, 'Before restore', or a name someone gave it), when it was saved and by whom. Use it with restore_version to undo a change to a page, including your own.",
      inputSchema: { id: z.string().describe('Document id') },
    },
    async ({ id }) => {
      try {
        return ok(await api(`/docs/${encodeURIComponent(id)}/versions`));
      } catch (e) {
        return fail(e);
      }
    }
  );

  server.registerTool(
    'restore_version',
    {
      title: 'Put a saved version of a doc back',
      description:
        "Roll a page back to one of its saved versions (ids from list_versions), in place: same page, same link, everything after that version undone. The page as it was just before is saved first as a 'Before restore' version, so this is itself undoable. To undo a change you made to a page, restore the version from just before it instead of rewriting the page. Needs edit access; an AI assistant or untrusted agent is refused.",
      inputSchema: {
        id: z.string().describe('Document id'),
        versionId: z.string().describe('Version id from list_versions'),
      },
    },
    async ({ id, versionId }) => {
      try {
        const r = await api(`/docs/${encodeURIComponent(id)}/versions/${encodeURIComponent(versionId)}/restore-in-place`, { method: 'POST' });
        return ok(`Restored. The page as it was before is version ${r.undoVersionId}; restore that to undo this.`);
      } catch (e) {
        return fail(e);
      }
    }
  );

  // A slide's body: the markdown subset a slide's text box can hold.
  const slideBody = z
    .string()
    .optional()
    .describe('Slide body as markdown: bullet/numbered lists (indent to nest), paragraphs, sub-headings (##), quotes, code. Inline **bold**, *italic*, `code`, links. Keep it to a few short bullets.');

  server.registerTool(
    'create_slides',
    {
      title: 'Create a slide deck',
      description:
        'Create a new page holding a slide deck: one 16:9 slide per entry, each a title and a markdown body, in order. Open the page and switch to Slides (or Present) to see it. Returns the page id and the slide ids. Add more with add_slide.',
      inputSchema: {
        title: z.string().describe('Page title'),
        slides: z
          .array(z.object({ title: z.string().describe('Slide title'), body: slideBody }))
          .min(1)
          .max(200)
          .describe('The slides, in presentation order'),
        visibility: z
          .enum(['team', 'private'])
          .optional()
          .describe('team (default) = whole workspace; private = only you'),
        spaceId: z.string().optional().describe('Space to create it in; defaults to General.'),
      },
    },
    async ({ title, slides, visibility, spaceId }) => {
      try {
        const doc = await api('/docs', { method: 'POST', body: { title, slides, visibility, spaceId } });
        const deck = await api(`/docs/${encodeURIComponent(doc.id)}/slides`);
        return ok({ id: doc.id, title: doc.title, visibility: doc.visibility, slides: deck.slides.map((s) => s.id) });
      } catch (e) {
        return fail(e);
      }
    }
  );

  server.registerTool(
    'add_slide',
    {
      title: 'Add a slide',
      description:
        "Add a slide to the end of a page's deck (a page with no slides gets its first). Returns the new slide's id.",
      inputSchema: {
        id: z.string().describe('Page id'),
        title: z.string().describe('Slide title'),
        body: slideBody,
      },
    },
    async ({ id, title, body }) => {
      try {
        const r = await api(`/docs/${encodeURIComponent(id)}/slides`, { method: 'POST', body: { title, body } });
        return ok({ slideId: r.id, slides: r.slides });
      } catch (e) {
        return fail(e);
      }
    }
  );

  server.registerTool(
    'list_slides',
    {
      title: 'List slides',
      description: "A page's slides in presentation order: id, title and body (markdown) of each.",
      inputSchema: { id: z.string().describe('Page id') },
    },
    async ({ id }) => {
      try {
        return ok((await api(`/docs/${encodeURIComponent(id)}/slides`)).slides);
      } catch (e) {
        return fail(e);
      }
    }
  );

  server.registerTool(
    'update_slide',
    {
      title: 'Update a slide',
      description:
        "Change a slide's title and/or body (slide ids from list_slides). A body replaces the slide's whole body; leave a field out to keep it.",
      inputSchema: {
        id: z.string().describe('Page id'),
        slideId: z.string().describe('Slide id'),
        title: z.string().optional().describe('New slide title'),
        body: slideBody,
      },
    },
    async ({ id, slideId, title, body }) => {
      try {
        await api(`/docs/${encodeURIComponent(id)}/slides/${encodeURIComponent(slideId)}`, {
          method: 'PATCH',
          body: { title, body },
        });
        return ok('Done.');
      } catch (e) {
        return fail(e);
      }
    }
  );

  server.registerTool(
    'comment_on_doc',
    {
      title: 'Comment on a doc',
      description: 'Add a comment to a doc. Use @username to mention and notify a member.',
      inputSchema: {
        id: z.string().describe('Document id'),
        body: z.string().describe('Comment text'),
      },
    },
    async ({ id, body }) => {
      try {
        const r = await api(`/docs/${encodeURIComponent(id)}/comments`, {
          method: 'POST',
          body: { body },
        });
        return ok({ commentId: r.id });
      } catch (e) {
        return fail(e);
      }
    }
  );

  server.registerTool(
    'read_comments',
    {
      title: 'Read a doc\'s comments',
      description:
        'The comment threads on a doc, oldest first. Each row carries the author, the body, the quoted text it is anchored to, whether it is resolved, `suggestion` when the comment proposes new text for the quote ({ text, status: pending | accepted | rejected }), and `parentId` — null for a thread root, otherwise the comment it replies to. Each voice note file carries its `transcript` ({ status, text }; pending means ask again shortly): act on what it says. Reach for this whenever you are told you were mentioned on a doc: the notification only says which doc, so the request itself lives here.',
      inputSchema: {
        id: z.string().describe('Document id'),
        includeResolved: z
          .boolean()
          .optional()
          .describe('Include resolved threads too (default false — resolved means handled)'),
      },
    },
    async ({ id, includeResolved }) => {
      try {
        const rows = await api(`/docs/${encodeURIComponent(id)}/comments`);
        const kept = (rows || []).filter((c) => includeResolved || !c.resolved);
        return ok(
          await Promise.all(kept.map(async (c) => ({
            id: c.id,
            author: c.author_name,
            body: commentText(c.body, c.attachments),
            files: await withTranscripts(c.attachments),
            quote: c.quote || null,
            suggestion: commentSuggestion(c),
            parentId: c.parent_id,
            resolved: c.resolved,
            createdAt: c.created_at,
          }))),
        );
      } catch (e) {
        return fail(e);
      }
    },
  );

  server.registerTool(
    'read_suggestions',
    {
      title: 'Read suggested changes to a doc',
      description:
        "The changes still waiting on a decision on a doc: `suggestions`, the inline suggestions marked on the page itself (Suggesting mode, and agents' and Ask AI's writes), in page order, each with its id, kind (insert, delete, replace, add, remove, type), the text before and after, its author, and via 'ai' for Ask AI; plus `drafts`, only while older whole-page drafts are still open (each with its changes, before and after). For a single passage someone proposed new text for, see `suggestion` on read_comments instead.",
      inputSchema: { id: z.string().describe('Document id') },
    },
    async ({ id }) => {
      try {
        // ── read_suggestions: inline cards on the live page, then any open legacy drafts ──
        const cards = await api(`/docs/${encodeURIComponent(id)}/inline-suggestions`);
        const suggestions = (cards || []).map((c) => ({
          id: c.id, kind: c.kind, before: c.before, after: c.after, author: c.author,
          ...(c.via ? { via: c.via } : {}), ...(c.ticked !== undefined ? { ticked: c.ticked, text: c.text } : {}),
        }));
        const drafts = [];
        for (const d of (await api(`/docs/${encodeURIComponent(id)}/suggestions`)) || []) {
          const full = await api(`/suggestions/${encodeURIComponent(d.id)}`);
          drafts.push({
            id: d.id,
            author: d.authorName,
            status: d.status,
            message: d.message || null,
            submittedAt: d.submittedAt || null,
            changes: (full.changes || []).map(agentChange),
            accepted: full.accepted,
            rejected: full.rejected,
          });
        }
        return ok({ suggestions, ...(drafts.length ? { drafts } : {}) });
      } catch (e) {
        return fail(e);
      }
    },
  );

  // A task's own thread, apart from its page's anchored comments, which
  // read_comments covers. Replies are one level deep: a parentId naming a reply
  // files the answer in that reply's thread, and its author is told.
  server.registerTool(
    'read_task_comments',
    {
      title: "Read a task's comments",
      description:
        "The comment thread on a task (the discussion under it on the board), oldest first. Each row carries the author, the body and `parentId` — null for a top-level comment, otherwise the top-level comment it replies to.",
      inputSchema: { taskId: z.string().describe('Task id') },
    },
    async ({ taskId }) => {
      try {
        const rows = await api(`/tasks/${encodeURIComponent(taskId)}/comments`);
        return ok(
          await Promise.all((rows || []).map(async (c) => ({
            id: c.id,
            author: c.author_name,
            body: commentText(c.body, c.attachments),
            files: await withTranscripts(c.attachments),
            parentId: c.parent_id,
            createdAt: c.created_at,
          }))),
        );
      } catch (e) {
        return fail(e);
      }
    },
  );

  server.registerTool(
    'comment_on_task',
    {
      title: 'Comment on a task',
      description:
        "Add a comment to a task's thread, or reply to one of its comments with `parentId`. Use @username to mention and notify a member.",
      inputSchema: {
        taskId: z.string().describe('Task id'),
        body: z.string().describe('Comment text'),
        parentId: z.string().optional().describe('Comment id to reply to (from read_task_comments)'),
      },
    },
    async ({ taskId, body, parentId }) => {
      try {
        const r = await api(`/tasks/${encodeURIComponent(taskId)}/comments`, {
          method: 'POST',
          body: { body, parentId },
        });
        return ok({ commentId: r.id, parentId: r.parent_id });
      } catch (e) {
        return fail(e);
      }
    },
  );

  server.registerTool(
    'set_visibility',
    {
      title: 'Set doc visibility',
      description: 'Set a doc to team (everyone) or private (only you). You must own the doc.',
      inputSchema: { id: z.string(), visibility: z.enum(['team', 'private']) },
    },
    async ({ id, visibility }) => {
      try {
        await api(`/docs/${encodeURIComponent(id)}/visibility`, {
          method: 'PUT',
          body: { visibility },
        });
        return ok(`Set to ${visibility}.`);
      } catch (e) {
        return fail(e);
      }
    }
  );

  server.registerTool(
    'add_tag',
    {
      title: 'Tag a doc',
      description: 'Attach a tag to a doc (creates the tag if it does not exist).',
      inputSchema: { id: z.string(), name: z.string().describe('Tag name') },
    },
    async ({ id, name }) => {
      try {
        await api(`/docs/${encodeURIComponent(id)}/tags`, { method: 'POST', body: { name } });
        return ok(`Tagged with "${name}".`);
      } catch (e) {
        return fail(e);
      }
    }
  );

  server.registerTool(
    'list_members',
    {
      title: 'List members',
      description:
        'List workspace members (name, username, email, role) — useful for @-mentions, and for the email share_doc needs.',
      inputSchema: {},
    },
    async () => {
      try {
        const rows = await api('/users');
        return ok(
          rows.map((u) => ({ name: u.name, username: u.username, email: u.email, role: u.role }))
        );
      } catch (e) {
        return fail(e);
      }
    }
  );

  server.registerTool(
    'list_folders',
    {
      title: 'List folders',
      description:
        'List the workspace folders (id, name, parent, how many docs are in each). Use this to find the folder id that move_doc needs.',
      inputSchema: {},
    },
    async () => {
      try {
        const rows = await api('/folders');
        return ok(
          rows.map((f) => ({
            id: f.id,
            name: f.name,
            parentId: f.parent_id,
            documents: f.document_count,
          }))
        );
      } catch (e) {
        return fail(e);
      }
    }
  );

  server.registerTool(
    'move_doc',
    {
      title: 'Move a doc to a folder',
      description:
        'Move a doc into a folder, or out to the top level. Get folder ids from list_folders.',
      inputSchema: {
        id: z.string().describe('Document id'),
        folderId: z
          .string()
          .nullable()
          .optional()
          .describe('Destination folder id; null or omitted moves it to the top level'),
      },
    },
    async ({ id, folderId }) => {
      try {
        await api(`/docs/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: { folderId: folderId ?? null },
        });
        return ok(folderId ? 'Moved.' : 'Moved to the top level.');
      } catch (e) {
        return fail(e);
      }
    }
  );

  server.registerTool(
    'link_docs',
    {
      title: 'Nest one doc under another',
      description:
        "Link an existing doc under another one: a reference to the child is appended to the parent's body, and the child then appears nested under it in the sidebar. The parent must have been opened at least once.",
      inputSchema: {
        parentId: z.string().describe('The doc that gains the reference'),
        childId: z.string().describe('The doc to nest under it'),
      },
    },
    async ({ parentId, childId }) => {
      try {
        const r = await api(`/docs/${encodeURIComponent(parentId)}/links`, {
          method: 'POST',
          body: { childId },
        });
        return ok(r?.already ? 'Already linked.' : 'Linked.');
      } catch (e) {
        return fail(e);
      }
    }
  );

  server.registerTool(
    'verify_doc',
    {
      title: 'Verify a doc',
      description:
        "Vouch that a page is accurate, so readers (and read_doc's `verification`) see Verified by you and the date. A page goes back to Needs review when its interval passes (`every`: 30, 90 or 180 days, or 0 for never; default 90) or when anyone other than the verifier edits it, and its owner is notified once. Calling it again re-verifies and resets the clock. `owner` (name, username or email) is who is responsible for keeping it right; it defaults to the verifier. `remove: true` takes the verification off. Only verify what you have actually checked: an AI assistant or an untrusted agent is refused, and a page you cannot edit is refused.",
      inputSchema: {
        id: z.string().describe('Document id'),
        every: z.union([z.literal(30), z.literal(90), z.literal(180), z.literal(0)]).optional().describe('Days between reviews; 0 = never. Default 90, or the page\'s current setting'),
        owner: z.string().optional().describe('Who keeps this page right: name, username or email. Default: you'),
        remove: z.boolean().optional().describe('Remove the verification instead'),
      },
    },
    async ({ id, every, owner, remove }) => {
      try {
        const path = `/docs/${encodeURIComponent(id)}/verify`;
        if (remove) return ok(await api(path, { method: 'DELETE' }));
        const ownerId = owner ? findPerson(await api('/users'), owner).id : undefined;
        return ok(await api(path, { method: 'PUT', body: { every, ownerId } }));
      } catch (e) {
        return fail(e);
      }
    },
  );

  server.registerTool(
    'share_doc',
    {
      title: 'Share a doc with a teammate',
      description:
        'Grant a workspace member editor access to a doc by their email. You must own the doc, and they must have signed in at least once. Use list_members to find the email.',
      inputSchema: {
        id: z.string().describe('Document id'),
        email: z.string().describe("The member's email address"),
      },
    },
    async ({ id, email }) => {
      try {
        await api(`/docs/${encodeURIComponent(id)}/share`, { method: 'POST', body: { email } });
        return ok(`Shared with ${email}.`);
      } catch (e) {
        return fail(e);
      }
    }
  );

  // ── the task board ────────────────────────────────────────────────────────
  // Boards ("projects") live in the same workspace as the documents, and a task
  // usually has a page behind it (`doc_id`) — which is why a task links to its
  // page when it has one and to the board when it does not.
  //
  // Everything here goes through the same REST routes the app uses, so a tool
  // can never reach further than the caller's own token already does.

  const SPRINT_STATES = ['planned', 'active', 'done'];
  const DATE = /^\d{4}-\d{2}-\d{2}$/;

  const dayOf = (d) => d.toISOString().slice(0, 10);
  const dueDay = (t) => (t.due_at ? String(t.due_at).slice(0, 10) : null);

  // A task due today is NOT overdue. That is how the board counts it
  // (`due_at < current_date`), and a tool that disagreed with the page it links
  // to would turn every number into an argument.
  const isOverdue = (t, today) => {
    const d = dueDay(t);
    return d !== null && d < today;
  };
  const isDueWithin = (t, days, today) => {
    const d = dueDay(t);
    if (d === null) return false;
    const edge = new Date(`${today}T00:00:00Z`);
    edge.setUTCDate(edge.getUTCDate() + days);
    return d <= dayOf(edge);
  };

  const checkDate = (label, value) => {
    if (value && !DATE.test(value)) throw new Error(`${label} must be YYYY-MM-DD, got "${value}"`);
  };

  const taskUrl = (t) => (t.doc_id ? `${PUBLIC}/d/${t.doc_id}` : `${PUBLIC}/db/${t.project_id}`);

  /**
   * One resolver for a whole result set: property definitions are per board and
   * person values are workspace-wide, so both are fetched once here rather than
   * once per row. Failures degrade to "no custom fields" rather than failing
   * the listing — a board whose props cannot be read is still a board whose
   * tasks somebody asked for.
   */
  async function propRenderer(rows) {
    const boards = [...new Set(rows.map((t) => t.project_id).filter(Boolean))];
    const defs = new Map();
    await Promise.all(
      boards.map(async (id) => {
        try {
          for (const p of await api(`/projects/${encodeURIComponent(id)}/props`)) {
            defs.set(p.id, p);
          }
        } catch {
          /* a board without readable props simply contributes none */
        }
      }),
    );
    let peopleById = new Map();
    if ([...defs.values()].some((p) => p.type === 'person')) {
      try {
        peopleById = new Map(
          (await api('/users')).map((u) => [u.id, u.name || u.username || u.email]),
        );
      } catch {
        /* names fall back to ids */
      }
    }
    return (task) => {
      const out = {};
      for (const [propId, raw] of Object.entries(task.props || {})) {
        const def = defs.get(propId);
        if (!def) continue;
        const value = renderPropValue(def, raw, peopleById);
        if (value !== null) out[def.label] = value;
      }
      return Object.keys(out).length ? out : undefined;
    };
  }

  const taskRow = (t, fields) => ({
    id: t.id,
    title: t.title,
    status: t.status,
    kind: t.kind,
    project: t.project_name,
    assignees: (t.assignees || []).map((a) => a.name).filter(Boolean),
    due: dueDay(t),
    kind: t.kind,
    docId: t.doc_id,
    tags: t.tags || [],
    points: t.points,
    estimateH: t.estimate_h ?? null,
    repeats: t.repeat_rule ?? null,
    sprintId: t.sprint_id,
    parentId: t.parent_id ?? null,
    blockedBy: t.deps || [],
    /** The board's own columns — Assignor, Reviewer, Priority — when it has any. */
    ...(fields ? { fields } : {}),
    url: taskUrl(t),
  });

  /**
   * Find a member by whatever the caller had to hand — id, email, username or
   * name. An ambiguous match is an error rather than a guess: assigning work to
   * the wrong person is worse than asking again.
   */
  function findPerson(all, who) {
    const q = String(who).trim().toLowerCase();
    const exact = all.find(
      (u) => u.id === who || (u.email || '').toLowerCase() === q || (u.username || '').toLowerCase() === q,
    );
    if (exact) return exact;
    const named = all.filter((u) => (u.name || '').toLowerCase().includes(q));
    if (named.length === 1) return named[0];
    if (named.length > 1) {
      throw new Error(`"${who}" matches ${named.map((u) => u.email).join(', ')} — use one of those emails.`);
    }
    throw new Error(`No workspace member matches "${who}". Use list_members to see them.`);
  }

  function pickBoard(all, which) {
    const q = String(which).trim().toLowerCase();
    const byId = all.find((p) => p.id === which);
    if (byId) return byId;
    const named = all.filter((p) => (p.name || '').toLowerCase().includes(q));
    if (named.length === 1) return named[0];
    if (named.length > 1) throw new Error(`"${which}" matches ${named.map((p) => p.name).join(', ')}.`);
    throw new Error(`No board called "${which}". Known boards: ${all.map((p) => p.name).join(', ')}.`);
  }

  /**
   * The board, refusing the one kind that cannot hold work.
   *
   * Archived boards need no check here: /api/projects leaves them out, so
   * findBoard cannot return one in the first place.
   */
  function workBoard(project) {
    if (project.mode === 'data') {
      throw new Error(`"${project.name}" is a data table, not a work board — a task there would never appear in list_tasks.`);
    }
    return project;
  }

  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  const findBoard = async (which) => pickBoard(await api('/projects'), which);

  /**
   * Task types are per board. An unknown one is silently replaced with 'task' by
   * the server, so a bug filed with a typo would quietly become an ordinary task
   * and nobody would know to look for it.
   */
  async function checkKind(board, kind) {
    const kinds = await api(`/projects/${encodeURIComponent(board.id)}/kinds`);
    if (!kinds.some((k) => k.key === kind)) {
      throw new Error(`"${board.name}" has no task type "${kind}". It has: ${kinds.map((k) => k.key).join(', ')}.`);
    }
  }

  /**
   * A task carries its detail on a page of its own, not in a description column.
   * The page is created on demand and hidden from the sidebar — it belongs to
   * the row and is reached through it.
   */
  async function writeTaskPage(task, markdown) {
    const { docId } = await api(`/tasks/${encodeURIComponent(task.id)}/page`, { method: 'POST' });
    await api(`/docs/${encodeURIComponent(docId)}/content`, {
      method: 'POST',
      body: { markdown, mode: 'replace' },
    });
    return docId;
  }

  /** Resolve people-ish strings to ids, for assigning a task. */
  /**
   * A board's own columns — Reviewer, Priority, Assignor — given by label, as
   * stored values. People resolve the way assignees do; a select takes an
   * option's label. Anything that can't be set (a formula, a rollup, a
   * relation, files) or doesn't exist is an error naming what does.
   */
  async function fieldsToProps(boardId, fields) {
    if (fields === undefined) return undefined;
    const defs = (await api(`/projects/${encodeURIComponent(boardId)}/props`)).filter((p) => !p.is_inverse);
    let users = null;
    const out = {};
    for (const [key, value] of Object.entries(fields)) {
      const q = key.trim().toLowerCase();
      const def = defs.find((p) => p.id === key) || defs.find((p) => (p.label || '').trim().toLowerCase() === q);
      if (!def) {
        const names = defs.filter((p) => SETTABLE_FIELD_TYPES.has(p.type)).map((p) => p.label);
        throw new Error(`This board has no field "${key}". Its fields: ${names.join(', ') || 'none'}.`);
      }
      if (!SETTABLE_FIELD_TYPES.has(def.type)) throw new Error(`"${def.label}" is a ${def.type} field and can't be set here.`);
      if (value === null || (Array.isArray(value) && !value.length)) { out[def.id] = null; continue; }
      const list = Array.isArray(value) ? value : [value];
      if (def.type === 'person') {
        users ??= await api('/users');
        out[def.id] = list.map((w) => findPerson(users, String(w)).id);
      } else if (def.type === 'select' || def.type === 'multi_select') {
        const ids = list.map((v) => {
          const want = String(v).trim().toLowerCase();
          const opt = (def.options || []).find((o) => o.id === v || (o.label || '').trim().toLowerCase() === want);
          if (!opt) throw new Error(`"${v}" is not an option of ${def.label}. Options: ${(def.options || []).map((o) => o.label).join(', ')}.`);
          return opt.id;
        });
        out[def.id] = def.type === 'select' ? ids[0] : ids;
      } else if (def.type === 'date') {
        checkDate(def.label, String(value));
        out[def.id] = String(value);
      } else {
        out[def.id] = value;
      }
    }
    return out;
  }

  async function assigneeIds(who) {
    if (who === undefined) return undefined;
    const all = await api('/users');
    return who.map((w) => findPerson(all, w).id);
  }

  server.registerTool(
    'list_boards',
    {
      title: 'List task boards',
      description:
        'The task boards, with how many tasks each holds, how many are done and how many are overdue. Archived boards are left out. Every task tool accepts a board by name, so this is mostly for "what boards are there".',
      inputSchema: { spaceId: z.string().optional().describe('Only items in this space (id from list_spaces).'), },
    },
    async ({ spaceId }) => {
      try {
        // The route already leaves archived boards out.
        const rows = await api('/projects');
        return ok(
          rows.filter((p) => !spaceId || p.space_id === spaceId).map((p) => ({
            id: p.id,
            space_id: p.space_id,
            name: p.name,
            mode: p.mode,
            tasks: p.total,
            done: p.done,
            overdue: p.overdue,
            url: `${PUBLIC}/db/${p.id}`,
          })),
        );
      } catch (e) {
        return fail(e);
      }
    },
  );

  server.registerTool(
    'create_board',
    {
      title: 'Create a task board',
      description:
        'Create a board. mode=tasks (default) is a board of work; mode=data is a plain table of rows and never appears in list_tasks.',
      inputSchema: {
        name: z.string(),
        icon: z.string().optional().describe('A single emoji; defaults to 📋'),
        mode: z.enum(['tasks', 'data']).optional(),
        spaceId: z.string().optional().describe('Space to create it in; defaults to General.'),
      },
    },
    async ({ name, icon, mode, spaceId }) => {
      try {
        const p = await api('/projects', { method: 'POST', body: { name, icon, mode, spaceId } });
        return ok({ id: p.id, name: p.name, mode: p.mode, url: `${PUBLIC}/db/${p.id}` });
      } catch (e) {
        return fail(e);
      }
    },
  );

  server.registerTool(
    'archive_board',
    {
      title: 'Archive or restore a board',
      description:
        'Archive a board, or bring one back. Archiving hides it and its work without deleting anything — there is no hard delete for a board. Archiving takes a name or an id; RESTORING takes the id, because an archived board is not listed anywhere to be found by name. Its id is the last part of its /db/<id> address.',
      inputSchema: {
        board: z.string().describe('Board name or id — an id is required to restore'),
        archived: z.boolean().optional().describe('Default true; false restores it'),
      },
    },
    async ({ board, archived }) => {
      try {
        // /api/projects returns only live boards, so an archived one cannot be
        // looked up by name at all — a bare id is passed straight through.
        const found = UUID.test(board) ? null : pickBoard(await api('/projects'), board);
        const id = found ? found.id : board;
        await api(`/projects/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: { archived: archived !== false },
        });
        const label = found ? `"${found.name}"` : id;
        return ok(archived === false ? `Restored ${label}.` : `Archived ${label}.`);
      } catch (e) {
        return fail(e);
      }
    },
  );

  server.registerTool(
    'list_tasks',
    {
      title: 'List tasks',
      description:
        "The team's work. Every filter is optional and they combine; by default you get everything that is not done, earliest deadline first. `assignee` takes a name, username or email (or \"unassigned\"); `board` takes a board name or id. Each row carries the id that update_task needs.",
      inputSchema: {
        assignee: z.string().optional().describe('Name, username or email — or "unassigned"'),
        board: z.string().optional().describe('Board name or id'),
        status: z.enum(STATUSES).optional(),
        includeDone: z.boolean().optional().describe('Default false — done, approved and discarded work is left out'),
        overdue: z.boolean().optional().describe('Only tasks whose due date has passed'),
        dueWithinDays: z.number().optional().describe('Only tasks due within this many days; late ones count'),
        search: z.string().optional().describe('Match against the title'),
        tag: z.string().optional().describe("Only tasks carrying this tag — a task's tags are the tags on its page"),
        limit: z.number().optional().describe('Default 50'),
      },
    },
    async ({ assignee, board, status, includeDone, overdue, dueWithinDays, search, tag, limit }) => {
      try {
        // The query parameters this route documents are unreachable — a second
        // handler for GET /api/tasks is registered ahead of them and answers
        // first — so the filtering happens here. That route also caps at 1000
        // rows, which is the real ceiling on this approach.
        const { tasks } = await api('/tasks?spaces=all');
        let rows = tasks;

        if (assignee) {
          if (assignee.trim().toLowerCase() === 'unassigned') {
            rows = rows.filter((t) => !(t.assignees || []).length);
          } else {
            const who = findPerson(await api('/users'), assignee);
            rows = rows.filter((t) => (t.assignees || []).some((a) => a.id === who.id));
          }
        }
        if (board) {
          const found = await findBoard(board);
          rows = rows.filter((t) => t.project_id === found.id);
        }
        if (status) rows = rows.filter((t) => t.status === status);
        else if (!includeDone) rows = rows.filter((t) => !CLOSED.includes(t.status));

        if (search) {
          const q = search.toLowerCase();
          rows = rows.filter((t) => (t.title || '').toLowerCase().includes(q));
        }
        if (tag) {
          const q = tag.toLowerCase();
          rows = rows.filter((t) => (t.tags || []).some((x) => String(x).toLowerCase() === q));
        }

        // The caller's today, not the server's: "overdue" is a claim about
        // somebody's calendar, and a tool that answers from the container's
        // zone disagrees with the board the answer links to.
        const today = dayIn(zone);
        if (dueWithinDays !== undefined) rows = rows.filter((t) => isDueWithin(t, dueWithinDays, today));
        if (overdue) rows = rows.filter((t) => isOverdue(t, today));

        rows = [...rows].sort((a, b) => (dueDay(a) || '9999').localeCompare(dueDay(b) || '9999'));
        const shown = rows.slice(0, limit ?? 50);
        const fieldsFor = await propRenderer(shown);
        return ok({
          count: rows.length,
          tasks: shown.map((t) => taskRow(t, fieldsFor(t))),
        });
      } catch (e) {
        return fail(e);
      }
    },
  );

  server.registerTool(
    'chart_tasks',
    {
      title: 'Chart a board',
      description:
        "Count (or sum, or average) one board's tasks grouped by one field — the numbers a chart view draws, counted by the server. `groupBy` is status, assignee, type, sprint, or a date (created, due, done) bucketed by `unit`. A task on two people counts once for each. Returns buckets largest first (dates in order), keyed by status / type key, person name, sprint name or bucket start date; '' is \"not set\" and \"Other\" folds in everything past twenty buckets.",
      inputSchema: {
        board: z.string().describe('Board name or id'),
        groupBy: z.enum(['status', 'assignee', 'type', 'sprint', 'created', 'due', 'done']).optional().describe('Default status'),
        unit: z.enum(['day', 'week', 'month']).optional().describe('For a date groupBy; default week'),
        measure: z.enum(['count', 'sum', 'avg']).optional().describe('Default count'),
        of: z.enum(['points', 'priority', 'progress', 'estimate']).optional().describe('The number a sum or average reads'),
      },
    },
    async ({ board, groupBy, unit, measure, of }) => {
      try {
        if (measure && measure !== 'count' && !of) throw new Error(`A ${measure === 'avg' ? 'average' : 'sum'} needs \`of\`: points, priority, progress or estimate.`);
        const found = await findBoard(board);
        const X = { status: 'status', assignee: 'assignee_id', type: 'kind', sprint: 'sprint_id', created: 'created_at', due: 'due_at', done: 'done_at' };
        const OF = { points: 'points', priority: 'priority', progress: 'progress', estimate: 'estimate_h' };
        const x = X[groupBy ?? 'status'];
        const data = await api(`/projects/${encodeURIComponent(found.id)}/chart`, {
          method: 'POST',
          body: { chart: { type: 'bar', x, unit, measure: of ? measure ?? 'sum' : 'count', of: of ? OF[of] : null } },
        });
        // Ids mean nothing to a reader; the names the board shows do.
        const names = x === 'assignee_id'
          ? new Map((await api('/users')).map((u) => [u.id, u.name || u.username]))
          : x === 'sprint_id'
            ? new Map((await api(`/projects/${encodeURIComponent(found.id)}/sprints`)).map((s) => [s.id, s.name]))
            : new Map();
        return ok({
          board: found.name,
          tasks: data.tasks,
          buckets: data.buckets.map((b) => ({ key: b.key === '__other__' ? 'Other' : names.get(b.key) ?? b.key, value: b.value })),
        });
      } catch (e) {
        return fail(e);
      }
    },
  );

  server.registerTool(
    'create_task',
    {
      title: 'Create a task',
      description:
        'Add a task to a board. `board` is a board name or id; `assignees` are names, usernames or emails, and everyone named is notified. Dates are YYYY-MM-DD. To tag it, call add_tag with the `docId` this returns — a task carries the tags of its own page rather than a second set of its own, and list_tasks can then filter on `tag`.',
      inputSchema: {
        board: z.string().describe('Board name or id'),
        title: z.string(),
        assignees: z.array(z.string()).optional().describe('Names, usernames or emails'),
        status: z.enum(STATUSES).optional().describe('Default todo'),
        dueAt: z.string().optional().describe('YYYY-MM-DD'),
        startAt: z.string().optional().describe('YYYY-MM-DD'),
        points: z.number().optional(),
        estimateH: z.number().optional().describe('Hours of work, to one decimal. Points size a sprint; this sizes a week'),
        repeatRule: z.enum(REPEAT_RULES).optional().describe('Finishing it creates the next occurrence'),
        priority: z.number().optional(),
        milestone: z.boolean().optional(),
        kind: z.string().optional().describe("Task type — 'task' (default), 'bug', 'story', 'epic'; see list_task_kinds"),
        body: z.string().optional().describe('Markdown written onto the task\'s own page — where the detail goes, since a task has no description field'),
        sprintId: z.string().optional().describe('From list_sprints; must be a sprint on this board'),
        docId: z.string().optional().describe('Write the task on an existing page instead of a new one'),
        parentId: z.string().optional().describe('The task this one sits under, by id or key ("DE-4"). It must be on the same board and of a type that can hold tasks — an Epic by default; see list_task_kinds'),
        fields: fieldsInput,
      },
    },
    async (args) => {
      try {
        checkDate('dueAt', args.dueAt);
        checkDate('startAt', args.startAt);
        const board = workBoard(await findBoard(args.board));
        if (args.kind) await checkKind(board, args.kind);
        const created = await api('/tasks', {
          method: 'POST',
          body: {
            projectId: board.id,
            title: args.title,
            status: args.status,
            dueAt: args.dueAt,
            startAt: args.startAt,
            points: args.points,
            estimateH: args.estimateH,
            repeatRule: args.repeatRule,
            priority: args.priority,
            milestone: args.milestone,
            kind: args.kind,
            sprintId: args.sprintId,
            docId: args.docId,
            parentId: args.parentId,
            assigneeIds: await assigneeIds(args.assignees),
            props: await fieldsToProps(board.id, args.fields),
          },
        });
        const docId = args.body ? await writeTaskPage(created, args.body) : created.doc_id;
        // Echo the board's own columns, so a Reviewer just set is confirmed by name.
        const fieldsOf = args.fields ? await propRenderer([created]) : null;
        return ok({ ...taskRow(created, fieldsOf?.(created)), docId, board: board.name });
      } catch (e) {
        return fail(e);
      }
    },
  );

  server.registerTool(
    'update_task',
    {
      title: 'Update a task',
      description:
        'Change a task: move it between todo/doing/review/approved/done/discarded, retitle it, reassign it, set or clear a date, record progress, move it into a sprint, or set the board\'s own columns (e.g. several Reviewers) through `fields`. Only the fields you pass change. Pass assignees: [] to unassign everyone, dueAt: null to clear the date, sprintId: null to send it back to the backlog.',
      inputSchema: {
        id: z.string().describe('Task id from list_tasks'),
        title: z.string().optional(),
        status: z.enum(STATUSES).optional(),
        assignees: z.array(z.string()).optional().describe('Replaces the current set; [] unassigns'),
        dueAt: z.string().nullable().optional().describe('YYYY-MM-DD, or null to clear'),
        startAt: z.string().nullable().optional().describe('YYYY-MM-DD, or null to clear'),
        progress: z.number().optional().describe('0-100'),
        points: z.number().nullable().optional(),
        estimateH: z.number().nullable().optional().describe('Hours of work; null clears it'),
        repeatRule: z.enum(REPEAT_RULES).nullable().optional().describe('null stops it repeating'),
        priority: z.number().optional(),
        milestone: z.boolean().optional(),
        kind: z.string().optional().describe("Task type — 'task', 'bug', 'story', 'epic'; see list_task_kinds"),
        sprintId: z.string().nullable().optional().describe('null returns it to the backlog'),
        parentId: z.string().nullable().optional().describe('Put it under another task, by id or key ("DE-4") — same board, a type that can hold tasks (an Epic by default). null takes it out'),
        fields: fieldsInput,
      },
    },
    async (args) => {
      try {
        checkDate('dueAt', args.dueAt);
        checkDate('startAt', args.startAt);
        // Only send what was asked for: the route treats an absent key as "leave
        // it alone" and a null as "clear it".
        const body = {};
        for (const key of ['title', 'status', 'dueAt', 'startAt', 'progress', 'points', 'estimateH', 'repeatRule', 'priority', 'milestone', 'kind', 'sprintId', 'parentId']) {
          if (args[key] !== undefined) body[key] = args[key];
        }
        if (args.assignees !== undefined) body.assigneeIds = await assigneeIds(args.assignees);
        if (args.fields !== undefined) {
          // Only the fields named change; the route merges them into the row.
          const task = await api(`/tasks/${encodeURIComponent(args.id)}`);
          body.props = await fieldsToProps(task.project_id, args.fields);
        }
        if (!Object.keys(body).length) throw new Error('Nothing to change — pass at least one field.');
        const updated = await api(`/tasks/${encodeURIComponent(args.id)}`, { method: 'PATCH', body });
        const fieldsOf = args.fields ? await propRenderer([updated]) : null;
        return ok(taskRow(updated, fieldsOf?.(updated)));
      } catch (e) {
        return fail(e);
      }
    },
  );

  server.registerTool(
    'delete_task',
    {
      title: 'Delete a task',
      description:
        "Move a task to the trash, along with the page it was written on. It is recoverable from the workspace's trash, but this tool cannot bring it back — say what you are deleting before you do.",
      inputSchema: { id: z.string().describe('Task id from list_tasks') },
    },
    async ({ id }) => {
      try {
        await api(`/tasks/${encodeURIComponent(id)}`, { method: 'DELETE' });
        return ok('Moved to the trash.');
      } catch (e) {
        return fail(e);
      }
    },
  );

  server.registerTool(
    'list_task_kinds',
    {
      title: "List a board's task types",
      description:
        "The task types a board accepts — task, bug, story, epic by default, but they are per board and can be renamed or added to. These are the keys create_task and update_task take as `kind`.",
      inputSchema: { board: z.string().describe('Board name or id') },
    },
    async ({ board }) => {
      try {
        const found = await findBoard(board);
        const kinds = await api(`/projects/${encodeURIComponent(found.id)}/kinds`);
        return ok(kinds.map((k) => ({ key: k.key, label: k.label, isGroup: k.is_group })));
      } catch (e) {
        return fail(e);
      }
    },
  );

  server.registerTool(
    'list_sprints',
    {
      title: "List a board's sprints",
      description:
        'The sprints on a board, newest state first, each with its task and point totals. A sprint is planned, active or done; a board has at most one active sprint.',
      inputSchema: { board: z.string().describe('Board name or id') },
    },
    async ({ board }) => {
      try {
        const found = await findBoard(board);
        const rows = await api(`/projects/${encodeURIComponent(found.id)}/sprints`);
        return ok(
          rows.map((s) => ({
            id: s.id,
            name: s.name,
            state: s.state,
            start: s.start_at ? String(s.start_at).slice(0, 10) : null,
            end: s.end_at ? String(s.end_at).slice(0, 10) : null,
            tasks: s.total,
            done: s.done,
            points: s.points,
            pointsDone: s.points_done,
          })),
        );
      } catch (e) {
        return fail(e);
      }
    },
  );

  server.registerTool(
    'create_sprint',
    {
      title: 'Create a sprint',
      description: 'Add a sprint to a board. It starts in the planned state; use update_sprint to begin it.',
      inputSchema: {
        board: z.string().describe('Board name or id'),
        name: z.string(),
        startAt: z.string().optional().describe('YYYY-MM-DD'),
        endAt: z.string().optional().describe('YYYY-MM-DD'),
      },
    },
    async ({ board, name, startAt, endAt }) => {
      try {
        checkDate('startAt', startAt);
        checkDate('endAt', endAt);
        const found = workBoard(await findBoard(board));
        const s = await api(`/projects/${encodeURIComponent(found.id)}/sprints`, {
          method: 'POST',
          body: { name, startAt, endAt },
        });
        return ok({ id: s.id, name: s.name, state: s.state, board: found.name });
      } catch (e) {
        return fail(e);
      }
    },
  );

  server.registerTool(
    'update_sprint',
    {
      title: 'Update a sprint',
      description:
        "Rename a sprint, move its dates, or change its state. Starting one (state: active) parks whichever sprint on that board was active. Completing one (state: done) returns its unfinished work to the backlog — that is the app's behaviour, not this tool's, and it cannot be undone by setting the state back.",
      inputSchema: {
        id: z.string().describe('Sprint id from list_sprints'),
        name: z.string().optional(),
        startAt: z.string().optional().describe('YYYY-MM-DD'),
        endAt: z.string().optional().describe('YYYY-MM-DD'),
        state: z.enum(SPRINT_STATES).optional(),
      },
    },
    async ({ id, name, startAt, endAt, state }) => {
      try {
        checkDate('startAt', startAt);
        checkDate('endAt', endAt);
        const body = {};
        if (name !== undefined) body.name = name;
        if (startAt !== undefined) body.startAt = startAt;
        if (endAt !== undefined) body.endAt = endAt;
        if (state !== undefined) body.state = state;
        if (!Object.keys(body).length) throw new Error('Nothing to change — pass at least one field.');
        const s = await api(`/sprints/${encodeURIComponent(id)}`, { method: 'PATCH', body });
        return ok({ id: s.id, name: s.name, state: s.state });
      } catch (e) {
        return fail(e);
      }
    },
  );

  server.registerTool(
    'delete_sprint',
    {
      title: 'Delete a sprint',
      description:
        'Remove a sprint. Its tasks are not deleted — they return to the backlog. Unlike a task, a sprint does not go to the trash, so this one is final.',
      inputSchema: { id: z.string().describe('Sprint id from list_sprints') },
    },
    async ({ id }) => {
      try {
        await api(`/sprints/${encodeURIComponent(id)}`, { method: 'DELETE' });
        return ok('Deleted; its tasks went back to the backlog.');
      } catch (e) {
        return fail(e);
      }
    },
  );

  server.registerTool(
    'add_task_dependency',
    {
      title: 'Make one task wait for another',
      description:
        'Record that a task is blocked by another one. A dependency that would close a loop is refused by the server. Both ids come from list_tasks.',
      inputSchema: {
        id: z.string().describe('The task that waits'),
        dependsOn: z.string().describe('The task it waits for'),
      },
    },
    async ({ id, dependsOn }) => {
      try {
        await api(`/tasks/${encodeURIComponent(id)}/deps`, { method: 'POST', body: { dependsOn } });
        return ok('Linked.');
      } catch (e) {
        return fail(e);
      }
    },
  );

  server.registerTool(
    'remove_task_dependency',
    {
      title: 'Remove a dependency',
      description: 'Drop the link that made one task wait for another.',
      inputSchema: {
        id: z.string().describe('The task that was waiting'),
        dependsOn: z.string().describe('The task it was waiting for'),
      },
    },
    async ({ id, dependsOn }) => {
      try {
        await api(`/tasks/${encodeURIComponent(id)}/deps/${encodeURIComponent(dependsOn)}`, { method: 'DELETE' });
        return ok('Unlinked.');
      } catch (e) {
        return fail(e);
      }
    },
  );

  // ── comments: close / reopen a thread ──
  const setResolved = (resolved) => async ({ commentId }) => {
    try {
      await api(`/comments/${encodeURIComponent(commentId)}/resolve`, { method: 'POST', body: { resolved } });
      return ok(resolved ? 'Resolved.' : 'Reopened.');
    } catch (e) {
      return fail(e);
    }
  };

  server.registerTool(
    'resolve_comment',
    {
      title: 'Resolve a comment thread',
      description:
        "Mark a comment thread on a page as resolved (handled), with its replies. Take the id from read_comments. The server decides who may: the thread's author, or anyone who can edit the page. This does not change the page. A suggestion card is decided by accepting or rejecting it, not by this.",
      inputSchema: { commentId: z.string().describe('Id of the thread root, from read_comments') },
    },
    setResolved(true),
  );

  server.registerTool(
    'reopen_comment',
    {
      title: 'Reopen a comment thread',
      description:
        'Reopen a resolved comment thread (with its replies). Use read_comments with includeResolved to find it. Same permission as resolve_comment.',
      inputSchema: { commentId: z.string().describe('Id of the thread root, from read_comments') },
    },
    setResolved(false),
  );

  // ── trash: never a hard delete ──
  server.registerTool(
    'delete_doc',
    {
      title: 'Move a doc to the trash',
      description:
        'Move a page to the trash, where it stays recoverable (restore_doc, or the Trash in the app) until the retention window passes. It is never a permanent delete, and there is no tool for that. Works only where you could delete the page in the app (you can edit it). Its sub-pages move to the top level. An AI assistant or an untrusted agent account is refused: removing a page is not a suggestion a person can review.',
      inputSchema: { id: z.string().describe('Document id') },
    },
    async ({ id }) => {
      try {
        await api(`/docs/${encodeURIComponent(id)}`, { method: 'DELETE' });
        return ok('Moved to the trash. restore_doc brings it back.');
      } catch (e) {
        return fail(e);
      }
    },
  );

  server.registerTool(
    'restore_doc',
    {
      title: 'Restore a doc from the trash',
      description: 'Bring a trashed page back (ids from list_trash). Allowed for anyone who could have deleted it.',
      inputSchema: { id: z.string().describe('Document id') },
    },
    async ({ id }) => {
      try {
        await api(`/docs/${encodeURIComponent(id)}/restore`, { method: 'POST' });
        return ok('Restored.');
      } catch (e) {
        return fail(e);
      }
    },
  );

  server.registerTool(
    'list_trash',
    {
      title: 'List the trash',
      description: 'Pages in the trash that you could see, newest first: id, title, when deleted and when they will be purged for good.',
      inputSchema: {},
    },
    async () => {
      try {
        const t = await api('/docs/trash');
        return ok({
          retentionDays: t.retentionDays,
          pages: (t.rows || []).map((r) => ({ id: r.id, title: r.title, deletedAt: r.deleted_at, purgeAt: r.purge_at })),
        });
      } catch (e) {
        return fail(e);
      }
    },
  );

  server.registerTool(
    'upload_attachment',
    {
      title: 'Attach a file to a doc',
      description:
        `Upload a file (base64 \`contentBase64\`, up to ${MAX_ATTACHMENT_BYTES / 1048576} MB) and add it at the end of a page: an image (png, jpeg, gif, webp, svg) shows as a picture, a video (a filename ending .mp4, .m4v, .mov, .webm or .ogv) as a player in the page, any other file as a download link. A page can also show a video already uploaded with PUT /api/blob: put \`[clip.mp4](/api/blob/<key>?name=clip.mp4)\` on a line of its own. It is added exactly like write_doc mode=append, so on an existing page an AI assistant's or untrusted agent's attachment comes back as a suggestion for a person to review, with a link. The file itself is stored either way; an unreferenced one is cleaned up later.`,
      inputSchema: {
        id: z.string().describe('Document id'),
        filename: z.string().min(1).max(200).describe('File name, e.g. diagram.png'),
        mime: z.string().describe('Media type, e.g. image/png or application/pdf'),
        contentBase64: z.string().describe('The file, base64 encoded'),
      },
    },
    async ({ id, filename, mime, contentBase64 }) => {
      try {
        const bytes = decodeAttachment(contentBase64);
        const key = createHash('sha256').update(bytes).digest('hex');
        await api(`/blob/${key}`, { method: 'PUT', raw: bytes, headers: { 'Content-Type': String(mime).split(';')[0].trim().toLowerCase() || 'application/octet-stream' } });
        const r = await api(`/docs/${encodeURIComponent(id)}/content`, {
          method: 'POST',
          body: { markdown: attachmentMarkdown(key, filename, mime), mode: 'append' },
        });
        if (r?.suggested) return ok(suggestedMessage(r, PUBLIC) + notApplied(r));
        return ok('Done.');
      } catch (e) {
        return fail(e);
      }
    },
  );

  server.registerTool(
    'workspace_overview',
    {
      title: 'Workspace overview',
      description:
        "The home dashboard as data: counts across the workspace, the caller's own tasks bucketed by urgency, recently touched documents, recent activity and the boards. One call when the question is \"what is going on\" rather than a specific lookup.",
      inputSchema: {},
    },
    async () => {
      try {
        return ok(await api('/home'));
      } catch (e) {
        return fail(e);
      }
    },
  );


  server.registerTool(
    'list_drive_files',
    {
      title: 'List Drive files',
      description:
        "Files in the workspace's connected Google shared drive, newest change first, folders before files. Filter by name, by folder, or by `since` to see what changed recently. Each file has its Drive link and who last changed it.",
      inputSchema: {
        query: z.string().optional().describe('Part of the file name'),
        folderId: z.string().optional().describe('Only files directly inside this folder (a folder id from an earlier result)'),
        since: z.string().optional().describe('Only files changed at or after this date or timestamp, e.g. 2026-10-14'),
        limit: z.number().int().min(1).max(500).optional().describe('Default 50'),
      },
    },
    async ({ query, folderId, since, limit }) => {
      try {
        const qs = new URLSearchParams();
        if (query) qs.set('q', query);
        if (folderId) qs.set('folder', folderId);
        if (since) qs.set('since', since);
        if (limit) qs.set('limit', String(limit));
        return ok(await api(`/drive/files?${qs}`));
      } catch (e) {
        return fail(e);
      }
    },
  );

  server.registerTool(
    'read_drive_file',
    {
      title: 'Read a Drive file',
      description:
        'The text of a file in the connected shared drive: Google Docs and Slides as plain text, Sheets as CSV, PDFs and text files as they read. Also lists the tasks the file is attached to. Images and other binary files have no text; their link is returned instead.',
      inputSchema: { fileId: z.string().describe('File id from list_drive_files') },
    },
    async ({ fileId }) => {
      try {
        const meta = await api(`/drive/files/${encodeURIComponent(fileId)}`);
        try {
          const { text, truncated } = await api(`/drive/files/${encodeURIComponent(fileId)}/text`);
          return ok({ ...meta, truncated, text });
        } catch (e) {
          return ok({ ...meta, text: null, note: e.message });
        }
      } catch (e) {
        return fail(e);
      }
    },
  );

  server.registerTool(
    'attach_drive_file',
    {
      title: 'Attach a Drive file to a task',
      description:
        'Link a file from the connected shared drive to a task, so it shows on the task and the file shows its tasks. Set `remove: true` to unlink it. Leave the file in Drive; this only links it.',
      inputSchema: {
        taskId: z.string().describe('Task id'),
        fileId: z.string().describe('File id from list_drive_files'),
        remove: z.boolean().optional(),
      },
    },
    async ({ taskId, fileId, remove }) => {
      try {
        const path = `/tasks/${encodeURIComponent(taskId)}/drive-files`;
        if (remove) {
          await api(`${path}/${encodeURIComponent(fileId)}`, { method: 'DELETE' });
          return ok('Unlinked.');
        }
        const f = await api(path, { method: 'POST', body: { fileId } });
        return ok({ attached: f.name, url: f.url });
      } catch (e) {
        return fail(e);
      }
    },
  );

  server.registerTool(
    'list_agents',
    {
      title: 'List your agents',
      description:
        "Your own workspace agents: saved instructions that run on a schedule, when pages change, or on demand. Returns id, name, trigger, whether each is on, and how its last run went. Use run_agent to run one.",
      inputSchema: {},
    },
    async () => {
      try {
        const { agents, aiReady } = await api('/workspace-agents');
        return ok({
          aiReady,
          agents: agents.map((a) => ({
            id: a.id, name: a.name, trigger: a.trigger, enabled: a.enabled, targetPage: a.target_title ?? null,
            lastRun: a.last_run ? { status: a.last_run.status, at: a.last_run.started_at, error: a.last_run.error ?? undefined } : null,
          })),
        });
      } catch (e) {
        return fail(e);
      }
    },
  );

  server.registerTool(
    'run_agent',
    {
      title: 'Run one of your agents',
      description:
        "Run one of your own workspace agents now and wait for its answer. It acts with your access, and its page edits become suggestions. An agent running inside another may not call a third, and none may call itself.",
      inputSchema: {
        id: z.string().describe("The agent's id or exact name (from list_agents)"),
        input: z.string().optional().describe('Anything extra to tell it for this run'),
      },
    },
    async ({ id, input }) => {
      try {
        const r = await api(`/workspace-agents/${encodeURIComponent(id)}/run`, { method: 'POST', body: { wait: true, input } });
        if (!r || r.status === 'failed') return fail(new Error(`The agent failed: ${r?.error ?? 'no result'}`));
        return ok({ status: r.status, output: r.output, toolCalls: r.tool_calls });
      } catch (e) {
        return fail(e);
      }
    },
  );

  server.registerTool(
    'list_skills',
    {
      title: 'List skills',
      description:
        "The workspace's skills: named, reusable instructions (a house style, a review checklist). Returns each one's name, description and text, to follow when asked to use one.",
      inputSchema: {},
    },
    async () => {
      try {
        const rows = await api('/skills');
        return ok(rows.map((s) => ({ name: s.name, description: s.description, body: s.body })));
      } catch (e) {
        return fail(e);
      }
    },
  );

  return mcp;
}

/** Tool names this server registers, in registration order. Used by the drift test. */
export const MCP_TOOL_NAMES = [
  'workspace_evidence',
  'search_docs',
  'list_spaces',
  'list_docs',
  'read_doc',
  'create_doc',
  'write_doc',
  'edit_doc',
  'list_versions',
  'restore_version',
  'create_slides',
  'add_slide',
  'list_slides',
  'update_slide',
  'comment_on_doc',
  'read_comments',
  'read_suggestions',
  'read_task_comments',
  'comment_on_task',
  'set_visibility',
  'add_tag',
  'list_members',
  'list_folders',
  'move_doc',
  'link_docs',
  'share_doc',
  'verify_doc',
  'list_boards',
  'create_board',
  'archive_board',
  'list_tasks',
  'chart_tasks',
  'create_task',
  'update_task',
  'delete_task',
  'list_task_kinds',
  'list_sprints',
  'create_sprint',
  'update_sprint',
  'delete_sprint',
  'add_task_dependency',
  'remove_task_dependency',
  'resolve_comment',
  'reopen_comment',
  'delete_doc',
  'restore_doc',
  'list_trash',
  'upload_attachment',
  'workspace_overview',
  'list_agents',
  'run_agent',
  'list_skills',
  'list_drive_files',
  'read_drive_file',
  'attach_drive_file',
];
