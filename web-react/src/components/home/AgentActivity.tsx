import { useEffect, useState } from 'react';
import { Bot, ChevronDown, RefreshCw } from 'lucide-react';
import { docsApi, type AgentSummary } from '../../lib/docsApi';
import type { NeedsPayload } from '../../lib/tasksApi';
import { relativeTime } from '../../lib/time';
import { useWorkspace } from '../../store/workspace';
import { openReview } from '../../lib/reviewMode';
import { focusSuggestion } from '../../editor/suggest/rail';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';

type Change = { id: string; kind: string; label?: string; before: string; after: string; mainChanged?: boolean };
function Preview({ id, inlineDoc }: { id: string; inlineDoc?: string }) {
  const [changes, setChanges] = useState<Change[] | null>();
  useEffect(() => {
    let live = true;
    const request = inlineDoc
      ? docsApi.inlineSuggestions(inlineDoc).then(items => items.filter(item => item.id === id))
      : docsApi.suggestion(id).then(d => d.changes);
    request.then(items => { if (live) setChanges(items); })
      .catch(() => { if (live) setChanges(null); });
    return () => { live = false; };
  }, [id, inlineDoc]);
  if (!changes?.length) return <p role="status" className="py-2 text-xs text-muted">
    {changes === undefined ? 'Loading changes…' : changes === null ? 'Preview unavailable. Open the review to retry.' : 'No changes left.'}
  </p>;
  return <div className="mn-reveal my-2 space-y-2 text-sm">
    {changes.slice(0, 3).map(c => <div key={c.id} className="break-words">
      <p className="mb-1 text-xs capitalize text-muted">{c.label && c.label + ' · '}{c.kind}{c.mainChanged && ' · Page edited since draft'}</p>
      {c.before && <del className="line-clamp-3 rounded px-2 py-1" style={{ background: 'var(--sugg-del-bg)', color: 'var(--sugg-del-fg)' }}>{c.before}</del>}
      {c.after && <ins className="line-clamp-3 rounded px-2 py-1 no-underline" style={{ background: 'var(--sugg-ins-bg)', color: 'var(--sugg-ins-fg)' }}>{c.after}</ins>}
    </div>)}
    {changes.length > 3 && <p className="text-xs text-muted">{changes.length - 3} more in review</p>}
  </div>;
}

export function AgentActivity({ needs }: { needs: NeedsPayload | null }) {
  const ws = useWorkspace();
  const [runs, setRuns] = useState<AgentSummary[]>([]);
  const [expanded, setExpanded] = useState(false);
  const [preview, setPreview] = useState('');
  const [failed, setFailed] = useState(false);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let live = true;
    let timer: number;
    async function load() {
      try {
        const data = await docsApi.agentSummary();
        if (!live) return;
        setRuns(data);
        setFailed(false);
      } catch { if (live) setFailed(true); }
      if (live && expanded) timer = window.setTimeout(load, 30000);
    }
    void load();
    return () => { live = false; window.clearTimeout(timer); };
  }, [expanded, refresh]);
  const drafts = needs?.review.filter(r => r.writerVia === 'agent' || r.writerVia === 'ai') ?? [];
  if (!runs.length && !drafts.length && !failed) return null;
  const running = runs.filter(a => a.last_run.status === 'running').length;
  return <section className="mb-6 border-y border-line" aria-label="Agent activity">
    <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}
      className="flex min-h-12 w-full items-center gap-2 py-3 text-left text-sm font-semibold">
      <Bot size={17} className="text-muted" /> Agent activity
      <span className="ml-auto text-xs font-medium text-accent-strong">
        {[running && running + ' running', drafts.length && drafts.length + ' to review'].filter(Boolean).join(' · ') || (failed ? 'Retry' : 'Latest runs')}
      </span>
      <ChevronDown size={15} className={expanded ? 'rotate-180' : ''} />
    </button>
    {expanded && <div className="mn-reveal pb-3">
      {drafts.map(r => <div key={r.suggestionId} className="mb-2 rounded-lg bg-surface p-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-0 flex-1 basis-44"><p className="truncate text-sm font-medium">{r.docTitle || 'Untitled'}</p>
            <p className="text-xs text-muted">{r.writerVia === 'ai' ? 'AI draft' : r.authorName} · Awaiting review</p></div>
          <Button aria-expanded={preview === r.suggestionId} onClick={() => setPreview(preview === r.suggestionId ? '' : r.suggestionId)}>Preview</Button>
          <Button variant="primary" onClick={() => {
            ws.select(r.docId);
            if (r.inline) focusSuggestion(r.suggestionId); else openReview(r.suggestionId, r.docId);
          }}>Review</Button>
        </div>
        {preview === r.suggestionId && <Preview id={preview} inlineDoc={r.inline ? r.docId : undefined} />}
      </div>)}
      {(failed || runs.length > 0) && <div className="flex items-center justify-between text-xs text-muted">Your latest runs across spaces
        <IconButton icon={<RefreshCw size={14} />} label="Refresh agent runs" onClick={() => setRefresh(n => n+1)} /></div>}
      {failed && <p role="alert" className="text-sm text-danger-strong">Unable to refresh runs. Try again.</p>}
      {runs.map(a => {
        const run = a.last_run;
        return <div key={a.id} className="flex items-center gap-3 py-2 text-sm">
          <span className="min-w-0 flex-1 truncate">{a.name}</span>
          <span className={run.status === 'failed' ? 'text-danger-strong' : run.status === 'running' ? 'text-accent-strong' : 'text-muted'}>
            {{ failed: 'Failed', done: 'Completed', running: 'Running' }[run.status]}</span>
          <time className="text-xs text-muted">{relativeTime(run.finished_at ?? run.started_at)}</time>
        </div>;
      })}
    </div>}
  </section>;
}
