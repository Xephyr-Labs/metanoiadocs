import * as Popover from '@radix-ui/react-popover';
import { Check, Palette } from 'lucide-react';
import { useState } from 'react';
import { toast } from '../../lib/toast';
import './notes.css';

export const papers = ['butter', 'mint', 'peach', 'sky', 'rose', 'lilac'] as const;
const colors = [...papers, 'plain'];

// Older notes have no saved shade. Keep each one stable through sorting and filtering.
export function paperFor(id: string, color?: string) {
  if (color && colors.includes(color)) return color;
  const seed = Array.from(id).reduce((sum, c) => sum + c.charCodeAt(0), 0);
  return papers[seed % papers.length];
}

export function NoteColor({ color, title, disabled, onChange }: {
  color: string;
  title?: string;
  disabled?: boolean;
  onChange: (value: string) => Promise<void> | void;
}) {
  const [busy, setBusy] = useState(false);
  const label = title ? 'Color for ' + title : 'New note color';
  return <Popover.Root>
    <Popover.Trigger aria-label={label} title={label} disabled={disabled || busy}
      className={'mn-hit inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted hover:bg-black/5 hover:text-ink dark:hover:bg-white/10 ' +
        (title ? 'absolute bottom-0 right-1 md:bottom-1.5 md:right-2' : '')}>
      <Palette size={title ? 16 : 18} />
    </Popover.Trigger>
    <Popover.Portal>
      <Popover.Content aria-label="Note color" sideOffset={5} collisionPadding={10}
        className="z-[80] flex rounded-xl border border-line bg-canvas p-1.5 text-ink shadow-pop">
        {colors.map(value => <Popover.Close key={value} title={value === 'plain' ? 'Plain' : value[0].toUpperCase() + value.slice(1)}
          aria-label={value} aria-pressed={value === color}
          className="flex h-11 w-10 items-center justify-center rounded-md hover:bg-hover md:h-9 md:w-9"
          onClick={async () => {
            if (color === value) return;
            setBusy(true);
            try { await onChange(value); }
            catch { toast('Could not change the note color. Try again.'); }
            finally { setBusy(false); }
          }}>
          <span data-paper={value} className="note-swatch flex h-7 w-7 items-center justify-center rounded-full">
            {color === value && <Check size={16} />}
          </span>
        </Popover.Close>)}
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>;
}
