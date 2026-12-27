import { useEffect, useRef, useState } from 'react';
import { Headphones, Square } from 'lucide-react';
import { ListenSession } from '../../lib/listenSession';
import type { HomePayload } from '../../lib/tasksApi';
import { relativeTime } from '../../lib/time';
import { toast } from '../../lib/toast';
import { Button } from '../ui/Button';

type Props = { data: HomePayload; userId?: string };
export function Briefing({ data, userId }: Props) {
  const [playing, setPlaying] = useState(false);
  const [seen, setSeen] = useState(false);
  const session = useRef<ListenSession | null>(null);
  useEffect(() => () => session.current?.close(), []);
  const items = data.briefing ?? [];
  const urgent = data.myTasks.overdue.length + data.myTasks.today.length;
  const reviews = data.reviewPages?.length ?? 0;
  if (!items.length && !urgent && !reviews) return null;
  const key = (id: string) => 'mn-briefing-' + userId + '-' + id;
  const changes = items.filter((item) => {
    try {
      return localStorage.getItem(key(item.id)) !== String(item.revision);
    } catch {
      return true;
    }
  });
  const markRead = () => {
    try {
      for (const item of items) localStorage.setItem(key(item.id), String(item.revision));
      setSeen(!seen);
    } catch {
      toast('This browser could not save your reading progress.');
    }
  };
  const stop = () => {
    session.current?.close();
    session.current = null;
    setPlaying(false);
  };
  const listen = () => {
    if (session.current) return stop();
    const lines = [
      ...items.map((item) => item.project_name + '. ' + item.instruction),
      ...data.myTasks.overdue.map((task) => 'Overdue. ' + task.title),
      ...data.myTasks.today.map((task) => 'Due today. ' + task.title),
      ...(data.reviewPages ?? []).map((page) => 'Review. ' + page.title),
    ];
    const fail = () => {
      stop();
      toast('Listen could not start. Check your connection and audio.');
    };
    try {
      setPlaying(true);
      session.current = new ListenSession(lines, 1, { change: () => {}, end: stop, fail });
    } catch {
      fail();
    }
  };
  return (
    <section aria-label="Personal briefing" className="mb-7 rounded-xl border border-line bg-surface px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-ink">
          Your briefing
          {!!changes.length && <span className="ml-2 text-xs font-normal text-muted">{changes.length} new</span>}
        </h2>
        <div className="flex flex-wrap gap-1">
          {!!changes.length && (
            <Button size="sm" onClick={markRead}>
              Mark read
            </Button>
          )}
          <Button size="sm" onClick={listen} leftIcon={playing ? <Square size={14} /> : <Headphones size={14} />}>
            {playing ? 'Stop' : 'Listen to briefing'}
          </Button>
        </div>
      </div>
      <p className="mt-1 text-xs text-muted">
        Listen to {items.length} recent decisions, {urgent} tasks due today or overdue and {reviews} pages to review.
      </p>
      <ul className="mt-2 divide-y divide-line">
        {(changes.length ? changes : items.slice(0, 3)).map((item) => (
          <li key={item.id}>
            <a
              className="block rounded py-2 text-sm text-ink hover:bg-hover"
              href={'/db/' + encodeURIComponent(item.project_id) + '?decisions=1'}
            >
              <span className="block text-xs text-muted">
                {item.project_name} · {relativeTime(item.changed_at)}
              </span>
              <span className="line-clamp-2 break-words">{item.instruction}</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
