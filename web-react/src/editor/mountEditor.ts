// BlockSuite mount wired to the real backend: content persists + syncs live
// over Hocuspocus (/sync), blobs go to Postgres (/api/blob), and the title +
// plain text are pushed back so the sidebar and search stay current.
import { effects as itEffects } from '@blocksuite/integration-test/effects';
import { getTestViewManager } from '@blocksuite/integration-test/view';
import { getTestStoreManager } from '@blocksuite/integration-test/store';
import { AffineSchemas } from '@blocksuite/affine/schemas';
import { Schema, Text } from '@blocksuite/affine/store';
import { TestWorkspace } from '@blocksuite/affine/store/test';
import {
  DocModeProvider,
  EditorSettingExtension,
  FontConfigExtension,
  FeatureFlagService,
  CommunityCanvasTextFonts,
  ThemeExtensionIdentifier,
  VirtualKeyboardProvider,
  type VirtualKeyboardProviderWithAction,
} from '@blocksuite/affine/shared/services';
import { ColorScheme } from '@blocksuite/affine/model';
import { IS_ANDROID, IS_MOBILE } from '@blocksuite/affine/global/env';
import { HocuspocusProvider } from '@hocuspocus/provider';
import { applyUpdate, type YMapEvent } from 'yjs';
import { IndexeddbPersistence } from 'y-indexeddb';
import { Signal } from '@preact/signals-core';
import { avatarFor } from '../lib/avatar';
import { opensWritable } from '../lib/docsApi';
import { attachPresence, primeRemoteSelections } from './presence';
import { attachComments, commentToolbarExtensions, notifyCommentsChanged, type CommentRows } from './comments';
import { takePendingSeed } from './pendingSeed';
import { docPlainText } from './docText';
import { attachMermaidPreviews } from './mermaidPreview';
import { attachMarkdownPaste } from './markdownPaste';
import { attachForeignClipboard } from './foreignClipboard';
import { attachEmojiShortcodes } from './emojiShortcodes';
import { attachRefClicks, collectPageLinks, pageLinkExtensions, type LinkTarget } from './pageLinks';
import { attachLinkSearch } from './linkSearch';
import { attachLinkedDocMenu } from './linkedDocMenu';
import { styleSlashMenu } from './slashMenuStyle';
import { missingDocMetas } from './docMetas';
import { blockLinkExtensions } from './blockLinks';
import { socialEmbedExtensions } from './socialEmbeds';
import { attachNoLinkedDocShortcut, dropDatabaseRowDoc, dropNewDocSlashItem, noLinkedDocConvertCanvasExtension } from './noLinkedDocConvert';
import { attachImageAlign } from './imageAlign';
import { attachBlockGaps, NO_DIRECT_ATTR } from './blockGaps';
import { attachTableFormat } from './tableFormat';
import { attachTableDrag } from './tableDrag';
import { attachSelectAll } from './selectAll';
import { attachFileDrop } from './fileDrop';
import { imageToolbarExtensions } from './imageToolbar';
import { pageViewportExtension } from './pageViewport';
import { attachCalloutPanels, calloutExtensions } from './callout';
import { CLEAN_VIEW_CLASS, paintSuggestionBlocks } from './suggest/blockMarks';
import { watchFlavours } from './suggest/model';
import { attachSuggestingInput, type SuggestingOptions } from './suggest/suggestingInput';
import { stripSuggestionsOnCopyExtension, suggestInlineExtensions } from './suggest/inlineSpec';
import { cancelVoiceNote, voiceNoteExtensions } from './voiceNote';
import { attachVideoEmbed, uploadLimitExtension } from './videoEmbed';
import { closeTranscriptCard, voiceTranscriptExtensions } from './voiceTranscript';
import { attachTextSize } from './textSize';
import { chartEffects, chartViewExtensions } from './chart';
import { MetanoiaChartBlockSchema, MetanoiaChartBlockSchemaExtension } from './chart/chart-model';
import {
  databaseEffects, databaseViewExtensions,
  MetanoiaDatabaseBlockSchema, MetanoiaDatabaseBlockSchemaExtension,
} from './database';
import {
  attachColumns, columnsEffects, columnsViewExtensions,
  MetanoiaColumnsBlockSchema, MetanoiaColumnsBlockSchemaExtension,
  MetanoiaColumnBlockSchema, MetanoiaColumnBlockSchemaExtension,
} from './columns';
import { createVirtualKeyboardProvider } from './virtualKeyboard';
import { hideFloatingTextToolbar, keyboardToolbarExtension } from './keyboardToolbar';
import { keepCaretVisible } from './keepCaretVisible';
import { installFastRangeQuery } from './fastRangeQuery';
import { fixAndroidRecompose } from './androidRecompose';

let effectsInstalled = false;
function installEffects() {
  if (effectsInstalled) return;
  itEffects();
  // Typing cost that grew with the page's length (fastRangeQuery.ts).
  installFastRangeQuery();
  // The "/" menu in the "@" menu's measurements (slashMenuStyle.ts).
  styleSlashMenu();
  // Nothing to add for the floating table of contents: the view manager builds
  // OutlineViewExtension during mount and its effect() defines those elements.
  // Registering them here as well threw NotSupportedError on the second define
  // and took the whole editor down with it.
  effectsInstalled = true;
}

const wsBase = () =>
  `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/sync`;

// Server-backed blobs (images/attachments) keyed by sha256 via /api/blob.
class HttpBlobSource {
  name = 'metanoia-http';
  readonly = false;
  private share: string;
  constructor(share?: string) {
    this.share = share ? `?share=${encodeURIComponent(share)}` : '';
  }
  async get(key: string) {
    const res = await fetch(`/api/blob/${encodeURIComponent(key)}${this.share}`, { credentials: 'same-origin' });
    return res.ok ? await res.blob() : null;
  }
  async set(key: string, value: Blob) {
    await fetch(`/api/blob/${encodeURIComponent(key)}`, {
      method: 'PUT',
      credentials: 'same-origin',
      headers: {
        'Content-Type': value.type || 'application/octet-stream',
        // A /voice note recording (lib/recorder names them) is transcribed as
        // soon as it lands; any other audio dropped in waits until asked.
        ...(value instanceof File && /^Voice note /.test(value.name) ? { 'X-Voice-Note': '1' } : {}),
      },
      body: value,
    });
    return key;
  }
  async delete(key: string) {
    await fetch(`/api/blob/${encodeURIComponent(key)}`, { method: 'DELETE', credentials: 'same-origin' });
  }
  async list() {
    const res = await fetch('/api/blob', { credentials: 'same-origin' });
    return res.ok ? await res.json() : [];
  }
}

interface MountArgs {
  docId: string;
  title: string;
  mode: 'page' | 'edgeless';
  userName: string;
  share?: string; // public read-only share token
  /** On a public link that allows comments: where the page's comments come
   *  from. The page stays read-only; this only switches the comment layer on. */
  guestComments?: () => Promise<CommentRows>;
  /** Render an archived version instead of the live document: the snapshot's
   *  Yjs state is applied to a detached doc with no provider and no local
   *  cache behind it, and the editor is read-only. Nothing is ever written
   *  back — history is a preview, and restoring is a separate, explicit act. */
  snapshot?: Uint8Array;
  onTitle?: (title: string) => void;
  onSaved?: () => void;
  /** Page index for the "@" menu. Omitted for public viewers. */
  pages?: () => LinkTarget[];
  /** Create a page and return its id, without navigating away from this one. */
  createPage?: (title: string) => Promise<string | null>;
  /** A reference chip was clicked — open that page. */
  onOpenDoc?: (docId: string) => void;
  /** The document was rewritten wholesale on the server (a version restore).
   *  The Yjs state has already converged; the editor has to be rebuilt for the
   *  screen to agree with it. */
  onRemoteRewrite?: () => void;
  /** Aborted when the caller no longer wants this page (navigated away while
   *  it loaded). Checked after each wait, so an abandoned mount stops before it
   *  writes to the document or touches the screen the next page now owns. */
  signal?: AbortSignal;
  /** The viewer's role on the page. Anything below editor ('suggester',
   *  'commenter', 'viewer') opens the page read-only — the sync server refuses
   *  their writes anyway, and an editable page that silently never saves is
   *  worse than one that says it can't be edited. Unset means editor. */
  role?: string;
  /** Suggesting mode: sync this draft (its sync name) instead of the page.
   *  It renders and edits like the page, but nothing here writes to the page,
   *  its title, its search text or its comments. */
  draft?: string;
  /** Suggesting mode (suggest/suggestingInput.ts). Omitted: never on — typing
   *  still never grows anyone's suggestion. */
  suggesting?: SuggestingOptions;
}


function docModeService(editor: { mode: string }, mode: 'page' | 'edgeless') {
  let current = mode;
  return {
    getPrimaryMode: () => current,
    setPrimaryMode: (m: 'page' | 'edgeless') => { current = m; },
    togglePrimaryMode: () => (current = current === 'page' ? 'edgeless' : 'page'),
    getEditorMode: () => editor.mode,
    setEditorMode: () => {},
    onPrimaryModeChange: () => ({ unsubscribe() {} }),
  };
}

export async function mountEditor(
  root: HTMLElement,
  { docId, title, mode, userName, share, guestComments, snapshot, onTitle, onSaved, pages, createPage, onOpenDoc, onRemoteRewrite, role, draft, suggesting, signal }: MountArgs,
) {
  installEffects();
  // Read-only for this viewer: a public link, a version preview, or a role
  // that can't edit. A draft is the suggester's own and always writable; so is
  // the live page for a suggester in Suggesting mode (opensWritable).
  const readonlyRole = !share && !snapshot && !draft && !opensWritable(role);
  const noWrite = !!(share || snapshot || readonlyRole);
  // A suggester's editor is writable only for Suggesting mode's marked edits;
  // the server refuses (and makes the tab reload on) any direct write, so none
  // of the editor's own housekeeping writes run for them: seeding, the title
  // reconcile, the surface heal, the title/search push, file drops.
  const noDirect = noWrite || (!draft && role === 'suggester');
  chartEffects(); // register the metanoia:chart custom elements once
  databaseEffects(); // register the metanoia:database custom element once
  columnsEffects(); // register the column elements + widen the schema once
  const viewManager = getTestViewManager();
  const storeManager = getTestStoreManager();

  const schema = new Schema();
  schema.register(AffineSchemas);
  schema.register([
    MetanoiaChartBlockSchema, MetanoiaDatabaseBlockSchema,
    MetanoiaColumnsBlockSchema, MetanoiaColumnBlockSchema,
  ]);

  const collection = new TestWorkspace({ id: docId, blobSources: { main: new HttpBlobSource(share) } });
  // Register the chart schema into the store's DI (this is the channel the
  // collection actually uses; the standalone `schema` above is not wired in).
  collection.storeExtensions = [
    // Ahead of BlockSuite's own: the first embed provider to match wins.
    ...socialEmbedExtensions,
    ...storeManager.get('store'),
    MetanoiaChartBlockSchemaExtension, MetanoiaDatabaseBlockSchemaExtension,
    MetanoiaColumnsBlockSchemaExtension, MetanoiaColumnBlockSchemaExtension,
  ];
  collection.start();
  collection.meta.initialize();

  const doc = collection.getDoc(docId) ?? collection.createDoc(docId);
  if (!doc) throw new Error('doc did not materialize: ' + docId);

  // This collection holds one doc, but the pages it @-references are real. A
  // reference chip reads existence off `meta.docMetas` and strikes through
  // anything missing from it, so every link would render as deleted unless the
  // index is registered here. Metadata only — no doc is loaded or synced.
  const rememberDocs = (targets: LinkTarget[]) => {
    for (const meta of missingDocMetas(collection.meta.docMetas, targets, Date.now())) {
      collection.meta.addDocMeta(meta);
    }
  };
  if (pages) rememberDocs(pages());
  // Mount is not the last word: the index grows while a page is open — a page
  // made in the sidebar, in another tab, by a teammate or an agent — and a chip
  // pointing at one of those read as deleted until the next reload. So every
  // read of the index (each chip asks it for a title as it renders, the menus
  // on each keystroke) registers whatever has joined since. Deferred and
  // coalesced: the chips read it inside a signal while rendering, where writing
  // the collection's meta is not allowed, and a page of chips reads it at once.
  //
  // The index only holds pages this viewer can open, so a link a teammate made
  // to their own private page read as deleted too. The server says which linked
  // pages still exist; the ones missing from the index are shown as private.
  let privatePages: LinkTarget[] = [];
  const withPrivate = (): LinkTarget[] => {
    const list = pages!();
    return privatePages.length ? [...list, ...privatePages.filter((p) => !list.some((x) => x.id === p.id))] : list;
  };
  let syncQueued = false;
  const livePages = pages && ((): LinkTarget[] => {
    if (!syncQueued) {
      syncQueued = true;
      queueMicrotask(() => { syncQueued = false; rememberDocs(withPrivate()); });
    }
    return withPrivate();
  });
  if (pages && !share && !snapshot) {
    fetch(`/api/docs/${docId}/linked`, { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : []))
      .then((ids: string[]) => {
        const known = new Set(pages().map((p) => p.id));
        privatePages = ids.filter((id) => !known.has(id))
          .map((id) => ({ id, title: 'Private page', icon: '🔒', private: true }));
        if (privatePages.length) rememberDocs(privatePages);
      })
      .catch(() => { /* links stay as they were: struck, the old behaviour */ });
  }
  const store = doc.getStore({ id: docId });

  // A snapshot IS the content — it arrives over HTTP and stays local. Opening a
  // provider here would sync the archived state onto the live document, which
  // is exactly the accident version history exists to protect against.
  if (snapshot) applyUpdate(doc.spaceDoc, snapshot);

  // Live sync to our server. Cookie authenticates a member; a share token
  // authenticates a read-only public viewer.
  const provider = snapshot
    ? null
    : new HocuspocusProvider({
        url: wsBase(),
        name: draft ?? docId,
        document: doc.spaceDoc,
        parameters: share ? { doc: docId, share } : { doc: draft ?? docId },
        awareness: collection.awarenessStore.awareness,
      });

  // Yjs cannot un-send a refused edit, so drop the local copy and start again
  // from the server's state. Only on the server's 4403 close after its notice:
  // only the server sends stateless messages (noClientBroadcast, R18), and the
  // close is what makes the reload safe to do.
  let refused = false;
  provider?.on('close', ({ event }: { event: { code?: number } }) => {
    if (refused && event?.code === 4403) void (idb?.clearData() ?? Promise.resolve()).finally(() => location.reload());
  });
  // A wholesale rewrite (a markdown replace, a version restore: restore.js
  // rewriteDoc) clears the blocks map and fills it from a fresh build, page
  // block included, under new ids. The editor keeps rendering the page block
  // it was built on, which is now gone: the data is right and the page is
  // empty. Open editors are told with `doc-restored`, but a page mounted from
  // this device's cache before the server's copy arrived gets the rewrite as
  // ordinary sync and never hears it — blank until a reload. So the rewrite is
  // also recognised by what it does: a remote change deletes the page block
  // this editor shows (or sets a block again under an id it already had).
  // Only once the editor is built from the store; before that its models come
  // from the merged state anyway. Once per mount.
  let builtFromStore = false;
  let shownRoot: string | null = null;
  let rewriteSeen = false;
  const remoteRewrite = () => { if (!rewriteSeen) { rewriteSeen = true; onRemoteRewrite?.(); } };
  const blocksMap = doc.spaceDoc.getMap('blocks');
  const onBlocksChanged = (e: YMapEvent<unknown>) => {
    if (!builtFromStore || e.transaction.local) return;
    for (const [key, change] of e.changes.keys) {
      if (change.action === 'update' || (change.action === 'delete' && key === shownRoot)) { remoteRewrite(); return; }
    }
  };
  if (!snapshot) blocksMap.observe(onBlocksChanged);
  provider?.on('stateless', ({ payload }: { payload: string }) => {
    try {
      const type = JSON.parse(payload)?.type;
      if (type === 'doc-restored') remoteRewrite();
      // Someone added, answered, resolved or decided a comment on this page.
      else if (type === 'comments-changed') notifyCommentsChanged();
      // This Suggesting-mode draft was reviewed or discarded: leave it (reviewMode.ts).
      else if (type === 'draft-closed' && draft) window.dispatchEvent(new CustomEvent('mn-draft-closed', { detail: { draft } }));
      // The server refused an edit from this suggest-only connection
      // (suggest-guard.js); it closes the socket next (below).
      else if (type === 'suggestion-refused') refused = true;
    } catch { /* not ours */ }
  });

  // Local-first persistence: edits are written to IndexedDB, so the doc opens
  // instantly and survives being offline; Hocuspocus merges everything back on
  // reconnect (Yjs is a CRDT, so offline + remote edits combine without conflict).
  // Public read-only viewers don't need a local cache.
  const idb = share || snapshot ? null : new IndexeddbPersistence(`mn-doc-${draft ?? docId}`, doc.spaceDoc);

  // Name + color ride on awareness: BlockSuite paints remote carets/selections
  // with them, and the TopBar avatar stack reads them via attachPresence.
  // avatarFor keeps the color stable per person (matches their avatar) instead
  // of varying per tab.
  const displayName = userName || 'Someone';
  collection.awarenessStore.awareness.setLocalStateField('user', {
    name: displayName,
    color: avatarFor(displayName).color,
  });
  // A snapshot has no connection and no collaborators; publishing its awareness
  // would put a phantom reader in the live document's presence stack.
  const detachPresence = snapshot ? () => {} : attachPresence(collection.awarenessStore.awareness);

  // Kill BlockSuite's hover tooltips ("Bold", "Underline", …). They portal into
  // body as .blocksuite-portal divs with the tooltip inside a shadow root, so
  // CSS can't reach them — hide each tooltip portal as it appears instead.
  const tooltipKiller = new MutationObserver((muts) => {
    for (const m of muts) {
      m.addedNodes.forEach((n) => {
        if (
          n instanceof HTMLElement &&
          n.classList.contains('blocksuite-portal') &&
          n.shadowRoot?.querySelector('.affine-tooltip')
        ) {
          n.style.display = 'none';
        }
      });
    }
  });
  tooltipKiller.observe(document.body, { childList: true });

  // What exists so far, undone. Every way out before the editor is up — a
  // failure, or the caller having moved on — goes through here; otherwise the
  // sync connection kept reconnecting and publishing this reader's presence on
  // a page they had left, and the observer above stayed on the body.
  const abandon = () => {
    try { blocksMap.unobserve(onBlocksChanged); } catch { /* noop */ }
    try { tooltipKiller.disconnect(); } catch { /* noop */ }
    try { detachPresence(); } catch { /* noop */ }
    try { provider?.destroy(); } catch { /* noop */ }
    try { idb?.destroy(); } catch { /* noop */ }
    try { collection.dispose?.(); } catch { /* noop */ }
  };
  const bail = (err: Error): never => { abandon(); throw err; };
  const stillWanted = () => { if (signal?.aborted) bail(new DOMException('Mount abandoned', 'AbortError')); };

  // Whether the server's copy actually arrived. Everything below turns on this:
  // a slow sync and an empty document look identical from here, and only one of
  // them may be written to.
  const synced = snapshot ? true : await new Promise<boolean>((resolve) => {
    let done = false;
    const finish = (ok: boolean) => { if (!done) { done = true; resolve(ok); } };
    provider?.on('synced', () => finish(true));
    // A copy cached on this device is enough to start editing; the server's
    // updates merge in when they arrive (CRDT). Without this a phone on a slow
    // link sat behind the skeleton for up to 20s before it could type. Still
    // "not synced", so the no-root guard below never seeds over it.
    idb?.whenSynced.then(() => { if (doc.spaceDoc.store.clients.size > 0) finish(false); });
    // Long enough for a big document over a slow link. It no longer authorises
    // a write, so waiting costs a spinner rather than the document.
    setTimeout(() => finish(false), 20000);
    // Nobody is waiting any more: stop now rather than hold the connection
    // open for the rest of the 20s.
    signal?.addEventListener('abort', () => finish(false), { once: true });
  });

  // Before anything below writes to the document (seed, title, surface).
  stillWanted();
  store.load();
  builtFromStore = true;
  shownRoot = store.root?.id ?? null;

  // Public viewer and version preview alike: read-only. Set before the editor
  // mounts so no caret or tools show.
  if (noWrite) store.readonly = true;

  // An archived state that decodes to nothing is a broken snapshot, not an
  // empty page — say so rather than rendering a blank sheet that looks like
  // the version wiped the document.
  if (snapshot && !store.root) bail(new Error('This version could not be rendered.'));

  // A document that has neither synced nor cached anything locally is unknown,
  // not empty. Seeding one on a timeout is what put a second, empty page root
  // beside the real content in eight documents — the editor then rendered the
  // seeded root and the document looked wiped. Fail loudly instead; the caller
  // offers a reload, and nothing is written.
  if (!synced && !store.root) {
    bail(new Error('This document could not be loaded — the server did not answer in time.'));
  }

  // Only the first client to reach a still-empty doc seeds the skeleton (page ->
  // surface + note + blocks). A read-only viewer never seeds. If the doc was
  // created from a template, seed its blocks; otherwise a single empty paragraph.
  if (!noDirect && !draft && !store.root) {
    const seed = takePendingSeed(docId);
    try {
      const pageId = store.addBlock('affine:page', { title: new Text(title) });
      store.addBlock('affine:surface', {}, pageId);
      const noteId = store.addBlock('affine:note', {}, pageId);
      const blocks = seed && seed.length ? seed : [{ type: 'text' as const, text: '' }];
      for (const b of blocks) {
        if (b.type === 'divider') { store.addBlock('affine:divider', {}, noteId); continue; }
        const flavour = b.type === 'bullet' || b.type === 'numbered' || b.type === 'todo' ? 'affine:list' : 'affine:paragraph';
        const props: Record<string, unknown> = { text: new Text(b.text ?? '') };
        if (b.type === 'h1') props.type = 'h1';
        else if (b.type === 'h2') props.type = 'h2';
        else if (b.type === 'h3') props.type = 'h3';
        else if (b.type === 'quote') props.type = 'quote';
        else if (b.type === 'bullet') props.type = 'bulleted';
        else if (b.type === 'numbered') props.type = 'numbered';
        else if (b.type === 'todo') props.type = 'todo';
        store.addBlock(flavour, props, noteId);
      }
    } catch {
      const pageId = store.addBlock('affine:page', {});
      store.addBlock('affine:surface', {}, pageId);
      const noteId = store.addBlock('affine:note', {}, pageId);
      store.addBlock('affine:paragraph', {}, noteId);
    }
  }

  // The title can now change from OUTSIDE the document too — a row rename in
  // the task peek/table writes docs.title directly, never touching Yjs. If we
  // didn't reconcile here, the stale Yjs title would win: the debounced push
  // below compares Yjs against `lastTitle` and, seeing a "change", would PATCH
  // the old Yjs title back over the rename a second after every open. So at
  // mount the database title (the `title` prop) wins over whatever Yjs still
  // has — this runs once, here, before `lastTitle` is captured below, so it
  // covers every caller (peek, full page, sidebar) through one path. Typing
  // into the title block continues to win going forward: that's the push
  // below, which fires on every subsequent Yjs change, this block does not.
  //
  // Only against the server's copy, never a cached one. A device that mounted
  // from IndexedDB saw the title as it was when it last looked (often ""), so
  // its replace was an insert, and when the server's copy merged in a moment
  // later the document held the name twice — LAT-80 in prod, one insert per
  // stale device. So until the provider syncs, nothing here writes: `live`
  // gates this and the push below alike.
  //
  // And against the name stored NOW, asked for here — not the `title` this
  // was mounted with. That came from the sidebar list, which only refreshes on
  // this user's own saves: opening a page a teammate renamed an hour ago wrote
  // the old name back over theirs (and a restore's, on every open editor).
  let live = synced;
  // The title as last sent to (or read from) the server; see push() below.
  let lastTitle = title;
  // Until the stored name has been asked for, push() must not send a title:
  // the Yjs one may be the stale one this is about to replace, and on a slow
  // link the 1.2s push would otherwise win and write it back.
  let titleSettled = false;
  // Defined further down, once the editor is up; a no-op until then (the
  // first real push at the end of mount sends anything held back).
  let push: () => void = () => {};
  const titleNow = () => {
    try { return String((store.root as { props?: { title?: { toString(): string } } } | null)?.props?.title ?? ''); } catch { return ''; }
  };
  const reconcileTitle = async () => {
    try { await settleTitle(); } finally {
      titleSettled = true;
      // What was held back while asking goes out now.
      if (!signal?.aborted && !noDirect && !draft) push();
    }
  };
  const settleTitle = async () => {
    // A draft's title is the suggester's proposal, not the page's to restore.
    if (noDirect || draft || !store.root) return;
    const before = titleNow();
    let stored: string;
    try {
      // Not forever: until this settles the title is held back from saving.
      const res = await fetch(`/api/docs/${docId}/title`, { credentials: 'same-origin', signal: AbortSignal.timeout(10000) });
      if (!res.ok) return;
      stored = String((await res.json())?.title ?? '');
    } catch { return; /* offline: the Yjs title stands; nothing is overwritten */ }
    // Gone, or someone typed into the title while we asked: theirs stands.
    if (signal?.aborted || titleNow() !== before) return;
    try {
      const titleModel = (store.root as { props?: { title?: InstanceType<typeof Text> } } | null)?.props?.title;
      const yjsTitle = titleModel ? titleModel.toString() : '';
      if (titleModel && stored && stored !== yjsTitle) {
        titleModel.replace(0, yjsTitle.length, stored);
      }
      // What the server holds is what the push below compares against, so a
      // reconciled title is not PATCHed back as if it were typed.
      lastTitle = stored || lastTitle;
    } catch { /* best effort — a save from the user's own typing still works */ }
  };
  if (live) void reconcileTitle();

  // Docs the server built (API, markdown import, templates) had no surface until
  // now, and edgeless/slides mount into the surface — without one the canvas is
  // blank. Heal it, but only when the canvas is actually about to be shown: a
  // write here is an edit, and healing on every open would mark every doc in the
  // workspace as just-edited the first time someone reads it.
  // Two clients switching to canvas at the same instant would add two surfaces;
  // BlockSuite reads the first, so the loser is inert.
  const ensureSurface = () => {
    if (noDirect) return;
    const pageRoot = store.root as { id: string; children?: { flavour: string }[] } | null;
    if (!pageRoot || (pageRoot.children ?? []).some((c) => c.flavour === 'affine:surface')) return;
    try { store.addBlock('affine:surface', {}, pageRoot.id, 0); } catch { /* raced, fine */ }
  };
  if (mode === 'edgeless') ensureSurface();

  const editor = document.createElement('affine-editor-container') as HTMLElement & {
    autofocus: boolean; doc: unknown; mode: string;
    pageSpecs: unknown[]; edgelessSpecs: unknown[]; updateComplete: Promise<unknown>;
  };
  editor.autofocus = false;
  editor.doc = store;
  editor.mode = mode;
  store.get(FeatureFlagService).setFlag('enable_advanced_block_visibility', true);
  // On a phone the desktop editor bar is hidden (it would eat a tenth of the
  // screen), so formatting lives in BlockSuite's own bar docked above the
  // keyboard — bold, headings, lists, undo — which ships switched off.
  if (IS_MOBILE) store.get(FeatureFlagService).setFlag('enable_mobile_keyboard_toolbar', true);

  // Follow the app's dark/light toggle (a `dark` class on <html>) so BlockSuite's
  // own themed surfaces — floating toolbars, slash/@ menus, popovers — switch too.
  // Without this, BlockSuite stays in its default light theme and those portaled
  // widgets render white on our dark canvas.
  const appScheme = () => (document.documentElement.classList.contains('dark') ? ColorScheme.Dark : ColorScheme.Light);
  const themeSignal = new Signal<ColorScheme>(appScheme());
  const themeObserver = new MutationObserver(() => {
    const s = appScheme();
    if (themeSignal.value !== s) themeSignal.value = s;
  });
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  // Typed against BlockSuite's interface: 0.27 added two fields, and a missing
  // one blanked the phone toolbar without a compile error.
  const virtualKeyboard: VirtualKeyboardProviderWithAction & { dispose: () => void } = createVirtualKeyboardProvider();

  const common = [
    EditorSettingExtension({ setting$: new Signal({}) }),
    { setup: (di: { override: (a: unknown, b: unknown) => void }) => di.override(DocModeProvider, docModeService(editor, mode)) },
    {
      setup: (di: { override: (a: unknown, b: unknown) => void }) =>
        di.override(ThemeExtensionIdentifier, {
          getAppTheme: () => themeSignal,
          getEdgelessTheme: () => themeSignal,
        }),
    },
    {
      setup: (di: { override: (a: unknown, b: unknown) => void }) =>
        di.override(VirtualKeyboardProvider, () => virtualKeyboard),
    },
    // Alignment is a property of the document, so a public viewer must see it
    // too; the toolbar it is set from never opens for them (readonly store).
    // Alignment plus the working Download action — one module, because a second
    // one for the same flavour throws at mount. See imageToolbar.ts.
    ...imageToolbarExtensions(),
    // Panel colours are a property of the document, so a public viewer must see
    // them too; the toolbar they are set from never opens for them.
    ...calloutExtensions(),
    // Suggested edits are a text attribute; without this BlockSuite strips it
    // on the next edit. Overrides the paragraph's inline manager, so it stays
    // after the view extensions. Everyone sees them, a public viewer included.
    ...suggestInlineExtensions(),
    stripSuggestionsOnCopyExtension,
    ...voiceNoteExtensions(),
    uploadLimitExtension,
    ...voiceTranscriptExtensions(),
    noLinkedDocConvertCanvasExtension(),
    // Phones: bold/italic/link… on the bar over the keyboard, not behind "Aa".
    keyboardToolbarExtension(),
    // Comment and Suggest edit on the text toolbar. Not on a public link (its
    // floating buttons cover it), a version or a draft — a draft's comments
    // would have nowhere to live.
    ...(share || snapshot || draft ? [] : commentToolbarExtensions()),
    // "@" page references. These carry the title resolver as well as the menu,
    // so a version preview keeps them too — without the resolver every mention
    // in an old version renders struck through as a deleted page. The menu
    // itself is unreachable there: the store is read-only, so nothing can type
    // an "@". A public viewer gets neither: it has no page index to offer.
    ...(share || !pages || !createPage
      ? []
      : [
          ...pageLinkExtensions({
            pages: livePages!,
            currentId: docId,
            // Registered here rather than waiting for the page index to refresh:
            // the chip renders as soon as the id comes back.
            createPage: async (t) => {
              const id = await createPage(t);
              if (id) rememberDocs([{ id, title: t, icon: '📄' }]);
              return id;
            },
          }),
          ...blockLinkExtensions(docId),
        ]),
  ];
  // pageViewportExtension goes last and only here: it overrides the same
  // provider the page view extensions register, and the canvas has its own
  // viewport element that genuinely scrolls.
  editor.pageSpecs = [...viewManager.get('page'), ...chartViewExtensions, ...databaseViewExtensions, ...columnsViewExtensions, ...common, pageViewportExtension];
  // The canvas text fonts are ~30 files from a third-party CDN that only canvas
  // text draws with; a page open fetched every one of them.
  editor.edgelessSpecs = [...viewManager.get('edgeless'), ...chartViewExtensions, ...databaseViewExtensions, ...columnsViewExtensions, ...common, FontConfigExtension(CommunityCanvasTextFonts)];

  root.replaceChildren(editor);
  await editor.updateComplete;
  // Moved on while it rendered: take this editor out (only this one — the
  // next page's may already share the host) and stop before anything attaches.
  if (signal?.aborted) {
    try { themeObserver.disconnect(); } catch { /* noop */ }
    try { virtualKeyboard.dispose(); } catch { /* noop */ }
    editor.remove();
    stillWanted();
  }

  // The remote-caret painter is subscribed now, but it only learns about people
  // from awareness CHANGE events — and awareness synced before this mount, so
  // anyone already sitting in the document with their cursor parked is invisible
  // to it until they happen to move. Announce them once, here, and again after a
  // reconnect delivers a fresh set of states.
  if (provider) {
    const awareness = collection.awarenessStore.awareness;
    primeRemoteSelections(awareness);
    provider.on('synced', () => primeRemoteSelections(awareness));
  }

  // Inline comments: selection button + quote highlights. Members always; a
  // public viewer only when the link allows comments, read from the guest API.
  const onDocUpdate = (cb: () => void) => {
    doc.spaceDoc.on('update', cb);
    return () => doc.spaceDoc.off('update', cb);
  };
  const detachComments = snapshot || draft
    ? null
    : share
      ? (guestComments ? attachComments(editor, docId, onDocUpdate, guestComments, { readonly: true }) : null)
      : attachComments(editor, docId, onDocUpdate, undefined, {
        // Suggesting mode hides BlockSuite's toolbar, which carries Comment.
        readonly: readonlyRole || (() => !!suggesting?.on()),
        // A viewer reads the threads; everyone above can start one.
        canComment: role !== 'viewer',
        canSuggest: !role || (role !== 'viewer' && role !== 'commenter'),
      });

  // Clicking a reference chip opens that page in the app; BlockSuite's own
  // handler would look for the doc in this collection and find nothing.
  const detachRefClicks = onOpenDoc ? attachRefClicks(editor, onOpenDoc) : null;

  // Cmd+K over a selection: search the workspace's pages, not only paste a URL.
  // Same gate as the "@" menu — without a page index there is nothing to search,
  // and a public viewer has none.
  const detachLinkSearch = share || snapshot || !pages
    ? null
    : attachLinkSearch(editor, { pages: livePages!, currentId: docId });

  // The "@" popover is BlockSuite's; its contents are ours — a search box and
  // the ranked page list (see linkedDocMenu.ts). Observed on the document
  // because the widget portals the popover out of the editor subtree.
  const detachLinkedDocMenu = share || snapshot || !pages
    ? null
    : attachLinkedDocMenu(editor, { pages: livePages!, currentId: docId });

  // Paint each image's stored alignment onto the DOM (see imageAlign.ts).
  const detachImageAlign = attachImageAlign({
    store: store as unknown as Parameters<typeof attachImageAlign>[0]['store'],
    root: editor,
    onChange: (cb) => { doc.spaceDoc.on('update', cb); return () => doc.spaceDoc.off('update', cb); },
  });

  // Side-drop a block to make columns, plus the sweep that keeps a row from
  // stranding an empty column (see columns/columns-dnd.ts).
  // Not for a suggester: its drops and sweeps are direct writes the server refuses.
  const detachColumns = noDirect ? () => {} : attachColumns({
    editor,
    store: store as unknown as Parameters<typeof attachColumns>[0]['store'],
    onChange: (cb) => { doc.spaceDoc.on('update', cb); return () => doc.spaceDoc.off('update', cb); },
  });

  // A click in the gap above or below an image opens a line there, instead of
  // sending the caret to the top of the page (see blockGaps.ts). Never for a
  // suggester (NO_DIRECT_ATTR), whose server refuses the unmarked line.
  root.toggleAttribute(NO_DIRECT_ATTR, noDirect);
  const detachBlockGaps = attachBlockGaps(editor as unknown as Parameters<typeof attachBlockGaps>[0]);
  // "Create Linked Doc" lost a page's text to a doc that was never saved
  // (noLinkedDocConvert.ts).
  const detachNoLinkedDoc = attachNoLinkedDocShortcut(editor as unknown as HTMLElement);
  // …and "/New Doc" and a database row's "create a linked doc", the same kind.
  dropNewDocSlashItem((editor as unknown as { std: Parameters<typeof dropNewDocSlashItem>[0] }).std);
  dropDatabaseRowDoc();

  // Ctrl+B and the other marks reach table cells: a word in one cell, or every
  // cell of a selected row, column or range (see tableFormat.ts).
  const detachTableFormat = attachTableFormat(editor as unknown as Parameters<typeof attachTableFormat>[0]);
  // A range of cells keeps growing while the page scrolls (see tableDrag.ts).
  const detachTableDrag = attachTableDrag();
  // Ctrl/Cmd+A takes the whole page, tables included (selectAll.ts).
  const detachSelectAll = attachSelectAll(editor as unknown as Parameters<typeof attachSelectAll>[0]);

  // A file dropped in the margin or under the last line lands where it was
  // dropped, not at the end of the page (see fileDrop.ts). Not for viewers:
  // nothing can be dropped into a read-only page.
  const detachFileDrop = noDirect
    ? null
    : attachFileDrop(editor as unknown as Parameters<typeof attachFileDrop>[0]);

  // A video someone adds plays in place rather than as a file card (videoEmbed.ts).
  const detachVideoEmbed = noWrite ? null : attachVideoEmbed(store as never);

  // Paint each callout's stored panel type onto the DOM (see callout.ts).
  const detachCalloutPanels = attachCalloutPanels({
    store: store as unknown as Parameters<typeof attachCalloutPanels>[0]['store'],
    root: editor,
    onChange: (cb) => { doc.spaceDoc.on('update', cb); return () => doc.spaceDoc.off('update', cb); },
  });

  // Paint each body block's stored text size onto the DOM (see textSize.ts).
  const detachTextSize = attachTextSize({
    store: store as unknown as Parameters<typeof attachTextSize>[0]['store'],
    root: editor,
    onChange: (cb) => { doc.spaceDoc.on('update', cb); return () => doc.spaceDoc.off('update', cb); },
  });

  // Block-level suggestions (add/remove/type) show as a bar; a share link or a
  // version preview shows the page without the pending insertions (CSS only).
  if (share || snapshot) editor.classList.add(CLEAN_VIEW_CLASS);
  const detachSuggestionBlocks = paintSuggestionBlocks(editor, (cb) => { doc.spaceDoc.on('update', cb); return () => doc.spaceDoc.off('update', cb); });
  // A rejected type change rewrites a block's flavour in place; rebuild its model.
  const detachFlavours = watchFlavours(store as never);
  // Typing never grows a suggestion; in Suggesting mode it writes them.
  const detachSuggesting = noWrite ? () => {} : attachSuggestingInput(editor, suggesting ?? { userId: '', on: () => false });

  // Render read-only diagram previews under ```mermaid code blocks. Mermaid is
  // dynamically imported inside here, so it only loads for docs that use it.
  const detachMermaid = attachMermaidPreviews({
    store,
    root: editor,
    isDark: () => themeSignal.value === ColorScheme.Dark,
    onChange: (cb) => { doc.spaceDoc.on('update', cb); return () => doc.spaceDoc.off('update', cb); },
  });

  // Markdown pasted from a code editor, a terminal or a fenced block arrives
  // with syntax-highlight HTML beside it, which outranks the plain text and
  // reproduces `## Heading` verbatim. See markdownPaste.ts.
  const detachMarkdownPaste = noWrite ? null : attachMarkdownPaste(editor);
  // BlockSuite takes every copy on the page, even of text outside the editor;
  // see foreignClipboard.ts.
  const detachForeignClipboard = attachForeignClipboard(editor as unknown as HTMLElement);
  // ":tada:" becomes 🎉 as it is typed (see emojiShortcodes.ts).
  const detachEmoji = noWrite ? null : attachEmojiShortcodes(editor as unknown as Parameters<typeof attachEmojiShortcodes>[0]);

  // Debounced sync of title (sidebar) + plain text (search) back to the server.
  let timer: ReturnType<typeof setTimeout> | null = null;
  push = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      // A cached copy's title and text are stale until the server's arrive;
      // writing them back would rename the page and prune its backlinks.
      if (!live) return;
      // From the MODEL, never the DOM: <doc-title> is a container others can
      // render into (our metadata band does), and innerText swept that chrome
      // into the title and saved it. The model has exactly one title in it.
      let docTitle = '';
      try {
        docTitle = String((store.root as { props?: { title?: { toString(): string } } } | null)?.props?.title ?? '').trim();
      } catch { docTitle = ''; }
      const text = docPlainText(store)
        || (editor.querySelector('editor-host') as HTMLElement | null)?.innerText || editor.innerText || '';
      // `links` rides along with the text so backlinks stay in step with the
      // content that produced them, on the one request that already fires. The
      // server REPLACES the stored set with whatever arrives, so if collection
      // throws we omit the field entirely — sending [] would delete every
      // backlink to this page.
      let links: string[] | undefined;
      try { links = collectPageLinks(store); } catch { links = undefined; }
      fetch(`/api/docs/${docId}/text`, {
        method: 'PUT', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: text.slice(0, 100000), ...(links ? { links } : {}) }),
      }).then(() => onSaved?.()).catch(() => {});
      if (titleSettled && docTitle && docTitle !== lastTitle) {
        lastTitle = docTitle;
        onTitle?.(docTitle);
        fetch(`/api/docs/${docId}`, {
          method: 'PATCH', credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title: docTitle }),
        }).catch(() => {});
      }
    }, 1200);
  };
  // A read-only viewer never writes back title/search text, and nor does a
  // draft: the page it was drafted from keeps its own until changes are accepted.
  if (!noDirect && !draft) {
    doc.spaceDoc.on('update', push);
    push();
    if (!live) {
      provider?.on('synced', () => {
        if (live) return;
        live = true;
        void reconcileTitle();
        push();
      });
    }
  }
  // Phones: the line being typed stays above the keyboard's formatting bar.
  const detachCaret = IS_MOBILE && !noWrite ? keepCaretVisible(editor as unknown as HTMLElement) : () => {};
  // Phones: the text styles are on that bar, so not floating over the text too.
  const detachFloatingText = IS_MOBILE && !noWrite ? hideFloatingTextToolbar(editor as unknown as HTMLElement) : () => {};
  // Android keyboards recompose the word under the caret; see androidRecompose.
  const detachRecompose = IS_ANDROID && !noWrite ? fixAndroidRecompose(editor as unknown as HTMLElement) : () => {};

  return {
    editor,
    setMode(m: 'page' | 'edgeless') {
      if (m === 'edgeless') ensureSurface();
      editor.mode = m;
    },
    destroy() {
      if (timer) clearTimeout(timer);
      try { tooltipKiller.disconnect(); } catch { /* noop */ }
      try { detachPresence(); } catch { /* noop */ }
      try { detachComments?.(); } catch { /* noop */ }
      try { detachRefClicks?.(); } catch { /* noop */ }
      try { detachLinkSearch?.(); } catch { /* noop */ }
      try { detachLinkedDocMenu?.(); } catch { /* noop */ }
      try { detachImageAlign(); } catch { /* noop */ }
      try { detachColumns(); } catch { /* noop */ }
      try { detachBlockGaps(); } catch { /* noop */ }
      try { detachNoLinkedDoc(); } catch { /* noop */ }
      try { detachTableFormat(); } catch { /* noop */ }
      try { detachTableDrag(); } catch { /* noop */ }
      try { detachSelectAll(); } catch { /* noop */ }
      try { detachFileDrop?.(); } catch { /* noop */ }
      try { detachCalloutPanels(); } catch { /* noop */ }
      detachVideoEmbed?.();
      try { blocksMap.unobserve(onBlocksChanged); } catch { /* noop */ }
      try { cancelVoiceNote(editor as unknown as Element); } catch { /* noop */ }
      try { closeTranscriptCard(); } catch { /* noop */ }
      try { detachTextSize(); } catch { /* noop */ }
      try { detachSuggestionBlocks(); } catch { /* noop */ }
      try { detachFlavours(); } catch { /* noop */ }
      try { detachSuggesting(); } catch { /* noop */ }
      try { detachMermaid(); } catch { /* noop */ }
      try { detachMarkdownPaste?.(); } catch { /* noop */ }
      try { detachForeignClipboard(); } catch { /* noop */ }
      try { detachEmoji?.(); } catch { /* noop */ }
      try { themeObserver.disconnect(); } catch { /* noop */ }
      try { virtualKeyboard.dispose(); } catch { /* noop */ }
      try { detachCaret(); } catch { /* noop */ }
      try { detachFloatingText(); } catch { /* noop */ }
      try { detachRecompose(); } catch { /* noop */ }
      try { doc.spaceDoc.off('update', push); } catch { /* noop */ }
      try { provider?.destroy(); } catch { /* noop */ }
      try { idb?.destroy(); } catch { /* noop */ }
      try { collection.dispose?.(); } catch { /* noop */ }
      // This editor only: a remount into the same host may already have put
      // the next one there.
      editor.remove();
    },
  };
}
