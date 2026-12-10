import { act, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { EditorView } from '@tiptap/pm/view';
import { EnrichedTextInput } from '../EnrichedTextInput';
import type { EnrichedTextInputInstance } from '../../types';

jest.mock('../EnrichedText.css', () => ({}));

/*
 * Vendored patch 0008: nestListAt(x, y, increasing) -- swipe-to-indent acts on
 * the item UNDER THE FINGER, not the one with the caret.
 *
 * jsdom has no layout, so the two ProseMirror calls that need one are stubbed:
 * every line is 20px tall, and the point (x, y) lands on the item whose text
 * is `TARGET`. The rest -- the schema, sink/lift, the selection mapping, and
 * the HTML that comes out -- is the real editor.
 */

let target = '';
const LINE = { top: 0, bottom: 20, left: 0, right: 0 };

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

  jest
    .spyOn(EditorView.prototype, 'posAtCoords')
    .mockImplementation(function (this: EditorView) {
      let found: number | null = null;
      this.state.doc.descendants((node, pos) => {
        if (found === null && node.isText && node.text === target) {
          found = pos + 1;
        }
      });
      return found === null ? null : { pos: found, inside: -1 };
    });
  jest.spyOn(EditorView.prototype, 'coordsAtPos').mockReturnValue(LINE);
});

const FLAT = '<html><ul><li>a</li><li>b</li><li>c</li></ul></html>';
const B_NESTED = '<html><ul><li>a<ul><li>b</li></ul></li><li>c</li></ul></html>';

describe('nestListAt (swipe-to-indent)', () => {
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

  async function mount(defaultValue: string) {
    const ref = createRef<EnrichedTextInputInstance>();
    act(() => {
      root.render(<EnrichedTextInput ref={ref} defaultValue={defaultValue} />);
    });
    await settle();
    return ref.current!;
  }

  const settle = () =>
    act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));

  async function swipe(
    input: EnrichedTextInputInstance,
    on: string,
    increasing: boolean,
    y = 10
  ) {
    target = on;
    act(() => input.nestListAt(40, y, increasing));
    await settle();
  }

  test('right on the second item nests THAT item', async () => {
    const input = await mount(FLAT);
    await swipe(input, 'b', true);
    expect(await input.getHTML()).toBe(B_NESTED);
  });

  test('left on a nested item brings it back', async () => {
    const input = await mount(B_NESTED);
    await swipe(input, 'b', false);
    expect(await input.getHTML()).toBe(FLAT);
  });

  test('the first item cannot nest (nothing to nest under)', async () => {
    const input = await mount(FLAT);
    await swipe(input, 'a', true);
    expect(await input.getHTML()).toBe(FLAT);
  });

  test('left on a top-level item leaves it in the list', async () => {
    const input = await mount(FLAT);
    await swipe(input, 'b', false);
    expect(await input.getHTML()).toBe(FLAT);
  });

  test('a plain paragraph is left alone', async () => {
    const html = '<html><p>x</p><ul><li>a</li><li>b</li></ul></html>';
    const input = await mount(html);
    await swipe(input, 'x', true);
    expect(await input.getHTML()).toBe(html);
  });

  test('a point off the line (below the text) does nothing', async () => {
    const input = await mount(FLAT);
    await swipe(input, 'b', true, 100);
    expect(await input.getHTML()).toBe(FLAT);
  });

  test('does not focus the editor (no keyboard while reading)', async () => {
    const input = await mount(FLAT);
    await swipe(input, 'b', true);
    const editable = container.querySelector('[contenteditable]');
    expect(document.activeElement).not.toBe(editable);
  });
});
