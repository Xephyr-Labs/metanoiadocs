export interface Revision {
  id: string;
  revision: number;
  previous: string;
  current: string;
  rationale: string;
  source: string;
  taskId: string | null;
  author: string;
  createdAt: string;
}

export interface Impact {
  kind: 'task' | 'page';
  id: string;
  title: string;
  excerpt: string;
  proposed: string | null;
  exception: string | null;
  canSuggest?: boolean;
}

export interface Decision extends Revision {
  canManage: boolean;
  history: Revision[];
  impacts: Impact[];
  checks: { question: string; expected: string; passed: boolean; pageId?: string; unavailable?: boolean }[];
  evidence: {
    provider?: 'github';
    commit?: string;
    runAt?: string;
    label: string;
    result: 'pass' | 'fail';
    reference: string;
    author: string;
    createdAt: string;
    revision: number;
  }[];
}

export interface DecisionReport {
  decisions: Decision[];
  tasks: { id: string; title: string; status: string }[];
  partial: boolean;
  pagesChecked: number;
  pages: { id: string; title: string; taskId?: string | null }[];
}

export type PlanMatch = Pick<Decision, 'id' | 'current' | 'previous' | 'taskId'>;
type Target = { targetId: string };
type Version = Pick<Decision, 'id' | 'revision'>;
export type Change =
  | ({ action: 'approve' } & Omit<Revision, 'author' | 'createdAt' | 'id' | 'revision'> & Partial<Version>)
  | (Version & (
    | ({ action: 'repair'; title: string; replacement: string } & Target)
    | ({ action: 'except'; title: string; reason: string } & Target)
    | ({ action: 'restore' } & Target)
    | ({ action: 'suggest'; excerpt: string } & Target)
    | { action: 'check'; question: string; expected: string; pageId?: string }
    | { action: 'github'; reference: string }
    | { action: 'evidence'; label: string; result: 'pass' | 'fail'; reference: string }
    | { action: 'retire' }
  ));

async function request<T>(id: string, change?: Change | { action: 'plan'; plan: string }): Promise<T> {
  const res = await fetch(`/api/projects/${encodeURIComponent(id)}/decisions`, {
    credentials: 'include', cache: 'no-store',
    ...(change && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(change) }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new Error(data?.error || `Request failed (${res.status})`);
  }
  return res.json();
}

export const decisionsApi = {
  read: (id: string) => request<DecisionReport>(id),
  save: (id: string, change: Change) => request<{ ok: true; title?: string }>(id, change),
  plan: (id: string, plan: string) => request<{ matches: PlanMatch[] }>(id, { action: 'plan', plan }),
};

export function taskContext(decisions: Decision[], taskId: string) {
  const linked = decisions.filter(d => d.taskId === taskId);
  const project = decisions.filter(d => !d.taskId);
  return { linked, project };
}

export function scopeName(d: Pick<Revision, 'taskId'>, tasks: DecisionReport['tasks']) {
  if (!d.taskId) return 'Whole project';
  const task = tasks.find(t => t.id === d.taskId);
  return task ? task.title || 'Untitled task' : 'Task unavailable';
}

// Keep arbitrary user text inside Markdown code spans, including embedded text
// that would otherwise render as an image, HTML or another heading.
function literal(value: string) {
  const fence = '`'.repeat(1 + Math.max(0, ...(value.match(/`+/g) ?? []).map(m => m.length)));
  return `${fence} ${value.replace(/[\r\n]+/g, ' ')} ${fence}`;
}

// Explicitly select shared fields. Page names, excerpts and links may only
// be visible to the person generating the report.
export function handover(name: string, report: DecisionReport) {
  const lines = [`# ${literal(name)} handover`, '', 'Current decisions, open tasks and reported results. Pages are omitted.'];
  if (report.partial) lines.push('', 'Search was incomplete.');
  lines.push('', '## Open tasks', '');
  for (const t of report.tasks) lines.push(`- ${literal(t.title || 'Untitled task')} · ${literal(t.status)}`);
  for (const d of report.decisions) {
    lines.push('', `## Revision ${d.revision} · ${literal(scopeName(d, report.tasks))}`, '',
      `- Approved by ${literal(d.author)} on ${literal(d.createdAt)}`,
      `- Current instruction — ${literal(d.current)}`,
      `- Replaces — ${literal(d.previous)}`,
      `- Why — ${literal(d.rationale)}`);
    if (d.source) lines.push(`- Shared reference — ${literal(d.source)}`);
    for (const i of d.impacts) {
      if (i.kind !== 'task') continue;
      lines.push(i.exception
        ? `- Exception — ${literal(i.title)} · ${literal(i.exception)}`
        : `- Review task — ${literal(i.title)}`);
    }
    for (const c of d.checks) {
      if (c.pageId || c.unavailable) continue;
      lines.push(`- ${literal(c.question)} · ${c.passed ? 'Found' : 'Missing'} ${literal(c.expected)}`);
    }
    for (const e of d.evidence) lines.push(`- ${e.provider ? 'GitHub '+e.commit+' '+e.runAt : 'Reported'} ${e.result} (v${e.revision}) — ${literal(e.label)} · ${literal(e.reference)} · ${literal(e.author)} · ${literal(e.createdAt)}`);
  }
  return lines.join('\n') + '\n';
}
