import { logIssue } from './issueLog';

/**
 * Web: the browser's own events. See globalHandlers.ts for the rule. Errors
 * thrown while rendering are React's, not these -- they unmount the tree as
 * they always did.
 */
let installed = false;

export function installGlobalErrorHandlers(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('error', (event) => {
    logIssue('app:uncaught', 'Something failed unexpectedly', event.error ?? event.message);
  });
  window.addEventListener('unhandledrejection', (event) => {
    logIssue('app:uncaught', 'Something failed unexpectedly', event.reason);
    event.preventDefault();
  });
}
