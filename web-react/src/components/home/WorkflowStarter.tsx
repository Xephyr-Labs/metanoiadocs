import { useEffect, useState } from 'react';
import { ArrowUpRight, ChevronDown, Layers3, Check, Rocket, Users, CalendarDays, Microscope, Activity } from 'lucide-react';
import { field } from '../ui/styles';
import { useWorkspace } from '../../store/workspace';
import { workflowRequest } from '../../lib/workflowApi';
import { Button } from '../ui/Button';

const symbols: Record<string, typeof Layers3> = {
  launch: Rocket, onboarding: Users, editorial: CalendarDays, research: Microscope, incident: Activity,
};

type Starter = { id: string; name: string; description: string; milestones: string[]; headings: string[] };

export function WorkflowStarter() {
  const ws = useWorkspace();
  const [expanded, setExpanded] = useState(false);
  const [template, setTemplate] = useState('launch');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState<{ spaceId: string; projectId: string; briefId: string; notesId: string } | null>(null);
  useEffect(() => {
    if (created && ws.currentSpaceId && created.spaceId !== ws.currentSpaceId) setCreated(null);
  }, [created, ws.currentSpaceId]);
  const [options, setOptions] = useState<Starter[]>([]);
  const preview = options.find(t => t.id === template);
  useEffect(() => {
    if (!expanded || options.length) return;
    let live = true;
    setError('');
    workflowRequest<Starter[]>('/workflow-templates').then(rows => {
      if (live) setOptions(rows);
    }).catch(() => { if (live) setError('Could not load templates. Close and reopen to retry.'); });
    return () => { live = false; };
  }, [expanded, options.length]);
  async function refreshWorkflow() {
    setError('');
    try { await Promise.all([ws.refresh(), ws.refreshProjects()]); }
    catch { setError('Workflow created. Could not refresh pages.'); }
  }
  async function create() {
    if (!preview || !name.trim() || busy || created) return;
    setBusy(true); setError(''); setCreated(null);
    try {
      const result = await workflowRequest<{ spaceId: string; projectId: string; briefId: string; notesId: string }>(`/workflow-templates/${template}/use`, { name, spaceId: ws.currentSpaceId || undefined });
      setCreated(result);
      await refreshWorkflow();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not create workflow.'); }
    finally { setBusy(false); }
  }
  return (
    <section className="mb-7 rounded-xl bg-surface p-4" aria-label="Start a workflow">
      <button type="button" aria-expanded={expanded} aria-controls="workflow-setup" onClick={() => setExpanded(!expanded)} className="group flex w-full items-center gap-3 text-left">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-canvas text-muted"><Layers3 size={18} strokeWidth={1.6} /></span>
        <span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-ink">Start a workflow</span><span className="mt-0.5 block text-xs leading-relaxed text-muted">Preview a project template and create it with your team.</span></span>
        <ChevronDown size={16} className={`shrink-0 text-muted transition-transform duration-150 ${expanded ? 'rotate-180' : ''}`} />
      </button>
      {expanded && <div id="workflow-setup" className="mn-reveal mt-4 border-t border-line pt-4">
        <p className="mb-4 max-w-prose text-sm leading-relaxed text-muted">Your team can see the brief, project and milestones. Meeting notes stay private.</p>
        {!options.length && !error && <p role="status" className="text-sm text-muted">Loading templates…</p>}
        <fieldset disabled={busy} className="mn-templates">
          <legend className="sr-only">Starting point</legend>
          {options.map(t => {
            const Icon = symbols[t.id] ?? Layers3;
            return <label key={t.id} className="relative cursor-pointer rounded-xl border border-line bg-canvas p-3 transition-colors hover:border-line-strong">
              <input type="radio" name="workflow" className="sr-only" aria-label={t.name} value={t.id}
                checked={template === t.id} onChange={() => { setTemplate(t.id); setCreated(null); }} />
              <span className="mb-3 flex items-center justify-between text-accent-strong"><Icon size={19} />
                {template === t.id && <Check size={16} />}</span>
              <span className="block text-sm font-semibold">{t.name}</span>
              <span className="mt-2 block text-2xs leading-5 text-muted">
                {t.milestones.map(m => <span key={m} className="flex items-center gap-1.5">
                  <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full border border-faint" />
                  <span className="truncate" title={m}>{m}</span>
                </span>)}
              </span>
            </label>;
          })}
        </fieldset>
        {preview && <div aria-live="polite" className="mt-4 rounded-lg bg-canvas p-4 text-sm text-ink">
          <p className="font-medium">{preview.description}</p>
          <p className="mt-1 text-xs text-muted">Brief sections · {preview.headings.join(' · ')}</p>
          <ol className="mt-3 grid gap-2 sm:grid-cols-3">{preview.milestones.map((m, i) =>
            <li className="flex gap-2" key={m}><span className="text-accent-strong">{i+1}.</span>{m}</li>)}</ol>
        </div>}
        <form className="mt-4 flex flex-wrap items-end gap-3" onSubmit={e => { e.preventDefault(); void create(); }}>
          <label className="flex min-w-0 flex-1 basis-52 flex-col gap-2 text-xs font-medium text-muted">Project name<input required maxLength={120} value={name} onChange={e => { setName(e.target.value); setCreated(null); }} disabled={busy} placeholder="e.g. Spring release" className={field} /></label>
          <Button variant="primary" type="submit" disabled={busy || !!created || !preview || !name.trim()} leftIcon={<ArrowUpRight size={15} />}>{busy ? 'Creating…' : 'Create workflow'}</Button>
        </form>
        {error && <p role="alert" className="mt-3 text-sm text-danger-strong">{error}</p>}
        {created && !busy && (!ws.projects.some(p => p.id === created.projectId) || error) ?
          <div className="mt-3 text-sm">Workflow saved. <Button onClick={refreshWorkflow}>Retry refresh</Button></div> :
          created && !busy && <div role="status" className="mt-5 border-t border-line pt-4"><p className="mb-3 flex items-center gap-2 text-sm font-medium text-ink"><Check size={16} className="text-ok" />Workflow ready</p><div className="flex flex-wrap gap-2"><Button onClick={() => ws.openProject(created.projectId)}>Open project</Button><Button onClick={() => ws.select(created.briefId)}>Open brief</Button><Button onClick={() => ws.select(created.notesId)}>Open private notes</Button></div></div>}
      </div>}
    </section>
  );
}
