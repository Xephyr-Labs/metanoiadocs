import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Trash2, Archive, ArchiveRestore, ArrowUpRight, Pin, Check, CheckSquare, LayoutGrid, List, ListChecks, Lock, Search, Square, Star, StickyNote, X } from 'lucide-react';
import { docsApi } from '../../lib/docsApi';
import { MOD_LABEL } from '../../lib/hotkeys';
import { inCurrentSpace } from '../../lib/spaceTree';
import { relativeTime } from '../../lib/time';
import { toast } from '../../lib/toast';
import { useAuth } from '../../store/auth';
import { useWorkspace } from '../../store/workspace';
import { pageFrame, pageTitle } from '../ui/styles';
import { TagChips } from '../editor/TagChips';
import { LazyEditor } from '../../editor/LazyEditor';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import { useMediaQuery } from '../../hooks/useMediaQuery';

import { NoteColor, paperFor, papers } from './NoteColor';

function Preview({ text }: { text: string }) {
  return <span className="mt-1.5 line-clamp-6 max-w-full whitespace-pre-wrap text-base leading-relaxed text-muted">
    {text.split('\n').slice(0, 4).map((line, i) => {
      const item = line.match(/^\s*[-*] +(?:\[([ xX])\] +)?(.*)$/);
      if (!item) return <span key={i} className="block">{line}</span>;
      const done = item[1]?.toLowerCase() === 'x';
      return <span key={i} className="flex items-start gap-1.5">
        {!item[1] ? <span className="ml-1 mt-2 h-1 w-1 shrink-0 rounded-full bg-muted" /> :
          done ? <CheckSquare size={14} className="mt-0.5 shrink-0 text-accent-strong" aria-label="Completed" /> :
          <Square size={14} className="mt-0.5 shrink-0" aria-label="Incomplete" />}
        <span className={done ? 'line-through' : ''}>{item[2]}</span>
      </span>;
    })}
  </span>;
}

function noteTitle(content: string) {
  const first = content.split('\n')[0];
  if (/^[-*] +\[[ xX]\] /.test(first)) return 'Checklist';
  if (/^[-*] /.test(first)) return 'List';
  const line = first.replace(/^#{1,6} +/, '');
  if (line.length <= 64) return line;
  const prefix = Array.from(line).slice(0, 60).join('');
  return (prefix.replace(/\s+\S*$/, '') || prefix) + '…';
}

export default function Notes({ quick = false }: { quick?: boolean }) {
  const ws = useWorkspace();
  const { user } = useAuth();
  if (!user || !ws.currentSpaceId) return null;
  const key = 'mn-note:' + user.id + ':' + ws.currentSpaceId;
  return <Notebook key={key} storageKey={key} quick={quick} />;
}

function Notebook({ storageKey, quick }: { storageKey: string; quick: boolean }) {
  const { user } = useAuth();
  const boardKey = storageKey.replace('mn-note:', 'mn-board:');
  const [board, setBoard] = useState<{ order: string[]; archived: string[] }>(() => {
    try {
      const prefs = JSON.parse(localStorage.getItem(boardKey) || 'null');
      if (Array.isArray(prefs?.order) && Array.isArray(prefs?.archived)) return prefs;
    } catch { /* Private browsing. */ }
    return { order: [], archived: [] };
  });
  function arrange(update: Partial<typeof board>) {
    const next = { ...board, ...update };
    setBoard(next);
    try { localStorage.setItem(boardKey, JSON.stringify(next)); } catch { toast('Layout will last for this session.'); }
  }
  const [archive, setArchive] = useState(false);
  const [editing, setEditing] = useState<string>(() => quick ? '' : history.state?.noteEditor || '');
  useEffect(() => {
    if (quick) return;
    const restore = () => setEditing(history.state?.noteEditor || '');
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, [quick]);
  function closeEditor() {
    if (history.state?.noteEditor) history.back();
    setEditing('');
  }
  const [generation, setGeneration] = useState(0);
  const drag = useRef('');

  const ws = useWorkspace();
  const phone = useMediaQuery('(max-width: 767px)');
  const [body, setBody] = useState(() => {
    try { return sessionStorage.getItem(storageKey) || ''; } catch { return ''; }
  });
  const layoutKey = storageKey.replace('mn-note:', 'mn-notes-layout:');
  const [tiles, setTiles] = useState(() => {
    try { return localStorage.getItem(layoutKey) !== 'list'; } catch { return true; }
  });
  const [draftColor, setDraftColor] = useState(() => {
    try { return body ? sessionStorage.getItem(storageKey + ':color') : null; } catch { return null; }
  });
  const [query, setQuery] = useState('');
  const [favorites, setFavorites] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const input = useRef<HTMLTextAreaElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const pending = useRef(false);
  const hasDraft = !!body.trim();
  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = el.scrollHeight + 'px';
  }, [body, phone, archive]);
  useLayoutEffect(() => {
    if (quick || !ws.quickNote) return;
    if (archive || editing) {
      setArchive(false);
      closeEditor();
      return;
    }
    input.current?.focus();
    ws.setQuickNote(false);
  }, [quick, ws.quickNote, ws.setQuickNote, archive, editing]);
  useEffect(() => {
    if (!saved) return;
    const timer = window.setTimeout(() => setSaved(''), 2600);
    return () => clearTimeout(timer);
  }, [saved]);

  function write(value: string) {
    setBody(value);
    setSaved('');
    setError('');
    try {
      if (value.trim()) sessionStorage.setItem(storageKey, value);
      else { sessionStorage.removeItem(storageKey); sessionStorage.removeItem(storageKey + ':color'); }
    } catch { /* Capture still works with browser storage disabled. */ }
  }

  function insertChecklist() {
    const el = input.current!;
    const start = el.selectionStart === 0 ? 0 : body.lastIndexOf('\n', el.selectionStart - 1) + 1;
    const end = body.indexOf('\n', el.selectionEnd);
    const lines = body.slice(start, end < 0 ? body.length : end).split('\n');
    const check = /^[-*] \[[ xX]\] /;
    const remove = lines.every(line => check.test(line));
    const replacement = lines.map(line => remove ? line.replace(check, '') :
      check.test(line) ? line : '- [ ] ' + line.replace(/^[-*] /, '')).join('\n');
    write(body.slice(0, start) + replacement + (end < 0 ? '' : body.slice(end)));
    el.focus();
    requestAnimationFrame(() => el.setSelectionRange(start + replacement.length, start + replacement.length));
  }

  const notes = Object.values(ws.pages).filter(p => inCurrentSpace(p.spaceId, ws.currentSpaceId, ws.spaces) && p.noteExcerpt !== undefined);
  const color = draftColor ?? papers[notes.length % papers.length];
  useEffect(() => {
    try {
      if (hasDraft) sessionStorage.setItem(storageKey + ':color', color);
      else sessionStorage.removeItem(storageKey + ':color');
    } catch { /* Draft colors are optional when storage is blocked. */ }
  }, [hasDraft, color, storageKey]);

  const order = new Map(board.order.map((id, index) => [id, index]));
  const filtered = notes.filter(p => board.archived.includes(p.id) === archive && (!favorites || p.favorite) &&
    (p.title + ' ' + p.noteExcerpt + ' ' + p.tags.map(t => t.name).join(' ')).toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => Number(b.favorite) - Number(a.favorite) || (order.get(a.id) ?? -1) - (order.get(b.id) ?? -1) || Date.parse(b.updatedAt) - Date.parse(a.updatedAt));

  async function save(close: boolean, openId?: string) {
    if (pending.current) return;
    const content = body.trim();
    if (content) {
      pending.current = true;
      setSaving(true);
      setError('');
      try {
        const row = await docsApi.create({ note: true, noteColor: color, visibility: 'private', icon: '📝', content,
          title: noteTitle(content), spaceId: ws.currentSpaceId });
        write('');
        setDraftColor(null);
        setQuery('');
        setArchive(false);
        setFavorites(false);
        await ws.refresh().catch(() => toast('Note saved. Reload to see it.'));
        setSaved(row.id);
        if (close && quick) toast('Private note saved');
        else requestAnimationFrame(() => list.current?.querySelector('[data-new]')?.scrollIntoView({ block: 'nearest' }));
      } catch {
        input.current?.focus();
        setError('Could not save. Your draft is still here. Try again.');
        return;
      } finally {
        pending.current = false;
        setSaving(false);
      }
    }
    if (quick) ws.setQuickNote(false);
    else if (openId) {
      if (phone) history.pushState({ ...history.state, workspaceBack: true, noteEditor: openId }, '', location.href);
      setEditing(openId);
    }
    else input.current?.focus();
  }

  const composer = <div data-paper={color} data-compact={!quick && !hasDraft || undefined} className="note-composer mb-4 shrink-0 rounded-xl px-4 py-3">
        <textarea ref={input} data-initial-focus={phone ? undefined : true} aria-label="Quick note" rows={1} placeholder="Write a quick note…" value={body}
          readOnly={saving} onChange={e => write(e.target.value)}
          onKeyDown={e => {
            if (saving || e.nativeEvent.isComposing || e.key !== 'Enter') return;
            if (e.metaKey || e.ctrlKey) { e.preventDefault(); void save(true); return; }
            const el = e.currentTarget;
            if (!e.shiftKey && el.selectionStart === body.length) {
              const last = body.split('\n').at(-1)!;
              if (/^[-*] \[[ xX]\] /.test(last)) {
                e.preventDefault();
                write(last.slice(6).trim() ? body + '\n- [ ] ' : body.slice(0, -last.length));
              }
            }
          }}
          className="block max-h-[24dvh] min-h-8 w-full resize-none bg-transparent text-[16px] leading-6 outline-none placeholder:text-muted" />
        <div className="note-tools mt-1 flex flex-wrap items-center gap-1">
          <IconButton label="Toggle checklist" className="-ml-1" disabled={saving} icon={<ListChecks size={18} />} onClick={insertChecklist} />
          <NoteColor color={color} disabled={saving} onChange={value => { setDraftColor(value); input.current?.focus(); }} />
          <span className="mr-auto flex items-center gap-1 text-xs text-muted"><Lock size={12} /> Private{quick && !phone && ' · Saves on close'}</span>
          {quick && !hasDraft && phone && <span className="text-2xs">Saves on close</span>}
          {hasDraft && <>
            <Button size="sm" variant="ghost" disabled={saving} onClick={() => { write(''); setDraftColor(null); input.current?.focus(); }}>Discard</Button>
            <Button size="sm" variant="primary" disabled={saving} onClick={() => save(false)}>{saving ? 'Saving…' : 'Save note'}</Button>
          </>}
        </div>
        {hasDraft && <div className="mt-1 text-right text-2xs">{phone ? (quick ? 'Saves on close' : '') : MOD_LABEL + (quick ? ' + Enter to save and close' : ' + Enter to save')}</div>}
        {error && <p role="alert" className="mt-2 text-sm text-danger-strong">{error}</p>}
      </div>;
  if (quick) return <Modal open title="Quick note" width={560} onOpenChange={open => { if (!open) void save(true); }}>
    <div className="px-4 pt-4">{composer}</div>
  </Modal>;

  function moveNote(source: string, destination: string) {
    const ids = notes.slice().sort((a,b) => (order.get(a.id) ?? -1) - (order.get(b.id) ?? -1) || Date.parse(b.updatedAt) - Date.parse(a.updatedAt)).map(n => n.id);
    const target = ids.indexOf(destination);
    ids.splice(ids.indexOf(source), 1);
    ids.splice(target, 0, source);
    arrange({ order: ids });
  }

  const current = ws.pages[editing];
  const active = notes.filter(p => !board.archived.includes(p.id));
  const groups = [
    { title: 'Pinned', items: filtered.filter(p => p.favorite && !archive) },
    { title: archive ? 'Archived' : 'Other notes', items: filtered.filter(p => archive || !p.favorite) },
  ];
  const siblings = groups.find(group => group.items.some(item => item.id === editing))?.items ?? [];
  const position = siblings.findIndex(item => item.id === editing);
  return <div className="flex h-full min-w-0">
    <div className={'scrollarea min-w-0 flex-1 overflow-y-auto ' + (current ? 'hidden xl:block' : '')}>
    <div className={pageFrame + ' note-board'}>
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <StickyNote size={24} className="fill-amber-200 text-amber-900" />
        <h1 className={pageTitle + ' mr-auto'}>Notes</h1>
        {saved && <span role="status" className="flex items-center gap-1 text-xs text-muted"><Check size={14} /> Saved</span>}
        <label className="order-last flex w-full items-center gap-2 rounded-lg border border-line px-3 text-muted focus-within:border-accent focus-within:ring-1 focus-within:ring-accent sm:order-none sm:w-56">
          <Search size={15} />
          <input type="search" aria-label="Filter notes" placeholder="Search notes and tags" className="h-9 min-w-0 flex-1 bg-transparent text-sm text-ink placeholder:text-muted" value={query} onChange={e => setQuery(e.target.value)} />
        </label>
      <div className="flex rounded-lg bg-surface p-0.5">
        {[true, false].map(grid => <IconButton key={String(grid)} label={grid ? 'Tile view' : 'List view'}
          active={tiles === grid} icon={grid ? <LayoutGrid size={16} /> : <List size={17} />}
          onClick={() => {
            setTiles(grid);
            try { localStorage.setItem(layoutKey, grid ? 'tiles' : 'list'); } catch { /* Session only. */ }
          }} />)}
      </div>

      </div>
      {!archive && composer}
      <div className="mb-5 flex flex-wrap items-center gap-x-4 border-b border-line">
        {['All notes', 'Favorites', 'Archive'].map((label, i) => <button key={label} aria-pressed={archive ? i === 2 : i === Number(favorites)}
          className="mn-hit border-b-2 border-transparent py-2 text-sm font-medium text-muted hover:text-ink aria-pressed:border-accent aria-pressed:text-ink"
          onClick={() => { setFavorites(i === 1); setArchive(i === 2); }}>{label} <span className="text-2xs text-muted">{i === 2 ? notes.length - active.length : i ? active.filter(p => p.favorite).length : active.length}</span></button>)}
        <Button variant="ghost" size="sm" className="ml-auto" leftIcon={<Trash2 size={14} />} onClick={() => ws.setTrashOpen(true)}>Trash</Button>
      </div>
      {archive && <p className="mb-4 text-sm text-muted">Archived notes are hidden on this device only.</p>}
      <div ref={list}>
        {!filtered.length && <div className="py-12 text-center">
          <p className="font-medium">{query ? 'No matching notes' : archive ? 'No archived notes' : favorites ? 'No favorites yet' : 'Your first note starts above'}</p>
          {query ? <Button variant="ghost" onClick={() => setQuery('')}>Clear search</Button> :
            <p className="mt-1 text-sm text-muted">{archive ? 'Use the archive button on a note to move it here.' : favorites ? 'Star a note to keep it at the top.' : 'Write a thought, paste a link or start a checklist.'}</p>}
        </div>}
        {groups.map(({ title, items }) => items.length > 0 && <section key={title} className="mb-4">
          {!archive && !favorites && groups[0].items.length > 0 && <h2 className="mb-3 flex items-center gap-1.5 text-xs font-semibold text-muted">
            {title === 'Pinned' && <Pin size={13} />}{title}</h2>}
          <div className={tiles ? 'note-columns' : 'mx-auto max-w-3xl'}>
        {items.map(p => {
          const excerpt = p.noteExcerpt ?? '';
          const [first, ...rest] = excerpt.split('\n');
          const text = first.replace(/^#{1,6} +/, '').trim() === p.title ? rest.join('\n').trimStart() : excerpt;
          const paper = paperFor(p.id, p.noteColor);
          return <div key={p.id} draggable={tiles} onDragStart={e => {
              drag.current = p.id;
              e.dataTransfer.setData('text/plain', p.title);
            }} onDragEnd={() => { drag.current = ''; }} onDragOver={e => {
              if (drag.current) e.preventDefault();
            }} onDrop={e => {
              e.preventDefault();
              const source = drag.current;
              if (!source || source === p.id || ws.pages[source]?.favorite !== p.favorite) return;
              moveNote(source, p.id);
            }} data-paper={paper} data-editing={editing === p.id || undefined} data-new={saved === p.id || undefined}
            className="note-tile group relative mb-3 flex min-w-0 break-inside-avoid flex-col rounded-xl transition-colors md:mb-4" >
            <button disabled={saving} title={hasDraft ? 'Save draft and edit note' : 'Edit note'}
              className="flex flex-1 flex-col items-start rounded-xl px-3 pb-3 pt-4 md:px-4 text-left [overflow-wrap:anywhere] after:absolute after:inset-0 after:rounded-xl"
              onClick={() => save(true, p.id)}>
              <strong className="line-clamp-2 w-full pr-7 text-md font-semibold leading-snug tracking-[-0.015em]">{p.title}</strong>
              {text && <Preview text={text} />}
              {!!p.tags.length && <span className="mt-2 text-xs text-muted">{p.tags.map(t => '#' + t.name).join(' ')}</span>}
              <span className="mt-auto pb-8 pt-3 text-xs md:pb-0 md:pr-24 md:pt-6 text-muted">
                {p.visibility === 'team' ? 'Team · ' : p.shared ? 'Link shared · ' : ''}{relativeTime(p.updatedAt)}
              </span>
            </button>
            <IconButton label={(p.favorite ? 'Remove favorite ' : 'Favorite ') + p.title} active={p.favorite}
              className={'absolute right-1 top-[5px] hover:bg-black/5 dark:hover:bg-white/10 md:right-2 md:top-[13px] ' + (p.favorite ? 'bg-transparent text-amber-700 dark:text-amber-300' : '')}
              icon={<Star size={16} fill={p.favorite ? 'currentColor' : 'none'} />} onClick={() => ws.toggleFavorite(p.id)} />
            <IconButton className="absolute bottom-0 right-12 md:bottom-1.5 md:right-10" label={(archive ? 'Restore ' : 'Archive ') + p.title}
              icon={archive ? <ArchiveRestore size={16} /> : <Archive size={16} />}
              onClick={() => arrange({ archived: archive ? board.archived.filter(id => id !== p.id) : [...board.archived, p.id] })} />
            {p.role === 'owner' && <IconButton className="absolute bottom-0 right-[92px] md:bottom-1.5 md:right-[72px]" tone="danger" label={'Move ' + p.title + ' to Trash'}
              icon={<Trash2 size={16} />} onClick={() => ws.deletePage(p.id)} />}
            <NoteColor title={p.title} color={paper} onChange={value => ws.setNoteColor(p.id, value)} />
          </div>;
        })}

          </div>
        </section>)}
      </div>
    </div>
    </div>
    {current && <aside aria-label="Edit note" className="flex min-w-0 flex-1 flex-col xl:border-l xl:border-line">
      <div data-paper={paperFor(current.id, current.noteColor)} className="flex flex-wrap items-center gap-2 border-x-0 border-t-0 p-3">
        <Button variant="ghost" onClick={closeEditor} leftIcon={<X size={16} />}>Done</Button>
        <div className="min-w-0 flex-1"><TagChips page={current} compact /></div>
        {current.role === 'owner' && <IconButton label="Move note to trash" tone="danger" icon={<Trash2 size={16} />}
          onClick={() => { ws.deletePage(current.id); closeEditor(); }} />}
        <Button onClick={() => ws.select(current.id)} leftIcon={<ArrowUpRight size={16} />}>Open as page</Button>
      </div>
      <div className="scrollarea min-h-0 flex-1 overflow-auto">
        <div className="flex flex-wrap items-center gap-2 px-5 pt-3 text-xs text-muted">
          <p className="mr-auto">Paste images or type /voice to record audio.</p>
          {tiles && position >= 0 && siblings.length > 1 && <div className="flex items-center gap-2">
            Tile order on this device
            <IconButton label="Move note earlier" disabled={!position} icon={<ArrowUp size={15} />}
              onClick={() => moveNote(current.id, siblings[position - 1].id)} />
            <IconButton label="Move note later" disabled={position === siblings.length - 1} icon={<ArrowDown size={15} />}
              onClick={() => moveNote(current.id, siblings[position + 1].id)} />
          </div>}
        </div>
        <LazyEditor key={current.id + ':' + generation} docId={current.id} title={current.title} mode="page" fullWidth
          role={current.role} userName={user?.name ?? 'You'} onOpenDoc={ws.select}
          onSaved={() => { void ws.refresh().catch(() => toast('Could not refresh the board.')); }}
          onTitle={title => ws.applyTitleFromEditor(current.id, title)} onRemoteRewrite={() => setGeneration(n => n + 1)} />
      </div>
    </aside>}
  </div>;
}
