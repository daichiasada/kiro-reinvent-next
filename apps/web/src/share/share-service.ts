/**
 * Browser entry point for the T-032 share service.
 *
 * The interface and `LocalShareService` live in services/shared so they can
 * be unit-tested without a browser. The UI uses one lazily-created local
 * instance; production wiring will replace this binding with the backend
 * implementation of the same `ShareService` interface.
 *
 * T-056: the browser binding uses relative same-origin URLs and mirrors each
 * published snapshot into the local read-only store/relay so the separate
 * /share/ bundle can open it. Nothing here is a production security boundary.
 */

import {
  LocalShareService,
  type ShareService,
} from '../../../../services/shared/share-service';
import { syncLocalShares } from './local-share-store';

export * from '../../../../services/shared/share-service';

let singleton: ShareService | undefined;

function createBrowserShareService(): ShareService {
  return new LocalShareService({
    // Relative URLs keep share-doc validation strict (HTTPS or relative) and
    // make local links work on the same dev/preview origin.
    baseUrl: '/',
    onChange: async ({ shares }) => {
      await syncLocalShares(shares);
    },
  });
}

export function getShareService(): ShareService {
  singleton ??= createBrowserShareService();
  return singleton;
}

/** Test-only helper: replace the shared singleton with a fresh local mock. */
export function resetShareServiceForTests(): ShareService {
  singleton = createBrowserShareService();
  return singleton;
}