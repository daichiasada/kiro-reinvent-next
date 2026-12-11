/**
 * Read-only MCP tool definitions and implementations (T-030).
 *
 * Every tool:
 * - has readOnlyHint: true and a draft-07 inputSchema with `required`;
 * - receives only the identity id resolved from the token record;
 * - returns an envelope containing backupCreatedAt and global counts;
 * - is capped to a configurable byte budget and returns nextCursor when a
 *   page is truncated;
 * - projects explicit safe fields (never photoOriginal, credentials, keys,
 *   precise location trails, or unknown storage fields).
 */

import { base64UrlToBytes, bytesToBase64Url } from './tokens.ts';
import {
  MCP_ITEM_KINDS,
  type McpBackupStatus,
  type McpCounts,
  type McpItemKind,
  type McpStore,
} from './types.ts';

export const DEFAULT_MAX_RESPONSE_BYTES = 64 * 1024;
const MAX_PAGE_ITEMS = 200;
const MAX_ID_CHARS = 200;
const MAX_QUERY_CHARS = 500;
const MAX_CURSOR_CHARS = 4_096;
const MAX_TITLE_OUT = 500;
const MAX_TEXT_OUT = 8_000;
const MAX_REPORT_OUTPUT_OUT = 24_000;
const MAX_SUMMARY_LIST_ITEMS = 20;
const MAX_SUMMARY_ITEM_CHARS = 500;
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export const TOOL_NAMES = [
  'get_backup_status',
  'list_days',
  'get_day',
  'search',
  'get_memo_report',
  'get_caption_run',
  'get_conversation',
  'get_markdown_summary',
] as const;

export type McpToolName = (typeof TOOL_NAMES)[number];

export interface McpToolAnnotations {
  title: string;
  readOnlyHint: true;
  destructiveHint: false;
  idempotentHint: true;
  openWorldHint: false;
}

export interface McpToolDefinition {
  name: McpToolName;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: McpToolAnnotations;
}

const DAY_SCHEMA = {
  type: 'string',
  pattern: '^\\d{4}-\\d{2}-\\d{2}$',
  description: 'Las Vegas/UTC date in YYYY-MM-DD form.',
};

const CURSOR_SCHEMA = {
  type: 'string',
  minLength: 1,
  maxLength: MAX_CURSOR_CHARS,
  description: 'Opaque pagination cursor returned by a previous call.',
};

function schema(
  properties: Record<string, unknown>,
  required: string[],
): Record<string, unknown> {
  return {
    $schema: 'http://json-schema.org/draft-07/schema#',
    type: 'object',
    properties,
    required,
    additionalProperties: false,
  };
}

function annotations(title: string): McpToolAnnotations {
  return {
    title,
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  };
}

export const TOOL_DEFINITIONS: readonly McpToolDefinition[] = [
  {
    name: 'get_backup_status',
    title: 'バックアップ状態',
    description:
      '自分のバックアップ作成日時と、日数・メモ・写真・字幕・会話の件数を返します。読み取り専用です。',
    inputSchema: schema({}, []),
    annotations: annotations('バックアップ状態'),
  },
  {
    name: 'list_days',
    title: '日付一覧',
    description:
      'バックアップに含まれる日付と各日の件数を新しい順に返します。nextCursor で次ページを取得できます。',
    inputSchema: schema({ cursor: CURSOR_SCHEMA }, []),
    annotations: annotations('日付一覧'),
  },
  {
    name: 'get_day',
    title: '1日の記録',
    description:
      '指定した YYYY-MM-DD のメモ・写真・字幕・会話の安全な概要を返します。非表示項目は hidden: true になります。',
    inputSchema: schema({ day: DAY_SCHEMA, cursor: CURSOR_SCHEMA }, ['day']),
    annotations: annotations('1日の記録'),
  },
  {
    name: 'search',
    title: '記録検索',
    description:
      '返却対象の安全なフィールドだけを検索します。種類・期間で絞り込めます。写真原本・位置情報・認証情報は検索対象外です。',
    inputSchema: schema(
      {
        query: {
          type: 'string',
          minLength: 1,
          maxLength: MAX_QUERY_CHARS,
          description: '検索語。返却されるタイトル・本文・字幕・会話だけを検索します。',
        },
        kinds: {
          type: 'array',
          items: { type: 'string', enum: [...MCP_ITEM_KINDS] },
          maxItems: MCP_ITEM_KINDS.length,
          uniqueItems: true,
        },
        from: DAY_SCHEMA,
        to: DAY_SCHEMA,
        cursor: CURSOR_SCHEMA,
      },
      ['query'],
    ),
    annotations: annotations('記録検索'),
  },
  {
    name: 'get_memo_report',
    title: 'メモレポート',
    description:
      '指定 id のメモレポートと、そのメモ・写真エントリを返します。写真は hasPhoto のみで、原本キーや位置情報は返しません。',
    inputSchema: schema(
      {
        id: { type: 'string', minLength: 1, maxLength: MAX_ID_CHARS },
        cursor: CURSOR_SCHEMA,
      },
      ['id'],
    ),
    annotations: annotations('メモレポート'),
  },
  {
    name: 'get_caption_run',
    title: '字幕ラン',
    description:
      '指定 id の字幕ランを返します。summary と、ページ分割された字幕行（en/ja）を含みます。',
    inputSchema: schema(
      {
        id: { type: 'string', minLength: 1, maxLength: MAX_ID_CHARS },
        cursor: CURSOR_SCHEMA,
      },
      ['id'],
    ),
    annotations: annotations('字幕ラン'),
  },
  {
    name: 'get_conversation',
    title: '会話',
    description:
      '指定 id の会話を返します。会話本文はページ分割され、非表示会話は hidden: true になります。',
    inputSchema: schema(
      {
        id: { type: 'string', minLength: 1, maxLength: MAX_ID_CHARS },
        cursor: CURSOR_SCHEMA,
      },
      ['id'],
    ),
    annotations: annotations('会話'),
  },
  {
    name: 'get_markdown_summary',
    title: 'Markdown サマリー',
    description:
      '指定期間の安全な記録から日本語 Markdown を生成します。出典 id を含み、長い場合は nextCursor で続きを取得できます。',
    inputSchema: schema(
      { from: DAY_SCHEMA, to: DAY_SCHEMA, cursor: CURSOR_SCHEMA },
      [],
    ),
    annotations: annotations('Markdown サマリー'),
  },
];

export class McpToolInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'McpToolInputError';
  }
}

export class McpUnknownToolError extends Error {
  readonly toolName: string;

  constructor(toolName: string) {
    super(`Unknown tool: ${toolName}`);
    this.name = 'McpUnknownToolError';
    this.toolName = toolName;
  }
}

export interface McpToolContext {
  store: McpStore;
  /** Owner resolved from the token record. Never from a request. */
  identityId: string;
  /** Conservative response cap; defaults to 64 KiB. */
  maxResponseBytes?: number;
}

export type McpToolCallOutcome =
  | { isError?: false; payload: Record<string, unknown> }
  | { isError: true; message: string };

type Row = Record<string, unknown>;

const isRecord = (value: unknown): value is Row =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const hasOwn = (value: Row, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(value, key);

const clip = (value: string, max: number): string =>
  value.length > max ? value.slice(0, max) : value;

const ZERO_COUNTS: McpCounts = {
  days: 0,
  reports: 0,
  entries: 0,
  photos: 0,
  captionRuns: 0,
  conversations: 0,
};

function byteLength(value: unknown): number {
  // The MCP text content is pretty-printed (see toolResultContent), so the
  // budget must be measured on the same serialization, not compact JSON.
  return new TextEncoder().encode(JSON.stringify(value, null, 2)).length;
}

function envelope(
  status: McpBackupStatus,
  data: Record<string, unknown>,
): Record<string, unknown> {
  return {
    ok: true,
    backupCreatedAt: new Date(status.backupCreatedAt).toISOString(),
    counts: { ...ZERO_COUNTS, ...status.counts },
    ...data,
  };
}

// ---------------------------------------------------------------------------
// Cursor and pagination
// ---------------------------------------------------------------------------

interface CursorPayload {
  v: 1;
  o: number;
  k: string;
}

function shortKey(value: unknown): string {
  const text = JSON.stringify(value);
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}

function encodeCursor(offset: number, key: string): string {
  const payload: CursorPayload = { v: 1, o: offset, k: key };
  return bytesToBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
}

function decodeCursor(raw: string, expectedKey: string): number {
  if (raw.length === 0 || raw.length > MAX_CURSOR_CHARS) {
    throw new McpToolInputError('Invalid cursor');
  }
  let parsed: unknown;
  try {
    const json = new TextDecoder().decode(base64UrlToBytes(raw));
    parsed = JSON.parse(json);
  } catch {
    throw new McpToolInputError('Invalid cursor');
  }
  if (!isRecord(parsed)) throw new McpToolInputError('Invalid cursor');
  if (
    parsed.v !== 1 ||
    !Number.isInteger(parsed.o) ||
    (parsed.o as number) < 0 ||
    parsed.k !== expectedKey
  ) {
    throw new McpToolInputError('Invalid cursor for this tool or argument set');
  }
  return parsed.o as number;
}

function buildPage<T>(
  items: T[],
  offset: number,
  key: string,
  maxBytes: number,
  build: (page: T[], nextCursor: string | null) => Record<string, unknown>,
): Record<string, unknown> {
  const total = items.length;
  const safeOffset = Math.min(offset, total);
  const available = total - safeOffset;
  if (available === 0) return build([], null);

  const maxCount = Math.min(available, MAX_PAGE_ITEMS);
  let low = 1;
  let high = maxCount;
  let best = 0;
  let bestPayload: Record<string, unknown> | undefined;

  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const hasMore = safeOffset + mid < total;
    const payload = build(
      items.slice(safeOffset, safeOffset + mid),
      hasMore ? encodeCursor(safeOffset + mid, key) : null,
    );
    if (byteLength(payload) <= maxBytes) {
      best = mid;
      bestPayload = payload;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  if (best === 0 || bestPayload === undefined) {
    const empty = build([], null);
    if (byteLength(empty) > maxBytes) {
      throw new McpToolInputError('The response envelope exceeds the configured size cap');
    }
    throw new McpToolInputError(
      'A single record exceeds the configured response size cap; narrow the request',
    );
  }
  return bestPayload;
}

function buildMarkdownPage(
  markdown: string,
  offset: number,
  key: string,
  maxBytes: number,
  build: (text: string, nextCursor: string | null, totalChars: number) => Record<string, unknown>,
): Record<string, unknown> {
  const total = markdown.length;
  const safeOffset = Math.min(offset, total);
  if (safeOffset === total) return build('', null, total);

  let low = 0;
  let high = total - safeOffset;
  let best = -1;
  let bestPayload: Record<string, unknown> | undefined;
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const hasMore = safeOffset + mid < total;
    const payload = build(
      markdown.slice(safeOffset, safeOffset + mid),
      hasMore ? encodeCursor(safeOffset + mid, key) : null,
      total,
    );
    if (byteLength(payload) <= maxBytes) {
      best = mid;
      bestPayload = payload;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  if (bestPayload === undefined) {
    throw new McpToolInputError('The response envelope exceeds the configured size cap');
  }
  return bestPayload;
}

// ---------------------------------------------------------------------------
// Argument validation
// ---------------------------------------------------------------------------

function parseArgs(rawArgs: unknown): Row {
  if (rawArgs === undefined) return {};
  if (!isRecord(rawArgs)) {
    throw new McpToolInputError('Tool arguments must be a JSON object');
  }
  return rawArgs;
}

function assertAllowedKeys(args: Row, allowed: readonly string[]): void {
  for (const key of Object.keys(args)) {
    if (!allowed.includes(key)) {
      throw new McpToolInputError(`Unknown argument: ${key}`);
    }
  }
}

function requiredString(args: Row, key: string, maxChars: number): string {
  if (!hasOwn(args, key)) throw new McpToolInputError(`Missing required argument: ${key}`);
  const value = args[key];
  if (typeof value !== 'string' || value.length === 0) {
    throw new McpToolInputError(`${key} must be a non-empty string`);
  }
  if (value.length > maxChars) {
    throw new McpToolInputError(`${key} must be at most ${maxChars} characters`);
  }
  return value;
}

function optionalCursor(args: Row, key: string): string | undefined {
  if (!hasOwn(args, key)) return undefined;
  const value = args[key];
  if (typeof value !== 'string' || value.length === 0) {
    throw new McpToolInputError(`${key} must be a non-empty string`);
  }
  if (value.length > MAX_CURSOR_CHARS) {
    throw new McpToolInputError(`${key} is too long`);
  }
  return value;
}

function isValidDay(value: string): boolean {
  if (!DAY_PATTERN.test(value)) return false;
  const parsed = Date.parse(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === value;
}

function requiredDay(args: Row, key: string): string {
  const value = requiredString(args, key, 10);
  if (!isValidDay(value)) {
    throw new McpToolInputError(`${key} must be a real date in YYYY-MM-DD form`);
  }
  return value;
}

function optionalDay(args: Row, key: string): string | undefined {
  if (!hasOwn(args, key)) return undefined;
  const value = args[key];
  if (typeof value !== 'string' || !isValidDay(value)) {
    throw new McpToolInputError(`${key} must be a real date in YYYY-MM-DD form`);
  }
  return value;
}

function optionalKinds(args: Row): McpItemKind[] | undefined {
  if (!hasOwn(args, 'kinds')) return undefined;
  const value = args.kinds;
  if (!Array.isArray(value) || value.length > MCP_ITEM_KINDS.length) {
    throw new McpToolInputError('kinds must be an array of known item kinds');
  }
  const seen = new Set<string>();
  for (const kind of value) {
    if (typeof kind !== 'string' || !MCP_ITEM_KINDS.includes(kind as McpItemKind)) {
      throw new McpToolInputError(`Unknown search kind: ${String(kind)}`);
    }
    if (seen.has(kind)) throw new McpToolInputError('kinds must not contain duplicates');
    seen.add(kind);
  }
  return value as McpItemKind[];
}

function validateRange(from: string | undefined, to: string | undefined): void {
  if (from !== undefined && to !== undefined && from > to) {
    throw new McpToolInputError('from must be on or before to');
  }
}

// ---------------------------------------------------------------------------
// Tool implementation
// ---------------------------------------------------------------------------

export async function callTool(
  context: McpToolContext,
  name: string,
  rawArgs: unknown,
): Promise<McpToolCallOutcome> {
  const definition = TOOL_DEFINITIONS.find((tool) => tool.name === name);
  if (!definition) throw new McpUnknownToolError(name);

  const args = parseArgs(rawArgs);
  const status = await context.store.getBackupStatus(context.identityId);
  if (!status) {
    return { isError: true, message: 'バックアップデータが見つかりません。' };
  }
  const maxBytes = context.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES;

  switch (definition.name) {
    case 'get_backup_status': {
      assertAllowedKeys(args, []);
      return { payload: envelope(status, {}) };
    }

    case 'list_days': {
      assertAllowedKeys(args, ['cursor']);
      const cursor = optionalCursor(args, 'cursor');
      const offset = cursor ? decodeCursor(cursor, 'list_days') : 0;
      const days = await context.store.listDays(context.identityId);
      if (!days) return { isError: true, message: 'バックアップデータが見つかりません。' };
      return {
        payload: buildPage(days, offset, 'list_days', maxBytes, (page, nextCursor) =>
          envelope(status, { days: page, dayCount: days.length, nextCursor }),
        ),
      };
    }

    case 'get_day': {
      assertAllowedKeys(args, ['day', 'cursor']);
      const day = requiredDay(args, 'day');
      const cursor = optionalCursor(args, 'cursor');
      const key = `get_day:${day}`;
      const offset = cursor ? decodeCursor(cursor, key) : 0;
      const items = await context.store.getDay(context.identityId, day);
      if (!items) return { isError: true, message: 'バックアップデータが見つかりません。' };
      return {
        payload: buildPage(items, offset, key, maxBytes, (page, nextCursor) =>
          envelope(status, { day, items: page, itemCount: items.length, nextCursor }),
        ),
      };
    }

    case 'search': {
      assertAllowedKeys(args, ['query', 'kinds', 'from', 'to', 'cursor']);
      const query = requiredString(args, 'query', MAX_QUERY_CHARS);
      if (query.trim().length === 0) {
        throw new McpToolInputError('query must not be blank');
      }
      const kinds = optionalKinds(args);
      const from = optionalDay(args, 'from');
      const to = optionalDay(args, 'to');
      validateRange(from, to);
      const cursor = optionalCursor(args, 'cursor');
      const searchInput = { query, kinds: kinds ?? [], from: from ?? null, to: to ?? null };
      const key = `search:${shortKey(searchInput)}`;
      const offset = cursor ? decodeCursor(cursor, key) : 0;
      const results = await context.store.search(context.identityId, {
        query,
        ...(kinds ? { kinds } : {}),
        ...(from ? { from } : {}),
        ...(to ? { to } : {}),
      });
      if (!results) return { isError: true, message: 'バックアップデータが見つかりません。' };
      return {
        payload: buildPage(results, offset, key, maxBytes, (page, nextCursor) =>
          envelope(status, {
            query,
            kinds: kinds ?? [],
            from: from ?? null,
            to: to ?? null,
            results: page,
            resultCount: results.length,
            nextCursor,
          }),
        ),
      };
    }

    case 'get_memo_report': {
      assertAllowedKeys(args, ['id', 'cursor']);
      const id = requiredString(args, 'id', MAX_ID_CHARS);
      const cursor = optionalCursor(args, 'cursor');
      const key = `get_memo_report:${id}`;
      const offset = cursor ? decodeCursor(cursor, key) : 0;
      const report = await context.store.getMemoReport(context.identityId, id);
      if (!report) {
        return { isError: true, message: `メモレポートが見つかりません: ${id}` };
      }
      const safeReport = {
        id: clip(report.id, MAX_TITLE_OUT),
        title: clip(report.title, MAX_TITLE_OUT),
        createdAt: report.createdAt,
        updatedAt: report.updatedAt,
        ...(report.output !== undefined
          ? { output: clip(report.output, MAX_REPORT_OUTPUT_OUT) }
          : {}),
        hidden: report.hidden,
        entryCount: report.entryCount,
      };
      return {
        payload: buildPage(report.entries, offset, key, maxBytes, (page, nextCursor) =>
          envelope(status, {
            report: {
              ...safeReport,
              entries: page.map((entry) => ({
                id: clip(entry.id, MAX_TITLE_OUT),
                at: entry.at,
                kind: entry.kind,
                ...(entry.text !== undefined ? { text: clip(entry.text, MAX_TEXT_OUT) } : {}),
                ...(entry.caption !== undefined
                  ? { caption: clip(entry.caption, MAX_TEXT_OUT) }
                  : {}),
                hasPhoto: entry.hasPhoto,
                hidden: entry.hidden,
              })),
            },
            nextCursor,
          }),
        ),
      };
    }

    case 'get_caption_run': {
      assertAllowedKeys(args, ['id', 'cursor']);
      const id = requiredString(args, 'id', MAX_ID_CHARS);
      const cursor = optionalCursor(args, 'cursor');
      const key = `get_caption_run:${id}`;
      const offset = cursor ? decodeCursor(cursor, key) : 0;
      const run = await context.store.getCaptionRun(context.identityId, id);
      if (!run) {
        return { isError: true, message: `字幕ランが見つかりません: ${id}` };
      }
      const summary = run.summary
        ? {
            overview: clip(run.summary.overview, MAX_TEXT_OUT),
            points: run.summary.points
              .slice(0, MAX_SUMMARY_LIST_ITEMS)
              .map((point) => clip(point, MAX_SUMMARY_ITEM_CHARS)),
            notes: run.summary.notes
              .slice(0, MAX_SUMMARY_LIST_ITEMS)
              .map((note) => clip(note, MAX_SUMMARY_ITEM_CHARS)),
            createdAt: run.summary.createdAt,
            model: clip(run.summary.model, 200),
            sampled: run.summary.sampled,
          }
        : undefined;
      return {
        payload: buildPage(run.lines, offset, key, maxBytes, (page, nextCursor) =>
          envelope(status, {
            run: {
              id: clip(run.id, MAX_TITLE_OUT),
              at: run.at,
              hidden: run.hidden,
              ...(summary ? { summary } : {}),
              lineCount: run.lineCount,
              lines: page.map((line) => ({
                at: line.at,
                en: clip(line.en, MAX_TEXT_OUT),
                ja: clip(line.ja, MAX_TEXT_OUT),
              })),
            },
            nextCursor,
          }),
        ),
      };
    }

    case 'get_conversation': {
      assertAllowedKeys(args, ['id', 'cursor']);
      const id = requiredString(args, 'id', MAX_ID_CHARS);
      const cursor = optionalCursor(args, 'cursor');
      const key = `get_conversation:${id}`;
      const offset = cursor ? decodeCursor(cursor, key) : 0;
      const conversation = await context.store.getConversation(context.identityId, id);
      if (!conversation) {
        return { isError: true, message: `会話が見つかりません: ${id}` };
      }
      return {
        payload: buildPage(
          conversation.items,
          offset,
          key,
          maxBytes,
          (page, nextCursor) =>
            envelope(status, {
              conversation: {
                id: clip(conversation.id, MAX_TITLE_OUT),
                startedAt: conversation.startedAt,
                endedAt: conversation.endedAt,
                ...(conversation.title !== undefined
                  ? { title: clip(conversation.title, MAX_TITLE_OUT) }
                  : {}),
                ...(conversation.partner !== undefined
                  ? { partner: clip(conversation.partner, MAX_TITLE_OUT) }
                  : {}),
                langs: conversation.langs,
                hidden: conversation.hidden,
                itemCount: conversation.itemCount,
                items: page.map((item) => ({
                  at: item.at,
                  lang: clip(item.lang, 64),
                  original: clip(item.original, MAX_TEXT_OUT),
                  translated: clip(item.translated, MAX_TEXT_OUT),
                })),
              },
              nextCursor,
            }),
        ),
      };
    }

    case 'get_markdown_summary': {
      assertAllowedKeys(args, ['from', 'to', 'cursor']);
      const from = optionalDay(args, 'from');
      const to = optionalDay(args, 'to');
      validateRange(from, to);
      const cursor = optionalCursor(args, 'cursor');
      const key = `get_markdown_summary:${from ?? ''}:${to ?? ''}`;
      const offset = cursor ? decodeCursor(cursor, key) : 0;
      const markdown = await context.store.getMarkdownSummary(context.identityId, {
        ...(from ? { from } : {}),
        ...(to ? { to } : {}),
      });
      if (markdown === undefined) {
        return { isError: true, message: 'バックアップデータが見つかりません。' };
      }
      return {
        payload: buildMarkdownPage(markdown, offset, key, maxBytes, (text, nextCursor, totalChars) =>
          envelope(status, {
            from: from ?? null,
            to: to ?? null,
            markdown: text,
            totalChars,
            nextCursor,
          }),
        ),
      };
    }
  }
}