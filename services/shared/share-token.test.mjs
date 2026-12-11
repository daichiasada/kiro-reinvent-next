import assert from 'node:assert/strict';
import test from 'node:test';

import {
  SHARE_TOKEN_BODY_CHARS,
  SHARE_TOKEN_HASH_PATTERN,
  SHARE_TOKEN_PATTERN,
  SHARE_TOKEN_PREFIX,
  SHARE_TOKEN_RANDOM_BYTES,
  bytesToBase64Url,
  generateShareToken,
  hashShareToken,
  isShareTokenHash,
  isShareTokenShape,
  isShareTokenUsable,
  shareTokenState,
} from './share-token.ts';

const FIXED_BYTES = Uint8Array.from({ length: 32 }, (_, index) => index);
const EXPECTED_FIXED_TOKEN = `rts_${Buffer.from(FIXED_BYTES).toString('base64url')}`;

test('share token shape is rts_ plus 32 random bytes as unpadded base64url', () => {
  assert.equal(SHARE_TOKEN_PREFIX, 'rts_');
  assert.equal(SHARE_TOKEN_RANDOM_BYTES, 32);
  assert.equal(SHARE_TOKEN_BODY_CHARS, 43);
  assert.equal(generateShareToken(FIXED_BYTES), EXPECTED_FIXED_TOKEN);
  assert.equal(EXPECTED_FIXED_TOKEN.length, 4 + 43);
  assert.match(EXPECTED_FIXED_TOKEN, SHARE_TOKEN_PATTERN);
  assert.equal(isShareTokenShape(EXPECTED_FIXED_TOKEN), true);

  const random = generateShareToken();
  assert.match(random, SHARE_TOKEN_PATTERN);
  assert.notEqual(random, generateShareToken(), 'random tokens must not repeat');
  assert.equal(isShareTokenShape('rtm_0123456789012345678901234567890123456789012'), false);
  assert.equal(isShareTokenShape('rts_short'), false);
  assert.equal(isShareTokenShape('rts_!'.repeat(43)), false);
  assert.equal(isShareTokenShape(undefined), false);
});

test('base64url encoding is unpadded and URL-safe', () => {
  assert.equal(bytesToBase64Url(Uint8Array.from([251, 255, 191])), '-_-_');
  assert.equal(bytesToBase64Url(new Uint8Array(0)), '');
});

test('token generation rejects an injected wrong-sized secret', () => {
  assert.throws(() => generateShareToken(new Uint8Array(31)), /exactly 32 random bytes/);
  assert.throws(() => generateShareToken(new Uint8Array(33)), /exactly 32 random bytes/);
});

test('hashing is deterministic SHA-256 hex and never returns the raw token', async () => {
  const token = generateShareToken(FIXED_BYTES);
  const hash = await hashShareToken(token);
  assert.match(hash, SHARE_TOKEN_HASH_PATTERN);
  assert.equal(isShareTokenHash(hash), true);
  assert.equal(hash.length, 64);
  assert.equal(hash, await hashShareToken(token));
  assert.equal(hash.includes(token), false);
  assert.equal(hash.includes(SHARE_TOKEN_PREFIX), false);
  assert.notEqual(await hashShareToken(`${token}x`), hash);
  assert.equal(isShareTokenHash(hash.toUpperCase()), false);
  assert.equal(isShareTokenHash('not-a-hash'), false);
});

test('expiry and revocation state fail closed', () => {
  const now = Date.parse('2026-12-03T00:00:00.000Z');
  const active = { expiresAt: now + 1_000, revokedAt: null };
  assert.equal(shareTokenState(active, now), 'active');
  assert.equal(isShareTokenUsable(active, now), true);

  assert.equal(shareTokenState(active, now + 999), 'active');
  assert.equal(shareTokenState(active, now + 1_000), 'expired');
  assert.equal(isShareTokenUsable(active, now + 1_000), false);

  const revoked = { expiresAt: now + 100_000, revokedAt: now + 1 };
  assert.equal(shareTokenState(revoked, now + 2), 'revoked', 'revocation wins over expiry');
  assert.equal(isShareTokenUsable(revoked, now + 2), false);

  const noExpiry = { expiresAt: null, revokedAt: null };
  assert.equal(shareTokenState(noExpiry, now), 'active');
  assert.equal(shareTokenState({ expiresAt: Number.NaN, revokedAt: null }, now), 'expired');
});