/**
 * Read-only reader for the old re:Translate public share links (T-021).
 *
 * Old URLs are `/share/#<uuid>`; the viewer fetches `/share-api/<uuid>` and
 * receives one of two envelopes:
 *
 *   v1: { ok: true, data: ExportFile }
 *   v2: { ok: true, v: 2, url: <short-lived presigned URL to ExportFile> }
 *
 * Both carry the `retranslate-timeline-export` ExportFile shape from
 * reinvent-translator's web/src/lib/timeline/export.ts. v2 adds the
 * `reference` block from web/src/lib/shareRef.ts (title, categories, caption
 * summaries, optional extra blocks and, additively, an index list).
 *
 * This module is pure: it performs no network access, has no DOM/AWS
 * dependency, never executes HTML, and never mutates its input. The v2
 * envelope returns the URL for the caller to fetch; the fetched text/object
 * is then validated with `parseShareSnapshot`. Unknown fields are ignored so
 * future additive changes do not break old links.
 */

import type {
  ShareCategories,
  ShareCategory,
  ShareIndexEntry,
  ShareItem,
  ShareItemKind,
  ShareItemStatus,
  ShareMetadata,
  SharePeriod,
  ShareReference,
  ShareSessionSummary,
  ShareSnapshot,
  ShareSummary,
} from './types.js';

export const SHARE_EXPORT_SCHEMA = 'retranslate-timeline-export';
export const SHARE_EXPORT_VERSION = 1;
export const SHARE_REFERENCE_VERSION = 2;
export const SHARE_APP = 're:Translate';
export const SHARE_DEFAULT_TITLE = '共有されたタイムライン';

/** Same caps as the old importer, plus explicit reference/index caps. */
export const MAX_SHARE_TEXT_CHARS = 40 * 1024 * 1024;
export const MAX_SHARE_ITEMS = 5000;
export const MAX_SHARE_OPLOG_ITEMS = 5000;
export const MAX_SHARE_PHOTO_CHARS = 2 * 1024 * 1024;
export const MAX_SHARE_PHOTO_TOTAL_CHARS = 36 * 1024 * 1024;
export const MAX_SHARE_ID_CHARS = 160;
export const MAX_SHARE_TITLE_CHARS = 300;
export const MAX_SHARE_ITEM_TEXT_CHARS = 4000;
export const MAX_SHARE_DESCRIPTION_CHARS = 400;
export const MAX_SHARE_SUMMARY_CHARS = 600;
export const MAX_SHARE_SUMMARIES = 200;
export const MAX_SHARE_INDEX_ENTRIES = 50;
export const MAX_SHARE_URL_CHARS = 4096;

export const SHARE_CATEGORY_ORDER: readonly ShareCategory[] = [
  'sessions',
  'photos',
  'memos',
  'summaries',
  'places',
  'history',
  'captionText',
];

const KINDS: readonly ShareItemKind[] = [
  'session',
  'photo',
  'memo',
  'move',
  'stay',
  'conv',
  'cam',
  'ask',
  'captions',
  'translate',
  'voice',
  'reco',
  'report',
  'announce',
];
const STATUSES: readonly ShareItemStatus[] = ['confirmed', 'planned', 'inferred'];
const OP_KINDS: readonly ShareItemKind[] = [
  'captions',
  'translate',
  'voice',
  'reco',
  'report',
  'announce',
];
const OPLOG_SCHEMA_VERSION = 1;
const MIN_TS = Date.UTC(2000, 0, 1);
const MAX_TS = Date.UTC(2100, 0, 1);

/**
 * Only these raster image data URLs may appear as `item.photo`. SVG, GIF,
 * HTML, external URLs, and non-base64 payloads are rejected. The old app
 * wrote JPEG; PNG/WebP are accepted because exports and newer shares may
 * use them, and because all three are raster formats that a browser cannot
 * execute.
 */
export const SHARE_PHOTO_DATA_URL = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

export type ShareErrorCode =
  | 'too-large'
  | 'invalid-json'
  | 'invalid-envelope'
  | 'server-error'
  | 'unsupported-version'
  | 'invalid-url'
  | 'invalid-schema'
  | 'invalid-items'
  | 'invalid-item'
  | 'invalid-photo'
  | 'too-many-items'
  | 'too-many-photos'
  | 'invalid-oplog';

export type ShareSnapshotResult =
  | { ok: true; snapshot: ShareSnapshot }
  | { ok: false; reason: string; code: ShareErrorCode };

export type ShareEnvelopeResult =
  | { ok: true; source: 'v1'; snapshot: ShareSnapshot }
  | { ok: true; source: 'v2'; url: string }
  | { ok: false; reason: string; code: ShareErrorCode; serverError?: string };

export interface ShareSnapshotOptions {
  /** Which envelope supplied the payload; defaults to reference presence. */
  source?: 'v1' | 'v2';
}

type Row = Record<string, unknown>;

const isRecord = (v: unknown): v is Row =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

// eslint-disable-next-line no-control-regex
const CTRL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

function str(value: unknown, max: number): string | undefined {
  return typeof value === 'string' ? value.replace(CTRL, '').slice(0, max) : undefined;
}

function text(value: unknown, max: number): string {
  return str(value, max) ?? '';
}

function timestamp(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= MIN_TS && value <= MAX_TS
    ? Math.round(value)
    : undefined;
}

function finite(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | undefined {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : undefined;
}

function fail(code: ShareErrorCode, reason: string): { ok: false; reason: string; code: ShareErrorCode } {
  return { ok: false, reason, code };
}

/** Returns a problem description, or undefined for a safe image data URL. */
export function photoDataUrlProblem(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length === 0) return 'not a non-empty string';
  if (value.length > MAX_SHARE_PHOTO_CHARS) return 'photo is too large';
  const match = SHARE_PHOTO_DATA_URL.exec(value);
  // `$` also matches before a final newline; the full-length check keeps the
  // accepted alphabet exact (no whitespace/control characters can slip in).
  if (!match || match[0] !== value) return 'unsupported or malformed image data URL';
  return undefined;
}

export function isSafePhotoDataUrl(value: unknown): value is string {
  return photoDataUrlProblem(value) === undefined;
}

function isSafeHttpsUrl(value: unknown, allowLocalhost = false): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_SHARE_URL_CHARS) {
    return false;
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.username || url.password) return false;
  if (url.protocol === 'https:') return true;
  if (!allowLocalhost || url.protocol !== 'http:') return false;
  return url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '::1';
}

// ---------------------------------------------------------------------------
// Items
// ---------------------------------------------------------------------------

interface PhotoBudget {
  chars: number;
}

function cleanSession(value: unknown): ShareSessionSummary | undefined {
  if (!isRecord(value)) return undefined;
  const eventId = str(value.eventId, 120);
  const title = str(value.title, 300);
  if (!eventId || title === undefined) return undefined;
  const level =
    typeof value.level === 'number' && [0, 100, 200, 300, 400, 500].includes(value.level)
      ? value.level
      : 0;
  return {
    eventId,
    title,
    titleJa: str(value.titleJa, 300),
    code: str(value.code, 40),
    typeLabel: str(value.typeLabel, 60) ?? '',
    level,
    levelLabel: str(value.levelLabel, 40),
    trackId: str(value.trackId, 40) ?? '',
    trackJa: str(value.trackJa, 60) ?? '',
    venueId: str(value.venueId, 60),
    room: str(value.room, 120) ?? '',
    // The old importer recomputes the catalog link from the code; the share
    // viewer does not render external links at all, so no link is carried.
  };
}

function readItem(
  value: unknown,
  index: number,
  opsOnly: boolean,
  photos: Record<string, string>,
  budget: PhotoBudget,
): ShareItem | string {
  if (!isRecord(value)) return `項目 ${index + 1} の形式が正しくありません`;
  const id = str(value.id, MAX_SHARE_ID_CHARS);
  const start = timestamp(value.start);
  const end = timestamp(value.end);
  const kind = oneOf(value.kind, opsOnly ? OP_KINDS : KINDS);
  const status = oneOf(value.status, STATUSES);
  const title = str(value.title, MAX_SHARE_TITLE_CHARS);
  if (!id || start === undefined || end === undefined || !kind || !status || title === undefined) {
    return `項目 ${index + 1} の値が正しくありません`;
  }
  const item: ShareItem = {
    id,
    kind,
    start,
    end: Math.max(start, end),
    status,
    title,
    evidence: [],
  };
  const placeId = str(value.placeId, 60);
  const placeName = str(value.placeName, 120);
  const body = str(value.text, MAX_SHARE_ITEM_TEXT_CHARS);
  if (placeId) item.placeId = placeId;
  if (placeName) item.placeName = placeName;
  if (body) item.text = body;
  if (Array.isArray(value.evidence)) {
    item.evidence = value.evidence
      .slice(0, 10)
      .map((entry) => str(entry, 30))
      .filter((entry): entry is string => !!entry);
  }
  if (value.needsConfirm === true) item.needsConfirm = true;
  const sessionId = str(value.sessionId, MAX_SHARE_ID_CHARS);
  if (sessionId) item.sessionId = sessionId;
  if (value.cover === true && (kind === 'photo' || kind === 'cam')) item.cover = true;
  const session = cleanSession(value.session);
  if (session) item.session = session;
  // Operation-log rows never carry photos (same rule as the old importer).
  if (typeof value.photo === 'string' && !opsOnly) {
    const problem = photoDataUrlProblem(value.photo);
    if (problem) return `項目 ${index + 1} の写真が正しくありません (${problem})`;
    budget.chars += value.photo.length;
    if (budget.chars > MAX_SHARE_PHOTO_TOTAL_CHARS) return '写真の合計が大きすぎます';
    item.photo = value.photo;
    photos[id] = value.photo;
  }
  return item;
}

// ---------------------------------------------------------------------------
// Reference block (v2)
// ---------------------------------------------------------------------------

function readSummary(value: unknown): ShareSummary | undefined {
  if (!isRecord(value)) return undefined;
  const id = str(value.id, MAX_SHARE_ID_CHARS);
  const overview = str(value.overview, MAX_SHARE_SUMMARY_CHARS);
  const at = finite(value.at);
  if (!id || !overview || at === undefined) return undefined;
  const out: ShareSummary = {
    id,
    at,
    overview,
    points: stringList(value.points, 7, 120),
    notes: stringList(value.notes, 6, 120),
  };
  const place = str(value.place, 120);
  const sessionId = str(value.sessionId, MAX_SHARE_ID_CHARS);
  if (place) out.place = place;
  if (sessionId) out.sessionId = sessionId;
  return out;
}

function stringList(value: unknown, maxItems: number, maxChars: number): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .slice(0, maxItems)
    .map((entry) => text(entry, maxChars))
    .filter(Boolean);
}

function readIndex(value: unknown): ShareIndexEntry[] {
  if (!Array.isArray(value)) return [];
  const out: ShareIndexEntry[] = [];
  for (const entry of value.slice(0, MAX_SHARE_INDEX_ENTRIES)) {
    if (typeof entry === 'string') {
      const id = str(entry, MAX_SHARE_ID_CHARS);
      if (id) out.push({ id });
      continue;
    }
    if (!isRecord(entry)) continue;
    const id = str(entry.id, MAX_SHARE_ID_CHARS);
    if (!id) continue;
    const item: ShareIndexEntry = { id };
    const title = str(entry.title, 200);
    const url = str(entry.url, MAX_SHARE_URL_CHARS);
    if (title) item.title = title;
    // Keep a URL only when it is safe HTTPS; it is metadata, not a request.
    if (isSafeHttpsUrl(url)) item.url = url;
    out.push(item);
  }
  return out;
}

function readCategories(value: unknown): ShareCategories {
  const source = isRecord(value) ? value : {};
  const out = {} as ShareCategories;
  for (const key of SHARE_CATEGORY_ORDER) out[key] = source[key] === true;
  return out;
}

function readPublishedAt(value: unknown): string {
  const published = text(value, 40);
  return published && !Number.isNaN(Date.parse(published)) ? published : '';
}

/** Mirrors parseReference in the old viewer: malformed blocks are treated as v1. */
function readReference(raw: Row): ShareReference | null {
  if (!isRecord(raw.reference)) return null;
  const ref = raw.reference;
  if (ref.v !== SHARE_REFERENCE_VERSION) return null;
  const summaries: ShareSummary[] = [];
  if (Array.isArray(ref.summaries)) {
    for (const value of ref.summaries.slice(0, MAX_SHARE_SUMMARIES)) {
      const summary = readSummary(value);
      if (summary) summaries.push(summary);
    }
  }
  return {
    v: SHARE_REFERENCE_VERSION,
    title: text(ref.title, 80),
    description: text(ref.description, MAX_SHARE_DESCRIPTION_CHARS),
    publishedAt: readPublishedAt(ref.publishedAt),
    categories: readCategories(ref.categories),
    summaries,
    index: readIndex(ref.index),
  };
}

function deriveCategories(items: ShareItem[], photos: Record<string, string>): ShareCategories {
  return {
    sessions: items.some((item) => item.kind === 'session'),
    photos: items.some((item) => item.kind === 'photo' || !!photos[item.id]),
    memos: items.some((item) => item.kind === 'memo'),
    summaries: false,
    places: items.some((item) => item.kind === 'stay' || item.kind === 'move'),
    history: false,
    captionText: false,
  };
}

const LA_DAY = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Los_Angeles',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** YYYY-MM-DD in Las Vegas, the old app's share/index day boundary. */
export function shareDayKey(epochMs: number): string {
  const parts = Object.fromEntries(LA_DAY.formatToParts(new Date(epochMs)).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function dayString(value: unknown): string | undefined {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined;
}

function readPeriod(
  raw: Row,
  reference: ShareReference | null,
  items: ShareItem[],
  summaries: ShareSummary[],
): SharePeriod | null {
  const refRow = reference && isRecord(raw.reference) ? raw.reference : {};
  const explicit = isRecord(refRow.period) ? refRow.period : {};
  let from =
    dayString(explicit.from) ??
    dayString(refRow.periodFrom) ??
    dayString(raw.periodFrom);
  let to =
    dayString(explicit.to) ??
    dayString(refRow.periodTo) ??
    dayString(raw.periodTo);
  if (!from || !to) {
    const times = [
      ...items.flatMap((item) => [item.start, item.end]),
      ...summaries.map((summary) => summary.at),
    ].filter((value) => Number.isFinite(value));
    if (times.length) {
      from = from ?? shareDayKey(Math.min(...times));
      to = to ?? shareDayKey(Math.max(...times));
    }
  }
  if (!from || !to) return null;
  return from <= to ? { from, to } : { from: to, to: from };
}

function readMetadata(
  raw: Row,
  reference: ShareReference | null,
  items: ShareItem[],
  photos: Record<string, string>,
  exportedAt: string,
): ShareMetadata {
  const summaries = reference?.summaries ?? [];
  const topLevelIndex = readIndex(raw.index);
  return {
    title: reference?.title ?? '',
    description: reference?.description ?? '',
    publishedAt: reference?.publishedAt || exportedAt,
    period: readPeriod(raw, reference, items, summaries),
    categories: reference?.categories ?? deriveCategories(items, photos),
    summaries,
    index: reference?.index.length ? reference.index : topLevelIndex,
  };
}

// ---------------------------------------------------------------------------
// ExportFile / snapshot
// ---------------------------------------------------------------------------

function readItems(
  list: unknown[],
  opsOnly: boolean,
  seen: Set<string>,
  photos: Record<string, string>,
  budget: PhotoBudget,
): ShareItem[] | string {
  const items: ShareItem[] = [];
  for (let index = 0; index < list.length; index++) {
    const item = readItem(list[index], index, opsOnly, photos, budget);
    if (typeof item === 'string') return item;
    if (seen.has(item.id)) return '項目の id が重複しています';
    seen.add(item.id);
    items.push(item);
  }
  return items;
}

/**
 * Validates an ExportFile object (v1 `data` or the JSON fetched through a v2
 * presigned URL). Unknown fields are dropped; malformed items, photos and
 * version/schema markers reject the whole snapshot with a reason.
 */
export function parseShareSnapshot(
  input: unknown,
  options: ShareSnapshotOptions = {},
): ShareSnapshotResult {
  if (typeof input === 'string') return parseShareSnapshotText(input, options);
  if (!isRecord(input)) return fail('invalid-envelope', '共有データの形式が正しくありません');
  if (input.schema !== SHARE_EXPORT_SCHEMA) {
    return fail('invalid-schema', 'このアプリが書き出したタイムラインではありません');
  }
  if (input.version !== SHARE_EXPORT_VERSION) {
    return fail(
      'unsupported-version',
      `対応していない版です (版 ${String(input.version).slice(0, 10)})`,
    );
  }
  if (!Array.isArray(input.items)) return fail('invalid-items', 'items がありません');
  if (input.items.length > MAX_SHARE_ITEMS) {
    return fail('too-many-items', `項目が多すぎます (上限 ${MAX_SHARE_ITEMS} 件)`);
  }

  const photos: Record<string, string> = {};
  const budget: PhotoBudget = { chars: 0 };
  const seen = new Set<string>();
  const items = readItems(input.items, false, seen, photos, budget);
  if (typeof items === 'string') {
    const code: ShareErrorCode = items.includes('写真') ? 'invalid-photo' : 'invalid-item';
    return fail(code, items);
  }

  // The old importer accepts an optional oplog appendix and appends its rows.
  // Share snapshots do not normally contain one, but validating it keeps
  // parity with the old reader instead of silently ignoring a malformed one.
  if (input.oplog !== undefined) {
    if (!isRecord(input.oplog) || input.oplog.version !== OPLOG_SCHEMA_VERSION) {
      return fail(
        'invalid-oplog',
        `操作ログの版に対応していません (版 ${
          isRecord(input.oplog) ? String(input.oplog.version).slice(0, 10) : '?'
        })`,
      );
    }
    if (!Array.isArray(input.oplog.items)) {
      return fail('invalid-oplog', '操作ログの items がありません');
    }
    if (input.oplog.items.length > MAX_SHARE_OPLOG_ITEMS) {
      return fail('invalid-oplog', `操作ログが多すぎます (上限 ${MAX_SHARE_OPLOG_ITEMS} 件)`);
    }
    const opItems = readItems(input.oplog.items, true, seen, photos, budget);
    if (typeof opItems === 'string') return fail('invalid-oplog', `操作ログ: ${opItems}`);
    items.push(...opItems);
  }

  const reference = readReference(input);
  const exportedAtText = text(input.exportedAt, 40);
  const exportedAt = exportedAtText && !Number.isNaN(Date.parse(exportedAtText)) ? exportedAtText : '';
  const snapshot: ShareSnapshot = {
    schema: SHARE_EXPORT_SCHEMA,
    version: SHARE_EXPORT_VERSION,
    exportedAt,
    timezone: text(input.timezone, 80) || 'America/Los_Angeles',
    items,
    photos,
    metadata: readMetadata(input, reference, items, photos, exportedAt),
    reference,
    source: options.source ?? (reference ? 'v2' : 'v1'),
  };
  return { ok: true, snapshot };
}

export function parseShareSnapshotText(
  text: string,
  options: ShareSnapshotOptions = {},
): ShareSnapshotResult {
  if (typeof text !== 'string') return fail('invalid-json', 'JSON として読み込めません');
  if (text.length > MAX_SHARE_TEXT_CHARS) {
    return fail('too-large', `ファイルが大きすぎます (上限 ${MAX_SHARE_TEXT_CHARS / 1024 / 1024} MB)`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return fail('invalid-json', 'JSON として読み込めません');
  }
  return parseShareSnapshot(raw, options);
}

// ---------------------------------------------------------------------------
// Lambda envelope
// ---------------------------------------------------------------------------

function readEnvelopeObject(raw: unknown): ShareEnvelopeResult {
  if (!isRecord(raw)) return fail('invalid-envelope', '共有データの形式が正しくありません');
  if (raw.ok === false) {
    const message = text(raw.message, 400) || '共有を開けませんでした';
    return {
      ok: false,
      reason: message,
      code: 'server-error',
      serverError: text(raw.error, 80) || 'unknown',
    };
  }
  if (raw.ok !== true) return fail('invalid-envelope', '共有データの形式が正しくありません');
  if (raw.v !== undefined) {
    if (raw.v !== SHARE_REFERENCE_VERSION) {
      return fail('unsupported-version', `対応していない共有の版です (版 ${String(raw.v).slice(0, 10)})`);
    }
    if (!isSafeHttpsUrl(raw.url, true)) {
      return fail('invalid-url', '共有データの URL が正しくありません');
    }
    return { ok: true, source: 'v2', url: raw.url };
  }
  if (!('data' in raw)) return fail('invalid-envelope', '共有データがありません');
  const parsed = parseShareSnapshot(raw.data, { source: 'v1' });
  if (!parsed.ok) return parsed;
  return { ok: true, source: 'v1', snapshot: parsed.snapshot };
}

/**
 * Parses the `/share-api/<uuid>` response. v1 returns the validated snapshot;
 * v2 returns the short-lived URL whose body must be passed to
 * `parseShareSnapshot`. No request is made here.
 */
export function parseShareEnvelope(input: unknown): ShareEnvelopeResult {
  if (typeof input !== 'string') return readEnvelopeObject(input);
  if (input.length > MAX_SHARE_TEXT_CHARS) {
    return fail('too-large', `ファイルが大きすぎます (上限 ${MAX_SHARE_TEXT_CHARS / 1024 / 1024} MB)`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(input);
  } catch {
    return fail('invalid-json', 'JSON として読み込めません');
  }
  return readEnvelopeObject(raw);
}

/** Alias used by callers that think of the envelope as the share response. */
export const readShareEnvelope = parseShareEnvelope;
export const readShareSnapshot = parseShareSnapshot;
