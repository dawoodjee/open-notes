import { logIssue } from './issueLog';

/**
 * DEVELOPMENT ONLY: let a native view be registered twice under one name.
 *
 * Hot reload re-runs a changed module, and the vendored editor's spec module
 * (`codegenNativeComponent('EnrichedTextInputView', ...)`) registers its
 * native view as it runs. The second run hits React Native's
 * "Tried to register two views with the same name EnrichedTextInputView" --
 * reproduced 2026-12-08 by touching the spec file with a note open -- and the
 * editor stays broken until the app is restarted. Also seen after
 * `npm install` rewrote node_modules mid-session.
 *
 * The first registration is the real one and is untouched; a repeat of the
 * same name returns that name instead of throwing, which is exactly what a
 * re-run module needs (the native side never changed). Release builds never
 * re-run a module, so this installs nothing there.
 */
let installed = false;

export function allowDevViewReRegistration(): void {
  if (installed || typeof __DEV__ === 'undefined' || !__DEV__) return;
  installed = true;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const registry = require('react-native/Libraries/Renderer/shims/ReactNativeViewConfigRegistry') as {
      register: (name: string, callback: () => unknown) => string;
    };
    const original = registry.register;
    registry.register = (name, callback) => {
      try {
        return original(name, callback);
      } catch (err) {
        if (err instanceof Error && err.message.includes('Tried to register two views with the same name')) {
          return name;
        }
        throw err;
      }
    };
  } catch (err) {
    // React Native moved or froze the module: the guard is a development
    // convenience, so say so and carry on without it.
    logIssue('app:dev-view-registry', "Couldn't install the hot-reload guard for native views", err);
  }
}
