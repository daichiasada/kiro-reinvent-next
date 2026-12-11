import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { parseBackup } from './backup-reader.ts';
import {
  buildMemoReportDetail,
  buildMemoReportList,
  memoEntriesForReport,
} from './memo-view.ts';

const load = () =>
  JSON.parse(readFileSync(new URL('./fixtures/memos.json', import.meta.url), 'utf8'));

test('memo fixture has two reports and counts only visible entries', () => {
  const backup = parseBackup(load());
  const reports = buildMemoReportList(backup);
  assert.deepEqual(
    reports.map((report) => report.id),
    ['r-memo-day1', 'r-memo-empty'],
  );
  assert.equal(reports[0].entryCount, 4);
  assert.equal(reports[0].photoCount, 2);
  assert.equal(reports[1].entryCount, 0);
  assert.equal(reports[1].photoCount, 0);
});

test('memo entries are chronological, exclude hidden/trash, and drop private fields', () => {
  const backup = parseBackup(load());
  const entries = memoEntriesForReport(backup, 'r-memo-day1');
  assert.deepEqual(
    entries.map((entry) => entry.id),
    ['e-memo-text-1', 'e-memo-photo-1', 'e-memo-photo-2', 'e-memo-text-2'],
  );
  const body = JSON.stringify(entries);
  assert.doesNotMatch(body, /MEMO_HIDDEN_MARKER/);
  assert.doesNotMatch(body, /MEMO_TRASH_MARKER/);
  for (const entry of entries) {
    assert.equal('photoOriginal' in entry, false);
    assert.equal('takenPos' in entry, false);
    assert.equal('hash' in entry, false);
  }
  const detail = buildMemoReportDetail(backup, 'r-memo-day1');
  assert.equal(detail?.title, 're:Invent 2026 1日目メモ');
  assert.equal(detail?.entries.length, 4);
});

test('empty report detail exists and unknown reports return undefined', () => {
  const backup = parseBackup(load());
  assert.deepEqual(buildMemoReportDetail(backup, 'r-memo-empty')?.entries, []);
  assert.equal(buildMemoReportDetail(backup, 'missing'), undefined);
});

test('memo builders do not mutate reader output', () => {
  const backup = parseBackup(load());
  const snapshot = JSON.stringify(backup);
  const deepFreeze = (value) => {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
      Object.freeze(value);
      for (const child of Object.values(value)) deepFreeze(child);
    }
    return value;
  };
  deepFreeze(backup);
  buildMemoReportList(backup);
  buildMemoReportDetail(backup, 'r-memo-day1');
  assert.equal(JSON.stringify(backup), snapshot);
});