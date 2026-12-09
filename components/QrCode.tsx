import React, { useMemo } from 'react';
import Svg, { Path, Rect } from 'react-native-svg';
import createQr from 'qrcode-generator';

/**
 * A QR code drawn with react-native-svg, which the app already ships.
 *
 * The encoder only computes the grid of dark and light modules; this turns the
 * dark ones into one SVG path (a single path rather than hundreds of Rects,
 * which is what keeps it cheap to render).
 *
 * Always dark on light, whatever the theme. Camera decoders expect that
 * polarity, and an inverted code in dark mode is a common reason a scan
 * silently fails. The four-module white margin ("quiet zone") is part of the
 * QR standard for the same reason.
 */
export function QrCode({ value, size }: { value: string; size: number }) {
  const { path, extent } = useMemo(() => {
    // Type 0 = smallest version that fits; 'M' recovers from ~15% damage,
    // plenty for a code shown on a screen.
    const qr = createQr(0, 'M');
    qr.addData(value);
    qr.make();
    const count = qr.getModuleCount();
    const quiet = 4;
    let d = '';
    for (let row = 0; row < count; row++) {
      for (let col = 0; col < count; col++) {
        if (qr.isDark(row, col)) d += `M${col + quiet} ${row + quiet}h1v1h-1z`;
      }
    }
    return { path: d, extent: count + quiet * 2 };
  }, [value]);

  return (
    <Svg width={size} height={size} viewBox={`0 0 ${extent} ${extent}`} accessibilityLabel="Link code">
      <Rect width={extent} height={extent} fill="#ffffff" />
      <Path d={path} fill="#000000" />
    </Svg>
  );
}
