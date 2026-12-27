import * as Dialog from '@radix-ui/react-dialog';
import { AnimatePresence, motion, useDragControls } from 'framer-motion';
import { X } from 'lucide-react';
import type { KeyboardEventHandler, ReactNode } from 'react';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { cn } from '../../lib/cn';
import { IconButton } from './IconButton';

/** One entry/exit for every dialog in the app — top surfaces drop in, centered
 * surfaces rise. Overlay always cross-fades. Keep these numbers here, not at
 * the call sites, or the dialogs drift apart again. */
const OVERLAY = { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } };
const EASE = [0.16, 1, 0.3, 1] as const;
const panelMotion = (placement: 'center' | 'top') => {
  const hidden = { opacity: 0, scale: 0.98, y: placement === 'top' ? -8 : 8 };
  return { initial: hidden, animate: { opacity: 1, scale: 1, y: 0 }, exit: hidden };
};
/** Phone sheets come up from the bottom edge and go back down it. */
const SHEET_MOTION = { initial: { y: '100%' }, animate: { y: 0 }, exit: { y: '100%' } };

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Accessible name. Rendered as a bordered header unless `bare`. */
  title: ReactNode;
  /** Drop the header chrome — the title becomes screen-reader-only (⌘K, Settings). */
  bare?: boolean;
  /** `top` anchors below the viewport top (search-like); `center` centers. */
  placement?: 'center' | 'top';
  /** Panel width in px, capped at 92vw. Overridden by a `w-*` class in `className`. */
  width?: number;
  /** Rise from the bottom edge on phones (task detail). */
  sheet?: boolean;
  /** A primary mobile destination with its own navigation header. */
  mobilePage?: boolean;
  onPageBack?: () => void;
  /** Extra classes on the panel — max-height, flex direction, responsive shape. */
  className?: string;
  onKeyDown?: KeyboardEventHandler<HTMLDivElement>;
  /** Focus the panel itself on open rather than its first control. For a list
   *  dialog whose first control is the close button, Radix's default lands
   *  focus there — and the focus tooltip ("Close", 0ms) opens over the content. */
  focusPanel?: boolean;
  children: ReactNode;
}

export function Modal({
  open,
  onOpenChange,
  title,
  bare,
  placement = 'center',
  width = 460,
  sheet,
  mobilePage,
  onPageBack,
  className,
  onKeyDown,
  children,
  focusPanel,
}: Props) {
  const phone = useMediaQuery('(max-width: 767px)');
  const page = phone && mobilePage;
  const asSheet = sheet || phone;
  const drag = useDragControls();
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open && (
          <Dialog.Portal forceMount>
            <Dialog.Overlay asChild>
              <motion.div
                {...OVERLAY}
                transition={{ duration: 0.12 }}
                className="fixed inset-0 z-50 bg-overlay backdrop-blur-[2px]"
              />
            </Dialog.Overlay>
            <Dialog.Content
              asChild
              aria-describedby={undefined}
              onKeyDown={onKeyDown}
              onEscapeKeyDown={phone && onPageBack ? e => { e.preventDefault(); onPageBack(); } : undefined}
              onOpenAutoFocus={(e) => {
                const root = e.currentTarget as HTMLElement | null;
                const initial = root?.querySelector<HTMLElement>('[data-initial-focus]');
                if (initial) {
                  e.preventDefault();
                  initial.focus();
                  return;
                }
                // Radix focuses the first control. When that is the header's
                // Close button its focus tooltip opens too, and the first Escape
                // only closed the tooltip: every dialog took two to dismiss.
                const first = root?.querySelector<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
                if (!focusPanel && !first?.hasAttribute('data-modal-close')) return;
                e.preventDefault();
                root?.querySelector<HTMLElement>('[data-modal-panel]')?.focus({ preventScroll: true });
              }}
            >
              <div
                onClick={(e) => e.target === e.currentTarget && onOpenChange(false)}
                className={cn(
                  'fixed inset-0 z-50 flex justify-center',
                  // Padding first — tailwind-merge lets the later pt-[12vh] win.
                  asSheet ? 'items-end p-0 md:items-center md:p-4' : 'items-center p-4',
                  placement === 'top' && !phone && 'items-start pt-[12vh]',
                )}
              >
                <motion.div
                  {...(page ? { initial: { x: '10%', opacity: 0 }, animate: { x: 0, opacity: 1 }, exit: { x: '10%', opacity: 0 } } : phone ? SHEET_MOTION : panelMotion(placement))}
                  transition={{ duration: phone ? 0.18 : 0.16, ease: EASE }}
                  // Pulled down by its handle only: dragging the whole panel
                  // would swallow the scroll of the list inside it.
                  drag={phone && !page ? 'y' : false}
                  dragControls={drag}
                  dragListener={false}
                  dragConstraints={{ top: 0, bottom: 0 }}
                  dragElastic={{ top: 0, bottom: 0.6 }}
                  onDragEnd={(_, info) => { if (info.offset.y > 80 || info.velocity.y > 500) onOpenChange(false); }}
                  data-modal-panel
                  tabIndex={-1}
                  style={{ maxWidth: phone ? undefined : `min(92vw, ${width}px)` }}
                  className={cn(
                    'pointer-events-auto flex w-full flex-col overflow-hidden border border-line bg-canvas shadow-modal outline-none',
                    asSheet ? 'max-h-[88dvh] rounded-t-2xl pb-[env(safe-area-inset-bottom)] md:rounded-xl md:pb-0' : 'rounded-xl',
                    className,
                    // After the call site's classes: a desktop width or height
                    // must not turn the phone sheet back into a floating card.
                    phone && 'w-full max-w-none rounded-b-none border-x-0 border-b-0',
                    page && 'h-dvh max-h-none rounded-none border-0 pt-[env(safe-area-inset-top)] shadow-none',
                  )}
                >
                  {phone && !page && (
                    <div
                      onPointerDown={(e) => drag.start(e)}
                      className="flex h-6 shrink-0 cursor-grab touch-none items-center justify-center"
                      aria-hidden
                    >
                      <span className="h-1 w-9 rounded-full bg-line-strong" />
                    </div>
                  )}
                  {bare ? (
                    <Dialog.Title className="sr-only">{title}</Dialog.Title>
                  ) : (
                    <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line px-4 py-3">
                      <Dialog.Title className="flex min-w-0 items-center gap-2 text-md font-semibold text-ink">
                        {title}
                      </Dialog.Title>
                      <IconButton
                        icon={<X size={16} />}
                        label="Close"
                        data-modal-close
                        onClick={() => onOpenChange(false)}
                      />
                    </div>
                  )}
                  {children}
                </motion.div>
              </div>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
}

/** Scrolling list body — the shape four of the five dialogs share. */
export function ModalBody({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={cn('scrollarea min-h-0 flex-1 overflow-y-auto p-2', className)}>{children}</div>
  );
}
