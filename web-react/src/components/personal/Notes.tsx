import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, CheckSquare, LayoutGrid, List, ListChecks, Lock, Search, Square, Star, StickyNote, X } from 'lucide-react';
import { docsApi } from '../../lib/docsApi';
import { MOD_LABEL } from '../../lib/hotkeys';
import { relativeTime } from '../../lib/time';
import { toast } from '../../lib/toast';
import { useAuth } from '../../store/auth';
import { useWorkspace } from '../../store/workspace';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import { useMediaQuery } from '../../hooks/useMediaQuery';

import { NoteColor, paperFor, papers } from './NoteColor';

function Preview({ text }: { text: string }) {
  return <span className="mt-1 line-clamp-4 whitespace-pre-wrap text-base text-muted">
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

export default function Notes() {
  const ws = useWorkspace();
  const { user } = useAuth();
  if (!user || !ws.currentSpaceId) return null;
  const key = 'mn-note:' + user.id + ':' + ws.currentSpaceId;
  return <Notebook key={key} storageKey={key} />;
}

function Notebook({ storageKey }: { storageKey: string }) {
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
  }, [body, phone]);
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

  const notes = Object.values(ws.pages).filter(p => p.spaceId === ws.currentSpaceId && p.noteExcerpt !== undefined);
  const color = draftColor ?? papers[notes.length % papers.length];
  useEffect(() => {
    try {
      if (hasDraft) sessionStorage.setItem(storageKey + ':color', color);
      else sessionStorage.removeItem(storageKey + ':color');
    } catch { /* Draft colors are optional when storage is blocked. */ }
  }, [hasDraft, color, storageKey]);

  const filtered = notes.filter(p => (!favorites || p.favorite) &&
    (p.title + ' ' + p.noteExcerpt).toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => Number(b.favorite) - Number(a.favorite) || Date.parse(b.updatedAt) - Date.parse(a.updatedAt));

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
        setFavorites(false);
        await ws.refresh().catch(() => toast('Note saved. Reload to see it.'));
        setSaved(row.id);
        if (close) toast('Private note saved');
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
    if (close) ws.setPersonalTool(null);
    else input.current?.focus();
    if (openId) ws.select(openId);
  }

  return <Modal open title="Notes" bare mobilePage focusPanel width={840} className={notes.length > 3 ? "h-[min(72dvh,640px)] max-h-[86dvh]" : "max-h-[86dvh]"}
    onOpenChange={open => { if (!open) void save(true); }}>
    <div className="flex shrink-0 items-center gap-2 px-4 py-2 md:px-6 md:py-4">
      <StickyNote size={22} className="fill-amber-200 text-amber-900 dark:fill-amber-400 dark:text-amber-950" />
      <h2 className="mr-auto text-xl font-semibold tracking-tight">Notes</h2>
      {saved && <span role="status" className="flex items-center gap-1 text-xs text-muted"><Check size={14} /> Saved</span>}
      <div className="flex rounded-lg bg-surface p-0.5">
        {[true, false].map(grid => <IconButton key={String(grid)} label={grid ? 'Tile view' : 'List view'}
          active={tiles === grid} icon={grid ? <LayoutGrid size={16} /> : <List size={17} />}
          onClick={() => {
            setTiles(grid);
            try { localStorage.setItem(layoutKey, grid ? 'tiles' : 'list'); } catch { /* Session only. */ }
          }} />)}
      </div>
      <IconButton icon={<X size={17} />} label="Close notes" onClick={() => save(true)} />
    </div>
    <div className="scrollarea flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div data-paper={color} className="note-composer mx-4 mb-4 shrink-0 rounded-xl px-4 py-3 md:mx-6">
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
        <div className="mt-1 flex flex-wrap items-center gap-1">
          <IconButton label="Toggle checklist" className="-ml-[13px] md:-ml-[5px]" disabled={saving} icon={<ListChecks size={18} />} onClick={insertChecklist} />
          <NoteColor color={color} disabled={saving} onChange={value => { setDraftColor(value); input.current?.focus(); }} />
          <span className="mr-auto flex items-center gap-1 text-2xs"><Lock size={12} /> Private{!phone && ' · Saves on close'}</span>
          {!hasDraft && phone && <span className="text-2xs">Saves on close</span>}
          {hasDraft && <>
            <Button size="sm" variant="ghost" disabled={saving} onClick={() => { write(''); setDraftColor(null); input.current?.focus(); }}>Discard</Button>
            <Button size="sm" variant="primary" disabled={saving} onClick={() => save(false)}>{saving ? 'Saving…' : 'Save note'}</Button>
          </>}
        </div>
        {hasDraft && <div className="mt-1 text-right text-2xs">{phone ? 'Saves on close' : MOD_LABEL + ' + Enter to save and close'}</div>}
        {error && <p role="alert" className="mt-2 text-sm text-danger-strong">{error}</p>}
      </div>
      {!!notes.length && <div className="sticky top-0 z-10 flex shrink-0 flex-wrap items-center justify-between gap-2 bg-canvas px-4 pb-3 pt-1 md:px-6">
        <div className="flex items-center gap-3">
          {['All notes', 'Favorites'].map((label, i) => <button key={label} aria-pressed={favorites === !!i}
            className={'mn-hit border-b-2 py-1.5 text-sm font-medium ' + (favorites === !!i ? 'border-accent text-ink' : 'border-transparent text-muted hover:text-ink')}
            onClick={() => setFavorites(!!i)}>{label} <span className="text-2xs tabular-nums text-muted">{i ? notes.filter(p => p.favorite).length : notes.length}</span></button>)}
        </div>
        <label className="flex w-full items-center gap-2 rounded-lg bg-surface px-3 text-muted focus-within:ring-1 focus-within:ring-accent sm:w-64">
          <Search size={15} />
          <input type="search" aria-label="Filter notes" placeholder="Search titles and previews" className="h-9 min-w-0 flex-1 bg-transparent text-sm text-ink placeholder:text-muted" value={query} onChange={e => setQuery(e.target.value)} />
        </label>
      </div>}
      <div ref={list} className={'grid grow content-start bg-surface-2 p-3 md:px-6 md:pb-6 ' +
        (tiles ? 'grid-cols-1 min-[350px]:grid-cols-2 md:grid-cols-3 gap-2 md:gap-3' : 'grid-cols-1 gap-2')}>
        {!filtered.length && <div className="col-span-full py-8 text-center">
          <p className="font-medium">{query ? 'No matching notes' : favorites ? 'No favorites yet' : 'Your first note starts above'}</p>
          {query ? <Button variant="ghost" onClick={() => setQuery('')}>Clear search</Button> :
            <p className="mt-1 text-sm text-muted">{favorites ? 'Star a note to keep it at the top.' : 'Save a thought here, then open it as a page whenever you like.'}</p>}
        </div>}
        {filtered.map(p => {
          const excerpt = p.noteExcerpt ?? '';
          const text = excerpt.split('\n')[0] === p.title ? excerpt.slice(p.title.length).trimStart() : excerpt;
          const paper = paperFor(p.id, p.noteColor);
          return <div key={p.id} data-paper={paper} data-new={saved === p.id || undefined}
            className={'note-tile relative flex min-w-0 flex-col rounded-xl transition-colors ' +
              (tiles ? 'min-h-40 md:min-h-44' : '')}>
            <button disabled={saving} title={hasDraft ? 'Save draft and open page' : 'Open as page'}
              className="flex flex-1 flex-col items-start rounded-xl px-3 pb-3 pt-4 md:px-4 text-left [overflow-wrap:anywhere] after:absolute after:inset-0 after:rounded-xl"
              onClick={() => save(true, p.id)}>
              <strong className="line-clamp-2 w-full pr-7 text-md font-semibold">{p.title}</strong>
              {text && <Preview text={text} />}
              <span className="mt-auto pr-7 pt-4 text-2xs text-muted">
                {p.visibility === 'team' ? 'Team · ' : p.shared ? 'Link shared · ' : ''}{relativeTime(p.updatedAt)}
              </span>
            </button>
            <IconButton label={(p.favorite ? 'Remove favorite ' : 'Favorite ') + p.title} active={p.favorite}
              className={'absolute right-1 top-[5px] hover:bg-black/5 dark:hover:bg-white/10 md:right-2 md:top-[13px] ' + (p.favorite ? 'bg-transparent text-amber-700 dark:text-amber-300' : '')}
              icon={<Star size={16} fill={p.favorite ? 'currentColor' : 'none'} />} onClick={() => ws.toggleFavorite(p.id)} />
            <NoteColor title={p.title} color={paper} onChange={value => ws.setNoteColor(p.id, value)} />
          </div>;
        })}
      </div>
    </div>
  </Modal>;
}
