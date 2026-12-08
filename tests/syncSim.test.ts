/**
 * A two-device simulation of note syncing (plan: "Sync merge fix, simulation
 * first"). Two phones and a server; every step -- type, save, upload start,
 * upload finish, download, the editor applying a held edit -- is a function
 * call, so thousands of orderings run in seconds and any failure replays
 * exactly from its seed.
 *
 * The rule checked after every run:
 *   every word typed on either phone ends up on both phones and the server,
 *   exactly once.
 *
 * Modelled on PowerSync's real behaviour, confirmed on device: a download is
 * applied only when the upload queue is empty ("Could not apply checkpoint due
 * to local data"). A local write -- including the connector's write-back --
 * queues an upload. The upload op leaves the queue only when its upload
 * completes.
 *
 * Two policies:
 *   BEFORE -- a transcription of the logic on main (background ancestor
 *             refresh, plain saves, unconditional server write, write-back
 *             of the merge over the row). It must FAIL: that is the proof the
 *             simulation can see the bugs measured on the phones.
 *   AFTER  -- the real shipped functions (lib/sync/noteMerge.ts,
 *             lib/notes/editorWrite.ts) plus the bookkeeping NotesLayout and
 *             updateNoteInDB do. It must pass every seed.
 */
import { describe, it, expect } from './harness';
import { mergeBody } from '../lib/powersync/mergeBody';
import { planUpload, writeBackLocal } from '../lib/sync/noteMerge';
import { resolveEditorWrite, type KnownVersion } from '../lib/notes/editorWrite';
import { isOwnEcho, sameWords } from '../lib/notes/editGate';

// ---------------------------------------------------------------- the world

const START =
  '<html>\n<p>A:</p>\n<p>filler one</p>\n<p>filler two</p>\n<p>filler three</p>\n<p>filler four</p>\n<p>B:</p>\n</html>';

/** Each phone types at the end of its own line, the case a merge must handle. */
function typeInto(text: string, line: 'A' | 'B', token: string): string {
  const at = text.indexOf(`<p>${line}:`);
  if (at < 0) return text + token; // line destroyed: the rule will catch it
  const end = text.indexOf('</p>', at);
  return text.slice(0, end) + ' ' + token + text.slice(end);
}

interface Server {
  body: string;
  version: number;
  /** Which write produced `body` -- the encryption nonce in the app. */
  rev: string;
}

/** A fresh write identity: every encryption draws a new nonce. */
let revCounter = 0;
function newRev(d: Device): string {
  const rev = `${d.name}w${++revCounter}`;
  d.written.add(rev);
  return rev;
}
const START_REV = 'S0';

interface Device {
  name: 'A' | 'B';
  editor: string;
  /** Everything the editor produced or showed -- RichEditor's echo ledger. */
  echo: Set<string>;
  /** The rev of `row`. */
  rowRev: string;
  /** Revs this device wrote (lib/notes/writtenHere.ts). */
  written: Set<string>;
  /** Revs this editor showed (RichEditor's seenRevsRef). */
  seenRevs: Set<string>;
  /** How an echo is recognised: by text alone (until 2026-12-08), or text
   *  AND a write this device made or already showed (isOwnEcho). */
  echoRule: 'text' | 'write';
  pendingRemoteRev: string | null;
  /** NotesLayout's knownVersionRef (AFTER only). */
  known: KnownVersion | undefined;
  /** NotesLayout's debounced write, with the known version snapshotted at typing time. */
  pending: { html: string; known: KnownVersion | undefined } | null;
  row: string;
  /** ps_crud entries for this note. */
  queue: number;
  ancestor: string | null;
  /** RichEditor's held remote version: a SNAPSHOT of the row when it changed. */
  pendingRemote: string | null;
  /** The person typed recently: RichEditor holds remote versions back. */
  typing: boolean;
  /** A version was applied; the editor has not yet reported its rendition. */
  adoptPending: string | null;
  upload: { local: string; localRev: string; server: Server | null } | null;
  typed: string[];
  /** A word being typed one character at a time (character-level runs). */
  word: { token: string; i: number } | null;
  /** RichEditor's rendition window: open from applyRemote until a noticed
   *  key press or ~600 ms. Holds the raw version that was handed over. */
  window: string | null;
  /** The REMOVED refreshSyncBaseIfSettled read the row outside its write
   *  transaction; what it read, waiting to be written as the ancestor. */
  refreshSnap: string | null;
  /**
   * How RichEditor's applyRemote reaches the native editor:
   *   sync    -- instantly (the model before 2026-12-05);
   *   async   -- the JS decides, the native setValue lands later and replaces
   *              the text unconditionally (shipped until 2026-12-05);
   *   checked -- setValueIfText: on landing, replace only if the editor still
   *              holds the text JS expected; otherwise hold the edit again.
   */
  applyMode: 'sync' | 'async' | 'checked';
  /** A setValue sent but not yet landed (async / checked). */
  inFlight: { version: string; rev: string; expected: string } | null;
}

interface Policy {
  name: string;
  save(d: Device, p: { html: string; known: KnownVersion | undefined }): void;
  uploadFinish(d: Device, server: Server): void;
  adopt(d: Device, version: string): void;
  /** Report the shown version the moment it is applied (the fix), rather
   *  than when the editor's rendition arrives -- which is lost if the person
   *  types first. */
  syncAdopt: boolean;
  /** The background ancestor refresh (BEFORE only). */
  refresh?(d: Device): void;
}

function device(name: 'A' | 'B'): Device {
  return {
    name,
    editor: START,
    echo: new Set([START]),
    rowRev: START_REV,
    written: new Set(),
    seenRevs: new Set([START_REV]),
    echoRule: 'write',
    pendingRemoteRev: null,
    known: { raw: START, base: START },
    pending: null,
    row: START,
    queue: 0,
    ancestor: START,
    pendingRemote: null,
    typing: false,
    adoptPending: null,
    upload: null,
    typed: [],
    word: null,
    window: null,
    refreshSnap: null,
    applyMode: 'sync',
    inFlight: null,
  };
}

/**
 * A write to the local row. Queued for upload when it is a local write. Then
 * what RichEditor does when its note's body changes: ignore it if it is a
 * version this editor produced or showed (the echo ledger); otherwise apply
 * it -- or, if the person is typing, hold a SNAPSHOT of it for later.
 */
function setRow(d: Device, text: string, queued: boolean, policy: Policy, rev?: string) {
  if (text === d.row) return;
  d.row = text;
  d.rowRev = queued ? newRev(d) : rev!;
  if (queued) d.queue++;
  if (isEcho(d, d.row, d.rowRev)) return;
  if (d.typing) hold(d, d.row, d.rowRev);
  else apply(d, d.row, d.rowRev, policy);
}

function hold(d: Device, version: string, rev: string) {
  d.pendingRemote = version;
  d.pendingRemoteRev = rev;
}

/** RichEditor's echo check: is this row the editor's own save coming back? */
function isEcho(d: Device, text: string, rev: string): boolean {
  if (d.echoRule === 'text') return d.echo.has(text);
  return isOwnEcho({ text, rev }, d.echo, d.seenRevs, (r) => d.written.has(r));
}

/** The editor now shows `version`, with RichEditor's bookkeeping for it. */
function land(d: Device, version: string, rev: string, policy: Policy) {
  d.editor = version;
  d.echo.add(version);
  d.seenRevs.add(rev);
  d.window = version;
  if (policy.syncAdopt) policy.adopt(d, version);
  else d.adoptPending = version;
}

/** RichEditor.applyRemote: the editor is told to show `version`. */
function apply(d: Device, version: string, rev: string, policy: Policy) {
  d.pendingRemote = null;
  if (d.applyMode === 'sync') {
    land(d, version, rev, policy);
    return;
  }
  if (d.inFlight) {
    hold(d, version, rev); // one replace at a time; this one waits
    return;
  }
  d.inFlight = { version, rev, expected: d.editor };
  if (d.applyMode === 'async') {
    // The shipped order: bookkeeping at the decision, text replaced later.
    d.echo.add(version);
    d.seenRevs.add(rev);
    d.window = version;
    if (policy.syncAdopt) policy.adopt(d, version);
    else d.adoptPending = version;
  }
}

/** The native side runs the setValue sent earlier. */
function nativeLand(d: Device, policy: Policy) {
  const f = d.inFlight;
  if (!f) return;
  d.inFlight = null;
  if (d.applyMode === 'async') {
    d.editor = f.version; // unconditional: typing since the decision is gone
    return;
  }
  if (d.editor === f.expected) land(d, f.version, f.rev, policy);
  else hold(d, d.row, d.rowRev); // refused: hold the latest row, retry at the next pause
}

// --------------------------------------------------------------- the steps

function type(d: Device, token: string) {
  d.typed.push(token);
  // A keystroke before the rendition arrived: that emission counts as an
  // edit, and the adoption it would have reported never happens.
  d.adoptPending = null;
  d.window = null;
  d.typing = true;
  d.editor = typeInto(d.editor, d.name, `[${token}]`);
  d.echo.add(d.editor);
  d.pending = { html: d.editor, known: d.known };
}

function flush(d: Device, policy: Policy) {
  if (!d.pending) return;
  const p = d.pending;
  d.pending = null;
  policy.save(d, p);
}

function uploadStart(d: Device, server: Server) {
  d.upload = { local: d.row, localRev: d.rowRev, server: { ...server } };
}

function download(d: Device, server: Server, policy: Policy) {
  setRow(d, server.body, false, policy, server.rev);
}

/** Typing paused long enough (saves have flushed): apply what was held. */
function idle(d: Device, policy: Policy) {
  if (d.pending || d.inFlight) return;
  d.typing = false;
  if (d.pendingRemote === null) return;
  if (d.applyMode !== 'checked') {
    apply(d, d.pendingRemote, d.pendingRemoteRev!, policy);
    return;
  }
  // Shipped since 2026-12-05: apply the note as it is NOW, not the copy held
  // when the edit arrived -- that copy predates this phone's own later saves,
  // and applying it reverted them until the next apply. The row already
  // merges both (resolveEditorWrite). A row this editor produced is not news.
  d.pendingRemote = null;
  if (!isEcho(d, d.row, d.rowRev)) apply(d, d.row, d.rowRev, policy);
}

/** The editor's rendition of an applied version arrives and is adopted. */
function rendition(d: Device, policy: Policy) {
  if (d.adoptPending === null) return;
  policy.adopt(d, d.adoptPending);
  d.adoptPending = null;
}

// ---------------------------------------------------------------- policies

const BEFORE: Policy = {
  name: 'before',
  save(d, p) {
    setRow(d, p.html, true, BEFORE);
  },
  uploadFinish(d, server) {
    const up = d.upload!;
    const merged = up.server === null ? up.local : mergeBody(d.ancestor, up.local, up.server.body).body;
    // The write-back: the merge goes over the row, whatever is in it now.
    if (merged !== up.local) setRow(d, merged, true, BEFORE);
    // Unconditional upsert.
    server.body = merged;
    server.rev = merged === up.local ? up.localRev : newRev(d);
    server.version++;
    d.ancestor = merged;
    d.queue--;
    d.upload = null;
  },
  adopt() {},
  syncAdopt: false,
  refresh(d) {
    if (d.queue === 0 && !d.upload) d.ancestor = d.row;
  },
};

const AFTER: Policy = {
  name: 'after',
  save(d, p) {
    // NotesLayout: the editor's text is now built on what it is writing.
    if (d.known === p.known) d.known = { raw: p.html, base: p.html };
    // updateNoteInDB: the ancestor is set on the first local write.
    if (d.queue === 0 && !d.upload) d.ancestor = d.row;
    const w = resolveEditorWrite({ row: d.row, html: p.html, known: p.known });
    setRow(d, w.body, true, AFTER);
  },
  uploadFinish(d, server) {
    const up = d.upload!;
    // Conditional write: if the server moved since it was read, re-read and
    // re-merge (the connector's retry loop).
    let seen = up.server;
    if (seen !== null && seen.version !== server.version) seen = { ...server };
    const plan = planUpload({ ancestor: d.ancestor, local: up.local, server: seen ? seen.body : null });
    // The upload sends the row's own envelope unless it merged, which
    // re-encrypts (connector.ts) -- a new write, by this device.
    server.rev = plan.body === up.local ? up.localRev : newRev(d);
    server.body = plan.body;
    server.version++;
    const wb = writeBackLocal({ readAtStart: up.local, rowNow: d.row, merged: plan.body });
    if (wb.body !== null) setRow(d, wb.body, true, AFTER);
    d.ancestor = plan.body;
    d.queue--;
    d.upload = null;
  },
  adopt(d, version) {
    d.known = { raw: version, base: version };
  },
  syncAdopt: true,
};

// ------------------------------------------------------------ running it

function drain(ds: Device[], server: Server, policy: Policy) {
  for (let i = 0; i < 400; i++) {
    for (const d of ds) {
      d.window = null; // ~600 ms have passed
      refreshWrite(d);
      nativeLand(d, policy);
      flush(d, policy);
      if (d.upload) policy.uploadFinish(d, server);
      else if (d.queue > 0) {
        uploadStart(d, server);
        policy.uploadFinish(d, server);
      }
      if (d.queue === 0 && !d.upload && d.row !== server.body) download(d, server, policy);
      policy.refresh?.(d);
      idle(d, policy);
      rendition(d, policy);
    }
    const settled = ds.every(
      (d) =>
        !d.pending &&
        !d.upload &&
        d.queue === 0 &&
        d.pendingRemote === null &&
        d.inFlight === null &&
        d.row === server.body &&
        d.editor === d.row
    );
    if (settled) return;
  }
}

/** Null when the rule holds; otherwise what broke. */
function violation(ds: Device[], server: Server): string | null {
  for (const d of ds) {
    if (d.row !== server.body) return `${d.name}'s row differs from the server`;
    if (d.editor !== server.body) return `${d.name}'s editor differs from the server`;
  }
  for (const d of ds) {
    for (const t of d.typed) {
      const n = server.body.split(`[${t}]`).length - 1;
      if (n !== 1) return `${t} appears ${n} times`;
    }
  }
  return null;
}

function rng(seed: number) {
  let s = seed * 2654435761 >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

function runRandom(seed: number, policy: Policy, steps = 60): string | null {
  const r = rng(seed);
  const server: Server = { body: START, version: 0, rev: START_REV };
  const ds = [device('A'), device('B')];
  const count = { A: 0, B: 0 };
  for (let i = 0; i < steps; i++) {
    const d = ds[r() < 0.5 ? 0 : 1];
    const x = r();
    if (x < 0.3) type(d, `${d.name.toLowerCase()}${++count[d.name]}`);
    else if (x < 0.45) flush(d, policy);
    else if (x < 0.6) {
      if (!d.upload && d.queue > 0) uploadStart(d, server);
    } else if (x < 0.75) {
      if (d.upload) policy.uploadFinish(d, server);
    } else if (x < 0.83) {
      if (d.queue === 0 && !d.upload && d.row !== server.body) download(d, server, policy);
    } else if (x < 0.89) {
      idle(d, policy);
    } else if (x < 0.95) {
      rendition(d, policy);
    } else {
      policy.refresh?.(d);
    }
  }
  drain(ds, server, policy);
  return violation(ds, server);
}

// ------------------------------------------- what the phones do that the above doesn't

/**
 * Three behaviours of the real app the model above leaves out, each behind its
 * own switch (Android's duplicated "f1 f2 f5 f4 f31 f2 f5 f4 f3", plan doc).
 * That title is reproduced by exactly one merge: a base holding a HALF-TYPED
 * word from round 1 ("...d4 f"), applied when both other sides already had all
 * five rounds. The model above can't produce a half-typed base at all.
 *
 *   charLevel     -- a word is typed one character per step, so a save, an
 *                    upload or an ancestor refresh can land mid-word.
 *   unnoticedKeys -- the keyboard reports no key press (Android's soft
 *                    keyboard, adb input), so typing inside the rendition
 *                    window after a remote apply is taken as the editor
 *                    redrawing: recorded as the version shown, NOT saved
 *                    (RichEditor: isRemoteRendition, onVersionAdopted).
 *   splitRefresh  -- the background ancestor refresh as it ran until
 *                    2026-12-05 (refreshSyncBaseIfSettled): it read the queue
 *                    and the row, then wrote the ancestor in a later
 *                    transaction; other work could run in between. It caused
 *                    the duplicate and was removed (Decisions Log, 2026-12-05).
 *                    Off: no refresh, as shipped.
 */
interface Real {
  charLevel: boolean;
  unnoticedKeys: boolean;
  splitRefresh: boolean;
  /** The rendition window as it was until 2026-12-05: anything inside it was
   *  a redraw, whatever the words. Off: the shipped `sameWords` rule. */
  windowIgnoresWords?: boolean;
  /** How applyRemote reaches the native editor (Device.applyMode). */
  applyMode?: Device['applyMode'];
}

/** The real app: AFTER's functions and bookkeeping, with no background refresh. */
const REAL: Policy = { ...AFTER, name: 'real' };

function appendToLine(text: string, line: 'A' | 'B', chunk: string): string {
  const at = text.indexOf(`<p>${line}:`);
  if (at < 0) return text + chunk;
  const end = text.indexOf('</p>', at);
  return text.slice(0, end) + chunk + text.slice(end);
}

/** One keystroke. Words are " [token]", typed a character at a time. */
function typeChar(d: Device, real: Real, nextToken: () => string) {
  if (!d.word) d.word = { token: nextToken(), i: 0 };
  const text = real.charLevel ? ` [${d.word.token}]` : null;
  const chunk = text ? text[d.word.i] : ` [${d.word.token}]`;
  d.editor = appendToLine(d.editor, d.name, chunk);
  d.echo.add(d.editor);
  if (real.unnoticedKeys && d.window !== null && (real.windowIgnoresWords || sameWords(d.editor, d.window))) {
    // Taken as the editor displaying the applied version: adopted, not saved,
    // and not counted as typing (lastTypedAt is set after the gates). Shipped
    // rule: only when the words are unchanged (a typed space alone).
    d.known = { raw: d.window, base: d.editor };
  } else {
    d.window = null;
    d.adoptPending = null;
    d.typing = true;
    d.pending = { html: d.editor, known: d.known };
  }
  d.word.i = text ? d.word.i + 1 : 1;
  if (!text || d.word.i === text.length) {
    d.typed.push(d.word.token);
    d.word = null;
  }
}

function refreshRead(d: Device) {
  if (d.queue === 0 && !d.upload) d.refreshSnap = d.row;
}

/** The write half: no re-check, exactly like the real transaction. */
function refreshWrite(d: Device) {
  if (d.refreshSnap === null) return;
  d.ancestor = d.refreshSnap;
  d.refreshSnap = null;
}

/**
 * Stricter than `violation`: with words typed a character at a time, a
 * duplicated FRAGMENT ("[a1]1]") would pass a whole-word count. Removing each
 * typed word once must give back exactly the starting text.
 */
function exactViolation(ds: Device[], server: Server): string | null {
  const plain = violation(ds, server);
  if (plain) return plain;
  let rest = server.body;
  for (const d of ds) for (const t of d.typed) rest = rest.replace(` [${t}]`, '');
  return rest === START ? null : `leftover text: ${JSON.stringify(rest)}`;
}

function runReal(seed: number, real: Real, steps = 160): string | null {
  const policy = REAL;
  const r = rng(seed);
  const server: Server = { body: START, version: 0, rev: START_REV };
  const ds = [device('A'), device('B')];
  for (const d of ds) d.applyMode = real.applyMode ?? 'sync';
  const count = { A: 0, B: 0 };
  const next = (d: Device) => () => `${d.name.toLowerCase()}${++count[d.name]}`;
  for (let i = 0; i < steps; i++) {
    const d = ds[r() < 0.5 ? 0 : 1];
    const x = r();
    if (x < 0.3) typeChar(d, real, next(d));
    else if (x < 0.42) flush(d, policy);
    else if (x < 0.54) {
      if (!d.upload && d.queue > 0) uploadStart(d, server);
    } else if (x < 0.66) {
      if (d.upload) policy.uploadFinish(d, server);
    } else if (x < 0.74) {
      if (d.queue === 0 && !d.upload && d.row !== server.body) download(d, server, policy);
    } else if (x < 0.8) idle(d, policy);
    else if (x < 0.83) d.window = null;
    else if (x < 0.86) nativeLand(d, policy);
    else if (real.splitRefresh) {
      if (x < 0.93) refreshRead(d);
      else refreshWrite(d);
    }
  }
  // Finish any half-typed word (the person keeps typing to the end of it).
  for (const d of ds) while (d.word) typeChar(d, real, next(d));
  drain(ds, server, policy);
  return exactViolation(ds, server);
}

/** A scripted run: a list of steps against a fresh world. */
function script(policy: Policy, steps: (w: { A: Device; B: Device; server: Server }) => void) {
  const server: Server = { body: START, version: 0, rev: START_REV };
  const A = device('A');
  const B = device('B');
  steps({ A, B, server });
  drain([A, B], server, policy);
  return { problem: violation([A, B], server), body: server.body };
}

// The four failures measured on the phones, as fixed scripts.

/** 1. The ancestor refresh missed a download: the other phone's word is replayed. */
function staleAncestor(policy: Policy) {
  return script(policy, ({ A, B, server }) => {
    type(A, 'a1');
    flush(A, policy);
    uploadStart(A, server);
    policy.uploadFinish(A, server);
    download(B, server, policy); // applied at once (B idle); the refresh never runs
    rendition(B, policy);
    type(B, 'b1');
    flush(B, policy);
  });
}

/** 2. B's editor holds A's word back; B's typing is saved over it. */
function heldRevert(policy: Policy) {
  return script(policy, ({ A, B, server }) => {
    type(A, 'a1');
    flush(A, policy);
    uploadStart(A, server);
    policy.uploadFinish(A, server);
    type(B, 'b0'); // B is typing...
    flush(B, policy);
    uploadStart(B, server);
    policy.uploadFinish(B, server);
    download(B, server, policy); // ...so A's word is held back
    policy.refresh?.(B); // here the refresh DID run
    type(B, 'b1'); // typed on the old text
    flush(B, policy);
  });
}

/** 3. Both phones upload at once; the later write wins. */
function concurrentUploads(policy: Policy) {
  return script(policy, ({ A, B, server }) => {
    type(A, 'a1');
    flush(A, policy);
    type(B, 'b1');
    flush(B, policy);
    uploadStart(A, server);
    uploadStart(B, server);
    policy.uploadFinish(A, server);
    policy.uploadFinish(B, server);
  });
}

/** 4. B types during its own upload; the write-back erases it. */
function typingDuringUpload(policy: Policy) {
  return script(policy, ({ A, B, server }) => {
    type(A, 'a1');
    flush(A, policy);
    uploadStart(A, server);
    policy.uploadFinish(A, server);
    type(B, 'b1');
    flush(B, policy);
    uploadStart(B, server); // reads B's row, then the network...
    type(B, 'b2'); // ...while B keeps typing
    flush(B, policy);
    policy.uploadFinish(B, server);
  });
}

const SCRIPTS = { staleAncestor, heldRevert, concurrentUploads, typingDuringUpload };

describe('syncSim — the simulation sees the bugs measured on the phones (BEFORE)', () => {
  for (const [name, run] of Object.entries(SCRIPTS)) {
    it(`${name} breaks the rule with the logic on main`, () => {
      expect(run(BEFORE).problem !== null).toBe(true);
    });
  }

  it('random orderings break the rule with the logic on main', () => {
    let failures = 0;
    for (let seed = 1; seed <= 500; seed++) if (runRandom(seed, BEFORE)) failures++;
    expect(failures > 0).toBe(true);
  });
});

/**
 * Found on the phones after the simulation first passed (Android duplicated
 * iPhone's "e4 e5"): RichEditor reported the version it was showing only when
 * its rendition arrived -- and a keystroke before that made the rendition an
 * edit, so the report never came. The save then merged from a stale base and
 * replayed the other phone's words. The fix reports the version the moment it
 * is applied (AFTER.syncAdopt).
 */
function typedBeforeRendition(policy: Policy) {
  return script(policy, ({ A, B, server }) => {
    type(A, 'a1');
    flush(A, policy);
    uploadStart(A, server);
    policy.uploadFinish(A, server);
    download(B, server, policy); // B shows A's word...
    type(B, 'b1'); // ...and types before its rendition was adopted
    flush(B, policy);
  });
}

const RENDITION_TIMED: Policy = { ...AFTER, name: 'adoption at rendition', syncAdopt: false };

describe('syncSim — the version shown must be recorded when it is applied', () => {
  it('reporting it only at the rendition duplicates the other phone\'s words', () => {
    expect(typedBeforeRendition(RENDITION_TIMED).problem).toBe('a1 appears 2 times');
  });

  it('reporting it when applied keeps every word once', () => {
    expect(typedBeforeRendition(AFTER).problem).toBe(null);
  });
});

describe('syncSim — every word once, everywhere (AFTER)', () => {
  for (const [name, run] of Object.entries(SCRIPTS)) {
    it(`${name} keeps every word exactly once`, () => {
      expect(run(AFTER).problem).toBe(null);
    });
  }

  it('5,000 random orderings keep every word exactly once', () => {
    const failing: string[] = [];
    for (let seed = 1; seed <= 5000; seed++) {
      const problem = runRandom(seed, AFTER, 80);
      if (problem) failing.push(`seed ${seed}: ${problem}`);
    }
    expect(failing.slice(0, 5)).toEqual([]);
  });
});

// ---------------------------------- the refresh race and unnoticed key presses

/** The refresh reads before this phone types, and writes after its upload:
 *  the ancestor goes back in time and the next upload replays the phone's
 *  OWN word -- the shape of Android's "f1 f2 f5 f4 f31 f2 f5 f4 f3". */
function refreshRaceOwnWords(policy: Policy) {
  return script(policy, ({ A, server }) => {
    refreshRead(A); // queue empty: reads the row as it is now
    type(A, 'a1');
    flush(A, policy);
    uploadStart(A, server);
    policy.uploadFinish(A, server); // ancestor: with a1
    type(A, 'a2');
    flush(A, policy); // an upload is pending, so the ancestor is kept...
    refreshWrite(A); // ...until the late write puts the old row back
  });
}

/** The refresh reads, a download lands, then it writes: the other phone's
 *  word is replayed as this phone's. */
function refreshRaceOtherWords(policy: Policy) {
  return script(policy, ({ A, B, server }) => {
    type(A, 'a1');
    flush(A, policy);
    uploadStart(A, server);
    policy.uploadFinish(A, server);
    refreshRead(B);
    download(B, server, policy);
    type(B, 'b1');
    flush(B, policy); // first local write: ancestor = the downloaded row
    refreshWrite(B); // back to the row from before the download
  });
}

/** A key press the keyboard doesn't report, inside the rendition window after
 *  a remote apply: taken as the editor redrawing, so it is never saved. */
function unreportedKeyPress(policy: Policy, windowIgnoresWords = false) {
  return script(policy, ({ A, B, server }) => {
    type(A, 'a1');
    flush(A, policy);
    uploadStart(A, server);
    policy.uploadFinish(A, server);
    download(B, server, policy); // applied: the window opens
    typeChar(B, { charLevel: false, unnoticedKeys: true, splitRefresh: false, windowIgnoresWords }, () => 'b1');
  });
}

const countFailures = (real: Real, seeds: number) => {
  let failures = 0;
  for (let seed = 1; seed <= seeds; seed++) if (runReal(seed, real)) failures++;
  return failures;
};

describe('syncSim — typing a character at a time (the shipped code)', () => {
  it('5,000 random orderings keep every word and every character exactly once', () => {
    const failing: string[] = [];
    for (let seed = 1; seed <= 5000; seed++) {
      const problem = runReal(seed, { charLevel: true, unnoticedKeys: false, splitRefresh: false });
      if (problem) failing.push(`seed ${seed}: ${problem}`);
    }
    expect(failing.slice(0, 5)).toEqual([]);
  });
});

/**
 * The cause of Android's duplicated title, kept as proof: the removed refresh
 * (refreshRead/refreshWrite model it) breaks the rule; the shipped code, which
 * never calls them, passes the random run above.
 */
describe('syncSim — the removed ancestor refresh duplicated words', () => {
  it("its late write duplicates the phone's own word", () => {
    expect(refreshRaceOwnWords(REAL).problem).toBe('a1 appears 2 times');
  });

  it("its late write duplicates the other phone's word", () => {
    expect(refreshRaceOtherWords(REAL).problem).toBe('a1 appears 2 times');
  });

  it('with it, random orderings break the rule', () => {
    expect(countFailures({ charLevel: true, unnoticedKeys: false, splitRefresh: true }, 500) > 0).toBe(true);
  });
});

/**
 * Android's on-screen keyboard reports no key press (measured 2026-12-05), so
 * the rendition window used to swallow typing. The shipped rule lets only an
 * unchanged-words change through as a redraw.
 */
describe('syncSim — typing the keyboard does not report as a key press', () => {
  it('the old window (words ignored) lost it', () => {
    const run = unreportedKeyPress(REAL, true);
    expect(run.problem).toBe("B's editor differs from the server");
    expect(run.body.includes('[b1]')).toBe(false);
  });

  it('the shipped rule saves it', () => {
    expect(unreportedKeyPress(REAL).problem).toBe(null);
  });

  it('5,000 random orderings, typing a character at a time, no key presses reported', () => {
    const failing: string[] = [];
    for (let seed = 1; seed <= 5000; seed++) {
      const problem = runReal(seed, { charLevel: true, unnoticedKeys: true, splitRefresh: false });
      if (problem) failing.push(`seed ${seed}: ${problem}`);
    }
    expect(failing.slice(0, 5)).toEqual([]);
  });
});

// ------------------------------------------ the native setValue lands later

/** B decides to show A's word; B types before the native replace lands. */
function typedDuringNativeApply(policy: Policy, mode: Device['applyMode']) {
  return script(policy, ({ A, B, server }) => {
    A.applyMode = mode;
    B.applyMode = mode;
    type(A, 'a1');
    flush(A, policy);
    uploadStart(A, server);
    policy.uploadFinish(A, server);
    download(B, server, policy); // B idle: applyRemote sends the replace
    type(B, 'b1'); // ...and B types before it lands
    nativeLand(B, policy);
  });
}

/**
 * Measured on Android (2026-12-05): the replace landed 0.86 s after the
 * decision and overwrote a typed space. Decisions Log, 2026-12-05:
 * check-then-replace.
 */
describe('syncSim — the native replace lands after the decision', () => {
  it('an unconditional replace (shipped until 2026-12-05) loses the typing', () => {
    expect(typedDuringNativeApply(REAL, 'async').problem !== null).toBe(true);
  });

  it('check-then-replace keeps it', () => {
    expect(typedDuringNativeApply(REAL, 'checked').problem).toBe(null);
  });

  it('5,000 random orderings with in-flight replaces keep every character once', () => {
    const failing: string[] = [];
    for (let seed = 1; seed <= 5000; seed++) {
      const problem = runReal(seed, { charLevel: true, unnoticedKeys: true, splitRefresh: false, applyMode: 'checked' });
      if (problem) failing.push(`seed ${seed}: ${problem}`);
    }
    expect(failing.slice(0, 5)).toEqual([]);
  });

  it('the same orderings break the rule with the unconditional replace', () => {
    expect(countFailures({ charLevel: true, unnoticedKeys: false, splitRefresh: false, applyMode: 'async' }, 500) > 0).toBe(true);
  });
});

// ------------------------------------------- another phone's revert (2026-12-08)

/**
 * A types a word and both phones settle; then A undoes it. The server and A
 * hold the original again -- text B's editor has shown before. Measured on
 * the phones: Android undid bold, the iPhone kept showing it.
 */
function revertSeenElsewhere(echoRule: Device['echoRule']) {
  const policy = AFTER;
  const server: Server = { body: START, version: 0, rev: START_REV };
  const A = device('A');
  const B = device('B');
  for (const d of [A, B]) d.echoRule = echoRule;
  type(A, 'a1');
  drain([A, B], server, policy);
  const settledWithWord = B.editor === server.body && server.body !== START;

  // A's undo: the editor shows the earlier document and saves it, as typing does.
  A.editor = START;
  A.echo.add(START);
  A.typing = true;
  A.pending = { html: START, known: A.known };
  drain([A, B], server, policy);
  return { settledWithWord, server: server.body, A: A.editor, B: B.editor };
}

describe('syncSim — another phone reverting to a version this one showed', () => {
  it('recognising echoes by text alone, the open editor ignores the revert', () => {
    const r = revertSeenElsewhere('text');
    expect(r.settledWithWord).toBe(true);
    expect(r.server).toBe(START);
    expect(r.B === START).toBe(false);
  });

  it('recognising them by write too, the revert is shown', () => {
    const r = revertSeenElsewhere('write');
    expect(r.settledWithWord).toBe(true);
    expect(r).toEqual({ settledWithWord: true, server: START, A: START, B: START });
  });
});
