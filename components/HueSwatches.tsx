import React from 'react';
import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native';

import { HUES, hueByKey, type HueKey } from '@/lib/notes/colourPalette';

/**
 * The highlight hue picker: Apple's five hues as round swatches.
 *
 * Apple's is a menu of names with a dot each (`macos-highlight-colour-menu.jpg`).
 * Swatches are the same choice in a shape that fits a thumb-width bar and both
 * popovers, with the name kept as the accessibility label. There is no "none":
 * Apple removes a highlight with the highlighter, and so does this app.
 *
 * Each swatch is a 44pt target around a 24pt dot. The current hue is ringed --
 * a different shape, not just a different shade, so it reads without colour.
 */
export function HueSwatches({ current, onPick }: { current: HueKey; onPick: (key: HueKey) => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      {HUES.map((h) => {
        const on = h.key === current;
        return (
          <Pressable
            key={h.key}
            onPress={() => onPick(h.key)}
            accessibilityRole="button"
            accessibilityLabel={`${h.label} highlight`}
            accessibilityState={{ selected: on }}
            style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
          >
            <View
              className={on ? 'border-foreground' : 'border-transparent'}
              style={{ width: 32, height: 32, borderRadius: 16, borderWidth: 2, padding: 2 }}
            >
              <View style={{ flex: 1, borderRadius: 12, backgroundColor: h.hex }} />
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * The "Highlight colour" button's glyph: a dot in the current hue, as Apple's
 * Aa panel draws it. Shaped like an icon component (it takes the `style` the
 * shared Icon passes) so IconButton can render it like any other glyph.
 */
function makeDot(key: HueKey) {
  const hex = hueByKey(key).hex;
  function HueDot({ style }: { style?: StyleProp<ViewStyle> }) {
    return (
      <View style={[style, { alignItems: 'center', justifyContent: 'center' }]}>
        <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: hex }} />
      </View>
    );
  }
  return HueDot;
}

/** One component per hue, made once, so the button never remounts its glyph. */
export const HUE_DOT: Record<HueKey, React.ComponentType<any>> = Object.fromEntries(
  HUES.map((h) => [h.key, makeDot(h.key)])
) as Record<HueKey, React.ComponentType<any>>;
