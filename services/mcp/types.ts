/**
 * Types for the read-only personal-token MCP service (T-030).
 *
 * The MCP server is a *view* over the owner's existing backup. It never
 * accepts an owner/identity id from a request: the only identity id used by
 * these interfaces is the one resolved from a personal access token record.
 *
 * Storage is deliberately split into two narrow capabilities:
 * - McpTokenStore: token hash lookup plus revocation/last-used bookkeeping.
 * - McpReadOnlyDataStore: safe, owner-scoped projections of backup data.
 *
 * There is no S3, AWS SDK, or real-user-data implementation in this task.
 */

/** Kinds that can appear in a day view or a search result. */
export type McpItemKind = 'memo' | 'photo' | 'caption' | 'conversation' | 'report';

export const MCP_ITEM_KINDS: readonly McpItemKind[] = [
  'memo',
  'photo',
  'caption',
  'conversation',
  'report',
];

/**
 * A personal access token row.
 *
 * Only the SHA-256 hash of the token is ever stored. `identityId` is the
 * canonical Cognito `region:uuid` owner and is the *only* source of ownership
 * for MCP reads. `expiresAt` is epoch milliseconds (null means no expiry).
 */
export interface McpTokenRecord {
  tokenHash: string;
  identityId: string;
  createdAt: number;
  expiresAt: number | null;
  revoked: boolean;
  lastUsedAt: number | null;
  /** Optional owner-facing label. Never used for authorization. */
  label?: string;
}

/** Token persistence. Implementations must never store the raw token. */
export interface McpTokenStore {
  putToken(record: McpTokenRecord): Promise<void>;
  getTokenByHash(tokenHash: string): Promise<McpTokenRecord | undefined>;
  /** Returns true when a matching row was found and marked revoked. */
  revokeToken(tokenHash: string): Promise<boolean>;
  touchToken(tokenHash: string, usedAt: number): Promise<void>;
}

/** Global counts included in every successful tool response. */
export interface McpCounts {
  days: number;
  reports: number;
  entries: number;
  photos: number;
  captionRuns: number;
  conversations: number;
}

export interface McpBackupStatus {
  /** Epoch milliseconds of the backup snapshot this view was built from. */
  backupCreatedAt: number;
  counts: McpCounts;
}

/** One day in `list_days`. */
export interface McpDaySummary {
  day: string;
  entries: number;
  photos: number;
  captionRuns: number;
  conversations: number;
}

/** One safe row in `get_day`. */
export interface McpDayItem {
  id: string;
  kind: Exclude<McpItemKind, 'report'>;
  day: string;
  at: number;
  title: string;
  text?: string;
  hidden: boolean;
  /** Present for memo/photo entries so the client can call get_memo_report. */
  reportId?: string;
}

export interface McpSearchQuery {
  query: string;
  kinds?: McpItemKind[];
  from?: string;
  to?: string;
}

/** One safe search hit. The searched text is always part of a returned view. */
export interface McpSearchResult {
  id: string;
  kind: McpItemKind;
  day: string;
  at: number;
  title: string;
  snippet: string;
  matchedField: 'title' | 'text' | 'caption' | 'summary' | 'lines' | 'partner' | 'conversation';
  hidden: boolean;
  reportId?: string;
}

/** One safe memo/photo entry in `get_memo_report`. */
export interface McpMemoEntry {
  id: string;
  at: number;
  kind: 'text' | 'photo';
  text?: string;
  caption?: string;
  /** True when the source entry has a photo. Blob keys/URLs are never exposed. */
  hasPhoto: boolean;
  hidden: boolean;
}

/** One safe report in `get_memo_report`. */
export interface McpMemoReport {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  /** Last generated Markdown report, when present. */
  output?: string;
  hidden: boolean;
  entryCount: number;
  /** Page of entries; the tool adds nextCursor when more remain. */
  entries: McpMemoEntry[];
}

export interface McpCaptionLine {
  at: number;
  en: string;
  ja: string;
}

export interface McpCaptionSummary {
  overview: string;
  points: string[];
  notes: string[];
  createdAt: number;
  model: string;
  sampled: boolean;
}

/** One safe caption run in `get_caption_run`. */
export interface McpCaptionRun {
  id: string;
  at: number;
  hidden: boolean;
  summary?: McpCaptionSummary;
  lineCount: number;
  /** Page of caption lines; the tool adds nextCursor when more remain. */
  lines: McpCaptionLine[];
}

export interface McpConversationItem {
  at: number;
  lang: string;
  original: string;
  translated: string;
}

/** One safe conversation in `get_conversation`. */
export interface McpConversation {
  id: string;
  startedAt: number;
  endedAt: number;
  title?: string;
  partner?: string;
  langs: string[];
  hidden: boolean;
  itemCount: number;
  /** Page of conversation items; the tool adds nextCursor when more remain. */
  items: McpConversationItem[];
}

export interface McpDateRange {
  from?: string;
  to?: string;
}

/**
 * Read-only owner-scoped data access used by the MCP tools.
 *
 * Every method receives the identity id resolved from the token record. No
 * method accepts a caller-supplied owner, and implementations must not infer
 * an owner from anything else. All projections must exclude photoOriginal,
 * credentials, keys, precise location trails, and unknown storage fields.
 */
export interface McpReadOnlyDataStore {
  getBackupStatus(identityId: string): Promise<McpBackupStatus | undefined>;
  listDays(identityId: string): Promise<McpDaySummary[] | undefined>;
  getDay(identityId: string, day: string): Promise<McpDayItem[] | undefined>;
  search(identityId: string, query: McpSearchQuery): Promise<McpSearchResult[] | undefined>;
  getMemoReport(identityId: string, reportId: string): Promise<McpMemoReport | undefined>;
  getCaptionRun(identityId: string, captionId: string): Promise<McpCaptionRun | undefined>;
  getConversation(
    identityId: string,
    conversationId: string,
  ): Promise<McpConversation | undefined>;
  getMarkdownSummary(
    identityId: string,
    range: McpDateRange,
  ): Promise<string | undefined>;
}

export interface McpStore extends McpTokenStore, McpReadOnlyDataStore {}