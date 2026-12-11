/**
 * Pure view-model for the saved conversation history screen (T-051).
 *
 * Input is the validated `convSessions` array from `backup-reader.ts`. This
 * module only shapes display data: it has no DOM, network, storage, AWS, or
 * clock dependency and never mutates the reader output. Search runs over the
 * already-loaded synthetic sessions and is entirely client-side in the app.
 */

import type { BackupReadResult, ConvItem, ConvSession } from './types.js';

export const CONVERSATION_TIME_ZONE = 'America/Los_Angeles';
export const CONVERSATION_PAGE_SIZE = 200;

export interface ConversationTurn extends ConvItem {
  /** Zero-based position in the saved session. */
  index: number;
}

export interface ConversationListSession {
  id: string;
  startedAt: number;
  endedAt: number;
  durationMs: number;
  title?: string;
  titleSource?: 'ai' | 'user';
  langs: string[];
  turnCount: number;
  /** Last saved utterance's original text (or its translation when empty). */
  lastLine: string;
  /** A defensive copy of the saved turns, in recorded order. */
  turns: ConversationTurn[];
}

export interface ConversationViewModel {
  /** Newest session first; id is the deterministic tie-breaker. */
  sessions: ConversationListSession[];
}

export interface ConversationSummary {
  /** Real title, or the `会話 HH:mm` fallback for an untitled session. */
  title: string;
  isFallbackTitle: boolean;
  /** Present only for an AI-generated title with a non-empty value. */
  titleLabel?: '自動タイトル';
  startedAt: number;
  endedAt: number;
  durationMs: number;
  turnCount: number;
  lastLine: string;
  languageLabels: string[];
}

export interface ConversationTurnLabels {
  speaker: '自分' | '相手' | '話者';
  /** `日本語`, `英語`, the raw BCP-47-ish value, or `言語不明`. */
  originalLanguage: string;
  translatedLanguage: string;
}

const TIME = new Intl.DateTimeFormat('ja-JP', {
  timeZone: CONVERSATION_TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const LANGUAGE_LABELS = new Map<string, string>([
  ['ja', '日本語'],
  ['en', '英語'],
]);

function nonBlank(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

/** `HH:mm` in the conference display zone, independent of the host clock. */
export function formatConversationTime(epochMs: number): string {
  return TIME.format(new Date(epochMs));
}

/** Fallback title required by T-051, for example `会話 15:02`. */
export function conversationFallbackTitle(startedAt: number): string {
  return `会話 ${formatConversationTime(startedAt)}`;
}

/** The saved title when present, otherwise the deterministic time fallback. */
export function conversationDisplayTitle(
  session: Pick<ConversationListSession, 'title' | 'startedAt'>,
): string {
  return nonBlank(session.title) ?? conversationFallbackTitle(session.startedAt);
}

/**
 * Speaker/language labels for one turn. The existing backup uses both short
 * (`en`, `ja`) and locale (`en-US`, `ja-JP`) values, so both are accepted.
 */
export function conversationTurnLabels(lang: string): ConversationTurnLabels {
  const base = lang.trim().toLowerCase().split('-')[0];
  if (base === 'ja') {
    return { speaker: '自分', originalLanguage: '日本語', translatedLanguage: '英語' };
  }
  if (base === 'en') {
    return { speaker: '相手', originalLanguage: '英語', translatedLanguage: '日本語' };
  }
  return {
    speaker: '話者',
    originalLanguage: nonBlank(lang) ?? '言語不明',
    translatedLanguage: '翻訳',
  };
}

export function conversationLanguageLabel(lang: string): string {
  const base = lang.trim().toLowerCase().split('-')[0];
  return LANGUAGE_LABELS.get(base) ?? nonBlank(lang) ?? '言語不明';
}

function lastLineOf(items: readonly ConvItem[]): string {
  for (let index = items.length - 1; index >= 0; index--) {
    const original = nonBlank(items[index].original);
    if (original) return original;
    const translated = nonBlank(items[index].translated);
    if (translated) return translated;
  }
  return '';
}

function copySession(session: ConvSession): ConversationListSession {
  const turns = session.items.map((item, index) => ({
    index,
    at: item.at,
    lang: item.lang,
    original: item.original,
    translated: item.translated,
  }));
  const title = nonBlank(session.title);
  return {
    id: session.id,
    startedAt: session.startedAt,
    endedAt: session.endedAt,
    durationMs: Math.max(0, session.endedAt - session.startedAt),
    ...(title !== undefined ? { title } : {}),
    ...(session.titleSource ? { titleSource: session.titleSource } : {}),
    langs: [...session.langs],
    turnCount: turns.length,
    lastLine: lastLineOf(session.items),
    turns,
  };
}

/** Build the newest-first saved-session list from validated backup data. */
export function buildConversationViewModel(
  backup: Pick<BackupReadResult, 'convSessions'>,
): ConversationViewModel {
  const sessions = backup.convSessions.map(copySession);
  sessions.sort(
    (a, b) => b.startedAt - a.startedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  return { sessions };
}

/**
 * Title/metadata summary with the T-051 fallbacks. AI titles are explicitly
 * marked `自動タイトル`; an untitled session is `会話 HH:mm`.
 */
export function summarizeConversation(
  session: Pick<
    ConversationListSession,
    | 'title'
    | 'titleSource'
    | 'startedAt'
    | 'endedAt'
    | 'durationMs'
    | 'turnCount'
    | 'lastLine'
    | 'langs'
  >,
): ConversationSummary {
  const title = nonBlank(session.title);
  return {
    title: title ?? conversationFallbackTitle(session.startedAt),
    isFallbackTitle: title === undefined,
    ...(title !== undefined && session.titleSource === 'ai'
      ? { titleLabel: '自動タイトル' as const }
      : {}),
    startedAt: session.startedAt,
    endedAt: session.endedAt,
    durationMs: Math.max(0, session.durationMs),
    turnCount: session.turnCount,
    lastLine: session.lastLine,
    languageLabels: [...new Set(session.langs.map(conversationLanguageLabel))],
  };
}

function searchText(session: ConversationListSession): string {
  const parts = [conversationDisplayTitle(session)];
  for (const turn of session.turns) parts.push(turn.original, turn.translated);
  return parts.join('\n').toLocaleLowerCase();
}

/**
 * Case-insensitive client-side filter over title and both sides of every
 * turn. Empty/whitespace queries keep all sessions; the input is not mutated.
 */
export function filterConversations(
  sessions: readonly ConversationListSession[],
  query: string,
): ConversationListSession[] {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return [...sessions];
  return sessions.filter((session) => searchText(session).includes(needle));
}

/** Number of turns left after showing `visibleCount` of `turnCount`. */
export function remainingTurns(turnCount: number, visibleCount: number): number {
  return Math.max(0, turnCount - Math.max(0, visibleCount));
}