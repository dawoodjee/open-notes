/**
 * The merge that flattened a note on live (2026-12-10), and the guard against
 * any merge saving broken HTML again.
 *
 * Reproduced on dev with the iPhone simulator and an Android emulator on one
 * note: both un-nested the same dashed item within a second. Each wrote the
 * same document in its own spelling (iOS `😀` / `&nbsp;`, Android `&#128512;`
 * / `&#160;`), the merge saw two different edits to one spot, patched the
 * change in twice and saved stray `</li></ul>` and an unclosed list. The
 * strings below are the ones the editors logged.
 */
import { describe, it, expect } from './harness';
import { mergeBody } from '../lib/powersync/mergeBody';
import { canonicalHtml, isWellFormedHtml } from '../lib/notes/canonicalHtml';

const ITEM = 'IYred three a v1 v2 v3 v4 v5 x1 x2 x3xzcv z1vweer z2 z3 z4 z5 z6 z7 y1 w1 w2 w3 w4 w5 k1 k2 k3 k4 j1 r1 t1 q1 off1';

const NESTED_IOS =
  `<html>\n<h1>Fix check</h1>\n<p>plain😀</p>\n<ul>\n<li>Sr kmnb&nbsp; ghjf wert&nbsp; zxcv uiop&nbsp; n9<ul data-type="dash">\n<li>${ITEM}</li>\n</ul>\n</li>\n</ul>\n</html>`;
const FLAT_IOS =
  `<html>\n<h1>Fix check</h1>\n<p>plain😀</p>\n<ul>\n<li>Sr kmnb&nbsp; ghjf wert&nbsp; zxcv uiop&nbsp; n9</li>\n</ul>\n<ul data-type="dash">\n<li>${ITEM}</li>\n</ul>\n</html>`;
const FLAT_ANDROID =
  `<html>\n<h1>Fix check</h1>\n<p>plain&#128512;</p>\n<ul>\n<li>Sr kmnb&#160; ghjf wert&#160; zxcv uiop&#160; n9</li>\n</ul>\n<ul data-type="dash">\n<li>${ITEM}</li>\n</ul>\n</html>`;
/** What the old merge saved: the change applied twice. */
const BROKEN =
  `<html>\n<h1>Fix check</h1>\n<p>plain&#128512;</p>\n<ul>\n<li>Sr kmnb&#160; ghjf wert&#160; zxcv uiop&#160; n9</li>\n</ul>\n</li>\n</ul>\n<ul data-type="dash">\n<li>${ITEM}</html>`;

describe('mergeGuard — the same change from two phones', () => {
  it('Android and iPhone spellings of one document are the same document', () => {
    expect(canonicalHtml(FLAT_ANDROID)).toBe(canonicalHtml(FLAT_IOS));
  });

  it('both un-nest the same item: no merge, this device wins, nothing broken', () => {
    // This device is Android; the iPhone's identical change reached the server first.
    const r = mergeBody(NESTED_IOS, FLAT_ANDROID, FLAT_IOS);
    expect(r).toEqual({ body: FLAT_ANDROID, outcome: 'clean' });
  });

  it('and the other way round', () => {
    const r = mergeBody(NESTED_IOS, FLAT_IOS, FLAT_ANDROID);
    expect(r).toEqual({ body: FLAT_IOS, outcome: 'clean' });
  });
});

describe('mergeGuard — isWellFormedHtml', () => {
  it('accepts what the editors write', () => {
    for (const html of [NESTED_IOS, FLAT_IOS, FLAT_ANDROID, '<html>\n<p>a<br>b</p>\n</html>']) {
      expect(isWellFormedHtml(html)).toBe(true);
    }
  });

  it('rejects what the old merge saved', () => {
    expect(isWellFormedHtml(BROKEN)).toBe(false);
  });

  it('rejects a missing wrapper, a crossed close, and text after </html>', () => {
    expect(isWellFormedHtml('<p>a</p>')).toBe(false);
    expect(isWellFormedHtml('<html><ul><li>a</ul></li></html>')).toBe(false);
    expect(isWellFormedHtml('<html><p>a</p></html><p>b</p>')).toBe(false);
  });
});

describe('mergeGuard — no merge ever saves broken HTML', () => {
  // Every pairing of structural edits two devices can make to one list, each
  // device in its own spelling. Before the guard, overlapping pairs went
  // through the fuzzy fallback; whatever it produces, the saved body must be
  // a whole document -- and when it can't be, this device's version wins.
  const item = (t: string) => `<li>${t}</li>`;
  const list = (inner: string, attrs = '') => `<ul${attrs}>\n${inner}\n</ul>`;
  const html = (inner: string) => `<html>\n<h1>Todo</h1>\n${inner}\n</html>`;
  const flat = html(list([item('one'), item('two'), item('three'), item('four')].join('\n')));
  const variants = [
    flat,
    // two nested under one
    html(list(`<li>one${list(item('two'))}</li>\n${item('three')}\n${item('four')}`)),
    // three nested under two
    html(list(`${item('one')}\n<li>two${list(item('three'))}</li>\n${item('four')}`)),
    // two and three nested under one
    html(list(`<li>one${list(`${item('two')}\n${item('three')}`)}</li>\n${item('four')}`)),
    // four as a dashed list of its own
    html(`${list([item('one'), item('two'), item('three')].join('\n'))}\n${list(item('four'), ' data-type="dash"')}`),
    // three's text edited
    html(list([item('one'), item('two'), item('three, edited'), item('four')].join('\n'))),
  ];
  const androidSpelling = (s: string) => s.replace(/Todo/g, 'Todo&#160;').replace(/one/g, 'one&#160;');
  const iosSpelling = (s: string) => s.replace(/Todo/g, 'Todo&nbsp;').replace(/one/g, 'one&nbsp;');

  it('every pair of edits, from both spellings, saves a whole document', () => {
    let pairs = 0;
    for (const local of variants) {
      for (const server of variants) {
        for (const [l, s] of [
          [androidSpelling(local), iosSpelling(server)],
          [iosSpelling(local), androidSpelling(server)],
        ]) {
          const r = mergeBody(iosSpelling(flat), l, s);
          expect(isWellFormedHtml(r.body)).toBe(true);
          if (r.outcome === 'overwrote') expect(r.body).toBe(l);
          pairs++;
        }
      }
    }
    expect(pairs).toBe(72);
  });
});
