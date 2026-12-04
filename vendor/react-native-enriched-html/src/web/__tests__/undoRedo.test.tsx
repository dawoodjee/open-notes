import { act, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { EnrichedTextInput } from '../EnrichedTextInput';
import type { EnrichedTextInputInstance } from '../../types';

jest.mock('../EnrichedText.css', () => ({}));

// jsdom has no layout: ProseMirror's focus() scrolls the caret into view and
// asks for client rects, which a real browser always has.
beforeAll(() => {
  const empty = () =>
    ({
      length: 0,
      item: () => null,
      [Symbol.iterator]: [][Symbol.iterator],
    }) as unknown as DOMRectList;
  const rect = () =>
    ({
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      width: 0,
      height: 0,
      toJSON() {},
    }) as DOMRect;
  for (const proto of [
    Element.prototype,
    Range.prototype,
    Text.prototype,
  ] as any[]) {
    proto.getClientRects ??= empty;
    proto.getBoundingClientRect ??= rect;
  }
});

/*
 * Undo / redo on web (app Stage 21): Tiptap's own history, with content set
 * from outside -- the note as it opens, `setValue` -- never an undoable step.
 */

describe('EnrichedTextInput undo / redo', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const settle = () =>
    act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));

  async function mount(defaultValue: string) {
    const ref = createRef<EnrichedTextInputInstance>();
    act(() => {
      root.render(<EnrichedTextInput ref={ref} defaultValue={defaultValue} />);
    });
    await settle();
    return ref.current!;
  }

  test('opening a note is not an undoable step', async () => {
    const input = await mount('<html><p>a</p></html>');
    expect(input.canUndo()).toBe(false);
    act(() => input.undo());
    await settle();
    expect(await input.getHTML()).toBe('<html><p>a</p></html>');
  });

  test('a formatting action can be undone and redone', async () => {
    const input = await mount('<html><p>ab</p></html>');
    act(() => input.setSelection(0, 2));
    await settle();
    act(() => input.toggleBold());
    await settle();
    expect(await input.getHTML()).toBe('<html><p><b>ab</b></p></html>');
    expect(input.canUndo()).toBe(true);

    act(() => input.undo());
    await settle();
    expect(await input.getHTML()).toBe('<html><p>ab</p></html>');
    expect(input.canRedo()).toBe(true);

    act(() => input.redo());
    await settle();
    expect(await input.getHTML()).toBe('<html><p><b>ab</b></p></html>');
  });

  test('setValue (a remote edit) can never be undone away', async () => {
    const input = await mount('<html><p>ab</p></html>');
    act(() => input.setSelection(0, 2));
    await settle();
    act(() => input.toggleBold());
    await settle();

    act(() => input.setValue('<html><p>theirs</p></html>'));
    await settle();
    expect(await input.getHTML()).toBe('<html><p>theirs</p></html>');

    // Undo may still reach the person's own earlier steps, but it must not
    // bring back the version from before the remote edit.
    act(() => input.undo());
    await settle();
    expect(await input.getHTML()).toBe('<html><p>theirs</p></html>');
  });
});
