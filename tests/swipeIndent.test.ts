import { describe, expect, it } from './harness';
import { swipeIndentEnabled } from '../lib/notes/swipeIndent';

describe('swipeIndentEnabled', () => {
  it('is on for both phones, whatever the pointer', () => {
    expect(swipeIndentEnabled('ios', false)).toBe(true);
    expect(swipeIndentEnabled('android', false)).toBe(true);
  });

  it('is on for web only under a finger', () => {
    // A fast mouse drag-select must not nest the line under it.
    expect(swipeIndentEnabled('web', false)).toBe(false);
    expect(swipeIndentEnabled('web', true)).toBe(true);
  });
});
