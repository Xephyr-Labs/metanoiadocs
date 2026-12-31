import { cn } from '../../lib/cn';

/**
 * The box that picks a row.
 *
 * A real checkbox, not a styled div: it is announced, it is reachable by Tab,
 * and Space works on it without a line of code. `onPick` carries the shift key
 * because a range is what a shift-click means everywhere else.
 *
 * Hidden until the row is hovered or something is already picked — a column of
 * empty boxes down the left of every table is a permanent invitation to a
 * gesture almost nobody is making.
 */
export function RowCheck({ checked, label, always, className, onPick }: {
  checked: boolean;
  label: string;
  always?: boolean;
  className?: string;
  onPick: (shift: boolean) => void;
}) {
  return (
    <input
      type="checkbox"
      checked={checked}
      aria-label={label}
      onChange={() => { /* onClick owns it: only the click knows about shift. */ }}
      onClick={(e) => { e.stopPropagation(); onPick(e.shiftKey); }}
      className={cn(
        'h-3.5 w-3.5 shrink-0 cursor-pointer accent-accent-strong transition-opacity',
        'focus-visible:opacity-100 group-hover:opacity-100',
        checked || always ? 'opacity-100' : 'opacity-0',
        className,
      )}
    />
  );
}
