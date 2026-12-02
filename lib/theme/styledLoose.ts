import type React from 'react';
import { styled } from 'nativewind';

/**
 * nativewind's `styled()`, with its result typed by the caller.
 *
 * WHY. Since Expo SDK 55 (React 19.2 types, Reanimated 4.2), calling
 * nativewind 5.0.0-preview.4's `styled()` on a Reanimated animated component
 * makes TypeScript build a union it gives up on: "Expression produces a union
 * type that is too complex to represent" (TS2590). Typing the input more
 * narrowly does not help -- the blow-up is inside `styled`'s own signature.
 *
 * The runtime call is exactly `styled(component, mapping)`; only the type of
 * what comes back is spelled out, as `P` plus `className`. The generated
 * Gluestack components that wrap animated views use this instead of `styled`.
 *
 * The upstream fix is nativewind 5's release candidate, which needs
 * react-native-css 4 -- a styling-engine upgrade not taken as part of the SDK
 * bump. When that lands, these call sites can go back to plain `styled`.
 */
export function styledLoose<P extends object>(
  component: unknown,
  mapping: { className: 'style' }
): React.ComponentType<P & { className?: string }> {
  const untyped = styled as unknown as (
    c: unknown,
    m: { className: 'style' }
  ) => React.ComponentType<P & { className?: string }>;
  return untyped(component, mapping);
}
