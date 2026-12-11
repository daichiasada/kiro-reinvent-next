#!/usr/bin/env node
/**
 * Generates the synthetic backup fixtures used by backup-reader.test.mjs.
 *
 * Run: node services/shared/fixtures/make-fixtures.mjs
 *
 * Everything here is invented test data: no real backup, no real user, no
 * personal data, no AWS account id, and no AWS calls. The only identity is an
 * all-zero UUID, and the only email-shaped value permitted is user@example.com.
 */
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

const IDENTITY = 'us-west-2:00000000-0000-0000-0000-00000000000a';
const PREFIX = `backup/${IDENTITY}/`;
const blob = (store, rowId, field, type = 'image/jpeg') => ({
  $blob: `${PREFIX}blobs/${store}/${rowId}/${field}`,
  type,
});
const at = (iso) => Date.parse(iso);
const T0 = at('2026-12-01T20:00:00Z');

function write(name, value) {
  const file = path.join(here, name);
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  console.log(`wrote ${path.relative(process.cwd(), file)}`);
}

// ---------------------------------------------------------------------------
// v1-like minimal: no handson, no trash, no blobStamps, no timeline/oplog.
// ---------------------------------------------------------------------------
const v1Minimal = {
  schema: 'retranslate-backup',
  version: 1,
  createdAt: T0,
  main: {
    reports: [
      {
        id: 'r-old-1',
        title: '古いバックアップのメモ',
        createdAt: at('2026-12-01T18:00:00Z'),
        updatedAt: at('2026-12-01T19:00:00Z'),
      },
    ],
    entries: [
      {
        id: 'e-old-text',
        reportId: 'r-old-1',
        at: at('2026-12-01T18:10:00Z'),
        kind: 'text',
        text: 'キーノートのメモです。',
      },
      {
        id: 'e-old-photo',
        reportId: 'r-old-1',
        at: at('2026-12-01T18:20:00Z'),
        kind: 'photo',
        photo: blob('entries', 'e-old-photo', 'photo'),
        caption: '会場の入口',
      },
    ],
    events: [],
    plans: [],
    prefs: [],
    convSessions: [],
    camShots: [],
    askThreads: [],
    recoAi: [],
  },
  local: { currentReportId: 'r-old-1' },
  blobs: {
    [`${PREFIX}blobs/entries/e-old-photo/photo`]: 12_345,
  },
};

// ---------------------------------------------------------------------------
// Current shape: hands-on, trash, photoOriginal, EXIF metadata, hidden flags,
// operation log/caption text, blobStamps, and additive future keys.
// ---------------------------------------------------------------------------
const photoKey = `${PREFIX}blobs/entries/e-photo-1/photo`;
const originalKey = `${PREFIX}blobs/entries/e-photo-1/photoOriginal`;
const camImageKey = `${PREFIX}blobs/camShots/cam-1/image`;
const camThumbKey = `${PREFIX}blobs/camShots/cam-1/thumb`;
const handsonImageKey = `${PREFIX}blobs/handson/shot-1/image`;
const handsonThumbKey = `${PREFIX}blobs/handson/shot-1/thumb`;
const trashPhotoKey = `${PREFIX}blobs/trash/e-trash-1/photo`;

const current = {
  schema: 'retranslate-backup',
  version: 1,
  createdAt: at('2026-12-03T08:00:00Z'),
  main: {
    reports: [
      {
        id: 'r-current-1',
        title: 're:Invent 2026 メモ',
        createdAt: at('2026-12-01T17:00:00Z'),
        updatedAt: at('2026-12-03T07:30:00Z'),
        output: '# 3 日間のまとめ\n\n- セッションとハンズオンの記録',
      },
    ],
    entries: [
      {
        id: 'e-text-1',
        reportId: 'r-current-1',
        at: at('2026-12-01T17:05:00Z'),
        kind: 'text',
        text: 'Nova 2 Lite の発表を確認する。',
        futureRowField: 'unknown fields must be ignored',
      },
      {
        id: 'e-photo-1',
        reportId: 'r-current-1',
        at: at('2026-12-01T17:10:00Z'),
        kind: 'photo',
        photo: blob('entries', 'e-photo-1', 'photo'),
        photoOriginal: blob('entries', 'e-photo-1', 'photoOriginal'),
        caption: 'キーノートのステージ',
        rev: 2,
        rotation: 90,
        takenAt: at('2026-12-01T17:09:30Z'),
        takenPos: { lat: 36.1215, lng: -115.1697 },
        hash: { sha256: 'a'.repeat(64), dhash: '0123456789abcdef', v: 1 },
      },
    ],
    events: [],
    plans: [],
    prefs: [],
    convSessions: [
      {
        id: 'conv-1',
        startedAt: at('2026-12-01T18:00:00Z'),
        endedAt: at('2026-12-01T18:05:00Z'),
        title: 'セッション後の質問',
        titleSource: 'ai',
        partner: 'Example Partner',
        langs: ['en', 'ja'],
        items: [
          {
            at: at('2026-12-01T18:00:10Z'),
            lang: 'en',
            original: 'How does the backup work?',
            translated: 'バックアップはどう動きますか？',
          },
          {
            at: at('2026-12-01T18:01:00Z'),
            lang: 'ja',
            original: '読み取り専用です。',
            translated: 'It is read-only.',
          },
        ],
      },
    ],
    camShots: [
      {
        id: 'cam-1',
        at: at('2026-12-01T19:00:00Z'),
        image: blob('camShots', 'cam-1', 'image'),
        thumb: blob('camShots', 'cam-1', 'thumb'),
        width: 1280,
        height: 960,
        boxes: [
          {
            id: 0,
            text: 'RESERVE',
            translated: '予約',
            left: 0.1,
            top: 0.2,
            width: 0.3,
            height: 0.05,
          },
        ],
        explain: { question: 'これは何？', text: '予約の案内です。' },
        venue: 'Example Venue',
      },
    ],
    askThreads: [],
    recoAi: [],
    trash: [
      {
        id: 'e-trash-1',
        reportId: 'r-current-1',
        at: at('2026-12-01T17:20:00Z'),
        kind: 'photo',
        photo: blob('trash', 'e-trash-1', 'photo'),
        caption: '重複として削除した写真',
        takenAt: at('2026-12-01T17:19:00Z'),
        takenPos: { lat: 36.1215, lng: -115.1697 },
        deletedAt: at('2026-12-02T10:00:00Z'),
        purgeAt: at('2026-12-09T10:00:00Z'),
        deletedV: 123456,
      },
    ],
    // Unknown future main-store key: the reader must ignore it.
    futureStore: [{ id: 'future-row', value: 1 }],
  },
  timeline: {
    fixes: [
      {
        ts: at('2026-12-01T18:30:00Z'),
        lat: 36.122,
        lng: -115.17,
        placeId: 'example-venue',
      },
    ],
    overrides: [
      {
        id: 'entry:e-photo-1',
        hidden: true,
        shareHidden: true,
        cover: true,
        start: at('2026-12-01T17:10:00Z'),
        end: at('2026-12-01T17:10:00Z'),
        attachTo: null,
      },
      {
        id: 'manual:00000000-0000-0000-0000-00000000001a',
        manual: {
          title: 'Example Expo Hall',
          placeId: 'example-expo',
          text: '手動で追加した滞在',
          start: at('2026-12-01T12:00:00Z'),
          end: at('2026-12-01T13:00:00Z'),
        },
      },
    ],
  },
  oplog: {
    ops: [
      {
        id: 'op-captions-1',
        kind: 'captions',
        at: at('2026-12-01T17:30:00Z'),
        end: at('2026-12-01T17:40:00Z'),
        updatedAt: at('2026-12-01T17:40:00Z'),
        done: true,
        v: 1,
        data: {
          lines: 2,
          ar: false,
          textSaved: true,
          stability: 'high',
          photoIds: ['e-photo-1'],
        },
      },
      {
        id: 'op-report-1',
        kind: 'report',
        at: at('2026-12-03T07:00:00Z'),
        updatedAt: at('2026-12-03T07:01:00Z'),
        done: true,
        v: 1,
        data: {
          op: 'memo',
          reportId: 'r-current-1',
          title: 're:Invent 2026 メモ',
          photoCount: 1,
          formats: ['markdown'],
        },
      },
    ],
    texts: [
      {
        id: 'op-captions-1',
        at: at('2026-12-01T17:30:00Z'),
        lines: [
          {
            at: at('2026-12-01T17:31:00Z'),
            en: 'Welcome to re:Invent.',
            ja: 're:Invent へようこそ。',
          },
        ],
        bytes: 512,
        summary: {
          overview: '基調講演の冒頭',
          points: ['新機能の概要'],
          notes: ['Example Service'],
          createdAt: at('2026-12-01T17:45:00Z'),
          model: 'us.amazon.nova-2-lite-v1:0',
          sampled: false,
        },
      },
    ],
  },
  local: {
    currentReportId: 'r-current-1',
    timelineRec: 'on',
    oplogOn: 'on',
    oplogCaptionText: 'on',
    tlShowOps: 'off',
    convSettings: '{"langs":["en","ja"]}',
    futureLocalKey: 'ignored',
  },
  handson: {
    version: 1,
    labs: [
      {
        id: 'lab-1',
        title: 'Example Hands-on Lab',
        startedAt: at('2026-12-02T16:00:00Z'),
        endedAt: at('2026-12-02T17:00:00Z'),
        sessionItemId: 'event-example-1',
        note: 'ラボのメモ',
        updatedAt: at('2026-12-02T17:00:00Z'),
      },
    ],
    shots: [
      {
        id: 'shot-1',
        labId: 'lab-1',
        at: at('2026-12-02T16:10:00Z'),
        image: blob('handson', 'shot-1', 'image'),
        thumb: blob('handson', 'shot-1', 'thumb'),
        ocrText: 'Create a bucket',
        note: '手順 1',
        source: 'pc',
        stepNo: 1,
        navigator: {
          kind: 'next',
          question: '次は何をしますか？',
          answer: '公式ドキュメントの手順を確認します。',
          sources: [
            {
              n: 1,
              url: 'https://docs.aws.amazon.com/example/',
              title: 'Example documentation',
            },
          ],
          grounded: true,
          at: at('2026-12-02T16:11:00Z'),
        },
      },
    ],
  },
  blobs: {
    [photoKey]: 234_567,
    [originalKey]: 345_678,
    [camImageKey]: 45_678,
    [camThumbKey]: 4_567,
    [handsonImageKey]: 56_789,
    [handsonThumbKey]: 5_678,
    [trashPhotoKey]: 67_890,
  },
  blobStamps: {
    [photoKey]: '234567:2',
    [originalKey]: '345678:0',
    [camImageKey]: '45678:0',
    [camThumbKey]: '4567:0',
    [handsonImageKey]: '56789:0',
    [handsonThumbKey]: '5678:0',
    [trashPhotoKey]: '67890:0',
  },
  // Unknown future top-level key: the reader must ignore it.
  futureFeature: { version: 99, payload: 'not part of the reader' },
};

write('v1-minimal.json', v1Minimal);
write('current.json', current);