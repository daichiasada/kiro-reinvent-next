/**
 * T-032: AI access tokens for owner-created share links.
 *
 * This is intentionally separate from the MCP token module (T-030, `rtm_`).
 * Share-link AI tokens use the `rts_` prefix so a leaked value can be
 * recognised and so the two token populations can never be confused.
 *
 * Format: `rts_` + 32 random bytes encoded as unpadded base64url (43 chars).
 * Only `SHA-256(token)` (lowercase hex) is persisted. The raw token is
 * returned exactly once by the caller and must never be written to storage,
 * logs, URLs, or DOM outside the one-time reveal.
 *
 * Pure TypeScript: Web Crypto only, no Node-only imports, no network.
 */

export const SHARE_TOKEN_PREFIX = 'rts_';
export const SHARE_TOKEN_RANDOM_BYTES = 32;
/** base64url of 32 bytes without padding. */
export const SHARE_TOKEN_BODY_CHARS = 43;
export const SHARE_TOKEN_PATTERN = /^rts_[A-Za-z0-9_-]{43}$/;
export const SHARE_TOKEN_HASH_PATTERN = /^[0-9a-f]{64}$/;

const textEncoder = new TextEncoder();

/** Encode bytes as unpadded base64url without relying on Node Buffer. */
export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

/** True only for the canonical `rts_` + 43 base64url chars shape. */
export function isShareTokenShape(token: unknown): token is string {
  return typeof token === 'string' && SHARE_TOKEN_PATTERN.test(token);
}

/** True only for a lowercase SHA-256 hex digest. */
export function isShareTokenHash(value: unknown): value is string {
  return typeof value === 'string' && SHARE_TOKEN_HASH_PATTERN.test(value);
}

/**
 * Generate a share AI token. `randomBytes` is injectable for deterministic
 * tests; production uses the Web Crypto default.
 */
export function generateShareToken(randomBytes?: Uint8Array): string {
  const bytes =
    randomBytes ?? globalThis.crypto.getRandomValues(new Uint8Array(SHARE_TOKEN_RANDOM_BYTES));
  if (!(bytes instanceof Uint8Array) || bytes.length !== SHARE_TOKEN_RANDOM_BYTES) {
    throw new Error(`A share token requires exactly ${SHARE_TOKEN_RANDOM_BYTES} random bytes`);
  }
  return `${SHARE_TOKEN_PREFIX}${bytesToBase64Url(bytes)}`;
}

/** SHA-256 hash of a token, encoded as lowercase hex (64 chars). */
export async function hashShareToken(token: string): Promise<string> {
  if (typeof token !== 'string') throw new Error('Share token must be a string');
  const digest = await globalThis.crypto.subtle.digest('SHA-256', textEncoder.encode(token));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join(
    '',
  );
}

export type ShareTokenLifecycleState = 'active' | 'expired' | 'revoked';

export interface ShareTokenLifecycle {
  /** Epoch milliseconds, or null for no expiry. */
  expiresAt: number | null;
  /** Epoch milliseconds, or null while not revoked. */
  revokedAt: number | null;
}

/**
 * Resolve the lifecycle state of a stored token. Revocation wins over
 * expiry. A malformed non-null expiry fails closed as `expired`.
 */
export function shareTokenState(
  record: ShareTokenLifecycle,
  now: number = Date.now(),
): ShareTokenLifecycleState {
  if (record.revokedAt !== null) return 'revoked';
  if (record.expiresAt !== null) {
    if (!Number.isFinite(record.expiresAt) || now >= record.expiresAt) return 'expired';
  }
  return 'active';
}

/** True only while the token is neither revoked nor expired. */
export function isShareTokenUsable(
  record: ShareTokenLifecycle,
  now: number = Date.now(),
): boolean {
  return shareTokenState(record, now) === 'active';
}