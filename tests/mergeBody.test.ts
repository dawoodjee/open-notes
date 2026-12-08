import { describe, it, expect } from './harness';
import { mergeBody } from '../lib/powersync/mergeBody';

/** A look-alike line: what checklists, lists and logs are made of. */
const line = (n: number, extra = '') => `<p>line ${String(n).padStart(2, '0')} of filler text${extra}</p>`;
const doc = (lines: string[]) => `<html>\n${lines.join('\n')}\n</html>`;

describe('mergeBody — outcomes', () => {
  const base = doc([line(1), line(2), line(3)]);

  it("'clean' when the server has not moved since the ancestor", () => {
    expect(mergeBody(base, doc([line(1, ' x')]), base).outcome).toBe('clean');
  });

  it("'no-base' without an ancestor: ours is kept", () => {
    expect(mergeBody(null, 'ours', 'theirs')).toEqual({ body: 'ours', outcome: 'no-base' });
  });

  it("'partial' when an edit's text is gone from the server entirely", () => {
    const local = doc([line(1), line(2, ' mine'), line(3)]);
    const server = '<html>\n<h1>a completely different note now</h1>\n</html>';
    expect(mergeBody(base, local, server).outcome).toBe('partial');
  });
});

describe('mergeBody — an edit lands on its own line in repetitive text', () => {
  // The measured bug: the other device adds lines above, the edit's old
  // position goes stale, and a look-alike line near it outscored the exact
  // match further down -- reported as 'merged'. 46 of these 120 misplaced.
  it('grid: each of 10 look-alike lines, with 1/3/5/9 lines added above, below or both', () => {
    const base = Array.from({ length: 10 }, (_, i) => line(i + 1));
    const misplaced: string[] = [];
    for (const added of [1, 3, 5, 9])
      for (let target = 0; target < 10; target++)
        for (const where of ['above', 'below', 'both'] as const) {
          const local = [...base];
          local[target] = line(target + 1, ' EDIT');
          const extra = Array.from({ length: added }, (_, i) => `<p>new ${i} of filler text xx</p>`);
          const server =
            where === 'above' ? [...extra, ...base] : where === 'below' ? [...base, ...extra] : [...extra, ...base, ...extra];
          const want = where === 'below' ? [...local, ...extra] : where === 'above' ? [...extra, ...local] : [...extra, ...local, ...extra];
          const r = mergeBody(doc(base), doc(local), doc(server));
          if (r.body !== doc(want)) misplaced.push(`line ${target + 1}, ${added} ${where}`);
        }
    expect(misplaced).toEqual([]);
  });

  it('both devices adding to the end of a checklist: each keeps its own line', () => {
    // Missed by the first fix (position correction alone): the text after the
    // edit -- "</p>", "</html>" -- had the other device's line in between.
    const base = doc([line(1), line(2)]);
    const local = doc([line(1), line(2, ' mine')]);
    const server = doc([line(1), line(2), line(3)]);
    expect(mergeBody(base, local, server)).toEqual({ body: doc([line(1), line(2, ' mine'), line(3)]), outcome: 'merged' });
  });

  it('both devices editing the same words: falls back to placement, keeps both edits', () => {
    const base = doc([line(1), line(2), line(3)]);
    const local = doc([line(1), line(2, ' mine'), line(3)]);
    const server = doc([line(1), line(2, ' theirs'), line(3)]);
    const r = mergeBody(base, local, server);
    expect(r.outcome).toBe('merged');
    expect(r.body.includes('mine') && r.body.includes('theirs')).toBe(true);
    expect(r.body.split('line 02').length - 1).toBe(1);
  });

  it('a small overlap AND lines added above: the fallback still finds its own line', () => {
    // The fallback's position correction: without it, the stale position put
    // " mine" on a look-alike line nearer the top. (A large overlap -- " theirs"
    // -- can still lose to a look-alike line: the known limit in mergeBody.)
    const base = Array.from({ length: 10 }, (_, i) => line(i + 1));
    const local = [...base];
    local[5] = line(6, ' mine');
    const extra = Array.from({ length: 5 }, (_, i) => `<p>new ${i} of filler text xx</p>`);
    const server = [...extra, ...base];
    server[5 + 5] = line(6, '!');
    const r = mergeBody(doc(base), doc(local), doc(server));
    const lineWithMine = r.body.split('\n').find((l) => l.includes('mine')) ?? '';
    expect(lineWithMine.startsWith('<p>line 06')).toBe(true);
    expect(r.body.includes('!')).toBe(true);
  });

  it('2,000 random pairs of edits keep every local edit on its own line', () => {
    const failing: string[] = [];
    for (let seed = 1; seed <= 2000; seed++) {
      const problem = randomMerge(seed);
      if (problem) failing.push(`seed ${seed}: ${problem}`);
    }
    expect(failing.slice(0, 5)).toEqual([]);
  });
});

function rng(seed: number) {
  let s = (seed * 2654435761) >>> 0 || 1;
  return (n: number) => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s % n;
  };
}

/**
 * Both sides edit a note of look-alike lines. This device appends a marker to
 * some lines and inserts new ones; the other device inserts and deletes whole
 * lines elsewhere -- never a line this device touched or its neighbours, so
 * the right answer is unambiguous: the server's lines, with this device's
 * edits applied to the same lines (tracked by id, not by text).
 */
function randomMerge(seed: number): string | null {
  const r = rng(seed);
  type L = { id: number; text: string };
  let nextId = 0;
  let nextNumber = 1;
  const fresh = (): L => ({ id: nextId++, text: line(nextNumber++) });
  const base: L[] = Array.from({ length: 8 + r(25) }, fresh);

  // This device: in-line edits and new lines after existing ones.
  const edits = new Map<number, string>(); // id -> marker appended
  const insertsAfter = new Map<number, L>(); // anchor id -> new line
  const touched = new Set<number>();
  for (let k = 0, n = 1 + r(3); k < n; k++) {
    const i = r(base.length);
    if (touched.has(i)) continue;
    touched.add(i);
    if (r(2)) edits.set(base[i].id, ` m${seed}x${k}`);
    else insertsAfter.set(base[i].id, { id: nextId++, text: `<p>added ${seed}x${k} of filler text</p>` });
  }
  const local: L[] = [];
  for (const l of base) {
    const m = edits.get(l.id);
    local.push(m ? { ...l, text: l.text.replace('</p>', `${m}</p>`) } : l);
    const ins = insertsAfter.get(l.id);
    if (ins) local.push(ins);
  }

  // The other device: whole-line inserts and deletes away from those lines.
  const protectedIdx = new Set<number>();
  for (const i of touched) for (const d of [-1, 0, 1, 2]) protectedIdx.add(i + d);
  let server: (L | null)[] = [...base];
  for (let k = 0, n = 1 + r(6); k < n; k++) {
    const i = r(base.length);
    if (protectedIdx.has(i)) continue;
    if (r(2)) server[i] = null; // deleted
    else server[i] = { ...base[i], text: `${line(100 + nextNumber++)}\n${base[i].text}` }; // a line added before it
  }
  const serverLines = server.filter((l): l is L => l !== null);

  // Expected: the server's lines with this device's edits applied by id.
  const want: string[] = [];
  for (const l of serverLines) {
    const m = edits.get(l.id);
    want.push(m ? l.text.replace(/<\/p>$/, `${m}</p>`) : l.text);
    const ins = insertsAfter.get(l.id);
    if (ins) want.push(ins.text);
  }

  const got = mergeBody(
    doc(base.map((l) => l.text)),
    doc(local.map((l) => l.text)),
    doc(serverLines.map((l) => l.text))
  ).body;
  return got === doc(want) ? null : 'an edit landed on the wrong line';
}
