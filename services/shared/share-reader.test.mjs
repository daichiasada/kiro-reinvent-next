import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  MAX_SHARE_ITEMS,
  MAX_SHARE_PHOTO_CHARS,
  MAX_SHARE_PHOTO_TOTAL_CHARS,
  SHARE_DEFAULT_TITLE,
  SHARE_EXPORT_SCHEMA,
  SHARE_EXPORT_VERSION,
  isSafePhotoDataUrl,
  parseShareEnvelope,
  parseShareSnapshot,
  photoDataUrlProblem,
  shareDayKey,
} from './share-reader.ts';

const fixtureUrl = (name) => new URL(`./fixtures/share/${name}`, import.meta.url);
const readFixture = (name) => readFileSync(fixtureUrl(name), 'utf8');
const loadFixture = (name) => JSON.parse(readFixture(name));

const at = (iso) => Date.parse(iso);
const DAY1 = at('2026-12-01T17:00:00Z');

function item(overrides = {}) {
  return {
    id: 'item:1',
    kind: 'memo',
    start: DAY1,
    end: DAY1,
    status: 'confirmed',
    title: 'memo',
    evidence: [],
    ...overrides,
  };
}

function exportFile(items, extra = {}) {
  return {
    app: 're:Translate',
    schema: SHARE_EXPORT_SCHEMA,
    version: SHARE_EXPORT_VERSION,
    exportedAt: '2026-12-03T08:00:00.000Z',
    timezone: 'America/Los_Angeles',
    items,
    ...extra,
  };
}

function envelopeWith(items, extra = {}) {
  return { ok: true, data: exportFile(items, extra) };
}

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

function unwrap(result) {
  assert.equal(result.ok, true, result.ok ? '' : `${result.code}: ${result.reason}`);
  return result.snapshot;
}

test('v1 envelope parses the old ExportFile, photos, metadata and unknown keys', () => {
  const result = parseShareEnvelope(loadFixture('v1.json'));
  const snapshot = unwrap(result);

  assert.equal(result.source, 'v1');
  assert.equal(snapshot.source, 'v1');
  assert.equal(snapshot.schema, SHARE_EXPORT_SCHEMA);
  assert.equal(snapshot.version, SHARE_EXPORT_VERSION);
  assert.deepEqual(
    snapshot.items.map((entry) => entry.kind),
    ['session', 'memo', 'stay', 'photo'],
  );
  assert.equal(snapshot.reference, null);
  assert.equal(snapshot.photos['photo:1'], snapshot.items.find((entry) => entry.id === 'photo:1').photo);
  assert.match(snapshot.photos['photo:1'], /^data:image\/jpeg;base64,/);

  // Unknown top-level and item fields are dropped, not carried through.
  assert.equal('futureField' in snapshot, false);
  assert.equal('futureItemField' in snapshot.items[1], false);

  assert.equal(snapshot.metadata.title, '');
  assert.equal(snapshot.metadata.description, '');
  assert.equal(snapshot.metadata.publishedAt, '2026-12-03T08:00:00.000Z');
  assert.deepEqual(snapshot.metadata.period, { from: '2026-12-01', to: '2026-12-01' });
  assert.deepEqual(snapshot.metadata.categories, {
    sessions: true,
    photos: true,
    memos: true,
    summaries: false,
    places: true,
    history: false,
    captionText: false,
  });
  assert.deepEqual(snapshot.metadata.index, []);
  assert.deepEqual(snapshot.metadata.summaries, []);
  assert.equal(SHARE_DEFAULT_TITLE, '共有されたタイムライン');
});

test('v2 envelope yields a safe URL and the payload yields title/categories/index/two days', () => {
  const envelope = parseShareEnvelope(loadFixture('v2.json'));
  assert.deepEqual(envelope, {
    ok: true,
    source: 'v2',
    url: 'https://share-fixtures.invalid/v2-snapshot.json',
  });

  const snapshot = unwrap(parseShareSnapshot(loadFixture('v2-snapshot.json'), { source: 'v2' }));
  assert.equal(snapshot.source, 'v2');
  assert.equal(snapshot.reference.v, 2);
  assert.equal(snapshot.metadata.title, 'Example re:Invent 2026 共有');
  assert.match(snapshot.metadata.description, /合成データ/);
  assert.equal(snapshot.metadata.publishedAt, '2026-12-04T09:00:00.000Z');
  assert.deepEqual(snapshot.metadata.period, { from: '2026-12-01', to: '2026-12-02' });
  assert.equal(snapshot.metadata.categories.sessions, true);
  assert.equal(snapshot.metadata.categories.places, true);
  assert.equal(snapshot.metadata.categories.history, false);
  assert.equal(snapshot.metadata.summaries.length, 1);
  assert.equal(snapshot.metadata.summaries[0].overview, '基調講演の合成要約です。');
  assert.deepEqual(snapshot.metadata.index, [
    { id: '00000000-0000-4000-8000-0000000000c1', title: '1日目の記録' },
    { id: '00000000-0000-4000-8000-0000000000c2' },
    {
      id: '00000000-0000-4000-8000-0000000000c3',
      title: '3日目の記録',
      url: 'https://share-fixtures.invalid/c3',
    },
  ]);
  assert.equal('futureReferenceField' in snapshot.reference, false);
  assert.equal(shareDayKey(snapshot.items[0].start), '2026-12-01');
  assert.equal(shareDayKey(snapshot.items[3].start), '2026-12-02');
});

test('corrupt fixture is rejected with a reason', () => {
  const result = parseShareEnvelope(readFixture('corrupt.json'));
  assert.equal(result.ok, false);
  assert.equal(result.code, 'invalid-json');
  assert.match(result.reason, /JSON/);
});

test('photo data URLs allow only jpeg/png/webp and reject malformed payloads', () => {
  const valid = [
    'data:image/jpeg;base64,AAAA',
    'data:image/png;base64,iVBORw0KGgo=',
    'data:image/webp;base64,UklGRiIAAABXRUJQVlA4',
  ];
  for (const value of valid) {
    assert.equal(isSafePhotoDataUrl(value), true, value);
    assert.equal(photoDataUrlProblem(value), undefined, value);
  }
  const invalid = [
    'data:image/svg+xml;base64,PHN2Zy8+',
    'data:image/gif;base64,R0lGODlhAQABAIAAAAUEBAAAACwAAAAAAQABAAACAkQBADs=',
    'data:text/html;base64,PGI+Ym9sZCBCPC9iPg==',
    'https://example.invalid/photo.jpg',
    'data:image/png;base64,AAAA\n',
    'data:image/jpeg;base64,',
    'data:image/jpeg;base64,AA=A',
  ];
  for (const value of invalid) {
    assert.equal(isSafePhotoDataUrl(value), false, value);
    assert.notEqual(photoDataUrlProblem(value), undefined, value);
  }
});

test('bad MIME fixture is rejected instead of being rendered', () => {
  const result = parseShareEnvelope(loadFixture('bad-mime.json'));
  assert.equal(result.ok, false);
  assert.equal(result.code, 'invalid-photo');
  assert.match(result.reason, /写真/);
});

test('photoOriginal-like and unknown extra fields are ignored', () => {
  const snapshot = unwrap(parseShareEnvelope(loadFixture('photo-original.json')));
  assert.equal(snapshot.items.length, 1);
  assert.match(snapshot.items[0].photo, /^data:image\/png;base64,/);
  assert.equal('photoOriginal' in snapshot.items[0], false);
  assert.equal('futureItemField' in snapshot.items[0], false);
  assert.equal('futureField' in snapshot, false);
  const serialized = JSON.stringify(snapshot);
  assert.equal(serialized.includes('photoOriginal'), false);
  assert.equal(serialized.includes('svg+xml'), false);
});

test('item count, per-photo and total photo caps are enforced', () => {
  const tooMany = Array.from({ length: MAX_SHARE_ITEMS + 1 }, (_, index) =>
    item({ id: `item:${index}`, start: DAY1 + index, end: DAY1 + index }),
  );
  const manyResult = parseShareSnapshot(exportFile(tooMany));
  assert.equal(manyResult.ok, false);
  assert.equal(manyResult.code, 'too-many-items');

  const hugePhoto = `data:image/jpeg;base64,${'A'.repeat(MAX_SHARE_PHOTO_CHARS)}`;
  const photoResult = parseShareSnapshot(exportFile([item({ photo: hugePhoto })]));
  assert.equal(photoResult.ok, false);
  assert.equal(photoResult.code, 'invalid-photo');

  const count = Math.ceil((MAX_SHARE_PHOTO_TOTAL_CHARS + 1) / MAX_SHARE_PHOTO_CHARS);
  const manyPhotos = Array.from({ length: count }, (_, index) =>
    item({
      id: `photo:${index}`,
      kind: 'photo',
      start: DAY1 + index,
      end: DAY1 + index,
      photo: `data:image/png;base64,${'A'.repeat(MAX_SHARE_PHOTO_CHARS - 32)}`,
    }),
  );
  const totalResult = parseShareSnapshot(exportFile(manyPhotos));
  assert.equal(totalResult.ok, false);
  assert.equal(totalResult.code, 'invalid-photo');
  assert.match(totalResult.reason, /合計/);
});

test('long text is clamped to the old safety caps', () => {
  const snapshot = unwrap(
    parseShareSnapshot(
      exportFile([
        item({
          title: `T${'x'.repeat(400)}`,
          text: `M${'y'.repeat(5000)}`,
        }),
      ]),
    ),
  );
  assert.equal(snapshot.items[0].title.length, 300);
  assert.equal(snapshot.items[0].text.length, 4000);
});

test('parsing never mutates input and output is detached', () => {
  const raw = loadFixture('v2-snapshot.json');
  const snapshotBefore = structuredClone(raw);
  deepFreeze(raw);

  const snapshot = unwrap(parseShareSnapshot(raw, { source: 'v2' }));
  assert.deepEqual(raw, snapshotBefore);

  snapshot.items[0].title = 'changed';
  snapshot.items[0].session.room = 'changed';
  snapshot.metadata.summaries[0].points.push('changed');
  snapshot.metadata.index.push({ id: 'changed' });
  snapshot.photos['new'] = 'data:image/png;base64,AAAA';

  assert.equal(raw.items[0].title, snapshotBefore.items[0].title);
  assert.equal(raw.items[0].session.room, 'Room 101');
  assert.deepEqual(raw.reference.summaries[0].points, snapshotBefore.reference.summaries[0].points);
  assert.equal(raw.reference.index.length, 3);
  assert.equal('new' in raw, false);
});

test('envelope errors, versions and URLs are handled strictly', () => {
  const denied = parseShareEnvelope({
    ok: false,
    error: 'revoked',
    message: 'この共有は取り消されています',
  });
  assert.equal(denied.ok, false);
  assert.equal(denied.serverError, 'revoked');
  assert.match(denied.reason, /取り消されています/);

  const v3 = parseShareEnvelope({ ok: true, v: 3, url: 'https://example.invalid/x' });
  assert.equal(v3.ok, false);
  assert.equal(v3.code, 'unsupported-version');

  for (const url of [
    'javascript:alert(1)',
    'data:text/html,hello',
    'http://example.com/snapshot.json',
    'https://user:pass@example.invalid/snapshot.json',
    'not a url',
  ]) {
    const result = parseShareEnvelope({ ok: true, v: 2, url });
    assert.equal(result.ok, false, url);
    assert.equal(result.code, 'invalid-url', url);
  }

  const local = parseShareEnvelope({ ok: true, v: 2, url: 'http://127.0.0.1:9000/snapshot.json' });
  assert.equal(local.ok, true);

  assert.equal(parseShareEnvelope({ ok: true }).ok, false);
  assert.equal(parseShareEnvelope({ nope: true }).ok, false);
  assert.equal(parseShareEnvelope('{bad').code, 'invalid-json');
});

test('schema/version/items shape is strict and malformed JSON is rejected', () => {
  const wrongSchema = parseShareSnapshot(exportFile([], { schema: 'other' }));
  assert.equal(wrongSchema.ok, false);
  assert.equal(wrongSchema.code, 'invalid-schema');

  const wrongVersion = parseShareSnapshot(exportFile([], { version: 2 }));
  assert.equal(wrongVersion.ok, false);
  assert.equal(wrongVersion.code, 'unsupported-version');

  const noItems = parseShareSnapshot({ schema: SHARE_EXPORT_SCHEMA, version: 1 });
  assert.equal(noItems.ok, false);
  assert.equal(noItems.code, 'invalid-items');

  assert.equal(parseShareSnapshot('{bad').code, 'invalid-json');
  assert.equal(parseShareSnapshot(null).ok, false);

  const duplicate = parseShareSnapshot(exportFile([item(), item()]));
  assert.equal(duplicate.ok, false);
  assert.match(duplicate.reason, /重複/);
});

test('summary caps and malformed summaries are tolerated like the old viewer', () => {
  const reference = {
    v: 2,
    title: 't',
    description: 'd',
    publishedAt: 'not a date',
    categories: { sessions: true },
    summaries: [
      { id: 's1', at: DAY1, overview: 'ok', points: ['p'], notes: ['n'] },
      { id: 'bad', at: DAY1 },
      { id: 's2', at: DAY1, overview: 'ok2', place: 'Example', sessionId: 'session:1' },
      'not an object',
    ],
  };
  const snapshot = unwrap(parseShareSnapshot(exportFile([], { reference }), { source: 'v2' }));
  assert.equal(snapshot.metadata.publishedAt, '2026-12-03T08:00:00.000Z');
  assert.deepEqual(
    snapshot.metadata.summaries.map((summary) => summary.id),
    ['s1', 's2'],
  );
  assert.equal(snapshot.metadata.summaries[1].place, 'Example');
  assert.equal(snapshot.metadata.categories.photos, false);
});

test('fixtures are synthetic and contain no account ids or real-looking emails', () => {
  for (const name of [
    'v1.json',
    'v2.json',
    'v2-snapshot.json',
    'corrupt.json',
    'bad-mime.json',
    'photo-original.json',
    'empty.json',
  ]) {
    const text = readFixture(name);
    assert.doesNotMatch(text, /\b\d{12}\b/, `${name}: possible AWS account id`);
    const emails = text.match(/[\w.+-]+@[\w-]+\.[\w.-]+/g) ?? [];
    assert.ok(
      emails.every((email) => email.endsWith('@example.com') || email.endsWith('.invalid')),
      `${name}: ${emails.join(', ')}`,
    );
  }
});
