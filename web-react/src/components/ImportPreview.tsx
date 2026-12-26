import { TooltipProvider } from './ui/Tooltip';
import type { docsApi } from '../lib/docsApi';
import { Modal } from './ui/Modal';
import { Button } from './ui/Button';

export function ImportPreview({ data, decide }: {
  data: Awaited<ReturnType<typeof docsApi.previewNotion>>;
  decide: (accept: boolean) => void;
}) {
  const { summary, tables } = data;
  return <TooltipProvider><Modal open onOpenChange={open => { if (!open) decide(false); }} title="Review Notion import" width={480} focusPanel>
    <div className="scrollarea min-h-0 overflow-y-auto p-4 text-sm text-muted">
      <p>{summary.pages} pages · {tables.length} databases · {summary.attachments} attachments</p>
      {tables.map((table, i) => <div key={i} className="mt-3 break-words rounded-lg bg-surface p-3">
        <h3 className="font-medium text-ink">{table.name}</h3>
        <p>{table.rows} rows · {table.linked} linked pages</p>
        <p>Row titles from <strong>{table.titleColumn || 'unnamed column'}</strong></p>
        {table.columns.length > 0 && <p>Text columns · {table.columns.join(', ')}</p>}
      </div>)}
      {data.attachments.length > 0 && <details className="mt-3">
        <summary className="cursor-pointer">Review attachments</summary>
        <ul>{data.attachments.map(path => <li key={path} className="break-words">{path}</li>)}</ul>
      </details>}
      {summary.unresolvedLinks > 0 && <p className="mt-3">{summary.unresolvedLinks} links could not be resolved.</p>}
      <p className="mt-4 font-medium text-ink">Imported pages and databases will be shared with your team.</p>
      <p>Each import creates a new copy. Notion permissions and formulas do not carry over.</p>
    </div>
    <div className="flex shrink-0 justify-end gap-2 border-t border-line p-3">
      <Button variant="ghost" onClick={() => decide(false)}>Cancel</Button>
      <Button variant="primary" onClick={() => decide(true)}>Confirm import</Button>
    </div>
  </Modal></TooltipProvider>;
}
