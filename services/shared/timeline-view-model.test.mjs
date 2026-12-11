import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { parseBackup } from './backup-reader.ts';
import {
  PHOTO_BURST_GAP_MS,
  buildTimelineViewModel,
  effectiveEntryTime,
  timelineDayKey,
} from './timeline-view-model.ts';

const fixtureUrl = (name) => new URL(`./fixtures/${name}`, import.meta.url);
const load = (name) => JSON.parse(readFileSync(fixtureUrl(name), 'utf8'));
const at = (iso) => Date.parse(iso);
const IDS = 'us-west-2:00000000-0000-0000-0000-00000000000a';
const blob = (id) => ({
  $blob: `backup/${IDS}/blobs/entries/${id}/photo`,
  type: 'image/jpeg',
});
const allRows = (vm) => vm.days.flatMap((day) => day.rows);
const ids = (vm) => allRows(vm).map((row) => row.id);

function synthetic(entries, extra = {}) {
  return {
    schema: 'retranslate-backup',
    version: 1,
    createdAt: at('2026-12-01T00:00:00Z'),
    main: {
      entries,
      reports: [],
      convSessions: [],
      camShots: [],
      trash: [],
    },
    timeline: { fixes: [], overrides: [] },
    ...extra,
  };
}

function text(id, iso, body = id) {
  return { id, reportId: 'r', at: at(iso), kind: 'text', text: body };
}

function photo(id, iso, caption = id) {
  return { id, reportId: 'r', at: at(iso), kind: 'photo', photo: blob(id), caption };
}

test('v1-minimal fixture maps through the backup reader into a day timeline', () => {
  const backup = parseBackup(load('v1-minimal.json'));
  const vm = buildTimelineViewModel(backup);
  assert.equal(vm.timeZone, 'America/Los_Angeles');
  assert.equal(vm.days.length, 1);
  assert.equal(vm.days[0].key, '2026-12-01');
  assert.match(vm.days[0].label, /^12月1日/);
  assert.deepEqual(
    vm.days[0].rows.map((row) => row.kind),
    ['memo', 'photo'],
  );
  assert.equal(vm.days[0].rows[0].excerpt, 'キーノートのメモです。');
  assert.equal(vm.days[0].rows[1].photoCount, 1);
});

test('current fixture excludes hidden and trashed rows and keeps captions/manual stays', () => {
  const backup = parseBackup(load('current.json'));
  const vm = buildTimelineViewModel(backup, {
    places: { 'example-expo': 'Example Expo Hall' },
  });
  const all = JSON.stringify(vm);
  assert.ok(!ids(vm).includes('entry:e-photo-1'), 'hidden photo must be excluded');
  assert.ok(!all.includes('重複として削除した写真'), 'trash must not appear');
  assert.ok(ids(vm).includes('entry:e-text-1'));
  assert.ok(ids(vm).includes('op:op-captions-1'));
  const caption = allRows(vm).find((row) => row.id === 'op:op-captions-1');
  assert.equal(caption.excerpt, '基調講演の冒頭');
  assert.deepEqual(caption.summaryPoints, ['新機能の概要']);
  const manual = allRows(vm).find((row) => row.id.startsWith('manual:'));
  assert.equal(manual.title, 'Example Expo Hall');
  assert.equal(manual.placeName, 'Example Expo Hall');
  assert.equal(manual.kind, 'stay');
});

test('effective time is manual edit > takenAt > at and rows sort by it', () => {
  const backup = parseBackup(
    synthetic(
      [
        { ...text('a', '2026-12-01T10:00:00Z'), takenAt: at('2026-12-01T09:00:00Z') },
        text('b', '2026-12-01T08:00:00Z'),
        { ...text('c', '2026-12-01T07:00:00Z'), takenAt: at('2026-12-01T06:00:00Z') },
      ],
      {
        timeline: {
          fixes: [],
          overrides: [{ id: 'entry:c', start: at('2026-12-01T09:30:00Z') }],
        },
      },
    ),
  );
  const rows = buildTimelineViewModel(backup).days[0].rows;
  assert.deepEqual(
    rows.map((row) => row.id),
    ['entry:b', 'entry:a', 'entry:c'],
  );
  assert.deepEqual(
    rows.map((row) => row.timeSource),
    ['at', 'takenAt', 'manual'],
  );
  const c = rows.find((row) => row.id === 'entry:c');
  assert.equal(c.start, at('2026-12-01T09:30:00Z'));
  assert.equal(c.edited, true);

  assert.equal(
    effectiveEntryTime(
      { at: at('2026-12-01T10:00:00Z'), takenAt: at('2026-12-01T09:00:00Z') },
      { start: at('2026-12-01T08:00:00Z') },
    ).source,
    'manual',
  );
});

test('hidden entries and entries that also exist in trash are excluded', () => {
  const trashRow = {
    ...photo('e3', '2026-12-01T10:00:00Z', 'TRASH_MARKER'),
    photo: { $blob: `backup/${IDS}/blobs/trash/e3/photo`, type: 'image/jpeg' },
    deletedAt: at('2026-12-01T11:00:00Z'),
    purgeAt: at('2026-12-08T11:00:00Z'),
  };
  const raw = synthetic([
    text('e1', '2026-12-01T09:00:00Z', 'visible'),
    photo('e2', '2026-12-01T09:10:00Z', 'HIDDEN_MARKER'),
    photo('e3', '2026-12-01T10:00:00Z', 'TRASH_MARKER'),
  ]);
  raw.main.trash = [trashRow];
  raw.timeline.overrides = [{ id: 'entry:e2', hidden: true }];
  const vm = buildTimelineViewModel(parseBackup(raw));
  const all = JSON.stringify(vm);
  assert.deepEqual(ids(vm), ['entry:e1']);
  assert.ok(!all.includes('HIDDEN_MARKER'));
  assert.ok(!all.includes('TRASH_MARKER'));
});

test('unattached photos form same-place bursts and the chosen cover comes first', () => {
  const entries = [
    photo('p1', '2026-12-01T09:00:00Z', 'one'),
    photo('p2', '2026-12-01T09:03:00Z', 'two'),
    photo('p3', '2026-12-01T09:06:00Z', 'three'),
    photo('p4', '2026-12-01T09:30:00Z', 'single'),
    photo('p5', '2026-12-01T09:50:00Z', 'five'),
    photo('p6', '2026-12-01T09:53:00Z', 'six'),
  ];
  const backup = parseBackup(
    synthetic(entries, {
      timeline: { fixes: [], overrides: [{ id: 'entry:p2', cover: true }] },
    }),
  );
  const rows = buildTimelineViewModel(backup).days[0].rows.filter((row) => row.kind === 'photo');
  assert.deepEqual(
    rows.map((row) => row.photoCount),
    [3, 1, 2],
  );
  const first = rows[0];
  assert.equal(first.coverPhotoId, 'entry:p2');
  assert.deepEqual(
    first.photos.map((item) => item.entryId),
    ['p2', 'p1', 'p3'],
  );
  assert.ok(PHOTO_BURST_GAP_MS === 600_000);
});

test('session photos group together and a manual attachTo override is respected', () => {
  const backup = parseBackup(
    synthetic(
      [
        photo('p1', '2026-12-01T09:01:00Z'),
        photo('p2', '2026-12-01T09:02:00Z'),
        photo('p3', '2026-12-01T09:03:00Z'),
        photo('p4', '2026-12-01T10:30:00Z'),
      ],
      {
        timeline: {
          fixes: [],
          overrides: [{ id: 'entry:p4', attachTo: 'session:keynote' }],
        },
      },
    ),
  );
  const vm = buildTimelineViewModel(backup, {
    sessions: [
      {
        id: 'session:keynote',
        title: 'Keynote',
        code: 'KEY001',
        trackJa: 'AI',
        venue: 'Hall A',
        start: at('2026-12-01T09:00:00Z'),
        end: at('2026-12-01T10:00:00Z'),
      },
    ],
  });
  const rows = vm.days[0].rows;
  const session = rows.find((row) => row.kind === 'session');
  assert.equal(session.session.code, 'KEY001');
  assert.equal(session.session.track, 'AI');
  assert.equal(session.session.venue, 'Hall A');
  const group = rows.find((row) => row.id === 'photo-group:session:keynote');
  assert.equal(group.photoCount, 4);
  assert.equal(group.sessionId, 'session:keynote');
});

test('explicit day list includes empty days and the timeline fixture has every row kind', () => {
  const raw = load('timeline.json');
  const { photoImages, ...supplement } = raw.timelineFixture;
  assert.ok(Object.keys(photoImages).length >= 10);
  const vm = buildTimelineViewModel(parseBackup(raw), supplement);
  assert.deepEqual(
    vm.days.map((day) => day.key),
    ['2026-12-01', '2026-12-02', '2026-12-03'],
  );
  assert.equal(vm.days[2].rows.filter((row) => row.kind !== 'session').length, 0);
  assert.ok(vm.days[2].rows.some((row) => row.id === 'session:serverless-scale'));

  const day1 = vm.days[0].rows;
  const kinds = new Set(day1.map((row) => row.kind));
  assert.deepEqual([...kinds].sort(), ['caption', 'memo', 'photo', 'session']);
  const sessionGroup = day1.find((row) => row.id === 'photo-group:session:keynote');
  assert.equal(sessionGroup.photoCount, 7);
  assert.equal(sessionGroup.coverPhotoId, 'entry:e-photo-k4');
  assert.deepEqual(
    sessionGroup.photos.slice(0, 2).map((photo) => photo.entryId),
    ['e-photo-k4', 'e-photo-k1'],
  );
  const burst = day1.find((row) => row.id.startsWith('photo-group:burst:'));
  assert.equal(burst.photoCount, 4);
  const manual = day1.find((row) => row.id === 'entry:e-photo-manual');
  assert.equal(manual.start, at('2026-12-01T20:05:00Z'));
  assert.ok(day1.some((row) => row.status === 'planned'));
  assert.ok(day1.some((row) => row.kind === 'caption' && row.excerpt === 'キーノートの字幕要約'));

  const day2 = vm.days[1].rows;
  assert.ok(day2.some((row) => row.kind === 'stay' && row.placeName === 'Example Expo Hall'));
  assert.ok(day2.some((row) => row.kind === 'move' && row.placeName === 'Example Expo Hall'));
  assert.ok(day2.some((row) => row.status === 'inferred'));
  assert.ok(!JSON.stringify(vm).includes('HIDDEN_TIMELINE_MARKER'));
  assert.ok(!JSON.stringify(vm).includes('TRASH_TIMELINE_MARKER'));
  assert.equal(timelineDayKey(at('2026-12-01T17:00:00Z')), '2026-12-01');
});

test('builder does not mutate the parsed reader output', () => {
  const backup = parseBackup(load('timeline.json'));
  const deepFreeze = (value) => {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
      Object.freeze(value);
      for (const child of Object.values(value)) deepFreeze(child);
    }
    return value;
  };
  deepFreeze(backup);
  const vm = buildTimelineViewModel(backup, { days: ['2026-12-03'] });
  assert.ok(vm.days.some((day) => day.key === '2026-12-03' && day.rows.length === 0));
  assert.ok(allRows(vm).length > 0);
});