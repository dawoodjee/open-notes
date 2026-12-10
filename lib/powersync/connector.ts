import {
  AbstractPowerSyncDatabase,
  CrudEntry,
  PowerSyncBackendConnector,
  PowerSyncCredentials,
  UpdateType,
} from '@powersync/common';
import { supabase } from '@/lib/supabase/client';
import { withTimeout } from '@/lib/auth/withTimeout';
import { isTokenStale } from '@/lib/auth/tokenFreshness';
import { getCurrentSession } from '@/lib/auth/currentUser';
import { planUpload, writeBackLocal } from '@/lib/sync/noteMerge';
import { coalesceCrud } from '@/lib/sync/coalesceCrud';
import { encryptField, tryDecryptField } from '@/lib/crypto/noteCrypto';
import { encryptBodyWrittenHere } from '@/lib/notes/writtenHere';
import { parseNoteContent } from '@/types/note';
import * as Crypto from 'expo-crypto';
import { logIssue, clearIssue, setIssueIdFactory, writeRow as writeIssueRow } from '@/lib/errors/issueLog';

setIssueIdFactory(() => Crypto.randomUUID());

const NOTES_TABLE = 'notes';
const FOLDERS_TABLE = 'folders';
const SETTINGS_TABLE = 'user_settings';

/**
 * Queued changes taken per upload pass. Large on purpose: coalescing makes the
 * cost one round trip per distinct row, not per entry, so the limit only bounds
 * memory. A longer queue simply takes another pass.
 */
const UPLOAD_BATCH_LIMIT = 1000;

/** Current depth of every folder in the batch, so parents upload before children. */
async function folderDepths(
  database: AbstractPowerSyncDatabase,
  entries: CrudEntry[]
): Promise<Map<string, number>> {
  const ids = [...new Set(entries.filter((e) => e.table === FOLDERS_TABLE).map((e) => e.id))];
  if (ids.length === 0) return new Map();
  const rows = await database.getAll<{ id: string; depth: number }>(
    `SELECT id, depth FROM folders WHERE id IN (${ids.map(() => '?').join(',')})`,
    ids
  );
  return new Map(rows.map((r) => [r.id, Number(r.depth) || 0]));
}

// Row shape notes actually has server-side -- see
// supabase/migrations/20260806122256_notes_and_profiles.sql. Used to narrow
// each op's opData before sending it, since a stale pre-Stage-5 queue entry
// can carry a dropped column (e.g. `version`) that would otherwise 400.
const NOTES_COLUMNS = [
  'user_id',
  'body',
  'title',
  'created_at',
  'updated_at',
  'is_trashed',
  'is_hidden_from_api',
  'folder_id',
  'trashed_at',
  'is_pinned',
] as const;

// Same idea for folders. `name` is an enc:v1 envelope and travels as opaque
// text -- Postgres neither knows nor needs to know that it is ciphertext.
//
// `depth` is deliberately ABSENT. The server computes it from parent_id in a
// trigger (see the Stage 10 migration), so sending a client-supplied value
// would either be ignored or, worse, be trusted. The local copy is still
// correct because createFolderInDB derives it the same way.
const FOLDERS_COLUMNS = [
  'user_id',
  'parent_id',
  'name',
  'kind',
  'sort_order',
  'include_in_notes',
  'group_by_date',
  'is_enabled',
  'created_at',
  'updated_at',
] as const;

function pickFoldersColumns(data: Record<string, any> | undefined) {
  const out: Record<string, any> = {};
  if (!data) return out;
  for (const col of FOLDERS_COLUMNS) {
    if (col in data) out[col] = data[col];
  }
  if ('include_in_notes' in out) out.include_in_notes = Boolean(out.include_in_notes);
  if ('group_by_date' in out) out.group_by_date = Boolean(out.group_by_date);
  if ('is_enabled' in out) out.is_enabled = Boolean(out.is_enabled);
  return out;
}

const SETTINGS_COLUMNS = ['user_id', 'key', 'value', 'updated_at'] as const;

function pickSettingsColumns(data: Record<string, any> | undefined) {
  const out: Record<string, any> = {};
  if (!data) return out;
  for (const col of SETTINGS_COLUMNS) {
    if (col in data) out[col] = data[col];
  }
  return out;
}

function pickNotesColumns(data: Record<string, any> | undefined) {
  const out: Record<string, any> = {};
  if (!data) return out;
  for (const col of NOTES_COLUMNS) {
    if (col in data) out[col] = data[col];
  }
  // SQLite has no boolean type, so these round-trip as 0/1 while Postgres
  // declares them boolean. PostgREST accepts both, but normalizing here keeps
  // the payload honest about what the columns actually are.
  if ('is_trashed' in out) out.is_trashed = Boolean(out.is_trashed);
  if ('is_hidden_from_api' in out) out.is_hidden_from_api = Boolean(out.is_hidden_from_api);
  if ('is_pinned' in out) out.is_pinned = Boolean(out.is_pinned);
  return out;
}

// A rejection Postgres/PostgREST will keep rejecting no matter how many times
// we retry. Distinguishing these from a transient network failure is what
// keeps one permanently-invalid historical op from blocking every op queued
// behind it forever.
//
// Dropping an op is a genuinely destructive act, not just "skip this sync":
// once uploadData completes the CRUD batch, PowerSync considers the
// local mutation handed off and clears it at the next checkpoint, expecting
// the authoritative row to arrive back down the sync stream. If the row was
// never accepted server-side, nothing comes back -- and the local copy is
// gone. So this list stays as short as it can possibly be.
//
// Notably absent: 42501 / "violates row-level security". That used to be
// here, and it silently destroyed every note created before the user_id
// stamping fix -- an unowned note fails the RLS check by construction, so
// each one was rejected, dropped, and erased within seconds of being written.
// With notes now owned from creation (createNoteInDB) and pre-sign-in notes
// claimed before connecting (claimUnownedNotes), an RLS rejection no longer
// has a legitimate cause: it means something is actually wrong. Retrying
// forever and surfacing it in sync_issues is the right response to that;
// deleting the user's note is not.
/**
 * The one rejection that is routine: a device created its own Skills folder
 * before it joined an account that already has one. The server keeps the
 * first (folders_one_skills_per_user) and this device receives it on the next
 * sync, so the duplicate is dropped without troubling the user.
 */
function isExpectedDuplicate(table: string, error: any): boolean {
  return table === FOLDERS_TABLE && String(error?.message ?? '').includes('folders_one_skills_per_user');
}

function isStructuralError(error: any): boolean {
  const code = error?.code;
  const message = String(error?.message ?? '');
  return (
    code === '23505' || // unique_violation -- retrying can't make it unique
    code === '42703' || // undefined_column -- stale pre-Stage-5 queue entries
    message.includes('duplicate key value')
  );
}

// One row per note, not one per attempt. A retried failure re-enters this
// function on every upload cycle, so an append-only log would grow without
// bound and read as dozens of separate problems when it's really one. Delete
// then insert rather than an upsert: PowerSync exposes its tables as SQLite
// views over internal storage, and views have no ON CONFLICT.
/**
 * The merge would have produced broken HTML, so this device's version of the
 * note replaced the other device's (lib/powersync/mergeBody.ts, 'overwrote').
 */
export const OVERWROTE_ISSUE =
  'This note was changed on two devices at once and the changes could not be combined, so this device\'s version was kept. Changes made on the other device at the same time were not.';

export async function recordSyncIssue(database: AbstractPowerSyncDatabase, noteId: string, message: string) {
  // The same write as every other issue (lib/errors/issueLog.ts), keyed by the
  // note: delete then insert, pruning anything older than 2 months.
  await writeIssueRow(database, noteId, message, new Date().toISOString());
}

async function clearSyncIssue(database: AbstractPowerSyncDatabase, noteId: string) {
  await database.execute(`delete from sync_issues where note_id = ?`, [noteId]);
}

// --- note_sync_base: the last body this device and the server agreed on ---
//
// Delete-then-insert rather than upsert, for the same reason as sync_issues:
// PowerSync tables are SQLite views over internal storage, and views have no
// ON CONFLICT. (See the project note on this -- it type-checks fine and then
// fails on device, which is a nasty way to find out.)

async function getSyncBase(
  database: AbstractPowerSyncDatabase,
  noteId: string
): Promise<string | null> {
  const row = await database.getOptional<{ body: string }>(
    'SELECT body FROM note_sync_base WHERE note_id = ?',
    [noteId]
  );
  return row?.body ?? null;
}

async function setSyncBase(
  database: AbstractPowerSyncDatabase,
  noteId: string,
  body: string
): Promise<void> {
  await database.writeTransaction(async (tx) => {
    await tx.execute('DELETE FROM note_sync_base WHERE note_id = ?', [noteId]);
    await tx.execute(
      'INSERT INTO note_sync_base (id, note_id, body, updated_at) VALUES (?, ?, ?, ?)',
      [Crypto.randomUUID(), noteId, body, new Date().toISOString()]
    );
  });
}

async function clearSyncBase(database: AbstractPowerSyncDatabase, noteId: string): Promise<void> {
  await database.execute('DELETE FROM note_sync_base WHERE note_id = ?', [noteId]);
}

/**
 * Route an op to the table it actually belongs to.
 *
 * THIS DISPATCH IS NEW IN STAGE 10 AND WAS LOAD-BEARING FROM THE FIRST FOLDER
 * ROW. Before it, uploadEntry opened `supabase.from('notes')` unconditionally
 * and ignored entry.table entirely -- correct only while `notes` was the sole
 * synced table. A folder op would have been sent to the notes table as a note,
 * where it would either 400 on unknown columns or, if PostgREST were feeling
 * generous, insert a garbage note row. Neither failure mentions folders.
 *
 * Anything not recognised is skipped rather than guessed at. A new synced
 * table added later gets a loud dev warning here instead of silently
 * uploading itself into `notes`.
 */
async function uploadEntry(database: AbstractPowerSyncDatabase, entry: CrudEntry) {
  switch (entry.table) {
    case NOTES_TABLE:
      return uploadNoteEntry(database, entry);
    case FOLDERS_TABLE:
      return uploadFolderEntry(database, entry);
    case SETTINGS_TABLE:
      return uploadSettingsEntry(database, entry);
    default:
      if (__DEV__) {
        console.warn(
          `[powersync] no upload handler for table "${entry.table}" -- op skipped.`
        );
      }
      return;
  }
}

/**
 * Folders upload plainly: no merge, no ancestor, no note_sync_base.
 *
 * That asymmetry with notes is deliberate rather than unfinished. The 3-way
 * merge exists because two devices can edit different paragraphs of the same
 * body and both edits must survive. A folder has no body -- its mutable fields
 * are a name, a flag, and a sort position, each of which is a single value
 * where the later write genuinely is the answer. Running diff-match-patch over
 * a folder name would let two devices produce a spliced third name that
 * neither user typed.
 *
 * Reads current local state rather than entry.opData, for exactly the reason
 * the notes path does: a folder created before sign-in is queued with no
 * user_id, and replaying that verbatim fails the RLS check forever while
 * blocking every op behind it.
 */
async function uploadFolderEntry(database: AbstractPowerSyncDatabase, entry: CrudEntry) {
  const table = supabase.from(FOLDERS_TABLE);

  switch (entry.op) {
    case UpdateType.PUT:
    case UpdateType.PATCH: {
      const row = await database.getOptional<Record<string, any>>(
        'SELECT * FROM folders WHERE id = ?',
        [entry.id]
      );
      // Deleted locally since this op was queued; the DELETE behind it is the
      // authoritative instruction. Skip rather than resurrect it server-side.
      if (!row) break;

      const { error } = await table.upsert({ id: entry.id, ...pickFoldersColumns(row) });
      if (error) throw error;
      break;
    }
    case UpdateType.DELETE: {
      const { error } = await table.delete().eq('id', entry.id);
      if (error) throw error;
      break;
    }
  }
}

/**
 * Settings upload like folders: last write wins, no merge.
 *
 * ── THIS HANDLER WAS MISSING, AND THE SYMPTOM WAS SILENCE ─────────────────
 *
 * Stage 13a added the `user_settings` table, the sync stream and the read/write
 * layer, and never added a case to `uploadEntry`. Every settings op therefore
 * hit the `default:` branch and was SKIPPED -- written locally, surfaced in the
 * UI, and never uploaded. Both devices looked internally consistent and simply
 * disagreed with each other forever.
 *
 * Found on Adam's simulators once the sync stream went live: notes synced
 * between phone and tablet, appearance did not, even after an explicit change
 * on one device. The `default:` branch does log a dev warning -- the guard did
 * its job -- but a warning in a Metro log is not a failure anybody sees.
 *
 * A merge would be wrong here for the same reason it is wrong for folders: a
 * setting is one value, and the later write genuinely is the answer. Splicing
 * two appearance choices would produce a third nobody picked.
 *
 * Current local state rather than `entry.opData`, for the reason spelled out
 * on the notes path: an op queued before sign-in carries no user_id and would
 * fail RLS forever while blocking everything behind it.
 */
async function uploadSettingsEntry(database: AbstractPowerSyncDatabase, entry: CrudEntry) {
  const table = supabase.from(SETTINGS_TABLE);

  switch (entry.op) {
    case UpdateType.PUT:
    case UpdateType.PATCH: {
      const row = await database.getOptional<Record<string, any>>(
        'SELECT * FROM user_settings WHERE id = ?',
        [entry.id]
      );
      if (!row) break;

      const { error } = await table.upsert({ id: entry.id, ...pickSettingsColumns(row) });
      if (error) throw error;
      break;
    }
    case UpdateType.DELETE: {
      const { error } = await table.delete().eq('id', entry.id);
      if (error) throw error;
      break;
    }
  }
}

/** Conflicting writes in a row before an upload gives up and lets PowerSync retry. */
const UPLOAD_CAS_ATTEMPTS = 4;

/**
 * Put an upload's merge into the local row -- without erasing what was typed
 * while the upload was on the network. Read and written in one transaction;
 * the decision is writeBackLocal's (lib/sync/noteMerge.ts). Before, the merge
 * went straight over the row and the row "went backwards" on device.
 */
async function writeBackLocalRow(
  database: AbstractPowerSyncDatabase,
  noteId: string,
  readAtStart: string,
  merged: string
): Promise<void> {
  const result: { partial: boolean; overwrote: boolean } = { partial: false, overwrote: false };
  await database.writeTransaction(async (tx) => {
    const row = await tx.getOptional<{ body: string }>('SELECT body FROM notes WHERE id = ?', [noteId]);
    if (!row) return;
    const now = tryDecryptField(row.body);
    if (!now.ok) return;
    const wb = writeBackLocal({ readAtStart, rowNow: now.text, merged });
    result.partial = wb.outcome === 'partial';
    result.overwrote = wb.outcome === 'overwrote';
    if (wb.body === null) return;
    await tx.execute('UPDATE notes SET body = ?, title = ? WHERE id = ?', [
      encryptBodyWrittenHere(wb.body),
      encryptField(parseNoteContent(wb.body).title),
      noteId,
    ]);
  });
  if (result.partial) {
    await recordSyncIssue(
      database,
      noteId,
      'Some typing done during a sync could not be merged with changes from another device.'
    );
  }
  if (result.overwrote) {
    await recordSyncIssue(database, noteId, OVERWROTE_ISSUE);
  }
}

async function uploadNoteEntry(database: AbstractPowerSyncDatabase, entry: CrudEntry) {
  const table = supabase.from(NOTES_TABLE);

  switch (entry.op) {
    case UpdateType.PUT:
    case UpdateType.PATCH: {
      // Uploads the row's CURRENT local state, deliberately not entry.opData
      // (the values as they were when this op was recorded).
      //
      // ps_crud is an operation log, replayed in order, and a queued op is a
      // snapshot of the past. That bites hard here: a note created before
      // sign-in is recorded with no user_id, and replaying that op verbatim
      // after signing in still sends no user_id -- so it fails the RLS insert
      // check forever, and because PowerSync replays transactions strictly in
      // order it blocks every op behind it, including the very claim that
      // would have fixed it. Observed exactly that: a PUT with no user_id
      // stuck at the head of the queue with the claiming PATCH sitting
      // unreachable behind it.
      //
      // Reading current state instead makes replay self-healing -- whatever
      // the row looks like now is what gets sent, so the claim is already
      // baked in by the time the stale op is retried. The tradeoff is losing
      // per-op granularity: if a row changed after an op was queued, the
      // newer state uploads. For notes that's the desired end state anyway,
      // and later ops in the queue would have converged on it regardless.
      const row = await database.getOptional<Record<string, any>>(
        'SELECT * FROM notes WHERE id = ?',
        [entry.id]
      );
      // Gone locally since this op was queued -- the DELETE queued behind
      // this one is the authoritative instruction, so skip rather than
      // resurrect the row server-side.
      if (!row) break;

      const payload: Record<string, any> = { id: entry.id, ...pickNotesColumns(row) };

      // Notes upload through a read -> merge -> CONDITIONAL write loop.
      //
      // The merge runs on PLAINTEXT, never ciphertext: diff-match-patch finds
      // one side's edits by diffing against a common ancestor, and ciphertext
      // has no such structure (a fresh nonce changes every byte). The whole
      // local database file is encrypted, which is what makes keeping the
      // ancestor in plaintext safe.
      //
      // The write is conditional on the server's updated_at still being the
      // one we read. Before, it was an unconditional upsert: two phones that
      // read the same server text both "merged cleanly" and the later write
      // erased the earlier one -- measured on two devices, and the
      // concurrentUploads case in tests/syncSim.test.ts. On a conflict
      // nothing is written; read again and merge again.
      // Decisions Log, 2026-12-04, merge ancestor fix.
      if (typeof payload.body !== 'string') {
        const { error } = await table.upsert(payload);
        if (error) throw error;
        break;
      }
      const localPlain = tryDecryptField(payload.body);
      if (!localPlain.ok) {
        // Retryable rather than dropped: a locked vault resolves itself, and
        // a foreign key is not a reason to destroy an edit.
        throw new Error(`Cannot upload note ${entry.id}: local content did not decrypt`);
      }

      let ancestorPlaintext: string | null = null;
      for (let attempt = 0; attempt < UPLOAD_CAS_ATTEMPTS && ancestorPlaintext === null; attempt++) {
        const { data: remote, error: readError } = await table
          .select('body, updated_at')
          .eq('id', entry.id)
          .maybeSingle();
        if (readError) throw readError;

        if (!remote) {
          // No server row yet. upsert(), never a bare update(): a note that was
          // blocked by RLS while unowned was never inserted server-side, so its
          // first successful write is a PATCH against a row Postgres has never
          // seen. Two devices cannot create the same note id, so there is
          // nothing to race here.
          const { error } = await table.upsert(payload);
          if (error) throw error;
          ancestorPlaintext = localPlain.text;
          break;
        }

        const remotePlain = tryDecryptField(remote.body ?? '');
        if (!remotePlain.ok) {
          throw new Error(`Cannot merge note ${entry.id}: remote content did not decrypt`);
        }

        const base = await getSyncBase(database, entry.id);
        const plan = planUpload({ ancestor: base, local: localPlain.text, server: remotePlain.text });

        const write: Record<string, any> = { ...payload };
        if (plan.body !== localPlain.text) {
          write.body = encryptBodyWrittenHere(plan.body);
          // title is derived from body; ship them consistent.
          write.title = encryptField(parseNoteContent(plan.body).title);
        }
        // Every write that changes the text must move the token, or a second
        // writer holding the same token could also pass the condition.
        if (plan.body !== remotePlain.text && write.updated_at === remote.updated_at) {
          write.updated_at = new Date().toISOString();
        }

        let conditional = table.update(write).eq('id', entry.id);
        conditional =
          remote.updated_at === null
            ? conditional.is('updated_at', null)
            : conditional.eq('updated_at', remote.updated_at);
        const { data: updated, error } = await conditional.select('id');
        if (error) throw error;
        if (!updated || updated.length === 0) continue; // someone wrote in between

        if (plan.outcome === 'partial') {
          // Not fatal -- most of the edit survived -- but the user has provably
          // lost some text, which must not live only in a dev log.
          await recordSyncIssue(
            database,
            entry.id,
            'Some offline edits to this note could not be merged with changes from another device.'
          );
        }
        if (plan.outcome === 'overwrote') {
          await recordSyncIssue(database, entry.id, OVERWROTE_ISSUE);
        }
        // What this device should now show: the merge, plus anything typed
        // while this upload was on the network (see writeBackLocal).
        await writeBackLocalRow(database, entry.id, localPlain.text, plan.body);
        ancestorPlaintext = plan.body;
      }

      if (ancestorPlaintext === null) {
        // Retryable: PowerSync retries the whole batch after its wait.
        throw new Error(`Note ${entry.id} kept changing on the server during upload; will retry`);
      }
      // Recorded only after the write is confirmed -- claiming agreement we
      // never reached would make the next merge diff against a version the
      // server never had.
      await setSyncBase(database, entry.id, ancestorPlaintext);
      break;
    }
    case UpdateType.DELETE: {
      const { error } = await table.delete().eq('id', entry.id);
      if (error) throw error;
      await clearSyncBase(database, entry.id);
      break;
    }
  }
}

export class SupabaseConnector implements PowerSyncBackendConnector {
  async fetchCredentials(): Promise<PowerSyncCredentials | null> {
    // Reads the session AuthContext already holds rather than calling
    // supabase.auth.getSession(), and that is load-bearing, not a shortcut.
    //
    // This method is reached (via connectPowerSync) from inside
    // onAuthStateChange's callback. supabase-js runs that callback while
    // holding its internal auth lock, and getSession() wants the same lock --
    // so calling it from in there deadlocks: the promise simply never
    // settles. No error, no network request, nothing in the GoTrue or Kong
    // logs to find. Supabase's own docs warn against calling further auth
    // methods inside that callback for exactly this reason.
    //
    // That deadlock is what the 8s timeouts elsewhere in this codebase were
    // really papering over. An earlier theory blamed expo-secure-store, since
    // swapping the storage adapter appeared to fix it -- it only changed the
    // timing enough to lose the race sometimes.
    //
    // The cached session is not staler than getSession() would be: every
    // TOKEN_REFRESHED event routes through becomeAuthenticatedLocally, which
    // updates it, so access_token here is always the current one.
    const session = getCurrentSession();
    if (!session) return null;

    // ...except when that token has expired (or is about to). supabase-js
    // only refreshes on a timer it stops while the app is in the background,
    // so a phone that wakes up hands PowerSync a dead token: 34 "JWT has
    // expired" sync errors in three days on the iPhone, each one a refused
    // connection and a retry. Refresh first. Safe from the deadlock above:
    // connect() runs from handleAuthEvent, which AuthContext already defers
    // out of the auth callback. On failure (offline) the old token goes out
    // and PowerSync's own retry loop tries again; the error lands in the
    // issue log via syncLogger, not on screen.
    let token = session.access_token;
    if (isTokenStale(session.expires_at, Date.now())) {
      try {
        const { data, error } = await withTimeout(supabase.auth.refreshSession(), 10_000, 'token refresh');
        if (error) throw error;
        if (data.session) token = data.session.access_token;
        clearIssue('app:token');
      } catch (err) {
        logIssue('app:token', "Couldn't renew the sign-in token for sync", err);
      }
    }

    return {
      endpoint: process.env.EXPO_PUBLIC_POWERSYNC_URL!,
      token,
    };
  }

  async uploadData(database: AbstractPowerSyncDatabase): Promise<void> {
    // Everything that can fail here reaches the Issues list, not just failures
    // on a note row. Before, a folder or settings op that kept failing, or the
    // final complete(), retried forever in silence -- and because PowerSync
    // applies downloads only once the upload queue is empty, the device
    // stopped receiving anything while Issues said all was well (the Galaxy,
    // 2026-12-09: the account's notes downloaded but never appeared).
    try {
      await this.uploadNextBatch(database);
      clearIssue('app:upload');
    } catch (error) {
      logIssue('app:upload', "Couldn't finish uploading this device's changes", error);
      throw error;
    }
  }

  /**
   * Upload a batch of queued changes -- one upload per changed row.
   *
   * Used to take one transaction per call, and the editor writes one
   * transaction per save, so a device back from weeks offline made one
   * read-and-write round trip per keystroke-save: ~1,000 of them on the
   * Galaxy, 45 minutes during which PowerSync applied no downloads. Every
   * handler below uploads the row's CURRENT state, so all but the last queued
   * change of a row are redundant; coalesceCrud (lib/sync/coalesceCrud.ts)
   * drops them and orders the rest so foreign keys hold. Decisions Log,
   * 2026-12-09.
   */
  private async uploadNextBatch(database: AbstractPowerSyncDatabase): Promise<void> {
    const batch = await database.getCrudBatch(UPLOAD_BATCH_LIMIT);
    if (!batch) return;

    for (const entry of coalesceCrud(batch.crud, await folderDepths(database, batch.crud))) {
      // sync_issues is keyed by note_id and is surfaced in Settings > Advanced
      // as a problem with a NOTE. Recording a folder failure there would show
      // the user a note that doesn't exist, so other tables get an app-level
      // key of their own instead (app:upload-<table>).
      const tracksIssues = entry.table === NOTES_TABLE;
      const appKey = `app:upload-${entry.table}`;
      try {
        await uploadEntry(database, entry);
        if (tracksIssues) await clearSyncIssue(database, entry.id);
        else clearIssue(appKey);
      } catch (error: any) {
        if (isStructuralError(error)) {
          // Not retryable -- retrying forever would block every op queued
          // after this one. Log it durably and move on to the next entry.
          if (__DEV__) {
            console.warn(
              `[powersync] dropping op for ${entry.table} ${entry.id}:`,
              error?.message ?? error
            );
          }
          if (tracksIssues) {
            await recordSyncIssue(database, entry.id, error?.message ?? 'Sync failed');
          } else if (!isExpectedDuplicate(entry.table, error)) {
            logIssue(appKey, `A ${entry.table} change was rejected and skipped`, error);
          }
          continue;
        }
        // Retryable -- rethrow so PowerSync retries the whole batch
        // after its configured wait period. The local row is preserved
        // either way, since the batch never completes.
        //
        // Recorded anyway, because "retryable" doesn't mean "harmless": an
        // RLS rejection or a server that's been unreachable for days will
        // retry forever and never resolve itself, and the user deserves to
        // find that in Settings > Advanced rather than wonder why a note
        // isn't on their other device.
        if (tracksIssues) {
          await recordSyncIssue(database, entry.id, error?.message ?? 'Sync failed');
        } else {
          logIssue(appKey, `Couldn't upload a ${entry.table} change`, error);
        }
        throw error;
      }
    }

    await batch.complete();
  }
}

export const connector = new SupabaseConnector();
