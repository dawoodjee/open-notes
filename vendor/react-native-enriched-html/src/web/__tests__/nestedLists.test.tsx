import { act, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { EnrichedTextInput } from '../EnrichedTextInput';
import type {
  EnrichedTextInputInstance,
  OnChangeStateEvent,
} from '../../types';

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
 * Nested lists on web (formats/listNesting.ts). The stored form must be the
 * one iOS #814 and Android #836 write -- <li>a<ul><li>b</li></ul></li> -- so a
 * note nested on one platform opens nested on the others.
 */

const FLAT = '<html><ul><li>a</li><li>b</li></ul></html>';
const NESTED = '<html><ul><li>a<ul><li>b</li></ul></li></ul></html>';

describe('EnrichedTextInput nested lists', () => {
  let container: HTMLDivElement;
  let root: Root;
  let lastState: OnChangeStateEvent | null;

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    lastState = null;
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  async function mount(defaultValue: string) {
    const ref = createRef<EnrichedTextInputInstance>();
    act(() => {
      root.render(
        <EnrichedTextInput
          ref={ref}
          defaultValue={defaultValue}
          onChangeState={(e) => {
            lastState = e.nativeEvent;
          }}
        />
      );
    });
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));
    return ref.current!;
  }

  const settle = () =>
    act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));

  test.each([
    ['bullets, two levels', NESTED],
    [
      'bullets, three levels',
      '<html><ul><li>a<ul><li>b<ul><li>c</li></ul></li></ul></li></ul></html>',
    ],
    [
      'numbered under bullet',
      '<html><ul><li>a<ol><li>b</li><li>c</li></ol></li><li>d</li></ul></html>',
    ],
    [
      'checklist, nested and ticked',
      '<html><ul data-type="checkbox"><li>a<ul data-type="checkbox"><li checked>b</li></ul></li></ul></html>',
    ],
    [
      'checklist under bullet',
      '<html><ul><li>a<ul data-type="checkbox"><li>b</li></ul></li></ul></html>',
    ],
    [
      'bullet under checklist',
      '<html><ul data-type="checkbox"><li checked>a<ul><li>b</li></ul></li></ul></html>',
    ],
  ])('round-trips %s unchanged', async (_name, html) => {
    const input = await mount(html);
    expect(await input.getHTML()).toBe(html);
  });

  test.each([
    [
      'bullets',
      '<html>\n<ul>\n<li>xxx<ul>\n<li>hello</li>\n</ul>\n</li>\n</ul>\n<p>after</p>\n</html>',
      '<html><ul><li>xxx<ul><li>hello</li></ul></li></ul><p>after</p></html>',
    ],
    [
      'checklist under numbered',
      '<html>\n<ol>\n<li>one<ul data-type="checkbox">\n<li checked>done</li>\n</ul>\n</li>\n<li>two</li>\n</ol>\n</html>',
      '<html><ol><li>one<ul data-type="checkbox"><li checked>done</li></ul></li><li>two</li></ol></html>',
    ],
  ])(
    'pretty-printed native HTML (%s): no stray space after the parent text',
    async (_name, html, expected) => {
      // Native writes a line break after a nested list inside its item. The
      // schema allows nothing there, so it used to land in the parent
      // paragraph as a trailing space: "xxx" -> "xxx ".
      const input = await mount(html);
      expect(await input.getHTML()).toBe(expected);
    }
  );

  test('a typed trailing space before a nested list is content, and kept', async () => {
    const html = '<html><ul><li>a <ul><li>b</li></ul></li></ul></html>';
    const input = await mount(html);
    expect(await input.getHTML()).toBe(html);
  });

  test('flat lists are untouched: same output as before nesting existed', async () => {
    const html =
      '<html><ul><li>a</li><li>b</li></ul><ol><li>c</li></ol><ul data-type="checkbox"><li checked>d</li><li>e</li></ul></html>';
    const input = await mount(html);
    expect(await input.getHTML()).toBe(html);
  });

  test('indent nests the item under the previous one; outdent undoes it', async () => {
    const input = await mount(FLAT);
    act(() => input.setSelection(3, 3)); // in "b" ("a\nb")
    await settle();
    act(() => input.indentList());
    await settle();
    expect(await input.getHTML()).toBe(NESTED);
    expect(lastState?.unorderedList.depth).toBe(1);

    act(() => input.outdentList());
    await settle();
    expect(await input.getHTML()).toBe(FLAT);
    expect(lastState?.unorderedList.depth).toBe(0);
  });

  test('the first item cannot be indented; a top-level item cannot be outdented', async () => {
    const input = await mount(FLAT);
    act(() => input.setSelection(1, 1)); // in "a"
    await settle();
    act(() => input.indentList());
    await settle();
    expect(await input.getHTML()).toBe(FLAT);
    act(() => input.outdentList());
    await settle();
    expect(await input.getHTML()).toBe(FLAT);
  });
});
