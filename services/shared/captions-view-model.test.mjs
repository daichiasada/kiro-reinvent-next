import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { parseBackup } from './backup-reader.ts';
import {
  buildCaptionsViewModel,
  captionLineWindowAtTime,
  nearestIndexByTime,
  nearestPhotoIndexAtTime,
} from './captions-view-model.ts';

const fixtureUrl = (name) => new URL(`./fixtures/${name}`, import.meta.url);
const load = (name) => JSON.parse(readFileSync(fixtureUrl(name), 'utf8'));
const at = (iso) => Date.parse(iso);

function fixtureViewModel() {
  const raw = load('timeline.json');
  const { photoImages, ...supplement } = raw.timelineFixture;
  assert.ok(Object.keys(photoImages).length > 0);
  return buildCaptionsViewModel(parseBackup(raw), supplement);
}

test('caption runs come from oplog captions/texts, newest first, with summary state', () => {
  const vm = fixtureViewModel();
  assert.deepEqual(
    vm.runs.map((run) => run.id),
    ['op:op-captions-day2-nosummary', 'op:op-captions-day2', 'op:op-captions-day1'],
  );

  const day1 = vm.runs.find((run) => run.id === 'op:op-captions-day1');
  assert.equal(day1.start, at('2026-12-01T17:20:00Z'));
  assert.equal(day1.durationMs, 20 * 60_000);
  assert.equal(day1.lineCount, 8);
  assert.equal(day1.lines[0].en, 'Welcome to the session.');
  assert.equal(day1.lines[0].ja, 'セッションへようこそ。');
  assert.equal(day1.firstLine, day1.lines[0]);
  assert.equal(day1.hasSummary, true);
  assert.equal(day1.summary.overview, 'キーノートの字幕要約');
  assert.deepEqual(day1.summary.points, [
    'AgentCore の発表',
    'Nova 2 Lite',
    'ランタイムの仕組み',
  ]);
  assert.deepEqual(day1.summary.notes, ['AgentCore', 'Nova 2 Lite', 'Runtime']);
  assert.equal(day1.sessionId, 'session:keynote');
  assert.equal(day1.sessionTitle, 're:Invent 2026 オープニングキーノート');

  const day2 = vm.runs.find((run) => run.id === 'op:op-captions-day2');
  assert.equal(day2.sessionTitle, 'AgentCore 深掘り');
  assert.equal(day2.summary.overview, 'AgentCore の深掘り');
  assert.equal(day2.lineCount, 8);

  const noSummary = vm.runs.find((run) => run.id === 'op:op-captions-day2-nosummary');
  assert.equal(noSummary.hasSummary, false);
  assert.equal(noSummary.summary, undefined);
  assert.equal(noSummary.sessionTitle, undefined);
  assert.equal(noSummary.photoCount, 0);
  assert.deepEqual(noSummary.photos, []);
});

test('caption photos resolve through photoIds with entry captions and time order', () => {
  const vm = fixtureViewModel();
  const day1 = vm.runs.find((run) => run.id === 'op:op-captions-day1');
  assert.equal(day1.photoCount, 2);
  assert.deepEqual(
    day1.photos.map((photo) => photo.entryId),
    ['e-photo-k6', 'e-photo-k7'],
  );
  assert.deepEqual(
    day1.photos.map((photo) => photo.caption),
    ['キーノート 6', 'キーノート 7'],
  );
  assert.ok(day1.photos.every((photo) => photo.id.startsWith('entry:')));

  const day2 = vm.runs.find((run) => run.id === 'op:op-captions-day2');
  assert.deepEqual(
    day2.photos.map((photo) => photo.entryId),
    ['e-photo-day2-1', 'e-photo-day2-2'],
  );
});

test('hidden and trashed photo references are not exposed by a caption run', () => {
  const ids = 'us-west-2:00000000-0000-0000-0000-00000000000a';
  const blob = (id) => ({
    $blob: `backup/${ids}/blobs/entries/${id}/photo`,
    type: 'image/jpeg',
  });
  const raw = {
    schema: 'retranslate-backup',
    version: 1,
    createdAt: at('2026-12-01T00:00:00Z'),
    main: {
      reports: [],
      entries: [
        { id: 'p1', reportId: 'r', at: at('2026-12-01T10:00:00Z'), kind: 'photo', photo: blob('p1'), caption: 'visible' },
        { id: 'p2', reportId: 'r', at: at('2026-12-01T10:01:00Z'), kind: 'photo', photo: blob('p2'), caption: 'hidden' },
        { id: 'p3', reportId: 'r', at: at('2026-12-01T10:02:00Z'), kind: 'photo', photo: blob('p3'), caption: 'trashed' },
      ],
      convSessions: [],
      camShots: [],
      trash: [
        {
          id: 'p3',
          reportId: 'r',
          at: at('2026-12-01T10:02:00Z'),
          kind: 'photo',
          photo: { $blob: `backup/${ids}/blobs/trash/p3/photo`, type: 'image/jpeg' },
          deletedAt: at('2026-12-01T11:00:00Z'),
          purgeAt: at('2026-12-08T11:00:00Z'),
        },
      ],
    },
    timeline: {
      fixes: [],
      overrides: [{ id: 'entry:p2', hidden: true }],
    },
    oplog: {
      ops: [
        {
          id: 'op-cap',
          kind: 'captions',
          at: at('2026-12-01T10:00:00Z'),
          updatedAt: at('2026-12-01T10:05:00Z'),
          done: true,
          v: 1,
          data: { lines: 0, ar: false, textSaved: true, photoIds: ['p1', 'p2', 'p3'] },
        },
      ],
      texts: [],
    },
  };
  const run = buildCaptionsViewModel(parseBackup(raw)).runs[0];
  assert.deepEqual(run.photos.map((photo) => photo.entryId), ['p1']);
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
  const vm = buildCaptionsViewModel(backup, load('timeline.json').timelineFixture);
  assert.equal(vm.runs.length, 3);
});

test('nearestIndexByTime chooses the closest item, earlier on ties', () => {
  const lines = [{ at: 0 }, { at: 10_000 }, { at: 20_000 }];
  assert.equal(nearestIndexByTime([], 5_000), -1);
  assert.equal(nearestIndexByTime(lines, -1_000), 0);
  assert.equal(nearestIndexByTime(lines, 4_000), 0);
  assert.equal(nearestIndexByTime(lines, 6_000), 1);
  assert.equal(nearestIndexByTime(lines, 15_000), 1);
  assert.equal(nearestIndexByTime(lines, 99_000), 2);
});

test('captionLineWindowAtTime returns the nearest line and clamped neighbours', () => {
  const lines = [{ at: 0 }, { at: 10_000 }, { at: 20_000 }, { at: 30_000 }];
  assert.deepEqual(captionLineWindowAtTime([], 10_000), []);
  assert.deepEqual(captionLineWindowAtTime(lines, 10_000), [0, 1, 2]);
  assert.deepEqual(captionLineWindowAtTime(lines, 0), [0, 1]);
  assert.deepEqual(captionLineWindowAtTime(lines, 30_000), [2, 3]);
  assert.deepEqual(captionLineWindowAtTime(lines, 10_000, 0), [1]);
});

test('nearestPhotoIndexAtTime follows the same closest-time rule', () => {
  const photos = [{ at: 10_000 }, { at: 20_000 }];
  assert.equal(nearestPhotoIndexAtTime([], 10_000), -1);
  assert.equal(nearestPhotoIndexAtTime(photos, 14_000), 0);
  assert.equal(nearestPhotoIndexAtTime(photos, 16_000), 1);
});
