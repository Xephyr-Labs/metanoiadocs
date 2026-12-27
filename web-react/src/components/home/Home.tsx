import { useCallback, useEffect, useState, useRef } from 'react';
import { BadgeCheck, ChevronDown, FileText, Plus, RefreshCw, Upload } from 'lucide-react';
import { useAuth } from '../../store/auth';
import { useWorkspace } from '../../store/workspace';
import { relativeTime } from '../../lib/time';
import { pickImportFiles } from '../../lib/docFiles';
import { tasksApi, type HomePayload, type MyTask, type NeedsPayload } from '../../lib/tasksApi';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { IconButton } from '../ui/IconButton';
import { Skeleton } from '../ui/Skeleton';
import { inCurrentSpace } from '../../lib/spaceTree';
import { Card, DocCard, TaskBucket } from './cards';
import { AgentActivity } from './AgentActivity';
import { WorkflowStarter } from './WorkflowStarter';
import { Briefing } from './Briefing';
import { NeedsYou } from './NeedsYou';
import { TodaysMeetings } from './TodaysMeetings';
import { pageFrame } from '../ui/styles';

const BUCKETS: MyTask['bucket'][] = ['overdue', 'today', 'week', 'later'];

function greeting(hour: number) {
  if (hour < 5) return 'Still up';
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

/**
 * The landing surface. Sign-in used to drop straight into a document; this
 * answers "what happened, what's mine, what was I doing" first.
 */
export function Home() {
  const ws = useWorkspace();
  const auth = useAuth();
  const [data, setData] = useState<HomePayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Home is the space you are in, like the sidebar beside it.
  const spaceId = ws.currentSpaceId || undefined;
  // Only the newest request may land: the first load can go out before the
  // spaces arrive (unscoped, every joined space) and finish after the scoped
  // one, and a quick switch races the same way.
  const seq = useRef(0);
  const load = useCallback(async () => {
    const n = ++seq.current;
    try {
      const d = await tasksApi.home(spaceId);
      if (n !== seq.current) return;
      setData(d);
      setError(null);
    } catch (e) {
      if (n !== seq.current) return;
      setError(e instanceof Error ? e.message : 'Could not load your dashboard.');
    }
  }, [spaceId]);

  // "Needs you" loads on its own, guarded the same way; a failure only hides it.
  const [needs, setNeeds] = useState<NeedsPayload | null>(null);
  const needsSeq = useRef(0);
  const loadNeeds = useCallback(async () => {
    const n = ++needsSeq.current;
    const d = await tasksApi.needs(spaceId).catch(() => null);
    if (n === needsSeq.current) setNeeds(d);
  }, [spaceId]);
  const reload = useCallback(() => { load(); loadNeeds(); }, [load, loadNeeds]);

  // A new space never shows the old one's numbers while its own load.
  useEffect(() => { setData(null); setNeeds(null); reload(); }, [reload]);

  // Recents are per-browser (localStorage), so prefer the docs this person
  // actually opened and fall back to workspace-wide recency to fill the row.
  const recents = (() => {
    if (!data) return [];
    const byId = new Map(data.recentDocs.map((d) => [d.id, d]));
    const mine = ws.recentIds
      .filter((id) => !ws.pages[id] || inCurrentSpace(ws.pages[id].spaceId, ws.currentSpaceId, ws.spaces))
      .map((id) => byId.get(id) ?? (ws.pages[id] && {
        id, title: ws.pages[id].title, icon: ws.pages[id].icon,
        updated_at: ws.pages[id].updatedAt, updated_by_name: null,
      }))
      .filter(Boolean) as HomePayload['recentDocs'];
    const seen = new Set(mine.map((d) => d.id));
    return [...mine, ...data.recentDocs.filter((d) => !seen.has(d.id))].slice(0, 4);
  })();

  const openTask = (t: MyTask) => ws.openProject(t.project_id, t.id);

  // "My tasks" merges every project, which is noise for someone who only works
  // in one of them. The choice is remembered per browser, the way the project
  // views remember their filters.
  const [scope, setScope] = useState(() => {
    try { return localStorage.getItem('mn-home-project') || 'all'; } catch { return 'all'; }
  });
  const pickScope = (value: string) => {
    setScope(value);
    try {
      if (value === 'all') localStorage.removeItem('mn-home-project');
      else localStorage.setItem('mn-home-project', value);
    } catch {
      /* private mode — the choice still holds for this session */
    }
  };

  return (
    <div data-view-scroll className="scrollarea h-full overflow-y-auto bg-canvas">
      <div className={pageFrame + " mn-home"}>
        <header className="mb-6 flex items-start justify-between gap-3 sm:items-end sm:gap-4">
          <div>
            <h1 className="font-display text-2xl font-semibold leading-7 tracking-[-0.03em] text-ink md:text-4xl md:leading-9">
              {greeting(new Date().getHours())}, {(auth.user?.name || auth.user?.username || 'there').split(' ')[0]}
            </h1>
            <p className="mt-2 text-sm text-muted">
              {new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <IconButton icon={<RefreshCw size={16} />} label="Refresh" onClick={reload} />
            {/* Beside New page, because the two are the same decision: start a
                page empty, or start it from a file you already have. Secondary,
                because starting empty is the common one. */}
            <Button
              className="max-md:hidden"
              leftIcon={<Upload size={16} />}
              onClick={() => { pickImportFiles().then((f) => { if (f.length) ws.importFiles(f, null); }); }}
            >
              Import
            </Button>
            <Button className="max-md:hidden" variant="primary" leftIcon={<Plus size={16} />} onClick={() => ws.createPage(null)}>
              New page
            </Button>
          </div>
        </header>

        {error && (
          <div className="mb-8 rounded-lg bg-surface px-4 py-3 text-sm text-danger-strong shadow-subtle">{error}</div>
        )}

        {needs && <NeedsYou needs={needs} onChanged={reload} />}
        <TodaysMeetings />

        {!data ? (
          <div className="space-y-4">
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-40 w-full" />
            <Skeleton className="h-40 w-full" />
          </div>
        ) : (
          <>
            {recents.length > 0 && (
              <section className="mb-8">
                <div className="mb-3 flex items-baseline justify-between gap-4">
                  <h2 className="text-sm font-semibold text-ink">Jump back in</h2>
                  <span className="text-2xs text-faint">Recently opened</span>
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 2xl:grid-cols-4">
                  {recents.map((d) => <DocCard key={d.id} doc={d} onOpen={() => ws.select(d.id)} />)}
                </div>
              </section>
            )}

            <div className="mb-8">
              {(() => {
                // Only projects this person actually has tasks in, so every
                // option in the list leads somewhere.
                const mine = BUCKETS.flatMap((b) => data.myTasks[b]);
                const projects = [...new Map(mine.map((t) => [t.project_id, t])).values()]
                  .sort((a, b) => a.project_name.localeCompare(b.project_name));
                // A remembered project whose tasks are all done would leave the
                // select showing a blank value, so fall back to everything.
                const active = projects.some((p) => p.project_id === scope) ? scope : 'all';
                const shown = (b: MyTask['bucket']) =>
                  active === 'all' ? data.myTasks[b] : data.myTasks[b].filter((t) => t.project_id === active);
                return (
                  <Card
                    title="My tasks"
                    action={projects.length > 1 && (
                      // A label drawn in the card's own type with the native
                      // select laid invisibly over it. The select has to stay
                      // 16px on touch screens or iOS zooms the page when it
                      // opens, and a 16px control under a 14px heading read
                      // as the loudest thing on the card. Drawn this way the
                      // phone still gets its own picker, and the visible text
                      // matches the desktop at 13px. `mn-stay-hidden` keeps
                      // the select invisible when a keyboard focuses it; the
                      // wrapper draws the focus ring instead.
                      <div className="relative flex h-6 max-w-[11rem] items-center gap-0.5 rounded px-1.5 text-xs text-muted hover:bg-hover focus-within:outline focus-within:outline-2 focus-within:outline-accent">
                        <span className="truncate">
                          {active === 'all' ? 'All projects' : projects.find((p) => p.project_id === active)?.project_name}
                        </span>
                        <ChevronDown size={12} className="shrink-0" aria-hidden />
                        <select
                          aria-label="Filter tasks by project"
                          value={active}
                          onChange={(e) => pickScope(e.target.value)}
                          className="mn-stay-hidden absolute inset-0 w-full cursor-pointer opacity-0 coarse:-inset-y-2.5"
                        >
                          <option value="all">All projects</option>
                          {projects.map((p) => (
                            <option key={p.project_id} value={p.project_id}>{p.project_name}</option>
                          ))}
                        </select>
                      </div>
                    )}
                  >
                    {BUCKETS.some((b) => shown(b).length) ? (
                      BUCKETS.map((b) => (
                        <TaskBucket key={b} bucket={b} tasks={shown(b)} onOpen={openTask} />
                      ))
                    ) : (
                      <EmptyState
                        compact
                        icon={FileText}
                        title={active === 'all' ? 'Nothing assigned to you' : 'Nothing here in this project'}
                        hint={active === 'all' ? 'Tasks you own show up here.' : 'Switch back to all projects to see the rest.'}
                      />
                    )}
                  </Card>
                );
              })()}
            </div>
            {!!data.reviewPages?.length && (
              <section className="mb-8" aria-label="Pages to review">
                <div className="mb-3 flex items-baseline justify-between gap-4">
                  <h2 className="text-sm font-semibold text-ink">Pages to review</h2>
                  <span className="text-2xs text-faint">Pages you own that need another look</span>
                </div>
                <div className="space-y-px">
                  {data.reviewPages.map((p) => (
                    <button key={p.id} type="button" onClick={() => ws.select(p.id)}
                      className="flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left hover:bg-hover">
                      <BadgeCheck size={16} className="shrink-0 text-amber-600 dark:text-amber-400" />
                      <span className="min-w-0 flex-1 truncate text-sm text-ink">{p.title || 'Untitled'}</span>
                      <span className="shrink-0 text-2xs text-faint">
                        {p.reason === 'edited' ? 'Edited since verified' : 'Review date passed'} · verified {relativeTime(p.verifiedAt)}
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            )}

          </>
        )}
        {data && <Briefing key={'briefing-' + spaceId} data={data} userId={auth.user?.id} />}
        <AgentActivity key={spaceId} needs={needs} />
        <WorkflowStarter />
      </div>
    </div>
  );
}
