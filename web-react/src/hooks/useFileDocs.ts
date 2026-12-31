import { withoutNested } from '../lib/selection';
import { spaceOf } from '../lib/spaceTree';
import type { PageId } from '../lib/types';
import { useWorkspace } from '../store/workspace';
import { confirmSpaceMove } from './useMoveToSpace';

/** Files pages into a folder, asking once if any of them change space.
 *  Resolves false when the answer was no. */
export function useFileDocs() {
  const ws = useWorkspace();
  return async (dragged: PageId[], folderId: string): Promise<boolean> => {
    const ids = withoutNested(dragged, (id) => ws.pages[id]?.parentId)
      .filter((id) => ws.pages[id]?.folderId !== folderId || ws.pages[id]?.parentId);
    const to = spaceOf(ws.folders[folderId]?.spaceId, ws.spaces);
    const target = ws.spaces.find((s) => s.id === to);
    const crossing = ids.filter((id) => spaceOf(ws.pages[id]?.spaceId, ws.spaces) !== to);
    if (target && crossing.length && !(await confirmSpaceMove('doc', crossing, target))) return false;
    if (ids.length) await ws.movePage(ids, folderId);
    return true;
  };
}
