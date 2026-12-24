/* Hallmark · component: document metadata band · genre: modern-minimal
 * theme: project tokens (index.css) · states: default · hover (tags) ·
 * focus-visible · empty (no editor yet — renders nothing)
 */
import { Heart, Volume2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Intelligence } from '../../lib/docsApi';
import { avatarFor } from '../../lib/avatar';
import { cn } from '../../lib/cn';
import { requestListen } from '../../lib/listenSignal';
import { calendarDate, fullTime, relativeTime } from '../../lib/time';
import type { Page } from '../../lib/types';
import { useWorkspace } from '../../store/workspace';
import { ActorMark } from '../ui/ActorMark';
import { TagChips } from './TagChips';
import { VerifyBadge } from './VerifyBadge';
import { TagSuggestions } from './TagSuggestions';

/** Reading speed for prose, the number every "N min read" uses. */
const WORDS_PER_MINUTE = 200;

function readingMinutes(root: Element | null): number {
  const text = (root as HTMLElement | null)?.innerText ?? '';
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / WORDS_PER_MINUTE));
}

/**
 * Who touched this page, when, and how long it takes to read — directly under
 * the title, which is where every document tool puts it.
 *
 * BlockSuite owns the title, so this cannot be rendered above the editor: it is
 * portalled into a host inserted immediately after `.doc-title-container`. That
 * is also what lets the tags sit *below* the title instead of above it, where
 * they used to be the first thing on the page.
 */
export function DocMetaBand({
  editor,
  page,
  suggested,
  savedTick,
}: {
  editor: Element | null;
  page: Page;
  suggested: Intelligence['suggestedTags'];
  savedTick: number;
}) {
  const ws = useWorkspace();
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [minutes, setMinutes] = useState(1);

  useEffect(() => {
    // After <doc-title> itself, not after `.doc-title-container` — the
    // container is INSIDE doc-title, and anything in that subtree is read as
    // part of the page's title.
    const title = editor?.querySelector('doc-title');
    if (!title) return;
    const el = document.createElement('div');
    el.className = 'mn-doc-meta';
    title.insertAdjacentElement('afterend', el);
    setHost(el);
    return () => { el.remove(); setHost(null); };
  }, [editor]);

  // Recount on each save, so the estimate tracks the document being written.
  useEffect(() => { setMinutes(readingMinutes(editor)); }, [editor, savedTick, page.id]);

  if (!host) return null;
  // The name is whoever touched it last; on a page nobody has edited since it
  // was made, that is nobody, and the person who made it is the honest answer.
  const edited = page.updatedByName;
  const who = edited ?? page.createdByName;
  const avatar = who ? avatarFor(who) : null;

  return createPortal(
    <div className="mb-3 mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-2xs text-faint">
      {avatar && who && (
        <span className="flex items-center gap-1.5">
          <span
            className="flex h-[18px] w-[18px] items-center justify-center rounded-full text-[8px] font-semibold leading-none text-white"
            style={{ background: avatar.color }}
          >
            {avatar.initials}
          </span>
          <span className="text-muted">{who}</span>
          {edited && <ActorMark kind={page.updatedByKind} via={page.updatedVia} name={who} />}
        </span>
      )}
      {edited && (
        <span className="flex items-center gap-x-2">
          <span title={fullTime(page.updatedAt)}>Edited {relativeTime(page.updatedAt)}</span>
          <span aria-hidden>·</span>
        </span>
      )}
      {/* A fixed date, always there: "edited 2h ago" says nothing about how
          old the page is. */}
      {/* Each dot ends its item rather than starting the next, so a wrapped
          line never opens on a lone separator. */}
      <span className="flex items-center gap-x-2">
        <span title={fullTime(page.createdAt ?? page.updatedAt)}>Created {calendarDate(page.createdAt ?? page.updatedAt)}</span>
        <span aria-hidden>·</span>
      </span>
      <span className="flex items-center gap-x-2"><span>{minutes} min read</span><span aria-hidden>·</span></span>
      <button
        type="button"
        // Keeps the selected text selected, so Listen can read just that.
        onPointerDown={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.preventDefault()}
        onClick={requestListen}
        title="Read this page, or the selected text, aloud"
        className="flex items-center gap-1 rounded-full border border-line px-2 py-0.5 font-medium text-muted transition-colors hover:bg-hover hover:text-ink"
      >
        <Volume2 size={12} /> Listen
      </button>
      {page.kind !== 'task' && <VerifyBadge page={page} />}
      <button
        type="button"
        onClick={() => ws.toggleLove(page.id)}
        aria-pressed={page.loved}
        aria-label={page.loved ? 'Remove your love from this page' : 'Love this page'}
        title={page.loved ? 'You love this page' : 'Love this page'}
        className={cn(
          'flex items-center gap-1 rounded-full px-1.5 py-0.5 transition-colors hover:bg-hover',
          page.loved ? 'text-danger-strong' : 'text-faint hover:text-ink',
        )}
      >
        <Heart size={12} fill={page.loved ? 'currentColor' : 'none'} />
        {page.loveCount > 0 && <span>{page.loveCount}</span>}
      </button>
      <TagChips page={page} trailing={<TagSuggestions pageId={page.id} suggested={suggested} />} compact />
    </div>,
    host,
  );
}
