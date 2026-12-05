import { describe, it, expect } from './harness';
import { resolveEditorWrite } from '../lib/notes/editorWrite';

const doc = (alpha: string, line14: string) =>
  `<html>\n<p>Alpha${alpha}</p>\n<p>filler one</p>\n<p>filler two</p>\n<p>filler three</p>\n<p>line 14${line14}</p>\n</html>`;

describe('editorWrite — the open editor saving over a row that may have moved', () => {
  it('writes the editor text as-is when the row is the version it knows', () => {
    const known = { raw: doc('', ''), base: doc('', '') };
    const r = resolveEditorWrite({ row: doc('', ''), html: doc('', ' mine'), known });
    expect(r).toEqual({ body: doc('', ' mine'), outcome: 'plain' });
  });

  it("keeps the other device's edit that landed while the editor held it back", () => {
    // The measured revert: the row has " ww" (from Android), the editor's text
    // was built before it and adds " mine" on another line.
    const known = { raw: doc('', ''), base: doc('', '') };
    const r = resolveEditorWrite({ row: doc(' ww', ''), html: doc('', ' mine'), known });
    expect(r.outcome).toBe('merged');
    expect(r.body).toBe(doc(' ww', ' mine'));
  });

  it("never duplicates the other device's text", () => {
    const known = { raw: doc(' zz', ''), base: doc(' zz', '') };
    const r = resolveEditorWrite({ row: doc(' zz yy', ''), html: doc(' zz', ' e'), known });
    expect(r.body).toBe(doc(' zz yy', ' e'));
    expect(r.body.split('zz').length - 1).toBe(1);
  });

  it("the editor's own previous write is not a remote change", () => {
    const known = { raw: doc('', ' a'), base: doc('', ' a') };
    const r = resolveEditorWrite({ row: doc('', ' a'), html: doc('', ' ab'), known });
    expect(r.outcome).toBe('plain');
  });

  it('a row stored in another serialisation of the same version is not a change', () => {
    // raw is what was stored (another platform's markup); base is the editor's
    // rendition. Either matching the row means nothing moved.
    const known = { raw: '<p>Alpha</p>', base: '<html>\n<p>Alpha</p>\n</html>' };
    const r = resolveEditorWrite({ row: '<p>Alpha</p>', html: '<html>\n<p>Alpha!</p>\n</html>', known });
    expect(r.outcome).toBe('plain');
  });

  it('both sides rewriting the same words is reported, not hidden', () => {
    const known = { raw: '<p>the cat sat</p>', base: '<p>the cat sat</p>' };
    const r = resolveEditorWrite({
      row: '<p>a completely different sentence now</p>',
      html: '<p>the dog sat</p>',
      known,
    });
    expect(r.outcome).toBe('partial');
  });

  it('writers outside the editor (no known version) behave as before', () => {
    const r = resolveEditorWrite({ row: doc(' ww', ''), html: doc('', ''), known: undefined });
    expect(r).toEqual({ body: doc('', ''), outcome: 'plain' });
  });

  it('a new note with no row yet is a plain write', () => {
    const r = resolveEditorWrite({ row: null, html: '<p>x</p>', known: { raw: '', base: '' } });
    expect(r.outcome).toBe('plain');
  });
});
