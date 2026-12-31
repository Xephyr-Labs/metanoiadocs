import { FileText, Folder, FolderOpen, Link2, Pin, Plus, Star, Trash2, Upload } from 'lucide-react';
import { createElement } from 'react';
import type { MenuItem } from '../components/ui/Menu';
import { cn } from '../lib/cn';
import { copyLink } from '../lib/clipboard';
import { pickImportFiles } from '../lib/docFiles';
import { folderUrl } from '../lib/route';
import { TAG_COLORS, swatch } from '../lib/tagColors';
import { useWorkspace } from '../store/workspace';
import { useMoveToSpace } from './useMoveToSpace';

const ColorDot = (color: string) =>
  function Dot({ className }: { size?: number | string; strokeWidth?: number | string; className?: string }) {
    return createElement('span', { className: cn('h-3 w-3 rounded-full', swatch(color).dot, className) });
  };

/** The actions a folder carries, in the sidebar and on a folder's page alike. */
export function useFolderMenu(id: string, onRename: () => void): MenuItem[] {
  const ws = useWorkspace();
  const folder = ws.folders[id];
  const moveSpace = useMoveToSpace('folder', id, folder?.spaceId);
  if (!folder) return [];
  return [
    { icon: Star, label: folder.favorite ? 'Remove from Favorites' : 'Add to Favorites', onSelect: () => ws.toggleFolderFavorite(id) },
    { icon: Pin, label: folder.pinned ? 'Unpin for everyone' : 'Pin for everyone', onSelect: () => ws.toggleFolderPin(id) },
    { icon: FolderOpen, label: 'Open', onSelect: () => ws.openFolder(id) },
    { icon: Plus, label: 'New page', onSelect: () => ws.createPage(id) },
    { icon: Folder, label: 'New subfolder', onSelect: () => ws.createFolder(id) },
    // A folder is workspace-wide, so this link opens for any member —
    // no per-folder grant to hand out first.
    { icon: Link2, label: 'Copy link', onSelect: () => { copyLink(folderUrl(id)); } },
    { icon: Upload, label: 'Import…', onSelect: () => { pickImportFiles().then((f) => { if (f.length) ws.importFiles(f, id); }); } },
    { icon: FileText, label: 'Rename', onSelect: onRename },
    ...(moveSpace ? [moveSpace] : []),
    // Nine swatches inline made this menu taller than the sidebar.
    // The trigger wears the folder's current colour, so the row still
    // says which one is set without being opened.
    {
      icon: ColorDot(folder.color),
      label: 'Color',
      separatorBefore: true,
      items: TAG_COLORS.map((c) => ({
        icon: ColorDot(c),
        label: c[0].toUpperCase() + c.slice(1),
        onSelect: () => ws.setFolderColor(id, c),
      })),
    },
    { icon: Trash2, label: 'Delete folder', danger: true, separatorBefore: true, onSelect: () => ws.deleteFolder(id) },
  ];
}
