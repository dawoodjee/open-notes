/**
 * STAGE 11.5 PHASE 0 SPIKE -- THROWAWAY. Delete with the branch.
 *
 * Answers one question with evidence rather than opinion: does the HTML this
 * app has been storing for its whole life survive a round-trip through
 * react-native-enriched-html unchanged?
 *
 * WHY IT POSTS TO A LOCAL SERVER instead of rendering results on screen.
 * The answer is a byte-level diff of two HTML strings. Reading that off a
 * screenshot is guesswork, and guessing is what this spike exists to avoid.
 * The collector writes each result to a JSONL file that can be diffed exactly.
 *
 * Reach it at /spike-editor.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, Text as RNText, View } from 'react-native';
import { EnrichedTextInput, type EnrichedTextInputInstance } from 'react-native-enriched-html';

import { getPowerSync, mapRowToNote } from '@/lib/powersync/db';

const COLLECTOR = 'http://localhost:9999';

/**
 * Every construct TenTap can emit, plus three it cannot, which are the ones
 * that decide the stage:
 *   - NESTED lists, which this library documents as unsupported (one level).
 *   - <mark> highlight and <span style="color">, which appear in the Stage 12
 *     toolbar reference and were the stated reason for choosing HTML over
 *     Markdown. If they do not survive here, that reason does not hold.
 *   - The two "empty" documents TenTap seeds, because isBlankNote() reads them
 *     and it is what decides whether a note is PERMANENTLY deleted.
 */
const SAMPLES: { name: string; html: string }[] = [
  // ROUND 2: characterising the escaping bug found in round 1. <h1>r</h1> came
  // back as literal escaped text while <h1>Title line</h1> did not, and a good
  // result followed a bad one, so it is content-dependent rather than a stuck
  // editor state. These isolate what the trigger actually is.
  { name: 'r2-h1-len0', html: '<h1></h1>' },
  { name: 'r2-h1-len1', html: '<h1>r</h1>' },
  { name: 'r2-h1-len2', html: '<h1>rr</h1>' },
  { name: 'r2-h1-len3', html: '<h1>rrr</h1>' },
  { name: 'r2-h1-len5', html: '<h1>rrrrr</h1>' },
  { name: 'r2-h1-len10', html: '<h1>rrrrrrrrrr</h1>' },
  { name: 'r2-p-len1', html: '<p>r</p>' },
  { name: 'r2-p-len5', html: '<p>rrrrr</p>' },
  { name: 'r2-h1-len1-plus-p', html: '<h1>r</h1><p>body text here</p>' },
  { name: 'r2-h1-len1-again', html: '<h1>r</h1>' },
  { name: 'r2-h1-word', html: '<h1>Note</h1>' },
  { name: 'heading-h1', html: '<h1>Title line</h1>' },
  { name: 'heading-h2-h3', html: '<h2>Sub</h2><h3>Subsub</h3>' },
  { name: 'paragraph', html: '<p>Plain paragraph.</p>' },
  { name: 'bold-italic', html: '<p><strong>bold</strong> and <em>italic</em></p>' },
  { name: 'underline', html: '<p><u>underlined</u></p>' },
  { name: 'strike', html: '<p><s>struck</s></p>' },
  { name: 'inline-code', html: '<p>use <code>npm ci</code> here</p>' },
  { name: 'code-block', html: '<pre><code>const x = 1;</code></pre>' },
  { name: 'blockquote', html: '<blockquote><p>quoted</p></blockquote>' },
  { name: 'ul-flat', html: '<ul><li><p>one</p></li><li><p>two</p></li></ul>' },
  { name: 'ol-flat', html: '<ol><li><p>first</p></li><li><p>second</p></li></ol>' },
  {
    name: 'ul-NESTED',
    html: '<ul><li><p>parent</p><ul><li><p>child</p><ul><li><p>grandchild</p></li></ul></li></ul></li></ul>',
  },
  {
    name: 'ol-NESTED',
    html: '<ol><li><p>one</p><ol><li><p>one-a</p></li></ol></li></ol>',
  },
  { name: 'task-list', html: '<ul data-type="taskList"><li data-checked="true"><p>done</p></li></ul>' },
  { name: 'link', html: '<p><a href="https://example.com">example</a></p>' },
  { name: 'MARK-highlight', html: '<p><mark>highlighted</mark></p>' },
  { name: 'SPAN-color', html: '<p><span style="color: #ff0000">red text</span></p>' },
  { name: 'image', html: '<p><img src="https://example.com/a.png"></p>' },
  { name: 'entities', html: '<p>Eggs &amp; bread &lt;tag&gt; &nbsp; done</p>' },
  { name: 'EMPTY-h1-tentap-seed', html: '<h1></h1>' },
  { name: 'EMPTY-p', html: '<p></p>' },
  { name: 'mixed-document', html: '<h1>Meeting</h1><p>Intro <strong>bold</strong>.</p><ul><li><p>a</p></li></ul><blockquote><p>q</p></blockquote>' },
];

async function post(payload: unknown) {
  try {
    await fetch(COLLECTOR, { method: 'POST', body: JSON.stringify(payload) });
  } catch (err) {
    console.warn('[spike] collector unreachable', err);
  }
}

export default function SpikeEditor() {
  const ref = useRef<EnrichedTextInputInstance>(null);
  const [status, setStatus] = useState('idle');
  const [done, setDone] = useState(0);

  const run = useCallback(async () => {
    setStatus('running');
    await post({ event: 'run-start', at: new Date().toISOString() });

    // --- Synthetic constructs -------------------------------------------
    for (const sample of SAMPLES) {
      try {
        ref.current?.setValue(sample.html);
        // setValue hands off to the native parser; getHTML resolves after it
        // finishes, but the value has to land first.
        await new Promise((r) => setTimeout(r, 250));
        const out = await ref.current?.getHTML();
        await post({
          kind: 'sample',
          name: sample.name,
          input: sample.html,
          output: out ?? null,
          identical: out === sample.html,
        });
      } catch (err) {
        await post({ kind: 'sample', name: sample.name, input: sample.html, error: String(err) });
      }
      setDone((n) => n + 1);
    }

    // --- The real corpus -------------------------------------------------
    // Synthetic samples prove what the library CAN do. Only the actual stored
    // notes prove the migration is safe for this user's data.
    try {
      const rows = await getPowerSync().getAll<any>(
        'SELECT * FROM notes WHERE is_trashed = 0 ORDER BY updated_at DESC'
      );
      const notes = rows.map(mapRowToNote);
      for (const note of notes.slice(0, 25)) {
        if (note.decryptFailed) continue;
        ref.current?.setValue(note.body);
        await new Promise((r) => setTimeout(r, 250));
        const out = await ref.current?.getHTML();
        await post({
          kind: 'real-note',
          id: note.id,
          input: note.body,
          output: out ?? null,
          identical: out === note.body,
        });
      }
      await post({ kind: 'real-note-count', count: notes.length });
    } catch (err) {
      await post({ kind: 'real-note', error: String(err) });
    }

    // --- Long note -------------------------------------------------------
    const long =
      '<h1>Long</h1>' +
      Array.from({ length: 500 }, (_, i) => `<p>Paragraph ${i} with some ordinary words in it to make up length.</p>`).join('');
    const t0 = Date.now();
    try {
      ref.current?.setValue(long);
      await new Promise((r) => setTimeout(r, 1500));
      const out = await ref.current?.getHTML();
      await post({
        kind: 'long-note',
        inputChars: long.length,
        outputChars: out?.length ?? 0,
        ms: Date.now() - t0,
      });
    } catch (err) {
      await post({ kind: 'long-note', error: String(err) });
    }

    await post({ event: 'run-end', at: new Date().toISOString() });
    setStatus('done');
  }, []);

  useEffect(() => {
    const t = setTimeout(run, 1500);
    return () => clearTimeout(t);
  }, [run]);

  return (
    <View style={{ flex: 1, paddingTop: 60, backgroundColor: '#111' }}>
      <RNText style={{ color: '#fff', fontSize: 18, padding: 12 }}>
        spike: {status} ({done}/{SAMPLES.length})
      </RNText>
      <ScrollView style={{ flex: 1 }}>
        <EnrichedTextInput
          ref={ref}
          style={{ minHeight: 260, backgroundColor: '#fff', margin: 12 }}
        />
      </ScrollView>
    </View>
  );
}
