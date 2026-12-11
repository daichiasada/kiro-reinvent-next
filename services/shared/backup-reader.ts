/**
 * Read-only reader for the existing re:Translate cloud backup format.
 *
 * Input is the parsed `backup/<identityId>/data.json` object (not a string and
 * not an S3 response). Output is a new, typed object; the input is never
 * mutated. Blob bytes are resolved separately through the `BlobStore`
 * interface, so this module has no AWS, S3, IndexedDB, DOM or network
 * dependency and is safe to run in Node, a browser, or a Lambda.
 *
 * Compatibility rules (see docs/adr/0002-data-contract.md):
 * - unknown top-level / row fields are ignored (future additive changes);
 * - a row is skipped when its required shape is invalid or a blob reference
 *   is unsafe (outside the expected prefix, or containing `..`);
 * - malformed optional metadata is omitted with a warning, keeping the row;
 * - text is capped only at a large safety limit, not at a product limit.
 *
 * Reference only (not imported): reinvent-translator/web/src/lib/backup.ts,
 * db.ts, history.ts, handson/db.ts, timeline/types.ts, oplog/*, trash.ts.
 */

import type {
  BackupReadOptions,
  BackupReadResult,
  BlobKeyCheckOptions,
  BlobRef,
  BlobStore,
  BlobStoreName,
  CamShot,
  CamTextBox,
  CaptionLine,
  CaptionSummary,
  CaptionText,
  ConvItem,
  ConvSession,
  Entry,
  EntryHash,
  GeoPoint,
  HandsonData,
  HandsonLab,
  HandsonNavigator,
  HandsonShot,
  ManualTimelineEntry,
  OpData,
  OpKind,
  OpLogData,
  OpRecord,
  Report,
  SkippedRow,
  TimelineData,
  TimelineFix,
  TimelineOverride,
  TrashRow,
} from './types.js';

export const BACKUP_SCHEMA = 'retranslate-backup';
export const BACKUP_VERSION = 1;

/** Safety caps. They are far above normal memo/caption sizes (old app caps one caption run at 300 KB). */
export const MAX_TEXT_CHARS = 1_000_000;
export const MAX_TITLE_CHARS = 10_000;
export const MAX_ID_CHARS = 512;
export const MAX_BLOB_KEY_CHARS = 2_048;
export const MAX_LOCAL_CHARS = 100_000;
const MAX_BLOB_TYPE_CHARS = 200;
const MAX_WARNINGS = 1_000;
const MAX_LIST_ITEMS = 100_000;

/** The only localStorage keys the old backup carries. Unknown keys are dropped. */
export const LOCAL_KEYS = [
  'currentReportId',
  'timelineRec',
  'oplogOn',
  'oplogCaptionText',
  'tlShowOps',
  'convSettings',
] as const;

export const OP_KINDS: readonly OpKind[] = [
  'captions',
  'translate',
  'voice',
  'reco',
  'report',
  'announce',
];

type Row = Record<string, unknown>;
type Bytes = Uint8Array | readonly number[];

const hasOwn = (o: Row, key: string): boolean => Object.prototype.hasOwnProperty.call(o, key);
const isRecord = (v: unknown): v is Row => typeof v === 'object' && v !== null && !Array.isArray(v);

const clip = (s: string, max: number): string => (s.length > max ? s.slice(0, max) : s);

function str(v: unknown, max = MAX_TEXT_CHARS): string | undefined {
  return typeof v === 'string' ? clip(v, max) : undefined;
}

function idStr(v: unknown): string | undefined {
  const s = str(v, MAX_ID_CHARS);
  return s ? s : undefined;
}

function num(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

function int(v: unknown): number | undefined {
  const n = num(v);
  return n !== undefined && Number.isInteger(n) ? n : undefined;
}

function nonNegInt(v: unknown): number | undefined {
  const n = int(v);
  return n !== undefined && n >= 0 ? n : undefined;
}

function bool(v: unknown): boolean | undefined {
  return typeof v === 'boolean' ? v : undefined;
}

function stringArray(v: unknown, maxItems = MAX_LIST_ITEMS, maxChars = MAX_TEXT_CHARS): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const item of v.slice(0, maxItems)) {
    if (typeof item === 'string') out.push(clip(item, maxChars));
  }
  return out;
}

function oneOf<T extends string>(v: unknown, allowed: readonly T[]): T | undefined {
  return typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : undefined;
}

/** Collects malformed-row counts and human-readable warnings. */
class Issues {
  readonly warnings: string[] = [];
  readonly skippedRows: SkippedRow[] = [];
  readonly skippedByArea: Record<string, number> = {};

  warn(message: string): void {
    if (this.warnings.length < MAX_WARNINGS) this.warnings.push(message);
  }

  skip(area: string, index: number, reason: string): void {
    this.skippedRows.push({ area, index, reason });
    this.skippedByArea[area] = (this.skippedByArea[area] ?? 0) + 1;
    this.warn(`${area}[${index}] skipped: ${reason}`);
  }
}

// ---------------------------------------------------------------------------
// Blob references
// ---------------------------------------------------------------------------

function expectedBlobRoot(options: BackupReadOptions): string | undefined {
  const raw =
    options.blobPrefix !== undefined
      ? options.blobPrefix
      : options.identityId !== undefined
        ? `backup/${options.identityId}/`
        : undefined;
  if (raw === undefined) return undefined;
  if (raw.endsWith('/blobs/')) return raw;
  if (raw.endsWith('/')) return `${raw}blobs/`;
  return raw;
}

/**
 * Returns a reason string when a blob key is unsafe, or undefined when valid.
 *
 * Accepted shape: `backup/<identity>/blobs/<store>/<rowId>/<field>`.
 * With `blobPrefix`/`identityId`, the key must be inside that exact prefix.
 */
export function blobKeyProblem(
  key: unknown,
  options: BlobKeyCheckOptions = {},
): string | undefined {
  if (typeof key !== 'string' || key.length === 0) return 'not a non-empty string';
  if (key.length > MAX_BLOB_KEY_CHARS) return 'key too long';
  if (key.includes('..')) return 'contains ".."';
  if (key.includes('\\')) return 'contains a backslash';
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(key)) return 'contains a control character';
  if (key.includes('?') || key.includes('#')) return 'contains a URL delimiter';

  const root = expectedBlobRoot(options);
  let rest: string;
  if (root !== undefined) {
    if (!/^backup\/[^/]+\/blobs\/$/.test(root) || root.includes('..')) {
      return 'invalid expected prefix';
    }
    if (!key.startsWith(root)) return 'outside the expected prefix';
    rest = key.slice(root.length);
  } else {
    const m = /^backup\/([^/]+)\/blobs\/(.+)$/.exec(key);
    if (!m) return 'not a backup/<identity>/blobs/... key';
    rest = m[2];
  }

  const segments = rest.split('/');
  if (segments.some((s) => s === '' || s === '.' || s === '..')) return 'unsafe path segment';
  if (options.store !== undefined) {
    if (segments[0] !== options.store) return `not under blobs/${options.store}/`;
    if (segments.length < 3) return 'missing row id or field';
  } else if (segments.length < 3) {
    return 'missing store, row id or field';
  }
  return undefined;
}

export function isValidBlobKey(
  key: unknown,
  options: BlobKeyCheckOptions = {},
): key is string {
  return blobKeyProblem(key, options) === undefined;
}

function readBlobRef(value: unknown, options: BlobKeyCheckOptions): BlobRef | undefined {
  if (!isRecord(value)) return undefined;
  if (!isValidBlobKey(value.$blob, options)) return undefined;
  const type = str(value.type, MAX_BLOB_TYPE_CHARS);
  return {
    $blob: value.$blob,
    type: type && type.length > 0 ? type : 'application/octet-stream',
  };
}

// ---------------------------------------------------------------------------
// Main stores
// ---------------------------------------------------------------------------

function readReport(value: unknown, index: number, issues: Issues): Report | undefined {
  if (!isRecord(value)) {
    issues.skip('reports', index, 'not an object');
    return undefined;
  }
  const id = idStr(value.id);
  const title = str(value.title, MAX_TITLE_CHARS);
  if (!id || title === undefined) {
    issues.skip('reports', index, 'missing id or title');
    return undefined;
  }
  const createdAt = num(value.createdAt) ?? 0;
  const updatedAt = num(value.updatedAt) ?? createdAt;
  const out: Report = { id, title, createdAt, updatedAt };
  const output = str(value.output, MAX_TEXT_CHARS);
  if (output !== undefined) out.output = output;
  return out;
}

function readGeoPoint(value: unknown): GeoPoint | undefined {
  if (!isRecord(value)) return undefined;
  const lat = num(value.lat);
  const lng = num(value.lng);
  if (lat === undefined || lng === undefined) return undefined;
  return { lat, lng };
}

function readEntryHash(value: unknown): EntryHash | undefined {
  if (!isRecord(value)) return undefined;
  const sha256 = str(value.sha256, 128);
  const dhash = str(value.dhash, 64);
  if (!sha256 || !dhash || value.v !== 1) return undefined;
  return { sha256, dhash, v: 1 };
}

function readEntry(
  value: unknown,
  area: 'entries' | 'trash',
  index: number,
  options: BackupReadOptions,
  issues: Issues,
): Entry | undefined {
  if (!isRecord(value)) {
    issues.skip(area, index, 'not an object');
    return undefined;
  }
  const id = idStr(value.id);
  const reportId = idStr(value.reportId);
  const at = num(value.at);
  const kind = oneOf(value.kind, ['text', 'photo'] as const);
  if (!id || !reportId || at === undefined || !kind) {
    issues.skip(area, index, 'missing id/reportId/at or invalid kind');
    return undefined;
  }
  const out: Entry = { id, reportId, at, kind };

  const text = str(value.text, MAX_TEXT_CHARS);
  if (text !== undefined) out.text = text;
  const caption = str(value.caption, MAX_TEXT_CHARS);
  if (caption !== undefined) out.caption = caption;

  if (hasOwn(value, 'photo')) {
    const ref = readBlobRef(value.photo, { ...options, store: area });
    if (!ref) {
      issues.skip(area, index, 'invalid photo blob reference');
      return undefined;
    }
    out.photo = ref;
  }
  if (hasOwn(value, 'photoOriginal')) {
    const ref = readBlobRef(value.photoOriginal, { ...options, store: area });
    if (!ref) {
      issues.skip(area, index, 'invalid photoOriginal blob reference');
      return undefined;
    }
    out.photoOriginal = ref;
  }

  const rev = nonNegInt(value.rev);
  if (rev !== undefined) out.rev = rev;
  const rotation = num(value.rotation);
  if (rotation !== undefined) out.rotation = rotation;
  const takenAt = num(value.takenAt);
  if (takenAt !== undefined) out.takenAt = takenAt;
  if (hasOwn(value, 'takenPos')) {
    const pos = readGeoPoint(value.takenPos);
    if (pos) out.takenPos = pos;
    else issues.warn(`${area}[${index}].takenPos: invalid value ignored`);
  }
  if (hasOwn(value, 'hash')) {
    const hash = readEntryHash(value.hash);
    if (hash) out.hash = hash;
    else issues.warn(`${area}[${index}].hash: invalid value ignored`);
  }
  return out;
}

function readConvItem(value: unknown): ConvItem | undefined {
  if (!isRecord(value)) return undefined;
  const at = num(value.at);
  if (at === undefined) return undefined;
  return {
    at,
    lang: str(value.lang, 64) ?? '',
    original: str(value.original, MAX_TEXT_CHARS) ?? '',
    translated: str(value.translated, MAX_TEXT_CHARS) ?? '',
  };
}

function readConvSession(value: unknown, index: number, issues: Issues): ConvSession | undefined {
  if (!isRecord(value)) {
    issues.skip('convSessions', index, 'not an object');
    return undefined;
  }
  const id = idStr(value.id);
  if (!id || !Array.isArray(value.items)) {
    issues.skip('convSessions', index, 'missing id or items array');
    return undefined;
  }
  const startedAt = num(value.startedAt) ?? 0;
  const endedAt = num(value.endedAt) ?? startedAt;
  const items: ConvItem[] = [];
  for (let i = 0; i < Math.min(value.items.length, MAX_LIST_ITEMS); i++) {
    const item = readConvItem(value.items[i]);
    if (item) items.push(item);
    else issues.warn(`convSessions[${index}].items[${i}] skipped`);
  }
  const out: ConvSession = {
    id,
    startedAt,
    endedAt,
    langs: stringArray(value.langs, 64, 64),
    items,
  };
  const title = str(value.title, MAX_TITLE_CHARS);
  if (title !== undefined) out.title = title;
  const titleSource = oneOf(value.titleSource, ['ai', 'user'] as const);
  if (titleSource) out.titleSource = titleSource;
  const partner = str(value.partner, MAX_TITLE_CHARS);
  if (partner !== undefined) out.partner = partner;
  return out;
}

function readCamTextBox(value: unknown): CamTextBox | undefined {
  if (!isRecord(value)) return undefined;
  const text = str(value.text, MAX_TEXT_CHARS);
  const translated = str(value.translated, MAX_TEXT_CHARS);
  if (text === undefined || translated === undefined) return undefined;
  return {
    id: int(value.id) ?? 0,
    text,
    translated,
    left: num(value.left) ?? 0,
    top: num(value.top) ?? 0,
    width: num(value.width) ?? 0,
    height: num(value.height) ?? 0,
  };
}

function readCamShot(
  value: unknown,
  index: number,
  options: BackupReadOptions,
  issues: Issues,
): CamShot | undefined {
  if (!isRecord(value)) {
    issues.skip('camShots', index, 'not an object');
    return undefined;
  }
  const id = idStr(value.id);
  const at = num(value.at);
  if (!id || at === undefined) {
    issues.skip('camShots', index, 'missing id or at');
    return undefined;
  }
  const out: CamShot = {
    id,
    at,
    width: num(value.width) ?? 0,
    height: num(value.height) ?? 0,
    boxes: [],
  };
  if (hasOwn(value, 'image')) {
    const ref = readBlobRef(value.image, { ...options, store: 'camShots' });
    if (!ref) {
      issues.skip('camShots', index, 'invalid image blob reference');
      return undefined;
    }
    out.image = ref;
  }
  if (hasOwn(value, 'thumb')) {
    const ref = readBlobRef(value.thumb, { ...options, store: 'camShots' });
    if (!ref) {
      issues.skip('camShots', index, 'invalid thumb blob reference');
      return undefined;
    }
    out.thumb = ref;
  }
  if (Array.isArray(value.boxes)) {
    for (let i = 0; i < Math.min(value.boxes.length, MAX_LIST_ITEMS); i++) {
      const box = readCamTextBox(value.boxes[i]);
      if (box) out.boxes.push(box);
      else issues.warn(`camShots[${index}].boxes[${i}] skipped`);
    }
  } else if (value.boxes !== undefined) {
    issues.warn(`camShots[${index}].boxes: expected an array`);
  }
  if (hasOwn(value, 'explain')) {
    const e = value.explain;
    if (isRecord(e)) {
      const question = str(e.question, MAX_TEXT_CHARS);
      const text = str(e.text, MAX_TEXT_CHARS);
      if (question !== undefined && text !== undefined) out.explain = { question, text };
      else issues.warn(`camShots[${index}].explain: invalid value ignored`);
    } else {
      issues.warn(`camShots[${index}].explain: invalid value ignored`);
    }
  }
  const venue = str(value.venue, MAX_TITLE_CHARS);
  if (venue !== undefined) out.venue = venue;
  return out;
}

// ---------------------------------------------------------------------------
// Hands-on (Issue #16): the old app writes the key `handson`.
// ---------------------------------------------------------------------------

function readHandsonNavigator(value: unknown): HandsonNavigator | undefined {
  if (!isRecord(value)) return undefined;
  const kind = oneOf(value.kind, ['next', 'error'] as const);
  if (!kind) return undefined;
  const sources: HandsonNavigator['sources'] = [];
  if (Array.isArray(value.sources)) {
    for (const s of value.sources.slice(0, MAX_LIST_ITEMS)) {
      if (!isRecord(s)) continue;
      const url = str(s.url, MAX_TEXT_CHARS);
      const title = str(s.title, MAX_TITLE_CHARS);
      if (url === undefined || title === undefined) continue;
      sources.push({ n: int(s.n) ?? 0, url, title });
    }
  }
  return {
    kind,
    question: str(value.question, MAX_TEXT_CHARS) ?? '',
    answer: str(value.answer, MAX_TEXT_CHARS) ?? '',
    sources,
    grounded: bool(value.grounded) ?? false,
    at: num(value.at) ?? 0,
  };
}

function readHandsonLab(value: unknown, index: number, issues: Issues): HandsonLab | undefined {
  if (!isRecord(value)) {
    issues.skip('handson.labs', index, 'not an object');
    return undefined;
  }
  const id = idStr(value.id);
  const title = str(value.title, MAX_TITLE_CHARS);
  if (!id || title === undefined) {
    issues.skip('handson.labs', index, 'missing id or title');
    return undefined;
  }
  const startedAt = num(value.startedAt) ?? 0;
  const out: HandsonLab = {
    id,
    title,
    startedAt,
    updatedAt: num(value.updatedAt) ?? startedAt,
  };
  const endedAt = num(value.endedAt);
  if (endedAt !== undefined) out.endedAt = endedAt;
  const sessionItemId = idStr(value.sessionItemId);
  if (sessionItemId) out.sessionItemId = sessionItemId;
  const note = str(value.note, MAX_TEXT_CHARS);
  if (note !== undefined) out.note = note;
  return out;
}

function readHandsonShot(
  value: unknown,
  index: number,
  options: BackupReadOptions,
  issues: Issues,
): HandsonShot | undefined {
  if (!isRecord(value)) {
    issues.skip('handson.shots', index, 'not an object');
    return undefined;
  }
  const id = idStr(value.id);
  const labId = idStr(value.labId);
  const at = num(value.at);
  if (!id || !labId || at === undefined) {
    issues.skip('handson.shots', index, 'missing id, labId or at');
    return undefined;
  }
  const out: HandsonShot = {
    id,
    labId,
    at,
    ocrText: str(value.ocrText, MAX_TEXT_CHARS) ?? '',
    source: oneOf(value.source, ['pc', 'phone'] as const) ?? 'phone',
  };
  if (hasOwn(value, 'image')) {
    const ref = readBlobRef(value.image, { ...options, store: 'handson' });
    if (!ref) {
      issues.skip('handson.shots', index, 'invalid image blob reference');
      return undefined;
    }
    out.image = ref;
  }
  if (hasOwn(value, 'thumb')) {
    const ref = readBlobRef(value.thumb, { ...options, store: 'handson' });
    if (!ref) {
      issues.skip('handson.shots', index, 'invalid thumb blob reference');
      return undefined;
    }
    out.thumb = ref;
  }
  const note = str(value.note, MAX_TEXT_CHARS);
  if (note !== undefined) out.note = note;
  const stepNo = int(value.stepNo);
  if (stepNo !== undefined) out.stepNo = stepNo;
  if (hasOwn(value, 'navigator')) {
    const nav = readHandsonNavigator(value.navigator);
    if (nav) out.navigator = nav;
    else issues.warn(`handson.shots[${index}].navigator: invalid value ignored`);
  }
  return out;
}

function readHandson(
  value: Row,
  options: BackupReadOptions,
  issues: Issues,
): HandsonData {
  const out: HandsonData = { version: nonNegInt(value.version) ?? 1, labs: [], shots: [] };
  if (Array.isArray(value.labs)) {
    for (let i = 0; i < value.labs.length; i++) {
      const lab = readHandsonLab(value.labs[i], i, issues);
      if (lab) out.labs.push(lab);
    }
  } else if (value.labs !== undefined) {
    issues.warn('handson.labs: expected an array');
  }
  if (Array.isArray(value.shots)) {
    for (let i = 0; i < value.shots.length; i++) {
      const shot = readHandsonShot(value.shots[i], i, options, issues);
      if (shot) out.shots.push(shot);
    }
  } else if (value.shots !== undefined) {
    issues.warn('handson.shots: expected an array');
  }
  return out;
}

// ---------------------------------------------------------------------------
// Timeline (separate IndexedDB in the old app)
// ---------------------------------------------------------------------------

function readFix(value: unknown, index: number, issues: Issues): TimelineFix | undefined {
  if (!isRecord(value)) {
    issues.skip('timeline.fixes', index, 'not an object');
    return undefined;
  }
  const ts = num(value.ts);
  const lat = num(value.lat);
  const lng = num(value.lng);
  if (ts === undefined || lat === undefined || lng === undefined) {
    issues.skip('timeline.fixes', index, 'missing ts/lat/lng');
    return undefined;
  }
  const out: TimelineFix = { ts, lat, lng };
  const placeId = idStr(value.placeId);
  if (placeId) out.placeId = placeId;
  return out;
}

function readManual(value: unknown): ManualTimelineEntry | undefined {
  if (!isRecord(value)) return undefined;
  const title = str(value.title, MAX_TITLE_CHARS);
  const start = num(value.start);
  const end = num(value.end);
  if (title === undefined || start === undefined || end === undefined) return undefined;
  const out: ManualTimelineEntry = { title, start, end };
  const placeId = idStr(value.placeId);
  if (placeId) out.placeId = placeId;
  const text = str(value.text, MAX_TEXT_CHARS);
  if (text !== undefined) out.text = text;
  return out;
}

function readOverride(value: unknown, index: number, issues: Issues): TimelineOverride | undefined {
  if (!isRecord(value)) {
    issues.skip('timeline.overrides', index, 'not an object');
    return undefined;
  }
  const id = idStr(value.id);
  if (!id) {
    issues.skip('timeline.overrides', index, 'missing id');
    return undefined;
  }
  const out: TimelineOverride = { id };
  for (const key of ['hidden', 'shareHidden', 'cover'] as const) {
    const b = bool(value[key]);
    if (b !== undefined) out[key] = b;
  }
  const start = num(value.start);
  if (start !== undefined) out.start = start;
  const end = num(value.end);
  if (end !== undefined) out.end = end;
  if (hasOwn(value, 'attachTo')) {
    if (value.attachTo === null) out.attachTo = null;
    else {
      const attachTo = idStr(value.attachTo);
      if (attachTo) out.attachTo = attachTo;
    }
  }
  if (hasOwn(value, 'linkEvent')) {
    if (value.linkEvent === null) out.linkEvent = null;
    else {
      const linkEvent = idStr(value.linkEvent);
      if (linkEvent) out.linkEvent = linkEvent;
    }
  }
  if (hasOwn(value, 'manual')) {
    const manual = readManual(value.manual);
    if (manual) out.manual = manual;
    else issues.warn(`timeline.overrides[${index}].manual: invalid value ignored`);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Operation log and caption text
// ---------------------------------------------------------------------------

function readOpData(kind: OpKind, value: unknown): OpData {
  const d: Row = isRecord(value) ? value : {};
  switch (kind) {
    case 'captions': {
      const out: OpData = {
        lines: nonNegInt(d.lines) ?? 0,
        ar: bool(d.ar) ?? false,
        textSaved: bool(d.textSaved) ?? false,
      };
      const stability = str(d.stability, 200);
      if (stability !== undefined) (out as { stability?: string }).stability = stability;
      if (Array.isArray(d.photoIds)) {
        (out as { photoIds?: string[] }).photoIds = stringArray(d.photoIds, MAX_LIST_ITEMS, MAX_ID_CHARS);
      }
      return out;
    }
    case 'announce':
      return {
        lines: nonNegInt(d.lines) ?? 0,
        durationSec: num(d.durationSec) ?? 0,
        audioSec: num(d.audioSec) ?? 0,
        spoken: bool(d.spoken) ?? false,
        textSaved: bool(d.textSaved) ?? false,
        reason: str(d.reason, 200) ?? '',
        sensitivity: str(d.sensitivity, 200) ?? '',
      };
    case 'translate': {
      const out: OpData = {
        speed: oneOf(d.speed, ['fast', 'balanced', 'accurate'] as const) ?? 'balanced',
        earphone: bool(d.earphone) ?? false,
        heard: nonNegInt(d.heard) ?? 0,
        replies: nonNegInt(d.replies) ?? 0,
        convIds: stringArray(d.convIds, MAX_LIST_ITEMS, MAX_ID_CHARS),
      };
      const reason = str(d.reason, 200);
      if (reason !== undefined) (out as { reason?: string }).reason = reason;
      return out;
    }
    case 'voice': {
      const out: OpData = {
        heard: str(d.heard, MAX_TEXT_CHARS) ?? '',
        action: str(d.action, 200) ?? '',
        actionLabel: str(d.actionLabel, MAX_TITLE_CHARS) ?? '',
        result: oneOf(d.result, ['executed', 'asked', 'cancelled', 'failed'] as const) ?? 'executed',
        reply: str(d.reply, MAX_TEXT_CHARS) ?? '',
      };
      const memoAt = num(d.memoAt);
      if (memoAt !== undefined) (out as { memoAt?: number }).memoAt = memoAt;
      return out;
    }
    case 'reco': {
      const out: OpData = {
        day: str(d.day, 64) ?? '',
        generatedAt: num(d.generatedAt) ?? 0,
        interest: str(d.interest, MAX_TEXT_CHARS) ?? '',
        cands: nonNegInt(d.cands) ?? 0,
        titles: stringArray(d.titles, MAX_LIST_ITEMS, MAX_TITLE_CHARS),
        ai: bool(d.ai) ?? false,
        adopted: nonNegInt(d.adopted) ?? 0,
      };
      const optional = out as {
        model?: string;
        latencyMs?: number;
        error?: string;
        src?: 'captions';
        captionsAt?: number;
        keynote?: string;
      };
      const model = str(d.model, 200);
      if (model !== undefined) optional.model = model;
      const latencyMs = num(d.latencyMs);
      if (latencyMs !== undefined) optional.latencyMs = latencyMs;
      const error = str(d.error, MAX_TEXT_CHARS);
      if (error !== undefined) optional.error = error;
      if (d.src === 'captions') optional.src = 'captions';
      const captionsAt = num(d.captionsAt);
      if (captionsAt !== undefined) optional.captionsAt = captionsAt;
      const keynote = str(d.keynote, MAX_TITLE_CHARS);
      if (keynote !== undefined) optional.keynote = keynote;
      return out;
    }
    case 'report': {
      const out: OpData = {
        op: oneOf(d.op, ['memo', 'draft', 'export'] as const) ?? 'memo',
        title: str(d.title, MAX_TITLE_CHARS) ?? '',
        photoCount: nonNegInt(d.photoCount) ?? 0,
      };
      const optional = out as {
        reportId?: string;
        template?: string;
        model?: string;
        formats?: string[];
        period?: { from: string; to: string };
        chars?: number;
        body?: string;
      };
      const reportId = idStr(d.reportId);
      if (reportId) optional.reportId = reportId;
      const template = str(d.template, 200);
      if (template !== undefined) optional.template = template;
      const model = str(d.model, 200);
      if (model !== undefined) optional.model = model;
      if (Array.isArray(d.formats)) optional.formats = stringArray(d.formats, 100, 64);
      if (isRecord(d.period)) {
        const from = str(d.period.from, 64);
        const to = str(d.period.to, 64);
        if (from !== undefined && to !== undefined) optional.period = { from, to };
      }
      const chars = nonNegInt(d.chars);
      if (chars !== undefined) optional.chars = chars;
      const body = str(d.body, MAX_TEXT_CHARS);
      if (body !== undefined) optional.body = body;
      return out;
    }
  }
}

function readOp(value: unknown, index: number, issues: Issues): OpRecord | undefined {
  if (!isRecord(value)) {
    issues.skip('oplog.ops', index, 'not an object');
    return undefined;
  }
  const id = idStr(value.id);
  const kind = oneOf(value.kind, OP_KINDS);
  const at = num(value.at);
  if (!id || !kind || at === undefined) {
    issues.skip('oplog.ops', index, 'missing id/at or unknown kind');
    return undefined;
  }
  if (value.data !== undefined && !isRecord(value.data)) {
    issues.warn(`oplog.ops[${index}].data: expected an object; defaults used`);
  }
  const out: OpRecord = {
    id,
    kind,
    at,
    updatedAt: num(value.updatedAt) ?? at,
    done: bool(value.done) ?? false,
    v: int(value.v) ?? 1,
    data: readOpData(kind, value.data),
  };
  const end = num(value.end);
  if (end !== undefined) out.end = end;
  const recovered = bool(value.recovered);
  if (recovered !== undefined) out.recovered = recovered;
  const approx = bool(value.approx);
  if (approx !== undefined) out.approx = approx;
  return out;
}

function readCaptionSummary(value: unknown): CaptionSummary | undefined {
  if (!isRecord(value)) return undefined;
  const overview = str(value.overview, MAX_TEXT_CHARS);
  if (overview === undefined) return undefined;
  return {
    overview,
    points: stringArray(value.points, 1_000, MAX_TEXT_CHARS),
    notes: stringArray(value.notes, 1_000, MAX_TEXT_CHARS),
    createdAt: num(value.createdAt) ?? 0,
    model: str(value.model, 200) ?? '',
    sampled: bool(value.sampled) ?? false,
  };
}

function readCaptionText(value: unknown, index: number, issues: Issues): CaptionText | undefined {
  if (!isRecord(value)) {
    issues.skip('oplog.texts', index, 'not an object');
    return undefined;
  }
  const id = idStr(value.id);
  const at = num(value.at);
  if (!id || at === undefined || !Array.isArray(value.lines)) {
    issues.skip('oplog.texts', index, 'missing id/at or lines array');
    return undefined;
  }
  const lines: CaptionLine[] = [];
  for (let i = 0; i < Math.min(value.lines.length, MAX_LIST_ITEMS); i++) {
    const line = value.lines[i];
    if (!isRecord(line)) {
      issues.warn(`oplog.texts[${index}].lines[${i}] skipped`);
      continue;
    }
    const lineAt = num(line.at);
    const en = str(line.en, MAX_TEXT_CHARS);
    const ja = str(line.ja, MAX_TEXT_CHARS);
    if (lineAt === undefined || en === undefined || ja === undefined) {
      issues.warn(`oplog.texts[${index}].lines[${i}] skipped`);
      continue;
    }
    lines.push({ at: lineAt, en, ja });
  }
  const out: CaptionText = {
    id,
    at,
    lines,
    bytes: nonNegInt(value.bytes) ?? 0,
  };
  if (hasOwn(value, 'summary')) {
    const summary = readCaptionSummary(value.summary);
    if (summary) out.summary = summary;
    else issues.warn(`oplog.texts[${index}].summary: invalid value ignored`);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Trash (main.trash in the current app; tolerate a top-level alias)
// ---------------------------------------------------------------------------

function readTrashRow(
  value: unknown,
  index: number,
  options: BackupReadOptions,
  issues: Issues,
): TrashRow | undefined {
  const entry = readEntry(value, 'trash', index, options, issues);
  if (!entry) return undefined;
  const row = value as Row;
  const deletedAt = num(row.deletedAt);
  const purgeAt = num(row.purgeAt);
  if (deletedAt === undefined || purgeAt === undefined) {
    issues.skip('trash', index, 'missing deletedAt/purgeAt');
    return undefined;
  }
  const out: TrashRow = { ...entry, deletedAt, purgeAt };
  const deletedV = num(row.deletedV);
  if (deletedV !== undefined) out.deletedV = deletedV;
  return out;
}

// ---------------------------------------------------------------------------
// Public parse entry point
// ---------------------------------------------------------------------------

function readRows<T>(
  container: Row,
  key: string,
  area: string,
  issues: Issues,
  read: (value: unknown, index: number) => T | undefined,
  out: T[],
): void {
  const value = container[key];
  if (value === undefined) return;
  if (!Array.isArray(value)) {
    issues.warn(`${area}: expected an array; ignored`);
    return;
  }
  for (let i = 0; i < value.length; i++) {
    const row = read(value[i], i);
    if (row) out.push(row);
  }
}

function readBlobMap(
  value: unknown,
  options: BackupReadOptions,
  issues: Issues,
): Record<string, number> {
  const out: Record<string, number> = {};
  if (value === undefined) return out;
  if (!isRecord(value)) {
    issues.warn('blobs: expected an object; ignored');
    return out;
  }
  for (const [key, size] of Object.entries(value)) {
    if (!isValidBlobKey(key, options)) {
      issues.warn(`blobs: unsafe key ignored (${clip(key, 120)})`);
      continue;
    }
    const n = num(size);
    if (n === undefined || n < 0) {
      issues.warn(`blobs[${clip(key, 120)}]: invalid byte size ignored`);
      continue;
    }
    out[key] = n;
  }
  return out;
}

function readBlobStamps(
  value: unknown,
  options: BackupReadOptions,
  issues: Issues,
): Record<string, string> {
  const out: Record<string, string> = {};
  if (value === undefined) return out;
  if (!isRecord(value)) {
    issues.warn('blobStamps: expected an object; ignored');
    return out;
  }
  for (const [key, stamp] of Object.entries(value)) {
    if (!isValidBlobKey(key, options)) {
      issues.warn(`blobStamps: unsafe key ignored (${clip(key, 120)})`);
      continue;
    }
    const s = str(stamp, 200);
    if (s === undefined) {
      issues.warn(`blobStamps[${clip(key, 120)}]: invalid stamp ignored`);
      continue;
    }
    out[key] = s;
  }
  return out;
}

function readLocal(value: unknown, issues: Issues): Record<string, string> {
  const out: Record<string, string> = {};
  if (value === undefined) return out;
  if (!isRecord(value)) {
    issues.warn('local: expected an object; ignored');
    return out;
  }
  for (const key of LOCAL_KEYS) {
    const v = str(value[key], MAX_LOCAL_CHARS);
    if (v !== undefined) out[key] = v;
  }
  return out;
}

/**
 * Parse and normalise a data.json object. The input is never mutated; the
 * returned records are new objects with unknown fields omitted.
 *
 * Throws only for a top-level value that cannot be a re:Translate backup
 * (non-object, wrong schema, or a newer backup version). Malformed rows are
 * skipped and reported in `skipped` / `warnings`.
 */
export function parseBackup(
  input: unknown,
  options: BackupReadOptions = {},
): BackupReadResult {
  if (!isRecord(input)) throw new TypeError('backup data must be a JSON object');

  const issues = new Issues();

  const schema = input.schema;
  if (schema !== undefined && schema !== BACKUP_SCHEMA) {
    throw new Error(`unsupported backup schema: ${String(schema).slice(0, 80)}`);
  }
  if (schema === undefined) issues.warn('schema missing; assuming retranslate-backup');

  const rawVersion = input.version;
  const version = num(rawVersion) ?? BACKUP_VERSION;
  if (rawVersion !== undefined && num(rawVersion) === undefined) {
    issues.warn('version: invalid value; assuming 1');
  }
  if (version > BACKUP_VERSION) {
    throw new Error(`unsupported backup version: ${version}`);
  }

  const createdAt = num(input.createdAt) ?? 0;

  const main: Row = isRecord(input.main) ? input.main : {};
  if (input.main !== undefined && !isRecord(input.main)) {
    issues.warn('main: expected an object; ignored');
  }

  const reports: Report[] = [];
  const entries: Entry[] = [];
  const convSessions: ConvSession[] = [];
  const camShots: CamShot[] = [];
  readRows(main, 'reports', 'reports', issues, (v, i) => readReport(v, i, issues), reports);
  readRows(
    main,
    'entries',
    'entries',
    issues,
    (v, i) => readEntry(v, 'entries', i, options, issues),
    entries,
  );
  readRows(
    main,
    'convSessions',
    'convSessions',
    issues,
    (v, i) => readConvSession(v, i, issues),
    convSessions,
  );
  readRows(
    main,
    'camShots',
    'camShots',
    issues,
    (v, i) => readCamShot(v, i, options, issues),
    camShots,
  );

  // Hands-on: `handson` is the key the old app writes; accept `handsOn` too.
  let handson: HandsonData = { version: 1, labs: [], shots: [] };
  let handsonKey: 'handson' | 'handsOn' | undefined;
  const hasHandson = hasOwn(input, 'handson');
  const hasHandsOn = hasOwn(input, 'handsOn');
  if (isRecord(input.handson)) {
    handsonKey = 'handson';
    handson = readHandson(input.handson, options, issues);
    if (isRecord(input.handsOn)) issues.warn('both handson and handsOn are present; used handson');
  } else if (isRecord(input.handsOn)) {
    handsonKey = 'handsOn';
    handson = readHandson(input.handsOn, options, issues);
    if (hasHandson) issues.warn('handson is not an object; used handsOn');
  } else if (hasHandson || hasHandsOn) {
    handsonKey = hasHandson ? 'handson' : 'handsOn';
    issues.warn(`${handsonKey}: expected an object; ignored`);
  }

  const timeline: TimelineData = { fixes: [], overrides: [] };
  if (input.timeline !== undefined) {
    if (isRecord(input.timeline)) {
      readRows(
        input.timeline,
        'fixes',
        'timeline.fixes',
        issues,
        (v, i) => readFix(v, i, issues),
        timeline.fixes,
      );
      readRows(
        input.timeline,
        'overrides',
        'timeline.overrides',
        issues,
        (v, i) => readOverride(v, i, issues),
        timeline.overrides,
      );
    } else {
      issues.warn('timeline: expected an object; ignored');
    }
  }

  const oplog: OpLogData = { ops: [], texts: [] };
  if (input.oplog !== undefined) {
    if (isRecord(input.oplog)) {
      readRows(input.oplog, 'ops', 'oplog.ops', issues, (v, i) => readOp(v, i, issues), oplog.ops);
      readRows(
        input.oplog,
        'texts',
        'oplog.texts',
        issues,
        (v, i) => readCaptionText(v, i, issues),
        oplog.texts,
      );
    } else {
      issues.warn('oplog: expected an object; ignored');
    }
  }

  const trash: TrashRow[] = [];
  const trashSources: unknown[] = [];
  if (Array.isArray(main.trash)) trashSources.push(...main.trash);
  if (Array.isArray(input.trash)) {
    if (main.trash !== undefined) issues.warn('both main.trash and top-level trash are present; merged');
    trashSources.push(...input.trash);
  }
  const seenTrash = new Set<string>();
  for (let i = 0; i < trashSources.length; i++) {
    const row = readTrashRow(trashSources[i], i, options, issues);
    if (row && !seenTrash.has(row.id)) {
      seenTrash.add(row.id);
      trash.push(row);
    }
  }

  const result: BackupReadResult = {
    schema: BACKUP_SCHEMA,
    version,
    createdAt,
    reports,
    entries,
    convSessions,
    camShots,
    handson,
    handsOn: handson,
    timeline,
    oplog,
    trash,
    blobs: readBlobMap(input.blobs, options, issues),
    blobStamps: readBlobStamps(input.blobStamps, options, issues),
    local: readLocal(input.local, issues),
    skipped: issues.skippedRows.length,
    skippedByArea: issues.skippedByArea,
    skippedRows: issues.skippedRows,
    warnings: issues.warnings,
  };
  if (handsonKey) result.handsonKey = handsonKey;
  return result;
}

/** Alias used by callers that prefer a reader-style name. */
export const readBackup = parseBackup;

// ---------------------------------------------------------------------------
// Blob resolution
// ---------------------------------------------------------------------------

function toBytes(value: Bytes): Uint8Array {
  return value instanceof Uint8Array ? new Uint8Array(value) : Uint8Array.from(value);
}

/**
 * In-memory BlobStore for tests and local tooling. It is read-only after
 * construction and returns copies, so callers cannot mutate the fixture.
 */
export class MemoryBlobStore implements BlobStore {
  private readonly blobs = new Map<string, Uint8Array>();

  constructor(
    seed?:
      | Record<string, Bytes>
      | ReadonlyMap<string, Bytes>
      | Iterable<readonly [string, Bytes]>,
  ) {
    if (!seed) return;
    if (seed instanceof Map) {
      for (const [key, value] of seed) this.blobs.set(key, toBytes(value));
      return;
    }
    if (typeof (seed as Iterable<readonly [string, Bytes]>)[Symbol.iterator] === 'function') {
      for (const [key, value] of seed as Iterable<readonly [string, Bytes]>) {
        this.blobs.set(key, toBytes(value));
      }
      return;
    }
    for (const [key, value] of Object.entries(seed)) this.blobs.set(key, toBytes(value));
  }

  async get(key: string): Promise<Uint8Array | undefined> {
    const bytes = this.blobs.get(key);
    return bytes ? new Uint8Array(bytes) : undefined;
  }

  has(key: string): boolean {
    return this.blobs.has(key);
  }

  get size(): number {
    return this.blobs.size;
  }

  keys(): string[] {
    return [...this.blobs.keys()];
  }
}

/** Resolve a validated ref without assuming S3. Invalid refs resolve to undefined. */
export async function resolveBlob(
  store: BlobStore,
  ref: BlobRef,
  options: BlobKeyCheckOptions = {},
): Promise<Uint8Array | undefined> {
  if (!isValidBlobKey(ref?.$blob, options)) return undefined;
  return store.get(ref.$blob);
}

export type {
  BackupReadOptions,
  BackupReadResult,
  BlobKeyCheckOptions,
  BlobRef,
  BlobStore,
  BlobStoreName,
  SkippedRow,
} from './types.js';