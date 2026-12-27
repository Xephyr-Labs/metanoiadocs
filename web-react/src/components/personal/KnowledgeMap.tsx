import { useEffect, useMemo, useRef, useState } from 'react';
import type { KnowledgeData } from '../../lib/knowledge';
import { init, use } from 'echarts/core';
import { GraphChart } from 'echarts/charts';
import { CanvasRenderer } from 'echarts/renderers';

import type { ProjectRow } from '../../lib/tasksApi';
import { useWorkspace } from '../../store/workspace';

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

export default function KnowledgeMap({ data, project }: { data: KnowledgeData; project?: ProjectRow }) {
  const ws = useWorkspace();
  const [focus, setFocus] = useState('');
  const [query, setQuery] = useState('');
  const { nodes, edges } = useMemo(() => {
    const nodes: Node[] = [], edges: Edge[] = [];
    const known = new Set<string>();
    const add = (id: string, name: string, kind: Node['kind']) => {
      if (!known.has(id)) nodes.push({ id, name, kind });
      known.add(id);
    };
    const connect = (source: string, target: string | null, reason: string) => {
      if (target && source !== target && known.has(target)) edges.push({ source, target, reason });
    };
    if (project) add(project.id, project.name, 'project');
    for (const p of data.pages) add(p.id, p.title, 'page');
    for (const t of data.tasks.slice(0, 150)) add(t.id, t.title, 'task');
    for (const t of data.tasks.slice(0, 150)) {
      if (t.parent_id) connect(t.id, t.parent_id, 'Subtask of');
      else connect(t.id, t.project_id, 'In project');
      for (const dep of t.deps) connect(t.id, dep, 'Depends on');
      connect(t.id, t.doc_id, 'Described in');
    }
    if (project) connect(project.id, project.doc_id, 'Brief');
    const tags = new Map<string, string[]>();
    for (const p of data.pages) {
      connect(p.id, p.parent_id, 'Nested in');
      for (const id of p.links) connect(p.id, id, 'Links to');
      for (const tag of p.tags) tags.set(tag, [...(tags.get(tag) || []), p.id]);
    }
    for (const [name, members] of tags) {
      if (members.length < 2) continue;
      const id = 'tag:' + name;
      add(id, '#' + name, 'tag');
      for (const member of members) connect(member, id, 'Tagged');
    }
    return { nodes, edges };
  }, [data, project]);
  const selected = nodes.find(n => n.id === focus) ?? nodes[0];
  const related = edges.filter(e => e.source === selected?.id || e.target === selected?.id);
  const open = () => {
    const task = data.tasks.find(t => t.doc_id === selected.id || t.id === selected.id);
    if (task) ws.openProject(task.project_id, task.id);
    else if (selected.kind === 'page') ws.select(selected.id);
    else if (project) ws.openProject(project.id);
  };
  if (!selected) return <p>No connections to explore yet.</p>;
  return <div className="mt-4 flex h-[65dvh] min-h-[380px] flex-col overflow-hidden rounded-xl border border-line bg-surface">
    <div className="flex flex-wrap items-center gap-3 px-4 pt-3 text-xs text-muted">
      {[...new Set(nodes.map(n => n.kind))].map(kind => <span key={kind} className="flex items-center gap-1 capitalize">
        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: colors[kind] }} />{kind}
      </span>)}
      <input type="search" className="ml-auto min-w-0 rounded border border-line bg-canvas p-1" value={query} onChange={e => setQuery(e.target.value)} placeholder="Find a connection" aria-label="Find a connection" />
      <select aria-label="Inspect connection" className="max-w-[50%] rounded border border-line bg-canvas p-1 text-ink" value={selected.id} onChange={event => setFocus(event.target.value)}>
        {nodes.filter(n => n === selected || n.name.toLowerCase().includes(query.toLowerCase())).map(node => <option key={node.id} value={node.id}>{node.name}</option>)}
      </select>
    </div>
    <p className="px-4 pt-2 text-xs text-muted">{data.tasks.length > 150 && 'First 150 tasks shown. '}{edges.length ? 'Drag to arrange · Scroll to zoom · Select a point to inspect connections' : 'No recorded links or shared tags.'}</p>
    <Graph nodes={nodes} edges={edges} choose={setFocus} />
    <div className="max-h-[35%] overflow-auto border-t border-line bg-canvas p-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <strong className="truncate">{selected.name}</strong>
        {selected.kind !== 'tag' && <Button size="sm" onClick={open}>Open {selected.kind}</Button>}
      </div>
      {related.map(e => <button key={JSON.stringify(e)} className="mr-2 mt-2 rounded-md bg-surface px-2 py-1 text-left hover:bg-hover"
        onClick={() => setFocus(e.source === selected.id ? e.target : e.source)}>
        {nodes.find(n => n.id === e.source)?.name} · {e.reason.toLowerCase()} → {nodes.find(n => n.id === e.target)?.name}
      </button>)}
    </div>
  </div>;
}
