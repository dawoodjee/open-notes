/**
 * DEV-ONLY EDITOR ROUND-TRIP HARNESS. Reachable at /dev-roundtrip. Not linked
 * from anywhere.
 *
 * WHY THIS EXISTS. On native, every change event the editor fires is treated as
 * an edit (lib/notes/editGate.ts is armed only on web). So if a new editor
 * version renders a stored note even slightly differently -- a normaliser that
 * moves a newline, an entity re-encoded -- then merely OPENING that note on a
 * phone saves the new rendition and syncs it to every device. Nothing in the
 * Node test suite can see this; only the real editor on each platform can.
 *
 * It loads every note (decrypted, trashed included) into a real
 * EnrichedTextInput, one at a time, and logs what `getHTML()` hands back next to
 * what the app would have fed it. Run it before an editor upgrade and after,
 * and diff the two logs: an identical log means opening a note cannot rewrite
 * it.
 *
 * Nothing is saved: the editor here has no onChange wired to the database.
 *
 * Output goes to the console, one `[roundtrip]` line per note and a summary
 * line, so it lands in the Metro log on native and the browser console on web.
 *
 * Same `__DEV__` guard as app/dev-icons.tsx: route files ship in release builds
 * too, and this one reads every note.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Platform, ScrollView, Text as RNText, View } from 'react-native';
import { EnrichedTextInput, type EnrichedTextInputInstance } from 'react-native-enriched-html';

import { isPowerSyncReady, listAllNotes } from '@/lib/powersync/db';
import { toEnrichedHtml } from '@/lib/notes/htmlMigrate';
import type { Note } from '@/types/note';

/** Long enough for the native view to lay out and parse its seed. */
const SETTLE_MS = 900;

type Result = { id: string; same: boolean };

/**
 * Optional: a collector on the developer's machine that writes each run to a
 * file, so device output never has to be copied out of a log by hand (a
 * transcription is exactly where a one-character diff goes missing). Nothing
 * listening is fine -- the console lines above are the record either way.
 * Android reaches this machine's 127.0.0.1 only through `adb reverse tcp:8765`.
 */
const COLLECTOR = 'http://127.0.0.1:8765/';

function report(entries: object[]) {
  // Sequential, so the reset lands before the first entry.
  void entries.reduce<Promise<unknown>>(
    (prev, entry) =>
      prev.then(() =>
        fetch(COLLECTOR, { method: 'POST', body: JSON.stringify(entry) }).catch(() => undefined)
      ),
    Promise.resolve()
  );
}

/**
 * Fixed bodies covering every block and mark the stored dialect uses, run
 * alongside whatever notes the device happens to hold. A dev stack may have
 * one note; the parser changes an upgrade brings live in the corners --
 * entities, empty paragraphs, multi-line code blocks, ticked checklist items --
 * and a corner nobody wrote a note about is a corner nobody checked.
 *
 * Plain strings, not real notes: nothing is created in the database.
 */
const FIXTURES: { id: string; body: string }[] = [
  { id: 'fx-01-title-body', body: '<html>\n<h1>Groceries</h1>\n<p>Things for the weekend</p>\n</html>' },
  { id: 'fx-02-headings', body: '<html>\n<h1>Title</h1>\n<h2>Heading</h2>\n<h3>Subheading</h3>\n<p>Body</p>\n</html>' },
  { id: 'fx-03-marks', body: '<html>\n<p><b>bold</b> <i>italic</i> <u>under</u> <s>strike</s> <b><i>both</i></b></p>\n</html>' },
  { id: 'fx-04-bullets', body: '<html>\n<ul>\n<li>Milk</li>\n<li>Eggs</li>\n<li>Bread</li>\n</ul>\n</html>' },
  { id: 'fx-05-numbered', body: '<html>\n<ol>\n<li>One</li>\n<li>Two</li>\n</ol>\n</html>' },
  {
    id: 'fx-06-checklist',
    body: '<html>\n<ul data-type="checkbox">\n<li checked>Done</li>\n<li>Not done</li>\n</ul>\n</html>',
  },
  { id: 'fx-07-quote', body: '<html>\n<blockquote>\n<p>Quoted line</p>\n</blockquote>\n</html>' },
  {
    id: 'fx-08-codeblock',
    body: '<html>\n<codeblock>\n<p>const a = 1;</p>\n<p>const b = 2;</p>\n</codeblock>\n</html>',
  },
  { id: 'fx-09-inline-code-link', body: '<html>\n<p>Run <code>npm test</code> then see <a href="https://example.com">docs</a></p>\n</html>' },
  { id: 'fx-10-entities', body: '<html>\n<p>Fish &amp; chips &lt;3 &quot;quoted&quot; it&#39;s 5 &gt; 4</p>\n</html>' },
  { id: 'fx-11-empty-paragraphs', body: '<html>\n<h1>Gaps</h1>\n<p></p>\n<p>after a blank line</p>\n<p><br></p>\n<p>end</p>\n</html>' },
  { id: 'fx-12-spaces-unicode', body: '<html>\n<p>two  spaces, nbsp&nbsp;here, emoji 🍳, accents café</p>\n</html>' },
  { id: 'fx-13-empty-note', body: '<html>\n<h1></h1>\n</html>' },
  { id: 'fx-14-plain-legacy', body: 'Plain text from before the editor\nsecond line' },
  { id: 'fx-15-tentap-legacy', body: '<h1>Old note</h1><p>From TenTap</p><ul><li><p>item</p></li></ul>' },
  // Nested lists (Stage 20). Each shape a real note reached on iOS.
  {
    id: 'fx-16-nested-then-paragraph',
    body: '<html>\n<p>alpha</p>\n<ul>\n<li>xxx<ul>\n<li>hello</li>\n<li>Ru</li>\n</ul>\n</li>\n</ul>\n<p>after</p>\n</html>',
  },
  {
    id: 'fx-17-nested-highlight',
    body: '<html>\n<ul>\n<li>xxx<ul>\n<li><span style="color: #DD002A; background-color: #DD002A33;">hello</span></li>\n</ul>\n</li>\n</ul>\n</html>',
  },
  {
    id: 'fx-18-nested-then-sibling',
    body: '<html>\n<ul>\n<li>a<ul>\n<li>b<ul>\n<li>c</li>\n</ul>\n</li>\n</ul>\n</li>\n<li>d</li>\n</ul>\n</html>',
  },
  {
    id: 'fx-19-nested-mixed',
    body: '<html>\n<ol>\n<li>one<ul data-type="checkbox">\n<li checked>done</li>\n<li>todo</li>\n</ul>\n</li>\n<li>two</li>\n</ol>\n</html>',
  },
  // Dashed lists (patch 0005): a dashed list holding a dotted one, then a
  // dotted list holding a dashed one -- each kind must survive inside the other.
  {
    id: 'fx-20-dashed',
    body: '<html>\n<ul data-type="dash">\n<li>dash<ul>\n<li>dot</li>\n</ul>\n</li>\n<li>dash two</li>\n</ul>\n<ul>\n<li>dot<ul data-type="dash">\n<li>dash</li>\n</ul>\n</li>\n</ul>\n</html>',
  },
];

export default function DevRoundtrip() {
  const [notes, setNotes] = useState<Pick<Note, 'id' | 'body'>[] | null>(null);
  const [index, setIndex] = useState(0);
  const [results, setResults] = useState<Result[]>([]);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<EnrichedTextInputInstance>(null);

  // The database opens after unlock; wait for it rather than assume it.
  useEffect(() => {
    if (!__DEV__) return;
    let cancelled = false;
    const load = async () => {
      while (!isPowerSyncReady()) {
        if (cancelled) return;
        await new Promise((r) => setTimeout(r, 300));
      }
      try {
        const all = (await listAllNotes()).filter((n) => !n.decryptFailed);
        // A stable order, so two runs produce logs that diff line by line.
        all.sort((a, b) => a.id.localeCompare(b.id));
        if (!cancelled) setNotes([...FIXTURES, ...all]);
      } catch (e) {
        if (!cancelled) setError(String(e));
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const current = notes?.[index];

  useEffect(() => {
    if (!current) {
      if (notes && index >= notes.length) {
        const changed = results.filter((r) => !r.same).length;
        console.log(
          `[roundtrip] SUMMARY platform=${Platform.OS} notes=${notes.length} changed=${changed}`
        );
      }
      return;
    }
    const seed = toEnrichedHtml(current.body);
    const timer = setTimeout(async () => {
      const rendered = (await ref.current?.getHTML()) ?? '';
      const same = rendered === seed;
      const entry = { platform: Platform.OS, id: current.id, same, seed, rendered };
      console.log(`[roundtrip] ${JSON.stringify(entry)}`);
      // Also kept on the global object, so a browser can be asked for the whole
      // run at once instead of scraping console history.
      const g = globalThis as unknown as { __roundtrip?: unknown[] };
      (g.__roundtrip ??= []).push(entry);
      report(index === 0 ? [{ platform: Platform.OS, reset: true }, entry] : [entry]);
      setResults((prev) => [...prev, { id: current.id, same }]);
      setIndex((i) => i + 1);
    }, SETTLE_MS);
    return () => clearTimeout(timer);
    // `results` is read only once every note is done; re-running on it would
    // schedule a second timer per note.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, notes, index]);

  if (!__DEV__) return null;

  const changed = results.filter((r) => !r.same).length;
  const done = notes !== null && index >= notes.length;

  return (
    <ScrollView contentContainerStyle={{ padding: 24, paddingTop: 72, gap: 12 }}>
      <RNText style={{ fontSize: 20, fontWeight: '700' }}>Editor round trip</RNText>
      {error ? <RNText style={{ color: 'red' }}>{error}</RNText> : null}
      <RNText testID="roundtrip-status">
        {notes === null
          ? 'Loading notes…'
          : done
            ? `Done: ${notes.length} notes, ${changed} changed`
            : `Note ${index + 1} of ${notes.length} (${changed} changed so far)`}
      </RNText>
      {current ? (
        <View style={{ height: 240, borderWidth: 1, borderColor: '#ccc' }}>
          {/* Keyed by note so each one is a fresh mount with its own seed,
              exactly as NoteEditorPane mounts the real editor. */}
          <EnrichedTextInput
            key={current.id}
            ref={ref}
            defaultValue={toEnrichedHtml(current.body)}
            style={{ flex: 1, fontSize: 17 }}
          />
        </View>
      ) : null}
    </ScrollView>
  );
}
