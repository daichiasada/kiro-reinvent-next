/**
 * McpStore implementation backed by synthetic in-memory data (T-030).
 *
 * The memory store exists to exercise the MCP protocol, authorization, and
 * privacy projections. It contains no S3/AWS access and no real user data.
 * Raw records may carry extra private fields (photoOriginal, credentials,
 * keys, precise location trails); the public projections below construct
 * new objects with explicit safe fields so those values cannot leak.
 */

import { isValidIdentityId } from '../shared/identity.ts';
import { generateToken, hashToken, isTokenHash, isTokenShape, TOKEN_RANDOM_BYTES } from './tokens.ts';
import type {
  McpBackupStatus,
  McpCaptionRun,
  McpCaptionSummary,
  McpConversation,
  McpCounts,
  McpDateRange,
  McpDayItem,
  McpDaySummary,
  McpItemKind,
  McpMemoEntry,
  McpMemoReport,
  McpReadOnlyDataStore,
  McpSearchQuery,
  McpSearchResult,
  McpStore,
  McpTokenRecord,
  McpTokenStore,
} from './types.ts';

// ---------------------------------------------------------------------------
// Seed shapes. Extra properties are intentionally allowed so tests can plant
// private values and prove that they never reach an MCP response.
// ---------------------------------------------------------------------------

export interface McpSeedEntry {
  id: string;
  at: number;
  kind: 'text' | 'photo';
  text?: string;
  caption?: string;
  hidden?: boolean;
  photoOriginal?: unknown;
  takenPos?: unknown;
  credentials?: unknown;
  [key: string]: unknown;
}

export interface McpSeedReport {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  output?: string;
  hidden?: boolean;
  entries: McpSeedEntry[];
  [key: string]: unknown;
}

export interface McpSeedCaptionSummary {
  overview: string;
  points?: string[];
  notes?: string[];
  createdAt?: number;
  model?: string;
  sampled?: boolean;
}

export interface McpSeedCaptionRun {
  id: string;
  at: number;
  lines: Array<{ at: number; en: string; ja: string }>;
  summary?: McpSeedCaptionSummary;
  hidden?: boolean;
  [key: string]: unknown;
}

export interface McpSeedConversation {
  id: string;
  startedAt: number;
  endedAt: number;
  title?: string;
  partner?: string;
  langs?: string[];
  items: Array<{ at: number; lang: string; original: string; translated: string }>;
  hidden?: boolean;
  [key: string]: unknown;
}

export interface McpSeedOwnerData {
  backupCreatedAt: number;
  reports: McpSeedReport[];
  captionRuns: McpSeedCaptionRun[];
  conversations: McpSeedConversation[];
}

export interface McpSeedData {
  /** Keyed by canonical Cognito identity id. */
  owners?: Record<string, McpSeedOwnerData>;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const MAX_STORED_TEXT = 100_000;
const MAX_TITLE = 500;
const MAX_SNIPPET = 240;
const MAX_MARKDOWN_FIELD = 2_000;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function clip(value: string, max: number): string {
  return value.length > max ? value.slice(0, max) : value;
}

function safeString(value: unknown, max = MAX_STORED_TEXT): string | undefined {
  return typeof value === 'string' ? clip(value, max) : undefined;
}

function safeBoolean(value: unknown): boolean {
  return value === true;
}

function safeNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function safeStringArray(value: unknown, maxItems: number, maxChars: number): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value.slice(0, maxItems)) {
    if (typeof item === 'string') out.push(clip(item, maxChars));
  }
  return out;
}

function dayKey(at: number): string {
  return new Date(at).toISOString().slice(0, 10);
}

function iso(at: number): string {
  return new Date(at).toISOString();
}

function entryKind(entry: McpSeedEntry): 'memo' | 'photo' {
  return entry.kind === 'photo' ? 'photo' : 'memo';
}

function snippetAround(text: string, index: number): string {
  const start = Math.max(0, index - 60);
  const end = Math.min(text.length, index + 180);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < text.length ? '…' : '';
  return clip(`${prefix}${text.slice(start, end)}${suffix}`, MAX_SNIPPET);
}

// ---------------------------------------------------------------------------
// Safe projections. These functions are the privacy boundary for MCP.
// ---------------------------------------------------------------------------

function projectEntry(entry: McpSeedEntry, reportHidden: boolean): McpMemoEntry {
  const projected: McpMemoEntry = {
    id: clip(String(entry.id), MAX_TITLE),
    at: safeNumber(entry.at),
    kind: entry.kind === 'photo' ? 'photo' : 'text',
    hasPhoto: entry.kind === 'photo',
    hidden: reportHidden || safeBoolean(entry.hidden),
  };
  const text = safeString(entry.text);
  if (text !== undefined) projected.text = text;
  const caption = safeString(entry.caption);
  if (caption !== undefined) projected.caption = caption;
  return projected;
}

function projectCaptionSummary(summary: McpSeedCaptionSummary): McpCaptionSummary {
  return {
    overview: safeString(summary.overview, MAX_STORED_TEXT) ?? '',
    points: safeStringArray(summary.points, 1_000, MAX_STORED_TEXT),
    notes: safeStringArray(summary.notes, 1_000, MAX_STORED_TEXT),
    createdAt: safeNumber(summary.createdAt),
    model: safeString(summary.model, 200) ?? '',
    sampled: safeBoolean(summary.sampled),
  };
}

function projectCaptionRun(run: McpSeedCaptionRun): McpCaptionRun {
  const lines = Array.isArray(run.lines) ? run.lines : [];
  const projected: McpCaptionRun = {
    id: clip(String(run.id), MAX_TITLE),
    at: safeNumber(run.at),
    hidden: safeBoolean(run.hidden),
    lineCount: lines.length,
    lines: lines.map((line) => ({
      at: safeNumber(line.at),
      en: safeString(line.en) ?? '',
      ja: safeString(line.ja) ?? '',
    })),
  };
  if (isRecord(run.summary)) {
    projected.summary = projectCaptionSummary(run.summary as unknown as McpSeedCaptionSummary);
  }
  return projected;
}

function projectConversation(conversation: McpSeedConversation): McpConversation {
  const items = Array.isArray(conversation.items) ? conversation.items : [];
  const projected: McpConversation = {
    id: clip(String(conversation.id), MAX_TITLE),
    startedAt: safeNumber(conversation.startedAt),
    endedAt: safeNumber(conversation.endedAt),
    langs: safeStringArray(conversation.langs, 64, 64),
    hidden: safeBoolean(conversation.hidden),
    itemCount: items.length,
    items: items.map((item) => ({
      at: safeNumber(item.at),
      lang: safeString(item.lang, 64) ?? '',
      original: safeString(item.original) ?? '',
      translated: safeString(item.translated) ?? '',
    })),
  };
  const title = safeString(conversation.title, MAX_TITLE);
  if (title !== undefined) projected.title = title;
  const partner = safeString(conversation.partner, MAX_TITLE);
  if (partner !== undefined) projected.partner = partner;
  return projected;
}

function projectReport(report: McpSeedReport): McpMemoReport {
  const entries = Array.isArray(report.entries) ? report.entries : [];
  const reportHidden = safeBoolean(report.hidden);
  const projected: McpMemoReport = {
    id: clip(String(report.id), MAX_TITLE),
    title: safeString(report.title, MAX_TITLE) ?? '',
    createdAt: safeNumber(report.createdAt),
    updatedAt: safeNumber(report.updatedAt),
    hidden: reportHidden,
    entryCount: entries.length,
    entries: entries.map((entry) => projectEntry(entry, reportHidden)),
  };
  const output = safeString(report.output);
  if (output !== undefined) projected.output = output;
  return projected;
}

// ---------------------------------------------------------------------------
// Search documents: built only from the same safe fields returned by tools.
// ---------------------------------------------------------------------------

interface SearchDoc {
  id: string;
  kind: McpItemKind;
  day: string;
  at: number;
  title: string;
  hidden: boolean;
  reportId?: string;
  fields: Array<{
    field: McpSearchResult['matchedField'];
    text: string;
  }>;
}

function searchDocs(owner: McpSeedOwnerData): SearchDoc[] {
  const docs: SearchDoc[] = [];

  for (const report of owner.reports) {
    const reportView = projectReport(report);
    const reportFields: SearchDoc['fields'] = [
      { field: 'title', text: reportView.title },
    ];
    if (reportView.output !== undefined) {
      reportFields.push({ field: 'text', text: reportView.output });
    }
    docs.push({
      id: reportView.id,
      kind: 'report',
      day: dayKey(reportView.updatedAt),
      at: reportView.updatedAt,
      title: reportView.title,
      hidden: reportView.hidden,
      fields: reportFields,
    });

    for (const entry of reportView.entries) {
      const fields: SearchDoc['fields'] = [{ field: 'title', text: reportView.title }];
      if (entry.text !== undefined) fields.push({ field: 'text', text: entry.text });
      if (entry.caption !== undefined) fields.push({ field: 'caption', text: entry.caption });
      docs.push({
        id: entry.id,
        kind: entry.kind === 'photo' ? 'photo' : 'memo',
        day: dayKey(entry.at),
        at: entry.at,
        title: reportView.title,
        hidden: entry.hidden,
        reportId: reportView.id,
        fields,
      });
    }
  }

  for (const run of owner.captionRuns.map(projectCaptionRun)) {
    const fields: SearchDoc['fields'] = [];
    if (run.summary) {
      fields.push({ field: 'summary', text: run.summary.overview });
      for (const point of run.summary.points) fields.push({ field: 'summary', text: point });
      for (const note of run.summary.notes) fields.push({ field: 'summary', text: note });
    }
    for (const line of run.lines) {
      fields.push({ field: 'lines', text: line.en });
      fields.push({ field: 'lines', text: line.ja });
    }
    docs.push({
      id: run.id,
      kind: 'caption',
      day: dayKey(run.at),
      at: run.at,
      title: run.summary?.overview ? clip(run.summary.overview, 120) : '字幕',
      hidden: run.hidden,
      fields,
    });
  }

  for (const conversation of owner.conversations.map(projectConversation)) {
    const fields: SearchDoc['fields'] = [];
    if (conversation.title !== undefined) {
      fields.push({ field: 'title', text: conversation.title });
    }
    if (conversation.partner !== undefined) {
      fields.push({ field: 'partner', text: conversation.partner });
    }
    for (const item of conversation.items) {
      fields.push({ field: 'conversation', text: item.original });
      fields.push({ field: 'conversation', text: item.translated });
    }
    docs.push({
      id: conversation.id,
      kind: 'conversation',
      day: dayKey(conversation.startedAt),
      at: conversation.startedAt,
      title: conversation.title ?? '会話',
      hidden: conversation.hidden,
      fields,
    });
  }

  return docs;
}

// ---------------------------------------------------------------------------
// Memory store
// ---------------------------------------------------------------------------

export class MemoryMcpStore implements McpStore, McpTokenStore, McpReadOnlyDataStore {
  private readonly owners = new Map<string, McpSeedOwnerData>();
  private readonly tokens = new Map<string, McpTokenRecord>();

  constructor(seed: McpSeedData = {}) {
    for (const [identityId, owner] of Object.entries(seed.owners ?? {})) {
      if (!isValidIdentityId(identityId)) {
        throw new Error(`Seed owner is not a valid region:uuid identity id: ${identityId}`);
      }
      this.owners.set(identityId, clone(owner));
    }
  }

  // -- Token store ---------------------------------------------------------

  async putToken(record: McpTokenRecord): Promise<void> {
    if (!isRecord(record)) throw new Error('Token record is required');
    if (!isTokenHash(record.tokenHash)) {
      throw new Error('tokenHash must be a lowercase SHA-256 hex digest');
    }
    if (!isValidIdentityId(record.identityId)) {
      throw new Error('identityId must be a canonical region:uuid value');
    }
    if (!Number.isFinite(record.createdAt)) {
      throw new Error('createdAt must be a finite epoch-ms value');
    }
    if (record.expiresAt !== null && !Number.isFinite(record.expiresAt)) {
      throw new Error('expiresAt must be null or a finite epoch-ms value');
    }
    if (record.lastUsedAt !== null && !Number.isFinite(record.lastUsedAt)) {
      throw new Error('lastUsedAt must be null or a finite epoch-ms value');
    }
    if (typeof record.revoked !== 'boolean') {
      throw new Error('revoked must be a boolean');
    }
    if (record.label !== undefined && typeof record.label !== 'string') {
      throw new Error('label must be a string when provided');
    }
    this.tokens.set(record.tokenHash, clone(record));
  }

  async getTokenByHash(tokenHash: string): Promise<McpTokenRecord | undefined> {
    const record = this.tokens.get(tokenHash);
    return record ? clone(record) : undefined;
  }

  async revokeToken(tokenHash: string): Promise<boolean> {
    const record = this.tokens.get(tokenHash);
    if (!record) return false;
    record.revoked = true;
    this.tokens.set(tokenHash, clone(record));
    return true;
  }

  async touchToken(tokenHash: string, usedAt: number): Promise<void> {
    if (!Number.isFinite(usedAt)) throw new Error('usedAt must be finite');
    const record = this.tokens.get(tokenHash);
    if (!record) return;
    record.lastUsedAt = usedAt;
    this.tokens.set(tokenHash, clone(record));
  }

  /**
   * Test/owner-UI helper: hash a raw token and store only the hash.
   * Returns the raw token once plus the stored record.
   */
  async issueToken(
    input: {
      identityId: string;
      token?: string;
      createdAt?: number;
      expiresAt?: number | null;
      revoked?: boolean;
      label?: string;
    },
    now: number = Date.now(),
  ): Promise<{ token: string; record: McpTokenRecord }> {
    if (!isValidIdentityId(input.identityId)) {
      throw new Error('identityId must be a canonical region:uuid value');
    }
    const token = input.token ?? generateToken();
    if (!isTokenShape(token)) {
      throw new Error('token must have the rtm_ + 43 base64url chars shape');
    }
    const record: McpTokenRecord = {
      tokenHash: await hashToken(token),
      identityId: input.identityId,
      createdAt: input.createdAt ?? now,
      expiresAt: input.expiresAt ?? null,
      revoked: input.revoked ?? false,
      lastUsedAt: null,
    };
    if (input.label !== undefined) record.label = input.label;
    await this.putToken(record);
    return { token, record: clone(record) };
  }

  // -- Data access ---------------------------------------------------------

  private owner(identityId: string): McpSeedOwnerData | undefined {
    if (!isValidIdentityId(identityId)) return undefined;
    const owner = this.owners.get(identityId);
    return owner ? clone(owner) : undefined;
  }

  async getBackupStatus(identityId: string): Promise<McpBackupStatus | undefined> {
    const owner = this.owner(identityId);
    if (!owner) return undefined;
    const days = new Set<string>();
    let entries = 0;
    let photos = 0;
    for (const report of owner.reports) {
      for (const entry of report.entries) {
        entries += 1;
        if (entry.kind === 'photo') photos += 1;
        days.add(dayKey(entry.at));
      }
    }
    for (const run of owner.captionRuns) days.add(dayKey(run.at));
    for (const conversation of owner.conversations) days.add(dayKey(conversation.startedAt));
    const counts: McpCounts = {
      days: days.size,
      reports: owner.reports.length,
      entries,
      photos,
      captionRuns: owner.captionRuns.length,
      conversations: owner.conversations.length,
    };
    return { backupCreatedAt: owner.backupCreatedAt, counts };
  }

  async listDays(identityId: string): Promise<McpDaySummary[] | undefined> {
    const owner = this.owner(identityId);
    if (!owner) return undefined;
    const days = new Map<string, McpDaySummary>();
    const day = (key: string): McpDaySummary => {
      let summary = days.get(key);
      if (!summary) {
        summary = { day: key, entries: 0, photos: 0, captionRuns: 0, conversations: 0 };
        days.set(key, summary);
      }
      return summary;
    };
    for (const report of owner.reports) {
      for (const entry of report.entries) {
        const summary = day(dayKey(entry.at));
        summary.entries += 1;
        if (entry.kind === 'photo') summary.photos += 1;
      }
    }
    for (const run of owner.captionRuns) day(dayKey(run.at)).captionRuns += 1;
    for (const conversation of owner.conversations) {
      day(dayKey(conversation.startedAt)).conversations += 1;
    }
    return [...days.values()].sort((a, b) => b.day.localeCompare(a.day));
  }

  async getDay(identityId: string, day: string): Promise<McpDayItem[] | undefined> {
    const owner = this.owner(identityId);
    if (!owner) return undefined;
    const items: McpDayItem[] = [];
    for (const report of owner.reports) {
      const reportHidden = safeBoolean(report.hidden);
      for (const entry of report.entries) {
        if (dayKey(entry.at) !== day) continue;
        const item: McpDayItem = {
          id: clip(String(entry.id), MAX_TITLE),
          kind: entryKind(entry),
          day,
          at: safeNumber(entry.at),
          title: safeString(report.title, MAX_TITLE) ?? '',
          hidden: reportHidden || safeBoolean(entry.hidden),
          reportId: clip(String(report.id), MAX_TITLE),
        };
        const text = safeString(entry.text) ?? safeString(entry.caption);
        if (text !== undefined) item.text = clip(text, 2_000);
        items.push(item);
      }
    }
    for (const run of owner.captionRuns) {
      if (dayKey(run.at) !== day) continue;
      const projected = projectCaptionRun(run);
      const item: McpDayItem = {
        id: projected.id,
        kind: 'caption',
        day,
        at: projected.at,
        title: projected.summary?.overview
          ? clip(projected.summary.overview, 120)
          : '字幕',
        hidden: projected.hidden,
      };
      if (projected.summary?.overview) item.text = clip(projected.summary.overview, 2_000);
      items.push(item);
    }
    for (const conversation of owner.conversations) {
      if (dayKey(conversation.startedAt) !== day) continue;
      const projected = projectConversation(conversation);
      const item: McpDayItem = {
        id: projected.id,
        kind: 'conversation',
        day,
        at: projected.startedAt,
        title: projected.title ?? '会話',
        hidden: projected.hidden,
      };
      const preview = projected.items[0]?.original;
      if (preview !== undefined) item.text = clip(preview, 2_000);
      items.push(item);
    }
    return items.sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
  }

  async search(
    identityId: string,
    query: McpSearchQuery,
  ): Promise<McpSearchResult[] | undefined> {
    const owner = this.owner(identityId);
    if (!owner) return undefined;
    const needle = query.query.toLowerCase();
    if (needle.length === 0) return [];
    const kinds = query.kinds && query.kinds.length > 0 ? new Set(query.kinds) : undefined;
    const results: McpSearchResult[] = [];
    for (const doc of searchDocs(owner)) {
      if (kinds && !kinds.has(doc.kind)) continue;
      if (query.from !== undefined && doc.day < query.from) continue;
      if (query.to !== undefined && doc.day > query.to) continue;
      for (const field of doc.fields) {
        const index = field.text.toLowerCase().indexOf(needle);
        if (index < 0) continue;
        const result: McpSearchResult = {
          id: doc.id,
          kind: doc.kind,
          day: doc.day,
          at: doc.at,
          title: doc.title,
          snippet: snippetAround(field.text, index),
          matchedField: field.field,
          hidden: doc.hidden,
        };
        if (doc.reportId !== undefined) result.reportId = doc.reportId;
        results.push(result);
        break;
      }
    }
    return results.sort((a, b) => b.at - a.at || a.id.localeCompare(b.id));
  }

  async getMemoReport(
    identityId: string,
    reportId: string,
  ): Promise<McpMemoReport | undefined> {
    const owner = this.owner(identityId);
    if (!owner) return undefined;
    const report = owner.reports.find((candidate) => candidate.id === reportId);
    return report ? projectReport(report) : undefined;
  }

  async getCaptionRun(
    identityId: string,
    captionId: string,
  ): Promise<McpCaptionRun | undefined> {
    const owner = this.owner(identityId);
    if (!owner) return undefined;
    const run = owner.captionRuns.find((candidate) => candidate.id === captionId);
    return run ? projectCaptionRun(run) : undefined;
  }

  async getConversation(
    identityId: string,
    conversationId: string,
  ): Promise<McpConversation | undefined> {
    const owner = this.owner(identityId);
    if (!owner) return undefined;
    const conversation = owner.conversations.find(
      (candidate) => candidate.id === conversationId,
    );
    return conversation ? projectConversation(conversation) : undefined;
  }

  async getMarkdownSummary(
    identityId: string,
    range: McpDateRange,
  ): Promise<string | undefined> {
    const owner = this.owner(identityId);
    if (!owner) return undefined;
    const status = await this.getBackupStatus(identityId);
    const inRange = (day: string): boolean =>
      (range.from === undefined || day >= range.from) &&
      (range.to === undefined || day <= range.to);

    const days = new Set<string>();
    for (const report of owner.reports) {
      for (const entry of report.entries) {
        const day = dayKey(entry.at);
        if (inRange(day)) days.add(day);
      }
    }
    for (const run of owner.captionRuns) {
      const day = dayKey(run.at);
      if (inRange(day)) days.add(day);
    }
    for (const conversation of owner.conversations) {
      const day = dayKey(conversation.startedAt);
      if (inRange(day)) days.add(day);
    }

    const lines: string[] = [
      '# re:Invent 記録サマリー',
      '',
      `- 期間: ${range.from ?? '全期間'} 〜 ${range.to ?? '全期間'}`,
      `- バックアップ作成: ${iso(owner.backupCreatedAt)}`,
      `- 件数: ${status?.counts.days ?? 0} 日 / メモ ${status?.counts.entries ?? 0} / 写真 ${
        status?.counts.photos ?? 0
      } / 字幕 ${status?.counts.captionRuns ?? 0} / 会話 ${
        status?.counts.conversations ?? 0
      }`,
      '',
    ];

    if (days.size === 0) {
      lines.push('対象期間の記録はありません。', '');
      return lines.join('\n');
    }

    for (const day of [...days].sort((a, b) => a.localeCompare(b))) {
      lines.push(`## ${day}`, '');
      const memoLines: string[] = [];
      for (const report of owner.reports) {
        const reportHidden = safeBoolean(report.hidden);
        for (const entry of report.entries) {
          if (dayKey(entry.at) !== day) continue;
          const view = projectEntry(entry, reportHidden);
          const label = view.kind === 'photo' ? '写真' : 'メモ';
          const text = clip(view.text ?? view.caption ?? '（本文なし）', MAX_MARKDOWN_FIELD);
          memoLines.push(
            `- [${label}] ${text} (source: ${view.id}, report: ${report.id}, at: ${iso(
              view.at,
            )})${view.hidden ? ' [非表示]' : ''}`,
          );
        }
      }
      if (memoLines.length > 0) {
        lines.push('### メモ・写真', '', ...memoLines, '');
      }

      const captionLines: string[] = [];
      for (const run of owner.captionRuns) {
        if (dayKey(run.at) !== day) continue;
        const view = projectCaptionRun(run);
        const summary = view.summary?.overview ?? '字幕';
        captionLines.push(
          `- ${clip(summary, MAX_MARKDOWN_FIELD)} (source: ${view.id}, at: ${iso(view.at)})${
            view.hidden ? ' [非表示]' : ''
          }`,
        );
      }
      if (captionLines.length > 0) {
        lines.push('### 字幕', '', ...captionLines, '');
      }

      const conversationLines: string[] = [];
      for (const conversation of owner.conversations) {
        if (dayKey(conversation.startedAt) !== day) continue;
        const view = projectConversation(conversation);
        conversationLines.push(
          `- ${view.title ?? '会話'} (source: ${view.id}, at: ${iso(view.startedAt)})${
            view.hidden ? ' [非表示]' : ''
          }`,
        );
      }
      if (conversationLines.length > 0) {
        lines.push('### 会話', '', ...conversationLines, '');
      }
    }

    return lines.join('\n');
  }
}

// ---------------------------------------------------------------------------
// Synthetic fixture
// ---------------------------------------------------------------------------

export const SYNTHETIC_IDENTITY_A = 'us-west-2:aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
export const SYNTHETIC_IDENTITY_B = 'us-west-2:99999999-8888-7777-6666-555555555555';
export const SYNTHETIC_TOKEN_A = `rtm_${'a'.repeat(43)}`;
export const SYNTHETIC_TOKEN_B = `rtm_${'b'.repeat(43)}`;

const at = (isoText: string): number => Date.parse(isoText);

/**
 * Build a deterministic synthetic store with two owners.
 *
 * Owner A has a keynote memo (memo/photo/hidden entries), a lab report, a
 * caption run, a hidden caption run, a conversation, and a hidden
 * conversation. Owner B has a separate report. Both owners' raw records
 * carry private fields that must never appear in MCP output.
 */
export async function createSyntheticMcpStore(
  options: { now?: number } = {},
): Promise<{
  store: MemoryMcpStore;
  identities: { a: string; b: string };
  tokens: { a: string; b: string };
}> {
  const now = options.now ?? at('2026-12-05T00:00:00.000Z');
  const store = new MemoryMcpStore({
    owners: {
      [SYNTHETIC_IDENTITY_A]: {
        backupCreatedAt: at('2026-12-04T09:00:00.000Z'),
        reports: [
          {
            id: 'r-keynote',
            title: 'キーノートメモ',
            createdAt: at('2026-12-02T10:00:00.000Z'),
            updatedAt: at('2026-12-02T22:00:00.000Z'),
            output: '# キーノート\n\nBedrock と AgentCore の発表をメモ。 [source: r-keynote]',
            internalApiKey: 'SECRET-REPORT-API-KEY',
            entries: [
              {
                id: 'e-memo-1',
                at: at('2026-12-02T18:00:00.000Z'),
                kind: 'text',
                text: 'キーノートで Bedrock の新機能が発表された。',
              },
              {
                id: 'e-photo-1',
                at: at('2026-12-02T19:00:00.000Z'),
                kind: 'photo',
                caption: '会場の写真',
                photoOriginal: {
                  $blob: 'backup/us-west-2:aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee/blobs/entries/e-photo-1/photoOriginal',
                },
                takenPos: { lat: 36.1699, lng: -115.1398 },
                credentials: { accessKeyId: 'AKIA-SECRET' },
                internalKey: 'SECRET-PHOTO-ORIGINAL',
              },
              {
                id: 'e-hidden-1',
                at: at('2026-12-02T20:00:00.000Z'),
                kind: 'text',
                text: '非表示メモ',
                hidden: true,
              },
            ],
          },
          {
            id: 'r-lab',
            title: 'Hands-on ラボ',
            createdAt: at('2026-12-03T15:00:00.000Z'),
            updatedAt: at('2026-12-03T17:00:00.000Z'),
            output: 'ラボの記録',
            entries: [
              {
                id: 'e-lab-1',
                at: at('2026-12-03T16:00:00.000Z'),
                kind: 'text',
                text: 'AgentCore Runtime を試した。',
              },
            ],
          },
        ],
        captionRuns: [
          {
            id: 'c-1',
            at: at('2026-12-02T17:00:00.000Z'),
            summary: {
              overview: 'キーノートの要約',
              points: ['AgentCore', 'Nova 2'],
              notes: ['出典を確認'],
              createdAt: at('2026-12-02T17:30:00.000Z'),
              model: 'synthetic',
              sampled: false,
            },
            lines: [
              {
                at: at('2026-12-02T17:01:00.000Z'),
                en: 'Welcome to re:Invent',
                ja: 're:Invent へようこそ',
              },
              {
                at: at('2026-12-02T17:02:00.000Z'),
                en: 'Agents can use tools.',
                ja: 'エージェントはツールを使えます。',
              },
            ],
            preciseLocationTrail: [{ lat: 36.1699, lng: -115.1398 }],
            credential: 'SECRET-CAPTION-CREDENTIAL',
          },
          {
            id: 'c-hidden',
            at: at('2026-12-03T18:00:00.000Z'),
            hidden: true,
            summary: {
              overview: '非表示の字幕要約',
              points: [],
              notes: [],
              createdAt: at('2026-12-03T18:30:00.000Z'),
              model: 'synthetic',
              sampled: false,
            },
            lines: [],
          },
        ],
        conversations: [
          {
            id: 'conv-1',
            startedAt: at('2026-12-02T21:00:00.000Z'),
            endedAt: at('2026-12-02T21:10:00.000Z'),
            title: '受付での会話',
            partner: 'Example Partner',
            langs: ['ja', 'en'],
            items: [
              {
                at: at('2026-12-02T21:01:00.000Z'),
                lang: 'ja',
                original: 'こんにちは',
                translated: 'Hello',
              },
              {
                at: at('2026-12-02T21:02:00.000Z'),
                lang: 'en',
                original: 'Where is the venue?',
                translated: '会場はどこですか？',
              },
            ],
            credentials: 'SECRET-CONVERSATION-CREDENTIAL',
          },
          {
            id: 'conv-hidden',
            startedAt: at('2026-12-03T20:00:00.000Z'),
            endedAt: at('2026-12-03T20:05:00.000Z'),
            title: '非表示の会話',
            langs: ['ja'],
            hidden: true,
            items: [],
          },
        ],
      },
      [SYNTHETIC_IDENTITY_B]: {
        backupCreatedAt: at('2026-12-04T10:00:00.000Z'),
        reports: [
          {
            id: 'r-b-secret',
            title: 'ユーザーBだけの記録',
            createdAt: at('2026-12-02T11:00:00.000Z'),
            updatedAt: at('2026-12-02T12:00:00.000Z'),
            output: 'B secret',
            entries: [
              {
                id: 'e-b-1',
                at: at('2026-12-02T12:00:00.000Z'),
                kind: 'text',
                text: 'Bだけの秘密メモ',
              },
            ],
          },
        ],
        captionRuns: [],
        conversations: [],
      },
    },
  });

  const a = await store.issueToken({
    identityId: SYNTHETIC_IDENTITY_A,
    token: SYNTHETIC_TOKEN_A,
    createdAt: now - 1_000,
    label: 'synthetic A',
  });
  const b = await store.issueToken({
    identityId: SYNTHETIC_IDENTITY_B,
    token: SYNTHETIC_TOKEN_B,
    createdAt: now - 1_000,
    label: 'synthetic B',
  });

  return {
    store,
    identities: { a: SYNTHETIC_IDENTITY_A, b: SYNTHETIC_IDENTITY_B },
    tokens: { a: a.token, b: b.token },
  };
}

/** Exported for completeness: the token length constant is part of the model. */
export { TOKEN_RANDOM_BYTES };