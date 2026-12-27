import { docsApi } from '../../lib/docsApi';
import { AutomationsDialog } from '../project/AutomationsDialog';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { useEffect, useState } from 'react';
import { ArrowRight, History, Zap } from 'lucide-react';
import { useWorkspace } from '../../store/workspace';
import { tasksApi, STATUS_LABEL, type AutomationSummary, type TaskStatus } from '../../lib/tasksApi';
import { WorkflowStarter } from '../home/WorkflowStarter';
import { pageFrame, pageTitle } from '../ui/styles';

function triggerLabel(rule: AutomationSummary) {
  const value = rule.trigger_value;
  switch (rule.trigger_kind) {
    case 'manual': return 'Run manually';
    case 'created': return 'Task created';
    case 'assigned': return 'Task assigned';
    case 'status': return 'Status becomes ' + (STATUS_LABEL[value as TaskStatus] ?? value);
    case 'due': return value === 'today' ? 'Due today' : 'Overdue';
    case 'stale': return `No changes for ${value} ${value === '1' ? 'day' : 'days'}`;
  }
}

export function WorkflowsPage() {
  const ws = useWorkspace();
  const [project, setProject] = useState('');
  const [panel, setPanel] = useState<{ id: string; history: boolean } | null>(null);
  const [revision, refresh] = useState(0);
  const selected = ws.projects.some(p => p.id === project) ? project : ws.projects[0]?.id;
  const [groups, setGroups] = useState<{ id: string; name: string; rules: AutomationSummary[] }[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    tasksApi.automationSummary(controller.signal).then(rows => {
      if (controller.signal.aborted) return;
      const byProject = new Map<string, AutomationSummary[]>();
      for (const rule of rows) {
        const rules = byProject.get(rule.project_id) ?? [];
        rules.push(rule);
        byProject.set(rule.project_id, rules);
      }
      setGroups(ws.projects.flatMap(({ id, name }) => {
        const rules = byProject.get(id);
        return rules ? [{ id, name, rules }] : [];
      }));
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [ws.projects, revision]);
  const rules = groups?.flatMap(g => g.rules) ?? [];
  const active = rules.filter(r => r.active).length;
  return <div data-view-scroll className="scrollarea h-full overflow-y-auto bg-canvas"><main className={pageFrame}>
    <header className="mb-6"><h1 className={pageTitle}>Workflows</h1><p className="mt-0.5 max-w-prose text-sm leading-relaxed text-muted">Start connected projects and see the automations your team has set up.</p></header>
    <WorkflowStarter />
    <section aria-label="Existing automations">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-ink">Existing automations</h2>
        {groups && rules.length > 0 && <div className="text-sm tabular-nums text-muted">
          <span className="font-medium text-ink">{active} active</span> · {rules.length - active} paused
        </div>}
      </div>
      {ws.projects.length > 0 && <div className="mb-5 flex flex-wrap items-center gap-2">
        <select aria-label="Automation project" className="h-11 w-full min-w-0 max-w-full sm:h-9 sm:w-auto sm:max-w-[50%] rounded-md border border-line bg-canvas px-2 text-sm"
          value={selected} onChange={e => setProject(e.target.value)}>
          {ws.projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <Button variant="primary" className="h-11 flex-1 sm:h-9 sm:flex-none" onClick={() => setPanel({ id: selected, history: false })}>Manage rules</Button>
        <Button variant="ghost" leftIcon={<History size={15} />} className="h-11 flex-1 sm:h-9 sm:flex-none" onClick={() => setPanel({ id: selected, history: true })}>Run history</Button>
      </div>}
      {failed && <p role="alert" className="mb-4 text-sm text-danger-strong">
        Could not refresh automations. <button className="underline" onClick={() => refresh(v => v+1)}>Retry</button>
      </p>}
      {!groups && failed ? null : !groups ? <p role="status" className="py-8 text-sm text-muted">Loading workflows…</p> :
        !groups.length && !failed ? <div className="rounded-lg bg-surface p-6 text-sm text-muted">
          <Zap size={20} className="mb-3 text-accent-strong" />
          {ws.projects.length ? 'Select a project and open Manage rules to create your first automation.' : 'Start a workflow above to create your first project.'}
        </div> : groups.map(group => <div key={group.id} className="border-t border-line py-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <button onClick={() => ws.openProject(group.id)} className="flex min-w-0 flex-1 items-center gap-2 break-words text-left text-sm font-semibold text-ink hover:text-accent-strong">
              <span className="truncate">{group.name}</span><ArrowRight size={14} />
            </button>
            <Button size="sm" className="min-h-10 sm:min-h-7" variant="ghost" onClick={() => setPanel({ id: group.id, history: false })}>Edit rules</Button>
          </div>
          <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line">
            {group.rules.map(rule => <li key={rule.id} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 px-4 py-3">
              <span className="min-w-0 break-words text-sm font-medium text-ink">{rule.name.trim() || 'Untitled rule'}</span>
              <span className="row-start-2 text-xs text-muted">{triggerLabel(rule)} · {rule.action_count} {rule.action_count === 1 ? 'action' : 'actions'}</span>
              <span className="col-start-2 row-span-2 row-start-1 flex items-center gap-1.5 text-xs text-muted">
                <span className={`h-2 w-2 rounded-full ${rule.active ? 'bg-ok' : 'bg-line-strong'}`} />
                {rule.active ? 'Active' : 'Paused'}
              </span>
            </li>)}
          </ul>
        </div>)}
    </section>
    {panel && <ProjectRules {...panel} close={() => { setPanel(null); if (!panel.history) refresh(v => v + 1); }} />}
  </main></div>;
}

function ProjectRules({ id, history, close }: { id: string; history: boolean; close: () => void }) {
  const [options, setOptions] = useState<Pick<React.ComponentProps<typeof AutomationsDialog>, 'kinds' | 'sprints' | 'users'>>();
  const [runs, setRuns] = useState<Awaited<ReturnType<typeof tasksApi.automationRuns>>>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    const request = history
      ? tasksApi.automationRuns(id).then(rows => { if (live) setRuns(rows); })
      : Promise.all([tasksApi.kinds(id), tasksApi.sprints(id), docsApi.users()])
          .then(([kinds, sprints, users]) => { if (live) setOptions({ kinds, sprints, users }); });
    request.catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [history, id]);
  if (options) return <AutomationsDialog open projectId={id} {...options} onOpenChange={close} />;
  return <Modal open title={history ? 'Run history' : 'Automations'} onOpenChange={close} focusPanel>
    <div className="scrollarea min-h-0 overflow-y-auto p-4 text-sm text-muted">
      {failed ? <p role="alert">Unable to load project details. Close and retry.</p> :
        !runs ? <p role="status">Loading…</p> : !runs.length ? <p>No runs recorded for this project yet.</p> :
          <ol>{runs.map(run => <li key={run.id} className="break-words border-b border-line py-3">
            <p className="font-medium text-ink">{run.name || 'Untitled rule'} · {run.title}</p>
            <p>{run.result}</p>
            <time className="text-xs" dateTime={run.ran_at}>{new Date(run.ran_at).toLocaleString()}</time>
          </li>)}</ol>}
    </div>
  </Modal>;
}
