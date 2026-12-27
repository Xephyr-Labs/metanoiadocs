import { useEffect, useMemo, useRef, useState } from 'react';
import { Network } from 'lucide-react';
import { init, use } from 'echarts/core';
import { GraphChart } from 'echarts/charts';
import { CanvasRenderer } from 'echarts/renderers';
import { docsApi } from '../../lib/docsApi';
import { tasksApi, type TaskRow } from '../../lib/tasksApi';
import { useWorkspace } from '../../store/workspace';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';

use([GraphChart, CanvasRenderer]);
type Node = { id: string; name: string; kind: 'page' | 'tag' | 'task' | 'project' };
type Edge = { source: string; target: string; reason: string };
const colors = { page: '#3982df', tag: '#d78b20', task: '#159b84', project: '#9064dc' };

function Graph({ nodes, edges, choose }: { nodes: Node[]; edges: Edge[]; choose: (id: string) => void }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = host.current!;
    const chart = init(el);
    chart.setOption({ animation: false, series: [{
      type: 'graph', layout: 'force', roam: true, draggable: true,
      force: { repulsion: 450, edgeLength: [95, 160], gravity: 0.12, initLayout: 'circular', layoutAnimation: false },
      label: { show: true, position: 'bottom', color: getComputedStyle(el).color, width: 112, overflow: 'truncate' },
      lineStyle: { color: '#8997ac', width: 1.5, opacity: 0.68 },
      emphasis: { focus: 'adjacency' },
      data: nodes.map(n => ({ ...n, symbolSize: n.kind === 'project' ? 30 : 18, itemStyle: { color: colors[n.kind] } })),
      links: edges,
    }] });
    chart.on('click', e => { if (e.dataType === 'node') choose(nodes[e.dataIndex].id); });
    const resize = new ResizeObserver(() => chart.resize());
    resize.observe(el);
    return () => { resize.disconnect(); chart.dispose(); };
  }, [nodes, edges, choose]);
  return <div className="min-h-0 flex-1" ref={host} aria-label="Relationship graph" />;
}

export default function KnowledgeMap() {
  const ws = useWorkspace();
  const pages = useMemo(() => Object.values(ws.pages).filter(p => p.kind === 'doc' && p.spaceId === ws.currentSpaceId)
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)), [ws.pages, ws.currentSpaceId]);
  const [ids, setIds] = useState(() => [...new Set([ws.currentId, ...pages.map(p => p.id)])]
    .slice(0, 9).filter((id): id is string => !!id && pages.some(p => p.id === id)).slice(0, 8));
  const [projectId, setProjectId] = useState(ws.view === 'project' ? ws.activeProjectId ?? '' : '');
  const project = ws.projects.find(p => p.id === projectId);
  const [tasks, setTasks] = useState<TaskRow[]>([]);
  const requests = useRef(new Map<string, Promise<string[]>>());
  const [links, setLinks] = useState<Record<string, string[]>>({});
  const [query, setQuery] = useState('');
  const [focus, setFocus] = useState('');
  const [status, setStatus] = useState('');
  useEffect(() => {
    let live = true;
    setStatus('Loading connections…');
    setLinks({});
    setTasks([]);
    if (projectId) {
      tasksApi.projectTasks(projectId).then(rows => {
        if (!live) return;
        setTasks(rows.slice(0, 80));
        setStatus(rows.length > 80 ? 'Showing the first 80 tasks.' : '');
      }).catch(() => { if (live) setStatus('Could not load project.'); });
    } else {
      Promise.allSettled(ids.map(id => {
        const existing = requests.current.get(id);
        if (existing) return existing;
        const request = docsApi.links(id).then(rows => rows.map(row => row.id));
        requests.current.set(id, request);
        return request;
      })).then(results => {
        if (!live) return;
        setLinks(Object.fromEntries(results.map((r, i) => [ids[i], r.status === 'fulfilled' ? r.value : []])));
        setStatus(results.some(r => r.status === 'rejected') ? 'Some page links were unavailable.' : '');
      });
    }
    return () => { live = false; };
  }, [ids, projectId]);

  const { nodes, edges } = useMemo(() => {
    const nodes: Node[] = [];
    const edges: Edge[] = [];
    function connect(source: string, target: string, reason: string) {
      if (source !== target && nodes.some(n => n.id === target)) edges.push({ source, target, reason });
    }
    if (project) {
      nodes.push({ id: project.id, name: project.name, kind: 'project' });
      for (const t of tasks) nodes.push({ id: t.id, name: t.title, kind: 'task' });
      for (const t of tasks) {
        if (t.parent_id && tasks.some(p => p.id === t.parent_id)) connect(t.id, t.parent_id, 'Subtask of');
        else connect(t.id, project.id, 'In project');
        for (const d of t.deps) connect(t.id, d, 'Depends on');
      }
    } else {
      const picked = pages.filter(p => ids.includes(p.id));
      for (const p of picked) nodes.push({ id: p.id, name: p.title, kind: 'page' });
      const tags = new Map<string, string[]>();
      for (const p of picked) {
        if (p.parentId) connect(p.id, p.parentId, 'Nested in');
        for (const id of links[p.id] ?? []) connect(p.id, id, 'Links to');
        for (const tag of p.tags) tags.set(tag.name, [...(tags.get(tag.name) ?? []), p.id]);
      }
      for (const [name, members] of tags) {
        if (members.length < 2) continue;
        const id = 'tag:' + name;
        nodes.push({ id, name: '#' + name, kind: 'tag' });
        for (const member of members) connect(member, id, 'Tagged');
      }
    }
    return { nodes, edges };
  }, [ids, pages, links, tasks, project]);
  const selected = nodes.find(n => n.id === focus) ?? nodes[0];
  const related = edges.filter(e => e.source === selected?.id || e.target === selected?.id);
  const close = () => ws.setPersonalTool(null);
  return <Modal open title={<><Network size={18} /> Knowledge map</>} width={1100} className="h-[82dvh]" onOpenChange={v => !v && close()}>
    <div className="flex min-h-0 flex-1 flex-col md:flex-row">
      <div className="flex max-h-[30%] flex-col gap-2 border-line p-3 text-sm md:max-h-none md:w-60 md:border-r">
        <select aria-label="Map source" className="w-full rounded-md border border-line bg-canvas p-2" value={projectId} onChange={e => { setFocus(''); setProjectId(e.target.value); }}>
          <option value="">Selected documents</option>
          {ws.projects.filter(p => p.space_id === ws.currentSpaceId && p.mode !== 'data').map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        {!project && <>
          <input aria-label="Filter documents" placeholder="Filter documents…" className="flex-none bg-transparent p-1" value={query} onChange={e => setQuery(e.target.value)} />
          <div className="flex items-center justify-between text-muted">{ids.length} / 24 pages <Button variant="ghost" size="sm" onClick={() => setIds([])}>Clear</Button></div>
        </>}
        <div className="scrollarea overflow-auto">
          {project ? nodes.map(n => <button key={n.id} className="block w-full truncate rounded p-1 text-left hover:bg-hover" onClick={() => setFocus(n.id)}>{n.name}</button>) :
            pages.filter(p => p.title.toLowerCase().includes(query.toLowerCase())).map(p =>
              <label key={p.id} className="flex items-center gap-2 rounded p-1 hover:bg-hover">
                <input type="checkbox" checked={ids.includes(p.id)} disabled={ids.length >= 24 && !ids.includes(p.id)}
                  onChange={e => setIds(e.target.checked ? [...ids, p.id] : ids.filter(id => id !== p.id))} />
                <span className="truncate">{p.title}</span>
              </label>)}
        </div>
      </div>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-surface">
        <p className="px-4 pt-3 text-xs text-muted">{status || (!nodes.length ? 'Select documents or a project.' : !edges.length ? 'No links, nesting or shared tags in this selection.' : 'Drag to arrange · Scroll to zoom · Select a dot to inspect connections')}</p>
        {nodes.length > 0 && <div className="flex flex-wrap items-center gap-3 px-4 pt-2 text-xs text-muted">
          {[...new Set(nodes.map(n => n.kind))].map(kind => <span key={kind} className="flex items-center gap-1 capitalize">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: colors[kind] }} />{kind}
          </span>)}
          <select aria-label="Inspect connection" className="ml-auto max-w-[50%] rounded-md border border-line bg-canvas p-1 text-ink"
            value={selected.id} onChange={event => setFocus(event.target.value)}>
            {nodes.map(node => <option key={node.id} value={node.id}>{node.name}</option>)}
          </select>
        </div>}
        <Graph nodes={nodes} edges={edges} choose={setFocus} />
        {selected && <div className="max-h-[35%] overflow-auto border-t border-line bg-canvas p-3 text-sm">
          <div className="flex items-center justify-between gap-2">
            <strong className="truncate">{selected.name}</strong>
            {selected.kind !== 'tag' && <Button size="sm" onClick={() => {
              close();
              if (selected.kind === 'page') ws.select(selected.id);
              else ws.openProject(projectId, selected.kind === 'task' ? selected.id : undefined);
            }}>Open {selected.kind}</Button>}
          </div>
          {related.map(e => <button key={JSON.stringify(e)} className="mr-2 mt-2 rounded-md bg-surface px-2 py-1 text-left hover:bg-hover"
            onClick={() => setFocus(e.source === selected.id ? e.target : e.source)}>
            {nodes.find(n => n.id === e.source)?.name} · {e.reason.toLowerCase()} → {nodes.find(n => n.id === e.target)?.name}
          </button>)}
        </div>}
      </div>
    </div>
  </Modal>;
}
