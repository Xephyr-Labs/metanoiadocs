import { useState } from 'react';
import { TooltipProvider } from './ui/Tooltip';
import type { docsApi } from '../lib/docsApi';
import { Modal } from './ui/Modal';
import { Button } from './ui/Button';

function FileList({ label, items }: { label: string; items: string[] }) {
  if (!items.length) return null;
  return <details className="mt-3">
    <summary className="cursor-pointer text-ink">{label} ({items.length})</summary>
    <ul className="mt-1 pl-4">{items.map((value, i) => <li key={i} className="break-words">{value}</li>)}</ul>
  </details>;
}

export function ImportPreview({ data, decide }: {
  data: Awaited<ReturnType<typeof docsApi.previewNotion>>;
  decide: (accept: boolean) => void;
}) {
  const [confirmed, setConfirmed] = useState(false);
  const { summary, tables, duplicate, undoId } = data;
  return <TooltipProvider><Modal open onOpenChange={open => { if (!open) decide(false); }}
    title={duplicate ? 'Already shared' : 'Private Notion preview'} width={500} focusPanel>
    <div className="scrollarea min-h-0 overflow-y-auto p-4 text-sm text-muted">
      <p className="font-medium text-ink">{duplicate
        ? 'This export was already shared. No new copy was created.'
        : 'Only you can see this preview. Cancel to discard it.'}</p>
      {!duplicate && <p className="mt-3 break-words">New folder · {data.root}</p>}
      <p className="mt-1">{summary.pages} pages · {tables.length} databases · {summary.attachments} attachments</p>
      <FileList label="Pages" items={data.pages} />
      <FileList label="Attachments" items={data.attachments} />
      {tables.map((table, i) => <div key={i} className="mt-3 break-words rounded-lg bg-surface p-3">
        <h3 className="font-medium text-ink">{table.name}</h3>
        <p>{table.rows} rows · {table.linked} linked pages</p>
        <p>Row titles from <strong>{table.titleColumn || 'unnamed column'}</strong></p>
        {table.columns.length > 0 && <p>Text columns · {table.columns.join(', ')}</p>}
      </div>)}
      {!duplicate && <>
        <h3 className="mt-4 font-medium text-ink">What changes</h3>
        <p>Notion permissions, comments, views, formulas and relations won’t transfer. Database fields become text.</p>
        <FileList label="Skipped files" items={data.unused} />
        <FileList label="Filtered views replaced by all rows" items={data.replacedViews} />
        {summary.unresolvedLinks > 0 && <>
          <p className="mt-3">{summary.unresolvedLinks} links will stay as written.</p>
          <FileList label="Unresolved destinations, up to 20" items={summary.unresolved} />
        </>}
        <p className="mt-3">To undo an unchanged import, select this zip again. Files already shared stay available to your team.</p>
      </>}
      {undoId && <p className="mt-4">Undo moves these pages to Trash and archives the projects. If pages or rows have changed, undo stops. Shared attachments stay available.</p>}
      {duplicate && !undoId && <p className="mt-4">Only the person who shared this export can undo it.</p>}
      {!duplicate && <label className="mt-4 flex cursor-pointer items-start gap-2 font-medium text-ink">
        <input type="checkbox" className="mt-1" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />
        Share all listed pages, projects and attachments with everyone in this workspace.
      </label>}
    </div>
    <div className="flex shrink-0 justify-end gap-2 border-t border-line p-3">
      <Button variant="ghost" onClick={() => decide(false)}>{duplicate ? 'Close' : 'Cancel'}</Button>
      {!duplicate && <Button variant="primary" disabled={!confirmed} onClick={() => decide(true)}>Share with team</Button>}
      {undoId && <Button variant="primary" onClick={() => decide(true)}>Undo import</Button>}
    </div>
  </Modal></TooltipProvider>;
}
