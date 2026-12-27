import { CheckSquare, FileText, Home, Inbox, Ellipsis, Plus } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';
import { useWorkspace } from '../../store/workspace';

function Tab({ icon, label, active, badge, onClick }: {
  icon: ReactNode;
  label: string;
  active?: boolean;
  badge?: number;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'relative flex min-h-[56px] flex-1 flex-col items-center justify-center gap-0.5 whitespace-nowrap text-[11px] font-medium leading-none',
        'transition-[color,transform] duration-120 ease-out active:scale-95',
        'focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent',
        active ? 'text-accent-strong' : 'text-muted',
      )}
    >
      <span className={cn('relative rounded-lg px-3 py-1 transition-colors duration-150', active && 'bg-accent-soft')}>
        {icon}
        {!!badge && (
          // Same pill as the drawer's Inbox row: accent-strong keeps white lettering legible.
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent-fill px-1 text-3xs font-semibold text-white">
            {badge > 99 ? '99+' : badge}
          </span>
        )}
      </span>
      {label}
    </button>
  );
}

export function TabBar({ onCreate }: { onCreate: () => void }) {
  const ws = useWorkspace();
  return (
    <nav
      aria-label="Main"
      className="mn-tabbar flex shrink-0 bg-canvas pb-[env(safe-area-inset-bottom)] shadow-[inset_0_1px_0_var(--line)]"
    >
      <Tab icon={<Home size={22} />} label="Home" active={ws.view === 'home'} onClick={ws.openHome} />
      <Tab icon={<FileText size={22} />} label="Docs" active={ws.view === 'docs' || ws.view === 'doc' || ws.view === 'folder' || ws.view === 'drive'} onClick={ws.openAllDocs} />
      <Tab icon={<CheckSquare size={22} />} label="Tasks" active={ws.view === 'tasks' || ws.view === 'project' || ws.view === 'projects'} onClick={ws.openTasks} />
      <button type="button" onClick={onCreate} className="flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium leading-none text-accent-strong">
        <span className="rounded-xl bg-accent-fill px-3 py-1 text-white active:scale-95"><Plus size={22} /></span>
        Create
      </button>
      <Tab icon={<Inbox size={22} />} label="Inbox" badge={ws.unreadCount} active={ws.inboxOpen} onClick={() => ws.setInboxOpen(true)} />
      <Tab icon={<Ellipsis size={22} />} label="More" active={ws.mobileDrawerOpen || ['calendar', 'workflows', 'space', 'notes', 'knowledge'].includes(ws.view)} onClick={() => ws.setMobileDrawer(true)} />
    </nav>
  );
}
