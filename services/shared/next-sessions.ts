/**
 * Deterministic next-session recommendations from a saved captions run (T-054).
 *
 * This module is pure: no DOM, network, storage, AWS, clock, or fixture write
 * dependency. The caller supplies the English caption lines, the synthetic
 * session catalog, the fixture clock, and the local plan state. Everything is
 * rule-only: keywords are extracted from the English lines, candidate
 * sessions in the next three days are scored against those keywords, and a
 * small diversity pass prefers different tracks.
 *
 * A pick's quote is always copied verbatim from an input English line; a
 * candidate without a matching line is never returned. The local plan store
 * is in-memory plus an injected key/value storage (the browser passes
 * localStorage), keyed by the synthetic user. It never mutates the catalog or
 * fixture data.
 */

import type { CaptionLine } from './types.js';
import type { TimelineSessionInput } from './timeline-view-model.js';

export const NEXT_SESSION_RULE_LABEL = 'ルールベース（AI・AWS 不使用）';
export const CAPTION_ANALYSIS_NOTICE = '英語の字幕だけを端末内で解析します';
export const NEXT_SESSION_WINDOW_DAYS = 3;
export const NEXT_SESSION_WINDOW_MS = NEXT_SESSION_WINDOW_DAYS * 24 * 60 * 60 * 1000;
export const MAX_NEXT_SESSION_PICKS = 6;
export const MIN_ENGLISH_LINES = 3;
export const MIN_ENGLISH_CHARS = 80;
export const SYNTHETIC_PLAN_USER_ID = 'synthetic-user-001';
export const NEXT_SESSION_PLAN_STORAGE_KEY = 'reinvent-next:next-session-plan:v1';

/** Common words that do not describe a session topic. */
const STOP_WORDS = new Set([
  'a', 'about', 'after', 'again', 'against', 'all', 'also', 'am', 'an', 'and',
  'any', 'are', 'as', 'at', 'be', 'because', 'been', 'before', 'being',
  'below', 'between', 'both', 'but', 'by', 'can', 'cannot', 'could', 'did',
  'do', 'does', 'doing', 'done', 'down', 'during', 'each', 'either', 'else',
  'enjoy', 'even', 'every', 'fast', 'few', 'for', 'from', 'further', 'get',
  'gets', 'give', 'given', 'go', 'goes', 'going', 'had', 'has', 'have',
  'having', 'he', 'help', 'helps', 'her', 'here', 'hers', 'him', 'his',
  'how', 'i', 'if', 'in', 'into', 'is', 'it', 'its', 'itself', 'just',
  'keep', 'keeps', 'let', 'like', 'lite', 'look', 'looks', 'made', 'make',
  'makes', 'many', 'may', 'me', 'might', 'more', 'most', 'much', 'must',
  'my', 'no', 'nor', 'not', 'now', 'of', 'off', 'on', 'once', 'one',
  'only', 'or', 'other', 'our', 'ours', 'out', 'over', 'own', 'please',
  're', 'rest', 'run', 'runs', 'same', 'see', 'she', 'should', 'simple',
  'small', 'so', 'some', 'start', 'starts', 'state', 'still', 'such',
  'take', 'talk', 'talks', 'than', 'thank', 'thanks', 'that', 'the',
  'their', 'theirs', 'them', 'then', 'there', 'these', 'they', 'this',
  'those', 'through', 'to', 'too', 'under', 'until', 'up', 'us', 'use',
  'used', 'uses', 'using', 'very', 'was', 'we', 'welcome', 'were', 'what',
  'when', 'where', 'which', 'while', 'who', 'why', 'will', 'with', 'would',
  'you', 'your', 'yours', 'listening', 'session', 'sessions', 'example',
  'examples', 'today', 'day', 'days', 'built', 'build', 'building',
  'invent', 'aws', 'nova2',
]);

const TERM_ALIASES: Record<string, string> = {
  agent: 'agent',
  agents: 'agent',
  agentic: 'agent',
  architectures: 'architecture',
  deploy: 'deploy',
  deployed: 'deploy',
  deploying: 'deploy',
  deployment: 'deploy',
  gateways: 'gateway',
  identities: 'identity',
  runtime: 'runtime',
  runtimes: 'runtime',
  secure: 'security',
  secured: 'security',
  security: 'security',
};

const TOKEN_PATTERN = /[a-z][a-z0-9+#-]*/g;

/** Normalize one English token so simple plurals/variants match. */
export function normalizeTerm(value: string): string {
  const token = value.toLowerCase().replace(/^[^a-z0-9+#-]+|[^a-z0-9+#-]+$/g, '');
  return TERM_ALIASES[token] ?? token;
}

/** Tokenize English text into normalized, non-empty lowercase terms. */
export function tokenizeEnglish(text: string): string[] {
  const matches = text.toLowerCase().match(TOKEN_PATTERN) ?? [];
  return matches.map(normalizeTerm).filter(Boolean);
}

/**
 * Pick informative English terms from the captions run. Terms are unique,
 * stop-words and generic verbs are removed, and the most frequent terms come
 * first (ties keep first appearance). `limit` defaults to 12.
 */
export function extractInformativeTerms(
  lines: readonly Pick<CaptionLine, 'en'>[] | readonly string[],
  limit = 12,
): string[] {
  const counts = new Map<string, { count: number; first: number }>();
  let position = 0;
  for (const line of lines) {
    const text = typeof line === 'string' ? line : line.en;
    for (const token of tokenizeEnglish(text)) {
      if (STOP_WORDS.has(token)) continue;
      if (token.length < 2) continue;
      const current = counts.get(token);
      if (current) current.count += 1;
      else counts.set(token, { count: 1, first: position });
      position += 1;
    }
  }
  return [...counts.entries()]
    .sort((a, b) => b[1].count - a[1].count || a[1].first - b[1].first)
    .slice(0, Math.max(0, Math.floor(limit)))
    .map(([term]) => term);
}

export interface CaptionTextStats {
  lineCount: number;
  charCount: number;
}

/** Count only non-empty English lines/characters; Japanese lines are ignored. */
export function captionTextStats(
  lines: readonly Pick<CaptionLine, 'en'>[],
): CaptionTextStats {
  const english = lines.map((line) => line.en.trim()).filter(Boolean);
  return {
    lineCount: english.length,
    charCount: english.reduce((sum, line) => sum + line.length, 0),
  };
}

/** The UI enables the recommendation button only when this returns true. */
export function hasEnoughCaptionText(
  lines: readonly Pick<CaptionLine, 'en'>[],
): boolean {
  const stats = captionTextStats(lines);
  return stats.lineCount >= MIN_ENGLISH_LINES && stats.charCount >= MIN_ENGLISH_CHARS;
}

function normalized(value: string | undefined): string {
  return (value ?? '').trim().toLowerCase();
}

export function isKeynoteSession(session: TimelineSessionInput): boolean {
  return (
    normalized(session.format) === 'keynote' ||
    normalized(session.typeLabel) === 'keynote' ||
    /^key\d/i.test(session.code ?? '')
  );
}

export function isExpoSession(session: TimelineSessionInput): boolean {
  return (
    normalized(session.format) === 'expo' ||
    normalized(session.typeLabel) === 'expo' ||
    /^expo/i.test(session.code ?? '')
  );
}

export function isResidentSession(session: TimelineSessionInput): boolean {
  return session.resident === true;
}

export function isPartySession(session: TimelineSessionInput): boolean {
  const format = normalized(session.format);
  const type = normalized(session.typeLabel);
  return (
    format === 'party' ||
    format === 'social' ||
    type === 'party' ||
    type === 'social' ||
    /\b(party|social|reception|mixer)\b/i.test(session.title)
  );
}

export function isExcludedFromRecommendations(session: TimelineSessionInput): boolean {
  return (
    isKeynoteSession(session) ||
    isExpoSession(session) ||
    isResidentSession(session) ||
    isPartySession(session)
  );
}

export interface QuoteMatch {
  quote: string;
  lineIndex: number;
}

/**
 * Find a real quote for the matched terms. The line with the most matched
 * terms wins; ties keep the earliest line. The returned quote is exactly the
 * input line's `en` string, never a generated sentence.
 */
export function findQuoteForTerms(
  lines: readonly Pick<CaptionLine, 'en'>[],
  terms: readonly string[],
): QuoteMatch | undefined {
  const wanted = new Set(terms);
  if (wanted.size === 0) return undefined;
  let best: { quote: string; lineIndex: number; hits: number } | undefined;
  lines.forEach((line, lineIndex) => {
    const tokens = new Set(tokenizeEnglish(line.en));
    let hits = 0;
    for (const term of wanted) if (tokens.has(term)) hits += 1;
    if (hits === 0) return;
    if (!best || hits > best.hits) best = { quote: line.en, lineIndex, hits };
  });
  return best ? { quote: best.quote, lineIndex: best.lineIndex } : undefined;
}

interface WeightedTerms {
  weights: Map<string, number>;
}

function addWeightedTokens(target: Map<string, number>, text: string | undefined, weight: number) {
  if (!text) return;
  for (const token of tokenizeEnglish(text)) {
    if (STOP_WORDS.has(token)) continue;
    const current = target.get(token) ?? 0;
    if (weight > current) target.set(token, weight);
  }
}

function sessionTerms(session: TimelineSessionInput): WeightedTerms {
  const weights = new Map<string, number>();
  addWeightedTokens(weights, session.title, 3);
  addWeightedTokens(weights, session.titleJa, 3);
  for (const topic of session.topics ?? []) addWeightedTokens(weights, topic, 4);
  addWeightedTokens(weights, session.trackJa, 2);
  addWeightedTokens(weights, session.trackId, 2);
  addWeightedTokens(weights, session.typeLabel, 1);
  addWeightedTokens(weights, session.format, 1);
  addWeightedTokens(weights, session.formatLabel, 1);
  addWeightedTokens(weights, session.code, 1);
  addWeightedTokens(weights, session.levelLabel, 1);
  addWeightedTokens(weights, session.venue, 1);
  addWeightedTokens(weights, session.room, 1);
  return { weights };
}

export interface SessionScore {
  score: number;
  matchedTerms: string[];
}

/** Score one session by the extracted caption terms. No AI involved. */
export function scoreSession(
  session: TimelineSessionInput,
  terms: readonly string[],
): SessionScore {
  const { weights } = sessionTerms(session);
  let score = 0;
  const matchedTerms: string[] = [];
  for (const term of terms) {
    const weight = weights.get(term);
    if (!weight) continue;
    score += weight;
    matchedTerms.push(term);
  }
  return { score, matchedTerms };
}

export interface NextSessionPick {
  id: string;
  code?: string;
  title: string;
  titleJa?: string;
  start: number;
  end: number;
  trackId?: string;
  track?: string;
  level?: number;
  levelLabel?: string;
  format?: string;
  formatLabel?: string;
  venue?: string;
  room?: string;
  score: number;
  matchedTerms: string[];
  reason: string;
  quote: string;
  quoteLineIndex: number;
  overlapsPlan: boolean;
  warning?: string;
}

export interface AlreadyPlannedSession {
  id: string;
  code?: string;
  title: string;
  titleJa?: string;
  start: number;
  end: number;
  trackId?: string;
  track?: string;
  levelLabel?: string;
  formatLabel?: string;
  venue?: string;
  room?: string;
  source: 'fixture' | 'plan';
}

export interface NextSessionRecommendation {
  ruleLabel: string;
  now: number;
  windowDays: number;
  keynote?: {
    id: string;
    code?: string;
    title: string;
    titleJa?: string;
  };
  terms: string[];
  picks: NextSessionPick[];
  alreadyPlanned: AlreadyPlannedSession[];
  /** Not-started sessions in the next three days, before rule exclusions. */
  upcomingSessions: number;
  /** Candidates left after exclusions and code dedupe. */
  candidateCount: number;
}

export interface RecommendNextSessionsInput {
  lines: readonly CaptionLine[];
  sessions: readonly TimelineSessionInput[];
  now: number;
  plan?: NextSessionPlanState;
  windowMs?: number;
  limit?: number;
}

function compareText(a: string | undefined, b: string | undefined): number {
  const left = a ?? '';
  const right = b ?? '';
  return left < right ? -1 : left > right ? 1 : 0;
}

interface ScoredCandidate {
  session: TimelineSessionInput;
  score: number;
  matchedTerms: string[];
  quote: string;
  quoteLineIndex: number;
  overlapsPlan: boolean;
}

function compareScored(a: ScoredCandidate, b: ScoredCandidate): number {
  return (
    b.score - a.score ||
    a.session.start - b.session.start ||
    compareText(a.session.code, b.session.code) ||
    compareText(a.session.id, b.session.id)
  );
}

function codeKey(session: Pick<TimelineSessionInput, 'id' | 'code'>): string {
  return (session.code?.trim() || session.id).toLowerCase();
}

function sessionTrack(session: TimelineSessionInput): string | undefined {
  return session.trackId || session.trackJa || undefined;
}

function sessionTrackLabel(session: TimelineSessionInput): string | undefined {
  return session.trackJa || session.trackId || undefined;
}

function sessionFormatLabel(session: TimelineSessionInput): string | undefined {
  return session.formatLabel || session.format || session.typeLabel || undefined;
}

function toPlanned(
  session: TimelineSessionInput,
  source: 'fixture' | 'plan',
): AlreadyPlannedSession {
  return {
    id: session.id,
    code: session.code,
    title: session.title,
    titleJa: session.titleJa,
    start: session.start,
    end: session.end,
    trackId: session.trackId,
    track: sessionTrackLabel(session),
    levelLabel: session.levelLabel ?? (session.level !== undefined ? String(session.level) : undefined),
    formatLabel: sessionFormatLabel(session),
    venue: session.venue,
    room: session.room,
    source,
  };
}

function planEntryToSession(entry: PlanSessionSnapshot): TimelineSessionInput {
  return {
    id: entry.id,
    title: entry.title,
    titleJa: entry.titleJa,
    code: entry.code,
    start: entry.start,
    end: entry.end,
    trackId: entry.trackId,
    trackJa: entry.track,
    levelLabel: entry.levelLabel,
    formatLabel: entry.formatLabel,
    venue: entry.venue,
    room: entry.room,
  };
}

/**
 * Recommend up to six sessions from the captions run's English lines.
 *
 * - Only sessions that start within the next three days and have not started
 *   are considered.
 * - Keynotes, expo/resident rows, parties, already-planned sessions, and
 *   skipped sessions are excluded before scoring.
 * - Duplicate codes are collapsed to one candidate.
 * - A track-diversity bonus is applied while ranking.
 * - Candidates overlapping the current plan stay in the list with a warning.
 */
export function recommendNextSessions(
  input: RecommendNextSessionsInput,
): NextSessionRecommendation {
  const windowMs = input.windowMs ?? NEXT_SESSION_WINDOW_MS;
  const limit = Math.max(0, Math.floor(input.limit ?? MAX_NEXT_SESSION_PICKS));
  const now = input.now;
  const plan = input.plan;
  const terms = extractInformativeTerms(input.lines);
  const skipped = new Set((plan?.skipped ?? []).map((value) => value.toLowerCase()));

  const fixturePlanned = input.sessions.filter((session) => session.status === 'planned');
  const planEntries = plan?.added ?? [];
  const plannedIds = new Set<string>();
  const plannedCodes = new Set<string>();
  const planIntervals: { start: number; end: number }[] = [];
  const alreadyPlanned: AlreadyPlannedSession[] = [];

  for (const session of fixturePlanned) {
    plannedIds.add(session.id.toLowerCase());
    if (session.code) plannedCodes.add(session.code.toLowerCase());
    planIntervals.push({ start: session.start, end: session.end });
    alreadyPlanned.push(toPlanned(session, 'fixture'));
  }
  for (const entry of planEntries) {
    if (plannedIds.has(entry.id.toLowerCase())) continue;
    plannedIds.add(entry.id.toLowerCase());
    if (entry.code) plannedCodes.add(entry.code.toLowerCase());
    planIntervals.push({ start: entry.start, end: entry.end });
    alreadyPlanned.push(toPlanned(planEntryToSession(entry), 'plan'));
  }
  alreadyPlanned.sort(
    (a, b) => a.start - b.start || compareText(a.id, b.id),
  );

  const inWindow = (session: TimelineSessionInput) =>
    Number.isFinite(session.start) &&
    Number.isFinite(session.end) &&
    session.end > session.start &&
    session.start > now &&
    session.start <= now + windowMs;

  const upcomingSessions = input.sessions.filter(inWindow).length;

  const scored: ScoredCandidate[] = [];
  for (const session of input.sessions) {
    if (!inWindow(session)) continue;
    if (isExcludedFromRecommendations(session)) continue;
    if (session.status === 'planned') continue;
    if (plannedIds.has(session.id.toLowerCase())) continue;
    if (session.code && plannedCodes.has(session.code.toLowerCase())) continue;
    if (skipped.has(session.id.toLowerCase())) continue;
    if (session.code && skipped.has(session.code.toLowerCase())) continue;

    const { score, matchedTerms } = scoreSession(session, terms);
    if (score <= 0 || matchedTerms.length === 0) continue;
    const quote = findQuoteForTerms(input.lines, matchedTerms);
    // No real line means no pick. This makes invented quotes impossible.
    if (!quote) continue;
    const overlapsPlan = planIntervals.some(
      (interval) => session.start < interval.end && session.end > interval.start,
    );
    scored.push({
      session,
      score,
      matchedTerms,
      quote: quote.quote,
      quoteLineIndex: quote.lineIndex,
      overlapsPlan,
    });
  }

  // Dedupe by code (or id when code is absent) before ranking.
  const deduped = new Map<string, ScoredCandidate>();
  for (const candidate of scored) {
    const key = codeKey(candidate.session);
    const existing = deduped.get(key);
    if (!existing || compareScored(candidate, existing) < 0) deduped.set(key, candidate);
  }

  const remaining = [...deduped.values()].sort(compareScored);
  const picks: NextSessionPick[] = [];
  const usedTracks = new Set<string>();
  while (remaining.length > 0 && picks.length < limit) {
    let bestIndex = 0;
    let bestAdjusted = Number.NEGATIVE_INFINITY;
    for (let index = 0; index < remaining.length; index += 1) {
      const candidate = remaining[index];
      const track = sessionTrack(candidate.session);
      const diversityBonus = track && !usedTracks.has(track) ? 2 : 0;
      const adjusted = candidate.score + diversityBonus;
      if (
        adjusted > bestAdjusted ||
        (adjusted === bestAdjusted && compareScored(candidate, remaining[bestIndex]) < 0)
      ) {
        bestAdjusted = adjusted;
        bestIndex = index;
      }
    }
    const [chosen] = remaining.splice(bestIndex, 1);
    const track = sessionTrack(chosen.session);
    if (track) usedTracks.add(track);
    const trackLabel = sessionTrackLabel(chosen.session);
    const reasonTerms = chosen.matchedTerms.slice(0, 3);
    const reason = `字幕の「${reasonTerms.join('」「')}」に一致する${
      trackLabel ? `${trackLabel}の` : ''
    }セッションです。`;
    picks.push({
      id: chosen.session.id,
      code: chosen.session.code,
      title: chosen.session.title,
      titleJa: chosen.session.titleJa,
      start: chosen.session.start,
      end: chosen.session.end,
      trackId: chosen.session.trackId,
      track: trackLabel,
      level: chosen.session.level,
      levelLabel:
        chosen.session.levelLabel ??
        (chosen.session.level !== undefined ? String(chosen.session.level) : undefined),
      format: chosen.session.format ?? chosen.session.typeLabel,
      formatLabel: sessionFormatLabel(chosen.session),
      venue: chosen.session.venue,
      room: chosen.session.room,
      score: chosen.score,
      matchedTerms: chosen.matchedTerms,
      reason,
      quote: chosen.quote,
      quoteLineIndex: chosen.quoteLineIndex,
      overlapsPlan: chosen.overlapsPlan,
      warning: chosen.overlapsPlan ? '計画と時間が重なっています' : undefined,
    });
  }

  const keynote = input.sessions.find(
    (session) => (session.code ?? '').toUpperCase() === 'KEY001',
  ) ?? input.sessions.find(isKeynoteSession);

  return {
    ruleLabel: NEXT_SESSION_RULE_LABEL,
    now,
    windowDays: Math.round(windowMs / (24 * 60 * 60 * 1000)),
    keynote: keynote
      ? {
          id: keynote.id,
          code: keynote.code,
          title: keynote.title,
          titleJa: keynote.titleJa,
        }
      : undefined,
    terms,
    picks,
    alreadyPlanned,
    upcomingSessions,
    candidateCount: deduped.size,
  };
}

// ---------------------------------------------------------------------------
// Local plan state (in-memory + injected storage, keyed by synthetic user)
// ---------------------------------------------------------------------------

export interface PlanSessionSnapshot {
  id: string;
  code?: string;
  title: string;
  titleJa?: string;
  start: number;
  end: number;
  trackId?: string;
  track?: string;
  levelLabel?: string;
  formatLabel?: string;
  venue?: string;
  room?: string;
}

export interface NextSessionPlanState {
  version: 1;
  userId: string;
  added: PlanSessionSnapshot[];
  /** Session ids or codes the user skipped for this recommendation view. */
  skipped: string[];
}

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export function nextSessionPlanStorageKey(userId = SYNTHETIC_PLAN_USER_ID): string {
  return `${NEXT_SESSION_PLAN_STORAGE_KEY}:${userId}`;
}

function emptyPlan(userId: string): NextSessionPlanState {
  return { version: 1, userId, added: [], skipped: [] };
}

function clonePlan(state: NextSessionPlanState): NextSessionPlanState {
  return {
    version: 1,
    userId: state.userId,
    added: state.added.map((entry) => ({ ...entry })),
    skipped: [...state.skipped],
  };
}

function finiteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

function normalizePlanEntry(value: unknown): PlanSessionSnapshot | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const row = value as Record<string, unknown>;
  const id = text(row.id);
  const title = text(row.title);
  if (!id || !title || !finiteNumber(row.start) || !finiteNumber(row.end)) return undefined;
  return {
    id,
    code: text(row.code),
    title,
    titleJa: text(row.titleJa),
    start: row.start,
    end: row.end,
    trackId: text(row.trackId),
    track: text(row.track),
    levelLabel: text(row.levelLabel),
    formatLabel: text(row.formatLabel),
    venue: text(row.venue),
    room: text(row.room),
  };
}

function normalizePlanState(value: unknown, userId: string): NextSessionPlanState {
  if (!value || typeof value !== 'object') return emptyPlan(userId);
  const row = value as Record<string, unknown>;
  if (row.version !== 1 || row.userId !== userId) return emptyPlan(userId);
  const added = Array.isArray(row.added)
    ? row.added
        .map(normalizePlanEntry)
        .filter((entry): entry is PlanSessionSnapshot => entry !== undefined)
    : [];
  const skipped = Array.isArray(row.skipped)
    ? row.skipped.filter((entry): entry is string => typeof entry === 'string' && !!entry)
    : [];
  return { version: 1, userId, added, skipped };
}

export interface PlanSessionSource {
  id: string;
  code?: string;
  title: string;
  titleJa?: string;
  start: number;
  end: number;
  trackId?: string;
  trackJa?: string;
  track?: string;
  levelLabel?: string;
  level?: number;
  formatLabel?: string;
  format?: string;
  typeLabel?: string;
  venue?: string;
  room?: string;
}

/** Create a plan snapshot from a catalog row or recommendation pick. */
export function toPlanSessionSnapshot(
  session: PlanSessionSource,
): PlanSessionSnapshot {
  return {
    id: session.id,
    code: session.code,
    title: session.title,
    titleJa: session.titleJa,
    start: session.start,
    end: session.end,
    trackId: session.trackId,
    track: session.trackJa ?? session.track ?? session.trackId,
    levelLabel:
      session.levelLabel ?? (session.level !== undefined ? String(session.level) : undefined),
    formatLabel: session.formatLabel ?? session.format ?? session.typeLabel,
    venue: session.venue,
    room: session.room,
  };
}

/**
 * In-memory plan state mirrored to an injected key/value storage. The
 * storage key includes the synthetic user id. Storage failures are swallowed
 * so private/quota-limited browser contexts still keep an in-memory plan.
 */
export class NextSessionPlanStore {
  private readonly storage: KeyValueStorage | null;
  private readonly userId: string;
  private state: NextSessionPlanState;

  constructor(
    options: { storage?: KeyValueStorage | null; userId?: string } = {},
  ) {
    this.storage = options.storage ?? null;
    this.userId = options.userId ?? SYNTHETIC_PLAN_USER_ID;
    this.state = this.load();
  }

  get storageKey(): string {
    return nextSessionPlanStorageKey(this.userId);
  }

  getState(): NextSessionPlanState {
    return clonePlan(this.state);
  }

  has(idOrCode: string): boolean {
    const key = idOrCode.toLowerCase();
    return this.state.added.some(
      (entry) => entry.id.toLowerCase() === key || (entry.code ?? '').toLowerCase() === key,
    );
  }

  isSkipped(idOrCode: string): boolean {
    const key = idOrCode.toLowerCase();
    return this.state.skipped.some((entry) => entry.toLowerCase() === key);
  }

  add(session: PlanSessionSnapshot): NextSessionPlanState {
    if (this.has(session.id) || (session.code && this.has(session.code))) {
      return this.getState();
    }
    const entry = normalizePlanEntry(session);
    if (!entry) return this.getState();
    this.state = {
      ...this.state,
      added: [...this.state.added, entry],
    };
    this.persist();
    return this.getState();
  }

  remove(idOrCode: string): NextSessionPlanState {
    const key = idOrCode.toLowerCase();
    this.state = {
      ...this.state,
      added: this.state.added.filter(
        (entry) =>
          entry.id.toLowerCase() !== key && (entry.code ?? '').toLowerCase() !== key,
      ),
    };
    this.persist();
    return this.getState();
  }

  skip(idOrCode: string): NextSessionPlanState {
    const key = idOrCode.toLowerCase();
    this.state = {
      ...this.state,
      added: this.state.added.filter(
        (entry) =>
          entry.id.toLowerCase() !== key && (entry.code ?? '').toLowerCase() !== key,
      ),
      skipped: this.state.skipped.includes(key)
        ? this.state.skipped
        : [...this.state.skipped, key],
    };
    this.persist();
    return this.getState();
  }

  clear(): NextSessionPlanState {
    this.state = emptyPlan(this.userId);
    this.persist();
    return this.getState();
  }

  private load(): NextSessionPlanState {
    if (!this.storage) return emptyPlan(this.userId);
    try {
      const raw = this.storage.getItem(this.storageKey);
      if (!raw) return emptyPlan(this.userId);
      return normalizePlanState(JSON.parse(raw), this.userId);
    } catch {
      return emptyPlan(this.userId);
    }
  }

  private persist(): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(this.storageKey, JSON.stringify(this.state));
    } catch {
      // In-memory state remains usable when storage is unavailable.
    }
  }
}