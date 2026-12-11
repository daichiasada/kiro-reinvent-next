/**
 * Personal access tokens for the read-only MCP service (T-030).
 *
 * Token format: `rtm_` + 32 random bytes encoded as base64url (43 chars).
 * Only `SHA-256(token)` (lowercase hex) is persisted. The raw token is shown
 * once by the caller and is never written to McpStore, logs, or errors.
 *
 * This module uses Web Crypto (`globalThis.crypto`) and no Node-only import,
 * so the exact same code can later run inside a Lambda Function URL handler.
 */

import { isValidIdentityId } from '../shared/identity.ts';
import type { McpStore, McpTokenRecord } from './types.ts';

export const TOKEN_PREFIX = 'rtm_';
export const TOKEN_RANDOM_BYTES = 32;
/** base64url of 32 bytes without padding. */
export const TOKEN_BODY_CHARS = 43;
export const TOKEN_PATTERN = /^rtm_[A-Za-z0-9_-]{43}$/;
export const TOKEN_HASH_PATTERN = /^[0-9a-f]{64}$/;

const textEncoder = new TextEncoder();

/** Encode bytes as unpadded base64url without relying on Node Buffer. */
export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

/** Decode unpadded base64url. Throws on invalid input. */
export function base64UrlToBytes(value: string): Uint8Array {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]*$/.test(value)) {
    throw new Error('Invalid base64url value');
  }
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

/** True only for the canonical `rtm_` + 43 base64url chars shape. */
export function isTokenShape(token: unknown): token is string {
  return typeof token === 'string' && TOKEN_PATTERN.test(token);
}

/** True only for a lowercase SHA-256 hex digest. */
export function isTokenHash(value: unknown): value is string {
  return typeof value === 'string' && TOKEN_HASH_PATTERN.test(value);
}

/**
 * Generate a personal access token. `randomBytes` is injectable for
 * deterministic tests; production must use the Web Crypto default.
 */
export function generateToken(randomBytes?: Uint8Array): string {
  const bytes = randomBytes ?? globalThis.crypto.getRandomValues(new Uint8Array(TOKEN_RANDOM_BYTES));
  if (!(bytes instanceof Uint8Array) || bytes.length !== TOKEN_RANDOM_BYTES) {
    throw new Error(`A token requires exactly ${TOKEN_RANDOM_BYTES} random bytes`);
  }
  return `${TOKEN_PREFIX}${bytesToBase64Url(bytes)}`;
}

/** SHA-256 hash of a token, encoded as lowercase hex (64 chars). */
export async function hashToken(token: string): Promise<string> {
  if (typeof token !== 'string') throw new Error('Token must be a string');
  const digest = await globalThis.crypto.subtle.digest('SHA-256', textEncoder.encode(token));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export type TokenAuthFailureReason =
  | 'missing'
  | 'malformed'
  | 'invalid'
  | 'expired'
  | 'revoked'
  | 'invalid-record';

export type TokenAuthResult =
  | {
      ok: true;
      tokenHash: string;
      identityId: string;
      record: McpTokenRecord;
    }
  | {
      ok: false;
      reason: TokenAuthFailureReason;
      /** Safe message. Never contains the token. */
      message: string;
    };

function failure(reason: TokenAuthFailureReason, message: string): TokenAuthResult {
  return { ok: false, reason, message };
}

/**
 * Resolve a bearer token to its owner identity.
 *
 * The identity id comes *only* from the stored token row and is validated as
 * a canonical `region:uuid`. Expired, revoked, malformed, unknown, and
 * malformed-record tokens all fail closed. A successful lookup updates
 * `lastUsedAt`; it never returns or logs the raw token.
 */
export async function authenticateToken(
  store: McpStore,
  token: unknown,
  now: number = Date.now(),
): Promise<TokenAuthResult> {
  if (token === undefined || token === null || token === '') {
    return failure('missing', 'A bearer token is required');
  }
  if (!isTokenShape(token)) {
    return failure('malformed', 'The bearer token format is invalid');
  }
  if (!Number.isFinite(now)) {
    return failure('invalid-record', 'The server clock is invalid');
  }

  const tokenHash = await hashToken(token);
  const record = await store.getTokenByHash(tokenHash);
  if (!record) {
    return failure('invalid', 'The bearer token is not recognized');
  }
  if (!isTokenHash(record.tokenHash) || record.tokenHash !== tokenHash) {
    return failure('invalid-record', 'The token record is invalid');
  }
  if (!isValidIdentityId(record.identityId)) {
    // Fail closed: never use a malformed owner id as a storage key.
    return failure('invalid-record', 'The token owner identity is invalid');
  }
  if (!Number.isFinite(record.createdAt)) {
    return failure('invalid-record', 'The token record is invalid');
  }
  if (record.expiresAt !== null) {
    if (!Number.isFinite(record.expiresAt)) {
      return failure('invalid-record', 'The token expiry is invalid');
    }
    if (now >= record.expiresAt) {
      return failure('expired', 'The bearer token has expired');
    }
  }
  if (record.revoked !== false) {
    return failure('revoked', 'The bearer token has been revoked');
  }

  await store.touchToken(tokenHash, now);
  return { ok: true, tokenHash, identityId: record.identityId, record };
}