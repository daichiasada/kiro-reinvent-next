import {
  NextSessionPlanStore,
  type KeyValueStorage,
} from '../../../../services/shared/next-sessions';
import type {
  TimelineSessionInput,
  TimelineSupplement,
} from '../../../../services/shared/timeline-view-model';
import rawTimeline from '../../../../services/shared/fixtures/timeline.json';

/**
 * T-054 fixture binding. The synthetic catalog lives in the same
 * `timelineFixture` supplement as the T-050 timeline, and the clock is fixed
 * so the UI/test output is deterministic. `?now=<epoch|ISO>` is the only
 * override; it exists so tests can exercise the "no upcoming sessions" state.
 *
 * The plan store is local to the browser and keyed by the synthetic user. It
 * never writes the fixture JSON or the parsed backup.
 */
export const NEXT_SESSION_FIXTURE_NOW = Date.parse('2026-12-01T18:05:00Z');

const raw = rawTimeline as unknown as { timelineFixture?: TimelineSupplement };
export const nextSessionCatalog: TimelineSessionInput[] = raw.timelineFixture?.sessions ?? [];

export function fixtureNowFromSearch(search: string): number {
  const value = new URLSearchParams(search).get('now');
  if (!value) return NEXT_SESSION_FIXTURE_NOW;
  const parsed = /^\d+$/.test(value) ? Number(value) : Date.parse(value);
  return Number.isFinite(parsed) ? parsed : NEXT_SESSION_FIXTURE_NOW;
}

let singleton: NextSessionPlanStore | undefined;

function browserStorage(): KeyValueStorage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function getNextSessionPlanStore(): NextSessionPlanStore {
  singleton ??= new NextSessionPlanStore({ storage: browserStorage() });
  return singleton;
}