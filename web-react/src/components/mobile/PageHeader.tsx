import { ChevronLeft } from 'lucide-react';

type Props = {
  title: string;
  onClose: () => void;
  onBack?: () => void;
};

/** The first level goes back to the workspace. Inside a section, Back
 * returns to the list and Done leaves Settings directly. */
export function PageHeader({ title, onClose, onBack }: Props) {
  return (
    <header className="flex min-h-14 shrink-0 items-center border-b border-line bg-canvas px-2 text-ink">
      <button type="button" onClick={onBack ?? onClose}
        aria-label={onBack ? 'Back to settings' : 'Close ' + title.toLowerCase()}
        className="flex h-11 min-w-11 items-center justify-center rounded-xl text-accent-strong active:bg-hover">
        <ChevronLeft size={24} />
        {onBack && <span className="pr-2 text-base">Settings</span>}
      </button>
      {!onBack && <h1 className="flex-1 text-center text-lg font-semibold tracking-tight">{title}</h1>}
      {onBack
        ? <button type="button" aria-label="Close settings" onClick={onClose}
            className="ml-auto h-11 rounded-xl px-3 text-base font-medium text-accent-strong active:bg-hover">Done</button>
        : <span className="w-11" />}
    </header>
  );
}
