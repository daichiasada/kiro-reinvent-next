import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { parseBackup } from './backup-reader.ts';
import {
  PHOTO_FIX_MAX_DELTA_MS,
  PHOTO_POINT_CAP,
  buildLocationDayIndex,
  buildPhotoPoints,
  clusterPhotoPoints,
  fixesForDay,
  nearestFixWithin,
} from './location-history.ts';

const fixtureUrl = (name) => new URL(`./fixtures/${name}`, import.meta.url);
const load = (name) => JSON.parse(readFileSync(fixtureUrl(name), 'utf8'));
const at = (iso) => Date.parse(iso);
const raw = load('timeline.json');
const backup = parseBackup(raw);
const fixes = backup.timeline.fixes;

test('day index groups fixes by Las Vegas day and offers an empty extra day', () => {
  const days = buildLocationDayIndex(fixes, {
    extraDays: ['2026-12-03'],
  });
  assert.deepEqual(
    days.map((day) => day.key),
    ['2026-11-20', '2026-12-01', '2026-12-02', '2026-12-03'],
  );
  const old = days[0];
  assert.equal(old.fixCount, 4);
  assert.equal(old.hasFixes, true);
  assert.match(old.label, /^11月20日/);
  assert.equal(old.firstFix, at('2026-11-20T16:00:00Z'));
  assert.equal(old.lastFix, at('2026-11-20T17:00:00Z'));
  const empty = days[3];
  assert.equal(empty.fixCount, 0);
  assert.equal(empty.hasFixes, false);
  assert.equal(empty.firstFix, undefined);
});

test('day fixes are filtered to the day and sorted oldest first', () => {
  const day1 = fixesForDay(fixes, '2026-12-01');
  assert.equal(day1.length, 10);
  assert.deepEqual(
    day1.map((fix) => fix.ts),
    [...day1.map((fix) => fix.ts)].sort((a, b) => a - b),
  );
  assert.ok(day1.every((fix) => fix.ts >= at('2026-12-01T00:00:00Z')));
  assert.deepEqual(fixesForDay(fixes, '2026-12-03'), []);
});

test('nearest fix uses a 15 minute window with a deterministic tie-break', () => {
  const near = nearestFixWithin(fixes, at('2026-12-01T17:20:00Z'));
  assert.equal(near.ts, at('2026-12-01T17:15:00Z'), 'equal distance prefers the earlier fix');
  assert.equal(
    nearestFixWithin(fixes, at('2026-12-01T17:20:00Z'), 60_000),
    undefined,
    'a custom one-minute window can exclude the fix',
  );
  assert.equal(
    nearestFixWithin(fixes, at('2026-12-01T18:30:00Z')),
    undefined,
    '30 minutes away is outside the default window',
  );
  assert.equal(PHOTO_FIX_MAX_DELTA_MS, 15 * 60_000);
});

test('photo points use nearby fixes, fall back to takenPos, and exclude hidden/trash/no-position', () => {
  const result = buildPhotoPoints(backup);
  const ids = new Set(result.points.map((point) => point.entryId));
  assert.equal(result.cap, PHOTO_POINT_CAP);
  assert.equal(result.capped, false);
  assert.equal(result.total, result.points.length);

  assert.ok(ids.has('e-photo-takenpos'), 'EXIF takenPos fallback must be shown');
  const takenPos = result.points.find((point) => point.entryId === 'e-photo-takenpos');
  assert.equal(takenPos.source, 'takenPos');
  assert.equal(takenPos.lat, 36.1305);
  assert.equal(takenPos.lng, -115.1605);

  const day2Single = result.points.find((point) => point.entryId === 'e-photo-day2-single');
  assert.equal(day2Single.source, 'fix', 'a nearby fix wins over EXIF takenPos');
  assert.equal(day2Single.lat, 36.1215);

  assert.ok(!ids.has('e-hidden-photo'), 'hidden photo must be absent');
  assert.ok(!ids.has('e-photo-nofix'), 'photo with neither fix nor takenPos must be absent');
  assert.ok(!ids.has('e-trash-photo'), 'trashed photo must be absent');

  const manual = result.points.find((point) => point.entryId === 'e-photo-manual');
  assert.equal(manual.time, at('2026-12-01T20:05:00Z'), 'effective time is manual > takenAt > at');
  assert.equal(manual.dayKey, '2026-12-01');

  for (let i = 1; i < result.points.length; i++) {
    assert.ok(result.points[i - 1].time >= result.points[i].time, 'newest first');
  }
  assert.ok(!JSON.stringify(result).includes('HIDDEN_TIMELINE_MARKER'));
  assert.ok(!JSON.stringify(result).includes('NO_FIX_PHOTO_MARKER'));
});

test('photo point cap keeps the 500 newest and reports the drop', () => {
  const ids = 'us-west-2:00000000-0000-0000-0000-00000000000a';
  const entries = Array.from({ length: 520 }, (_, index) => ({
    id: `p${String(index).padStart(3, '0')}`,
    reportId: 'r',
    at: at('2026-12-01T00:00:00Z') + index * 60_000,
    kind: 'photo',
    photo: {
      $blob: `backup/${ids}/blobs/entries/p${index}/photo`,
      type: 'image/jpeg',
    },
    caption: `p${index}`,
    takenPos: { lat: 36.12, lng: -115.17 },
  }));
  const synthetic = parseBackup({
    schema: 'retranslate-backup',
    version: 1,
    createdAt: at('2026-12-01T00:00:00Z'),
    main: { reports: [], entries, convSessions: [], camShots: [], trash: [] },
    timeline: { fixes: [], overrides: [] },
  });
  const result = buildPhotoPoints(synthetic);
  assert.equal(result.total, 520);
  assert.equal(result.points.length, PHOTO_POINT_CAP);
  assert.equal(result.capped, true);
  assert.equal(result.points[0].entryId, 'p519');
  assert.equal(result.points[499].entryId, 'p020');

  const small = buildPhotoPoints(synthetic, { cap: 2 });
  assert.equal(small.points.length, 2);
  assert.equal(small.total, 520);
  assert.equal(small.capped, true);
});

test('grid clustering is deterministic and keeps member order', () => {
  const points = [
    { id: 'entry:a', entryId: 'a', lat: 36.1215, lng: -115.1697, time: 3, dayKey: '2026-12-01', source: 'fix', alt: 'a', type: 'image/jpeg' },
    { id: 'entry:b', entryId: 'b', lat: 36.1216, lng: -115.1698, time: 2, dayKey: '2026-12-01', source: 'fix', alt: 'b', type: 'image/jpeg' },
    { id: 'entry:c', entryId: 'c', lat: 36.13, lng: -115.16, time: 1, dayKey: '2026-12-01', source: 'takenPos', alt: 'c', type: 'image/jpeg' },
  ];
  const clusters = clusterPhotoPoints(points, 0.02);
  assert.equal(clusters.length, 2);
  const large = clusters.find((cluster) => cluster.count === 2);
  assert.deepEqual(large.pointIds, ['a', 'b']);
  assert.equal(large.lat, (36.1215 + 36.1216) / 2);
  assert.equal(clusters.find((cluster) => cluster.count === 1).pointIds[0], 'c');
  assert.deepEqual(clusterPhotoPoints(points, 0).map((cluster) => cluster.count), [1, 1, 1]);
});

test('builders do not mutate the parsed reader output', () => {
  const deepFreeze = (value) => {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
      Object.freeze(value);
      for (const child of Object.values(value)) deepFreeze(child);
    }
    return value;
  };
  const frozen = deepFreeze(parseBackup(raw));
  const days = buildLocationDayIndex(frozen.timeline.fixes, { extraDays: ['2026-12-03'] });
  assert.ok(days.length >= 4);
  assert.ok(fixesForDay(frozen.timeline.fixes, '2026-12-01').length > 0);
  const result = buildPhotoPoints(frozen);
  assert.ok(result.points.length > 0);
  clusterPhotoPoints(result.points, 0.02);
});