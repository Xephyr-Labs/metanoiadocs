import { useEffect, useMemo, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { diffWordsWithSpace } from 'diff';
import { relativeTime } from '../../lib/time';
import { docsApi } from '../../lib/docsApi';
import { STATUS_LABEL, tasksApi, type AnyTaskRow } from '../../lib/tasksApi';
import { useWorkspace } from '../../store/workspace';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';

function Comparison({ left, right, close }: { left: string; right: string; close: () => void }) {
  const { pages } = useWorkspace();
  const [text, setText] = useState<string[]>();
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    Promise.all([left, right].map(id => docsApi.markdown(id)))
      .then(rows => { if (live) setText(rows.map(r => r.markdown)); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [left, right, attempt]);
  const changes = useMemo(() => text && diffWordsWithSpace(text[0], text[1], { maxEditLength: 3000, timeout: 250 }), [text]);
  return <Modal open title="Compare saved text" width={1250} className="h-[85dvh]" onOpenChange={v => !v && close()}>
    <p role="status" className="border-b border-line p-3 text-sm text-muted">
      {failed ? 'Could not read both pages.' : !text ? 'Loading…' : !changes ? 'Too many changes to highlight. Showing both texts.' :
        changes.some(c => c.added || c.removed) ? 'Removed on the left · Added on the right' : 'Identical text'}
      {' · '}Saved Markdown only. Recent edits and visual blocks may be missing.
    </p>
    {failed && <Button className="self-start m-3" onClick={() => { setFailed(false); setAttempt(n => n + 1); }}>Retry comparison</Button>}
    {text && <div className="grid min-h-0 flex-1 grid-cols-2 divide-x divide-line">
      {[left, right].map((id, side) => <section key={id} className="overflow-auto px-5 pb-5">
        <h3 className="sticky top-0 bg-canvas py-3 font-semibold">{pages[id]?.title}
          <span className="ml-2 text-xs font-normal text-muted">Edited {relativeTime(pages[id]?.updatedAt)}</span></h3>
        <div className="whitespace-pre-wrap break-words text-base leading-relaxed">
          {changes ? changes.map((c, i) => {
            if (side ? c.removed : c.added) return null;
            if (c.removed) return <del key={i} className="bg-rose-500/20">{c.value}</del>;
            if (c.added) return <ins key={i} className="bg-emerald-500/20">{c.value}</ins>;
            return c.value;
          }) : text[side]}
        </div>
      </section>)}
    </div>}
  </Modal>;
}

function Reference({ id }: { id: string }) {
  const [html, setHtml] = useState<string | null>();
  useEffect(() => {
    let live = true;
    docsApi.preview(id).then(r => { if (live) setHtml(r.html); }).catch(() => { if (live) setHtml(null); });
    return () => { live = false; };
  }, [id]);
  if (!html) return <p className="text-muted">{html === null ? 'Preview unavailable.' : html === '' ? 'No text to preview.' : 'Loading…'}</p>;
  // Same escaped print renderer as PagePreview.
  return <div className="mn-page-preview-body" dangerouslySetInnerHTML={{ __html: html }} />;
}

export default function SplitView({ id }: { id: string }) {
  const ws = useWorkspace();
  const [tasks, setTasks] = useState<AnyTaskRow[] | null>();
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState('');
  const [compare, setCompare] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let live = true;
    tasksApi.allTasks().then(r => { if (live) setTasks(r.tasks); }).catch(() => { if (live) setTasks(null); });
    return () => { live = false; };
  }, [revision]);
  const pages = Object.values(ws.pages).filter(p => p.spaceId === ws.currentSpaceId && p.kind === 'doc' && p.id !== id);
  const matches = (label: string) => label.toLowerCase().includes(query.trim().toLowerCase());
  const page = pages.find(p => p.id === selected);
  const localTasks = tasks?.filter(t => t.space_id === ws.currentSpaceId);
  const task = localTasks?.find(t => t.id === selected);
  const refId = page?.id ?? task?.doc_id;
  return <aside aria-label="Reference" className="flex w-[45%] min-w-0 flex-col border-l border-line bg-canvas text-sm">
    <header className="flex items-center gap-1 border-b border-line p-2">
      {page || task ? <Button size="sm" variant="ghost" onClick={() => setSelected('')}>Change</Button> : <strong className="px-2">Split view</strong>}
      <div className="flex-1" />
      {page && <Button size="sm" onClick={() => setCompare(true)}>Compare</Button>}
      <IconButton label="Refresh reference" icon={<RefreshCw size={15} />} onClick={() => setRevision(v => v + 1)} />
      <IconButton label="Close split view" icon={<X size={16} />} onClick={() => ws.setSplitId(null)} />
    </header>
    {page || task ? <div className="scrollarea overflow-auto break-words p-5">
      <p className="text-xs text-muted">Read-only · Saved preview</p>
      <h2 className="mb-4 mt-2 text-xl font-semibold">{page?.title ?? task?.title}</h2>
      {task && <div className="mb-5 space-y-2 rounded-lg bg-surface p-3">
        <p>{task.project_name} · {STATUS_LABEL[task.status]} · {task.progress}%</p>
        <p>{task.assignees.map(a => a.name).join(', ') || 'Unassigned'}</p>
        <p>{task.due_at ? 'Due ' + task.due_at.slice(0, 10) : 'No due date'}</p>
        <Button size="sm" onClick={() => ws.openProject(task.project_id, task.id)}>Open task</Button>
      </div>}
      {refId && <Reference key={refId + revision} id={refId} />}
      {page && compare && <Comparison left={id} right={page.id} close={() => setCompare(false)} />}
    </div> : <>
      <input aria-label="Find reference" className="flex-none m-3 rounded-md border border-line bg-transparent p-2" placeholder="Find a document or task…" value={query} onChange={e => setQuery(e.target.value)} />
      <div className="scrollarea overflow-auto px-3 pb-4">
        {['Documents', 'Tasks'].map((label, i) => {
          const rows = i ? localTasks?.filter(t => matches(t.title + ' ' + t.project_name)) : pages.filter(p => matches(p.title));
          return <section key={label}>
            <h3 className="p-2 font-medium text-muted">{label}</h3>
            {rows?.map(r => <button key={r.id} className="block w-full truncate rounded-md p-2 text-left hover:bg-hover" onClick={() => setSelected(r.id)}>
              {'project_name' in r ? r.project_name + ' · ' : r.icon + ' '}{r.title}
            </button>)}
            {!rows?.length && <p className="px-2 text-muted">{rows ? 'No matches' : tasks === null ? 'Could not load tasks.' : 'Loading…'}</p>}
          </section>;
        })}
      </div>
    </>}
  </aside>;
}
