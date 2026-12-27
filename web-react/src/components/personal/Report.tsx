import { useMemo, useState } from 'react';
import { ArrowUpRight, CheckCircle2, ChevronRight, CircleDashed, GitBranch, History, Search, Sparkles } from 'lucide-react';
import { analyze, maps, type Answer, type Entry, type KnowledgeData, type Source } from '../../lib/knowledge';
import { isClosed, isComplete, type ProjectRow } from '../../lib/tasksApi';
import { dbUrl, docUrl } from '../../lib/route';
import './report.css';
import { Button } from '../ui/Button';

const tabs = ['Overview', 'Evolution', 'Features', 'Decisions', 'Open work', 'Sources', 'Ask'] as const;
type Tab = typeof tabs[number];

function SourceLink({ source }: { source: Source }) {
  const href = source.page ? docUrl(source.page, source.block) : dbUrl(source.project!) +
    (source.task ? '?task=' + encodeURIComponent(source.task) : source.decision ? '?decisions=1' : '');
  return <a href={href} target="_blank" rel="noopener noreferrer"
    className="inline-flex min-h-6 max-w-full items-center gap-1 text-xs font-medium text-accent-strong hover:underline">
    <span className="truncate">{source.decision ? 'Project decisions' : source.task ? 'Open task' : source.title}</span>
    <ArrowUpRight size={13} className="shrink-0" />
  </a>;
}

const formatDate = (s: string) => new Date(s.length === 10 ? s + 'T12:00:00' : s)
  .toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

function Items({ rows, timeline = false }: { rows: Entry[]; timeline?: boolean }) {
  const [limit, setLimit] = useState(40);
  if (!rows.length) return <p className="py-5 text-sm text-muted">No matching records in these sources.</p>;
  return <>
    <ol>{rows.slice(0, limit).map((item, idx) =>
      <li key={idx} className={timeline ? 'relative ml-2 border-l border-line-strong pb-6 pl-6' : 'border-b border-line py-4'}>
        {timeline && <span className="absolute -left-[5px] top-1 h-2.5 w-2.5 rounded-full bg-accent" />}
        <div className="mb-1 flex flex-wrap items-center gap-x-2 text-xs text-muted tabular-nums">
          {item.date && <time dateTime={item.date}>{formatDate(item.date)}</time>}
          <span className="font-medium">{item.date && '· '}{item.label}</span>
          {item.evidence !== 'Recorded' && <span>· {item.evidence}</span>}
        </div>
        <div className="text-md font-medium leading-snug [overflow-wrap:anywhere]">{item.title}</div>
        {item.detail && <p className="my-1 whitespace-pre-wrap break-words text-sm text-muted">{item.detail}</p>}
        <SourceLink source={item.source} />
      </li>)}</ol>
    {rows.length > limit && <Button className="mt-4" onClick={() => setLimit(limit + 40)}>Show more</Button>}
  </>;
}

function sinceDate(date?: string) {
  if (!date) return '';
  return date.slice(0, 10);
}

function Evolution({ rows, previous }: { rows: Entry[]; previous: number }) {
  const [month, setMonth] = useState('');
  const [filter, setFilter] = useState('all');
  const events = rows.filter(r => filter === 'all' || (filter === 'mentions' ? r.evidence === 'Document' || r.evidence === 'Needs review' :
    r.evidence === 'Recorded' && (filter !== 'new' || Date.parse(r.date!) > previous)));
  const months = new Map<string, number>();
  for (const row of events) {
    const m = sinceDate(row.date).slice(0, 7);
    months.set(m, (months.get(m) || 0) + 1);
  }
  const dates = [...months.keys()].reverse();
  const high = Math.max(...months.values());
  const monthLabel = (m: string) => new Date(m + '-01T12:00:00')
    .toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
  const through = dates.includes(month) ? month : '';
  const snapshot = events.filter(r => !through || r.date!.slice(0, 7) <= through);
  return <section>
    <div className="mb-4 flex flex-wrap gap-2">
      {Object.entries({ all: 'All events', recorded: 'Recorded history', mentions: 'Dates in text', ...(previous ? { new: 'Since last visit' } : {}) }).map(([key, label]) =>
        <Button key={key} size="sm" variant={filter === key ? 'subtle' : 'ghost'} aria-pressed={filter === key}
          onClick={() => { setFilter(key); setMonth(''); }}>{label}</Button>)}
    </div>
    {events.length > 0 && <div className="mb-6 rounded-xl bg-surface p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold">{through ? 'Through ' + monthLabel(through) : 'Events by month'}</h2>
        <Button variant="ghost" size="sm" onClick={() => setMonth('')}>All dates</Button>
      </div>
      <div className="scrollarea mt-3 flex overflow-x-auto pb-1">
        {dates.map(m => <button key={m} aria-pressed={through === m}
          className="flex h-28 min-w-20 flex-1 flex-col items-center justify-end gap-1 rounded-md text-xs text-muted hover:bg-hover aria-pressed:bg-selected"
          onClick={() => setMonth(through === m ? '' : m)}>
          <span>{months.get(m)}</span><span className={'w-8 rounded-t ' + (through && m > through ? 'bg-line-strong' : 'bg-accent')} style={{ height: 6 + 50 * months.get(m)! / high }} />
          <span>{monthLabel(m)}</span>
        </button>)}
      </div>
      {dates.length > 1 && <input className="mt-3 w-full accent-[var(--accent)]" aria-label="Show events through month" type="range"
        min={0} max={dates.length - 1} value={through ? dates.indexOf(through) : dates.length - 1}
        aria-valuetext={through || 'Latest'} onChange={e => {
          const index = Number(e.target.value);
          setMonth(dates[index]);
          e.currentTarget.previousElementSibling?.children[index]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }} />}
      <p className="mt-2 text-xs text-muted">Only months with events are shown. Dates in text can be plans or deadlines.</p>
    </div>}
    <Items rows={snapshot} timeline />
  </section>;
}

function Ask({ entries }: { entries: Entry[] }) {
  const [question, setQuestion] = useState('How did this project evolve, what was built and what remains open?');
  const [answers, setAnswers] = useState<Answer[]>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [used, setUsed] = useState<{ e: Entry; text: string }[]>([]);
  const selected = useMemo(() => {
    const terms = new Set(question.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []);
    return entries.map(e => {
      const text = [e.date, e.source.title, e.label, e.title, e.detail].filter(Boolean).join(' · ').slice(0, 900);
      const score = [...terms].filter(t => text.toLowerCase().includes(t)).length;
      return { e, text, score };
    }).sort((a,b) => b.score - a.score).slice(0, 80);
  }, [entries, question]);
  async function submit() {
    setBusy(true);
    setError('');
    setAnswers(undefined);
    setUsed(selected);
    try { setAnswers(await maps.ask(question, selected.map(s => s.text))); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  return <section className="max-w-3xl">
    <h2 className="mb-4 flex items-center gap-2 text-lg font-semibold"><Sparkles size={18} /> Ask about these sources</h2>
    <textarea className="w-full rounded-lg border border-line-strong bg-canvas p-3 text-md" rows={3}
      disabled={busy} maxLength={500} value={question} aria-label="Question"
      onChange={e => { setQuestion(e.target.value); setAnswers(undefined); }} />
    <p className="mt-2 text-sm text-muted">Asking sends your question and the excerpts below, which may include private text, to this workspace’s configured AI provider.</p>
    <details className="my-4 text-sm">
      <summary className="cursor-pointer font-medium">Review {selected.length} of {entries.length} excerpts</summary>
      <ol className="mt-3 max-h-64 list-decimal overflow-auto pl-6">{selected.map((s,i) => <li key={i} className="mb-2 break-words">{s.text}</li>)}</ol>
    </details>
    <Button variant="primary" disabled={!selected.length || busy || !question.trim()} onClick={submit}>{busy ? 'Reading sources…' : 'Ask AI'}</Button>
    {error && <p role="alert" className="mt-4 text-danger-strong">{error}</p>}
    {answers && <div className="mt-6 border-t border-line pt-5">
      <h3 className="font-semibold">AI interpretation</h3>
      <p className="text-xs text-muted">{answers.length ? 'Check the cited sources before relying on these claims.' : 'No supported answer was returned.'}</p>
      {answers.map((a,i) => <div className="mt-5" key={i}><p className="break-words text-md">{a.text}</p>
        {a.sources.map(n => <details key={n} className="mt-2 text-sm text-muted">
          <summary className="cursor-pointer">Source {n} · {used[n-1].e.source.title}</summary>
          <p className="my-1 break-words">{used[n-1].text}</p><SourceLink source={used[n-1].e.source} />
        </details>)}
      </div>)}
    </div>}
  </section>;
}

export function Report({ data, project, previous, revision }: { revision: number; data: KnowledgeData; project?: ProjectRow; previous: number }) {
  const [tab, setTab] = useState<Tab>('Overview');
  const [query, setQuery] = useState('');
  const result = useMemo(() => analyze(data, project), [data, project]);
  const completed = data.tasks.filter(t => isComplete(t.status)).length;
  const total = data.tasks.filter(t => t.status !== 'discarded').length;
  const open = data.tasks.filter(t => !isClosed(t.status)).length;
  const matches = (e: Entry) => [e.title,e.detail,e.label,e.source.title].join(' ').toLowerCase().includes(query.toLowerCase());
  const sections = [
    { title: 'Features', rows: result.features, icon: CheckCircle2, color: 'text-ok' },
    { title: 'Decisions', rows: result.decisions, icon: GitBranch, color: 'text-accent-strong' },
    { title: 'Open work', rows: result.open, icon: CircleDashed, color: 'text-amber-700 dark:text-amber-300' },
  ] as const;
  const active = sections.find(s => s.title === tab);
  const sources = data.pages.map(p => {
    const task = data.tasks.find(t => t.doc_id === p.id);
    return { title: p.title, detail: p.blocks[0]?.text.slice(0, 200), label: 'Last edited', date: p.updated_at,
      source: task ? { title: task.title, project: task.project_id, task: task.id } : { page: p.id, title: p.title },
      evidence: 'Recorded' as const };
  });
  const history = result.timeline.filter(e => e.evidence === 'Recorded' && Date.parse(e.date!) <= Date.now());
  const changes = previous ? history.filter(e => Date.parse(e.date!) > previous) : [];
  const recent = (changes.length ? changes : history).slice(0, 4);
  return <div className="knowledge-report">
    <nav aria-label="Knowledge views" className="knowledge-views mb-6 flex flex-wrap gap-x-5 border-b border-line">
      {tabs.map(t => <button key={t} aria-pressed={t === tab} onClick={() => { setTab(t); setQuery(''); }}
        className="mn-hit shrink-0 border-b-2 border-transparent py-3 text-sm font-medium text-muted hover:text-ink aria-pressed:border-accent aria-pressed:text-ink">{t}</button>)}
    </nav>
    {tab !== 'Overview' && tab !== 'Ask' && <label className="mb-5 flex max-w-lg items-center gap-2 rounded-lg border border-line px-3">
      <Search size={16} /><input type="search" aria-label="Filter findings" value={query} onChange={e => setQuery(e.target.value)}
        placeholder="Filter findings and sources" className="h-10 min-w-0 flex-1 bg-transparent text-sm" /></label>}
    {tab === 'Overview' && <>
      {!!total && <div className="mb-4">
        <div className="mb-2 flex flex-wrap justify-between gap-x-3 text-sm font-medium tabular-nums"><span>{completed} of {total} {total === 1 ? 'task' : 'tasks'} completed</span><span>{open} open {open === 1 ? 'task' : 'tasks'}</span></div>
        <div className="h-1.5 overflow-hidden rounded bg-selected"><div className="h-full bg-ok" style={{width: completed / total * 100 + '%'}} /></div>
      </div>}
      <div className="knowledge-summary grid gap-6">
        {sections.map(s => <section key={s.title} className="min-w-0">
          <button className="flex w-full items-center gap-2 border-b border-line-strong py-3 text-left text-md font-semibold hover:text-accent-strong" onClick={() => setTab(s.title)}>
            <s.icon size={17} className={s.color} />{s.title}<span className="text-sm font-normal tabular-nums text-muted">{s.rows.length}</span>
            <ChevronRight size={16} className="ml-auto" />
          </button>
          <Items rows={s.rows.slice(0,3)} />
        </section>)}
      </div>
      <section className="mt-8">
        <button className="mb-5 flex items-center gap-2 text-lg font-semibold" onClick={() => setTab('Evolution')}>
          <History size={18} /> {changes.length ? 'Since last visit · ' + changes.length : 'Recent history'} <ChevronRight size={16} /></button>
        <Items rows={recent} timeline />
      </section>
    </>}
    {tab === 'Evolution' && <Evolution rows={result.timeline.filter(matches)} previous={previous} />}
    {active && <section key={tab}>
      <p className="text-sm text-muted">{tab === 'Features' ? 'Completed work, feature tasks and topics from documents. Completion alone does not establish a release.' :
        tab === 'Decisions' ? 'Approved decisions and mentions in documents. Earlier revisions appear in Evolution.' :
        'Active tasks, unchecked items and possible follow-ups. Check the original text for context.'}</p>
      <Items rows={active.rows.filter(matches)} />
    </section>}
    {tab === 'Sources' && <>
      {project && <a className="font-medium text-accent-strong hover:underline" href={dbUrl(project.id)}>Open project · {project.name}</a>}
      <Items rows={sources.filter(matches)} />
    </>}
    {tab === 'Ask' && <Ask key={revision} entries={result.excerpts} />}
  </div>;
}
