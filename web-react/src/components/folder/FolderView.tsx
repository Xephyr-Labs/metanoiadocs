/* Hallmark · component: folder page · genre: modern-minimal
 * theme: project tokens (index.css) · states: default · hover · focus-visible ·
 * active · disabled (n/a) · loading (workspace boot) · error (folder gone) ·
 * success (link copied) · empty (nothing filed here yet)
 */
import { motion } from 'framer-motion';
import { AlertCircle, Check, ChevronRight, Folder, FolderOpen, FolderPlus, Link2, MoreHorizontal, Plus, Star, Upload } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type HTMLAttributes, type MouseEvent } from 'react';
import { useDocMenu } from '../../hooks/useDocMenu';
import { useFileDocs } from '../../hooks/useFileDocs';
import { useFolderMenu } from '../../hooks/useFolderMenu';
import { folderChain } from '../../lib/folderPath';
import { folderTint } from '../../lib/tagColors';
import { pickImportFiles } from '../../lib/docFiles';
import { folderUrl } from '../../lib/route';
import { copyText } from '../../lib/clipboard';
import { relativeTime } from '../../lib/time';
import type { Folder as FolderData, PageId } from '../../lib/types';
import { cn } from '../../lib/cn';
import { useWorkspace } from '../../store/workspace';
import { SelectionBar } from '../docs/SelectionBar';
import { useTaskSelection, type TaskSelection } from '../project/useTaskSelection';
import { DOCS_MIME, DOC_MIME, dragDocs, useRowDrop } from '../sidebar/rowDrag';
import { Button } from '../ui/Button';
import { DocIcon } from '../ui/DocIcon';
import { EmptyState } from '../ui/EmptyState';
import { IconButton } from '../ui/IconButton';
import { ContextMenu, Menu, type MenuItem } from '../ui/Menu';
import { PAGE_SIZE, Pager, usePaged } from '../ui/Pager';
import { RowCheck } from '../ui/RowCheck';
import { RowInput } from '../ui/RowInput';

/** "4 folders · 12 pages", with the halves that are zero left out entirely. */
function countLine(folders: number, pages: number): string {
  const parts: string[] = [];
  if (folders) parts.push(`${folders} ${folders === 1 ? 'folder' : 'folders'}`);
  if (pages) parts.push(`${pages} ${pages === 1 ? 'page' : 'pages'}`);
  return parts.join(' · ') || 'Empty';
}

function Row({ icon, name, meta, onOpen, actions, sel, id, dropping, box }: {
  icon: React.ReactNode;
  name: string;
  meta: string;
  onOpen: () => void;
  /** Shown on the ⋯ button and on a right-click. */
  actions: MenuItem[];
  /** Pages can be picked; `id` is the row's in that selection. */
  sel?: TaskSelection;
  id?: string;
  /** Pages are being held over this row. */
  dropping?: boolean;
  /** Drag and drop handlers for the whole row. */
  box?: HTMLAttributes<HTMLDivElement>;
}) {
  const picked = !!id && !!sel?.selected.has(id);
  const open = (e: MouseEvent) => {
    if (sel && id && (e.shiftKey || e.metaKey || e.ctrlKey)) sel.onSelect(id, e.shiftKey);
    else onOpen();
  };
  return (
    // A menu cannot live inside the row's own <button>, so the row is a box
    // with the button filling it and the menu sitting on top at the end.
    <ContextMenu items={actions}>
      <div className="group relative flex items-center" {...box}>
        {sel && id && (
          <RowCheck
            checked={picked}
            always={sel.count > 0}
            label={`Select ${name}`}
            className="absolute left-[9px] z-[1] coarse:hidden"
            onPick={(shift) => sel.onSelect(id, shift)}
          />
        )}
        <button
          type="button"
          onClick={open}
          className={cn(
            'flex w-full select-none items-center gap-2.5 rounded-md px-2 py-2 pr-9 text-left transition-colors duration-120 hover:bg-hover',
            picked && 'bg-selected hover:bg-selected',
            dropping && 'bg-accent-soft hover:bg-accent-soft',
          )}
        >
          {/* The checkbox takes the icon's place while it shows. */}
          <span className={cn('flex shrink-0', sel && 'group-has-[input:focus-visible]:opacity-0 group-hover:opacity-0 coarse:!opacity-100', sel && sel.count > 0 && 'opacity-0')}>{icon}</span>
          <span className="min-w-0 flex-1 truncate text-base text-ink">{name}</span>
          <span className="shrink-0 text-2xs text-faint">{meta}</span>
          <ChevronRight size={14} className="shrink-0 text-faint opacity-0 transition-opacity duration-120 group-hover:opacity-100" />
        </button>
        <span className="absolute right-1.5 opacity-0 transition-opacity duration-120 focus-within:opacity-100 group-hover:opacity-100">
          <Menu
            align="end"
            items={actions}
            trigger={<span><IconButton icon={<MoreHorizontal size={16} />} label={`Actions for ${name}`} /></span>}
          />
        </span>
      </div>
    </ContextMenu>
  );
}

/** A page in the folder listing, carrying the same menu every other document
 *  row does. The hook is a hook, so the row has to be its own component. */
function PageRow({ id, sel }: { id: PageId; sel: TaskSelection }) {
  const ws = useWorkspace();
  const page = ws.pages[id];
  const menu = useDocMenu(id);
  if (!page) return null;
  return (
    <Row
      icon={<DocIcon hasChildren={page.children.length > 0} size={16} />}
      name={page.title || 'Untitled'}
      meta={relativeTime(page.updatedAt)}
      onOpen={() => ws.select(id)}
      actions={menu}
      sel={sel}
      id={id}
      box={dragDocs(id, sel.ids, sel.clear)}
    />
  );
}

/** A subfolder in the listing. Renaming swaps the row for its editor, as the
 *  sidebar does. */
function FolderRow({ folder }: { folder: FolderData }) {
  const ws = useWorkspace();
  const [renaming, setRenaming] = useState(false);
  const menu = useFolderMenu(folder.id, () => setRenaming(true));
  const fileDocs = useFileDocs();
  const drop = useRowDrop({
    accept: { [DOC_MIME]: 'whole', [DOCS_MIME]: 'whole' },
    onDrop: (_mime, dragged) => { void fileDocs(dragged.split(','), folder.id); },
  });
  const icon = <Folder size={16} className={cn('shrink-0', folderTint(folder.color))} />;
  if (renaming) {
    return (
      <RowInput
        icon={icon}
        defaultValue={folder.name}
        label={`Rename ${folder.name}`}
        onCommit={async (name) => { await ws.renameFolder(folder.id, name); setRenaming(false); }}
        onCancel={() => setRenaming(false)}
      />
    );
  }
  return (
    <Row
      icon={icon}
      name={folder.name}
      meta={countLine(folder.children.length, folder.documentIds.length)}
      onOpen={() => ws.openFolder(folder.id)}
      actions={menu}
      dropping={!!drop.zone}
      box={drop.props}
    />
  );
}

/** The folder's name and count: click the name to rename, right-click for the menu. */
function FolderTitle({ folder, count }: { folder: FolderData; count: string }) {
  const ws = useWorkspace();
  const [renaming, setRenaming] = useState(false);
  const menu = useFolderMenu(folder.id, () => setRenaming(true));
  const block = (
    <div className="flex min-w-0 flex-1 items-start gap-3">
      <FolderOpen size={28} className={cn('mt-1 shrink-0', folderTint(folder.color))} />
      <div className="min-w-0 flex-1">
        {renaming ? (
          <RowInput
            heading
            defaultValue={folder.name}
            label={`Rename ${folder.name}`}
            onCommit={async (name) => { await ws.renameFolder(folder.id, name); setRenaming(false); }}
            onCancel={() => setRenaming(false)}
          />
        ) : (
          <h1 className="font-display text-4xl font-semibold tracking-[-0.03em] text-ink">
            <button
              type="button"
              title="Rename"
              onClick={() => setRenaming(true)}
              className="-mx-1.5 block max-w-full cursor-text truncate rounded-md px-1.5 text-left transition-colors duration-120 hover:bg-hover"
            >
              {folder.name}
            </button>
          </h1>
        )}
        <p className="mt-0.5 text-sm text-muted">{count}</p>
      </div>
    </div>
  );
  // Without the menu while typing: a right-click in the field is the browser's
  // (paste, spelling), and a closing menu cannot take the focus back.
  return renaming ? block : <ContextMenu items={menu}>{block}</ContextMenu>;
}

/**
 * What a folder link opens.
 *
 * Everything here is already in the workspace store — folders are workspace-wide
 * and the document list is loaded once — so this view costs no request of its
 * own. It exists so a copied folder link lands somewhere a reader can act on,
 * rather than merely scrolling the sidebar.
 */
export function FolderView() {
  const ws = useWorkspace();
  const id = ws.activeFolderId;
  const folder = id ? ws.folders[id] : null;
  const [copied, setCopied] = useState<'yes' | 'failed' | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  // Hooks run before the "folder is gone" return below, so this reads the
  // folder defensively. Subfolders are not paged: there are few, and they
  // are how a reader gets somewhere smaller.
  const pages = (folder?.documentIds ?? []).map((pid) => ws.pages[pid]).filter(Boolean);
  const paged = usePaged(pages, id, PAGE_SIZE, true);
  const shownKey = paged.shown.map((p) => p.id).join(',');
  const shownIds = useMemo(() => (shownKey ? shownKey.split(',') : []), [shownKey]);
  const sel = useTaskSelection(shownIds);

  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(null), 2200);
    return () => clearTimeout(t);
  }, [copied]);

  // The store is still loading, or the folder was deleted in another tab. Both
  // are honest states — an empty page pretending to be the folder is not.
  if (!folder) {
    return (
      <div className="flex h-full items-center justify-center bg-canvas">
        <EmptyState
          icon={Folder}
          title={ws.loading ? 'Loading…' : 'This folder is gone'}
          hint={ws.loading ? undefined : 'It may have been deleted, or the link points somewhere else.'}
          action={ws.loading ? undefined : <Button onClick={ws.openHome}>Go home</Button>}
        />
      </div>
    );
  }

  const chain = folderChain(ws.folders, folder.id);
  const subfolders = folder.children.map((cid) => ws.folders[cid]).filter(Boolean);

  // A browser can refuse the clipboard (permission, or a non-secure origin);
  // `copyText` falls back to the legacy path first and reports what happened.
  const copyLink = async () => {
    setCopied((await copyText(folderUrl(folder.id))) ? 'yes' : 'failed');
  };

  return (
    <div data-view-scroll ref={scroller} className="scrollarea h-full overflow-y-auto bg-canvas">
      <motion.div
        key={folder.id}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
        className="mx-auto w-full max-w-[var(--reading-w)] px-6 pb-24 pt-9"
      >
        {chain.length > 1 && (
          <nav aria-label="Breadcrumb" className="mb-2 flex flex-wrap items-center gap-0.5 text-2xs text-faint">
            {chain.slice(0, -1).map((f) => (
              <span key={f.id} className="flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => ws.openFolder(f.id)}
                  className="rounded px-1 py-0.5 transition-colors duration-120 hover:bg-hover hover:text-ink"
                >
                  {f.name}
                </button>
                <ChevronRight size={12} className="shrink-0" />
              </span>
            ))}
          </nav>
        )}

        <div className="flex items-start gap-3">
          <FolderTitle folder={folder} count={countLine(subfolders.length, pages.length)} />
          <IconButton
            icon={<Star size={18} className={cn(folder.favorite && 'fill-amber-400 text-amber-400')} />}
            label={folder.favorite ? 'Remove from Favorites' : 'Add to Favorites'}
            onClick={() => ws.toggleFolderFavorite(folder.id)}
          />
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-1.5">
          <Button variant="primary" size="sm" leftIcon={<Plus size={14} />} onClick={() => ws.createPage(folder.id)}>
            New page
          </Button>
          <Button size="sm" leftIcon={<FolderPlus size={14} />} onClick={() => ws.createFolder(folder.id)}>
            New subfolder
          </Button>
          <Button
            size="sm"
            leftIcon={<Upload size={14} />}
            onClick={() => { pickImportFiles().then((f) => { if (f.length) ws.importFiles(f, folder.id); }); }}
          >
            Import
          </Button>
          {/* The whole point of the page: a link a teammate can open. */}
          <Button
            size="sm"
            onClick={copyLink}
            leftIcon={
              copied === 'yes' ? <Check size={14} className="text-accent-strong" />
              : copied === 'failed' ? <AlertCircle size={14} className="text-danger-strong" />
              : <Link2 size={14} />
            }
          >
            {copied === 'yes' ? 'Link copied' : copied === 'failed' ? 'Copy failed' : 'Copy link'}
          </Button>
        </div>

        <div className="mt-7 space-y-px border-t border-line pt-3">
          {subfolders.length === 0 && pages.length === 0 ? (
            <EmptyState
              icon={Folder}
              title="Nothing filed here yet"
              hint="Add a page, or drag one into this folder in the sidebar."
              action={
                <Button variant="primary" leftIcon={<Plus size={16} />} onClick={() => ws.createPage(folder.id)}>
                  New page
                </Button>
              }
            />
          ) : (
            <>
              {subfolders.map((f) => <FolderRow key={f.id} folder={f} />)}
              {paged.shown.map((p) => <PageRow key={p.id} id={p.id} sel={sel} />)}
            </>
          )}
        </div>
        <Pager paged={paged} onPage={() => scroller.current?.scrollTo({ top: 0 })} />
        <SelectionBar sel={sel} />
      </motion.div>
    </div>
  );
}
