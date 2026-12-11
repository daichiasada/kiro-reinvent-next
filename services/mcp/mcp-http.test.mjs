import assert from 'node:assert/strict';
import test from 'node:test';

import { startMcpNodeAdapter } from './node-adapter.ts';
import { createSyntheticMcpStore } from './store.ts';

function rpc(id, method, params) {
  return { jsonrpc: '2.0', id, method, ...(params !== undefined ? { params } : {}) };
}

function headersFor(token) {
  return {
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
    authorization: `Bearer ${token}`,
  };
}

async function post(url, token, message) {
  return fetch(url, {
    method: 'POST',
    headers: headersFor(token),
    body: JSON.stringify(message),
  });
}

test('local HTTP adapter serves initialize, tools, and prompts on 127.0.0.1', async () => {
  const { store, tokens } = await createSyntheticMcpStore();
  const logs = [];
  const adapter = await startMcpNodeAdapter({
    store,
    rateLimit: false,
    logger: (line) => logs.push(line),
  });
  try {
    assert.match(adapter.url, /^http:\/\/127\.0\.0\.1:\d+$/);
    assert.ok(adapter.port > 0);

    const initialize = await post(
      adapter.url,
      tokens.a,
      rpc(1, 'initialize', {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'local-test', version: '1.0.0' },
      }),
    );
    assert.equal(initialize.status, 200);
    const initialized = await initialize.json();
    assert.equal(initialized.result.protocolVersion, '2025-06-18');
    assert.equal(initialized.result.serverInfo.name, 'reinvent-companion-readonly');
    assert.equal(initialize.headers.get('access-control-allow-origin'), null);

    const notification = await post(adapter.url, tokens.a, {
      jsonrpc: '2.0',
      method: 'notifications/initialized',
    });
    assert.equal(notification.status, 202);

    const toolsResponse = await post(adapter.url, tokens.a, rpc(2, 'tools/list'));
    assert.equal(toolsResponse.status, 200);
    const tools = await toolsResponse.json();
    assert.deepEqual(
      tools.result.tools.map((tool) => tool.name),
      [
        'get_backup_status',
        'list_days',
        'get_day',
        'search',
        'get_memo_report',
        'get_caption_run',
        'get_conversation',
        'get_markdown_summary',
      ],
    );
    assert.ok(tools.result.tools.every((tool) => tool.annotations.readOnlyHint === true));

    const callResponse = await post(
      adapter.url,
      tokens.a,
      rpc(3, 'tools/call', { name: 'get_backup_status', arguments: {} }),
    );
    assert.equal(callResponse.status, 200);
    const call = await callResponse.json();
    const payload = JSON.parse(call.result.content[0].text);
    assert.equal(payload.backupCreatedAt, '2026-12-04T09:00:00.000Z');
    assert.equal(payload.counts.entries, 4);

    const promptsResponse = await post(adapter.url, tokens.a, rpc(4, 'prompts/list'));
    assert.equal(promptsResponse.status, 200);
    const prompts = await promptsResponse.json();
    assert.equal(prompts.result.prompts[0].name, 'write_trip_report');

    const get = await fetch(adapter.url, { method: 'GET', headers: headersFor(tokens.a) });
    assert.equal(get.status, 405);
    assert.equal(get.headers.get('allow'), 'POST');
    assert.equal(get.headers.get('access-control-allow-origin'), null);

    const options = await fetch(adapter.url, {
      method: 'OPTIONS',
      headers: headersFor(tokens.a),
    });
    assert.equal(options.status, 405);
    assert.equal(options.headers.get('access-control-allow-origin'), null);

    const logText = logs.join('\n');
    assert.ok(!logText.includes(tokens.a), 'logs must not contain the token');
    assert.ok(!logText.includes('キーノート'), 'logs must not contain content');
    assert.ok(!logText.toLowerCase().includes('authorization'));
    assert.ok(!logText.includes('get_backup_status'), 'tool arguments must not be logged');
  } finally {
    await adapter.close();
  }
});

test('adapter rate limit is a small in-memory token bucket', async () => {
  const { store, tokens } = await createSyntheticMcpStore();
  const logs = [];
  const adapter = await startMcpNodeAdapter({
    store,
    rateLimit: { capacity: 2, refillPerSecond: 0.001 },
    logger: (line) => logs.push(line),
  });
  try {
    const first = await post(adapter.url, tokens.a, rpc(1, 'ping'));
    assert.equal(first.status, 200);
    const second = await post(adapter.url, tokens.a, rpc(2, 'ping'));
    assert.equal(second.status, 200);
    const third = await post(adapter.url, tokens.a, rpc(3, 'ping'));
    assert.equal(third.status, 429);
    assert.ok(Number(third.headers.get('retry-after')) >= 1);
    const body = await third.json();
    assert.equal(body.error.code, -32029);
    assert.equal(body.error.data.retryAfterSeconds >= 1, true);

    const logText = logs.join('\n');
    assert.ok(!logText.includes(tokens.a));
    assert.ok(!logText.includes('ping'));
  } finally {
    await adapter.close();
  }
});

test('adapter refuses to bind a public address', async () => {
  const { store } = await createSyntheticMcpStore();
  await assert.rejects(
    () => startMcpNodeAdapter({ store, host: '0.0.0.0', rateLimit: false }),
    /loopback/,
  );
});