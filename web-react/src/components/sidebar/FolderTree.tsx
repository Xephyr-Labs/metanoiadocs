import { ChevronRight, FilePlus, FileText, Folder, FolderOpen, Link2, Lock, MoreHorizontal, Pin, Plus, Star, Trash2, Upload } from 'lucide-react';
import { useState } from 'react';
import { DOC_MIME, FOLDER_MIME, dragSource, useRowDrop } from './rowDrag';
import { cn } from '../../lib/cn';
import { spaceOf } from '../../lib/spaceTree';
import { folderUrl } from '../../lib/route';
import { copyLink } from '../../lib/clipboard';
import { pickImportFiles } from '../../lib/docFiles';
import { TAG_COLORS, folderTint, swatch } from '../../lib/tagColors';
import type { PageId } from '../../lib/types';
import { useWorkspace } from '../../store/workspace';
import { isUnseen, unseenBelow, unseenInFolder } from '../../lib/unseen';
import { PageIcon } from '../ui/PageIcon';
import { Menu } from '../ui/Menu';
import { RowInput } from '../ui/RowInput';
import { requestTitleFocus } from '../../lib/titleFocus';
import { useDocMenu } from '../../hooks/useDocMenu';
import { okToCross, useMoveToSpace } from '../../hooks/useMoveToSpace';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { rowAction, rowActionsAtRest } from '../ui/styles';
import { ShowMoreRow, useShowMore } from './showMore';

const ColorDot = (color: string) =>
  function Dot({ className }: { size?: number | string; strokeWidth?: number | string; className?: string }) {
    return <span className={cn('h-3 w-3 rounded-full', swatch(color).dot, className)} />;
  };

/**
 * A page in the tree.
 *
 * The tree shows one thing: where a page lives. Pages this one merely
 * @-references are not shown here — they have a home of their own, and drawing
 * them as children made the same title appear twice, once under the mention and
 * once where it actually lives. Outgoing references belong to the document's
 * Linked References and the right panel, which already carry them.
 */
function DocumentRow({ id, depth }: { id: PageId; depth: number }) {
  const ws = useWorkspace();
  const page = ws.pages[id];
  const [hovered, setHover] = useState(false);
  // No pointer to hover with on a phone: chevrons and row actions stay shown.
  const hover = useMediaQuery('(hover: none)') || hovered;
  const drop = useRowDrop({
    accept: { [DOC_MIME]: 'thirds' },
    onDrop: async (_mime, draggedId, zone) => {
      if (draggedId === id || !page) return;
      // Into another space: confirm, and for a drop beside an unfiled page
      // (which the server treats as "top level, same space") move it first.
      const from = ws.pages[draggedId]?.spaceId;
      if (!(await okToCross(ws.spaces, 'doc', draggedId, from, page.spaceId))) return;
      if (zone !== 'inside' && !page.folderId && spaceOf(from, ws.spaces) !== spaceOf(page.spaceId, ws.spaces)) {
        if (!(await ws.moveToSpace('doc', draggedId, spaceOf(page.spaceId, ws.spaces)))) return;
      }
      if (zone === 'inside') ws.linkPage(id, draggedId);
      else ws.reorderPage(draggedId, id, zone);
    },
  });
  const kids = useShowMore(page?.children ?? [], ws.currentId);
  // The same list every other document row draws — this one had grown its own,
  // which is why the sidebar's folder-filed pages were the last place without
  // "Open in a new tab". Only the two rows that are genuinely about the tree
  // stay local to it.
  const menu = useDocMenu(id, {
    extra: [
      { icon: FileText, label: 'Open', onSelect: () => ws.select(id) },
      // Creating it opens it, and the parent's arrow appears with the
      // reference the server just wrote into its body.
      { icon: FilePlus, label: 'Add a page inside', onSelect: () => { ws.createChildPage(id); } },
    ],
  });
  if (!page) return null;
  const selected = ws.view === 'doc' && ws.currentId === id;
  // Children are in the store already — a nested page left the top level to be
  // here, so opening this row costs no round trip. Expansion lives in the store
  // too, which is what lets a drop open its new parent.
  const nested = page.children;
  const canExpand = nested.length > 0;
  const unseen = isUnseen(ws.pages, ws.currentId, id);
  const unseenInside = canExpand && !page.expanded && unseenBelow(ws.pages, ws.currentId, id);
  return (
    <div>
    <div
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      {...dragSource(DOC_MIME, id)}
      {...drop.props}
      onClick={() => ws.select(id)}
      className={cn(
        'group/row relative flex h-7 coarse:h-11 cursor-pointer items-center rounded-md pr-1 text-sm leading-5 transition-colors duration-120',
        selected ? 'bg-selected font-medium text-ink' : 'text-ink hover:bg-hover',
        drop.zone === 'inside' && 'bg-accent-soft text-accent-strong',
      )}
      style={{ paddingLeft: 4 + depth * 16 }}
      role="treeitem"
      aria-selected={selected}
      aria-expanded={canExpand ? !!page.expanded : undefined}
      tabIndex={0}
      onKeyDown={(e) => { if (e.target === e.currentTarget && e.key === 'Enter') ws.select(id); }}
    >
      {(drop.zone === 'before' || drop.zone === 'after') && (
        <span
          className={cn('pointer-events-none absolute left-1 right-1 h-0.5 rounded-full bg-accent', drop.zone === 'before' ? 'top-0' : 'bottom-0')}
        />
      )}
      {/* Chevron in its own slot left of the icon, as in the page tree: the
          page keeps its icon under the pointer, and a page with pages inside
          shows the way in at rest. */}
      <span className="flex h-5 w-4 shrink-0 items-center justify-center">
        {canExpand && (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); ws.toggleExpand(id); }}
            className={cn(rowAction, 'w-4')}
            aria-label={page.expanded ? `Collapse ${page.title}` : `Expand ${page.title}`}
          >
            <ChevronRight size={12} className={cn('transition-transform duration-180', page.expanded && 'rotate-90')} />
          </button>
        )}
      </span>
      <span className={cn('mr-2 flex h-5 w-5 shrink-0 items-center justify-center', selected ? 'text-ink' : 'text-muted')}>
        <PageIcon icon={page.icon} size={16} className={selected ? 'shrink-0 text-ink' : 'shrink-0 text-muted'} />
      </span>
      {/* Rename lives on the name, not the whole row: the chevron and the ⋯
          button are double-click targets too, and neither means "rename". */}
      <span
        onDoubleClick={() => { requestTitleFocus(id); ws.select(id); }}
        className={cn('block h-5 min-w-0 flex-1 truncate leading-5', selected && 'font-medium', unseen && 'font-semibold')}
      >
        {page.title}
      </span>
      {unseenInside && <span className="mr-1 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" role="img" aria-label="Changes inside you haven't seen" />}
      {/* A space is open to everyone in it, so a page only you can see says so. */}
      {page.visibility === 'private' && <Lock size={12} role="img" aria-label="Private" className="mr-1 shrink-0 text-faint" />}
      <span className={cn('shrink-0 items-center gap-0.5 coarse:gap-2', hover ? 'flex' : rowActionsAtRest)}>
        <Menu
          trigger={<button type="button" onClick={(e) => e.stopPropagation()} className={rowAction} aria-label="Document actions"><MoreHorizontal size={16} /></button>}
          items={menu}
        />
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); void ws.createChildPage(id); }}
          className={rowAction}
          aria-label={`Add a page inside ${page.title}`}
        >
          <Plus size={16} />
        </button>
      </span>
    </div>
    {canExpand && page.expanded && (
      <div role="group">
        {kids.shown.map((childId) => (
          <DocumentRow key={childId} id={childId} depth={depth + 1} />
        ))}
        <ShowMoreRow rest={kids.rest} depth={depth + 1} onClick={kids.more} />
      </div>
    )}
    </div>
  );
}

function FolderRow({ id, depth }: { id: string; depth: number }) {
  const ws = useWorkspace();
  const folder = ws.folders[id];
  const [hovered, setHover] = useState(false);
  // No pointer to hover with on a phone: chevrons and row actions stay shown.
  const hover = useMediaQuery('(hover: none)') || hovered;
  const [renaming, setRenaming] = useState(false);
  // A page dropped anywhere on a folder goes into it; a folder splits into
  // thirds so it can be both a neighbour to reorder against and a container.
  const drop = useRowDrop({
    accept: { [DOC_MIME]: 'whole', [FOLDER_MIME]: 'thirds' },
    onDrop: async (mime, draggedId, zone) => {
      const target = ws.folders[id];
      if (!target) return;
      const openIt = () => { if (!ws.folders[id]?.expanded) ws.toggleFolder(id); };
      if (mime === DOC_MIME) {
        if (!(await okToCross(ws.spaces, 'doc', draggedId, ws.pages[draggedId]?.spaceId, target.spaceId))) return;
        ws.movePage(draggedId, id); openIt(); return;
      }
      if (draggedId === id) return;
      const from = ws.folders[draggedId]?.spaceId;
      if (!(await okToCross(ws.spaces, 'folder', draggedId, from, target.spaceId))) return;
      // Beside a top-level folder the server keeps the space; move it first.
      if (zone !== 'inside' && !target.parentId && spaceOf(from, ws.spaces) !== spaceOf(target.spaceId, ws.spaces)) {
        if (!(await ws.moveToSpace('folder', draggedId, spaceOf(target.spaceId, ws.spaces)))) return;
      }
      if (zone === 'inside') { ws.moveFolder(draggedId, id); openIt(); }
      else ws.reorderFolder(draggedId, id, zone);
    },
  });
  const moveSpace = useMoveToSpace('folder', id, folder?.spaceId);
  const docs = useShowMore(folder?.documentIds ?? [], ws.currentId);
  if (!folder) return null;
  const hasChildren = folder.children.length > 0 || folder.documentIds.length > 0;
  const tint = folderTint(folder.color);
  const active = ws.view === 'folder' && ws.activeFolderId === id;
  // A closed folder dots what it holds that you have not seen.
  const unseenInside = !folder.expanded && unseenInFolder(ws.folders, ws.pages, ws.currentId, id);
  const children = folder.expanded && (
    <div role="group">
      {docs.shown.map((docId) => <DocumentRow key={docId} id={docId} depth={depth + 1} />)}
      <ShowMoreRow rest={docs.rest} depth={depth + 1} onClick={docs.more} />
      {folder.children.map((childId) => <FolderRow key={childId} id={childId} depth={depth + 1} />)}
    </div>
  );

  // Renaming replaces the row rather than opening anything — the folder keeps
  // its icon and its place in the tree while the name is being typed.
  if (renaming) {
    return (
      <div>
        <RowInput
          icon={<Folder size={16} className={cn('shrink-0', tint)} />}
          // +0.75 of a level is the 12px the chevron slot moves the icon by,
          // so the folder stays put while its name is being typed.
          depth={depth + 0.75}
          defaultValue={folder.name}
          label={`Rename ${folder.name}`}
          onCommit={async (name) => { await ws.renameFolder(id, name); setRenaming(false); }}
          onCancel={() => setRenaming(false)}
        />
        {children}
      </div>
    );
  }

  return (
    <div>
      <div
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
        {...dragSource(FOLDER_MIME, id)}
        {...drop.props}
        className={cn(
          'group/row relative flex h-7 coarse:h-11 items-center rounded-md pr-1 text-sm leading-5 text-ink hover:bg-hover',
          active && 'bg-selected font-medium',
          drop.zone === 'inside' && 'bg-accent-soft text-accent-strong',
        )}
        style={{ paddingLeft: 4 + depth * 16 }}
        role="treeitem"
        aria-expanded={hasChildren ? !!folder.expanded : undefined}
      >
        {(drop.zone === 'before' || drop.zone === 'after') && (
          <span
            className={cn('pointer-events-none absolute left-1 right-1 h-0.5 rounded-full bg-accent', drop.zone === 'before' ? 'top-0' : 'bottom-0')}
          />
        )}
        {/* Same two slots as a page row: the chevron, then the folder, which
            no longer turns into the chevron under the pointer. */}
        <span className="flex h-5 w-4 shrink-0 items-center justify-center">
          {hasChildren && (
            <button type="button" onClick={() => ws.toggleFolder(id)} className={cn(rowAction, 'w-4')} aria-label={folder.expanded ? `Collapse ${folder.name}` : `Expand ${folder.name}`}>
              <ChevronRight size={12} className={cn('transition-transform duration-180', folder.expanded && 'rotate-90')} />
            </button>
          )}
        </span>
        <button
          type="button"
          tabIndex={-1}
          onClick={() => ws.toggleFolder(id)}
          className="mr-2 flex h-5 w-5 shrink-0 items-center justify-center"
          aria-label={folder.expanded ? `Collapse ${folder.name}` : `Expand ${folder.name}`}
        >
          {folder.expanded ? <FolderOpen size={16} className={cn('shrink-0', tint)} /> : <Folder size={16} className={cn('shrink-0', tint)} />}
        </button>
        {/* The name opens the folder's page — that is where its link lands and
            what a folder now has to show. Expanding stays on the chevron and
            the folder icon beside it, so both readings of a folder row are
            still one click. (The icon is out of the tab order: the chevron is
            the keyboard's way in.) */}
        <button
          type="button"
          onClick={() => ws.openFolder(id)}
          onDoubleClick={() => setRenaming(true)}
          className="flex min-w-0 flex-1 items-center self-stretch text-left"
        >
          <span className={cn('truncate', active && 'font-medium')}>{folder.name}</span>
        </button>
        {unseenInside && <span className="mr-1 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" role="img" aria-label="Changes inside you haven't seen" />}
        <span className={cn('shrink-0 items-center gap-0.5 coarse:gap-2', hover ? 'flex' : rowActionsAtRest)}>
          <Menu
            trigger={<button type="button" onClick={(e) => e.stopPropagation()} className={rowAction} aria-label="Folder actions"><MoreHorizontal size={16} /></button>}
            items={[
              { icon: Star, label: folder.favorite ? 'Remove from Favorites' : 'Add to Favorites', onSelect: () => ws.toggleFolderFavorite(id) },
              { icon: Pin, label: folder.pinned ? 'Unpin for everyone' : 'Pin for everyone', onSelect: () => ws.toggleFolderPin(id) },
              { icon: FolderOpen, label: 'Open', onSelect: () => ws.openFolder(id) },
              { icon: Plus, label: 'New page', onSelect: () => ws.createPage(id) },
              { icon: Folder, label: 'New subfolder', onSelect: () => ws.createFolder(id) },
              // A folder is workspace-wide, so this link opens for any member —
              // no per-folder grant to hand out first.
              { icon: Link2, label: 'Copy link', onSelect: () => { copyLink(folderUrl(id)); } },
              { icon: Upload, label: 'Import…', onSelect: () => { pickImportFiles().then((f) => { if (f.length) ws.importFiles(f, id); }); } },
              { icon: FileText, label: 'Rename', onSelect: () => setRenaming(true) },
              ...(moveSpace ? [moveSpace] : []),
              // Nine swatches inline made this menu taller than the sidebar.
              // The trigger wears the folder's current colour, so the row still
              // says which one is set without being opened.
              {
                icon: ColorDot(folder.color),
                label: 'Color',
                separatorBefore: true,
                items: TAG_COLORS.map((c) => ({
                  icon: ColorDot(c),
                  label: c[0].toUpperCase() + c.slice(1),
                  onSelect: () => ws.setFolderColor(id, c),
                })),
              },
              { icon: Trash2, label: 'Delete folder', danger: true, separatorBefore: true, onSelect: () => ws.deleteFolder(id) },
            ]}
          />
          <button type="button" onClick={() => ws.createPage(id)} className={rowAction} aria-label="New page in folder"><Plus size={16} /></button>
        </span>
      </div>
      {children}
    </div>
  );
}

export function FolderTree({ roots, unfiled }: { roots: string[]; unfiled: PageId[] }) {
  const ws = useWorkspace();
  const loose = useShowMore(unfiled, ws.currentId);
  return (
    <div role="tree" className="space-y-px">
      {roots.map((id) => <FolderRow key={id} id={id} depth={0} />)}
      {loose.shown.map((id) => <DocumentRow key={id} id={id} depth={0} />)}
      <ShowMoreRow rest={loose.rest} depth={0} onClick={loose.more} />
    </div>
  );
}
