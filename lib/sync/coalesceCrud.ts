/**
 * Turn a batch of queued local changes into the uploads that actually need to
 * happen: one per changed row, in an order the server's foreign keys accept.
 *
 * WHY THIS IS SAFE. The upload handlers (lib/powersync/connector.ts) never
 * replay a queued change's values; they read the row as it is NOW and send
 * that. So the second through thousandth queued change to one note would each
 * upload exactly what the first did. The editor saves as you type, so a device
 * that was offline for weeks queues hundreds of changes per note -- the Galaxy
 * spent 45 minutes on ~1,000 of them on 2026-12-09, and PowerSync applies no
 * downloads until the queue is empty, so the device looked frozen throughout.
 *
 * WHY THE ORDER MATTERS NOW. One transaction at a time used to keep rows in the
 * order they were written. A batch spans many transactions, and coalescing
 * moves a row to one position, so dependencies have to be ordered explicitly:
 *
 *   1. folder upserts, shallowest first -- a child folder's parent_id must
 *      already exist on the server, even if the child was created first;
 *   2. note upserts -- a note's folder_id may point at a folder from step 1;
 *   3. settings upserts;
 *   4. deletes, notes before folders. The server already copes with any order
 *      here (folder delete sets notes' folder_id to null and cascades to child
 *      folders); notes first just avoids touching rows a cascade removed.
 *
 * Anything else (a table with no upload handler) keeps its queue position at
 * the end, so it still reaches uploadEntry's dev warning.
 *
 * Pure -- no PowerSync import -- so it runs under the Node test harness.
 */

/** The parts of a PowerSync CrudEntry this needs. */
export interface QueuedChange {
  table: string;
  op: string; // 'PUT' | 'PATCH' | 'DELETE'
  id: string;
}

const FOLDERS = 'folders';
const NOTES = 'notes';
const SETTINGS = 'user_settings';

/**
 * @param entries      the batch, oldest first
 * @param folderDepth  current depth of each folder row still present locally;
 *                     a folder missing from it is sorted as depth 0
 * @returns the LAST queued change of each row, ordered for upload
 */
export function coalesceCrud<T extends QueuedChange>(
  entries: T[],
  folderDepth: ReadonlyMap<string, number> = new Map()
): T[] {
  // Last change per row wins, remembering where the row FIRST appeared: queue
  // order within a group follows when a row first changed, which for creation
  // is the order the user made things.
  const latest = new Map<string, { entry: T; firstSeen: number }>();
  entries.forEach((entry, index) => {
    const key = `${entry.table}\u0000${entry.id}`;
    const seen = latest.get(key);
    latest.set(key, { entry, firstSeen: seen ? seen.firstSeen : index });
  });

  const rows = [...latest.values()].sort((a, b) => a.firstSeen - b.firstSeen);
  const isDelete = (e: T) => e.op === 'DELETE';
  const pick = (table: string, deletes: boolean) =>
    rows.filter((r) => r.entry.table === table && isDelete(r.entry) === deletes).map((r) => r.entry);

  const folderUpserts = rows
    .filter((r) => r.entry.table === FOLDERS && !isDelete(r.entry))
    .sort((a, b) => {
      const depthA = folderDepth.get(a.entry.id) ?? 0;
      const depthB = folderDepth.get(b.entry.id) ?? 0;
      return depthA - depthB || a.firstSeen - b.firstSeen;
    })
    .map((r) => r.entry);

  const known = new Set([FOLDERS, NOTES, SETTINGS]);
  const others = rows.filter((r) => !known.has(r.entry.table)).map((r) => r.entry);

  return [
    ...folderUpserts,
    ...pick(NOTES, false),
    ...pick(SETTINGS, false),
    ...pick(NOTES, true),
    ...pick(SETTINGS, true),
    ...pick(FOLDERS, true),
    ...others,
  ];
}
