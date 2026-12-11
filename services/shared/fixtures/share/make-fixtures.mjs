#!/usr/bin/env node
/**
 * Generates the synthetic old share-link fixtures used by T-021.
 *
 * Run: node services/shared/fixtures/share/make-fixtures.mjs
 *
 * Everything is invented: no real share, owner, account, email, location or
 * AWS resource is referenced. The v2 envelope points at the reserved
 * `.invalid` host so an accidental network fetch cannot leave the test
 * environment. Photos are tiny generated raster images.
 */
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const here = path.dirname(fileURLToPath(import.meta.url));
const at = (iso) => Date.parse(iso);

// 1x1 white JPEG (JFIF), verified with `file`; the old app exported JPEG.
const JPEG_1X1 =
  'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAEf/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABBQJ//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAwEBPwF//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAgEBPwF//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQAGPwJ//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPyF//9oADAMBAAIAAwAAABB//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAwEBPxB//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAgEBPxB//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxB//9k=';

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
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
/** A solid RGB PNG data URL, generated without any image library. */
function png(width, height, [r, g, b]) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: RGB
  const stride = width * 3 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0; // filter: none
    for (let x = 0; x < width; x++) {
      const i = y * stride + 1 + x * 3;
      raw[i] = r;
      raw[i + 1] = g;
      raw[i + 2] = b;
    }
  }
  const file = Buffer.concat([
    signature,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  return `data:image/png;base64,${file.toString('base64')}`;
}

const BLUE_PNG = png(24, 24, [40, 110, 200]);
const GREEN_PNG = png(24, 24, [40, 150, 90]);
const DAY1_START = at('2026-12-01T17:00:00Z');
const DAY1_END = at('2026-12-01T18:00:00Z');
const DAY2_START = at('2026-12-02T17:00:00Z');
const DAY2_END = at('2026-12-02T18:00:00Z');

function write(name, value, raw = false) {
  const file = path.join(here, name);
  writeFileSync(file, raw ? value : `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  console.log(`wrote ${path.relative(process.cwd(), file)}`);
}

// ---------------------------------------------------------------------------
// v1: { ok: true, data: ExportFile } — memo, stay, session, photo, unknown keys.
// ---------------------------------------------------------------------------
const v1 = {
  ok: true,
  data: {
    app: 're:Translate',
    schema: 'retranslate-timeline-export',
    version: 1,
    exportedAt: '2026-12-03T08:00:00.000Z',
    timezone: 'America/Los_Angeles',
    items: [
      {
        id: 'session:keynote',
        kind: 'session',
        start: DAY1_START,
        end: DAY1_END,
        placeName: 'Example Hall',
        status: 'confirmed',
        title: 'Opening Keynote (synthetic)',
        evidence: ['catalog'],
        session: {
          eventId: 'event-keynote',
          title: 'Opening Keynote (synthetic)',
          titleJa: '基調講演 (合成データ)',
          code: 'KEY001',
          typeLabel: 'Keynote',
          level: 0,
          levelLabel: '',
          trackId: 'track-ai',
          trackJa: 'AI',
          venueId: 'venue-example',
          room: 'Hall A',
          link: 'https://example.invalid/catalog?search=KEY001',
        },
      },
      {
        id: 'memo:1',
        kind: 'memo',
        start: at('2026-12-01T18:15:00Z'),
        end: at('2026-12-01T18:15:00Z'),
        status: 'confirmed',
        title: 'キーノートのメモ',
        text: 'これは合成データのメモです。AgentCore の発表を確認する。',
        evidence: [],
        futureItemField: 'unknown item fields must be ignored',
      },
      {
        id: 'stay:1',
        kind: 'stay',
        start: at('2026-12-01T19:00:00Z'),
        end: at('2026-12-01T19:30:00Z'),
        placeName: 'Example Expo Hall',
        status: 'inferred',
        title: 'Example Expo Hall',
        evidence: ['stay'],
      },
      {
        id: 'photo:1',
        kind: 'photo',
        start: at('2026-12-01T19:45:00Z'),
        end: at('2026-12-01T19:45:00Z'),
        status: 'confirmed',
        title: '会場の写真',
        text: 'Example ブース',
        evidence: [],
        photo: JPEG_1X1,
      },
    ],
    futureField: { unknown: 'top-level fields must be ignored' },
  },
};

// ---------------------------------------------------------------------------
// v2: { ok: true, v: 2, url } — the envelope is small; the payload is the
// larger ExportFile with a reference block, title, categories, index and two
// days. The URL host is `.invalid`, so tests never need real DNS/network.
// ---------------------------------------------------------------------------
const V2_URL = 'https://share-fixtures.invalid/v2-snapshot.json';
const v2 = { ok: true, v: 2, url: V2_URL };

const v2Snapshot = {
  app: 're:Translate',
  schema: 'retranslate-timeline-export',
  version: 1,
  exportedAt: '2026-12-04T09:00:00.000Z',
  timezone: 'America/Los_Angeles',
  items: [
    {
      id: 'session:day1',
      kind: 'session',
      start: DAY1_START,
      end: DAY1_END,
      placeName: 'Example Room 101',
      status: 'confirmed',
      title: 'Serverless Patterns (synthetic)',
      evidence: ['catalog'],
      session: {
        eventId: 'event-serverless',
        title: 'Serverless Patterns (synthetic)',
        titleJa: 'サーバーレスパターン (合成データ)',
        code: 'SVS301',
        typeLabel: 'Session',
        level: 300,
        levelLabel: '300',
        trackId: 'track-serverless',
        trackJa: 'サーバーレス',
        venueId: 'venue-example',
        room: 'Room 101',
        link: 'https://example.invalid/catalog?search=SVS301',
      },
    },
    {
      id: 'memo:day1',
      kind: 'memo',
      start: at('2026-12-01T18:30:00Z'),
      end: at('2026-12-01T18:30:00Z'),
      status: 'confirmed',
      title: '1日目のメモ',
      text: '合成データ: Lambda Function URLs のメモ。',
      evidence: [],
    },
    {
      id: 'photo:day1',
      kind: 'photo',
      start: at('2026-12-01T19:00:00Z'),
      end: at('2026-12-01T19:00:00Z'),
      status: 'confirmed',
      title: '1日目の写真',
      text: '青い合成画像',
      evidence: [],
      photo: BLUE_PNG,
    },
    {
      id: 'session:day2',
      kind: 'session',
      start: DAY2_START,
      end: DAY2_END,
      placeName: 'Example Room 202',
      status: 'confirmed',
      title: 'AgentCore Deep Dive (synthetic)',
      evidence: ['catalog'],
      session: {
        eventId: 'event-agentcore',
        title: 'AgentCore Deep Dive (synthetic)',
        titleJa: 'AgentCore 深掘り (合成データ)',
        code: 'AIM402',
        typeLabel: 'Session',
        level: 400,
        levelLabel: '400',
        trackId: 'track-ai',
        trackJa: 'AI',
        venueId: 'venue-example',
        room: 'Room 202',
        link: 'https://example.invalid/catalog?search=AIM402',
      },
    },
    {
      id: 'stay:day2',
      kind: 'stay',
      start: at('2026-12-02T18:15:00Z'),
      end: at('2026-12-02T18:45:00Z'),
      placeName: 'Example Lounge',
      status: 'inferred',
      title: 'Example Lounge',
      evidence: ['stay'],
    },
    {
      id: 'photo:day2',
      kind: 'photo',
      start: at('2026-12-02T19:00:00Z'),
      end: at('2026-12-02T19:00:00Z'),
      status: 'confirmed',
      title: '2日目の写真',
      text: '白い合成画像',
      evidence: [],
      photo: JPEG_1X1,
    },
  ],
  reference: {
    v: 2,
    title: 'Example re:Invent 2026 共有',
    description: 'これは合成データの共有です。実際の記録ではありません。',
    publishedAt: '2026-12-04T09:00:00.000Z',
    categories: {
      sessions: true,
      photos: true,
      memos: true,
      summaries: true,
      places: true,
      history: false,
      captionText: false,
    },
    summaries: [
      {
        id: 'captions:day1',
        at: at('2026-12-01T18:00:00Z'),
        sessionId: 'session:day1',
        place: 'Example Room 101',
        overview: '基調講演の合成要約です。',
        points: ['サーバーレスの新機能', '運用の自動化'],
        notes: ['Example Service'],
      },
    ],
    index: [
      { id: '00000000-0000-4000-8000-0000000000c1', title: '1日目の記録' },
      '00000000-0000-4000-8000-0000000000c2',
      { id: '00000000-0000-4000-8000-0000000000c3', title: '3日目の記録', url: 'https://share-fixtures.invalid/c3' },
    ],
    futureReferenceField: 'unknown reference fields must be ignored',
  },
};

// ---------------------------------------------------------------------------
// corrupt: invalid JSON text. The fixture map returns it as the response body.
// ---------------------------------------------------------------------------
const corrupt = '{"ok":true,"data":{"app":"re:Translate","schema":"retranslate-timeline-export","version":1,"items":[';

// ---------------------------------------------------------------------------
// bad-mime: an SVG data URL in item.photo. It must be rejected, not rendered.
// ---------------------------------------------------------------------------
const badMime = {
  ok: true,
  data: {
    app: 're:Translate',
    schema: 'retranslate-timeline-export',
    version: 1,
    exportedAt: '2026-12-03T08:00:00.000Z',
    timezone: 'America/Los_Angeles',
    items: [
      {
        id: 'photo:bad',
        kind: 'photo',
        start: DAY1_START,
        end: DAY1_START,
        status: 'confirmed',
        title: 'unsafe photo',
        evidence: [],
        photo: 'data:image/svg+xml;base64,PHN2Zy8+',
      },
    ],
  },
};

// ---------------------------------------------------------------------------
// photo-original: an extra field that looks like the old private original.
// It must be ignored; only the safe `photo` data URL is used.
// ---------------------------------------------------------------------------
const photoOriginal = {
  ok: true,
  data: {
    app: 're:Translate',
    schema: 'retranslate-timeline-export',
    version: 1,
    exportedAt: '2026-12-03T08:00:00.000Z',
    timezone: 'America/Los_Angeles',
    items: [
      {
        id: 'photo:with-original',
        kind: 'photo',
        start: DAY1_START,
        end: DAY1_START,
        status: 'confirmed',
        title: '写真 (合成)',
        text: '元画像は共有に出ない',
        evidence: [],
        photo: GREEN_PNG,
        photoOriginal: 'data:image/svg+xml;base64,PHN2Zy8+',
        futureItemField: { nested: true },
      },
    ],
    futureField: 'ignored',
  },
};

// ---------------------------------------------------------------------------
// empty: valid ExportFile with no items, for the viewer empty state.
// ---------------------------------------------------------------------------
const empty = {
  ok: true,
  data: {
    app: 're:Translate',
    schema: 'retranslate-timeline-export',
    version: 1,
    exportedAt: '2026-12-03T08:00:00.000Z',
    timezone: 'America/Los_Angeles',
    items: [],
  },
};

write('v1.json', v1);
write('v2.json', v2);
write('v2-snapshot.json', v2Snapshot);
write('corrupt.json', corrupt, true);
write('bad-mime.json', badMime);
write('photo-original.json', photoOriginal);
write('empty.json', empty);
