import { AnimatePresence, motion, MotionConfig } from 'framer-motion';
import { PageSkeleton } from './components/ui/Skeleton';
import { lazy, Suspense, useEffect, useRef } from 'react';
import { isNativeApp, minimizeApp, onBackButton, startPush, syncStatusBar } from './lib/nativeApp';
import { PhoneNavigation } from './components/mobile/PhoneNavigation';

import { CommandPalette } from './components/palette/CommandPalette';
import { AllDocsView } from './components/docs/AllDocsView';
import { EditorArea } from './components/editor/EditorArea';
import { FolderView } from './components/folder/FolderView';
import { SpaceView } from './components/spaces/SpaceView';
import { HistoryView } from './components/history/HistoryView';
import { Home } from './components/home/Home';
import { WorkflowsPage } from './components/workflows/WorkflowsPage';
import { RightPanel } from './components/panel/RightPanel';
import { SettingsDialog } from './components/settings/SettingsDialog';
import { ShareDialog } from './components/share/ShareDialog';
import { ShortcutsDialog } from './components/shortcuts/ShortcutsDialog';
import { ImportSourceDialog } from './components/home/ImportSourceDialog';
import { QuickCapture } from './components/capture/QuickCapture';
import { TrashDialog } from './components/trash/TrashDialog';
import { useDesktopNotifications } from './hooks/useDesktopNotifications';
import { InboxDialog } from './components/inbox/InboxDialog';
import { TagView } from './components/tags/TagView';
import { Sidebar } from './components/sidebar/Sidebar';
import { TopBar } from './components/topbar/TopBar';
import { TooltipProvider } from './components/ui/Tooltip';
import { onOpenProjectRequest } from './lib/navSignal';
import { useGlobalHotkeys } from './hooks/useGlobalHotkeys';
import { useMediaQuery } from './hooks/useMediaQuery';
import { usePrefetchEditor } from './editor/LazyEditor';
import { useWorkspace } from './store/workspace';
import { takeCalendarReturn } from './lib/calendar';
import { toast } from './lib/toast';

const Notes = lazy(() => import('./components/personal/Notes'));
const Knowledge = lazy(() => import('./components/personal/Knowledge'));
const SplitView = lazy(() => import('./components/personal/SplitView'));

const ProjectView = lazy(() => import('./components/project/ProjectView').then(m => ({ default: m.ProjectView })));

const CalendarPage = lazy(() => import('./components/calendar/CalendarPage').then(m => ({ default: m.CalendarPage })));

const TaskNavigation = lazy(() => import('./components/tasks/TaskNavigation').then(m => ({ default: m.TaskNavigation })));

const DriveView = lazy(() => import('./components/drive/DriveView').then(m => ({ default: m.DriveView })));

export default function App() {
  useDesktopNotifications();
  useGlobalHotkeys();
  // Pull the editor chunk down while the shell is idle: the first page open
  // should be a mount, not a download.
  usePrefetchEditor();
  const ws = useWorkspace();
  const isMobile = useMediaQuery('(max-width: 767px)');

  // Collapse the sidebar into a drawer on small screens automatically.
  useEffect(() => {
    if (isMobile) ws.setSidebarCollapsed(true);
  }, [isMobile]); // eslint-disable-line react-hooks/exhaustive-deps

  // Back from Google's consent screen: say how it went, once.
  useEffect(() => {
    const m = takeCalendarReturn();
    if (m) toast(m);
  }, []);

  // A database embedded in a page renders in its own React root, outside this
  // tree — "Open database" there has no other way to reach the store. See
  // lib/navSignal.
  const { openProject } = ws;
  useEffect(() => onOpenProjectRequest(openProject), [openProject]);

  // The Android app (lib/nativeApp): push, the back button, the status bar.
  // All no-ops in a browser.
  const wsRef = useRef(ws);
  wsRef.current = ws;
  useEffect(() => {
    if (!isNativeApp()) return;
    // A notification's path goes through the same route handling as Back/Forward.
    const open = (path: string) => {
      history.pushState({}, '', path);
      dispatchEvent(new PopStateEvent('popstate'));
    };
    const stops = [startPush(open), onBackButton((canGoBack) => {
      const w = wsRef.current;
      if (w.mobileDrawerOpen) return w.setMobileDrawer(false);
      // Sheets and dialogs close on Escape, like on a keyboard.
      if (document.querySelector('[role="dialog"]')) {
        (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        return;
      }
      if (w.rightPanel) return w.setRightPanel(null);
      if (canGoBack) return history.back();
      minimizeApp();
    })];
    return () => { stops.forEach((p) => p.then((stop) => stop())); };
  }, []);
  useEffect(() => syncStatusBar(ws.theme === 'dark'), [ws.theme]);

  const showInlineSidebar = !isMobile && !ws.sidebarCollapsed;

  return (
    // Framer animations ignore the CSS reduced-motion rule; this makes them honor it.
    <MotionConfig reducedMotion="user">
    <TooltipProvider delayDuration={700} skipDelayDuration={300}>
      <div className="flex h-dvh w-full overflow-hidden bg-canvas text-ink">
        {/* The sidebar is some thirty Tab stops; a keyboard has to get past
            them to reach the page on every load. */}
        <a
          href="#main"
          onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus(); }}
          className="sr-only z-[60] rounded-md bg-canvas text-sm font-medium text-ink shadow-pop ring-2 ring-accent focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:px-3 focus:py-2"
        >
          Skip to content
        </a>
        {/* inline sidebar (desktop) */}
        <AnimatePresence initial={false}>
          {showInlineSidebar && (
            <motion.div
              initial={{ width: 0, opacity: 0 }}
              animate={{ width: ws.sidebarWidth, opacity: 1 }}
              exit={{ width: 0, opacity: 0 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="h-full shrink-0 overflow-hidden"
            >
              <Sidebar />
            </motion.div>
          )}
        </AnimatePresence>

        {/* main column */}
        <div className="flex min-w-0 flex-1 flex-col">
          <TopBar />
          <main id="main" tabIndex={-1} className="flex min-h-0 flex-1 outline-none">
            <div className="min-w-0 flex-1">
              <Suspense fallback={<PageSkeleton />}>
              {ws.view === 'home' ? <Home />
                : ws.view === 'notes' ? <Notes />
                : ws.view === 'knowledge' ? <Knowledge key={ws.currentSpaceId} />
                : ws.view === 'workflows' ? <WorkflowsPage />
                : ws.view === 'docs' ? <AllDocsView />
                : ws.view === 'drive' ? <DriveView />
                : ws.view === 'tasks' || ws.view === 'projects' ? <TaskNavigation />
                : ws.view === 'calendar' ? <CalendarPage />
                : ws.view === 'project' ? <ProjectView />
                : ws.view === 'folder' ? <FolderView />
                : ws.view === 'space' ? <SpaceView />
                : <EditorArea />}
              </Suspense>
            </div>
            {!isMobile && ws.splitId && ws.view === 'doc' && ws.splitId === ws.currentId &&
              <Suspense fallback={null}><SplitView key={ws.splitId} id={ws.splitId} /></Suspense>}
          </main>
          {isMobile && <PhoneNavigation />}
        </div>

        {/* The panel's tabs are about the open document; only AI chat is not.
            On Home, Tasks and a board a comments box has no subject, so the
            column stays away and comes back with the next document. */}
        {(ws.view === 'doc' || ws.rightPanel === 'ai') && <RightPanel />}

      </div>

      {/* Full-screen, so it sits outside the app shell rather than in it. */}
      <HistoryView />
      <CommandPalette />
      <ShareDialog />
      <SettingsDialog />
      <TrashDialog />
      <InboxDialog />
      <ShortcutsDialog open={ws.shortcutsOpen} onOpenChange={ws.setShortcutsOpen} />
      <ImportSourceDialog />
      <QuickCapture />
      <Suspense fallback={null}>
        {ws.quickNote && ws.view !== 'notes' && <Notes quick />}
      </Suspense>
      <TagView />
    </TooltipProvider>
    </MotionConfig>
  );
}
