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
}

interface Device {
  name: 'A' | 'B';
  editor: string;
  /** Everything the editor produced or showed -- RichEditor's echo ledger. */
  echo: Set<string>;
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
  upload: { local: string; server: Server | null } | null;
  typed: string[];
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
  };
}

/**
 * A write to the local row. Queued for upload when it is a local write. Then
 * what RichEditor does when its note's body changes: ignore it if it is a
 * version this editor produced or showed (the echo ledger); otherwise apply
 * it -- or, if the person is typing, hold a SNAPSHOT of it for later.
 */
function setRow(d: Device, text: string, queued: boolean, policy: Policy) {
  if (text === d.row) return;
  d.row = text;
  if (queued) d.queue++;
  if (d.echo.has(d.row)) return;
  if (d.typing) d.pendingRemote = d.row;
  else apply(d, d.row, policy);
}

/** RichEditor.applyRemote: the editor shows `version`, replacing its text. */
function apply(d: Device, version: string, policy: Policy) {
  d.pendingRemote = null;
  d.editor = version;
  d.echo.add(version);
  if (policy.syncAdopt) policy.adopt(d, version);
  else d.adoptPending = version;
}

// --------------------------------------------------------------- the steps

function type(d: Device, token: string) {
  d.typed.push(token);
  // A keystroke before the rendition arrived: that emission counts as an
  // edit, and the adoption it would have reported never happens.
  d.adoptPending = null;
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
  d.upload = { local: d.row, server: { ...server } };
}

function download(d: Device, server: Server, policy: Policy) {
  setRow(d, server.body, false, policy);
}

/** Typing paused long enough (saves have flushed): apply what was held. */
function idle(d: Device, policy: Policy) {
  if (d.pending) return;
  d.typing = false;
  if (d.pendingRemote !== null) apply(d, d.pendingRemote, policy);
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
  const server: Server = { body: START, version: 0 };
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

/** A scripted run: a list of steps against a fresh world. */
function script(policy: Policy, steps: (w: { A: Device; B: Device; server: Server }) => void) {
  const server: Server = { body: START, version: 0 };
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
