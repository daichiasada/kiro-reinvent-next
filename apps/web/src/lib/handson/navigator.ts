/**
 * Hands-on Navigator pure logic (T-055).
 *
 * This module is deliberately browser/AWS/network agnostic. It mirrors the
 * old app's masking rules (`reinvent-translator/web/src/lib/handson/navigator.ts`)
 * so captured screen text can be reviewed before anything leaves the device:
 *
 * - long token-like strings (100+ chars),
 * - the account id inside an ARN,
 * - email addresses,
 * - AWS access key ids,
 * - standalone 40-character secret-like strings (three character classes),
 * - standalone 12-digit account ids (with or without dashes).
 *
 * `buildQuestion` produces the single fixed-Japanese-prompt question that a
 * future Strands/AgentCore backend will receive. It always masks first, then
 * cuts, so a secret can never be sliced in half and sent. The result is capped
 * at 500 UTF-16 code units (the server limit), with at most 380 units of key
 * screen lines.
 *
 * `askNavigator` is the integration boundary. T-055 ships only
 * `MockNavigator`, which returns the deterministic synthetic fixture answer.
 * `StrandsAgentCoreNavigator` documents the future backend contract and
 * intentionally performs no network call.
 */

export type NavigatorKind = 'next' | 'error';
export type MaskKind =
  | 'accessKey'
  | 'secretKey'
  | 'arnAccount'
  | 'accountId'
  | 'email'
  | 'token';
export type MaskHits = Record<MaskKind, number>;

/** The backend rejects a question longer than this (UTF-16 code units). */
export const QUESTION_MAX = 500;
/** Maximum key-screen text included after the prompt. */
export const SCREEN_MAX = 380;
export const SCREEN_LINES = 6;
export const LINE_MAX = 160;
export const HEAD_MAX = 120;

/** Fixed Japanese prompts, identical to the old app's Navigator. */
export const PROMPTS: Record<NavigatorKind, string> = {
  next: 'AWS の画面です。この画面で次にやる操作は? 関係する AWS のサービス名も。',
  error: 'AWS の画面に出たエラーの原因と対処は? 関係する AWS のサービス名も。',
};

export const MASK_KIND_LABELS: Record<MaskKind, string> = {
  accessKey: 'アクセスキー',
  secretKey: 'シークレットキー',
  arnAccount: 'ARNのアカウントID',
  accountId: 'アカウントID',
  email: 'メール',
  token: 'トークン',
};

const emptyHits = (): MaskHits => ({
  accessKey: 0,
  secretKey: 0,
  arnAccount: 0,
  accountId: 0,
  email: 0,
  token: 0,
});

export const totalHits = (hits: MaskHits): number =>
  (Object.keys(hits) as MaskKind[]).reduce((sum, key) => sum + hits[key], 0);

/** Human-readable non-zero counts, e.g. `アクセスキー 1 / メール 1`. */
export function formatMaskHits(hits: MaskHits): string {
  const parts = (Object.keys(MASK_KIND_LABELS) as MaskKind[])
    .filter((kind) => hits[kind] > 0)
    .map((kind) => `${MASK_KIND_LABELS[kind]} ${hits[kind]}`);
  return parts.length > 0 ? parts.join(' / ') : 'マスク対象なし';
}

/** Counts the character classes (upper, lower, digit, symbol); a real secret mixes >= 3. */
const classes = (value: string): number =>
  [/[A-Z]/, /[a-z]/, /[0-9]/, /[/+=]/].filter((re) => re.test(value)).length;

/**
 * Replaces secrets and personal identifiers with labels and counts what was
 * replaced. Order matters: long tokens, ARN account ids, emails, access key
 * ids, 40-character secrets, then standalone account ids.
 */
export function maskSecrets(text: string): { text: string; hits: MaskHits } {
  const hits = emptyHits();
  const sub = (
    source: string,
    re: RegExp,
    kind: MaskKind,
    label: string,
    keep?: (match: string) => boolean,
  ): string =>
    source.replace(re, (...args) => {
      const match = args[0] as string;
      if (keep && !keep(match)) return match;
      hits[kind] += 1;
      return label;
    });

  let masked = text;
  masked = sub(masked, /[A-Za-z0-9/+=]{100,}/g, 'token', '[トークン]');
  masked = masked.replace(
    /(arn:aws[a-z-]*:[a-z0-9-]+:[a-z0-9-]*:)\d{12}(:)/g,
    (_match, prefix: string, suffix: string) => {
      hits.arnAccount += 1;
      return `${prefix}[アカウントID]${suffix}`;
    },
  );
  masked = sub(masked, /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, 'email', '[メール]');
  masked = sub(
    masked,
    /\b(?:AKIA|ASIA|AGPA|AIDA|AROA|ANPA|ANVA|AIPA)[A-Z0-9]{16}\b/g,
    'accessKey',
    '[アクセスキー]',
  );
  masked = sub(
    masked,
    /(?<![A-Za-z0-9/+=])[A-Za-z0-9/+=]{40}(?![A-Za-z0-9/+=])/g,
    'secretKey',
    '[秘密キー]',
    (match) => classes(match) >= 3,
  );
  masked = sub(masked, /(?<!\d)\d{4}-?\d{4}-?\d{4}(?!\d)/g, 'accountId', '[アカウントID]');
  return { text: masked, hits };
}

/**
 * The first few meaningful OCR lines: trimmed, 3+ characters, duplicates
 * dropped, original order. Same behavior as the old app's `keyLines`.
 */
export function keyLines(ocrText: string, max = SCREEN_LINES): string[] {
  if (max <= 0) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of ocrText.split(/\r?\n/)) {
    const line = raw.replace(/\s+/g, ' ').trim();
    if (line.length < 3 || seen.has(line)) continue;
    seen.add(line);
    out.push(line);
    if (out.length >= max) break;
  }
  return out;
}

/** Cuts to `max` UTF-16 code units without splitting a surrogate pair. */
function cut(value: string, max: number): string {
  if (value.length <= max) return value;
  let end = max;
  const code = value.charCodeAt(end - 1);
  if (code >= 0xd800 && code <= 0xdbff) end -= 1;
  return value.slice(0, end);
}

export interface BuiltQuestion {
  question: string;
  hits: MaskHits;
}

/**
 * Builds the one question string: fixed prompt, optional user wording, then
 * key screen lines. Masking runs before cutting, so the result never contains
 * a raw secret from `ocrText` or `userQuestion` and never exceeds
 * QUESTION_MAX.
 */
export function buildQuestion(
  kind: NavigatorKind,
  ocrText: string,
  userQuestion?: string,
): BuiltQuestion {
  const ocr = maskSecrets(ocrText);
  const user = maskSecrets((userQuestion ?? '').replace(/\s+/g, ' ').trim());
  const hits = emptyHits();
  for (const key of Object.keys(hits) as MaskKind[]) {
    hits[key] = ocr.hits[key] + user.hits[key];
  }

  const head = cut(
    user.text ? `${PROMPTS[kind]} ${user.text}` : PROMPTS[kind],
    HEAD_MAX,
  );
  let screen = '';
  for (const line of keyLines(ocr.text, SCREEN_LINES)) {
    const next = `${screen}${screen ? '\n' : ''}${cut(line, LINE_MAX)}`;
    if (next.length > SCREEN_MAX) break;
    screen = next;
  }
  const question = cut(screen ? `${head}\n[画面]\n${screen}` : head, QUESTION_MAX);
  return { question, hits };
}

export interface NavigatorSource {
  n: number;
  url: string;
  title: string;
}

export interface NavigatorAnswer {
  answer: string;
  sources: NavigatorSource[];
  grounded: boolean;
}

export interface NavigatorRequest {
  kind: NavigatorKind;
  /** Already-built question. `askNavigator` masks and caps it again. */
  question: string;
  captureId?: string;
}

/**
 * Integration boundary for a Navigator answer. A future implementation may
 * call the owner-scoped backend that invokes Strands on AgentCore Runtime;
 * the browser must never call Bedrock/AgentCore directly.
 */
export interface AskNavigator {
  ask(request: NavigatorRequest, signal?: AbortSignal): Promise<NavigatorAnswer>;
}

/**
 * Only official AWS documentation links are safe to render. The hostname must
 * be exactly docs.aws.amazon.com (or a subdomain); look-alike hosts, plain
 * HTTP, credentials, and non-default ports are rejected.
 */
export function safeSourceUrl(value: string): string | undefined {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:') return undefined;
    if (url.username || url.password) return undefined;
    if (url.port && url.port !== '443') return undefined;
    const host = url.hostname.toLowerCase();
    if (host !== 'docs.aws.amazon.com' && !host.endsWith('.docs.aws.amazon.com')) {
      return undefined;
    }
    return url.toString();
  } catch {
    return undefined;
  }
}

export const DEFAULT_MOCK_ANSWER: NavigatorAnswer = {
  answer:
    'S3 コンソールでバケット名を入力し、[バケットを作成] を選択します。' +
    'アクセスキーやアカウント ID は送信文からマスクされています。',
  sources: [
    {
      n: 1,
      url: 'https://docs.aws.amazon.com/AmazonS3/latest/userguide/creating-bucket.html',
      title: 'Amazon S3 ユーザーガイド: バケットの作成',
    },
    {
      n: 2,
      url: 'https://docs.aws.amazon.com/IAM/latest/UserGuide/id_credentials_access-keys.html',
      title: 'IAM ユーザーガイド: アクセスキー',
    },
  ],
  grounded: true,
};

function abortError(): Error {
  const error = new Error('Navigator request was cancelled');
  error.name = 'AbortError';
  return error;
}

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(abortError());
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(abortError());
      },
      { once: true },
    );
  });
}

export interface MockNavigatorOptions {
  /** Deterministic fixture answer. Defaults to DEFAULT_MOCK_ANSWER. */
  answer?: NavigatorAnswer;
  /** Simulated latency so the loading state can be exercised. */
  delayMs?: number;
  /** Simulated backend failure for the error-path test. */
  fail?: boolean;
}

/**
 * Deterministic local implementation. It never fetches, opens a socket, calls
 * AWS, or reads user data. The same request always returns the same answer.
 */
export class MockNavigator implements AskNavigator {
  private readonly answer: NavigatorAnswer;
  private readonly delayMs: number;
  private readonly fail: boolean;

  constructor(options: MockNavigatorOptions = {}) {
    this.answer = options.answer ?? DEFAULT_MOCK_ANSWER;
    this.delayMs = options.delayMs ?? 0;
    this.fail = options.fail ?? false;
  }

  async ask(_request: NavigatorRequest, signal?: AbortSignal): Promise<NavigatorAnswer> {
    await wait(this.delayMs, signal);
    if (signal?.aborted) throw abortError();
    if (this.fail) throw new Error('Mock navigator failure');
    const sources = this.answer.sources
      .filter((source) => safeSourceUrl(source.url) !== undefined)
      .map((source) => ({ ...source, url: safeSourceUrl(source.url) as string }));
    return {
      answer: this.answer.answer,
      sources,
      grounded: this.answer.grounded && sources.length > 0,
    };
  }
}

/**
 * Future production implementation, documented but intentionally not wired.
 *
 * Contract for the backend slice:
 *   POST <owner-scoped endpoint>/navigator/ask
 *   body: { captureId, kind, question }  // question <= 500, already masked
 *   response: { answer, sources: [{ n, url, title }], grounded, citationStatus }
 *
 * The endpoint must derive the owner from the verified Cognito/IAM identity,
 * read captures only under that identity, enforce per-identity daily model
 * caps, and call the Strands agent on AgentCore Runtime with official-source
 * retrieval. The browser must never hold AWS credentials or call AgentCore
 * directly. This class currently fails before any network access.
 */
export class StrandsAgentCoreNavigator implements AskNavigator {
  private readonly endpoint?: string;

  constructor(endpoint?: string) {
    this.endpoint = endpoint;
  }

  async ask(): Promise<NavigatorAnswer> {
    throw new Error(
      `Strands/AgentCore Navigator is not connected in this local demo${
        this.endpoint ? ` (${this.endpoint})` : ''
      }.`,
    );
  }
}

/**
 * Calls an `AskNavigator` after masking and capping the exact outgoing
 * question again. Sources are filtered to official HTTPS documentation URLs;
 * an answer with no safe citation is reported as ungrounded so the UI can
 * show a warning instead of silently accepting it.
 */
export async function askNavigator(
  navigator: AskNavigator,
  request: NavigatorRequest,
  signal?: AbortSignal,
): Promise<NavigatorAnswer> {
  const question = cut(maskSecrets(request.question).text, QUESTION_MAX);
  const result = await navigator.ask({ ...request, question }, signal);
  const sources = (Array.isArray(result.sources) ? result.sources : [])
    .map((source, index) => {
      const url = safeSourceUrl(source?.url ?? '');
      if (!url) return undefined;
      return {
        n: Number.isFinite(source.n) ? source.n : index + 1,
        url,
        title: typeof source.title === 'string' ? source.title : url,
      };
    })
    .filter((source): source is NavigatorSource => source !== undefined);
  return {
    answer: typeof result.answer === 'string' ? result.answer : '',
    sources,
    grounded: result.grounded === true && sources.length > 0,
  };
}