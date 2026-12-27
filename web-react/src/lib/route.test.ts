import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dismissPhoneDialog, finishPhoneDismissal, readSection, showDoc, APP_PATHS, dbPath, parseRoute, taskLinkTarget } from './route';

const answers = (path: string) => APP_PATHS.some((re) => re.test(path));

/** APP_PATHS is what the service worker's navigation fallback covers. Too wide and
 *  the app shell is served in place of the other apps on this origin; too narrow
 *  and a deep link to a document reloads into nothing. */
describe('APP_PATHS', () => {
  it('covers the addresses the app itself answers', () => {
    expect(answers('/')).toBe(true);
    expect(answers('/d/abc-123')).toBe(true);
    expect(answers('/d/abc-123#block-7')).toBe(true);
    expect(answers('/f/folder-9')).toBe(true);
    expect(answers('/s/space-3')).toBe(true);
    expect(parseRoute('/s/space-3').spaceId).toBe('space-3');
    expect(answers('/db/project-4')).toBe(true);
    expect(answers('/db/project-4/view-2')).toBe(true);
  });

  it('leaves the rest of the origin to the network', () => {
    // Sibling apps Caddy routes elsewhere — the bug that prompted the allowlist.
    expect(answers('/bexpharma/bexpharma-kpi-report.html')).toBe(false);
    expect(answers('/taskgantt/')).toBe(false);
    expect(answers('/jira/')).toBe(false);
    // Server-side concerns.
    expect(answers('/api/docs')).toBe(false);
    expect(answers('/sync')).toBe(false);
    expect(answers('/share/token-1')).toBe(false);
    expect(answers('/health')).toBe(false);
  });
});

describe('the database address', () => {
  it('names the database, and the view when there is one', () => {
    expect(parseRoute('/db/p1').projectId).toBe('p1');
    expect(parseRoute('/db/p1').viewId).toBe(null);
    expect(parseRoute('/db/p1/v9').viewId).toBe('v9');
  });

  it('does not mistake a document for a database', () => {
    // /d/ and /db/ differ by one character, and both are two segments long.
    expect(parseRoute('/d/abc').projectId).toBe(null);
    expect(parseRoute('/db/abc').docId).toBe(null);
  });

  it('round-trips an id that needs escaping', () => {
    const path = dbPath('a/b', 'c d');
    expect(path).toBe('/db/a%2Fb/c%20d');
    expect(parseRoute(path).projectId).toBe('a/b');
    expect(parseRoute(path).viewId).toBe('c d');
  });

  it('names the task a notification link points at, only on a database', () => {
    expect(parseRoute('/db/p1', '', '?task=t-9').taskId).toBe('t-9');
    expect(parseRoute('/db/p1').taskId).toBe(null);
    expect(parseRoute('/d/abc', '', '?task=t-9').taskId).toBe(null);
    expect(APP_PATHS.some((re) => re.test('/db/p1?task=t-9'))).toBe(true);
  });

  it('still reads a block fragment on a document', () => {
    expect(parseRoute('/d/abc', '#block-7').blockId).toBe('block-7');
  });
});

describe('links copied in AFFiNE', () => {
  const affine = '/workspace/39226e31-533f-4ec2-813c-45f722cd31d4/74g-D-KA6Rw0ovnQvNAmr';

  it('open the page they name, at the block they name', () => {
    const r = parseRoute(affine, '', '?mode=page&blockIds=sYrowQxAX_');
    expect(r.docId).toBe('74g-D-KA6Rw0ovnQvNAmr');
    expect(r.blockId).toBe('sYrowQxAX_');
  });

  it('open the page when no block is named', () => {
    const r = parseRoute(affine, '', '?mode=page');
    expect(r.docId).toBe('74g-D-KA6Rw0ovnQvNAmr');
    expect(r.blockId).toBe(null);
  });

  it('are served the app shell', () => {
    expect(answers(affine)).toBe(true);
    expect(answers('/workspace')).toBe(false);
  });

  it('are not read as pages when they are AFFiNE\'s own screens', () => {
    for (const screen of ['all', 'collection/c1', 'tag/t1', 'trash', 'journals']) {
      expect(parseRoute(`/workspace/ws/${screen}`).docId).toBe(null);
    }
  });

  it('do not change what a query means on our own addresses', () => {
    expect(parseRoute('/d/abc', '', '?blockIds=x').blockId).toBe(null);
  });
});

describe('a malformed escape in an address', () => {
  it('is kept as typed instead of throwing', () => {
    const r = parseRoute('/d/abc%E0%A4%A', '#blk%zz');
    expect(r.docId).toBe('abc%E0%A4%A');
    expect(r.blockId).toBe('blk%zz');
  });
});

describe('review links', () => {
  it('reads ?sugg= on a document address: the inline suggestion to focus', () => {
    expect(parseRoute('/d/abc', '', '?sugg=x1')).toMatchObject({ docId: 'abc', suggId: 'x1' });
    expect(parseRoute('/d/abc').suggId).toBeNull();
    expect(parseRoute('/f/x', '', '?sugg=x1').suggId).toBeNull();
  });

  it('reads ?review= on a document address', () => {
    expect(parseRoute('/d/abc', '', '?review=s1')).toMatchObject({ docId: 'abc', reviewId: 's1' });
    expect(parseRoute('/d/abc').reviewId).toBeNull();
    expect(parseRoute('/f/x', '', '?review=s1').reviewId).toBeNull();
  });
});

describe('task links inside a page', () => {
  beforeEach(() => { vi.stubGlobal('location', new URL('https://docs.example.com/d/notes')); });
  afterEach(() => { vi.unstubAllGlobals(); });
  it('names the database and task for a relative or same-origin link', () => {
    expect(taskLinkTarget('/db/p1?task=t9')).toEqual({ projectId: 'p1', taskId: 't9' });
    expect(taskLinkTarget('https://docs.example.com/db/p1?task=t9')).toEqual({ projectId: 'p1', taskId: 't9' });
  });
  it('is null for a database without a task, another origin, or a page link', () => {
    expect(taskLinkTarget('/db/p1')).toBeNull();
    expect(taskLinkTarget('https://elsewhere.example/db/p1?task=t9')).toBeNull();
    expect(taskLinkTarget('/d/doc1')).toBeNull();
  });
});

describe('workspace history', () => {
  afterEach(() => {
    finishPhoneDismissal(false);
    vi.unstubAllGlobals();
  });

  it('only accepts known workspace sections at the root', () => {
    vi.stubGlobal('location', { pathname: '/', search: '?view=projects' });
    expect(readSection()).toBe('projects');
    location.search = '?view=unknown';
    expect(readSection()).toBeUndefined();
    location.pathname = '/d/abc';
    location.search = '?view=docs';
    expect(readSection()).toBeUndefined();
  });

  it('waits for the sheet to close before writing an immediate create result', () => {
    const pushState = vi.fn();
    vi.stubGlobal('history', { back: vi.fn(), pushState, state: {phoneDialog: true} });
    vi.stubGlobal('location', { pathname: '/' });
    vi.stubGlobal('document', { querySelector: () => null });
    dismissPhoneDialog();
    showDoc('new-doc');
    expect(pushState).not.toHaveBeenCalled();
    history.state.phoneDialog = false;
    finishPhoneDismissal(true);
    expect(pushState).toHaveBeenCalledWith({docId: 'new-doc', workspaceBack: true}, '', '/d/new-doc');
  });
});
