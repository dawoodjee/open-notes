import type { LogRecord, PowerSyncLogger } from '@powersync/common';
import { logIssue } from '@/lib/errors/issueLog';

/**
 * PowerSync's own logging, routed. Its default logger prints errors with
 * console.error -- "Sync error: JWT has expired", "Could not POST streaming
 * ... Network request failed" -- which in development paint LogBox and in a
 * release build go nowhere a person can see. Errors become one `app:sync` row
 * in the issue log (cleared when the connection comes back: watchSyncStatus in
 * db.ts); everything quieter stays in the development console.
 */
const ERROR = 50; // LogLevels.error
const WARN = 40;
const INFO = 30; // the default logger's floor: below it is per-message protocol chatter

export const syncLogger: PowerSyncLogger = {
  log(record: LogRecord) {
    if (record.level >= ERROR) {
      logIssue('app:sync', `Sync problem: ${record.message.replace(/^\[PowerSync\]:?\s*/, '')}`, record.error);
      return;
    }
    if (typeof __DEV__ === 'undefined' || !__DEV__) return;
    if (record.level >= WARN) console.warn('[PowerSync]', record.message, record.error ?? '');
    else if (record.level >= INFO) console.log('[PowerSync]', record.message);
  },
};
