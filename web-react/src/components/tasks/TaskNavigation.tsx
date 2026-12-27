import { ChevronRight, KanbanSquare, Plus } from 'lucide-react';
import { useState } from 'react';
import { useWorkspace } from '../../store/workspace';
import { tasksApi } from '../../lib/tasksApi';
import { ProjectIcon } from '../ui/ProjectIcon';
import { RowInput } from '../ui/RowInput';
import { TasksView } from './TasksView';

export function TaskNavigation() {
  const ws = useWorkspace();
  const projects = ws.view === 'projects';
  const [adding, setAdding] = useState(false);
  const create = async (name: string) => {
    const project = await tasksApi.createProject({ name, mode: 'tasks', spaceId: ws.currentSpaceId ?? undefined });
    await ws.refreshProjects();
    setAdding(false);
    ws.openProject(project.id);
  };
  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 gap-5 border-b border-line px-4 text-sm font-medium text-muted">
        <button aria-pressed={!projects} onClick={ws.openTasks} className="min-h-11 border-b-2 border-transparent aria-pressed:border-accent aria-pressed:text-accent-strong">Task views</button>
        <button aria-pressed={projects} onClick={ws.openProjects} className="min-h-11 border-b-2 border-transparent aria-pressed:border-accent aria-pressed:text-accent-strong">Projects</button>
      </div>
      <div className="min-h-0 flex-1">
        {!projects ? <TasksView /> : (
          <div data-view-scroll className="scrollarea h-full overflow-y-auto px-4 py-3">
            <div className="mx-auto max-w-3xl">
              <div className="flex items-center justify-between gap-2">
                <h1 className="text-sm font-semibold text-ink">All projects</h1>
                <button className="flex h-11 items-center gap-1 text-sm text-accent-strong" onClick={() => setAdding(true)}><Plus size={16} /> New project</button>
              </div>
              {adding && <RowInput label="New project name" onCommit={create} onCancel={() => setAdding(false)} />}
              {!ws.projects.length && !adding && (
                <p className="flex items-center gap-2 py-8 text-sm text-muted"><KanbanSquare size={18} /> Create a project to organize tasks.</p>
              )}
              {ws.projects.map(project => (
                <button key={project.id} onClick={() => ws.openProject(project.id)}
                  className="flex min-h-16 w-full items-center gap-3 border-b border-line py-2 text-left hover:bg-hover">
                  <ProjectIcon project={project} size={20} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-base font-medium text-ink">{project.name}</span>
                    <span className="block truncate text-xs text-muted">
                      {ws.spaces.find(s => s.id === project.space_id)?.name ?? 'Workspace'} · {project.mode === 'data' ? project.total + ' rows' : project.done + ' of ' + project.total + ' done'}
                    </span>
                  </span>
                  <ChevronRight size={17} className="text-faint" />
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
