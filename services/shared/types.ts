/**
 * Read-only TypeScript types for the existing re:Translate backup format.
 *
 * These are independent copies for re:Invent Companion Next; the reader must
 * NOT import the old application. The reference shapes live in the production
 * app at:
 *
 *   /projects/sandbox/reinvent-translator/web/src/lib/db.ts          (Report, Entry)
 *   /projects/sandbox/reinvent-translator/web/src/lib/history.ts     (ConvSession, CamShot)
 *   /projects/sandbox/reinvent-translator/web/src/lib/handson/db.ts  (Lab, Shot)
 *   /projects/sandbox/reinvent-translator/web/src/lib/timeline/types.ts (Fix, Override)
 *   /projects/sandbox/reinvent-translator/web/src/lib/oplog/types.ts (OpRecord, CaptionText)
 *   /projects/sandbox/reinvent-translator/web/src/lib/trash.ts       (TrashRow)
 *   /projects/sandbox/reinvent-translator/web/src/lib/backup.ts      (data.json layout, {$blob, type} refs)
 *
 * In data.json, Blobs are already replaced by `{ $blob, type }` references, so
 * the JSON-facing types use `BlobRef` where the old in-memory model uses Blob.
 * Unknown fields are intentionally not represented: the reader is additive-
 * compatible and drops them.
 */

/** A reference to an object in the backup's `blobs/` prefix. */
export interface BlobRef {
  $blob: string;
  type: string;
}

/** Read-only blob access. Implementations may read S3, memory, disk, etc. */
export interface BlobStore {
  get(key: string): Promise<Uint8Array | undefined>;
}

export interface GeoPoint {
  lat: number;
  lng: number;
}

/** Fingerprints of the current photo (Issue #39 in the old app). */
export interface EntryHash {
  sha256: string;
  dhash: string;
  v: 1;
}

export interface Report {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  /** Last AI-generated report (Markdown). */
  output?: string;
}

export interface Entry {
  id: string;
  reportId: string;
  at: number;
  kind: 'text' | 'photo';
  text?: string;
  photo?: BlobRef;
  caption?: string;
  /** Photo as it was before the first crop/rotation; never share by default. */
  photoOriginal?: BlobRef;
  /** Number of photo replacements (crop / restore). */
  rev?: number;
  /** Net clockwise rotation of `photo` relative to `photoOriginal`. */
  rotation?: number;
  /** EXIF DateTimeOriginal (UTC ms); never used to change `at`. */
  takenAt?: number;
  /** EXIF GPS. Private: never in shares, AI Markdown or MCP output. */
  takenPos?: GeoPoint;
  hash?: EntryHash;
}

export interface ConvItem {
  at: number;
  lang: string;
  original: string;
  translated: string;
}

export interface ConvSession {
  id: string;
  startedAt: number;
  endedAt: number;
  title?: string;
  titleSource?: 'ai' | 'user';
  partner?: string;
  langs: string[];
  items: ConvItem[];
}

export interface CamTextBox {
  id: number;
  text: string;
  translated: string;
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface CamShot {
  id: string;
  at: number;
  /** JPEG full-size frame. May be absent in a malformed/partial row. */
  image?: BlobRef;
  /** JPEG thumbnail. */
  thumb?: BlobRef;
  width: number;
  height: number;
  boxes: CamTextBox[];
  explain?: { question: string; text: string };
  venue?: string;
}

export interface HandsonNavigatorSource {
  n: number;
  url: string;
  title: string;
}

export interface HandsonNavigator {
  kind: 'next' | 'error';
  question: string;
  answer: string;
  sources: HandsonNavigatorSource[];
  grounded: boolean;
  at: number;
}

export interface HandsonLab {
  id: string;
  title: string;
  startedAt: number;
  endedAt?: number;
  sessionItemId?: string;
  note?: string;
  updatedAt: number;
}

export interface HandsonShot {
  id: string;
  labId: string;
  at: number;
  image?: BlobRef;
  thumb?: BlobRef;
  ocrText: string;
  note?: string;
  source: 'pc' | 'phone';
  stepNo?: number;
  navigator?: HandsonNavigator;
}

export interface HandsonData {
  version: number;
  labs: HandsonLab[];
  shots: HandsonShot[];
}

export interface TimelineFix {
  ts: number;
  lat: number;
  lng: number;
  placeId?: string;
}

export interface ManualTimelineEntry {
  title: string;
  placeId?: string;
  text?: string;
  start: number;
  end: number;
}

/** The user's own timeline edits, including hidden / shareHidden flags. */
export interface TimelineOverride {
  id: string;
  hidden?: boolean;
  shareHidden?: boolean;
  cover?: boolean;
  start?: number;
  end?: number;
  attachTo?: string | null;
  linkEvent?: string | null;
  manual?: ManualTimelineEntry;
}

export interface TimelineData {
  fixes: TimelineFix[];
  overrides: TimelineOverride[];
}

export type OpKind = 'captions' | 'translate' | 'voice' | 'reco' | 'report' | 'announce';

export interface CaptionsOpData {
  lines: number;
  ar: boolean;
  textSaved: boolean;
  stability?: string;
  photoIds?: string[];
}

export interface AnnounceOpData {
  lines: number;
  durationSec: number;
  audioSec: number;
  spoken: boolean;
  textSaved: boolean;
  reason: string;
  sensitivity: string;
}

export interface TranslateOpData {
  speed: 'fast' | 'balanced' | 'accurate';
  earphone: boolean;
  heard: number;
  replies: number;
  convIds: string[];
  reason?: string;
}

export type VoiceResult = 'executed' | 'asked' | 'cancelled' | 'failed';

export interface VoiceOpData {
  heard: string;
  action: string;
  actionLabel: string;
  result: VoiceResult;
  reply: string;
  memoAt?: number;
}

export interface RecoOpData {
  day: string;
  generatedAt: number;
  interest: string;
  cands: number;
  titles: string[];
  ai: boolean;
  adopted: number;
  model?: string;
  latencyMs?: number;
  error?: string;
  src?: 'captions';
  captionsAt?: number;
  keynote?: string;
}

export interface ReportOpData {
  op: 'memo' | 'draft' | 'export';
  reportId?: string;
  title: string;
  template?: string;
  model?: string;
  formats?: string[];
  photoCount: number;
  period?: { from: string; to: string };
  chars?: number;
  body?: string;
}

export type OpData =
  | CaptionsOpData
  | AnnounceOpData
  | TranslateOpData
  | VoiceOpData
  | RecoOpData
  | ReportOpData;

export interface OpRecord {
  id: string;
  kind: OpKind;
  at: number;
  end?: number;
  updatedAt: number;
  done: boolean;
  recovered?: boolean;
  approx?: boolean;
  v: number;
  data: OpData;
}

export interface CaptionLine {
  at: number;
  en: string;
  ja: string;
}

export interface CaptionSummary {
  overview: string;
  points: string[];
  notes: string[];
  createdAt: number;
  model: string;
  sampled: boolean;
}

export interface CaptionText {
  id: string;
  at: number;
  lines: CaptionLine[];
  bytes: number;
  summary?: CaptionSummary;
}

export interface OpLogData {
  ops: OpRecord[];
  texts: CaptionText[];
}

/** A trashed entry: the whole entry plus its purge metadata. */
export interface TrashRow extends Entry {
  deletedAt: number;
  purgeAt: number;
  deletedV?: number;
}

export interface SkippedRow {
  area: string;
  index: number;
  reason: string;
}

/** Options for reading a backup. */
export interface BackupReadOptions {
  /**
   * Exact blob prefix the backup was written under. Accepts either the
   * backup prefix `backup/<identityId>/` or the blob root
   * `backup/<identityId>/blobs/`.
   * When omitted, any `backup/<identity>/blobs/...` shape is accepted.
   */
  blobPrefix?: string;
  /** Identity ID used to build `backup/<identityId>/` when `blobPrefix` is omitted. */
  identityId?: string;
}

export type BlobStoreName = 'entries' | 'camShots' | 'handson' | 'trash';

export interface BlobKeyCheckOptions extends BackupReadOptions {
  /** Restrict the key to one backup store directory under `blobs/`. */
  store?: BlobStoreName;
}

/** Normalised, read-only view of a re:Translate data.json object. */
export interface BackupReadResult {
  schema: string;
  version: number;
  createdAt: number;
  reports: Report[];
  entries: Entry[];
  convSessions: ConvSession[];
  camShots: CamShot[];
  /** Empty when the backup predates hands-on (Issue #16). */
  handson: HandsonData;
  /** Alias of `handson` for callers that use the camelCase spelling. */
  handsOn: HandsonData;
  /** Which input key supplied `handson` (the old app writes `handson`). */
  handsonKey?: 'handson' | 'handsOn';
  timeline: TimelineData;
  oplog: OpLogData;
  trash: TrashRow[];
  /** Blob metadata from data.json: key -> byte length. */
  blobs: Record<string, number>;
  /** Blob metadata from data.json: key -> `<bytes>:<rev>`. */
  blobStamps: Record<string, string>;
  /** Only the small settings keys the old app backs up. Unknown keys are dropped. */
  local: Record<string, string>;
  /** Total number of malformed rows skipped. */
  skipped: number;
  skippedByArea: Record<string, number>;
  skippedRows: SkippedRow[];
  warnings: string[];
}