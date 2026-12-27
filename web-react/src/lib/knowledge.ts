import { decisionsApi, type Decision } from './decisions';
import { isClosed, STATUS_LABEL, tasksApi, type ProjectRow, type TaskRow } from './tasksApi';

export interface MapSpec {
  id?: string;
  name: string;
  projectId: string | null;
  pageIds: string[];
}
export interface SourcePage {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
  parent_id: string | null;
  links: string[];
  tags: string[];
  partial: boolean;
  versions: { label: string; created_at: string }[] | null;
  blocks: { id: string; text: string; type: string; checked?: boolean }[];
}
export interface Source {
  title: string;
  page?: string;
  block?: string;
  task?: string;
  project?: string;
  decision?: boolean;
}
export interface Entry {
  title: string;
  detail?: string;
  label: string;
  source: Source;
  date?: string;
  evidence: 'Recorded' | 'Document' | 'Needs review';
}
export interface KnowledgeData {
  tasks: TaskRow[];
  pages: SourcePage[];
  decisions: Decision[];
  warnings: string[];
}
export interface Answer { text: string; sources: number[] }

async function request<T>(path: string, body?: unknown, method = body ? 'POST' : 'GET'): Promise<T> {
  const r = await fetch('/api/knowledge' + path, {
    method, cache: 'no-store', headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Could not load knowledge.');
  return r.json();
}
export const maps = {
  list: (space: string) => request<MapSpec[]>('?space=' + encodeURIComponent(space)),
  save: (space: string, spec: MapSpec) => request<MapSpec>('', { ...spec, space }),
  remove: (id: string) => request('/' + encodeURIComponent(id), undefined, 'DELETE'),
  ask: (question: string, excerpts: string[]) => request<Answer[]>('/ask', { question, excerpts }),
};

export async function loadKnowledge(space: string, spec: MapSpec, project?: ProjectRow): Promise<KnowledgeData> {
  const warnings: string[] = [];
  if (spec.projectId && !project) warnings.push('The selected project is unavailable.');
  const [tasks, report] = project ? await Promise.all([
    tasksApi.projectTasks(project.id),
    decisionsApi.read(project.id).catch(() => { warnings.push('Could not load project decisions.'); return null; }),
  ]) : [[], null];
  const ids = [...new Set([...spec.pageIds, project?.doc_id, ...tasks.map(t => t.doc_id)].filter((v): v is string => !!v))];
  if (ids.length > 100) warnings.push('Only the first 100 linked documents are included. All tasks are listed.');
  const selected = ids.slice(0, 100);
  const pages = selected.length ? await request<SourcePage[]>('/pages', { ids: selected, space }) : [];
  if (pages.length < selected.length) warnings.push('Some documents are missing, in another space or no longer accessible.');
  if (pages.some(p => p.partial)) warnings.push('Some text was unavailable or exceeded the preview limit.');
  return { tasks, pages, decisions: report?.decisions ?? [], warnings };
}

function lineKind(text: string) {
  // Prose is a hint. Keep negated outcomes out of delivery and decision lists.
  if (/\b(?:not|never|no|\w+n['’]t)\b(?:\s+[\w-]+){0,4}\s+(?:releases?|released|ship(?:ped)?|done|built|build|implement(?:ed)?|launch(?:ed)?|add(?:ed)?|deliver(?:ed)?|complete[d]?|decisions?|decide[d]?|agree[d]?|choose|chose[n]?|approve[d]?|reject(?:ed)?)\b/i.test(text)) return 'open';
  if (/\b(?:unresolved|blocked|blockers?|pending|to do|todo|tbd|planned|backlog|next steps?|open questions?|still need)\b/i.test(text)) return 'open';
  if (/\b(?:decisions?|decided|agreed|chose|approved|rejected)\b/i.test(text)) return 'decision';
  if (/\b(?:built|shipped|implemented|released|launched|added|delivered|completed|releases)\b/i.test(text)) return 'built';
  if (/\b(?:features?|capabilities|milestones?|roadmap)\b/i.test(text)) return 'feature';
  return '';
}

// Keep claims in prose separate from typed project fields. In particular,
// never invent a delivery date from a page's last edit or a task's due date.
export function analyze(data: KnowledgeData, project?: ProjectRow) {
  const features: Entry[] = [], decisions: Entry[] = [], open: Entry[] = [], timeline: Entry[] = [], excerpts: Entry[] = [];
  const tasks = new Map(data.tasks.map(t => [t.id, t]));
  for (const t of data.tasks) {
    const source = { title: t.title, task: t.id, project: t.project_id };
    const blockers = t.deps.map(id => tasks.get(id)).filter(dep => dep && !isClosed(dep.status));
    const detail = [t.milestone ? 'Milestone' : t.kind === 'task' ? '' : t.kind, t.parent_id && tasks.get(t.parent_id)?.title, t.assignee_name, t.due_at && 'Due ' + t.due_at.slice(0, 10),
      blockers.length && 'Waiting on ' + blockers.map(dep => dep?.title).join(', ')].filter(Boolean).join(' · ');
    const item: Entry = { title: t.title, label: STATUS_LABEL[t.status], detail, source, evidence: 'Recorded' };
    if (t.created_at) timeline.push({ ...item, label: 'Task created', date: t.created_at, detail: undefined });
    if (t.status === 'discarded') continue;
    if (!isClosed(t.status)) open.push(item);
    else {
      item.date = t.done_at ?? undefined;
      if (item.date) timeline.push({ ...item, label: 'Task completed' });
    }
    if (isClosed(t.status) || t.milestone || ['story','epic','feature'].includes(t.kind)) features.push(item);
    excerpts.push(item);
  }

  for (const d of data.decisions) {
    const source = { title: project?.name || 'Project decisions', project: project?.id, decision: true };
    for (const rev of [d, ...d.history]) {
      const item: Entry = { title: rev.current, date: rev.createdAt, source, evidence: 'Recorded',
        label: rev === d ? 'Approved decision' : 'Earlier decision',
        detail: [rev.rationale, rev.previous && 'Replaced “' + rev.previous + '”', rev.author, rev.source].filter(Boolean).join(' · ') };
      if (rev === d) decisions.push(item);
      timeline.push(item);
      excerpts.push(item);
    }
    for (const e of d.evidence) timeline.push({ title: e.label, date: e.runAt || e.createdAt, label: 'Check · ' + e.result,
      detail: e.reference, evidence: 'Recorded', source });
  }

  for (const page of data.pages) {
    const owner = data.tasks.find(t => t.doc_id === page.id);
    const source: Source = owner ? { task: owner.id, project: owner.project_id, title: owner.title } : { page: page.id, title: page.title };
    const base: Entry = { title: page.title, label: 'Page created', date: page.created_at, source, evidence: 'Recorded' };
    timeline.push(base);
    for (const version of page.versions ?? []) timeline.push({ ...base, label: 'Saved version', date: version.created_at, detail: version.label });
    if (page.updated_at !== page.created_at) timeline.push({ ...base, label: 'Latest edit', date: page.updated_at });
    let section = '';
    for (const b of page.blocks) {
      const title = b.text.trim();
      if (!title) continue;
      const entry: Entry = { title, label: 'Excerpt', source: { ...source, block: b.id }, evidence: 'Document' };
      const heading = /^h[1-6]$/.test(b.type);
      const kind = lineKind(title);
      if (heading) section = kind;
      if (heading && /^(features?|decisions?|pending|roadmap|shipped|open questions?|next steps?|completed|milestones?|releases?|backlog|planned|blockers?)[: ]*$/i.test(title)) continue;
      if (b.type === 'todo') {
        entry.label = b.checked ? 'Checked item' : 'Unchecked item';
        (b.checked ? features : open).push(entry);
      } else if (kind === 'open' || (!kind && section === 'open')) {
        entry.label = 'Possible follow-up';
        entry.evidence = 'Needs review';
        open.push(entry);
      } else if (kind === 'decision' || (!kind && section === 'decision')) {
        entry.label = 'Decision mentioned';
        if (/\?|propos|consider/i.test(title)) entry.evidence = 'Needs review';
        decisions.push(entry);
      } else if (kind || section || heading) {
        entry.label = kind === 'built' || (!kind && section === 'built') ? 'Delivery mentioned' : 'Topic';
        features.push(entry);
      }
      const mentioned = title.match(/\b(\d{4}-\d{2}-\d{2})\b/)?.[1];
      if (mentioned && Number.isFinite(Date.parse(mentioned)) && new Date(mentioned).toISOString().startsWith(mentioned)) {
        timeline.push({ ...entry, label: 'Date mentioned', date: mentioned });
      }
      excerpts.push(entry);
    }
  }
  // Keep page headings available without letting them bury concrete work.
  features.sort((a,b) => Number(a.label === 'Topic') - Number(b.label === 'Topic') || (b.date ?? '').localeCompare(a.date ?? ''));
  timeline.sort((a,b) => Date.parse(b.date!) - Date.parse(a.date!));
  return { features, decisions, open, timeline, excerpts };
}
