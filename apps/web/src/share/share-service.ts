/**
 * Browser entry point for the T-032 share service.
 *
 * The interface and `LocalShareService` live in services/shared so they can
 * be unit-tested without a browser. The UI uses one lazily-created local
 * instance; production wiring will replace this binding with the backend
 * implementation of the same `ShareService` interface.
 */

import {
  LocalShareService,
  type ShareService,
} from '../../../../services/shared/share-service';

export * from '../../../../services/shared/share-service';

let singleton: ShareService | undefined;

export function getShareService(): ShareService {
  singleton ??= new LocalShareService();
  return singleton;
}

/** Test-only helper: replace the shared singleton with a fresh local mock. */
export function resetShareServiceForTests(): ShareService {
  singleton = new LocalShareService();
  return singleton;
}