import { dismissPhoneDialog, finishPhoneDismissal, saveListPosition } from '../../lib/route';
import { useLayoutEffect, useReducer, useRef } from 'react';

// Reserve a single same-address entry for the phone's navigation dialogs.
// Browser Back then uses the same Escape path as Android. If Escape only
// closed a nested menu or section, reserve the entry again for the next Back.
export function usePhoneBack(open: boolean) {
  const entry = useRef<string | null>(null);
  const closing = useRef(false);
  const [, sync] = useReducer(n => n + 1, 0);

  useLayoutEffect(() => {
    const pop = (event: PopStateEvent) => {
      const returned = entry.current === location.href && !history.state?.phoneDialog;
      if (closing.current) finishPhoneDismissal(returned);
      if (history.state?.phoneDialog) {
        // A Forward to a dismissed dialog must not mark the underlying
        // list as an open dialog on the next navigation.
        history.replaceState({ ...history.state, phoneDialog: false }, '');
        return;
      }
      if (!returned) {
        entry.current = null;
        closing.current = false;
        return;
      }
      entry.current = null;
      event.stopImmediatePropagation();
      if (!closing.current) {
        (document.activeElement ?? document.body).dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
        );
      }
      closing.current = false;
      sync();
    };
    window.addEventListener('popstate', pop, true);
    return () => {
      window.removeEventListener('popstate', pop, true);
      if (closing.current) finishPhoneDismissal(false);
    };
  }, []);

  useLayoutEffect(() => {
    if (closing.current) return;
    if (open) {
      if (!history.state?.phoneDialog) {
        saveListPosition();
        history.pushState({ ...history.state, phoneDialog: true }, '', location.href);
      }
      entry.current = location.href;
    } else if (!entry.current && history.state?.phoneDialog) {
      history.replaceState({ ...history.state, phoneDialog: false }, '');
    } else if (entry.current) {
      if (history.state?.phoneDialog) {
        closing.current = true;
        dismissPhoneDialog();
      } else {
        // A destination selected in More replaced the dialog entry.
        entry.current = null;
      }
    }
  });
}
