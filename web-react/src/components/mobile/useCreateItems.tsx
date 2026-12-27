import { StickyNote, FileText, Shapes, LayoutTemplate, Upload, CheckSquare } from 'lucide-react';
import { useWorkspace } from '../../store/workspace';
import { spaceOf } from '../../lib/spaceTree';
import type { MenuItem } from '../ui/Menu';
import { pickImportFiles } from '../../lib/docFiles';
import { templates } from '../../data/templates';

/** A template's emoji, in the slot a menu row keeps for its icon. */
const emojiIcon = (icon: string) => () => <span aria-hidden className="flex w-3.5 shrink-0 justify-center leading-none">{icon}</span>;

export function useCreateItems() {
  const ws = useWorkspace();
  // A template shows in its own space, or in every space when marked so. A
  // page made from one lands in the space you are in (the store's default).
  const docTemplates = ws.docTemplates.filter((t) => t.templateEverywhere || !ws.spaces.length || spaceOf(t.spaceId, ws.spaces) === ws.currentSpaceId);

  // The team's own templates first: a page somebody here wrote and marked
  // beats a starter nobody chose.
  const fromTemplate: MenuItem[] = [
    ...docTemplates.map((t) => ({ icon: emojiIcon(t.icon), label: t.title || 'Untitled', onSelect: () => { void ws.createFromPage(t.id); } })),
    ...templates.map((t, i) => ({
      icon: emojiIcon(t.icon),
      label: t.name,
      separatorBefore: i === 0 && docTemplates.length > 0,
      onSelect: () => { void ws.createFromTemplate(t); },
    })),
  ];
  const newItems: MenuItem[] = [
    { icon: FileText, label: 'Page', onSelect: () => { void ws.createPage(null); } },
    ...(ws.projects.some(p => p.mode !== 'data')
      ? [{ icon: CheckSquare, label: 'Task', onSelect: () => ws.setCaptureOpen(true) }] : []),
    { icon: StickyNote, label: 'Quick note', onSelect: () => {
      if (ws.view === 'notes') document.querySelector<HTMLTextAreaElement>('[aria-label="Quick note"]')?.focus();
      else ws.setQuickNote(true);
    } },
    { icon: Shapes, label: 'Design', onSelect: () => { void ws.createDesign(); } },
    { icon: LayoutTemplate, label: 'From a template', items: fromTemplate },
    {
      icon: Upload,
      label: 'Import…',
      separatorBefore: true,
      // No folder: an import from here lands beside the other unfiled
      // documents, and the per-folder menu is where you say otherwise.
      onSelect: () => { pickImportFiles().then((f) => { if (f.length) ws.importFiles(f, null); }); },
    },
  ];

  return { newItems, fromTemplate };
}
