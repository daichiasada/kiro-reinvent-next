import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { parseBackup } from './backup-reader.ts';
import {
  DEFAULT_MOCK_ANSWER,
  PROMPTS,
  QUESTION_MAX,
  SCREEN_MAX,
  StrandsAgentCoreNavigator,
  askNavigator,
  buildQuestion,
  keyLines,
  maskSecrets,
  safeSourceUrl,
  totalHits,
  MockNavigator,
} from '../../apps/web/src/lib/handson/navigator.ts';

const load = (name) =>
  JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));

function assertNoLoneSurrogate(value) {
  assert.equal(
    /[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(value),
    false,
    'high surrogate without a following low surrogate',
  );
  assert.equal(
    /(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(value),
    false,
    'low surrogate without a preceding high surrogate',
  );
}

test('handson fixture uses the old handson key shape with three data-URL captures', () => {
  const raw = load('handson.json');
  const parsed = parseBackup(raw);
  assert.equal(parsed.handsonKey, 'handson');
  assert.equal(parsed.handson.labs.length, 1);
  assert.equal(parsed.handson.labs[0].id, 'lab-001');
  assert.deepEqual(
    parsed.handson.shots.map((shot) => shot.id),
    ['shot-001', 'shot-002', 'shot-003'],
  );
  assert.equal(parsed.handson.shots[0].navigator, undefined);
  assert.equal(parsed.handson.shots[1].navigator?.kind, 'error');
  assert.equal(parsed.handson.shots[1].navigator?.grounded, true);
  assert.equal(parsed.handson.shots[1].navigator?.sources.length, 3);
  assert.equal(parsed.handson.shots[2].navigator, undefined);
  assert.equal(parsed.handson.shots[0].source, 'pc');
  assert.match(parsed.handson.shots[0].ocrText, /AKIAIOSFODNN7EXAMPLE/);
  assert.match(parsed.handson.shots[0].ocrText, /123456789012/);
  assert.match(parsed.handson.shots[0].ocrText, /user@example\.com/);

  const images = raw.handsonFixture.images;
  assert.deepEqual(Object.keys(images).sort(), ['shot-001', 'shot-002', 'shot-003']);
  for (const [id, url] of Object.entries(images)) {
    assert.match(url, /^data:image\/png;base64,/, id);
    assert.ok(url.length < 1_000, `${id} must stay a tiny generated PNG`);
  }
});

test('maskSecrets replaces every documented class and counts it', () => {
  const raw = load('handson.json');
  const ocr = raw.handson.shots[0].ocrText;
  const { text, hits } = maskSecrets(ocr);
  assert.equal(hits.accessKey, 1);
  assert.equal(hits.accountId, 1);
  assert.equal(hits.email, 1);
  assert.equal(hits.arnAccount, 0);
  assert.equal(hits.secretKey, 0);
  assert.equal(hits.token, 0);
  assert.equal(totalHits(hits), 3);
  assert.ok(!text.includes('AKIAIOSFODNN7EXAMPLE'));
  assert.ok(!text.includes('123456789012'));
  assert.ok(!text.includes('user@example.com'));
  assert.match(text, /\[アクセスキー\]/);
  assert.match(text, /\[アカウントID\]/);
  assert.match(text, /\[メール\]/);
});

test('maskSecrets handles ARN account ids but leaves bare S3 ARNs alone', () => {
  const arn = 'arn:aws:iam::123456789012:role/Example';
  const bare = 'arn:aws:s3:::example-reinvent-next-001';
  const { text, hits } = maskSecrets(`${arn}\n${bare}`);
  assert.equal(hits.arnAccount, 1);
  assert.equal(hits.accountId, 0);
  assert.ok(text.includes('arn:aws:iam::[アカウントID]:role/Example'));
  assert.ok(text.includes(bare));
});

test('maskSecrets masks 40-character secrets only when three character classes are present', () => {
  const secret = `aB3${'x'.repeat(37)}`;
  assert.equal(secret.length, 40);
  const masked = maskSecrets(`secret ${secret} end`);
  assert.equal(masked.hits.secretKey, 1);
  assert.ok(!masked.text.includes(secret));
  assert.match(masked.text, /\[秘密キー\]/);

  const lowerOnly = 'a'.repeat(40);
  assert.deepEqual(maskSecrets(lowerOnly), {
    text: lowerOnly,
    hits: { accessKey: 0, secretKey: 0, arnAccount: 0, accountId: 0, email: 0, token: 0 },
  });
});

test('maskSecrets masks long tokens', () => {
  const token = 'A1'.repeat(60);
  const { text, hits } = maskSecrets(`token=${token};`);
  assert.equal(hits.token, 1);
  assert.ok(!text.includes(token));
  assert.match(text, /\[トークン\]/);
});

test('maskSecrets does not flag times, room numbers, session codes, or bare S3 ARNs', () => {
  const samples = [
    'Time 12:34:56',
    '2026-12-01T17:30:00Z',
    'Room 101',
    'Room 1234',
    'Session AIM402',
    'SVS301 KEY001',
    'arn:aws:s3:::example-bucket',
    'arn:aws:s3:::example-bucket/*',
    '12:05 / Hall C / AIM402',
  ];
  for (const sample of samples) {
    const { text, hits } = maskSecrets(sample);
    assert.equal(totalHits(hits), 0, sample);
    assert.equal(text, sample, sample);
  }
});

test('keyLines trims, drops short/duplicate lines, and keeps original order', () => {
  assert.deepEqual(keyLines(' a \n\nfoo\nfoo\nbar\n  baz  \n'), ['foo', 'bar', 'baz']);
  assert.deepEqual(keyLines('one\ntwo\nthree\nfour', 2), ['one', 'two']);
});

test('buildQuestion keeps the fixed prompt and caps the screen part at 380 chars', () => {
  const longLine = '操作 abcde '.repeat(20);
  const ocr = Array.from({ length: 10 }, (_, index) => `${longLine}${index}`).join('\n');
  const built = buildQuestion('next', ocr);
  assert.ok(built.question.startsWith(PROMPTS.next));
  assert.ok(built.question.length <= QUESTION_MAX);
  const screen = built.question.includes('[画面]\n')
    ? built.question.split('[画面]\n')[1]
    : '';
  assert.ok(screen.length <= SCREEN_MAX, `screen length ${screen.length}`);
});

test('buildQuestion never exceeds 500 UTF-16 units and never splits a surrogate pair', () => {
  const ocr = `${'操作 abcde '.repeat(40)}\n`.repeat(20);
  for (let prefix = 0; prefix < 10; prefix += 1) {
    const built = buildQuestion(
      'error',
      ocr,
      `${'a'.repeat(prefix)}😀${'b'.repeat(400)}`,
    );
    assert.ok(built.question.length <= QUESTION_MAX);
    assertNoLoneSurrogate(built.question);
  }
  const emojiOnly = buildQuestion('next', '😀'.repeat(400), '😀'.repeat(400));
  assert.ok(emojiOnly.question.length <= QUESTION_MAX);
  assertNoLoneSurrogate(emojiOnly.question);
});

test('buildQuestion masks OCR and user text before cutting and counts all hits', () => {
  const raw = load('handson.json');
  const ocr = raw.handson.shots[0].ocrText;
  const user = 'アカウント 123456789012 と user@example.com と AKIAIOSFODNN7EXAMPLE';
  const { question, hits } = buildQuestion('error', ocr, user);
  assert.ok(question.length <= QUESTION_MAX);
  assert.ok(question.startsWith(PROMPTS.error));
  for (const secret of ['AKIAIOSFODNN7EXAMPLE', '123456789012', 'user@example.com']) {
    assert.ok(!question.includes(secret), `raw secret leaked: ${secret}`);
  }
  assert.equal(hits.accessKey, 2);
  assert.equal(hits.accountId, 2);
  assert.equal(hits.email, 2);
});

test('buildQuestion masks an ARN account id before any truncation', () => {
  const ocr = [
    'An error occurred (AccessDenied) when calling the PutObject operation',
    'User: arn:aws:iam::123456789012:user/handson-example is not authorized',
    'x'.repeat(600),
  ].join('\n');
  const { question, hits } = buildQuestion('error', ocr);
  assert.equal(hits.arnAccount, 1);
  assert.ok(!question.includes('123456789012'));
  assert.ok(question.includes('arn:aws:iam::[アカウントID]:user/handson-example'));
});

test('safeSourceUrl accepts only HTTPS docs.aws.amazon.com URLs', () => {
  const ok = 'https://docs.aws.amazon.com/AmazonS3/latest/userguide/creating-bucket.html';
  assert.equal(safeSourceUrl(ok), ok);
  assert.equal(safeSourceUrl('https://docs.aws.amazon.com'), 'https://docs.aws.amazon.com/');
  for (const bad of [
    'http://docs.aws.amazon.com/AmazonS3/latest/userguide/creating-bucket.html',
    'https://evil.example/AmazonS3',
    'https://docs.aws.amazon.com.evil.example/AmazonS3',
    'https://user:pass@docs.aws.amazon.com/AmazonS3',
    'https://docs.aws.amazon.com:8443/AmazonS3',
    'javascript:alert(1)',
    'not a url',
  ]) {
    assert.equal(safeSourceUrl(bad), undefined, bad);
  }
});

test('MockNavigator is deterministic and askNavigator drops unsafe sources', async () => {
  const safe = 'https://docs.aws.amazon.com/AmazonS3/latest/userguide/creating-bucket.html';
  const mock = new MockNavigator({
    answer: {
      answer: '合成の回答です。',
      grounded: true,
      sources: [
        { n: 1, url: safe, title: 'S3' },
        { n: 2, url: 'https://evil.example/x', title: 'unsafe' },
      ],
    },
  });
  const request = { kind: 'next', question: 'question', captureId: 'shot-001' };
  const first = await askNavigator(mock, request);
  const second = await askNavigator(mock, request);
  assert.deepEqual(first, second);
  assert.equal(first.answer, '合成の回答です。');
  assert.deepEqual(first.sources, [{ n: 1, url: safe, title: 'S3' }]);
  assert.equal(first.grounded, true);
});

test('askNavigator masks and caps the exact outgoing question again', async () => {
  let seen;
  const capture = {
    async ask(request) {
      seen = request;
      return DEFAULT_MOCK_ANSWER;
    },
  };
  const secret = `aB3${'x'.repeat(37)}`;
  await askNavigator(capture, {
    kind: 'next',
    question: `AKIAIOSFODNN7EXAMPLE 123456789012 user@example.com ${secret} ${'a'.repeat(600)}`,
    captureId: 'shot-001',
  });
  assert.ok(seen);
  assert.ok(seen.question.length <= QUESTION_MAX);
  assert.ok(!seen.question.includes('AKIAIOSFODNN7EXAMPLE'));
  assert.ok(!seen.question.includes('123456789012'));
  assert.ok(!seen.question.includes('user@example.com'));
  assert.ok(!seen.question.includes(secret));
  assert.equal(seen.captureId, 'shot-001');
});

test('an answer with no safe citation becomes ungrounded', async () => {
  const mock = new MockNavigator({
    answer: {
      answer: '出典のない回答',
      grounded: true,
      sources: [{ n: 1, url: 'https://evil.example/x', title: 'unsafe' }],
    },
  });
  const result = await askNavigator(mock, { kind: 'error', question: 'question' });
  assert.deepEqual(result.sources, []);
  assert.equal(result.grounded, false);
});

test('StrandsAgentCoreNavigator is a documented stub that performs no network call', async () => {
  const originalFetch = globalThis.fetch;
  let called = false;
  globalThis.fetch = async () => {
    called = true;
    throw new Error('network must not be used');
  };
  try {
    await assert.rejects(
      new StrandsAgentCoreNavigator().ask({
        kind: 'next',
        question: 'question',
      }),
      /not connected/,
    );
    assert.equal(called, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});