import { Folder, FolderInput, X } from 'lucide-react';
import { useEffect } from 'react';
import { useFileDocs } from '../../hooks/useFileDocs';
import { useWorkspace } from '../../store/workspace';
import type { TaskSelection } from '../project/useTaskSelection';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import { Menu } from '../ui/Menu';

/** What the picked pages can do without a drag: the keyboard's way to file them. */
export function SelectionBar({ sel }: { sel: TaskSelection }) {
  const ws = useWorkspace();
  const fileDocs = useFileDocs();
  const { count, clear } = sel;
  useEffect(() => {
    if (!count) return;
    // An open menu or dialog takes its own Escape and marks it handled.
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) clear(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [count, clear]);
  if (!count) return null;
  return (
    <div role="toolbar" aria-label="Selected pages" className="sticky bottom-4 z-10 mx-auto mt-4 flex w-fit items-center gap-2 rounded-lg border border-line bg-canvas py-1.5 pl-3 pr-1.5 shadow-pop">
      <span className="text-sm text-ink" aria-live="polite">{count} selected</span>
      {Object.keys(ws.folders).length > 0 && (
        <Menu
          side="top"
          items={Object.values(ws.folders)
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((f) => ({
              icon: Folder,
              label: f.name,
              onSelect: () => { void fileDocs(sel.ids, f.id).then((ok) => { if (ok) clear(); }); },
            }))}
          trigger={<Button size="sm" leftIcon={<FolderInput size={14} />}>Move to</Button>}
        />
      )}
      <IconButton icon={<X size={14} />} label="Clear selection" onClick={clear} />
    </div>
  );
}
