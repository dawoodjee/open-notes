import { logIssue } from './issueLog';

/**
 * The safety net under every guard: whatever still escapes lands in the issue
 * log as `app:uncaught` instead of a red screen or a LogBox toast.
 *
 * Errors: React Native's global handler. Every error that reaches it is
 * logged and swallowed, fatal or not (Decisions Log, 2026-12-08). React Native
 * calls an error thrown in ANY timer or callback "fatal" -- measured on both
 * devices -- so passing fatals on would have crashed a release build on
 * exactly the errors this exists to catch. The accepted cost: an error while
 * drawing can leave a blank or stuck screen until the app is restarted, with
 * no crash report; its row in Issues is what is left to read.
 *
 * Promise rejections nobody caught: Hermes' rejection tracker. React Native
 * installs one in development only (it is what printed "Possible unhandled
 * promise rejection"); this replaces it in every build.
 */
interface ErrorUtilsShape {
  setGlobalHandler(handler: (error: unknown, isFatal?: boolean) => void): void;
}
interface HermesShape {
  enablePromiseRejectionTracker?: (options: {
    allRejections: boolean;
    onUnhandled: (id: number, rejection: unknown) => void;
    onHandled: (id: number) => void;
  }) => void;
}

let installed = false;

export function installGlobalErrorHandlers(): void {
  if (installed) return;
  installed = true;
  const g = globalThis as unknown as { ErrorUtils?: ErrorUtilsShape; HermesInternal?: HermesShape };

  const errorUtils = g.ErrorUtils;
  if (errorUtils) {
    errorUtils.setGlobalHandler((error) => {
      logIssue('app:uncaught', 'Something failed unexpectedly', error);
    });
  }

  g.HermesInternal?.enablePromiseRejectionTracker?.({
    allRejections: true,
    onUnhandled: (_id, rejection) => logIssue('app:uncaught', 'Something failed unexpectedly', rejection),
    onHandled: () => {},
  });
}
