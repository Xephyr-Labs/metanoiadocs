import { usePhoneBack } from './usePhoneBack';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { useWorkspace } from '../../store/workspace';
import { Sidebar } from '../sidebar/Sidebar';
import { useCurrentSpace } from '../spaces/SpaceSwitcher';
import { Modal, ModalBody } from '../ui/Modal';
import { PageHeader } from './PageHeader';
import { TabBar } from './TabBar';
import { useCreateItems } from './useCreateItems';

export function PhoneNavigation() {
  const ws = useWorkspace();
  const space = useCurrentSpace();
  const { newItems, fromTemplate } = useCreateItems();
  const [sheet, setSheet] = useState<'Create' | 'Templates'>('Create');
  const [open, setOpen] = useState(false);
  const [nested, setNested] = useState(false);
  usePhoneBack(open || ws.mobileDrawerOpen || ws.inboxOpen || ws.settingsOpen || ws.trashOpen || ws.captureOpen || ws.quickNote || ws.paletteOpen);
  const show = (name: typeof sheet) => {
    setNested(false);
    setSheet(name);
    setOpen(true);
  };
  const items = sheet === 'Templates' ? fromTemplate : newItems;
  return <>
    <TabBar onCreate={() => show('Create')} />
    <Modal open={ws.mobileDrawerOpen} onOpenChange={ws.setMobileDrawer} title="More" mobilePage bare focusPanel>
      <PageHeader title="More" onClose={() => ws.setMobileDrawer(false)} />
      <div className="min-h-0 flex-1">
        <Sidebar onTemplates={() => { ws.setMobileDrawer(false); show('Templates'); }} />
      </div>
    </Modal>
    <Modal open={open} onOpenChange={setOpen}
      onPageBack={nested ? () => show('Create') : undefined}
      title={sheet} focusPanel>
      <ModalBody key={sheet}>
        {sheet === 'Templates' && nested && (
          <button type="button" autoFocus className="flex h-11 items-center gap-1 px-2 text-accent-strong" onClick={() => show('Create')}>
            <ChevronLeft size={18} /> Back to Create
          </button>
        )}
        {space && <p className="truncate px-3 py-2 text-xs text-muted">Current space · {space.name}</p>}
        {items.map(({label, icon: Icon, items: children, onSelect}, index) => (
          <button type="button" key={index} className="flex min-h-12 w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-base text-ink active:bg-hover"
            onClick={() => {
              if (children) { setNested(true); setSheet('Templates'); return; }
              setOpen(false);
              onSelect?.();
            }}>
            {Icon && <Icon size={19} className="shrink-0 text-muted" />}
            <span className="min-w-0 flex-1 truncate">{label}</span>
            {children && <ChevronRight size={18} className="text-faint" />}
          </button>
        ))}
      </ModalBody>
    </Modal>
  </>;
}
