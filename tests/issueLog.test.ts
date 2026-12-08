import { describe, it, expect } from './harness';
import {
  clearIssue,
  guard,
  issueMessage,
  logIssue,
  resetIssueLogForTests,
  setIssueDatabase,
  setIssueIdFactory,
  type IssueDatabase,
} from '../lib/errors/issueLog';

/** A stand-in for the sync_issues table: one row per key, as the SQL makes it. */
function fakeDb(opts: { failing?: boolean } = {}) {
  const rows = new Map<string, string>();
  const db: IssueDatabase & { rows: Map<string, string>; failing: boolean } = {
    rows,
    failing: opts.failing ?? false,
    async execute(sql: string, params: unknown[] = []) {
      if (db.failing) throw new Error('PowerSync is not initialised yet');
      if (sql.startsWith('delete from sync_issues where note_id')) rows.delete(params[0] as string);
      else if (sql.startsWith('insert')) rows.set(params[1] as string, params[2] as string);
      return undefined;
    },
  };
  return db;
}

const settle = () => new Promise((r) => setTimeout(r, 0));

describe('issueLog', () => {
  let n = 0;
  setIssueIdFactory(() => `id${++n}`);

  it('one row per key: a repeat replaces it, a clear removes it', async () => {
    resetIssueLogForTests();
    const db = fakeDb();
    setIssueDatabase(db);
    logIssue('app:sync', "Sync couldn't reach the server", new Error('offline'));
    logIssue('app:sync', "Sync couldn't reach the server", new Error('JWT has expired'));
    logIssue('app:pin', "Couldn't pin the note");
    await settle();
    expect([...db.rows.keys()].sort()).toEqual(['app:pin', 'app:sync']);
    expect(db.rows.get('app:sync')).toBe("Sync couldn't reach the server (JWT has expired)");
    clearIssue('app:sync');
    await settle();
    expect([...db.rows.keys()]).toEqual(['app:pin']);
  });

  it('never throws without a database, and writes what waited once one opens', async () => {
    resetIssueLogForTests();
    logIssue('app:vault-boot', 'Vault boot failed', new Error('locked'));
    logIssue('app:x', 'X failed');
    clearIssue('app:x');
    await settle();
    const db = fakeDb();
    setIssueDatabase(db);
    await settle();
    await settle();
    expect([...db.rows.entries()]).toEqual([['app:vault-boot', 'Vault boot failed (locked)']]);
  });

  it('a write that fails (database closed underneath) is kept for the next open', async () => {
    resetIssueLogForTests();
    const closed = fakeDb({ failing: true });
    setIssueDatabase(closed);
    logIssue('app:pin', "Couldn't pin the note");
    await settle();
    const db = fakeDb();
    setIssueDatabase(db);
    await settle();
    await settle();
    expect(db.rows.get('app:pin')).toBe("Couldn't pin the note");
  });

  it('guard: logs a rejection instead of letting it escape, and clears on success', async () => {
    resetIssueLogForTests();
    const db = fakeDb();
    setIssueDatabase(db);
    const failed = await guard('app:move', "Couldn't move the note", async () => {
      throw new Error('Network request failed');
    });
    await settle();
    expect(failed).toBe(undefined);
    expect(db.rows.get('app:move')).toBe("Couldn't move the note (Network request failed)");
    const ok = await guard('app:move', "Couldn't move the note", async () => 42);
    await settle();
    expect(ok).toBe(42);
    expect(db.rows.has('app:move')).toBe(false);
  });

  it('messages: the error\'s own words, one line, truncated; never a stack', () => {
    expect(issueMessage('Failed')).toBe('Failed');
    expect(issueMessage('Failed', 'plain string')).toBe('Failed (plain string)');
    expect(issueMessage('Failed', { message: 'from an object' })).toBe('Failed (from an object)');
    expect(issueMessage('Failed', new Error('two\n  lines'))).toBe('Failed (two lines)');
    const long = issueMessage('Failed', new Error('x'.repeat(500)));
    expect(long.length).toBe('Failed ('.length + 200 + 2);
    expect(issueMessage('Failed', new Error(''))).toBe('Failed');
  });
});

import { connectRetryDelayMs, STEADY_DELAY_MS } from '../lib/auth/connectRetry';
import { isTokenStale } from '../lib/auth/tokenFreshness';

describe('connect retry schedule', () => {
  it('5 s, 15 s, 60 s, then every 5 minutes', () => {
    expect([0, 1, 2, 3, 10, 100].map(connectRetryDelayMs)).toEqual([
      5_000, 15_000, 60_000, STEADY_DELAY_MS, STEADY_DELAY_MS, STEADY_DELAY_MS,
    ]);
  });
});

describe('isTokenStale -- refresh before handing the token to sync', () => {
  const now = 1_000_000_000_000;
  it('expired, or within a minute of it: stale', () => {
    expect(isTokenStale(now / 1000 - 10, now)).toBe(true);
    expect(isTokenStale(now / 1000 + 30, now)).toBe(true);
  });
  it('more than a minute left, or unknown: fresh', () => {
    expect(isTokenStale(now / 1000 + 3600, now)).toBe(false);
    expect(isTokenStale(undefined, now)).toBe(false);
  });
});

import { syncLogger } from '../lib/powersync/syncLogger';

describe('syncLogger -- PowerSync errors become one app:sync row', () => {
  it('an error is logged under app:sync, without the [PowerSync] prefix', async () => {
    resetIssueLogForTests();
    const db = fakeDb();
    setIssueDatabase(db);
    syncLogger.log({
      level: 50,
      message: '[PowerSync]: Sync error',
      error: new Error('HTTP unauthorized: JWT has expired'),
    });
    syncLogger.log({ level: 30, message: 'Validated and applied checkpoint' });
    await settle();
    expect([...db.rows.entries()]).toEqual([['app:sync', 'Sync problem: Sync error (HTTP unauthorized: JWT has expired)']]);
  });
});
