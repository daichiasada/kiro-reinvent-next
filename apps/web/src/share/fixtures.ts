// Synthetic, test/dev-only fixture map for old share-link compatibility.
// Nothing here is real user data. The v2 envelope points at the reserved
// `.invalid` host, and `createFixtureFetch` serves both the envelope and the
// payload in memory so the viewer makes no network request at all.
import v1 from '../../../../services/shared/fixtures/share/v1.json';
import v2 from '../../../../services/shared/fixtures/share/v2.json';
import v2Snapshot from '../../../../services/shared/fixtures/share/v2-snapshot.json';
import badMime from '../../../../services/shared/fixtures/share/bad-mime.json';
import photoOriginal from '../../../../services/shared/fixtures/share/photo-original.json';
import empty from '../../../../services/shared/fixtures/share/empty.json';
import corrupt from '../../../../services/shared/fixtures/share/corrupt.json?raw';
import type { ShareFetch } from './share-loader';

interface FixtureEntry {
  /** JSON response body for /share-api/<id>. */
  envelope?: unknown;
  /** Raw response body (used by the corrupt fixture). */
  envelopeText?: string;
  /** JSON body returned when the v2 envelope's URL is fetched. */
  payload?: unknown;
}

const FIXTURES: Record<string, FixtureEntry> = {
  v1: { envelope: v1 },
  v2: { envelope: v2, payload: v2Snapshot },
  corrupt: { envelopeText: corrupt },
  'bad-mime': { envelope: badMime },
  'photo-original': { envelope: photoOriginal },
  empty: { envelope: empty },
};

export const SHARE_FIXTURE_NAMES = Object.keys(FIXTURES);

export function isShareFixture(name: string): boolean {
  return Object.prototype.hasOwnProperty.call(FIXTURES, name);
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}

/**
 * Returns a fetch implementation that serves only the named fixture. Any
 * other URL gets a 404, which makes an accidental external request visible
 * instead of silently reaching the network.
 */
export function createFixtureFetch(name: string): ShareFetch {
  const entry = FIXTURES[name];
  return async (input) => {
    const url = requestUrl(input);
    if (!entry) return jsonResponse({ ok: false, error: 'not_found', message: 'fixture not found' }, 404);
    if (url.startsWith('/share-api/')) {
      if (entry.envelopeText !== undefined) {
        return new Response(entry.envelopeText, {
          status: 200,
          headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
        });
      }
      return jsonResponse(entry.envelope);
    }
    const envelope = entry.envelope as { url?: unknown } | undefined;
    if (entry.payload !== undefined && typeof envelope?.url === 'string' && url === envelope.url) {
      return jsonResponse(entry.payload);
    }
    return jsonResponse({ ok: false, error: 'not_found', message: 'fixture URL not found' }, 404);
  };
}
