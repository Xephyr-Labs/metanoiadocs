import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowUpRight, BookOpen, ChevronRight, FileText, FolderKanban, Network, Plus, RefreshCw, Search, Settings2, Trash2 } from 'lucide-react';
import { useAuth } from '../../store/auth';
import { useWorkspace } from '../../store/workspace';
import { pageFrame, pageTitle } from '../ui/styles';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import { maps, loadKnowledge, type KnowledgeData, type MapSpec } from '../../lib/knowledge';
import type { ProjectRow } from '../../lib/tasksApi';
import { Report } from './Report';

const Graph = lazy(() => import('./KnowledgeMap'));
const count = (n: number, noun: string) => n + ' ' + noun + (n === 1 ? '' : 's');
const blank: MapSpec = { name: '', projectId: null, pageIds: [] };
const field = 'rounded-lg border border-line-strong bg-canvas px-3 py-2 text-base focus:border-accent';

export default function Knowledge() {
  const ws = useWorkspace();
  const [saved, setSaved] = useState<MapSpec[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [editing, setEditing] = useState<MapSpec>();
  const [address, setAddress] = useState(location.search);
  useEffect(() => {
    if (location.search !== address) setAddress(location.search);
  });
  const space = ws.currentSpaceId;
  const projects = ws.projects.filter(p => p.space_id === space && p.mode !== 'data');
  const url = new URLSearchParams(address);
  const id = url.get('map');
  const projectId = url.get('project');
  const selected = saved.find(m => m.id === id);
  const project = projects.find(p => p.id === (selected?.projectId ?? projectId));
  const spec = selected ?? (project && { ...blank, name: project.name, projectId: project.id });

  useEffect(() => {
    const back = () => { setAddress(location.search); setEditing(undefined); };
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, []);
  useEffect(() => {
    if (!space) return;
    let live = true;
    setLoading(true);
    setFailed(false);
    maps.list(space).then(rows => { if (live) setSaved(rows); })
      .catch(() => { if (live) setFailed(true); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [space, retry]);

  function navigate(spec?: MapSpec, replace = false) {
    const url = new URLSearchParams({ view: 'knowledge' });
    if (spec?.id) url.set('map', spec.id);
    else if (spec?.projectId) url.set('project', spec.projectId);
    history[replace ? 'replaceState' : 'pushState'](history.state, '', '/?' + url);
    setAddress(location.search);
    setEditing(undefined);
  }
  return <div className="knowledge-page scrollarea h-full overflow-y-auto bg-canvas" key={address}>
    <div className={pageFrame + ' max-w-[1180px]'}>
      {loading ? <p role="status">Loading maps…</p> : failed ? <Button onClick={() => setRetry(n => n + 1)}>Could not load maps. Retry</Button> :
        <>
        {editing && <SourceEditor initial={editing} projects={projects} cancel={() => setEditing(undefined)}
          saved={m => { setSaved(prev => [m, ...prev.filter(v => v.id !== m.id)]); navigate(m, !!editing.id); }}
          removed={() => { setSaved(prev => prev.filter(v => v.id !== editing.id)); navigate(undefined, true); }} />}
        <div hidden={!!editing}>
        {spec ? <MapView key={JSON.stringify([space, spec.projectId, spec.pageIds, project?.id])} spec={spec} project={project} back={() => navigate()} edit={() => setEditing(spec)} /> :
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className={pageTitle}>Knowledge</h1>
            <Button variant="primary" leftIcon={<Plus size={16} />} onClick={() => setEditing(blank)}>New map</Button>
          </div>
          {(id || projectId) && <p role="alert" className="mt-3 text-danger-strong">This map or project is unavailable in this space.</p>}
          <p className="mt-2 max-w-2xl text-md text-muted">Explore how a project evolved, what the team decided and what’s still open. Or build a map from documents you choose.</p>
          {!!saved.length && <section className="mt-8">
            <h2 className="mb-3 text-lg font-semibold">My maps</h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {saved.map(m => <button key={m.id} onClick={() => navigate(m)} className="flex min-w-0 items-center gap-3 rounded-xl border border-line p-4 text-left hover:bg-surface">
                <Network size={20} className="shrink-0 text-accent-strong" />
                <span className="min-w-0 flex-1"><strong className="block truncate text-md">{m.name}</strong>
                  <span className="text-xs text-muted">{m.projectId && 'Project · '}{count(m.pageIds.length, 'selected document')}</span></span>
                <ChevronRight size={16} />
              </button>)}
            </div>
          </section>}
          <div className="mt-9 grid gap-8 md:grid-cols-[1.6fr_1fr]">
            <section>
              <h2 className="mb-3 text-lg font-semibold">Explore a project</h2>
              {!projects.length && <p className="text-muted">No task projects in this space.</p>}
              {projects.map(p => <button key={p.id} className="flex w-full items-center gap-3 border-t border-line py-4 text-left hover:bg-surface"
                onClick={() => navigate({ ...blank, name: p.name, projectId: p.id })}>
                <FolderKanban size={19} className="text-muted" /><span className="flex-1 truncate font-medium">{p.name}</span><ArrowUpRight size={16} />
              </button>)}
            </section>
            <section className="self-start rounded-xl bg-surface p-6">
              <BookOpen className="mb-5 text-accent-strong" />
              <h2 className="text-lg font-semibold">Start with documents</h2>
              <p className="mb-5 mt-2 text-sm leading-6 text-muted">Bring together notes, plans and release logs. Each finding links back to its source.</p>
              <Button onClick={() => setEditing(blank)}>Select documents</Button>
            </section>
          </div>
        </>}
        </div>
        </>}
    </div>
  </div>;
}

function SourceEditor({ initial, projects, saved, cancel, removed }: {
  initial: MapSpec; projects: ProjectRow[]; saved: (m: MapSpec) => void; cancel: () => void; removed: () => void;
}) {
  const ws = useWorkspace();
  const [name, setName] = useState(initial.name);
  const [projectId, setProject] = useState(initial.projectId || '');
  const [ids, setIds] = useState(initial.pageIds);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pages = Object.values(ws.pages).filter(p => p.kind === 'doc' && p.spaceId === ws.currentSpaceId)
    .sort((a,b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  const filtered = pages.filter(p => (p.title + ' ' + p.tags.map(t => t.name).join(' ')).toLowerCase().includes(query.toLowerCase()));
  const unavailable = ids.filter(id => !pages.some(p => p.id === id));
  const missingProject = !!projectId && !projects.some(p => p.id === projectId);
  async function submit(remove = false) {
    if (busy) return;
    setBusy(true);
    try {
      if (remove && initial.id) { await maps.remove(initial.id); removed(); }
      else saved(await maps.save(ws.currentSpaceId, { id: initial.id, name, projectId: projectId || null, pageIds: ids }));
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  return <div className="mx-auto max-w-3xl">
    <Button variant="ghost" onClick={cancel} leftIcon={<ArrowLeft size={15} />}>Back</Button>
    <h1 className={pageTitle + ' my-5'}>{initial.id ? 'Edit map' : 'New knowledge map'}</h1>
    <p className="mb-6 text-muted">Only you can see this map. Opening it reads the latest saved sources you have access to.</p>
    <div className="grid gap-4 sm:grid-cols-2">
      <label className="grid gap-2 font-medium">Map name<input maxLength={100} className={field} placeholder="Product history" value={name} onChange={e => setName(e.target.value)} /></label>
      <label className="grid min-w-0 gap-2 font-medium">Project<select className={field + ' min-w-0'} value={projectId} onChange={e => setProject(e.target.value)}>
        <option value="">Documents only</option>
        {missingProject && <option value={projectId} disabled>Unavailable project</option>}
        {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select></label>
    </div>
    {missingProject && <p role="alert" className="mt-2 text-sm text-danger-strong">Choose an available project or Documents only.</p>}
    {!!unavailable.length && <Button variant="ghost" onClick={() => setIds(ids.filter(id => !unavailable.includes(id)))}>Remove unavailable documents ({unavailable.length})</Button>}
    {projectId && !missingProject && <p className="mt-2 text-sm text-muted">Includes tasks, active decisions and their revisions, the brief and linked task pages.</p>}
    <div className="mb-2 mt-7 flex items-center justify-between"><strong>Documents · {ids.length} of 100 selected</strong>
      <Button size="sm" variant="ghost" onClick={() => setIds([])}>Clear</Button></div>
    <label className="flex items-center gap-2 rounded-lg border border-line px-3"><Search size={16} />
      <input aria-label="Find documents" placeholder="Search titles and tags" className="h-10 min-w-0 flex-1 bg-transparent" value={query} onChange={e => setQuery(e.target.value)} /></label>
    <div className="scrollarea mt-2 max-h-[40dvh] overflow-y-auto">
      {filtered.map(p => <label key={p.id} className="flex cursor-pointer items-center gap-3 rounded-lg p-3 hover:bg-surface">
        <input type="checkbox" checked={ids.includes(p.id)} disabled={!ids.includes(p.id) && ids.length >= 100}
          onChange={e => setIds(e.target.checked ? [...ids, p.id] : ids.filter(id => id !== p.id))} />
        <FileText size={15} /><span className="min-w-0 flex-1 truncate">{p.title}</span>
        <span className="text-xs text-muted">{p.visibility === 'private' && 'Private'}</span>
      </label>)}
      {!filtered.length && <p className="py-6 text-muted">No matching documents.</p>}
    </div>
    {error && <p role="alert" className="text-danger-strong">{error}</p>}
    <div className="mt-4 flex items-center justify-end gap-2 border-t border-line pt-4">
      {initial.id && <IconButton tone="danger" disabled={busy} label="Delete map" icon={<Trash2 size={16} />}
        onClick={() => { if (confirm('Delete this map? Its source documents and tasks will stay unchanged.')) void submit(true); }} />}
      <Button disabled={busy} onClick={cancel}>Cancel</Button>
      <Button disabled={busy || missingProject || !name.trim() || (!projectId && !ids.length)} variant="primary" onClick={() => submit()}>{initial.id ? 'Save changes' : 'Create map'}</Button>
    </div>
  </div>;
}

function MapView({ spec, project, back, edit }: { spec: MapSpec; project?: ProjectRow; back: () => void; edit: () => void }) {
  const { currentSpaceId } = useWorkspace();
  const { user } = useAuth();
  const visitedKey = ['mn-knowledge-visit', user?.id, currentSpaceId, spec.id || project?.id].join(':');
  const [previous] = useState(() => {
    try { return Number(localStorage.getItem(visitedKey)) || 0; } catch { return 0; }
  });
  const [data, setData] = useState<KnowledgeData>();
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [revision, setRevision] = useState(0);
  const [graph, setGraph] = useState(false);
  const key = JSON.stringify([spec.id, spec.pageIds, project?.id, project?.doc_id, currentSpaceId, revision]);
  const selection = useMemo(() => ({ spec, project }), [key]);
  useEffect(() => {
    let live = true;
    setRefreshing(true);
    setError('');
    loadKnowledge(currentSpaceId, selection.spec, selection.project)
      .then(value => {
        if (!live) return;
        setData(value);
        try { localStorage.setItem(visitedKey, String(Date.now())); } catch { /* History still works. */ }
      })
      .catch(() => { if (live) setError('Could not load the sources. Refresh to try again.'); })
      .finally(() => { if (live) setRefreshing(false); });
    return () => { live = false; };
  }, [selection, currentSpaceId, visitedKey]);
  return <>
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="ghost" leftIcon={<ArrowLeft size={15} />} onClick={back}><span className="hidden md:inline">Knowledge</span><span className="md:hidden">All maps</span></Button>
      <div className="flex-1" />
      <IconButton disabled={refreshing} label="Refresh sources" icon={<RefreshCw size={16} />} onClick={() => setRevision(n => n+1)} />
      <Button size="sm" leftIcon={<Settings2 size={14} />} onClick={edit}>{spec.id ? 'Edit map' : 'Save map'}</Button>
    </div>
    <h1 className={pageTitle + ' mt-3 break-words'}>{spec.name}</h1>
    {error ? <p role="alert" className="mt-5">{error}</p> : !data ? <p role="status" className="mt-5">Reading the latest saved sources…</p> :
      <>
        <div className="mb-2 mt-1 flex flex-wrap items-center gap-x-3 text-sm text-muted">
          <span>{count(data.tasks.length, 'task')} · {count(data.pages.length, 'document')}</span>
          <Button size="sm" variant="ghost" leftIcon={graph ? <BookOpen size={15} /> : <Network size={15} />} onClick={() => setGraph(!graph)}>{graph ? 'Back to overview' : 'Connections'}</Button>
        </div>
        {data.warnings.map(w => <p key={w} role="status" className="my-2 text-sm text-danger-strong">{w}</p>)}
        {graph && <Suspense fallback="Drawing connections…"><Graph data={data} project={project} /></Suspense>}
        <div hidden={graph}><Report revision={revision} data={data} project={project} previous={previous} /></div>
      </>}
  </>;
}
