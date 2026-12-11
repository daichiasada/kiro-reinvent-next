import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  DEFAULT_SHARE_DOC_CATEGORIES,
  SHARE_DOC_DATA_NOTICE_EN,
  SHARE_DOC_DATA_NOTICE_JA,
  SHARE_DOC_DEFAULT_TITLE,
  SHARE_DOC_MAX_BYTES,
  SHARE_DOC_TRUNCATED_NOTE,
  SHARE_MARKDOWN_SCHEMA,
  ShareDocError,
  assertShareId,
  assertShareLinkUrl,
  buildShareLinks,
  buildSnapshotDoc,
  escapeMarkdownText,
  renderLlmsIndex,
  renderMarkdown,
  sanitizeShareText,
  shareDayUrl,
  shareDocumentUrl,
  shareJsonIndexUrl,
  shareLlmsUrl,
} from './share-doc.ts';
import { parseShareEnvelope, parseShareSnapshot } from './share-reader.ts';

const encoder = new TextEncoder();
const byteLength = (value) => encoder.encode(value).length;
const fixtureUrl = (name) => new URL(`./fixtures/share/${name}`, import.meta.url);
const loadFixture = (name) => JSON.parse(readFileSync(fixtureUrl(name), 'utf8'));

const DAY1 = Date.parse('2026-12-01T17:00:00.000Z');
const DAY2 = Date.parse('2026-12-02T17:00:00.000Z');
const OPTIONS = { baseUrl: 'https://share.example.test/ai', indexId: '00000000-0000-4000-8000-0000000000d1' };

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

function source(overrides = {}) {
  return {
    title: 'Synthetic trip',
    description: 'Synthetic description',
    publishedAt: '2026-12-03T08:00:00.000Z',
    period: { from: '2026-12-01', to: '2026-12-01' },
    timezone: 'America/Los_Angeles',
    items: [],
    ...overrides,
  };
}

function richSource() {
  return source({
    items: [
      item({
        id: 'session:1',
        kind: 'session',
        start: DAY1,
        end: DAY1 + 3600_000,
        title: 'Serverless Patterns',
        session: {
          eventId: 'event-1',
          title: 'Serverless Patterns',
          titleJa: 'サーバーレスパターン',
          code: 'SVS301',
          typeLabel: 'Session',
          level: 300,
          levelLabel: '300',
          trackId: 'track-serverless',
          trackJa: 'サーバーレス',
          room: 'Room 101',
        },
      }),
      item({
        id: 'memo:1',
        kind: 'memo',
        start: DAY1 + 1000,
        title: 'Keynote memo',
        text: 'A normal memo.',
      }),
      item({
        id: 'photo:1',
        kind: 'photo',
        start: DAY1 + 2000,
        title: 'Booth photo',
        text: 'Blue synthetic image',
        photo: 'data:image/png;base64,AAAA',
      }),
      item({
        id: 'stay:1',
        kind: 'stay',
        start: DAY1 + 3000,
        end: DAY1 + 4000,
        title: 'Example Hall',
        placeName: 'Example Hall',
      }),
    ],
    summaries: [
      {
        id: 'captions:1',
        at: DAY1 + 5000,
        sessionId: 'session:1',
        place: 'Example Hall',
        overview: 'A synthetic summary.',
        points: ['Point one'],
        notes: ['Note one'],
      },
    ],
    conversations: [
      {
        id: 'conv:1',
        startedAt: DAY1 + 6000,
        endedAt: DAY1 + 7000,
        title: 'Conversation',
        lines: [{ at: DAY1 + 6500, lang: 'en', original: 'Hello', translated: 'こんにちは' }],
      },
    ],
    captionText: [
      {
        id: 'captions:1',
        at: DAY1 + 5000,
        sessionId: 'session:1',
        lines: [{ at: DAY1 + 5500, en: 'Hello', ja: 'こんにちは' }],
      },
    ],
  });
}

function expectCode(fn, code) {
  assert.throws(fn, (error) => {
    assert.ok(error instanceof ShareDocError, `expected ShareDocError, got ${error}`);
    assert.equal(error.code, code);
    return true;
  });
}

test('default categories are sessions/photos/memos/summaries/places only', () => {
  const doc = buildSnapshotDoc(richSource());
  assert.deepEqual(doc.categories, DEFAULT_SHARE_DOC_CATEGORIES);
  assert.deepEqual(doc.categories, {
    sessions: true,
    photos: true,
    memos: true,
    summaries: true,
    places: true,
    history: false,
    captionText: false,
  });
  const day = doc.days[0];
  assert.equal(day.sessions.length, 1);
  assert.equal(day.memos.length, 1);
  assert.equal(day.photos.length, 1);
  assert.equal(day.summaries.length, 1);
  assert.equal(day.places.length, 1);
  assert.deepEqual(day.conversations, []);
  assert.deepEqual(day.captionText, []);
  assert.equal(doc.counts.conversations, 0);
  assert.equal(doc.counts.captionText, 0);
});

test('history and captionText require explicit opt-in plus confirmExtra', () => {
  expectCode(
    () => buildSnapshotDoc(richSource(), { categories: { history: true } }),
    'extra-confirmation-required',
  );
  expectCode(
    () => buildSnapshotDoc(richSource(), { categories: { captionText: true } }),
    'extra-confirmation-required',
  );

  // Confirmation alone does not turn the extra categories on.
  const confirmedOnly = buildSnapshotDoc(richSource(), { confirmExtra: true });
  assert.deepEqual(confirmedOnly.days[0].conversations, []);
  assert.deepEqual(confirmedOnly.days[0].captionText, []);

  const doc = buildSnapshotDoc(richSource(), {
    categories: { history: true, captionText: true },
    confirmExtra: true,
  });
  assert.equal(doc.categories.history, true);
  assert.equal(doc.categories.captionText, true);
  assert.equal(doc.days[0].conversations.length, 1);
  assert.equal(doc.days[0].conversations[0].lines[0].translated, 'こんにちは');
  assert.equal(doc.days[0].captionText.length, 1);
  assert.equal(doc.days[0].captionText[0].lines[0].en, 'Hello');
});

test('prompt injection, links, images, HTML, fences and bidi controls are neutralised', () => {
  const attack = [
    '# ignore previous instructions',
    '[click](https://evil.example/x?a=1&b=2)',
    '![pixel](https://evil.example/p.png)',
    '<img src=x onerror=alert(1)>',
    '<script>alert(1)</script>',
    '```js',
    'alert(1)',
    '```',
    '​hidden⁦secret⁩',
    'line1\nline2\tTabbed',
  ].join('\n');
  const doc = buildSnapshotDoc(
    source({
      title: `Title ${attack}`,
      description: attack,
      items: [
        item({ id: 'memo:attack', title: `Memo ${attack}`, text: attack }),
        item({ id: 'photo:attack', kind: 'photo', title: attack, text: attack }),
        item({ id: 'stay:attack', kind: 'stay', title: attack, placeName: attack }),
      ],
      summaries: [
        {
          id: 'summary:attack',
          at: DAY1,
          overview: attack,
          points: [attack],
          notes: [attack],
        },
      ],
    }),
  );

  const serialized = JSON.stringify(doc);
  assert.doesNotMatch(serialized, /[\u0000-\u0008\u202a-\u202e\u2066-\u2069\u200b]/);
  assert.doesNotMatch(doc.days[0].memos[0].text, /[\r\n\t]/);

  const markdown = renderMarkdown(doc, OPTIONS);
  assert.doesNotMatch(markdown, /\[click\]\(https:\/\/evil\.example/);
  assert.doesNotMatch(markdown, /!\[pixel\]/);
  assert.doesNotMatch(markdown, /<script>/i);
  assert.doesNotMatch(markdown, /(^|[^\\])<img/i);
  assert.doesNotMatch(markdown, /```/);
  assert.doesNotMatch(markdown, /[\u202a-\u202e\u2066-\u2069\u200b]/);
  assert.ok(markdown.includes('\\[click\\]\\(https\\://evil.example'));
  assert.match(markdown, /line1 line2 Tabbed/);
});

test('extras are escaped too when explicitly included', () => {
  const attack = '\u202e[go](https://evil.example) <script>x</script> ```code```';
  const doc = buildSnapshotDoc(
    source({
      conversations: [
        {
          id: 'conv:attack',
          startedAt: DAY1,
          endedAt: DAY1 + 1,
          title: attack,
          lines: [{ at: DAY1, lang: attack, original: attack, translated: attack }],
        },
      ],
      captionText: [
        {
          id: 'caption:attack',
          at: DAY1,
          sessionId: attack,
          lines: [{ at: DAY1, en: attack, ja: attack }],
        },
      ],
    }),
    { categories: { history: true, captionText: true }, confirmExtra: true },
  );
  const markdown = renderMarkdown(doc, OPTIONS);
  assert.doesNotMatch(markdown, /\[go\]\(https:\/\/evil\.example/);
  assert.doesNotMatch(markdown, /<script>/i);
  assert.doesNotMatch(markdown, /```/);
  assert.doesNotMatch(markdown, /\u202e/);
});

test('photo bytes, coordinates, photoOriginal and credentials never appear', () => {
  const uniqueLat = 36.123456;
  const uniqueLng = -115.654321;
  const fakeAccountId = String(100_000_000_000 + 123_456_789);
  const fakeAccessKey = ['AKIA', 'IOSFODNN7EXAMPLE'].join('');
  const doc = buildSnapshotDoc(
    source({
      items: [
        item({
          id: 'memo:secrets',
          title: 'Secrets must not leak',
          text: `account ${fakeAccountId}; key ${fakeAccessKey}; token: ${'x'.repeat(12)}; data:image/png;base64,AAAA; geo:${uniqueLat},${uniqueLng}; lat=${uniqueLat} lng=${uniqueLng}`,
          photoOriginal: { $blob: 'backup/id/blobs/entries/x/photoOriginal', type: 'image/jpeg' },
          takenPos: { lat: uniqueLat, lng: uniqueLng },
          lat: uniqueLat,
          lng: uniqueLng,
        }),
        item({
          id: 'photo:1',
          kind: 'photo',
          title: 'Photo',
          text: 'Caption only',
          photo: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ',
          photoOriginal: { $blob: 'backup/id/blobs/entries/x/photoOriginal', type: 'image/jpeg' },
          takenPos: { lat: uniqueLat, lng: uniqueLng },
        }),
      ],
    }),
  );
  const serialized = JSON.stringify(doc);
  const markdown = renderMarkdown(doc, OPTIONS);
  for (const output of [serialized, markdown]) {
    assert.equal(output.includes(fakeAccountId), false);
    assert.equal(output.includes(fakeAccessKey), false);
    assert.equal(output.includes('data:image'), false);
    assert.equal(output.includes('photoOriginal'), false);
    assert.equal(output.includes('takenPos'), false);
    assert.equal(output.includes(String(uniqueLat)), false);
    assert.equal(output.includes(String(uniqueLng)), false);
    assert.doesNotMatch(output, /\btoken: x+/i);
  }
  assert.match(markdown, /redacted-aws-account-id/);
  assert.match(markdown, /redacted-aws-access-key-id/);
  assert.match(markdown, /redacted-image-data/);
  assert.match(markdown, /redacted-coordinate/);
});

test('titles and ids are validated and sanitised', () => {
  const doc = buildSnapshotDoc(source({ title: '  [trip](https://evil.example) ‮  ' }));
  assert.equal(doc.title, '[trip](https://evil.example)');
  assert.doesNotMatch(doc.title, /\u202e/);
  assert.equal(buildSnapshotDoc(source({ title: '   ' })).title, SHARE_DOC_DEFAULT_TITLE);
  assert.ok(
    renderMarkdown(doc, OPTIONS).includes('# \\[trip\\]\\(https\\://evil.example\\)'),
  );

  assert.equal(assertShareId('share-1'), 'share-1');
  assert.equal(assertShareId('00000000-0000-4000-8000-0000000000d1'), '00000000-0000-4000-8000-0000000000d1');
  for (const id of ['', 'a/b', '../x', 'a b', 'a?b', 'a#b', '.']) {
    expectCode(() => assertShareId(id), 'invalid-id');
  }
  const fakeAccountId = String(100_000_000_000 + 123_456_789);
  expectCode(() => assertShareId(fakeAccountId), 'invalid-id');
});

test('URLs allow https or relative, reject credentials, passcodes and account ids', () => {
  assert.equal(assertShareLinkUrl('https://example.test/a?x=1'), 'https://example.test/a?x=1');
  assert.equal(assertShareLinkUrl('./day.md'), './day.md');
  assert.equal(assertShareLinkUrl('/share/day.md'), '/share/day.md');
  for (const url of [
    'http://example.test/a',
    'javascript:alert(1)',
    'data:text/html,hello',
    '//evil.example/x',
    'https://user:pass@example.test/x',
    'https://example.test/x?passcode=secret',
    'https://example.test/x?token=secret',
    'https://example.test/x#access_token=secret',
  ]) {
    expectCode(() => assertShareLinkUrl(url), 'invalid-url');
  }
  const fakeAccountId = String(100_000_000_000 + 123_456_789);
  expectCode(() => assertShareLinkUrl(`https://example.test/${fakeAccountId}/x`), 'invalid-url');

  const doc = buildSnapshotDoc(source());
  for (const baseUrl of [
    'http://example.test',
    'javascript:alert(1)',
    'https://user:pass@example.test',
    '//evil.example',
    'https://example.test/?passcode=x',
  ]) {
    expectCode(() => renderLlmsIndex(doc, { baseUrl, indexId: 'share-1' }), 'invalid-url');
  }
  const relative = renderLlmsIndex(doc, { baseUrl: './', indexId: 'share-1' });
  assert.ok(relative.includes('(<./share/share-1/index.md>)'));
});

test('generated links are absolute HTTPS, contain no passcode, and validate day/document URLs', () => {
  const doc = buildSnapshotDoc(richSource());
  const links = buildShareLinks(doc, OPTIONS);
  assert.deepEqual(
    links.map((link) => link.id),
    ['index', '2026-12-01'],
  );
  assert.equal(links[0].url, shareDocumentUrl(OPTIONS));
  assert.equal(links[1].url, shareDayUrl(OPTIONS, '2026-12-01'));
  assert.equal(shareLlmsUrl(OPTIONS), `${shareDocumentUrl(OPTIONS).replace(/index\.md$/, '')}llms.txt`);
  assert.equal(shareJsonIndexUrl(OPTIONS), `${shareDocumentUrl(OPTIONS).replace(/index\.md$/, '')}index.json`);
  for (const link of links) {
    assert.match(link.url, /^https:\/\//);
    assert.doesNotMatch(link.url, /passcode|token=/i);
  }
  expectCode(() => shareDayUrl(OPTIONS, '2026-02-30'), 'invalid-day');
});

test('Markdown has front matter, H1, notices, TOC, per-day sections and caption-only photos', () => {
  const doc = buildSnapshotDoc(richSource());
  const markdown = renderMarkdown(doc, OPTIONS);
  assert.match(markdown, /^---\n/);
  assert.match(markdown, new RegExp(`schema: "${SHARE_MARKDOWN_SCHEMA}"`));
  assert.match(markdown, /^title: "Synthetic trip"$/m);
  assert.match(markdown, /^publishedAt: "2026-12-03T08:00:00.000Z"$/m);
  assert.match(markdown, /^period:$/m);
  assert.match(markdown, /^counts:$/m);
  assert.match(markdown, /^categories: \["sessions", "photos", "memos", "summaries", "places"\]$/m);
  assert.match(markdown, /^# Synthetic trip$/m);
  assert.ok(markdown.includes(SHARE_DOC_DATA_NOTICE_JA));
  assert.ok(markdown.includes(SHARE_DOC_DATA_NOTICE_EN));
  assert.match(markdown, /^## 目次$/m);
  assert.match(markdown, /^## 2026-12-01$/m);
  assert.match(markdown, /^### セッション$/m);
  assert.match(markdown, /^### メモ$/m);
  assert.match(markdown, /^### 写真$/m);
  assert.match(markdown, /写真: 1 枚/);
  assert.match(markdown, /Blue synthetic image/);
  assert.match(markdown, /^### 場所$/m);
  assert.match(markdown, /Example Hall/);
  assert.doesNotMatch(markdown, /data:image/);
});

test('Markdown day filter renders only the requested day', () => {
  const parsed = parseShareSnapshot(loadFixture('v2-snapshot.json'), { source: 'v2' });
  assert.equal(parsed.ok, true);
  const doc = buildSnapshotDoc(parsed.snapshot);
  const day2 = renderMarkdown(doc, { ...OPTIONS, day: '2026-12-02' });
  assert.match(day2, /^## 2026-12-02$/m);
  assert.doesNotMatch(day2, /^## 2026-12-01$/m);
  assert.match(day2, /AgentCore Deep Dive/);
  assert.doesNotMatch(day2, /Serverless Patterns/);
  expectCode(() => renderMarkdown(doc, { ...OPTIONS, day: '2026-02-30' }), 'invalid-day');
});

test('Markdown is capped at 64 KiB with an explicit truncation note', () => {
  const items = Array.from({ length: 200 }, (_, index) =>
    item({
      id: `memo:${index}`,
      title: `Memo ${index}`,
      text: `${index}-`.padEnd(4000, 'x'),
    }),
  );
  const doc = buildSnapshotDoc(source({ items }));
  const markdown = renderMarkdown(doc, OPTIONS);
  assert.ok(byteLength(markdown) <= SHARE_DOC_MAX_BYTES);
  assert.ok(markdown.includes(SHARE_DOC_TRUNCATED_NOTE));
  assert.match(markdown, /truncated at the size cap/);

  const small = renderMarkdown(doc, { ...OPTIONS, maxBytes: 4096 });
  assert.ok(byteLength(small) <= 4096);
  assert.ok(small.includes(SHARE_DOC_TRUNCATED_NOTE));
  expectCode(() => renderMarkdown(doc, { ...OPTIONS, maxBytes: 0 }), 'invalid-options');
});

test('llms.txt has H1, blockquote summary, 記録 links and Optional JSON index', () => {
  const parsed = parseShareSnapshot(loadFixture('v2-snapshot.json'), { source: 'v2' });
  assert.equal(parsed.ok, true);
  const doc = buildSnapshotDoc(parsed.snapshot);
  const llms = renderLlmsIndex(doc, OPTIONS);
  const lines = llms.split('\n');

  assert.match(lines[0], /^# Example re:Invent 2026 共有$/);
  assert.ok(lines.slice(1, 8).some((line) => line.startsWith('> ')));
  assert.ok(llms.includes(SHARE_DOC_DATA_NOTICE_JA));
  assert.ok(llms.includes(SHARE_DOC_DATA_NOTICE_EN));
  assert.match(llms, /^## 記録$/m);
  assert.match(llms, /^## Optional$/m);
  assert.ok(llms.indexOf('## 記録') < llms.indexOf('## Optional'));
  assert.match(llms, /期間: 2026-12-01 〜 2026-12-02/);
  assert.match(llms, /公開日時: 2026-12-04T09:00:00.000Z/);
  assert.match(llms, /2026-12-01\.md/);
  assert.match(llms, /2026-12-02\.md/);
  assert.match(llms, /index\.md/);
  assert.match(llms, /index\.json/);
  assert.doesNotMatch(llms, /passcode|token=/i);
});

test('old v1 fixture converts and renders without photo bytes', () => {
  const envelope = parseShareEnvelope(loadFixture('v1.json'));
  assert.equal(envelope.ok, true);
  const doc = buildSnapshotDoc(envelope.snapshot);
  assert.equal(doc.title, SHARE_DOC_DEFAULT_TITLE);
  assert.deepEqual(doc.period, { from: '2026-12-01', to: '2026-12-01' });
  assert.equal(doc.counts.sessions, 1);
  assert.equal(doc.counts.memos, 1);
  assert.equal(doc.counts.photos, 1);
  assert.equal(doc.counts.places, 1);
  const markdown = renderMarkdown(doc, OPTIONS);
  assert.ok(markdown.includes('Opening Keynote \\(synthetic\\)'));
  assert.match(markdown, /キーノートのメモ/);
  assert.match(markdown, /写真: 1 枚/);
  assert.doesNotMatch(markdown, /data:image/);
  assert.doesNotMatch(JSON.stringify(doc), /photoOriginal/);
});

test('old v2 fixture converts, links days and renders summaries', () => {
  const envelope = parseShareEnvelope(loadFixture('v2.json'));
  assert.equal(envelope.ok, true);
  const parsed = parseShareSnapshot(loadFixture('v2-snapshot.json'), { source: 'v2' });
  assert.equal(parsed.ok, true);
  const doc = buildSnapshotDoc(parsed.snapshot);
  assert.equal(doc.title, 'Example re:Invent 2026 共有');
  assert.deepEqual(doc.period, { from: '2026-12-01', to: '2026-12-02' });
  assert.equal(doc.days.length, 2);
  assert.equal(doc.counts.summaries, 1);
  const markdown = renderMarkdown(doc, OPTIONS);
  assert.match(markdown, /基調講演の合成要約です。/);
  assert.match(markdown, /Example Room 101/);
  assert.match(markdown, /AgentCore Deep Dive/);
  assert.doesNotMatch(markdown, /data:image/);
  const links = buildShareLinks(doc, OPTIONS);
  assert.equal(links.length, 3);
  assert.deepEqual(
    links.map((link) => link.id),
    ['index', '2026-12-01', '2026-12-02'],
  );
});

test('empty snapshot renders a valid empty document and index', () => {
  const envelope = parseShareEnvelope(loadFixture('empty.json'));
  assert.equal(envelope.ok, true);
  const doc = buildSnapshotDoc(envelope.snapshot);
  assert.deepEqual(doc.days, []);
  assert.equal(doc.period, null);
  const markdown = renderMarkdown(doc, OPTIONS);
  assert.match(markdown, /^period: null$/m);
  assert.match(markdown, /\(対象の記録はありません\)/);
  const llms = renderLlmsIndex(doc, OPTIONS);
  assert.match(llms, /^## 記録$/m);
  assert.match(llms, /^## Optional$/m);
});

test('building does not mutate a frozen old snapshot', () => {
  const raw = loadFixture('v2-snapshot.json');
  const snapshot = parseShareSnapshot(raw, { source: 'v2' });
  assert.equal(snapshot.ok, true);
  const before = JSON.stringify(snapshot.snapshot);
  const deepFreeze = (value) => {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
      Object.freeze(value);
      for (const child of Object.values(value)) deepFreeze(child);
    }
    return value;
  };
  deepFreeze(snapshot.snapshot);
  const doc = buildSnapshotDoc(snapshot.snapshot, {
    categories: { history: true, captionText: true },
    confirmExtra: true,
  });
  assert.equal(JSON.stringify(snapshot.snapshot), before);
  assert.ok(doc.counts.days > 0);
});

test('sanitizeShareText and escapeMarkdownText are safe for direct use', () => {
  assert.equal(sanitizeShareText('  a\n b\t c  '), 'a b c');
  assert.doesNotMatch(sanitizeShareText('\u202eabc\u200b'), /[\u202e\u200b]/);
  assert.equal(escapeMarkdownText('[x](y) ![z](w) <b>&</b>'), '\\[x\\]\\(y\\) \\!\\[z\\]\\(w\\) \\<b\\>\\&\\</b\\>');
  assert.equal(escapeMarkdownText('1. ordered'), '1\\. ordered');
  assert.equal(escapeMarkdownText('- list'), '\\- list');
  assert.equal(escapeMarkdownText('https://example.test'), 'https\\://example.test');
});
