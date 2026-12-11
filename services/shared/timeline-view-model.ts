/**
 * Pure view-model for the owner's day timeline (T-050).
 *
 * Input is a `BackupReadResult` from `backup-reader.ts` plus an optional
 * synthetic catalog supplement. The backup format has no session catalog or
 * place-name table, so a purpose-built fixture supplies those two reference
 * lists; all personal rows (memos, photos, captions, manual stays, trash and
 * overrides) come through the reader.
 *
 * The module has no DOM, network, storage, AWS, or clock dependency. It never
 * mutates the reader output. Hidden rows and trashed entries are excluded
 * before grouping/sorting. Photo groups follow the old app's documented
 * rules: session photos first, then unattached bursts (same place, 10 minute
 * gap, 60 minute maximum span, one Las Vegas day), with the cover photo first.
 */

import type {
  BackupReadResult,
  CaptionsOpData,
  CaptionText,
  Entry,
  TimelineFix,
  TimelineOverride,
} from './types.js';

export const TIMELINE_TIME_ZONE = 'America/Los_Angeles';
export const PHOTO_BURST_GAP_MS = 10 * 60_000;
export const PHOTO_BURST_MAX_SPAN_MS = 60 * 60_000;
const PHOTO_SPAN_MS = 60_000;
const FIX_NEAR_MS = 15 * 60_000;

export type TimelineStatus = 'confirmed' | 'planned' | 'inferred';
export type TimelineKind = 'session' | 'memo' | 'photo' | 'caption' | 'stay' | 'move';
export type TimeSource = 'manual' | 'takenAt' | 'at' | 'fixture';

/** Reference data that is not part of the old backup schema. */
export interface TimelineSessionInput {
  id: string;
  title: string;
  titleJa?: string;
  code?: string;
  typeLabel?: string;
  /** Catalog format (keynote/session/breakout/workshop/chalk-talk/expo/social). */
  format?: string;
  formatLabel?: string;
  /** Resident/all-day rows such as an expo are never recommendations. */
  resident?: boolean;
  /** Extra topic words used by the deterministic next-session rules. */
  topics?: string[];
  level?: number;
  levelLabel?: string;
  trackId?: string;
  trackJa?: string;
  venueId?: string;
  /** Display name for the venue; the old backup only stores a venue id. */
  venue?: string;
  room?: string;
  start: number;
  end: number;
  status?: TimelineStatus;
}

export interface TimelineVisitInput {
  id: string;
  kind: 'stay' | 'move';
  start: number;
  end: number;
  placeId?: string;
  placeName: string;
  fromPlaceName?: string;
  status?: TimelineStatus;
}

export interface TimelineSupplement {
  /** Days to offer in the selector, including days with no records. */
  days?: string[];
  /** placeId -> display name. */
  places?: Record<string, string>;
  /** Session catalog rows (the backup reader deliberately ignores `events`). */
  sessions?: TimelineSessionInput[];
  /** Optional explicit place rows. When present, fix-derived rows are skipped. */
  visits?: TimelineVisitInput[];
  /** Fixture-only image data URLs keyed by entry id. Ignored by the view-model. */
  photoImages?: Record<string, string>;
}

export interface TimelinePhoto {
  /** Stable row id (`entry:<id>`). */
  id: string;
  /** Raw backup entry id, used by the fixture image resolver. */
  entryId: string;
  blobKey?: string;
  type: string;
  alt: string;
  caption?: string;
  start: number;
  end: number;
  cover: boolean;
}

export interface TimelineSessionDetails {
  title: string;
  code?: string;
  typeLabel?: string;
  levelLabel?: string;
  track?: string;
  venue?: string;
  room?: string;
}

export interface TimelineRow {
  id: string;
  kind: TimelineKind;
  start: number;
  end: number;
  status: TimelineStatus;
  title: string;
  excerpt?: string;
  placeId?: string;
  placeName?: string;
  edited?: boolean;
  timeSource: TimeSource;
  sessionId?: string;
  session?: TimelineSessionDetails;
  /** Photo rows only; cover first for groups. */
  photos?: TimelinePhoto[];
  photoCount?: number;
  coverPhotoId?: string;
  /** Caption summary details, when the fixture/reader has them. */
  summaryPoints?: string[];
  summaryNotes?: string[];
}

export interface TimelineDay {
  /** Las Vegas calendar day, YYYY-MM-DD. */
  key: string;
  label: string;
  rows: TimelineRow[];
}

export interface TimelineViewModel {
  timeZone: typeof TIMELINE_TIME_ZONE;
  days: TimelineDay[];
}

const DAY_PARTS = new Intl.DateTimeFormat('en-US', {
  timeZone: TIMELINE_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const WEEKDAY = new Intl.DateTimeFormat('ja-JP', {
  timeZone: TIMELINE_TIME_ZONE,
  weekday: 'short',
});

export function timelineDayKey(epochMs: number): string {
  const parts = DAY_PARTS.formatToParts(new Date(epochMs));
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function timelineDayLabel(dayKey: string): string {
  const [year, month, day] = dayKey.split('-').map(Number);
  if (!year || !month || !day) return dayKey;
  // Noon UTC keeps the weekday lookup away from a timezone boundary.
  const weekday = WEEKDAY.format(new Date(Date.UTC(year, month - 1, day, 12)));
  return `${month}月${day}日(${weekday})`;
}

export interface EffectiveTime {
  start: number;
  end: number;
  source: TimeSource;
}

/**
 * Manual time edit wins over EXIF `takenAt`, which wins over import `at`.
 * The old app applies this once so sorting, day grouping and photo grouping
 * all use the same value.
 */
export function effectiveEntryTime(
  entry: Pick<Entry, 'at' | 'takenAt'>,
  override?: Pick<TimelineOverride, 'start' | 'end'>,
): EffectiveTime {
  if (override?.start !== undefined) {
    return {
      start: override.start,
      end: Math.max(override.end ?? override.start, override.start),
      source: 'manual',
    };
  }
  if (entry.takenAt !== undefined && Number.isFinite(entry.takenAt)) {
    return {
      start: entry.takenAt,
      end: Math.max(override?.end ?? entry.takenAt, entry.takenAt),
      source: 'takenAt',
    };
  }
  return {
    start: entry.at,
    end: Math.max(override?.end ?? entry.at, entry.at),
    source: 'at',
  };
}

const RANK: Record<TimelineKind, number> = {
  session: 0,
  stay: 1,
  move: 2,
  memo: 3,
  caption: 4,
  photo: 5,
};

function compareRows(a: TimelineRow, b: TimelineRow): number {
  return a.start - b.start || RANK[a.kind] - RANK[b.kind] || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

function nearestPlaceId(fixes: TimelineFix[], ts: number): string | undefined {
  let best: TimelineFix | undefined;
  for (const fix of fixes) {
    if (!fix.placeId) continue;
    if (Math.abs(fix.ts - ts) > FIX_NEAR_MS) continue;
    if (!best || Math.abs(fix.ts - ts) < Math.abs(best.ts - ts)) best = fix;
  }
  return best?.placeId;
}

interface PlaceRun {
  placeId?: string;
  start: number;
  end: number;
}

/**
 * Small read-only stay/move derivation for the synthetic/reference data.
 * It groups consecutive fixes at the same place and creates a move between
 * different places. It is intentionally simpler than the old app's stay
 * inference; a manual stay remains the authoritative way to record a visit.
 */
function derivePlaceRows(
  fixes: TimelineFix[],
  placeName: (id?: string) => string | undefined,
): TimelineRow[] {
  const sorted = [...fixes].sort((a, b) => a.ts - b.ts);
  const runs: PlaceRun[] = [];
  for (const fix of sorted) {
    const last = runs[runs.length - 1];
    if (last && last.placeId === fix.placeId) {
      last.end = Math.max(last.end, fix.ts);
    } else {
      runs.push({ placeId: fix.placeId, start: fix.ts, end: fix.ts });
    }
  }

  const rows: TimelineRow[] = [];
  for (const run of runs) {
    if (run.end <= run.start) continue;
    const name = placeName(run.placeId) ?? run.placeId ?? '会場外';
    rows.push({
      id: `stay:${run.start}`,
      kind: 'stay',
      start: run.start,
      end: run.end,
      status: 'confirmed',
      title: name,
      placeId: run.placeId,
      placeName: name,
      timeSource: 'at',
    });
  }
  for (let i = 1; i < runs.length; i++) {
    const from = runs[i - 1];
    const to = runs[i];
    if (from.placeId === to.placeId || to.start <= from.end) continue;
    const fromName = placeName(from.placeId) ?? from.placeId ?? '会場外';
    const toName = placeName(to.placeId) ?? to.placeId ?? '会場外';
    rows.push({
      id: `move:${from.end}`,
      kind: 'move',
      start: from.end,
      end: to.start,
      status: 'confirmed',
      title: `${fromName} から ${toName} へ移動`,
      placeId: to.placeId,
      placeName: toName,
      timeSource: 'at',
    });
  }
  return rows;
}

interface PhotoCandidate {
  photo: TimelinePhoto;
  override?: TimelineOverride;
  placeId?: string;
}

function makePhotoRow(
  members: PhotoCandidate[],
  key: string,
  sessionId?: string,
  placeName?: (id?: string) => string | undefined,
): TimelineRow {
  const byTime = [...members].sort(
    (a, b) => a.photo.start - b.photo.start || (a.photo.id < b.photo.id ? -1 : 1),
  );
  const cover = byTime.find((member) => member.photo.cover) ?? byTime[0];
  const ordered = [cover, ...byTime.filter((member) => member !== cover)];
  const start = byTime[0].photo.start;
  const end = byTime.reduce((max, member) => Math.max(max, member.photo.end), start);
  const count = ordered.length;
  const placeId = cover.placeId;
  return {
    id: key,
    kind: 'photo',
    start,
    end,
    status: 'confirmed',
    title: count > 1 ? `写真 ${count}枚` : cover.photo.caption || '写真',
    excerpt: cover.photo.caption,
    placeId,
    placeName: placeName?.(placeId),
    timeSource: 'at',
    sessionId,
    photos: ordered.map((member) => member.photo),
    photoCount: count,
    coverPhotoId: cover.photo.id,
  };
}

/**
 * Build day-grouped timeline rows from validated backup data. The reader
 * result is treated as immutable; every output row is a new object.
 */
export function buildTimelineViewModel(
  backup: BackupReadResult,
  supplement: TimelineSupplement = {},
): TimelineViewModel {
  const overrides = new Map(backup.timeline.overrides.map((override) => [override.id, override]));
  const trashed = new Set(backup.trash.map((row) => row.id));
  const placeName = (id?: string): string | undefined =>
    id ? supplement.places?.[id] : undefined;

  const rows: TimelineRow[] = [];

  // Sessions are reference/catalog data: the backup reader intentionally
  // drops the old `events` store, so a synthetic supplement supplies them.
  const sessions: TimelineRow[] = [];
  for (const input of supplement.sessions ?? []) {
    // Resident/all-day rows are catalog metadata for T-054, not a
    // timeline session row or a photo-attachment target.
    if (input.resident) continue;
    const override = overrides.get(input.id);
    if (override?.hidden) continue;
    const start = override?.start ?? input.start;
    const end = Math.max(override?.end ?? input.end, start);
    const title = input.titleJa || input.title;
    const row: TimelineRow = {
      id: input.id,
      kind: 'session',
      start,
      end,
      status: input.status ?? 'confirmed',
      title,
      placeId: input.venueId,
      placeName: input.venue ?? input.room,
      edited: override?.start !== undefined,
      timeSource: override?.start !== undefined ? 'manual' : 'fixture',
      session: {
        title: input.title,
        code: input.code,
        typeLabel: input.typeLabel,
        levelLabel: input.levelLabel,
        track: input.trackJa ?? input.trackId,
        venue: input.venue,
        room: input.room,
      },
    };
    sessions.push(row);
  }
  rows.push(...sessions);

  // Entries: memos and photos. `hidden` and trashed rows never reach the UI.
  const photos: PhotoCandidate[] = [];
  for (const entry of backup.entries) {
    if (trashed.has(entry.id)) continue;
    const override = overrides.get(`entry:${entry.id}`);
    if (override?.hidden) continue;
    const time = effectiveEntryTime(entry, override);
    const placeId = nearestPlaceId(backup.timeline.fixes, time.start);
    if (entry.kind === 'photo') {
      const caption = entry.caption?.trim() || undefined;
      photos.push({
        override,
        placeId,
        photo: {
          id: `entry:${entry.id}`,
          entryId: entry.id,
          blobKey: entry.photo?.$blob,
          type: entry.photo?.type ?? 'image/jpeg',
          alt: caption || '写真',
          caption,
          start: time.start,
          end: Math.max(time.end, time.start + PHOTO_SPAN_MS),
          cover: override?.cover === true,
        },
      });
    } else {
      const text = entry.text ?? '';
      const title = text.split('\n')[0].slice(0, 60) || 'メモ';
      rows.push({
        id: `entry:${entry.id}`,
        kind: 'memo',
        start: time.start,
        end: time.end,
        status: 'confirmed',
        title,
        excerpt: text,
        placeId,
        placeName: placeName(placeId),
        edited: override?.start !== undefined,
        timeSource: time.source,
      });
    }
  }

  // Attach photos to a containing session first, then group unattached
  // photos into same-place bursts. Hidden photos were removed above.
  const bySession = new Map<string, PhotoCandidate[]>();
  const loose: PhotoCandidate[] = [];
  for (const candidate of photos) {
    const override = candidate.override;
    let target: TimelineRow | undefined;
    if (override?.attachTo === null) {
      target = undefined;
    } else if (override?.attachTo) {
      target = sessions.find((session) => session.id === override.attachTo);
    } else {
      target = sessions
        .filter(
          (session) =>
            candidate.photo.start >= session.start && candidate.photo.start <= session.end,
        )
        .sort((a, b) => a.end - a.start - (b.end - b.start))[0];
    }
    if (target) {
      const list = bySession.get(target.id) ?? [];
      list.push(candidate);
      bySession.set(target.id, list);
    } else {
      loose.push(candidate);
    }
  }

  for (const [sessionId, members] of bySession) {
    if (members.length >= 2) {
      rows.push(makePhotoRow(members, `photo-group:${sessionId}`, sessionId, placeName));
    } else {
      rows.push(makePhotoRow(members, members[0].photo.id, sessionId, placeName));
    }
  }

  const looseSorted = [...loose].sort(
    (a, b) => a.photo.start - b.photo.start || (a.photo.id < b.photo.id ? -1 : 1),
  );
  let run: PhotoCandidate[] = [];
  const flush = () => {
    if (run.length === 0) return;
    rows.push(
      run.length >= 2
        ? makePhotoRow(run, `photo-group:burst:${run[0].photo.id}`, undefined, placeName)
        : makePhotoRow(run, run[0].photo.id, undefined, placeName),
    );
    run = [];
  };
  for (const candidate of looseSorted) {
    const prev = run[run.length - 1];
    if (
      prev &&
      (candidate.photo.start - prev.photo.start > PHOTO_BURST_GAP_MS ||
        candidate.placeId !== prev.placeId ||
        candidate.photo.start - run[0].photo.start > PHOTO_BURST_MAX_SPAN_MS ||
        timelineDayKey(candidate.photo.start) !== timelineDayKey(prev.photo.start))
    ) {
      flush();
    }
    run.push(candidate);
  }
  flush();

  // Manual "I was here" entries are stored as timeline overrides.
  for (const override of backup.timeline.overrides) {
    if (!override.manual || override.hidden) continue;
    const start = override.start ?? override.manual.start;
    const end = Math.max(override.end ?? override.manual.end, start);
    const name = placeName(override.manual.placeId) ?? override.manual.placeId;
    rows.push({
      id: override.id,
      kind: 'stay',
      start,
      end,
      status: 'confirmed',
      title: override.manual.title,
      excerpt: override.manual.text,
      placeId: override.manual.placeId,
      placeName: name,
      edited: override.start !== undefined,
      timeSource: override.start !== undefined ? 'manual' : 'at',
    });
  }

  // Place rows: explicit fixture visits when supplied, otherwise a simple
  // derivation from location fixes.
  const placeRows: TimelineRow[] =
    supplement.visits && supplement.visits.length > 0
      ? supplement.visits.map((visit) => ({
          id: visit.id,
          kind: visit.kind,
          start: visit.start,
          end: visit.end,
          status: visit.status ?? 'confirmed',
          title:
            visit.kind === 'move'
              ? `${visit.fromPlaceName ?? '会場外'} から ${visit.placeName} へ移動`
              : visit.placeName,
          placeId: visit.placeId,
          placeName: visit.placeName,
          timeSource: 'fixture' as const,
        }))
      : derivePlaceRows(backup.timeline.fixes, placeName);
  for (const row of placeRows) {
    const override = overrides.get(row.id);
    if (override?.hidden) continue;
    if (override?.start !== undefined || override?.end !== undefined) {
      row.start = override.start ?? row.start;
      row.end = Math.max(override.end ?? row.end, row.start);
      row.edited = true;
      row.timeSource = 'manual';
    }
    rows.push(row);
  }

  // Caption runs (operation log + saved caption text). These are separate
  // from the photo rows; T-051 will build the full captions/conversation UI.
  for (const op of backup.oplog.ops) {
    if (op.kind !== 'captions') continue;
    const override = overrides.get(`op:${op.id}`);
    if (override?.hidden) continue;
    const text: CaptionText | undefined = backup.oplog.texts.find((item) => item.id === op.id);
    const start = override?.start ?? op.at;
    const end = Math.max(override?.end ?? op.end ?? op.updatedAt, start);
    const data = op.data as CaptionsOpData;
    const firstLine = text?.lines[0];
    const excerpt =
      text?.summary?.overview || firstLine?.ja || firstLine?.en || `${data.lines} 行`;
    rows.push({
      id: `op:${op.id}`,
      kind: 'caption',
      start,
      end,
      status: op.approx ? 'inferred' : 'confirmed',
      title: `字幕 (${Math.max(1, Math.round((end - start) / 60_000))}分)`,
      excerpt,
      edited: override?.start !== undefined,
      timeSource: override?.start !== undefined ? 'manual' : 'at',
      summaryPoints: text?.summary?.points,
      summaryNotes: text?.summary?.notes,
    });
  }

  // Day selector: include explicit empty days and any day with a record.
  const dayKeys = new Set(supplement.days ?? []);
  for (const row of rows) dayKeys.add(timelineDayKey(row.start));
  const days = [...dayKeys].sort().map((key) => ({
    key,
    label: timelineDayLabel(key),
    rows: rows.filter((row) => timelineDayKey(row.start) === key).sort(compareRows),
  }));

  return { timeZone: TIMELINE_TIME_ZONE, days };
}