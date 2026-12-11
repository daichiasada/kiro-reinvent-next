import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { parseBackup } from './backup-reader.ts';
import {
  buildCaptionsViewModel,
} from './captions-view-model.ts';
import {
  MAX_NEXT_SESSION_PICKS,
  NEXT_SESSION_PLAN_STORAGE_KEY,
  NEXT_SESSION_RULE_LABEL,
  NextSessionPlanStore,
  SYNTHETIC_PLAN_USER_ID,
  captionTextStats,
  extractInformativeTerms,
  findQuoteForTerms,
  hasEnoughCaptionText,
  isExcludedFromRecommendations,
  nextSessionPlanStorageKey,
  recommendNextSessions,
  toPlanSessionSnapshot,
} from './next-sessions.ts';

const fixtureUrl = (name) => new URL(`./fixtures/${name}`, import.meta.url);
const load = (name) => JSON.parse(readFileSync(fixtureUrl(name), 'utf8'));
const NOW = Date.parse('2026-12-01T18:05:00Z');

function fixture() {
  const raw = load('timeline.json');
  const { photoImages, ...supplement } = raw.timelineFixture;
  assert.ok(Object.keys(photoImages).length > 0);
  const vm = buildCaptionsViewModel(parseBackup(raw), supplement);
  const run = vm.runs.find((item) => item.id === 'op:op-captions-day1');
  assert.ok(run);
  return { raw, supplement, vm, run };
}

function recommend(extra = {}) {
  const { supplement, run } = fixture();
  return recommendNextSessions({
    lines: run.lines,
    sessions: supplement.sessions,
    now: NOW,
    ...extra,
  });
}

function memoryStorage() {
  const values = new Map();
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
}

test('keyword extraction uses English terms, frequency order, and no generic words', () => {
  const { run } = fixture();
  const terms = extractInformativeTerms(run.lines);
  assert.deepEqual(terms, [
    'agent',
    'serverless',
    'agentcore',
    'nova',
    'data',
    'runtime',
    'security',
    'observability',
  ]);
  for (const term of ['the', 'session', 'today', 'welcome', 'simple', 'example']) {
    assert.equal(terms.includes(term), false, `${term} must not be informative`);
  }
  assert.deepEqual(extractInformativeTerms([]), []);
  assert.deepEqual(extractInformativeTerms([{ en: 'The and the and.' }]), []);
});

test('caption text gate requires three English lines and 80 characters', () => {
  const { vm, run } = fixture();
  assert.deepEqual(captionTextStats(run.lines), { lineCount: 8, charCount: 289 });
  assert.equal(hasEnoughCaptionText(run.lines), true);

  const short = vm.runs.find((item) => item.id === 'op:op-captions-day2-nosummary');
  assert.deepEqual(captionTextStats(short.lines), { lineCount: 2, charCount: 52 });
  assert.equal(hasEnoughCaptionText(short.lines), false);
});

test('candidate filtering excludes keynote, resident expo, parties, past and planned sessions', () => {
  const { supplement } = fixture();
  const rec = recommend();
  const ids = rec.picks.map((pick) => pick.id);
  const codes = rec.picks.map((pick) => pick.code);

  assert.equal(rec.ruleLabel, NEXT_SESSION_RULE_LABEL);
  assert.equal(rec.windowDays, 3);
  assert.ok(rec.picks.length > 0 && rec.picks.length <= MAX_NEXT_SESSION_PICKS);
  assert.equal(ids.includes('session:keynote'), false, 'keynote excluded');
  assert.equal(ids.includes('session:expo-resident'), false, 'resident expo excluded');
  assert.equal(ids.includes('session:evening'), false, 'party/social excluded');
  assert.equal(ids.includes('session:security-operations'), false, 'already started excluded');
  assert.equal(codes.includes('SVS301'), false, 'already-planned session is not scored');

  assert.equal(rec.picks.filter((pick) => pick.code === 'AIM402').length, 1);
  assert.deepEqual(
    rec.picks.map((pick) => pick.id).sort(),
    [
      'session:agentcore',
      'session:data-lakehouse',
      'session:platform-engineering',
      'session:reliable-agents',
      'session:serverless-observability',
      'session:serverless-scale',
    ],
  );

  const expo = supplement.sessions.find((session) => session.id === 'session:expo-resident');
  assert.equal(isExcludedFromRecommendations(expo), true);
  assert.equal(rec.upcomingSessions, 9);
  assert.equal(rec.candidateCount, 6);
  assert.equal(rec.alreadyPlanned.length, 1);
  assert.equal(rec.alreadyPlanned[0].code, 'SVS301');
  assert.equal(rec.alreadyPlanned[0].source, 'fixture');
});

test('every quote is copied from an actual English caption line', () => {
  const { run } = fixture();
  const rec = recommend();
  assert.ok(rec.picks.length > 0);
  for (const pick of rec.picks) {
    const line = run.lines[pick.quoteLineIndex];
    assert.ok(line, `quote line index exists for ${pick.id}`);
    assert.equal(pick.quote, line.en);
    assert.ok(run.lines.some((item) => item.en === pick.quote));
    assert.match(pick.reason, /字幕の/);
  }
  assert.equal(
    findQuoteForTerms([{ en: 'A real line.' }], ['missing']),
    undefined,
  );
});

test('overlap with the current plan is marked but the pick is kept', () => {
  const rec = recommend();
  const overlap = rec.picks.find((pick) => pick.code === 'SVS205');
  assert.ok(overlap);
  assert.equal(overlap.overlapsPlan, true);
  assert.equal(overlap.warning, '計画と時間が重なっています');

  const noOverlap = rec.picks.find((pick) => pick.code === 'AIM402');
  assert.equal(noOverlap.overlapsPlan, false);
  assert.equal(noOverlap.warning, undefined);
});

test('track diversity is preferred while ranking', () => {
  const rec = recommend();
  const tracks = new Set(rec.picks.map((pick) => pick.trackId));
  assert.ok(tracks.size >= 4, `expected several tracks, got ${[...tracks].join(', ')}`);
  assert.ok(tracks.has('track-ai'));
  assert.ok(tracks.has('track-serverless'));
  assert.ok(tracks.has('track-data'));
  assert.ok(tracks.has('track-devops'));
});

test('no upcoming sessions is explicit when the fixture clock is past the catalog', () => {
  const rec = recommend({ now: Date.parse('2026-12-05T00:00:00Z') });
  assert.equal(rec.upcomingSessions, 0);
  assert.equal(rec.candidateCount, 0);
  assert.deepEqual(rec.picks, []);
});

test('plan add/remove/skip persists by synthetic user and never mutates fixtures', () => {
  const { raw, supplement } = fixture();
  const before = JSON.stringify(raw);
  const storage = memoryStorage();
  const store = new NextSessionPlanStore({ storage });
  const session = supplement.sessions.find((item) => item.code === 'SVS401');
  const snapshot = toPlanSessionSnapshot(session);

  assert.equal(nextSessionPlanStorageKey(), `${NEXT_SESSION_PLAN_STORAGE_KEY}:${SYNTHETIC_PLAN_USER_ID}`);
  assert.equal(store.storageKey, nextSessionPlanStorageKey());

  store.add(snapshot);
  assert.equal(store.has('SVS401'), true);
  assert.equal(storage.values.has(store.storageKey), true);
  const persisted = JSON.parse(storage.values.get(store.storageKey));
  assert.equal(persisted.userId, SYNTHETIC_PLAN_USER_ID);
  assert.equal(persisted.added[0].id, 'session:serverless-scale');

  const withPlan = recommend({ plan: store.getState() });
  assert.equal(withPlan.picks.some((pick) => pick.code === 'SVS401'), false);
  const planned = withPlan.alreadyPlanned.find((entry) => entry.code === 'SVS401');
  assert.ok(planned);
  assert.equal(planned.source, 'plan');

  // A new store instance restores the same local plan.
  const restored = new NextSessionPlanStore({ storage });
  assert.equal(restored.has('session:serverless-scale'), true);
  restored.remove('SVS401');
  assert.equal(restored.has('SVS401'), false);
  assert.equal(recommend({ plan: restored.getState() }).picks.some((p) => p.code === 'SVS401'), true);

  restored.skip('SVS401');
  assert.equal(restored.isSkipped('SVS401'), true);
  assert.equal(recommend({ plan: restored.getState() }).picks.some((p) => p.code === 'SVS401'), false);

  assert.equal(JSON.stringify(raw), before, 'fixture object must remain untouched');
});