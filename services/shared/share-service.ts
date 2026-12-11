/**
 * T-032: owner share and AI access service contract plus a local mock.
 *
 * `ShareService` is the stable boundary the owner UI uses. The production
 * implementation will call a backend that creates the snapshot, stores the
 * share row, and resolves tokens. `LocalShareService` is the T-032 mock:
 * in-memory state mirrored to localStorage, synthetic seed records only, no
 * network, no AWS, and no real token issuance.
 *
 * Privacy invariants (enforced by construction):
 *   - hidden / shareHidden / trashed owner rows are dropped before the
 *     snapshot source is built;
 *   - only an explicit, safe projection of each row is passed to
 *     `buildSnapshotDoc`; unknown fields, coordinates, `photoOriginal`, and
 *     blob refs never reach the document, Markdown, or preview;
 *   - the preview and publish paths call the same `buildProjection()` helper,
 *     which in turn uses `buildSnapshotDoc` / `renderMarkdown` /
 *     `renderLlmsIndex`;
 *   - AI tokens are stored only as SHA-256 hashes. The raw `rts_` value is
 *     returned once by `mintAiToken` and is never persisted.
 */

import {
  DEFAULT_SHARE_DOC_CATEGORIES,
  ShareDocError,
  buildSnapshotDoc,
  renderLlmsIndex,
  renderMarkdown,
  shareDocumentUrl,
  shareLlmsUrl,
} from './share-doc.ts';
import {
  generateShareToken,
  hashShareToken,
  isShareTokenShape,
  shareTokenState,
  type ShareTokenLifecycleState,
} from './share-token.ts';
import { sanitizeShareText } from './share-doc.ts';
import type {
  SnapshotCaptionRun,
  SnapshotConversation,
  SnapshotDoc,
  SnapshotDocCounts,
  SnapshotDocSource,
} from './share-doc.ts';
import type {
  ShareCategories,
  ShareCategory,
  ShareItem,
  ShareItemKind,
  ShareItemStatus,
  SharePeriod,
  ShareSessionSummary,
  ShareSummary,
} from './types.js';

export { DEFAULT_SHARE_DOC_CATEGORIES } from './share-doc.ts';
export type { ShareCategories, ShareCategory } from './types.js';

export const SHARE_SERVICE_STORAGE_KEY = 'reinvent-next.share.v1';
export const SHARE_SERVICE_DEFAULT_BASE_URL = 'https://share.example.invalid';
/** Expired shares become purge-pending after this grace period. */
export const SHARE_PURGE_GRACE_MS = 7 * 24 * 60 * 60 * 1000;
export const SHARE_PASSCODE_MIN_RECOMMENDED = 8;

const ALL_SOURCE_CATEGORIES: ShareCategories = {
  sessions: true,
  photos: true,
  memos: true,
  summaries: true,
  places: true,
  history: true,
  captionText: true,
};

const PHOTO_DATA_URL =
  /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
const MAX_PREVIEW_PHOTO_CHARS = 2 * 1024 * 1024;
const PBKDF2_ITERATIONS = 120_000;
const textEncoder = new TextEncoder();

export type ShareServiceErrorCode =
  | 'invalid-options'
  | 'share-not-found'
  | 'share-not-active'
  | 'token-not-found';

export class ShareServiceError extends Error {
  readonly code: ShareServiceErrorCode;

  constructor(code: ShareServiceErrorCode, message: string) {
    super(message);
    this.name = 'ShareServiceError';
    this.code = code;
  }
}

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Simple in-memory storage used when localStorage is unavailable or in tests. */
export class MemoryShareStorage implements KeyValueStorage {
  private readonly values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.has(key) ? (this.values.get(key) as string) : null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, String(value));
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }
}

export interface ShareServiceStatus {
  /** Always `local-mock` in T-032; production will report its backend. */
  readonly backend: 'local-mock';
  readonly storage: 'localStorage' | 'memory';
  readonly persistent: boolean;
  readonly baseUrl: string;
}

export interface SharePreviewOptions {
  title: string;
  description?: string;
  categories?: Partial<Record<ShareCategory, boolean>>;
  /** Required when history or captionText is requested. */
  confirmExtra?: boolean;
  /** Injectable for deterministic tests; defaults to the service clock. */
  publishedAt?: string;
}

export interface SharePublishOptions extends SharePreviewOptions {
  /** Plain text only on the way in; only a PBKDF2 hash is persisted. */
  passcode?: string;
  /** Epoch milliseconds, or null/undefined for no expiry. */
  expiresAt?: number | null;
  /** When false, no Markdown/llms index is persisted or returned. Default true. */
  markdown?: boolean;
  /** Alias of `markdown` for early T-032 callers. */
  aiMarkdown?: boolean;
}

export interface SharePreview {
  doc: SnapshotDoc;
  /** Safe photo item id -> validated image data URL. Never photoOriginal. */
  photos: Record<string, string>;
  markdown: string;
  llmsIndex: string;
  url: string;
  indexUrl: string;
  markdownUrl: string;
}

export interface SharePublishResult {
  id: string;
  url: string;
  /** llms.txt index URL, present when AI Markdown output is enabled. */
  indexUrl?: string;
  /** Full Markdown URL, present when AI Markdown output is enabled. */
  markdownUrl?: string;
}

export type ShareState = 'active' | 'expired' | 'purge-pending' | 'revoked';

export interface ShareRecord {
  id: string;
  title: string;
  description: string;
  createdAt: number;
  expiresAt: number | null;
  revokedAt: number | null;
  state: ShareState;
  categories: ShareCategories;
  counts: SnapshotDocCounts;
  passcodeProtected: boolean;
  aiMarkdown: boolean;
  url: string;
  indexUrl?: string;
  markdownUrl?: string;
  /** Safe projection from the same builder used by the preview/publish path. */
  doc: SnapshotDoc;
  /** Safe thumbnail data URLs keyed by photo item id. Never photoOriginal. */
  photos: Record<string, string>;
  markdown: string;
  llmsIndex: string;
}

export interface ShareServiceChange {
  type: 'publish' | 'revoke' | 'purge' | 'purge-expired';
  /** Current share records after the change. */
  shares: ShareRecord[];
}

export type ShareServiceObserver = (change: ShareServiceChange) => void | Promise<void>;

export type ShareTokenViewState = ShareTokenLifecycleState | 'blocked';

export interface ShareTokenView {
  id: string;
  shareId: string;
  label: string;
  /** SHA-256 only. The raw token is never stored or listed. */
  tokenHash: string;
  createdAt: number;
  expiresAt: number | null;
  revokedAt: number | null;
  lastUsedAt: number | null;
  state: ShareTokenViewState;
}

export interface MintAiTokenResult {
  /** Raw `rts_` token. This is the only time it is available. */
  token: string;
  record: ShareTokenView;
}

export type AiTokenVerification =
  | { ok: true; share: ShareRecord; token: ShareTokenView }
  | {
      ok: false;
      reason:
        | 'missing'
        | 'malformed'
        | 'invalid'
        | 'expired'
        | 'revoked'
        | 'share-missing'
        | 'share-revoked'
        | 'share-expired';
      message: string;
    };

export interface ShareService {
  readonly status: ShareServiceStatus;
  preview(options: SharePreviewOptions): Promise<SharePreview>;
  publish(options: SharePublishOptions): Promise<SharePublishResult>;
  listShares(): Promise<ShareRecord[]>;
  getShare(id: string): Promise<ShareRecord | undefined>;
  revoke(id: string): Promise<ShareRecord | undefined>;
  purge(id: string): Promise<boolean>;
  /** Alias of purge for callers that use delete terminology. */
  delete(id: string): Promise<boolean>;
  purgeExpired(): Promise<number>;
  mintAiToken(shareId: string, label: string, expiresAt?: number | null): Promise<MintAiTokenResult>;
  listTokens(shareId: string): Promise<ShareTokenView[]>;
  revokeToken(id: string): Promise<ShareTokenView | undefined>;
  /** Backend-parity helper used to prove that revoking a share blocks tokens. */
  verifyAiToken(token: string): Promise<AiTokenVerification>;
}

/** Owner-side row shape. Extra private fields are deliberately allowed here. */
export interface OwnerShareItem extends ShareItem {
  hidden?: boolean;
  shareHidden?: boolean;
  trash?: boolean;
  deletedAt?: number;
  purgeAt?: number;
  /** Private: must never be projected. */
  photoOriginal?: unknown;
  /** Private: must never be projected. */
  takenPos?: { lat: number; lng: number };
}

export interface OwnerShareSeed {
  title?: string;
  description?: string;
  publishedAt?: string;
  period?: SharePeriod | null;
  timezone?: string;
  items: readonly OwnerShareItem[];
  summaries?: readonly ShareSummary[];
  conversations?: readonly SnapshotConversation[];
  captionText?: readonly SnapshotCaptionRun[];
}

export interface LocalShareServiceOptions {
  storage?: KeyValueStorage | null;
  now?: () => number;
  baseUrl?: string;
  seed?: OwnerShareSeed;
  /**
   * Optional local bridge. The browser binding uses it to mirror published
   * snapshots into the read-only share store and the local dev relay; the
   * shared mock remains network-free by default.
   */
  onChange?: ShareServiceObserver;
}

interface StoredShare {
  id: string;
  title: string;
  description: string;
  createdAt: number;
  expiresAt: number | null;
  revokedAt: number | null;
  categories: ShareCategories;
  counts: SnapshotDocCounts;
  passcodeHash: string | null;
  aiMarkdown: boolean;
  url: string;
  indexUrl?: string;
  markdownUrl?: string;
  doc: SnapshotDoc;
  photos: Record<string, string>;
  markdown: string;
  llmsIndex: string;
}

interface StoredToken {
  id: string;
  shareId: string;
  label: string;
  tokenHash: string;
  createdAt: number;
  expiresAt: number | null;
  revokedAt: number | null;
  lastUsedAt: number | null;
}

interface ProjectionContext {
  indexId: string;
  publishedAt: string;
  aiMarkdown: boolean;
}

interface Projection {
  doc: SnapshotDoc;
  photos: Record<string, string>;
  markdown: string;
  llmsIndex: string;
  url: string;
  indexUrl: string;
  markdownUrl: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function finiteNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : fallback;
}

function stringValue(value: unknown, max: number): string {
  return sanitizeShareText(value, max);
}

function stringArray(value: unknown, max: number): string[] {
  return Array.isArray(value)
    ? value.slice(0, max).map((entry) => stringValue(entry, 200)).filter(Boolean)
    : [];
}

function safePhoto(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > MAX_PREVIEW_PHOTO_CHARS) return undefined;
  return PHOTO_DATA_URL.test(value) ? value : undefined;
}

function safePhotoMap(value: unknown): Record<string, string> {
  if (!isRecord(value)) return {};
  const photos: Record<string, string> = {};
  for (const [id, photo] of Object.entries(value).slice(0, 5000)) {
    const safe = safePhoto(photo);
    if (safe) photos[id.slice(0, 160)] = safe;
  }
  return photos;
}

function isTrashed(item: OwnerShareItem): boolean {
  return item.trash === true || item.deletedAt !== undefined || item.purgeAt !== undefined;
}

/**
 * The only owner rows that may enter a share. Hidden, share-hidden, and
 * trashed rows are removed here, before any category logic runs.
 */
export function isShareableOwnerItem(item: OwnerShareItem): boolean {
  return item.hidden !== true && item.shareHidden !== true && !isTrashed(item);
}

function projectSession(session: ShareSessionSummary | undefined): ShareSessionSummary | undefined {
  if (!session) return undefined;
  return {
    eventId: stringValue(session.eventId, 160),
    title: stringValue(session.title, 300),
    titleJa: stringValue(session.titleJa, 300) || undefined,
    code: stringValue(session.code, 40) || undefined,
    typeLabel: stringValue(session.typeLabel, 60),
    level: finiteNumber(session.level),
    levelLabel: stringValue(session.levelLabel, 40) || undefined,
    trackId: stringValue(session.trackId, 80),
    trackJa: stringValue(session.trackJa, 80),
    venueId: stringValue(session.venueId, 80) || undefined,
    room: stringValue(session.room, 120),
  };
}

/**
 * Explicit field projection. Do not spread the source row: unknown fields,
 * `photoOriginal`, `takenPos`, and private flags must not cross this boundary.
 */
function projectItem(item: OwnerShareItem): ShareItem {
  const projected: ShareItem = {
    id: stringValue(item.id, 160),
    kind: item.kind as ShareItemKind,
    start: finiteNumber(item.start),
    end: finiteNumber(item.end),
    status: (item.status as ShareItemStatus) ?? 'confirmed',
    title: stringValue(item.title, 300),
    evidence: stringArray(item.evidence, 10),
  };
  const placeId = stringValue(item.placeId, 120);
  const placeName = stringValue(item.placeName, 120);
  const text = stringValue(item.text, 4000);
  const sessionId = stringValue(item.sessionId, 160);
  const session = projectSession(item.session);
  const photo = safePhoto(item.photo);
  if (placeId) projected.placeId = placeId;
  if (placeName) projected.placeName = placeName;
  if (text) projected.text = text;
  if (sessionId) projected.sessionId = sessionId;
  if (session) projected.session = session;
  if (item.cover === true) projected.cover = true;
  if (photo) projected.photo = photo;
  return projected;
}

export function projectOwnerItems(items: readonly OwnerShareItem[]): ShareItem[] {
  return items.filter(isShareableOwnerItem).slice(0, 5000).map(projectItem);
}

function previewPhotos(items: readonly ShareItem[], doc: SnapshotDoc): Record<string, string> {
  const wanted = new Set<string>();
  for (const day of doc.days) for (const photo of day.photos) wanted.add(photo.id);
  const photos: Record<string, string> = {};
  for (const item of items) {
    if (item.kind !== 'photo' || !wanted.has(item.id)) continue;
    const photo = safePhoto(item.photo);
    if (photo) photos[item.id] = photo;
  }
  return photos;
}

function randomUuid(): string {
  const cryptoApi = globalThis.crypto;
  if (typeof cryptoApi?.randomUUID === 'function') return cryptoApi.randomUUID();
  const bytes = cryptoApi.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function detectLocalStorage(): KeyValueStorage | null {
  try {
    const candidate = (globalThis as { localStorage?: KeyValueStorage }).localStorage;
    if (!candidate) return null;
    const probe = `${SHARE_SERVICE_STORAGE_KEY}.probe`;
    candidate.setItem(probe, '1');
    candidate.removeItem(probe);
    return candidate;
  } catch {
    return null;
  }
}

function base64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function derivePasscode(passcode: string, salt: Uint8Array, iterations: number) {
  const key = await globalThis.crypto.subtle.importKey(
    'raw',
    textEncoder.encode(passcode),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await globalThis.crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations, hash: 'SHA-256' },
    key,
    256,
  );
  return new Uint8Array(bits);
}

/** PBKDF2-SHA-256 hash for the optional share passcode (mock parity). */
export async function hashSharePasscode(
  passcode: string,
  salt?: Uint8Array,
  iterations: number = PBKDF2_ITERATIONS,
): Promise<string> {
  const actualSalt = salt ?? globalThis.crypto.getRandomValues(new Uint8Array(16));
  const derived = await derivePasscode(passcode, actualSalt, iterations);
  return `pbkdf2-sha256$${iterations}$${base64Url(actualSalt)}$${base64Url(derived)}`;
}

export async function verifySharePasscode(passcode: string, stored: string): Promise<boolean> {
  const [scheme, iterationsText, saltText, hashText] = stored.split('$');
  if (scheme !== 'pbkdf2-sha256' || !iterationsText || !saltText || !hashText) return false;
  const iterations = Number(iterationsText);
  if (!Number.isSafeInteger(iterations) || iterations < 1) return false;
  const decode = (value: string): Uint8Array | null => {
    try {
      const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
      const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
      return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
    } catch {
      return null;
    }
  };
  const salt = decode(saltText);
  const expected = decode(hashText);
  if (!salt || !expected) return false;
  const actual = await derivePasscode(passcode, salt, iterations);
  if (actual.length !== expected.length) return false;
  let diff = 0;
  for (let index = 0; index < actual.length; index++) diff |= actual[index] ^ expected[index];
  return diff === 0;
}

function shareState(share: Pick<StoredShare, 'expiresAt' | 'revokedAt'>, now: number): ShareState {
  if (share.revokedAt !== null) return 'revoked';
  if (share.expiresAt !== null) {
    if (!Number.isFinite(share.expiresAt)) return 'purge-pending';
    if (now >= share.expiresAt) {
      return now >= share.expiresAt + SHARE_PURGE_GRACE_MS ? 'purge-pending' : 'expired';
    }
  }
  return 'active';
}

function publicShare(share: StoredShare, now: number): ShareRecord {
  return {
    id: share.id,
    title: share.title,
    description: share.description,
    createdAt: share.createdAt,
    expiresAt: share.expiresAt,
    revokedAt: share.revokedAt,
    state: shareState(share, now),
    categories: { ...share.categories },
    counts: { ...share.counts },
    passcodeProtected: share.passcodeHash !== null,
    aiMarkdown: share.aiMarkdown,
    url: share.url,
    indexUrl: share.indexUrl,
    markdownUrl: share.markdownUrl,
    doc: share.doc,
    photos: safePhotoMap(share.photos),
    markdown: share.markdown,
    llmsIndex: share.llmsIndex,
  };
}

function tokenView(token: StoredToken, share: StoredShare | undefined, now: number): ShareTokenView {
  const lifecycle = shareTokenState(token, now);
  const shareIsUsable = share ? shareState(share, now) === 'active' : false;
  const state: ShareTokenViewState =
    lifecycle === 'active' && !shareIsUsable ? 'blocked' : lifecycle;
  return {
    id: token.id,
    shareId: token.shareId,
    label: token.label,
    tokenHash: token.tokenHash,
    createdAt: token.createdAt,
    expiresAt: token.expiresAt,
    revokedAt: token.revokedAt,
    lastUsedAt: token.lastUsedAt,
    state,
  };
}

function isStoredShare(value: unknown): value is StoredShare {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === 'string' &&
    typeof value.title === 'string' &&
    typeof value.createdAt === 'number' &&
    isRecord(value.doc) &&
    Array.isArray(value.doc.days) &&
    typeof value.url === 'string'
  );
}

function isStoredToken(value: unknown): value is StoredToken {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === 'string' &&
    typeof value.shareId === 'string' &&
    typeof value.tokenHash === 'string' &&
    /^[0-9a-f]{64}$/.test(value.tokenHash) &&
    typeof value.createdAt === 'number'
  );
}

/**
 * Synthetic owner records used only by the local mock. The private fields
 * intentionally include coordinates, photoOriginal, hidden/shareHidden, and
 * trash so tests can prove they never reach a preview or the DOM.
 */
export function createSyntheticShareSeed(): OwnerShareSeed {
  const photo =
    'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAEf/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABBQJ//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAwEBPwF//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAgEBPwF//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQAGPwJ//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPyF//9oADAMBAAIAAwAAABB//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAwEBPxB//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAgEBPxB//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxB//9k=';
  const items: OwnerShareItem[] = [
    {
      id: 'session:keynote',
      kind: 'session',
      start: Date.parse('2026-12-01T17:00:00.000Z'),
      end: Date.parse('2026-12-01T18:00:00.000Z'),
      status: 'confirmed',
      title: 'Opening Keynote (synthetic)',
      placeName: 'Example Hall',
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
      },
    },
    {
      id: 'memo:day1',
      kind: 'memo',
      start: Date.parse('2026-12-01T18:15:00.000Z'),
      end: Date.parse('2026-12-01T18:15:00.000Z'),
      status: 'confirmed',
      title: '1日目の共有メモ (synthetic)',
      text: 'これは合成データの共有メモです。キーノートで発表されたサーバーレスとエージェントの要点を、後で AI に読ませるための全文テキストです。',
      evidence: [],
    },
    {
      id: 'photo:1',
      kind: 'photo',
      start: Date.parse('2026-12-01T19:00:00.000Z'),
      end: Date.parse('2026-12-01T19:00:00.000Z'),
      status: 'confirmed',
      title: '会場の写真 (synthetic)',
      text: 'Example ブースの合成サムネイル',
      evidence: [],
      photo,
      photoOriginal: 'PHOTO_ORIGINAL_PRIVATE_MARKER',
      takenPos: { lat: 36.114678, lng: -115.172891 },
    },
    {
      id: 'stay:1',
      kind: 'stay',
      start: Date.parse('2026-12-01T20:00:00.000Z'),
      end: Date.parse('2026-12-01T20:30:00.000Z'),
      status: 'inferred',
      title: 'Example Expo Hall',
      placeName: 'Example Expo Hall',
      evidence: ['stay'],
      takenPos: { lat: 36.114678, lng: -115.172891 },
    },
    {
      id: 'memo:account',
      kind: 'memo',
      start: Date.parse('2026-12-01T18:20:00.000Z'),
      end: Date.parse('2026-12-01T18:20:00.000Z'),
      status: 'confirmed',
      title: 'アカウント ID の合成テスト',
      text: 'アカウント ID 111122223333 を含む合成メモです。',
      evidence: [],
    },
    {
      id: 'memo:hidden',
      kind: 'memo',
      start: Date.parse('2026-12-01T21:00:00.000Z'),
      end: Date.parse('2026-12-01T21:00:00.000Z'),
      status: 'confirmed',
      title: 'HIDDEN_MEMO_MARKER',
      text: 'HIDDEN_MEMO_MARKER',
      evidence: [],
      hidden: true,
    },
    {
      id: 'photo:share-hidden',
      kind: 'photo',
      start: Date.parse('2026-12-01T21:05:00.000Z'),
      end: Date.parse('2026-12-01T21:05:00.000Z'),
      status: 'confirmed',
      title: 'SHARE_HIDDEN_PHOTO_MARKER',
      text: 'SHARE_HIDDEN_PHOTO_MARKER',
      evidence: [],
      photo,
      shareHidden: true,
    },
    {
      id: 'memo:trash',
      kind: 'memo',
      start: Date.parse('2026-12-01T21:10:00.000Z'),
      end: Date.parse('2026-12-01T21:10:00.000Z'),
      status: 'confirmed',
      title: 'TRASH_MEMO_MARKER',
      text: 'TRASH_MEMO_MARKER',
      evidence: [],
      deletedAt: Date.parse('2026-12-02T00:00:00.000Z'),
      purgeAt: Date.parse('2027-01-01T00:00:00.000Z'),
    },
  ];
  return {
    title: 're:Invent 2026 共有 (synthetic)',
    description: '合成データだけで作る共有プレビューです。',
    publishedAt: '2026-12-03T08:00:00.000Z',
    period: null,
    timezone: 'America/Los_Angeles',
    items,
    summaries: [
      {
        id: 'summary:keynote',
        at: Date.parse('2026-12-01T18:30:00.000Z'),
        sessionId: 'session:keynote',
        overview: '基調講演の合成要約です。',
        points: ['エージェントとサーバーレスの合成ポイントです。'],
        notes: [],
      },
    ],
    conversations: [
      {
        id: 'conversation:1',
        startedAt: Date.parse('2026-12-01T22:00:00.000Z'),
        endedAt: Date.parse('2026-12-01T22:05:00.000Z'),
        title: '会話の合成データ',
        lines: [
          {
            at: Date.parse('2026-12-01T22:00:00.000Z'),
            lang: 'en',
            original: 'HISTORY_CONVERSATION_MARKER',
            translated: '会話履歴の合成テキストです。',
          },
        ],
      },
    ],
    captionText: [
      {
        id: 'caption:1',
        at: Date.parse('2026-12-01T17:30:00.000Z'),
        sessionId: 'session:keynote',
        lines: [
          {
            at: Date.parse('2026-12-01T17:30:00.000Z'),
            en: 'CAPTION_FULL_TEXT_MARKER',
            ja: '字幕全文の合成テキストです。',
          },
        ],
      },
    ],
  };
}

export class LocalShareService implements ShareService {
  readonly status: ShareServiceStatus;
  private readonly storage: KeyValueStorage;
  private readonly now: () => number;
  private readonly baseUrl: string;
  private readonly seed: OwnerShareSeed;
  private readonly onChange?: ShareServiceObserver;
  private shares: StoredShare[] = [];
  private tokens: StoredToken[] = [];

  constructor(options: LocalShareServiceOptions = {}) {
    const detected = options.storage === undefined ? detectLocalStorage() : options.storage;
    this.storage = detected ?? new MemoryShareStorage();
    const storageKind = detected ? 'localStorage' : 'memory';
    this.status = {
      backend: 'local-mock',
      storage: storageKind,
      persistent: detected !== null,
      baseUrl: options.baseUrl ?? SHARE_SERVICE_DEFAULT_BASE_URL,
    };
    this.now = options.now ?? (() => Date.now());
    this.baseUrl = options.baseUrl ?? SHARE_SERVICE_DEFAULT_BASE_URL;
    this.seed = options.seed ?? createSyntheticShareSeed();
    this.onChange = options.onChange;
    this.load();
  }

  private async emit(type: ShareServiceChange['type']): Promise<void> {
    if (!this.onChange) return;
    try {
      await this.onChange({
        type,
        shares: this.shares.map((share) => publicShare(share, this.now())),
      });
    } catch {
      // A local bridge failure must never break the owner's share operation.
    }
  }

  private load(): void {
    let raw: string | null = null;
    try {
      raw = this.storage.getItem(SHARE_SERVICE_STORAGE_KEY);
    } catch {
      return;
    }
    if (!raw) return;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!isRecord(parsed) || parsed.version !== 1) return;
      this.shares = Array.isArray(parsed.shares)
        ? parsed.shares
            .filter(isStoredShare)
            .map((share) => ({ ...share, photos: safePhotoMap(share.photos) }))
        : [];
      // Never trust a raw `token` field even if a future/corrupt value has one.
      this.tokens = Array.isArray(parsed.tokens)
        ? parsed.tokens.filter(isStoredToken).map((token) => ({
            id: token.id,
            shareId: token.shareId,
            label: typeof token.label === 'string' ? token.label : 'AI token',
            tokenHash: token.tokenHash,
            createdAt: token.createdAt,
            expiresAt: typeof token.expiresAt === 'number' ? token.expiresAt : null,
            revokedAt: typeof token.revokedAt === 'number' ? token.revokedAt : null,
            lastUsedAt: typeof token.lastUsedAt === 'number' ? token.lastUsedAt : null,
          }))
        : [];
    } catch {
      this.shares = [];
      this.tokens = [];
    }
  }

  private save(): void {
    try {
      this.storage.setItem(
        SHARE_SERVICE_STORAGE_KEY,
        JSON.stringify({ version: 1, shares: this.shares, tokens: this.tokens }),
      );
    } catch {
      // Storage can be full or blocked. The in-memory state remains usable.
    }
  }

  private buildProjection(options: SharePreviewOptions, context: ProjectionContext): Projection {
    const safeItems = projectOwnerItems(this.seed.items);
    const source: SnapshotDocSource = {
      title: options.title ?? this.seed.title,
      description: options.description ?? this.seed.description,
      publishedAt: context.publishedAt,
      period: this.seed.period,
      timezone: this.seed.timezone,
      // The synthetic seed contains every category. Requested categories and
      // the builder's own defaults decide what is actually published.
      categories: ALL_SOURCE_CATEGORIES,
      items: safeItems,
      summaries: this.seed.summaries,
      conversations: this.seed.conversations,
      captionText: this.seed.captionText,
    };
    const doc = buildSnapshotDoc(source, {
      categories: options.categories,
      confirmExtra: options.confirmExtra,
    });
    const urlOptions = { baseUrl: this.baseUrl, indexId: context.indexId };
    const url = `${this.baseUrl.replace(/\/+$/, '')}/share/${encodeURIComponent(context.indexId)}`;
    return {
      doc,
      photos: previewPhotos(safeItems, doc),
      markdown: context.aiMarkdown ? renderMarkdown(doc, urlOptions) : '',
      llmsIndex: context.aiMarkdown ? renderLlmsIndex(doc, urlOptions) : '',
      url,
      indexUrl: shareLlmsUrl(urlOptions),
      markdownUrl: shareDocumentUrl(urlOptions),
    };
  }

  async preview(options: SharePreviewOptions): Promise<SharePreview> {
    if (!isRecord(options) || typeof options.title !== 'string') {
      throw new ShareServiceError('invalid-options', 'title is required');
    }
    const publishedAt = options.publishedAt ?? new Date(this.now()).toISOString();
    return this.buildProjection(options, { indexId: 'preview', publishedAt, aiMarkdown: true });
  }

  async publish(options: SharePublishOptions): Promise<SharePublishResult> {
    if (!isRecord(options) || typeof options.title !== 'string') {
      throw new ShareServiceError('invalid-options', 'title is required');
    }
    if (
      options.expiresAt !== undefined &&
      options.expiresAt !== null &&
      !Number.isFinite(options.expiresAt)
    ) {
      throw new ShareServiceError('invalid-options', 'expiresAt must be epoch milliseconds');
    }
    const id = randomUuid();
    const passcodeProtected = typeof options.passcode === 'string' && options.passcode.length > 0;
    // A passcode-protected viewer must not be bypassed by an unauthenticated
    // Markdown/llms.txt URL, so passcode shares never offer AI documents.
    const aiMarkdown =
      !passcodeProtected && (options.markdown ?? options.aiMarkdown) !== false;
    const publishedAt = options.publishedAt ?? new Date(this.now()).toISOString();
    const projection = this.buildProjection(options, { indexId: id, publishedAt, aiMarkdown });
    const passcode = passcodeProtected
      ? await hashSharePasscode(options.passcode as string)
      : null;
    const stored: StoredShare = {
      id,
      title: projection.doc.title,
      description: projection.doc.description,
      createdAt: this.now(),
      expiresAt: options.expiresAt ?? null,
      revokedAt: null,
      categories: { ...projection.doc.categories },
      counts: { ...projection.doc.counts },
      passcodeHash: passcode,
      aiMarkdown,
      url: projection.url,
      indexUrl: aiMarkdown ? projection.indexUrl : undefined,
      markdownUrl: aiMarkdown ? projection.markdownUrl : undefined,
      doc: projection.doc,
      photos: projection.photos,
      markdown: aiMarkdown ? projection.markdown : '',
      llmsIndex: aiMarkdown ? projection.llmsIndex : '',
    };
    this.shares = [stored, ...this.shares];
    this.save();
    await this.emit('publish');
    return {
      id,
      url: stored.url,
      indexUrl: stored.indexUrl,
      markdownUrl: stored.markdownUrl,
    };
  }

  async listShares(): Promise<ShareRecord[]> {
    const now = this.now();
    return this.shares
      .map((share) => publicShare(share, now))
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  async getShare(id: string): Promise<ShareRecord | undefined> {
    const share = this.shares.find((entry) => entry.id === id);
    return share ? publicShare(share, this.now()) : undefined;
  }

  async revoke(id: string): Promise<ShareRecord | undefined> {
    const share = this.shares.find((entry) => entry.id === id);
    if (!share) return undefined;
    if (share.revokedAt === null) share.revokedAt = this.now();
    this.save();
    await this.emit('revoke');
    return publicShare(share, this.now());
  }

  async purge(id: string): Promise<boolean> {
    const before = this.shares.length;
    this.shares = this.shares.filter((entry) => entry.id !== id);
    this.tokens = this.tokens.filter((entry) => entry.shareId !== id);
    const removed = this.shares.length !== before;
    if (removed) {
      this.save();
      await this.emit('purge');
    }
    return removed;
  }

  async delete(id: string): Promise<boolean> {
    return this.purge(id);
  }

  async purgeExpired(): Promise<number> {
    const now = this.now();
    const purgeIds = new Set(
      this.shares
        .filter((share) => {
          const state = shareState(share, now);
          return state === 'expired' || state === 'purge-pending';
        })
        .map((share) => share.id),
    );
    if (!purgeIds.size) return 0;
    this.shares = this.shares.filter((share) => !purgeIds.has(share.id));
    this.tokens = this.tokens.filter((token) => !purgeIds.has(token.shareId));
    this.save();
    await this.emit('purge-expired');
    return purgeIds.size;
  }

  async mintAiToken(
    shareId: string,
    label: string,
    expiresAt: number | null = null,
  ): Promise<MintAiTokenResult> {
    const share = this.shares.find((entry) => entry.id === shareId);
    if (!share) throw new ShareServiceError('share-not-found', 'share does not exist');
    if (shareState(share, this.now()) !== 'active') {
      throw new ShareServiceError('share-not-active', 'cannot mint a token for an inactive share');
    }
    if (expiresAt !== null && !Number.isFinite(expiresAt)) {
      throw new ShareServiceError('invalid-options', 'expiresAt must be epoch milliseconds');
    }
    const token = generateShareToken();
    const tokenHash = await hashShareToken(token);
    const stored: StoredToken = {
      id: `ait_${randomUuid()}`,
      shareId,
      label: stringValue(label, 80) || 'AI token',
      tokenHash,
      createdAt: this.now(),
      expiresAt,
      revokedAt: null,
      lastUsedAt: null,
    };
    this.tokens = [stored, ...this.tokens];
    this.save();
    return { token, record: tokenView(stored, share, this.now()) };
  }

  async listTokens(shareId: string): Promise<ShareTokenView[]> {
    const share = this.shares.find((entry) => entry.id === shareId);
    const now = this.now();
    return this.tokens
      .filter((token) => token.shareId === shareId)
      .map((token) => tokenView(token, share, now))
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  async revokeToken(id: string): Promise<ShareTokenView | undefined> {
    const token = this.tokens.find((entry) => entry.id === id);
    if (!token) return undefined;
    if (token.revokedAt === null) token.revokedAt = this.now();
    this.save();
    const share = this.shares.find((entry) => entry.id === token.shareId);
    return tokenView(token, share, this.now());
  }

  async verifyAiToken(token: string): Promise<AiTokenVerification> {
    if (typeof token !== 'string' || token.length === 0) {
      return { ok: false, reason: 'missing', message: 'AI token is required' };
    }
    if (!isShareTokenShape(token)) {
      return { ok: false, reason: 'malformed', message: 'AI token format is invalid' };
    }
    const tokenHash = await hashShareToken(token);
    const stored = this.tokens.find((entry) => entry.tokenHash === tokenHash);
    if (!stored) return { ok: false, reason: 'invalid', message: 'AI token is not recognized' };
    const share = this.shares.find((entry) => entry.id === stored.shareId);
    if (!share) return { ok: false, reason: 'share-missing', message: 'share no longer exists' };
    const lifecycle = shareTokenState(stored, this.now());
    if (lifecycle === 'revoked') {
      return { ok: false, reason: 'revoked', message: 'AI token has been revoked' };
    }
    if (lifecycle === 'expired') {
      return { ok: false, reason: 'expired', message: 'AI token has expired' };
    }
    const state = shareState(share, this.now());
    if (state === 'revoked') {
      return { ok: false, reason: 'share-revoked', message: 'share has been revoked' };
    }
    if (state !== 'active') {
      return { ok: false, reason: 'share-expired', message: 'share is no longer active' };
    }
    stored.lastUsedAt = this.now();
    this.save();
    return {
      ok: true,
      share: publicShare(share, this.now()),
      token: tokenView(stored, share, this.now()),
    };
  }
}

/** Convenience helper for UI code and tests. */
export function createLocalShareService(
  options: LocalShareServiceOptions = {},
): LocalShareService {
  return new LocalShareService(options);
}