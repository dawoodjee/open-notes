/**
 * The app's issue log: where every caught failure goes instead of a red
 * screen, a LogBox toast or a console.error nobody sees on a phone.
 *
 * It writes to the existing local-only `sync_issues` table that Settings >
 * Advanced shows ("Issues"). That table was already shaped for this: one row
 * per KEY, replaced when the same thing fails again, removed when it stops
 * failing. Notes use their note id as the key (recordSyncIssue in
 * connector.ts); everything else uses a stable `app:` key per kind of
 * failure -- `app:sync`, `app:pin`, `app:uncaught`. So a failure that repeats
 * every five seconds is one row, and the log shows what is wrong NOW rather
 * than a history (Decisions Log, 2026-12-08).
 *
 * Never throws, and never stores note content: the row is a fixed sentence
 * written at the call site plus the error's own message, truncated.
 *
 * The database is handed in (setIssueDatabase) rather than imported, because
 * lib/powersync/db.ts and connector.ts both log here and a direct import would
 * be a require cycle. Until it is open -- at boot, or while web is locked --
 * entries wait in memory and are written once it is.
 */

export interface IssueDatabase {
  execute(sql: string, params?: unknown[]): Promise<unknown>;
}

const MAX_DETAIL = 200;
const MAX_PENDING = 20;
const MAX_AGE_MS = 60 * 24 * 60 * 60 * 1000; // 2 months, as connector.ts

let database: IssueDatabase | null = null;
/** Writes waiting for a database, by key (latest wins). */
const pending = new Map<string, { message: string | null; at: string }>();

let newId: () => string = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/** Tests only: a deterministic id. */
export function setIssueIdFactory(factory: () => string): void {
  newId = factory;
}

export function setIssueDatabase(db: IssueDatabase | null): void {
  database = db;
  if (db) void flushPending();
}

/** The sentence and the error's own words, without note content or stacks. */
export function issueMessage(sentence: string, err?: unknown): string {
  if (err === undefined || err === null) return sentence;
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : typeof (err as { message?: unknown }).message === 'string'
          ? String((err as { message: string }).message)
          : safeString(err);
  const detail = raw.replace(/\s+/g, ' ').trim();
  if (!detail) return sentence;
  const cut = detail.length > MAX_DETAIL ? `${detail.slice(0, MAX_DETAIL)}…` : detail;
  return `${sentence} (${cut})`;
}

function safeString(value: unknown): string {
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

/** Record (or replace) the row for `key`. Never throws. */
export function logIssue(key: string, sentence: string, err?: unknown): void {
  const message = issueMessage(sentence, err);
  if (typeof __DEV__ !== 'undefined' && __DEV__) console.warn(`[issue] ${key}: ${message}`);
  void write(key, message);
}

/** The thing behind `key` works again: drop its row. Never throws. */
export function clearIssue(key: string): void {
  void write(key, null);
}

/**
 * Run `fn`, logging any failure under `key`; a success clears it. For event
 * handlers and fire-and-forget calls, so a rejection never escapes:
 * `onPress={() => guard('app:pin', "Couldn't pin the note", () => pin(id))}`.
 */
export async function guard<T>(key: string, sentence: string, fn: () => Promise<T> | T): Promise<T | undefined> {
  try {
    const result = await fn();
    clearIssue(key);
    return result;
  } catch (err) {
    logIssue(key, sentence, err);
    return undefined;
  }
}

async function write(key: string, message: string | null): Promise<void> {
  const at = new Date().toISOString();
  const db = database;
  if (!db) {
    hold(key, message, at);
    return;
  }
  try {
    await writeRow(db, key, message, at);
  } catch {
    // The database may have closed between the check and the write (web
    // lock). Keep it for the next open rather than lose it.
    hold(key, message, at);
  }
}

function hold(key: string, message: string | null, at: string) {
  pending.delete(key);
  pending.set(key, { message, at });
  while (pending.size > MAX_PENDING) pending.delete(pending.keys().next().value as string);
}

async function flushPending(): Promise<void> {
  const db = database;
  if (!db || pending.size === 0) return;
  const entries = [...pending.entries()];
  pending.clear();
  for (const [key, { message, at }] of entries) {
    try {
      await writeRow(db, key, message, at);
    } catch {
      hold(key, message, at);
    }
  }
}

/**
 * Delete then insert: PowerSync tables are SQLite views, which have no
 * ON CONFLICT (the same reason as recordSyncIssue). Old rows are pruned in the
 * same write, so the table never needs a cleanup job.
 */
export async function writeRow(db: IssueDatabase, key: string, message: string | null, at: string): Promise<void> {
  await db.execute('delete from sync_issues where note_id = ?', [key]);
  if (message === null) return;
  await db.execute('insert into sync_issues (id, note_id, message, occurred_at) values (?, ?, ?, ?)', [
    newId(),
    key,
    message,
    at,
  ]);
  const cutoff = new Date(Date.now() - MAX_AGE_MS).toISOString();
  await db.execute('delete from sync_issues where occurred_at < ?', [cutoff]);
}

/** Tests only. */
export function resetIssueLogForTests(): void {
  database = null;
  pending.clear();
}
