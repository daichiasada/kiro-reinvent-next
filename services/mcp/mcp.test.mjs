import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DEFAULT_MAX_RESPONSE_BYTES,
  McpToolInputError,
  TOOL_DEFINITIONS,
  TOOL_NAMES,
  callTool,
} from './tools.ts';
import { McpPromptInputError, getPrompt, listPrompts } from './prompts.ts';
import {
  JSON_RPC_INVALID_PARAMS,
  JSON_RPC_METHOD_NOT_FOUND,
  JSON_RPC_PARSE_ERROR,
  JSON_RPC_UNAUTHORIZED,
  LATEST_MCP_PROTOCOL_VERSION,
  MCP_PROTOCOL_VERSIONS,
  createMcpRequestHandler,
} from './server.ts';
import {
  SYNTHETIC_IDENTITY_A,
  SYNTHETIC_IDENTITY_B,
  createSyntheticMcpStore,
} from './store.ts';
import {
  TOKEN_HASH_PATTERN,
  TOKEN_PATTERN,
  authenticateToken,
  generateToken,
  hashToken,
} from './tokens.ts';

const textEncoder = new TextEncoder();
const byteLength = (value) => textEncoder.encode(value).length;
const jsonText = (payload) => JSON.stringify(payload, null, 2);

function post(body, token, extraHeaders = {}) {
  const headers = {
    'content-type': 'application/json',
    ...extraHeaders,
  };
  if (token !== undefined) headers.authorization = `Bearer ${token}`;
  return {
    method: 'POST',
    headers,
    body: typeof body === 'string' ? body : JSON.stringify(body),
  };
}

function rpc(id, method, params) {
  return { jsonrpc: '2.0', id, method, ...(params !== undefined ? { params } : {}) };
}

function parse(response) {
  return response.body ? JSON.parse(response.body) : undefined;
}

async function toolCall(handler, token, name, args, id = 1) {
  const response = await handler(
    post(rpc(id, 'tools/call', { name, arguments: args }), token),
  );
  return { response, body: parse(response) };
}

function payloadOf(body) {
  assert.equal(body.error, undefined, JSON.stringify(body.error));
  assert.ok(body.result);
  assert.ok(Array.isArray(body.result.content));
  return JSON.parse(body.result.content[0].text);
}

const PRIVATE_MARKERS = [
  'photoOriginal',
  'takenPos',
  'preciseLocationTrail',
  'credentials',
  'internalApiKey',
  'internalKey',
  'SECRET-PHOTO-ORIGINAL',
  'SECRET-REPORT-API-KEY',
  'SECRET-CAPTION-CREDENTIAL',
  'SECRET-CONVERSATION-CREDENTIAL',
  'AKIA-SECRET',
  '36.1699',
  '-115.1398',
];

function assertNoPrivateMarkers(value) {
  const serialized = typeof value === 'string' ? value : JSON.stringify(value);
  for (const marker of PRIVATE_MARKERS) {
    assert.ok(!serialized.includes(marker), `leaked private marker: ${marker}`);
  }
}

test('token format is rtm_ + 32 random bytes base64url and only SHA-256 is stored', async () => {
  const token = generateToken();
  assert.match(token, TOKEN_PATTERN);
  assert.ok(token.startsWith('rtm_'));
  assert.equal(token.length, 47);
  assert.notEqual(token, generateToken());

  const deterministic = generateToken(new Uint8Array(32).fill(7));
  assert.equal(
    deterministic,
    `rtm_${Buffer.from(new Uint8Array(32).fill(7)).toString('base64url')}`,
  );

  const hash = await hashToken(token);
  assert.match(hash, TOKEN_HASH_PATTERN);
  assert.equal(hash, await hashToken(token));
  assert.ok(!hash.includes(token));

  const { store, tokens } = await createSyntheticMcpStore();
  const record = await store.getTokenByHash(await hashToken(tokens.a));
  assert.ok(record);
  assert.equal(record.tokenHash, await hashToken(tokens.a));
  assert.ok(!JSON.stringify(record).includes(tokens.a));
  assert.equal(record.lastUsedAt, null);
});

test('token authentication validates owner, expiry, revocation, and lastUsedAt', async () => {
  const now = Date.parse('2026-12-05T00:00:00.000Z');
  const { store, tokens, identities } = await createSyntheticMcpStore({ now });

  const ok = await authenticateToken(store, tokens.a, now);
  assert.equal(ok.ok, true);
  assert.equal(ok.identityId, SYNTHETIC_IDENTITY_A);
  assert.equal(ok.identityId, identities.a);
  const touched = await store.getTokenByHash(await hashToken(tokens.a));
  assert.equal(touched.lastUsedAt, now);

  const expired = await store.issueToken({
    identityId: identities.a,
    token: `rtm_${'c'.repeat(43)}`,
    expiresAt: now - 1,
  });
  const expiredResult = await authenticateToken(store, expired.token, now);
  assert.equal(expiredResult.ok, false);
  assert.equal(expiredResult.reason, 'expired');

  const revoked = await store.issueToken({
    identityId: identities.a,
    token: `rtm_${'d'.repeat(43)}`,
  });
  assert.equal(await store.revokeToken(revoked.record.tokenHash), true);
  const revokedResult = await authenticateToken(store, revoked.token, now);
  assert.equal(revokedResult.ok, false);
  assert.equal(revokedResult.reason, 'revoked');

  assert.equal((await authenticateToken(store, 'rtm_short', now)).reason, 'malformed');
  assert.equal(
    (await authenticateToken(store, `rtm_${'z'.repeat(43)}`, now)).reason,
    'invalid',
  );
  await assert.rejects(
    () => store.issueToken({ identityId: 'not-a-region-uuid' }),
    /region:uuid/,
  );
});

test('tool definitions are read-only draft-07 schemas with required arrays', () => {
  assert.deepEqual(
    TOOL_DEFINITIONS.map((tool) => tool.name),
    [...TOOL_NAMES],
  );
  for (const tool of TOOL_DEFINITIONS) {
    assert.equal(tool.inputSchema.$schema, 'http://json-schema.org/draft-07/schema#');
    assert.equal(tool.inputSchema.type, 'object');
    assert.equal(tool.inputSchema.additionalProperties, false);
    assert.ok(Array.isArray(tool.inputSchema.required), `${tool.name} required`);
    assert.equal(tool.annotations.readOnlyHint, true);
    const serialized = JSON.stringify(tool.inputSchema);
    assert.ok(!serialized.includes('identityId'));
    assert.ok(!serialized.includes('owner'));
  }
  const byName = Object.fromEntries(TOOL_DEFINITIONS.map((tool) => [tool.name, tool]));
  assert.deepEqual(byName.get_day.inputSchema.required, ['day']);
  assert.deepEqual(byName.search.inputSchema.required, ['query']);
  assert.deepEqual(byName.get_memo_report.inputSchema.required, ['id']);
  assert.deepEqual(byName.get_caption_run.inputSchema.required, ['id']);
  assert.deepEqual(byName.get_conversation.inputSchema.required, ['id']);
  assert.deepEqual(byName.get_backup_status.inputSchema.required, []);
});

test('every tool returns backupCreatedAt/counts and only safe fields', async () => {
  const { store, identities } = await createSyntheticMcpStore();
  const context = { store, identityId: identities.a };

  const status = await callTool(context, 'get_backup_status', {});
  assert.equal(status.isError, undefined);
  assert.equal(status.payload.backupCreatedAt, '2026-12-04T09:00:00.000Z');
  assert.deepEqual(status.payload.counts, {
    days: 2,
    reports: 2,
    entries: 4,
    photos: 1,
    captionRuns: 2,
    conversations: 2,
  });

  const days = await callTool(context, 'list_days', {});
  assert.deepEqual(
    days.payload.days.map((day) => day.day),
    ['2026-12-03', '2026-12-02'],
  );
  assert.equal(days.payload.nextCursor, null);

  const day = await callTool(context, 'get_day', { day: '2026-12-02' });
  assert.equal(day.payload.day, '2026-12-02');
  assert.equal(day.payload.nextCursor, null);
  const hidden = day.payload.items.find((item) => item.id === 'e-hidden-1');
  assert.equal(hidden.hidden, true);
  assert.equal(hidden.text, '非表示メモ');
  assert.ok(day.payload.items.some((item) => item.id === 'c-1'));
  assert.ok(day.payload.items.some((item) => item.id === 'conv-1'));
  assertNoPrivateMarkers(day.payload);

  const report = await callTool(context, 'get_memo_report', { id: 'r-keynote' });
  assert.equal(report.payload.report.title, 'キーノートメモ');
  assert.equal(report.payload.report.entryCount, 3);
  const photo = report.payload.report.entries.find((entry) => entry.id === 'e-photo-1');
  assert.equal(photo.hasPhoto, true);
  assert.equal(photo.caption, '会場の写真');
  assert.ok(report.payload.report.output.includes('Bedrock'));
  assertNoPrivateMarkers(report.payload);

  const caption = await callTool(context, 'get_caption_run', { id: 'c-1' });
  assert.equal(caption.payload.run.summary.overview, 'キーノートの要約');
  assert.equal(caption.payload.run.lineCount, 2);
  assert.equal(caption.payload.run.lines[0].ja, 're:Invent へようこそ');
  assertNoPrivateMarkers(caption.payload);

  const conversation = await callTool(context, 'get_conversation', { id: 'conv-1' });
  assert.equal(conversation.payload.conversation.partner, 'Example Partner');
  assert.equal(conversation.payload.conversation.items[1].translated, '会場はどこですか？');
  assertNoPrivateMarkers(conversation.payload);

  const markdown = await callTool(context, 'get_markdown_summary', {
    from: '2026-12-02',
    to: '2026-12-03',
  });
  assert.ok(markdown.payload.markdown.includes('# re:Invent 記録サマリー'));
  assert.ok(markdown.payload.markdown.includes('source: e-memo-1'));
  assert.ok(markdown.payload.markdown.includes('source: c-1'));
  assert.ok(markdown.payload.markdown.includes('[非表示]'));
  assertNoPrivateMarkers(markdown.payload);

  for (const payload of [
    status.payload,
    days.payload,
    day.payload,
    report.payload,
    caption.payload,
    conversation.payload,
    markdown.payload,
  ]) {
    assert.ok(typeof payload.backupCreatedAt === 'string');
    assert.ok(payload.counts && typeof payload.counts.entries === 'number');
  }
});

test('search only covers fields in the returned view and never crosses owners', async () => {
  const { store, identities, tokens } = await createSyntheticMcpStore();
  const contextA = { store, identityId: identities.a };

  const memo = await callTool(contextA, 'search', {
    query: 'キーノート',
    kinds: ['memo'],
  });
  assert.ok(memo.payload.results.some((result) => result.id === 'e-memo-1'));
  assert.ok(memo.payload.results.every((result) => result.kind === 'memo'));

  for (const query of ['SECRET-PHOTO-ORIGINAL', '36.1699', 'AKIA-SECRET', 'ユーザーB']) {
    const result = await callTool(contextA, 'search', { query });
    assert.equal(result.payload.resultCount, 0, query);
  }

  const hidden = await callTool(contextA, 'search', { query: '非表示メモ' });
  assert.equal(hidden.payload.resultCount, 1);
  assert.equal(hidden.payload.results[0].hidden, true);

  const crossOwner = await callTool(contextA, 'get_memo_report', { id: 'r-b-secret' });
  assert.equal(crossOwner.isError, true);
  assert.ok(!JSON.stringify(crossOwner).includes('Bだけの秘密メモ'));

  const contextB = { store, identityId: identities.b };
  const ownB = await callTool(contextB, 'get_memo_report', { id: 'r-b-secret' });
  assert.equal(ownB.isError, undefined);
  assert.ok(JSON.stringify(ownB.payload).includes('Bだけの秘密メモ'));

  const searchB = await callTool(contextB, 'search', { query: 'ユーザーB' });
  assert.ok(searchB.payload.results.some((result) => result.id === 'r-b-secret'));

  // A's token cannot be combined with B's identity: tool args have no owner.
  await assert.rejects(
    () => callTool(contextA, 'get_day', { day: '2026-12-02', identityId: identities.b }),
    McpToolInputError,
  );
  assert.ok(tokens.a !== tokens.b);
});

test('tool responses respect a small byte cap and paginate with nextCursor', async () => {
  const { store, identities, tokens } = await createSyntheticMcpStore();
  const handler = createMcpRequestHandler({
    store,
    maxResponseBytes: 900,
  });

  const first = await toolCall(handler, tokens.a, 'get_day', { day: '2026-12-02' });
  const firstPayload = payloadOf(first.body);
  assert.ok(byteLength(first.body.result.content[0].text) <= 900);
  assert.ok(firstPayload.nextCursor);
  assert.ok(firstPayload.items.length > 0);

  const second = await toolCall(handler, tokens.a, 'get_day', {
    day: '2026-12-02',
    cursor: firstPayload.nextCursor,
  });
  const secondPayload = payloadOf(second.body);
  assert.ok(byteLength(second.body.result.content[0].text) <= 900);
  assert.ok(secondPayload.items.length > 0);
  assert.notDeepEqual(
    firstPayload.items.map((item) => item.id),
    secondPayload.items.map((item) => item.id),
  );

  const badCursor = await toolCall(handler, tokens.a, 'get_day', {
    day: '2026-12-02',
    cursor: '!!!',
  });
  assert.equal(badCursor.body.error.code, JSON_RPC_INVALID_PARAMS);

  // Markdown is paged by character offset; concatenating pages reproduces it.
  const full = await toolCall(
    createMcpRequestHandler({ store }),
    tokens.a,
    'get_markdown_summary',
    {},
  );
  const fullText = payloadOf(full.body).markdown;
  const tinyHandler = createMcpRequestHandler({ store, maxResponseBytes: 500 });
  let cursor;
  let combined = '';
  let pages = 0;
  do {
    const page = await toolCall(tinyHandler, tokens.a, 'get_markdown_summary', {
      ...(cursor ? { cursor } : {}),
    });
    const payload = payloadOf(page.body);
    assert.ok(byteLength(page.body.result.content[0].text) <= 500);
    combined += payload.markdown;
    cursor = payload.nextCursor;
    pages += 1;
    assert.ok(pages < 50, 'pagination must make progress');
  } while (cursor);
  assert.equal(combined, fullText);
});

test('initialize negotiates protocol versions and notifications/ping work', async () => {
  const { store, tokens } = await createSyntheticMcpStore();
  const handler = createMcpRequestHandler({ store });

  for (const version of MCP_PROTOCOL_VERSIONS) {
    const response = await handler(
      post(
        rpc(1, 'initialize', {
          protocolVersion: version,
          capabilities: {},
          clientInfo: { name: 'test', version: '1' },
        }),
        tokens.a,
      ),
    );
    const body = parse(response);
    assert.equal(response.status, 200);
    assert.equal(body.result.protocolVersion, version);
    assert.equal(body.result.serverInfo.name, 'reinvent-companion-readonly');
    assert.ok(body.result.capabilities.tools);
    assert.ok(body.result.capabilities.prompts);
    assert.equal(response.headers['access-control-allow-origin'], undefined);
  }

  const unknown = await handler(
    post(
      rpc(2, 'initialize', {
        protocolVersion: '1999-01-01',
        capabilities: {},
        clientInfo: { name: 'test', version: '1' },
      }),
      tokens.a,
    ),
  );
  assert.equal(parse(unknown).result.protocolVersion, LATEST_MCP_PROTOCOL_VERSION);

  const notification = await handler(
    post({ jsonrpc: '2.0', method: 'notifications/initialized' }, tokens.a),
  );
  assert.equal(notification.status, 202);
  assert.equal(notification.body, undefined);

  const ping = await handler(post(rpc(3, 'ping'), tokens.a));
  assert.deepEqual(parse(ping).result, {});

  const get = await handler({ method: 'GET', headers: {} });
  assert.equal(get.status, 405);
  assert.equal(get.headers.allow, 'POST');
  assert.equal(get.headers['access-control-allow-origin'], undefined);

  const options = await handler({ method: 'OPTIONS', headers: {} });
  assert.equal(options.status, 405);
  assert.equal(options.headers['access-control-allow-origin'], undefined);
});

test('authentication failures are JSON-RPC errors and never echo the token', async () => {
  const now = Date.parse('2026-12-05T00:00:00.000Z');
  const { store, tokens, identities } = await createSyntheticMcpStore({ now });
  const handler = createMcpRequestHandler({ store });
  const request = rpc(1, 'tools/list');

  const missing = await handler({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(request) });
  assert.equal(missing.status, 401);
  assert.equal(parse(missing).error.code, JSON_RPC_UNAUTHORIZED);
  assert.equal(parse(missing).error.data.reason, 'missing');

  const badToken = `rtm_${'q'.repeat(43)}`;
  const invalid = await handler(post(request, badToken));
  assert.equal(invalid.status, 401);
  assert.equal(parse(invalid).error.data.reason, 'invalid');
  assert.ok(!invalid.body.includes(badToken));

  const expired = await store.issueToken({
    identityId: identities.a,
    token: `rtm_${'e'.repeat(43)}`,
    expiresAt: now - 1,
  });
  const expiredResponse = await handler(post(request, expired.token));
  assert.equal(expiredResponse.status, 401);
  assert.equal(parse(expiredResponse).error.data.reason, 'expired');
  assert.ok(!expiredResponse.body.includes(expired.token));

  const revoked = await store.issueToken({
    identityId: identities.a,
    token: `rtm_${'f'.repeat(43)}`,
    revoked: true,
  });
  const revokedResponse = await handler(post(request, revoked.token));
  assert.equal(revokedResponse.status, 401);
  assert.equal(parse(revokedResponse).error.data.reason, 'revoked');

  const malformedHeader = await handler({
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Basic abc' },
    body: JSON.stringify(request),
  });
  assert.equal(malformedHeader.status, 401);
  assert.equal(parse(malformedHeader).error.data.reason, 'malformed');
});

test('JSON-RPC errors cover parse, method, tool, argument, and size failures', async () => {
  const { store, tokens } = await createSyntheticMcpStore();
  const handler = createMcpRequestHandler({ store });

  const invalidJson = await handler(post('{', tokens.a));
  assert.equal(invalidJson.status, 400);
  assert.equal(parse(invalidJson).error.code, JSON_RPC_PARSE_ERROR);

  const unknownMethod = await handler(post(rpc(1, 'no/such'), tokens.a));
  assert.equal(parse(unknownMethod).error.code, JSON_RPC_METHOD_NOT_FOUND);

  const unknownTool = await toolCall(handler, tokens.a, 'no_such_tool', {});
  assert.equal(unknownTool.body.error.code, JSON_RPC_INVALID_PARAMS);
  assert.match(unknownTool.body.error.message, /Unknown tool/);

  const missingDay = await toolCall(handler, tokens.a, 'get_day', {});
  assert.equal(missingDay.body.error.code, JSON_RPC_INVALID_PARAMS);

  const badDay = await toolCall(handler, tokens.a, 'get_day', { day: '2026-02-30' });
  assert.equal(badDay.body.error.code, JSON_RPC_INVALID_PARAMS);

  const ownerInjection = await toolCall(handler, tokens.a, 'get_day', {
    day: '2026-12-02',
    identityId: SYNTHETIC_IDENTITY_B,
  });
  assert.equal(ownerInjection.body.error.code, JSON_RPC_INVALID_PARAMS);
  assert.match(ownerInjection.body.error.message, /Unknown argument/);

  const oversizedQuery = await toolCall(handler, tokens.a, 'search', {
    query: 'x'.repeat(501),
  });
  assert.equal(oversizedQuery.body.error.code, JSON_RPC_INVALID_PARAMS);

  const badRange = await toolCall(handler, tokens.a, 'get_markdown_summary', {
    from: '2026-12-04',
    to: '2026-12-01',
  });
  assert.equal(badRange.body.error.code, JSON_RPC_INVALID_PARAMS);

  const wrongType = await handler({
    method: 'POST',
    headers: { 'content-type': 'text/plain', authorization: `Bearer ${tokens.a}` },
    body: JSON.stringify(rpc(1, 'ping')),
  });
  assert.equal(wrongType.status, 415);

  const tinyHandler = createMcpRequestHandler({ store, maxRequestBodyBytes: 64 });
  const tooLarge = await tinyHandler(
    post(rpc(1, 'search', { query: 'x'.repeat(200) }), tokens.a),
  );
  assert.equal(tooLarge.status, 413);
});

test('write_trip_report prompt is listed and instructs Japanese cited reporting', () => {
  const prompts = listPrompts();
  assert.equal(prompts.prompts.length, 1);
  assert.equal(prompts.prompts[0].name, 'write_trip_report');
  assert.ok(prompts.prompts[0].arguments.some((arg) => arg.name === 'from'));

  const prompt = getPrompt('write_trip_report', {
    from: '2026-12-02',
    to: '2026-12-03',
  });
  const text = prompt.messages[0].content.text;
  assert.equal(prompt.messages[0].role, 'user');
  assert.ok(text.includes('日本語'));
  assert.ok(text.includes('get_backup_status'));
  assert.ok(text.includes('list_days'));
  assert.ok(text.includes('get_day'));
  assert.ok(text.includes('get_memo_report'));
  assert.ok(text.includes('get_caption_run'));
  assert.ok(text.includes('get_conversation'));
  assert.ok(text.includes('get_markdown_summary'));
  assert.ok(text.includes('出典'));
  assert.ok(text.includes('2026-12-02'));
  assert.throws(() => getPrompt('write_trip_report', { owner: 'x' }), McpPromptInputError);
  assert.throws(() => getPrompt('unknown_prompt'), McpPromptInputError);
});

test('prompts/list and prompts/get work over the protocol', async () => {
  const { store, tokens } = await createSyntheticMcpStore();
  const handler = createMcpRequestHandler({ store });

  const list = await handler(post(rpc(1, 'prompts/list'), tokens.a));
  assert.equal(parse(list).result.prompts[0].name, 'write_trip_report');

  const get = await handler(
    post(
      rpc(2, 'prompts/get', {
        name: 'write_trip_report',
        arguments: { from: '2026-12-02' },
      }),
      tokens.a,
    ),
  );
  assert.ok(parse(get).result.messages[0].content.text.includes('出典'));

  const unknown = await handler(
    post(rpc(3, 'prompts/get', { name: 'unknown', arguments: {} }), tokens.a),
  );
  assert.equal(parse(unknown).error.code, JSON_RPC_INVALID_PARAMS);
});

test('the tool list is exactly the read-only T-030 surface', () => {
  assert.deepEqual([...TOOL_NAMES], [
    'get_backup_status',
    'list_days',
    'get_day',
    'search',
    'get_memo_report',
    'get_caption_run',
    'get_conversation',
    'get_markdown_summary',
  ]);
  assert.equal(DEFAULT_MAX_RESPONSE_BYTES, 64 * 1024);
  assert.ok(jsonText({ 日本語: 'ok' }).includes('日本語'));
});