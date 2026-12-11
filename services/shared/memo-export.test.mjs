import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { parseBackup } from './backup-reader.ts';
import {
  MEMO_HTML_CONTENT_TYPE,
  MEMO_JSON_CONTENT_TYPE,
  MEMO_MARKDOWN_CONTENT_TYPE,
  buildMemoHtml,
  buildMemoJson,
  buildMemoMarkdown,
  escapeHtml,
  memoExportContentType,
  memoExportFilename,
} from './memo-export.ts';
import { buildMemoReportDetail } from './memo-view.ts';

const raw = JSON.parse(
  readFileSync(new URL('./fixtures/memos.json', import.meta.url), 'utf8'),
);
const backup = parseBackup(raw);
const detail = buildMemoReportDetail(backup, 'r-memo-day1');
const photos = raw.memoFixture.photoImages;

test('Markdown has front matter, counts, escaped text, and no private rows', () => {
  const markdown = buildMemoMarkdown(detail);
  assert.match(markdown, /^---\n/);
  assert.match(markdown, /entryCount: 4/);
  assert.match(markdown, /photoCount: 2/);
  assert.match(markdown, /title: "re:Invent 2026 1日目メモ"/);
  assert.match(markdown, /写真: キーノートのステージ/);
  assert.doesNotMatch(markdown, /<script>/);
  assert.match(markdown, /&lt;script&gt;/);
  assert.doesNotMatch(markdown, /data:image/);
  assert.doesNotMatch(markdown, /MEMO_HIDDEN_MARKER/);
  assert.doesNotMatch(markdown, /MEMO_TRASH_MARKER/);
  assert.doesNotMatch(markdown, /photoOriginal/);
  assert.doesNotMatch(markdown, /takenPos/);
  assert.doesNotMatch(markdown, /36\.1215/);
  assert.doesNotMatch(markdown, /\$blob/);
});

test('JSON is a backup-compatible projection without internal/photoOriginal fields', () => {
  const json = buildMemoJson(detail, { exportedAt: Date.parse('2026-12-03T08:00:00Z') });
  const parsed = JSON.parse(json);
  assert.equal(parsed.schema, 'retranslate-backup');
  assert.equal(parsed.version, 1);
  assert.equal(parsed.createdAt, Date.parse('2026-12-03T08:00:00Z'));
  assert.deepEqual(
    parsed.main.reports.map((report) => report.id),
    ['r-memo-day1'],
  );
  assert.deepEqual(
    parsed.main.entries.map((entry) => entry.id),
    ['e-memo-text-1', 'e-memo-photo-1', 'e-memo-photo-2', 'e-memo-text-2'],
  );
  const photo = parsed.main.entries.find((entry) => entry.id === 'e-memo-photo-2');
  assert.deepEqual(photo.photo, {
    $blob: 'backup/us-west-2:00000000-0000-0000-0000-00000000000a/blobs/entries/e-memo-photo-2/photo',
    type: 'image/jpeg',
  });
  assert.equal('photoOriginal' in photo, false);
  assert.equal('takenPos' in photo, false);
  assert.equal('hash' in photo, false);
  assert.doesNotMatch(json, /photoOriginal/);
  assert.doesNotMatch(json, /MEMO_HIDDEN_MARKER/);
  assert.doesNotMatch(json, /MEMO_TRASH_MARKER/);
  assert.doesNotMatch(json, /36\.1215/);
  assert.doesNotMatch(json, /shareHidden/);
  // Re-import through the real reader proves the exported rows stay compatible.
  const reimported = parseBackup(parsed);
  assert.equal(reimported.reports[0].title, 're:Invent 2026 1日目メモ');
  assert.deepEqual(
    reimported.entries.map((entry) => entry.id),
    ['e-memo-text-1', 'e-memo-photo-1', 'e-memo-photo-2', 'e-memo-text-2'],
  );
});

test('HTML is self-contained, escaped, print-friendly, and omits private data', () => {
  const html = buildMemoHtml(detail, {
    photos,
    generatedAt: Date.parse('2026-12-03T08:00:00Z'),
  });
  assert.match(html, /^<!doctype html>/);
  assert.match(html, /<style>/);
  assert.match(html, /@media print/);
  assert.match(html, /data:image\/png;base64,/);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /&lt;b&gt;memo&lt;\/b&gt;/);
  assert.doesNotMatch(html, /MEMO_HIDDEN_MARKER/);
  assert.doesNotMatch(html, /MEMO_TRASH_MARKER/);
  assert.doesNotMatch(html, /photoOriginal/);
  assert.doesNotMatch(html, /takenPos/);
  assert.doesNotMatch(html, /36\.1215/);
  assert.doesNotMatch(html, /https?:\/\//);
  assert.equal((html.match(/<img /g) ?? []).length, 2);
});

test('HTML rejects non-raster image data URLs and escapes attributes', () => {
  const html = buildMemoHtml(detail, {
    photos: { 'e-memo-photo-1': 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' },
  });
  assert.doesNotMatch(html, /<img /);
  assert.equal(
    escapeHtml('<img src=x onerror="alert(1)">'),
    '&lt;img src=x onerror=&quot;alert(1)&quot;&gt;',
  );
});

test('filenames and MIME types are correct for each export format', () => {
  assert.equal(memoExportFilename(detail, 'markdown'), 'memo-r-memo-day1.md');
  assert.equal(memoExportFilename(detail, 'json'), 'memo-r-memo-day1.json');
  assert.equal(memoExportFilename(detail, 'html'), 'memo-r-memo-day1.html');
  assert.equal(memoExportContentType('markdown'), MEMO_MARKDOWN_CONTENT_TYPE);
  assert.equal(memoExportContentType('json'), MEMO_JSON_CONTENT_TYPE);
  assert.equal(memoExportContentType('html'), MEMO_HTML_CONTENT_TYPE);
  assert.match(MEMO_MARKDOWN_CONTENT_TYPE, /^text\/markdown/);
  assert.match(MEMO_JSON_CONTENT_TYPE, /^application\/json/);
  assert.match(MEMO_HTML_CONTENT_TYPE, /^text\/html/);
});