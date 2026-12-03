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
 * Dashed lists (formats/EnrichedDashedList.ts): a fourth list type, stored as
 * <ul data-type="dash"> -- the form iOS and Android write.
 */

const DASH = '<html><ul data-type="dash"><li>a</li><li>b</li></ul></html>';
const BULLET = '<html><ul><li>a</li><li>b</li></ul></html>';

describe('EnrichedTextInput dashed lists', () => {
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
    await settle();
    return ref.current!;
  }

  const settle = () =>
    act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));

  test.each([
    ['flat', DASH],
    [
      'dashed under bulleted',
      '<html><ul><li>a<ul data-type="dash"><li>b</li></ul></li></ul></html>',
    ],
    [
      'bulleted under dashed',
      '<html><ul data-type="dash"><li>a<ul><li>b</li></ul></li></ul></html>',
    ],
    [
      'checklist under dashed',
      '<html><ul data-type="dash"><li>a<ul data-type="checkbox"><li checked>b</li></ul></li></ul></html>',
    ],
    [
      'dashed then bulleted, side by side',
      '<html><ul data-type="dash"><li>a</li></ul><ul><li>b</li></ul></html>',
    ],
  ])('round-trips %s unchanged', async (_name, html) => {
    const input = await mount(html);
    expect(await input.getHTML()).toBe(html);
  });

  test('pretty-printed native HTML reads cleanly', async () => {
    const input = await mount(
      '<html>\n<ul data-type="dash">\n<li>a</li>\n<li>b</li>\n</ul>\n</html>'
    );
    expect(await input.getHTML()).toBe(DASH);
  });

  test('reports dashedList, not unorderedList, inside a dashed list', async () => {
    const input = await mount(DASH);
    act(() => input.setSelection(1, 1));
    await settle();
    expect(lastState?.dashedList.isActive).toBe(true);
    expect(lastState?.unorderedList.isActive).toBe(false);
  });

  test('toggle makes a paragraph dashed, and toggling again removes it', async () => {
    const input = await mount('<html><p>a</p></html>');
    act(() => input.setSelection(1, 1));
    await settle();
    act(() => input.toggleDashedList());
    await settle();
    expect(await input.getHTML()).toBe(
      '<html><ul data-type="dash"><li>a</li></ul></html>'
    );
    act(() => input.toggleDashedList());
    await settle();
    expect(await input.getHTML()).toBe('<html><p>a</p></html>');
  });

  test('switching a dashed list to bulleted converts it', async () => {
    const input = await mount(DASH);
    act(() => input.setSelection(1, 1));
    await settle();
    act(() => input.toggleUnorderedList());
    await settle();
    expect(await input.getHTML()).toBe(
      '<html><ul><li>a</li></ul><ul data-type="dash"><li>b</li></ul></html>'
    );
  });

  test('indent nests a dashed item inside its own kind', async () => {
    const input = await mount(DASH);
    act(() => input.setSelection(3, 3));
    await settle();
    act(() => input.indentList());
    await settle();
    expect(await input.getHTML()).toBe(
      '<html><ul data-type="dash"><li>a<ul data-type="dash"><li>b</li></ul></li></ul></html>'
    );
    expect(lastState?.dashedList.depth).toBe(1);
  });

  test('bulleted lists are untouched', async () => {
    const input = await mount(BULLET);
    expect(await input.getHTML()).toBe(BULLET);
  });
});
