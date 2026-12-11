import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DEFAULT_GET_ID_TIMEOUT_MS,
  IdentityError,
  CognitoGetIdProvider,
  identityIdFromIdToken,
  isValidIdentityId,
  ownPrefix,
} from './identity.ts';

const REGION = 'us-west-2';
const USER_POOL_ID = 'us-west-2_TestPool123';
const IDENTITY_POOL_ID = 'us-west-2:11111111-2222-3333-4444-555555555555';
const IDENTITY_ID = 'us-west-2:aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const OTHER_IDENTITY_ID = 'us-west-2:99999999-8888-7777-6666-555555555555';
const ISSUER = `https://cognito-idp.${REGION}.amazonaws.com/${USER_POOL_ID}`;

function base64url(value) {
  return Buffer.from(value, 'utf8').toString('base64url');
}

function makeToken(payload, header = { alg: 'RS256', typ: 'JWT' }) {
  return `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(payload))}.${base64url('signature')}`;
}

const validPayload = () => ({
  sub: '11111111-aaaa-bbbb-cccc-222222222222',
  aud: 'test-client-id',
  iss: ISSUER,
  token_use: 'id',
  exp: 4_102_444_800,
});

const validToken = () => makeToken(validPayload());

function jsonResponse(body, status = 200) {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/x-amz-json-1.1' },
  });
}

function providerWith(fetchImpl, extra = {}) {
  return new CognitoGetIdProvider({
    identityPoolId: IDENTITY_POOL_ID,
    userPoolId: USER_POOL_ID,
    region: REGION,
    fetch: fetchImpl,
    ...extra,
  });
}

function assertCode(error, code, messagePattern) {
  assert.ok(error instanceof IdentityError, `expected IdentityError, got ${String(error)}`);
  assert.equal(error.code, code);
  if (messagePattern) assert.match(error.message, messagePattern);
  return true;
}

test('identityIdFromIdToken extracts sub/aud/iss without verifying the signature', () => {
  const token = validToken();
  const claims = identityIdFromIdToken(token);
  assert.deepEqual(claims, {
    sub: validPayload().sub,
    aud: 'test-client-id',
    iss: ISSUER,
  });

  // Extraction is not authentication: a different signature still parses.
  const [header, payload] = token.split('.');
  const forged = `${header}.${payload}.${base64url('a-different-signature')}`;
  assert.deepEqual(identityIdFromIdToken(forged), claims);
});

test('identityIdFromIdToken rejects malformed JWT shapes and missing claims', () => {
  const invalidTokens = [
    null,
    undefined,
    42,
    '',
    'one.two',
    'one.two.three.four',
    'one..three',
    '!!!.@@@.###',
    'one.two.three',
    ` ${validToken()}`,
    `${validToken()} `,
  ];
  for (const token of invalidTokens) {
    assert.throws(() => identityIdFromIdToken(token), (error) =>
      assertCode(error, 'invalid-token'),
    );
  }

  const valid = validPayload();
  for (const claim of ['sub', 'aud', 'iss']) {
    const payload = { ...valid };
    delete payload[claim];
    assert.throws(
      () => identityIdFromIdToken(makeToken(payload)),
      (error) => assertCode(error, 'invalid-token', new RegExp(claim)),
    );
  }

  assert.throws(
    () => identityIdFromIdToken(makeToken({ ...valid, sub: '' })),
    (error) => assertCode(error, 'invalid-token', /sub/),
  );
  assert.throws(
    () => identityIdFromIdToken(makeToken({ ...valid, aud: ['client-a', 'client-b'] })),
    (error) => assertCode(error, 'invalid-token', /aud/),
  );
  assert.throws(
    () => identityIdFromIdToken(makeToken({ ...valid }, { typ: 'JWT' })),
    (error) => assertCode(error, 'invalid-token', /algorithm/),
  );
  assert.throws(
    () => identityIdFromIdToken(makeToken([valid.sub, valid.aud])),
    (error) => assertCode(error, 'invalid-token'),
  );
});

test('an access-token-shaped JWT is rejected for missing aud', () => {
  // Verified against the old app: GetId accepts the user ID token, while an
  // access token was rejected because it has no aud claim.
  const accessToken = makeToken({
    sub: validPayload().sub,
    iss: ISSUER,
    client_id: 'test-client-id',
    token_use: 'access',
    scope: 'openid',
  });
  assert.throws(
    () => identityIdFromIdToken(accessToken),
    (error) => assertCode(error, 'invalid-token', /aud/),
  );
});

test('isValidIdentityId accepts only canonical region:uuid values', () => {
  for (const id of [
    'us-west-2:12345678-1234-1234-1234-123456789012',
    'ap-northeast-1:aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
    'us-gov-west-1:00000000-0000-0000-0000-000000000000',
    IDENTITY_POOL_ID,
  ]) {
    assert.equal(isValidIdentityId(id), true, id);
  }

  for (const id of [
    '',
    'us-west-2',
    'us-west-2:',
    'us-west-2:12345678-1234-1234-1234-12345678901',
    'us-west-2:12345678-1234-1234-1234-1234567890123',
    'us-west-2:AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE',
    'US-WEST-2:aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
    'us-west-2:aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee:extra',
    '../us-west-2:aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
    'us-west-2:aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee\n',
    null,
    undefined,
    42,
    {},
  ]) {
    assert.equal(isValidIdentityId(id), false, String(id));
  }
});

test('CognitoGetIdProvider calls GetId with the ID token and returns only the identity id', async () => {
  const idToken = validToken();
  let captured;

  const provider = providerWith(async (url, init) => {
    captured = { url, init };
    return jsonResponse({ IdentityId: IDENTITY_ID, extra: 'ignored' });
  });

  const result = await provider.getIdentityId({ idToken });
  assert.equal(result, IDENTITY_ID);
  // Alias returns the same value, not a response envelope or caller owner.
  assert.equal(await provider.getId({ idToken }), IDENTITY_ID);

  assert.equal(captured.url, `https://cognito-identity.${REGION}.amazonaws.com/`);
  assert.equal(captured.init.method, 'POST');
  assert.equal(captured.init.headers['content-type'], 'application/x-amz-json-1.1');
  assert.equal(captured.init.headers['x-amz-target'], 'AWSCognitoIdentityService.GetId');
  assert.equal(captured.init.credentials, 'omit');
  assert.equal(captured.init.cache, 'no-store');
  assert.ok(captured.init.signal instanceof AbortSignal);

  const body = JSON.parse(captured.init.body);
  assert.deepEqual(body, {
    IdentityPoolId: IDENTITY_POOL_ID,
    Logins: {
      [`cognito-idp.${REGION}.amazonaws.com/${USER_POOL_ID}`]: idToken,
    },
  });
  assert.equal('IdentityId' in body, false);
  assert.equal('owner' in body, false);
});

test('a malformed identity id returned by GetId is rejected', async () => {
  for (const bad of [
    'not-an-identity',
    'us-west-2:not-a-uuid',
    'us-west-2:AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE',
    '../us-west-2:aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
    '',
    null,
    42,
  ]) {
    const provider = providerWith(async () => jsonResponse({ IdentityId: bad }));
    await assert.rejects(provider.getIdentityId({ idToken: validToken() }), (error) =>
      assertCode(error, 'invalid-identity', /malformed|valid Cognito identity/),
    );
  }
});

test('a non-ok GetId response throws a clear HTTP error', async () => {
  const provider = providerWith(async () =>
    jsonResponse(
      { __type: 'NotAuthorizedException', message: 'Invalid login token. Missing aud claim.' },
      400,
    ),
  );

  await assert.rejects(provider.getIdentityId({ idToken: validToken() }), (error) => {
    assertCode(error, 'http', /HTTP 400/);
    assert.equal(error.status, 400);
    assert.match(error.message, /Invalid login token/);
    return true;
  });

  const serverError = providerWith(async () => new Response('upstream failed', { status: 500 }));
  await assert.rejects(serverError.getIdentityId({ idToken: validToken() }), (error) => {
    assertCode(error, 'http', /HTTP 500/);
    assert.equal(error.status, 500);
    return true;
  });
});

test('invalid JSON, missing IdentityId, and network failures are clear errors', async () => {
  const invalidJson = providerWith(async () => new Response('not-json', { status: 200 }));
  await assert.rejects(invalidJson.getIdentityId({ idToken: validToken() }), (error) =>
    assertCode(error, 'invalid-response', /invalid JSON/),
  );

  const missing = providerWith(async () => jsonResponse({ IdentityId: undefined }));
  await assert.rejects(missing.getIdentityId({ idToken: validToken() }), (error) =>
    assertCode(error, 'invalid-response', /missing IdentityId/),
  );

  const network = providerWith(async () => {
    throw new TypeError('fetch failed');
  });
  await assert.rejects(network.getIdentityId({ idToken: validToken() }), (error) =>
    assertCode(error, 'network', /request failed/),
  );
});

test('GetId enforces its timeout', async () => {
  const provider = providerWith(
    (_url, init) =>
      new Promise((_, reject) => {
        init.signal.addEventListener('abort', () => {
          const error = new Error('aborted');
          error.name = 'AbortError';
          reject(error);
        });
      }),
    { timeoutMs: 5 },
  );

  await assert.rejects(provider.getIdentityId({ idToken: validToken() }), (error) =>
    assertCode(error, 'timeout', /timed out after 5 ms/),
  );
  assert.equal(DEFAULT_GET_ID_TIMEOUT_MS, 5_000);
});

test('invalid provider configuration is rejected before any request', () => {
  const base = {
    identityPoolId: IDENTITY_POOL_ID,
    userPoolId: USER_POOL_ID,
    region: REGION,
  };
  assert.throws(
    () => new CognitoGetIdProvider({ ...base, identityPoolId: 'bad' }),
    (error) => assertCode(error, 'invalid-config', /identityPoolId/),
  );
  assert.throws(
    () => new CognitoGetIdProvider({ ...base, identityPoolId: OTHER_IDENTITY_ID.replace(REGION, 'ap-northeast-1') }),
    (error) => assertCode(error, 'invalid-config', /configured region/),
  );
  assert.throws(
    () => new CognitoGetIdProvider({ ...base, userPoolId: 'ap-northeast-1_Other' }),
    (error) => assertCode(error, 'invalid-config', /userPoolId/),
  );
  assert.throws(
    () => new CognitoGetIdProvider({ ...base, region: 'not-a-region' }),
    (error) => assertCode(error, 'invalid-config', /region/),
  );
  assert.throws(
    () => new CognitoGetIdProvider({ ...base, timeoutMs: 0 }),
    (error) => assertCode(error, 'invalid-config', /timeoutMs/),
  );
  assert.throws(
    () => new CognitoGetIdProvider({ ...base, timeoutMs: 30_001 }),
    (error) => assertCode(error, 'invalid-config', /timeoutMs/),
  );
});

test('caller-supplied identity, owner, or sub cannot be passed to the provider', async () => {
  let calls = 0;
  const provider = providerWith(async () => {
    calls += 1;
    return jsonResponse({ IdentityId: IDENTITY_ID });
  });
  const idToken = validToken();

  await assert.rejects(
    provider.getIdentityId({ idToken, identityId: OTHER_IDENTITY_ID }),
    (error) => assertCode(error, 'invalid-token', /caller-supplied identityId/),
  );
  await assert.rejects(
    provider.getIdentityId({ idToken, owner: OTHER_IDENTITY_ID }),
    (error) => assertCode(error, 'invalid-token', /caller-supplied owner/),
  );
  await assert.rejects(
    provider.getIdentityId({ idToken, sub: 'another-user-sub' }),
    (error) => assertCode(error, 'invalid-token', /caller-supplied sub/),
  );

  // A malformed token is also rejected before any network call.
  await assert.rejects(provider.getIdentityId({ idToken: 'not-a-jwt' }), (error) =>
    assertCode(error, 'invalid-token'),
  );
  assert.equal(calls, 0);
});

test('ownPrefix builds owner-scoped prefixes without duplicating the identity', () => {
  assert.equal(ownPrefix(IDENTITY_ID, 'backup'), `backup/${IDENTITY_ID}/`);
  assert.equal(ownPrefix(IDENTITY_ID, 'backup/'), `backup/${IDENTITY_ID}/`);
  assert.equal(ownPrefix(IDENTITY_ID, 'share/exports'), `share/exports/${IDENTITY_ID}/`);
  assert.equal(
    ownPrefix(IDENTITY_ID, `backup/${IDENTITY_ID}`),
    `backup/${IDENTITY_ID}/`,
  );
  assert.equal(
    ownPrefix(IDENTITY_ID, `backup/${IDENTITY_ID}/`),
    `backup/${IDENTITY_ID}/`,
  );
});

test('ownPrefix rejects empty, traversal, malformed, and cross-user prefixes', () => {
  assert.throws(
    () => ownPrefix('attacker-supplied-owner', 'backup'),
    (error) => assertCode(error, 'invalid-identity'),
  );
  assert.throws(
    () => ownPrefix(IDENTITY_ID, ''),
    (error) => assertCode(error, 'invalid-prefix', /empty/),
  );
  assert.throws(
    () => ownPrefix(IDENTITY_ID, '///'),
    (error) => assertCode(error, 'invalid-prefix', /empty/),
  );
  assert.throws(
    () => ownPrefix(IDENTITY_ID, ' backup'),
    (error) => assertCode(error, 'invalid-prefix', /whitespace/),
  );
  assert.throws(
    () => ownPrefix(IDENTITY_ID, '../backup'),
    (error) => assertCode(error, 'invalid-prefix', /\.\./),
  );
  assert.throws(
    () => ownPrefix(IDENTITY_ID, 'backup/../../other'),
    (error) => assertCode(error, 'invalid-prefix', /\.\./),
  );
  assert.throws(
    () => ownPrefix(IDENTITY_ID, '/backup'),
    (error) => assertCode(error, 'invalid-prefix', /relative/),
  );
  assert.throws(
    () => ownPrefix(IDENTITY_ID, 's3://bucket/backup'),
    (error) => assertCode(error, 'invalid-prefix', /URL/),
  );
  assert.throws(
    () => ownPrefix(IDENTITY_ID, 'backup\\other'),
    (error) => assertCode(error, 'invalid-prefix', /backslash/),
  );
  assert.throws(
    () => ownPrefix(IDENTITY_ID, 'backup//other'),
    (error) => assertCode(error, 'invalid-prefix', /unsafe path segment/),
  );
});

test('a caller-supplied identity cannot select another user prefix', () => {
  // The server may pass only the GetId-resolved identity. A request body
  // value such as `owner=...` must never become the first argument.
  assert.throws(
    () => ownPrefix(IDENTITY_ID, `backup/${OTHER_IDENTITY_ID}/`),
    (error) => assertCode(error, 'invalid-prefix', /different Cognito identity/),
  );
  assert.throws(
    () => ownPrefix(IDENTITY_ID, `backup/${OTHER_IDENTITY_ID}/data`),
    (error) => assertCode(error, 'invalid-prefix', /different Cognito identity/),
  );
  assert.throws(
    () => ownPrefix(IDENTITY_ID, `backup/${IDENTITY_ID}/${OTHER_IDENTITY_ID}`),
    (error) => assertCode(error, 'invalid-prefix', /different Cognito identity/),
  );
});

test('the test suite uses a mocked fetch and never the network', async () => {
  const originalFetch = globalThis.fetch;
  let networkCalls = 0;
  globalThis.fetch = async () => {
    networkCalls += 1;
    throw new Error('network access is disabled in unit tests');
  };

  try {
    const provider = providerWith(async () => jsonResponse({ IdentityId: IDENTITY_ID }));
    assert.equal(await provider.getIdentityId({ idToken: validToken() }), IDENTITY_ID);
    assert.equal(networkCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});