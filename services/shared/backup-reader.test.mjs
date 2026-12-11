import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  BACKUP_SCHEMA,
  BACKUP_VERSION,
  MAX_TEXT_CHARS,
  MemoryBlobStore,
  blobKeyProblem,
  isValidBlobKey,
  parseBackup,
  readBackup,
  resolveBlob,
} from './backup-reader.ts';

const fixtureUrl = (name) => new URL(`./fixtures/${name}`, import.meta.url);
const loadFixture = (name) => JSON.parse(readFileSync(fixtureUrl(name), 'utf8'));
const IDENTITY = 'us-west-2:00000000-0000-0000-0000-00000000000a';
const blob = (store, rowId, field) => ({
  $blob: `backup/${IDENTITY}/blobs/${store}/${rowId}/${field}`,
  type: 'image/jpeg',
});
const testBlob = (store, rowId, field) => ({
  $blob: `backup/test-id/blobs/${store}/${rowId}/${field}`,
  type: 'image/jpeg',
});

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

test('v1-like minimal fixture reads without optional keys', () => {
  const raw = loadFixture('v1-minimal.json');
  const out = parseBackup(raw);

  assert.equal(out.schema, BACKUP_SCHEMA);
  assert.equal(out.version, BACKUP_VERSION);
  assert.equal(out.reports.length, 1);
  assert.equal(out.reports[0].id, 'r-old-1');
  assert.equal(out.entries.length, 2);
  assert.equal(out.entries[0].kind, 'text');
  assert.deepEqual(out.entries[1].photo, blob('entries', 'e-old-photo', 'photo'));
  assert.equal(out.entries[1].photoOriginal, undefined);

  // No handson / trash / blobStamps / timeline / oplog in this old fixture.
  assert.equal(out.handsonKey, undefined);
  assert.deepEqual(out.handson, { version: 1, labs: [], shots: [] });
  assert.equal(out.handsOn, out.handson);
  assert.deepEqual(out.trash, []);
  assert.deepEqual(out.timeline, { fixes: [], overrides: [] });
  assert.deepEqual(out.oplog, { ops: [], texts: [] });
  assert.deepEqual(out.blobStamps, {});
  assert.deepEqual(out.local, { currentReportId: 'r-old-1' });
  assert.equal(out.skipped, 0);
  assert.deepEqual(out.warnings, []);
});

test('current fixture reads hands-on, trash, photos, EXIF, flags and op log', () => {
  const out = parseBackup(loadFixture('current.json'));

  assert.equal(out.reports.length, 1);
  assert.match(out.reports[0].output, /3 日間のまとめ/);
  assert.equal(out.entries.length, 2);

  const photo = out.entries.find((e) => e.id === 'e-photo-1');
  assert.ok(photo);
  assert.deepEqual(photo.photo, blob('entries', 'e-photo-1', 'photo'));
  assert.deepEqual(photo.photoOriginal, blob('entries', 'e-photo-1', 'photoOriginal'));
  assert.equal(photo.rev, 2);
  assert.equal(photo.rotation, 90);
  assert.equal(photo.takenAt, Date.parse('2026-12-01T17:09:30Z'));
  assert.deepEqual(photo.takenPos, { lat: 36.1215, lng: -115.1697 });
  assert.deepEqual(photo.hash, { sha256: 'a'.repeat(64), dhash: '0123456789abcdef', v: 1 });

  assert.equal(out.convSessions.length, 1);
  assert.deepEqual(out.convSessions[0].langs, ['en', 'ja']);
  assert.equal(out.convSessions[0].items.length, 2);
  assert.equal(out.convSessions[0].titleSource, 'ai');

  assert.equal(out.camShots.length, 1);
  assert.deepEqual(out.camShots[0].image, blob('camShots', 'cam-1', 'image'));
  assert.deepEqual(out.camShots[0].thumb, blob('camShots', 'cam-1', 'thumb'));
  assert.equal(out.camShots[0].boxes[0].text, 'RESERVE');

  assert.equal(out.handsonKey, 'handson');
  assert.equal(out.handson.labs.length, 1);
  assert.equal(out.handson.labs[0].id, 'lab-1');
  assert.equal(out.handson.shots.length, 1);
  assert.deepEqual(out.handson.shots[0].image, blob('handson', 'shot-1', 'image'));
  assert.deepEqual(out.handson.shots[0].thumb, blob('handson', 'shot-1', 'thumb'));
  assert.equal(out.handson.shots[0].source, 'pc');
  assert.equal(out.handson.shots[0].navigator.grounded, true);

  assert.equal(out.timeline.fixes.length, 1);
  assert.equal(out.timeline.fixes[0].placeId, 'example-venue');
  assert.equal(out.timeline.overrides.length, 2);
  const flags = out.timeline.overrides.find((o) => o.id === 'entry:e-photo-1');
  assert.equal(flags.hidden, true);
  assert.equal(flags.shareHidden, true);
  assert.equal(flags.cover, true);
  assert.equal(flags.attachTo, null);
  assert.equal(out.timeline.overrides[1].manual.title, 'Example Expo Hall');

  assert.equal(out.oplog.ops.length, 2);
  assert.equal(out.oplog.ops[0].kind, 'captions');
  assert.equal(out.oplog.ops[0].data.lines, 2);
  assert.equal(out.oplog.ops[0].data.textSaved, true);
  assert.equal(out.oplog.ops[1].kind, 'report');
  assert.equal(out.oplog.ops[1].data.reportId, 'r-current-1');
  assert.equal(out.oplog.texts.length, 1);
  assert.equal(out.oplog.texts[0].lines[0].en, 'Welcome to re:Invent.');
  assert.equal(out.oplog.texts[0].summary.overview, '基調講演の冒頭');

  assert.equal(out.trash.length, 1);
  assert.equal(out.trash[0].id, 'e-trash-1');
  assert.deepEqual(out.trash[0].photo, blob('trash', 'e-trash-1', 'photo'));
  assert.equal(out.trash[0].deletedAt, Date.parse('2026-12-02T10:00:00Z'));
  assert.equal(out.trash[0].purgeAt, Date.parse('2026-12-09T10:00:00Z'));
  assert.equal(out.trash[0].deletedV, 123456);

  // Unknown top-level, main-store, row and local keys are dropped.
  assert.equal('futureFeature' in out, false);
  assert.equal('futureStore' in out, false);
  assert.equal('futureRowField' in out.entries[0], false);
  assert.equal('futureLocalKey' in out.local, false);
  assert.deepEqual(out.local, {
    currentReportId: 'r-current-1',
    timelineRec: 'on',
    oplogOn: 'on',
    oplogCaptionText: 'on',
    tlShowOps: 'off',
    convSettings: '{"langs":["en","ja"]}',
  });

  assert.equal(out.skipped, 0);
  assert.deepEqual(out.warnings, []);
});

test('handsOn alias and top-level trash are accepted', () => {
  const raw = loadFixture('current.json');
  raw.handsOn = raw.handson;
  delete raw.handson;
  const out = parseBackup(raw);
  assert.equal(out.handsonKey, 'handsOn');
  assert.equal(out.handson.labs[0].id, 'lab-1');
  assert.equal(out.handson.shots[0].id, 'shot-1');

  const old = loadFixture('v1-minimal.json');
  old.trash = [
    {
      id: 'e-top-trash',
      reportId: 'r-old-1',
      at: 1,
      kind: 'photo',
      photo: blob('trash', 'e-top-trash', 'photo'),
      deletedAt: 2,
      purgeAt: 3,
    },
  ];
  const withTrash = parseBackup(old);
  assert.equal(withTrash.trash.length, 1);
  assert.equal(withTrash.trash[0].id, 'e-top-trash');
});

test('parsing never mutates the input object', () => {
  const raw = loadFixture('current.json');
  const snapshot = structuredClone(raw);
  deepFreeze(raw);

  const out = parseBackup(raw);
  assert.deepEqual(raw, snapshot);

  // Nested output is copied, not shared with the input.
  assert.notEqual(out.entries[1].takenPos, raw.main.entries[1].takenPos);
  out.entries[1].takenPos.lat = 0;
  assert.equal(raw.main.entries[1].takenPos.lat, 36.1215);
});

test('malformed rows are skipped with counts and warnings; unknown keys ignored', () => {
  const raw = {
    schema: BACKUP_SCHEMA,
    version: 1,
    createdAt: 0,
    main: {
      reports: [
        { id: 'r1', title: 'ok', createdAt: 1, updatedAt: 2 },
        { id: 'bad' },
        null,
        'x',
      ],
      entries: [
        { id: 'e1', reportId: 'r1', at: 1, kind: 'text', text: 'ok', unknownField: { x: 1 } },
        { id: 'e2', reportId: 'r1', at: 2, kind: 'photo' },
        {
          id: 'e3',
          reportId: 'r1',
          at: 3,
          kind: 'photo',
          photo: { $blob: '../outside', type: 'image/jpeg' },
        },
        { id: 'e4', reportId: 'r1', at: 'bad', kind: 'text' },
        42,
      ],
      convSessions: [
        {
          id: 'c1',
          startedAt: 1,
          endedAt: 2,
          items: [
            { at: 1, lang: 'en', original: 'hi', translated: 'やあ' },
            { bad: true },
          ],
        },
        { id: 'c2', items: {} },
      ],
      camShots: [
        {
          id: 'cam1',
          at: 1,
          image: testBlob('camShots', 'cam1', 'image'),
          boxes: [{ text: 'x', translated: 'y' }],
        },
        {
          id: 'cam2',
          at: 2,
          thumb: { $blob: 'backup/other/blobs/camShots/cam2/thumb', type: 'image/jpeg' },
        },
      ],
    },
    timeline: {
      fixes: [{ ts: 1, lat: 1, lng: 2 }, { ts: 2, lat: 'x', lng: 2 }, null],
      overrides: [{ id: 'entry:e1', hidden: true, shareHidden: true }, { id: null }],
    },
    oplog: {
      ops: [
        { id: 'o1', kind: 'captions', at: 1, updatedAt: 2, data: { lines: 1 } },
        { id: 'o2', kind: 'future', at: 1 },
        { id: 'o3', kind: 'voice', at: 1, data: { heard: 'x', result: 'failed' } },
      ],
      texts: [
        {
          id: 't1',
          at: 1,
          lines: [{ at: 1, en: 'a', ja: 'b' }, { at: 'bad' }],
          bytes: 3,
        },
        { id: 't2', at: 1, lines: 'no' },
      ],
    },
    handson: {
      version: 1,
      labs: [{ id: 'l1', title: 'Lab' }, { id: 'l2' }],
      shots: [
        { id: 's1', labId: 'l1', at: 1, image: testBlob('handson', 's1', 'image') },
        {
          id: 's2',
          labId: 'l1',
          at: 2,
          image: { $blob: 'backup/test-id/blobs/handson/../x', type: 'image/jpeg' },
        },
      ],
    },
    blobs: {
      'backup/test-id/blobs/entries/e/photo': 10,
      'bad/../key': 5,
      'backup/test-id/blobs/entries/e/photo2': 'x',
    },
    blobStamps: {
      'backup/test-id/blobs/entries/e/photo': '10:0',
      'bad/../key': '5:0',
    },
    local: { currentReportId: 'r1', unknownLocal: 'x' },
    futureKey: { anything: true },
  };

  const out = parseBackup(raw, { identityId: 'test-id' });

  assert.equal(out.reports.length, 1);
  assert.equal(out.entries.length, 2);
  assert.equal(out.convSessions.length, 1);
  assert.equal(out.convSessions[0].items.length, 1);
  assert.equal(out.camShots.length, 1);
  assert.equal(out.camShots[0].boxes.length, 1);
  assert.equal(out.timeline.fixes.length, 1);
  assert.equal(out.timeline.overrides.length, 1);
  assert.equal(out.timeline.overrides[0].hidden, true);
  assert.equal(out.timeline.overrides[0].shareHidden, true);
  assert.equal(out.oplog.ops.length, 2);
  assert.equal(out.oplog.ops[1].data.result, 'failed');
  assert.equal(out.oplog.texts.length, 1);
  assert.equal(out.oplog.texts[0].lines.length, 1);
  assert.equal(out.handson.labs.length, 1);
  assert.equal(out.handson.shots.length, 1);

  // 3 reports + 3 entries + 1 conv + 1 cam + 2 fixes + 1 override
  // + 1 op + 1 text + 1 lab + 1 shot = 15 skipped rows.
  assert.equal(out.skipped, 15);
  assert.equal(out.skippedRows.length, 15);
  assert.equal(out.skippedByArea.reports, 3);
  assert.equal(out.skippedByArea.entries, 3);
  assert.equal(out.skippedByArea.convSessions, 1);
  assert.equal(out.skippedByArea.camShots, 1);
  assert.equal(out.skippedByArea['timeline.fixes'], 2);
  assert.equal(out.skippedByArea['timeline.overrides'], 1);
  assert.equal(out.skippedByArea['oplog.ops'], 1);
  assert.equal(out.skippedByArea['oplog.texts'], 1);
  assert.equal(out.skippedByArea['handson.labs'], 1);
  assert.equal(out.skippedByArea['handson.shots'], 1);
  assert.ok(out.warnings.some((w) => w.includes('entries[2]')));
  assert.ok(out.warnings.some((w) => w.includes('oplog.ops[1]')));

  assert.deepEqual(Object.keys(out.blobs), ['backup/test-id/blobs/entries/e/photo']);
  assert.deepEqual(Object.keys(out.blobStamps), ['backup/test-id/blobs/entries/e/photo']);
  assert.deepEqual(out.local, { currentReportId: 'r1' });
  assert.equal('futureKey' in out, false);
  assert.equal('unknownField' in out.entries[0], false);
});

test('text is capped only for safety, normal content is untouched', () => {
  const huge = 'x'.repeat(MAX_TEXT_CHARS + 500);
  const normal = 'y'.repeat(4_000);
  const out = parseBackup({
    schema: BACKUP_SCHEMA,
    version: 1,
    main: {
      entries: [
        { id: 'e1', reportId: 'r', at: 1, kind: 'text', text: huge },
        { id: 'e2', reportId: 'r', at: 2, kind: 'text', text: normal },
      ],
    },
  });
  assert.equal(out.entries[0].text.length, MAX_TEXT_CHARS);
  assert.equal(out.entries[1].text, normal);
});

test('blob keys must stay inside the expected prefix and reject traversal', () => {
  const valid = `backup/${IDENTITY}/blobs/entries/e1/photo`;
  assert.equal(isValidBlobKey(valid), true);
  assert.equal(isValidBlobKey(valid, { identityId: IDENTITY }), true);
  assert.equal(isValidBlobKey(valid, { blobPrefix: `backup/${IDENTITY}/` }), true);
  assert.equal(isValidBlobKey(valid, { blobPrefix: `backup/${IDENTITY}/blobs/` }), true);
  assert.equal(isValidBlobKey(valid, { identityId: 'someone-else' }), false);

  for (const bad of [
    `backup/${IDENTITY}/blobs/entries/../secret`,
    `backup/${IDENTITY}/blobs/entries/e1/photo/../../../../etc/passwd`,
    `backup/${IDENTITY}/blobs/entries/e1/photo/..`,
    '/etc/passwd',
    'https://example.com/x',
    `backup/${IDENTITY}/blobs/entries/e1/photo\\evil`,
    `backup/${IDENTITY}/blobs//e1/photo`,
    `backup/${IDENTITY}/blobs/entries/e1`,
  ]) {
    assert.equal(isValidBlobKey(bad), false, bad);
  }
  assert.match(
    blobKeyProblem(`backup/${IDENTITY}/blobs/entries/../secret`),
    /\.\./,
  );

  assert.equal(
    isValidBlobKey(`backup/${IDENTITY}/blobs/handson/s1/image`, { store: 'handson' }),
    true,
  );
  assert.equal(
    isValidBlobKey(`backup/${IDENTITY}/blobs/handson/s1/image`, { store: 'entries' }),
    false,
  );
});

test('in-memory BlobStore resolves refs and is read-only', async () => {
  const ref = { $blob: `backup/${IDENTITY}/blobs/entries/e1/photo`, type: 'image/jpeg' };
  const bytes = new Uint8Array([1, 2, 3, 4]);
  const store = new MemoryBlobStore({ [ref.$blob]: bytes });

  assert.equal(store.size, 1);
  assert.equal(store.has(ref.$blob), true);
  assert.deepEqual(await store.get(ref.$blob), bytes);
  assert.deepEqual(await resolveBlob(store, ref), bytes);
  assert.equal(await store.get('missing'), undefined);
  assert.equal(await resolveBlob(store, { $blob: '../bad', type: 'x' }), undefined);

  const copy = await store.get(ref.$blob);
  copy[0] = 99;
  assert.deepEqual(await store.get(ref.$blob), new Uint8Array([1, 2, 3, 4]));

  const fromMap = new MemoryBlobStore(new Map([[ref.$blob, [5, 6]]]));
  assert.deepEqual(await fromMap.get(ref.$blob), new Uint8Array([5, 6]));
});

test('top-level invalid input throws; readBackup is an alias', () => {
  assert.throws(() => parseBackup(null), TypeError);
  assert.throws(() => parseBackup({ schema: 'other' }), /unsupported backup schema/);
  assert.throws(
    () => parseBackup({ schema: BACKUP_SCHEMA, version: 2 }),
    /unsupported backup version/,
  );
  assert.equal(readBackup, parseBackup);

  const out = parseBackup({ main: {} });
  assert.equal(out.schema, BACKUP_SCHEMA);
  assert.ok(out.warnings.some((w) => w.includes('schema missing')));
});

test('committed fixtures contain no real-looking account ids or emails', () => {
  for (const name of ['v1-minimal.json', 'current.json']) {
    const text = readFileSync(fixtureUrl(name), 'utf8');
    assert.doesNotMatch(text, /\b\d{12}\b/, `${name}: possible AWS account id`);
    const emails = text.match(/[\w.+-]+@[\w-]+\.[\w.-]+/g) ?? [];
    assert.ok(emails.every((e) => e === 'user@example.com'), `${name}: ${emails.join(', ')}`);
  }
});