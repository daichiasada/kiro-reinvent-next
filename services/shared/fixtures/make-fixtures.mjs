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
import { deflateSync } from 'node:zlib';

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

// ---------------------------------------------------------------------------
// T-050 timeline fixture: a purpose-built, synthetic owner timeline.
//
// The `timelineFixture` top-level key is intentionally unknown to
// backup-reader (which must ignore it). It carries reference data the old
// backup schema does not have: a session catalog, place display names, the
// explicit day range (including an empty day), and tiny generated PNGs for
// the web view. All personal rows use the normal backup shape.
// ---------------------------------------------------------------------------
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
/** A solid RGB PNG data URL, generated without any image library. */
function timelinePng(width, height, [r, g, b]) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const stride = width * 3 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * stride + 1 + x * 3;
      raw[i] = r;
      raw[i + 1] = g;
      raw[i + 2] = b;
    }
  }
  const file = Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
  return `data:image/png;base64,${file.toString('base64')}`;
}

const timelinePhotoIds = [
  'e-photo-k1',
  'e-photo-k2',
  'e-photo-k3',
  'e-photo-k4',
  'e-photo-k5',
  'e-photo-k6',
  'e-photo-k7',
  'e-photo-burst1',
  'e-photo-burst2',
  'e-photo-burst3',
  'e-photo-burst4',
  'e-photo-manual',
  'e-photo-late1',
  'e-photo-late2',
  'e-photo-late3',
  'e-photo-late4',
  'e-photo-late5',
  'e-photo-late6',
  'e-photo-late7',
  'e-photo-late8',
  'e-photo-late9',
  'e-photo-late10',
  'e-photo-late11',
  'e-photo-late12',
  'e-photo-late13',
  'e-photo-late14',
  'e-photo-day2-1',
  'e-photo-day2-2',
  'e-photo-day2-single',
  'e-hidden-photo',
  'e-trash-photo',
  'e-photo-takenpos',
  'e-photo-nofix',
];
const PHOTO_COLOURS = [
  [40, 110, 200],
  [40, 150, 90],
  [200, 120, 40],
  [140, 80, 180],
  [200, 70, 90],
  [30, 150, 170],
];
const photoImages = Object.fromEntries(
  timelinePhotoIds.map((id, index) => [
    id,
    timelinePng(24, 24, PHOTO_COLOURS[index % PHOTO_COLOURS.length]),
  ]),
);

const D1 = (time) => at(`2026-12-01T${time}Z`);
const D2 = (time) => at(`2026-12-02T${time}Z`);
const D3 = (time) => at(`2026-12-03T${time}Z`);
// T-052: an old location-history day. It is more than seven days older than
// the fixture's current day, so it proves the map is not the 24-hour team
// sharing view.
const OLD = (time) => at(`2026-11-20T${time}Z`);
const VENETIAN = { lat: 36.1215, lng: -115.1697 };
const EXPO = { lat: 36.13, lng: -115.16 };
const HOTEL = { lat: 36.115, lng: -115.175 };
const fix = (ts, point, placeId) => ({ ts, lat: point.lat, lng: point.lng, placeId });
const photoEntry = (id, atMs, caption, extra = {}) => ({
  id,
  reportId: 'r-timeline',
  at: atMs,
  kind: 'photo',
  photo: blob('entries', id, 'photo'),
  caption,
  ...extra,
});

// T-051 conversation half: three completely synthetic saved sessions. The
// long untitled one has 250 turns so the detail view exercises its 200-turn
// page size. Times are chosen so the untitled fallback is `会話 15:02`.
const aiConversationStart = D2('22:10:00');
const userConversationStart = D1('20:32:00');
const longConversationStart = D2('23:02:00');
const longConversationItems = Array.from({ length: 250 }, (_, index) => {
  const turn = index + 1;
  const last = turn === 250;
  const lang = last ? 'en' : index % 2 === 0 ? 'en' : 'ja';
  return {
    at: longConversationStart + index * 7_000,
    lang,
    original: last
      ? 'This is the final saved turn.'
      : lang === 'en'
        ? `Long conversation turn ${turn}.`
        : `長い会話の発話 ${turn}。`,
    translated: last
      ? 'これが最後の保存された発話です。'
      : lang === 'en'
        ? `長い会話の発話 ${turn}。`
        : `Long conversation turn ${turn}.`,
  };
});
const conversationSessions = [
  {
    id: 'conv-ai-runtime',
    startedAt: aiConversationStart,
    endedAt: D2('22:18:00'),
    title: 'AgentCore Runtime と Gateway の質問',
    titleSource: 'ai',
    langs: ['en', 'ja'],
    items: [
      {
        at: aiConversationStart + 10_000,
        lang: 'en',
        original: 'How does the runtime keep session state?',
        translated: 'ランタイムはどのようにセッション状態を保持しますか？',
      },
      {
        at: aiConversationStart + 65_000,
        lang: 'ja',
        original: 'セッションごとに状態を分けています。',
        translated: 'State is kept separately for each session.',
      },
      {
        at: aiConversationStart + 130_000,
        lang: 'en',
        original: 'Can the gateway share tools between agents?',
        translated: 'ゲートウェイはエージェント間でツールを共有できますか？',
      },
      {
        at: aiConversationStart + 200_000,
        lang: 'ja',
        original: '共有する場合もアクセス権限は分けたままです。',
        translated: 'Sharing still keeps access permissions separated.',
      },
    ],
  },
  {
    id: 'conv-user-serverless',
    startedAt: userConversationStart,
    endedAt: D1('20:41:00'),
    title: '展示ブースで話したサーバーレスのこと',
    titleSource: 'user',
    langs: ['ja', 'en'],
    items: [
      {
        at: userConversationStart + 12_000,
        lang: 'ja',
        original: 'イベント駆動の構成を相談しました。',
        translated: 'We discussed an event-driven architecture.',
      },
      {
        at: userConversationStart + 90_000,
        lang: 'en',
        original: 'Queues absorb the traffic spikes.',
        translated: 'キューがトラフィックの急増を吸収します。',
      },
      {
        at: userConversationStart + 175_000,
        lang: 'ja',
        original: '再試行と冪等性も確認できました。',
        translated: 'We also confirmed retries and idempotency.',
      },
    ],
  },
  {
    id: 'conv-long-untitled',
    startedAt: longConversationStart,
    endedAt: D2('23:35:00'),
    langs: ['en', 'ja'],
    items: longConversationItems,
  },
];

const timelineBackup = {
  schema: 'retranslate-backup',
  version: 1,
  createdAt: D2('08:00:00'),
  main: {
    reports: [
      {
        id: 'r-timeline',
        title: 're:Invent 2026 合成タイムライン',
        createdAt: D1('08:00:00'),
        updatedAt: D2('08:00:00'),
      },
    ],
    entries: [
      {
        id: 'e-memo-keynote',
        reportId: 'r-timeline',
        at: D1('18:10:00'),
        kind: 'text',
        text: 'キーノートの要点: AgentCore と Nova 2 Lite。\n後で共有メモにまとめる。',
      },
      photoEntry('e-photo-k1', D1('17:10:00'), 'キーノート 1', { takenAt: D1('17:09:30') }),
      photoEntry('e-photo-k2', D1('17:12:00'), 'キーノート 2'),
      photoEntry('e-photo-k3', D1('17:14:00'), 'キーノート 3'),
      photoEntry('e-photo-k4', D1('17:16:00'), 'キーノート 4'),
      photoEntry('e-photo-k5', D1('17:18:00'), 'キーノート 5'),
      photoEntry('e-photo-k6', D1('17:20:00'), 'キーノート 6'),
      photoEntry('e-photo-k7', D1('17:22:00'), 'キーノート 7'),
      photoEntry('e-photo-burst1', D1('19:40:00'), 'Expo 1'),
      photoEntry('e-photo-burst2', D1('19:43:00'), 'Expo 2'),
      photoEntry('e-photo-burst3', D1('19:46:00'), 'Expo 3'),
      photoEntry('e-photo-burst4', D1('19:49:00'), 'Expo 4'),
      // takenAt (17:21) would attach this to the keynote; the manual edit
      // moves it to 20:05, proving manual > takenAt > at.
      photoEntry('e-photo-manual', D1('20:10:00'), '手動で時刻を修正した写真', {
        takenAt: D1('17:21:00'),
      }),
      photoEntry('e-photo-late1', D1('20:30:00'), '夜の写真 1'),
      photoEntry('e-photo-late2', D1('20:33:00'), '夜の写真 2'),
      photoEntry('e-photo-late3', D1('20:36:00'), '夜の写真 3'),
      photoEntry('e-photo-late4', D1('20:39:00'), '夜の写真 4'),
      photoEntry('e-photo-late5', D1('20:42:00'), '夜の写真 5'),
      photoEntry('e-photo-late6', D1('20:45:00'), '夜の写真 6'),
      photoEntry('e-photo-late7', D1('20:48:00'), '夜の写真 7'),
      photoEntry('e-photo-late8', D1('20:51:00'), '夜の写真 8'),
      photoEntry('e-photo-late9', D1('21:30:00'), '夜の写真 9'),
      photoEntry('e-photo-late10', D1('21:34:00'), '夜の写真 10'),
      photoEntry('e-photo-late11', D1('21:38:00'), '夜の写真 11'),
      photoEntry('e-photo-late12', D1('21:42:00'), '夜の写真 12'),
      photoEntry('e-photo-late13', D1('21:46:00'), '夜の写真 13'),
      photoEntry('e-photo-late14', D1('21:50:00'), '夜の写真 14'),
      photoEntry('e-hidden-photo', D1('17:11:00'), 'HIDDEN_TIMELINE_MARKER', {
        takenPos: { lat: VENETIAN.lat, lng: VENETIAN.lng },
      }),
      {
        id: 'e-memo-day2',
        reportId: 'r-timeline',
        at: D2('17:30:00'),
        kind: 'text',
        text: 'AgentCore deep dive のメモ。Runtime と Gateway を確認する。',
      },
      photoEntry('e-photo-day2-1', D2('17:12:00'), 'AgentCore 1'),
      photoEntry('e-photo-day2-2', D2('17:15:00'), 'AgentCore 2'),
      photoEntry('e-photo-day2-single', D2('18:30:00'), '会場の外', {
        // A nearby fix (18:40) wins over this EXIF position on the map.
        takenPos: { lat: 36.14, lng: -115.17 },
      }),
      // No fix is within 15 minutes, so this photo appears only through its
      // own EXIF position.
      photoEntry('e-photo-takenpos', D2('15:00:00'), 'EXIF 位置の写真', {
        takenPos: { lat: 36.1305, lng: -115.1605 },
      }),
      // Neither a nearby fix nor takenPos: the map must omit this photo.
      photoEntry('e-photo-nofix', D2('15:05:00'), 'NO_FIX_PHOTO_MARKER'),
    ],
    convSessions: conversationSessions,
    camShots: [],
    trash: [
      {
        ...photoEntry('e-trash-photo', D2('17:13:00'), 'TRASH_TIMELINE_MARKER'),
        deletedAt: D2('20:00:00'),
        purgeAt: D2('20:00:00') + 7 * 24 * 60 * 60_000,
        deletedV: 1,
      },
    ],
  },
  timeline: {
    fixes: [
      // 2026-12-01: keynote, expo, hotel, and a late-night move.
      fix(D1('17:05:00'), VENETIAN, 'venetian'),
      fix(D1('17:15:00'), VENETIAN, 'venetian'),
      fix(D1('17:25:00'), VENETIAN, 'venetian'),
      fix(D1('19:35:00'), EXPO, 'expo'),
      fix(D1('19:50:00'), EXPO, 'expo'),
      fix(D1('20:05:00'), HOTEL, 'hotel'),
      fix(D1('20:30:00'), HOTEL, 'hotel'),
      fix(D1('20:50:00'), HOTEL, 'hotel'),
      fix(D1('21:30:00'), VENETIAN, 'venetian'),
      fix(D1('21:50:00'), VENETIAN, 'venetian'),
      // 2026-12-02: the original day-2 track plus an earlier session fix.
      fix(D2('17:10:00'), VENETIAN, 'venetian'),
      fix(D2('18:40:00'), VENETIAN, 'venetian'),
      fix(D2('18:45:00'), VENETIAN, 'venetian'),
      fix(D2('19:40:00'), EXPO, 'expo'),
      fix(D2('19:50:00'), EXPO, 'expo'),
      // 2026-11-20: an old local day; the map must still show it.
      fix(OLD('16:00:00'), HOTEL, 'hotel'),
      fix(OLD('16:20:00'), HOTEL, 'hotel'),
      fix(OLD('16:45:00'), VENETIAN, 'venetian'),
      fix(OLD('17:00:00'), VENETIAN, 'venetian'),
    ],
    overrides: [
      { id: 'entry:e-photo-k4', cover: true },
      { id: 'entry:e-hidden-photo', hidden: true, shareHidden: true },
      { id: 'entry:e-photo-manual', start: D1('20:05:00') },
      { id: 'op:op-captions-day1', linkEvent: 'session:keynote' },
      { id: 'op:op-captions-day2', linkEvent: 'session:agentcore' },
      {
        id: 'manual:stay-expo',
        manual: {
          title: 'Example Expo Hall',
          placeId: 'expo',
          text: '合成データの滞在メモ。ブースを回った。',
          start: D2('19:00:00'),
          end: D2('19:30:00'),
        },
      },
    ],
  },
  oplog: {
    ops: [
      {
        id: 'op-captions-day1',
        kind: 'captions',
        at: D1('17:20:00'),
        end: D1('17:40:00'),
        updatedAt: D1('17:40:00'),
        done: true,
        v: 1,
        data: {
          lines: 8,
          ar: false,
          textSaved: true,
          stability: 'high',
          photoIds: ['e-photo-k6', 'e-photo-k7'],
        },
      },
      {
        id: 'op-captions-day2',
        kind: 'captions',
        at: D2('17:05:00'),
        end: D2('17:25:00'),
        updatedAt: D2('17:25:00'),
        done: true,
        v: 1,
        data: {
          lines: 8,
          ar: false,
          textSaved: true,
          photoIds: ['e-photo-day2-1', 'e-photo-day2-2'],
        },
      },
      {
        // A saved run without a summary exercises the no-AI placeholder.
        id: 'op-captions-day2-nosummary',
        kind: 'captions',
        at: D2('18:20:00'),
        end: D2('18:35:00'),
        updatedAt: D2('18:35:00'),
        done: true,
        v: 1,
        data: {
          lines: 2,
          ar: false,
          textSaved: true,
        },
      },
    ],
    texts: [
      {
        id: 'op-captions-day1',
        at: D1('17:20:00'),
        lines: [
          { at: D1('17:21:00'), en: 'Welcome to the session.', ja: 'セッションへようこそ。' },
          { at: D1('17:23:00'), en: 'Today we will talk about agents and serverless.', ja: '今日はエージェントとサーバーレスについて話します。' },
          { at: D1('17:25:00'), en: 'AgentCore helps you run agents.', ja: 'AgentCore はエージェントの実行を助けます。' },
          { at: D1('17:27:00'), en: 'Nova 2 Lite is fast and small.', ja: 'Nova 2 Lite は高速で小型です。' },
          { at: D1('17:30:00'), en: 'Let us look at a simple data example.', ja: '簡単なデータの例を見てみましょう。' },
          { at: D1('17:33:00'), en: 'The runtime keeps session state with security and observability.', ja: 'ランタイムがセキュリティと可観測性を備えてセッションの状態を保ちます。' },
          { at: D1('17:36:00'), en: 'Thank you for listening.', ja: 'ご清聴ありがとうございました。' },
          { at: D1('17:38:00'), en: 'Please enjoy the rest of the day.', ja: '今日の残りもお楽しみください。' },
        ],
        bytes: 2048,
        summary: {
          overview: 'キーノートの字幕要約',
          points: ['AgentCore の発表', 'Nova 2 Lite', 'ランタイムの仕組み'],
          notes: ['AgentCore', 'Nova 2 Lite', 'Runtime'],
          createdAt: D1('17:45:00'),
          model: 'us.amazon.nova-2-lite-v1:0',
          sampled: false,
        },
      },
      {
        id: 'op-captions-day2',
        at: D2('17:05:00'),
        lines: [
          { at: D2('17:06:00'), en: 'Welcome back to the deep dive.', ja: '深掘りセッションへようこそ。' },
          { at: D2('17:08:00'), en: 'We start with the runtime.', ja: '最初はランタイムです。' },
          { at: D2('17:11:00'), en: 'Next is the gateway.', ja: '次はゲートウェイです。' },
          { at: D2('17:14:00'), en: 'Here is the architecture.', ja: 'アーキテクチャを見ていきます。' },
          { at: D2('17:17:00'), en: 'Identity keeps data separate.', ja: 'アイデンティティがデータを分離します。' },
          { at: D2('17:20:00'), en: 'You can deploy with one command.', ja: '1 つのコマンドでデプロイできます。' },
          { at: D2('17:22:00'), en: 'Observability is built in.', ja: '可観測性も組み込まれています。' },
          { at: D2('17:24:00'), en: 'Questions are welcome.', ja: '質問を受け付けます。' },
        ],
        bytes: 2048,
        summary: {
          overview: 'AgentCore の深掘り',
          points: ['Runtime', 'Gateway', '可観測性'],
          notes: ['AgentCore', 'Runtime', 'Gateway'],
          createdAt: D2('17:30:00'),
          model: 'us.amazon.nova-2-lite-v1:0',
          sampled: false,
        },
      },
      {
        id: 'op-captions-day2-nosummary',
        at: D2('18:20:00'),
        lines: [
          { at: D2('18:21:00'), en: 'This is a short saved caption.', ja: 'これは短い保存字幕です。' },
          { at: D2('18:28:00'), en: 'It has no summary yet.', ja: 'まだ要約はありません。' },
        ],
        bytes: 256,
      },
    ],
  },
  local: { currentReportId: 'r-timeline' },
  blobs: Object.fromEntries(
    timelinePhotoIds.map((id) => [
      `${PREFIX}blobs/entries/${id}/photo`,
      1234,
    ]),
  ),
  // Unknown to the reader: reference data + fixture images for T-050.
  timelineFixture: {
    // The synthetic T-054 session catalog spans these three days.
    days: ['2026-12-01', '2026-12-02', '2026-12-03'],
    places: {
      venetian: 'The Venetian',
      expo: 'Example Expo Hall',
      hotel: 'Example Hotel',
    },
    // Explicit reference rows keep the T-050 timeline stable now that the
    // fixture also carries rich location fixes for the map. When present,
    // the view-model intentionally skips fix-derived stay/move rows.
    visits: [
      {
        id: 'visit:stay-venetian',
        kind: 'stay',
        start: D2('18:40:00'),
        end: D2('18:45:00'),
        placeId: 'venetian',
        placeName: 'The Venetian',
        status: 'confirmed',
      },
      {
        id: 'visit:move-expo',
        kind: 'move',
        start: D2('18:45:00'),
        end: D2('19:40:00'),
        placeId: 'expo',
        placeName: 'Example Expo Hall',
        fromPlaceName: 'The Venetian',
        status: 'confirmed',
      },
      {
        id: 'visit:stay-expo',
        kind: 'stay',
        start: D2('19:40:00'),
        end: D2('19:50:00'),
        placeId: 'expo',
        placeName: 'Example Expo Hall',
        status: 'confirmed',
      },
    ],
    sessions: [
      {
        id: 'session:keynote',
        title: 're:Invent 2026 Opening Keynote',
        titleJa: 're:Invent 2026 オープニングキーノート',
        code: 'KEY001',
        typeLabel: 'Keynote',
        format: 'keynote',
        formatLabel: '基調講演',
        topics: ['agent', 'agentcore', 'nova', 'serverless', 'data', 'runtime', 'security'],
        level: 0,
        levelLabel: '',
        trackId: 'track-ai',
        trackJa: 'AI',
        venueId: 'venetian',
        venue: 'The Venetian',
        room: 'Palazzo Ballroom',
        start: D1('17:00:00'),
        end: D1('18:00:00'),
        status: 'confirmed',
      },
      {
        // The one already-planned session. T-054 must not score or recommend it.
        id: 'session:serverless',
        title: 'Serverless event-driven patterns',
        titleJa: 'サーバーレス イベント駆動パターン',
        code: 'SVS301',
        typeLabel: 'Session',
        format: 'breakout',
        formatLabel: 'ブレイクアウト',
        topics: ['serverless', 'event-driven', 'queues', 'idempotency'],
        level: 300,
        levelLabel: '300',
        trackId: 'track-serverless',
        trackJa: 'サーバーレス',
        venueId: 'venetian',
        venue: 'The Venetian',
        room: 'Room 101',
        start: D1('18:30:00'),
        end: D1('19:30:00'),
        status: 'planned',
      },
      {
        // Overlaps the planned SVS301: it must stay in the picks with a warning.
        id: 'session:serverless-observability',
        title: 'Serverless observability clinic',
        titleJa: 'サーバーレス可観測性クリニック',
        code: 'SVS205',
        typeLabel: 'Session',
        format: 'chalk-talk',
        formatLabel: 'チョークトーク',
        topics: ['serverless', 'observability', 'runtime', 'tracing'],
        level: 200,
        levelLabel: '200',
        trackId: 'track-serverless',
        trackJa: 'サーバーレス',
        venueId: 'conference',
        venue: 'Example Conference Center',
        room: 'Studio B',
        start: D1('18:45:00'),
        end: D1('19:15:00'),
        status: 'confirmed',
      },
      {
        // Already started relative to the T-054 fixture clock (18:05Z).
        id: 'session:security-operations',
        title: 'Security operations foundations',
        titleJa: 'セキュリティ運用の基礎',
        code: 'SEC301',
        typeLabel: 'Session',
        format: 'session',
        formatLabel: 'セッション',
        topics: ['security', 'identity', 'operations'],
        level: 300,
        levelLabel: '300',
        trackId: 'track-security',
        trackJa: 'セキュリティ',
        venueId: 'conference',
        venue: 'Example Conference Center',
        room: 'Hall C',
        start: D1('17:30:00'),
        end: D1('18:15:00'),
        status: 'confirmed',
      },
      {
        id: 'session:agentcore',
        title: 'AgentCore deep dive',
        titleJa: 'AgentCore 深掘り',
        code: 'AIM402',
        typeLabel: 'Session',
        format: 'workshop',
        formatLabel: 'ワークショップ',
        topics: ['agent', 'agentcore', 'runtime', 'gateway', 'observability', 'nova'],
        level: 400,
        levelLabel: '400',
        trackId: 'track-ai',
        trackJa: 'AI',
        venueId: 'venetian',
        venue: 'The Venetian',
        room: 'Room 202',
        start: D2('17:00:00'),
        end: D2('18:00:00'),
        status: 'confirmed',
      },
      {
        // Same code as session:agentcore: T-054 must dedupe by code.
        id: 'session:agentcore-repeat',
        title: 'AgentCore deep dive (repeat)',
        titleJa: 'AgentCore 深掘り（再放送）',
        code: 'AIM402',
        typeLabel: 'Session',
        format: 'session',
        formatLabel: 'セッション',
        topics: ['agent', 'agentcore', 'runtime', 'gateway', 'observability', 'nova'],
        level: 400,
        levelLabel: '400',
        trackId: 'track-ai',
        trackJa: 'AI',
        venueId: 'conference',
        venue: 'Example Conference Center',
        room: 'Hall D',
        start: D2('18:30:00'),
        end: D2('19:30:00'),
        status: 'confirmed',
      },
      {
        id: 'session:evening',
        title: 'Evening social (inferred)',
        titleJa: 'イブニングソーシャル (推定)',
        code: 'SOC100',
        typeLabel: 'Social',
        format: 'social',
        formatLabel: 'ソーシャル',
        topics: ['community', 'networking'],
        level: 0,
        levelLabel: '',
        trackId: 'track-community',
        trackJa: 'コミュニティ',
        venueId: 'hotel',
        venue: 'Example Hotel',
        room: 'Lounge',
        start: D2('20:00:00'),
        end: D2('20:30:00'),
        status: 'inferred',
      },
      {
        id: 'session:platform-engineering',
        title: 'Platform engineering with observability',
        titleJa: '可観測性で進めるプラットフォームエンジニアリング',
        code: 'DOP201',
        typeLabel: 'Session',
        format: 'breakout',
        formatLabel: 'ブレイクアウト',
        topics: ['platform', 'observability', 'deploy', 'operations'],
        level: 200,
        levelLabel: '200',
        trackId: 'track-devops',
        trackJa: 'DevOps',
        venueId: 'conference',
        venue: 'Example Conference Center',
        room: 'Hall A',
        start: D2('16:00:00'),
        end: D2('17:00:00'),
        status: 'confirmed',
      },
      {
        id: 'session:data-lakehouse',
        title: 'Data lakehouse for analytics',
        titleJa: '分析のためのデータレイクハウス',
        code: 'DAT301',
        typeLabel: 'Session',
        format: 'workshop',
        formatLabel: 'ワークショップ',
        topics: ['data', 'lakehouse', 'analytics', 'deploy'],
        level: 300,
        levelLabel: '300',
        trackId: 'track-data',
        trackJa: 'データ',
        venueId: 'conference',
        venue: 'Example Conference Center',
        room: 'Lab 1',
        start: D2('19:00:00'),
        end: D2('20:00:00'),
        status: 'confirmed',
      },
      {
        id: 'session:reliable-agents',
        title: 'Reliable agents with runtime and identity',
        titleJa: 'ランタイムとアイデンティティで作る信頼できるエージェント',
        code: 'AIM301',
        typeLabel: 'Session',
        format: 'session',
        formatLabel: 'セッション',
        topics: ['agent', 'runtime', 'identity', 'security', 'observability'],
        level: 300,
        levelLabel: '300',
        trackId: 'track-ai',
        trackJa: 'AI',
        venueId: 'venetian',
        venue: 'The Venetian',
        room: 'Room 303',
        start: D2('21:00:00'),
        end: D2('22:00:00'),
        status: 'confirmed',
      },
      {
        id: 'session:serverless-scale',
        title: 'Serverless at scale',
        titleJa: '大規模サーバーレス',
        code: 'SVS401',
        typeLabel: 'Session',
        format: 'breakout',
        formatLabel: 'ブレイクアウト',
        topics: ['serverless', 'scale', 'event-driven', 'deploy'],
        level: 400,
        levelLabel: '400',
        trackId: 'track-serverless',
        trackJa: 'サーバーレス',
        venueId: 'conference',
        venue: 'Example Conference Center',
        room: 'Hall E',
        start: D3('17:00:00'),
        end: D3('18:00:00'),
        status: 'confirmed',
      },
      {
        // Resident all-day expo: present in the catalog, never recommended,
        // and excluded from timeline photo grouping.
        id: 'session:expo-resident',
        title: 'Resident expo: builders lounge',
        titleJa: '常設エキスポ: ビルダーズラウンジ',
        code: 'EXPO00',
        typeLabel: 'Expo',
        format: 'expo',
        formatLabel: 'エキスポ',
        resident: true,
        topics: ['expo', 'community'],
        level: 0,
        levelLabel: '',
        trackId: 'track-expo',
        trackJa: 'エキスポ',
        venueId: 'expo',
        venue: 'Example Expo Hall',
        room: 'All halls',
        start: D1('08:00:00'),
        end: D3('18:00:00'),
        status: 'confirmed',
      },
    ],
    // Offline map reference data. The SVG map draws this GeoJSON-shaped outline
    // and a generated grid instead of loading external tiles.
    map: {
      bounds: { west: -115.19, south: 36.105, east: -115.145, north: 36.145 },
      gridStep: 0.005,
      geojson: {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: { id: 'synthetic-venetian', name: 'Synthetic Venetian outline' },
            geometry: {
              type: 'Polygon',
              coordinates: [[
                [-115.172, 36.119],
                [-115.167, 36.119],
                [-115.167, 36.124],
                [-115.172, 36.124],
                [-115.172, 36.119],
              ]],
            },
          },
          {
            type: 'Feature',
            properties: { id: 'synthetic-expo', name: 'Synthetic Expo outline' },
            geometry: {
              type: 'Polygon',
              coordinates: [[
                [-115.162, 36.128],
                [-115.158, 36.128],
                [-115.158, 36.132],
                [-115.162, 36.132],
                [-115.162, 36.128],
              ]],
            },
          },
        ],
      },
    },
    photoImages,
  },
};

write('timeline.json', timelineBackup);

// ---------------------------------------------------------------------------
// T-053 memo fixture: a separate synthetic backup so the memo reports do not
// add rows to the T-050 timeline's entry set. Two reports: one with text and
// photo entries (including hidden/trash/photoOriginal rows that must not be
// shown or exported), and one empty. Photo bytes are generated PNGs; the
// `memoFixture` block is intentionally unknown to the backup reader.
// ---------------------------------------------------------------------------
const memoPhotoImages = {
  'e-memo-photo-1': timelinePng(64, 64, [40, 110, 200]),
  'e-memo-photo-2': timelinePng(64, 64, [200, 120, 40]),
};

const memoBackup = {
  schema: 'retranslate-backup',
  version: 1,
  createdAt: D2('09:00:00'),
  main: {
    reports: [
      {
        id: 'r-memo-day1',
        title: 're:Invent 2026 1日目メモ',
        createdAt: D1('16:30:00'),
        updatedAt: D2('08:30:00'),
      },
      {
        id: 'r-memo-empty',
        title: '空のレポート',
        createdAt: D2('08:00:00'),
        updatedAt: D2('08:00:00'),
      },
    ],
    // Deliberately out of chronological order: the memo view must sort by
    // `at` (with a stable id tie-break), not by the backup array order.
    entries: [
      {
        id: 'e-memo-photo-2',
        reportId: 'r-memo-day1',
        at: D1('17:20:00'),
        kind: 'photo',
        photo: blob('entries', 'e-memo-photo-2', 'photo'),
        photoOriginal: blob('entries', 'e-memo-photo-2', 'photoOriginal'),
        caption: '会場のスクリーン <&> <b>memo</b>',
        rev: 1,
        rotation: 90,
        takenAt: D1('17:19:30'),
        takenPos: { lat: 36.1215, lng: -115.1697 },
        hash: { sha256: 'b'.repeat(64), dhash: '0123456789abcdef', v: 1 },
      },
      {
        id: 'e-memo-text-1',
        reportId: 'r-memo-day1',
        at: D1('17:05:00'),
        kind: 'text',
        text: "キーノートの要点は <script>alert('memo')</script> と AgentCore。\n共有用に整理する。& 完了",
      },
      {
        id: 'e-memo-photo-1',
        reportId: 'r-memo-day1',
        at: D1('17:10:00'),
        kind: 'photo',
        photo: blob('entries', 'e-memo-photo-1', 'photo'),
        caption: 'キーノートのステージ',
      },
      {
        id: 'e-memo-text-2',
        reportId: 'r-memo-day1',
        at: D1('17:30:00'),
        kind: 'text',
        text: '次のセッションはサーバーレス。',
      },
      {
        id: 'e-memo-hidden',
        reportId: 'r-memo-day1',
        at: D1('17:15:00'),
        kind: 'text',
        text: 'MEMO_HIDDEN_MARKER は表示・エクスポートしません。',
      },
    ],
    convSessions: [],
    camShots: [],
    trash: [
      {
        id: 'e-memo-trash',
        reportId: 'r-memo-day1',
        at: D1('17:25:00'),
        kind: 'photo',
        photo: blob('trash', 'e-memo-trash', 'photo'),
        caption: 'MEMO_TRASH_MARKER は表示・エクスポートしません。',
        deletedAt: D2('08:30:00'),
        purgeAt: D2('08:30:00') + 7 * 24 * 60 * 60_000,
        deletedV: 1,
      },
    ],
  },
  timeline: {
    fixes: [],
    overrides: [
      // Owner-hidden entry: excluded from the memo list/detail and exports.
      { id: 'entry:e-memo-hidden', hidden: true, shareHidden: true },
    ],
  },
  blobs: {
    [`${PREFIX}blobs/entries/e-memo-photo-1/photo`]: 4096,
    [`${PREFIX}blobs/entries/e-memo-photo-2/photo`]: 4096,
    [`${PREFIX}blobs/entries/e-memo-photo-2/photoOriginal`]: 8192,
    [`${PREFIX}blobs/trash/e-memo-trash/photo`]: 2048,
  },
  memoFixture: {
    photoImages: memoPhotoImages,
  },
};

write('memos.json', memoBackup);

// ---------------------------------------------------------------------------
// T-055 hands-on fixture: one synthetic lab with three captures. The shots
// use the old app's `handson` key shape. Image bytes are tiny generated PNG
// data URLs in the reader-unknown `handsonFixture` block (same pattern as
// timeline/memos), so the read-only backup reader needs no change. The only
// credential-shaped value is AWS's documented example access key
// `AKIAIOSFODNN7EXAMPLE`; the account id is the documentation example
// `123456789012` and the email uses example.com. No real secret/user data.
// ---------------------------------------------------------------------------
const handsonImages = {
  'shot-001': timelinePng(24, 24, [40, 110, 200]),
  'shot-002': timelinePng(24, 24, [200, 120, 40]),
  'shot-003': timelinePng(24, 24, [40, 150, 90]),
};

const handsonMockAnswer = {
  kind: 'next',
  question: 'AWS の画面です。この画面で次にやる操作は? 関係する AWS のサービス名も。',
  answer:
    '「バケットを作成」を選び、表示されたエラーコードを確認します。' +
    'AccessDenied の場合は、IAM ポリシーで s3:CreateBucket / s3:PutObject が許可されているかを確認してください。',
  sources: [
    {
      n: 1,
      url: 'https://docs.aws.amazon.com/AmazonS3/latest/userguide/creating-bucket.html',
      title: 'Amazon S3 ユーザーガイド: バケットの作成',
    },
    {
      n: 2,
      url: 'https://docs.aws.amazon.com/AmazonS3/latest/userguide/troubleshoot.html',
      title: 'Amazon S3 ユーザーガイド: トラブルシューティング',
    },
    {
      n: 3,
      url: 'https://docs.aws.amazon.com/IAM/latest/UserGuide/id_credentials_access-keys.html',
      title: 'IAM ユーザーガイド: アクセスキー',
    },
  ],
  grounded: true,
  at: D2('16:21:00'),
};

const handsonBackup = {
  schema: 'retranslate-backup',
  version: 1,
  createdAt: D2('08:30:00'),
  main: {
    reports: [],
    entries: [],
    events: [],
    plans: [],
    prefs: [],
    convSessions: [],
    camShots: [],
    askThreads: [],
    recoAi: [],
  },
  handson: {
    version: 1,
    labs: [
      {
        id: 'lab-001',
        title: 'Amazon S3 ハンズオン（合成）',
        startedAt: D2('16:00:00'),
        endedAt: D2('17:00:00'),
        sessionItemId: 'event-example-handson',
        note: 'ラボのメモ: バケット作成から権限確認まで。',
        updatedAt: D2('16:30:00'),
      },
    ],
    shots: [
      {
        id: 'shot-001',
        labId: 'lab-001',
        at: D2('16:05:00'),
        ocrText: [
          'AWS Management Console',
          'Create bucket',
          'Bucket name: example-reinvent-next-001',
          'Access key: AKIAIOSFODNN7EXAMPLE',
          'Account ID: 123456789012',
          'Contact: user@example.com',
          'Region: us-west-2',
        ].join('\n'),
        note: '手順 1: バケット名を入力',
        source: 'pc',
        stepNo: 1,
      },
      {
        id: 'shot-002',
        labId: 'lab-001',
        at: D2('16:12:00'),
        ocrText: [
          'An error occurred (AccessDenied) when calling the PutObject operation',
          'User: arn:aws:iam::123456789012:user/handson-example is not authorized',
          'Time 12:34:56 / Room 101 / Session AIM402',
        ].join('\n'),
        note: '手順 2: オブジェクトをアップロード',
        source: 'pc',
        stepNo: 2,
        navigator: {
          kind: 'error',
          question: [
            'AWS の画面に出たエラーの原因と対処は? 関係する AWS のサービス名も。',
            '[画面]',
            'An error occurred (AccessDenied) when calling the PutObject operation',
            'User: arn:aws:iam::[アカウントID]:user/handson-example is not authorized',
          ].join('\n'),
          answer: handsonMockAnswer.answer,
          sources: handsonMockAnswer.sources,
          grounded: true,
          at: D2('16:21:00'),
        },
      },
      {
        id: 'shot-003',
        labId: 'lab-001',
        at: D2('16:20:00'),
        ocrText: [
          'Amazon S3 > example-reinvent-next-001',
          'Permissions',
          'Block Public Access',
          'arn:aws:s3:::example-reinvent-next-001',
        ].join('\n'),
        note: '手順 3: 公開設定を確認',
        source: 'pc',
        stepNo: 3,
      },
    ],
  },
  handsonFixture: {
    images: handsonImages,
    mockAnswer: handsonMockAnswer,
  },
};

write('handson.json', handsonBackup);