/**
 * The upload side of note syncing, as pure decisions -- shared by the real
 * connector (lib/powersync/connector.ts) and the two-device simulation
 * (tests/syncSim.test.ts), so what the simulation proves is what ships.
 *
 * Background: plan doc, "Investigation: duplicated and lost words between two
 * devices". A three-way merge replays "my changes" (ancestor -> mine) onto
 * "theirs". It is only correct when the ancestor really is what "mine" was
 * built from, and when nobody else writes between reading "theirs" and
 * writing the result -- both of which the original upload got wrong.
 */
import { mergeBody, type MergeResult } from '../powersync/mergeBody';

/**
 * What to send to the server for one note.
 *
 * `server` is null when the row does not exist server-side yet: nothing to
 * merge against, so the local text goes up as-is. The returned body is also
 * the new ancestor once the write is confirmed -- it is what both sides then
 * agree on.
 */
export function planUpload(input: {
  ancestor: string | null;
  local: string;
  server: string | null;
}): { body: string; outcome: MergeResult['outcome'] } {
  const { ancestor, local, server } = input;
  if (server === null) return { body: local, outcome: 'clean' };
  return mergeBody(ancestor, local, server);
}

/**
 * What the LOCAL row should become after an upload wrote `merged` to the
 * server. Null means "leave the row alone".
 *
 * The upload read the local row (`readAtStart`) before its network round
 * trip; the person may have kept typing since (`rowNow`). The original code
 * wrote `merged` straight over the row, erasing that typing -- the row "went
 * backwards" in the two-device run. Instead, when the row moved, the typing
 * done during the upload (readAtStart -> rowNow) is replayed onto `merged`.
 * That typing is already queued as its own upload, which will carry it to the
 * server against the new ancestor (`merged`).
 */
export function writeBackLocal(input: {
  readAtStart: string;
  rowNow: string;
  merged: string;
}): { body: string | null; outcome: MergeResult['outcome'] } {
  const { readAtStart, rowNow, merged } = input;
  if (rowNow === merged) return { body: null, outcome: 'clean' };
  if (rowNow === readAtStart) {
    return { body: merged === readAtStart ? null : merged, outcome: 'clean' };
  }
  const result = mergeBody(readAtStart, rowNow, merged);
  return { body: result.body === rowNow ? null : result.body, outcome: result.outcome };
}
