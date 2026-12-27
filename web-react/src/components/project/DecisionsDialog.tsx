import { useEffect, useRef, useState, type FormEvent } from 'react';
import { BookOpenCheck, ChevronRight, Download, ExternalLink, Plus, RefreshCw } from 'lucide-react';
import {
  decisionsApi, handover, scopeName, taskContext,
  type Change, type Decision, type DecisionReport, type Impact, type PlanMatch, type Revision,
} from '../../lib/decisions';
import { fullTime } from '../../lib/time';
import { Button } from '../ui/Button';
import { Modal, ModalBody } from '../ui/Modal';
import { field, selectField } from '../ui/styles';
import { cn } from '../../lib/cn';

interface Props {
  projectId: string;
  name: string;
  taskId?: string;
  onClose: () => void;
  onRepair: (taskId: string, title: string) => void;
}

type Save = (change: Change) => Promise<boolean>;
const area = cn(field, 'block h-auto resize-y py-2');
const label = 'block space-y-1 text-sm font-medium text-ink';
const summary = 'cursor-pointer py-2.5 font-medium hover:text-accent-strong';
const note = 'text-xs leading-relaxed text-muted';
const actions = 'flex flex-wrap items-center gap-2';

function values(e: FormEvent<HTMLFormElement>) {
  e.preventDefault();
  const data = new FormData(e.currentTarget);
  return (key: string) => String(data.get(key) ?? '').trim();
}

function Approval({ decision, tasks, save, cancel, initialTask }: {
  decision?: Decision; tasks: DecisionReport['tasks']; save: Save; cancel?: () => void; initialTask?: string;
}) {
  const [taskId, setTaskId] = useState((decision ? decision.taskId : initialTask) ?? '');
  return (
    <form className="space-y-3" onSubmit={async e => {
      const get = values(e);
      if (await save({
        action: 'approve', ...(decision && { id: decision.id, revision: decision.revision }),
        previous: get('previous'), current: get('current'), rationale: get('rationale'),
        source: get('source'), taskId: get('taskId') || null,
      })) cancel?.();
    }}>
      <div>
        <h3 className="text-lg font-semibold">{decision ? 'Revise decision' : 'Check a change'}</h3>
        <p className={note}>Approval shares the decision with your team. Future agents receive the new instruction and reason. You review each edit separately.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={label}><span>Previous wording</span>
          <textarea className={area} name="previous" required maxLength={500} rows={3}
            defaultValue={decision?.current} readOnly={!!decision} placeholder="Paste the exact instruction to find" />
        </label>
        <label className={label}><span>Approved replacement</span>
          <textarea className={area} name="current" required maxLength={500} rows={3} placeholder="What should happen now?" />
        </label>
      </div>
      <label className={label}><span>Why did this change?</span>
        <textarea className={area} name="rationale" required maxLength={1000} rows={2} />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={label}><span>Applies to</span>
          <select className={selectField} name="taskId" value={taskId} onChange={e => setTaskId(e.target.value)}>
            <option value="">Whole project</option>
            {taskId && !tasks.some(t => t.id === taskId) && <option value={taskId}>Task unavailable</option>}
            {tasks.map(t => <option key={t.id} value={t.id}>{t.title || 'Untitled task'}</option>)}
          </select>
        </label>
        <label className={label}><span>Shared reference (optional)</span>
          <input className={field} name="source" maxLength={300} placeholder="e.g. Release notes, section 3" />
        </label>
      </div>
      {decision && <p className={note}>A new revision clears exceptions. Test results stay on the revision tested.</p>}
      <div className={actions}>
        <Button variant="primary" type="submit">Approve and check</Button>
        {cancel && <Button variant="ghost" onClick={cancel}>Cancel</Button>}
      </div>
    </form>
  );
}

function RecordText({ revision: d, tasks }: { revision: Revision; tasks: DecisionReport['tasks'] }) {
  return (
    <div className="space-y-2 py-2">
      <p className={note}>v{d.revision} · {scopeName(d, tasks)} · {d.author} · {fullTime(d.createdAt)}</p>
      <div className="border-l-2 border-line-strong pl-3 text-muted">
        <div className="text-xs font-medium">Previously</div>{d.previous}
      </div>
      <div className="border-l-2 border-accent pl-3">
        <div className="text-xs font-medium text-accent-strong">Approved</div>{d.current}
      </div>
      <p><strong>Why</strong> · {d.rationale}</p>
      {d.source && <p className={note}>Reference · {d.source}</p>}
    </div>
  );
}

function ImpactRow({ item, decision, save }: { item: Impact; decision: Decision; save: Save }) {
  const [excepting, setExcepting] = useState(false);
  const target = { id: decision.id, revision: decision.revision, targetId: item.id };
  if (item.kind === 'page') return (
    <div className="space-y-2 py-3">
      <a href={`/d/${encodeURIComponent(item.id)}`} target="_blank" rel="noopener noreferrer"
        className="font-medium text-accent-strong hover:underline">
        Page · {item.title || 'Untitled'} <ExternalLink className="inline" size={13} />
      </a>
      <blockquote className="whitespace-pre-wrap text-muted">{item.excerpt}</blockquote>
      {item.canSuggest
        ? <Button size="sm" onClick={() => save({ action: 'suggest', ...target, excerpt: item.excerpt })}>Suggest replacement</Button>
        : <p className={note}>Review on the page. No automatic edit is available.</p>}
    </div>
  );
  return (
    <div className="space-y-2 py-3">
      <p className="font-medium">Task · {item.title}</p>
      {item.exception ? (
        <>
          <p className="text-muted">Exception · {item.exception}</p>
          <Button size="sm" onClick={() => save({ action: 'restore', ...target })}>Remove exception</Button>
        </>
      ) : (
        <form className="space-y-2" onSubmit={e => {
          const get = values(e);
          const expected = { ...target, title: item.title };
          void save(excepting
            ? { action: 'except', ...expected, reason: get('reason') }
            : { action: 'repair', ...expected, replacement: get('replacement') });
        }}>
          {excepting ? (
            <label className={label}><span>Why keep the old wording for up to 30 days?</span>
              <input className={field} name="reason" maxLength={300} required />
            </label>
          ) : (
            <label className={label}><span>{item.proposed ? 'Proposed task title' : 'Enter a shorter title (200 characters max)'}</span>
              <textarea className={area} rows={2} name="replacement" defaultValue={item.proposed ?? ''} maxLength={200} required />
            </label>
          )}
          <div className={actions}>
            <Button size="sm" type="submit" variant="primary">{excepting ? 'Save exception' : 'Update title'}</Button>
            <Button size="sm" variant="ghost" onClick={() => setExcepting(!excepting)}>{excepting ? 'Cancel' : 'Keep exception'}</Button>
          </div>
        </form>
      )}
    </div>
  );
}

export function Checks({ decision: d, pages, save }: { decision: Decision; pages: DecisionReport['pages']; save: Save }) {
  const [pageId, setPageId] = useState('');
  // Never silently switch a private draft to shared when a page disappears.
  const eligible = d.taskId ? pages.filter(p => p.taskId === d.taskId) : pages;
  const missing = !!pageId && !eligible.some(p => p.id === pageId);
  const version = { id: d.id, revision: d.revision };
  return (
    <>
      <details>
        <summary className={summary}>Saved questions · {d.checks.length}</summary>
        <p className={note}>Refresh decisions to check the wording again. Phrase matches cannot verify meaning or accuracy.</p>
        {d.checks.map((c, i) => {
          const page = c.pageId && eligible.find(p => p.id === c.pageId);
          const unavailable = c.unavailable || (c.pageId && !page);
          return (
            <div key={i} className="py-2">
              <p className={note}>{page
                ? <a href={`/d/${encodeURIComponent(page.id)}`} target="_blank" rel="noopener noreferrer" className="text-accent-strong hover:underline">
                    Private check · {page.title || 'Untitled page'} <ExternalLink className="inline" size={12} />
                  </a>
                : unavailable ? 'Private page check' : 'Shared · Current instruction'}</p>
              {c.question}
              {unavailable
                ? <p className={note}>Could not check “{c.expected}”. Page text is unavailable or incomplete.</p>
                : <p className={c.passed ? 'text-ok' : 'text-danger'}>{c.passed ? 'Found' : 'Missing'} “{c.expected}”</p>}
            </div>
          );
        })}
        <form className="space-y-2 py-3" onSubmit={async e => {
          const form = e.currentTarget;
          const get = values(e);
          if (missing) return;
          if (await save({ ...version, action: 'check', question: get('question'), expected: get('expected'),
            ...(pageId && { pageId }) })) form.reset();
        }}>
          <label className={label}><span>Check against</span>
            <select className={selectField} value={pageId} onChange={e => setPageId(e.target.value)}>
              <option value="">Current instruction (shared)</option>
              {missing && <option value={pageId}>Page unavailable</option>}
              {eligible.map(p => <option key={p.id} value={p.id}>{p.title || 'Untitled page'} (private check)</option>)}
            </select>
          </label>
          <p className={note}>{pageId ? 'Only you can see this page check. It stays out of the handover.' : 'The team and handover recipients can see this question and phrase.'}</p>
          <label className={label}><span>Question</span><input className={field} required maxLength={300} name="question" /></label>
          <label className={label}><span>Expected phrase</span><input className={field} required maxLength={300} name="expected" /></label>
          <Button size="sm" type="submit" disabled={missing}>{pageId ? 'Save private check' : 'Save shared question'}</Button>
        </form>
      </details>
      <details>
        <summary className={summary}>Test evidence · {d.evidence.length}</summary>
        <p className={note}>Attach an existing test run or report a result manually. Check the date and commit before relying on it.</p>
        {d.evidence.map((e, i) => (
          <div className="py-2" key={i}>
            <span className={e.result === 'pass' ? 'text-ok' : 'text-danger'}>{e.result === 'pass' ? 'Passed' : 'Failed'}</span> · {e.label}
            {e.provider === 'github'
              ? <a className="underline" href={e.reference} target="_blank" rel="noopener noreferrer">GitHub Actions · {e.commit?.slice(0,8)} · {fullTime(e.runAt!)}</a>
              : <p>Self-reported · {e.reference}</p>}
            <p className={note}>v{e.revision}{e.revision !== d.revision && ' (older revision)'} · {e.author} · {fullTime(e.createdAt)}</p>
          </div>
        ))}
        <form className="space-y-2 border-b border-line py-3" onSubmit={async e => {
          const form = e.currentTarget;
          const get = values(e);
          if (await save({ ...version, action: 'github', reference: get('reference') })) form.reset();
        }}>
          <label className={label}><span>Public GitHub Actions run URL</span>
            <input className={field} type="url" name="reference" maxLength={300} required />
          </label>
          <Button size="sm" type="submit">Import test result</Button>
        </form>
        <form className="space-y-2 py-3" onSubmit={async e => {
          const form = e.currentTarget;
          const get = values(e);
          if (await save({ ...version, action: 'evidence', label: get('label'), reference: get('reference'),
            result: get('result') === 'pass' ? 'pass' : 'fail' })) form.reset();
        }}>
          <label className={label}><span>Test and environment</span><input className={field} required maxLength={300} name="label" /></label>
          <label className={label}><span>Build or test reference</span><input className={field} required maxLength={300} name="reference" /></label>
          <label className={label}><span>Result</span>
            <select className={selectField} name="result" required defaultValue="">
              <option value="" disabled>Select result</option><option value="pass">Passed</option><option value="fail">Failed</option>
            </select>
          </label>
          <Button size="sm" type="submit">Record evidence</Button>
        </form>
      </details>
    </>
  );
}

function DecisionItem({ decision: d, tasks, pages, save, first }: {
  decision: Decision; tasks: DecisionReport['tasks']; pages: DecisionReport['pages']; save: Save; first: boolean;
}) {
  const [mode, setMode] = useState<'revise' | 'retire' | null>(null);
  const [open, setOpen] = useState(first);
  const pending = d.impacts.filter(i => !i.exception).length;
  const history = d.history.filter(r => r.revision !== d.revision);
  return (
    <details className="group rounded-lg border border-line" open={open} onToggle={e => setOpen(e.currentTarget.open)}>
      <summary className="flex cursor-pointer list-none items-center gap-2 p-3 hover:bg-hover">
        <ChevronRight className="shrink-0 text-muted group-open:rotate-90" size={16} />
        <div className="min-w-0 flex-1">
          <div className="line-clamp-2 text-md font-semibold">{d.current}</div>
          <p className={note}>v{d.revision} · {scopeName(d, tasks)}</p>
        </div>
        <span className={cn('shrink-0 rounded px-2 py-1 text-xs', pending ? 'bg-accent-soft text-accent-strong' : 'bg-surface text-muted')}>
          {pending} to review
        </span>
      </summary>
      <div className="divide-y divide-line border-t border-line px-4">
        <RecordText revision={d} tasks={tasks} />
        <section className="py-3">
          <h4 className="font-semibold">Affected work</h4>
          {!d.impacts.length && <p className={note}>No previous wording found in the items checked.</p>}
          <div className="divide-y divide-line">
            {d.impacts.map(i => <ImpactRow key={JSON.stringify([i.kind, i.id, i.title, i.exception])} decision={d} item={i} save={save} />)}
          </div>
        </section>
        <Checks decision={d} save={save} pages={pages} />
        <details>
          <summary className={summary}>Previous revisions · {history.length}</summary>
          {!history.length && <p className={note}>This is the first approval.</p>}
          {history.map(r => <RecordText key={r.revision} revision={r} tasks={tasks} />)}
        </details>
        {d.canManage && <div className="py-3">
          {mode === 'revise' ? <Approval decision={d} tasks={tasks} save={save} cancel={() => setMode(null)} />
            : mode === 'retire' ? (
              <div className="space-y-2">
                <p>Retire this decision? It will leave active checks and future agent briefs.</p>
                <div className={actions}>
                  <Button size="sm" className="text-danger" onClick={() => save({ action: 'retire', id: d.id, revision: d.revision })}>Confirm retirement</Button>
                  <Button size="sm" variant="ghost" onClick={() => setMode(null)}>Cancel</Button>
                </div>
              </div>
            ) : (
              <div className={actions}>
                <Button size="sm" onClick={() => setMode('revise')}>Revise decision</Button>
                <Button size="sm" variant="ghost" onClick={() => setMode('retire')}>Retire</Button>
              </div>
            )}
        </div>}
      </div>
    </details>
  );
}

export function TaskWhy({ taskId, report, onReview }: { taskId: string; report: DecisionReport; onReview: () => void }) {
  const { linked, project } = taskContext(report.decisions, taskId);
  return (
    <section className="space-y-3">
      <h3 className="text-lg font-semibold">Why this task?</h3>
      {linked.length === 0 && <p>No decision is linked directly to this task. Its original reason is unknown.</p>}
      {[...linked, ...project].map((d, index) => {
        const exception = d.impacts.find(i => i.kind === 'task' && i.id === taskId)?.exception;
        return <div key={d.id}>
          {index === linked.length && <h4 className="border-t border-line pt-3 font-semibold">Project-wide guidance</h4>}
          {exception && <p className="font-medium text-accent-strong">Exception for this task · {exception}</p>}
          <RecordText revision={d} tasks={report.tasks} />
        </div>;
      })}
      {report.partial && <p className={note}>Search incomplete. Some task details may be missing.</p>}
      <Button onClick={onReview}>Review project decisions</Button>
    </section>
  );
}

function PlanCheck({ projectId, report }: { projectId: string; report: DecisionReport }) {
  const [result, setResult] = useState<{ report: DecisionReport; matches: PlanMatch[] } | null>(null);
  const matches = result?.report === report ? result.matches : null;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <section className="space-y-3">
      <form className="space-y-2" onSubmit={async e => {
        const get = values(e);
        setBusy(true);
        setError('');
        setResult(null);
        try { setResult({ report, matches: (await decisionsApi.plan(projectId, get('plan'))).matches }); }
        catch (err) { setError(err instanceof Error ? err.message : 'Could not check the plan.'); }
        finally { setBusy(false); }
      }}>
        <label className={label}><span>What are you planning to do?</span>
          <textarea name="plan" className={area} required rows={6} readOnly={busy} maxLength={20000} onChange={() => setResult(null)} />
        </label>
        <p className={note}>Looks for previous wording across all task and project decisions. Check task scope and exceptions before acting. Different wording can go undetected.</p>
        <Button type="submit" variant="primary" disabled={busy}>{busy ? 'Checking…' : 'Check plan'}</Button>
      </form>
      {error && <p role="alert" className="text-danger">{error}</p>}
      {matches && <p role="status">{matches.length ? `${matches.length} possible conflict${matches.length === 1 ? '' : 's'}` : 'No previous wording found.'}</p>}
      {matches?.map(m => {
        const d = report.decisions.find(x => x.id === m.id);
        return (
          <article key={m.id} className="border-l-2 border-accent pl-3">
            <p className="text-muted">Found “{m.previous}”</p>
            <p className="font-medium">{m.current}</p>
            <p className={note}>{scopeName(m, report.tasks)}</p>
            {d && d.current === m.current && d.taskId === m.taskId
              ? <p className={note}>{d.rationale} {d.source}</p>
              : <p className={note}>Refresh decisions to see the latest reasoning.</p>}
          </article>
        );
      })}
    </section>
  );
}

function Handover({ name, report }: { name: string; report: DecisionReport }) {
  const content = handover(name, report);
  function download() {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type: 'text/markdown;charset=utf-8' }));
    a.download = `${name}-decisions.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  return (
    <section className="space-y-3">
      <p>Anyone with this file can read the shared decisions, open tasks, exceptions and results below. Page matches and private checks are excluded.</p>
      <Button onClick={download} leftIcon={<Download size={15} />}>Download Markdown</Button>
      <pre className="whitespace-pre-wrap rounded-md bg-surface p-3 text-xs">{content}</pre>
    </section>
  );
}

const tabs = ['Review', 'Check a plan', 'Handover'] as const;
const notices = {
  approve: 'Decision approved.', except: 'Exception recorded.', restore: 'Exception removed.',
  repair: 'Task title updated.', suggest: 'Suggestion sent for page review.',
  retire: 'Decision retired.', check: 'Question saved.', github: 'GitHub Actions result imported.', evidence: 'Test result recorded.',
};

export function DecisionsDialog({ projectId, name, taskId, onClose, onRepair }: Props) {
  const [report, setReport] = useState<DecisionReport>();
  const [tab, setTab] = useState<typeof tabs[number]>('Review');
  const [why, setWhy] = useState(!!taskId);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const attention = report?.decisions.filter(d =>
    d.impacts.some(i => !i.exception) || d.checks.some(c => !c.passed) ||
    d.evidence.find(e => e.revision === d.revision)?.result === 'fail');
  const [onlyAttention, setOnlyAttention] = useState(false);
  const panel = useRef<HTMLFieldSetElement>(null);
  useEffect(() => { panel.current?.parentElement?.scrollTo(0,0); },[tab,why,report?.decisions[0]?.createdAt]);
  const latest = useRef(0);
  async function load() {
    const sequence = ++latest.current;
    setBusy(true);
    setError('');
    try {
      const data = await decisionsApi.read(projectId);
      if (sequence === latest.current) setReport(data);
    } catch (err) {
      if (sequence !== latest.current) return;
      setReport(undefined);
      setError(err instanceof Error ? err.message : 'Could not load decisions.');
    } finally {
      if (sequence === latest.current) setBusy(false);
    }
  }
  useEffect(() => { void load(); }, [projectId]);

  const save: Save = async change => {
    setBusy(true);
    setNotice('');
    setError('');
    try {
      const result = await decisionsApi.save(projectId, change);
      if (change.action === 'approve') setOnlyAttention(false);
      if (change.action === 'repair') onRepair(change.targetId, result.title ?? change.replacement);
      setNotice(notices[change.action]);
      await load();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the change.');
      setBusy(false);
      return false;
    }
  };

  return (
    <Modal open onOpenChange={open => { if (!open) onClose(); }} width={720} className="max-h-[88dvh]"
      title={<><BookOpenCheck size={17} className="shrink-0" /><span className="truncate">Decisions · {name}</span></>}>
      {!why && (
        <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-line px-2 py-2">
          {tabs.map(t => <Button key={t} variant={t === tab ? 'subtle' : 'ghost'} size="sm" className="px-2"
            aria-pressed={tab === t} disabled={busy} onClick={() => { setTab(t); setNotice(''); }}>{t}</Button>)}
          <Button size="sm" variant="ghost" className="ml-auto px-1.5" aria-label="Refresh decisions"
            disabled={busy} onClick={() => { setNotice(''); void load(); }}><RefreshCw size={15} /></Button>
        </div>
      )}
      {error ? (
        <div role="alert" className="flex shrink-0 items-center justify-between gap-2 bg-danger-soft px-4 py-2 text-sm text-danger">
          <span>{notice} {error}</span><Button size="sm" onClick={load}>Refresh</Button>
        </div>
      ) : (busy || notice) && <div role="status" className="shrink-0 bg-surface px-4 py-2 text-sm text-muted">{busy ? 'Updating…' : notice}</div>}
      {report && (
        <ModalBody className="p-4 text-sm text-ink [overflow-wrap:anywhere] sm:p-5">
          <fieldset ref={panel} disabled={busy} className="min-w-0">
            {why && taskId ? <TaskWhy taskId={taskId} report={report} onReview={() => setWhy(false)} /> : (
              <>
                {report.partial && <p className="mb-3 font-medium text-danger">Search incomplete. Some matches may be missing.</p>}
                <div hidden={tab !== 'Review'} className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {!!report.decisions.length && <p className={note}>
                      Checked {report.tasks.length} open task {report.tasks.length === 1 ? 'title' : 'titles'} and {report.pagesChecked} linked {report.pagesChecked === 1 ? 'page' : 'pages'}.<br />
                      Matches use previous wording. Review each in context.
                    </p>}
                    {!!report.decisions.length && !adding && (
                      <Button size="sm" variant="primary" leftIcon={<Plus size={14} />} onClick={() => setAdding(true)}>Check a change</Button>
                    )}
                  </div>
                  {(adding || !report.decisions.length) && (
                    <Approval tasks={report.tasks} save={save} initialTask={taskId} cancel={report.decisions.length ? () => setAdding(false) : undefined} />
                  )}
                  {!!report.decisions.length && (
                    <label className="flex items-center gap-2 py-1 text-xs text-muted">
                      <input type="checkbox" checked={onlyAttention} onChange={e=>setOnlyAttention(e.target.checked)} />
                      Show only decisions with wording matches, missing checks or a failed test ({attention?.length})
                    </label>
                  )}
                  {(onlyAttention ? attention ?? [] : report.decisions).map((d, i) => (
                    <DecisionItem key={`${d.id}-${d.revision}`} decision={d} first={i === 0} tasks={report.tasks} pages={report.pages} save={save} />
                  ))}
                </div>
                <div hidden={tab !== 'Check a plan'}><PlanCheck projectId={projectId} report={report} /></div>
                {tab === 'Handover' && <Handover name={name} report={report} />}
              </>
            )}
          </fieldset>
        </ModalBody>
      )}
    </Modal>
  );
}
