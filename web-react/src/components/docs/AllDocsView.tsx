/* Hallmark · component: every page in the workspace · genre: modern-minimal
 * theme: project tokens (index.css) + tag palette (lib/tagColors)
 * pre-emit critique: P5 H5 E4 S5 R5 V4
 * states: default · row hover · row focus · searching · no matches ·
 *         empty workspace · filtered to unfiled · sorted
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, FileText, FolderOpen, HardDrive, MoreHorizontal, Search, Tag as TagIcon, Trash2 } from 'lucide-react';
import { cn } from '../../lib/cn';
import { folderChain } from '../../lib/folderPath';
import { swatch } from '../../lib/tagColors';
import { onlyInNotes } from '../../lib/notes';
import { relativeTime } from '../../lib/time';
import { useDocMenu } from '../../hooks/useDocMenu';
import { useWorkspace } from '../../store/workspace';
import type { Page } from '../../lib/types';
import { EmptyState } from '../ui/EmptyState';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import { pickImportFiles } from '../../lib/docFiles';
import { Menu } from '../ui/Menu';
import { PAGE_SIZE, Pager, usePaged } from '../ui/Pager';
import { PageIcon } from '../ui/PageIcon';
import { SegmentedControl } from '../ui/SegmentedControl';
import { SpaceChip } from '../spaces/SpaceChip';
import { inSpacePick, type SpaceFilter } from '../../lib/spaceTree';
import { RowCheck } from '../ui/RowCheck';
import { pageFrame, pageTitle } from '../ui/styles';
import { useTaskSelection, type TaskSelection } from '../project/useTaskSelection';
import { dragDocs } from '../sidebar/rowDrag';
import { SelectionBar } from './SelectionBar';

type Sort = 'updated' | 'title' | 'folder';
type Scope = 'all' | 'mine' | 'unfiled';

const tagDot = (color: string) => () => <span aria-hidden className={cn('mx-0.5 h-2.5 w-2.5 shrink-0 rounded-full', swatch(color).dot)} />;

/** A task's page belongs to a database row and is reached through it; a
 *  hundred of them in this list would bury the documents people wrote. Loose
 *  notes have the Notes board. */
const listable = (p: Page) => p.kind !== 'task' && !onlyInNotes(p);

/**
 * Every page, in one list.
 *
 * The sidebar is a set of places — folders, favourites, a tree — and it only
 * draws a page once somebody has filed it somewhere. Which means the pages
 * most likely to be lost are exactly the ones it does not draw: made in a
 * hurry, never moved, still sitting at the top level under a title nobody
 * remembers. Search finds a page you can name. This is for the one you cannot.
 *
 * Reads the store rather than the server: `/api/docs` already returns every
 * page this account can open, and it is what the sidebar tree, the folder
 * pages and the "@" menu are all built from. A second endpoint would be a
 * second answer to the same question.
 */
export function AllDocsView() {
  const ws = useWorkspace();
  const saved = history.state?.docs;
  const [query, setQuery] = useState<string>(saved?.query ?? '');
  const [sort, setSort] = useState<Sort>(saved?.sort ?? 'updated');
  const [scope, setScope] = useState<Scope>(saved?.scope ?? 'all');
  // Follows the space you are in until you pick another.
  const [pick, setSpaces] = useState<SpaceFilter | null>(saved?.pick ?? null);
  const spaces = pick ?? (ws.currentSpaceId || 'joined');

  useEffect(() => {
    history.replaceState({ ...history.state, docs: { query, sort, scope, pick } }, '');
  }, [query, sort, scope, pick]);

  const total = useMemo(() => Object.values(ws.pages).filter(listable).length, [ws.pages]);
  const unfiled = useMemo(
    () => Object.values(ws.pages).filter((p) => listable(p) && !p.folderId && !p.parentId).length,
    [ws.pages],
  );

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const all = Object.values(ws.pages).filter((p) => {
      if (!listable(p)) return false;
      if (!inSpacePick(p.spaceId, spaces, ws.currentSpaceId, ws.spaces)) return false;
      if (scope === 'unfiled' && (p.folderId || p.parentId)) return false;
      if (scope === 'mine' && p.role !== 'owner') return false;
      if (!q) return true;
      return (p.title || 'Untitled').toLowerCase().includes(q)
        || p.tags.some((t) => t.name.toLowerCase().includes(q));
    });
    const byTitle = (a: Page, b: Page) => (a.title || 'Untitled').localeCompare(b.title || 'Untitled');
    if (sort === 'title') return all.sort(byTitle);
    if (sort === 'folder') {
      return all.sort((a, b) => {
        const fa = a.folderId ? ws.folders[a.folderId]?.name ?? '' : '';
        const fb = b.folderId ? ws.folders[b.folderId]?.name ?? '' : '';
        // Unfiled last rather than first: this sort is for reading the
        // shelves, and the pile on the floor is not one of them.
        if (!fa !== !fb) return fa ? -1 : 1;
        return fa.localeCompare(fb) || byTitle(a, b);
      });
    }
    return all.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [ws.pages, ws.folders, ws.spaces, ws.currentSpaceId, query, sort, scope, spaces]);

  const scroller = useRef<HTMLDivElement>(null);
  const paged = usePaged(rows, `${query}|${sort}|${scope}|${spaces}`, PAGE_SIZE, true);
  const shownKey = paged.shown.map((p) => p.id).join(',');
  const shownIds = useMemo(() => (shownKey ? shownKey.split(',') : []), [shownKey]);
  const sel = useTaskSelection(shownIds);

  return (
    <div data-view-scroll ref={scroller} className="scrollarea h-full overflow-y-auto bg-canvas">
      <div className={pageFrame}>
        <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className={pageTitle}>
              All documents
            </h1>
            <p className="mt-0.5 text-sm text-muted">
              {rows.length} of {total}
              {unfiled > 0 && <> · {unfiled} not filed anywhere</>}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Button variant="ghost" size="sm" leftIcon={<HardDrive size={14} />} onClick={ws.openDrive}>Drive</Button>
            <Button variant="ghost" size="sm" leftIcon={<Trash2 size={14} />} onClick={() => ws.setTrashOpen(true)}>Trash</Button>
          </div>
        </header>

        <div className="mb-4 flex flex-wrap items-center gap-2">
          <label className="relative min-w-[200px] flex-1">
            <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-faint" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter by name or tag…"
              aria-label="Filter documents"
              className="h-8 w-full rounded-md bg-surface pl-8 pr-2.5 text-sm max-md:h-11 max-md:text-base text-ink outline-none ring-1 ring-inset ring-line placeholder:text-faint focus:ring-2 focus:ring-accent"
            />
          </label>
          <SpaceChip value={spaces} onChange={setSpaces} />
          {ws.allTags.length > 0 && (
            <Menu
              align="start"
              items={ws.allTags.map((t) => ({
                icon: tagDot(t.color),
                label: t.count ? `${t.name} (${t.count})` : t.name,
                onSelect: () => ws.setTagFilter([t.id]),
              }))}
              trigger={
                <button type="button" className="mn-hit flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs text-muted ring-1 ring-inset ring-line transition-colors duration-120 hover:bg-hover hover:text-ink">
                  <TagIcon size={14} /> Tags <ChevronDown size={12} />
                </button>
              }
            />
          )}
          <SegmentedControl
            aria-label="Which documents"
            value={scope}
            onChange={(v) => setScope(v as Scope)}
            segments={[{ value: 'all', label: 'All' }, { value: 'mine', label: 'Mine' }, { value: 'unfiled', label: 'Unfiled' }]}
          />
          <SegmentedControl
            aria-label="Sort"
            value={sort}
            onChange={(v) => setSort(v as Sort)}
            segments={[
              { value: 'updated', label: 'Recent' },
              { value: 'title', label: 'Name' },
              { value: 'folder', label: 'Folder' },
            ]}
          />
        </div>

        {rows.length === 0 ? (
          <EmptyState
            action={!query && scope === 'all' ? (
              <div className="flex gap-2">
                <Button onClick={() => { pickImportFiles().then((f) => { if (f.length) ws.importFiles(f, null); }); }}>Import</Button>
                <Button variant="primary" onClick={() => ws.createPage(null)}>New page</Button>
              </div>
            ) : undefined}
            icon={FileText}
            title={query ? 'Nothing matches' : scope === 'mine' ? 'No pages of yours here' : scope === 'unfiled' ? 'Everything is filed' : 'No documents yet'}
            hint={
              query ? 'Try a shorter word, or a tag.'
                : scope === 'mine' ? 'Pages you create show up here.'
                : scope === 'unfiled' ? 'Every page lives in a folder or under another page.'
                : 'Create your first page to start writing.'
            }
          />
        ) : (
          <div className="rounded-lg border border-line">
            {paged.shown.map((p) => <DocRow key={p.id} page={p} sel={sel} />)}
          </div>
        )}

        <Pager paged={paged} onPage={() => scroller.current?.scrollTo({ top: 0 })} />
        <SelectionBar sel={sel} />
      </div>
    </div>
  );
}

export function DocRow({ page, sel }: { page: Page; sel?: TaskSelection }) {
  const ws = useWorkspace();
  const menu = useDocMenu(page.id);
  const path = page.folderId
    ? folderChain(ws.folders, page.folderId).map((f) => f.name).join(' / ')
    : '';
  const picked = !!sel?.selected.has(page.id);

  return (
    <div {...dragDocs(page.id, sel?.ids, sel?.clear)} className="group group/row relative flex items-center border-b border-line last:border-0">
      {sel && (
        <RowCheck
          checked={picked}
          always={sel.count > 0}
          label={`Select ${page.title || 'Untitled'}`}
          className="absolute left-[13px] z-[1] coarse:hidden"
          onPick={(shift) => sel.onSelect(page.id, shift)}
        />
      )}
      <button
        type="button"
        onClick={(e) => {
          if (sel && (e.shiftKey || e.metaKey || e.ctrlKey)) sel.onSelect(page.id, e.shiftKey);
          else ws.select(page.id);
        }}
        className={cn(
          'flex min-w-0 flex-1 select-none items-center gap-2.5 px-3 py-2.5 pr-9 text-left transition-colors duration-120 hover:bg-hover',
          picked && 'bg-selected hover:bg-selected',
        )}
      >
        {/* The checkbox takes the icon's place while it shows. */}
        <span className={cn('flex shrink-0', sel && 'group-has-[input:focus-visible]:opacity-0 group-hover:opacity-0 coarse:!opacity-100', sel && sel.count > 0 && 'opacity-0')}>
          <PageIcon icon={page.icon} size={16} />
        </span>
        <span className="min-w-0 flex-1 truncate text-sm text-ink">{page.title || 'Untitled'}</span>
        {page.tags.slice(0, 3).map((t) => (
          <span key={t.id} className={cn('hidden shrink-0 rounded px-1.5 py-0.5 text-2xs sm:inline', swatch(t.color).chip)}>
            {t.name}
          </span>
        ))}
        <span className="hidden w-40 shrink-0 items-center gap-1 truncate text-2xs text-faint md:flex">
          {path
            ? <><FolderOpen size={12} className="shrink-0" /><span className="truncate">{path}</span></>
            : <span className="italic">Unfiled</span>}
        </span>
        <span className="w-20 shrink-0 text-right text-2xs tabular-nums text-faint">{relativeTime(page.updatedAt)}</span>
      </button>
      <span className="absolute right-1.5 opacity-0 transition-opacity duration-120 focus-within:opacity-100 group-hover/row:opacity-100">
        <Menu
          align="end"
          items={menu}
          trigger={<span><IconButton icon={<MoreHorizontal size={16} />} label={`Actions for ${page.title || 'Untitled'}`} /></span>}
        />
      </span>
    </div>
  );
}
